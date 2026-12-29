/*
 * runtime.js — The GifOS runtime library (runs in the app tab, run.html).
 *
 * Modes, all behind one app-facing API (window.gifos = { db(), fetch(), save() }):
 *   - standalone/host : boot(mountEl, fileId) runs a local App GIF with a local
 *                       DB persisted to the desktop icon. becomeHost() keeps the
 *                       icon's stored session id (so reopening the icon resumes
 *                       the SAME share link) and, unless the manifest sets
 *                       capabilities.multiplayer to false, serves the
 *                       authoritative DB over the room's mesh (attachStageBus).
 *                       No relay session.
 *   - client          : mounts from the room's mesh (bootClientBus): the App GIF
 *                       and the owner-signed state arrive over the mesh, never
 *                       over the relay.
 *
 * First run of a GIF with embedded .state/db.json hydrates the icon's DB from
 * the GIF, so dropping a snapshot GIF resumes exactly where it was saved.
 *
 * Attaches to `GifOS.runtime`.
 * Layer: Core.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  // A published page loads its last scripts after the app has started (the after bundle, GifOS.after in js/core/host.js:
  // payments, the installer, the camera studio on run.html). An app's ask that needs one of them waits for it and asks
  // for it at once (`what` names the wait), so the ask is answered as on a page that had it from the start; when nothing
  // is coming (the repo page, the bundle has run, a host with no page) it answers at once with what is here.
  function afterLib(name, what) {
    const have = () => GifOS[name] || null;
    const w = !have() && GifOS.after ? GifOS.after(null, what) : null;
    return w ? w.then(have, have) : Promise.resolve(have());
  }
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  const NAME_MAX = () => (GifOS.link || root.GifOSLink || (typeof require === 'function' ? require('./core/link.js') : null)).NAME_MAX;   // THE ONE SCREEN-NAME CAP (js/core/link.js)
  const gif = GifOS.gif;
  const store = GifOS.store;

  // The runtime's own words (i18n/<locale>/runtime.json): the sheets it raises,
  // the capture indicator, the busy pill and the launch splash. RT_READY settles
  // once the catalog is in; boot() waits on it, so a sheet never paints a key.
  const T = (k, p) => (GifOS.i18n ? GifOS.i18n.t(k, p) : k);
  const RT_READY = (GifOS.i18n && GifOS.i18n.load) ? Promise.resolve(GifOS.i18n.load('runtime')).catch(() => null) : Promise.resolve();

  const MIME = {
    html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript',
    css: 'text/css', json: 'application/json', txt: 'text/plain', md: 'text/markdown',
    markdown: 'text/markdown', svg: 'image/svg+xml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', ico: 'image/x-icon', wav: 'audio/wav', mp3: 'audio/mpeg',
  };
  const ext = (p) => (p.split('.').pop() || '').toLowerCase();
  const mimeOf = (p) => MIME[ext(p)] || 'application/octet-stream';
  const dataUrl = (path, bytes) => 'data:' + mimeOf(path) + ';base64,' + gif.b64encode(bytes);
  const norm = (p) => p.replace(/^\.?\//, '');

  function relayUrl() {
    try { return (root.GIFOS_storedRelay ? root.GIFOS_storedRelay() : localStorage.getItem('gifos_relay')) || root.GIFOS_RELAY || ''; }   // js/relay-config.js: on gifos.app only an address Settings wrote
    catch (e) { return root.GIFOS_RELAY || ''; }
  }

  // ---- friendly invite links ------------------------------------------------
  // One short code is the whole capability — but the relay only ever sees
  // SHA-256 DERIVATIONS of it (session id, join token); the end-to-end key
  // derives from the same code and is sent nowhere. See gifos-net.js
  // ("derive, don't send"). Ids/hashes come from the shared net fabric.
  const net = GifOS.net;
  const shortCode = net.shortCode;
  const randHex = net.randHex;
  const sha256hex = net.sha256hex;
  // SHA-256 of BYTES (net.sha256hex hashes a string); app-owner's verifier
  // binding hashes the raw public key, so the owned-link mint must too.
  const sha256hexOfBytes = (u8) => root.crypto.subtle.digest('SHA-256', u8).then((d) => GifOS.std.hex(new Uint8Array(d)));

  // ---- owner-authority for app-state on the mesh ----------------------------
  // App-state rides the meeting mesh's Stage DATA lane (GifOS.meetStageData),
  // NOT a second relay session. The OWNER signs canonical snap/delta frames;
  // every participant verifies against the owner pubkey (site/js/app-owner.js).
  // No page bundles that module in a <script> tag; appOwnerLib injects it on
  // demand the first time owner-authority is needed (and caches it), so runtime.js
  // never requires an HTML edit to function.
  // Anchor the on-demand load to THIS script's own URL, captured now — at
  // static-load time, before anything runs. The page that hosts app-state
  // rewrites its address after boot (run.html → the pretty /meet/<room> form for
  // a meeting, /join/<…> for an app room, via history.replaceState), moving the
  // base URL; a bare relative 'js/app-owner.js' then resolves to
  // /meet/js/app-owner.js (or /join/js/…) and 404s, the signer never builds,
  // and the shared app tears straight back down (~1s after it mounts). runtime.js
  // is always a sibling of app-owner.js, so resolving against our own src is
  // correct in every deploy — subpath, pretty URL, or bare /run.html.
  const _selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  let _appOwnerP = null;
  function appOwnerLib() {
    const G = root.GifOS || {};
    if (G.appOwner) return Promise.resolve(G.appOwner);
    if (_appOwnerP) return _appOwnerP;
    _appOwnerP = new Promise((resolve, reject) => {
      if (typeof document === 'undefined') { reject(new Error('app-owner.js unavailable')); return; }
      const s = document.createElement('script');
      s.src = _selfSrc ? new URL('app-owner.js', _selfSrc).href : 'js/app-owner.js';
      s.onload = () => (root.GifOS && root.GifOS.appOwner) ? resolve(root.GifOS.appOwner) : reject(new Error('app-owner.js loaded but empty'));
      s.onerror = () => reject(new Error('failed to load app-owner.js'));
      document.head.appendChild(s);
    });
    return _appOwnerP;
  }
  // ---- gifos.room: the OS runs an app's multiplayer session ----------------
  // docs: llms.txt "Multiplayer: gifos.room". The engine (app-room.js) is pure; this is its plumbing: the person
  // key that names a person across reloads and re-shares, the owner side that feeds the engine the room's own
  // roster and people's signed requests and writes the session into the reserved collection, and the guest side
  // that sends requests and shows the owner's session.
  const ROOM_COL = '__room';
  let _roomLibP = null;
  function roomLib() {
    const G = root.GifOS || {};
    if (G.appRoom) return Promise.resolve(G.appRoom);
    if (_roomLibP) return _roomLibP;
    _roomLibP = new Promise((resolve, reject) => {
      if (typeof document === 'undefined') { reject(new Error('app-room.js unavailable')); return; }
      const s = document.createElement('script');
      s.src = _selfSrc ? new URL('app-room.js', _selfSrc).href : 'js/app-room.js';
      s.onload = () => (root.GifOS && root.GifOS.appRoom) ? resolve(root.GifOS.appRoom) : reject(new Error('app-room.js loaded but empty'));
      s.onerror = () => { _roomLibP = null; reject(new Error('failed to load app-room.js')); };
      document.head.appendChild(s);
    });
    return _roomLibP;
  }
  const hexBytes = (h) => { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; };
  // The room id is the first 16 hex of SHA-256 of a person key's public key: the same after a reload, in a new tab and
  // in a new room. The person key an app's room sees is that app's OWN: made from this browser's room seed and the app, so
  // two apps never see one key for the same person. `old` is the key one seed made for every app before; a session
  // saved under it is moved to the app's own key once (the owner's own seat here; a guest's seat by a proof signed
  // with the old key, makeRoomHost remote 'rekey').
  const _personP = new Map();
  function personKey(manifest) {
    const app = roomAppKey(manifest);
    if (_personP.has(app)) return _personP.get(app);
    const p = appOwnerLib().then((AO) => {
      let seed = null;
      try { seed = root.localStorage.getItem('gifos_room_seed'); } catch (e) {}
      if (!seed || !/^[0-9a-f]{64}$/.test(seed)) {
        const b = new Uint8Array(32); root.crypto.getRandomValues(b);
        seed = GifOS.std.hex(b);
        try { root.localStorage.setItem('gifos_room_seed', seed); } catch (e) {}
      }
      const keyOf = (sd) => AO.createSigner(sd).then((signer) => sha256hexOfBytes(hexBytes(signer.pkHex)).then((h) => ({ id: h.slice(0, 16), signer })));
      return sha256hex('gifos-room-app|' + seed + '|' + app).then((appSeed) => Promise.all([keyOf(appSeed), keyOf(seed)])).then(([mine, old]) => {
        let lastT = 0;
        // t: this browser's own clock, made strictly increasing; the owner keeps the last t per person, so a
        // copied request is never taken twice. It orders ONE sender's requests and dates nothing. The last one is kept
        // beside the seed: a clock set back between two loads must not start a person below what the owner has seen.
        const stamp = () => {
          let kept = 0; try { kept = Number(root.localStorage.getItem('gifos_room_t')); } catch (e) {}
          lastT = Math.max(Date.now(), lastT + 1, Number.isSafeInteger(kept) ? kept + 1 : 0);
          try { root.localStorage.setItem('gifos_room_t', String(lastT)); } catch (e) {}
          return lastT;
        };
        return { id: mine.id, signer: mine.signer, stamp, old };
      });
    });
    _personP.set(app, p); p.catch(() => _personP.delete(app));
    return p;
  }
  // A saved session with one person's key replaced by another (keys are 16 hex: they never occur inside other text).
  function rekeySession(saved, from, to) {
    if (!saved || !from || !to || from === to) return saved;
    try { const j = JSON.stringify(saved); return j.indexOf('"' + from + '"') < 0 ? saved : JSON.parse(j.split('"' + from + '"').join('"' + to + '"')); } catch (e) { return saved; }
  }
  function roomRoster(me, manifest) {
    const r = typeof root.__gifosRoom === 'function' ? root.__gifosRoom('roster', { k: me.id }) : null;
    if (r && r.on) return r;
    // Not in a room (an app run on its own): the person alone.
    return { on: false, kind: 'open', admin: false, me: '', people: [{ k: me.id, pid: '', name: (manifest && idShared(manifest) ? identity().name : '') || '', admin: false, here: 'here', me: true }] };
  }
  // The words for a refusal, from the engine's reason.
  const roomWhy = (AR, why) => { const key = 'runtime.room.' + why, t = T(key); return t && t !== key ? t : ((AR.WHY && AR.WHY[why]) || why); };
  // The app's moves collections are written only through gifos.room.move / newRound.
  // Requests are signed for the lane's sid under their own name: a person key must never meet the owner-key binding
  // an owned link's sid carries (a dot and a key hash), which only the owner's key can satisfy.
  const roomSid = (sid) => 'gifos-room|' + String(sid || '').replace(/\./g, '_');
  const roomMoves = (manifest) => (manifest && manifest.room && Array.isArray(manifest.room.moves)) ? manifest.room.moves.map(String) : [];

  // An admin's page shows each ask in one line the app cannot draw or fake: "Ana asks to play Connect Four.
  // Seat / Not now". The answer is the admin's own request (seat or deny), checked by the owner like any other.
  const tr = (key, fb, p) => { const t = T(key, p); if (t && t !== key) return t; let o = fb; for (const n in (p || {})) o = o.split('{' + n + '}').join(p[n]); return o; };
  function roomAskBar(v, appName, call) {
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('gifos-room-ask');
    const ask = v && v.host && v.asks && v.asks[0];
    if (!ask) { if (el) el.remove(); return; }
    if (el && el.dataset.who === ask.id) return;
    if (!el) {
      el = document.createElement('div'); el.id = 'gifos-room-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:calc(88px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:41;max-width:min(92vw,520px);background:#111a;backdrop-filter:blur(6px);color:#fff;border:1px solid #fff4;border-radius:14px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;font:15px/1.35 system-ui,sans-serif';
      document.body.appendChild(el);
    }
    el.dataset.who = ask.id; el.textContent = '';
    const t = document.createElement('span'); t.style.cssText = 'flex:1 1 220px';
    t.textContent = tr('runtime.room.asks', '{name} asks to play {app}.', { name: ask.name || '?', app: appName || 'this app' });
    const btn = (label, id, primary, q) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.textContent = label; b.style.cssText = 'min-height:44px;padding:8px 16px;border-radius:999px;border:1px solid #fff6;font:inherit;font-weight:700;cursor:pointer;' + (primary ? 'background:#fff;color:#111' : 'background:transparent;color:#fff'); b.onclick = () => { el.dataset.who = ''; call(q, null).catch(() => {}); }; return b; };
    el.append(t, btn(tr('runtime.room.seat', 'Seat'), 'gifos-room-seat', true, { op: 'seat', who: ask.id }), btn(tr('runtime.room.notNow', 'Not now'), 'gifos-room-deny', false, { op: 'deny', who: ask.id }));
  }

  // THE OWNER SIDE. db is the authoritative store; the session record lives in it.
  function makeRoomHost(manifest, db, AR, me) {
    const sp = AR.spec(manifest.room);
    let eng = null, frames = new Set(), lastView = '', ros = null, timer = null, sid = null;
    const lastT = new Map();
    // One sender's frames are judged in the order they arrive: a big move verifies slower than the small request after
    // it, and the later t would make the big one look copied (dropped). Senders do not wait on each other.
    const senderChain = new Map(); // pk -> the last frame's judgement
    const view = () => { const r = ros || roomRoster(me, manifest); return AR.view(sp, eng ? eng.session() : AR.fresh(sp), me.id, r.people, r.kind, !!r.admin && r.kind === 'admin'); };
    let api = null;
    const push = () => {
      const v = view(); const j = JSON.stringify(v);
      if (j === lastView) return; lastView = j;
      if (api) roomAskBar(v, manifest.name, api.call);
      frames.forEach((f) => { try { const w = f.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'room', state: v }, '*'); else frames.delete(f); } catch (e) {} });
    };
    const save = () => db.op('put', ROOM_COL, null, eng.session()).catch(() => {});
    // The meeting this share runs in, as this app's own id for it: a hash of the app and the meeting key of the room's
    // link (the roster's `meeting`), so an app never learns the link and two apps never share an id. The session's
    // seats belong to that meeting (app-room.js); '' while the hash is in flight or with no meeting.
    let mk = '', mt = '';
    const meetingOf = (r) => {
      const k = r && r.on && typeof r.meeting === 'string' ? r.meeting : '';
      if (k !== mk) {
        mk = k; mt = '';
        if (k) sha256hex('gifos-room-meeting|' + roomAppKey(manifest) + '|' + k).then((h) => { if (mk === k) { mt = String(h).slice(0, 32); tick(); } }, () => {});
      }
      return mt;
    };
    let mounted = false;
    const tick = () => {
      if (!eng) return;
      // the app was stopped (its frame left the page): this share's session ends here
      if (mounted && ![...frames].some((f) => f.isConnected)) { if (timer) clearInterval(timer); timer = null; roomAskBar(null); return; }
      ros = roomRoster(me, manifest);
      if (eng.tick(ros.people, ros.kind, Date.now(), meetingOf(ros), ros.left)) save();
      push();
    };
    // one request from person k: the engine's verdict, the move's record written with it
    const take = (k, q, rec) => {
      tick();
      const r = eng.request(k, q, Date.now());
      const write = r.ok && !r.again && rec && typeof rec === 'object' && (q.op === 'move' || q.op === 'newRound') && q.collection; // an answered request again: its move is already written
      const w = write ? db.op('put', q.collection, null, safeRecord(rec)).catch(() => {}) : Promise.resolve();
      return w.then(() => { if (r.changed || write) save(); push(); return r; });
    };
    const ready = db.op('get', ROOM_COL, 'session').catch(() => null).then((saved) => {
      eng = AR.create(sp, rekeySession(saved, me.old && me.old.id, me.id), { now: Date.now(), resumeMs: GifOS.timings.APP_ROOM_RESUME_MS });
      tick();
      save(); // every copy has this share's session from its first state on (a held request reads its answer there)
      timer = setInterval(tick, GifOS.timings.APP_ROOM_BEAT_MS);
    });
    return api = {
      owner: true,
      frame(f) { frames.add(f); mounted = true; lastView = ''; ready.then(push); },
      state() { return ready.then(() => { ros = roomRoster(me, manifest); return view(); }); },
      call(q, rec) {
        return ready.then(() => take(me.id, q, rec)).then((r) => { if (!r.ok) throw new Error(roomWhy(AR, r.why)); return r; });
      },
      // a guest's request frame, from the act lane (attachStageBus sets sid)
      bind(s) { sid = s; },
      remote(f) {
        if (!sid || !f || !f.p || f.p.kind !== 'room' || !f.p.body || typeof f.pk !== 'string') return;
        const pk = f.pk;
        const prev = senderChain.get(pk) || Promise.resolve();
        const done = prev.then(() => judge(f)).catch(() => {});
        senderChain.set(pk, done);
        done.then(() => { if (senderChain.get(pk) === done) senderChain.delete(pk); });
        return done;
      },
      mayWrite: () => false, // a moves collection is written through room.move only
      stop() { if (timer) clearInterval(timer); timer = null; frames.clear(); roomAskBar(null); },
    };
    function judge(f) {
        const b = f.p.body;
        return appOwnerLib().then((AO) => AO.makeVerifier(roomSid(sid), f.pk).verify(f)).then((v) => {
          if (!v || !v.ok) return null;
          return sha256hexOfBytes(hexBytes(f.pk)).then((h) => {
            const k = h.slice(0, 16);
            ros = roomRoster(me, manifest);
            // The sender's meeting id is on THIS page's roster, and that meeting id's own status names this key.
            const p = ros.people.find((x) => x.pid && x.pid === b.pid);
            if (!p || p.k !== k) return null;
            const t = Number(b.t) || 0;
            if (t <= (lastT.get(k) || 0)) return null;
            lastT.set(k, t);
            // A guest's seat saved under the key one seed made for every app moves to its app's own key, on a proof
            // signed with that old key naming this new one (so nobody can take a seat by claiming its old key).
            if (b.q && b.q.op === 'rekey') {
              const o = b.old;
              if (!o || !o.p || o.p.kind !== 'rekey' || !o.p.body || o.p.body.k !== k || typeof o.pk !== 'string') return null;
              return appOwnerLib().then((AO) => AO.makeVerifier(roomSid(sid), o.pk).verify(o)).then((ov) => {
                if (!ov || !ov.ok) return null;
                return sha256hexOfBytes(hexBytes(o.pk)).then((oh) => ready.then(() => {
                  const from = oh.slice(0, 16);
                  const cur = eng.session(), moved = rekeySession(cur, from, k);
                  if (moved === cur || from === k) return null;
                  eng = AR.create(sp, moved, { now: Date.now(), resumeMs: GifOS.timings.APP_ROOM_RESUME_MS });
                  tick(); save(); push(); return null;
                }));
              });
            }
            return ready.then(() => take(k, b.q || {}, b.rec));
          });
        });
    }
  }

  // A move is never lost. A page that was frozen (or slow) can still show the copy of a share that ended, for a few
  // seconds, until the meeting mounts the new one; a tap there is a request to a session that is gone. When a copy
  // stops with requests its owner never answered, they are held here, per app, and the next copy of the same app on
  // this page sends them, under its own share, once it has caught up (its session has arrived and the room hears this
  // page). The owner judges them on the state it holds then: a move that is no longer legal (another round, not this
  // person's turn) is refused, and the page says so in its own line, since the copy that made it is gone. A request
  // nobody takes within APP_ROOM_GIVEUP_MS of the tap is refused the same way.
  const roomHeld = new Map(); // app key -> [{ q, rec, t0 }]
  const roomAppKey = (manifest) => String((manifest && (manifest.appId || manifest.name)) || '');
  function roomNote(text) {
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('gifos-room-note');
    if (!el) {
      el = document.createElement('div'); el.id = 'gifos-room-note'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:calc(150px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:41;max-width:min(92vw,520px);background:#111a;backdrop-filter:blur(6px);color:#fff;border:1px solid #fff4;border-radius:14px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;font:15px/1.35 system-ui,sans-serif';
      document.body.appendChild(el);
    }
    el.textContent = '';
    const t = document.createElement('span'); t.style.cssText = 'flex:1 1 220px'; t.textContent = text;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'gifos-room-note-ok'; b.textContent = tr('runtime.room.ok', 'OK');
    b.style.cssText = 'min-height:44px;padding:8px 16px;border-radius:999px;border:1px solid #fff6;font:inherit;font-weight:700;cursor:pointer;background:#fff;color:#111';
    b.onclick = () => el.remove();
    el.append(t, b);
  }
  const roomLost = (manifest, why) => roomNote(tr('runtime.room.lost', 'Your move in {app} was not made: {why}', { app: (manifest && manifest.name) || 'this app', why }));
  // a held request the next copy never picked up: refused, visibly, when its time is up
  function roomHeldExpire(key, AR, manifest) {
    const list = roomHeld.get(key); if (!list) return;
    const now = Date.now(), keep = [];
    for (const h of list) { if (now - h.t0 > GifOS.timings.APP_ROOM_GIVEUP_MS) roomLost(manifest, roomWhy(AR, 'pending')); else keep.push(h); }
    if (keep.length) roomHeld.set(key, keep); else roomHeld.delete(key);
    return keep.length ? Math.min(...keep.map((h) => h.t0)) + GifOS.timings.APP_ROOM_GIVEUP_MS - now : 0;
  }

  // One gifos.room request ({ op, seat, collection, keep, first, who, value }), from an app frame or from a participant
  // with no screen (bootClientBus with no mount): the session's state, or a request the owner answers.
  function roomRequest(db, d, manifest) {
    const q = { op: String(d.op || 'state') };
    if (d.seat != null) q.seat = String(d.seat);
    if (d.collection != null) q.collection = String(d.collection);
    if (d.keep) q.keep = true;
    if (d.first != null) q.first = String(d.first);
    if (d.who != null) q.who = String(d.who);
    const rec = d.value && typeof d.value === 'object' ? d.value : null;
    // Reading the room names the person to the app when they are alone in it, so it asks first, as gifos.me does.
    const asked = q.op === 'state' && manifest ? askedIdentity(manifest).catch(() => null) : Promise.resolve(null);
    return asked.then(() => (db && db.roomP ? db.roomP : Promise.resolve(null))).then((rh) => {
      if (rh) return q.op === 'state' ? rh.state() : rh.call(q, rec);
      if (q.op !== 'state') throw new Error('This app declares no room.');
      // No session declared: the room's people, read-only (gifos.people()).
      return personKey(manifest).then((me) => ({ on: false, people: roomRoster(me, manifest).people.map((x) => ({ id: x.k, name: x.name || '', me: !!x.me, host: !!x.admin, here: x.here === 'away' ? 'away' : 'here' })) }));
    });
  }
  // THE GUEST SIDE: requests go to the owner signed with the person key; the session comes back owner-signed in
  // the app's state (mirror). A request is sent again until the owner's session answers it.
  function makeRoomClient(manifest, AR, me, send, sid, sessionOf, headless) {
    const sp = AR.spec(manifest.room);
    const key = roomAppKey(manifest);
    let frames = new Set(), lastView = '', seq = 0, stopped = false;
    const waits = new Map(); // q -> { res, rej, q, rec, f, signing, at, t0, held }
    const view = () => { const r = roomRoster(me, manifest); return AR.view(sp, sessionOf() || AR.fresh(sp), me.id, r.people, r.kind, !!r.admin && r.kind === 'admin'); };
    let api = null;
    const push = () => {
      const v = view(); const j = JSON.stringify(v);
      if (j === lastView) return; lastView = j;
      if (api && !headless) roomAskBar(v, manifest.name, api.call);   // a host with no screen answers asks through its own API
      frames.forEach((f) => { try { const w = f.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'room', state: v }, '*'); else frames.delete(f); } catch (e) {} });
    };
    // Caught up: the room hears this page, and for a request an earlier copy made, this copy has the owner's session
    // too (the owner writes it as the share starts), so an answer the owner already gave is read, not asked twice.
    // Until then a request waits unsigned.
    const caughtUp = (w) => { const r = roomRoster(me, manifest); return !!(r.on && r.me && (!w.held || sessionOf())); };
    const sendOne = (id, w) => {
      if (w.f || w.signing || stopped || !caughtUp(w)) return;
      const r = roomRoster(me, manifest);
      const body = { pid: r.me, t: me.stamp(), q: w.q };
      if (w.rec) body.rec = w.rec;
      w.signing = true;
      me.signer.sign(roomSid(sid), 'room', body).then((f) => {
        w.signing = false;
        if (stopped || waits.get(id) !== w) return;
        w.f = f; w.at = Date.now();
        try { send('act', { op: 'room', f }); } catch (e) {}
      }, () => { w.signing = false; });
    };
    // A seat this person holds under the old shared key (a session saved before keys were per app): ask the owner to
    // move it to this app's own key, with a proof signed by the old key. Sent again each retry until the seat moved.
    let rekeyAt = 0, rekeying = false;
    const rekey = () => {
      const s = sessionOf(), oldId = me.old && me.old.id;
      if (!s || !oldId || oldId === me.id || rekeying || stopped || Date.now() - rekeyAt < GifOS.timings.APP_ROOM_RETRY_MS) return;
      if (JSON.stringify(s).indexOf('"' + oldId + '"') < 0) return;
      const r = roomRoster(me, manifest); if (!r.on || !r.me) return;
      rekeying = true; rekeyAt = Date.now();
      me.old.signer.sign(roomSid(sid), 'rekey', { k: me.id })
        .then((old) => me.signer.sign(roomSid(sid), 'room', { pid: r.me, t: me.stamp(), q: { op: 'rekey', q: 'rekey' }, old }))
        .then((f) => { rekeying = false; if (!stopped) { try { send('act', { op: 'room', f }); } catch (e) {} } }, () => { rekeying = false; });
    };
    const answer = () => {
      rekey();
      const s = sessionOf();
      for (const [q, w] of waits) {
        const res = AR.answer(s, me.id, q);   // the owner keeps a few answers per person: each wait is found by its id
        if (res) { waits.delete(q); if (res.ok) w.res({ ok: true }); else w.rej(new Error(roomWhy(AR, res.why))); continue; }
        if (Date.now() - w.t0 > GifOS.timings.APP_ROOM_GIVEUP_MS) { waits.delete(q); w.rej(new Error(roomWhy(AR, 'pending'))); continue; }
        if (!w.f) { sendOne(q, w); continue; }
        if (Date.now() - w.at >= GifOS.timings.APP_ROOM_RETRY_MS) { w.at = Date.now(); try { send('act', { op: 'room', f: w.f }); } catch (e) {} }
      }
    };
    // Requests an earlier copy of this app could not finish: this copy sends them (the copy that made them is gone,
    // so a refusal is said by the page).
    const held = roomHeld.get(key); roomHeld.delete(key);
    for (const h of held || []) {
      waits.set(h.q.q, { q: h.q, rec: h.rec, f: null, signing: false, at: 0, t0: h.t0, held: true, res: () => {}, rej: (e) => roomLost(manifest, e && e.message) });
    }
    const timer = setInterval(() => { answer(); push(); }, GifOS.timings.APP_ROOM_BEAT_MS);
    if (held && held.length) answer();
    return api = {
      owner: false,
      frame(f) { frames.add(f); lastView = ''; push(); },
      changed() { answer(); push(); },
      state() { return Promise.resolve(view()); },
      call(q, rec) {
        const id = me.id.slice(0, 4) + (++seq) + '.' + Date.now().toString(36);
        const s = sessionOf();
        // a move is made on the board of one round: the owner refuses it in another
        const qq = Object.assign({}, q, { q: id }, q.op === 'move' && s && Number.isInteger(s.round) ? { round: s.round } : {});
        return new Promise((res, rej) => {
          waits.set(id, { res, rej, q: qq, rec: rec && typeof rec === 'object' ? rec : null, f: null, signing: false, at: 0, t0: Date.now(), held: false });
          sendOne(id, waits.get(id));
        });
      },
      mayWrite: () => false,
      stop() {
        stopped = true; clearInterval(timer); frames.clear(); roomAskBar(null);
        // what the owner has not answered is held for the next copy of this app on this page (never dropped)
        const list = roomHeld.get(key) || [];
        for (const [, w] of waits) list.push({ q: w.q, rec: w.rec, t0: w.t0 });
        waits.clear();
        if (!list.length) return;
        roomHeld.set(key, list);
        const later = () => { const ms = roomHeldExpire(key, AR, manifest); if (ms > 0) setTimeout(later, ms + 50); };
        setTimeout(later, Math.max(0, Math.min(...list.map((h) => h.t0)) + GifOS.timings.APP_ROOM_GIVEUP_MS - Date.now()) + 50);
      },
    };
  }

  // App short-name → a URL-safe room label. Dot-free (a dot marks the verifier),
  // and guaranteed to contain a letter/digit — never empty or all-hyphens, so a
  // room can never be mistaken for a bare verifier segment.
  function slug(s) {
    const out = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
    return /[a-z0-9]/.test(out) ? out : 'app';
  }
  // Lane URL, not the room invite. This formats a path from the app-session
  // sid + lsec that becomeHost returns as shareUrl. run.html never puts that
  // string in the address bar or the invite sheet. The link people share is
  // minted in inviteFromSolo and printed by bootAppRoom from <fileId>::room:
  //   owned room     /join#room=<short>&v=<av>&code=<k>
  //   resilient room /join#code=<k>
  // That k is a room code. It is not this lsec. runApp calls
  // becomeHost({lifetime:'forever', resilient:true, noRelay:true}), so the
  // lane sid is 'j' + lsec even inside an owned room.
  // Shapes THIS function still emits, from those session arguments:
  //   resilient session — /join#code=<lsec>
  //   dotted sid        — /join#room=<room>&v=<verifier>&code=<lsec>
  // A dotted sid holds no secret (the verifier is a public hash of a host
  // secret, a different key than lsec, and never in any link).
  // gifos.app links keep the session in the fragment (never sent to a server)
  // and route through route.html; run.html with the same fragment everywhere
  // else (local dev, custom relays). A meeting link is run.html's own to build.
  function buildJoinUrl(sid, lsec, relay) {
    const onProd = siteEnv().onSite(location.hostname) && relay === root.GIFOS_RELAY;
    const L = GifOS.link;   // the one link grammar (js/core/link.js)
    // lastIndexOf so this can never diverge from the relay's split (which also
    // takes the verifier after the LAST dot), even if a room ever held a dot.
    // The fallback names run.html — the ONE runtime, and the file these hashes
    // are exactly what /404.html's router rewrites the pretty /join/… links into.
    // Get the name wrong here and the link 404s: this branch is not merely a
    // local-dev wart, because `onProd` also requires the DEFAULT relay, so a user
    // on gifos.app with a CUSTOM RELAY takes it and hands the link to real people.
    // (Links minted as meet.html#… before the 2026-08-04 rename are DEAD —
    // the shim was deleted on the 2026-08-05 no-shims flag day.)
    const dot = String(sid || '').lastIndexOf('.');
    const app = dot > 0 ? { room: sid.slice(0, dot), v: sid.slice(dot + 1), code: lsec } : { code: lsec };
    if (onProd) return location.origin + '/join#' + L.hash(app);
    return location.origin + '/run.html#' + L.hash({ room: app.room, v: app.v, code: app.code, rest: { relay } });
  }
  GifOS.links = { shortCode, buildJoinUrl };

  // Per-browser identity (defined in gifos-store.js so the desktop shares it).
  const identity = store.identity;
  const setName = store.setName;
  const identFrames = new Set();
  const identManifests = new WeakMap();   // app frame -> its manifest, so each frame hears only its own view of you
  // ---- who an app sees (gifos.me) ----------------------------------------------------------------------------------
  // ONE RULE: an app never learns who you are unless you said so. Each app gets its OWN id for you, made from this
  // browser's id and the app's id (HMAC-SHA-256), so no two apps can tell they run in the same browser, and this
  // browser's own id never enters any frame. Your name and picture reach an app only when you let it (one sheet,
  // asked the first time the app wants them, remembered per app and switched off again in its Abilities sheet), or
  // while it runs inside a meeting, whose room already shows your name and picture to everyone there.
  const ID_SHARE = (manifest) => 'gifos_idshare_' + ((manifest && manifest.appId) || (manifest && manifest.name) || 'app');
  const hexOf = (buf) => GifOS.std.hex(buf);
  // WHICH app is asking, in a way the app cannot fake: a manifest's appId is the author's word, so a copy that claims
  // another app's appId must not inherit what you told that app. A signed app is its verified signer plus its appId
  // (an update keeps your answer); an unsigned app is its code (any change of code asks again).
  const appKeys = new WeakMap();   // manifest -> key, once known
  const appKeyPs = new WeakMap();  // manifest -> Promise<key>
  // What an app IS, by its code: the hash of its files, its saved state and pinned downloads left out.
  function appCodeId(manifest, files) {
    const app = String(manifest.appId || manifest.name || 'app');
    const subtle = root.crypto && root.crypto.subtle;
    // A pinned download is named by its hash in the manifest; any other file of the app is its code.
    const pinned = (x) => Array.isArray(manifest.assets) && manifest.assets.some((a) => a && String(a.path || '').replace(/^\.?\/+/, '') === x);
    if (!subtle || !files) return Promise.resolve('code:?|' + app);
    const enc = new TextEncoder(), parts = [];
    for (const pth of Object.keys(files).sort()) {
      if (pth.startsWith('.state/') || pth.startsWith('.lock/') || (pth.startsWith('.assets/') && pinned(pth.slice(8)))) continue;
      const v = files[pth];
      parts.push(enc.encode(pth + '\u0000'), v instanceof Uint8Array ? v : enc.encode(String(v)), enc.encode('\u0000'));
    }
    let n = 0; for (const x of parts) n += x.length;
    const all = new Uint8Array(n); let o = 0; for (const x of parts) { all.set(x, o); o += x.length; }
    return subtle.digest('SHA-256', all).then((d) => 'code:' + hexOf(d).slice(0, 32) + '|' + app);
  }
  function noteAppKey(manifest, files, bytes, fileId) {
    if (!manifest || appKeyPs.has(manifest)) return;
    const app = String(manifest.appId || manifest.name || 'app');
    const subtle = root.crypto && root.crypto.subtle;
    const codeKey = () => appCodeId(manifest, files);
    // A signer whose key cannot be looked up now (offline) never holds the app back: it is known by its code this time.
    const soon = (q) => { const ms = GifOS.timings && GifOS.timings.SIGN_KEY_MS; return ms ? Promise.race([q, new Promise((res) => setTimeout(() => res(null), ms))]) : q; };
    const signedKey = () => (bytes && GifOS.sign && GifOS.sign.verify)
      ? soon(Promise.resolve(GifOS.sign.verify(bytes))).then((v) => (v && v.status === 'valid' && v.id ? 'signed:' + v.type + ':' + v.id + '|' + app : null), () => null)
      : Promise.resolve(null);
    const short = (k) => (subtle ? subtle.digest('SHA-256', new TextEncoder().encode(k)).then((d) => hexOf(d).slice(0, 24)) : k);
    // A file on this computer remembers its own app key (state '<fileId>::appkey'): a signed app opens with it at once,
    // offline too, while its bytes are the same; and when the key changed (an unsigned app that was rebuilt), the
    // answers this person gave the file's earlier code come along (carryAbilities).
    const slot = fileId ? fileId + '::appkey' : null;
    const known = slot && subtle && bytes
      ? Promise.all([store.getState(slot), subtle.digest('SHA-256', bytes)]).then(([was, d]) => ({ was: was && was.key ? was : null, sha: hexOf(d) })).catch(() => ({ was: null, sha: '' }))
      : Promise.resolve({ was: null, sha: '' });
    const p = known.then(({ was, sha }) => {
      if (was && was.signed && was.sha === sha) return was.key;
      let signed = false;
      return signedKey().then((k) => { signed = !!k; return k || codeKey(); }).catch(() => 'code:?|' + app).then(short).then((k) => {
        if (was && was.key !== k) { if (G()) G().carryAbilities(was.key, k, { name: appLabel(manifest), appId: manifest.appId }); try { if (GifOS.hostBot && GifOS.hostBot.follow) GifOS.hostBot.follow(was.key, k); } catch (e) {} }
        if (sha && (!was || was.key !== k || was.sha !== sha)) store.setState(slot, { key: k, sha, signed }).catch(() => {});
        return k;
      });
    }).then((k) => { appKeys.set(manifest, k); return k; });
    appKeyPs.set(manifest, p);
  }
  // ---- THE ABILITY GATE ----
  // Everything an app can reach past its own frame goes through ONE question: abilityOn(manifest, ability). The table of
  // abilities, the rule and the answers are js/gifos-grants.js (ABILITIES, ability()); this is where a mounted app meets
  // them. An answer belongs to the app's unfakeable key (appKeys) and to what the app asked for then, so a copy that
  // claims another app's appId has no answers, and an app that later asks for more is asked for the new part. Apps
  // differ in the starting answer only:
  //   own     this person installed it, or it came with GifOS: what it declares works until switched off;
  //   other   it came from somebody else (a guest's mount in a room, a copy taken from one, a ?run= link: the file
  //           record's `arrived`): nothing works until this person presses the button on the Abilities sheet. The app's
  //           own data, the room and the people in it need no ability.
  // The key is known before an app mounts (readyMount), so the question is answered at once, at the moment of use.
  const appMounts = new WeakMap();     // manifest -> { own, guest, fileId }; a mount nobody described is not own
  const mountOf = (manifest) => { const w = manifest && appMounts.get(manifest); return w ? { own: !!w.own, guest: !!w.guest, key: appKeys.get(manifest) || '' } : null; };
  const arrivedApp = (manifest) => { const w = mountOf(manifest); return !(w && w.own); };
  const abilityOn = (manifest, cap) => { const g = GifOS.grants; return !!g && g.ability(manifest, cap, mountOf(manifest)); };
  // Why not, in words: null when the ability is on.
  function abilityNo(manifest, cap) {
    if (abilityOn(manifest, cap)) return null;
    const g = GifOS.grants, w = mountOf(manifest);
    if (!g || !g.declared(manifest, cap)) return new Error(cap === 'meet' || cap === 'remote' ? 'This app did not declare the ' + (cap === 'meet' ? 'Meet' : 'Remote') + ' ability.' : 'This app did not declare the "' + cap + '" capability.');
    return new Error(g.abilityAnswer(manifest, cap, w && w.key) === 'never' ? CAP_OFF_MSG(cap) : GUEST_ASK_MSG());
  }
  const stableJson = (v) => (Array.isArray(v) ? '[' + v.map(stableJson).join(',') + ']'
    : (v && typeof v === 'object') ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}'
    : JSON.stringify(v === undefined ? null : v));
  const aboutApp = (manifest) => ({ name: appLabel(manifest), appId: manifest && manifest.appId });
  // Say whose app this is and learn its key, before it mounts.
  function readyMount(manifest, files, bytes, who) {
    if (!manifest) return Promise.resolve(null);
    appMounts.set(manifest, who);
    noteAppKey(manifest, files, bytes, who.fileId);
    return (appKeyPs.get(manifest) || Promise.resolve(null)).then((k) => { if (k) adoptAnswers(manifest, k); return k; });
  }
  // Answers kept before there was one list move onto it once: the abilities switched off per appId (a No counts for
  // every app that claims the id; it can only take away), a guest's yes, and the Remote Control switch.
  function adoptAnswers(manifest, k) {
    const g = GifOS.grants; if (!g) return;
    const get = (x) => { try { return root.localStorage.getItem(x); } catch (e) { return null; } };
    const ch = {};
    let off = []; try { off = JSON.parse(get('gifos_capoff_' + ((manifest && manifest.appId) || 'app')) || '[]'); } catch (e) {}
    const yes = get('gifos_guestyes_' + k) === stableJson((manifest && manifest.capabilities) || {});
    for (const cap of Object.keys(g.ABILITIES)) {
      if (!g.declared(manifest, cap) || g.abilityEntry(k, cap)) continue;
      // wasm and pay had a box that never did anything: an old No there would break an app that works
      if (Array.isArray(off) && off.indexOf(cap) >= 0 && cap !== 'wasm' && cap !== 'pay') ch[cap] = { level: 'never' };
      else if (cap === 'remoteAware' && get('gifos_rcaware_app:' + k) === '0') ch[cap] = { level: 'never' };
      else if (yes && !g.ABILITIES[cap].start) ch[cap] = { level: 'always', items: g.itemsOf(manifest, cap) };
    }
    if (Object.keys(ch).length) g.setAbilities(k, ch, aboutApp(manifest));
    try { root.localStorage.removeItem('gifos_guestyes_' + k); root.localStorage.removeItem('gifos_rcaware_app:' + k); } catch (e) {}
  }
  // The Abilities sheet's side of the gate (js/gifos-perms.js): the only place an answer is written.
  function abilitySheet(manifest, policy, onYes) {
    const g = GifOS.grants, k = appKeys.get(manifest) || '', w = appMounts.get(manifest) || {};
    if (!g || !k) return null;
    const put = (ch) => g.setAbilities(k, ch, aboutApp(manifest));
    const ans = (cap) => g.abilityAnswer(manifest, cap, k);
    const entry = (cap, level) => Object.assign({ level, items: g.itemsOf(manifest, cap) }, cap === 'network' ? { no: policy.denied() } : null);
    return {
      arrived: !w.own,
      key: k,
      declared: (cap) => g.declared(manifest, cap),
      // the answers of before, acknowledged on this computer under the appId: only a store or built-in app takes them
      vouched: !!(w.own && w.vouched),
      ticked: (cap) => ans(cap) !== 'never',
      answered: (cap) => { const a = ans(cap); return a === 'always' || a === 'never' || (!!w.own && a === 'seen'); },
      // A box: a No counts at once. A yes counts at once in an app of this person's own; an app from somebody else waits for the button.
      tick: (cap, on) => put({ [cap]: on ? (w.own ? entry(cap, 'always') : null) : entry(cap, 'never') }),
      // The button: a yes to every ticked row, a No to the others. rows: { <ability>: ticked }
      give: (rows) => { const ch = {}; for (const cap of Object.keys(rows)) ch[cap] = entry(cap, rows[cap] ? 'always' : 'never'); put(ch); if (onYes) onYes(); },
      // Closed with no button: an own app is not asked about these again; an app from somebody else got nothing.
      seen: (l) => { if (!w.own) return; const ch = {}; for (const cap of l) if (!ans(cap)) ch[cap] = entry(cap, 'seen'); put(ch); },
    };
  }
  const GUEST_ASK_MSG = () => T('runtime.guestAsk');
  const appIds = new Map();
  function appUserId(manifest) {
    const base = identity().id || '';
    const app = String((manifest && manifest.appId) || (manifest && manifest.name) || 'app');
    const k = base + '|' + app;
    if (!appIds.has(k)) {
      const enc = new TextEncoder();
      const subtle = root.crypto && root.crypto.subtle;
      const p = subtle
        ? subtle.importKey('raw', enc.encode(base), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
          .then((key) => subtle.sign('HMAC', key, enc.encode('gifos-app-user|' + app)))
          .then((sig) => 'user_' + hexOf(new Uint8Array(sig).slice(0, 12)))
        : Promise.reject(new Error('no subtle'));
      // No WebCrypto (never on https): an id that is still this app's alone, never the browser's own.
      appIds.set(k, p.catch(() => { let h = 2166136261; const t = base + '|' + app; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return 'user_' + h.toString(16); }));
    }
    return appIds.get(k);
  }
  // The meeting this page is in, if any: its room shows your name to everyone in it, so an app running there may know it.
  function meetingSelf() {
    try {
      const r = typeof root.__gifosRoom === 'function' ? root.__gifosRoom('roster', {}) : null;
      if (!r || !r.on) return null;
      const me = (r.people || []).find((x) => x && x.me);
      return { name: (me && me.name) || '' };
    } catch (e) { return null; }
  }
  // What you told an app about your name and picture is an entry on Me & My Contacts' permission list
  // (js/gifos-grants.js, provider 'system:identity', kinds name and avatar), keyed by the app's unfakeable key.
  const ID_PROVIDER = 'system:identity';
  const G = () => GifOS.grants || null;
  const appLabel = (manifest) => String((manifest && (manifest.name || manifest.appId)) || 'App').slice(0, 80);
  // An answer kept before the list existed (gifos_idshare_<appId> = {k, v}) moves onto the list once, for its own key.
  function migrateIdShare(manifest, k) {
    try {
      const raw = root.localStorage.getItem(ID_SHARE(manifest)); if (!raw) return;
      const o = JSON.parse(raw);
      if (o && o.k === k && (o.v === '1' || o.v === '0') && G() && !G().level(ID_PROVIDER, 'name', k)) setIdShare(manifest, o.v === '1');
      if (o && o.k === k) root.localStorage.removeItem(ID_SHARE(manifest));
    } catch (e) {}
  }
  const idLevel = (manifest, kind) => { const k = appKeys.get(manifest); if (!k || !G()) return ''; migrateIdShare(manifest, k); return G().level(ID_PROVIDER, kind, k); };
  const idDecided = (manifest) => { const l = idLevel(manifest, 'name'); return l === 'always' ? '1' : l === 'never' ? '0' : ''; };
  const idShared = (manifest) => !!meetingSelf() || (idDecided(manifest) === '1' && abilityOn(manifest, 'identity'));
  const avatarShared = (manifest) => !!meetingSelf() || (idLevel(manifest, 'avatar') === 'always' && abilityOn(manifest, 'identity'));
  function setIdShare(manifest, yes) {
    const k = appKeys.get(manifest); if (!k || !G()) return;
    G().set(ID_PROVIDER, 'name', k, yes ? 'always' : 'never', appLabel(manifest), manifest && manifest.appId);
    G().set(ID_PROVIDER, 'avatar', k, yes ? 'always' : 'never', appLabel(manifest), manifest && manifest.appId);
  }
  const keyReady = (manifest) => appKeyPs.get(manifest) || Promise.resolve(null);
  function appIdentity(manifest) {
    const idn = identity();
    return keyReady(manifest).then(() => appUserId(manifest)).then((id) => {
      const room = meetingSelf();
      if (room) return { id, name: room.name || idn.name || '', avatar: idn.avatar };
      return { id, name: idShared(manifest) ? idn.name || '' : '', avatar: avatarShared(manifest) ? idn.avatar : null };
    });
  }
  // gifos.me: the first ask outside a meeting shows the sheet; later asks take the remembered answer.
  const idAsks = new Map();
  function askedIdentity(manifest) {
    return keyReady(manifest).then(() => askedIdentityNow(manifest));
  }
  function askedIdentityNow(manifest) {
    if (meetingSelf() || idDecided(manifest) || !identity().name || !appKeys.get(manifest)) return appIdentity(manifest);   // no name yet: nothing to share, nothing to ask
    const key = ID_SHARE(manifest);
    if (!idAsks.has(key)) idAsks.set(key, confirmShareIdentity(manifest).then((yes) => { setIdShare(manifest, yes); idAsks.delete(key); publishIdentity(); }));
    return idAsks.get(key).then(() => appIdentity(manifest));
  }
  function publishIdentity(only) {
    identFrames.forEach((ifr) => {
      if (only && ifr !== only) return;
      const m = identManifests.get(ifr);
      appIdentity(m).then((ident) => {
        try {
          const w = ifr && ifr.contentWindow;
          if (w) w.postMessage({ ns: 'gifos', type: 'identity', identity: ident }, '*');
        } catch (e) {}
      }, () => {});
    });
  }
  try { if (store.onIdentity) store.onIdentity(() => publishIdentity()); } catch (e) {}

  // The system locale (gifos-i18n.js), handed to every app frame: a snapshot
  // baked into the shim so gifos.locale() answers synchronously at boot, and a
  // 'locale' message to each live frame when it changes. Apps that never ask
  // are unaffected.
  function localeSnap() {
    try { return GifOS.i18n ? GifOS.i18n.locale() : null; } catch (e) { return null; }
  }
  function i18nCoreSrc() {
    try { return GifOS.i18n && GifOS.i18n.core ? String(GifOS.i18n.core) : 'null'; } catch (e) { return 'null'; }
  }
  function publishLocale() {
    const loc = localeSnap();
    if (!loc) return;
    identFrames.forEach((ifr) => {
      try {
        const w = ifr && ifr.contentWindow;
        if (w) w.postMessage({ ns: 'gifos', type: 'locale', locale: loc }, '*');
      } catch (e) {}
    });
  }
  try { if (GifOS.i18n) GifOS.i18n.onChange(publishLocale); } catch (e) {}

  // COMPACT MODE: an app on a phone-sized touch screen gets a smaller base text
  // and tighter spacing, so more of it fits without scrolling. One signal for
  // the whole system, the same in the meeting page (the agenda follows it) and
  // in every app frame: <html data-compact> plus CSS variables, and
  // gifos.display() / gifos.onDisplayChange() for scripts. Apps that ignore it
  // are unchanged. Rules:
  //  - a phone only: a touch-only screen (coarse pointer, no mouse or
  //    trackpad) that is phone-sized (the meeting's phone layout). A desktop
  //    zoomed or narrowed to phone width keeps its full size, so browser zoom
  //    is never undone;
  //  - text shrinks to DISPLAY_COMPACT_TEXT of what the app would show. The
  //    person's own larger text setting (browser default font size, iOS
  //    Dynamic Type, GifOS Settings → Text size) counts once it is larger
  //    than the compact step (ratio x 0.875 > 1): from there the words and
  //    the readable floor (--gifos-text-min) both grow with it, continuously,
  //    so a large setting always reads large;
  //  - tap targets never shrink (--gifos-tap) and form fields keep 16px text
  //    (--gifos-input-text; smaller fields make iOS zoom the page on focus).
  const DISPLAY_COMPACT_TEXT = 0.875;
  const DISPLAY_COMPACT_SPACE = 0.75;
  const DISPLAY_TEXT_MIN = 13;
  const DISPLAY_PHONE_Q = '(max-width: 700px), (max-height: 500px)';
  const mq = (q) => { try { return !!(root.matchMedia && root.matchMedia(q).matches); } catch (e) { return false; } };
  // The person's preferred text size against the browser default: >= 1.
  function userTextRatio() {
    const doc = root.document;
    if (!doc || !doc.documentElement || !root.getComputedStyle) return 1;
    try {
      const d = doc.createElement('span');
      d.style.cssText = 'position:absolute;visibility:hidden;font-size:medium';
      doc.documentElement.appendChild(d);
      const medium = parseFloat(root.getComputedStyle(d).fontSize) || 16;
      d.style.font = '-apple-system-body';
      const apple = d.style.font ? (parseFloat(root.getComputedStyle(d).fontSize) || 17) : 17;
      d.remove();
      // GifOS's own Settings → Text size counts when it is larger.
      let ui = 1;
      try { ui = parseFloat(root.localStorage.getItem('gifos_ui_scale')) || 1; } catch (e) {}
      return Math.min(3, Math.max(1, medium / 16, apple / 17, ui));
    } catch (e) { return 1; }
  }
  function displaySnap() {
    const touch = mq('(pointer: coarse)') && !mq('(any-pointer: fine)');
    const compact = touch && mq(DISPLAY_PHONE_Q);
    // The person's text ratio past the compact step (1 up to about one notch larger).
    const user = Math.max(1, DISPLAY_COMPACT_TEXT * userTextRatio());
    const r2 = (n) => Math.round(n * 1000) / 1000;
    return {
      compact,
      scale: compact ? r2(DISPLAY_COMPACT_TEXT * user) : 1,
      space: compact ? DISPLAY_COMPACT_SPACE : 1,
      tap: 44,
      textMin: Math.round(DISPLAY_TEXT_MIN * user),
      inputText: 16,
    };
  }
  // Writes the signal onto a document's <html>. Plain ES5: its source is also
  // baked into every app frame's shim.
  function applyDisplay(el, s) {
    if (!el || !el.style || !s) return;
    if (s.compact) el.setAttribute('data-compact', ''); else el.removeAttribute('data-compact');
    el.style.setProperty('--gifos-scale', String(s.scale));
    el.style.setProperty('--gifos-space', String(s.space));
    el.style.setProperty('--gifos-tap', s.tap + 'px');
    el.style.setProperty('--gifos-text-min', s.textMin + 'px');
    el.style.setProperty('--gifos-input-text', s.inputText + 'px');
  }
  let displayLast = null;
  function publishDisplay() {
    const s = displaySnap();
    const key = JSON.stringify(s);
    if (key === displayLast) return;
    displayLast = key;
    try { if (root.document) applyDisplay(root.document.documentElement, s); } catch (e) {}
    identFrames.forEach((ifr) => {
      try {
        const w = ifr && ifr.contentWindow;
        if (w) w.postMessage({ ns: 'gifos', type: 'display', display: s }, '*');
      } catch (e) {}
    });
    try { root.dispatchEvent(new CustomEvent('gifos:displaychange', { detail: s })); } catch (e) {}
  }
  try {
    if (root.matchMedia && root.document) {
      ['(pointer: coarse)', '(any-pointer: fine)', '(max-width: 700px)', '(max-height: 500px)'].forEach((q) => {
        const m = root.matchMedia(q);
        if (m.addEventListener) m.addEventListener('change', publishDisplay); else if (m.addListener) m.addListener(publishDisplay);
      });
      root.addEventListener('storage', (e) => { if (e && e.key === 'gifos_ui_scale') publishDisplay(); });
      // A text-size change in the phone's settings lands while the tab is away.
      root.document.addEventListener('visibilitychange', () => { if (!root.document.hidden) publishDisplay(); });
      publishDisplay();
    }
  } catch (e) {}
  GifOS.display = { snap: displaySnap, apply: applyDisplay, refresh: publishDisplay };
  // An app's words (gifos.i18n.load): its own i18n/<locale>.json files when
  // the GIF carries them, as every app's does now; a copy of a default app that
  // a page up to 0.9.28.129 built (manifest "i18n": "gifos"), stolen, shared or
  // saved as a file, reads the site's i18n/<locale>/apps/<appId>.json. -> { order, catalogs }.
  function appCatalogs(files, manifest) {
    const I = GifOS.i18n;
    if (!I) return Promise.resolve({ order: ['en'], catalogs: {} });
    const loc = I.locale();
    const C = I.core();
    const own = Object.keys(files || {}).map((p) => (/^i18n\/([A-Za-z0-9-]+)\.json$/.exec(norm(p)) || [])[1]).filter(Boolean);
    const catalogs = {};
    if (own.length) {
      const order = C.chain(C.parts(loc.baseName), own);
      for (const l of order) {
        const key = Object.keys(files).find((p) => norm(p) === 'i18n/' + l + '.json');
        try { const obj = JSON.parse(gif.bytesToText(files[key])); if (obj && typeof obj === 'object') catalogs[l] = obj; } catch (e) {}
      }
      return Promise.resolve({ order, catalogs });
    }
    // A copy saved when the one-phone games had their own ids ('imposter-1p') reads the words of the game that took over.
    const appId = String((manifest && manifest.appId) || '').replace(/[^a-z0-9_-]/gi, '').replace(/^(imposter|spy|dial|roulette)-1p$/, '$1');
    if (!appId || !manifest || manifest.i18n !== 'gifos') return Promise.resolve({ order: loc.catalogs, catalogs });
    const order = loc.catalogs.indexOf('en') === -1 ? loc.catalogs.concat(['en']) : loc.catalogs;
    return Promise.all(order.map((l) => root.fetch(I.catalogUrl(l, 'apps/' + appId))
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((obj) => { if (obj && typeof obj === 'object') catalogs[l] = obj; })))
      .then(() => ({ order, catalogs }));
  }

  // ---- app-facing shim injected into the sandboxed iframe -----------------
  function clientShim(gen, nonce, withCalendar, withClock) {
    // Present only for the seeded system Clock: its alarms ring while it is closed (js/calendar-remind.js).
    const clockApi = withClock ? `,
        alarms: {
          set: function(list){ return rpc({ type:'sys', op:'alarms.set', list: list }); },
          rang: function(){ return rpc({ type:'sys', op:'alarms.rang' }); }
        }` : '';
    // Present only for the seeded system Calendar. A store app that copies the manifest gets an empty string here.
    const calendarApi = withCalendar ? `,
        rooms: {
          create: function(opts){ return rpc({ type:'sys', op:'rooms.create', mode: opts && opts.mode }); },
          draft: function(){ return rpc({ type:'sys', op:'rooms.draft' }); }
        },
        alarms: { set: function(list){ return rpc({ type:'sys', op:'alarms.set', list: list }); } },
        open: function(link){ return rpc({ type:'sys', op:'open', link: link }); }` : '';
    return `(function(){
      var GEN = ${Number(gen) || 1}, NONCE = ${JSON.stringify(String(nonce || ''))};
      // The app never reads the secret: this script empties its own text before any app code runs, and nothing hands the value on.
      try { document.currentScript.textContent = ''; } catch(e){}
      var LOCALE0 = ${JSON.stringify(localeSnap()).replace(/</g, '\\u003c')}, I18N_CORE = (${i18nCoreSrc()});
      // Compact mode (see COMPACT MODE in the runtime): on <html> before any app code runs.
      var DISPLAY = ${JSON.stringify(displaySnap())}, applyDisplay = ${String(applyDisplay)}, dispCbs = [];
      try { applyDisplay(document.documentElement, DISPLAY); } catch(e){}
      // Neuter WebRTC: CSP's 'webrtc' directive is not universally supported,
      // so hard-remove the constructors before app code runs. connect-src 'none'
      // already blocks fetch/XHR/WebSocket/EventSource/beacons; this closes the
      // one network primitive CSP can't reliably reach. frame-src/worker limits
      // mean the app can't obtain a fresh copy from a child context.
      ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel'].forEach(function(k){
        try { Object.defineProperty(window, k, { value: undefined, configurable: false, writable: false }); } catch(e){ try { window[k] = undefined; } catch(e2){} }
      });
      // THE DOCUMENT UNDER THE BRIDGE MAY NEVER CHANGE. Two ways it could:
      // 1. A sandboxed frame may always navigate ITSELF (the sandbox forbids
      //    navigating others; CSP has no self-navigation directive). The
      //    replacement document carries no CSP and no shim, yet it would keep
      //    this bridge, because contentWindow is stable across navigations.
      //    run.html's own frame-src refuses every non-about: target; this
      //    beacon covers the rest. pagehide fires BEFORE the replacement
      //    document exists, so the runtime freezes the bridge first and then
      //    re-mounts the app fresh (a reload still works — it boots again).
      // 2. A NESTED frame is a fresh window: frame-src 'none' does not reach
      //    about:srcdoc children, and their RTCPeerConnection is untouched by
      //    the deletion above. No app ships a nested frame, so any that
      //    appears is removed before it can load (the sweep runs as a
      //    microtask, ahead of the child's navigation task).
      var toOS = parent.postMessage.bind(parent);
      window.addEventListener('pagehide', function(){ try { toOS({ ns:'gifos', type:'unloading', gen: GEN, nonce: NONCE }, '*'); } catch(e){} }, true);
      try { toOS({ ns:'gifos', type:'hello', gen: GEN }, '*'); } catch(e){}
      // THE LAUNCH SPLASH COMES DOWN ON THIS, not on the load event. A document
      // has "loaded" before it has painted, and an app whose first frame waits
      // on its own async boot handed the user a blank pane in between. Two
      // animation frames after the document is ready is the first moment
      // anything of the app is actually on screen.
      (function(){
        var told = 0;
        var say = function(){ if (told++) return; try { toOS({ ns:'gifos', type:'painted', gen: GEN }, '*'); } catch(e){} };
        var arm = function(){ requestAnimationFrame(function(){ requestAnimationFrame(say); }); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm);
        else arm();
        setTimeout(say, 1500);
      })();
      (function(){
        var KILL = { IFRAME:1, FRAME:1, FENCEDFRAME:1, PORTAL:1, OBJECT:1, EMBED:1 };
        var SEL = 'iframe,frame,fencedframe,portal,object,embed';
        // The browser's own accessors, taken before any app code runs and called
        // with .call: a node the app made can shadow remove, tagName, nodeType or
        // querySelectorAll on itself (or on a prototype, later), and the sweep
        // must not ask the node how to remove it.
        var g = function(P, k){ var d = Object.getOwnPropertyDescriptor(P, k); return d && d.get; };
        var NTYPE = g(Node.prototype, 'nodeType'), TAG = g(Element.prototype, 'tagName');
        var RM = Element.prototype.remove, QSA = Element.prototype.querySelectorAll, FQSA = DocumentFragment.prototype.querySelectorAll;
        var NLEN = g(NodeList.prototype, 'length'), NITEM = NodeList.prototype.item;
        var ADDED = g(MutationRecord.prototype, 'addedNodes');
        var ATTACH = Element.prototype.attachShadow, MO = MutationObserver, OBS = MutationObserver.prototype.observe;
        function each(list, fn){ var n = NLEN.call(list); for (var i = 0; i < n; i++) fn(NITEM.call(list, i)); }
        function kill(x){ try { RM.call(x); } catch(e){} }
        function sweep(n){
          var t; try { t = NTYPE.call(n); } catch(e){ return; }
          if (t === 1) {
            if (KILL[TAG.call(n)]) { kill(n); return; }
            each(QSA.call(n, SEL), kill);
          } else if (t === 11) each(FQSA.call(n, SEL), kill);
        }
        var mo = null;
        function watch(root){ try { OBS.call(mo, root, { childList: true, subtree: true }); } catch(e){} }
        try {
          mo = new MO(function(rs){ for (var i = 0; i < rs.length; i++) each(ADDED.call(rs[i]), sweep); });
          watch(document);
          // A shadow root (open or closed) is outside the document's tree: it is
          // watched the same way the moment it exists.
          if (ATTACH) Element.prototype.attachShadow = function(){ var r = ATTACH.apply(this, arguments); watch(r); sweep(r); return r; };
        } catch(e){}
      })();
      var pending = {}, subs = {}, backCbs = [];
      // ---- the system locale (see docs: LANGUAGE AND REGION) ----
      // gifos.locale() is synchronous; catalogs (gifos.i18n.load) come over
      // the bridge. Formatters follow the locale; words follow the app's
      // catalogs. Nothing here touches the app's document.
      var I18 = I18N_CORE ? I18N_CORE() : null;
      var loc = LOCALE0 || { tag:'en', baseName:'en', language:'en', script:'', region:'', ui:'en', catalogs:['en'], dir:'ltr', hourCycle:'', hour12:false, timeZone:'', calendar:'gregory', numberingSystem:'latn', browser:[], prefs:{}, source:'browser' };
      var appCats = {}, appOrder = null, appMiss = {}, catP = null, locCbs = [];
      function appLoc(){ return { tag: loc.tag, catalogs: appOrder || loc.catalogs }; }
      var tFn = I18 ? I18.translator(appLoc, appCats, appMiss) : function(k){ return k; };
      function appLocal(key){ var o = appOrder || []; for (var i = 0; i < o.length; i++) { if (o[i] === 'en') break; if (appCats[o[i]] && Object.prototype.hasOwnProperty.call(appCats[o[i]], key)) return true; } return false; }
      var fmtObj = {};
      function bindFmt(){
        if (!I18) return;
        var l = JSON.parse(JSON.stringify(loc)); if (appOrder && appOrder.length) l.ui = appOrder[0];
        var f = I18.makeFmt(l, tFn, appLocal); for (var k in f) fmtObj[k] = f[k];
      }
      bindFmt();
      function loadCats(){
        if (!catP) catP = rpc({ type:'i18n' }).then(function(r){
          for (var k in appCats) delete appCats[k];
          var c = (r && r.catalogs) || {};
          for (var l in c) if (c[l] && typeof c[l] === 'object') appCats[l] = c[l];
          appOrder = (r && r.order) || null; bindFmt();
          return JSON.parse(JSON.stringify(loc));
        }, function(){ return JSON.parse(JSON.stringify(loc)); });
        return catP;
      }
      function setLocale(next){
        loc = next; var had = !!catP; catP = null; appOrder = null; bindFmt();
        (had ? loadCats() : Promise.resolve()).then(function(){
          var snap = JSON.parse(JSON.stringify(loc));
          for (var i = 0; i < locCbs.length; i++) { try { locCbs[i](snap); } catch (e) {} }
          try { window.dispatchEvent(new CustomEvent('gifos:localechange', { detail: snap })); } catch (e) {}
        });
      }
      // onPart: an OPTIONAL callback kept on THIS side of the wall. A function
      // cannot cross postMessage, so the app hands it to rpc() and the runtime
      // sends back plain 'part' messages carrying the id — the callback is
      // looked up here and called. Used by streaming chat (gifos.ai.chat's
      // onDelta); the promise still resolves once, with the whole answer.
      function rpc(msg, onPart){ return new Promise(function(res, rej){
        var id = 'r'+Math.random().toString(36).slice(2);
        pending[id] = { res: res, rej: rej, part: typeof onPart === 'function' ? onPart : null };
        parent.postMessage(Object.assign({ ns:'gifos', id:id }, msg), '*');
      }); }
      // Several getAlls can be in flight: every put asks for a fresh paint.
      // A slower answer from an earlier put used to land last and paint over
      // the newer rows. The last write of a round (dawn) then stuck on the
      // previous screen, because nothing else was left to ask for a paint.
      // So every ask is numbered, and a subscriber is never handed an answer
      // OLDER than one it has already been shown.
      // The test is against what was SHOWN, not against the newest ASK: in a
      // busy shared room the changes arrive faster than one answer can come
      // back, and "only the newest ask may paint" then drops every answer,
      // so the subscriber stops hearing the collection at all.
      var dbWave = {};
      function paintIf(sub, wave, rows){
        if (wave <= sub.shown) return;
        sub.shown = wave;
        sub.cb(rows);
      }
      function refresh(collection){
        var list = subs[collection]||[];
        if (!list.length) return;
        var wave = (dbWave[collection] = (dbWave[collection]||0) + 1);
        list.forEach(function(sub){
          rpc({ type:'db', op:'getAll', collection:collection }).then(function(rows){
            paintIf(sub, wave, rows);
          });
        });
      }
      window.addEventListener('message', function(e){
        // Only the OS speaks to this frame: a popup this app opened holds
        // window.opener and could otherwise inject replies and db-change frames.
        if (e.source !== window.parent) return;
        var d = e.data; if(!d || d.ns!=='gifos') return;
        if(d.type==='reply' && pending[d.id]){
          d.ok ? pending[d.id].res(d.result) : pending[d.id].rej(new Error(d.error));
          delete pending[d.id];
        }
        // A partial result for a call still in flight. Never resolves and never
        // rejects: a stream that dies mid-answer still lands on the reply.
        // Text parts are chat deltas; a 'shot' part is one camera-studio
        // capture, delivered the moment it is taken.
        if(d.type==='part' && pending[d.id] && pending[d.id].part){
          try { pending[d.id].part(d.shot !== undefined ? d.shot : (d.text || '')); } catch(err){}
        }
        if(d.type==='identity'){
          var cbs = window.__gifosIdentCbs || [];
          for (var ii = 0; ii < cbs.length; ii++) { try { cbs[ii](d.identity); } catch (err) {} }
        }
        if(d.type==='contacts-message'){ (window.__gifosInboxCbs || []).slice().forEach(function(f){ try { f(); } catch(err){} }); }
        if(d.type==='locale' && d.locale){ setLocale(d.locale); }
        if(d.type==='display' && d.display){
          DISPLAY = d.display;
          try { applyDisplay(document.documentElement, DISPLAY); } catch(err){}
          var ds = JSON.parse(JSON.stringify(DISPLAY));
          for (var di = 0; di < dispCbs.length; di++) { try { dispCbs[di](ds); } catch (err) {} }
          try { window.dispatchEvent(new CustomEvent('gifos:displaychange', { detail: ds })); } catch (err) {}
        }
        if(d.type==='room' && d.state){ roomLast = d.state; for (var ri = 0; ri < roomCbs.length; ri++) { try { roomCbs[ri](JSON.parse(JSON.stringify(d.state))); } catch (err) {} } }
        if(d.type==='db-change'){
          if(d.collection==='*'){ Object.keys(subs).forEach(refresh); }
          else refresh(d.collection);
        }
        if(d.type==='back'){ backCbs.forEach(function(cb){ try { cb(); } catch(e){} }); }
        // Remote Control: a touch the person made on their own phone, aimed at this app's screen. Only the OS (this
        // frame's parent) sends it; the app gets ordinary pointer, mouse and click events at that point.
        if(d.type==='rc-input' && d.ev && typeof d.ev.x==='number' && typeof d.ev.y==='number' && d.ev.x>=0 && d.ev.x<=1 && d.ev.y>=0 && d.ev.y<=1){
          (function(){
            var rx = d.ev.x * window.innerWidth, ry = d.ev.y * window.innerHeight, el = document.elementFromPoint(rx, ry);
            if (!el) return;
            var o = { bubbles:true, cancelable:true, composed:true, clientX:rx, clientY:ry, pointerId:1, pointerType:'touch', isPrimary:true, view:window, button:0 };
            ['pointerdown','mousedown','pointerup','mouseup'].forEach(function(t){ try { el.dispatchEvent(new (/^pointer/.test(t) ? PointerEvent : MouseEvent)(t, o)); } catch(e){} });
            if (d.ev.t === 'press') { try { el.dispatchEvent(new MouseEvent('contextmenu', o)); } catch(e){} return; }
            if (el.focus) { try { el.focus(); } catch(e){} }
            try { el.dispatchEvent(new MouseEvent('click', o)); } catch(e){}
          })();
        }
        // The meeting's floating window shows a shared app: the OS asks for one picture of the app's own drawing (its
        // largest visible canvas or video, at most 480 px on the long side). Nothing else in the page is read; an app
        // that draws no canvas gets its name card in the float instead.
        if(d.type==='pipframe'){
          (function(){
            var best = null, area = 0, els = document.querySelectorAll('canvas,video');
            // the largest one on screen; a frame laid out at no size (the meeting shows something else) is judged by pixels
            for (var i = 0; i < els.length; i++) { var r = els[i].getBoundingClientRect(), a = Math.max(0, r.width) * Math.max(0, r.height); if (a > area && r.bottom > 0 && r.right > 0) { area = a; best = els[i]; } }
            if (!best) for (var j = 0; j < els.length; j++) { var px = (els[j].videoWidth || els[j].width || 0) * (els[j].videoHeight || els[j].height || 0); if (px > area) { area = px; best = els[j]; } }
            var none = function(){ try { window.parent.postMessage({ ns:'gifos', type:'pipframe', none:1 }, '*'); } catch(e){} };
            if (!best || area < 64 || typeof createImageBitmap !== 'function') return none();
            var w = best.videoWidth || best.width, h = best.videoHeight || best.height;
            if (!(w > 0 && h > 0)) return none();
            var k = Math.min(1, 480 / Math.max(w, h));
            createImageBitmap(best, { resizeWidth: Math.max(2, Math.round(w * k)), resizeHeight: Math.max(2, Math.round(h * k)) }).then(function(b){
              try { window.parent.postMessage({ ns:'gifos', type:'pipframe', bmp:b }, '*', [b]); } catch(e){ none(); }
            }, none);
          })();
        }
        if(d.type==='meet-event' && d.event){
          var ev = d.event, list = [];
          if (ev.type === 'transcript') list = meetHears.tr;
          else if (ev.type === 'participants') list = meetHears.pe;
          else if (ev.type === 'chat') list = meetHears.ch;
          else if (ev.type === 'xfer') list = meetHears.xf;
          else if (ev.type === 'hostWake') list = meetHears.hw;
          else if (ev.type === 'rebroadcast') list = meetHears.rb;
          for (var mi = 0; mi < list.length; mi++) { try { list[mi](ev); } catch (err) {} }
        }
        // Provider service plumbing (docs/providers.md): when this app is
        // mounted as a hidden provider service, the runtime forwards brokered
        // AI calls here as provider-request; the handler registered via
        // gifos.provider.serve answers, and the result crosses back as
        // provider-result. In a normal app mount these never arrive.
        if(d.type==='provider-request'){
          var h = provHandlers && provHandlers[d.role];
          var send = function(p){ parent.postMessage(Object.assign({ ns:'gifos', type:'provider-result', id:d.id }, p), '*'); };
          if (typeof h !== 'function') { send({ ok:false, error:'This provider does not serve "'+d.role+'".' }); return; }
          // ctx.progress(note, frac) — re-arms the OS's idle clock AND says what
          // is happening. The note is shown to the user by the OS, not by the
          // asking app: an on-device model can take minutes to warm up, and
          // every app that asks for AI would otherwise have to grow its own
          // "please wait" out of nothing. Both arguments are optional; a bare
          // progress() is still just a heartbeat.
          //
          // ctx.delta(text) — the ANSWER as it is written, one fragment at a
          // time. A provider that generates token by token (all three offline
          // LLMs do) had nowhere to put those tokens: they were accumulated
          // privately and handed over in one lump at the end, so an on-device
          // model that took six minutes showed nothing for six minutes. This is
          // the same fragment channel a streaming HTTP endpoint gets — it comes
          // out of the asking app's gifos.ai.chat onDelta, indistinguishable
          // from a cloud stream. Optional: a provider that never calls it is
          // exactly as correct as before, just silent until it finishes.
          var ctx = { progress: function(note, frac){ try { parent.postMessage({ ns:'gifos', type:'provider-progress', id:d.id,
            note: note == null ? '' : String(note).slice(0, 120),
            frac: (typeof frac === 'number' && isFinite(frac)) ? Math.max(0, Math.min(1, frac)) : null }, '*'); } catch(e){} },
            delta: function(text){ if (text == null || text === '') return;
              try { parent.postMessage({ ns:'gifos', type:'provider-delta', id:d.id, text: String(text) }, '*'); } catch(e){} } };
          Promise.resolve().then(function(){ return h(d.req || {}, ctx); })
            .then(function(result){ send({ ok:true, result:result }); })
            .catch(function(err){ send({ ok:false, error:String(err && err.message || err) }); });
        }
      });
      var provHandlers = null;
      var meetHears = { tr: [], pe: [], ch: [], xf: [], hw: [], rb: [] };
      var roomCbs = [], roomLast = null;
      // Android Chrome only lets the container's Back trap "stick" once the page
      // has real user activation, and the user touches the APP, not the frame
      // around it — those gestures never reach the parent. Ping the container on
      // interaction so it can arm the trap under fresh activation
      // (a same-origin gesture propagates activation to our parent too).
      //
      // NOT once-only, AND THAT IS THE POINT NOW. (No backticks in here: this
      // whole shim is a TEMPLATE LITERAL, and one in a comment ends it — the
      // file then fails to parse and every app mounts into nothing.)
      // DOM events do not cross a
      // document boundary at all, so a person playing an app on a phone touches
      // the screen a hundred times a minute and the page AROUND the app sees
      // exactly none of it. The container's parked-phone timer — three minutes
      // with no touch and no speech, which means nobody is holding this phone —
      // therefore fired on somebody in the middle of a game (measured
      // 2026-08-17: "😴 Phone looks parked" during a live deathmatch). One ping
      // per interaction was never about the count; it was about the FIRST one
      // arming the trap. A ping that repeats also re-arms a trap whose entry
      // has since been spent, which the once-only version could not do.
      //
      // Throttled to 20s: the clock upstairs is measured in minutes, so this is
      // a handful of postMessages an hour, not one per touch.
      var lastActivePing = 0;
      ['pointerdown','touchstart','keydown'].forEach(function(ev){
        window.addEventListener(ev, function(){
          var now = Date.now();
          if (now - lastActivePing < 20000) return;
          lastActivePing = now;
          try { parent.postMessage({ ns:'gifos', type:'uiactive' }, '*'); } catch(e){}
        }, { capture:true, passive:true });
      });
      // THE HAND IS IN THE APP. A frame in its own process is all the page around it knows: Chromium sends that page no pointer event
      // and no :hover when the mouse goes in, so a meeting could not put its floating bar away. The mouse moving here (ten times a
      // second at most) and every press say so, with the browser's own time, as a page may hear of it after the hand has left again.
      // ONLY THE HAND SAYS IT, NEVER THE APP, or an app could keep the meeting's Mute and Camera away from a person: only events the
      // browser made count (isTrusted cannot be faked or shadowed), heard here before any listener of the app's, read with the
      // browser's own functions taken before app code runs, and sent with the mount's secret.
      try { (function(){
        var AP = Reflect.apply, get = function(P, k){ return Object.getOwnPropertyDescriptor(P, k).get; }, T0 = performance.timeOrigin;
        var TIME = get(Event.prototype, 'timeStamp'), KIND = get(PointerEvent.prototype, 'pointerType'), last = -1e9;
        var hand = function(at, press){ toOS({ ns:'gifos', type:'hand', gen: GEN, nonce: NONCE, press: press, at: T0 + at }, '*'); };
        window.addEventListener('pointermove', function(e){ if (!e.isTrusted || AP(KIND, e, []) !== 'mouse') return; var at = AP(TIME, e, []); if (at - last < 100) return; last = at; hand(at, false); }, { capture:true, passive:true });
        window.addEventListener('pointerdown', function(e){ if (e.isTrusted) hand(AP(TIME, e, []), true); }, { capture:true, passive:true });
      })(); } catch(e){}
      // window.alert DOES NOTHING in an app frame. The sandbox carries no
      // allow-modals, so Chrome logs "Ignored call to 'alert()'" and returns
      // without showing anything. Ported apps lean on it as their only way to
      // say something went wrong or cannot be done — 35 call sites across 15
      // apps when this was written, most inside vendored engines nobody is
      // going to rewrite — and every one of those messages was invisible. A
      // person pressed a button, nothing happened, and the app had no way to
      // say why.
      //
      // So show it. The overlay lives in a SHADOW ROOT hung off
      // documentElement, not body: the app's own CSS cannot reach inside it,
      // and the app's own DOM does not change shape (a "body > *" selector or
      // a childNodes walk sees exactly what it saw before). It does not block
      // — nothing in a sandboxed frame can — but today's behaviour is already
      // "returns immediately", so no app's timing changes.
      //
      // window.confirm has the same problem and one extra constraint: its
      // contract is a SYNCHRONOUS boolean, so no dialog-and-await replacement
      // can honour it. Ignored, it returns FALSE, which means every action an
      // app guards with it is unreachable — a board that cannot be deleted, a
      // game that cannot be restarted, a plan that cannot be stopped.
      //
      // Answer it as a two-press confirm, which IS synchronous. The first call
      // shows the question and returns false; a second call, with the same
      // text and after a FRESH user gesture, returns true. Requiring a new
      // gesture is what makes it safe: code that loops over a list inside one
      // click can never talk itself into a yes, because the gesture counter
      // has not moved. A person pressing the same button twice gets exactly
      // what they asked for.
      //
      // prompt() is left alone. There is no way to invent a string
      // synchronously, and guessing one is worse than not answering.
      (function(){
        var host = null, box = null, hideTimer = 0;
        function ensure(){
          if (host && host.isConnected) return;
          host = document.createElement('gifos-alert');
          host.style.cssText = 'all:initial;position:fixed;top:auto;right:0;bottom:0;left:0;z-index:2147483647';
          var root = host.attachShadow ? host.attachShadow({ mode:'closed' }) : host;
          box = document.createElement('div');
          box.setAttribute('role','alert');
          box.style.cssText = [
            'margin:0 auto 16px;max-width:min(34rem,calc(100vw - 24px));',
            'box-sizing:border-box;padding:12px 16px;border-radius:12px;',
            'background:#1b1b1f;color:#f4f4f5;border:1px solid #3f3f46;',
            'font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;',
            'box-shadow:0 12px 40px rgba(0,0,0,.5);text-align:center;',
            'white-space:pre-wrap;word-break:break-word;pointer-events:auto;cursor:pointer'
          ].join('');
          box.addEventListener('click', function(){ hide(); });
          root.appendChild(box);
          (document.documentElement || document.body).appendChild(host);
        }
        function hide(){ if (host && host.parentNode) host.parentNode.removeChild(host); host = null; box = null; }
        function show(text, ms){
          ensure();
          box.textContent = text;
          clearTimeout(hideTimer);
          hideTimer = setTimeout(hide, ms);
        }
        window.alert = function(msg){
          try { show(msg === undefined ? '' : String(msg), 6000); } catch(e){}
        };
        var gestures = 0;
        ['pointerdown','keydown','touchstart'].forEach(function(ev){
          window.addEventListener(ev, function(e){ if (e.isTrusted) gestures++; }, { capture:true, passive:true });
        });
        var armed = null;
        window.confirm = function(msg){
          var text = msg === undefined ? '' : String(msg);
          var now = Date.now();
          if (armed && armed.text === text && armed.gesture !== gestures && now - armed.at < 8000) {
            armed = null;
            try { hide(); } catch(e){}
            return true;
          }
          armed = { text: text, gesture: gestures, at: now };
          try { show(text + '\\n\\nPress again to confirm.', 8000); } catch(e){}
          return false;
        };
      })();
      // ---- files out: gifos.file.save and the a[download] links apps already use ----
      function toSaveBytes(d){
        if (d instanceof ArrayBuffer) return Promise.resolve(d);
        if (ArrayBuffer.isView(d)) return Promise.resolve(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
        if (typeof Blob !== 'undefined' && d instanceof Blob) return d.arrayBuffer();
        if (typeof d === 'string') return Promise.resolve(new TextEncoder().encode(d).buffer);
        return Promise.reject(new Error('gifos.file.save: data must be an ArrayBuffer, typed array, Blob or text.'));
      }
      // A sandboxed frame's own download is unreliable (some browsers drop it,
      // and a WebView in the GifOS Meet app has nowhere to put it), so a click
      // on an a[download] whose link is a blob: or data: URL is turned into
      // gifos.file.save, and the OS saves it the platform's way. Apps need no
      // change. Covered: a click on a link in the page (real or synthetic, as
      // long as nothing called preventDefault), a.click() and a dispatched
      // click on a link that is not in the page (FileSaver.js does that). The
      // Blob behind a blob: URL is remembered from createObjectURL, so the
      // common "click, then revoke at once" still has its bytes.
      (function saveLinks(){
        var made = new Map();
        var mk = URL.createObjectURL, rv = URL.revokeObjectURL;
        URL.createObjectURL = function(o){
          var u = mk.apply(URL, arguments);
          try { if (typeof Blob !== 'undefined' && o instanceof Blob) made.set(u, o); } catch(e){}
          return u;
        };
        // A revoked URL's Blob is kept for the last few revokes only (the click that
        // revoked it at once still finds it); older ones are let go.
        var gone = [];
        URL.revokeObjectURL = function(u){
          if (made.has(u) && gone.indexOf(u) < 0) { gone.push(u); if (gone.length > 8) made.delete(gone.shift()); }
          return rv.apply(URL, arguments);
        };
        function dataBlob(href){
          var c = href.indexOf(','); if (c < 0) return null;
          var head = href.slice(5, c), body = href.slice(c + 1);
          var parts = head.split(';'), mime = parts[0] || 'text/plain';
          if (parts.indexOf('base64') >= 0) {
            var bin = atob(decodeURIComponent(body)), u = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            return new Blob([u], { type: mime });
          }
          return new Blob([decodeURIComponent(body)], { type: mime });
        }
        function take(a){
          if (!a || !a.hasAttribute || !a.hasAttribute('download')) return false;
          var href = String(a.href || '');
          var isData = /^data:/i.test(href), isBlob = /^blob:/i.test(href);
          if (!isData && !isBlob) return false;
          var name = a.getAttribute('download') || '';
          var got = isData ? Promise.resolve().then(function(){ return dataBlob(href); })
            : made.has(href) ? Promise.resolve(made.get(href))
            : fetch(href).then(function(r){ return r.blob(); });
          got.then(function(b){
            if (!b) throw new Error('unreadable link');
            return window.gifos.file.save(name || 'download', b.type || 'application/octet-stream', b);
          }).catch(function(e){ try { console.warn('download not saved: ' + (e && e.message || e)); } catch(x){} });
          return true;
        }
        var Anchor = window.HTMLAnchorElement && HTMLAnchorElement.prototype;
        if (!Anchor) return;
        // A link in the page: let the click run through the app's own listeners,
        // and take it last (bubbling on window), only if nobody cancelled it.
        window.addEventListener('click', function(e){
          if (e.defaultPrevented) return;
          var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
          if (a && take(a)) e.preventDefault();
        });
        // A link not in the page: its click event never reaches window.
        var click0 = Anchor.click;
        Anchor.click = function(){
          if (!this.isConnected && take(this)) return;
          return click0.apply(this, arguments);
        };
        var disp0 = EventTarget.prototype.dispatchEvent;
        EventTarget.prototype.dispatchEvent = function(ev){
          if (ev && ev.type === 'click' && this instanceof HTMLAnchorElement && !this.isConnected && take(this)) return false;
          return disp0.apply(this, arguments);
        };
      })();
      window.gifos = {
        db: function(collection){ return {
          put:    function(item){ return rpc({type:'db',op:'put',collection:collection,value:item}); },
          get:    function(id){   return rpc({type:'db',op:'get',collection:collection,key:id}); },
          getAll: function(){     return rpc({type:'db',op:'getAll',collection:collection}); },
          delete: function(id){   return rpc({type:'db',op:'delete',collection:collection,key:id}); },
          // settled(id): did the host's own state take my write to this record? Resolves true (or null when
          // there is nothing to wait for) once it did, false when the retries ran out. put() resolves at once.
          settled: function(id){  return rpc({type:'db',op:'settled',collection:collection,key:id}); },
          // Set one record's visibility: 'private' | 'read-only' | 'read-write'.
          // Owner-only — the host runs it; on a guest it is refused. Use it to
          // "make visible" (opt a private item in) or to flip who may write.
          setVisibility: function(id, level){ return rpc({type:'db',op:'setVisibility',collection:collection,key:id,value:level}); },
          subscribe: function(cb){ var sub = { cb: cb, shown: 0 };
            (subs[collection]=subs[collection]||[]).push(sub);
            var wave = (dbWave[collection] = (dbWave[collection]||0) + 1);
            rpc({type:'db',op:'getAll',collection:collection}).then(function(rows){
              paintIf(sub, wave, rows);
            }); }
        }; },
        // The bridge hands back the RAW BYTES and the decode happens here, so the
        // response behaves like a real one: .text()/.json() for APIs, and
        // .arrayBuffer()/.blob() for binary (map tiles, images, audio). Pair a
        // blob with URL.createObjectURL — the app CSP allows blob: for img/media.
        // Decoding lazily means a JSON call never touches the binary path, and a
        // tile fetch never builds a throwaway string.
        fetch: function(url, opts){ opts=opts||{};
          return rpc({type:'fetch',url:url,method:opts.method||'GET',headers:opts.headers||{},body:opts.body||null,proxy:!!opts.proxy})
            .then(function(r){
              var txt = null; // memoized: re-reading a Response is a convenience here, not an error
              function asText(){ if (txt === null) txt = new TextDecoder().decode(new Uint8Array(r.bytes)); return txt; }
              // Header names come from the Headers iterator, so they are lower-cased.
              var mime = (r.headers && r.headers['content-type']) || '';
              return { status:r.status, headers:r.headers, ok:r.status>=200&&r.status<300,
                json:function(){return Promise.resolve(JSON.parse(asText()));},
                text:function(){return Promise.resolve(asText());},
                arrayBuffer:function(){return Promise.resolve(r.bytes);},
                blob:function(){return Promise.resolve(new Blob([r.bytes], { type: mime }));} };
            });
        },
        save: function(){ return rpc({type:'save'}); },
        // Hand the person a file (an export, a picture, a document):
        //   gifos.file.save(name, mime, data[, { share:true }])
        // data: ArrayBuffer, typed array, Blob or text. The OS does what the
        // platform wants: a browser download on the web, the system save sheet
        // (Android) or share sheet with Save to Files (iOS) in the GifOS Meet
        // app. Resolves { state:'downloaded'|'saved'|'shared'|'cancelled', name }.
        // Needs a tap or click since the page opened. A plain a[download] click
        // on a blob: or data: link takes the same road (see saveLinks below).
        file: {
          save: function(name, mime, data, opts){
            return toSaveBytes(data).then(function(buf){
              var t = (data && data.type && typeof data.type === 'string') ? data.type : '';
              return rpc({ type:'fileSave', name: name == null ? '' : String(name), mime: String(mime || t || ''), bytes: buf, share: !!(opts && opts.share) });
            });
          }
        },
        // Hash-pinned assets (gifos-assets.js): bytes the OS downloaded FOR
        // this app (required pins at install/boot, optional pins when this
        // call names them). Returns an ArrayBuffer. A miss after the OS has
        // tried names the fix rather than hanging.
        assets: function(path){ return rpc({type:'asset', path:path}).then(function(r){ return r.bytes; }); },
        // Is that pin already on this computer? Answers without downloading —
        // an app with a library of optional packs asks this to draw its
        // shelf, where gifos.assets() would start the download. Sealed files
        // (.assets/ inside the GIF) are always present.
        assetHas: function(path){ return rpc({type:'asset-has', path:path}).then(function(r){ return !!(r && r.present); }); },
        info: function(){ return rpc({type:'info'}); },
        me: function(){ return rpc({type:'me'}); },
        // capabilities.remoteAware: is my person using this computer from their phone (Remote Control), and is that link
        // reconnecting? { remote, reconnecting }, both false unless the person allows it for this app.
        remoteState: function(){ return rpc({type:'remote-state'}); },
        // gifos.room (manifest "room"): the OS runs the session. state() / subscribe(cb) read it; join, leave,
        // move, newRound and seat ask the app's owner, and resolve once the owner took them (or reject with a
        // sentence to show). people() is the room's roster, read-only: the same people state().people lists.
        room: {
          state: function(){ return roomLast ? Promise.resolve(JSON.parse(JSON.stringify(roomLast))) : rpc({type:'room', op:'state'}); },
          subscribe: function(cb){
            if (typeof cb !== 'function') return function(){};
            roomCbs.push(cb);
            (roomLast ? Promise.resolve(roomLast) : rpc({type:'room', op:'state'})).then(function(st){ if (roomCbs.indexOf(cb) >= 0 && st) { try { cb(JSON.parse(JSON.stringify(roomLast || st))); } catch (e) {} } }, function(){});
            return function(){ var i = roomCbs.indexOf(cb); if (i >= 0) roomCbs.splice(i, 1); };
          },
          join: function(seat){ return rpc({type:'room', op:'join', seat: seat == null ? null : String(seat)}); },
          leave: function(){ return rpc({type:'room', op:'leave'}); },
          move: function(collection, record, opts){ return rpc({type:'room', op:'move', collection: String(collection), value: record, keep: !!(opts && opts.keep)}); },
          newRound: function(collection, record, opts){ return rpc({type:'room', op:'newRound', collection: collection == null ? null : String(collection), value: record == null ? null : record, first: opts && opts.first != null ? String(opts.first) : null}); },
          seat: function(id, seat){ return rpc({type:'room', op: seat === null ? 'unseat' : 'seat', who: String(id), seat: seat == null ? null : String(seat)}); },
          deny: function(id){ return rpc({type:'room', op:'deny', who: String(id)}); }
        },
        people: function(){ return rpc({type:'room', op:'state'}).then(function(st){ return st && st.people ? st.people : []; }); },
        // capabilities.stage (docs/app-mesh.md "Apps that order the stage"): in a
        // meeting, name up to two people (meeting ids from state().me) in stage
        // order, first = on now, second = up next. Each person's own meeting page
        // steps them up or down; nothing happens outside a meeting.
        stage: {
          state: function(){ return rpc({type:'stage', op:'state'}); },
          want: function(ids){ return rpc({type:'stage', op:'want', ids: Array.isArray(ids) ? ids.slice(0, 2).map(String) : []}); }
        },
        // The person's language and region: { tag, language, region, ui,
        // hourCycle, timeZone, ... } (BCP 47 tag; pass it to Intl). Sync.
        // Compact mode on a phone: { compact, scale, space, tap, textMin,
        // inputText }. Sync; the same values are on <html> (data-compact,
        // --gifos-scale, --gifos-space, --gifos-tap, --gifos-text-min,
        // --gifos-input-text).
        display: function(){ return JSON.parse(JSON.stringify(DISPLAY)); },
        // cb(display) when it changes (a phone turned, text size changed).
        onDisplayChange: function(cb){
          if (typeof cb !== 'function') return function(){};
          dispCbs.push(cb);
          return function(){ var i = dispCbs.indexOf(cb); if (i >= 0) dispCbs.splice(i, 1); };
        },
        locale: function(){ return JSON.parse(JSON.stringify(loc)); },
        // cb(locale) after the person changes it; returns an unsubscribe.
        onLocaleChange: function(cb){
          if (typeof cb !== 'function') return function(){};
          locCbs.push(cb);
          return function(){ var i = locCbs.indexOf(cb); if (i >= 0) locCbs.splice(i, 1); };
        },
        // Words and formats in that locale. load() fetches this app's
        // catalogs (i18n/<locale>.json in the GIF); t(key, params) reads them,
        // ICU plurals included, falling back to en and then to the key.
        i18n: {
          load: loadCats,
          t: function(key, params){ return tFn(key, params); },
          format: function(msg, params){ return I18 ? I18.format(msg, params, loc.tag, (appOrder && appOrder[0]) || loc.ui) : String(msg); },
          fmt: fmtObj,
          missing: function(){ return Object.keys(appMiss).sort(); }
        },
        onIdentity: function(cb){
          if (typeof cb !== 'function') return function(){};
          if (!window.__gifosIdentCbs) window.__gifosIdentCbs = [];
          window.__gifosIdentCbs.push(cb);
          rpc({type:'me'}).then(function(id){ try { cb(id); } catch (e) {} });
          return function(){
            var i = window.__gifosIdentCbs.indexOf(cb);
            if (i >= 0) window.__gifosIdentCbs.splice(i, 1);
          };
        },
        // What the LINK that opened this app asked for — an object of the
        // arguments declared in this app's manifest "launch" block, or null if
        // the link said nothing (the ordinary case) or the person declined.
        // It RESOLVES LATE on purpose: the OS is showing the "this link would
        // like to…" sheet, and the answer arrives when they tap. So call it at
        // boot, and treat null as "open normally" — never wait for it before
        // drawing something.
        launch: function(){ return rpc({type:'launch'}); },
        setName: function(n){ return rpc({type:'setName', name:n}); },
        setAvatar: function(url){ return rpc({type:'setAvatar', url:url==null?'':String(url)}); },
        // APP -> APP HANDOFF (manifest "handoff", docs/app-handoff.md). One
        // structured document, of a kind GifOS itself names, put on a shelf
        // the OS owns so another app can pick it up. Neither app can read the
        // other's storage — that has never been possible and still isn't.
        //   offer(kind, doc) -> { ok:true } | { ok:false, reason:'declined' }
        //     raises a sheet showing the document before anything is written.
        //   take(kind)       -> { kind, doc, from:{appId,name}, at } | null
        // Declare the kinds you use: "handoff": { "offers":[], "takes":[] }.
        handoff: {
          offer: function(kind, doc){ return rpc({type:'handoffOffer', kind:kind, doc:doc}); },
          take:  function(kind){ return rpc({type:'handoffTake', kind:kind}); }
        },
        // Brokered device capture. The app never touches the camera/mic: it asks
        // the GifOS computer for a CLIP, which records it behind a visible
        // indicator and hands back { bytes:ArrayBuffer, mime, durationMs }.
        // Needs the matching manifest capability (microphone / camera).
        recordAudio: function(opts){ return rpc(Object.assign({type:'capture',media:'audio'}, opts||{})); },
        recordVideo: function(opts){ return rpc(Object.assign({type:'capture',media:'video'}, opts||{})); },
        takePhoto:   function(opts){ return rpc(Object.assign({type:'capture',media:'photo'}, opts||{})); },
        // Full-screen camera studio in the trusted parent (never a live stream
        // in the sandbox). cameraInfo probes devices then stops the tracks.
        // A studio session can hold MANY captures: pass onShot to receive each
        // one the moment it is taken. The promise still settles once, with the
        // last capture (or rejects "Capture cancelled." if there were none).
        cameraInfo: function(){ return rpc({type:'cameraInfo'}); },
        camera: function(opts, onShot){ opts=opts||{};
          return rpc({type:'capture',studio:true, mode:opts.mode, facing:opts.facing, filter:opts.filter, timer:opts.timer, aspect:opts.aspect, grid:opts.grid, audio:opts.audio, maxSeconds:opts.maxSeconds},
            typeof onShot==='function'?onShot:null); },
        // Deposit bytes into the seeded My Media library (and this app's roll
        // if it declared one). The app cannot name another icon's db.
        // open() asks the OS to switch this tab to the My Media app itself —
        // solo mounts only, so a shared room is never navigated away.
        library: { put: function(item){ item=item||{};
          return rpc({type:'libraryPut', bytes:item.bytes, mime:item.mime, name:item.name, mediaType:item.type, category:item.category, thumb:item.thumb}); },
          open: function(){ return rpc({type:'libraryOpen'}); } },
        // Device motion. Granted via the iframe allow-policy when the manifest
        // declares "motion"; this helper does the iOS permission dance and hands
        // you {alpha,beta,gamma} (orientation) or acceleration on each tick.
        motion: function(cb, which){ return (function(){
          if (typeof cb !== 'function') return function(){};
          var evt = which === 'accel' ? 'devicemotion' : 'deviceorientation';
          function attach(){ window.addEventListener(evt, cb); }
          var DO = window.DeviceOrientationEvent, DM = window.DeviceMotionEvent;
          var needsAsk = which === 'accel' ? (DM && DM.requestPermission) : (DO && DO.requestPermission);
          if (needsAsk) { try { needsAsk.call(which==='accel'?DM:DO).then(function(s){ if(s==='granted') attach(); }).catch(function(){}); } catch(e){ attach(); } }
          else attach();
          return function(){ window.removeEventListener(evt, cb); };
        })(); },
        // AI, provided by the GifOS computer (the user configures endpoints +
        // keys in Settings; the app NEVER sees a key). OpenAI-shaped. Needs the
        // "ai" capability. model is a role: 'smartest'|'cheapest' for text, etc.
        ai: {
          models: function(){ return rpc({type:'ai',op:'models'}); },
          // chat(o) — o.onDelta(piece) is OPTIONAL. Pass it and the computer
          // streams the answer token by token as it arrives; the promise still
          // resolves once with the complete { text }. An endpoint that ignores
          // stream:true, or a Provider app (which answers in one piece), simply
          // never calls onDelta — so an app that renders deltas AND writes
          // r.text at the end works either way. Nothing else changes.
          chat:   function(o){ o = o || {}; var onDelta = o.onDelta;
                    var msg = Object.assign({type:'ai',op:'chat'}, o); delete msg.onDelta;
                    if (typeof onDelta === 'function') msg.stream = true;
                    return rpc(msg, onDelta); },
          tts:    function(o){ return rpc(Object.assign({type:'ai',op:'tts'}, o||{})); },
          stt:    function(o){ return rpc(Object.assign({type:'ai',op:'stt'}, o||{})); },
          image:  function(o){ return rpc(Object.assign({type:'ai',op:'image'}, o||{})); },
          imageToVideo: function(o){ return rpc(Object.assign({type:'ai',op:'image_to_video'}, o||{})); },
          video:  function(o){ return rpc(Object.assign({type:'ai',op:'video'}, o||{})); }
        },
        // Any keyed third-party API (beyond OpenAI-shaped ones) the user has set
        // up in Settings → Third-party APIs. The GifOS computer attaches the
        // credential and pins the call to that API's OWN host — the app never
        // sees the key and can't redirect it. Needs the manifest to declare the
        // API's name under capabilities.api. req: { path, method, query, headers,
        // body, as:'json'|'text'|'bytes' }. Returns { status, ok, json|text|bytes }.
        api: function(name, req){ return rpc(Object.assign({type:'api', name:name}, req||{})); },
        // Ask whether a third-party API the app declared is actually set up
        // (base URL present) — WITHOUT revealing the key. Lets an app tell the
        // user up front "add your Deepgram key in Settings" instead of failing
        // mid-task. Returns true/false.
        apiReady: function(name){ return rpc({type:'apiReady', name:name}); },
        // Ask GifOS to show its own "set this up" prompt for an API / AI model.
        // The generic instructions are GifOS's (consistent across apps); pass an
        // optional hint for app-specific extras ("new accounts include credit").
        // Also fires automatically when a gifos.api / gifos.ai call hits missing
        // config — so an app can just make the call and let GifOS handle it.
        apiSetup: function(name, hint){ return rpc({type:'apiSetup', name:name, hint:hint}); },
        // role is an AI type ('smartest'|'cheapest'|'tts'|'stt'|'image'|'video'…)
        // so GifOS names exactly which model to set up; omit for a generic prompt.
        aiSetup: function(role, hint){ return rpc({type:'aiSetup', role:role, hint:hint}); },
        // Internal: the GifOS-injected in-app agent (capabilities.agent) brokers
        // its Smartest-model calls through here so the KEY never enters this
        // sandbox. Not part of the public app API.
        _agentChat: function(messages){ return rpc({type:'agentChat', messages:messages}); },
        // Provider apps (manifest "provides", docs/providers.md): register the
        // role handlers this app serves when the OS mounts it as a service.
        // Keyed by AI role ('tts', 'smartest', …); each handler takes the
        // request and returns the same shape the endpoint broker would
        // ({ bytes, mime } for tts, { text } for chat/stt, …). Calling this in
        // a normal (visible) mount is harmless — requests only ever arrive in
        // a service mount.
        // Data providers (docs/providers.md): contacts come only through a picker the person drives; every call is
        // checked against the provider's permission list, and the person is asked when the list has no answer.
        contacts: {
          pick: function(o){ return rpc({type:'data',role:'contacts',op:'pick',multiple: !(o && o.multiple === false)}); },
          send: function(id, msg){ return rpc({type:'data',role:'contacts',op:'send',handle:id,msg:msg}); },
          onMessage: function(cb){
            if (typeof cb !== 'function') return function(){};
            var seen = {};
            var pull = function(){ rpc({type:'data',role:'contacts',op:'inbox'}).then(function(list){ (list||[]).forEach(function(m){ if (seen[m.id]) return; seen[m.id]=1; try { cb(m); } catch(e){} }); }, function(){}); };
            (window.__gifosInboxCbs = window.__gifosInboxCbs || []).push(pull);
            pull();
            return function(){ var a = window.__gifosInboxCbs, i = a.indexOf(pull); if (i >= 0) a.splice(i, 1); };
          },
          ack: function(msgId){ return rpc({type:'data',role:'contacts',op:'ack',msgId:msgId}); }
        },
        calendar: {
          events:   function(r){ r = r || {}; return rpc({type:'data',role:'calendar',op:'events',from:r.from,to:r.to}); },
          freeBusy: function(r){ r = r || {}; return rpc({type:'data',role:'calendar',op:'freeBusy',from:r.from,to:r.to}); },
          add:      function(ev){ return rpc({type:'data',role:'calendar',op:'add',event:ev}); }
        },
        provider: {
          grants: function(){ return rpc({type:'data',role:'provider',op:'grants'}); },
          revoke: function(consumer, kind){ return rpc({type:'data',role:'provider',op:'revoke',consumer:consumer,kind:kind}); },
          serve: function(handlers){ provHandlers = handlers || {};
            try { parent.postMessage({ ns:'gifos', type:'provider-ready', roles:Object.keys(provHandlers) }, '*'); } catch(e){} }
        },
        // The container traps the browser Back button so an app is never blown
        // away by a reflex press. By default the press is swallowed; register a
        // callback to make Back meaningful (close a modal, back out a screen).
        onBack: function(cb){ if (typeof cb === 'function') backCbs.push(cb); },
        // Origin-wide storage usage/quota in bytes, so an app can warn a user
        // before they fill the computer up. Shared across all apps on this
        // origin (they live in one IndexedDB), not per-app.
        storage: function(){ return rpc({type:'storage'}); },
        // Payments (capabilities.pay, docs/payments.md). charge() asks the OS,
        // which shows ITS OWN sheet — verified author, amount, reason — and
        // moves the money only if the human approves. Resolves with a receipt;
        // REJECTS with "DECLINED_BY_USER" when they say no, which is a normal
        // outcome an app must handle, not an error to report. amount is a
        // decimal integer STRING of USDC base units ($1 = '1000000').
        // entitled(sku) answers from the OS's own record of what was bought on
        // THIS computer — the app must not keep its own copy in gifos.db,
        // because app state travels inside the shared GIF and a purchase must
        // not travel with it.
        charge: function(o){ return rpc(Object.assign({type:'charge'}, o||{})); },
        entitled: function(sku){ return rpc({type:'entitled', sku:sku}); },
        // The LICENSE id behind a purchased sku: the receipt's transaction id,
        // stable, unique per purchase, and the same on every computer this
        // receipt is restored to. Anchor saves / room identity / a server
        // account to it and a shared receipt becomes a shared IDENTITY — the
        // buyer's own — rather than a free copy. null until purchased.
        license: function(sku){ return rpc({type:'license', sku:sku}); },
        // THIS app's own payments on this computer, oldest first, read from
        // the OS's records (no server call): every charge, tips with no sku
        // included, and purchases restored from receipt files. Never another
        // app's. Each: { at (ms or null for an old record), amount (base
        // units string), currency ('USD'|'USDC'), rail, sku|null,
        // txs: [{ rail, id, role, verifyUrl }] }.
        purchases: function(){ return rpc({type:'purchases'}); },
        // PERMISSIONS this app sells (docs/app-permissions.md; the Rights wall): THIS app's own namespace only. A permission is
        // held only with evidence from the app's maker (a Base USDC payment bound to it, or the maker's signature), never by a
        // GifOS receipt. holderKey(): this person's key for this app alone; hold({line, evidence}); can(word); all() ->
        // [{word, by}]; proofFor(word, challenge) -> {line, by, evidence, holderSig}, which the maker's server checks with
        // js/gifos-app-perm.js verifyProof, trusting no GifOS server.
        rights: {
          holderKey: function(){ return rpc({type:'rights', op:'holderKey'}); },
          hold: function(x){ return rpc({type:'rights', op:'hold', x:x}); },
          can: function(word){ return rpc({type:'rights', op:'can', word:word}); },
          all: function(){ return rpc({type:'rights', op:'all'}); },
          proofFor: function(word, challenge){ return rpc({type:'rights', op:'proofFor', word:word, challenge:challenge}); },
        },
        // Meetings (capabilities.meet). The app never touches WebRTC: the host
        // page runs each meeting and this object is only messages. passwordOrLink
        // is a room password, or a pasted invite when it contains : / or #.
        // opts.bot defaults to true (no camera, bot badge). opts.control marks
        // the one meeting whose chat may carry remote commands (capabilities.remote).
        // opts.hb ({ claim } from a host's wake, onHostWake): the seat shows it so that host knows its bot is in the room.
        meet: {
          join: function(room, passwordOrLink, name, opts){
            opts = opts || {};
            var link = opts.link ? String(opts.link) : '';
            var password = opts.password ? String(opts.password) : '';
            var second = passwordOrLink == null ? '' : String(passwordOrLink);
            if (!link && !password && second) {
              if (/[:\/#]/.test(second)) link = second;
              else password = second;
            }
            var roomArg = room == null ? '' : String(room);
            if (!link && roomArg && /[:\/#]/.test(roomArg)) { link = roomArg; roomArg = ''; }
            return rpc({ type:'meet', op:'join', room: roomArg, link: link, password: password,
              name: name == null ? '' : String(name), bot: opts.bot !== false, control: !!opts.control, guest: !!opts.guest,
              hb: (opts.hb && typeof opts.hb.claim === 'string') ? { claim: String(opts.hb.claim) } : undefined });
          },
          leave: function(id){ return rpc({ type:'meet', op:'leave', meetingId: id }); },
          startRecording: function(id){ return rpc({ type:'meet', op:'startRecording', meetingId: id }); },
          stopRecording: function(id){ return rpc({ type:'meet', op:'stopRecording', meetingId: id }); },
          getRecording: function(id){ return rpc({ type:'meet', op:'getRecording', meetingId: id }); },
          sendChat: function(id, text){ return rpc({ type:'meet', op:'sendChat', meetingId: id, text: text == null ? '' : String(text) }); },
          transcribe: function(id, on){ return rpc({ type:'meet', op:'transcribe', meetingId: id, on: !!on }); },
          sendXfer: function(id, file){
            file = file || {};
            return rpc({ type:'meet', op:'sendXfer', meetingId: id, xferId: file.id || '', name: file.name || '', mime: file.mime || '', bytes: file.bytes || null });
          },
          list: function(){ return rpc({ type:'meet', op:'list' }); },
          setControl: function(id){ return rpc({ type:'meet', op:'setControl', meetingId: id }); },
          // The same controls a person has on the meeting page. Speech is audio
          // the app already produced (gifos.ai); this page only plays it.
          raiseHand: function(id, on){ return rpc({ type:'meet', op:'raiseHand', meetingId: id, on: !!on }); },
          setMic: function(id, on){ return rpc({ type:'meet', op:'setMic', meetingId: id, on: !!on }); },
          setCamera: function(id, on, blur){
            const msg = { type:'meet', op:'setCamera', meetingId: id, on: !!on };
            if (blur === 0 || blur === 1 || blur === 2) msg.blur = blur;
            return rpc(msg);
          },
          speak: function(id, audio){
            audio = audio || {};
            return rpc({ type:'meet', op:'speak', meetingId: id, bytes: audio.bytes || null, mime: audio.mime || '', text: audio.text == null ? '' : String(audio.text), filler: !!audio.filler });
          },
          stopSpeaking: function(id){ return rpc({ type:'meet', op:'stopSpeaking', meetingId: id }); },
          // The thought bubble on the bot's tile. The next spoken line ends it.
          thinking: function(id, on){ return rpc({ type:'meet', op:'thinking', meetingId: id, on: !!on }); },
          watch: function(id, on){ return rpc({ type:'meet', op:'watch', meetingId: id, on: !!on }); },
          meetingState: function(id){ return rpc({ type:'meet', op:'meetingState', meetingId: id }); },
          snapshot: function(id){ return rpc({ type:'meet', op:'snapshot', meetingId: id }); },
          // REBROADCAST: the host's Rebroadcast button with a video file the app holds (a File or Blob: it travels by
          // reference, never copied). Only the host of a broadcast (a /cast link) may; viewers see Prerecorded.
          // opts: { title, at (start second) }. A rebroadcast is its own ask to be clear (the room's rules and the explicit-content
          // checks still gate it), so it takes no blur pick (an old app's opts.blur is ignored). onRebroadcast(cb): { meetingId, state: started|ended|stopped|error, why, title, pos, dur }.
          rebroadcast: function(id, file, opts){ opts = opts || {}; return rpc({ type:'meet', op:'rebroadcast', meetingId: id, blob: file, title: opts.title == null ? '' : String(opts.title), at: Number(opts.at) || 0 }); },
          stopRebroadcast: function(id){ return rpc({ type:'meet', op:'stopRebroadcast', meetingId: id }); },
          onRebroadcast: function(cb){ if (typeof cb === 'function') meetHears.rb.push(cb); },
          onTranscriptLine: function(cb){ if (typeof cb === 'function') meetHears.tr.push(cb); },
          onParticipants: function(cb){ if (typeof cb === 'function') meetHears.pe.push(cb); },
          onChat: function(cb){ if (typeof cb === 'function') meetHears.ch.push(cb); },
          onXfer: function(cb){ if (typeof cb === 'function') meetHears.xf.push(cb); },
          // THE HOST'S BOT. hostBot({ on, name }) asks this device to wake this app whenever it
          // hosts a meeting (the OS asks the person first); hostBot() reads it back. onHostWake(cb)
          // receives each wake: { link, password, tok, host, room } of the meeting being hosted.
          // where: 'local' (a tab on this device, the default) or 'hosted' (a pool box; needs a credential carrying agentHost).
          // The answer's hosted: true when this device holds such a credential (the app offers Hosted only then).
          hostBot: function(opts){ return rpc(opts ? { type:'meet', op:'hostBot', on: !!opts.on, name: opts.name == null ? '' : String(opts.name), where: opts.where === 'hosted' ? 'hosted' : opts.where === 'local' ? 'local' : undefined } : { type:'meet', op:'hostBot' }); },
          // HOSTED RESULTS: hostedResults({ all }) -> [{ box, job, at, name, type, kind, bytes }]: the transcripts the
          // hosted bot sealed for this device's add-on, opened and checked, still kept on the box; all: ask every box
          // (Look for results). hostedDone(item) deletes one on the box once the app has filed it.
          hostedResults: function(opts){ return rpc({ type:'meet', op:'hostedResults', all: !!(opts && opts.all) }); },
          hostedDone: function(item){ return rpc({ type:'meet', op:'hostedDone', box: item && item.box, job: item && item.job }); },
          onHostWake: function(cb){ if (typeof cb === 'function') { meetHears.hw.push(cb); rpc({ type:'meet', op:'hostWakeReady' }).catch(function(){}); } },
          // A recording bot seat: the host's signed order, per-speaker clips, and the share pictures it kept.
          hostOrder: function(id){ return rpc({ type:'meet', op:'hostOrder', meetingId: id }); },
          speakers: function(id, on){ return rpc({ type:'meet', op:'speakers', meetingId: id, on: !!on }); },
          speakerClips: function(id){ return rpc({ type:'meet', op:'speakerClips', meetingId: id }); },
          shots: function(id){ return rpc({ type:'meet', op:'shots', meetingId: id }); }
        }${calendarApi}${clockApi}
      };
    })();`;
  }

  // ---- CSP injected into every app document ---------------------------------
  // The browser itself refuses every direct network primitive from app code:
  // fetch/XHR/WebSocket/EventSource/beacons (connect-src), image/media/font
  // beacons, external form posts, nested frames, and WebRTC. The ONLY network
  // path is the postMessage bridge — enforced by the runtime's manifest
  // allowlist and executed from the runtime's origin, which this CSP does not
  // govern. Inline code and data:/blob: assets (how apps are packed) stay legal.
  // Default policy: no workers, no wasm-eval. An app that declares
  // capabilities.wasm opts into the relaxed policy below (appCsp()).
  const APP_CSP = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data:',
    // No worker-src: workers are blocked (default-src 'none' covers them). They
    // gained nothing for apps — connect-src 'none' already denies a worker any
    // network — and blocking them shrinks the sandbox's attack/CPU surface.
    "connect-src 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    // about: — and ONLY about: — so the OS can pin the app's base to
    // about:srcdoc (see THE APP'S BASE URL IS ITS OWN DOCUMENT below). 'none'
    // here blocks the OS's own <base> as readily as an app's, and that is the
    // policy that kept every app based on run.html. A scheme-source cannot
    // name a network origin, so an app still cannot repoint its base at one.
    "base-uri about:",
    // (WebRTC is neutered in the shim instead of via a CSP 'webrtc' directive,
    //  which is not supported across all browsers.)
  ].join('; ');

  // The "wasm hatch": an app that declares capabilities.wasm gets exactly
  // three relaxations and nothing more — 'wasm-unsafe-eval' so it can
  // instantiate a WebAssembly module (Chrome refuses WASM under a bare
  // 'unsafe-inline' script-src), worker-src blob: so it can spin up the Web
  // Worker that heavy WASM engines (a chess engine, an LLM) run on to keep
  // the UI alive, and connect-src blob: data: so emscripten-style loaders
  // can fetch() the wasm binary / worker code the app minted from its OWN
  // bytes as a blob:/data: URL (wllama does exactly this). Crucially the
  // NETWORK stays unreachable: blob: and data: fetches carry no origin and
  // touch no wire — this is same-process plumbing, not connectivity. The
  // hatch is gated by the manifest and surfaced in the abilities
  // acknowledgement, so a user always sees that an app runs a compiled
  // engine before it does.
  const APP_CSP_WASM = APP_CSP
    .replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'wasm-unsafe-eval'")
    .replace("connect-src 'none'", 'connect-src blob: data:')
    .replace("object-src 'none'", "worker-src blob:; object-src 'none'");
  const appCsp = (manifest) => abilityOn(manifest, 'wasm') ? APP_CSP_WASM : APP_CSP;

  /*
   * THE APP'S BASE URL IS ITS OWN DOCUMENT — NEVER THE OS PAGE'S.
   *
   * An app is mounted as `srcdoc`, and a srcdoc document INHERITS ITS BASE URL
   * FROM THE PARENT. Without this tag the base URL of every app on this
   * computer is run.html's own address, which is wrong twice over:
   *
   *   1. IT IS A TRAPDOOR OUT OF THE APP. A RELATIVE navigation resolves
   *      against the base, so `location.replace('#x')` or a click on a plain
   *      `<a href="#section">` walks the frame off about:srcdoc and onto
   *      run.html — which, finding no #id= in the hash it just landed on,
   *      opens THE MEETING LOBBY. Regexper did exactly that on every launch
   *      (its boot line seeded the example regex with location.replace), and
   *      bip39's "Read more" and piskel's "+" did it on a click. Assigning
   *      location.hash was never affected: that edits this document's own
   *      fragment, and is why the same apps' other hash code was fine.
   *   2. IT HANDS THE APP THE OS'S URL. document.baseURI is readable from
   *      inside the sandbox, and in an app room run.html's hash carries the
   *      room's link secret (#code=<code>, or #room=<room>&v=<verifier>&code=<lsec>).
   *      An app has no business reading the key to the room it is running in.
   *
   * about:srcdoc is what the frame's own URL already is, so fragment links
   * keep working (they scroll and fire hashchange, resolved same-document),
   * SVG `<use href="#id">` and CSS url(#filter) resolve same-document instead
   * of against a foreign page, and anything else relative simply fails to
   * resolve — which is honest, because a sandboxed app has no network and
   * every one of its own files is already inlined as a data: URL.
   *
   * Guarded by test/browser/e2e-app-frame-escape.js, which boots every built
   * App GIF and clicks every in-page anchor.
   */
  const APP_BASE_TAG = '<base href="about:srcdoc">';
  const baseTag = (doc) => { const b = doc.createElement('base'); b.setAttribute('href', 'about:srcdoc'); return b; };

  // ---- build a runnable, self-contained HTML doc from the archive ----------
  function buildAppHtml(files, manifest, gen, nonce, entry, withCalendar, withClock) {
    const withAgent = abilityOn(manifest, 'agent');
    const CSP = appCsp(manifest);
    const main = !(entry && files[entry]);
    let html = gif.bytesToText(files[main ? 'index.html' : entry]);
    // The OS look: an app that asks for it ("theme" in its manifest) wears this computer's palette (js/gifos-themes.js),
    // on its own document as written.
    if (main && manifest && typeof manifest.theme === 'string' && GifOS.theme && GifOS.theme.appHtml) html = GifOS.theme.appHtml(html, manifest.theme);
    html = html.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi, (m, src) => {
      const key = norm(src); return files[key] ? '<script>' + gif.bytesToText(files[key]) + '</script>' : m;
    });
    html = html.replace(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi, (m, href) => {
      const key = norm(href); return (files[key] && /stylesheet/i.test(m)) ? '<style>' + gif.bytesToText(files[key]) + '</style>' : m;
    });
    html = html.replace(/\b(src|href)=["']([^"']+)["']/gi, (m, attr, ref) => {
      const key = norm(ref); return files[key] ? attr + '="' + dataUrl(key, files[key]) + '"' : m;
    });
    // Parse to a real document so the CSP <meta> lands as the FIRST child of
    // <head> (browsers ignore a CSP meta placed anywhere else). The parser
    // normalizes fragments, apps with a partial <head>, and full documents
    // alike, so the policy is always enforced. The BASE rides second and the
    // shim third, so window.gifos exists before any app code runs.
    if (typeof DOMParser === 'function') {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const meta = doc.createElement('meta');
      meta.setAttribute('http-equiv', 'Content-Security-Policy');
      meta.setAttribute('content', CSP);
      const shim = doc.createElement('script');
      shim.textContent = clientShim(gen, nonce, !!withCalendar, !!withClock);
      doc.head.insertBefore(shim, doc.head.firstChild);
      doc.head.insertBefore(baseTag(doc), doc.head.firstChild);
      doc.head.insertBefore(meta, doc.head.firstChild);
      if (withAgent) { const ag = doc.createElement('script'); ag.textContent = agentBootstrap(); doc.body.appendChild(ag); }
      return '<!doctype html>' + doc.documentElement.outerHTML;
    }
    // Non-DOM fallback (tooling): best-effort inject into <head> if present.
    const head = '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">' +
      APP_BASE_TAG + '<script>' + clientShim(gen, nonce, !!withCalendar, !!withClock) + '</script>';
    const tail = withAgent ? '<script>' + agentBootstrap() + '</script>' : '';
    const withHead = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + head) : head + html;
    return withHead + tail;
  }

  function buildFolderHtml(files) {
    const rows = Object.keys(files).sort().map((p) =>
      '<tr><td><a href="' + dataUrl(p, files[p]) + '" target="_blank">' + escapeHtml(p) + '</a></td><td>' + files[p].length + ' B</td></tr>').join('');
    return '<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;background:#0a0a0f;color:#e0e0f0;padding:2rem}' +
      'h2{color:#7b5cff}table{border-collapse:collapse;width:100%}td{padding:.4rem .8rem;border-bottom:1px solid #2a2a3f}' +
      'a{color:#7b5cff;text-decoration:none}a:hover{text-decoration:underline}</style>' +
      '<h2>GIF filesystem — no index.html</h2><p>This GIF has no entry point, so it is browsable like an open folder.</p><table>' + rows + '</table>';
  }
  const escapeHtml = (s) => GifOS.std.escapeHtml(s);

  // ---- external-API bridge (manifest-gated) --------------------------------
  // The ONLY network path out of a sandboxed app: the app's own fetch/XHR/WS
  // are killed by connect-src 'none', so everything funnels through here, gated
  // by the app's manifest allowlist. Hardening (fail closed):
  //  - only https:// (and http:// for localhost dev) — never file:, blob:, etc.
  //  - never the GifOS origin or its own subdomains: an app must not be able to
  //    turn the trusted first-party into a proxy for the relay/site itself.
  //  - no credentials are ever attached, and the response body is size-capped.
  // The body may be ANY content type: the response crosses back as raw bytes and
  // the app picks .text()/.json() or .arrayBuffer()/.blob(). What an app may
  // reach is decided entirely by the declared-and-user-approved host allowlist —
  // never by what the bytes happen to contain.
  const FETCH_MAX_BYTES = 8 * 1024 * 1024; // 8 MB response ceiling
  // The third-party-API broker's own ceiling. Larger than the plain bridge's
  // because a configured API is a party the USER chose (a transcript, a
  // rendered image, a document) — but bounded, because the app chooses the
  // path and a malicious app can point a 'bytes' request at the largest
  // thing the API serves. Read through readBodyCapped like everything else.
  const API_MAX_BYTES = 64 * 1024 * 1024; // 64 MB
  // Read a response body up to `max` bytes and refuse past it — WHILE it
  // streams, not after arrayBuffer() has already pulled the whole thing into
  // this tab. A Content-Length beyond the cap is refused before a byte is read.
  function readBodyCapped(resp, max) {
    const cl = Number(resp.headers.get('content-length'));
    if (cl > max) { try { resp.body && resp.body.cancel(); } catch (e) {} return Promise.reject(new Error('response too large')); }
    if (!resp.body || typeof resp.body.getReader !== 'function') {
      return resp.arrayBuffer().then((buf) => { if (buf.byteLength > max) throw new Error('response too large'); return buf; });
    }
    const reader = resp.body.getReader();
    const chunks = []; let total = 0;
    return (function pump() {
      return reader.read().then(({ done, value }) => {
        if (done) {
          const out = new Uint8Array(total); let o = 0;
          for (const c of chunks) { out.set(c, o); o += c.length; }
          return out.buffer;
        }
        total += value.length;
        if (total > max) { try { reader.cancel(); } catch (e) {} throw new Error('response too large'); }
        chunks.push(value);
        return pump();
      });
    })();
  }
  // A URL's hostname as the denylist and allowlist see it: lower-case with
  // trailing dots stripped (the URL parser keeps "gifos.app." verbatim, and
  // DNS and the certificate check treat it as gifos.app).
  function canonHost(h) { return String(h == null ? '' : h).toLowerCase().replace(/\.+$/, ''); }
  function firstPartyHost(host) {
    host = canonHost(host);
    // This site's host and its subdomains (relay/mirrors; GifOS.env.host) are always off-limits.
    if (siteEnv().onSite(host)) return true;
    // Custom deployments can protect their own sibling services by setting
    // window.GIFOS_FIRST_PARTY = ['example.com', ...] — each entry blocks that
    // host and its subdomains (mirrors the relay's configurable ALLOWED_ORIGINS).
    const extra = (root.GIFOS_FIRST_PARTY && root.GIFOS_FIRST_PARTY.length) ? root.GIFOS_FIRST_PARTY : [];
    for (const s of extra) { if (s && (host === s || host.endsWith('.' + s))) return true; }
    // Also the actual serving origin — but NOT local dev, which has no
    // first-party infra to protect and is where the test suite reaches itself.
    const self = (root.location && root.location.hostname) || '';
    const selfLocal = self === 'localhost' || self === '127.0.0.1' || self === '[::1]';
    return host === self && !selfLocal;
  }
  // Normalize a manifest host so "EXAMPLE.COM", "example.com." and "Example.Com"
  // can't smuggle in as three distinct permissions. Lower-cased, trailing dots
  // stripped, and anything that isn't a plain ASCII hostname (unicode, punycode
  // confusables, ports, paths, embedded wildcards) is rejected — the URL parser
  // hands us ASCII/lower-case hostnames, so only a clean host can ever match.
  // '*' is the one special token that survives as-is.
  function normHost(h) {
    const s = String(h == null ? '' : h).trim().toLowerCase().replace(/\.+$/, '');
    if (s === '*') return '*';
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(s) ? s : '';
  }
  // The hosts an app's manifest ASKS to reach. A self-contained GIF declares
  // none (empty or absent) and can never touch the network; anything here is a
  // capability the user gets to see and veto.
  function networkHosts(manifest) {
    const x = manifest && manifest.capabilities && manifest.capabilities.network;
    // One string is one host, not a list of its characters; anything that
    // is not an array or a string declares nothing.
    const raw = Array.isArray(x) ? x : (typeof x === 'string' ? [x] : []);
    const seen = {}, out = [];
    for (const h of raw) { const s = normHost(h); if (s && !seen[s]) { seen[s] = 1; out.push(s); } }
    return out;
  }
  // A per-app network policy: the declared hosts, plus the user's per-host
  // allow/deny choices (persisted with the icon under '<fileId>::netperms', so a
  // veto sticks across launches). The runtime gates every bridged fetch on this,
  // and run.html renders it (the launch acknowledgement + the tab control).
  // A guest's mount has no file here: what this person switched off is kept with the app's answers (GifOS.grants).
  function makeNetPolicy(fileId, manifest) {
    const declared = networkHosts(manifest);
    const denied = Object.create(null);
    let ack = ''; // the declared-host set the user has already acknowledged
    const key = fileId ? fileId + '::netperms' : null; // client-run apps: session-only
    // A fingerprint of what the app is ASKING for. It only changes when the app
    // itself changes (a new/removed host in its manifest), so we can prompt once
    // and stay quiet until the request actually changes.
    const fingerprint = () => declared.slice().sort().join('\x01');
    const answers = () => { const k = !key && appKeys.get(manifest), g = GifOS.grants; return k && g ? { k, g, e: g.abilityEntry(k, 'network') } : null; };
    { const a = answers(); if (a && a.e) for (const h of a.e.no || []) denied[h] = 1; }
    const persist = () => {
      if (key) return store.setState(key, { denied: Object.keys(denied), ack });
      const a = answers();
      if (a && a.e) a.g.setAbilities(a.k, { network: Object.assign({}, a.e, { no: Object.keys(denied) }) }, aboutApp(manifest));
      return Promise.resolve();
    };
    return {
      declared: () => declared.slice(),
      hasNetwork: () => declared.length > 0,
      denied: () => Object.keys(denied),
      unsafe: () => declared.indexOf('*') >= 0 && !denied['*'],
      list: () => declared.map((h) => ({ host: h, allowed: !denied[h] })),
      allow: (host) => { host = canonHost(host); return declared.some((p) => !denied[p] && (p === '*' || host === p || host.endsWith('.' + p))); },
      set: (host, allowed) => { if (allowed) delete denied[host]; else denied[host] = 1; return persist(); },
      // Has the user seen THIS exact set of requested hosts before? False on first
      // run and again whenever the app changes what it asks for.
      acknowledged: () => ack === fingerprint(),
      acknowledge: () => { ack = fingerprint(); return persist(); },
      load: () => (key ? store.getState(key).then((r) => {
        if (r && Array.isArray(r.denied)) for (const h of r.denied) denied[h] = 1;
        if (r && typeof r.ack === 'string') ack = r.ack;
      }).catch(() => {}) : Promise.resolve()),
    };
  }
  // The headers an app may set on a request the OS sends for it: never the OS's
  // own (x-gifos-*: the proxy target and join token), and never the ones a
  // browser owns (host, origin, cookie). Matched in any case.
  const APP_HEADER_NO = /^(x-gifos-|host$|origin$|cookie$|cookie2$)/i;
  function appHeaders(h) {
    const out = {};
    if (h && typeof h === 'object') for (const k in h) if (Object.prototype.hasOwnProperty.call(h, k) && !APP_HEADER_NO.test(k)) out[k] = h[k];
    return out;
  }
  function bridgeFetch(policy, d) {
    let u; try { u = new URL(d.url); } catch (e) { return Promise.reject(new Error('bad url')); }
    const localhost = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && localhost)) {
      return Promise.reject(new Error('Network denied: only https:// URLs are allowed'));
    }
    if (firstPartyHost(u.hostname)) return Promise.reject(new Error('Network denied: apps cannot call the GifOS origin'));
    if (!policy.allow(u.hostname)) return Promise.reject(new Error('Network denied: ' + u.hostname + ' not in app permissions'));
    // Optional CORS proxy. Some hosts serve public data but send NO
    // Access-Control-Allow-* headers, so a direct browser fetch is blocked. When
    // the app passes { proxy: true }, route through the GifOS CORS proxy (our own
    // first-party Worker, which enforces its OWN host allow-list and adds the CORS
    // headers). The app can ONLY select our default proxy — never an arbitrary URL
    // — so it can't turn the bridge into an exfiltration channel; the operator can
    // override the base once via window.GIFOS_CORS_PROXY on a self-hosted copy.
    // The host allow-list above still gates WHICH sites the app may reach.
    const viaProxy = !!d.proxy && !!(root.GIFOS_CORS_PROXY || API_PROXY_DEFAULT);   // no shared proxy on this site (GifOS.env.corsProxy empty): fetch directly
    const headers = appHeaders(d.headers);
    // Proxied requests all share ONE URL (the proxy origin) with the real target
    // in the x-gifos-target header, so the browser's HTTP cache — which keys on
    // URL — would replay the first target's response for every later one (e.g.
    // every Bible chapter comes back as the home page). Bypass the cache for
    // proxied fetches; direct fetches keep normal caching (distinct URLs).
    // The proxy also wants its join token: net.proxyFetch attaches it.
    const init = { method: d.method, headers: headers, body: d.body || undefined, credentials: 'omit', redirect: 'follow', cache: viaProxy ? 'no-store' : 'default' };
    return (viaProxy ? net.proxyFetch(String(root.GIFOS_CORS_PROXY || API_PROXY_DEFAULT), d.url, init, (pu, pi) => fetch(pu, pi)) : fetch(d.url, init))
      .then((resp) => {
        // A redirect can walk an allowed (or '*') host to a first-party or
        // otherwise-forbidden one, and follow makes the FINAL response readable.
        // Re-check the URL we actually landed on and refuse to hand back its body.
        // (Via the proxy the final URL is the proxy's own origin — the proxy
        // enforces its host allow-list, so we skip this second-guess there.)
        if (!viaProxy) {
          let fu; try { fu = new URL(resp.url); } catch (e) { fu = null; }
          const finalHost = fu ? fu.hostname : u.hostname;
          if (firstPartyHost(finalHost) || !policy.allow(finalHost)) {
            throw new Error('Network denied: redirected to a disallowed host (' + finalHost + ')');
          }
        }
        return readBodyCapped(resp, FETCH_MAX_BYTES).then((buf) => {
          // Hand back the BYTES, not a decoded string. structuredClone carries an
          // ArrayBuffer across postMessage natively (the same way brokered capture
          // and gifos.api's as:'bytes' already do), and the shim decodes on demand.
          // Decoding here instead would run every response through a UTF-8
          // TextDecoder, which mangles any non-text body beyond recovery — an
          // accident of reusing the GIF codec's text helper, never a boundary.
          // Nothing about the trust model lives in the body's shape: the gate is
          // the manifest host allowlist the user approves, plus https-only, the
          // first-party refusal, credentials:'omit', the post-redirect re-check,
          // and the size cap above — all of which are enforced before this point.
          return { status: resp.status, headers: Object.fromEntries(resp.headers.entries()), bytes: buf };
        });
      });
  }

  // ---- snapshot: re-pack app + current state into a self-contained GIF -----
  // When we have the original GIF bytes we REPACK — swap only the embedded
  // filesystem block and keep every pixel/artwork byte identical, so the app's
  // custom animated icon survives the snapshot. We only fall back to a fresh
  // encode (procedural preview) when the originals aren't available.
  function packSnapshot(originalBytes, files, manifest, state) {
    const out = {};
    for (const p in files) if (!p.startsWith('.state/') && !p.startsWith('.lock/')) out[p] = files[p];
    out['.state/db.json'] = gif.textToBytes(store.packJSON(state)); // binary-safe: keeps media blobs intact
    return originalBytes && gif.repack
      ? gif.repack(originalBytes, out)
      : gif.encode(out, { accent: manifest.accent }); // Promise<Uint8Array>
  }
  function downloadBytes(bytes, name) {
    saveFileOut(name, 'image/gif', bytes).catch((e) => { try { console.warn('save: ' + (e && e.message || e)); } catch (x) {} });
    return name;
  }
  // THE ONE WAY A FILE LEAVES FOR THE PERSON'S DISK (gifos.file.save, an app's
  // <a download>, a snapshot). Apps never learn the platform; this decides:
  //   - in the GifOS Meet app (GifosNative, the Android/iOS shell): the shell's
  //     file.save, i.e. the system save sheet (Android) or share sheet with
  //     "Save to Files" (iOS); a WebView has no download manager of its own.
  //   - on the web: a download started from THIS trusted page. A sandboxed
  //     frame's own download is refused or dropped by some browsers.
  // Resolves { state: 'saved'|'shared'|'downloaded'|'cancelled', name }.
  const SAVE_NATIVE_MAX = 64 * 1024 * 1024; // the shell bridge carries base64 in one message
  function cleanSaveName(n) {
    let s = String(n == null ? '' : n).split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/^[.\s]+/, '').trim();
    if (s.length > 120) { const dot = s.lastIndexOf('.'); const ext = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : ''; s = s.slice(0, 120 - ext.length) + ext; }
    return s || 'download';
  }
  function cleanSaveMime(m) {
    const s = String(m == null ? '' : m).trim().toLowerCase();
    return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(s) && s.length <= 120 ? s : 'application/octet-stream';
  }
  function saveBytesOf(b) {
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    if (typeof b === 'string') return new TextEncoder().encode(b);
    return null;
  }
  function b64Of(u8) { return GifOS.std.b64(u8); }
  function saveFileOut(name, mime, bytes, opts) {
    const u8 = saveBytesOf(bytes);
    if (!u8) return Promise.reject(new Error('Nothing to save: pass bytes (ArrayBuffer, typed array, Blob or text).'));
    const nm = cleanSaveName(name), mt = cleanSaveMime(mime);
    const N = root.GifosNative;
    if (N && typeof N.request === 'function') {
      if (u8.length > SAVE_NATIVE_MAX) return Promise.reject(new Error('That file is too large to save from the app (' + Math.round(u8.length / 1048576) + ' MB).'));
      const how = opts && opts.share ? 'share' : 'save';
      return Promise.resolve(N.request('file.save', { name: nm, mime: mt, b64: b64Of(u8), how: how, kind: 'app' })).then((r) => {
        if (!r || r.ok === false) throw new Error('The file was not saved' + (r && r.error ? ' (' + r.error + ')' : '') + '.');
        return { state: r.state || 'saved', name: nm };
      });
    }
    const doc = root.document;
    const url = URL.createObjectURL(new Blob([u8], { type: mt }));
    const a = doc.createElement('a'); a.href = url; a.download = nm; a.rel = 'noopener'; a.style.display = 'none';
    (doc.body || doc.documentElement).appendChild(a);
    a.click();
    setTimeout(() => { try { a.remove(); } catch (e) {} URL.revokeObjectURL(url); }, 30000);
    return Promise.resolve({ state: 'downloaded', name: nm });
  }
  // Save / Download: an app holding saved data asks once, "with my data" (the
  // snapshot) or "without" (a clean copy via the one strip, gif.stripState).
  // No saved data = nothing to choose, so no sheet. A passkey-unlocked app
  // keeps today's behaviour (its own lock sheet owns that choice on the
  // Home Screen).
  function downloadSnapshot(originalBytes, files, manifest, db, fileId) {
    const nm = (manifest.appId || 'app');
    return Promise.resolve(db.getFullState()).then((state) => {
      const locked = !!(fileId && GifOS.lock && GifOS.lock.session && GifOS.lock.session.get(fileId));
      const has = !!(state && state.collections && Object.keys(state.collections).length);
      const ask = (!locked && has && GifOS.lock && GifOS.lock.showSheet)
        ? GifOS.lock.showSheet('exportData', manifest.name || nm) : Promise.resolve('ok');
      return ask.then((act) => {
        if (act === 'cancel') return 'cancelled';
        if (act === 'alt') return stripState(originalBytes, files).then((bytes) => downloadBytes(bytes, nm + '.gif'));
        return packSnapshot(originalBytes, files, manifest, state).then((bytes) => downloadBytes(bytes, nm + '-snapshot.gif'));
      });
    });
  }
  // Strip any baked-in .state/ so a copy opens FRESH (app only, no data).
  function stripState(originalBytes, files) {
    return gif.repack ? gif.stripState(originalBytes, files) : Promise.resolve(originalBytes);
  }
  // Unified "steal". The app bytes were already transported/read ONCE (they live
  // in `originalBytes`); every variant here is a LOCAL repack — never a re-fetch.
  //   opts.data : 'none'    — a clean, empty copy (just the app)
  //               'current' — everything in the app right now
  //               'connect' — everything as of when it loaded (the snapshot the
  //                           corner app-GIF already holds — cached, so it's free
  //                           to reuse and instant on repeat)
  //   opts.toDesktop : file into Stolen Apps (state stored beside the icon) vs
  //                    download a self-contained GIF (state baked into .state/)
  //   opts.bytesOnly : return the packed bytes instead of downloading (the
  //                    corner app-GIF easter egg feeds these to its <img>)
  // ctx = { connectState, cache } holds the state captured at load and memoizes
  // the connect snapshot, so "data at connect time" costs at most one repack.
  function stealApp(originalBytes, files, manifest, db, ctx, opts) {
    opts = opts || {};
    const mode = opts.data || 'none';
    const toDesktop = !!opts.toDesktop;
    const stateFor = () => mode === 'current' ? Promise.resolve(db.getFullState())
      : mode === 'connect' ? Promise.resolve((ctx && ctx.connectState) || null)
        : Promise.resolve(null);
    if (toDesktop) {
      return Promise.all([stripState(originalBytes, files), stateFor(), ensureStolenFolder()])
        .then(([bytes, state, folder]) => saveAppToDesktop(bytes, manifest, state, folder, opts.arrived))
        .then(() => ({ toDesktop: true, data: mode }));
    }
    const bakedBytes = () => {
      if (mode === 'none') return stripState(originalBytes, files);
      if (mode === 'connect' && ctx && ctx.cache && ctx.cache.bytes) return Promise.resolve(ctx.cache.bytes);
      return stateFor().then((s) => packSnapshot(originalBytes, files, manifest, s))
        .then((b) => { if (mode === 'connect' && ctx && ctx.cache) ctx.cache.bytes = b; return b; });
    };
    return bakedBytes().then((bytes) => opts.bytesOnly
      ? { bytes: bytes, data: mode }
      : { name: downloadBytes(bytes, (manifest.appId || 'app') + (mode === 'none' ? '' : '-snapshot') + '.gif'), data: mode });
  }

  // ---- desktop capture: write app + state into THIS browser's desktop ------
  // Stolen apps are filed into the system 'Stolen Apps' folder (same fixed id
  // the desktop's ensureSystemItems uses — created here too if a steal happens
  // on a desktop from before the folder shipped).
  const STOLEN_ID = 'sys_stolen';
  function ensureStolenFolder() {
    return store.allItems().then((all) => {
      if (all.find((i) => i.id === STOLEN_ID)) return STOLEN_ID;
      return store.putItem({ id: STOLEN_ID, kind: 'folder', name: 'Stolen Apps',
        parent: null, x: 24, y: 24, iconSize: 64 }).then(() => STOLEN_ID);
    });
  }
  // First free grid cell in a folder, so a stolen app never lands ON the up-hole
  // (the top-left "go up" cell inside a folder) or stacks on top of an earlier
  // steal. Mirrors the desktop's own layout (origin + pitch), computed here
  // because run.html writes the icon into IndexedDB and a separate desktop tab
  // repaints it — the two can't share the desktop's live layout helpers.
  function freeFolderCell(all, parent) {
    const ORIGIN = 12, PITCH = 96, ROW = 104;
    const cellOf = (x, y) => ({ col: Math.max(0, Math.round(((x || ORIGIN) - ORIGIN) / PITCH)), row: Math.max(0, Math.round(((y || ORIGIN) - ORIGIN) / ROW)) });
    const taken = new Set((all || []).filter((i) => (i.parent || null) === (parent || null)).map((i) => { const c = cellOf(i.x, i.y); return c.col + ',' + c.row; }));
    if (parent) taken.add('0,0'); // the up-hole owns the corner cell inside a folder
    for (let r = 0; r < 200; r++) {
      for (let dc = 0; dc <= r; dc++) for (let dr = 0; dr <= r; dr++) {
        if (Math.max(dc, dr) !== r) continue; // grow outward from the top-left
        if (!taken.has(dc + ',' + dr)) return { x: ORIGIN + dc * PITCH, y: ORIGIN + dr * ROW };
      }
    }
    return { x: ORIGIN + PITCH, y: ORIGIN };
  }
  // arrived: the copy came from somebody else ('room', 'link'), so its abilities wait for this person's yes (abilityOn).
  function saveAppToDesktop(appBytes, manifest, state, parent, arrived) {
    const fileId = store.uid('file');
    const name = (manifest.name || manifest.appId || 'App') + '.gif';
    return store.allItems()
      .then((all) => {
        const spot = freeFolderCell(all, parent || null);
        return store.putFile({ id: fileId, name, bytes: appBytes, kind: 'gif', isApp: true,
          appId: manifest.appId, accent: manifest.accent, mime: 'image/gif', arrived: arrived || undefined })
          .then(() => store.putItem({ id: store.uid('item'), kind: 'file', fileId, name,
            parent: parent || null, x: spot.x, y: spot.y, iconSize: 64 }));
      })
      .then(() => (state ? store.setState(fileId, state) : null))
      .then(() => {
        // Let any open desktop tab repaint and show the new icon immediately.
        if ('BroadcastChannel' in root) {
          const chan = new BroadcastChannel(store.syncChannel);
          chan.postMessage(1); chan.close();
        }
        return fileId;
      });
  }

  // ---- DB backends ---------------------------------------------------------
  function emptyState() { return { collections: {} }; }
  function isEmptyState(s) { return !s || !s.collections || Object.keys(s.collections).length === 0; }

  // ---- VISIBILITY: the sharing axis ----------------------------------------
  // Every collection declares a default in the manifest ("data": { coll: {
  // visibility: 'read-write' } }); a single record can override it with the
  // reserved `_vis` field (set ONLY by the host, via setVisibility). Three
  // levels, from tightest to loosest:
  //   private     — never leaves the owner's tab. Each participant keeps their
  //                 OWN copy (font size, scratch state); the host never mirrors
  //                 it to guests and a guest's copy ends with their tab (openGuestMem).
  //   read-only   — guests SEE it, but only the host writes (broadcast state).
  //   read-write  — guests see AND write it (communal collaboration).
  // An UNDECLARED collection is 'private' — privacy-first: inviting someone in
  // shares nothing you didn't opt into. Enforcement lives entirely on the host
  // (see handleRpc): a compromised guest can be rejected but never override.
  const VIS = { 'private': true, 'read-only': true, 'read-write': true };
  function collVis(data, collection) {
    if (collection === ROOM_COL) return 'read-only'; // the session: every copy reads it, only the owner's OS writes it
    const d = data && data[collection];
    const v = d && d.visibility;
    return VIS[v] ? v : 'private';
  }
  function visOf(data, collection, record) {
    const rv = record && record._vis;
    if (VIS[rv]) return rv;
    return collVis(data, collection);
  }
  // Records the host's communal⇄leading toggle controls, declared in the
  // manifest as `lead: [{ collection, id }, ...]` — e.g. Bible's shared nav
  // cursor. Leading them just flips their visibility read-write ⇄ read-only.
  function leadTargetsOf(manifest) {
    const l = manifest && manifest.lead;
    if (!Array.isArray(l)) return [];
    return l.map((t) => (t && t.collection && t.id) ? { collection: t.collection, id: t.id } : null).filter(Boolean);
  }

  // Local: authoritative store persisted with the icon; cross-tab via BroadcastChannel.
  // A record sanitized against prototype pollution: a malicious/careless value
  // carrying "__proto__"/"constructor"/"prototype" keys can't reach Object's
  // prototype, because we rebuild it on a NULL-prototype object and drop those.
  function safeRecord(value) {
    const out = Object.create(null);
    if (value && typeof value === 'object') {
      for (const k of Object.keys(value)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        out[k] = value[k];
      }
    }
    return out;
  }
  // A record id a guest's write proposal may name: a string of at most 128 characters that is no name on
  // Object.prototype, or a finite number. The store keys rows by the raw id but the state is assembled by its string,
  // so an array ['r1'] would miss the owner's read-only 'r1' in the visibility lookup and still land on key 'r1', and
  // '__proto__' would make a row that never shows. null/undefined: the store allocates one.
  function guestRecordIdOk(id) {
    if (id == null) return true;
    if (typeof id === 'number') return Number.isFinite(id);
    return typeof id === 'string' && id.length <= 128 && !(id in Object.prototype);
  }
  function makeLocalDb(fileId, onChange) {
    const chan = ('BroadcastChannel' in root) ? new BroadcastChannel(store.appChannel(fileId)) : null;
    // Another tab of the SAME app committed a change — the record already landed
    // in IndexedDB, so we only need to tell our own app to re-read.
    if (chan) chan.onmessage = (e) => onChange(e.data.collection);
    const notify = (collection) => { if (chan) chan.postMessage({ collection }); onChange(collection); };
    // A put waits behind any other tab's transaction and closing the tab aborts it, so it is written ahead until it
    // commits, and the next open of this app finishes what a closed tab left. Only plain JSON fits; the rest goes as before.
    const pendingPrefix = 'gifos_pending_put_' + store.dbName + '_' + fileId + '_';
    const plainJson = (k, v) => { if (v && typeof v === 'object' && !Array.isArray(v) && ![Object.prototype, null].includes(Object.getPrototypeOf(v))) throw new Error('not plain'); return v; };
    const writeAhead = (collection, rec) => {
      const key = pendingPrefix + store.uid('put');
      try { root.localStorage.setItem(key, JSON.stringify({ collection, rec }, plainJson)); } catch (e) { /* too big or not plain */ }
      return () => { try { root.localStorage.removeItem(key); } catch (e) { /* storage blocked */ } };
    };
    try {
      Object.keys(root.localStorage).filter((key) => key.startsWith(pendingPrefix)).forEach((key) => {
        const left = JSON.parse(root.localStorage.getItem(key));
        store.appAddOnce(fileId, left.collection, safeRecord(left.rec)).then((rec) => { root.localStorage.removeItem(key); if (rec) notify(left.collection); }).catch(() => {});
      });
    } catch (e) { /* storage blocked */ }
    // A per-record app's full state, assembled on demand from its rows.
    const full = () => store.getState(fileId).then((s) => (s && s.collections ? s : emptyState()));
    return {
      owner: true, // this is the app's authoritative local store — its owner
      load: full,
      // Has this app's store ever held a collection? Its skeleton row answers, so a launch never assembles every record
      // (a My Media of hundreds of MB) to learn it is not empty.
      isEmpty: () => (store.appSkeleton ? store.appSkeleton(fileId) : full()).then(isEmptyState),
      import: (s) => store.setState(fileId, s),
      getFullState: full,
      op(op, collection, key, value) {
        // Each op is a single atomic IndexedDB transaction — no whole-state blob
        // to reload, no lock: a put writes one record, get/getAll reads one
        // collection's rows straight from disk, and the store serializes the
        // seq bump so concurrent tabs can't reuse an id.
        if (op === 'dump') return full();
        if (op === 'get') return store.appGet(fileId, collection, key);
        if (op === 'getAll') return store.appGetAll(fileId, collection);
        if (op === 'put') {
          const rec = safeRecord(value), done = writeAhead(collection, rec);
          return store.appAdd(fileId, collection, rec).then((saved) => { done(); notify(collection); return saved; }, (e) => { done(); throw e; });
        }
        if (op === 'delete') return store.appDelete(fileId, collection, key).then(() => { notify(collection); return true; });
        // setVisibility(collection, id, level) — stamp one record's per-record
        // visibility override (`_vis`). Owner-only: the host runs this against
        // its authoritative store; guests can't (their op is rejected upstream).
        // This is also how leadership flips live (read-write ⇄ read-only) and
        // how My Media opts an item in ('private' → 'read-only', "make visible").
        if (op === 'setVisibility') {
          if (!VIS[value]) return Promise.reject(new Error('bad visibility level'));
          return store.appGet(fileId, collection, key).then((rec) => {
            if (!rec) return null;
            const next = safeRecord(rec); next._vis = value;
            return store.appAdd(fileId, collection, next).then((r) => { notify(collection); return r; });
          });
        }
        return Promise.resolve(null);
      },
    };
  }

  // A FRIEND'S PRIVATE COLLECTIONS, KEPT FOR A RELOAD. In a shared app a collection the manifest declares 'private' never
  // leaves the friend's own tab: the owner and the other friends cannot see it. It lives in memory (bootClientBus
  // localCols) and in this tab's sessionStorage, so a reload is not the end of it; it ends when the friend leaves the
  // meeting, when the shared app is ended, and with the tab (js/core/meeting.js appMemDrop).
  //   mem   the meeting's word for WHICH share this is (js/core/meeting.js appMemFor): its key maker, the head
  //         [meeting, share, the owner's key], whether the owner lets a friend go on with it, the shares it took over from,
  //         and whether it still runs
  //   code  what the app is, in a way it cannot fake (appCodeId): other code under the same share reads nothing
  // One entry a record. The app is not trusted, so what it may take is bounded (MEM_APP of its own, MEM_TAB for every
  // shared app of this tab) and leaves the page's own entries their room. A record that does not fit, or that JSON cannot
  // give back exactly (a Blob, a Date), stays in memory only; its older saved copy goes, so a reload never brings back a
  // state the app had already left.
  const MEM_APP = 2 * 1024 * 1024, MEM_TAB = 3 * 1024 * 1024;   // bytes; a browser gives a page about 5 MB
  const memCost = (k, v) => (k.length + v.length) * (/[^\u0000-\u00ff]/.test(k + v) ? 2 : 1);   // as the strictest browser counts
  // A record as text: plain JSON, with bytes (Uint8Array) as { $bin: base64 }. Throws when it would not come back the same.
  function memText(n, keep, rec) {
    let left = MEM_APP;
    const spend = (x) => { left -= x; if (left < 0) throw new Error('too big'); };
    return JSON.stringify([n, keep, rec], function (k) {
      const v = this[k];
      spend(Array.isArray(this) ? 2 : k.length + 4);   // the least a value takes, so a huge list is refused early
      if (typeof v === 'string') { spend(v.length); return v; }
      if (v === undefined ? Array.isArray(this) : typeof v === 'number' && !Number.isFinite(v)) throw new Error('not JSON');
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
      if (v instanceof Uint8Array) { if (v.length * 4 / 3 > left) throw new Error('too big'); return { $bin: gif.b64encode(v) }; }
      if (![Object.prototype, null].includes(Object.getPrototypeOf(v)) || Object.prototype.hasOwnProperty.call(v, '$bin')) throw new Error('not JSON');
      return v;
    });
  }
  function openGuestMem(mem, code, cols, colOf) {
    const none = { put() {}, del() {}, close() {} };
    let ss = null; try { ss = root.sessionStorage; } catch (e) { /* storage blocked */ }
    if (!ss || !mem || !mem.on || !code) return none;
    const head = mem.head.concat(code), rows = new Map(), dirty = new Map();   // rows: key -> { n: its place in the app's order, size }
    const keyOf = (c, id) => mem.key(head.concat(c, id));
    const drop = (k) => { try { ss.removeItem(k); } catch (e) { /* storage blocked */ } };
    let next = 1, used = 0, room = MEM_APP, timer = null;
    const flush = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!mem.on) { dirty.clear(); return; }   // left, or ended: nothing is written after that
      for (const [k, [c, id]] of dirty) {
        const row = rows.get(k), m = cols.get(c), rec = m && m.get(id);
        used -= row.size; row.size = 0;
        let ok = false;
        if (rec) {
          try { const t = memText(row.n, mem.keep ? 1 : 0, rec), size = memCost(k, t); if (used + size <= room) { ss.setItem(k, t); row.size = size; used += size; ok = true; } } catch (e) { /* in memory only */ }
        } else rows.delete(k);
        if (!ok) drop(k);
      }
      dirty.clear();
    };
    const touch = (c, id, gone) => {
      if (typeof c !== 'string' || !(typeof id === 'string' || Number.isFinite(id))) return;
      const k = keyOf(c, id), row = rows.get(k);
      if (gone && !row) return;
      if (!row) rows.set(k, { n: next++, size: 0 }); else if (gone) row.gone = true; else if (row.gone) { row.gone = false; row.n = next++; }
      dirty.set(k, [c, id]);
      if (root.document && root.document.hidden) flush();   // a page in the background may be closed without a word
      else if (!timer) timer = setTimeout(flush, GifOS.timings.APP_MEM_SAVE_MS);
    };
    const hidden = () => { if (root.document.hidden) flush(); };
    try {
      const all = []; for (let i = 0; i < ss.length; i++) { const k = ss.key(i); if (k && k.startsWith(mem.key([], true))) all.push(k); }
      const parts = (k) => JSON.parse(k.slice(k.indexOf('[')));
      let mine = all.filter((k) => k.startsWith(mem.key(head, true)));
      // a friend went on with the app: what I had under the share it took over from comes along, for the same code only
      const moved = mine.length ? [] : all.filter((k) => { const p = parts(k); return p[0] === mem.head[0] && mem.from.includes(p[1]) && p[3] === code; });
      const found = [];
      for (const k of mine.concat(moved)) {
        try {
          const [c, id] = parts(k).slice(4), text = ss.getItem(k), [n, may, saved] = JSON.parse(text, (x, v) => (v && typeof v === 'object' && typeof v.$bin === 'string' ? gif.b64decode(v.$bin) : v));
          if (moved.length && !may) continue;   // its owner kept it to themselves
          const rec = safeRecord(saved);
          if (typeof c === 'string' && rec.id === id && Number.isFinite(n)) found.push({ k, c, id, n, rec, size: memCost(k, text) }); else drop(k);
        } catch (e) { drop(k); }
      }
      const known = new Set(mine.concat(moved)); let others = 0;
      for (const k of all) if (!known.has(k)) others += memCost(k, ss.getItem(k) || '');
      room = Math.max(0, Math.min(MEM_APP, MEM_TAB - others));
      for (const f of found.sort((a, b) => a.n - b.n)) {
        if (!colOf(f.c).has(f.id)) colOf(f.c).set(f.id, f.rec);
        if (moved.length) continue;
        rows.set(f.k, { n: f.n, size: f.size }); used += f.size; next = Math.max(next, f.n + 1);
      }
      if (moved.length) { moved.forEach(drop); for (const f of found) touch(f.c, f.id); flush(); }
    } catch (e) { /* unreadable: memory only from here */ }
    if (root.addEventListener) root.addEventListener('pagehide', flush, true);
    if (root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', hidden, true);
    return {
      put: (c, id) => touch(c, id, false),
      del: (c, id) => touch(c, id, true),
      close() {
        flush();
        if (root.removeEventListener) root.removeEventListener('pagehide', flush, true);
        if (root.document && root.document.removeEventListener) root.document.removeEventListener('visibilitychange', hidden, true);
      },
    };
  }

  // ---- mount an app into an iframe with the given DB backend ----------------
  // The Back button belongs to the app. The container traps browser Back so a
  // reflex press never unloads a running app: the press is delivered to the
  // app as a 'back' event (see gifos.onBack in the shim) and swallowed
  // otherwise. Installed once per tab; remounts (takeover) just retarget it.
  function armBackTrap(getIframe) {
    if (root.__gifosBackTrap) { root.__gifosBackTrap.target = getIframe; return; }
    if (!(root.history && root.history.pushState && root.addEventListener)) return;
    root.__gifosBackTrap = { target: getIframe };
    root.history.replaceState({ gifos: 'base' }, '');
    // Arm from a real gesture, not at load: Android Chrome SKIPS a history entry
    // pushed without user activation (its anti-back-trapping intervention), so a
    // load-time push is silently ignored on a phone. Gestures land either on the
    // container chrome (caught here) or inside the app iframe (the shim pings us
    // as 'uiactive'); both paths carry activation, so the trap entry sticks.
    const arm = () => {
      if (root.history.state && root.history.state.gifos === 'trap') return;
      root.history.pushState({ gifos: 'trap' }, '');
    };
    ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((ev) =>
      root.addEventListener(ev, arm, { capture: true, passive: true }));
    root.addEventListener('message', (e) => {
      const ifr = root.__gifosBackTrap.target();
      if (ifr && e.source === ifr.contentWindow && e.data && e.data.ns === 'gifos' && e.data.type === 'uiactive') arm();
    });
    root.addEventListener('popstate', () => {
      const ifr = root.__gifosBackTrap.target();
      if (ifr && ifr.contentWindow) ifr.contentWindow.postMessage({ ns: 'gifos', type: 'back' }, '*');
      // The Back press carries activation, so this re-push sticks.
      root.history.pushState({ gifos: 'trap' }, '');
    });
  }

  // ---- brokered device capture: the trusted layer holds the camera/mic ------
  // A sandboxed app has an opaque origin and can't be granted camera/mic, and a
  // live MediaStream can't cross into it anyway. So the app OUTSOURCES the grab:
  // it asks the runtime for a CLIP, the runtime (real gifos.app origin) records
  // one behind a visible, unfakeable indicator it owns, then hands back only the
  // bytes. The app never touches the device — stronger than a raw grant, and it
  // literally cannot record without the user watching an overlay it can't fake.
  //
  // Two overlays: takePhoto/recordVideo keep the small 380px dialog. gifos.camera()
  // opens the full-viewport studio (camera-studio.js) — still this origin, still
  // unfakeable, still bytes-only back to the GIF.
  const capEsc = (s) => GifOS.std.escapeHtml(s);
  const CAP_FOR = { audio: 'microphone', video: 'camera', photo: 'camera' };
  // REMOTE CONTROL: the session shell (js/remotectl/home.js) hands a touch aimed at an app frame on this page here, and
  // this page, the app frame's parent, posts it to the frame's shim (the shim takes messages from its parent only).
  GifOS.rcRelay = function (frame, ev) {
    if (!frame || frame.tagName !== 'IFRAME' || !frame.contentWindow || !ev) return false;
    try { frame.contentWindow.postMessage({ ns: 'gifos', type: 'rc-input', ev: { t: ev.t === 'press' ? 'press' : 'tap', x: +ev.x, y: +ev.y } }, '*'); return true; } catch (e) { return false; }
  };
  const CAP_NAMED = ['camera', 'microphone', 'ai', 'assets', 'api', 'agent', 'meet', 'remote'];
  const CAP_OFF_MSG = (what) => T('runtime.capOff', { what: T('runtime.capOff.' + (CAP_NAMED.indexOf(what) >= 0 ? what : 'other')) });
  // The capture indicator the runtime owns (an app can never fake or hide it).
  // For camera kinds it now shows a LIVE preview of exactly what's being
  // recorded, with a flip button to switch front/back camera. opts: { onStop,
  // onFlip, onCancel }. Returns handles the broker uses to feed it the stream
  // and (on a flip) restart the timer.
  function captureOverlay(label, kind, opts) {
    opts = opts || {};
    const doc = root.document;
    const withPreview = kind !== 'audio';
    const bg = doc.createElement('div');
    bg.className = 'dlg-backdrop';
    bg.setAttribute('data-gifos-capture', '1');
    // Audio keeps the page READABLE: a mic capture is often a prompt the user
    // is reading aloud (a recording studio, a karaoke line), and a 62% dim
    // over the very text being read defeats the capture. The indicator box —
    // the unfakeable part — stays; only the darkness goes. Camera kinds keep
    // the full dim: the preview is the thing to look at there.
    bg.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,' + (withPreview ? '.62' : '.15') + ');font:15px system-ui;color:#fff;padding:16px;box-sizing:border-box';
    const box = doc.createElement('div');
    box.className = 'dlg-box';
    box.setAttribute('data-dlg-kind', 'capture-' + kind);
    box.style.cssText = 'background:#141018;border:1px solid #ff5c5c;border-radius:14px;padding:16px 18px;max-width:' + (withPreview ? '380px' : '320px') + ';width:100%;text-align:center;box-sizing:border-box;box-shadow:0 12px 40px rgba(0,0,0,.5)';
    const noun = kind === 'photo' ? T('runtime.capture.nounPhoto') : kind === 'audio' ? T('runtime.capture.nounAudio') : kind === 'video' ? T('runtime.capture.nounVideo') : kind;
    const dev = kind === 'audio' ? T('runtime.capture.deviceMic') : T('runtime.capture.deviceCamera');
    box.innerHTML =
      '<div id="gc-grip" class="dlg-head" style="color:#8a8a9a;font-size:12px;letter-spacing:2px;margin:-6px 0 6px">' + capEsc(T('runtime.capture.drag')) + '</div>'
      + (withPreview
        ? '<div style="position:relative;margin-bottom:12px">'
          + '<video id="gc-prev" autoplay playsinline muted style="width:100%;max-height:44vh;border-radius:10px;background:#000;display:block"></video>'
          + (opts.onFlip ? '<button id="gc-flip" title="' + capEsc(T('runtime.capture.flip')) + '" style="position:absolute;top:8px;right:8px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:18px;line-height:40px;cursor:pointer">🔄</button>' : '')
          + '</div>'
        : '<div style="width:14px;height:14px;border-radius:50%;background:#ff5c5c;margin:2px auto 12px"></div>')
      + '<div style="display:flex;align-items:center;justify-content:center;gap:7px;font-weight:800;margin:2px 0 4px">'
      + (withPreview ? '<span style="width:11px;height:11px;border-radius:50%;background:#ff5c5c;display:inline-block"></span>' : '')
      + '<span>' + capEsc(T('runtime.capture.title', { what: noun })) + '</span></div>'
      + '<div style="color:#c8c8dc;font-size:13px;margin-bottom:10px">' + capEsc(T('runtime.capture.forApp', { label: '\u0000L\u0000', device: dev })).split('\u0000L\u0000').join('<b>' + capEsc(label) + '</b>') + '</div>'
      + (kind === 'photo' ? '' : '<div id="gc-t" style="font-variant-numeric:tabular-nums;font-weight:700;margin-bottom:12px">0:00</div>')
      + '<div style="display:flex;gap:8px;justify-content:center">'
      + '<button id="gc-stop" style="padding:9px 20px;border:0;border-radius:9px;background:#ff5c5c;color:#fff;font:inherit;font-weight:700;cursor:pointer">' + capEsc(kind === 'photo' ? T('runtime.capture.photo') : T('runtime.capture.stop')) + '</button>'
      + (opts.onCancel ? '<button id="gc-cancel" style="padding:9px 16px;border:1px solid #3a3a48;border-radius:9px;background:transparent;color:#c8c8dc;font:inherit;cursor:pointer">' + capEsc(T('runtime.capture.cancel')) + '</button>' : '')
      + '</div>';
    bg.appendChild(box); doc.body.appendChild(bg);
    // The dialog moves out of the way (it lands over the middle of the screen, often right on the text being
    // recorded): js/dialog.js moves it by its "drag to move" head and remembers the spot per capture kind.
    let t0 = Date.now(); const tEl = box.querySelector('#gc-t');
    const iv = kind === 'photo' ? null : setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      if (tEl) tEl.textContent = GifOS.i18n ? GifOS.i18n.fmt.clock(s) : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }, 250);
    if (opts.onStop) box.querySelector('#gc-stop').onclick = opts.onStop;
    const flipBtn = box.querySelector('#gc-flip'); if (flipBtn && opts.onFlip) flipBtn.onclick = opts.onFlip;
    const cancelBtn = box.querySelector('#gc-cancel'); if (cancelBtn && opts.onCancel) cancelBtn.onclick = opts.onCancel;
    const prev = box.querySelector('#gc-prev');
    return {
      close: () => { if (iv) clearInterval(iv); try { bg.remove(); } catch (e) {} },
      preview: prev,
      resetTimer: () => { t0 = Date.now(); },
      // Feed the live stream to the preview; mirror ONLY the selfie (front) view
      // so it reads naturally, while the recorded frames stay unmirrored.
      setStream: (stream, facing) => {
        if (!prev) return;
        try { prev.srcObject = stream; } catch (e) {}
        prev.style.transform = facing === 'environment' ? 'none' : 'scaleX(-1)';
        const p = prev.play && prev.play(); if (p && p.catch) p.catch(() => {});
      },
    };
  }
  function pickCaptureMime(kind) {
    const MR = root.MediaRecorder;
    if (!MR || !MR.isTypeSupported) return '';
    const cands = kind === 'video'
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    for (const m of cands) { try { if (MR.isTypeSupported(m)) return m; } catch (e) {} }
    return '';
  }
  let captureBusy = false; // a brokered photo/audio/video capture is open
  // A FRESH TAP. A device that goes on, or a file that lands on the disk, has this person's own tap behind it: the tap
  // in the app a moment ago, or, where there was none, the tap on this question (GifOS draws it, no app can). An app
  // from somebody else always gets the question for the microphone and the camera: its own page cannot vouch for a tap.
  // One question at a time per app; a second ask meanwhile is refused.
  const tapAsks = new WeakSet();
  const liveTap = () => { try { const ua = root.navigator && root.navigator.userActivation; return !!(ua && ua.isActive); } catch (e) { return false; } };
  function askTap(manifest, what, p) {
    const no = () => new Error(T('runtime.tap.refused'));
    if (tapAsks.has(manifest)) return Promise.reject(no());
    tapAsks.add(manifest);
    return new Promise((resolve, reject) => {
      const { bg, box } = sheetShell('gifos-tap-modal', escHtml(T('runtime.tap.' + what, Object.assign({ app: appLabel(manifest) }, p))), '',
        [{ act: 'no', label: T('runtime.tap.no') }, { act: 'yes', label: T('runtime.tap.' + what + 'Yes'), main: true }]);
      const done = (yes) => { tapAsks.delete(manifest); bg.remove(); if (yes) resolve(true); else reject(no()); };
      box.querySelector('[data-act="yes"]').onclick = (e) => { if (e.isTrusted) done(true); };
      box.querySelector('[data-act="no"]').onclick = () => done(false);
      bg.addEventListener('click', (e) => { if (e.target === bg) done(false); });
    }).finally(() => tapAsks.delete(manifest));
  }
  const freshTap = (manifest, what, p) => (!arrivedApp(manifest) && liveTap() ? Promise.resolve(true) : askTap(manifest, what, p));
  // Saving a file: an own app needs a tap since the page opened; an app from somebody else a live one, or the question.
  const saveTap = (manifest, name) => (!arrivedApp(manifest)
    ? (gestured() ? Promise.resolve(true) : Promise.reject(new Error('Saving needs a tap or click first.')))
    : (liveTap() ? Promise.resolve(true) : askTap(manifest, 'save', { name: String(name || '').slice(0, 80) })));
  function brokerCapture(manifest, d, onShot) {
    if (d && d.studio && !GifOS.cameraStudio) return afterLib('cameraStudio', 'camera').then((CS) => (CS ? brokerCapture(manifest, d, onShot) : Promise.reject(new Error('Camera studio is not available.'))));
    if (d && d.studio) {
      const CS = GifOS.cameraStudio;
      if (!CS || !CS.open) return Promise.reject(new Error('Camera studio is not available.'));
      const no = abilityNo(manifest, 'camera'); if (no) return Promise.reject(no);
      const nav = root.navigator;
      if (!(nav && nav.mediaDevices && nav.mediaDevices.getUserMedia)) return Promise.reject(new Error('No camera available here.'));
      const hasMic = abilityOn(manifest, 'microphone');
      const label = manifest.name || manifest.appId || 'Camera';
      // The studio keeps nothing until its own shutter is pressed, so an own app may open on it.
      return (arrivedApp(manifest) ? askTap(manifest, 'photo') : Promise.resolve(true))
        .then(() => CS.open(Object.assign({}, d, { label: label, audio: d.audio !== false && hasMic }), { hasMic: hasMic, onShot: onShot }))
        .catch((err) => { throw new Error(err && err.name === 'NotAllowedError' ? 'Permission to use the camera was denied.' : (err && err.message) || String(err)); });
    }
    // One capture at a time: each call would otherwise open another overlay
    // and another device stream, stacking dialogs a user can only dismiss
    // one by one.
    if (captureBusy) return Promise.reject(new Error('A capture is already open.'));
    const kind = d.media === 'video' ? 'video' : d.media === 'photo' ? 'photo' : 'audio';
    const cap = CAP_FOR[kind];
    const no = abilityNo(manifest, cap); if (no) return Promise.reject(no);
    const nav = root.navigator;
    if (!(nav && nav.mediaDevices && nav.mediaDevices.getUserMedia)) return Promise.reject(new Error('No ' + cap + ' available here.'));
    const wantVideo = kind !== 'audio';
    const wantAudio = kind === 'audio' || (kind === 'video' && d.audio !== false);   // a video carries its sound (the camera's row says so)
    const maxMs = Math.min(Math.max(1, d.maxSeconds || 15), 120) * 1000;
    const label = manifest.name || manifest.appId || 'an app';
    // Which way the camera faces. `facingMode` is a soft constraint, so on a
    // one-camera device flipping just re-picks the same camera (never errors).
    let facing = d.facing === 'environment' ? 'environment' : 'user';
    const acquire = (f) => nav.mediaDevices.getUserMedia({ audio: wantAudio, video: wantVideo ? { facingMode: f } : false });
    // Busy from the ask on: a second call while the device prompt is still up
    // must not open a second stream and a second overlay.
    captureBusy = true;
    return freshTap(manifest, kind).then(() => acquire(facing))
      .then((stream0) => new Promise((resolve, reject) => {
        let done = false, ov = null, autoT = null, rec = null, stream = stream0, chunks = [], startMs = 0, flipping = false;
        const stopTracks = (s) => { try { (s || stream).getTracks().forEach((t) => t.stop()); } catch (e) {} };
        const cleanup = () => { captureBusy = false; if (autoT) clearTimeout(autoT); stopTracks(); if (ov) ov.close(); };
        // ---- PHOTO: live preview, tap to capture, flip to switch camera ----
        if (kind === 'photo') {
          const snap = () => {
            if (done) return; done = true;
            const v = ov && ov.preview; const w = (v && v.videoWidth) || 640, h = (v && v.videoHeight) || 480;
            const c = root.document.createElement('canvas'); c.width = w; c.height = h;
            try { if (v) c.getContext('2d').drawImage(v, 0, 0, w, h); } catch (e) {}
            c.toBlob((blob) => {
              cleanup();
              if (!blob) return reject(new Error('Could not capture a frame.'));
              blob.arrayBuffer().then((buf) => resolve({ bytes: buf, mime: 'image/jpeg', width: w, height: h }));
            }, 'image/jpeg', 0.9);
          };
          const flipPhoto = () => {
            if (done || flipping) return; flipping = true;
            facing = facing === 'user' ? 'environment' : 'user';
            const prev = stream;
            acquire(facing).then((s) => { stopTracks(prev); stream = s; if (ov) ov.setStream(s, facing); flipping = false; })
              .catch(() => { flipping = false; });
          };
          ov = captureOverlay(label, 'photo', {
            onStop: () => { if (!done && !flipping) snap(); },
            onFlip: flipPhoto,
            onCancel: () => { if (!done) { done = true; cleanup(); reject(new Error('Capture cancelled.')); } },
          });
          ov.setStream(stream, facing);
          // The sheet promises a photo "only when you tap"; a dialog nobody
          // answered in a minute is CANCELLED, never snapped on their behalf.
          autoT = setTimeout(() => { if (!done) { done = true; cleanup(); reject(new Error('Capture cancelled.')); } }, 60000);
          return;
        }

        // ---- AUDIO / VIDEO recording ----
        const mime = pickCaptureMime(kind);
        const startRecorder = () => {
          try { rec = new root.MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
          catch (e) { try { rec = new root.MediaRecorder(stream); } catch (e2) { cleanup(); return reject(new Error('Recording is not supported here.')); } }
          chunks = []; startMs = Date.now();
          rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
          rec.onstop = () => {
            if (flipping) return; // a flip stopped it only to swap cameras — the restart continues
            const durationMs = Date.now() - startMs;
            cleanup();
            const blob = new Blob(chunks, { type: (rec && rec.mimeType) || mime || (kind === 'video' ? 'video/webm' : 'audio/webm') });
            blob.arrayBuffer().then((buf) => resolve({ bytes: buf, mime: blob.type, durationMs }));
          };
          // Timeslice so phone browsers flush audio while recording. Bare
          // rec.start() left Speech Coach (and others) with ~1s clips while the
          // overlay timer kept counting to maxSeconds (camera-studio uses 200).
          try { rec.start(200); } catch (e) { cleanup(); return reject(new Error('Recording failed to start.')); }
        };
        const stop = () => { if (done || flipping) return; done = true; try { rec.stop(); } catch (e) { cleanup(); reject(new Error('Recording failed.')); } };
        // Flip mid-recording (video only): stop this recorder, re-acquire the
        // other camera and restart a fresh clip. Old chunks are dropped — a flip
        // means "record from the other camera instead."
        const flipVideo = () => {
          if (done || flipping || kind !== 'video') return;
          flipping = true;
          facing = facing === 'user' ? 'environment' : 'user';
          const prevStream = stream;
          try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {}
          acquire(facing).then((s) => {
            stopTracks(prevStream); stream = s;
            if (ov) { ov.setStream(s, facing); ov.resetTimer(); }
            if (autoT) clearTimeout(autoT); autoT = setTimeout(stop, maxMs);
            flipping = false; startRecorder();
          }).catch(() => { flipping = false; if (!done) { done = true; cleanup(); reject(new Error('Could not switch camera.')); } });
        };
        // Cancel is always there: the clip is dropped and the app gets nothing.
        const cancel = () => { if (done) return; done = true; if (rec) rec.onstop = null; try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {} chunks = []; cleanup(); reject(new Error('Capture cancelled.')); };
        ov = captureOverlay(label, kind, { onStop: stop, onFlip: kind === 'video' ? flipVideo : null, onCancel: cancel });
        if (kind === 'video') ov.setStream(stream, facing);
        autoT = setTimeout(stop, maxMs);
        startRecorder();
      }))
      .catch((err) => { captureBusy = false; throw new Error(err && err.name === 'NotAllowedError' ? 'Permission to use the ' + cap + ' was denied.' : (err && err.message) || String(err)); });
  }

  const CAMERA_INFO_NO = (reason) => ({
    ok: false, reason: reason || 'No camera available here.',
    cameras: [], count: 0, facingModes: [], torch: false, zoom: null,
    focus: false, exposure: false, maxWidth: 0, maxHeight: 0, maxFrameRate: 0,
    video: false, mimeVideo: '', mimeAudio: '', highFps: false,
  });
  function brokerCameraInfo(manifest) {
    const no = abilityNo(manifest, 'camera');
    if (no) return GifOS.grants && GifOS.grants.declared(manifest, 'camera') ? Promise.resolve(CAMERA_INFO_NO(no.message)) : Promise.reject(no);
    return afterLib('cameraStudio', 'camera').then((CS) => {
      if (!CS || !CS.probe) return CAMERA_INFO_NO('Camera studio is not available.');
      return CS.probe().then((info) => info || CAMERA_INFO_NO());
    });
  }

  const LIB_MAX = 25 * 1024 * 1024;
  function asU8(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return null;
  }
  function libTypeOf(mime) {
    mime = String(mime || '');
    return mime.indexOf('image/') === 0 ? 'image' : mime.indexOf('audio/') === 0 ? 'audio' : mime.indexOf('video/') === 0 ? 'video' : '';
  }
  function libDownscale(src, w, h) {
    if (!w || !h) return '';
    const max = 280, sc = Math.min(1, max / Math.max(w, h));
    const c = root.document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
    try { c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); }
    catch (e) { return ''; }
  }
  function libThumb(bytes, mime, type) {
    return new Promise((resolve) => {
      const blob = new Blob([bytes], { type: mime || '' });
      const url = URL.createObjectURL(blob);
      if (type === 'image') {
        const img = new Image();
        img.onload = () => { resolve(libDownscale(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(url); };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
        img.src = url;
        return;
      }
      if (type === 'video') {
        const v = root.document.createElement('video');
        v.muted = true; v.playsInline = true;
        let done = false;
        const fin = () => { if (done) return; done = true; resolve(libDownscale(v, v.videoWidth, v.videoHeight)); URL.revokeObjectURL(url); };
        v.onloadeddata = () => { try { v.currentTime = Math.min(0.4, (v.duration || 1) / 3); } catch (e) { fin(); } };
        v.onseeked = fin;
        v.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
        setTimeout(fin, 2500);
        v.src = url;
        return;
      }
      URL.revokeObjectURL(url);
      resolve('');
    });
  }
  function notifyAppDb(fileId, collection) {
    try {
      const ch = new root.BroadcastChannel(store.appChannel(fileId));
      ch.postMessage({ collection: collection });
      ch.close();
    } catch (e) {}
  }
  async function findMyMediaFileId() {
    const files = await store.allFileMeta();
    const items = await store.allItems();
    const byId = {};
    for (let i = 0; i < files.length; i++) byId[files[i].id] = files[i];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || it.parent === 'sys_trash') continue;
      const f = byId[it.fileId];
      if (f && f.isApp && f.isDefault && f.appId === 'mymedia') return f.id;
    }
    return null;
  }
  const libPutLog = new Map(); // app key -> timestamps of recent library saves
  async function brokerLibraryPut(manifest, mountFileId, d, emit) {
    const no = abilityNo(manifest, 'library'); if (no) throw no;
    if (!gestured()) throw new Error('Saving needs a tap or click first.');
    const who = appKeys.get(manifest);
    const bytes = asU8(d && d.bytes);
    if (!bytes || !bytes.length) throw new Error('Nothing to save.');
    if (bytes.length > LIB_MAX) throw new Error('That file is too big (max 25 MB).');
    const mime = String((d && d.mime) || 'application/octet-stream').slice(0, 120);
    const type = (d && d.mediaType) || libTypeOf(mime);
    if (type !== 'image' && type !== 'video' && type !== 'audio') throw new Error('Only images, audio and video can be added.');
    // Bounded, like every other app string that lands in a trusted store:
    // a name and a category are labels, and a thumb is a small data: image
    // or it is regenerated here — never a 100 MB string riding in a record
    // the library has to read to paint.
    const name = String((d && d.name) || type).slice(0, 120);
    const category = String((d && d.category) || 'Camera').slice(0, 40);
    const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    let thumb = (d && typeof d.thumb === 'string' && /^data:image\//.test(d.thumb) && d.thumb.length <= 65536) ? d.thumb : '';
    if (!thumb) {
      try { thumb = await libThumb(bytes, mime, type); } catch (e) { thumb = ''; }
    }
    // A loop that files entries by the thousand fills the origin's quota with
    // things the user then deletes one by one: sixty a minute per app is
    // beyond any camera and under any flood.
    const lp = libPutLog.get(who) || [];
    const nowMs = Date.now();
    while (lp.length && nowMs - lp[0] > 60000) lp.shift();
    if (lp.length >= 60) throw new Error('Too many library saves — try again in a minute.');
    lp.push(nowMs); libPutLog.set(who, lp);
    const mediaRec = { id: id, name: name, type: type, mime: mime, category: category, size: bytes.length, at: Date.now(), thumb: thumb };
    const blobRec = { id: id, bytes: bytes };
    let myMedia = false;
    let missing = null;
    const mmId = await findMyMediaFileId();
    if (mmId) {
      await store.appAdd(mmId, 'blobs', blobRec);
      await store.appAdd(mmId, 'media', mediaRec);
      notifyAppDb(mmId, 'blobs');
      notifyAppDb(mmId, 'media');
      myMedia = true;
    } else {
      missing = "My Media isn't on this computer";
    }
    const hasRoll = !!(manifest && manifest.data && manifest.data.roll);
    if (hasRoll && mountFileId) {
      const roll = Object.assign({}, mediaRec, { kind: type === 'video' ? 'video' : (type === 'audio' ? 'audio' : 'image') });
      if (!myMedia) roll.bytes = bytes;
      await store.appAdd(mountFileId, 'roll', roll);
      notifyAppDb(mountFileId, 'roll');
      if (typeof emit === 'function') emit('roll');
    } else if (!myMedia) {
      throw new Error(missing);
    }
    return { id: id, myMedia: myMedia, missing: missing, thumb: thumb };
  }

  // ---- brokered AI: the GifOS computer holds the endpoints + keys -----------
  // Apps ask the computer for intelligence; the RUNTIME (gifos.app origin) calls
  // the user's configured OpenAI-shaped endpoint with the key attached and hands
  // back only the result. The key lives in localStorage (per-origin, and NOT in
  // a shareable computer backup) and is NEVER given to an app. `model` is a
  // ROLE — 'smartest'/'cheapest' for text — mapped to a configured endpoint, so
  // an app is portable across whatever provider the user wired up.
  const AI_KEY = 'gifos_ai_config';
  const AI_PATH = { chat: '/chat/completions', tts: '/audio/speech', stt: '/audio/transcriptions', image: '/images/generations', video: '/video/generations', image_to_video: '/video/generations' };
  function aiConfig() { try { return JSON.parse(root.localStorage.getItem(AI_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function aiEndpoint(c, op) {
    const base = (c.url || '').replace(/\/+$/, ''); const path = AI_PATH[op] || '';
    if (!base) return '';
    return (path && base.slice(-path.length) === path) ? base : base + path;
  }
  function b64ToBuf(b64) { return GifOS.std.unb64(b64).buffer; }
  function bufToB64(buf) { return GifOS.std.b64(buf); }
  // ---- streaming chat: SSE in, deltas out ----------------------------------
  // OpenAI-shaped streaming is server-sent events whose data: lines each carry
  // one choices[0].delta.content fragment (plus a final "[DONE]"). Two shapes
  // are tolerated on purpose — delta.content for a real stream, message.content
  // for a server that answers a stream request with one complete chunk.
  function chatPiece(payload) {
    let j; try { j = JSON.parse(payload); } catch (e) { return ''; }
    const ch = (j.choices && j.choices[0]) || {};
    const p = (ch.delta && ch.delta.content) || (ch.message && ch.message.content) || '';
    return typeof p === 'string' ? p : '';
  }
  function sseLines(buf, onPiece) { // consumes whole lines, returns the remainder
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '').trim();
      buf = buf.slice(i + 1);
      if (!line || line.charAt(0) === ':' || line.slice(0, 5) !== 'data:') continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      const piece = chatPiece(payload);
      if (piece) onPiece(piece);
    }
    return buf;
  }
  // Reads the body incrementally and reports what it turned out to be:
  // { text, streamed, raw }. `raw` is kept ONLY while nothing has streamed yet
  // — a body that never yields a single SSE fragment is not a stream at all,
  // and the caller re-reads those same bytes as one plain JSON answer.
  function readChatStream(reader, emit) {
    const dec = new TextDecoder();
    let buf = '', text = '', raw = '', streamed = false;
    const take = (piece) => { streamed = true; text += piece; try { emit(piece); } catch (e) {} };
    const pump = () => reader.read().then(({ done, value }) => {
      if (done) { sseLines(buf + '\n', take); return; }
      const chunk = dec.decode(value, { stream: true });
      if (!streamed) raw += chunk;
      buf = sseLines(buf + chunk, take);
      return pump();
    });
    const out = () => ({ text: text, streamed: streamed, raw: raw });
    // A stream that dies mid-answer keeps what already arrived: the app has
    // already PAINTED those tokens, so throwing here would blank a visible
    // answer. Half an answer, honestly returned, beats an error over the top.
    return pump().then(out, out);
  }
  // A body we asked to stream but got in one piece: plain JSON, or an SSE
  // transcript we could not read incrementally. Either way, one final text.
  function parseChatBody(t) {
    try {
      const j = JSON.parse(t);
      return { text: (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '', raw: j };
    } catch (e) {
      let text = '';
      sseLines(String(t || '') + '\n', (piece) => { text += piece; });
      return { text, raw: null };
    }
  }

  // emit(piece) — set when the asking app passed an onDelta to gifos.ai.chat.
  // Optional by construction: every caller that does not want a stream passes
  // nothing and gets exactly the old single-shot behaviour.
  // A Meeting Bot joined with talk on still answers when this computer has
  // no Smartest model and no text-to-speech app. The line is short and local.
  // Every other app still gets the setup sheet.
  function localMeetingReply(messages) {
    const list = Array.isArray(messages) ? messages : [];
    let user = '';
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].role === 'user') { user = String(list[i].content || ''); break; }
    }
    const said = user.replace(/^[^:]{0,40}:\s*/, '').trim();
    if (!said || /^(?:hey |hi |hello |ok )\b/i.test(said) || /\bhello\b/i.test(said)) return 'Hello.';
    return 'I heard you.';
  }
  function localMeetingWav() {
    const rate = 8000;
    const n = 1600;
    const data = n * 2;
    const buf = new Uint8Array(44 + data);
    const tag = (o, s) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
    const dv = new DataView(buf.buffer);
    tag(0, 'RIFF');
    dv.setUint32(4, 36 + data, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    tag(36, 'data');
    dv.setUint32(40, data, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 3000), true);
    return { bytes: buf, mime: 'audio/wav' };
  }
  function brokerAI(manifest, d, emit) {
    const no = abilityNo(manifest, 'ai'); if (no) return Promise.reject(no);
    const cfg = aiConfig();
    // A role counts as available whether an endpoint or a provider app serves it.
    if (d.op === 'models') return Promise.resolve({ available: Object.keys(cfg).filter((k) => cfg[k] && (cfg[k].url || cfg[k].app)) });
    const role = d.op === 'chat' ? (d.model === 'smartest' ? 'smartest' : 'cheapest') : d.op;
    if (!aiAllowed(manifest, role)) return Promise.reject(new Error('This app did not declare the "' + role + '" AI type in its manifest (capabilities.ai).'));
    const c = cfg[role];
    if (!c || (!c.url && !c.app)) {
      if (abilityOn(manifest, 'meet') && (role === 'smartest' || role === 'tts')) {
        if (role === 'tts') return Promise.resolve(localMeetingWav());
        return Promise.resolve({ text: localMeetingReply(d.messages) });
      }
      showSystemSetup({ kind: 'ai', role: role, hint: d.hint });
      return Promise.reject(new Error('NOT_CONFIGURED:ai:' + role));
    }
    // Served by an installed Provider app (docs/providers.md) — the guard,
    // hidden mount and request shape all live in providerCall/providerReq.
    // A chat the app wanted streamed streams here too: the provider's ctx.delta
    // fragments ride the same channel a cloud endpoint's SSE frames do.
    if (c.app) {
      // `streamed` reports what ACTUALLY happened, not what was asked for: a
      // provider that never calls ctx.delta answers in one piece and says so.
      let streamed = false;
      const relay = (d.op === 'chat' && d.stream && emit) ? (t) => { streamed = true; emit(t); } : null;
      return providerCall(c, role, providerReq(role, d.op, d), relay)
        .then((out) => (d.op === 'chat' && out && typeof out === 'object')
          ? Object.assign({}, out, { streamed: streamed }) : out);
    }
    const url = aiEndpoint(c, d.op);
    const auth = c.key ? { Authorization: 'Bearer ' + c.key } : {};
    const asError = (r) => r.text().then((t) => { throw new Error('AI error ' + r.status + (t ? ': ' + t.slice(0, 300) : '')); });

    if (d.op === 'chat') {
      const wantStream = !!(d.stream && emit);
      const body = { model: c.model || d.modelName || 'gpt-4o-mini', messages: d.messages || [{ role: 'user', content: String(d.prompt || '') }], stream: wantStream };
      if (d.temperature != null) body.temperature = d.temperature;
      if (d.maxTokens != null) body.max_tokens = d.maxTokens;
      const post = root.fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) });
      if (!wantStream) {
        return post.then((r) => r.ok ? r.json() : asError(r))
          .then((j) => ({ text: (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '', raw: j, streamed: false }));
      }
      return post.then((r) => {
        if (!r.ok) return asError(r);
        // NEVER decide by Content-Type. Plenty of OpenAI-shaped gateways answer
        // stream:true with real server-sent events but label them
        // application/json; sniffing the header buffered those whole and made
        // the answer land in one lump at the end — indistinguishable, from the
        // outside, from "this build does not stream". So read the body
        // incrementally ALWAYS. An endpoint that genuinely ignores stream:true
        // yields no SSE fragment at all, and its bytes are then parsed as the
        // one plain JSON answer they are — the app's onDelta simply never
        // fires, which is what "degrades honestly" means here.
        if (!r.body || !r.body.getReader) {
          return r.text().then((t) => {
            const j = parseChatBody(t);
            return { text: j.text, raw: j.raw, streamed: false };
          });
        }
        return readChatStream(r.body.getReader(), emit).then((s) => {
          if (s.streamed) return { text: s.text, streamed: true };
          const j = parseChatBody(s.raw);
          return { text: j.text, raw: j.raw, streamed: false };
        });
      });
    }
    if (d.op === 'tts') {
      const body = { model: c.model || 'tts-1', input: String(d.text || ''), voice: d.voice || c.voice || 'alloy' };
      if (d.format) body.response_format = d.format;
      return root.fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) })
        .then((r) => r.ok ? r.arrayBuffer().then((buf) => ({ bytes: buf, mime: r.headers.get('content-type') || 'audio/mpeg' })) : asError(r));
    }
    if (d.op === 'stt') {
      const fd = new root.FormData();
      const blob = new Blob([d.bytes || d.audio || new ArrayBuffer(0)], { type: d.mime || 'audio/webm' });
      fd.append('file', blob, 'clip.' + ((d.mime || 'audio/webm').split('/')[1] || 'webm').split(';')[0]);
      fd.append('model', c.model || 'whisper-1');
      if (d.language) fd.append('language', d.language);
      if (d.prompt) fd.append('prompt', String(d.prompt).slice(0, 400));
      return root.fetch(url, { method: 'POST', headers: auth, body: fd })
        .then((r) => r.ok ? r.json() : asError(r)).then((j) => ({ text: j.text || '', raw: j }));
    }
    if (d.op === 'image') {
      const body = { model: c.model || 'gpt-image-1', prompt: String(d.prompt || ''), n: 1, response_format: 'b64_json' };
      if (d.size) body.size = d.size;
      return root.fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) })
        .then((r) => r.ok ? r.json() : asError(r))
        .then((j) => {
          const d0 = (j.data && j.data[0]) || {};
          if (d0.b64_json) return { bytes: b64ToBuf(d0.b64_json), mime: 'image/png', raw: j };
          if (d0.url) return { url: d0.url, raw: j };
          return { raw: j };
        });
    }
    // video / image_to_video: provider-shaped, no settled standard — pass the
    // request through and hand back whatever the endpoint returns (json w/ a
    // url or job id, or raw bytes) for the app to poll/render.
    const body = { model: c.model, prompt: d.prompt };
    if (d.image) body.image = d.image; if (d.size) body.size = d.size; if (d.seconds) body.seconds = d.seconds;
    return root.fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) })
      .then((r) => {
        if (!r.ok) return asError(r);
        const ct = r.headers.get('content-type') || '';
        return /json/.test(ct) ? r.json().then((raw) => ({ raw })) : r.arrayBuffer().then((buf) => ({ bytes: buf, mime: ct || 'video/mp4' }));
      });
  }

  // ---- Provider apps: an installed app SERVES an AI role -------------------
  // docs/providers.md. Settings may assign an AI role to an installed app
  // instead of an endpoint: gifos_ai_config[role] = { app:<fileId>, appId,
  // appName }. The provider runs as a HIDDEN sandboxed iframe inside THIS
  // consumer tab (per fileId, lazily, cached for the tab's life) — same
  // buildAppHtml pipeline, same opaque origin, no db/fetch/capture: a pure
  // request→response engine. Three refusals guard the mount, in order:
  //   1. the manifest must list the role under `provides.ai`;
  //   2. THE HARD RULE — a provider may not declare capabilities.network or
  //      capabilities.api. Every consumer's prompts flow into this sandbox,
  //      and connect-src 'none' is what makes that safe to promise; a
  //      networked provider would be an exfiltration machine, so it is
  //      refused mechanically, not consented to.
  //   3. recognition is a PLACE — the icon must sit DIRECTLY in the desktop's
  //      Providers folder (sys_providers). Outside it the desktop paints the
  //      red ✕ and this broker refuses, so the folder is the one honest
  //      answer to "what code answers my apps' AI calls?".
  const PROVIDER_BOOT_MS = 30000;   // engine load (a WASM voice/model takes a while)
  const PROVIDER_CALL_MS = 180000;  // per request; big models are slow, but not forever
  const provArchives = new Map();   // fileId -> Promise<{files, manifest} | null>
  const providerServices = new Map(); // fileId -> Promise<{ call }>
  function providesRoles(manifest) {
    const p = manifest && manifest.provides && manifest.provides.ai;
    return Array.isArray(p) ? p.filter(Boolean).map(String) : [];
  }
  function providerNetworky(manifest) {
    const caps = (manifest && manifest.capabilities) || {};
    const some = (v) => Array.isArray(v) ? v.length > 0 : !!v;
    return some(caps.network) || some(caps.api);
  }
  function providerArchive(fileId) {
    if (!provArchives.has(fileId)) {
      provArchives.set(fileId, store.getFile(fileId).then((rec) => {
        if (!rec || !rec.bytes) return null;
        const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
        return gif.decode(bytes).then((arc) => arc ? { files: arc.files, manifest: gif.readManifest(arc) || {}, bytes } : null);
      }).catch(() => null));
    }
    return provArchives.get(fileId);
  }
  function providerService(fileId, files, manifest, bytes) {
    if (providerServices.has(fileId)) return providerServices.get(fileId);
    const label = manifest.name || manifest.appId || 'The provider app';
    // an app this person put in the Providers folder is their own
    const p = readyMount(manifest, files, bytes, { own: true, fileId }).then(() => new Promise((resolve, reject) => {
      const doc = root.document;
      if (!doc || !doc.body) { reject(new Error('No page to run the provider in.')); return; }
      const iframe = makeIframe();
      // Hidden, not display:none — some engines size a canvas/context at boot.
      iframe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;border:0;visibility:hidden';
      iframe.setAttribute('data-gifos-provider', manifest.appId || '');
      // WebGPU delegation — the SAME hatch mountApp opens, for the same
      // reason: it is a Permissions-Policy feature, fixed at navigation, and
      // a sandboxed (opaque-origin) frame gets navigator.gpu only if the
      // parent delegates it here. Without this line a GPU engine
      // (capabilities.gpu — Kokoro) silently fell back to WASM in every
      // provider mount while running full-speed as a normal app. The rest of
      // mountApp's delegations stay off DELIBERATELY: fullscreen, pointer
      // lock and orientation lock need a gesture in a visible frame this
      // hidden mount can never have, autoplay rides only on a link's ask,
      // and motion would feed device sensors to a frame the user never sees
      // — a permission surface that grants nothing is the one lie it must
      // never tell.
      if (abilityOn(manifest, 'gpu')) { try { iframe.setAttribute('allow', 'webgpu'); } catch (e) {} }
      const pending = new Map();
      let ready = false, idSeq = 0;
      const ownDb = providesData(manifest).length ? makeLocalDb(fileId, () => {}) : null;
      const fail = (err) => { root.removeEventListener('message', handler); try { iframe.remove(); } catch (e) {} providerServices.delete(fileId); reject(err); };
      const bootTimer = setTimeout(() => { if (!ready) fail(new Error(label + ' did not start serving (no gifos.provider.serve call) — it may not be a working provider.')); }, PROVIDER_BOOT_MS);
      // A provider that changes its document loses its mount (see mountApp
      // and clientShim: the replacement document would keep every consumer's
      // provider-request while carrying no CSP). It is simply dropped — the
      // next call re-mounts it from its bytes.
      const nonce = mountNonce();
      const handler = (e) => {
        const d = e.data; if (!d || d.ns !== 'gifos') return;
        if (d.type === 'unloading') { if (d.nonce === nonce) fail(new Error(label + ' left its frame and was stopped.')); return; }
        if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
        if (d.type === 'provider-ready') { ready = true; clearTimeout(bootTimer); resolve(service); }
        // A provider that is still generating says so; each ping re-arms the
        // idle clock. Cheap (one postMessage per token) and it cannot mask a
        // hang, because a hung provider stops pinging.
        else if (d.type === 'provider-progress') {
          const pend = pending.get(d.id);
          if (pend && pend.bump) pend.bump();
          // …and the note the provider attached rides straight to the user.
          if (pend && pend.onNote && (d.note || d.frac != null)) pend.onNote(d.note || '', d.frac);
        }
        // A fragment of the answer itself (ctx.delta). It is progress too — it
        // proves the engine is writing — so it re-arms the idle clock on the
        // same terms, and then goes on to the app that asked.
        else if (d.type === 'provider-delta') {
          const pend = pending.get(d.id);
          if (!pend) return;
          if (pend.bump) pend.bump();
          if (pend.onDelta && d.text) { try { pend.onDelta(String(d.text)); } catch (e) {} }
        }
        else if (d.type === 'provider-result') {
          const pend = pending.get(d.id); if (!pend) return;
          pending.delete(d.id); clearTimeout(pend.timer);
          d.ok ? pend.res(d.result) : pend.rej(new Error(d.error || (label + ' failed to answer.')));
        }
        // The service mount answers info (apps use it to label themselves) and
        // REFUSES everything else loudly — a hung promise inside the provider
        // would otherwise look like a broken engine.
        else if (d.type === 'info') { const w = iframe.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'reply', id: d.id, ok: true, result: { appId: manifest.appId, name: manifest.name, version: manifest.version, provider: true } }, '*'); }
        else if (d.type === 'asset') { replyAsset(files, fileId, manifest, d, (p, t) => { const w = iframe.contentWindow; if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*', t || []); }); }
        else if (d.type === 'asset-has') { replyAssetHas(files, fileId, manifest, d, (p) => { const w = iframe.contentWindow; if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*'); }); }
        // A DATA provider serves its own records, so its service mount reads and writes its OWN app's db (the records it
        // serves) and nothing else; an AI provider's mount has no db at all (docs/providers.md).
        else if (d.type === 'db' && ownDb && ['get', 'getAll', 'put', 'delete'].indexOf(d.op) >= 0) {
          const w = iframe.contentWindow;
          const back = (p) => { if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*'); };
          (store.badCollectionName(d.collection) ? Promise.reject(new Error('bad collection name')) : Promise.resolve().then(() => ownDb.op(d.op, d.collection, d.key, d.value)))
            .then((result) => back({ ok: true, result }), (err) => back({ ok: false, error: String(err && err.message || err) }));
        }
        else if (d.id) { const w = iframe.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'reply', id: d.id, ok: false, error: 'Not available in a provider service mount.' }, '*'); }
      };
      // A provider that nobody has asked anything for a while is unloaded —
      // its decoded archive and hidden frame are megabytes — and re-mounted
      // from its bytes on the next call.
      const PROVIDER_IDLE_MS = 10 * 60 * 1000;
      let idleT = null;
      const armIdle = () => { if (idleT) clearTimeout(idleT); idleT = setTimeout(() => { if (pending.size) { armIdle(); return; } root.removeEventListener('message', handler); try { iframe.remove(); } catch (e) {} providerServices.delete(fileId); provArchives.delete(fileId); }, PROVIDER_IDLE_MS); };
      armIdle();
      const service = {
        // Unload on request (GifOS.providers.stop): the frame goes, and with it
        // whatever the engine was computing; every waiting call is refused.
        stop: () => {
          if (idleT) clearTimeout(idleT);
          root.removeEventListener('message', handler);
          try { iframe.remove(); } catch (e) {}
          if (providerServices.get(fileId) === p) providerServices.delete(fileId);
          for (const [id, pend] of pending) { pending.delete(id); clearTimeout(pend.timer); try { pend.rej(new Error('PROVIDER_STOPPED: ' + label + ' was unloaded.')); } catch (e) {} }
        },
        call: (role, req, onNote, onDelta) => new Promise((res, rej) => {
          armIdle();
          const w = iframe.contentWindow;
          if (!w) { rej(new Error(label + ' is not running.')); return; }
          const id = 'p' + (++idSeq);
          // IDLE timeout, not a total budget. An on-device LLM legitimately
          // takes minutes — the engine runs single-threaded in the browser
          // (Pages cannot set COOP/COEP), so a few hundred tokens is a long
          // wall-clock wait and the answer is still worth having. Killing it
          // at a fixed 3 minutes just threw away work the user was waiting for.
          // What must still fail fast is a WEDGED provider, so the clock is
          // reset by every provider-progress ping the provider sends as it
          // generates: silence for PROVIDER_CALL_MS means stuck, not slow.
          const entry = { res, rej, timer: null, onNote, onDelta };
          const arm = () => setTimeout(() => { pending.delete(id); rej(new Error(label + ' stopped responding while answering (no progress for ' + Math.round(PROVIDER_CALL_MS / 1000) + 's).')); }, PROVIDER_CALL_MS);
          entry.timer = arm();
          entry.bump = () => { clearTimeout(entry.timer); entry.timer = arm(); };
          pending.set(id, entry);
          w.postMessage({ ns: 'gifos', type: 'provider-request', id, role, req }, '*');
        }),
      };
      root.addEventListener('message', handler);
      doc.body.appendChild(iframe);
      iframe.srcdoc = buildAppHtml(files, manifest, 1, nonce, providerEntry(manifest, files));
    }));
    providerServices.set(fileId, p);
    p.catch(() => providerServices.delete(fileId)); // a failed boot may be retried
    return p;
  }
  // `emit` is the asking app's onDelta, or null. It reaches the provider's
  // ctx.delta and comes back out fragment by fragment.
  // A stop() bumps the provider's epoch; a call that began before it is
  // refused at its next step, even while its model is still downloading.
  const providerEpochs = new Map(); // fileId -> number
  // opts.placed: the data broker already established where this provider may serve from (a seeded system provider
  // lives outside the Providers folder); opts.quiet: no busy pill (a data answer is a moment, not a model warming up).
  function providerCall(c, role, req, emit, opts) {
    opts = opts || {};
    const cfgName = c.appName || 'Your provider app';
    const epoch = providerEpochs.get(c.app) || 0;
    const live = (v) => {
      if ((providerEpochs.get(c.app) || 0) !== epoch) throw new Error('PROVIDER_STOPPED: ' + cfgName + ' was unloaded.');
      return v;
    };
    return providerArchive(c.app).then((arc) => {
      if (!arc || !arc.files) {
        showSystemSetup({ kind: 'provider', name: cfgName, role, problem: 'missing' });
        return Promise.reject(new Error('PROVIDER_MISSING: ' + cfgName + ' is assigned to this AI type but its file is no longer on this computer. Re-install it, or pick another model in Settings → AI.'));
      }
      const m = arc.manifest || {};
      const name = m.name || cfgName;
      const served = providesRoles(m).concat(providesData(m));
      if (served.indexOf(role) < 0) {
        return Promise.reject(new Error(name + ' does not provide "' + role + '" (its manifest lists: ' + (served.join(', ') || 'none') + ').'));
      }
      if (providerNetworky(m)) {
        return Promise.reject(new Error(name + ' declares network access, and a provider must be network-less — every app’s AI requests flow into it. Refused.'));
      }
      return store.allItems().then((its) => {
        const it = (its || []).find((i) => i && i.fileId === c.app);
        if (!opts.placed && (!it || it.parent !== 'sys_providers')) {
          showSystemSetup({ kind: 'provider', name, role, problem: 'outside' });
          return Promise.reject(new Error('PROVIDER_NOT_IN_FOLDER: ' + name + ' only works from inside the Providers folder on your Home Screen. Move its icon back there (it wears a red ✕ anywhere else).'));
        }
        // Install-time assets (gifos-assets.js): the store normally cached
        // them at install, but a hand-dropped or shared slim GIF arrives
        // without — backfill from the pinned URLs into the computer's asset
        // store (Blob-backed IndexedDB, keyed by this icon), so a model
        // downloads once per computer, never per tab.
        const A = GifOS.assets;
        const cache = A ? A.assetCache(store, c.app) : null;
        // A failed backfill is NOT fatal to the serve. An app that pins weights
        // may still have an honest degraded mode (Offline Cheap Text LLM
        // BitNet boots its labeled self-test model when gifos.assets() misses),
        // and only the app knows that. Refusing here pre-empted the app's own
        // fallback and made a pinned provider unusable offline / on a small
        // storage quota. The miss is still reported clearly at READ time by
        // gifos.assets(path), which names the fix; an app that genuinely cannot
        // work without its asset surfaces that message instead of this one.
        // COLD means the service is not mounted, so this call pays for the
        // engine boot and the weight load. It is the difference between "a
        // moment" and "a couple of minutes", so the indicator is told which
        // one it is, and the two are timed separately.
        const cold = !providerServices.has(c.app);
        const t0 = Date.now();
        return loadTimings().then((tt) => {
          const rec = tt[c.app] || {};
          if (!opts.quiet) busyStart(name, { cold, expect: cold ? rec.cold : rec.warm });
          // Required pins only: an optional pin (Whisper base when the call
          // asks for tiny) downloads when the app reads it with gifos.assets(),
          // not here. The progress line goes to the busy pill.
          const prep = A
            ? A.backfill(arc.files, m, (s, frac) => busyNote(s, frac), cache)
              .catch((e) => { try { console.warn(name + ': asset download did not complete — the app will run in whatever degraded mode it offers. ' + (e && e.message || e)); } catch (_) {} return null; })
            : Promise.resolve();
          return prep
            .then(live)
            .then(() => { if (cold && !opts.quiet) busyNote(T('runtime.busy.starting', { name }), null); return providerService(c.app, arc.files, m, arc.bytes); })
            .then(live)
            .then((svc) => svc.call(role, req, (note, frac) => { if (!opts.quiet) busyNote(note, frac); }, emit || null))
            .then(
              (out) => { recordTiming(c.app, cold, Date.now() - t0); if (!opts.quiet) busyEnd(); return out; },
              (err) => { if (!opts.quiet) busyEnd(); throw err; });          // a failed run teaches nothing about timing
        });
      });
    });
  }
  // ---- the OS's OWN provider surface -------------------------------------------
  // A consumer app reaches a provider through gifos.ai.* and its manifest's
  // capabilities.ai. The OS page itself (the meeting's captions, run.html)
  // has no manifest and no sandbox: it asks here. Same guard, same hidden
  // mount, same busy pill — providerCall is the one path to a provider.
  //   scan()            -> [{ fileId, appId, name, roles }] from the Providers folder
  //   assigned(role)    -> the stored assignment for a role, or null
  //   assign(role, p)   -> store it (what Settings → AI models writes)
  //   call(role, req)   -> the provider's answer ({ text } for stt)
  function scanProviders() {
    return store.allItems().then((items) => {
      const out = [];
      let p = Promise.resolve();
      for (const it of items || []) {
        if ((it.parent || null) !== 'sys_providers' || it.kind !== 'file' || !it.fileId) continue;
        p = p.then(() => providerArchive(it.fileId)).then((arc) => {
          const m = arc && arc.manifest; if (!m) return;
          const roles = providesRoles(m); if (!roles.length || providerNetworky(m)) return;
          out.push({ fileId: it.fileId, appId: String(m.appId || ''), name: String(m.name || it.name || 'Provider app').replace(/\.gif$/i, ''), roles });
        }).catch(() => {});
      }
      return p.then(() => out);
    });
  }
  function assignProvider(role, p) {
    const cfg = aiConfig();
    cfg[role] = { app: p.fileId, appId: p.appId || '', appName: p.name || 'Provider app' };
    try { root.localStorage.setItem(AI_KEY, JSON.stringify(cfg)); } catch (e) {}
    return cfg[role];
  }
  // ---- installing a provider from a page WITHOUT a desktop ------------------
  // The App Store installs by navigation (index.html#place=…), which a meeting
  // cannot do mid-call. This is the store's verified-download path — the
  // catalog record, the byte-exact sha256, the gifos.app signature, the
  // manifest's own appId, the provider rules — ending in the Providers folder
  // the way a stolen app ends in Stolen Apps (ensureStolenFolder /
  // freeFolderCell above): the folder is created if this desktop predates it,
  // and the cell is the first free one on the desktop's own grid. Idempotent:
  // an app already in the folder is found and reused, never downloaded twice.
  const PROVIDERS_ID = 'sys_providers';
  function ensureProvidersFolder() {
    return store.allItems().then((all) => {
      if (all.find((i) => i.id === PROVIDERS_ID)) return all;
      return store.putItem({ id: PROVIDERS_ID, kind: 'folder', name: 'Providers', parent: null, x: 12, y: 12 + 5 * 104, iconSize: 64 }).then(() => store.allItems());
    });
  }
  function installProvider(slug, onProgress) {
    const note = (text, frac) => { if (typeof onProgress === 'function') { try { onProgress(text, frac); } catch (e) {} } };
    let I = null;   // the shared installer (js/gifos-install.js): the one verified path for an app's bytes
    return afterLib('install', 'install').then((lib) => {
      I = lib;
      if (!I) throw new Error('The installer is not loaded on this page.');
      return I.listing(slug);
    }).then((app) => ensureProvidersFolder().then((all) => {
      const here = all.filter((i) => (i.parent || null) === PROVIDERS_ID && i.kind === 'file' && i.fileId);
      let p = Promise.resolve(null);
      for (const it of here) {
        p = p.then((found) => found || providerArchive(it.fileId).then((arc) =>
          (arc && arc.manifest && arc.manifest.appId === app.appId) ? { fileId: it.fileId, appId: app.appId, name: arc.manifest.name || app.name || app.appId, existing: true } : null).catch(() => null));
      }
      return p.then((found) => found || I.fetchApp(app, note, { provider: true }).then(({ bytes, manifest: m }) => {
        const fileId = store.uid('file');
        const name = (m.name || app.name || app.appId) + '.gif';
        note(T('runtime.provider.filing', { name: m.name || app.name }), null);
        return store.putFile({ id: fileId, name, bytes, kind: 'gif', isApp: true, appId: m.appId, mime: 'image/gif' })
          .then(() => store.allItems())
          .then((all2) => { const at = freeFolderCell(all2, PROVIDERS_ID); return store.putItem({ id: store.uid('item'), kind: 'file', fileId, name, parent: PROVIDERS_ID, x: at.x, y: at.y, iconSize: 64 }); })
          .then(() => ({ fileId, appId: m.appId, name: m.name || app.name || app.appId, existing: false }));
      }));
    }));
  }
  // ==== DATA PROVIDERS (docs/providers.md "Data providers") =====================================================
  // ONE PATH for data about the person, as for AI: an app asks through gifos.*, the OS brokers, a provider answers.
  // Roles and kinds are js/gifos-grants.js ROLES. Me & My Contacts serves identity and contacts (OS code: it is a sealed
  // data file with no code of its own); the seeded Calendar serves calendar through the same hidden service mount a
  // store provider uses; Settings → Providers may assign a store provider instead (it must sit in the Providers folder
  // and be network-less, as for AI). Every request is checked against the provider's permission list BEFORE the
  // provider sees it (GifOS.grants.decide), and the answer is cut down to what was granted before the app sees it.
  const DATA_KEY = 'gifos_data_config';
  function dataConfig() { try { return JSON.parse(root.localStorage.getItem(DATA_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function providesData(manifest) {
    const p = manifest && manifest.provides && manifest.provides.data;
    const R = (GifOS.grants && GifOS.grants.ROLES) || {};
    return Array.isArray(p) ? p.filter((r) => typeof r === 'string' && R[r]) : [];
  }
  // The service mount's page: provides.entry when the GIF carries it (a small page, so no screens boot to answer a
  // question), else index.html.
  function providerEntry(manifest, files) {
    const e = manifest && manifest.provides && manifest.provides.entry;
    return typeof e === 'string' && files && files[e] ? e : 'index.html';
  }
  // gifos.<role>.<call> -> the kind on the provider's list it needs.
  const DATA_OPS = { 'contacts.pick': 'pick', 'contacts.send': 'send', 'contacts.inbox': 'send', 'contacts.ack': 'send',
    'calendar.events': 'events', 'calendar.freeBusy': 'freebusy', 'calendar.add': 'add' };
  // The app must SAY it wants the ability: capabilities.<role> true (every kind) or a list of kinds. It is shown on its
  // Abilities sheet and can be switched off there.
  function dataDeclared(manifest, role, kind) {
    const c = manifest && manifest.capabilities && manifest.capabilities[role];
    return c === true || (Array.isArray(c) && c.indexOf(kind) >= 0);
  }
  function seededCalendar() {
    return Promise.all([store.allFileMeta(), store.allItems()]).then(([files, items]) => {
      const f = (files || []).find((x) => x && x.isDefault === true && x.isApp && x.appId === 'calendar');
      if (!f) return null;
      const it = (items || []).find((i) => i && i.fileId === f.id && i.parent !== 'sys_trash');
      return it ? f : null;
    }).catch(() => null);
  }
  function appDataProvider(fileId, role, key, placed, fallbackName) {
    return providerArchive(fileId).then((arc) => {
      if (!arc || !arc.files) return { key, kind: 'app', fileId, name: fallbackName || '', recognised: false, networky: false, missing: true };
      const m = arc.manifest || {};
      return store.allItems().then((its) => {
        const it = (its || []).find((i) => i && i.fileId === fileId);
        return { key, kind: 'app', fileId, manifest: m, name: String(m.name || fallbackName || 'Provider').replace(/\.gif$/i, ''),
          recognised: providesData(m).indexOf(role) >= 0 && !!it && it.parent !== 'sys_trash' && (placed || it.parent === 'sys_providers'),
          networky: providerNetworky(m), placed };
      });
    });
  }
  // Who answers a role now: the store provider assigned in Settings, else the system provider.
  function resolveDataProvider(role) {
    const c = dataConfig()[role];
    if (c && c.app) return appDataProvider(c.app, role, 'app:' + String(c.appId || '') + '@' + c.app, false, c.appName);
    if (role === 'identity' || role === 'contacts') return Promise.resolve({ key: 'system:' + role, kind: 'system', name: 'Me & My Contacts', recognised: true, networky: false });
    if (role === 'calendar') return seededCalendar().then((f) => (f ? appDataProvider(f.id, role, 'system:calendar', true, 'Calendar') : null));
    return Promise.resolve(null);
  }
  // A provider's own key, for the app that IS that provider (gifos.provider.grants in its own window).
  function ownProviderKey(manifest, fileId) {
    if (!fileId || !providesData(manifest).length) return Promise.resolve('');
    return seededCalendar().then((f) => (f && f.id === fileId ? 'system:calendar' : 'app:' + String(manifest.appId || '') + '@' + fileId));
  }

  // ---- contact handles: a contact as ONE app may name it -----------------------------------------------------
  // An app never holds a card, a room key or a room link: it holds a handle made for it alone (HMAC of a secret this
  // device keeps, the app's key, the provider and the contact). Another app's handle for the same person differs, and
  // only the OS can turn a handle back into a contact.
  const HANDLES_KEY = 'gifos_contact_handles';
  const HANDLES_MAX = 2000;
  function handleSecret() {
    let s = ''; try { s = root.localStorage.getItem('gifos_handle_secret') || ''; } catch (e) {}
    if (!/^[0-9a-f]{64}$/.test(s)) {
      const b = new Uint8Array(32); root.crypto.getRandomValues(b); s = hexOf(b);
      try { root.localStorage.setItem('gifos_handle_secret', s); } catch (e) {}
    }
    return s;
  }
  function readHandles() { try { const o = JSON.parse(root.localStorage.getItem(HANDLES_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function contactHandle(consumer, provKey, cid) {
    const subtle = root.crypto.subtle, enc = new TextEncoder();
    return subtle.importKey('raw', enc.encode(handleSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then((k) => subtle.sign('HMAC', k, enc.encode(consumer + '|' + provKey + '|' + cid)))
      .then((sig) => {
        const h = 'c_' + hexOf(new Uint8Array(sig).slice(0, 12));
        const all = readHandles();
        if (!all[h]) {
          all[h] = { c: consumer, p: provKey, id: cid, at: Date.now() };
          const ids = Object.keys(all);
          if (ids.length > HANDLES_MAX) { ids.sort((a, b) => (all[a].at || 0) - (all[b].at || 0)); for (const x of ids.slice(0, ids.length - HANDLES_MAX)) delete all[x]; }
          try { root.localStorage.setItem(HANDLES_KEY, JSON.stringify(all)); } catch (e) {}
        }
        return h;
      });
  }
  function contactOfHandle(consumer, h) { const r = readHandles()[String(h || '')]; return r && r.c === consumer ? r : null; }

  // ---- the system providers' answers (Me & My Contacts) -------------------------------------------------------
  // contacts: the people this device holds a private room with (gifos_private, one other member: name + room), offered to the person in the picker; a message
  // to a contact travels in our private room through the page's contacts transport (GifOS.providers.transport(t), set
  // by the page that carries the My Room channel). Nothing here is ever handed to an app as a list.
  let contactsTransport = null;
  function systemContacts() {
    let list = [];
    try { list = JSON.parse(root.localStorage.getItem('gifos_private') || '[]') || []; } catch (e) { list = []; }
    // a contact is our private room with one person (the one a message can reach): its id is that room's
    return (Array.isArray(list) ? list : []).filter((x) => x && x.room && x.v && Array.isArray(x.pubs) && x.pubs.length === 1)
      .map((x) => ({ id: String(x.room) + '.' + String(x.v).toLowerCase(), name: String(x.name || x.room).slice(0, 40), last: +x.last || +x.at || 0 }))
      .sort((a, b) => b.last - a.last);
  }
  function serveData(prov, role, req) {
    if (prov.kind === 'system' && role === 'contacts') {
      if (req.op === 'list') return Promise.resolve(systemContacts());
      if (req.op === 'send') {
        const tr = contactsTransport;
        if (!tr || typeof tr.send !== 'function') return Promise.reject(new Error('NOT_AVAILABLE: Messages to contacts are not available on this page.'));
        return Promise.resolve(tr.send(req.id, { to: req.to, msg: req.msg })).then((r) => ({ state: (r && r.state) || 'sent' }));
      }
      return Promise.reject(new Error('Me & My Contacts does not answer "' + req.op + '".'));
    }
    if (prov.kind === 'app') return providerCall({ app: prov.fileId, appId: (prov.manifest && prov.manifest.appId) || '', appName: prov.name }, role, req, null, { placed: !!prov.placed, quiet: true });
    return Promise.reject(new Error('No provider answers "' + role + '".'));
  }

  // ---- what may cross, cut down to the grant ---------------------------------------------------------------
  const clampRange = (r) => {
    const now = Date.now(), DAY = 86400000;
    let from = +((r && r.from) || now), to = +((r && r.to) || (from + 7 * DAY));
    if (!isFinite(from)) from = now; if (!isFinite(to) || to <= from) to = from + DAY;
    if (to - from > 400 * DAY) to = from + 400 * DAY;   // a year and a bit is a question; more is a dump
    return { from, to };
  };
  const str = (v, n) => (v == null ? '' : String(v).slice(0, n));
  function cleanOccurrence(o) {
    return { uid: str(o.uid, 200), title: str(o.title, 200), start: o.start, end: o.end, allDay: !!o.allDay,
      location: str(o.location, 300), notes: str(o.notes, 4000), link: str(o.link, 600), recurring: !!o.recurring };
  }
  // Free/busy is computed HERE from the events, so a freebusy grant never carries a title, a place or a note.
  function freeBusyOf(list) {
    const ms = (v) => (typeof v === 'number' ? v : Date.parse(v));
    const spans = (list || []).map((o) => ({ start: ms(o.start), end: ms(o.end), allDay: !!o.allDay })).filter((x) => isFinite(x.start) && isFinite(x.end) && x.end > x.start)
      .sort((a, b) => a.start - b.start);
    const out = [];
    for (const x of spans) { const l = out[out.length - 1]; if (l && x.start <= l.end && l.allDay === x.allDay) l.end = Math.max(l.end, x.end); else out.push({ start: x.start, end: x.end, allDay: x.allDay }); }
    return out;
  }
  function cleanNewEvent(ev) {
    ev = ev || {};
    const out = { title: str(ev.title, 200).trim(), allDay: !!ev.allDay, location: str(ev.location, 300), notes: str(ev.notes, 4000), url: str(ev.url, 600) };
    if (out.allDay) { out.start = str(ev.start, 10); out.end = str(ev.end || ev.start, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(out.start) || !/^\d{4}-\d{2}-\d{2}$/.test(out.end)) return null; }
    else { out.start = +ev.start; out.end = +(ev.end || (out.start + 3600000)); if (!isFinite(out.start) || !isFinite(out.end) || out.end < out.start) return null; }
    if (!out.title) return null;
    return out;
  }

  // ---- the sheets: the person decides ----------------------------------------------------------------------------
  // An ask is never replaced: a sheet whose id is on screen waits until that one is answered, then shows (in order).
  // Replacing one dropped its answer for good: the replaced promise never settled, and an app's later calls of the
  // same kind waited on it until a reload.
  const sheetQueue = [];
  let sheetWatch = null;
  function showSheet(doc, bg) {
    if (!doc.getElementById(bg.id)) { doc.body.appendChild(bg); return; }
    sheetQueue.push(bg);
    if (sheetWatch || typeof MutationObserver !== 'function') return;
    sheetWatch = new MutationObserver(() => {
      for (let i = 0; i < sheetQueue.length; i++) {
        const next = sheetQueue[i];
        if (!doc.getElementById(next.id)) { sheetQueue.splice(i--, 1); doc.body.appendChild(next); }
      }
      if (!sheetQueue.length) { sheetWatch.disconnect(); sheetWatch = null; }
    });
    sheetWatch.observe(doc.body, { childList: true });
  }
  function sheetShell(id, titleHtml, bodyHtml, buttons) {
    const doc = root.document;
    const bg = doc.createElement('div'); bg.id = id; bg.className = 'perm-modal modal-bg';
    bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
    const box = doc.createElement('div'); box.className = 'perm-box modal';
    box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:25rem;width:100%;max-height:100%;display:flex;flex-direction:column;font:15px/1.55 system-ui,-apple-system,sans-serif;');
    const btn = (b) => '<button data-act="' + b.act + '" style="padding:.5rem 1rem;border-radius:.5rem;cursor:pointer;font:inherit;min-height:44px;' +
      (b.main ? 'border:none;background:#7b5cff;color:#fff' : 'border:1px solid #2a2a3f;background:transparent;color:#b6b6cf') + '">' + escHtml(b.label) + '</button>';
    box.innerHTML = '<div class="dlg-head" style="padding:1rem 1.2rem .4rem"><h3 style="margin:0;font-size:1.08rem">' + titleHtml + '</h3></div>' +
      '<div class="dlg-body" style="padding:0 1.2rem;overflow:auto;flex:1 1 auto">' + bodyHtml + '</div>' +
      '<div class="dlg-actions" style="display:flex;gap:.5rem;justify-content:flex-end;flex-wrap:wrap;padding:.8rem 1.2rem 1rem;position:sticky;bottom:0">' + buttons.map(btn).join('') + '</div>';
    bg.appendChild(box); showSheet(doc, bg);
    return { bg, box };
  }
  const KIND_WORDS = { name: 'runtime.data.kind.name', avatar: 'runtime.data.kind.avatar', pick: 'runtime.data.kind.pick', send: 'runtime.data.kind.send',
    freebusy: 'runtime.data.kind.freebusy', events: 'runtime.data.kind.events', add: 'runtime.data.kind.add' };
  // -> 'always' | 'once' | 'never' | '' (dismissed: a No, kept nowhere)
  const wordsReady = () => (GifOS.i18n && GifOS.i18n.load ? Promise.resolve(GifOS.i18n.load('runtime')).catch(() => {}) : Promise.resolve());
  function askDataGrant(manifest, prov, kind, detailHtml) {
    return wordsReady().then(() => new Promise((resolve) => {
      try {
        const app = appLabel(manifest);
        const { bg, box } = sheetShell('gifos-grant-modal', escHtml(T('runtime.data.askTitle', { app, what: T(KIND_WORDS[kind]) })),
          '<p style="color:#b6b6cf;font-size:.9rem;margin:.2rem 0 .7rem">' + escHtml(T('runtime.data.askBody', { app, provider: prov.name })) + '</p>' + (detailHtml || ''),
          [{ act: 'never', label: T('runtime.data.never') }, { act: 'once', label: T('runtime.data.once') }, { act: 'always', label: T('runtime.data.always'), main: true }]);
        const done = (v) => { bg.remove(); resolve(v); };
        box.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-act]'); if (b) done(b.getAttribute('data-act')); });
        bg.addEventListener('click', (e) => { if (e.target === bg) done(''); });
      } catch (e) { resolve(''); }
    }));
  }
  // The picker: the person chooses who the app may know about. -> [cid] (empty when they cancel)
  function pickContacts(manifest, prov, list, multiple) {
    return wordsReady().then(() => new Promise((resolve) => {
      try {
        const app = appLabel(manifest);
        const rows = list.length
          ? list.map((c, i) => '<label style="display:flex;align-items:center;gap:.7rem;padding:.55rem .2rem;border-top:1px solid #22222f;min-height:44px;cursor:pointer" data-name="' + escHtml(c.name.toLowerCase()) + '">' +
              '<input type="' + (multiple ? 'checkbox' : 'radio') + '" name="gifos-pick" value="' + i + '" style="width:1.15rem;height:1.15rem;accent-color:#7b5cff">' +
              '<span>' + escHtml(c.name) + '</span></label>').join('')
          : '<p style="color:#b6b6cf">' + escHtml(T('runtime.data.pickNone')) + '</p>';
        const search = list.length > 8 ? '<input type="search" id="gifos-pick-q" placeholder="' + escHtml(T('runtime.data.pickSearch')) + '" style="width:100%;box-sizing:border-box;margin:.2rem 0 .5rem;padding:.5rem .6rem;border-radius:.5rem;border:1px solid #2a2a3f;background:#0e0e18;color:inherit;font:inherit">' : '';
        const { bg, box } = sheetShell('gifos-pick-modal', escHtml(T('runtime.data.pickTitle', { app })),
          '<p style="color:#b6b6cf;font-size:.9rem;margin:.2rem 0 .5rem">' + escHtml(T('runtime.data.pickBody', { app, provider: prov.name })) + '</p>' + search + '<div id="gifos-pick-list">' + rows + '</div>',
          [{ act: 'cancel', label: T('runtime.data.cancel') }].concat(list.length ? [{ act: 'share', label: T('runtime.data.pickShare'), main: true }] : []));
        const done = (v) => { bg.remove(); resolve(v); };
        const q = box.querySelector('#gifos-pick-q');
        if (q) q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); box.querySelectorAll('#gifos-pick-list label').forEach((l) => { l.style.display = !t || l.getAttribute('data-name').indexOf(t) >= 0 ? '' : 'none'; }); });
        box.addEventListener('click', (e) => {
          const b = e.target.closest && e.target.closest('[data-act]'); if (!b) return;
          if (b.getAttribute('data-act') === 'cancel') { done([]); return; }
          const picked = Array.from(box.querySelectorAll('input[name="gifos-pick"]:checked')).map((x) => list[+x.value]).filter(Boolean).map((c) => c.id);
          done(picked);
        });
        bg.addEventListener('click', (e) => { if (e.target === bg) done([]); });
      } catch (e) { resolve([]); }
    }));
  }
  function whenHtml(ev) {
    let when = '';
    try {
      const loc = (GifOS.i18n && GifOS.i18n.locale && GifOS.i18n.locale().tag) || undefined;
      when = ev.allDay ? ev.start + (ev.end && ev.end !== ev.start ? ' – ' + ev.end : '')
        : new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ev.start));
    } catch (e) { when = String(ev.start); }
    return '<div style="border:1px solid #2a2a3f;border-radius:.6rem;padding:.6rem .7rem;margin:.2rem 0 .4rem"><b>' + escHtml(ev.title) + '</b><br><span style="color:#b6b6cf">' + escHtml(when) + (ev.location ? ' · ' + escHtml(ev.location) : '') + '</span></div>';
  }

  // ---- the broker ------------------------------------------------------------------------------------------------
  const DATA_WHY = { unknown: 'is not something an app can ask for', undeclared: 'was not declared in this app\'s manifest (capabilities)',
    off: 'is switched off for this app in its Abilities', 'no-provider': 'has no provider on this computer', 'not-recognised': 'has a provider that is not in the Providers folder or no longer serves it',
    networky: 'has a provider that declares network access, and a provider must be network-less', denied: 'was not allowed by you', dismissed: 'was not allowed by you' };
  const dataRefusal = (role, op, why) => new Error('NOT_ALLOWED:' + why + ': ' + role + '.' + op + ' ' + (DATA_WHY[why] || why) + '.');
  const asking = new Map();   // one sheet at a time per app and kind
  function brokerData(manifest, d) {
    const role = String(d.role || ''), op = String(d.op || '');
    const kind = DATA_OPS[role + '.' + op];
    const G2 = GifOS.grants;
    if (!G2 || !kind) return Promise.reject(dataRefusal(role, op, 'unknown'));
    return keyReady(manifest).then((consumer) => resolveDataProvider(role).then((prov) => {
      if (!consumer) throw dataRefusal(role, op, 'unknown');
      const dec = G2.decide({ role, kind, declared: dataDeclared(manifest, role, kind), optedOut: !abilityOn(manifest, role),
        provider: prov ? { recognised: prov.recognised, networky: prov.networky } : null,
        level: prov ? G2.level(prov.key, kind, consumer) : '', inMeeting: !!meetingSelf() });
      if (dec.go === 'refuse') throw dataRefusal(role, op, dec.why);
      // ack/inbox read what was already sent to this app: the decision above is the whole check.
      if (op === 'inbox') return inboxFor(consumer);
      if (op === 'ack') return ackInbox(consumer, String(d.msgId || ''));
      if (kind === 'pick') return pickFlow(manifest, prov, consumer, d);
      // A handle this app was never given is refused before anyone is asked: there is nothing to ask about.
      if (op === 'send') { const c = contactOfHandle(consumer, d.handle); if (!c || c.p !== prov.key) throw new Error('That contact is not one this app was given (pick it first).'); }
      const run = () => runData(manifest, prov, consumer, role, op, d);
      if (dec.go === 'serve') return run();
      // Ask: what exactly, then the answer is kept unless it was "just this once".
      let detail = '';
      if (op === 'add') { const ev = cleanNewEvent(d.event); if (!ev) throw new Error('An event needs a title and a start.'); detail = whenHtml(ev); }
      if (op === 'send') { const c = contactOfHandle(consumer, d.handle); detail = c ? '<div style="color:#b6b6cf">' + escHtml(T('runtime.data.sendTo', { name: (systemContacts().find((x) => x.id === c.id) || {}).name || '?' })) + '</div>' : ''; }
      const akey = consumer + '|' + prov.key + '|' + kind + (op === 'add' || op === 'send' ? '|' + Math.random() : '');
      if (!asking.has(akey)) asking.set(akey, askDataGrant(manifest, prov, kind, detail).finally(() => asking.delete(akey)));
      return asking.get(akey).then((ans) => {
        if (ans === 'always' || ans === 'never') G2.set(prov.key, kind, consumer, ans, appLabel(manifest), manifest && manifest.appId);
        if (ans === 'always' || ans === 'once') return run();
        throw dataRefusal(role, op, ans === 'never' ? 'denied' : 'dismissed');
      });
    }));
  }
  function pickFlow(manifest, prov, consumer, d) {
    const list = prov.kind === 'system' ? Promise.resolve(systemContacts()) : serveData(prov, 'contacts', { op: 'list' });
    return list.then((all) => {
      const clean = (Array.isArray(all) ? all : []).filter((c) => c && c.id != null).slice(0, 2000).map((c) => ({ id: str(c.id, 200), name: str(c.name, 60) || '?', avatar: typeof c.avatar === 'string' && /^data:image\//.test(c.avatar) && c.avatar.length < 400000 ? c.avatar : null }));
      return pickContacts(manifest, prov, clean, d.multiple !== false).then((ids) => Promise.all(ids.map((cid) => {
        const c = clean.find((x) => x.id === cid);
        return contactHandle(consumer, prov.key, cid).then((h) => ({ id: h, name: c.name, avatar: c.avatar }));
      })));
    });
  }
  function runData(manifest, prov, consumer, role, op, d) {
    if (role === 'contacts' && op === 'send') {
      const c = contactOfHandle(consumer, d.handle);
      if (!c || c.p !== prov.key) return Promise.reject(new Error('That contact is not one this app was given (pick it first).'));
      let msg = null; try { msg = JSON.parse(JSON.stringify(d.msg)); } catch (e) { msg = null; }
      if (!msg || typeof msg !== 'object' || JSON.stringify(msg).length > 16384) return Promise.reject(new Error('A message is a small JSON object (16 KB at most).'));
      return serveData(prov, 'contacts', { op: 'send', id: c.id, to: consumer, msg });
    }
    if (role === 'calendar') {
      if (op === 'add') { const ev = cleanNewEvent(d.event); if (!ev) return Promise.reject(new Error('An event needs a title and a start.')); return serveData(prov, 'calendar', { op: 'add', event: ev }).then((r) => ({ uid: str(r && r.uid, 200) })); }
      const r = clampRange(d);
      return serveData(prov, 'calendar', { op: 'events', from: r.from, to: r.to }).then((list) => {
        const occ = (Array.isArray(list) ? list : []).slice(0, 5000);
        return op === 'freeBusy' ? freeBusyOf(occ) : occ.map(cleanOccurrence);
      });
    }
    return Promise.reject(dataRefusal(role, op, 'unknown'));
  }

  // ---- messages to apps from contacts (the inbox) ---------------------------------------------------------------
  // The page's contacts transport calls GifOS.providers.deliver(fromContactId, { to, msg }) when a message arrives in
  // our private room: to is the receiving app's key (the same app on the other device has the same key: its signer +
  // appId, or its code). The app reads it as { id, from: { id: <its handle>, name }, msg } and acknowledges it.
  const INBOX_KEY = 'gifos_contact_inbox';
  const INBOX_MAX_BYTES = 1048576;   // the whole inbox, every app's queue (64 messages at the 16 KB a message may be)
  const readInbox = () => { try { const o = JSON.parse(root.localStorage.getItem(INBOX_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  const writeInbox = (o) => { try { root.localStorage.setItem(INBOX_KEY, JSON.stringify(o)); } catch (e) {} };
  function deliver(fromCid, payload) {
    const to = payload && typeof payload.to === 'string' ? payload.to : '';
    if (!/^[0-9a-f]{24}$/.test(to) || !payload.msg || typeof payload.msg !== 'object') return false;
    let size = 0; try { size = JSON.stringify(payload.msg).length; } catch (e) { return false; }
    if (size > 16384) return false;
    const all = readInbox(); const q = (all[to] = Array.isArray(all[to]) ? all[to] : []);
    const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    q.push({ id, from: String(fromCid), msg: payload.msg, at: Date.now() });
    while (q.length > 200) q.shift();
    // The whole inbox stays small beside everything else this site keeps in the same storage (settings, answers,
    // switched-off abilities): over INBOX_MAX_BYTES the oldest messages go first, whoever they were for.
    let total = 0; try { total = JSON.stringify(all).length; } catch (e) { total = 0; }
    if (total > INBOX_MAX_BYTES) {
      const flat = [];
      for (const k of Object.keys(all)) for (const m of (Array.isArray(all[k]) ? all[k] : [])) flat.push({ k, m, n: (JSON.stringify(m) || '').length + 1 });
      flat.sort((x, y) => (x.m.at || 0) - (y.m.at || 0));
      for (const f of flat) { if (total <= INBOX_MAX_BYTES) break; all[f.k] = all[f.k].filter((m) => m !== f.m); total -= f.n; if (!all[f.k].length) delete all[f.k]; }
    }
    writeInbox(all);
    identFrames.forEach((ifr) => {
      const m = identManifests.get(ifr);
      if (m && appKeys.get(m) === to) { try { const w = ifr.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'contacts-message' }, '*'); } catch (e) {} }
    });
    return true;
  }
  function inboxFor(consumer) {
    const q = readInbox()[consumer] || [];
    const names = new Map(systemContacts().map((c) => [c.id, c.name]));
    return Promise.all(q.map((m) => contactHandle(consumer, 'system:contacts', m.from).then((h) => ({ id: m.id, from: { id: h, name: names.get(m.from) || '' }, msg: m.msg, at: m.at }))));
  }
  function ackInbox(consumer, msgId) {
    const all = readInbox(); const q = all[consumer] || [];
    all[consumer] = q.filter((m) => m.id !== msgId); if (!all[consumer].length) delete all[consumer];
    writeInbox(all); return Promise.resolve(true);
  }

  // ---- a provider's own list, in its own window -----------------------------------------------------------------
  function ownGrants(manifest, fileId, d) {
    return ownProviderKey(manifest, fileId).then((pk) => {
      if (!pk) throw new Error('Only an app that provides data keeps a list of who may have it.');
      if (d.op === 'revoke') { GifOS.grants.revoke(pk, String(d.consumer || ''), d.kind ? String(d.kind) : undefined); }
      return GifOS.grants.entries(pk).map((e) => ({ consumer: e.consumer, name: e.name, kind: e.kind, level: e.level, at: e.at }));
    });
  }

  // ---- the OS's own screens (Home, Meet, Settings): same providers, no app to check ------------------------------
  function osData(role, op, args) {
    args = args || {};
    if (role === 'identity') { const idn = identity(); return Promise.resolve({ name: idn.name || '', avatar: idn.avatar || null }); }
    return resolveDataProvider(role).then((prov) => {
      if (!prov || !prov.recognised || prov.networky) return null;
      if (role === 'contacts' && op === 'list') return prov.kind === 'system' ? systemContacts() : serveData(prov, 'contacts', { op: 'list' });
      if (role === 'calendar' && (op === 'events' || op === 'freeBusy')) {
        const r = clampRange(args);
        return serveData(prov, 'calendar', { op: 'events', from: r.from, to: r.to }).then((l) => (op === 'freeBusy' ? freeBusyOf(l) : (l || []).map(cleanOccurrence)));
      }
      return null;
    });
  }
  // Settings → Providers: who may answer each data role here (recognised store providers in the Providers folder).
  function scanDataProviders() {
    return store.allItems().then((items) => {
      const out = []; let p = Promise.resolve();
      for (const it of items || []) {
        if ((it.parent || null) !== 'sys_providers' || it.kind !== 'file' || !it.fileId) continue;
        p = p.then(() => providerArchive(it.fileId)).then((arc) => {
          const m = arc && arc.manifest; if (!m) return;
          const roles = providesData(m); if (!roles.length || providerNetworky(m)) return;
          out.push({ fileId: it.fileId, appId: String(m.appId || ''), name: String(m.name || it.name || 'Provider app').replace(/\.gif$/i, ''), roles });
        }).catch(() => {});
      }
      return p.then(() => out);
    });
  }
  function assignDataProvider(role, p) {
    const cfg = dataConfig();
    if (!p) delete cfg[role]; else cfg[role] = { app: p.fileId, appId: p.appId || '', appName: p.name || 'Provider app' };
    try { root.localStorage.setItem(DATA_KEY, JSON.stringify(cfg)); } catch (e) {}
    return cfg[role] || null;
  }
  GifOS.providers = {
    scan: scanProviders,
    assign: assignProvider,
    install: installProvider,
    // data roles (identity, contacts, calendar): the OS's own reads, Settings' assignment, and the inbox transport's door
    data: osData,
    dataScan: scanDataProviders,
    dataAssign: assignDataProvider,
    dataAssigned: (role) => { const c = dataConfig()[role]; return (c && c.app) ? c : null; },
    dataResolve: (role) => resolveDataProvider(role).then((p) => (p ? { key: p.key, name: p.name, kind: p.kind, recognised: !!p.recognised, networky: !!p.networky } : null)),
    deliver,
    // the page that carries the My Room channel hands in its sender: { send(contactId, { to, msg }) -> { state } }
    transport: (t) => { contactsTransport = t && typeof t.send === 'function' ? t : null; },
    // A widget asking for its app (js/home-widgets.js): the same key, list and sheets as the app's own window.
    ask: (manifest, files, bytes, d) => readyMount(manifest, files, bytes, { own: true }).then(() => brokerData(manifest, d || {})),
    assigned: (role) => { const c = aiConfig()[role]; return (c && c.app) ? c : null; },
    call: (role, req) => {
      const c = aiConfig()[role];
      if (!c || !c.app) return Promise.reject(new Error('NOT_CONFIGURED:ai:' + role));
      return providerCall(c, role, Object.assign({ op: role, role }, req || {}), null);
    },
    // Unload the provider assigned to a role, now: its frame and the work in
    // it go, its waiting calls are refused (PROVIDER_STOPPED), and the next
    // call mounts it afresh. The way a page hands the processor back.
    stop: (role) => {
      const c = aiConfig()[role];
      if (!c || !c.app) return false;
      providerEpochs.set(c.app, (providerEpochs.get(c.app) || 0) + 1);
      const svc = providerServices.get(c.app);
      if (svc) svc.then((s) => s.stop(), () => {});
      return true;
    },
  };
  // gifos.assets(path) — hand an app the bytes for a hash-pinned path
  // (gifos-assets.js). Serves a hand-sealed .assets/ file from the packed
  // filesystem first, else the computer's asset store IF that row is still
  // the pin (same sha256, or for pre-hash rows the same byte length). A
  // store Update keeps the fileId, so a rebuilt file at the same path must
  // re-fetch, not keep serving the first download. If the pin is in the
  // manifest and not cached as this pin, the OS FETCHES that one row now
  // (busy pill) — required pins the store/boot missed, and optional pins
  // the app just asked for. Unknown paths are a miss, not a free-form
  // download.
  // Gigabyte-friendly: the ArrayBuffer crosses as a TRANSFER.
  const assetInflight = new Map();
  // a file packed in the GIF at .assets/<p>, by GifOS.assets.sealed's rule (a pinned path never from the GIF's own copy)
  const sealedAsset = (files, manifest, p) => {
    const A = GifOS.assets;
    if (A && A.sealed) return A.sealed(files, manifest, p);
    const pinned = !!(manifest && Array.isArray(manifest.assets) && manifest.assets.some((a) => a && String(a.path || '').replace(/^\.?\/+/, '') === p));
    return pinned ? null : files['.assets/' + p];
  };
  function replyAsset(files, fileId, manifest, d, post) {
    const p = String(d.path || '').replace(/^\.?\/+/, '');
    const u8 = sealedAsset(files, manifest, p);
    if (u8 && u8.buffer) { post({ ok: true, result: { bytes: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) } }); return; }
    const miss = (why) => post({ ok: false, error: 'Asset not available: ' + (d.path || '?') + ' — ' +
      (why || 'its download hasn’t completed on this computer') +
      '. Reopen the app while online (or reinstall it from the App Store).' });
    const sendBlob = (blob) => blob.arrayBuffer().then((buf) => post({ ok: true, result: { bytes: buf } }, [buf]));
    const fetchOnce = () => {
      const A = GifOS.assets;
      if (!A || !manifest || !fileId) return Promise.resolve(null);
      const k = fileId + '\0' + p;
      if (assetInflight.has(k)) return assetInflight.get(k);
      const cache = A.assetCache(store, fileId);
      busyStart(manifest.name || T('runtime.thisApp'));
      busyNote(T('runtime.busy.downloadingFile', { file: p.split('/').pop() }), 0);
      const pending = A.ensurePath(files, manifest, p, (s, frac) => busyNote(s, frac), cache)
        .then((r) => {
          busyEnd();
          if (r && r.unknown) return { unknown: true };
          return store.getAsset(fileId, p).then((blob) => ({ blob: blob || null }));
        })
        .catch((e) => {
          const msg = T('runtime.busy.downloadFailed', { msg: e && e.message || e });
          busyNote(msg, null);
          setTimeout(busyEnd, 4000);
          return { error: msg };
        })
        .finally(() => { assetInflight.delete(k); });
      assetInflight.set(k, pending);
      return pending;
    };
    const after = (got) => {
      if (got && got.blob) return sendBlob(got.blob);
      if (got && got.unknown) return miss('this app did not pin that file.');
      if (got && got.error) return miss(got.error);
      return miss();
    };
    if (!fileId) { miss(); return; }
    const A = GifOS.assets;
    const pin = (A && manifest) ? A.list(manifest).find((a) => a.path === p) : null;
    const rowP = store.getAssetRow
      ? store.getAssetRow(fileId, p)
      : store.getAsset(fileId, p).then((blob) => (blob ? { blob: blob, bytes: blob.size } : null));
    rowP.then((row) => {
      if (row && row.blob && (!A || !A.rowMatches || A.rowMatches(row, pin))) return sendBlob(row.blob);
      if (pin && pin.optional && !abilityOn(manifest, 'assets')) {
        return miss(abilityNo(manifest, 'assets').message);
      }
      return fetchOnce().then(after);
    }).catch(() => fetchOnce().then(after));
  }

  // Is a pin present without fetching it: sealed in the GIF, or cached under
  // this app's fileId with the hash the manifest pins NOW (a re-pinned path
  // whose old bytes are still cached answers false, as replyAsset would
  // re-download it). Unknown paths are false, never an error — the app is
  // drawing a list, not asking for bytes.
  function replyAssetHas(files, fileId, manifest, d, post) {
    const p = String(d.path || '').replace(/^\.?\/+/, '');
    if (sealedAsset(files, manifest, p)) { post({ ok: true, result: { present: true, sealed: true } }); return; }
    const A = GifOS.assets;
    const pin = (A && manifest) ? A.list(manifest).find((a) => a.path === p) : null;
    if (!pin || !fileId) { post({ ok: true, result: { present: false, pinned: !!pin } }); return; }
    const rowP = store.getAssetRow
      ? store.getAssetRow(fileId, p)
      : store.getAsset(fileId, p).then((blob) => (blob ? { blob: blob, bytes: blob.size } : null));
    rowP.then((row) => {
      const present = !!(row && row.blob && (!A.rowMatches || A.rowMatches(row, pin)));
      post({ ok: true, result: { present, pinned: true, bytes: present ? (row.bytes || row.blob.size || 0) : 0 } });
    }).catch(() => post({ ok: true, result: { present: false, pinned: true } }));
  }

  // The sanitized request a provider sees — the broker's own vocabulary, never
  // the raw bridge message (no ids, no model names, no stray fields).
  function providerReq(role, op, d) {
    if (op === 'chat') return { op, role, messages: d.messages || [{ role: 'user', content: String(d.prompt || '') }], temperature: d.temperature, maxTokens: d.maxTokens };
    if (op === 'tts') return { op, role, text: String(d.text || ''), voice: d.voice, format: d.format, speed: d.speed, pitch: d.pitch };
    if (op === 'stt') return { op, role, bytes: d.bytes || d.audio || null, mime: d.mime, language: d.language, prompt: d.prompt ? String(d.prompt).slice(0, 400) : undefined };   // prompt: names and words to spell right (Whisper's initial prompt)
    if (op === 'image') return { op, role, prompt: String(d.prompt || ''), size: d.size };
    return { op, role, prompt: d.prompt, image: d.image, size: d.size, seconds: d.seconds };
  }

  // ---- brokered third-party APIs (Deepgram, Schwab, …) ----------------------
  // Generalises the AI broker to ANY keyed API. The user names an API in
  // Settings → Third-party APIs with its base URL + auth scheme + key (stored
  // in localStorage, per-origin, kept OUT of a shareable backup GIF). An app
  // declares the names it uses under capabilities.api, then calls
  // gifos.api(name, req). The runtime attaches the credential and REFUSES to
  // send it anywhere but that API's own origin, so a key can never be leaked to
  // an app or redirected to another host.
  const API_KEY = 'gifos_api_config';
  const API_PROXY_DEFAULT = siteEnv().corsProxy;
  function apiConfig() { try { return JSON.parse(root.localStorage.getItem(API_KEY) || '{}') || {}; } catch (e) { return {}; } }

  /*
   * Look an API up by name, CASE-INSENSITIVELY, and that is not a nicety.
   *
   * Settings stores the row under exactly what the user typed into the name
   * box; an app asks for exactly what it declared in its manifest. Type
   * "Maptiler" — which is how MapTiler spell it, and what the permission sheet
   * shows you — and an app declaring `maptiler` gets NOT_CONFIGURED with the
   * key sitting right there, saved and tested and working. The player is told
   * to set up something they have already set up, and there is nothing on
   * either screen to suggest why.
   *
   * The name is a human-typed label for a service, not an identifier anyone
   * agreed on, so it must not carry meaning in its capitalisation. Read
   * loosely; keep storing whatever they typed, so Settings still shows their
   * spelling back to them.
   */
  function apiEntry(name) {
    const cfg = apiConfig();
    if (cfg[name]) return cfg[name];
    const want = String(name || '').toLowerCase();
    for (const k in cfg) if (k.toLowerCase() === want) return cfg[k];
    return null;
  }
  /*
   * POOLING — a declared MODE, not a hidden optimisation.
   *
   * An app may list a SUBSET of its network hosts under capabilities.pool. What
   * that buys: when the app is in a room with other people, a GET to one of
   * those hosts is answered from the room if anyone there already has it, and
   * fetched once and shared if nobody does. Ten people driving the same street
   * cost a donated map server one Overpass query instead of ten.
   *
   * Three rules, enforced here rather than documented:
   *
   *  1. POOL ⊆ NETWORK. You cannot pool a host you were not allowed to reach.
   *     Otherwise `pool` is a second, quieter network allowlist.
   *  2. NEVER A KEYED HOST. Anything under capabilities.api is refused outright.
   *     Those responses were bought with someone's key and quota, and re-serving
   *     them to a room is a licensing decision the app does not get to make on
   *     the player's behalf. This is the guard, not the guidance.
   *  3. GET ONLY, AND ONLY WHAT IS CACHEABLE. A pooled answer is content
   *     addressed by its URL; a POST is not a question with a stable answer.
   */
  function poolHosts(manifest) {
    const caps = (manifest && manifest.capabilities) || {};
    const want = Array.isArray(caps.pool) ? caps.pool.filter(Boolean) : [];
    if (!want.length) return [];
    const net = Array.isArray(caps.network) ? caps.network : [];
    const keyed = Array.isArray(caps.api) ? caps.api : [];
    // A keyed API's host is not named in the manifest — the user configures it
    // in Settings — so the check is "does this app use keyed APIs at all, and
    // is this host one of their configured bases".
    // HOSTNAME, never host:port — `network` is matched on u.hostname in
    // bridgeFetch, and a `pool` list that quietly meant something else would
    // be a second vocabulary for the same idea (and would silently never match
    // on any non-default port, which is exactly where the test fixtures live).
    const keyedHosts = keyed.map((n) => {
      const c = apiEntry(n);
      try { return c && c.url ? new URL(c.url).hostname : null; } catch (e) { return null; }
    }).filter(Boolean);
    const netN = net.map(normHost).filter(Boolean);
    // '*' is deliberately unpoolable. An app may ask to reach anywhere — and
    // the sheet shouts about it — but "share everything you download from
    // anywhere with the room" is not a thing a manifest gets to say.
    return want.filter((h) => {
      const n = normHost(h);
      return n && n !== '*' && netN.indexOf(n) !== -1 && keyedHosts.indexOf(n) === -1;
    });
  }

  function poolable(manifest, d) {
    if (!d || (d.method && String(d.method).toUpperCase() !== 'GET')) return false;
    if (!abilityOn(manifest, 'pool')) return false;
    const hosts = poolHosts(manifest).map(normHost);
    if (!hosts.length) return false;
    let host;
    try { host = normHost(new URL(d.url).hostname); } catch (e) { return false; }
    return hosts.indexOf(host) !== -1;
  }

  /*
   * The pool, and the two parts of it that are subtle.
   *
   * THE COLD START. "Share what you downloaded" is the easy half and it does
   * nothing on its own. At the moment a race begins nobody has anything, so
   * all ten players miss at once, all ten ask the map server, and the sharing
   * engages after every request it existed to prevent has already been made.
   * What makes the difference is CLAIMING BEFORE FETCHING: announce the intent,
   * WAIT OUT A SHORT SETTLE WINDOW, and then the peer whose id sorts lowest
   * goes while the rest wait for its answer. The window is the whole trick — a
   * claim that decides instantly decides against an empty room and every peer
   * still elects itself. SETTLE_MS is one mesh hop's worth of grace, paid only
   * on a miss, and it is invisible next to an Overpass query.
   *
   * THE ANSWER STAMPEDE, which is the same bug wearing the other hat. Once
   * everybody holds a URL, one latecomer's `want` is answered by ALL of them
   * at once — N copies of the same payload across the mesh to serve one miss.
   * So an answer is DAMPED: each holder waits a deterministic slot derived
   * from its own id and the URL, and cancels the moment it sees somebody
   * else's answer go by. One reply, no coordinator, and a holder that leaves
   * mid-slot just means the next slot fires.
   *
   * Both election rules have to be able to LOSE. A claimer who leaves, or
   * whose request hangs, must not stop everyone else loading the world — so a
   * claim expires, and a wait always ends, in the worst case by doing exactly
   * what the unpooled app would have done.
   */
  const POOL_TTL = 30 * 60 * 1000;      // an answer is good for half an hour
  const POOL_MAX = 32;                  // entries retained per app session (32 × 3 MB is the ceiling a long room pays)
  const POOL_BYTES = 3 * 1024 * 1024;   // never RETAIN a response bigger than this
  // …and never PUSH one bigger than this onto the room's data channels. The
  // mesh's own history is the argument (see run.html sgaApp): a multi-megabyte
  // frame on the stage lane starved the signaling that keeps the room alive.
  // A response over the fan cap is still cached locally and still served on
  // request — it just never travels unasked.
  const POOL_FAN_BYTES = 384 * 1024;
  const CLAIM_MS = 9000;                // a claim nobody honours expires
  const SETTLE_MS = 300;                // …the window competing claims land in
  const WAIT_MS = 7000;                 // …and a waiter never waits longer
  const SERVE_SLOT = 90;                // damping slot per holder, ms
  const SERVE_SLOTS = 8;

  const poolHave = new Map();           // url -> { bytes, headers, status, at }
  const poolClaim = new Map();          // url -> { by, at }
  const poolWaiters = new Map();        // url -> [ {resolve, timer} ]
  const poolServing = new Map();        // url -> timer for our damped answer
  let poolSend = null;                  // set when a room bus exists
  let poolSelf = '';                    // this node's id, for the claim ordering
  let poolLater = null;                 // a guest's room bus, held until this person's yes lets the app pool
  // The pool's account of itself. `self` and `rx` are here because the two ways
  // this quietly degrades into "everybody fetches anyway" are indistinguishable
  // from the outside: nobody's frames are crossing (rx stays 0), or every node
  // is calling itself the same thing so no claim can ever lose (self collides).
  const poolStats = { self: '', rx: 0, lag: 0, hits: 0, served: 0, fetched: 0, waited: 0, yielded: 0, damped: 0 };
  const poolAsked = new Map();          // url -> when WE claimed it (lag measurement)

  function poolTrim() {
    if (poolHave.size <= POOL_MAX) return;
    const old = [...poolHave.entries()].sort((a, b) => a[1].at - b[1].at);
    for (let i = 0; i < old.length - POOL_MAX; i++) poolHave.delete(old[i][0]);
  }

  function poolLocal(url) {
    const e = poolHave.get(url);
    if (!e) return null;
    if (Date.now() - e.at > POOL_TTL) { poolHave.delete(url); return null; }
    return e;
  }

  const poolHit = (e) => ({ status: e.status, headers: e.headers, bytes: e.bytes });
  const poolSize = (b) => (b ? (b.byteLength || b.length || 0) : 0);

  // Release everyone waiting on this URL. entry===null means "nobody is coming"
  // — the waiter falls back to a real fetch rather than failing the app.
  function poolSettle(url, entry) {
    const list = poolWaiters.get(url);
    if (!list) return;
    poolWaiters.delete(url);
    list.forEach((w) => { clearTimeout(w.timer); w.resolve(entry || null); });
  }

  // A promise for "the room answers this URL", or null after ms. Never rejects:
  // every caller has a fallback and a rejection here would surface as an app
  // network error for a request that has not actually failed.
  function poolAwait(url, ms) {
    const held = poolLocal(url);
    if (held) return Promise.resolve(held);
    return new Promise((resolve) => {
      const list = poolWaiters.get(url) || [];
      const w = { resolve: resolve };
      w.timer = setTimeout(() => {
        const rest = (poolWaiters.get(url) || []).filter((x) => x !== w);
        if (rest.length) poolWaiters.set(url, rest); else poolWaiters.delete(url);
        resolve(null);
      }, ms);
      list.push(w);
      poolWaiters.set(url, list);
    });
  }

  // Somebody in the room offered us one. Retain it and release anyone waiting —
  // this is the same retain-and-fan the app bytes use, keyed by URL instead of
  // by session. Also cancels our own pending answer: theirs got there first,
  // which is exactly what the damping window is for.
  function poolAccept(url, entry) {
    if (!url || !entry || !poolSize(entry.bytes)) return;
    poolHave.set(url, { bytes: entry.bytes, headers: entry.headers || {}, status: entry.status || 200, at: Date.now() });
    poolTrim();
    poolClaim.delete(url);
    const t = poolServing.get(url);
    if (t) { clearTimeout(t); poolServing.delete(url); poolStats.damped++; }
    poolSettle(url, poolHave.get(url));
  }

  // Our slot in the answer order. A stable hash of (self, url) — so two holders
  // pick different slots, and the SAME holder picks the same slot for a URL
  // every time (no thrash, and a test can predict it).
  function poolSlot(url) {
    const s = String(poolSelf) + '\u0000' + url;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return (h % SERVE_SLOTS) * SERVE_SLOT;
  }

  function poolOffer(url) {
    poolServing.delete(url);
    const e = poolLocal(url);
    if (!e || !poolSend) return;
    if (poolSize(e.bytes) > POOL_FAN_BYTES) return;
    poolStats.served++;
    poolSend({ k: 'data', url: url, bytes: e.bytes, headers: e.headers, status: e.status });
  }

  // Lowest id wins, and a claim only ever moves DOWN within its window — a peer
  // that claims late cannot displace an earlier lower bidder.
  //
  // OUR OWN claim goes through here too, and that is the whole point. It used
  // to be written straight into the map, which CLOBBERED a lower claim that had
  // already arrived — so the peer that asked second always re-elected itself,
  // both peers fetched, and the pool degraded into pure overhead while every
  // frame still crossed and every log looked healthy. Measured lag was 15ms
  // against a 300ms window: the window was never the problem.
  function poolBid(url, by) {
    const cur = poolClaim.get(url);
    if (!cur || Date.now() - cur.at > CLAIM_MS || String(by) < String(cur.by)) poolClaim.set(url, { by: by, at: Date.now() });
  }

  function poolOnFrame(m) {
    if (!m || typeof m.url !== 'string') return;
    poolStats.rx++;
    if (m.k === 'claim') {
      // How long a competing claim took to reach us. This is the ONE number
      // that says whether SETTLE_MS is big enough for the room we are actually
      // in — a settle window shorter than the lag means every peer elects
      // itself and the pool silently becomes a no-op that still costs frames.
      if (String(m.by) !== String(poolSelf)) {
        const t = poolAsked.get(m.url);
        if (t) poolStats.lag = Math.max(poolStats.lag, Date.now() - t);
      }
      poolBid(m.url, m.by);
    } else if (m.k === 'data') poolAccept(m.url, m);
    else if (m.k === 'want') {
      if (poolServing.has(m.url) || !poolLocal(m.url) || !poolSend) return;
      poolServing.set(m.url, setTimeout(() => poolOffer(m.url), poolSlot(m.url)));
    }
  }

  // Did we win the right to fetch? Nobody claimed, or nobody claimed lower.
  function poolWon(url) {
    const c = poolClaim.get(url);
    if (!c || Date.now() - c.at > CLAIM_MS) return true;
    return String(c.by) >= String(poolSelf);
  }

  function poolFetch(policy, d, url) {
    poolStats.fetched++;
    return bridgeFetch(policy, d)
      .then((r) => {
        const kept = poolKeep(url, r);
        const e = poolLocal(url);
        if (e && poolSend && poolSize(e.bytes) <= POOL_FAN_BYTES) {
          poolStats.served++;
          poolSend({ k: 'data', url: url, bytes: e.bytes, headers: e.headers, status: e.status });
        }
        poolSettle(url, e);
        return kept;
      })
      .catch((err) => { poolClaim.delete(url); poolSettle(url, null); throw err; });
  }

  function pooledFetch(policy, d) {
    // A guest mounts before the Abilities sheet is answered; the yes that let
    // this fetch through is the yes that lets it pool with the room.
    if (!poolSend && poolLater && poolLater.ready()) { const l = poolLater; poolLater = null; poolAttach(l.bus, l.self); }
    const url = d.url;
    const local = poolLocal(url);
    if (local) { poolStats.hits++; return Promise.resolve(poolHit(local)); }

    // Alone in the room: there is nobody to pool with, so this is an ordinary
    // fetch and must not pay a millisecond for the machinery.
    if (!poolSend) return bridgeFetch(policy, d).then((r) => poolKeep(url, r));

    poolSend({ k: 'want', url: url });                       // somebody may hold it
    poolBid(url, poolSelf);
    poolAsked.set(url, Date.now());
    poolSend({ k: 'claim', url: url, by: poolSelf });

    return poolAwait(url, SETTLE_MS).then((e) => {
      if (e) { poolStats.hits++; return poolHit(e); }
      if (poolWon(url)) return poolFetch(policy, d, url);
      // Somebody lower claimed it. Wait for their answer — but never for ever:
      // a claimer who left must cost us a few seconds, not the world.
      poolStats.yielded++;
      return poolAwait(url, WAIT_MS).then((e2) => {
        if (e2) { poolStats.hits++; return poolHit(e2); }
        poolStats.waited++;
        poolClaim.delete(url);
        return poolFetch(policy, d, url);  // exactly what the unpooled app would have done
      });
    });
  }

  function poolKeep(url, r) {
    const n = poolSize(r && r.bytes);
    if (r && r.status >= 200 && r.status < 300 && n > 0 && n <= POOL_BYTES) {
      poolHave.set(url, { bytes: r.bytes, headers: r.headers || {}, status: r.status, at: Date.now() });
      poolTrim();
    }
    poolClaim.delete(url);
    return r;
  }

  // The room bus arrives AFTER the app mounts (becomeHost / bootClientBus), so
  // the pool is wired on attach and unwired on teardown. Everything a departing
  // bus owns goes with it — a stale claim or a scheduled answer outliving the
  // room is a frame sent into the dark.
  function poolAttach(bus, self, ready) {
    if (ready && !ready()) { poolLater = { bus: bus, self: self, ready: ready }; return; }
    poolLater = null;
    poolSend = (d) => { try { bus.send('pool', d); } catch (e) {} };
    // A node with no id cannot lose a claim to a node with the same no-id, so
    // a missing self is not "use a default" — it is a bug that must be loud
    // rather than a room where everybody quietly fetches everything.
    if (!self) { poolSend = null; try { console.error('[pool] no node id — pooling stays off'); } catch (e) {} return; }
    poolSelf = String(self);
    poolStats.self = poolSelf;
  }
  function poolDetach() {
    poolSend = null; poolSelf = ''; poolStats.self = ''; poolLater = null;
    poolClaim.clear();
    for (const t of poolServing.values()) clearTimeout(t);
    poolServing.clear();
    for (const url of [...poolWaiters.keys()]) poolSettle(url, null);
  }

  function apiAllowed(manifest, name) {
    const list = (manifest && manifest.capabilities && manifest.capabilities.api) || [];
    return Array.isArray(list) && list.indexOf(name) !== -1;
  }
  // Known third-party providers — lets the SYSTEM render specific setup guidance
  // (base URL, auth scheme) when an app asks for one that isn't configured, so
  // apps don't hardcode "go to Settings and type https://api.deepgram.com".
  //
  // `auth`/`authName` here are also the DEFAULT WIRING for a saved entry that
  // never chose one. The generic default is a Bearer header, and MapTiler
  // ignores headers entirely — it wants ?key= on the URL — so a user who saved
  // their key with the defaults had a key that tested fine (the base URL
  // answers without auth) and then silently failed on every actual tile. The
  // system knows the provider; the user should not need to know its trivia.
  // (desktop.js's Settings Test mirrors these defaults — keep them in step.)
  const KNOWN_APIS = {
    // ws: paths the broker serves over Deepgram's WebSocket protocol instead
    // of REST (deepgramListenWS below) — no CORS proxy, key straight to the
    // API's own host. desktop.js KNOWN_API_SHAPES mirrors this; keep in step.
    deepgram: { label: 'Deepgram', url: 'https://api.deepgram.com', auth: 'token', ws: ['/v1/listen'] },
    // SimpleFIN: the post-Mint bank aggregator, and the only one in its class
    // that fits a static site (Plaid/Teller/MX all need a server-side secret).
    // The base URL is the user's OWN claimed access URL — a different host per
    // user, and self-hosted servers exist — so unlike the others there is no
    // fixed url here, only the auth shape. `only` because Basic is the sole
    // scheme SimpleFIN speaks: a wrong dropdown must not be able to break a
    // correct credential.
    simplefin: { label: 'SimpleFIN', auth: 'basic', only: true },
    maptiler: { label: 'MapTiler', url: 'https://api.maptiler.com', auth: 'query', authName: 'key',
                only: true,   // MapTiler accepts exactly this shape — no entry setting can improve on it
                probePath: '/tiles/satellite-v2/tiles.json' },
  };
  // The auth a request should ACTUALLY use. For a provider that accepts
  // EXACTLY ONE shape (MapTiler reads ?key= and nothing else), the known shape
  // wins over whatever the entry says — "the app should not care about the
  // formulation" cuts both ways: the user should not need to get a dropdown
  // right for their key to count, and a wrong dropdown must not be able to
  // break a correct key. For providers with several real schemes, the entry's
  // own explicit choice still stands; only the generic default gives way.
  function resolveAuth(name, c) {
    const known = KNOWN_APIS[String(name || '').toLowerCase()];
    let at = c.authType || 'bearer', an = c.authName || '';
    if (known && known.auth && (known.only || !c.authType || c.authType === 'bearer')) {
      at = known.auth; an = known.authName || c.authName || '';
    }
    return { at: at, an: an };
  }
  // The AI "types" a manifest can name under capabilities.ai (an array), each a
  // row the user sets up in Settings → AI models. Labels match that screen.
  const AI_ROLE_LABELS = {};
  ['smartest', 'cheapest', 'tts', 'stt', 'image', 'image_to_video', 'video'].forEach((role) => {
    Object.defineProperty(AI_ROLE_LABELS, role, { enumerable: true, get: () => T('runtime.role.' + role) });
  });
  // Which AI roles a manifest declares. true / missing array = generic (any).
  function aiRoles(manifest) {
    const a = manifest && manifest.capabilities && manifest.capabilities.ai;
    return Array.isArray(a) ? a.filter((r) => AI_ROLE_LABELS[r]) : null; // null = generic
  }
  function aiAllowed(manifest, role) {
    const roles = aiRoles(manifest);
    return roles === null ? true : roles.indexOf(role) !== -1; // generic allows any; array gates
  }
  function escHtml(s) { return GifOS.std.escapeHtml(s); }

  // The GifOS-owned "you need to set this up" prompt. Apps trigger it (by making
  // the call, or via gifos.apiSetup / gifos.aiSetup) but never author its generic
  // text — GifOS does, consistently. Apps may pass a `hint` with app-specific
  // extras (e.g. "new accounts include free credit"), appended below.
  // ---- the warm-up indicator (system-owned) ---------------------------------
  // An on-device provider has to load its weights before it can say anything —
  // hundreds of megabytes through a single-threaded wasm engine, which is
  // minutes on a phone. Until now the OS said NOTHING while that happened: the
  // asking app sat on a promise, the user sat on a blank answer, and there was
  // no way to tell a model warming up from a computer that had given up.
  //
  // It belongs to the OS, not the app. Every app that asks for AI would
  // otherwise have to grow its own "please wait" out of nothing, and each one
  // would guess differently — while the only party that knows a Provider is
  // mounting, that its weights are still downloading, or that it has been
  // 90 seconds, is the broker doing the work.
  //
  // Non-blocking on purpose: a pill at the bottom of the screen, over whatever
  // app is running, never a modal. You are waiting for an answer, not being
  // interrupted.
  const busy = { n: 0, el: null, noteEl: null, subEl: null, barEl: null, t0: 0, tick: null, show: null, name: '', note: '', expect: 0, frac: null };

  // A number of megabytes with fixed decimals, in the system locale's digits.
  const mbText = (v, digits) => (GifOS.i18n
    ? GifOS.i18n.fmt.number(Number(v.toFixed(digits)), { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits })
    : v.toFixed(digits));
  const fmtDur = (ms) => {
    if (GifOS.i18n) return GifOS.i18n.fmt.duration(ms);
    const s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + 's' : Math.floor(s / 60) + 'm' + (s % 60 ? ' ' + (s % 60) + 's' : '');
  };

  function busyPaint() {
    if (!busy.el) return;
    const ms = Date.now() - busy.t0;
    // A cold call is warming up; a warm one is thinking. Saying "warming up"
    // for a model already in memory would train people to expect the long wait
    // every time.
    busy.noteEl.textContent = busy.note || T(busy.cold ? 'runtime.busy.warming' : 'runtime.busy.thinking', { name: busy.name });
    // Elapsed ALWAYS; the expectation only when we have actually measured it
    // before on this computer. "Usually about a minute" invented on the first
    // run is a guess, and a guess that turns out short is worse than silence.
    const mode = busy.expect > 0 ? (ms < busy.expect * 1.35 ? 'usually' : 'longer') : (busy.cold ? 'cold' : 'none');
    busy.subEl.textContent = T('runtime.busy.sub', { elapsed: fmtDur(ms), mode, expect: busy.expect > 0 ? fmtDur(busy.expect) : '' });
    // A known fraction drives the bar; otherwise it sweeps, for the same reason
    // the store's asset bar does — a bar parked at a number it cannot justify
    // reads as finished.
    if (busy.frac == null) { busy.barEl.parentNode.setAttribute('data-busy', '1'); busy.barEl.style.width = '100%'; }
    else { busy.barEl.parentNode.removeAttribute('data-busy'); busy.barEl.style.width = Math.round(busy.frac * 100) + '%'; }
  }

  function busyMount() {
    const doc = root.document;
    if (!doc || !doc.body || busy.el) return;
    if (!doc.getElementById('gifos-busy-css')) {
      const st = doc.createElement('style'); st.id = 'gifos-busy-css';
      st.textContent = '@keyframes gifosBusySweep{from{transform:translateX(-100%)}to{transform:translateX(100%)}}'
        + '#gifos-provider-busy .bar[data-busy] i{background:linear-gradient(90deg,transparent,#7b5cff,transparent);animation:gifosBusySweep 1.1s linear infinite}'
        + '@media (prefers-reduced-motion:reduce){#gifos-provider-busy .bar[data-busy] i{animation:none;opacity:.55}}';
      doc.head.appendChild(st);
    }
    const el = doc.createElement('div');
    el.id = 'gifos-provider-busy';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.setAttribute('style', 'position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);z-index:70;max-width:min(26rem,92vw);'
      + 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.7rem;padding:.6rem .85rem;'
      + 'box-shadow:0 .5rem 1.6rem rgba(0,0,0,.45);font:14px/1.4 system-ui,-apple-system,sans-serif;pointer-events:none');
    el.innerHTML = '<div id="gifos-busy-note" style="font-weight:600"></div>'
      + '<div id="gifos-busy-sub" style="color:#9a9ab5;font-size:.82rem;margin-top:.15rem"></div>'
      + '<div class="bar" style="height:.28rem;border-radius:999px;background:#2a2a3f;overflow:hidden;margin-top:.45rem">'
      + '<i style="display:block;height:100%;width:0;background:#7b5cff;transition:width .2s linear"></i></div>';
    doc.body.appendChild(el);
    busy.el = el;
    busy.noteEl = el.querySelector('#gifos-busy-note');
    busy.subEl = el.querySelector('#gifos-busy-sub');
    busy.barEl = el.querySelector('.bar i');
    busyPaint();
    busy.tick = setInterval(busyPaint, 1000);
  }

  // Held back briefly: a warm provider answers in a few hundred ms, and
  // flashing a "please wait" for that is noise, not information.
  const BUSY_DELAY_MS = 600;
  function busyStart(name, opts) {
    busy.n++;
    if (busy.n > 1) return;                       // one pill, whoever is asking
    busy.name = name || T('runtime.busy.provider');
    busy.note = ''; busy.frac = null;
    busy.cold = !!(opts && opts.cold);
    busy.expect = (opts && opts.expect) || 0;
    busy.t0 = Date.now();
    busy.show = setTimeout(() => { busy.show = null; busyMount(); }, BUSY_DELAY_MS);
  }
  function busyNote(note, frac) {
    if (!busy.n) return;
    if (note) busy.note = String(note);
    busy.frac = (typeof frac === 'number' && isFinite(frac)) ? frac : null;
    busyPaint();
  }
  function busyEnd() {
    busy.n = Math.max(0, busy.n - 1);
    if (busy.n) return;
    if (busy.show) { clearTimeout(busy.show); busy.show = null; }
    if (busy.tick) { clearInterval(busy.tick); busy.tick = null; }
    if (busy.el) { try { busy.el.remove(); } catch (e) {} busy.el = null; }
  }
  // Exposed so the indicator can be asserted directly rather than inferred from
  // a screenshot — same reason the store exports its build decision.
  GifOS.providerBusy = { start: busyStart, note: busyNote, end: busyEnd, get showing() { return !!busy.el; }, get text() { return busy.el ? busy.noteEl.textContent + ' | ' + busy.subEl.textContent : ''; },
    // What a waiting page can say itself (the meeting's Whisper status): null while idle.
    get state() { return busy.n ? { name: busy.name, note: busy.note, frac: busy.frac } : null; } };

  // How long this provider took last time, so "warming up" can carry a number
  // instead of asking the user to guess. Cold (weights not loaded yet) and warm
  // are recorded separately because they differ by orders of magnitude, and
  // quoting the warm figure while the model loads would be a lie that makes the
  // wait feel broken. Smoothed, so one slow run under memory pressure doesn't
  // become "usually".
  const TIMING_KEY = 'sys::provider-timing';
  let timings = null;
  function loadTimings() {
    if (timings) return Promise.resolve(timings);
    return store.getState(TIMING_KEY).then((t) => (timings = t || {}), () => (timings = {}));
  }
  function recordTiming(fileId, cold, ms) {
    if (!fileId || !(ms > 0)) return;
    return loadTimings().then((t) => {
      const rec = t[fileId] || {};
      const k = cold ? 'cold' : 'warm';
      rec[k] = rec[k] > 0 ? Math.round(rec[k] * 0.6 + ms * 0.4) : Math.round(ms);
      t[fileId] = rec;
      return store.setState(TIMING_KEY, t).catch(() => {});
    });
  }

  // Has the person interacted with this tab at all (any tap or click since it
  // opened, in the OS chrome or inside the app's frame — a frame's activation
  // notifies its ancestors)? Browsers without navigator.userActivation say yes.
  function gestured() {
    try { const ua = root.navigator && root.navigator.userActivation; return !ua || !!ua.hasBeenActive; } catch (e) { return true; }
  }
  // The rename sheet: resolves true only when the person chooses the new name.
  // gifos.me's sheet: may this app have your name and picture? Asked once per app (runtime ID_SHARE); a dismissal is a No.
  function confirmShareIdentity(manifest) {
    return new Promise(function (resolve) {
      try {
        const doc = root.document; if (!doc || !doc.body) return resolve(false);
        const appRaw = (manifest && (manifest.shortName || manifest.name || manifest.appId)) || T('runtime.thisApp');
        const idn = identity();
        const bg = doc.createElement('div'); bg.id = 'gifos-idshare-modal'; bg.className = 'perm-modal';
        bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
        const box = doc.createElement('div'); box.className = 'perm-box';
        box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:23rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
        const pic = idn.avatar && idn.avatar.url ? '<img alt="" src="' + escHtml(idn.avatar.url) + '" style="width:2.4rem;height:2.4rem;border-radius:50%;object-fit:cover;flex:0 0 auto">' : '';
        box.innerHTML = '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(T('runtime.share.title', { app: appRaw })) + '</h3>' +
          '<div style="display:flex;gap:.6rem;align-items:center;margin:0 0 .6rem">' + pic + '<b>' + escHtml(idn.name || '') + '</b></div>' +
          '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .9rem">' + escHtml(T('runtime.share.body', { app: appRaw })) + '</p>' +
          '<div style="display:flex;gap:.6rem;justify-content:flex-end"><button id="gifos-idshare-no" style="padding:.5rem 1.1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">' + escHtml(T('runtime.share.no')) + '</button>' +
          '<button id="gifos-idshare-yes" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(T('runtime.share.yes')) + '</button></div>';
        bg.appendChild(box); showSheet(doc, bg);
        const done = function (yes) { bg.remove(); resolve(yes); };
        box.querySelector('#gifos-idshare-yes').onclick = function () { done(true); };
        box.querySelector('#gifos-idshare-no').onclick = function () { done(false); };
        bg.addEventListener('click', function (e) { if (e.target === bg) done(false); });
      } catch (e) { resolve(false); }
    });
  }
  function confirmName(manifest, want) {
    return new Promise(function (resolve) {
      try {
        const doc = root.document; if (!doc || !doc.body) return resolve(false);
        const appRaw = (manifest && (manifest.shortName || manifest.name || manifest.appId)) || T('runtime.thisApp');
        const bg = doc.createElement('div'); bg.id = 'gifos-name-modal'; bg.className = 'perm-modal';
        bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
        const box = doc.createElement('div'); box.className = 'perm-box';
        box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:23rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
        box.innerHTML = '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(T('runtime.name.title', { app: appRaw })) + '</h3>' +
          '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .9rem">' + (want
            ? escHtml(T('runtime.name.set', { name: '\u0000N\u0000' })).split('\u0000N\u0000').join('<b>' + escHtml(want) + '</b>')
            : escHtml(T('runtime.name.clear'))) + '</p>' +
          '<div style="display:flex;gap:.6rem;justify-content:flex-end"><button id="gifos-name-no" style="padding:.5rem 1.1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">' + escHtml(T('runtime.name.keep')) + '</button>' +
          '<button id="gifos-name-yes" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(want ? T('runtime.name.use', { name: want }) : T('runtime.name.clearIt')) + '</button></div>';
        bg.appendChild(box); showSheet(doc, bg);
        const done = function (yes) { bg.remove(); resolve(yes); };
        box.querySelector('#gifos-name-yes').onclick = function () { done(true); };
        box.querySelector('#gifos-name-no').onclick = function () { done(false); };
        bg.addEventListener('click', function (e) { if (e.target === bg) done(false); });
      } catch (e) { resolve(false); }
    });
  }
  // THE HOST'S BOT (GifOS.hostBot in meet-host.js). Turning it on asks the person: from then on,
  // every meeting this device hosts opens this app and lets it join as a bot that records.
  function confirmHostBot(manifest, name) {
    return new Promise(function (resolve) {
      try {
        const doc = root.document; if (!doc || !doc.body) return resolve(false);
        const appRaw = (manifest && (manifest.shortName || manifest.name || manifest.appId)) || T('runtime.thisApp');
        const bg = doc.createElement('div'); bg.id = 'gifos-hostbot-modal'; bg.className = 'perm-modal';
        bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
        const box = doc.createElement('div'); box.className = 'perm-box';
        box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:25rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
        box.innerHTML = '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(T('runtime.hostbot.title', { app: appRaw })) + '</h3>' +
          '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .6rem">' + escHtml(T('runtime.hostbot.body', { app: appRaw, name: name || appRaw })) + '</p>' +
          '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .9rem">' + escHtml(T('runtime.hostbot.consent')) + '</p>' +
          '<div style="display:flex;gap:.6rem;justify-content:flex-end"><button id="gifos-hostbot-no" style="padding:.5rem 1.1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">' + escHtml(T('runtime.hostbot.no')) + '</button>' +
          '<button id="gifos-hostbot-yes" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(T('runtime.hostbot.yes')) + '</button></div>';
        bg.appendChild(box); showSheet(doc, bg);
        const done = function (yes) { bg.remove(); resolve(yes); };
        box.querySelector('#gifos-hostbot-yes').onclick = function () { done(true); };
        box.querySelector('#gifos-hostbot-no').onclick = function () { done(false); };
        bg.addEventListener('click', function (e) { if (e.target === bg) done(false); });
      } catch (e) { resolve(false); }
    });
  }
  // The host-bot record of THIS app, or null: by its unfakeable key. A record from before the key was kept belongs to the
  // app file it opens (its own address names it), and takes that file's key the first time the file asks.
  function hostBotRec(manifest) {
    const HB = root.GifOS && root.GifOS.hostBot, key = appKeys.get(manifest), rec = HB && HB.get();
    if (!rec || !key) return null;
    if (rec.key) return rec.key === key ? rec : null;
    const w = appMounts.get(manifest) || {};
    let id = ''; try { id = new URLSearchParams(String(rec.hash || '').replace(/^#/, '')).get('id') || ''; } catch (e) {}
    if (!w.own || !w.fileId || id !== w.fileId || rec.appId !== String((manifest && manifest.appId) || '')) return null;
    return HB.set(Object.assign({}, rec, { key }));
  }
  function hostBotOp(manifest, d) {
    const HB = root.GifOS && root.GifOS.hostBot;
    if (!HB) return Promise.reject(new Error('Meetings are not available on this page.'));
    const appId = String((manifest && manifest.appId) || ''), key = appKeys.get(manifest) || '';
    const mine = hostBotRec(manifest);
    // hosted: this device holds the permission agentHost (on any credential), so the app may offer Hosted. The app learns
    // only that (GifOS.rights.can), never what was bought; a page without the Rights layer reads false.
    const R = root.GifOS && root.GifOS.rights;
    const held = () => (R && R.proofFor ? R.can('agentHost').then((v) => !!v, () => false) : Promise.resolve(false));
    const view = (r) => held().then((hosted) => ({ on: !!(r && r.on), name: (r && r.name) || '', where: (r && r.where) || 'local', hosted }));
    if (d.on === undefined) return view(mine);
    if (!d.on) return view(mine ? HB.set(Object.assign({}, mine, { on: false })) : null);
    const name = String(d.name || '').slice(0, 40);
    const where = d.where === 'hosted' || d.where === 'local' ? d.where : (mine && mine.where) || 'local';
    const save = () => view(HB.set({ key: key, appId: appId, name: name, hash: String(root.location.hash || ''), on: true, where: where }));
    // Already allowed for this app: a new name, a moved tab or where it runs needs no second question.
    if (mine && mine.on) return save();
    return confirmHostBot(manifest, name).then((yes) => (yes ? save() : view(mine)));
  }
  // Hosted results go only to the app this device's host bot is set up with (the app that summoned it).
  function hostedOp(manifest, op, d) {
    const HB = root.GifOS && root.GifOS.hostBot;
    const rec = hostBotRec(manifest);
    if (!HB || !HB.results) return Promise.reject(new Error('Meetings are not available on this page.'));
    if (!rec) return Promise.reject(new Error('This app is not the host bot on this device.'));
    if (op === 'hostedDone') return HB.done({ box: String(d.box || ''), job: String(d.job || '') });
    return HB.results({ all: !!d.all, keep: true }).then((items) => items.map((x) => ({ box: x.box, job: x.job, at: x.at, name: x.name, type: x.type, kind: x.kind, bytes: x.bytes })));
  }
  // The app is listening for wakes: hand it the one this tab was opened for, then any a Meet page sends.
  function hostWakeArm(manifest, iframe) {
    const HB = root.GifOS && root.GifOS.hostBot;
    if (!HB || !iframe || iframe._hbArmed) return;
    // only the app this person set as the host's bot is told of a meeting (its link and password)
    if (!hostBotRec(manifest)) return;
    iframe._hbArmed = true;
    const send = (info) => { try { iframe.contentWindow.postMessage({ ns: 'gifos', type: 'meet-event', event: Object.assign({}, info, { type: 'hostWake' }) }, '*'); } catch (e) {} };
    let note = null;
    try { note = HB.takeNote(new URLSearchParams(String(root.location.hash || '').replace(/^#/, '')).get('hb')); } catch (e) { note = null; }
    if (note) send(note);
    HB.listen(appKeys.get(manifest), send);
  }
  // The picture sheet: same consent as a rename. The preview is a real <img>
  // of the data URL, so a GIF keeps animating while the person decides.
  function confirmAvatar(manifest, url) {
    return new Promise(function (resolve) {
      try {
        const doc = root.document; if (!doc || !doc.body) return resolve(false);
        const appRaw = (manifest && (manifest.shortName || manifest.name || manifest.appId)) || T('runtime.thisApp');
        const safe = /^data:image\/(gif|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(url || ''));
        const bg = doc.createElement('div'); bg.id = 'gifos-avatar-modal'; bg.className = 'perm-modal';
        bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
        const box = doc.createElement('div'); box.className = 'perm-box';
        box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:23rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
        box.innerHTML = '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(T('runtime.avatar.title', { app: appRaw })) + '</h3>' +
          '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .9rem">' + escHtml(url ? T('runtime.avatar.set') : T('runtime.avatar.clear')) + '</p>' +
          (safe ? '<img id="gifos-avatar-preview" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:.6rem;display:block;margin:0 0 .9rem">' : '') +
          '<div style="display:flex;gap:.6rem;justify-content:flex-end"><button id="gifos-avatar-no" style="padding:.5rem 1.1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">' + escHtml(T('runtime.avatar.keep')) + '</button>' +
          '<button id="gifos-avatar-yes" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(url ? T('runtime.avatar.use') : T('runtime.avatar.remove')) + '</button></div>';
        bg.appendChild(box); showSheet(doc, bg);
        if (safe) { const img = box.querySelector('#gifos-avatar-preview'); if (img) img.src = url; }
        const done = function (yes) { bg.remove(); resolve(yes); };
        box.querySelector('#gifos-avatar-yes').onclick = function () { done(true); };
        box.querySelector('#gifos-avatar-no').onclick = function () { done(false); };
        bg.addEventListener('click', function (e) { if (e.target === bg) done(false); });
      } catch (e) { resolve(false); }
    });
  }

  // A sentence with bold runs or code: the translation is escaped as text, then
  // each {placeholder} is swapped for its (already escaped) HTML.
  function setupRich(key, params, html) {
    const tok = {};
    Object.keys(html).forEach((n) => { tok[n] = '\u0000' + n + '\u0000'; });
    let out = escHtml(T(key, Object.assign({}, params, tok)));
    Object.keys(html).forEach((n) => { out = out.split('\u0000' + n + '\u0000').join(html[n]); });
    return out;
  }
  // A setup sheet is OS chrome with an app's words in it. Every way an app raises one (gifos.apiSetup / aiSetup, or a
  // call to an API or AI role that is not set up) comes here: not more than once every few seconds, the hint cut to
  // 200 characters, and an API name this OS does not know cut to 40 inside the OS's own words. false: not shown.
  const API_WORDS_MAX = 40;
  let setupShownAt = 0; // the last time a setup sheet (or an identity ask) was raised for an app
  function showSystemSetup(opts) {
    const nowMs = Date.now();
    if (nowMs - setupShownAt < 5000) return false;
    setupShownAt = nowMs;
    opts = Object.assign({}, opts, { hint: opts.hint == null ? '' : String(opts.hint).slice(0, 200) });
    // an API name this OS does not know is the app's own words: at most API_WORDS_MAX characters of them
    if (opts.kind === 'api' && !KNOWN_APIS[String(opts.name || '').toLowerCase()]) opts.name = String(opts.name == null ? '' : opts.name).substring(0, API_WORDS_MAX);
    try {
      const doc = root.document; if (!doc || !doc.body) return true;
      const old = doc.getElementById('gifos-setup-modal'); if (old) old.remove();
      let title, body;
      if (opts.kind === 'ai') {
        const label = AI_ROLE_LABELS[opts.role];
        title = T('runtime.setup.notSetUp', { label: label || T('runtime.setup.anAiModel') });
        body = setupRich('runtime.setup.aiBody', {}, {
          settings: '<b>' + escHtml(T('runtime.setup.pathAi')) + '</b>',
          what: label ? setupRich('runtime.setup.theModel', {}, { label: '<b>' + escHtml(label) + '</b>' }) : escHtml(T('runtime.setup.aTextModel')),
          provider: '<b>' + escHtml(T('runtime.setup.providerApp')) + '</b>',
        });
      } else if (opts.kind === 'provider') {
        // A Provider APP is assigned to this role but can't serve right now.
        const label = AI_ROLE_LABELS[opts.role];
        title = T('runtime.setup.cantAnswer', { name: opts.name || T('runtime.setup.yourProvider') });
        const typeHtml = label ? setupRich('runtime.setup.yourType', {}, { label: '<b>' + escHtml(label) + '</b>' }) : escHtml(T('runtime.setup.anAiType'));
        const settingsHtml = '<b>' + escHtml(T('runtime.setup.pathAi')) + '</b>';
        body = opts.problem === 'outside'
          ? setupRich('runtime.setup.outsideBody', {}, { name: '<b>' + escHtml(opts.name) + '</b>', type: typeHtml,
              folder: '<b>' + escHtml(T('runtime.setup.providersFolder')) + '</b>', settings: settingsHtml })
          : setupRich('runtime.setup.missingBody', {}, { name: '<b>' + escHtml(opts.name) + '</b>', type: typeHtml, settings: settingsHtml });
      } else {
        const k = KNOWN_APIS[String(opts.name || '').toLowerCase()];
        title = T('runtime.setup.notSetUp', { label: k ? k.label : opts.name });
        body = setupRich('runtime.setup.apiBody', { hasUrl: k ? 'yes' : 'no', hasAuth: k && k.auth ? 'yes' : 'no' }, {
          settings: '<b>' + escHtml(T('runtime.setup.pathApi')) + '</b>',
          name: '<b>' + escHtml(opts.name) + '</b>',
          url: k ? '<span style="font-family:ui-monospace,monospace">' + escHtml(k.url) + '</span>' : '',
          auth: k && k.auth ? '<b>' + escHtml(k.auth) + '</b>' : '',
        });
      }
      body += ' ' + escHtml(T('runtime.setup.keyStays'));
      const bg = doc.createElement('div'); bg.id = 'gifos-setup-modal'; bg.className = 'perm-modal';
      bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
      const box = doc.createElement('div'); box.className = 'perm-box';
      box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:23rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
      box.innerHTML = '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(title) + '</h3>' +
        '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .7rem">' + body + '</p>' +
        (opts.hint ? '<p style="color:#9a9ab5;font-size:.83rem;margin:0 0 .9rem">' + escHtml(opts.hint) + '</p>' : '') +
        '<div style="text-align:right"><button id="gifos-setup-ok" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(T('runtime.setup.gotIt')) + '</button></div>';
      bg.appendChild(box); doc.body.appendChild(bg);
      box.querySelector('#gifos-setup-ok').onclick = function () { bg.remove(); };
      bg.addEventListener('click', function (e) { if (e.target === bg) bg.remove(); });
    } catch (e) { /* no DOM host — the coded rejection still reaches the app */ }
    return true;
  }

  // ---- app -> app handoff: a typed document on a shelf the OS owns ---------
  // docs/app-handoff.md. Two apps that have never heard of each other need a
  // way to pass ONE structured thing: the Financial Tracker knows what you have
  // and what you spend, and the Retirement Calculator opens by asking for
  // exactly those numbers. Neither may read the other's storage — an app's db
  // is its own, and nothing here changes that.
  //
  // So the OS keeps a SHELF. A producing app OFFERS a document of a declared
  // KIND; a consuming app TAKES the newest one of a kind it declared. One
  // document per kind, per computer, in the OS's own state — never in either
  // app's storage, and never in a shared backup of somebody else's room.
  //
  // Four rules, and each one is load-bearing:
  //
  //  1. THE KINDS ARE THE OS's, NOT THE APP's. HANDOFF_KINDS is a fixed
  //     vocabulary with first-party words, exactly as the capability sheet is
  //     (docs/providers.md: "third-party text does not get to define what a
  //     checkbox means"). An app that could name its own kind would be writing
  //     the sentence the user reads before agreeing to it.
  //  2. THE OS NAMES THE FIELDS TOO, and the document is REBUILT from that
  //     list before it is shown or stored. Anything the app put in that GifOS
  //     did not ask for is dropped, not carried. This is what makes the sheet
  //     honest by construction rather than by review: the sheet cannot
  //     under-report the payload, because the payload IS what the sheet lists.
  //  3. AN OFFER IS A VISIBLE ACT. Every offer raises a sheet the runtime owns,
  //     naming the app and showing the document itself, before a byte is
  //     written. There is no silent publish and no remembered consent — the
  //     numbers differ every time, so "don't ask again" would be agreeing to
  //     something not yet written.
  //  4. OWNER MOUNTS ONLY. A guest looking at a mirror of someone else's app
  //     may neither read this computer's shelf nor write to it. An invite link
  //     is not a way to ask a stranger's computer what it is worth.
  const HANDOFF_KEY = 'sys::handoff';
  // Words on the sheet come from the catalog; written against `root` so the
  // block stays liftable on its own.
  const hT = (k, p) => (root.GifOS && root.GifOS.i18n ? root.GifOS.i18n.t(k, p) : k);
  const HANDOFF_KINDS = {
    'finance.plan': {
      label: 'runtime.handoff.planLabel',
      never: 'runtime.handoff.planNever',
      // [field, the words the user reads, 'money' | 'age' | 'text']
      fields: [
        ['currentAge', 'runtime.handoff.field.currentAge', 'age'],
        ['netWorth', 'runtime.handoff.field.netWorth', 'money'],
        ['portfolio', 'runtime.handoff.field.portfolio', 'money'],
        ['illiquid', 'runtime.handoff.field.illiquid', 'money'],
        ['debts', 'runtime.handoff.field.debts', 'money'],
        ['annualSavings', 'runtime.handoff.field.annualSavings', 'money'],
        ['annualSpend', 'runtime.handoff.field.annualSpend', 'money'],
        ['asOf', 'runtime.handoff.field.asOf', 'text'],
      ],
    },
  };
  const HANDOFF_KIND_ERR = (k) => '"' + k + '" is not a kind of document GifOS hands between apps.';
  function handoffDeclares(manifest, dir, kind) {
    const h = (manifest && manifest.handoff) || {};
    const list = Array.isArray(h[dir]) ? h[dir] : [];
    return list.indexOf(kind) >= 0;
  }
  // Rule 2: the stored document is BUILT FROM the OS's field list, never
  // copied from the app's object. An unknown key cannot survive this.
  function handoffShape(spec, doc) {
    const out = {};
    if (!doc || typeof doc !== 'object') return out;
    for (const f of spec.fields) {
      const v = doc[f[0]];
      if (v === undefined || v === null || v === '') continue;
      if (f[2] === 'text') out[f[0]] = String(v).slice(0, 120);
      else { const n = Number(v); if (isFinite(n)) out[f[0]] = n; }
    }
    return out;
  }
  function handoffRow(f, v) {
    if (f[2] === 'text') return escHtml(String(v));
    if (f[2] === 'age') return escHtml(String(Math.round(v)));
    const neg = v < 0;
    const s = '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
    return escHtml(neg ? '-' + s : s);
  }
  // The sheet. Owned by the runtime (real origin), so the app can neither fake
  // it nor suppress it, and it shows the document rather than describing it.
  function askHandoff(manifest, spec, doc) {
    return new Promise((resolve) => {
      const doc_ = root.document;
      if (!doc_ || !doc_.body) { resolve(false); return; }   // no surface = no consent
      const rows = spec.fields.filter((f) => doc[f[0]] !== undefined).map((f) =>
        '<tr><td style="padding:.18rem .8rem .18rem 0;color:#b6b6cf">' + escHtml(hT(f[1])) + '</td>' +
        '<td style="padding:.18rem 0;text-align:right;font-variant-numeric:tabular-nums;font-weight:600">' + handoffRow(f, doc[f[0]]) + '</td></tr>').join('');
      const bg = doc_.createElement('div'); bg.id = 'gifos-handoff-modal'; bg.className = 'perm-modal';
      bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483646;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
      const box = doc_.createElement('div'); box.className = 'perm-box';
      box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:24rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
      box.innerHTML =
        '<h3 style="margin:0 0 .5rem;font-size:1.1rem">' + escHtml(hT('runtime.handoff.title')) + '</h3>' +
        '<p style="color:#b6b6cf;font-size:.9rem;margin:0 0 .8rem">' +
          escHtml(hT('runtime.handoff.ask', { app: '\u0000A\u0000', what: hT(spec.label) })).split('\u0000A\u0000').join('<b>' + escHtml(manifest.name || hT('runtime.thisApp')) + '</b>') + '</p>' +
        (rows ? '<table style="width:100%;border-collapse:collapse;font-size:.88rem;margin:0 0 .8rem;' +
          'background:#0f0f18;border:1px solid #2a2a3f;border-radius:.5rem;padding:.5rem">' + rows + '</table>'
              : '<p style="color:#ff9d9d;font-size:.88rem">' + escHtml(hT('runtime.handoff.empty')) + '</p>') +
        '<p style="color:#9a9ab5;font-size:.82rem;margin:0 0 1rem">' + escHtml(hT('runtime.handoff.whole', { never: hT(spec.never) })) + '</p>' +
        '<div style="display:flex;gap:.5rem;justify-content:flex-end">' +
        '<button id="gifos-handoff-no" style="padding:.5rem 1rem;border-radius:.5rem;border:1px solid #3a3a52;background:transparent;color:#e8e8f4;cursor:pointer;font:inherit">' + escHtml(hT('runtime.handoff.no')) + '</button>' +
        '<button id="gifos-handoff-yes" style="padding:.5rem 1.3rem;border-radius:.5rem;border:none;background:#7b5cff;color:#fff;cursor:pointer;font:inherit">' + escHtml(hT('runtime.handoff.yes')) + '</button></div>';
      bg.appendChild(box); showSheet(doc_, bg);
      let done = false;
      const finish = (v) => { if (done) return; done = true; bg.remove(); resolve(v); };
      box.querySelector('#gifos-handoff-yes').onclick = () => finish(true);
      box.querySelector('#gifos-handoff-no').onclick = () => finish(false);
      bg.addEventListener('click', (e) => { if (e.target === bg) finish(false); });
    });
  }
  // The rights bridge (gifos.rights): one of five asks, each about THIS app's own namespace (GifOS.payBroker.appRights
  // scopes by the app's verified signer + appId). Words and challenges are plain strings; a hold carries {line, evidence}.
  const RIGHTS_OPS = ['holderKey', 'hold', 'can', 'all', 'proofFor'];
  async function appRightsAsk(manifest, appBytes, d) {
    const op = String(d.op || '');
    if (RIGHTS_OPS.indexOf(op) < 0) throw new Error('rights: unknown ask');
    const PB = await afterLib('payBroker', 'pay');
    if (!PB || typeof PB.appRights !== 'function') throw new Error('Permissions are not available on this computer.');
    const r = await PB.appRights(manifest, appBytes);
    if (op === 'holderKey') return r.holderKey();
    if (op === 'all') return r.all();
    if (op === 'hold') return r.hold(d.x && typeof d.x === 'object' ? { line: d.x.line, evidence: d.x.evidence } : null);
    if (op === 'can') return r.can(String(d.word || ''));
    return r.proofFor(String(d.word || ''), String(d.challenge || ''));
  }
  function handoffGuard(manifest, dir, kind) {
    const spec = HANDOFF_KINDS[kind];
    if (!spec) throw new Error(HANDOFF_KIND_ERR(kind));
    if (!handoffDeclares(manifest, dir, kind)) {
      throw new Error('This app\'s manifest does not declare handoff.' + dir + ' ["' + kind + '"].');
    }
    const no = abilityNo(manifest, 'handoff'); if (no) throw no;
    return spec;
  }
  function brokerHandoffOffer(manifest, db, d) {
    const kind = String(d.kind || '');
    let spec;
    try { spec = handoffGuard(manifest, 'offers', kind); } catch (e) { return Promise.reject(e); }
    if (!(db && db.owner)) {
      return Promise.reject(new Error('Only the computer this app belongs to can hand a document to another app.'));
    }
    const doc = handoffShape(spec, d.doc);
    if (!Object.keys(doc).length) return Promise.reject(new Error('There is nothing GifOS recognises in that document.'));
    return askHandoff(manifest, spec, doc).then((yes) => {
      if (!yes) return { ok: false, reason: 'declined' };
      return store.getState(HANDOFF_KEY).catch(() => null).then((shelf) => {
        shelf = (shelf && typeof shelf === 'object') ? shelf : {};
        shelf[kind] = { doc, from: { appId: manifest.appId || '', name: manifest.name || '' }, at: new Date().toISOString() };
        return store.setState(HANDOFF_KEY, shelf).then(() => ({ ok: true }));
      });
    });
  }
  function brokerHandoffTake(manifest, db, d) {
    const kind = String(d.kind || '');
    try { handoffGuard(manifest, 'takes', kind); } catch (e) { return Promise.reject(e); }
    // A guest reads nothing. Not an error — there simply is no shelf here that
    // is theirs, and an app booting into a shared room should carry on.
    if (!(db && db.owner)) return Promise.resolve(null);
    return store.getState(HANDOFF_KEY).catch(() => null).then((shelf) => {
      const rec = shelf && shelf[kind];
      if (!rec || !rec.doc) return null;
      return { kind, doc: rec.doc, from: rec.from || {}, at: rec.at || '' };
    });
  }

  // ---- Deepgram's WebSocket door, REST-shaped -------------------------------
  // Opens ws(s)://<configured host>/v1/listen?<the app's own query>, sends the
  // clip as binary frames + {"type":"CloseStream"}, collects every is_final
  // Results and the closing Metadata, and resolves the exact shape the REST
  // endpoint would have returned — the calling app cannot tell the transport
  // changed, which is the point. The key rides the subprotocol list
  // (['token', key]) because a browser may not set headers on a WS handshake.
  function deepgramListenWS(u, key, body, d, baseOrigin) {
    return new Promise((resolve, reject) => {
      const wsUrl = (u.protocol === 'http:' ? 'ws:' : 'wss:') + '//' + u.host + u.pathname + u.search;
      let ws = null, opened = false, done = false, guard = null;
      const finals = []; let meta = null;
      const stop = () => { clearTimeout(guard); try { if (ws) { ws.onclose = null; ws.close(); } } catch (e) {} };
      const fail = (e) => { if (done) return; done = true; stop(); reject(e); };
      // Idle guard, not a total cap: a long clip takes long to transcribe, but
      // a healthy stream is never silent for a whole minute.
      const arm = () => { clearTimeout(guard); guard = setTimeout(() => fail(new Error('Deepgram WebSocket went silent — no answer in 60s.')), 60000); };
      const finish = () => {
        if (done) return; done = true; stop();
        const words = []; const parts = []; let confSum = 0, confN = 0;
        finals.forEach((r) => {
          const alt = r.channel && r.channel.alternatives && r.channel.alternatives[0];
          if (!alt) return;
          if (alt.transcript) parts.push(alt.transcript);
          if (Array.isArray(alt.words)) alt.words.forEach((w) => words.push(w));
          if (typeof alt.confidence === 'number') { confSum += alt.confidence; confN++; }
        });
        const json = { metadata: meta || {}, results: { channels: [{ alternatives: [{
          transcript: parts.join(' '), confidence: confN ? confSum / confN : 0, words }] }] } };
        const out = { status: 200, ok: true, contentType: 'application/json' };
        if (d.as === 'bytes') { const b = new TextEncoder().encode(JSON.stringify(json)); resolve(Object.assign(out, { bytes: b.buffer, mime: 'application/json' })); }
        else if (d.as === 'text') resolve(Object.assign(out, { text: JSON.stringify(json) }));
        else resolve(Object.assign(out, { json }));
      };
      try { ws = new root.WebSocket(wsUrl, key ? ['token', key] : undefined); } catch (e) {
        return fail(new Error('UNREACHABLE: could not open a WebSocket toward ' + baseOrigin + ' (' + (e && e.message || e) + ')'));
      }
      ws.binaryType = 'arraybuffer';
      arm();
      ws.onopen = () => {
        opened = true; arm();
        let bytes = null;
        if (body instanceof ArrayBuffer) bytes = new Uint8Array(body);
        else if (body && ArrayBuffer.isView(body)) bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
        else if (body != null) bytes = new TextEncoder().encode(String(body));
        // Chunked so no single frame is huge; the socket buffers, we don't pace
        // — a recorded clip is a one-shot replay, not a live stream.
        const CHUNK = 256 * 1024;
        if (bytes) for (let i = 0; i < bytes.length; i += CHUNK) ws.send(bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
        ws.send(JSON.stringify({ type: 'CloseStream' }));
      };
      ws.onmessage = (ev) => {
        arm();
        if (typeof ev.data !== 'string') return;
        let m = null; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.type === 'Results' && m.is_final) finals.push(m);
        else if (m.type === 'Metadata') { meta = m; finish(); } // Metadata is Deepgram's end-of-stream marker
      };
      ws.onclose = (ev) => {
        if (done) return;
        // Closed after answering. Metadata is the end-of-stream marker and can
        // already be queued behind this close; finishing in this turn publishes
        // an empty request id. One turn lets that frame land and finish the
        // call. If it never comes, finish without it.
        if (opened && finals.length) {
          setTimeout(() => { if (!done) finish(); }, 0);
          return;
        }
        if (root.navigator && root.navigator.onLine === false) {
          return fail(new Error('OFFLINE: you are offline — the entry is set up; it will work when the connection returns.'));
        }
        // A browser hides the handshake's HTTP status, so a rejected key and a
        // blocked network are indistinguishable here. Say so instead of guessing.
        fail(new Error(opened
          ? 'Deepgram closed the stream without a transcript (code ' + ev.code + (ev.reason ? ', ' + ev.reason : '') + ').'
          : 'Deepgram WebSocket: could not connect to ' + baseOrigin + ' — a rejected key and a blocked network look identical at a WebSocket handshake; check the key in Settings and your connection.'));
      };
      ws.onerror = () => { /* the close event that follows carries the verdict */ };
    });
  }

  function brokerApi(manifest, d) {
    const name = d.name;
    if (!name || !apiAllowed(manifest, name)) return Promise.reject(new Error('This app did not declare the "' + name + '" third-party API in its manifest.'));
    const no = abilityNo(manifest, 'api'); if (no) return Promise.reject(no);
    const c = apiEntry(name);
    if (!c || !c.url) { showSystemSetup({ kind: 'api', name: name, hint: d.hint }); return Promise.reject(new Error('NOT_CONFIGURED:' + name)); }
    let baseOrigin;
    const base = String(c.url).replace(/\/+$/, '');
    try { baseOrigin = new URL(base).origin; } catch (e) { return Promise.reject(new Error('Bad base URL for "' + name + '".')); }
    let path = String(d.path || '');
    if (/:\/\//.test(path) || path.slice(0, 2) === '//' || /\s/.test(path)) return Promise.reject(new Error('api path must be a relative path on the configured host.'));
    if (path && path[0] !== '/' && path[0] !== '?') path = '/' + path;
    let u;
    try { u = new URL(base + path); } catch (e) { return Promise.reject(new Error('Bad request path.')); }
    if (d.query && typeof d.query === 'object') for (const k in d.query) u.searchParams.append(k, d.query[k]);
    // The credential leaves this origin ONLY for the API's own host. Nothing the
    // app supplies can move it elsewhere.
    if (u.origin !== baseOrigin) return Promise.reject(new Error('api request must stay on the configured host (' + baseOrigin + ').'));
    const headers = appHeaders(d.headers);   // app headers first; auth overwrites below
    const auth = resolveAuth(name, c), at = auth.at, an = auth.an, key = c.key || '';
    if (key) {
      // The key's header is the OS's: an app's own copy of it, in any case, goes.
      const authName = String(at === 'header' && an ? an : 'Authorization').toLowerCase();
      for (const k of Object.keys(headers)) if (k.toLowerCase() === authName) delete headers[k];
      if (at === 'bearer') headers.Authorization = 'Bearer ' + key;
      else if (at === 'token') headers.Authorization = 'Token ' + key;      // Deepgram-style
      // HTTP Basic. The user pastes "user:password" as the key — and for
      // SimpleFIN that is what its access URL literally hands them, embedded in
      // the URL as https://<user>:<pass>@host/…. It has to be lifted out and
      // re-sent as a header because a browser fetch() REJECTS a URL carrying
      // credentials outright (TypeError, before any request is made); Settings
      // does the splitting when the entry is saved.
      else if (at === 'basic') headers.Authorization = 'Basic ' + btoa(key);
      else if (at === 'header' && an) headers[an] = key;                    // e.g. x-api-key
      else if (at === 'query' && an) u.searchParams.set(an, key);
    }
    let body = d.body;
    if (body && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) { /* binary, pass through */ }
    else if (body && typeof body === 'object' && typeof body.b64 === 'string') body = b64ToBuf(body.b64);
    else if (body && typeof body === 'object') { body = JSON.stringify(body); if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json'; }
    const method = String(d.method || 'GET').toUpperCase();
    // Deepgram, NATIVELY. Its REST API is server-only (no Access-Control-Allow-*
    // headers), so a browser POST to /v1/listen used to need the CORS proxy —
    // meaning the user's key and audio transited that proxy. Its WebSocket API
    // is browser-native: a WS handshake has no CORS preflight, and the key
    // rides the Sec-WebSocket-Protocol subprotocol straight to the API's own
    // host. So the broker TRANSLATES the app-side REST shape to WS on the fly:
    // same gifos.api() call in, same REST-shaped JSON out (reassembled from
    // the stream's is_final Results + closing Metadata), no proxy anywhere,
    // and the key still travels ONLY to the configured host. Triggered by the
    // entry NAME (how every other KNOWN_APIS default is keyed — and what lets
    // a test or a self-hosted Deepgram at another URL take the same path) OR
    // by the production hostname, so a differently-named entry still works.
    if ((String(name).toLowerCase() === 'deepgram' || u.hostname === 'api.deepgram.com')
        && method === 'POST' && /\/v1\/listen(\/|$)/.test(u.pathname)) {
      return deepgramListenWS(u, key, body, d, baseOrigin);
    }
    // NO REDIRECTS. Host-pinning above proved the FIRST hop stays on the
    // configured origin; a redirect is a second hop the API chooses, and a
    // browser keeps a custom credential header (x-api-key, or a ?key= the
    // API host reflects into its Location) across a cross-origin redirect —
    // only Authorization is stripped. An open redirect on the API host would
    // therefore have carried the key to any origin an app named. 'manual' is
    // no use in a browser (an opaque redirect, no Location to inspect), so the
    // broker refuses redirects outright: the credential goes to the host the
    // user configured, and nowhere else, on every hop there is.
    const init = { method, headers, redirect: 'error' };
    if (method !== 'GET' && method !== 'HEAD' && body != null) init.body = body;
    // Server-only APIs (Deepgram's REST, …) send no CORS headers, so a direct
    // browser fetch is blocked. If the user turned on a CORS proxy for this API,
    // we send to the proxy with the true target in x-gifos-target; the proxy
    // forwards and adds the CORS headers. The key still travels ONLY toward the
    // configured host (host-pinning above already proved u.origin === base).
    // The proxy also wants its join token: net.proxyFetch attaches it.
    const pbase = !c.proxy ? '' : (c.proxy === true || c.proxy === 'default') ? API_PROXY_DEFAULT : String(c.proxy);
    let tooLarge = false;
    return (pbase ? net.proxyFetch(pbase, u.toString(), init) : root.fetch(u.toString(), init)).then((r) => {
      const ct = r.headers.get('content-type') || '';
      const as = d.as || (/json/.test(ct) ? 'json' : 'text');
      const meta = { status: r.status, ok: r.ok, contentType: ct };
      // Capped WHILE it streams (never arrayBuffer()/text() on an unbounded
      // body): the app picks the path, so the app could pick the largest
      // object the API serves and take the tab down with it.
      return readBodyCapped(r, API_MAX_BYTES).catch((e) => { tooLarge = true; throw e; }).then((buf) => {
        if (as === 'bytes') return Object.assign(meta, { bytes: buf, mime: ct });
        const t = new TextDecoder().decode(buf);
        if (as === 'json') { try { return Object.assign(meta, { json: JSON.parse(t) }); } catch (e) { /* not json */ } }
        return Object.assign(meta, { text: t });
      });
    }).catch((e) => {
      if (tooLarge) throw new Error('TOO_LARGE: the "' + name + '" response is bigger than ' + Math.round(API_MAX_BYTES / 1048576) + ' MB — ask for less, or for a range.');
      // A dead network is not a missing key. fetch throws the same bare
      // TypeError ("Failed to fetch") for airplane mode, a down host and a
      // CORS block — and apps relayed it to players as "check your key",
      // sending them to re-enter a credential that was saved, tested and
      // fine. Name the actual failure, and keep a machine-readable prefix so
      // apps can tell "network down" from "key wrong" without string-guessing.
      if (root.navigator && root.navigator.onLine === false) {
        throw new Error('OFFLINE: you are offline — "' + name + '" is set up; it will work when the connection returns.');
      }
      // A redirect surfaces as the same bare TypeError as a dead network, and
      // it is neither an outage nor a key problem: the API answered, with a
      // hop this broker will not take. Say so, so an app does not tell the
      // player to check their connection. (Checked AFTER offline, before the
      // generic text: a redirect cannot be told from CORS by the error alone,
      // so the text names both readings.)
      throw new Error('UNREACHABLE: could not reach ' + baseOrigin + ' — the "' + name + '" entry is set up; this is a network problem, not a key problem. (A response that REDIRECTED is refused the same way: the key travels only to the configured host.)');
    });
  }

  // ---- in-app agent (capabilities.agent) ------------------------------------
  // When an app declares `agent`, GifOS injects a small agent (agentBootstrap,
  // below) INTO the app's sandboxed iframe. It reads only that app's DOM and
  // clicks/types on it — the opaque-origin sandbox confines its blast radius to
  // this one app. Its "brain" is the user's Smartest model, brokered here so the
  // KEY never enters the sandbox. Gated by the `agent` capability.
  function brokerAgentChat(manifest, d) {
    const no = abilityNo(manifest, 'agent'); if (no) return Promise.reject(no);
    const c = aiConfig().smartest;
    if (!c || (!c.url && !c.app)) { showSystemSetup({ kind: 'ai', role: 'smartest' }); return Promise.reject(new Error('NOT_CONFIGURED:ai:smartest')); }
    if (c.app) {
      return providerCall(c, 'smartest', { op: 'chat', role: 'smartest', messages: d.messages || [], temperature: 0.1, maxTokens: d.maxTokens })
        .then((r) => ({ text: (r && r.text) || '' }));
    }
    const url = aiEndpoint(c, 'chat');
    const auth = c.key ? { Authorization: 'Bearer ' + c.key } : {};
    const body = { model: c.model || 'gpt-4o', messages: d.messages || [], stream: false, temperature: 0.1 };
    if (d.maxTokens != null) body.max_tokens = d.maxTokens;
    return root.fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) })
      .then((r) => r.ok ? r.json() : r.text().then((t) => { throw new Error('AI error ' + r.status + (t ? ': ' + t.slice(0, 200) : '')); }))
      .then((j) => ({ text: (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '' }));
  }

  // The injected agent: a compact read-DOM → ask-Smartest → click/type loop, plus
  // a visible bar the user drives and can stop. Runs INSIDE the app sandbox (so
  // it can only ever see/touch this app), talks to the model only via
  // gifos._agentChat (key stays out). Returned as a source string; buildAppHtml
  // drops it in as a <script> when the app declares `agent`.
  function agentBootstrap() {
    // The bar's words, resolved here (the app frame has no catalog) and handed
    // to the injected script as one JSON object.
    const tx = JSON.stringify({
      placeholder: T('runtime.agent.placeholder'), run: T('runtime.agent.run'), stop: T('runtime.agent.stop'),
      tag: T('runtime.agent.tag'), unreadable: T('runtime.agent.unreadable'), noElement: T('runtime.agent.noElement', { index: '\u0001' }),
      done: T('runtime.agent.done'), stoppedAfter: T('runtime.agent.stoppedAfter', { n: '\u0001' }), stopped: T('runtime.agent.stopped'),
    }).replace(/</g, '\\u003c');
    return "(function(){\n" +
"  var TX = " + tx + ";\n" +
"  if (!window.gifos || typeof gifos._agentChat !== 'function') return;\n" +
"  var running = false, MAXSTEPS = 10;\n" +
"  var css = 'position:fixed;z-index:2147483000;font:13px system-ui,-apple-system,sans-serif;';\n" +
"  var bar = document.createElement('div'); bar.setAttribute('data-agent-ui','1');\n" +
"  bar.setAttribute('style', css+'left:0;right:0;bottom:0;background:#14141f;color:#e8e8f4;border-top:1px solid #2a2a3f;padding:.45rem .5rem;display:flex;gap:.4rem;align-items:center');\n" +
"  var inp = document.createElement('input'); inp.placeholder=TX.placeholder;\n" +
"  inp.setAttribute('style','flex:1;min-width:0;padding:.4rem .55rem;border-radius:.45rem;border:1px solid #2a2a3f;background:#0a0a0f;color:#e8e8f4;font:inherit');\n" +
"  var run = document.createElement('button'); run.textContent=TX.run; run.setAttribute('style','padding:.4rem .9rem;border:none;border-radius:.45rem;background:#7b5cff;color:#fff;font:inherit;cursor:pointer');\n" +
"  var stop = document.createElement('button'); stop.textContent=TX.stop; stop.setAttribute('style','padding:.4rem .8rem;border:1px solid #2a2a3f;border-radius:.45rem;background:transparent;color:#b6b6cf;font:inherit;cursor:pointer;display:none');\n" +
"  var tag = document.createElement('span'); tag.textContent=TX.tag; tag.setAttribute('style','font-weight:700;color:#8f78ff;white-space:nowrap');\n" +
"  bar.appendChild(tag); bar.appendChild(inp); bar.appendChild(run); bar.appendChild(stop);\n" +
"  var logbox = document.createElement('div'); logbox.setAttribute('data-agent-ui','1');\n" +
"  logbox.setAttribute('style', css+'right:.5rem;bottom:3rem;max-width:18rem;max-height:40vh;overflow:auto;color:#b6b6cf;text-align:right;pointer-events:none');\n" +
"  document.addEventListener('DOMContentLoaded', function(){ document.body.appendChild(bar); document.body.appendChild(logbox); });\n" +
"  if (document.body) { document.body.appendChild(bar); document.body.appendChild(logbox); }\n" +
"  function log(m){ var d=document.createElement('div'); d.textContent=m; d.setAttribute('style','background:rgba(20,20,31,.9);border:1px solid #2a2a3f;border-radius:.4rem;padding:.2rem .45rem;margin-top:.25rem;display:inline-block'); logbox.appendChild(d); logbox.scrollTop=logbox.scrollHeight; }\n" +
"  function vis(el){ var r=el.getBoundingClientRect(); if (r.width<1||r.height<1) return false; var s=getComputedStyle(el); return s.visibility!=='hidden'&&s.display!=='none'&&el.offsetParent!==null; }\n" +
"  function label(el){ return (el.getAttribute('aria-label')||el.placeholder||el.value||(el.textContent||'').trim()||el.name||el.title||'').replace(/\\s+/g,' ').trim().slice(0,70); }\n" +
"  function snapshot(){ var sel='a,button,input,textarea,select,[role=button],[contenteditable=\"\"],[contenteditable=\"true\"],[onclick]';\n" +
"    var els=[].slice.call(document.querySelectorAll(sel)), map=[], lines=[];\n" +
"    els.forEach(function(el){ if (el.closest('[data-agent-ui]')) return; if (!vis(el)) return; var i=map.length; map.push(el);\n" +
"      lines.push('['+i+'] '+el.tagName.toLowerCase()+(el.type?(':'+el.type):'')+' \\\"'+label(el)+'\\\"'); });\n" +
"    return { text: lines.join('\\n'), map: map }; }\n" +
"  function setVal(el, v){ var t=el.tagName.toLowerCase();\n" +
"    if (t==='input'||t==='textarea'||t==='select'){ el.focus(); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }\n" +
"    else { el.focus(); el.textContent=v; el.dispatchEvent(new Event('input',{bubbles:true})); } }\n" +
"  function flash(el){ var o=el.style.outline; el.style.outline='2px solid #8f78ff'; setTimeout(function(){ el.style.outline=o; }, 600); }\n" +
"  var SYS='You operate a web app for the user by choosing ONE UI action at a time. You are given a numbered list of the app\\'s interactive elements and the goal. Reply with STRICT JSON only, no prose: {\\\"action\\\":\\\"click\\\"|\\\"type\\\"|\\\"done\\\",\\\"index\\\":<number>,\\\"text\\\":\\\"<text to type>\\\",\\\"say\\\":\\\"<short status>\\\"}. Choose done when the goal is achieved or clearly impossible. Only use element indices that exist.';\n" +
"  function strip(s){ return String(s||'').trim().replace(/^```(?:json)?/i,'').replace(/```$/,'').trim(); }\n" +
"  function sleep(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }\n" +
"  async function go(task){ if (running) return; running=true; run.style.display='none'; stop.style.display=''; logbox.innerHTML=''; var hist=[];\n" +
"    log('\\u25B6 '+task);\n" +
"    for (var step=0; step<MAXSTEPS && running; step++){\n" +
"      var snap=snapshot();\n" +
"      var user='GOAL: '+task+'\\n\\nINTERACTIVE ELEMENTS:\\n'+(snap.text||'(none)')+'\\n\\nACTIONS SO FAR:\\n'+(hist.join('\\n')||'(none yet)');\n" +
"      var res; try { res=await gifos._agentChat([{role:'system',content:SYS},{role:'user',content:user}]); } catch(e){ log('\\u26A0 '+(e&&e.message||e)); break; }\n" +
"      var act; try { act=JSON.parse(strip(res.text)); } catch(e){ log(TX.unreadable); break; }\n" +
"      if (act.say) log(act.say);\n" +
"      if (act.action==='done'){ log(TX.done); break; }\n" +
"      var el=snap.map[act.index]; if (!el){ log(TX.noElement.replace('\\u0001', act.index)); break; }\n" +
"      flash(el);\n" +
"      if (act.action==='type'){ setVal(el, act.text||''); hist.push('typed \\\"'+(act.text||'')+'\\\" into ['+act.index+']'); }\n" +
"      else { el.click(); hist.push('clicked ['+act.index+']'); }\n" +
"      await sleep(500);\n" +
"      if (step===MAXSTEPS-1) log(TX.stoppedAfter.replace('\\u0001', MAXSTEPS));\n" +
"    }\n" +
"    running=false; run.style.display=''; stop.style.display='none'; }\n" +
"  run.onclick=function(){ var t=inp.value.trim(); if (t) go(t); };\n" +
"  inp.addEventListener('keydown', function(e){ if (e.key==='Enter'){ e.preventDefault(); run.click(); } });\n" +
"  stop.onclick=function(){ running=false; log(TX.stopped); };\n" +
"})();";
  }

  // ---- link-borne launch arguments (docs/architecture.md "the go. link") ----
  // A link may ask an app to open ON something: a place, a message, a document.
  // Two rules make that safe enough to hand a stranger, and both are enforced
  // here rather than described anywhere:
  //
  // 1. AN APP ONLY EVER HEARS WHAT IT PUBLISHED A NAME FOR. The manifest's
  //    "launch" block declares each argument and the words the consent sheet
  //    says about it. An undeclared key is DROPPED — a link cannot reach a knob
  //    the app never offered, so adding a URL surface is a deliberate act by the
  //    app author, not an ambient consequence of being mountable.
  // 2. NOTHING IS DELIVERED UNTIL THE PERSON SAYS SO. The values sit in a gate
  //    that only the consent sheet can open (see gifos-perms.js). No chrome to
  //    ask with = no delivery, which is why the gate DENIES rather than hangs
  //    when __gifosPermissions is absent: a silent grant is the one outcome a
  //    link-borne instruction must never have.
  //
  // Values are strings, capped — a launch argument is an intention, not a
  // payload. Anything bigger belongs in the app's own data.
  const LAUNCH_VALUE_MAX = 2000;
  function declaredLaunch(manifest, raw) {
    const spec = manifest && manifest.launch;
    if (!raw || !spec || typeof spec !== 'object') return [];
    const out = [];
    for (const key of Object.keys(spec)) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      const v = raw[key];
      if (v == null) continue;
      const d = spec[key] || {};
      out.push({
        key,
        value: String(v).slice(0, LAUNCH_VALUE_MAX),
        label: String(d.label || key),
        detail: String(d.detail || ''),
      });
    }
    return out;
  }

  function mountApp(iframe, files, manifest, db, originalBytes, policy, mountFileId, launch, calendarFile) {
    noteAppKey(manifest, files, originalBytes);   // who is asking, for what the person told this app (gifos.me)
    // The GifOS Meet apps run the in-meeting apps they ship and any app GIF a
    // person brings to the meeting (Load a GIF, Nathan 2026-11-13), but never
    // a GifOS system app: the Home Screen's launchers (App Store, Meeting,
    // Broadcast) or GifOS's own payment apps. Their shell sets that list
    // (GIFOS_NATIVE_APPS_DENY: app ids); an app on it is never mounted, whoever
    // shares it and however it arrives. In a browser the list is not set.
    const denyApps = root.GIFOS_NATIVE_APPS_DENY;
    if (Array.isArray(denyApps) && manifest && typeof manifest.appId === 'string' && denyApps.indexOf(manifest.appId) >= 0) {
      throw new Error('This app is not part of GifOS Meet.');
    }
    policy = policy || makeNetPolicy(null, manifest); // client-run: session-only
    if (GifOS.recent) GifOS.recent.app(mountFileId, manifest && manifest.appId);   // the Home Screen's Recent apps
    mountFileId = mountFileId || null; // set for host mounts — lets gifos.assets() serve the icon's asset cache
    // Calendar's bridge is the seeded system app only. A guest, a provider, and a store copy get none of it.
    const calendarOn = !!(root.GifOS && root.GifOS.calendarBridge && root.GifOS.calendarBridge.seededCalendar(calendarFile, manifest));
    // The seeded Clock hands GifOS its alarms, which ring while it is closed (js/calendar-remind.js).
    const remind = root.GifOS && root.GifOS.calendarRemind;
    const clockOn = !!(remind && remind.seededClock && remind.seededClock(calendarFile, manifest));
    let clockShut = null;
    // The gate: gifos.launch() answers from here, and only once someone has
    // said yes. asked=[] resolves null immediately, so an app that always calls
    // launch() never waits for a sheet that isn't coming.
    const asked = declaredLaunch(manifest, launch);
    let openGate = null;
    const launchGate = asked.length
      ? new Promise((res) => { openGate = res; })
      : Promise.resolve(null);
    armBackTrap(() => iframe);
    // A receipt GIF (manifest.receipt — see gifos-pay-broker.js) re-grants its
    // entitlement the moment it is OPENED, on any computer: that is the whole
    // restore story. Trust is the embedded signature, never the manifest —
    // ingest verifies against this site's published key and a forgery grants
    // nothing. Fire-and-forget: the viewer renders either way.
    if (manifest && manifest.receipt) {
      afterLib('payBroker').then((PB) => PB && PB.ingestReceiptFiles(files)).catch(() => {});
    }
    // THE DOCUMENT UNDER THE BRIDGE MAY NEVER CHANGE (see clientShim). The
    // shim's pagehide beacon freezes the bridge the instant the app's
    // document starts to go away; the frame's next load is then either the
    // app reloading itself or a navigation the parent's frame-src already
    // refused (an about: URL is all that is left) — either way the runtime
    // re-mounts the ORIGINAL document, so a reload still boots and a
    // replacement document never gets served. An app that keeps leaving is
    // stopped for good after a few tries.
    //
    // Documents are told apart by a GENERATION the shim is built with: the
    // shim says `hello` with it first thing and `unloading` with it last
    // thing. Only the generation of the LAST document mounted is served
    // (`live`); a beacon from the live document re-mounts the next
    // generation; a hello or beacon from any other generation is a stale
    // document being superseded and is ignored. The shim's two listeners are
    // registered before app code and cannot be removed by it.
    //
    // The frame's `load` event is no clock: it lands before or after the
    // beacon's message task, and before or after the next document's hello.
    // The one hazard the beacon alone leaves is a refused navigation whose
    // error page commits AFTER the re-mount was issued and clobbers it; a
    // single timed retry per beacon covers that (a re-mount whose hello
    // never came is issued once more, then left alone).
    let gen = 1, live = 0, remounts = 0, torn = false, retry = false;
    let capWatch = null;   // this mount's meet ability watcher (started by its first gifos.meet call)
    const nonce = mountNonce();
    // The mount ends (the app was stopped, blocked or replaced): nothing of it outlives it. Its listener (which holds
    // the app's archive), its frame in the identity list, the calendar doors it opened and the meetings it joined.
    const release = () => {
      if (torn) return false; torn = true; live = 0;
      identFrames.delete(iframe);
      if (capWatch) { clearInterval(capWatch); capWatch = null; }
      try { if (calendarOn && root.GifOS && root.GifOS.calendarBridge) root.GifOS.calendarBridge.setActive(false); } catch (e) {}
      if (clockShut) { clockShut(); clockShut = null; }
      root.removeEventListener('message', handler);
      try {
        const mh = root.GifOS && root.GifOS.meetHost;
        // only this app's meetings: a later app's frame may already be the meet host's app
        if (mh && (!mh.isApp || mh.isApp(iframe.contentWindow) || mh.isApp(null))) { mh.clearApp(); mh.leaveAll(); }
      } catch (e) {}
      return true;
    };
    const teardown = () => {
      if (!release()) return;
      try { iframe.srcdoc = LEFT_FRAME_HTML; } catch (e) {}
    };
    // The abilities that are fixed when a frame loads (its permissions, sandbox and content policy), as they stand now.
    const frameSig = () => { const A = (GifOS.grants && GifOS.grants.ABILITIES) || {}; return Object.keys(A).filter((c) => A[c].frame && abilityOn(manifest, c)).join(','); };
    let framed = '';   // ...and as this frame was loaded with
    // granted: this person just said yes to such an ability. The old document is no longer served, and it is not the app that left.
    const remount = (granted) => {
      if (torn) return;
      if (granted === true) { live = 0; retry = true; } else if (++remounts > 6) { teardown(); return; }
      const g = ++gen;
      grantFrame();
      try { iframe.srcdoc = buildAppHtml(files, manifest, g, nonce, undefined, calendarOn, clockOn); } catch (e) { teardown(); return; }
      if (retry) setTimeout(() => { if (retry && !torn && gen === g && live !== g) { retry = false; remount(); } }, 5000);
    };
    const payAsk = () => { const no = abilityNo(manifest, 'pay'); return no ? Promise.reject(no) : Promise.resolve(); };
    const handler = (e) => {
      const d = e.data; if (!d || d.ns !== 'gifos') return;
      // The beacon is posted during pagehide, and by the time it is
      // dispatched its document is gone, so e.source is null (per spec) and
      // the source check below cannot authenticate it. The per-mount nonce
      // baked into the shim does: nothing outside the shim ever sees it (the
      // app's origin is opaque, so no popup can read its scripts, and the
      // shim empties its own text before the app runs).
      if (d.type === 'unloading') {
        if (d.nonce === nonce && d.gen === live && live) { live = 0; retry = true; remount(); }
        return;
      }
      if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
      if (d.type === 'hello') { if (d.gen === gen) { live = gen; retry = false; identFrames.add(iframe); identManifests.set(iframe, manifest); publishIdentity(iframe); if (db && db.roomP) db.roomP.then((rh) => { if (rh) rh.frame(iframe); }, () => {}); } return; }
      if (!live) return;
      // The person's hand in this app's frame (the shim says it, with the secret the app cannot read): passed on to the page around it.
      if (d.type === 'hand') { if (d.nonce === nonce && d.gen === live) iframe.dispatchEvent(new CustomEvent('gifos:hand', { bubbles: true, detail: { press: d.press === true, at: +d.at } })); return; }
      // Guard at REPLY time, not just receipt: async ops (db/fetch/…) can
      // resolve after the iframe was torn out of the DOM (app takeover /
      // stop), when contentWindow is null — a reply then must be a no-op,
      // not an unhandled "reading 'postMessage'" rejection.
      const reply = (p) => { const w = iframe && iframe.contentWindow; if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*'); };
      // The collection name is the ONE app-chosen string that indexes a
      // trusted-side map (store.badCollectionName says why it is gated); and
      // a synchronous throw inside an op must still become a reply, never an
      // uncaught error that leaves the app's promise hanging.
      if (d.type === 'db') {
        const roomWrite = (d.op === 'put' || d.op === 'delete' || d.op === 'setVisibility') && (d.collection === ROOM_COL || roomMoves(manifest).indexOf(d.collection) >= 0);
        (d.op !== 'dump' && store.badCollectionName(d.collection)
          ? Promise.reject(new Error('bad collection name'))
          : roomWrite ? Promise.reject(new Error(d.collection === ROOM_COL ? 'The room session is the OS\'s.' : 'Moves go through gifos.room.move.'))
          : Promise.resolve().then(() => db.op(d.op, d.collection, d.key, d.value)))
          .then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'fetch') {
        // an app that names no web site is refused by its policy, in the policy's words
        const no = policy.hasNetwork() ? abilityNo(manifest, 'network') : null;
        if (no) reply({ ok: false, error: no.message });
        else (poolable(manifest, d) ? pooledFetch(policy, d) : bridgeFetch(policy, d))
          .then((r) => reply({ ok: true, result: r }))
          .catch((err) => reply({ ok: false, error: String(err.message || err) }));
      }
      // A download is the tab acting on the person's disk: it needs a gesture
      // behind it. The gate is the STICKY form (any tap or click since the
      // page opened, which a click inside the app's frame also sets), so an
      // app cannot start saving files the moment it loads, and a save the
      // person actually asked for is never refused for arriving a few seconds
      // after their click. Where the API is absent the gate is open.
      else if (d.type === 'save') {
        saveTap(manifest, appLabel(manifest)).then(() => downloadSnapshot(originalBytes, files, manifest, db, mountFileId)).then((name) => reply({ ok: true, result: name })).catch((err) => reply({ ok: false, error: String(err.message || err) }));
      }
      // gifos.file.save and the app's a[download] links: same sticky-gesture
      // gate as 'save'; saveFileOut picks the platform's way.
      else if (d.type === 'fileSave') {
        saveTap(manifest, d.name).then(() => saveFileOut(d.name, d.mime, d.bytes, { share: !!d.share }))
          .then((r) => reply({ ok: true, result: r })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'capture') {
        // Studio sessions stream every capture back as a 'shot' part so the
        // app can save each one as it lands — the reply carries only the last.
        const emitShot = d.studio ? (shot) => { const w = iframe && iframe.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'part', id: d.id, shot: shot }, '*'); } : null;
        brokerCapture(manifest, d, emitShot).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'cameraInfo') brokerCameraInfo(manifest).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      else if (d.type === 'libraryPut') brokerLibraryPut(manifest, mountFileId, d, (collection) => {
        const w = iframe && iframe.contentWindow;
        if (w) w.postMessage({ ns: 'gifos', type: 'db-change', collection: collection }, '*');
      }).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      // Switch this tab to the My Media app. Solo mounts only (#id=): inside a
      // room or meeting the tab belongs to the room, and navigating away would
      // tear the user out of it.
      else if (d.type === 'libraryOpen') {
        if (!gestured()) reply({ ok: false, error: 'Opening My Media needs a tap or click first.' });
        else if (!/[#&]id=/.test(String(root.location.hash || ''))) reply({ ok: false, error: 'My Media can only be opened from an app running on its own.' });
        else findMyMediaFileId().then((mmId) => {
          if (!mmId) { reply({ ok: false, error: "My Media isn't on this computer" }); return; }
          reply({ ok: true, result: true });
          root.location.hash = '#id=' + mmId;
          root.location.reload();
        }).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      // Streaming chat: each fragment rides back as a 'part' carrying this
      // call's id, and the single 'reply' still closes it out. Same guard as
      // reply() — an app torn out mid-stream must not be posted to.
      else if (d.type === 'ai') {
        const emit = d.stream ? (text) => { const w = iframe && iframe.contentWindow; if (w) w.postMessage({ ns: 'gifos', type: 'part', id: d.id, text }, '*'); } : null;
        brokerAI(manifest, d, emit).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'api') brokerApi(manifest, d).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      else if (d.type === 'apiReady') { const c = apiEntry(d.name); reply({ ok: true, result: abilityOn(manifest, 'api') && apiAllowed(manifest, d.name) && !!(c && c.url) }); }
      // A setup modal is OS chrome with the app's words in it: only for an
      // API or role the manifest declares (the same gate as the call itself),
      // with a short hint, and not more than once every few seconds.
      else if (d.type === 'apiSetup' || d.type === 'aiSetup') {
        const no = abilityNo(manifest, d.type === 'apiSetup' ? 'api' : 'ai');
        const okName = d.type === 'apiSetup' ? apiAllowed(manifest, d.name) : aiAllowed(manifest, d.role);
        if (okName && no) reply({ ok: false, error: no.message });
        else if (!okName) reply({ ok: false, error: d.type === 'apiSetup' ? 'This app did not declare that API.' : 'This app did not declare that AI role.' });
        else if (!showSystemSetup(d.type === 'apiSetup' ? { kind: 'api', name: d.name, hint: d.hint } : { kind: 'ai', role: d.role, hint: d.hint })) reply({ ok: false, error: 'A setup panel was just shown.' });
        else reply({ ok: true, result: true });
      }
      else if (d.type === 'agentChat') brokerAgentChat(manifest, d).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      // owner = this app runs on its OWNER's computer (host / local), so it may
      // change visibility (setVisibility). A guest view is not the owner.
      else if (d.type === 'info') reply({ ok: true, result: { appId: manifest.appId, name: manifest.name, version: manifest.version, owner: !!(db && db.owner) } });
      // Data from a provider (docs/providers.md "Data providers"): the broker checks the provider's permission list
      // before the provider sees anything; an app that IS a provider reads and edits its own list here.
      else if (d.type === 'data') {
        (d.role === 'provider' ? ownGrants(manifest, mountFileId, d) : brokerData(manifest, d))
          .then((result) => reply({ ok: true, result }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'remote-state') keyReady(manifest).then(() => {
        const RC = GifOS.remoteCtl, k = appKeys.get(manifest);
        reply({ ok: true, result: RC && k ? RC.appState(k, abilityOn(manifest, 'remoteAware')) : { remote: false, reconnecting: false } });
      }, () => reply({ ok: true, result: { remote: false, reconnecting: false } }));
      else if (d.type === 'me') askedIdentity(manifest).then((r) => reply({ ok: true, result: r }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
      else if (d.type === 'room') {
        roomRequest(db, d, manifest).then((result) => reply({ ok: true, result }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'stage') {
        // capabilities.stage: may the app ask the meeting page to move people on or off the stage; nothing outside a meeting
        const no = abilityNo(manifest, 'stage');
        if (no) reply({ ok: false, error: no.message });
        else if (typeof root.__gifosStage !== 'function') reply({ ok: true, result: { on: false } });
        else Promise.resolve().then(() => root.__gifosStage(d.op === 'want' ? 'want' : 'state', { ids: Array.isArray(d.ids) ? d.ids.slice(0, 2).map(String) : [] }))
          .then((result) => reply({ ok: true, result }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'i18n') appCatalogs(files, manifest).then((result) => reply({ ok: true, result }), () => reply({ ok: true, result: { order: ['en'], catalogs: {} } }));
      // The app asking what its link said. Answers once — and only once — the
      // person has confirmed; null if nothing was asked, or if they declined.
      else if (d.type === 'launch') launchGate.then((result) => reply({ ok: true, result }));
      else if (d.type === 'asset') replyAsset(files, mountFileId, manifest, d, (p, t) => { const w = iframe && iframe.contentWindow; if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*', t || []); });
      else if (d.type === 'asset-has') replyAssetHas(files, mountFileId, manifest, d, (p) => { const w = iframe && iframe.contentWindow; if (w) w.postMessage(Object.assign({ ns: 'gifos', type: 'reply', id: d.id }, p), '*'); });
      // A rename is the person's to make. The app proposes, the OS asks — a
      // sheet naming the app and the exact new name — and only a Yes writes
      // it; a No (or a dismissed sheet) answers with the identity unchanged,
      // so the app learns nothing happened. Setting the name you already
      // have needs no sheet. Rate-limited like the setup panels.
      else if (d.type === 'setName') {
        // An app that may not see your name must not learn it by guessing: "already that name" answers without a
        // sheet only for an app that may see it. A Yes is you giving this app your name, so it may see it from then on.
        const want = String(d.name == null ? '' : d.name).trim().slice(0, NAME_MAX());
        const have = identity().name || '';
        const answer = () => appIdentity(manifest).then((r) => reply({ ok: true, result: r }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
        if (want === have && idShared(manifest)) answer();
        else {
          const nowMs = Date.now();
          if (nowMs - setupShownAt < 5000) answer();
          else {
            setupShownAt = nowMs;
            confirmName(manifest, want).then((yes) => { if (yes) { setName(want); setIdShare(manifest, true); } answer(); });
          }
        }
      }
      else if (d.type === 'setAvatar') {
        const url = String(d.url == null ? '' : d.url);
        const cur = identity();
        const have = (cur.avatar && cur.avatar.url) || '';
        const answer = () => appIdentity(manifest).then((r) => reply({ ok: true, result: r }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
        if (url === have && idShared(manifest)) answer();
        else {
          const nowMs = Date.now();
          if (nowMs - setupShownAt < 5000) answer();
          else {
            setupShownAt = nowMs;
            confirmAvatar(manifest, url).then((yes) => {
              if (!yes) { answer(); return; }
              setIdShare(manifest, true);
              if (!url) { store.setAvatar(null); answer(); return; }
              const prep = (root.GifOS && root.GifOS.avatar && root.GifOS.avatar.prepareDataUrl) ? root.GifOS.avatar.prepareDataUrl(url) : Promise.resolve({ ok: false, error: 'Choose a GIF, PNG, JPG, or WebP.' });
              Promise.resolve(prep).then((res) => {
                if (!res || !res.ok) reply({ ok: false, error: (res && res.error) || 'Choose a GIF, PNG, JPG, or WebP.' });
                else { store.setAvatar({ mime: res.mime, hash: res.hash, b64: res.b64 }); answer(); }
              }).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
            });
          }
        }
      }
      // App -> app handoff. Both directions are refused unless the manifest
      // declared this exact kind, and an offer always raises the sheet.
      else if (d.type === 'handoffOffer') brokerHandoffOffer(manifest, db, d).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      else if (d.type === 'handoffTake') brokerHandoffTake(manifest, db, d).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      // Payments, by the ability `pay` (payAsk). Only in a NORMAL app mount — the provider service-mount
      // handler refuses every unknown type, which is exactly the doctrine:
      // a hidden mount has no surface to show a human what they are approving.
      else if (d.type === 'charge') {
        payAsk().then(() => afterLib('payBroker', 'pay')).then((PB) => { if (!PB) throw new Error('Payments are not available on this computer.'); return PB.charge(manifest, originalBytes, d, manifest.name); })
          .then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'entitled') {
        payAsk().then(() => afterLib('payBroker', 'pay')).then((PB) => { if (!PB) throw new Error('Payments are not available on this computer.'); return PB.entitled(manifest, d.sku, originalBytes); })
          .then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'license') {
        payAsk().then(() => afterLib('payBroker', 'pay')).then((PB) => { if (!PB) throw new Error('Payments are not available on this computer.'); return PB.license(manifest, d.sku, originalBytes); })
          .then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'purchases') {
        payAsk().then(() => afterLib('payBroker', 'pay')).then((PB) => { if (!PB) throw new Error('Payments are not available on this computer.'); return PB.purchases(manifest, originalBytes); })
          .then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'rights') {
        // this app's OWN permission namespace: the broker scopes every answer by the app's verified signer + appId
        // (manifest + originalBytes of THIS frame); the app names a word, never another app or a purchase
        appRightsAsk(manifest, originalBytes, d).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
      }
      else if (d.type === 'sys') {
        // The seeded Calendar's own asks (rooms, reminders, opening a meeting), by its capabilities rooms and alarms.
        // Checked again here: the frame can ask, and only the seeded Calendar is answered.
        const bridge = root.GifOS && root.GifOS.calendarBridge;
        const op = String(d.op || '');
        const done = (p) => Promise.resolve(p).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
        if (clockOn && op === 'alarms.set' && abilityOn(manifest, 'alarms')) done(remind.setClock(d.list));
        else if (clockOn && op === 'alarms.rang' && abilityOn(manifest, 'alarms')) done(remind.clockRang());
        else if (!calendarOn || !bridge || !bridge.seededCalendar(calendarFile, manifest)) reply({ ok: false, error: 'This is not available to this app.' });
        else if (op === 'rooms.create' && abilityOn(manifest, 'rooms')) done(bridge.newRoom({ mode: d.mode }));
        else if (op === 'rooms.draft' && abilityOn(manifest, 'rooms')) done(bridge.draft());
        else if (op === 'alarms.set' && abilityOn(manifest, 'alarms')) done(bridge.setAlarms(d.list));
        else if (op === 'open' && abilityOn(manifest, 'rooms')) {
          if (!gestured()) reply({ ok: false, error: 'Opening a meeting needs a tap or click first.' });
          else done(bridge.join(d.link));
        }
        else reply({ ok: false, error: 'Unknown request.' });
      }
      else if (d.type === 'meet') {
        const host = root.GifOS && root.GifOS.meetHost;
        const meetNo = abilityNo(manifest, 'meet');
        if (!host) reply({ ok: false, error: 'Meetings are not available on this page.' });
        else if (meetNo) reply({ ok: false, error: meetNo.message });
        else {
          const op = String(d.op || '');
          const remoteNo = abilityNo(manifest, 'remote');
          host.setRemoteAllowed(!remoteNo);
          host.onApp(iframe.contentWindow);
          // The person can switch Meet or Remote off for THIS app while it runs: its own watcher, gone with the mount,
          // acting only while this app's frame is the meet host's app.
          if (!capWatch && !torn) {
            capWatch = setInterval(() => {
              try {
                if (host.isApp && !host.isApp(iframe.contentWindow)) return;
                host.setRemoteAllowed(abilityOn(manifest, 'remote'));
                if (!abilityOn(manifest, 'meet')) host.leaveAll();
              } catch (e) {}
            }, 1000);
          }
          if (op === 'setControl' && remoteNo) {
            reply({ ok: false, error: remoteNo.message });
          } else {
            const done = (p) => Promise.resolve(p).then((result) => reply({ ok: true, result })).catch((err) => reply({ ok: false, error: String(err && err.message || err) }));
            if (op === 'join') done(host.join({ room: d.room, link: d.link, password: d.password, name: d.name, bot: d.bot !== false, control: !!d.control && !remoteNo, guest: !!d.guest, hb: (d.hb && typeof d.hb.claim === 'string') ? { claim: d.hb.claim } : undefined }));
            else if (op === 'leave') done(host.leave(d.meetingId));
            else if (op === 'startRecording') done(host.startRecording(d.meetingId));
            else if (op === 'stopRecording') done(host.stopRecording(d.meetingId));
            else if (op === 'getRecording') done(host.getRecording(d.meetingId));
            else if (op === 'sendChat') done(host.sendChat(d.meetingId, d.text));
            else if (op === 'transcribe') done(host.setTranscribe(d.meetingId, !!d.on));
            else if (op === 'sendXfer') done(host.sendXfer(d.meetingId, { id: d.xferId, name: d.name, mime: d.mime, bytes: d.bytes }));
            else if (op === 'list') reply({ ok: true, result: host.list() });
            else if (op === 'setControl') { host.setControl(d.meetingId); reply({ ok: true, result: true }); }
            else if (op === 'raiseHand') done(host.raiseHand(d.meetingId, !!d.on));
            else if (op === 'setMic') done((d.on && arrivedApp(manifest) ? askTap(manifest, 'mic') : Promise.resolve()).then(() => host.setMic(d.meetingId, !!d.on)));
            else if (op === 'setCamera') done((d.on && arrivedApp(manifest) ? askTap(manifest, 'camera') : Promise.resolve()).then(() => host.setCamera(d.meetingId, !!d.on, d.blur)));
            else if (op === 'speak') done(host.speak(d.meetingId, { bytes: d.bytes, mime: d.mime, text: d.text, filler: !!d.filler }));
            else if (op === 'stopSpeaking') done(host.stopSpeaking(d.meetingId));
            else if (op === 'thinking') done(host.thinking(d.meetingId, !!d.on));
            else if (op === 'watch') done(host.watch(d.meetingId, !!d.on));
            else if (op === 'meetingState') done(host.meetingState(d.meetingId));
            else if (op === 'snapshot') done(host.snapshot(d.meetingId));
            else if (op === 'rebroadcast') done(d.blob instanceof root.Blob ? host.rebroadcast(d.meetingId, d.blob, { title: d.title, at: d.at }) : Promise.reject(new Error('unplayable: Pass the video as a file.')));
            else if (op === 'stopRebroadcast') done(host.stopRebroadcast(d.meetingId));
            else if (op === 'hostOrder') done(host.hostOrder(d.meetingId));
            else if (op === 'speakers') done(host.speakers(d.meetingId, !!d.on));
            else if (op === 'speakerClips') done(host.speakerClips(d.meetingId));
            else if (op === 'shots') done(host.shots(d.meetingId));
            else if (op === 'hostBot') done(hostBotOp(manifest, d).then((v) => { if (iframe._hbWant) hostWakeArm(manifest, iframe); return v; }));
            else if (op === 'hostWakeReady') { iframe._hbWant = true; hostWakeArm(manifest, iframe); reply({ ok: true, result: true }); }
            else if (op === 'hostedResults' || op === 'hostedDone') done(hostedOp(manifest, op, d));
            else reply({ ok: false, error: 'Unknown meet op.' });
          }
        }
      }
      else if (d.type === 'storage') {
        const est = root.navigator && root.navigator.storage && root.navigator.storage.estimate;
        (est ? root.navigator.storage.estimate() : Promise.resolve({}))
          .then((e) => reply({ ok: true, result: { usage: e.usage || 0, quota: e.quota || 0 } }))
          .catch(() => reply({ ok: true, result: { usage: 0, quota: 0 } }));
      }
    };
    root.addEventListener('message', handler);
    // Hand the chrome (run.html) this app's network policy so it can show the
    // launch acknowledgement and the tab control. Fires for every mount path.
    // The launch request rides along: the sheet is the only thing that can open
    // the gate, and if there is no sheet — a mount with no chrome — the gate
    // CLOSES. Fail shut: an unattended page must not act on a link's say-so.
    const launchReq = asked.length ? {
      asked,
      grant: () => { if (openGate) { openGate(asked.reduce((o, a) => (o[a.key] = a.value, o), {})); openGate = null; } },
      deny: () => { if (openGate) { openGate(null); openGate = null; } },
    } : null;
    if (root.__gifosPermissions) {
      try {
        let sig = null; // the claimed signer, for the sheet's PayPal line; a bad block reads as none
        try { sig = originalBytes && GifOS.sign && GifOS.sign.readSig ? GifOS.sign.readSig(originalBytes) : null; } catch (e) { sig = null; }
        root.__gifosPermissions(policy, manifest, launchReq, {
          signer: sig && sig.type && sig.id ? { type: String(sig.type), id: String(sig.id) } : null,
          // the one gate's answers (abilitySheet). After a yes, an ability a frame is given when it loads loads the app once more.
          abilities: abilitySheet(manifest, policy, () => { if (frameSig() !== framed) remount(true); }),
          pullOptional: function (onStatus) {
            const A = GifOS.assets;
            if (!A) return Promise.reject(new Error('Downloads are not available on this computer.'));
            const cache = A.assetCache(store, mountFileId);
            return A.ensure(files, manifest, onStatus, cache, { optionalOnly: true, parallelHosts: true });
          },
        });
      } catch (e) { if (launchReq) launchReq.deny(); }
    } else if (launchReq) launchReq.deny();
    // Motion sensors are delegated to the sandbox via the iframe allow-policy
    // (the events fire INSIDE the app frame). Camera/mic are NOT delegated —
    // those are captured by the trusted parent and handed back as clips.
    //
    // AUTOPLAY rides along for a mount a LINK asked something of, and only
    // that mount. "Click this link and your computer says the message" has a
    // gesture behind it — the tap that answered the sheet — but it happens in
    // THIS document, and a sandboxed frame is a different one, so without the
    // delegation the app is left asking for a second tap to do the exact thing
    // that was just agreed to. What it buys is sound: an app cannot reach the
    // camera, the microphone, or the network any differently for having it.
    // Set here because a permissions policy is fixed at navigation — after
    // srcdoc lands it is too late, which is why this cannot wait for the yes.
    const grantFrame = () => {
    framed = frameSig();
    const allow = [];
    if (abilityOn(manifest, 'motion')) allow.push('gyroscope', 'accelerometer', 'magnetometer');
    // WebGPU is a Permissions-Policy feature, so a sandboxed (opaque-origin)
    // frame gets navigator.gpu only if the parent delegates it here — same hatch
    // as motion, and fixed at navigation for the same reason. It needs NO CSP
    // relaxation: WebGPU opens no network path (connect-src 'none' still holds),
    // it runs a compute/render pipeline on the device's GPU. The engine still
    // has to reach the sandbox as bytes; capabilities.wasm remains the way in.
    if (abilityOn(manifest, 'gpu')) allow.push('webgpu');
    // FULLSCREEN is half a permissions-policy feature and half a sandbox flag,
    // and a phone game needs BOTH halves (the sandbox half is set below).
    //
    // The policy half: `fullscreen`'s default allowlist is 'self', and this
    // frame's document is srcdoc inside a sandbox with no allow-same-origin, so
    // it has an OPAQUE origin — cross-origin to us by definition, never 'self'.
    // Without this delegation requestFullscreen() rejects with a TypeError
    // ("Permissions check failed") thrown INSIDE the app, where nobody sees it.
    // Note this is the modern spelling: the legacy `allowfullscreen` attribute
    // means exactly `allow="fullscreen"`, and there is no such SANDBOX token —
    // `allow-fullscreen` in a sandbox attribute is an invalid flag Chrome warns
    // about and ignores. It grants a bigger picture and nothing else: no
    // network, no origin, no storage, and the browser keeps its own two guards
    // (a user gesture to enter, Esc to leave).
    //
    // AND THE ALLOWLIST IS `*`, NOT THE DEFAULT. `allow="fullscreen"` means
    // `fullscreen 'src'` — granted to the frame's OWN origin — and this frame's
    // origin is opaque, so on some browsers there is nothing for 'src' to match
    // and the grant silently does not apply. Measured: desktop Chrome accepted
    // the default and Chrome 150 on Android refused it, and the app reported
    // back from the device with `refused:TypeError:Permissions check failed`
    // while document.fullscreenEnabled still read true. `*` removes the origin
    // match from the question. It is not a wider grant in any way that matters:
    // the only document this policy can ever reach is the one app in this frame.
    if (abilityOn(manifest, 'fullscreen')) allow.push('fullscreen *');
    //
    // NO SCREEN-CAPTURE CAPABILITY, AND IT IS NOT AN OVERSIGHT — IT CANNOT BE
    // BUILT THIS WAY. `display-capture` IS a permissions-policy feature, so
    // `allow.push('display-capture *')` looked like the same one-liner that
    // gave apps webgpu and fullscreen, and it delegates cleanly: the attribute
    // lands and the policy check passes. Then getDisplayMedia rejects anyway,
    // with `SecurityError: Invalid security origin` — measured 2026-08-16 in a
    // real app frame, inside a real click, on Chromium 1228. The refusal is
    // the OPAQUE ORIGIN, not the policy: this frame is srcdoc-sandboxed with
    // no allow-same-origin (makeIframe below), which is the property the whole
    // app boundary rests on, and display capture will not run in a document
    // whose origin is opaque. The proof it is the origin and not the policy is
    // that the error CHANGES when the delegation is added — NotAllowedError
    // "disallowed by permissions policy" before, SecurityError after.
    //
    // So screen capture for an app would need either allow-same-origin (never
    // — that is the sandbox) or a BROKER like camera/mic, where the parent
    // captures behind an unfakeable overlay and hands the app the result. That
    // is a real design with a real cost, and nothing has asked for it yet.
    // What we will not ship in the meantime is a checkbox in the Abilities
    // sheet that grants nothing: a permission surface that moves and changes
    // nothing is the one lie it must never tell.
    //
    // The MEETING's screen share is unaffected and unrelated: run.html is a
    // top-level page with a real origin and calls getDisplayMedia itself
    // (docs/media-plane.md). test/browser/e2e-screen-share.js gates both — the
    // meeting share works, and no app can reach the screen however it is
    // declared.
    if (asked.length) allow.push('autoplay');
    try { if (allow.length) iframe.setAttribute('allow', allow.join('; ')); else iframe.removeAttribute('allow'); iframe.setAttribute('sandbox', FRAME_SANDBOX); } catch (e) {}
    // Pointer lock is a SANDBOX flag, not a permissions-policy feature, so it
    // cannot ride in `allow` above: a sandboxed frame is refused outright —
    // "Blocked pointer lock on an element because the element's frame is
    // sandboxed and the 'allow-pointer-lock' permission is not set" — until the
    // token is on the frame itself. Declared in the manifest and revocable in
    // the sheet like motion and WebGPU, and set HERE rather than in
    // makeIframe() for the same reason they are: the sandbox is fixed at
    // navigation, and makeIframe() has no manifest to ask.
    //
    // What it grants is the POINTER, not data: the cursor hides and mousemove
    // reports movementX/Y deltas instead of coordinates. No network, no origin,
    // no storage — connect-src 'none' is untouched. The browser keeps both
    // guards it always had: entering needs a user gesture, and Esc always
    // leaves. A first-person game cannot aim without it; nothing else needs it.
    if (abilityOn(manifest, 'pointer')) sandboxToken(iframe, 'allow-pointer-lock');
    // ORIENTATION LOCK is the second half of capabilities.fullscreen, and it is
    // the half nobody expects, because it is a SANDBOX flag while fullscreen
    // itself is a policy feature. The HTML sandbox sets a "sandboxed
    // orientation lock browsing context flag" unless allow-orientation-lock is
    // present, and with it set screen.orientation.lock('landscape') rejects
    // with a SecurityError — inside the app, unseen, exactly like pointer lock.
    //
    // It rides on `fullscreen` rather than being its own capability because it
    // cannot be used without it: the browser only honours an orientation lock
    // while the document is fullscreen, and releases it on exit. So the two are
    // one ability — "take the whole screen, the way round the game is drawn" —
    // and one checkbox turns off both halves. A phone that cannot do either is
    // a first-person game played through a letterbox.
    if (abilityOn(manifest, 'fullscreen')) sandboxToken(iframe, 'allow-orientation-lock');
    // LINKS is two sandbox flags and nothing else. A sandboxed frame cannot
    // open a tab: without allow-popups, target=_blank and window.open are
    // swallowed, and the tap looks like a dead control. With allow-popups
    // alone the new window INHERITS the sandbox, so Google Maps (or any
    // real page) still cannot run. allow-popups-to-escape-sandbox is the
    // second half — the new tab is a normal browser tab.
    //
    // What it does not grant: no fetch, no origin, no storage, no way to
    // navigate THIS window. connect-src 'none' is untouched; there is no
    // allow-top-navigation / allow-top-navigation-by-user-activation. The
    // app still cannot reach the internet itself. A tap on an <a> is a
    // user gesture, and the browser's popup blocker still applies.
    if (abilityOn(manifest, 'links')) {
      sandboxToken(iframe, 'allow-popups');
      sandboxToken(iframe, 'allow-popups-to-escape-sandbox');
    }
    };
    grantFrame();
    // While the seeded Calendar is open its page keeps listening doors, so messages from contacts arrive.
    if (calendarOn) { try { root.GifOS.calendarBridge.setActive(true); } catch (e) {} }
    if (clockOn) clockShut = remind.clockOpen();
    startFrame(iframe, buildAppHtml(files, manifest, gen, nonce, undefined, calendarOn, clockOn));
    return release;
  }

  // A per-mount secret the shim's unload beacon carries (see mountApp).
  function mountNonce() {
    const b = new Uint8Array(16);
    try { root.crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0; }
    return Array.from(b, (x) => ('0' + x.toString(16)).slice(-2)).join('');
  }

  // What an app frame shows once its bridge has been withdrawn for good.
  const LEFT_FRAME_HTML = '<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;font:14px system-ui,sans-serif;color:#333;background:#fff">This app kept trying to leave its frame, so it was stopped. Close this tab and open the app again.</body>';

  // Add one token to a frame's sandbox, once. Every caller is a capability, so
  // the token must never appear on a frame whose manifest did not ask for it —
  // and adding the same one twice would put a duplicate in the attribute the
  // capability suites read back.
  function sandboxToken(iframe, token) {
    try {
      const sb = iframe.getAttribute('sandbox') || '';
      if (!new RegExp('(^|\\s)' + token + '(\\s|$)').test(sb)) iframe.setAttribute('sandbox', (sb + ' ' + token).trim());
    } catch (e) {}
  }

  const FRAME_SANDBOX = 'allow-scripts allow-forms allow-downloads';
  function makeIframe() {
    const iframe = document.createElement('iframe');
    // allow-downloads lets an app hand the user a file they clicked for (chat
    // attachments, exports). The browser still requires a user gesture, and a
    // download opens no network or data path — bytes can only come from
    // inside the GIF, and saving is the user's own click.
    iframe.setAttribute('sandbox', FRAME_SANDBOX); // isolated: null origin
    iframe.style.cssText = 'width:100%;height:100%;border:0;background:#fff';
    return iframe;
  }

  // An app may read its window's size once, at its first line. A frame just added to the page has no size until the page
  // is laid out, and its code can run before that: lay it out first, so the app starts with its real window.
  function startFrame(iframe, doc) {
    iframe.getBoundingClientRect();
    iframe.srcdoc = doc;
  }

  // ---- connection resilience -------------------------------------------------
  // Phones freeze tabs and kill sockets the instant the user glances away.
  // That must never end a session, and it must not raise alarms either:
  //   up   (green)       — link healthy
  //   soft (light green) — blip, down < SOFT ms; no cause for concern
  //   warn (yellow)      — down but recoverable; we keep retrying
  //   lost (red)         — down past LOST ms; genuinely gone
  // AUTO_TAKEOVER: how long a host must be gone before mirrored clients heal
  // the session themselves. CAND_LEAD: how far ahead of that they gossip
  // candidacies (mirror freshness) to rank who goes first. RANK_STEP: stagger
  // between ranked candidates so backups only claim if the leader stalls.
  // root.GIFOS_CONN lets tests shrink these without waiting out real clocks.
  const CONN = Object.assign(
    { SOFT: 4000, LOST: 60000, PEER_DROP: 120000, TAKEOVER_HINT: 5000, AUTO_TAKEOVER: 25000, CAND_LEAD: 6000, RANK_STEP: 4000 },
    root.GIFOS_CONN || {});
  function gradeOf(downSince) {
    if (!downSince) return 'up';
    const d = Date.now() - downSince;
    return d < CONN.SOFT ? 'soft' : d < CONN.LOST ? 'warn' : 'lost';
  }
  // Structured connection state for the page chrome (the compact pill). The
  // verbose sentence still goes to #status; this event carries the colors.
  function announceConn(detail) {
    root.__gifosConn = detail;
    try { root.dispatchEvent(new CustomEvent('gifos-conn', { detail })); } catch (e) { /* non-DOM */ }
  }

  // ---- shared transport fabric (gifos-net.js) --------------------------------
  // The self-healing relay socket, WebRTC availability, the session Web Lock,
  // and the fragmentation layer all live in GifOS.net now — one implementation
  // for app sessions AND meetings. The relay is the signaling channel; once a
  // DataChannel opens, session traffic flows directly browser-to-browser, with
  // a friend-hop (P1) as the only fallback. Session traffic never rides the
  // relay (it refuses every content verb). No TURN server.
  const steadySocket = net.steadySocket;
  const ICE_SERVERS = net.ICE_SERVERS;
  const hasP2P = net.hasP2P;
  const holdSessionLock = net.holdSessionLock;
  const sendChunked = net.sendChunked;
  const makeDefrag = net.makeDefrag;

  // (attachHost + openHostSocket DELETED — one-runtime step 6: the relay star
  // is gone; app state rides the room mesh lane, owner-signed. docs/one-runtime.md)

  // ---- standalone / host boot ----------------------------------------------
  // launch — the raw `go.<key>=<value>` bag off the opening link, or null. It
  // is only ever passed for a SOLO mount of MY OWN icon (run.html #id=): an app
  // I joined over somebody else's link is their mount, and their URL has no
  // business arming my copy. declaredLaunch() filters it against the manifest.
  // A launch is never a blank pane: statusEl lives in .bar, which the solo
  // chrome hides, so the ONLY place feedback is guaranteed visible is the
  // mount itself. This splash paints immediately, names the app once its
  // record lands, and is replaced the moment the sandbox iframe mounts
  // (bootDecoded clears mountEl). Refusals land here too, or a locked app's
  // "why" is invisible in a solo tab.
  // The app's accent, read straight out of its GIF's global color table (a
  // few hundred bytes at a fixed offset) — no decode, no canvas. Picks the
  // most saturated mid-brightness entry; returns null when there is nothing
  // sensible, and the splash simply stays neutral.
  function paletteAccent(bytes) {
    try {
      if (!bytes || bytes.length < 14 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return null;
      const packed = bytes[10];
      if (!(packed & 0x80)) return null;
      const n = 1 << ((packed & 0x07) + 1);
      let best = null, bestScore = 0;
      for (let i = 0; i < n; i++) {
        const r = bytes[13 + i * 3], g = bytes[14 + i * 3], b = bytes[15 + i * 3];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx < 60 || mx > 245) continue; // near-black/near-white brand nothing
        const score = (mx - mn) * (1 - Math.abs(mx + mn - 255) / 255);
        if (score > bestScore) { bestScore = score; best = [r, g, b]; }
      }
      return best;
    } catch (e) { return null; }
  }

  function launchSplash(mountEl) {
    // An absolute overlay with its own opaque background: the sandbox iframe
    // mounts UNDER it at opacity 0, so the handoff can never flash white
    // (the blank-iframe white void was the top finding of the first blind
    // load critique — a screen that reads as "crashed").
    try { if (getComputedStyle(mountEl).position === 'static') mountEl.style.position = 'relative'; } catch (e) {}
    const wrap = document.createElement('div');
    // Always a DARK stage, whatever the OS theme: every judge of this pane
    // read it as a game's loading screen, and the light-gray-to-black cut
    // when a dark app document took over was the single most jarring frame.
    // A light app simply fades in over the dark stage instead.
    wrap.setAttribute('style',
      'position:absolute;top:0;right:0;bottom:0;left:0;z-index:5;background:#0a0a0f;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'gap:10px;font:15px/1.5 system-ui,sans-serif;color:#8f93a8;text-align:center;padding:0 16px');
    const dot = document.createElement('div');
    dot.setAttribute('style',
      'width:10px;height:10px;border-radius:50%;background:var(--accent,#7b5cff);' +
      // will-change promotes the pulse to the compositor: it keeps beating
      // even while the main thread chews the unpack, which is the whole
      // point of showing it (a frozen "Opening…" reads as a dead tap).
      'will-change:transform,opacity;animation:gifos-launch-pulse 1.1s ease-in-out infinite');
    if (!document.getElementById('gifos-launch-pulse')) {
      const st = document.createElement('style');
      st.id = 'gifos-launch-pulse';
      st.textContent = '@keyframes gifos-launch-pulse{0%,100%{transform:scale(1);opacity:.5}50%{transform:scale(1.6);opacity:1}}';
      document.head.appendChild(st);
    }
    const line = document.createElement('div');
    line.textContent = '';
    RT_READY.then(() => { if (wrap.parentNode && !line.textContent) line.textContent = T('runtime.splash.opening'); });
    const img = document.createElement('img');
    img.setAttribute('style', 'width:96px;height:96px;object-fit:contain;image-rendering:pixelated;border-radius:12px;display:none');
    img.alt = '';
    let artUrl = null;
    wrap.appendChild(img);
    wrap.appendChild(dot);
    wrap.appendChild(line);
    mountEl.innerHTML = '';
    mountEl.appendChild(wrap);
    return {
      say: (m) => { if (wrap.parentNode) line.textContent = m; },
      // The app's own animation IS on-device before anything decodes — the
      // splash shows it (display-only stripped bytes) so the wait is branded
      // by the app from the first second, not by generic OS chrome.
      art: (bytes) => {
        try {
          const shown = gif.stripForDisplay(bytes);
          artUrl = URL.createObjectURL(new Blob([shown], { type: 'image/gif' }));
          img.src = artUrl;
          img.style.display = 'block';
          setTimeout(() => { try { URL.revokeObjectURL(artUrl); } catch (e) {} }, 60000);
        } catch (e) { /* identity is a nicety, never a blocker */ }
      },
      // Once the manifest lands, the wait takes the app's own color: a dark
      // ground tinted with its accent, so the handoff to a dark app document
      // is a dissolve, not a light-to-black cut.
      tint: (accent) => {
        if (!wrap.parentNode || !accent || accent.length < 3) return;
        // deep, near-black tint: dark app documents open over this without a
        // brightness step (the judged seam was brown-dark → near-black)
        const c = (i) => Math.max(0, Math.min(48, Math.round(accent[i] * 0.12)));
        wrap.style.background = 'rgb(' + (c(0) + 6) + ',' + (c(1) + 6) + ',' + (c(2) + 8) + ')';
        wrap.style.color = 'rgb(' + Math.min(255, accent[0] + 60) + ',' + Math.min(255, accent[1] + 60) + ',' + Math.min(255, accent[2] + 60) + ')';
        dot.style.background = 'rgb(' + accent[0] + ',' + accent[1] + ',' + accent[2] + ')';
      },
      gone: () => !wrap.parentNode,
    };
  }

  function boot(mountEl, fileId, statusEl, launch) {
    const setStatus = (m) => { if (statusEl) statusEl.textContent = m; };
    const noop = { save: () => Promise.resolve(null), becomeHost: () => Promise.reject(new Error('nothing running')), help: () => '' };
    const lock = GifOS.lock;
    const splash = launchSplash(mountEl);
    const refuse = (m) => { setStatus(m); splash.say(m); return noop; };
    return Promise.all([store.getFile(fileId), store.allItems(), RT_READY]).then(([rec, all]) => {
      if (!rec) return refuse(T('runtime.status.notFound'));
      const appName = String(rec.name || 'app').replace(/\.gif$/i, '');
      const big = rec.bytes && rec.bytes.length > 2097152;
      splash.say(T('runtime.splash.openingApp', { name: appName, big: big ? 'yes' : 'no', mb: big ? mbText(rec.bytes.length / 1048576, 0) : '' }));
      if (big) {
        splash.art(rec.bytes);
        // The GIF's own global color table is sitting in its first bytes — the
        // app's palette can brand the wait BEFORE anything decodes.
        splash.tint(paletteAccent(rec.bytes));
      }
      const item = lock ? lock.itemOfFile(all, fileId) : null;
      const lockKey = (lock && lock.session.get(fileId)) || null;
      const appBytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
      // "step 1 of 2": a heavy app counts twice (the OS unpacks the archive,
      // then the app carries its own assets in), and an unlabeled second
      // count reads as progress being thrown away — so both counters say
      // which step they are.
      const unpackNote = big ? {
        onProgress: (frac, done, total) => splash.say(T('runtime.splash.unpacking', { name: appName,
          done: mbText(done * 0.75 / 1048576, 1), total: mbText(total * 0.75 / 1048576, 1) })),
      } : undefined;
      // The state's own row answers "is it sealed?" (a sealed state is one row, kept whole); the records are read
      // only when a locked app's clear state has to be opened.
      const rowP = store.appSkeleton ? store.appSkeleton(fileId) : store.getState(fileId);
      return Promise.all([gif.decode(appBytes, unpackNote), rowP]).then(([archive, row]) => {
        const locked = !!(lock && (lock.isLockedItem(item) || lock.isSealed(row)));
        const stP = () => ((row && lock && lock.isSealed(row)) || !(row && row._perRecord) ? Promise.resolve(row) : store.getState(fileId));
        if (locked && !lockKey) {
          return refuse(T('runtime.status.locked'));
        }
        const go = (arch) => {
          if (!lockKey) return bootDecoded(arch, appBytes, rec, null, null);
          const opened = stP().then((st) => ((st && lock.isSealed(st)) ? lock.openState(st, lockKey) : (st && st.collections ? st : { collections: {} })));
          return opened.then((initial) => bootDecoded(arch, appBytes, rec, lockKey, initial || { collections: {} }));
        };
        if (lockKey && archive && lock.isWrappedFiles(archive.files)) {
          return lock.unwrapGif(appBytes, lockKey).then((o) => go({ files: o.files, open: o.bytes }));   // open: the bytes the signer signed
        }
        return go(archive);
      });
    });

    function bootDecoded(archive, appBytes, rec, lockKey, lockState) {
      if (!archive) return refuse(T('runtime.status.notApp'));
      const files = archive.files;
      const manifest = gif.readManifest(archive) || { name: rec.name || 'App' };
      if (manifest.accent) splash.tint(manifest.accent);
      // System apps run as trusted first-party pages, not in the sandbox —
      // live media (camera/mic + WebRTC) is impossible from an opaque origin.
      // Whitelist only; a manifest can't route to arbitrary URLs.
      // (gif.systemPage: the one table, shared with the Home Screen.)
      const target = gif.systemPage(manifest.system, store.dbName);
      if (target) {
        // Reload ONLY when the target is a same-document fragment hop (same
        // path and query, new hash): that hop never re-boots on its own. Any
        // other target is a real navigation, and a reload would race it and
        // re-boot the OLD url — which opens this system app again, forever.
        // That was the Broadcast reload loop on gifos.app (2026-10-08): the
        // host serves run.html as /run, so 'cast.html' from /run#id=… is a
        // DIFFERENT path, yet the old check reloaded on any '#'.
        let hop = false;
        try {
          const to = new URL(target, location.href);
          hop = to.origin === location.origin && to.pathname === location.pathname && to.search === location.search;
        } catch (e) { /* unparsable — a plain navigation */ }
        location.replace(target);
        if (hop && target.indexOf('#') !== -1) location.reload();
        return noop;
      }
      // Header chrome follows this app's manifest (capabilities.header), not a setting.
      try { if (typeof root.__gifosHeaderFromManifest === 'function') root.__gifosHeaderFromManifest(manifest); } catch (e) {}
      document.title = (manifest.name || 'App') + ' — GifOS';

      const hasEntry = !!files[norm(manifest.entry || 'index.html')] || !!files['index.html'];
      const ready = readyMount(manifest, files, archive.open || appBytes, { own: !rec.arrived, fileId, vouched: !!(rec.storeSha || rec.isDefault) });
      const iframe = makeIframe();
      // The splash stays up while the sandbox document parses; the frame fades
      // in on its load event — capped, so a document that never finishes
      // loading still cannot park the splash over a working app forever.
      iframe.style.opacity = '0';
      iframe.style.transition = 'opacity 0.2s linear';
      let revealed = false;
      // The app tells us the moment it has something on screen (clientShim).
      const painted = (e) => {
        if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
        const d = e.data;
        if (!d || d.ns !== 'gifos' || d.type !== 'painted') return;
        reveal();
      };
      const reveal = () => {
        if (revealed) return;
        revealed = true;
        try { window.removeEventListener('message', painted); } catch (e) {}
        // THIS BOOT MAY ALREADY BE OVER. A remount inside the splash window
        // (Invite right after the app opened turns the page into an app room
        // and boots it again) drops this frame and appends its own; this
        // boot's reveal and its 250 ms sweep then fired on the NEW frame's
        // mount and removed everything that was not the OLD frame — the new
        // frame included. The host sat on an empty mount, still the app's
        // owner, with the guests' chips arriving and nowhere to draw them.
        // Measured 2026-10-01 (e2e-irl on a fast box, every run; a slow box
        // reaches Invite after the sweep and never saw it). A boot whose frame
        // is no longer mounted has nothing to reveal and nothing to sweep.
        if (!mountEl.contains(iframe)) return;
        iframe.style.opacity = '1';
        // The splash is an absolute z-5 overlay and the iframe is not
        // positioned at all, so the frame's fade-in happens UNDER it. Until
        // 0.9.13 the splash simply stayed — opaque and taking pointer events —
        // for the 250 ms before its removal, and then cut away. On a fast box
        // that is a live, title-screened game under a pane that EATS the
        // first tap (e2e-battle-city's "a touch reveals the pad" was red
        // every run on the <gpu-box> and green on every slower box). From
        // the moment the app is revealed the app owns the input: the splash
        // goes pointer-transparent NOW and fades out over the same 0.2 s the
        // frame fades in — the dark-stage cross-fade this always meant.
        let n = mountEl.firstChild;
        while (n) {
          if (n !== iframe && n.style) {
            n.style.pointerEvents = 'none';
            n.style.transition = 'opacity 0.2s linear';
            n.style.opacity = '0';
          }
          n = n.nextSibling;
        }
        setTimeout(() => {
          if (!mountEl.contains(iframe)) return;                // superseded since (see above)
          let n = mountEl.firstChild;
          while (n) { const nx = n.nextSibling; if (n !== iframe && n.tagName !== 'IFRAME') mountEl.removeChild(n); n = nx; } // the splash only — never another boot's frame
        }, 250);
      };
      iframe.addEventListener('load', () => { setTimeout(reveal, 400); });
      window.addEventListener('message', painted);
      setTimeout(reveal, 3000);
      let stale = mountEl.firstChild; // drop stale frames from a re-mount; keep the splash
      while (stale) { const nx = stale.nextSibling; if (stale.tagName === 'IFRAME') mountEl.removeChild(stale); stale = nx; }
      mountEl.appendChild(iframe);
      if (!hasEntry) { iframe.srcdoc = buildFolderHtml(files); setStatus(T('runtime.status.folder')); reveal(); return noop; }

      let hostApi = null;
      // When this host is sharing its app over the mesh Stage DATA lane (an
      // app-in-a-meeting), attachStageBus (below) installs a hook here so every
      // authoritative db-change is re-broadcast as an owner-signed frame.
      let stageOnChange = null;
      const emit = (collection) => {
        if (iframe.contentWindow) iframe.contentWindow.postMessage({ ns: 'gifos', type: 'db-change', collection }, '*');
        if (hostApi) hostApi.sendToAll({ t: 'db-change', collection });
        if (stageOnChange) { try { stageOnChange(collection); } catch (e) { /* bus torn down */ } }
      };
      const db = (lockKey && GifOS.lock)
        ? GifOS.lock.makeDb(fileId, lockKey, emit, lockState || { collections: {} })
        : makeLocalDb(fileId, emit);
      const netPolicy = makeNetPolicy(fileId, manifest);
      // gifos.room: this copy owns the app, so its OS runs the session. It reads the saved one, so it starts only once a
      // snapshot GIF's state is in the store (firstRun below): a friend who takes the app over goes on with its seats, line and turn.
      let stateIsIn = null; const stateIn = new Promise((r) => { stateIsIn = r; });
      if (manifest && manifest.room) db.roomP = Promise.all([roomLib(), personKey(manifest), stateIn]).then(([AR, me]) => AR.spec(manifest.room) ? makeRoomHost(manifest, db, AR, me) : null).catch(() => null);

      // ---- invite-link lifetime & resilience ------------------------------
      // The link is a capability: whoever holds it can join live AND pull a
      // full copy of this app's data (their browser mirrors the state to sync,
      // so there is no way to un-share it once seen). Two INDEPENDENT dials let
      // the host tune it — conflated, they made a 1-hour game die at 60 min or
      // freeze on a dead battery:
      //   lifetime — how long the link admits NEW people. 'close' (default) is
      //     a fresh id each open, retired for good when this tab closes or a
      //     new link is minted; '1h'/'24h' stop admitting after that long but
      //     never kick who's already in; 'forever' always admits.
      //   resilient — if the host drops off (close/crash/battery), may a still-
      //     connected guest keep the session going? Off by default (privacy:
      //     it ends with you). On mirrors state to guests for self-healing.
      // 'close' forces resilient off — a link that dies on close can't also be
      // kept alive by someone else. Expiry only shuts the door; it never ends a
      // session in progress.
      function lifetimeToSpec(lt, now) {
        if (lt === '1h') return { keep: 'persist', exp: now + 3600e3 };
        if (lt === '24h') return { keep: 'persist', exp: now + 86400e3 };
        if (lt === 'forever') return { keep: 'persist', exp: 0 };
        return { keep: 'close', exp: 0 }; // default: dies on close / on new link
      }
      function sessionInfo() {
        return store.getState(fileId + '::session').then((s) => {
          const now = Date.now();
          return { active: !!(s && s.keep === 'persist' && (!s.exp || now < s.exp)),
            exp: (s && s.exp) || 0, keep: (s && s.keep) || null, heal: !!(s && s.heal) };
        });
      }
      function endSession(reason) {
        poolDetach(); // the room is gone; a pending claim or answer has nowhere to land
        // No relay session exists to tell (one-runtime step 6), so there is
        // nothing to send: liveHost was never set again after that step and
        // this used to return here every time.
        return Promise.resolve();
      }

      function becomeHost(opts) {
        if (lockKey) {
          return Promise.reject(new Error('This app is passkey-locked. Other devices do not have your passkey, so it cannot be shared live.'));
        }
        opts = opts || {};
        const relay = relayUrl();
        if (!relay) return Promise.reject(new Error('No relay configured (set window.GIFOS_RELAY).'));
        return store.getState(fileId + '::session').then((sess) => {
          const now = Date.now();
          const valid = sess && sess.lsec && sess.keep === 'persist' && (!sess.exp || now < sess.exp);
          if (opts.session && !(valid && sess.sid === opts.session)) opts.lifetime = 'forever';   // the share to resume is not the one stored: a new one
          // Resolve this session's identity — minting a fresh link when asked.
          // Every link carries a LINK SECRET (lsec): the relay-facing token and
          // the E2E key derive from it; the relay never sees it. DEFAULT is an
          // OWNED link: the host slot is additionally gated by a HOST secret
          // only this app holds (never shown, never in the link). Its sid is
          // "<room>.<verifier>" where room labels the app and verifier =
          // SHA-256(host secret). Only 'resilient' (a friend may keep it going)
          // opts OUT into an anyone-owns, self-healing link whose sid derives
          // from lsec too.
          const resolveMint = () => {
            if (opts.lifetime || !valid) {
              const spec = opts.lifetime ? lifetimeToSpec(opts.lifetime, now) : { keep: 'close', exp: 0 };
              const wantHeal = spec.keep === 'persist' && !!opts.resilient;
              const lsec = shortCode();
              if (wantHeal) return Promise.resolve({ sid: 'j' + lsec, lsec, epoch: 0, keep: spec.keep, exp: spec.exp, heal: true, av: null, sec: randHex(32) }); // lane id, not crypto — the room key seals transport (one-runtime); sec: the owner key survives the sharer's reload
              const signed = !!(GifOS.sign && GifOS.sign.readSig && GifOS.sign.readSig(appBytes));
              const shortName = manifest.shortName || manifest.name || manifest.appId || 'app';
              const room = slug(signed ? shortName : shortName + '-anon');
              // The verifier COMMITS TO THE OWNER'S PUBLIC KEY: sec seeds the
              // stage signer's Ed25519 keypair (app-owner createSigner), and
              // av is the 24-hex prefix of SHA-256(raw public key) — the same
              // hash app-owner's makeVerifier binds the first signed frame to.
              // It was SHA-256(sec) before, which nothing could ever match, so
              // every guest trusted whichever status ad named a pk first.
              const sec = randHex(32);
              return appOwnerLib().then((AO) => AO.createSigner(sec)).then((signer) => sha256hexOfBytes(Uint8Array.from(signer.pkHex.match(/../g), (x) => parseInt(x, 16)))).then((h) => {
                const av = h.slice(0, 24);
                return { sid: room + '.' + av, lsec, epoch: 0, keep: spec.keep, exp: spec.exp, heal: false, av: av, sec: sec };
              });
            }
            // Resume the stored link (owned or not) exactly as it was.
            return Promise.resolve({ sid: sess.sid, lsec: sess.lsec, epoch: sess.epoch || 0, keep: sess.keep, exp: sess.exp || 0, heal: !!sess.heal, av: sess.av || null, sec: sess.sec || null });
          };
          return resolveMint().then((m) => Promise.resolve().then(() => {
          // ONE RUNTIME (docs/one-runtime.md step 6): becomeHost is LANELESS —
          // no relay app-session exists anymore, ever. The room's mesh carries
          // the state (attachStageBus below); the relay star, its host slot,
          // epoch race, and deriveJoin are all deleted. The session record
          // still persists (sid names the lane; lsec keeps re-invites stable).
          const sid = m.sid, lsec = m.lsec, epoch = m.epoch, keep = m.keep, exp = m.exp, heal = m.heal, av = m.av, sec = m.sec;
          const joinUrl = buildJoinUrl(sid, lsec, relay);
          return Promise.resolve().then(() => {
            setStatus(T('runtime.status.readyMesh'));

            // ---- MESH Stage DATA lane (attachStageBus) ----------------------
            // run.html calls this after becomeHost when the app is shared INTO
            // a meeting: app-state then rides the meeting's mesh (the sga lane),
            // and this host's OWN relay session (the "second session") is torn
            // down — app-state is no longer duplicated over the relay. The host
            // signs every snap/delta with an owner key; clients verify it.
            const vis = manifest.data || {};
            const leadTargets = leadTargetsOf(manifest);
            const meshLead = { on: false, keys: new Set(leadTargets.map((t) => t.collection + '::' + t.id)) };
            // Visibility filter: strip 'private' records so a guest snapshot
            // carries only what the app chose to share (parallels the relay
            // host's filterStateForGuest).
            const filterForGuests = (s) => {
              if (!s || !s.collections) return { collections: {} };
              const cols = {};
              for (const name of Object.keys(s.collections)) {
                const c = s.collections[name] || {}; const items = c.items || {}; const kept = {};
                for (const id of Object.keys(items)) if (visOf(vis, name, items[id]) !== 'private') kept[id] = items[id];
                cols[name] = { items: kept, seq: c.seq || 0 };
              }
              return { collections: cols };
            };
            let stageBus = null, stageSigner = null, stageUnsub = null;
            // Binary (My Media's photo/video Uint8Array) rides the state RAW:
            // the mesh transport (gifos-net seal/open) already round-trips a
            // typed array losslessly, and canonical() signs it to a stable
            // token — so no {$bin} pre-encode here. Pre-encoding would sign the
            // {$bin} form while the guest verifies the transport-revived typed
            // array — the bad-sig that blanked shared blobs.
            // The LEAD fence rides inside every signed body: the mesh act lane
            // is fire-and-forget (no per-op reply like the relay host's), so a
            // client must refuse a led write LOCALLY — and it may only trust a
            // fence that arrives owner-signed.
            const leadBody = () => ({ on: !!meshLead.on, keys: [...meshLead.keys] });
            // APP BYTES LEFT THE SNAP (2026-08-02, forced by an 8.3MB chess app).
            // The retained snap used to carry the whole app b64 — the owner
            // re-encoded and re-SIGNED ~11MB on every db-change debounce,
            // starving its own main thread (signaling included: a 2-person
            // room's DC took ~40s to form), and every fan re-shipped it. Now
            // the snap carries STATE only (cheap, sign-per-change is fine) and
            // the bytes travel as a separate owner-signed 'app' frame, encoded
            // and signed ONCE, broadcast at startup, then RETAINED on every
            // node it reaches and pulled peer-to-peer by latecomers.
            let appB64 = null, appSeeded = false, appSeedTimer = null;
            // SEED THE APP ONCE, UNPROMPTED — the owner is not a server.
            // This used to run ONLY in reply to a client's 'need-app', i.e.
            // every guest DIALLED THE HOST for the file. That is the star
            // pattern one-runtime deleted everywhere else, left behind here: it
            // makes the owner (typically a phone) an origin server for every
            // guest who ever arrives, so it cannot scale to a large room, and
            // it did not even work at two people — the request rides the stage
            // channel, sgaFan delivers only to peers whose DC is ALREADY open,
            // and a just-seated guest has none. Measured: a guest sent five
            // asks while the owner's ledger read asks=0.
            //
            // Now the bytes are broadcast ONCE and RETAINED on every node they
            // reach (run.html sgaApp), so a latecomer pulls them from whichever
            // PEER already holds them (sga-appreq / sga-app pull-through). The
            // owner seeds itself in the same call and is then just the first
            // seeder — one holder among many.
            const sendAppBytes = () => {
              if (!stageBus || !stageSigner) return Promise.resolve();
              if (!appBytes) return Promise.resolve();
              try {
                if (!appB64) appB64 = gif.b64encode(appBytes); // encode once — the heavy half
              } catch (e) { return Promise.resolve(); }
              // SIGN FRESH: frames carry a monotonic n and the verifier rejects
              // n <= lastN as replay. The signature is also what makes
              // PEER-SERVED bytes safe — a relaying peer passes this frame on
              // verbatim and can carry the app but never forge it.
              return stageSigner.sign(sid, 'app', { app: appB64, name: manifest.name || 'App' })
                .then((f) => { stageBus.send('app', f); appSeeded = true; })
                .catch(() => {});
            };
            // FIRE-AND-FORGET, never in the attach promise. b64encode is a
            // SYNCHRONOUS multi-megabyte call: when the seed sat inside
            // `sendSnap().then(sendAppBytes)` a throw there rejected
            // attachStageBus, the owner's whole setup aborted, and every guest
            // then saw nothing at all — no snap, no app. Retry on a slow drum
            // until it is actually out, so one bad moment cannot leave the room
            // without bytes.
            const seedApp = () => {
              if (appSeeded) return;
              Promise.resolve().then(() => sendAppBytes()).catch(() => {});
            };
            // THE PUMP (app-owner createStagePump) owns what leaves and when:
            // the full-state snap (retained, for latecomers) and, per change,
            // a delta of only the records that changed, coalesced to one batch
            // per quarter second. It used to sign and flood the FULL state 40 ms
            // after every write: with every guest writing a heartbeat that was
            // O(N) full states a second, flooded to every page.
            let stagePump = null;
            const signSend = (kind, body) => stageSigner.sign(sid, kind, body).then((f) => stageBus.send(kind, f));
            const pumpEmit = (kind, x) => {
              if (!stageBus || !stageSigner) return Promise.resolve();
              if (kind === 'snap') return signSend('snap', { name: manifest.name || 'App', state: x, lead: leadBody() });
              if (kind === 'full') return signSend('delta', { state: x, lead: leadBody() });
              return signSend('delta', { collection: x.collection, items: x.items, lead: leadBody() });
            };
            const sendSnap = () => {
              if (!stageBus || !stageSigner || !stagePump) return Promise.resolve();
              return stagePump.snap();
            };
            // A full-state delta, at once: the lead fence changed (setLead).
            const sendDelta = () => {
              if (!stageBus || !stageSigner || !stagePump) return Promise.resolve();
              return stagePump.full();
            };
            // A client op-PROPOSAL: validate exactly as the relay host would
            // (leadership fence + collection visibility), then apply to the
            // authoritative store. The resulting owner-signed delta is what the
            // room adopts — a non-owner can propose but never author state.
            const onAct = (op) => {
              if (op && op.op === 'room') { if (db.roomP) db.roomP.then((rh) => { if (rh) rh.remote(op.f); }, () => {}); return; }
              if (!op || (op.op !== 'put' && op.op !== 'delete')) return;
              if (store.badCollectionName(op.collection)) return;
              if (op.collection === ROOM_COL || roomMoves(manifest).indexOf(op.collection) >= 0) return; // the session and the moves go through the room
              // op.value already carries real Uint8Array bytes — the transport
              // revived them; no {$bin} decode needed.
              const targetId = op.op === 'put' ? (op.value && op.value.id) : op.key;
              if (!guestRecordIdOk(targetId) || (op.op === 'delete' && targetId == null)) return;   // refused at the trust boundary
              if (meshLead.on && targetId != null && meshLead.keys.has(op.collection + '::' + targetId)) return;
              const storedP = (targetId != null) ? db.op('get', op.collection, targetId) : Promise.resolve(null);
              storedP.then((stored) => {
                const eff = stored ? visOf(vis, op.collection, stored) : collVis(vis, op.collection);
                if (eff !== 'read-write') return; // read-only / private: refuse
                if (op.op === 'put') {
                  let value = op.value;
                  if (value && typeof value === 'object') { value = safeRecord(value); delete value._vis; if (stored && VIS[stored._vis]) value._vis = stored._vis; }
                  return db.op('put', op.collection, null, value); // emit() re-broadcasts a signed frame
                }
                return db.op('delete', op.collection, op.key);
              }).catch(() => {});
            };
            const attachStageBus = (bus) => {
              if (!bus || typeof bus.send !== 'function' || typeof bus.subscribe !== 'function') return Promise.reject(new Error('bad stage bus'));
              return appOwnerLib().then((AO) => AO.createSigner(sec || undefined).then((signer) => {
                stageSigner = signer; stageBus = bus;
                if (db.roomP) db.roomP.then((rh) => { if (rh) rh.bind(sid); }, () => {});
                stagePump = AO.createStagePump({ state: () => db.getFullState().then(filterForGuests), emit: pumpEmit });
                // The pool rides the same lane, UNSIGNED and by design: any peer
                // may answer, and what it answers is content addressed by URL —
                // an owner signature would say only that the owner relayed it,
                // which is not a fact worth the owner's main thread. What that
                // costs is stated plainly in the permission sheet: a pooled
                // answer comes from a peer, not from the site.
                if (poolHosts(manifest).length && abilityOn(manifest, 'pool')) poolAttach(bus, bus.self);
                stageUnsub = bus.subscribe((m) => {
                  if (!m) return;
                  if (m.kind === 'act') onAct(m.d);
                  else if (m.kind === 'pool') poolOnFrame(m.d);
                });
                // Every change: the pump sends the changed records (a lone change
                // at once, a busy lane once per quarter second) and refreshes the retained
                // snap on a slower drum.
                stageOnChange = (collection) => { stagePump.change(collection); };
                announceConn({ mode: 'host', counts: { up: 0, soft: 0, warn: 0 }, total: 0, p2p: 0, self: 'up' });
                setStatus(T('runtime.status.liveMesh'));
                seedApp();                       // fire-and-forget; retried by the drum below
                if (!appSeedTimer) appSeedTimer = setInterval(() => {
                  if (appSeeded) { clearInterval(appSeedTimer); appSeedTimer = null; return; }
                  seedApp();
                }, 3000);
                return sendSnap().then(() => ({ pk: signer.pkHex }));
              }));
            };
            const setLead = (on) => { meshLead.on = !!on; try { hostApi.setLead(on); } catch (e) {} if (stageBus) sendDelta(); return Promise.resolve(); };

            return store.setState(fileId + '::session', { sid, lsec, relay, epoch, keep, exp, heal, av, sec }).then(() => {
              // capabilities.multiplayer defaults on. An explicit false still
              // mints this session (the meeting can show the app) but does
              // not hand out the Stage DATA lane: no owner-signed state and
              // no act lane. run.html reads attachStageBus to set mesh.
              const share = multiplayerOn(manifest);
              const hosted = {
                shareUrl: joinUrl, keep, exp, heal, owned: !!av,
                // How many records this app declares as leadable. A view-only
                // app offers no communal switch, because nothing syncs.
                leadCount: share ? leadTargets.length : 0,
                setLead: setLead,
              };
              if (share) hosted.attachStageBus = attachStageBus;
              return hosted;
            });
          });
          })); // resolveMint().then(…) — laneless
        });
      }

      // First run of a snapshot GIF: hydrate the icon's DB from embedded state.
      // A locked launch already unwrapped private data into makeDb; do not
      // import leftover clear .state (there should not be any), nor read anything.
      const firstRun = (lockKey || !files['.state/db.json']) ? Promise.resolve(false) : (db.isEmpty ? db.isEmpty() : db.load().then(isEmptyState));
      return firstRun.then((empty) => {
        if (empty) {
          try {
            const embedded = store.unpackJSON(gif.bytesToText(files['.state/db.json']));
            if (embedded && embedded.collections) return db.import(embedded);
          } catch (e) { /* corrupt embedded state — start fresh */ }
        }
      }).then(() => stateIsIn(), (e) => { stateIsIn(); throw e; }).then(() => netPolicy.load()).then(() => {
        // Install-time assets backfill (gifos-assets.js): a store install
        // cached these already; a hand-dropped GIF, a ?run= link or a shared
        // SLIM GIF fetches its pinned downloads on first run here into the
        // computer's asset store. SOFT on failure — the app still mounts
        // (offline it can at least explain itself); its gifos.assets() calls
        // name the fix.
        const A = GifOS.assets;
        if (!A) return;
        const cache = A.assetCache(store, fileId);
        return A.missing(files, manifest, cache, { requiredOnly: true }).then((need) => {
          if (!need.length) return null;
          // This wait is minutes, not moments (vocal-remover pins 120 MB of
          // model weights), and statusEl is the MEETING bar's status line —
          // which body.solo-app hides. So the one entry every desktop launch
          // goes through (run.html#id=) watched a BLANK pane while the OS
          // downloaded weights into a hidden element; the meeting-host boot
          // passes no statusEl at all and was silent by construction. The
          // busy pill is the surface built for exactly this shape of work —
          // the OS doing heavy, measured work on an app's behalf — so the
          // backfill drives it too, with ensure()'s own honest fraction.
          // (Held back 600 ms like every pill, so a small asset never flashes.)
          busyStart(manifest.name || T('runtime.thisApp'));
          busyNote(T('runtime.busy.oneTime'), null);
          return A.ensure(files, manifest, (s, frac) => { setStatus(s); busyNote(s, frac); }, cache, { requiredOnly: true })
            .then(() => busyEnd(), (e) => {
              // The app still mounts (SOFT), but the person must SEE why it is
              // about to open degraded — hold the pill long enough to read.
              const msg = T('runtime.busy.dataFailed', { msg: e && e.message || e });
              setStatus(msg); busyNote(msg, null);
              setTimeout(busyEnd, 8000);
            });
        });
      }).then(() => ready).then(() => Promise.resolve(db.getFullState())).then((connectState) => {
        // Snapshot the state AT LOAD once, so the corner app-GIF and a
        // "data at connect time" steal share the same (memoized) bytes.
        const stealCtx = { connectState: connectState, cache: { bytes: null } };
        const unmount = mountApp(iframe, files, manifest, db, appBytes, netPolicy, fileId, launch, rec);
        if (root.__gifosOnApp) root.__gifosOnApp(appBytes, manifest);
        announceConn({ mode: 'local' });
        setStatus(T('runtime.status.running'));
        return {
          save: () => downloadSnapshot(appBytes, files, manifest, db, fileId),
          steal: (opts) => stealApp(appBytes, files, manifest, db, stealCtx, Object.assign({}, opts, { arrived: rec.arrived })),
          becomeHost, sessionInfo, endSession,
          stop: () => { try { unmount(); } catch (e) {} },
          // OS Help: markdown from help.md (or manifest.help) inside the GIF.
          help: () => (GifOS.help && GifOS.help.read) ? GifOS.help.read(files, manifest) : '',
          // Credits: credits.json + manifest name/version from the same sealed bytes.
          credits: () => (GifOS.help && GifOS.help.readCredits) ? GifOS.help.readCredits(files, manifest) : null,
        };
      });
    }
  }

  // (bootClient DELETED — one-runtime step 6: clients mount from the room's
  // owner-signed lane via bootClientBus; the relay star and AUTO_TAKEOVER are gone.)

  // (pullMirrorState / breakMirror / bootMirror DELETED — one-runtime step 6:
  // mirrors were the star's resume story; a ROOM is the resume story now — the
  // link rejoins the room, and Save/Steal snapshots cover offline copies.)

  // ---- client boot over the mesh Stage DATA lane (no relay session) ---------
  // The mesh-native counterpart to bootClient: instead of joining a second
  // relay session, the client renders the shared app from the meeting's own
  // sga lane. It VERIFIES every frame's owner signature (site/js/app-owner.js),
  // rejecting anything unsigned / impostor-signed / tampered, and sends the
  // user's writes back as `act` PROPOSALS the owner validates and re-signs.
  // run.html calls this (mountClientApp) when the shared app advertises mesh
  // and this runtime exposes bootClientBus.
  //   params = { s: <sid namespace>, send(kind,d), subscribe(cb)->unsub }
  // mountEl null: a participant with no screen takes part in the app through its data alone (the same mirror, writes
  // and gifos.room requests, no app frame); the returned control then carries db, room(request) and manifest().
  function bootClientBus(mountEl, params, statusEl, hooks) {
    hooks = hooks || {};
    const sid = params && params.s;
    const send = params && params.send;
    const subscribe = params && params.subscribe;
    if (!sid || typeof send !== 'function' || typeof subscribe !== 'function') return Promise.reject(new Error('bad stage bus params'));
    const setStatus = (m) => { if (statusEl) statusEl.textContent = m; };
    let iframe = null, filesRef = null, manifestRef = null, appBytes = null, mounted = false, unmountApp = null;
    let mirror = { collections: {} };
    let dataVis = {};
    const localCols = new Map(); // private collections stay in this tab (never proposed), over a reload too (openGuestMem)
    let guestMem = null;
    const localOf = (c) => { let m = localCols.get(c); if (!m) { m = new Map(); localCols.set(c, m); } return m; };
    const isPrivate = (c) => collVis(dataVis, c) === 'private';
    let roomC = null; // gifos.room: the guest side, once the app's manifest is known
    const notify = (collection) => {
      if (iframe && iframe.contentWindow) iframe.contentWindow.postMessage({ ns: 'gifos', type: 'db-change', collection: collection || '*' }, '*');
      if (roomC && (!collection || collection === '*' || collection === ROOM_COL)) roomC.changed();
    };
    const itemsOf = (c) => (c && mirror.collections[c] && mirror.collections[c].items) || {};

    return appOwnerLib().then((AO) => {
      const ver = AO.makeVerifier(sid, (params && params.pk) || null);
      // Binary rides raw: the transport revives typed arrays losslessly, so the
      // verified body already holds real Uint8Array bytes — assign it straight
      // into the mirror (a JSON re-clone would mangle the blob into a
      // numeric-key object and break My Media's shared video).
      // The owner-signed LEAD fence (see leadBody in the host): while on, a
      // write to a fenced (collection,id) is refused HERE — the mesh act lane
      // has no per-op host reply, so the honest refusal must be local. The
      // host's own onAct fence stays authoritative against dishonest clients.
      let leadState = { on: false, keys: new Set() };
      let frozen = false; // owner away (one-runtime): shared writes refuse honestly
      // ACT RETRY-UNTIL-ECHO (2026-08-02, found by a dropped chess move): the
      // act lane is fire-and-forget over DCs, and a DC hiccup silently ate a
      // guest's move. A pending act re-sends every 3s until the owner's
      // canonical echo reflects it (or ~4 tries — then the next snap honestly
      // reverts the optimistic apply). Puts/deletes are idempotent, so a
      // false-negative echo check only costs a harmless duplicate.
      // …AND THE TRIES ONLY COUNT ONCE THE OWNER HAS BEEN HEARD (2026-09-05,
      // found by Same Brain's third chip never appearing on a loaded gate
      // box): an app writes its player row the moment it boots, and its
      // mesh seat and data channel to the owner can take longer than four
      // tries to come up. Four sends into the dark gave up in ~15 s and the
      // row was gone for good — the app never re-sends it. A try is a send
      // the owner could have answered: before the first owner-signed frame
      // arrives, a pending act is re-sent every 3 s and its tries stay at 0.
      // …AND FOUR TRIES WAS TOO FEW EVEN THEN. The first owner frame is the
      // snap that mounted the app, and it can arrive over the relay while the
      // guest's mesh seat is still WIRING — a seat has been measured still
      // wiring at 26 s (e2e-pipe-mesh's header) — so four sends at 3 s can
      // all leave before there is a path to answer them. With the owner heard
      // and four tries spent, e2e-irl's third chip still went red on its
      // first attempt (0.9.15 gate). A put is idempotent and a few bytes:
      // forty tries — two minutes at 3 s — costs nothing and outlasts any
      // wiring; the honest revert on the next snap still stands after that.
      const ACT_TRIES = 40;
      let ownerHeard = false;
      const pendingActs = new Map(); // col\x00id -> { d, at, tries, base, want } (pend below)
      const actKey = (c, id) => c + '\x00' + id;
      // THE ECHO IS READ FROM THE OWNER'S WORD, NEVER FROM THE MIRROR. The mirror
      // also holds this tab's optimistic writes, so a write read back from it is
      // always "echoed": an act lost on the lane was dropped from the pending set
      // on the first sweep and never sent again, and the next owner frame then
      // erased the row for good (a player missing from a game lobby, a vote that
      // never counted). canon is the last owner-signed state alone; its records are
      // shared with the mirror by reference (a local write replaces a record, it
      // never edits one), so keeping it costs one map per collection.
      let canon = { collections: {} };
      const canonOf = (st) => {
        const out = { collections: {} };
        const cs = (st && st.collections) || {};
        for (const c of Object.keys(cs)) out.collections[c] = { items: Object.assign({}, (cs[c] && cs[c].items) || {}), seq: (cs[c] && cs[c].seq) || 0 };
        return out;
      };
      const canonJson = (c, id) => {
        const items = (canon.collections[c] || {}).items || {};
        if (!Object.prototype.hasOwnProperty.call(items, id)) return undefined;
        try { return JSON.stringify(items[id]); } catch (e) { return '?'; }
      };
      // A pending act is done when the owner's state shows it, or when the owner's
      // record has moved on since the act was sent (a later write was adopted:
      // sending ours again would undo it).
      const pend = (d, id) => ({ d: d, at: Date.now(), tries: 0, base: canonJson(d.collection, id), want: d.op === 'put' ? (() => { try { return JSON.stringify(d.value); } catch (e) { return '?'; } })() : undefined });
      const echoSatisfied = (p) => {
        const id = p.d.op === 'delete' ? p.d.key : p.d.value && p.d.value.id;
        const now = canonJson(p.d.collection, id);
        if (p.d.op === 'delete' ? now === undefined : now === p.want) return true;
        return now !== p.base;
      };
      // settled(collection, id) answers an app that wants to SHOW a write's fate (the chat's clock, check and
      // retry mark): true when the owner's word holds it (or moved past it), false when the retries ran out.
      // put() itself still resolves at the optimistic apply, so no app waits on the owner to boot.
      const settleWait = new Map(); // col\x00id -> [resolve]
      const settle = (k, ok) => { const w = settleWait.get(k); if (w) { settleWait.delete(k); for (const f of w) f(ok); } };
      const reconcilePending = () => { for (const [k, p] of pendingActs) if (echoSatisfied(p)) { pendingActs.delete(k); settle(k, true); } };
      const actSweep = setInterval(() => {
        if (frozen) return;
        const now = Date.now();
        for (const [k, p] of pendingActs) {
          if (echoSatisfied(p)) { pendingActs.delete(k); settle(k, true); continue; }
          if (now - p.at < 3000) continue;
          if (ownerHeard && ++p.tries > ACT_TRIES) { pendingActs.delete(k); settle(k, false); continue; }
          p.at = now;
          try { send('act', p.d); } catch (e) {}
        }
      }, 1500);
      const takeLead = (b) => { if (b && b.lead) leadState = { on: !!b.lead.on, keys: new Set(Array.isArray(b.lead.keys) ? b.lead.keys.map(String) : []) }; };
      const fenced = (collection, id) => leadState.on && id != null && leadState.keys.has(collection + '::' + id);

      // Reads: from the owner-verified mirror. Writes: an optimistic local apply
      // (so the app sees its own change at once) PLUS an `act` proposal to the
      // owner, whose next owner-signed frame is the canonical truth.
      const db = {
        owner: false,
        getFullState() { return Promise.resolve(mirror); },
        op(op, collection, key, value) {
          if (op === 'dump') return Promise.resolve(mirror);
          const priv = collection && isPrivate(collection);
          // The owner-verified mirror only ever holds records the host SHARED
          // (it stripped private ones), so it is always safe to read — even for
          // a collection whose DEFAULT is private but into which the host opted
          // a few records (read-only), which is exactly how My Media shares one
          // video. Read the mirror first; for a private-default collection also
          // merge this tab's own local writes (mirrors the relay guest).
          if (op === 'get') {
            if (priv) { const loc = localOf(collection); if (loc.has(key)) return Promise.resolve(loc.get(key)); }
            return Promise.resolve(itemsOf(collection)[key] || null);
          }
          if (op === 'getAll') {
            const shared = Object.values(itemsOf(collection));
            if (!priv) return Promise.resolve(shared);
            const seen = new Set(shared.map((r) => r && r.id));
            const out = shared.slice();
            for (const rec of localOf(collection).values()) if (!seen.has(rec.id)) out.push(rec);
            return Promise.resolve(out);
          }
          if (op === 'put') {
            const rec = safeRecord(value); if (rec.id == null) rec.id = AO.newRecordId(collection); delete rec._vis;
            if (priv) { localOf(collection).set(rec.id, rec); if (guestMem) guestMem.put(collection, rec.id); notify(collection); return Promise.resolve(rec); }
            // Honest local refusal, mirroring what the host would do to the act
            // anyway (read-only visibility / the signed lead fence) — otherwise
            // the optimistic apply would show a write the room never adopts.
            if (frozen) return Promise.reject(new Error('the app is paused — its owner is away'));
            const stored = itemsOf(collection)[rec.id];
            const eff = stored ? visOf(dataVis, collection, stored) : collVis(dataVis, collection);
            if (eff !== 'read-write') return Promise.reject(new Error('read-only for guests'));
            if (fenced(collection, rec.id)) return Promise.reject(new Error('the leader is driving this record'));
            if (store.badCollectionName(collection)) return Promise.reject(new Error('bad collection name'));
            const c = mirror.collections[collection] || (mirror.collections[collection] = { items: {}, seq: 0 });
            c.items[rec.id] = rec; notify(collection);
            const d = { op: 'put', collection: collection, value: rec };
            pendingActs.set(actKey(collection, rec.id), pend(d, rec.id));
            try { send('act', d); } catch (e) {}
            return Promise.resolve({ id: rec.id });
          }
          if (op === 'delete') {
            if (priv) { localOf(collection).delete(key); if (guestMem) guestMem.del(collection, key); notify(collection); return Promise.resolve(true); }
            if (frozen) return Promise.reject(new Error('the app is paused — its owner is away'));
            const stored0 = itemsOf(collection)[key];
            const eff0 = stored0 ? visOf(dataVis, collection, stored0) : collVis(dataVis, collection);
            if (eff0 !== 'read-write') return Promise.reject(new Error('read-only for guests'));
            if (fenced(collection, key)) return Promise.reject(new Error('the leader is driving this record'));
            const c = mirror.collections[collection]; if (c && c.items) delete c.items[key]; notify(collection);
            const dd = { op: 'delete', collection: collection, key: key };
            pendingActs.set(actKey(collection, key), pend(dd, key));
            try { send('act', dd); } catch (e) {}
            return Promise.resolve(true);
          }
          if (op === 'setVisibility') return Promise.reject(new Error('the app owner controls visibility'));
          if (op === 'settled') {
            const k = actKey(collection, key);
            if (!pendingActs.has(k)) return Promise.resolve(true);
            return new Promise((res) => { (settleWait.get(k) || settleWait.set(k, []).get(k)).push(res); });
          }
          return Promise.resolve(null);
        },
      };

      let stopped = false;
      const mount = () => {
        if (mounted) return; mounted = true;
        trace('mounted');
        // Pool AFTER the manifest lands — capabilities.pool is the app's own
        // declaration, and until the bytes arrive this client does not know
        // what app it is running, let alone what it is allowed to share.
        if (mountEl && poolHosts(manifestRef).length) poolAttach({ send: send }, params.self, () => abilityOn(manifestRef, 'pool'));
        if (mountEl) { iframe = makeIframe(); mountEl.innerHTML = ''; mountEl.appendChild(iframe); }
        if (manifestRef && manifestRef.room) db.roomP = Promise.all([roomLib(), personKey(manifestRef)]).then(([AR, me]) => {
          if (!AR.spec(manifestRef.room)) return null;
          roomC = makeRoomClient(manifestRef, AR, me, send, sid, () => itemsOf(ROOM_COL).session || null, !mountEl);
          return roomC;
        }).catch(() => null);
        if (mountEl) unmountApp = mountApp(iframe, filesRef, manifestRef, db, appBytes, makeNetPolicy(null, manifestRef));
        // with no app frame, this person is in the app's roster from the mount (an app frame's gifos.people() does it)
        else personKey(manifestRef).then((me) => roomRoster(me, manifestRef)).catch(() => {});
        if (root.__gifosOnApp) root.__gifosOnApp(appBytes, manifestRef);
        notify('*');
      };

      // The app BYTES arrive as their own owner-signed 'app' frame, once, on
      // request — never inside the retained snap (an 8.3MB chess app re-signed
      // per keystroke starved the owner's signaling; see attachStageBus). Ask
      // on a slow drum until mounted: the first ask may fire before any DC is
      // wired and vanish; a later one lands.
      // NO DIRECT DIAL TO THE HOST — the last star-shaped edge, now gone.
      // There used to be an askApp() drum here sending 'need-app' to the owner
      // until the bytes came back. It could never help the guests that needed
      // it: the request rides the same stage channel as everything else, so a
      // guest with no open DataChannel had its asks dropped silently (measured:
      // five asks sent, owner ledger asks=0), while a guest WITH a channel
      // would be served by the mesh anyway.
      //
      // The app bytes are retained on every node that holds them and pulled
      // peer-to-peer (run.html: sga-appreq / sga-app, mirroring the retained
      // snap's pull-through, re-driven the instant a channel opens). Mounting
      // therefore needs nothing from the owner specifically — this subscriber
      // just waits for the frame to arrive from ANY peer, which is the only
      // shape that scales past a handful of guests.
      // JOIN TIMELINE. The end-to-end "guest sees the app" number cannot say
      // WHICH leg was slow, and the legs are different bugs: no snap means mesh
      // /DC establishment, a snap with no app frame means the bytes path.
      const joinT0 = Date.now();
      const joinTrace = [];
      const trace = (ev, extra) => {
        try {
          joinTrace.push(Object.assign({ ms: Date.now() - joinT0, ev }, extra || {}));
          root.__appJoinTrace = joinTrace;
        } catch (e) {}
      };
      const mountFromB64 = (b64, name) => {
        if (mounted || !b64) return Promise.resolve();
        trace('app-frame', { kb: Math.round((b64.length || 0) / 1024) });
        appBytes = gif.b64decode(b64);
        return gif.decode(appBytes).then((archive) => {
          if (!archive) { setStatus(T('runtime.status.badMesh')); try { console.error('[bootClientBus] app frame DECODE failed (bytes ' + (appBytes ? appBytes.length : 0) + ')'); } catch (e2) {} appBytes = null; return; }
          filesRef = archive.files; manifestRef = gif.readManifest(archive) || { name: name || 'App' };
          dataVis = manifestRef.data || {};
          if (mountEl && typeof document !== 'undefined') document.title = (manifestRef.name || 'App') + ' — GifOS (mesh)';
          // a guest: the abilities wait for this person's yes (a participant with no screen runs no app frame)
          // and what this person kept in it before a reload is there before the app asks
          const kept = params.mem ? appCodeId(manifestRef, filesRef).then((code) => { if (!stopped && !guestMem && !code.startsWith('code:?')) guestMem = openGuestMem(params.mem, code, localCols, localOf); }).catch(() => {}) : null;
          return Promise.all([mountEl ? readyMount(manifestRef, filesRef, appBytes, { own: false, guest: true }) : null, kept]).then(() => { if (!stopped) mount(); });
        });
      };
      // "As I joined": the first FULL state this client ever adopted, kept
      // aside so a steal can take the room as it stood when you walked in —
      // the third of the three steal choices. structuredClone, not JSON: the
      // mirror can carry real Uint8Array blobs (My Media's video).
      let connectState = null;
      const captureConnect = () => {
        if (connectState) return;
        try { connectState = structuredClone(mirror); }
        catch (e) { try { connectState = JSON.parse(JSON.stringify(mirror)); } catch (e2) {} }
      };
      const onSnap = (body) => {
        trace('snap');
        // The mirror is this client's WORKING copy, never the retained frame's
        // body: optimistic writes land in the mirror in place, and the retained
        // frame is re-served to the next joiner under the owner's signature.
        if (body && body.state && body.state.collections) { mirror = AO.deepCopy(body.state); canon = canonOf(mirror); captureConnect(); reconcilePending(); }
        if (!mounted && body && body.app) return mountFromB64(body.app, body.name); // legacy in-snap bytes
        notify('*');
      };

      const unsub = subscribe((m) => {
        if (!m || m.kind === 'act') return; // client->owner direction
        // The pool lane is peer-to-peer and UNSIGNED — it must be handled
        // BEFORE the owner verifier, which exists to make canonical STATE
        // unforgeable and would (correctly) reject every pool frame. A pooled
        // answer makes no claim to authority: it is a cache entry addressed by
        // its URL, offered by whoever has it.
        if (m.kind === 'pool') { poolOnFrame(m.d); return; }
        Promise.resolve(ver.verify(m.d)).then((r) => {
          if (!r.ok) { try { console.error('[bootClientBus] frame REJECTED kind=' + (m.kind || '?') + ' reason=' + (r && r.reason || '?')); } catch (e2) {} return; } // unsigned / impostor / tampered — NEVER canonical
          ownerHeard = true; // a verified owner frame: from here on, a try is a real try
          takeLead(r.body); // the signed lead fence rides every canonical frame
          if (r.kind === 'app') return mountFromB64(r.body && r.body.app, r.body && r.body.name);
          if (r.kind === 'snap') return onSnap(r.body);
          if (r.kind === 'delta') {
            if (r.body && r.body.state && r.body.state.collections) { mirror = AO.deepCopy(r.body.state); canon = canonOf(mirror); captureConnect(); notify('*'); }
            else if (r.body && r.body.collection && r.body.items) { AO.applyDelta(mirror, r.body); AO.applyDelta(canon, r.body); notify(r.body.collection); }
            reconcilePending();
          }
        }).catch(() => {});
      });

      setStatus(T('runtime.status.connected'));
      return {
        stop: () => { stopped = true; try { unsub && unsub(); } catch (e) {} clearInterval(actSweep); if (guestMem) { guestMem.close(); guestMem = null; } if (unmountApp) { try { unmountApp(); } catch (e) {} unmountApp = null; } if (roomC) { roomC.stop(); roomC = null; } for (const k of [...pendingActs.keys()]) settle(k, false); pendingActs.clear(); poolDetach(); },
        // ONE RUNTIME (docs/one-runtime.md): the client's mirror is the room's
        // survival story. snapshot() packs app bytes + the owner-verified
        // mirror into a snapshot GIF — the successor adopts it (resilient
        // rooms) or anyone saves a copy. setFrozen(true) makes shared-
        // collection writes refuse honestly while the owner is away (an
        // optimistic apply the room can never adopt is a lie, not a write).
        snapshot: (opts) => (appBytes && filesRef && manifestRef)
          ? (opts && opts.clean ? stripState(appBytes, filesRef) : packSnapshot(appBytes, filesRef, manifestRef, mirror))
          : Promise.reject(new Error('app not loaded yet')),
        // Steal from a client mount, filed into this desktop's Stolen Apps —
        // same folder, same ritual. opts.data chooses WHICH copy — the same
        // three the engine has always had (stealApp), restored to the person:
        //   'current' (default) — app + the owner-verified mirror, data and all
        //   'connect'           — app + the room as it stood WHEN YOU JOINED
        //   'none'              — a clean copy: the app alone, nothing shared
        stealToDesktop: (opts) => {
          if (!(appBytes && manifestRef)) return Promise.reject(new Error('app not loaded yet'));
          const dmode = (opts && opts.data) || 'current';
          const clean = dmode === 'none';
          const state = clean ? null
            : dmode === 'connect' ? (connectState || mirror)   // joined pre-snap: honest best
              : mirror;
          return Promise.all([
            clean && filesRef ? stripState(appBytes, filesRef) : Promise.resolve(appBytes),
            ensureStolenFolder(),
          ]).then(([bytes, folder]) => saveAppToDesktop(bytes, manifestRef, state, folder, 'room'));
        },
        // The live mirror, for suites to watch convergence without stealing.
        mirrorState: () => mirror,
        // a participant with no screen (mountEl null) acts through these: the app's data, its gifos.room, its manifest
        db: db,
        room: (d) => roomRequest(db, d || {}),
        manifest: () => manifestRef,
        setFrozen: (f) => { frozen = !!f; },
        // The mounted app's GIF bytes (null until they land). The app bar
        // renders these as the thumbnail — seeing it IS seeing that a Steal
        // would succeed, since it copies exactly these bytes.
        gifBytes: () => appBytes,
        // OS Help: same help.md the host packed. Empty until the bytes land.
        help: () => (GifOS.help && GifOS.help.read) ? GifOS.help.read(filesRef, manifestRef) : '',
        credits: () => (GifOS.help && GifOS.help.readCredits) ? GifOS.help.readCredits(filesRef, manifestRef) : null,
      };
    });
  }

  // capabilities.multiplayer defaults on. Only JSON false opts an app out
  // of Invite and of the mesh app-state lane. Absent, true, 0, and the
  // string "false" stay on, so an app that already shipped keeps today's
  // invite link and its mesh sync.
  function multiplayerOn(manifest) {
    const caps = manifest && manifest.capabilities;
    if (!caps || !Object.prototype.hasOwnProperty.call(caps, 'multiplayer')) return true;
    return caps.multiplayer !== false;
  }

  // Header chrome (capabilities.header) is read by the core at its start, before this file is loaded on a meeting page:
  // GifOS.pure.headerChoice / systemHeader (js/core/lib/pure.js).

  // poolHosts is EXPORTED because it is the enforcement point for the three
  // pool rules (⊆ network, never keyed, GET only) and a rule nothing can call
  // is a rule nothing can test. poolStats is the same argument for the
  // algorithm: "did the room actually save a fetch" is not visible from
  // outside otherwise.
  GifOS.runtime = { boot, bootClientBus, buildAppHtml, buildFolderHtml, norm, slug, poolHosts, poolStats, multiplayerOn, appOwnerLib };
})(typeof window !== 'undefined' ? window : globalThis);
