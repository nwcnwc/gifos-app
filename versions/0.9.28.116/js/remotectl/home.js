/*
 * remotectl/home.js — Remote Control, the home computer's end (remotectl.html at home).
 * Layer: Surfaces
 *
 * WHAT IT HOLDS: the session room (an ordinary two-seat hosted meeting only this computer hosts, js/remotectl/pair.js),
 * the session frame (this computer's own GifOS, same origin, sized to the phone), the capture of that frame (the tab,
 * cropped to the frame: one picture and one sound, whatever runs inside), the input injector, the device port that
 * gives the frame's meetings the phone's microphone and cameras, the "being used" banner and the local session log.
 *
 * ARMING. A page cannot capture itself without a real click, so the person turns on "Allow screen recording while
 * remote controlling" before leaving home, once per browser start (Chrome or Edge: tab capture of the page's own tab
 * with its sound, cropped to an element). Unarmed, a session still runs with sound, microphone and control but no
 * picture. While armed this page holds a screen wake lock: a sleeping or locked screen paints about once a second.
 *
 * WHO MAY DRIVE. Only a phone on the grant list (added by a real tap here) that signs this session's challenge with its
 * own key. Until it has, the other seat gets no picture, no sound and no input, and its tracks are not used.
 *
 * WHAT IS REFUSED over Remote Control, whoever asks: money moves, exporting or unsealing the identity, adding a device
 * (GifOS.remoteCtl.refuse in the frame's pages; js/remotectl/pair.js grant takes only a real tap). The home webcam and
 * microphone never open during a session: the frame's permissions policy denies them, and its meetings get the phone's
 * microphone and (with the awareness ability on) the phone's cameras, each only after a real tap on the phone.
 * A dropped phone never makes the frame's meeting leave: its microphone goes quiet, its camera ends.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.rcHome) return;
  var doc = root.document;
  var $ = function (id) { return doc.getElementById(id); };
  var T = function () { return GifOS.timings || {}; };
  var LOG_KEY = 'gifos_rc_log', LOG_MAX = 200;

  // ---- session state (read outside this file only through GifOS.remoteCtl) ----
  var sess = { live: false, link: 'down', dev: null, name: '', started: 0 };
  var R = null;            // the core's Remote Control routes (js/core/view/remotectl.js)
  var homeRec = null;      // { H, room, v }
  var cap = null;          // { stream, video, audio } the armed capture
  var armFail = '';        // what the browser shared instead of this tab (debug read)
  var wakeLock = null;
  var epoch = 1, recv = null, challenge = '', peerId = '', pairingDev = null;
  var viewport = { w: 390, h: 844 };
  var phoneMic = null, phoneCam = null;   // the phone's current tracks as received
  var said = { mic: false, cam: '' };     // what the phone says it sends (its own taps); a track counts only then
  var micBus = null;                      // the frame's stable microphone (WebAudio): the phone's mic when present, silence otherwise
  var logEntry = null;
  // The pages the session frame may show: the Home Screen, apps and meetings. Everything else (the store's checkout,
  // receipts, plans, the library of purchases) stays at home.
  // Only this build's own pages (a frozen older build has none of Remote Control's refusals).
  var PAGES = /^\/(?:index(?:\.html)?|run(?:\.html)?|meet(?:\.html)?|cast(?:\.html)?|rooms(?:\.html)?|)$/;
  function pageOk(w) { try { return PAGES.test(w.location.pathname) && w.location.origin === root.location.origin; } catch (e) { return false; } }

  function supported() {
    var md = root.navigator && root.navigator.mediaDevices;
    return !!(md && typeof md.getDisplayMedia === 'function' && root.CropTarget && typeof root.CropTarget.fromElement === 'function');
  }
  function say(id, text) { var el = $(id); if (el) el.textContent = text; }

  // ---- the log (append-only, local, never sent) ----
  function readLog() { try { var l = JSON.parse(root.localStorage.getItem(LOG_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  function writeLog(l) { try { root.localStorage.setItem(LOG_KEY, JSON.stringify(l.slice(-LOG_MAX))); } catch (e) {} }
  function logStart(dev, name) { logEntry = { dev: dev, name: name, start: Date.now(), end: 0, pages: [], mic: [], cam: [] }; var l = readLog(); l.push(logEntry); writeLog(l); paintLog(); }
  function logNote(kind, v) { if (!logEntry) return; var l = readLog(), e = l[l.length - 1]; if (!e || e.start !== logEntry.start) return; if (kind === 'page') { if (e.pages.length < 100) e.pages.push(String(v).slice(0, 200)); } else e[kind].push([Date.now(), v]); writeLog(l); }
  function logEnd() { if (!logEntry) return; var l = readLog(), e = l[l.length - 1]; if (e && e.start === logEntry.start) { e.end = Date.now(); writeLog(l); } logEntry = null; paintLog(); }
  function paintLog() {
    var ol = $('rc-log'); if (!ol) return;
    ol.textContent = '';
    readLog().slice(-10).reverse().forEach(function (e) {
      var li = doc.createElement('li');
      li.textContent = e.name + ': ' + new Date(e.start).toLocaleString() + (e.end ? ' to ' + new Date(e.end).toLocaleTimeString() : ' (now)') + (e.pages.length ? ', ' + e.pages.length + ' pages' : '');
      ol.appendChild(li);
    });
  }

  // ---- the device list ----
  function paintDevs() {
    var ul = $('rc-devs'); if (!ul) return;
    ul.textContent = '';
    var g = GifOS.rcPair.grants();
    if (!g.length) { var li0 = doc.createElement('li'); li0.className = 'rc-none'; li0.textContent = 'No phone yet.'; ul.appendChild(li0); }
    g.forEach(function (d) {
      var li = doc.createElement('li'), b = doc.createElement('button');
      li.textContent = d.name + ' ';
      b.type = 'button'; b.className = 'rc-btn'; b.textContent = 'Remove';
      b.onclick = function (ev) {
        if (!ev.isTrusted) return;   // a tap at this computer, never an injected one
        // REMOVE RE-KEYS: the room, its password and every grant are made new, so a removed phone (or a copied pairing
        // link) holds nothing that reaches this computer. The other phones pair again.
        endSession('removed');
        GifOS.rcPair.freshRoom();
        root.location.reload();
      };
      li.appendChild(b); ul.appendChild(li);
    });
  }

  // ---- arming: the capture of this tab, cropped to the session frame ----
  function arm() {
    if (!supported()) return Promise.reject(new Error('unsupported'));
    var md = root.navigator.mediaDevices;
    var ask = function (audio) {
      return md.getDisplayMedia({
        video: { frameRate: 15 },
        audio: audio ? { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
        preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', systemAudio: 'exclude',
      });
    };
    // A computer whose sound device will not start still sends its picture: the tab's sound is the part to lose.
    return ask(true).catch(function (e) { if (e && e.name === 'NotReadableError') return ask(false); throw e; }).then(function (s) {
      var v = s.getVideoTracks()[0], a = s.getAudioTracks()[0] || null;
      var st = v && v.getSettings ? v.getSettings() : {};
      if (!v || (st.displaySurface && st.displaySurface !== 'browser')) { s.getTracks().forEach(function (t) { t.stop(); }); armFail = st.displaySurface || 'none'; throw new Error('not-this-tab'); }
      try { v.contentHint = 'text'; } catch (e) {}
      return root.CropTarget.fromElement($('rc-frame')).then(function (ct) { return v.cropTo(ct); }).then(function () {
        cap = { stream: s, video: v, audio: a };
        v.onended = function () { disarm('the browser stopped sharing this tab'); };
        holdWake();
        if (sess.live && sess.proven) { startPicture(); banner(true); send({ t: 'armed' }); }
        return true;
      });
    });
  }
  function disarm(why) {
    if (cap) { cap.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); cap = null; }
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    var box = $('rc-arm'); if (box) box.checked = false;
    say('rc-arm-state', why ? 'Off: ' + why + '.' : 'Off.');
  }
  function holdWake() {
    try { if (root.navigator.wakeLock) root.navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }, function () {}); } catch (e) {}
  }
  doc.addEventListener('visibilitychange', function () { if (cap && !wakeLock && doc.visibilityState === 'visible') holdWake(); });

  // ---- the session frame ----
  // The frame takes the phone's viewport in CSS pixels (the phone gets its own layout), scaled down to fit this window
  // if it must: the capture is of what is painted, and touches are fractions of the frame, so both still line up.
  function sizeFrame() {
    var f = $('rc-frame'), wrap = $('rc-stagewrap'); if (!f) return;
    f.style.width = viewport.w + 'px'; f.style.height = viewport.h + 'px';
    var top = wrap ? wrap.getBoundingClientRect().top + (parseFloat(root.getComputedStyle(wrap).paddingTop) || 0) : 0;
    var k = Math.min(1, (root.innerHeight - top) / viewport.h, root.innerWidth / viewport.w);
    f.style.transformOrigin = '0 0';
    f.style.transform = k < 1 ? 'scale(' + k.toFixed(4) + ')' : '';
    if (wrap) { wrap.style.height = Math.ceil(viewport.h * k) + 'px'; wrap.style.width = Math.ceil(viewport.w * k) + 'px'; }
  }
  root.addEventListener('resize', function () { if (sess.live) sizeFrame(); });
  var bumpAt = 0;
  // what changes the screen under a finger: dialogs, sheets, menus, popovers
  var SHEETS = '[role=dialog],[role=alertdialog],[role=menu],[aria-modal=true],.dlg-backdrop,.dlg-box,.perm-modal,.sheet,.popover,.camchooser';
  function bump() { epoch++; bumpAt = Date.now(); if (sess.proven) send({ t: 'epoch', epoch: epoch }); }
  var frameWin = null;
  function frameLoaded() {
    var f = $('rc-frame'), w = null;
    try { w = f.contentWindow; void w.document; } catch (e) { w = null; }
    frameWin = w;
    bump();
    if (!w) return;
    // Pages that only move money or show purchases are not opened over Remote Control.
    if (!pageOk(w)) { frameWin = null; send({ t: 'refused', what: 'page' }); try { w.location.replace('/index.html'); } catch (e) {} return; }
    // a navigation to a page Remote Control does not show is cancelled before it starts (Navigation API), and input
    // stops the moment this page goes away
    try { if (w.navigation) w.navigation.addEventListener('navigate', function (e) { var u; try { u = new URL(e.destination.url); } catch (x) { return; } if (u.origin === root.location.origin && !PAGES.test(u.pathname)) { e.preventDefault(); send({ t: 'refused', what: 'page' }); } }); } catch (e) {}
    try { w.addEventListener('pagehide', function () { if (frameWin === w) frameWin = null; }); } catch (e) {}
    try { logNote('page', w.location.pathname + w.location.hash.replace(/([#&](?:pw|card|pair|code|k)=)[^&]*/g, '$1…')); } catch (e) {}
    installPort(w);
    // A dialog that opens or closes changes what is under the person's finger: a new epoch.
    try {
      var mo = new w.MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) {
          var nodes = [].slice.call(ms[i].addedNodes).concat([].slice.call(ms[i].removedNodes));
          if (ms[i].type === 'attributes' && ms[i].target.matches && ms[i].target.matches(SHEETS)) { bump(); return; }
          for (var j = 0; j < nodes.length; j++) { var n = nodes[j]; if (n.nodeType === 1 && n.matches && n.matches(SHEETS)) { bump(); return; } }
        }
      });
      mo.observe(w.document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    } catch (e) {}
  }
  function openFrame(path) {
    var f = $('rc-frame');
    f.onload = frameLoaded;
    f.src = path || '/index.html';
    $('rc-stagewrap').hidden = false;
  }

  // ---- the device port: the frame's meetings get the phone's microphone and cameras ----
  function micTrack() {
    if (!micBus) {
      var ac = new (root.AudioContext || root.webkitAudioContext)();
      var dest = ac.createMediaStreamDestination();
      micBus = { ac: ac, dest: dest, src: null };
    }
    try { micBus.ac.resume(); } catch (e) {}
    if (phoneMic && phoneMic.readyState === 'live' && (!micBus.src || micBus.srcTrack !== phoneMic)) {
      try { if (micBus.src) micBus.src.disconnect(); } catch (e) {}
      micBus.src = micBus.ac.createMediaStreamSource(new MediaStream([phoneMic]));
      micBus.srcTrack = phoneMic;
      micBus.src.connect(micBus.dest);
    }
    return micBus.dest.stream.getAudioTracks()[0];
  }
  var waiters = [];   // getUserMedia calls waiting for the phone's tap: { kind, facing, resolve, reject, t }
  function settleWaiters() {
    waiters = waiters.filter(function (w) {
      if (w.kind === 'audio' && phoneMic && phoneMic.readyState === 'live') { w.resolve(new MediaStream([micTrack()])); return false; }
      if (w.kind === 'video' && phoneCam && phoneCam.readyState === 'live' && (!w.facing || camFacing === w.facing)) { w.resolve(new MediaStream([phoneCam.clone()])); return false; }
      return true;
    });
  }
  var camFacing = '';
  function refuseErr(name, msg) { var e = new Error(msg); try { e.name = name; } catch (x) {} return e; }
  function installPort(w) {
    var md = w.navigator && w.navigator.mediaDevices;
    if (!md || md.__rcPort) return;
    var RC = GifOS.remoteCtl;
    md.__rcPort = true;
    md.enumerateDevices = function () {
      var out = [{ deviceId: 'default', groupId: 'rc', kind: 'audioinput', label: 'Microphone' }];
      RC.cameras().forEach(function (c) { out.push({ deviceId: c.id, groupId: 'rc', kind: 'videoinput', label: c.label }); });
      return Promise.resolve(out);
    };
    md.getUserMedia = function (c) {
      c = c || {};
      var wantA = !!c.audio, wantV = !!c.video;
      var facing = '';
      if (wantV) {
        var cams = RC.cameras();
        if (!cams.length) return Promise.reject(refuseErr('NotFoundError', 'No camera'));
        var id = c.video && c.video.deviceId && (c.video.deviceId.exact || c.video.deviceId.ideal || c.video.deviceId);
        var fm = c.video && c.video.facingMode && (c.video.facingMode.exact || c.video.facingMode.ideal || c.video.facingMode);
        var pick = cams.filter(function (x) { return x.id === id; })[0] || cams.filter(function (x) { return x.facing === fm; })[0] || cams[0];
        facing = pick.facing;
      }
      var parts = [];
      if (wantA) parts.push(askPhone('audio', ''));
      if (wantV) parts.push(askPhone('video', facing));
      return Promise.all(parts).then(function (ss) {
        var m = new MediaStream();
        ss.forEach(function (s) { s.getTracks().forEach(function (t) { m.addTrack(t); }); });
        return m;
      });
    };
    // Outside links and new windows: a GifOS page opens in the session frame; anything else opens on the phone.
    w.open = function (url) {
      var u; try { u = new URL(String(url || ''), w.location.href); } catch (e) { return null; }
      if (u.origin === root.location.origin) { if (PAGES.test(u.pathname)) { w.location.href = u.href; return w; } send({ t: 'refused', what: 'page' }); return null; }
      if (/^https?:$/.test(u.protocol)) send({ t: 'open', url: u.href.slice(0, 2000) });
      return null;
    };
  }
  // THE MICROPHONE a meeting here gets is this page's mic bus at once: silence until the phone's own mic is on, then the
  // phone's voice. When the meeting unmutes it (the track enabled) and the phone's mic is off, the phone is asked; only
  // the phone's own tap turns its mic on.
  var busOut = [], micAsked = false;
  function watchMic() {
    busOut = busOut.filter(function (t) { return t.readyState === 'live'; });
    var wanted = busOut.some(function (t) { return t.enabled; });
    if (wanted && !phoneMic && !micAsked && sess.proven) { micAsked = true; send({ t: 'ask', what: 'mic', facing: '' }); logNote('mic', 'asked'); }
    if (!wanted) micAsked = false;
  }
  function askPhone(kind, facing) {
    // each microphone handed to a meeting starts OFF (muted): only the meeting's own unmute turns it on, and that asks the phone
    if (kind === 'audio') { var mt = micTrack().clone(); mt.enabled = false; busOut.push(mt); return Promise.resolve(new MediaStream([mt])); }
    if (kind === 'video' && phoneCam && phoneCam.readyState === 'live' && camFacing === facing) return Promise.resolve(new MediaStream([phoneCam.clone()]));
    if (!sess.proven) return Promise.reject(refuseErr('NotAllowedError', 'Remote Control is not connected'));
    send({ t: 'ask', what: kind === 'audio' ? 'mic' : 'cam', facing: facing });
    logNote(kind === 'audio' ? 'mic' : 'cam', 'asked');
    return new Promise(function (resolve, reject) {
      var w = { kind: kind, facing: facing, resolve: resolve, reject: reject };
      waiters.push(w);
      setTimeout(function () {
        var i = waiters.indexOf(w);
        if (i >= 0) { waiters.splice(i, 1); reject(refuseErr('NotAllowedError', 'Not turned on at the phone')); }
      }, T().RC_ASK_MS);
    });
  }

  // ---- the injector ----
  var injected = new WeakSet();   // read only through GifOS.remoteCtl.byPerson
  function fire(w, target, type, init) {
    var Ctor = /^pointer/.test(type) ? w.PointerEvent : /^(mouse|click|dblclick|contextmenu)/.test(type) ? w.MouseEvent : /^wheel/.test(type) ? w.WheelEvent : /^key/.test(type) ? w.KeyboardEvent : w.Event;
    var ev = new Ctor(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: w }, init));
    injected.add(ev);
    return target.dispatchEvent(ev);
  }
  function at(m) {
    var w = frameWin; if (!w || !pageOk(w)) return null;
    var x = m.x * w.innerWidth, y = m.y * w.innerHeight;
    var el = w.document.elementFromPoint(x, y);
    return el ? { w: w, el: el, x: x, y: y } : null;
  }
  function pointerSeq(p, kinds, extra) {
    var base = { clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, pointerId: 1, pointerType: 'touch', isPrimary: true };
    kinds.forEach(function (k) { fire(p.w, p.el, k, Object.assign({}, base, extra || {}, /down|move/.test(k) ? { buttons: 1, button: 0 } : { buttons: 0, button: 0 })); });
  }
  function appFrameAt(p, kind) {
    // A store app's sandboxed frame: the frame's runtime posts the event to the app's own shim (only its parent may).
    if (p.el.tagName !== 'IFRAME') return false;
    var rt = p.w.GifOS && p.w.GifOS.rcRelay;
    if (typeof rt !== 'function') return false;
    var r = p.el.getBoundingClientRect();
    return rt(p.el, { t: kind, x: (p.x - r.left) / Math.max(1, r.width), y: (p.y - r.top) / Math.max(1, r.height) });
  }
  var drag = null;
  function apply(m) {
    var w = frameWin; if (!w || !pageOk(w)) return;
    if (m.t === 'tap' || m.t === 'press') {
      var p = at(m); if (!p) return;
      if (p.el.tagName === 'IFRAME') { appFrameAt(p, m.t); return; }
      pointerSeq(p, ['pointerover', 'pointerenter', 'pointerdown', 'mousedown']);
      if (m.t === 'press') fire(p.w, p.el, 'contextmenu', { clientX: p.x, clientY: p.y, button: 2 });
      pointerSeq(p, ['pointerup', 'mouseup']);
      if (m.t === 'tap') {
        var f = p.el.closest && p.el.closest('input,textarea,select,[contenteditable="true"],button,a,[tabindex]');
        if (f && f.focus) { try { f.focus(); } catch (e) {} }
        fire(p.w, p.el, 'click', { clientX: p.x, clientY: p.y, detail: 1, button: 0 });
      }
    } else if (m.t === 'drag') {
      var q = at(m); if (!q) return;
      if (m.ph === 'start') { drag = q.el; pointerSeq(q, ['pointerdown', 'mousedown']); }
      else if (m.ph === 'move' && drag) { q.el = drag; pointerSeq(q, ['pointermove', 'mousemove']); }
      else if (m.ph === 'end' && drag) { q.el = drag; pointerSeq(q, ['pointerup', 'mouseup']); drag = null; }
    } else if (m.t === 'scroll') {
      var s = at(m); if (!s) return;
      if (fire(s.w, s.el, 'wheel', { clientX: s.x, clientY: s.y, deltaX: m.dx, deltaY: m.dy, deltaMode: 0 }) === false) return;
      var el = s.el;
      while (el && el !== s.w.document.documentElement) {
        var cs = s.w.getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) { el.scrollBy(m.dx, m.dy); return; }
        el = el.parentElement;
      }
      s.w.scrollBy(m.dx, m.dy);
    } else if (m.t === 'text') {
      var d = w.document, a = d.activeElement;
      if (!a || a === d.body) return;
      if (!d.execCommand('insertText', false, m.s)) {
        if ('value' in a) { a.value += m.s; fire(w, a, 'input', { inputType: 'insertText', data: m.s }); }
      }
    } else if (m.t === 'key') {
      var d2 = w.document, t2 = d2.activeElement || d2.body;
      var codes = { Enter: 13, Backspace: 8, Delete: 46, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
      var init = { key: m.k, code: m.k, keyCode: codes[m.k], which: codes[m.k] };
      var go = fire(w, t2, 'keydown', init);
      if (go && m.k === 'Backspace') d2.execCommand('delete');
      if (go && m.k === 'Delete') d2.execCommand('forwardDelete');
      if (go && m.k === 'Enter' && t2.form && t2.tagName === 'INPUT' && t2.form.requestSubmit) t2.form.requestSubmit();
      fire(w, t2, 'keyup', init);
    }
  }

  // ---- the channel ----
  // Every frame is addressed to ONE seat (the core sends it on that seat's authenticated channel). The session belongs to
  // the seat that proved a paired device key over a challenge bound to both seats; frames from any other seat are
  // ignored, except a new proof (the phone back on a new channel proves itself again).
  function sendTo(pid, m) { return R && pid ? R.send(pid, m) : false; }
  function send(m) { return sendTo(peerId, m); }
  var counts = {};   // input verdicts (debug read)
  var chal = new Map();    // pid -> this session's challenge for that seat (one each, used once)
  function onFrame(pid, m) {
    if (!m || typeof m.t !== 'string' || !pid) return;
    if (m.t === 'hello' && typeof m.dev === 'string') {
      var n = GifOS.rcPair.challenge();
      chal.set(pid, n);
      sendTo(pid, { t: 'chal', n: n });
      return;
    }
    if (m.t === 'pair' && typeof m.dev === 'string' && m.pub && typeof m.code === 'string') {
      // first offer wins: the code is spent on it, and a second offer while the question is up is refused
      if (pairingDev || !GifOS.rcPair.codeOk(m.code)) { sendTo(pid, { t: 'no', why: 'code' }); return; }
      GifOS.rcPair.endPairing();
      GifOS.rcPair.idOf(m.pub).then(function (id) {
        if (id !== m.dev) { sendTo(pid, { t: 'no', why: 'code' }); return; }
        pairingDev = { id: id, pub: m.pub, name: String(m.name || 'Phone').slice(0, 64), pid: pid };
        say('rc-allow-name', pairingDev.name + ' — the phone shows ' + GifOS.rcPair.fingerprint(id));
        $('rc-allow').hidden = false;
      });
      return;
    }
    if (m.t === 'proof' && typeof m.dev === 'string' && typeof m.sig === 'string') {
      var c = chal.get(pid); chal.delete(pid);
      if (!c) return;
      GifOS.rcPair.verify(homeRec.room, c, m.dev, m.sig, pid, R.myId()).then(function (g) {
        if (!g) { sendTo(pid, { t: 'no', why: 'proof' }); return; }
        if (sess.live && sess.dev !== g.id && R.linked(peerId)) { sendTo(pid, { t: 'no', why: 'busy' }); return; }   // one session at a time
        startSession(g, pid, m);
      });
      return;
    }
    if (!sess.proven || pid !== peerId) return;   // nothing below for any seat but the proven one
    if (m.t === 'size' && m.w > 100 && m.w < 4000 && m.h > 100 && m.h < 4000) { viewport = { w: Math.round(m.w), h: Math.round(m.h) }; sizeFrame(); bump(); return; }
    if (m.t === 'bye') { endSession('the phone ended it'); return; }
    if (m.t === 'media') { said = { mic: !!m.mic, cam: m.cam === 'user' || m.cam === 'environment' ? m.cam : '' }; readTracks(); return; }
    var v = recv.accept(m);
    // an aimed touch that arrives before the phone can have seen the screen that replaced the one it aimed at: stale
    if (v.verdict === 'apply' && /^(tap|press|scroll)$|^drag$/.test(v.m.t) && (v.m.t !== 'drag' || v.m.ph === 'start') && Date.now() - bumpAt < T().RC_SETTLE_MS) v = { verdict: 'stale', m: v.m };
    counts[v.verdict] = (counts[v.verdict] || 0) + 1;
    if (v.verdict === 'apply') { try { apply(v.m); } catch (e) { counts.err = String(e && e.message || e).slice(0, 120); } send({ t: 'ack', seq: v.m.seq }); }
    else if (v.verdict === 'stale') send({ t: 'stale', seq: v.m.seq, epoch: epoch });
  }
  function startSession(g, pid, m) {
    var resumed = sess.live && sess.dev === g.id;
    sess.live = true; sess.proven = true; sess.link = 'up'; sess.dev = g.id; sess.name = g.name; peerId = pid;
    chal.clear();
    R.proven(pid);
    recv = new GifOS.rcWire.Receiver({ epochNow: function () { return epoch; } });
    if (m.w && m.h) { viewport = { w: Math.round(m.w), h: Math.round(m.h) }; }
    sizeFrame();
    if (!resumed) { logStart(g.id, g.name); openFrame('/index.html'); }
    banner(true);
    send({ t: 'ok', epoch: epoch, armed: !!cap, w: viewport.w, h: viewport.h });
    gateMedia();
    readTracks();
  }
  // THE PICTURE AND SOUND GO ONLY TO THE PROVEN SEAT: they ride this seat's own voice and video, which the meeting sends
  // to every seat present, so they are on only while the room holds exactly this computer and the proven phone, linked.
  // Any other seat present (a removed phone, a copied pairing link) and they stop at once.
  var pictureOn = false;
  function exactRoom() { if (!R || !sess.proven) return false; var o = R.seats(); return o.length === 1 && o[0] === peerId && R.linked(peerId); }
  function gateMedia() {
    var want = !!(cap && sess.live && exactRoom());
    if (want && !pictureOn) {
      // the seat's own video is the one direct path to its row mate (a screen share would wait for the Stage feed);
      // blur and the checks apply as to any camera (aware.js sessionClear is the one exemption rule)
      var r = R.cameraIn(cap.video, 0);
      pictureOn = !!(r && r.ok !== false);
      if (pictureOn && cap.audio) R.voiceIn(cap.audio);
    } else if (!want && pictureOn) {
      try { R.cameraIn(null); } catch (e) {}
      try { R.voiceIn(null); } catch (e) {}
      pictureOn = false;
    }
  }
  function startPicture() { gateMedia(); }
  function readTracks() {
    if (!R || !peerId) return;
    var ok = exactRoom();
    var t = ok ? R.tracks(peerId) : { audio: [], video: [] };
    var mic = said.mic ? t.audio[0] || null : null, cam = said.cam ? t.video[0] || null : null;
    camFacing = said.cam;
    if (mic !== phoneMic) { phoneMic = mic; if (mic) { micTrack(); logNote('mic', 'on'); } }
    if (cam !== phoneCam) { phoneCam = cam; logNote('cam', cam ? 'on' : 'off'); }
    settleWaiters();
  }
  function endSession(why) {
    if (!sess.live) return;
    send({ t: 'bye', why: why || '' });
    sess.live = false; sess.proven = false; sess.link = 'down'; sess.dev = null;
    if (R) R.proven('');
    gateMedia();
    chal.clear();
    phoneMic = phoneCam = null; said = { mic: false, cam: '' };
    waiters.splice(0).forEach(function (w) { w.reject(refuseErr('NotAllowedError', 'Remote Control ended')); });
    var f = $('rc-frame'); if (f) { f.onload = null; f.src = 'about:blank'; }
    frameWin = null;
    $('rc-stagewrap').hidden = true;
    banner(false);
    logEnd();
    peerId = '';
  }
  function banner(on) {
    var b = $('rc-banner'); if (!b) return;
    b.hidden = !on;
    say('rc-banner-text', on ? sess.name + ' is using this computer' + (cap ? '' : ' (sound and control only: screen recording is off)') + '.' : '');
    doc.title = on ? 'In use: Remote Control' : 'Remote Control';
    $('rc-home').hidden = on;
  }
  // The link state the awareness gate reads: down while the proven seat has no authenticated channel. A new channel (the
  // phone back on a new seat) proves itself again before anything flows; the session and the frame stay meanwhile.
  function watchLink() {
    if (!sess.live || !R) return;
    var was = sess.link;
    sess.link = sess.proven && R.linked(peerId) ? 'up' : 'down';
    if (sess.link === 'down' && sess.proven && R.seats().indexOf(peerId) < 0) { sess.proven = false; if (R) R.proven(''); }
    gateMedia();
    watchMic();
    if (sess.link !== was || sess.link === 'up') readTracks();
  }

  // ---- boot ----
  function boot() {
    if (!supported()) { $('rc-unsupported').hidden = false; $('rc-arm-card').hidden = true; }
    $('rc-home').hidden = false;
    paintDevs(); paintLog();
    var aw = $('rc-aware-meet');
    if (aw) { aw.checked = GifOS.remoteCtl.allowed('meet'); aw.onchange = function (ev) { if (!ev.isTrusted) { aw.checked = !aw.checked; return; } GifOS.remoteCtl.setAllowed('meet', aw.checked); }; }
    var box = $('rc-arm');
    if (box) box.onchange = function (ev) {
      if (!ev.isTrusted) { box.checked = !!cap; return; }
      if (!box.checked) { disarm(''); return; }
      say('rc-arm-state', 'Choose Share in the browser’s prompt…');
      arm().then(function () { say('rc-arm-state', 'On. Keep this window open and in front, and the screen on.'); }, function (e) {
        armFail = armFail || String((e && (e.name + ': ' + e.message)) || e);
        box.checked = false;
        say('rc-arm-state', e && e.message === 'unsupported' ? 'This browser cannot do this: use Chrome or Edge.' : e && e.message === 'not-this-tab' ? 'Share THIS tab (Remote Control), not another one.' : 'Not on: the browser did not share this tab.');
      });
    };
    $('rc-stop').onclick = function (ev) { if (!ev.isTrusted) return; endSession('stopped at this computer'); disarm('stopped at this computer'); };
    $('rc-pair').onclick = function (ev) {
      if (!ev.isTrusted) return;
      var code = GifOS.rcPair.newCode();
      var link = GifOS.rcPair.pairLink(root.location.origin, homeRec, 'Home computer', code);
      var a = $('rc-pairlink'); a.href = link; a.textContent = link;
      var qr = $('rc-qr'); qr.textContent = '';
      try { var q = root.qrcode(0, 'M'); q.addData(link); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2 }); } catch (e) {}
      $('rc-pairbox').hidden = false;
      setTimeout(function () { if (!GifOS.rcPair.codeOk(code)) $('rc-pairbox').hidden = true; }, T().RC_PAIR_MS + 1000);
    };
    $('rc-allow-yes').onclick = function (ev) {
      if (!pairingDev) return;
      if (!GifOS.rcPair.grant(ev, pairingDev)) return;   // grant() takes only a real tap
      sendTo(pairingDev.pid, { t: 'paired' });
      pairingDev = null; $('rc-allow').hidden = true; $('rc-pairbox').hidden = true;
      paintDevs();
    };
    $('rc-allow-no').onclick = function () { if (pairingDev) sendTo(pairingDev.pid, { t: 'no', why: 'declined' }); pairingDev = null; $('rc-allow').hidden = true; };
    root.addEventListener('beforeunload', function (e) { if (cap) { e.preventDefault(); e.returnValue = ''; } });
    // The room: made once; joined while this page is open (one relay socket, nothing periodic).
    GifOS.rcPair.home(function (K) { return GifOS.net.edKeysFromSeedHex(K).then(function (k) { return k.verifier; }); }).then(function (h) {
      homeRec = h;
      root.history.replaceState(null, '', root.location.pathname + GifOS.rcPair.roomHash(h.room, h.v, root.location.hash));
      if (GifOS.rcStart) GifOS.rcStart();
    });
  }
  function attach(routes) {
    R = routes;
    R.listen(onFrame);
    setInterval(watchLink, T().RC_LINK_TICK_MS);   // a local read of the core's channel state: no network
  }

  GifOS.rcHome = {
    isShell: true,
    session: function () { return { live: sess.live, link: sess.link }; },
    injected: function (ev) { return injected.has(ev); },
    refused: function (what) { send({ t: 'refused', what: what }); logNote('page', 'refused: ' + what); },
    boot: boot, attach: attach,
    // test reads (this page's own state only)
    debug: function () { return { counts: counts, bumpAgo: bumpAt ? Date.now() - bumpAt : -1, armFail: armFail, live: sess.live, proven: !!sess.proven, link: sess.link, armed: !!cap, epoch: epoch, peer: peerId, viewport: viewport, mic: !!phoneMic, cam: !!phoneCam, picture: pictureOn }; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
