/*
 * remotectl/phone.js — Remote Control, the phone's end (remotectl.html on the phone, or installed as a web app).
 * Layer: Surfaces
 *
 * The phone holds ONE peer connection: the session meeting with its own home computer. It shows the home picture full
 * screen, plays the home sound, and sends touches as fractions of that picture (js/remotectl/wire.js). Its microphone
 * and cameras turn on only by a tap here, on its own buttons or on the question the home computer sends when a meeting
 * there wants them. Every session starts with the phone's own fingerprint, face or PIN: the passkey made at pairing
 * signs the home's challenge (js/remotectl/pair.js prove), so the home itself checks the unlock happened.
 * PAIRING: opening a pairing link keeps NOTHING. Only the person's Pair tap (and, if this phone already has a home, a
 * second tap that confirms replacing it) makes the passkey and joins the one-time pairing room; the home's record is
 * kept only when that home, after its own Allow tap, sends it on the authenticated channel of the seat that proved the
 * pairing room's host key.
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
  var R = null, home = null, link = null, key = null, state = 'idle', homePid = '', pendingChal = '', homeGen = 0;   // homeGen: bumped whenever the home seat or its channel changes
  var sk = null;   // this session's key (js/remotectl/pair.js sessionKey): made at the unlock, forgotten when the session ends
  var relock = false;   // the home's idle lock (RC_IDLE_MS): the session stays on; touch waits for this phone's unlock
  var sender = null, video = null, audio = null, micTrack = null, camTrack = null, camFacing = 'user', camWait = null, camSaid = false;
  var stats = { acks: 0, stale: 0, lat: [], refused: [] };

  // Which end this page is: a pairing link or a kept home makes it the phone; a home computer's pairing screen, or a
  // device with neither, is the home end.
  function wants() {
    if (/(?:^|[#&])pair=/.test(root.location.hash)) return true;
    if (P().pairing && P().pairing()) return false;   // this tab is a home computer's pairing screen
    if (P().grants().length) return false;            // a computer with paired phones is a home, whatever else it keeps
    return !!P().paired();
  }
  function say(t) { var el = $('rc-pstate'); if (el) el.textContent = t; }
  function startCard(text, label, go, armed) {
    $('rc-start').hidden = false;
    $('rc-start-text').textContent = text;
    var b = $('rc-connect'); b.textContent = label; b.onclick = go;
    if (armed) armButtons(['rc-connect']);
  }
  // a question's buttons answer only after RC_ARM_MS on screen: a tap aimed at the picture a moment ago never answers it
  var armT = {};
  function armButtons(ids) {
    ids.forEach(function (id) { var el = $(id); if (el) el.disabled = true; clearTimeout(armT[id]); armT[id] = setTimeout(function () { if (el) el.disabled = false; }, T().RC_ARM_MS); });
  }

  var carried = '';
  function boot() {
    carried = root.location.hash;
    $('rc-phone').hidden = false;
    doc.body.classList.add('rc-phone');
    // a pairing link is only READ here: nothing is kept until the person taps and the home allows
    link = P().readLink(root.location.hash);
    if (link) root.history.replaceState(null, '', root.location.pathname + P().roomHash('', '', carried));
    home = P().paired();
    if (link) {
      if (home) startCard('This phone already controls ' + home.name + '. Pairing with this computer REPLACES it: ' + home.name + ' will no longer be reachable from this phone.', 'Replace and pair', pairTap, true);
      else startCard('Pair this phone with your computer? Do this only while you stand at it: it then shows a code to compare with this phone. (It calls itself \u201c' + link.name + '\u201d.) You will confirm with your fingerprint, face or PIN.', 'Pair', pairTap, true);
      return;
    }
    if (!home) { startCard('Open the pairing link from your home computer’s Remote Control screen.', 'OK', function () {}); return; }
    startCard('Use ' + home.name + ' from this phone.', 'Connect', connectTap);
  }
  function pairTap(ev) {
    if (!ev || ev.isTrusted !== true || !link) return;   // the person's own tap on this phone
    // the passkey that is this phone's key, made now (a real tap); kept only once the home allows it
    P().makeKey().then(function (k) {
      key = k; state = 'pairing';
      // a pairing that never finishes leaves nothing: the pairing room's password goes at the pairing's time
      setTimeout(function () { if (state === 'pairing') { P().leavePairing(link); state = 'refused'; startCard('That pairing link ran out. Make a new one on the computer.', 'OK', function () {}); } }, T().RC_PAIR_MS);
      return P().joinPairing(link).then(function () { join(link.room, link.v, link.name); say('Compare with the computer: ' + P().fingerprint(k.id)); });
    }, function () {
      startCard('This phone needs a screen lock (fingerprint, face or PIN) to use Remote Control.', 'OK', function () {});
    });
  }
  function connectTap() {
    home = P().paired();
    if (!home) return;
    sk = null; state = 'hello'; relock = false;
    if (GifOS.meetBgfx) GifOS.meetBgfx.anew();
    if (homePid) { send({ t: 'hello', dev: home.dev }); $('rc-start').hidden = true; return; }   // already in the room (Connect again)
    join(home.room, home.v, home.name);
  }
  // the home's challenge arrived: the passkey signs it after the phone's own unlock, on a tap here (a phone browser lets
  // a passkey prompt open only from a tap)
  function unlockCard() {
    startCard(relock ? 'Locked: unlock to see your computer.' : 'Confirm it’s you to use ' + home.name + '.', 'Unlock', function (ev) {
      if (!ev || ev.isTrusted !== true || !pendingChal || !homePid) return;
      var n = pendingChal, pid = homePid, gen = homeGen, k1 = null; pendingChal = '';
      $('rc-start').hidden = true;
      // the proof is bound to the channel its challenge came on: it goes there or nowhere (a new seat or channel meanwhile
      // brings its own challenge and its own Unlock). The session key is kept only once the unlock succeeded.
      P().sessionKey().then(function (k) { k1 = k; return P().prove(home, k, n, R.myId(), pid); }).then(function (pr) { if (pid !== homePid || gen !== homeGen || !proving()) return; sk = k1; var v = vp(); pr.t = 'proof'; pr.w = v.w; pr.h = v.h; send(pr); }, function () {
        if (pid !== homePid || gen !== homeGen || !proving()) return;
        startCard(relock ? 'Still locked. The picture and touch come back after your fingerprint, face or PIN.' : 'Not unlocked. Remote Control starts only after your fingerprint, face or PIN.', 'Try again', function () { send({ t: 'hello', dev: home.dev }); });
      });
    });
  }
  // the passkey answers a challenge at the session start (hello) and for the home's idle lock (the session stays on)
  function proving() { return state === 'hello' || (state === 'on' && relock); }
  function join(room, v, name) {
    $('rc-start').hidden = true;
    say('Connecting to ' + name + '…');
    root.history.replaceState(null, '', root.location.pathname + P().roomHash(room, v, carried));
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
    if ((micTrack || camTrack) && !onlyHome()) { stopLocal(); R.voiceIn(null); R.cameraIn(null); send(mediaMsg()); say('Someone else is in the session room: microphone and camera are off.'); }   // the home learns they are off too
    if (p && p !== homePid) {   // a new channel to home (first, or after a drop): nothing flows to it until it is proven again
      homePid = p; homeGen++; pendingChal = '';
      R.proven('');
      if (state === 'pairing') send({ t: 'pair', code: link.P, dev: key.id, pub: key.pub, name: phoneName() });
      else if (home && home.dev && sk && /^(on|down|resume)$/.test(state)) { state = 'resume'; send({ t: 'hello', dev: home.dev, resume: 1 }); }
      else if (home && home.dev && state === 'hello') send({ t: 'hello', dev: home.dev });
    }
    if (!p && homePid) { homePid = ''; homeGen++; pendingChal = ''; R.proven(''); if (state === 'on') { state = 'down'; say('Reconnecting…'); } }
    if (state === 'on') showPicture();
  }
  function phoneName() { var ua = root.navigator.userAgent || ''; return /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android phone' : 'Phone'; }
  function onFrame(pid, m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'lost') { if (pid === homePid) { homePid = ''; homeGen++; pendingChal = ''; R.proven(''); if (state === 'on') { state = 'down'; say('Reconnecting…'); } } return; }   // the core: that channel is gone; the next one proves itself again
    if (!pid || pid !== homePid || !R.isHost(pid)) return;   // only the room's proven host: this phone's own home
    if (m.t === 'chal' && typeof m.n === 'string' && m.n.length <= 100 && home && proving()) { pendingChal = m.n; unlockCard(); }
    else if (m.t === 'chal' && typeof m.n === 'string' && m.n.length <= 100 && home && state === 'resume' && sk) {
      P().resumeSign(sk, home, m.n, R.myId(), pid).then(function (rsig) { var v = vp(); send({ t: 'proof', dev: home.dev, rsig: rsig, w: v.w, h: v.h }); });
    }
    else if (m.t === 'paired' && state === 'pairing' && key) {
      // the home ALLOWED this phone: keep it now (and only now), then start over on the home's own room
      state = 'paired';
      P().keep({ H: m.H, room: m.room, v: m.v }, key, String(m.name || link.name)).then(function (rec) {
        if (!rec) { state = 'refused'; startCard('Pairing failed. Make a new link on the computer.', 'OK', function () {}); return; }
        P().leavePairing(link);
        send({ t: 'kept' });
        startCard('Paired with ' + rec.name + '.', 'Continue', function () { root.location.replace(root.location.pathname + P().roomHash('', '', carried)); root.location.reload(); });
      });
    }
    else if (m.t === 'ok' && (state === 'hello' || state === 'resume' || (state === 'on' && relock))) {
      relock = false; $('rc-start').hidden = true; if (video) video.hidden = false;
      if (typeof m.w === 'number' && typeof m.h === 'number' && m.w > 0 && m.w < 4000 && m.h > 0 && m.h < 4000) shape = { w: m.w, h: m.h };
      state = 'on'; sender.setEpoch(m.epoch); sender.reconnected();
      R.proven(pid);   // the seat that answered this phone's proof: its own home
      say(m.armed ? '' : home.name + ' is not recording its screen: sound, microphone and control only.');
      showPicture();
      send(mediaMsg());
    } else if (m.t === 'no' && (state === 'resume' || (m.why === 'again' && proving()))) { sk = null; state = 'hello'; stopLocal(); R.voiceIn(null); R.cameraIn(null); paintBtns(); send({ t: 'hello', dev: home.dev }); }   // the mic and camera turn on again only by a tap   // prove again: a session key no longer good, or a channel that changed under the proof
    else if (m.t === 'no') { state = 'refused'; sk = null; relock = false; R.proven(''); stopLocal(); R.voiceIn(null); R.cameraIn(null); if (link) P().leavePairing(link); startCard(m.why === 'clash' ? 'Two devices used this pairing link, so nobody was allowed. Start again at the computer, and keep the code to yourself.' : m.why === 'code' ? 'That pairing link ran out. Make a new one on the computer.' : m.why === 'declined' ? 'The computer did not allow this phone.' : 'This phone is not allowed to use ' + (home ? home.name : 'that computer') + '. Pair it again at the computer.', 'OK', function () {}); }
    else if (state !== 'on') return;   // the session's own messages only once the session is on (never in a pairing room)
    else if (m.t === 'locked') { if (!relock) { relock = true; if (video) video.hidden = true; send({ t: 'hello', dev: home.dev }); } }   // the home asks for this phone's unlock: its challenge brings the Unlock card
    else if (m.t === 'epoch') sender.setEpoch(m.epoch);
    else if (m.t === 'armed') say('');
    else if (m.t === 'ack') { var l = sender.ack(m.seq); stats.acks++; if (l != null) { stats.lat.push(l); if (stats.lat.length > 500) stats.lat.shift(); } }
    else if (m.t === 'stale') { stats.stale++; sender.setEpoch(m.epoch); say('The screen changed: tap again.'); setTimeout(function () { say(''); }, T().BANNER_HOLD); }
    else if (m.t === 'ask') askLocal(m.what, m.facing);
    else if (m.t === 'open' && typeof m.url === 'string' && /^https?:\/\//.test(m.url)) offerOpen(m.url);
    else if (m.t === 'refused') { if (stats.refused.length < 200) stats.refused.push(String(m.what).slice(0, 20)); say(m.what === 'page' ? 'That page is not available over Remote Control.' : m.what === 'pay' ? 'Payments are not available over Remote Control. Do this at your computer.' : m.what === 'identity' ? 'Your identity cannot be exported over Remote Control.' : 'Not available over Remote Control.'); setTimeout(function () { say(''); }, T().BANNER_HOLD); }
    else if (m.t === 'bye') { state = 'ended'; sk = null; relock = false; R.proven(''); stopLocal(); R.voiceIn(null); R.cameraIn(null); startCard('The session ended' + (m.why ? ': ' + m.why : '') + '.', 'Connect again', connectTap); }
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
    if (!v && cur) { video.srcObject = null; }   // the home withdrew its picture (the idle lock): no frozen last frame stays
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
      if (state !== 'on' || relock) return;   // locked for idleness: the Unlock card first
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
    $('rc-cam').onclick = function () { setCam(camTrack || camWait ? null : camFacing); };
    $('rc-end').onclick = function () { send({ t: 'bye' }); state = 'ended'; sk = null; relock = false; R.proven(''); stopLocal(); R.voiceIn(null); R.cameraIn(null); startCard('Ended.', 'Connect again', connectTap); };
  }

  // ---- this phone's own mic and cameras: only by a tap here, and only while the session is on ----
  // A device opened while the session is not on (pairing, unlocking, reconnecting, ended) would reach nobody it should;
  // one that opens just as the session stops is closed at once.
  function sessionOn() { return state === 'on' && !!homePid && onlyHome(); }
  function dropStream(s) { try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
  function setMic(on) {
    if (on && state !== 'on') { say('The microphone turns on once the session is on.'); return; }
    if (on && !onlyHome()) { say('Someone else is in the session room: the microphone stays off.'); return; }
    if (!on) { if (micTrack) { micTrack.stop(); micTrack = null; R.voiceIn(null); } paintBtns(); send(mediaMsg()); return; }
    root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) {
      if (!sessionOn() || micTrack) { dropStream(s); return; }
      micTrack = s.getAudioTracks()[0]; R.voiceIn(micTrack); paintBtns(); send(mediaMsg());
    }, function () { say('The microphone was not allowed.'); });
  }
  // The background this phone's owner chose in a meeting (js/meet-bgfx.js) covers this camera too, and comes with the page's last
  // scripts: until they have run the camera is not opened, so the room behind never shows. Off, or the session's end, takes the tap back.
  // So does a try that failed: the phone says so, and only another tap asks again. No background chosen: nothing to wait for.
  function bgChosen() { try { return !!root.localStorage.getItem('meet.bg.v1'); } catch (e) { return false; } }
  function bgMissed() { if (camWait) { camWait = null; camSaid = true; say('Your background could not be loaded, so the camera stays off. Tap the camera button to try again.'); } }
  function camReady() { var f = camWait; camWait = null; if (f) setCam(f); }
  function setCam(facing) {
    camWait = null;
    if (camSaid) { camSaid = false; say(''); }   // what was said about the wait ends with it
    if (camTrack) { camTrack.stop(); camTrack = null; R.cameraIn(null); }
    if (!facing) { paintBtns(); send(mediaMsg()); return; }
    if (state !== 'on') { say('The camera turns on once the session is on.'); paintBtns(); return; }
    if (!onlyHome()) { say('Someone else is in the session room: the camera stays off.'); paintBtns(); return; }
    camFacing = facing;
    if (bgChosen() && root.GifOS.after && root.GifOS.after(camReady, 'camera')) { camWait = facing; camSaid = true; root.__gifosLoadGate.onMiss = bgMissed; say('The camera is starting…'); return; }
    root.navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 12 } } }).then(function (s) {
      if (!sessionOn() || camTrack) { dropStream(s); return; }
      camTrack = s.getVideoTracks()[0]; R.cameraIn(camTrack, 0); paintBtns(); send(mediaMsg());
    }, function () { say('The camera was not allowed.'); });
  }
  function paintBtns() {
    var m = $('rc-mic'), c = $('rc-cam');
    m.textContent = micTrack ? 'Mic on' : 'Mic off'; m.setAttribute('aria-pressed', micTrack ? 'true' : 'false');
    c.textContent = camTrack ? (camFacing === 'user' ? 'Front camera' : 'Back camera') : 'Camera off'; c.setAttribute('aria-pressed', camTrack ? 'true' : 'false');
  }
  // TWO QUESTIONS, two dialogs: the camera or mic one, and the link one. Neither can be answered by a tap that was on its
  // way to the picture (RC_ARM_MS), and one never takes the other's buttons.
  function askLocal(what, facing) {
    if (what !== 'mic' && what !== 'cam') return;
    if (facing !== 'environment') facing = 'user';
    if (what === 'mic' && micTrack) { send(mediaMsg()); return; }
    if (what === 'cam' && camTrack && camFacing === facing) { send(mediaMsg()); return; }
    var box = $('rc-ask');
    $('rc-ask-text').textContent = what === 'mic' ? 'The meeting on your computer wants your microphone.' : 'The meeting on your computer wants your ' + (facing === 'environment' ? 'back' : 'front') + ' camera.';
    box.hidden = false;
    armButtons(['rc-ask-yes', 'rc-ask-no']);
    $('rc-ask-yes').onclick = function (ev) { if (!ev || ev.isTrusted !== true) return; box.hidden = true; if (what === 'mic') setMic(true); else setCam(facing); };
    $('rc-ask-no').onclick = function () { box.hidden = true; };
  }
  function offerOpen(url) {
    var box = $('rc-open');
    $('rc-open-url').textContent = url;
    box.hidden = false;
    armButtons(['rc-open-yes', 'rc-open-no']);
    $('rc-open-yes').onclick = function (ev) { if (!ev || ev.isTrusted !== true) return; box.hidden = true; root.open(url, '_blank', 'noopener'); };
    $('rc-open-no').onclick = function () { box.hidden = true; };
  }
  function mediaMsg() { return { t: 'media', mic: !!micTrack, cam: camTrack ? camFacing : '' }; }
  function stopLocal() { camWait = null; if (micTrack) { micTrack.stop(); micTrack = null; } if (camTrack) { camTrack.stop(); camTrack = null; } paintBtns(); }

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
  if (wants()) GifOS.rcEnd = GifOS.rcPhone;   // else this device is the home end (js/remotectl/home.js, below this one in the page)
})(typeof window !== 'undefined' ? window : globalThis);
