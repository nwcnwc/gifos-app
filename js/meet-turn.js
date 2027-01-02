/*
// Layer: Core.
 * meet-turn.js — the page side of a TURN link (0.9.26; gifos docs/turn-0926.md).
 *
 * A TURN link is an ordinary mesh link whose path runs through a TURN server.
 * The TURN server is a fallback for peers a firewall blocks (corporate and
 * school networks): meetings run peer to peer, and the media a TURN link
 * carries stays end-to-end encrypted; the server cannot read it.
 * SUBROOMS: each TURN link (a pipe) makes its own subroom, an ordinary room at
 * the relay with its own door, joined to the subroom it hangs from by that one
 * pipe, so a meeting's subrooms and pipes form a tree. A page that reaches no
 * greeter at its door asks the credential service (POST /v1/sub) with the
 * relay's signed list of the meeting's doors. It is shown the subrooms already
 * linked in and knocks each; it joins the first it reaches as an ordinary
 * joiner. Only when none is reachable is it granted a new subroom (or, for a
 * subroom whose pipe is gone, a new pipe for the same one), whose far end the
 * service picks among the meeting's capable row heads. The pure choices are
 * js/mesh/turn.js.
 *
 *   - Last resort. Only after the direct dial and every friend have failed for
 *     TURN_WAIT (the law's ticks), and never while a foreign greeter is reached.
 *   - Never double TURN (TURN.6). The end whose own network blocks direct
 *     connections is the TURN client; if neither is blocked the opener is the
 *     only client. A page that is not a client never puts a TURN server in
 *     that pair's connection settings.
 *   - Both ends, or nothing. A credential is for ONE end of ONE link and only
 *     for two fresh seated vouches from the relay, one per end, naming each
 *     other and the link. The ends swap them over the room's sealed signaling
 *     (relay frames of type `tv`) and each posts both to the credential
 *     service. Renewal needs fresh vouches again, so they are re-made while
 *     the link lives.
 *   - No video unvouched (TURN.11). Free TURN carries everything except
 *     video: the page sends no video track over an unvouched link. Every
 *     subscriber present vouches for X video links (room20 3, unlimited 6,
 *     streamer 20); the links take the pool in the deterministic order of
 *     js/mesh/turn.js turnVouchOrder, and a link that loses its vouch keeps
 *     video for TURN_VOUCH_GRACE. A vouched link moves to the paid pool.
 *   - Heal away (TURN.7). When a friend reaches the far end without TURN the
 *     link closes and friend-hop carries the pair.
 *   - The web path (TURN.18). A network that inspects web traffic lets no relay protocol out, only web-shaped
 *     traffic. A client end whose connection finds no path to its relay server within TURN_WEB_WAIT says so, and the
 *     link runs over a WebSocket to the same server instead (js/meet-tunnel.js), on the same credentials and under
 *     the same rules (no video unvouched, the pool's rate). Tried only after the relay protocol itself has failed.
 *   - Off the join path (TURN.10). Credentials are asked for only by seated
 *     pages, after joining. An error, a refusal (free-off, room-limit) or no
 *     answer means no link: the parts wait as before and ask again later.
 *
 * Everything here runs with its clock, network and page passed in (io), so
 * the same code runs in a page and in Node.
 */
(function (root) {
  'use strict';
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  const GifOS = (root.GifOS = root.GifOS || {});
  const isNode = typeof module === 'object' && !!module.exports && typeof require === 'function';
  const meshTurn = () => GifOS.meshTurn || (isNode ? require('./mesh/turn.js') : null);
  const meshConsts = () => GifOS.meshConsts || (isNode ? require('./mesh/consts.js') : null);

  const DEFAULT_WORKER = siteEnv().turn; 
  const WORKER_KEY = 'gifos_turn_worker'; // localStorage override: a self-hosted or test credential service
  const TM = (root.GifOS && root.GifOS.timings) || (isNode ? require('./timings.js') : {});   // every wait: js/timings.js, loaded before this file
  const FETCH_TIMEOUT_MS = TM.TURN_FETCH_TIMEOUT_MS;   // a credential answer slower than this is no answer
  const RETRY_BASE_MS = TM.TURN_RETRY_BASE_MS;         // first retry after about 2 s, doubling
  const RETRY_MAX_MS = TM.TURN_RETRY_MAX_MS;           // never longer than 5 minutes between tries
  const RENEW_KEEP_MS = TM.TURN_RENEW_KEEP_S * 1000;   // a renewal never starts in a credential's last part (its retries' room)
  const SIDE_MAX = 48;                    // ids per side a link end publishes (a fact rides one gossip frame)
  const STANDBY_SWITCH_MS = TM.TURN_STANDBY_SWITCH_MS;   // TURN.9: a dead server's link is on its standby within this
  const THROTTLE_LOOK_MS = TM.TURN_THROTTLE_LOOK_MS;     // TURN.13: a link end reads its send capacity this often
  const THROTTLE_UP_MS = TM.TURN_THROTTLE_UP_MS;         // TURN.13: capacity holds this long before video steps up again

  // ---- the credential service ------------------------------------------------

  // retryDelayMs(attempt, rand) → wait before try number attempt + 1 (attempt
  // counts failures, from 1): the step doubles from RETRY_BASE_MS to
  // RETRY_MAX_MS and the wait is a point of the step's upper half (rand in
  // [0,1)): never above the cap, never below half a step. One refusal that met
  // many pages at once (pool-full) spreads their retries over half a step at
  // every rung, the cap's too (the old 0.5-1.5 factor clipped half of every
  // capped wait to exactly the cap: those pages asked again in lockstep).
  function retryDelayMs(attempt, rand) {
    const n = Math.max(1, Math.floor(attempt || 1));
    const step = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(2, Math.min(n - 1, 20)));
    const r = typeof rand === 'number' && rand >= 0 && rand < 1 ? rand : 0.5;
    return Math.round(step * (1 + r) / 2);
  }

  // renewInMs(g, rand) → when to renew a grant { ttl, renewAfter } (seconds), from its arrival: at a point of the stretch
  // between renewAfter and RENEW_KEEP before expiry (rand in [0,1)). A free credential's expiry is cut to the Worker's
  // grid (TURN_FREE_WINDOW_S), so every free grant of a window says renewAfter = the next window's first second: renewing
  // there, every page of every meeting would ask the Worker (and its relay for vouches) in the same second. A grant with no
  // stretch (the paid pool: renewAfter leaves exactly RENEW_KEEP) renews at renewAfter, as before.
  // rand is the LINK's phase (linkPhase), not a draw per end: both ends' free grants share the grid's expiry, so with one
  // phase they renew in the same second and one fresh vouch from each end serves both asks (a vouch lives TURN_VOUCH_LIFE).
  // linkPhase(id) → a number in [0,1) both ends of a link derive alike from its id (FNV-1a): where in the window it renews.
  function linkPhase(id) { return fnv(String(id)) / 4294967296; }
  function renewInMs(g, rand) {
    const at = g.renewAfter * 1000, room = g.ttl * 1000 - RENEW_KEEP_MS - at;
    const r = typeof rand === 'number' && rand >= 0 && rand < 1 ? rand : 0;
    return room > 0 ? at + Math.round(room * r) : at;
  }

  // parseIce(body) → { iceServers, ttl, renewAfter, pool, link } or null. Anything that is not a
  // well-formed grant (a refusal { unavailable }, a pending answer) is null.
  function parseIce(body) {
    if (!body || typeof body !== 'object' || body.unavailable || body.pending) return null;
    const list = body.iceServers;
    if (!Array.isArray(list) || !list.length || list.length > 4) return null;
    const servers = [];
    for (const s of list) {
      if (!s || typeof s.username !== 'string' || typeof s.credential !== 'string') return null;
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => typeof u === 'string' && /^turns?:/i.test(u));
      if (!urls.length) return null;
      servers.push({ urls, username: s.username, credential: s.credential });
    }
    const ttl = Number(body.ttl);
    if (!(ttl > 0)) return null;
    let renewAfter = Number(body.renewAfter);
    if (!(renewAfter >= 0 && renewAfter < ttl)) renewAfter = Math.floor(ttl * 0.9);
    // web: the hosts that carry this link over a WebSocket (TURN.18), when the service runs any. Optional.
    const web = [];
    if (Array.isArray(body.web)) for (const h of body.web.slice(0, 4)) if (typeof h === 'string' && WEB_HOST_RE.test(h)) web.push(h);
    return { iceServers: servers, ttl, renewAfter, pool: body.pool || null, link: body.link || null, web };
  }

  // A web path host: a host name or address, with an optional port. Never a path, a scheme or a user part.
  const WEB_HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,62}[A-Za-z0-9])?(:[0-9]{1,5})?$/;
  // webHostOk(h, mine) → may I connect to the web host the far end named? Only one my own grant lists, or a sibling of
  // one (the same service domain: its last three labels). My credential is shown to that host, so nothing else passes.
  function webHostOk(h, mine) {
    if (typeof h !== 'string' || !WEB_HOST_RE.test(h) || !Array.isArray(mine) || !mine.length) return false;
    if (mine.indexOf(h) >= 0) return true;
    const dom = (x) => { const n = x.split(':')[0]; if (/^[0-9.]+$/.test(n)) return null; const p = n.split('.'); return p.length >= 4 ? p.slice(-3).join('.').toLowerCase() : null; };
    const d = dom(h);
    return !!d && mine.some((m) => dom(m) === d);
  }

  // hasTurnServer(list) → does a connection setting name any TURN server?
  function hasTurnServer(list) {
    for (const s of list || []) {
      const urls = Array.isArray(s && s.urls) ? s.urls : [s && s.urls];
      for (const u of urls) if (/^turns?:/i.test(String(u || ''))) return true;
    }
    return false;
  }

  // workerBase(store) → the credential service's base URL: the override in
  // localStorage (WORKER_KEY) when one is set, else the GifOS service.
  function workerBase(store) {
    try {
      const st = store || root.localStorage;
      const v = String((st && st.getItem(WORKER_KEY)) || '').trim();
      if (v) return v.replace(/\/+$/, '');
    } catch (e) {}
    return DEFAULT_WORKER;
  }

  // askIce(fetchFn, url) → ask(body): the page's network call. JSON sent as
  // plain text is a simple cross-origin request (no preflight); no cookie. A DEBUG page adds t:1 (debugPage).
  // debugPage() → is this page in DEBUG mode (a test run)? Its asks then say t:1, the service's test marker: a
  // label for reading the counts, never a decision (the service answers a test exactly as any other ask).
  function debugPage() {
    try { const D = root.GifOS && root.GifOS.debugLog; if (D && D.pageWants) return !!D.pageWants().on; } catch (e) {}
    try { return !!root.location && (/(?:^|[#&?])debug=(?:on|1|true)/i.test(root.location.hash + root.location.search) || root.sessionStorage.getItem('gifos_debug') === '1'); } catch (e) { return false; }
  }
  function askIce(fetchFn, url) {
    return (body) => fetchFn(url || workerBase() + '/v1/ice', {
      method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(debugPage() && body && typeof body === 'object' ? Object.assign({}, body, { t: 1 }) : body),
      credentials: 'omit', cache: 'no-store', mode: 'cors',
    }).then((r) => r.json()).catch(() => null);
  }

  // askSub(fetchFn, url) → (body) → Promise<json>: the subroom ask (POST /v1/sub), the same simple request.
  function askSub(fetchFn, url) { return askIce(fetchFn, url || workerBase() + '/v1/sub'); }

  // createCredentials(o) → the credential client of one link end.
  // o = { ask(body) → Promise<json>, room, pool, now(), setTimer(fn, ms), clearTimer(h), random(),
  //       extra() → the fields of each ask ({vouch, peerVouch}, the paid pool's ticket), or null when
  //                 there is nothing to ask with yet (no fresh vouch from both ends): no ask, a retry;
  //                 may be a promise,
  //       onChange(kind),
  //       mem: { get() → entry | null, set(entry), clear() }: TURN.10.2 the wait of the SUBJECT asked for (createLinks keeps one
  //            per pool and link name, so a client made again for that link inherits it); finalMs: the wait after a final
  //            refusal (no-pipe, no-room: "the service holds no such thing"), the ladder's longest }
  // onChange kinds: 'ok' (first grant, or a grant after losing one), 'renewed'
  // (a fresh grant replaced a live one: move the link onto it), 'expired' (it
  // ran out with no renewal). state(): idle | pending | ok | down | lost.
  function createCredentials(o) {
    const now = o.now || (() => Date.now());
    const setTimer = o.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = o.clearTimer || ((h) => clearTimeout(h));
    const random = o.random || Math.random;
    const phase = o.phase || random;   // where in its window a renewal falls (createLinks: the link's own phase)
    const onChange = o.onChange || (() => {});
    let started = false, stopped = false, inFlight = false;
    let grant = null;          // { iceServers, issuedAt, renewAt, expiresAt, pool }
    let everHad = false, failures = 0, answered = false, refusal = null;
    const pool = o.pool || 'free';
    let tNext = null, tExpire = null;
    const mem = o.mem || null, finalMs = o.finalMs || RETRY_MAX_MS;
    function clearNext() { if (tNext != null) { clearTimer(tNext); tNext = null; } }
    function schedule(ms) { clearNext(); tNext = setTimer(() => { tNext = null; ask(); }, Math.max(0, ms)); }
    function ask() {
      if (stopped || inFlight) return;
      inFlight = true;
      const renew = !!grant;
      let settled = false, tOut = null, asked = false;
      const done = (body) => {
        if (settled) return;
        settled = true; inFlight = false;
        if (tOut != null) clearTimer(tOut);
        if (stopped) return;
        answered = true;
        const g = parseIce(body);
        if (!g) {
          refusal = body && typeof body === 'object' && body.unavailable ? String(body.unavailable).slice(0, 40) : (body && body.pending ? 'pending' : null);
          failures++;
          // TURN.10.2: a final refusal is not asked again before the ladder's longest wait (a named change forgets it: poke);
          // any other doubles as before. A wait that followed a real ask is the subject's: a client made again inherits it.
          const fin = refusal === 'no-pipe' || refusal === 'no-room';
          const w = fin ? finalMs + Math.round(finalMs * random() / 8) : retryDelayMs(failures, random());
          if (mem && asked) { try { mem.set({ failures, refusal, due: now() + w, final: fin }); } catch (e) {} }
          schedule(w);
          return;
        }
        failures = 0; refusal = null;
        if (mem) { try { mem.clear(); } catch (e) {} }
        const t = now();
        const had = !!grant;
        grant = { iceServers: g.iceServers, issuedAt: t, renewAt: t + renewInMs(g, phase()), expiresAt: t + g.ttl * 1000, pool: g.pool || pool, web: g.web || [] };
        everHad = true;
        schedule(grant.renewAt - t);
        if (tExpire != null) clearTimer(tExpire);
        const mine = grant;
        tExpire = setTimer(() => {
          tExpire = null;
          if (grant !== mine) return;
          grant = null; // the retries keep asking
          onChange('expired');
        }, mine.expiresAt - t);
        onChange(had ? 'renewed' : 'ok');
      };
      tOut = setTimer(() => { tOut = null; done(null); }, FETCH_TIMEOUT_MS);
      let p;
      try {
        const go = (more) => {
          if (more == null || stopped || settled) return null;
          asked = true;
          return o.ask(Object.assign({ room: String(o.room), pool }, renew ? { renew: true } : {}, more));
        };
        const more = o.extra ? o.extra() : {};
        p = more && typeof more.then === 'function' ? Promise.resolve(more).then(go) : Promise.resolve(go(more));
      } catch (e) { p = Promise.resolve(null); }
      p.then((b) => done(b), () => done(null));
    }
    return {
      start() {
        if (started || stopped) return; started = true;
        // TURN.10.2: the subject's wait outlives the client that was refused: one made again for the same link asks when it ends
        const m = mem ? mem.get() : null;
        if (m && m.due > now()) { failures = m.failures || 0; refusal = m.refusal || null; answered = true; schedule(m.due - now()); return; }
        ask();
      },
      // poke(): something a final refusal named changed (a fresh grant for the pipe): a client that holds no grant asks now
      poke() { if (!started || stopped || inFlight || (grant && now() < grant.expiresAt)) return; failures = 0; refusal = null; schedule(0); },
      stop() { stopped = true; clearNext(); if (tExpire != null) { clearTimer(tExpire); tExpire = null; } grant = null; },
      servers() { return grant && now() < grant.expiresAt ? grant.iceServers : null; },
      web() { return grant && now() < grant.expiresAt ? grant.web : []; },
      state() {
        if (!started) return 'idle';
        if (grant && now() < grant.expiresAt) return 'ok';
        if (everHad) return 'lost';
        return answered ? 'down' : 'pending';
      },
      grant() { return grant ? Object.assign({}, grant) : null; },
      refusal() { return refusal; },
      pool,
    };
  }

  // ---- the seated vouch, carried in parts ------------------------------------
  // The relay signs tv1.<base64url JSON {k:'v', s, r, d, p, l, e, n}>.<base64url HMAC> (signVouch on the relay). A
  // relay frame holds 128 bytes, too few for the whole token, so an end sends only what the other cannot know: e
  // (base 36), n and the MAC. s is the room's relay session, r the sender's subroom (pipe l<r>'s opener sits in
  // subroom r, its far end in the subroom the service named), d the sender's device tag (from its ask), p the
  // receiver's own: the receiver rebuilds the exact token. JSON.stringify keeps that key order.
  const enc = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  function b64urlText(s) { return GifOS.std.b64u(enc.encode(s)); }
  function vouchToken(s, r, d, p, l, e, n, m) {
    return 'tv1.' + b64urlText(JSON.stringify({ k: 'v', s, r, d, p, l, e, n })) + '.' + m;
  }
  // vouchParts(tv) → { s, r, d, p, l, e, n, m } of a token, or null.
  function vouchParts(tv) {
    try {
      const x = String(tv).split('.');
      if (x.length !== 3 || x[0] !== 'tv1') return null;
      const t = x[1].replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      if (!o || o.k !== 'v') return null;
      return { s: o.s, r: o.r, d: o.d, p: o.p, l: o.l, e: o.e, n: o.n, m: x[2] };
    } catch (e) { return null; }
  }

  // The `tv` relay frame (gifos-net.js RELAY_TYPES): one link's handshake between its two ends.
  //   {k:'tv', q:'a', l, d, b}   ask / answer: the pipe's link name, my device tag, my network blocks direct paths (b 1)
  //   {k:'tv', q:'k', l, n, m}    ahead of an opener's ask, from a page that is in the meeting already: its proof that it
  //                               holds the room's seat key (a nonce and a keyed hash)
  //   {k:'tv', q:'h', l, b}       the door's word to a page it holds no channel to. b 1: the waiting room holds you (l: the
  //                               pipe you asked this seat for, or l0: your knock); b 0: a host let you in
  //   {k:'tv', q:'v', l, e, n, m} my seated vouch for this link (its expiry in base 36, nonce, MAC)
  //   {k:'tv', q:'r', l}          ready: I hold what my end needs (a credential, or none: not a client)
  //   {k:'tv', q:'p', l, b}       paid: my end is on the paid pool (b 1) or back on free (b 0)
  //   {k:'tv', q:'i', l}          move our pc onto new settings: the pair's offerer restarts ICE
  //   {k:'tv', q:'x', l}          the link is closed at my end; b 1: refused, the meeting is at its plan's limit
  //   THE WARM STANDBY of pipe l<r> (its standby s<r>, between other seats of the same two subrooms):
  //   {k:'tv', q:'s', l:'l<r>', d}         the far live end to the opener: my side's standby seat is device d
  //   {k:'tv', q:'s', l:'l<r>'}            the opener to the far live end: I hold no name of your side's standby seat, say it
  //                                         (again); said every resend interval for at most a dial budget
  //   {k:'tv', q:'s', l:'s<r>', d, e}      a live end to a seat of its own subroom: open the standby toward device d,
  //                                         in subroom e (base 36)
  //   {k:'tv', q:'s', l:'s<r>'}            a live end to a seat of its own subroom: you are this pipe's standby end
  //                                         (both namings carry n: the live end's grant tag, base 36; a new tag is a
  //                                         named change for the standby's credential)
  //   {k:'tv', q:'s', l:'l<r>', n}         a live end to the far one: my door was re-granted under tag n (a named change)
  //   {k:'tv', q:'s', l:'s<r>', d}         that seat's answer: my device tag (the live end names it to the far side)
  //   {k:'tv', q:'r', l:'s<r>'} / q 'x'    a standby end to its live end: the standby is up (b 1: on a direct path) / gone
  //   {k:'tv', q:'t', l:'s<r>'}            take the pipe over (the live pipe is gone); b 1: healed (SUB.8: the standby is
  //                                         direct and the pipe on TURN: the two change places, the TURN path stays as s<r>)
  //   {k:'tv', q:'d', l:'s<r>'}            the opener's word: this standby's ends reach each other directly (a plain pc of
  //                                         ours reached 'connected' off TURN), so it is dialled with no TURN server (SUB.5)
  //   SUB.8.1 THE PROBE (how a pair of seats of two subrooms learns it reaches; all on the one `tv` envelope, SUB.9):
  //   {k:'tv', q:'o', l:'l<r>', m}         a pipe end to the other: my side's Section-1 seats (peer ids, comma-joined), once a change
  //   {k:'tv', q:'o', l:'s<r>', m}         the pipe's opener end to a seat of its own subroom: dial the far seat m on a plain
  //                                         connection and tell me; that seat's answer carries b: 1 it came up, 0 no path within
  //                                         the direct verdict, 2 I hold a path of this link to it already (not tried)
  //   {k:'tv', q:'o', l:'l<r>', m, b:1}    the opener end to the far end: stand your side's standby end on your seat m (a
  //                                         seat of mine reaches it directly)
  //   {k:'tv', q:'o', l:'s<r>', m, b:3}    a Section-1 seat to the seats of its own subroom: MY OWN network changed (m: itself;
  //                                         its page's `online` event). A seat that ends a pipe takes it for that pipe's rounds
  //   {k:'tv', q:'o', l:'l<r>', m, b:3}    ...and the far end passes it to the opener end, which runs the rounds: that seat is
  //                                         tried first, now (SUB.8.1: the seat whose network changed may reach the other room)
  //   {k:'tv', q:'w', l, m}       TURN.18: this link runs over the web path; m (the opener's word) names its host
  //   {k:'tv', q:'b', l, b}       busy: my end paused its video because the server throttles (b 1), or sends again (b 0)
  const TV_KEYS = 'k,q,l,d,b,e,n,m';
  const PROBE_RE = /^[A-Za-z0-9_]{1,64}(,[A-Za-z0-9_]{1,64}){0,24}$/;   // SUB.8.1: at most a Section 1 of peer ids
  const LINK_RE = /^[ls][0-9]{1,2}$/, DEV_RE = /^[A-Za-z0-9_.-]{1,16}$/, NONCE_RE = /^[0-9a-f]{18}$/, MAC_RE = /^[A-Za-z0-9_-]{43}$/, E36_RE = /^[0-9a-z]{1,11}$/;
  function tvOk(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f) || f.k !== 'tv' || typeof f.l !== 'string' || !LINK_RE.test(f.l)) return false;
    for (const k of Object.keys(f)) if (k !== '_' && TV_KEYS.split(',').indexOf(k) < 0) return false;
    if (f.q === 'a') return typeof f.d === 'string' && DEV_RE.test(f.d) && (f.b === 0 || f.b === 1) && (f.e === undefined || (typeof f.e === 'string' && /^[0-9a-z]{1,2}$/.test(f.e)));
    if (f.q === 'k') return typeof f.n === 'string' && NONCE_RE.test(f.n) && typeof f.m === 'string' && MAC_RE.test(f.m);
    if (f.q === 'h') return f.b === 0 || f.b === 1 || (f.b === 2 && typeof f.m === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(f.m) && (f.n === undefined || (typeof f.n === 'string' && f.n.length <= 40)));   // b 2: a page that waits speaks for the page at its own door (m: that page, n: its name)
    if (f.q === 'w') return f.m === undefined || (typeof f.m === 'string' && WEB_HOST_RE.test(f.m));
    if (f.q === 'v') return typeof f.e === 'string' && E36_RE.test(f.e) && typeof f.n === 'string' && NONCE_RE.test(f.n) && typeof f.m === 'string' && MAC_RE.test(f.m);
    if (f.q === 'x') return f.b === undefined || f.b === 1 || f.b === 2 || f.b === 3 || f.b === 4;   // b 2: a direct standby that found no path (SUB.8.1, refute); b 3: my end walked (SUB.10.4); b 4: not mine (I hold no link with you at all)
    if (f.q === 'r' || f.q === 'i' || f.q === 't' || f.q === 'd') return true;
    if (f.q === 's') return (f.d === undefined || (typeof f.d === 'string' && DEV_RE.test(f.d))) && (f.e === undefined || (typeof f.e === 'string' && /^[0-9a-z]{1,2}$/.test(f.e))) && (f.n === undefined || (typeof f.n === 'string' && /^[0-9a-z]{1,8}$/.test(f.n)));   // n: the grant tag (an older page lets n through on 's' and ignores it)
    if (f.q === 'p' || f.q === 'b' || f.q === 'n') return f.b === 0 || f.b === 1;
    if (f.q === 'o') return (f.b === 4 && f.m === undefined) || (typeof f.m === 'string' && PROBE_RE.test(f.m) && (f.b === undefined || f.b === 0 || f.b === 1 || f.b === 2 || f.b === 3));   // b 4: the probe's pair found no path, stand on TURN.9's seat again (refute)
    if (f.q === 'c') return f.b === undefined || f.b === 1;   // TURN.5.3: a cut probe's question, and its answer (b 1)
    if (f.q === 'e') return f.b === undefined || f.b === 1 || f.b === 2 || f.b === 3 || f.b === 4 || f.b === 5 || f.b === 6 || f.b === 7 || f.b === 8 || f.b === 9;   // SUB.13: my end walked in on this link, it is my seat link now (b 1: the holder heard it); SUB.13.6: b 2 my end walks out (b 3: heard), b 4 to the knocker: I sit at l<r>'s door; SUB.13.2: b 5 I hear your own stream on this seat link (b 6: heard); SUB.13.14: b 7 the media a free friend carries for our pair reaches me (b 8: heard; b 9: it does not any more)
    return false;
  }

  // fnv(s) -> FNV-1a over the string's UTF-16 units, uint32: the file's one small hash (link phase, link names, description names).
  function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  // linkId(a, b) → the room-wide name of a link in the gossiped facts.
  function linkId(a, b) { const x = String(a) < String(b) ? a + '|' + b : b + '|' + a; return fnv(x).toString(36); }

  // clientEnd(myBlocked, farBlocked, opener) → is this end a TURN client (TURN.6, js/mesh/turn.js turnClients)?
  function clientEnd(myBlocked, farBlocked, opener) {
    const E = meshConsts().enums, T = meshTurn();
    const mine = myBlocked ? E.GT_BLOCKED : -1, far = farBlocked ? E.GT_BLOCKED : -1;
    const c = opener ? T.turnClients(mine, far) : T.turnClients(far, mine);   // 1 the opener, 2 the target, 3 both
    return c === 3 || (opener ? c === 1 : c === 2);
  }

  // pausedBy(facts, me, pid) → is pid's video to me held at an unvouched TURN link? facts: the gossiped link facts
  // ({ up, v, a, b, va, vb }); me and pid on different sides of an up link with no video.
  function pausedBy(facts, me, pid) {
    for (const f of facts || []) {
      if (!f || !f.up || f.v) continue;
      const sa = f.va || [], sb = f.vb || [];
      const meA = me === f.a || sa.indexOf(me) >= 0, meB = me === f.b || sb.indexOf(me) >= 0;
      const pA = pid === f.a || sa.indexOf(pid) >= 0, pB = pid === f.b || sb.indexOf(pid) >= 0;
      if ((meA && pB && !meB) || (meB && pA && !meA)) return true;
    }
    return false;
  }

  // stripPaused(facts, far) → does the Stadium, which shows the far rooms of the meeting (far: the people my fold counts
  // in them), stand for a room whose pipe carries no video? Any up pipe the room's facts hold that is not vouched holds
  // the far room's picture for every seat that sees it through the Stadium (TURN.11; Nathan 11-14: the note on the strip).
  function stripPaused(facts, far) {
    if (!(far > 0)) return false;
    for (const f of facts || []) if (f && f.up && !f.v && !f.gone) return true;
    return false;
  }

  // ---- a throttled server (TURN.13) -------------------------------------------
  // The steps video takes on a vouched link as the link's measured send capacity drops: resolution first, then frame
  // rate; below the last step video pauses. Everything but video (TURN_BASE_BYTES a tick: voices, data, roster, chat)
  // is served first, video takes what is left (the sim's turnVideoBytes, mesh_turn.inc), in bits a second here.
  const THROTTLE_STEPS = [
    { scale: 1, fps: 30, need: 8 }, { scale: 2, fps: 30, need: 4 }, { scale: 4, fps: 30, need: 2 },
    { scale: 4, fps: 15, need: 1.5 }, { scale: 4, fps: 8, need: 1 },
  ];   // need: the video bits a step needs, in units of TURN_VIDEO_MIN_BYTES a tick
  // A SCREEN IS NOT A FACE (RCWEAK 2026-12-09). A picture of a screen (a share, the Remote Control picture, a forward of a
  // staged share) keeps its pixels and gives frames: text scaled down is unreadable, and a page that changes a few times a
  // second loses nothing at 2 fps. It also reads at a fraction of a face's floor, so its steps go on below the face's last,
  // down to one frame a second at an eighth of TURN_VIDEO_MIN_BYTES (about 25 kbit), and it pauses only where even that does
  // not fit beside the voices and data. Measured 12-09 (Remote Control, a phone on a weak mobile link: 300 kbit each way,
  // 200 ms, 2% loss, through a vouched TURN link): the face ladder paused the home's screen at once (its estimate, about
  // 120 kbit with a 64 kbit voice, never carried the 200 kbit floor) and the phone got no picture at all.
  const SCREEN_STEPS = [
    { scale: 1, fps: 15, need: 8 }, { scale: 1, fps: 15, need: 4 }, { scale: 1, fps: 10, need: 2 }, { scale: 1, fps: 5, need: 1 },
    { scale: 1, fps: 3, need: 0.5 }, { scale: 1, fps: 2, need: 0.25 }, { scale: 1, fps: 1, need: 0.125 },
  ];
  const stepsFor = (screen) => (screen ? SCREEN_STEPS : THROTTLE_STEPS);
  // throttlePlan(capBps, tickMs, screen) → { step, maxBitrate, scale, fps } or { step: -1 } (paused): the step a link with
  // that send capacity takes. tickMs: the law's tick (500). screen: the link's video is a picture of a screen (SCREEN_STEPS).
  function throttlePlan(capBps, tickMs, screen) {
    const K = meshConsts().consts, perS = 1000 / (tickMs || 500), S = stepsFor(screen);
    const base = K.TURN_BASE_BYTES * perS * 8, full = K.TURN_VIDEO_BYTES * perS * 8, min = K.TURN_VIDEO_MIN_BYTES * perS * 8;
    let v = Math.min(full, (+capBps || 0) - base);
    if (!(v >= S[S.length - 1].need * min)) return { step: -1 };
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (v >= st.need * min || i === S.length - 1) return { step: i, maxBitrate: Math.round(v), scale: st.scale, fps: st.fps };
    }
    return { step: -1 };
  }

  // stepOf(i, capBps, tickMs, screen) → the step i's settings: its picture and frame rate, and a bitrate cap of the video
  // budget the capacity leaves (never below the step's own need, never above TURN_VIDEO_BYTES).
  function stepOf(i, capBps, tickMs, screen) {
    const K = meshConsts().consts, perS = 1000 / (tickMs || 500), S = stepsFor(screen);
    const base = K.TURN_BASE_BYTES * perS * 8, full = K.TURN_VIDEO_BYTES * perS * 8, min = K.TURN_VIDEO_MIN_BYTES * perS * 8;
    const st = S[Math.max(0, Math.min(S.length - 1, i))];
    const v = Math.min(full, Math.max(st.need * min, (+capBps || 0) - base));
    return { step: i, maxBitrate: Math.round(i === 0 ? full : Math.min(v, S[Math.max(0, i - 1)].need * min)), scale: st.scale, fps: st.fps };
  }
  // throttleNext(st, look, now, tickMs): one look of a vouched link end. st = { step, busy, okSince, bad, rttBase,
  // pausedAt } (kept by the caller); look = { bps, loss, rtt, limited, cap } (loss: the far end's fraction lost, 0..1;
  // rtt seconds; limited: my video already sends most of the estimate; cap: the bitrate cap the current step put on my
  // video, bits a second). The estimate alone cannot tell a throttled server from a pc that sends little (an
  // app-limited estimate sits at what is sent: measured 150-300 kbit on links that reached 1.9-3.3 Mbit a minute
  // later), so it counts only while the video fills it AND the estimate is below the step's own cap: a video that fills
  // its cap with the estimate above it is held by the step, not by the path, and climbs (measured 2026-11-12: an end
  // sat at the lowest step for 100+ s on a 2 Mbit path, its encoder held back by that step's own cap). Congestion: loss
  // of TURN_THROTTLE_LOSS or more (the round trip is not used: a pool move changes it on a calm link), or a video held
  // by the path whose estimate leaves room only for a lower step. Two congested looks in a row (one with heavy loss) drop video at least one step, as far as
  // throttlePlan says; on the lowest step two congested looks in a row pause it. With no congestion and no limit
  // for THROTTLE_UP_MS it climbs one step; a pause tries the lowest step again after that long.
  const THROTTLE_LOSS = 0.05;
  // THE VOICE ON A TURN LINK (TURN.13, Nathan 11-14: sound is never lost; its quality may give under a tight cap). Every
  // audio sender of the link has a full rate (the page's own: 64 kbps for forwarded sound) and rides RTP at Opus's 20 ms
  // frames: 50 packets a second, each with IPv4 + UDP + TURN ChannelData + RTP + the SRTP tag in front (54 bytes). On a
  // starved link the voices step down to the law's share: TURN_BASE_BYTES (everything but video) less the packet headers,
  // split over its voices, never under the codec's floor (Opus's 6 kbps in the browsers). The link's data is not taken
  // off: it is elastic (its channel's own congestion control) and gives way before the voice (pk42 11-14: 60-70 kbit of
  // gossip after a kill took the whole share and the voice sat on the floor: static in the far office).
  const VOICE_PPS = 50, VOICE_HDR_BYTES = 54, VOICE_FLOOR_BPS = 6000;
  const voiceHdr = () => VOICE_PPS * VOICE_HDR_BYTES * 8;   // bits a second of headers per audio sender
  // voiceLow(n, tickMs) → the rate each of n audio senders steps down to: the law's base less their headers, split
  function voiceLow(n, tickMs) {
    const K = meshConsts().consts, base = K.TURN_BASE_BYTES * (1000 / (tickMs || 500)) * 8, k = Math.max(1, n | 0);
    return Math.max(VOICE_FLOOR_BPS, Math.floor((base - k * voiceHdr()) / k));
  }
  // the wire the link needs before any video: its voices at full rate with their headers, and its data
  const voiceWire = (look) => (+look.voiceFull || 0) + (look.voiceN | 0) * voiceHdr() + (+look.data || 0);
  // roomFor(i, look, tickMs): the estimate (with THROTTLE_LOSS of headroom: an estimate that much too high is inside the
  // loss a calm link has) carries the voices at full rate, the data, and video step i's own need
  function roomFor(i, look, tickMs) {
    const K = meshConsts().consts, min = K.TURN_VIDEO_MIN_BYTES * (1000 / (tickMs || 500)) * 8;
    return (+look.bps || 0) * (1 - THROTTLE_LOSS) - voiceWire(look) >= stepsFor(look.screen)[i].need * min;
  }
  const PROBE_BACKOFF_MAX = 3;   // a failed probe doubles the next wait, up to 2^3 x TURN_THROTTLE_UP_MS
  const VOICE_BAD = 2;   // lossy reports among the last 3 fresh ones before the voices step down (a path event's own are left out)
  // throttleNext(st, look, now, tickMs): one look of a TURN link end. st = { step, busy, okSince, bad, rttBase, pausedAt,
  // probation, probeN, voice ('full' | 'low'), vOkSince, vProbation, vProbeN } (kept by the caller); look = { bps, loss,
  // rtt, limited, cap, stale, voiceFull, voiceN, data, video, flow, clean } (loss: the far end's fraction lost on ANY of
  // my media, from FRESH receiver reports only; stale: my video went out but no new receiver report came back for it;
  // flow: my video went out since the last look; clean: a fresh video report came back under TURN_THROTTLE_LOSS; rtt
  // seconds; limited: my video already sends most of the estimate; cap: the bitrate cap the current step put on my video;
  // voiceFull: the full rates of my sending audio senders on the link, voiceN how many, data: the bits a second my data
  // channel sent; video: the link carries video).
  // Congestion: loss of TURN_THROTTLE_LOSS or more, reports lost, or a video held by the path whose estimate leaves room
  // only for a lower step (the estimate counts only while the video fills it: a pc that sends little reports what it
  // sends). Two congested looks in a row (one with heavy loss) drop video at least one step, as far as throttlePlan says;
  // on the lowest step two congested looks pause it.
  // THE VOICE FIRST, AND IT GIVES QUALITY, NEVER SOUND: lost packets while video has nothing left to give (paused, or a
  // link with no video) step every audio sender down to voiceLow at once (the caller latches the rate); calm for
  // TURN_THROTTLE_UP_MS (doubled per failed try) tries the full rate again ON PROBATION: one lossy look puts it back down.
  // VIDEO TRIES MORE ONLY ON PROBATION: after TURN_THROTTLE_UP_MS of calm (doubled per failed try, reset by a probe that
  // held) a pause tries the lowest step, only with the voices back at full rate; a step climbs when the estimate carries
  // the next one beside the full voices (roomFor) or when its video is flowing with clean fresh reports (an app-limited
  // estimate sits at what is sent; measured 11-14: a climb gated on the estimate alone took 23 s to start). A step tried
  // on probation goes back at the FIRST congested look, and the next try waits twice as long (measured 11-14: a pause
  // left into an 80 kbit cap, a climb to step 0 with no video sent and no reports read as calm: both ends deaf).
  // screen: the link's video is a picture of a screen (SCREEN_STEPS). When that changes, the step moves to the other
  // ladder's step of the same need or less; a link paused under the face ladder tries the screen's lowest step at once (on
  // probation, as any try): a screen that fits where the face did not is a new try, not the face's wait.
  function throttleNext(st, look, now, tickMs) {
    const S = stepsFor(look.screen), last = S.length - 1, video = look.video !== false;
    if (!!st.screen !== !!look.screen) {
      const O = stepsFor(st.screen), need = O[Math.max(0, Math.min(O.length - 1, st.step | 0))].need;
      let i = 0; while (i < last && S[i].need > need) i++;
      st.step = i; st.probation = null; st.bad = 0;
      if (st.busy && look.screen) { st.busy = false; st.step = last; st.okSince = now; st.probation = { from: -1, at: now, clean: 0 }; }
      st.screen = !!look.screen;
    }
    const rtt = +look.rtt > 0 ? +look.rtt : 0;
    if (rtt && (!st.rttBase || rtt < st.rttBase)) st.rttBase = rtt;
    if (!st.voice) st.voice = 'full';
    const K = meshConsts().consts, base = K.TURN_BASE_BYTES * (1000 / (tickMs || 500)) * 8, nonVideo = Math.max(base, voiceWire(look));
    const plan = throttlePlan((+look.bps || 0) - nonVideo + base, tickMs, look.screen);   // the step the estimate carries beside the voices and data
    const capHeld = +look.cap > 0 && (+look.bps || 0) - nonVideo >= +look.cap;   // the estimate leaves video its whole cap
    const held = video && !!look.limited && !capHeld;   // the path, not the step's own cap, holds my video back
    const short = held && (plan.step < 0 || plan.step > st.step);   // the path gives less than this step needs
    // lost reports count while my video is a real load (at least half the lowest step's need): a trickle (a paused
    // sender's keep-alive frames) gets no prompt report, and read as lost reports it held a calm link down (t3/t4 11-14:
    // 'stale' every look while the estimate climbed 0.9 -> 5.9 Mbit)
    const minBps = K.TURN_VIDEO_MIN_BYTES * (1000 / (tickMs || 500)) * 8;
    const lossy = (+look.loss || 0) >= THROTTLE_LOSS || (!!look.stale && (+look.vRate || 0) >= S[last].need * minBps / 2);
    const congested = lossy || short;
    const wait = (n) => THROTTLE_UP_MS * Math.pow(2, Math.min(PROBE_BACKOFF_MAX, n || 0));
    if (video) videoLook();
    voiceLook();
    return st;
    function videoLook() {
    // video on probation: the first congested look takes the try back
    if (st.probation) {
      if (congested) { if (st.probation.from < 0) { st.busy = true; st.pausedAt = now; } else st.step = st.probation.from; st.probeN = (st.probeN || 0) + 1; st.probation = null; st.okSince = 0; st.bad = 0; return; }
      if (look.fresh !== false && ++st.probation.clean >= 2) { st.probation = null; st.probeN = 0; }   // two clean fresh reports end it
    }
    if (congested) {
      st.okSince = 0; st.bad = (st.bad || 0) + 1;
      if (st.busy) { st.pausedAt = now; return; }   // still congested while paused: the calm wait starts again
      if (st.step >= last) { if (st.bad >= 2) { st.busy = true; st.pausedAt = now; } return; }
      if (st.bad < 2 && (+look.loss || 0) < 4 * THROTTLE_LOSS) return;   // one congested look is a blip; heavy loss acts at once
      st.step = Math.max(st.step + 1, plan.step < 0 ? last : Math.min(last, plan.step));
      st.bad = 0;   // the pause counts congested looks ON the lowest step only
      return;
    }
    if (look.fresh === false) return;   // no fresh report this look: neither calm nor congested (audio reports come seconds apart; a calm read here broke every two-look count, t5 11-14)
    st.bad = 0;
    if (st.busy) { if (st.voice === 'full' && !st.vProbation && now - (st.pausedAt || 0) >= wait(st.probeN)) { st.busy = false; st.step = last; st.okSince = now; st.probation = { from: -1, at: now, clean: 0 }; } return; }
    if (held) { st.okSince = 0; return; }   // held back by the path: no climb
    if (st.step > 0) {
      if (!st.okSince) st.okSince = now;
      else if (now - st.okSince >= wait(st.probeN) && (roomFor(st.step - 1, look, tickMs) || (look.flow && look.clean))) { st.probation = { from: st.step, at: now, clean: 0 }; st.step--; st.okSince = now; }
    }
    }
    // THE VOICES, after the video's look (they read whether video has anything left to give). A starved link loses
    // packets report after report (c81 11-14: every other audio report under an 80 kbit cap); a path change (the link
    // just came up, its path went down and back, a standby took over) loses them in a burst of its own, left out for
    // TURN_THROTTLE_UP_MS (look.settling). The voices step down on VOICE_BAD lossy of the last 3 fresh reports with no
    // video left to give; on probation one lossy report is enough, and two clean fresh ones end it.
    function voiceLook() {
      const noVideoLeft = !video || st.busy || !look.flow;   // a link whose video sends nothing (paused, or no frames from this end) has nothing left to give
      if (look.fresh !== false && !look.settling) st.vHist = (st.vHist || []).concat(lossy ? 1 : 0).slice(-3);   // the last fresh reports (a path event's own losses left out)
      const bad = (st.vHist || []).reduce((a, b) => a + b, 0);
      if (st.voice === 'full') {
        // EVIDENCE OF THE CAP, not just loss: the estimate leaves less than one TURN_BASE_BYTES of room over the voices' own
        // full wire (fin42-1 11-14: one 6% report on a link sending 12 of 24 KB/s with a 178 kbit estimate stepped a forwarded
        // mix to 16k for 13 s, and the far office heard the re-encode as static; capped links read 90-120 kbit)
        const capped = (+look.bps || 0) * (1 - THROTTLE_LOSS) < voiceWire(look) + K.TURN_BASE_BYTES * (1000 / (tickMs || 500)) * 8;
        if (lossy && !look.settling && noVideoLeft && capped && (st.vProbation || bad >= VOICE_BAD)) { st.voice = 'low'; st.vOkSince = 0; st.vHist = []; if (st.vProbation) st.vProbeN = (st.vProbeN || 0) + 1; st.vProbation = 0; }
        else if (st.vProbation && !lossy && look.fresh !== false && ++st.vClean >= 2) { st.vProbation = 0; st.vProbeN = 0; }   // two clean fresh reports end the probation
      } else if (lossy) st.vOkSince = 0;
      else {
        // back to the full rate when the loss stops: at the first clean fresh report the first time (a burst that only looked
        // like starvation costs the forwarded mixes a few seconds, not a re-encoded voice for TURN_THROTTLE_UP_MS: 3+3 freeze
        // rooms 11-14, static on the stadium mixes 10-18 s), after TURN_THROTTLE_UP_MS doubled per failed try once a try failed;
        // only ever into an estimate that carries the full voices (c91: a full-voice try under an 80 kbit cap took the link down)
        if (!st.vOkSince) st.vOkSince = now;
        const calmFor = st.vProbeN ? wait(st.vProbeN - 1) : 0;
        if (look.fresh !== false && now - st.vOkSince >= calmFor && (+look.bps || 0) * (1 - THROTTLE_LOSS) >= voiceWire(look)) { st.voice = 'full'; st.vProbation = now; st.vClean = 0; }
      }
    }
  }

  // subsPresent(subs, now, inRoom, freshMs, me) → [{ key, tier, links, ticket }] the subscribers whose vouch counts now (TURN.11: the
  // pool sums over the subscribers present in the MEETING). subs: Map pid → { tier (display), links (the ticket's signed turnVideoLinks), exp (s), ticket, at (ms, last heard) }.
  // Present: me; a seat of my own room (inRoom(pid)); or, in another room of the meeting (joined by a relayed pipe), one
  // whose statement was heard within freshMs (it restates itself while it stays). Ordered by key alone, so both ends of
  // a link read the same list and pick the same subscriber for it (vouchPayers).
  function subsPresent(subs, now, inRoom, freshMs, me) {
    const out = [];
    for (const [pid, s] of subs || []) {
      if (!s || !(s.exp * 1000 > now)) continue;
      if (pid === me || (inRoom && inRoom(pid)) || now - (s.at || 0) <= freshMs) out.push({ key: pid, tier: s.tier, links: linksOf(s), ticket: s.ticket });
    }
    return out.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  }

  // The video links one subscriber present vouches for: its ticket's signed line item (grants.turnVideoLinks).
  const linksOf = (s) => (s && Number.isInteger(s.links) && s.links > 0 ? s.links : 0);
  // vouchRank(links, pool) → the ids that carry video now, in turnVouchOrder: the first `pool` links.
  // links: [{ id, stage, cell, serial }]; pool: the sum of the video links the subscribers present vouch for.
  function vouchRank(links, pool) {
    const T = meshTurn();
    const ix = (links || []).slice();
    const before = (x, y) => T.turnVouchOrder(!!x.stage, x.cell, x.serial, !!y.stage, y.cell, y.serial);
    ix.sort((x, y) => (before(x, y) ? -1 : before(y, x) ? 1 : 0));
    return ix.slice(0, Math.max(0, pool | 0)).map((x) => x.id);
  }
  function vouchPlan(links, pool) { return new Set(vouchRank(links, pool)); }
  // vouchPayers(ids, subs) → Map id → subscriber: whose vouch each vouched link uses. subs in key order (subsPresent),
  // each taking as many links as its ticket vouches for, in the order of ids (vouchRank). A link's paid ask presents that
  // subscriber's ticket, and the service counts the link on that subscriber, so the pool is the sum of what each
  // subscriber may vouch for. Both ends read the same subscribers and link facts, so they pick the same one.
  function vouchPayers(ids, subs) {
    const out = new Map();
    let k = 0;
    for (const s of subs || []) for (let n = linksOf(s); n > 0 && k < ids.length; n--) out.set(ids[k++], s);
    return out;
  }
  // poolUse(facts, subs, me) → { links, pool, short, mine, myShort, budget }: how the meeting's video pool stands, read the
  // way planVideo reads it (the same facts, subscribers present and order), for THE TICKET IS THE USE: short, the up links
  // that carry no video for want of a vouch; myShort, those of them that are mine: an end is me, or I sit on one of its
  // sides, so it holds my picture and the far side's from me (pausedBy's reading: which seat of a room ends its pipe is
  // the mesh's pick, nothing a person sees or chooses); mine, the vouched links
  // whose vouch is my own ticket (my plan is consumed while mine > 0); budget, whether a subroom ask presents my ticket.
  function poolUse(facts, subs, me) {
    let pool = 0;
    for (const s of subs || []) pool += linksOf(s);
    const ups = [];
    for (const f of facts || []) if (f && f.up && !f.gone && !f.dr) ups.push({ id: f.id, stage: !!f.g, cell: f.c, serial: f.s, a: f.a, b: f.b, va: f.va || [], vb: f.vb || [] });
    const rank = vouchRank(ups, pool), want = new Set(rank), payers = vouchPayers(rank, subs);
    let mine = 0, myShort = 0;
    for (const id of rank) { const p = payers.get(id); if (p && p.key === me) mine++; }
    for (const u of ups) if (!want.has(u.id) && (u.a === me || u.b === me || u.va.indexOf(me) >= 0 || u.vb.indexOf(me) >= 0)) myShort++;
    const bt = budgetTicket(subs), myS = (subs || []).find((s) => s && s.key === me);
    return { links: ups.length, pool, short: Math.max(0, ups.length - rank.length), mine, myShort, budget: !!(bt && myS && bt === myS.ticket) };
  }
  // budgetTicket(subs) → the meeting ticket a subroom ask presents: the subscriber whose ticket vouches for the most links
  // (the meeting's pipe budget follows it), the lowest key on a tie; null with no subscriber.
  function budgetTicket(subs) {
    let best = null;
    for (const s of subs || []) if (s && s.ticket && (!best || linksOf(s) > linksOf(best) || (linksOf(s) === linksOf(best) && s.key < best.key))) best = s;
    return best ? best.ticket : null;
  }

  // ---- the links of this page --------------------------------------------------
  // createLinks(io) → the manager run.html drives once a tick. io (all functions):
  //   me() my peer id; dev() my device tag; sid() the room's relay session; now(); tickMs
  //   seat() → { head, greeter, view: [pid], cell } | null   (head: my seat is its part's home cell; greeter: Section 1)
  //   reach(pid) → 'direct' | 'friend' | null   as this page knows them
  //   greeters() → [pid] the door's list as my seat last read it; nid(pid) → a seat's number (the order of rings on a tie);
  //   epoch(pid) → when that greeter's room was founded, as the door's list says (-1: not said); myEpoch() → my room's
  //   doorNet(pid), probed(), friends(), judged(), askedAt(pid): the TURN.4.3 / TURN.18 verdict inputs (optional)
  //   blocked() → my network blocks direct connections (the page's own probe)
  //   pcUp(pid) → the pair's connection is up
  //   THE TWO INPUTS OF TURN.8 beside it (an end is lost on these and on nothing else; never on a verdict the page keeps for
  //     its own screen): left(pid) → when that seat's own goodbye reached me (its word, or the relay's for a door socket that
  //     closed with no leave), 0: none, or it was heard again since; inView(pid) → my Seat still holds it (asked only about
  //     seats of my own subroom): false only once the Seat's own member verdict says gone (LAW M; the mesh layer's holds())
  //   gotIn() → my seat got in (it holds a place, or asks a seat it reached for one: the sim's hasCoord || state > 1). SUB.2.6:
  //     a joiner's ask and probe end then, and a new number granted after it is given back (the shut word), never founded
  //   sendTv(addr, frame): addr a peer id, or a device tag (a pipe's far end before it answers; the relay routes both)
  //   askVouch(farDev, l); ask(body) → Promise<json> (/v1/ice); askSub(body) → Promise<json> (/v1/sub)
  //   THE SUBROOM ASK: asker() → null | 'joiner' (about to found a room on silence at my door) | 'head' (the head of a
  //     seated room that reaches no older room at door 0) | 'repipe' (SUB.3: a seat of either side of a lost pipe, door 0 too);
  //     tdoors(q) → Promise<{ v: the relay's signed door list (q: device tags it also says live or gone), p: { device tag → peer id } of its listed heads }> (or the
  //     list alone); probeDoor(r, pids) → true | false | 'pending' | 'late' (dials out that nobody waits for, SUB.2.9): door r tried by dialling those of its heads (the
  //     ordinary dial and its verdict; my seat never leaves its own door to look); sub() → my door's subroom
  //   standbySeat() → { pid, dev } | null: the seat of my subroom that ends a pipe's warm standby on my side (another
  //     capable row head, the fewest pipes and standbys first; with one row head the next seat of its row); null: I am
  //     my subroom's only seat, so I keep that end myself
  //   knownSub(r) → subroom r's people are still in my meeting's count (the mesh's fold): a pipe for r re-links it
  //   dial(pid); reset(pid) (a fresh pc on the new settings, no dial); restart(pid, l) (move a live pc onto new settings)
  //   keep(pid) (the seat holds this pc: an L28 keep); drop(pid, why) (the TURN pc ends)
  //   subs() → [{ key, tier, ticket }] verified subscribers present (subsPresent: key order), each with its meeting ticket
  //   noPc() → this page has no usable pc (it gathers no candidate) and is carried instead (true: it has left the mesh)
  //   web() → this browser can run the web path; turnPath(pid) → { at, relay }: when my connection of that pair began
  //   looking for its relay path (0: not yet) and whether it found one; webOpen(pid, { url, auth }); webAuth(pid, auth);
  //   webUp(pid) → the web path carries end to end; webClose(pid)                                    (TURN.18)
  //   publish(fact); facts() → [fact] (every link fact heard, mine included); log(line); changed(pid)
  function createLinks(io) {
    const K = meshConsts().consts, T = meshTurn();
    const tick = io.tickMs || 500;
    const WAIT_MS = K.TURN_WAIT * tick;                        // TURN.4
    const ASK_MS = K.FHOP_RELAY_ASK * tick;                    // TURN.4.3: one dial's direct verdict
    const MERGE_MS = K.RELAY_TTL * tick;                       // TURN.4.3: an entry ask's verdict holds this long
    const HELD_MS = K.TURN_HELD_TTL * tick;                    // TURN.5.2: a listing's longest life (2 x RELAY_TTL)
    const RETRY_MS = K.TURN_RETRY * tick;                      // TURN.10
    const RESEND_MS = K.TURN_DIAL * tick;                      // a handshake frame the relay lost is sent again
    const DIAL_BUDGET_MS = (K.TURN_DIAL + K.TURN_RETRY) * tick; // an ask that never came up is closed (TURN.8 dialfail)
    const GRACE_MS = K.TURN_VOUCH_GRACE * tick;                // TURN.12
    const WEB_WAIT_MS = K.TURN_WEB_WAIT * tick;                // TURN.18: a client's connection that found no relay path this long takes the web path
    const MOVE_MS = (K.TURN_DIAL + K.LINK_DIAL_ICE) * tick;     // one move of a link's pc onto new settings: its offer and answer over the pair's channel, then the path check through the server
    const FACT_EVERY_MS = K.TURN_DIAL * tick * 2;              // a link end restates its fact
    const NEW_WAIT_MS = K.L10_NEW_WAIT * tick;                 // SUB.13.1: the walk in's quiet wait (SUB.10.4's)
    const FACT_STALE_MS = FACT_EVERY_MS * 4;
    const links = new Map();   // far address (its peer id; a pipe I opened: the far end's device tag until it answers) → link
    // THE SUBROOM ASK. One machine, stepped once a tick while io.asker() names a reason to ask. Its outcome for the page:
    //   { join: r }                        a listed subroom's door reached: reconnect there, an ordinary join
    //   { found: r, sg, far, link }        a new subroom (or a re-pipe, r unchanged): found it with sg; the pipe is opened here
    //   { wait: 1 }                        a door list, an answer or a door probe is on its way, or a subroom is opening
    //   { refused: why, retryAt }          budget, rate, no far end, the meeting full, no service: no pipe, ask again at retryAt
    const sub = { st: 'idle', gen: 0, out: null, retryAt: 0, pipeRetryAt: 0, token: null, list: [], probe: [], found: null, why: '', heads: null, tried: null, w: T.waitNew(), sees: 0, lastWhy: '', doorsSig: '', repipe: false, ans: false, ends: [], wantProbe: false, openAt: 0, probedSig: null, probeAt: 0, looking: false, lookAt: 0, heldOut: null };   // looking/lookAt/heldOut: SUB.2.5.1 (look below)
    // THE WARM STANDBY (TURN.9 for pipes). Every live pipe l<r> keeps a standby s<r>: a second relayed connection between
    // OTHER seats of the same two subrooms, connected and idle (keep-alives only: no media, no mesh traffic). When a live
    // end leaves (its goodbye) or its connection dies (the pc's own verdict), the standby pair takes the pipe over at once
    // and a new standby is warmed. A seat ends at most SB_PER_SEAT standbys.
    const noFar = [];   // SUB.3.4: devices my pipes were given to and never came up to, newest last (the last 8)
    const noteNoFar = (L) => { if (!L.farDev || noFar.indexOf(L.farDev) >= 0) return false; noFar.push(L.farDev); if (noFar.length <= 8) return true; noFar.shift(); return false; };   // true: one of the first 8
    const SB_PER_SEAT = 2;
    const sbExpect = new Map();   // 's<r>' → the live end of my subroom whose standby I am to end (its far side's standby seat)
    const pipeNo = (l) => Number(String(l).slice(1));
    let serialN = 0, lastFactAt = 0;
    const log = (s) => { try { if (io.log) io.log(s); } catch (e) {} };
    const short = (p) => String(p || '').slice(0, 8);
    // EVERY WORD OF A LINK GOES WHERE IT CAN ARRIVE. A silent firewall leaves a channel reading open on a connection that is
    // dead: what is written to it is lost. The handshake of a pipe is spoken exactly then (a room a firewall cut, the half
    // that left asks for a pipe to a seat it held a plain connection to: offices room 2026-11-20, the opener never heard
    // 'ready', closed the link as gone and stood TURN_RETRY at the door, pipe up at +80 s). So a word for a page I hold no
    // live connection to goes by the door (the relay), as the question of a cut does (TURN.5.3).
    // A WORD SAID AGAIN GOES BY THE DOOR (door: true). Each end reads its own connection: after a network change one end
    // reads the pair up again while the other still reads it down, and the channel carries nothing either way. A word that
    // was not answered is said again exactly then, so its repeat never takes the way the first one was lost on.
    const tvSend = (to, f, door) => ((io.sendTvDoor && (door || (io.pcUp && !io.pcUp(to)))) ? io.sendTvDoor(to, f) : io.sendTv(to, f));

    // newLink(far, l, opener, farDev, farR): a pipe I opened knows its far end's device tag and subroom from the grant and
    // is addressed by that tag until the far end answers (then by its peer id); a pipe I was asked for knows its opener.
    function newLink(far, l, opener, farDev, farR) {
      const L = { far, l, opener, id: linkId(io.me(), far), farDev: farDev || null, farR: farR == null ? Number(l.slice(1)) : farR, farPid: opener ? null : far, own: null,
        farBlocked: false, client: false, mine: null, peer: null,
        state: 'ask', askAt: io.now(), bornAt: io.now(), sentAt: 0, vAskAt: 0, readyMe: false, readyFar: false, dialAt: 0, upAt: -1, downSince: 0,
        cred: null, paid: null, paidMe: false, paidFar: false, paidSaid: false, paidAt: 0, mvWant: false, mvAt: 0, mvN: 0, mvWhy: '', video: false, vouched: false, lostAt: -1, side: [],
        thr: null, busy: false, farBusy: false, capAt: 0, upOkSince: 0, standbyAt: 0, standbyN: 0,
        web: false, webHost: '', webOpen: false, webSaidAt: 0, sb: l[0] === 's', liveEnd: null, sbUp: false, sbAt: 0, sbSeat: null, farSb: null, direct: false, directAt: 0, look: false, lookAt: 0, lookN: 0, mineRelay: null, farRelay: null, inPlace: false, nSentAt: 0 };
      const s = io.seat(); if (s) L.side = s.view.filter((x) => x !== far).slice(0, SIDE_MAX);
      links.set(far, L);
      log('turn-link new ' + short(far) + ' ' + l + (opener ? ' opener' : ' target'));
      return L;
    }
    let dropWalkX = false;   // DEBUG lever (dropWalkXForTest): the walk's FIRST 'x' b 3 never leaves, as when its relay socket moves door (walkSay says it again)
    const KEEP_PC = new Set(['walked', 'samedoor', 'superseded', 'not-taken']);   // not-taken (SUB.2.6): a grant given back; any pc to its far seat is my seat's own
    // BOTH ENDS OF A LINK HOLD THE SAME RECORD, OR NEITHER DOES. The Laws keep one record a pipe; a page keeps one per end, and
    // every seat that holds part of a pipe (its two ends, its standby's two ends) must come to the same reading by words:
    //   (a) a pipe that ends with no hand-on takes its standby with it at every seat (close, below: the Laws' turnClose);
    //   (b) the far end's word that the standby is the pipe now makes it the pipe at my end too, up or still dialling (takeover);
    //   (c) a pipe's traffic from a page I hold no link with is answered "not mine", and that ends the record there (piped).
    // HANDED: the closes after which the pipe goes on (a takeover, a pipe made again, two doors that became one).
    const HANDED = new Set(['standby-took-over', 'replaced', 'superseded', 'healed', 'walked', 'samedoor', 'free', 'not-taken']);
    //   (d) a pipe's traffic from the far end of a link I hold as its SEAT LINK, naming another door than mine, says first-hand that it sits there: the link
    //   is a pipe at my end too. (My view had put that page in my door on a mate's word, or my own seat moved door: a link that is a pipe at one end and a
    //   seat link at the other carries no room's fold, and the two rooms never became one.)
    function pipeAgain(L, r, how) { L.in = null; L.inDoor = undefined; L.farR = r; L.outAt = io.now(); L.mine = null; L.peer = null; L.vAskAt = 0; log('sub-out ' + short(L.far) + ' ' + how + r + ': my link to it is a pipe again'); io.changed(L.far); }
    const notMineAt = new Map();   // pid -> when I last told that page I hold no link with it
    const keptAt = new Map();      // pid -> when a link with that page ended and left its connection to the room (KEEP_PC)
    const SEAT_LOST = new Set(['lost', 'gone', 'dialfail', 'wake-lost', 'far-closed', 'far-dialfail', 'expired']);   // SUB.13.7: the ends of a seat link that ask again   // SUB.10.4: the link ends, the working pc is the mesh's
    function close(L, why, quiet) {
      if (L.state === 'closed') return;
      // SUB.13.14: a seat link whose two ends both said that a free friend's carry reaches them ends 'free' whatever word ended it first (the far end
      // closed first and only my echo is missing): its pc is closed, nothing asks TURN again, and the holder owes the shut word at once
      if (L.in != null && !L.sb && L.carryMine && L.carryFar && (why === 'free' || SEAT_LOST.has(why))) why = 'free';
      // SUB.8.1: a direct standby that found no path within its direct verdict (my own verdict, or the far end's: b 2) was no
      // direct pair after all: the pipe's end on my side hears it as such (refute), never as an ordinary close
      const refuted = L.sb && L.direct && L.state !== 'up' && (why === 'dialfail' || why === 'far-dialfail');
      // SUB.5: a direct dial that closes before it came up (its own verdict, or the far end's: 'far-closed') was no direct
      // pair after all, at BOTH ends; else the end that did not judge it dials it direct again on its stale note, forever
      if (L.direct && L.state !== 'up' && io.directForget) { try { io.directForget(L.far); } catch (e) {} }
      L.state = 'closed';
      try { if (L.cred) L.cred.stop(); } catch (e) {}
      try { if (L.paid) L.paid.stop(); } catch (e) {}
      if (L.web) { try { io.webClose(L.far); } catch (e) {} }
      links.delete(L.far);
      if (!quiet && !(why === 'walked' && dropWalkX)) { try { tvSend(L.far, refuted ? { k: 'tv', q: 'x', l: L.l, b: 2 } : why === 'walked' ? { k: 'tv', q: 'x', l: L.l, b: 3 } : { k: 'tv', q: 'x', l: L.l }); } catch (e) {} }   // (dropWalkX: DEBUG lever, the word lost on the way)
      if (L.sb && L.liveEnd && L.liveEnd !== io.me()) { try { tvSend(L.liveEnd, refuted ? { k: 'tv', q: 'x', l: L.l, b: 2 } : { k: 'tv', q: 'x', l: L.l }); } catch (e) {} }
      const mineP = L.sb && L.liveEnd === io.me() ? livePipe(pipeNo(L.l)) : null; if (mineP) mineP.sbUp = false;
      log('turn-link closed ' + short(L.far) + ' ' + why);
      // (a) a pipe that ends with no hand-on takes its standby with it: my side's standby seat is told (it closes its end and tells
      // the far one), and a standby end I hold myself closes. Left standing, the standby held the pair's one link slot and the
      // pipe asked again toward that seat was never answered.
      if (!L.sb && L.l[0] === 'l' && L.in == null && !HANDED.has(why)) sbLeave(L, null);
      if (L.upAt > 0) subChanged('a pipe of mine');
      /* SUB.13.13: a seat link of mine (I am its holder) ended for good: its number is owed to the service, said once (shutStep) */
      if (L.in != null && L.in !== io.me() && !L.sb && L.upAt > 0 && pipeNo(L.l) > 0 && (why === 'samedoor' || why === 'free' || why === 'gave-up' || SEAT_LOST.has(why))) shutOwe(L, why);   // gave-up: my seat left its cell; at another door nobody asks me for the number again
      if (!L.sb && L.l[0] === 'l' && L.upAt > 0 && why !== 'standby-took-over' && why !== 'replaced' && why !== 'healed' && why !== 'walked' && why !== 'gave-up' && why !== 'free' && (io.sub ? io.sub() : 0) === pipeNo(L.l)) sub.repipe = true;
      // SUB.13.7 A SEAT LINK THAT IS LOST: its TURN seat (me) asks again at once under its number (one ask, a re-pipe; refused: TURN.10's
      // ladder), naming its holder's device (the Worker grants at the door I sit in: the holder while the relay lists it there, else the usual pick)
      if (L.in === io.me() && !L.sb && SEAT_LOST.has(why)) { sub.repipe = true; sub.seatIn = { r: pipeNo(L.l), to: L.farDev || null, far: L.far, fails: (L.againFails || 0) + ((why === 'dialfail' || why === 'far-dialfail') ? 1 : 0) }; sub.retryAt = 0; sub.pipeRetryAt = 0; }   // SUB.3 (a): an end of my room's pipe that closed with no takeover asks at once
      if (why === 'free' && L.in === io.me() && !L.sb) sub.letGo = { r: pipeNo(L.l), to: L.farDev || null, far: L.far, door: (io.sub ? io.sub() : 0) };   // SUB.13.14.5: my note of the seat link I let go (its number, its holder)
      // SUB.10.4 THE WALK KEEPS THE CONNECTION: the pipe ends as a link (credential, vouch, its words), but its pc is a working
      // direct connection to the very seat the walker knocks next, so it is the mesh's to keep or close (its own laws, with their
      // goodbye). Torn down here, the walker's knock rode the dead channel and was lost, and it founded a new door.
      if (KEEP_PC.has(why) && L.farPid) { if (keptAt.size > 64) keptAt.clear(); keptAt.set(L.far, io.now()); }
      if (why === 'free' && io.freed) { try { io.freed(L.far); } catch (e) {} }   // SUB.13.14: the mesh reads an agreed close and forgets the link's proof first, then the pc is really closed
      if (!KEEP_PC.has(why)) { try { io.drop(L.far, why, { pipe: !L.sb && L.l[0] === 'l' && L.upAt > 0, sub: pipeNo(L.l) }); } catch (e) {} }   // pipe l<r> is subroom r's (a pipe that came up: one that never did is asked for again as before)
      if (L.farPid && !L.sb) { try { io.publish({ id: L.id, a: L.opener ? io.me() : L.far, b: L.opener ? L.far : io.me(), up: 0, v: 0, gone: 1 }); } catch (e) {} }
      try { io.changed(L.far); } catch (e) {}
      if (mineP && refuted) refute(mineP, io.me(), L.far);
    }
    // THE VOUCH ON DEMAND. A relay vouch is asked for only when a credential ask is about to present it (and while a
    // link has none at all yet), never on a timer: a vouch good for at least one credential answer's wait is usable.
    const usableAt = (e) => e - io.now() > FETCH_TIMEOUT_MS;
    const fresh = (L) => !!(L.mine && L.peer && usableAt(L.mine.e) && usableAt(L.peerE));
    // e: the subroom my end sits in (base 36), so the far end vouches its pipe end toward the right side: pipe l<r> joins r and
    // the subroom it hangs from, and either side may have opened it (SUB.3: a re-pipe asked for a subroom cut off from mine)
    // An opener that is in the meeting already says so ahead of its ask (io.proof: made with the room's seat key, good
    // for this page alone; a frame of its own: an ask has no room for it in a relay frame's fixed size): a seat whose
    // door a waiting room holds answers a member's pipe as before.
    function sendAsk(L) {
      if (L.direct) return; L.sentAt = io.now();
      if (L.opener && !L.sb && io.proof) { let pr = null; try { pr = io.proof(); } catch (e) {} if (pr && NONCE_RE.test(String(pr.n)) && MAC_RE.test(String(pr.m))) tvSend(L.far, { k: 'tv', q: 'k', l: L.l, n: pr.n, m: pr.m }); }
      tvSend(L.far, { k: 'tv', q: 'a', l: L.l, d: io.dev(), b: io.blocked() ? 1 : 0, e: mySubFor(L).toString(36) });
    }
    // My vouch names the subroom my relay socket sits in: a pipe I opened for a NEW subroom waits until my door is that
    // subroom; a re-pipe I opened (my own subroom's, or one cut off from mine) and a standby I opened name my door as it is.
    const mySubFor = (L) => (L.in != null ? (io.sub ? io.sub() : 0) : L.opener ? (L.own != null ? L.own : Number(L.l.slice(1))) : (io.sub ? io.sub() : 0));   // SUB.13: a seat link's two ends sit in one door: both vouches name it (the Worker's walked-in record)
    function askMine(L) { if (!L.farDev || L.direct) return; if (io.sub && io.sub() !== mySubFor(L)) return; L.vAskAt = io.now(); io.askVouch(L.farDev, L.l); }
    // TURN.10.2 THE LADDER RULE for credentials: the wait belongs to the SUBJECT (my end's credential for l<r> / s<r>, per pool),
    // never to the link or client that asked. A link made again (a standby warmed anew toward another seat, a pipe re-dialled,
    // a client restarted) inherits it, so a no-pipe is not asked again before the ladder's longest wait while nothing it named
    // changed (live 2026-11-29: a standby re-warmed every dial budget, each time with a fresh client: 186 asks in 16 min).
    const credMem = new Map();   // pool + ':' + link name → { failures, refusal, due, final }
    const FINAL_MS = K.TURN_RETRY_MAX_X * RETRY_MS;
    const credKey = (L, pool) => pool + ':' + L.l;   // read at each answer: a standby that took over asks as its pipe l<r> from then on
    // THE GRANT TAG rides on the naming of my standby seat (tv q 's', field n); a standby seat forgets a final
    // refusal of s<r> only when the tag is new (asking again on EVERY naming was a restart loop: 0ed954cd).
    const grantTag = new Map();   // r -> my tag of pipe r's latest grant (live end)
    const sbTagSeen = new Map();  // 's<r>' -> the last tag my live end named me under (standby seat); 'l<r>' -> my far end's
    const tagged = (r, f) => (grantTag.has(r) ? Object.assign(f, { n: grantTag.get(r) }) : f);
    // credChanged(r, why): something a final refusal of pipe r named changed (a fresh grant for r: the service holds its record
    // again). Both pools' l<r> and s<r> are forgotten, and a live client still waiting on them asks now.
    function credChanged(r, why, tellFar) {
      let n = 0;
      for (const k of Array.from(credMem.keys())) { const l = k.slice(k.indexOf(':') + 1); if (l === 'l' + r || l === 's' + r) { credMem.delete(k); n++; } }
      for (const L of links.values()) if (L.state !== 'closed' && pipeNo(L.l) === r) { try { if (L.cred) L.cred.poke(); if (L.paid) L.paid.poke(); } catch (e) {} }
      if (n) log('turn-cred named change ' + r + ' ' + why);
      // The standby seat's credential is asked on ANOTHER page: it hears of the change only by its naming. A fresh grant tag,
      // and the live end names its standby seat again now (a standby not up yet: its warm ladder starts over).
      grantTag.set(r, Math.floor(io.now()).toString(36).slice(-8));   // the change's own time: one tag a grant, no random
      const P = livePipe(r);
      if (P && !P.sbUp) { P.sbFail = 0; P.sbNext = 0; P.sbAt = 0; }
      // a standby up now is named again too (its seat answers 'r'): it learns the tag before any later refusal of its own, so
      // a re-warm after that refusal carries a tag it has seen and asks nothing
      else if (P && P.sbSeat && P.sbSeat !== io.me() && (!P.opener || P.farSb)) tvSend(P.sbSeat, tagged(r, P.opener ? { k: 'tv', q: 's', l: 's' + r, d: P.farSb, e: P.farR.toString(36) } : { k: 'tv', q: 's', l: 's' + r }));
      // a re-grant is seen at my door only: the far live end (its own standby end asks too) hears the tag on the pipe
      if (tellFar && P) tvSend(P.far, { k: 'tv', q: 's', l: P.l, n: grantTag.get(r) });
    }
    function farTagHeard(L, tag) {   // my pipe's far end was re-granted: a named change here too (never said back)
      if (sbTagSeen.get(L.l) === tag) return;
      sbTagSeen.set(L.l, tag); credChanged(pipeNo(L.l), 'my far end was re-granted');
    }
    function sbTagHeard(sl, tag) {
      if (sbTagSeen.get(sl) === tag) return;
      sbTagSeen.set(sl, tag);
      let n = 0;
      for (const k of Array.from(credMem.keys())) { const e = credMem.get(k); if (k.slice(k.indexOf(':') + 1) === sl && e && e.final) { credMem.delete(k); n++; } }
      if (!n) return;
      for (const M of links.values()) if (M.sb && M.l === sl && M.state !== 'closed') { try { if (M.cred) M.cred.poke(); if (M.paid) M.paid.poke(); } catch (e) {} }
      log('turn-cred named change ' + sl + ' a new grant tag from my live end');
    }
    function credFor(L, pool) {
      return createCredentials({ ask: io.ask, room: io.sid(), pool, now: io.now, setTimer: io.setTimer, clearTimer: io.clearTimer, phase: () => linkPhase(L.id),
        finalMs: FINAL_MS,
        mem: { get: () => credMem.get(credKey(L, pool)) || null, set: (m) => { credMem.set(credKey(L, pool), m); if (m.final) log('turn-cred ' + L.l + ' ' + pool + ' ' + m.refusal + ': final, asked again in ' + Math.round((m.due - io.now()) / 1000) + ' s or on a named change'); }, clear: () => credMem.delete(credKey(L, pool)) },
        extra: () => {
          if (!fresh(L)) {   // the ask waits (the client retries) for both ends' fresh vouches, each made now
            if ((!L.mine || !usableAt(L.mine.e)) && io.now() - L.vAskAt > RESEND_MS) askMine(L);
            if ((!L.peer || !usableAt(L.peerE)) && io.now() - L.sentAt > RESEND_MS) sendAsk(L);   // an ask is the far end's cue to send its vouch
            return null;
          }
          const b = { vouch: L.mine.v, peerVouch: L.peer };
          if (pool === 'paid') {   // the ticket of the subscriber whose vouch this link uses (vouchPayers)
            const s = (io.subs() || []).find((x) => x.key === L.payer);
            if (!s || !s.ticket) return null;
            b.ticket = s.ticket;
          }
          return b;
        },
        onChange: (k) => onCred(L, pool, k) });
    }
    function onCred(L, pool, k) {
      log('turn-cred ' + short(L.far) + ' ' + pool + ' ' + k);
      if (L.state === 'closed') return;
      if (L.web) {   // TURN.18: the web path shows each fresh credential on its open socket; the connection itself never moves
        if (pool === 'free') {
          if (k === 'expired') { close(L, 'expired'); return; }
          if (!L.readyMe) { L.readyMe = true; tvSend(L.far, { k: 'tv', q: 'r', l: L.l }); }
          webGo(L);
        } else {
          const was = L.paidMe; L.paidMe = k !== 'expired';
          if (L.paidMe) webAuth(L, 'paid');
          if (was !== L.paidMe) tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: L.paidMe ? 1 : 0 });
        }
        io.changed(L.far);
        return;
      }
      if (pool === 'free') {
        if (k === 'ok' && !L.readyMe) { L.readyMe = true; io.reset(L.far); tvSend(L.far, { k: 'tv', q: 'r', l: L.l }); maybeDial(L); }
        else if (k === 'ok' && L.tookOver) { L.tookOver = false; move(L, 'took-over'); }
        else if (k === 'renewed' && !L.paidMe) move(L, 'renewed');
        else if (k === 'expired' && !L.paidMe) close(L, 'expired');
      } else {
        // 'p' (b 1) waits for the move itself: my pc rides a paid server (onServer), or one move's time has passed (paidSay)
        if (k === 'ok' || k === 'renewed') { const was = L.paidMe; L.paidMe = true; if (!was) { L.paidAt = io.now(); L.paidSaid = false; } move(L, k === 'ok' ? 'paid' : 'paid-renewed'); }
        else if (k === 'expired') { L.paidMe = false; L.paidSaid = false; move(L, 'paid-expired'); tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: 0 }); }
      }
      io.changed(L.far);
    }
    // Both vouches in hand: a client asks for its credential; an end that is no client is ready at once.
    function haveBoth(L) {
      if (L.readyMe || L.state === 'closed') return;
      L.client = clientEnd(io.blocked(), L.farBlocked, L.opener);
      if (L.client) { if (!L.cred) { L.cred = credFor(L, 'free'); L.cred.start(); } }
      else { L.readyMe = true; io.reset(L.far); tvSend(L.far, { k: 'tv', q: 'r', l: L.l }); maybeDial(L); }   // both ends dial on a fresh pc: a half-made one from a door knock (still checking, an offer of its own out) ignores the dial ask
      if (L.state === 'ask') L.state = 'swap';
    }
    // SUB.5 THE DIRECT STANDBY (TURN.7, the sim's sweep (1)): a standby whose two ends reach each other without TURN is
    // dialled on a plain pc (no server, no credential, no vouch), and once it is open beside a pipe on TURN it IS the pipe
    // (SUB.8: the two change places, make before break). A direct pipe carries everything, video too, and takes no vouch slot.
    function setDirect(L) {
      if (L.direct || L.state === 'closed') return;
      L.direct = true; L.directAt = io.now(); L.video = true; L.client = false; L.readyMe = true;
      if (L.cred) { try { L.cred.stop(); } catch (e) {} L.cred = null; }
      if (L.state === 'ask') L.state = 'swap';
      if (L.state === 'up') { L.state = 'swap'; L.dialAt = 0; }   // a standby that was up on TURN is dialled again, plain: it is up (and says so, direct) when that connection is
      log('turn-direct ' + short(L.far) + ' ' + L.l);
      io.reset(L.far);   // a pc not yet open, built on relay-only settings, is built again plain
      tvSend(L.far, { k: 'tv', q: 'r', l: L.l });
      maybeDial(L);
      io.changed(L.far);
    }
    // ---- TURN.18: the web path -------------------------------------------------------------------------------------
    // webStart: this link leaves the relay protocol for the web path. `mine`: my own connection found no relay path
    // (the far end is told); else the far end said so. Both ends hold a credential on the web path (each shows its own
    // to the server), so an end that was no client asks for one now. The opener names the host; the link's dial
    // budget starts again, since the first one was spent learning that the relay protocol does not pass.
    function webStart(L, mine, host) {
      if (L.state === 'closed' || L.state === 'up') return;
      // no usable pc here (its connection gathers no candidate: the web path's in-page pair could not connect either): the
      // page is carried by a seat instead (run.html carryInstead, docs/turn-carry.md). The link ends with the mesh it left.
      if (io.noPc && io.noPc()) { if (!L.noPc) { L.noPc = true; log('turn-web ' + short(L.far) + ' no usable connection here: carried instead'); } return; }
      if (!io.web || !io.web()) { if (!L.webNo) { L.webNo = true; log('turn-web ' + short(L.far) + ' not in this browser'); } return; }
      if (!L.web) {
        L.web = true; L.webMine = !!mine; L.askAt = io.now();
        log('turn-web ' + short(L.far) + (mine ? ' no relay path from here' : ' the far end has no relay path'));
        if (!L.cred && L.mine && L.peer) { L.cred = credFor(L, 'free'); L.cred.start(); }
        io.changed(L.far);
      }
      if (host && !L.opener && L.webHost !== host) { L.webHost = host; if (L.webOpen) { L.webOpen = false; try { io.webClose(L.far); } catch (e) {} } }
      webGo(L);
    }
    function webSay(L) { if (L.noPc) return; L.webSaidAt = io.now(); const f = { k: 'tv', q: 'w', l: L.l }; if (L.opener && L.webHost) f.m = L.webHost; tvSend(L.far, f); }
    // p: the link's id (both ends derive it from their two ids): two links of a room may share a link name, and the
    // server pairs the two ends of THIS one by it
    function webCred(L) { const g = L.cred && L.cred.servers(); return g && g[0] ? { u: g[0].username, c: g[0].credential, p: L.id } : null; }
    function webAuth(L, pool) {
      if (!L.webOpen) return;
      if (pool === 'paid') { const g = L.paid && L.paid.servers(); if (g && g[0]) io.webAuth(L.far, { pool: 'paid', u: g[0].username, c: g[0].credential }); return; }
      const a = webCred(L); if (a) io.webAuth(L.far, a);
    }
    // webGo: open my end once I hold a credential and the host is known; a live end is shown each fresh credential.
    function webGo(L) {
      if (!L.web || L.state === 'closed') return;
      const mine = (L.cred && L.cred.web()) || [];
      if (L.opener && !L.webHost && mine.length) L.webHost = mine[0];
      if (!L.webSaidAt || (L.opener && L.webHost && !L.webSaidHost)) { if (L.opener && L.webHost) L.webSaidHost = true; webSay(L); }
      const a = webCred(L);
      if (!a || !L.webHost) return;
      if (L.webOpen) { webAuth(L, 'free'); if (L.paidMe) webAuth(L, 'paid'); return; }
      if (!webHostOk(L.webHost, mine)) { if (L.webBad !== L.webHost) { L.webBad = L.webHost; log('turn-web ' + short(L.far) + ' host not of my service: ' + L.webHost); } return; }
      L.webOpen = true; L.readyMe = true; L.state = 'dial'; if (!L.dialAt) L.dialAt = io.now();
      log('turn-web open ' + short(L.far) + ' ' + L.webHost);
      io.webOpen(L.far, { url: (io.webScheme ? io.webScheme() : 'wss://') + L.webHost + '/', auth: a });
      if (L.paidMe) webAuth(L, 'paid');
    }
    // TURN.22.2 A WEB LINK FOLLOWS ITS GRANT. A web link holds one socket on one server's pipe. When the opener's
    // newest grant no longer lists that host (the server is leaving for an update; the credential service names it in no
    // new answer), the opener names the grant's first host with the word that opened the path ('w') and both ends move
    // there, make before break: a second socket, the same sealed session, then the first socket closes
    // (meet-tunnel.js move). The pair's connection and every track stay as they are. The far end moves only to a host
    // its own grant allows; a move that does not land is tried again one move's time later.
    function webFollow(L) {
      if (!L.web || !L.webOpen || L.state !== 'up' || !io.webMove) return;
      const mine = (L.cred && L.cred.web()) || [];
      if (L.opener) { if (!mine.length || mine.indexOf(L.webHost) >= 0) { L.webTo = ''; return; } L.webTo = mine[0]; }
      if (!L.webTo || L.webTo === L.webHost) { L.webTo = ''; return; }
      if (!webHostOk(L.webTo, mine)) return;
      const now = io.now();
      if (L.webMvAt && now - L.webMvAt < MOVE_MS) return;
      L.webMvAt = now;
      log('turn-web move ' + short(L.far) + ' ' + L.webHost + ' to ' + L.webTo);
      if (L.opener) tvSend(L.far, { k: 'tv', q: 'w', l: L.l, m: L.webTo });
      if (io.webMove(L.far, (io.webScheme ? io.webScheme() : 'wss://') + L.webTo + '/') === 'dialled') webMoved(L.far, true);   // not up at the tunnel: nothing to carry, it dials the new host
    }
    function webMoved(pid, ok) {
      const L = links.get(pid); if (!L || !L.web || !L.webTo) return;
      if (!ok) { log('turn-web move not done ' + short(L.far)); return; }
      log('turn-web moved ' + short(L.far) + ' ' + L.webTo);
      L.webHost = L.webTo; L.webTo = ''; L.webMvN = (L.webMvN || 0) + 1;
      io.changed(L.far);
    }
    function maybeDial(L) {
      if (L.web) return;
      if (!L.opener || !L.readyMe || !L.readyFar || L.dialAt || (L.direct && !L.dEcho)) return;   // a direct standby dials once the far end echoed 'd' (its pc is plain too)
      L.dialAt = io.now(); L.state = 'dial';
      log('turn-dial ' + short(L.far) + ' client=' + (L.client ? 1 : 0));
      io.dial(L.far);
    }

    // A `tv` frame from the far end (relay, or the pair's own channel once open).
    function onFrame(from, f) {
      if (!tvOk(f) || from === io.me()) return;
      if (f.q === 'c') { cutHeard(from, f); return; }   // TURN.5.3
      if (f.q === 'e' && f.b === 4) { walkOutHeard(from, pipeNo(f.l)); return; }   // SUB.13.6: the TURN seat I said "you alone" to founded its door (no link of mine names it)
      let L = links.get(from);
      // (c) NOT MINE: the far end of my pipe says it holds no link with me. Only the page at the other end of that very record can
      // say it (L is my link with `from`), and only a pipe that is UP is ended by it: the word answers traffic, which only an
      // open pipe sends, so a link being opened is never the one it speaks of. The word names no link and reaches nothing else.
      // (A seat of my own door: a pipe joins two doors, that link ends by the door's own reading and its connection stays.)
      if (f.q === 'x' && f.b === 4) { const s = io.seat(); if (L && !L.sb && L.state === 'up' && !(s && (s.view || []).indexOf(from) >= 0)) { log('turn-link ' + L.l + ': ' + short(from) + ' holds no link with me'); close(L, 'far-closed', true); } return; }
      // ONE LINK A PAIR: the first answer of a pipe I opened to a person I hold another pipe with: my new pipe is the one
      // (I opened it on a fresh grant); the old link ends (its pc stays). Read on the old link, the answer was an ask for
      // another pipe, and each side's frames replaced the other's link for good.
      if (L && !L.sb && L.l !== f.l && f.l[0] === 'l' && L.l[0] === 'l') { for (const x of links.values()) if (x.opener && !x.farPid && x.l === f.l && x.state !== 'closed') { close(L, 'superseded', true); L = null; break; } }
      if (!L && onSide(from, f)) return;
      if (!L) {   // the first answer of a pipe I opened: from now on it is addressed by the far end's peer id
        for (const x of links.values()) if (x.opener && !x.farPid && x.l === f.l) { L = x; break; }
        if (L) { links.delete(L.far); L.far = from; L.farPid = from; L.id = linkId(io.me(), from); links.set(from, L); }
      }
      if (L) L.heardAt = io.now();
      // SUB.5: the standby's opener knows its far end now; a plain pc of mine reached it off TURN: only a proven direct path
      if (L && L.sb && L.opener && !L.direct && L.farPid && L.l === f.l && f.q !== 'x' && io.directSeen && io.directSeen(L.farPid)) { setDirect(L); L.dSentAt = io.now(); tvSend(L.far, { k: 'tv', q: 'd', l: L.l }); }
      if (f.q === 'h') return;   // the door's word is the page's to read (heldWord below says what it means for a pipe of mine)
      if (f.q === 'k') { if (f.l[0] === 'l' && io.proofIn) { try { io.proofIn(from, f); } catch (e) {} } return; }   // a member's proof, ahead of its pipe's ask: the page reads it
      if (f.q === 't') {
        if (L && L.sb && L.l === f.l) takeover(L, f.b === 1 ? 'healed' : 'the far standby end took over');
        // (b) the word and its echo: the end that took over says it again until the far end says it back; an end that holds the
        // pipe already says it back (never while it waits for an echo itself, once a resend interval and a few times in all: no
        // word runs in a circle)
        else if (L && !L.sb && f.l[0] === 's' && L.l === 'l' + pipeNo(f.l)) {
          if (L.tSay) L.tSay = null;
          else if ((L.tEchoN || 0) <= WALK_SAY && io.now() - (L.tEchoAt || -RESEND_MS) >= RESEND_MS) { L.tEchoAt = io.now(); L.tEchoN = (L.tEchoN || 0) + 1; tvSend(from, f.b === 1 ? { k: 'tv', q: 't', l: f.l, b: 1 } : { k: 'tv', q: 't', l: f.l }); }
        }
        return;
      }
      // the far end names its side's standby seat only while it holds no standby up: the opener opens one toward it
      if (f.q === 'o') {   // SUB.8.1, between the two ends of a pipe
        if (!L || L.sb || L.l !== f.l || L.state === 'closed') return;
        if (f.b === undefined) L.farS1 = String(f.m).split(',');
        else if (f.b === 1 && !L.opener && s1List().indexOf(f.m) >= 0) { log('turn-probe stand ' + L.l + ' on my seat ' + short(f.m)); L.sbWant = f.m; restand(L); }
        else if (f.b === 4 && !L.opener) { log('turn-probe unstand ' + L.l + ': the probe\'s pair found no path, TURN.9\'s seat again'); L.sbWant = null; L.sbFar = null; restand(L); }   // SUB.8.1 (refute)
        else if (f.b === 3 && L.opener && (L.farS1 || []).indexOf(f.m) >= 0) netFirst(L, f.m);   // a far seat's own network changed (its end passed the word on)
        return;
      }
      if (f.q === 's' && L && !L.sb && L.l === f.l && f.d === undefined && typeof f.n === 'string') { farTagHeard(L, f.n); return; }   // the far end's re-grant (the grant tag)
      // the opener asks for my side's standby seat (a bare 's': it lacks the name): the name of this warm again, by the door
      // (the way the first one took carried nothing); a seat that has not said its device yet is named when it does
      if (f.q === 's' && L && !L.sb && !L.opener && L.l === f.l && f.d === undefined) { if (L.sbDev && L.sbSeat && L.state === 'up') tvSend(L.far, { k: 'tv', q: 's', l: L.l, d: L.sbDev }, true); return; }
      if (f.q === 's') { if (L && !L.sb && L.opener && L.l === f.l && f.d) { L.sbUp = false; L.sbAt = 0; if (L.farSb !== f.d) L.farSb = f.d; } return; }   // (sbAt 0: ask my side's seat at once; a standby already up answers 'r' at once, bindStandby)
      if (f.q === 'x') {
        if (L && L.l === f.l) {
          if (f.b === 1 && L.opener) { sub.why = 'full'; log('turn-link refused ' + short(from) + ' ' + L.l + ': the meeting is full'); }
          if (f.b === undefined) neverUp(L, 'far-closed', true); else close(L, f.b === 1 ? 'full' : f.b === 2 ? 'far-dialfail' : f.b === 3 ? 'walked' : 'far-closed', true);   // b 3: the far end walked into my door: the pc stays. A plain goodbye may end a dial that never came up: SUB.3 (c), whichever end gave up first
        }
        return;
      }
      if (f.q === 'a') {
        // ONE LINK A PAIR: a pipe ask for another pipe than the one I hold with this person means it holds mine no more (it walked,
        // re-founded, asks again): my old link is stale and gives the slot up (its pc stays); dropped, the ask went unanswered for good.
        // A pipe I opened myself stands against a crossing ask from where it reaches the asker (the subroom it names is the one
        // my pipe was granted toward): each of the two asks would replace the other's link, and again, for good. It gives way
        // when the asker sits elsewhere now (it walked or re-founded: e names another subroom).
        if (L && L.l !== f.l && L.l[0] === 'l' && f.l[0] === 'l' && (!L.opener || (f.e !== undefined && parseInt(f.e, 36) !== L.farR))) { close(L, 'superseded', true); L = null; }
        if (!L) {
          const s = io.seat();
          if (!s || !s.greeter) return;                       // only a seated greeter can be vouched for: say nothing
          if (s.view.indexOf(from) >= 0 && io.reach(from) === 'direct') return;   // reached already: no link
          // ONE DOOR: a pipe is a way into the meeting, so its ask stands where a knock stands. While a waiting room holds
          // the door, a seat answers the ask of a host, of a page a host admitted, or of a member (its proof); any other
          // asker is told to wait and gets no link (io.held says the word and puts the page on the hosts' list).
          if (f.l[0] === 'l' && io.held && io.held(from, f)) return;
          if (f.l[0] === 's') {   // a standby: only a seat its own live end named takes it
            if (!sbExpect.has(f.l)) return;
            L = newLink(from, f.l, false); L.heardAt = io.now(); L.liveEnd = sbExpect.get(f.l);
          }
          if (!L) { L = newLink(from, f.l, false); L.heardAt = io.now(); if (f.l[0] === 'l') credChanged(pipeNo(f.l), 'a new pipe asked of me'); }   // an opener opens l<r> only on a fresh grant (subFound)
        }
        if (L.l !== f.l) return;
        const first = !L.farDev;
        L.farDev = f.d; L.farBlocked = f.b === 1;
        if (!L.opener && f.e !== undefined) L.farR = parseInt(f.e, 36);   // the opener's subroom (an older page says none: the pipe's own)
        if (!L.opener && (first || io.now() - L.sentAt > RESEND_MS)) sendAsk(L);   // the target answers with its own device and network
        if (!L.mine || !usableAt(L.mine.e)) { if (io.now() - L.vAskAt > RESEND_MS / 2) askMine(L); }
        else tvSend(L.far, { k: 'tv', q: 'v', l: L.l, e: L.mine.e.toString(36), n: L.mine.n, m: L.mine.m });
        return;
      }
      if (!L || L.l !== f.l) return;
      if (f.q === 'v') {
        if (!L.farDev) return;
        const e = parseInt(f.e, 36);
        L.peer = vouchToken(io.sid(), L.farR, L.farDev, io.dev(), L.l, e, f.n, f.m); L.peerE = e;
        if (L.mine) haveBoth(L);
        return;
      }
      if (f.q === 'e' && f.b === 3) { if (wo.grant && L && L.far === wo.grant.far && L.l === f.l) { wo.grant.heard = true; walkOutStep(io.now()); } return; }   // SUB.13.6: my holder heard I walk out
      if (f.q === 'e' && f.b === 2) { if (L && !L.sb && L.l === f.l && L.in === L.far) pipeAgain(L, pipeNo(L.l), 'walks out to '); if (L && L.l === f.l && L.in == null) tvSend(from, { k: 'tv', q: 'e', l: f.l, b: 3 }); return; }   // SUB.13.6: my TURN seat walks out: its goodbye at my door is that walk, not a leave
      if (f.q === 'e' && (f.b === 7 || f.b === 8 || f.b === 9)) {   // SUB.13.14: the far end's carried leg is here (b 7, answered b 8), it heard mine (b 8), or its carried leg is gone again (b 9: its word is void)
        if (L && !L.sb && L.l === f.l && L.in != null) {
          ownSync(L);
          if (f.b === 7) { if (!L.carryFar) log('sub-seat ' + L.l + ': the media a friend carries reaches ' + short(L.far)); L.carryFar = true; tvSend(from, { k: 'tv', q: 'e', l: L.l, b: 8 }); if (L.carryMine && L.carryN < WALK_SAY) { L.carryN++; L.carrySaidAt = io.now(); tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 7 }); } }   // (a word of mine it lost to a reset of its own: said again, bounded)
          else if (f.b === 8) L.carryEcho = true;
          else L.carryFar = false;
        }
        return;
      }
      if (f.q === 'e' && (f.b === 5 || f.b === 6)) { if (L && !L.sb && L.l === f.l && L.in != null) { ownSync(L); if (f.b === 5) { if (!L.ownHeard) log('sub-seat ' + L.l + ': ' + short(L.far) + ' hears my own stream, my mix to it ends'); L.ownHeard = true; io.changed(L.far); tvSend(from, { k: 'tv', q: 'e', l: L.l, b: 6 }); } else L.hearEcho = true; } return; }   // SUB.13.2: one copy of a voice, both sides (only on a seat link: a late word on a pipe again is dropped)
      if (f.q === 'e') { if (f.b === 1) { if (L.in === io.me()) L.inHeard = true; return; } if (L.sb || L.in === io.me()) return; if (L.in !== L.far) { L.in = L.far; L.go = null; L.wk = null; log('sub-walk held ' + L.l + ': ' + short(L.far) + ' walked in, my link to it is its seat link'); io.changed(L.far); } tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 1 }); return; }   // SUB.13.2: the far end walked into my door on this link: I am its holder
      if (f.q === 'r') { L.readyFar = true; maybeDial(L); return; }
      if (f.q === 'd') { if (!L.sb) return; if (L.opener) { if (L.direct && !L.dEcho) { L.dEcho = true; maybeDial(L); } } else { setDirect(L); tvSend(L.far, { k: 'tv', q: 'd', l: L.l }); } return; }   // the target echoes: the opener dials only then
      if (f.q === 'w' && L.web && L.state === 'up' && !L.opener && f.m && f.m !== L.webHost) { L.webTo = f.m; webFollow(L); return; }   // TURN.22.2: the opener moves the link to another server
      if (f.q === 'w') { webStart(L, false, f.m); if (L.opener && io.now() - L.webSaidAt > RESEND_MS / 2) webSay(L); return; }
      // the far end moved its pool: it moves the pc itself (its own restart, or 'i' to the offerer), so no restart here:
      // a second one per move restarted the path again mid-move and the video's estimate with it (vouched one-way, 2026-11-12)
      if (f.q === 'p') { L.paidFar = f.b === 1; io.changed(L.far); return; }
      if (f.q === 'i') { if (f.b === 1 && lookable(L)) { L.look = true; L.lookAt = io.now(); move(L, 'look'); } else move(L, 'far'); return; }   // b 1: TURN.7.2, the far end looks in place
      if (f.q === 'n') { L.farRelay = f.b !== 1; pathRead(L); return; }   // TURN.7.2: the far end's own half of the selected pair
      if (f.q === 'b') { const was = L.farBusy; L.farBusy = f.b === 1; if (was !== L.farBusy) { log('turn-busy far ' + short(L.far) + ' ' + (L.farBusy ? 'on' : 'off')); io.changed(L.far); } return; }
    }
    // TURN.13: each look at the link pc (every THROTTLE_LOOK_MS while it carries video): the browser's send estimate,
    // the loss and round trip the far end reports. throttleNext decides the step (pure, below).
    // m = { stale, voiceFull, voiceN, data } (run.html turnWatch): the link's reports, its audio senders and its data.
    // Every TURN link's voices are watched (TURN.13); its video steps only while it carries video.
    function onCapacity(pid, bps, loss, rtt, limited, m) {
      const L = links.get(pid); if (!L || L.state !== 'up' || L.direct) return;
      const now = io.now(); L.capAt = now; L.cap = bps;
      const x = m || {};
      if (!L.ts) L.ts = { step: 0, busy: false };
      const was = L.ts.busy ? -1 : L.ts.step, vWas = L.ts.voice || 'full';
      throttleNext(L.ts, { bps, loss, rtt, limited: !!limited, cap: L.thr && L.thr.step >= 0 ? L.thr.maxBitrate : 0, stale: !!x.stale, voiceFull: +x.voiceFull || 0, voiceN: x.voiceN | 0, data: +x.data || 0, video: !!L.video, screen: !!x.screen, flow: !!x.flow, clean: !!x.clean, vRate: +x.vRate || 0, settling: now - Math.max(L.upAt || 0, L.pathAt || 0) < THROTTLE_UP_MS, fresh: x.fresh == null ? undefined : !!x.fresh }, now, tick);
      if ((+loss || 0) >= THROTTLE_LOSS || x.stale) log('turn-lossy ' + short(L.far) + ' loss=' + Math.round((+loss || 0) * 100) + '%' + (x.lossKind ? '(' + x.lossKind + ')' : '') + (x.stale ? ' stale ' + Math.round((+x.vRate || 0) / 1000) + 'k' : '') + ' flow=' + (x.flow ? 1 : 0) + ' cap=' + Math.round((bps || 0) / 1000) + 'k voices=' + (x.voiceN | 0) + ' data=' + Math.round((+x.data || 0) / 1000) + 'k');   // what made a look congested (TURN.13)
      if (L.ts.voice !== 'low') L.voiceLow = 0; else if (vWas !== 'low' || !L.voiceLow) L.voiceLow = voiceLow(x.voiceN, tick);   // latched: the step is set once per step down
      if (L.ts.voice !== vWas) { log('turn-voice ' + short(L.far) + ' ' + (L.voiceLow ? 'low ' + Math.round(L.voiceLow / 1000) + 'k' : 'full') + ' cap=' + Math.round((bps || 0) / 1000) + 'k'); io.changed(L.far); }
      if (!L.video) return;
      const st = L.ts.busy ? -1 : L.ts.step;
      if (st !== was || !L.thr || L.thrScreen !== !!x.screen) { L.thrScreen = !!x.screen; setThrottle(L, st < 0 ? { step: -1 } : stepOf(st, bps, tick, x.screen)); }
    }
    // The pc must ride a server of its CURRENT settings: after a pool move (free -> paid, or back) the move is one ICE
    // restart, and a restart lost to glare left the media on the old pool's allocation (measured 2026-11-12: a vouched
    // link on the free server, its video clamped by the free pool's per-allocation limit). server: the selected local
    // candidate's TURN server (host:port). Off its settings for a dial's time: restart again, once a dial's time.
    function onServer(pid, server) {
      const L = links.get(pid); if (!L || L.state !== 'up' || !L.client || !server) return;
      const list = configOf(L).iceServers || [];
      if (!list.length) { L.offSince = 0; return; }   // no credential of this link yet (a takeover's, a refused one): the pc keeps the path it has
      const on = list.some((x) => (Array.isArray(x.urls) ? x.urls : [x.urls]).some((u) => String(u).replace(/^turns?:/, '').split('?')[0] === server));
      const now = io.now();
      if (on) { L.offSince = 0; if (L.paidMe && L.paid && !L.paidSaid) paidSay(L, 'moved'); return; }
      if (L.mvWant || (L.mvAt && now - L.mvAt < MOVE_MS)) { L.offSince = 0; return; }   // a move is waiting or on its way: the old server is where the pc should still be
      if (!L.offSince) { L.offSince = now; return; }
      if (now - L.offSince >= RESEND_MS && now - (L.offFixAt || 0) >= MOVE_MS) { L.offFixAt = now; log('turn-pool off its settings ' + short(L.far) + ' (rides ' + server + '): move again'); move(L, 'off-settings'); }
    }
    // TURN.7.2 THE LOOK IN PLACE. A pair that holds a path of the link on TURN
    // is a pair of the SUB.8.1 rounds like any other: a firewall may open later, and with one or two seats a side every
    // pair holds a path, so no other seat is there to find the direct pair. One connection a pair: its dial is a look on
    // its own connection. Both ends let that connection gather direct candidates beside the relayed ones and it is
    // restarted once (a move): the relayed pair carries until the restart has settled, and ICE takes a direct pair when
    // one works. The verdict is the connection's own: each end reads the pair IT sends on (the page's watcher, onLocal:
    // a relay at either end of it, or none) and says so ('n'); the two ends may send on different pairs, so only with no
    // relay in either end's reading is the path direct, from that moment: the credential stops,
    // video flows, no vouch slot (TURN.7: the TURN path closes, the pipe stays). The same reading takes it back: a relay
    // at either end again and the path is on TURN as before (its credential is asked for again).
    // Not looked at: a link that is not up, one that is direct, one on the web path (that connection ends in this page).
    function lookable(L) { return !!L && L.state === 'up' && !L.direct && !L.web && !L.noPc; }
    function look(L) {
      L.look = true; L.lookAt = io.now(); L.lookN++;
      log('turn-look ' + short(L.far) + ' ' + L.l + ' #' + L.lookN);
      if (io.settings) io.settings(L.far);
      tvSend(L.far, { k: 'tv', q: 'i', l: L.l, b: 1 });   // the far end takes the same settings, then the pair's offerer restarts
    }
    function onLocal(pid, relay) {
      const L = links.get(pid); if (!L || !L.look || L.state !== 'up' || L.web) return;
      // relay: the pair my end sends on has a relay at either end. "No relay" counts once two readings in a row say so (a
      // restart passes through pairs it does not keep); a relay counts at once.
      L.clearN = relay ? 0 : (L.clearN || 0) + 1;
      relay = !!relay || L.clearN < 2;
      if (L.mineRelay !== relay) { L.mineRelay = relay; L.nSentAt = io.now(); tvSend(L.far, { k: 'tv', q: 'n', l: L.l, b: relay ? 0 : 1 }); }
      pathRead(L);
    }
    function pathRead(L) {
      if (!L.look || L.state !== 'up') return;
      if (!L.direct && L.mineRelay === false && L.farRelay === false) inPlace(L);
      else if (L.direct && L.inPlace && (L.mineRelay === true || L.farRelay === true)) backOnTurn(L);
    }
    function sbSays(L) {   // a standby's live end hears where its standby stands (as at 'up')
      if (!L.sb || L.state !== 'up') return;
      if (L.liveEnd && L.liveEnd !== io.me()) tvSend(L.liveEnd, { k: 'tv', q: 'r', l: L.l, b: L.direct ? 1 : 0 });
      else if (L.liveEnd === io.me()) { const P = livePipe(pipeNo(L.l)); if (P) { P.sbUp = true; P.sbDirect = !!L.direct; if (!L.direct) refute(P, io.me(), L.far); } }   // (off its direct path: that pair's verdict is taken back, and a probe's standby leaves it)
    }
    function inPlace(L) {
      L.direct = true; L.inPlace = true; L.directAt = io.now(); L.dEcho = true; L.video = true; L.client = false;
      if (L.cred) { try { L.cred.stop(); } catch (e) {} L.cred = null; }
      if (L.paid) { try { L.paid.stop(); } catch (e) {} L.paid = null; } L.paidMe = false; L.paidFar = false; L.paidSaid = false;
      L.vouched = false; L.thr = null; L.busy = false; L.farBusy = false; L.voiceLow = 0; L.mvWant = false;
      log('turn-direct in place ' + short(L.far) + ' ' + L.l + ' (' + (L.lookN ? 'my look #' + L.lookN : 'the far end\'s look') + ', ' + (io.now() - L.lookAt) + ' ms)');
      sbSays(L); subChanged('a pipe of mine'); io.changed(L.far);
    }
    function backOnTurn(L) {
      L.direct = false; L.inPlace = false; L.video = false; L.vouched = false;
      L.client = clientEnd(io.blocked(), L.farBlocked, L.opener);
      if (L.client && !L.cred) { L.tookOver = true; L.cred = credFor(L, 'free'); L.cred.start(); }   // its credential again; the move follows it
      log('turn-direct lost in place ' + short(L.far) + ' ' + L.l + ': the path is on TURN again');
      if (L.pr) L.pr.ok.delete(io.me() + '|' + L.far);   // the verdict is taken back: the pair is looked at again
      sbSays(L); subChanged('a pipe of mine'); io.changed(L.far);
    }
    // ONE MOVE AT A TIME. A link's pc moves onto new settings (a pool change, a renewed credential) by one ICE restart from
    // its offerer; the other end asks for it ('i'). Every cause used to restart at once: with both ends on blocked networks
    // each end is a client with its own credential, so a pool move was two restarts a moment apart, the off-settings check
    // added a third one dial's time later, and the video the vouch turned on negotiated across all of them. An offer made
    // while the last one was still unanswered met its answer: the media lines of the two ends parted, the pc was rebuilt,
    // and the only path between the two networks carried nothing for 30 to 60 s (two offices of four, joined at once).
    // Rule: a cause only marks the link (mvWant). The move starts when no offer of this pc is still crossing (io.settled)
    // and the last move is MOVE_MS old or has landed; causes that arrive meanwhile are one more move, not one each.
    // The page applies its own settings at once (io.settings), so one move usually carries both ends' new servers.
    function move(L, why) {
      if (L.state === 'closed' || L.web) return;   // the web path's connection never moves (TURN.18)
      if (io.settings) io.settings(L.far);
      L.mvWant = true; L.mvWhy = why;
      pump(L);
    }
    function pump(L) {
      if (!L.mvWant || L.state === 'closed' || L.web) return;
      if (L.client && !(configOf(L).iceServers || []).length) return;   // nothing to move onto: a client end's move waits for the link's credential (an end that is no client holds none: it moves at once)
      const now = io.now(), settled = io.settled ? !!io.settled(L.far) : true;
      if (L.mvAt && now - L.mvAt < MOVE_MS && !(settled && now - L.mvAt >= RESEND_MS)) return;   // the last move is still on its way
      if (!settled) return;   // an offer of this pc (a move, its media lines') is crossing: the move waits for it, never an ICE restart on top
      L.mvWant = false; L.mvAt = now; L.mvN++;
      log('turn-move ' + short(L.far) + ' ' + L.mvWhy + ' #' + L.mvN);
      io.restart(L.far, L.l);
    }
    // VIDEO WAITS FOR THE MOVE. A client end's pc rides the free pool until the move that follows its paid credential
    // lands. Video turned on at the credential, before the move, rode the free allocation's limit and choked the pair's
    // channel, the move's own offer and answer with it. The far end turns video on when I say 'p' (b 1), and so do I:
    // once my pc rides a paid server, or, where the browser names no server, one move's time after the credential.
    function paidSay(L, why) {
      L.paidSaid = true;
      log('turn-pool paid ' + short(L.far) + ' ' + why);
      tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: 1 });
      io.changed(L.far);
    }
    function configOf(L) {
      if (L.web) return { web: true };   // TURN.18: the pair's connection ends inside this page; nothing of it leaves the network
      const g = (L.paidMe && L.paid && L.paid.servers()) || (L.cred && L.cred.servers()) || [];
      return { iceServers: g, iceTransportPolicy: L.look ? 'all' : 'relay' };   // TURN.7.2: a link that has looked gathers direct candidates beside the relayed ones
    }
    function setThrottle(L, next) {
      const busy = !!(next && next.step < 0);
      const changed = !L.thr || !next || L.thr.step !== next.step || L.thr.fps !== next.fps || L.thr.scale !== next.scale;
      L.thr = next;
      if (busy !== L.busy) {
        L.busy = busy; if (busy) L.pausedAt = io.now();
        log('turn-busy ' + short(L.far) + ' ' + (busy ? 'on' : 'off') + ' cap=' + Math.round((L.cap || 0) / 1000) + 'k');
        tvSend(L.far, { k: 'tv', q: 'b', l: L.l, b: busy ? 1 : 0 });
      }
      if (changed) { log('turn-step ' + short(L.far) + ' ' + (next ? next.step + (next.step >= 0 ? ' 1/' + next.scale + ' ' + next.fps + 'fps ' + Math.round(next.maxBitrate / 1000) + 'k' : '') : 'none') + (L.thrScreen ? ' screen' : '') + ' cap=' + Math.round((L.cap || 0) / 1000) + 'k'); io.changed(L.far); }
    }
    // TURN.9: the warm standby. The answer names two servers at two providers, and the link pc is built on both
    // (turnPcConfig), so the browser holds an allocation at each and keeps a checked candidate pair through the second
    // one beside the selected pair: pre-dialled, idle (its consent checks only), no media. When the link's server dies
    // the selected pair goes silent and the browser's ICE agent moves the media onto the standby pair by itself, with no
    // signaling: none could cross, the pair's own channel rode the dead path, and a description never fits the relay.
    // This only watches it: the time from the cut to the path carrying again, against STANDBY_SWITCH_MS. A path that
    // stays down is the link's ordinary loss (step: 'lost' after the dial budget, and the head asks again).
    function onPath(pid, st) {
      const L = links.get(pid); if (!L || L.state !== 'up') return;
      const now = io.now();
      if (st !== 'connected' || L.standbyAt) L.pathAt = now;   // a path event: its own losses are not a cap (TURN.13 voices)
      if (st === 'disconnected' || st === 'failed') {   // (checking is an ICE restart of ours: the paid move, a renewal)
        if (!L.standbyAt) { L.standbyAt = now; L.standbyN++; log('turn-standby path down ' + short(L.far) + ' (' + st + ')'); }
      } else if (st === 'connected' && L.standbyAt) {
        L.lastSwitchMs = now - L.standbyAt; L.standbyAt = 0;
        log('turn-standby carried ' + short(L.far) + ' after ' + L.lastSwitchMs + ' ms' + (L.lastSwitchMs > STANDBY_SWITCH_MS ? ' (PAST the bound ' + STANDBY_SWITCH_MS + ')' : ''));
      }
    }
    // The relay's answer to my tvouch ask: {t:'tvouch', to, l, v, e} or {error}.
    function onVouch(m) {
      if (!m) return;
      let L = null;
      for (const x of links.values()) if (x.farDev === m.to && x.l === m.l) { L = x; break; }
      if (!L) return;
      if (!m.v) { log('turn-vouch refused ' + short(L.far) + ' ' + m.error); return; }
      const p = vouchParts(m.v); if (!p) return;
      if (p.r !== mySubFor(L)) { log('turn-vouch ' + short(L.far) + ' names subroom ' + p.r + ', not this pipe\'s end'); return; }
      L.mine = { v: m.v, e: p.e, n: p.n, m: p.m, at: io.now() };
      log('turn-vouch ' + short(L.far) + ' ' + L.l);
      tvSend(L.far, { k: 'tv', q: 'v', l: L.l, e: p.e.toString(36), n: p.n, m: p.m });
      if (L.peer) haveBoth(L);
    }

    // The video plan (TURN.11/12) for my own links, from the room's facts and the subscribers present.
    function planVideo(now) {
      const subs = io.subs() || [];
      let pool = 0;
      for (const s of subs) pool += linksOf(s);
      const ups = [];
      for (const f of io.facts() || []) if (f && f.up && !f.gone && !f.dr) ups.push({ id: f.id, stage: !!f.g, cell: f.c, serial: f.s });
      const rank = vouchRank(ups, pool), want = new Set(rank), payers = vouchPayers(rank, subs);
      for (const L of links.values()) {
        if (L.state !== 'up' || L.sb || L.direct) continue;   // a standby carries keep-alives only; a direct pipe needs no vouch
        const yes = want.has(L.id);
        { const h = T.vouchHold(L.vouched, L.lostAt, yes, now, GRACE_MS); L.vouched = h.video; L.lostAt = h.lostAt; }   // TURN.11/12
        if (yes) L.payer = payers.get(L.id).key;
        // A vouched client end moves to the paid pool; an end back on free leaves it.
        const cl = L.client || L.web;   // on the web path each end holds its own credential (TURN.18)
        if (L.vouched && cl && !L.paid) { L.paid = credFor(L, 'paid'); L.paid.start(); }
        if (!L.vouched && L.paid) { try { L.paid.stop(); } catch (e) {} L.paid = null; if (L.paidMe) { L.paidMe = false; L.paidSaid = false; if (!L.web) move(L, 'unvouched'); tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: 0 }); } }
        if (L.client && !L.web && L.paidMe && !L.paidSaid && now - L.paidAt >= MOVE_MS) paidSay(L, 'unseen');
        if (L.vouched && !cl && !L.paidMe) { L.paidMe = true; tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: 1 }); }
        if (!L.vouched && !cl && L.paidMe) { L.paidMe = false; tvSend(L.far, { k: 'tv', q: 'p', l: L.l, b: 0 }); }
        // the web path's connection never moves (its 'p' goes out at the credential, onCred), so its video waits for no move
        const v = L.vouched && L.paidMe && L.paidFar && (!L.client || L.web || L.paidSaid);
        if (v !== L.video) { L.video = v; L.ts = L.ts ? { step: 0, busy: false, voice: L.ts.voice, vOkSince: L.ts.vOkSince, vProbation: L.ts.vProbation, vProbeN: L.ts.vProbeN, vClean: L.ts.vClean, vHist: L.ts.vHist } : null; log('turn-video ' + short(L.far) + ' ' + (v ? 'on' : 'off')); if (!v) { setThrottle(L, null); if (L.in != null) { L.ownHeard = L.hearOwn = L.hearEcho = false; L.hearN = 0; } } io.changed(L.far); }   // (a seat link thin again: the hand-over starts over)
      }
    }
    function factOf(L) {
      const s = io.seat();
      const o = { id: L.id, l: L.l, a: L.opener ? io.me() : L.far, b: L.opener ? L.far : io.me(), up: L.state === 'up' ? 1 : 0, v: L.video ? 1 : 0,
        s: L.serial || 0, c: s ? s.cell : 0, g: 0, [L.opener ? 'va' : 'vb']: L.side.slice(0, SIDE_MAX) };
      if (L.direct) o.dr = 1;   // SUB.5: a direct pipe: video flows, no vouch slot
      return o;
    }

    // ---- THE SEATED HEAD'S ASK (SUB.2 (ii), TURN.4/TURN.5) --------------------------------------------------------------
    // The head of a seated room at door 0 that holds a foreign greeter nothing reaches (neither directly nor through a
    // friend) for TURN_WAIT, of an OLDER room (the door's founding times; on a tie the lower ring), asks for a subroom:
    // the oldest room keeps door 0. TURN.4.3: the wait is kept per greeter; TURN.18: a greeter the door's list tags with a
    // network mine cannot meet is a verdict at once.
    const head = { since: -1, seen: new Map(), want: false, held: new Map() };   // held (TURN.5.2): pid -> when my view last held it, as a Section-1 seat of door 0
    function turnWaited(now, F) {   // the decision is js/mesh/turn.js headWaited; this hands it what my page holds
      const friends = io.friends ? !!io.friends() : true;
      const judged = io.judged ? !!io.judged() : false;
      const net0 = (g) => !!io.doorNet && io.doorNet(g) === 0;
      return T.headWaited(head, F, { now, wait: WAIT_MS, ask: ASK_MS, merge: MERGE_MS, own: !!io.blocked(), friends,
        all18: F.length > 0 && !!io.doorNet && !!io.probed && !!io.probed() && !friends && judged && F.every(net0),
        judged: !!io.askedAt && (io.judged ? judged : true),
        askedAt: (g) => { const a = io.askedAt(g); return a > 0 ? a : undefined; }, doorNet0: net0,
        epOf: (g) => { const e = io.epoch ? io.epoch(g) : -1; return Number.isInteger(e) ? e : -1; } });
    }
    function headWants(now) {
      const s = io.seat();
      if (s && s.greeter && !(io.sub && io.sub() !== 0)) {   // TURN.5.2: whom my view holds (any Section-1 seat of door 0 may be the head next)
        for (const x of s.view) head.held.set(x, now);
        if (head.held.size > 64) for (const [x, t] of Array.from(head.held)) if (now - t > HELD_MS) head.held.delete(x);
      }
      if (!s || !s.head || !io.greeters || (io.sub && io.sub() !== 0)) { head.since = -1; head.seen.clear(); return false; }
      const view = new Set(s.view), F = [], mine0 = io.myEpoch ? io.myEpoch() : -1;
      for (const g of io.greeters() || []) {
        if (!g || g === io.me() || view.has(g)) continue;
        const r = io.reach(g);
        if (r === 'direct' || r === 'friend') { head.since = -1; head.seen.clear(); return false; }   // something foreign is reachable: merge first
        { const h = head.held.get(g), e = io.epoch ? io.epoch(g) : -1; if (h !== undefined && now - h <= HELD_MS && !(e >= 0 && mine0 >= 0 && e !== mine0)) continue; }   // TURN.5.2: a seat my own view held inside a listing's longest life (its entry outlives its last word by RELAY_TTL, my knock's list is trusted RELAY_TTL more), under my room's epoch, is my room's (frozen, crashed, between cells): no other room (a stopped page answers no probe)
        F.push(g);
      }
      if (!F.length) { head.since = -1; head.seen.clear(); return false; }
      if (head.since < 0) head.since = now;
      if (!turnWaited(now, F)) return false;
      const mine = io.myEpoch ? io.myEpoch() : -1, me = io.nid ? io.nid(io.me()) : -1;
      const older = (g) => { const e = io.epoch ? io.epoch(g) : -1; if ((e >= 0) !== (mine >= 0)) return e >= 0; if (e >= 0 && mine >= 0 && e !== mine) return e < mine; return (io.nid ? io.nid(g) : -1) < me; };
      return F.some(older);
    }

    // ---- THE DOOR RE-GRANT (the relay restarted and forgot my door r > 0: my seat heard tag 3) -------------------------
    // One ask for a fresh grant for my own door; the page hands it to the seat (meshNode.subGo(r, sg)), which re-mints the
    // door. A re-grant still out (another seat of my room asked): ask again after TURN_DIAL; refused: after TURN_RETRY.
    const rg = { want: false, st: 'idle', retryAt: 0, out: null, gen: 0, net: false, gone: 0, w: T.waitNew() };   // w: TURN.10's wait of the refusal I hold (TURN.10.2: the fresh grant keeps the one ladder)
    function regrantStep(now) {
      if (!rg.want || rg.st !== 'idle' || now < rg.retryAt || !io.askSub) return;
      rg.st = 'busy'; const g = ++rg.gen, ng = netGen; let noList = false;
      Promise.resolve(io.tdoors ? io.tdoors() : null).then((x) => {
        const d = x && typeof x === 'object' ? x.v : x;
        if (!d) { noList = true; return null; }
        if (g === rg.gen) { rg.askAt = io.now(); rg.askNg = ng; }
        return io.askSub({ room: String(io.sid()), doors: d, regrant: 1 });
      }).then((a) => {
        if (g !== rg.gen) return;
        rg.st = 'idle'; rg.net = !a && ng === netGen;   // no door list, or no answer: the wait that follows is for my own connection (relayBack ends it; a socket that came back while this ask was out already has)
        if (a) netBack();   // the relay gave its door list and the service answered: my connection is back (TURN.10.1)
        if (a && Number.isInteger(a.r) && a.r > 0 && typeof a.sg === 'string') { rg.want = false; rg.out = { r: a.r, sg: a.sg }; log('turn-sub door ' + a.r + ' re-granted'); doorBack(); credChanged(a.r, 're-granted', true); }
        else if (a && a.live) { rg.want = false; log('turn-sub door has greeters again'); doorBack(); }
        // SUB.10.8: the service holds no subroom of my door's number (its record lapsed: no pipe credential was renewed in
        // time) and the relay holds no door for it: nothing can mint that door again, and no re-pipe is granted to a page
        // that is no greeter of it. The subroom is gone; its seats are joiners of door 0 (the seat reads gone()).
        else if (a && a.unavailable === 'no-room' && io.sub && io.sub() > 0) { rg.want = false; rg.gone = io.sub(); sub.repipe = false; log('turn-sub door ' + rg.gone + ' is gone: the service holds no such subroom'); }
        else if (a && a.pending === 'opening') rg.retryAt = io.now() + RESEND_MS;
        else if (!a && (ng !== netGen || noList)) rg.retryAt = ng !== netGen ? 0 : io.now() + RESEND_MS;   // my own relay gave no door list (the service was never asked): read it again soon
        else {   // TURN.10.2: refused (or no answer), the fresh grant waits TURN_RETRY, doubling to TURN_RETRY_MAX_X while the answer is of one kind; a final one (no-room) waits the longest at once (it was TURN_RETRY for good: 120 asks an hour)
          const why = a && a.unavailable ? String(a.unavailable).slice(0, 40) : 'no-answer';
          T.waitRefused(rg.w, 0, why, io.now());
          rg.retryAt = io.now() + (why === 'no-room' ? FINAL_MS : T.waitSpan(rg.w, 0, RETRY_MS));
        }
        if (!rg.want) rg.w = T.waitNew();
      }, () => { if (g === rg.gen) { rg.st = 'idle'; const back = ng !== netGen; rg.net = !back; if (!back) T.waitRefused(rg.w, 0, 'no-answer', io.now()); rg.retryAt = back ? 0 : io.now() + T.waitSpan(rg.w, 0, RETRY_MS); } });
    }

    // ---- SUB.13.13 A SEAT LINK THAT ENDS SAYS SO: ITS NUMBER IS FREE (docs/turn-0926.md) -------------------------------------
    /* A walked-in number lives only in its seat link; door r is empty by design, so nothing but its credential's expiry (15-30 min) ends its
       record at the service, and it counts in the meeting's budget till then. The HOLDER of the seat link (the end that stays in the room)
       tells the service ONCE when the link ended for good: a DEBT the page keeps (number -> the TURN seat's page), not an event.
       Due at once when the link closed as a plain seat (samedoor, SUB.13.5) or was freed by a friend's carry (free, SUB.13.14); any other end of a seat link (SEAT_LOST) when its TURN seat is no
       longer in my seat's view and no link to that page exists (it left): never while it is in my view (its TURN seat re-pipes under
       the number, SUB.13.7), and dropped when a link under that number is up again. Refused: said again on the sub asks' backoff, at
       most WALK_SAY times (the service's own expiry is the fallback). The TURN seat's own end never asks. */
    const shutDebt = new Map();   /* number r -> { far: the TURN seat's page, now: due at once, n: asks made, retryAt, st, w: the wait of the refusal held, gen } */
    function shutOwe(L, why) {
      const r = pipeNo(L.l);
      shutDebt.set(r, { far: L.far, now: why === 'samedoor' || why === 'free', n: 0, retryAt: 0, st: 'idle', w: T.waitNew(), gen: 0 });
      log('turn-sub shut ' + r + ' owed (' + why + ')');
    }
    // SUB.2.6 A GRANT NOT TAKEN IS GIVEN BACK: a new number my page will not found (its asker got in, or the ask ended before the answer
    // came) owes the service the shut word at once (SUB.13.13's debt and ask), so its opening hold and budget place end now, not in
    // TURN_PIPE_OPEN_MS. Never for a re-pipe (that number is a live room's).
    const gotIn = () => { try { return !!(io.gotIn && io.gotIn()); } catch (e) { return false; } };
    function giveBack(r, why) {
      if (shutDebt.has(r)) return;
      shutDebt.set(r, { far: null, now: true, n: 0, retryAt: 0, st: 'idle', w: T.waitNew(), gen: 0, back: 1 });
      log('turn-sub grant ' + r + ' not taken (' + why + '): given back');
    }
    function shutStep(now) {
      if (!shutDebt.size || !io.askSub || !io.tdoors) return;
      const s0 = io.seat();
      for (const [r, D] of Array.from(shutDebt)) {
        if (D.st !== 'idle') continue;
        let back = false; for (const L of links.values()) if (L.state !== 'closed' && pipeNo(L.l) === r) { back = true; break; }
        if (back) { shutDebt.delete(r); log('turn-sub shut ' + r + ' dropped: a link under it is up again'); continue; }
        if (!D.now && (!s0 || (s0.view || []).indexOf(D.far) >= 0 || links.has(D.far))) continue;   /* its TURN seat is still here, or a link to it is on: not for good */
        if (now < D.retryAt) continue;
        D.st = 'busy'; const g = ++D.gen;
        const failed = (a) => {
          if (shutDebt.get(r) !== D || g !== D.gen) return;
          D.st = 'idle'; D.n++;
          const why = a && a.unavailable ? String(a.unavailable).slice(0, 40) : 'no-answer';
          if (why === 'no-room' || (a && a.pending) || D.n >= WALK_SAY) { shutDebt.delete(r); log('turn-sub shut ' + r + ' dropped (' + (a && a.pending ? 'the service does not know the word' : why) + ', ' + D.n + ' ask' + (D.n === 1 ? '' : 's') + '): the record ends at its credential\'s expiry'); return; }
          T.waitRefused(D.w, 0, why, io.now()); D.retryAt = io.now() + T.waitSpan(D.w, 0, RETRY_MS);
          log('turn-sub shut ' + r + ' refused ' + why + ': again in ' + Math.round((D.retryAt - io.now()) / 1000) + ' s');
        };
        Promise.resolve(io.tdoors()).then((x) => {
          const d = x && typeof x === 'object' ? x.v : x;
          if (d && g === D.gen) D.askAt = io.now();
          return d ? io.askSub({ room: String(io.sid()), doors: d, shut: r }) : null;
        }).then((a) => {
          if (shutDebt.get(r) !== D || g !== D.gen) return;
          if (a && a.shut) { shutDebt.delete(r); log('turn-sub shut ' + r + ' said: the number is free'); return; }
          if (a && a.live) { shutDebt.delete(r); log('turn-sub shut ' + r + ': its door holds a seat, the number lives on'); return; }
          failed(a);
        }, () => failed(null));
      }
    }

    // ---- THE WARM STANDBY ---------------------------------------------------------------------------------------------
    function livePipe(r) { for (const L of links.values()) if (!L.sb && L.l === 'l' + r && L.state !== 'closed') return L; return null; }
    function standbys() { let n = 0; for (const L of links.values()) if (L.sb) n++; return n; }
    // A live pipe end keeps its standby: the far end names its side's standby seat (and tells that seat), the opener has
    // a seat of its own side open the standby toward it. Asked again after a whole dial budget with no standby up.
    function warmStandby(L, now) {
      if (L.go != null) return;   // SUB.10.4: while my subroom walks its link stands no new standby
      // my side's standby end is gone (up, or named and not answered yet: a seat picked in the tick it left): warm another now
      if (L.sbSeat && L.sbSeat !== io.me() && sideGone(L.sbSeat)) { L.sbUp = false; L.sbAt = 0; L.sbSeat = null; }
      // SUB.8 (the sim's sweep, `rewarm`): a standby that ends on my own seat, the pipe's, because no other seat of my side
      // could end it, stands on another seat the moment one can, whether it is up, dialling or not asked yet. It MOVES: the
      // end I hold closes first (restand). Warmed again beside it, the pipe held two standbys for good, one of them on the
      // pipe's own seat (two offices of 3: the opener's first colleague sat while the opener's own standby was dialling).
      if (L.sbSelf && !L.sbWant && io.standbySeat && io.standbySeat()) restand(L, true);
      // SUB.7.3: the seat I named filled up since (it ends two pipes: at a takeover it would hold a third): the standby moves once a seat with room can end it
      if (L.sbSeat && L.sbSeat !== io.me() && !L.sbWant && io.standbyFull && io.standbyFull(L.sbSeat)) { const c = io.standbySeat ? io.standbySeat() : null; if (c && c.pid !== L.sbSeat && !io.standbyFull(c.pid)) restand(L, true); }
      if (L.sbUp) { L.sbFail = 0; L.sbNext = 0; return; }
      if (L.sbAt && now - L.sbAt < DIAL_BUDGET_MS) return;
      if (L.sbWant && L.sbWant !== io.me() && sideGone(L.sbWant)) { L.sbWant = null; L.sbFar = null; }
      const r = pipeNo(L.l), sl = 's' + r, S = L.sbWant ? (L.sbWant === io.me() ? null : { pid: L.sbWant, dev: '' }) : (io.standbySeat ? io.standbySeat() : null);   // SUB.8.1: the seat a probe found, else TURN.9's
      // TURN.10.2: a warm that stood no standby (its dial budget passed, or its seat said 'x' before it came up) is warmed
      // again toward the same two seats after a doubling wait; another seat on either side is a named change: at once
      const key = (S ? S.pid : 'self') + '|' + (L.opener ? L.farSb || '' : '');
      if (L.sbKey !== key) { L.sbKey = key; L.sbFail = 0; L.sbNext = 0; } else if (L.sbAt) sbFailed(L, now);
      L.sbAt = 0;
      if (now < (L.sbNext || 0)) return;
      if (!(L.opener && !L.farSb && L.nameAskT0)) log('turn-standby warm ' + L.l + (L.opener ? ' opener far-seat=' + (L.farSb || '-') : ' target') + ' my-seat=' + (S ? short(S.pid) + '/' + S.dev : 'self'));   // (a warm that waits for the far seat's name logs once, not every tick)
      L.sbSelf = !S;
      sbLeave(L, S ? S.pid : io.me());   // one standby a pipe: a seat I named before and name no more (it never answered within a dial budget) is told
      if (!L.opener) {
        L.sbAt = now; L.sbSeat = S ? S.pid : io.me(); L.sbDev = S ? null : io.dev();   // sbDev: the device I named to the far end for this warm (asked again: said again)
        // my side's standby seat names its own device (its answer, onSide); with none I keep that end myself
        if (S) tvSend(S.pid, tagged(r, { k: 'tv', q: 's', l: sl })); else { sbExpect.set(sl, io.me()); tvSend(L.far, { k: 'tv', q: 's', l: L.l, d: io.dev() }); }
        return;
      }
      // THE OPENER ASKS FOR THE NAME IT LACKS. The far end names its side's standby seat once a warm; said while no way to me
      // was open (my network changed), the name is lost and no standby is dialled until the far end warms again, a dial
      // budget later. The end that lacks the word knows it: it asks (a bare 's' on the pipe), again every resend interval,
      // until the name arrives, the link ends, or a dial budget has passed (the far end's own next warm names it then).
      // The first ask takes the pair's own way, every later one the door.
      if (!L.farSb) {
        if (!L.nameAskT0) { L.nameAskT0 = now; L.nameAskAt = now; L.nameAskN = 0; }   // (the far end names its seat within a tick or two of its warm: nothing is asked before a resend interval has passed without it)
        if (now - L.nameAskT0 <= DIAL_BUDGET_MS && now - L.nameAskAt >= RESEND_MS) { L.nameAskAt = now; tvSend(L.far, { k: 'tv', q: 's', l: L.l }, L.nameAskN++ > 0); }
        return;
      }
      L.nameAskT0 = 0;
      L.sbAt = now; L.sbSeat = S ? S.pid : io.me();
      if (S) { tvSend(S.pid, tagged(r, { k: 'tv', q: 's', l: sl, d: L.farSb, e: L.farR.toString(36) })); return; }
      if (L.farSb === L.farDev) return;   // both subrooms are one seat: no other pair exists
      openStandby(sl, L.farSb, L.farR, io.me());
    }
    function sbFailed(L, now) {
      L.sbFail = (L.sbFail || 0) + 1;
      L.sbNext = now + (L.sbFail <= 1 ? 0 : Math.min(FINAL_MS, DIAL_BUDGET_MS * Math.pow(2, L.sbFail - 2)));
      if (L.sbFail > 1) log('turn-standby ' + L.l + ' warm failed x' + L.sbFail + ': again in ' + Math.round((L.sbNext - now) / 1000) + ' s');
    }
    function openStandby(sl, farDev, farR, liveEnd) {
      for (const M of links.values()) if (M.sb && M.l === sl && M.state !== 'closed') close(M, 'replaced', true);
      const M = newLink(farDev, sl, true, farDev, farR); M.liveEnd = liveEnd; M.own = io.sub ? io.sub() : 0;
      sendAsk(M); askMine(M);
      return M;
    }
    // A frame from a seat of my own subroom about a standby (no link between us): returns true when it was one.
    function onSide(from, f) {
      if (f.l[0] !== 's' || ['s', 'r', 'x', 't', 'o'].indexOf(f.q) < 0) return false;
      const r = pipeNo(f.l);
      if (f.q === 's' && typeof f.n === 'string' && !(f.d && f.e === undefined)) sbTagHeard(f.l, f.n);   // my live end's naming (not a standby seat's device answer): the grant tag
      if (f.q === 'o' && f.b === 3) { if (f.m === from) netWord(from); return true; }   // SUB.8.1: a seat of my subroom says its own network changed (a seat speaks for itself only)
      if (f.q === 'o') { if (f.b === undefined) probeAsk(from, f.l, f.m); else probeHeard(from, f.l, f.m, f.b); return true; }   // SUB.8.1
      if (f.q === 'x' && !(livePipe(r) && livePipe(r).sbSeat === from)) {   // my live end stands its standby elsewhere: my standby end closes
        const mine = Array.from(links.values()).filter((M) => M.sb && M.l === f.l && M.liveEnd === from); for (const M of mine) close(M, 'replaced');
        if (mine.length) return true;
      }
      if (f.q === 's' && f.d && f.e === undefined) {   // my standby seat's device: name it to the far side
        const P = livePipe(r);
        if (P && !P.opener && P.sbSeat === from) { P.sbDev = f.d; tvSend(P.far, { k: 'tv', q: 's', l: P.l, d: f.d }); }
        return true;
      }
      if (f.q === 's' && f.d) {   // open the standby toward f.d in subroom f.e
        if (standbys() >= SB_PER_SEAT) { tvSend(from, { k: 'tv', q: 'x', l: f.l }); return true; }
        let M = null; for (const x of links.values()) if (x.sb && x.l === f.l && x.farDev === f.d && x.state !== 'closed') M = x;
        if (!M) { openStandby(f.l, f.d, parseInt(f.e, 36), from); log('turn-standby open ' + f.l + ' toward ' + f.d); }
        else bindStandby(f.l, from);
        return true;
      }
      if (f.q === 's') { sbExpect.set(f.l, from); bindStandby(f.l, from); tvSend(from, { k: 'tv', q: 's', l: f.l, d: io.dev() }); return true; }   // I end this pipe's standby on my side: my device, for the far side
      // the rest come only from a seat of my subroom in its role (else: a frame of a standby link not yet keyed by its peer id)
      const P = livePipe(r);
      if ((f.q === 'r' || f.q === 'x') && P && P.sbSeat === from) { const was = P.sbUp; P.sbUp = f.q === 'r'; P.sbDirect = f.q === 'r' && f.b === 1; if (f.q === 'x') { P.sbAt = 0; if (was) { P.sbFail = 0; P.sbNext = 0; } else sbFailed(P, io.now()); } if ((f.q === 'x' && f.b === 2) || (f.q === 'r' && !P.sbDirect && P.sbWant)) refute(P, from, P.sbFar); return true; }   // (a probe's standby off its direct path, or one that found none: refute)
      // my standby seat holds the pipe now. Healed (b 1, SUB.8): my pipe on TURN is its standby from now on; else my part ends.
      // Only a standby that came up can have taken it (takeoverOk): a 't' from my standby seat while its standby is not up is a
      // stale word (a page frozen while it ended the pipe, back without its seat, handing over a link it no longer holds).
      if (f.q === 't' && P && P.sbSeat === from && !P.sbUp) { log('turn-standby ' + f.l + ': a takeover word from ' + short(from) + ' whose standby is not up: stale, my pipe stays'); return true; }
      if (f.q === 't' && P && P.sbSeat === from) { if (f.b !== 1) close(P, 'standby-took-over', true); else if (!P.direct) demote(P, from); return true; }
      if (f.q === 't') { const mine = Array.from(links.values()).filter((M) => M.sb && M.l === f.l && M.liveEnd === from); for (const M of mine) takeover(M, f.b === 1 ? 'healed' : 'my live end lost the pipe'); return mine.length > 0; }
      return false;
    }
    // A live end names me its standby seat while a standby of that pipe I end is already open (the pipe was re-made or changed
    // hands): the standby answers to that live end from now on, and tells it the standby is up on every such naming (an 'r'
    // lost, or the live end's own reset when the far side names its seat, heals at the next naming). Without it a re-made
    // pipe's live ends never heard 'r', handed nothing over when their far end froze, and the standby watched a stale live
    // end (3+3 freeze room: 151 s silence). The credential is not asked again here (that restart loop is why 0ed954cd dropped
    // the first version).
    function bindStandby(sl, liveEnd) {
      for (const M of links.values()) {
        if (!M.sb || M.l !== sl || M.state === 'closed') continue;
        if (M.liveEnd !== liveEnd) { M.liveEnd = liveEnd; log('turn-standby ' + sl + ' now answers to ' + short(liveEnd)); }
        if (M.state === 'up') tvSend(liveEnd, { k: 'tv', q: 'r', l: sl, b: M.direct ? 1 : 0 });
      }
    }
    // ---- SUB.8.1 THE PROBE (docs/turn-0926.md; the sim's subProbeTick) ---------------------------------------------------
    // No page knows that two seats of two subrooms reach each other until one dialled the other and the connection came
    // up. While my pipe still holds a path a direct pair could replace, I (its opener end) have one seat of my side at a
    // time dial one Section-1 seat of the far side on a plain connection; a hit is where the standby is stood (SUB.8 then
    // moves the pipe there, make before break). Rate: one dial per direct verdict until every seat of the bigger side had
    // a turn, then one per TURN_RETRY, doubling up to TURN_RETRY_MAX_X once every pair left has failed (TURN.10's wait).
    const probes = new Map();   // far peer id -> { from, sl, at }: a dial I make for a pipe end of my subroom
    function s1List() { try { return (io.s1Seats ? io.s1Seats() : []) || []; } catch (e) { return []; } }
    function probeSay(to, sl, y, b) { if (to === io.me()) probeHeard(to, sl, y, b); else tvSend(to, { k: 'tv', q: 'o', l: sl, m: y, b }); }
    function probeAsk(from, sl, y) {
      { const M = links.get(y);                                                        // one connection a pair: a path of this link is looked at in place (TURN.7.2), never dialled
        if (M && pipeNo(M.l) === pipeNo(sl) && lookable(M) && !probes.has(y)) { probes.set(y, { from, sl, at: io.now(), look: true }); look(M); return; }
        if (M) { probeSay(from, sl, y, 2); return; } }
      if (io.directSeen && io.directSeen(y)) { probeSay(from, sl, y, 1); return; }     // a plain connection of mine reached it before
      if (probes.has(y)) return;
      probes.set(y, { from, sl, at: io.now() }); if (probes.size > 16) probes.delete(probes.keys().next().value);
      log('turn-probe dial ' + short(y) + ' ' + sl);
      try { if (io.probeDoor) io.probeDoor(pipeNo(sl), [y]); } catch (e) {}
    }
    function probeStep(now) { for (const [y, p] of Array.from(probes)) {
      if (p.look) { const M = links.get(y), there = !!M && M.state === 'up' && pipeNo(M.l) === pipeNo(p.sl), hit = there && !!M.direct; if (hit || !there || now - p.at > ASK_MS) { probes.delete(y); probeSay(p.from, p.sl, y, hit ? 1 : there ? 0 : 2); } continue; }   // TURN.7.2: the look's verdict (the path gone or moved meanwhile: none)
      const hit = !!(io.directSeen && io.directSeen(y)); if (hit || now - p.at > ASK_MS) { probes.delete(y); if (!hit && io.probeEnd) { try { io.probeEnd(y); } catch (e) {} } probeSay(p.from, p.sl, y, hit ? 1 : 0); } } }   // a miss ends the probe's connection (SUB.8.1: a probe asks for a direct path only; nothing of it lingers)
    // My standby is to stand elsewhere: its present seat is told, and the warm-up starts again (warmStandby reads sbWant).
    // keepFar: only my side's end moves (the far side's standby seat stays the one it named).
    function restand(L, keepFar) {
      sbLeave(L, L.sbWant);
      L.sbUp = false; L.sbDirect = false; L.sbAt = 0; L.sbSeat = null; L.sbFar = null; if (L.opener && !keepFar) L.farSb = null;
    }
    // My side's standby end goes to seat `next` (null: not picked yet): the seat that ends it now is told, and an end I hold
    // myself closes (its far end is told by the close), unless it stays where it is.
    function sbLeave(L, next) {
      const sl = 's' + pipeNo(L.l);
      if (L.sbSeat && L.sbSeat !== io.me() && L.sbSeat !== next) tvSend(L.sbSeat, { k: 'tv', q: 'x', l: sl });
      if (next !== io.me()) for (const M of Array.from(links.values())) if (M.sb && M.l === sl && M.liveEnd === io.me()) close(M, 'replaced');
    }
    function probeHeard(from, sl, y, b) {
      if (walkHeard(from, sl, y, b)) return;   // SUB.10: a dial my walk round asked for
      const L = livePipe(pipeNo(sl)), P = L && L.pr; if (!L || !L.opener || !P || P.q !== from || P.y !== y) return;
      P.q = null;
      if (b === 2) { P.held.set(from + '|' + y, io.now()); P.n--; P.nextAt = io.now(); return; }   // a pair that holds a path of this link not open to a look (not up yet, direct, the web path) was no dial: the turn is not spent, and the pair is passed over for one TURN_RETRY (skipped while it is so)
      if (b !== 1) { P.fails++; return; }
      P.ok.add(from + '|' + y); P.fails = 0; P.x = 1; P.n = 0; P.nextAt = io.now();   // a hit is a change (a firewall opened): the pairs left are tried now, a fresh round
      log('turn-probe hit ' + short(from) + ' reaches ' + short(y));
      if (from === io.me() && y === L.far) return;      // TURN.7.2: my own pipe looked in place: it is direct already
      sweep(L);
    }
    // THE SWEEP (js/mesh/turn.js standbyPair, standbyStands; the Laws' turnTick sweep), on its events: a pair became known to
    // reach, or a pair's verdict was taken back. Which pair should stand by: a pair known to reach that shares the fewest seats
    // with the pipe; beside a direct pipe a pair on other seats before one that shares a seat. The standby that stands there
    // already stays. true: a pair known to reach is the place (stood there now, or standing there already).
    function sweep(L) {
      const P = L.pr; if (!P) return false;
      const me = io.me(), B = { a: me, b: L.far, direct: !!L.direct }, farOwn = !!L.farSb && L.farSb === L.farDev;   // farOwn: the far end said it keeps its side's standby end itself (its room has no other seat for it); not said yet: another seat
      const mine = () => { const c = io.standbySeat ? io.standbySeat() : null; return c ? c.pid : me; };
      const want = T.standbyPair(B, s1List(), L.farS1 || [], { known: (q, z) => P.ok.has(q + '|' + z), endA: mine, endB: () => (farOwn ? L.far : '') });
      if (!want || !want.dir) return false;             // no pair known to reach is the better place: the standby stays TURN.9's
      if (L.sbUp && T.standbyStands({ a: L.sbSeat || me, b: L.sbFar || (farOwn ? L.far : ''), direct: !!L.sbDirect }, B, want)) return true;   // it stands where it should
      L.sbWant = want.a; tvSend(L.far, { k: 'tv', q: 'o', l: L.l, m: want.b, b: 1 }); restand(L); L.sbFar = want.b;
      return true;
    }
    // SUB.8.1 THE VERDICT TAKEN BACK (the sim's turnTick: "a direct standby that finds no path within the direct verdict was no
    // direct pair after all: the verdict is taken back and the sweep stands the next one"). A standby the probe stood on pair
    // q - y that found no path there (its direct dial ended dialfail at either end), or came up off its direct path, leaves
    // that pair: the sweep stands it on the next pair known to reach, else on TURN.9's seats at both sides (the far end is told,
    // 'o' b 4). Before, the page kept the probe's pick (sbWant) and warmed it again on TURN on the same pair: when that pick was
    // the pipe's own seat, one crash took the pipe and its standby together: the far office went deaf for many seconds.
    function refute(L, q, y) {
      if (!L.opener) return;   // the opener end runs the rounds and stands the standby; the far end follows its words
      if (L.pr && q && y) L.pr.ok.delete(q + '|' + y);
      if (!L.sbWant) return;   // a standby the probe did not place stands where TURN.9 put it already
      log('turn-probe refuted ' + short(q) + ' -> ' + short(y || '') + ' ' + L.l);
      L.sbWant = null; L.sbFar = null;
      if (sweep(L)) return;
      tvSend(L.far, { k: 'tv', q: 'o', l: L.l, b: 4 }); restand(L);
    }
    // SUB.8.1 A SEAT WHOSE OWN NETWORK CHANGED IS TRIED FIRST, NOW (the Laws: "it says so to its pipe end"). A page knows when its
    // own network changes (its `online` event) and nothing else does: the seat says so to the Section-1 seats of its subroom;
    // each of them that ends a pipe takes the word for that pipe's rounds, the opener end at once, the far end by passing it on.
    function netFirst(L, z) {
      log('turn-probe ' + short(z) + ' changed network: tried first, now');
      const P = L.pr; if (!P) { L.prFirst = z; return; }
      P.x = 1; P.fails = 0; P.n = 0; P.first = z; P.turn.clear(); if (P.nextAt > io.now()) P.nextAt = io.now();
    }
    function netWord(z) { for (const L of links.values()) { if (L.sb || L.state !== 'up') continue; if (L.opener) netFirst(L, z); else tvSend(L.far, { k: 'tv', q: 'o', l: L.l, m: z, b: 3 }); } }
    function netChanged() {
      const me = io.me(), A = s1List(); if (!me || A.indexOf(me) < 0) return;   // only a Section-1 seat is a seat of the rounds
      netWord(me);
      const sl = 's' + (io.sub ? io.sub() : 0);
      for (const x of A) if (x !== me) tvSend(x, { k: 'tv', q: 'o', l: sl, m: me, b: 3 });
    }
    function probeRound(L, now, A0, Z0) {   // A0/Z0: the seats to pair (a seat link: its own two ends only)
      if ((L.direct && L.sbUp && L.sbDirect) || L.go != null) { L.pr = null; return; }   // two direct paths: nothing left to find (SUB.10: nor while the subroom walks)
      const A = A0 || s1List(), Z = Z0 || L.farS1 || []; if (!A.length || !Z.length) return;
      const sees = A.join() + '|' + Z.join();
      let P = L.pr; if (!P || P.sees !== sees) { const old = P; P = L.pr = T.probeNew(); P.sees = sees; P.nextAt = now; P.seat = old ? old.seat : 0; P.ok = old ? old.ok : new Set(); P.held = new Map(); P.first = old ? old.first : (L.prFirst || null); L.prFirst = null; }
      if (P.q) { if (now - P.sentAt < ASK_MS + 2 * RESEND_MS) return; P.q = null; P.fails++; }   // no word back: a miss
      // The next try is js/mesh/turn.js probeNext: each seat of my side in turn, each walking the far seats; a pair that holds
      // a path of this link on TURN (my pipe's own, my standby's) is tried in place (TURN.7.2: a look), and in the first turns
      // after a change the pairs that hold no path go first. One try per direct verdict until every seat of the bigger side
      // had a turn, then one per TURN_RETRY, doubling once every pair left has failed (TURN.10's wait).
      const mine = (q, y) => q === io.me() && y === L.far;
      const nx = T.probeNext(P, A, Z, { now, ask: ASK_MS, retry: RETRY_MS,
        known: (q, y) => { const key = q + '|' + y; return P.ok.has(key) || (P.held.has(key) && now - P.held.get(key) < RETRY_MS); },
        holds: (q, y) => mine(q, y) || (!!L.sbSeat && q === L.sbSeat && !!L.farSb && y === L.farSb),
        looks: (q, y) => (mine(q, y) ? lookable(L) : (L.sbUp && !L.sbDirect)) });
      if (!nx) return;
      const pq = nx.q, py = nx.y;
      const sl = 's' + pipeNo(L.l);
      log('turn-probe ask ' + short(pq) + ' -> ' + short(py) + ' n=' + P.n + ' x=' + P.x);
      if (pq === io.me()) probeAsk(io.me(), sl, py); else tvSend(pq, { k: 'tv', q: 'o', l: sl, m: py });
    }
    // ---- TURN.5.3 A CUT IS NOT A CRASH (docs/turn-0926.md 3; the sim's fabricCutProbe) ------------------------------------------
    // My seat asks: does seat x answer at the door, and is there a path to it? I send x a question by the door (the relay; an
    // open channel of ours is a path already) and dial it on a plain connection (no TURN), one dial's verdict long
    // (FHOP_RELAY_ASK). 1: a path came up (the plain pc, or a friend of mine carries x: env.js); 2: x's page answered and no
    // path came up: x is across a cut; 0: no answer yet, or none (a crashed, frozen or departed page: no cut, the room heals
    // it). A verdict is kept one dial long for the seat's next asks; the next question goes out after that.
    // BY THE DOOR, both ways: a firewall that closes drops packets and tells nobody, so the channel I hold to x still reads
    // open for as long as its connection takes to die (tens of seconds), and a question or an answer written to it is
    // lost: every verdict was 0 ("no answer: no cut") until that connection closed and the next question went by the relay
    // (offices room 2026-11-19: a deep seat asked 5 rounds, 70 s, into dead channels; the 6th was answered in 130 ms).
    const cuts = new Map();   // peer id -> { at, ans, v }
    const cutUnsent = new Set();
    const sendDoor = (to, f) => (io.sendTvDoor ? io.sendTvDoor(to, f) : io.sendTv(to, f));
    function cutHeard(from, f) {
      if (f.b === undefined) { sendDoor(from, { k: 'tv', q: 'c', l: 's0', b: 1 }); return; }   // asked: my page runs, I answer by the same way
      const c = cuts.get(from); if (c && !c.ans) { c.ans = true; log('cut-probe answer ' + short(from)); }
    }
    function cutProbe(pid, now) {
      if (!pid || pid === io.me()) return 0;
      if (io.pcUp && io.pcUp(pid)) return 1;
      // A friend's carry is a path only off TURN at both hops (the sim: grpReach0 to the friend and from it to x). A mate that
      // re-entered and holds the new subroom's TURN pipe to x is no path of the room I still sit in: read as one, a deep seat
      // answered "2" by every greeter stayed in its dead cell round after round, deaf (offices room 2026-11-19: 5 rounds, 60 s).
      if (io.plainFriend && io.plainFriend(pid)) return 1;
      // SUB.13.7 (and SUB.13.14.5): a seat link's dial is a path on its way, read the same at both its ends, so no cut is read
      // and no door probe dials over it. My end: the link I ask for again now, or dial between us, while none of its dials failed
      // (until its first answer the link is keyed by the holder's device tag, so the scan also matches the person it was asked of).
      // The holder's end: the link its asker opened toward my own door, until it is up or closed (its own dial budget ends it).
      if (sub.repipe && sub.seatIn && sub.seatIn.far === pid && !sub.seatIn.fails) return 1;
      for (const L of links.values()) if (!L.sb && L.in === io.me() && L.state !== 'up' && L.state !== 'closed' && !L.againFails && (L.far === pid || L.againPid === pid)) return 1;
      { const L = links.get(pid); if (L && !L.opener && !L.sb && L.farR === (io.sub ? io.sub() : 0) && L.state !== 'up' && L.state !== 'closed') return 1; }
      let c = cuts.get(pid);
      if (c && c.v >= 0 && now - c.vAt > ASK_MS) { cuts.delete(pid); c = null; }   // a verdict lives one dial: then ask again
      if (!c) {
        c = { at: now, ans: false, v: -1, vAt: 0 }; cuts.set(pid, c); if (cuts.size > 64) cuts.delete(cuts.keys().next().value);
        // a question that never left (my door socket is not there yet) is no dial: asked again the next time the law reads it
        { const r = sendDoor(pid, { k: 'tv', q: 'c', l: 's0' }); if (r && typeof r.then === 'function') r.then((ok) => { if (ok === false && cuts.get(pid) === c && !c.ans) { cuts.delete(pid); if (!cutUnsent.has(pid)) { cutUnsent.add(pid); log('cut-probe unsent ' + short(pid)); } } else cutUnsent.delete(pid); }, () => {}); }
        try { if (io.probeDoor) io.probeDoor(0, [pid]); } catch (e) {}
        if (!cutUnsent.has(pid)) log('cut-probe ask ' + short(pid));   // (an unsent question is said once: its retry is silent)
        return 0;
      }
      if (c.v >= 0) return c.v;
      if (now - c.at < ASK_MS) return 0;
      c.v = (io.pcUp && io.pcUp(pid)) ? 1 : (c.ans ? 2 : 0); c.vAt = now;
      if (c.v !== 1 && io.probeEnd) { try { io.probeEnd(pid); } catch (e) {} }   // a miss ends the probe's connection (SUB.8.1)
      log('cut-probe verdict ' + short(pid) + ' ' + c.v); return c.v;
    }
    // ---- SUB.10 THE MERGE (docs/turn-0926.md 3a; the sim's subProbeTick step 3, fabricSubGo, fabricSubWalk) -----------------
    // With every path the link can hold direct (the pipe and its standby both off TURN; a link that can stand no standby, a 1-on-1, the
    // pipe alone) the seats keep looking. My subroom (the younger door, the
    // pipe's own number) is not needed once every one of its Section-1 seats is known to reach a Section-1 seat of the far door
    // directly: an end of the pipe or of its standby, or a dial my round asked for (SUB.8.1's dial, one at a time). Only a
    // subroom no other pipe ends in walks (a leaf: my room fold lists no door my pipe does not bring). Then my end says GO
    // (go(): the far door) in my section (Dig.go), the seats walk through the far door as ordinary joiners, the path ends
    // last. Two direct paths START the word; once said it stands on the pipe alone (SUB.10.3, the sim's SUBGO: said while
    // the pipe is up on its direct path), because the walk itself takes the standby away: its seat of my door walks before
    // my end does (path ends last) and ends its standby with its walk. A link whose subroom walks stands no new standby
    // and looks for nothing. A page that walked does not say GO again inside the longest wait (SUB.10.2, TURN.10).
    const WALK_AGAIN_MS = K.TURN_RETRY * K.TURN_RETRY_MAX_X * tick, WALKED_MS = K.RELAY_TTL * tick;
    let walkedAt = -Infinity;
    // THE WALK'S WORD IS SAID AGAIN ('x' b 3): the far end must hear that my link ended before it can answer my knock as a joiner's
    // (until then my frames to it are a bridge's). The first word rides the kept channel, but it can be lost in the moment my relay
    // socket moves door; it goes out WALK_SAY more times, RESEND_MS apart (a word to a link the far end already closed is ignored).
    const WALK_SAY = 3; let walkWord = null;
    const inViewSince = new Map();   // pid -> when it (last) came into my seat's view of my door (samedoor, below)
    function walkSay(now) {
      if (!walkWord) return;
      if (walkWord.n >= WALK_SAY) { walkWord = null; return; }
      if (now - walkWord.at < RESEND_MS * (walkWord.n + 1)) return;
      walkWord.n++; for (const [far, l] of walkWord.to) { try { tvSend(far, { k: 'tv', q: 'x', l, b: 3 }); } catch (e) {} }
    }
    function walkOff(L, why) { if (L.go != null) log('sub-walk off ' + L.l + ' ' + why); L.go = null; L.wk = null; }
    function walkWait(L, why) { if (L.wkWhy !== why) { L.wkWhy = why; log('sub-walk wait ' + L.l + ' ' + why); } }   // the reason my end does not say GO yet, once a change
    // SUB.10.1 (the sim's subNoStandby): no standby can stand for this pipe: my side's standby end would be my own seat (no other seat of my
    // subroom can end one: io.standbySeat() names none, no probe named one) and the far side names one Section-1 seat, its end. A 1-on-1 torn
    // by a network change is two such subrooms: the pipe is every path the link can hold, so its own direct path starts the looking.
    function noStandby(L) { return !(L.sbWant && L.sbWant !== io.me()) && !(io.standbySeat && io.standbySeat()) && (L.farS1 || []).length === 1; }
    // SUB.13.1 (the sim's sub13May, from what my page holds): the pipe is up for L10_NEW_WAIT, my seat is in my door r's Section 1 and
    // alone there (my seat's view holds nobody else, my side names no other Section-1 seat, my room fold counts one), r is a leaf
    // (io.subLeaf: my fold lists no far door beyond the pipe's), I hold no other link of r, and nobody knocked at my door lately.
    // SUB.13.1.1 A DOOR OF ONE WALKS ONLY AS SUB.13 WALKS IT, on any transport. sub13Shape is every test that is not one of the three
    // L10_NEW_WAIT clocks (pipe up, nobody knocked, walked out): a door of one's seat walks in over its pipe when the clocks have run,
    // and until then it waits where it is (walkRound never takes SUB.10's plain walk for it). Live case 2026-12-12: a viewer's subroom
    // of one whose pipe went direct 3 s after it came up took the plain walk (the pipe closed, its seat knocked as a joiner) and lost
    // picture and sound for 5.6 s; the walk in over the same pipe would have lost neither.
    function sub13Shape(L) {
      if (L.sb || L.state !== 'up' || L.in != null || !(L.upAt > 0)) return false;
      const s = io.seat(); if (!s || !s.greeter || (s.view || []).some((x) => x !== io.me())) return false;
      if (s1List().some((x) => x !== io.me())) return false;
      if (io.subLeaf && io.subLeaf(L.far) !== true) return false;
      if (!io.roomCount || io.roomCount() !== 1) return false;   // my room fold counts me alone (a page that cannot say does not walk)
      for (const X of links.values()) if (X !== L && X.state !== 'closed' && pipeNo(X.l) === pipeNo(L.l)) return false;
      return true;
    }
    function sub13May(L, now) {
      if (!sub13Shape(L) || now - L.upAt < NEW_WAIT_MS) return false;
      if (io.knockedAt && now - io.knockedAt() < NEW_WAIT_MS) return false;
      if (now - walkOutAt < NEW_WAIT_MS) return false;   // SUB.13.6: a seat that walked out for a knocker sits L10_NEW_WAIT first (the sim's seatedAt)
      return true;
    }
    function walkRound(L, now) {
      if (!io.sub || io.sub() !== pipeNo(L.l) || pipeNo(L.l) <= 0) { if (L.go != null || L.wk) walkOff(L, 'not my door'); return; }   // the walking side is the younger door, the pipe's own number
      if (L.go != null) { if (L.ing) { if (!sub13May(L, now)) { L.ing = false; walkOff(L, 'no longer a door of one'); } return; } if (!L.direct) walkOff(L, 'pipe off its direct path'); return; }   // said: the word stands while the pipe is up on its direct path (the standby's seat walks before my end does)
      const none = !L.sbUp && noStandby(L);
      // SUB.13.1 A SUBROOM NEEDS TWO: my door r holds my seat alone (my view names nobody else and my side names no other Section-1
      // seat), it is a leaf (my room's fold lists no other far door), the pipe is up (any transport) and nobody has come to my door
      // for L10_NEW_WAIT: my seat walks through the pipe into its far door and the pipe stays, as my SEAT LINK (walkMay).
      // SUB.13.1.1: on any transport: a pipe that turns direct inside the wait is still a door of one's pipe (its seat walks in
      // over it when the clocks have run), and SUB.10's plain walk (the pipe closes, the seat knocks as a joiner) is never its walk.
      if (!L.sbUp && sub13Shape(L)) {
        if (sub13May(L, now)) {
          if (!L.ing) { L.ing = true; L.go = Number(L.farR); L.wk = null; log('sub-walk go ' + L.l + ' to=' + L.go + ' far=' + short(L.far) + ' (in: a seat link)'); io.changed(L.far); }
        } else walkWait(L, 'a door of one: its seat walks in');
        return;
      }
      if (!(L.direct && (L.sbUp ? L.sbDirect : none))) { if (L.wk) walkOff(L, 'not every path direct'); walkWait(L, 'paths pipe=' + (L.direct ? 'direct' : 'turn') + ' standby=' + (L.sbUp ? (L.sbDirect ? 'direct' : 'turn') : none ? 'none' : 'down')); return; }
      { const lf = io.subLeaf ? io.subLeaf(L.far) : 'no fold'; if (lf !== true) { if (L.wk) walkOff(L, 'no leaf'); walkWait(L, 'no leaf ' + lf); return; } }
      if (now - walkedAt < WALK_AGAIN_MS) { walkWait(L, 'walked lately'); return; }   // SUB.10.2: a walk that failed does not start again inside the longest wait
      const Z = L.farS1 || []; if (!Z.length) { walkWait(L, 'no far seats named'); return; }
      const W = L.wk || (L.wk = { ok: new Set(), q: null, y: null, sentAt: 0, nextAt: now, n: 0, x: 1, fails: 0, seat: 0 });
      const A = s1List().filter((x) => x !== io.me() && x !== L.sbSeat && !W.ok.has(x));
      walkWait(L, 'seats left ' + A.length);
      if (!A.length) { L.go = Number(L.farR); L.wk = null; log('sub-walk go ' + L.l + ' to=' + L.go + ' far=' + short(L.far)); io.changed(L.far); return; }
      if (W.q) { if (now - W.sentAt < ASK_MS + 2 * RESEND_MS) return; W.q = null; W.fails++; }   // no word back: a miss
      if (now < W.nextAt) return;
      if (W.fails >= A.length) { W.x = Math.min(2 * W.x, K.TURN_RETRY_MAX_X); W.fails = 0; }   // every seat left has failed since: the wait doubles (TURN.10)
      const q = A[W.seat % A.length], y = Z[(W.seat + W.n) % Z.length];
      W.q = q; W.y = y; W.sentAt = now; W.seat = (W.seat + 1) % A.length; W.n++;
      W.nextAt = now + (W.n < Math.max(A.length, Z.length) ? ASK_MS : RETRY_MS * W.x);
      log('sub-walk ask ' + short(q) + ' -> ' + short(y));
      tvSend(q, { k: 'tv', q: 'o', l: 's' + pipeNo(L.l), m: y });
    }
    function walkHeard(from, sl, y, b) {
      const L = livePipe(pipeNo(sl)), W = L && L.wk; if (!W || W.q !== from || W.y !== y) return false;
      W.q = null; if (b === 1 || b === 2) { W.ok.add(from); W.fails = 0; log('sub-walk hit ' + short(from) + ' reaches ' + short(y)); } else W.fails++;   // 2: it holds a path of this link to it already
      return true;
    }
    // The door my subroom walks to, as my end of its pipe says it (-1: none).
    function walkGo() { for (const L of links.values()) if (!L.sb && L.state === 'up' && (L.direct || L.ing) && L.go != null && io.sub && io.sub() === pipeNo(L.l)) return L.go; return -1; }
    // May my seat walk now (its room fold counts n seats and says door p)? An end of the pipe stays until it is alone, an end of
    // its standby while a seat that ends no path is still counted (1 more); every other seat goes at once.
    function walkMay(n, p) {
      let pipeEnd = false, sbEnd = false;
      for (const L of links.values()) { if (L.state === 'closed' || !io.sub || io.sub() !== pipeNo(L.l)) continue; if (L.sb) sbEnd = true; else { pipeEnd = true; if (L.go !== p) return false; } }
      if (pipeEnd && n > 1) return false; if (sbEnd && !pipeEnd && n > 2) return false;
      walkedAt = io.now(); log('sub-walk walk to=' + p + ' n=' + n);
      // a seat that leaves the door ends no path of it: my standby end closes with my walk, and so does the pipe when its
      // end walks, last ("the pipe closes with its end's goodbye", SUB.10.4; the sim drops a path whose end is no Section-1
      // seat of its door, subLost). Kept, a standby took the pipe over from the door I walked to once my pc to the pipe's
      // end closed ("my live end left") and the far side closed the pipe under the end still waiting to walk; and a pipe
      // kept by its end lived on inside the merged room, warming standbys there and failing with the next firewall.
      walkWord = { at: io.now(), n: 0, to: [] };
      for (const L of Array.from(links.values())) {
        if (L.state === 'closed' || io.sub() !== pipeNo(L.l)) continue;
        // SUB.13.2 THE WALK IN KEEPS THE LINK: the pipe I walk through is my seat link from here (same pc, same credential l<r>, same
        // servers); its far end is my holder, told on the link itself ('e', said again until it echoes)
        if (L.ing && !L.sb && L.go === p) { L.ing = false; L.go = null; L.wk = null; L.in = io.me(); L.inHeard = false; L.inSaidAt = io.now(); log('sub-walk in ' + L.l + ' to=' + p + ': my seat link, held by ' + short(L.far)); tvSend(L.far, { k: 'tv', q: 'e', l: L.l }); io.changed(L.far); continue; }
        walkWord.to.push([L.far, L.l]); close(L, 'walked');
      }
      return true;
    }
    // ---- SUB.13.6 THE WALK OUT (the sim's fabricSub13Alone + sub13OutTick, from what my page holds) ----------------------
    // I am a TURN seat (my seat link: L.in is me). A knocker my referral named said "you alone" over its own pc to me: I take my
    // number r back (one regrant: the service finds my walked-in number by my device), my holder is told on the link ('e' b 2,
    // echoed b 3) BEFORE my goodbye at door p (else it reads that goodbye as my leaving and closes the link), then my seat leaves
    // p with the ordinary goodbye and founds r with the grant; the link is the pipe again (its opener: me). Once my seat sits at
    // r, the knocker is told on its pc ('e' b 4, l<r>) and enters r (the sim's SUB13J). Refused: the knocker hears HOME tag 14.
    const wo = { x: null, st: 'idle', gen: 0, retryAt: 0, grant: null, saidAt: 0, saidN: 0, out: null, tell: null, refuse: [], join: null };
    let walkOutAt = -Infinity;
    // SUB.13.2: the own-stream words ('e' b 5/6) belong to one seat-link episode: a change of L.in starts them over
    function ownSync(L) { if (L.ownIn !== L.in) { L.ownIn = L.in; L.ownHeard = false; L.hearOwn = false; L.hearEcho = false; L.hearN = 0; L.hearSaidAt = 0; carryReset(L); } }
    // SUB.13.14: the words of a friend's carry ('e' b 7 mine said, b 8 its echo, b 7 heard from the far end) belong to one episode of the link and of the friend
    function carryReset(L) { L.carryMine = false; L.carryEcho = false; L.carryFar = false; L.carryN = 0; L.carrySaidAt = 0; }
    function seatL() { for (const L of links.values()) if (L.in === io.me() && !L.sb && L.state !== 'closed') return L; return null; }
    function sub13Alone(pid) {
      const L = seatL(); if (!L || !pid || pid === L.far || wo.x) return;
      wo.x = pid; wo.st = 'idle'; wo.retryAt = 0; log('sub-out asked by ' + short(pid) + ' (you alone) ' + L.l);
    }
    function walkOutStep(now) {
      if (wo.grant) {   // granted: the holder hears it first ('e' b 2 until it echoes), then my seat takes the grant
        const L = links.get(wo.grant.far);
        if (L && !wo.grant.heard && wo.saidN < WALK_SAY && now - wo.saidAt > RESEND_MS) { wo.saidAt = now; wo.saidN++; tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 2 }); return; }
        if (L && !wo.grant.heard && wo.saidN < WALK_SAY) return;
        wo.out = { r: wo.grant.r, sg: wo.grant.sg }; wo.tell = { x: wo.grant.x, r: wo.grant.r, n: 0, at: 0 }; wo.outFar = wo.grant.far; wo.grant = null; walkOutAt = now;
        if (L) { L.in = null; L.inHeard = false; L.inDoor = undefined; L.farR = io.sub ? io.sub() : 0; L.askAt = now; L.outAt = now; L.mine = null; L.peer = null; L.vAskAt = 0; io.changed(L.far); }   // (askAt: the opener of a room still opening holds its end while its seat is between doors)
        log('sub-out go to=' + wo.out.r + ' for ' + short(wo.tell.x));
        return;
      }
      if (wo.tell && wo.tell.n < WALK_SAY && io.sub && io.sub() === wo.tell.r && io.seat() && now - wo.tell.at > RESEND_MS) { wo.tell.at = now; wo.tell.n++; tvSend(wo.tell.x, { k: 'tv', q: 'e', l: 'l' + wo.tell.r, b: 4 }); }   // my seat sits at r: the knocker enters
      if (!wo.x || wo.st !== 'idle' || now < wo.retryAt || !io.askSub) return;
      const L = seatL(); if (!L) { wo.x = null; return; }
      wo.st = 'busy'; const g = ++wo.gen, x = wo.x, r = pipeNo(L.l);
      Promise.resolve(io.tdoors ? io.tdoors() : null).then((t) => {
        const d = t && typeof t === 'object' ? t.v : t;
        if (!d) return null;
        if (g === wo.gen) wo.askAt = io.now();
        return io.askSub({ room: String(io.sid()), doors: d, regrant: 1 });
      }).then((a) => {
        if (g !== wo.gen) return;
        wo.st = 'idle';
        const M = seatL();
        if (a && a.r === r && typeof a.sg === 'string' && M && M.l === L.l) { wo.x = null; wo.grant = { r, sg: a.sg, x, far: M.far, heard: false }; wo.saidN = 0; wo.saidAt = 0; log('sub-out door ' + r + ' granted again'); walkOutStep(io.now()); return; }
        if (a && (a.pending === 'opening' || a.live)) { wo.retryAt = io.now() + RESEND_MS; return; }
        if (!a) { wo.retryAt = io.now() + RESEND_MS; return; }   // no door list or no answer: my own connection; asked again soon
        log('sub-out refused ' + (a.unavailable ? String(a.unavailable).slice(0, 40) : JSON.stringify(a).slice(0, 60)) + ': the knocker is held');
        wo.x = null; wo.refuse.push(x);   // SUB.13.6: refused, I stay and the knocker is held (HOME tag 14, SUB.2.5)
      }, () => { if (g === wo.gen) { wo.st = 'idle'; wo.retryAt = io.now() + RESEND_MS; } });
    }
    // the knocker's side: the TURN seat I said "you alone" to sits at r now ('e' b 4): my seat enters r (the page's seat checks it is that referral)
    function walkOutHeard(from, r) { if (r > 0) { wo.join = { pid: from, r }; log('sub-out ' + short(from) + ' founded ' + r + ': entering'); } }

    // A live end whose pipe is lost, or (SUB.8, 'healed') whose standby is on a better path: its standby seat takes the
    // pipe over. A lost pipe's part ends here; a pipe on TURN that gave way to a direct standby stays, as the standby.
    function handOver(L, why) {
      const sl = 's' + pipeNo(L.l), healed = why === 'healed', seat = L.sbSeat && L.sbSeat !== io.me() ? L.sbSeat : null;
      if (healed) {   // make before break: my pipe stays the pipe until the direct standby has taken it (its seat's word back demotes me, onSide)
        if (io.now() - (L.healAt || 0) < RESEND_MS) return;
        L.healAt = io.now();
        log('turn-standby hand-over ' + L.l + ' (' + why + ')');
        if (seat) { tvSend(seat, { k: 'tv', q: 't', l: sl, b: 1 }); return; }
        const M = Array.from(links.values()).find((x) => x.sb && x.l === sl && x !== L && x.direct && x.state === 'up');
        if (M) takeover(M, 'healed');   // I hold both: the two change places here (takeover demotes my pipe)
        return;
      }
      log('turn-standby hand-over ' + L.l + ' (' + why + ')');
      if (seat) tvSend(seat, { k: 'tv', q: 't', l: sl });
      if (L.direct && io.directForget) io.directForget(L.far);   // a direct path that died is no direct pair until a plain pc proves it again
      close(L, 'standby-took-over', true);
      if (!seat) for (const M of Array.from(links.values())) if (M.sb && M.l === sl) takeover(M, 'my own pipe died');
    }
    // SUB.8: the pipe gave way to a better path. The path it left is that pipe's standby now: the same connection, s<r>,
    // idle (keep-alives only), answering to the seat of my side that holds the pipe; a credential and vouches under the
    // standby's name (the mirror of takeover). Nothing closes: the meeting holds two paths the whole time.
    function demote(P, liveEnd) {
      if (P.sb || P.state === 'closed') return;
      const r = pipeNo(P.l), sl = 's' + r;
      if (P.farPid) { try { io.publish({ id: P.id, a: P.opener ? io.me() : P.far, b: P.opener ? P.far : io.me(), up: 0, v: 0, gone: 1 }); } catch (e) {} }
      P.sb = true; P.l = sl; P.liveEnd = liveEnd; P.mine = null; P.peer = null; P.vAskAt = 0; P.tookOver = !!P.client;
      P.sbUp = false; P.sbDirect = false; P.sbAt = 0; P.sbSeat = null; P.farSb = null; P.video = false; P.vouched = false; P.lostAt = -1; P.thr = null;
      if (P.paid) { try { P.paid.stop(); } catch (e) {} P.paid = null; } P.paidMe = false; P.paidFar = false; P.paidSaid = false;
      sbExpect.set(sl, liveEnd);
      if (P.cred) { try { P.cred.stop(); } catch (e) {} P.cred = null; }
      if (P.client) { P.cred = credFor(P, 'free'); P.cred.start(); }
      log('turn-standby kept ' + sl + ' with ' + short(P.far) + ': the pipe moved to a direct path');
      askMine(P);
      if (liveEnd !== io.me() && P.state === 'up') tvSend(liveEnd, { k: 'tv', q: 'r', l: sl, b: 0 });
      subChanged('a pipe of mine');
      if (io.demoted) { try { io.demoted(P.far); } catch (e) { log('turn-standby kept ' + sl + ': media hand-back failed ' + String(e).slice(0, 80)); } }
      io.changed(P.far);
    }
    // The standby becomes the pipe: the same connection, now l<r>; fresh vouches and a credential for l<r> (the service
    // moves the pipe's ends to this pair), the far standby end told over the standby itself.
    function takeover(M, why) {
      if (!M.sb || M.state === 'closed') return;
      const sl = M.l, r = pipeNo(sl);
      const healed = why === 'healed', t = healed ? { k: 'tv', q: 't', l: sl, b: 1 } : { k: 'tv', q: 't', l: sl };
      if (healed && !M.direct) return;   // SUB.8: healed names a direct path; a standby on TURN is no better path than the pipe's
      // TURN.8, SUB.7 (js/mesh/turn.js takeoverOk): a spare path takes a lost pipe over only when it is up and its seat holds a
      // Section-1 cell (the far seat's own word says the same of its end); one that is not closes with the pipe, and the end
      // that is left asks for the pipe again (SUB.3 a).
      // (b) THE FAR END'S WORD: it holds this connection as the pipe and says so. Each end reads its own pc, so the word can reach
      // an end that still dials: the record is the pipe here too from now on (it comes up, or its dial budget ends it and the
      // pipe is asked again). Refused, my old pipe record stood toward a seat that holds none.
      const farWord = why === 'the far standby end took over';
      { const s = io.seat(); if (!healed && !T.takeoverOk({ up: M.state === 'up' || farWord }, !!(s && s.greeter), true)) { log('turn-standby ' + sl + ' cannot take the pipe over (not up): it closes with the pipe'); close(M, 'gone'); if ((io.sub ? io.sub() : 0) === r) sub.repipe = true; return; } }
      const old = livePipe(r), was = M.liveEnd && M.liveEnd !== io.me() ? M.liveEnd : null;
      if (old && old !== M) { if (healed && !old.direct) demote(old, io.me()); else close(old, 'standby-took-over', true); }
      try { tvSend(M.far, t); } catch (e) {}
      if (was) { try { tvSend(was, t); } catch (e) {} }   // my side's old live end: its part of the pipe ends (healed: its pipe is my standby now)
      M.sb = false; M.l = 'l' + r; M.liveEnd = null; M.mine = null; M.peer = null; M.vAskAt = 0; M.tookOver = !!M.client; M.sbUp = false; M.sbDirect = false; M.sbAt = 0;
      M.tSay = farWord ? null : t; M.tSaidAt = io.now(); M.tN = 0;   // (b) my word, said again until the far end says it back (mine above was its echo when the word was the far end's)
      sbExpect.delete(sl);
      if (healed) {   // SUB.8: the path the pipe left is my standby: at my old live end (its 'r' says it is up), or here when I held both
        const kept = Array.from(links.values()).find((x) => x !== M && x.sb && x.l === sl && x.liveEnd === io.me() && x.state !== 'closed');
        M.sbSeat = kept ? io.me() : was; M.sbUp = !!kept && kept.state === 'up'; M.sbAt = io.now();
      }
      if (M.cred) { try { M.cred.stop(); } catch (e) {} M.cred = null; }
      if (M.client && !M.direct) { M.cred = credFor(M, 'free'); M.cred.start(); }
      log('turn-standby took over ' + M.l + ' with ' + short(M.far) + ': ' + why + (M.direct ? ' (direct)' : ''));
      askMine(M);
      io.changed(M.far);
    }

    // ---- THE SUBROOM ASK (header) ------------------------------------------------------------------------------------
    // idle → doors (the relay's signed list) → ask → 202 list: probe each listed door (subroom 0 first, then the list's
    // order; a re-pipe probes none) → none reached: a fresh door list → ask with the list's token → 200: the pipe.
    // An answer that arrives after the machine moved on (a newer generation) is dropped.
    const busyOut = { wait: 1 };
    // SUB.2.5: A REFUSAL IS NOT AN ANSWER TO FOUND ON, FOR A NEWCOMER. A page that has held no seat in this meeting and
    // that the service refused (pool down, no answer, the room's budget, the rate, no seat to dial) stays a joiner at
    // the door: its seat founds nothing while held() is true, and the ask goes out again at the first knock after the
    // wait. A joiner's wait is longer by a jitter of up to a quarter of itself (pages refused in one burst do not ask
    // again in one beat).
    // SUB.2: FOR A SEAT THAT SAT IN THIS MEETING THE REFUSAL IS THE ANSWER (back at the door after a requeue or a cut's
    // leave: a room that runs never stops to wait at a door). The founding attempt that follows a refusal founds at
    // door 0 as 0.9.25 (held(true) says so once, whatever the wait); the next ask comes from the founded seat when the
    // wait is over.
    // TURN.10: A REFUSED ASK BACKS OFF: the wait doubles from TURN_RETRY up to RETRY_MAX_X times it, and starts over only
    // when something the refusal named changes: the kind of refusal, the subrooms my answers list (their numbers), or a
    // pipe or standby of mine opening or closing. Never the greeters at my own door (who else is knocking), and nothing
    // read from the service for it (a read is a call).
    const RETRY_MAX_X = K.TURN_RETRY_MAX_X;
    // The wait is js/mesh/turn.js waitRefused / waitSpan (sub.w: the refusal I hold; sub.sees: a count of the changes I saw).
    // A SERVICE ASK THAT HANGS IS NO ANSWER (as a credential ask, FETCH_TIMEOUT_MS): a subroom, re-grant, shut or walk-out
    // ask out longer than that takes its 'no-answer' branch now. Its gen moves on, so an answer that still comes reaches the
    // stale branch (a new number nobody takes is given back, SUB.2.6).
    function askBound(now) {
      const late = (at) => at > 0 && now - at > FETCH_TIMEOUT_MS;
      if (sub.st === 'ask' && late(sub.askAt)) { sub.askAt = 0; sub.gen++; log('turn-sub ask unanswered in ' + FETCH_TIMEOUT_MS + ' ms'); subRefuse(now, 'no-answer'); ownLapse(sub.askNg, 'no-answer'); }
      if (rg.st === 'busy' && late(rg.askAt)) {
        rg.askAt = 0; rg.gen++; rg.st = 'idle'; const back = rg.askNg !== netGen; rg.net = !back;
        if (!back) T.waitRefused(rg.w, 0, 'no-answer', now); rg.retryAt = back ? 0 : now + T.waitSpan(rg.w, 0, RETRY_MS);
      }
      for (const [r, D] of shutDebt) if (D.st === 'busy' && late(D.askAt)) {
        D.askAt = 0; D.gen++; D.st = 'idle'; D.n++;
        if (D.n >= WALK_SAY) { shutDebt.delete(r); log('turn-sub shut ' + r + ' dropped (no-answer, ' + D.n + ' asks)'); continue; }
        T.waitRefused(D.w, 0, 'no-answer', now); D.retryAt = now + T.waitSpan(D.w, 0, RETRY_MS);
      }
      if (wo.st === 'busy' && late(wo.askAt)) { wo.askAt = 0; wo.gen++; wo.st = 'idle'; wo.retryAt = now + RESEND_MS; }
    }
    // told: the service said how long until it can grant again (the room's rate: the wait until a slot frees). The ask goes then, later by a share
    // of that wait fixed per seat (people refused together do not come back in one instant); no told wait: TURN.10's own.
    function subRefuse(now, why, told) {
      T.waitRefused(sub.w, sub.sees, why, now);
      sub.lastWhy = why;
      if (told != null) { sub.ans = true; sub.lookAt = now + RETRY_MS; const at = now + told + waitJit(now, told); subIdle(now, { refused: why, retryAt: at }, at); return; }
      // no door list: my own relay socket gave no answer and the service was never asked. The socket may have lived through
      // the outage (no close, no reopen, no relayBack), so nothing else would say it answers again: the list is read again
      // after a handshake's resend. Every other refusal is the service's (or names it) and waits TURN_RETRY, doubling.
      const w = why === 'no-doors' ? RESEND_MS : T.waitSpan(sub.w, sub.sees, RETRY_MS);
      const at = now + w - (sub.asker === 'joiner' && why !== 'no-doors' ? waitJit(now, RETRY_MS) : 0);   // SUB.2.5 (3) / SUB.2.5.1: a newcomer's wait is shorter by up to a quarter of TURN_RETRY (never longer than TURN.10's)
      sub.ans = true; sub.lookAt = now + RETRY_MS;   // SUB.2.5.1: a held newcomer's first look at the door list is one TURN_RETRY on
      subIdle(now, { refused: why, retryAt: at }, at);
    }
    // SUB.2.5: the share is fixed per seat and refusal (a hash of both, never a random draw: the same page refused at the same
    // moment waits the same time wherever it is replayed)
    function waitJit(now, w) { let k = 0; const me = String(io.me() || ''); for (let i = 0; i < me.length; i++) k = (Math.imul(k, 31) + me.charCodeAt(i)) | 0; return T.waitJitter(k & 0x3fffffff, Math.trunc(now / tick), w); }
    // TWO WAITS (the sim's SUBASK[q].w and SUBRP/TURNSB). retryAt is the ASK's own: the Worker refused it, or the pipe it
    // granted never came up. pipeRetryAt is a seated end's: a path it opened was lost or its standby's dial failed, and it
    // asks for a re-pipe after TURN_RETRY. A JOINER reads only the first: a page that left its cell (TURN.5.3: the firewall
    // that cut it also failed its old links) asks at the door as any joiner, not 30 s after a link of the seat it left died
    // (room new-r9, 2026-11-19: 42 s at the door beside the subroom its mates had founded).
    // TURN.10.1: a refusal that was my own connection's (no door list from the relay, no answer from the service) named
    // nothing but that connection. It is back (my relay socket opened again, or the service answered an ask made with a
    // fresh door list): the wait ends and the ask goes again now.
    function netBack() { if (sub.lastWhy === 'no-doors' || sub.lastWhy === 'no-answer') { sub.lastWhy = ''; ownBack('my connection to the relay'); } }
    // An ask that was out while my relay socket came back says nothing about the connection I have now: it was made on the
    // socket that died. Its "no door list" or "no answer" starts no wait; the ask goes again on the new socket (netGen
    // counts the socket's returns; an ask notes the count it started under).
    let netGen = 0, netBackAt = 0;   // netBackAt: when my relay socket last came back (my own connection was away until then)
    function ownLapse(ng, why) { if (ng !== netGen && (why === 'no-doors' || why === 'no-answer')) netBack(); }
    // ...and a refusal for want of my own door (no-room: the relay had forgotten my door, so I was no greeter of it) ends
    // when the door is mine again (its fresh grant came, or it has greeters again).
    function doorBack() { if (sub.lastWhy === 'no-room') { sub.lastWhy = ''; ownBack('my door'); } }
    // the refusals that say something about THIS page's own standing (its connection, its door), not about the service
    const ownWhy = (w) => w === 'no-doors' || w === 'no-answer' || w === 'no-room';
    // TURN.10: something a refusal named has changed (the subrooms my answers list, a pipe or standby of mine). The wait is back
    // to ONE TURN_RETRY, counted from the refusal I hold (js/mesh/turn.js waitSpan): never an ask at once, the service said no
    // a moment ago and a change I see is no word of its own.
    function subChanged(what) {
      sub.sees++;
      if (sub.w.at < 0) return;
      const due = sub.w.at + T.waitSpan(sub.w, sub.sees, RETRY_MS);
      if (sub.st === 'idle' && sub.retryAt > due) { sub.retryAt = due; log('turn-sub ' + what + ' changed: the wait is one retry from the refusal'); }
    }
    // TURN.10.1, THE PAGE'S OWN CONNECTION (no law models it: the Laws' relay never leaves a page): a refusal that named only
    // my own relay socket or my own door ends when that is back, and the ask goes again now. The service refused nothing.
    function ownBack(what) { sub.sees++; sub.w = T.waitNew(); if (sub.st === 'idle' && sub.retryAt > io.now()) sub.retryAt = io.now(); log('turn-sub ' + what + ' is back: ask again now'); }
    function subIdle(now, out, retryAt) { if (sub.looking) { sub.looking = false; if (!out) out = sub.heldOut; }   /* SUB.2.5.1: a look that found nothing leaves my refusal as it stood */ sub.st = 'idle'; sub.token = null; sub.retryAt = retryAt || 0; sub.out = out; sub.gen++; }
    function subDoors(withToken) {
      const g = ++sub.gen, ng = netGen; sub.st = 'doors'; sub.out = busyOut;
      // an ask with the list in hand has the relay say which ends on record still hold a socket (SUB.3: a pipe with a dead end is
      // cut, and it is no load on the far end the service picks: a joiner too, or a page back from a reload finds every head
      // "full" of its own dead pipes and is refused no-far for good)
      const q = withToken ? (sub.ends || []).slice(0, 16) : null;
      Promise.resolve(io.tdoors ? io.tdoors(q) : null).then((x) => {
        if (g !== sub.gen) return;
        const d = x && typeof x === 'object' ? x.v : x;
        if (d) { sub.devPid = (x && typeof x === 'object' && x.p) || {}; sub.heads = doorHeads(d, sub.devPid, x && typeof x === 'object' ? x.h : null); const sg = doorsSig(d); if (sub.doorsSig && sg !== sub.doorsSig) subChanged('the subrooms'); sub.doorsSig = sg; }
        // JOIN.2 THE PROBE AT THE FIRST STALL: the relay's door list is all it reads. The heads of every other door it names
        // are dialled side by side; a miss asks for nothing (no Worker call, never a new number: TURN stays last).
        // SUB.2.8 (4) THE FREE LIST BEFORE THE WORKER: a newcomer's founding attempt tries those doors too before it asks for a number (the sim's
        // subFree); the same heads are not tried twice. A look while a subroom was opening (sub.openAt) that finds nothing leaves the ask's own pace.
        const free = !withToken && sub.asker === 'joiner' && !(io.sat && io.sat());
        if (sub.asker === 'probe' || (free && d)) {
          sub.wantProbe = false;
          const mine = io.sub ? io.sub() : 0, rs = d ? Array.from(sub.heads.keys()).filter((r) => r > 0 && r !== mine && (sub.heads.get(r) || []).length) : [];
          const sig = rs.map((r) => r + ':' + sub.heads.get(r).join('+')).join(',');
          const none = !rs.length || sig === sub.probedSig;   // no other door, or the same heads as my last probe
          if (none && free && sub.held && sub.retryAt > io.now()) sub.openAt = io.now() + K.SUB_OPEN_WAIT * tick;   // SUB.2.9: still opening: one more look before the ask's own pace
          if (none && (!free || sub.retryAt > io.now())) { subIdle(io.now(), free ? busyOut : null, sub.retryAt); return; }
          if (none) { subAsk(d, null); return; }
          sub.probedSig = sig; sub.list = rs; sub.probe = rs; sub.tried = new Set(); sub.token = null;
          log('turn-sub probe ' + rs.join(',') + ': trying the doors');
          sub.gen++; sub.st = 'probe'; sub.out = busyOut; sub.free = free ? d : null; doorsStep(io.now(), true); return;
        }
        if (!d) { subRefuse(io.now(), 'no-doors'); ownLapse(ng, 'no-doors'); return; }
        // before a new number is asked for: a listed room whose heads this fresh door list names and I have not dialled
        // yet (it opened while I tried the others) is tried first; the service would read its greeters as unreachable
        if (withToken && untried().length) { log('turn-sub a listed room opened: trying its heads'); sub.st = 'probe'; doorsStep(io.now(), true); return; }
        subAsk(d, withToken ? sub.token : null);
      }, () => { if (g !== sub.gen) return; if (sub.asker === 'probe') { sub.wantProbe = false; subIdle(io.now(), null, sub.retryAt); } else { subRefuse(io.now(), 'no-doors'); ownLapse(ng, 'no-doors'); } });
    }
    function subProbeDoors() {
      const g = ++sub.gen; sub.st = 'doors'; sub.out = busyOut;
      Promise.resolve(io.tdoors ? io.tdoors() : null).then((x) => {
        if (g !== sub.gen) return;
        const d = x && typeof x === 'object' ? x.v : x;
        if (d) { sub.devPid = (x && typeof x === 'object' && x.p) || {}; sub.heads = doorHeads(d, sub.devPid, x && typeof x === 'object' ? x.h : null); }
        sub.gen++; sub.st = 'probe'; doorsStep(io.now(), true);
      }, () => { if (g === sub.gen) { sub.gen++; sub.st = 'probe'; } });
    }
    // SUB.3.4: the door list I last asked with names another end that has not failed me (not at my own door, not me)
    function otherEnd() {
      try { const o = GifOS.std.jwtPayload(sub.doorsIn) || {}, mine = io.sub ? io.sub() : 0; return (o.doors || []).some((x) => (x.r === 0 || x.r !== mine) && (x.g || []).some((h) => h && h.d !== io.dev() && noFar.indexOf(h.d) < 0)); } catch (e) { return false; }
    }
    function subAsk(doors, token) {
      sub.doorsIn = doors;
      const g = ++sub.gen, ng = netGen, who = sub.asker; sub.st = 'ask';
      const b = { room: String(io.sid()), doors };
      if (token) b.token = token;
      if (sub.asker === 'repipe') b.rp = 1;   // SUB.3: a re-pipe ask, from either side of the lost pipe
      if (sub.asker === 'repipe' && sub.seatIn && sub.seatIn.to) b.to = sub.seatIn.to;   // SUB.13.7: my lost seat link, asked again at its holder
      if (sub.asker === 'repipe' && sub.seatIn && sub.seatIn.lg) b.lg = 1;   // SUB.13.14.5: the link I let go, asked anew at its holder (its number was said free: the service grants a new one)
      if (noFar.length) b.no = noFar.slice();   // SUB.3.4: not one of these again while the door lists another
      const t = budgetTicket(io.subs()); if (t) b.ticket = t;   // a plan's meeting ticket raises the meeting's budget to its allowance
      sub.askAt = io.now(); sub.askNg = ng;
      Promise.resolve(io.askSub ? io.askSub(b) : null).then((a) => {
        const grant = !!(a && Number.isInteger(a.r) && a.r > 0 && typeof a.sg === 'string' && a.far && typeof a.far.d === 'string' && Number.isInteger(a.far.r) && LINK_RE.test(a.link || ''));
        // SUB.2.6: a new number nobody here takes (the ask was dropped meanwhile, or my seat got in before the answer came) is given back
        if (g !== sub.gen) { if (grant && who !== 'repipe') giveBack(a.r, 'the ask ended'); return; }
        const now = io.now();
        if (grant && who === 'joiner' && gotIn()) { giveBack(a.r, 'my seat got in'); subIdle(now, null, 0); return; }
        if (grant && who === 'joiner' && late.size) {
          const far = (sub.devPid || {})[a.far.d]; for (const [r, pids] of late) if (pids.indexOf(far) >= 0) late.set(r, pids.filter((p) => p !== far));   // the far end's own pair is the pipe's from here
          const r = lateIn(); if (r != null) { giveBack(a.r, 'a listed door was reached'); joinAt(r, now); return; }
        }
        if (grant) { sub.lastWhy = ''; subFound(a, who); return; }
        if (a && a.pending === 'opening') { sub.lastWhy = ''; log('turn-sub opening: knock its door again'); subIdle(now, busyOut, now + RESEND_MS); sub.openAt = now + K.SUB_OPEN_WAIT * tick; sub.held = new Set(sub.heads ? sub.heads.keys() : []); return; }   // SUB.2.8 (4): the door that is opening is looked for on the free list first
        if (a && (a.root === 1 || a.closed === 1) && sub.asker === 'repipe') {   // SUB.3: nothing to pipe (my room is the tree's root now, or the other side's ask made the pipe): the ask is closed
          // SUB.13.7: my seat link's number has ended (its holder said so at another door): I ask for a new one, at whoever of my door has a free end
          if (a.closed === 1 && sub.seatIn && !sub.seatIn.lg) { sub.seatIn.lg = 1; sub.seatIn.to = null; log('turn-sub seat link ' + sub.seatIn.r + ' has ended: a new number'); subIdle(now, null, 0); return; }
          sub.repipe = false; if (sub.seatIn && sub.seatIn.lg) sub.seatIn = null; log('turn-sub re-pipe closed: ' + (a.root ? 'root' : 'nothing cut off')); subIdle(now, null, 0); return;
        }
        if (a && a.pending === 'subrooms' && typeof a.token === 'string') {
          sub.token = a.token; sub.list = Array.isArray(a.subs) ? a.subs.filter((x) => x && Number.isInteger(x.r) && x.r > 0).map((x) => x.r) : [];
          sub.ends = []; for (const x of a.subs || []) for (const d of (x && Array.isArray(x.e) ? x.e : [])) if (typeof d === 'string' && DEV_RE.test(d) && sub.ends.indexOf(d) < 0) sub.ends.push(d);   // the pipes' ends on record
          // the service names each listed room's heads to dial (device tags of the door list I sent); the relay's answer
          // to that same door list gave their peer ids
          for (const x of a.subs || []) { const pids = (Array.isArray(x && x.heads) ? x.heads : []).map((d) => (sub.devPid || {})[d]).filter((p) => typeof p === 'string' && p).slice(0, PROBE_HEADS); if (pids.length && sub.heads) sub.heads.set(x.r, pids); }
          if (sub.asker === 'repipe') { subDoors(true); return; }   // my own subroom keeps its number: no doors to try
          sub.probe = sub.list.filter((r) => r !== (io.sub ? io.sub() : 0));   // every listed room side by side (door 0 is the one my seat already failed at)
          sub.tried = new Set();
          log('turn-sub list ' + sub.list.join(',') + ': trying the doors');
          // a listed room my door list did not show yet (it opened meanwhile): read the doors once more to know its heads
          if (sub.probe.some((r) => !((sub.heads && sub.heads.get(r)) || []).length)) { subProbeDoors(); return; }
          sub.st = 'probe'; sub.out = busyOut; sub.free = null; if (!token) doorsStep(now, true);   // (a list that came for a stale token is tried at the next tick: a meeting whose doors keep changing is asked once a tick at most)
          return;
        }
        const why = (a && a.unavailable) ? String(a.unavailable).slice(0, 40) : 'no-answer';
        const told = why === 'room-rate' && Number.isInteger(a.in) && a.in >= 0 && a.in <= RETRY_MS * RETRY_MAX_X ? a.in : null;
        log('turn-sub refused ' + why + (told != null ? ': again in ' + Math.round(told / 1000) + ' s' : ''));
        subRefuse(now, why, told); ownLapse(ng, why);
      }, () => { if (g === sub.gen) { subRefuse(io.now(), 'no-answer'); ownLapse(ng, 'no-answer'); } });
    }
    // The heads the relay's door list names per door, as peer ids (the answer's own map; the signed list holds device
    // tags only): at most PROBE_HEADS per door, in the list's order.
    const PROBE_HEADS = 2;
    const PROBE_GAP_MS = K.FHOP_RELAY_ASK * tick;   // JOIN.2: one door-list read per direct verdict at most
    // the subrooms a door list names (their numbers only: who greets at a door is not what a refusal named)
    function doorsSig(td) { try { const o = GifOS.std.jwtPayload(td) || {}; return (o.doors || []).map((x) => x.r).sort((a, b) => a - b).join(','); } catch (e) { return ''; } }
    function doorHeads(td, peers, dial) {
      const out = new Map();
      try {
        const o = GifOS.std.jwtPayload(td) || {};
        for (const x of o.doors || []) out.set(x.r, (x.g || []).map((h) => peers[h && h.d]).filter((p) => typeof p === 'string' && p).slice(0, PROBE_HEADS));
        // SUB.2.2: every listed door names a seat to dial. The signed list names capable row heads only (the seats a pipe may
        // end at); the relay's answer adds, per door, greeters to dial whatever their device (h). A room whose head is a
        // phone had no head to try, and a joiner that could reach it was told "no listed door reached".
        if (dial && typeof dial === 'object') for (const x of o.doors || []) {
          const have = out.get(x.r) || [], more = Array.isArray(dial[x.r]) ? dial[x.r] : [];
          for (const p of more) if (have.length < PROBE_HEADS && typeof p === 'string' && p && p.length <= 64 && have.indexOf(p) < 0) have.push(p);
          out.set(x.r, have);
        }
      } catch (e) {}
      return out;
    }
    // the heads of the listed rooms the latest door list names that this round has not dialled
    function untried() { const out = []; for (const r of sub.probe || []) for (const p of (sub.heads && sub.heads.get(r)) || []) if (!(sub.tried && sub.tried.has(p))) out.push(p); return out; }
    function subFound(a, who) {
      const relink = sub.asker === 'repipe';   // (for the log: the far end judges a re-pipe itself)
      if (relink) sub.repipe = false;
      // own: the subroom my end sits in. A subroom cut off from mine (SUB.3: its own ends are gone, it may hold no seat that
      // asks) is re-piped from my side: I open l<r> toward its far end and my door stays mine (nothing to found)
      const own = Number.isInteger(a.own) ? a.own : a.r, cut = relink && own !== a.r;
      sub.st = 'found'; sub.gen++;
      sub.found = { r: a.r, sg: a.sg, far: { r: a.far.r, d: a.far.d }, link: a.link, by: who };
      sub.out = cut ? busyOut : { found: a.r, sg: a.sg, far: sub.found.far, link: a.link };
      log('turn-sub ' + (relink ? 're-pipe ' : 'new ') + a.r + (cut ? ' (cut off, from my subroom ' + own + ')' : '') + ' far ' + a.far.d + '@' + a.far.r + ' ' + a.link);
      for (const L of Array.from(links.values())) if (L.opener && L.l === a.link) close(L, 'replaced', true);   // a re-pipe's old pipe of this subroom
      credChanged(pipeNo(a.link), 'granted');   // TURN.10.2: a fresh grant is the named change of a no-pipe
      const L = newLink(a.far.d, a.link, true, a.far.d, a.far.r); L.own = own;
      if (relink && sub.seatIn && (pipeNo(a.link) === sub.seatIn.r || sub.seatIn.lg) && a.far.r === (io.sub ? io.sub() : 0) && (!sub.seatIn.lg || !sub.seatIn.to || a.far.d === sub.seatIn.to)) { L.in = io.me(); L.inHeard = false; L.againFails = sub.seatIn.fails || 0; L.againPid = sub.seatIn.far || null; log('turn-sub seat link ' + a.link + ' again, at ' + a.far.d); }   // SUB.13.7: granted at the door I sit in
      sub.seatIn = null;
      sendAsk(L); askMine(L);
      if (sub.out.found != null && io.granted) io.granted();
    }
    const pipeHolds = () => { const P = livePipe(io.sub ? io.sub() : 0); return !!(P && P.state === 'up' && io.pcUp(P.far) && io.knownSub && io.knownSub(P.farR)); };
    // SUB.2.9 THE ASK DOES NOT WAIT FOR A DIAL THROUGH A FIREWALL: the listed heads whose dial is out while the ask goes on (door -> peer ids). One that
    // comes up first is the way in, and a number granted meanwhile is given back; a miss ends its connection, as a probe's miss does.
    const late = new Map();
    function probesEnd(pids) { for (const p of pids) { try { if (io.probeEnd) io.probeEnd(p); } catch (e) {} } }
    function joinAt(r, now) { log('turn-sub join ' + r); subIdle(now, { join: r }, now + RESEND_MS); }
    function lateIn() {
      let join = null;
      for (const [r, pids] of Array.from(late)) {
        const v = io.probeDoor(r, pids);
        if (v === 'pending' || v === 'late') continue;
        late.delete(r);
        if (v === true) { if (join == null) join = r; } else probesEnd(pids);
      }
      return join;
    }
    // The listed doors tried: a round is over the moment every dial it waits for has its verdict (at once when there is none to wait for: SUB.2.9).
    // soon: called the moment the round began; a way in is left to the next step, whose word the page reads.
    function doorsStep(now, soon) {
      const asker = sub.asker;
      if (asker === 'joiner' && gotIn()) return;   // SUB.2.6: the next step drops the ask
      let pending = false;
      for (const r of sub.probe) {
        const pids = (sub.heads && sub.heads.get(r)) || [];
        for (const p of pids) sub.tried.add(p);
        const v = pids.length && io.probeDoor ? io.probeDoor(r, pids) : false;
        if (v === true && soon) return;
        if (v === true) { joinAt(r, now); return; }   // the page moves its door there; no new ask meanwhile
        if (v === 'late') late.set(r, pids); else if (v !== false) pending = true;
      }
      if (pending) sub.free = null;   // the list these dials were made from is old by their verdict: a fresh one goes with the ask
      if (!pending) {
        // a miss ends the dials the probe made (io.probeEnd: never a connected pair, a seat link or a TURN link's pc);
        // left open, each was re-offered off the relay through the pipe for a minute, again every door round
        for (const r of sub.probe) if (!late.has(r)) probesEnd((sub.heads && sub.heads.get(r)) || []);
        if (asker === 'probe') { log('turn-sub probe: no listed door reached'); subIdle(now, null, sub.retryAt); return; }   // JOIN.2: a miss asks for nothing
        if (asker === 'joiner' && sub.held && sub.list.some((r) => !sub.held.has(r))) sub.retryAt = 0;   // SUB.2.9: the subroom I was held for is open (the list names a door it did not name then) and no way in for me: nothing is left to wait for
        if (asker === 'joiner' && !sub.token && sub.retryAt > now) { log('turn-sub no listed door reached: the ask waits its turn'); subIdle(now, busyOut, sub.retryAt); return; }   // SUB.2.8 (4): the look while a door was opening
        log('turn-sub no listed door reached'); sub.held = null;
        const d = sub.free; sub.free = null;
        if (d && !sub.token) subAsk(d, null); else subDoors(true);
      }
    }
    function subStep(now) {
      head.want = headWants(now);
      const inNow = gotIn();   // SUB.2.6: a joiner's ask and probe end once its seat got in (the 'head' ask is a seated seat's own)
      let asker = (io.asker ? io.asker() : null) || (sub.repipe ? 'repipe' : null) || (head.want ? 'head' : null) || (!inNow && (sub.wantProbe || (sub.asker === 'probe' && sub.st !== 'idle')) && io.sub && io.sub() === 0 ? 'probe' : null);   // JOIN.2: the probe is the last reason (any ask of the Worker's goes first)   // SUB.3: a re-pipe is asked from either side, door 0 too
      if (sub.st === 'found' && sub.found && io.sub && io.sub() === sub.found.r) sub.found.took = 1;   // SUB.2.6: my seat went in to the granted room: the grant is taken (a later walk back to door 0 rides its link)
      if (sub.st === 'found' && sub.found && sub.found.by === 'joiner' && !sub.found.took && inNow && io.sub && io.sub() === 0) {
        // SUB.2.6: my seat got in between the grant and its use: the new number is given back, its pipe never opens
        const r = sub.found.r;
        for (const L of Array.from(links.values())) if (L.opener && L.l === sub.found.link) close(L, 'not-taken');
        sub.found = null; giveBack(r, 'my seat got in'); subIdle(now, null, 0);
      }
      if (sub.st === 'found') {
        const live = Array.from(links.values()).some((L) => L.opener && sub.found && L.l === sub.found.link);
        if (live) return;
        sub.found = null;
        if (sub.why === 'full') { sub.why = ''; subRefuse(now, 'full'); return; }
        subIdle(now, null, sub.retryAt);
      }
      if (sub.looking && sub.st !== 'idle' && !inNow) { sub.asker = 'probe'; asker = 'probe'; }   // SUB.2.5.1: a held newcomer's look is JOIN.2's probe to its end: it asks nothing of the Worker
      if (!asker) { if (late.size) lateIn(); if (sub.st !== 'idle') subIdle(now, null, sub.retryAt); else if (sub.out && sub.out.join != null) sub.out = null; return; }
      // SUB.3: the Worker reads a re-pipe ask of a pipe's own end as "that pipe closed", and grants my room a new one. Mine is up and its
      // far door is in my fold: what my fold lost is another room, whose own people ask. (My lost seat link is asked under its own number.)
      if (sub.st === 'idle' && asker === 'repipe' && !sub.seatIn && pipeHolds()) { log('turn-sub re-pipe not asked: my own pipe is up'); sub.repipe = false; return; }
      sub.asker = asker;
      if (late.size) { const r = lateIn(); if (r != null && asker === 'joiner') { joinAt(r, now); return; } }
      // A re-pipe is granted to a greeter of its door only. While my own door is empty at the relay and its fresh grant is
      // on its way (regrantStep), the re-pipe ask waits for it: asked now it is refused no-room and waits TURN_RETRY.
      // The same while it has no open relay socket (no door list could be had: the ask would only start a wait).
      if (sub.st === 'idle' && asker === 'repipe' && (rg.want || rg.out || (io.doorLost && io.doorLost()))) return;
      if (sub.st === 'idle') { if (asker === 'probe') { if (now - sub.probeAt >= PROBE_GAP_MS) { sub.probeAt = now; subDoors(false); } else sub.wantProbe = false; return; } const look = asker === 'joiner' && sub.openAt > 0 && now >= sub.openAt; if (look) sub.openAt = 0; if (look || now >= Math.max(sub.retryAt, asker === 'joiner' ? 0 : sub.pipeRetryAt)) subDoors(false); return; }   // a probe reads the door list at most once a direct verdict; it is not an ask of the Worker's, so no refusal wait holds it
      if (sub.st === 'probe') doorsStep(now);
    }

    // SUB.3 (c): a pipe I opened that never came up (its dial failed, or its far end went before it did) is a refusal:
    // I ask for a re-pipe after the refused wait (TURN.10). A founder sits at its own door by then, so no other asker
    // of mine would ever ask again.
    // SUB.3.2: the dial was out while I was away myself (my relay socket was gone, or my page did not run: io.woke(), a
    // frozen tab, a device asleep): its failure says nothing of the far end and nobody refused me: I ask at once.
    function neverUp(L, why, quiet) {
      const dead = why === 'dialfail' || why === 'far-closed', word = dead ? 'dialfail' : why;   // both ends give up after the same budget: whichever is first, it is one verdict (one reason, or the wait would start anew each time the race turns)
      const back = Math.max(netBackAt, io.woke ? io.woke() || 0 : 0);
      const across = back > 0 && L.askAt < back;
      if (L.opener && !L.sb && L.l[0] === 'l' && !(L.upAt > 0) && across) { if (dead) noteNoFar(L); sub.repipe = true; }   // SUB.3.4: named here too (a new door's own socket always comes up during its first dial); it only puts that end behind the others
      else if (L.opener && !L.sb && L.l[0] === 'l' && !(L.upAt > 0)) {
        // SUB.3.4: an end that had not failed me before did not answer: nobody refused me, so while my last door list names another end it is asked for at once (the first 8)
        if (dead && noteNoFar(L) && otherEnd()) { sub.w = T.waitNew(); sub.lastWhy = ''; sub.retryAt = io.now(); } else {
        T.waitRefused(sub.w, sub.sees, word, io.now());   // a dial nobody answered is a refusal (TURN.10)
        sub.lastWhy = word; sub.retryAt = Math.max(sub.retryAt, io.now() + T.waitSpan(sub.w, sub.sees, RETRY_MS)); }
        sub.repipe = true;
      } else if (L.opener && why === 'dialfail' && !across) sub.pipeRetryAt = io.now() + RETRY_MS;   // (a seated end's wait, see pipeRetryAt)
      close(L, why, quiet);
    }
    // A seat of my own subroom (the pipe's end on my side, a standby seat I named) is there no more: its own goodbye
    // reached me, or my Seat's own verdict says it is gone (its subroom's own verdict). TURN.8 reads nothing else. Not the
    // instant cells: a live end that moves between two cells is in none for a moment (the Laws read the view only for an
    // end that is gone, which the sim knows and a page does not), and that moment once moved a healthy pipe 9 s after a crash.
    const sideGone = (pid) => io.left(pid) > 0 || !io.inView(pid);
    // TURN.8 (a): my seat may hold this end no more (it left Section 1). A pipe with its standby up hands over; any
    // other path of mine ends, and its far end is told.
    function giveUp(L) {
      log('turn-link gave up ' + short(L.far) + ' ' + L.l + ': my seat holds no Section-1 cell');
      if (L.state === 'up' && !L.sb && L.sbUp) handOver(L, 'my seat left Section 1'); else close(L, 'gave-up');
    }
    // SUB.13.5: a direct seat link is a plain link once its seat holds its cell. Between cells the record stays and carries picture and
    // sound exactly as on a TURN path (ridePeer reads it; closed under the ride, the strip and the sound of a walked-in seat went). Once
    // the TURN seat sits in the far door (my seat holds a cell, and it is no longer my own subroom's), the link ends at the seat's end; at
    // the holder's end once that seat sits in my door as my own seat sees it (in my view since after the link was born). Each end reads
    // its own seat and closes on its own side (quiet, the pc is the room's ordinary connection: KEEP_PC); neither waits for the other's word.
    function seatPlain(L, s0) {
      if (!io.pcUp(L.far) || !s0) return false;
      if (L.in === io.me()) return pipeNo(L.l) !== (io.sub ? io.sub() : 0);
      return (inViewSince.get(L.far) || 0) > L.bornAt;
    }
    // SUB.13.14 A FREE FRIEND TAKES THE SEAT LINK'S PAIR: my seat link L is up on TURN (not direct, no standby), its TURN seat sits (the test of seatPlain,
    // each end on its own reading), the ride is over at my end (I hear the far person's own stream, hearOwn, and it hears mine, ownHeard: my play side and my
    // send side of this link are both let go), and another capable Section-1 seat of my door that my own pc reaches directly names the far end among its
    // connections (T.seatFriend over the page's friendSeats). → that friend's id, or null.
    function seatFree(L, s0) {
      if (!L || L.in == null || L.sb || L.state !== 'up' || L.direct) return null;
      if (!s0) s0 = io.seat();
      if (!s0) return null;
      if (L.in === io.me()) { if (pipeNo(L.l) === (io.sub ? io.sub() : 0)) return null; }
      else if (!((inViewSince.get(L.far) || 0) > L.bornAt)) return null;
      ownSync(L);
      if (!L.hearOwn || !L.ownHeard) return null;
      return T.seatFriend(io.me(), L.far, io.friendSeats ? io.friendSeats() : []);
    }
    // SUB.13.14.5 THE FREED SEAT LINK IS OWED BACK WHEN ITS CARRY IS LOST: the seat link I let go (SUB.13.14) for a free friend is kept as a note (its number,
    // its holder). The meeting reads first-hand that the pair has no pc, no carry and nobody I could ask (the friend-hop sweep, on my own pc table and the
    // connection lists my connected seats sent): then the pair is where it was before the friend came, a lost seat link, and SUB.13.7 asks at once
    // under a new number at its holder (no cut verdict waited for). Returns true when it asked.
    function unfriended(pid) {
      const g = sub.letGo;
      if (!g || g.far !== pid || links.has(pid)) return false;
      sub.repipe = true; sub.seatIn = { r: g.r, to: g.to, lg: 1, far: g.far, fails: 0 }; sub.retryAt = 0; sub.pipeRetryAt = 0; sub.letGo = null;
      log('turn-sub seat link l' + g.r + ' owed back: its friend is gone (' + short(pid) + ')');
      return true;
    }
    // the note ends when the pair holds a pc again, when a seat link of mine stands again, when my door changed or the holder is no longer in my seat's view
    function letGoStep() {
      const g = sub.letGo; if (!g) return;
      const s0 = io.seat();
      let mine = false; for (const L of links.values()) if (L.state !== 'closed' && L.in === io.me() && !L.sb) { mine = true; break; }
      if (io.pcUp(g.far) || mine || (io.sub ? io.sub() : 0) !== g.door || !s0 || (s0.view || []).indexOf(g.far) < 0) { sub.letGo = null; log('turn-sub freed seat link l' + g.r + ': note ended'); }
    }
    // SUB.13.1.1: a direct pipe whose far end came into my door may be that seat WALKING IN on it (its 'e' rides the pipe's channel ahead of
    // its knock, and is said again until I echo; a plain walk's 'x' b 3 likewise, said WALK_SAY more times): my end retires it on its own
    // reading (samedoor) only once those words had their say-again window and none came. (A TURN path never closes here: SUB.13.2.)
    function walkingIn(L, now) {
      if (L.state !== 'up' || L.sb || !L.direct) return false;
      const at = inViewSince.get(L.far) || 0; return at > L.bornAt && now - at < RESEND_MS * (WALK_SAY + 1);
    }
    function step() {
      const now = io.now(), s0 = io.seat(), s1 = !!(s0 && s0.greeter);
      walkSay(now);
      { const v = new Set(s0 ? s0.view : []); for (const k of Array.from(inViewSince.keys())) if (!v.has(k)) inViewSince.delete(k); for (const k of v) if (!inViewSince.has(k)) inViewSince.set(k, now); }   // since when each seat of my door is in my view
      for (const L of Array.from(links.values())) {
        // SUB.10.4 / SUB.4.1 BOTH SIDES RETIRE A WALKED LINK: a link joins two doors, so one whose far end now sits in MY door (its
        // subroom walked in) is no pipe and no standby any more, whatever word reached me ('x' b 3 rides the walker's channel and can
        // be lost while its relay socket moves door). It ends at my side too, its pc left to the mesh. Kept, it held the pair's one
        // link slot: the next pipe that person asked for after a later tear was never answered (dialfail every 33 s, deaf for good).
        // ...but only a far end that came INTO my door after this link was born: a cut leaves the far end in my view for a while (its cell
        // drains on the mesh's own clock), and the pipe it asks from its new subroom meanwhile is the only sound we have (closed at
        // once, a torn 1-on-1 heard nothing for the whole cut).
        // SUB.13.2: a pipe up on its TURN path (no standby, not direct) whose far end came into my door walked IN on it: it is that seat's
        // seat link and I am its holder (its 'e' says the same; whichever arrives first). Only a direct path's walk retires the link (SUB.10.4).
        if (s0 && L.far && L.in == null && (inViewSince.get(L.far) || 0) > Math.max(L.bornAt, L.outAt || 0)) {   // (SUB.13.6: a TURN seat that walked out is in my view until its goodbye lands: only a later entry counts)
          if (L.state === 'up' && !L.sb && !L.direct && L.farPid && pipeNo(L.l) > 0 && pipeNo(L.l) !== (io.sub ? io.sub() : 0)) { L.in = L.far; L.go = null; L.wk = null; log('sub-walk held ' + L.l + ': ' + short(L.far) + ' came into my door on it, my link to it is its seat link'); io.changed(L.far); }
          else if (!walkingIn(L, now)) { close(L, 'samedoor', true); continue; }
        }
        // SUB.10.9 ONE DOOR NEEDS NO PIPE: a pipe on its direct path whose far end is a seat of my own door (my seat's view holds it)
        // joins nothing: it ends, its pc stays (the room's ordinary link: KEEP_PC), nothing is asked or dialled
        if (s0 && L.far && L.in == null && !L.sb && L.direct && L.state === 'up' && (s0.view || []).indexOf(L.far) >= 0 && !walkingIn(L, now)) { log('turn-link one door ' + L.l + ' with ' + short(L.far) + ': no pipe (SUB.10.9)'); close(L, 'samedoor', true); continue; }
        // TURN.8 WHEN AN END IS LOST (js/mesh/turn.js endHolds, pipeLost). No page knows a death. Three things end a path
        // and nothing else does: (a) an end that is there and may hold the end no more gives the pipe up (me: my seat left
        // Section 1; the far end: its word, 'x' or its standby seat's 't'); (b) the other end's connection to it is no
        // longer up (its own goodbye closes it at once); (c) the spare path's seat on its side no longer holds it in its
        // own view (the standby's own read, below). Never a verdict this page keeps about a far seat for its own screen.
        const mine = L.in === io.me() ? true : T.endHolds({ s1, there: true, seated: !!s0 }, !!L.opener && !L.sb && now - L.askAt <= RETRY_MS);   // SUB.13.3: the TURN seat sits wherever the room's laws put it (or is on its way to its cell); its holder holds as a pipe's end   // the opener of a room still opening is on its way to that room's first seat, wherever it sat before (a head that leaves the first door for the room it was granted); the service holds a room open that long
        const farLeft = !!L.farPid && io.left(L.far) > Math.max(L.bornAt, L.outAt ? L.outAt + WALKED_MS : 0), up = L.state === 'up';   // SUB.13.6: the goodbye of a TURN seat that walked out of my door on this link is its walk (its pc says if it is gone)
        if (T.pipeLost({ standby: L.sb, up }, { there: (k) => k === 0, holds: (k) => (k === 0 ? mine : !farLeft), pc: () => !farLeft && io.pcUp(L.far), seen: () => true })) {
          if (!mine) { giveUp(L); continue; }
          // SUB.7, ONE PROMOTION PATH: a live pipe whose far end left or whose connection died while its warm standby is
          // up: the standby IS the pipe now, whichever end sees it first
          if (up && !L.sb && L.sbUp) { handOver(L, farLeft ? 'its far end left' : 'the connection died'); continue; }
          if (farLeft) { if (up) close(L, 'gone', true); else neverUp(L, 'gone', true); continue; }
          // THE ONE BROWSER REASON (the documented exception to the Laws' "lost in that tick"): a connection that reads down
          // with no spare path up waits the dial budget below, because a browser's `disconnected` can recover.
        }
        // SUB.8, the same path: ...or whose standby is on a better path (direct, beside my pipe on TURN): the two change places
        // (my pipe carries on until the standby has taken it)
        if (L.state === 'up' && !L.sb && T.pathBetter({ up: true, direct: L.direct }, { up: L.sbUp, direct: L.sbDirect })) { handOver(L, 'healed'); if (L.sb) continue; }
        // SUB.5: a direct standby that finds no path within a dial's direct verdict was no direct pair after all: forgotten,
        // and warmed again on TURN (one that is up is the pipe when its live end, on TURN, hands over: SUB.8 above)
        if (L.direct && L.opener && !L.dEcho && now - (L.dSentAt || 0) > RESEND_MS) { L.dSentAt = now; tvSend(L.far, { k: 'tv', q: 'd', l: L.l }); }   // a lost 'd' is said again
        if (L.direct && L.state !== 'up' && now - L.directAt > ASK_MS) { if (io.directForget) io.directForget(L.far); close(L, 'dialfail'); continue; }
        if (L.state !== 'up' && now - L.askAt > DIAL_BUDGET_MS) { neverUp(L, 'dialfail'); continue; }
        if (L.sb && L.liveEnd && L.liveEnd !== io.me() && sideGone(L.liveEnd)) { takeover(L, 'my live end left'); }   // TURN.8 (c): the pipe's end on my side is gone by my Seat's verdict, or said goodbye
        if (L.tSay && !L.sb && L.tN < WALK_SAY && now - L.tSaidAt > RESEND_MS) { L.tSaidAt = now; L.tN++; tvSend(L.far, L.tSay, true); }   // (b) the takeover word, until it is said back
        // A LINK THAT DID NOT SURVIVE MY ABSENCE. My page came back from a gap no connection outlives unanswered (io.woke():
        // a frozen renderer, a device asleep, a network gone dark) and probed its pairs. A link that was up before that
        // return and whose connection is still not up when the wake's own settle time has run is lost first-hand: it is
        // closed then, not at the dial budget (that budget is for a connection that blips while I am here), and nothing
        // was refused, so no wait follows: SUB.3 (a) asks for the re-pipe at once and a standby is warmed again.
        // (down by the time the settle ran out and never up since: a link that drops later is the dial budget's, as before)
        if (L.state === 'up' && !io.pcUp(L.far)) {
          if (!L.downSince) L.downSince = now;
          const wk = io.wakeSettleMs > 0 ? Math.max(io.woke ? io.woke() : 0, netBackAt) : 0;   // a device that woke, or whose network came back (its relay socket opened again)
          if (wk > 0 && L.upAt > 0 && L.upAt < wk && now - wk >= io.wakeSettleMs && L.downSince - wk <= io.wakeSettleMs) { close(L, 'wake-lost'); continue; }
          if (now - L.downSince > DIAL_BUDGET_MS) { if (L.opener) sub.pipeRetryAt = now + RETRY_MS; close(L, 'lost'); continue; }
        }
        else L.downSince = 0;
        if ((L.state === 'ask' || (L.state === 'swap' && !L.peer)) && now - L.sentAt > (L.heldAt ? WAIT_MS : RESEND_MS) && (L.opener || L.farDev)) sendAsk(L);   // an ask a waiting room holds is said again at the door's pace
        // a link that holds no vouch of mine yet (its setup, a takeover) asks again until it does; after that only a
        // credential ask asks (the vouch on demand)
        if (L.farDev && !L.mine && !L.direct && now - L.vAskAt > RESEND_MS) askMine(L);
        // TURN.18: a client end's connection has looked for its relay path for TURN_WEB_WAIT and found none
        if (L.state !== 'up' && !L.web && L.client && L.cred && io.turnPath) { const tp = io.turnPath(L.far); if (tp && tp.at > 0 && !tp.relay && now - tp.at >= WEB_WAIT_MS && L.cred.web().length) webStart(L, true); }
        if (L.web && L.state !== 'up') { if (now - L.webSaidAt > RESEND_MS) webSay(L); webGo(L); }
        if (L.web && L.state === 'up') webFollow(L);
        if (L.state !== 'up' && L.readyMe && (L.readyFar || L.web) && io.pcUp(L.far) && (!L.web || io.webUp(L.far))) {
          L.state = 'up'; L.upAt = now; L.serial = now; log('turn-link up ' + short(L.far) + (L.sb ? ' (standby)' : '')); io.changed(L.far); subChanged('a pipe of mine');
          if (L.sb && L.liveEnd && L.liveEnd !== io.me()) tvSend(L.liveEnd, { k: 'tv', q: 'r', l: L.l, b: L.direct ? 1 : 0 });
          if (L.sb && L.liveEnd === io.me()) { const P = livePipe(pipeNo(L.l)); if (P) { P.sbUp = true; P.sbDirect = !!L.direct; if (!L.direct && P.sbWant) refute(P, io.me(), L.far); } }   // (a probe's standby that came up off its direct path: refute)
          if (L.state === 'closed') continue;   // (refute stood the standby elsewhere: this end closed)
        }
        if (L.mine && !L.peer && !L.direct && L.farDev && now - (L.vSentAt || 0) > RESEND_MS) { L.vSentAt = now; tvSend(L.far, { k: 'tv', q: 'v', l: L.l, e: L.mine.e.toString(36), n: L.mine.n, m: L.mine.m }); }   // the far end may have missed it (a takeover renames the link)
        // SUB.13 a seat link's vouches name the door BOTH its ends sit in (the Worker's walked-in record): when that door is known or moves
        // (the walk lands, the holder hears it), the link's vouches are made again there (the next credential ask presents them)
        if (L.in != null) { const dr = io.sub ? io.sub() : 0; if (L.inDoor !== dr) { L.inDoor = dr; L.farR = dr; L.mine = null; L.peer = null; L.vAskAt = 0; log('sub-seat ' + L.l + ' vouches at door ' + dr); } }
        if (L.in != null && L.state === 'up' && !L.sb) { ownSync(L); if (L.hearOwn && !L.hearEcho && L.hearN < WALK_SAY && now - L.hearSaidAt > RESEND_MS) { L.hearSaidAt = now; L.hearN++; tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 5 }); } }   // SUB.13.2: said again until it echoes
        if (L.in != null && L.state === 'up' && !L.sb) {   // SUB.13.14: the carry's words, said again until echoed; both ends said, echoed and heard: the paid path ends
          if (seatFree(L, s0)) {
            if (L.carryMine && !L.carryEcho && L.carryN < WALK_SAY && now - L.carrySaidAt > RESEND_MS) { L.carrySaidAt = now; L.carryN++; tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 7 }); }
            if (L.carryMine && L.carryEcho && L.carryFar) { log('sub-seat ' + L.l + ': a friend carries the pair with ' + short(L.far) + ': my TURN path ends (SUB.13.14)'); close(L, 'free'); continue; }
          } else if (L.carryMine || L.carryEcho || L.carryFar) { log('sub-seat ' + L.l + ': the friend that carries ' + short(L.far) + ' is gone: the TURN path stays'); if (L.carryMine) tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 9 }); carryReset(L); }   // (b 9: the far end holds my word that my carried leg is here: it is void, else it would end the paid path under me)
        }
        if (L.in === io.me() && L.state === 'up' && !L.inHeard && now - (L.inSaidAt || 0) > RESEND_MS) { L.inSaidAt = now; tvSend(L.far, { k: 'tv', q: 'e', l: L.l }); }   // SUB.13: said again until the holder echoes
        if (L.state === 'up' && !L.sb && L.in == null) {   // SUB.8.1: each pipe end names its side's Section-1 seats once a change; the opener end runs the rounds
          const mine = s1List().slice(0, 25).join(','); if (mine && mine !== L.s1Sent && PROBE_RE.test(mine)) { L.s1Sent = mine; tvSend(L.far, { k: 'tv', q: 'o', l: L.l, m: mine }); }
          if (L.opener) probeRound(L, now);
          walkRound(L, now);   // SUB.10 (inert unless my end is the younger door's and both paths are direct)
        }
        // SUB.13.5 A SEAT LINK HEALS AWAY IN PLACE (TURN.7.2): its opener looks at its own pair in place on the probe's pace; direct both ways, the
        // link ends and its pc is the room's ordinary connection (a plain seat: no credential, no re-ask)
        if (L.state === 'up' && !L.sb && L.in != null && !L.direct && L.opener) probeRound(L, now, [io.me()], [L.far]);
        if (L.state === 'up' && !L.sb && L.in != null && L.direct && seatPlain(L, s0) && !(io.mixOn && io.mixOn(L.far))) {   /* the mix still carries the voices: the link's record goes after the hand-over */ log('sub-seat ' + L.l + ' direct in place: a plain seat (SUB.13.5)'); close(L, 'samedoor', true); continue; }
        if (L.state === 'up' && !L.sb && L.in == null && !(!L.opener && L.farR === (io.sub ? io.sub() : 0))) warmStandby(L, now);   /* SUB.13.7: a link whose far end asked from MY OWN door is its seat link from the ask (a pipe joins two doors), before its 'e' word is heard: no pipe standby is warmed on it (warmed in that moment, the standby's second path on the one pc met the seat's move to its paid pool: the move went unseen and the Stage feed did not flow) */   // SUB.8: a direct pipe keeps its standby too (the bridging seat may leave). (A seat link's standby, SUB.13.4, is not built on the page yet: a room of two needs none)
        if (L.look && L.state === 'up' && L.mineRelay !== null && now - L.nSentAt > RETRY_MS) { L.nSentAt = now; tvSend(L.far, { k: 'tv', q: 'n', l: L.l, b: L.mineRelay ? 0 : 1 }); }   // TURN.7.2: my half of the path, said again now and then (a lost word would leave the two ends apart)
        if ((L.state === 'up' || L.state === 'dial') && (!L.sb || L.direct)) io.keep(L.far);   // (the sim's turnKeep: a standby carries nothing and takes no place among the keeps)
        pump(L);
        if (L.state === 'up') {   // my side grows with the people I reach directly
          const s = io.seat();
          if (s) for (const x of s.view) if (x !== L.far && L.side.indexOf(x) < 0 && L.side.length < SIDE_MAX && io.reach(x) === 'direct') L.side.push(x);
        }
      }
      probeStep(now);
      planVideo(now);
      askBound(now);
      subStep(now);
      regrantStep(now);
      shutStep(now);
      letGoStep();
      walkOutStep(now);
      if (now - lastFactAt >= FACT_EVERY_MS) {
        lastFactAt = now;
        for (const L of links.values()) if (L.state === 'up' && !L.sb) io.publish(factOf(L));
      }
    }

    return {
      step, onFrame, onVouch, onCapacity, onPath, onServer, onLocal,
      netChanged,   // SUB.8.1: this page's own network changed (its `online` event)
      // THE DOOR'S WORD FOR A PIPE I ASKED FOR (tv q 'h'). on: the seat I asked holds my ask in its meeting's waiting room: the
      // ask stands (said again at the door's pace, never closed as a failed dial while the seat keeps saying so). off: a host
      // let me in: the pipe is asked for afresh, now. Returns whether the word was about a pipe of mine that is not up.
      heldWord(from, f) {
        const now = io.now();
        if (f.b !== 1) {   // let in: whoever says it (the host, or a seat that told me to wait), every pipe of mine that waits asks afresh
          let any = false;
          for (const L of links.values()) {
            if (!L.opener || L.sb || !L.heldAt || L.state === 'up' || L.state === 'closed') continue;
            // the room granted for this pipe may have lapsed at the service while the ask stood (a pipe that never came up
            // is on record for a short while only): the pipe is asked for afresh, now, and the seat answers that ask
            // (this ask stands meanwhile and is replaced by the fresh one: an answer to it never meets a page with no link)
            log('turn-link let in ' + short(L.far) + ' ' + L.l + ': asking for the pipe afresh');
            L.heldAt = 0; L.sentAt = 0; any = true;
          }
          if (any) { sub.repipe = true; sub.retryAt = 0; sub.pipeRetryAt = 0; sub.w = T.waitNew(); if (sub.st === 'found') subIdle(now, null, 0); }
          return any;
        }
        let L = links.get(from);
        if (!L) for (const x of links.values()) if (x.opener && !x.farPid && x.l === f.l) { L = x; break; }
        if (!L || !L.opener || L.sb || L.l !== f.l || L.state === 'up' || L.state === 'closed') return false;
        L.heardAt = now;
        if (!L.heldAt) log('turn-link held ' + short(from) + ' ' + L.l + ': the meeting\'s waiting room');
        L.heldAt = now; L.askAt = now;
        return true;
      },
      // a pipe I opened waits in a meeting's waiting room (the far seat said so within its own resend)
      heldPipe() { const now = io.now(); for (const L of links.values()) if (L.opener && !L.sb && L.heldAt && L.state !== 'up' && L.state !== 'closed' && now - L.heldAt <= DIAL_BUDGET_MS) return true; return false; },
      // The connection settings of this pair: null for a pair that is no TURN link, or whose end here is no client.
      config(pid) {
        const L = links.get(pid);
        if (!L || (!L.client && !L.web)) return null;
        return configOf(L);
      },
      web(pid) { const L = links.get(pid); return !!L && L.web; },   // TURN.18: this link runs over the web path
      webMine(pid) { const L = links.get(pid); return !!L && L.web && !!L.webMine; },   // ...because MY end found no relay path (the reason a seat shows is its own network's only then)
      // whose network keeps video to pid off a direct path, as far as this page KNOWS: 'mine' (my own probe read my network
      // blocked), 'far' (pid's end of my link said its network is blocked), '' (not known: a hotel Wi-Fi whose probe reads open
      // but drops every peer packet says neither). A paused note never names a network it does not know.
      netWhy(pid) { if (io.blocked()) return 'mine'; const L = links.get(pid); return L && L.farBlocked ? 'far' : ''; },
      factStaleMs: FACT_STALE_MS,
      holds(pid) { const L = links.get(pid); return !!L && L.state !== 'closed'; },
      // (c) A pipe's traffic came from pid on its own channel: that page holds a pipe with me. I hold no link with it at all: it is
      // told so (not mine), once a resend interval, and its record ends. No timer and no server: the answer rides the traffic.
      piped(pid, r) {   // r: the door the frame says its sender sits at
        const L = links.get(pid);
        if (L && L.in === pid && !L.sb && L.state === 'up' && Number.isInteger(r) && r !== (io.sub ? io.sub() : 0)) pipeAgain(L, r, 'sends its room\'s fold from door ');
        if (L) return;
        // never to a seat of my own door (its fold is my room's own), nor for a dial budget after a link with that page ended and
        // left its connection to the room (it walked in, the doors became one: the far end reads the same from its own words)
        const s = io.seat(), now = io.now(); if (s && (s.view || []).indexOf(pid) >= 0) return;
        if (now - (keptAt.get(pid) || -DIAL_BUDGET_MS) < DIAL_BUDGET_MS) return;
        if (now - (notMineAt.get(pid) || -RESEND_MS) < RESEND_MS) return;
        if (notMineAt.size > 64) notMineAt.clear();
        notMineAt.set(pid, now); log('turn-link not mine: ' + short(pid) + ' sends a pipe\'s traffic, I hold no link with it');
        try { io.sendTv(pid, { k: 'tv', q: 'x', l: 'l0', b: 4 }); } catch (e) {}
      },
      isLink(pid) { const L = links.get(pid); return !!L && (L.state === 'up' || L.state === 'dial'); },
      // The far end of a link of mine, for what a page tells a link end about itself (its name beside a connection's
      // description, its proof of membership): a link that is up or being dialled, and, at the end that only answers, a
      // link whose handshake is done (both ends ready: the opener dials on exactly that). The answering end's state stays
      // 'ask' or 'swap' until its connection is up, so without this its answer to the opener's dial named nobody: the
      // opener of a warm standby (which carries nothing afterwards) never learned who its far end is.
      linkEnd(pid) { const L = links.get(pid); return !!L && (L.state === 'up' || L.state === 'dial' || (!L.opener && L.state !== 'closed' && L.readyMe && L.readyFar)); },
      linking() { return (sub.st !== 'idle' && sub.st !== 'found') || Array.from(links.values()).some((L) => L.opener && !L.sb && L.state !== 'up'); },   // a subroom ask or my pipe is on its way
      // THE WAY BACK IS BEING MADE: this page is making, or making again, the connection that joins its room to the rest of the
      // meeting. True while an ask is out (the door list, the Worker's answer, a door being tried), while a pipe this page
      // ends is opening or its connection is down with no verdict yet, and while a re-pipe or a fresh grant for its door is
      // due. False while a refusal's wait runs (the refusal is the answer until then) and when nothing is asked for. The
      // status line reads it: a page alone while this is true is on its way back in, not locked out.
      making() {
        const now = io.now();
        if (sub.st !== 'idle' && sub.st !== 'found') return true;
        for (const L of links.values()) if (!L.sb && L.l[0] === 'l' && L.state !== 'closed' && (L.state !== 'up' || !io.pcUp(L.far))) return true;
        if (sub.repipe && (now >= Math.max(sub.retryAt, sub.pipeRetryAt) || ownWhy(sub.lastWhy) || (io.doorLost && io.doorLost()))) return true;   // due, or waiting on my own connection or door (never the service's word)
        return !!rg.out || (rg.want && (rg.st !== 'idle' || now >= rg.retryAt));
      },
      // TURN.10.1: my relay socket is open again (netBack above). A refusal the service made (no far end, the budget, the
      // rate) is untouched; a door re-grant that failed for want of a connection is asked again too.
      relayBack() { netGen++; netBackAt = io.now(); netBack(); if (rg.want && rg.net && rg.st === 'idle') { rg.net = false; rg.retryAt = 0; } if (sub.pipeRetryAt > netBackAt) sub.pipeRetryAt = 0; },
      // The subroom ask stands refused (no far end, the budget, the pool down) and its wait has not run out: no relayed
      // connection can be had for now.
      refused() { const o = sub.out; return !!(o && o.refused && !ownWhy(o.refused) && io.now() < o.retryAt); },
      // THE SUBROOM ASK's outcome for the page this tick (header): { join }, { found }, { wait }, { refused, retryAt }, or null
      subAsk() { return sub.out; },
      // why this page is still outside, by the service's last answer to its ask ('' : no answer yet, or the last one was no refusal). It stands
      // between two asks too: what holds the page has not changed while it asks again.
      heldBy() { return sub.asker === 'repipe' || ownWhy(sub.lastWhy) ? '' : sub.lastWhy; },
      // the seat's hooks (opts.sub): my room lost a far door (the home-cell seat asks once to re-pipe it); my door's relay
      // forgot it (tag 3: a fresh grant). regrant(): a fresh grant to hand to the seat, once.
      repipe() { sub.repipe = true; },   // SUB.3 (b): my room's fold lost a far door (the home seat of any door, door 0 too)
      doorEmpty() { if (io.sub && io.sub() > 0) rg.want = true; },
      // JOIN.2: the seat's first ask at door 0 stalled: dial the heads of the other doors the relay lists. true: a probe starts or is out
      probe() { if (!(io.sub && io.sub() === 0) || !io.tdoors || !io.probeDoor) return false; if (sub.st === 'probe' && sub.asker === 'probe') return true; if (sub.st !== 'idle' || (sub.out && sub.out.refused) || io.now() - sub.probeAt < PROBE_GAP_MS) return false; sub.wantProbe = true; return true; },
      // JOIN.1.2: has my stall probe anything out? (C++: mesh_turn.inc:fabricSubProbeOut) The door list is being read or the heads it names are being dialled;
      // false once every dial has ended without a seat (the miss above) or when no other door was listed (subDoors: nothing to try).
      probeOut() { return !!((sub.wantProbe || (sub.asker === 'probe' && sub.st !== 'idle')) && io.sub && io.sub() === 0); },
      // SUB.2.5.1 A HELD NEWCOMER KEEPS LOOKING: my seat is held at door 0 (a newcomer the service refused; it calls this every
      // mesh tick of its held wait). true: held (the page keeps the joiner's ask alive, so it goes when its wait is over, not
      // at the seat's next round). Every TURN_RETRY (a jitter of up to a quarter on top) it reads the relay's door list: one
      // relay frame, no Worker call; heads that differ from my last probe's are dialled (JOIN.2's probe), the same heads are not.
      look() {
        const o = sub.out, now = io.now();
        if (sub.looking) return true;
        if (!(o && o.refused) || !(io.sub && io.sub() === 0)) return false;
        if (sub.st === 'idle' && now < sub.retryAt && now >= sub.lookAt && io.tdoors && io.probeDoor) {
          sub.lookAt = now + RETRY_MS + waitJit(now, RETRY_MS); sub.heldOut = o; sub.looking = true; sub.asker = 'probe'; subDoors(false);
        }
        return true;
      },
      regrant() { const o = rg.out; rg.out = null; return o; },
      // SUB.10.8: my door's subroom is gone (see regrantStep): its number while my seat still sits at that door, else -1
      // Once the seat has left that door, what this page still held of the room's joining connections ends with it (a seat that
      // leaves a door ends no path of it), so a number the service hands out again later starts clean.
      gone() {
        if (rg.gone > 0 && io.sub && io.sub() !== rg.gone) { const r = rg.gone; rg.gone = 0; for (const L of Array.from(links.values())) if (L.state !== 'closed' && pipeNo(L.l) === r) close(L, 'walked'); }
        return rg.gone > 0 ? rg.gone : -1;
      },
      // SUB.10: the door my subroom walks to as my pipe end says it (-1 none); may my seat walk now; did it walk lately (a path beats the tag)
      go() { return walkGo(); },
      walk(n, p) { return walkMay(n, p); },
      walked() { return io.now() - walkedAt <= WALKED_MS; },
      // SUB.13.6 THE WALK OUT: my seat link's number while I am a TURN seat (-1); my pc to pid rides TURN (a link of mine off its direct path);
      // a knocker said "you alone"; walkOut(): the grant my seat founds its door with, once; walkJoin(): the door the TURN seat I
      // referred to founded ({ pid, r }, once); walkRefused(): the knockers to hold (tag 14), once
      seatNumber() { const L = seatL(); return L ? pipeNo(L.l) : -1; },
      // SUB.13.11 D3: my link to pid joins my room to a room of that one person (a seat link: that person walked in; a pipe: its end names
      // its side's Section 1 as that person alone)
      farOne(pid) { const L = links.get(pid); if (!L || L.sb || L.state !== 'up') return false; if (L.in === L.far) return true; return L.in == null && Array.isArray(L.farS1) && L.farS1.length === 1 && L.farS1[0] === pid; },
      relayed(pid) { const L = links.get(pid); return !!L && L.state !== 'closed' && !L.direct; },
      alone(pid) { sub13Alone(pid); },
      shutDebts() { return Array.from(shutDebt, ([r, D]) => ({ r, far: D.far, now: D.now, n: D.n })); },   /* SUB.13.13: the numbers I owe the service a word for */
      walkOut() { const o = wo.out; wo.out = null; return o; },
      walkJoin() { const o = wo.join; wo.join = null; return o; },
      walkRefused() { const o = wo.refuse; wo.refuse = []; return o; },
      // SUB.13.6: my seat walked out of pid's door on my link to it lately: my goodbye to that door crosses this one link (bridgeHolds)
      outTo(pid) { return !!pid && pid === wo.outFar && io.now() - walkOutAt <= WALKED_MS; },
      knocked(pid) {   // SUB.10.4: my link's far end knocked my door (meeting.js, its own channel)
        const L = links.get(pid); if (!L || L.state === 'closed' || L.in != null) return;
        // SUB.13.2: a pipe up on its TURN path whose far end knocks my door walks IN on it (its 'e' may still be on the way): I hold its seat link
        if (L.state === 'up' && !L.sb && !L.direct && L.farPid && pipeNo(L.l) > 0 && pipeNo(L.l) !== (io.sub ? io.sub() : 0)) { L.in = L.far; L.go = null; L.wk = null; log('sub-walk held ' + L.l + ': ' + short(L.far) + ' knocked my door on it, my link to it is its seat link'); io.changed(L.far); return; }
        close(L, 'samedoor', true);
      },
      dropWalkXForTest(on) { dropWalkX = !!on; return dropWalkX; },   // DEBUG only (meeting.js gates it)
      // TURN.5.3: the probe of a cut (0 no answer yet or none, 1 a path, 2 answered and no path)
      cut(pid) { return cutProbe(pid, io.now()); },
      // SUB.2.5: the seat is about to found on silence, or the relay said the meeting lives behind other doors: is its ask
      // refused (the wait still running)? A newcomer's seat is then held: it founds nothing and knocks again. was: my seat
      // has sat in this meeting: its founding attempt founds as 0.9.25, and the first one after a refusal does so whatever
      // the wait (the refusal is the answer, once). Not refused: the ask is open or goes out now
      held(was) { if (sub.ans) { sub.ans = false; if (was) return true; } if (sub.looking) return true;   /* SUB.2.5.1: my look is out: still held */ const o = sub.out; return !!(o && o.refused && io.now() < o.retryAt); },
      // The pipes this page holds an end of, for the media plane: the far end's peer id and subroom, the pipe, who opened it.
      pipeEnds() { const out = []; for (const L of links.values()) if (L.farPid) out.push({ peer: L.far, sub: L.farR, pipe: L.l, opener: !!L.opener, video: !!L.video, up: L.state === 'up', standby: !!L.sb, direct: !!L.direct, in: L.in != null, seat: L.in === io.me() }); return out; },
      // SUB.13 the seat link: a link whose one end walked into the other's door (either end); my holder (I am the TURN seat; up on TURN
      // and my own pc to it reads up: the sim's fabricSeatHolder); the TURN seats I hold (fabricSeatPeers)
      seatLink(pid) { const L = links.get(pid); return !!L && L.in != null && L.state !== 'closed'; },
      // SUB.13.2.4: a thin seat link (a free link has room for one sound stream each way)
      oneSound(pid) { const L = links.get(pid); return !!L && L.in != null && L.state !== 'closed' && !L.video; },
      // SUB.13.2 ONE PC, ONE SENDER, TWO SIDES: over a seat link each end sends the other its mix until the far end says on the link
      // that it hears my own stream ('e' b 5, said again until it echoes b 6); the play side lets the mix go when the far person's
      // own voice flows here (the page's rule). hearOwn: I hear pid's own stream now, tell it. ownHeard: pid hears mine.
      hearOwn(pid) { const L = links.get(pid); if (!L || L.sb || L.in == null || L.state !== 'up') return; ownSync(L); if (L.hearOwn) return; L.hearOwn = true; L.hearN = 1; L.hearSaidAt = io.now(); log('sub-seat ' + L.l + ': I hear ' + short(L.far) + "'s own stream"); tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 5 }); },
      // SUB.13.14: the friend that takes my seat link's pair (null: none), and my word that its carried leg is here (the page says it once the carried media flows)
      seatFree(pid) { const L = links.get(pid); return L ? seatFree(L) : null; },
      unfriended(pid) { return unfriended(pid); },   // SUB.13.14.5: the freed seat link's friend is gone: asked again at once
      carryHere(pid) { const L = links.get(pid); if (!L || !seatFree(L)) return false; if (L.carryMine) return true; L.carryMine = true; L.carryN = 1; L.carrySaidAt = io.now(); log('sub-seat ' + L.l + ': the media a friend carries reaches me from ' + short(L.far)); tvSend(L.far, { k: 'tv', q: 'e', l: L.l, b: 7 }); return true; },
      ownHeard(pid) { const L = links.get(pid); return !!L && L.in != null && L.ownIn === L.in && !!L.ownHeard; },
      hearsOwn(pid) { const L = links.get(pid); return !!L && L.in != null && L.ownIn === L.in && !!L.hearOwn; },   // I said I hear pid's own voice (latched for this seat)
      // DEBUG test hook (lab only, TVCHURN2): the seat-link facts the probe samples; read by meeting.js pipeProbeForTest
      linkInfoForTest(pid) { const L = links.get(pid); return L ? { l: L.l, st: L.state, dir: !!L.direct, in: L.in != null, seat: L.in === io.me(), sb: !!L.sb, hearOwn: !!L.hearOwn, hearEcho: !!L.hearEcho, ownHeard: !!L.ownHeard, hearN: L.hearN, carryMine: !!L.carryMine, carryEcho: !!L.carryEcho, carryFar: !!L.carryFar, cred: !!L.cred, mine: !!L.mine, upAt: L.upAt } : null; },
      seatHolder() { for (const L of links.values()) if (L.in === io.me() && !L.sb && L.state === 'up' && !L.direct && io.pcUp(L.far)) return L.far; return null; },
      // SUB.13.2: the holder my seat rides while it holds no cell: my seat link is up on any path (TURN or direct) and my own pc to it
      // reads up (the sim's sub13Rider): until my placement lands, my sound and my holder's mix keep riding that pc
      ridePeer() { for (const L of links.values()) if (L.in === io.me() && !L.sb && L.state === 'up' && io.pcUp(L.far)) return L.far; return null; },
      seatPeers() { const out = []; for (const L of links.values()) if (L.in != null && L.in === L.far && !L.sb && L.state === 'up' && !L.direct) out.push(L.far); return out; },
      standby(pid) { const L = links.get(pid); return !!L && L.sb; },   // a warm standby: keep-alives only, nothing rides it
      videoBlocked(pid) { const L = links.get(pid); return !!L && (L.sb || !L.video || L.busy); },
      // TURN.13: the step my video takes on this link ({ maxBitrate, scale, fps }), null when nothing limits it.
      videoStep(pid) { const L = links.get(pid); return L && L.video && L.thr && L.thr.step >= 0 ? L.thr : null; },
      // TURN.13: the rate each audio sender of the link takes while it is starved (bits a second), or 0: its full rate
      voiceCap(pid) { const L = links.get(pid); return L && L.state === 'up' && L.voiceLow > 0 ? L.voiceLow : 0; },
      // TURN.23: a free link (no vouch: the free pool's byte cap is on it) from its ask on, at BOTH ends; a warm standby too.
      // The answering end never dials: it waits in 'ask'/'swap' until its pc is up, and the opener's offer it is handed then
      // is what sets ITS encoder (a thin() of 'dial'/'up' only left the answerer's sound at 50 packets a second when muted).
      // A direct pipe carries video (setDirect), so it is never thin.
      thin(pid) { const L = links.get(pid); return !!L && L.state !== 'closed' && !L.video; },
      turnRides(pid) { const L = links.get(pid); return !!L && L.state !== 'closed' && !L.direct; },   // PAIDSOUND: the pair rides a TURN server (its video gets steps)
      busy(pid) { const L = links.get(pid); return !!L && L.busy; },
      farBusy(pid) { const L = links.get(pid); return !!L && L.video && L.farBusy; },
      // the pcs that run through TURN (the page watches their path, server and capacity)
      turnPcs() { const out = []; for (const L of links.values()) if (L.state === 'up' && !L.direct) out.push(L.far); return out; },
      // TURN.7.2: the pcs that have looked (the page reads which candidate each sends from: onLocal), on TURN or direct in place
      lookPcs() { const out = []; for (const L of links.values()) if (L.state === 'up' && L.look && !L.web) out.push(L.far); return out; },
      lookMs: THROTTLE_LOOK_MS,
      video(pid) { const L = links.get(pid); return !!L && L.video; },
      // SUB.4 pipe holders: may a second picture (my camera beside the composite) ride this link? Only on a measured estimate
      // that leaves room for two pictures at the law's minimum (TURN_VIDEO_MIN_BYTES) over everything else (TURN_BASE_BYTES):
      // under a paid server's cap the camera sat at the browser's floor beside the composite and the voice was lost (capstep).
      camRoom(pid) { const L = links.get(pid); if (L && L.direct) return L.state === 'up' && !L.sb; if (!L || !L.video || L.busy || !(L.cap > 0)) return false; const K = meshConsts().consts, perS = 1000 / tick; return L.cap - K.TURN_BASE_BYTES * perS * 8 >= 2 * K.TURN_VIDEO_MIN_BYTES * perS * 8; },
      close(pid, why) { const L = links.get(pid); if (L) close(L, why || 'closed'); },
      stopAll(why) { for (const L of Array.from(links.values())) close(L, why || 'stop', true); },
      webMoved,
      dump() {
        const out = [];
        for (const L of links.values()) out.push({ far: L.far, l: L.l, opener: L.opener, state: L.state, client: L.client, farDev: L.farDev, farBlocked: L.farBlocked,
          mine: !!L.mine, peer: !!L.peer, readyMe: L.readyMe, readyFar: L.readyFar, cred: L.cred ? L.cred.state() : null, credRefusal: L.cred ? L.cred.refusal() : null,
          pool: L.paidMe ? 'paid' : 'free', paid: L.paid ? L.paid.state() : null, paidRefusal: L.paid ? L.paid.refusal() : null, paidFar: L.paidFar,
          vouched: L.vouched, video: L.video, upAt: L.upAt, side: L.side.length, web: L.web, webHost: L.webHost || null, webMoves: L.webMvN || 0,
          step: L.thr ? L.thr.step : null, cap: L.cap || null, busy: L.busy, farBusy: L.farBusy, standbyN: L.standbyN, lastSwitchMs: L.lastSwitchMs || null, direct: !!L.direct, sb: !!L.sb, sbUp: !!L.sbUp, probes: L.pr ? L.pr.n : 0, probeX: L.pr ? L.pr.x : 0, look: !!L.look, looks: L.lookN, inPlace: !!L.inPlace, mineRelay: L.mineRelay, farRelay: L.farRelay });
        const now = io.now();
        return { links: out, sub: { st: sub.st, out: sub.out, list: sub.list.slice(), retryAt: sub.retryAt, found: sub.found, asker: sub.asker || null, repipe: !!sub.repipe, letGo: sub.letGo ? sub.letGo.r : 0, lastWhy: sub.lastWhy || '', mult: sub.w.at < 0 || sub.w.sees !== sub.sees ? 1 : Math.min(RETRY_MAX_X, sub.w.x * 2), x: sub.w.x,
          waitMs: Math.max(0, sub.retryAt - now), pipeWaitMs: Math.max(0, (sub.pipeRetryAt || 0) - now), doorLost: !!(io.doorLost && io.doorLost()), rg: { want: !!rg.want, st: rg.st, net: !!rg.net, out: !!rg.out, waitMs: Math.max(0, (rg.retryAt || 0) - now) } } };
      },
    };
  }

  // SUB.9 WHAT CROSSES A SUBROOM BRIDGE (Nathan 11-15). Every TURN link joins two subrooms (two offices, or a blocked seat
  // that is a subroom of one), and each subroom runs its own mesh: its upkeep stays home. bridgeHolds(msg) -> true: the
  // frame never goes on a bridge's channel.
  //   UPKEEP (held): a seat frame (MW2) other than the PIPE fold (the far end drops it anyway, SUB.1), section-scoped gossip
  //     (GSPS: the section flood of the status beat among them).
  //     (One exception, at the page: a TURN seat that walks out of its holder's door (SUB.13.6) says its goodbye on the link that is
  //     a pipe again from that tick: its own LEAVE crosses that one link for WALKED_MS (turnLinks.outTo); it carries the holder's door.)
  //   CONTENT (crosses, once per event): room-wide gossip (chat, transcript lines, TURN facts, subscriptions, goodbyes), who
  //     is talking (vtalk), the PIPE fold (the far roster, hands, Stage, talk), the sound announce (mx) and media. Once: a
  //     bridge gets no refan copy and no backlog replay (js/mesh/page/layer.js).
  //   LINK (crosses): the link's own words (tv: handshake, standby, the SUB.8 direct-path probe list), its own
  //     connection's upkeep (renegotiation, ICE, channel auth), and each end's own status beat (SUB.9.3, Nathan 11-19: a TURN
  //     link is an ordinary mesh link, free TURN carries everything but video): mute, camera, hand, name cross as on any
  //     link (the sim's beat rides every open link, the pipe's too), in the bridge form (bridgeForm).
  //   THIRD-SEAT SIGNALLING (held, SUB.9.2): a friend-hop ask for a seat of the far subroom and what it forwards (fsig, fhi,
  //     fmesh) and the carry it sets up (relay-req and its answers). Seats of two subrooms never pair over a bridge: SUB.1
  //     drops their frames, and SUB.8's direct-path probe dials over the relay (pk42 on the tip: 60-80 KB of fsig on a
  //     pipe, the far office's seats asking the link end to carry them, static).
  // A frame of no class named here crosses (a new kind is content until a law says otherwise).
  const THIRD_SEAT = new Set(['fsig', 'fhi', 'fmesh', 'relay-req', 'relay-no', 'relay-stream', 'relay-stop', 'relay-end']);
  function bridgeHolds(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (THIRD_SEAT.has(msg.k)) return true;
    if (msg.k === 'mesh') { const m = msg.m || {}, t = m.t === 'MW2' && m.f ? m.f.t : m.t; return m.t === 'GSPS' || (m.t === 'MW2' && t !== 'PIPE'); }
    return false;
  }
  // SUB.9.3 THE BRIDGE FORM OF A STATUS BEAT: the beat as it is, without the words that serve my own subroom only: the
  // friend-hop words (conns, tc, nat, nt, cls, ft: who I hold and my networks, read only to ask a carrier for a peer of
  // my own subroom, SUB.9.2) and the room's moderation table (mod, modw: room gossip carries it across once a change).
  // Any other frame goes as it is. The far end takes the beat as any link's; status is section-scoped, so it goes no further.
  const STATUS_HOME = ['conns', 'tc', 'nat', 'nt', 'cls', 'ft', 'mod', 'modw'];
  function bridgeForm(msg) {
    if (!msg || msg.k !== 'sig' || !msg.msg || msg.msg.kind !== 'status') return msg;
    const m = Object.assign({}, msg.msg); for (const k of STATUS_HOME) delete m[k];
    return Object.assign({}, msg, { msg: m });
  }

  // TURN.23 THE THIN FREE LINK. An unvouched TURN link rides the free pool, whose server passes a fixed number of wire
  // bytes a second each way and drops the rest, counting every packet's whole size. What fills a link is rarely the sound
  // itself: it is packets (every audio stream is 50 packets a second, sound or none, each with 60-70 bytes of framing)
  // and whole session descriptions sent again at every renegotiation. Two rules, each at the one place every such byte
  // passes (the sound keeps its rate: a sum of voices needs it, AUX_AUDIO_BPS):
  //   .1 SILENCE SENDS NO SOUND PACKETS: every audio stream I send on a free link is encoded with Opus DTX (dtxSdp on the
  //      description the far end gave me: its `usedtx=1` is what tells MY encoder), so a muted or quiet side sends a
  //      comfort-noise packet every 400 ms instead of 50 packets a second. Nothing is asked of the far end: an older
  //      page on the far side keeps sending as it did, and what I send it is plain Opus it already decodes.
  //   .2 A RENEGOTIATION SENDS EACH LINE ONCE: a description is a list of sections that repeat each other line for line
  //      (a dozen m-lines, tens of KB). rzPack sends the distinct lines once and each section as numbers; rzOpen gives
  //      the exact text back. A page says it reads the packed form with `rz: 1` on the plain roffer/ranswer it sends, and
  //      a packed frame says so by itself; a far end that never says it (an older page) is sent plain descriptions.
  //      ...AND ONLY WHAT CHANGED (0.9.28, ONEROOM10): the coturn of the free pool drops every byte past its cap in a second,
  //      the voice with it, and a packed description was still 10-20 KB (an ICE restart's, sent plain, 20 KB). Each end of a
  //      channel keeps the last descriptions it sent and received on it, named by rzHash; every packed frame says which of
  //      mine the far end holds last (`h`), and once it has said so, what I send is the difference from that one (`b`):
  //      runs of its lines, and the new lines once (a few hundred bytes for a renegotiation, an ICE restart included,
  //      which then goes packed too, t:'s'). The text that comes out is checked against its name (`z`); a far end that
  //      cannot open one says so (t:'m') and is sent the whole description again. A page that never says `h` (an older
  //      one) is sent what it was sent before. The state lives and dies with the channel (both ends' state is per channel).
  // dtxSdp(sdp) -> the same description with usedtx=1 on every Opus format of every audio section (a string in, a string out)
  function dtxSdp(sdp) {
    if (typeof sdp !== 'string' || sdp.indexOf('m=audio') < 0) return sdp;
    const nl = sdp.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
    return sdp.split(/(?=^m=)/m).map((sec) => {
      if (sec.indexOf('m=audio') !== 0) return sec;
      const pts = new Set(); let m; const re = /^a=rtpmap:(\d+) opus\//gmi; while ((m = re.exec(sec))) pts.add(m[1]);
      if (!pts.size) return sec;
      const lines = sec.split(nl), seen = new Set();
      for (let i = 0; i < lines.length; i++) {
        const f = /^a=fmtp:(\d+) (.*)$/.exec(lines[i]); if (!f || !pts.has(f[1])) continue;
        seen.add(f[1]);
        if (/(^|;)\s*usedtx=1\s*(;|$)/.test(f[2])) continue;
        const rest = f[2].split(';').map((x) => x.trim()).filter((x) => x && !/^usedtx=/.test(x));
        rest.push('usedtx=1'); lines[i] = 'a=fmtp:' + f[1] + ' ' + rest.join(';');
      }
      for (const pt of pts) if (!seen.has(pt)) {   // an Opus format with no parameters line: it gets one, after its rtpmap
        const at = lines.findIndex((l) => new RegExp('^a=rtpmap:' + pt + ' ', 'i').test(l)); if (at >= 0) lines.splice(at + 1, 0, 'a=fmtp:' + pt + ' usedtx=1');
      }
      return lines.join(nl);
    }).join('');
  }
  // rzPack(msg) -> { k:'rz', t:'o'|'a', y:<description type>, oid?, d:[distinct lines], s:[line numbers] } for a roffer or
  // ranswer, or null when msg is neither or its description is no text. rzOpen(frame) -> the roffer/ranswer, or null.
  // Exact: rzOpen(rzPack(m)).sdp.sdp === m.sdp.sdp, byte for byte (line ends and a missing last line end included).
  const RZ_MAX_LINES = 20000;
  // The most text a packed frame may open to (a real description is 10-40 KB): the bound is on what it OPENS to, not on the
  // lines, since one 20 KB line named 20000 times is a 60 KB frame that would open to 400 MB. A description over it goes plain.
  const RZ_MAX_CHARS = 256 * 1024;
  function rzPack(msg) {
    if (!msg || (msg.k !== 'roffer' && msg.k !== 'ranswer') || !msg.sdp || typeof msg.sdp.sdp !== 'string' || typeof msg.sdp.type !== 'string') return null;
    for (const k of Object.keys(msg)) if (k !== 'k' && k !== 'sdp' && k !== 'oid' && k !== 'rz') return null;   // a field this form does not carry: the plain frame goes
    const text = msg.sdp.sdp, crlf = text.indexOf('\r\n') >= 0;
    if (text.length > RZ_MAX_CHARS) return null;   // the far end would refuse to open it: the plain frame goes
    if (crlf && /(^|[^\r])\n/.test(text)) return null;   // mixed line ends: not worth a form of their own
    const lines = text.split(crlf ? '\r\n' : '\n');
    if (lines.length > RZ_MAX_LINES) return null;
    const at = new Map(), d = [], s = [];
    for (const l of lines) { let i = at.get(l); if (i === undefined) { i = d.length; d.push(l); at.set(l, i); } s.push(i); }
    const out = { k: 'rz', t: msg.k === 'roffer' ? 'o' : 'a', y: msg.sdp.type, n: crlf ? 1 : 0, d, s };
    if (msg.oid != null) out.oid = msg.oid;
    return out;
  }
  // rzOpen(frame, held?, own?) -> the roffer/ranswer (or, t:'s', the sig) it was made from, or null. held(name) -> the text of
  // a description this end received by that name, own(name) -> one it sent (rzRecv's): a frame made as a difference opens
  // only against them (`b` theirs, as I hold it; `r` mine, as they hold it).
  function rzOpen(m, held, own) {
    if (!m || m.k !== 'rz' || (m.t !== 'o' && m.t !== 'a' && m.t !== 's') || typeof m.y !== 'string' || !Array.isArray(m.d) || !Array.isArray(m.s) || m.s.length > RZ_MAX_LINES || m.d.length > RZ_MAX_LINES) return null;
    if (m.t === 's' && !(m.g && typeof m.g === 'object' && !Array.isArray(m.g) && (m.g.kind === 'offer' || m.g.kind === 'answer') && !('sdp' in m.g))) return null;
    let B = [];
    for (const [nm, get] of [[m.b, held], [m.r, own]]) {
      if (nm == null) continue;
      const bt = typeof get === 'function' ? get(nm) : null; if (typeof bt !== 'string') return null;
      B = B.concat(rzLines(bt));
    }
    const lines = [], nb = B.length;
    let size = 0;   // the text made so far (each line and its line end): over RZ_MAX_CHARS the frame opens to nothing
    const put = (l) => { size += l.length + 2; if (size > RZ_MAX_CHARS + 2) return false; lines.push(l); return true; };
    const at = (j) => (j < nb ? B[j] : j - nb < lines.length ? lines[j - nb] : undefined);   // the base, then what is made so far
    for (const i of m.s) {
      if (Number.isInteger(i) && i >= 0) { if (i >= m.d.length || typeof m.d[i] !== 'string' || !put(m.d[i])) return null; }
      else if (Number.isInteger(i) && i < 0) { const l = at(-i - 1); if (l === undefined || !put(l)) return null; }
      else if (Array.isArray(i) && i.length === 2 && Number.isInteger(i[0]) && Number.isInteger(i[1]) && i[0] >= 0 && i[1] > 0 && i[1] <= RZ_MAX_LINES) { for (let j = i[0]; j < i[0] + i[1]; j++) { const l = at(j); if (l === undefined || !put(l)) return null; } }
      else return null;
      if (lines.length > RZ_MAX_LINES) return null;
    }
    const text = lines.join(m.n ? '\r\n' : '\n');
    if (m.z != null && rzHash(text) !== m.z) return null;
    const desc = { type: m.y, sdp: text };
    if (m.t === 's') return { k: 'sig', msg: Object.assign({}, m.g, { sdp: desc }) };
    const out = { k: m.t === 'o' ? 'roffer' : 'ranswer', sdp: desc };
    if (m.oid != null) out.oid = m.oid;
    return out;
  }
  // rzHash(text) -> the name of a description's text on a channel (FNV-1a and the length; checked again on every opening)
  function rzHash(t) { return fnv(t).toString(36) + '.' + t.length.toString(36); }
  const rzLines = (t) => t.split(t.indexOf('\r\n') >= 0 ? '\r\n' : '\n');
  // rzDesc(msg) -> the description a channel frame carries ({ type, sdp } with a text sdp), or null: a roffer/ranswer, or a
  // sig offer/answer (an ICE restart or a dial on the pair's own channel).
  function rzDesc(msg) {
    if (!msg) return null;
    const d = msg.k === 'roffer' || msg.k === 'ranswer' ? msg.sdp : msg.k === 'sig' && msg.msg && (msg.msg.kind === 'offer' || msg.msg.kind === 'answer') ? msg.msg.sdp : null;
    return d && typeof d.sdp === 'string' && typeof d.type === 'string' ? d : null;
  }
  // rzDiff(lines, base lines) -> { d, s }: the new lines in order, each run found earlier as [from, count] (one line as
  // -(from + 1)), where from counts along the base and then the new lines already made (a description repeats itself
  // section by section, so a new section is mostly a run of an earlier one); any other line is its place in d (once each).
  // The base is what both ends hold: my last description the far end said it holds (b), then its own last one I hold (r:
  // an answer is mostly the offer's lines, and the first section of a kind one end sends is mostly what the other sent).
  const RZ_CANDS = 32;
  function rzDiff(lines, B) {
    const nb = B.length, at = new Map();
    const note = (l, j) => { let a = at.get(l); if (!a) at.set(l, (a = [])); if (a.length < RZ_CANDS) a.push(j); };
    for (let j = 0; j < nb; j++) note(B[j], j);
    const line = (j) => (j < nb ? B[j] : lines[j - nb]);
    const dAt = new Map(), d = [], s = [];
    for (let i = 0; i < lines.length;) {
      const c = at.get(lines[i]);
      let bj = -1, bn = 0;
      if (c) for (const j of c) { let n = 0; while (i + n < lines.length && line(j + n) === lines[i + n]) n++; if (n > bn) { bn = n; bj = j; } }
      if (!bn) { let k = dAt.get(lines[i]); if (k === undefined) { k = d.length; d.push(lines[i]); dAt.set(lines[i], k); } s.push(k); bn = 1; }
      else s.push(bn === 1 ? -bj - 1 : [bj, bn]);
      for (let t = 0; t < bn; t++) note(lines[i + t], nb + i + t);
      i += bn;
    }
    return { d, s };
  }
  // THE CHANNEL'S END (TURN.23.2): rzSend on every frame dcSend puts on a pair's channel, rzRecv on every frame it brings.
  // State on the channel object: out/inn = the last RZ_KEEP descriptions sent / received there by name, held = the name of
  // mine the far end said it holds last, dz = the far end reads differences.
  const RZ_KEEP = 6;
  function rzState(dc) { return dc.__rz || (dc.__rz = { out: new Map(), inn: new Map(), held: null, dz: false, bare: false }); }
  function rzKeep(map, k, v) { map.delete(k); map.set(k, v); while (map.size > RZ_KEEP) map.delete(map.keys().next().value); }
  function rzLast(map) { let k = null; for (const x of map.keys()) k = x; return k; }
  // rzSend(dc, msg, rzOk) -> the frame to send for msg (msg itself when it carries no description). rzOk: the far end said
  // it reads the packed form.
  function rzSend(dc, msg, rzOk) {
    const desc = rzDesc(msg); if (!desc || !dc) return msg;
    const st = rzState(dc), text = desc.sdp, name = rzHash(text);
    rzKeep(st.out, name, { text, msg });
    if (!rzOk) return msg.k === 'sig' ? msg : Object.assign({}, msg, { rz: 1 });
    if (msg.k === 'sig' && !st.dz) return msg;   // a far end that reads no differences is sent the sig as it always was
    let z;
    if (!st.dz) { z = rzPack(msg); if (!z) return msg; z.h = rzLast(st.inn) || ''; return z; }   // the far end reads lines once, not runs
    const crlf = text.indexOf('\r\n') >= 0; if (crlf && /(^|[^\r])\n/.test(text)) return msg;   // mixed line ends: the plain frame goes
    if (msg.k === 'sig') {
      for (const k of Object.keys(msg)) if (k !== 'k' && k !== 'msg') return msg;
      const g = Object.assign({}, msg.msg); delete g.sdp;
      z = { k: 'rz', t: 's', y: desc.type, n: crlf ? 1 : 0, g };
    } else {
      for (const k of Object.keys(msg)) if (k !== 'k' && k !== 'sdp' && k !== 'oid' && k !== 'rz') return msg;
      z = { k: 'rz', t: msg.k === 'roffer' ? 'o' : 'a', y: desc.type, n: crlf ? 1 : 0 };
      if (msg.oid != null) z.oid = msg.oid;
    }
    const lines = text.split(crlf ? '\r\n' : '\n');
    if (lines.length > RZ_MAX_LINES || text.length > RZ_MAX_CHARS) return msg;   // the far end would refuse to open it
    const base = !st.bare && st.held != null ? st.out.get(st.held) : null, rn = st.bare ? null : rzLast(st.inn);
    st.bare = false;   // (once after a miss: a frame that leans on nothing)
    const df = rzDiff(lines, (base ? rzLines(base.text) : []).concat(rn ? rzLines(st.inn.get(rn)) : []));
    z.d = df.d; z.s = df.s; if (base) z.b = st.held; if (rn) z.r = rn; z.z = name; z.h = rzLast(st.inn) || '';
    return z;
  }
  // rzRecv(dc, m) -> { m: the frame as it was made (null: nothing to hand on), rz: the far end reads the packed form,
  // back: a frame to send the far end (it could not be opened: send it whole), again: a frame of mine to send again }
  function rzRecv(dc, m) {
    if (!m) return { m };
    const st = dc ? rzState(dc) : null;
    if (m.k === 'rz') {
      if (m.t === 'm') {   // the far end could not open the difference named z: it is sent whole (if it is still my last)
        if (!st) return { m: null };
        st.held = null; st.bare = true; const e = typeof m.z === 'string' ? st.out.get(m.z) : null;
        return { m: null, again: e && rzLast(st.out) === m.z ? e.msg : null };
      }
      if (st && typeof m.h === 'string') { st.dz = true; st.held = m.h || null; }
      const o = rzOpen(m, st ? (k) => st.inn.get(k) : null, st ? (k) => { const e = st.out.get(k); return e && e.text; } : null);
      if (!o) return { m: null, rz: true, back: (m.b != null || m.r != null) && typeof m.z === 'string' ? { k: 'rz', t: 'm', z: m.z } : null };
      if (st) { const t = (o.k === 'sig' ? o.msg.sdp : o.sdp).sdp; rzKeep(st.inn, rzHash(t), t); }
      return { m: o, rz: true };
    }
    const desc = rzDesc(m);
    if (desc && st) rzKeep(st.inn, rzHash(desc.sdp), desc.sdp);
    return { m, rz: m.rz === 1 && (m.k === 'roffer' || m.k === 'ranswer') };
  }
  // THE BYTE BUDGET OF ONE FREE LINK, each way, from the pool's cap (wire bytes a second): at rest (every mic muted) a
  // third of it; with every seat talking five sixths (one mix at AUX_AUDIO_BPS is 8 KB/s of sound and 3.5 of packet
  // framing, beside the rest load); a stream that carries silence sends at most silentPps packets a second. An Opus
  // stream sends one packet per 20 ms frame (50 a second) unless DTX holds it; under DTX Chromium sends about one packet
  // every 200 ms (4.7 to 5.6 a second, measured on muted links), so the line sits at a quarter of the frame rate: a DTX
  // stream is far under it and a stream sending silence frame by frame is far over it, whatever the jitter of either.
  // The room tests hold every free link to this, so a change that puts more on a free link shows there first.
  const OPUS_FRAMES_PS = 1000 / 20;
  function linkBudget(capBps) { const c = +capBps > 0 ? +capBps : 0; return { cap: c, rest: Math.floor(c / 3), talk: Math.floor(c * 5 / 6), silentPps: OPUS_FRAMES_PS / 4 }; }

  const api = {
    dtxSdp, rzPack, rzOpen, RZ_MAX_CHARS, rzHash, rzDiff, rzSend, rzRecv, linkBudget,
    DEFAULT_WORKER, WORKER_KEY, FETCH_TIMEOUT_MS, RETRY_BASE_MS, RETRY_MAX_MS, SIDE_MAX, STANDBY_SWITCH_MS, THROTTLE_LOOK_MS, THROTTLE_UP_MS,
    THROTTLE_STEPS, SCREEN_STEPS, THROTTLE_LOSS, throttlePlan, throttleNext, stepOf, voiceLow,
    retryDelayMs, renewInMs, linkPhase, parseIce, hasTurnServer, webHostOk, workerBase, askIce, askSub, createCredentials,
    vouchToken, vouchParts, tvOk, TV_KEYS, bridgeHolds, bridgeForm, linkId, clientEnd, pausedBy, stripPaused, vouchRank, vouchPlan, vouchPayers, budgetTicket, poolUse, subsPresent, createLinks,
  };
  GifOS.meetTurn = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
