/*
 * GifOS Core: part "view" for embed.html (gifos.app/embed). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * The broadcast viewer as a video player in someone else's page. The meeting is the same signed core and browser
 * media plane as the meeting page; this file is the only view: a player, not the meeting's screen.
 *
 * HOW A SECOND PAGE HOSTS THE CORE: the shared view library keeps the contract (js/core/view/kit.js, GifOS.viewKit.host):
 *   - every name the core and the media plane ask of the view exists. The ones a player has no use for are the
 *     linker's counted stand-ins (GifOS.core.standIn, as the Node host's headless view), and the view's VARIABLES the
 *     media plane reads (its elements) are real: the stage feed this page shows, detached stand-ins for controls a
 *     player does not have;
 *   - a view function whose result the core takes apart returns a record (makeTile, as js/core/node.js VIEW_RECORDS);
 *   - the player draws what the core already decides: the stage picture the media plane hands paintStageStrip, the
 *     blur level blurLevelFor gives each face on the stage, the not-live line paintBcQuiet carries, the door's
 *     password prompt showPwModal raises, the count the room keeps, the chat lines and the host's chat and reaction
 *     switches. Nothing here decides a rule.
 *
 * THE BAR (bottom right): chat, reactions, info, float, full screen, then the gear. The gear holds the rows a viewer
 * sets and forgets (volume, mute, captions, audio only, the Stage picture, Watch on GifOS). The page owner picks which
 * of them a viewer gets (CONTROL_KEYS, data-controls); the info button and its GifOS line always show. Every bar
 * control fades after the meeting's own CHROME_IDLE_MS of no pointer, touch or key, and comes back on any of them;
 * an open panel, the unmute prompt and the password button never fade.
 * Layer: Views.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  try { delete GifOS.takePurchases; } catch (e) {}   // the embed shows no purchases: nothing on this page takes the purchase handle
  var K = GifOS.viewKit;
  if (!K || !GifOS.core || !(GifOS.coreParts || {}).core) return;

  function part(L) {
    var $ = function (id) { return document.getElementById(id); };
    // the elements the media plane reads: the stage feed this page shows; the rest are the kit's detached stand-ins
    var stagefeedEl = $('stagefeed');
    var H = K.host(L, { elements: { stagefeedEl: stagefeedEl } });
    var C = H.C, M = H.M, names = H.names, fn = H.fn;

    // ---- words -------------------------------------------------------------------------------------------------
    // The embed catalog (i18n/<locale>/embed.json). English stays beside each call and in the markup: English never
    // waits for a catalog, and a key a language lacks reads in English.
    var I18 = null;
    function tr(key, en, args) {
      if (I18 && I18.ui() !== 'en' && I18.has('embed.' + key)) { try { return I18.t('embed.' + key, args || {}); } catch (e) {} }
      return args ? String(en).replace(/\{(\w+)\}/g, function (m, k) { return Object.prototype.hasOwnProperty.call(args, k) ? String(args[k]) : m; }) : en;
    }

    // ---- the player ------------------------------------------------------------------------------------------
    // The controls are presentation only. They never change what the core decides (who is hosted, the password, the
    // sound gate, what the room sends this seat). Keys come from the hash the embedder wrote. The core rebuilds its
    // params from its own whitelist and drops this one.
    var CONTROL_KEYS = ['volume', 'mute', 'captions', 'audioonly', 'tabs', 'inset', 'fullscreen', 'pip', 'chat', 'transcript', 'reactions', 'names', 'watch', 'replay'];
    var CONTROL_DEFAULT = ['volume', 'audioonly', 'fullscreen', 'pip', 'chat', 'transcript', 'reactions', 'names', 'watch', 'replay'];
    function controlsFromHash(hash) {
      var set = new Set();
      var has = false, raw = '';
      try {
        var q = new URLSearchParams(String(hash || '').slice(1));
        has = q.has('controls');
        raw = has ? String(q.get('controls') || '') : '';
      } catch (e) { has = false; }
      // The password card (#emb-card), the Enter password button (#emb-lock), the not-hosted / no-broadcast / not-live
      // message (#emb-msg) and the info button with its GifOS line are never controls: they always show.
      if (!has) { CONTROL_DEFAULT.forEach(function (k) { set.add(k); }); return set; }
      var tokens = raw.toLowerCase().split(',').map(function (t) { return t.replace(/[^a-z]/g, ''); }).filter(Boolean);
      if (!tokens.length || tokens.every(function (t) { return t === 'none'; })) return set;
      if (tokens.indexOf('all') >= 0) { CONTROL_KEYS.forEach(function (k) { set.add(k); }); return set; }
      CONTROL_KEYS.forEach(function (k) { if (tokens.indexOf(k) >= 0) set.add(k); });
      return set;
    }
    var controls = controlsFromHash(location.hash);
    root.__gifosEmbedControls = function () {
      var out = [];
      CONTROL_KEYS.forEach(function (k) { if (controls.has(k)) out.push(k); });
      return out;
    };
    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    var ccOn = lsGet('gifos.embed.cc') === '1', ccAvail = false, ccText = '', ccUntil = 0, ccTimer = 0;
    // Audio only: this viewer's screen stops drawing the pictures (CSS hides the video elements). It is never a
    // subscription change: the seat keeps receiving and forwarding video for the room exactly as before.
    // Show names: the names this player draws over the Stage picture (viewKit.stageNames); on by default, this viewer's
    // choice, kept in this browser. Nothing sent changes: the Stage picture never carries the names.
    var showNames = !(controls.has('names') && lsGet('gifos.embed.names') === '0');
    document.body.classList.toggle('names-off', !showNames);
    var audioOnly = controls.has('audioonly') && lsGet('gifos.embed.audioonly') === '1';
    document.body.classList.toggle('emb-inset-lock', !controls.has('inset'));
    // The entry the core parsed (its EMBED whitelist): read when first asked, after the core's first steps ran.
    var why = 'name', room = '', av = '', title = '', ready = false;
    function entry() {
      if (ready) return;
      ready = true;
      var params = C.model.room.params();   // the core's room model (0.9.28 thin page: params is no longer a bare core export)
      why = params.get('embed') || 'name';
      var link = C.model.room.LINK();   // the room this embed names (js/core/link.js)
      room = link.room || '';
      av = link.v || '';
      title = params.get('title') || '';
      paintTitle();
      if (why === 'ok') {
        var w = $('emb-watch');
        w.href = location.origin + '/cast#' + GifOS.link.hash({ room: room, v: av });
        var showWatch = controls.has('watch');
        w.hidden = !showWatch;
        var wr = $('emb-m-watch'); if (wr) wr.hidden = !showWatch;
        $('emb-mute').hidden = false;
      }
    }
    // The title is the one the embedder wrote (data-title, up to 80 characters), else the room's name. The top bar
    // cuts it to fit; the info panel shows it whole. A room has no public description yet, so the panel has none.
    function paintTitle() {
      var t = title || room || tr('defaultTitle', 'GifOS Broadcast');
      $('emb-title').textContent = t;
      $('emb-info-title').textContent = t;
    }
    var quiet = { text: '' };
    var tried = false;

    function stageVideo() { return stagefeedEl.querySelector('.rowtile video'); }
    // ONEFACE S6: every face this player draws takes its level from the one face rule (the media plane's facePaint ->
    // the core's faceLevel), the same call /meet makes for the same picture: the Stage strip as the Stage, a share as
    // its sharer's Stage picture. No answer (no media plane): blurred.
    function facePaint(el, subj, kind) { var lv; try { lv = M.facePaint(el, subj, kind); } catch (e) { lv = null; } return typeof lv === 'number' ? lv : 2; }
    function shareFace(sid) { return sid ? { id: sid, where: 'stage', pic: 'cam' } : {}; }
    var shotProbe = document.createElement('i');   // a detached element: the level a share shot would be taken at
    function watchCount() { return K.watchCount(C); }
    function hear(on) {
      M.setServiceHeard(!!on);   // the plane holds the person's stage sound and mixes by it
      paint();
    }
    // ONE TAP (Nathan 2026-12-07): the viewer's first tap on the player is the sound's gesture AND this viewer's own clear
    // choice for the Stage, wherever the core's rules offer it (clearNoPwState.offer: a host order such as Blur for all, a
    // password or a missing right say no, and then the tap only unmutes with the reason still shown). The viewer's own
    // explicit-content check still runs after it and can still blur. Never touches this viewer's own camera.
    // hear() comes first and synchronously: WebKit wants the gesture for the sound.
    function oneTap() {
      if (roomHosted()) hear(true);   // idempotent: the unblur prompt only shows while the sound is already on
      var cst = { mode: '', tapped: false, offer: false };
      try { cst = C.clearNoPwState() || cst; } catch (e) {}
      if (cst.mode && !cst.tapped && cst.offer !== false) { try { C.tapUnblur(); } catch (e) {} }
      paint();
    }
    // The player draws received video for a person: the core's explicit-content check reads this (xvScreen). Left to the stand-in it
    // answered nothing, so a gifos.tv viewer's own check never ran (found by ONETAP, 2026-12-07; since XVSCREEN e5ed62a6).
    fn('xvShowsVideo', function () { return true; });
    function clearOffered() {
      var cst = { mode: '', tapped: false, offer: false };
      try { cst = C.clearNoPwState() || cst; } catch (e) {}
      return !!cst.mode && !cst.tapped && cst.offer !== false;
    }
    // HOSTED RIGHT NOW: the core's live answer from the room's signed host state (an admin room's host, or an open
    // room's captor, present). Not hosted: the card, no picture, no sound (the media plane gates the sound on the same
    // check); hosted again: the picture comes back by itself, muted until a tap.
    function roomHosted() { try { return why === 'ok' && !!C.model.members.hosted(); } catch (e) { return false; } }
    // WHAT THE PLAYER MAY SAY: the core's answer (members.embed): 'connecting' | 'offline' | 'noconn' | 'room', and whether the
    // host was here and left. This view keeps no clock on the room: it paints the answer. holdLine: a line that speaks for itself
    // while the host is here (a password, or the broadcast's own schedule line: "has not started" is not said while the host's
    // picture is still on its way).
    var ended = false, leftNow = false;
    function verdict() {
      if (why !== 'ok') return 'room';
      var holdLine = !!(C.pwBlocked || (quiet.text && quiet.sched && (quiet.sched.phase === 'future' || quiet.sched.phase === 'soon')));
      var v = { know: 'connecting', ended: false };
      try { v = C.model.members.embed(holdLine) || v; } catch (e) {}
      ended = !!v.ended;
      leftNow = !!v.left;
      return v.know;
    }
    // ---- the full door: "Viewer limit reached", the Unlimited upsell and the $1 pass -------------------------------
    // A hosted room without a plan holds five seats. The core knows (leftDialogUp after the relay's 4020), keeps knocking
    // by itself and lets this seat in when a place opens or a right arrives; this view only says so and offers the way in.
    var passWin = null, fullOn = false;
    function unlimitedPrice() { try { return GifOS.rights.prices().plan || '$5'; } catch (e) { return '$5'; } }   // the cheapest plan with no people line (an offer's words)
    function paintFullDoor(on) {
      var box = $('emb-fd'), row = $('emb-m-pass');
      if (!box) return;
      if (on !== fullOn) {
        fullOn = on;
        if (on) {
          $('emb-fd-text').textContent = tr('msgFull', 'Viewer limit reached.');
          $('emb-fd-up').textContent = tr('fullUp', 'Upgrade to Unlimited for {price}/month', { price: unlimitedPrice() });
          $('emb-fd-pass').textContent = tr('fullPass', '{price} pass: 4 hours of Unlimited', { price: passPrice() });
          $('emb-fd-wait').textContent = tr('fullWait', 'You’ll get in automatically as soon as a place opens.');
          if (row) row.firstChild.textContent = tr('fullPass', '{price} pass: 4 hours of Unlimited', { price: passPrice() });
        }
      }
      box.hidden = !on;
      if (row) row.hidden = !on;
    }
    // The pass offered at a full door: the cheapest pass on sale whose line items admit there (an offer's words).
    function passPrice() { try { return GifOS.rights.prices().pass || '$1'; } catch (e) { return '$1'; } }
    // The pass is bought in a top-level window of gifos.app (a frame on another site keeps its own partitioned storage, so a pass bought
    // in a separate tab would not be seen here) and handed back by postMessage: only the pass wallet crosses, only from that window,
    // only to this frame's own origin.
    function openPass() {
      try { passWin = root.open('/subscription#embedpass', 'gifos-embedpass', 'width=480,height=760'); } catch (e) { passWin = null; }
    }
    root.addEventListener('message', function (ev) {
      var d = ev && ev.data;
      if (!d || d.gifos !== 'embedpass' || ev.origin !== location.origin || !passWin || ev.source !== passWin) return;
      var R = GifOS.rights; if (!R || !R.install || !d.wallet) return;
      R.install({ wallet: d.wallet, via: 'embed' }).then(function () { try { R.start(); } catch (e) {} paint(); }, function () {});
    });
    var wasHosted = null;
    function paint() {
      entry();
      var hosted = roomHosted();
      if (hosted !== wasHosted) {
        wasHosted = hosted;
        document.body.classList.toggle('emb-unhosted', !hosted);
        if (!hosted && M.serviceHeard) M.setServiceHeard(false);
        else { try { M.applyBuses(); } catch (e) {} }
      }
      paintShares();
      paintStrip();
      var v = stageVideo();
      var picture = hosted && !!(v && v.srcObject);
      // Still at the door (no seat yet) the host's signed state has not been heard, which says nothing about the room: the core's
      // answer stays Connecting until the way in is done (a TURN-only viewer waits here longest: hotel Wi-Fi, 0.9.28.30 field).
      var know = verdict();
      var full = false; try { full = !picture && !!C.leftDialogUp(); } catch (e) {}   // turned away at a full door (a hosted room's people line): the core stands aside and knocks again; only that sets the left screen in this player
      if (picture) know = 'room';   // a picture is playing: nothing to wait on
      // the Stage picture: its class, size and no raw browser float (a blurred picture floats only through the lens)
      if (v) facePaint(v, { pic: 'strip' });
      var pre = false;
      try { pre = picture && !!C.bcPreInRoom(); } catch (e) {}
      // The core's off-air line can trail the picture by a beat (the host's stage seat is signed a little after its first frame):
      // a picture that is playing outranks the plain "has not started" line, a schedule line (starts at / about to start) stands.
      var qtext = quiet.text;
      if (picture && !(quiet.sched && (quiet.sched.phase === 'future' || quiet.sched.phase === 'soon'))) qtext = '';
      var st = why !== 'ok' ? 'off' : pre ? 'pre' : (picture && !qtext) ? 'watching' : 'off';
      var live = $('emb-live');
      if (live.dataset.state !== st) live.dataset.state = st;
      var word = st === 'watching' ? tr('live', 'LIVE') : st === 'pre' ? tr('pre', 'PRERECORDED')
        : why !== 'ok' ? tr('offline', 'OFFLINE')
        : full ? tr('pillFull', 'FULL')
        : know === 'connecting' ? tr('connecting', 'CONNECTING')
        : (know === 'noconn' || know === 'offline') ? tr('noConn', 'NO CONNECTION') : tr('offline', 'OFFLINE');
      if ($('emb-live-txt').textContent !== word) $('emb-live-txt').textContent = word;
      var cw = st === 'off' ? '' : tr('watching', '{n} watching', { n: watchCount() });
      if ($('emb-count').textContent !== cw) $('emb-count').textContent = cw;
      var heard = !!M.serviceHeard;
      $('emb-play').hidden = heard || st === 'off';
      // The one overlay names both when its tap will do both; otherwise it says only what it does.
      var ps = $('emb-play').querySelector('span');
      var pw = clearOffered() ? tr('tapUnmuteUnblur', 'Tap to unmute and unblur') : tr('tapUnmute', 'Tap to unmute');
      if (ps && ps.textContent !== pw) ps.textContent = pw;
      // Second prompt, after the unmute one (never both): sound is on, the Stage is blurred and this viewer may unblur it
      // (offer is false while a host's blur order wins).
      var cst = { mode: '', tapped: false, offer: false, pic: '' };
      try { cst = C.clearNoPwState() || cst; } catch (e) {}
      $('emb-unblur').hidden = !(heard && st !== 'off' && !!cst.mode && !!cst.pic && !cst.tapped && cst.offer !== false);
      var mw = heard ? tr('mute', 'Mute') : tr('unmute', 'Unmute');
      if ($('emb-mute').textContent !== mw) { $('emb-mute').textContent = mw; $('emb-mute').setAttribute('aria-pressed', heard ? 'false' : 'true'); }
      var card = $('emb-card');
      var mt = why !== 'ok' ? tr('msgName', 'This embed does not name a GifOS broadcast.')
        : full ? ''
        : know === 'connecting' ? tr('msgConnecting', 'Connecting to the meeting… The video will start in a moment.')
        : know === 'offline' ? tr('msgOffline', 'You appear to be offline. Trying again…')
        : know === 'noconn' ? tr('msgNoConn', 'Couldn’t connect to the broadcast. Trying again…')
        // a broadcast that ended while this player watched says so plainly; one that is not on yet (or just ended
        // before this player came in) says it starts by itself
        : !hosted ? (ended ? tr('msgEnded', 'This broadcast just ended.') : tr('msgOffAir', 'This broadcast isn’t live right now. It may have just ended. It plays here by itself when it’s back.'))
        : qtext ? qtext
        : (!picture && C.pwBlocked) ? tr('msgPw', 'This broadcast has a room password.')
        : !picture ? tr('msgNotLive', 'Not live right now.') : '';
      var msg = $('emb-msg');
      if (msg.textContent !== mt) msg.textContent = mt;
      msg.hidden = !mt || !card.hidden;
      paintFullDoor(full && why === 'ok' && card.hidden);
      $('emb-lock').hidden = !(C.pwBlocked && card.hidden);
      K.clearButtons(C, document.querySelector('.emb-bar'), 'emb-btn', document.querySelector('.emb-bar .emb-fill'));
      K.clearReportButton(C, document.querySelector('#emb-info-panel .emb-info-body'), 'clear-rep', 'emb-btn emb-rep');   // Report lives in the info panel, never on the control row
      measureBar();   // a hosted room with a clear right: the viewer's own tap, as on /meet; text buttons beside Unmute, before the icons and the gear
      document.body.classList.toggle('emb-audioonly', audioOnly);
      $('emb-audionote').hidden = !(audioOnly && hosted && why === 'ok');
      paintInsetRow();
      syncRows();
      aimFloat();
      try { K.stageNames(C, M); } catch (e) {}
      paintSeat();
      calmSoon();
    }

    // ---- JOIN THE MEETING (the page owner's data-expand="meeting", the core's EMBED.expand) -------------------------
    // The viewer's own seat steps into the meeting in place (the core's embedJoin): the same seat, links, room key and
    // Stage sound; no new knock. Joined, it hears its row like anyone in the meeting, and may turn on its microphone and
    // camera (both off until the person turns them on), raise a hand, chat and see who is here. Leave makes it a viewer
    // again. The room's rules are the core's, unchanged: the waiting room, the host's orders, every receiver's blur.
    function expandOffered() { try { return !!(C.EMBED && C.EMBED.expand) && why === 'ok'; } catch (e) { return false; } }
    function joined() { try { return !!C.embedIn(); } catch (e) { return false; } }
    // The page that framed this player must allow the device (its iframe's allow=). A browser that cannot say lets the
    // browser's own answer to the ask decide; a refusal there is said in the toast.
    function devAllowed(kind) {
      var pp = document.permissionsPolicy || document.featurePolicy;
      try { if (pp && typeof pp.allowsFeature === 'function') return !!pp.allowsFeature(kind === 'cam' ? 'camera' : 'microphone'); } catch (e) {}
      return true;
    }
    function meetLink() { return location.origin + '/meet#' + GifOS.link.hash({ room: room, v: av }); }
    var toastT = 0;
    function toast(text) {
      var t = $('emb-toast');
      clearTimeout(toastT);
      t.textContent = text || ''; t.hidden = !text;
      if (text) toastT = setTimeout(function () { t.hidden = true; }, GifOS.timings.EMBED_SYNC_MS);
    }
    // the core's status words (a refused device, a host's order) reach a joined seat as a short line; a viewer stays quiet
    fn('paintStatusNotice', function (m) { if (joined() && m) toast(String(m)); });
    function showJoinCard(on) {
      var c = $('emb-join-card');
      c.hidden = !on;
      if (on) { var ni = $('emb-join-name'); ni.maxLength = GifOS.link.NAME_MAX; ni.value = myName(); try { ni.focus(); ni.select(); } catch (e) {} }
      paint();
    }
    function joinNow() {
      var n = $('emb-join-name').value.replace(/\s+/g, ' ').trim().slice(0, GifOS.link.NAME_MAX);
      if (!n) { try { $('emb-join-name').focus(); } catch (e) {} return; }
      try { GifOS.store.setName(n); } catch (e) {}
      lsSet(NAMED_KEY, '1');
      $('emb-join-card').hidden = true;
      if (!M.serviceHeard) hear(true);   // the Join tap is the person's own: the meeting's sound plays
      var ok = false;
      try { ok = !!C.embedJoin(); } catch (e) { ok = false; }
      if (ok) tell('meeting');
      paint();
    }
    function leaveNow() {
      setPanel(null);
      $('emb-dev-card').hidden = true;
      try { M.closeCamChooser(); } catch (e) {}
      try { C.embedLeave(); } catch (e) {}
      tell('viewer');
      paint();
    }
    // the page that framed this player may make room for a meeting (embed.js grows the box while joined); nothing else is said
    function tell(mode) { try { if (root.parent && root.parent !== root) root.parent.postMessage({ gifos: 'embed', mode: mode }, '*'); } catch (e) {} }
    // SEEN, NOT STAGED: a device turns on only from a confirm this frame shows in plain view. It must have been up for
    // EMBED_DEV_CONFIRM_MS, so a tap meant for something else cannot land on it; where the browser can tell
    // (IntersectionObserver v2), a confirm covered, moved or see-through refuses the tap.
    var dev = { kind: '', at: 0, seen: null }, devOk = { mic: false, cam: false }, devIo = null;
    try {
      if (root.IntersectionObserver && root.IntersectionObserverEntry && 'isVisible' in root.IntersectionObserverEntry.prototype) {
        devIo = new root.IntersectionObserver(function (es) { es.forEach(function (e) { dev.seen = !!e.isVisible; }); }, { trackVisibility: true, delay: 100 });
      }
    } catch (e) { devIo = null; }
    function askDev(kind) {
      dev.kind = kind; dev.at = Date.now(); dev.seen = devIo ? false : null;
      var mic = kind === 'mic', allowed = devAllowed(kind);
      $('emb-dev-title').textContent = mic ? tr('devMicTitle', 'Turn on your microphone?') : tr('devCamTitle', 'Turn on your camera?');
      $('emb-dev-hint').textContent = mic ? tr('devMicHint', 'People in the meeting will hear you.') : tr('devCamHint', 'People in the meeting will see you, blurred as you choose next.');
      var perm = $('emb-dev-perm');
      perm.hidden = allowed; $('emb-dev-go').hidden = !allowed;
      if (!allowed) {
        perm.textContent = '';
        perm.appendChild(document.createTextNode(mic ? tr('devMicBlocked', 'This website has not allowed the microphone in its player. You can still listen and chat here, or ') : tr('devCamBlocked', 'This website has not allowed the camera in its player. You can still listen and chat here, or ')));
        var a = document.createElement('a'); a.href = meetLink(); a.target = '_blank'; a.rel = 'noopener'; a.textContent = tr('devOpenMeet', 'join from ' + root.GifOS.env.host);
        perm.appendChild(a); perm.appendChild(document.createTextNode('.'));
      }
      $('emb-dev-card').hidden = false;
      if (devIo) { try { devIo.disconnect(); devIo.observe($('emb-dev-card')); } catch (e) {} }
      try { (allowed ? $('emb-dev-go') : $('emb-dev-later')).focus(); } catch (e) {}
      paint();
    }
    function devConfirmed() {
      var kind = dev.kind;
      if (!kind || $('emb-dev-card').hidden) return;
      if (Date.now() - dev.at < GifOS.timings.EMBED_DEV_CONFIRM_MS || dev.seen === false) return;   // not on screen long enough, or not plainly in view
      $('emb-dev-card').hidden = true;
      if (devIo) { try { devIo.disconnect(); } catch (e) {} }
      devOk[kind] = true;
      if (kind === 'mic') names.micBtn.onclick(); else names.camBtn.onclick();
      paint();
    }
    function micTap() {
      if (!joined()) return;
      var muted = !!C.myStatus.muted;
      if (muted && (!devOk.mic || !devAllowed('mic'))) { askDev('mic'); return; }
      names.micBtn.onclick();   // the media plane's own tap: the first one opens the microphone, later ones mute and unmute
    }
    function camTap() {
      if (!joined()) return;
      var off = !!C.myStatus.camOff;
      if (off && (!devOk.cam || !devAllowed('cam'))) { askDev('cam'); return; }
      names.camBtn.onclick();   // off: the meeting's own "how you appear" choice (Max blur, Min blur, No blur); on: turns it off
    }
    // A popup stays inside the visible frame: the shared placement rule (js/core/view/view.js placeDockPopover): above the
    // control when it fits, else below, else the larger side with its height capped (it scrolls inside); sideways centred
    // on the control and kept inside the frame. The frame is the visual viewport.
    function placeNear(el, anchor) {
      if (!el || !anchor || !el.getClientRects().length) return null;
      var s = el.style;
      s.position = 'fixed'; s.right = 'auto'; s.bottom = 'auto'; s.transform = 'none'; s.margin = '0'; s.maxHeight = ''; s.left = '0px'; s.top = '0px';
      var vv = root.visualViewport, vl = vv ? vv.offsetLeft : 0, vt = vv ? vv.offsetTop : 0;
      var vw = vv ? vv.width : innerWidth, vh = vv ? vv.height : innerHeight, pad = 8, gap = 8;
      var a = anchor.getBoundingClientRect();
      var w = Math.min(el.offsetWidth, vw - 2 * pad);
      var want = el.scrollHeight + (el.offsetHeight - el.clientHeight);
      var above = Math.floor(a.top - gap - (vt + pad)), below = Math.floor(vt + vh - pad - (a.bottom + gap));
      var side = want <= above ? 'above' : (want <= below ? 'below' : (above >= below ? 'above' : 'below'));
      var h = Math.min(want, Math.max(0, side === 'above' ? above : below));
      var y = Math.max(vt + pad, Math.min(vt + vh - pad - h, side === 'above' ? a.top - gap - h : a.bottom + gap));
      var x = Math.max(vl + pad, Math.min(vl + vw - pad - w, a.left + a.width / 2 - w / 2));
      s.maxHeight = Math.floor(h) + 'px'; s.overflowY = 'auto';
      s.left = Math.round(x) + 'px'; s.top = Math.round(y) + 'px';
      el.dataset.side = side;
      return side;
    }
    // the media plane opens its camera choice beside the view's camera button; this player puts it by its own
    fn('placeDockPopover', function (el, anchor) { return placeNear(el, $('emb-cam')); });
    addEventListener('resize', function () { var c = $('camchooser'); if (c && !c.hidden) placeNear(c, $('emb-cam')); });

    // ---- SELF VIEW AND THE ROW'S TILES (joined seat) ----------------------------------------------------------------
    // The media plane makes a tile per person (makeTile) and binds that person's picture to its <video> through the one
    // face renderer (faceApply / facePaint: blur level from the core's faceLevel). This player only gives those tiles a
    // place to show: a strip above the bar, visible while the seat is joined. No video binding here.
    fn('makeTile', function (id, name, isMe, headless) {
      var tile = document.createElement('div');
      tile.className = 'tile' + (isMe ? ' me' : ''); tile.dataset.peer = id;
      var video = document.createElement('video'); video.autoplay = true; video.playsInline = true; if (isMe) video.muted = true;
      var avatar = document.createElement('div'); avatar.className = 'avatar'; avatar.textContent = String((name || '?').trim()[0] || '?').toUpperCase();
      var label = document.createElement('span'); label.className = 'name'; label.textContent = name || '…';
      var chips = document.createElement('div'); chips.className = 'chips';
      var cap = document.createElement('div'); cap.className = 'cap';
      tile.appendChild(video); tile.appendChild(avatar); tile.appendChild(label);
      if (!headless) $('emb-tiles').appendChild(tile);
      return { tile: tile, video: video, label: label, avatar: avatar, chips: chips, cap: cap, modbar: isMe ? null : document.createElement('div'), voteBtn: isMe ? null : document.createElement('button') };
    });
    // The strip is the room's row, as /meet lays it out: the people on the Stage are the picture above and get no second
    // face here (the core's stageIds, the same answer /meet's layout reads); a sharer's face stays in the row (their screen
    // is the Stage), and so does my own self view.
    function paintStrip() {
      var box = $('emb-tiles'); if (!box) return;
      var stg = []; try { stg = C.stageIds() || []; } catch (e) { stg = []; }
      for (var i = 0; i < box.children.length; i++) {
        var t = box.children[i], id = t.dataset.peer, staged = false;
        if (id && !t.classList.contains('me') && stg.indexOf(id) >= 0) { staged = true; try { if (C.sharingScreen(id)) staged = false; } catch (e) {} }
        if (t.classList.contains('emb-staged') !== staged) t.classList.toggle('emb-staged', staged);
      }
    }
    function handTap() {
      if (!joined()) return;
      C.myStatus.hand = C.myStatus.hand ? null : Date.now();
      try { C.broadcastStatus(); } catch (e) {}
      paint();
    }
    var pplSig = '';
    function renderPeople() {
      if (panel !== 'people') return;
      var list = K.present(C), ul = $('emb-people-log');
      var sig = list.map(function (p) { return p.id + '|' + p.name + '|' + (p.muted ? 1 : 0) + (p.bot ? 1 : 0); }).join(';');
      if (sig === pplSig) return;
      pplSig = sig;
      ul.textContent = '';
      list.forEach(function (p) {
        var li = document.createElement('li');
        var b = document.createElement('b'); b.textContent = p.me ? tr('peopleYou', '{name} (you)', { name: p.name }) : (p.name || tr('peopleGuest', 'Guest'));
        li.appendChild(b);
        if (p.bot) { var t = document.createElement('span'); t.className = 'emb-tag'; t.textContent = tr('peopleBot', 'bot'); li.appendChild(t); }
        ul.appendChild(li);
      });
    }
    function paintSeat() {
      var offer = expandOffered(), inn = offer && joined();
      document.body.classList.toggle('emb-joined', inn);
      $('emb-join').hidden = !(offer && !inn && roomHosted() && $('emb-join-card').hidden);
      $('emb-seat').hidden = !inn;
      // The player plays only while the room is hosted: a meeting that loses its host for good sends a joined seat back to
      // the card (the same seat, a viewer again), as it does every viewer.
      if (inn) { verdict(); if (leftNow) { leaveNow(); return; } }
      if (!inn) {
        if (!$('emb-join-card').hidden && !(offer && roomHosted())) $('emb-join-card').hidden = true;
        $('emb-dev-card').hidden = true;
        if (panel === 'people') setPanel(null);
        return;
      }
      var st = C.myStatus || {};
      var mic = $('emb-mic'), cam = $('emb-cam'), hand = $('emb-hand');
      var micOn = !st.muted, camOn = !st.camOff;
      mic.classList.toggle('off', !micOn); mic.setAttribute('aria-pressed', micOn ? 'true' : 'false');
      mic.setAttribute('aria-label', micOn ? tr('micOff', 'Turn off microphone') : tr('micOn', 'Turn on microphone'));
      mic.classList.toggle('blocked', !devAllowed('mic'));
      cam.classList.toggle('off', !camOn); cam.setAttribute('aria-pressed', camOn ? 'true' : 'false');
      cam.setAttribute('aria-label', camOn ? tr('camOff', 'Turn off camera') : tr('camOn', 'Turn on camera'));
      cam.classList.toggle('blocked', !devAllowed('cam'));
      var up = !!st.hand;
      hand.setAttribute('aria-pressed', up ? 'true' : 'false');
      hand.setAttribute('aria-label', up ? tr('handDown', 'Lower hand') : tr('handUp', 'Raise hand'));
      renderPeople();
    }
    root.__gifosEmbedSeat = function () {   // test read (the page's own state only)
      var id = ''; try { id = C.model.me.myId(); } catch (e) {}
      return { offered: expandOffered(), joined: joined(), id: id, muted: !!(C.myStatus || {}).muted, camOff: !!(C.myStatus || {}).camOff, mic: devAllowed('mic'), cam: devAllowed('cam') };
    };

    // What the core asks of the view that a player answers.
    // The Stage picture: the media part's own paintStageStrip (shared with the meeting page) draws it into #stagefeed
    // and asks the view to lay out again (layout, paintStagePlate), which repaints the player.
    // ---- SHARES: screen, app and agenda as tabs; the selected one fills the player and the Stage floats in one inset --
    // The core keeps the list and the choice (ctRefresh, GifOS.meetContent); this view only draws them. Viewers receive.
    fn('ctInit', function () {
      if (C.CT) return C.CT;
      if (!GifOS.meetContent || !GifOS.meetAgenda) return null;
      C.CT = { el: $('emb-share'), panes: new Map(), st: GifOS.meetContent.state(), items: [], plan: null,
        ag: null, agW: null, agStart: 0, agLocal: false, agEdit: false, agTick: 0, present: false, presentFs: false,
        facesHidden: false, speaker: null, speakerAt: 0, lastSig: '', phone: false, rect: null };
      return C.CT;
    });
    fn('ctAppInfo', function () {   // an app someone in the room shares (this player runs no apps: it names it)
      var by = null, nm = '';
      try { C.statusOf.forEach(function (st, pid) { if (!by && st && st.app && st.app.s) { by = pid; nm = String(st.app.n || st.app.name || ''); } }); } catch (e) {}
      return by ? { on: true, name: nm, by: by, mine: false } : null;
    });
    var shareSig = '';
    function shareItems() { try { return roomHosted() ? (C.ctRefresh() || []) : []; } catch (e) { return []; } }
    function shareLabel(it) { try { return C.ctLabel(it); } catch (e) { return it.kind; } }
    function paintShares() {
      var items = shareItems(), CT = C.CT;
      var sel = CT && CT.st ? CT.st.sel : null;
      if (items.length && !items.some(function (it) { return it.key === sel; })) { try { GifOS.meetContent.select(CT.st, items[0].key); } catch (e) {} sel = CT.st.sel; }
      var on = items.length > 0;
      document.body.classList.toggle('emb-has-share', on);
      var sig = items.map(function (it) { return it.key + '=' + shareLabel(it); }).join('|') + '#' + sel;
      if (sig !== shareSig) {
        shareSig = sig;
        var tabs = $('emb-tabs'), menu = $('emb-tabmenu');
        tabs.textContent = ''; menu.textContent = '';
        items.forEach(function (it) {
          var b = document.createElement('button'); b.type = 'button'; b.className = 'emb-tab'; b.setAttribute('role', 'tab');
          b.dataset.key = it.key; b.textContent = shareLabel(it); b.setAttribute('aria-selected', it.key === sel ? 'true' : 'false');
          b.onclick = function () { pick(it.key); };
          tabs.appendChild(b);
          var o = document.createElement('option'); o.value = it.key; o.textContent = shareLabel(it); o.selected = it.key === sel; menu.appendChild(o);
        });
      }
      $('emb-tabbar').hidden = !on || !controls.has('tabs');
      var cur = items.filter(function (it) { return it.key === sel; })[0] || null;
      paintPane(cur);
    }
    function pick(key) { try { C.ctSelect(key, 'embed'); } catch (e) {} shareSig = ''; paint(); }
    function paintPane(it) {
      var vid = $('emb-share-video'), box = $('emb-share-box');
      if (!it) { if (vid.srcObject) { try { vid.srcObject = null; } catch (e) {} } vid.hidden = true; box.hidden = true; return; }
      if (it.kind === 'screen') {
        var src = null; try { src = M.ctScreenTrack(it.sid); } catch (e) {}
        var track = src && src.track;
        var have = vid.srcObject && vid.srcObject.getVideoTracks()[0];
        if (track && have !== track) { vid.srcObject = new MediaStream([track]); try { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }
        vid.hidden = !track; box.hidden = !!track;
        // The share wears this viewer's blur for its sharer, as on /meet (ctPaintScreen): a sender that ships clear pixels
        // where the room blurs them stays blurred here.
        facePaint(vid, shareFace(it.sid));
        vid.dataset.sid = it.sid || '';
        if (!track) box.textContent = tr('pictureOnWay', '{label}: the picture is on its way.', { label: shareLabel(it) });
        return;
      }
      vid.hidden = true; box.hidden = false;
      if (it.kind === 'agenda') {
        var ag = C.CT && C.CT.ag, list = (ag && ag.items) || [];
        var html = '<h4>' + K.esc(tr('agenda', 'Agenda')) + '</h4><ol>' + list.map(function (x) {
          var t = K.esc(String((x && (x.title || x.text || x.t)) || ''));
          var m = x && (x.min || x.mins || x.m); return '<li>' + t + (m ? ' <span>' + K.esc(tr('minutes', '{n} min', { n: m | 0 })) + '</span>' : '') + '</li>';
        }).join('') + '</ol>';
        if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
        return;
      }
      var w = tr('appOpen', '{name} is open in this meeting. Watch on GifOS to see it.', { name: it.name || tr('anApp', 'An app') });
      if (box.textContent !== w) { box.textContent = w; box.dataset.sig = ''; }
    }
    // The Stage inset: one squarish floating box with every Stage face (the media part's one Stage picture). Drag it;
    // it settles in the nearest corner and remembers it (this browser only); the minimize button folds it to a chip.
    var INSET_KEY = 'gifos.embed.inset';
    var inset = { corner: 'br', min: false };
    try {
      var sv = JSON.parse(lsGet(INSET_KEY) || 'null');
      if (sv && /^(t|b)(l|r)$/.test(sv.corner)) {
        inset.corner = sv.corner;                 // saved corner, default br
        if (controls.has('inset')) inset.min = !!sv.min;   // without inset, a saved min=true is ignored
      }
    } catch (e) {}
    function saveInset() { lsSet(INSET_KEY, JSON.stringify(inset)); }
    function placeInset() {
      document.body.dataset.inset = inset.corner;
      document.body.classList.toggle('emb-stage-folded', controls.has('inset') && inset.min);
      var mb = $('emb-inset-min');
      if (mb) {
        mb.hidden = !controls.has('inset');
        mb.setAttribute('aria-pressed', inset.min ? 'true' : 'false');
        mb.textContent = inset.min ? tr('stage', 'Stage') : '–';
        mb.title = inset.min ? tr('showStage', 'Show the Stage') : tr('minStage', 'Minimize the Stage');
      }
      paintInsetRow();
    }
    placeInset();
    root.__gifosEmbedInset = names.embedInsetForTest = function () {   // test read (the page's own state only)
      return insetState();
    };
    function insetState() { return { corner: inset.corner, min: inset.min, share: document.body.classList.contains('emb-has-share') }; }
    function toggleInset() {
      if (!controls.has('inset')) return;
      if (!document.body.classList.contains('emb-has-share')) return;
      inset.min = !inset.min;
      saveInset();
      placeInset();
    }
    function setToggle(row, on, onWord, offWord) {
      row.setAttribute('aria-checked', on ? 'true' : 'false');
      var st = row.querySelector('.emb-mstate');
      var w = on ? (onWord || tr('on', 'On')) : (offWord || tr('off', 'Off'));
      if (st && st.textContent !== w) st.textContent = w;
    }
    function paintInsetRow() {
      var row = $('emb-m-inset');
      if (!row) return;
      var share = document.body.classList.contains('emb-has-share');
      row.disabled = !share;
      if (!share) { row.setAttribute('aria-checked', 'false'); var s0 = row.querySelector('.emb-mstate'); if (s0) s0.textContent = ''; return; }
      setToggle(row, !inset.min, tr('shown', 'Shown'), tr('hiddenWord', 'Hidden'));
    }
    function visibleVideo() {
      if (document.body.classList.contains('emb-has-share')) return $('emb-share-video');
      return stageVideo();
    }

    // ---- FLOAT (picture in picture) --------------------------------------------------------------------------------
    // An element float paints a <video>'s raw frames (no CSS). A picture this viewer sees blurred floats only through
    // the LENS: a canvas redrawn through the media plane's blurDraw at the same strength as the Stage's CSS blur,
    // captured into a hidden <video> (the meeting's PIPBLUR rule, view.js pipFloatEl). A clear picture floats itself.
    // While anything floats, the float follows the level: a raw float whose picture turns blurred moves to the lens.
    function levelOf(v) {
      if (!v) return 2;
      var probe = levelOf.el || (levelOf.el = document.createElement('i'));   // a detached element: the float draws on the lens
      if (v === $('emb-share-video')) return facePaint(probe, shareFace(v.dataset.sid), 'pic');   // a share wears its sharer's blur (paintPane)
      return facePaint(probe, { pic: 'strip' }, 'pic');
    }
    function floatEl() { try { return document.pictureInPictureElement || null; } catch (e) { return null; } }
    function wkFloating(v) { return !!(v && v.webkitPresentationMode === 'picture-in-picture'); }
    function floating() { return !!floatEl() || wkFloating(visibleVideo()) || !!(lens && wkFloating(lens.video)); }
    function floatSupported() { return !!K.pip.kind(visibleVideo() || document.createElement('video')) && !!(window.HTMLCanvasElement && HTMLCanvasElement.prototype.captureStream); }
    var lens = null;
    function lensMake() {
      if (lens) return lens;
      try {
        var canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
        var ctx = canvas.getContext('2d');
        var stream = canvas.captureStream(0), track = stream && stream.getVideoTracks()[0];
        if (!ctx || !track) return null;
        var video = document.createElement('video');
        video.id = 'emb-lens';
        video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
        video.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
        video.srcObject = stream;
        document.body.appendChild(video);
        var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
        lens = { canvas: canvas, ctx: ctx, stream: stream, track: track, video: video, src: null, timer: 0, rd: null, clone: null, frame: null, srcTrack: null };
        video.addEventListener('enterpictureinpicture', function () { lensRun(true); paintFloat(); });
        video.addEventListener('leavepictureinpicture', function () { lensRun(false); paintFloat(); });
        return lens;
      } catch (e) { return null; }
    }
    function lensFrac(level) {
      var rs = document.documentElement.style, T = GifOS.timings;
      return level >= 2 ? (parseFloat(rs.getPropertyValue('--blur-view-max')) || T.BLUR_VIEW_MAX_FRAC)
        : level >= 1 ? (parseFloat(rs.getPropertyValue('--blur-view-min')) || T.BLUR_VIEW_MIN_FRAC) : 0;
    }
    function lensPaint() {
      var Z = lens;
      if (!Z) return;
      var src = visibleVideo(), level = levelOf(src);
      var f = Z.frame, from = f || src;
      var sw = f ? f.displayWidth : (src && src.videoWidth), sh = f ? f.displayHeight : (src && src.videoHeight);
      if (!from || !(sw > 0 && sh > 0) || !roomHosted() || audioOnly) {
        Z.ctx.fillStyle = '#000'; Z.ctx.fillRect(0, 0, Z.canvas.width, Z.canvas.height);
      } else {
        var k = Math.min(1, 480 / Math.max(sw, sh));   // a float is small: 480 px on the long side is plenty
        var w = Math.max(2, Math.round(sw * k)), h = Math.max(2, Math.round(sh * k));
        if (Z.canvas.width !== w || Z.canvas.height !== h) { Z.canvas.width = w; Z.canvas.height = h; }
        var frac = lensFrac(level);
        try {
          if (frac > 0) {
            // Drawn 15% over size, as the Stage's CSS scales up its blur, so the blur's soft rim falls outside the float.
            var dw = w * 1.15, dh = h * 1.15;
            M.blurDraw(Z.ctx, from, (w - dw) / 2, (h - dh) / 2, dw, dh, frac);
          } else Z.ctx.drawImage(from, 0, 0, w, h);
        } catch (e) { Z.ctx.fillStyle = '#000'; Z.ctx.fillRect(0, 0, w, h); }   // a picture that cannot be blurred is never drawn clear
      }
      try { if (typeof Z.track.requestFrame === 'function') Z.track.requestFrame(); } catch (e) {}
    }
    // Frames come from the source track where the browser can read one (a hidden tab may stop painting the element),
    // else from the element itself.
    function lensPump() {
      var Z = lens;
      if (!Z) return;
      var src = visibleVideo(), tk = null;
      try { tk = src && src.srcObject && src.srcObject.getVideoTracks()[0]; } catch (e) { tk = null; }
      if (Z.srcTrack === tk && (Z.rd || typeof window.MediaStreamTrackProcessor !== 'function')) return;
      lensPumpStop();
      Z.srcTrack = tk;
      if (!tk || tk.readyState !== 'live' || typeof window.MediaStreamTrackProcessor !== 'function') return;
      var rd = null;
      try { Z.clone = tk.clone(); rd = new window.MediaStreamTrackProcessor({ track: Z.clone }).readable.getReader(); } catch (e) { if (Z.clone) { try { Z.clone.stop(); } catch (x) {} Z.clone = null; } return; }
      Z.rd = rd;
      (function next() {
        rd.read().then(function (r) {
          if (r.done || Z.rd !== rd) { if (r.value) { try { r.value.close(); } catch (e) {} } return; }
          if (Z.frame) { try { Z.frame.close(); } catch (e) {} }
          Z.frame = r.value;   // only the newest frame is kept: a held frame pins a decoder buffer
          next();
        }, function () {});
      })();
    }
    function lensPumpStop() {
      var Z = lens;
      if (!Z) return;
      if (Z.rd) { var r = Z.rd; Z.rd = null; try { r.cancel(); } catch (e) {} }
      if (Z.clone) { try { Z.clone.stop(); } catch (e) {} Z.clone = null; }
      if (Z.frame) { try { Z.frame.close(); } catch (e) {} Z.frame = null; }
      Z.srcTrack = null;
    }
    function lensRun(on) {
      var Z = lens;
      if (!Z) return;
      clearInterval(Z.timer); Z.timer = 0;
      if (!on) { lensPumpStop(); return; }
      lensPump();
      lensPaint();
      Z.timer = setInterval(function () { lensPump(); lensPaint(); }, lensMs());
    }
    function lensMs() { return Math.round(1e3 / GifOS.timings.PIP_LENS_FPS); }   // one paint per lens frame
    function lensUp() { return !!lens && (floatEl() === lens.video || wkFloating(lens.video)); }
    function request(el) {
      try {
        if (typeof el.requestPictureInPicture === 'function' && document.pictureInPictureEnabled) return Promise.resolve(el.requestPictureInPicture());
        if (typeof el.webkitSetPresentationMode === 'function') { el.webkitSetPresentationMode('picture-in-picture'); return Promise.resolve(); }
      } catch (e) { return Promise.reject(e); }
      return Promise.reject(new Error('no float'));
    }
    function exitFloat() {
      try { if (document.pictureInPictureElement) { var ex = document.exitPictureInPicture(); if (ex && ex.catch) ex.catch(function () {}); } } catch (e) {}
      [visibleVideo(), lens && lens.video].forEach(function (v) { if (wkFloating(v)) { try { v.webkitSetPresentationMode('inline'); } catch (e) {} } });
    }
    function lensReady() {
      var Z = lensMake();
      if (!Z) return Promise.resolve(null);
      lensPump(); lensPaint();
      if (Z.video.readyState >= 1) return Promise.resolve(Z.video);
      return new Promise(function (res) {
        var done = false, fin = function () { if (done) return; done = true; res(Z.video.readyState >= 1 ? Z.video : null); };
        Z.video.addEventListener('loadedmetadata', fin, { once: true });
        setTimeout(fin, GifOS.timings.PIP_CARD_READY_MS);
        var tick = setInterval(function () { if (done) { clearInterval(tick); return; } lensPaint(); }, lensMs());
      });
    }
    function toggleFloat() {
      if (floating()) { exitFloat(); return; }
      var v = visibleVideo();
      if (!v || audioOnly) return;
      if (levelOf(v) === 0) { request(v).then(paintFloat, function () {}); return; }
      lensReady().then(function (el) { if (el) request(el).then(paintFloat, function () {}); });
    }
    // While something floats: a raw float whose picture is now blurred moves to the lens (a float may change its
    // element with no tap while one is up), or closes when no lens can be made. Audio only closes the float.
    function aimFloat() {
      var up = floatEl();
      if (!up) { paintFloat(); return; }
      if (audioOnly) { exitFloat(); return; }
      if (lensUp()) { paintFloat(); return; }
      if (levelOf(up) > 0) {
        var Z = lensMake();
        if (!Z) { exitFloat(); return; }
        lensPaint();
        request(Z.video).then(paintFloat, function () { exitFloat(); });
      }
      paintFloat();
    }
    function paintFloat() {
      var b = $('emb-float');
      if (!b) return;
      b.hidden = !(controls.has('pip') && floatSupported() && !audioOnly && roomHosted());
      var on = floating();
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var w = on ? tr('floatStop', 'Stop floating') : tr('float', 'Float');
      if (b.getAttribute('aria-label') !== w) { b.setAttribute('aria-label', w); b.title = w; }
    }
    root.__gifosEmbedFloat = function () {   // test read (the page's own state only)
      var up = floatEl();
      return { supported: floatSupported(), floating: floating(), lens: lensUp(), el: up ? (up.id || up.tagName) : null, level: levelOf(visibleVideo()) };
    };

    // ---- FULL SCREEN: the whole player (the document) takes the screen; iPhone, which has no element full screen,
    // gives the visible video its own. The owner's snippet must allow it (allow="fullscreen", allowfullscreen).
    function fullSupported() {
      try { if (GifOS.fullscreen && GifOS.fullscreen.supported()) return true; } catch (e) {}
      var v = visibleVideo();
      return !!(v && typeof v.webkitEnterFullscreen === 'function' && document.fullscreenEnabled !== false && !document.documentElement.requestFullscreen);
    }
    function toggleFull() { K.fullscreen.toggle(visibleVideo); }
    function paintFull() {
      var b = $('emb-full');
      if (!b) return;
      b.hidden = !(controls.has('fullscreen') && fullSupported());
      var on = K.fullscreen.on();
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var w = on ? tr('fullExit', 'Exit full screen') : tr('full', 'Full screen');
      if (b.getAttribute('aria-label') !== w) { b.setAttribute('aria-label', w); b.title = w; }
    }

    // ---- captions, volume ------------------------------------------------------------------------------------------
    function capWho(byId, label) { return K.nameOf(C, byId, label); }
    function paintCapBar() {
      var bar = $('emb-cap');
      if (!bar) return;
      if (!controls.has('captions') || !ccOn || !ccText) { bar.hidden = true; return; }
      bar.textContent = ccText;
      bar.hidden = false;
    }
    function armCap() {
      clearTimeout(ccTimer);
      var left = ccUntil - Date.now();
      if (!(left > 0) || !ccText) { ccText = ''; paintCapBar(); return; }
      paintCapBar();
      ccTimer = setTimeout(function () { ccText = ''; paintCapBar(); }, left);
    }
    function paintCcRow() {
      var b = $('emb-m-captions');
      if (!b) return;
      b.hidden = !(controls.has('captions') && ccAvail);
      setToggle(b, ccOn);
    }
    function readVol() {
      var raw = lsGet('gifos.embed.vol');
      if (raw == null || raw === '') return null;
      var v = Number(raw);
      if (!isFinite(v)) return null;
      return Math.max(0, Math.min(1, v));
    }
    function applyVol(v, save) {   // the embed's own knob. Never write localStorage 'gifos_mix' (the meeting page's fader memory).
      v = Math.max(0, Math.min(1, Number(v)));
      if (!isFinite(v)) return;
      try { M.mix.stage = v; } catch (e) {}
      try { M.applyBuses(); } catch (e) {}
      if (save) lsSet('gifos.embed.vol', String(v));
    }
    function paintMuteRow() {
      var b = $('emb-m-mute');
      if (!b) return;
      b.hidden = !(controls.has('mute') && why === 'ok');
      var heard = !!M.serviceHeard;
      b.disabled = !heard && !roomHosted();
      setToggle(b, !heard);
    }
    // REPLAY (the media plane's replay ear plays the last 10 s this player heard, then back to live). The row shows while the
    // broadcast plays; a tap closes the menu. The captions of the replayed seconds come back at the replay's pace.
    var rpSt = null, rpCaps = [], rpTimers = [], rpHeld = null;
    function paintReplayRow() {
      var b = $('emb-m-replay');
      if (!b) return;
      b.hidden = !(controls.has('replay') && why === 'ok');
      var playing = !!(rpSt && rpSt.state === 'playing');
      var st = b.querySelector('.emb-mstate'), lab = b.querySelector('span');
      if (lab) lab.textContent = playing ? tr('replayLive', 'Back to live') : tr('replay', 'Replay 10 s');
      var w = playing ? tr('replayIn', 'Live in {n} s', { n: Math.max(0, Math.ceil((rpSt.endsAt - Date.now()) / 1000)) }) : '';
      if (st && st.textContent !== w) st.textContent = w;
      b.setAttribute('aria-pressed', playing ? 'true' : 'false');
    }
    function rpCapNote(byId, text, label) {
      var now = Date.now();
      rpCaps.push({ at: now, byId: byId, text: text, label: label });
      while (rpCaps.length && now - rpCaps[0].at > root.GifOS.timings.REPLAY10_RING_MS) rpCaps.shift();
      if (rpSt && rpSt.state === 'playing') { rpHeld = rpCaps[rpCaps.length - 1]; return true; }
      return false;
    }
    function rpCapShow(c) { embCaption(c.byId, c.text, c.label, true); }
    var rpTick = 0;
    function paintReplay(st) {   // each Replay state: from the tap's answer, then the Core's model.replay.state() on each count
      var was = rpSt && rpSt.state;
      rpSt = st || null;
      var playing = !!(st && st.state === 'playing');
      if (playing && was !== 'playing') {
        rpTimers.forEach(clearTimeout); rpTimers = []; rpHeld = null;
        var t1 = st.startedAt, t0 = t1 - st.windowMs, rate = st.windowMs / Math.max(1, st.endsAt - st.startedAt);
        rpCaps.forEach(function (c) { if (c.at >= t0 && c.at <= t1) rpTimers.push(setTimeout(function () { rpCapShow(c); }, Math.max(0, (c.at - t0) / rate))); });
        clearInterval(rpTick); rpTick = setInterval(function () {
          var now = C.model.replay.state();
          if (!(now && now.state === 'playing' && rpSt && now.startedAt === rpSt.startedAt)) paintReplay(now); else paintReplayRow();
        }, root.GifOS.timings.REPLAY10_PAINT_MS);
      } else if (!playing && was === 'playing') {
        clearInterval(rpTick); rpTick = 0;
        rpTimers.forEach(clearTimeout); rpTimers = [];
        ccText = ''; ccUntil = 0; armCap();
        var h = rpHeld; rpHeld = null;
        if (h) rpCapShow(h);
      }
      paintReplayRow();
    }
    function paintAudioRow() {
      var b = $('emb-m-audioonly');
      if (!b) return;
      b.hidden = !controls.has('audioonly');
      setToggle(b, audioOnly);
    }
    function setAudioOnly(on) {
      if (!controls.has('audioonly')) return;
      audioOnly = !!on;
      lsSet('gifos.embed.audioonly', audioOnly ? '1' : '0');
      if (audioOnly && floating()) exitFloat();
      paint();
    }
    root.__gifosEmbedAudioOnly = function () { return audioOnly; };   // test read

    // ---- CHAT: the room's chat, read and posted from this seat (a seat like any other). Shown while the host leaves
    // chat on (the core's signed chat switch); the core posts and checks every line (slow mode, the rate, chat off).
    function chatOff() { try { return !!C.model.chat.off() && !C.amAdmin; } catch (e) { return true; } }
    function chatShows() { return controls.has('chat') && why === 'ok' && roomHosted() && !chatOff(); }
    var chatSeen = 0, chatSig = '';
    function chatLines() {
      var out = [];
      try {
        var tombs = C.model.chat.tombs();
        C.model.chat.lines().forEach(function (m) { if (m && m.text && !(tombs && tombs.has && tombs.has(m.id))) out.push(m); });
      } catch (e) {}
      out.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
      return out;
    }
    function renderChatPanel() {
      var lines = chatLines();
      var open = panel === 'chat';
      if (open) chatSeen = lines.length;
      var dot = $('emb-chat-dot');
      if (dot) dot.hidden = open || lines.length <= chatSeen;
      if (!open) return;
      var me = '';
      try { me = C.model.me.myId(); } catch (e) {}
      var sig = lines.length + ':' + (lines.length ? lines[lines.length - 1].id : '') + ':' + me;
      if (sig === chatSig) return;
      chatSig = sig;
      var log = $('emb-chat-log');
      var near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.textContent = '';
      if (!lines.length) {
        var e0 = document.createElement('li'); e0.className = 'emb-chat-empty'; e0.textContent = tr('chatEmpty', 'No messages yet.'); log.appendChild(e0);
      }
      lines.slice(-200).forEach(function (m) {
        var li = document.createElement('li');
        if (m.byId && m.byId === me) li.className = 'mine';
        var who = document.createElement('b'); who.textContent = String(m.by || tr('someone', 'Someone')).slice(0, GifOS.link.NAME_MAX);
        var tx = document.createElement('span'); tx.textContent = String(m.text).slice(0, 2000);
        li.appendChild(who); li.appendChild(document.createTextNode(' ')); li.appendChild(tx);
        log.appendChild(li);
      });
      if (near || chatSeen === lines.length) log.scrollTop = log.scrollHeight;
    }
    fn('renderChat', function () { renderChatPanel(); });
    // A viewer arrives with a quiet guest name (the core's, "Guest 1234"). The first line they post asks once for the name
    // the room sees, the guest name filled in; after that (this browser) it posts straight away.
    var NAMED_KEY = 'gifos.embed.named';
    function myNameSet() { return lsGet(NAMED_KEY) === '1'; }
    function myName() { try { return String((GifOS.store.identity() || {}).name || '').trim(); } catch (e) { return ''; } }
    var chatNote = '';
    function sayChatNote(t) {
      chatNote = t || '';
      var n = $('emb-chat-note');
      n.textContent = chatNote; n.hidden = !chatNote;
    }
    function sendChat() {
      var inp = $('emb-chat-in');
      var text = inp.value.trim();
      if (!text) return;
      if (chatOff()) { sayChatNote(tr('chatOff', 'The host has turned chat off.')); return; }
      // The first line from this seat asks for the name it goes out under (the meeting's name, this browser only).
      if (!myNameSet()) { showNameCard(true); return; }
      var m = { id: C.uid('m'), by: C.myName(), byId: C.model.me.myId(), at: Date.now(), text: text.slice(0, 2000) };
      var r = false;
      try { r = C.act.postChat(m); } catch (e) { r = false; }
      if (!r) { sayChatNote(tr('chatWait', 'Slow mode: wait a few seconds before posting again.')); return; }
      sayChatNote(r === 'held' ? tr('chatHeld', 'Slow mode: your message goes out in a few seconds.') : '');
      inp.value = '';
      renderChatPanel();
    }
    function showNameCard(on) {
      var c = $('emb-name-card');
      c.hidden = !on;
      $('emb-chat-form').hidden = !!on;
      if (on) { var ni = $('emb-name-in'); ni.maxLength = GifOS.link.NAME_MAX; ni.value = myName(); try { ni.focus(); ni.select(); } catch (e) {} }
      else { try { $('emb-chat-in').focus(); } catch (e) {} }
    }
    function saveName() {
      var n = $('emb-name-in').value.replace(/\s+/g, ' ').trim().slice(0, GifOS.link.NAME_MAX);
      if (!n) return;
      try { GifOS.store.setName(n); } catch (e) {}
      lsSet(NAMED_KEY, '1');
      try { C.broadcastStatus(); } catch (e) {}   // the room learns the name with this seat's next status
      showNameCard(false);
      sendChat();
    }
    function paintChatBtn() {
      var b = $('emb-chat');
      var on = chatShows();
      b.hidden = !on;
      if (!on && panel === 'chat') setPanel(null);
      b.setAttribute('aria-expanded', panel === 'chat' ? 'true' : 'false');
    }

    // ---- TRANSCRIPT: the lines the room's speakers caption for themselves, read here. This page runs no speech engine
    // (EMBEDMIC): the core keeps the caption lines it is sent, like chat (trBlocks), and this panel draws them, with the same
    // Download the meeting has (viewKit.trDownload: the plain .txt, or the .zip when screenshots exist). Auto screenshots: this
    // device's own pictures of the screens it is shown (shareshots.js, the meeting's rules); UNTICKED until the person ticks
    // it (a page left open for hours must not fill the browser's memory unseen), remembered in this browser.
    var TR_SHOTS_KEY = 'gifos.embed.trshots';
    function trKept() { try { return !!C.trKeeps(); } catch (e) { return false; } }
    function trShows() { return controls.has('transcript') && why === 'ok' && roomHosted() && trKept(); }
    function shotsOn() { return lsGet(TR_SHOTS_KEY) === 'on'; }   // default off
    function shotWho(s) { return tr('trShotWho', '{name}\'s screen', { name: s.name || '?' }); }   // this page shows other people's screens only
    function shotWords(s) {
      var time = ''; try { time = C.model.chat.when(s.at); } catch (e) { time = new Date(s.at).toLocaleTimeString(); }
      return tr('trShotOf', '{name}\'s screen, {time}', { name: s.name || '?', time: time });
    }
    var shotsArmed = false;
    function armShots() {   // the library's sampler starts only once the box has been ticked (nothing runs for a page that never asks)
      if (shotsArmed || !shotsOn() || !GifOS.shareShots) return;
      shotsArmed = true;
      try {
        GifOS.shareShots.attach({
          keep: function () { return trKept(); },
          on: function () { return trKept() && shotsOn() && roomHosted(); },
          shares: function () {
            var out = [];
            (C.screenSharers() || []).forEach(function (sid) {
              if (facePaint(shotProbe, shareFace(sid), 'pic') > 0) return;   // a share seen blurred is never taken (the face rule's level)
              var src = M.ctScreenTrack(sid);
              if (!src || !src.track || src.from === 'strip') return;
              out.push({ sid: sid, mine: false, name: C.displayName(sid), track: src.track });
            });
            return out;
          },
          changed: function () { renderTrPanel(); },
          always: function () { return false; }
        });
      } catch (e) { shotsArmed = false; }
    }
    var trSig = '';
    function trItems() {
      var lines = [], shots = [];
      try { lines = C.trBlocks(); } catch (e) {}
      try { shots = GifOS.shareShots ? GifOS.shareShots.list() : []; } catch (e) {}
      if (!shots.length) return lines;
      return lines.concat(shots.map(function (s) { return { at: s.at, shot: s }; })).sort(function (a, b) { return a.at - b.at; });
    }
    function renderTrPanel() {
      if (panel !== 'tr') return;
      var items = trItems(), mine = '';
      try { mine = C.trLang(); } catch (e) {}
      var last = items[items.length - 1];
      var sig = items.length + ':' + (last ? (last.shot ? last.shot.id : last.end + ':' + last.text.length) : '') + ':' + lsGet(TR_SHOTS_KEY);
      if (sig === trSig) return;
      trSig = sig;
      var log = $('emb-tr-log');
      var near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.textContent = '';
      if (!items.length) {
        var e0 = document.createElement('li'); e0.className = 'emb-chat-empty'; e0.textContent = tr('trEmpty', 'Lines appear here as people speak.'); log.appendChild(e0);
      }
      items.slice(-300).forEach(function (l) {
        var li = document.createElement('li');
        if (l.shot) {
          var w = shotWords(l.shot);
          try { GifOS.shareShots.label(l.shot.id, w); } catch (e) {}
          li.className = 'emb-tr-shot';
          var cap = document.createElement('b'); cap.textContent = w;
          var img = document.createElement('img'); img.setAttribute('data-shot', l.shot.id); img.src = l.shot.url; img.width = l.shot.w; img.height = l.shot.h; img.alt = w; img.loading = 'lazy';
          li.appendChild(cap); li.appendChild(img);
        } else {
          var who = document.createElement('b'); who.textContent = String(l.by || tr('someone', 'Someone')).slice(0, GifOS.link.NAME_MAX);
          var tx = document.createElement('span'); tx.textContent = String(C.trNote(l) + l.text).slice(0, 4000);
          li.appendChild(who); li.appendChild(tx);
          if (l.lang && l.lang !== mine) { var lg = document.createElement('small'); lg.textContent = ' (' + l.lang + ')'; li.appendChild(lg); }
        }
        log.appendChild(li);
      });
      if (near || !log.scrollTop) log.scrollTop = log.scrollHeight;
    }
    fn('renderTranscript', function () { renderTrPanel(); });
    function paintTrBtn() {
      var b = $('emb-tr');
      var on = trShows();
      b.hidden = !on;
      if (!on && panel === 'tr') setPanel(null);
      b.setAttribute('aria-expanded', panel === 'tr' ? 'true' : 'false');
      var box = $('emb-tr-shots'); if (box && box.checked !== shotsOn()) box.checked = shotsOn();
    }

    // ---- REACTIONS: the meeting's audience reactions, sent the same way. Shown while the host lets guests react.
    function reactShows() { var ok = false; try { ok = !!C.viewerMayReact(); } catch (e) { ok = false; } return controls.has('reactions') && why === 'ok' && roomHosted() && ok; }
    var reactSig = '';
    function paintReactBtn() {
      var b = $('emb-react');
      var on = reactShows();
      b.hidden = !on;
      if (!on && panel === 'react') setPanel(null);
      b.setAttribute('aria-expanded', panel === 'react' ? 'true' : 'false');
      var list = []; try { list = C.model.consts.AUDIENCE_REACTS() || []; } catch (e) {}
      var sig = list.join('');
      if (sig === reactSig) return;
      reactSig = sig;
      var tray = $('emb-react-tray');
      tray.textContent = '';
      list.forEach(function (e) {
        var x = document.createElement('button'); x.type = 'button'; x.className = 'emb-react-b'; x.textContent = e;
        x.setAttribute('aria-label', e);
        x.onclick = function () { sendReact(e, x); };
        tray.appendChild(x);
      });
    }
    function sendReact(e, from) {
      if (!reactShows()) return;
      try { C.sendAudienceReact(e); } catch (x) { return; }
      var fly = document.createElement('span'); fly.className = 'emb-react-fly'; fly.textContent = e; fly.setAttribute('aria-hidden', 'true');
      var r = from.getBoundingClientRect();
      fly.style.left = Math.round(r.left + r.width / 2) + 'px'; fly.style.top = Math.round(r.top) + 'px';
      fly.addEventListener('animationend', function () { fly.remove(); });
      document.body.appendChild(fly);
    }

    // ---- the panels: the gear menu, the info panel, chat and the reaction tray. One is open at a time. Each closes on
    // Esc, on a tap outside it, or on its own button, and gives the focus back to that button.
    var PANELS = { menu: ['emb-menu', 'emb-gear'], info: ['emb-info-panel', 'emb-info'], chat: ['emb-chat-panel', 'emb-chat'], tr: ['emb-tr-panel', 'emb-tr'], react: ['emb-react-tray', 'emb-react'], people: ['emb-people-panel', 'emb-people'] };
    var panel = null;
    function setPanel(name, focusBack) {
      if (name && !PANELS[name]) name = null;
      if (name && $(PANELS[name][1]).hidden) name = null;
      var was = panel;
      panel = name;
      Object.keys(PANELS).forEach(function (k) {
        var on = k === name;
        $(PANELS[k][0]).hidden = !on;
        $(PANELS[k][1]).setAttribute('aria-expanded', on ? 'true' : 'false');
      });
      if (name === 'menu') { var items = menuItems(); if (items[0]) { try { items[0].focus(); } catch (e) {} } }
      if (name === 'info') { try { $('emb-info-close').focus(); } catch (e) {} }
      if (name === 'chat') { chatSig = ''; renderChatPanel(); showNameCard(false); sayChatNote(''); }
      if (name === 'tr') { trSig = ''; renderTrPanel(); try { $('emb-tr-close').focus(); } catch (e) {} }
      if (name === 'people') { pplSig = ''; renderPeople(); try { $('emb-people-close').focus(); } catch (e) {} }
      if (name === 'react') { var f = $('emb-react-tray').querySelector('button'); if (f) { try { f.focus(); } catch (e) {} } }
      if (!name && was && focusBack) { var b = $(PANELS[was][1]); if (b && !b.hidden) { try { b.focus(); } catch (e) {} } }
      wake();
    }
    root.__gifosEmbedPanel = function () { return panel; };   // test read
    function menuItems() {
      var menu = $('emb-menu'), out = [];
      if (!menu) return out;
      Array.prototype.forEach.call(menu.children, function (row) {
        if (row.hidden) return;
        var el = (row.matches && row.matches('button, a, input')) ? row : row.querySelector('button, a, input');
        if (!el || el.hidden || el.disabled) return;
        out.push(el);
      });
      return out;
    }
    function syncRows() {
      var vol = $('emb-m-volume'); if (vol) vol.hidden = !controls.has('volume');
      var ins = $('emb-m-inset'); if (ins) ins.hidden = !controls.has('inset');
      var nm = $('emb-m-names'); if (nm) { nm.hidden = !controls.has('names'); setToggle(nm, showNames); }
      paintMuteRow();
      paintCcRow();
      paintAudioRow();
      paintReplayRow();
      paintFloat();
      paintFull();
      paintChatBtn();
      paintTrBtn();
      paintReactBtn();
      // The gear shows only when its menu has a row to show (captions not yet arrived is no row).
      var on = false, menu = $('emb-menu');
      if (menu) Array.prototype.forEach.call(menu.children, function (row) { if (!row.hidden) on = true; });
      if (controls.has('watch') && why === 'ok') on = true;
      var gear = $('emb-gear'); if (gear) { gear.hidden = !on; if (!on && panel === 'menu') setPanel(null); }
    }
    // (No paint at this first step: the core's own names are not set yet. The first paint runs once the linker's run returns.)

    // The bar can wrap to two rows on a narrow player; the picture (its burned-in name too) stops above it, never under it.
    var barH = -1;
    function measureBar() {
      var bar = document.querySelector('#embedui .emb-bar'); if (!bar) return;
      var cs = getComputedStyle(bar), h = Math.max(0, Math.round(bar.offsetHeight - (parseFloat(cs.paddingTop) || 0)));
      if (h === barH) return;
      barH = h; document.documentElement.style.setProperty('--emb-bar-h', h + 'px');
    }
    try { if (root.ResizeObserver) new root.ResizeObserver(measureBar).observe(document.querySelector('#embedui .emb-bar')); } catch (e) {}
    root.addEventListener('resize', measureBar);

    // ---- CALM: the bar fades after CHROME_IDLE_MS (the meeting's own chrome clock) with no pointer, touch or key, and
    // comes back on any of them. Never while a panel or the password card is open,
    // the password button shows, or a key-driven focus is in it. The unmute and unblur prompts are not in the bar: they never fade.
    var calmT = 0, calm = false;
    function mayCalm() {
      // A pointer that merely rests on the bar does not hold it up (every move wakes it): after a click on the full-screen button the pointer rests there.
      if (panel || !$('emb-card').hidden || !$('emb-lock').hidden) return false;
      if (joined() || !$('emb-join-card').hidden) return false;   // in the meeting the bar holds the microphone's state: it never fades
      var ae = document.activeElement, bar = document.querySelector('#embedui .emb-bar');
      // Only a KEY-driven focus holds the bar up. A button the viewer clicked or tapped (full screen, info, mute) keeps focus
      // without being used from the keyboard; counting that held the bar up for good after a tap (worst in full screen, where
      // the full-screen button is the last thing touched).
      var kb = false; try { kb = !!(ae && ae.matches && ae.matches(':focus-visible')); } catch (e) { kb = true; }
      if (ae && bar && bar.contains(ae) && ae !== document.body && kb) return false;
      return true;
    }
    function setCalm(on) {
      calm = !!on;
      document.body.classList.toggle('emb-calm', calm);
      K.calm(calm);   // the watching surfaces' one idle fade: the top line and the Stage names go with the bar
    }
    function calmSoon() {
      if (!mayCalm()) { if (calm) setCalm(false); clearTimeout(calmT); calmT = 0; return; }
      if (calm || calmT) return;
      calmT = setTimeout(function () { calmT = 0; if (mayCalm()) setCalm(true); }, GifOS.timings.CHROME_IDLE_MS);
    }
    function wake() {
      clearTimeout(calmT); calmT = 0;
      if (calm) setCalm(false);
      calmSoon();
    }
    root.__gifosEmbedCalm = function () { return { calm: calm, ms: GifOS.timings.CHROME_IDLE_MS }; };   // test read

    // ---- words in the markup: set once the catalog is in (English is already there) ---------------------------------
    function applyWords() {
      try { document.documentElement.lang = I18 ? I18.ui() : 'en'; } catch (e) {}
      var set = function (id, key, en, attr) {
        var el = $(id); if (!el) return;
        var w = tr(key, en);
        if (attr) el.setAttribute(attr, w); else el.textContent = w;
      };
      var row = function (id, key, en) { var el = $(id); var s = el && el.querySelector('span'); if (s) s.textContent = tr(key, en); };
      set('emb-play', 'unmute', 'Unmute', 'aria-label');
      var ps = $('emb-play').querySelector('span'); if (ps) ps.textContent = clearOffered() ? tr('tapUnmuteUnblur', 'Tap to unmute and unblur') : tr('tapUnmute', 'Tap to unmute');
      set('emb-unblur', 'unblur', 'Unblur', 'aria-label');
      var us = $('emb-unblur').querySelector('span'); if (us) us.textContent = tr('tapUnblur', 'Tap to unblur');
      set('emb-lock', 'enterPw', 'Enter password');
      ['emb-gear', 'emb-menu'].forEach(function (id) { set(id, 'settings', 'Settings', 'aria-label'); });
      set('emb-info', 'info', 'About this broadcast', 'aria-label'); set('emb-info', 'info', 'About this broadcast', 'title');
      set('emb-info-h', 'info', 'About this broadcast');
      set('emb-info-close', 'close', 'Close');
      set('emb-info-blurb', 'blurb', 'GifOS — low-cost, AI-friendly live streaming.');
      set('emb-chat', 'chat', 'Chat', 'aria-label'); set('emb-chat', 'chat', 'Chat', 'title');
      set('emb-chat-h', 'chat', 'Chat');
      set('emb-chat-close', 'close', 'Close');
      set('emb-chat-in', 'chatPh', 'Say something', 'placeholder'); set('emb-chat-in', 'chatPh', 'Say something', 'aria-label');
      set('emb-chat-send', 'send', 'Send');
      set('emb-name-lbl', 'nameAsk', 'Your name in the chat');
      set('emb-name-in', 'namePh', 'Name', 'placeholder');
      set('emb-name-go', 'nameGo', 'Post');
      set('emb-name-x', 'notNow', 'Not now');
      set('emb-tr', 'transcript', 'Transcript', 'aria-label'); set('emb-tr', 'transcript', 'Transcript', 'title');
      set('emb-tr-h', 'transcript', 'Transcript');
      set('emb-tr-close', 'close', 'Close');
      set('emb-tr-dl', 'trDownload', 'Download');
      set('emb-tr-shots-txt', 'trShots', 'Auto screenshots');
      set('emb-tr-shots-row', 'trShotsTip', 'When a shared screen changes and holds still, like a new slide, the transcript keeps one screenshot of it. Taken on this device from what you see: nothing is sent, and a screen you see blurred is never taken.', 'title');
      trSig = ''; renderTrPanel();
      set('emb-react', 'react', 'React', 'aria-label'); set('emb-react', 'react', 'React', 'title');
      set('emb-react-tray', 'react', 'React', 'aria-label');
      var vl = $('emb-m-volume'); if (vl) { vl.querySelector('span').textContent = tr('volume', 'Volume'); vl.querySelector('input').setAttribute('aria-label', tr('volume', 'Volume')); }
      row('emb-m-mute', 'mute', 'Mute');
      row('emb-m-captions', 'captions', 'Captions');
      row('emb-m-audioonly', 'audioOnly', 'Audio only');
      row('emb-m-inset', 'stagePic', 'Stage picture');
      row('emb-m-names', 'showNames', 'Show names');
      paintReplayRow();
      set('emb-watch', 'viewOn', 'View on ' + root.GifOS.env.host);
      set('emb-audionote-txt', 'audioOnly', 'Audio only');
      set('emb-card-title', 'cardTitle', 'Watch clearly');
      set('emb-pw', 'pwPh', 'Password', 'placeholder'); set('emb-pw', 'pwAria', 'Room password', 'aria-label');
      set('emb-pw-go', 'watch', 'Watch');
      set('emb-pw-later', 'notNow', 'Not now');
      ['emb-tabs', 'emb-tabmenu'].forEach(function (id) { set(id, 'sharedNow', 'Shared now', 'aria-label'); });
      if ($('emb-card').hidden) $('emb-card-hint').textContent = tr('cardHint', 'Enter the password to watch clearly.');
      paintTitle(); placeInset(); paint();
    }

    fn('showCaption', function (byId, text, label) { embCaption(byId, text, label, false); });   // the core and the media plane call this. The embed keeps its own on/off.
    function embCaption(byId, text, label, replayed) {
      ccAvail = true;
      syncRows();
      if (!replayed && rpCapNote(byId, text, label)) return;   // a replay plays: this live line waits for its end
      var who = capWho(byId, label);
      ccText = (who ? who + '. ' : '') + String(text == null ? '' : text);
      ccUntil = Date.now() + 6000;
      armCap();
    }
    fn('hideCaptions', function () {
      clearTimeout(ccTimer);
      ccText = '';
      ccUntil = 0;
      var bar = $('emb-cap');
      if (bar) { bar.textContent = ''; bar.hidden = true; }
    });
    fn('paintBcQuiet', function (bq) { quiet = bq || { text: '' }; paint(); });
    fn('showPwModal', function () {   // the door wants the room password: the card, inside this frame only
      $('emb-card-hint').textContent = tried ? tr('cardRetry', 'That password did not work. Try again.') : tr('cardHint', 'Enter the password to watch clearly.');
      $('emb-pw').value = '';
      $('emb-card').hidden = false;
      paint();
    });
    fn('hideJoinPwModal', function () { $('emb-card').hidden = true; paint(); });
    fn('replaceAddress', function () {});     // an embed keeps its address (a framed /cast is refused)
    H.paintsAll(['paintLiveBadge', 'paintRoomTrust', 'paintControls', 'paintStagePlate', 'paintStatusLine', 'paintBroadcastRole', 'capPaint', 'applyAdminUi', 'layout', 'paintChatGate', 'paintChatBtn'], paint);
    H.finish();

    // The player paints once the linker's run returns, even when the meeting's start stops early (an embed that names
    // no hosted broadcast joins nothing, and says why).
    queueMicrotask(function () { try { paint(); } catch (e) {} });
    return { names: names, setup: setup };
    // Input: unmute, mute, the password, the bar and its panels. Runs after the core's top level.
    function setup() {
    $('emb-play').onclick = oneTap;
    // UPDATE: a player never stays on an old release (an old page is refused by the room's relay and would sit on
    // CONNECTING). A framed page has no update bar, so the player reads version.json itself, now, then every
    // UPDATE_CHECK_MS and when it is shown again; a newer release reloads this frame onto it, the room link kept.
    (function watchRelease() {
      // The document base names the build (archive-version.sh stamps it): the address rests at the clean /embed.
      var m = /\/versions\/(\d+(?:\.\d+){2,3})\//.exec((function () { try { return document.baseURI || ''; } catch (e) { return ''; } })()) || /^\/versions\/(\d+(?:\.\d+){2,3})\//.exec(location.pathname);
      if (!m) return;   // the edge build follows its own deploys
      var mine = m[1], moving = false;
      var newer = function (a, b) {
        var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
        for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
        return false;
      };
      var tick = function () {
        if (moving || document.hidden) return;
        fetch('/version.json', { cache: 'no-cache', credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
          var latest = v && typeof v.latest === 'string' && /^\d+(\.\d+){2,3}$/.test(v.latest) ? v.latest : '';
          if (!latest || !newer(latest, mine) || moving) return;
          moving = true;
          location.replace('/versions/' + latest + '/embed' + location.hash);
        }).catch(function () {});
      };
      setTimeout(tick, GifOS.timings.EMBED_HOSTED_MS);
      setInterval(tick, GifOS.timings.UPDATE_CHECK_MS);
      document.addEventListener('visibilitychange', tick);
    })();
    $('emb-unblur').onclick = oneTap;   // sound already on: the same handler only records the clear choice
    setInterval(function () { try { paint(); } catch (e) {} }, GifOS.timings.EMBED_HOSTED_MS);   // re-read the live host state
    $('emb-mute').onclick = function () { if (roomHosted() || M.serviceHeard) hear(!M.serviceHeard); };
    $('emb-lock').onclick = function () { names.showPwModal(true); };
    if ($('emb-fd-pass')) $('emb-fd-pass').onclick = openPass;
    if ($('emb-m-pass')) $('emb-m-pass').onclick = function () { setPanel(null); openPass(); };
    try { if (GifOS.rights.start) GifOS.rights.start(); } catch (e) {}   // the pass wallet's own watch (a pass held here re-presents the room's plan)
    $('emb-tabmenu').onchange = function () { pick(this.value); };
    $('emb-inset-min').onclick = function (e) { e.stopPropagation(); toggleInset(); };
    $('emb-m-inset').onclick = function () { toggleInset(); };
    $('emb-m-names').onclick = function () { showNames = !showNames; document.body.classList.toggle('names-off', !showNames); lsSet('gifos.embed.names', showNames ? '1' : '0'); syncRows(); };
    (function drag() {   // pointer drag of the inset; on release it snaps to the nearest corner
      var sf = stagefeedEl, start = null;
      sf.addEventListener('pointerdown', function (e) {
        if (!controls.has('inset')) return;   // without inset the picture stays put
        if (e.target && e.target.closest && e.target.closest('#emb-inset-min')) return;   // the minimize button is a tap, not a drag
        if (!document.body.classList.contains('emb-has-share') || inset.min) return;
        var r = sf.getBoundingClientRect(); start = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, moved: false };
        try { sf.setPointerCapture(e.pointerId); } catch (x) {}
      });
      sf.addEventListener('pointermove', function (e) {
        if (!start) return;
        var dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!start.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
        start.moved = true; document.body.classList.add('emb-dragging');
        sf.style.left = (start.l + dx) + 'px'; sf.style.top = (start.t + dy) + 'px'; sf.style.right = 'auto'; sf.style.bottom = 'auto';
      });
      var end = function () {
        if (!start) return;
        if (start.moved) {
          var r = sf.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          inset.corner = (cy < innerHeight / 2 ? 't' : 'b') + (cx < innerWidth / 2 ? 'l' : 'r');
          saveInset();
        }
        start = null; sf.style.left = sf.style.top = sf.style.right = sf.style.bottom = '';
        document.body.classList.remove('emb-dragging'); placeInset();
      };
      sf.addEventListener('pointerup', end); sf.addEventListener('pointercancel', end);
    })();
    $('emb-pw-later').onclick = function () { $('emb-card').hidden = true; paint(); };
    $('emb-card').onsubmit = function (e) {
      e.preventDefault();
      var pw = $('emb-pw').value.trim();
      if (!pw) return;
      tried = true;
      $('emb-pw').value = '';
      $('emb-card').hidden = true;
      C.joinWithPw(pw);
      paint();
    };
    if (controls.has('volume')) {
      var slider = $('emb-m-volume').querySelector('input');
      var saved = readVol();
      var start = saved;
      if (start == null) { try { start = Number(M.mix.stage); } catch (e) { start = 1; } }
      if (!isFinite(start)) start = 1;
      slider.value = String(Math.max(0, Math.min(1, start)));
      if (saved != null) applyVol(saved, false);
      slider.oninput = function () { applyVol(this.value, true); };
    }
    $('emb-m-mute').onclick = function () { if (roomHosted() || M.serviceHeard) hear(!M.serviceHeard); };
    $('emb-m-captions').onclick = function () {
      if (!controls.has('captions')) return;
      ccOn = !ccOn;
      lsSet('gifos.embed.cc', ccOn ? '1' : '0');
      paintCcRow();
      if (ccOn) armCap(); else paintCapBar();
    };
    $('emb-m-audioonly').onclick = function () { setAudioOnly(!audioOnly); };
    $('emb-m-replay').onclick = function () { paintReplay(C.act.replay()); setPanel(null); };   // inside the tap: the Core asks the media plane to play
    $('emb-full').onclick = function () { toggleFull(); };
    $('emb-float').onclick = function () { toggleFloat(); };
    $('emb-gear').onclick = function () { setPanel(panel === 'menu' ? null : 'menu'); };
    $('emb-info').onclick = function () { setPanel(panel === 'info' ? null : 'info'); };
    $('emb-info-close').onclick = function () { setPanel(null, true); };
    // DEBUG LOG DOWNLOAD (only when the embedder asked: data-debug="1" -> &debug=1 in the hash). The page's own debug trace
    // (the meeting's recorder: connection states, TURN and ICE events, door, liveness) is kept on this device and leaves only
    // when the viewer presses this. Room passwords and keys never reach the file: values under secret-looking keys are dropped.
    (function () {
      var asks = false; try { asks = /(?:^|[#&?])debug=(?:on|1|true)(?:&|$)/i.test(location.hash); } catch (e) {}
      var row = $('emb-m-debug'), btn = $('emb-debug-dl'), note = $('emb-debug-note');
      if (!row || !btn || !asks) return;
      row.hidden = false;
      var dbgUrl = '';
      // The embed's record is a small ring: the newest few sessions, a few MB. Set before the recorder's first batch.
      try { var D0 = C.model.net.DLOG(), s0 = C.dlogStoreGet(); if (D0 && s0 && s0.limit) s0.limit({ cap: D0.EMBED_CAP, keepSessions: D0.EMBED_SESSIONS, surface: 'embed' }); } catch (e) {}
      var clr = $('emb-debug-clear'), cfm = $('emb-debug-confirm');
      var askClear = function (on) { if (cfm) cfm.hidden = !on; if (clr) clr.hidden = !!on; };
      if (clr) clr.onclick = function () { askClear(true); };
      if ($('emb-debug-no')) $('emb-debug-no').onclick = function () { askClear(false); };
      if ($('emb-debug-yes')) $('emb-debug-yes').onclick = function () {
        askClear(false);
        var st = null; try { st = C.dlogStoreGet(); } catch (e) {}
        Promise.resolve(st && st.clear()).then(function () { note.textContent = ' ' + tr('dbgCleared', 'Cleared.'); }, function () { note.textContent = ' ' + tr('dbgFail', 'Could not export the debug log.'); });
      };
      var SECRET = /"([A-Za-z0-9_.-]*(?:pass|pw|secret|cred|token|auth|private|seed|apikey|roomkey|hostkey)[A-Za-z0-9_.-]*)"\s*:\s*"(?:[^"\\]|\\.)*"/gi;
      btn.onclick = function () {
        var D = null, store = null;
        try { D = C.model.net.DLOG(); store = C.dlogStoreGet(); } catch (e) {}
        if (!D || !store) { note.textContent = ' ' + tr('dbgNone', 'No debug log on this device.'); return; }
        btn.disabled = true; note.textContent = '';
        Promise.resolve().then(function () { try { if (C.model.net.dlogRec() && C.model.net.dlogRec().live()) return C.model.net.dlogRec().flush(true); } catch (e) {} })
          .then(function () { var ver = ''; try { ver = String(window.GIFOS_VERSION || 'edge') + ' build ' + String(window.GIFOS_BUILD || 0) + ' (embed)'; } catch (e) {} return store.exportParts({ ver: ver, ua: navigator.userAgent }, { last: D.EMBED_EXPORT_SESSIONS || 2, surface: 'embed' }); })
          .then(function (parts) { return new Blob(parts).text(); })
          .then(function (text) {
            text = text.replace(SECRET, '"$1":"-"');
            var plain = new Blob([text], { type: 'application/x-ndjson' });
            if (typeof CompressionStream === 'function' && plain.stream) {
              return new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob().then(function (gz) { return { blob: new Blob([gz], { type: 'application/gzip' }), gz: true }; }, function () { return { blob: plain, gz: false }; });
            }
            return { blob: plain, gz: false };
          })
          .then(function (out) {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(out.blob); a.download = D.fileName(Date.now()).replace(/^gifos-debug/, 'gifos-embed-debug') + (out.gz ? '.gz' : ''); a.style.display = 'none';
            document.body.appendChild(a); a.click();
            try { if (dbgUrl) URL.revokeObjectURL(dbgUrl); } catch (e) {}   // the last file's memory goes at the next press (no timer)
            dbgUrl = a.href; a.remove();
            note.textContent = ' ' + tr('dbgDone', 'Saved.');
          })
          .catch(function () { note.textContent = ' ' + tr('dbgFail', 'Could not export the debug log.'); })
          .then(function () { btn.disabled = false; });
      };
    })();
    $('emb-chat').onclick = function () { setPanel(panel === 'chat' ? null : 'chat'); if (panel === 'chat') { try { $('emb-chat-in').focus(); } catch (e) {} } };
    $('emb-chat-close').onclick = function () { setPanel(null, true); };
    $('emb-chat-form').onsubmit = function (e) { e.preventDefault(); sendChat(); };
    $('emb-name-card').onsubmit = function (e) { e.preventDefault(); saveName(); };
    $('emb-name-x').onclick = function () { showNameCard(false); };
    $('emb-tr').onclick = function () { setPanel(panel === 'tr' ? null : 'tr'); };
    $('emb-tr-close').onclick = function () { setPanel(null, true); };
    $('emb-tr-dl').onclick = function () { try { K.trDownload(C, M.transcriptFile(), shotWho); } catch (e) {} };
    $('emb-tr-shots').checked = shotsOn();
    $('emb-tr-shots').onchange = function () { lsSet(TR_SHOTS_KEY, this.checked ? 'on' : 'off'); armShots(); trSig = ''; renderTrPanel(); };
    armShots();
    $('emb-react').onclick = function () { setPanel(panel === 'react' ? null : 'react'); };
    $('emb-join').onclick = function () { if (expandOffered() && roomHosted()) showJoinCard(true); };
    $('emb-join-later').onclick = function () { showJoinCard(false); };
    $('emb-join-card').onsubmit = function (e) { e.preventDefault(); joinNow(); };
    $('emb-leave').onclick = leaveNow;
    $('emb-mic').onclick = micTap;
    $('emb-cam').onclick = camTap;
    $('emb-hand').onclick = handTap;
    $('emb-people').onclick = function () { setPanel(panel === 'people' ? null : 'people'); };
    $('emb-people-close').onclick = function () { setPanel(null, true); };
    $('emb-dev-later').onclick = function () { $('emb-dev-card').hidden = true; paint(); };
    $('emb-dev-card').onsubmit = function (e) { e.preventDefault(); devConfirmed(); };
    Array.prototype.forEach.call($('camchooser').querySelectorAll('button[data-cam-blur]'), function (b) {
      b.onclick = function () {
        var lvl = +b.dataset.camBlur, then = M.camPickThen;
        M.closeCamChooser();
        if (typeof then === 'function') then(lvl); else M.pickCamera(lvl);
        paint();
      };
    });
    document.addEventListener('pointerdown', function (e) {   // a tap anywhere else closes the camera choice, as on /meet
      var t = e.target;
      if (!M.camChooserOpen() || (t && t.closest && t.closest('#camchooser, #emb-cam'))) return;
      M.dismissCamChooser();
    }, true);
    document.addEventListener('pointerdown', function (e) {
      if (!panel) return;
      var t = e.target, p = PANELS[panel];
      if (t && t.closest && (t.closest('#' + p[0]) || t.closest('#' + p[1]))) return;
      setPanel(null);
    });
    document.addEventListener('keydown', function (e) {
      if (!panel) return;
      if (e.key === 'Escape') { e.preventDefault(); setPanel(null, true); return; }
      if (panel === 'info' && e.key === 'Tab') {   // the info panel is a dialog: Tab stays inside it
        var f = Array.prototype.filter.call($('emb-info-panel').querySelectorAll('button, a[href]'), function (x) { return !x.hidden; });
        if (!f.length) return;
        var i = f.indexOf(document.activeElement);
        var n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
        f[n].focus(); e.preventDefault();
        return;
      }
      if (panel !== 'menu' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      var menu = $('emb-menu'), ae = document.activeElement;
      if (!menu || (ae !== $('emb-gear') && !menu.contains(ae))) return;
      var items = menuItems();
      if (!items.length) return;
      var k = items.indexOf(ae);
      var nx = e.key === 'ArrowDown' ? (k + 1) % items.length : (k <= 0 ? items.length - 1 : k - 1);
      items[nx].focus();
      e.preventDefault();
    });
    ['pointermove', 'pointerdown', 'keydown', 'focusin', 'touchstart', 'wheel'].forEach(function (ev) {
      document.addEventListener(ev, wake, { capture: true, passive: true });
    });
    var bar = document.querySelector('#embedui .emb-bar');
    // Entering or leaving full screen re-lays the page out and the page's idle clock starts again here, so the same fade runs in full screen as out of it.
    function fsChanged() { paintFull(); wake(); }
    document.addEventListener('fullscreenchange', fsChanged);
    document.addEventListener('webkitfullscreenchange', fsChanged);
    document.addEventListener('enterpictureinpicture', paintFloat, true);
    document.addEventListener('leavepictureinpicture', paintFloat, true);
    // The words: the system's i18n library and this page's catalog, loaded after the core started (English first).
    (function words() {
      var go = function () {
        if (!GifOS.i18n) return;
        GifOS.i18n.load('embed').then(function () { I18 = GifOS.i18n; applyWords(); }, function () {});
      };
      if (GifOS.i18n) go(); else if (GifOS.host && GifOS.host.loadScript) GifOS.host.loadScript('js/gifos-i18n.js').then(go, function () {});
    })();
    paint();
    wake();
    }
  }

  K.part(part);   // names at the first step; setup after the core's whole top level
})(typeof window !== 'undefined' ? window : globalThis);
