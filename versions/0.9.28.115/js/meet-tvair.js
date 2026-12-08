/*
 * meet-tvair.js — gifos.tv on air: the on-air note, the keep-alive and the off-air note of a room this device listed.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Core (app policy). No DOM. Listed in js/core/files.json "apps", so EVERY host runs it: the meeting page, and a
 * host with no screen (the agent SDK's core mode: a camera or TV channel that hosts its room unattended). A listed room
 * stays live on gifos.tv while its host is in it, whichever kind of host that is. The Publish dialog (the listing, the
 * thumbnail, Stop listing) is the view's: js/tv-publish.js.
 *
 * ONLY A ROOM THIS DEVICE LISTED EVER TALKS TO GIFOS.TV. "Listed" is remembered on this device per room (localStorage
 * gifos_tv:<room>.<verifier> = {url, at}; Publish writes it, Stop listing removes it, the agent SDK's `listed` join
 * option gives it to a seat). Until then, and after it is gone, this file makes no request of any kind. While the admin
 * of a listed hosted room is in it, this file sends:
 *   - an "on air" note when it joins (signed with the room's admin key, with proof of work);
 *   - a signed keep-alive every period gifos.tv names in its answer (5 minutes): a listing shows live only while its
 *     keep-alive is fresh, so a host that crashes drops off by itself within minutes;
 *   - an "off air" note when it leaves (signed in advance with each keep-alive, so it can go out as the page closes).
 * The KIND gifos.tv shows rides every note: Prerecorded while a video plays, Bot for an agent host seat, else Live. With
 * each on-air note and keep-alive goes the relay's signed coarse count of the room's door (READ_THE_DOOR_COUNT, asked on
 * this seat's own relay socket); gifos.tv ranks by it and never calls the relay.
 * Passwords, the room key, chat and media never go to gifos.tv: only signed notes naming the room and its verifier.
 *
 * GifOS.tvAir
 *   attach(core) / detach()   the Core hands what this file signs and asks with (js/core/meeting.js "GIFOS.TV ON AIR");
 *                             detach (the meeting ends) sends the off-air note
 *   tick()                    the Core's beat (each roster render): start or stop the on-air cycle; nothing for an
 *                             unlisted room. core: { roomKey(), inMeeting(), admin(), sign(act, extra) -> Promise<{sp,sig,pub}>,
 *                             kind() 'live'|'pre'|'bot', askCount(), keepBlock() }
 *   listed(rk) / setListed(rk, v)   this device's listed mark for a room
 *   goOnAir() -> Promise<answer>    say on air now (right after Publish)
 *   stop()                    the listing was stopped here (Stop listing): no keep-alive, no off-air note
 *   token() -> Promise<jt>; tokenOff()   gifos.tv's proof-of-work token (the listing and thumbnail orders use it too)
 *   heardCount(m)             the relay's signed door count (the Core's relay frame 'tvcnt')
 *   api                       gifos.tv's API base (GifOS.env.tv)
 *   _state()                  {onAirFor, keepDue, listed, hasOff, count} for tests and traces
 */
(function (root) {
  'use strict';
  var siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env)
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.tvAir) return;
  var API = String(root.GIFOS_TV_API || siteEnv().tv || '').replace(/\/+$/, '');
  if (!API) return;   // no TV directory on this site (GifOS.env.tv empty): no GifOS.tvAir, no Publish button

  var core = null, onAirFor = '', keepTimer = 0, keepDue = 0, offNote = null, ticket = null, doorCnt = null;
  var dev = Array.from(root.crypto.getRandomValues(new Uint8Array(6))).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');

  function listed(rk) {
    if (!rk) return null;
    try { var v = JSON.parse(root.localStorage.getItem('gifos_tv:' + rk) || 'null'); return v && v.url ? v : null; } catch (e) { return null; }
  }
  function setListed(rk, v) {
    if (!rk) return;
    try { if (v) root.localStorage.setItem('gifos_tv:' + rk, JSON.stringify(v)); else root.localStorage.removeItem('gifos_tv:' + rk); } catch (e) {}
  }
  function rkNow() { try { return (core && core.roomKey()) || ''; } catch (e) { return ''; } }
  // A hosted room: "<name>.<verifier>" with a full verifier (the room-name rule is js/core/link.js).
  function hosted(rk) {
    var L = GifOS.link, k = rk && L ? L.splitKey(String(rk)) : null;
    return !!(k && k.v.length >= 24 && L.roomName(k.room) === k.room);
  }
  function kindNow() { try { var k = core && core.kind && core.kind(); return k === 'pre' || k === 'bot' ? k : 'live'; } catch (e) { return 'live'; } }
  function sign(act, x) { return core ? core.sign(act, x) : Promise.reject(new Error('no host key')); }

  // ---- the wire ----------------------------------------------------------------
  function token() {
    if (!ticket) ticket = GifOS.net.relayTicket({ relayBase: API + '/api', sid: 'tv' });
    return ticket.prepare(dev).then(function () { return ticket.token(dev); });
  }
  function tokenOff() { return !!(ticket && ticket.mode() === 'off'); }
  // The door's count: asked before each on-air note and keep-alive; the newest answer the relay gave rides along
  // (gifos.tv checks its signature and age; a stale or missing one just means no count). askCount() resolves when the
  // answer comes, or after TV_COUNT_WAIT_MS (timings.json) without one: a relay that does not answer only delays the note.
  var countWaiters = [];
  function askCount() {
    try { if (core && core.askCount) core.askCount(); else return Promise.resolve(); } catch (e) { return Promise.resolve(); }
    var wait = Number(GifOS.timings && GifOS.timings.TV_COUNT_WAIT_MS) || 0;
    return new Promise(function (res) { countWaiters.push(res); setTimeout(res, wait); });
  }
  function heardCount(m) {
    if (m && typeof m.sp === 'string' && typeof m.sig === 'string') doorCnt = { sp: m.sp, sig: m.sig };
    var w = countWaiters.splice(0); w.forEach(function (f) { f(); });
  }
  function postAir(w, withToken) {
    return (withToken ? token() : Promise.resolve('')).then(function (jt) {
      return root.fetch(API + '/api/order', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ w: w, jt: jt || undefined, dc: doorCnt || undefined }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; }); });
  }

  // ---- on air, keep-alive, off air ---------------------------------------------
  function signOff() {
    return sign('tvair', { on: 0 }).then(function (w) { offNote = w; }).catch(function () {});
  }
  function sendOff(beacon) {
    var w = offNote; offNote = null;
    stopKeep();
    if (!w) return;
    var body = JSON.stringify({ w: w });
    try {
      // sendBeacon says false when the browser did not queue it (its size or queue limit): that falls through to the keepalive fetch
      if (beacon && root.navigator && root.navigator.sendBeacon && root.navigator.sendBeacon(API + '/api/order', new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try { root.fetch(API + '/api/order', { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'content-type': 'text/plain' }, body: body }).catch(function () {}); } catch (e) {}
  }
  function stopKeep() { if (keepTimer) clearTimeout(keepTimer); keepTimer = 0; keepDue = 0; onAirFor = ''; }
  function schedule(ms) {
    if (keepTimer) clearTimeout(keepTimer);
    var wait = Math.max(30000, Number(ms) || 0);   // gifos.tv names the period; never faster than every 30 s
    keepDue = Date.now() + wait;
    keepTimer = setTimeout(keepAlive, wait);
  }
  function goOnAir() {
    var rk = rkNow();
    onAirFor = rk;
    if (!offNote) signOff();   // the off-air note is ready from the first second: a host that closes early still sends it
    return askCount().then(function () { return sign('tvair', { on: 1, k: kindNow() }); }).then(function (w) {
      return postAir(w, true);
    }).then(function (j) {
      if (onAirFor !== rk) return j;
      if (j.status === 403 && j.pow && ticket) { ticket.drop(); onAirFor = ''; return j; }
      if (j.status === 404) { setListed(rk, null); stopKeep(); return j; }   // no longer listed (stopped elsewhere)
      if (!j.ok) { onAirFor = ''; return j; }
      if (j.delisted) { var l = listed(rk); if (l) { l.delisted = true; setListed(rk, l); } }
      schedule(j.next);
      return signOff().then(function () { return j; });
    }).catch(function (e) { onAirFor = ''; return { ok: false, error: String(e && e.message || e) }; });
  }
  function onNow() {
    if (!core) return false;
    var rk = rkNow();
    try { return hosted(rk) && !!listed(rk) && core.inMeeting() && core.admin(); } catch (e) { return false; }
  }
  function keepAlive() {
    // One keep-alive at a time: nothing is due until its answer schedules the next one, so a beat while it is in
    // flight (tick) or a held-back timer firing late sends no second one.
    if (keepTimer) clearTimeout(keepTimer);
    keepTimer = 0; keepDue = 0;
    if (!onNow()) { if (onAirFor) sendOff(false); return; }
    askCount().then(function () { return sign('tvkeep', { k: kindNow() }); }).then(function (w) { return postAir(w, false); }).then(function (j) {
      if (j.ok) { schedule(j.next); return signOff(); }
      if (j.status === 404) { onAirFor = ''; return goOnAir(); }   // the listing went off air (an off note, or it lapsed): say on air again
      schedule(60000);
    }).catch(function () { schedule(60000); });
  }
  function tick() {
    // Start or stop the on-air cycle for a listed room. Nothing at all for an unlisted one.
    if (!core) return;
    var on = onNow();
    // A listed room blocks explicit video on every viewer's device, even where its host had turned that off.
    if (on && typeof core.keepBlock === 'function') { try { core.keepBlock(); } catch (e) {} }
    if (on && onAirFor !== rkNow()) goOnAir();
    else if (!on && onAirFor) sendOff(false);
    else if (on && keepDue && Date.now() > keepDue + 5000) keepAlive();   // a timer the host held back (a background tab, a busy box)
  }
  function attach(c) { core = c; tick(); }
  function detach() { if (onAirFor) sendOff(false); core = null; }
  function stop() { stopKeep(); offNote = null; }

  if (typeof root.addEventListener === 'function') {
    root.addEventListener('pagehide', function () { if (onAirFor) sendOff(true); });
    root.addEventListener('pageshow', function (e) { if (e && e.persisted) tick(); });   // a page the browser kept and brought back: on air again
  }
  if (root.document && typeof root.document.addEventListener === 'function') root.document.addEventListener('visibilitychange', function () { if (!root.document.hidden) tick(); });

  GifOS.tvAir = {
    api: API, attach: attach, detach: detach, tick: tick, listed: listed, setListed: setListed, goOnAir: goOnAir, stop: stop,
    token: token, tokenOff: tokenOff, heardCount: heardCount, hosted: hosted,
    _state: function () { var rk = rkNow(); return { onAirFor: onAirFor, keepDue: keepDue, listed: rk ? listed(rk) : null, hasOff: !!offNote, count: doorCnt }; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
