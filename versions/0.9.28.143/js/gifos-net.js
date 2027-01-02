/*
// Layer: Core.
 * gifos-net.js — the shared transport fabric for GifOS multiplayer.
 *
 * Every room shape rides this one module: app rooms and meetings (run.html /
 * runtime.js — a host browser serving clients) and meetings (run.html — a
 * host-less mesh). It owns everything that is about MOVING BYTES, so the two
 * never fork on transport behavior again:
 *
 *   - steadySocket : the self-healing relay WebSocket (backoff, queue,
 *     visibility/online kicks)
 *   - sendChunked / makeDefrag : one framing layer — any message bigger than
 *     a transport frame fragments into {t:'frag'} pieces and reassembles on
 *     the far side, over the relay or a DataChannel alike
 *   - derive* / seal / open : the DERIVE-DON'T-SEND scheme (below)
 *   - fwd envelopes : the single-hop peer-forwarding primitive (P1)
 *
 * PATHS. Every message class travels an ordered path list:
 *   P0 — a direct WebRTC DataChannel to the destination
 *   P1 — one hop THROUGH A FRIEND'S browser ({t:'fwd'} over two DataChannels)
 * Content (chat, app state, the app GIF, media, file bodies) goes P0→P1 and
 * NEVER the relay. The relay WebSocket is signaling only: pair bootstrap
 * (boot/fp/ice/name), the password frames and the door/admin verbs. The relay
 * enforces that list itself (relay.js RELAY_TYPES + the verb shapes), so a
 * content frame sent to it is refused, not carried.
 *
 * DERIVE, DON'T SEND. The invite link carries a secret the relay must never
 * learn. Everything the relay needs is a ONE-WAY DERIVATION of that secret:
 * the session id it routes on and the token it equality-checks are SHA-256
 * outputs, and the end-to-end AES-GCM key is derived from the same secret and
 * sent NOWHERE. The relay can gate and route exactly as before while every
 * content frame it carries is ciphertext. Anyone holding the link derives the
 * key offline — late joiners need no key exchange at all. The bootstrap
 * frames the relay carries are sealed under it, and a friend forwarding P1
 * frames carries ciphertext too.
 *
 * The derivation is versioned (DS tag). Changing it is a deliberate flag day:
 * old and new clients would land in different relay sessions for the "same"
 * link. That is by design — we do not negotiate crypto downward.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  const TM = GifOS.timings || require('./timings.js');   // every wait and timeout: js/timings.js, loaded before this file (required where there is no page)
  const NAME_MAX = () => (GifOS.link || root.GifOSLink || (typeof require === 'function' ? require('./core/link.js') : null)).NAME_MAX;   // THE ONE SCREEN-NAME CAP (js/core/link.js)

  // ---- WebRTC availability + ICE --------------------------------------------
  // THE PATH LADDER (0.9.26, gifos docs/turn-0926.md): direct first, then a
  // friend carries (P1: a mutual friend's browser, relayVia / relay-req in
  // run.html, {t:'fwd'} here), and a TURN server only LAST: when two parts of a
  // meeting can reach each other neither directly nor through any friend, ONE
  // TURN link joins them (js/meet-turn.js). These are the servers of every
  // pair: STUN only. A TURN server is added to ONE pair's settings, and only at
  // the end whose own network is blocked (run.html turnPcConfig), with a
  // credential the TURN service gives only for two seated vouches of that pair.
  // The relay carries signaling, never content. TURN is only the fallback for a
  // firewalled pair and passes end-to-end encrypted media it cannot read; free
  // TURN carries no video.
  // A site of its own (GifOS.env.stun, from its environment) asks only its own STUN servers; the public site's default is
  // these two. Pro's pairs never ask a public STUN server.
  const SITE_STUN = (GifOS.env && Array.isArray(GifOS.env.stun) && GifOS.env.stun.length) ? GifOS.env.stun : null;
  const ICE_SERVERS = SITE_STUN ? SITE_STUN.map((h) => ({ urls: 'stun:' + h })) : [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
  ];
  const hasP2P = () => typeof root.RTCPeerConnection === 'function';

  // Browsers FREEZE hidden tabs after a few minutes (Chrome's Page Lifecycle),
  // suspending ALL JS — fatal for a live session. Holding a Web Lock is the
  // documented opt-out (and costs nothing); it releases when the tab closes.
  let sessionLockHeld = false;
  function holdSessionLock() {
    if (sessionLockHeld) return;
    sessionLockHeld = true;
    try {
      if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request)
        navigator.locks.request('gifos-live-session', () => new Promise(() => {}));
    } catch (e) { /* unsupported — reconnect machinery still covers recovery */ }
  }

  // ---- the self-healing relay socket ----------------------------------------
  // Exponential-backoff reconnect (instant on tab-visible/online — the
  // "glanced at another app" case), an outbound queue while down, and a stable
  // facade so callers wire handlers exactly once. makeUrl() is re-evaluated on
  // every (re)connect, so rotated credentials (a new password proof, an admin
  // key) ride the next attempt automatically.
  // Reconnect backoff: 500 ms doubling, capped; each wait is scaled by a random factor in [JITTER_MIN, JITTER_MAX].
  // The relay's restart hold is derived from RECONNECT_SLOW_CAP_MS and RECONNECT_JITTER_MAX (relay.js RESTART_HOLD_MS;
  // the gifos check relay-unit/restart-hold-twin fails when they drift).
  const RECONNECT_CAP_MS = TM.RECONNECT_CAP_MS, RECONNECT_SLOW_CAP_MS = TM.RECONNECT_SLOW_CAP_MS, RECONNECT_HIDDEN_CAP_MS = TM.RECONNECT_HIDDEN_CAP_MS;
  const RECONNECT_JITTER_MIN = TM.RECONNECT_JITTER_MIN, RECONNECT_JITTER_MAX = TM.RECONNECT_JITTER_MAX;
  function steadySocket(makeUrl, sockOpts) {
    const duty = sockOpts && typeof sockOpts.onDuty === 'function' ? sockOpts.onDuty : null;
    const s = { onmessage: null, onstate: null, onopen: null, state: 'connecting', downSince: Date.now(), rejected: 0, closes: [] };
    // s.closes: the last few close codes with their time, newest last, so the
    // page's connection diagnostics can say WHY a socket went down (a policy
    // cut, a crowd code, a plain network drop) instead of only that it did.
    const CLOSES_KEPT = 32;
    const onClose = sockOpts && typeof sockOpts.onClose === 'function' ? sockOpts.onClose : null;
    // sockOpts.prepare() (optional) runs before every connect and resolves
    // 'go' (open now; makeUrl() carries what it fetched: the relay join
    // ticket, relayTicket below) or 'wait' (the relay wants a ticket this page
    // could not get yet, or it is busy: retry on the slow leash, never knock
    // without one). A prepare that has not answered in RELAY_TICKET_PREP_MS
    // counts as 'wait'.
    const prep = sockOpts && typeof sockOpts.prepare === 'function' ? sockOpts.prepare : null;
    const onBusy = sockOpts && typeof sockOpts.onBusy === 'function' ? sockOpts.onBusy : null;
    const onTokenRefused = sockOpts && typeof sockOpts.onTokenRefused === 'function' ? sockOpts.onTokenRefused : null;
    // sockOpts.onConnectFail() (optional): a connect that ended without the socket ever opening (refused, closed
    // before open, no answer by the deadline, or the ticket step got no answer). A socket that opened and then
    // dropped is not one. The meeting page counts these to leave a relay that is not there.
    const onConnectFail = sockOpts && typeof sockOpts.onConnectFail === 'function' ? sockOpts.onConnectFail : null;
    const connectFailed = () => { if (onConnectFail && !closed) { try { onConnectFail(); } catch (e) {} } };
    let ws = null, closed = false, attempt = 0, timer = null, slow = false, stableTimer = null, bornTimer = null, slowTimer = null, preparing = false;
    s.busy = false; // the relay's spend breaker said "very busy" (4015) and no socket has stayed open since
    const queue = [];
    const STABLE_MS = TM.STABLE_MS; // how long a socket must stay open before the backoff resets
    // Close-code policy — the relay is BILLED for every wake, so reconnects are
    // never free. A POLICY rejection (bad token, wrong password, banned, voted
    // off, replaced by a newer socket, stale/owned host slot) can never succeed
    // by retrying with the same credentials: blind retries are a forever-loop
    // (a banned tab left open overnight ≈ 17k billed wakes; two tabs of one
    // room evicting each other never stops). Those STOP — s.rejected holds the
    // code, and only an explicit s.kick() (the app changed something: new
    // password, deliberate re-join) re-arms. CROWD codes (full / rate-limited /
    // no host yet) keep retrying on a longer leash.
    const FATAL_CLOSES = [1008, 4000, 4001, 4003, 4007, 4008, 4009, 4010, 4011, 4012, 4013, 4014, 4020, 4021];   // 4021: a care organization stopped this device (its care pass was revoked): no retry // 4013: no key proof; 4014: a frame outside the relay's message types — update GifOS; 4020: the meeting is full (the relay's own answer rode the socket first): this attempt is over, and the page knocks again on its own when a right arrives or the person taps it — a fast retry loop against a full meeting is billed wakes and changes nothing
    const SLOW_CLOSES = [1011, 1013, 4015]; // 4015: the relay's spend breaker is tripped; it lets joins in again on its own
    // Join-ticket codes (relay lockdown): 4016 the token failed (expired, other
    // room or device), and 4010 whose reason names the join token (this relay
    // requires one). Not final for a page with a ticket machine: the ticket is
    // dropped (onTokenRefused) and the next attempt mints a fresh one.
    const setState = (st) => {
      if (s.state === st) return;
      s.state = st;
      if (st === 'up') s.downSince = null;
      else if (!s.downSince) s.downSince = Date.now();
      if (s.onstate) s.onstate(st);
    };
    function connect() {
      if (closed || preparing) return;
      if (!prep) { open(); return; }
      preparing = true;
      let done = false;
      const go = (v) => {
        if (done) return;
        done = true; clearTimeout(pt); preparing = false;
        if (closed) return;
        if (v === 'go') open();
        else { slow = true; setState('down'); schedule(); }
      };
      const pt = setTimeout(() => { if (!done) connectFailed(); go('wait'); }, TM.RELAY_TICKET_PREP_MS);
      let p;
      try { p = Promise.resolve(prep()); } catch (e) { p = Promise.resolve('go'); }
      p.then(go, () => go('wait'));
    }
    function open() {
      if (closed) return;
      let sock;
      try { sock = new WebSocket(makeUrl()); } catch (e) { connectFailed(); schedule(); return; }
      let opened = false;
      ws = sock;
      // A CONNECT that never completes has no close event. The first
      // attempt aborts at 3s. Later attempts grow to the 8s ceiling.
      // At 3s, while the socket is still CONNECTING, the state becomes
      // 'connecting-slow' so the caller can say the door is slow.
      clearTimeout(slowTimer);
      clearTimeout(bornTimer);
      const connectDeadline = Math.min(8000, 3000 * Math.pow(2, attempt));
      slowTimer = setTimeout(() => {
        if (ws !== sock || sock.readyState === 1) return;
        setState('connecting-slow');
      }, 3000);
      bornTimer = setTimeout(() => {
        if (ws !== sock || sock.readyState === 1) return;
        ws = null;
        try { sock.onerror = null; sock.close(); } catch (e) { /* already dead */ }
        connectFailed();
        setState('down');
        schedule();
      }, connectDeadline);
      sock.onopen = () => {
        clearTimeout(bornTimer); clearTimeout(slowTimer);
        if (closed || ws !== sock) return;
        opened = true;
        // OPEN is not yet GOOD. The relay turns a crowd away by ACCEPTING the
        // upgrade and closing with 1013 straight after (a Durable Object cannot
        // send a close code without accepting), so resetting the backoff here
        // reset it on every one of those rejections: a crowd at a full door
        // retried every ~0.5s forever, each retry a billed wake. Only a socket
        // that STAYS open earns the reset.
        clearTimeout(stableTimer);
        stableTimer = setTimeout(() => { if (ws === sock) { attempt = 0; slow = false; s.busy = false; } }, STABLE_MS);
        setState('up');
        for (const frame of queue.splice(0)) { try { sock.send(frame); } catch (e) { /* re-dropped */ } }
        if (s.onopen) s.onopen();
      };
      sock.onmessage = (ev) => { if (!closed && ws === sock && s.onmessage) s.onmessage(ev); };   // only my current socket speaks: one I closed or replaced says nothing more, even a frame already on its way
      sock.onclose = (ev) => {
        clearTimeout(bornTimer); clearTimeout(slowTimer);
        if (ws !== sock) return;
        clearTimeout(stableTimer);
        ws = null;
        const code = ev && ev.code;
        s.closes.push({ code: code == null ? 0 : code, at: Date.now() });
        if (s.closes.length > CLOSES_KEPT) s.closes.shift();
        if (onClose) { try { onClose(code == null ? 0 : code, String((ev && ev.reason) || '')); } catch (e) {} }
        if (!opened) connectFailed();
        const needsToken = code === 4010 && prep && /join token/.test(String((ev && ev.reason) || ''));
        if (code === 4016 || needsToken) { if (onTokenRefused) { try { onTokenRefused(code, String((ev && ev.reason) || '')); } catch (e) {} } }
        else if (FATAL_CLOSES.indexOf(code) >= 0) s.rejected = code;
        else if (SLOW_CLOSES.indexOf(code) >= 0) slow = true;
        if (code === 4015) { s.busy = true; if (onBusy) { try { onBusy(); } catch (e) {} } }
        setState('down');
        schedule();
      };
      // onerror is deliberately PASSIVE: browsers always follow it with a
      // close event (which carries the code the policy above reads), and on
      // stacks that don't, the watchdog reaps the attempt. Never call close()
      // here — some stacks re-dispatch error from inside close() on a
      // CONNECTING socket and recurse forever.
      sock.onerror = () => {};
    }
    function schedule() {
      if (closed || s.rejected || timer) return;
      // Backoff cap by context: snappy while someone is looking, patient when
      // the tab is hidden (an overnight background tab must not knock every
      // few seconds), extra patient when the relay itself said "not now".
      const hidden = typeof document !== 'undefined' && document.hidden;
      // A hidden tab waits up to 60s between reconnects. An on-duty
      // greeter is the door, so it keeps the visible cap while onDuty()
      // is true. No onDuty keeps the hidden cap.
      let onDuty = false;
      try { onDuty = !!(duty && duty()); } catch (e) { onDuty = false; }
      const cap = (hidden && !onDuty) ? RECONNECT_HIDDEN_CAP_MS : slow ? RECONNECT_SLOW_CAP_MS : RECONNECT_CAP_MS;
      const delay = Math.min(cap, 500 * Math.pow(2, attempt++)) * (RECONNECT_JITTER_MIN + Math.random() * (RECONNECT_JITTER_MAX - RECONNECT_JITTER_MIN));
      timer = setTimeout(() => { timer = null; connect(); }, delay);
    }
    const kick = (force) => {
      if (closed || (s.rejected && !force)) return; // a policy-rejected socket stays down until the app re-arms it
      if (force) s.rejected = 0;
      // A socket still held is in flight: CONNECTING, OPEN, or CLOSING with its
      // close event to come (which schedules). Kicking a CLOSING one reset the
      // backoff each time a frame was sent into a 4015 the relay had just sent.
      if (preparing || ws) return;
      if (timer) { clearTimeout(timer); timer = null; }
      attempt = 0;
      connect();
    };
    const wake = () => kick(false);
    // THE NETWORK CHANGED (the host's offline and online edges): the socket held on the old network is closed (1006),
    // as a browser closes the connections of a network that went away. At 'offline' an open socket would otherwise read
    // OPEN through the whole dark with every frame lost; at 'online' a connect begun in the dark would hold the reconnect
    // until its own deadline, and a held socket cannot be kicked. Closed, it takes the reconnect path: backoff in the dark,
    // then at once on 'online'; frames wait in the queue meanwhile.
    const gone = () => {
      const old = ws;
      if (!old || closed) return;
      const close = old.onclose;
      old.onopen = old.onmessage = old.onclose = null;
      try { old.close(); } catch (e) { /* already dead */ }
      if (typeof close === 'function') close.call(old, { code: 1006, reason: 'network changed', wasClean: false });
    };
    const back = () => { gone(); wake(); };
    const onVis = () => { if (!document.hidden) wake(); };
    if (root.addEventListener) { root.addEventListener('online', back); root.addEventListener('offline', gone); root.addEventListener('pageshow', wake); }
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVis);
      document.addEventListener('resume', wake); // Page Lifecycle: tab just unfroze
    }
    s.send = (data) => {
      if (closed) return;
      if (typeof data !== 'string') data = JSON.stringify(data);
      if (ws && ws.readyState === 1) { try { ws.send(data); return; } catch (e) { /* fell through to queue */ } }
      queue.push(data);
      if (queue.length > 500) queue.shift();
      // Wake a sleeping socket, but NEVER cancel a scheduled backoff: a periodic
      // sender (the meeting heartbeat) must not turn exponential backoff into a
      // fixed-cadence reconnect hammer against a down or rejecting relay.
      if (!timer) kick(false);
    };
    s.kick = () => kick(true); // app-layer re-arm after a credential/intent change
    s.close = () => {
      closed = true;
      clearTimeout(stableTimer);
      clearTimeout(bornTimer);
      clearTimeout(slowTimer);
      if (timer) { clearTimeout(timer); timer = null; }
      if (root.removeEventListener) { root.removeEventListener('online', back); root.removeEventListener('offline', gone); root.removeEventListener('pageshow', wake); }
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', onVis);
        document.removeEventListener('resume', wake);
      }
      const conns = root.__gifosConns;
      if (conns) { const i = conns.indexOf(s); if (i >= 0) conns.splice(i, 1); }
      try { if (ws) ws.close(); } catch (e) { /* fine */ }
    };
    s._raw = () => ws; // test hook: lets the e2e suite yank the live socket
    connect();
    (root.__gifosConns = root.__gifosConns || []).push(s);
    return s;
  }

  // ---- the relay join ticket (relay lockdown, gifos docs/relay-lockdown.md) --
  // The relay lets a socket in on a JOIN TOKEN (?jt=): GET /t?sid=&dev= on the
  // relay's own host, after a proof of work, returns a token for this room and
  // this device (3 minutes). The room then hands a REJOIN token in
  // {t:'joined', rt} (12 hours) that lets this tab reconnect or reload with no
  // new work; it is the one entry the relay's spend breaker lets through while
  // tripped. Kept in sessionStorage per room, so it dies with the tab like the
  // peer id beside it. Every client earns its join the same way (bots too).
  //   prepare(dev) -> Promise<'go'|'wait'>: 'go' = a token is ready, or this
  //     relay issues none (404: a local test relay); 'wait' = the relay asks
  //     for a ticket this page does not have yet (busy, or the mint failed):
  //     never knock without one.
  //   token(dev) -> the token for the next upgrade, or ''.
  //   drop() -> the relay refused the token (4016) or requires one (4010
  //     "join token"): both tokens go and the next connect mints.
  // The first ask carries no answer: it costs one edge request and says what
  // the relay wants (404 off, 503 busy, 403 {powBits, now}). `now` is the
  // relay's clock, so a phone with a wrong clock still mints.
  const BUSY_TEXT = 'GifOS is very busy right now, please try again later';
  function tokenExp(t) {
    const o = GifOS.std.jwtPayload(t) || {};
    return { e: Number(o.e) || 0, d: String(o.d || '') };
  }
  // THE PROOF OF WORK: the first `pow` (base 36) for which
  // SHA-256("gifos-pow:v1:<sid>:<dev>:<pts>:<pow>") has `bits` leading zero
  // bits. Synchronous SHA-256 in Web Workers, one per core (at most
  // POW_WORKERS): on a budget phone WebCrypto's one promise per digest is
  // slower than plain JS (Moto, 2026-11-15: 15k/s against 22k/s on one core),
  // and the cores add up. Without Workers (Node, a locked-down WebView) the
  // same search runs on WebCrypto in batches.
  const POW_SRC = 'const K=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);'
    + 'const W=new Uint32Array(64),H=new Uint32Array(8),B=new Uint8Array(256),E=new TextEncoder();'
    + 'function zb(){let n=0;for(let i=0;i<8;i++){const h=H[i];if(h===0){n+=32;continue;}return n+Math.clz32(h);}return n;}'
    + 'function sha(m){const L=m.length,nb=(L+9+63)>>6,end=nb*64;B.fill(0,0,end);B.set(m);B[L]=0x80;const bits=L*8;B[end-4]=bits>>>24;B[end-3]=bits>>>16;B[end-2]=bits>>>8;B[end-1]=bits;'
    + 'H[0]=0x6a09e667;H[1]=0xbb67ae85;H[2]=0x3c6ef372;H[3]=0xa54ff53a;H[4]=0x510e527f;H[5]=0x9b05688c;H[6]=0x1f83d9ab;H[7]=0x5be0cd19;'
    + 'for(let b=0;b<nb;b++){for(let i=0;i<16;i++){const o=b*64+i*4;W[i]=(B[o]<<24)|(B[o+1]<<16)|(B[o+2]<<8)|B[o+3];}'
    + 'for(let i=16;i<64;i++){const x=W[i-15],y=W[i-2];W[i]=(((x>>>7|x<<25)^(x>>>18|x<<14)^(x>>>3))+W[i-7]+((y>>>17|y<<15)^(y>>>19|y<<13)^(y>>>10))+W[i-16])|0;}'
    + 'let a=H[0],c1=H[1],c2=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];'
    + 'for(let i=0;i<64;i++){const t1=(h+((e>>>6|e<<26)^(e>>>11|e<<21)^(e>>>25|e<<7))+((e&f)^(~e&g))+K[i]+W[i])|0;const t2=(((a>>>2|a<<30)^(a>>>13|a<<19)^(a>>>22|a<<10))+((a&c1)^(a&c2)^(c1&c2)))|0;h=g;g=f;f=e;e=(d+t1)|0;d=c2;c2=c1;c1=a;a=(t1+t2)|0;}'
    + 'H[0]+=a;H[1]+=c1;H[2]+=c2;H[3]+=d;H[4]+=e;H[5]+=f;H[6]+=g;H[7]+=h;}}'
    + 'onmessage=function(ev){const q=ev.data;for(let i=q.start;i<q.max;i+=q.step){sha(E.encode(q.pre+i.toString(36)));if(zb()>=q.bits){postMessage(i);return;}}postMessage(-1);};';
  function leadingZeroBits(buf) {
    let n = 0;
    for (const b of new Uint8Array(buf)) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; }
    return n;
  }
  const POW_MAX = 1 << 28; // never spin forever on a relay asking for silly work
  const POW_ASKS = 4;      // a relay that asks again (adaptive proof of work) is answered this many times per mint
  async function solvePowSubtle(pre, bits) {
    for (let i = 0; i < POW_MAX; i += 256) {
      const tries = [];
      for (let j = 0; j < 256; j++) tries.push(root.crypto.subtle.digest('SHA-256', enc(pre + (i + j).toString(36))));
      const ds = await Promise.all(tries);
      for (let j = 0; j < 256; j++) if (leadingZeroBits(ds[j]) >= bits) return (i + j).toString(36);
    }
    return '';
  }
  let powUrl = null;
  function solvePow(sid, dev, pts, bits, head) {   // head: the proof's own first characters (solvePuzzle's), before what is tried
    const pre = 'gifos-pow:v1:' + sid + ':' + dev + ':' + pts + ':' + (head || '');
    if (typeof root.Worker !== 'function' || typeof root.Blob !== 'function' || !root.URL || !root.URL.createObjectURL) return solvePowSubtle(pre, bits);
    const n = Math.max(1, Math.min(TM.POW_WORKERS, Number(root.navigator && root.navigator.hardwareConcurrency) || 2));
    return new Promise((resolve) => {
      const ws = [];
      let left = n, done = false;
      const finish = (v) => { if (done) return; done = true; for (const w of ws) { try { w.terminate(); } catch (e) {} } resolve(v); };
      try {
        if (!powUrl) powUrl = root.URL.createObjectURL(new root.Blob([POW_SRC], { type: 'text/javascript' }));
        for (let k = 0; k < n; k++) {
          const w = new root.Worker(powUrl);
          ws.push(w);
          w.onmessage = (ev) => { if (ev.data >= 0) finish(ev.data.toString(36)); else if (--left === 0) finish(''); };
          w.onerror = () => { if (--left === 0) { done = true; solvePowSubtle(pre, bits).then(resolve, () => resolve('')); } };
          w.postMessage({ pre, bits, start: k, step: n, max: POW_MAX });
        }
      } catch (e) {
        for (const w of ws) { try { w.terminate(); } catch (e2) {} }
        done = true;
        solvePowSubtle(pre, bits).then(resolve, () => resolve(''));
      }
    });
  }
  // THE PAYMENT PUZZLE: work in memory (js/pay-puzzle-worker.js, 16 MB a worker), asked for by the payment service while very
  // many start payments at once. -> the number found (base 36), or '' (this browser cannot: no Workers, no WebAssembly).
  const here = (() => { try { const s = root.document && root.document.currentScript; if (s && s.src) return s.src.replace(/[^/]*$/, ''); } catch (e) {} return '/js/'; })();
  function solvePuzzle(sid, dev, pts, bits) {
    if (typeof root.Worker !== 'function') return Promise.resolve('');
    const n = Math.max(1, Math.min(TM.PAY_PUZZLE_WORKERS, Number(root.navigator && root.navigator.hardwareConcurrency) || 2));
    return new Promise((resolve) => {
      const ws = []; let left = n;
      const finish = (v) => { for (const w of ws) { try { w.terminate(); } catch (e) {} } resolve(v); };
      const lost = () => { if (--left === 0) finish(''); };
      for (let k = 0; k < n; k++) {
        try {
          const w = new root.Worker(here + 'pay-puzzle-worker.js');
          ws.push(w);
          w.onmessage = (ev) => { if (ev.data >= 0) finish(ev.data.toString(36)); else lost(); };
          w.onerror = lost;
          w.postMessage({ pre: 'gifos-puzzle:v1:' + sid + ':' + dev + ':' + pts + ':', bits, start: k, step: n });
        } catch (e) { lost(); }
      }
    });
  }
  // A ticket started before its meeting page asks for it (warmTicket): the page knows its room, relay and device tag
  // from the link while its scripts still load, so the first ask and the proof of work run beside that load. The
  // meeting's own relayTicket() for the same relay and room takes the machine over (once); a token is bound to its room
  // and device tag, so a machine warmed for another tag simply mints again.
  const warmed = new Map();   // relay base + room id -> a ticket machine nobody has claimed yet
  const warmKey = (base, sid) => String(base || '').replace(/\/+$/, '') + '|' + sid;
  function warmTicket(o) {
    if (!o || !o.relayBase || !o.sid || !o.dev) return null;
    const key = warmKey(o.relayBase, o.sid);
    if (warmed.has(key)) return warmed.get(key);
    const opts = { relayBase: o.relayBase, sid: o.sid, onBusy: null };
    const t = relayTicket(opts, true);
    t.claim = (onBusy) => { opts.onBusy = onBusy || null; };
    warmed.set(key, t);
    t.prepare(o.dev).catch(() => {});
    return t;
  }
  function relayTicket(o, fresh) {
    if (!fresh && !o.fetch) {
      const key = warmKey(o.relayBase, o.sid), w = warmed.get(key);
      if (w) { warmed.delete(key); w.claim(o.onBusy); return w; }
    }
    const httpBase = String(o.relayBase || '').replace(/^ws/, 'http').replace(/\/+$/, '');
    const key = 'gifos_rt:' + o.sid;
    const fetchFn = o.fetch || ((u, i) => root.fetch(u, Object.assign({ cache: 'no-store', credentials: 'omit' }, i)));
    let jt = '', rt = '', inflight = null, busyUntil = 0;
    let want = 0;   // the bits a raised room asked for (4016 "join token needs N bits"); the next mint asks for them
    let shown = false;   // what this page holds was shown for a ticket already (o.held)
    let mode = '';   // '' unknown, 'off' (the relay answered 404: it issues no tokens), 'on' (it asks for them)
    try { rt = (root.sessionStorage && root.sessionStorage.getItem(key)) || ''; } catch (e) { rt = ''; }
    // A token's expiry is the RELAY's time, so it is judged on the relay's clock: off = relay minus this device,
    // learned from every /t answer (its `now`, or a fresh token's exp minus its life). A phone whose clock ran
    // minutes ahead read every fresh join token as expired and minted again forever (Step 2 of 11, 2026-11-15).
    let off = 0;
    const learn = (j) => {
      const at = Number(j && j.now) || (Number(j && j.exp) && Number(j && j.life) ? Number(j.exp) - Number(j.life) : 0);
      if (at > 0) off = at - Date.now();
    };
    const live = (t, dev) => { if (!t) return false; const x = tokenExp(t); return x.d === dev && x.e - (Date.now() + off) > TM.RELAY_TOKEN_SLACK_MS; };
    const token = (dev) => (live(rt, dev) ? rt : live(jt, dev) ? jt : '');
    const busy = () => { busyUntil = Date.now() + TM.RELAY_BUSY_WAIT_MS; if (o.onBusy) { try { o.onBusy(); } catch (e) {} } return 'wait'; };
    const getJson = (dev, extra, body) => fetchFn(httpBase + '/t?sid=' + encodeURIComponent(o.sid) + '&dev=' + encodeURIComponent(dev) + (want > 0 ? '&want=' + want : '') + (extra || ''), body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
      .then((r) => r.json().catch(() => ({})).then((j) => { learn(j); return { status: r.status, j }; }));
    async function mint(dev) {
      let r;
      // No answer at all (a relay without /t answers a 404 with no CORS
      // header, which reads as a network error): a relay never seen asking
      // for tickets is knocked as before; one that asked is not.
      try { r = await getJson(dev); } catch (e) { return mode === 'on' ? 'wait' : 'go'; }
      if (r.status === 503 && r.j && r.j.busy) { mode = 'on'; return busy(); }
      if (r.status === 200 && r.j && r.j.jt) { mode = 'on'; jt = r.j.jt; return 'go'; }
      if (r.status !== 403 || !r.j || !(r.j.powBits > 0)) {
        // Not a ticket answer (404, or a test relay that answers every path
        // with its banner): this relay issues no tokens, unless it already
        // asked for them.
        if (mode === 'on') return 'wait';
        mode = 'off';
        return 'go';
      }
      mode = 'on';
      // The relay may ask again with more bits (a solve back faster than an honest solver's: adaptive proof of
      // work); each ask is answered in turn, a few times at most, then the socket waits and asks later.
      for (let tries = 0; tries < POW_ASKS; tries++) {
        const pts = Number(r.j.now) || Date.now();   // the relay's clock: its window is about its time, not this device's
        const bits = r.j.powBits;
        // A payment ticket's price past the floor (r.j.price) is a puzzle in memory, or something this page holds that the
        // service signed for money (a plan, a pass, a receipt): shown once, and only when a puzzle is asked for.
        let head = '', held = null;
        if (r.j.puzzle > 0) {
          if (o.onPuzzle) o.onPuzzle();
          held = o.held && !shown ? await o.held().catch(() => null) : null;
          if (held) shown = true;
          else { const n = await solvePuzzle(o.sid, dev, pts, r.j.puzzle); if (!n) return 'wait'; head = n + '.'; }
        }
        const x = await solvePow(o.sid, dev, pts, bits, head), pow = x && head + x;
        if (!pow) return 'wait';
        // ch: the relay's signed ask, echoed with its bits, so the relay times the solve on its own clock
        const signed = typeof r.j.ch === 'string' && r.j.ch ? '&ch=' + encodeURIComponent(r.j.ch) + '&b=' + (r.j.price || bits) : '';
        try { r = await getJson(dev, '&pts=' + pts + '&pow=' + pow + signed, held); } catch (e) { return 'wait'; }
        if (r.status === 200 && r.j && r.j.jt) { jt = r.j.jt; want = 0; return 'go'; }
        if (r.status === 503) return busy();
        if (r.status !== 403 || !r.j || !(r.j.powBits > 0)) return 'wait';
      }
      return 'wait';
    }
    const prepare = (dev) => {
      if (!httpBase || !dev) return Promise.resolve('go');
      if (token(dev) || mode === 'off') return Promise.resolve('go');
      if (Date.now() < busyUntil) return Promise.resolve('wait');
      if (!inflight) inflight = mint(dev).catch(() => (mode === 'on' ? 'wait' : 'go')).then((v) => { inflight = null; return v; });
      return inflight;
    };
    const setRejoin = (t) => {
      if (typeof t !== 'string' || !t || t.length > 1024) return;
      rt = t;
      try { if (root.sessionStorage) root.sessionStorage.setItem(key, t); } catch (e) {}
    };
    const drop = (why) => {
      jt = ''; rt = ''; mode = 'on';
      const n = /needs (\d{1,3}) bits/.exec(String(why || ''));
      if (n) want = Number(n[1]);
      try { if (root.sessionStorage) root.sessionStorage.removeItem(key); } catch (e) {}
    };
    return { prepare, token, setRejoin, drop, busy: () => Date.now() < busyUntil, mode: () => mode, skew: () => off };
  }

  // ---- the CORS proxy's ticket -----------------------------------------------
  // The shared CORS proxy (cors-proxy.gifos.app) serves only a request that
  // carries a join token in x-gifos-jt: the RELAY's token, same secret, same
  // proof of work (gifos cors-proxy/README.md). The proxy mints at its own
  // /t, so this is relayTicket pointed at the proxy: one ticket machine per
  // proxy base, one device tag per page, the token reused until it runs out.
  // A proxy without /t (a self-hosted copy from before tokens, a test fake)
  // reads as 'off' and is called bare, as before. A refusal of OUR ticket
  // (header x-gifos-jt-refused, never an upstream 401) drops it and the
  // request goes once more with a fresh one.
  const PROXY_SID = 'cors-proxy';
  // The payment service's ticket is for one call: 'pay' and its path (its own copy of this rule: pay/src/line.js sidFor).
  const paySid = (path) => ('pay' + String(path).split('?')[0].toLowerCase().replace(/[^a-z0-9]+/g, '.')).slice(0, 60).replace(/\.$/, '');
  // Who can show a payment made to GifOS before: each (async () => {licenseJson | passJson | receiptJson, sig} | null), added
  // by the script that keeps them, in whatever order the page loads. Asked only while payments are so busy that a puzzle is asked for.
  const heldNow = async () => { for (const f of GifOS.payHeld || []) { const d = await Promise.resolve().then(f).catch(() => null); if (d) return d; } return null; };
  const tried = new Set();  // pay tickets already sent (payTicket)
  const tix = new Map();   // service base + '|' + sid -> { dev, t }
  // A request that carries a service's own ticket (x-gifos-jt): one ticket machine per service, one device tag per page,
  // the ticket reused until it runs out or the service asks for another (x-gifos-jt-refused names why, and may name the
  // bits the next one must pay). send(ticket) makes the request.
  // onRaise(bits): the service asked for more work than the ticket had.
  async function ticketed(base, sid, send, onRaise) {
    base = String(base || '').replace(/\/+$/, '');
    const key = base + '|' + sid;
    let p = tix.get(key);
    if (!p) { p = { dev: randHex(8), raise: null }; const q = p; p.t = relayTicket({ relayBase: base, sid, held: heldNow, onPuzzle: () => { if (q.raise) q.raise(); } }); tix.set(key, p); }
    p.raise = onRaise || null;
    for (let tries = 0; ; tries++) {
      await p.t.prepare(p.dev);
      const jt = p.t.token(p.dev);
      const r = await send(jt);
      const why = r && r.headers && r.headers.get('x-gifos-jt-refused');
      if (!why || tries >= POW_ASKS) return r;
      if (onRaise && /needs \d+ bits/.test(why)) onRaise();
      if (p.t.token(p.dev) === jt) p.t.drop(why);   // another request may have renewed it already
    }
  }
  function proxyFetch(base, target, init, fetchFn) {
    base = String(base || '').replace(/\/+$/, '');
    const f = fetchFn || ((u, i) => root.fetch(u, i));
    return ticketed(base, PROXY_SID, (jt) => {
      // The proxy's own headers are set here and only here: a caller's header
      // that differs only in case would otherwise ride beside them (and fetch
      // joins same-name headers), moving the target to a host of its choosing.
      const headers = {};
      const given = (init && init.headers) || {};
      for (const k in given) if (Object.prototype.hasOwnProperty.call(given, k) && !/^x-gifos-/i.test(k)) headers[k] = given[k];
      headers['x-gifos-target'] = String(target);
      if (jt) headers['x-gifos-jt'] = jt;
      return f(base + '/', Object.assign({}, init, { headers }));
    });
  }
  // THE PAYMENT SERVICE'S TICKET (gifos pay/src/line.js): every call that starts something at a provider (a checkout, a
  // subscription, a plan move, a report) carries one. A service without /t reads as 'off' and is called bare. When the
  // service says its line is full ({busy}, nothing was taken) the call waits as long as it says and asks again, for
  // PAY_BUSY_FOR_MS at most; the same ticket takes part each time.
  // o.own: a call that finishes or reads a payment already started. It carries the payment's own proof (the claim or the
  //   signed token its start answered with) and earns no ticket.
  // o.withinMs: each request's own time limit (it starts when the request is sent, never while the ticket is earned).
  // o.onBusy(): said once, when the service has more to do than it can: the work is harder now, or the call waits.
  const PAY_BUSY_TEXT = 'Many people are paying right now. We keep trying; this can take a few minutes. Nothing has been taken.';
  async function payFetch(base, path, init, o) {
    base = String(base || '').replace(/\/+$/, '');
    const withinMs = (o && o.withinMs) || 0;
    let own = !!(o && o.own), told = false;
    const busy = () => { if (told) return; told = true; if (o && o.onBusy) { try { o.onBusy(); } catch (e) {} } };
    const until = Date.now() + TM.PAY_BUSY_FOR_MS;
    const go = (send) => (own ? send('') : ticketed(base, paySid(path), send, busy));
    for (;;) {
      const r = await go((jt) => {
        if (jt) tried.add(jt);
        const q = Object.assign({}, init, { headers: Object.assign({}, init && init.headers, jt ? { 'x-gifos-jt': jt } : {}) });
        if (withinMs > 0 && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) q.signal = AbortSignal.timeout(withinMs);
        return root.fetch(base + path, q);
      });
      if (own && r.headers && r.headers.get('x-gifos-jt-refused')) { own = false; continue; }   // that proof has aged out: a ticket instead
      const wait = r.status === 503 && r.headers && r.headers.get('retry-after') ? Number(r.headers.get('retry-after')) * 1000 : 0;
      if (!(wait > 0) || Date.now() + wait > until) return r;
      busy();
      await GifOS.std.sleep(wait);
    }
  }
  // The ticket earned ahead: a request that signs its own time is signed after this, so the work never makes it stale.
  const payReady = (base, path) => ticketed(base, paySid(path), async () => null);
  // A ticket never sent before, for a page about to leave for the service (Restore with PayPal is a navigation, which
  // cannot ask again): it pays what that start costs right now. '' if the service gives none.
  async function payTicket(base, path) {
    base = String(base || '').replace(/\/+$/, '');
    let jt = '', fresh = false, bits = 0;
    try { const r = await root.fetch(base + '/t/price?for=' + encodeURIComponent(path), { cache: 'no-store', credentials: 'omit' }); bits = r.ok ? Number((await r.json()).bits) || 0 : 0; } catch (e) {}
    await ticketed(base, paySid(path), async (t) => {
      jt = t;
      if (!t) return tix.get(base + '|' + paySid(path)).t.mode() === 'on' ? { headers: { get: () => 'missing' } } : null;   // the service gives tickets and this try got none (its answer was lost): earn it again, as a call that can be refused does
      fresh = !tried.has(t); tried.add(t);
      if (t && !fresh) return { headers: { get: () => (bits ? 'join token needs ' + bits + ' bits' : 'already used') } };
      return t && bits > (Number((GifOS.std.jwtPayload(t) || {}).b) || 0) ? { headers: { get: () => 'join token needs ' + bits + ' bits' } } : null;
    });
    return jt;
  }

  // ---- transport fragmentation ----------------------------------------------
  // Every transport has a per-MESSAGE ceiling (browsers cap a DataChannel
  // message around 256KB; the relay hard-drops anything over its burst), so
  // any message bigger than FRAG_PART is split into {t:'frag'} envelopes and
  // reassembled on the other side. Fragments carry their index, so mixed
  // arrival order across a healing transport is fine; incomplete messages are
  // swept after 30s.
  const FRAG_PART = 100 * 1024; // chars per piece — envelope stays well under DC limits
  // Reassembly cap. Sized to the app-DATA ceiling (a single db record can be ~25MB
  // — My Media's per-item max), and that record is DOUBLE base64'd on the wire: the
  // binary-safe db serializer tags a Uint8Array as { $bin: base64 } (×1.33), then
  // seal() base64s the ciphertext (×1.33) → ~1.78× the raw bytes. So a 25MB blob
  // becomes ~45MB of fragments; 512×100KB = ~51MB carries it with margin (a smaller
  // cap silently drops a big shared video mid-transfer). Still bounds a bad peer's
  // claim, and incomplete messages are swept after 30s.
  const FRAG_MAX_PARTS = 512;
  let fragSeq = 0;
  // emit(pieceObj, pieceStr) is called once for small messages (the original)
  // or once per fragment — the caller picks which form its transport wants.
  const sendChunked = (msg, emit) => {
    const str = JSON.stringify(msg);
    if (str.length <= FRAG_PART) return emit(msg, str);
    const fid = 'f' + (++fragSeq) + '.' + Math.floor(Math.random() * 1e9).toString(36);
    const n = Math.ceil(str.length / FRAG_PART);
    if (root.__fragDebug) console.error('[frag out] ' + fid + ' n=' + n + ' len=' + str.length);
    for (let i = 0; i < n; i++) {
      const piece = { t: 'frag', fid, i, n, p: str.slice(i * FRAG_PART, (i + 1) * FRAG_PART) };
      emit(piece, JSON.stringify(piece));
    }
  };
  // Collect a message's fragments up front (each { o: pieceObj, s: pieceStr }) so
  // a big send can be PACED rather than dumped. A shared video blob is hundreds
  // of 100KB fragments; a synchronous loop of channel.send() overruns the
  // browser's ~16MB DataChannel send buffer and the far side silently loses the
  // tail — reassembly then hangs forever (the app RPC has no timeout). Paced
  // sends honor the channel's backpressure so every fragment lands.
  const chunk = (msg) => { const a = []; sendChunked(msg, (o, s) => a.push({ o, s })); return a; };
  // Byte ceiling on what one receiver holds in partial messages, all senders
  // together: two full-size messages (two 25MB shared videos side by side).
  // The count bound alone (8 partials x 512 pieces) let a room member park
  // ~400MB of pieces in every receiver until the sweep; a phone kills the tab
  // first. Measured in string chars (the pieces are base64 text).
  const FRAG_BUDGET = 2 * FRAG_MAX_PARTS * FRAG_PART;
  // Stateful filter: feed every parsed inbound message with its sender key;
  // frag pieces buffer and return null until the last one completes the
  // original message. Non-frag messages pass straight through. The returned
  // function carries stats() -> { bytes, msgs } (what it holds right now).
  // Partials are bounded PER SENDER (a sender can only starve itself): FRAG_PER_SENDER at once each (a new one past that
  // releases that sender's own least recently fed), FRAG_PARTIALS in all; over FRAG_BUDGET the heaviest sender's least
  // recently fed partial goes first. A partial's age is from its LAST piece (an idle limit, not a total one: a 25 MB
  // video paced over a slow uplink takes a minute), every call sweeps, and forget(sender) frees a departed peer's at once.
  const FRAG_PER_SENDER = 4, FRAG_PARTIALS = 32, FRAG_IDLE_MS = 30000;
  const makeDefrag = (onProgress) => {
    const bufs = new Map(); // sender|fid -> { sender, parts, got, n, at, bytes }
    let held = 0;           // chars held across every partial
    const refused = new Map(); // sender -> partials refused or released (the page's evidence)
    const drop = (key, b) => { bufs.delete(key); held -= b.bytes; };
    const shed = (key, b) => { drop(key, b); refused.set(b.sender, (refused.get(b.sender) || 0) + 1); };
    const sweep = () => { const now = Date.now(); for (const [k, v] of bufs) if (now - v.at > FRAG_IDLE_MS) drop(k, v); }; // stale partials
    const stalest = (want) => { let bk = null, bb = null; for (const [k, v] of bufs) if (want(v) && (!bb || v.at < bb.at)) { bk = k; bb = v; } return bk ? [bk, bb] : null; };
    const heaviest = () => { const by = new Map(); for (const v of bufs.values()) by.set(v.sender, (by.get(v.sender) || 0) + v.bytes); let w = null, wb = -1; for (const [s, n] of by) if (n > wb) { w = s; wb = n; } return w; };
    const defrag = (m, sender) => {
      if (!m || m.t !== 'frag') return m;
      sweep();
      const n = m.n | 0, i = m.i | 0;
      // an honest sender never cuts a piece longer than FRAG_PART: a longer one is refused before it is held
      if (typeof m.p !== 'string' || m.p.length > FRAG_PART || typeof m.fid !== 'string' || n < 2 || n > FRAG_MAX_PARTS || i < 0 || i >= n) return null;
      const who = String(sender), key = who + '|' + m.fid;
      let b = bufs.get(key);
      if (!b) {
        let mine = 0; for (const v of bufs.values()) if (v.sender === who) mine++;
        if (mine >= FRAG_PER_SENDER) { const o = stalest((v) => v.sender === who); if (o) shed(o[0], o[1]); }
        if (bufs.size >= FRAG_PARTIALS) { refused.set(who, (refused.get(who) || 0) + 1); return null; } // bounded count in all
        b = { sender: who, parts: new Array(n), got: 0, n, at: Date.now(), bytes: 0 };
        bufs.set(key, b);
      }
      if (b.n !== n) { shed(key, b); return null; } // inconsistent sender
      if (b.parts[i] !== undefined) {
        if (b.parts[i] === m.p) return null; // the same piece twice (a re-send, a second path): already held, nothing to do
        shed(key, b); return null;           // a DIFFERENT payload at a held index: inconsistent sender
      }
      while (held + m.p.length > FRAG_BUDGET) { // over budget: the heaviest sender's stalest partial goes (it may be this one)
        const w = heaviest(), o = w === null ? null : stalest((v) => v.sender === w);
        if (!o) break;
        shed(o[0], o[1]);
        if (o[0] === key) return null;
      }
      b.parts[i] = m.p; b.got++; b.bytes += m.p.length; held += m.p.length; b.at = Date.now();
      if (onProgress) { try { onProgress(m.fid, b.got, b.n); } catch (e) {} }
      if (root.__fragDebug) console.error('[defrag] ' + key + ' ' + b.got + '/' + b.n);
      if (b.got < b.n) return null;
      drop(key, b);
      try { return JSON.parse(b.parts.join('')); } catch (e) { if (root.__fragDebug) console.error('[defrag] PARSE FAIL ' + key); return null; }
    };
    defrag.forget = (sender) => { const who = String(sender); for (const [k, v] of bufs) if (v.sender === who) drop(k, v); refused.delete(who); };
    defrag.stats = () => ({ bytes: held, msgs: bufs.size, refused: Object.fromEntries(refused) });
    return defrag;
  };

  // ---- ids ------------------------------------------------------------------
  // One short code is the whole capability: session identity, join right, AND
  // encryption key all derive from it. The alphabet drops lookalikes (0/O,
  // 1/l/i) so codes survive being read aloud.
  const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
  function shortCode(len) {
    // 31^16 ≈ 2^79. The code is the link SECRET: the relay routes on
    // SHA-256(code).slice(0,20) and an unlocked room's key is derived from
    // the code alone, so a relay operator holding a session id could search
    // 2^49 candidates (ten characters) offline and read the room. Sixteen
    // characters put that out of reach; a URL grows by six characters.
    const n = len || 16;
    const buf = new Uint8Array(n);
    (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(buf) : buf.forEach((_, i) => (buf[i] = i * 7));
    let s = '';
    for (let i = 0; i < n; i++) s += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
    return s;
  }
  // A HOST PASSWORD the lobby offers a new hosted room. The room's verifier V is public in every link, so the
  // password is guessed offline against it (the PBKDF2 in the core only slows each guess): 18 characters of the
  // lookalike-free alphabet are 89 bits, out of reach. Still typed by hand (never handed out): three groups of six.
  // Unbiased (a byte of 248 or more is drawn again); no crypto means no password, never a predictable one.
  const HOST_PW_GROUPS = 3, HOST_PW_GROUP = 6;
  // Is this one of hostPassword()'s own? Its shape says so: three groups of six from its alphabet (the lobby's old
  // suggestion was three words and a number; a person's own words are no 89 bits).
  const hostPasswordOk = (p) => { const g = String(p || '').split('-'); return g.length === HOST_PW_GROUPS && g.every((x) => x.length === HOST_PW_GROUP && Array.from(x).every((c) => CODE_ALPHABET.indexOf(c) >= 0)); };
  function hostPassword() {
    const want = HOST_PW_GROUPS * HOST_PW_GROUP, lim = 256 - (256 % CODE_ALPHABET.length);
    const out = [];
    while (out.length < want) {
      const buf = new Uint8Array(32);
      root.crypto.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < want; i++) if (buf[i] < lim) out.push(CODE_ALPHABET[buf[i] % CODE_ALPHABET.length]);
    }
    const g = [];
    for (let i = 0; i < want; i += HOST_PW_GROUP) g.push(out.slice(i, i + HOST_PW_GROUP).join(''));
    return g.join('-');
  }
  // High-entropy random hex — host secrets (never shown to a human, never in
  // the link; only a SHA-256 prefix, the verifier, travels).
  function randHex(bytes) {
    const b = new Uint8Array(bytes || 24);
    if ((root.crypto || {}).getRandomValues) root.crypto.getRandomValues(b); else for (let i = 0; i < b.length; i++) b[i] = (i * 137 + 11) & 255;
    return GifOS.std.hex(b);
  }
  const enc = (s) => new TextEncoder().encode(String(s));
  const hex = (buf) => GifOS.std.hex(buf);
  function sha256hex(s) {
    if (!(root.crypto && root.crypto.subtle)) return Promise.resolve('');
    return root.crypto.subtle.digest('SHA-256', enc(s)).then(hex);
  }
  function sha256hexOfBytes(u8) {
    if (!(root.crypto && root.crypto.subtle)) return Promise.resolve('');
    return root.crypto.subtle.digest('SHA-256', u8).then(hex);
  }
  // THE ID OF A KEY IS A HASH OF THE KEY, NOT OF ITS SPELLING. A public key
  // travels as base64, and base64 is not canonical: padding or no padding,
  // '+/' or '-_', a stray newline — every spelling decodes to the same 32
  // bytes, and hashing the STRING gave one key as many ids as it has
  // spellings. So the peer id and the room verifier are SHA-256 over the raw
  // bytes; a spelling that does not decode has no id at all. Every reader
  // (peers, both relays, the tests) hashes the same 32 bytes.
  function keyBytes(pubB64) {
    const u = bufOfB64(String(pubB64 || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, ''));
    if (u.length !== 32) throw new Error('not a 32-byte public key');
    return u;
  }
  async function keyId(pubB64) { return sha256hexOfBytes(keyBytes(pubB64)); }
  async function keyVerifier(pubB64) { return (await keyId(pubB64)).slice(0, 24); }

  // ---- derive, don't send ----------------------------------------------------
  // DS is the derivation version tag. Bumping it is a FLAG DAY on purpose.
  const DS = 'gifos-net-4'; // FLAG DAY 2026-09-02: key ids and room verifiers hash the RAW public key (keyId), and the room password is STRETCHED (PBKDF2) before any derivation. (gifos-net-2, 2026-08-01: one derivation, app rooms on the mesh, star deleted.)
  const dsHash = (label, data) => sha256hex(DS + '|' + label + '|' + data);
  async function aesKey(label, secret) {
    if (!(root.crypto && root.crypto.subtle)) return null;
    const d = await root.crypto.subtle.digest('SHA-256', enc(DS + '|' + label + '|' + secret));
    const k = await root.crypto.subtle.importKey('raw', d, 'AES-GCM', false, ['encrypt', 'decrypt']);
    keyNames.set(k, GifOS.std.hex(new Uint8Array(await root.crypto.subtle.digest('SHA-256', d))));
    return k;
  }
  // Two derivations of one key are two objects, and a key cannot be read back: each carries a hash that names it, in this page only.
  const keyNames = new WeakMap();
  const sameKey = (a, b) => a === b || (keyNames.has(a) && keyNames.get(a) === keyNames.get(b));
  // App session (join): everything derives from the LINK SECRET lsec — the
  // code=<code> of an app room's link (self-healing alone, owned with its room and verifier). The
  // session id of an OWNED link is "<room>.<verifier>" (the relay's host gate
  // reads the verifier off it) and carries no secret, so it is NOT derived
  // here — only the token and key are.
  // (deriveJoin DELETED — one-runtime step 6: ONE derivation for every room.
  // App rooms derive via deriveMeet with an 'app~' room string; lane ids are
  // plain strings — the room key seals transport, the owner key signs state.)
  // Meeting: the room code (+ the admin verifier, which is part of the room's
  // identity) derives the sid the relay routes on, the token occupants must
  // match, and the room key. The verifier is re-appended after the derived
  // hex so the relay's verifierOf(sid) keeps reading it off the tail.
  //
  // THE DOOR LOCK IS CRYPTOGRAPHY (docs/meet-security.md §LOCK): a LOCKED room's E2E key
  // mixes the password into the derivation — without the password you cannot
  // READ the room, no matter what you hold or which door you talk past. The
  // relay's proof check remains a courtesy gate only (fail fast with a clear
  // error). Distinct label ('meet-e2e-pw') so unlocked rooms derive exactly
  // as before and app-session derivations are untouched; changing a room's
  // password RE-KEYS it (deriveMeetKey is the rotation primitive). sid/token
  // deliberately stay password-free — routing identity must not move when
  // the room re-keys.
  // THE PASSWORD IS STRETCHED BEFORE IT IS USED ANYWHERE. A room password is
  // human-chosen, and both things derived from it are visible to an
  // adversary: the relay stores every occupant's proof, and every sealed
  // frame is ciphertext under the key. With one plain SHA-256 either one was
  // an offline dictionary attack at native hash speed for any past link
  // holder. PBKDF2-SHA256 at 310k iterations (the admin path's cost,
  // deriveAdminKey) with a room-and-verifier salt turns the password into
  // 256 bits once; the key and the proof derive from THOSE bits under their
  // own labels, so neither reveals the other. Memoised per (room, av, pw):
  // a session re-derives both several times, and 310k iterations is a
  // visible pause on a phone. Empty password → empty stretch (no work).
  const PW_ITER = 310000;
  const stretched = new Map();
  function stretchPw(roomCode, av, pw) {
    if (!pw) return Promise.resolve('');
    const mk = roomCode + '|' + (av || '') + '|' + pw;
    if (stretched.has(mk)) return stretched.get(mk);
    const p = (async () => {
      if (!(root.crypto && root.crypto.subtle)) throw new Error('WebCrypto is required to derive a room key');
      const km = await root.crypto.subtle.importKey('raw', enc(pw), 'PBKDF2', false, ['deriveBits']);
      const salt = enc(DS + '|meet-pw-stretch|' + roomCode + '|' + (av || ''));
      const bits = await root.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PW_ITER }, km, 256);
      return GifOS.std.hex(new Uint8Array(bits));
    })();
    stretched.set(mk, p);
    p.catch(() => stretched.delete(mk));
    return p;
  }
  function deriveMeetKey(roomCode, av, pw) {
    const base = roomCode + '|' + (av || '') + cTag();
    if (!pw) return aesKey('meet-e2e', base);
    return stretchPw(roomCode, av, pw).then((s) => aesKey('meet-e2e-pw', base + '|' + s));
  }
  // THE SEAT KEY (docs/meet-security.md §SEAT). The room key above is what a link (and a typed password) derives:
  // it opens the door. What people say and share in a meeting is sealed under a second key that mixes in the seat
  // key: 256 random bits minted in the room and handed only to a page the room has seated, over that pair's own
  // authenticated channel. It is never derived from the link and never sent to a server, so a page that holds the
  // link but no seat reads door frames and nothing else. The room material stays in the derivation, so a password
  // change moves this key too. `kid` names a seat key on the wire (a hash prefix: it gives nothing away).
  const mintSeatKey = () => randHex(32);
  const seatKeyOk = (hex) => typeof hex === 'string' && /^[0-9a-f]{64}$/.test(hex);
  function seatKid(hex) { return dsHash('meet-seat-kid', hex).then((h) => h.slice(0, 16)); }
  function deriveSeatKey(roomCode, av, pw, seatHex) {
    if (!seatKeyOk(seatHex)) return Promise.resolve(null);
    const base = roomCode + '|' + (av || '') + cTag();
    return (pw ? stretchPw(roomCode, av, pw) : Promise.resolve('')).then((s) => aesKey('meet-seat', base + '|' + s + '|' + seatHex));
  }
  // A member's word in a request it sends where no channel of the room reaches (a relayed pipe's ask): a keyed hash
  // over the room, the asker's own id and a nonce, under the seat key. Only a holder of the seat key can make it and
  // it speaks for that one id. 43 characters, as a link's other tokens.
  function seatLinkMac(seatHex, roomCode, av, pid, nonce) {
    if (!seatKeyOk(seatHex)) return Promise.resolve('');
    const msg = roomCode + '|' + (av || '') + cTag() + '|' + String(pid) + '|' + String(nonce);
    return dsHash('meet-seat-link-i', seatHex + '|' + msg).then((i) => dsHash('meet-seat-link', seatHex + '|' + i)).then((h) => h.slice(0, 43));
  }
  function deriveMeet(roomCode, av, pw) {
    const base = roomCode + '|' + (av || '') + cTag();
    return Promise.all([dsHash('meet-sid', base), dsHash('meet-tok', base), deriveMeetKey(roomCode, av, pw || '')])
      .then(([sid, tok, key]) => ({ sid: sid.slice(0, 20) + (av ? '.' + av : ''), tok: tok.slice(0, 24), key }));
  }
  // The verifier a session id was built with ('' for an open room): whether a room is hosted is a fact of the id its
  // people share, never a flag somebody sends. The shape is the link's (js/core/link.js, v=).
  function sidVerifier(sid) { const m = /\.([a-f0-9]{16,64})$/.exec(String(sid || '')); return m ? m[1] : ''; }
  // The room password never reaches the relay either: the relay only ever
  // compares occupants' PROOFS for equality. Room-salted so equal passwords
  // in different rooms leave different proofs.
  function meetPwProof(roomCode, av, pw) {
    if (!pw) return Promise.resolve('');
    return stretchPw(roomCode, av, pw).then((s) => dsHash('meet-pw', roomCode + '|' + (av || '') + '|' + s));
  }
  // The GENESIS KEY (healing-laws R3): a throwaway, high-entropy PERSONAL token a
  // newcomer mints and presents on its first knock. The first knocker to meet an
  // EMPTY relay registry has H(key) recorded as the meeting INSTANCE's identity;
  // every Section-1 seat later re-knocks with the learned genesis key to join the
  // greeter pool. It is NOT derived from the room — arrival order, not the URL,
  // decides genesis — and carries no decryption power (the URL+pw key seals the
  // greeter list; this only serialises founding, so one URL-instance has exactly
  // one home). A fork is a different key. 24 bytes = 192 bits, unforgeable.
  const mintGenesisKey = () => randHex(24);

  // ---- authority is a signature (docs/meet-security.md §SIG) -----------------
  // Admin power used to exist only as the relay's adm:true stamp — nothing a
  // peer could check. Now the PBKDF2 bits derived from the admin password are
  // the SEED of a deterministic Ed25519 keypair; the room verifier V commits
  // to the PUBLIC key (24-hex prefix of its SHA-256, same URL shape as
  // before); admins SIGN their moderation orders. Any peer — and the relay
  // itself — verifies the same proof: H(pub) startsWith V, signature valid.
  // No third party, no stamp, and the secret never leaves the device (the
  // old scheme put K itself in the socket URL).
  //
  // Signing canonicalization: the SIGNED BYTES are an exact JSON string the
  // sender minted (sp); receivers verify the string then parse it — key-order
  // ambiguity never enters the trust path.
  // All three route through THE ONE Ed25519 DOOR (gifos-ed.js): native
  // WebCrypto where the browser has it, the vendored byte-identical JS signer
  // where it does not (the old-iPhone path). Same wire format either way —
  // {sp, sig, pub} blocks from the two engines cross-verify.
  const hexBytes = (hex) => { const u = new Uint8Array(hex.length >> 1); for (let i = 0; i < u.length; i++) u[i] = parseInt(hex.substr(i * 2, 2), 16); return u; };
  const gifosEd = () => {
    // node (unit suites): pull the door in on demand so require order never matters
    if (!GifOS.ed && typeof document === 'undefined' && typeof require === 'function') { try { require('./gifos-ed.js'); } catch (e) {} }
    if (!GifOS.ed) throw new Error('gifos-ed.js must load before gifos-net.js');
    return GifOS.ed;
  };
  async function edKeysFromSeedHex(seedHex) {
    const seed = hexBytes(String(seedHex).slice(0, 64));
    const k = await gifosEd().keysFromSeed(seed);
    // pub: the raw 32-byte public key (nothing consumed the old CryptoKey handle)
    const pubB64 = b64ofBuf(k.pubRaw);
    const verifier = (await sha256hexOfBytes(k.pubRaw)).slice(0, 24); // = keyVerifier(pubB64)
    return { priv: k.priv, pub: k.pubRaw, pubB64, verifier };
  }
  async function edSign(priv, str) {
    const sig = await gifosEd().sign(priv, enc(str));
    return b64ofBuf(sig);
  }
  async function edVerify(pubB64, sigB64, str) {
    try {
      return await gifosEd().verify(bufOfB64(pubB64), bufOfB64(sigB64), enc(str));
    } catch (e) { return false; }
  }
  // One check, used by peers AND the relay: does this pubkey commit to the
  // room's verifier, and did it sign these bytes?
  async function edProven(av, pubB64, sigB64, str) {
    if (!av || !pubB64 || !sigB64 || typeof str !== 'string') return false;
    try { if ((await keyVerifier(pubB64)) !== String(av).toLowerCase()) return false; } catch (e) { return false; }
    return edVerify(pubB64, sigB64, str);
  }

  // ---- sealed frames ---------------------------------------------------------
  // One envelope for every content frame, over every path: AES-256-GCM under
  // the session key. On P0 this doubles DTLS — cheap, and it removes the whole
  // category of "plaintext accidentally took the wrong path" bugs; on P1 the
  // forwarding friend carries ciphertext; the sealed bootstrap frames the relay
  // carries are ciphertext too.
  const b64ofBuf = (buf) => GifOS.std.b64(buf);
  const bufOfB64 = (b) => {
    const s = atob(b); const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  // Binary-safe (de)serialization lives in GifOS.store (the one module loaded on
  // every page); seal/open use it so a Uint8Array db value — e.g. My Media's
  // stored photo/video bytes — survives the mesh instead of turning into a
  // mangled {"0":..} object. Fall back to plain JSON if store isn't present.
  const packJSON = (obj) => (GifOS.store && GifOS.store.packJSON ? GifOS.store.packJSON(obj) : JSON.stringify(obj));
  const unpackJSON = (str) => (GifOS.store && GifOS.store.unpackJSON ? GifOS.store.unpackJSON(str) : JSON.parse(str));

  // Additional authenticated data: the derivation tag, so a ciphertext is
  // only ever valid under this version's keys and labels.
  const SEAL_AAD = enc(DS + '|seal');
  async function seal(key, obj) {
    const iv = new Uint8Array(12);
    root.crypto.getRandomValues(iv);
    const ct = await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: SEAL_AAD }, key, enc(packJSON(obj)));
    return { e: 1, iv: b64ofBuf(iv), ct: b64ofBuf(ct) };
  }
  const isSealed = (m) => !!(m && m.e === 1 && typeof m.iv === 'string' && typeof m.ct === 'string');
  // The same envelope as bytes (base64 makes every sealed frame a third longer): 1, the length of the key's name, the name
  // (s, none under the room's key), the iv (12), the ciphertext. Gives the envelope seal() makes, or null.
  function openBytes(buf) {
    const u = new Uint8Array(buf), n = 2 + u[1];
    if (u[0] !== 1 || u.length < n + 28) return null;
    const m = { e: 1, iv: b64ofBuf(u.subarray(n, n + 12)), ct: b64ofBuf(u.subarray(n + 12)) };
    if (n > 2) m.s = GifOS.std.text(u.subarray(2, n));
    return m;
  }
  async function open(key, m) {
    if (!isSealed(m) || !key) return null;
    try {
      const pt = await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: bufOfB64(m.iv), additionalData: SEAL_AAD }, key, bufOfB64(m.ct));
      return unpackJSON(new TextDecoder().decode(pt));
    } catch (e) { return null; } // wrong key or tampered — drop silently
  }

  // ---- ordered async pipelines ----------------------------------------------
  // seal()/open() are async; two racing promises could reorder a sender's
  // frames. A chain runs jobs strictly FIFO so crypto never reorders traffic.
  function makeChain() {
    let q = Promise.resolve();
    return (job) => { q = q.then(job).catch(() => {}); return q; };
  }

  // ---- the scale constants (docs/healing-laws.md + docs/media-plane.md) ------
  // Structure emerges from THESE NUMBERS, never from code that asks "is this
  // room big?" (per-node invariants, no global modes). Tests and rehearsals
  // override via window.GIFOS_SCALE — the same idiom as GIFOS_CONN — so ten
  // browsers at C=2 exercise a four-level tree: the K-sweep doctrine. The
  // small case must equal today's behavior by ARITHMETIC (empty sets,
  // degenerate folds), never by branching.
  const SCALE = Object.assign({
    // C is THE shape constant — the stadium's whole geometry derives from it:
    // a row seats C people, a section is a C×C block of uniform seats, and each
    // seat roots a child section one level down (no root, no deacons — see
    // docs/healing-laws.md). Per-device link count (bounded: C-1 row-mates +
    // cross + up/down) and fold fan-out are CONSEQUENCES of the arithmetic,
    // never separate knobs. MUST equal C in relay/src/relay.js + test/servers/relay-local.js.
    C: 5,
    // The fold frame budget: 756×1344 = 1,016,064 px — the smallest 9:16
    // frame past ONE MILLION PIXELS, on purpose: a million people in the
    // room, and every one of them is a pixel of the fold. PORTRAIT, because
    // the congregation is on phones: a fold fills the phone's width and
    // runs TALL — the crowd continues below the fold, and you scroll down
    // through it. Phones decode ~1MP hardware-accelerated; one fold per
    // edge, each way, forever.
    COMP_W: 756,
    COMP_H: 1344,
    COMP_FPS: 8,  // composites are secondary tiles — 8fps halves the packer's CPU vs 12 with no perceptible loss (was 12)
    HB: 4000,         // status heartbeat ms — the gossip pulse everything idempotent rides
  }, root.GIFOS_SCALE || {});
  // C is the room's shape: a real meeting is C=5. A different C (2..5) comes only from a DEBUG page
  // (DEBUG=on in the URL, or the tab's sticky gifos_debug) that also set window.GIFOS_SCALE.C before
  // load: never from the wire or a link alone. The mesh reads it once (GifOS.meshC, js/mesh/topo.js),
  // and every page of a room must carry the same C: deriveMeet folds a C other than 5 into the room's
  // session id, token and key, so pages that disagree land in different relay sessions and never meet.
  {
    let dbg = false;
    try { dbg = /(?:^|[#&?])debug=(?:on|1|true)/i.test(root.location.hash + root.location.search); } catch (e) {}
    try { if (!dbg) dbg = root.sessionStorage.getItem('gifos_debug') === '1'; } catch (e) {}
    const c = SCALE.C;
    SCALE.C = dbg && Number.isInteger(c) && c >= 2 && c <= 5 ? c : 5;
    GifOS.meshC = SCALE.C;
  }
  // '' in a real room (C=5: the derivation is the one every client has always used); else the C tag.
  const cTag = () => (SCALE.C === 5 ? '' : '|C' + SCALE.C);

  // ---- the mesh topology as arithmetic (port of test/sim/topo.h) ------------------
  // A coordinate is { pc, r, i }: pc the SECTION path encoded as an integer, r
  // the row (0..C-1), i the column (0..C-1). Path encoding: '' = 0; appending
  // digit d (0..C-1) => pc*6 + (d+1) (base-6 leaves headroom past C=5). So
  // parentPath(pc) = floor((pc-1)/6), lastDigit(pc) = (pc-1)%6. Every heal and
  // every media link derives from THESE functions — no seat ever "asks" the
  // structure, it computes it. Mirrors test/sim/topo.h exactly (verified by
  // test/unit/topo.js); the ONLY divergence is ckey returns a STRING map key (JS
  // has no uint64 — the sim packs the same fields into a 64-bit int for speed).
  const topo = (() => {
    const Cn = () => SCALE.C;
    const childPath = (pc, d) => pc * 6 + (d + 1);
    const parentPath = (pc) => Math.floor((pc - 1) / 6);
    const lastDigit = (pc) => (pc - 1) % 6;
    // Q2 COMPACTION: tree depth of a section path (Section 1 == 0). "Shallower" =
    // smaller depth = closer to the home; a compacting leaf moves only to a
    // STRICTLY shallower row, so depth is a monotone-decreasing potential.
    // (test/sim/topo.h pcDepth)
    // A peer's frame can carry ANY pc. For a negative or fractional one
    // parentPath is a fixed point (floor((-1-1)/6) = -1), so a bare `while
    // (pc)` never ends — on the receiver's main thread. Anything that is not
    // a natural number reads as deeper than any real seat (MAXDEPTH is 12).
    const pcDepth = (pc) => { if (!Number.isInteger(pc) || pc < 0) return 99; let d = 0; while (pc > 0) { pc = parentPath(pc); d++; } return d; };
    const isRoot = (c) => c.pc === 0;
    // Map key (string, not uint64). The same coord is asked for this string
    // on every beat — intern it. r/i are columns of C (5, and the K-sweep's
    // small C); anything wider skips the cache and still returns the string.
    const ckCache = new Map();
    const ckey = (c) => {
      if ((c.r | 0) === c.r && (c.i | 0) === c.i && c.r >= 0 && c.r < 256 && c.i >= 0 && c.i < 256 && (c.pc | 0) === c.pc && c.pc >= 0 && c.pc < 0x8000000) {
        const n = c.pc * 65536 + c.r * 256 + c.i;
        let s = ckCache.get(n);
        if (s !== undefined) return s;
        s = c.pc + '_' + c.r + '_' + c.i;
        if (ckCache.size > 16384) ckCache.clear();
        ckCache.set(n, s);
        return s;
      }
      return c.pc + '_' + c.r + '_' + c.i;
    };
    const unck = (k) => { const p = k.split('_'); return { pc: +p[0], r: +p[1], i: +p[2] }; };
    const eq = (a, b) => a.pc === b.pc && a.r === b.r && a.i === b.i;
    // up: column-0 (head) only, and Section 1 (pc==0) has no up. null if none.
    const up = (s) => (s.i !== 0 || s.pc === 0) ? null : { pc: parentPath(s.pc), r: s.r, i: lastDigit(s.pc) };
    // down: every seat has one — to a child head, whose up is exactly this edge.
    const down = (s) => ({ pc: childPath(s.pc, s.i), r: s.r, i: 0 });
    const rowMates = (s) => { const out = []; const C = Cn(); for (let j = 0; j < C; j++) if (j !== s.i) out.push({ pc: s.pc, r: s.r, i: j }); return out; };
    // W7: column-mates — every seat sharing my column across the OTHER rows
    // (heads included, no diagonal). This is the extra half of the Section-1
    // rook's graph. Section 1 (pc==0) ONLY, so colMates is EMPTY for pc!=0.
    // (test/sim/topo.h colMates)
    const colMates = (s) => { const out = []; if (s.pc !== 0) return out; const C = Cn(); for (let j = 0; j < C; j++) if (j !== s.r) out.push({ pc: s.pc, r: j, i: s.i }); return out; };
    // Max owned-link degree of any seat: Section 1 is the C×C ROOK'S GRAPH (W7):
    // C-1 row + C-1 column + 1 down = 2C-1 = 9. Deep sections keep the sparse
    // C+1 bound. 2C-1 dominates. (test/sim/topo.h MAXLINKS)
    const MAXLINKS = () => 2 * Cn() - 1;
    // ownedLinks:
    //  Section 1 (pc==0): the C×C ROOK'S GRAPH — rowMates(C-1) + colMates(C-1) +
    //    down. Uniform degree 2C-1 = 9, 8-edge-connected, no up (nothing above
    //    the home). Heads are NOT special.
    //  Deep (pc!=0): rowMates(C-1) + up?(1) + down — sparse, C+1 bound.
    const ownedLinks = (s) => {
      const out = rowMates(s);
      if (s.pc === 0) { for (const m of colMates(s)) out.push(m); out.push(down(s)); return out; }
      const u = up(s); if (u) out.push(u); out.push(down(s)); return out;
    };
    const isHead = (s) => s.i === 0;
    return { childPath, parentPath, lastDigit, pcDepth, isRoot, isHead, ckey, unck, eq, up, down, rowMates, colMates, ownedLinks, MAXLINKS };
  })();

  // ---- THE RELAY LAW: a fixed list of message types, one fixed size ----------
  // A member-to-member relay frame is {t:'peer', to, ty, msg}: `ty` is the
  // type in the clear, `msg` is sealed under the room key. The relay carries
  // exactly these types and refuses every other:
  //   boot      the bootstrap of a pair: a DataChannel-only session
  //             description reduced to its ICE ufrag, ICE password, setup
  //             role and session version (bootOf / sdpOfBoot)
  //   fp        the DTLS certificate fingerprint of that description (its
  //             own frame: with the credentials it does not fit the size)
  //   ice       one ICE candidate (iceOf / candOfIce), or the end mark
  //   name      the sender's screen name (also the dial request: "I am here,
  //             dial me")
  //   password  the room-password grant: the password and its epoch
  //   pwsig     the admin's signature over the grant (admin rooms)
  //   pwpub     the admin key's public half and the signature's timestamp
  //   pwby      the admin's peer id, named inside the signed statement
  //   tv        a TURN link's handshake between its two ends (js/meet-turn.js):
  //             the link name, a device tag, a seated vouch's parts, ready
  // Every sealed payload is padded to exactly RELAY_PLAIN_BYTES — 128 bytes,
  // what a screen name or a password needs — before it is sealed
  // (sealFixed), so every frame on the wire has the same length and the
  // relay can check it without opening anything: the ciphertext is
  // RELAY_PLAIN_BYTES + 16 (the AES-GCM tag) bytes, RELAY_CT_B64_LEN base64
  // characters, with a 12-byte IV (RELAY_IV_B64_LEN). Nothing that does not
  // fit is sent over the relay; what needs more than one frame (a bootstrap,
  // a signed grant) is several frames of listed types, each padded. The
  // media session (tracks, codecs, renegotiation, restarts) never touches
  // the relay: it is negotiated over the pair's own DataChannel once the
  // bootstrap has opened it (run.html sendSig).
  const RELAY_TYPES = ['boot', 'fp', 'ice', 'name', 'password', 'pwsig', 'pwpub', 'pwby', 'busy', 'tv'];
  const RELAY_PLAIN_BYTES = 128;
  const RELAY_IV_B64_LEN = 16;
  const RELAY_CT_B64_LEN = 4 * Math.ceil((RELAY_PLAIN_BYTES + 16) / 3);
  // Is this a relay frame of the law's shape? Checked by every receiving page
  // before anything is opened, and by the relay when its switch is on.
  function relayFrameOk(f) {
    if (!f || typeof f !== 'object' || RELAY_TYPES.indexOf(f.ty) < 0) return false;
    const m = f.msg;
    if (!m || typeof m !== 'object' || m.e !== 1 || typeof m.iv !== 'string' || typeof m.ct !== 'string') return false;
    if (Object.keys(m).length !== 3) return false;
    return m.iv.length === RELAY_IV_B64_LEN && m.ct.length === RELAY_CT_B64_LEN;
  }

  // ---- THE FRAME LAW: every frame a mesh socket may send, its exact field ----
  // set, and the cap of every field. A frame with any other verb, any field
  // outside its set, any field over its cap, or any sealed part not of the one
  // fixed size, is not a relay frame. RELAY_MAX_FRAME_LEN is the length (UTF-16
  // units of the serialized text) of the largest frame these shapes allow,
  // computed from them (relayMaxFrameLen), never typed by hand: the relay
  // checks it before it parses anything, and a page never sends more.
  const RELAY_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;          // a peer id (k_ + 40 hex) or a test id
  const RELAY_DEV_RE = /^[A-Za-z0-9_.-]{1,16}$/;         // a device tag
  const RELAY_ABS_RE = /^(\*|[A-Za-z0-9_.-]{1,16})$/;    // an abstain: a device tag, or '*' (every vote)
  const RELAY_GK_RE = /^[A-Za-z0-9_.-]{1,128}$/;         // a genesis key
  const RELAY_PROOF_RE = /^[\x21-\x7e]{0,64}$/;          // a password proof (printable, no spaces)
  const RELAY_SIG_RE = /^[A-Za-z0-9+/]{86}==$/;          // an Ed25519 signature, base64
  const RELAY_PUB_RE = /^[A-Za-z0-9+/]{43}=$/;           // an Ed25519 public key, base64
  const RELAY_ORDER = { sp: { str: 400 }, sig: { str: 88, re: RELAY_SIG_RE }, pub: { str: 44, re: RELAY_PUB_RE } }; // a signed admin order {sp, sig, pub}
  const RELAY_TICKET = { ticketJson: { str: 640, re: /^[\x20-\x7e]{1,640}$/ }, sig: { str: 88, re: RELAY_SIG_RE } }; // a meeting ticket (gifos-sub.js)
  const RELAY_KNOCK = { gk: { str: 128, re: RELAY_GK_RE, opt: 1 }, gblob: { sealedText: 1, opt: 1 }, dc: { one: ['1'], opt: 1 }, c: { one: ['0', '1', '2'], opt: 1 }, k: { str: 7, re: /^[0-9]{1,7}$/, opt: 1 }, ep: { str: 15, re: /^[0-9]{1,15}$/, opt: 1 } };   // dc: a deep seat called to the door (FHOP.8) registers for the call only; c: a row head on a capable device (a TURN pipe may end there); ep: its room's founding time
  const RELAY_SHAPES = {
    peer: { to: { str: 64, re: RELAY_ID_RE }, ty: { one: RELAY_TYPES }, msg: { sealed: 1 } },
    knock: RELAY_KNOCK,
    unlist: {},                                            // a seat that left Section 1 drops its greeter registration at once
    setpw: { pw: { str: 64, re: RELAY_PROOF_RE }, w: { obj: RELAY_ORDER, opt: 1 }, kn: { obj: RELAY_KNOCK, opt: 1 }, a: { one: ['1'], opt: 1 } },   // a: answer me (pwset) when the door has this lock (only to a relay whose `joined` says lk); kn: THE LOCK CARRIES ITS KEEPER, the setter's own knock (only to a relay whose `joined` says kn)
    votekick: { devs: { list: 24, item: { str: 16, re: RELAY_DEV_RE } }, abs: { list: 24, item: { str: 16, re: RELAY_ABS_RE }, opt: 1 } },
    tvouch: { to: { str: 16, re: RELAY_DEV_RE }, l: { str: 3, re: /^[lsc][0-9]{1,2}$/ } },   // a seated greeter asks the relay to vouch for one TURN link (gifos shared/turn-ticket.js)
    capture: { tk: { obj: RELAY_TICKET }, w: { obj: RELAY_ORDER } },   // an open room taken by a $5/$10 subscriber: the meeting ticket and an order signed by its key
    capren: { tk: { obj: RELAY_TICKET } },                             // the captor's renewed ticket
    acl: { tk: { obj: RELAY_TICKET }, hp: { obj: RELAY_ORDER, opt: 1 } },   // hp: a host who signed in after connecting proves the host key (HOSTLATE; only to a relay whose joined says hl:1)   // THE ROOM ACL: a meeting right for this meeting, shown so the relay adds its room-scoped permissions (docs/relay-lockdown.md "Meeting size: who decides")
    aclq: {},                                                          // THE LICENSE: read the room's permissions (hosted rooms); the relay answers {t:'acl', l, s}
    tvcnt: {},                                                         // THE DOOR'S COUNT: a listed room's host asks for gifos.tv ranking; the relay answers {t:'tvcnt', sp, sig}
    tdoors: { q: { list: 16, item: { str: 16, re: RELAY_DEV_RE }, opt: 1 } },   // the meeting's live subroom doors, signed by the relay for the TURN service; q: devices its signed answer says live or gone (a SUB.3 re-pipe ask)
  };
  function sealedOk(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m) || m.e !== 1 || typeof m.iv !== 'string' || typeof m.ct !== 'string') return false;
    if (Object.keys(m).length !== 3) return false;
    return m.iv.length === RELAY_IV_B64_LEN && m.ct.length === RELAY_CT_B64_LEN;
  }
  // A key whose value is `undefined` is NOT a field: JSON.stringify drops it,
  // so the frame on the wire never carries it. Judged as present it failed
  // the shape — a plain room's `{ t: 'setpw', pw, w: undefined }` (no admin
  // signature to attach) was refused by the wire's outbound check and never
  // sent, so a password set mid-call never reached the relay's door
  // (2026-10-20). The check judges the bytes that would be sent.
  function objOk(v, shape) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    for (const k of Object.keys(v)) if (v[k] !== undefined && !(k in shape)) return false;
    for (const k in shape) { if (!(k in v) || v[k] === undefined) { if (shape[k].opt) continue; return false; } if (!fieldOk(v[k], shape[k])) return false; }
    return true;
  }
  function fieldOk(v, sp) {
    if (sp.str != null) return typeof v === 'string' && v.length <= sp.str && (!sp.re || sp.re.test(v));
    if (sp.one) return typeof v === 'string' && sp.one.indexOf(v) >= 0;
    if (sp.sealed) return sealedOk(v);
    if (sp.sealedText) { if (typeof v !== 'string' || v.length > 4 * RELAY_CT_B64_LEN) return false; let o; try { o = JSON.parse(v); } catch (e) { return false; } return sealedOk(o); }
    if (sp.list) return Array.isArray(v) && v.length <= sp.list && v.every((x) => fieldOk(x, sp.item));
    if (sp.obj) return objOk(v, sp.obj);
    return false;
  }
  // The exact field set of a frame a mesh socket sends (the relay's inbound
  // check with the switch on; the wire's outbound check always).
  function relayVerbOk(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return false;
    const shape = RELAY_SHAPES[m.t];
    if (!shape) return false;
    const rest = {}; for (const k of Object.keys(m)) if (k !== 't') rest[k] = m[k];
    return objOk(rest, shape);
  }
  // The largest frame the shapes allow, serialized: a free string field at its
  // cap of quote characters (each escapes to two), a constrained one at its
  // cap, every list full, every sealed part at the fixed size.
  function relayMaxFrameLen() {
    const worst = (sp) => {
      if (sp.str != null) return sp.re ? 'a'.repeat(sp.str) : '"'.repeat(sp.str);
      if (sp.one) return sp.one.slice().sort((x, y) => y.length - x.length)[0];
      if (sp.sealed) return { e: 1, iv: 'a'.repeat(RELAY_IV_B64_LEN), ct: 'a'.repeat(RELAY_CT_B64_LEN) };
      if (sp.sealedText) return JSON.stringify({ e: 1, iv: 'a'.repeat(RELAY_IV_B64_LEN), ct: 'a'.repeat(RELAY_CT_B64_LEN) });
      if (sp.list) { const out = []; for (let i = 0; i < sp.list; i++) out.push(worst(sp.item)); return out; }
      if (sp.obj) { const o = {}; for (const k in sp.obj) o[k] = worst(sp.obj[k]); return o; }
      return null;
    };
    let max = 0;
    for (const t in RELAY_SHAPES) { const o = { t }; for (const k in RELAY_SHAPES[t]) o[k] = worst(RELAY_SHAPES[t][k]); max = Math.max(max, JSON.stringify(o).length); }
    return max;
  }
  const RELAY_MAX_FRAME_LEN = relayMaxFrameLen();

  // Does obj, padded, fit the fixed size? (The padding field costs 7 bytes.)
  // (An opened payload still carries its padding field `_`; it is left out
  // of the measure, as it is of every check.)
  const sansPad = (obj) => { if (obj && typeof obj === 'object' && '_' in obj) { const o = Object.assign({}, obj); delete o._; return o; } return obj; };
  const fitsFixed = (obj, bytes) => enc(packJSON(sansPad(obj))).length + 7 <= (bytes || RELAY_PLAIN_BYTES);
  // Seal obj padded to exactly `bytes` of plaintext. Resolves null when the
  // object does not fit: the caller then does not send it over the relay.
  async function sealFixed(key, obj, bytes) {
    const n = bytes || RELAY_PLAIN_BYTES;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || '_' in obj) return null;
    const pad = n - enc(packJSON(obj)).length - 7; // ,"_":"" is seven bytes
    if (pad < 0) return null;
    const padded = Object.assign({}, obj, { _: 'x'.repeat(pad) });
    if (enc(packJSON(padded)).length !== n) return null;
    return seal(key, padded);
  }
  // A screen name cut to what a name frame can carry (40 characters at most,
  // fewer when they are wide): the frame always fits.
  function relayNameFit(name) {
    let n = String(name || '').slice(0, NAME_MAX());
    while (n.length && !fitsFixed({ k: 'name', n })) n = n.slice(0, -1);
    return n;
  }
  // ---- a referral list that does not fit one frame ----
  // A declined uplink names up to C other peers to try (42 characters each);
  // one frame holds one. The list goes as several 'busy' frames, each
  // {k:'busy', i, n, ref:[ids]}: i of n, packed greedily so every frame fits.
  // No new relay type or frame size is involved, and the receiver rebuilds
  // the list only when all n pieces are in hand.
  function referralFrames(ids) {
    const list = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && RELAY_ID_RE.test(x));
    const parts = [];
    for (const id of list) {
      const last = parts[parts.length - 1];
      if (last && fitsFixed({ k: 'busy', i: 99, n: 99, ref: last.concat([id]) })) last.push(id);
      else if (fitsFixed({ k: 'busy', i: 99, n: 99, ref: [id] })) parts.push([id]);
    }
    return parts.map((ref, i) => ({ k: 'busy', i, n: parts.length, ref }));
  }
  // The inverse: the ids from a set of pieces in any order, or null when a
  // piece is missing, repeated, malformed, or from a different split.
  function referralJoin(frames) {
    if (!Array.isArray(frames) || !frames.length) return null;
    const n = frames[0] && frames[0].n, got = new Array(n);
    if (!Number.isInteger(n) || n < 1 || n > 16 || frames.length !== n) return null;
    for (const f of frames) {
      if (!f || f.k !== 'busy' || f.n !== n || !Number.isInteger(f.i) || f.i < 0 || f.i >= n || got[f.i] || !Array.isArray(f.ref) || !f.ref.every((x) => typeof x === 'string' && RELAY_ID_RE.test(x))) return null;
      got[f.i] = f.ref;
    }
    return [].concat(...got);
  }
  // ---- the bootstrap: a DataChannel-only session description, compacted ----
  const hexToB64 = (hex) => GifOS.std.b64(hex.split(':').map((h) => parseInt(h, 16)));
  const b64ToHex = (b64) => GifOS.std.hex(GifOS.std.unb64(b64)).toUpperCase().replace(/(..)(?!$)/g, '$1:');
  // bootOf(desc, v): { boot: {k:'boot', t:'o'|'a', u, w, s, v}, fp: {k:'fp',
  // v, fp} } for a session description whose only m-line is the data
  // channel; null for any other (a description carrying media never rides
  // the relay). v is the session version: it ties the two frames together
  // and is written into the rebuilt o= line.
  // re: a restart between two who hold each other's whole description: only the credentials travel, whatever its lines.
  function bootOf(desc, v, re) {
    const sdp = String((desc && desc.sdp) || '');
    const ms = sdp.split(/\r?\n/).filter((l) => l.startsWith('m='));
    if (!re && (ms.length !== 1 || !ms[0].startsWith('m=application'))) return null;
    const u = /\r?\na=ice-ufrag:(\S+)/.exec(sdp), w = /\r?\na=ice-pwd:(\S+)/.exec(sdp), fp = /\r?\na=fingerprint:sha-256 ([0-9A-Fa-f:]{95})/.exec(sdp), s = /\r?\na=setup:(\S+)/.exec(sdp);
    if (!u || !w || !fp || !s) return null;
    const boot = { k: 'boot', t: desc.type === 'offer' ? 'o' : 'a', u: u[1], w: w[1], s: s[1], v: v | 0 };
    const fpf = { k: 'fp', v: v | 0, fp: hexToB64(fp[1]) };
    return bootOk(boot) && fpOk(fpf) ? { boot, fp: fpf } : null;
  }
  function bootOk(b) {
    return !!(b && b.k === 'boot' && (b.t === 'o' || b.t === 'a') && typeof b.u === 'string' && /^[\x21-\x7e]{1,16}$/.test(b.u)
      && typeof b.w === 'string' && /^[\x21-\x7e]{1,40}$/.test(b.w) && /^(actpass|active|passive)$/.test(String(b.s))
      && Number.isInteger(b.v) && b.v >= 0 && b.v < 1e9 && fitsFixed(b));
  }
  function fpOk(f) {
    return !!(f && f.k === 'fp' && Number.isInteger(f.v) && f.v >= 0 && f.v < 1e9 && typeof f.fp === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(f.fp));
  }
  // The template both sides share: the rebuilt description is what the
  // sender's browser produced, minus nothing that matters to a data channel.
  function sdpOfBoot(b, f) {
    if (!bootOk(b) || !fpOk(f) || b.v !== f.v) return null;
    const sdp = ['v=0', 'o=- 1 ' + (b.v || 1) + ' IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=ice-ufrag:' + b.u, 'a=ice-pwd:' + b.w, 'a=ice-options:trickle',
      'a=fingerprint:sha-256 ' + b64ToHex(f.fp), 'a=setup:' + b.s, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
    return { type: b.t === 'o' ? 'offer' : 'answer', sdp };
  }
  // One ICE candidate, compact: foundation, component, transport, priority,
  // address, port, type and (TCP only) tcptype. The related address and the
  // trailing extensions are dropped; the receiver's browser needs none of them.
  const ICE_RE = /^candidate:([A-Za-z0-9+/]{1,32}) (\d) (udp|tcp|UDP|TCP) (\d{1,10}) ([A-Za-z0-9.:\-]{1,64}) (\d{1,5}) typ (host|srflx|prflx|relay)(?: raddr \S+ rport \d+)?((?: tcptype (?:active|passive|so))?)/;
  function iceOf(c) {
    const m = ICE_RE.exec(String((c && c.candidate) || ''));
    if (!m) return null;
    const f = { k: 'ice', c: m[1] + ' ' + m[2] + ' ' + m[3] + ' ' + m[4] + ' ' + m[5] + ' ' + m[6] + ' typ ' + m[7] + m[8] };
    return fitsFixed(f) ? f : null;
  }
  function candOfIce(f) {
    if (!f || f.k !== 'ice' || f.end || typeof f.c !== 'string' || !ICE_RE.test('candidate:' + f.c) || !fitsFixed(f)) return null;
    return { candidate: 'candidate:' + f.c, sdpMid: '0', sdpMLineIndex: 0 };
  }

  GifOS.net = {
    RELAY_TYPES, RELAY_PLAIN_BYTES, RELAY_IV_B64_LEN, RELAY_CT_B64_LEN, RELAY_MAX_FRAME_LEN, RELAY_SHAPES, relayFrameOk, relayVerbOk, fitsFixed, sansPad, sealFixed, relayNameFit, referralFrames, referralJoin,
    bootOf, bootOk, fpOk, sdpOfBoot, iceOf, candOfIce,
    ICE_SERVERS, hasP2P, holdSessionLock,
    steadySocket, relayTicket, warmTicket, solvePow, paySid, proxyFetch, payFetch, payReady, payTicket, BUSY_TEXT, PAY_BUSY_TEXT, RECONNECT_CAP_MS, RECONNECT_SLOW_CAP_MS, RECONNECT_HIDDEN_CAP_MS, RECONNECT_JITTER_MIN, RECONNECT_JITTER_MAX,
    FRAG_PART, FRAG_BUDGET, FRAG_PER_SENDER, FRAG_PARTIALS, FRAG_IDLE_MS, sendChunked, chunk, makeDefrag,
    shortCode, hostPassword, hostPasswordOk, CODE_ALPHABET, randHex, sha256hex, sha256hexOfBytes, keyId, keyVerifier,
    deriveMeet, sidVerifier, deriveMeetKey, sameKey, meetPwProof, mintGenesisKey, mintSeatKey, seatKeyOk, seatKid, deriveSeatKey, seatLinkMac,
    edKeysFromSeedHex, edSign, edVerify, edProven,
    seal, open, openBytes, isSealed, makeChain,
    SCALE, topo,
  };
})(typeof window !== 'undefined' ? window : globalThis);
