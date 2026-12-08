/*
 * remotectl/phone.js — Remote Control, the phone's end (remotectl.html on the phone, or installed as a web app).
 * Layer: Surfaces
 *
 * The phone holds ONE peer connection: the session meeting with its own home computer. It shows the home picture full
 * screen, plays the home sound, and sends touches as fractions of that picture (js/remotectl/wire.js). Its microphone
 * and cameras turn on only by a tap here, on its own buttons or on the question the home computer sends when a meeting
 * there wants them. Every session starts with the phone's own fingerprint, face or PIN.
 *   tap: touch and release in place; press: hold; scroll: one finger moved; drag: hold, then move (a slider, an icon).
 * Typed text goes as committed text (phone keyboards and IME work); Enter, Backspace and the arrows as keys.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.rcPhone) return;
  var doc = root.document;
  var $ = function (id) { return doc.getElementById(id); };
  var T = function () { return GifOS.timings || {}; };
  var P = function () { return GifOS.rcPair; };
  var R = null, home = null, dev = null, pairCode = '', state = 'idle', homePid = '';
  var sender = null, video = null, audio = null, micTrack = null, camTrack = null, camFacing = 'user';
  var stats = { acks: 0, stale: 0, lat: [], refused: [] };

  function wants() {
    if (/(?:^|[#&])pair=/.test(root.location.hash)) return true;
    var homeHere = false; try { homeHere = !!root.localStorage.getItem('gifos_rc_home'); } catch (e) {}
    return !homeHere && !!P().paired();
  }
  function say(t) { var el = $('rc-pstate'); if (el) el.textContent = t; }
  function startCard(text, label, go) {
    $('rc-start').hidden = false;
    $('rc-start-text').textContent = text;
    var b = $('rc-connect'); b.textContent = label; b.onclick = go;
  }

  var carried = '';
  function boot() {
    carried = root.location.hash;
    $('rc-phone').hidden = false;
    doc.body.classList.add('rc-phone');
    var take = /(?:^|[#&])pair=/.test(root.location.hash) ? P().take(root.location.hash) : Promise.resolve(null);
    take.then(function (t) {
      if (t) { pairCode = t.code; home = t.home; root.history.replaceState(null, '', root.location.pathname + GifOS.rcPair.roomHash('', '', carried)); }
      else home = P().paired();
      if (!home) { startCard('Open the pairing link from your home computer’s Remote Control screen.', 'OK', function () {}); return; }
      if (pairCode) startCard('Pair this phone with ' + home.name + '? You will confirm with your fingerprint, face or PIN, then tap Allow on the computer.', 'Pair', pairTap);
      else startCard('Use ' + home.name + ' from this phone.', 'Connect', connectTap);
    });
  }
  function pairTap() {
    // the passkey that unlocks every session, made now (a real tap); then join the room and offer this phone's key
    P().makeUnlock().then(function () { return P().device(); }).then(function (d) { dev = d; state = 'pairing'; join(); say('Compare with the computer: ' + P().fingerprint(d.id)); }, function () {
      startCard('This phone needs a screen lock (fingerprint, face or PIN) to use Remote Control.', 'OK', function () {});
    });
  }
  function connectTap() {
    P().unlock().then(function () { return P().device(); }).then(function (d) { dev = d; state = 'hello'; join(); }, function () {
      startCard('Not unlocked. Remote Control starts only after your fingerprint, face or PIN.', 'Try again', connectTap);
    });
  }
  function join() {
    $('rc-start').hidden = true;
    say('Connecting to ' + home.name + '…');
    root.history.replaceState(null, '', root.location.pathname + GifOS.rcPair.roomHash(home.room, home.v, carried));
    if (GifOS.rcStart) GifOS.rcStart();
  }

  // frames go to the home seat only; the home seat is one that proved the room's host key (only the paired home holds it)
  function send(m) { return R && homePid ? R.send(homePid, m) : false; }
  function homeSeat() { var o = R.seats(); for (var i = 0; i < o.length; i++) if (R.isHost(o[i]) && R.linked(o[i])) return o[i]; return ''; }
  function onlyHome() { var o = R.seats(); return o.length === 1 && o[0] === homePid; }
  function vp() { return { w: root.innerWidth, h: root.innerHeight }; }
  var helloT = null;
  function tick() {
    if (!R) return;
    var p = homeSeat();
    // this phone's mic and camera reach every seat present: they stay on only while the room is this phone and its home
    if ((micTrack || camTrack) && !onlyHome()) { stopLocal(); R.voiceIn(null); R.cameraIn(null); say('Someone else is in the session room: microphone and camera are off.'); }
    if (p && p !== homePid) {   // a new channel to home (first, or after a drop): prove again
      homePid = p;
      if (state === 'pairing') send({ t: 'pair', code: pairCode, dev: dev.id, pub: dev.pub, name: phoneName() });
      else { state = 'hello'; send({ t: 'hello', dev: dev.id }); }
    }
    if (!p && homePid) { homePid = ''; if (state === 'on') { state = 'down'; say('Reconnecting…'); } }
    if (state === 'on') showPicture();
  }
  function phoneName() { var ua = root.navigator.userAgent || ''; return /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android phone' : 'Phone'; }
  function onFrame(pid, m) {
    if (!m || typeof m.t !== 'string') return;
    if (!pid || pid !== homePid || !R.isHost(pid)) return;   // only the room's proven host: this phone's own home
    if (m.t === 'chal' && typeof m.n === 'string' && dev) {
      P().sign(dev, home.room, m.n, R.myId(), pid).then(function (sig) { var v = vp(); send({ t: 'proof', dev: dev.id, sig: sig, w: v.w, h: v.h }); });
    } else if (m.t === 'paired') { pairCode = ''; state = 'hello'; send({ t: 'hello', dev: dev.id }); }
    else if (m.t === 'ok') {
      if (m.w && m.h) shape = { w: m.w, h: m.h };
      state = 'on'; sender.setEpoch(m.epoch); sender.reconnected();
      R.proven(pid);   // the seat that answered this phone's proof: its own home
      say(m.armed ? '' : home.name + ' is not recording its screen: sound, microphone and control only.');
      showPicture();
      send(mediaMsg());
    } else if (m.t === 'no') { state = 'refused'; startCard(m.why === 'code' ? 'That pairing link ran out. Make a new one on the computer.' : m.why === 'declined' ? 'The computer did not allow this phone.' : 'This phone is not allowed to use ' + home.name + '. Pair it again at the computer.', 'OK', function () {}); }
    else if (m.t === 'epoch') sender.setEpoch(m.epoch);
    else if (m.t === 'armed') say('');
    else if (m.t === 'ack') { var l = sender.ack(m.seq); stats.acks++; if (l != null) { stats.lat.push(l); if (stats.lat.length > 500) stats.lat.shift(); } }
    else if (m.t === 'stale') { stats.stale++; sender.setEpoch(m.epoch); say('The screen changed: tap again.'); setTimeout(function () { say(''); }, T().BANNER_HOLD); }
    else if (m.t === 'ask') askLocal(m.what, m.facing);
    else if (m.t === 'open' && typeof m.url === 'string' && /^https?:\/\//.test(m.url)) offerOpen(m.url);
    else if (m.t === 'refused') { stats.refused.push(m.what); say(m.what === 'page' ? 'That page is not available over Remote Control.' : m.what === 'pay' ? 'Payments are not available over Remote Control. Do this at your computer.' : m.what === 'identity' ? 'Your identity cannot be exported over Remote Control.' : 'Not available over Remote Control.'); setTimeout(function () { say(''); }, T().BANNER_HOLD); }
    else if (m.t === 'bye') { state = 'ended'; startCard('The session ended' + (m.why ? ': ' + m.why : '') + '.', 'Connect again', connectTap); }
  }
  // THE HOME PICTURE among the video the home seat sends: the meeting may also send this seat packed pictures (every seat
  // carries media). The session frame has this phone's own shape, so the picture is the track whose frames have the
  // shape of this screen; each candidate is measured once on a detached video element.
  var cands = new Map(), shape = { w: 0, h: 0 };
  function pickPicture(list) {
    var best = null, bestScore = Infinity, want = shape.w && shape.h ? shape.w / shape.h : root.innerWidth / Math.max(1, root.innerHeight);
    list.forEach(function (tr) {
      var el = cands.get(tr);
      if (!el) { el = doc.createElement('video'); el.muted = true; el.playsInline = true; el.srcObject = new MediaStream([tr]); el.play().catch(function () {}); cands.set(tr, el); }
      if (!el.videoWidth || !el.videoHeight) return;
      var score = Math.abs(el.videoWidth / el.videoHeight - want);
      if (score < bestScore) { bestScore = score; best = tr; }
    });
    cands.forEach(function (el, tr) { if (list.indexOf(tr) < 0) { el.srcObject = null; cands.delete(tr); } });
    return best;
  }
  function pictureDebug() { var out = []; cands.forEach(function (el, tr) { out.push({ id: tr.id.slice(0, 8), w: el.videoWidth, h: el.videoHeight, shown: !!(video && video.srcObject && video.srcObject.getVideoTracks()[0] === tr) }); }); return out; }
  function showPicture() {
    if (!R || !homePid) return;
    var t = R.tracks(homePid);
    var v = pickPicture(t.video);
    if (!video) { video = doc.createElement('video'); video.autoplay = true; video.playsInline = true; video.muted = true; $('stagefeed').appendChild(video); }
    var cur = video.srcObject && video.srcObject.getVideoTracks()[0];
    if (v && cur !== v) { video.srcObject = new MediaStream([v]); video.play().catch(function () {}); }
    var a = t.audio[0] || null;
    if (!audio) { audio = doc.createElement('audio'); audio.autoplay = true; doc.body.appendChild(audio); }
    var ca = audio.srcObject && audio.srcObject.getAudioTracks()[0];
    if (a && ca !== a) { audio.srcObject = new MediaStream([a]); audio.play().catch(function () {}); }
  }

  // ---- touch -> wire ----
  function frac(ev) {
    // where in the picture (object-fit: contain), as fractions of the home frame
    var r = video ? video.getBoundingClientRect() : $('rc-touch').getBoundingClientRect();
    var vw = (video && video.videoWidth) || r.width, vh = (video && video.videoHeight) || r.height;
    var s = Math.min(r.width / vw, r.height / vh), w = vw * s, h = vh * s, ox = r.left + (r.width - w) / 2, oy = r.top + (r.height - h) / 2;
    var x = (ev.clientX - ox) / w, y = (ev.clientY - oy) / h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return { x: x, y: y, sx: s };
  }
  var down = null;
  function ripple(ev) { var r = $('rc-ripple'); r.style.left = ev.clientX + 'px'; r.style.top = ev.clientY + 'px'; r.classList.remove('go'); void r.offsetWidth; r.classList.add('go'); }
  function wireTouch() {
    var el = $('rc-touch');
    el.addEventListener('pointerdown', function (ev) {
      if (state !== 'on') return;
      var f = frac(ev); if (!f) return;
      ev.preventDefault();
      try { el.setPointerCapture(ev.pointerId); } catch (e) {}
      down = { x0: ev.clientX, y0: ev.clientY, lx: ev.clientX, ly: ev.clientY, f: f, at: Date.now(), mode: '' };
      down.hold = setTimeout(function () { if (down && !down.mode) { down.mode = 'held'; } }, T().RC_PRESS_MS);
      ripple(ev);
    });
    el.addEventListener('pointermove', function (ev) {
      if (!down) return;
      var dx = ev.clientX - down.x0, dy = ev.clientY - down.y0, far = Math.abs(dx) + Math.abs(dy) > 10;
      if (!down.mode && far) down.mode = 'scroll';
      if (down.mode === 'held' && far) { down.mode = 'drag'; sender.push({ t: 'drag', ph: 'start', x: down.f.x, y: down.f.y }); }
      var f = frac(ev);
      if (down.mode === 'scroll' && f) { sender.push({ t: 'scroll', x: f.x, y: f.y, dx: -(ev.clientX - down.lx) / f.sx, dy: -(ev.clientY - down.ly) / f.sx }); }
      if (down.mode === 'drag' && f) sender.push({ t: 'drag', ph: 'move', x: f.x, y: f.y });
      down.lx = ev.clientX; down.ly = ev.clientY;
    });
    function up(ev) {
      if (!down) return;
      clearTimeout(down.hold);
      var f = frac(ev) || down.f;
      if (!down.mode) sender.push({ t: 'tap', x: down.f.x, y: down.f.y });
      else if (down.mode === 'held') sender.push({ t: 'press', x: down.f.x, y: down.f.y });
      else if (down.mode === 'drag') sender.push({ t: 'drag', ph: 'end', x: f.x, y: f.y });
      down = null;
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    root.addEventListener('resize', function () { if (state === 'on') { var v = vp(); send({ t: 'size', w: v.w, h: v.h }); } });
    // keyboard
    // the text bar never covers the picture: while it is open the picture and its touch area end above it
    $('rc-kb').onclick = function () { var bar = $('rc-textbar'); bar.hidden = !bar.hidden; doc.body.classList.toggle('rc-typing', !bar.hidden); if (!bar.hidden) $('rc-text').focus(); };
    $('rc-textbar').onsubmit = function (e) { e.preventDefault(); var i = $('rc-text'); if (i.value) sender.push({ t: 'text', s: i.value.slice(0, GifOS.rcWire.TEXT_MAX) }); i.value = ''; sender.push({ t: 'key', k: 'Enter' }); };
    $('rc-text').addEventListener('keydown', function (e) {
      var i = $('rc-text');
      if (!i.value && GifOS.rcWire.KEYS[e.key] && e.key !== 'Enter') { e.preventDefault(); sender.push({ t: 'key', k: e.key }); }
    });
    $('rc-text').addEventListener('input', function () {
      // committed words go as they are typed (a space or punctuation ends a word); the rest on Send
      var i = $('rc-text'), v = i.value, cut = Math.max(v.lastIndexOf(' '), v.lastIndexOf('.'), v.lastIndexOf(','));
      if (cut >= 0) { sender.push({ t: 'text', s: v.slice(0, cut + 1) }); i.value = v.slice(cut + 1); }
    });
    $('rc-mic').onclick = function () { setMic(!micTrack); };
    $('rc-cam').onclick = function () { setCam(camTrack ? null : camFacing); };
    $('rc-end').onclick = function () { send({ t: 'bye' }); state = 'ended'; stopLocal(); startCard('Ended.', 'Connect again', connectTap); };
  }

  // ---- this phone's own mic and cameras: only by a tap here ----
  function setMic(on) {
    if (on && !onlyHome()) { say('Someone else is in the session room: the microphone stays off.'); return; }
    if (!on) { if (micTrack) { micTrack.stop(); micTrack = null; R.voiceIn(null); } paintBtns(); send(mediaMsg()); return; }
    root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) {
      micTrack = s.getAudioTracks()[0]; R.voiceIn(micTrack); paintBtns(); send(mediaMsg());
    }, function () { say('The microphone was not allowed.'); });
  }
  function setCam(facing) {
    if (camTrack) { camTrack.stop(); camTrack = null; R.cameraIn(null); }
    if (!facing) { paintBtns(); send(mediaMsg()); return; }
    if (!onlyHome()) { say('Someone else is in the session room: the camera stays off.'); paintBtns(); return; }
    camFacing = facing;
    root.navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 12 } } }).then(function (s) {
      camTrack = s.getVideoTracks()[0]; R.cameraIn(camTrack, 0); paintBtns(); send(mediaMsg());
    }, function () { say('The camera was not allowed.'); });
  }
  function paintBtns() {
    var m = $('rc-mic'), c = $('rc-cam');
    m.textContent = micTrack ? 'Mic on' : 'Mic off'; m.setAttribute('aria-pressed', micTrack ? 'true' : 'false');
    c.textContent = camTrack ? (camFacing === 'user' ? 'Front camera' : 'Back camera') : 'Camera off'; c.setAttribute('aria-pressed', camTrack ? 'true' : 'false');
  }
  function askLocal(what, facing) {
    if (what === 'mic' && micTrack) { send(mediaMsg()); return; }
    if (what === 'cam' && camTrack && camFacing === facing) { send(mediaMsg()); return; }
    var box = $('rc-ask');
    $('rc-ask-text').textContent = what === 'mic' ? 'The meeting on your computer wants your microphone.' : 'The meeting on your computer wants your ' + (facing === 'environment' ? 'back' : 'front') + ' camera.';
    box.hidden = false;
    $('rc-ask-yes').onclick = function () { box.hidden = true; if (what === 'mic') setMic(true); else setCam(facing || 'user'); };
    $('rc-ask-no').onclick = function () { box.hidden = true; };
  }
  function offerOpen(url) {
    var box = $('rc-ask');
    $('rc-ask-text').textContent = 'Open this link on your phone? ' + url;
    box.hidden = false;
    $('rc-ask-yes').onclick = function () { box.hidden = true; root.open(url, '_blank', 'noopener'); };
    $('rc-ask-no').onclick = function () { box.hidden = true; };
  }
  function mediaMsg() { return { t: 'media', mic: !!micTrack, cam: camTrack ? camFacing : '' }; }
  function stopLocal() { if (micTrack) { micTrack.stop(); micTrack = null; } if (camTrack) { camTrack.stop(); camTrack = null; } paintBtns(); }

  function attach(routes) {
    R = routes;
    sender = new GifOS.rcWire.Sender({ send: send, buffered: function () { return R.buffered(homePid); } });
    R.listen(onFrame);
    wireTouch();
    paintBtns();
    setInterval(tick, T().RC_LINK_TICK_MS);
    setInterval(function () { if (sender) sender.flush(); }, T().RC_FLUSH_MS);   // moves held while the channel was busy go out once it drains
  }

  GifOS.rcPhone = { wants: wants, boot: boot, attach: attach, stats: function () { return { state: state, acks: stats.acks, stale: stats.stale, lat: stats.lat.slice(), refused: stats.refused.slice(), pictures: pictureDebug(), epoch: sender ? sender.epoch() : 0, homePid: homePid }; } };
  GifOS.rcEnd = wants() ? GifOS.rcPhone : GifOS.rcHome;
})(typeof window !== 'undefined' ? window : globalThis);
