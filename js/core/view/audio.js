/*
 * GifOS Core: part "view" for run.html, the app runtime. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * run.html runs apps: an app on its own (#id=), an app room (a link with a code) and an app-first meeting (#app=.. and its room).
 * Its meeting view is the app, the voices and the Stage: who is here, your mic, your camera (it shows on the Stage only),
 * Leave, "Full meeting" (the same meeting on meet.html, with the Rows and everything else), and the Stage picture as a
 * floating inset over the app (the view kit's stageInset, the embed's inset), for a game streamer and their audience. No
 * Row or Stadium pictures, no broadcast. This page is the app surface (GifOS.viewSurface 'app'): the core keeps a camera
 * here on the Stage only. The meeting itself is the same signed core and
 * browser media plane as the meeting page, hosted through the shared view kit (js/core/view/kit.js):
 *   - a person is heard through a real element: makeTile builds a hidden tile with a real <video> and declares it to the core, and the media
 *     plane plays its sound through that video's companion <audio> (busVolume), exactly as on the meeting page;
 *   - the mic button is a real element the view kit wires (viewKit.micControls: a tap is act.mic, the core's gates and the plane's capture);
 *   - so is the camera button (camBtn: the kit's camera choice, act.cam; the core steps the person onto the Stage at the pick);
 *   - the Stage picture is the media plane's own (paintStageStrip, in the stagefeed area this view declares: act.sink role 'strip'), at the blur the core gives the Stage;
 *   - Leave is the core's leaveMeeting; who is here and who is muted are the core's roster and status, read for drawing;
 *   - the app pane is the app runtime's (GifOS.runtime on #appmount) with its bar: name, Invite, Save, Help, Steal,
 *     abilities, Talk, Stop/Hide/Lead and full screen.
 * Every other name the core and the plane ask of the view is the kit's counted stand-in. Nothing here decides a rule:
 * who may run an app, who hosts, Talk on or off, the password and who is muted are the core's answers.
 * Layer: Views.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  GifOS.viewSurface = { name: 'app', page: 'run.html' };   // the app surface: the core keeps a camera on the Stage only here
  var K = GifOS.viewKit;
  if (!K || !GifOS.core || !(GifOS.coreParts || {}).core) return;

  function part(L) {
    var $ = function (id) { return document.getElementById(id); };
    var micBtn = $('mic'), camBtn = $('acam'), stagefeedEl = $('stagefeed'), statusEl = $('status'), appMountEl = $('appmount'), ears = $('ears');
    var H = K.host(L, { elements: { micBtn: micBtn, camBtn: camBtn } });
    var C = H.C, M = H.M, B = H.B, fn = H.fn;
    var body = document.body;
    var T = function (k, d) { try { return GifOS.pure.uiText(k, d); } catch (e) { return d; } };
    var me = function () { try { return C.model.me.myStatus() || {}; } catch (e) { return {}; } };
    var hasApp = function () { return body.classList.contains('has-app'); };

    // ---- the page this meeting opens in full (same snapshot, same hash, no app) -------------------------------------
    function fullHref() {
      var p = new URLSearchParams(location.hash.replace(/^#/, ''));
      ['app', 'id', 'go'].forEach(function (k) { p.delete(k); });
      // One link grammar (js/core/link.js): the address already names the room the way the meeting page joins it.
      // the name and picture were already chosen here: the meeting page does not ask again (same tab, same session)
      try { if (GifOS.store.identity().name) { sessionStorage.setItem('gifos_appear_ok', '1'); sessionStorage.setItem('gifos_appeared', '1'); } } catch (e) {}
      // the page beside this one: the document base (a snapshot pins it), not the address, which the meeting may move
      var base = new URL('.', document.baseURI);
      var ours = GifOS.env.onSite(location.hostname) && base.pathname.indexOf('/versions/') !== -1;
      var page = 'meet';   // an app-first meeting's full view is the meeting page (a link names no view)
      return base.pathname + page + (ours ? '' : '.html') + location.search + '#' + p.toString();
    }

    // ---- people ---------------------------------------------------------------------------------------------------
    // A person's tile is real and hidden: its <video> carries their sound (the plane's companion <audio>).
    fn('makeTile', function (id, name, isMe, headless) {
      var tile = document.createElement('div');
      tile.className = 'ear' + (isMe ? ' me' : '');
      tile.hidden = true;
      tile.dataset.peer = id;
      var video = document.createElement('video');
      video.autoplay = true; video.playsInline = true; video.muted = true;
      var mk = function (cls) { var d = document.createElement('div'); d.className = cls; tile.appendChild(d); return d; };
      tile.appendChild(video);
      var label = document.createElement('span'); label.className = 'name'; label.textContent = name || '';
      tile.appendChild(label);
      var rec = { tile: tile, video: video, label: label, avatar: mk('avatar'), chips: mk('chips'), cap: mk('cap'), modbar: mk('modbar'), voteBtn: document.createElement('button') };
      if (!headless) ears.appendChild(tile);
      paintWho();
      C.act.sink(tile, { role: 'tile', id: id, parts: rec });   // the meeting keeps it on the person's record
    });
    fn('paintTileOnGrid', function (t) { if (t && !t.isConnected) ears.appendChild(t); });
    // The frozen-picture check judges only a tile someone can see. This view shows no picture (its tiles are hidden; a
    // watching seat's opened camera is the one exception and is watched by its person): none is judged, so a parked or
    // hidden camera is never asked for keyframes it is right not to send.
    fn('frozenTileSkip', function () { return 'hidden'; });

    function people() {
      var out = [], seen = new Set();
      var st = me();
      try { out.push({ id: C.model.me.myId(), name: C.model.me.myName() || T('whoYou', 'You'), me: true, muted: !!st.muted }); seen.add(C.model.me.myId()); } catch (e) {}
      var ids = [];
      try { ids = Array.from(C.model.members.ids() || []); } catch (e) {}
      try { C.model.roster.peers().forEach(function (p, id) { ids.push(id); }); } catch (e) {}
      ids.forEach(function (id) {
        if (!id || seen.has(id)) return;
        seen.add(id);
        var p = null, s = null, nm = '';
        try { p = C.model.roster.peers().get(id); s = C.model.roster.statusOf().get(id); nm = (p && p.name) || (C.model.roster.rosterNames() && C.model.roster.rosterNames()[id]) || ''; } catch (e) {}
        out.push({ id: id, name: nm || '…', me: false, muted: !!(s && (s.muted || s.mic === false)) });
      });
      return out;
    }
    var whoSig = '';
    function paintWho() {
      var list = people();
      var sig = list.map(function (x) { return x.id + ':' + x.name + ':' + (x.muted ? 1 : 0); }).join('|');
      if (sig === whoSig) return;
      whoSig = sig;
      var ul = $('awho'), n = $('awho-n');
      ul.textContent = '';
      list.forEach(function (x) {
        var li = document.createElement('li');
        li.dataset.peer = x.id;
        li.className = (x.me ? 'me ' : '') + (x.muted ? 'muted' : 'live');
        li.textContent = x.name + (x.me ? ' ' + T('whoYou', '(you)') : '');
        li.title = x.muted ? T('muted', 'Muted') : T('micOn', 'Mic on');
        ul.appendChild(li);
      });
      var word = list.length + ' ' + (list.length === 1 ? T('person', 'person') : T('people', 'people')).toLowerCase();
      if (n.textContent !== word) n.textContent = word;
    }
    // every repaint the core asks of a people list or a control is this view's one people repaint
    // ...once a frame: the core asks paintTileChrome once per tile, so a roster pass would rebuild the whole list N times
    var whoQueued = false;
    H.paintsAll(['paintRoster', 'paintPeopleIfOpen', 'showWhoIfOpen', 'paintRaisedHands', 'paintAwayMark', 'paintTileChrome', 'renderHandq'], function () {
      if (whoQueued) return;
      whoQueued = true;
      (root.requestAnimationFrame || setTimeout)(function () { whoQueued = false; paintWho(); });
    });

    // the mic: viewKit.micControls wires micBtn (a tap is act.mic, a press-and-hold the chooser); the view paints what the core says
    fn('paintControls', function () {
      var muted = !!me().muted, locked = false;
      try { locked = !!C.model.me.amGloballyMuted(); } catch (e) {}
      micBtn.classList.toggle('off', muted);
      micBtn.classList.toggle('locked', locked);
      micBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      var w = locked ? T('micHeld', 'Muted') : muted ? T('unmute', 'Unmute') : T('mute', 'Mute');
      micBtn.setAttribute('aria-label', w);
      micBtn.title = muted ? 'You are muted — tap to speak' : 'Your mic is on — tap to mute';
      $('mic-word').textContent = w;
      paintWho();
      paintStage();
    });

    // ---- the Stage: its picture floats over the app, and the camera lives there ------------------------------------
    // Everything drawn here reads the core (model.stage, myStatus, model.roster.faceLevel): who is on the Stage, may I step up,
    // am I on it, is my camera on, how blurred this viewer sees it. Moving, folding, enlarging the inset, its full screen and
    // its float are this viewer's own drawing: what the seat receives, decodes for others and forwards never changes.
    var SG = function () { try { return C.model.stage; } catch (e) { return null; } };
    function stageOn() { var g = SG(); try { return !!(g && g.ids().length); } catch (e) { return false; } }
    function stageMine() { var g = SG(); try { return !!(g && g.onNow()); } catch (e) { return false; } }
    function stageMay() { var g = SG(); try { return !!(g && g.mayStep()); } catch (e) { return false; } }
    function stageVideo() { return stagefeedEl.querySelector('.rowtile video'); }
    function stageLevel() { return C.model.roster.faceLevel({ pic: 'strip' }).bl | 0; }
    var inset = K.stageInset({
      el: stagefeedEl, minBtn: $('stage-min'), key: 'gifos.run.inset', corner: 'tr', sizes: true,
      active: stageOn,
      cls: { folded: 'run-stage-folded', dragging: 'run-stage-dragging', big: 'run-stage-big' },
      words: { chip: T('stageChip', 'Stage'), unfold: T('stageShow', 'Show the Stage'), fold: T('stageFold', 'Minimize the Stage') },
    });
    var flt = K.stageFloat(C, {
      id: 'stage-lens', source: stageVideo,
      level: function (v) { return v === stageVideo() ? stageLevel() : 2; },
      face: function (v) { return v === stageVideo() ? { pic: 'strip' } : null; },
      live: function () { return stageOn() && !!stageVideo(); },
    });
    function setAttr(el, k, v) { if (el.getAttribute(k) !== v) el.setAttribute(k, v); }   // a repaint writes only changes
    function paintStage() {
      var on = stageOn(), mine = stageMine(), st = me();
      if (stagefeedEl.hidden === on) stagefeedEl.hidden = !on;
      body.classList.toggle('stage-on', on);
      inset.place();
      var v = stageVideo();
      if (v) C.act.sink(v, { role: 'strip', id: 'sgs', face: { pic: 'strip' } });   // the Stage picture wears the blur the core gives the Stage, here as everywhere
      // the chip says when it is my own camera that is live on the Stage
      var mb = $('stage-min');
      if (mb && inset.state().min) { var cw = mine && !st.camOff ? T('stageChipLive', 'On Stage · camera on') : T('stageChip', 'Stage'); if (mb.textContent !== cw) mb.textContent = cw; }
      if ($('stage-leave').hidden !== !mine) $('stage-leave').hidden = !mine;
      var fb = $('stage-full'); if (fb && fb.hidden !== !v) fb.hidden = !v;
      try { K.stageNames(C, M); } catch (e) {}
      // the camera button: shown to a person who may take the Stage (or is on it); the core decides who may
      var camOn = !st.camOff, show = !!(C.model.apps.ROOM() && C.model.apps.ROOM().kind !== 'app') && (mine || stageMay());
      if (camBtn.hidden !== !show) camBtn.hidden = !show;
      camBtn.classList.toggle('on', camOn); camBtn.classList.toggle('off', !camOn);
      setAttr(camBtn, 'aria-pressed', camOn ? 'true' : 'false');
      var cwd = camOn ? T('camOffWord', 'Camera off') : T('camOnWord', 'Camera');
      if ($('acam-word').textContent !== cwd) $('acam-word').textContent = cwd;
      setAttr(camBtn, 'title', camOn ? T('camOffTip', 'Turn your camera off') : T('camOnTipStage', 'Turn on your camera: it shows on the Stage'));
      try { K.clearButtons(C, $('abar'), '', $('afull')); } catch (e) {}
      flt.aim();
    }
    fn('paintStage', paintStage);
    // the camera choice (viewKit.camControls): each pick is the person's own. With the camera off, the core first steps the person onto
    // the Stage (act.stageCam) or says why not, and the camera stays off.
    // the Mic button and its device chooser: a tap is act.mic (the core's gates, the plane's capture), a press-and-hold the chooser
    K.micControls(C, micBtn, { place: function (el, anchor) { return H.names.placeDockPopover(el, anchor); } });
    var camCtl = K.camControls(C, camBtn, { B: B, place: function (el, anchor) { return H.names.placeDockPopover(el, anchor); } });
    K.camChooser(camCtl, $('camchooser'), {
      keep: '#camchooser, #acam', after: paintStage,
      pick: function () { return !me().camOff || C.act.stageCam(); },
    });
    $('stage-leave').onclick = function (e) { e.stopPropagation(); C.act.stepDown(); paintStage(); };
    $('stage-full').onclick = function (e) {
      e.stopPropagation();
      if (K.fullscreen.on()) { K.fullscreen.leaveStage(stageVideo); return; }
      K.fullscreen.enterStage(stageVideo, stageLevel() === 0);
    };
    // THE FLOAT: hiding this tab floats the Stage picture with no tap (the core's handler for the browser's own
    // enter-picture-in-picture action calls these). A picture this viewer sees blurred floats only through the lens.
    var pipTrace = (root.__pipTrace = root.__pipTrace || []);
    fn('pipNote', function (k, x) { var e = Object.assign({ t: Date.now(), k: k, vis: document.visibilityState }, x || {}); pipTrace.push(e); if (pipTrace.length > 200) pipTrace.shift(); });
    fn('awayFull', function () {});
    fn('enterPip', function (manual, byBrowser) {
      if (!(manual || byBrowser)) return;   // a hide alone never asks from the visibility handler (the browser's action does)
      if (!stageOn() || !stageVideo()) return;
      flt.open();
    });
    root.__gifosRunStage = function () {   // test read (the page's own state only)
      var v = stageVideo();
      return { on: stageOn(), mine: stageMine(), may: stageMay(), inset: inset.state(), video: !!v, playing: !!(v && v.readyState >= 2 && !v.paused),
        level: v ? stageLevel() : null, cls: v ? v.className : '', camBtn: !camBtn.hidden, float: flt.read() };
    };

    // ---- the 10-second Replay: one button after the mic (built here; the page's markup stays thin). A tap asks the Core
    // (act.replay) inside the gesture: the last 10 s this device heard, faster, then back to live; a tap while it plays is
    // back to live at once. While it plays the button counts down from the Core's model.replay.state().
    (function () {
      var b = document.createElement('button');
      b.id = 'replaybtn'; b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.t = 'replay';
      b.title = T('replayTip', 'Hear the last 10 seconds again, faster, then back to live. Only on this device: nothing is sent or kept.');
      var st = null, tick = 0;
      var paint = function (s) {
        var was = st && st.state === 'playing';
        st = s || null;
        var playing = !!(st && st.state === 'playing');
        b.textContent = playing ? T('replayLive', 'Live') + ' ' + Math.max(0, Math.ceil((st.endsAt - Date.now()) / 1000)) : T('replay', 'Replay');
        b.setAttribute('aria-pressed', playing ? 'true' : 'false');
        if (st && st.short) C.act.say(T('replayShort', 'Nothing to replay yet: Replay keeps the last 10 seconds you heard.'), 4000);
        if (playing && !was) { clearInterval(tick); tick = setInterval(function () { var now = C.model.replay.state(); paint(now && now.state === 'playing' && now.startedAt === st.startedAt ? st : now); }, GifOS.timings.REPLAY10_PAINT_MS); }
        if (!playing) { clearInterval(tick); tick = 0; }
      };
      b.onclick = function () { paint(C.act.replay()); };
      paint(null);
      micBtn.after(b);
    })();

    // ---- the status line --------------------------------------------------------------------------------------------
    fn('paintStatusLine', function (s) {
      if (!s) return;
      if (statusEl.dataset.state !== s.state) statusEl.dataset.state = s.state || '';
      statusEl.dataset.kind = s.kind || '';
      var t = ((s.count || '') + ' ' + (s.rest || '')).replace(/^\s*·\s*/, '').replace(/\s+/g, ' ').trim();
      if (statusEl.textContent !== t) statusEl.textContent = t;
      statusEl.title = s.title || t;
      statusEl.classList.toggle('alert', !!s.alert);
      paintWho();
    });
    fn('paintStatusNotice', function (m, state, alert) {
      statusEl.textContent = String(m || ''); statusEl.title = String(m || '');
      statusEl.dataset.state = state || '';
      statusEl.classList.toggle('alert', !!alert);
    });
    fn('paintStatusAlert', function (on) { statusEl.classList.toggle('alert', !!on); });
    fn('paintTabTitle', function (t) { document.title = t; });
    fn('replaceAddress', function (url) { try { history.replaceState(null, '', url); } catch (e) {} });
    // an update (the bar's Update, or this tab following another tab to the live release): the same page on the new
    // release. The core runs the move (the seat's resume note, then this, then the media plane's reload): here, the address.
    fn('updateReload', function (target) {
      target = target || {};
      if (target.url) { try { history.replaceState(history.state, '', target.url); } catch (e) {} }
    });

    // ---- leaving, refusals: what a person here reads -------------------------------------------------------------
    fn('showLeftDialog', function () { $('left-modal').style.display = 'flex'; });
    function notice(title, text, full) {
      var pf = $('anote-pw'); if (pf) pf.hidden = true;
      $('anote-title').textContent = title; $('anote-text').textContent = text;
      $('anote-full').hidden = !full; $('anote').style.display = 'flex';
    }
    // a locked room, a closed door, a refusal: the full meeting page carries the password prompt and the door's words
    // a locked room: its password, typed here (the core joins with it; a wrong one brings this card back)
    fn('showPwModal', function (locked) {
      if (!locked) return;
      notice(T('pwTitleLocked', 'This room is locked'), T('audioPwAsk', 'Enter the room password to join.'), false);
      var box = $('anote').querySelector('.name-box'), f = $('anote-pw');
      if (!f) {
        f = document.createElement('form'); f.id = 'anote-pw'; f.className = 'appear-actions';
        var i = document.createElement('input'); i.id = 'anote-pwin'; i.type = 'password'; i.autocomplete = 'off'; i.setAttribute('aria-label', T('pwLabel', 'Room password'));
        var b = document.createElement('button'); b.type = 'submit'; b.textContent = T('pwJoin', 'Join');
        f.append(i, b);
        box.insertBefore(f, box.querySelector('.appear-actions'));
        f.onsubmit = function (e) {
          e.preventDefault();
          var pw = i.value.trim();
          if (!pw) return;
          i.value = ''; $('anote').style.display = 'none';
          C.act.joinWithPw(pw);
        };
      }
      f.hidden = false;
      try { $('anote-pwin').focus(); } catch (e) {}
    });
    fn('hideJoinPwModal', function () { var f = $('anote-pw'); if (f && !f.hidden) { f.hidden = true; $('anote').style.display = 'none'; } });
    // the room can still hand the password over (the core's wait for a grant): a line under the question
    fn('paintPwWait', function (on) {
      var f = $('anote-pw'), t = on && f && !f.hidden ? T('pwWaitGrant', 'Waiting to receive the new password from people in the meeting\u2026') : '';
      $('anote-text').textContent = t || T('audioPwAsk', 'Enter the room password to join.');
    });
    // the room handed the password over: it goes in as if typed, and the form is sent (the same path)
    fn('pwPromptFill', function (pw) {
      var f = $('anote-pw');
      if (!f || f.hidden) { C.act.joinWithPw(pw); return true; }
      $('anote-pwin').value = pw;
      f.requestSubmit();
      return true;
    });
    fn('showClosedDialog', function () { notice(T('closedTitle', 'This meeting has ended'), '', false); });
    fn('showLoadRefusal', function (msg) { notice(T('stLoadIncompleteTitle', 'This page did not finish loading'), String(msg || ''), false); });

    // ---- the app runtime ------------------------------------------------------------------------------------------
    fn('paintSoloApp', function (on) {
      if (on) body.classList.add('solo-app');
      else { body.classList.remove('solo-app'); document.documentElement.classList.remove('solo-app'); }
      paintBar();
    });
    fn('paintAppWho', function (t) { $('appwho').textContent = t; });
    fn('paintAppRoomBody', function () { body.classList.add('app-room'); paintBar(); paintHelpTip(); });
    fn('paintCallOn', function () { body.classList.add('call-on'); paintBar(); });
    fn('paintCallBanner', function (live) {
      var b = $('callbanner');
      if (live > 0) { $('callbanner-txt').textContent = live + (live === 1 ? ' person is' : ' people are') + ' on the call in this room'; b.hidden = false; }
      else b.hidden = true;
    });
    $('callbanner-join').onclick = function () {
      C.act.surface({ callOn: true }); body.classList.add('call-on');
      $('callbanner').hidden = true;
      C.act.late('mic');
    };
    fn('showAppMissing', function (title, text) {
      var el = $('appmissing');
      el.querySelector('h1').textContent = title;
      el.querySelector('p').textContent = text;
      el.querySelector('a').textContent = T('appMissingHome', 'Go to Home Screen');
      el.hidden = false;
      body.classList.add('app-missing');
      document.title = title + ' — GifOS';
    });
    fn('hideAppMissing', function () { $('appmissing').hidden = true; body.classList.remove('app-missing'); });
    fn('setAppFavicon', setAppFavicon);
    function setAppFavicon(href, type) {
      if (!body.classList.contains('solo-app')) return;
      try {
        var link = document.createElement('link');
        link.rel = 'icon'; link.type = type || 'image/svg+xml';
        link.href = href || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%93%A6%3C/text%3E%3C/svg%3E";
        document.querySelectorAll('link[rel~="icon"]').forEach(function (el) { el.remove(); });
        document.head.appendChild(link);
      } catch (e) {}
    }
    var appGifUrl = null;
    function setAppGif(bytes, name) {
      if (!bytes || !bytes.length) return;
      var img = $('appgif'), stripped = false, full = bytes;
      try { if (GifOS.gif && GifOS.gif.stripForDisplay) { bytes = GifOS.gif.stripForDisplay(bytes); stripped = true; } } catch (e) {}
      if (appGifUrl) { try { URL.revokeObjectURL(appGifUrl); } catch (e) {} }
      appGifUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
      img.src = appGifUrl; img.alt = name || 'App'; img.title = name || 'App';
      if (stripped) setAppFavicon(appGifUrl, 'image/gif');
      img.style.display = 'block';
      if (GifOS.viewKit && GifOS.viewKit.armAppGif) GifOS.viewKit.armAppGif(img, full, function () { var b = $('appsave'); if (b && b.style.display !== 'none') b.click(); });
    }
    fn('setAppGif', setAppGif);
    fn('paintAppGifFromLane', function () {
      if (!appGifUrl && C.model.apps.appClientCtl() && C.model.apps.appClientCtl().gifBytes) {
        try { var b = C.model.apps.appClientCtl().gifBytes(); if (b) setAppGif(b, $('appname').textContent); } catch (e) {}
      }
    });
    fn('showAppPane', function (name, who) {
      C.act.surface({ appPaneOn: true }); C.act.surface({ appPaneName: name || 'App' });
      body.classList.add('has-app');
      $('appname').textContent = name || 'App';
      $('appwho').textContent = who || '';
      paintInviteSlot();
      if (C.model.apps.ROOM().appPinned) { $('appstop').style.display = 'none'; $('apphide').style.display = 'none'; }
      if (C.model.apps.ROOM().kind === 'app') $('appsave').style.display = '';
      refreshStealBtn(); refreshAudioBtn(); paintBar(); paintHelpTip();
    });
    fn('clearAppView', function (why) {
      try { C.act.trace('app', 'clear', { why: why || 'unstated' }); } catch (e) {}
      C.act.appUnmounted();   // the core stops the mount and drops its handles, mode and key (same intent as view.js)
      try { delete root.__appClientCtl; } catch (e) {}
      refreshStealBtn();
      appMountEl.innerHTML = '';
      C.act.surface({ appPaneOn: false });
      body.classList.remove('has-app');
      var ap = $('appperms'); if (ap) ap.style.display = 'none';
      paintBar(); paintHelpTip();
    });
    fn('updateAppButtons', function () {
      var st = me(), isMine = !!(st.app && C.model.apps.appKey() === st.app.s);
      var hideB = $('apphide'), stopB = $('appstop'), leadB = $('applead');
      hideB.style.display = (C.model.apps.appKey() && C.model.apps.appMode() !== 'watch' && !isMine) ? '' : 'none';
      var admin = false; try { admin = !!C.model.door.hasAdminRoom(); } catch (e) {}
      stopB.style.display = (isMine || !admin || C.model.door.amAdmin()) ? '' : 'none';
      stopB.textContent = isMine ? T('stopApp', 'Stop app') : T('stopAppAll', 'Stop for everyone');
      if (C.model.apps.ROOM().appPinned) { stopB.style.display = 'none'; hideB.style.display = 'none'; }
      leadB.style.display = (isMine && C.model.apps.appLeadable()) ? '' : 'none';
      leadB.textContent = C.model.apps.appLeadOn() ? T('barLeading', '👑 Leading') : T('barCommunal', 'Communal');
    });
    $('appstop').onclick = function () {
      var st = me();
      if (st.app && C.model.apps.appKey() === st.app.s) { C.act.stopApp(); return; }
      var want = C.model.apps.findSharedApp();
      if (!want) return;
      if (C.model.door.hasAdminRoom() && !C.model.door.amAdmin()) { C.act.say(T('stOnlyThisRoomSAdmins2', '🛡 Only this room’s hosts can stop the shared app.')); return; }
      C.act.stopRoomApp(want);
    };
    $('apphide').onclick = function () {
      C.act.appHide();
    };
    $('applead').onclick = function () {
      C.act.appLead();
    };
    // TALK: the app host's switch on its app ad (the core's), read by everyone here
    function roomAudioOn() { return C.model.room.talkOn(); }   // the core's reading of the host's switch
    fn('roomAudioOn', roomAudioOn);
    function refreshAudioBtn() {
      var b = $('appaudio');
      var show = C.model.apps.ROOM().kind === 'app' && !C.model.apps.ROOM().solo && body.classList.contains('app-room') && C.model.apps.appMode() === 'host' && !!me().app;
      b.style.display = show ? '' : 'none';
      var on = roomAudioOn();
      b.textContent = on ? T('barTalkOn', 'Talk: on') : T('barTalkOff', 'Talk: off');
      b.classList.toggle('on', on);
    }
    fn('refreshAudioBtn', refreshAudioBtn);
    fn('applyRoomAudio', function () {
      var on = roomAudioOn(), was = body.classList.contains('audio-on');
      body.classList.toggle('audio-on', on);
      if (!on && C.model.me.localStream()) {
        var tr = C.model.me.localStream().getAudioTracks()[0];
        if (tr && tr.enabled) { tr.enabled = false; me().muted = true; names.paintControls(); C.act.sendStatus(); }
      }
      if (was !== on) { refreshAudioBtn(); if (!on) C.act.say(T('barTalkHostOff', 'The app host turned Talk off.')); }
      paintBar();
    });
    $('appaudio').onclick = function () {
      if (C.model.apps.appMode() !== 'host' || !me().app) return;
      me().app.audio = !me().app.audio;
      C.act.sendStatus();
      names.applyRoomAudio(); refreshAudioBtn();
    };
    function refreshStealBtn() { $('appsteal').style.display = (C.model.apps.ROOM().kind === 'app' && C.model.apps.appMode() === 'client') ? '' : 'none'; }
    var savedUrl = '';
    // Save with the room's shared data, or a clean copy: the same two-choice sheet as every download. Nothing
    // shared yet = nothing to choose.
    function askDataChoice() {
      var st = null; try { st = C.model.apps.appClientCtl().mirrorState && C.model.apps.appClientCtl().mirrorState(); } catch (e) {}
      var has = !!(st && st.collections && Object.keys(st.collections).length);
      return (has && GifOS.lock && GifOS.lock.showSheet) ? GifOS.lock.showSheet('exportData', $('appname').textContent || 'App') : Promise.resolve('ok');
    }
    $('appsave').onclick = function () {
      if (C.model.apps.soloCtl() && C.model.apps.ROOM().solo) C.model.apps.soloCtl().save();
      else if (C.model.apps.appHostCtl()) C.model.apps.appHostCtl().save();
      else if (C.model.apps.appClientCtl() && C.model.apps.appClientCtl().snapshot) askDataChoice().then(function (act) {
        if (act === 'cancel') return null;
        return C.model.apps.appClientCtl().snapshot(act === 'alt' ? { clean: true } : undefined);
      }).then(function (bytes) {
        if (!bytes) return;
        // one snapshot link at a time: the previous one is let go when the next is made
        if (savedUrl) { try { URL.revokeObjectURL(savedUrl); } catch (e) {} }
        var a = document.createElement('a');
        a.href = savedUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
        a.download = ($('appname').textContent || 'app') + '-snapshot.gif';
        a.click();
      }).catch(function (e) { C.act.say(T('barSaveFail', 'Could not save: {err}').split('{err}').join(e && e.message || e)); });
    };
    // Steal is two wants (the game and its scoreboard, or the game alone): the first press asks which, on the button
    // itself; the confirmation stays where the finger is.
    $('appsteal').onclick = function () {
      if (!(C.model.apps.appClientCtl() && C.model.apps.appClientCtl().stealToDesktop)) return;
      var b = $('appsteal');
      if (b.dataset.armed) return;
      b.dataset.armed = '1';
      var label = b.textContent, picks = [];
      var fold = function () { delete b.dataset.armed; picks.forEach(function (x) { x.remove(); }); b.style.display = ''; };
      var go = function (data, btn) {
        picks.forEach(function (x) { x.disabled = true; });
        btn.textContent = T('stealBusy', 'Stealing…');
        C.model.apps.appClientCtl().stealToDesktop({ data: data }).then(function () {
          fold();
          b.textContent = T('stealDone', '🥷 Stolen ✓'); b.disabled = true;
          C.act.say(data === 'none' ? T('stealNone', '🥷 Yours now — a clean copy in your desktop’s Stolen Apps, none of the room’s data.')
            : data === 'connect' ? T('stealConnect', '🥷 Yours now — the room as it stood when you joined, in your Stolen Apps.')
              : T('stealAll', '🥷 Yours now — saved to your desktop’s Stolen Apps, data and all.'));
          setTimeout(function () { b.textContent = label; b.disabled = false; }, GifOS.timings.APP_STEAL_DONE_MS);
        }).catch(function (e) { fold(); C.act.say(T('stealFail', 'Could not steal: {err}').split('{err}').join(e && e.message || e)); });
      };
      var mk = function (txt, title, data) {
        var x = document.createElement('button');
        x.textContent = txt; x.title = title; x.className = b.className; x.dataset.steal = data; x.style.fontSize = '16px';
        x.onclick = function () { go(data, x); };
        b.parentNode.insertBefore(x, b.nextSibling);
        picks.push(x);
        return x;
      };
      b.style.display = 'none';
      // each lands at b.nextSibling: reads left to right as + data · as I joined · app only
      mk(T('stealApp', 'without data'), T('stealAppTip', 'A clean copy — the app alone, none of the room’s data'), 'none');
      mk(T('stealJoined', 'as I joined'), T('stealJoinedTip', 'The app and the room as it stood when you came in'), 'connect');
      mk(T('stealData', 'with data'), T('stealDataTip', 'The app and everything in it right now'), 'current');
    };
    function openAppHelp() {
      var Hl = GifOS.help;
      var name = ($('appname').textContent || '').trim();
      var md = (Hl && Hl.withOsFooter) ? Hl.withOsFooter(C.model.apps.currentAppHelpMd(), C.model.apps.currentAppCredits(), { from: 'app Help window', name: name }) : (C.model.apps.currentAppHelpMd() || '');
      var parsed = (Hl && Hl.parse) ? Hl.parse(md) : { title: '', html: '' };
      $('apphelp-title').textContent = parsed.title || name || 'Help';
      var bodyEl = $('apphelp-body');
      bodyEl.innerHTML = parsed.html || ((Hl && Hl.render) ? Hl.render(md) : '');
      if (!bodyEl.innerHTML) bodyEl.textContent = md;
      $('apphelp-modal').style.display = 'flex';
    }
    $('apphelp').onclick = function () { if (!(C.model.apps.soloCtl() || C.model.apps.appHostCtl() || C.model.apps.appClientCtl()) && !C.model.apps.ROOM().solo) $('help-modal').style.display = 'flex'; else openAppHelp(); };
    $('help-close').onclick = function () { $('help-modal').style.display = 'none'; };
    // The room's own explainer (the meeting page's applyRoomHelp, app room): this page's room is an app room or an
    // app-first meeting, voice only, and its view has no chat.
    // Help's line says what this page is: an app room keeps its room story after the app is up; a solo app is the app.
    function paintHelpTip() {
      var el = $('apphelp'); if (!el) return;
      var appRoom = (C.model.apps.ROOM().kind === 'app' && !C.model.apps.ROOM().solo) || body.classList.contains('app-room');
      el.title = appRoom ? T('appHelpTitle', 'How this app room works') : hasApp() ? T('appHelpTip', 'How this app works') : T('helpTitle', 'How this meeting works');
    }
    fn('paintHelpTip', paintHelpTip);
    fn('applyRoomHelp', function () {
      paintHelpTip();
      var h3 = document.querySelector('#help-modal h3'), hs = document.querySelector('#help-modal .help-scroll');
      if (C.model.apps.ROOM().kind === 'app') {
        h3.textContent = T('appHelpTitle', 'How this app room works');
        hs.innerHTML = '<p class="help-lead">This room exists around a <b>shared app</b>: everyone here sees and uses the <b>same live app together</b> — moves, edits and state flow between every phone directly.</p>'
          + '<h4>The app is the show</h4><ul class="help-list">'
          + '<li>The app fills the screen. One person <b>hosts</b> it (their device runs its engine); everyone else interacts live.</li>'
          + '<li>If the host drops off, what happens is the room’s choice at creation: an <b>owned</b> app pauses until its owner returns; a <b>resilient</b> one lets a friend still here take over hosting.</li></ul>'
          + '<h4>No camera</h4><ul class="help-list">'
          + '<li>This room has <b>no camera and no video</b>. Nothing here is blurred, because there is no picture to blur.</li>'
          + '<li><b>Talk</b>, when the host turns it on, is voice only.</li></ul>'
          + '<h4>Invites</h4><ul class="help-list"><li><b>Invite</b> copies the one link that brings a friend straight in. The link is the whole key — share it deliberately.</li></ul>'
          + '<p>Underneath it is the same thing as a GifOS Meeting: everything goes straight between the people here, no accounts, no limit on how many.</p>';
      } else {
        h3.textContent = T('helpTitle', 'How this meeting works');
        hs.innerHTML = '<p class="help-lead">This is a <b>voice</b> view of the meeting, beside the app you are running. <b>Full meeting</b> opens the same meeting with video, the Stage and chat.</p>';
      }
    });
    // ---- THE EMPTY APP ROOM (#appwait), as on the meeting page: a guest opening an app invite gets the app from
    // whoever in the room holds it. Seated with no app: a spinner, then which piece is missing (the invite is dormant,
    // or its host is away). Never for a founder, never over a live call.
    var appWaitEl = null, appWaitSince = 0;
    // THE MEETING SAID NO FOR GOOD (the core's join veil with a refusal: the relay's final close). This view had no veil,
    // so a guest whose GifOS was too old for the invite (a release pinned in Settings, an old app build) sat behind the
    // empty-room card, "This invite isn't live right now", with the host right there (2026-11-27). Now a
    // too-old page says so and offers one tap, Update GifOS (GifOS.update.now: unpin, then this link on the live
    // release); any other refusal says the core's own words. A refusal is no wait: the empty-room card stands down.
    // Only a refusal is drawn here: the joining steps stay on the status line, as before.
    var refusedEl = null, refused = false;
    fn('paintJoinVeil', function (m) {
      var refusal = m && m.refusal;
      refused = !!refusal;
      if (!refusal) { if (refusedEl) { refusedEl.remove(); refusedEl = null; } return; }
      var U = GifOS.update, old = !!(U && U.refusedTooOld && U.refusedTooOld(refusal));
      var w = old ? U.tooOldWords() : { title: String(refusal.words || ''), body: '', action: '' };
      if (!refusedEl) {
        refusedEl = document.createElement('div');
        refusedEl.id = 'joinveil';
        refusedEl.innerHTML = '<div class="jv-box" role="alert"><h3 id="jv-t"></h3><p id="jv-p"></p><button type="button" class="jv-go" id="jv-update" hidden></button></div>';
        body.appendChild(refusedEl);
        refusedEl.querySelector('#jv-update').onclick = function () { this.disabled = true; GifOS.update.now(); };
      }
      refusedEl.dataset.refused = String(refusal.code);
      var put = function (sel, t) { var el = refusedEl.querySelector(sel); if (el.textContent !== t) el.textContent = t; };
      put('#jv-t', w.title); put('#jv-p', w.body); put('#jv-update', w.action);
      refusedEl.querySelector('#jv-update').hidden = !w.action;
      if (appWaitEl) { appWaitEl.remove(); appWaitEl = null; appWaitSince = 0; }
    });
    function appWaitTick() {
      var kill = function () { appWaitSince = 0; if (appWaitEl) { appWaitEl.remove(); appWaitEl = null; } };
      if (refused) return kill();
      if (!C.model.apps.ROOM().appPinned || C.model.apps.ROOM().solo || !C.model.room.sessId()) return kill();
      if (body.classList.contains('has-app') || C.model.apps.appKey() || me().app || body.classList.contains('call-on')) return kill();
      var now = Date.now();
      if (!appWaitSince) { appWaitSince = now; return; }
      if (now - appWaitSince < GifOS.timings.APP_WAIT_SHOW_MS) return;
      if (!appWaitEl) {
        appWaitEl = document.createElement('div');
        appWaitEl.id = 'appwait';
        appWaitEl.innerHTML = '<div class="jv-box"><div class="jv-spin"></div><h3 id="aw-t">Looking for the app…</h3><p id="aw-p">You’re in the room. The app comes over from whoever is sharing it.</p></div>';
        body.appendChild(appWaitEl);
      }
      if (now - appWaitSince < GifOS.timings.APP_WAIT_SAY_MS) return;
      var spin = appWaitEl.querySelector('.jv-spin'); if (spin) spin.remove();
      var others = Math.max(0, C.model.members.count() - 1);   // the one count, me left out
      if (appWaitEl.dataset.said === String(others)) return;
      appWaitEl.dataset.said = String(others);
      if (others > 0) {
        appWaitEl.querySelector('#aw-t').textContent = 'The app’s host isn’t here';
        appWaitEl.querySelector('#aw-p').textContent = (others === 1 ? 'One other person is' : others + ' other people are')
          + ' waiting here too, but the friend who hosts the app isn’t right now. The app appears the moment they open it again — this link stays good.';
      } else {
        appWaitEl.querySelector('#aw-t').textContent = 'This invite isn’t live right now';
        appWaitEl.querySelector('#aw-p').innerHTML = 'An app invite works while the friend who shared it has the app open — the app comes from their device, not from a server. Nobody is in the room, so the link has gone quiet. Ask them to open the app and share it again: the same link comes back to life.'
          + '<a class="aw-home" href="/" target="_blank" rel="noopener">Meanwhile, get GifOS — and apps of your own</a>';
      }
    }
    $('apphelp-close').onclick = function () { $('apphelp-modal').style.display = 'none'; };
    (function wireAppFull() {
      var fb = $('appfull'), FS = GifOS.fullscreen;
      if (FS && FS.supported()) {
        var repaint = FS.attach(fb, document.documentElement, { fill: 'app-full', fillIf: hasApp, words: true, enterLabel: T('fullScreen', 'Full screen'), exitLabel: T('leaveFullScreen', 'Leave full screen') });
        // the app bar keeps the glyph while an app is up: repaint on every body class change, as the meeting page does
        if (repaint && root.MutationObserver) { try { new MutationObserver(function () { try { repaint(); } catch (e) {} }).observe(body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {} }
        return;
      }
      fb.style.display = 'none';
    })();
    // ---- ONE LINE OF HEADER ON EVERY WIDTH (2026-11-27) ---------------------------------------------------
    // This view's app bar had no fold (the meeting page's is view.js wireAppMore), so on a phone it wrapped to three
    // rows: GifOS, the app, Invite, Save, Help, then full screen, then "on this device" on a line of its own. Where the
    // whole bar does not fit on one row, it folds: the row keeps the app's picture and name (one line, cut with an
    // ellipsis), then, as long as the name keeps room to be read, Invite, Full screen, Help and the GifOS link, in that
    // order; everything else moves into a "⋯" menu: the same buttons with the same handlers, each a 44px target. The
    // menu's first line is the app's whole name, so a tap on a cut name opens the menu and reads it whole (the
    // one-line header rule: a cut line is one tap from its full text).
    (function wireAppMore() {
      var abar = $('appbar');
      if (!abar) return;
      var orig = Array.prototype.slice.call(abar.children);
      var nameEl = $('appname');
      var ROW = ['appinvite', 'appfull', 'apphelp', 'brand'];   // the row's order of keeping, after the name
      var NAME_MIN = 72;                                         // px: below this a name reads as a stub, so a button folds
      var more = document.createElement('button');
      more.type = 'button'; more.id = 'appmore'; more.textContent = '⋯';
      more.title = T('more', 'More'); more.setAttribute('aria-label', more.title);
      more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
      var menu = document.createElement('div');
      menu.id = 'appmenu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
      var head = document.createElement('div'); head.id = 'appmenu-name';
      menu.appendChild(head);
      abar.appendChild(more); abar.appendChild(menu);
      var shown = function (el) { try { return getComputedStyle(el).display !== 'none'; } catch (e) { return false; } };
      var rowEl = function (k) { return k === 'brand' ? abar.querySelector('.brand') : $(k); };
      var placeMenu = function () {
        var r = more.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 6) + 'px';
        menu.style.right = Math.max(8, Math.round(root.innerWidth - r.right)) + 'px';
        menu.style.left = 'auto';
      };
      var setOpen = function (on) {
        if (on) head.textContent = (nameEl.textContent || '').trim();
        // write only a change: the row's own observer watches these attributes, and a same-value write is a mutation too
        // (an unchanged setOpen(false) on every fit refitted the row on every frame)
        if (menu.hidden !== !on) menu.hidden = !on;
        if (more.getAttribute('aria-expanded') !== (on ? 'true' : 'false')) more.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) placeMenu();
      };
      // One row: every shown child centred on the first line (items of different heights share a centre line, not a
      // top) and nothing past the right edge.
      var oneRow = function () {
        var mid = null, ok = true;
        orig.forEach(function (el) {
          if (!ok || !shown(el)) return;
          var c = el.offsetTop + el.offsetHeight / 2;
          if (mid === null) mid = c; else if (Math.abs(c - mid) > 12) ok = false;
        });
        return ok && abar.scrollWidth <= abar.clientWidth + 1;
      };
      // A touch phone (the meeting's phone rule: a coarse pointer and no fine one) always folds, so every target on the
      // row is a full 44px, also on its side where the whole bar would fit.
      var phone = function () { try { return root.matchMedia('(pointer: coarse)').matches && !root.matchMedia('(any-pointer: fine)').matches; } catch (e) { return false; } };
      var fitting = false;
      function fit() {
        if (fitting || abar.clientWidth === 0) return;
        fitting = true;
        try {
          var open = !menu.hidden;
          orig.forEach(function (el) { abar.insertBefore(el, more); });
          delete abar.dataset.fold; more.style.display = 'none';
          if (!phone() && oneRow()) { setOpen(false); return; }
          abar.dataset.fold = '1';
          var keep = ROW.map(rowEl).filter(function (el) { return el && shown(el); });
          var place = function () {
            orig.forEach(function (el) {
              if (el === nameEl || el.id === 'appgif' || keep.indexOf(el) !== -1) abar.insertBefore(el, more);
              else menu.appendChild(el);
            });
          };
          more.style.display = '';
          place();
          while (keep.length && nameEl.clientWidth < NAME_MIN) { keep.pop(); place(); }
          if (open) placeMenu();
        } finally {
          fitting = false;
          // the row's own writes (⋯ shown and hidden, buttons moved) are not a change to refit for: without this a folded
          // bar re-queued itself every frame for as long as the page was open
          watch.forEach(function (o) { try { o.takeRecords(); } catch (e) {} });
        }
      }
      var watch = [];
      var queued = false;
      var soon = function () { if (queued) return; queued = true; (root.requestAnimationFrame || setTimeout)(function () { queued = false; try { fit(); } catch (e) {} }); };
      more.addEventListener('click', function (e) { e.stopPropagation(); setOpen(menu.hidden); });
      // a name cut short by the row reads whole in the menu's first line
      nameEl.addEventListener('click', function (e) {
        if (abar.dataset.fold !== '1' || nameEl.scrollWidth <= nameEl.clientWidth) return;
        e.stopPropagation(); setOpen(menu.hidden);
      });
      // a pick runs its own handler first, then the menu closes
      menu.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('button, a')) Promise.resolve().then(function () { setOpen(false); }); });
      document.addEventListener('click', function (e) { if (!menu.hidden && !(e.target && e.target.closest && e.target.closest('#appmenu, #appmore'))) setOpen(false); }, true);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) setOpen(false); });
      root.addEventListener('resize', soon);
      try { new ResizeObserver(soon).observe(abar); } catch (e) {}
      // a button shown or hidden (Invite, Save, Steal, Talk...), the body's state, or a new name refits the row
      try {
        watch = [new MutationObserver(soon), new MutationObserver(soon), new MutationObserver(soon)];
        watch[0].observe(abar, { attributes: true, attributeFilter: ['style', 'hidden'], subtree: true });
        watch[1].observe(nameEl, { childList: true, characterData: true, subtree: true });
        watch[2].observe(body, { attributes: true, attributeFilter: ['class'] });
      } catch (e) {}
      fn('foldBarForApp', soon);
      soon();
    })();
    if (GifOS.perms) GifOS.perms.attach($('appperms'), { onLeave: function () { C.act.stopApp(); }, skipCaps: function () { return C.model.apps.appMode() === 'client' ? ['stage'] : []; } });
    // An app may ask to put you on the Stage; this page has none, so it asks nothing and the core keeps you off it.
    fn('appStageAsk', function () {});
    fn('appStageAskClose', function () {});
    fn('appCopyPaint', function () {
      var el = $('appcopy');
      var done = appMountEl.querySelector('iframe') || C.model.apps.appMode() !== 'client';
      // the core sweeps a stream that stopped; the largest one still coming is the one shown
      var big = C.act.appCopyPainted(!!done);
      if (!big) { if (el) el.remove(); return; }
      var box = el || (function () { var d = document.createElement('div'); d.id = 'appcopy'; appMountEl.appendChild(d); return d; })();
      var pct = Math.max(1, Math.min(99, Math.round((big.got / big.n) * 100)));
      box.textContent = big.got >= big.n ? 'Opening ' + ($('appname').textContent || 'the app') + '…' : 'Copying ' + ($('appname').textContent || 'the app') + ' — ' + pct + '%';
    });
    fn('chatPanelOpen', function () { return false; });
    // the view kit's popovers (the microphone and camera choosers) open above the control they belong to
    fn('placeDockPopover', function (el, anchor) {
      if (!el || !anchor || !el.getClientRects().length) return null;
      var a = anchor.getBoundingClientRect(), pad = 8, w = el.offsetWidth, h = el.offsetHeight;
      var left = Math.max(pad, Math.min(window.innerWidth - w - pad, a.left + a.width / 2 - w / 2));
      var top = a.top - h - pad >= pad ? a.top - h - pad : Math.min(window.innerHeight - h - pad, a.bottom + pad);
      el.style.left = Math.round(left) + 'px'; el.style.top = Math.round(Math.max(pad, top)) + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.transform = 'none'; el.style.margin = '0';
      return top < a.top ? 'above' : 'below';
    });

    // ---- Invite: the room's link ------------------------------------------------------------------------------------
    var shareLink = '';
    fn('paintShareUrl', function (link) { shareLink = String(link || ''); $('share-url').value = shareLink; });
    fn('inviteLinkForModal', function () {
      if (C.model.apps.ROOM().kind !== 'app' && !body.classList.contains('app-room')) { try { var v = C.model.share.viewerShareUrl(); if (v) return v; } catch (e) {} }
      return shareLink;
    });
    function showInvite() {
      var link = names.inviteLinkForModal();
      $('share-url').value = link;
      $('inv-modal').style.display = link ? 'flex' : 'none';
    }
    fn('showInviteModal', showInvite);
    fn('showShareLink', function () { if (C.model.apps.ROOM().kind === 'app') showInvite(); });
    function paintInviteSlot() {
      var btn = $('appinvite'), show = false;
      if (C.model.apps.ROOM().solo) show = C.model.chat.soloShare() === true;
      else if (C.model.apps.ROOM().kind === 'app' && C.model.apps.ROOM().founder) show = true;
      else if (!body.classList.contains('app-room')) show = true;
      btn.style.display = show ? '' : 'none';
    }
    fn('paintInviteSlot', paintInviteSlot);
    $('appinvite').onclick = function () {
      if (C.model.apps.ROOM().solo) {
        var P = root.GifOSPreflight;
        if (P && typeof P.requireMeeting === 'function') P.requireMeeting(function () { C.act.inviteFromSolo(); }); else C.act.inviteFromSolo();
        return;
      }
      showInvite();
    };
    // "Share <app> live" (Invite from a solo app): who may host it while I am away and, for an app that already has a
    // link, keep that link or start a fresh one. The choice goes to the core's go(owned, fresh).
    fn('openShareLiveModal', function (nm, saved, go) {
      var esc = K.esc;
      var bg = document.createElement('div'); bg.className = 'name-modal'; bg.id = 'sharelive';
      bg.innerHTML = '<div class="name-box" style="max-width:440px;text-align:left"><h3>Share ' + esc(nm) + ' live</h3>' +
        '<p>Friends join you with one link. If you drop off (close the tab, lose battery)…</p>' +
        '<label class="perm-row"><input type="radio" name="rmcls" value="owned"' + (!saved || saved.owned ? ' checked' : '') + '><span><b>Only I can host it</b> — the app pauses for everyone until I return. Safest for private data.</span></label>' +
        '<label class="perm-row"><input type="radio" name="rmcls" value="heal"' + (saved && !saved.owned ? ' checked' : '') + '><span><b>Let a friend keep it going</b> — someone still connected takes over hosting. Best for casual shared apps and games.</span></label>' +
        // STREAM IT: a hosted meeting with this app, you its host: your camera shows on the Stage over the app, everyone
        // else listens and talks. A room password lets faces be clear (the core's rule, as in every hosted room).
        '<label class="perm-row"><input type="radio" name="rmcls" value="stream"><span><b>' + esc(T('streamIt', 'Stream it')) + '</b> — ' + esc(T('streamItTip', 'you host a meeting with this app: your camera shows on the Stage over it, everyone else listens and talks.')) + '</span></label>' +
        '<div id="inv-stream" hidden style="margin:.2rem 0 0 1.8rem"><label>' + esc(T('streamPw', 'Room password (people need it to join; with it, faces can be clear)')) + '<br><input id="inv-stream-pw" type="text" autocomplete="off" style="width:100%;box-sizing:border-box;margin-top:4px"></label></div>' +
        (saved
          ? '<p style="margin-top:.9rem"><b>This app already has a link</b> — friends you invited before may still hold it.</p>' +
            '<label class="perm-row"><input type="radio" name="rmlink" value="same" checked><span><b>Keep the same link</b> — everyone you already invited can come right back.</span></label>' +
            '<label class="perm-row"><input type="radio" name="rmlink" value="fresh"><span><b>Start a fresh link</b> — the old link goes dead for good. For when it reached someone it shouldn’t have.</span></label>'
          : '') +
        '<div style="display:flex;gap:.6rem;justify-content:flex-end;margin-top:1rem"><button id="inv-cancel" type="button">Cancel</button><button id="inv-go" type="button">Create link</button></div></div>';
      bg.style.display = 'flex';
      body.appendChild(bg);
      bg.querySelector('#inv-cancel').onclick = function () { bg.remove(); };
      Array.prototype.forEach.call(bg.querySelectorAll('input[name="rmcls"]'), function (r) {
        r.onchange = function () { bg.querySelector('#inv-stream').hidden = bg.querySelector('input[name="rmcls"]:checked').value !== 'stream'; };
      });
      bg.querySelector('#inv-go').onclick = function () {
        if (bg.querySelector('input[name="rmcls"]:checked').value === 'stream') {
          var pw = bg.querySelector('#inv-stream-pw').value;
          bg.remove();
          C.act.streamLink(pw, $('appname').textContent).then(function (url) {
            if (!url) return;
            // the same page under a new fragment loads nothing by itself: load the meeting
            var same = new URL(url, location.href).pathname === location.pathname;
            location.href = url;
            if (same) location.reload();
          }, function () {});
          return;
        }
        var owned = bg.querySelector('input[name="rmcls"]:checked').value === 'owned';
        var fresh = !!(saved && bg.querySelector('input[name="rmlink"][value="fresh"]').checked);
        bg.remove();
        go(owned, fresh);
      };
    });
    $('inv-copy').onclick = function () {
      var v = $('share-url').value;
      try { navigator.clipboard.writeText(v).then(function () { $('inv-copy').textContent = T('invCopied', 'Copied'); }, function () {}); } catch (e) {}
    };
    $('inv-done').onclick = function () { $('inv-modal').style.display = 'none'; };

    // ---- the audio bar ------------------------------------------------------------------------------------------------
    // It shows while this page is in a meeting: an app-first meeting always, an app room once its call is on or Talk is.
    function inMeeting() {
      if (C.model.apps.ROOM().solo) return false;
      // an app room's call is the host's Talk switch: with Talk off every mic is quiet and the control folds away
      if (C.model.apps.ROOM().kind === 'app') return body.classList.contains('audio-on');
      return true;
    }
    function paintBar() {
      var on = inMeeting();
      $('abar').hidden = !on;
      $('afull').hidden = C.model.apps.ROOM().kind === 'app';
      body.classList.toggle('abar-on', on);
      paintAbarH();
    }
    // the version label sits just above the bar, bottom-left (css/run.css), so it never lies on the app's own top bar buttons
    var abarH = '';
    function paintAbarH() {
      var h = $('abar').hidden ? 0 : $('abar').offsetHeight, v = h + 'px';
      if (v !== abarH) { abarH = v; document.documentElement.style.setProperty('--abar-h', v); }
    }
    try { new ResizeObserver(paintAbarH).observe($('abar')); } catch (e) { root.addEventListener('resize', paintAbarH); }
    // the Stage inset's top corners sit under the app's bar (--appbar-h)
    var appbarH = '';
    function paintAppbarH() {
      var ab = $('appbar'), h = ab && ab.offsetHeight ? ab.getBoundingClientRect().bottom : 0, v = Math.round(h) + 'px';
      if (v !== appbarH) { appbarH = v; document.documentElement.style.setProperty('--appbar-h', v); }
    }
    try { new ResizeObserver(paintAppbarH).observe($('appbar')); } catch (e) { root.addEventListener('resize', paintAppbarH); }
    $('afull').onclick = function (e) { e.preventDefault(); location.href = fullHref(); };
    $('anote-full').onclick = function (e) { e.preventDefault(); location.href = fullHref(); };
    $('anote-close').onclick = function () { $('anote').style.display = 'none'; };
    $('awho-btn').onclick = function () { var w = $('awho'); w.hidden = !w.hidden; $('awho-btn').setAttribute('aria-expanded', w.hidden ? 'false' : 'true'); };
    $('leavebtn').onclick = function () { C.act.leaveMeeting(); };
    $('left-rejoin').onclick = function () { location.reload(); };
    $('left-close').onclick = function () { location.href = GifOS.update ? GifOS.update.homeHref() : './';   /* the update library's one answer (the core's name for it left with the screen helpers, and this tap threw) */ };

    // ---- WATCH MODE (#watch=1: GifOS Monitor's frame for one room) ---------------------------------------------------
    // The Monitor shows a room's cameras as small stills it asks for itself and opens one camera at a time, full size, in
    // this frame. That camera's own tile is shown over the page: the same <video> the media plane plays it into, carrying
    // the receiver's blur classes the plane sets on it (blur1 / blur2, drawn by css/meet.css's .tile video rules), so an
    // opened camera is drawn exactly as the meeting page draws it. Nothing else is drawn: no grid, no other tile.
    var watchOn = /(^#|&)watch=1(&|$)/.test(location.hash || ''), shown = null;
    function watchPaint() {
      var W = root.gifosWatch, pid = null, p = null;
      try { var s = W && W.state ? W.state() : null; if (s) for (var i = 0; i < s.people.length; i++) if (s.people[i].opened) { pid = s.people[i].id; break; } } catch (e) {}
      try { p = pid ? C.model.roster.peers().get(pid) : null; } catch (e) { p = null; }
      var tile = (p && p.tile) || null;
      if (shown && shown !== tile) { shown.classList.remove('tile', 'watch-open'); shown.hidden = true; ears.appendChild(shown); }
      shown = tile;
      body.classList.toggle('watch-open', !!shown);
      if (!shown) return;
      if (!shown.classList.contains('watch-open')) { shown.classList.add('tile', 'watch-open'); shown.hidden = false; body.appendChild(shown); }
      var bw = (root.innerWidth || 320) + 'px';
      if (shown.style.getPropertyValue('--bw') !== bw) shown.style.setProperty('--bw', bw);   // the tile's width: what the blur strength is a share of
    }

    // A watching seat may record (the Monitor's Record: the room's record trigger). Its recording mark is the page's own
    // #barrec, shown on this page whenever the core says someone records, as the meeting page's floating bar shows it;
    // the media plane starts a recorder only once that mark and the seat's own chip are on screen.
    fn('paintRoomTrust', function () {
      if (!watchOn) return;
      var rec = $('barrec'); if (!rec) return;
      if (rec.closest('#media-stubs')) { rec.className = 'watch-rec'; rec.textContent = '\u23fa REC'; body.appendChild(rec); }
      var on = false; try { on = !!C.model.rec.someone(); } catch (e) { on = false; }
      rec.hidden = !on;
    });

    var names = H.finish();
    return {
      names: names,
      setup: function () {
        C.act.sink(stagefeedEl, { role: 'strip', id: 'area' });   // the media plane plays the Stage strip here
        C.act.sink(appMountEl, { role: 'app', id: 'mount', status: statusEl });   // the meeting's app runtime mounts an app here
        B.on('media.strip', K.stageTile(C, stagefeedEl, names));   // in the strip's tile this view makes
        paintBar(); paintWho();
        K.careLines(C, B);   // the care camera line and the camera watch's alarm (care.js, alarm.js paint them)
        try { names.paintControls(); } catch (e) {}
        try { names.applyRoomHelp(); } catch (e) {}
        setInterval(function () { appWaitTick(); paintStage(); }, GifOS.timings.APP_ROOM_BEAT_MS);   // the app room's beat (and the Stage's picture state)
        paintStage(); paintAppbarH();
        if (watchOn) setInterval(watchPaint, GifOS.timings.CAM_LOOK_MS);   // the Monitor's open camera, at the watch seat's own pace
        // The recorder says what it does through the core (media.rec); the watching seat's REC mark follows at once, so the
        // mark is on screen before the recorder checks for it (it refuses to record without it).
        if (watchOn) B.on('media.rec', function () { try { names.paintRoomTrust(); } catch (e) {} });
        root.__gifosAudioView = { people: people, fullHref: fullHref, standIns: names.standInsForTest };
      },
    };
  }

  K.part(part);
})(typeof window !== 'undefined' ? window : globalThis);
