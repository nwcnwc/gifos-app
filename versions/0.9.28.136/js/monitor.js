/*
 * monitor.js — GifOS Monitor: one screen that keeps an eye on many cameras. Copyright (c) 2026 Crowd Concepts, Inc.
 * All rights reserved. Layer: Surfaces (monitor.html's own view; it reads the meeting only through window.gifosWatch).
 *
 * Every room on the wall is an ordinary meeting this device may join, and the Monitor is an ordinary seat in each, in a
 * frame of its own: the meeting with its audio-only view (run.html#room=…&watch=1), which draws no grid of tiles, only
 * the one camera the Monitor opens, full size, through the meeting's own tile and blur. That seat brings no camera and no microphone,
 * parks every camera it has not opened and takes a small still every few seconds instead (js/meet-camwatch.js), so a
 * wall of rooms costs a few kB a second. Open a camera and its full video flows at once; close it and it parks again.
 *
 * What each camera decided on its own device (movement, no picture) rides its status, and so does its ALARM (a possible
 * fall, no movement for a long time, a call for help): one word in the camera's own status, which every watcher reads.
 * Acknowledge here is this seat's word to that camera (gifosWatch.ack); the camera then says who acknowledged it, and
 * every wall, phone and the resident's own screen shows that from the camera's word. An alarm opens that camera's full
 * video until it is acknowledged. Tiles with an alarm come first, then cameras offline.
 * Alerts sound here and show as a notification (in the GifOS Monitor app, a native one). The Doorbell's "Ring me on this
 * device" sits below the wall.
 *
 * CAMERA OFFLINE RINGS FROM THE WALL. A camera that is gone cannot ring anyone, and no server watches it: the wall is a
 * ringer too. When a camera goes offline the wall rings the people who gave this device their Doorbell handle for that
 * room, on the same schedule as an alarm (GifOS.bell.ladder), until the camera is back or someone acknowledges it here.
 *
 * The wall starts its rooms one per MON_JOIN_GAP_MS, so a wall of many rooms never knocks everywhere at once. A watcher's
 * Record is written to this device's care audit log (record-remote) where care is on, and is offered only where this
 * device's care role may record and the room allows recording.
 *
 * A locked room (the door asks its frame for the room password) is asked on the wall: a card per room, the password goes into
 * that room's own seat, which keeps it on this device as any meeting does. The wall asks once per room.
 *
 * The rooms: the hosted rooms this device holds (My Room's list) and the rooms added here by link. One link adds a
 * whole set (monitor#add=<link>|<link>…), so an organisation installs its wall in one step.
 * Every room shows on the wall the moment it is added, as a card that says where it stands (opening, its password, the
 * meeting's own words at the door, nobody here, people but no camera); its cameras take the card's place once there are any.
 *
 * The wall locks after idle time (setting "Lock after", default CARE_WALL_LOCK_MIN; Never allowed) with the same lock and unlock as
 * a staff device (js/gifos-care.js, js/core/view/care.js). Alerts keep showing above the lock, by room label only, with the ring.
 *
 * EVERY CAMERA THAT IS ON IS A TILE (MONTILES, Nathan 12-11), not only a seat in camera mode: an ordinary person in the
 * meeting with the camera on shows as a tile with a still (their page answers the watcher's still ask), at the level this
 * seat must show them. An ordinary tile only shows video: no alarm, no offline alert, no Talk or Record; it goes when
 * the camera goes off or the person leaves. The meeting tells everyone a Monitor is watching (js/core/view/care.js).
 * Every blurred tile says why, in the meeting's own words (gifosWatch.state() people[].why: tileBlurWhy, blurWhyWords).
 *
 * GifOS.monitorRules: the pure rules (unit-tested): alertsFor(prev, cur, now, T), the tile key and onWall.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const KEY = 'gifos_monitor_rooms';

  // ---- pure rules ------------------------------------------------------------------------------------------------
  // A camera on the wall is a person (by name) in a room: a seat that comes back after a reload has a new id, same tile.
  const tileKey = (roomKey, name) => roomKey + '|' + String(name || '').trim().toLowerCase();
  // OFFLINE IS A VERDICT, NOT ONE MISSED LOOK. offNow(t, was, now, T): a camera tile is offline once its seated room has not
  // listed it for MON_OFFLINE_GRACE_MS (a reloading camera, and a release reloads them all, is back inside that), counted
  // from when this wall's seat in that room was seated (a wall that just rejoined first hears who is there); and it stays
  // offline until it is here again. A tile whose room this wall lost (t.unknown) keeps what it was.
  // t: { here, goneAt (when this wall first missed it), seatedAt (its room's seat), unknown, off }; was: its last record.
  function offNow(t, was, now, T) {
    if (t.here) return false;
    if (t.unknown || (was && was.off)) return !!(was ? was.off : t.off);
    const G = (T && T.MON_OFFLINE_GRACE_MS) || 0;
    return t.goneAt > 0 && now - t.goneAt >= G && now - (t.seatedAt || 0) >= G;
  }
  // WHAT THE SMALL PICTURE IS. picNow(t, now, T): 'ok' a still no older than MON_OFFLINE_GRACE_MS (a camera sends one every
  // CAM_THUMB_MS); 'wait' none yet, the camera came on (t.camSince) less than that ago; 'none' it does not come (or stopped).
  // The tile says 'wait' and 'none' in words: a black or old square never passes for a live camera.
  function picNow(t, now, T) {
    const G = (T && T.MON_OFFLINE_GRACE_MS) || 0;
    if (t.thumbAt && now - t.thumbAt <= G) return 'ok';
    return now - (t.camSince || 0) <= G ? 'wait' : 'none';
  }
  // prev / cur: Map tileKey -> { name, room, here, off, unknown, camera, rec, cam, ev, dark, thumbAt, label }
  // -> alerts [{ key, kind: 'fall'|'still'|'novideo'|'offline'|'rec'|'back', level: 'alarm'|'warn'|'info', at, text? }]
  function alertsFor(prev, cur, now, T) {
    const out = [], stale = 3 * ((T && T.CAM_THUMB_MS) || 5000);
    const say = (key, kind, level) => out.push({ key, kind, level, at: now });
    // The camera's alarm word: a new alarm (or one that went up again) is an alarm here; an acknowledgement is news.
    const live = (a) => !!a && (a.s === 'ask' || a.s === 'up');
    const alarm = (k, c) => { say(k, WORDS[c.alarm.k] ? c.alarm.k : 'fall', 'alarm'); if (c.alarm.say) out[out.length - 1].text = c.alarm.say; };   // text: the camera's own words ("Nobody seen for 2 hours")
    for (const [k, c] of cur) {
      const p = prev.get(k);
      if (c.person) continue;   // an ordinary person's tile only shows video: no alert of any kind
      // first sight (this wall just opened, reloaded, or the camera just joined): an alarm already live is raised now,
      // never silent; anything else has not changed yet
      if (!p) { if (c.here && !c.unknown && live(c.alarm)) alarm(k, c); continue; }
      if (c.unknown) continue;   // this wall lost that room (its page reloading, its seat not seated): no verdict either way
      if (c.off && !p.off) { say(k, 'offline', 'warn'); continue; }
      if (c.here && p.off) say(k, 'back', 'info');   // only an offline that was said comes back; a reload inside the grace is quiet
      if (!c.here) continue;
      if (live(c.alarm) && (!live(p.alarm) || p.alarm.id !== c.alarm.id)) alarm(k, c);
      if (c.alarm && c.alarm.s === 'ack' && !(p.alarm && p.alarm.s === 'ack' && p.alarm.id === c.alarm.id)) say(k, 'ack', 'info');
      const noVid = (x) => !!x && x.here && (!x.camera || x.dark || (x.cam && x.parked && x.thumbAt && now - x.thumbAt > stale));
      if (noVid(c) && !noVid(p)) say(k, 'novideo', 'warn');
      if (c.rec && !p.rec) say(k, 'rec', 'info');
    }
    return out;
  }
  const WORDS = { fall: 'Possible fall', still: 'No movement for a long time', help: 'Call for help', ack: 'Acknowledged', novideo: 'No video', offline: 'Camera offline', rec: 'Recording started', back: 'Camera back online' };
  // The wall's order: alarms first, then cameras offline, then the rest (each kept in the order it first appeared).
  const rank = (t) => (t.alarm && (t.alarm.s === 'ask' || t.alarm.s === 'up')) || t.offAlarm ? 0 : !t.here ? 1 : 2;
  // Which rooms may start their frame now: one per MON_JOIN_GAP_MS (the join stagger).
  const joinDue = (lastAt, now, T) => now - (lastAt || 0) >= ((T && T.MON_JOIN_GAP_MS) || 0);
  // A ROOM ON THE WALL BEFORE ITS CAMERAS: what its card says, from the room's seat (st: gifosWatch.state(), null while the
  // room's page is still opening) and how many of its people are cameras. Always one honest line: opening, the password,
  // the meeting's own words at the door (connecting, a refusal), nobody here, or people here but no camera among them.
  // -> { state: 'opening'|'password'|'joining'|'cant'|'empty'|'nocam'|'cams', words }
  function roomWords(st, cams) {
    if (cams > 0) return { state: 'cams', words: cams === 1 ? '1 camera' : cams + ' cameras' };
    if (!st) return { state: 'opening', words: 'Opening the room\u2026' };
    if (st.locked) return { state: 'password', words: 'Locked: type its room password in the box above.' };
    const d = st.door || {};
    if (d.seated === false) return (d.why === 'trouble' || d.why === 'nojoin') ? { state: 'cant', words: 'Cannot open this room. ' + (d.words || '') } : { state: 'joining', words: d.words || 'Joining\u2026' };
    const n = (st.people || []).filter((p) => p && p.here !== false).length;
    if (!n) return { state: 'empty', words: 'Nobody else is here yet. Its cameras show here when they join.' };
    return { state: 'nocam', words: (n === 1 ? '1 person here' : n + ' people here') + ', no camera on. A camera shows here once it is on.' };
  }
  // WHICH PEOPLE ARE TILES: a camera seat (camera mode) always, and stays once it was one (offline, camera off: its
  // alarms need the tile); an ordinary person while here with the camera on, and a camera-off or gone one is no tile.
  // p: a person of gifosWatch.state(); was: the tile it had (or null). -> 'cam' | 'person' | null
  function onWall(p, was) {
    if (!p) return null;
    if (p.cam || (was && !was.person)) return 'cam';
    return p.here !== false && p.camera ? 'person' : null;
  }
  // A wall's room is LOST while its page has no state yet (opening, reloading) or its seat is not seated, or while this
  // device is offline: its tiles then keep what they were (unknown), never "offline" from this wall's own trouble.
  const roomLost = (st, online) => !st || online === false || !!(st.door && st.door.seated === false);
  GifOS.monitorRules = { alertsFor, tileKey, WORDS, rank, joinDue, roomWords, onWall, offNow, picNow, roomLost };

  const doc = root.document;
  if (!doc || !doc.getElementById('monitor')) return;   // the rules alone (a test, another page)
  // In the GifOS Monitor app the wall is the whole app: there is no Home Screen, and the link would open the browser.
  try { if (root.__gifosNativeBoot || root.GifosNative) { const h = doc.getElementById('home-link'); if (h) h.remove(); } } catch (e) {}

  // ---- the rooms -------------------------------------------------------------------------------------------------
  const L = () => GifOS.link;
  const esc = (s) => GifOS.std.escapeHtml(s);
  const T = () => GifOS.timings || {};
  const roomKeyOf = (r) => r.room + (r.v ? '.' + r.v : '');
  function saved() { try { const a = JSON.parse(root.localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter((r) => r && typeof r.room === 'string') : []; } catch (e) { return []; } }
  function save(list) { try { root.localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} }
  // -> false (not a room link), 'new' or 'had' (already on the wall)
  function addLink(s) {
    let r = null; try { r = L().parseInput(s, root.location.origin); } catch (e) { r = null; }
    if (!r || !r.room) return false;
    const list = saved(); const k = roomKeyOf(r);
    if (list.some((x) => roomKeyOf(x) === k) || rooms().some((x) => roomKeyOf(x) === k)) return 'had';
    list.push({ room: r.room, v: r.v || '' }); save(list);
    return 'new';
  }
  function dropSaved(k) { save(saved().filter((x) => roomKeyOf(x) !== k)); }
  // added: a room added here (it can be removed here); the hosted rooms of My Room's list stay while this device hosts them
  function rooms() {
    const out = new Map();
    for (const r of saved()) out.set(roomKeyOf(r), { room: r.room, v: r.v || '', added: true });
    try { const M = GifOS.meetMyRoom; if (M && M.hosted) for (const h of M.hosted()) if (h && h.room && !out.has(roomKeyOf(h))) out.set(roomKeyOf(h), { room: h.room, v: h.v || '', label: h.label || '' }); } catch (e) {}
    return Array.from(out.values());
  }
  // One step: monitor#add=<link>|<link>… adds every room, then the address rests at the plain page.
  (function takeAdd() {
    const m = /[#&]add=([^&]*)/.exec(root.location.hash || '');
    if (!m) return;
    let n = 0; for (const s of decodeURIComponent(m[1]).split('|')) if (addLink(s)) n++;
    // The address rests at the page with the add list gone; the page's own settings (DEBUG, relay) stay, every room's frame reads them.
    const rest = (root.location.hash || '').replace(/^#/, '').split('&').filter((x) => x && !/^add=/.test(x)).join('&');
    try { root.history.replaceState(null, '', root.location.pathname + (rest ? '#' + rest : '')); } catch (e) {}
    root.__monitorAdded = n;
  })();

  // ---- one frame per room ----------------------------------------------------------------------------------------
  const frames = new Map();   // roomKey -> { r, el, api() }
  let joinAt = 0;   // when the last frame started (MON_JOIN_GAP_MS)
  const passOn = () => { const h = root.location.hash || ''; const q = root.location.search || ''; const dbg = /[#&?]DEBUG=on/.test(h + q) ? '&DEBUG=on' : ''; const rl = /[#&?]relay=([^&]+)/.exec(h + q); return dbg + (rl ? '&relay=' + rl[1] : ''); };
  function frameFor(r) {
    const k = roomKeyOf(r);
    let f = frames.get(k);
    if (f) return f;
    const now = Date.now();
    if (!joinDue(joinAt, now, T())) return null;
    joinAt = now;
    const el = doc.createElement('iframe');
    el.className = 'mon-frame';
    el.title = 'Room ' + r.room;
    el.setAttribute('allow', 'microphone; autoplay; fullscreen');
    el.src = 'run.html#' + L().hash({ room: r.room, v: r.v || undefined }) + '&watch=1' + passOn();
    doc.getElementById('frames').appendChild(el);
    // win(): the room's page (same origin): this device's own seat there, with its care rules and audit log
    f = { r, k, el, at: now, win: () => { try { return el.contentWindow || null; } catch (e) { return null; } }, api: () => { try { return el.contentWindow && el.contentWindow.gifosWatch; } catch (e) { return null; } } };
    frames.set(k, f);
    return f;
  }

  // ---- state, alerts, tiles --------------------------------------------------------------------------------------
  let last = new Map(), open = null, log = [];
  const offl = new Map();   // tile key -> { id, s, st (the ladder's state), label, room, v }: a camera offline that this wall rings for
  root.__monitorAlerts = log;   // what this page raised (time, tile, kind): read by tests and the debug export
  // WHAT THE WALL KNOWS OUTLIVES A RELOAD (a release moving the wall, a crash, a power cut): the camera tiles it had (by
  // tile key) and the offline rings it was running (same id and ladder state, so no round rings twice). Kept on this
  // device only; a camera that died while the wall was away is then still missed, and its ladder carries on.
  const CAMS_KEY = 'gifos_monitor_cams';
  const known = new Map();   // tile key -> { rk (room key), name }
  let keptJson = '';
  try {
    const j = JSON.parse(root.localStorage.getItem(CAMS_KEY) || '{}') || {};
    for (const [k, c] of Object.entries(j.cams || {})) if (c && typeof c.rk === 'string') known.set(k, { rk: c.rk, name: String(c.name || '') });
    for (const [k, o] of Object.entries(j.offl || {})) if (o && Number(o.id) > 0 && (o.s === 'up' || o.s === 'ack') && typeof o.room === 'string') offl.set(k, { id: Number(o.id), s: o.s, st: o.st && typeof o.st === 'object' ? o.st : {}, room: o.room, v: String(o.v || ''), label: String(o.label || ''), by: o.by ? String(o.by) : undefined });
  } catch (e) {}
  function keepKnown(cur, list) {
    const ks = new Set((list || rooms()).map(roomKeyOf));
    for (const [k, t] of cur) if (!t.person && t.wasCam && !t.unknown) known.set(k, { rk: t.f.k, name: t.name });
    for (const [k, c] of known) if (!ks.has(c.rk)) known.delete(k);   // a room taken off the wall
    const j = JSON.stringify({ cams: Object.fromEntries(known), offl: Object.fromEntries(Array.from(offl, ([k, o]) => [k, { id: o.id, s: o.s, st: o.st, room: o.room, v: o.v, label: o.label, by: o.by }])) });
    if (j !== keptJson) { keptJson = j; try { root.localStorage.setItem(CAMS_KEY, j); } catch (e) {} }
  }
  function readAll() {
    const cur = new Map(), now = Date.now(), online = root.navigator ? root.navigator.onLine : true;
    for (const f of frames.values()) {
      const a = f.api(); const s = a && a.state ? a.state() : null;
      f.st = s;   // the room card reads it (null: the room's page is still opening)
      // the room's own facts come from any state it has: a LOCKED room's seat is not seated (the door waits for its
      // password), so it is lost for tiles, yet its lock is exactly what the wall must ask about
      if (s) { f.joined = s.joined; f.listening = s.listening; f.mic = s.mic; f.rec = s.recordingHere; f.locked = !!s.locked; }
      f.lost = roomLost(s, online);
      if (f.lost) { f.seatedAt = 0; continue; }   // its tiles keep what they were (below)
      if (!f.seatedAt) f.seatedAt = now;
      for (const p of s.people) {
        const k = tileKey(f.k, p.name);
        const was = last.get(k), kind = onWall(p, was);
        if (!kind) continue;   // a camera seat stays once it was one (its picture went off, it went offline); a person is a tile while the camera is on
        const here = p.here !== false;
        cur.set(k, { k, f, id: p.id, name: p.name, here, goneAt: here ? 0 : (was && !was.here && was.goneAt) || now, seatedAt: f.seatedAt, camera: p.camera, camSince: here && p.camera ? (was && was.here && !was.unknown && was.camera && was.camSince) || now : 0, rec: p.rec, cam: p.cam, person: kind === 'person', wasCam: !!(p.cam || (was && was.wasCam)), ev: p.ev, alarm: kind === 'person' ? null : (p.alarm || null), dark: p.dark, moved: p.moved, thumb: p.thumb, thumbAt: p.thumb ? p.thumb.at : 0, blur: p.blur, why: p.why || '', opened: p.opened, parked: !p.opened });
      }
      // a camera this wall had before it reloaded and that its seated room does not list: on the wall, missing (from now)
      for (const [k, c] of known) if (c.rk === f.k && !cur.has(k) && !last.has(k)) cur.set(k, { k, f, name: c.name, here: false, goneAt: now, seatedAt: f.seatedAt, off: !!(offl.get(k) && offl.get(k).s === 'up'), camera: false, cam: true, person: false, wasCam: true, alarm: null, thumbAt: 0, parked: true });
    }
    // a camera that was here and is gone stays on the wall, missing (a person's tile just goes); in a room this wall lost
    // it keeps what it was, unknown
    for (const [k, p] of last) {
      if (cur.has(k) || (p.person && !p.f.lost)) continue;
      if (p.f.lost) cur.set(k, Object.assign({}, p, { unknown: true }));
      else if (!p.person) cur.set(k, Object.assign({}, p, { here: false, unknown: false, goneAt: p.here || p.unknown ? (p.here ? now : p.goneAt || now) : p.goneAt || now, seatedAt: p.f.seatedAt }));
    }
    for (const [k, t] of cur) { t.off = offNow(t, last.get(k), now, T()); t.offAlarm = offl.has(k) && offl.get(k).s === 'up'; }
    return cur;
  }
  function beep(level) {
    try {
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      const ac = beep.ac || (beep.ac = new AC());
      if (ac.state !== 'running' && ac.resume) ac.resume().catch(() => {});   // a context made before any tap starts suspended
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = level === 'alarm' ? 880 : 660; g.gain.value = 0.08;
      o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + (level === 'alarm' ? 0.6 : 0.2));
    } catch (e) {}
  }
  // In the GifOS Monitor app the WebView has no web notifications: the app shows a native one (one per tile, updated).
  const native = () => { try { return root.GifosNative && typeof root.GifosNative.request === 'function' ? root.GifosNative : null; } catch (e) { return null; } };
  function notify(a, t) {
    const title = (a.text || WORDS[a.kind]) + ': ' + labelOf(t), body = new Date(a.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const N = native();
    if (N) { N.request('monitor.alert', { tag: 'mon-' + t.k, title, body, level: a.level }).catch(() => {}); return; }
    if (!(root.Notification && root.Notification.permission === 'granted')) return;
    // through this site's service worker (Android Chrome has no page Notification constructor; an alarm stays until seen),
    // the page's own notification only where there is none
    const opts = { body, tag: 'mon-' + t.k, renotify: true, requireInteraction: a.level === 'alarm', data: { kind: 'alarm', url: root.location.pathname } };
    swReg().then((reg) => {
      if (reg && reg.showNotification) return reg.showNotification(title, opts);
      new root.Notification(title, { body, tag: opts.tag });
    }).catch(() => {});
  }
  const swReg = () => { try { const sw = root.navigator && root.navigator.serviceWorker; return sw && sw.getRegistration ? sw.getRegistration().catch(() => null) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); } };
  function unnotify(t) {
    const N = native(); if (N) { N.request('monitor.clear', { tag: 'mon-' + t.k }).catch(() => {}); return; }
    swReg().then((reg) => (reg && reg.getNotifications ? reg.getNotifications({ tag: 'mon-' + t.k }) : [])).then((l) => { for (const n of l || []) n.close(); }).catch(() => {});
  }
  // A tile is named as the camera names itself: a camera's seat name is the label it was set up with ("Bedroom"), what the
  // meeting's own tile shows. A care camera's room name is random (made on the device), so it is never the name on the wall;
  // it is the fallback only for a camera with no name.
  function labelOf(t) {
    const name = String(t.name || '').trim();
    return name || t.f.r.label || t.f.r.room;
  }
  function raise(alerts, cur) {
    for (const a of alerts) {
      const t = cur.get(a.key); if (!t) continue;
      log.push({ at: a.at, key: a.key, name: t.name, label: labelOf(t), room: t.f.r.room, kind: a.kind, level: a.level, text: a.text });
      if (log.length > 500) log.shift();
      if (a.level !== 'info') beep(a.level);
      if (a.level !== 'info') notify(a, t);
      else if (a.kind === 'ack' || a.kind === 'back') unnotify(t);
      if (a.level === 'alarm') { const api = t.f.api(); if (api && t.id) api.open(t.id, true); }   // an alarm shows full video until acknowledged
      if (a.kind === 'offline' && t.wasCam && !(offl.has(a.key) && offl.get(a.key).s === 'up')) offl.set(a.key, { id: a.at, s: 'up', st: {}, room: t.f.r.room, v: t.f.r.v, label: labelOf(t) });
      if (a.kind === 'back' && offl.has(a.key)) offl.get(a.key).s = 'ack', offl.get(a.key).by = WORDS.back;
    }
  }
  // An acknowledged (or ended) alarm parks that camera's video again unless it is the one open full size.
  function settle(prev, cur) {
    const live = (a) => !!a && (a.s === 'ask' || a.s === 'up');
    for (const [k, t] of cur) {
      const p = prev.get(k);
      if (p && live(p.alarm) && !live(t.alarm) && !(open && open.k === k)) { const api = t.f.api(); if (api && t.id) api.open(t.id, false); }
    }
  }
  // THE WALL RINGS FOR A CAMERA OFFLINE (no server watches cameras): the alarm schedule, with this device's handles.
  let ringing = false;
  async function ringOffline() {
    const B = GifOS.bell; if (ringing || !B || !B.ladder || !B.pressAll) return;
    ringing = true;
    try {
      const now = Date.now();
      for (const [k, o] of offl) {
        if (o.retryAt && now < o.retryAt) continue;
        const step = B.ladder({ id: o.id, s: o.s }, o.st, now, T());
        // ended: delete only once the ladder has nothing left to say (never rung, or the phones were told); an
        // acknowledgement inside the Doorbell's cool-down waits for its "back" ring instead of vanishing
        if (!step) { if (o.s !== 'up' && (!((o.st && o.st.round) > 0) || o.st.acked)) offl.delete(k); continue; }
        let sent = 0;
        for (const tier of step.tiers) {
          const r = await B.pressAll(o.room, o.v, { n: o.label, a: step.ack ? 'ack' : 'offline', id: o.id, by: step.ack ? o.by : undefined }, B.alarmCall(o.id, step.round) + (step.ack ? 'a' : ''), tier).catch(() => null);
          sent += r ? r.sent | 0 : 0;
          log.push({ at: now, key: k, name: o.label, room: o.room, kind: step.ack ? 'ring-end' : 'ring', level: 'info', tier, round: step.round, sent: r ? r.sent : 0 });
          if (log.length > 500) log.shift();
        }
        // a round that reached nobody is tried again (same call id) every CAM_RING_RETRY_MS for at most CAM_ESC_MS, as the camera does
        const gap = T().CAM_RING_RETRY_MS || 0;
        if (!sent && gap > 0 && ((o.tries | 0) + 1) * gap <= (T().CAM_ESC_MS || 0)) { o.tries = (o.tries | 0) + 1; o.retryAt = now + gap; continue; }
        o.st = step.st; o.tries = 0; o.retryAt = 0;
        if (step.ack) offl.delete(k);
      }
    } finally { ringing = false; }
  }
  function ago(ms) { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; }

  const tiles = new Map();
  function tileEl(t) {
    let el = tiles.get(t.k);
    if (el) return el;
    el = doc.createElement('article');
    el.className = 'tile'; el.dataset.key = t.k;
    el.innerHTML = '<div class="pic"><canvas width="160" height="120"></canvas><span class="dot"></span><span class="badge rec" hidden>REC</span><span class="badge alarm" hidden></span></div>' +
      '<div class="meta"><b class="nm"></b><span class="rm quiet"></span><span class="st quiet"></span><span class="why quiet" data-mon="why" hidden></span></div>' +
      '<div class="acts"><button type="button" data-act="open">Open</button><button type="button" data-act="talk">Talk</button><button type="button" data-act="rec">Record</button><button type="button" data-act="ack" hidden>Acknowledge</button></div>';
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) act(b.dataset.act, el.dataset.key); });
    doc.getElementById('wall').appendChild(el);
    tiles.set(t.k, el);
    return el;
  }
  // The still, drawn at the level this seat must show that person (the room's rules, the receiver's blur): a blurred
  // person is drawn tiny and smoothed up, as the camera itself does, whatever the still carried.
  function drawThumb(cv, t) {
    const th = t.thumb; if (!th || cv._at === th.at) return;
    cv._at = th.at;
    const img = new Image();
    img.onload = () => {
      const x = cv.getContext('2d'); const W = cv.width, H = cv.height;
      const lv = t.blur | 0;
      if (lv > 0) {
        const sw = lv >= 2 ? 6 : 16, sh = Math.max(2, Math.round(sw * H / W));
        const sm = cv._sm || (cv._sm = doc.createElement('canvas')); sm.width = sw; sm.height = sh;
        sm.getContext('2d').drawImage(img, 0, 0, sw, sh); x.imageSmoothingEnabled = true; x.drawImage(sm, 0, 0, W, H);
      } else x.drawImage(img, 0, 0, W, H);
    };
    img.src = 'data:image/' + (th.t === 'bmp' ? 'bmp' : 'jpeg') + ';base64,' + th.d;
  }
  function paint(cur, list) {
    const now = Date.now();
    for (const t of cur.values()) {
      const el = tileEl(t);
      el.querySelector('.nm').textContent = labelOf(t);
      el.querySelector('.rm').textContent = '';
      const pic = picNow(t, now, T());
      const st = t.unknown ? 'Reconnecting\u2026' : !t.here ? (t.off ? 'Offline' : 'Reconnecting\u2026') : !t.camera ? 'Camera off' : t.dark || pic === 'none' ? 'No picture' : pic === 'wait' ? 'Connecting\u2026' : t.moved ? 'Moved ' + ago(now - t.moved) : 'Online';
      el.querySelector('.st').textContent = st;
      el.dataset.state = t.unknown || (!t.here && !t.off) ? 'reconnecting' : !t.here ? 'offline' : (!t.camera || t.dark || pic === 'none') ? 'novideo' : pic === 'wait' ? 'connecting' : 'online';
      el.querySelector('.rec').hidden = !t.rec;
      const al = t.alarm && (t.alarm.s === 'ask' || t.alarm.s === 'up') ? t.alarm : null, off = offl.get(t.k);
      const acked = t.alarm && t.alarm.s === 'ack' ? t.alarm : null;
      el.classList.toggle('alarming', !!al || !!t.offAlarm);
      const ab = el.querySelector('.alarm');
      ab.hidden = !al && !acked && !t.offAlarm;
      ab.textContent = al ? al.say || WORDS[al.k] || WORDS.fall : t.offAlarm ? WORDS.offline : acked ? 'Acknowledged' + (acked.by ? ' by ' + acked.by : '') + (acked.byAt ? ' ' + new Date(acked.byAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '') : '';
      ab.dataset.state = al ? al.s : t.offAlarm ? 'offline' : acked ? 'ack' : '';
      el.querySelector('[data-act="ack"]').hidden = !al && !(off && off.s === 'up');
      el.style.order = String(rank(t));
      const kind = t.person ? 'person' : 'camera';
      if (el.dataset.kind !== kind) el.dataset.kind = kind;
      // every blurred picture says why, in the meeting's own words (written only when it changes: the wall repaints every look)
      const why = el.querySelector('[data-mon="why"]'), bw = (t.here && (t.blur | 0) > 0 ? t.why : '') || '';
      if (why.hidden !== !bw) why.hidden = !bw;
      if (why.textContent !== bw) why.textContent = bw;
      el.querySelector('[data-act="talk"]').hidden = !!t.person;   // an ordinary tile only shows video
      el.querySelector('[data-act="rec"]').hidden = !!t.person || !mayRecord(t);
      el.querySelector('[data-act="talk"]').classList.toggle('on', !!t.f.mic);
      el.querySelector('[data-act="talk"]').textContent = t.f.mic ? 'Stop talking' : 'Talk';
      el.querySelector('[data-act="rec"]').textContent = t.f.rec ? 'Stop recording' : 'Record';
      if (t.here) drawThumb(el.querySelector('canvas'), t);
    }
    for (const [k, el] of tiles) if (!cur.has(k)) { el.remove(); tiles.delete(k); }   // a person's tile goes with their camera
    const n = cur.size, off = Array.from(cur.values()).filter((t) => t.off).length;
    const ask = Array.from(frames.values()).filter((f) => f.locked).length;
    const askWords = ask ? (ask === 1 ? '1 room needs its password' : ask + ' rooms need their password') : '';
    const nr = paintRooms(cur, list);
    const sumText = n ? n + (n === 1 ? ' camera' : ' cameras') + (off ? ', ' + off + ' offline' : '') + (askWords ? ', ' + askWords : '') : askWords || (nr ? (nr === 1 ? '1 room' : nr + ' rooms') + ', no cameras yet' : 'No rooms yet: add one below.');
    const sum = doc.getElementById('sum'); if (sum.textContent !== sumText) sum.textContent = sumText;   // a live region: written only when it changes
    paintAsks();
    paintLockAlert(cur);
    // the assertive alert list: rebuilt only when an alert was added (never twice a second, re-read by a screen reader)
    const ul = doc.getElementById('alerts'), shown = log.filter((a) => !/^ring/.test(a.kind)), ak = shown.length + '|' + (shown.length ? shown[shown.length - 1].at + shown[shown.length - 1].key : '');
    if (ul.dataset.k === ak) return;
    ul.dataset.k = ak;
    ul.innerHTML = shown.slice(-8).reverse().map((a) => '<li data-level="' + esc(a.level) + '"><b>' + esc(a.text || WORDS[a.kind]) + '</b> ' + esc(a.label || a.name) + ' <span class="quiet">' + esc(new Date(a.at).toLocaleTimeString()) + '</span></li>').join('');
  }
  // THE ROOMS ON THE WALL. Every room added shows at once as a card on the wall that says where it stands (roomWords):
  // opening, its password, the meeting's own words at the door, nobody here, people but no camera. Its cameras take its
  // place once there are any. A room added here can be removed here.
  const cards = new Map();   // room key -> card element
  function cardEl(r, k) {
    let el = cards.get(k);
    if (el) return el;
    el = doc.createElement('article');
    el.className = 'tile room'; el.dataset.room = k; el.dataset.mon = 'room';
    el.innerHTML = '<div class="meta"><b class="nm"></b><span class="kind quiet"></span><span class="st" data-mon="room-state" aria-live="polite"></span></div>' +
      '<div class="acts"><button type="button" data-act="remove">Remove</button></div>';
    el.querySelector('.nm').textContent = r.label || r.room;
    el.querySelector('.kind').textContent = r.v ? 'Hosted room' : 'Room';
    el.querySelector('[data-act="remove"]').addEventListener('click', () => removeRoom(k));
    doc.getElementById('wall').appendChild(el);
    cards.set(k, el);
    return el;
  }
  function paintRooms(cur, list) {
    list = list || rooms();
    const keep = new Set();
    for (const r of list) {
      const k = roomKeyOf(r); keep.add(k);
      const f = frames.get(k);
      let cams = 0; for (const t of cur.values()) if (t.f.k === k) cams++;
      const w = roomWords(f ? f.st : null, cams);
      const el = cardEl(r, k);
      el.hidden = w.state === 'cams';
      el.dataset.state = w.state;
      const stEl = el.querySelector('.st'); if (stEl.textContent !== w.words) stEl.textContent = w.words;   // aria-live: only on change
      el.querySelector('[data-act="remove"]').hidden = !r.added;
      el.style.order = '3';
    }
    for (const [k, el] of cards) if (!keep.has(k)) { el.remove(); cards.delete(k); }
    return list.length;
  }
  // THIS PAGE IS TOO OLD FOR A ROOM (the relay turned one away for its version): the wall says it once, at the top, with the
  // meeting's own words and its one button (js/gifos-update.js). In the app it needs no tap: the app fetches the newer page
  // and the wall opens again on it. What the wall knows is kept over that (keepKnown): a camera's live alarm is raised
  // again at first sight, a camera that went missing meanwhile is missed, an offline ring carries on where it was.
  // The wall's other rooms may still be live between their people, so it waits while someone talks through it or a camera it
  // sees has an alarm; not longer, or the room that was turned away would stay unseen for as long as another one is watched.
  if (GifOS.update) GifOS.update.wait = () => Array.from(frames.values()).some((f) => f.mic) || Array.from(last ? last.values() : []).some((t) => t.here && t.alarm && (t.alarm.s === 'ask' || t.alarm.s === 'up'));
  function paintTooOld() {
    const U = GifOS.update, box = doc.getElementById('too-old');
    const old = !!(U && U.refusedTooOld) && Array.from(frames.values()).some((f) => f.st && f.st.door && U.refusedTooOld({ code: f.st.door.refused }));
    box.hidden = !old;
    if (!old) return;
    const w = U.tooOldWords(), b = box.querySelector('button');
    for (const [el, t] of [[box.querySelector('b'), w.title], [box.querySelector('p'), w.body], [b, w.action]]) if (el.textContent !== t) el.textContent = t;
    b.hidden = !w.action;
    b.onclick = () => { b.disabled = true; U.now().then(() => { b.disabled = false; }); };
  }
  function removeRoom(k) {
    dropSaved(k);
    const f = frames.get(k);
    if (f) { if (open && open.f === f) closeFull(); try { f.el.remove(); } catch (e) {} frames.delete(k); }
    const a = asks.get(k); if (a) { a.remove(); asks.delete(k); }
    for (const [tk, t] of last) if (t.f.k === k) { last.delete(tk); offl.delete(tk); const el = tiles.get(tk); if (el) { el.remove(); tiles.delete(tk); } }
    tick();
  }
  // THE ROOM PASSWORD, ASKED HERE. A room's frame is hidden, so the door's "This room is locked" in it is asked on the wall:
  // one card per locked room, until its password opens it. The password goes into that room's own seat as typed at the
  // door, and that seat keeps it on this device exactly as a meeting does (the same store, expiry and forgetting rules), so
  // the wall asks once. It is never shown, logged or kept by the wall itself.
  const asks = new Map();   // room key -> card element
  function askEl(f) {
    let el = asks.get(f.k);
    if (el) return el;
    el = doc.createElement('article');
    el.className = 'pwask'; el.dataset.room = f.k;
    el.innerHTML = '<b>Room password needed</b><p class="quiet"></p>' +
      '<form><input type="password" autocomplete="off" spellcheck="false" aria-label="Room password" data-mon="pw"><button type="submit" class="go" data-mon="pw-open">Open</button></form>' +
      '<p class="err" role="alert" data-mon="pw-wrong" hidden>That password did not open the room. Check it on the camera and try again.</p>';
    el.querySelector('.quiet').textContent = 'A camera you added (room ' + (f.r.label || f.r.room) + ') is locked. Type its room password once: this device keeps it, as a meeting does.';
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = el.querySelector('input'), pw = inp.value;
      inp.value = '';
      const api = f.api(); if (!api || typeof api.unlock !== 'function' || !pw.trim()) return;
      const r = api.unlock(pw);
      // the seat knocks with it at once (unlock returns locked:false): from here on, the door asking again IS the refusal.
      // Known from this answer, never from catching the unlocked moment on a look (the door refuses in tens of ms).
      if (r && r.ok) { f.pwTry = 'sent'; f.locked = !!r.locked; el.querySelector('.err').hidden = true; }
    });
    doc.getElementById('pwasks').appendChild(el);
    asks.set(f.k, el);
    return el;
  }
  function paintAsks() {
    for (const f of frames.values()) {
      // a wrong password: after the knock with it (f.locked false from unlock's answer) the door asked again; the right one seats it
      if (f.pwTry === 'sent' && f.locked) f.pwTry = 'wrong';
      else if (f.pwTry === 'sent' && f.st && f.st.door && f.st.door.seated) f.pwTry = '';
      if (!f.locked && !asks.has(f.k)) continue;
      const el = askEl(f);
      el.hidden = !f.locked;
      el.querySelector('.err').hidden = f.pwTry !== 'wrong';
    }
  }
  function act(what, key) {
    const t = last.get(key); if (!t) return;
    const api = t.f.api(); if (!api) return;
    if (what === 'open') showFull(t);
    else if (what === 'talk') { api.mic(!t.f.mic); }
    else if (what === 'rec') {
      if (!mayRecord(t)) return;
      const on = !t.f.rec;
      Promise.resolve(api.record(on)).then((r) => { if (r && !r.ok) say(r.error); else audit(t, 'record-remote', { camera: t.id || '', on }); });
    }
    else if (what === 'ack') {
      const o = offl.get(key);
      if (o && o.s === 'up') { o.s = 'ack'; o.by = myName(t); return; }   // the wall's own alarm (camera offline): acknowledged here
      if (t.alarm && t.id && typeof api.ack === 'function') { const r = api.ack(t.id); if (r && r.ok === false) say(r.error); }   // the camera's alarm: my word to the camera
    }
  }
  const sub = (f) => { const w = f.win(); return w && w.GifOS ? w.GifOS : null; };
  function myName(t) { const G = sub(t.f); try { return (G && G.care && G.care.myName && G.care.myName()) || root.localStorage.getItem('gifos_name') || ''; } catch (e) { return ''; } }
  // Record is offered where this device's care role may record (always, off care) and the room allows recording.
  function mayRecord(t) {
    const G = sub(t.f); if (!G) return true;
    try { if (G.monitorRoomNoRecord) return false; if (G.care && G.care.on && G.care.on() && !G.care.may('record')) return false; } catch (e) {}
    return true;
  }
  // The care audit log of this device (the room's page holds it, with the meeting's hash as join writes it).
  function audit(t, kind, f) {
    const G = sub(t.f); if (!G || !G.careAudit || !G.careAudit.alarm) return;
    const tag = G.sub && G.sub.meetingTag ? G.sub.meetingTag(t.f.r.room).catch(() => null) : Promise.resolve(null);
    tag.then((room) => { try { G.careAudit.alarm(kind, Object.assign({ room: room || null }, f)); } catch (e) {} });
  }
  // ---- THE WALL'S LOCK (js/gifos-care.js wall mode; the same lock screen and unlock as a staff device) -------------------
  // While locked, a fall, an inactivity alarm or a camera offline still shows ABOVE the lock (z-index over view/care.js's
  // lock), as one line per room: "Room <label> needs help: unlock to view", with the ring sound until the lock is opened.
  // No picture, no person's name: only the room's label. Unlocking opens the first of those rooms straight to its tile.
  const Care = () => GifOS.care && GifOS.care.active && GifOS.care.active() ? GifOS.care : null;
  let lockBox = null, lockRing = null, lockKey = '';
  function paintLockAlert(cur) {
    const C = Care(), hot = C && C.locked() ? Array.from(cur.values()).filter((t) => rank(t) === 0).sort((a, b) => (a.k < b.k ? -1 : 1)) : [];
    if (!hot.length) { if (lockBox) { lockBox.remove(); lockBox = null; } if (lockRing) { clearInterval(lockRing); lockRing = null; } lockKey = ''; return; }
    if (!lockBox) {
      lockBox = doc.createElement('div'); lockBox.id = 'mon-lockalert'; lockBox.setAttribute('role', 'alert'); lockBox.setAttribute('aria-live', 'assertive');
      lockBox.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;display:grid;gap:6px;padding:10px 12px;background:#a62626;color:#fff;font:600 17px system-ui,sans-serif;text-align:center';
      doc.documentElement.appendChild(lockBox);   // outside the body, which the lock makes inert
    }
    const sig = hot.map((t) => t.k + '|' + labelOf(t)).join('\n');
    const fresh = lockBox.dataset.sig !== sig;   // the assertive box is rewritten only when its rooms change
    if (fresh) { lockBox.dataset.sig = sig; lockBox.textContent = ''; }
    for (const t of fresh ? hot : []) {
      const d = doc.createElement('div'); d.dataset.key = t.k; d.dataset.mon = 'lock-alert';
      d.textContent = 'Room ' + labelOf(t) + ' needs help: unlock to view';
      lockBox.appendChild(d);
    }
    lockKey = lockKey && cur.has(lockKey) && rank(cur.get(lockKey)) === 0 ? lockKey : hot[0].k;   // the room unlocking opens
    if (!lockRing) { beep('alarm'); lockRing = setInterval(() => beep('alarm'), 4 * (T().CAM_LOOK_MS || 500)); }
  }
  // unlocking opens the alerting room's tile at once
  function openAfterUnlock() { const k = lockKey; lockKey = ''; if (k && last.has(k)) showFull(last.get(k)); }
  // The wall's own setting: Lock after 5 / 15 / 30 / 60 minutes / Never (kept on this device; GifOS.care.wallMin).
  function wireLock() {
    const C = GifOS.care; if (!C || !C.wall) return;
    C.wall(true);
    C.onChange((what) => { if (what === 'unlock') openAfterUnlock(); if (what === 'lock' || what === 'unlock') paintLockAlert(last); });
    const sel = doc.getElementById('wall-lock-min'), now = doc.getElementById('wall-lock-now');
    if (sel) {
      sel.innerHTML = C.WALL_PICKS.map((n) => '<option value="' + n + '">' + (n ? n + ' minutes' : 'Never') + '</option>').join('');
      sel.value = String(C.wallMin());
      sel.addEventListener('change', () => {
        C.setWallMin(sel.value);
        if (Number(sel.value) && !C.hasUnlock()) C.lock('setup');   // a lock needs an unlock: choose it now, while you are here
      });
    }
    if (now) now.onclick = () => { C.lock('tap'); };
  }
  function say(s) { const n = doc.getElementById('note'); n.textContent = s || ''; n.hidden = !s; }
  // FULL VIEW: the room's own meeting page, large; its camera unparked. Close parks it again and quiets the room.
  function showFull(t) {
    const api = t.f.api(); if (!api) return;
    if (open && open.f !== t.f) closeFull();
    open = t;
    if (t.id) api.open(t.id, true);
    api.listen(true);
    t.f.el.classList.add('full'); doc.body.classList.add('full-on');
    doc.getElementById('full-bar').hidden = false;
    doc.getElementById('full-name').textContent = labelOf(t);
  }
  function closeFull() {
    if (!open) return;
    const t = open, api = t.f.api(); open = null;
    if (api) { if (t.id && !(t.alarm && (t.alarm.s === 'ask' || t.alarm.s === 'up'))) api.open(t.id, false); api.listen(false); }
    t.f.el.classList.remove('full'); doc.body.classList.remove('full-on');
    doc.getElementById('full-bar').hidden = true;
  }
  root.__monitor = { open: (key) => { const t = last.get(key); if (t) showFull(t); }, close: closeFull, act, tiles: () => Array.from(last.values()).map((t) => ({ key: t.k, name: t.name, room: t.f.r.room, here: t.here, camera: t.camera, person: !!t.person, blur: t.blur, why: t.why || '', rec: t.rec, thumbAt: t.thumbAt, opened: t.opened, alarm: !!(t.alarm && (t.alarm.s === 'ask' || t.alarm.s === 'up')) || t.offAlarm, alarmWord: t.alarm || null, offline: offl.has(t.k) ? offl.get(t.k).s : null, label: labelOf(t), order: rank(t) })), log: () => log.slice(), frames: () => Array.from(frames.values()).map((f) => ({ room: f.r.room, at: f.at, joined: !!f.joined, locked: !!f.locked, pwTry: f.pwTry || '' })), tick: () => tick() };

  function tick() {
    const list = rooms();   // read once a tick (it parses this device's room list)
    for (const r of list) frameFor(r);
    // a lock needs an unlock: with the lock on (any minutes) and none set up, the wall asks for the set-up (the lock screen covers the rooms; only alerts show above it)
    try { const C = GifOS.care; if (C && C.wall && C.wallMin() > 0 && !C.hasUnlock() && !C.locked()) C.lock('setup'); } catch (e) {}
    // a room starts quiet: the Monitor listens only to the camera it has open
    for (const f of frames.values()) { const a = f.api(); if (a && !f.quiet) { a.listen(false); f.quiet = true; } }
    const cur = readAll();
    raise(alertsFor(last, cur, Date.now(), T()), cur);
    // a camera this wall rings for as offline that is here again: its ladder ends with the "back" ring (also one kept
    // over a reload, whose return this page never saw as a change)
    for (const [k, o] of offl) { const t = cur.get(k); if (o.s === 'up' && t && t.here && !t.unknown) { o.s = 'ack'; o.by = WORDS.back; } }
    keepKnown(cur, list);
    settle(last, cur);
    for (const [k, t] of cur) { const o = last.get(k); if (o && t.id === undefined) t.id = o.id; }
    last = cur;
    paint(cur, list);
    paintTooOld();
    if (offl.size) ringOffline().catch(() => {});
    // The app keeps the wall running with the screen off (a foreground service naming how many rooms it watches).
    const N = native(), n = frames.size;
    if (N && n !== tick.wall) { tick.wall = n; N.request('monitor.wall', { on: n > 0, rooms: n }).catch(() => {}); }
  }

  // ---- controls --------------------------------------------------------------------------------------------------
  doc.getElementById('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = doc.getElementById('add-link');
    const r = addLink(inp.value);
    say(r === 'had' ? 'That room is already on the wall.' : r ? '' : 'That is not a GifOS room link. Paste the room\'s link (or type its name).');
    if (r) inp.value = '';   // a link that did not read stays, to fix
    tick();
  });
  doc.getElementById('full-close').onclick = closeFull;
  const nb = doc.getElementById('notify-on');
  if (nb) {
    nb.hidden = !(root.Notification && root.Notification.permission === 'default');
    nb.onclick = () => { try { root.Notification.requestPermission().then(() => { nb.hidden = true; }); } catch (e) {} };
  }
  if (!root.localStorage.getItem('gifos_name')) { try { root.localStorage.setItem('gifos_name', 'Monitor'); } catch (e) {} }
  wireLock();
  tick();
  setInterval(tick, (T().CAM_LOOK_MS) || 500);
})(typeof window !== 'undefined' ? window : globalThis);
