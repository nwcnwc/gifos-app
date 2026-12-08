/*
 * meet-camwatch.js — Camera watch: a camera seat that looks after a place, and a watcher seat that keeps an eye on it.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved. Layer: Core (app policy). No DOM.
 *
 * Both are ordinary seats of an ordinary meeting. Nothing here adds a link, a server call or a mesh rule.
 *
 *   CAMERA MODE (#camera=1)  a seat whose camera watches a place: a room camera, a body-worn phone. While its camera is
 *                            on it looks at its own picture on this device (how much changed, how dark it is; the phone's
 *                            motion sensor where there is one) and decides here, on the device, what it saw: movement,
 *                            a possible fall, no movement for a long time, no picture. Nothing it looks at is sent to
 *                            any server to decide. What it decided rides its own status beat (`cw`), like a raised hand.
 *                            It answers a watcher's thumbnail ask with a small still of what it already sends, blurred
 *                            the way it sends its video.
 *   WATCH MODE (#watch=1)    a seat that watches cameras (GifOS Monitor). It brings no camera and no microphone. It asks
 *                            every camera it has not opened to PARK the video it sends here (the 'vis' park every hidden
 *                            tab already asks for) and to send a still every few seconds instead, so a wall of rooms costs
 *                            a few kB a second. Opening a camera lifts the park: full video, at once. Listening, talking
 *                            and the record trigger are the seat's own controls.
 *
 * THE RECORD TRIGGER is the meeting's own (js/meet-bodycam.js): a seat's recording notice (status `rec`) turning on starts
 * recording on every bodycam seat in the meeting. A watcher's Record starts this seat's own meeting recorder, so its notice
 * goes on for everyone and every bodycam camera in that meeting records on its own device. No second trigger exists.
 *
 * The page's core builds the part with make(host); the pure helpers below are unit-tested on their own.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const VERSION = 1;

  // ---- pure helpers (unit-tested) --------------------------------------------

  // What a camera seat may tell the room it saw. 'dark' = the camera is on but shows nothing (covered, unplugged, black).
  const EVENTS = { motion: 1, fall: 1, still: 1, dark: 1, live: 1 };
  const THUMB_B64_MAX = 24000;   // a 160 px JPEG is 3-8 kB; anything bigger is not a thumbnail

  // A watcher's ask for stills, from its park frame: 0 = none, else the period, kept inside the table's bounds.
  function thumbAsk(v, T) {
    const n = Number(v);
    if (!(n > 0) || !isFinite(n)) return 0;
    const lo = (T && T.CAM_THUMB_MS) || 5000, hi = (T && T.CAM_THUMB_MAX_MS) || 60000;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }

  // A still as it arrives: { at, w, h, t ('jpeg' | 'bmp'), d (base64) } or null. A browser camera sends JPEG; a camera
  // with no image encoder (the Core in Node) sends a small grey BMP of the same size.
  const THUMB_TYPES = { jpeg: 1, bmp: 1 };
  function cleanThumb(m) {
    if (!m || typeof m.d !== 'string' || m.d.length < 16 || m.d.length > THUMB_B64_MAX || !/^[A-Za-z0-9+/]+=*$/.test(m.d)) return null;
    const w = m.w | 0, h = m.h | 0, t = m.t === undefined ? 'jpeg' : m.t;
    if (w < 8 || w > 320 || h < 8 || h > 320 || !THUMB_TYPES[t]) return null;
    return { at: Date.now(), w, h, t, d: m.d };
  }

  // The camera's word in its status: { on:1, m: last movement (its clock, ms), ev: { k, at, n } } or null.
  function cleanCw(cw) {
    if (!cw || typeof cw !== 'object' || cw.on !== 1) return null;
    const out = { on: 1, m: Number(cw.m) > 0 ? Number(cw.m) : 0 };
    const ev = cw.ev;
    if (ev && typeof ev === 'object' && EVENTS[ev.k] && Number(ev.at) > 0) out.ev = { k: ev.k, at: Number(ev.at), n: (ev.n | 0) >>> 0 };
    if (cw.dark === 1) out.dark = 1;
    return out;
  }

  // THE CAMERA'S OWN LOOK, decided on the device. feed({ t, score, lum, acc }) -> events [{ k, at }].
  //   score  how much of the picture changed since the last look (0..1, mean absolute difference of a small grey frame)
  //   lum    how bright the picture is (0..1); null when there is no picture
  //   acc    the device's acceleration magnitude in m/s² (with gravity), or null where there is no sensor
  // o: { motion, burst, darkLum, stillMs, fallStillMs, fallWinMs, darkMs } (thresholds and waits; js/timings.js holds the waits)
  function detector(o) {
    o = Object.assign({ motion: 0.02, burst: 0.3, darkLum: 0.04, stillMs: 600000, fallStillMs: 4000, fallWinMs: 3000, darkMs: 5000 }, o || {});
    let lastMotion = 0, stillSaid = false, burstAt = 0, burstEnd = 0, freeAt = 0, impactAt = 0, darkSince = 0, darkSaid = false, started = 0, fallSaid = 0;
    function feed(x) {
      const t = +x.t || 0, out = [];
      if (!started) { started = t; lastMotion = t; }
      // No picture: the camera is on but dark for a while (covered, black, a frozen dead source).
      if (x.lum != null && x.lum < o.darkLum) { if (!darkSince) darkSince = t; if (!darkSaid && t - darkSince >= o.darkMs) { darkSaid = true; out.push({ k: 'dark', at: t }); } }
      else if (x.lum != null) { if (darkSaid) out.push({ k: 'live', at: t }); darkSince = 0; darkSaid = false; }
      const s = Number(x.score);
      const moving = isFinite(s) && s >= o.motion;
      if (moving) {
        if (t - lastMotion > 2 * o.fallStillMs || stillSaid) out.push({ k: 'motion', at: t });
        lastMotion = t; stillSaid = false;
        if (s >= o.burst) { if (!burstAt || t - burstEnd > o.fallWinMs) burstAt = t; burstEnd = t; }
      }
      // A FALL, from the picture: a burst of large change (a body dropping through the frame: at least `burst` of the frame
      // in one look, more than a person talking or turning, measured at 0.1-0.23 on talking heads), then stillness for a while.
      // A heuristic: a person who sits down hard and stays still reads the same. The motion sensor below is the stronger
      // signal on a worn phone; an on-device pose model is the next step for fixed cameras.
      if (burstEnd && !moving && t - burstEnd >= o.fallStillMs && t - lastMotion >= o.fallStillMs) {
        if (burstEnd - burstAt <= o.fallWinMs && burstEnd > fallSaid) { fallSaid = burstEnd; out.push({ k: 'fall', at: t }); }
        burstAt = 0; burstEnd = 0;
      }
      // A FALL, from the motion sensor (a worn or carried phone): free fall, an impact within a second, then stillness.
      const a = x.acc == null ? NaN : Number(x.acc);
      if (isFinite(a)) {
        if (a < 3) freeAt = t;
        else if (a > 25 && freeAt && t - freeAt <= 1000) impactAt = t;
        if (impactAt && t - impactAt >= o.fallStillMs && Math.abs(a - 9.8) < 1.5 && impactAt > fallSaid) { fallSaid = impactAt; out.push({ k: 'fall', at: t }); impactAt = 0; freeAt = 0; }
        if (impactAt && t - impactAt > o.fallStillMs + o.fallWinMs) impactAt = 0;
      }
      // NO MOVEMENT for a long time (inactivity), said once per still stretch.
      if (!stillSaid && t - lastMotion >= o.stillMs) { stillSaid = true; out.push({ k: 'still', at: t }); }
      return out;
    }
    return { feed, lastMotion: () => lastMotion, dark: () => darkSaid };
  }

  // Should a WATCH seat ask peer `pid` to park the camera it sends here? Everything it has not opened, unless:
  //   - it records (a recording keeps every picture live: a frozen feed must never be baked into a file);
  //   - it is its row's head or heir AND the room reaches past its row (it composes the row's faces for the rest of the room;
  //     the room's picture must not depend on what one watcher opened). A room that is one row needs no composing.
  function wantsPark(pid, ctx) {
    if (!ctx || !ctx.watch || ctx.recording) return false;
    if (ctx.cell && (ctx.cell.i === 0 || ctx.cell.i === 1) && ctx.beyondRow) return false;
    return !(ctx.opened && ctx.opened.has(pid));
  }

  // ---- the part -----------------------------------------------------------------
  // host (the page's core): {
  //   T, camera, watch            the table and the two modes
  //   myId(), peers()             my id; the peers map (pid -> { id, dc, remoteParkMain, ... })
  //   send(p, msg)                one frame on that peer's open channel
  //   status(), beat()            my status object; send my beat now
  //   camOn(), look(), thumb(lv)  my camera is on; a look at it ({ score, lum, acc } | null); a still blurred to lv
  //                               ({ w, h, t, d } | null)
  //   myBlur()                    the blur level my sent camera video wears (0 clear, 1 min, 2 max); -1: it sends no camera
  //   recording(), record(on)     my own meeting recorder: is it on; start or stop it (a promise; a string answer is why not)
  //   park()                      re-send my parks (deltas only)
  //   listen(on), mic(on)         my own sound: hear the room or not (local only); my microphone
  //   people(), blurOf(pid)       the room as the core holds it; the level I must draw that person's picture at
  //   log(s)                      the debug trace
  // }
  function make(host) {
    const T = host.T || {};
    const opened = new Set();         // WATCH: the cameras this seat has opened (full video)
    const thumbs = new Map();         // WATCH: pid -> { at, w, h, d }
    const stats = { asks: 0, sent: 0, got: 0, why: '' };   // what this seat did (debug export, tests)
    let det = null, timer = null, thumbBusy = false, evN = 0, motionBeatAt = 0, listening = true, lastEvents = [];
    const cw = () => { const s = host.status(); if (!s.cw) s.cw = { on: 1, m: 0 }; return s.cw; };

    function say(ev) {
      const c = cw();
      evN += 1;
      c.ev = { k: ev.k, at: Date.now(), n: evN };
      if (ev.k === 'dark') c.dark = 1;
      if (ev.k === 'live') delete c.dark;
      lastEvents.push({ k: ev.k, at: c.ev.at, n: evN }); if (lastEvents.length > 50) lastEvents.shift();
      try { host.log('camwatch ev ' + ev.k + ' n=' + evN); } catch (e) {}
      try { host.beat(); } catch (e) {}
      // AN ALARM RINGS. A fall also presses the Doorbell of this room's owner (the handle the owner's page handed this
      // seat, js/meet-bell.js), so a caregiver whose GifOS is closed is rung, not only a Monitor that is open. One ring
      // per fall; the Doorbell's own cool-down and proof of work bound the rest.
      if (ev.k === 'fall' && host.camera && typeof host.ring === 'function') {
        Promise.resolve().then(() => host.ring('fall')).then((r) => { stats.rang = (stats.rang | 0) + 1; stats.ring = String(r); try { host.log('camwatch ring fall ' + r); } catch (e) {} }, () => {});
      }
    }

    async function cameraLook() {
      if (!host.camOn()) { if (det) { det = null; const s = host.status(); if (s.cw) { delete s.cw; try { host.beat(); } catch (e) {} } } return; }
      if (!det) {
        det = detector({ stillMs: T.CAM_STILL_MS, fallStillMs: T.CAM_FALL_STILL_MS, fallWinMs: T.CAM_FALL_WIN_MS, darkMs: T.CAM_DARK_MS });
        cw(); try { host.beat(); } catch (e) {}
      }
      let l = null;
      try { l = await host.look(); } catch (e) { l = null; }
      const now = Date.now();
      if (host.debug && l) { const r = stats.looks || (stats.looks = []); r.push([Math.round((l.score || 0) * 1000) / 1000, l.lum == null ? null : Math.round(l.lum * 100) / 100]); if (r.length > 240) r.shift(); }   // debug: the look series
      const evs = det.feed({ t: now, score: l ? l.score : NaN, lum: l ? l.lum : null, acc: l && l.acc != null ? l.acc : null });
      for (const ev of evs) say(ev);
      // The last movement rides the ordinary beat; a fresh one is said at most once per CAM_MOTION_BEAT_MS on its own.
      const m = det.lastMotion();
      const c = cw();
      if (m > (c.m || 0)) { c.m = m; if (now - motionBeatAt >= T.CAM_MOTION_BEAT_MS) { motionBeatAt = now; try { host.beat(); } catch (e) {} } }
    }

    async function cameraThumbs() {
      if (thumbBusy || !host.camOn()) return;
      const now = Date.now(), due = [];
      for (const [, p] of host.peers()) {
        if (!p || !p.remoteParkMain || !(p.thumbAsk > 0) || !p.dc || p.dc.readyState !== 'open') continue;
        if (now - (p.thumbAt || 0) >= p.thumbAsk) due.push(p);
      }
      if (!due.length) return;
      thumbBusy = true;
      try {
        const lv = host.myBlur();
        if (lv < 0) { stats.why = 'no-picture'; return; }   // my camera sends no picture now (off, a share, held): no still either
        const t = await host.thumb(lv);
        if (!t) { stats.why = 'no-still'; return; }
        stats.why = '';
        for (const p of due) { p.thumbAt = now; stats.sent++; host.send(p, { k: 'thumb', w: t.w, h: t.h, t: t.t || 'jpeg', d: t.d }); }
      } catch (e) {} finally { thumbBusy = false; }
    }

    function tick() {
      if (host.camera) { cameraLook(); cameraThumbs(); }
      if (host.watch) { try { host.park(); } catch (e) {} }
    }

    function start() {
      if (timer || !(host.camera || host.watch)) return;
      timer = setInterval(tick, T.CAM_LOOK_MS || 500);
    }

    // A frame from a peer (the page's channel dispatch hands these over).
    function onFrame(p, m) {
      if (!p || !m) return;
      if (m.k === 'thumb') {
        if (!host.watch) return;
        const t = cleanThumb(m); if (t) { stats.got++; thumbs.set(p.id, t); }
      }
    }

    // A peer's park ask carried a thumbnail period (or not): kept on the peer record the sender reads.
    function onParkAsk(p, m) { if (p) { if (m && m.park && m.th) stats.asks++; p.thumbAsk = m && m.park ? thumbAsk(m.th, T) : 0; if (!p.thumbAsk) p.thumbAt = 0; } }
    function dropPeer(pid) { thumbs.delete(pid); opened.delete(pid); }

    // WATCH: the parks this seat asks for, and the thumbnail period its park frames carry.
    function parks(pid, ctx) { return wantsPark(pid, Object.assign({ watch: host.watch, opened }, ctx || {})); }
    function thumbEvery() { return host.watch ? (T.CAM_THUMB_MS || 5000) : 0; }

    // ---- the watch contract (window.gifosWatch): what GifOS Monitor reads and asks for -------------------------------
    const ok = (x) => Object.assign({ ok: true }, x || {});
    const fail = (e) => ({ ok: false, error: String(e) });
    function state() {
      const people = [];
      for (const r of host.people()) {
        if (r.me) continue;
        const st = r.st || {};
        const c = cleanCw(st.cw);
        const th = thumbs.get(r.id) || null;
        people.push({ id: r.id, name: r.name, bot: !!r.bot, here: !!r.here, camera: !st.camOff, muted: st.muted !== false, rec: !!st.rec,
          cam: !!c, moved: c ? c.m : 0, ev: c && c.ev ? c.ev : null, dark: !!(c && c.dark), opened: opened.has(r.id),
          thumb: th, blur: host.blurOf(r.id) });
      }
      return { v: VERSION, joined: !!host.myId(), me: host.myId() || null, listening, mic: !!(host.micOn && host.micOn()), recordingHere: !!host.recording(), people };
    }
    function open(pid, on) {
      pid = String(pid || '');
      if (on === false) opened.delete(pid); else opened.add(pid);
      try { host.park(); } catch (e) {}
      return ok({ opened: Array.from(opened) });
    }
    // Record here: this seat's own meeting recorder (its notice is the meeting's record trigger for bodycam seats).
    function record(on) {
      if (!!on === !!host.recording()) return ok({ recording: !!on });
      return Promise.resolve(host.record(!!on)).then((err) => (typeof err === 'string' && err ? fail(err) : ok({ recording: !!on })), (e) => fail(e && e.message || e));
    }
    function listen(on) { listening = !!on; try { host.listen(listening); } catch (e) { return fail(e && e.message || e); } return ok({ listening }); }
    function mic(on) { try { return Promise.resolve(host.mic(!!on)).then(() => ok({ mic: !!on })); } catch (e) { return fail(e && e.message || e); } }
    // DEBUG only (the page passes force only with debug on): play an event as if this camera saw it, to test the watchers.
    function force(k) { if (!host.camera || !EVENTS[k]) return fail('Not a camera seat, or no such event.'); say({ k }); return ok({ n: evN }); }
    const api = { v: VERSION, state, open, record, listen, mic, events: () => lastEvents.slice(), stats: () => JSON.parse(JSON.stringify(stats)) };
    if (host.debug) api.force = force;

    return { start, tick, onFrame, onParkAsk, dropPeer, parks, thumbEvery, api, opened, thumbs };
  }

  GifOS.camWatch = { VERSION, EVENTS, make, detector, thumbAsk, cleanThumb, cleanCw, wantsPark };
})(typeof window !== 'undefined' ? window : globalThis);
