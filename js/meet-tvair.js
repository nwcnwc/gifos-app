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
 *
 * THE LISTING ORDER (one path for every host: the Publish dialog, js/tv-publish.js; an agent seat through gifosAgent
 * tv.list, js/meet-agent.js, which is how a camera or TV channel with no screen lists itself; tools):
 *   cats                      the categories, in gifos.tv's order (tv/src/discover.js CATS: same slugs), English names
 *   list(f, on, T) -> Promise<{ok, url, delisted, thumb, thumbNote, unchanged} | {ok:false, error}>
 *                             f: { title, desc, cat, tags, lang, tip, pw, thumb }; thumb: { jpeg, verdict } (a picture this
 *                             host made and checked), 'auto' (this host's thumbnail maker), 'none' (the standard picture).
 *                             It checks the fields, earns the proof-of-work token, signs and uploads the thumbnail, signs
 *                             and publishes the listing, marks the room listed on this device, goes on air and reads the
 *                             listing back. on(): called at each step (the dialog's step list); T(k, en): its words.
 *                             The same public fields as the listing this device already holds: nothing is sent
 *                             ({unchanged: true}), so a camera that restarts never re-lists.
 *   unlist(T) -> Promise<{ok} | {ok:false, error}>   take the listing off gifos.tv; no keep-alive or off-air note after
 *   setThumbMaker(fn)         a host's thumbnail from its own picture for thumb 'auto': fn() -> Promise<{jpeg, verdict}
 *                             | {note}> (the Node media plane: the camera's newest keyframe, checked by the video chain)
 *   state() -> {listed, url, onAir, delisted}
 */
(function (root) {
  'use strict';
  var siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env)
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.tvAir) return;
  var API = String(root.GIFOS_TV_API || siteEnv().tv || '').replace(/\/+$/, '');
  if (!API) return;   // no TV directory on this site (GifOS.env.tv empty): no GifOS.tvAir, no Publish button

  var core = null, onAirFor = '', keepTimer = 0, keepDue = 0, offNote = null, ticket = null, doorCnt = null;
  var TM = function () { return GifOS.timings || {}; };
  // EVERY gifos.tv request but the off-air beacon has a deadline (TV_HTTP_MS): a stalled one fails its step (Publish shows
  // the error and Back) or falls into the keep-alive's retry, instead of holding the dialog or the cycle for minutes.
  function tvFetch(url, opts) {
    var ac = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    var t = ac ? setTimeout(function () { try { ac.abort(); } catch (e) {} }, TM().TV_HTTP_MS) : null;
    return root.fetch(url, Object.assign({}, opts || {}, ac ? { signal: ac.signal } : {})).then(function (r) { if (t) clearTimeout(t); return r; }, function (e) { if (t) clearTimeout(t); throw new Error(e && e.name === 'AbortError' ? 'gifos.tv did not answer. Try again.' : String((e && e.message) || e)); });
  }
  // ONE retry clock for a failed on-air note (as the keep-alive has): the Core's beat (each roster render) says on air
  // again only once the wait is over, TV_AIR_RETRY_MS doubling up to TV_AIR_RETRY_MAX_MS; an ok or 404 answer clears it.
  // A person's own Publish (list) goes at once. The first proof-of-work refusal is retried at once (the ticket was
  // dropped to mint at the new bits); only a second in a row waits.
  var airRetryAt = 0, airWait = 0, powDropped = false;
  function airFailed() {
    airWait = Math.min(TM().TV_AIR_RETRY_MAX_MS, airWait ? airWait * 2 : TM().TV_AIR_RETRY_MS);
    airRetryAt = Date.now() + airWait;
  }
  function airAnswered() { airRetryAt = 0; airWait = 0; powDropped = false; }
  var dev = GifOS.std.hex(root.crypto.getRandomValues(new Uint8Array(6)));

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
      return tvFetch(API + '/api/order', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ w: w, jt: jt || undefined, dc: doorCnt || undefined }) });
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
  // ONE on-air note at a time per room: a second ask while one is in flight (the beat's tick and a list() at the same
  // moment) gets the same answer, not a second signed note and proof of work
  var airAsk = null;
  function goOnAir() {
    var rk = rkNow();
    if (airAsk && airAsk.rk === rk) { onAirFor = rk; return airAsk.p; }
    var p = goOnAirNow(rk);
    var mine = airAsk = { rk: rk, p: p };
    p.then(function () { if (airAsk === mine) airAsk = null; }, function () { if (airAsk === mine) airAsk = null; });
    return p;
  }
  function goOnAirNow(rk) {
    onAirFor = rk;
    var sentFor = listed(rk);   // the listing this note speaks for: a 404 clears only that one, never one made meanwhile
    if (!offNote) signOff();   // the off-air note is ready from the first second: a host that closes early still sends it
    return askCount().then(function () { return sign('tvair', { on: 1, k: kindNow() }); }).then(function (w) {
      return postAir(w, true);
    }).then(function (j) {
      if (onAirFor !== rk) return j;
      if (j.status === 403 && j.pow && ticket) { ticket.drop(); onAirFor = ''; if (powDropped) airFailed(); powDropped = true; return j; }
      if (j.ok || j.status === 404) airAnswered();
      if (j.status === 404) {   // no longer listed (stopped elsewhere)
        var now = listed(rk);
        if (!now || !sentFor || now.at === sentFor.at) { setListed(rk, null); stopKeep(); }
        return j;
      }
      if (!j.ok) { onAirFor = ''; airFailed(); return j; }
      if (j.delisted) { var l = listed(rk); if (l) { l.delisted = true; setListed(rk, l); } }
      schedule(j.next);
      return signOff().then(function () { return j; });
    }).catch(function (e) { onAirFor = ''; airFailed(); return { ok: false, error: String(e && e.message || e) }; });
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
      if (!onAirFor) return;   // stopped (unlist, Stop listing) while this keep-alive was in flight: nothing more
      if (j.ok) { schedule(j.next); return signOff(); }
      if (j.status === 404) { onAirFor = ''; return goOnAir(); }   // the listing went off air (an off note, or it lapsed): say on air again
      schedule(TM().TV_AIR_RETRY_MS);
    }).catch(function () { schedule(TM().TV_AIR_RETRY_MS); });
  }
  function tick() {
    // Start or stop the on-air cycle for a listed room. Nothing at all for an unlisted one.
    if (!core) return;
    var on = onNow();
    // A listed room blocks explicit video on every viewer's device, even where its host had turned that off.
    if (on && typeof core.keepBlock === 'function') { try { core.keepBlock(); } catch (e) {} }
    if (on && onAirFor !== rkNow()) { if (Date.now() >= airRetryAt) goOnAir(); }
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

  // ---- the listing order ---------------------------------------------------------
  // THE CATEGORIES, in gifos.tv's order (its tv/src/discover.js CATS: same slugs). English here; each has a translation.
  var CATS = [['talk', 'Talk & Podcasts'], ['music', 'Music'], ['gaming', 'Gaming'], ['faith', 'Faith & Community'], ['family', 'Family'], ['education', 'Education & How-to'], ['news', 'News & Politics'], ['sports', 'Sports'], ['tech', 'Tech & AI'], ['art', 'Art & Making'], ['business', 'Business'], ['film', 'Film & Clips'], ['chat', 'Just Chatting']];
  var TITLE_MAX = 80, DESC_MAX = 500, TAGS_MAX = 3, TAG_MAX = 24;
  var thumbMaker = null;
  function en(k, e) { return e; }
  function sha256hex(buf) {
    return root.crypto.subtle.digest('SHA-256', buf).then(function (d) { return GifOS.std.hex(new Uint8Array(d)); });
  }
  function postOrder(w, withToken) {
    return (withToken ? token() : Promise.resolve('')).then(function (jt) {
      return tvFetch(API + '/api/order', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ w: w, jt: jt || undefined }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; }); });
  }
  // The public fields, checked and in the form gifos.tv stores them, or {error} (a sentence).
  function fields(f, T) {
    f = f || {};
    var title = String(f.title || '').trim(), desc = String(f.desc || '').trim(), tip = String(f.tip || '').trim();
    var cat = String(f.cat || 'chat'), lang = String(f.lang || 'en').toLowerCase();
    var tags = (Array.isArray(f.tags) ? f.tags : String(f.tags || '').split(',')).map(function (x) { return String(x).replace(/^\s*#+/, '').trim(); }).filter(Boolean);
    if (!title) return { error: T('tvNeedTitle', 'Give it a title.') };
    if (title.length > TITLE_MAX) return { error: T('tvLongTitle', 'A title is at most 80 characters.') };
    if (desc.length > DESC_MAX) return { error: T('tvLongDesc', 'A description is at most 500 characters.') };
    if (!CATS.some(function (c) { return c[0] === cat; })) return { error: T('tvNeedCat', 'Choose a category.') + ' (' + CATS.map(function (c) { return c[0]; }).join(' ') + ')' };
    if (tags.length > TAGS_MAX || tags.some(function (x) { return x.length > TAG_MAX || /[<>]/.test(x); })) return { error: T('tvBadTags', 'Up to 3 tags, each at most 24 characters.') };
    if (tip && !/^0x[0-9a-fA-F]{40}$/.test(tip)) return { error: T('tvBadTip', 'A Base address is 0x followed by 40 letters and digits.') };
    if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(lang)) return { error: 'A language is a code such as en, es or pt-br.' };
    return { title: title, desc: desc, cat: cat, tags: tags, lang: lang, tip: tip, pw: f.pw ? 1 : 0 };
  }
  function answer(j, what, T) {
    if (j && j.ok) return j;
    throw new Error((j && (j.error || (j.busy && T('tvBusy', 'gifos.tv is very busy right now, please try again later')))) || what);
  }
  function list(f, on, T) {
    T = typeof T === 'function' ? T : en;
    on = typeof on === 'function' ? on : function () {};
    var rk = rkNow();
    if (!core || !rk) return Promise.resolve({ ok: false, error: 'Not in the meeting yet.' });
    if (!hosted(rk)) return Promise.resolve({ ok: false, error: 'Only a hosted room can be listed on gifos.tv.' });
    var admin = false;
    try { admin = !!core.admin(); } catch (e) {}
    if (!admin) return Promise.resolve({ ok: false, error: 'Only the room\'s host can list it on gifos.tv.' });
    var c = fields(f, T);
    if (c.error) return Promise.resolve({ ok: false, error: c.error });
    var mode = f && f.thumb && f.thumb.jpeg ? 'pic' : (f && f.thumb === 'none' ? 'none' : (f && f.thumb && f.thumb.keep ? 'keep' : 'auto'));
    var h = JSON.stringify([c.title, c.desc, c.cat, c.tags, c.lang, c.tip, c.pw, mode]);
    var had = listed(rk);
    var make = function () {
      if (mode === 'pic') return Promise.resolve(f.thumb);
      if (mode !== 'auto') return Promise.resolve(null);
      if (!thumbMaker) return Promise.resolve({ note: 'this host cannot make a thumbnail.' });
      return Promise.resolve().then(thumbMaker).catch(function (e) { return { note: String((e && e.message) || e) }; });
    };
    // THE SAME LISTING AGAIN (a camera that restarts): no listing order. Only a missing thumbnail is tried again (sent only
    // when the maker now has one), and the listing is said on air at once: a listing stopped elsewhere answers 404, which
    // clears the mark, and then it is listed again in full.
    if (had && mode !== 'pic' && (had.h === h || had.h === h + '!')) {
      var retry = had.h === h + '!';
      return (retry ? make() : Promise.resolve(null)).then(function (t) {
        if (t && t.jpeg && t.verdict) return order(t);
        var air = onAirFor === rk && keepDue ? Promise.resolve({ ok: true }) : goOnAir();   // keepDue: gifos.tv answered an on-air note
        return air.then(function (a) {
          if (a && a.status === 404) return (t ? Promise.resolve(t) : make()).then(order);   // listed again in full, with its thumbnail
          return { ok: true, url: had.url, delisted: !!had.delisted, thumb: had.thumb || '', unchanged: true, thumbNote: t && t.note ? noteOf(t.note) : undefined };
        });
      });
    }
    return make().then(order);

    function noteOf(n) { return 'The thumbnail was not used: ' + n + ' The listing uses the standard picture.'; }
    function order(t) {
      var pic = t && t.jpeg && t.verdict ? t : null, note = t && t.note ? noteOf(t.note) : '', thumb = '', url = '', delisted = false;
      return Promise.resolve().then(function () {
        on();
        return token();
      }).then(function (jt) {
        if (!jt && !tokenOff()) throw new Error(T('tvPowFail', 'The person check did not finish. Try again.'));
        on();
        if (!pic) return null;
        var bytes = pic.jpeg instanceof ArrayBuffer ? pic.jpeg : new Uint8Array(pic.jpeg).slice().buffer;
        return sha256hex(bytes).then(function (sha) { return sign('tvthumb', { sha: sha, chk: pic.verdict }); }).then(function (w) { return { w: w, bytes: bytes }; });
      }).then(function (up) {
        on();
        if (!up) { if (mode === 'keep') thumb = String(f.thumb.keep); return null; }
        return token().then(function (jt) {
          return tvFetch(API + '/api/thumb', { method: 'POST', credentials: 'omit', headers: { 'content-type': 'image/jpeg', 'x-gifos-jt': jt, 'x-gifos-order': JSON.stringify(up.w) }, body: up.bytes });
        }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
          // a picture the host picked (the dialog) must go up or nothing does; this host's own still ('auto') is a nicety:
          // refused (a gifos.tv that does not know this check's rule yet), the listing goes up with the standard picture
          if (mode === 'auto' && !(j && j.ok)) { note = noteOf('gifos.tv did not take it (' + ((j && j.error) || 'refused') + ').'); return; }
          thumb = answer(j, T('tvThumbFail', 'The thumbnail did not upload.'), T).thumb;
        });
      }).then(function () {
        on();
        return sign('tvlist', { title: c.title, desc: c.desc, thumb: thumb, tip: c.tip, pw: c.pw, cat: c.cat, tags: c.tags, lang: c.lang, k: kindNow() }).then(function (w) { return postOrder(w, true); });
      }).then(function (j) {
        answer(j, T('tvListFail', 'The listing was not published.'), T);
        url = j.url; delisted = !!j.delisted;
        // an 'auto' listing whose maker gave no thumbnail (no picture yet, held, blurred, refused) tries the thumbnail again
        // on the next list() with the same fields, and sends nothing unless it then has one
        setListed(rk, { url: url, at: Date.now(), delisted: delisted, h: mode === 'auto' && !thumb && thumbMaker ? h + '!' : h, thumb: thumb });
        on();
        return goOnAir().then(function (a) { answer(a, T('tvAirFail', 'Could not go on air.'), T); });
      }).then(function () {
        on();
        return tvFetch(API + '/api/l' + url.replace(/^https?:\/\/[^/]+/, ''), { credentials: 'omit', cache: 'no-store' }).then(function (r) { return r.json(); });
      }).then(function (j) {
        on();
        if (!j || !j.listing) throw new Error(T('tvCheckFail', 'Published, but gifos.tv does not show it yet.'));
        return { ok: true, url: url, delisted: delisted, thumb: thumb, thumbNote: note || undefined };
      }).catch(function (e) { return { ok: false, error: String((e && e.message) || e), url: url || undefined }; });
    }
  }
  function unlist(T) {
    T = typeof T === 'function' ? T : en;
    var rk = rkNow();
    if (!core || !rk) return Promise.resolve({ ok: false, error: 'Not in the meeting yet.' });
    return sign('tvunlist', {}).then(function (w) { return postOrder(w, false); }).then(function (j) {
      if (!j.ok && j.status !== 404) throw new Error(j.error || T('tvStopFail', 'Could not stop listing. Try again.'));
      setListed(rk, null); stop();
      return { ok: true };
    }).catch(function (e) { return { ok: false, error: String((e && e.message) || e) }; });
  }
  function state() {
    var rk = rkNow(), l = rk ? listed(rk) : null;
    return { listed: !!l, url: l ? l.url : '', onAir: !!(rk && onAirFor === rk), delisted: !!(l && l.delisted) };
  }

  GifOS.tvAir = {
    api: API, attach: attach, detach: detach, tick: tick, listed: listed, setListed: setListed, goOnAir: goOnAir, stop: stop,
    token: token, tokenOff: tokenOff, heardCount: heardCount, hosted: hosted,
    cats: CATS, list: list, unlist: unlist, state: state, setThumbMaker: function (fn) { thumbMaker = typeof fn === 'function' ? fn : null; },
    _state: function () { var rk = rkNow(); return { onAirFor: onAirFor, keepDue: keepDue, listed: rk ? listed(rk) : null, hasOff: !!offNote, count: doorCnt }; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
