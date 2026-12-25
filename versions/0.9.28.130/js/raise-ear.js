/*
 * raise-ear.js: Raise to ear. Raise the phone to your ear and the meeting's sound moves to the earpiece and the screen
 * goes dark; put it down and the sound comes back on the speaker with the screen on.
 *
 * One concept, the sound route (js/ear-mode.js): this file only decides WHEN to pick Earpiece or Speaker, through the
 * page's own speaker switch (window.__meetPickRoute, the same as More > Speaker). Ear mode then follows the route as
 * always (dark cover on the web, the shell's screen-off in the GifOS Meet app). No second path.
 *
 *   - GifOS Meet app with a proximity sensor (GifosNative.info().proximity): fully automatic. The page asks the shell to
 *     watch the sensor ({cmd:'earwatch', on}) only while it is in a call with sound playing, an earpiece to switch to
 *     and no headset; the shell debounces near/far, turns the screen off at the ear itself and tells the page
 *     {type:'prox', near}. Near -> Earpiece, far -> Speaker.
 *   - Web (no proximity API in Chrome or Safari): opt-in "Raise to ear" (Settings, and the Speaker chooser), motion
 *     sensors only. Raised = the phone turned up to the cheek (near-vertical, screen sideways), after a real raise
 *     movement from a view pose, then held still with no touches; down = laid flat, back in front of the face, or turned
 *     far away from where it sat at the ear. iPhone Safari needs a motion permission tap (DeviceMotionEvent.requestPermission).
 *   - Never switches while a finger is on the screen or with a headset connected. Only Speaker <-> Earpiece it picked
 *     itself goes back: a route the person picked by hand is theirs.
 *   - Battery: the motion listener exists only while the setting is on, the page is in a call with sound, visible,
 *     and an earpiece is there to switch to.
 * Every threshold is in the global timings table, js/timings.js (EAR_RAISE_*, EAR_POSE_*, EAR_DOWN_*, EAR_PROX_*).
 * Decisions and near misses go to window.__raiseEarLog and, while debug logging is on, to the debug log (__avTrace).
 *
 * The detector below is pure (no DOM, no clock), so recorded and synthetic motion traces can be replayed through it.
 */
(function (root) {
  'use strict';
  var R2D = 180 / Math.PI;

  function hyp3(a, b, c) { return Math.sqrt(a * a + b * b + c * c); }
  function angle(u, v) { var d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; return Math.acos(Math.max(-1, Math.min(1, d))) * R2D; }
  function num(x) { return typeof x === 'number' && isFinite(x); }

  // ---- the detector --------------------------------------------------------------------------------------------------
  // T: the timings table (GifOS.timings). o.flip: the platform reports accelerationIncludingGravity with the opposite
  // sign (iOS Safari: flat face up reads z = -9.8); after the flip, flat face up is z = +g and upright portrait is y = +g.
  // o.decide(kind, info): kind 'ear' (raised and held) or 'down'. o.log(rec): every decision and every near miss.
  function detector(T, o) {
    o = o || {};
    var flip = !!o.flip, decide = o.decide || function () {}, log = o.log || function () {};
    var gl, lastT, hist, stillFrom, state, enteredAt, latched, downFrom, touching, touchEnd, triedFor, blockedFor;
    function reset() {
      gl = null; lastT = 0; hist = []; stillFrom = 0; state = 'idle'; enteredAt = 0; latched = null; downFrom = 0;
      triedFor = -1; blockedFor = -1;
    }
    touching = 0; touchEnd = -1e15;
    reset();

    function earPose(h) { var u = h.u, r = Math.abs(h.roll); return Math.abs(u[2]) <= T.EAR_POSE_Z_MAX && u[1] >= T.EAR_POSE_Y_MIN && r >= T.EAR_POSE_ROLL_MIN && r <= T.EAR_POSE_ROLL_MAX; }
    // screen toward the face: upright-ish and tilted back, or lying face up (picked up from a table)
    function viewPose(h) { var u = h.u; return u[2] >= T.EAR_VIEW_Z_MIN && (Math.abs(h.roll) <= T.EAR_VIEW_ROLL_MAX || u[2] >= T.EAR_DOWN_FLAT_Z); }
    function feat(h) { return { z: +h.u[2].toFixed(2), y: +h.u[1].toFixed(2), roll: Math.round(h.roll), rot: Math.round(h.rot), lin: +h.lin.toFixed(2) }; }

    // A still run in the ear pose has lasted EAR_RAISE_STILL_MS: was it a raise?
    function candidate(h) {
      var t = h.t, w0 = stillFrom - T.EAR_RAISE_WINDOW_MS, gy = false, pr = 0, pl = 0, arm = null, first = null;
      for (var i = 0; i < hist.length; i++) {
        var x = hist[i];
        if (x.t >= w0 && x.t <= stillFrom) { if (x.gyro && x.rot > pr) pr = x.rot; if (x.gyro) gy = true; if (x.lin > pl) pl = x.lin; if (!first) first = x; }
        if (x.t >= w0 - T.EAR_RAISE_ARM_MS && x.t <= stillFrom && x.view && (!arm || angle(h.u, x.u) > angle(h.u, arm.u))) arm = x;   // the view pose farthest from the ear pose
      }
      // which way the phone went: a raise goes up or level (chest or face height to the ear); a pocket goes down
      var v = 0, vmin = 0, vmax = 0;
      for (var j = 0; j < hist.length; j++) { var y = hist[j]; if (y.t > w0 && y.t <= stillFrom) { v += y.av * y.dt / 1000; if (v < vmin) vmin = v; if (v > vmax) vmax = v; } }
      var touchArm = touching > 0 || touchEnd >= stillFrom - T.EAR_RAISE_TOUCH_ARM_MS;
      var ref = arm || first || h, turn = angle(h.u, ref.u);
      var miss = [];
      if (!arm && !touchArm) miss.push('not armed');
      // the turn rate needs a gyroscope (it sees the turn toward the cheek, which gravity cannot); without one the turn
      // of the attitude inside the window, the acceleration and the stillness carry the decision
      if (gy && pr < T.EAR_RAISE_ROT_MIN) miss.push('rot ' + Math.round(pr));
      if (pl < T.EAR_RAISE_LIN_MIN) miss.push('lin ' + pl.toFixed(1));
      if (turn < T.EAR_RAISE_TURN_MIN) miss.push('turn ' + Math.round(turn));
      if (vmin < -T.EAR_RAISE_DROP_V && -vmin > vmax) miss.push('went down ' + vmin.toFixed(2));
      var info = Object.assign(feat(h), { peakRot: gy ? Math.round(pr) : null, peakLin: +pl.toFixed(2), turn: Math.round(turn), vUp: +vmax.toFixed(2), vDown: +vmin.toFixed(2), arm: arm ? 'view' : touchArm ? 'touch' : '' });
      if (miss.length) { if (triedFor !== stillFrom) { triedFor = stillFrom; log({ t: t, e: 'miss', why: miss.join(', '), f: info }); } return; }
      // a real raise, held still: wait for the fingers (never switch under a touch)
      if (touching > 0 || t - touchEnd < T.EAR_RAISE_NO_TOUCH_MS) { if (blockedFor !== stillFrom) { blockedFor = stillFrom; log({ t: t, e: 'wait', why: 'touch', f: info }); } return; }
      triedFor = stillFrom;
      state = 'ear'; enteredAt = t; latched = h.u; downFrom = 0;
      log({ t: t, e: 'ear', why: 'raised', f: info });
      decide('ear', info);
    }

    function atEar(h) {
      var t = h.t;
      if (!latched) { latched = h.u; enteredAt = t; }
      if (t - enteredAt < T.EAR_DOWN_DWELL_MS) return;
      var u = h.u, why = '';
      if (Math.abs(u[2]) > T.EAR_DOWN_FLAT_Z) why = 'flat';
      else if (Math.abs(h.roll) < T.EAR_DOWN_FRONT_ROLL && u[2] > T.EAR_DOWN_FRONT_Z) why = 'front';
      else if (angle(u, latched) > T.EAR_DOWN_TURN) why = 'turned ' + Math.round(angle(u, latched));
      if (!why) { downFrom = 0; return; }
      if (!downFrom) downFrom = t;
      if (t - downFrom < T.EAR_DOWN_HOLD_MS || touching > 0) return;
      state = 'idle'; stillFrom = 0; downFrom = 0; latched = null;
      var info = Object.assign(feat(h), { why: why });
      log({ t: t, e: 'down', why: why, f: info });
      decide('down', info);
    }

    // s: { t ms, gx, gy, gz (accelerationIncludingGravity, m/s2), ax, ay, az (acceleration without gravity, or null),
    //      ra, rb, rg (rotationRate alpha/beta/gamma, deg/s, or null) }
    function motion(s) {
      if (!s || !num(s.t) || !num(s.gx) || !num(s.gy) || !num(s.gz)) return;
      var sg = flip ? -1 : 1, g = [sg * s.gx, sg * s.gy, sg * s.gz], t = s.t;
      if (lastT && t <= lastT) return;
      var dt = lastT ? t - lastT : 0;
      lastT = t;
      // a gap in the readings (the page was hidden) longer than a whole raise: start the attitude afresh
      if (dt > T.EAR_RAISE_WINDOW_MS) { gl = null; dt = 0; stillFrom = 0; hist = []; }
      if (!gl) gl = g.slice();
      else { var k = 1 - Math.exp(-dt / T.EAR_RAISE_LPF_MS); for (var i = 0; i < 3; i++) gl[i] += (g[i] - gl[i]) * k; }
      var n = hyp3(gl[0], gl[1], gl[2]);
      if (n < 2) return;   // falling, or no gravity in the reading
      var u = [gl[0] / n, gl[1] / n, gl[2] / n];
      var la = (num(s.ax) && num(s.ay) && num(s.az)) ? [sg * s.ax, sg * s.ay, sg * s.az] : [g[0] - gl[0], g[1] - gl[1], g[2] - gl[2]];
      var lin = hyp3(la[0], la[1], la[2]);
      var av = la[0] * u[0] + la[1] * u[1] + la[2] * u[2];   // up/down part (u points up: the reading at rest is the push of the floor)
      var rot, gyro = num(s.ra) && num(s.rb) && num(s.rg);
      if (gyro) rot = hyp3(s.ra, s.rb, s.rg);
      else { var p = hist[hist.length - 1]; rot = p && dt > 0 ? angle(u, p.u) / (dt / 1000) : 0; }   // no gyroscope: the gravity vector's own turn
      var h = { t: t, u: u, lin: lin, av: av, dt: dt, rot: rot, gyro: gyro, roll: Math.atan2(u[0], u[1]) * R2D };
      h.view = viewPose(h);
      hist.push(h);
      // keep the raise window and the look before it, counted from the stillness while a finger is waited for
      var anchor = stillFrom && t - stillFrom <= T.EAR_RAISE_TOUCH_ARM_MS ? stillFrom : t;
      while (hist.length && hist[0].t < anchor - T.EAR_RAISE_WINDOW_MS - T.EAR_RAISE_ARM_MS) hist.shift();
      var still = rot < T.EAR_STILL_ROT_MAX && lin < T.EAR_STILL_LIN_MAX;
      if (!still) stillFrom = 0; else if (!stillFrom) stillFrom = t;
      if (state === 'ear') { atEar(h); return; }
      if (stillFrom && t - stillFrom >= T.EAR_RAISE_STILL_MS && earPose(h) && triedFor !== stillFrom) candidate(h);
    }
    // n: fingers on the screen now
    function touches(n, t) { var was = touching; touching = Math.max(0, n | 0); if (was > 0 && touching === 0) touchEnd = t; if (touching > 0) touchEnd = t; }
    // the route moved under us (a hand pick): start over from where the phone is now
    // (at the ear: the pose is latched from the next sample)
    function set(st) { state = st === 'ear' ? 'ear' : 'idle'; enteredAt = 0; downFrom = 0; stillFrom = 0; latched = null; }
    return { motion: motion, touches: touches, reset: reset, set: set, state: function () { return state; } };
  }

  // A headset (wired, Bluetooth, USB) in an enumerateDevices list. Android Chrome names its rows in English ('Wired
  // headset', 'Bluetooth headset', 'USB headset'); the phone's own rows are 'Default', 'Speakerphone', 'Headset earpiece'.
  // An iPhone lists outputs 'Speaker' and 'Receiver' (with a mic held) and any other output is something connected.
  var BUILTIN = /^(default|communications|speakerphone|headset earpiece|speaker|receiver|iphone microphone|ipad microphone|built-in .*|.*\bmicrophone)$/i;
  var HEADSET = /head(set|phone)|bluetooth|\busb\b|wired|airpods|buds|hands.?free|hearing|\bcar\b/i;
  function headsetIn(list) {
    var outs = [], iosLike = false;
    for (var i = 0; i < (list || []).length; i++) {
      var d = list[i]; if (!d || (d.kind !== 'audioinput' && d.kind !== 'audiooutput')) continue;
      var l = String(d.label || '').trim();
      if (!l || d.deviceId === 'default' || d.deviceId === 'communications') continue;
      if (/^headset earpiece$/i.test(l)) continue;
      if (HEADSET.test(l)) return true;
      if (d.kind === 'audiooutput') { if (/^(speaker|receiver)$/i.test(l)) iosLike = true; else outs.push(l); }
    }
    return iosLike && outs.some(function (l) { return !BUILTIN.test(l); });
  }

  if (typeof module === 'object' && module.exports) { module.exports = { detector: detector, headsetIn: headsetIn }; return; }

  // ---- the page ---------------------------------------------------------------------------------------------------------
  if (root.__raiseEar) return;
  var GifOS = root.GifOS = root.GifOS || {};
  var T = GifOS.timings;
  var KEY = 'gifos_raise_ear';   // 'on' / 'off' (this device only); nothing stored = off
  var doc = root.document;
  function txt(key, en) { var L = GifOS.i18n; try { if (L && L.ui() !== 'en' && L.has('meet.' + key)) return L.t('meet.' + key); } catch (e) {} return en; }
  function call(fn) { try { return typeof root[fn] === 'function' ? root[fn]() : undefined; } catch (e) { return undefined; } }
  function routeNow() { return call('__meetRoute') || 'media'; }
  function routesNow() { return call('__meetRoutes') || []; }
  function pick(to) { try { return typeof root.__meetPickRoute === 'function' && root.__meetPickRoute(to) === true; } catch (e) { return false; } }
  function soundOn() { var s = call('__meetSpeaker'); return !!(s && s.voice && s.voice.some(Boolean)); }
  function N() { return root.GifosNative; }
  function nativeProx() { var n = N(); try { return !!(n && n.info && n.info().proximity === true); } catch (e) { return false; } }
  var ua = String((root.navigator && root.navigator.userAgent) || '');
  var IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && root.navigator && root.navigator.maxTouchPoints > 1);
  var MOTION = typeof root.DeviceMotionEvent === 'function';
  var NEEDS_PERM = MOTION && typeof root.DeviceMotionEvent.requestPermission === 'function';
  function phone() { try { return root.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } }

  var st = { on: false, perm: NEEDS_PERM ? 'ask' : 'yes', listening: false, watch: false, auto: false, headset: false, gate: '', samples: 0, decisions: 0 };
  try { st.on = root.localStorage.getItem(KEY) === 'on'; } catch (e) {}
  var ring = root.__raiseEarLog = [];
  function note(rec) {
    rec = Object.assign({ wall: Date.now() }, rec);
    ring.push(rec); if (ring.length > 300) ring.splice(0, ring.length - 300);
    var av = root.__avTrace;   // the debug log's own-media ring (exists while debug logging is on)
    if (av && av.push) { try { av.push(Object.assign({ t: Date.now(), e: 'raiseear' }, { k: rec.e, why: rec.why, f: rec.f, route: rec.route })); if (av.length > 2000) av.splice(0, av.length - 2000); } catch (e) {} }
  }

  // The one place a decision becomes a route pick. Only Speaker -> Earpiece, and back only if this file made that move.
  function act(kind, info, src) {
    st.decisions++;
    var r = routeNow();
    if (kind === 'ear') {
      if (r === 'earpiece') { note({ e: 'act', why: src + ' ear: already earpiece', route: r }); return; }
      var ok = pick('earpiece'); st.auto = ok;
      note({ e: 'act', why: src + ' ear -> earpiece ' + (ok ? 'picked' : 'NO PICK'), route: r, f: info });
    } else {
      if (!st.auto) { note({ e: 'act', why: src + ' down: route ' + r + ' was not ours', route: r }); return; }
      st.auto = false;
      if (r !== 'earpiece') { note({ e: 'act', why: src + ' down: route already ' + r, route: r }); return; }
      var ok2 = pick('speaker');
      note({ e: 'act', why: src + ' down -> speaker ' + (ok2 ? 'picked' : 'NO PICK'), route: r, f: info });
    }
  }

  var det = detector(T, { flip: IOS, log: function (r) { note(r); }, decide: function (k, i) { act(k, i, 'motion'); } });
  var fingers = new Set();
  function perfNow() { return root.performance ? root.performance.now() : Date.now(); }
  function onPtr(e) {
    if (e.pointerType && e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (e.type === 'pointerdown') fingers.add(e.pointerId); else fingers.delete(e.pointerId);
    det.touches(fingers.size, perfNow());
  }
  ['pointerdown', 'pointerup', 'pointercancel'].forEach(function (n) { root.addEventListener(n, onPtr, { capture: true, passive: true }); });
  function onMotion(e) {
    var g = e.accelerationIncludingGravity, a = e.acceleration, r = e.rotationRate;
    if (!g) return;
    st.samples++;
    if (st.perm !== 'yes') { st.perm = 'yes'; note({ e: 'perm', why: 'motion arrives' }); paintAllow(); }
    det.motion({ t: perfNow(), gx: g.x, gy: g.y, gz: g.z, ax: a ? a.x : null, ay: a ? a.y : null, az: a ? a.z : null,
      ra: r ? r.alpha : null, rb: r ? r.beta : null, rg: r ? r.gamma : null });
  }
  function listen(on) {
    if (on === st.listening) return;
    st.listening = on; st.listenAt = Date.now();
    if (on) {
      root.addEventListener('devicemotion', onMotion, { passive: true });
      if (st.auto && routeNow() === 'earpiece') det.set('ear');   // back after a pause at the ear: watch for the put-down
    }
    else { root.removeEventListener('devicemotion', onMotion); det.reset(); }
    note({ e: on ? 'listen' : 'stop', why: st.gate });
  }
  function watch(on) {   // the app's proximity watch
    if (on === st.watch) return;
    st.watch = on;
    if (!on) pendingProx = null;   // a reading parked under a finger never outlives the watch it came from
    try { var n = N(); if (n && n.earWatch) n.earWatch(on, { nearMs: T.EAR_PROX_NEAR_MS, farMs: T.EAR_PROX_FAR_MS }); } catch (e) {}
    note({ e: on ? 'watch' : 'unwatch', why: st.gate });
  }
  root.addEventListener('gifosnative', function (ev) {
    var d = ev && ev.detail; if (!d || d.type !== 'prox' || !st.watch) return;
    if (fingers.size) { note({ e: 'wait', why: 'prox ' + (d.near ? 'near' : 'far') + ' under a touch' }); pendingProx = d.near; return; }
    pendingProx = null;   // the latest reading wins: a parked older one is never played after it
    act(d.near ? 'ear' : 'down', { near: !!d.near }, 'prox');
  });
  var pendingProx = null;

  function refreshHeadset() {
    var md = root.navigator && root.navigator.mediaDevices;
    if (!md || typeof md.enumerateDevices !== 'function') return;
    md.enumerateDevices().then(function (l) { var h = headsetIn(l); if (h !== st.headset) { st.headset = h; note({ e: 'headset', why: String(h) }); } }, function () {});
  }
  try { root.navigator.mediaDevices.addEventListener('devicechange', refreshHeadset); } catch (e) {}

  var was = 'media';
  function tick() {
    var rs = routesNow(), r = routeNow();
    var can = rs.indexOf('earpiece') >= 0 && rs.indexOf('speaker') >= 0;
    if (can && !st.checkedHs) { st.checkedHs = true; refreshHeadset(); }
    // a route change this file did not make (a hand pick, a headset, the mic let go) ends its claim on the route
    // ('media' is passing: Android reopens the mic on the picked row, and a let-go mic keeps the earpiece switched off)
    if (r !== was && st.auto && (r === 'speaker' || r === 'call')) { st.auto = false; det.set('idle'); note({ e: 'hand', why: was + ' -> ' + r }); }
    was = r;
    var why = !can ? 'no earpiece' : st.headset ? 'headset' : !soundOn() ? 'no sound' : '';
    if (nativeProx()) {
      st.gate = why;
      watch(!why);
      if (!why && pendingProx !== null && !fingers.size) { var p = pendingProx; pendingProx = null; act(p ? 'ear' : 'down', { near: p }, 'prox'); }
      return;
    }
    if (!why && !st.on) why = 'off';
    if (!why && (!MOTION || !phone())) why = 'no motion sensor';
    if (!why && st.perm === 'denied') why = 'motion denied';
    if (!why && doc.visibilityState !== 'visible') why = 'hidden';
    st.gate = why;
    listen(!why);
    paintAllow();
  }

  // iPhone: motion needs a permission asked from a tap (the Settings switch, the chooser row, or the Allow pill).
  function askPerm() {
    if (!NEEDS_PERM || st.perm === 'yes') return Promise.resolve(st.perm === 'yes');
    return root.DeviceMotionEvent.requestPermission().then(function (s) { st.perm = s === 'granted' ? 'yes' : 'denied'; note({ e: 'perm', why: s }); tick(); return st.perm === 'yes'; },
      function (e) { note({ e: 'perm', why: 'error ' + (e && e.name) }); return false; });
  }
  // A first ask with no tap: Chrome answers 'granted' at once; Safari answers it only when the person allowed this site
  // before, and otherwise refuses an ask without a tap (the switch, the chooser row or the Allow pill asks again in a tap).
  if (NEEDS_PERM) {
    try {
      root.DeviceMotionEvent.requestPermission().then(function (s) { if (s === 'granted' && st.perm !== 'yes') { st.perm = 'yes'; note({ e: 'perm', why: 'granted (no tap)' }); tick(); } },
        function () {});
    } catch (e) {}
  }
  var allow = null;
  function paintAllow() {
    // listening, yet no motion arrives: the browser waits for a permission asked from a tap (iPhone)
    var need = NEEDS_PERM && st.on && st.listening && st.perm === 'ask' && st.samples === 0 && Date.now() - st.listenAt > T.EAR_POLL_MS * 2;
    if (need && !allow) {
      allow = doc.createElement('button');
      allow.type = 'button'; allow.id = 'raiseear-allow';
      allow.textContent = txt('raiseEarAllow', 'Raise to ear: tap to allow motion');
      allow.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:calc(12px + env(safe-area-inset-top,0px));z-index:2147483640;' +
        'padding:8px 14px;border-radius:20px;border:1px solid rgba(255,255,255,.25);background:rgba(20,20,26,.92);color:#fff;font:600 14px system-ui,sans-serif;min-height:40px';
      allow.onclick = function () { askPerm(); };
    }
    if (allow) { if (need && !allow.parentNode) doc.body.appendChild(allow); else if (!need && allow.parentNode) allow.parentNode.removeChild(allow); }
  }

  function setOn(on) {
    st.on = !!on;
    try { root.localStorage.setItem(KEY, st.on ? 'on' : 'off'); } catch (e) {}
    note({ e: 'setting', why: st.on ? 'on' : 'off' });
    if (st.on) askPerm();   // inside the tap that turned it on (iPhone asks once)
    if (!st.on && st.auto) { st.auto = false; }
    paintSetting();
    tick();
  }
  // Settings -> Audio and video: one switch, built here (no page markup), only on a phone with motion sensors (the app has
  // its sensor and needs no switch)
  function paintSetting() {
    if (nativeProx() || !MOTION || !phone()) return;
    var g = doc.getElementById('set-g-av');
    if (!g) return;
    var row = doc.getElementById('set-raiseear'), box;
    if (!row) {
      row = doc.createElement('div');
      row.className = 'set-row set-wide'; row.id = 'set-raiseear'; row.setAttribute('data-scope', 'device');
      var lab = doc.createElement('label'); lab.className = 'rec-opt';
      box = doc.createElement('input'); box.type = 'checkbox'; box.id = 'raiseear'; box.setAttribute('role', 'switch');
      var sp = doc.createElement('span'), b = doc.createElement('b'), sm = doc.createElement('small'), help = doc.createElement('small');
      b.textContent = txt('setRaiseEar', 'Raise to ear') + ' ';
      sm.textContent = txt('setScopeDevice', 'This device only');
      help.textContent = txt('setRaiseEarHelp', 'In a call, raise the phone to your ear: the sound moves to the earpiece and the screen goes dark. Put it down and the sound comes back on the speaker. It reads the phone\'s motion sensors only during a call, and never switches while you touch the screen or with a headset connected.');
      b.appendChild(sm); sp.appendChild(b); sp.appendChild(help); lab.appendChild(box); lab.appendChild(sp); row.appendChild(lab);
      g.appendChild(row);
      box.addEventListener('change', function () { setOn(box.checked); });
    }
    box = doc.getElementById('raiseear');
    if (box) box.checked = st.on;
  }
  // The Speaker chooser's own row (plane-browser openSpkChooser calls this with the chooser and its row maker)
  function chooserRow(el, devRow) {
    if (nativeProx() || !MOTION || !phone() || routesNow().indexOf('earpiece') < 0) return;
    var b = devRow(txt('raiseEarRow', 'Raise to ear (automatic)'), st.on, function () { setOn(!st.on); b.setAttribute('aria-checked', String(st.on)); });
    b.setAttribute('role', 'menuitemcheckbox');
    b.id = 'raiseear-row';
    el.appendChild(b);
  }

  root.setInterval(tick, T.EAR_POLL_MS);
  // a hidden page gets no pointerup for a finger that was down: forget the fingers, or every later reading waits for good
  doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'hidden' && fingers.size) { fingers.clear(); det.touches(0, perfNow()); } tick(); });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', paintSetting); else paintSetting();

  root.__raiseEar = {
    chooserRow: chooserRow,
    set: setOn,
    // Ear mode keeps the screen on while the motion detector needs it to see the phone come down (web only)
    keepAwake: function () { return st.listening && st.auto; },
    state: function () { return { on: st.on, perm: st.perm, listening: st.listening, watch: st.watch, auto: st.auto, headset: st.headset, gate: st.gate, at: det.state(), samples: st.samples, decisions: st.decisions, route: routeNow(), native: nativeProx() }; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
