/*
 * GifOS Core: the meeting, part "view". Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Lifted from the meeting page by the core lift (stamp d49d42da).
 * The statements below are the meeting page's own, in the page's order. A name another part owns is read
 * through that part (__C the core, __M the media plane, __V the view). The linker is host.js.
 * Layer: Views.
 */
(function (root) {
  var GifOS = root.GifOS = root.GifOS || {};
  function* part(__L) {
    var __C = __L.core, __M = __L.media, __V = __L.view, __G = __L.lib;
    Object.defineProperties(__L.view, {
    });
    yield 13;

    // Catalog text with a little markup (<b>, <i>, <kbd>, <p>, <h4>, <ul>, <li>,
    // <br>, a class) is allowed back in; everything else becomes plain text.
    function richHtml(str) {
      const tpl = document.createElement('template');
      tpl.innerHTML = String(str);
      const ok = { P: 1, H4: 1, UL: 1, LI: 1, B: 1, I: 1, KBD: 1, BR: 1, SMALL: 1 };
      (function walk(n) {
        Array.from(n.childNodes).forEach((c) => {
          if (c.nodeType === 1) {
            if (!ok[c.tagName]) { c.replaceWith(document.createTextNode(c.textContent)); return; }
            Array.from(c.attributes).forEach((a) => { if (!(a.name === 'class' && /^[\w -]+$/.test(a.value))) c.removeAttribute(a.name); });
            walk(c);
          } else if (c.nodeType !== 3) c.remove();
        });
      })(tpl.content);
      return tpl.innerHTML;
    }
    yield 26;
    function paintVq() {
      for (const b of document.querySelectorAll('#vqrow button')) b.classList.toggle('sel', (b.dataset.vq || '') === __C.model.me.vqManual());
    }
    yield 38;
    const BC_WATCH_COPY = 'Watching the broadcast. You stay off camera. Your name and picture are only seen if you raise a hand and the host promotes you to the stage.',
      // One line that stays until it is read: this page has come from a room with a password into the open one (pwLeaveForDoor).
      // It stands on the bar's own measured place (--dockrest), also while the bar is away: a line that dropped there would have its OK
      // where Leave comes back under the finger. OK is beside the words, so it stays low. 480px: the longest wording takes four
      // lines, so a window 360 high keeps a part of the Open under it, and the next Open is not touched.
      pwGoneNote = (words) => {
        const had = document.getElementById('pwgone-note'); if (had) had.remove();
        const el = document.createElement('div'), t = document.createElement('p'), row = document.createElement('div'), ok = document.createElement('button');
        el.id = 'pwgone-note'; el.className = 'dlg-box'; el.setAttribute('role', 'alertdialog');
        el.style.cssText = 'position:fixed;left:50%;bottom:calc(var(--dockrest,76px) + 14px);transform:translateX(-50%);z-index:40;width:max-content;max-width:min(calc(100vw - 16px),480px);background:var(--c-scrim);color:var(--c-paper);border:1px solid var(--c-gray);border-radius:var(--r-lg);padding:8px 12px;font:14px/1.35 system-ui,sans-serif';
        t.textContent = words; t.style.cssText = 'flex:1;margin:0'; row.className = 'dlg-actions'; row.style.cssText = 'display:flex;align-items:center;gap:12px'; ok.type = 'button'; ok.id = 'pwgone-ok'; ok.style.cssText = 'min-height:44px;padding:8px 18px;border-radius:var(--r-pill);border:1px solid var(--c-gray);font:inherit;font-weight:700;cursor:pointer;background:var(--c-white);color:var(--c-ink)'; ok.textContent = __G.pure.uiText('appStageOk', 'OK'); ok.onclick = () => el.remove();
        row.append(t, ok); el.append(row); document.body.appendChild(el);
      },
      // THE VIEW'S PAINTS (THINZERO): every repaint the core asks of this view is a topic on the link's paint bus, named
      // after its painter (thin-page.json routes.paints); subscribed here, at the view's first value, before any paint.
      viewPaints = __L.bus.on(Object.freeze({
        appCopyPaint,
        appStageAsk,
        appStageAskClose,
        applyAdminUi,
        applyChrome,
        applyHeaderChoice,
        applyRoomAudio,
        applyRoomHelp,
        armMeetDialogs,
        awayFull,
        backGuardDrop,
        blurNote,
        bootMeetSession,
        capLangAsk,
        capPaint,
        capSourceOpen,
        chatTrace,
        clearAdminClose,
        clearAppView,
        closeFsView,
        closeMoreForWait,
        closeTileWin,
        countClosedChat,
        ctAgendaTickPaint,
        ctInit,
        ctPaintAgendaBtn,
        dbgMeterShow,
        emitLiveTranscript,
        enterPip,
        explainHeldVideo,
        foldBarForApp,
        fsFitPaint,
        fsFollowTalk,
        fsRefreshIfOpen,
        hideAppMissing,
        hideDialogs,
        hideJoinPwModal,
        hostBotCard,
        islandNoteTick,
        layout,
        lgNote,
        makeTile,
        massBannerTick,
        openBlurWhy,
        openFsView,
        openShareLiveModal,
        paintAirKind,
        paintAloneCard,
        paintAppGifFromLane,
        paintAppRoomBody,
        paintAppWho,
        paintAssistant,
        paintAudienceReacts,
        paintAvatarImg,
        paintAwayMark,
        paintBcQuiet,
        paintBlurWhy,
        paintBotEyes,
        paintBotView,
        paintBroadcastChrome,
        paintBroadcastIdent,
        paintBroadcastJoinNote,
        paintBroadcastRole,
        paintBroadcastSeats,
        paintCallBanner,
        paintCallOn,
        paintCallState,
        paintCcLocal,
        paintChatBadge,
        paintChatCount,
        paintChatGate,
        paintChatNew,
        paintChipBottom,
        paintControls,
        paintFaceReact,
        paintFit,
        paintHand,
        paintHelpTip,
        paintInviteSlot,
        paintJoinVeil,
        paintLiveBadge,
        paintModbar,
        paintMyAvatarPreview,
        paintOnAirBadge,
        paintOnAirSide,
        paintPeopleIfOpen,
        paintProgressSteps,
        paintPwWait,
        paintQaBand,
        paintRaisedHands,
        paintRb,
        paintRbNow,
        paintRoomTitle,
        paintRoomTrust,
        paintRoster,
        paintShare,
        paintShareUrl,
        paintSoloApp,
        paintStage,
        paintStageBlurWhy,
        paintStageMod,
        paintStagePlate,
        paintStageVoteTargets,
        paintStatusAlert,
        paintStatusLine,
        paintStatusNotice,
        paintStatusSheet,
        paintStatusWhy,
        paintStreamLink,
        paintTabTitle,
        paintTileChrome,
        paintTileOnGrid,
        paintTranscriptControls,
        paintTxMark,
        paintVq,
        paintWaitDoor,
        paintWaitingSelf,
        pipNote,
        pipReaim,
        pipReturn,
        placeClearLine,
        placeDeskName,
        placeDockForWidth,
        placeFit,
        placeHandq,
        placeQaBand,
        pwGoneNote,
        pwPromptFill,
        reassertVisLift,
        refreshAudioBtn,
        refreshAvatarSurfaces,
        releaseHeld,
        renderChat,
        renderFiles,
        renderHandq,
        renderLobbyList,
        renderQa,
        renderTranscript,
        replaceAddress,
        setAppFavicon,
        setAppGif,
        setBotView,
        showAppMissing,
        showAppPane,
        showAppearCard,
        showBlurNoteUnlessDialog,
        showCaption,
        showClosedDialog,
        showForkPick,
        showHeldScreen,
        showInviteModal,
        showLeftDialog,
        showLoadRefusal,
        showLobby,
        showPwModal,
        showRecReplay,
        showRelayBusy,
        showShareLink,
        showWhoIfOpen,
        stopLobbyPreview,
        tickAdminClose,
        tileLetter,
        tileNote,
        turnPaint,
        updateAppButtons,
        updateBlurAllBtn,
        updateCamAllBtn,
        updateMuteAllBtn,
        updateReload,
        updateShareAllBtn,
        viewTestHooks,
        waitPaint,
        wakeMeet,
        whoRepaint,
        wireFsResize,
        wireMediaSession
      }));
    if (__C.model.room.BROADCAST()) document.body.classList.add('broadcast');
    yield 42;
    // A SEAT WITH NO SCREEN PAINTS NO PICTURES. An agent's or a channel's page runs where nobody looks (a headless
    // browser on a small box); painting its tiles there, each with its blur over playing video, can cost that host a
    // whole core for nothing. The device says so itself (gifos_noscreen = 1, set before the page loads); the page then
    // hides every picture (css: html.noscreen). They still play, and are still captured, sent and forwarded.
    try { if (localStorage.getItem('gifos_noscreen') === '1') document.documentElement.classList.add('noscreen'); } catch (e) {}
    function paintServiceSound() {
      const btn = document.getElementById('airsound');
      if (!btn) return;
      let bc = false;
      try { bc = !!__C.model.room.BROADCAST(); } catch (e) { bc = false; }
      btn.hidden = !bc;
      if (!bc) return;
      const muted = !__C.model.media.heard();
      btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      btn.textContent = muted ? 'Muted' : 'Sound on';
      btn.title = muted
        ? 'The stage is muted on this device. Tap to hear it. Everyone else still hears it.'
        : 'You can hear the stage. Tap to mute it on this device. Everyone else still hears it.';
      btn.setAttribute('aria-label', muted ? 'Stage muted on this device' : 'Mute the stage on this device');
    }
    // A service counts the people watching. The host and everyone on the
    // stage are not watching, so a host alone reads 0. null off a service.
    function serviceWatchCount() {
      let bc = false;
      try { bc = !!__C.model.room.BROADCAST(); } catch (e) { bc = false; }
      if (!bc) return null;
      const up = new Set();
      try { __C.model.stage.ids().forEach((id) => up.add(id)); } catch (e) {}
      try { __C.model.door.adminsNow().forEach((id) => up.add(id)); } catch (e) {}
      try {
        if ((__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin')) up.add(__C.model.me.myId() || 'me');
      } catch (e) {}
      return Math.max(0, __C.model.members.roomHeadCount() - up.size);
    }
    function paintRoomTrust() {
      const rec = document.getElementById('barrec');
      const who = document.getElementById('airwho');
      const on = __C.model.rec.someone();
      // Not recording is the normal state and says nothing. Recording shows
      // REC on the floating bar for every seat (the recorder's tile says who).
      if (rec) {
        rec.hidden = !on;
        rec.title = on ? __C.model.rec.title() : '';
        rec.setAttribute('aria-label', on ? __C.model.rec.title() : '');
      }
      if (who) {
        // Not joined yet, so there is nobody to count.
        who.hidden = !!(serviceWatchCount() !== null && document.getElementById('appear-modal'));
        const watch = serviceWatchCount();
        const n = watch === null ? __C.model.members.roomHeadCount() : watch;
        const word = watch === null ? 'here' : 'watching';
        who.textContent = n + ' ' + word;
        who.title = 'Who is ' + word;
        who.setAttribute('aria-label', 'Who is ' + word + ', ' + n);
      }
      paintServiceSound();
      maybeShowRecNotice();
    }
    yield 52;
    function maybeShowRecNotice() {
      const on = __C.model.rec.someone();
      const existing = document.getElementById('rec-notice');
      if (!on) {
        try { sessionStorage.removeItem('gifos_rec_seen'); } catch (e) {}
        if (existing) existing.remove();
        return;
      }
      // A host's recording order is its own notice: a new order (or a bot ordered after another
      // recording was seen) asks again, and a late joiner sees it on arrival.
      const order = __C.model.rec.order();
      const seenVal = order ? 'o:' + order.tok : '1';
      let seen = false;
      try { seen = sessionStorage.getItem('gifos_rec_seen') === seenVal; } catch (e) {}
      if (seen) { if (existing) existing.remove(); return; }
      if (__C.model.door.leftDialogUp()) { if (existing) existing.remove(); return; }
      if (existing) {
        // The recorder's name can land after their status.
        const t = existing.querySelector('#rec-notice-title');
        if (t && t.textContent !== __C.model.rec.title()) t.textContent = __C.model.rec.title();
        return;
      }
      // Someone else is recording you (Zoom and Teams ask the same): staying
      // is consent, and Leave is right there. The recorder, and a viewer who
      // is not in a service recording, only read it.
      let mine = false, onStage = false, host = false;
      try { mine = !!(typeof __C.model.me.myStatus() !== 'undefined' && __C.model.me.myStatus() && __C.model.me.myStatus().rec); } catch (e) {}
      try { onStage = typeof __C.model.me.myStatus() !== 'undefined' && !!__C.model.me.myStatus().stg; } catch (e) {}
      try { host = (!!__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin'); } catch (e) {}
      const service = __C.model.room.BROADCAST();
      const hostOrdered = !!(order && (__C.model.door.amAdmin() || order.byId === __C.model.me.myId()));
      const ask = !mine && !hostOrdered && (!service || (onStage && !host));
      // A broadcast keeps its own service recording from the host's Go live:
      // the host who started it and a viewer who sends nothing read the REC mark
      // on the floating bar, not a card to dismiss. Someone on the stage is asked.
      if (service && !ask) { if (existing) existing.remove(); return; }
      const bg = document.createElement('div');
      bg.id = 'rec-notice';
      bg.className = 'name-modal';
      bg.setAttribute('role', 'dialog');
      bg.setAttribute('aria-modal', 'true');
      bg.setAttribute('aria-labelledby', 'rec-notice-title');
      const botLine = order
        ? '<p id="rec-notice-bot"></p><p>The audio is deleted after the transcript is made. The control bar shows REC until it stops.</p>' +
          (hostOrdered ? '<p class="rec-note">You\'re responsible for getting consent to record where the law requires it.</p>' : '')
        : '<p>Saved on a device in this room. The control bar shows REC until it stops.</p>';
      bg.innerHTML = '<div class="name-box appear-box"><h3 id="rec-notice-title"></h3>' + botLine +
        (hostOrdered
          ? '<div class="appear-actions"><button id="rec-notice-stop" type="button" class="appear-secondary">Stop the bot</button>' +
            '<button id="rec-notice-ok" type="button" class="appear-primary">OK</button></div></div>'
          : ask
          ? '<p>Staying means you agree to be recorded.</p><div class="appear-actions">' +
            '<button id="rec-notice-leave" type="button" class="appear-secondary">Leave</button>' +
            '<button id="rec-notice-ok" type="button" class="appear-primary">Stay</button></div></div>'
          : '<button id="rec-notice-ok" type="button" class="appear-primary">OK</button></div>');
      bg.querySelector('#rec-notice-title').textContent = __C.model.rec.title();
      const botP = bg.querySelector('#rec-notice-bot');
      if (botP) botP.textContent = 'The host\'s bot, ' + order.bot + ', records each speaker in this ' + (__C.model.room.BROADCAST() ? 'broadcast' : 'meeting') + ' to make a transcript.';
      const stopBot = bg.querySelector('#rec-notice-stop');
      if (stopBot) stopBot.onclick = () => { bg.remove(); __C.act.hostBotStop(); };
      const leave = bg.querySelector('#rec-notice-leave');
      if (leave) leave.onclick = () => {
        bg.remove();
        const btn = document.getElementById('leavebtn');
        if (btn) btn.click();
      };
      bg.querySelector('#rec-notice-ok').onclick = () => {
        try { sessionStorage.setItem('gifos_rec_seen', seenVal); } catch (e) {}
        bg.remove();
      };
      document.body.appendChild(bg);
    }
    // The host's bot could not be opened without a tap (the browser blocks a new tab nobody
    // asked for): one card for the host, Start opens it, Not this time withdraws the order.
    function hostBotCard(res) {
      // The hosted bot could not join (a pool box answered with a refusal, or none could be reached): one plain card that
      // says why and when it tries again; the OS layer keeps re-summoning politely while this page hosts. Without the
      // add-on the card offers it. Not this time stops the order (and so the retries).
      const HOSTED_WHY = { 'no-right': 'this device holds no Hosted bot add-on', 'full-everywhere': 'every hosted bot is busy right now', 'over-concurrent': 'your add-on is already running a bot in another meeting', 'over-hours': 'your add-on has used this month\u2019s hours', revoked: 'this pass was stopped', unreachable: 'the hosted bot service could not be reached', 'no-pool': 'the hosted bot list could not be read' };
      function hostedBotCard(res) {
        const old = document.getElementById('hostbot-card');
        if (old) old.remove();
        if (res.how === 'hosted' || (!old && res.update)) return;   // accepted: the card goes; a later refusal only updates an open card
        const bg = document.createElement('div');
        bg.id = 'hostbot-card';
        bg.className = 'name-modal';
        bg.setAttribute('role', 'dialog');
        bg.setAttribute('aria-modal', 'true');
        bg.setAttribute('aria-labelledby', 'hostbot-card-title');
        const offer = res.word === 'no-right';
        bg.innerHTML = '<div class="name-box appear-box"><h3 id="hostbot-card-title"></h3><p id="hostbot-card-why"></p><div class="appear-actions">' +
          '<button id="hostbot-card-no" type="button" class="appear-secondary">Not this time</button>' +
          (offer ? '<a id="hostbot-card-go" class="appear-primary" href="/subscription#hostedBot" target="_blank" rel="noopener">Hosted bot add-on</a>' : '<button id="hostbot-card-go" type="button" class="appear-primary">OK</button>') + '</div></div>';
        bg.querySelector('#hostbot-card-title').textContent = (res.name || 'Your hosted bot') + ' could not join';
        bg.querySelector('#hostbot-card-why').textContent = 'Your hosted bot could not join: ' + (HOSTED_WHY[res.word] || 'the hosted bot service said no (' + String(res.word || 'unknown') + ')') + '.' +
          (Number.isFinite(res.retryIn) ? ' Trying again in ' + res.retryIn + ' s.' : '');
        bg.querySelector('#hostbot-card-no').onclick = () => { bg.remove(); __C.act.hostBotStop(); };
        bg.querySelector('#hostbot-card-go').onclick = () => { bg.remove(); };
        document.body.appendChild(bg);
      }
      if (res && res.where === 'hosted') return hostedBotCard(res);
      const old = document.getElementById('hostbot-card');
      if (old) old.remove();
      const bg = document.createElement('div');
      bg.id = 'hostbot-card';
      bg.className = 'name-modal';
      bg.setAttribute('role', 'dialog');
      bg.setAttribute('aria-modal', 'true');
      bg.setAttribute('aria-labelledby', 'hostbot-card-title');
      bg.innerHTML = '<div class="name-box appear-box"><h3 id="hostbot-card-title"></h3>' +
        '<p>Your browser needs a tap to open it.</p><div class="appear-actions">' +
        '<button id="hostbot-card-no" type="button" class="appear-secondary">Not this time</button>' +
        '<button id="hostbot-card-go" type="button" class="appear-primary">Start</button></div></div>';
      bg.querySelector('#hostbot-card-title').textContent = (res.name || 'Your meeting bot') + ' is set to transcribe meetings you host';
      bg.querySelector('#hostbot-card-no').onclick = () => { bg.remove(); __C.act.hostBotStop(); };
      bg.querySelector('#hostbot-card-go').onclick = () => { bg.remove(); if (!res.open || !res.open()) __C.act.hostBotStop(); };
      document.body.appendChild(bg);
    }
    function paintAirKind(cls, text) {
      const air = document.getElementById('airbar');
      const kind = document.getElementById('airkind');
      if (!air || !kind) return;
      air.hidden = false;
      air.className = 'on ' + cls;
      kind.textContent = text;
      paintRoomTrust();
    }
    yield 57;
    function paintWatchingSeat() {
      document.body.classList.toggle('bc-watching', __C.model.bc.bcWatchingViewer());
    }
    // A phone dock holds Video, Mic, React, More and Leave (qa-meet-mobile):
    // the desktop's Invite, Chat and Share move into the More rows there, and
    // the dock's CC button hides (CC stays in More).
    function phoneLayout() {
      try { return window.matchMedia('(max-width: 700px), (max-height: 500px)').matches; } catch (e) { return false; }
    }
    // the screen facts the core's words read: a phone-sized layout (again on every change of it), and a person sees video here
    { __C.act.surface({ phone: phoneLayout() }); __C.act.surface({ showsVideo: true }); try { window.matchMedia('(max-width: 700px), (max-height: 500px)').addEventListener('change', () => { __C.act.surface({ phone: phoneLayout() }); }); } catch (e) {} }
    // The row of a More group (data-group in the sheet's markup). A control
    // that leaves the dock goes back to its group, never the sheet's root.
    function moreRow(group) {
      return document.querySelector('#barmore .moregroup[data-group="' + group + '"] > .morerow');
    }
    yield 63;
    function barPlan(s) {
      const phone = !!(s && s.phone), kind = s && s.kind;
      // Every button of the Meeting group, in the sheet's order: seat() appends these after any it does not
      // name, so a button missing here would lead the group (Agenda came before Hand).
      const tail = ['ccbtn', 'whobtn', 'trbtn', 'qabtn', 'agendabtn'];
      if (kind === 'bc-host') {
        return phone
          ? { dock: ['cam', 'mic', 'stagebtn', 'reactbtn', 'ccdock', 'sharebtn'], use: ['chatbtn', 'hand'].concat(tail), video: [] }
          : { dock: ['cam', 'mic', 'stagebtn', 'reactbtn', 'chatbtn', 'ccdock', 'sharebtn'], use: ['hand'].concat(tail), video: [] };
      }
      if (kind === 'bc-viewer') {
        return phone
          ? { dock: ['cam', 'mic', 'hand', 'stagebtn', 'reactbtn', 'ccdock'], use: ['chatbtn'].concat(tail), video: ['sharebtn'] }
          : { dock: ['cam', 'mic', 'hand', 'stagebtn', 'reactbtn', 'chatbtn', 'ccdock'], use: tail.slice(), video: ['sharebtn'] };
      }
      return phone
        ? { dock: ['cam', 'mic', 'reactbtn', 'ccdock'], use: ['chatbtn', 'sharebtn', 'hand'].concat(tail), video: [] }
        : { dock: ['cam', 'mic', 'reactbtn', 'chatbtn', 'ccdock', 'sharebtn'], use: ['hand'].concat(tail), video: [] };
    }
    // One label set per screen: whole words where they fit, short words on a
    // phone or a service window under 1100px. Never a state word.
    function dockLabelSet(s) {
      const short = !!(s && s.short);
      const t = (s && typeof s.t === 'function')
        ? (k, d) => { let v; try { v = s.t(k, d); } catch (e) {} return (typeof v === 'string' && v) ? v : d; }
        : (k, d) => d;
      return {
        cam: short ? 'Video' : t('cam', 'Camera'),
        mic: t('micWord', 'Mic'),
        reactbtn: short ? 'React' : t('react', 'Reactions'),
        chatbtn: t('chat', 'Chat'),
        ccdock: 'CC',
        sharebtn: short ? 'Share' : t('shareScreen', 'Share screen'),
        stagebtn: t('stage', 'Stage'),
        hand: t('hand', 'Hand'),
        bartoggle: t('more', 'More'),
        leavebtn: (s && s.end) ? 'End' : t('leave', 'Leave'),
      };
    }
    // Gray a dock button in place (why = the tooltip), or bring it back.
    // aria-disabled, not [disabled]: the tooltip still shows and the slot,
    // index and box never change. The bar's click guard stops the press.
    function idleDock(el, why) {
      if (!el) return;
      if (el.disabled) el.disabled = false;
      if (why) {
        el.classList.add('idle');
        el.setAttribute('aria-disabled', 'true');
        el.dataset.idleWhy = why;
        if (el.title !== why) el.title = why;
      } else if (el.classList.contains('idle') || el.getAttribute('aria-disabled') === 'true') {
        const was = el.dataset.idleWhy;
        el.classList.remove('idle');
        el.removeAttribute('aria-disabled');
        delete el.dataset.idleWhy;
        if (was && el.title === was) el.title = '';
      }
    }
    // Camera and Mic for a seat that may not publish; Reactions in an app room.
    function paintBarIdle() {
      const b = document.body.classList;
      let watching = false;
      if (__C.model.room.BROADCAST()) {
        let pub = __C.model.me.barKind() === 'bc-host';
        try { pub = __C.model.bc.bcMayPublishAv(); } catch (e) {}
        watching = !pub;
      }
      const why = watching ? 'You are watching. The host can invite you on stage.' : '';
      idleDock(document.getElementById('cam'), why);
      idleDock(document.getElementById('mic'), why);
      idleDock(document.getElementById('reactbtn'), b.contains('app-room') ? 'Reactions are off while an app has the room.' : '');
    }
    let barPlanKey = '';
    function placeDockForWidth() {
      const bar = document.querySelector('.bar');
      const more = document.getElementById('barmore');
      const toggle = document.getElementById('bartoggle');
      if (!bar || !more || !toggle) return;
      const phone = phoneLayout();
      const kind = __C.model.me.barKind();
      const narrowKey = __C.model.room.BROADCAST() && window.innerWidth < 1100;
      const key = kind + '|' + (phone ? 'phone' : 'wide') + '|' + (narrowKey ? 'narrow' : 'full');
      if (!bar.dataset.idleGuard) {
        bar.dataset.idleGuard = '1';
        // A grayed slot is not clickable: a tap, Enter or a shortcut's
        // .click() stops here, before the button's own handler.
        bar.addEventListener('click', (e) => {
          const b = e.target && e.target.closest ? e.target.closest('button') : null;
          if (!b || b.parentElement !== bar || b.getAttribute('aria-disabled') !== 'true') return;
          e.preventDefault();
          e.stopImmediatePropagation();
        }, true);
      }
      if (key !== barPlanKey) {
        barPlanKey = key;
        const plan = barPlan({ phone: phone, kind: kind });
        const byId = (id) => document.getElementById(id);
        let anchor = toggle;
        for (let i = plan.dock.length - 1; i >= 0; i--) {
          const el = byId(plan.dock[i]);
          if (!el) continue;
          if (el.parentElement !== bar || el.nextElementSibling !== anchor) bar.insertBefore(el, anchor);
          anchor = el;
        }
        const seat = (group, ids) => {
          const row = moreRow(group);
          if (!row) return;
          ids.forEach((id) => { const el = byId(id); if (el && plan.dock.indexOf(id) < 0) row.appendChild(el); });
        };
        seat('use', plan.use);
        seat('video', plan.video);
        const stage = byId('stagebtn');
        if (stage && plan.dock.indexOf('stagebtn') < 0 && stage.parentElement === bar) {
          const room = moreRow('room'), app = byId('appbtn');
          if (room) room.insertBefore(stage, app && app.parentElement === room ? app : null);
        }
        const faces = [
          ['stagebtn', '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="2.4"/><path d="M8.2 13.2c.5-1.5 1.9-2.4 3.8-2.4s3.3.9 3.8 2.4"/><path d="M4 17.5h16"/></svg><span class="docklab dockword"></span>', 'Step on the stage', 'Stage'],
          ['hand', '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.5V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6a1.5 1.5 0 0 1 3 0v6"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.8a6 6 0 0 1-4.6-2.2l-3.2-3.9a1.5 1.5 0 0 1 2.3-1.9L8 14.5"/></svg><span class="docklab dockword"></span>', 'Raise hand', 'Hand'],
        ];
        faces.forEach(([id, face, aria, word]) => {
          const el = byId(id);
          if (!el) return;
          if (el.parentElement === bar) {
            if (!el.querySelector('.docklab')) { el.classList.add('iconbtn'); el.innerHTML = face; el.setAttribute('aria-label', aria); }
          } else if (el.querySelector('.docklab')) {
            el.classList.remove('iconbtn'); el.textContent = word; el.removeAttribute('aria-label');
          }
        });
        const share = byId('sharebtn');
        if (share && share.parentElement === bar) share.style.display = '';
      }
      // Plain words a volunteer knows (qa-meet-mobile) on a phone; People on
      // every width (the same word the phone already used).
      const words = phone
        ? { whobtn: __G.pure.uiText('people', 'People'), pwbtn: 'Room password', votebtn: 'Vote on someone' }
        : { whobtn: __G.pure.uiText('people', 'People'), pwbtn: __G.pure.uiText('password', 'Password'), votebtn: __G.pure.uiText('vote', 'Vote') };
      Object.keys(words).forEach((id) => { const el = document.getElementById(id); if (el && el.textContent !== words[id]) el.textContent = words[id]; });
      // Dock words: one set per screen (dockLabelSet). Short on a phone (five
      // buttons in 320px) and on a service window under 1100px; whole words
      // on a wide window where older eyes read them at 16px (qa-meet-desktop).
      const narrowService = __C.model.room.BROADCAST() && window.innerWidth < 1100;
      const labelSet = dockLabelSet({ short: phone || narrowService, end: __C.model.me.barKind() === 'bc-host', t: __G.pure.uiText });
      Object.keys(labelSet).forEach((id) => {
        const el = document.querySelector('#' + id + ' .docklab');
        if (!el) return;
        const inSheet = el.closest && el.closest('#barmore');
        const word = (inSheet && id === 'sharebtn') ? __G.pure.uiText('shareScreen', 'Share screen') : labelSet[id];
        if (el.textContent !== word) el.textContent = word;
      });
      try { paintBarIdle(); } catch (e) {}
      try { paintStage(); } catch (e) {}
      try { paintHand(); } catch (e) {}
      try { paintShare(); } catch (e) {}
    }
    yield 70;
    function paintBroadcastChrome() {
      try { placeDockForWidth(); } catch (e) {}
      // A hosted room has a License item; an open meeting has none (no people limit).
      try { const lic = document.getElementById('licbtn'); if (lic && GifOS.licenseView) lic.hidden = !GifOS.licenseView.hosted(); } catch (e) {}
      // An open room (no av=) has no files and no Chat options. The desk
      // preview paints before the mesh joins, so the paperclip is hidden here
      // too; paintChatGate repeats it once the call is up.
      // A private meeting is known by its verifier, not by the hash: on
      // gifos.app joinRoom moves the address to /meet#room=<room>&v=<verifier>,
      // and applyAdminUi runs this paint; the link module reads every form.
      // hasAdminRoom also counts an open-floor meeting someone took charge of.
      // Before the admin state exists (the desk preview), touching it throws
      // and the address decides.
      let hasHost = !!GifOS.link.read(location.pathname, '', location.hash).v;
      try { if (__C.model.door.hasAdminRoom()) hasHost = true; } catch (e) {}
      if (!hasHost) {
        const pinEarly = document.getElementById('cattach');
        if (pinEarly) pinEarly.hidden = true;
        const chatSec = document.getElementById('adm-chat');
        if (chatSec) chatSec.hidden = true;
      }
      const pill = document.getElementById('onair');
      const say = (id, text) => { const el = document.getElementById(id); if (el && text) el.textContent = text; };
      const bar = document.querySelector('.bar');
      const english = (typeof __G.pure.uiLang === 'function') ? __G.pure.uiLang() === 'en' : true;
      // A host ends the service for everyone watching. A viewer only leaves.
      // The room does not cut at once: admin-absence runs a silent grace, then
      // the five-minute countdown in #admcount, then closeRoomNoHost().
      const paintLeave = (mode) => {
        const leave = document.getElementById('leavebtn');
        const lab = leave && leave.querySelector('.docklab');
        const go = document.getElementById('leave-go');
        const note = document.getElementById('leave-ask-note');
        const end = mode === 'end';
        // The "left" dialog on screen keeps its words: a door that turned this person away ("This meeting is full")
        // wrote them, and this paint runs again on every admin-state change.
        const leftShown = __C.model.door.leftDialogUp();
        const sayLeft = (id, text) => { if (!leftShown) say(id, text); };
        if (leave) {
          if (end) {
            leave.title = 'End the broadcast. Everyone watching sees it close after you leave.';
            leave.setAttribute('aria-label', 'End the broadcast');
          } else if (mode === 'watch') {
            leave.title = 'Leave the broadcast. Your camera and microphone stop.';
            leave.setAttribute('aria-label', 'Leave the broadcast');
          } else {
            leave.title = 'Leave the meeting. Your camera and microphone stop.';
            leave.setAttribute('aria-label', 'Leave the meeting');
          }
        }
        // The dock word is the screen's (dockLabelSet: End only for a host at load); the mode lives in aria-label and title.
        void lab;
        if (go) go.textContent = end ? 'End' : 'Leave';
        if (note) {
          note.hidden = !end;
          note.textContent = end ? 'Everyone watching sees a five-minute countdown after you leave, and then the room closes.' : '';
        }
        if (end) {
          say('leave-ask-title', 'End the broadcast?');
          sayLeft('left-title', 'You ended the broadcast');
          sayLeft('left-note', 'Everyone watching sees a five-minute countdown, and then the room closes. Rejoin to keep it open.');
        } else if (mode === 'watch') {
          say('leave-ask-title', 'Leave the broadcast?');
          sayLeft('left-title', 'You left the broadcast');
          sayLeft('left-note', 'Your camera and microphone are off. Rejoin to come back.');
        } else {
          say('leave-ask-title', 'Leave the meeting?');
          sayLeft('left-title', 'You left the meeting');
          sayLeft('left-note', 'Your camera and microphone are off. Rejoin to come back.');
        }
      };
      if (!__C.model.room.BROADCAST()) {
        if (!english) {
          // A German or Spanish device keeps the translated room name (applyChrome).
          paintAirKind('group', __G.pure.uiText('lobTitle', 'Meeting'));
          if (bar) bar.setAttribute('aria-label', __G.pure.uiText('lobTitle', 'Meeting'));
          paintWatchingSeat();
          return;
        }
        document.title = 'Meeting — GifOS';
        if (pill) { pill.hidden = true; pill.className = ''; }
        paintAirKind('group', 'Meeting');
        const whoMeet = document.getElementById('whobtn');
        if (whoMeet) whoMeet.title = 'People — names and internet addresses';
        const whoMeetH = document.querySelector('#who-modal h3');
        if (whoMeetH) whoMeetH.textContent = 'People';
        if (bar) bar.setAttribute('aria-label', 'Meeting controls');
        const curTitle = document.getElementById('paneltitle');
        if (curTitle && curTitle.textContent !== 'Transcript') curTitle.textContent = 'Meeting chat';
        // A search keeps its sign: the room join repaints this after Find is in use.
        try { paintChatFind(); } catch (e) {}
        const leave = document.getElementById('leavebtn');
        if (leave) {
          leave.title = 'Leave the meeting. Your camera and microphone stop.';
          leave.setAttribute('aria-label', 'Leave the meeting');
        }
        say('chatprivacy', 'Private. Gone when everyone leaves.'); // English here; applyChrome() runs later and the data-t on the element localises it
        const chatMeet = document.getElementById('chatbtn');
        if (chatMeet) chatMeet.title = 'Chat and share files — stays between the people on this meeting, not on a server';
        const setMeet = document.getElementById('setbtn');
        if (setMeet) setMeet.title = 'Meeting settings — your sound mix, timing, and the video quality your camera records';
        const pinMeet = document.getElementById('cattach');
        if (pinMeet) { pinMeet.title = 'Pin a file to the meeting'; pinMeet.setAttribute('aria-label', pinMeet.title); }
        const appMeet = document.getElementById('appbtn');
        if (appMeet) appMeet.title = 'Run an app inside this meeting — everyone here shares and interacts with it live';
        const appTitle = document.getElementById('app-title');
        if (appTitle) appTitle.textContent = 'Run an app in this meeting';
        const appNote = document.getElementById('app-note');
        if (appNote) appNote.innerHTML = 'Pick one of your apps. It runs live for <b>everyone here</b> — same state, same moves — with the meeting\'s audio, video and recording around it. Anyone can interact.';
        const pipMeet = document.getElementById('pipbtn');
        if (pipMeet) {
          pipMeet.title = 'Float the meeting in a mini window — it stays on screen while you use other apps';
          pipMeet.setAttribute('aria-label', 'Float the meeting');
        }
        paintLeave('group');
        // An app room keeps its own Help (applyRoomHelp); only a meeting is a small group.
        const nameLead = document.getElementById('set-name-lead');
        if (nameLead) nameLead.textContent = 'What everyone sees on your tile:';
        const helpH = __C.model.apps.ROOM().kind === 'app' ? null : document.querySelector('#help-modal h3');
        if (helpH) helpH.textContent = 'How this meeting works';
        paintWatchingSeat();
        return;
      }
      document.title = 'Broadcast — GifOS';
      const svcTitle = document.getElementById('paneltitle');
      if (svcTitle && svcTitle.textContent !== 'Transcript') svcTitle.textContent = 'Broadcast chat';
      try { paintChatFind(); } catch (e) {}
      const leaveSvc = document.getElementById('leavebtn');
      if (leaveSvc) {
        leaveSvc.title = 'Leave the broadcast. Your camera and microphone stop.';
        leaveSvc.setAttribute('aria-label', 'Leave the broadcast');
      }
      say('leave-ask-title', 'Leave the broadcast?');
      say('left-title', 'You left the broadcast');
      say('left-note', 'Your camera and microphone are off. Rejoin to come back.');
      say('chatprivacy', 'Private to this broadcast, gone when everyone leaves');
      const nameLead = document.getElementById('set-name-lead');
      if (nameLead) nameLead.textContent = 'What everyone sees on the stage:';
      const setBtn = document.getElementById('setbtn');
      if (setBtn) setBtn.title = 'Broadcast settings — the picture you send, and the name people see on the stage.';
      const helpH = document.querySelector('#help-modal h3');
      if (helpH) helpH.textContent = 'How this broadcast works';
      const who = document.getElementById('whobtn');
      if (who) who.title = 'Who is watching — names and internet addresses';
      const whoH = document.querySelector('#who-modal h3');
      if (whoH) whoH.textContent = 'Who is watching';
      const whoP = document.querySelector('#who-modal .name-box p');
      if (whoP) whoP.textContent = 'There is no server in the middle storing this broadcast. The phones and computers of the people in it are the servers: they connect straight to each other. That is also why everyone here can see everyone\u2019s internet address \u2014 nobody is anonymous. \u2713 marks an address GifOS verified or this device saw directly; anything else is only what that person\u2019s device reported. People who left stay on the list. To report illegal activity to law enforcement, download this list and include it.';
      const chat = document.getElementById('chatbtn');
      if (chat) chat.title = 'Chat with everyone watching — stays between the people here, not on a server';
      const rec = document.getElementById('recbtn');
      if (rec) rec.title = 'Record this broadcast ON YOUR DEVICE (everyone sees that you are recording)';
      const inv = document.querySelector('#inv-modal h3');
      if (inv) inv.textContent = 'Share this broadcast';
      const pw = document.getElementById('pwbtn');
      if (pw) pw.title = 'Room password. Optional.';
      const files = document.querySelector('#cfiles h4');
      if (files) files.textContent = 'Files pinned to this broadcast';
      const pin = document.getElementById('cattach');
      if (pin) { pin.title = 'Pin a file to this broadcast'; pin.setAttribute('aria-label', pin.title); }
      const appBtn = document.getElementById('appbtn');
      if (appBtn) appBtn.title = 'Run an app on this broadcast — everyone watching shares it and can use it.';
      const appTitle = document.getElementById('app-title');
      if (appTitle) appTitle.textContent = 'Run an app on this broadcast';
      const appNote = document.getElementById('app-note');
      if (appNote) appNote.innerHTML = 'Pick one of your apps. It runs live for <b>everyone watching</b> — same state, same moves — around the stage. Anyone can interact.';
      const pipBtn = document.getElementById('pipbtn');
      if (pipBtn) {
        pipBtn.title = 'Float the stage in a mini window. It stays on screen while you use other apps.';
        pipBtn.setAttribute('aria-label', 'Float the stage');
      }
      const appHide = document.getElementById('apphide');
      if (appHide) appHide.title = 'Hide this app on my screen only. The broadcast keeps sharing it.';
      const appStop = document.getElementById('appstop');
      if (appStop && appStop.title.indexOf('meeting') !== -1) appStop.title = 'Stop sharing this app with the broadcast';
      if (bar) bar.setAttribute('aria-label', 'Broadcast controls');
      const host = __C.model.bc.bcHostStored() || document.body.classList.contains('amadmin');
      // A viewer is known at boot; their Camera and Mic stay in their slots, grayed (paintBarIdle).
      if (!host) document.body.classList.add('notadmin');
      paintLeave(host ? 'end' : 'watch');
      // Share, Step on and Hand keep the slots barPlan gave this screen
      // (Nathan 2026-11-09): a role learned at the join does not move them.
      // A service host has no hand to raise, so H is not theirs.
      if (host) for (const id of ['hand', 'react-hand']) { const h = document.getElementById(id); if (h) h.removeAttribute('aria-keyshortcuts'); }
      try { paintBarIdle(); } catch (e) {}
      __C.act.stale('air');
      const plate = document.getElementById('bc-stage');
      if (plate) plate.hidden = false;
      const stageWatch = document.getElementById('stagefeed');
      if (stageWatch && window.MutationObserver) {
        // The card too, not only the plate: when the feed lands after the
        // host's camera-off status, nothing else repaints it, and the stage
        // stayed a bare frame (Q87). paintBroadcastIdent ends in the plate.
        new MutationObserver(() => { if (typeof paintBroadcastIdent === 'function') paintBroadcastIdent(); }).observe(stageWatch, { childList: true });
      }
      paintWatchingSeat();
    }
    yield 84; // setCamLiveForTest: a camera the test says is sending
    if (__C.model.room.BROADCAST()) document.body.classList.add(__C.model.bc.bcHostStored() ? 'bc-host' : 'bc-viewer');
    yield 91;
    function paintBroadcastRole() {
      if (!__C.model.room.BROADCAST()) return;
      const role = __C.model.bc.bcRole();
      document.body.classList.toggle('bc-viewer', role === 'viewer');
      document.body.classList.toggle('bc-stage', role === 'stage');
      document.body.classList.toggle('bc-host', role === 'host');
      document.body.classList.toggle('stage-granted', role === 'stage');
      document.body.classList.toggle('bc-watching', role === 'viewer');
      try { paintHand(); } catch (e) {}
      try { __C.act.stale('onAir'); } catch (e) {}
      try { paintBroadcastJoinNote(role); } catch (e) {}
      try { paintBarIdle(); } catch (e) {}
    }
    yield 96;
    // The service's ON AIR badge (#onair): kind 'off' | 'watch' | 'live' and its words; none when this is no service.
    function paintOnAirBadge(kind, words) {
      const el = document.getElementById('onair');
      if (!el) return;
      if (!kind) { el.hidden = true; return; }
      el.hidden = false;
      el.className = kind;
      el.setAttribute('role', 'status');
      const w = el.querySelector('.words');
      if (w && w.textContent !== words) w.textContent = words;
      el.setAttribute('aria-label', words);
    }
    function paintBroadcastJoinNote(role) {
      const note = document.getElementById('bc-join-note');
      if (!note) return;
      if (!__C.model.room.BROADCAST() || role !== 'viewer') { note.hidden = true; return; }
      if (note.textContent !== BC_WATCH_COPY) note.textContent = BC_WATCH_COPY;
      note.hidden = false;
    }
    yield 100;
    const grid = document.getElementById('grid');
    const statusEl = document.getElementById('status');
    yield 104;
    const share = document.getElementById('share');
    const shareUrl = document.getElementById('share-url');
    yield 107;
    function paintShareUrl(link) { shareUrl.value = link; }
    // The address bar follows the meeting's canonical address (a host with no address bar has none to change).
    function replaceAddress(url) { history.replaceState(null, '', url); }
    // The alone card (paintAloneCard), once closed, stays shut for this tab.
    let aloneCardShut = (() => { try { return sessionStorage.getItem('gifos_alone_card') === 'shut'; } catch (e) { return false; } })();
    yield 115;
    // A notice on the status line (setStatus's words, its state and whether it stopped someone).
    function paintStatusNotice(m, state, alert) {
      const countEl = document.getElementById('statuscount');
      const restEl = document.getElementById('statusrest');
      // #status is the phone's line, #statusrest the wide window's. Write
      // both: a phone hides #statusrest, and a refusal there went unread.
      // The count and the rest are children of #status: writing the span's own
      // text would delete them (and Invite) for good.
      // A phone's top row holds two short lines: an alert of several sentences shows its first (the action), and the
      // title and the status sheet keep the whole line.
      let shown = m;
      if (alert && typeof phoneLayout === 'function' && phoneLayout()) { const first = (/^(.*?(?:[.!?](?=\s)|\u3002))\s*\S/.exec(String(m)) || [])[1]; if (first) shown = first; }
      if (countEl && restEl) { countEl.textContent = ''; countEl.hidden = true; restEl.textContent = shown; }
      else statusEl.textContent = shown;
      if (statusEl.title !== String(m)) statusEl.title = String(m);
      // Why this line is on screen is state (data-why / data-link / data-back), not words: the live badge reads these, never the sentence.
      if (statusEl.dataset) { statusEl.dataset.why = ''; statusEl.dataset.link = ''; statusEl.dataset.back = ''; statusEl.dataset.state = state; }
      statusEl.classList.toggle('alert', alert);
    }
    yield 118;
    // The chip is one line. The title holds the whole sentence (a refusal,
    // "No blur picked…", or "4 in the meeting · 180p …"). A tap opens it.
    function statusMessage() {
      const title = (statusEl.getAttribute('title') || '').trim();
      // The plan line (#sub-now) is a child button of the status line: textContent would glue it onto the room text
      // ("360pNo plan..."), so it joins with a separator.
      const nowEl = statusEl.querySelector ? statusEl.querySelector('#sub-now') : null;
      const lead = Array.prototype.filter.call(statusEl.childNodes || [], (n) => n !== nowEl).map((n) => n.textContent || '').join('').trim();
      const planTxt = nowEl && !nowEl.hidden ? (nowEl.textContent || '').trim() : '';
      const text = planTxt ? (lead ? lead + ' \u00b7 ' + planTxt : planTxt) : lead;
      return (title && title.length >= text.length) ? title : (text || title);
    }
    function paintStatusSheet() {
      const el = document.getElementById('status-full');
      const p = document.getElementById('status-full-text');
      if (!el || !p || el.style.display === 'none') return;
      p.textContent = statusMessage();
    }
    function openStatusSheet() {
      const el = document.getElementById('status-full');
      const p = document.getElementById('status-full-text');
      if (!el || !p) return;
      p.textContent = statusMessage();
      el.style.display = 'flex';
      statusEl.setAttribute('aria-expanded', 'true');
    }
    function closeStatusSheet() {
      const el = document.getElementById('status-full');
      if (el) el.style.display = 'none';
      statusEl.setAttribute('aria-expanded', 'false');
    }
    // The count opens the roster; the rest of the line opens the full status
    // sheet (qa-meet-mobile). Invite is the header's button, not this line.
    statusEl.addEventListener('click', (e) => {
      // On a wide screen the count opens the roster; on a phone the whole chip opens the sheet.
      if (!phoneLayout() && e.target && e.target.closest && e.target.closest('#statuscount')) return;
      e.preventDefault(); openStatusSheet();
    });
    const statusFullClose = document.getElementById('status-full-close');
    if (statusFullClose) statusFullClose.onclick = () => closeStatusSheet();
    const statusFullPeople = document.getElementById('status-full-people');
    if (statusFullPeople) statusFullPeople.onclick = () => { closeStatusSheet(); toggleRoster(true); };
    yield 146; // BACKSTOP ONLY: roster-absent AND link-down this long → tile drops. Announced (D2) and probe-confirmed (D5) departures remove the tile event-driven, within a beat (see departSweep/confirmGone).

    function applyChrome() {
      document.documentElement.lang = __G.pure.uiLang();
      document.querySelectorAll('[data-t]').forEach((el) => {
        const v = __G.pure.uiText(el.getAttribute('data-t'), '');
        if (!v) return;
        if (/<[a-z]/i.test(v)) el.innerHTML = richHtml(v);
        else if (el.children.length) { // keep an icon: only the words change
          let tn = null;
          el.childNodes.forEach((n) => { if (n.nodeType === 3 && n.textContent.trim()) tn = n; });
          if (tn) tn.textContent = v; else el.appendChild(document.createTextNode(v));
        } else el.textContent = v;
        const btn = el.closest('button');
        if (btn && el.classList.contains('dockword')) btn.setAttribute('aria-label', v);
      });
      document.querySelectorAll('[data-ph]').forEach((el) => {
        const v = __G.pure.uiText(el.getAttribute('data-ph'), '');
        if (v) el.setAttribute('placeholder', v);
      });
      document.querySelectorAll('[data-al]').forEach((el) => {
        const v = __G.pure.uiText(el.getAttribute('data-al'), '');
        if (v) el.setAttribute('aria-label', v);
      });
      document.querySelectorAll('[data-ti]').forEach((el) => {
        const v = __G.pure.uiText(el.getAttribute('data-ti'), '');
        if (v) el.setAttribute('title', v);
      });
      applyHelp();
    }
    function applyHelp() {
      const html = __G.pure.uiText('helpMeetBody', '');
      const hs = document.querySelector('#help-modal .help-scroll');
      if (html && hs) hs.innerHTML = richHtml(html);
    }
    yield 149;

    // The knock waits for this preview. A stored GifOS name and picture are
    // filled in, and the person can change both before they join. Save keeps
    // what is shown. Clear blanks the name and the picture.
    function paintAppearFace(el, name, avatar) {
      if (!el) return;
      el.textContent = '';
      if (avatar && avatar.url) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = avatar.url;
        el.appendChild(img);
        return;
      }
      const ch = Array.from(String(name || ''))[0];
      el.textContent = ch ? ch.toUpperCase() : '\u2022';
    }
    yield 152;
    // "This is how you'll appear": the name card (ensureName), seeded with the name the knock already carries.
    function showAppearCard(seed) {
      const bg = document.createElement('div'); bg.className = 'name-modal';
      bg.id = 'appear-modal';
      bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
      bg.setAttribute('aria-labelledby', 'appear-title');
      const viewerJoin = (__C.model.room.BROADCAST()) && !(__C.model.bc.bcHostStored());
      if (viewerJoin) bg.setAttribute('aria-describedby', 'appear-note');
      bg.innerHTML = '<div class="name-box appear-box"><h3 id="appear-title">' + (viewerJoin ? 'Watching the broadcast' : __G.pure.uiText('appearTitle', 'This is how you\'ll appear')) + '</h3>' +
        (viewerJoin ? '<p id="appear-note">You stay off camera. Your name and picture are only seen if you raise a hand and the host promotes you to the stage.</p>' : '') +
        '<div class="appear-face" id="appear-face"></div>' +
        '<div class="appear-name" id="appear-name"></div>' +
        '<input id="nm" data-agent="name-input" name="nickname" maxlength="' + GifOS.link.NAME_MAX + '" autocomplete="nickname" aria-label="Your name">' +
        '<label class="appear-file">' + __G.pure.uiText('changePic', 'Change picture') + '<input id="appear-file" type="file" accept="image/gif,image/png,image/jpeg,image/webp" hidden></label>' +
        '<p class="appear-warn" id="appear-warn">' + __G.pure.uiText('p2pUploadWarn', 'Sexually explicit and illegal images are blocked. Sharing illegal images is a crime.') + '</p>' +
        '<div class="appear-actions"><button id="nmcancel" type="button" class="appear-secondary">' + __G.pure.uiText('appearClear', 'Clear') + '</button>' +
        '<button id="nmok" data-agent="name-save" type="button" class="appear-primary">' + __G.pure.uiText('appearSave', 'Save') + '</button></div></div>';
      document.body.appendChild(bg);
      const input = bg.querySelector('#nm');
      input.value = seed;
      const face = bg.querySelector('#appear-face');
      const nameEl = bg.querySelector('#appear-name');
      const paint = () => {
        paintAppearFace(face, input.value.trim(), GifOS.store.identity().avatar);
        if (nameEl) nameEl.textContent = input.value.trim();
      };
      paint();
      input.addEventListener('input', paint);
      // A care staff device: the name is the one its organization's signed pass carries, shown and kept fixed here (the
      // pass may be read a moment after the card opens: it is filled in then).
      const passName = () => { try { return (GifOS.care && GifOS.care.myName && GifOS.care.myName()) || ''; } catch (e) { return ''; } };
      const fixName = () => {
        const n = passName(); if (!n) return false;
        input.value = n; input.readOnly = true; input.setAttribute('aria-readonly', 'true');
        if (!bg.querySelector('#appear-fixed')) { const p = document.createElement('p'); p.id = 'appear-fixed'; p.className = 'appear-warn'; p.textContent = 'Your name comes from your organization\'s pass.'; input.after(p); }
        const clr = bg.querySelector('#nmcancel'); if (clr) clr.hidden = true;
        paint();
        return true;
      };
      let unfix = null;
      if (!fixName() && GifOS.care && typeof GifOS.care.onChange === 'function') unfix = GifOS.care.onChange(() => { if (!bg.isConnected || fixName()) { if (unfix) unfix(); unfix = null; } });
      bg.querySelector('#appear-file').addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        __C.act.applyAvatarFile(file).then(() => paint());
      });
      input.focus();
      {
        const save = () => {
          if (unfix) { unfix(); unfix = null; }
          GifOS.store.setName(passName() || input.value.trim());
          try { sessionStorage.setItem('gifos_appear_ok', '1'); sessionStorage.setItem('gifos_appeared', '1'); } catch (e) {}
          bg.remove();
          try { __C.act.stale('tiles'); __C.act.sendStatus(); __C.act.pushLeaf(); } catch (e) {}
        };
        bg.querySelector('#nmok').onclick = save;
        // Clear blanks the name and the picture, then closes (qa-meet-desktop).
        bg.querySelector('#nmcancel').onclick = () => {
          if (passName()) return;   // a pass's name is not cleared here
          if (unfix) { unfix(); unfix = null; }
          input.value = '';
          try { GifOS.store.setName(''); GifOS.store.setAvatar(null); } catch (e) {}
          paint();
          try { sessionStorage.setItem('gifos_appear_ok', '1'); sessionStorage.setItem('gifos_appeared', '1'); } catch (e) {}
          bg.remove();
          try { __C.act.stale('tiles'); __C.act.sendStatus(); __C.act.pushLeaf(); } catch (e) {}
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      }
    }

    // Broadcast glance state. The status sentence still carries the detail.
    // The badge is the one word a volunteer, a late viewer, or someone on a
    // bad link can read without parsing that sentence.
    function paintLiveBadge() {
      const b = document.getElementById('livebadge');
      if (!b) return;
      if (!document.body.classList.contains('broadcast')) { b.dataset.state = ''; return; }
      const sd = statusEl.dataset || {};
      const kind = (statusEl.dataset && statusEl.dataset.kind) || '';
      const reachDown = !!(statusEl.dataset && statusEl.dataset.reach && statusEl.dataset.reach !== 'partial');
      // A viewer who is still arriving, or who is alone because the service
      // has not started, is off air. RECONNECTING is a link that dropped, a
      // door they are knocking on again, or a network that cannot get through.
      const joining = sd.why === 'joining';
      const alone = kind === 'alone';
      const linkDown = sd.link === '1' || sd.back === '1' || !!sd.why || reachDown;
      const host = __C.model.bc.bcHostStored();
      const picture = __C.model.me.myStatus() && !__C.model.me.myStatus().camOff;
      // A rebroadcast is never LIVE (Q77): the host's own, or one on the
      // stage this viewer is watching.
      // A viewer's word is the meeting's one join state (joinState): the header pill, the status line, the joining card
      // and the Stage's own line read the same answer, so the banner never says WATCHING while the page is still asking
      // to get in (live .57 /cast, Nathan 11-27). The host's lamp follows her picture and her link, as before.
      let js = '';
      try { if (!host) js = __C.model.me.joinState().state; } catch (e) { js = 'connecting'; }   // asked before the meeting has set it: not in yet
      const pre = host ? !!(__C.model.room.rbNow() && __C.model.room.rbNow().v) : (js ? js === 'watching' : (!joining && !alone)) && __C.model.bc.bcPreInRoom();
      let state, label, aria;
      if (pre) { state = 'pre'; label = 'PRERECORDED'; aria = 'Prerecorded, not live'; }
      else if (host && picture && linkDown) { state = 'reconnecting'; label = 'RECONNECTING'; aria = 'Reconnecting'; }
      else if (host && picture) { state = 'live'; label = 'LIVE'; aria = 'You are live'; }
      else if (host) { state = 'off'; label = 'OFF AIR'; aria = 'You are off air'; }
      else if (js === 'connecting') { state = 'connecting'; label = 'CONNECTING'; aria = 'Connecting'; }   // not in yet: nothing is known about the broadcast
      else if (js === 'reconnecting') { state = 'reconnecting'; label = 'RECONNECTING'; aria = 'Reconnecting'; }   // was in and lost it
      else if (js === 'watching') { state = 'watching'; label = 'WATCHING'; aria = 'You are watching'; }
      else if (js === 'refused') { state = 'off'; label = 'NOT CONNECTED'; aria = 'Not connected'; }
      else if (js) { state = 'off'; label = 'OFF AIR'; aria = 'The broadcast is off air'; }
      else if (document.body.classList.contains('bc-reconn')) { state = 'reconnecting'; label = 'RECONNECTING'; aria = 'Reconnecting'; }
      else if (joining) { state = 'connecting'; label = 'CONNECTING'; aria = 'Connecting'; }   // still on the way in: nothing is known about the broadcast yet
      else if (alone || document.body.classList.contains('bc-quiet')) { state = 'off'; label = 'OFF AIR'; aria = 'The broadcast is off air'; }
      else if (linkDown || kind === 'door') { state = 'reconnecting'; label = 'RECONNECTING'; aria = 'Reconnecting'; }
      else { state = 'watching'; label = 'WATCHING'; aria = 'You are watching'; }
      const was = b.dataset.state;
      b.dataset.state = state;
      if (was !== state) { try { paintCallState(); } catch (e) {} }   // the bottom bar's Live follows the state painted at the top
      const t = document.getElementById('livebadge-txt');
      if (t && t.textContent !== label) t.textContent = label;
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
      const pe = document.getElementById('bc-pre');
      if (pe) {
        const on = !!(pre && !host && document.querySelector('#stagefeed .rowtile'));
        if (pe.hidden === on) pe.hidden = !on;
        // Under the chip, which wraps to two lines on a narrow phone.
        const chip = on && statusEl.closest('.topchip');
        const top = chip && chip.getClientRects().length ? Math.round(chip.getBoundingClientRect().bottom + 8) + 'px' : '';
        if (pe.style.top !== top) pe.style.top = top;
      }
      paintStreamLink();
    }
    yield 155;
    // The host's stage carries the friend link. Off air it sits under the
    // title. On air it is a row above the dock, so the picture stays the stage.
    // Viewers never see it.
    function bcLinkOnStage() {
      const card = document.getElementById('bc-link');
      return !!(card && card.classList.contains('on') && window.matchMedia && window.matchMedia('(max-width: 700px), (max-height: 500px)').matches);
    }
    function paintStreamLink() {
      const card = document.getElementById('bc-link');
      if (!card) return;
      const host = __C.model.room.BROADCAST() && __C.model.bc.bcHostStored();
      const onAir = __C.model.me.myStatus() && __C.model.me.myStatus().camOff === false;
      const url = (typeof shareUrl !== 'undefined' && shareUrl && shareUrl.value) || '';
      const show = !!(host && url);
      card.classList.toggle('on', show);
      card.classList.toggle('live', show && onAir);
      // gifos.tv: the admin of a hosted room may list this broadcast (js/tv-publish.js, the dialog). Going on air and the
      // keep-alives are the Core's (js/meet-tvair.js); only a room this device listed ever talks to gifos.tv.
      if (GifOS.tvPublish) {
        try {
          GifOS.tvPublish.paint({
            show: () => !!(show && __C.model.door.amAdmin() && __C.model.door.hasAdminRoom()),
            room: () => GifOS.link.nameOfKey(__C.model.room.roomKey() || ''),
            roomKey: () => __C.model.room.roomKey(),
            sign: (what, extra) => __C.act.hostSign(what, extra).then((w) => { if (!w) throw new Error('no host key'); return w; }),
            text: (k, en) => __G.pure.uiText(k, en),
            hasPassword: () => !!(__C.model && __C.model.door && __C.model.door.hasRoomPw()),
            lang: () => __G.pure.uiLang(),
            // The kind gifos.tv shows, detected here, never asked: a prerecorded video playing (Prerecorded), an agent
            // host seat (Bot), else Live.
            kind: () => (__C.model.room.rbNow() && __C.model.room.rbNow().v ? 'pre' : (__C.model.me.myStatus() && __C.model.me.myStatus().bot ? 'bot' : 'live')),
            // What the Stage shows of the host right now: blurred or clear, and the reason a clear pick is still blurred.
            // soon: the hold ends by itself (the clear picture's first look finishes, the host's own key is adopted), so a thumbnail may wait for it.
            stagePic: () => {
              const me = __C.model.me.myStatus() || {};
              const lv = __C.model.blur.levelFor('me', false, false, 'stage') | 0;
              const why = __C.model.blur.tileBlurWhy('me', me, 'stage');
              return { blurred: lv > 0, soon: why === 'checking' || (why === 'noadmin' && !!__C.model.door.amAdmin()), why: why ? __C.model.blur.whyWords(why, 'tile') : (lv > 0 ? __G.pure.uiText('tvStageOwnBlur', 'Your own video is set to blur.') : '') };
            },
          });
        } catch (e) {}
      } else if (GifOS.after) GifOS.after(paintStreamLink);   // js/tv-publish.js still on its way: paint its button when it has run
      if (!show) return;
      const input = document.getElementById('bc-link-url');
      if (input && input.value !== url) input.value = url;
      // A phone puts the link on the off-air stage, in the camera-off card's
      // place. A wider screen keeps the card under the link: clearing it on
      // every paint there made the host's card blink on and off.
      const ident = document.getElementById('bc-ident');
      if (ident && bcLinkOnStage()) ident.classList.remove('on');
      const chip = document.querySelector('.topchip');
      const chipBottom = chip ? chip.getBoundingClientRect().bottom : 0;
      let top = Math.ceil(chipBottom + 8);
      const hands = document.getElementById('handq');
      if (hands && hands.classList.contains('on')) {
        const hr = hands.getBoundingClientRect();
        if (hr.height > 0 && hr.bottom + 8 > top) top = Math.ceil(hr.bottom + 8);
      }
      const limit = window.innerHeight;   // the floating bar overlays the card; nothing ends above it
      // A phone keeps the link under the title on air too: the band above
      // the dock is Live / Record.
      const narrow = window.matchMedia && window.matchMedia('(max-width: 700px), (max-height: 500px)').matches;
      document.documentElement.style.setProperty('--bclinktop', top + 'px');
      if (onAir && !narrow) {
        // On a wide screen the host's live card sits just under the room line (Broadcast · You are live), clear of the
        // dock: pinned to the bottom it lay under the floating bar and "Publish to GifOS.tv" could not be pressed.
        // It reads no rect of the bar; the top never moves for it.
        const air = document.getElementById('airbar');
        const ab = air && air.classList.contains('on') ? air.getBoundingClientRect().bottom : 0;
        card.style.bottom = '';
        card.style.top = Math.max(top, Math.ceil(ab + 8)) + 'px';
        card.style.maxHeight = 'none';
      } else {
        card.style.bottom = '';
        card.style.top = top + 'px';
        card.style.maxHeight = Math.max(96, Math.floor(limit - top - 8)) + 'px';
      }
    }
    yield 165;
    function paintAssistant(on) {
      const b = document.getElementById('ai-assist');
      if (b) {
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        const st = b.querySelector('.ai-sw-state');
        if (st) {
          st.setAttribute('data-t', on ? 'imAiSwOn' : 'imAiOff');
          st.textContent = on ? __G.pure.uiText('imAiSwOn', 'On') : __G.pure.uiText('imAiOff', 'Off');
        }
      }
      const note = document.getElementById('ai-assist-note');
      if (note) note.textContent = on ? __G.pure.uiText('imAiOn', 'Assistant mode is on. Your camera and microphone stay off.') : '';
    }
    yield 167;
    {
      const b = document.getElementById('ai-assist');
      if (b) b.addEventListener('click', () => __C.act.becomeAssistant(b.getAttribute('aria-checked') !== 'true'));
      let on0 = false;
      try { on0 = sessionStorage.getItem('gifos_bot') === '1'; } catch (e) {}
      if (on0) paintAssistant(true);   // a bot=1 page shows the lobby switch On
    }
    yield 216;
    function waitPaint() {
      const list = document.getElementById('waitlist');
      const btn = document.getElementById('waitbtn');
      let held = false; try { held = !!__C.model.door.holdDoor() && __C.model.door.hasAdminRoom(); } catch (e) { held = false; }   // an open room has no waiting room
      if (btn) btn.setAttribute('aria-pressed', held ? 'true' : 'false');
      // The waiting room is for admin rooms only, and only its admin works the switch. An open room has none:
      // an old stored hold paints as none here, and the core drops it at the join.
      let mayHold = false; try { mayHold = __C.model.door.hasAdminRoom() && __C.model.door.amAdmin(); } catch (e) { mayHold = false; }
      if (btn) btn.style.display = mayHold ? '' : 'none';
      document.body.classList.toggle('hold-door', held);
      if (!list) return;
      // Built anew only when somebody came, went or got a name: this runs every 2 s, and a press on Admit that spanned it lost its button.
      const key = JSON.stringify([...__C.model.door.waitQueue()]);
      if (list.key === key) return;
      list.key = key;
      list.textContent = '';
      if (!__C.model.door.waitQueue().size) { list.hidden = true; return; }
      list.hidden = false;
      const head = document.createElement('div');
      head.className = 'wait-head';
      head.textContent = __C.model.door.waitQueue().size === 1 ? '1 person waiting' : (__C.model.door.waitQueue().size + ' people waiting');
      list.appendChild(head);
      for (const [id, name] of __C.model.door.waitQueue()) {
        const row = document.createElement('div');
        row.className = 'wait-row';
        const nm = document.createElement('span');
        nm.className = 'wait-name';
        nm.textContent = name || 'Someone waiting';
        const admit = document.createElement('button');
        admit.type = 'button';
        admit.className = 'wait-admit';
        admit.textContent = 'Admit';
        admit.addEventListener('click', () => { try { __C.model.door.meetWait().admit(id); } catch (e) {} });
        const no = document.createElement('button');
        no.type = 'button';
        no.className = 'wait-no';
        no.textContent = 'Not now';
        no.addEventListener('click', () => { try { __C.model.door.meetWait().decline(id); } catch (e) {} });
        row.appendChild(nm);
        row.appendChild(admit);
        row.appendChild(no);
        list.appendChild(row);
      }
    }
    function closeMoreForWait() {
      const bar = document.querySelector('.bar');
      const toggle = document.getElementById('bartoggle');
      if (bar) bar.classList.add('collapsed');
      if (toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'More');
        toggle.title = 'More';
        const word = toggle.querySelector('.docklab');
        if (word) word.textContent = __G.pure.uiText('more', 'More');
      }
    }
    yield 225;
    function showHeldScreen() {
      __C.model.door.meetWait().waiting(true);
      const h = document.querySelector('#waitdoor h1'), p = document.querySelector('#waitdoor p');
      if (h) h.textContent = (__G.meetStatus ? __G.meetStatus.words('waitingHost', undefined, __G.pure.uiText) : '') || __G.pure.uiText('waitingForTheHost', 'Waiting for the host');
      if (p) p.textContent = __G.pure.uiText('youLlJoinWhen', 'You\u2019ll join when the host lets you in. This meeting can\u2019t see or hear you yet.');
      __C.act.sayState('waitingHost');
    }
    yield 227;
    // The waiting-room door on the page (#waitdoor and body.wait-door) follows meetWait's atWaitDoor.
    function paintWaitDoor(on) {
      const el = document.getElementById('waitdoor');
      if (el) el.hidden = !on;
      document.body.classList.toggle('wait-door', on);
    }
    yield 312;
    // Tell the room when this phone steps away (screen off / another app) —
    // the browser fires visibilitychange before it freezes us, so the last
    // thing we say is an honest "away", and the first thing back is "here".
    let stillTimer = 0;
    yield 314;
    function showStill() {
      const el = document.getElementById('still');
      if (!el) return;
      if (!__C.model.me.liveInCall()) { el.classList.remove('on'); return; }
      const word = __G.pure.uiText('stillHere', 'Still in the call');
      if (el.textContent !== word) el.textContent = word;
      el.classList.add('on');
      clearTimeout(stillTimer);
      stillTimer = setTimeout(() => { el.classList.remove('on'); }, 8000);
    }
    function paintAwayMark(t, on, word) {
      if (!t || !t.tile) return;
      t.tile.classList.toggle('away', !!on);
      let mark = t.tile.querySelector('.awaymark');
      if (!on) { if (mark) mark.remove(); return; }
      if (!mark) {
        mark = document.createElement('div');
        mark.className = 'awaymark';
        t.tile.appendChild(mark);
      }
      const w = word || __G.pure.uiText('away', 'Away');
      if (mark.textContent !== w) mark.textContent = w;
    }
    // The blur note (tileBlurWhy): a face its sender wants clear, kept soft by
    // the room, says why in a few words. CSS shows it only while the meeting
    // controls are up, never on a resting screen.
    function paintBlurWhy(t, why) {
      if (!t || !t.tile || typeof t.tile.querySelector !== 'function') return;
      let el = t.tile.querySelector(':scope > .blurwhy');
      // Only the element the selector named counts: a blur note is .blurwhy,
      // and the free-link sentence is .tpause, not the busy line.
      if (el && !/(^|\s)blurwhy(\s|$)/.test(String(el.className || ''))) el = null;
      const held = t.tile.querySelector(':scope > .tpause:not(.tpause-busy)');
      const heldOn = !!(held && /(^|\s)tpause(\s|$)/.test(String(held.className || '')) && !/(^|\s)tpause-busy(\s|$)/.test(String(held.className || '')));
      // The pause sentence fills the middle of this host (a tile, a Stage
      // view, or the stadium strip). The video is not flowing, so a blur
      // reason there would cover the sentence and explain nothing.
      if (!why || heldOn) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement('span');
        el.className = 'blurwhy';
        t.tile.appendChild(el);
      }
      const words = __C.model.blur.whyWords(why, 'tile');
      if (el.textContent !== words) el.textContent = words;
      if (el.dataset.why !== why) el.dataset.why = why;
      // "Tap to unblur" is the viewer's own button (a no-password room whose host's signed plan allows it).
      if (why === 'tap') {
        if (el.getAttribute('role') !== 'button') { el.setAttribute('role', 'button'); el.tabIndex = 0; }
        el.onclick = (e) => { e.stopPropagation(); __C.act.tapUnblur(); };
        el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); __C.act.tapUnblur(); } };
      } else if (el.getAttribute('role') === 'button') { el.removeAttribute('role'); el.removeAttribute('tabindex'); el.onclick = null; el.onkeydown = null; }
    }
    // The Stage's composite is one picture of every stager: it carries the note when every
    // face on it would be clear and the room holds them all for one reason
    // (no password, no admin here, not everyone ready, Blur guests). Two
    // reasons, or one clear face, and the faces' own tiles say it instead.
    function paintStageBlurWhy() {
      const ids = __C.model.stage.ids();
      const reasons = ids.map((pid) => (pid === __C.model.me.myId() ? __C.model.blur.tileBlurWhy('me', __C.model.me.myStatus(), 'stage') : __C.model.blur.tileBlurWhy(pid, __C.model.roster.statusOf().get(pid), 'stage')));
      const why = reasons.length && reasons.every((r) => r && r === reasons[0]) ? reasons[0] : '';
      for (const el of document.querySelectorAll('#stagefeed > .rowtile')) paintBlurWhy({ tile: el }, why);
      // The strip's own blur: the core's one Stage decision (blurLevelFor 'stage'), the same the embed applies.
      try {
        for (const sv of stagefeedEl.querySelectorAll('.rowtile video')) {
          if (sv.classList.contains('stageface')) continue;
          __C.act.sink(sv, { role: 'strip', id: 'sgs', face: { pic: 'strip' } });
        }
      } catch (e) {}
      // A stager's own Stage view (ensureStageView: one picture per person) says that person's reason.
      const views = (typeof applyComfy !== 'undefined' && applyComfy.views) || null;
      if (views) for (const [pid, el] of views) { paintBlurWhy({ tile: el }, pid === __C.model.me.myId() ? __C.model.blur.tileBlurWhy('me', __C.model.me.myStatus(), 'stage') : __C.model.blur.tileBlurWhy(pid, __C.model.roster.statusOf().get(pid), 'stage')); if (typeof ensureStageView.paintBlur === 'function') ensureStageView.paintBlur(el, pid); }
    }
    const stillBtn = document.getElementById('still');
    if (stillBtn) stillBtn.onclick = () => { stillBtn.classList.remove('on'); clearTimeout(stillTimer); };
    document.addEventListener('visibilitychange', () => {
      // the core decides a frozen page's clean re-entry on its way back (setAway: the beat clock's proof of a freeze)
      if (__C.act.away(document.hidden)) return;
      if (document.hidden) return;
      showStill();
      __C.act.stale('room');
      // Android freezes <video> elements consuming canvas-capture streams
      // while the tab is hidden — the TRACK stays live (others keep seeing
      // you) but the local display never resumes. Re-kick every tile's
      // element on return so the local view catches back up.
      function kickFrozenVideo(v, isMobile, framesNow, framesThen) {
        if (!isMobile || !v || !v.srcObject) return false;
        return !(framesThen > framesNow);
      }
      const armKick = (v) => {
        // Desktop keeps a live element. Re-attaching srcObject flashes black.
        // A phone kicks only when frames have not moved 500 ms after return.
        if (!v || !v.srcObject || !__C.model.consts.IS_MOBILE()) return;
        let q0 = 0;
        try { q0 = v.getVideoPlaybackQuality().totalVideoFrames || 0; } catch (e) { q0 = 0; }
        setTimeout(() => {
          if (document.hidden || !v.srcObject) return;
          let q1 = 0;
          try { q1 = v.getVideoPlaybackQuality().totalVideoFrames || 0; } catch (e) { q1 = 0; }
          if (!kickFrozenVideo(v, true, q0, q1)) return;
          const s = v.srcObject;
          try { v.srcObject = null; v.srcObject = s; } catch (e) {}
          const pr = v.play(); if (pr && pr.catch) pr.catch(() => {});
        }, 500);
      };
      if (__C.model.me.meTile()) armKick(__C.model.me.meTile().video);
      for (const p of __C.model.roster.peers().values()) armKick(p.video);
    });
    // ---- Picture-in-Picture: stepping out to another app must not mean
    // leaving the room — a floating overlay keeps the meeting's best face on
    // screen, the way every native call app does. Video only: audio already
    // survives backgrounding (the live mic capture keeps the audio graph
    // running). Three AUTO entry paths, best-effort each: Chrome and Edge
    // fire the MediaSession 'enterpictureinpicture' action when the user
    // leaves a tab that is capturing cam/mic (permission + site-engagement
    // gated), and that action opens the document window; iOS Safari honors
    // autoPictureInPicture on the aimed candidate; anything else gets the
    // video element's own float a moment after the hide. A hide never asks
    // for the document window itself. That call can fail to return, and the
    // tab would never finish going away. Plus one MANUAL path that works
    // wherever the API exists: the #pipbtn Float button (a tap is a gesture).
    // On Android the only unconditional AUTO path is the native
    // fullscreen-video one, hence the button. Returning to the tab
    // dismisses the float. Side-benefit: a page with an open PiP window is
    // exempt from Chrome's intensive timer throttling, so the float also
    // keeps our status heartbeat inside the 15s freshness window (see G1).
    const pipReady = (v) => !!(v && v.srcObject && v.videoWidth > 0);
    // pipManual: the float was asked for with the Float button while the tab
    // was in view. Only then may it stay up while the meeting is on screen.
    let pipManual = false;
    // pipByBrowser: when the browser's own auto-float action ran last
    // ('enterpictureinpicture' on the media session). Chrome sends it as
    // the tab leaves the tab strip, on its own channel, so it can land
    // BEFORE this page reads hidden. A float the browser asked for is the
    // browser's: Chrome closes it itself when the tab comes back (and the
    // visible branch below does too), so the visible-state settle that
    // guards the page's own late requests must never close it. Reading
    // "still visible" at that instant was the 1-in-3 on a tab switch.
    let pipByBrowser = 0;
    const pipBrowserAsked = () => !!pipByBrowser && Date.now() - pipByBrowser < 3000;
    // A hide must not call requestWindow. On some builds that call never
    // returns, so the visibility handler would never finish. Chrome and Edge
    // open the document window themselves, from the enterpictureinpicture
    // action below. This is only how long a hide waits for that action
    // before the video element's own float. The handler arms the timer and
    // returns; it does not wait.
    const PIP_AUTO_FALLBACK_MS = GifOS.timings.PIP_AUTO_FALLBACK_MS;
    // How long a return waits for the browser to close its own float (see pipReturn).
    const PIP_RETURN_WAIT_MS = GifOS.timings.PIP_RETURN_WAIT_MS;
    let pipAutoT = 0;
    // Bumped when a float is cancelled. A document window that answers after
    // that is closed instead of left over a tab the person is looking at.
    let pipEpoch = 0;
    yield 331;
    // The float's own trace (a 200-line ring, in the debug record as 'pip'):
    // every leave and return, the browser's action, each ask and its answer,
    // each close and why. Read it from Settings > Debug > Export after a few
    // real switches on the device the trouble is on.
    const pipTrace = (window.__pipTrace = window.__pipTrace || []);
    function pipNote(k, x) {
      const e = Object.assign({ t: Date.now(), k, vis: document.visibilityState, f: document.hasFocus(), up: !!(docPip || document.pictureInPictureElement) }, x || {});
      pipTrace.push(e); if (pipTrace.length > 200) pipTrace.shift();
      const tb = document.getElementById('appfloat');   // the top bar's Float reads pressed while a float is up
      if (tb) tb.setAttribute('aria-pressed', e.up ? 'true' : 'false');
    }
    const pageFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
    // A phone browser floats a full-screen page as it is when you switch
    // apps (Android Chrome, Nathan 2026-10-18). Its float shows the page, so
    // the dock and the call buttons leave it while the page is away.
    function awayFull(on) {
      const next = !!on && __C.model.consts.IS_MOBILE() && pageFull();
      if (document.body.classList.contains('away-full') === next) return;
      document.body.classList.toggle('away-full', next);
      // The header band is 0 while the browser is floating this page, so the
      // face is laid out in the float and not in the band it just hid.
      try { layout(); } catch (e) {}
    }
    yield 336;
    let pipCard = null; // { canvas, ctx, stream, track, video, sig, stop }
    // What a float ask gets when there is or is not a picture (gate2 page-unit meet-float-card).
    function pipFallback(o) {
      if (o.hasVideo) return 'video';
      if (o.docOk && (o.manual || o.byBrowser)) return 'doc';
      if (o.cardOk) return 'card';
      return 'none';
    }
    function pipCardOk() {
      try {
        return !!(document.pictureInPictureEnabled && typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function'
          && typeof HTMLCanvasElement.prototype.captureStream === 'function');
      } catch (e) { return false; }
    }
    function pipCardModel() {
      const words = { you: __G.pure.uiText('you', 'you'), on: __G.pure.uiText('micOn', 'Mic on'), off: __G.pure.uiText('micOff', 'Mic off'), more: __G.pure.uiText('more', 'more') };
      const room = String(document.title || '').replace(/\s*\u2014\s*GifOS\s*$/, '') || __G.pure.uiText('meeting', 'Meeting');
      const me = { name: String(__C.model.me.myName() || ''), you: 1, muted: __C.model.me.myStatus().muted ? 1 : 0, talk: __C.model.roster.speakingOf().get('me') ? 1 : 0 };
      const talk = [], rest = [];
      let total = 1;
      for (const pid of __C.model.roster.peers().keys()) {
        total++;
        const talking = !!__C.model.roster.speakingOf().get(pid);
        if ((talking ? talk : rest).length >= __C.model.consts.PIP_CARD_ROWS()) continue;
        const st = __C.model.roster.statusOf().get(pid) || {};
        (talking ? talk : rest).push({ name: String(__C.model.roster.displayName(pid) || ''), muted: st.muted ? 1 : 0, talk: talking ? 1 : 0 });
      }
      return { room, words, me, others: talk.concat(rest).slice(0, __C.model.consts.PIP_CARD_ROWS() - 1), total };
    }
    // The meeting card is painted by the media plane into the card's floating <video> (act.sink role 'float'): text and
    // shapes only, never a picture. The view builds what it shows and declares a new card only when the room changed.
    function pipCardPaint(force) {
      const c = pipCard; if (!c) return false;
      const m = pipCardModel();
      const sig = JSON.stringify(m);
      if (!force && sig === c.sig) return false;
      c.sig = sig;
      for (const p of [m.me].concat(m.others)) p.initial = __G.pure.nameInitial(p.name);
      m.w = __C.model.consts.PIP_CARD_W(); m.h = __C.model.consts.PIP_CARD_H(); m.rows = __C.model.consts.PIP_CARD_ROWS();
      const r = __C.act.sink(c.video, { role: 'float', id: 'card', people: m, force: true });
      return !!(r && r.ok);
    }
    function pipCardEnsure() {
      if (pipCard) return pipCard;
      if (!pipCardOk()) return null;
      const video = document.createElement('video');
      video.id = 'pipcard';
      video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
      video.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
      document.body.appendChild(video);
      pipCard = { video, sig: '', stop: null };
      if (!pipCardPaint(true)) { pipCard = null; __C.act.unsink(video); video.remove(); return null; }
      return pipCard;
    }
    // Bounded: a card that has no frame yet is waited for at most PIP_CARD_READY_MS.
    function pipCardReady(c) {
      if (c.video.readyState >= 1) return Promise.resolve(true);
      return new Promise((res) => {
        let done = false, t = 0;
        const fin = (ok) => { if (done) return; done = true; clearTimeout(t); c.video.removeEventListener('loadedmetadata', on); res(ok); };
        const on = () => fin(true);
        t = setTimeout(() => fin(c.video.readyState >= 1), __G.timings.PIP_CARD_READY_MS);
        c.video.addEventListener('loadedmetadata', on);
        if (c.track && typeof c.track.requestFrame === 'function') { try { c.track.requestFrame(); } catch (e) {} }
      });
    }
    function pipCardRun(on) {
      const c = pipCard; if (!c) return;
      if (on && !c.stop) {
        const ms = Math.round(1000 / __G.timings.PIP_CARD_FPS);
        const tick = () => { try { pipCardPaint(false); } catch (e) {} };
        c.stop = GifOS.viewKit.clock(ms, tick);
        pipCardPaint(true);
      } else if (!on && c.stop) { const s = c.stop; c.stop = null; s(); pipNote('card-stop'); }
    }
    function pipCardDrop() {
      const c = pipCard; if (!c || document.pictureInPictureElement === c.video) return;
      pipCardRun(false); pipCard = null;
      __C.act.unsink(c.video);   // the plane stops the card's picture
      try { c.video.srcObject = null; c.video.remove(); } catch (e) {}
    }
    // Asks in the caller's turn when the card already has a frame (a tap's or
    // the browser action's grant is for that turn); waits, bounded, only when not.
    async function pipCardFloat(manual, byBrowser) {
      const c = pipCardEnsure();
      if (!c) return false;
      if (document.pictureInPictureElement === c.video) { pipCardRun(true); return true; }
      pipCardPaint(true);
      pipManual = !!manual;
      pipNote('card-ask', { rs: c.video.readyState });
      if (c.video.readyState < 1 && !(await pipCardReady(c))) { pipNote('card-unready'); if (manual) pipManual = false; return false; }
      try { await c.video.requestPictureInPicture(); }
      catch (e) { pipNote('el-refused', { err: e && e.name, card: 1 }); if (manual) pipManual = false; return false; }
      pipCardRun(true);
      pipNote('card-open');
      if (!byBrowser && !document.hidden && !pipManual && !(pipAwayAt && !document.hasFocus())) exitPip('settle-visible');
      return true;
    }
    function clearPipAuto() {
      if (!pipAutoT) return;
      clearTimeout(pipAutoT);
      pipAutoT = 0;
    }
    // Hide and blur land here with neither flag. They must return without
    // calling requestWindow: that call can sit forever inside the visibility
    // handler. The document window is asked only from a tap or from the
    // browser's own action, both of which grant it in this same turn.
    async function enterPip(manual, byBrowser) {
      if (__C.model.me.noMedia()) return;   // a session with no media role (the bellman, a knock) never floats
      if (byBrowser) pipByBrowser = Date.now();
      if (manual || byBrowser) clearPipAuto();
      pipNote('enter', { manual: !!manual, browser: !!byBrowser, src: (() => { try { const R = pipPick(); return R ? (R.key === 'me' ? 'me' : 'peer') : null; } catch (e) { return '?'; } })(), kind: (() => { try { const R = pipPick(); return R ? R.t.kind : null; } catch (e) { return '?'; } })() });
      // A tile floated from that page only paints "Playing in
      // picture-in-picture" into the browser's float, and leaves the tile
      // black when you come back.
      if (!manual && __C.model.consts.IS_MOBILE() && pageFull()) return;
      if (docPip) { docPipAim(); return; }
      // The action's grant is this turn only. Ask before any await.
      if (byBrowser && docPipOk()) {
        const opened = openDocPip();
        Promise.resolve(opened).then(() => {}, () => {});
        return;
      }
      const v = pipFloatEl(pipPick());   // a source this viewer sees blurred floats blurred (the lens)
      if (v && document.pictureInPictureElement === v) return;
      if (!v) {
        // No live picture (every camera off): the document window where the
        // browser has one and this ask may open it, else the meeting card.
        // Auto-float on leaving stays quiet when neither can open.
        const plan = pipFallback({ hasVideo: false, docOk: docPipOk(), manual: !!manual, byBrowser: !!byBrowser, cardOk: pipCardOk() });
        pipNote('fallback', { plan });
        if (plan === 'doc') {
          pipManual = !!manual;
          if (await openDocPip()) {
            if (!byBrowser && !document.hidden && !pipManual && !(pipAwayAt && !document.hasFocus())) exitPip('settle-visible');
            return;
          }
          pipManual = false;
        } else if (plan === 'card' && await pipCardFloat(manual, byBrowser)) return;
        if (manual) __C.act.say((__C.model.room.BROADCAST()) ? 'Nothing on the stage to float yet.' : 'Nothing to float yet.');
        return;
      }
      if (!manual && !byBrowser) { armPipAuto(); return; }
      pipManual = !!manual;
      if (manual && docPipOk() && await openDocPip()) {
        if (!document.hidden && !pipManual && !(pipAwayAt && !document.hasFocus())) exitPip('settle-visible');
        return;
      }
      const epoch = pipEpoch;
      if (v.id === 'piplens' && v.readyState < 1 && !(await pipCardReady(pipFloatEl.lens))) { pipNote('lens-unready'); if (manual) await pipCardFloat(manual, byBrowser); return; }
      try {
        if (v.requestPictureInPicture) await v.requestPictureInPicture();
        else if (v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture')) v.webkitSetPresentationMode('picture-in-picture');
      } catch (e) { pipNote('el-refused', { err: e && e.name }); /* no gesture grace here — the browser's own auto paths still apply */ return; }
      // The request is async: a quick flip away and back runs exitPip while it
      // is still pending, and the float then opens over a visible tab with
      // nothing left to close it. Settle against the tab as it is NOW. Not
      // for a float the browser asked for: that one is the browser's to
      // close, and the page may still read visible when it opens.
      if (docPip) return;
      if (epoch !== pipEpoch || (!byBrowser && !document.hidden && !pipManual && !(pipAwayAt && !document.hasFocus()))) exitPip('settle-visible');
    }
    function armPipAuto() {
      if (pipAutoT || docPip || docPipReq || pipFloating()) return;
      pipNote('auto-arm');
      pipAutoT = setTimeout(() => { pipAutoT = 0; elementFloat(); }, PIP_AUTO_FALLBACK_MS);
    }
    async function elementFloat() {
      if (docPip || docPipReq || pipFloating()) return;
      const away = document.hidden || (!!pipAwayAt && !document.hasFocus());
      if (!away) return;
      const v = pipFloatEl(pipPick());
      if (!v || document.pictureInPictureElement === v) return;
      const epoch = pipEpoch;
      if (v.id === 'piplens' && v.readyState < 1 && !(await pipCardReady(pipFloatEl.lens))) { pipNote('lens-unready'); return; }
      pipNote('el-ask', { lens: v.id === 'piplens' });
      try {
        if (v.requestPictureInPicture) await v.requestPictureInPicture();
        else if (v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture')) v.webkitSetPresentationMode('picture-in-picture');
        else return;
      } catch (e) { pipNote('el-refused', { err: e && e.name }); return; }
      if (docPip) return;
      if (epoch !== pipEpoch || (!document.hidden && !pipManual && !(pipAwayAt && !document.hasFocus()))) exitPip('settle-visible');
    }
    const pipFloating = () => !!(docPip || document.pictureInPictureElement
      || Array.from(document.querySelectorAll('video')).some((v) => v.webkitPresentationMode === 'picture-in-picture'));
    // ---- The desktop float (Document Picture-in-Picture: Chrome, Edge). A
    // small always-on-top window with the talker or the stage, your mic and
    // Leave. It plays its OWN <video> on the same stream, so the tile in the
    // room keeps its picture, and it shows only what pipSource() allows
    // (moderation included); it never turns a camera or microphone on.
    // Phones keep the video element's float (no document float there).
    let docPip = null;
    const docPipOk = () => !__C.model.consts.IS_MOBILE() && !!(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function');
    function docPipPaint() {
      if (!docPip) return;
      const micBtn = document.getElementById('mic');
      const muted = !micBtn || micBtn.classList.contains('off');
      docPip.mic.textContent = muted ? __G.pure.uiText('unmute', 'Unmute') : __G.pure.uiText('mute', 'Mute');
      docPip.mic.classList.toggle('off', muted);
      docPip.mic.disabled = !micBtn || micBtn.disabled || micBtn.getAttribute('aria-disabled') === 'true' || micBtn.style.display === 'none';
    }
    // Re-aimed when the talker or the stage changes (the heartbeat), and when
    // a float is asked for again while one is up.
    function docPipAim() {
      if (!docPip) return;
      const R = pipPick();
      // The float plays the lens: every target is drawn there at the blur this viewer gives it, so a new target swaps
      // what the lens draws and the window itself stays (pipFloatEl).
      let f = null; try { f = R ? pipFloatEl(R) : null; } catch (e) { f = null; }
      const src = f ? f.srcObject : null;
      if (docPip.video.srcObject !== src) {
        docPip.video.srcObject = src;
        if (src) { const pr = docPip.video.play(); if (pr && pr.catch) pr.catch(() => {}); }
        if (f && f.id === 'piplens') { try { pipFloatEl(R); } catch (e) {} }   // the lens paints on now that a float shows it
      }
      docPip.name.textContent = R ? R.label : __G.pure.uiText('nothingToFloatShort', 'Nobody on screen yet');
      docPip.root.classList.toggle('empty', !src);
      docPipPaint();
    }
    // Each call asks at once, inside the caller's task: the browser allows the
    // window only there (a tap, or its own auto-float action). A request the
    // browser is still answering is shared with the next caller, so a tap and
    // the action landing together do not open two windows. A refused ask
    // settles at once and is never shared. A newer window replaces an older.
    // A window that arrives after the person has come back is closed.
    let docPipReq = null;
    function openDocPip() {
      if (docPip) return Promise.resolve(true);
      if (docPipReq) return docPipReq;
      const epoch = pipEpoch;
      let req;
      try { req = window.documentPictureInPicture.requestWindow({ width: 360, height: 250 }); } catch (e) { pipNote('doc-refused', { err: e && e.name }); return Promise.resolve(false); }
      pipNote('doc-ask');
      docPipReq = Promise.resolve(req).then((win) => {
        docPipReq = null;
        if (epoch !== pipEpoch) { try { win.close(); } catch (e) {} pipNote('doc-late'); return false; }
        pipNote('doc-open');
        return docPipOpened(win);
      }, (e) => { docPipReq = null; pipNote('doc-refused', { err: e && e.name }); return false; });
      return docPipReq;
    }
    function docPipOpened(win) {
      if (docPip && docPip.win !== win) { const w = docPip.win; docPip = null; __C.act.surface({ floatOn: false }); try { w.close(); } catch (e) {} }
      // The element float may have won the wait. One float, the document one.
      const el = document.pictureInPictureElement;
      if (el) { const pr = document.exitPictureInPicture(); if (pr && pr.catch) pr.catch(() => {}); }
      const d = win.document;
      const st = d.createElement('style');
      st.textContent = 'html,body{margin:0;height:100%;background:#0d0f14;color:#fff;font:14px system-ui,sans-serif;overflow:hidden}'
        + '.pf{position:relative;height:100%;display:flex;flex-direction:column}'
        + '.pf video{flex:1;min-height:0;width:100%;object-fit:cover;background:#000}'
        + '.pf.empty video{visibility:hidden}'
        + '.pf .nm{position:absolute;left:8px;top:8px;max-width:calc(100% - 16px);padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
        + '.pf .row{display:flex;gap:8px;padding:8px;justify-content:center;background:#171a21}'
        + '.pf button{min-height:36px;padding:0 16px;border:0;border-radius:18px;font:inherit;font-weight:600;cursor:pointer;background:#2b303b;color:#fff}'
        + '.pf button.off{background:#b3261e}.pf button.leave{background:#b3261e}.pf button:disabled{opacity:.5;cursor:default}';
      d.head.appendChild(st);
      d.title = document.title;
      const root = d.createElement('div'); root.className = 'pf';
      const video = d.createElement('video');
      video.autoplay = true; video.muted = true; video.playsInline = true; // the picture only: the voices keep playing in the meeting
      const name = d.createElement('div'); name.className = 'nm';
      const row = d.createElement('div'); row.className = 'row';
      const mic = d.createElement('button'); mic.type = 'button'; mic.id = 'pf-mic';
      const leave = d.createElement('button'); leave.type = 'button'; leave.className = 'leave'; leave.id = 'pf-leave';
      leave.textContent = __G.pure.uiText('leave', 'Leave');
      mic.onclick = () => { const b = document.getElementById('mic'); if (b && !b.disabled) micCtl.tap(); docPipPaint(); };   // no chooser: it would open in the meeting page, out of sight
      // A broadcast asks before leaving: that question is in the meeting
      // page, so the float closes to show it.
      leave.onclick = () => { const b = document.getElementById('leavebtn'); if (b) b.click(); exitPip(); };
      row.append(mic, leave);
      root.append(video, name, row);
      d.body.appendChild(root);
      const micEl = document.getElementById('mic');
      const mo = micEl ? new MutationObserver(docPipPaint) : null;
      if (mo) mo.observe(micEl, { attributes: true, attributeFilter: ['class', 'disabled', 'style'] });
      win.addEventListener('pagehide', () => {
        if (mo) mo.disconnect();
        if (docPip && docPip.win === win) { docPip = null; __C.act.surface({ floatOn: false }); pipManual = false; pipNote('doc-gone'); }
      });
      docPip = { win, root, video, name, mic };
      __C.act.surface({ floatOn: true });
      docPipAim();
      return true;
    }
    // The OS can tear the float's window down without firing leavepictureinpicture.
    // exitPictureInPicture then rejects, or finishes while this element is still
    // the picture-in-picture element, and the tile stays on the browser's
    // stand-in. Clearing that element's player drops the binding when the
    // window is already gone. Only while the tab is visible: a float the
    // person is still away in keeps its player. A refusal is recorded either
    // way; an exit that already cleared the element must not reset it.
    function pipRecover(v, refused) {
      if (document.hidden || !v || document.pictureInPictureElement !== v) return;
      let src = null; try { src = v.srcObject; } catch (e) { src = null; }
      if (!src) return;
      try { v.srcObject = null; } catch (e) {}
      try { v.load(); } catch (e) {}
      try { v.srcObject = src; } catch (e) {}
      const pr = v.play(); if (pr && pr.catch) pr.catch(() => {});
      pipNote('el-recover', { err: refused || '' });
    }
    // Coming back to the meeting. The browser closes its own float on the
    // way back and says so (leavepictureinpicture); its word goes first. An
    // exit asked at the same moment can cancel that word: Android Chrome,
    // back through the float's expand control, then never answers the exit
    // and never says the float left, and the tile stayed black with a float
    // nobody could close. The page closes the float itself only when it is
    // still up after PIP_RETURN_WAIT_MS. A document window has no such word
    // and closes at once.
    let pipReturnT = 0;
    function pipReturn(why) {
      if (pipReturnT) { clearTimeout(pipReturnT); pipReturnT = 0; }
      if (docPip || !document.pictureInPictureElement) { exitPip(why); return; }
      clearPipAuto();
      pipEpoch++;   // a float still being asked for is cancelled now, as exitPip does
      pipCardRun(false);
      pipNote('return-wait', { why });
      pipReturnT = setTimeout(() => {
        pipReturnT = 0;
        if (document.hidden || !document.pictureInPictureElement) return;
        exitPip(why + '-late');
      }, PIP_RETURN_WAIT_MS);
    }
    async function exitPip(why) {
      clearPipAuto();
      pipEpoch++;
      pipNote('exit', { why: why || '' });
      pipCardRun(false); // coming back stops the card's painting
      if (docPip) { const w = docPip.win; docPip = null; __C.act.surface({ floatOn: false }); try { w.close(); } catch (e) {} }
      const v = document.pictureInPictureElement;
      let refused = '';
      try {
        if (v) {
          try { await document.exitPictureInPicture(); }
          catch (e) { refused = (e && e.name) || 'Error'; pipNote('exit-refused', { err: refused }); }
        } else for (const el of document.querySelectorAll('video')) if (el.webkitPresentationMode === 'picture-in-picture') el.webkitSetPresentationMode('inline');
      } catch (e) {
        refused = (e && e.name) || 'Error';
        pipNote('exit-refused', { err: refused });
      }
      try { pipRecover(v, refused); } catch (e) {}
    }
    yield 363;
    // The FLOAT button: Chrome's AUTO PiP on tab-leave is chrome-gated (the
    // per-site "Automatic picture-in-picture" permission plus site-engagement
    // heuristics — a first-visit phone often gets nothing), and on Android
    // the only unconditional auto path is native fullscreen-video PiP. A TAP
    // is a user gesture, and gesture-backed requestPictureInPicture is
    // allowed everywhere the API exists: tap Float, the mini window opens,
    // then switch apps and it rides along. Hidden where no PiP API exists
    // (Firefox, some WebViews) — those only have the browser's own UI.
    (() => {
      const btn = document.getElementById('pipbtn');
      const testV = document.createElement('video');
      const capable = !!(document.pictureInPictureEnabled || typeof testV.webkitSetPresentationMode === 'function' || window.documentPictureInPicture);
      if (!capable) return;
      btn.style.display = '';
      btn.onclick = () => { if (pipFloating()) exitPip(); else enterPip(true); };
      // The top bar's Float is the same button's twin: it clicks this one, so there is one path
      // (built here, not in the page: the pages stay thin; same words and glyph as the More menu's)
      const full = document.getElementById('appfull');
      if (full && full.parentNode) {
        const top = document.createElement('button');
        top.type = 'button'; top.id = 'appfloat'; top.setAttribute('aria-pressed', 'false');
        top.title = btn.title; top.setAttribute('aria-label', btn.getAttribute('aria-label'));
        const ic = btn.querySelector('svg').cloneNode(true);
        ic.setAttribute('width', '16'); ic.setAttribute('height', '16'); ic.setAttribute('aria-hidden', 'true'); ic.style.cssText = 'flex:none;margin-right:5px';
        const word = document.createElement('span'); word.setAttribute('data-t', 'float'); word.textContent = __G.pure.uiText('float', 'Float');
        top.append(ic, word);
        top.onclick = () => { btn.click(); };
        full.parentNode.insertBefore(top, full);
      }
    })();
    // BACK KEEPS THE MEETING (Nathan, 2026-11-15: "back key should float the
    // meeting"). Android Chrome's Back walked the page history and left the
    // meeting. In a meeting a CloseWatcher (Chrome's own API for Back: no
    // history entries, so nothing piles up on a reload or a rejoin) catches it
    // and the meeting stays; Leave is the only way out. A float needs a tap on
    // Android Chrome (Back carries none: requestPictureInPicture is refused,
    // measured on a Moto), so Back opens More, where Float is one tap away. With
    // a float up Back adds nothing. The native app floats on Back itself, and a
    // desktop's Esc stays Esc: Android Chrome only. Re-armed after each Back and
    // on the heartbeat; dropped where the room's clocks stop (the meeting is
    // left), so Back then behaves as usual. Chrome spends a Back on leaving full screen first, by itself.
    let backWatch = null;
    yield 366;
    function backGuardSync() {
      let want = false;   // IS_ANDROID is declared further down: a beat before it would throw, and the float's re-aim must not
      try { want = __C.model.consts.IS_ANDROID() && __C.model.consts.IS_MOBILE() && typeof window.CloseWatcher === 'function' && !window.__gifosNativeBoot && __C.model.me.inMeetingNow(); } catch (e) {}
      if (want && !backWatch) {
        try {
          const w = new window.CloseWatcher();
          w.onclose = () => { if (backWatch === w) backWatch = null; onMeetingBack(); backGuardSync(); };
          backWatch = w;
        } catch (e) { backWatch = null; }
      } else if (!want) backGuardDrop();
    }
    function backGuardDrop() {
      if (!backWatch) return;
      const w = backWatch; backWatch = null;
      try { w.destroy(); } catch (e) {}
    }
    function onMeetingBack() {
      const up = pipFloating();
      pipNote('back', { floating: up });
      if (up || !__C.model.me.inMeetingNow()) return;
      const bar = document.querySelector('.bar'), t = document.getElementById('bartoggle');
      if (bar && t && bar.classList.contains('collapsed')) t.click();
    }
    // Safari's auto-PiP flag rides the current best candidate; re-aimed on the
    // heartbeat since who's on stage / who's talking drifts.
    let pipAimed = null;
    function pipReaim() {
      backGuardSync();
      const R = pipPick();
      { const pv = R ? (R.v || null) : null, pt = pv && pv.closest ? pv.closest('[data-peer]') : null; __C.act.surface({ pipAim: pv ? (pt ? 'peer:' + String(pt.dataset.peer).slice(0, 8) : 'comp') : null }); }
      // A picture this viewer sees blurred never floats raw: not through the browser's own float controls
      // (disablePictureInPicture), and a raw float already up whose level rose (the password went, a moderator blurred
      // it, a clear tap ended) is closed.
      try {
        for (const x of document.querySelectorAll('.tile video, #stagefeed video, #stadium video')) x.disablePictureInPicture = pipLevel({ v: x }) > 0;
        const up = document.pictureInPictureElement || Array.from(document.querySelectorAll('video')).find((x) => x.webkitPresentationMode === 'picture-in-picture');
        if (up && up.id !== 'piplens' && up.id !== 'pipcard' && pipLevel({ v: up }) > 0) exitPip('blur-rose');
      } catch (e) {}
      __C.act.sendVisPark(); // hidden-viewer dormancy re-aims with the float (and catches mates that connected while hidden)
      docPipAim();
      // No picture and no document float: keep the meeting card ready (one
      // frame on change, no clock) so the next ask can open it at once.
      let aim = null;
      try { aim = pipFloatEl(R); } catch (e) { aim = null; }   // every target aims the lens (iOS floats the aimed one by itself)
      try {
        if (aim) pipCardDrop();
        else if (__C.model.me.meTile() && !docPipOk() && pipCardEnsure()) { pipCardPaint(false); aim = pipCard.video; }
      } catch (e) {}
      if (__C.model.bc.botViewOn()) aim = null;   // the bot view draws no tile, so nothing floats by itself
      if (aim === pipAimed) return;
      try { if (pipAimed) pipAimed.autoPictureInPicture = false; } catch (e) {}
      try { if (aim) aim.autoPictureInPicture = true; } catch (e) {}
      pipAimed = aim;
    }
    yield 375;
    // A visible tab never wants a mate's main parked. Re-send the lift to
    // one mate (idempotent on the far side: no park, nothing changes).
    function reassertVisLift(pid) {
      if (document.hidden) return;
      __C.act.visLift(pid);
    }
    // A phone grid does not float on its own. Full screen can: Android floats
    // a page that holds the screen (FULL SCREEN ON THE FIRST TAP). Someone
    // who left with no float, while one was there to show, is told once where
    // Float is when they come back.
    let pipHintArmed = false, pipHintDone = false;
    const pipBtnShown = () => { const b = document.getElementById('pipbtn'); return !!b && b.style.display !== 'none'; };
    document.addEventListener('visibilitychange', () => {
      pipNote(document.hidden ? 'hidden' : 'visible');
      awayFull(document.hidden);
      if (document.hidden) {
        pipHintArmed = __C.model.consts.IS_MOBILE() && !pipHintDone && !pipFloating() && pipBtnShown() && !!(pipPick() || (pipCard && pipCardOk()));
        enterPip();
      } else {
        pipReturn('visible');
        if (pipHintArmed) {
          pipHintDone = true;
          __C.act.say(__G.pure.uiText('floatHint', 'Before you switch apps, tap More › Float.'), 9000);
        }
        pipHintArmed = false;
      }
      __C.act.sendVisPark();
    });
    document.addEventListener('fullscreenchange', () => { if (!pageFull()) awayFull(false); });
    // On a phone a float is for when you are away. A touch on the meeting
    // means you are back, and your tile must not stay black under the
    // label. Float itself (and the tile window's Float) toggles on click.
    // Not a float the person asked for with Float: Android Chrome keeps the
    // meeting tab in front under that float, and the touch on the way out
    // (reaching for the system bars, Home or another app) landed here and
    // closed it (reported 2026-11-15). That float ends like the desktop's: a
    // real return (hidden -> visible), Float again, the floated tile, or the
    // float's own close.
    document.addEventListener('pointerdown', (e) => {
      if (!__C.model.consts.IS_MOBILE()) return;
      awayFull(false);
      if (pipManual) return;
      const t = e.target;
      if (t && t.closest && t.closest('#pipbtn, #appfloat, [data-pip]')) return;
      if (document.pictureInPictureElement
        || Array.from(document.querySelectorAll('video')).some((v) => v.webkitPresentationMode === 'picture-in-picture')) exitPip();
    }, true);
    const AUTO_FS_OFF_KEY = 'gifos_autofs_off';
    let autoFsOff = (() => { try { return sessionStorage.getItem(AUTO_FS_OFF_KEY) === '1'; } catch (e) { return false; } })();
    function setAutoFsOff(on) {
      autoFsOff = !!on;
      try { if (on) sessionStorage.setItem(AUTO_FS_OFF_KEY, '1'); else sessionStorage.removeItem(AUTO_FS_OFF_KEY); } catch (e) {}
    }
    // DID THE PERSON DO THIS? A trusted event, or one Remote Control dispatched for the person's own proven phone
    // (GifOS.remoteCtl.byPerson: the one check). Never an event a page script made up.
    function byPerson(e) { return !!(e && (e.isTrusted === true || (GifOS.remoteCtl && GifOS.remoteCtl.byPerson(e)))); }
    const AUTO_FS_SKIP = '#appfull, #appfloat, #pipbtn, [data-pip], #cam, #mic, [id^="campick"], #sharebtn, a[href], input, textarea, select, [contenteditable="true"]';
    // Never under a float: the float means the person is on the way out, and
    // full screen would hide the system bars they leave by.
    function autoFsWanted() {
      if (!__C.model.consts.IS_ANDROID() || !__C.model.consts.IS_MOBILE() || autoFsOff || __C.model.apps.ROOM().solo || __C.model.me.leaving() || pageFull() || pipFloating()) return false;
      if (__C.model.me.mediaAskPending() > 0) return false;
      const FS = window.GifOS && GifOS.fullscreen;
      return !!(FS && FS.supported());
    }
    document.addEventListener('click', (e) => {
      if (!__C.model.consts.IS_ANDROID() || !__C.model.consts.IS_MOBILE()) return;
      const t = e.target;
      const fb = t && t.closest ? t.closest('#appfull') : null;
      if (fb) {
        // The quiet full screen the first tap took: this tap asks for the
        // filmstrip, and the control's own toggle must not leave. A person's
        // tap is one on the control or on its item in the header menu (the
        // menu relays the choice with click(), which is never isTrusted).
        if ((byPerson(e) || fb.__byPerson === true) && fsQuiet()) { e.preventDefault(); e.stopPropagation(); openFsView('auto'); return; }
        fsStripAsk = !pageFull() && fsStripOk();   // a deliberate full screen brings the filmstrip with it
        setAutoFsOff(pageFull()); return;   // a tap that leaves full screen turns this off; one that enters turns it back on
      }
      if (!byPerson(e) || !autoFsWanted()) return;
      if (t && t.closest && t.closest(AUTO_FS_SKIP)) return;
      fsStripAsk = false;   // the first tap takes the screen only; the filmstrip waits for a tap on Full screen
      pipNote('autofs');
      GifOS.fullscreen.enter(document.documentElement).then(() => pipNote('autofs-' + (pageFull() ? 'on' : 'refused')));
    }, true);
    // The floated element can die mid-background (a stage strip teardown pulls
    // its tile). Element gone from the doc = not a user close — re-aim at the
    // next candidate. A float the USER dismissed stays dismissed.
    document.addEventListener('leavepictureinpicture', (e) => {
      pipManual = false;
      if (pipCard && e.target === pipCard.video) pipCardRun(false);
      if (document.hidden && e.target && !e.target.isConnected) enterPip();
      // Closing the float with its ✕ PAUSES the element (Chrome), and a paused
      // live feed is a frozen or black tile back in the room. A meeting video
      // is never meant to be paused: play it again.
      else if (e.target && e.target.isConnected && e.target.paused && e.target.srcObject) {
        const pr = e.target.play(); if (pr && pr.catch) pr.catch(() => {});
      }
    }, true);
    // Any float that opens over a visible tab without the Float button — the
    // page's own request resolving late included — goes straight back. Not
    // one the browser just asked for (pipByBrowser): the browser closes
    // that one when the tab is back, and the page may still read visible as
    // it opens.
    document.addEventListener('enterpictureinpicture', () => {
      if (!document.hidden && !pipManual && pipAwayAt === 0 && !pipBrowserAsked()) exitPip('el-visible');
    }, true);
    // Switching to another window (the tab stays visible) uses the same
    // auto path as a hide: the browser's own action where it sends one,
    // otherwise the video element's float. Coming back closes it. Desktop
    // only: a phone's app switch hides the page, and
    // its blur alone means a prompt, a picker or the float's own opening.
    // A float the person asked for, or the browser asked for, is never
    // closed by a blur or a focus: only a real return closes it, which is
    // hidden -> visible (above), a touch on the meeting (a phone, above; never
    // for a Float-button float), or the browser's own close. The focus-return
    // close of a Float-button
    // float (0.9.23-0.9.25) is gone: on Android the float's own opening
    // blurs the window and gives the focus back 0.2-0.6 s later, in either
    // order against the float coming up, and that rule closed the float the
    // tap had just opened in 13 of 24 trials on two phones (tests
    // evidence/pip-0925/phones-matrix). A real trip Home hides the page, so
    // the visible return still closes the float.
    let pipAwayAt = 0, pipAwayT = 0;
    window.addEventListener('blur', () => {
      if (pipAwayT) clearTimeout(pipAwayT);
      pipAwayT = setTimeout(() => {
        pipAwayT = 0;
        if (document.hidden || document.hasFocus()) return;
        // An iframe inside the page (an app) takes focus without leaving.
        const ae = document.activeElement;
        if (ae && ae.tagName === 'IFRAME') return;
        awayFull(true);
        if (pipManual || __C.model.consts.IS_MOBILE() || __C.model.me.mediaAskPending()) { pipNote('blur-skip', { manual: pipManual, ask: __C.model.me.mediaAskPending() }); return; }
        pipAwayAt = Date.now();
        pipNote('blur-away');
        enterPip();
      }, 250);
    });
    window.addEventListener('focus', () => {
      if (pipAwayT) { clearTimeout(pipAwayT); pipAwayT = 0; }
      awayFull(false);
      if (!pipAwayAt) return;
      pipAwayAt = 0;
      if (!document.hidden && !pipManual && !pipBrowserAsked()) exitPip('focus-back');
    });
    // The tile left behind reads "Playing in picture-in-picture": tapping it
    // brings the video back into the page.
    document.addEventListener('click', (e) => {
      const v = document.pictureInPictureElement;
      if (v && e.target === v) exitPip();
    }, true);
    yield 463;
    const fmtLeft = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); },
    paintMoved = () => {   // the host made a new room for this meeting (the core proved it): where the "No host present" line stands, the way there. True when it is up
      const el = document.getElementById('admcount'), link = __C.model.door.movedLink(); if (!el) return false;
      if (!link) { if (el.dataset.moved) { delete el.dataset.moved; el.textContent = ''; el.style.display = 'none'; } return false; }
      if (el.dataset.moved !== link) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'moved-join'; b.textContent = __G.pure.uiText('movedJoin', 'Join the new room');
        b.onclick = () => __C.act.followMeetLink(__C.model.door.movedLink());
        el.textContent = __G.pure.uiText('movedLine', 'The host moved this meeting to a new room.') + ' '; el.append(b); el.dataset.moved = link;
      }
      el.style.display = '';
      return true;
    };
    function clearAdminClose() {
      const el = document.getElementById('admcount');   // the core stopped its clocks (adminCloseOff)
      if (el && !paintMoved()) el.style.display = 'none';
    }
    function tickAdminClose() {
      const el = document.getElementById('admcount'); if (!el || paintMoved()) return;
      if (!__C.model.door.admDeadline()) { el.style.display = 'none'; return; }   // nothing is counting
      const left = __C.model.door.admDeadline() - Date.now();
      // A caller waiting in someone's room (My Room, js/meet-myroom.js) reads who it waits for, not an alarm.
      let call = null; try { const st = GifOS.meetMyRoom && GifOS.meetMyRoom.live && GifOS.meetMyRoom.live.state(); call = st && st.call && st.call.state !== 'answered' ? st.call : null; } catch (e) { call = null; }
      el.textContent = call ? 'Waiting for ' + call.label + ' — this room closes in ' + fmtLeft(left) + ' unless ' + call.label + ' comes' : '🛡 No host present — this room closes in ' + fmtLeft(left);
      el.style.display = '';   // the core closes the room at the deadline (startAdminCountdown)
    }
    yield 473;
    // An update move (the core runs it: the resume note first, then this, then the media plane's reload): the words and
    // the address the page comes back at.
    function updateReload(target) {
      target = target || {};
      try { __C.act.updating(); } catch (e) {}   // the core writes the resume note (joined, a share up; never a device)
      // The update is a wait like any join: its steps carry across the reload (js/meet-progress.js flow 'update').
      let upStep = '';
      try { if (__C.act.progressStart('update')) { __C.act.progressTick(); const w = __C.model.me.progressWords(); if (w) upStep = w.head + ' '; } } catch (e) {}
      try { __C.act.say(upStep + (target.emergency ? 'An important GifOS update is out. ' : '') + 'Updating to GifOS v' + target.latest + ' — you stay in this meeting.', 0, 'note', 'progress'); } catch (e) {}
      if (target.url) { try { history.replaceState(history.state, '', target.url); } catch (e) {} }
    }
    yield 478;
    // HOME IS THE PINNED BUILD. A pinned person can be in a meeting on the live
    // release (the room rule above); the relative index.html would open THIS
    // build's Home Screen and quietly undo the pin. So Home goes to the pin.
    // Clean paths ('./', '/versions/<pin>/'): the host 308s index.html to them.
    function homeHref() { return __G.update ? __G.update.homeHref() : './'; }   // the update library's one answer (it knows the pin and the running build)
    document.querySelectorAll('a.title[href="./"], a.brand[href="./"]').forEach((a) => { a.setAttribute('href', homeHref()); });
    // The "meeting closed" screen (closeRoomNoHost).
    function showClosedDialog() {
      const cm = document.getElementById('closed-modal'); if (!cm) return;
      const link = __C.model.door.movedLink();
      if (link) {
        document.getElementById('closed-msg').textContent = __G.pure.uiText('movedLine', 'The host moved this meeting to a new room.');
        const b = document.getElementById('closed-reload'); b.textContent = __G.pure.uiText('movedJoin', 'Join the new room'); b.onclick = () => __C.act.followMeetLink(link);
      }
      cm.style.display = 'flex';
    }
    yield 483;

    // ---- FULLSCREEN VIEW with a filmstrip (standard call UX) ------------------
    // One fullscreen surface: the chosen feed big,
    // every other live feed (stage, row-mates, stadium, my preview) as
    // floating thumbs on the right (landscape) or bottom (portrait); tapping
    // a thumb swaps the big view. Pure DISPLAY layer — srcObjects are
    // borrowed, no app/mesh state is touched, and the extra thumb sinks are
    // torn down the moment the view closes.
    const fsview = document.createElement('div'); fsview.id = 'fsview';
    const fsmain = document.createElement('video'); fsmain.id = 'fsmain';
    fsmain.autoplay = true; fsmain.muted = true; fsmain.setAttribute('playsinline', ''); fsmain.setAttribute('muted', '');
    const fsstrip = document.createElement('div'); fsstrip.id = 'fsstrip';
    const fsclose = document.createElement('button'); fsclose.id = 'fsclose'; fsclose.textContent = '✕'; fsclose.title = 'Exit full screen'; fsclose.setAttribute('aria-label', 'Exit full screen');
    const fsname = document.createElement('div'); fsname.id = 'fsname';
    fsname.innerHTML = '<img class="fspic" alt=""><span class="fsinitial"></span><span class="fsnm"></span><span class="fsnote">Camera off</span>';
    fsview.appendChild(fsmain); fsview.appendChild(fsname); fsview.appendChild(fsstrip); fsview.appendChild(fsclose);
    document.body.appendChild(fsview);
    // fs*Now: the view's own copy of the screen facts it reports (act.surface fsOpen / fsInline)
    let fsSel = null, fsTick = null, fsAutoPid = null, fsOpenNow = false, fsInlineNow = false;
    // Cross-row Follow: fsAutoKey is the followed key ('peer:<pid>', or 'sd:<pid>' for a face in my Stadium); fsZoomIds the
    // far talkers the big view zooms to while it shows the Stadium, fsZoomBox their box in Stadium picture pixels.
    let fsAutoKey = null, fsZoomIds = null, fsZoomBox = null;
    yield 509;
    let fsFollow = null, fsFollowT = 0;
    yield 512;
    // What the Focus view shows, for the debug dump and the room tests.
    window.__meetFocusState = () => ({
      view: window.__meetView || 'fit', on: fsview.classList.contains('on'), inline: fsInlineNow,
      follow: fsSel === 'auto', main: fsmain.dataset.key || '', auto: fsAutoPid || '',
      strip: fsstrip.dataset.set || '', zoom: fsZoomBox ? (fsZoomIds || []).slice() : [], zbox: fsZoomBox ? fsZoomBox.slice() : null,
      far: __C.model.net.fsFarTalkers(__C.model.net.fsFarCells()),
    });
    yield 515;
    // A FACE IN THE BIG VIEW IS CROPPED A LITTLE, NEVER A LOT (Nathan 2026-11-18). A full crop to fill showed a portrait
    // phone in a landscape pane as the top of a head; a whole fit leaves wide bars when the shapes are close. The big
    // view scales a camera face so that at most FS_CROP_MAX of its picture is cut (on the side that overflows), and the
    // rest of the pane is thin bars. Shapes close enough that a full fill cuts no more than that just fill the pane.
    // Shared screens, content and the Stadium stay whole. #fsmain's box is the part shown, centred in the pane, and
    // meet.css crops inside it (cover, 50% 40%). Repainted on every refresh, a pane resize and a picture size change.
    const FS_CROP_MAX = 0.25;
    function fsCropBox(vw, vh, pw, ph, crop) {   // the shown box in pane px for a vw x vh picture, or null
      if (!(vw > 0 && vh > 0 && pw > 0 && ph > 0)) return null;
      const cover = Math.max(pw / vw, ph / vh), whole = Math.min(pw / vw, ph / vh);
      const s = Math.min(cover, whole / (1 - crop));
      const w = Math.min(pw, vw * s), h = Math.min(ph, vh * s);
      return { x: (pw - w) / 2, y: (ph - h) / 2, w, h, fill: s >= cover, shown: (w * h) / (vw * s * vh * s) };
    }
    function fsFitPaint() {
      const box = fsmain._fit === 'cover' ? fsCropBox(fsmain.videoWidth, fsmain.videoHeight, fsview.clientWidth, fsview.clientHeight, FS_CROP_MAX) : null;
      const px = (n) => n.toFixed(1) + 'px';
      const want = box ? { left: px(box.x), top: px(box.y), width: px(box.w), height: px(box.h), right: 'auto', bottom: 'auto' }
        : { left: '', top: '', width: '', height: '', right: '', bottom: '' };
      for (const k in want) if (fsmain.style[k] !== want[k]) fsmain.style[k] = want[k];
      if (box) fsmain.dataset.fit = 'cover'; else delete fsmain.dataset.fit;
      // The Stadium's names: its picture carries none (no pack burns a name), so this viewer draws each named cell's
      // name over the big view, through its fit and zoom, crisp over a blurred Stadium (viewKit.cellNamesOver).
      try { GifOS.viewKit.cellNamesOver(__C, fsview, fsmain, fsmain.dataset.key === 'sd' && !fsmain.classList.contains('dark') ? __C.model.media.stadium : null); } catch (e) {}
    }
    fsmain.addEventListener('loadedmetadata', fsFitPaint);
    fsmain.addEventListener('resize', fsFitPaint);
    yield 521;
    if (typeof ResizeObserver === 'function') new ResizeObserver(fsFitPaint).observe(fsview);
    // The big view's zoom onto Stadium cells: a CSS transform on #fsmain, the picture itself unchanged. The box of the
    // cells, padded, fills the view as far as FS_ZOOM_MAX allows, and the picture never slides off its own edge.
    const FS_ZOOM_MAX = 8, FS_ZOOM_PAD = 0.1;
    function fsZoomPaint(ids) {
      let box = null;
      const cv = __C.model.media.stadium() || {};   // the Stadium view's geometry as painted (the plane's report): w, h, cols
      const cells = ids && ids.length ? __C.model.net.fsFarCells() : null;
      if (cells && cv.w > 2 && cv.h > 2) {
        const G = Math.max(1, cv.cols | 0), cell = cv.w / G;
        for (const id of ids) {
          const j = cells.get(id); if (j == null) continue;
          const x = (j % G) * cell, y = Math.floor(j / G) * cell;
          if (!box) { box = [x, y, x + cell, y + cell]; continue; }
          box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + cell), Math.max(box[3], y + cell)];
        }
      }
      const vw = fsmain.videoWidth || (cv.w | 0), vh = fsmain.videoHeight || (cv.h | 0);
      const ew = fsmain.clientWidth, eh = fsmain.clientHeight;
      const was = fsZoomBox ? fsZoomBox.join(',') : '';
      if (!box || !vw || !vh || !ew || !eh) {
        fsZoomBox = null;
        if (fsmain.classList.contains('fszoom')) { fsmain.classList.remove('fszoom'); fsmain.style.transform = ''; }
        if (was) __C.act.trace('view', 'zoom', { ids: [] });
        try { GifOS.viewKit.cellNamesOver(__C, fsview, fsmain, fsmain.dataset.key === 'sd' && !fsmain.classList.contains('dark') ? __C.model.media.stadium : null); } catch (e) {}
        return;
      }
      const kx = vw / cv.w, ky = vh / cv.h;   // canvas px to frame px (equal unless a frame lags a resize)
      let bx = box[0] * kx, by = box[1] * ky, bw = (box[2] - box[0]) * kx, bh = (box[3] - box[1]) * ky;
      const pad = FS_ZOOM_PAD * Math.max(bw, bh);
      bx = Math.max(0, bx - pad); by = Math.max(0, by - pad); bw = Math.min(vw - bx, bw + 2 * pad); bh = Math.min(vh - by, bh + 2 * pad);
      const s0 = Math.min(ew / vw, eh / vh), ox = (ew - vw * s0) / 2, oy = (eh - vh * s0) / 2;   // object-fit: contain
      const z = Math.max(1, Math.min(FS_ZOOM_MAX, ew / (bw * s0), eh / (bh * s0)));
      const fit = (c, e, o, span) => {   // the translate on one axis: centre the box, then keep the picture over the view
        let t = e / 2 - c * z;
        const lo = o * z + t, hi = (o + span) * z + t;
        if (span * z >= e) { if (lo > 0) t -= lo; else if (hi < e) t += e - hi; }
        else t = (e - span * z) / 2 - o * z;
        return t;
      };
      const tx = fit(ox + (bx + bw / 2) * s0, ew, ox, vw * s0), ty = fit(oy + (by + bh / 2) * s0, eh, oy, vh * s0);
      fsZoomBox = [Math.round(bx), Math.round(by), Math.round(bw), Math.round(bh)];
      fsmain.classList.add('fszoom');
      const tf = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + z.toFixed(3) + ')';
      if (fsmain.style.transform !== tf) fsmain.style.transform = tf;
      if (fsZoomBox.join(',') !== was) __C.act.trace('view', 'zoom', { ids: ids.slice(), box: fsZoomBox.slice(), z: +z.toFixed(2) });
      try { GifOS.viewKit.cellNamesOver(__C, fsview, fsmain, fsmain.dataset.key === 'sd' && !fsmain.classList.contains('dark') ? __C.model.media.stadium : null); } catch (e) {}
    }
    // The grid videos stay attached while #fsview is open; body.fsopen only
    // hides their paint. busVolume, the row head's packer, selfStageStream
    // and the recorder all read those elements, so detaching them would
    // silence row-mates and darken a head's whole section.
    // FOLLOW THE SPEAKER (fsSel === 'auto'): the big view rides whoever is
    // talking. Hysteresis by memory — the last speaker HOLDS the view while
    // nobody (or the same person) talks, so two voices trading lines don't
    // strobe the screen; any explicit thumb tap pins again.
    function fsPickAuto(src) {
      // The person already on the big view keeps it while they are still
      // talking. A silent moment keeps that same person. A new talker takes
      // the view only when the holder has stopped. A dark peer is in src as
      // a name card, so a camera-off talker is picked the same way.
      const speakingKey = (key) => key.indexOf('peer:') === 0 && __C.model.roster.speakingOf().get(key.slice(5));
      const VM = window.GifOS && GifOS.meetViewMode;
      if (VM && VM.followStep) {
        // The holds (FOLLOW_ON_MS, FOLLOW_HOLD_MS, FOLLOW_GAP_MS) come from the
        // timings table: a new talker must hold the floor a moment before the
        // view moves, and whoever took it keeps it a while.
        if (!fsFollow) fsFollow = VM.followState();
        // Far faces join as 'sd:<pid>' while my Stadium is a source (CROSS-ROW FOLLOW above).
        const sd = src.find((s) => s.key === 'sd');
        const cells = sd ? __C.model.net.fsFarCells() : null;
        const far = __C.model.net.fsFarTalkers(cells);
        const keys = src.filter((s) => s.key.indexOf('peer:') === 0).map((s) => s.key);
        const near = keys.filter(speakingKey);
        if (cells) for (const id of cells.keys()) if (!__C.model.roster.isRowMate(id)) keys.push('sd:' + id);
        const talking = near.concat(far.map((id) => 'sd:' + id));
        const step = VM.followStep(fsFollow, talking, keys, Date.now());
        fsAutoKey = step.key || null;
        fsAutoPid = fsAutoKey ? fsAutoKey.slice(fsAutoKey.indexOf(':') + 1) : null;
        if (step.changed) __C.act.trace('view', 'follow', { to: fsAutoPid, key: fsAutoKey, talking: talking });
        if (fsFollowT) { clearTimeout(fsFollowT); fsFollowT = 0; }
        if (step.wakeAt) fsFollowT = setTimeout(() => { fsFollowT = 0; if (fsSel === 'auto' && fsOpenNow) fsRefresh(); }, Math.max(0, step.wakeAt - Date.now()));
      } else if (!(fsAutoPid && speakingKey('peer:' + fsAutoPid))) {
        for (const s of src) if (speakingKey(s.key)) { fsAutoPid = s.key.slice(5); break; }
        fsAutoKey = fsAutoPid ? 'peer:' + fsAutoPid : null;
      }
      fsZoomIds = null;
      if (fsAutoKey && fsAutoKey.indexOf('sd:') === 0) {
        const sd = src.find((s) => s.key === 'sd');
        if (sd) {
          // While the followed far person talks, the zoom fits every far talker; a quiet holder keeps their own tile.
          const far = __C.model.net.fsFarTalkers(__C.model.net.fsFarCells());
          fsZoomIds = far.indexOf(fsAutoPid) >= 0 ? far : [fsAutoPid];
          return sd;
        }
      }
      return (fsAutoKey && fsAutoKey.indexOf('peer:') === 0 && src.find((s) => s.key === fsAutoKey))
        || src.find((s) => s.key.indexOf('stage:') === 0) || src[0] || null;
    }
    // Follow speaker does not skip a camera-off person: that person is a
    // name card in the strip (fsSources).
    // Each source says what it carries: 'cover' is one camera face, 'contain' a shared screen, a service program or a
    // packed picture of several people. The stage is one face only while one person is on it and nobody shares.
    // The big view crops a 'cover' source by at most FS_CROP_MAX and shows a 'contain' one whole (fsFitPaint).
    function fsFeedLive(v) {
      const st = v && v.srcObject;
      const t = st && typeof st.getVideoTracks === 'function' ? st.getVideoTracks()[0] : null;
      return !!(t && t.readyState === 'live' && !t.muted);
    }
    function fsSources() {
      const out = [];
      // The content region first (content tabs, js/meet-viewmode.js content):
      // in Focus the big view can be a content item as well as a person.
      try {
        const VMc = window.GifOS && GifOS.meetViewMode && GifOS.meetViewMode.content;
        // A screen there is someone's share: it wears that share's blur, as the content pane does (ctPaintScreen).
        if (VMc && !__C.model.room.BROADCAST()) for (const it of VMc.items()) if (it.stream || it.v) out.push({ key: it.key, label: it.label || '', v: it.v || null, stream: it.stream || null, fit: 'contain', content: true, face: it.sid && !it.mine ? { id: it.sid, where: 'stage', pic: 'share' } : { pic: 'none' } });
      } catch (e) {}
      let stageFit = null;
      for (const v of stagefeedEl.querySelectorAll('.rowtile video')) {
        if (v.classList.contains('stageface')) continue;
        // The Stage strip is a hidden element now that shares show in the
        // content area, and WebKit never starts a hidden video: a live,
        // unmuted feed counts, and the view's own big video plays it.
        if (!pipReady(v) && !fsFeedLive(v)) continue;
        if (!stageFit) stageFit = (__C.model.room.BROADCAST() || __C.model.share.screenSharers().length || __C.model.stage.ids().length !== 1) ? 'contain' : 'cover';
        out.push({ key: 'stage:' + ((v.closest('.rowtile') || {}).dataset || {}).row, label: 'On stage', v, fit: stageFit, face: { pic: 'strip' } });   // the strip's one Stage decision (STAGEBLUR)
      }
      if (__C.model.room.BROADCAST()) return out;
      // Focus has every tile, camera on or off (Nathan 2026-11-18): a camera-off person is a card with their Settings
      // picture (the one their grid tile shows) or their initial, so Focus is never a black screen.
      const picOf = (pid, p) => {
        try {
          if (pid === 'me') { const a = (GifOS.store.identity() || {}).avatar; return (a && a.url) || ''; }
          return (GifOS.meetViews && GifOS.meetViews.avatarUrl && GifOS.meetViews.avatarUrl(__C.model.roster.statusOf().get(pid), p)) || '';
        } catch (e) { return ''; }
      };
      for (const [pid, p] of __C.model.roster.peers()) {
        // Every peer the grid shows is listed, and only those (applyComfy's own rule for a tile that takes a slot): a
        // live link the grid hides (a held seat, an uplink or backup pair in another row) is no Focus card.
        const onGrid = !!(p && p.tile && !p.headless && !p.held && p.tile.parentNode && !(p.tile.style && p.tile.style.display === 'none'));
        if (!onGrid) continue;
        // A dark one (camera off, admin video-off, blocked share, or no ready
        // picture) is a name card: v stays null so the raw frames are never
        // painted. Its picture wears the same blur as the tile's avatar. A live
        // peer still carries the receiver blur level.
        const label = __C.model.roster.displayName(pid);
        const blocked = __C.model.blur.forcedCamOff(pid) || (__C.model.share.shareBlocked(pid));
        const dark = !pipReady(p.video) || __G.pure.seatDark(__C.model.roster.statusOf().get(pid)) || blocked;
        if (dark) out.push({ key: 'peer:' + pid, label: label, v: null, dark: true, pic: picOf(pid, p), face: { id: pid, where: 'row', pic: 'avatar' } });
        else out.push({ key: 'peer:' + pid, label: label, v: p.video, face: { id: pid, where: 'row', pic: 'cam' }, fit: __C.model.share.sharingScreen(pid) ? 'contain' : 'cover' });
      }
      const sd = stadiumEl.querySelector('[data-row="sd"] video');
      if (pipReady(sd)) out.push({ key: 'sd', label: __G.pure.uiText('setStadium', 'The stadium'), v: sd, fit: 'contain', face: { pic: 'stadium' } });
      // My tile shows my screen only when I share from the Stage; a share from the Row keeps my camera there.
      // With my camera off it is my card (my picture, or my initial).
      if (__C.model.me.meTile()) {
        const you = __G.pure.uiText('lobPreviewName', 'You');
        if (!__G.pure.seatDark(__C.model.me.myStatus()) && pipReady(__C.model.me.meTile().video)) out.push({ key: 'me', label: you, v: __C.model.me.meTile().video, face: { id: 'me', where: 'row', pic: 'cam' }, fit: (__C.model.me.myStatus().scr && !__C.model.share.shareOnlyStage('me')) ? 'contain' : 'cover' });
        else out.push({ key: 'me', label: you, v: null, dark: true, pic: picOf('me'), face: { id: 'me', where: 'row', pic: 'avatar' }, initial: (() => { try { return __G.pure.nameInitial(__C.model.me.myName()); } catch (e) { return ''; } })() });
      }
      return out;
    }
    function fsPaintSel() { for (const th of fsstrip.children) th.classList.toggle('sel', th.dataset.key === fsSel); }
    function fsRefresh() {
      const src = fsSources();
      // Read the live stream every refresh, so a renegotiated feed follows.
      // One visible sink per feed: #fsmain or a thumb, never both. A dark
      // source has no stream, even if its grid <video> still holds frames.
      for (const s of src) s.stream = s.dark ? null : (s.content && s.stream ? s.stream : (s.v ? s.v.srcObject : null));
      const main = fsSel === 'auto' ? fsPickAuto(src) : (src.find((s) => s.key === fsSel) || src[0] || null);
      const showName = (on, label) => {
        const nameEl = (typeof document !== 'undefined' && typeof document.getElementById === 'function') ? document.getElementById('fsname') : null;
        if (!nameEl) return;
        nameEl.classList.toggle('on', !!on);
        const letter = nameEl.querySelector('.fsinitial');
        const nm = nameEl.querySelector('.fsnm');
        if (!on) { if (letter) letter.textContent = ''; if (nm) nm.textContent = ''; return; }
        const text = label || '';
        const ch = Array.from(String(text))[0];
        if (letter) letter.textContent = ch ? ch.toUpperCase() : '\u2022';
        if (nm) nm.textContent = text;
      };
      const broadcastFs = __C.model.room.BROADCAST();
      // A service stage with the camera off wears its card (#bc-ident:
      // picture or initial, name, Camera off). Full screen shows that card,
      // not the black frame under it.
      const ident = broadcastFs ? document.getElementById('bc-ident') : null;
      const identOn = !!(ident && ident.classList.contains('on'));
      const identCard = () => {
        if (fsmain.srcObject) fsmain.srcObject = null;
        fsmain.classList.add('dark');
        __C.act.sink(fsmain, { role: 'fs', id: 'main', face: { pic: 'none' } });
        showName(true, (document.getElementById('bc-ident-name') || {}).textContent || '');
        const img = document.getElementById('bc-ident-img');
        const pic = fsname.querySelector('.fspic');
        const url = ident.classList.contains('pic') && img ? img.getAttribute('src') : '';
        if (pic) {
          if (url) { if (pic.getAttribute('src') !== url) pic.setAttribute('src', url); } else pic.removeAttribute('src');
          const fid = url && img ? img.dataset.face || '' : '';   // the card's subject: its blur comes with it
          __C.act.sink(pic, { role: 'fs', id: 'pic', face: fid ? { id: fid, where: 'row', pic: 'avatar' } : { pic: 'none' } });
        }
        fsname.classList.add('ident');
        fsname.classList.toggle('pic', !!url);
      };
      fsname.classList.remove('ident', 'pic');
      if (main) {
        if (fsSel !== 'auto') fsSel = main.key; // a pin re-anchors; auto stays auto
        if (identOn) identCard();
        else if (main.content) {
          // The content area is drawn over the big view (contentPlace).
          if (fsmain.srcObject) fsmain.srcObject = null;
          fsmain._from = null;
          fsmain.classList.remove('dark');
          __C.act.sink(fsmain, { role: 'fs', id: 'main', face: { pic: 'none' } });
          showName(false);
        } else if (main.dark) {
          if (fsmain.srcObject) fsmain.srcObject = null;
          fsmain.classList.add('dark');
          __C.act.sink(fsmain, { role: 'fs', id: 'main', face: { pic: 'none' } });
          showName(true, main.label);
          if (main.initial) { const letter = fsname.querySelector('.fsinitial'); if (letter) letter.textContent = main.initial; }
          // A camera-off card shows the person's picture when they set one (its blur is the tile avatar's).
          const pic = fsname.querySelector('.fspic');
          if (pic) {
            if (main.pic) { if (pic.getAttribute('src') !== main.pic) pic.setAttribute('src', main.pic); } else pic.removeAttribute('src');
            __C.act.sink(pic, { role: 'fs', id: 'pic', face: main.pic ? main.face : { pic: 'none' } });
          }
          fsname.classList.toggle('pic', !!main.pic);
        } else {
          const st = main.stream;
          // The view borrows the tile's stream. A <video> that never started
          // on its bind (WebKit leaves one on a canvas stream now and then)
          // is bound again with a fresh wrapper of the same tracks, once its
          // tile shows frames (or its feed is live: a hidden Stage strip never
          // starts in WebKit) and it has had a moment, at most every refresh.
          const unstarted = !!(st && fsmain._from === st && fsmain.srcObject && !fsmain.videoWidth && main.v && (main.v.videoWidth > 0 || fsFeedLive(main.v))
            && Date.now() - (fsmain._boundAt || 0) >= 1500 && typeof st.getVideoTracks === 'function');
          if (fsmain._from !== st || !fsmain.srcObject || unstarted) {
            fsmain._from = st; fsmain._boundAt = Date.now();
            fsmain.srcObject = unstarted ? new MediaStream(st.getVideoTracks()) : st;
            const pr = fsmain.play(); if (pr && pr.catch) pr.catch(() => {});
          }
          fsmain.classList.remove('dark');
          __C.act.sink(fsmain, { role: 'fs', id: 'main', face: main.face });
          showName(false);
        }
        fsmain.dataset.key = main.key;
        // A face is cropped by at most FS_CROP_MAX, the rest bars (fsFitPaint); anything else shows whole.
        fsmain._fit = main.fit === 'cover' ? 'cover' : null;
        fsFitPaint();
        fsZoomPaint(fsSel === 'auto' && main.key === 'sd' ? fsZoomIds : null);
      } else {
        fsZoomPaint(null);
        fsmain.srcObject = null; fsmain.dataset.key = ''; fsmain.classList.remove('dark'); __C.act.sink(fsmain, { role: 'fs', id: 'main', face: { pic: 'none' } }); fsmain._fit = null; fsFitPaint();
        if (identOn) identCard();
        else if (broadcastFs) {
          const lineEl = document.getElementById('bc-stage-line');
          showName(true, (lineEl && lineEl.textContent) || 'The stage is clear.');
          const letter = fsname.querySelector('.fsinitial');
          if (letter) letter.textContent = '';
        } else showName(false);
      }
      // Thumbs are kept BY KEY: a refresh moves and updates a playing thumb
      // and never tears one down while its feed stays. The big feed is not
      // also a thumb (one live sink per feed), and every thumb is a keyboard
      // button with a name a screen reader can say.
      const thumbs = src.filter((s) => !main || s.key !== main.key);
      const have = new Map();
      for (const th of Array.from(fsstrip.children)) have.set(th.dataset.key, th);
      const asButton = (el, label, act) => {
        el.setAttribute('role', 'button'); el.tabIndex = 0;
        if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
        el.onclick = act;
        el.onkeydown = (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); act(); };
      };
      let auto = have.get('auto');
      if (!broadcastFs && !auto) {
        auto = document.createElement('div');
        auto.className = 'fsthumb fsauto'; auto.dataset.key = 'auto';
        auto.innerHTML = '<span class="fsautoglyph"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M17 6.5c1 .9 1.5 2 1.5 3.2s-.5 2.3-1.5 3.2M19.5 4c1.7 1.5 2.5 3.5 2.5 5.7s-.8 4.2-2.5 5.7"/></svg></span><span class="fslbl">' + __G.pure.uiText('viewFollow', 'Follow the speaker') + '</span>';
        asButton(auto, __G.pure.uiText('viewFollow', 'Follow the speaker'), () => { fsSel = 'auto'; fsAutoPid = null; fsAutoKey = null; fsFollow = null; fsRefresh(); fsFollowChanged(); });
      }
      const keep = new Set(broadcastFs ? [] : ['auto']);
      const place = (th, pos) => { if (fsstrip.children[pos] !== th) fsstrip.insertBefore(th, fsstrip.children[pos] || null); };
      let pos = 0;
      if (!broadcastFs && auto) { place(auto, 0); pos = 1; }
      for (const s of thumbs) {
        keep.add(s.key);
        let th = have.get(s.key);
        let tv;
        const paintThumbCard = (el) => {
          el.classList.toggle('dark', !!s.dark);
          let ini = el.querySelector('.fsinitial');
          if (!ini) { ini = document.createElement('span'); ini.className = 'fsinitial'; el.appendChild(ini); }
          if (s.dark) {
            const ch = s.initial || Array.from(String(s.label || ''))[0];
            ini.textContent = ch ? ch.toUpperCase() : '\u2022';
          }
          // a camera-off card with a picture shows the picture (blurred like the tile's avatar)
          let pic = el.querySelector('.fspic');
          const url = s.dark ? (s.pic || '') : '';
          if (url && !pic) { pic = document.createElement('img'); pic.className = 'fspic'; pic.setAttribute('alt', ''); el.appendChild(pic); }
          if (pic) {
            if (url) { if (pic.getAttribute('src') !== url) pic.setAttribute('src', url); } else pic.removeAttribute('src');
            __C.act.sink(pic, { role: 'fs', id: 'thumbpic:' + s.key, face: url ? s.face : { pic: 'none' } });
          }
          el.classList.toggle('pic', !!url);
        };
        if (!th) {
          th = document.createElement('div'); th.className = 'fsthumb'; th.dataset.key = s.key;
          tv = document.createElement('video'); tv.autoplay = true; tv.muted = true; tv.setAttribute('playsinline', ''); tv.setAttribute('muted', '');
          tv.srcObject = s.stream; if (s.stream) { const pr = tv.play(); if (pr && pr.catch) pr.catch(() => {}); }
          __C.act.sink(tv, { role: 'fs', id: 'thumb:' + s.key, face: s.dark ? { pic: 'none' } : s.face });
          const lb = document.createElement('span'); lb.className = 'fslbl'; lb.textContent = s.label;
          th.appendChild(tv); th.appendChild(lb);
          paintThumbCard(th);
        } else {
          // the same feed — re-borrow in place (a renegotiated stream swaps
          // identity) and follow its blur level and name. A dark card keeps
          // the node and drops the stream.
          tv = th.querySelector('video');
          if (tv && tv.srcObject !== s.stream) {
            tv.srcObject = s.stream;
            if (s.stream) { const pr = tv.play(); if (pr && pr.catch) pr.catch(() => {}); }
          }
          if (tv) __C.act.sink(tv, { role: 'fs', id: 'thumb:' + s.key, face: s.dark ? { pic: 'none' } : s.face });
          const lb = th.querySelector('.fslbl');
          if (lb && lb.textContent !== s.label) lb.textContent = s.label;
          paintThumbCard(th);
        }
        const key = s.key;
        asButton(th, s.label || 'Show this feed', () => { fsSel = key; fsRefresh(); fsFollowChanged(); });
        place(th, pos);
        pos++;
      }
      for (const [k, th] of have) {
        if (keep.has(k)) continue;
        const tv = th.querySelector('video'), tp = th.querySelector('.fspic');
        if (tv) { tv.srcObject = null; __C.act.unsink(tv); }
        if (tp) __C.act.unsink(tp);
        th.remove();
      }
      fsstrip.dataset.set = thumbs.map((s) => s.key).join('|');
      fsPaintSel();
      try { ctFocusSync(); } catch (e) {}
    }
    function fsRefreshIfOpen() {
      if (fsview.classList.contains('on')) fsRefresh();
    }
    yield 531;
    let fsOwnExit = false; // an exit closeFsView asked for is on its way
    let fsFull = false; // the view was the full-screen element at the last change
    let fsAskAt = 0; // when the view last asked the browser for full screen
    let fsOverlay = false; // the filmstrip is painted inside a document that already holds the screen
    let fsStripAsk = false; // a tap on Full screen asked for the document; the filmstrip opens when it lands
    // A phone meeting's full screen shows the filmstrip over the meeting, so
    // leaving the app can float it. An app or a broadcast keeps its own
    // picture.
    function fsStripOk() {
      return __C.model.consts.IS_MOBILE() && !document.body.classList.contains('has-app') && !__C.model.room.BROADCAST();
    }
    // Android's first tap takes the screen with no filmstrip. Full screen
    // then offers the filmstrip, and the filmstrip's close leaves.
    function fsQuiet() {
      return __C.model.consts.IS_ANDROID() && fsStripOk() && pageFull() && !fsview.classList.contains('on');
    }
    // A tap on a thumb pins a person and the Follow chip follows again: the
    // view picker's switch shows the same choice.
    function fsFollowTalk() { if (fsSel === 'auto') fsRefresh(); }   // the core heard a new voice
    function fsFollowChanged() {
      if (!fsInlineNow) return;
      const on = fsSel === 'auto';
      try { if (window.GifOS && GifOS.meetViewMode) GifOS.meetViewMode.saveFollow(localStorage, on); } catch (e) {}
      if (typeof window.__meetPaintView === 'function') window.__meetPaintView();
    }
    function openFsView(key, inline) {
      fsSel = key || null;
      fsFollow = null;
      fsInlineNow = !!inline; __C.act.surface({ fsInline: fsInlineNow });
      document.body.classList.toggle('view-focus', fsInlineNow);
      fsview.classList.add('on'); fsOpenNow = true; __C.act.surface({ fsOpen: fsOpenNow });
      document.body.classList.add('fsopen');
      fsRefresh();
      if (!fsTick) fsTick = setInterval(fsRefresh, 2000);
      // The document already holds the screen on a phone. Asking again would
      // put this view in the top layer and bury every sheet. The Focus view
      // never asks: it is a view of the meeting, under its controls.
      const own = !document.fullscreenElement && !fsInlineNow;
      fsOverlay = !own && !fsInlineNow;
      if (own && fsview.requestFullscreen) {
        fsAskAt = Date.now();
        fsview.requestFullscreen().catch(() => {});
      } else fsAskAt = 0;
      try { fsclose.focus(); } catch (e) {} // the keyboard goes where the picture is
      paintInPageFull();
    }
    function closeFsView(fromPicker) {
      if (fsTick) { clearInterval(fsTick); fsTick = null; }
      if (fsFollowT) { clearTimeout(fsFollowT); fsFollowT = 0; }
      fsFollow = null;
      fsZoomIds = null; fsZoomPaint(null);
      const wasInline = fsInlineNow;
      fsInlineNow = false; __C.act.surface({ fsInline: fsInlineNow });
      document.body.classList.remove('view-focus');
      // Something other than the view picker closed the Focus view (the
      // in-page Full screen toggle): the meeting goes back to the last view.
      if (wasInline && !fromPicker && typeof window.__meetLeaveFocus === 'function') { try { window.__meetLeaveFocus(); } catch (e) {} }
      fsview.classList.remove('on'); fsOpenNow = false; __C.act.surface({ fsOpen: fsOpenNow });
      try { ctFocusSync(); } catch (e) {}
      document.body.classList.remove('fsopen');
      fsmain.srcObject = null;
      fsmain.classList.remove('dark');
      fsmain._fit = null; fsFitPaint();
      fsname.classList.remove('on', 'ident', 'pic');
      for (const tv of fsstrip.querySelectorAll('video')) tv.srcObject = null; // no leftover sinks — decode work ends with the view
      fsstrip.textContent = ''; fsstrip.dataset.set = '';
      // Back to the controls. While the view is still the full-screen
      // element the rest of the page is inert, so focus moves once the exit
      // lands.
      const lost = !document.activeElement || document.activeElement === document.body || fsview.contains(document.activeElement);
      const refocus = () => {
        if (!lost) return;
        const back = document.getElementById('bartoggle');
        if (back && back.offsetParent !== null) try { back.focus(); } catch (e) {}
      };
      const overlay = fsOverlay;
      fsOverlay = false;
      if (document.fullscreenElement === fsview) { fsOwnExit = true; document.exitFullscreen().then(refocus, () => { fsOwnExit = false; refocus(); }); }
      else if (overlay && document.fullscreenElement === document.documentElement) {
        if (__C.model.consts.IS_ANDROID()) setAutoFsOff(true);   // leaving here is the person's choice, as with the Full screen button
        fsOwnExit = true; document.exitFullscreen().then(refocus, () => { fsOwnExit = false; refocus(); });
      }
      else refocus();
      paintInPageFull();
    }
    // iPhone Safari has no element fullscreen. The OS header button opens this
    // in-page view there; paintInPageFull is a no-op until that path arms it.
    function paintInPageFull() {
      const fb = document.getElementById('appfull');
      if (!fb || fb.dataset.fsMode !== 'inpage') return;
      const on = fsview.classList.contains('on');
      const word = on ? __G.pure.uiText('leaveFullScreen', 'Leave full screen') : __G.pure.uiText('fullScreen', 'Full screen');
      if (window.GifOS && GifOS.fullscreen && GifOS.fullscreen.glyph) fb.innerHTML = GifOS.fullscreen.glyph(on);
      fb.title = word;
      fb.setAttribute('aria-label', word);
      fb.setAttribute('aria-pressed', on ? 'true' : 'false');
      fb.classList.toggle('on', on);
    }
    fsclose.onclick = () => closeFsView();
    // Only the browser's own exit (its Escape, a swipe) closes the view
    // here. The exit closeFsView asked for can land after F opened the view
    // again, and used to close it a moment later. A full screen that lands
    // after the view closed (F twice, quickly) is let go at once, or the
    // page sat in full screen with nothing on it. Firefox fires the change
    // twice per exit, so only a real change of state counts.
    document.addEventListener('fullscreenchange', () => {
      const el = document.fullscreenElement;
      if (el === fsview) {
        if (fsFull) return;
        fsFull = true;
        if (!fsview.classList.contains('on')) { fsOwnExit = true; document.exitFullscreen().catch(() => {}); }
        return;
      }
      if (!el && !fsFull && fsAskAt && Date.now() - fsAskAt < 1000 && fsview.classList.contains('on') && fsview.requestFullscreen) {
        // Firefox drops a request made while its last exit was still
        // finishing; ask once more while the key press still counts.
        fsAskAt = 0;
        fsview.requestFullscreen().catch(() => {});
        return;
      }
      if (el === document.documentElement && fsStripAsk) {
        fsStripAsk = false;
        if (!fsview.classList.contains('on')) openFsView('auto');
        return;
      }
      if (!el) fsStripAsk = false;
      if (!el && fsOverlay && fsview.classList.contains('on')) {
        closeFsView();
        return;
      }
      if (!el && fsOwnExit && !fsFull) { fsOwnExit = false; return; }
      if (el || !fsFull) return;
      fsFull = false;
      if (fsOwnExit) { fsOwnExit = false; return; }
      if (fsview.classList.contains('on')) closeFsView();
    });
    document.addEventListener('fullscreenerror', () => { fsStripAsk = false; });
    // Keep the letter as text. A fake avatar from a unit test has no querySelector;
    // setting textContent there is the whole job. A live tile may already hold an <img>.
    function setTileLetter(avatar, letter) {
      if (!avatar) return;
      if (typeof avatar.querySelector !== 'function') { avatar.textContent = letter; return; }
      const img = avatar.querySelector('img.avatar-img');
      if (!img) { avatar.textContent = letter; return; }
      const drop = [];
      for (let i = 0; i < avatar.childNodes.length; i++) if (avatar.childNodes[i].nodeType === 3) drop.push(avatar.childNodes[i]);
      drop.forEach((n) => n.remove());
      avatar.insertBefore(document.createTextNode(letter), avatar.firstChild);
    }
    // A seat's tile parts by id (the core says ids; the tile is the view's): mine, or the peer's record.
    function tileOf(id) { return id === 'me' ? __C.model.me.meTile() : __C.model.roster.peers().get(id); }
    function tileLetter(id, letter) { const t = tileOf(id); if (t && t.avatar) setTileLetter(t.avatar, letter); }
    function paintModbar(id) { const t = tileOf(id); if (t && t.modbar) paintModbarButtons(t.modbar, id); }
    function paintAvatarImg(avatar, url, hash, note) {
      if (!avatar || typeof avatar.querySelector !== 'function') return;
      // the Open window's copy of this picture follows its level (a host's Blur while the window is open); before the
      // window code has run nothing is open (the catch)
      try { if (tileWin.el && !tileWin.el.classList.contains('me') && tileWin.el.querySelector('.avatar') === avatar) { const f = document.querySelector('#tilewin .tw-face-av'), id = twIdOf(tileWin.el); if (f && id) __C.act.sink(f, { role: 'tw', id: 'face', face: { id, where: 'row', pic: 'avatar' }, kind: 'pic' }); } } catch (e) {}
      let img = avatar.querySelector('img.avatar-img');
      if (!url) {
        if (img) img.remove();
        avatar.classList.remove('has-img');
        return;
      }
      if (!img) {
        img = document.createElement('img');
        img.className = 'avatar-img';
        img.alt = '';
        avatar.appendChild(img);
      }
      if (img.getAttribute('data-hash') !== (hash || '')) {
        img.src = url;
        img.setAttribute('data-hash', hash || '');
      }
      if (note) { img.title = note; img.setAttribute('data-blocked', '1'); } else { img.removeAttribute('title'); img.removeAttribute('data-blocked'); }
      avatar.classList.add('has-img');
    }
    yield 552;
    // A host's per-person controls say "for all" (hostWords, below).
    const MODBAR_HTML = '<button data-mod="mute" aria-label="Mute for all">Mute for all</button><button data-mod="blur" aria-label="Blur for all">Blur for all</button>'
      + '<button class="grantbtn" data-mod="app" title="Let this person run and lead apps in your room" aria-label="Allow apps & stage">Allow apps & stage</button>'
      + '<button class="grantbtn" data-mod="share" title="Let this person share their screen" aria-label="Allow screen share">Allow screen share</button>'
      + '<button class="banbtn" data-adm="ban" title="Ban this person from the room" aria-label="Ban this person">Ban</button>';
    function wireModbar(modbar, id) {
      modbar.addEventListener('click', (e) => {
        const t = e.target && e.target.closest ? e.target.closest('button') : e.target;
        if (!t || !modbar.contains(t)) return;
        if (t.dataset.adm === 'demote') {
          e.stopPropagation();
          __C.act.stageDemote(id);
          return;
        }
        if (t.dataset.adm === 'ban') {
          e.stopPropagation();
          __C.act.pwBan(id);
          return;
        }
        const f = t.dataset.mod;
        if (!f) return;
        e.stopPropagation();
        const cur = __C.model.door.modOf(id)[f];
        __C.act.moderate(id, f, !(cur && cur.on));
        try { paintStageMod(); } catch (err) {}
      });
    }
    function paintModbarButtons(modbar, id) {
      if (!modbar || !modbar.children || modbar.children.length < 2) return;
      let mod;
      try { mod = __C.model.door.modOf(id); } catch (e) { return; }
      const gMute = mod.mute && mod.mute.on, gBlur = mod.blur && mod.blur.on;
      const appOn = !!(mod.app && mod.app.on);
      const st = __C.model.roster.statusOf().get(id) || {};
      const muteLabel = __G.pure.hostWords('mute', gMute);
      const blurLabel = __G.pure.hostWords('blur', gBlur);
      modbar.children[0].textContent = muteLabel; modbar.children[0].setAttribute('aria-label', muteLabel);
      // Already muted by their own hand (their announced status): nothing
      // to mute. Muted for everyone, it stays, as the way to lift it.
      modbar.children[0].hidden = !gMute && !!st.muted;
      modbar.children[1].textContent = blurLabel; modbar.children[1].setAttribute('aria-label', blurLabel);
      // Already soft (their own blur, or no password yet): nothing to blur.
      modbar.children[1].hidden = !__C.model.blur.offer(id);
      if (modbar.children[2]) {
        const appLabel = appOn ? 'Revoke apps & stage' : 'Allow apps & stage';
        modbar.children[2].textContent = appLabel;
        modbar.children[2].setAttribute('aria-label', appLabel);
      }
      for (const b of modbar.children) {
        if (!b.getAttribute || b.getAttribute('data-mod') !== 'share') continue;
        const shareOn = !!(mod.share && mod.share.on);
        const shareLabel = shareOn ? 'Revoke screen share' : 'Allow screen share';
        b.textContent = shareLabel;
        b.setAttribute('aria-label', shareLabel);
      }
    }
    yield 560;
    function paintStageMod() {
      const el = document.getElementById('stagemod');
      if (!el) return;
      const broadcast = __C.model.room.BROADCAST();
      const host = broadcast && ((__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin'));
      const blocked = document.body.classList.contains('admroom') && document.body.classList.contains('notadmin');
      const ids = (!broadcast || !host || blocked) ? [] : __C.model.stage.stageModList();
      if (!ids.length) {
        el.classList.remove('on');
        el.hidden = true;
        for (const card of el.querySelectorAll('.stagecard')) card.remove();
        return;
      }
      el.hidden = false;
      el.classList.add('on');
      if (!el.querySelector('.stagekicker')) {
        const k = document.createElement('span');
        k.className = 'stagekicker';
        k.textContent = 'On stage';
        el.appendChild(k);
      }
      const keep = new Set(ids);
      for (const card of el.querySelectorAll('.stagecard')) if (!keep.has(card.dataset.peer)) card.remove();
      for (const id of ids) {
        let card = null;
        for (const c of el.querySelectorAll('.stagecard')) if (c.dataset.peer === id) card = c;
        if (!card) {
          card = document.createElement('div');
          card.className = 'stagecard';
          card.dataset.peer = id;
          card.tabIndex = 0;
          card.setAttribute('role', 'group');
          const name = document.createElement('span');
          name.className = 'stagename';
          const bar = document.createElement('div');
          bar.className = 'modbar';
          bar.innerHTML = MODBAR_HTML;
          if (broadcast) {
            const demote = document.createElement('button');
            demote.type = 'button';
            demote.dataset.adm = 'demote';
            demote.textContent = 'Demote';
            demote.setAttribute('aria-label', 'Send back to watching');
            bar.appendChild(demote);
          }
          wireModbar(bar, id);
          card.appendChild(name);
          card.appendChild(bar);
          el.appendChild(card);
        }
        const nm = __C.model.roster.rosterNames()[id] || (__C.model.roster.peers().get(id) || {}).name || 'Guest';
        const nameEl = card.querySelector('.stagename');
        if (nameEl && nameEl.textContent !== nm) nameEl.textContent = nm;
        const aria = nm + '. Guest controls.';
        if (card.getAttribute('aria-label') !== aria) card.setAttribute('aria-label', aria);
        paintModbarButtons(card.querySelector('.modbar'), id);
      }
    }
    yield 562;
    function paintRaisedHands() {
      const el = document.getElementById('handraise');
      if (!el) return;
      const broadcast = __C.model.room.BROADCAST();
      const host = broadcast && ((__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin'));
      const watching = document.body.classList.contains('bc-watching');
      const rows = (!broadcast || !host || watching) ? [] : __C.model.hands.rows();
      if (!rows.length) {
        el.classList.remove('on');
        el.hidden = true;
        for (const row of el.querySelectorAll('.raiserow')) row.remove();
        return;
      }
      el.hidden = false;
      el.classList.add('on');
      if (!el.querySelector('.raisekicker')) {
        const k = document.createElement('span');
        k.className = 'raisekicker';
        k.textContent = 'Raised hands';
        el.insertBefore(k, el.firstChild);
      }
      const keep = new Set(rows.map((r) => r.id));
      for (const row of el.querySelectorAll('.raiserow')) if (!keep.has(row.dataset.peer)) row.remove();
      for (const r of rows) {
        let row = null;
        for (const c of el.querySelectorAll('.raiserow')) if (c.dataset.peer === r.id) row = c;
        if (!row) {
          row = document.createElement('div');
          row.className = 'raiserow';
          row.dataset.peer = r.id;
          row.setAttribute('role', 'group');
          const name = document.createElement('span');
          name.className = 'raisename';
          const acts = document.createElement('div');
          acts.className = 'raiseacts';
          acts.innerHTML = '<button type="button" data-raise="promote">Promote</button>'
            + '<button type="button" data-raise="mute">Mute</button>'
            + '<button type="button" data-raise="blur">Blur</button>'
            + '<button type="button" data-raise="ban">Ban</button>';
          row.appendChild(name);
          row.appendChild(acts);
          el.appendChild(row);
        }
        const nameEl = row.querySelector('.raisename');
        if (nameEl && nameEl.textContent !== r.name) nameEl.textContent = r.name;
        const aria = r.name + '. Raised hand.';
        if (row.getAttribute('aria-label') !== aria) row.setAttribute('aria-label', aria);
        try {
          const mod = __C.model.door.modOf(r.id);
          const mute = row.querySelector('[data-raise="mute"]');
          const blur = row.querySelector('[data-raise="blur"]');
          if (mute) mute.textContent = (mod.mute && mod.mute.on) ? 'Unmute' : 'Mute';
          if (blur) blur.textContent = (mod.blur && mod.blur.on) ? 'Unblur' : 'Blur';
        } catch (e) {}
      }
    }
    yield 564;
    (function () {
      const el = document.getElementById('handraise');
      if (!el) return;
      el.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button') : null;
        const row = btn && btn.closest('.raiserow');
        if (!btn || !row) return;
        e.stopPropagation();
        __C.act.handAct(row.dataset.peer, btn.dataset.raise);
      });
    })();
    // A person's tile, said by the meeting (makeTile): built here and declared back to it, which keeps its parts on the
    // person's record.
    function makeTile(id, name, isMe, headless) {
      const t = buildTile(id, name, isMe, headless);
      __C.act.sink(t.tile, { role: 'tile', id, parts: t });
    }
    function buildTile(id, name, isMe, headless) {
      const tile = document.createElement('div');
      tile.className = 'tile' + (isMe ? ' me' : '');
      tile.dataset.peer = id;
      tile.dataset.pzkey = 'peer:' + id;
      if (!isMe) {
        tile.tabIndex = 0;
        tile.setAttribute('role', 'group');
        tile.setAttribute('aria-label', (name || __G.pure.uiText('rosterPerson', 'Participant')) + '. ' + __G.pure.uiText('tileControls', 'Controls for this person.'));
      }
      const video = document.createElement('video');
      video.autoplay = true; video.playsInline = true;
      if (isMe) video.muted = true;
      const avatar = document.createElement('div');
      avatar.className = 'avatar'; avatar.textContent = __G.pure.nameInitial(name);
      const label = document.createElement('span');
      label.className = 'name'; label.textContent = name || '…';
      const chips = document.createElement('div');
      chips.className = 'chips';
      const cap = document.createElement('div');
      cap.className = 'cap';
      tile.appendChild(video); tile.appendChild(avatar); tile.appendChild(label); tile.appendChild(chips); tile.appendChild(cap);
      // Full screen opens the filmstrip view (#fsview): this feed big, every
      // other live feed as tappable floating thumbs. Esc / ✕ exits. iOS
      // Safari can only fullscreen a <video>, so it gets the native one.
      if (window.ResizeObserver) {
        if (!buildTile.slimObs) {
          buildTile.slimObs = new ResizeObserver((list) => list.forEach((en) => {
            // A removed tile reports 0x0 once; let it go. A tile that was off the page then (made before it was placed,
            // or moved between containers) is watched again by the next layout that finds it placed (layout, below):
            // otherwise it never learns its size classes and keeps a big tile's words on a small face.
            if (!en.target.isConnected) { buildTile.slimObs.unobserve(en.target); en.target.__szLost = true; return; }
            const w = en.contentRect.width;
            const h = en.contentRect.height;
            if (w > 0) { en.target.classList.toggle('slim', w < 200); en.target.classList.toggle('thin', w < 116); en.target.classList.toggle('short', w < 200 && h > 0 && h < 130); }
            if (h > 0) en.target.style.setProperty('--th', Math.round(h) + 'px'); // sizes a short tile's initial
            if (w > 0) en.target.style.setProperty('--bw', Math.round(Math.max(w, h)) + 'px'); // the receiver blur's size: the long side (blurSized)
          }));
        }
        try { buildTile.slimObs.observe(tile); } catch (e) {}
      }
      let modbar = null, voteBtn = null;
      if (!isMe) {
        // The vote TARGET (non-admin rooms): hidden until the bar's Vote menu
        // arms a mode — then it's the green dot / red ✕ centered on the tile.
        voteBtn = document.createElement('button');
        voteBtn.className = 'votedot';
        voteBtn.setAttribute('aria-label', 'Vote');
        voteBtn.addEventListener('click', (e) => { e.stopPropagation(); __C.act.castVote(id); });
        tile.appendChild(voteBtn);
        modbar = document.createElement('div');
        modbar.className = 'modbar';
        modbar.innerHTML = MODBAR_HTML;
        wireModbar(modbar, id);
        tile.appendChild(modbar);
        tile.addEventListener('click', () => {
          // A sideways phone opens the menu away from the tile; it names whose it is.
          modbar.dataset.who = label.textContent;
          modbar.setAttribute('aria-label', label.textContent);
          tile.classList.toggle('menu'); // tap = menu on phones
        });
        // On a slim phone tile the open menu fills the tile, so a second tap
        // there lands on Mute for everyone. A tap anywhere else closes it.
        if (!buildTile.menuOff && typeof document.addEventListener === 'function') {
          buildTile.menuOff = true;
          document.addEventListener('click', (e) => {
            document.querySelectorAll('.tile.menu').forEach((t) => { if (!t.contains(e.target)) t.classList.remove('menu'); });
          }, true);
        }
      }
      // Headless (uplink-only) peers keep the full tile machinery — video
      // element, meters, chips — but never enter the grid: a fellow delegate
      // is plumbing, not a face on your wall.
      if (!headless) grid.appendChild(tile);
      stampTileOpen(tile);
      return { tile, video, label, avatar, chips, cap, modbar, voteBtn };
    }
    // The sheet opens from this corner only. A tap on the picture does not.
    function stampTileOpen(el) {
      if (!el || !el.classList) return;
      if (el.querySelector(':scope > .tile-open')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile-open';
      b.textContent = 'Open';
      b.setAttribute('aria-label', 'Open');
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTileWin(el);
      });
      el.appendChild(b);
    }

    // ---- feed ordering: focus feed on top, then raised hands in raise order --
    let focusId = null;
    function layout(gone) {
      if (gone !== undefined && gone === focusId) focusId = null;   // the core said this member left: the pin on them goes too
      __C.act.layoutDone();
      if (typeof buildTile === 'function' && buildTile.slimObs) for (const t of document.querySelectorAll('.tile')) if (t.__szLost) { t.__szLost = false; try { buildTile.slimObs.observe(t); } catch (e) {} }
      // One order: the banner's queue (handQueue), so a tile and the banner never disagree.
      const rank = new Map(__C.model.hands.queue().map((e, i) => [e.i === __C.model.me.myId() ? 'me' : e.i, i]));
      const stg = __C.model.stage.ids(); // the Stage floats first, in step-up order
      const apply = (id, t) => {
        const focused = focusId === id;
        t.tile.classList.toggle('focus', focused);
        const si = stg.indexOf(id === 'me' ? __C.model.me.myId() : id);
        t.tile.classList.toggle('onstage', si >= 0);
        let o = rank.has(id) ? -5000 + rank.get(id) : 0;
        if (si >= 0) o = -60000 + si;             // the stage outranks raised hands
        if (id !== 'me' && t.noRoute) o = 100000; // unreachable → gracefully sink to the bottom
        if (focused) o = -100000;                 // …unless you chose to focus them anyway
        t.tile.style.order = o;
      };
      if (__C.model.me.meTile()) apply('me', __C.model.me.meTile());
      for (const [pid, p] of __C.model.roster.peers()) apply(pid, p);
      // Once someone else is here, you leave the grid and float. The count
      // is the other people, so one other person fills the stage.
      // A person held in the waiting room is off this screen: no space for them.
      const remoteTiles = [];
      for (const [, p] of __C.model.roster.peers()) if (p && p.tile && !p.held) remoteTiles.push(p.tile);
      remoteTiles.sort((a, b) => (parseFloat(a.style.order) || 0) - (parseFloat(b.style.order) || 0));
      let nRemote = 0;
      for (const [, p] of __C.model.roster.peers()) if (!(p && p.held)) nRemote++;
      if (typeof __C.model.roster.rosterTiles() === 'object' && __C.model.roster.rosterTiles()) for (const t of __C.model.roster.rosterTiles().values()) if (t && t.parentNode) { remoteTiles.push(t); nRemote++; } // held "Reconnecting…" faces take their place in the row
      document.body.classList.toggle('has-peers', nRemote > 0);
      if (grid) grid.setAttribute('data-remotes', String(nRemote));
      remoteTiles.forEach((t, i) => {
        t.classList.toggle('lead', nRemote === 3 && i === 0);
        t.classList.toggle('span-bottom', nRemote === 5 && i === remoteTiles.length - 1);
      });
      try { applyComfy(); } catch (e) {}
      try { svPlace(); } catch (e) {}
    }

    // Members hidden from the row are the stadium. Stagers stay in the row
    // while comfy is on (their direct tile is the face; the strip is not).
    function comfyStadRoster() {
      // While I wait I see no one; a held person is no one's face here.
      if (__C.model.door.iAmWaiting()) return [];
      const shown = {};
      if (__C.model.me.myId()) shown[__C.model.me.myId()] = true;
      for (const [pid, p] of __C.model.roster.peers()) {
        if (p && p.held) { shown[pid] = true; continue; }
        if (!p || p.headless || !p.tile) continue;
        if (p.tile.style.display !== 'none') shown[pid] = true;
      }
      if (typeof __C.model.roster.rosterTiles() === 'object' && __C.model.roster.rosterTiles()) for (const [pid, t] of __C.model.roster.rosterTiles()) if (t && t.parentNode) shown[pid] = true;   // a held face is on screen: not a stadium face too
      const out = [], seen = {};
      const push = (id) => {
        if (!id || seen[id] || shown[id]) return;
        seen[id] = true;
        out.push(id);
      };
      // STADIUM.ROSTER: the faces are the members the count reads (rosterIds), never a pc object. A pair outlives its
      // person (a crashed or departed page parks disconnected until the ring lets it go, and the tile of a pair outside my
      // row is hidden), so reading `peers` drew "Stadium \u00b7 N" over an empty box beside a header that had already let
      // them go. A page gone whose cell is held (byeIsHeld) is no face, as it is no head in the header.
      for (const id of (Array.isArray(__C.model.members.ids()) ? __C.model.members.ids() : [])) {
        if (__C.model.members.byeHeld(id)) continue;
        push(id);
      }
      return out;
    }
    function comfyStadMeta() {
      let n = 0, cols = 0, video = null, srcEl = null, ids = null, w = 0, h = 0;
      try {
        srcEl = document.querySelector('#stadium [data-row="sd"]');
        video = srcEl ? srcEl.querySelector('video') : null;
      } catch (e) {}
      try {
        const sd = __C.model.media.stadium();   // the Stadium view's geometry as painted (the plane's report)
        if (sd && sd.n > 0) {
          n = sd.n; cols = sd.cols || 0; const ci = sd.ids; if (ci && ci.length === n) ids = ci.slice();
          // The composite's own canvas is the frame size (the hidden source
          // <video> lies on an engine that never loads it, or stops following
          // its growth: chaos-1019, the lone row-3 letters).
          const vt = video && video.srcObject && video.srcObject.getVideoTracks()[0];
          if (vt && sd.tid && vt.id === sd.tid && sd.w > 0) { w = sd.w | 0; h = sd.h | 0; }
        }
      } catch (e) {}
      try {
        const meta = !(n > 0) ? __C.model.net.stadiumMeta() : null;
        if (meta) {
          { if (meta.n) n = meta.n; if (meta.cols) cols = meta.cols; if (Array.isArray(meta.ids) && meta.ids.length === meta.n) ids = meta.ids.slice(); }
        }
      } catch (e) {}
      return { n: n | 0, cols: cols | 0, ids: ids, video: video, srcEl: srcEl, w: w > 2 ? w : 0, h: h > 2 ? h : 0 };
    }
    let comfyBusy = false;
    yield 576;
    // A row tile's face and chrome, after the core wrote its label and chips. Camera-off art (js/core/view/views.js): an avatar URL
    // when one is already on the status or peer, otherwise the initials the core painted; a dark seat (dark: the core's
    // verdict) wears its shade and its art. Then the chrome: the bot badge, the thinking bubble, the local blur box.
    function paintTileChrome(t, id, isMe, st, dark) {
      const MV = GifOS.meetViews;
      if (t && t.avatar && MV && MV.avatarUrl) {
        const url = MV.avatarUrl(st, isMe ? null : t);
        if (url || (t.avatar.classList && t.avatar.classList.contains('has-img'))) MV.paintAvatar(t.avatar, url, t.avatar.textContent);
      }
      try { chrome(); } catch (e) {}
      if (dark && t && t.avatar && MV && MV.paintShade) {
        const sid = __C.model.blur.shadeKey(isMe ? 'me' : id);
        try {
          MV.paintShade(t.tile, sid);
          MV.paintShade(t.avatar, sid);
          const url = MV.avatarUrl(st, isMe ? null : t) || '';
          MV.paintAvatar(t.avatar, url, t.avatar.textContent || __G.pure.nameInitial(isMe ? __C.model.me.myName() : __C.model.roster.displayName(id)));
        } catch (e) {}
      }
      function chrome() {
        if (!t || !t.tile || typeof t.tile.querySelector !== 'function') return;
        if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
        const tile = t.tile;
        if (st && st.bot) {
          let mark = tile.querySelector(':scope > .botbadge');
          if (!mark) { mark = document.createElement('span'); mark.className = 'botbadge'; tile.appendChild(mark); }
          // nts: the agent keeps notes (1), or asks the host first (2): js/meet-agent.js, from the moment it subscribes
          const nm = st.nts === 1 ? 'notes' : st.nts === 2 ? 'ask' : 'note';
          if (mark.getAttribute('data-mark') !== nm) {
            mark.setAttribute('data-mark', nm);
            if (nm === 'note') {
              mark.title = 'Note bot';
              mark.innerHTML = __C.model.consts.AI_SPARK_SVG() + 'bot';
            } else {
              mark.title = '';
              mark.innerHTML = __C.model.consts.AI_SPARK_SVG();
              mark.appendChild(document.createTextNode(nm === 'notes' ? __G.pure.uiText('botTakingNotes', 'bot \u00b7 taking notes') : __G.pure.uiText('botNotesAsk', 'bot \u00b7 asks to take notes')));
            }
          }
        } else {
          const mark = tile.querySelector(':scope > .botbadge');
          if (mark && mark.remove) mark.remove();
        }
        let bubble = tile.querySelector(':scope > .thinkbubble');
        if (st && st.bot && st.think) {
          if (!bubble) {
            bubble = document.createElement('div');
            bubble.className = 'thinkbubble';
            bubble.setAttribute('role', 'img');
            bubble.innerHTML = '<i></i><i></i><i></i>';
            tile.appendChild(bubble);
          }
          const thinking = __G.pure.uiText('botThinking', 'Thinking…');
          if (bubble.getAttribute('aria-label') !== thinking) { bubble.setAttribute('aria-label', thinking); bubble.title = thinking; }
        } else if (bubble && bubble.remove) bubble.remove();
        let box = tile.querySelector(':scope > .blurbox');
        const power = !isMe && __C.model.blur.localBlurPower();
        if (!power) {
          if (box && box.remove) box.remove();
          return;
        }
        if (!box) {
          box = document.createElement('button');
          box.type = 'button';
          box.className = 'blurbox';
          box.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.preventDefault) e.preventDefault();
            try {
              const cur = __C.model.door.modOf(id).blur;
              __C.act.moderate(id, 'blur', !(cur && cur.on));
            } catch (err) {}
          });
          tile.appendChild(box);
        }
        let on = false, by = '', offer = '';
        try { const m = __C.model.door.modOf(id).blur; on = !!(m && m.on); by = (m && m.by) || ''; offer = __C.model.blur.offer(id); } catch (e) {}
        // One wording for this control everywhere: the menu says the same.
        const words = __G.pure.hostWords('blur', on);
        // Two lines on a phone's 64px square ("Blur" / "for all"); whole words on a wide window.
        const label = phoneLayout() ? words.replace(/ /g, '\n') : words;
        box.className = offer ? 'blurbox on' : 'blurbox';
        if (box.textContent !== label) box.textContent = label;
        box.setAttribute('aria-label', words);
        box.setAttribute('aria-pressed', on ? 'true' : 'false');
        const tip = words + (on && by ? ' (blurred by ' + by + ')' : '');
        if (box.title !== tip) box.title = tip;
      }
    }
    yield 580;
    function ensureStageView(feed, id, track) {
      // A Stage view wears the receiver's blur for that person on the Stage (blurLevelFor with where 'stage'), as a
      // grid tile does: a sender that sends clear pixels where the room keeps them blurred stays blurred here. My own
      // view shows my own track, which already carries my blur.
      function paintStageViewBlur(el, id) {
        const vid = el && el.querySelector && el.querySelector('video');
        if (vid) __C.act.sink(vid, { role: 'stageVideo', id, face: { id, where: 'stage', pic: 'cam' } });   // its own size (--bw): no grid tile observer sizes it
      }
      ensureStageView.paintBlur = paintStageViewBlur;   // paintStageBlurWhy repaints the views' blur too
      if (!applyComfy.views) applyComfy.views = new Map();
      let el = applyComfy.views.get(id);
      if (!el || (el.isConnected === false)) {
        el = document.createElement('div');
        el.className = 'tile';
        el.dataset.stageview = id;
        el.tabIndex = -1;   // a tap focuses it, as a grid tile's: a note shown only on the face the viewer focuses ('own') shows there (BLURWHY2)
        const vid = document.createElement('video');
        vid.muted = true; vid.autoplay = true; vid.playsInline = true;
        vid.setAttribute('playsinline', '');
        const nm = document.createElement('div');
        nm.className = 'name';
        el.appendChild(vid);
        el.appendChild(nm);
        feed.appendChild(el);
        applyComfy.views.set(id, el);
        __C.act.sink(el, { role: 'stageView', id });   // the meter frames it while this person talks
      }
      const vid = el.querySelector('video');
      if (vid && vid._vt !== track) {
        vid._vt = track;
        try { vid.srcObject = new MediaStream([track]); } catch (e) { try { vid.srcObject = null; } catch (e2) {} }
        const pr = vid.play(); if (pr && pr.catch) pr.catch(function () {});
      }
      const nm = el.querySelector('.name');
      let label = '';
      try { label = __C.model.roster.displayName(id) || ''; } catch (e) {}
      if (nm && nm.textContent !== label) nm.textContent = label;
      try { paintBlurWhy({ tile: el }, id === __C.model.me.myId() ? __C.model.blur.tileBlurWhy('me', __C.model.me.myStatus(), 'stage') : __C.model.blur.tileBlurWhy(id, __C.model.roster.statusOf().get(id), 'stage')); } catch (e) {}
      paintStageViewBlur(el, id);
      return el;
    }
    function dropStageViews(keep) {
      if (!applyComfy.views) return;
      for (const [id, el] of [...applyComfy.views]) {
        if (keep && keep.has(id)) continue;
        const vid = el.querySelector && el.querySelector('video');
        if (vid) { try { vid.srcObject = null; } catch (e) {} __C.act.unsink(vid); }
        try { if (el.remove) el.remove(); } catch (e) {}
        applyComfy.views.delete(id);
        __C.act.unsink(el);
      }
    }
    function applyComfy() {
      if (comfyBusy) return;
      const MV = (typeof GifOS !== 'undefined' && GifOS.meetViews) || null;
      if (!MV || !MV.apply) return;
      const feed = document.getElementById('feed');
      const allowed = !!__C.model.me.meTile() && MV.comfyAllowed(document.body);
      document.body.classList.toggle('comfy', allowed);
      if (!allowed || !feed) {
        try { MV.clearRoot(feed); } catch (e) {}
        try { dropStageViews(null); } catch (e) {}
        return;
      }
      comfyBusy = true;
      try {
        const tiles = [];
        const stg = __C.model.stage.ids();
        if (__C.model.me.meTile() && __C.model.me.meTile().tile && __C.model.me.meTile().tile.style.display !== 'none') {
          const selfPin = !!(window.__meetSwapSelf || (window.__meetSelf && window.__meetSelf.onStage));
          tiles.push({ id: 'me', el: __C.model.me.meTile().tile, tier: __C.model.me.myStatus().bot ? 'bot' : 'row', me: true, bot: !!__C.model.me.myStatus().bot, shade: __C.model.blur.shadeKey('me'),
            hand: !!__C.model.me.myStatus().hand, handOrd: __C.model.me.myStatus().hand || 0,
            // A self-view pin can place your tile on your own stage. It is not room membership.
            stage: selfPin,
            shareFace: !__C.model.me.myStatus().bot && !!__C.model.me.myStatus().scr,
            stageOrd: Math.max(0, stg.indexOf(__C.model.me.myId())),
            speaker: !__C.model.me.myStatus().bot && !!(__C.model.roster.speakingOf() && __C.model.roster.speakingOf().get && __C.model.roster.speakingOf().get('me')), pz: 'peer:me' });
        }
        for (const [pid, p] of __C.model.roster.peers()) {
          if (!p || !p.tile || p.headless || p.held || !p.tile.parentNode || p.tile.style.display === 'none') continue;   // a tile off the grid takes no slot
          const st = __C.model.roster.statusOf().get(pid) || {};
          const si = stg.indexOf(pid);
          const bot = !!st.bot;
          tiles.push({ id: pid, el: p.tile, tier: bot ? 'bot' : 'row', bot: bot, shade: __C.model.blur.shadeKey(pid),
            hand: !!st.hand, handOrd: st.hand || 0,
            stage: si >= 0, stageOrd: Math.max(0, si),
            // A sharer's screen is the Stage (the sgs strip below); their face stays in the Row.
            shareFace: !bot && (() => { try { return !!__C.model.share.sharingScreen(pid); } catch (e) { return false; } })(),
            speaker: !bot && !!(__C.model.roster.speakingOf() && __C.model.roster.speakingOf().get && __C.model.roster.speakingOf().get(pid)), pz: 'peer:' + pid });
        }
        // A held face is on the grid too: it takes a slot of its own in the pack, or it keeps the box of the pass before
        // and the next face is drawn over it (two names in one slot).
        if (typeof __C.model.roster.rosterTiles() === 'object' && __C.model.roster.rosterTiles()) for (const [pid, el] of __C.model.roster.rosterTiles()) {
          if (!el || !el.parentNode || tiles.some((x) => x.id === pid)) continue;
          tiles.push({ id: pid, el: el, tier: 'row', bot: false, shade: __C.model.blur.shadeKey(pid), hand: false, handOrd: 0, stage: false, stageOrd: 0, shareFace: false, speaker: false, pz: 'peer:' + pid });
        }
        for (const t of tiles) if (t.shareFace) t.stage = false;
        // Pin (the tile window) puts that person on my Stage only.
        for (const t of tiles) if (focusId && t.id === focusId) t.stage = true;
        // The Stage strip (a shared screen, or the stage composite) at its true aspect.
        const sgs = document.querySelector('#stagefeed [data-row="sgs"]');
        const sgsV = sgs && sgs.querySelector('video');
        const sgsOn = !!(sgsV && sgsV.srcObject);
        for (let i = 0; i < tiles.length; i++) {
          tiles[i].seatHeld = false;
          try { if (tiles[i].el) tiles[i].el.classList.remove('seat-held'); } catch (e) {}
        }
        let stagersNow = [];
        try { stagersNow = __C.model.stage.ids(); } catch (e) {}
        let sharersNow = [];
        try { sharersNow = __C.model.share.screenSharers(); } catch (e) {}
        const screenOn = !!(sgsOn && sharersNow.length);
        // People on stage, in stage order, excluding whoever is sharing
        // (their camera stays in the row; the screen is the share).
        const packIds = [];
        for (let i = 0; i < stagersNow.length; i++) {
          if (sharersNow.indexOf(stagersNow[i]) >= 0) continue;
          packIds.push(stagersNow[i]);
        }
        let packSources = [];
        let packOn = packIds.length > 0;
        if (packOn) {
          for (let i = 0; i < packIds.length; i++) {
            const src = __C.model.stage.feedVideo(packIds[i]);
            if (!src) { packOn = false; packSources = []; break; }
            packSources.push({ id: packIds[i], track: src.track, aspect: src.aspect });
          }
        }
        if (sgsV && !sgsV._packMeta) {
          sgsV._packMeta = true;
          const again = () => { try { layout(); } catch (e) {} };
          sgsV.addEventListener('loadedmetadata', again);
          sgsV.addEventListener('resize', again);
        }
        let sgsAspect = 16 / 9;
        if (sgsV && sgsV.videoWidth > 0 && sgsV.videoHeight > 0) sgsAspect = sgsV.videoWidth / sgsV.videoHeight;
        // The strip is placed when it is the picture: a screen share, or the
        // people bar because a per-person feed is not ready yet. A per-person
        // pack parks the strip (show-stage off) unless the strip element is
        // the screen itself.
        let placeStrip = false;
        if (sgsOn && packOn) {
          const row = [];
          const keepViews = new Set();
          for (let i = 0; i < tiles.length; i++) {
            const t = tiles[i];
            const sid = t.me ? __C.model.me.myId() : t.id;
            const onStrip = !!(sid && packIds.indexOf(sid) >= 0 && !t.shareFace && !(focusId && t.id === focusId));
            t.seatHeld = onStrip;
            try {
              if (t.el) {
                t.el.classList.toggle('seat-held', onStrip);
                if (onStrip) t.el.classList.add('comfy-off');
              }
            } catch (e) {}
            if (onStrip) { t.stage = false; continue; }
            row.push(t);
          }
          tiles.length = 0;
          const views = [];
          for (let i = 0; i < packSources.length; i++) {
            const src = packSources[i];
            // A focused row tile is already in the list. Do not draw them twice.
            if (focusId && src.id === focusId) continue;
            keepViews.add(src.id);
            const el = ensureStageView(feed, src.id, src.track);
            views.push({ id: 'stg:' + src.id, el: el, tier: 'row', stage: true, kind: 'person', aspect: src.aspect, shade: __C.model.blur.shadeKey(src.id), pz: 'stage:' + src.id });
          }
          for (let i = 0; i < views.length; i++) tiles.push(views[i]);
          for (let i = 0; i < row.length; i++) tiles.push(row[i]);
          dropStageViews(keepViews);
          svFaces(views.map((x) => ({ el: x.el, aspect: x.aspect })));
          // A shared screen is content (Nathan 2026-11-11): it shows in the
          // content area's tab, from its own stage feed, not as this strip.
          if (sgs && sgs.dataset) sgs.dataset.pack = '1';
        } else if (sgsOn) {
          // The strip is this person's picture. Their row tile leaves the
          // layout so the others close up. A sharer keeps their face (their
          // camera is not the stage picture). A Pin keeps its tile.
          // comfy-off hides the element without setting style.display, so the
          // stadium roster still counts a row-mate as already shown.
          const row = [];
          for (let i = 0; i < tiles.length; i++) {
            const t = tiles[i];
            const sid = t.me ? __C.model.me.myId() : t.id;
            const onStrip = !!(sid && stagersNow.indexOf(sid) >= 0 && !t.shareFace && !(focusId && t.id === focusId));
            t.seatHeld = onStrip;
            try {
              if (t.el) {
                t.el.classList.toggle('seat-held', onStrip);
                if (onStrip) t.el.classList.add('comfy-off');
              }
            } catch (e) {}
            if (onStrip) { t.stage = false; continue; }
            row.push(t);
          }
          tiles.length = 0;
          for (let i = 0; i < row.length; i++) tiles.push(row[i]);
          // Screens are content (their tabs). The strip stays the stage
          // picture only while it carries faces: people on stage whose own
          // feeds are not here yet.
          if (packIds.length || !screenOn) {
            placeStrip = true;
            tiles.unshift({ id: 'stage:sgs', el: sgs, tier: 'row', stage: true, share: true, kind: 'strip', aspect: sgsAspect, pz: 'stage:sgs' });
            svFaces([{ el: sgs, aspect: sgsAspect }]);
          } else svFaces([]);
          dropStageViews(null);
          if (sgs && sgs.dataset) delete sgs.dataset.pack;
        } else {
          for (let i = 0; i < tiles.length; i++) {
            tiles[i].seatHeld = false;
            try { if (tiles[i].el) tiles[i].el.classList.remove('seat-held'); } catch (e) {}
          }
          svFaces([]);
          dropStageViews(null);
          if (sgs && sgs.dataset) delete sgs.dataset.pack;
        }
        // An app in the meeting takes the seat a shared screen takes. Its
        // pane stays where it is in the page (moving an iframe reloads it):
        // a stand-in holds the seat in the layout and the pane is pinned on it.
        const appSeat = document.getElementById('appseat');
        const appOn = !!appSeat && document.body.classList.contains('has-app');
        // Screens, the app and the agenda are one content area with tabs
        // (contentTile, below): none of them takes a stage seat.
        const ctOn = __C.model.content.contentHas();
        if (appSeat && !appOn) appSeat.removeAttribute('style');   // no app: the next one starts with no place left over
        // A share, or an app in that seat, fills the left side. Show me on
        // stage keeps your tile with the people until that share ends.
        // A people strip does not: those faces are the stage.
        if (screenOn || appOn || ctOn) {
          for (let i = 0; i < tiles.length; i++) if (tiles[i].me) tiles[i].stage = false;
        }
        document.body.classList.toggle('show-stage', placeStrip);
        const meta = comfyStadMeta();
        const roster = comfyStadRoster();
        // Faces are the people not already on screen. The packer's count
        // only drives the crop, and only when it names this same set.
        const faces = [];
        // Once per pass, not once per face (a 240 roster called it 240 times).
        let stagersFace = [];
        try { stagersFace = __C.model.stage.ids(); } catch (e) {}
        for (let j = 0; j < roster.length; j++) {
          const id = roster[j];
          let name = '\u2026';
          try { name = __C.model.roster.displayName(id) || name; } catch (e) {}
          // A camera-off face (or one we have not heard from yet) shows
          // initials. The composite cell for that person is black. A share
          // does not change that: the screen is the stage strip, and the
          // parked camera sender would paint this cell black over the letter.
          const st = __C.model.roster.statusOf().get(id) || null;
          const off = !st || (!!st.camOff && !st.rb);
          let avatar = '';
          try { avatar = (MV.avatarUrl && MV.avatarUrl(st || {}, null)) || ''; } catch (e2) {}
          // A camera on the Stage is left out of this drawing. A screen
          // share whose camera is not on stage is unchanged.
          let held = false;
          try {
            const sharing = id === __C.model.me.myId() ? !!__C.model.me.myStatus().scr : (!!__C.model.share.sharingScreen(id));
            held = stagersFace.indexOf(id) >= 0 && !sharing;
          } catch (e3) { held = false; }
          faces.push({ id: id, name: name, initials: held ? '' : __G.pure.nameInitial(name), off: off || held, avatar: held ? '' : avatar, shade: __C.model.blur.shadeKey(id), held: held });
        }
        // A camera on the Stage is not a stadium face here. Nothing is sent
        // back. When this browser's picture already has one cell per person
        // still in the stadium, the box is that count. A cell it still names
        // is left out of the drawing. A picture this page cannot cut stays
        // whole, so the box is not a slit around a larger frame.
        let cellOf = null;
        if (Array.isArray(meta.ids) && meta.ids.length === meta.n && meta.n > 0) {
          const at = new Map();
          for (let k = meta.ids.length - 1; k >= 0; k--) {
            if (meta.ids[k] == null || meta.ids[k] === '') continue;
            at.set(meta.ids[k], k); // first cell wins, as indexOf did
          }
          cellOf = faces.map((f) => (at.has(f.id) ? at.get(f.id) : -1));
        }
        const shownFaces = [];
        const skipCells = [];
        const restIx = [];
        const heldIx = [];
        // A picture that names its cells holds exactly those people: a face with no cell in it (a watcher with no
        // camera, a seat another picture carries) is not drawn by this box, and a count match never puts it there.
        for (let fi = 0; fi < faces.length; fi++) { if (faces[fi].held) heldIx.push(fi); else if (!cellOf || cellOf[fi] >= 0) restIx.push(fi); }
        const nPic = meta.n | 0;
        let pictureCells = 0;
        let cut = false;
        if (restIx.length === 0) {
          // Everyone past the row is on the stage. No stadium box.
        } else if (nPic === restIx.length || nPic === 0) {
          for (let ri = 0; ri < restIx.length; ri++) shownFaces.push(faces[restIx[ri]]);
        } else if (cellOf && nPic > restIx.length) {
          const skip = [];
          const seen = {};
          let unnamedHeld = 0;
          for (let hi = 0; hi < heldIx.length; hi++) {
            const ix = cellOf[heldIx[hi]];
            if (ix >= 0) { if (!seen[ix]) { seen[ix] = true; skip.push(ix); } }
            else unnamedHeld++;
          }
          const nulls = [];
          if (Array.isArray(meta.ids)) {
            for (let ni = 0; ni < meta.ids.length; ni++) if ((meta.ids[ni] == null || meta.ids[ni] === '') && !seen[ni]) nulls.push(ni);
          }
          const namedOk = unnamedHeld === 0 && skip.length + restIx.length === nPic;
          const paired = unnamedHeld > 0 && unnamedHeld === nulls.length && skip.length + nulls.length + restIx.length === nPic;
          if (paired) for (let ni = 0; ni < nulls.length; ni++) skip.push(nulls[ni]);
          let restFound = restIx.length > 0;
          for (let ri = 0; ri < restIx.length; ri++) if (!(cellOf[restIx[ri]] >= 0)) restFound = false;
          let square = false;
          if ((meta.cols | 0) > 0 && meta.w > 2 && meta.h > 2) {
            const s = GifOS.viewKit.faceRect(0, nPic, meta.cols | 0, meta.w, meta.h);
            square = !!(s && s.sw > 0 && Math.abs(s.sw - s.sh) <= 0.08 * s.sw);
          }
          if (restFound && square && (paired || namedOk) && skip.length > 0) {
            for (let si = 0; si < skip.length; si++) skipCells.push(skip[si]);
            for (let ri = 0; ri < restIx.length; ri++) shownFaces.push(faces[restIx[ri]]);
            cut = true;
          }
        }
        if (!cut && restIx.length > 0 && shownFaces.length === 0) {
          if (nPic === faces.length) {
            for (let fi = 0; fi < faces.length; fi++) shownFaces.push(faces[fi]);
          } else if (nPic > restIx.length) {
            // The frame still has more cells than the people left. Size the
            // box to the frame. Do not squeeze it down to the shorter count.
            for (let ri = 0; ri < restIx.length; ri++) shownFaces.push(faces[restIx[ri]]);
            pictureCells = nPic;
          }
        }
        // FAR PEOPLE (the far room of a joining connection, SUB.4, TURN.11) are in no roster of mine: only the Stadium
        // picture carries them. When that picture is on (not quiet) and holds people who are not on my screen, it is the
        // stadium box, whole. Before (0.9.28.30, hotel): it had no box, so its source strip drew itself unplaced at full
        // width over the Stage and the row, a giant blurred letter behind the tiles. The people it holds: the cells it
        // names that are not on screen; a picture that names none counts them (the meeting's count past my faces on screen).
        if (!shownFaces.length && !heldIx.length && meta.srcEl && meta.srcEl.style.display !== 'none' && (nPic > 0 || meta.srcEl.querySelector(':scope > .tpause'))) {
          let far = [];
          const onScr = {};
          if (__C.model.me.myId()) onScr[__C.model.me.myId()] = true;
          for (const [pid, p] of __C.model.roster.peers()) if (p && (p.held || (p.tile && !p.headless && p.tile.style.display !== 'none'))) onScr[pid] = true;
          for (const id of stagersFace) onScr[id] = true;
          if (Array.isArray(meta.ids)) far = meta.ids.filter((id) => id && !onScr[id]);
          // The head count stands in only for a picture that names no cells, or no picture (its paused note): a picture
          // that names its cells is exactly those people, so a count gap (a tile-less watcher) never opens a box over it.
          if (!far.length && !(Array.isArray(meta.ids) && nPic > 0)) {   // unnamed cells, or a far room whose pipe carries no picture (its paused note, TURN.11)
            let mc = null, fs = 0;
            try { mc = __C.model.members.count(); fs = Object.keys(onScr).length; } catch (e) { mc = null; }
            if (mc != null && mc > fs) far = new Array(Math.max(1, Math.min(mc - fs, nPic || mc - fs))).fill('');
          }
          for (const id of far) {
            let name = '…';
            try { if (id) name = __C.model.roster.displayName(id) || name; } catch (e) {}
            shownFaces.push({ id: id, name: name, initials: '', off: false, avatar: '', shade: __C.model.blur.shadeKey(id || 'stad'), held: false });
          }
          if (far.length && nPic > 0) pictureCells = nPic;
        }
        const cols = (skipCells.length && (meta.cols | 0) > 0) ? (meta.cols | 0) : cellOf ? (meta.cols || 0) : (meta.n === roster.length) ? (meta.cols || 0) : 0;
        if (meta.video && !meta.video._comfyRz) {
          meta.video._comfyRz = true;
          meta.video.addEventListener('resize', () => { try { layout(); } catch (e) {} });
        }
        const vwNow = window.innerWidth, vhNow = window.innerHeight;
        // A sideways phone is short whatever its width (a Pixel 7 is 915x412);
        // a short desktop window under 900px wide is treated like one too.
        const shortLand = vhNow < 500 && vwNow > vhNow && (vwNow < 900 || !document.body.classList.contains('desk-ptr'));
        const phone = vwNow < 600 || shortLand;
        // A short phone (an iPhone SE: 549px of Safari; any phone on its side) with an app in front: the app takes the top row's
        // place too, and the app's own bar carries the view button. A broadcast keeps the row.
        let shortApp = false;
        try {
          const CT = __C.model.content.CT(), sel = CT && CT.st && !CT.st.all ? CT.items.find((i) => i.key === CT.st.sel) : null;
          shortApp = phone && vhNow < GifOS.meetContent.SHORT_PHONE_H && appOn && !!sel && sel.kind === 'app' &&
            !(ctv && ctv.present) && !(svOn() && svSt().sel === GifOS.meetViewMode.stage.FACES) && !document.body.classList.contains('broadcast');
        } catch (e) {}
        if (document.body.classList.contains('short-app') !== shortApp) document.body.classList.toggle('short-app', shortApp);
        let holdMs = 2500;
        try { holdMs = GifOS.timings.STAGE_FACE_SETTLE_MS; } catch (e) {}
        // The dock and the header float over the tiles. Passing a measured
        // band here used to reserve that band in the gallery, so the tiles
        // stopped short of the screen and a wake could resize them.
        let floor = 0;
        // An app is something you work, not a face. On an upright phone its
        // pane starts under the meeting's header chip, so the chip never sits
        // on the app's own header (Invite, Help, Stop app). The faces keep the
        // full screen (the layout ignores insets); the chip does not move when
        // the controls wake or tuck, so this never resizes on a wake.
        let topInset = 0;
        if (phone && !shortLand && appOn) {
          const chipEl = document.querySelector('.topchip');
          if (chipEl && chipEl.getClientRects().length && getComputedStyle(chipEl).display !== 'none') {
            topInset = Math.ceil(chipEl.getBoundingClientRect().bottom + 8);
          }
        }
        const ctTile = contentTile(phone);
        if (ctTile) tiles.unshift(ctTile);
        window.__comfyLast = MV.apply({
          feed: feed, tiles: tiles, faces: shownFaces, video: meta.video, srcW: meta.w, srcH: meta.h, cols: cols, cellN: cellOf ? meta.n : 0, ids: meta.ids, cellOf: cellOf, skipCells: skipCells, pictureCells: pictureCells,
          holdMs: holdMs, floor: floor,
          vw: window.innerWidth, vh: window.innerHeight, phone: phone, selfId: __C.model.blur.shadeKey('me'),
          pill: document.body.classList.contains('has-pill'), bottom: 0, holdBottom: 0, top: 0,
          mode: window.__meetViewMode || 'gallery',
          swapSelf: !!(window.__meetSwapSelf || (window.__meetSelf && window.__meetSelf.onStage)),
          self: window.__meetSelf || 'tile',
          gallery: window.__meetGallery || 'fit', float: window.__meetView === 'drag', now: Date.now(),
          content: ctTile ? contentOpts(phone) : null,
          // Scroll only: the Row and the Stadium carry a label (S7). The words are display text; the code keeps row and stadium.
          heads: window.__meetGallery === 'scroll' ? { row: __G.pure.uiText('zoneRowHead', 'Direct connections'), stad: __G.pure.uiText('zoneStadHead', 'Stadium connections') } : null,
          onSettle: () => { try { layout(); } catch (e) {} },
        });
        // The local Stadium view paints the columns this layout just chose.
        try {
          const sc = window.__comfyLast && window.__comfyLast.stadCols | 0;
          if (sc > 0) __C.act.surface({ stadCols: sc });   // a layout fact: the core has the Stadium view paint these columns
        } catch (e) {}
        // Content on screen (a shared screen now; the content tabs later):
        // the one-step presentation button shows only then.
        const hasContent = !!(window.__comfyLast && window.__comfyLast.content);
        if (document.body.classList.contains('has-content') !== hasContent) document.body.classList.toggle('has-content', hasContent);
        try { contentPlace(phone); } catch (e) { __C.act.trace('content', 'place-err', { e: String(e && e.message || e).slice(0, 120) }); }
        const pane = document.getElementById('apppane');
        if (pane) {
          for (const [k, v] of [['--seat-x', 'left'], ['--seat-y', 'top'], ['--seat-w', 'width'], ['--seat-h', 'height']]) {
            if (appOn && appSeat.style[v]) pane.style.setProperty(k, appSeat.style[v]);
            else pane.style.removeProperty(k);
          }
          if (appOn && topInset > 0) {
            const sy = parseFloat(appSeat.style.top) || 0, sh = parseFloat(appSeat.style.height) || 0;
            if (sh > 0 && sy < topInset) {
              pane.style.setProperty('--seat-y', topInset + 'px');
              pane.style.setProperty('--seat-h', Math.max(1, Math.round(sh - (topInset - sy))) + 'px');
            }
          }
        }
        // Park the source while the feed shows the stadium, and while the
        // only people past the row are on stage (the strip must not pop back).
        // The source strip never shows itself here: the stadium box (#stadwhole) is the only place its picture goes,
        // so with no box (everyone it holds is on screen) it takes no place at all.
        if (meta.srcEl) meta.srcEl.classList.add('stad-src');
        paintStadiumBlur();
        try { applyViewerCrops(); } catch (e) {}
      } finally { comfyBusy = false; }
    }
    yield 584;
    const VIEW_WORDS = { scroll: ['viewScroll', 'Scroll'], fit: ['viewFit', 'Fit'], drag: ['viewDrag', 'Drag'], focus: ['viewFocus', 'Focus'], stage: ['viewStage', 'Stage'] };
    // Outline glyphs, one stroke, currentColor: the same family as the bar's icons.
    const VIEW_ICONS = {
      scroll: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="6" rx="1.5"/><rect x="13" y="3" width="8" height="6" rx="1.5"/><rect x="3" y="11" width="8" height="6" rx="1.5"/><rect x="13" y="11" width="8" height="6" rx="1.5"/><path d="M9 20.5l3 1.5 3-1.5"/></svg>',
      fit: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></svg>',
      drag: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3" width="11" height="8" rx="1.5"/><path d="M11 21l-2.6-3.6a1.3 1.3 0 0 1 2-1.6l1.1 1.1V10.5a1.3 1.3 0 0 1 2.6 0v4.2l3.3.6a1.7 1.7 0 0 1 1.4 1.9L18.3 21"/></svg>',
      focus: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="14" height="16" rx="2"/><rect x="18.5" y="4" width="3" height="4" rx="1"/><rect x="18.5" y="10" width="3" height="4" rx="1"/><rect x="18.5" y="16" width="3" height="4" rx="1"/></svg>',
      stage: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8"/><path d="M10.2 8.3l4.6 2.2-4.6 2.2z"/></svg>',
    };
    yield 592; // where Focus goes back to
    const fitbtn = document.getElementById('fitbtn');
    const viewpick = document.getElementById('viewpick');
    const vpFollow = document.getElementById('vp-follow');
    function viewWord(m) { const w = VIEW_WORDS[m] || VIEW_WORDS.fit; return __G.pure.uiText(w[0], w[1]); }
    function paintFit() {
      const m = window.__meetView;
      const scroll = m === 'scroll';
      document.body.classList.toggle('gallery-scroll', scroll);
      for (const k of (__G.meetViewMode ? __G.meetViewMode.VIEWS : ['scroll', 'fit', 'drag', 'focus', 'stage'])) document.body.classList.toggle('view-' + k, m === k);
      if (m !== 'stage') svLeft();
      if (!scroll) {
        const feed = document.getElementById('feed');
        if (feed) feed.scrollTop = 0;
      }
      if (fitbtn) {
        const ic = fitbtn.querySelector('.vb-ic'), wd = fitbtn.querySelector('.vb-word');
        if (ic && ic.dataset.view !== m) { ic.innerHTML = VIEW_ICONS[m] || VIEW_ICONS.fit; ic.dataset.view = m; }
        if (wd) wd.textContent = viewWord(m);
        fitbtn.dataset.view = m;
        fitbtn.setAttribute('aria-label', __G.pure.uiText('viewPick', 'View') + ': ' + viewWord(m));
        fitbtn.title = __G.pure.uiText('viewPickTip', 'Change the view (Alt+F)');
      }
      // More's View row says the view it opens on.
      const vmb = document.getElementById('viewmorebtn');
      if (vmb) vmb.textContent = __G.pure.uiText('viewPick', 'View') + ': ' + viewWord(m);
      if (viewpick) {
        const bc = document.body.classList.contains('broadcast');
        // The Stage radio comes after Focus, made here like its siblings (the page's markup stays as it is).
        const vpModes = viewpick.querySelector('.vp-modes');
        if (vpModes && !vpModes.querySelector('.vp-mode[data-view="stage"]')) {
          const sb = document.createElement('button');
          sb.type = 'button'; sb.className = 'vp-mode'; sb.dataset.view = 'stage'; sb.hidden = true;
          sb.setAttribute('role', 'radio'); sb.setAttribute('aria-checked', 'false');
          sb.innerHTML = '<span class="vp-ic" aria-hidden="true"></span><span class="vp-word"></span>';
          vpModes.appendChild(sb);
        }
        for (const b of viewpick.querySelectorAll('.vp-mode')) {
          const k = b.dataset.view;
          // Stage only while the Stage carries something; a broadcast has its own layout, so it offers Fit and Stage.
          b.hidden = k === 'stage' ? !(svSt().avail || m === 'stage') : (bc && k !== 'fit');
          const ic = b.querySelector('.vp-ic'), wd = b.querySelector('.vp-word');
          if (ic && !ic.firstChild) ic.innerHTML = VIEW_ICONS[k] || '';
          if (wd) wd.textContent = viewWord(k);
          b.setAttribute('aria-checked', k === m ? 'true' : 'false');
          b.tabIndex = k === m ? 0 : -1;
        }
        viewpick.setAttribute('aria-label', __G.pure.uiText('viewPick', 'View'));
      }
      if (vpFollow) {
        vpFollow.hidden = m !== 'focus';
        const on = fsview.classList.contains('on') ? fsSel === 'auto' : (!__G.meetViewMode || __G.meetViewMode.loadFollow(__C.model.apps.viewStore()));
        vpFollow.setAttribute('aria-checked', on ? 'true' : 'false');
        const wd = vpFollow.querySelector('.vp-word');
        if (wd) wd.textContent = __G.pure.uiText('viewFollow', 'Follow the speaker');
      }
    }
    yield 604;
    function closePick(refocus) {
      if (!viewpick || viewpick.hidden) return;
      viewpick.hidden = true;
      if (fitbtn) fitbtn.setAttribute('aria-expanded', 'false');
      if (refocus && fitbtn) try { fitbtn.focus(); } catch (e) {}
    }
    function openPick() {
      if (!viewpick) return;
      paintFit();
      // Under the button, its right edge on the button's. Opened from More while the button is not on the screen:
      // in the middle of the window.
      const r = fitbtn.getBoundingClientRect();
      const onScreen = r.width > 0 && r.height > 0 && getComputedStyle(fitbtn).visibility !== 'hidden';
      viewpick.style.top = Math.round(onScreen ? r.bottom + 8 : window.innerHeight * 0.28) + 'px';
      viewpick.style.right = Math.round(Math.max(8, window.innerWidth - r.right)) + 'px';
      viewpick.hidden = false;
      delete viewpick.dataset.picked;
      if (!onScreen) viewpick.style.right = Math.round(Math.max(8, (window.innerWidth - viewpick.offsetWidth) / 2)) + 'px';
      // Never past the left edge: on a phone the picker is wider than the space left of the button.
      else if (window.innerWidth - parseFloat(viewpick.style.right) - viewpick.offsetWidth < 8) viewpick.style.right = Math.round(Math.max(8, window.innerWidth - viewpick.offsetWidth - 8)) + 'px';
      fitbtn.setAttribute('aria-expanded', 'true');
      const cur = viewpick.querySelector('.vp-mode[aria-checked="true"]');
      if (cur) try { cur.focus(); } catch (e) {}
    }
    if (fitbtn) {
      fitbtn.addEventListener('click', (e) => {
        // Manual only. A crowded Fit grid never changes the view on its own.
        if (viewpick && viewpick.hidden) openPick(); else closePick(false);
      });
      // The same picker from More (View, beside Agenda), for whoever looks for it there; it opens once More has folded.
      const ag = document.getElementById('agendabtn');
      if (ag && !document.getElementById('viewmorebtn')) {
        const vb = document.createElement('button');
        vb.type = 'button'; vb.id = 'viewmorebtn';
        vb.setAttribute('aria-haspopup', 'dialog'); vb.setAttribute('aria-controls', 'viewpick');
        vb.title = __G.pure.uiText('viewPickTip', 'Change the view (Alt+F)');
        vb.textContent = __G.pure.uiText('viewPick', 'View') + ': ' + viewWord(window.__meetView || 'fit');
        vb.addEventListener('click', () => { requestAnimationFrame(() => { if (viewpick && viewpick.hidden) openPick(); }); });
        ag.after(vb);
      }
    }
    if (viewpick) {
      viewpick.addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('.vp-mode');
        if (!b) return;
        __C.act.setView(b.dataset.view, 'pick');
        viewpick.dataset.picked = '1';
        // The Stage view takes the screen in the same tap (a browser asks for the tap's own gesture).
        if (b.dataset.view === 'stage' && window.__meetView === 'stage') svFullscreen();
        // Focus keeps the picker up so Follow the speaker is one more tap.
        // A keyboard pick (a click with no pointer: detail 0) gives focus back to the view button; a finger's pick does not,
        // so no focus ring stays on the button after a tap.
        if (b.dataset.view !== 'focus') closePick(e.detail === 0);
      });
      viewpick.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); closePick(true); return; }
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const list = Array.from(viewpick.querySelectorAll('.vp-mode')).filter((x) => !x.hidden);
        const i = list.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const n = list[(i + ((e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : list.length - 1)) % list.length];
        try { n.focus(); } catch (err) {}
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !viewpick.hidden) closePick(false); });
      // A turned phone closes it (its place was the old button's). Only a turn: a phone's first tap goes full screen,
      // a resize of its own, and the picker that tap opened must stay.
      let vpLand = window.innerWidth > window.innerHeight;
      window.addEventListener('resize', () => { const land = window.innerWidth > window.innerHeight; if (land !== vpLand && !viewpick.hidden) closePick(false); vpLand = land; });
      document.addEventListener('pointerdown', (e) => {
        if (viewpick.hidden) return;
        const t = e.target;
        if (t && t.closest && (t.closest('#viewpick') || t.closest('#fitbtn'))) return;
        closePick(false);
      }, true);
    }
    // ONE step to the presentation view on every screen (Nathan 2026-11-11):
    // the content takes the screen in Drag with the speaker inset, the page
    // goes full screen and a phone turns sideways where the browser lets it.
    const presentbtn = document.getElementById('presentbtn');
    if (presentbtn) {
      const pw = presentbtn.querySelector('.vb-word');
      if (pw) pw.textContent = __G.pure.uiText('viewPresent', 'Present');
      presentbtn.addEventListener('click', () => {
        __C.act.setView('drag', 'present');
        const de = document.documentElement;
        const full = !!(document.fullscreenElement || document.webkitFullscreenElement);
        const turn = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} };
        if (!full && de.requestFullscreen) de.requestFullscreen().then(turn, () => {}); else turn();
      });
    }
    if (vpFollow) vpFollow.addEventListener('click', () => {
      const on = vpFollow.getAttribute('aria-checked') !== 'true';
      if (__G.meetViewMode) __G.meetViewMode.saveFollow(__C.model.apps.viewStore(), on);
      if (fsview.classList.contains('on') && fsInlineNow) {
        if (on) { fsSel = 'auto'; fsAutoPid = null; fsAutoKey = null; fsFollow = null; }
        else fsSel = fsmain.dataset.key || null; // pin whoever is on the big view now
        fsRefresh();
      }
      paintFit();
    });
    // An app or a broadcast that starts or stops while Focus is chosen.
    try { new MutationObserver(() => { try { __C.act.stale('focus'); } catch (e) {} }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    yield 620;
    const CT_ICONS = {
      present: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="13" rx="2"/><rect x="14" y="11" width="5.5" height="4.5" rx="1"/><path d="M8 21h8"/></svg>',
      all: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="8.5" height="6" rx="1.2"/><rect x="13" y="5" width="8.5" height="6" rx="1.2"/><rect x="2.5" y="13" width="8.5" height="6" rx="1.2"/><rect x="13" y="13" width="8.5" height="6" rx="1.2"/></svg>',
      tabs: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8h7l1.5-3h10.5"/><rect x="2.5" y="8" width="19" height="11" rx="1.5"/></svg>',
      bring: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="8" r="2.5"/><circle cx="17" cy="8" r="2.5"/><path d="M2.5 18c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4M12.5 18c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4"/></svg>',
      faces: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="14" width="5.5" height="5.5" rx="1.2"/><rect x="9.25" y="14" width="5.5" height="5.5" rx="1.2"/><rect x="16" y="14" width="5.5" height="5.5" rx="1.2"/><path d="M4 10l8-5 8 5"/></svg>',
      exit: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    };
    // The content area's DOM half and this screen's own state of it (the core keeps the data half, read as __C.model.content.CT()).
    let ctv = null;
    function ctInit() {
      if (ctv) return __C.model.content.CT();
      const feed = document.getElementById('feed');
      if (!feed || !window.GifOS || !GifOS.meetContent || !GifOS.meetAgenda) return null;
      const el = document.createElement('div');
      el.id = 'ctarea'; el.className = 'ctarea'; el.hidden = true;
      const bar = document.createElement('div'); bar.className = 'ct-bar';
      const tabs = document.createElement('div'); tabs.className = 'ct-tabs'; tabs.setAttribute('role', 'tablist');
      const tools = document.createElement('div'); tools.className = 'ct-tools';
      bar.appendChild(tabs); bar.appendChild(tools);
      const body = document.createElement('div'); body.className = 'ct-body';
      const exit = document.createElement('button'); exit.type = 'button'; exit.className = 'ct-exit'; exit.hidden = true; exit.innerHTML = CT_ICONS.exit;
      exit.addEventListener('click', () => ctPresent(false, 'exit'));
      el.appendChild(bar); el.appendChild(body); el.appendChild(exit);
      feed.appendChild(el);
      ctv = {
        el, bar, tabs, tools, body, exit, panes: new Map(), plan: null,
        present: false, presentFs: false, facesHidden: false, focusC: false,
        lastSig: '', phone: false, rect: null,
      };
      __C.act.ctStart();
      try { ctv.facesHidden = localStorage.getItem('meet.content.v1.faces') === 'off'; } catch (e) {}
      // Scroll moves the area with the page; the app pane is fixed and follows it.
      feed.addEventListener('scroll', () => { if (__C.model.content.CT() && __C.model.content.CT().items.length && window.__meetGallery === 'scroll') { try { contentPlace(ctv.phone); ctPinApp(); } catch (e) {} } }, { passive: true });
      document.addEventListener('keydown', (e) => {
        if (!__C.model.content.CT()) return;
        if (e.key === 'Escape' && ctv.present) { e.preventDefault(); ctPresent(false, 'esc'); }
      });
      document.addEventListener('fullscreenchange', () => {
        if (__C.model.content.CT() && ctv.present && ctv.presentFs && !document.fullscreenElement) ctPresent(false, 'fs-exit');
      });
      // Double-click (or double-tap) the content: presentation view, and back.
      body.addEventListener('dblclick', (e) => {
        if (e.target && e.target.closest && e.target.closest('input,button,textarea,select,.ag-list')) return;
        ctPresent(!(ctv.present || (document.getElementById('presentbtn') && window.__meetView === 'drag')), 'dblclick');
      });
      return __C.model.content.CT();
    }
    yield 628;
    function ctPaintAgendaBtn() {
      const ab = document.getElementById('agendabtn');
      if (!ab) return;
      const show = __C.model.content.ctAgHidden() && !!(__C.model.content.CT().ag && __C.model.content.CT().ag.items.length);
      const word = show ? __G.pure.ctText('agShow', 'Show agenda') : __G.pure.ctText('agendaBtn', 'Agenda');
      if (ab.textContent !== word) ab.textContent = word;
    }
    yield 634;
    function ctFocusOnContent() {
      return !!(__C.model.content.CT() && window.__meetView === 'focus' && fsview.classList.contains('on') && fsInlineNow && String(fsmain.dataset.key || '').indexOf('content:') === 0);
    }

    // ---- the tile the layout places (one share slot), and its options ----
    function ctAspect(it, w, pane) {   // pane: the view's pane for it (a screen's aspect is its picture's)
      if (it.kind === 'screen') {
        const v = pane && pane.querySelector('video');   // the view's own element: its picture's size
        if (v && v.videoWidth > 0 && v.videoHeight > 0) return v.videoWidth / v.videoHeight;
        return 16 / 9;
      }
      if (it.kind === 'agenda') {
        // As tall as its list, at least a quarter of the width.
        const CT = __C.model.content.CT();
        const n = (CT.ag && CT.ag.items.length) || 1;
        // A phone-wide pane wraps its buttons under the count line and puts Stop for everyone under the list: two more rows.
        const h = Math.max(220, 150 + n * 44 + (CT.agEdit ? 120 : 0) + ((w || 800) < 560 ? 100 : 0));
        return Math.max(0.6, (w || 800) / h);
      }
      return 0; // the app fills what it is given
    }
    function contentTile(phone) {
      if (!__C.model.content.CT() || !__C.model.content.CT().items.length) { if (__C.model.content.CT()) { ctv.el.hidden = true; document.body.classList.remove('ct-on', 'ct-app-off', 'ct-present'); } return null; }
      ctv.phone = !!phone;
      // Presentation view, Focus and the Stage view place the area themselves:
      // it takes no share slot in the gallery under them.
      if (ctv.present || ctFocusOnContent() || svOn()) return null;
      const scroll = window.__meetGallery === 'scroll';
      const t = { id: 'stage:content', el: ctv.el, tier: 'row', stage: true, share: true, kind: 'app', fill: true, content: true, pz: 'stage:content' };
      if (scroll) {
        t.stackH = (w, maxH) => {
          const asp = __C.model.content.CT().items.map((it) => ctAspect(it, w, ctv.panes.get(it.key)) || GifOS.meetContent.stackAspect(it, w, window.innerHeight));
          return GifOS.meetContent.stack({ x: 0, y: 0, w: w, h: maxH }, asp, 8).h;
        };
      }
      return t;
    }
    function contentOpts(phone) {
      const v = window.__meetView || 'fit';
      // A phone editing the agenda gives it the screen (the faces come back with Done): with the keyboard up, the
      // faces left the form no room and covered Add item.
      const it0IsAgenda = () => { try { const sel = __C.model.content.CT().items.find((i) => i.key === __C.model.content.CT().st.sel); return !!sel && sel.kind === 'agenda'; } catch (e) { return false; } };
      // Drag is the meeting's own layout (the content takes the screen, the
      // people inset); a phone's Fit is the content full with a face strip.
      // R2: an agenda needs only its list (and the tab row); a screen or an
      // app is sized by its aspect in the zones. The rest goes to the faces.
      let needH = 0, app = false;
      try {
        const it = __C.model.content.CT() && __C.model.content.CT().st && !__C.model.content.CT().st.all ? __C.model.content.CT().items.find((i) => i.key === __C.model.content.CT().st.sel) : null;
        // The list's own height (ctAspect) at the width it will have: a phone-wide pane wraps more rows.
        const pw = phone ? Math.max(1, window.innerWidth) : 1000;
        if (it && it.kind === 'agenda') needH = Math.round(pw / ctAspect(it, pw, ctv.panes.get(it.key)));
        app = !!(it && it.kind === 'app');
      } catch (e) {}
      // Beside the faces (a wide screen) a list reads well at a column's width; the faces take the rest.
      const needW = needH ? 640 : 0;
      return { phone: !!phone && v !== 'scroll' && v !== 'drag', hideFaces: !!(__C.model.content.CT() && (ctv.facesHidden || (__C.model.content.CT().agEdit && it0IsAgenda())) && phone), needH: needH > 40 ? needH : 0, needW: needW, app: app };
    }

    // ---- panes ----
    function ctPane(it) {
      let p = ctv.panes.get(it.key);
      if (p) return p;
      p = document.createElement('div');
      p.className = 'ct-pane'; p.dataset.key = it.key; p.dataset.kind = it.kind;
      p.setAttribute('role', 'tabpanel');
      if (it.kind === 'screen') {
        const v = document.createElement('video');
        v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', '');
        v.addEventListener('loadedmetadata', () => { try { layout(); } catch (e) {} });
        v.addEventListener('resize', () => { try { layout(); } catch (e) {} });
        const cap = document.createElement('div'); cap.className = 'ct-cap';
        p.appendChild(v); p.appendChild(cap);
      } else if (it.kind === 'agenda') {
        p.classList.add('ag');
      } else {
        // The app's own pane is pinned over this box (moving an iframe reloads it).
        p.classList.add('ct-appbox');
      }
      ctv.body.appendChild(p);
      ctv.panes.set(it.key, p);
      return p;
    }
    yield 640;
    function ctPaintScreen(p, it) {
      const v = p.querySelector('video');
      // The pane's video is a 'share' sink: the media plane binds the share's picture (my own capture, else the sharer's
      // stage feed, else the stage strip) and wears the room's blur for its sharer on it (receiver-side blur, ONEFACE S5).
      // It answers where the picture comes from.
      const src = v ? __C.act.sink(v, { role: 'share', id: it.sid }) : null;
      p.dataset.src = src ? src.from : 'none';
      try { const held = !it.mine && __C.model.net.turnHeld(it.sid); pauseNote(p, held, held ? shareFirewallWords(it.name) : ''); } catch (e) {}
      const cap = p.querySelector('.ct-cap');
      if (cap) {
        const want = __G.pure.ctLabel(it);
        let lb = cap.querySelector('.ct-capnm');
        if (!lb) { lb = document.createElement('span'); lb.className = 'ct-capnm'; cap.appendChild(lb); }
        if (lb.textContent !== want) lb.textContent = want;
        let stop = cap.querySelector('.ct-stop');
        if (it.mine && !stop) {
          stop = document.createElement('button'); stop.type = 'button'; stop.className = 'ct-stop';
          stop.addEventListener('click', () => { try { __C.act.share(false, __G.pure.ctText('ctStopShare', 'Stop sharing')); } catch (e) {} });
          cap.appendChild(stop);
        } else if (!it.mine && stop) stop.remove();
        if (stop) stop.textContent = __G.pure.ctText('ctStopShare', 'Stop sharing');
      }
    }

    // ---- the tab bar ----
    function ctPaintBar(plan) {
      const MC = GifOS.meetContent;
      const st = __C.model.content.CT().st;
      const have = new Map();
      for (const b of Array.from(ctv.tabs.children)) have.set(b.dataset.key, b);
      let pos = 0;
      const sv = svOn() ? svSt().plan : null;
      const FACES = GifOS.meetViewMode.stage.FACES;
      const list = sv ? __C.model.content.CT().items.concat(sv.list.some((t) => t.key === FACES) ? [{ key: FACES, kind: 'faces' }] : []) : __C.model.content.CT().items;
      for (const it of list) {
        let b = have.get(it.key);
        if (!b) {
          b = document.createElement('button');
          b.type = 'button'; b.className = 'ct-tab'; b.dataset.key = it.key; b.setAttribute('role', 'tab');
          b.innerHTML = '<span class="ct-tabnm"></span><span class="ct-tabtime"></span><span class="ct-dot" aria-hidden="true"></span>';
          const key = it.key;
          b.addEventListener('click', () => svTab(key, 'tab'));
          b.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const list = Array.from(ctv.tabs.children);
            const i = list.indexOf(b);
            const n = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
            if (n) { e.preventDefault(); n.focus(); svTab(n.dataset.key, 'key'); }
          });
        }
        have.delete(it.key);
        if (ctv.tabs.children[pos] !== b) ctv.tabs.insertBefore(b, ctv.tabs.children[pos] || null);
        pos++;
        const label = it.kind === 'faces' ? svFacesWord() : __G.pure.ctLabel(it);
        const nm = b.querySelector('.ct-tabnm');
        if (nm.textContent !== label) nm.textContent = label;
        const sel = sv ? it.key === sv.show : plan.show.indexOf(it.key) >= 0 && (plan.show.length === 1 || st.all);
        const on = sv ? it.key === sv.show : st.all ? plan.show.indexOf(it.key) >= 0 : it.key === st.sel;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = (sv ? it.key === sv.show : it.key === st.sel) ? 0 : -1;
        const dot = it.kind !== 'faces' && !on && MC.badged(st, it.key);
        b.classList.toggle('changed', dot);
        b.setAttribute('aria-label', dot ? __G.pure.ctText('ctChanged', '{tab}, changed', { tab: label }) : label);
        b.dataset.sel = sel ? '1' : '0';
        const tm = b.querySelector('.ct-tabtime');
        const t = it.kind === 'agenda' ? __C.model.content.ctAgendaShortTime() : '';
        if (tm.textContent !== t) tm.textContent = t;
        tm.classList.toggle('over', it.kind === 'agenda' && __C.model.content.ctAgendaOver());
      }
      for (const b of have.values()) b.remove();
      // Tools: bring everyone, see everything, faces (phone), presentation view.
      const selIt = (sv && sv.show === FACES) ? null : (__C.model.content.CT().items.find((i) => i.key === st.sel) || null);
      const mayBring = !!(selIt && __C.model.content.mayBring(selIt.key));   // the core's rule (ctMayBring), the same one an order I receive meets
      ctTool('bring', mayBring && !st.all, CT_ICONS.bring, __G.pure.ctText('ctBring', 'Bring everyone here'), __G.pure.ctText('ctBringTip', 'Everyone in the meeting switches to this tab. They can switch back.'), () => __C.act.contentBring(st.sel));
      ctTool('all', __C.model.content.CT().items.length > 1 && !sv, st.all ? CT_ICONS.tabs : CT_ICONS.all, st.all ? __G.pure.ctText('ctTabs', 'One at a time') : __G.pure.ctText('ctSeeAll', 'See everything'), st.all ? __G.pure.ctText('ctTabsTip', 'Show one tab at a time') : __G.pure.ctText('ctSeeAllTip', 'Show every tab side by side'), () => { st.all = !st.all; __C.act.trace('content', 'all', { on: st.all }); GifOS.meetContent.sync(st, __C.model.content.CT().items); try { layout(); } catch (e) {} });
      ctTool('faces', ctv.phone && window.__meetView !== 'drag' && !sv, CT_ICONS.faces, ctv.facesHidden ? __G.pure.ctText('ctShowFaces', 'Show faces') : __G.pure.ctText('ctHideFaces', 'Hide faces'), '', () => {
        ctv.facesHidden = !ctv.facesHidden;
        try { localStorage.setItem('meet.content.v1.faces', ctv.facesHidden ? 'off' : 'on'); } catch (e) {}
        __C.act.trace('content', 'faces', { hidden: ctv.facesHidden });
        try { layout(); } catch (e) {}
      }, ctv.facesHidden);
      ctTool('present', !sv, CT_ICONS.present, __G.pure.ctText('ctPresent', 'Presentation view'), __G.pure.ctText('ctPresentTip', 'Fill the screen with this tab and the speaker in the corner (double-click works too)'), () => ctPresent(true, 'button'));
    }
    function ctTool(id, show, icon, word, tip, act, pressed) {
      let b = ctv.tools.querySelector('[data-tool="' + id + '"]');
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.className = 'ct-tool'; b.dataset.tool = id;
        b.innerHTML = '<span class="ct-ic"></span><span class="ct-word"></span>';
        b.addEventListener('click', () => { if (b._act) b._act(); });
        ctv.tools.appendChild(b);
      }
      b._act = act;
      b.hidden = !show;
      const ic = b.querySelector('.ct-ic');
      if (ic.dataset.icon !== icon) { ic.innerHTML = icon; ic.dataset.icon = icon; }
      const wd = b.querySelector('.ct-word');
      if (wd.textContent !== word) wd.textContent = word;
      b.setAttribute('aria-label', word);
      if (tip) b.title = tip; else b.removeAttribute('title');
      if (pressed != null) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    }
    yield 644;

    // ---- placing the area and its panes (after the layout placed the tile) ----
    function ctPinApp() {
      const pane = document.getElementById('apppane');
      const seat = document.getElementById('appseat');
      if (!pane || !seat) return;
      for (const [k, v] of [['--seat-x', 'left'], ['--seat-y', 'top'], ['--seat-w', 'width'], ['--seat-h', 'height']]) {
        if (seat.style[v]) pane.style.setProperty(k, seat.style[v]);
      }
    }
    function contentPlace(phone) {
      if (!__C.model.content.CT()) return;
      const MC = GifOS.meetContent;
      const el = ctv.el;
      const body = document.body;
      if (!__C.model.content.CT().items.length) {
        el.hidden = true;
        body.classList.remove('ct-on', 'ct-app-off', 'ct-present', 'ct-tabs');
        for (const p of ctv.panes.values()) { const v = p.querySelector('video'); if (v) __C.act.unsink(v); p.remove(); }
        ctv.panes.clear();
        return;
      }
      body.classList.add('ct-on');
      // Panes for the items now; drop the ones whose item ended.
      const keys = new Set(__C.model.content.CT().items.map((i) => i.key));
      for (const [k, p] of ctv.panes) if (!keys.has(k)) { const v = p.querySelector('video'); if (v) __C.act.unsink(v); p.remove(); ctv.panes.delete(k); }
      for (const it of __C.model.content.CT().items) ctPane(it);
      // The box: the tile the layout placed, the whole screen in
      // presentation view, or the big view of Focus.
      const feed = document.getElementById('feed');
      const fr = feed ? feed.getBoundingClientRect() : { left: 0, top: 0 };
      let box = null, fixed = false;
      const focusC = ctFocusOnContent();
      const sv = svOn() ? svPlan() : null;
      if (sv) {
        // The Stage view: the whole screen; with the faces picked only the tab strip is the area's.
        if (sv.show === GifOS.meetViewMode.stage.FACES) box = sv.tabs ? { x: 0, y: 0, w: window.innerWidth, h: sv.bar.y + sv.bar.h } : null;
        else box = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
        fixed = true;
      } else if (ctv.present) {
        box = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }; fixed = true;
      } else if (focusC) {
        // R4: Focus keeps everyone. The item takes the big view and stops at
        // the face strip (down the side when wide, across the bottom when tall).
        const r = fsmain.getBoundingClientRect();
        box = { x: r.left, y: r.top, w: r.width, h: r.height }; fixed = true;
        const st = document.getElementById('fsstrip');
        if (st && st.getClientRects().length && getComputedStyle(st).display !== 'none' && st.children.length) {
          const sr = st.getBoundingClientRect();
          if (sr.width >= r.width - 1) box.h = Math.max(1, Math.round(sr.top - r.top));
          else box.w = Math.max(1, Math.round(sr.left - r.left));
        }
      } else if (!el.classList.contains('comfy-off') && el.style.width) {
        box = { x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0, w: parseFloat(el.style.width) || 0, h: parseFloat(el.style.height) || 0 };
      }
      if (!box || !(box.w > 0) || !(box.h > 0)) {
        el.hidden = true;
        body.classList.add('ct-app-off');
        return;
      }
      el.hidden = false;
      el.classList.toggle('ct-fixed', fixed);
      // Fixed (presentation view, Focus) the area lives on the body, above
      // every layer of the meeting; in the gallery it lives in the feed.
      const home = fixed ? document.body : feed;
      if (home && el.parentNode !== home) home.appendChild(el);
      body.classList.toggle('ct-present', !!ctv.present);
      if (fixed) {
        el.style.position = 'fixed';
        el.style.left = box.x + 'px'; el.style.top = box.y + 'px'; el.style.width = box.w + 'px'; el.style.height = box.h + 'px';
        el.classList.remove('comfy-off');
      }
      const view = sv ? 'stage' : ctv.present ? 'present' : (focusC ? 'focus' : (window.__meetGallery === 'scroll' ? 'scroll' : (window.__meetView || 'fit')));
      let plan;
      if (sv) plan = { tabs: sv.tabs, show: sv.show && sv.show !== GifOS.meetViewMode.stage.FACES ? [sv.show] : [], stack: false };
      else if (ctv.present) plan = { tabs: false, show: [__C.model.content.CT().st.sel || __C.model.content.CT().items[0].key], stack: false };
      else if (focusC) plan = { tabs: false, show: [String(fsmain.dataset.key).slice(8)], stack: false };
      else plan = MC.plan({ view: view, keys: __C.model.content.CT().items.map((i) => i.key), sel: __C.model.content.CT().st.sel, all: __C.model.content.CT().st.all });
      ctv.plan = plan;
      body.classList.toggle('ct-tabs', !!plan.tabs);
      ctv.bar.hidden = !plan.tabs;
      // The tab bar starts under the meeting's header chip when the area
      // runs up under it (a phone: the feed starts at the top edge).
      let barTop = sv && sv.bar ? sv.bar.y : 0;
      if (plan.tabs && !fixed) {
        const chip = document.querySelector('.topchip');
        if (chip && chip.getClientRects().length && getComputedStyle(chip).display !== 'none') {
          const cr = chip.getBoundingClientRect();
          const top = fr.top + box.y - (feed ? feed.scrollTop : 0);
          if (cr.bottom > top && cr.top < top + 60) barTop = Math.min(Math.round(box.h / 3), Math.ceil(cr.bottom - top + 4));
        }
      }
      ctv.bar.style.top = barTop + 'px';
      const barH = plan.tabs ? barTop + (sv ? sv.bar.h : (phone ? 44 : 48)) : 0;
      const inner = { x: 0, y: barH, w: box.w, h: Math.max(1, box.h - barH) };
      const shown = plan.show.map((k) => __C.model.content.CT().items.find((i) => i.key === k)).filter(Boolean);
      const asp = shown.map((it) => ctAspect(it, inner.w, ctv.panes.get(it.key)));
      let rects;
      if (plan.stack) rects = MC.stack(inner, asp.map((a, i) => a || MC.stackAspect(shown[i], inner.w, window.innerHeight)), 8).rects;
      else if (shown.length > 1) rects = MC.grid(inner, asp, 8);
      else rects = [inner];
      // The app's box in screen terms (the pane is fixed).
      const toScreen = (r) => fixed ? { x: box.x + r.x, y: box.y + r.y, w: r.w, h: r.h }
        : { x: fr.left + box.x + r.x - (feed ? feed.scrollLeft : 0), y: fr.top + box.y + r.y - (feed ? feed.scrollTop : 0), w: r.w, h: r.h };
      let appShown = false;
      // The app's pane is pinned on this stand-in (ctPinApp).
      const seatApp = (r) => {
        const seat = document.getElementById('appseat');
        const s = toScreen(r);
        if (seat) {
          seat.style.position = 'absolute';
          seat.style.left = s.x + 'px'; seat.style.top = s.y + 'px'; seat.style.width = s.w + 'px'; seat.style.height = s.h + 'px';
        }
      };
      for (const it of __C.model.content.CT().items) {
        const p = ctv.panes.get(it.key);
        const i = shown.indexOf(it);
        // An app under another tab is hidden, not sizeless. It keeps the window it had; one that starts hidden gets the
        // content area (the Stage view with the faces picked: the screen under the tabs).
        if (i < 0) {
          p.hidden = true;
          const seat = it.kind === 'app' && document.getElementById('appseat');
          if (seat && !seat.style.width) {
            seatApp(sv && sv.show === GifOS.meetViewMode.stage.FACES ? { x: 0, y: barH, w: box.w, h: Math.max(1, window.innerHeight - barH) } : inner);
            ctPinApp();
          }
          continue;
        }
        const r = rects[i];
        p.hidden = false;
        p.style.left = r.x + 'px'; p.style.top = r.y + 'px'; p.style.width = r.w + 'px'; p.style.height = r.h + 'px';
        // With no tab bar (Scroll, Focus) each item carries its own
        // presentation view button: still one tap from anywhere.
        let pv = p.querySelector(':scope > .ct-pview');
        if (!plan.tabs && !ctv.present && !sv) {
          if (!pv) {
            pv = document.createElement('button'); pv.type = 'button'; pv.className = 'ct-pview'; pv.innerHTML = CT_ICONS.present;
            const key = it.key;
            pv.addEventListener('click', () => { GifOS.meetContent.select(__C.model.content.CT().st, key); ctPresent(true, 'pane'); });
            p.appendChild(pv);
          }
          pv.setAttribute('aria-label', __G.pure.ctText('ctPresent', 'Presentation view')); pv.title = __G.pure.ctText('ctPresent', 'Presentation view');
          pv.hidden = false;
        } else if (pv) pv.hidden = true;
        if (it.kind === 'screen') ctPaintScreen(p, it);
        else if (it.kind === 'agenda') ctPaintAgenda(p);
        else if (it.kind === 'app') {
          appShown = true;
          seatApp(r);
        }
      }
      // Screens that are not shown let go of their picture (one sink less).
      for (const it of __C.model.content.CT().items) {
        if (it.kind !== 'screen' || shown.indexOf(it) >= 0) continue;
        const p = ctv.panes.get(it.key); const v = p && p.querySelector('video');
        if (v && v._vt) { v.srcObject = null; v._vt = null; }
      }
      body.classList.toggle('ct-app-off', !appShown);
      if (appShown) ctPinApp();
      if (plan.tabs) ctPaintBar(plan);
      ctv.exit.hidden = !ctv.present;
      if (ctv.present) { ctv.exit.setAttribute('aria-label', __G.pure.ctText('ctExitPresent', 'Exit presentation view')); ctv.exit.title = __G.pure.ctText('ctExitPresent', 'Exit presentation view'); }
      const sig = view + '|' + plan.show.join(',') + '|' + Math.round(box.w) + 'x' + Math.round(box.h) + '|' + (__C.model.content.CT().st.all ? 'all' : 'one');
      if (sig !== ctv.lastSig) { ctv.lastSig = sig; __C.act.trace('content', 'place', { view: view, show: plan.show.slice(), tabs: !!plan.tabs, box: [Math.round(box.x), Math.round(box.y), Math.round(box.w), Math.round(box.h)] }); }
      __C.act.agendaTick();
    }
    yield 647;
    // Focus moved on or off a content tab: the area goes back to the gallery,
    // or onto the big view.
    function ctFocusSync() {
      if (!__C.model.content.CT()) return;
      const on = ctFocusOnContent();
      if (on) {
        const k = String(fsmain.dataset.key).slice(8);
        if (__C.model.content.CT().st.sel !== k) GifOS.meetContent.select(__C.model.content.CT().st, k);
        if (!ctv.focusC) { ctv.focusC = true; __C.act.trace('content', 'focus-content', { key: k }); try { layout(); } catch (e) {} }
        else contentPlace(ctv.phone);
      } else if (ctv.focusC) {
        ctv.focusC = false;
        __C.act.trace('content', 'focus-content', { key: null });
        if (!ctv.present) { ctv.el.classList.remove('ct-fixed'); ctv.el.style.position = ''; }
        try { layout(); } catch (e) {}
      }
    }

    // ---- presentation view: one tap, the item fills the screen, the speaker inset ----
    function ctPresent(on, why) {
      // The meeting's Present is the one presentation view (Drag: the content
      // takes the screen, the people inset; full screen; sideways where the
      // browser allows). The tab bar's button and a double-click take it.
      const pb = document.getElementById('presentbtn');
      if (pb) {
        if (on) { __C.act.trace('content', 'present', { on: true, why: why || '', key: __C.model.content.CT() && __C.model.content.CT().st.sel }); pb.click(); }
        else if (window.__meetView === 'drag' && typeof window.__meetSetView === 'function') {
          try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) {}
          window.__meetSetView('fit', 'present-exit');
        }
        return;
      }
      if (!__C.model.content.CT() || !__C.model.content.CT().items.length) on = false;
      if (!__C.model.content.CT() || !!ctv.present === !!on) return;
      ctv.present = !!on;
      __C.act.trace('content', 'present', { on: ctv.present, why: why || '', key: __C.model.content.CT().st.sel });
      if (on) {
        // The document holds the screen (never the area itself: the app's pane
        // and the sheets live outside it). A phone turns sideways where the
        // browser allows it.
        const own = !document.fullscreenElement && document.documentElement.requestFullscreen;
        ctv.presentFs = false;
        if (own) {
          try {
            document.documentElement.requestFullscreen().then(() => {
              ctv.presentFs = true;
              try { if (screen.orientation && screen.orientation.lock && ctv.phone) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {}
            }).catch(() => {});
          } catch (e) {}
        }
      } else {
        try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
        if (ctv.presentFs && document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen().catch(() => {}); } catch (e) {} }
        ctv.presentFs = false;
        ctv.el.classList.remove('ct-fixed');
        ctv.el.style.position = '';
      }
      document.body.classList.toggle('ct-present', ctv.present);
      try { layout(); } catch (e) {}
      if (on) { try { ctv.exit.focus(); } catch (e) {} }
    }
    yield 664;
    // The agenda's clock tick (the core runs it while an agenda item is current): the pane's clock and the tab bar's.
    function ctAgendaTickPaint() {
      if (!ctv) return;
      const p = ctv.panes.get('agenda');
      if (p && !p.hidden) ctPaintAgendaClock(p);
      if (ctv.plan && ctv.plan.tabs) ctPaintBar(ctv.plan);
    }
    // Faces hidden beside the content (a test hook asks: window.__meetContentDo.faces).
    function ctFaces(hidden) { if (ctv) { ctv.facesHidden = !!hidden; try { layout(); } catch (e) {} } }
    function ctPaintAgendaClock(p) {
      const MA = GifOS.meetAgenda;
      const c = __C.model.content.ctAgendaClock();
      const now = p.querySelector('.ag-now');
      if (!now) return;
      now.hidden = !c;
      if (!c) return;
      const t = now.querySelector('.ag-nowt');
      if (t.textContent !== c.item.t) t.textContent = c.item.t;
      const bar = now.querySelector('.ag-bar');
      const fill = now.querySelector('.ag-fill');
      const left = now.querySelector('.ag-left');
      bar.hidden = !c.timed;
      if (c.timed) {
        fill.style.width = Math.round(c.frac * 100) + '%';
        now.classList.toggle('over', c.over > 0);
        left.textContent = c.over > 0 ? __G.pure.ctText('agOver', '{t} over', { t: MA.mmss(c.over) }) : __G.pure.ctText('agLeft', '{t} left', { t: MA.mmss(c.left) });
      } else {
        now.classList.remove('over');
        left.textContent = MA.mmss(c.ms);
      }
    }
    // ---- the Stage view (Nathan 2026-11-25): only the Stage, full screen, portrait or landscape ----
    // Picked next to Scroll, Fit, Drag and Focus while the Stage carries something: the content items (screens, the
    // app, the agenda) and the Stage's own pictures (the people on it, a rebroadcast; a broadcast's whole Stage). One
    // fills the screen at its own aspect; several get a tab strip under the top bar. The view moves the pictures this
    // page already draws (the same elements): nothing is sent, and each picture keeps its blur, its name and its talking
    // frame. The top bar, the captions and the floating bar stay over it and reserve nothing. The rules (which tabs,
    // which one shows, the box) are GifOS.meetViewMode.stage; the full screen is the view kit's.
    function svSt() {
      return svSt.o || (svSt.o = { avail: false, faces: [], sel: null, plan: null, drawn: false, fs: '', on: new Set(), rz: 0, sig: '' });
    }
    function svOn() { return window.__meetView === 'stage'; }
    // The gallery pass names the Stage's own pictures it drew (per-person Stage views, or the Stage strip).
    function svFaces(list) { svSt().faces = list; }
    function svFacesWord() { return __G.pure.uiText('svFaces', 'Faces'); }
    // People on the Stage who are pictures here: a screen sharer's picture is the screen's own tab. A broadcast's
    // Stage is one picture (its strip), whoever is on it.
    function svFacesN() {
      let stg = [];
      try { stg = __C.model.stage.ids() || []; } catch (e) { stg = []; }
      if (document.body.classList.contains('broadcast')) return stg.length;
      let shr = [];
      try { shr = __C.model.share.screenSharers() || []; } catch (e) { shr = []; }
      return stg.filter((id) => shr.indexOf(id) < 0).length;
    }
    function svTabs() {
      const body = document.body;
      const bc = body.classList.contains('broadcast');
      if (!bc && !body.classList.contains('comfy')) return [];
      const content = [];
      if (!bc && __C.model.content.CT()) for (const it of __C.model.content.CT().items) content.push({ key: it.key, kind: it.kind, label: '' });
      return GifOS.meetViewMode.stage.tabs({ content: content, faces: { n: svFacesN(), label: svFacesWord() } });
    }
    function svPlan() {
      const S = svSt();
      const list = svTabs();
      let top = 0;
      const th = document.getElementById('tophead');
      if (th && th.getClientRects().length) top = Math.max(0, Math.ceil(th.getBoundingClientRect().bottom));
      const phone = window.innerWidth < 600 || window.innerHeight < 500;
      const cur = __C.model.content.CT() && __C.model.content.CT().st ? __C.model.content.CT().st.sel : null;
      const p = GifOS.meetViewMode.stage.plan(list, S.sel, cur, window.innerWidth, window.innerHeight, top, phone ? 44 : 48);
      p.list = list;
      S.plan = p;
      return p;
    }
    // A tab of the Stage view's strip (a content tab outside it picks the content area's tab as before).
    function svTab(key, why) {
      const FACES = GifOS.meetViewMode.stage.FACES;
      if (!svOn()) { if (key !== FACES) __C.act.contentSelect(key, why); return; }
      const S = svSt();
      S.sel = key === FACES ? FACES : null;
      __C.act.trace('content', 'stage-tab', { key: key, why: why || '' });
      if (key !== FACES) __C.act.contentSelect(key, why);
      try { layout(); } catch (e) {}
    }
    // The one video the view shows (the full screen a phone that only lets a video go full screen can take).
    function svFsVideo() {
      const S = svSt();
      if (document.body.classList.contains('broadcast')) return document.querySelector('#stagefeed .rowtile video');
      const p = S.plan;
      if (!p || !p.show) return null;
      if (p.show === GifOS.meetViewMode.stage.FACES) {
        const fs = S.faces.filter((f) => f.el && f.el.isConnected);
        return fs.length === 1 ? fs[0].el.querySelector('video') : null;
      }
      const pane = __C.model.content.CT() && ctv.panes.get(p.show);
      return pane ? pane.querySelector('video') : null;
    }
    // Clear to this viewer: no blur class and no filter on the picture or the boxes around it.
    function svClear(v) {
      if (!v) return false;
      for (let el = v, i = 0; el && i < 4; el = el.parentElement, i++) {
        if (__C.model.media.faceShown(el)) return false;
        try { const f = getComputedStyle(el).filter; if (f && f !== 'none') return false; } catch (e) { return false; }
      }
      return true;
    }
    function svFullscreen() {
      const S = svSt();
      const v = svFsVideo();
      S.fs = (GifOS.viewKit && GifOS.viewKit.fullscreen.enterStage) ? GifOS.viewKit.fullscreen.enterStage(v, svClear(v)) : '';
      __C.act.trace('content', 'stage', { on: true, fs: S.fs || 'layout', show: S.plan ? S.plan.show : null });
    }
    // Left the Stage view (picked another view, or the Stage emptied): the pictures go back to the gallery's layout,
    // and a full screen the view took is given back.
    function svLeft() {
      const S = svSt();
      if (!S.drawn) return;
      S.drawn = false; S.sel = null; S.sig = '';
      document.body.classList.remove('sv-live', 'sv-tabs', 'sv-faces');
      for (const el of S.on) el.classList.remove('sv-on');
      S.on = new Set();
      const fs = S.fs; S.fs = '';
      if ((fs === 'page' || fs === 'video') && GifOS.viewKit && GifOS.viewKit.fullscreen.leaveStage) GifOS.viewKit.fullscreen.leaveStage(svFsVideo);
      __C.act.trace('content', 'stage', { on: false });
    }
    // After every layout: is the view offered, and, while it is on, what fills the screen.
    function svPlace() {
      const S = svSt();
      const body = document.body;
      const FACES = GifOS.meetViewMode.stage.FACES;
      const list = svTabs();
      const avail = GifOS.meetViewMode.stage.on(list);
      if (avail !== S.avail) { S.avail = avail; body.classList.toggle('sv-avail', avail); try { paintFit(); } catch (e) {} }
      if (!svOn()) return;
      if (!avail) { if (typeof window.__meetLeaveStage === 'function') window.__meetLeaveStage('stage-empty'); return; }
      const p = svPlan();
      S.drawn = true;
      body.classList.add('sv-live');
      body.classList.toggle('sv-tabs', !!p.tabs);
      const facesShown = p.show === FACES;
      body.classList.toggle('sv-faces', facesShown);
      const want = new Set();
      const rects = [];
      if (facesShown && !body.classList.contains('broadcast')) {
        const feed = document.getElementById('feed');
        const fr = feed ? feed.getBoundingClientRect() : { left: 0, top: 0 };
        const fs = S.faces.filter((f) => f.el && f.el.isConnected);
        const asp = fs.map((f) => { const v = f.el.querySelector && f.el.querySelector('video'); return (v && v.videoWidth > 0 && v.videoHeight > 0) ? v.videoWidth / v.videoHeight : (f.aspect || 16 / 9); });
        const rs = GifOS.meetContent.grid(p.box, asp, fs.length > 1 ? 8 : 0);
        fs.forEach((f, i) => {
          const r = rs[i];
          if (!r) return;
          const st = f.el.style;
          st.position = 'absolute'; st.right = 'auto'; st.bottom = 'auto'; st.margin = '0'; st.display = '';
          st.left = Math.round(r.x - fr.left + (feed ? feed.scrollLeft : 0)) + 'px'; st.top = Math.round(r.y - fr.top + (feed ? feed.scrollTop : 0)) + 'px';
          st.width = r.w + 'px'; st.height = r.h + 'px';
          f.el.classList.remove('comfy-off');
          want.add(f.el);
          if (f.el.parentNode && f.el.parentNode.id === 'stagefeed') want.add(f.el.parentNode);
          rects.push([r.x, r.y, r.w, r.h]);
        });
      }
      for (const el of S.on) if (!want.has(el)) el.classList.remove('sv-on');
      for (const el of want) el.classList.add('sv-on');
      S.on = want;
      const sig = p.show + '|' + p.list.map((t) => t.key).join(',') + '|' + window.innerWidth + 'x' + window.innerHeight + '|' + JSON.stringify(rects);
      if (sig !== S.sig) { S.sig = sig; __C.act.trace('content', 'stage-place', { show: p.show, tabs: p.list.map((t) => t.key), box: [p.box.x, p.box.y, p.box.w, p.box.h], faces: rects }); }
    }
    // The meeting's one-second clock (through islandNoteTick): a Stage that filled or emptied with no repaint of its own (a step-down seen only in
    // the Stage strip) still offers, or leaves, the view within a beat.
    function svTick() {
      const S = svSt();
      const sig = svTabs().map((t) => t.key).join(',');
      if (sig === S.tick) return;
      S.tick = sig;
      if ((sig !== '') !== S.avail || svOn()) { try { layout(); } catch (e) {} }
    }
    // A turn of the phone or a new window size lays the view out again at once (the gallery waits for its own settle).
    function svResize() {
      if (!svOn()) return;
      const S = svSt();
      if (S.rz) return;
      S.rz = requestAnimationFrame(() => { S.rz = 0; try { layout(); } catch (e) {} });
    }
    window.addEventListener('resize', svResize);
    window.addEventListener('orientationchange', svResize);
    // DEBUG and tests: what the Stage view shows now.
    window.__meetStage = () => {
      const S = svSt(), p = S.plan, b = document.body;
      let fsEl = null;
      try { fsEl = document.fullscreenElement || document.webkitFullscreenElement || null; } catch (e) {}
      return { view: window.__meetView, avail: S.avail, on: svOn() && b.classList.contains('sv-live'), tabs: svTabs().map((t) => t.key), show: svOn() && p ? p.show : null,
        strip: !!(svOn() && p && p.tabs), box: p ? [p.box.x, p.box.y, p.box.w, p.box.h] : null, fs: S.fs, fullscreen: fsEl ? (fsEl.id || fsEl.tagName) : null,
        faces: Array.from(S.on).filter((el) => el.id !== 'stagefeed').map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }) };
    };
    // An agenda title: its own name, a counter, and a warning at 120 characters.
    // The limit stays 120. A paste that would pass it is kept to the limit and
    // the warning shows, so the cut is not silent.
    function ctAgWords(label, value) {
      const MA = GifOS.meetAgenda;
      const t = document.createElement('input');
      t.type = 'text'; t.className = 'ag-in-t'; t.maxLength = MA.MAX_T;
      t.value = value || '';
      t.setAttribute('aria-label', label);
      const count = document.createElement('span');
      count.className = 'ag-count';
      count.setAttribute('aria-live', 'polite');
      const warn = document.createElement('span');
      warn.className = 'ag-limit';
      warn.hidden = true;
      const paint = () => {
        const n = t.value.length;
        count.textContent = n + '/' + MA.MAX_T;
        const at = n >= MA.MAX_T;
        count.classList.toggle('at', at);
        warn.hidden = !at;
        if (at) warn.textContent = __G.pure.ctText('agAtLimit', '120 characters is the most an item can hold.');
      };
      t.addEventListener('beforeinput', (e) => {
        const data = e.data || '';
        if (!data) return;
        const start = t.selectionStart || 0, end = t.selectionEnd || 0;
        if (t.value.length - (end - start) + data.length > MA.MAX_T) {
          e.preventDefault();
          const room = MA.MAX_T - (t.value.length - (end - start));
          t.setRangeText(data.slice(0, Math.max(0, room)), start, end, 'end');
          paint();
        }
      });
      t.addEventListener('input', paint);
      paint();
      return { t, count, warn };
    }
    function ctAgBtn(cls, word, act, title) {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = word;
      if (title) b.title = title;
      b.addEventListener('click', act);
      return b;
    }
    // The agenda pane, painted again whenever its version, its rights or the
    // edit switch change (a clock tick only touches the clock).
    function ctPaintAgenda(p) {
      const MA = GifOS.meetAgenda;
      const a = __C.model.content.CT().ag || MA.empty(__C.model.me.myId());
      const may = __C.model.content.ctCanEditAgenda();
      const isOwner = !!(__C.model.content.CT().ag && __C.model.content.CT().ag.owner === __C.model.me.myId() && __C.model.content.CT().ag.items.length);
      const mayHand = MA.canHand(__C.model.content.CT().ag, __C.model.me.myId(), __C.model.content.ctAgCtx(__C.model.me.myId()));
      if (!may && __C.model.content.CT().agEdit) __C.act.agendaEdit(false);
      const sig = [MA.body(a), may ? 1 : 0, __C.model.content.CT().agEdit ? 1 : 0, mayHand ? 1 : 0, __G.pure.uiLang(), mayHand ? __C.model.members.ids().join(',') : ''].join('|');
      if (p._sig === sig) { ctPaintAgendaClock(p); return; }
      p._sig = sig;
      const keepPv = p.querySelector(':scope > .ct-pview');
      p.textContent = '';
      if (keepPv) p.appendChild(keepPv);
      const head = document.createElement('div'); head.className = 'ag-head';
      const h = document.createElement('h3'); h.className = 'ag-title'; h.textContent = __G.pure.ctText('ctAgenda', 'Agenda');
      head.appendChild(h);
      if (a.items.length) {
        const pos = document.createElement('span'); pos.className = 'ag-pos';
        const tot = MA.totalMin(a);
        pos.textContent = (a.cur >= 0 ? __G.pure.ctText('agPos', '{i} of {n}', { i: a.cur + 1, n: a.items.length }) : __G.pure.ctText('agNotStarted', 'Not started')) + (tot ? ' · ' + __G.pure.ctText('agTotal', '{n} min in all', { n: tot }) : '');
        head.appendChild(pos);
      }
      const tools = document.createElement('div'); tools.className = 'ag-tools';
      // Open-floor rooms: anyone but its owner may stop it for everyone, as with a shared app (the owner's own Stop is in Edit).
      // Stop for everyone is a room-wide act, so it sits under the list, away from Hide (this screen only).
      let stopAll = null;
      if (a.items.length && !__C.model.content.CT().agEdit && !isOwner && MA.canStop(__C.model.content.CT().ag, __C.model.me.myId(), __C.model.content.ctAgCtx(__C.model.me.myId())) && !__C.model.door.hasAdminRoom()) stopAll = ctAgBtn('ag-btn ag-stopall', __G.pure.ctText('agStopAll', 'Stop for everyone'), () => { __C.act.agendaPublish(MA.clear(__C.model.content.CT().ag, __C.model.me.myId()), 'stop-all').then((ok) => { if (ok) __C.act.say(__G.pure.ctText('agYouStopped', 'You stopped the agenda for everyone.')); }); }, __G.pure.ctText('agStopAllTip', 'Take the agenda off everyone\u2019s screen. Everyone sees that you did. Anyone can then share a new one.'));
      if (a.items.length && !__C.model.content.CT().agEdit) tools.appendChild(ctAgBtn('ag-btn ag-hide', __G.pure.ctText('agHide', 'Hide agenda'), () => __C.act.agendaHide(true), __G.pure.ctText('agHideTip', 'Hide the agenda on your screen only. Nothing is deleted, and everyone else still sees it.')));
      if (may && a.items.length && !__C.model.content.CT().agEdit) {
        if (a.cur > 0) tools.appendChild(ctAgBtn('ag-btn ag-back', __G.pure.ctText('agBack', 'Back'), () => __C.act.agendaPublish(MA.prev(__C.model.content.CT().ag, __C.model.me.myId()), 'back')));
        const last = a.cur >= a.items.length - 1;
        if (!last || a.cur < 0) tools.appendChild(ctAgBtn('ag-btn ag-next', a.cur < 0 ? __G.pure.ctText('agStart', 'Start') : __G.pure.ctText('agNext', 'Next'), () => __C.act.agendaPublish(MA.next(__C.model.content.CT().ag, __C.model.me.myId()), 'next')));
      }
      if (may) tools.appendChild(ctAgBtn('ag-btn ag-edit', __C.model.content.CT().agEdit ? __G.pure.ctText('agDone', 'Done') : __G.pure.ctText('agEdit', 'Edit'), () => {
        const on = !__C.model.content.CT().agEdit;
        __C.act.agendaEdit(on, !on && !(__C.model.content.CT().ag && __C.model.content.CT().ag.items.length) ? false : null);
        __C.act.trace('content', 'agenda-edit', { on: __C.model.content.CT().agEdit });
        try { __C.model.content.ctRefresh(); layout(); } catch (e) {}
      }));
      head.appendChild(tools);
      p.appendChild(head);
      // Now: the current item, its bar, time left or over.
      const now = document.createElement('div'); now.className = 'ag-now'; now.hidden = true;
      now.innerHTML = '<div class="ag-nowt"></div><div class="ag-bar"><div class="ag-fill"></div></div><div class="ag-left"></div>';
      p.appendChild(now);
      const list = document.createElement('ol'); list.className = 'ag-list';
      a.items.forEach((it, i) => {
        const li = document.createElement('li'); li.className = 'ag-item'; li.dataset.id = it.id;
        if (i === a.cur) { li.classList.add('cur'); li.setAttribute('aria-current', 'step'); }
        else if (a.cur >= 0 && i < a.cur) li.classList.add('done');
        if (__C.model.content.CT().agEdit) {
          const words = ctAgWords(__G.pure.ctText('agItemTitle', 'Item {n} title', { n: i + 1 }), it.t);
          const t = words.t;
          const mn = document.createElement('input'); mn.type = 'number'; mn.className = 'ag-in-min'; mn.min = '0'; mn.max = String(MA.MAX_MIN); mn.value = it.min ? String(it.min) : '';
          mn.placeholder = __G.pure.ctText('agMinPh', 'min'); mn.setAttribute('aria-label', __G.pure.ctText('agItemMinutes', 'Item {n} minutes', { n: i + 1 }));
          const commit = () => { if (t.value.trim() !== it.t || (+mn.value || 0) !== it.min) __C.act.agendaPublish(MA.edit(__C.model.content.CT().ag, __C.model.me.myId(), it.id, t.value, +mn.value || 0), 'edit'); };
          t.addEventListener('change', commit); mn.addEventListener('change', commit);
          li.appendChild(t); li.appendChild(words.count); li.appendChild(mn); li.appendChild(words.warn);
          const up = ctAgBtn('ag-mini', '↑', () => __C.act.agendaPublish(MA.move(__C.model.content.CT().ag, __C.model.me.myId(), it.id, -1), 'move'), __G.pure.ctText('agMoveUp', 'Move up'));
          const dn = ctAgBtn('ag-mini', '↓', () => __C.act.agendaPublish(MA.move(__C.model.content.CT().ag, __C.model.me.myId(), it.id, 1), 'move'), __G.pure.ctText('agMoveDown', 'Move down'));
          const rm = ctAgBtn('ag-mini', '✕', () => __C.act.agendaPublish(MA.remove(__C.model.content.CT().ag, __C.model.me.myId(), it.id), 'remove'), __G.pure.ctText('agRemove', 'Remove'));
          for (const b of [up, dn, rm]) b.setAttribute('aria-label', b.title);
          li.appendChild(up); li.appendChild(dn); li.appendChild(rm);
        } else {
          const t = document.createElement('span'); t.className = 'ag-t'; t.textContent = it.t;
          li.appendChild(t);
          if (it.min) { const mn = document.createElement('span'); mn.className = 'ag-min'; mn.textContent = __G.pure.ctText('agMin', '{n} min', { n: it.min }); li.appendChild(mn); }
          if (may) {
            li.tabIndex = 0;
            li.title = __G.pure.ctText('agGoTip', 'Make this the current item');
            const go = () => { if (i !== __C.model.content.CT().ag.cur) __C.act.agendaPublish(MA.go(__C.model.content.CT().ag, __C.model.me.myId(), i), 'go'); };
            li.addEventListener('click', go);
            li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
          }
        }
        list.appendChild(li);
      });
      p.appendChild(list);
      if (stopAll) p.appendChild(stopAll);
      if (!a.items.length && !__C.model.content.CT().agEdit) {
        const e = document.createElement('p'); e.className = 'ag-empty'; e.textContent = __G.pure.ctText('agNoItems', 'No items yet.'); p.appendChild(e);
      }
      if (__C.model.content.CT().agEdit) {
        const add = document.createElement('form'); add.className = 'ag-add';
        const words = ctAgWords(__G.pure.ctText('agNewTitle', 'New item title'), '');
        const t = words.t;
        t.placeholder = __G.pure.ctText('agItemPh', 'What is this item?');
        const mn = document.createElement('input'); mn.type = 'number'; mn.className = 'ag-in-min'; mn.min = '0'; mn.max = String(MA.MAX_MIN); mn.placeholder = __G.pure.ctText('agMinPh', 'min');
        mn.setAttribute('aria-label', __G.pure.ctText('agNewMinutes', 'New item minutes'));
        const b = document.createElement('button'); b.type = 'submit'; b.className = 'ag-btn'; b.textContent = __G.pure.ctText('agAddItem', 'Add item');
        add.appendChild(t); add.appendChild(words.count); add.appendChild(mn); add.appendChild(b); add.appendChild(words.warn);
        add.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!t.value.trim()) return;
          __C.act.agendaPublish(MA.add(__C.model.content.CT().ag, __C.model.me.myId(), t.value, +mn.value || 0), 'add').then((ok) => {
            if (!ok) return;
            const f = ctv.panes.get('agenda'); const nt = f && f.querySelector('.ag-add .ag-in-t'); if (nt) try { nt.focus(); } catch (err) {}
          });
        });
        p.appendChild(add);
        if (mayHand) {
          const who = document.createElement('div'); who.className = 'ag-who';
          const lb = document.createElement('div'); lb.className = 'ag-wholb'; lb.textContent = __G.pure.ctText('agWhoEdits', 'Who else can edit');
          who.appendChild(lb);
          const row = document.createElement('div'); row.className = 'ag-chips';
          const ids = Array.from(new Set(__C.model.members.ids())).filter((x) => x && x !== __C.model.me.myId()).slice(0, 24);
          for (const pid of ids) {
            const on = __C.model.content.CT().ag.ed.indexOf(pid) >= 0;
            const c = ctAgBtn('ag-chip', __C.model.roster.displayName(pid), () => __C.act.agendaPublish(MA.hand(__C.model.content.CT().ag, __C.model.me.myId(), pid, !on), on ? 'unhand' : 'hand'));
            c.setAttribute('aria-pressed', on ? 'true' : 'false');
            row.appendChild(c);
          }
          who.appendChild(row);
          p.appendChild(who);
        }
        if (__C.model.content.CT().ag && __C.model.content.CT().ag.items.length && (isOwner || (__C.model.door.hasAdminRoom() && __C.model.door.amAdmin()))) {
          p.appendChild(ctAgBtn('ag-btn ag-stop', __G.pure.ctText('agStop', 'Stop sharing the agenda'), () => { __C.act.agendaEdit(false); __C.act.agendaPublish(MA.clear(__C.model.content.CT().ag, __C.model.me.myId()), 'clear'); }));
        }
      }
      if (!may) {
        const n = document.createElement('p'); n.className = 'ag-note'; n.textContent = __C.model.content.ctAgendaWhoText(); p.appendChild(n);
      }
      ctPaintAgendaClock(p);
    }
    // The More sheet's Agenda button: open the agenda (start one if you may).
    function ctAgendaOpen() {
      if (!ctInit()) return;
      if (__C.model.content.ctAgHidden()) __C.act.agendaHide(false);   // the button is Show agenda while it is hidden
      if (__C.model.content.CT().ag && __C.model.content.CT().ag.items.length) { __C.model.content.ctRefresh(); __C.act.contentSelect('agenda', 'button'); return; }
      if (!__C.model.content.ctCanEditAgenda()) { __C.act.say(__C.model.door.hasAdminRoom() ? __G.pure.ctText('agHostOnlyTip', 'Only the host can share an agenda in this room.') : __C.model.content.ctAgendaWhoText()); return; }
      __C.act.agendaEdit(true, true);
      __C.model.content.ctRefresh();
      __C.act.contentSelect('agenda', 'start');
      try { layout(); } catch (e) {}
      requestAnimationFrame(() => { const p = ctv.panes.get('agenda'); const t = p && p.querySelector('.ag-add .ag-in-t'); if (t) try { t.focus(); } catch (e) {} });
    }
    {
      const ab = document.getElementById('agendabtn');
      if (ab) ab.addEventListener('click', () => ctAgendaOpen());
      // The content tabs are the meeting's content region: Focus lists them.
      try { if (window.GifOS && GifOS.meetViewMode && GifOS.meetViewMode.content) GifOS.meetViewMode.content.add(() => (fsInlineNow ? __C.model.content.ctFocusSources() : [])); } catch (e) {}
    }
    // For the room tests and the debug dump: what the area shows.
    window.__meetContent = () => {
      if (!__C.model.content.CT()) return { on: false };
      const MC = GifOS.meetContent;
      const r = ctv.el.getBoundingClientRect();
      const panes = {};
      for (const [k, p] of ctv.panes) {
        const pr = p.getBoundingClientRect();
        const v = p.querySelector('video');
        panes[k] = { shown: !p.hidden && pr.width > 0, box: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.width), Math.round(pr.height)], src: p.dataset.src || '', vw: v ? v.videoWidth : 0, vh: v ? v.videoHeight : 0 };
      }
      const ap = document.getElementById('apppane');
      const apr = ap ? ap.getBoundingClientRect() : null;
      return {
        on: __C.model.content.CT().items.length > 0, keys: __C.model.content.CT().items.map((i) => i.key), sel: __C.model.content.CT().st.sel, all: __C.model.content.CT().st.all, badges: MC.badges(__C.model.content.CT().st),
        tabs: !!(ctv.plan && ctv.plan.tabs), show: ctv.plan ? ctv.plan.show.slice() : [], view: window.__meetView || 'fit', present: !!ctv.present,
        facesHidden: !!ctv.facesHidden, box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], hidden: ctv.el.hidden,
        panes: panes, app: apr ? { box: [Math.round(apr.left), Math.round(apr.top), Math.round(apr.width), Math.round(apr.height)], off: document.body.classList.contains('ct-app-off'), vis: getComputedStyle(ap).visibility } : null,
        agenda: __C.model.content.CT().ag ? { v: __C.model.content.CT().ag.v, cur: __C.model.content.CT().ag.cur, n: __C.model.content.CT().ag.items.length, owner: __C.model.content.CT().ag.owner, ed: __C.model.content.CT().ag.ed.slice(), items: __C.model.content.CT().ag.items.map((i) => i.t), clock: __C.model.content.ctAgendaShortTime(), canEdit: __C.model.content.ctCanEditAgenda() } : (__C.model.content.CT().agLocal ? { local: true, canEdit: __C.model.content.ctCanEditAgenda() } : null),
      };
    };
    yield 692;
    // ---- 0.9.23b: calm by default, tap a tile for its controls, viewer crop ----
    // Calm: tiles show only the name and the green speaking frame. Any touch,
    // scroll, mouse move or key wakes the info (body.meet-awake) for 3 s.
    const AWAKE_MS = GifOS.timings.AWAKE_MS;
    let awakeT = 0;
    function wakeMeet() {
      document.body.classList.add('meet-awake');
      if (awakeT) clearTimeout(awakeT);
      awakeT = setTimeout(() => {
        awakeT = 0;
        if (tileWin.el) return; // an open control window keeps the info up
        document.body.classList.remove('meet-awake');
      }, AWAKE_MS);
    }
    yield 696;
    try { const fe = document.getElementById('feed'); if (fe) fe.addEventListener('scroll', wakeMeet, { passive: true }); } catch (e) {}
    yield 703;
    function applyViewerCrop(tile, sideIn) {
      const MZ = __G.meetZones;
      if (!tile || !MZ || tile.classList.contains('me')) return;
      const v = tile.querySelector(':scope > video');
      if (!v) return;
      const c = __C.model.roster.viewerCropOf(tile.dataset.pzkey);
      const side = sideIn || parseFloat(tile.style.width) || tile.clientWidth;
      const box = c && !MZ.isDefault(c) && tile.dataset.tier === 'row' && Math.abs(tile.clientWidth - tile.clientHeight) < 2 ? MZ.cropBox(v.videoWidth || 0, v.videoHeight || 0, c, side) : null;
      if (!v._vcropRz) { v._vcropRz = true; v.addEventListener('resize', () => applyViewerCrop(tile)); }
      if (!box) {
        if (tile.dataset.vcrop) {
          delete tile.dataset.vcrop;
          v.style.position = v.style.left = v.style.top = v.style.width = v.style.height = v.style.maxWidth = v.style.maxHeight = '';
        }
        return;
      }
      tile.dataset.vcrop = '1';
      v.style.position = 'absolute'; v.style.maxWidth = 'none'; v.style.maxHeight = 'none';
      v.style.left = box.x + 'px'; v.style.top = box.y + 'px'; v.style.width = box.w + 'px'; v.style.height = box.h + 'px';
    }
    yield 709;
    function applyViewerCrops() {
      document.querySelectorAll('#feed .tile[data-comfy="1"]').forEach((t) => { try { applyViewerCrop(t); } catch (e) {} });
      // pinch / two-finger pan / double-tap = the Open window's crop, in place (core/view/views pinch; one crop per tile)
      try {
        const P = GifOS.meetViews.pinch;
        P.install({
          cropOf: (key) => __C.model.roster.viewerCropOf(key),
          setCrop: (key, c) => __C.act.viewerCrop(key, c),
          applySquare: (h) => applyViewerCrop(h),
          closeWin: () => { if (tileWin.el) closeTileWin(); },
        });
        P.applyAll();
      } catch (e) {}
    }

    // Tap a tile: it grows in place, then its control window opens. It stays
    // big until the window closes. Per-person buttons live here, not on tiles.
    // faceId: the person a tap on the Stadium picture landed on (the picture is one element; the window is that person's).
    const tileWin = { el: null, modbar: null, home: null, winT: 0, faceId: '' };
    function twIdOf(el) {
      if (el.classList.contains('tile')) return el.dataset.peer || '';
      if (el.id === 'stadwhole' && tileWin.faceId) return tileWin.faceId;
      return '';
    }
    window.__tileWin = { open: openTileWin, close: closeTileWin, isOpen: () => !!tileWin.el, applyViewerCrops, openStageAdjust };
    function twName(el, id) {
      if (el.id === 'stadwhole' && id) return __C.model.roster.displayName(id) || id;
      if (el.id === 'bc-ident') { const n = document.getElementById('bc-ident-name'); return (n && n.textContent) || __G.pure.uiText('stageLabel', 'On stage'); }
      if (el.classList.contains('rowtile')) { const lb = el.querySelector('.rlabel'); return (lb && lb.textContent) || __G.pure.uiText('stageLabel', 'On stage'); }
      if (el.classList.contains('me')) { try { return __C.model.me.myName() + ' ' + __G.pure.uiText('youParen', '(you)'); } catch (e) { return 'You'; } }
      const nm = el.querySelector('.name');
      return (nm && nm.textContent) || (id && __C.model.roster.displayName(id)) || '';
    }
    // Who is under a point on the Stadium picture (meetViews.stadFaceAt, fed this page's cell list), or null.
    function stadFaceIdAt(w, x, y) {
      const MV = window.GifOS && GifOS.meetViews;
      if (!MV || !MV.stadFaceAt) return null;
      const m = comfyStadMeta();
      return MV.stadFaceAt(w, x, y, { ids: m.ids || (m.n > 0 && m.n === comfyStadRoster().length ? comfyStadRoster() : null), cols: m.cols });
    }
    // The Captions button for person id: opens the one captions card (capSourceOpen), with a warning mark while their own
    // captions are in doubt. null when this page has no caption trust, for yourself, or (unless always) for a person this
    // page has never held a caption line for.
    function twCaptionsButton(id, always) {
      let ct = null; try { const t = __C.model.chat.capTrust(); ct = (t && id && id !== __C.model.me.myId() && (always || t.known(id))) ? t : null; } catch (e) {}
      if (!ct) return null;
      const doubt = ct.stateOf(id, id) === 'distrusted';
      const cb = twButton(__G.pure.uiText('twCaptions', 'Captions') + (doubt ? ' \u26a0' : ''), false, () => { closeTileWin(); capSourceOpen(id); });
      cb.dataset.captions = '1'; cb.dataset.who = id;
      return cb;
    }
    function twButton(label, on, fn, extra) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tw-btn' + (on ? ' on' : '') + (extra ? ' ' + extra : '');
      b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
      return b;
    }
    // The preview fills the card beside the control column. A 72px cap made
    // it a postage stamp. On a short landscape screen the card is the full
    // height, so the preview takes that leftover height and the card widens
    // to match. Portrait still sizes from the card's width.
    function twSizePad(pad, vw, vh) {
      const split = pad.closest ? pad.closest('.tw-split') : null;
      const sideEl = split ? split.querySelector('.tw-side') : null;
      const sideW = sideEl && sideEl.offsetWidth ? sideEl.offsetWidth : 0;
      const win = pad.closest ? pad.closest('#tilewin') : null;
      const shortLand = !!(window.matchMedia && matchMedia('(max-height: 500px) and (orientation: landscape)').matches);
      if (shortLand && win && split && win.clientHeight > 80) {
        const cs = getComputedStyle(win);
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const padB = parseFloat(cs.paddingBottom) || 0;
        // The window grows out of the tile with a scale transform for .28 s,
        // and this runs inside it (rAF, loadedmetadata). A screen-px measure
        // then reads the head and help lines short and the pad overflows the
        // card (UI-1052, 353 vs 344). Measure in layout px: undo the scale.
        const wr = win.getBoundingClientRect();
        const sy = win.offsetHeight > 0 && wr.height > 0 ? wr.height / win.offsetHeight : 1;
        const above = Math.max(0, (split.getBoundingClientRect().top - wr.top) / sy);
        // A few pixels of slack: the help line can wrap after this measure, and
        // a pad that ends in the padding makes the card report a scroll.
        const maxH = Math.max(80, Math.floor(win.clientHeight - above - padB - 8));
        const side = sideW > 40 ? sideW : 112;
        const maxW = Math.max(80, Math.floor((window.innerWidth || 800) - 24 - padX - side - 8));
        let w = maxW;
        let h = vw > 0 ? w * vh / vw : w * 9 / 16;
        if (h > maxH && h > 0) { h = maxH; w = vw > 0 ? h * vw / vh : w; }
        if (w > maxW && w > 0) { w = maxW; h = vw > 0 ? w * vh / vw : h; }
        pad.style.aspectRatio = (vw || 16) + ' / ' + (vh || 9);
        pad.style.width = Math.round(Math.max(1, w)) + 'px';
        pad.style.height = Math.round(Math.max(1, h)) + 'px';
        const want = Math.ceil(w + 8 + side + padX);
        win.style.width = Math.min(want, Math.floor((window.innerWidth || 800) - 24)) + 'px';
        return;
      }
      if (win && win.style.width) win.style.width = '';
      const splitW = (split && split.clientWidth) || (pad.parentElement && pad.parentElement.clientWidth) || 360;
      const maxW = Math.max(80, splitW - sideW - (sideW ? 8 : 0));
      const maxH = Math.min(Math.round((window.innerHeight || 800) * 0.42), 420);
      let w = maxW;
      let h = vw > 0 ? w * vh / vw : w * 9 / 16;
      if (h > maxH && h > 0) { h = maxH; w = vw > 0 ? h * vw / vh : w; }
      pad.style.aspectRatio = (vw || 16) + ' / ' + (vh || 9);
      pad.style.width = Math.round(Math.max(1, w)) + 'px';
      pad.style.height = Math.round(Math.max(1, h)) + 'px';
    }
    function twCropSection(win, el, isMe) {
      const MZ = GifOS.meetZones, P = GifOS.meetViews.pinch;
      const tv = el.querySelector(':scope > video');
      let stream = null;
      if (isMe) stream = __C.model.me.localStream() && __C.model.me.localStream().getVideoTracks()[0] ? new MediaStream([__C.model.me.localStream().getVideoTracks()[0]]) : null;
      else stream = tv && tv.srcObject;
      if (!MZ || !stream || el.classList.contains('cam-off')) return;
      const sec = document.createElement('div'); sec.className = 'tw-sec';
      sec.innerHTML = '<b></b><p class="tw-help"></p><div class="tw-split"><div class="tw-pad"><video muted playsinline autoplay></video><div class="tw-win"></div></div>'
        + '<div class="tw-side"><div class="tw-zoom"><span aria-hidden="true">−</span><input type="range" min="30" max="100" step="1"><span aria-hidden="true">+</span></div><div class="tw-row"></div></div></div>';
      sec.querySelector('b').textContent = isMe ? 'Crop what everyone sees' : 'Pan, zoom and crop';
      sec.querySelector('.tw-help').textContent = isMe
        ? 'Drag the square. Everyone gets exactly this part of your camera.'
        : 'Drag the square. Only your screen changes; it costs no bandwidth.';
      const pad = sec.querySelector('.tw-pad'), pv = pad.querySelector('video'), win2 = pad.querySelector('.tw-win');
      const zoom = sec.querySelector('input');
      zoom.setAttribute('aria-label', 'Zoom');
      pv.muted = true; pv.srcObject = stream; const pr = pv.play(); if (pr && pr.catch) pr.catch(() => {});
      let crop = Object.assign({ x: 0.5, y: 0.5, s: 1 }, isMe ? (window.__senderCrop.get() || {}) : (__C.model.roster.viewerCropOf(P.key(el)) || {}));
      let pushT = 0;
      const push = () => {
        if (isMe) {
          if (pushT) clearTimeout(pushT);
          pushT = setTimeout(() => { pushT = 0; window.__senderCrop.set(crop); }, 120);
        } else {
          __C.act.viewerCrop(P.key(el), MZ.isDefault(crop) ? null : { x: crop.x, y: crop.y, s: crop.s });
          if (P.square(el)) applyViewerCrop(el); else P.apply(el);
        }
      };
      const paint = () => {
        // The preview never shows more than the tile does: same blur.
        if (!isMe && tv) { try { const f = getComputedStyle(tv).filter; pv.style.filter = f && f !== 'none' ? f : ''; } catch (e) {} }
        const vw = pv.videoWidth || (tv && tv.videoWidth) || 16, vh = pv.videoHeight || (tv && tv.videoHeight) || 9;
        twSizePad(pad, vw, vh);
        // The window has the shape of what the tile shows: square on a square tile, the picture's own shape on the Stage
        // or a screen share (the pinch and this window are one crop).
        const gg = (!isMe && !P.square(el) && tv) ? P.geom(el, tv) : null;
        const asp = gg ? gg.a : 1, bw0 = MZ.baseWin(vw, vh, asp);
        crop = MZ.normCropA(crop, vw, vh, asp, gg ? P.min() : 0.15);
        const pw = pad.clientWidth || 300, ph = pw * vh / vw;
        const sw = crop.s * bw0.w * (pw / vw), sh = crop.s * bw0.h * (pw / vw);
        win2.style.width = sw + 'px'; win2.style.height = sh + 'px';
        win2.style.left = (crop.x * pw - sw / 2) + 'px'; win2.style.top = (crop.y * ph - sh / 2) + 'px';
        zoom.min = gg ? '20' : '30';
        zoom.value = String(Math.round(crop.s * 100));
      };
      pv.addEventListener('loadedmetadata', paint); pv.addEventListener('resize', paint);
      let drag = null;
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        try { pad.setPointerCapture(e.pointerId); } catch (err) {}
        drag = { x: e.clientX, y: e.clientY, cx: crop.x, cy: crop.y };
      });
      pad.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const r = pad.getBoundingClientRect();
        crop.x = drag.cx + (e.clientX - drag.x) / Math.max(1, r.width);
        crop.y = drag.cy + (e.clientY - drag.y) / Math.max(1, r.height);
        paint(); push();
      });
      const end = () => { drag = null; };
      pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
      zoom.addEventListener('input', () => { crop.s = (+zoom.value || 100) / 100; paint(); push(); });
      sec.querySelector('.tw-row').appendChild(twButton('Reset', false, () => { crop = { x: 0.5, y: 0.5, s: 1 }; paint(); push(); }));
      win.appendChild(sec);
      requestAnimationFrame(paint);
    }
    // On the Stage: frame what the Stage shows, any shape. Drag the frame to
    // move it, drag its corner to resize it; Whole picture sends it all.
    function twStageFrameSection(win) {
      const cam = __C.model.me.localStream() && __C.model.me.localStream().getVideoTracks()[0];
      if (!cam || __C.model.me.myStatus().camOff) return;
      const sec = document.createElement('div'); sec.className = 'tw-sec tw-stageframe';
      sec.innerHTML = '<b>Frame what the Stage shows</b><p class="tw-help">On the Stage everyone sees your whole camera at its own shape. Drag the frame to show less, or its corner to change its size and shape.</p>'
        + '<div class="tw-split"><div class="tw-pad"><video muted playsinline autoplay></video><div class="tw-win tw-rect"><i class="tw-grip" aria-hidden="true"></i></div></div><div class="tw-side"><div class="tw-row"></div></div></div>';
      const pad = sec.querySelector('.tw-pad'), pv = pad.querySelector('video'), box = pad.querySelector('.tw-rect');
      pv.muted = true; pv.srcObject = new MediaStream([cam]); const pr = pv.play(); if (pr && pr.catch) pr.catch(() => {});
      let f = Object.assign({ x: 0.5, y: 0.5, w: 1, h: 1 }, __C.model.me.stageFrame() || {});
      let pushT = 0;
      const push = () => { if (pushT) clearTimeout(pushT); pushT = setTimeout(() => { pushT = 0; __C.act.stageFrame(f); }, 120); };
      const paint = () => {
        const vw = pv.videoWidth || 16, vh = pv.videoHeight || 9;
        twSizePad(pad, vw, vh);
        const n = __C.model.me.stageFrameOf(f) || { x: 0.5, y: 0.5, w: 1, h: 1 };
        f = n;
        box.style.left = ((n.x - n.w / 2) * 100) + '%'; box.style.top = ((n.y - n.h / 2) * 100) + '%';
        box.style.width = (n.w * 100) + '%'; box.style.height = (n.h * 100) + '%';
      };
      pv.addEventListener('loadedmetadata', paint); pv.addEventListener('resize', paint);
      let drag = null;
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        try { pad.setPointerCapture(e.pointerId); } catch (err) {}
        const br = box.getBoundingClientRect();
        const corner = Math.abs(e.clientX - br.right) < 28 && Math.abs(e.clientY - br.bottom) < 28;
        drag = { corner: corner, x: e.clientX, y: e.clientY, f: Object.assign({}, f) };
      });
      pad.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const r = pad.getBoundingClientRect();
        const dx = (e.clientX - drag.x) / Math.max(1, r.width), dy = (e.clientY - drag.y) / Math.max(1, r.height);
        if (drag.corner) {
          // The top-left corner stays put; the frame grows or shrinks.
          const l = drag.f.x - drag.f.w / 2, t = drag.f.y - drag.f.h / 2;
          const w = Math.min(1 - l, Math.max(0.2, drag.f.w + dx)), h = Math.min(1 - t, Math.max(0.2, drag.f.h + dy));
          f = { x: l + w / 2, y: t + h / 2, w: w, h: h };
        } else f = { x: drag.f.x + dx, y: drag.f.y + dy, w: drag.f.w, h: drag.f.h };
        paint(); push();
      });
      const end = () => { drag = null; };
      pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
      sec.querySelector('.tw-row').appendChild(twButton('Whole picture', !__C.model.me.stageFrame(), () => { f = { x: 0.5, y: 0.5, w: 1, h: 1 }; paint(); push(); }));
      win.appendChild(sec);
      requestAnimationFrame(paint);
    }
    function twFill(win, el) {
      win.textContent = '';
      const id = twIdOf(el);
      const isMe = el.classList.contains('me');
      const isStage = el.classList.contains('rowtile');
      const head = document.createElement('div'); head.className = 'tw-head';
      const nm = document.createElement('div'); nm.className = 'tw-name'; nm.id = 'tilewin-title'; nm.textContent = twName(el, id);
      const x = document.createElement('button'); x.type = 'button'; x.className = 'tw-close'; x.textContent = '✕';
      x.setAttribute('aria-label', 'Close'); x.addEventListener('click', (e) => { e.stopPropagation(); closeTileWin(); });
      head.appendChild(nm); head.appendChild(x); win.appendChild(head);
      // Info: the badges the tile no longer wears.
      const info = document.createElement('div'); info.className = 'tw-info';
      el.querySelectorAll(':scope > .chips span, :scope > .botbadge').forEach((c) => {
        let t = (c.getAttribute('aria-label') || c.title || c.textContent || '').trim();
        // The tile's sentence wraps into a tall pill. The sheet shows one short word.
        if (/recording/i.test(t)) t = 'recording';
        if (t) { const sp = document.createElement('span'); sp.textContent = t; info.appendChild(sp); }
      });
      if ((isMe || isStage) && __C.model.stage.meOnStage() && !__C.model.me.myStatus().scr) twStageFrameSection(win);
      else if (isMe || el.dataset.tier === 'row' || (GifOS.meetViews.pinch.key(el) && el.querySelector(':scope > video'))) twCropSection(win, el, isMe);
      if (!isStage && !win.querySelector('.tw-pad')) {
        // No live picture to show (camera off, or a Stadium face): the
        // person's picture or initial stands in.
        const face = document.createElement('div'); face.className = 'tw-face';
        const av = el.querySelector('.avatar');
        if (av) {
          const c = av.cloneNode(true); c.removeAttribute('style'); c.className = 'tw-face-av'; face.appendChild(c);
          // the clone left the tile's blur class behind: it is a face sink, painted at the tile avatar's level
          if (id && !isMe) __C.act.sink(c, { role: 'tw', id: 'face', face: { id, where: 'row', pic: 'avatar' }, kind: 'pic' });
        }
        else if (id && el.id === 'stadwhole') { const c = document.createElement('div'); c.className = 'tw-face-av'; try { c.textContent = __G.pure.nameInitial(twName(el, id)); } catch (e) {} face.appendChild(c); }
        win.appendChild(face);
      }
      const side = win.querySelector('.tw-side');
      const sec = document.createElement('div'); sec.className = 'tw-sec';
      const lab = document.createElement('b'); lab.textContent = isMe ? 'You' : isStage ? 'Stage' : 'Person';
      sec.appendChild(lab);
      const row = document.createElement('div'); row.className = 'tw-row';
      if (isMe) {
        const mic = document.getElementById('mic'), cam = document.getElementById('cam');
        if (mic) row.appendChild(twButton(__C.model.me.myStatus().muted ? 'Unmute' : 'Mute', !__C.model.me.myStatus().muted, () => { mic.click(); closeTileWin(); }));
        if (cam) row.appendChild(twButton(__C.model.me.myStatus().camOff ? 'Cam on' : 'Cam off', !__C.model.me.myStatus().camOff, () => { cam.click(); closeTileWin(); }));
        if (__C.model.me.myStatus().scr) row.appendChild(twButton(__G.pure.uiText('stopShare', 'Stop sharing'), false, () => { try { __C.act.share(false); } catch (e) {} closeTileWin(); }, 'danger'));
      } else if (isStage) {
        if (__C.model.me.myStatus().scr) row.appendChild(twButton(__G.pure.uiText('stopShare', 'Stop sharing'), false, () => { try { __C.act.share(false); } catch (e) {} closeTileWin(); }, 'danger'));
        else if (__C.model.stage.meOnStage()) {
          const sb = document.getElementById('stagebtn');
          if (sb) row.appendChild(twButton('Step off the stage', false, () => { sb.click(); closeTileWin(); }));
        }
      } else if (id) {
        // Pin puts a person's own tile on my Stage. A Stadium face has no tile of its own here, so it offers none.
        const pinnable = el.id !== 'stadwhole' || !!((id && __C.model.roster.peers().get(id)) && (id && __C.model.roster.peers().get(id)).tile && (id && __C.model.roster.peers().get(id)).tile.style.display !== 'none');
        if (pinnable) row.appendChild(twButton(focusId === id ? 'Unpin' : 'Pin', focusId === id, () => {
          focusId = focusId === id ? null : id;
          closeTileWin();
          try { layout(); } catch (e) {}
        }));
        // Whose captions this page shows for this person: the same card as the caption warning, any time.
        // A Stadium face always offers it (the caption bar is only a shortcut to whoever is speaking).
        const cb = twCaptionsButton(id, el.id === 'stadwhole');
        if (cb) row.appendChild(cb);
      }
      // Beside a preview, Mute, Camera and the recording pill stay in the
      // narrow column. They used to be full-width rows under a 72px frame.
      if (row.childNodes.length) (side || sec).appendChild(row);
      if (info.childNodes.length) (side || win).appendChild(info);
      // The tile's own per-person controls (role-aware, painted by updateTile).
      const p = (id && __C.model.roster.peers().get(id));
      if (!isMe && p && p.modbar) {
        tileWin.modbar = p.modbar; tileWin.home = p.tile;
        try { __C.act.stale('tile', id); } catch (e) {}
        (side || sec).appendChild(p.modbar);
      }
      if (!side && sec.childNodes.length > 1) win.appendChild(sec);
      // The Stage strip is one picture of several people: the window lists them, each with their own Captions.
      if (isStage) {
        let on = []; try { on = __C.model.stage.ids().filter((x) => x && x !== __C.model.me.myId()); } catch (e) {}
        const who = on.map((x) => ({ x, b: twCaptionsButton(x, true) })).filter((r) => r.b);
        if (who.length) {
          const cs = document.createElement('div'); cs.className = 'tw-sec tw-stagecap';
          const cl = document.createElement('b'); cl.textContent = __G.pure.uiText('twStageCaptions', 'Captions on stage'); cs.appendChild(cl);
          for (const r of who) {
            const line = document.createElement('div'); line.className = 'tw-cap';
            const nm = document.createElement('span'); nm.className = 'tw-cap-name'; nm.textContent = __C.model.roster.displayName(r.x) || r.x;
            line.appendChild(nm); line.appendChild(r.b); cs.appendChild(line);
          }
          win.appendChild(cs);
        }
      }
      // Broadcast: what a watcher can do with the Stage.
      if (document.body.classList.contains('broadcast')) {
        const w = document.createElement('div'); w.className = 'tw-sec';
        const wb = document.createElement('b'); wb.textContent = 'Watch'; w.appendChild(wb);
        const wr = document.createElement('div'); wr.className = 'tw-row';
        const shown = (id2) => { const b = document.getElementById(id2); return b && b.offsetParent !== null ? b : null; };
        const pip = document.getElementById('pipbtn');
        if (pip && pip.style.display !== 'none') {
          const fb = twButton(document.pictureInPictureElement ? 'Stop floating' : 'Float', !!document.pictureInPictureElement, () => { pip.click(); closeTileWin(); });
          fb.dataset.pip = '1';
          wr.appendChild(fb);
        }
        const snd = shown('airsound');
        if (snd) wr.appendChild(twButton(snd.textContent || 'Sound', snd.getAttribute('aria-pressed') === 'true', () => { snd.click(); closeTileWin(); }));
        const cc = shown('bc-cap-btn');
        if (cc) wr.appendChild(twButton(cc.getAttribute('aria-pressed') === 'false' ? 'Show captions' : 'Hide captions', cc.getAttribute('aria-pressed') !== 'false', () => { cc.click(); closeTileWin(); }));
        if (wr.childNodes.length) { w.appendChild(wr); win.appendChild(w); }
      }
    }
    function placeTileWin(win, big) {
      const vw = window.innerWidth, vh = window.innerHeight;
      if (phoneLayout()) { win.style.left = win.style.top = ''; return; }
      const ww = win.offsetWidth || 380, wh = win.offsetHeight || 300;
      // Centred on the tile it grew out of, kept on screen.
      const left = Math.max(12, Math.min(vw - ww - 12, big.x + big.w / 2 - ww / 2));
      const top = Math.max(12, Math.min(vh - wh - 12, big.y + big.h / 2 - wh / 2));
      win.style.left = left + 'px'; win.style.top = top + 'px';
    }
    function openTileWin(el) {
      if (tileWin.el === el) return;
      if (tileWin.el) closeTileWin();
      const chrome = ensureTileChrome();
      const veil = chrome.veil, win = chrome.win;
      tileWin.el = el;
      const vw = window.innerWidth, vh = window.innerHeight;
      // A broadcast Stage already fills the screen: its window opens beside
      // it without growing anything.
      if (!document.body.classList.contains('comfy')) {
        const r = el.getBoundingClientRect();
        veil.hidden = false;
        document.body.classList.add('tw-open', 'meet-awake');
        twFill(win, el);
        win.hidden = false;
        placeTileWin(win, { x: r.left, y: r.top, w: Math.min(r.width, vw - 380), h: r.height });
        return;
      }
      // The tile expands into the window: the window grows out of the
      // tile's own rectangle. The tile stays as it is behind the veil.
      const r = el.getBoundingClientRect();
      veil.hidden = false;
      document.body.classList.add('tw-open', 'meet-awake');
      twFill(win, el);
      win.hidden = false;
      placeTileWin(win, { x: r.left, y: r.top, w: r.width, h: r.height });
      const wr = win.getBoundingClientRect();
      if (wr.width > 0 && wr.height > 0 && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        win.style.transition = 'none';
        win.style.transformOrigin = '0 0';
        win.style.transform = 'translate(' + (r.left - wr.left) + 'px,' + (r.top - wr.top) + 'px) scale(' + (r.width / wr.width) + ',' + (r.height / wr.height) + ')';
        win.style.opacity = '0.6';
        void win.offsetWidth;
        win.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1), opacity .2s ease';
        win.style.transform = '';
        win.style.opacity = '';
      }
      const first = win.querySelector('.tw-close'); if (first) try { first.focus({ preventScroll: true }); } catch (e) {}
    }
    function closeTileWin() {
      const el = tileWin.el;
      if (!el) return;
      tileWin.el = null; tileWin.faceId = '';
      { const f = document.querySelector('#tilewin .tw-face-av'); if (f) __C.act.unsink(f); }
      if (tileWin.winT) { clearTimeout(tileWin.winT); tileWin.winT = 0; }
      const win = document.getElementById('tilewin'), veil = document.getElementById('tilewin-veil');
      if (tileWin.modbar && tileWin.home) { try { tileWin.home.appendChild(tileWin.modbar); } catch (e) {} }
      tileWin.modbar = tileWin.home = null;
      if (win) { win.querySelectorAll('video').forEach((v) => { try { v.srcObject = null; } catch (e) {} }); win.hidden = true; win.textContent = ''; win.style.width = ''; }
      if (veil) veil.hidden = true;
      document.body.classList.remove('tw-open');
      try { if (el.classList.contains('tile')) applyViewerCrop(el); } catch (e) {}
      wakeMeet();
      try { el.focus({ preventScroll: true }); } catch (e) {}
    }
    // The stage window is a snapshot taken while the share is up. Stopping
    // from the dock or the browser's own bar removes the slide and used to
    // leave "Your screen — on stage / Stop sharing" on screen. A copy of
    // stopScreenShare lifted into a unit sandbox has no window, so the call
    // there is a no-op.
    function dropStaleShareWin() {
      if (!tileWin.el || __C.model.me.myStatus().scr) return;
      const el = tileWin.el;
      const strip = el.classList && el.classList.contains('rowtile') && el.dataset && el.dataset.row === 'sgs';
      if (!el.isConnected || strip) { closeTileWin(); return; }
      const win = document.getElementById('tilewin');
      if (!win || win.hidden) return;
      const word = __G.pure.uiText('stopShare', 'Stop sharing');
      let stale = false;
      win.querySelectorAll('button').forEach((b) => { if ((b.textContent || '').trim() === word) stale = true; });
      if (stale) twFill(win, el);
    }
    function ensureTileChrome() {
      let veil = document.getElementById('tilewin-veil'), win = document.getElementById('tilewin');
      if (!veil) {
        veil = document.createElement('div'); veil.id = 'tilewin-veil'; veil.hidden = true;
        veil.addEventListener('click', (e) => { e.stopPropagation(); closeTileWin(); });
        document.body.appendChild(veil);
      }
      if (!win) {
        win = document.createElement('div'); win.id = 'tilewin'; win.hidden = true;
        win.setAttribute('role', 'dialog'); win.setAttribute('aria-modal', 'true'); win.setAttribute('aria-labelledby', 'tilewin-title');
        win.addEventListener('click', (e) => e.stopPropagation());
        document.body.appendChild(win);
      }
      return { veil: veil, win: win };
    }
    // Settings → Adjust stage video. Same Stage frame as a step-up, and no
    // step-up: does not call setStage and does not pin the local self-view.
    function openStageAdjust() {
      const modal = document.getElementById('set-modal');
      if (modal) modal.style.display = 'none';
      if (tileWin.el) closeTileWin();
      const chrome = ensureTileChrome();
      const veil = chrome.veil, win = chrome.win;
      const anchor = (__C.model.me.meTile() && __C.model.me.meTile().tile) || document.getElementById('feed') || document.body;
      tileWin.el = anchor;
      veil.hidden = false;
      document.body.classList.add('tw-open', 'meet-awake');
      win.textContent = '';
      const head = document.createElement('div'); head.className = 'tw-head';
      const nm = document.createElement('div'); nm.className = 'tw-name'; nm.id = 'tilewin-title';
      nm.textContent = (__C.model.me.meTile() && __C.model.me.meTile().tile) ? twName(__C.model.me.meTile().tile, 'me') : 'Stage video';
      const x = document.createElement('button'); x.type = 'button'; x.className = 'tw-close'; x.textContent = '✕';
      x.setAttribute('aria-label', 'Close'); x.addEventListener('click', (e) => { e.stopPropagation(); closeTileWin(); });
      head.appendChild(nm); head.appendChild(x); win.appendChild(head);
      twStageFrameSection(win);
      if (!win.querySelector('.tw-stageframe')) {
        const p = document.createElement('p'); p.className = 'tw-help';
        p.textContent = 'Turn your camera on to preview what the stage would show.';
        win.appendChild(p);
      }
      win.hidden = false;
      const vw = window.innerWidth, vh = window.innerHeight;
      placeTileWin(win, { x: vw / 2, y: vh / 2, w: 0, h: 0 });
      const first = win.querySelector('.tw-close'); if (first) try { first.focus({ preventScroll: true }); } catch (e) {}
    }
    (function () {
      const feed = document.getElementById('feed');
      if (!feed) return;
      feed.addEventListener('click', (e) => {
        const bc = document.body.classList.contains('broadcast');
        if (!document.body.classList.contains('comfy') && !bc) return;
        const t = e.target;
        if (!t || !t.closest) return;
        // Open is the only control that opens the sheet. Its own listener does.
        if (t.closest('.tile-open')) return;
        // A control inside a tile keeps its own click: a real button, or a chip that acts as one (role=button, the
        // self tile's Stop sharing chip), which this capture listener would otherwise swallow before its handler.
        if (t.closest('button, a, input, select, textarea, label, [role="button"]')) return;
        const bcStage = () => {
          const id = document.getElementById('bc-ident');
          if (id && id.offsetParent !== null) return id;
          return document.querySelector('#stagefeed > .rowtile') || document.querySelector('#feed .tile.onstage');
        };
        const el = bc ? (t.closest('#feed .tile, #stagefeed > .rowtile, #bc-ident') || bcStage())
          : t.closest('.tile[data-comfy="1"], #stagefeed > .rowtile[data-comfy="1"]');
        if (!el) return;
        e.stopPropagation();
      }, true);
      // A tap on a Stadium face opens that person's small window (Captions). The Stadium is one picture: the tap's place
      // in it names the person (meetViews.stadFaceAt).
      feed.addEventListener('click', (e) => {
        if (!document.body.classList.contains('comfy')) return;
        const t = e.target, w = t && t.closest ? t.closest('#stadwhole') : null;
        if (!w || t.closest('button, a, input, select, textarea, label, [role="button"]')) return;
        const id = stadFaceIdAt(w, e.clientX, e.clientY);
        if (!id || id === __C.model.me.myId()) return;
        e.stopPropagation();
        if (tileWin.el) closeTileWin();
        tileWin.faceId = String(id);
        openTileWin(w);
      });
      const stampFeedOpens = () => {
        feed.querySelectorAll('.tile, #stagefeed > .rowtile').forEach(stampTileOpen);
      };
      stampFeedOpens();
      if (window.MutationObserver) {
        try { new MutationObserver(stampFeedOpens).observe(feed, { childList: true, subtree: true }); } catch (e) {}
      }
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tileWin.el) { e.stopPropagation(); closeTileWin(); } }, true);
    })();
    // The build label's width changes with the build, so Fit sits just left of it.
    function placeFit() {
      if (!fitbtn) return;
      // In the top bar nothing is placed by hand: flex lays the row out.
      if (fitbtn.parentNode && fitbtn.parentNode.id === 'tophead') { fitbtn.style.right = ''; const c = document.querySelector('.topchip'); if (c) c.style.maxWidth = ''; return; }
      const bf = document.getElementById('gifos-build-float');
      const r = bf && bf.getClientRects().length ? bf.getBoundingClientRect() : null;
      const desk = window.matchMedia('(min-width: 601px) and (min-height: 501px)').matches;
      fitbtn.style.right = desk && r ? Math.round(window.innerWidth - r.left + 8) + 'px' : '';
      // The header line ends before Fit, however long its status gets.
      const chip = document.querySelector('.topchip');
      if (chip) {
        const fr = desk && fitbtn.getClientRects().length ? fitbtn.getBoundingClientRect() : null;
        const cl = chip.getBoundingClientRect().left;
        let end = fr ? fr.left : 0;
        // A desktop's hand line sits left of Fit in the same row.
        const hq = document.getElementById('handq');
        if (desk && hq && hq.classList.contains('on') && document.body.classList.contains('desk-ptr') && hq.getClientRects().length) {
          const hr = hq.getBoundingClientRect();
          if (hr.top < 80) end = end ? Math.min(end, hr.left) : hr.left;
        }
        chip.style.maxWidth = end > cl ? Math.max(160, Math.floor(end - cl - 8)) + 'px' : '';
      }
    }
    // The top bar (R1): adopt the top controls once, keep the meeting's own
    // Invite / Help / Full screen row in it outside an app (an app shows its
    // own bar at the top of its pane), and publish the bar's bottom edge as
    // --headh: the one number the meeting box starts from.
    (function topHead() {
      const head = document.getElementById('tophead');
      if (!head) return;
      const put = (el) => { if (el && el.parentNode !== head) head.appendChild(el); };
      const ver = () => { const v = document.getElementById('gifos-build-float'); if (v && v.parentNode !== head) head.insertBefore(v, head.firstChild); return !!v; };
      put(document.querySelector('.topchip'));
      put(document.getElementById('unmute'));
      put(document.getElementById('showcam'));
      put(fitbtn);
      put(document.getElementById('admcount'));   // its own full-width row under the controls (css .admcount)
      const appbar = document.getElementById('appbar'), pane = document.getElementById('apppane');
      const appOwn = () => document.body.classList.contains('has-app') || document.body.classList.contains('solo-app') || document.body.classList.contains('app-room');
      let headH = -1;
      const measure = () => {
        const r = head.getBoundingClientRect();
        const h = head.getClientRects().length && getComputedStyle(head).display !== 'none' ? Math.ceil(r.bottom) : parseFloat(document.documentElement.style.getPropertyValue('--bgh')) || 0;   // no bar (a small phone with an app): under the line of a held background (js/meet-bgfx.js)
        if (h === headH) return;
        headH = h;
        document.documentElement.style.setProperty('--headh', h + 'px');
        try { layout(); } catch (e) {}
      };
      const sync = () => {
        if (appbar && pane) {
          if (appOwn()) { if (appbar.parentNode !== pane) pane.insertBefore(appbar, pane.firstChild); }
          else put(appbar);
        }
        ver();
        measure();
      };
      // A small phone keeps the bar to one row: the meeting's Invite / Help /
      // Full screen go behind one "…" button that opens them as a short menu.
      const more = document.createElement('button');
      more.type = 'button'; more.id = 'topmore'; more.className = 'topmore';
      more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-label', __G.pure.uiText('more', 'More')); more.title = __G.pure.uiText('more', 'More');
      more.textContent = '\u22ef';
      head.appendChild(more);
      const menu = document.createElement('div');
      menu.id = 'topmenu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
      document.body.appendChild(menu);
      const closeMenu = () => { if (menu.hidden) return; menu.hidden = true; more.setAttribute('aria-expanded', 'false'); };
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!menu.hidden) { closeMenu(); return; }
        menu.textContent = '';
        for (const id of ['appinvite', 'apphelp', 'appfloat', 'appfull']) {
          const src = document.getElementById(id);
          if (!src || src.style.display === 'none' || src.hidden) continue;
          const b = document.createElement('button');
          b.type = 'button'; b.setAttribute('role', 'menuitem');
          b.textContent = (src.textContent || '').trim() || src.getAttribute('aria-label') || src.title || id;
          // the person's choice goes on to the control as theirs (src.__byPerson while its click runs)
          b.addEventListener('click', (ev) => { closeMenu(); src.__byPerson = byPerson(ev); try { src.click(); } finally { src.__byPerson = false; } });
          menu.appendChild(b);
        }
        const r = more.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 6) + 'px';
        menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
        menu.hidden = false; more.setAttribute('aria-expanded', 'true');
      });
      document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
      window.addEventListener('resize', closeMenu);
      window.__meetHeadH = () => (headH > 0 ? headH : 0);
      sync();
      if (!ver() && window.MutationObserver) {
        const mo = new MutationObserver(() => { if (ver()) { mo.disconnect(); measure(); } });
        try { mo.observe(document.body, { childList: true }); } catch (e) {}
      }
      if (window.MutationObserver) { try { new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {} }
      if (window.ResizeObserver) { try { new ResizeObserver(measure).observe(head); } catch (e) {} }
      window.addEventListener('resize', measure);
    })();
    // The "new version" bar (js/gifos-update.js) floats over the top of the
    // page. While it shows, --updh holds its height, so the header, Fit and
    // the faces move down under it (--gtop in the CSS), and back up once it
    // is dismissed. The bar is added to <body> on the first check.
    (function () {
      let updWas = -1, updSeen = null;
      const sync = () => {
        const bar = document.getElementById('update-bar');
        if (bar && bar !== updSeen) {
          updSeen = bar;
          new MutationObserver(sync).observe(bar, { attributes: true, attributeFilter: ['style', 'class'] });
          if (window.ResizeObserver) new ResizeObserver(sync).observe(bar);
        }
        const h = bar && bar.style.display !== 'none' ? Math.ceil(bar.getBoundingClientRect().height) : 0;
        if (h === updWas) return;
        updWas = h;
        document.documentElement.style.setProperty('--updh', h + 'px');
        try { layout(); } catch (e) {}
      };
      const watchBody = new MutationObserver(() => { if (document.getElementById('update-bar')) { watchBody.disconnect(); sync(); } });
      watchBody.observe(document.body, { childList: true });
      sync();
    })();
    yield 743;
    document.addEventListener('pointerdown', () => __C.act.audioGesture());
    yield 753;
    function tileNote(t, msg) {
      t.video.style.display = 'none';
      let n = t.tile.querySelector('.note');
      if (!n) { n = document.createElement('div'); n.className = 'note'; t.tile.appendChild(n); }
      n.textContent = msg;
    }
    yield 791;
    // the size of the letter canvas a test seat sends as its picture (paintAvatarCanvas)
    const AVATAR_W = 640, AVATAR_H = 360;
    // A name's letter card drawn into a canvas (a test seat's picture, avatarSeatForTest useWire), crisp: a seat's own
    // blur is the sender's (the blur pipe), never drawn here.
    function paintAvatarCanvas(canvas, name) {
      const w = AVATAR_W, h = AVATAR_H;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const x = canvas.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.filter = 'none';
      x.fillStyle = '#14141f';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#3a3a55';
      x.font = '800 168px system-ui, sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(__G.pure.nameInitial(name), w / 2, h / 2);
    }
    yield 884;
    function paintBcQuiet(bq) {
      const quiet = document.getElementById('bc-ended');
      if (!quiet) return;
      const on = !!bq.text;
      if (quiet.hidden === on) quiet.hidden = !on;
      document.body.classList.toggle('bc-quiet', on);
      document.body.classList.toggle('bc-reconn', on && !!bq.reconnecting);
      const qt = document.getElementById('bc-ended-txt');
      if (qt && on && qt.textContent !== bq.text) qt.textContent = bq.text;
      try { paintBcCalendar(on && bq.viewer && !!bq.sched && bq.sched.phase === 'future'); } catch (e) {}
      try { if (typeof paintStagePlate === 'function') paintStagePlate(); } catch (e) {}
    }
    // The "you left" screen on the page (leaveMeeting).
    // Leaving ends the meeting's every dialog: only the end card stays up (a "Your video is still blurred" note sat on top of it).
    function showLeftDialog() { for (const d of document.querySelectorAll('.name-modal')) if (d.id !== 'left-modal') d.style.display = 'none'; const lm = document.getElementById('left-modal'); if (lm) lm.style.display = 'flex'; }
    yield 889;
    function paintStatusAlert(on) { statusEl.classList.toggle('alert', on); }
    // SUB.11: the People panel and the status count read one fold, so an open panel follows it too. (A far person's name
    // can arrive after the panel was painted: the row said "Guest" until something else repainted it.)
    function paintPeopleIfOpen() {
      const rEl = document.getElementById('roster');
      if (rEl && rEl.classList.contains('open')) {
        const all = __C.model.roster.rosterRows();
        const sig = all.map((x) => x.id + '\t' + x.name + '\t' + (x.muted ? 1 : 0) + (x.camOff ? 1 : 0) + (x.hand ? 1 : 0) + (x.bot ? 1 : 0)).join('\n') + '\n' + (all.more || 0);
        if (sig !== paintPeopleIfOpen.sig) { paintPeopleIfOpen.sig = sig; __C.act.stale('roster'); }
      } else paintPeopleIfOpen.sig = null;
    }
    // The status line as updateStatus composed it (statusLine's fields).
    function paintStatusLine(s) {
      if (statusEl.dataset) {
        if (statusEl.dataset.kind !== s.kind) statusEl.dataset.kind = s.kind;
        if (statusEl.dataset.reach !== s.reach) statusEl.dataset.reach = s.reach;
        statusEl.dataset.why = s.why;
        statusEl.dataset.link = s.link;
        statusEl.dataset.back = s.back;
        if (statusEl.dataset.state !== s.state) statusEl.dataset.state = s.state;
        if (statusEl.dataset.flow !== s.flow) statusEl.dataset.flow = s.flow;
        if (statusEl.dataset.step !== s.step) statusEl.dataset.step = s.step;
        if (statusEl.dataset.progress !== s.progress) statusEl.dataset.progress = s.progress;
        if (statusEl.dataset.phase !== (s.phase || '')) statusEl.dataset.phase = s.phase || '';
        if (statusEl.dataset.join !== (s.join || '')) statusEl.dataset.join = s.join || '';
        if (statusEl.dataset.unreached !== s.unreached) statusEl.dataset.unreached = s.unreached;
      }
      if (s.alert) statusEl.classList.add('alert');
      if (statusEl.title !== s.title) statusEl.title = s.title;
      const countEl = document.getElementById('statuscount');
      const restEl = document.getElementById('statusrest');
      if (countEl && restEl) {
        if (countEl.textContent !== s.count) countEl.textContent = s.count;
        // An empty count is no button: Tab must not stop on nothing.
        if (countEl.hidden !== !s.count) countEl.hidden = !s.count;
        if (restEl.textContent !== s.rest) restEl.textContent = s.rest;
        // Fitting the line to its row is layout only: it must never stop the
        // status line from being written.
        try { if (s.fit) fitStatusRest(s.rest, s.fit[0], s.fit[1]); } catch (e) {}
      }
    }
    // A service's top chip: the room below it starts where it ends.
    function paintChipBottom() {
      const chip = document.querySelector('body.broadcast .topchip');
      if (chip) document.documentElement.style.setProperty('--chip-bottom', Math.ceil(chip.getBoundingClientRect().bottom) + 'px');
    }
    yield 894;
    // A wide window's header line never shows a sentence cut in half (the
    // same rule as the You-left line, 97854e1). The OS buttons take the
    // right of the row (UI-0010), so when the line is longer than the room:
    // the transcribing mark keeps only its icon, then the resolution drops,
    // and then the sentence leaves the row. The whole line stays the
    // header's title and a phone's status sheet.
    let statusRestFull = '', statusRestShort = '', statusRestTiny = '';
    // tinyText: the last form before the line leaves the row (a wait's bare "Step 5 of 10": the step is never cut off)
    function fitStatusRest(fullText, shortText, tinyText) {
      if (typeof fullText === 'string') { statusRestFull = fullText; statusRestShort = shortText || ''; statusRestTiny = tinyText || ''; }
      const restEl = document.getElementById('statusrest');
      if (!restEl) return;
      const b = document.body.classList;
      const over = () => restEl.scrollWidth > restEl.clientWidth + 1;
      const full = statusRestFull;
      if (restEl.textContent !== full) restEl.textContent = full;
      b.remove('tx-tight');
      b.remove('status-small');
      restEl.classList.remove('rest-off');
      if (!full || (typeof phoneLayout === 'function' && phoneLayout()) || !restEl.getClientRects().length) return;
      const tiny = statusRestTiny;
      const tryTiny = () => { if (!tiny) return false; restEl.textContent = tiny; if (!over()) return true; restEl.textContent = full; return false; };
      if (b.contains('hq-tight')) { if (tryTiny()) return; restEl.classList.add('rest-off'); return; }
      if (!over()) return;
      b.add('tx-tight');
      if (!over()) return;
      const short = statusRestShort;
      if (short) {
        restEl.textContent = short;
        if (!over()) return;
        restEl.textContent = full;
      }
      if (tryTiny()) return;
      restEl.classList.add('rest-off');
      // The count is never cut off: if it and the tap still overflow the
      // line, the line steps down to 16px.
      const stEl = document.getElementById('status');
      const cntEl = document.getElementById('statuscount');
      const cut = () => (stEl && stEl.scrollWidth > stEl.clientWidth + 1) || (cntEl && cntEl.scrollWidth > cntEl.clientWidth + 1);
      if (cut()) b.add('status-small');
    }
    let fitRestFrame = 0;
    window.addEventListener('resize', () => {
      if (!fitRestFrame) fitRestFrame = requestAnimationFrame(() => { fitRestFrame = 0; try { fitStatusRest(); } catch (e) {} });
    });
    try {
      const hdrMq = window.matchMedia('(max-width: 700px), (max-height: 500px)');
      if (hdrMq.addEventListener) hdrMq.addEventListener('change', () => { try { __C.act.stale('status'); } catch (e) {} });
    } catch (e) {}
    yield 900;
    // The lamp itself is painted by paintOnAir (confirmed design, above).
    // An open roster repaints with it.
    function paintOnAirSide() {
      try { if (document.getElementById('roster').classList.contains('open')) paintRoster(); } catch (e) {}
    }
    yield 915;
    function releaseHeld(p) {
      if (!p) return;
      if (p.held) __C.act.stale('roster');
      p.held = false;
      if (p.tile && !p.headless && !p.tile.parentNode && typeof grid !== 'undefined' && grid) grid.appendChild(p.tile);
      if (p.video) { const pr = p.video.play(); if (pr && pr.catch) pr.catch(function () {}); }
    }
    function paintWaitingSelf() {
      const el = document.getElementById('waitself');
      if (!el) return;
      const on = __C.model.door.iAmWaiting();
      el.classList.toggle('on', on);
      const h = el.querySelector('h3');
      const p = el.querySelector('p');
      if (h) h.textContent = __G.pure.uiText('waitSelf', 'The host will let you in');
      if (p) p.textContent = __G.pure.uiText('waitSelfNote', 'You can see this meeting when someone admits you.');
    }
    yield 923;
    let renameEditId = null;
    yield 928;
    function paintRoster() {
      const el = document.getElementById('roster');
      if (!el) return;
      const find = document.getElementById('roster-find');
      const q = (find && find.value || '').trim().toLowerCase();
      const all = __C.model.roster.rosterRows();
      const rows = all.filter((r) => !q || String(r.name).toLowerCase().indexOf(q) >= 0);
      const title = document.getElementById('roster-title');
      const allN = all.length + (all.more || 0);   // the named rows and the far people the fold only counts
      if (title) title.textContent = allN + ' ' + (allN === 1 ? __G.pure.uiText('rosterPersonOne', 'person') : __G.pure.uiText('rosterPeople', 'people'));
      const close = document.getElementById('roster-close');
      if (close) close.textContent = __G.pure.uiText('rosterClose', 'Close');
      if (find) {
        const ph = __G.pure.uiText('rosterFind', 'Find a name');
        if (find.getAttribute('placeholder') !== ph) find.setAttribute('placeholder', ph);
      }
      const host = document.getElementById('roster-host');
      if (host) {
        host.hidden = !__C.model.door.mayHost();
        host.textContent = '';
        if (__C.model.door.mayHost()) {
          const lab = document.createElement('span');
          lab.textContent = __G.pure.uiText('waitRoom', 'Waiting room');
          const tog = document.createElement('button');
          tog.type = 'button';
          tog.id = 'roster-wait-toggle';
          const on = !!__C.model.door.waitingSince();
          tog.className = on ? 'on' : '';
          tog.textContent = on ? __G.pure.uiText('waitOn', 'On') : __G.pure.uiText('waitOff', 'Off');
          tog.setAttribute('aria-pressed', on ? 'true' : 'false');
          tog.onclick = () => __C.act.setWaitingRoom(!__C.model.door.waitingSince());
          host.appendChild(lab);
          host.appendChild(tog);
        }
      }
      const waitlist = document.getElementById('roster-waitlist');
      if (waitlist) {
        waitlist.textContent = '';
        if (__C.model.door.mayHost() && __C.model.door.waitingSince()) {
          const head = document.createElement('div');
          head.className = 'roster-waithead';
          head.id = 'roster-wait-head';
          const waiting = __C.model.door.waitingRows().filter((r) => !q || String(r.name).toLowerCase().indexOf(q) >= 0);
          head.textContent = __G.pure.uiText('waitHeading', 'Waiting');
          waitlist.appendChild(head);
          if (!waiting.length) {
            const empty = document.createElement('div');
            empty.className = 'roster-empty';
            empty.id = 'roster-wait-empty';
            empty.textContent = __G.pure.uiText('nobodyWaiting', 'No one is waiting');
            waitlist.appendChild(empty);
          }
          for (const w of waiting) {
            const row = document.createElement('div');
            row.className = 'roster-row';
            row.dataset.wait = w.id;
            const nm = document.createElement('span');
            nm.className = 'nm';
            nm.textContent = w.name;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'admitbtn';
            b.textContent = __G.pure.uiText('admit', 'Admit');
            b.setAttribute('aria-label', __G.pure.uiText('admit', 'Admit') + ' ' + w.name);
            b.onclick = () => __C.act.admitGuest(w.id);
            row.appendChild(nm);
            row.appendChild(b);
            waitlist.appendChild(row);
          }
        }
      }
      const list = document.getElementById('roster-list');
      if (!list) return;
      list.textContent = '';
      for (const r of rows) {
        const row = document.createElement('div');
        row.className = 'roster-row';
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = r.name + (r.me ? ' (' + __G.pure.uiText('you', 'you') + ')' : '');
        row.appendChild(nm);
        // The voluntary bot declaration the seat made (the same bit the phone list tags): a plain label, nothing more.
        if (r.bot) { const bt = document.createElement('span'); bt.className = 'bot-tag'; bt.textContent = __G.pure.uiText('peopleBot', 'bot'); row.appendChild(bt); }
        const flags = [];
        if (r.stage) flags.push(__G.pure.uiText('onAir', 'On air'));
        if (r.hand) flags.push(__G.pure.uiText('hand', 'Hand'));
        if (r.roomMute) flags.push(__G.pure.uiText('forEveryone', 'For all'));
        else if (r.muted) flags.push(__G.pure.uiText('muted', 'Muted'));
        if (r.camOff) flags.push(__G.pure.uiText('camOffChip', 'Camera off'));
        if (r.reconnecting) flags.push(__G.pure.uiText('rcReconnecting', 'Reconnecting\u2026'));   // only when that person allows remote control awareness
        if (!r.me && r.resetBy) flags.push(__G.pure.uiText('nameResetBy', 'Name reset by {name}').replace('{name}', r.resetBy));   // the core's row says who reset the name
        if (flags.length) {
          const f = document.createElement('span');
          f.className = 'flags';
          f.textContent = flags.join(' · ');
          row.appendChild(f);
        }
        // As on the tile: no Mute for someone already muted by their own hand.
        const mayMute = !r.me && !r.fold && !(r.muted && !r.roomMute) && !(__C.model.door.hasAdminRoom() && !__C.model.door.amAdmin());
        if (mayMute) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mutebtn' + (r.roomMute ? ' on' : '');
          const words = __G.pure.hostWords('mute', r.roomMute);
          b.textContent = words;
          b.setAttribute('aria-label', words + ': ' + r.name);
          b.onclick = () => {
            let on = false;
            try { const cur = __C.model.door.modOf(r.id).mute; on = !(cur && cur.on); } catch (e) { on = true; }
            __C.act.moderate(r.id, 'mute', on);
            paintRoster();
          };
          row.appendChild(b);
        }
        if (__C.model.door.mayHost() && !r.me && !r.fold) {
          const acts = document.createElement('div');
          acts.className = 'acts';
          if (!__C.model.door.hasAdminRoom()) {
            // An open-floor room: a name can only be reset to the neutral default, and nobody is spotlit.
            if (!r.resetBy) {
              const reset = document.createElement('button');
              reset.type = 'button';
              reset.className = 'renamebtn';
              reset.textContent = __G.pure.uiText('resetName', 'Reset name');
              reset.title = __G.pure.uiText('resetNameTip', 'Show this person as Guest for everyone here. Everyone sees that you did it.');   // the roster says who (nameResetBy)
              reset.setAttribute('aria-label', __G.pure.uiText('resetName', 'Reset name') + ' ' + r.name);
              reset.onclick = () => { __C.act.renameGuest(r.id, __C.model.consts.RENAME_RESET()); };
              acts.appendChild(reset);
            }
          } else if (renameEditId === r.id) {
            const input = document.createElement('input');
            input.className = 'renamebox';
            input.value = r.name;
            input.setAttribute('aria-label', __G.pure.uiText('rename', 'Rename') + ' ' + r.name);
            const save = document.createElement('button');
            save.type = 'button';
            save.className = 'renamesave';
            save.textContent = __G.pure.uiText('saveName', 'Save');
            const commit = () => { renameEditId = null; __C.act.renameGuest(r.id, input.value); };
            save.onclick = commit;
            input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } });
            acts.appendChild(input);
            acts.appendChild(save);
          } else {
            const ren = document.createElement('button');
            ren.type = 'button';
            ren.className = 'renamebtn';
            ren.textContent = __G.pure.uiText('rename', 'Rename');
            ren.setAttribute('aria-label', __G.pure.uiText('rename', 'Rename') + ' ' + r.name);
            ren.onclick = () => { renameEditId = r.id; paintRoster(); const box = document.querySelector('.renamebox'); if (box) { try { box.focus(); box.select(); } catch (e) {} } };
            const spot = document.createElement('button');
            spot.type = 'button';
            spot.className = 'spotbtn' + (__C.act.hostSpot(r.id) ? ' on' : '');
            spot.textContent = __C.act.hostSpot(r.id) ? __G.pure.uiText('inView', 'In view') : __G.pure.uiText('spotlight', 'Spotlight');
            spot.setAttribute('aria-label', (__C.act.hostSpot(r.id) ? __G.pure.uiText('inView', 'In view') : __G.pure.uiText('spotlight', 'Spotlight')) + ' ' + r.name);
            spot.onclick = () => __C.act.spotlightGuest(r.id, !__C.act.hostSpot(r.id));
            acts.appendChild(ren);
            acts.appendChild(spot);
          }
          row.appendChild(acts);
        }
        list.appendChild(row);
      }
      if (all.more && !q) {   // SUB.11: far people the fold counts and does not name (a big room, or names still on their way)
        const row = document.createElement('div');
        row.className = 'roster-row roster-more';
        row.id = 'roster-more';
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = __G.pure.uiText('rosterAndMore', 'and {n} more').replace('{n}', String(all.more));
        row.appendChild(nm);
        list.appendChild(row);
      }
    }
    function toggleRoster(force) {
      const el = document.getElementById('roster');
      if (!el) return;
      const open = typeof force === 'boolean' ? force : !el.classList.contains('open');
      el.classList.toggle('open', open);
      const btn = document.getElementById('statuscount');
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) paintRoster();
    }
    const statusCountBtn = document.getElementById('statuscount');
    if (statusCountBtn) statusCountBtn.onclick = () => { if (!phoneLayout()) toggleRoster(); };
    const rosterClose = document.getElementById('roster-close');
    if (rosterClose) rosterClose.onclick = () => toggleRoster(false);
    const rosterFind = document.getElementById('roster-find');
    if (rosterFind) rosterFind.addEventListener('input', () => paintRoster());
    yield 1094;
    function refreshAvatarSurfaces() {
      try { paintBroadcastIdent(); } catch (e) {}
      try { if (chatPanelOpen()) renderChat(); } catch (e) {}
      try { if (transcriptShown()) renderTranscript(); } catch (e) {}
      try { if (whoModal && whoModal.style.display === 'flex') showWhoModal(); } catch (e) {}
    }
    yield 1169;
    const STAGE_HEAR_MS = GifOS.timings.STAGE_HEAR_MS;
    let platePaintT = 0;
    function paintStagePlate() {
      try { paintStageBlurWhy(); } catch (e) {}   // a strip just bound wears its blur at once (STAGEBLUR)
      try { GifOS.viewKit.stageNames(__C, __M); } catch (e) {}   // the stagers' names over the Stage picture
      const el = document.getElementById('bc-stage');
      const line = document.getElementById('bc-stage-line');
      if (!el || !line) return;
      if (!__C.model.room.BROADCAST()) { el.hidden = true; return; }
      const ident = document.getElementById('bc-ident');
      const picture = !!document.querySelector('#stagefeed .rowtile') || !!(ident && ident.classList.contains('on'));
      el.hidden = picture;
      if (picture) return;
      let on = false;
      try { on = typeof __C.model.me.myStatus() !== 'undefined' && !!__C.model.me.myStatus().stg; } catch (e) { on = false; }
      if (on) { line.textContent = 'You are on stage. Your camera is off.'; return; }
      // An ended service has one sentence, the plate. The overlay stays off.
      if (__C.model.bc.bcEndedInRoom()) {
        line.textContent = 'The stage is clear.';
        return;
      }
      // "The stage is clear." only once it is known. Someone else on stage
      // with no picture yet: their feed is on its way. Nobody heard from yet,
      // before and just after joining: still joining (a silent room reads clear
      // STAGE_HEAR_MS after joinRoom, so the line never hangs on joining).
      const nameOf = (id) => ((__C.model.roster.peers().get(id) || {}).name || __C.model.roster.rosterNames()[id] || '').trim();
      // A host whose live status says on stage counts before the roster
      // lists them (it lags their first status by a beat or more).
      const others = __C.model.stage.ids().filter((id) => id !== __C.model.me.myId())
        .concat(__C.model.door.admins().filter((id) => id !== __C.model.me.myId() && __C.model.stage.stageClaimOf(id)));
      // Not in yet, or lost: the Stage is not known, so it is never "clear" (the one join state, joinState).
      let js = null;
      try { js = __C.model.me.joinState(); } catch (e) { js = { state: 'connecting', w: null }; }
      if (js && js.state === 'reconnecting') { line.textContent = 'Reconnecting to the broadcast…'; return; }
      if (others.length) {
        const nm = others.map(nameOf).find((x) => x);
        line.textContent = nm ? 'Connecting to ' + nm + '…' : 'Connecting to the stage…';
        return;
      }
      if (js && js.state === 'connecting') { line.textContent = js.w && js.w.what ? js.w.what + '…' : 'Connecting to the broadcast…'; return; }
      // Heard means the host is known (a hosted room's first status from
      // them can land before their host proof, when they are not yet on the
      // stage), or in an open room anyone's status. The host knows its stage.
      const meHost = (__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin');
      const heard = meHost || (__C.model.door.hasAdminRoom() ? __C.model.door.admins().some((id) => id !== __C.model.me.myId()) : Array.from(__C.model.roster.statusOf().keys()).some((id) => id !== __C.model.me.myId()));
      const wait = __C.model.room.roomJoinedAt() ? __C.model.room.roomJoinedAt() + STAGE_HEAR_MS - Date.now() : 1;
      if (!heard && wait > 0) {
        line.textContent = 'Joining the broadcast…';
        clearTimeout(platePaintT);
        if (__C.model.room.roomJoinedAt()) platePaintT = setTimeout(paintStagePlate, wait + 50);
        return;
      }
      line.textContent = 'The stage is clear.';
    }
    function paintBroadcastIdent() {
      const el = document.getElementById('bc-ident');
      if (!el) return;
      if (!__C.model.room.BROADCAST()) { el.classList.remove('on'); return; }
      const stage = __C.model.stage.ids();
      let pid = stage.length ? stage[0] : null;
      if (!pid && typeof __C.model.door.amAdmin() !== 'undefined' && __C.model.door.amAdmin()) pid = __C.model.me.myId();
      // The card is the Stage's person, or the host off stage: never a fellow watcher (a watcher's name and picture are
      // seen only once the host puts them on stage).
      if (!pid) { const hosts = __C.model.door.adminsNow() || []; pid = hosts.find((id) => __C.model.roster.peers().has(id)) || null; }
      if (!pid) { el.classList.remove('on'); return; }
      const isMe = pid === __C.model.me.myId();
      const st = isMe ? __C.model.me.myStatus() : (__C.model.roster.statusOf().get(pid) || {});
      const camOn = isMe ? __C.model.me.myStatus().camOff === false : st.camOff === false;
      // A screen share is a picture too, camera or not, and so is a rebroadcast (the clip is the picture).
      if (camOn || st.scr || st.rb) { el.classList.remove('on'); if (typeof paintStagePlate === 'function') paintStagePlate(); return; }
      let url = '', hash = '', name = '';
      if (isMe) {
        const a = (GifOS.store.identity() || {}).avatar;
        if (a && a.url) { url = a.url; hash = a.hash || ''; }
        name = __C.model.me.myName();
      } else {
        const p = __C.model.roster.peers().get(pid);
        if (p && p.avatarUrl) { url = p.avatarUrl; hash = p.avatarHash || ''; }
        name = __C.model.roster.displayName(pid) || (p && p.name) || '';
      }
      const img = document.getElementById('bc-ident-img');
      const nm = document.getElementById('bc-ident-name');
      if (nm) nm.textContent = name || '';
      if (img) {
        if (url) {
          if (img.getAttribute('data-hash') !== hash) { img.src = url; img.setAttribute('data-hash', hash); }
        } else img.removeAttribute('src');
        // Another person: the picture wears the receiver blur for them (the tile avatar rule). My own picture is mine to see.
        img.dataset.face = url && !isMe ? pid : '';
        __C.act.sink(img, { role: 'bc', id: 'ident', face: img.dataset.face ? { id: pid, where: 'row', pic: 'avatar' } : { pic: 'none' }, kind: 'pic' });
      }
      const init = document.getElementById('bc-ident-init');
      if (init) init.textContent = (name.trim()[0] || '').toUpperCase();
      // No picture is still someone: on a stage frame that is black, the
      // initial and the name stand in for it.
      el.classList.toggle('pic', !!url);
      el.classList.toggle('me', isMe);
      el.classList.toggle('on', !!(url || (name && document.querySelector('#stagefeed .rowtile'))) && !(isMe && typeof bcLinkOnStage === 'function' && bcLinkOnStage()));
      if (typeof paintStagePlate === 'function') paintStagePlate();
    }
    function avatarChip(byId) {
      let url = '', hash = '';
      if (byId === __C.model.me.myId()) {
        const a = (__G.store.identity() || {}).avatar;
        if (a && a.url) { url = a.url; hash = a.hash || ''; }
      } else {
        const q = __C.model.roster.peers().get(byId);
        if (q && q.avatarUrl) { url = q.avatarUrl; hash = q.avatarHash || ''; }
      }
      if (!url) return '';
      const q2 = byId === __C.model.me.myId() ? null : __C.model.roster.peers().get(byId);
      return '<img class="avchip" alt="" data-hash="' + __G.std.escapeHtml(hash) + '"' + (q2 && q2.avatarNote ? ' title="' + __G.std.escapeHtml(q2.avatarNote) + '"' : '') + ' src="' + url + '">';
    }
    function turnPaint() {
      const facts = __C.model.room.turnLinks() ? Array.from(__C.model.room.turnFacts().values()) : [];
      // every person tile, a pair's or a carried one (a person whose media a friend brings has no pair here)
      for (const tile of document.querySelectorAll('.tile[data-peer]')) {
        const pid = tile.dataset.peer; if (!pid || pid === __C.model.me.myId()) continue;
        const p = { id: pid, tile };
        const show = __C.model.net.turnHeld(p.id, facts);
        // TURN.13: the far end paused its video because the server throttles (vouched: nothing to subscribe to)
        const busy = !show && !!__C.model.room.turnLinks() && __C.model.room.turnLinks().farBusy(p.id);
        let bel = p.tile.querySelector(':scope > .tpause-busy');
        if (busy && !bel) {
          bel = document.createElement('div'); bel.className = 'tpause tpause-busy'; bel.setAttribute('role', 'note');
          const t = document.createElement('span'); t.textContent = __G.pure.uiText('turnBusy', 'Video is paused: the connection is busy. It comes back by itself.'); bel.appendChild(t);
          p.tile.appendChild(bel);
        } else if (!busy && bel) bel.remove();
        // the note says WHY video is held, naming only a network the page knows (meet-turn netWhy) and the person by name
        let say;
        if (show) { const nm = ((__C.model.roster.peers().get(pid) || {}).name || __C.model.roster.rosterNames()[pid] || '').trim(); const tl = __C.model.room.turnLinks(); const why = tl && tl.netWhy ? tl.netWhy(pid) : ''; say = (__G.meetStatus ? __G.meetStatus.words(why === 'mine' ? 'videoPausedRelayMine' : why === 'far' && nm ? 'videoPausedRelayFar' : 'videoPausedRelay', { name: nm }, __G.pure.uiText) : ''); }
        pauseNote(p.tile, show, say);
        if ((p.tile.dataset.tpHeld === '1') !== show) { p.tile.dataset.tpHeld = show ? '1' : ''; try { __C.act.stale('tile', pid); } catch (e) {} }   // the face card follows the hold (syncAvatarFeed)
      }
      // SUB.4 + TURN.11 for every seat: the Stadium that shows a far room over a pipe with no video says so, with the same
      // note and Subscribe as a tile (Nathan 11-14: the note goes on the strip, not only on the pipe holders' tiles)
      const sd = document.querySelector('#stadium [data-row="sd"]');
      if (sd) { let far = 0; try { far = __C.model.members.far(); } catch (e) {} const sp = !!__C.model.room.turnLinks() && GifOS.meetTurn.stripPaused(facts, far); pauseNote(sd, sp);
        // the gallery shows the Stadium through its box (#stadwhole), never the parked strip: the note goes there too
        const whole = document.getElementById('stadwhole'); if (whole) pauseNote(whole, sp); }
      try { ctTurnPaint(facts); } catch (e) {}
    }
    // S6 (Nathan 2026-11-17): a screen shared by someone whose video reaches me only over the free audio-only TURN link
    // cannot arrive; its pane says so, with Subscribe, instead of a dark stage with their big initial. The TURN rule is
    // unchanged: this is only the words on the pane.
    function shareFirewallWords(name) {
      return __G.pure.uiText('turnShareFirewall', '{name}’s network firewall lets a screen share through only on a paid subscription. Subscribe to see {name}’s screen.').split('{name}').join(name || '…');
    }
    function ctTurnPaint(facts) {
      if (typeof __C.model.content.CT() === 'undefined' || !__C.model.content.CT() || !__C.model.content.CT().items) return;
      for (const it of __C.model.content.CT().items) {
        if (it.kind !== 'screen') continue;
        const pane = ctv && ctv.panes.get(it.key); if (!pane) continue;
        const held = !it.mine && __C.model.net.turnHeld(it.sid, facts);
        pauseNote(pane, held, held ? shareFirewallWords(it.name) : '');
      }
    }
    // THE PAUSED NOTE on a host: a person's tile (pausedBy), or the Stadium strip that stands for a far room whose pipe
    // carries no video (stripPaused): the named state's sentence and one tap to subscribe or buy the pass.
    // say: the sentence, when the host is not a person (a shared screen's pane, S6); else the named state's.
    function pauseNote(host, show, say) {
      let el = host.querySelector(':scope > .tpause:not(.tpause-busy)');
      if (show && el && say && el.dataset.say !== say) { el.remove(); el = null; }   // a new sharer name: the note is built again with its words
      if (show && !el) {
        // VIDEO IS PAUSED: the named state's sentence (meet-status videoPausedRelay*: why, outside GifOS's control) over the
        // dark tile, and one small link to subscribe ($2 monthly, PayPal). A subscription's vouch turns this link's video on where it is:
        // the next paint finds the link carrying video and takes the note away.
        el = document.createElement('div'); el.className = 'tpause'; el.setAttribute('role', 'note');
        const t = document.createElement('span'); t.className = 'tpause-say';
        const said = say || (__G.meetStatus ? __G.meetStatus.words('videoPausedRelay', undefined, __G.pure.uiText) : '');
        if (say) el.dataset.say = say;
        t.textContent = said; el.appendChild(t);
        // Subscribe is offered on every paused tile.
        if (window.GifOS && GifOS.rights && GifOS.rights.offer) {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'tpause-sub';
          b.textContent = __G.pure.uiText('turnSubscribeLink', 'Subscribe');
          b.addEventListener('click', async (e) => {
            e.stopPropagation(); b.disabled = true;
            try {
              const r = await GifOS.rights.offer('turnVideoLinks', { buy: 'plan', say: (w) => { t.textContent = w; } });   // the cheapest plan that carries video over TURN
              if (!r.ok) { t.textContent = said; b.disabled = false; }
            } catch (x) { t.textContent = said; b.disabled = false; }
          });
          el.appendChild(b);
          // or the four-hour pass: $1 once through PayPal, Unlimited for the next 4 hours (never a subscription)
          const b4 = document.createElement('button'); b4.type = 'button'; b4.className = 'tpause-pass';
          b4.textContent = __G.pure.uiText('turnPass4hLink', 'or $1 for 4 hours');
          b4.addEventListener('click', async (e) => {
            e.stopPropagation(); b4.disabled = true; b.disabled = true;
            try {
              const r = await GifOS.rights.offer('turnVideoLinks', { buy: 'pass', say: (w) => { t.textContent = w; } });
              if (!r.ok) { t.textContent = said; b4.disabled = false; b.disabled = false; }
            } catch (x) { t.textContent = said; b4.disabled = false; b.disabled = false; }
          });
          el.appendChild(b4);
        }
        host.appendChild(el);
        // The sentence takes the middle. Drop a blur reason that was already
        // painted there; paintBlurWhy will not put it back while this note shows.
        const why = host.querySelector(':scope > .blurwhy');
        if (why && /(^|\s)blurwhy(\s|$)/.test(String(why.className || ''))) why.remove();
      } else if (!show && el) el.remove();
    }
    yield 1195;
    // A tile back on the grid (it is not there now).
    function paintTileOnGrid(tile) { if (!tile.parentNode) grid.appendChild(tile); }
    yield 1198;
    // A full-screen view that is open follows a new picture's size (rebuildPc).
    function wireFsResize(p) { if (p.video && fsview.classList.contains('on')) p.video.addEventListener('resize', () => fsRefreshIfOpen(), { once: true }); }
    yield 1320;
    // The joining veil, drawn from the meeting's model: null takes it down; else { w, vw, refusal } (the progress beat,
    // its words, the relay's refusal).
    let joinVeilEl = null;
    function paintJoinVeil(m) {
      if (!m) { if (joinVeilEl) { joinVeilEl.remove(); joinVeilEl = null; } return; }
      if (!joinVeilEl) {
        joinVeilEl = document.createElement('div');
        joinVeilEl.id = 'joinveil';
        joinVeilEl.innerHTML = '<div class="jv-box" role="status" aria-live="polite"><div class="jv-spin"></div><p class="pg-step" id="jv-s"></p><h3 id="jv-t"></h3><p id="jv-p"></p></div>';
        document.body.appendChild(joinVeilEl);
      }
      const w = m.w, vw = m.vw, refusal = m.refusal;
      const veilSay = (step, title, body) => {
        const hs = joinVeilEl.querySelector('#jv-s');
        const ht = joinVeilEl.querySelector('#jv-t');
        const hp = joinVeilEl.querySelector('#jv-p');
        if (hs && hs.textContent !== step) hs.textContent = step;
        if (ht && ht.textContent !== title) ht.textContent = title;
        if (hp && hp.textContent !== body) hp.textContent = body;
      };
      if (w) {
        joinVeilEl.dataset.flow = w.flow; joinVeilEl.dataset.step = w.step; joinVeilEl.dataset.x = String(w.x); joinVeilEl.dataset.y = String(w.y);
      }
      joinVeilEl.dataset.refused = refusal ? String(refusal.code) : '';
      const spin = joinVeilEl.querySelector('.jv-spin');
      if (spin && spin.hidden !== !vw.spin) spin.hidden = !vw.spin;
      // A page too old for this meeting (2026-11-27): "Reload the page to update" left a computer pinned to an
      // older release in Settings on that release. The veil says what is true and offers one tap, Update GifOS
      // (GifOS.update.now: unpin, then this link on the live release).
      const U = GifOS.update, old = !!(refusal && U && U.refusedTooOld && U.refusedTooOld(refusal));
      const ow = old ? U.tooOldWords() : null;
      let go = joinVeilEl.querySelector('#jv-update');
      if (ow && ow.action && !go) {
        go = document.createElement('button'); go.type = 'button'; go.className = 'jv-go'; go.id = 'jv-update';
        go.onclick = () => { go.disabled = true; GifOS.update.now().then(() => { go.disabled = false; }); };
        joinVeilEl.querySelector('.jv-box').appendChild(go);
      }
      if (go) { const t = ow && ow.action ? ow.action : ''; if (go.textContent !== t) go.textContent = t; go.hidden = !t; }
      if (ow) veilSay('', ow.title, ow.body);
      else veilSay(vw.step, vw.title, vw.body);
      // GifOS out of reach: the offline words sit over every card (the appearance card too), so the person reads them
      const off = !!(vw && vw.offline);
      if (joinVeilEl.classList.contains('jv-offline') !== off) joinVeilEl.classList.toggle('jv-offline', off);
      // that sheet covers the header, so it carries the build label itself (the version stays readable on every screen)
      let jb = joinVeilEl.querySelector('.jv-build');
      if (off && !jb) { jb = document.createElement('p'); jb.className = 'jv-build'; joinVeilEl.querySelector('.jv-box').appendChild(jb); }
      if (jb) { const bb = document.getElementById('build-badge') || document.getElementById('gifos-build-float'); const t = off && bb ? bb.textContent : ''; if (jb.textContent !== t) jb.textContent = t; }
    }
    yield 1323;
    // The step line in the places a wait shows that are not the status line:
    // the password prompt and the waiting room screen.
    function paintProgressSteps(w) {
      const put = (id, show) => {
        const el = document.getElementById(id);
        if (!el) return;
        const t = show && w ? w.stepOnly + (w.secs ? ' · ' + w.secs : '') : '';
        if (el.textContent !== t) el.textContent = t;
        if (el.hidden !== !t) el.hidden = !t;
      };
      put('pw-step', !!(w && w.step === 'password'));
      put('waitdoor-step', !!(w && w.step === 'admit'));
    }

    // ---- THE EMPTY APP ROOM (#appwait) ---------------------------------------
    // A guest opening an app invite gets the app from WHOEVER IS IN THE ROOM
    // holding it — there is no server copy. So an invite opened after the
    // friend closed the app lands in an empty room: seated fine, no ad ever
    // comes, and until this panel existed the page just sat BLANK, explaining
    // nothing (reported from a day-old invite link, 2026-08-25). The panel is
    // the app-room counterpart of the join veil above and yields to it (z 30
    // vs 35): the veil answers "am I in?", this answers "I'm in — where's the
    // app?". Two honest escalations, decided each tick so a returning host
    // dissolves it the moment their ad lands (mountClientApp → has-app):
    //   < 12s   spinner — the ad normally lands in the first status beats
    //   ≥ 12s   no ad + nobody else here  → the invite is dormant, say why
    //           no ad + others waiting too → the HOST is the missing piece
    // It never shows for a founder (their own runApp mounts has-app) and
    // never over the call layer (call-on: the room is visibly alive).
    let appWaitEl = null, appWaitSince = 0;
    setInterval(() => {
      const kill = () => { appWaitSince = 0; if (appWaitEl) { appWaitEl.remove(); appWaitEl = null; } };
      if (!__C.model.apps.ROOM().appPinned || __C.model.apps.ROOM().solo || !__C.model.room.sessId()) return kill();
      if (document.body.classList.contains('has-app') || __C.model.apps.appKey() || __C.model.me.myStatus().app
        || document.body.classList.contains('call-on')) return kill();
      const now = Date.now();
      if (!appWaitSince) { appWaitSince = now; return; }
      if (now - appWaitSince < GifOS.timings.APP_WAIT_SHOW_MS) return; // instant mounts never see it
      if (!appWaitEl) {
        appWaitEl = document.createElement('div');
        appWaitEl.id = 'appwait';
        appWaitEl.innerHTML = '<div class="jv-box"><div class="jv-spin"></div><h3 id="aw-t">Looking for the app…</h3><p id="aw-p">You’re in the room. The app comes over from whoever is sharing it.</p></div>';
        document.body.appendChild(appWaitEl);
      }
      if (now - appWaitSince < GifOS.timings.APP_WAIT_SAY_MS) return;
      // Long enough: the ad rides the first status beats, and 12s is past
      // every join+gossip horizon. Nothing is coming — say which piece is
      // missing. (No spinner from here on: nothing is spinning.)
      const spin = appWaitEl.querySelector('.jv-spin');
      if (spin) spin.remove();
      const others = Math.max(0, __C.model.members.count() - 1);   // the one count, me left out
      if (appWaitEl.dataset.said === String(others)) return; // same story — don't rewrite it every tick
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
    }, 1000);
    yield 1486;   // the hold's deadline; 0 = no hold armed
    const PW_GRANT_HOLD_MS = GifOS.timings.PW_GRANT_HOLD_MS;
    function capPaint() {
      const b = document.getElementById('capbtn'), n = document.getElementById('capnote');
      const show = !__C.model.me.av() && !__C.model.cc.capOn() && !!(__G.sub && __G.rights && __G.rights.proofFor) && __C.model.room.license().capture;   // the plan here can take charge; taking it is the core's need (capTry)
      if (b) { b.style.display = show ? '' : 'none'; b.disabled = __C.model.chat.capBusy(); }
      if (n) { n.style.display = __C.model.cc.capOn() ? '' : 'none'; n.textContent = __C.model.door.amAdmin() ? __G.pure.uiText('capYou', 'You have taken charge of this meeting') : __G.pure.uiText('capNote', 'Someone has taken charge of this meeting'); }
      try { applyAdminUi(); } catch (e) {}
    }
    { const b = document.getElementById('capbtn'); if (b) b.onclick = () => __C.act.capTry(); }
    yield 1571;
    function applyAdminUi() {
      const hasAdmin = __C.model.door.hasAdminRoom();
      document.body.classList.toggle('admroom', hasAdmin);
      document.body.classList.toggle('notadmin', hasAdmin && !__C.model.door.amAdmin());
      __C.act.surface({ adminFace: __C.model.door.amAdmin() });
      document.body.classList.toggle('amadmin', __C.model.door.amAdmin());
      const ab = document.getElementById('admbtn');
      // The Admin button only exists INSIDE an admin room now — it's sign-in +
      // ban management. Creating an admin room lives in Invite. A plain room has
      // no admin and never can, so there's nothing for this button to do there.
      ab.style.display = __C.model.me.av() ? '' : 'none';   // sign-in to a room with a verifier (a captor is admin by its capture)
      ab.textContent = __C.model.door.amAdmin() ? __G.pure.uiText('admBtn', 'Host') : __G.pure.uiText('admSignIn', 'Host password');
      ab.title = __C.model.door.amAdmin() ? __G.pure.uiText('admTipOn', 'Host controls: room password, chat and waiting room')
        : __G.pure.uiText('admTipOff', 'This room has a host — enter the host password to get the host controls');
      const pwb = document.getElementById('pwbtn');
      const pwLocked = hasAdmin && !__C.model.door.amAdmin();   // a captured open room too: its admin's
      pwb.disabled = pwLocked;
      pwb.title = pwLocked
        ? __G.pure.uiText('pwTipAdmin', 'This room\'s password is managed by its host (or by whoever took charge of it)')
        : __G.pure.uiText('pwTip', 'Lock this room with a password');
      // Vote-off only exists where there is no admin to ban bad actors.
      document.body.classList.toggle('canvote', !hasAdmin);
      try { paintHostPwOffer(); } catch (e) {}
      if (typeof updateMuteAllBtn === 'function') updateMuteAllBtn();
      if (typeof updateBlurAllBtn === 'function') updateBlurAllBtn();
      if (typeof updateCamAllBtn === 'function') updateCamAllBtn();
      paintChatGate(); renderChat(); // signing in as admin grows the chat toggle + per-line deletes
      try { waitPaint(); } catch (e) {}
      try { paintBroadcastRole(); } catch (e) {}
      if (typeof paintBroadcastChrome === 'function') paintBroadcastChrome();
    }
    yield 1576;
    function showLoadRefusal(msg) { const d = document.createElement('div'); d.id = 'load-gate-msg'; d.setAttribute('role', 'alert'); d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;padding:14px 16px;background:#b00020;color:#fff;font:16px system-ui,sans-serif;text-align:center'; d.textContent = msg; document.body.appendChild(d); }
    yield 1578;   // var: the join veil (above) reads it before this line runs
    function showRelayBusy() {
      __C.act.say('\u23f3 ' + __C.model.net.net().BUSY_TEXT, GifOS.timings.RELAY_BUSY_SHOW_MS);
      try { const el = document.getElementById('status'); if (el && el.dataset) el.dataset.kind = 'busy'; } catch (e) {}
    }
    yield 1598;
    // L29.4 (the core's lgLeave leaves and knocks again): the line that says why, on while it rejoins.
    let lgNoteEl = null;
    function lgNote(on) {
      if (on && !lgNoteEl) { lgNoteEl = document.createElement('div'); lgNoteEl.id = 'massbanner'; lgNoteEl.setAttribute('role', 'status'); lgNoteEl.textContent = __G.pure.uiText('deviceOverload', 'Your device couldn’t keep up with the meeting, so it is joining again.'); document.body.appendChild(lgNoteEl); }
      else if (!on && lgNoteEl) { lgNoteEl.remove(); lgNoteEl = null; }
    }
    // A picture that stops says so, never a silent frozen tile. A Stage strip or Stadium that had frames and has shown none
    // for STALL_MS while the tab is in view gets a plain line; a shared screen may rightly stand still. The banner adds why,
    // and only when both hold: this seat's picture stalled, and its own mass-leave sense names many people gone. Two goodbyes
    // arm that sense for the seat's healing; ordinary churn does that, so the banner wants MASS_MANY of them.
    const STALL_MS = GifOS.timings.STALL_MS;
    const stallOf = new WeakMap();
    let massBannerEl = null, massBannerAt = 0;
    const BANNER_HOLD = GifOS.timings.BANNER_HOLD;
    function stallSweep() {
      const now = Date.now(); let n = 0;
      for (const el of document.querySelectorAll('#stagefeed .rowtile, #stadium .rowtile')) {
        const v = el.querySelector('video'); if (!v) continue;
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null, fr = q ? q.totalVideoFrames : -1;
        let st = stallOf.get(v); if (!st) { st = { fr, at: now, had: false }; stallOf.set(v, st); }   // keyed on the element: a new stream that brings no frame is still a stall
        if (fr !== st.fr) { st.had = st.had || fr > 0; st.fr = fr; st.at = now; }
        if (document.hidden) st.at = now;   // a hidden tab presents nothing, so its count says nothing
        const stalled = st.had && now - st.at >= STALL_MS && !el.querySelector('.sharelabel');
        let note = el.querySelector('.stallnote');
        if (stalled && !note) { note = document.createElement('div'); note.className = 'stallnote'; note.setAttribute('role', 'status'); note.textContent = __G.pure.uiText('mediaReconnecting', '⟳ Reconnecting…'); el.appendChild(note); __G.debugLog.clog('media-stall on ' + el.dataset.row); }
        else if (!stalled && note) { note.remove(); __G.debugLog.clog('media-stall off ' + el.dataset.row); }
        if (stalled) n++;
      }
      return n;
    }
    function massBannerTick() {
      const stalled = stallSweep(), massMany = !!__C.model.members.massLeave();   // the core's L13 answer: many seats just went
      // held BANNER_HOLD past the last stalled beat, so a picture that comes and goes does not make it flicker
      if (massMany && stalled > 0) massBannerAt = Date.now();
      const on = massMany && Date.now() - massBannerAt < BANNER_HOLD;
      if (on === !!massBannerEl) return;
      __G.debugLog.clog('mass-banner ' + (on ? 'on' : 'off'));
      if (on) { massBannerEl = document.createElement('div'); massBannerEl.id = 'massbanner'; massBannerEl.setAttribute('role', 'status'); massBannerEl.setAttribute('aria-live', 'polite'); massBannerEl.textContent = __G.pure.uiText('massLeaveBanner', 'Many people just left. Reconnecting the meeting, expect a short delay.'); document.body.appendChild(massBannerEl); }
      else { massBannerEl.remove(); massBannerEl = null; }
    }
    yield 1612;
    let islandNoteEl = null;
    function islandNoteTick() {
      try { svTick(); } catch (e) {}   // the same one-second clock keeps the Stage view's offer current
      const on = __C.model.net.islandApart();
      if (on === !!islandNoteEl) return;
      __G.debugLog.clog('island-note ' + (on ? 'on' : 'off'));
      if (on) { islandNoteEl = document.createElement('div'); islandNoteEl.id = 'islandnote'; islandNoteEl.setAttribute('role', 'status'); islandNoteEl.textContent = __G.pure.uiText('islandLabel', "Some people in this meeting can’t reach you yet, so you may not see or hear everyone. This fixes itself as soon as they can."); document.body.appendChild(islandNoteEl); }
      else { islandNoteEl.remove(); islandNoteEl = null; }
    }
    const handqEl = document.getElementById('handq');
    // The banner repaints ONLY when the derived line actually changed — the
    // 2s beat costs one string compare, never idle DOM churn.
    let handqHtml = '';
    function bcActButtons(id, opts) {
      const parts = [];
      const add = (act, label) => {
        parts.push('<button type="button" data-bc-act="' + act + '" data-pid="' + __G.std.escapeHtml(id) + '">' + label + '</button>');
      };
      if (opts.promote) add('promote', 'Promote');
      if (opts.demote) add('demote', 'Demote');
      if (opts.mute) add('mute', __C.model.bc.bcModOn(id, 'mute') ? 'Unmute' : 'Mute');
      if (opts.blur) add('blur', __C.model.bc.bcModOn(id, 'blur') ? 'Unblur' : 'Blur');
      if (opts.ban) add('ban', 'Ban');
      return parts.join('');
    }
    function paintBroadcastSeats() {
      const el = document.getElementById('bc-seats');
      if (!el) return;
      if (!__C.model.room.BROADCAST() || !__C.model.door.amAdmin()) { if (el.innerHTML) el.innerHTML = ''; el.classList.remove('on'); return; }
      const ids = __C.model.stage.ids().filter((id) => id && id !== __C.model.me.myId());
      if (!ids.length) { if (el.innerHTML) el.innerHTML = ''; el.classList.remove('on'); return; }
      const html = '<div class="bc-hands-h">On stage</div>' + ids.map((id) => {
        return '<div class="bc-seat" data-id="' + __G.std.escapeHtml(id) + '"><span class="bc-seat-name">' + __G.std.escapeHtml(__C.model.roster.displayName(id)) + '</span>'
          + bcActButtons(id, { demote: true, mute: true, blur: true, ban: true }) + '</div>';
      }).join('');
      if (el.innerHTML !== html) el.innerHTML = html;
      el.classList.add('on');
    }
    function showWhoIfOpen() { if (whoModal && whoModal.style.display === 'flex') showWhoModal(); }
    yield 1623;
    function renderHandq() {
      __C.act.learnFoldedNames();
      try { paintRaisedHands(); } catch (e) {}
      const q = __C.model.hands.queue();
      handqEl.classList.toggle('on', q.length > 0);
      const stageFull = __C.model.door.amAdmin() && __C.model.stage.ids().length >= __C.model.consts.SCALE().C;
      const tot = __C.model.hands.total(q), shown = Math.min(q.length, 8);
      paintHandBtn(q, tot);
      let html;
      if (__C.model.room.BROADCAST()) {
        const rows = q.slice(0, 8).map((e) => {
          const actions = (__C.model.door.amAdmin() && e.i !== __C.model.me.myId()) ? bcActButtons(e.i, { promote: true, mute: true, blur: true, ban: true }) : '';
          return '<div class="bc-hand" data-id="' + __G.std.escapeHtml(e.i) + '"><span class="hq" data-id="' + __G.std.escapeHtml(e.i) + '">' + __G.std.escapeHtml(e.n) + '</span>' + actions + '</div>';
        }).join('');
        html = !q.length ? ''
          : '<div class="bc-hands-h">Raised hands (' + tot + ')' + (stageFull ? ' · stage full' : '') + '</div>' + rows
            + (tot > shown ? '<div class="bc-hands-h">+' + (tot - shown) + '</div>' : '');
      } else {
        const seg = (e, i) => '<span class="hq" data-id="' + __G.std.escapeHtml(e.i) + '">'
          + (i === 0 ? '<b>' + __G.std.escapeHtml(e.n) + '</b>' : __G.std.escapeHtml(e.n)) + '</span>';
        // The full stage is a fact about the queue, said once after the count.
        // "Hands up", not "waiting": the waiting room is people not yet in.
        html = !q.length ? ''
          : '✋ ' + tot + ' ' + (tot === 1 ? __G.pure.uiText('handUpOne', 'hand up') : __G.pure.uiText('handUpMany', 'hands up'))
            + (stageFull ? ' (' + __G.pure.uiText('stageFull', 'stage full') + ')' : '') + ': ' + q.slice(0, 8).map(seg).join(', ') + (tot > shown ? ', +' + (tot - shown) : '');
      }
      if (html === handqHtml) return;
      handqHtml = html;
      handqEl.innerHTML = html;
      try { paintBroadcastSeats(); } catch (e) {}
      placeHandq();
    }
    // Desktop: the queue sits just left of Fit (or of the build label while a
    // screen is shared and Fit is gone); --hq-room tells the header line how
    // much of the row it takes.
    function placeHandq() {
      if (!document.body.classList.contains('desk-ptr') || !handqEl.classList.contains('on')) {
        handqEl.style.right = '';
        handqEl.style.maxWidth = '';
        handqEl.classList.remove('hq-tight');
        document.body.classList.remove('hq-tight');
        document.body.style.removeProperty('--hq-room');
        try { placeFit(); } catch (e) {}
        return;
      }
      let edge = window.innerWidth - 14 - (parseFloat(getComputedStyle(document.body).getPropertyValue('--osw')) || 0);
      // Only what sits right of the header line limits it: a short window
      // puts the build mark at the top left, which pushed the line off screen.
      const lineEl = document.getElementById('status');
      const lineLeft = lineEl && lineEl.getClientRects().length ? lineEl.getBoundingClientRect().left : 0;
      for (const id of ['fitbtn', 'gifos-build-float']) {
        const el = document.getElementById(id);
        if (!el || !el.getClientRects().length) continue;
        const l = el.getBoundingClientRect().left;
        if (l < lineLeft) continue;
        edge = Math.min(edge, l - 10);
      }
      const right = Math.max(14, Math.round(window.innerWidth - edge));
      handqEl.style.right = right + 'px';
      // The header chip yields to the line (--hq-room) down to its logo and
      // mark; the count already shrinks to an unreadable sliver there. When
      // the line is wider than what is left of the row beside the logo and
      // mark, the count steps out and the line wraps to that width (hq-tight)
      // instead of covering the chip. People is still in More.
      handqEl.classList.remove('hq-tight');
      document.body.classList.remove('hq-tight');
      handqEl.style.maxWidth = '';
      const chipEl = document.querySelector('.topchip');
      if (chipEl && chipEl.getClientRects().length) {
        const cr = chipEl.getBoundingClientRect();
        const stEl = document.getElementById('status');
        // The logo, the mark, and the line's " · …" (it opens the status sheet).
        const fixedRight = stEl && stEl.getClientRects().length ? stEl.getBoundingClientRect().left + 40 + 12 : cr.right;
        const natural = handqEl.getBoundingClientRect().width;
        if (natural > Math.floor(window.innerWidth - right - cr.right - 10)) {
          const room = Math.floor(window.innerWidth - right - fixedRight - 10);
          if (natural > room) {
            handqEl.classList.add('hq-tight');
            document.body.classList.add('hq-tight');
            handqEl.style.maxWidth = Math.max(120, room) + 'px';
          }
        }
      }
      try { if (typeof fitStatusRest === 'function') fitStatusRest(); } catch (e) {}
      document.body.style.setProperty('--hq-room', Math.round(right + handqEl.getBoundingClientRect().width + 10) + 'px');
      try { placeFit(); } catch (e) {}
    }
    yield 1626;
    if (window.ResizeObserver) {
      // In the next frame, not in the callback: placeHandq resizes the header
      // line, which another observer watches; a resize in the same frame is
      // left undelivered and the page reports a ResizeObserver loop.
      let handqFrame = 0;
      const ro = new ResizeObserver(() => {
        if (!handqFrame) handqFrame = requestAnimationFrame(() => { handqFrame = 0; placeHandq(); });
      });
      ro.observe(handqEl);
      const fb = document.getElementById('fitbtn');
      if (fb) ro.observe(fb);
    }
    // The header's "✋ 1" stands for the line where the call covers it.
    const hdrHandEl = document.getElementById('hdrhand');
    let hdrHandSays = '';
    function paintHandBtn(q, tot) {
      hdrHandEl.classList.toggle('on', q.length > 0);
      if (!q.length) setHandqOpen(false);
      const says = q.length ? tot + '|' + q[0].n : '';
      if (says === hdrHandSays) return;
      hdrHandSays = says;
      hdrHandEl.innerHTML = q.length ? '✋ ' + tot + '<span class="hw">waiting</span>' : '';
      hdrHandEl.setAttribute('aria-label', q.length ? tot + ' waiting with a hand up: ' + q.slice(0, 8).map((e) => e.n).join(', ') : '');
    }
    function setHandqOpen(on) {
      handqEl.classList.toggle('open', !!on);
      hdrHandEl.setAttribute('aria-expanded', on ? 'true' : 'false');
    }
    hdrHandEl.addEventListener('click', () => setHandqOpen(!handqEl.classList.contains('open')));
    // A tap anywhere else puts the line away (names inside stay tappable).
    document.addEventListener('pointerdown', (e) => {
      if (!handqEl.classList.contains('open')) return;
      if (handqEl.contains(e.target) || hdrHandEl.contains(e.target)) return;
      setHandqOpen(false);
    }, true);
    // ADMIN rooms, signed-in admins only: tapping a queued name CALLS THEM UP —
    // the tap issues the same individually-signed mod-table 'app' grant that
    // gates apps and the Stage (§SIG; setMod refuses non-admins locally, and
    // every RECEIVER verifies the signature, so a forged tap changes nothing
    // anywhere). Open rooms: the queue stays informational — self step-up is
    // the only stage entry. One delegated listener; it survives repaints.
    handqEl.addEventListener('click', (e) => {
      const act = e.target.closest && e.target.closest('[data-bc-act]');
      if (act) {
        e.preventDefault();
        e.stopPropagation();
        __C.act.bcAct(act.dataset.pid, act.dataset.bcAct);
        return;
      }
      const el = e.target.closest('.hq');
      if (!el || !__C.model.door.hasAdminRoom() || !__C.model.door.amAdmin()) return;
      const id = el.dataset.id;
      if (!id || id === __C.model.me.myId()) return;
      __C.act.moderate(id, 'app', true);
    });
    const bcSeatsEl = document.getElementById('bc-seats');
    if (bcSeatsEl) bcSeatsEl.addEventListener('click', (e) => {
      const act = e.target.closest && e.target.closest('[data-bc-act]');
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      __C.act.bcAct(act.dataset.pid, act.dataset.bcAct);
    });
    yield 1643;
    // The flip button, once the plane says the camera flip applies (model.media.devices().flip: it stays once shown).
    function showFlipButton() {
      const d = __C.model.media.devices();
      if (!d || !d.flip) return;
      document.body.classList.add('has-flip');
      const b = document.getElementById('flipcam');
      if (b) b.style.display = '';
    }
    yield 1647;
    // If the tab was backgrounded long enough for the OS to kill the camera,
    // grab it again and swap the fresh tracks into every live link.
    function showCamBack(on) {
      if (!__C.model.me.meTile() || !__C.model.me.meTile().tile) return;
      __C.model.me.meTile().tile.classList.toggle('camback', !!on);
      let el = __C.model.me.meTile().tile.querySelector('.cambackmark');
      if (on && !el) {
        el = document.createElement('div');
        el.className = 'cambackmark';
        __C.model.me.meTile().tile.appendChild(el);
      }
      if (!el) return;
      const word = on === 'fail'
        ? __G.pure.uiText('camFail', 'Camera didn’t come back. Tap Camera.')
        : __G.pure.uiText('camBack', 'Camera stopped — bringing it back');
      if (el.textContent !== word) el.textContent = word;
    }
    yield 1692;

    // Join (or create) the room. The room id lives in the URL from the very
    // first moment — a reload, a bookmark, or a share all land in the SAME
    // room, and the room outlives everyone in it.
    // ---- R5 / E5§2: pick ONE of two+ meetings under this URL ----------------
    const forkModal = document.getElementById('fork-modal');
    const forkChoices = document.getElementById('fork-choices');
    function showForkPick(opts) {
      if (!forkModal || !forkChoices || !opts || !opts.length) return;
      forkChoices.innerHTML = '';
      opts.forEach((o, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = 'text-align:left;padding:.7rem .85rem;border-radius:.6rem;border:1px solid var(--border,#2a2a3f);background:var(--surface,#1c1c2b);color:var(--text,#e0e0f0);cursor:pointer';
        // Prefer Stage faces; fall back to Stadium (then raw faces).
        let tier = o.tier || 'roster';
        let faces = o.faces || [];
        if ((!faces.length || tier === 'roster') && o.stage && o.stage.length) { faces = o.stage; tier = 'stage'; }
        if ((!faces.length || tier === 'roster') && o.stadium && o.stadium.length) { faces = o.stadium; tier = 'stadium'; }
        const tierLbl = tier === 'stage' ? 'Stage' : tier === 'stadium' ? 'Stadium' : 'Door';
        const faceStr = faces.slice(0, 6).map((f) => String(f).slice(0, 10)).join(', ') || '(no faces yet)';
        btn.innerHTML = '<b>Meeting ' + String.fromCharCode(65 + i) + '</b>'
          + ' <span style="opacity:.65;font-size:.82rem">· ' + tierLbl + ' · ~' + (o.n || faces.length || '?') + ' people</span>'
          + '<small style="display:block;margin-top:.25rem;opacity:.7;font-family:ui-monospace,monospace;font-size:.75rem">' + faceStr + '</small>';
        btn.onclick = () => {
          forkModal.style.display = 'none';
          // Prefer option id (same-gkey clusters); fall back to gkey.
          const key = o.id || o.gkey;
          __C.act.chooseFork(key);
          __C.act.sayState('joining');
        };
        forkChoices.appendChild(btn);
      });
      forkModal.style.display = 'flex';
      __C.act.say(__G.pure.uiText('stThisLinkReachesMoreThan', 'This link reaches more than one room — pick one.'));
    }
    yield 1696;

    // ---- the password-reveal EYE (every password field wears one) ------------
    // Typing a password you cannot see is how typos mint wrong rooms. Tap to
    // show, tap to hide; a revealed field re-hides when its modal reopens
    // (pwEyeHide). The focusin delegate catches dynamically built fields
    // (the Invite modal's mint) with no per-site wiring.
    const PWEYE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/><line class="slash" x1="3" y1="3" x2="21" y2="21" style="display:none"/></svg>';
    function pwEye(inp) {
      if (!inp || inp.__pwEye || inp.type !== 'password') return;
      inp.__pwEye = true;
      const wrap = document.createElement('span');
      wrap.style.cssText = 'position:relative;display:block;flex:1 1 auto';
      wrap.style.marginBottom = getComputedStyle(inp).marginBottom;
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      inp.style.marginBottom = '0';
      inp.style.paddingRight = '2rem';
      inp.style.width = '100%';
      inp.style.boxSizing = 'border-box';
      const b = document.createElement('button');
      b.type = 'button';
      if (inp.id) b.id = 'pweye-' + inp.id;
      b.title = __G.pure.uiText('pwShow', 'Show password'); b.setAttribute('aria-label', b.title);
      b.style.cssText = 'position:absolute;right:0;top:0;width:48px;height:48px;min-width:48px;min-height:48px;background:none;border:none;padding:0;margin:0;color:#3a3a3f;cursor:pointer;line-height:0;display:inline-flex;align-items:center;justify-content:center';
      inp.style.minHeight = '48px';
      inp.style.paddingRight = '52px';
      b.innerHTML = PWEYE_SVG;
      b.onclick = () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        b.querySelector('.slash').style.display = show ? '' : 'none';
        b.title = show ? __G.pure.uiText('pwHide', 'Hide password') : __G.pure.uiText('pwShow', 'Show password');
        b.setAttribute('aria-label', b.title);
      };
      wrap.appendChild(b);
    }
    function pwEyeHide(inp) { // re-hide on modal reopen: the field + its eye reset together
      if (!inp) return;
      inp.type = 'password';
      const b = inp.id && document.getElementById('pweye-' + inp.id);
      if (b) { b.querySelector('.slash').style.display = 'none'; b.title = __G.pure.uiText('pwShow', 'Show password'); b.setAttribute('aria-label', b.title); }
    }
    for (const i of document.querySelectorAll('input[type=password]')) pwEye(i);
    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t && t.type === 'password' && !t.__pwEye) { pwEye(t); t.focus(); } // re-focus: the wrap reparents (and so blurs) the field
    });

    // ---- room password UI: one modal, two moods -------------------------------
    const pwModal = document.getElementById('pw-modal');
    function hideJoinPwModal() { if (pwModal.dataset.mode === 'join') pwModal.style.display = 'none'; }
    yield 1708;
    function showPwModal(locked, why) {
      const service = __C.model.room.BROADCAST();
      document.getElementById('pw-title').textContent = service ? __G.pure.uiText('pwTitle', 'Room password') : (locked ? __G.pure.uiText('pwTitleLocked', 'This room is locked') : __G.pure.uiText('pwTitle', 'Room password'));
      document.getElementById('pw-hint').textContent = service
        ? (locked
          ? 'Enter the room password to see the stage clearly.'
          : 'Optional. People can still watch, and the stage stays blurred until it is set.')
        : why === 'banned' ? __G.pure.uiText('pwHintBanned', 'They are out, and this is the room\'s new password. Everyone still here already has it. Anyone joining later needs it, so copy it and send it to them yourself. To let a banned person back in, tell them this password.')
        : (locked
          ? (why === 'changed'
            ? __G.pure.uiText('pwHintChanged', 'The host changed the room password. Enter the new password to rejoin the meeting.')
            : __G.pure.uiText('pwHintLocked', 'Enter the room password to join the meeting.'))
          : !!__C.model.me.av()
            ? __G.pure.uiText('pwHintAdmin', 'Only the host can set or change it. When it is set or changed, everyone else here must enter it to rejoin. Leave empty to remove the lock.')
            : __G.pure.uiText('pwHint', 'Anyone in the meeting can set or change it. It reaches everyone here instantly, and new joiners must enter it. Leave empty to remove the lock.'));
      document.getElementById('pw-cur-row').style.display = locked ? 'none' : 'flex';
      document.getElementById('pw-cur').value = __C.act.roomPwReveal();   // shown to its holder, never kept here
      pwEyeHide(document.getElementById('pw-cur')); // every open starts hidden — the eye reveals on demand
      pwEyeHide(document.getElementById('pw-new'));
      if (why === 'banned') { const cur = document.getElementById('pw-cur'), eye = document.getElementById('pweye-pw-cur'); if (eye) eye.click(); else cur.type = 'text'; }   // the admin needs to read it: nobody told them yet
      const inp = document.getElementById('pw-new');
      inp.value = ''; inp.placeholder = locked ? __G.pure.uiText('pwWord', 'Password') : __G.pure.uiText('pwNew', 'New password');
      document.getElementById('pw-save').textContent = locked ? __G.pure.uiText('join', 'Join') : __G.pure.uiText('pwSave', 'Save');
      const cancel = document.getElementById('pw-cancel');
      cancel.style.display = '';
      cancel.textContent = locked ? __G.pure.uiText('pwLeave', 'Leave') : __G.pure.uiText('pwClose', 'Close');
      pwModal.dataset.mode = locked ? 'join' : 'manage';
      paintPwWait(false);   // the core paints the prompt's wait line again once the prompt is up (askPw)
      if (!locked) __C.act.surface({ pwAsking: false });   // the room password's own dialog over the door's prompt: the prompt is down
      pwModal.style.display = 'flex';
      if (locked && __C.act.lobbyPwJoin()) { pwModal.style.display = 'none'; return; }   // the lobby's password answers the door once (the core knocks with it)
      if (why === 'banned') { const cur = document.getElementById('pw-cur'); cur.focus(); cur.select(); } else inp.focus();
    }
    // The line under the door's prompt while the room can still hand the password over (the core's pwGrantWaitPaint).
    // Made on first use, under the prompt's hint (the meeting page stays a thin host).
    function paintPwWait(on) {
      let el = document.getElementById('pw-wait');
      if (!el && !on) return;
      if (!el) { el = document.createElement('p'); el.id = 'pw-wait'; el.className = 'pg-step'; el.setAttribute('role', 'status'); el.hidden = true; document.getElementById('pw-hint').after(el); }
      const t = on && pwModal.dataset.mode === 'join' ? __G.pure.uiText('pwWaitGrant', 'Waiting to receive the new password from people in the meeting\u2026') : '';
      if (el.textContent !== t) el.textContent = t;
      el.hidden = !t;
    }
    // The room handed the password over while the prompt is up: it goes in as if typed, and Join is pressed (the same path).
    function pwPromptFill(pw) {
      if (pwModal.dataset.mode !== 'join' || pwModal.style.display === 'none') { __C.act.joinWithPw(pw); return true; }
      document.getElementById('pw-new').value = pw;
      document.getElementById('pw-save').click();
      return true;
    }
    document.getElementById('waitbtn').onclick = () => {
      if (!__C.model.door.hasAdminRoom()) return;
      if (!__C.model.door.amAdmin()) { __C.act.say(__G.pure.uiText('stOnlyAnAdminCanTurn', 'Only a host can turn the waiting room on.')); return; }
      __C.model.door.meetWait().hold(!__C.model.door.holdDoor());
    };
    document.getElementById('waitdoor-leave').onclick = () => { location.href = __C.model.consts.MEET_PATH(); };
    // The room password's own buttons and keys (one statement, so the view part's step numbers stay as they are).
    {
      document.getElementById('pwbtn').onclick = () => showPwModal(false);
      document.getElementById('pw-cancel').onclick = () => {
        if (pwModal.dataset.mode === 'join') { location.href = __C.model.consts.MEET_PATH(); return; }
        pwModal.style.display = 'none';
      };
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || pwModal.style.display === 'none') return;
        if (pwModal.dataset.mode === 'join') { location.href = __C.model.consts.MEET_PATH(); return; }
        pwModal.style.display = 'none';
      });
    }
    yield 1716;
    document.getElementById('pw-save').onclick = () => {
      const v = document.getElementById('pw-new').value.trim();
      if (pwModal.dataset.mode === 'join') {
        if (!v) return;
        pwModal.style.display = 'none';
        __C.act.joinWithPw(v);   // the core knocks again with it (embed.html's card calls the same)
      } else {
        // The password is the one in the box at the tap. The core holds a re-key until this page is seated (pwRekeyWait),
        // then sets THAT password: never what the box holds by then (it is cleared, or the door's prompt took it over).
        const setRoom = (v) => {
          // Clearing the password opens the room — warn that it also deletes any
          // shared files, then purge them for everyone.
          // The core's pwSetRoom holds the host-only rule; this return only keeps the file purge below it from running.
          if (__C.model.door.hasAdminRoom() && !__C.model.door.amAdmin()) {
            __C.act.say(__C.model.consts.PW_ADMIN_ONLY()); // the same sentence the door's refusal shows — one message for one rule
            pwModal.style.display = 'none';
            return;
          }
          // Clearing the password opens the room. The purge stays BELOW the
          // admin refusal: a guest's rejected setpw used to tombstone every pin
          // for the room and then learn the relay would not take the order.
          if (!v && __C.model.door.hasRoomPw() && __C.model.room.files().size > 0) {
            const n = __C.model.room.files().size;
            if (!confirm('Clearing the password opens this room to anyone — and DELETES the ' + n + ' file' + (n > 1 ? 's' : '') + ' shared here, for everyone. Continue?')) return;
            __C.act.pwSetRoom(v).then((set) => { if (set) __C.act.purgeFiles(true); });   // the files go when the password has gone
          } else __C.act.pwSetRoom(v);
          pwModal.style.display = 'none';
        };
        if (__C.act.pwRekeyWait(() => setRoom(v))) { pwModal.style.display = 'none'; return; }
        setRoom(v);
      }
    };
    document.getElementById('pw-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('pw-save').click(); });

    // ---- admin UI --------------------------------------------------------------
    const admModal = document.getElementById('adm-modal'),
    hpwShown = { end: null },   // the new password's dialog, while it is up for a room that moved: what closes it
    // THE OFFER, once per old room: a card in the host's own meeting, beside everything else (nothing waits for it).
    paintHostPwOffer = () => {
      // My new password is on screen and another host's room, made a moment before mine, is the one that stands: this one hosts nothing people will be in.
      if (hpwShown.end && __C.model.door.hostPwNextBy()) { hpwShown.end(); showAdmModal(); }
      const ask = __C.model.door.hostPwState() === 'ask'; let card = document.getElementById('hpw-offer');
      document.body.classList.toggle('hpw-ask', ask);
      if (!ask) { if (card) card.remove(); return; }
      if (card) return;
      const t = (k, en) => __G.pure.uiText(k, en), el = (tag, id, text) => { const e = document.createElement(tag); if (id) e.id = id; if (text) e.textContent = text; return e; };
      card = el('div', 'hpw-offer'); card.setAttribute('role', 'status'); card.setAttribute('aria-labelledby', 'hpw-offer-h');
      const row = el('div'); row.className = 'hpw-offer-row';
      const go = el('button', 'hpw-offer-go', t('hpwOfferGo', 'Make a new host password')), no = el('button', 'hpw-offer-no', t('hpwOfferNo', 'Not now'));
      go.type = no.type = 'button';
      go.onclick = () => renewHostPw(go);
      no.onclick = () => { __C.act.hostPwLater(); paintHostPwOffer(); };
      row.append(go, no);
      card.append(el('h3', 'hpw-offer-h', t('hpwOfferH', 'A stronger host password')), el('p', '', t('hpwOfferBody', 'This room may have an older host password. Anyone with the link could work an older one out and take over as host. A new password gives the room a new link; this meeting goes on as it is.')), row);
      document.body.appendChild(card);
    },
    renewHostPw = async (btn) => {
      btn.disabled = true; btn.textContent = __G.pure.uiText('creating', 'Creating…');
      let r = null; try { r = await __C.act.renewHostPassword(); } catch (e) { r = null; }
      paintHostPwOffer();
      if (!r && __C.model.door.hostPwState() === 'moved') { showAdmModal(); return; }   // made in another tab: the Host popup has the new link
      if (!r) { btn.disabled = false; btn.textContent = __G.pure.uiText('hpwOfferGo', 'Make a new host password'); __C.act.say(__G.pure.uiText('hpwRenewFail', 'Could not make a new host password. Nothing changed.')); return; }
      await showHostPwOnce(r.pass, r);
    };
    function showAdmModal() {
      const setup = document.getElementById('adm-setup'), panel = document.getElementById('adm-panel');
      const btn = document.getElementById('adm-enable');
      document.getElementById('adm-pass').value = '';
      // The Admin button only appears INSIDE an admin room now (a room minting
      // moved to Invite), so there are just two moods: sign in, or manage.
      if (__C.model.door.amAdmin()) {
        setup.style.display = 'none'; panel.style.display = '';
        paintChatOptions();
        paintHostPw();
        document.getElementById('adm-hint').textContent = __G.pure.uiText('admHintOn', 'You are a host of this room. Hosts can lock the room with a room password (the key to clear video), mute or blur someone for everyone, and ban people. Anyone who knows the host password can open Host and use it too.');
      } else {
        setup.style.display = ''; panel.style.display = 'none';
        btn.textContent = __G.pure.uiText('admEnable', 'Use host password');
        document.getElementById('adm-hint').textContent = __G.pure.uiText('admHintOff', 'This room has a host. If you know the host password, enter it here to get the host controls. This device keeps only the host key made from it, never the password.');
      }
      admModal.style.display = 'flex';
    }
    document.getElementById('admbtn').onclick = showAdmModal;
    // The host password is never stored anywhere, not even on this device, and
    // nobody can recover it. The host KEY made from it is
    // what makes a device host, and My identity carries that key to the
    // person's other devices. So the Host popup only says so, in plain words,
    // to a private meeting's host. The password itself is shown once, at the
    // moment a hosted room is made (showHostPwOnce), and then it is gone.
    function paintHostPw() {
      // A public open-floor meeting has no host password, even for whoever took charge of it.
      const sec = document.getElementById('adm-hpw');
      sec.hidden = !(__C.model.door.amAdmin() && __C.model.me.av());
      // A room that may have an old, weak host password: the way to a new one stays here after the offer was answered.
      const st = __C.model.door.hostPwState(), old = document.getElementById('hpw-old'); if (old) old.remove();
      const note = document.getElementById('adm-hpw-note'); if (note) note.style.display = st ? 'none' : 'block';   // "make a new room" is what the button below does
      if (!st) return;
      const t = (k, en) => __G.pure.uiText(k, en);
      const box = document.createElement('div'); box.id = 'hpw-old';
      const p = document.createElement('p'), b = document.createElement('button'); b.type = 'button';
      if (st === 'moved') {
        const by = __C.model.door.hostPwNextBy();   // another host made it
        p.textContent = by ? t('hpwMovedBy', '{name} made a new host password for this room, and it has a new link. This is the old room. To be a host in the new one, ask {name} for the new password.').split('{name}').join(by) + ' ' : t('hpwMoved', 'This room has a new host password and a new link. This is the old room: tell people here to use the new link.') + ' ';
        const a = document.createElement('input'); a.readOnly = true; a.value = __C.model.door.hostPwNextLink(); a.setAttribute('aria-label', t('hpwNewLink', 'New link')); a.id = 'hpw-old-link';
        b.id = 'hpw-old-open'; b.textContent = t('hpwOpenNew', 'Open the new room'); b.onclick = () => __C.act.hostPwOpenNext();
        box.append(p, a, b);
      } else {
        p.textContent = t('hpwOfferBody', 'This room may have an older host password. Anyone with the link could work an older one out and take over as host. A new password gives the room a new link; this meeting goes on as it is.');
        b.id = 'hpw-old-new'; b.textContent = t('hpwOfferGo', 'Make a new host password'); b.onclick = () => { admModal.style.display = 'none'; renewHostPw(b); };
        box.append(p, b);
      }
      sec.appendChild(box);
    }
    // Shown once: the password just typed (or made) for a new hosted room, with
    // Copy, until the person says they saved it. Nothing else closes it
    // (Escape and a tap outside find no close button), and closing takes the
    // password off the page. Resolves when they acknowledge.
    // Built on first use (the meeting page stays a thin host). Its only button
    // besides Copy is "I saved it": no -close/-cancel id, so the page-wide
    // Escape and outside-tap handler (modalDismissBtn) cannot close it.
    function buildHostPwOnce() {
      const t = (k, en) => __G.pure.uiText(k, en);
      const el = (tag, attrs, text) => { const e = document.createElement(tag); for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
      const box = el('div', { class: 'name-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hpw-once-h', id: 'hpw-once', style: 'display:none' });
      const inner = el('div', { class: 'name-box', style: 'max-width:420px;text-align:left' });
      inner.appendChild(el('h3', { id: 'hpw-once-h' }, t('hpwOnceH', 'Save your host password')));
      inner.appendChild(el('p', { id: 'hpw-once-save', style: 'font-weight:600' }, t('hpwOnceSave', "Save it now: it's never stored, not even on this device, and nobody can recover it.")));
      const row = el('div', { style: 'display:flex;gap:.5rem;align-items:center;margin:.45rem 0' });
      row.appendChild(el('input', { id: 'hpw-once-val', type: 'text', readonly: '', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('admHpwH', 'Host password'), style: 'flex:1;min-width:0;font-family:monospace' }));
      row.appendChild(el('button', { type: 'button', id: 'hpw-once-copy' }, t('admHpwCopy', 'Copy')));
      inner.appendChild(row);
      // A room that got a new password (renewHostPw): its new link, and what happens to the old one.
      const mv = el('div', { id: 'hpw-once-move', hidden: '' });
      const lrow = el('div', { style: 'display:flex;gap:.5rem;align-items:center;margin:.45rem 0' });
      lrow.appendChild(el('input', { id: 'hpw-once-link', type: 'text', readonly: '', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('hpwNewLink', 'New link'), style: 'flex:1;min-width:0' }));
      lrow.appendChild(el('button', { type: 'button', id: 'hpw-once-linkcopy' }, t('admHpwCopy', 'Copy')));
      mv.appendChild(el('p', { style: 'font-weight:600;margin-bottom:0' }, t('hpwNewLinkH', 'The room\'s new link')));
      mv.appendChild(lrow);
      mv.appendChild(el('p', {}, t('hpwOldLink', 'Replace the old link everywhere you shared it. It cannot be made safe, and it does not lead to the new room: people who use it wait in the old one. Your saved links on this device are already changed, and the room password, if there is one, stays the same.')));
      mv.appendChild(el('p', { id: 'hpw-once-cards', hidden: '' }));
      inner.appendChild(mv);
      inner.appendChild(el('p', { id: 'hpw-once-why' }, t('hpwOnceWhy', "You don't need it to be host: this device holds the room's host key, and copying My identity makes your other devices host too. Give the password only to someone you want as a co-host.")));
      const foot = el('div', { style: 'display:flex;justify-content:center;gap:.5rem;flex-wrap:wrap' });
      foot.appendChild(el('button', { type: 'button', id: 'hpw-once-open', hidden: '' }, t('hpwOpenNew', 'Open the new room')));
      foot.appendChild(el('button', { type: 'button', id: 'hpw-once-ok' }, t('hpwOnceOk', 'I saved it')));
      inner.appendChild(foot);
      box.appendChild(inner);
      document.body.appendChild(box);
    }
    // moved: { link, cards } when the password is a new one for a room that had another.
    function showHostPwOnce(pw, moved) {
      if (!document.getElementById('hpw-once')) buildHostPwOnce();
      const box = document.getElementById('hpw-once');
      const val = document.getElementById('hpw-once-val');
      const copy = document.getElementById('hpw-once-copy');
      const ok = document.getElementById('hpw-once-ok');
      if (!box || !val || !ok || !pw) return Promise.resolve();
      val.value = pw;
      const copies = (copy, val) => {
        if (!copy) return;
        copy.textContent = __G.pure.uiText('admHpwCopy', 'Copy');
        copy.onclick = () => {
          const done = () => { copy.textContent = __G.pure.uiText('admHpwCopied', 'Copied'); };
          const fallback = () => { try { val.select(); if (document.execCommand('copy')) done(); } catch (e) {} };
          try { navigator.clipboard.writeText(val.value).then(done, fallback); } catch (e) { fallback(); }
        };
      };
      copies(copy, val);
      const link = document.getElementById('hpw-once-link'), cards = document.getElementById('hpw-once-cards'), open = document.getElementById('hpw-once-open');
      const mv = document.getElementById('hpw-once-move'); if (mv) mv.hidden = !moved;
      open.hidden = !moved;
      link.value = moved ? moved.link : '';
      cards.hidden = !(moved && moved.cards);
      cards.textContent = cards.hidden ? '' : __G.pure.uiText('hpwOldCards', 'Cards and invites you gave for this personal room open the old one. Give those people new ones from Rooms.');
      copies(document.getElementById('hpw-once-linkcopy'), link);
      box.style.display = 'flex';
      try { val.focus(); val.select(); } catch (e) {}
      return new Promise((resolve) => {
        const end = () => {
          ok.onclick = open.onclick = null; hpwShown.end = null;
          val.value = '';
          box.style.display = 'none';
          resolve();
        };
        ok.onclick = end;
        hpwShown.end = moved ? end : null;
        open.onclick = () => { end(); __C.act.hostPwOpenNext(); };
      });
    }
    document.getElementById('adm-close').onclick = () => { admModal.style.display = 'none'; };
    document.getElementById('adm-enable').onclick = async () => {
      // Sign in only: prove knowledge of THIS room's password (salt = this room).
      // Minting a room lives in Invite now, so this button is never a creator.
      const v = document.getElementById('adm-pass').value.trim();
      if (!v) return;
      const btn = document.getElementById('adm-enable');
      const hint = document.getElementById('adm-hint');
      btn.disabled = true;
      btn.textContent = __G.pure.uiText('admChecking', 'Checking…');
      __C.act.sayState('adminChecking');
      // The core derives the host key from it, checks it against this room's verifier and keeps it (act.hostSignIn).
      const r = await __C.act.hostSignIn(v);
      if (r && r.err) {
        btn.disabled = false;
        btn.textContent = __G.pure.uiText('admEnable', 'Use host password');
        hint.textContent = __G.pure.uiText('admCheckFail', 'Could not check the password ({err}).').split('{err}').join(r.err);
        return;
      }
      if (!(r && r.ok)) {
        btn.disabled = false;
        btn.textContent = __G.pure.uiText('admEnable', 'Use host password');
        hint.textContent = __G.pure.uiText('admWrong', 'Wrong host password.');
        __C.act.sayState('adminWrong');
        return;
      }
      btn.disabled = false;
      document.getElementById('adm-pass').value = '';
      admModal.style.display = 'none';
      __C.act.sayState('adminSignedIn');
      applyAdminUi();
      __C.act.sendStatus(); // the next signed heartbeat announces my adminship to every peer
    };

    // ---- who is on this meeting (names + addresses) -------------------------------
    // P2P meetings are direct connections: everyone can already learn everyone's
    // network address, so GifOS makes it VISIBLE — nobody here is anonymous,
    // and a downloadable record deters the worst behavior.
    const whoModal = document.getElementById('who-modal');
    yield 1737;
    function showWhoModal() {
      const opening = whoModal.style.display !== 'flex';
      const list = document.getElementById('who-list');
      list.innerHTML = '';
      const rows = __C.model.roster.whoRows();
      if (phoneLayout() && !__C.model.room.BROADCAST()) {
        // A phone opens People as a list of names and what each one is doing
        // (qa-meet-mobile). The address list stays on a wide screen, where the
        // download for the police lives too.
        const h3 = whoModal.querySelector('h3'); if (h3) h3.textContent = 'People';
        const lead = whoModal.querySelector('.who-lead'); if (lead) lead.textContent = 'Everyone on this call.';
        for (const r of rows.filter((x) => x.here && !x.ejected)) {
          const row = document.createElement('div'); row.className = 'brow';
          const nm = document.createElement('span'); nm.className = 'who-name'; nm.textContent = r.name; // whoRows already marks the own row "(you)"
          const state = document.createElement('span'); state.className = 'who-state';
          try { state.textContent = __C.model.roster.whoFaceState(r); } catch (e) { state.textContent = ''; }
          row.appendChild(nm); row.appendChild(state); list.appendChild(row);
        }
        if (rows.more > 0) {   // the people counted without a name here: the list adds up to the header
          const row = document.createElement('div'); row.className = 'brow';
          const nm = document.createElement('span'); nm.className = 'who-name'; nm.textContent = __G.pure.uiText('rosterAndMore', 'and {n} more').replace('{n}', String(rows.more));
          row.appendChild(nm); list.appendChild(row);
        }
        whoModal.style.display = 'flex';
        if (opening) __C.act.whoObserve().then(() => whoRepaint());
        return;
      }
      const bcHere = (r) => !r.me && r.here && !r.ejected;
      const groups = __C.model.room.BROADCAST() ? [
        { k: 'me', test: (r) => r.me },
        { k: 'stage', title: 'On stage', note: 'On the stage the room is watching.', test: (r) => bcHere(r) && __C.model.stage.ids().indexOf(r.pid) >= 0 },
        { k: 'hands', title: 'Raised hands', note: 'Asked to come on stage.', test: (r) => bcHere(r) && __C.model.stage.ids().indexOf(r.pid) < 0 && !!((__C.model.roster.statusOf().get(r.pid) || {}).hand) },
        { k: 'watching', title: 'Watching', note: 'In the audience. A name and picture show up here only after a hand and a promotion.', test: (r) => bcHere(r) && __C.model.stage.ids().indexOf(r.pid) < 0 && !((__C.model.roster.statusOf().get(r.pid) || {}).hand) },
        __C.model.consts.WHO_GROUPS()[3],
        __C.model.consts.WHO_GROUPS()[4],
      ] : __C.model.consts.WHO_GROUPS();
      const groupOf = (r) => groups.find((g) => g.test(r)).k;
      for (const g of groups) {
        const inG = rows.filter((r) => groupOf(r) === g.k);
        if (!inG.length) continue;
        if (g.title) {
          const h = document.createElement('div'); h.className = 'who-h'; h.dataset.group = g.k;
          h.style.cssText = 'margin-top:.7rem;font-weight:700;font-size:16px;line-height:1.3';
          h.textContent = __G.pure.uiText(g.titleKey, g.title) + ' (' + inG.length + ')';
          if (g.note) { const n = document.createElement('div'); n.style.cssText = 'font-weight:500;font-size:15px;line-height:1.35;color:#3a3a3f'; n.textContent = __G.pure.uiText(g.noteKey, g.note); h.appendChild(n); }
          list.appendChild(h);
        }
        for (const r of inG) {
          const row = document.createElement('div'); row.className = 'brow'; row.dataset.group = g.k;
          if (!r.here) row.style.opacity = '.65';
          const nm = document.createElement('span'); nm.className = 'who-name'; nm.textContent = r.name;
          const whoAv = r.me ? (GifOS.store.identity().avatar) : ((__C.model.roster.peers().get(r.pid) && __C.model.roster.peers().get(r.pid).avatarUrl) ? { url: __C.model.roster.peers().get(r.pid).avatarUrl, hash: __C.model.roster.peers().get(r.pid).avatarHash } : null);
          if (whoAv && whoAv.url) {
            const img = document.createElement('img');
            img.className = 'avchip'; img.alt = ''; img.src = whoAv.url;
            if (whoAv.hash) img.setAttribute('data-hash', whoAv.hash);
            nm.appendChild(img);
          }
          const ip = document.createElement('span'); ip.style.color = '#889'; ip.style.textAlign = 'right';
          __C.model.roster.whoAddrLines(r).forEach((t, i) => {
            if (i) ip.appendChild(document.createElement('br'));
            if (r.forged && !i) { const w = document.createElement('b'); w.className = 'who-forged'; w.style.color = '#e5484d'; w.textContent = t; ip.appendChild(w); }
            else ip.appendChild(document.createTextNode(t));
          });
          row.appendChild(nm); row.appendChild(ip);
          if (__C.model.room.BROADCAST() && __C.model.door.amAdmin() && r.here && !r.me) {
            row.style.flexWrap = 'wrap';
            const mods = document.createElement('div');
            mods.className = 'bc-mods';
            const onStage = !!(__C.model.door.modOf(r.pid).app && __C.model.door.modOf(r.pid).app.on);
            const muted = !!(__C.model.door.modOf(r.pid).mute && __C.model.door.modOf(r.pid).mute.on);
            const blurred = !!(__C.model.door.modOf(r.pid).blur && __C.model.door.modOf(r.pid).blur.on);
            const add = (act, label) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.dataset.bcMod = act;
              b.dataset.pid = r.pid;
              b.textContent = label;
              mods.appendChild(b);
            };
            add('stage', onStage ? 'Demote' : 'Promote');
            add('mute', muted ? 'Unmute' : 'Mute');
            add('blur', blurred ? 'Unblur' : 'Blur');
            add('ban', 'Ban');
            row.appendChild(mods);
          } else if (!__C.model.room.BROADCAST() && __C.model.door.hasAdminRoom() && __C.model.door.amAdmin() && r.here && !r.me) {
            // Most of a big room has no tile on the admin's screen: this list is where she can reach them.
            row.style.flexWrap = 'wrap';
            const mods = document.createElement('div');
            mods.className = 'bc-mods';
            const b = document.createElement('button');
            b.type = 'button'; b.dataset.bcMod = 'ban'; b.dataset.pid = r.pid; b.textContent = __G.pure.uiText('admBan', 'Ban');
            mods.appendChild(b); row.appendChild(mods);
          }
          list.appendChild(row);
        }
      };
      whoModal.style.display = 'flex';
      if (opening) __C.act.whoObserve().then(() => whoRepaint()); // what my links see right now, not 15 s ago
    }
    function whoRepaint() { if (whoModal.style.display === 'flex') showWhoModal(); }   // the core asks after a change
    document.getElementById('who-list').addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-bc-mod]');
      if (!b || !__C.model.door.amAdmin()) return;
      e.stopPropagation();
      const id = b.dataset.pid;
      const act = b.dataset.bcMod;
      if (!id) return;
      if (act === 'ban') {
        __C.act.pwBan(id);
        return;
      }
      if (act === 'stage') __C.act.moderate(id, 'app', !(__C.model.door.modOf(id).app && __C.model.door.modOf(id).app.on));
      else if (act === 'mute') __C.act.moderate(id, 'mute', !(__C.model.door.modOf(id).mute && __C.model.door.modOf(id).mute.on));
      else if (act === 'blur') __C.act.moderate(id, 'blur', !(__C.model.door.modOf(id).blur && __C.model.door.modOf(id).blur.on));
      else return;
      showWhoModal();
    });
    document.getElementById('who-close').onclick = () => { whoModal.style.display = 'none'; };
    whoModal.onclick = (e) => { if (e.target === whoModal) whoModal.style.display = 'none'; }; // tap the backdrop to dismiss

    // Help: the stadium vocabulary, the four-bus mix, the non-obvious buttons,
    // and the dream — a whole-Earth meeting. Static content; the OS header's
    // Help opens it while no app is running (openAppHelp).
    const helpModal = document.getElementById('help-modal');
    function openMeetHelp() { helpModal.style.display = 'flex'; helpModal.querySelector('.help-scroll').scrollTop = 0; }
    function paintHelpTip() {
      const el = document.getElementById('apphelp');
      if (!el) return;
      // An app room keeps its own Help line after the app is on screen.
      // has-app is also true there; it must not replace the room's story.
      // A solo app (no room yet) is just the app: it says "app" until Invite makes the room.
      const appRoom = (__C.model.apps.ROOM().kind === 'app' && !__C.model.apps.ROOM().solo) || document.body.classList.contains('app-room');
      el.title = appRoom ? (__G.pure.uiLang() === 'en' ? 'How this app room works' : __G.pure.uiText('appHelpTitle', 'How this app room works'))
        : document.body.classList.contains('has-app') ? __G.pure.uiText('appHelpTip', 'How this app works')
        : __C.model.room.BROADCAST() ? 'How this broadcast works' : 'How this meeting works';
    }
    document.getElementById('help-close').onclick = () => { helpModal.style.display = 'none'; };
    // The Help screen matches WHAT THIS PAGE IS: a meeting keeps the authored
    // stadium explainer in the markup; a BROADCAST and an APP ROOM each swap
    // in their own story (one page, three products — the traits decide).
    function applyRoomHelp() {
      const h3 = document.querySelector('#help-modal h3');
      const hs = document.querySelector('#help-modal .help-scroll');
      paintHelpTip();
      // Two columns fit the meeting list. A broadcast or app story is longer
      // and keeps the vertical scroller; columns there spill sideways.
      hs.classList.toggle('help-meet', !__C.model.room.BROADCAST() && __C.model.apps.ROOM().kind !== 'app');
      if (__C.model.room.BROADCAST()) {
        h3.textContent = 'How this broadcast works';
        hs.innerHTML =
          '<p class="help-lead">This is a <b>broadcast</b>: one host (and anyone they call up) on the <b>Stage</b>, and everyone else watching. Two people or a full room, it runs the same — every phone talks only to a handful of neighbors, and the broadcast reaches everyone.</p>'
          + '<h4>Watching</h4>'
          + '<ul class="help-list">'
          + '<li>The link is all you need. Your <b>camera and microphone are not used</b> — watching asks no permissions at all.</li>'
          + '<li>The video stays <b>blurred</b> until the host sets a <b>room password</b>. If you’re asked for one, the host shares it separately — it’s your ticket in, and it is never part of the link.</li>'
          + '<li><b>Chat</b> is live to everyone here, is not stored on any server, and is gone when the broadcast ends.</li>'
          + '<li><b>Sound on</b> on the room bar mutes the stage on this device. Everyone else still hears it.</li>'
          + '</ul>'
          + '<h4>Speaking up</h4>'
          + '<ul class="help-list">'
          + '<li>Tap <b>Raise hand</b> to ask for the Stage. The host can call you up — your own phone then asks for your camera and mic (your choice to grant), and you join the host on Stage for the whole room.</li>'
          + '<li><b>Step off</b> is yours to do at any time; the host can also take the Stage back.</li>'
          + '<li><b>Stepping away?</b> Tap <b>Float</b> before you pocket your phone or switch apps, so the broadcast keeps running in a small window and you keep your place on the Stage.</li>'
          + '</ul>'
          + '<h4>For the host</h4>'
          + '<ul class="help-list">'
          + '<li>Your <b>host password</b> is yours alone — it IS your control of this broadcast. Do not send it to viewers.</li>'
          + '<li>The <b>Password</b> button sets or changes the <b>room password</b>: without one the broadcast stays blurred; with one, whoever you give it to sees you clear.</li>'
          + '<li>The hand queue floats to the top — tap a name to call them up on Stage. You can send them back down at any time.</li>'
          + '<li>Chat has a <b>Turn chat off</b> switch (your messages still land) and per-message delete. Ban lives on each tile’s controls.</li>'
          + '<li>A broadcast lives while its host is present. <b>End</b> it, and everyone watching sees a five-minute countdown, then the room closes.</li>'
          + '</ul>'
          + '<h4>Explicit content is blocked</h4><p>GifOS pages check video on the device and blur sexually explicit pictures. Nothing is sent to GifOS or anyone else. There are two settings, both on: the host’s <b>Block explicit content</b> covers the video people here send, and your own <b>Block explicit content in video I receive</b> (Settings) covers what you see. Only someone with a paid plan can turn either off: a host only in a private meeting that has a room password and isn’t listed on GifOS.tv, and you only for your own view.</p>'
          + '<p>Underneath it is the same thing as a GifOS Meeting: everything goes straight between the people here, no accounts, no company keeping your video.</p>';
      } else if (__C.model.apps.ROOM().kind === 'app') {
        h3.textContent = 'How this app room works';
        hs.innerHTML =
          '<p class="help-lead">This room exists around a <b>shared app</b>: everyone here sees and uses the <b>same live app together</b> — moves, edits and state flow between every phone directly.</p>'
          + '<h4>The app is the show</h4>'
          + '<ul class="help-list">'
          + '<li>The app fills the screen. One person <b>hosts</b> it (their device runs its engine); everyone else interacts live.</li>'
          + '<li>If the host drops off, what happens is the room’s choice at creation: an <b>owned</b> app pauses until its owner returns; a <b>resilient</b> one lets a friend still here take over hosting.</li>'
          + '</ul>'
          + '<h4>No camera</h4>'
          + '<ul class="help-list">'
          + '<li>This room has <b>no camera and no video</b>. Nothing here is blurred, because there is no picture to blur.</li>'
          + '<li><b>Talk</b>, when the host turns it on, is voice only. You can use the app and chat without joining it.</li>'
          + '</ul>'
          + '<h4>Chat, files, invites</h4>'
          + '<ul class="help-list">'
          + '<li><b>Chat</b> stays between the people here — no server ever sees it; it’s gone when the room empties.</li>'
          + '<li><b>Files</b> can be pinned once the room has a password.</li>'
          + '<li><b>Invite</b> copies the one link that brings a friend straight in. The link is the whole key — share it deliberately.</li>'
          + '</ul>'
          + '<p>Underneath it is the same thing as a GifOS Meeting: everything goes straight between the people here, no accounts, no limit on how many.</p>';
      }
      if (__G.pure.uiLang() === 'en') return;
      if (__C.model.room.BROADCAST()) {
        h3.textContent = __G.pure.uiText('bcHelpTitle', 'How this broadcast works');
        hs.innerHTML = richHtml(__G.pure.uiText('helpBcBody', hs.innerHTML));
      } else if (__C.model.apps.ROOM().kind === 'app') {
        h3.textContent = __G.pure.uiText('appHelpTitle', 'How this app room works');
        hs.innerHTML = richHtml(__G.pure.uiText('helpAppBody', hs.innerHTML));
      }
    }
    yield 1753;
    helpModal.onclick = (e) => { if (e.target === helpModal) helpModal.style.display = 'none'; };
    document.getElementById('who-dl').onclick = async () => {
      const careNo = GifOS.care ? GifOS.care.allow('export', 'people') : null;   // CARE: only roles that save
      if (careNo) return __C.act.say(careNo);
      try { await __C.act.whoObserve(); } catch (e) {}
      const stamp = new Date().toISOString();
      let blob = new Blob([__C.model.roster.whoFileText()], { type: 'text/plain' });
      let name = 'gifos-meeting-' + __C.model.room.room() + '-' + stamp.replace(/[:.]/g, '-') + '.txt';
      // The list of who was here is saved encrypted too when encrypted saving is on (js/gifos-atrest.js).
      if (GifOS.atRest) {
        try { const f = await GifOS.atRest.forDownload(blob, name, 'attendance'); blob = f.blob; name = f.name; }
        catch (e) { __C.act.say(e && e.message ? e.message : 'The list was not saved.'); return; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    document.getElementById('whobtn').onclick = showWhoModal;
    const airWho = document.getElementById('airwho');
    if (airWho) airWho.onclick = showWhoModal;
    const airSound = document.getElementById('airsound');
    if (airSound) airSound.onclick = () => {
      if (!__C.model.room.BROADCAST()) return;
      __C.act.heard(!__C.model.media.heard());   // the button repaints as the core's subscriber (changed('heard'))
      try {
        __C.act.say(__C.model.media.heard()
          ? 'You can hear the stage.'
          : 'The stage is muted on this device. Everyone else still hears it.');
      } catch (e) {}
    };
    yield 1772;
    function agoLabel(ts) {
      const s = Math.max(1, Math.floor((Date.now() - (ts || 0)) / 1000));
      if (s < 60) return 'just now';
      const m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
      const h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
      const d = Math.floor(h / 24); if (d < 7) return d + 'd ago';
      const w = Math.floor(d / 7); if (w < 5) return w + 'w ago';
      return Math.floor(d / 30) + 'mo ago';
    }
    yield 1774;
    function lobBadge(e) {
      const k = __C.model.room.lobKind(e);
      if (k === 'open' && __C.model.consts.CAST_SURFACE()) return '';
      const word = k === 'host' ? __G.pure.uiText('lobBadgeHost', 'Private · Host') : k === 'private' ? __G.pure.uiText('lobBadgePrivate', 'Private') : __G.pure.uiText('lobBadgeOpen', 'Open');
      return '<span class="li-badge li-kind-' + k + '">' + __G.std.escapeHtml(word) + '</span>';
    }
    function lobRow(e, marked) {
      return '<div class="lob-item" data-url="' + __G.std.escapeHtml(e.url) + '">' +
        '<button type="button" class="lob-star" data-star="' + __G.std.escapeHtml(e.url) + '" aria-label="Save" title="' + (marked ? 'Saved' : 'Save') + '">' + (marked ? '★' : '☆') + '</button>' +
        '<div class="li-main"><span class="li-name">' + __G.std.escapeHtml(e.name || __C.model.consts.SURFACE_NAME()) +
          lobBadge(e) + '</span>' +
          '<span class="li-sub">' + agoLabel(e.ts) + '</span></div>' +
        '<button type="button" class="row-del" data-del="' + __G.std.escapeHtml(e.url) + '" title="Remove" aria-label="Remove">' + __C.model.consts.DEL_ICON() + '</button>' +
      '</div>';
    }
    yield 1779;
    function renderLobbyList() {
      // Filtered by surface as well as read from the surface's own key: the list
      // you are looking at can NEVER show the other one's links, whatever ends up
      // in storage.
      const mine = (e) => e && e.url && __G.link.isCast(e.url, __G.env.origin) === __C.model.consts.CAST_SURFACE();
      const marks = __C.model.room.loadList(__C.model.consts.MEET_MARKS()).filter(mine);
      const markSet = new Set(marks.map((m) => m.url));
      const recents = __C.model.room.loadList(__C.model.consts.MEET_HIST()).filter((e) => mine(e) && !markSet.has(e.url));
      const html = marks.map((m) => lobRow(m, true)).join('') + recents.map((e) => lobRow(e, false)).join('');
      document.getElementById('lob-list').innerHTML = html;
      document.getElementById('lob-empty').style.display = html ? 'none' : '';
    }
    let lobbyCamGen = 0;
    function stopLobbyPreview() {
      lobbyCamGen++;
      const vid = document.getElementById('lob-preview-vid');
      // The preview may show the background effect's composite: stop it and the camera under it.
      if (vid && vid.__bgfx) { try { vid.__bgfx.stop(); } catch (e) {} vid.__bgfx = null; }
      if (vid && vid.__raw) { try { vid.__raw.getTracks().forEach((t) => t.stop()); } catch (e) {} vid.__raw = null; }
      if (!vid || !vid.srcObject) return;
      try { vid.srcObject.getTracks().forEach((t) => t.stop()); } catch (e) {}
      vid.srcObject = null;
    }
    function paintLobbyAv() {
      const pv = document.getElementById('lob-preview');
      if (!pv) return;
      pv.dataset.cam = __C.model.me.joinAv().cam ? 'on' : 'off';
      pv.dataset.mic = __C.model.me.joinAv().mic ? 'on' : 'off';
      const word = (el, key, en) => { if (!el) return; el.setAttribute('data-t', key); el.textContent = __G.pure.uiText(key, en); };
      const btn = (id, on, onKey, onEn, offKey, offEn) => {
        const b = document.getElementById(id);
        if (!b) return;
        b.dataset.on = on ? '1' : '0';
        word(b.querySelector('.lob-avtxt'), on ? onKey : offKey, on ? onEn : offEn);
      };
      let lvl = 2;
      try { lvl = __G.pure.blurLevel(__C.model.me.myStatus().blur); } catch (e) {}
      if (__C.model.me.joinAv().cam) {
        const onSpec = lvl === 2 ? ['camMaxBlur', 'Max blur'] : lvl === 1 ? ['camMinBlur', 'Min blur'] : ['lobCamOn', 'Camera on'];
        btn('lob-cam', true, onSpec[0], onSpec[1], 'camOffChip', 'Camera off');
      } else btn('lob-cam', false, 'lobCamOn', 'Camera on', 'camOffChip', 'Camera off');
      btn('lob-mic', __C.model.me.joinAv().mic, 'lobMicOn', 'Mic on', 'lobMicOff', 'Mic off');
      const quiet = __C.model.me.joinAv().cam || __C.model.me.joinAv().mic;
      const clearPick = !!(__C.model.me.joinAv().cam && lvl === 0);
      const note = document.getElementById('lob-pv-note');
      word(note, !quiet ? 'youJoinMutedWith' : clearPick ? 'lobClearIf' : 'appearTitle',
        !quiet ? 'You join muted, with the camera off' : clearPick ? 'This is how you\'ll appear if the meeting you join allows clear video.' : 'This is how you\'ll appear');
      if (note) note.classList.toggle('lob-pv-clear', clearPick);
      const lobEl = document.getElementById('lobby');
      if (lobEl) lobEl.classList.toggle('lob-clear', clearPick);
      try { placeClearLine(); } catch (e) {}
      let joinKey = 'lobJoinOff', joinEn = "You'll join with your camera and microphone off.";
      if (__C.model.me.joinAv().cam && __C.model.me.joinAv().mic) { joinKey = 'lobJoinBoth'; joinEn = "You'll join with your camera and microphone on."; }
      else if (__C.model.me.joinAv().cam) { joinKey = 'lobJoinCam'; joinEn = "You'll join with your camera on and your microphone off."; }
      else if (__C.model.me.joinAv().mic) { joinKey = 'lobJoinMic'; joinEn = "You'll join with your camera off and your microphone on."; }
      if (!__C.model.consts.BC_INTENT()) word(document.getElementById('lob-quiet'), joinKey, joinEn);
      const face = document.getElementById('lob-pv-face');
      if (face) { const me = GifOS.store.identity(); paintAppearFace(face, me.name, me.avatar); }
      const vid = document.getElementById('lob-preview-vid');
      if (vid) {
        vid.dataset.blur = String(__C.act.sink(vid, { role: 'lobby', id: 'me', face: { id: 'me', where: 'lobby', pic: 'cam' }, kind: 'box' }));
      }
    }
    function setLobbyCam(on) {
      if (!on) { __C.act.joinAv({ cam: false }); stopLobbyPreview(); paintLobbyAv(); return; }
      const md = navigator.mediaDevices;
      if (!md || !md.getUserMedia) return;
      const gen = ++lobbyCamGen;
      md.getUserMedia({ video: true, audio: false }).then((stream) => {
        const lob = document.getElementById('lobby');
        const vid = document.getElementById('lob-preview-vid');
        if (gen !== lobbyCamGen || !vid || !lob || !lob.classList.contains('show')) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
          return;
        }
        // The chosen background (js/meet-bgfx.js) shows here as the room will see it.
        const fx = GifOS.meetBgfx ? GifOS.meetBgfx.preview(stream.getVideoTracks()[0]) : null;
        if (fx) { vid.__bgfx = fx; vid.__raw = stream; vid.srcObject = new MediaStream([fx.track]); }
        else vid.srcObject = stream;
        __C.act.joinAv({ cam: true });
        paintLobbyAv();
      }).catch(() => { if (gen === lobbyCamGen) { __C.act.joinAv({ cam: false }); paintLobbyAv(); } });
    }
    yield 1787;
    function enterMeeting(hashOrUrl) {
      if (document.getElementById('lobby').classList.contains('show')) __C.act.stashJoinAv();
      stopLobbyPreview();
      try {
        const typed = document.getElementById('lob-name-in');
        if (typed && typed.value.trim()) GifOS.store.setName(typed.value.trim());
        if (document.getElementById('lobby').classList.contains('show')) sessionStorage.setItem('gifos_appear_ok', '1');
      } catch (e) {}
      // Accept a '#…' hash (minted here) or a full URL (a saved entry). A
      // hash-only change never re-runs boot on its own, so it needs an explicit
      // reload — but ONLY then: reloading while navigating to a DIFFERENT path
      // (a saved pretty /meet/<room> link) races the navigation and cancels it,
      // which left the Recent list dead on production.
      const url = hashOrUrl.charAt(0) === '#' ? (__C.model.consts.MEET_PATH() + hashOrUrl) : hashOrUrl;
      let samePage = false;
      try {
        const to = new URL(url, location.href);
        samePage = to.origin === location.origin && to.pathname === location.pathname && to.search === location.search;
      } catch (e) { /* unparsable — treat as a normal navigation */ }
      location.href = url;
      if (samePage) location.reload();
    }
    function renameFlow(after) {
      const cur = (GifOS.store.identity().name) || '';
      const bg = document.createElement('div'); bg.className = 'name-modal';
      bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
      bg.innerHTML = '<div class="name-box"><h3>' + __G.pure.uiText('screenNameTitle', 'Your screen name') + '</h3><p>' + __G.pure.uiText('screenNameNote', 'Other people in the meeting see this.') + '</p>' +
        '<input id="nm2" maxlength="' + GifOS.link.NAME_MAX + '" autocomplete="off"><button id="nm2cancel" type="button">' + __G.pure.uiText('lobCancel', 'Cancel') + '</button><button id="nm2ok">' + __G.pure.uiText('save', 'Save') + '</button></div>';
      document.body.appendChild(bg);
      const input = bg.querySelector('#nm2'); input.value = cur; input.focus();
      const done = () => { const v = input.value.trim(); if (v) GifOS.store.setName(v); bg.remove(); if (typeof paintLobbyAppear === 'function') paintLobbyAppear(); if (after) after(); };
      bg.querySelector('#nm2ok').onclick = done;
      bg.querySelector('#nm2cancel').onclick = () => bg.remove();
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
    }
    function wireLobby() {
      const lob = document.getElementById('lobby');
      const toggle = (id) => { const el = document.getElementById(id); el.style.display = el.style.display === 'none' ? '' : 'none'; };
      const selectLob = (which) => {
        // One menu, two groups: start a meeting (Open, Host, Join: each ends in the one action button), and what is
        // yours on this device (Rooms, Contacts: lists, painted by js/core/view/myroom.js and js/gifos-identity-ui.js).
        const modes = [['lob-open-seg', 'lob-open-panel'], ['lob-admin-btn', 'lob-admin'], ['lob-join-btn', 'lob-join'], ['lob-rooms-seg', 'lob-rooms-panel'], ['lob-contacts-seg', 'lob-contacts-panel']];
        const mine = which === 'lob-rooms-seg' || which === 'lob-contacts-seg';
        for (let i = 0; i < modes.length; i++) {
          const on = modes[i][0] === which;
          const b = document.getElementById(modes[i][0]);
          const p = document.getElementById(modes[i][1]);
          if (b) {
            b.classList.toggle('sel', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            if (on) b.setAttribute('aria-describedby', 'lob-seg-note');
            else b.removeAttribute('aria-describedby');
            // The row scrolls sideways when its words are longer than the screen (other languages, large text): keep the picked tab in view.
            if (on && b.parentNode && b.parentNode.scrollWidth > b.parentNode.clientWidth) b.parentNode.scrollLeft = Math.max(0, b.offsetLeft - (b.parentNode.clientWidth - b.offsetWidth) / 2);
          }
          if (p) p.style.display = on ? '' : 'none';
        }
        const note = document.getElementById('lob-seg-note');
        if (note) {
          if (which === 'lob-join-btn') {
            note.setAttribute('data-t', 'lobJoinSub');
            note.textContent = __G.pure.uiText('lobJoinSub', 'Paste a link or type a room name.');
          } else if (which === 'lob-admin-btn') {
            note.setAttribute('data-t', 'lobAdminSub');
            note.textContent = __G.pure.uiText('lobAdminSub', 'You control everything in the meeting.');
          } else if (which === 'lob-open-seg') {
            note.setAttribute('data-t', 'lobStartSub');
            note.textContent = __G.pure.uiText('lobStartSub', 'Majority rules: vote people off the stage or out of the meeting.');
          } else if (which === 'lob-rooms-seg') {
            note.setAttribute('data-t', 'lobRoomsSub');
            note.textContent = __G.pure.uiText('lobRoomsSub', 'Rooms that are yours on this device.');
          } else if (which === 'lob-contacts-seg') {
            note.setAttribute('data-t', 'lobContactsSub');
            note.textContent = __G.pure.uiText('lobContactsSub', 'People you can call. A call rings in your private room with them.');
          }
        }
        const adminErr = document.getElementById('lob-admin-err');
        const joinErr = document.getElementById('lob-join-err');
        if (adminErr) adminErr.hidden = which !== 'lob-admin-btn';
        if (joinErr) joinErr.hidden = which !== 'lob-join-btn';
        const goBtn = document.getElementById('lob-go');
        if (goBtn) goBtn.style.display = mine ? 'none' : '';   // a list has its own buttons
        if (goBtn && !__C.model.consts.BC_INTENT()) {
          if (which === 'lob-join-btn') {
            goBtn.setAttribute('data-t', 'join');
            goBtn.textContent = __G.pure.uiText('join', 'Join');
          } else if (which === 'lob-admin-btn') {
            goBtn.setAttribute('data-t', 'lobAdminGo');
            goBtn.textContent = __G.pure.uiText('lobAdminGo', 'Start');
          } else if (which === 'lob-open-seg') {
            goBtn.setAttribute('data-t', 'lobOpenGo');
            goBtn.textContent = __G.pure.uiText('lobOpenGo', 'Open');
          }
        }
        if (which === 'lob-admin-btn') {
          const n = document.getElementById('lob-admin-name');
          const key = document.getElementById('lob-admin-pass');
          if (key && !key.value) key.value = __C.act.mintHostPassword();
          if (n) n.focus();
        } else if (which === 'lob-join-btn') {
          const j = document.getElementById('lob-join-in');
          if (j) j.focus();
        }
      };
      const doOpen = () => {
        let code = __C.model.room.shortCode();
        const named = document.getElementById('lob-open-name');
        const raw = named ? (named.value || '') : '';
        { const chosen = (__G.link.roomName(String(raw || '')) || ''); if (chosen) code = chosen; }
        { const f = document.getElementById('lob-open-pass'); __C.act.lobbyPw('open', code, '', f && f.value); if (f) f.value = ''; }
        enterMeeting('#' + GifOS.link.hash({ room: code }));
      };
      document.getElementById('lob-open-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') doOpen(); });
      const openName = document.getElementById('lob-open-name');
      if (openName) openName.addEventListener('keydown', (e) => { if (e.key === 'Enter') doOpen(); });
      const openSeg = document.getElementById('lob-open-seg');
      if (openSeg) openSeg.onclick = () => { if (!__C.model.consts.BC_INTENT()) selectLob('lob-open-seg'); };
      for (const id of ['lob-rooms-seg', 'lob-contacts-seg']) { const seg = document.getElementById(id); if (seg) seg.onclick = () => selectLob(id); }
      // A room row in the Rooms tab opens like a Recent row: through the one way in.
      { const rp = document.getElementById('lob-rooms-panel'); if (rp) rp.addEventListener('click', (e) => { const item = e.target.closest('[data-url]'); if (item) enterMeeting(item.getAttribute('data-url')); }); }
      const lobCam = document.getElementById('lob-cam');
      if (lobCam) lobCam.onclick = () => {
        if (__C.model.me.joinAv().cam) { setLobbyCam(false); return; }
        camCtl.open(lobCam, (level) => {
          try { __C.act.setPersonalBlur(level); } catch (e) {}
          setLobbyCam(true);
        });
      };
      const lobMic = document.getElementById('lob-mic');
      if (lobMic) lobMic.onclick = () => { __C.act.joinAv({ mic: !__C.model.me.joinAv().mic }); paintLobbyAv(); };
      // Host a private meeting mints the host key when that segment opens.
      document.getElementById('lob-admin-btn').onclick = () => {
        if (__C.model.consts.BC_INTENT()) {
          toggle('lob-admin');
          document.getElementById('lob-join').style.display = 'none';
          const open = document.getElementById('lob-admin').style.display !== 'none';
          document.getElementById('lobby').classList.toggle('form-open', open);
          const n = document.getElementById('lob-admin-name');
          const key = document.getElementById('lob-admin-pass');
          if (open && key && !key.value) key.value = __C.act.mintHostPassword();
          if (open) {
            document.getElementById('lob-key-block').hidden = true;
            document.getElementById('lob-key-reveal').hidden = false;
          }
          if (open) n.focus();
          return;
        }
        selectLob('lob-admin-btn');
      };
      document.getElementById('lob-key-reveal').onclick = () => {
        document.getElementById('lob-key-block').hidden = false;
        document.getElementById('lob-key-reveal').hidden = true;
        const key = document.getElementById('lob-admin-pass');
        key.focus();
        key.select();
        const gen = document.getElementById('lob-keygen');
        if (gen && gen.scrollIntoView) gen.scrollIntoView({ block: 'nearest' });
        placeDeskName();
      };
      const more = document.getElementById('lob-desk-more');
      if (more) more.onclick = () => {
        const open = lob.classList.toggle('desk-more');
        more.setAttribute('aria-pressed', open ? 'true' : 'false');
        more.textContent = open ? 'Done' : 'More';
        more.setAttribute('aria-label', open ? 'Back to Go live' : 'Watch a link, or see the host password');
        if (!open) {
          document.getElementById('lob-join').style.display = 'none';
          if (__C.model.consts.BC_INTENT()) {
            document.getElementById('lob-admin').style.display = '';
            lob.classList.add('form-open', 'service-ready');
          }
        }
        placeDeskName();
      };
      const preview = document.getElementById('lob-preview');
      if (preview) preview.addEventListener('click', (e) => {
        if (!__C.model.consts.BC_INTENT() || !lob.classList.contains('service-ready') || lob.classList.contains('desk-more')) return;
        if (e.target.closest('#lob-desk-more, button, a, input, textarea, select')) return;
        if (!window.matchMedia('(max-width: 700px) and (min-height: 421px)').matches) return;
        const go = document.getElementById('lob-go');
        if (!go || go.disabled || go.getClientRects().length === 0) return;
        go.click();
      });
      document.getElementById('lob-keygen').onclick = () => {
        const key = document.getElementById('lob-admin-pass');
        key.value = __C.act.mintHostPassword();
        key.focus();
        key.select();
      };
      // Schedule swaps the one button's word. A room password, when one is
      // typed, locks the door. A blank one leaves the link open.
      let bcLater = false;
      const bcNextHour = () => {
        const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
        const z = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes());
      };
      document.getElementById('lob-bc-sched').onclick = () => {
        const go = document.getElementById('lob-go');
        const when = document.getElementById('lob-bc-when');
        const at = document.getElementById('lob-bc-at');
        if (!bcLater) {
          // First tap: show the time, ready at the next full hour.
          bcLater = true;
          when.hidden = false;
          if (!at.value) at.value = bcNextHour();
          document.getElementById('lob-bc-sched').textContent = __G.pure.uiText('bcGoNowShort', 'Go live now');
          go.setAttribute('data-t', 'bcSchedule');
          go.textContent = __G.pure.uiText('bcSchedule', 'Schedule');
          lob.classList.add('bc-later');
          return;
        }
        bcLater = false;
        when.hidden = true;
        document.getElementById('lob-bc-sched').textContent = __G.pure.uiText('bcSchedule', 'Schedule');
        go.setAttribute('data-t', 'bcGoLive');
        go.textContent = __G.pure.uiText('bcGoLive', 'Go live');
        lob.classList.remove('bc-later');
      };
      let goLiveBlurPick = null;
      const doHost = async () => {
        const err = document.getElementById('lob-admin-err');
        let rawName = document.getElementById('lob-admin-name').value || '';
        // A broadcast's name is optional: a blank one is "broadcast" (the
        // host key makes the room its own). A call still needs a name.
        if (__C.model.consts.BC_INTENT() && !GifOS.link.roomName(rawName)) rawName = 'broadcast';
        const chosen = (__G.link.roomName(String(rawName || '')) || '');
        const pass = (document.getElementById('lob-admin-pass').value || '').trim();
        if (!chosen) { err.textContent = __G.pure.uiText('needName', 'Give your room a name.'); return; }
        if (!pass) { err.textContent = __G.pure.uiText('needPass', 'A host password is required.'); document.getElementById('lob-admin-pass').focus(); return; }
        let atSecs = '';
        if (__C.model.consts.BC_INTENT() && bcLater) {
          const ms = new Date(document.getElementById('lob-bc-at').value || '').getTime();
          if (!Number.isFinite(ms) || ms < Date.now()) { err.textContent = __G.pure.uiText('bcNeedTime', 'Pick a start time that is still ahead.'); return; }
          atSecs = String(Math.floor(ms / 1000));
        }
        const go = document.getElementById('lob-go');
        // Go live is turning the camera on: the same blur choices as the
        // camera button, and that pick is the consent. A typed room password
        // locks the door. A blank one leaves the link open.
        if (__C.model.consts.BC_INTENT() && !atSecs && goLiveBlurPick == null) {
          if (camCtl.isOpen()) { camCtl.dismiss(); return; }
          camCtl.open(go, (level) => {
            goLiveBlurPick = __G.pure.blurLevel(level);
            try { __C.act.setPersonalBlur(level); } catch (e) {}
            try { __C.act.joinAv({ cam: true }); paintLobbyAv(); } catch (e) {}
            setLobbyCam(true);
            go.click();
          });
          return;
        }
        const picked = goLiveBlurPick;
        goLiveBlurPick = null;
        go.dataset.label = go.textContent;
        go.disabled = true; go.textContent = __G.pure.uiText('creating', 'Creating…');
        try {
          // The core makes the room (act.mintHostedRoom): the host key from the name and host password, kept on this
          // device with the host password, and the optional ROOM password pre-seeded so the host's §LOCK re-assert locks
          // the door the moment they arrive. It rides the SESSION, never the link (the host password must never reach a
          // guest; the room password is the one you send them). A password typed in the field locks the door, including on
          // a broadcast. V (the verifier, public) comes back for the link.
          const V = await __C.act.mintHostedRoom(chosen, pass, (document.getElementById('lob-guest-pass').value || '').trim());
          // Go live now is the deliberate tap: the stream boots with the
          // camera on. A scheduled one (and the host link opened later)
          // lands off air, with the start time riding the link.
          if (__C.model.consts.BC_INTENT() && !atSecs) { try { sessionStorage.setItem('gifos_bc_golive_' + chosen + '.' + V, 'b' + __G.pure.blurLevel(picked)); } catch (e) {} }
          if (atSecs) { try { localStorage.setItem('gifos_bcat_' + chosen + '.' + V, atSecs); } catch (e) {} }
          const bc = __C.model.consts.BC_INTENT();
          await showHostPwOnce(pass);   // shown once, never stored: save it now or it is gone
          enterMeeting('#' + GifOS.link.hash({ room: chosen, v: V, rest: { at: bc ? atSecs : '' } }));
        } catch (e) { err.textContent = 'Could not create the room. Try again.'; go.disabled = false; go.textContent = go.dataset.label || 'Start'; }
      };
      document.getElementById('lob-join-btn').onclick = () => {
        if (__C.model.consts.BC_INTENT()) { toggle('lob-join'); document.getElementById('lob-admin').style.display = 'none'; const i = document.getElementById('lob-join-in'); if (document.getElementById('lob-join').style.display !== 'none') i.focus(); return; }
        selectLob('lob-join-btn');
      };
      const nameIn = document.getElementById('lob-name-in');
      if (nameIn) nameIn.maxLength = GifOS.link.NAME_MAX;   // the one screen-name cap (the page carries no number of its own)
      if (nameIn) nameIn.addEventListener('change', () => {
        const v = nameIn.value.trim();
        if (v) GifOS.store.setName(v);
        paintLobbyAppear();
      });
      const faceBtn = document.getElementById('lob-face');
      const faceFile = document.getElementById('lob-face-file');
      if (faceBtn && faceFile) {
        faceBtn.onclick = () => faceFile.click();
        faceFile.addEventListener('change', () => {
          const file = faceFile.files && faceFile.files[0];
          __C.act.applyAvatarFile(file).then(() => paintLobbyAppear());
        });
      }
      const doJoin = () => {
        const err = document.getElementById('lob-join-err');
        // the link library reads what was pasted (any link form, or a bare "room" / "room/verifier"); about:srcdoc's origin is "null"
        const r = __G.link.parseInput(document.getElementById('lob-join-in').value, location.origin && location.origin !== 'null' ? location.origin : undefined);
        const p = r && { room: r.room, av: r.v, relay: __G.link.extra(r, 'relay'), bc: r.cast && !!r.v };   // cast is a skin on an admin room
        if (!p) { err.textContent = __G.pure.uiText('badLink', 'Couldn’t read that — paste a meeting link or its id.'); return; }
        { const f = document.getElementById('lob-join-pass'); __C.act.lobbyPw('join', p.room, p.av || '', f && f.value); if (f) f.value = ''; }
        // A broadcast link (its page is /cast or cast.html) opens on the broadcast page; anything else on this one.
        const h = '#' + GifOS.link.hash({ room: p.room, v: p.av, rest: { relay: p.relay } });
        enterMeeting(p.bc && !__C.model.consts.BC_INTENT() ? GifOS.link.pageFor(__C.model.consts.MEET_PATH(), 'cast') + h : h);
      };
      document.getElementById('lob-go').onclick = () => {
        if (__C.model.consts.BC_INTENT()) { doHost(); return; }
        const sel = document.querySelector('#lobby .lob-segs .seg.sel');
        const id = sel ? sel.id : '';
        if (id === 'lob-join-btn') doJoin();
        else if (id === 'lob-admin-btn') doHost();
        else if (id === 'lob-open-seg') doOpen();
      };
      document.getElementById('lob-join-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
      document.getElementById('lob-join-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
      document.getElementById('lob-admin-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('lob-go').click(); });
      document.getElementById('lob-guest-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('lob-go').click(); });
      document.getElementById('lob-list').addEventListener('click', (e) => {
        const star = e.target.closest('[data-star]');
        if (star) { e.stopPropagation(); __C.act.toggleBookmark(star.getAttribute('data-star')); return; }
        const del = e.target.closest('[data-del]');
        if (del) {
          e.stopPropagation();
          const url = del.getAttribute('data-del');
          __C.act.saveList(__C.model.consts.MEET_HIST(), __C.model.room.loadList(__C.model.consts.MEET_HIST()).filter((x) => !x || x.url !== url));
          __C.act.saveList(__C.model.consts.MEET_MARKS(), __C.model.room.loadList(__C.model.consts.MEET_MARKS()).filter((x) => !x || x.url !== url));
          renderLobbyList();
          return;
        }
        const item = e.target.closest('.lob-item');
        if (item) enterMeeting(item.getAttribute('data-url'));
      });
    }
    function paintLobbyAppear() {
      const me = GifOS.store.identity();
      const input = document.getElementById('lob-name-in');
      if (input && document.activeElement !== input) input.value = me.name || '';
      paintAppearFace(document.getElementById('lob-face'), input ? input.value : me.name, me.avatar);
      const pvFace = document.getElementById('lob-pv-face');
      if (pvFace) paintAppearFace(pvFace, input ? input.value : me.name, me.avatar);
      const legacy = document.getElementById('lob-name');
      if (legacy) legacy.textContent = me.name || '…';
    }
    function showLobby() {
      document.title = (__C.model.consts.BC_INTENT() ? 'Broadcast' : 'Meeting') + ' — GifOS';
      // The Broadcast app opens the broadcast page with no room: same lobby,
      // reworded. Creating one mints the same admin room on the broadcast page,
      // whose address is the link. A blank room password leaves the link open. Schedule is later.
      // The host password is minted and kept on this device; More shows it.
      if (__C.model.consts.BC_INTENT()) {
        document.querySelector('#lobby h1').textContent = __G.pure.uiText('bcTitle', 'Broadcast');
        const quiet = document.getElementById('lob-quiet');
        if (quiet) {
          quiet.setAttribute('data-t', 'bcLobbyQuiet');
          quiet.textContent = __G.pure.uiText('bcLobbyQuiet', 'Name your broadcast, then go live.');
        }
        document.getElementById('lob-admin-btn').style.display = 'none';
        const openPanel = document.getElementById('lob-open-panel');
        if (openPanel) openPanel.style.display = 'none';
        const openSegEl = document.getElementById('lob-open-seg');
        if (openSegEl) openSegEl.style.display = 'none';
        for (const id of ['lob-seg-gap', 'lob-rooms-seg', 'lob-contacts-seg', 'lob-rooms-panel', 'lob-contacts-panel']) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }
        const welcome = document.getElementById('lob-welcome');
        if (welcome) welcome.style.display = 'none';
        const segNote = document.getElementById('lob-seg-note');
        if (segNote) segNote.hidden = true;
        const nm = document.getElementById('lob-admin-name');
        nm.placeholder = __G.pure.uiText('bcNamePh', 'Name (optional)');
        const passNote = document.getElementById('lob-guest-pass-note');
        if (passNote) {
          passNote.setAttribute('data-t', 'bcRoomPwNote');
          passNote.textContent = __G.pure.uiText('bcRoomPwNote', 'Leave blank and anyone with the link can watch.');
        }
        const goLive = document.getElementById('lob-go');
        if (goLive) {
          goLive.setAttribute('data-t', 'bcGoLive');
          goLive.textContent = __G.pure.uiText('bcGoLive', 'Go live');
        }
        document.getElementById('lob-bc').hidden = false;
        document.getElementById('lob-bc-sched').hidden = false;
        const watch = document.getElementById('lob-join-btn');
        watch.textContent = __G.pure.uiText('bcWatchLink', 'Watch a link');
        document.getElementById('lob-empty').textContent = __G.pure.uiText('bcLobbyEmpty', 'Broadcasts you start or watch show up here.');
        const watchNote = document.getElementById('lob-watch-note');
        if (watchNote) { watchNote.hidden = false; watchNote.textContent = BC_WATCH_COPY; }
        // More on the picture opens Watch and the host password (Q49).
        const deskMore = document.getElementById('lob-desk-more');
        if (deskMore) deskMore.hidden = false;
      }
      paintLobbyAppear();
      renderLobbyList();
      wireLobby();
      if (__C.model.consts.BC_INTENT()) {
        document.getElementById('lob-admin').style.display = '';
        document.getElementById('lobby').classList.add('form-open', 'service-ready');
        const key = document.getElementById('lob-admin-pass');
        if (key && !key.value) key.value = __C.act.mintHostPassword();
      }
      document.getElementById('lobby').classList.add('show');
      // No camera until a tap asks for it: the preview paints the join (off).
      const pvName = document.getElementById('lob-preview-name');
      if (pvName) pvName.textContent = __C.model.me.myName();
      // Go live is the broadcast's camera choice; its lobby has no switches.
      const avRow = document.getElementById('lob-av');
      if (avRow) avRow.hidden = !!__C.model.consts.BC_INTENT();
      paintLobbyAv();
      placeDeskName();
    }
    // On a phone Go live the form covers the picture. Sit the sentence in
    // that form, just above Go live. Go live lives in the tab panel.
    function placeClearLine() {
      const note = document.getElementById('lob-pv-note');
      const preview = document.getElementById('lob-preview');
      if (!note || !preview) return;
      const putBack = () => { if (note.parentElement !== preview) preview.appendChild(note); };
      if (!note.classList.contains('lob-pv-clear')) { putBack(); return; }
      let bc = false;
      try { bc = !!__C.model.consts.BC_INTENT(); } catch (e) {}
      const go = document.getElementById('lob-go');
      const parent = go && go.parentElement;
      if (!bc || !parent) { putBack(); return; }
      const gr = go.getBoundingClientRect();
      const pr = preview.getBoundingClientRect();
      const over = gr.height > 1 && gr.left < pr.right - 8 && gr.right > pr.left + 8 && gr.top < pr.bottom && gr.bottom > pr.top;
      if (!over) { putBack(); return; }
      if (note.parentElement !== parent) parent.insertBefore(note, go);
    }
    function placeDeskName() {
      const lob = document.getElementById('lobby');
      if (!lob || !lob.classList.contains('service-ready')) return;
      const name = document.getElementById('lob-admin-name');
      const preview = document.getElementById('lob-preview');
      if (!name || !preview) return;
      const face = preview.getBoundingClientRect();
      const screen = lob.getBoundingClientRect();
      if (face.height >= screen.height - 2 && face.top <= screen.top + 1) {
        name.style.top = '';
        return;
      }
      const card = lob.querySelector('.lobby-card');
      if (!card) return;
      const next = Math.round(card.getBoundingClientRect().top - name.offsetHeight - 12);
      if (next > 88) name.style.top = next + 'px';
      else name.style.top = '';
    }
    yield 1795;

    // ---- boot ------------------------------------------------------------------
    // Camera trouble must never lock anyone out of the room: no permission →
    // join view-only. The room doesn't care what you bring.
    //
    // THE KNOCK WAITS FOR NOBODY (2026-08-05). getUserMedia used to gate
    // joinRoom(): on a desktop the prompt settles in seconds either way, so
    // the ordering looked harmless — but a permission prompt is allowed to
    // NEVER settle. iOS leaves it pending until a human decides, and a link
    // opened inside another app's in-app viewer can hang it indefinitely — and
    // a joiner wedged there never sends the FIRST entry frame. The monitor
    // bot watched three straight hours of demo-night join attempts in which
    // not one knock reached the room (door counters frozen end to end) while
    // phones sat on a page that looked like it was connecting. View-only join
    // is already a fully supported state — a denied camera lands there — so
    // the entry dance and the camera have no ordering dependency at all:
    // knock NOW, and media attaches whenever it lands, through the same
    // transceiver path lateMedia uses for a camera granted mid-call.
    // The tab's title, and a service's share words, once the page is in its room (bootIntoRoom).
    function paintRoomTitle() {
      document.title = __C.model.room.BROADCAST() ? 'Broadcast — GifOS' : 'Meeting — GifOS';
      if (__C.model.room.BROADCAST()) {
        const hint = document.querySelector('.share .hint');
        if (hint) hint.textContent = 'Share this link — anyone who opens it is watching:';
      }
    }
    // Why the status line is up (data-why: the live badge reads it).
    function paintStatusWhy(why) { statusEl.dataset.why = why; }
    function showShareLink() { share.classList.add('show'); }
    yield 1805;
    // A solo link names a file in THIS browser's store. Opened anywhere else
    // (another phone, another browser, another host) there is nothing to run,
    // and the solo chrome hides the status line — so say it on a page of its
    // own, with the way Home. Never a room: this page opens no socket.
    function showAppMissing(title, body) {
      const el = document.getElementById('appmissing');
      el.querySelector('h1').textContent = title;
      el.querySelector('p').textContent = body;
      el.querySelector('a').textContent = __G.pure.uiText('appMissingHome', 'Go to Home Screen');
      el.hidden = false;
      document.body.classList.add('app-missing');
      document.title = title + ' — GifOS';
      try { el.querySelector('a').focus(); } catch (e) {}
    }
    function hideAppMissing() {
      document.getElementById('appmissing').hidden = true;
      document.body.classList.remove('app-missing');
    }
    yield 1815; // only an app room runs it
    function paintAppRoomBody() { document.body.classList.add('app-room'); }
    yield 1818;
    // Solo → shared: mint the room (stable per file — re-inviting reuses the
    // same link), flip the page's traits in place, and host the app on the
    // room's lane. The owned/resilient choice IS the succession class:
    // owned rooms freeze when the owner leaves; resilient rooms heal.
    // "Share <app> live": who may host it while I am away and, for an app that already has a link, keep that link or
    // start a fresh one. The choice goes to go(owned, fresh).
    // friend: what this app answers before its sharer says anything (core friendKeeps); a link that exists keeps its own answer.
    function openShareLiveModal(nm, saved, go, friend) {
      const bg = document.createElement('div'); bg.className = 'name-modal';
      bg.innerHTML = '<div class="name-box" style="max-width:440px;text-align:left"><h3>Share ' + __G.std.escapeHtml(nm) + ' live</h3>' +
        '<p>Friends join you with one link. ' + __G.std.escapeHtml(GifOS.viewKit.keepLead()) + '</p>' +
        GifOS.viewKit.keepChoiceHtml(saved ? saved.owned : !friend, false) +
        (saved
          ? '<p style="margin-top:.9rem"><b>This app already has a link</b> — friends you invited before may still hold it.</p>' +
            '<label class="perm-row"><input type="radio" name="rmlink" value="same" checked><span><b>Keep the same link</b> — everyone you already invited can come right back.</span></label>' +
            '<label class="perm-row"><input type="radio" name="rmlink" value="fresh"><span><b>Start a fresh link</b> — the old link goes dead for good. For when it reached someone it shouldn’t have.</span></label>'
          : '') +
        '<div style="display:flex;gap:.6rem;justify-content:flex-end;margin-top:1rem"><button id="inv-cancel">Cancel</button><button id="inv-go">Create link</button></div></div>';
      document.body.appendChild(bg);
      bg.querySelector('#inv-cancel').onclick = () => bg.remove();
      bg.querySelector('#inv-go').onclick = () => {
        const owned = bg.querySelector('input[name="rmcls"]:checked').value === 'owned';
        const fresh = !!(saved && bg.querySelector('input[name="rmlink"][value="fresh"]').checked);
        bg.remove();
        go(owned, fresh);
      };
    }
    // THE HEADER'S INVITE is the same slot in every app. Solo: mint the
    // room, unless this app set capabilities.multiplayer to false: then
    // the button stays hidden and inviteFromSolo refuses. App room: only
    // its owner has Invite (the stored <fileId>::room owner, which survives
    // a reload), and it reopens that room's link.
    // An app-room guest has no Invite. Meeting, including an app running
    // inside one: the meeting's link, for everyone here. An app inside a
    // meeting never mints a room.
    // ALONE IN A MEETING (the line's named state 'alone', seated): a card says
    // so and offers one action, Invite people (the header's Invite sheet). It
    // leaves the moment someone else is here: the one count says so, not the
    // line, which can hold an older word for as long as the sound is held back.
    // It never lies over a shared app (Invite stays on the top line). A
    // broadcast, an app room and a solo app have their own first screens.
    function paintAloneCard() {
      const card = document.getElementById('alonecard');
      if (!card) return;
      const inv = document.getElementById('appinvite');
      const on = !aloneCardShut && !!(statusEl.dataset && statusEl.dataset.state === 'alone') && __C.model.members.count() < 2 && __C.model.net.seated()
        && !document.body.classList.contains('has-app')
        && !__C.model.room.BROADCAST() && !__C.model.apps.ROOM().solo && __C.model.apps.ROOM().kind !== 'app' && !document.body.classList.contains('app-room')
        && !!inv && inv.style.display !== 'none' && !__C.model.door.leftDialogUp();
      if (card.hidden === on) card.hidden = !on;
    }
    (function () {
      const go = document.getElementById('alonecard-go');
      const x = document.getElementById('alonecard-x');
      if (go) go.onclick = () => { const inv = document.getElementById('appinvite'); if (inv) inv.click(); };
      if (x) x.onclick = () => {
        aloneCardShut = true;
        try { sessionStorage.setItem('gifos_alone_card', 'shut'); } catch (e) {}
        paintAloneCard();
      };
    })();
    function paintInviteSlot() {
      const btn = document.getElementById('appinvite');
      if (!btn) return;
      let show = false;
      if (__C.model.apps.ROOM().solo) show = __C.model.chat.soloShare() === true;
      else if (__C.model.apps.ROOM().kind === 'app' && __C.model.apps.ROOM().founder) show = true;
      else if (!document.body.classList.contains('app-room')) {
        const kind = (statusEl && statusEl.dataset && statusEl.dataset.kind) || '';
        const hostHere = __C.model.room.BROADCAST()
          && (((__C.model.bc.bcHostStored()) || document.body.classList.contains('amadmin')));
        const hostAlone = !!(hostHere && kind === 'alone');
        const phoneAlone = kind === 'alone' && phoneLayout();
        // A meeting keeps Invite while an app is shared. Hiding it here
        // replaced the OS slot with the app bar (Help / Hide / Stop) and
        // left guests with no way to share the meeting link.
        if (__C.model.room.BROADCAST()) show = !document.body.classList.contains('has-app') && (hostAlone || phoneAlone);
        else show = true;
        // A person held in the waiting room is not in the meeting yet: no
        // Invite until they are admitted (the line says "In the waiting room").
        if (show && __C.model.door.iAmWaiting()) show = false;
      }
      btn.style.display = show ? '' : 'none';
      const tip = (__C.model.apps.ROOM().kind === 'app' || document.body.classList.contains('app-room'))
        ? 'barInviteTip'
        : (__C.model.room.BROADCAST())
          ? 'Invite someone to this broadcast — one link'
          : 'invTip';
      if (tip === 'invTip' || tip === 'barInviteTip') {
        btn.setAttribute('data-ti', tip);
        const words = __G.pure.uiText(tip, tip === 'invTip' ? 'Friends join you live with one link' : 'Share this app live — friends join with one link');
        if (words) btn.title = words;
      } else btn.title = tip;
      const label = __G.pure.uiText('invite', 'Invite');
      if (show && btn.textContent !== label && !btn.dataset.copied) btn.textContent = label;
    }
    // Header chrome from the foreground app's manifest. Meet's page wears
    // the choice Meet declares (capabilities.header = auto-hide). A running
    // app's manifest replaces it until the app stops. Not a setting.
    function applyHeaderChoice(choice) {
      const bar = document.getElementById('appbar');
      if (!bar) return;
      const picked = __G.pure.headerChoice({ capabilities: { header: choice } });
      if (picked === 'auto-hide') { bar.dataset.hide = 'auto'; delete bar.dataset.header; }
      else if (picked === 'larger') { delete bar.dataset.hide; bar.dataset.header = 'larger'; }
      else { delete bar.dataset.hide; delete bar.dataset.header; }
    }
    yield 1828;
    document.getElementById('appinvite').onclick = () => {
      if (__C.model.apps.ROOM().solo) {
        // THE deferred preflight gate (see the top of this file): a solo app
        // never saw the too-old wall at load, so the Share-live button — the
        // solo entry's first and only network act — is where a browser that
        // cannot meet finds out, over a still-working app.
        const P = window.GifOSPreflight;
        if (P && typeof P.requireMeeting === 'function') P.requireMeeting(() => __C.act.inviteFromSolo());
        else __C.act.inviteFromSolo();
        return;
      }
      // App room, a meeting (alone or with people), and an app inside a
      // meeting: the same Invite sheet. showInviteModal keeps "a room you
      // run" off an app room and off a room that already has a host.
      share.classList.add('show');
      showInviteModal();
    };
    function paintAppGifFromLane() {
      if (!appGifUrl && __C.model.apps.appClientCtl() && __C.model.apps.appClientCtl().gifBytes) {
        try { const b = __C.model.apps.appClientCtl().gifBytes(); if (b) setAppGif(b, document.getElementById('appname').textContent); } catch (e) {}
      }
    }
    function paintCallOn() { document.body.classList.add('call-on'); }
    // The banner over a quiet app room: how many people are on its call (0 hides it).
    function paintCallBanner(live) {
      const b = document.getElementById('callbanner');
      if (live > 0) {
        document.getElementById('callbanner-txt').textContent = live + (live === 1 ? ' person is' : ' people are') + ' on the call in this room';
        b.style.display = 'flex';
      } else b.style.display = 'none';
    }
    document.getElementById('callbanner-join').onclick = () => {
      __C.act.surface({ callOn: true }); paintCallOn();
      document.getElementById('callbanner').style.display = 'none';
      __C.act.late('mic'); // asks for mic+cam permission; joins quiet-camera, live mic
    };
    yield 1844;
    function bootMeetSession() {
      // A session frame waits for its parent. The lobby would open a camera
      // preview, and a hash with no room would too. Neither may run here.
      document.body.classList.add('meet-session');
      window.__gifosMeetBoot = true;
    }
    yield 1872; // byId -> receiver clock when their next line is due (slowBlocks)
    // What happened to my lines and to the lines slow mode kept out, in the
    // debug record (Settings → Debug logging): sent, held for slow mode,
    // refused, or dropped on arrival. Ids and authors only, never the text.
    function chatTrace(ev, m) {
      if (!__G.debugLog.pageOn() || typeof window === 'undefined') return;
      const r = window.__chatTrace || (window.__chatTrace = []);
      r.push({ t: Date.now(), ev: ev, id: m && m.id ? String(m.id).slice(0, 24) : null, by: m && m.byId ? String(m.byId).slice(0, 12) : null });
      if (r.length > 300) r.splice(0, r.length - 300);
    }
    let lastChatLine = null;
    let mentionAlert = null; // line id -> Map(emoji -> Set(byId))
    let reactOpen = null; // the line whose picker is open
    // A line's Reply/React/Delete show only once you tap that line, so a
    // phone shows the conversation instead of a row of buttons per line.
    let lineOpen = null;
    yield 1886;
    let pendingReply = null;
    function messageMentionsMe(text) {
      const name = String(__C.model.me.myName() || '').trim();
      if (!name) return false;
      const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(?:^|\\s)@' + safe + '(?=$|[\\s.,!?;:])', 'i').test(String(text || ''));
    }
    function paintReply() {
      const bar = document.getElementById('chatreply');
      if (!bar) return;
      bar.hidden = !pendingReply;
      const by = document.getElementById('chatreply-by');
      const txt = document.getElementById('chatreply-txt');
      if (by) by.textContent = pendingReply ? pendingReply.by : '';
      if (txt) txt.textContent = pendingReply ? pendingReply.text : '';
    }
    function paintChatBadge() {
      const b = document.getElementById('chatbadge');
      const note = document.getElementById('chatnote');
      const by = document.getElementById('chatpreview-by');
      const txt = document.getElementById('chatpreview-txt');
      const preview = document.getElementById('chatpreview');
      if (!b || !note) return;
      // The preview and the mention are a held line, by id: a line taken back or removed by the host leaves them too.
      const held = __C.model.chat.lines();
      if (mentionAlert && !held.has(mentionAlert.id)) mentionAlert = null;
      if (lastChatLine && !held.has(lastChatLine.id)) {
        let nw = null;
        for (const l of held.values()) if (!nw || (l.at || 0) >= (nw.at || 0)) nw = l;
        lastChatLine = nw ? { id: nw.id, by: String(nw.by || 'Someone').slice(0, GifOS.link.NAME_MAX), text: String(nw.text || '').slice(0, 160) } : null;
      }
      const lob = document.getElementById('lobby');
      const inCall = !(lob && lob.classList.contains('show'));
      const open = !!(chatPanel && chatPanel.classList.contains('open'));
      const show = inCall && (__C.model.chat.unread() > 0 || !!__C.model.chat.reactAlert()) && !open;
      const mention = !!(mentionAlert && !open);
      if (preview) preview.classList.toggle('mention', mention);
      if (preview) preview.classList.toggle('reacted', !mention && !!__C.model.chat.reactAlert() && !open);
      if (mention) {
        if (by) by.textContent = mentionAlert.by + ' mentioned you';
        if (txt) txt.textContent = mentionAlert.text;
        if (preview) preview.setAttribute('aria-label', mentionAlert.by + ' mentioned you. ' + mentionAlert.text + '. Open chat.');
      } else if (__C.model.chat.reactAlert() && !open) {
        if (by) by.textContent = __C.model.chat.reactAlert().e + ' ' + __C.model.chat.reactAlert().short;
        if (txt) txt.textContent = __C.model.chat.reactAlert().text;
        if (preview) preview.setAttribute('aria-label', __C.model.chat.reactAlert().by + ' reacted ' + __C.model.chat.reactAlert().e + ' to ' + __C.model.chat.reactAlert().text + '. Open chat.');
      } else {
        if (by) by.textContent = lastChatLine ? lastChatLine.by : '';
        if (txt) txt.textContent = lastChatLine ? lastChatLine.text : '';
        if (preview && lastChatLine) preview.setAttribute('aria-label', lastChatLine.by + ' said ' + lastChatLine.text + '. Open chat.');
      }
      b.textContent = __C.model.chat.unread() > 99 ? '99+' : String(Math.max(0, __C.model.chat.unread()));
      b.setAttribute('aria-label', 'Chat, ' + __C.model.chat.unread() + (__C.model.chat.unread() === 1 ? ' new message' : ' new messages'));
      b.hidden = !show || __C.model.chat.unread() < 1;
      note.hidden = !show;
      const key = (note.hidden ? '0' : '1') + ':' + note.offsetWidth + ':' + note.offsetHeight;
      if (key !== paintChatBadge.key) {
        paintChatBadge.key = key;
        try { layout(); } catch (e) {}
      }
    }
    function countClosedChat(m) {
      if (m) lastChatLine = { id: m.id, by: String(m.by || 'Someone').slice(0, GifOS.link.NAME_MAX), text: String(m.text || '').slice(0, 160) };
      const open = !!(chatPanel && chatPanel.classList.contains('open'));
      // A mention of this person stays on the call until they open chat.
      // A later line must not hide it. Naming someone else is an ordinary preview.
      if (m && !open && m.byId !== __C.model.me.myId() && messageMentionsMe(m.text)) {
        mentionAlert = { id: lastChatLine.id, by: lastChatLine.by, text: lastChatLine.text };
      }
      if (open) return;
      paintChatBadge();   // the core counted it (chatUnseen)
    }

    const chatPanel = document.getElementById('chatpanel');
    const chatBtn = document.getElementById('chatbtn');
    function paintChatBtn() {
      if (!chatBtn) return;
      const open = !!(chatPanel && chatPanel.classList.contains('open'));
      chatBtn.classList.toggle('on', open);
      // The word stays Chat; the unread count is the badge (paintChatCount).
      const label = __G.pure.uiText('chat', 'Chat');
      const word = chatBtn.querySelector('.docklab');
      if (word && word.textContent !== label) word.textContent = label;
      try { paintChatCount(); } catch (e) {}
    }
    const fmtSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? (n / 1024 | 0) + ' KB' : n + ' B';
    yield 1931;

    function logNearBottom(log) {
      if (!log) return true;
      return log.scrollHeight - log.clientHeight - log.scrollTop <= 40;
    }
    function paintLog(log, html) {
      if (!log) return;
      const stick = logNearBottom(log);
      const prev = log.scrollTop;
      log.innerHTML = html;
      log.scrollTop = stick ? log.scrollHeight : prev;
      if (log.id === 'chatlog') paintChatNew(stick);
    }
    // A reader who scrolled up stays there. The log used to jump to the bottom
    // on every line. A hidden panel is not rebuilt; opening it paints once.
    function paintChatNew(stick) {
      const b = document.getElementById('chatnew');
      if (b) b.hidden = !!stick;
    }
    function chatPanelOpen() { return !!(chatPanel && chatPanel.classList.contains('open')); }
    function transcriptShown() {
      const w = document.getElementById('trwrap');
      return !!(w && w.classList.contains('show'));
    }
    yield 1938;
    function linkifyEscaped(escaped, allowLinks) {
      if (!allowLinks) return String(escaped || '');
      return String(escaped || '').replace(/https?:\/\/[^\s<"]+/gi, (raw) => {
        let url = raw;
        let trail = '';
        const end = url.match(/[),.;!?]+$/);
        if (end) { trail = end[0]; url = url.slice(0, -trail.length); }
        if (!/^https?:\/\//i.test(url) || url.length < 8) return raw;
        return '<a class="clink" href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>' + trail;
      });
    }
    function withMentions(text, allowLinks) {
      let html = linkifyEscaped(__G.std.escapeHtml(text), allowLinks);
      const names = __C.model.chat.people().slice().sort((a, b) => b.length - a.length);
      for (const name of names) {
        const token = __G.std.escapeHtml('@' + name);
        if (html.indexOf(token) < 0) continue;
        html = html.split(/(<[^>]+>)/).map((part) => {
          if (part.charAt(0) === '<') return part;
          return part.split(token).join('<b class="cmention">' + token + '</b>');
        }).join('');
      }
      return html;
    }
    function mentionToken(value, caret) {
      const upto = String(value || '').slice(0, caret);
      const m = upto.match(/(?:^|\s)@([^\s@]*)$/);
      if (!m) return null;
      return { query: m[1].toLowerCase(), start: upto.length - m[1].length - 1 };
    }
    function paintMentions() {
      const box = document.getElementById('chatmentions');
      const inp = document.getElementById('chat-in');
      if (!box || !inp) return;
      const caret = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
      const tok = mentionToken(inp.value, caret);
      if (!tok) { box.hidden = true; box.textContent = ''; return; }
      const people = __C.model.chat.people().filter((n) => n.toLowerCase().indexOf(tok.query) >= 0).slice(0, 6);
      if (!people.length) { box.hidden = true; box.textContent = ''; return; }
      box.hidden = false;
      box.textContent = '';
      for (const name of people) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'option');
        b.textContent = name;
        box.appendChild(b);
      }
    }
    function chatQuery() {
      const q = document.getElementById('chatq');
      return q ? String(q.value || '').trim().toLowerCase() : '';
    }
    function paintChatFind() {
      const q = document.getElementById('chatq');
      const clear = document.getElementById('chatqclear');
      const text = q ? String(q.value || '').trim() : '';
      if (clear) clear.hidden = !text;
      // Sideways, Find steps aside while the keyboard is up. The title is
      // still on screen, so it says the log is cut down.
      const title = document.getElementById('paneltitle');
      if (title && !transcriptShown()) title.textContent = text ? 'Lines with “' + text + '”' : (__C.model.room.BROADCAST() ? 'Broadcast chat' : __G.pure.uiText('chatTitle', 'Meeting chat'));
    }
    function renderChat() {
      if (!chatPanelOpen() || transcriptShown()) return;
      const log = document.getElementById('chatlog');
      const q = chatQuery();
      const all = Array.from(__C.model.chat.lines().values()).sort((a, b) => a.at - b.at);
      // With nothing typed, the newest 200 are the log. A search looks
      // through the lines this browser still holds, not only the ones on screen.
      const ms = (q
        ? all.filter((m) => (String(m.text || '') + ' ' + String(m.by || '')).toLowerCase().indexOf(q) >= 0)
        : all).slice(-200);
      let html = ms.map((m) => {
        const allowLinks = __C.model.chat.linksAllowed(m.byId);
        const showReact = __C.model.chat.viewerMayReact();
        const body = ((allowLinks || m.host) && m.link)   // host: the core proved a host said it (nextLine), and that host may have left
          ? withMentions(m.text, true) + ' <a data-follow href="' + __G.std.escapeHtml(m.link) + '" style="color:inherit;font-weight:700;text-decoration:underline">Join →</a>'
          : withMentions(m.text, allowLinks);
        // The signed-in admin moderates line by line: the standard row-delete
        // glyph mints a signed 'cdel' (see the #chatlog click delegate).
        const del = __C.model.door.amAdmin() ? '<button class="row-del" data-cdel="' + __G.std.escapeHtml(m.id) + '" title="Delete this message for everyone">' + __C.model.consts.DEL_ICON() + '</button>' : '';
        const when = __C.model.chat.when(m.at);
        const stamp = when ? '<small class="cwhen">' + __G.std.escapeHtml(when) + '</small>' : '';
        const who = '<span class="cwho"><b>' + (typeof avatarChip === 'function' ? (avatarChip(m.byId) || '') : '') + __G.std.escapeHtml(m.by) + (m.prayer ? ' <span class="praytag">Prayer</span>' : '') + '</b>' + stamp + '</span>';
        const quote = (m.reply && m.reply.text)
          ? '<blockquote class="cquote"><b>' + __G.std.escapeHtml(m.reply.by || '') + '</b><span>' + __G.std.escapeHtml(m.reply.text) + '</span></blockquote>'
          : '';
        const attr = String(m.id).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const replyBtn = '<button type="button" class="creply" data-reply="' + attr + '">Reply</button>';
        const ownDel = m.byId === __C.model.me.myId() ? '<button type="button" class="cdel" data-own-del="' + attr + '">Delete</button>' : '';
        const per = __C.model.chat.reacts().get(m.id);
        const chips = per && per.size
          ? '<div class="cchips">' + __C.model.consts.REACTS().filter((e) => per.has(e)).map((e) => {
            const who = per.get(e);
            const mineR = who.has(__C.model.me.myId());
            return '<button type="button" class="cchip" data-react-chip="' + e + '" data-react-id="' + attr + '" aria-pressed="' + mineR + '" aria-label="' + e + ' ' + who.size + ': ' + __G.std.escapeHtml(__C.model.chat.reactorNames(who)) + '">' + e + '<span>' + who.size + '</span></button>';
          }).join('') + '</div>'
          : '';
        // Your own line takes a reaction too ("👍 if Tuesday works").
        const reactBtn = showReact ? '<button type="button" class="creact" data-react-open="' + attr + '" aria-expanded="' + (reactOpen === m.id) + '">React</button>' : '';
        const open = lineOpen === m.id || reactOpen === m.id;
        const whoR = open && per && per.size
          ? '<div class="cwhorx">' + __C.model.consts.REACTS().filter((e) => per.has(e)).map((e) => '<span>' + e + ' ' + __G.std.escapeHtml(__C.model.chat.reactorNames(per.get(e))) + '</span>').join('') + '</div>'
          : '';
        const acts = open ? '<div class="cacts">' + replyBtn + reactBtn + ownDel + '</div>' : '';
        const picks = showReact && reactOpen === m.id
          ? '<div class="cpicks">' + __C.model.consts.REACTS().map((e) => '<button type="button" class="cpick" data-react-pick="' + e + '" data-react-id="' + attr + '" aria-label="React ' + e + '">' + e + '</button>').join('') + '</div>'
          : '';
        return '<div class="cmsg' + (m.byId === __C.model.me.myId() ? ' mine' : '') + (m.prayer ? ' prayer' : '') + '" data-line="' + attr + '" tabindex="0" aria-expanded="' + open + '" title="Tap for Reply and React">' + who + quote + '<span class="cbody">' + body + '</span>' + chips + whoR + acts + del + picks + '</div>';
      }).join('');
      const co = __C.model.chat.off();
      if (q && !ms.length) html = '<div class="cempty" id="chatnomatch">No matches</div>';
      else if (co && !q) {
        const line = co.by
          ? __G.pure.uiText('chatWasOffBy', 'Chat was turned off by {name}.').split('{name}').join(__G.std.escapeHtml(co.by))
          : __G.pure.uiText('chatWasOff', 'Chat was turned off.');
        const tail = __C.model.door.amAdmin() ? '' : (' ' + __G.pure.uiText('chatHostOnly', 'Only the host can post.'));
        html += '<div class="cmsg" style="opacity:.65"><b>🔇</b>' + line + tail + '</div>';
      }
      paintChatFind();
      paintLog(log, html);
      // A tapped last line grows by its buttons; keep them in the log.
      if (lineOpen) {
        const el = Array.from(log.querySelectorAll('.cmsg[data-line]')).find((x) => x.getAttribute('data-line') === lineOpen);
        if (el && el.scrollIntoView) try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      }
    }
    function toggleLine(id) {
      lineOpen = lineOpen === id ? null : id;
      if (reactOpen && reactOpen !== lineOpen) reactOpen = null;
      renderChat();
    }
    (function () {
      const q = document.getElementById('chatq');
      const clear = document.getElementById('chatqclear');
      if (!q || !clear) return;
      q.addEventListener('input', () => renderChat());
      // The Search key ends the search and drops the keyboard; the filter stays.
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); q.blur(); } });
      clear.onclick = () => { q.value = ''; renderChat(); try { q.focus(); } catch (e) {} };
    })();
    // The chat gate: repainted on every mod merge and admin-state flip. The
    // admin keeps a live input while chat is off (announcements still flow);
    // everyone else's composer locks, with the reason in the placeholder.
    let chatGateOverride = null; // chatGateForTest: { off, admin } stands in for the signed switch
    function paintChatGate() {
      const off = chatGateOverride ? !!chatGateOverride.off : !!__C.model.chat.off();
      const locked = off && !(chatGateOverride ? chatGateOverride.admin : __C.model.door.amAdmin());
      const inp = document.getElementById('chat-in');
      inp.disabled = locked;
      const pb = document.getElementById('pray');
      if (pb) {
        pb.hidden = !__C.model.chat.prayOn();
        if (pb.hidden) pb.setAttribute('aria-pressed', 'false');
      }
      const praying = !!pb && !pb.hidden && pb.getAttribute('aria-pressed') === 'true';
      // Short enough to read whole in the box beside Send.
      inp.placeholder = locked ? __G.pure.uiText('chatOff', 'Chat is off for now')
        : (off ? __G.pure.uiText('chatOffHost', 'Chat is off for guests') : (praying ? 'Prayer request…' : __G.pure.uiText('chatPlaceholder', 'Message everyone…')));
      document.querySelector('#chatform button[type="submit"]').disabled = locked;
      const attach = document.getElementById('cattach');
      if (attach) {
        // Open rooms have no files. An admin room keeps the button so a click can say why.
        attach.hidden = !__C.model.door.hasAdminRoom();
        attach.disabled = locked;
      }
      document.body.classList.toggle('chat-qa-on', __C.model.chat.qaOn() && __C.model.door.hasAdminRoom() && !__C.model.room.BROADCAST());
      document.body.classList.toggle('qa-chat-off', __C.model.door.hasAdminRoom() && __C.model.room.BROADCAST() && !__C.model.chat.qaOn());
      const b = document.getElementById('chatmod');
      b.style.display = (__C.model.door.hasAdminRoom() && __C.model.door.amAdmin()) ? '' : 'none';
      b.textContent = off ? __G.pure.uiText('chatModOn', 'Turn chat on') : __G.pure.uiText('chatModOff', 'Turn chat off');
      b.title = off ? __G.pure.uiText('chatModTipOn', 'Let everyone post in chat again') : __G.pure.uiText('chatModTipOff', 'Silence the chat for everyone but you');
      paintChatOptions();
    }
    // Room admin → Chat options: the room's chat switches in one place.
    function paintChatOptions() {
      const sec = document.getElementById('adm-chat');
      const g = document.getElementById('adm-chat-guests');
      if (sec) sec.hidden = !__C.model.door.hasAdminRoom();
      if (!g || !__C.model.door.hasAdminRoom()) return;
      g.checked = !__C.model.chat.off();
      document.getElementById('adm-chat-pray').checked = __C.model.chat.prayOn();
      document.getElementById('adm-chat-files-sub').textContent = __C.model.door.hasRoomPw()
        ? __G.pure.uiText('admChatFilesOn', 'Allowed: this room has a password.')
        : __G.pure.uiText('admChatFilesOff', 'Only once the room has a password.');
      document.getElementById('adm-chat-pw').disabled = !__C.model.door.amAdmin();
      const gf = document.getElementById('adm-chat-gfile');
      if (gf) { gf.checked = __C.model.chat.modStarOn('gfile', false); gf.disabled = !__C.model.door.hasRoomPw(); }
      const gr = document.getElementById('adm-chat-greact');
      if (gr) gr.checked = __C.model.chat.mayReact();
      const qa = document.getElementById('adm-chat-qa');
      if (qa) qa.checked = __C.model.chat.qaOn();
      const hi = document.getElementById('adm-chat-chist');
      if (hi) hi.checked = __C.model.chat.lateJoinerSeesHistory();
      const sl = document.getElementById('adm-chat-slow');
      if (sl) sl.checked = __C.model.chat.slowModeOn();
      const lk = document.getElementById('adm-chat-clink');
      if (lk) lk.checked = __C.model.chat.chatLinksOn();
      try { paintAiNotesAdmin(); } catch (e) {}
      try { paintExplicitOption(); } catch (e) {}
    }
    document.getElementById('chatmod').onclick = () => {
      __C.act.moderate('*', 'chat', !__C.model.chat.off());
      paintChatGate(); renderChat();
    };
    document.getElementById('adm-chat-guests').onchange = (e) => {
      __C.act.moderate('*', 'chat', !e.target.checked);
      paintChatGate(); renderChat();
    };
    document.getElementById('adm-chat-pray').onchange = (e) => {
      __C.act.moderate('*', 'pray', !!e.target.checked);
      paintChatGate();
    };
    document.getElementById('adm-chat-pw').onclick = () => {
      document.getElementById('adm-modal').style.display = 'none';
      document.getElementById('pwbtn').click();
    };
    document.getElementById('adm-chat-gfile').onchange = (e) => { __C.act.moderate('*', 'gfile', !!e.target.checked); paintChatGate(); };
    document.getElementById('adm-chat-greact').onchange = (e) => { __C.act.moderate('*', 'greact', !!e.target.checked); paintChatGate(); renderChat(); };
    document.getElementById('adm-chat-qa').onchange = (e) => { __C.act.moderate('*', 'qa', !!e.target.checked); paintChatGate(); };
    document.getElementById('adm-chat-chist').onchange = (e) => { __C.act.moderate('*', 'chist', !!e.target.checked); };
    document.getElementById('adm-chat-slow').onchange = (e) => { __C.act.moderate('*', 'slow', !!e.target.checked); };
    document.getElementById('adm-chat-clink').onchange = (e) => { __C.act.moderate('*', 'clink', !!e.target.checked); renderChat(); };
    // "Block explicit content" (Host settings): the check of what people here SEND (XBLOCK2, Nathan 2026-12-04). A host's
    // choice only in a hosted room with a password that is not listed on gifos.tv, and only a host whose own plan carries
    // explicitBlockOff may turn it off (the host may be a child): for anyone else the box stays on and says why. The box
    // shows what every page honors: an off that no current permission holder signed reads as on (the core's xvHostOff).
    function paintExplicitOption() {
      const xb = document.getElementById('adm-xblk'), sub = document.getElementById('adm-xblk-sub');
      if (!xb) return;
      const pw = !!__C.model.door.hasRoomPw();
      const listed = !!(GifOS.tvPublish && typeof GifOS.tvPublish.listedHere === 'function' && GifOS.tvPublish.listedHere());
      const sw = __C.model.blur.xvSwitches(), permit = !!sw.permit;
      let offNow = false; try { offNow = !__C.model.chat.modStarOn('xblk', true) && (sw.mine || __C.model.blur.xvHostOff()); } catch (e) { offNow = false; }
      xb.checked = !pw || listed || !offNow;
      xb.disabled = !pw || listed || (xb.checked && !permit);
      if (sub) sub.textContent = !pw ? __G.pure.uiText('admXblkNoPw', 'Always on in a room with no password. Only a host with a paid plan can turn it off, in a private meeting that has a room password and isn\u2019t listed on GifOS.tv.')
        : listed ? __G.pure.uiText('admXblkListed', 'Always on while this room is listed on GifOS.tv. Only a host with a paid plan can turn it off, in a private meeting that has a room password and isn\u2019t listed on GifOS.tv.')
        : !permit && xb.checked ? __G.pure.uiText('admXblkPaid', 'Checks the video people here send and blurs sexually explicit pictures, on their own devices. Paid plans can turn this off.')
        : __G.pure.uiText('admXblkSub', 'Checks the video people here send and blurs sexually explicit pictures, on their own devices. Nothing is sent to GifOS or anyone else. Each person also has their own setting for the video they receive.');
    }
    document.getElementById('adm-xblk').onchange = (e) => { if (!__C.act.xvHostSet(!!e.target.checked)) e.target.checked = true; paintExplicitOption(); };
    // "Block explicit content in video I receive" (Settings, this device only; XBLOCK2): the viewer's own check of the
    // video they are shown, on by default in every room whatever the host chose. Only a holder of explicitBlockOff (every
    // paid plan) may turn it off; for anyone else it shows on and locked, with the reason. It never changes what they send.
    // Built here (meet.html is on a size ratchet) with the page's one checkbox-row markup: .set-row > label.rec-opt, as Hide bots.
    (() => {
      const after = document.getElementById('set-stage-video');
      if (!after || document.getElementById('set-xv-in')) return;
      const row = document.createElement('div'); row.className = 'set-row set-wide'; row.id = 'set-xv-in'; row.dataset.scope = 'device';
      row.innerHTML = '<label class="rec-opt"><input type="checkbox" id="xv-in" role="switch" checked><span><b></b><small id="xv-in-help"></small></span></label>';
      const h = row.querySelector('b'); h.textContent = __G.pure.uiText('setXvIn', 'Block explicit content in video I receive') + ' ';
      const sm = document.createElement('small'); sm.textContent = __G.pure.uiText('setScopeDevice', 'This device only'); sm.setAttribute('data-t', 'setScopeDevice'); h.appendChild(sm);
      after.insertAdjacentElement('afterend', row);
      const cb = row.querySelector('#xv-in');
      cb.onchange = () => { if (!__C.act.xvInSet(!!cb.checked)) cb.checked = true; paintXvIn(); };
    })();
    function paintXvIn() {
      try { paintExplicitOption(); } catch (e) {}
      const cb = document.getElementById('xv-in'), help = document.getElementById('xv-in-help');
      if (!cb) return;
      const permit = !!__C.model.blur.xvSwitches().permit;
      cb.checked = !!__C.model.blur.xvInOn();
      cb.disabled = cb.checked && !permit;
      if (cb.parentNode) cb.parentNode.classList.toggle('is-locked', cb.disabled);
      if (help) help.textContent = permit
        ? __G.pure.uiText('setXvInHelpPaid', 'Checks the video you receive, on this device, and blurs sexually explicit pictures. Your plan lets you turn it off. It changes only what you see: what you send follows the host\u2019s setting.')
        : __G.pure.uiText('setXvInHelp', 'Checks the video you receive, on this device, and blurs sexually explicit pictures. Nothing is sent anywhere. Paid plans can turn this off.');
    }
    document.getElementById('adm-ai-notes').onchange = (e) => { __C.act.moderate('*', 'ain', e.target.value === 'off' || e.target.value === 'ask' ? e.target.value : 'allowed'); paintAiNotesAdmin(); };
    document.getElementById('chatlog').addEventListener('scroll', () => {
      const log = document.getElementById('chatlog');
      if (logNearBottom(log)) paintChatNew(true);
    });
    document.getElementById('chatlog').addEventListener('keydown', (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches || !e.target.matches('.cmsg[data-line]')) return;
      e.preventDefault();
      const id = e.target.getAttribute('data-line');
      toggleLine(id);
      const el = Array.from(document.querySelectorAll('#chatlog .cmsg[data-line]')).find((x) => x.getAttribute('data-line') === id);
      if (el) try { el.focus(); } catch (err) {}
    });
    document.getElementById('chatnew').onclick = () => {
      const log = document.getElementById('chatlog');
      log.scrollTop = log.scrollHeight;
      paintChatNew(true);
    };
    document.getElementById('chatlog').addEventListener('click', (e) => {
      const go = e.target.closest('a[data-follow]');
      if (go && !e.ctrlKey && !e.metaKey && !e.shiftKey && go.pathname === location.pathname) { e.preventDefault(); __C.act.followMeetLink(go.href); return; }   // another page of this site: the browser follows it
      const replyBtn = e.target.closest('[data-reply]');
      if (replyBtn) {
        const id = replyBtn.getAttribute('data-reply');
        const src = id ? __C.model.chat.lines().get(id) : null;
        if (!src) return;
        pendingReply = { id: String(src.id).slice(0, 80), by: String(src.by || '').slice(0, GifOS.link.NAME_MAX), text: String(src.text || '').slice(0, 160) };
        paintReply();
        const inp = document.getElementById('chat-in');
        if (inp && inp.focus) inp.focus();
        return;
      }
      const rOpen = e.target.closest('[data-react-open]');
      if (rOpen) {
        const id = rOpen.getAttribute('data-react-open');
        reactOpen = reactOpen === id ? null : id;
        renderChat();
        return;
      }
      const rTap = e.target.closest('[data-react-pick], [data-react-chip]');
      if (rTap) {
        const id = rTap.getAttribute('data-react-id');
        const em = rTap.getAttribute('data-react-pick') || rTap.getAttribute('data-react-chip');
        if (!id || !__C.model.chat.lines().has(id)) return;
        if (!__C.model.chat.viewerMayReact()) return;
        const per = __C.model.chat.reacts().get(id);
        const on = !(per && per.get(em) && per.get(em).has(__C.model.me.myId()));
        reactOpen = null;
        lineOpen = null;
        __C.act.reactLine(id, em, on);
        renderChat();
        return;
      }
      const ownDel = e.target.closest('[data-own-del]');
      if (ownDel) {
        const id = ownDel.getAttribute('data-own-del');
        const src = id ? __C.model.chat.lines().get(id) : null;
        if (!src || src.byId !== __C.model.me.myId()) return;
        if (__C.act.deleteOwnLine(id)) renderChat();
        return;
      }
      const b = e.target.closest('[data-cdel]');
      if (!b) {
        // A tap on the words (not a link) shows or hides that line's buttons.
        const line = e.target.closest('.cmsg[data-line]');
        if (line && !e.target.closest('a, button')) toggleLine(line.getAttribute('data-line'));
        return;
      }
      const id = b.getAttribute('data-cdel');
      if (!__C.model.door.amAdmin() || __C.model.chat.tombs().has(id)) return;
      __C.act.hostDeleteLine(id).then((ok) => { if (ok) renderChat(); });
    });
    function renderFiles() {
      const wrap = document.getElementById('cfiles');
      const el = document.getElementById('cfilelist');
      // Files are only allowed in a PASSWORD-PROTECTED meeting. The attach
      // button says so. An empty list does not sit between the messages and Send.
      const fs = Array.from(__C.model.room.files().values()).sort((a, b) => a.at - b.at);
      if (!fs.length) { wrap.hidden = true; el.innerHTML = ''; return; }
      wrap.hidden = false;
      el.innerHTML = fs.map((f) => {
        const mine = (f.byId && f.byId === __C.model.me.myId()) || (!f.byId && f.by === __C.model.me.myName());
        // The button follows the receive rule (fdelAllowed): an open room takes
        // anyone's unpin (attributed); an admin room takes the owner's or an admin's.
        const unpin = (!__C.model.door.hasAdminRoom() || __C.model.door.amAdmin() || mine) ? '<button class="row-del" data-del="' + __G.std.escapeHtml(f.id) + '" title="Unpin for everyone">' + __C.model.consts.DEL_ICON() + '</button>' : '';
        return '<div class="cfile" data-f="' + __G.std.escapeHtml(f.id) + '"><span class="nm">' + __G.std.escapeHtml(f.name) + '</span><small>' + fmtSize(f.size) + ' · ' + __G.std.escapeHtml(f.by || '?') + '</small>'
          + (f.xg === 'blocked' ? '<small class="xg-blurred">' + __G.std.escapeHtml(__C.model.room.blurredWord()) + '</small>'
            : (f.xg === 'wait' || f.xg === 'error') ? '<small>' + (f.xg === 'wait' ? 'checking…' : 'held') + '</small>'
            : f.bytes ? '<button data-dl="' + __G.std.escapeHtml(f.id) + '">⬇</button>' : '<small>receiving…</small>')
          + unpin + '</div>';
      }).join('');
    }
    document.getElementById('cfilelist').addEventListener('click', (e) => {
      const dl = e.target.dataset.dl, del = e.target.dataset.del;
      if (dl) {
        const f = __C.model.room.files().get(dl); if (!f || !f.bytes) return;
        const careNo = GifOS.care ? GifOS.care.allow('export', 'file') : null;   // CARE: only roles that save
        if (careNo) return __C.act.say(careNo);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([f.bytes], { type: 'application/octet-stream' })   /* a peer's file is saved, never rendered here: the name carries its kind */);
        a.download = f.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } else if (del) {
        const f = __C.model.room.files().get(del);
        if (!f) return;
        const mine = (f.byId && f.byId === __C.model.me.myId()) || (!f.byId && f.by === __C.model.me.myName());
        if (__C.model.door.hasAdminRoom() && !(__C.model.door.amAdmin() || mine)) return; // the same rule as the button and fdelAllowed
        // An admin room's delete is a signed order, same as cdel (the meeting signs it). The owner
        // of the pin may still unpin their own file without being an admin;
        // receivers accept that only when the frame author is the file's byId.
        __C.act.unpinFile(del).then((ok) => { if (ok) renderFiles(); });
      }
    });
    (function () {
      const row = document.getElementById('emojirow');
      const btn = document.getElementById('cemoji');
      const inp = document.getElementById('chat-in');
      if (!row || !btn || !inp) return;
      let caret = { start: 0, end: 0 };
      const remember = () => {
        caret = {
          start: inp.selectionStart == null ? inp.value.length : inp.selectionStart,
          end: inp.selectionEnd == null ? inp.value.length : inp.selectionEnd,
        };
      };
      inp.addEventListener('input', remember);
      inp.addEventListener('keyup', remember);
      inp.addEventListener('mouseup', remember);
      inp.addEventListener('select', remember);
      inp.addEventListener('focusout', remember);
      btn.onclick = () => {
        const open = row.hidden;
        row.hidden = !open;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      row.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b || inp.disabled) return;
        const emoji = b.getAttribute('data-emoji');
        if (!emoji) return;
        const start = Math.max(0, Math.min(caret.start, inp.value.length));
        const end = Math.max(start, Math.min(caret.end, inp.value.length));
        inp.value = inp.value.slice(0, start) + emoji + inp.value.slice(end);
        const pos = start + emoji.length;
        caret = { start: pos, end: pos };
        inp.focus();
        try { inp.setSelectionRange(pos, pos); } catch (err) {}
      });
    })();
    yield 1979;
    document.getElementById('chatform').addEventListener('submit', (e) => {
      e.preventDefault();
      if (__C.model.chat.off() && !__C.model.door.amAdmin()) { __C.act.say(__G.pure.uiText('stTheHostHasTurnedChat', 'The host has turned chat off.')); return; }
      const inp = document.getElementById('chat-in');
      const text = inp.value.trim();
      if (!text) return;
      const prayBtn = document.getElementById('pray');
      const m = { id: __G.pure.uid('m'), by: __C.model.me.myName(), byId: __C.model.me.myId(), at: Date.now(), text };
      if (__C.model.chat.prayOn() && prayBtn && prayBtn.getAttribute('aria-pressed') === 'true') m.prayer = 1;
      if (pendingReply) m.reply = { id: pendingReply.id, by: pendingReply.by, text: pendingReply.text };
      if (!__C.act.postChat(m)) return;   // slow mode already holds as many lines as it keeps: this one stays in the box
      inp.value = '';
      // A search would hide the line you just sent.
      const q = document.getElementById('chatq');
      if (q) q.value = '';
      pendingReply = null;
      paintReply();
      paintMentions();
      renderChat();
    });
    document.getElementById('chatreply-x').onclick = () => {
      pendingReply = null;
      paintReply();
    };
    (function () {
      const inp = document.getElementById('chat-in');
      const box = document.getElementById('chatmentions');
      if (!inp || !box) return;
      const refresh = () => paintMentions();
      inp.addEventListener('input', refresh);
      inp.addEventListener('keyup', refresh);
      inp.addEventListener('click', refresh);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b || inp.disabled) return;
        const name = b.textContent || '';
        const caret = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
        const tok = mentionToken(inp.value, caret);
        if (!tok || !name) return;
        inp.value = inp.value.slice(0, tok.start) + '@' + name + ' ' + inp.value.slice(caret);
        const pos = tok.start + name.length + 2;
        try { inp.focus(); inp.setSelectionRange(pos, pos); } catch (err) {}
        paintMentions();
      });
    })();
    document.getElementById('cattach').onclick = () => {
      if (!__C.model.chat.mayPinFiles()) { __C.act.say(__C.model.door.hasAdminRoom() ? 'Guests cannot send files in this room.' : 'Files are not allowed in this meeting.'); return; }
      __C.act.say(__G.pure.uiText('p2pUploadWarn', 'Sexually explicit and illegal images are blocked. Sharing illegal images is a crime.'), 9000);   // UPLOADIP: the truth, as the picker opens
      document.getElementById('cfile-in').click();
    };
    document.getElementById('cfile-in').addEventListener('change', (e) => {
      if (!__C.model.chat.mayPinFiles()) { __C.act.say(__G.pure.uiText('stFilesAreNotAllowedHere', 'Files are not allowed here.')); e.target.value = ''; return; }
      for (const file of e.target.files) {
        if (file.size > __C.model.consts.MAX_FILE()) { __C.act.say(file.name + ' is over the 25 MB pin limit.'); continue; }
        const reader = new FileReader();
        reader.onload = async () => {
          const f = { id: __G.pure.uid('f'), name: file.name, size: file.size, mime: file.type, by: __C.model.me.myName(), byId: __C.model.me.myId(), at: Date.now(), bytes: new Uint8Array(reader.result) };
          // UPLOADGUARD (sender side): a picture or video goes through the on-device explicit check before it leaves.
          const held = __C.model.room.fileGuard(f);
          if (held) {
            const why = await held;
            if (why) { __C.act.say(why); return; }
          }
          __C.act.fileAdd(f);
          renderFiles();
        };
        reader.readAsArrayBuffer(file);
      }
      e.target.value = '';
    });
    function paintChatCount() {
      const n = chatBtn.querySelector('.chatcount');
      // The badge rides the dock button; in More (a phone) the count is #chatbadge.
      const docked = !!(chatBtn.parentElement && chatBtn.parentElement.classList.contains('bar'));
      if (n) {
        if (__C.model.chat.unread() > 0 && docked) { n.hidden = false; n.textContent = __C.model.chat.unread() > 9 ? '9+' : String(__C.model.chat.unread()); }
        else { n.hidden = true; n.textContent = ''; }
      }
      chatBtn.setAttribute('aria-label', __C.model.chat.unread() ? 'Chat, ' + __C.model.chat.unread() + ' new' : 'Chat');
    }
    const prayBtn = document.getElementById('pray');
    if (prayBtn) prayBtn.onclick = () => {
      const on = prayBtn.getAttribute('aria-pressed') !== 'true';
      prayBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      paintChatGate();
    };
    // aria-expanded follows the panel, however it opened or closed.
    chatBtn.setAttribute('aria-controls', 'chatpanel');
    new MutationObserver(() => {
      chatBtn.setAttribute('aria-expanded', chatPanelOpen() ? 'true' : 'false');
      document.body.classList.toggle('chatside', chatPanelOpen());
      if (window.__gifosDock) window.__gifosDock.place();
      // The header's right end moved with the panel: Fit and the hand line follow it.
      try { placeHandq(); } catch (e) {}
    }).observe(chatPanel, { attributes: true, attributeFilter: ['class'] });
    // A log the reader keeps at its newest line stays there when it changes size (the panel docking as a sheet or a
    // column, the keyboard, a turn of the phone). A reader who scrolled up keeps their place.
    if (window.ResizeObserver) {
      try {
        const keep = new ResizeObserver((entries) => {
          let pinned = false;
          for (const en of entries) { const lg = en.target; if (lg._atNewest !== false) { lg.scrollTop = lg.scrollHeight; if (lg.id === 'chatlog') pinned = true; } }
          if (pinned) paintChatNew(true);
        });
        for (const id of ['chatlog', 'trlog']) {
          const lg = document.getElementById(id);
          if (!lg) continue;
          keep.observe(lg);
          lg.addEventListener('scroll', () => { lg._atNewest = logNearBottom(lg); }, { passive: true });
        }
      } catch (e) {}
    }
    chatBtn.setAttribute('aria-expanded', chatPanelOpen() ? 'true' : 'false');
    chatBtn.onclick = () => {
      __C.act.surface({ panel: chatPanel.classList.toggle('open') ? 'chat' : null });   // the chat button: open clears unread, as before
      try { paintChatBtn(); } catch (e) {}
      // renderChat skips while the transcript tab is shown, and the transcript
      // is not painted while the panel is closed: paint the tab that shows.
      if (chatPanel.classList.contains('open')) {
        // the core zeroed unread on the chatOpen fact
        paintChatCount(); if (transcriptShown()) renderTranscript(); else renderChat(); renderFiles();
        // Opening the panel shows the newest lines: nothing is unread once it is open.
        const toNewest = () => { for (const id of ['chatlog', 'trlog']) { const lg = document.getElementById(id); if (lg) lg.scrollTop = lg.scrollHeight; } paintChatNew(true); };
        toNewest(); requestAnimationFrame(toNewest); // again once the opened panel has its height
        try { mentionAlert = null; paintChatBadge(); } catch (e) {}
        try { paintChatBtn(); } catch (e) {}
        // The More sheet floats above the chat (the dock's stacking context).
        // Leave it open and the conversation is hidden behind a grid of buttons.
        // Fold the sheet without rewriting the saved preference.
        const barEl = document.querySelector('.bar');
        const toggle = document.getElementById('bartoggle');
        if (barEl && toggle && !barEl.classList.contains('collapsed')) {
          barEl.classList.add('collapsed');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-label', __G.pure.uiText('more', 'More'));
          toggle.title = __G.pure.uiText('more', 'More');
          const word = toggle.querySelector('.docklab');
          if (word) word.textContent = __G.pure.uiText('more', 'More');
        }
      }
    };
    // ✕ closes like Escape does: the dock refits and the keyboard lands back on Chat.
    document.getElementById('chatclose').onclick = () => closeChatToButton();
    // Closing the chat refits the dock first: beside the open chat Chat may
    // sit in More (placeDock), and focus on a hidden button is dropped.
    function closeChatToButton() {
      chatPanel.classList.remove('open'); __C.act.surface({ panel: null });
      document.body.classList.remove('chatside');
      if (window.__gifosDock) window.__gifosDock.place();
      try { paintChatBtn(); } catch (e) {}
      try { chatBtn.focus(); } catch (err) {}
    }
    document.getElementById('chatbadge').onclick = () => { if (chatBtn) chatBtn.click(); };
    document.getElementById('chatpreview').onclick = () => { if (chatBtn) chatBtn.click(); };
    yield 1997;

    // ---- questions: ask, vote, and the host shows one on the picture --------
    // A hundred people watching can't all raise a hand, and chat buries the
    // question everybody wants asked. Anyone asks; everyone votes; the most
    // votes sit on top; the host (the room's admin) puts one on every
    // viewer's picture with a signed order, so nobody else can.
    const qaPanel = document.getElementById('qa');
    const qaBtn = document.getElementById('qabtn');
    yield 2004;
    function placeQaBand() {
      const band = document.getElementById('bc-q');
      if (!band || band.hidden) return;
      // Under the chip, above the dock and the captions, and around
      // Fit (wherever it sits on this phone): the text wraps beside Fit, and
      // at large type on a small phone it steps down to 18px to fit.
      const rectOf = (sel) => {
        const el = document.querySelector(sel);
        if (!el || el.hidden || !el.getClientRects().length) return null;
        const r = el.getBoundingClientRect();
        return r.width && r.height ? r : null;
      };
      let top = 12;
      for (const sel of ['.topchip', '#livebadge', '#bc-link']) { const r = rectOf(sel); if (r && r.top < innerHeight / 2) top = Math.max(top, Math.ceil(r.bottom) + 8); }
      let floor = innerHeight; // the dock's own top, not --dock-clear: that lags a type-size change by a frame
      for (const sel of ['.bar', '#bc-cap-txt', '#bc-cap-btn']) { const r = rectOf(sel); if (r && r.top > top) floor = Math.min(floor, r.top); }
      floor -= 8;
      const fit = rectOf('#fitbtn');
      const pad = document.getElementById('bc-q-pad'), gap = document.getElementById('bc-q-fit'), txt = document.getElementById('bc-q-txt');
      band.style.top = top + 'px';
      band.style.removeProperty('--qfs'); txt.style.maxHeight = '';
      pad.style.height = gap.style.height = gap.style.width = '0px';
      const wrapFit = () => {
        if (!fit) return;
        const b = band.getBoundingClientRect();
        if (fit.left >= b.right || fit.right <= b.left || fit.top >= b.bottom || fit.bottom <= b.top) return;
        const inTop = b.top + parseFloat(getComputedStyle(band).paddingTop);
        pad.style.height = Math.max(0, Math.floor(fit.top - inTop) - 4) + 'px';
        gap.style.height = Math.ceil(fit.bottom - Math.max(fit.top, inTop) + 8) + 'px';
        gap.style.width = Math.ceil(b.right - fit.left + 8 - parseFloat(getComputedStyle(band).paddingRight)) + 'px';
      };
      wrapFit();
      for (const fs of ['22px', '20px', '18px']) {
        if (band.getBoundingClientRect().bottom <= floor) break;
        band.style.setProperty('--qfs', fs);
        pad.style.height = gap.style.height = gap.style.width = '0px';
        wrapFit();
      }
      const over = band.getBoundingClientRect().bottom - floor;
      if (over > 0) txt.style.maxHeight = Math.max(24, txt.getBoundingClientRect().height - over) + 'px';
      // Cut short (or capped at five lines): the words fade out, and a tap
      // opens Questions, where the whole question reads.
      band.classList.toggle('clip', txt.scrollHeight > txt.clientHeight + 1);
    }
    function paintQaBand() {
      const band = document.getElementById('bc-q');
      if (!band) return;
      const qid = __C.model.chat.qaShownId(), m = qid && __C.model.chat.lines().get(qid);
      if (!m || !m.q || !__C.model.room.BROADCAST()) { band.hidden = true; return; }
      document.getElementById('bc-q-by').textContent = m.by + ' asks';
      document.getElementById('bc-q-txt').textContent = m.text;
      band.hidden = false;
      placeQaBand();
    }
    yield 2007;
    if (window.ResizeObserver) {
      try {
        const ro = new ResizeObserver(() => { try { placeQaBand(); } catch (e) {} });
        for (const sel of ['.topchip', '#fitbtn', '.bar']) { const el = document.querySelector(sel); if (el) ro.observe(el); }
      } catch (e) {}
    }
    function renderQa() {
      const n = __C.model.chat.qaList().length;
      if (qaBtn) qaBtn.textContent = n ? 'Questions (' + n + ')' : 'Questions';
      if (!qaPanel || qaPanel.hidden) return;
      const list = document.getElementById('qa-list');
      const shown = __C.model.chat.qaShownId();
      const qs = __C.model.chat.qaList();
      list.innerHTML = qs.length ? qs.map((q) => {
        const on = q.id === shown;
        return '<div class="qrow' + (on ? ' shown' : '') + '" data-q="' + __G.std.escapeHtml(q.id) + '">'
          + '<button type="button" class="qvote" aria-pressed="' + (q.mine ? 'true' : 'false') + '" aria-label="Vote for this question, ' + q.votes + ' votes" title="Vote this up">▲ <span>' + q.votes + '</span></button>'
          + '<div class="qbody"><p>' + __G.std.escapeHtml(q.text) + '</p><small>' + __G.std.escapeHtml(q.by) + (on ? ' · on the picture' : '') + '</small></div>'
          + (__C.model.door.amAdmin() ? '<button type="button" class="qshow" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + (on ? 'Take it off the picture' : 'Put it on every viewer\'s picture') + '">' + (on ? 'Hide' : 'Show') + '</button>'
            + '<button type="button" class="row-del qdel" title="Remove this question for everyone">' + __C.model.consts.DEL_ICON() + '</button>' : '')
          + '</div>';
      }).join('') : '<p class="qempty">No questions yet. Ask one below, and vote up the ones you want answered.</p>';
    }
    yield 2010;
    function qaOpen(open) {
      if (!qaPanel) return;
      qaPanel.hidden = !open;
      if (open) {
        const bar = document.querySelector('.bar');
        if (bar && !bar.classList.contains('collapsed')) { const t = document.getElementById('bartoggle'); if (t) t.click(); }
        chatPanel.classList.remove('open'); __C.act.surface({ panel: null });
        renderQa();
      }
    }
    if (qaBtn) qaBtn.onclick = () => qaOpen(qaPanel.hidden);
    document.getElementById('bc-q').onclick = () => qaOpen(true);
    document.getElementById('qa-close').onclick = () => qaOpen(false);
    document.getElementById('qa-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('qa-in');
      const text = inp.value.trim().slice(0, 280);
      if (!text) return;
      __C.act.qaSend({ id: __G.pure.uid('m'), by: __C.model.me.myName(), byId: __C.model.me.myId(), at: Date.now(), text, q: 1 });
      inp.value = '';
    });
    document.getElementById('qa-list').addEventListener('click', (e) => {
      const row = e.target.closest('.qrow'); if (!row) return;
      const qid = row.getAttribute('data-q');
      if (e.target.closest('.qvote')) {
        const q = __C.model.chat.qaList().find((x) => x.id === qid); if (!q) return;
        const v = { id: __G.pure.uid('m'), by: __C.model.me.myName(), byId: __C.model.me.myId(), at: Date.now(), text: '', qv: qid };
        if (q.mine) v.qx = 1;
        __C.act.qaSend(v);
      } else if (e.target.closest('.qshow') && __C.model.door.amAdmin()) {
        const next = __C.model.chat.qaShownId() === qid ? '' : qid;
        __C.act.qaShow(next);
      } else if (e.target.closest('.qdel') && __C.model.door.amAdmin() && !__C.model.chat.tombs().has(qid)) {
        __C.act.hostDeleteLine(qid);
      }
    });
    yield 2078;

    // ========== STADIUM MEDIA (docs/media-plane.md) ============================
    // Bounded-degree media. A seat holds DIRECT links only to seat.linkPeers()
    // (row-mates + up/down + E2), NOT a section mesh. Everything past the row
    // arrives COMPOSITED, never as direct links: the Stage is a composited \u2264C strip; the
    // Stadium is the nested mosaic (product up \u2192 S1 exchange \u2192 fan down). reconcile-
    // Mosaic (below) wires all four channels; the compOf store holds the feed
    // tiles those composites produce.
    const stadiumEl = document.getElementById('stadium');
    const stagefeedEl = document.getElementById('stagefeed');
    yield 2400;
    // The stadium tile (one, keyed 'sd') in the stadium strip: the view makes it on the media plane's 'stadium' report
    // (model.media.stadium(): { on, quiet, sid }) and declares its video a sink (paintStadiumBlur: act.sink role stadium,
    // id sd); the plane binds its picture and sound there and lets it go on act.unsink. The mosaic sweep reports every
    // couple of seconds with the same picture. The gallery is laid out again only when the Stadium tile actually changes
    // (it appears, goes, gets a new picture or a new count), so a quiet room does not lay out once a sweep.
    function paintStadiumTile() {
      const m = __C.model.media.stadium() || {};
      let el = stadiumEl.querySelector('[data-row="sd"]');
      const last = paintStadiumTile.last;
      if (!m.on) {
        paintStadiumTile.last = null;
        if (!el) return;
        for (const v of el.querySelectorAll('video')) __C.act.unsink(v);   // the plane lets the picture and its sound go
        el.remove();
        stadiumEl.classList.toggle('on', !!stadiumEl.querySelector('.rowtile')); __C.act.recSourcesChanged();
        try { layout(); } catch (e) {}
        return;
      }
      let changed = !el || !stadiumEl.classList.contains('on');
      if (!el) {
        el = document.createElement('div'); el.className = 'rowtile'; el.dataset.row = 'sd';
        const v = document.createElement('video'); v.muted = true; v.autoplay = true; v.setAttribute('playsinline', '');
        const lb = document.createElement('div'); lb.className = 'rlabel'; lb.textContent = __G.pure.uiText('setStadium', 'The stadium');
        el.appendChild(v); el.appendChild(lb); stadiumEl.appendChild(el);
        try { turnPaint(); } catch (e) {}   // a new strip takes the paused note at once (TURN.11)
      }
      paintStadiumBlur();   // declares the tile's video (the plane binds the picture there) and the gallery's box
      // quiet: its sound plays, and it takes no place on screen (paintRoomView)
      const wasQuiet = el.style.display === 'none';
      if (!!m.quiet !== wasQuiet) { el.style.display = m.quiet ? 'none' : ''; changed = true; }
      stadiumEl.classList.toggle('on', !m.quiet || !!stadiumEl.querySelector('.rowtile:not([data-row="sd"])'));
      const cnt = __C.model.members.count();
      if (!last || last.sid !== m.sid || last.cnt !== cnt) changed = true;
      paintStadiumTile.last = { sid: m.sid, cnt };
      __C.act.recSourcesChanged();
      if (changed) { try { layout(); } catch (e) {} }
    }
    // The Stadium picture (its source tile and the gallery's box) wears the Stadium's receiver blur, repainted every
    // mosaic sweep and gallery pass, so a face that joins it or a rule that changes reaches it within a sweep.
    function paintStadiumBlur() {
      let cols = 1;
      try { cols = Math.max(1, ((__C.model.media.stadium() || {}).cols || 1) | 0); } catch (e) {}
      for (const v of document.querySelectorAll('#stadium [data-row="sd"] video, #stadwhole video')) {
        if (v.style.getPropertyValue('--stad-cols') !== String(cols)) v.style.setProperty('--stad-cols', String(cols));
        __C.act.sink(v, { role: 'stadium', id: v.closest('#stadwhole') ? 'whole' : 'sd', face: { pic: 'stadium' } });
      }
    }
    yield 2511; // sid -> { pk, ver } (one pin per sid and ad key)

    // ---- hand raise: float to the top in the order hands went up --------------
    const handBtn = document.getElementById('hand');
    yield 2513;
    try {
      const handMq = window.matchMedia('(max-width: 700px), (max-height: 500px)');
      if (handMq.addEventListener) handMq.addEventListener('change', () => { try { __C.act.placeViewerHand(); } catch (e) {} });
    } catch (e) {}
    function paintHand() {
      const up = !!__C.model.me.myStatus().hand;
      const docked = handBtn.parentElement && handBtn.parentElement.classList.contains('bar');
      const lab = handBtn.querySelector('.docklab');
      if (docked && lab) {
        // The dock word stays the screen's ("Hand"); up or down is colour, aria-pressed and aria-label.
        handBtn.classList.toggle('on', up);
        handBtn.setAttribute('aria-label', up ? 'Lower hand' : 'Raise hand');
        handBtn.setAttribute('aria-pressed', up ? 'true' : 'false');
      } else {
        handBtn.classList.toggle('off', up);
        handBtn.textContent = up ? 'Lower hand' : 'Hand';
      }
      // A broadcast viewer's hand asks the host for the stage (confirmed design).
      let ask = false;
      try { ask = __C.model.room.BROADCAST() && __C.model.bc.bcRole() === 'viewer'; } catch (e) { ask = false; }
      if (ask) handBtn.title = 'Ask the host to invite you on stage';
      else if (!up) handBtn.title = 'Raise your hand — raised hands float to the top';
      const rh = document.getElementById('react-hand');
      if (rh) {
        rh.textContent = '✋';
        rh.setAttribute('aria-label', __C.model.me.myStatus().hand ? 'Lower hand' : 'Raise hand');
        rh.classList.toggle('on', !!__C.model.me.myStatus().hand);
        rh.setAttribute('aria-pressed', __C.model.me.myStatus().hand ? 'true' : 'false');
      }
    }
    handBtn.onclick = () => {
      __C.act.raiseHand(!__C.model.me.myStatus().hand);
    };
    yield 2519;

    // ---- the stage: step up / step down (docs/media-plane.md, Channel St) ------
    // Open room: anyone, while seats remain — attributed, like everything.
    // Admin room: admins + grantees (the same grant that gates apps). Stepping
    // down is everyone's right, always. The button only VOICES the rule; the
    // enforcement lives in every receiver's stageIds() filter.
    const stageBtn = document.getElementById('stagebtn');
    function paintStage() {
      const claimed = !!__C.model.me.myStatus().stg;
      const seated = claimed && __C.model.stage.ids().includes(__C.model.me.myId());
      const on = (__C.model.room.BROADCAST()) ? claimed : seated;
      stageBtn.classList.toggle('on', on);
      const hostHere = (__C.model.room.BROADCAST()) && ((__C.model.bc.bcHostStored()) || __C.model.door.amAdmin());
      // Stage keeps the slot barPlan gave it and the word dockLabelSet gave
      // it. A seat change only colours it, re-labels it for a screen reader,
      // and grays it when it cannot be used (Nathan 2026-11-09).
      const dockedNow = stageBtn.parentElement && stageBtn.parentElement.classList.contains('bar');
      const mayStage = !!(!__C.model.door.hasAdminRoom() || __C.model.door.amAdmin() || hostHere || (__C.model.door.modOf(__C.model.me.myId()).app && __C.model.door.modOf(__C.model.me.myId()).app.on) || __C.model.stage.stageGrantLive(__C.model.me.myId()) || __C.model.me.myStatus().stg);
      if (dockedNow) {
        stageBtn.setAttribute('aria-label', on ? 'Step off the stage' : 'Step on the stage');
        stageBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        stageBtn.title = on ? 'Step off the stage. The room stops seeing you.' : 'Step onto the stage. The room sees and hears you.';
        stageBtn.style.display = '';
        if (typeof idleDock === 'function') idleDock(stageBtn, mayStage ? '' : 'Only the host and the people they invite can step on the stage.');
      } else {
        stageBtn.textContent = phoneLayout() ? (on ? 'Step off stage' : 'Step on stage') : (on ? 'Step down' : 'Stage');
        stageBtn.style.display = mayStage ? '' : 'none';
      }
      if (typeof paintStagePlate === 'function') paintStagePlate();
      __C.act.stale('air');
      // Broadcast roles own the seat class. Meet still marks a stage grant
      // the old way; a broadcast viewer must not inherit it.
      if (__C.model.room.BROADCAST()) {
        paintBroadcastRole();
        if (__C.model.bc.bcRole() === 'viewer') __C.act.stale('bcSeat');
        try { paintBroadcastSeats(); } catch (e) {}
      } else document.body.classList.toggle('stage-granted', __C.model.stage.mayStep());
      try { paintWatchingSeat(); } catch (e) {}
      try { paintBarIdle(); } catch (e) {}
    }
    yield 2527;
    stageBtn.onclick = () => {
      if (__C.model.bc.bcWatchingViewer()) return;
      if (__C.model.me.myStatus().stg) {
        __C.act.stepDown();   // the core remembers a declined vote-up and leaves the Stage
        return;
      }
      if (!__C.model.stage.mayStep()) { __C.act.sayState('stageNotAllowed'); return; }
      if (__C.model.stage.ids().length >= __C.model.consts.SCALE().C) { __C.act.sayState('stageFull', { n: __C.model.consts.SCALE().C }); return; }
      __C.act.setStage(true);
    };
    yield 2530;
    const shareBtn = document.getElementById('sharebtn');
    function paintShare() {
      if (!shareBtn) return;
      const on = !!__C.model.me.myStatus().scr, can = !!(__C.model.media.share() || {}).can;   // can: this browser captures a screen (the plane's report)
      shareBtn.classList.toggle('on', on);
      // The word is the screen's (dockLabelSet); sharing shows in colour, aria-label and title.
      const sharingLabel = on ? 'Stop sharing' : 'Share screen';
      shareBtn.setAttribute('aria-label', sharingLabel);
      shareBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      shareBtn.title = (__C.model.room.BROADCAST())
        ? (on ? 'You are sharing your screen on the stage. Tap to stop.' : 'Show the stage a window, a tab, or your desktop.')
        : (on
          ? __G.pure.uiText('shareTipOn', 'You are sharing your screen with the meeting — tap to stop')
          : __G.pure.uiText('shareTip', 'Show the whole room a window, a tab or your desktop. (To share a GifOS app, use Run app — everyone runs it themselves.)'));
      // FEATURE DETECTION, NEVER A UA CHECK (the preflight's rule). Where the
      // browser has no getDisplayMedia the control is hidden (STEERING 2105).
      // A greyed button whose only explanation was a clipped banner read as
      // broken. Where capture exists, Share screen stays in the first group.
      shareBtn.classList.remove('dim');
      // On the dock Share is never hidden: when it cannot be used it is
      // grayed in place and the tooltip says why (Nathan 2026-11-09). In
      // More it stays out of the way for a browser or a role that cannot share.
      const shareDocked = !!(shareBtn.parentElement && shareBtn.parentElement.classList && shareBtn.parentElement.classList.contains('bar'));
      const shareRoleOff = !!(__C.model.room.BROADCAST() && __C.model.bc.bcRole() !== 'host');
      let shareWhy = '';
      if (!can) shareWhy = __G.pure.uiText('shareNoGdm', 'This browser cannot share a screen.');
      else if (document.body.classList.contains('app-room')) shareWhy = 'Screen share is off while an app has the room.';
      else if (shareRoleOff) shareWhy = 'Only the host shares to the stage.';
      else if (!on && !__C.model.share.mayShareScreen(__C.model.me.myId())) shareWhy = __G.pure.uiText('shareNotAllowed', 'The host has not allowed you to share yet.');
      // Several people may share at once (Nathan 2026-11-11): each screen is a
      // tab of the content area. Only a full stage stops one more.
      else if (!on && !__C.model.me.myStatus().stg && __C.model.stage.ids().length >= __C.model.consts.SCALE().C) shareWhy = __G.pure.uiText('shareStageFull', 'The stage is full. Someone has to step down first.');
      shareBtn.style.display = (!shareDocked && (!can || shareRoleOff)) ? 'none' : '';
      if (typeof idleDock === 'function') idleDock(shareBtn, shareDocked ? shareWhy : '');
      // A screen on the Stage wants height. This does not rebuild the layout —
      // it lets the strip grow the way the broadcast skin already does.
      document.body.classList.toggle('screen-on', __C.model.share.screenSharers().length > 0);
      // A broadcast viewer has no share button until an admin allows them.
      document.body.classList.toggle('share-granted', __C.model.share.mayShareScreen(__C.model.me.myId()));
    }
    yield 2545;
    // THE SHARE AS THE PLANE REPORTED IT (model.media.share, on changed('media.share')): the Share again prompt each time
    // the plane offers it (a share that did not come back after a reload) and gone when it is not asked any more; when a
    // share stops, a tile window still offering Stop sharing is refreshed (dropStaleShareWin).
    function paintShareState() {
      const f = __C.model.media.share() || {}, back = document.getElementById('reshare-back');
      if ((f.asked | 0) > (paintShareState.seen | 0)) {
        paintShareState.seen = f.asked | 0;
        if (back && back.classList) back.classList.add('show');
        __C.act.sayState('shareStopped');
      } else if (!f.ask && back && back.classList) back.classList.remove('show');
      if (!!f.on !== !!paintShareState.on) { paintShareState.on = !!f.on; if (f.on) foldBarForShare(); else dropStaleShareWin(); }
    }
    // The More sheet is how the share started. Leaving it up paints a grid over the slide the room is looking at. Fold it
    // without rewriting the saved preference: Stop sharing is on the slide, and the thumbnail chip is the other way out.
    function foldBarForShare() {
      const barEl = document.querySelector('.bar');
      const toggle = document.getElementById('bartoggle');
      if (barEl && toggle && !barEl.classList.contains('collapsed')) {
        barEl.classList.add('collapsed');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', __G.pure.uiText('more', 'More'));
        toggle.title = __G.pure.uiText('more', 'More');
        const word = toggle.querySelector('.dockword');
        if (word) word.textContent = __G.pure.uiText('more', 'More');
      }
    }
    yield 2554;
    if (shareBtn) shareBtn.onclick = () => {
      if (__C.model.room.BROADCAST() && __C.model.bc.bcRole() !== 'host') return;
      if (__C.model.me.myStatus().scr) { __C.act.share(false); return; }
      if (!(__C.model.media.share() || {}).can) {
        const app = document.getElementById('appbtn');
        if (app) app.click();
        return;
      }
      // One click on the dock opens the browser's own picker. The explanatory
      // sheet is not on this path. Run app stays in More.
      __C.act.share(true);
    };
    // The self-tile's chip is the always-visible stop (see updateTile). One
    // delegated listener, because the chips are re-rendered from a string on
    // every repaint and per-element handlers would be re-bound forever.
    document.addEventListener('click', (e) => {
      const t = e.target && e.target.closest && e.target.closest('.stopshare');
      if (t) { e.preventDefault(); __C.act.share(false); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const t = document.activeElement;
      if (t && t.classList && t.classList.contains('stopshare')) { e.preventDefault(); __C.act.share(false); }
    });
    // ---- REBROADCAST (Q77) ----------------------------------------------
    // No mid-service catch-up, and nobody pulls a file off a phone (Q76).
    // The host plays the last service, or any video, INTO the stage feed: a
    // source swap like a screen share (sentVideoTrack, mySelfStream), so it
    // rides the same fan-out down the relay tree as the live picture and the
    // host's upload does not grow with the audience. Viewers see whatever is
    // playing now, marked Prerecorded, with nothing to seek or save.
    //
    // One <video> feeds both tracks, so they stay together. Its own capture
    // carries picture and sound where the browser has one: measured on
    // Chromium, its sound lands with the picture, while the same sound sent
    // through Web Audio arrived ~90 ms late. Without a capture (Safari) a
    // canvas draws the picture and Web Audio takes the sound. The tracks are made once at start
    // and kept until Stop: a new track mints a new stage stream id and
    // re-ships down every relayer (see selfShipMemo). Pause holds the same
    // tracks; the picture just stops changing.
    const rbBtn = document.getElementById('rbbtn');
    function rbFmt(sec) {
      const t = Math.max(0, Math.floor(sec || 0));
      const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60;
      return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
    }
    function rbTitle(name) {
      const t = String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\s_]+/g, ' ').trim();
      return (t || 'Video').slice(0, 48);
    }
    yield 2569;
    function paintRbNow() {
      const r = __C.model.room.rbNow();
      const t = document.getElementById('rb-now-txt');
      if (!r || !t) return;
      const len = isFinite(r.vid.duration) ? ' / ' + rbFmt(r.vid.duration) : '';
      const line = 'Prerecorded · ' + r.title + ' · ' + (r.starting ? 'starting…' : rbFmt(r.vid.currentTime) + len);
      if (t.textContent !== line) t.textContent = line;
      const pb = document.getElementById('rb-pause');
      const w = (r.vid.paused && !r.starting) ? 'Resume' : 'Pause';
      if (pb && pb.textContent !== w) pb.textContent = w;
      // the film queued to play after this one: the button names it (choosing again replaces it)
      const nt = document.getElementById('rb-next-txt');
      const nw = r.next ? 'Next: ' + r.next.title : 'Next video';
      if (nt && nt.textContent !== nw) nt.textContent = nw;
      // No blur pick on this bar: a rebroadcast is its own ask to be clear (Nathan 2026-12-07), like a screen share; the
      // room's rules and the explicit-content checks still gate it (blurHold).
    }
    function paintRb() {
      document.body.classList.toggle('rb-on', !!__C.model.room.rbNow());
      let bar = document.getElementById('rb-now');
      if (!__C.model.room.rbNow()) { if (bar) bar.remove(); }
      else if (!bar) {
        bar = document.createElement('div');
        bar.id = 'rb-now';
        bar.setAttribute('role', 'region');
        bar.setAttribute('aria-label', 'Rebroadcast');
        bar.innerHTML = '<p id="rb-now-txt"></p><button type="button" id="rb-pause">Pause</button><label id="rb-next-btn"><span id="rb-next-txt">Next video</span><input type="file" id="rb-next" accept="video/*"></label><button type="button" id="rb-stop">Stop</button>';
        document.body.appendChild(bar);
        bar.querySelector('#rb-pause').onclick = () => __C.act.rbToggle();
        bar.querySelector('#rb-stop').onclick = () => __C.act.rbStop();
        // The next video: it plays when this one ends, with no gap (the rebroadcast goes on; see the plane's rbStart).
        const nf = bar.querySelector('#rb-next');
        nf.onchange = () => { const f = nf.files && nf.files[0]; nf.value = ''; if (f) __C.act.rebroadcast({ blob: f, title: rbTitle(f.name), next: true }); };
        // The host's rebroadcast controls are a popover of the dock, placed from where the bar is (and again when their
        // own size changes): the floating bar never sits on Pause or Stop.
        if (window.ResizeObserver) new ResizeObserver(() => { try { placeDockPopovers(); } catch (e) {} }).observe(bar);
      }
      paintRbNow();
      try { paintLiveBadge(); } catch (e) {}
    }
    // The host's choice: the service that just ended, or a file.
    function openRbSheet() {
      if (__C.model.room.rbNow()) return;
      const old = document.getElementById('rb-sheet');
      if (old) old.remove();
      const bg = document.createElement('div');
      bg.id = 'rb-sheet';
      bg.className = 'rb-sheet';
      bg.setAttribute('role', 'dialog');
      bg.setAttribute('aria-modal', 'true');
      bg.setAttribute('aria-label', 'Rebroadcast');
      bg.innerHTML = '<div class="rb-card"><p class="rb-title">Rebroadcast</p>' +
        '<p class="rb-why">Plays a video into the broadcast for everyone watching. Viewers see Prerecorded and can’t skip or save it.</p>' +
        (__C.model.room.bcLastService() ? '<button type="button" id="rb-last">Last ' + __G.pure.rbNoun() + '</button>' : '') +
        '<label id="rb-file-btn">Choose a video<input type="file" id="rb-file" accept="video/*"></label>' +
        '<button type="button" id="rb-cancel">Cancel</button></div>';
      document.body.appendChild(bg);
      const close = () => bg.remove();
      bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
      bg.querySelector('#rb-cancel').onclick = close;
      const last = bg.querySelector('#rb-last');
      if (last) last.onclick = () => { close(); __C.act.rebroadcast({ blob: __C.model.room.bcLastService().blob, title: 'Last ' + __G.pure.rbNoun(), last: true }); };
      const file = bg.querySelector('#rb-file');
      file.onchange = () => {
        const f = file.files && file.files[0];
        if (!f) return;
        close();
        __C.act.rebroadcast({ blob: f, title: rbTitle(f.name) });
      };
    }
    if (rbBtn) rbBtn.onclick = () => {
      const bt = document.getElementById('bartoggle');
      if (bt && bt.getAttribute('aria-expanded') === 'true') bt.click();
      if (__C.model.room.rbNow()) { __C.act.rbStop(); return; }
      openRbSheet();
    };
    // THE SHEET THAT PREFERS THE APP PIN. It is not a nag screen: it is the
    // one moment where the person can still be told that the thing they are
    // about to do the expensive way has a better way, before a picker opens.
    // It always names Run app; when an app is ALREADY running in this room it
    // says so first, by name, because then the answer is simply "you already
    // have it".
    function openShareSheet() {
      const modal = document.getElementById('share-modal');
      const note = document.getElementById('share-appnote');
      const running = __C.model.apps.findSharedApp();
      const runnable = __C.model.apps.canIRunApp();
      note.className = running ? 'share-note running' : 'share-note';
      note.innerHTML = running
        ? '<b>🧩 ' + __G.std.escapeHtml(running.name || __G.pure.uiText('anApp', 'An app')) + __G.pure.uiText('shareRunning', ' is already running in this meeting.</b> Everyone here runs it on their own device and stays in sync — you do <b>not</b> need to share your screen to show it.')
        : __G.pure.uiText('shareAppNote', '<b>🧩 Sharing a GifOS app? Use “Run app” instead.</b> A pinned app runs on everyone’s own device off a small shared data stream — crisp, interactive, readable on a phone. A screen share is a <i>video of your window</i>: one-way, one resolution, and much heavier to send.');
      const go = document.getElementById('share-runapp');
      go.style.display = (runnable && !__C.model.apps.ROOM().appPinned) ? '' : 'none';
      go.textContent = running ? __G.pure.uiText('showMeApp', 'Show me the app') : __G.pure.uiText('runAppInstead', 'Run app instead');
      // THE REFUSAL LIVES IN THE SHEET. A guest who may not share used to get
      // the picker button, then a 4s grey line in the bar — which she missed,
      // twice, while the sheet had already closed. The sheet itself now says
      // no, says who can fix it, and does not offer a picker that will refuse.
      const blocked = !__C.model.me.myStatus().scr && !__C.model.share.mayShareScreen(__C.model.me.myId());
      document.getElementById('share-go').style.display = blocked ? 'none' : '';
      document.getElementById('share-denied').style.display = blocked ? '' : 'none';
      // From a key, focus goes back to Share, or to More when Share sits
      // folded under it (a viewer's, or a dock squeezed beside the chat).
      const shareShown = shareBtn && shareBtn.getClientRects().length;
      shareSheetOpener = (document.activeElement && document.activeElement !== document.body) ? document.activeElement
        : (shareShown ? shareBtn : (document.getElementById('bartoggle') || shareBtn));
      modal.style.display = 'flex';
      const focusEl = document.getElementById(shareSheetFocusId(blocked));
      if (focusEl && focusEl.focus) { try { focusEl.focus(); } catch (e) {} }
    }
    let shareSheetOpener = null;
    function shareSheetFocusId(blocked) { return blocked ? 'share-cancel' : 'share-go'; }
    function closeShareSheet() {
      const modal = document.getElementById('share-modal');
      if (!modal || modal.style.display === 'none') return;
      modal.style.display = 'none';
      const back = shareSheetOpener;
      shareSheetOpener = null;
      if (back && back.focus) { try { back.focus(); } catch (e) {} }
    }
    (function wireShareSheet() {
      const modal = document.getElementById('share-modal');
      if (!modal) return;
      document.getElementById('share-cancel').onclick = () => { closeShareSheet(); };
      document.getElementById('share-go').onclick = () => { closeShareSheet(); __C.act.share(true); };
      const again = document.getElementById('reshare-go');
      if (again) again.onclick = () => { __C.act.shareAgain(); };   // the plane ends its recover wait; its report hides the prompt
      document.getElementById('share-runapp').onclick = () => {
        closeShareSheet();
        const want = __C.model.apps.findSharedApp();
        if (want && __C.model.apps.appHiddenSid() === want.s) { if (__C.act.appShow() === false) __C.act.say(__G.pure.uiText('appBlockedRun', '🧩 You blocked this app on this device.')); return; }
        if (want) { __C.act.say('🧩 ' + (want.name || 'The app') + ' is running here — it is on your screen already.'); return; }
        openAppPicker();
      };
      modal.addEventListener('click', (e) => { if (e.target === modal) closeShareSheet(); });
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (modal.style.display === 'none') return;
        e.preventDefault();
        e.stopPropagation();
        closeShareSheet();
      }, true);
    })();
    yield 2657;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') __G.debugLogOut(); });
    function paintDebugLog() {
      const sw = document.getElementById('dbglog-on'), st = document.getElementById('dbglog-state');
      const sz = document.getElementById('dbglog-size'), ex = document.getElementById('dbglog-export');
      const grp = document.getElementById('set-g-debug');
      if (!__C.model.net.DLOG()) { if (grp) grp.hidden = true; return; }
      let saved = ''; try { saved = __C.model.net.DLOG().readSetting(localStorage); } catch (e) {}
      const rec = !!(__C.model.net.dlogRec() && __C.model.net.dlogRec().live());
      if (sw) sw.checked = rec || saved === 'on';
      if (st) st.textContent = rec ? (saved === 'on' ? __G.pure.uiText('setDbgRec', 'Recording on this page.') : __G.pure.uiText('setDbgUrl', 'Recording on this page, because its link turned debug on.'))
        : (saved === 'on' ? __G.pure.uiText('setDbgNext', 'Recording starts the next time a meeting page opens.') : '');
      const s = __C.model.net.dlogStoreGet();
      if (!s) { if (sz) sz.textContent = ''; return; }
      s.bytes().then((b) => {
        if (sz) sz.textContent = __G.pure.uiText('setDbgSize', 'Debug log: {size}').split('{size}').join(__C.model.net.DLOG().fmtSize(b));
        if (ex) ex.disabled = !(b > 0);
        const cl = document.getElementById('dbglog-clear'); if (cl) cl.disabled = !(b > 0);
      }).catch(() => { if (sz) sz.textContent = __G.pure.uiText('setDbgSize', 'Debug log: {size}').split('{size}').join('?'); });
    }
    {
      const sw = document.getElementById('dbglog-on');
      if (sw) sw.addEventListener('change', () => {
        if (!__C.model.net.DLOG()) return;
        if (sw.checked) { __C.model.net.DLOG().saveSetting(localStorage, true); __C.act.dlogRecStart(); if (__C.model.net.dlogRec()) __C.model.net.dlogRec().flush(true); }
        else { __C.model.net.DLOG().turnOff(window); if (__C.model.net.dlogRec()) { __C.model.net.dlogRec().flush(true); __C.model.net.dlogRec().stop(); } }
        paintDebugLog();
      });
      const ex = document.getElementById('dbglog-export');
      if (ex) ex.addEventListener('click', async () => {
        const s = __C.model.net.dlogStoreGet(); if (!s || !__C.model.net.DLOG()) return;
        const st = document.getElementById('dbglog-state');
        ex.disabled = true;
        try {
          if (__C.model.net.dlogRec() && __C.model.net.dlogRec().live()) await __C.model.net.dlogRec().flush(true);
          let ver = ''; try { ver = String(window.GIFOS_VERSION || 'edge') + ' build ' + String(window.GIFOS_BUILD || 0); } catch (e) {}
          const out = await __C.model.net.DLOG().exportBlob(s, { ver: ver, ua: navigator.userAgent });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(out.blob);
          a.download = __C.model.net.DLOG().fileName(Date.now()) + (out.gzip ? '.gz' : '');
          a.style.display = 'none';
          document.body.appendChild(a); a.click();
          // release the file's memory once the browser has taken the download
          setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 60000);
        } catch (e) { if (st) st.textContent = __G.pure.uiText('setDbgExportFail', 'Could not export the debug log.'); }
        ex.disabled = false;
        paintDebugLog();
      });
      const cl = document.getElementById('dbglog-clear'), cf = document.getElementById('dbglog-confirm');
      const ask = (on) => { if (cf) cf.hidden = !on; if (cl) cl.hidden = !!on; };
      if (cl) cl.addEventListener('click', () => ask(true));
      const no = document.getElementById('dbglog-clear-no'); if (no) no.addEventListener('click', () => ask(false));
      const yes = document.getElementById('dbglog-clear-yes');
      if (yes) yes.addEventListener('click', async () => {
        ask(false);
        const s = __C.model.net.dlogStoreGet(); if (s) { try { await s.clear(); } catch (e) {} }
        paintDebugLog();
      });
      // ---- Settings > Saved files: encrypted saving. js/gifos-atrest.js holds the keys and the format; this paints the
      // group, the switch and hands picked files over. A seal an organization's credential requires keeps the switch on.
      const AR = GifOS.atRest, bots = document.getElementById('set-g-bots');
      if (AR && bots && !document.getElementById('set-g-files')) {
        const T = (k, d) => __G.pure.uiText(k, d);
        const grp = document.createElement('section');
        grp.className = 'set-group'; grp.id = 'set-g-files';
        grp.innerHTML = '<h4></h4><div class="set-row set-wide" data-scope="device"><label class="rec-opt"><input type="checkbox" id="atrest-on" role="switch"><span><b></b><small></small></span></label><p class="set-help" id="atrest-state" role="status"></p></div>'
          + '<div class="set-row" data-scope="device"><b class="atr-open"></b><div class="set-ctl"><input id="atrest-file" type="file" accept=".gifosseal"><p class="set-help"><label><span class="atr-keyl"></span> <input id="atrest-key" type="file" accept=".jwk,application/json"></label></p><p class="set-help" id="atrest-open-state" role="status"></p><button type="button" id="atrest-rescue" hidden></button></div></div>';
        const dev = ' <small class="set-scope">' + __G.std.escapeHtml(T('setScopeDevice', 'This device only')) + '</small>';
        grp.querySelector('h4').textContent = T('setGroupFiles', 'Saved files');
        grp.querySelector('label b').innerHTML = __G.std.escapeHtml(T('setAtRest', 'Save recordings and transcripts encrypted')) + dev;
        grp.querySelector('label > span > small').textContent = T('setAtRestHelp', 'Recordings, transcripts, screenshot zips and the list of who was here are saved as encrypted .gifosseal files. A file browser, a backup or anyone who finds the file sees only scrambled bytes. They open here, on a device that holds your Me & My Contacts or your plan or pass file. Keep a copy of that file: without it these files cannot be opened.');
        grp.querySelector('.atr-open').innerHTML = __G.std.escapeHtml(T('setAtRestOpen', 'Open an encrypted file')) + dev;
        grp.querySelector('.atr-keyl').textContent = T('setAtRestKey', 'Organization recovery key (for your organization\u2019s records officer):');
        grp.querySelector('#atrest-file').setAttribute('aria-label', T('setAtRestOpen', 'Open an encrypted file'));
        grp.querySelector('#atrest-key').setAttribute('aria-label', T('setAtRestKeyAl', 'Organization recovery key'));
        bots.parentNode.insertBefore(grp, bots);
        const sw = grp.querySelector('#atrest-on'), st = grp.querySelector('#atrest-state');
        const pick = grp.querySelector('#atrest-file'), keyPick = grp.querySelector('#atrest-key'), ost = grp.querySelector('#atrest-open-state'), rescue = grp.querySelector('#atrest-rescue');
        rescue.textContent = T('setAtRestRescue', 'Open what was saved');
        const paint = () => AR.wanted().then((w) => {
          sw.checked = w.on; sw.disabled = w.required;
          st.textContent = w.required ? T('setAtRestReq', 'Required by your organization: files are encrypted, and your organization\u2019s recovery key can also open them.')
            : w.on ? T('setAtRestOn', 'On: recordings, transcripts and screenshot zips are saved encrypted.') : '';
        }).catch(() => {});
        paint();
        const sb = document.getElementById('setbtn'); if (sb) sb.addEventListener('click', paint);
        sw.addEventListener('change', () => { AR.choose(sw.checked); setTimeout(paint, 60); });
        let recoveryFile = null;
        // partial: the person asked for what a file with no end still holds. Offered only for a file that was cut short, never
        // for a changed one; what it opens names no signer (the signature is at the missing end).
        const openPicked = async (file, key, partial) => {
          if (!file) return;
          rescue.hidden = true;
          ost.textContent = T('setAtRestOpening', 'Opening…');
          try {
            const o = await AR.open(file, { recoveryKey: key || undefined, partial });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(o.blob); a.download = o.name; a.style.display = 'none';
            document.body.appendChild(a); a.click();
            setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 60000);
            ost.textContent = (o.cut ? T('setAtRestRescued', 'Saved as {name}: what was recorded before the file was cut short. The end is missing. That copy is not encrypted.')
              : T('setAtRestOpened', 'Opened and saved as {name}. That copy is not encrypted.')).split('{name}').join(o.name) + (o.signer ? ' ' + T('setAtRestSigned', 'Its signature checks out.') : '');
          } catch (e) {
            const cut = !!e && e.code === 'cut';
            ost.textContent = cut ? T('setAtRestCut', 'The end of this file is missing: it was cut short while it was being saved.')
              : e && e.code === 'nothing' ? T('setAtRestNothing', 'This file was cut short before anything was saved in it.')
              : e && e.message ? e.message : T('setAtRestFail', 'This file could not be opened.');
            if (cut) { rescue.hidden = false; rescue.onclick = () => openPicked(file, key, true); }
          }
        };
        pick.addEventListener('change', () => { const f = pick.files && pick.files[0]; const key = recoveryFile; recoveryFile = null; pick.value = ''; openPicked(f, key); });
        // Break-glass: the organization's recovery key file first, then the sealed file. Only js/gifos-atrest.js reads it.
        keyPick.addEventListener('change', () => {
          recoveryFile = (keyPick.files && keyPick.files[0]) || null; keyPick.value = '';
          if (recoveryFile) { ost.textContent = T('setAtRestPickFile', 'Now pick the encrypted file.'); pick.click(); }
        });
      }
    }
    const setModal = document.getElementById('set-modal');
    document.getElementById('setbtn').onclick = () => {
      paintVq();
      paintDebugLog();
      __C.act.buses(); // refresh which faders show
      const nc = document.getElementById('set-name-cur'); if (nc) nc.textContent = __C.model.me.myName();
      const car = document.getElementById('ccall-row'); if (car) car.style.display = (__C.model.door.hasAdminRoom() && __C.model.door.amAdmin()) ? '' : 'none';
      const ccNote = document.getElementById('ccall-note');
      if (ccNote) ccNote.textContent = __C.model.room.BROADCAST()
        ? 'In a broadcast only this host\u2019s device writes captions. Viewers and stage guests do not.'
        : __G.pure.uiText('ccallNoteDev', 'Hosts only — every device starts writing down the voices it hears. Anyone can tap CC to opt out.');
      paintCcView();   // the host's order button says what is true
      paintXvIn(); __C.act.xvPermitRefresh().then(() => paintXvIn(), () => {});
      setModal.style.display = 'flex';
    };
    const adjustStageBtn = document.getElementById('adjust-stage');
    if (adjustStageBtn) adjustStageBtn.onclick = () => { setModal.style.display = 'none'; openStageAdjust(); };
    // Your name, changeable mid-meeting: a guest who typed the room password
    // into the name box was "Password1" for the whole call with no way out.
    document.getElementById('set-rename').onclick = () => renameFlow(() => {
      const nc = document.getElementById('set-name-cur'); if (nc) nc.textContent = __C.model.me.myName();
      try { __C.act.stale('tiles'); __C.act.sendStatus(); __C.act.pushLeaf(); } catch (e) {}
    });
    function paintMyAvatarPreview() {
      const img = document.getElementById('set-avatar-preview');
      if (!img) return;
      const a = (GifOS.store.identity() || {}).avatar;
      if (a && a.url) { img.src = a.url; img.hidden = false; }
      else { img.removeAttribute('src'); img.hidden = true; }
    }
    yield 2667;
    const avatarFile = document.getElementById('set-avatar-file');
    const avatarErr = document.getElementById('set-avatar-err');
    if (avatarFile) avatarFile.addEventListener('change', () => {
      const f = avatarFile.files && avatarFile.files[0];
      avatarFile.value = '';
      if (!f || !GifOS.avatar) return;
      if (avatarErr) avatarErr.textContent = '';
      GifOS.avatar.prepareFile(f).then((res) => {
        if (!res || !res.ok) { if (avatarErr) avatarErr.textContent = (res && res.error) || 'Choose a GIF, PNG, JPG, or WebP.'; return; }
        GifOS.store.setAvatar({ mime: res.mime, hash: res.hash, b64: res.b64 });
      }).catch(() => { if (avatarErr) avatarErr.textContent = 'Choose a GIF, PNG, JPG, or WebP.'; });
    });
    const avatarRemove = document.getElementById('set-avatar-remove');
    if (avatarRemove) avatarRemove.onclick = () => {
      if (avatarErr) avatarErr.textContent = '';
      GifOS.store.setAvatar(null);
    };
    // Name and picture changes (this page, or the home screen in another tab)
    // repaint locally and go out to peers. setAvatar/setName notify; this does not write back.
    if (GifOS.store.onIdentity) GifOS.store.onIdentity(() => {
      try { paintMyAvatarPreview(); } catch (e) {}
      try { paintLobbyAppear(); } catch (e) {}
      const nc = document.getElementById('set-name-cur'); if (nc) nc.textContent = __C.model.me.myName();
      try { __C.act.stale('tiles'); } catch (e) {}
      try { if (__C.model.me.myId()) { __C.act.sendStatus(); __C.act.pushLeaf(); } } catch (e) {}
      try { for (const p of __C.model.roster.peers().values()) __C.act.sendAvatarTo(p); } catch (e) {}
      try { paintBroadcastIdent(); } catch (e) {}
    });
    document.getElementById('set-close').onclick = () => { setModal.style.display = 'none'; };
    setModal.addEventListener('click', (e) => { if (e.target === setModal) setModal.style.display = 'none'; });
    document.getElementById('vqrow').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-vq]'); if (!b) return;
      __C.act.setVq(b.dataset.vq || '');
    });
    for (const bus of ['stage', 'row', 'stadium']) {
      const inp = document.getElementById('mix-' + bus);
      inp.addEventListener('input', () => __C.act.setMix(bus, Math.max(0, Math.min(1, inp.value / 100)), true));
    }
    // the faders show the core's mix (a song's preset too): a subscriber to changed('mix'), painted at once
    const paintFaders = () => { const m = __C.model.media.mix(); for (const b of ['stage', 'row', 'stadium']) { const i = document.getElementById('mix-' + b); if (i) i.value = Math.round(m[b] * 100); } };
    yield 2695;

    // The Timing pills (in the mix panel): Conversation | Unison | 🎵 Song.
    // Song doubles as the way to LEAD one — singing is loved but rare, so it
    // lives here rather than spending a toolbar seat. Tap it to step onto the
    // stage as the leader (music-grade mic and all); tap again to end the
    // song. While someone else leads, the pill just glows — one leader keeps
    // the timing anchor unambiguous.
    const timingRow = document.getElementById('timingrow');
    const SONG_PILL_TITLE = 'Lead the room in song — steps you onto the stage with a music-grade mic and lines everyone\'s sound up to you; tap again to end (earbuds recommended for singers)';
    function paintTiming() {
      const sing = __C.model.stage.singOn();
      const mine = !!(__C.model.me.myStatus().sing && __C.model.stage.ids().includes(__C.model.me.myId()));
      for (const btn of timingRow.querySelectorAll('button')) {
        btn.classList.toggle('on', sing ? btn.dataset.timing === 'song' : btn.dataset.timing === __C.model.me.timing());
        if (btn.dataset.timing !== 'song') continue;
        const blocked = sing && !mine;
        btn.setAttribute('aria-disabled', blocked ? 'true' : 'false');
        btn.title = blocked
          ? __G.pure.uiText('setSongWait', '{name} is leading; wait for the song to end.').replace('{name}', __C.model.stage.singLeader())
          : __G.pure.uiText('setSongTip', SONG_PILL_TITLE);
      }
    }
    yield 2699;
    timingRow.addEventListener('click', (e) => {
      const t = e.target && e.target.dataset ? e.target.dataset.timing : null;
      if (t === 'song') { __C.act.sing(); paintTiming(); return; }
      if (t !== 'chat' && t !== 'unison') return;
      __C.act.chooseTiming(t);
      paintTiming();
    });
    yield 2747;
    // A line arrives here from the wire ('tr' frame, or a 'hi' replay = backfill)
    // and from this page's own engine (addTranscriptLine). The device that wrote
    // it emits it to the bot; everyone else emits here. A replay is history.
    function emitLiveTranscript(line) {
      if (!line) return;
      // The bot's own voice is not news. Another person's line still is,
      // which is the whole reason a bot listens to takeTr.
      if (__C.model.me.myStatus().bot && (!line.byId || line.byId === __C.model.me.myId())) return;
      if (typeof window !== 'undefined' && typeof window.__gifosMeetEmit === 'function') window.__gifosMeetEmit({ type: 'transcript', line: { by: line.by, byId: line.byId, text: line.text, at: line.at, w: line.w, src: line.src, lang: line.lang || '' } });
    } // this screen's own choice (qa-meet-mobile)
    function showCaption(byId, text, label) {
      if (replayCapNote(byId, text, label)) return;   // a replay is playing: this live line waits for its end
      if (!__C.model.chat.ccShow()) return;
      const bar = document.getElementById('livecap');
      if (bar) {
        let name = label || '';
        try {
          if (!name) { if (byId === __C.model.me.myId()) name = __C.model.me.myName(); else { const p = __C.model.roster.peers().get(byId); name = (p && p.name) || ''; } }
        } catch (e) {}
        bar.textContent = (name ? name + '. ' : '') + String(text || '');
        bar.classList.remove('replay');
        if (bar.dataset) bar.dataset.voice = byId || '';
        if (!bar.onclick) bar.onclick = () => capSourceOpen(bar.dataset.voice);   // a tap: whose captions to show for this person
        bar.classList.add('show');
        bar.scrollTop = 0;
        clearTimeout(bar._hide);
        bar._hide = setTimeout(() => bar.classList.remove('show'), 6000);
      }
      const t = byId === __C.model.me.myId() ? __C.model.me.meTile() : __C.model.roster.peers().get(byId);
      if (!t || !t.cap) return;
      t.cap.textContent = text;
      t.cap.classList.add('show');
      clearTimeout(t.capT);
      t.capT = setTimeout(() => t.cap.classList.remove('show'), 6000);
    }
    function renderTranscript() {
      if (!chatPanelOpen() || !transcriptShown()) return; // rebuilt when the transcript is next shown
      const log = document.getElementById('trlog');
      const lines = __C.model.cc.trBlocks();
      const mine = __C.model.cc.trLang();
      const row = (l) => l.shot ? shotRow(l.shot) : '<div class="trline"><b>' + (typeof avatarChip === 'function' ? (avatarChip(l.byId) || '') : '') + __G.std.escapeHtml(l.by) + '</b>' + __G.std.escapeHtml(__C.model.cc.trNote(l) + l.text) + (l.lang && l.lang !== mine ? ' <small style="color:var(--muted,#8888aa)">' + __G.std.escapeHtml(l.lang) + '</small>' : '') + '</div>';
      const all = shotsInline(lines);
      const html = all.length
        ? all.map(row).join('')
        : '<small data-t="trEmpty" style="color:#667">' + __G.std.escapeHtml(__G.pure.uiText('trEmpty', 'This meeting is being written down. Lines gather here under each speaker\'s name. Anyone here can open this and download it.')) + '</small>';
      paintLog(log, html);
    }
    // SCREEN SHOTS IN THE TRANSCRIPT: this device's own screenshots of the screens it is shown (the media plane takes them,
    // js/core/media/shots.js, by the core's rules: shotsNow, shotShares), placed among the lines at the time each change
    // began. They are this device's alone: never sent, never in another person's transcript. This view paints them
    // (model.media.shots(), repainted on changed('media.shots')) and the "Auto screenshots" box (model.chat.shots().pick,
    // act.shots(on)).
    function shotWords(s) {
      const time = __C.model.chat.when(s.at);
      return s.mine ? __G.pure.uiText('trShotMine', '\u{1F4F7} Your screen, {time}').replace('{time}', time)
        : __G.pure.uiText('trShotOf', '\u{1F4F7} {name}\'s screen, {time}').replace('{name}', s.name || '?').replace('{time}', time);
    }
    function shotWho(s) {
      return s.mine ? __G.pure.uiText('trShotWhoMine', 'Your screen') : __G.pure.uiText('trShotWho', '{name}\'s screen').replace('{name}', s.name || '?');
    }
    function shotRow(s) {
      const w = shotWords(s);
      return '<div class="trline trshot"><b>' + __G.std.escapeHtml(w) + '</b><img data-shot="' + __G.std.escapeHtml(s.id) + '" src="' + __G.std.escapeHtml(s.url) + '" width="' + s.w + '" height="' + s.h + '" alt="' + __G.std.escapeHtml(w) + '" loading="lazy"></div>';
    }
    function shotsInline(lines) {
      let shots = [];
      try { shots = __C.model.media.shots() || []; } catch (e) {}   // a surface without the sampler: lines only
      if (!shots.length) return lines;
      return lines.concat(shots.map((s) => ({ at: s.at, shot: s }))).sort((a, b) => a.at - b.at);
    }
    function shotsRepaint() { if (transcriptShown()) renderTranscript(); }
    yield 2766;
    // THE WARNING CARD and THE SOURCE CHOOSER: one small card over the call, one tap per source.
    // ex: { theirs, ours, by } from capTrust.evidence(v): shown side by side so the person can judge who is right.
    function capCard(id, v, title, note, rows, ex) {
      let c = document.getElementById(id);
      if (!c) {
        c = document.createElement('div'); c.id = id; c.className = 'capcard dlg-box'; c.setAttribute('role', 'dialog');
        document.body.appendChild(c);
      }
      c.dataset.voice = v;
      c.innerHTML = '<div class="capcard-t dlg-head"></div><div class="capcard-body dlg-body"><div class="capcard-n"></div><div class="capcard-ex"></div><div class="capcard-w"></div><div class="capcard-h"></div></div><div class="capcard-b dlg-actions"></div>';
      c.querySelector('.capcard-t').textContent = title;
      c.querySelector('.capcard-w').textContent = __G.pure.uiText('capWhich', 'Which is right?');
      c.querySelector('.capcard-n').textContent = note || '';
      const exEl = c.querySelector('.capcard-ex');
      if (ex && (ex.theirs || ex.ours)) {
        const heardBy = !ex.by || ex.by === __C.model.me.myId() ? __G.pure.uiText('capExMine', 'This device heard') : __G.pure.uiText('capExTheirs', '{name}\'s device heard').replace('{name}', __C.model.cc.capName(ex.by));
        for (const [cls, lab, txt] of [['theirs', __G.pure.uiText('capExSaid', '{name}\'s captions said').replace('{name}', __C.model.cc.capName(v)), ex.theirs], ['ours', heardBy, ex.ours]]) {
          const q = document.createElement('div'); q.className = 'capcard-q capcard-q-' + cls;
          const l = document.createElement('b'); l.textContent = lab;
          const t = document.createElement('span'); t.textContent = '\u201c' + (txt || '\u2026') + '\u201d';
          q.appendChild(l); q.appendChild(t); exEl.appendChild(q);
        }
      }
      c.querySelector('.capcard-h').textContent = __G.pure.uiText('capLater', 'You can change this any time: tap {name}\'s tile or face, then Captions.').replace('{name}', __C.model.cc.capName(v));
      const b = c.querySelector('.capcard-b');
      for (const r of rows) {
        const x = document.createElement('button'); x.type = 'button'; x.textContent = r.t; x.dataset.src = r.src;
        if (r.on) x.setAttribute('aria-pressed', 'true');
        x.onclick = () => { c.hidden = true; __C.act.capPick(v, r.src); };
        b.appendChild(x);
      }
      const done = document.createElement('button'); done.type = 'button'; done.className = 'capcard-x'; done.textContent = __G.pure.uiText('capClose', 'Close');
      done.onclick = () => { c.hidden = true; };
      b.appendChild(done);
      c.hidden = false;
      return c;
    }
    // ONE CARD for a person's captions. The warning (info set: this page just stopped trusting their captions) and the
    // chooser (opened from their tile or the caption bar) are the same card: what was said vs what was heard, what is
    // shown now, and one tap per choice.
    function capSourceOpen(v, info) {
      if (!__C.model.chat.capTrust() || !v || v === __C.model.me.myId()) return;
      const name = __C.model.cc.capName(v), ex = __C.model.chat.capTrust().evidence(v);
      const ear = ex && ex.by && ex.by !== __C.model.me.myId() ? __C.model.cc.capName(ex.by) : (info && info.by && info.by !== 'me' && info.by !== __C.model.me.myId() ? __C.model.cc.capName(info.by) : '');
      let title;
      if (info || __C.model.chat.capTrust().stateOf(v, v) === 'distrusted') {
        title = ear ? __G.pure.uiText('capWarnEarPlain', '{name}\'s captions don\'t match what {ear}\'s device hears. Which should you see?').replace('{name}', name).replace('{ear}', ear)
          : __G.pure.uiText('capWarnPlain', '{name}\'s captions don\'t match what your device hears. Which should you see?').replace('{name}', name);
      } else title = __G.pure.uiText('capSrcTitle', 'Captions for {name}').replace('{name}', name);
      const rows = __C.model.cc.capRows(v);
      if (!info) rows.push({ src: 'flag', t: __G.pure.uiText('capFlag', 'These captions are wrong') });
      if (info) __G.debugLog.clog('captrust warn', String(v).slice(0, 6), info.why, String(__C.model.chat.capTrust().choice(v).show).slice(0, 6));
      const other = document.getElementById(info ? 'capsrc' : 'capwarn'); if (other) other.hidden = true;
      capCard(info ? 'capwarn' : 'capsrc', v, title, __C.model.cc.capNowNote(v), rows, ex);
    }
    // An open card says what the evidence did since the pick, live: it is painted again when that note changes.
    function capCardRefresh() {
      const c = document.getElementById('capsrc');
      if (!c || c.hidden || !c.dataset.voice || !__C.model.chat.capTrust()) return;
      const n = c.querySelector('.capcard-n'), v = c.dataset.voice, now = __C.model.cc.capNowNote(v);
      if (n && n.textContent !== now) capSourceOpen(v);
    }
    yield 2774;
    (function wireCcLang() {
      const sel = document.getElementById('cclang'); if (!sel) return;
      let saved = ''; try { saved = localStorage.getItem(__C.model.consts.CC_LANG_KEY()) || ''; } catch (e) {}
      sel.innerHTML = __C.model.consts.CC_LANGS().map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('');
      if (saved && !__C.model.consts.CC_LANGS().some(([v]) => v === saved)) sel.insertAdjacentHTML('beforeend', '<option value="' + __G.std.escapeHtml(saved) + '">' + __G.std.escapeHtml(saved) + '</option>');
      sel.value = saved;
      sel.onchange = () => ccLangSet(sel.value);
    })();
    // Settings > Captions language, picked there or by the speaker's suggestion (one path): the engine restarts in it,
    // the room is told.
    function ccLangSet(v) {
      v = String(v || '');
      const sel = document.getElementById('cclang');
      if (sel && sel.value !== v) {
        if (v && !__C.model.consts.CC_LANGS().some(([x]) => x === v)) sel.insertAdjacentHTML('beforeend', '<option value="' + __G.std.escapeHtml(v) + '">' + __G.std.escapeHtml(v) + '</option>');
        sel.value = v;
      }
      __C.act.cc({ lang: v });   // stored, and the engine restarts in it
      __C.act.capPublish();
      __C.act.say(__G.pure.uiText('stCaptionsNowListenFor', 'Captions now listen for {lang}.').replace('{lang}', __C.model.cc.ccLangLabel()));
      try { capLangAsk(); } catch (e) {}
    }
    yield 2792;
    function capLangAsk() {
      if (!__C.model.chat.capLang()) return;
      const s = __C.model.chat.capLang().suggestion();
      let c = document.getElementById('caplang');
      if (c && !c.hidden) { if (!s || s.lang !== c.dataset.lang) c.hidden = true; return; }   // asking already, or no longer true
      if (!s) return;
      const heard = __C.model.cc.capLangName(s.lang), mine = __C.model.cc.capLangName(__C.model.cc.capLangMine());
      if (!c) { c = document.createElement('div'); c.id = 'caplang'; c.className = 'capcard dlg-box'; c.setAttribute('role', 'dialog'); document.body.appendChild(c); }
      c.dataset.lang = s.lang;
      c.innerHTML = '<div class="capcard-t dlg-head"></div><div class="capcard-body dlg-body"><div class="capcard-h"></div></div><div class="capcard-b dlg-actions"></div>';
      c.querySelector('.capcard-t').textContent = __G.pure.uiText('capLangAsk', 'Others hear you speaking {heard}, but your captions listen for {mine}. Switch your captions to {heard}?').split('{heard}').join(heard).split('{mine}').join(mine);
      c.querySelector('.capcard-h').textContent = __G.pure.uiText('capLangLater', 'You can change this any time: Settings, then Captions language.');
      const b = c.querySelector('.capcard-b');
      const btn = (src, t, fn) => { const x = document.createElement('button'); x.type = 'button'; x.dataset.src = src; x.textContent = t; x.onclick = () => { c.hidden = true; fn(); }; b.appendChild(x); };
      btn('switch', __G.pure.uiText('capLangSwitch', 'Switch to {heard}').split('{heard}').join(heard), () => { __G.debugLog.clog('caplang switch', s.lang); ccLangSet(__C.model.cc.capLangTag(s.lang)); });
      btn('keep', __G.pure.uiText('capLangKeep', 'Keep {mine}').split('{mine}').join(mine), () => { __G.debugLog.clog('caplang keep', s.lang); __C.model.chat.capLang().keep(s.lang); });
      c.hidden = false;
      __G.debugLog.clog('caplang ask', s.lang, s.n, s.need, __G.pure.trLangOf(__C.model.cc.capLangMine()));
    }
    yield 2794;
    function paintCcLocal() {
      const el = document.getElementById('cclocal-st'); if (!el) return;
      const blocked = __C.model.cc.ccLocalBlocked();
      let t;
      if (blocked) t = '⚠ ' + blocked;
      else if (__C.model.chat.ccLocal().state === 'ready') t = '✅ ' + __G.pure.uiText('setCcLocalReady', 'Ready. The speech model is on this phone.');
      else if (__C.model.chat.ccLocal().state === 'loading' && __C.model.chat.ccLocal().phase === 'queued') t = __C.model.chat.ccLocal().why === 'link' ? __G.pure.uiText('setCcLocalWaitLink', 'Waiting for a faster connection: the {mb} MB speech model downloads once the call has room for it.').replace('{mb}', String(__G.pure.ccMB(__C.model.chat.ccLocal().total))) : __G.pure.uiText('setCcLocalWaitSound', 'Waiting for the call’s sound to settle, then the speech model downloads.');
      else if (__C.model.chat.ccLocal().state === 'loading') t = __C.model.chat.ccLocal().cached ? __G.pure.uiText('setCcLocalStarting', 'Starting the speech model…') : __G.pure.uiText('setCcLocalLoading', 'Downloading the speech model: {pct}% of {mb} MB, once.').replace('{pct}', String(__C.model.chat.ccLocal().total ? Math.floor(100 * __C.model.chat.ccLocal().loaded / __C.model.chat.ccLocal().total) : 0)).replace('{mb}', String(__G.pure.ccMB(__C.model.chat.ccLocal().total)));
      else t = __G.pure.uiText('setCcLocalIdle', 'The speech model downloads once from ' + GifOS.env.host + ' the first time your microphone is on, and stays on this phone.');
      if (el.textContent !== t) el.textContent = t;
    }
    yield 2878;
    function paintPhoneCaptions() {
      const row = document.querySelector('input[name="ccengine"][value="browser"]');
      const lab = row && row.closest('label'); if (!lab) return;
      const b = lab.querySelector('b'), sm = lab.querySelector('small');
      if (b) { b.removeAttribute('data-t'); b.textContent = __G.pure.uiText('setCcPhone', 'On this phone'); }
      if (sm) { sm.removeAttribute('data-t'); sm.textContent = __G.pure.uiText('setCcPhoneHelp', 'Captions are made on this phone. No voice is ever sent to any server: only the caption text goes to the meeting. The first time a language is used, the phone may download its speech model once.'); }
      for (const id of ['ccwhisper-st', 'ccwhisper-weak', 'ccwhisper', 'cctranslate-row', 'cctranslate-no', 'cctranslate-need', 'ccears-row']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
      const w = document.querySelector('input[name="ccengine"][value="whisper"]'), wl = w && w.closest('label'); if (wl) wl.style.display = 'none';
    }
    function paintCcState() {
      // The Meet app's own on-device engine first (GifosNative), then the browser's on-phone model (CC_ON_PHONE).
      const lrow = document.getElementById('cclocal-row'), erow = document.getElementById('ccengine-row');
      const ccLocalShown = __C.model.consts.CC_ON_PHONE() && !__C.model.cc.cap('phone');
      if (lrow) lrow.style.display = ccLocalShown ? '' : 'none';
      if (erow) erow.style.display = ccLocalShown ? 'none' : '';
      if (__C.model.cc.cap('phone')) { const r = document.querySelector('input[name="ccengine"][value="browser"]'); if (r) r.checked = true; paintPhoneCaptions(); return; }
      if (__C.model.consts.CC_ON_PHONE()) { __C.model.chat.ccLocalQ().paint(); return; }
      const radios = Array.from(document.querySelectorAll('input[name="ccengine"]')); if (!radios.length) return;
      const box = document.getElementById('ccwhisper'), state = document.getElementById('ccwhisper-state');
      const on = __C.model.cc.engine() === 'whisper';
      for (const r of radios) r.checked = (r.value === 'whisper') === on;
      box.style.display = on ? '' : 'none';
      // A weak device: the Whisper row is not selectable; a plain warning and
      // an explicit "use it anyway" stand in for it.
      const allowed = __C.model.cc.allowed();
      for (const r of radios) if (r.value === 'whisper') r.disabled = !allowed;
      paintTrEnBox();
      { const ce = document.getElementById('ccears'), cr = document.getElementById('ccears-row'); if (ce) { const ok = __C.model.cc.supported(); ce.disabled = !ok; ce.checked = ok && __C.model.cc.pref('ears') === '1'; if (cr) cr.style.opacity = ok ? '' : '.5'; } }
      wspPaintSafe();
      const weak = document.getElementById('ccwhisper-weak');
      if (weak) {
        if (allowed) { weak.style.display = 'none'; weak.innerHTML = ''; }
        else {
          weak.style.display = '';
          const where = __C.model.cc.cap('weak') === 'phone' ? __G.pure.uiText('setCcWeakPhone', 'a phone') : __C.model.cc.cap('weak') === 'cores' ? __G.pure.uiText('setCcWeakCores', 'a device with this few processor cores') : __G.pure.uiText('setCcWeakMem', 'a device with this little memory');
          weak.innerHTML = '<span style="color:#ffd23c">⚠ ' + __G.pure.uiText('setCcWeak', 'Not offered on {where}.').replace('{where}', where)
            + '</span> ' + __G.pure.uiText('setCcWeakWhy', 'Whisper runs on the processor: it slows the call for you and everyone you talk to, and it drains the battery. Browser captions stay instant.')
            + ' <button id="ccwhisper-anyway" class="seg" style="border:1px solid #ffd23c;border-radius:.4rem">' + __G.pure.uiText('setCcAnyway', 'Use Whisper anyway') + '</button>';
          document.getElementById('ccwhisper-anyway').onclick = () => {
            __C.act.say(__G.pure.uiText('stWhisperIsOnByYour', 'Whisper is on by your choice. If the call gets slow, pick Browser captions in Settings → Captions; Whisper also steps back by itself.'), 12000);
            __C.act.cc({ anyway: true, engine: 'whisper' });
            paintCcState();
          };
        }
      }
      if (!on) return;
      const a = !!(__G.providers && __G.providers.assigned('stt')) ? GifOS.providers.assigned('stt') : null;
      if (a) {
        state.innerHTML = '✅ ' + __G.pure.uiText('setCcReady', 'Ready:') + ' <b>' + __G.std.escapeHtml(a.appName || 'your speech-to-text app') + '</b> ' + __G.pure.uiText('setCcReadyTail', 'answers on this device.')
          + (__C.model.consts.IS_MOBILE() ? ' <span style="color:#ffd23c">' + __G.pure.uiText('setCcPhoneSlow', 'On a phone a sentence can take 5 to 10 seconds to appear, and it uses battery.') + '</span>' : '');
        return;
      }
      // A failed install offers Retry on the status line above; one button, not two.
      const cc = __C.model.media.cc() || {};   // the media plane's caption state (planMeasured 'cc')
      const failed = !cc.installing && !!cc.err;
      state.innerHTML = __G.pure.uiText('setCcNeed', 'Needs the <b>Offline Captions (Whisper)</b> app — 13 MB, once per computer; the model itself downloads once from ' + GifOS.env.host + ' the first time captions run, and stays on this device.')
        + (failed ? ' ' : ' <button id="ccwhisper-install" class="seg" style="border:1px solid var(--accent,#7b5cff);border-radius:.4rem;color:#fff;background:var(--accent,#7b5cff)"' + (cc.installing ? ' disabled' : '') + '>' + __G.pure.uiText('setCcInstall', 'Install it now') + '</button> ')
        + '<span id="ccwhisper-prog">' + (cc.installing ? __G.std.escapeHtml(cc.note || '') : '') + '</span> <a href="/store#app=' + (cc.app || 'offline-stt-whisper') + '" target="_blank" rel="noopener" style="color:var(--accent2,#ff5caa);font-size:.8rem">' + __G.pure.uiText('setCcStore', 'or from the App Store') + '</a>';
      const ib = document.getElementById('ccwhisper-install');
      if (ib) ib.onclick = () => { __C.act.ccInstall().catch(() => {}); paintCcState(); };
      __C.act.ccLook();
    }
    // Translate everything to English: greyed, with the reason, where this
    // browser cannot run Whisper; otherwise it shows the saved choice.
    function paintTrEnBox() {
      const tr = document.getElementById('cctranslate'), no = document.getElementById('cctranslate-no'), row = document.getElementById('cctranslate-row');
      if (!tr) return;
      const ok = __C.model.cc.supported();
      tr.disabled = !ok;
      tr.checked = ok && __C.model.cc.pref('translate') === '1';
      if (row) row.style.opacity = ok ? '' : '.5';
      if (no) no.style.display = ok ? 'none' : '';
      // Whisper can run here but is not installed: the box stays live (ticking
      // it picks Whisper) and says that nothing is translated until it is.
      const need = document.getElementById('cctranslate-need');
      if (need) need.style.display = ok && !!!(__G.providers && __G.providers.assigned('stt')) ? '' : 'none';
    }
    yield 2885;
    function wspStateText(s) {
      if (s.k === 'unsupported') return __G.pure.uiText('wspStUnsupported', 'Whisper: not supported on this browser');
      if (s.k === 'installing') return __G.pure.uiText('wspStInstalling', 'Whisper: installing…') + (s.frac != null ? ' (' + Math.round(s.frac * 100) + '%)' : '');
      if (s.k === 'downloading') return s.frac != null ? __G.pure.uiText('wspStDownloading', 'Whisper: downloading model ({n}%)').replace('{n}', Math.round(s.frac * 100)) : __G.pure.uiText('wspStLoading', 'Whisper: downloading model…');
      if (s.k === 'ready') return __G.pure.uiText('wspStReady', 'Whisper: ready');
      if (s.k === 'failed') return (s.at === 'install' ? __G.pure.uiText('wspStInstallFailed', 'Whisper: install failed: {why}') : __G.pure.uiText('wspStStopped', 'Whisper stopped: {why}')).replace('{why}', s.why);
      return __G.pure.uiText('wspStMissing', 'Whisper not installed');
    }
    yield 2887;
    const wspWorking = (k) => k === 'ready' || k === 'downloading';
    let wspStSig = '', ccStSig = '';   // ccStSig: what the Settings panel last painted (paintCcState follows the caption state on change)
    function paintWspStatus() {
      const chosen = __C.model.cc.chosen();
      const cc = __C.model.media.cc() || {};   // the media plane's caption state (planMeasured 'cc')
      const s = chosen ? (cc.wsp || { k: '' }) : { k: '' };
      const run = chosen && !wspWorking(s.k) ? (cc.run || '') : '';
      const label = chosen ? wspStateText(s) : '';
      const retry = s.k === 'failed';
      const sig = [s.k, label, run, chosen && s.k === 'installing' ? cc.note || '' : ''].join('|');
      if (sig === wspStSig) return;
      wspStSig = sig;
      const el = document.getElementById('ccwhisper-st');
      if (el) {
        el.style.display = chosen ? '' : 'none';
        el.dataset.st = s.k;
        const now = run === 'browser' ? __G.pure.uiText('wspRunBrowser', 'Browser captions are running now.') : run === 'none' ? __G.pure.uiText('wspRunNone', 'No captions are running from this device.') : '';
        el.innerHTML = chosen ? '<b>' + __G.std.escapeHtml(label) + '</b>'
          + (retry ? ' <button id="ccwhisper-retry" class="seg" style="border:1px solid #ffd23c;border-radius:.4rem">' + __G.std.escapeHtml(__G.pure.uiText('wspRetry', 'Retry')) + '</button>' : '')
          + (s.k === 'installing' && cc.note ? ' <small>' + __G.std.escapeHtml(cc.note) + '</small>' : '')
          + (now ? ' ' + __G.std.escapeHtml(now) : '') : '';
        const rb = document.getElementById('ccwhisper-retry'); if (rb) rb.onclick = () => __C.act.ccRetry();
      }
      // The meeting's own place: the captions mark in the header. It shows only
      // while this page sends or receives captions (paintTxMark), so this adds
      // to it and never shows it by itself.
      const tx = document.getElementById('txwsp');
      if (tx) {
        tx.dataset.st = s.k;
        tx.textContent = chosen ? ' · ' + label + (run === 'browser' ? __G.pure.uiText('wspRunBrowserShort', ', browser captions on') : run === 'none' ? __G.pure.uiText('wspRunNoneShort', ', no captions from you') : '') : '';
      }
    }
    // The page boots in steps, and the captions engines it reads are declared
    // further down: until they exist the status waits for the next tick.
    function wspPaintSafe() {
      try { paintWspStatus(); return true; } catch (e) { if (e instanceof ReferenceError) return false; throw e; }
    }
    yield 2892;
    // THE WAY BACK, only while Whisper is chosen and NOT working (not
    // installed, failed, not supported here); never while it is ready or
    // loading its model. It says the fact first, hides itself after
    // WSP_CHIP_MS, comes back only when the state changes to another bad one,
    // and once closed with ✕ stays closed for this meeting.
    const WSP_CHIP_MS = GifOS.timings.WSP_CHIP_MS;
    const wspChip = { k: '', at: 0, gone: false };
    const wspChipRoom = () => { try { return GifOS.link.read(location.pathname, '', location.hash).room || '-'; } catch (e) { return '-'; } };
    function wspChipGone() {
      if (wspChip.gone) return true;
      try { if (sessionStorage.getItem('gifos_wsp_chip_gone') === wspChipRoom()) wspChip.gone = true; } catch (e) {}
      return wspChip.gone;
    }
    function paintWspChip() {
      const chip = document.getElementById('ccwsp-off'); if (!chip) return;
      if (__C.model.consts.CC_ON_PHONE()) { if (chip.style.display !== 'none') chip.style.display = 'none'; return; }
      if (!wspPaintSafe()) return;
      let show = false;
      // The way back is for a device that would run Whisper and does not. Where the browser's captions are what this device
      // runs already (a weak non-Android phone that stored Whisper: the guard keeps the engine on the browser; or the
      // browser's captions are writing now), "Use browser captions" offers what is so, and the chip only covered the
      // person's way (coordinator 2026-12-09, SHAREFIX2). Settings -> Captions says it in words (paintWspStatus).
      const browserHas = __C.model.cc.engine() !== 'whisper' || ((__C.model.media.cc() || {}).run === 'browser');
      if (!browserHas && __C.model.me.myId() && __C.model.cc.chosen() && (__C.model.cc.capSend() || __C.model.cc.trWrites()) && !wspChipGone()) {
        const k = ((__C.model.media.cc() || {}).wsp || {}).k;
        if (k === 'missing' || k === 'failed' || k === 'unsupported') {
          if (wspChip.k !== k) { wspChip.k = k; wspChip.at = Date.now(); }
          show = Date.now() - wspChip.at < WSP_CHIP_MS;
        } else wspChip.k = '';
      }
      const want = show ? '' : 'none';
      if (chip.style.display !== want) chip.style.display = want;
    }
    yield 2900;
    (function wireCcEngine() {
      const radios = Array.from(document.querySelectorAll('input[name="ccengine"]')); if (!radios.length) return;
      const tr = document.getElementById('cctranslate'), words = document.getElementById('ccwords');
      words.value = __C.model.cc.pref('words');
      // Only Whisper translates: ticking the box picks Whisper as the engine
      // (one tap, the same as picking it above). Unticking leaves the engine.
      tr.onchange = () => {
        if (tr.checked && !__C.model.cc.supported()) { paintTrEnBox(); return; }
        const wr = radios.find((r) => r.value === 'whisper');
        const pick = tr.checked && __C.model.cc.engine() !== 'whisper' && wr;
        if (pick) { wr.checked = true; if (__C.model.consts.IS_MOBILE()) __C.act.say(__G.pure.uiText('stOnAPhoneWhisperRuns', 'On a phone, Whisper runs on the processor: a sentence can take 5 to 10 seconds to appear, and it uses battery. Browser captions stay instant.'), 12000); }
        __C.act.cc(pick ? { translate: tr.checked, engine: 'whisper' } : { translate: tr.checked });   // ticking it picks Whisper, one tap
        paintCcState();
      };
      // Whisper checks other people's captions only when this box is ticked (a person who picked Browser captions never gets it by itself).
      const ears = document.getElementById('ccears');
      if (ears) ears.onchange = () => {
        __C.act.cc({ ears: ears.checked });
        paintCcState();
      };
      words.onchange = () => __C.act.cc({ words: words.value });
      wireTranscriptControls();
      for (const r of radios) r.onchange = () => {
        if (!r.checked) return;
        if (r.value === 'whisper' && !__C.model.cc.allowed()) { paintCcState(); return; } // only the explicit override turns it on here
        if (r.value === 'whisper' && __C.model.consts.IS_MOBILE()) __C.act.say(__G.pure.uiText('stOnAPhoneWhisperRuns', 'On a phone, Whisper runs on the processor: a sentence can take 5 to 10 seconds to appear, and it uses battery. Browser captions stay instant.'), 12000);
        // Picking Browser is the way back while a model is loading or answering: the capture stops and the provider unloads,
        // same as the meeting chip. A deliberate re-pick of Whisper retries a stalled one and forgets why it last stopped.
        __C.act.cc({ engine: r.value === 'whisper' ? 'whisper' : 'browser' });
        paintCcState();
      };
      paintCcState();
      document.getElementById('setbtn').addEventListener('click', () => { paintCcState(); paintTranscriptControls(); });
      document.getElementById('ccwsp-use').onclick = () => { __C.act.cc({ engine: 'browser', say: __G.pure.uiText('stBrowserCaptionsOnWhisperOff', 'Browser captions are on. Whisper is off on this device.') }); paintWspChip(); };
      document.getElementById('ccwsp-x').onclick = () => {
        wspChip.gone = true;
        try { sessionStorage.setItem('gifos_wsp_chip_gone', wspChipRoom()); } catch (e) {}
        paintWspChip();
      };
      // The quiet seed of the Whisper app runs in the media plane (it is an install).
    })();
    yield 2908;
    function paintTxMark() {
      const el = document.getElementById('txmark'); if (!el) return;
      const why = __C.model.cc.txMarkWhy();
      const words = why === 'sending' ? __G.pure.uiText('sendingCaptions', 'Sending captions') : why === 'paused' ? __G.pure.uiText('stCaptionsPaused', 'Captions paused') : why === 'receiving' ? __G.pure.uiText('receivingCaptions', 'Receiving captions') : '';
      const want = why ? '' : 'none';
      if (el.style.display !== want) el.style.display = want;
      if (el.dataset.why !== why) {
        el.dataset.why = why;
        const w = el.querySelector('span'); if (w) w.textContent = words;
        el.setAttribute('aria-label', words);
      }
    }
    function paintTranscriptControls() {
      const send = document.getElementById('ccsend'); if (send) send.checked = __C.model.cc.capSend();
      const shots = document.getElementById('trshots'); if (shots) { try { shots.checked = !!__C.model.chat.shots().pick; shots.disabled = !__C.model.cc.trKeeps(); } catch (e) {} }
      const mode = __C.model.cc.trMode();
      for (const r of document.querySelectorAll('input[name="trmode"]')) r.checked = (r.value || '') === (mode || 'off') || (r.value === 'off' && !mode);
      const can = document.getElementById('ccsend-can');
      if (can) {
        const ok = __C.model.consts.CC_ON_PHONE() ? !__C.model.chat.ccLocalQ().blocked() : (!__C.model.cc.cap('noSpeech') || (__C.model.cc.engine() === 'whisper' && !!(__G.providers && __G.providers.assigned('stt'))));
        can.style.display = ok ? 'none' : '';
      }
    }
    function wireTranscriptControls() {
      const send = document.getElementById('ccsend');
      if (send) send.onchange = () => { __C.act.setCapSend(send.checked); __C.act.say(send.checked ? __G.pure.uiText('stSendingCaptionsOn', 'Sending your captions to the meeting.') : __G.pure.uiText('stSendingCaptionsOff', 'Your captions are off. The others may still write you down.'), 6000); };
      for (const r of document.querySelectorAll('input[name="trmode"]')) r.onchange = () => {
        if (!r.checked) return;
        __C.act.setTrMode(r.value === 'off' ? '' : r.value);
        __C.act.say(r.value === 'share' ? __G.pure.uiText('stTranscriptShare', 'You keep a transcript and share the voices you write down with the room.') : r.value === 'keep' ? __G.pure.uiText('stTranscriptKeep', 'You keep a transcript on this device.') : __G.pure.uiText('stTranscriptOff', 'No transcript is kept on this device.'), 6000);
      };
      const shots = document.getElementById('trshots');
      if (shots) shots.onchange = () => {
        __C.act.shots(shots.checked);
        __C.act.say(shots.checked ? __G.pure.uiText('stTrShotsOn', 'Your transcript keeps a screenshot of each new screen that is shared.') : __G.pure.uiText('stTrShotsOff', 'No screenshots of shared screens are taken.'), 6000);
      };
      paintTranscriptControls();
      try { GifOS.viewKit.shotsTap(__C, shotWords); } catch (e) {}   // a tap on a screenshot opens it full size (a surface without the view kit: none)
    }
    yield 2946;
    // CC only shows or hides captions on this screen. The More button and the
    // dock button are one switch.
    function paintCcView() {
      const on = !!__C.model.chat.ccShow();
      const all = document.getElementById('ccall'), m = __C.model.cc.all();   // the host's room-wide order (act.ccAll)
      if (all) all.textContent = __G.pure.uiText(m ? 'setCcAllOn' : 'setCcAllOff', 'Captions for everyone: ' + (m ? 'on' : 'off'));
      const ccBtn = document.getElementById('ccbtn');
      const ccDock = document.getElementById('ccdock');
      if (ccBtn) {
        ccBtn.classList.toggle('on', on);
        ccBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      if (ccDock) {
        ccDock.classList.toggle('on', on);
        ccDock.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      if (!on) {
        const bar = document.getElementById('livecap');
        if (bar) bar.classList.remove('show');
        const caps = document.querySelectorAll('.tile .cap.show');
        for (let i = 0; i < caps.length; i++) caps[i].classList.remove('show');
      }
    }
    yield 2948;
    document.getElementById('ccbtn').onclick = () => {
      // The core keeps CC (act.ccShow: the opt-out from a host's order, the saved choice; turning captions on is the way
      // back from a Whisper give-up) and announces it: changed('cc') repaints the buttons (paintCcView).
      __C.act.ccShow(!__C.model.chat.ccShow());
      if (!__C.model.chat.ccShow()) return;
      const lines = __C.model.cc.trBlocks();
      const last = lines.length ? lines[lines.length - 1] : null;
      if (last) showCaption(last.byId, __C.model.cc.trNote(last) + last.text);
    };
    const ccDockBtn = document.getElementById('ccdock');
    // ---- REPLAY (the media plane's replay ear; this is only its drawing) ------------------------------------------------
    // The view makes its control: a dock button after CC, its stand-in in More's dock row and the countdown line (the page's
    // markup stays thin). A tap (or Alt+Z, or the stand-in, which click it) asks the Core (act.replay) inside the person's
    // gesture; while a replay plays the view reads its state from the Core (model.replay.state) on each count.
    // While a replay plays the button reads Live (a tap jumps back), a line counts down to live, and the captions of the
    // replayed seconds come back paced at the replay's speed. Captions that arrive meanwhile wait and the newest shows after.
    const replayBtn = replayDomMake();
    function replayDomMake() {
      const cc = document.getElementById('ccdock');
      if (!cc || !cc.parentElement) return null;
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'replaybtn'; b.className = 'iconbtn';
      b.setAttribute('aria-keyshortcuts', 'Alt+Z'); b.setAttribute('aria-pressed', 'false');
      b.dataset.al = 'replay'; b.dataset.ti = 'replayTip';
      b.setAttribute('aria-label', __G.pure.uiText('replay', 'Replay'));
      b.title = __G.pure.uiText('replayTip', 'Hear the last 10 seconds again, faster, then back to live. Only on this device: nothing is sent or kept.');
      b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M10.5 9.5v5l4-2.5z" fill="currentColor" stroke="none"/></svg><span class="docklab dockword" data-t="replay"></span>';
      b.querySelector('.docklab').textContent = __G.pure.uiText('replay', 'Replay');
      b.onclick = (e) => { try { e.preventDefault(); } catch (x) {} paintReplay(__C.act.replay()); };
      cc.after(b);
      const row = document.getElementById('dockrow'), after = row && row.querySelector('[data-dock="stagebtn"]');
      if (row) {
        const p = document.createElement('button');
        p.type = 'button'; p.className = 'dockmore'; p.dataset.dock = 'replaybtn'; p.dataset.t = 'replay'; p.hidden = true;
        p.textContent = __G.pure.uiText('replay', 'Replay');
        if (after) after.after(p); else row.appendChild(p);
      }
      // More > Meeting carries it too, beside Captions: a phone's dock has no room for it (its five buttons are fixed)
      const ccb = document.getElementById('ccbtn');
      if (ccb) {
        const m = document.createElement('button');
        m.type = 'button'; m.id = 'replaymore'; m.dataset.t = 'replay'; m.dataset.ti = 'replayTip'; m.setAttribute('aria-pressed', 'false');
        m.textContent = __G.pure.uiText('replay', 'Replay'); m.title = b.title;
        m.onclick = () => paintReplay(__C.act.replay());
        ccb.after(m);
      }
      const cap = document.getElementById('livecap');
      if (cap) { const pill = document.createElement('div'); pill.id = 'replaypill'; pill.setAttribute('role', 'status'); pill.setAttribute('aria-live', 'polite'); pill.hidden = true; cap.after(pill); }
      return b;
    }
    var rpView;   // var: a caption may be noted before this step
    function rpViewState() { if (!rpView) rpView = { caps: [], timers: [], tick: 0, st: null, held: null }; return rpView; }
    // Every caption shown here is noted for REPLAY10_RING_MS (this screen's own lines, never sent). true: a replay is playing,
    // so the live line waits.
    function replayCapNote(byId, text, label) {
      const V = rpViewState(), now = Date.now();
      if (V.again) return false;   // the held live line shown again after a replay: noted once already
      V.caps.push({ at: now, byId, text: String(text || ''), label: label || '' });
      while (V.caps.length && now - V.caps[0].at > GifOS.timings.REPLAY10_RING_MS) V.caps.shift();
      if (V.st && V.st.state === 'playing') { V.held = V.caps[V.caps.length - 1]; return true; }
      return false;
    }
    function replayCapPaint(c) {
      if (!__C.model.chat.ccShow()) return;
      const bar = document.getElementById('livecap'); if (!bar) return;
      let name = c.label || '';
      try { if (!name) { if (c.byId === __C.model.me.myId()) name = __C.model.me.myName(); else { const p = __C.model.roster.peers().get(c.byId); name = (p && p.name) || ''; } } } catch (e) {}
      bar.textContent = (name ? name + '. ' : '') + c.text;
      bar.classList.add('show', 'replay');
      clearTimeout(bar._hide);
    }
    function paintReplay(st) {
      const V = rpViewState(), was = V.st && V.st.state;
      V.st = st || null;
      const playing = !!(st && st.state === 'playing');
      const word = playing ? __G.pure.uiText('replayLive', 'Live') : __G.pure.uiText('replay', 'Replay');
      if (replayBtn) {
        replayBtn.classList.toggle('on', playing);
        replayBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
        replayBtn.setAttribute('aria-label', word);
        replayBtn.title = playing ? __G.pure.uiText('replayLiveTip', 'Back to the live meeting now') : __G.pure.uiText('replayTip', 'Hear the last 10 seconds again, faster, then back to live. Only on this device: nothing is sent or kept.');
        const lab = replayBtn.querySelector('.docklab'); if (lab) lab.textContent = word;
      }
      const more = document.getElementById('replaymore');
      if (more) { more.textContent = word; more.classList.toggle('on', playing); more.setAttribute('aria-pressed', playing ? 'true' : 'false'); }
      if (st && st.short) __C.act.say(__G.pure.uiText('replayShort', 'Nothing to replay yet: Replay keeps the last 10 seconds you heard.'), 4000);
      const pill = document.getElementById('replaypill');
      const count = () => {
        const now = __C.model.replay.state();
        if (V.st && V.st.state === 'playing' && !(now && now.state === 'playing' && now.startedAt === V.st.startedAt)) { paintReplay(now); return; }   // it ended (by itself, a tap, an error)
        if (!pill || !V.st || V.st.state !== 'playing') return;
        const n = Math.max(0, Math.ceil((V.st.endsAt - Date.now()) / 1000));
        pill.textContent = __G.pure.uiText('replayPill', 'Replaying the last {s} s. Live in {n} s').replace('{s}', String(Math.round(V.st.windowMs / 1000))).replace('{n}', String(n));
      };
      if (playing && was !== 'playing') {
        if (pill) pill.hidden = false;
        count(); clearInterval(V.tick); V.tick = setInterval(count, GifOS.timings.REPLAY10_PAINT_MS);
        // the captions of the replayed window, at the replay's pace
        V.timers.forEach(clearTimeout); V.timers = []; V.held = null;
        const t1 = st.startedAt, t0 = t1 - st.windowMs, rate = st.windowMs / Math.max(1, st.endsAt - st.startedAt);
        for (const c of V.caps) if (c.at >= t0 && c.at <= t1) V.timers.push(setTimeout(() => replayCapPaint(c), Math.max(0, (c.at - t0) / rate)));
      } else if (!playing && was === 'playing') {
        clearInterval(V.tick); V.tick = 0;
        if (pill) pill.hidden = true;
        V.timers.forEach(clearTimeout); V.timers = [];
        const bar = document.getElementById('livecap');
        if (bar) { bar.classList.remove('replay', 'show'); }
        const h = V.held; V.held = null;
        if (h && Date.now() - h.at < GifOS.timings.REPLAY10_RING_MS) { V.again = true; try { showCaption(h.byId, h.text, h.label); } finally { V.again = false; } }
      } else if (playing) count();
    }
    if (ccDockBtn) ccDockBtn.onclick = () => document.getElementById('ccbtn').click();
    yield 2961;
    (function wireCcAll() {
      const btn = document.getElementById('ccall'); if (!btn) return;
      // The order is the admin's signed room-wide 'cc' switch (the same table as
      // the chat switch): every screen shows captions until someone taps CC off.
      btn.onclick = () => __C.act.ccAll();
    })();
    function setPanelView(showTr) {
      const w = document.getElementById('trwrap'), c = document.getElementById('chatlog');
      w.classList.toggle('show', showTr);
      c.style.display = showTr ? 'none' : '';
      document.getElementById('paneltitle').innerHTML = showTr ? (__C.model.consts.AI_SPARK_SVG() + 'Transcript') : (__C.model.room.BROADCAST() ? 'Broadcast chat' : 'Meeting chat');
      document.getElementById('trtab').innerHTML = showTr ? 'Chat' : (__C.model.consts.AI_SPARK_SVG() + 'Transcript');
      const find = document.getElementById('chatfind');
      if (find) find.hidden = !!showTr;
      if (showTr) renderTranscript(); else renderChat();
    }
    document.getElementById('trtab').onclick = () => {
      setPanelView(!document.getElementById('trwrap').classList.contains('show'));
    };
    // The Transcript button in the top bar appears once captions are in play
    // anywhere in the meeting — the transcript must not hide behind Chat.
    document.getElementById('trbtn').onclick = () => {
      chatPanel.classList.add('open'); __C.act.surface({ panel: 'transcript' });
      setPanelView(true);
      paintChatBtn();
    };
    function refreshTrBtn() {
      // The Transcript window exists only on a page that keeps one.
      const btn = document.getElementById('trbtn');
      if (btn) btn.style.display = __C.model.cc.trKeeps() ? '' : 'none';
      if (!__C.model.cc.trKeeps()) { const w = document.getElementById('trwrap'); if (w && w.classList.contains('show')) setPanelView(false); }
    }
    // THE VIEW'S SUBSCRIPTIONS (the core's notify mechanism): each painter paints its topic at once and again whenever the
    // core says it changed, in this order. The care camera seat's line and the camera watch's alarm ('care', 'alarm') are
    // painted by js/core/view/care.js and alarm.js through the view kit, which run.html's view subscribes the same way.
    {
      for (const [topic, fn] of [['transcript', refreshTrBtn], ['media.devices', showFlipButton], ['media.devices', paintSpkBtn], ['mix', paintFaders], ['heard', paintServiceSound], ['media.camBack', () => showCamBack(__C.model.media.camBack())], ['media.sing', paintTiming], ['media.share', paintShareState], ['media.shots', shotsRepaint],
        // captions: the CC buttons and the host's order (changed('cc')), the plane's caption state (the chip and status on
        // every report, the Settings panel when what it shows changed), its 2 s beat (the captions mark, an open source card)
        ['cc', paintCcView], ['media.cc', paintWspChip], ['media.cc', () => {
          const c = __C.model.media.cc() || {}, sig = [(c.wsp || {}).k, c.installing, c.err, __C.model.cc.engine(), __C.model.cc.allowed(), !!(__G.providers && __G.providers.assigned('stt'))].join('|');
          if (sig !== ccStSig) { ccStSig = sig; paintCcState(); }
        }], ['media.beat', paintTxMark], ['media.beat', capCardRefresh], ['media.stadium', paintStadiumTile],
        ['media.strip', GifOS.viewKit.stageTile(__C, stagefeedEl, { paintStagePlate: () => paintStagePlate(), layout: () => layout() })]]) __L.bus.on(topic, fn);
      GifOS.viewKit.careLines(__C, __L.bus);
      // THE AREAS media plays into: the Stage strip and the Stadium are declared to the core once (act.sink), and the media
      // plane finds them there (model.media.sinks), never in the view's own names
      __C.act.sink(stagefeedEl, { role: 'strip', id: 'area' }); __C.act.sink(stadiumEl, { role: 'stadium', id: 'area' });
    }
    yield 2969;
    // The same download the embed's Transcript panel runs (js/core/view/kit.js trDownload).
    document.getElementById('trdl').onclick = () => {
      const careNo = GifOS.care ? GifOS.care.allow('export', 'transcript') : null;   // CARE: only roles that save
      if (careNo) return __C.act.say(careNo);
      return GifOS.viewKit.trDownload(__C, __C.model.chat.transcriptFile(), shotWho).catch((e) => __C.act.say(e && e.message ? e.message : 'The transcript was not saved.'));
    };
    yield 2974;
    const recBtn = document.getElementById('recbtn');
    yield 2985;
    function recDownload(saved) {
      const careNo = typeof GifOS !== 'undefined' && GifOS.care ? GifOS.care.allow('export', 'recording') : null;   // CARE: only roles that save
      if (careNo) { __C.act.say(careNo); return; }
      const a = document.createElement('a');
      a.href = saved.href;
      a.download = saved.name || __C.model.rec.fileName();
      a.click();
    }
    yield 2987;
    function showRecReplay(saved) {
      try { if (GifOS.care) GifOS.care.note('view', { what: 'recording' }); } catch (e) {}   // CARE: a recording looked at, for the audit log
      const old = document.getElementById('rec-replay');
      if (old) old.remove();
      const already = !!(saved && saved.saved);
      const bg = document.createElement('div');
      bg.id = 'rec-replay';
      bg.className = 'rec-replay';
      bg.setAttribute('role', 'dialog');
      bg.setAttribute('aria-modal', 'true');
      bg.setAttribute('aria-label', 'Replay');
      bg.innerHTML = '<p class="rec-replay-title">Replay</p>' +
        '<video id="rec-replay-vid" playsinline></video>' +
        '<div class="rec-replay-bar">' +
        (saved && saved.seed ? '<p id="rec-replay-seed" class="rec-replay-seed">The broadcast has ended.</p>' : '') +
        '<input id="rec-replay-scrub" type="range" min="0" max="1000" value="0" aria-label="Replay position">' +
        '<div class="rec-replay-actions">' +
        '<button type="button" id="rec-replay-share" hidden>Share</button>' +
        '<button type="button" id="rec-replay-save">Save</button>' +
        '<button type="button" id="rec-replay-rebroadcast" hidden>Rebroadcast</button>' +
        '<button type="button" id="rec-replay-close">Close</button>' +
        '</div></div>';
      document.body.appendChild(bg);
      const vid = bg.querySelector('video');
      const scrub = bg.querySelector('#rec-replay-scrub');
      const saveBtn = bg.querySelector('#rec-replay-save');
      vid.src = saved.href;
      let kept = already;
      const keep = () => { if (kept) return; kept = true; recDownload(saved); };
      // The file is ready before the tap: a share sheet only opens inside
      // the tap, and Safari's tap does not outlast a fetch.
      const shareBtn = bg.querySelector('#rec-replay-share');
      let shareFile = null;
      let sent = false;
      if (navigator.share && navigator.canShare) {
        fetch(saved.href).then((r) => r.blob()).then((blob) => {
          if (!bg.isConnected || !blob.size) return;
          const name = saved.name || __C.model.rec.fileName();
          const f = new File([blob], name, { type: String(blob.type || 'video/webm').split(';')[0] });
          let ok = false;
          try { ok = navigator.canShare({ files: [f] }); } catch (e) {}
          if (!ok) return;
          shareFile = f;
          shareBtn.hidden = false;
          shareBtn.parentNode.classList.add('can-share');
        }).catch(() => {});
      }
      shareBtn.onclick = () => {
        if (!shareFile) return;
        Promise.resolve(navigator.share({ files: [shareFile], title: 'Replay' })).then(() => {
          // Sent is kept: Close does not download a second copy.
          sent = true;
        }).catch((e) => {
          if (e && e.name === 'AbortError') return;
          keep();
        });
      };
      vid.addEventListener('timeupdate', () => {
        if (!vid.duration || !isFinite(vid.duration)) return;
        scrub.value = String(Math.round(vid.currentTime / vid.duration * 1000));
      });
      scrub.addEventListener('input', () => {
        if (!vid.duration || !isFinite(vid.duration)) return;
        vid.currentTime = (Number(scrub.value) / 1000) * vid.duration;
      });
      vid.addEventListener('click', () => {
        if (vid.paused) { const p = vid.play(); if (p && p.catch) p.catch(() => {}); }
        else vid.pause();
      });
      if (already) saveBtn.hidden = true;
      else saveBtn.onclick = () => keep();
      // The host plays it into the room again (Q77). The sheet comes back
      // when the rebroadcast stops, so Save and Close still wait here.
      const rbB = bg.querySelector('#rec-replay-rebroadcast');
      if (__C.model.room.BROADCAST() && __C.model.bc.bcHostStored()) {
        rbB.hidden = false;
        rbB.onclick = () => {
          const blob = fetch(saved.href).then((r) => r.blob());
          try { vid.pause(); } catch (e) {}
          vid.removeAttribute('src');
          try { vid.load(); } catch (e) {}
          bg.remove();
          __C.act.rebroadcast({ blob: blob, title: 'Last ' + __G.pure.rbNoun(), last: true, saved: saved });
        };
      }
      bg.querySelector('#rec-replay-close').onclick = () => {
        if (!sent) keep();
        try { vid.pause(); } catch (e) {}
        vid.removeAttribute('src');
        try { vid.load(); } catch (e) {}
        bg.remove();
        __C.act.recDone(saved);
        if (saved && saved.seed) __C.act.leaveSeededService();
      };
      const play = vid.play();
      if (play && play.catch) play.catch(() => {});
    }
    function showServiceEnded(saved) {
      const old = document.getElementById('rb-sheet');
      if (old) old.remove();
      const noun = 'broadcast';
      const bg = document.createElement('div');
      bg.id = 'rb-sheet'; bg.className = 'rb-sheet';
      bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-label', 'The ' + noun + ' has ended');
      bg.innerHTML = '<div class="rb-card"><p class="rb-title">The ' + noun + ' has ended.</p>' +
        '<p class="rb-why">Anyone who opens the link now reads that it ended. You can play the recording again live into this room; viewers see Prerecorded.</p>' +
        '<button type="button" id="se-rebroadcast">Rebroadcast it live</button>' +
        '<button type="button" id="se-save">Save the recording</button>' +
        '<button type="button" id="se-leave">Leave</button></div>';
      document.body.appendChild(bg);
      let kept = !!saved.saved;
      bg.querySelector('#se-save').onclick = () => { if (!kept) { kept = true; recDownload(saved); } bg.querySelector('#se-save').textContent = 'Saved'; };
      bg.querySelector('#se-rebroadcast').onclick = () => {
        bg.remove();
        // Back on air: the ended seat's outgoing hold lifts (camera and mic
        // stay off; the recording is the picture).
        try { __C.act.backOnAir(); } catch (e) {}
        __C.act.rebroadcast({ blob: fetch(saved.href).then((r) => r.blob()), title: 'Last ' + noun, last: true });
      };
      bg.querySelector('#se-leave').onclick = () => { bg.remove(); __C.act.recDone(saved); __C.act.leaveSeededService(); };
    }
    yield 2993;
    // The Record sheet's library choice: Streamer gets the box (on by
    // default); other people see one quiet line while subscriptions are on.
    // BROADCAST APP ONLY (Nathan 2026-11-13): the Meet app has no file
    // management and never offers the Streamer library; the native apps
    // never reach it either.
    async function recLibraryOption(bg) {
      const slot = bg.querySelector('#rec-lib');
      const L = window.GifOS && GifOS.library;
      if (!slot || !L || !L.enabled() || !__C.model.consts.BC_INTENT() || (window.GifOS && GifOS.storeRail && GifOS.storeRail.present())) return;
      let st = 'none';
      try { st = await L.status(); } catch (e) {}
      if (!slot.isConnected) return;
      if (st !== 'storage') {
        const p = document.createElement('p');
        p.className = 'rec-upsell';
        p.style.cssText = 'margin:.4rem 0 0;font-size:13px;color:var(--c-gray)';
        p.textContent = __G.pure.uiText('recLibUpsell', 'Streamer subscribers can save recordings to their GifOS library.');
        slot.appendChild(p);
        return;
      }
      const lab = document.createElement('label');
      lab.className = 'rec-opt';
      lab.innerHTML = '<input type="checkbox" id="rec-tolib" checked><span><b></b><small></small></span>';
      lab.querySelector('b').textContent = __G.pure.uiText('recToLib', 'Save to my GifOS library');
      lab.querySelector('small').textContent = __G.pure.uiText('recToLibHelp', 'Encrypted in this browser and uploaded to your library when the recording stops, with the transcript. Only you can open it, unless you share it.');
      slot.appendChild(lab);
      const note = bg.querySelector('.rec-note');
      const devText = note ? note.textContent : '';
      const box = lab.querySelector('input');
      const paint = () => { if (note) note.textContent = box.checked ? __G.pure.uiText('recNoteLib', 'Saved to your GifOS library. Everyone here will see that this meeting is being recorded.') : devText; };
      box.addEventListener('change', paint);
      paint();
    }
    yield 2997;
    // One dialog behaviour for the sheets that had none: focus moves in,
    // Escape and the backdrop close, focus returns to whatever opened it.
    let modalSeq = 0;
    const modalStack = [];
    function openModal(el, hide) {
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      const heading = el.querySelector('h3');
      if (heading) {
        if (!heading.id) heading.id = 'dlg-h-' + (++modalSeq);
        el.setAttribute('aria-labelledby', heading.id);
      }
      const prev = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : null;
      let closed = false;
      const finish = () => {
        if (closed) return;
        closed = true;
        const at = modalStack.indexOf(finish);
        if (at >= 0) modalStack.splice(at, 1);
        try { hide(); } catch (e) {}
        if (prev && typeof prev.focus === 'function') { try { prev.focus(); } catch (e) {} }
      };
      if (!el.__modalBackdrop) {
        el.__modalBackdrop = true;
        el.addEventListener('click', (e) => { if (e.target === el) finishFromEl(el); });
      }
      el.__modalFinish = finish;
      modalStack.push(finish);
      const first = el.querySelector('button, [href], input, select, textarea');
      if (first && typeof first.focus === 'function') { try { first.focus(); } catch (e) {} }
      return finish;
    }
    function finishFromEl(el) {
      const fn = el && el.__modalFinish;
      if (typeof fn === 'function') fn();
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !modalStack.length) return;
      e.preventDefault();
      e.stopPropagation();
      modalStack[modalStack.length - 1]();
    }, true);
    yield 3017;
    function showRecOptions() {
      if ((__C.model.media.rec() || {}).starting) return;
      if (document.getElementById('rec-options')) return;
      const hasApp = __C.model.apps.findSharedApp() && !!(__C.model.media.share() || {}).can;   // this tab can be captured (the plane's share report)
      const bg = document.createElement('div'); bg.className = 'name-modal'; bg.id = 'rec-options';
      // Stage when someone is on it. Otherwise the widest scope that still
      // has people: the stadium needs "everything", a row records the row,
      // and an empty stage is never the default — Start used to pick it,
      // bail, and close the sheet before anyone could read why.
      const service = __C.model.room.BROADCAST();
      const srcNow = __C.model.rec.sources();
      const scopeDefault = service ? 'stage' : (srcNow.stage.length ? 'stage' : (srcNow.stadium.length ? 'all' : (srcNow.row.length ? 'row' : 'stage')));
      const stageSub = srcNow.stage.length
        ? 'Just the front — the reader or speaker, verbatim. One clean feed.'
        : 'Nobody is on the stage yet.';
      const opt = (val, name, ttl, sub) => '<label class="rec-opt"><input type="radio" name="' + name + '" value="' + val + '"' + (val === scopeDefault ? ' checked' : '') + '> <span><b>' + ttl + '</b><small>' + sub + '</small></span></label>';
      const qDef = __G.pure.recDefaultQuality(__C.model.consts.IS_MOBILE());
      const qRadio = (val, label) => '<label class="rec-opt inline"><input type="radio" name="rec-q" value="' + val + '"' + (qDef === val ? ' checked' : '') + '> ' + label + '</label>';
      const scopeLine = (v) => v === 'stage' ? 'This records the stage.'
        : v === 'row' ? 'This records you and the people with you.'
        : v === 'app' ? 'This records the shared app as well.'
        : 'This records everyone you can see.';
      bg.innerHTML = '<div class="name-box rec-box">' +
        '<h3>Record this ' + (__C.model.room.BROADCAST() ? 'broadcast' : 'meeting') + '</h3>' +
        '<p class="rec-note">Saved on this device only. Everyone here will see that this ' + (__C.model.room.BROADCAST() ? 'broadcast' : 'meeting') + ' is being recorded.</p>' +
        '<p id="rec-now">' + scopeLine(scopeDefault) + '</p>' +
        '<div class="rec-scroll">' +
        '<div class="rec-sec"><b>What to capture</b>' +
        opt('stage', 'rec-scope', 'The stage', stageSub) +
        opt('row', 'rec-scope', 'Stage + my row', 'The stage plus the people right around you.') +
        opt('all', 'rec-scope', 'Everything I see', 'The whole screen — stage, your row, the stadium. The crowd is folded, as shown.') +
        (hasApp ? opt('app', 'rec-scope', 'With the shared app', 'Capture this tab so the app and tiles record together.') : '') +
        '</div>' +
        '<div class="rec-sec"><b>Quality</b>' +
        qRadio('low', 'Low · 720p') +
        qRadio('std', 'Standard · 1080p') +
        qRadio('high', 'High · 1080p') +
        (__C.model.consts.IS_MOBILE() ? '<p>On a phone, 720p is the default. 1080p is drawn on the processor and fills memory fast.</p>' : '') +
        '</div>' +
        '<label class="rec-opt inline" style="margin-top:.3rem"><input type="checkbox" id="rec-matchmix" checked> Match my sound mix (record what I hear)</label>' +
        '<label class="rec-opt" id="rec-enc-row" hidden><input type="checkbox" id="rec-enc" role="switch"><span><b></b><small></small></span></label>' +
        '<div id="rec-lib"></div>' +
        '</div>' +
        '<p id="rec-err" hidden></p>' +
        '<div class="rec-actions">' +
        '<button id="ro-start" class="appear-primary" type="button">Start recording</button>' +
        '<button id="ro-cancel" class="appear-secondary" type="button">Cancel</button></div></div>';
      document.body.appendChild(bg);
      recLibraryOption(bg);
      // Encrypted: starts as the Settings > Saved files choice and is this recording's own pick from there; it never writes that
      // setting. A required seal is on and fixed; with no key on this device it cannot be picked (Settings starts one).
      const AR = typeof GifOS !== 'undefined' ? GifOS.atRest : null, encRow = bg.querySelector('#rec-enc-row'), enc = bg.querySelector('#rec-enc');
      const encHelp = () => {
        const T = (k, d) => __G.pure.uiText(k, d);
        const h = bg.querySelector('#rec-enc-row small'), w = encRow._w;
        let t = T('recEncHelp', 'Saved as an encrypted .gifosseal file. Open it in Settings > Open an encrypted file.');
        if (w && w.required) t = T('recEncReq', 'Required by your organization: this recording is saved encrypted.');
        else if (w && !w.haveKey && !w.chosen) t = T('recEncNoKey', 'This device holds no key yet. Turn on \u201cSave recordings and transcripts encrypted\u201d in Settings (it starts Me & My Contacts), or load your plan or pass file.');
        else if (enc.checked) t += ' ' + T('recEncNoReplay', 'An encrypted recording cannot be replayed on the phone or rebroadcast.');
        h.textContent = t;
      };
      if (AR && encRow) {
        const T = (k, d) => __G.pure.uiText(k, d);
        encRow.querySelector('b').textContent = T('recEnc', 'Save this recording encrypted');
        encRow.hidden = false;
        enc.addEventListener('change', encHelp);
        AR.wanted().then((w) => {
          encRow._w = w;
          enc.checked = !!w.on;
          enc.disabled = !!w.required || (!w.haveKey && !w.chosen);
          if (!w.haveKey && !w.chosen && !w.required) enc.checked = false;
          encRow.classList.toggle('is-locked', enc.disabled);
          encHelp();
        }).catch(() => { encRow.hidden = true; });
        encHelp();
      }
      const paintScope = () => {
        const picked = bg.querySelector('input[name=rec-scope]:checked');
        const line = bg.querySelector('#rec-now');
        if (line && picked) line.textContent = scopeLine(picked.value);
      };
      bg.querySelectorAll('input[name=rec-scope]').forEach((el) => { el.addEventListener('change', paintScope); });
      const close = openModal(bg, () => { if (bg.parentNode) bg.remove(); });
      bg.querySelector('#ro-cancel').onclick = () => close();
      bg.querySelector('#ro-start').onclick = async () => {
        if ((__C.model.media.rec() || {}).starting) return;
        const scope = bg.querySelector('input[name=rec-scope]:checked').value;
        const quality = bg.querySelector('input[name=rec-q]:checked').value;
        const matchMix = bg.querySelector('#rec-matchmix').checked;
        const lib = bg.querySelector('#rec-tolib');
        const encOn = bg.querySelector('#rec-enc');
        const err = await __C.act.recStart({ scope, quality, matchMix, toLibrary: !!(lib && lib.checked), encrypt: encOn && !encRow.hidden ? encOn.checked : undefined });
        if (typeof err === 'string' && err) {
          const el = bg.querySelector('#rec-err');
          if (el) { el.hidden = false; el.textContent = err; }
          return;
        }
        close();
      };
    }
    // A new app is on stage while a tiles recording runs: the core counted a warning (model.rec.warn) and this sheet asks
    // what to do; the answer is act.recRestart (the plane restarts the recording with the app).
    function recWarnSheet() {
      if (document.getElementById('rec-warn')) return;
      const bg = document.createElement('div'); bg.className = 'name-modal'; bg.id = 'rec-warn';
      bg.innerHTML = '<div class="name-box" style="max-width:420px;text-align:left">' +
        '<h3>An app is now on stage</h3>' +
        '<p style="color:#aab">Your recording is capturing the video tiles only, so it won’t include the shared app. To capture it, restart the recording and choose “Record with the app”.</p>' +
        '<div style="display:flex;gap:.5rem;justify-content:flex-end">' +
        '<button id="rw-keep" class="lob-ghost">Keep recording tiles</button>' +
        '<button id="rw-restart">Restart with the app</button></div></div>';
      document.body.appendChild(bg);
      const close = openModal(bg, () => { if (bg.parentNode) bg.remove(); });
      bg.querySelector('#rw-keep').onclick = () => close();
      bg.querySelector('#rw-restart').onclick = () => { close(); __C.act.recRestart(); };
    }
    {
      // THE RECORD BUTTON. A tap asks the core (act.rec): a start in flight does nothing, a recording stops, and otherwise
      // the record sheet opens. The button and the room's REC paint from the recorder's report (model.media.rec); a
      // finished recording's next step (the service-ended sheet, the phone's replay, a download) from model.media.recdone.
      // Subscribed here, once the button exists; before the first report there is nothing to paint. Every seat may record the
      // Stage ON ITS OWN DEVICE (viewers too: otherwise they use another app); the card names who records (Q22, Q104).
      recBtn.onclick = () => { if (__C.act.rec() === 'options') showRecOptions(); };
      let shown = false, at = 0, tick = 0, seen = null;
      const paintRecBtn = (m) => {
        const on = !!m.shown, from = on ? (m.at || 0) : 0;
        if (on === shown && from === at) return;
        const was = shown;
        shown = on; at = from;
        clearInterval(tick); tick = 0;
        if (!on) { recBtn.classList.remove('on'); recBtn.textContent = __G.pure.uiText('record', 'Record'); return; }
        if (!was) recBtn.classList.add('on');
        if (!from) return;   // a stop that a new start replaces: the clock stands until that start
        const clock = () => { const sec = ((Date.now() - from) / 1000) | 0; recBtn.textContent = 'Stop ' + ((sec / 60) | 0) + ':' + ('0' + sec % 60).slice(-2); };
        clock();
        tick = setInterval(clock, 1000);
      };
      __L.bus.on('media.rec', () => { const m = __C.model.media.rec(); if (!m) return; paintRecBtn(m); paintRoomTrust(); });
      let warned = 0;
      __L.bus.on('recWarn', () => { const g = __C.model.rec.warn(); if (g !== warned) { warned = g; recWarnSheet(); } });
      __L.bus.on('media.recdone', () => {
        const d = __C.model.media.recdone();
        if (!d || d === seen) return;
        seen = d;
        if (d.show === 'ended') showServiceEnded(d.saved);
        else if (d.show === 'replay') showRecReplay(d.saved);
        else if (d.show === 'download') recDownload(d.saved);
      });
    }
    let callStateBox = '';
    // A sideways phone puts Live and Record in a column left of the dock
    // and steps the dock right if the column needs the room. Live (a
    // broadcast) makes the column taller than the dock, and a dragged dock
    // is where its owner put it; both keep the row, as does a screen too
    // narrow for column and dock. Measured from offset boxes, which ignore
    // the slide of a tucking dock. Returns how far the column rises above
    // the dock's top, or -1 for the row.
    function placeCallState(row) {
      const root = document.documentElement;
      const bar = document.querySelector('.bar');
      const vw = window.innerWidth, vh = window.innerHeight;
      const want = !!bar && vh < 500 && vw > vh && bar.dataset.barfree !== '1'
        && !document.body.classList.contains('broadcast');
      const fall = () => {
        row.classList.remove('beside');
        if (root.style.getPropertyValue('--dockshift') !== '0px') root.style.setProperty('--dockshift', '0px');
        return -1;
      };
      if (!want) return fall();
      row.classList.add('beside');
      const barW = bar.offsetWidth, barH = bar.offsetHeight;
      const barBottom = vh - (bar.offsetTop + barH);
      // Centered: the dock's own left before any shift.
      const barLeft = (vw - barW) / 2;
      const colRight = row.offsetLeft + row.offsetWidth;
      const shift = Math.max(0, Math.ceil(colRight + 8 - barLeft));
      if (barLeft + shift + barW > vw - 8) return fall();
      root.style.setProperty('--dockshift', shift + 'px');
      root.style.setProperty('--csb', Math.max(0, Math.round(barBottom)) + 'px');
      return Math.max(0, row.offsetHeight - barH);
    }
    // Record never rises into the header (Invite, Help, Full screen, Fit):
    // the row's bottom stays at least its own height under the header's
    // lowest edge, whatever the dock measured.
    function capCallState(row) {
      let hb = 0;
      for (const el of document.querySelectorAll('#appbar, .topchip, #fitbtn')) {
        if (!el.getClientRects().length) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.height < 2 || r.top > window.innerHeight / 2) continue;
        hb = Math.max(hb, r.bottom);
      }
      const cap = Math.max(0, Math.floor(window.innerHeight - hb - row.offsetHeight - 8)) + 'px';
      const root = document.documentElement;
      if (root.style.getPropertyValue('--cs-cap') !== cap) root.style.setProperty('--cs-cap', cap);
      return cap;
    }
    function paintCallState() {
      const row = document.getElementById('callstate');
      const rec = document.getElementById('call-rec');
      const lob = document.getElementById('lobby');
      if (!row || !rec) return;
      const inCall = !(lob && lob.classList.contains('show'));
      const away = document.body.classList.contains('chrome-away');
      row.hidden = !inCall;
      const bar = document.querySelector('.bar');
      // More hides this row (display:none). Captions repaints before the
      // sheet folds, and a 0 height then parks the caption on Live.
      const covered = !!(bar && !bar.classList.contains('collapsed'));
      let over = -1, cap = '', stateH = 0;
      if (!covered) {
        over = inCall ? placeCallState(row) : -1;
        cap = inCall ? capCallState(row) : '';
        // Beside the dock, only the part above the dock's top stacks under
        // captions and the chat line.
        stateH = (!away && inCall && row.offsetHeight) ? (over >= 0 ? over : row.offsetHeight) : 0;
        document.documentElement.style.setProperty('--stateh', stateH + 'px');
      }
      if (!inCall) return;
      // A PRERECORDED channel already says so at the top: no second, red "Live" bar under it (Nathan 11-29). The view only reads
      // the state the top badge was painted with (the Core's join state); it decides nothing of its own.
      const liveBar = document.getElementById('call-live'), topState = document.getElementById('livebadge');
      if (liveBar) { const hide = !!(topState && topState.dataset.state === 'pre'); if (liveBar.hidden !== hide) liveBar.hidden = hide; }
      const recOn = recBtn.classList.contains('on') || (recBtn.textContent || '').indexOf('Stop') === 0;
      rec.classList.toggle('on', recOn);
      rec.setAttribute('aria-pressed', recOn ? 'true' : 'false');
      rec.textContent = recOn ? 'Recording' : 'Record';
      if (typeof paintCcView === 'function') paintCcView();
      refreshTrBtn();
      if (covered) return;
      const key = row.offsetHeight + ':' + (row.hidden ? '0' : '1') + ':' + over + ':' + cap;
      if (key !== callStateBox) {
        callStateBox = key;
        try { layout(); } catch (e) {}
        try { placeDockPopovers(); } catch (e) {}   // the rebroadcast controls may hang off this row
      }
    }
    document.getElementById('call-rec').onclick = () => { try { recBtn.click(); } catch (e) {} };
    const callStateWatch = new MutationObserver(() => { try { paintCallState(); } catch (e) {} });
    callStateWatch.observe(recBtn, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true, characterData: true });
    const ccWatch = document.getElementById('ccbtn');
    if (ccWatch) callStateWatch.observe(ccWatch, { attributes: true, attributeFilter: ['class'] });
    const lobWatch = document.getElementById('lobby');
    if (lobWatch) callStateWatch.observe(lobWatch, { attributes: true, attributeFilter: ['class'] });
    yield 3032;

    // ---- popovers that hang off the dock (More, Reactions) ---------------------
    // The dock can be dragged anywhere, so a popover is placed from where the
    // dock really is, never at a fixed offset: above the dock when it fits
    // there, else below it when it fits there, else on the larger side with its
    // height capped to that side (it scrolls inside). Sideways it centres on
    // the dock and is kept inside the window. The window is the visual
    // viewport, so an on-screen keyboard counts as covered. Width and the
    // design's own height cap come from the stylesheet.
    function placeDockPopover(el, anchor) {
      if (!el || !anchor || !el.getClientRects().length) return null;
      const s = el.style;
      s.maxHeight = ''; s.bottom = 'auto'; s.right = 'auto'; s.transform = 'none'; s.margin = '0';
      s.top = '0px'; s.left = '0px';
      const o = el.getBoundingClientRect(); // the origin of the box that holds it
      const cap = parseFloat(getComputedStyle(el).maxHeight);
      const want = Math.min(el.scrollHeight + (el.offsetHeight - el.clientHeight), isFinite(cap) ? cap : Infinity);
      const vv = window.visualViewport;
      const vl = vv ? vv.offsetLeft : 0, vt = vv ? vv.offsetTop : 0;
      const vw = vv ? vv.width : window.innerWidth, vh = vv ? vv.height : window.innerHeight;
      const pad = 8, gap = 8;
      const a = anchor.getBoundingClientRect();
      const above = Math.floor(a.top - gap - (vt + pad));
      const below = Math.floor((vt + vh - pad) - (a.bottom + gap));
      const side = want <= above ? 'above' : (want <= below ? 'below' : (above >= below ? 'above' : 'below'));
      const room = Math.max(0, side === 'above' ? above : below);
      let h = Math.min(want, room);
      // A short upright phone's More sheet that must scroll ends between groups, never through a row of buttons: its
      // edge falls under the next group's heading, which reads as "more below". Layout offsets, not screen
      // boxes (the sheet may still be sliding in).
      let snapped = 0;
      if (el.id === 'barmore' && want > room && innerHeight < GifOS.meetContent.SHORT_PHONE_H
        && window.matchMedia && matchMedia('(max-width: 700px) and (orientation: portrait)').matches) {
        const yIn = (n) => { let y = 0; while (n && n !== el) { y += n.offsetTop; n = n.offsetParent; } return n === el ? y : NaN; };
        const borders = el.offsetHeight - el.clientHeight;   // a scroller clips at its padding box: no bottom padding at the cut
        for (const g of el.querySelectorAll('.moregroup')) {
          const hd = g.querySelector('h4');
          if (!hd || !g.offsetHeight) continue;
          const end = yIn(hd) + hd.offsetHeight + 3 + borders;
          if (end <= h) snapped = end;
        }
        if (snapped > h / 2) h = snapped; else snapped = 0;
      }
      const w = o.width;
      // Kept inside the window up and down too: a dock tucked off the edge never takes its popover off screen.
      const y = Math.max(vt + pad, Math.min(vt + vh - pad - h, side === 'above' ? a.top - gap - h : a.bottom + gap));
      const x = w >= vw - 2 * pad ? vl + (vw - w) / 2
        : Math.max(vl + pad, Math.min(vl + vw - pad - w, a.left + a.width / 2 - w / 2));
      s.maxHeight = (snapped ? h : Math.floor(Math.min(room, isFinite(cap) ? cap : room))) + 'px';
      s.left = Math.round(x - o.left) + 'px';
      s.top = Math.round(y - o.top) + 'px';
      el.dataset.side = side;
      return side;
    }
    // Every open popover of the dock, placed again: on open, on a drag, on a
    // resize or rotation, and when the keyboard comes or goes.
    // Columns for each group of the More sheet: the fewest lines that fit
    // the sheet's width, with the items spread evenly over them, so a group
    // never leaves one item alone on its last line (6 items are 3 and 3,
    // not 5 and 1). The grid itself is in css/meet-23b.css (--mcols).
    function layoutSheet() {
      const sheet = document.getElementById('barmore');
      if (!sheet || !sheet.getClientRects().length) return;
      const phone = phoneLayout();
      const minW = phone ? 76 : 150, gap = 6;
      for (const row of sheet.querySelectorAll('.moregroup > .morerow')) {
        let n = 0;
        for (const el of row.children) if (el.tagName === 'BUTTON' && el.getClientRects().length) n++;
        if (!n) continue;
        const most = Math.max(1, Math.floor((row.clientWidth + gap) / (minW + gap)));
        const lines = Math.ceil(n / most);
        let cols = Math.ceil(n / lines);
        for (let c = cols; c <= most; c++) {
          if (n <= c || n % c !== 1) { cols = c; break; }
        }
        const v = String(Math.min(cols, most));
        if (row.style.getPropertyValue('--mcols') !== v) row.style.setProperty('--mcols', v);
        if (row.style.getPropertyValue('--mmax') !== String(most)) row.style.setProperty('--mmax', String(most));
      }
    }
    function placeDockPopovers() {
      const bar = document.querySelector('.bar');
      if (!bar) return;
      if (!bar.classList.contains('collapsed')) {
        try { layoutSheet(); } catch (e) {}
        placeDockPopover(document.getElementById('barmore'), bar);
      }
      const tray = document.getElementById('reacttray');
      if (tray && !tray.hasAttribute('hidden')) placeDockPopover(tray, bar);
      const chooser = document.getElementById('camchooser');
      if (chooser && !chooser.hidden) {
        const anchor = document.getElementById(chooser.dataset.anchor || '') || document.getElementById('cam');
        if (anchor) placeDockPopover(chooser, anchor);
      }
      const micCh = document.getElementById('micchooser');
      if (micCh && !micCh.hidden) placeDockPopover(micCh, document.getElementById('mic'));
      // The rebroadcast controls hang off the dock, or off the phone's Live/Record row when that stands higher (it sits
      // on the dock's edge): neither covers Pause, Stop or No blur.
      const rb = document.getElementById('rb-now'), cs = document.getElementById('callstate');
      if (rb) placeDockPopover(rb, cs && cs.getClientRects().length && cs.getBoundingClientRect().top < bar.getBoundingClientRect().top ? cs : bar);
    }
    {
      let popFrame = 0;
      const later = () => {
        if (popFrame) return;
        popFrame = requestAnimationFrame(() => { popFrame = 0; try { placeDockPopovers(); } catch (e) {} });
      };
      window.addEventListener('resize', later);
      window.addEventListener('orientationchange', later);
      if (window.visualViewport) {
        visualViewport.addEventListener('resize', later);
        visualViewport.addEventListener('scroll', later);
      }
    }

    // ---- the floating bar overlays whatever is under it (Nathan 2026-11-27) ----
    // Nothing relocates, pads, lifts or resizes to avoid the bar: it floats, the person drags it. No layout code reads
    // the bar's rect to place content (page-guards enforces it).

    // ---- controls: mic + camera. Blur is chosen when the camera turns on. -----
    const micBtn = document.getElementById('mic');
    const unmuteBtn = document.getElementById('unmute');
    const camBtn = document.getElementById('cam');

    // THE FINGERS DOWN: while one is, no clock takes a control away or makes it untouchable (the bar, the header). Gone between
    // press and release, the click went to the call behind it, and a tap on the people count did nothing at all. It ends with the
    // lift, wherever that is, or with the system's cancel (a call, a notification); a page that loses the screen has none,
    // and a first finger coming down means no other is (a lift the browser never told of cannot hold the controls for good).
    // The click is a task of its own after the lift: a clock that struck in between took the control from under it. So a lift counts
    // as a finger down until its click is here, or (a slide gives none) until the quiet clock has struck once.
    const fingers = new Set(); let lifted = false; const pressed = () => fingers.size > 0 || lifted;
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; if (e.isPrimary) fingers.clear(); fingers.add(e.pointerId); }, { capture: true, passive: true });
    for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, (e) => { if (fingers.delete(e.pointerId)) lifted = true; }, { capture: true, passive: true });
    window.addEventListener('click', () => { lifted = false; }, true);
    window.addEventListener('blur', () => fingers.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) fingers.clear(); });
    // Collapsible header — keep it to a single row (mic / camera / blur) and
    // fold the rest behind "More". More always starts closed. A stored open
    // used to come back after a reload, including after No blur.
    (function () {
      const bar = document.querySelector('.bar'), toggle = document.getElementById('bartoggle');
      // LM-44: the More sheet is fixed inside the dock's transform, so it
      // rides wherever the dock goes. A dock tucked by the idle timer stands
      // 128px under the screen; a sheet opened over it (an automation or
      // accessibility click, not a finger: the tucked dock takes no taps)
      // ran off the bottom and cut Settings and Keys. Opening More wakes
      // the dock first (set below, once wakeDock exists).
      let wakeForSheet = null;
      function apply(collapsed) {
        if (!collapsed && wakeForSheet) wakeForSheet();
        bar.classList.toggle('collapsed', collapsed);
        toggle.setAttribute('aria-expanded', String(!collapsed));
        const service = __C.model.room.BROADCAST();
        const surface = service ? 'broadcast' : 'meeting';
        bar.setAttribute('aria-label', service ? 'Broadcast controls' : 'Meeting controls');
        toggle.setAttribute('aria-label', collapsed ? 'More' : 'Hide ' + surface + ' controls');
        toggle.title = collapsed ? 'More' : 'Hide ' + surface + ' controls';
        // The word stays the screen's ("More"); open or shut is aria-expanded, aria-label and title.
        // An upright phone shows the whole sheet when it fits above the
        // dock (a guest's 577px sheet, Settings and Keys included: LM-44).
        // A host's longer sheet would reach the top of the call, so it
        // keeps two rows on the first screen and the rest scrolls.
        if (!collapsed) {
          const sheet = document.getElementById('barmore');
          bar.classList.remove('more-rows');
          const upright = window.matchMedia && matchMedia('(max-width: 700px) and (orientation: portrait)').matches;
          // A short phone (under SHORT_PHONE_H, an iPhone SE's 549px) has no call worth keeping above a 200px sheet: the
          // sheet takes the whole room above the dock, so its rows (Your video, Settings) are reachable by one short scroll
          // (css/meet-23b.css shows a fade at the cut edge). Taller phones keep the two-row cap.
          const shortPhone = innerHeight < GifOS.meetContent.SHORT_PHONE_H;
          if (sheet && upright && !shortPhone && sheet.scrollHeight > sheet.clientHeight + 2) bar.classList.add('more-rows');
        }
        // The fold is what shows Live again. Measure it after the class
        // changes, not while More still hides the row.
        try { paintCallState(); } catch (e) {}
        if (!collapsed) { try { paintStandIns(); } catch (e) {} }
        if (!collapsed) placeDockPopovers();
      }
      toggle.onclick = function () {
        const next = !bar.classList.contains('collapsed'); apply(next);
        try { localStorage.setItem('gifos_meet_bar', next ? '1' : '0'); } catch (e) {}
      };
      // 0 meant "leave More open". A reload must not bring the sheet back.
      try { if (localStorage.getItem('gifos_meet_bar') === '0') localStorage.setItem('gifos_meet_bar', '1'); } catch (e) {}
      apply(true);
      const grip = document.getElementById('bargrip');
      let dockx = 0, docky = 0, tucked = false, idleTimer = 0, idleMs = 8000;
      // A small group tucks the dock once the call sits quiet. A service keeps
      // it: volunteers need the large controls without hunting for them.
      // A small group tucks the dock once the call sits quiet (qa-meet-mobile);
      // a wide window also fades it sooner (dock-calm, qa-meet-desktop). A service
      // keeps it: volunteers need the large controls without hunting for them.
      const personalCall = () => !(__C.model.room.BROADCAST());
      const dockShown = () => bar.getClientRects().length > 0;
      const dockBusy = () => {
        if (!bar.classList.contains('collapsed')) return true;
        const tray = document.getElementById('reacttray');
        if (tray && !tray.hasAttribute('hidden')) return true;
        const chooser = document.getElementById('camchooser');
        if (chooser && !chooser.hidden) return true;
        const micCh = document.getElementById('micchooser');
        if (micCh && !micCh.hidden) return true;
        const vpk = document.getElementById('viewpick');
        if (vpk && !vpk.hidden && !vpk.dataset.picked) return true;
        const ae = document.activeElement;
        if (ae && ae !== document.body && ae !== document.documentElement) {
          if (bar.contains(ae)) return true;
          const tag = (ae.tagName || '').toLowerCase();
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || ae.isContentEditable) return true;
        }
        for (const el of document.querySelectorAll('.name-modal')) {
          if (el.style.display !== 'none') return true;
        }
        return false;
      };
      // Two translates, not one calc() and not left/bottom. Mixing a % and a
      // length inside translateX() is dropped. Setting left and bottom is
      // serialized as the inset shorthand, which also pins top, so the dock
      // cannot move upward. A tuck is an extra downward shift in the same
      // translate, including when the grip is still centered.
      // The bar floats over the call (z 32) and reserves no band. An open
      // chat or transcript panel (body.chatside) never squishes it: no phone
      // sizes, no button moved into More, no re-centring on the call. The bar
      // keeps its size, its buttons and its spot, over the panel if that is
      // where it stands, and its owner can drag it (Nathan 2026-11-09). The
      // Only the screen sends a button to More (fitWindow, Nathan 2026-11-09).
      // When the bar at home still runs past the window, these move one at a
      // time. More shows a stand-in that presses the real button.
      const fitOrder = ['sharebtn', 'reactbtn', 'stagebtn', 'replaybtn'];
      let fitKey = '';
      // Words are fixed per screen (dockLabelSet); only a state class can
      // still change a slot's CSS width (a phone camera at Max or Min blur).
      // Each slot is locked at its widest state when the screen is fitted.
      const dockStateClasses = (id) => (id === 'cam' ? ['cam-max', 'cam-min'] : []);
      const lockDockWidths = () => {
        for (const b of bar.children) {
          if (!b || !b.style || b.id === 'barmore' || b.id === 'reacttray' || b.id === 'bargrip' || b.id === 'bargrip2' || b.id === 'barrec') continue;
          b.style.width = ''; b.style.minWidth = '';
          let w = b.offsetWidth || 0;
          for (const cls of dockStateClasses(b.id)) {
            const had = b.classList.contains(cls);
            b.classList.add(cls);
            w = Math.max(w, b.offsetWidth || 0);
            if (!had) b.classList.remove(cls);
          }
          if (w > 0) { b.style.boxSizing = 'border-box'; b.style.width = w + 'px'; b.style.minWidth = w + 'px'; }
        }
      };
      // The width the dock's own buttons need, even when the dock is capped
      // to the window and they run past its edge. More's panel is not counted.
      // The reaction tray is a popover on the bar, not a slot: counting it
      // made the row look too wide the moment React opened, and React's slot
      // collapsed under the finger.
      const dockNeed = () => {
        let lo = Infinity, hi = -Infinity;
        for (const el of bar.children) {
          if (el.id === 'barmore' || el.id === 'reacttray' || el.id === 'barrec') continue;
          for (const r of el.getClientRects()) { if (r.width) { lo = Math.min(lo, r.left); hi = Math.max(hi, r.right); } }
        }
        if (hi < lo) return bar.offsetWidth;
        const cs = getComputedStyle(bar);
        return hi - lo + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      };
      const paintStandIns = () => {
        // The stand-ins and their row carry [hidden] in the markup; a
        // display style alone never showed them, so a moved button was
        // on neither the dock nor More.
        let any = false;
        for (const p of bar.querySelectorAll('#barmore .dockmore')) {
          const b = document.getElementById(p.dataset.dock);
          const on = !!(b && b.parentElement === bar && b.classList.contains('inmore'));
          p.style.display = on ? '' : 'none';
          p.hidden = !on;
          any = any || on;
          if (!on) continue;
          const lab = b.querySelector('.docklab');
          p.textContent = lab ? lab.textContent : (b.getAttribute('aria-label') || p.textContent);
          p.title = b.title;
        }
        const row = document.getElementById('dockrow');
        if (row) row.hidden = !any;
      };
      // The fit is worked out only when the window's size changes (fitKey),
      // with every slot at its widest state and the bar measured at home: a
      // drag, a tuck, an open panel or More, a share, the stage, a hand, a
      // grayed button or a host flag never sends a button to More or back.
      // A dock past the window moves Share, then Reactions, then Step off
      // into More; the right edge decides (a 390px host rounded the span to
      // the window while Leave still stuck out).
      const fitWindow = () => {
        if (!bar.offsetWidth) return; // not on screen yet: its first paint fits it
        const key = window.innerWidth + 'x' + window.innerHeight;
        if (key !== fitKey) {
          fitKey = key;
          for (const id of fitOrder) { const b = document.getElementById(id); if (b) b.classList.remove('inmore'); }
          lockDockWidths();
          const room = window.innerWidth;
          const st = bar.style;
          const keep = [st.left, st.top, st.right, st.bottom, st.transform];
          st.left = ''; st.top = ''; st.right = ''; st.bottom = ''; st.transform = '';
          const rowPast = () => {
            if (dockNeed() > room + 0.5) return true;
            let hi = -Infinity, lo = Infinity;
            for (const el of bar.children) {
              if (el.id === 'barmore' || el.id === 'reacttray' || el.classList.contains('inmore')) continue;
              for (const r of el.getClientRects()) {
                if (r.width) { lo = Math.min(lo, r.left); hi = Math.max(hi, r.right); }
              }
            }
            return hi > room + 0.5 || lo < -0.5;
          };
          try {
            for (const id of fitOrder) {
              if (!rowPast()) break;
              const b = document.getElementById(id);
              if (b && b.parentElement === bar && !b.classList.contains('inmore') && b.getClientRects().length) b.classList.add('inmore');
            }
          } finally {
            st.left = keep[0]; st.top = keep[1]; st.right = keep[2]; st.bottom = keep[3]; st.transform = keep[4];
          }
        }
        paintStandIns();
      };
      for (const p of bar.querySelectorAll('#barmore .dockmore')) {
        p.addEventListener('click', () => {
          const b = document.getElementById(p.dataset.dock);
          toggle.click(); // close More first, as its own items do
          if (b) b.click();
        });
      }
      // A free position (left/top from the bar drag) is read whenever it is
      // set, so a tuck or a resize keeps that spot instead of an older offset.
      const adoptFree = () => {
        if (bar.dataset.barfree !== '1' || !bar.style.left) return;
        const r = bar.getBoundingClientRect();
        const st = bar.style, keep = { l: st.left, t: st.top, r: st.right, b: st.bottom, tr: st.transform };
        st.left = ''; st.top = ''; st.right = ''; st.bottom = ''; st.transform = '';
        const d = bar.getBoundingClientRect(); // where the centred dock stands
        st.left = keep.l; st.top = keep.t; st.right = keep.r; st.bottom = keep.b; st.transform = keep.tr;
        dockx = r.left - d.left; docky = d.top - r.top;
      };
      // Width from the bar's left through the grab tab. The tab is the left control.
      const tabSpan = () => {
        if (!grip) return 0;
        const br = bar.getBoundingClientRect();
        const gr = grip.getBoundingClientRect();
        if (!(gr.width > 0) || !(br.width > 0)) return 0;
        return gr.right - br.left;
      };
      // Home is the window's centre. An open panel changes nothing here: the
      // spot is the owner's (dockx, docky), clamped only to the window and the tab.
      const placeDock = () => {
        adoptFree();
        fitWindow();
        const w = bar.offsetWidth, h = bar.offsetHeight;
        const maxX = Math.max(0, (window.innerWidth - w) / 2 - 8);
        const maxY = Math.max(0, window.innerHeight - h - 22);
        const left0 = window.innerWidth / 2 - w / 2;
        const span = tabSpan();
        const g2 = document.getElementById('bargrip2');
        let span2 = 0;
        if (g2) { const br = bar.getBoundingClientRect(), r2 = g2.getBoundingClientRect(); if (r2.width > 0 && br.width > 0) span2 = br.right - r2.left; }
        if (window.GifOS && GifOS.meetLayout && typeof GifOS.meetLayout.clampBar === 'function' && span > 0) {
          const abs = GifOS.meetLayout.clampBar({ x: left0 + dockx, y: 0 }, { w: w, h: h, tab: span, tab2: span2 }, { w: window.innerWidth, h: window.innerHeight });
          dockx = abs.x - left0; // either edge may stash the bar; a handle stays on screen
        } else {
          dockx = Math.max(-maxX, Math.min(maxX, dockx));
        }
        docky = Math.max(-6, Math.min(maxY, docky));
        bar.style.left = '';
        bar.style.right = '';
        bar.style.top = '';
        bar.style.bottom = '';
        const extra = tucked ? (h + Math.max(0, docky) + 40) : 0;
        if (!extra && dockx === 0 && docky === 0) bar.style.transform = '';
        else bar.style.transform = 'translateX(-50%) translate(' + dockx + 'px, ' + (-docky + extra) + 'px)';
        // The open sheet and tray follow the dock to wherever it now stands.
        placeDockPopovers();
      };
      const markTuck = (on) => {
        tucked = !!on;
        bar.classList.toggle('tucked', tucked);
        document.body.classList.toggle('dock-idle', tucked);
        if (tucked) bar.setAttribute('aria-hidden', 'true');
        else bar.removeAttribute('aria-hidden');
        placeDock();
      };
      // Someone coming in or leaving is not a quiet call: the dock waits a
      // whole quiet spell with the count still. It tucked on the first
      // person while the next ones were still loading, before Video was used.
      const roomCount = () => { try { return __C.model.members.count(); } catch (e) { return 0; } };
      const scheduleIdle = () => {
        clearTimeout(idleTimer);
        if (!personalCall()) return;
        const seen = roomCount();
        idleTimer = setTimeout(() => {
          if (!personalCall() || dockBusy() || roomCount() !== seen || !dockShown()) { scheduleIdle(); return; }
          markTuck(true);
        }, idleMs);
      };
      const wakeDock = () => {
        if (tucked) markTuck(false);
        scheduleIdle();
      };
      // A dock nobody can see (an app room before room audio) is not a quiet
      // call: it never tucks, and when it appears it starts a whole quiet
      // spell, so its controls come up where the person can reach them.
      let dockWasShown = dockShown();
      // The first time the bar is on screen is when its fit can be measured.
      if (window.ResizeObserver) new ResizeObserver(() => {
        const shown = dockShown();
        if (shown && !dockWasShown) { wakeDock(); try { placeDock(); } catch (e) {} }
        dockWasShown = shown;
      }).observe(bar);
      wakeForSheet = wakeDock;
      window.addEventListener('pointerdown', wakeDock, true);
      window.addEventListener('pointermove', wakeDock, true);
      window.addEventListener('keydown', wakeDock, true);
      window.addEventListener('focusin', wakeDock, true);
      scheduleIdle();
      window.__gifosDock = {
        get idleMs() { return idleMs; },
        setIdle(ms) { idleMs = ms; scheduleIdle(); },
        tuck() {
          if (!personalCall() || dockBusy() || !dockShown()) return false;
          clearTimeout(idleTimer);
          markTuck(true);
          return true;
        },
        wake() { wakeDock(); return !tucked; },
        place: placeDock,
        refit() { fitKey = ''; placeDock(); },
      };
      const nudge = (dx, dy) => { try { camCtl.dismiss(); } catch (e) {} dockx += dx; docky += dy; placeDock(); };
      const resetDock = () => { try { camCtl.dismiss(); } catch (e) {} dockx = 0; docky = 0; placeDock(); };
      window.addEventListener('resize', () => { try { camCtl.dismiss(); } catch (e) {} placeDock(); });
      // Nothing the call does refits the bar (Nathan 2026-11-09): no observer
      // on its buttons, no refit beside the chat panel. A new window size
      // does (resize above), and so does the first paint of the dock's font.
      try {
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitKey = ''; try { placeDock(); } catch (e) {} });
      } catch (e) {}
      // Both handles (left #bargrip, right #bargrip2) drag the bar exactly alike.
      let drag = null, lastTap = 0;
      for (const grip of [document.getElementById('bargrip'), document.getElementById('bargrip2')]) {
        if (!grip) continue;
        grip.addEventListener('keydown', (e) => {
          const step = e.shiftKey ? 48 : 24;
          if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, step); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, -step); }
        });
        grip.addEventListener('dblclick', (e) => { e.preventDefault(); resetDock(); });
        grip.addEventListener('pointerdown', (e) => {
          if (e.button != null && e.button !== 0) return;
          try { camCtl.dismiss(); } catch (err) {}
          try { grip.setPointerCapture(e.pointerId); } catch (err) {}
          drag = { x: e.clientX, y: e.clientY, dockx: dockx, docky: docky, moved: false };
        });
        grip.addEventListener('pointermove', (e) => {
          if (!drag) return;
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
          dockx = drag.dockx; docky = drag.docky;
          nudge(dx, -dy);
        });
        grip.addEventListener('pointerup', () => {
          if (!drag) return;
          const moved = drag.moved;
          drag = null;
          const now = Date.now();
          if (!moved && now - lastTap < 400) { resetDock(); lastTap = 0; }
          else if (!moved) lastTap = now;
        });
        grip.addEventListener('pointercancel', () => { drag = null; });
      }
      // A pick in More folds the sheet once the button has acted, so nobody
      // has to press Hide after it. Blur, your video, and the host switches
      // fold too. A text field is not a button, so typing a start time never
      // folds it. The fold is saved closed, so a reload cannot open More.
      const moreSheet = document.getElementById('barmore');
      if (moreSheet) moreSheet.addEventListener('click', (e) => {
        if (!byPerson(e) || bar.classList.contains('collapsed')) return;
        const btn = e.target && e.target.closest ? e.target.closest('button') : null;
        if (!btn || !moreSheet.contains(btn)) return;
        // Hiding the sheet blurs a focused control inside it, so remember
        // that first and put the keyboard back on More.
        const returnFocus = moreSheet.contains(document.activeElement);
        apply(true);
        try { localStorage.setItem('gifos_meet_bar', '1'); } catch (err) {}
        if (returnFocus) toggle.focus();
      });
      // More closes the way a menu does: the toggle again, Escape (the
      // modal keydown handler), or a tap anywhere outside the sheet and the
      // bar. The tap still reaches what it landed on. A tap on the bar is
      // the bar's own (the toggle folds).
      const foldSheet = () => {
        if (bar.classList.contains('collapsed')) return false;
        const returnFocus = !!(moreSheet && moreSheet.contains(document.activeElement));
        apply(true);
        try { localStorage.setItem('gifos_meet_bar', '1'); } catch (err) {}
        if (returnFocus) toggle.focus();
        return true;
      };
      document.addEventListener('pointerdown', (e) => {
        if (bar.classList.contains('collapsed') || !byPerson(e)) return;
        const t = e.target;
        if (t && t.closest && (bar.contains(t) || t.closest('#reacttray'))) return;
        foldSheet();
      }, true);
      // Publish the bar's own height so the fixed overlays that hang from the
      // top (the chat panel) can start BELOW it instead of on top of it. It has
      // to be measured, not assumed: the bar wraps, and collapsing it changes
      // the height too. Observed rather than computed at open time, so a wrap
      // caused by a window resize or a button appearing mid-meeting (Admin,
      // Transcript, Share screen) moves it as well. Where ResizeObserver is
      // missing the variable stays unset and everything behaves exactly as it
      // did before — the fallback is the old bug, not a broken layout.
      // The dock sits at the bottom, so a panel that used to clear a top bar
      // starts at the top of the page instead.
      let lastDock = -1;
      function safeBottomPx() {
        let probe = document.getElementById('gifos-safe-b');
        if (!probe) {
          probe = document.createElement('div');
          probe.id = 'gifos-safe-b';
          probe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden';
          document.body.appendChild(probe);
        }
        return probe.offsetHeight || 0;
      }
      const setBarH = () => {
        try {
          const away = document.body.classList.contains('chrome-away');
          let atRest = safeBottomPx();
          if (bar.offsetHeight) {   // (else not on this page at all)
            // Where the dock RESTS: a fixed box's offsetTop skips the slide
            // transform, so there is nothing to wait out. Measured fresh each
            // time. Keeping the largest height ever seen let one stale reading
            // around a picture-in-picture float pin Record and Captions over
            // the system header and shrink the solo tile until a reload
            // (Nathan, 2026-10-19).
            // Home, not where a drag left it: installBar's left/top moves offsetTop too.
            const MV = window.GifOS && GifOS.meetViews;
            const home = MV && typeof MV.dockRest === 'function' ? MV.dockRest(document).top : 0;
            const rest = home > 0 ? home : (getComputedStyle(bar).position === 'fixed' ? bar.offsetTop : bar.getBoundingClientRect().top);
            atRest = Math.max(0, Math.min(window.innerHeight, Math.round(window.innerHeight - rest)));
          }
          const dock = away ? safeBottomPx() : atRest;
          document.documentElement.style.setProperty('--dockrest', atRest + 'px');   // the same while the bar has slid away
          document.documentElement.style.setProperty('--dockh', dock + 'px');
          if (dock !== lastDock) {
            lastDock = dock;
            // Record hangs off the dock: its header cap follows the new height.
            try { paintCallState(); } catch (e2) {}
          }
        } catch (e) {}
      };
      // iOS keeps the layout viewport tall and overlays the keyboard.
      // visualViewport is the part still visible. --kb is that covered band.
      const syncKb = () => {
        try {
          const vv = window.visualViewport;
          const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
          document.documentElement.style.setProperty('--kb', kb + 'px');
          document.documentElement.classList.toggle('kb-up', kb > 0);
        } catch (e) {}
      };
      window.__gifosKb = { sync: syncKb };
      // A wider dock can push Record/Captions back into their row (placeCallState).
      if (window.ResizeObserver) { try { new ResizeObserver(() => { setBarH(); try { paintCallState(); } catch (e2) {} }).observe(bar); } catch (e) {} }
      // A phone can hand over the new size before its layout has caught up
      // (around a float). Measure again once the frame after it has laid out.
      let barReT = 0;
      const barRemeasure = () => {
        if (barReT) cancelAnimationFrame(barReT);
        barReT = requestAnimationFrame(() => { barReT = requestAnimationFrame(() => { barReT = 0; setBarH(); try { paintCallState(); } catch (e) {} }); });
      };
      window.addEventListener('resize', () => { setBarH(); syncKb(); try { paintCallState(); } catch (e) {} barRemeasure(); });
      window.addEventListener('focus', barRemeasure);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) barRemeasure(); });
      if (window.visualViewport) {
        visualViewport.addEventListener('resize', () => { setBarH(); syncKb(); });
        visualViewport.addEventListener('scroll', syncKb);
      }
      const chatPanelEl2 = document.getElementById('chatpanel');
      if (chatPanelEl2 && window.MutationObserver) {
        try { new MutationObserver(setBarH).observe(chatPanelEl2, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
      }
      setBarH();
      syncKb();

      // FaceTime-style quiet. The power idle (IDLE_MS) is the camera, not the
      // controls. This one only tucks Live, Record, Captions, and the dock on
      // a phone, and a tap brings them back. More, chat, a tray, a waiting
      // list, or a dialog holds them up.
      const CHROME_IDLE_MS = GifOS.timings.CHROME_IDLE_MS; // 0.9.23b: calm after 3 s
      // THE CALL: the faces, the pane a shared app's frame stands in, the live captions, the Focus view. Only a tap that lands
      // on it is a wake. Everything else on the screen (a sheet, a dialog, a menu, a notice) stands over the call and takes
      // its own taps, always: it needs no name here. A dialog is never put inside these (test: rooms/wake-tap.js).
      const CALL = '#feed, #appmount, #livecap, body.view-focus #fsview';
      const onCall = (t) => !t || !t.closest || t === document.body || t === document.documentElement || !!t.closest(CALL);
      let chromeTimer = 0;
      let swallowClick = false;
      function phoneCall() {
        return window.matchMedia('(max-width: 700px), (max-height: 500px)').matches;
      }
      function callOpen() {
        const lob = document.getElementById('lobby');
        return !(lob && lob.classList.contains('show'));
      }
      // Something the bar itself opened: More, the reactions, a chooser, the view picker (until one is picked or it is closed).
      function barSheetOpen() {
        if (bar && !bar.classList.contains('collapsed')) return true;
        for (const id of ['reacttray', 'camchooser', 'micchooser', 'viewpick']) { const el = document.getElementById(id); if (el && !el.hidden && !(id === 'viewpick' && el.dataset.picked)) return true; }
        return false;
      }
      function chromeHeld() {
        if (!callOpen() || !phoneCall()) return true;
        // A service host alone keeps the link and the dock up to invite
        // people, as the desktop dock does (busy(): alone needs Invite).
        if (__C.model.room.BROADCAST() && document.body.classList.contains('bc-host') && __C.model.members.count() < 2) return true;
        if (barSheetOpen()) return true;
        const chat = document.getElementById('chatpanel');
        if (chat && chat.classList.contains('open')) return true;
        const wait = document.getElementById('waitlist');
        if (wait && !wait.hasAttribute('hidden') && wait.getClientRects().length) return true;
        // A tile's window is open: its controls are the screen, not chrome.
        if (window.__tileWin && window.__tileWin.isOpen()) return true;
        // Any dialog or sheet is open: nothing moves under a person who is reading it.
        if (GifOS.dialog.open()) return true;
        return false;
      }
      function showChrome() {
        const was = document.body.classList.contains('chrome-away');
        document.body.classList.remove('chrome-away');
        if (was) {
          try { paintCallState(); } catch (e) {}
          setBarH();
          // The dock slid back from under the screen: an open sheet or tray follows it to where it now stands, as placeDock
          // does. More opened by a click with no touch first (a screen reader, a switch, an automation) was placed against the
          // dock still slid away by chrome-away, 88 px lower, and stood 8 px above the window once the dock came back.
          try { placeDockPopovers(); } catch (e) {}
        }
        armChrome();
      }
      function hideChrome() {
        if (chromeTimer) clearTimeout(chromeTimer);
        chromeTimer = 0;
        if (chromeHeld() || document.body.classList.contains('chrome-away')) return;
        if (pressed()) { armChrome(); return; }   // not under a finger: a whole quiet spell later
        document.body.classList.add('chrome-away');
        // A view picker left open after its pick goes with the chrome.
        { const vpk = document.getElementById('viewpick'); if (vpk && !vpk.hidden && vpk.dataset.picked) { vpk.hidden = true; const fb = document.getElementById('fitbtn'); if (fb) fb.setAttribute('aria-expanded', 'false'); } }
        try { paintCallState(); } catch (e) {}
        setBarH();
      }
      function armChrome() {
        if (chromeTimer) clearTimeout(chromeTimer);
        chromeTimer = 0;
        if (chromeHeld() || document.body.classList.contains('chrome-away')) return;
        chromeTimer = setTimeout(hideChrome, CHROME_IDLE_MS);
      }
      // soft: a watched element changed, not a hand. It may end a hold, but
      // it does not restart a running quiet: a service host's dock rewrites
      // its class every 2 s (placeDock), so a phone host never went calm.
      function syncChrome(soft) {
        if (chromeHeld()) {
          if (chromeTimer) clearTimeout(chromeTimer);
          chromeTimer = 0;
          if (document.body.classList.contains('chrome-away')) showChrome();
          return;
        }
        if (soft && chromeTimer) return;
        if (!document.body.classList.contains('chrome-away')) armChrome();
      }
      // Waking on pointerdown reflows the header before pointerup. The click
      // is then aimed at .topchip (the gap the count button just left), so a
      // tap on the status chip never reaches it and the sheet stays shut.
      // Wake from the click instead: the target is already the control.
      let wakeOnClick = false;
      document.addEventListener('pointerdown', (e) => {
        // Every gesture starts clean: a swipe, a long press or a pinch ends with no click, so a flag
        // left by its pointerdown swallowed the next real tap anywhere.
        swallowClick = false; wakeOnClick = false;
        if (!callOpen() || !phoneCall()) return;
        if (!document.body.classList.contains('chrome-away')) return;
        const t = e.target;
        // What stands over the call is pressed, and the press wakes the controls too. So are the call's own controls that
        // never tuck: a tile's Open, the content area's tabs, tools and exit.
        if (!onCall(t) || t && t.closest && t.closest('.tile-open, .ct-bar, .ct-exit, .ctarea button')) {
          wakeOnClick = true;
          return;
        }
        // A tile of the Drag view is grabbed by the first touch (the drag handler of js/core/view/views.js listens for this very
        // pointerdown): the touch wakes the chrome and the drag still starts, so no tile needs a second try.
        if (t && t.closest && document.body.classList.contains('view-drag') && t.closest('[data-float]:not(.fl-rz)')) {
          wakeOnClick = true;
          return;
        }
        swallowClick = true;
        showChrome();
        try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
      }, true);
      document.addEventListener('click', (e) => {
        if (wakeOnClick) { wakeOnClick = false; showChrome(); }
        // The waking touch's own click, and no other: that click comes from a pointer (detail 1 and up). A press that comes with no
        // touch (a screen reader, a switch, a key: detail 0) is a real one: a touch that gave no click left it to be eaten.
        if (swallowClick && e.detail) {
          swallowClick = false;
          try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
          return;
        }
        // A phone's second tap on empty screen hides at once. A control,
        // and Open, keep the chrome. A desktop hides only on the timeout,
        // including a short window (IS_MOBILE is false there).
        if (!__C.model.consts.IS_MOBILE() || !callOpen() || !phoneCall()) return;
        if (document.body.classList.contains('chrome-away') || chromeHeld()) return;
        const t = e.target;
        if (!onCall(t) || t && t.closest && t.closest('button, a, input, select, textarea, label, .tile-open')) return;
        hideChrome();
      }, true);
      document.addEventListener('click', () => { try { syncChrome(); } catch (e) {} });
      document.addEventListener('keydown', () => {
        if (document.body.classList.contains('chrome-away')) showChrome();
        else syncChrome();
      });
      // A short desktop window matches the phone query too. Its mouse wakes
      // the dock on a move, as dock-calm does; a phone's touch still needs a tap.
      document.addEventListener('pointermove', (e) => {
        if (__C.model.consts.IS_MOBILE() || e.pointerType !== 'mouse' || !callOpen() || !phoneCall()) return;
        if (document.body.classList.contains('chrome-away')) showChrome();
        else if (chromeTimer) armChrome();
      }, { capture: true, passive: true });
      bar.addEventListener('transitionend', (e) => {
        if (e.propertyName !== 'transform' && e.propertyName !== 'opacity') return;
        if (!document.body.classList.contains('chrome-away')) setBarH();
      });
      const watchChrome = (el, filter) => {
        if (!el || !window.MutationObserver) return;
        new MutationObserver(() => { try { syncChrome(true); } catch (e) {} }).observe(el, { attributes: true, attributeFilter: filter });
      };
      watchChrome(document.getElementById('lobby'), ['class']);
      watchChrome(bar, ['class']);
      watchChrome(document.getElementById('chatpanel'), ['class']);
      watchChrome(document.getElementById('reacttray'), ['hidden']);
      watchChrome(document.getElementById('camchooser'), ['hidden']);
      watchChrome(document.getElementById('micchooser'), ['hidden']);
      watchChrome(document.getElementById('waitlist'), ['hidden']);
      // ---- THE BAR IS THE MEETING'S; IN A SHARED APP IT IS AWAY ----
      // What a person does inside the app's frame never reaches this page, so the bar stood over the app through its whole quiet
      // spell and took a press meant for the app (Camera, over a guess box). Going into the app (the mouse over its frame, a
      // press in it) puts the bar away at once, whatever holds its own clocks. The mouse, a press or a key on the meeting
      // brings it back. It keeps its place, and nothing makes room for it.
      const appFrame = () => { const b = document.body.classList, f = b.contains('has-app') && !b.contains('app-room') && !b.contains('solo-app') && document.querySelector('#appmount iframe'); return f && f.getClientRects().length ? f : null; };
      let called = 0, asked = false, onTop = false, overApp = false;
      const closeBarSheets = () => {
        const tray = document.getElementById('reacttray');
        if (tray && !tray.hidden) document.getElementById('reactbtn').click();
        foldSheet(); camCtl.close(); micCtl.close(false); closePick(false);
      };
      // Asked for on purpose, the bar outlasts the mouse crossing the app towards it, for one quiet spell; a press in the app still
      // puts it away. Asking is a press on bare meeting or, where the app is as wide as the window and there is no way round it,
      // the mouse going up to the top line. A press on a button there (Full screen, Help) was for that button.
      const call = (on) => { clearTimeout(called); called = on ? setTimeout(() => { called = 0; if (overApp) toApp(false); }, CHROME_IDLE_MS) : 0; };
      const toApp = (press) => {
        if (!appFrame() || !callOpen()) return;
        if (press) closeBarSheets();
        else if (called || barSheetOpen()) return;
        call(false);
        document.body.classList.add('in-app');
        hideChrome();
      };
      // KEYS A PERSON BROUGHT TO THE MEETING STAY THERE for one quiet spell. An app may take the focus by itself, at any time and as often
      // as it likes; Tab out of it would then lead nowhere. So within the spell a focus that goes to the app with neither a press in it
      // nor Tab behind it goes back to where the person had it. The press that moved it can be heard a moment later: the first time, two
      // frames are waited for that; an app found grabbing loses it at once from then on. (A browser gives no way to refuse the focus: an
      // app that grabs without a pause still gets some of the keys. The pointer and a finger always reach the bar.)
      let keysAt = 0, keysEl = null, tabbed = false, back = null, grabs = false;
      const keysHere = (e) => { back = null; if (performance.now() - keysAt > CHROME_IDLE_MS) grabs = false; keysAt = performance.now(); tabbed = e.type === 'keydown' && e.key === 'Tab'; if (e.type === 'focusin') keysEl = e.target; };
      const giveApp = () => { const f = appFrame(); keysAt = 0; grabs = false; if (f) f.focus(); };
      const stray = (f) => !!f && document.activeElement === f && !tabbed && performance.now() - keysAt <= CHROME_IDLE_MS;
      // back: the focus this page moves itself is no act of the person's, and the browser may say it late (after a press in the app)
      const takeKeys = (f) => { grabs = true; window.focus(); if (keysEl && keysEl.isConnected && keysEl !== f) { back = keysEl; keysEl.focus({ preventScroll: true }); } else f.blur(); };
      window.addEventListener('blur', () => {
        const f = appFrame(), at = keysAt;
        if (!stray(f)) return;
        if (grabs) setTimeout(() => { if (stray(appFrame())) takeKeys(f); }, 0);   // after the browser has finished this move
        else requestAnimationFrame(() => requestAnimationFrame(() => { if (keysAt === at && stray(appFrame())) takeKeys(f); }));
      });
      let pageAt = 0;
      const toMeeting = (e) => {
        if (e.target === appFrame() || (e.type === 'focusin' && e.target === back)) return;
        pageAt = performance.timeOrigin + e.timeStamp;
        if (e.type === 'pointermove' || e.type === 'pointerdown') overApp = false;
        if (e.type !== 'pointermove') keysHere(e);
        document.body.classList.remove('in-app');
      };
      document.addEventListener('pointerover', (e) => {
        const f = appFrame(), t = e.target;
        if (t === f) return;
        const top = !!(f && t && t.closest && t.closest('#tophead, #appbar'));
        if (top && !onTop) asked = f.getBoundingClientRect().width >= window.innerWidth - 8;
        else if (!top) asked = false;
        onTop = top;
        if (bar.contains(t)) call(false);
      }, true);
      // The hand is in the app's frame (runtime.js, THE HAND IS IN THE APP): this page gets no event of its own for that. It is the
      // browser's word, never the app's, so no app can call the bar away from under a person. A word older than what the hand did here
      // since is dropped, or it would take the bar from under it.
      document.addEventListener('gifos:hand', (e) => {
        const d = e.detail;
        if (e.target !== appFrame() || !(d.at >= pageAt)) return;
        overApp = true; onTop = false;
        if (asked) { asked = false; call(true); }
        if (d.press) { if (grabs) giveApp(); keysAt = 0; }
        toApp(d.press);
      });
      for (const ev of ['pointermove', 'pointerdown', 'keydown', 'focusin']) document.addEventListener(ev, toMeeting, { capture: true, passive: true });
      // THE KEYBOARD STAYS WITH THE APP when the mouse presses a meeting button: the button acts, and the next letter is still
      // the app's, not a shortcut (S shares the screen, V is the camera). What the button opened has the keys while it is open.
      // A press on anything else of the meeting, a text field, or Tab takes the keys to the meeting, shortcuts and all.
      const BTN = 'button, [role="button"], [role^="menuitem"]';
      let mouse = false, held = null, owed = false;
      document.addEventListener('pointerdown', (e) => {
        mouse = e.pointerType === 'mouse';
        const b = e.target && e.target.closest && e.target.closest(BTN);
        if (b) asked = false; else owed = false;
        call(!b && !!(e.target && e.target.closest) && !e.target.closest('.bar, input, textarea, select, a'));
      }, true);
      document.addEventListener('mousedown', (e) => {
        held = null;
        const f = appFrame(), b = mouse && f && document.activeElement === f && e.target.closest && e.target.closest(BTN);
        if (b) { held = b; e.preventDefault(); }
      }, true);
      const settleKeys = () => {
        const f = appFrame(), a = document.activeElement;
        if (!f) { held = null; owed = false; return; }
        if (barSheetOpen() || GifOS.dialog.open()) {
          if (held) owed = true;
          if (held && a === f) held.focus();   // Escape and the arrows work what was opened
          held = null;
          return;
        }
        held = null;
        if (!owed) return;
        owed = false;
        if (a && a !== document.body && !a.closest(BTN)) return;
        giveApp();
      };
      document.addEventListener('click', () => setTimeout(settleKeys, 0));
      document.addEventListener('keydown', (e) => { if (e.key === 'Tab') owed = false; else if (e.key === 'Escape') setTimeout(settleKeys, 0); }, true);
      window.__gifosChrome = { ms: CHROME_IDLE_MS, idle: hideChrome, show: showChrome, safeBottom: safeBottomPx, call: CALL };
      syncChrome();
      // A hold no watched element reports (a host's first viewer comes in, a
      // dialog closes) still ends: look once a second, softly.
      setInterval(() => { try { syncChrome(true); } catch (e) {} }, 1000);
    })();
    yield 3050; // 0.9.23b: calm after 3 s
    (function () {
      document.body.classList.toggle('desk-ptr', !__C.model.consts.IS_MOBILE());
      __C.act.stale('header'); // Meet's manifest says auto-hide; an app's manifest can say otherwise
      const bar = document.querySelector('.bar');
      let lastInput = Date.now();
      const wake = () => {
        lastInput = Date.now();
        document.body.classList.remove('dock-calm');
        try { GifOS.viewKit.calm(false); } catch (e) {}
      };
      // A WATCHING SURFACE (a /cast viewer, the Stage view, full screen) goes calm with the dock (a phone: with the
      // chrome tuck): every control and label leaves the picture, the version label stays (viewKit.calm). An unmute
      // prompt holds it; the tap-to-unblur note is never faded.
      function watchCalm(calm) {
        if (pressed()) { lifted = false; return false; }
        const b = document.body.classList;
        if (!calm && !b.contains('chrome-away')) return false;
        const castView = !!(GifOS.viewSurface && GifOS.viewSurface.name === 'cast') || b.contains('broadcast');
        const watching = (castView && !b.contains('bc-host')) || b.contains('view-stage') || !!document.fullscreenElement;
        if (!watching) return false;
        const um = document.getElementById('unmute');
        if (um && um.getClientRects().length && getComputedStyle(um).display !== 'none' && getComputedStyle(um).visibility !== 'hidden') return false;
        return true;
      }
      for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin']) {
        window.addEventListener(ev, wake, { capture: true, passive: true });
      }
      function busy() {
        if (__C.model.consts.IS_MOBILE() || document.hidden) return true; // a touch laptop wakes it on touchstart
        const n = __C.model.members.count();
        if (n < 2) return true; // alone needs Invite (0.9.23b: every larger room is calm too)
        if (joinVeilEl) return true;
        const b = document.body.classList;
        // 0.9.23b: a shared screen and a broadcast are calm too.
        for (const c of ['app-room', 'solo-app']) if (b.contains(c)) return true;
        if (!bar.classList.contains('collapsed')) return true; // More is open
        const vpk = document.getElementById('viewpick');
        if (vpk && !vpk.hidden && !vpk.dataset.picked) return true; // the view picker is open
        // A clicked button keeps focus, so only keyboard focus holds the dock.
        // (:focus-visible is Safari 15.4: an older engine throws on the selector and has no keyboard-focus signal, so it reads none)
        const kbFocus = (root, sel) => { try { return root.querySelector(sel); } catch (e) { return null; } };
        if (bar.matches(':hover') || kbFocus(bar, ':focus-visible')) return true;
        // Keyboard focus on a tile or its buttons keeps them (calm hides tile buttons too).
        if (document.querySelector('#feed .tile.menu') || kbFocus(document, '#feed :focus-visible')) return true;
        // A pressed state inside the folded More (Record on through a whole
        // service, Captions) is not something open; it never held the calm.
        if (bar.querySelector('[aria-expanded="true"], .on:not(#ccdock):not(#sharebtn):not(#stagebtn):not(#barmore .on)')) return true;
        const chat = document.getElementById('chatpanel');
        if (chat && chat.classList.contains('open')) return true;
        return GifOS.dialog.open();
      }
      setInterval(() => {
        let calm = false;
        try { calm = Date.now() - lastInput >= __C.model.door.dockCalmMs() && !pressed() && !busy(); } catch (e) {}
        if (calm !== document.body.classList.contains('dock-calm')) {
          document.body.classList.toggle('dock-calm', calm);
          const vpk = document.getElementById('viewpick');
          if (calm && vpk && !vpk.hidden && vpk.dataset.picked) { vpk.hidden = true; const fb = document.getElementById('fitbtn'); if (fb) fb.setAttribute('aria-expanded', 'false'); }
        }
        try { GifOS.viewKit.calm(watchCalm(calm)); } catch (e) {}
        // The header only goes while it is the plain count line.
        let head = calm;
        if (head) {
          const st = document.getElementById('status');
          head = !!st && st.dataset.kind === 'meeting' && !st.classList.contains('alert') && Date.now() >= __C.model.door.statusHoldUntil();
        }
        // A bot page has nobody to wake the header. The logo and the count
        // stay, or the page looks like it has only the transcribing mark.
        if (head && typeof __C.model.me.myStatus() !== 'undefined' && __C.model.me.myStatus().bot) head = false;
        if (head !== document.body.classList.contains('head-calm')) document.body.classList.toggle('head-calm', head);
      }, 250);
    })();
    yield 3053;
    const AUDIENCE_REACT_NAME = { '👏': 'claps', '👍': 'yes', '👎': 'no', '😂': 'laughs', '❤️': 'hearts' };
    yield 3055;
    let audienceReactFade = 0;
    // The burst over a tile (or the service stage). The stylesheet owns the
    // 1.6 s fade, so a second tap starts it again without a timer here.
    function flashReactBurst(parent, label) {
      if (!parent) return;
      let burst = parent.querySelector('.reactburst');
      if (!burst) { burst = document.createElement('div'); burst.className = 'reactburst'; parent.appendChild(burst); }
      burst.textContent = label;
      burst.classList.remove('show');
      void burst.offsetWidth;
      burst.classList.add('show');
    }
    // A face reaction the core took: it bursts on that person's tile ('' = my own).
    function paintFaceReact(emoji, who) {
      flashReactBurst(!who ? document.querySelector('.tile.me') : document.querySelector('.tile[data-peer="' + (window.CSS && CSS.escape ? CSS.escape(who) : who) + '"]'), emoji);
    }
    yield 3072;
    function paintAudienceReacts() {
      const host = document.getElementById('bc-reacts');
      if (!host) return;
      const now = Date.now();
      host.textContent = '';
      let any = false;
      let soon = Infinity;
      for (let i = 0; i < __C.model.consts.AUDIENCE_REACTS().length; i++) {
        const emoji = __C.model.consts.AUDIENCE_REACTS()[i];
        const row = __C.model.roster.audienceReactCounts().get(emoji);
        if (!row || row.n < 1 || now > row.until) continue;
        any = true;
        if (row.until < soon) soon = row.until;
        const slot = document.createElement('span');
        slot.className = 'bcslot';
        const pill = document.createElement('span');
        pill.className = 'bcreact';
        const n = row.n > 999 ? '999+' : String(row.n);
        pill.textContent = emoji + ' ' + n;
        const names = (row.who || []).map((x) => x.name);
        let label = n + ' ' + AUDIENCE_REACT_NAME[emoji];
        if (names.length) {
          const more = names.length - 2;
          label += ' from ' + (names.length === 1 ? names[0] : more > 0 ? names.slice(0, 2).join(', ') + ' and ' + more + ' other' + (more === 1 ? '' : 's') : names.join(' and '));
        }
        pill.setAttribute('aria-label', label);
        slot.appendChild(pill);
        if (names.length) {
          const line = document.createElement('span');
          line.className = 'bcwho';
          line.setAttribute('aria-hidden', 'true');
          line.textContent = names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '');
          slot.appendChild(line);
        }
        host.appendChild(slot);
      }
      host.hidden = !any;
      clearTimeout(audienceReactFade);
      if (soon < Infinity) audienceReactFade = setTimeout(paintAudienceReacts, Math.max(0, soon - now) + 40);
    }
    yield 3075;

    function focusOf(el) {
      return el.querySelector('input:not([type="hidden"]), select, textarea, button');
    }
    (function () {
      const btn = document.getElementById('reactbtn');
      const tray = document.getElementById('reacttray');
      if (!btn || !tray) return;
      const bar = document.querySelector('.bar');
      const more = document.getElementById('bartoggle');
      const shut = () => {
        tray.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-pressed', 'false');
        btn.classList.remove('on');
      };
      // Both popovers share the same slot above the dock. Opening one closes the other.
      if (more && more.onclick) {
        const openMore = more.onclick;
        more.onclick = function (ev) {
          if (bar && bar.classList.contains('collapsed')) shut();
          return openMore.call(this, ev);
        };
      }
      btn.onclick = () => {
        if (tray.hasAttribute('hidden')) {
          if (bar && more && !bar.classList.contains('collapsed')) more.click();
          // A service host answers hands and has none to raise (no dock hand,
          // no H), so the tray leaves ✋ out for them too.
          const rh = document.getElementById('react-hand');
          if (rh) rh.hidden = !canRaiseHand();
          tray.removeAttribute('hidden');
          placeDockPopovers();
          btn.setAttribute('aria-expanded', 'true');
          btn.setAttribute('aria-pressed', 'true');
          btn.classList.add('on');
        } else shut();
      };
      tray.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.id === 'react-hand') {
          if (!canRaiseHand()) return;
          const hand = document.getElementById('hand');
          if (hand) hand.click();
          return;
        }
        const label = b.getAttribute('data-burst');
        if (!label) return;
        // A service hides the gallery, so the same clap has to land on the
        // stage or the person who sent it never sees it. The count is what
        // everyone else sees: one pill per emoji, not one burst per person.
        if (__C.model.room.BROADCAST()) {
          flashReactBurst(document.querySelector('.tile.me'), label);
          flashReactBurst(document.getElementById('bc-react'), label);
          __C.act.audienceReact(label);
        } else __C.act.faceReact(label);
      });
    })();
    yield 3078;
    function armMeetDialogs() {
      const modals = document.querySelectorAll('.name-modal');
      for (const el of modals) {
        if (el.getAttribute('role') !== 'alertdialog') el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        const h = el.querySelector('h2, h3, h4');
        if (h) {
          if (!h.id) h.id = (el.id || 'dlg') + '-title';
          if (!el.getAttribute('aria-labelledby')) el.setAttribute('aria-labelledby', h.id);
        }
      }
      // Dismissal is NOT armed here. The page-wide handler (modalDismissBtn)
      // closes a dialog only through its own cancel/close button, so each
      // dialog's close logic runs, and a dialog with no such button (the
      // locked-room password prompt, the first-run name prompt) cannot be
      // dismissed into a stranded page.
      const obs = new MutationObserver((recs) => {
        for (const r of recs) {
          const el = r.target;
          if (!el.classList || !el.classList.contains('name-modal')) continue;
          const on = el.style.display === 'flex';
          if (on && !el._dlgOn) {
            el._dlgOn = true;
            const opener = document.activeElement;
            if (opener && opener !== document.body && !el.contains(opener)) el._opener = opener;
            if (!el.contains(document.activeElement)) {
              const f = focusOf(el);
              if (f && f.focus) f.focus();
            }
          } else if (!on && el._dlgOn) {
            el._dlgOn = false;
            const back = el._opener;
            el._opener = null;
            const a = document.activeElement;
            if (back && back.focus && (!a || a === document.body || el.contains(a))) back.focus();
          }
        }
      });
      for (const el of modals) obs.observe(el, { attributes: true, attributeFilter: ['style'] });
    }

    function paintControls() {
      // mic — one labeled control. The word is the action. There is no header Unmute pill.
      const muted = __C.model.me.myStatus().muted, micLocked = __C.model.me.amGloballyMuted();
      micBtn.classList.toggle('off', muted);
      micBtn.classList.toggle('locked', micLocked);
      micBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      const micWord = micLocked ? __G.pure.uiText('micHeld', 'Muted') : (muted ? __G.pure.uiText('unmute', 'Unmute') : __G.pure.uiText('mute', 'Mute'));
      micBtn.setAttribute('aria-label', micWord);
      // The dock word stays the screen's ("Mic"); the action is aria-label and title, the state is the colour.
      micBtn.title = micLocked
        ? (__C.model.door.modOf('me').mute.wait ? __C.model.me.micLockWords() : 'Muted for all' + (__C.model.door.modOf('me').mute.by ? ' by ' + __C.model.door.modOf('me').mute.by : '') + ' — someone else has to lift it')
        : (muted ? 'You are muted — tap to speak. Shortcut: Alt+A' : 'Your mic is on — tap to mute. Shortcut: Alt+A');
      if (unmuteBtn) {
        const lob = document.getElementById('lobby');
        const inCall = !(lob && lob.classList.contains('show'));
        unmuteBtn.hidden = !inCall || !muted;
      }
      // camera — the colour and the word are this person's consent (myStatus.blur),
      // never the blur the room is actually sending. A password or a viewer who
      // has not consented can keep the picture soft while the button stays on
      // the green they picked.
      camBtn.classList.toggle('off', __C.model.me.myStatus().camOff);
      camBtn.classList.remove('cam-max', 'cam-min');
      const lvl = __G.pure.blurLevel(__C.model.me.myStatus().blur);
      if (!__C.model.me.myStatus().camOff && lvl === 2) camBtn.classList.add('cam-max');
      if (!__C.model.me.myStatus().camOff && lvl === 1) camBtn.classList.add('cam-min');
      // The dock word stays the screen's (Video/Camera); the blur choice is the colour, aria-label and title.
      const chooser = document.getElementById('camchooser'), choosing = !!(chooser && !chooser.hidden);
      camBtn.setAttribute('aria-pressed', __C.model.me.myStatus().camOff ? 'false' : 'true');
      camBtn.setAttribute('aria-expanded', choosing ? 'true' : 'false');
      camBtn.setAttribute('aria-label', __C.model.me.myStatus().camOff
        ? (choosing ? __G.pure.uiText('camChooseAria', 'Choose how you appear') : 'Start video')
        : (lvl === 2 ? __G.pure.uiText('camMaxBlur', 'Max blur') : lvl === 1 ? __G.pure.uiText('camMinBlur', 'Min blur') : 'Stop video'));
      camBtn.title = __C.model.me.myStatus().camOff ? 'Camera off — tap to choose Max blur, Min blur, or No blur. Shortcut: Alt+V' : 'Camera on — tap to turn off. Shortcut: Alt+V';
      paintShare();
      try { paintBarIdle(); } catch (e) {}
      if (typeof paintLiveBadge === 'function') paintLiveBadge();
      try { __C.act.stale('onAir'); } catch (e) {}
      try { __C.act.stale('air'); } catch (e) {}
      try { paintClearNoPw(); } catch (e) {}
      paintAvState();
      // A no-password room whose host's signed plan lets viewers unblur: "Blur" (after this viewer tapped), and Report in
      // the More menu. Report asks first, points to the police / NCMEC and never takes content; it sends only the host's
      // credential id (reportClearHost), once per device per room.
      function paintClearNoPw() {
        const st = __C.model.blur.clearNoPwState();
        // Composite pictures (rows, the stadium, the Stage strip) carry many faces in one stream, so they are veiled
        // whole at the sender's Max: the Stage until this viewer taps, rows and the stadium until a tap under the full item.
        document.body.classList.toggle('cnp-veil-stage', !!st.mode && !st.tapped);
        document.body.classList.toggle('cnp-veil-rows', !!st.mode && !(st.mode === 'all' && st.tapped));
        let bar = document.getElementById('clearnopw-bar');
        // Report is in the More menu (beside License), never on this bar: only the viewer's own Blur is here.
        try { GifOS.viewKit.clearReportButton(__C, moreRow('room'), 'reportbtn', '', (cat, ref, notice) => __C.act.reportClearHost(cat, ref, notice)); } catch (e) {}
        if (!st.mode || !st.pic) { if (bar) bar.remove(); return; }   // no picture on the Stage to blur: no Blur button
        const T = (k, en) => __G.pure.uiText(k, en);
        // Blur sits inside the picture it clears (the Stage, else the largest face tile), at its top right and below the
        // top bar's measured bottom (--headh), so it never lands on a top-bar control.
        const host = clearBlurHost();
        if (!host) { if (bar) bar.remove(); return; }
        if (!bar) {
          bar = document.createElement('div');
          bar.id = 'clearnopw-bar';
          bar.innerHTML = '<button type="button" id="clearnopw-unblur"></button><button type="button" id="clearnopw-reblur"></button>';
          bar.querySelector('#clearnopw-reblur').onclick = (e) => { e.stopPropagation(); __C.act.blurAgain(); };
          bar.querySelector('#clearnopw-unblur').onclick = (e) => { e.stopPropagation(); __C.act.tapUnblur(); };
        }
        if (bar.parentNode !== host) host.appendChild(bar);
        // once per page: paintClearNoPw is declared afresh on every paintControls, so the mark lives on paintControls
        if (!paintControls.cnpResize) {
          paintControls.cnpResize = () => {
            const b = document.getElementById('clearnopw-bar'), h = b && clearBlurHost();
            if (!h) return;
            if (b.parentNode !== h) h.appendChild(b);
            placeClearBlur(b, h);
          };
          window.addEventListener('resize', paintControls.cnpResize);
        }
        const rb = bar.querySelector('#clearnopw-reblur');
        const w = T('clearBlurAgain', 'Blur');
        if (rb.textContent !== w) rb.textContent = w;
        rb.style.display = st.tapped ? '' : 'none';
        // Only avatar pictures on the Stage: no tile note offers the tap (a camera's tile does), so Unblur sits here.
        const ub = bar.querySelector('#clearnopw-unblur'), uw = T('clearUnblur', 'Unblur');
        if (ub.textContent !== uw) ub.textContent = uw;
        ub.style.display = !st.tapped && st.pic === 'avatar' && st.offer !== false ? '' : 'none';
        placeClearBlur(bar, host);
      }
      // The picture a viewer's Blur belongs to: the biggest Stage picture on top at its own centre (a Stage picture can be
      // laid out under another view), else the biggest face tile on the grid.
      function clearBlurHost() {
        const area = (el) => { if (!el.getClientRects().length) return 0; const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 40 ? r.width * r.height : 0; };
        // On top: some point of it is hit (a dialog or a note can cover its middle for a moment).
        const onTop = (el) => {
          const r = el.getBoundingClientRect();
          for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
            const at = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
            if (at && el.contains(at)) return true;
          }
          return false;
        };
        const pick = (sel, top) => {
          let best = null, most = 0;
          for (const el of document.querySelectorAll(sel)) { const a = area(el); if (a > most && (!top || onTop(el))) { best = el; most = a; } }
          return best;
        };
        const STAGE = '#stagefeed > .rowtile, [data-stageview], #grid > .tile.onstage';
        return pick(STAGE, true) || pick('#grid > .tile', true) || pick('[data-stageview], #grid > .tile.onstage', false) || pick(STAGE, false) || pick('#grid > .tile', false);
      }
      function placeClearBlur(bar, host) {
        const top = host.getBoundingClientRect().top;
        const headh = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--headh')) || 0;
        const v = Math.max(8, Math.ceil(headh - top) + 8) + 'px';
        if (bar.style.top !== v) bar.style.top = v;
      }
    }
    function paintAvState() {
      const bar = document.getElementById('avstate');
      const mic = document.getElementById('avmic');
      const cam = document.getElementById('avcam');
      if (!bar || !mic || !cam) return;
      const watching = __C.model.room.BROADCAST() && !(__C.model.bc.bcHostStored() || document.body.classList.contains('amadmin'));
      let muted = false, camOff = false, locked = false;
      try {
        if (!watching && typeof __C.model.me.myStatus() !== 'undefined' && __C.model.me.myStatus()) {
          muted = !!__C.model.me.myStatus().muted;
          camOff = !!__C.model.me.myStatus().camOff;
          if (__C.model.me.amGloballyMuted()) { muted = true; locked = true; }
        }
      } catch (e) {}
      mic.hidden = !muted;
      cam.hidden = !camOff;
      mic.textContent = locked ? 'Muted for everyone' : 'Microphone off';
      cam.textContent = 'Camera off';
      const show = muted || camOff;
      bar.hidden = !show;
      bar.className = show ? 'on' : '';
    }
    yield 3098;
    // THE SPEAKER CHOICE in More: only where a page can move the sound
    // (speakerChoices: setSinkId and more than one output). It opens the mic
    // pop-up's own element with the speaker rows alone. Where there is no
    // choice (no setSinkId, or one output: iOS) a line in its place says the
    // device's speaker plays.
    function paintSpkBtn() {
      const b = document.getElementById('spkbtn');
      const d = __C.model.media.devices(), none = !(d && d.speakers.length);
      if (b) b.hidden = none;
      // Where no speaker can be chosen, the same place says where the sound plays.
      const n = document.getElementById('spknote');
      if (n) n.hidden = !none;
    }
    // THE MIC BUTTON AND THE DEVICE CHOOSER (viewKit.micControls): a tap mutes and unmutes (act.mic); a press-and-hold, a
    // right-click or the Up arrow opens the microphone chooser; More > Speaker opens it with the speaker rows alone.
    const micCtl = GifOS.viewKit.micControls(__C, micBtn, { place: placeDockPopover }),
      // THE CAMERA BUTTON AND ITS CHOOSER (viewKit.camControls): a tap while the camera is off opens the chooser (Max blur,
      // Min blur, No blur, and the cameras), a tap while it is on turns it off (act.cam); a pick is act.camPick / act.camDevice.
      camCtl = GifOS.viewKit.camControls(__C, camBtn, { place: placeDockPopover, B: __L.bus });
    yield 3111;
    if (unmuteBtn) unmuteBtn.onclick = () => micBtn.onclick();
    yield 3121;
    // M and V match the desktop habit (Meet uses different chords; the letter
    // under a thumb is what a volunteer remembers). Never while typing.
    document.addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = (e.key || '').toLowerCase();
      // F (Full screen) has one handler, with the shortcut sheet's keys
      // below; a second one here toggled it open and shut on one press.
      if (k === 's') {
        // Share, as Zoom gives it a key: wherever this person has Share (the
        // dock, More, or More's stand-in beside the chat), never for a viewer
        // who has not been allowed to share.
        if (!document.querySelector('.bar') || document.querySelector('#lobby.show') || topNameModal()) return;
        if (!shareOffered()) return;
        e.preventDefault();
        document.getElementById('sharebtn').click();
        return;
      }
      if (k === 'c' || k === 'r' || k === 'h') {
        // Chat, Reactions and the hand, as Zoom and Meet give them keys.
        if (!document.querySelector('.bar') || document.querySelector('#lobby.show') || topNameModal()) return;
        if (k === 'h') {
          if (!canRaiseHand()) return;
          e.preventDefault();
          handBtn.click();
          return;
        }
        const btn = document.getElementById(k === 'c' ? 'chatbtn' : 'reactbtn');
        if (!btn || btn.offsetParent === null) return;
        e.preventDefault();
        btn.click();
        // Land where the next key does something: the message box, or the
        // first reaction (Escape closes either and comes back).
        if (k === 'c' && chatPanelOpen()) { const box = document.getElementById('chat-in'); if (box) box.focus(); }
        if (k === 'r') {
          const tray = document.getElementById('reacttray');
          const first = tray && !tray.hasAttribute('hidden') && tray.querySelector('button:not([hidden])');
          if (first) first.focus();
        }
        return;
      }
      if (k !== 'm' && k !== 'v') return;
      const btn = k === 'm' ? micBtn : camBtn;
      if (!btn || btn.offsetParent === null) return;
      e.preventDefault();
      btn.click();
    });
    // A service host has no hand to raise (theirs is hidden in More); a
    // viewer has it on the dock, and anyone in a small group can raise one.
    function canRaiseHand() {
      if (!handBtn || handBtn.style.display === 'none') return false;
      const svc = __C.model.room.BROADCAST();
      return !svc || !!(handBtn.parentElement && handBtn.parentElement.classList.contains('bar'));
    }
    // Share is offered when its button is not hidden by the room's rules;
    // folded under More (or moved there beside the chat) still counts.
    function shareOffered() {
      const b = document.getElementById('sharebtn');
      if (!b || document.body.classList.contains('app-room')) return false;
      if (b.getAttribute('aria-disabled') === 'true') return false;
      return b.classList.contains('inmore') || getComputedStyle(b).display !== 'none';
    }
    // ? lists the keys that work for this person right now (a viewer has
    // no mic or camera on the dock, so M and V are left out).
    const keysModal = document.getElementById('keys-modal');
    function openKeys() {
      const rows = [];
      // A grayed slot is shown but not usable, so its key is not listed.
      const usable = (b) => !!(b && b.offsetParent !== null && b.getAttribute('aria-disabled') !== 'true');
      if (usable(micBtn)) rows.push(['M', 'Mute or unmute']);
      if (usable(camBtn)) rows.push(['V', 'Choose Max blur, Min blur, or No blur, or turn video off']);
      const chatB = document.getElementById('chatbtn'), reactB = document.getElementById('reactbtn');
      if (usable(chatB)) rows.push(['C', 'Open or close the chat']);
      if (usable(reactB)) rows.push(['R', 'Open Reactions']);
      if (canRaiseHand()) rows.push(['H', 'Raise or lower your hand']);
      const fsB = document.getElementById('appfull');
      if (fsB && fsB.offsetParent !== null) rows.push(['F', 'Open or close Full screen']);
      if (shareOffered()) rows.push(['S', 'Share your screen, or stop sharing']);
      rows.push(['Esc', 'Close a sheet or the chat, then fold More']);
      rows.push(['Tab', 'Move through the controls, top to bottom']);
      rows.push(['Arrows', 'On the grip: move the controls']);
      rows.push(['?', 'Show this list']);
      const dl = document.getElementById('keys-list');
      dl.textContent = '';
      for (const [k, what] of rows) {
        const dt = document.createElement('dt'), kb = document.createElement('kbd'), dd = document.createElement('dd');
        kb.textContent = k; dt.appendChild(kb); dd.textContent = what;
        dl.appendChild(dt); dl.appendChild(dd);
      }
      keysModal.style.display = 'flex';
      queueMicrotask(syncModalFocus);
    }
    document.getElementById('keys-close').onclick = () => { keysModal.style.display = 'none'; };
    // One shortcut list: ? and Help's Keys open the same localized sheet
    // (toggleShortcutSheet); this older list stays for a caller that asks.
    document.getElementById('help-keys').onclick = () => {
      document.getElementById('help-modal').style.display = 'none';
      try { toggleShortcutSheet(true); } catch (e) { openKeys(); }
    };
    // Flip front/back camera (mobile convention): act.flipCamera (the core's gates; the media plane's re-grab does the
    // whole swap: same MediaStream identity, senders re-fed, blur pipe rebuilt).
    document.getElementById('flipcam').onclick = () => { __C.act.flipCamera(); };
    function wireMediaSession() {
      const ms = navigator.mediaSession; if (!ms || !ms.setActionHandler) return;
      const wire = (action, fn) => { try { ms.setActionHandler(action, fn); } catch (e) { /* action unsupported here */ } };
      wire('togglemicrophone', () => micCtl.tap());   // the OS control: no chooser out of sight
      wire('togglecamera', () => {
        if (!__C.model.me.myStatus().camOff) { camBtn.onclick(); return; }
        if (GifOS.host.hidden()) return;
        camBtn.onclick();
      });
      // The OS hang-up is the Leave button: a recording in flight is flushed
      // and handed over first, and the page stays on the card for it.
      wire('hangup', () => { if (!__C.act.leaveMeeting()) location.replace(homeHref()); });
      // Chrome auto-enters picture-in-picture for call sites that handle this —
      // flip away and the stage follows you as a floating tile. MUST route
      // through enterPip(): registering a second handler here used to CLOBBER
      // the ranked source picker (last setActionHandler wins) with a dumb
      // tile query that could float a black camOff tile.
      wire('enterpictureinpicture', () => { pipNote('ms-action'); awayFull(true); enterPip(false, true); });
      __C.act.stale('mediaSession');
    }
    // The blur slider: pick Max / Min / No blur directly. It records YOUR choice;
    // whether a tile actually goes clear is the room rule's meeting — when your
    // No blur can't show yet, the status line says exactly why.
    // A note under the blur buttons that goes away on its own.
    const BLUR_NOTE_MS = GifOS.timings.BLUR_NOTE_MS;
    let blurNoteTimer = 0;
    function blurNote(text) {
      const el = document.getElementById('blurnote');
      if (!el) return;
      clearTimeout(blurNoteTimer);
      el.textContent = text;
      el.hidden = !text;
      if (text) blurNoteTimer = setTimeout(() => { el.hidden = true; el.textContent = ''; }, BLUR_NOTE_MS);
    }
    yield 3141;
    // THE NO BLUR EXPLAINER. A No blur pick that a room rule still keeps blurred
    // opens a dialog the person closes, instead of a note that faded before it
    // was read. It says why (BLUR_WHY's words, the same as the tile note) and
    // what to do. For a room with no password: a Set room password button when
    // this person can set it (the Password button is theirs), otherwise who can.
    // The blur rule itself (blurHold) is unchanged. When it opens is the
    // meeting's (blurWhyAskable: one show per room in this tab, never over the
    // lobby or an end card); this draws it.
    function canSetRoomPw() {
      const pwb = document.getElementById('pwbtn');
      return !!pwb && !pwb.disabled;
    }
    function openBlurWhy(why) {
      const m = document.getElementById('blurwhy-modal');
      if (!m) return;
      const setPw = why === 'nopw' && canSetRoomPw();
      const todo = why === 'nopw'
        ? (setPw ? __G.pure.uiText('blurWhyDoSetPw', 'Set a room password to lift this.')
          : __G.pure.uiText('blurWhyDoAskAdmin', 'Ask the meeting host to set the room password, which will require everyone to re-enter the meeting with that password.'))
        : why === 'guests' ? __G.pure.uiText('blurWhyDoGuests', 'Ask the meeting host to lift it.')
        : why === 'forall' ? __G.pure.uiText('blurWhyDoForAll', 'Ask the person who blurred you to lift it.')
        : why === 'ready' ? __G.pure.uiText('blurWhyDoReady', 'Everyone here needs their camera on with No blur or a background effect.')
        : __G.pure.uiText('blurWhyDoNoAdmin', 'It clears when a host joins.');
      document.getElementById('blurwhy-text').textContent = __C.model.blur.whyWords(why, 'says');
      document.getElementById('blurwhy-do').textContent = todo;
      const pwBtn = document.getElementById('blurwhy-pw');
      pwBtn.style.display = setPw ? '' : 'none';
      m.dataset.why = why;
      m.style.display = 'flex';
      __C.act.markHeldNote();
      const first = setPw ? pwBtn : document.getElementById('blurwhy-ok');
      try { first.focus(); } catch (e) {}
    }
    // The meeting re-read why my No blur is held (hold: its reason, '' when nothing holds it; the core then opens the
    // explainer for a reason it asks about, openBlurWhy).
    function explainHeldVideo(hold) {
      // A dialog still up for a reason that no longer holds (HOSTHEREDLG: "until a host is here" while the host's signed claim had
      // landed a moment after the pick) is taken down at once, and its once-per-room mark with it: the person never read a true
      // word, and a later real hold may still say its own.
      const up = document.getElementById('blurwhy-modal');
      if (up && up.style.display === 'flex' && up.dataset.why && up.dataset.why !== hold) {
        up.style.display = 'none';
        __C.act.markHeldNote(true);
      }
    }
    function closeBlurWhy() {
      const m = document.getElementById('blurwhy-modal');
      if (m) m.style.display = 'none';
      try { if (camBtn && camBtn.focus) camBtn.focus(); } catch (e) {}
    }
    (function () {
      const ok = document.getElementById('blurwhy-ok');
      if (ok) ok.onclick = closeBlurWhy;
      const pw = document.getElementById('blurwhy-pw');
      if (pw) pw.onclick = () => { closeBlurWhy(); if (canSetRoomPw()) document.getElementById('pwbtn').click(); };
    })();
    // asked: the person picked this level themselves (the camera button's
    // chooser), so a hold on No blur is explained in the dialog.
    // The blur note fades in over the picture, unless the blur dialog already says it (it stays until dismissed).
    function showBlurNoteUnlessDialog(why) {
      const whyDlg = document.getElementById('blurwhy-modal');
      if (!(whyDlg && whyDlg.style.display !== 'none')) blurNote(why);
    }
    yield 3148;
    // Each choice is an explicit pick. A lobby or Go live opener supplies
    // then(); the dock pick turns the camera on at that level.
    const camChooserEl = document.getElementById('camchooser');
    const camPicks = camChooserEl ? Array.from(camChooserEl.querySelectorAll('button')) : [];
    for (const pick of camPicks) {
      pick.onclick = () => {
        const lvl = +pick.dataset.camBlur;
        const then = camCtl.then();
        const back = camCtl.anchor() || camBtn;
        camCtl.close();
        if (then) { then(lvl); try { if (back && back.focus) back.focus(); } catch (e) {} return; }
        camCtl.pick(lvl);
      };
    }
    if (camChooserEl) camChooserEl.addEventListener('keydown', (e) => {
      const buttons = Array.from(camChooserEl.querySelectorAll('button')).filter((b) => !b.disabled && !b.hidden && !(b.parentElement && b.parentElement.hidden));
      if (!buttons.length) return;
      const i = buttons.indexOf(document.activeElement);
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % buttons.length;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + buttons.length) % buttons.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = buttons.length - 1;
      if (next < 0) return;
      e.preventDefault();
      try { buttons[next].focus(); } catch (err) {}
    });
    document.addEventListener('pointerdown', (e) => {
      if (!camCtl.isOpen()) return;
      const t = e.target;
      if (t && t.closest && t.closest('#camchooser, #cam, #lob-cam, #lob-go')) return;
      camCtl.dismiss();
    }, true);
    // "Blur guests" (admin) — ONE room-wide order, modTable['*'].blur, on the
    // same signed table as the per-tile block (see modOf). It binds every
    // non-admin in the room, linked to me or not, and everyone who joins while
    // it stands; turning it off lifts it for all of them at once.
    const blurAllBtn = document.getElementById('blurall');
    yield 3156;
    function updateBlurAllBtn() {
      blurAllBtn.style.display = __C.model.door.amAdmin() ? '' : 'none';
      for (const li of document.querySelectorAll('#shortcutsheet .hostkey')) li.hidden = !__C.model.door.amAdmin(); // the host keys are listed for a host only
      if (!__C.model.door.amAdmin()) return;
      const on = __C.model.admin.guestsBlocked();
      blurAllBtn.classList.toggle('on', on);
      blurAllBtn.textContent = on ? __G.pure.uiText('unblurGuests', 'Unblur guests') : __G.pure.uiText('blurGuests', 'Blur guests');
    }
    blurAllBtn.onclick = () => {
      if (!__C.model.door.amAdmin()) return;
      const on = !__C.model.admin.guestsBlocked(); // flip: block all, or unblock all
      __C.act.moderate('*', 'blur', on);       // one entry, one flood, whatever the room's size
      updateBlurAllBtn();
      __C.act.say(on ? 'Blurred every guest.' : 'Unblurred every guest.');
    };
    // "Video off" (admin) — the harder hammer: kills every guest's camera
    // room-wide, not just blurs it. The same one room-wide order, modTable['*'].cam.
    const camAllBtn = document.getElementById('camall');
    yield 3160;
    function updateCamAllBtn() {
      camAllBtn.style.display = __C.model.door.amAdmin() ? '' : 'none';
      if (!__C.model.door.amAdmin()) return;
      const on = __C.model.admin.guestsCamOff();
      camAllBtn.classList.toggle('on', on);
      camAllBtn.textContent = on ? __G.pure.uiText('videoOn', 'Turn video on') : __G.pure.uiText('videoOff', 'Turn video off');
    }
    camAllBtn.onclick = () => {
      if (!__C.model.door.amAdmin()) return;
      const on = !__C.model.admin.guestsCamOff(); // flip: video off for all, or allow all
      __C.act.moderate('*', 'cam', on);        // one entry, one flood, whatever the room's size
      updateCamAllBtn();
      __C.act.say(on ? 'Turned every guest\'s video off.' : 'Guests may turn their video back on.');
    };
    // "Mute guests" (admin) — ONE room-wide order, modTable['*'].mute. Every
    // receiver drops a muted guest's voice (modOf), and an honest guest's mic
    // locks until an admin lifts it, for one guest from the tile or for all here.
    const muteAllBtn = document.getElementById('muteall');
    yield 3164;
    function updateMuteAllBtn() {
      muteAllBtn.style.display = __C.model.door.amAdmin() ? '' : 'none';
      if (!__C.model.door.amAdmin()) return;
      const on = __C.model.admin.guestsMuted();
      muteAllBtn.classList.toggle('on', on);
      muteAllBtn.textContent = on ? __G.pure.uiText('unmuteGuests', 'Unmute guests') : __G.pure.uiText('muteGuests', 'Mute guests');
    }
    muteAllBtn.onclick = () => {
      if (!__C.model.door.amAdmin()) return;
      const on = !__C.model.admin.guestsMuted();
      __C.act.moderate('*', 'mute', on);       // one entry, one flood, whatever the room's size
      updateMuteAllBtn();
      __C.act.say(on ? 'Muted every guest.' : 'Guests may unmute again.');
    };
    // "Allow screen share" (admin) — ONE room-wide grant, modTable['*'].share.
    // Off until the admin turns it on. A per-tile share order still wins when
    // it is later, so one guest can be stopped while the room is allowed, or
    // allowed while the room is not.
    const shareAllBtn = document.getElementById('shareall');
    yield 3168;
    function updateShareAllBtn() {
      if (!shareAllBtn) return;
      shareAllBtn.style.display = __C.model.door.amAdmin() ? '' : 'none';
      if (!__C.model.door.amAdmin()) return;
      const on = __C.model.admin.guestsMayShare();
      shareAllBtn.classList.toggle('on', on);
      shareAllBtn.textContent = on ? __G.pure.uiText('stopShares', 'Stop guest shares') : __G.pure.uiText('allowShare', 'Allow screen share');
    }
    if (shareAllBtn) shareAllBtn.onclick = () => {
      if (!__C.model.door.amAdmin()) return;
      const on = !__C.model.admin.guestsMayShare();
      __C.act.moderate('*', 'share', on);
      updateShareAllBtn();
      __C.act.say(on ? 'Guests may share their screen.' : 'Guests can no longer share their screen.');
    };
    yield 3184; // null | 'up' | 'down' | 'kick'
    function setVoteMode(m) {
      __C.act.setVoteMode(m);
      for (const k of ['up', 'down', 'kick']) document.body.classList.toggle('vm-' + k, __C.model.votes.mode() === k);
      // The sheet is how you got here. Leaving it up paints an opaque grid
      // over the faces you are about to tap. Fold it without changing the
      // saved "keep More open" preference.
      if (m) {
        const barEl = document.querySelector('.bar');
        const toggle = document.getElementById('bartoggle');
        if (barEl && toggle && !barEl.classList.contains('collapsed')) {
          barEl.classList.add('collapsed');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-label', __G.pure.uiText('more', 'More'));
          toggle.title = __G.pure.uiText('more', 'More');
          const word = toggle.querySelector('.dockword');
          if (word) word.textContent = __G.pure.uiText('more', 'More');
        }
      }
      const b = document.getElementById('votebanner');
      b.style.display = m ? 'flex' : 'none';
      if (m) {
        const need = __C.model.votes.tallies().need;
        const bannerKey = m === 'up' ? 'voteBannerUp' : m === 'down' ? 'voteBannerDown' : 'voteBannerKick';
        const bannerEn = m === 'up'
          ? 'Tap the green dot to vote someone ONTO the stage — at {n} votes they take it. Tap again to withdraw.'
          : m === 'down'
            ? 'Tap the ✕ on a stage panel to vote them OFF — at {n} votes they step down. Tap again to withdraw.'
            : 'Tap the ✕ to vote someone OUT of the room — a majority removes them. Tap again to withdraw.';
        document.getElementById('votebanner-text').textContent = __G.pure.uiText(bannerKey, bannerEn).replace('{n}', String(need));
      }
      __C.act.stale('tiles');
      paintStageVoteTargets();
    }
    // The row tile is gone while the strip shows them, so the same vote-off
    // mark sits on the stage picture. It still calls castVote.
    function paintStageVoteTargets() {
      for (const host of document.querySelectorAll('#stagefeed .rowtile')) {
        let box = host.querySelector('.stgvotes');
        if (__C.model.votes.mode() !== 'down' || __C.model.door.hasAdminRoom()) { if (box) box.remove(); continue; }
        if (!box) { box = document.createElement('div'); box.className = 'stgvotes'; host.appendChild(box); }
        const stg = __C.model.stage.ids().filter((id) => id !== __C.model.me.myId());
        const want = stg.map((id) => id + '|' + (__C.model.roster.rosterNames()[id] || '…') + '|' + (__C.model.roster.devOf()[id] && __C.model.votes.mine().down.has(__C.model.roster.devOf()[id]) ? 1 : 0)).join(',');
        if (box.dataset.sig === want) continue;
        box.dataset.sig = want;
        box.innerHTML = '';
        for (const id of stg) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'votedot';
          b.setAttribute('aria-label', 'Vote ' + (__C.model.roster.rosterNames()[id] || 'them') + ' off the stage');
          if (__C.model.roster.devOf()[id] && __C.model.votes.mine().down.has(__C.model.roster.devOf()[id])) b.classList.add('voted');
          b.addEventListener('click', (e) => { e.stopPropagation(); __C.act.castVote(id); paintStageVoteTargets(); });
          box.appendChild(b);
        }
      }
    }
    yield 3188;
    let closeVoteModal = () => { const m = document.getElementById('vote-modal'); if (m) m.style.display = 'none'; };
    document.getElementById('votebtn').onclick = () => {
      const m = document.getElementById('vote-modal');
      try { closeVoteModal(); } catch (e) {}
      m.style.display = 'flex';
      closeVoteModal = openModal(m, () => { m.style.display = 'none'; });
    };
    document.getElementById('vote-cancel').onclick = () => closeVoteModal();
    document.getElementById('vote-done').onclick = () => setVoteMode(null);
    for (const el of document.querySelectorAll('#vote-modal .voteopt')) {
      el.onclick = () => { closeVoteModal(); setVoteMode(el.dataset.vm); };
    }
    // One dismiss rule for every .name-modal. Escape and a backdrop tap run
    // the cancel control when one is visible. A locked-room password join
    // hides Close, so it stays until Join. A fork pick has no cancel.
    // Focus returns to the control that opened the dialog.
    function modalDismissBtn(el) {
      if (!el) return null;
      if (el.id === 'pw-modal' && el.dataset.mode === 'join') return null;
      // Terminal screens: Escape or a stray tap must not navigate away (left-modal's
      // Close leaves the page) or uncover a meeting that has ended.
      if (el.id === 'left-modal' || el.id === 'closed-modal') return null;
      // The No blur explainer is read, then closed with its own buttons.
      if (el.id === 'blurwhy-modal') return null;
      const buttons = el.querySelectorAll('button');
      for (const b of buttons) {
        if (b.style.display === 'none' || b.disabled) continue;
        const id = b.id || '';
        if (/-cancel$|-close$|-done$|-back$|-keep$/.test(id)) return b;
      }
      return null;
    }
    function modalFocusables(el) {
      const out = [];
      for (const n of el.querySelectorAll('button, a[href], input, select, textarea')) {
        if (n.disabled || n.tabIndex < 0) continue;
        if ((n.getAttribute('type') || '') === 'hidden') continue;
        if (n.style.display === 'none') continue;
        let hidden = false, p = n.parentElement;
        while (p && p !== el) { if (p.style.display === 'none') { hidden = true; break; } p = p.parentElement; }
        if (!hidden) out.push(n);
      }
      return out;
    }
    function topNameModal() {
      let top = null;
      for (const el of document.querySelectorAll('.name-modal')) {
        if (!el.isConnected || el.style.display === 'none') continue;
        top = el;
      }
      return top;
    }
    let modalTracked = null, modalOpener = null, modalOutside = null;
    function syncModalFocus() {
      const top = topNameModal();
      if (top && top !== modalTracked) {
        if (top.getAttribute('role') !== 'alertdialog') top.setAttribute('role', 'dialog');
        top.setAttribute('aria-modal', 'true');
        modalOpener = modalOutside;
        modalTracked = top;
        if (!top.contains(document.activeElement)) {
          const f = modalFocusables(top)[0];
          if (f) { try { f.focus(); } catch (e) {} }
        }
      } else if (!top && modalTracked) {
        const back = modalOpener;
        modalTracked = null; modalOpener = null;
        if (back && back.isConnected) { try { back.focus(); } catch (e) {} }
      }
    }
    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t && t.closest && !t.closest('.name-modal')) modalOutside = t;
    });
    document.addEventListener('click', (e) => {
      const top = topNameModal();
      if (top && e.target === top) {
        const b = modalDismissBtn(top);
        if (b) b.click();
      }
      queueMicrotask(syncModalFocus);
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      syncModalFocus();
      const top = topNameModal();
      if (e.key === 'Escape') {
        // The full-screen view sits over everything (z 60). When the
        // browser kept it out of real full screen, Escape reaches the page
        // and must close the view, not fold More beneath it.
        const fsv = document.getElementById('fsview');
        if (fsv && fsv.classList.contains('on')) {
          const x = document.getElementById('fsclose');
          if (x) { e.preventDefault(); x.click(); }
          return;
        }
        if (top) {
          const b = modalDismissBtn(top);
          if (b) { e.preventDefault(); b.click(); queueMicrotask(syncModalFocus); }
          return;
        }
        if (camCtl.isOpen()) {
          e.preventDefault();
          camCtl.dismiss();
          return;
        }
        if (micCtl.isOpen()) {
          e.preventDefault();
          micCtl.close(true);
          return;
        }
        const tray = document.getElementById('reacttray');
        if (tray && !tray.hasAttribute('hidden')) {
          e.preventDefault();
          tray.setAttribute('hidden', '');
          const rb = document.getElementById('reactbtn');
          if (rb) { rb.setAttribute('aria-expanded', 'false'); rb.setAttribute('aria-pressed', 'false'); rb.classList.remove('on'); try { rb.focus(); } catch (err) {} }
          return;
        }
        // An open More sheet is the top layer: it folds first, so Escape
        // always closes the menu the person just opened, and the dock does
        // not move under the pointer. Then an open chat closes, as a side
        // panel does in Meet and Zoom, and the keyboard lands back on Chat.
        const barEl = document.querySelector('.bar');
        if (barEl && !barEl.classList.contains('collapsed')) {
          const toggle = document.getElementById('bartoggle');
          if (toggle) { e.preventDefault(); toggle.click(); }
          return;
        }
        if (chatPanelOpen()) {
          e.preventDefault();
          closeChatToButton();
          return;
        }
        if (__C.model.votes.mode()) setVoteMode(null);
        return;
      }
      if (!top) {
        if (e.key !== 'Tab') return;
        const barEl = document.querySelector('.bar');
        const tray = document.getElementById('reacttray');
        if (!barEl) return;
        const trayOpen = !!(tray && !tray.hasAttribute('hidden'));
        const sheetOpen = !barEl.classList.contains('collapsed');
        const chooser = document.getElementById('camchooser');
        const chooserOpen = !!(chooser && !chooser.hidden);
        if (!trayOpen && !sheetOpen && !chooserOpen) return;
        const nodes = [];
        for (const n of barEl.querySelectorAll('button, a[href], input, select, textarea')) {
          if (n.disabled || n.hidden) continue;
          if (n.style && n.style.display === 'none') continue;
          if (n.hidden || (n.classList && n.classList.contains('inmore'))) continue;
          if (!sheetOpen && n.closest && n.closest('#barmore')) continue;
          if (!trayOpen && n.closest && n.closest('#reacttray')) continue;
          let hide = false, p = n.parentElement;
          while (p) {
            if ((p.hasAttribute && p.hasAttribute('hidden')) || (p.style && p.style.display === 'none')) { hide = true; break; }
            p = p.parentElement;
          }
          if (!hide) nodes.push(n);
        }
        if (chooserOpen) {
          for (const n of chooser.querySelectorAll('button')) {
            if (n.disabled || n.hidden) continue;
            nodes.push(n);
          }
        }
        if (nodes.length < 2) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        const inside = barEl.contains(document.activeElement) || (chooserOpen && chooser.contains(document.activeElement));
        if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); try { last.focus(); } catch (err) {} }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); try { first.focus(); } catch (err) {} }
        return;
      }
      const nodes = modalFocusables(top);
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || !top.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    });
    for (const el of document.querySelectorAll('.name-modal')) {
      if (el.getAttribute('role') !== 'alertdialog') el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
    }
    yield 3204;
    // ---- Invite: the one place every meeting link is made ----------------------
    // A meeting's room IS its URL and is host-less, so "sharing" is handing out
    // the link you already hold. The ONE governance choice is open vs a room you
    // run (admin). An admin room is a DIFFERENT room (its verifier is welded into
    // the address), so creating one is honestly a MOVE — we never yank you
    // silently (the old footgun where renaming stranded you), we explain it, and
    // if people are here with you we offer to drop the new link into this room's
    // chat so they can follow. Admin-room MINTING lives only here; the Admin
    // button is now sign-in + bans, and shows only inside an admin room.
    const invModal = document.getElementById('inv-modal');
    let closeInvModal = () => { invModal.style.display = 'none'; };
    function armCopiedLabel(btn, later) {
      const copied = __G.pure.uiText('invCopied', 'Copied ✓');
      const copy = __G.pure.uiText('invCopy', 'Copy');
      btn.textContent = copied;
      if (btn.dataset) btn.dataset.copied = '1';
      later(() => {
        // Resting label is Copy, the word this button ships with.
        if (btn.textContent === copied) btn.textContent = copy;
        if (btn.dataset) delete btn.dataset.copied;
      }, 2000);
    }
    function linkRowHtml() {
      return '<div class="inv-link"><textarea id="inv-url" readonly rows="1" spellcheck="false">' + __G.std.escapeHtml(inviteLinkForModal()) + '</textarea><div class="inv-btns"><button id="inv-copy" type="button" class="appear-primary">' + __G.std.escapeHtml(__G.pure.uiText('invCopy', 'Copy')) + '</button><button id="inv-share" type="button" class="appear-secondary" style="display:none">' + __G.std.escapeHtml(__G.pure.uiText('invShare', 'Share')) + '</button></div></div>';
    }
    // A meeting shares the viewer link (password stays off it). An app room
    // shares the room link it already holds.
    function inviteLinkForModal() {
      const isApp = __C.model.apps.ROOM().kind === 'app' || document.body.classList.contains('app-room');
      if (!isApp) {
        const v = __C.model.share.viewerShareUrl();
        if (v) return v;
      }
      return (shareUrl && shareUrl.value) || '';
    }
    yield 3218;
    function showInviteModal() {
      const body = document.getElementById('inv-body');
      const others = Math.max(0, __C.model.members.count() - 1);
      const ppl = others > 1 ? 'people' : 'person';
      // Same copy modal everywhere you can mint a link. An APP room gets its own
      // copy: a room you run is a meeting idea, so an app does not offer it.
      const isApp = __C.model.apps.ROOM().kind === 'app' || document.body.classList.contains('app-room');
      document.querySelector('#inv-modal h3').textContent =
        isApp ? __G.pure.uiText('invTitleApp', 'Share this app') : __C.model.room.BROADCAST() ? 'Share this broadcast' : __G.pure.uiText('invTitle', 'Share this meeting');
      // Close is the dialog's action: it stays on screen below the body, outside its scroll.
      document.getElementById('inv-actions').innerHTML = '<button id="inv-done" type="button" class="appear-secondary">' + __G.std.escapeHtml(__G.pure.uiText('invClose', 'Close')) + '</button>';
      if (isApp) {
        body.innerHTML = '<p>' + __G.pure.uiText('invApp', 'Send this link. They join you live inside this app.') + '</p>' + linkRowHtml();
      } else if (__C.model.door.hasAdminRoom() || __C.model.room.BROADCAST()) {
        // The link never carries the host password. Say that only to a reader
        // who holds the key. An open room has no verifier and no host password,
        // even while a capture makes hasAdminRoom() true. A member is told the
        // host admits people only while the waiting room is holding the door:
        // dhold is on and an admin is here (meetWait.blocks).
        const roomAv = (typeof __C.model.me.av() === 'undefined') ? null : __C.model.me.av();
        const holdsKey = document.body.classList.contains('amadmin')
          || (typeof __C.model.door.amAdmin() !== 'undefined' && !!__C.model.door.amAdmin())
          || (__C.model.bc.bcHostStored());
        let doorHolds = false;
        if (roomAv) { try { doorHolds = __C.model.door.meetWait().doorHeld(); } catch (e) { doorHolds = false; } }   // the core's door fact
        const line = !roomAv
          ? (__C.model.room.BROADCAST()
            ? __G.pure.uiText('invBcWatch', 'Send this link. People who open it are watching.')
            : __G.pure.uiText('invOpen', 'Send this link. Anyone who opens it can join this public majority-rules meeting.'))
          : __C.model.room.BROADCAST()
            ? (holdsKey
              ? __G.pure.uiText('invBcHost', 'Send this link. People who open it are watching. The host password stays with you.')
              : doorHolds
                ? __G.pure.uiText('invBcWait', 'Send this link. People who open it are watching. The host admits them.')
                : __G.pure.uiText('invBcWatch', 'Send this link. People who open it are watching.'))
            : (holdsKey
              ? __G.pure.uiText('invAdmHost', 'Send this link. People who open it can join this private meeting. The host password stays with you.')
              : doorHolds
                ? __G.pure.uiText('invAdmWait', 'Send this link. People who open it can ask to join this private meeting. The host admits them.')
                : __G.pure.uiText('invAdmJoin', 'Send this link. People who open it can join this private meeting.'));
        body.innerHTML = '<p>' + line + '</p>' + linkRowHtml();
      } else {
        body.innerHTML =
          '<p>' + __G.pure.uiText('invOpen', 'Send this link. Anyone who opens it can join this public majority-rules meeting.') + '</p>' +
          linkRowHtml() +
          '<button id="inv-mkadm" type="button" class="inv-more">' + __G.std.escapeHtml(__G.pure.uiText('invMk', 'Host a private meeting')) + '</button>' +
          '<div id="inv-adm-open" style="display:none">' +
            '<p>This makes a new room that you run. Name it, then set a host password only you know.</p>' +
            (others
              ? '<p>' + __G.pure.uiText('invWarnHere', 'The {n} people here stay in this room. Leave the box ticked to drop the new link in chat so they can follow.').replace('{n}', others) + '</p>'
              : '<p>' + __G.pure.uiText('invWarnSolo', 'You will switch to it now.') + '</p>') +
            '<input id="inv-adm-room" maxlength="64" placeholder="' + __G.std.escapeHtml(__G.pure.uiText('invRoomPh', 'Name this room')) + '" autocomplete="off" value="' + __G.std.escapeHtml(__C.model.room.room()) + '">' +
            '<label class="lob-pwlab"><b>Host password</b><small>Only you. People who join do not need it.</small></label>' +
            '<input id="inv-adm-pass" type="password" maxlength="64" placeholder="' + __G.std.escapeHtml(__G.pure.uiText('invAdminPh', 'Host password')) + '" autocomplete="new-password">' +
            '<label class="lob-pwlab"><b>Room password</b><small>Optional.</small></label>' +
            '<input id="inv-adm-guest" type="password" maxlength="64" placeholder="' + __G.std.escapeHtml(__G.pure.uiText('invGuestPh', 'Room password (optional)')) + '" autocomplete="new-password">' +
            (others ? '<label class="inv-check"><input type="checkbox" id="inv-adm-post" checked><span>Drop the new link in chat so they can follow.</span></label>' : '') +
            '<div class="appear-actions"><button id="inv-adm-back" type="button" class="appear-secondary">' + __G.std.escapeHtml(__G.pure.uiText('invBack', 'Back')) + '</button><button id="inv-adm-go" type="button" class="appear-primary">' + __G.std.escapeHtml(__G.pure.uiText('invGo', 'Create and switch')) + '</button></div>' +
          '</div>';
      }
      const copyBtn = document.getElementById('inv-copy');
      const shareInviteBtn = document.getElementById('inv-share');
      const inviteSharePayload = () => {
        const field = document.getElementById('inv-url');
        const url = (field && field.value) || inviteLinkForModal();
        return { title: isApp ? 'Join me on GifOS' : __C.model.room.BROADCAST() ? 'Watch my GifOS broadcast' : 'Join my GifOS meeting', text: 'Tap this link and you’re in:', url: url };
      };
      if (shareInviteBtn && navigator.share) {
        shareInviteBtn.style.display = '';
        shareInviteBtn.onclick = () => { navigator.share(inviteSharePayload()).catch(() => {}); };
      }
      if (copyBtn) copyBtn.onclick = () => {
        const u = document.getElementById('inv-url'); u.select();
        const text = u.value;
        try { document.execCommand('copy'); } catch (e) {}
        if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
        armCopiedLabel(copyBtn, setTimeout);
      };
      const done = document.getElementById('inv-done');
      if (done) done.onclick = () => closeInvModal();
      const mk = document.getElementById('inv-mkadm');
      const copyLooksPrimary = (on) => {
        if (!copyBtn) return;
        copyBtn.classList.toggle('appear-primary', on);
        copyBtn.classList.toggle('appear-secondary', !on);
      };
      if (mk) mk.onclick = () => {
        mk.style.display = 'none';
        if (done) done.style.display = 'none';
        document.getElementById('inv-adm-open').style.display = '';
        copyLooksPrimary(false);
        document.getElementById('inv-adm-pass').focus();
      };
      const back = document.getElementById('inv-adm-back');
      if (back) back.onclick = () => {
        document.getElementById('inv-adm-open').style.display = 'none';
        if (mk) mk.style.display = '';
        if (done) done.style.display = '';
        copyLooksPrimary(true);
      };
      const go = document.getElementById('inv-adm-go');
      if (go) go.onclick = async () => {
        const name = (document.getElementById('inv-adm-room').value || '');
        const pass = (document.getElementById('inv-adm-pass').value || '').trim();
        const chosen = (__G.link.roomName(String(name || '')) || __C.model.room.room() || '');
        if (!chosen) { document.getElementById('inv-adm-room').focus(); return; }
        if (!pass) { document.getElementById('inv-adm-pass').focus(); return; }
        const post = !!(document.getElementById('inv-adm-post') && document.getElementById('inv-adm-post').checked);
        const guest = (document.getElementById('inv-adm-guest').value || '').trim();
        // Subscriptions: an admin room needs a plan.
        go.disabled = true; go.textContent = 'Creating…';
        invModal.style.display = 'none';
        try {
          await showHostPwOnce(pass);   // shown once, never stored: save it now or it is gone
          await __C.act.createAdminRoom(chosen, pass, post, guest);
        } catch (err) {
          go.disabled = false; go.textContent = 'Create and switch';
          invModal.style.display = 'flex';
          __C.act.say('Could not create the room (' + ((err && err.name) || 'Error') + ').');
        }
      };
      for (const i of body.querySelectorAll('input[type=password]')) pwEye(i); // the mint's two fields get their eyes before first focus
      try { closeInvModal(); } catch (e) {}
      invModal.style.display = 'flex';
      // A tap (and the focus openModal gives the field) selects the whole link.
      const invField = document.getElementById('inv-url');
      if (invField && !invField.__selAll && typeof invField.addEventListener === 'function') {
        invField.__selAll = true;
        const selectAll = () => {
          try { if (typeof invField.select === 'function') invField.select(); } catch (e) {}
          try { if (typeof invField.setSelectionRange === 'function') invField.setSelectionRange(0, (invField.value || '').length); } catch (e) {}
        };
        invField.addEventListener('focus', selectAll);
        invField.addEventListener('mouseup', (e) => { try { e.preventDefault(); } catch (err) {} selectAll(); });
        invField.addEventListener('click', selectAll);
      }
      // Grow to the wrapped text. A hidden field reports no height, so this
      // runs after the card is shown, and again on the next frame and on resize.
      const fitInv = () => {
        const u = document.getElementById('inv-url');
        if (!u || typeof u.scrollHeight !== 'number') return;
        u.style.height = 'auto';
        u.style.height = u.scrollHeight + 'px';
      };
      fitInv();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fitInv);
      if (typeof window !== 'undefined' && !window.__invLinkFitOn && typeof window.addEventListener === 'function') {
        window.__invLinkFitOn = true;
        window.addEventListener('resize', () => {
          const m = document.getElementById('inv-modal');
          if (m && m.style.display !== 'none') fitInv();
        });
      }
      closeInvModal = openModal(invModal, () => { invModal.style.display = 'none'; });
    }
    yield 3235;   // the subscription code is loaded (always on)
    // The Subscription entry in More (Settings and help): opens the Subscription dialog.
    {
      const sb = document.getElementById('subbtn'); if (sb) sb.addEventListener('click', () => { if (window.GifOS && GifOS.rights && GifOS.rights.offer) GifOS.rights.offer(); });
      // THE LICENSE (docs/relay-lockdown.md "Meeting size: who decides"): anyone in a hosted room can read the room's
      // permissions. The relay is the source (joined.acl and the answer to {t:'aclq'}). A seat at the door asks when
      // this opens; a deep seat shows the last value it saw, with how old that value is. No push, no timer.
      GifOS.licenseView = (function () {
        function licenseAcl(a) { return GifOS.sub && GifOS.sub.aclFromSay ? GifOS.sub.aclFromSay(a) : null; }
        function licenseWords(view, o) {
          o = o || {};
          const t = o.t || function (k, en) { return en; };
          const fill = (s, map) => String(s).replace(/\{(\w+)\}/g, function (_, k) { return map[k] == null ? '' : String(map[k]); });
          if (o.open) return [t('licOpen', 'No people limit: open meetings have none')];
          const lines = [];
          if (!view || view.none) lines.push(fill(t('licNone', 'Standard room: up to {n} people'), { n: view && view.limit != null ? view.limit : 5 }));
          else if (view.limit == null) lines.push(t('licNoLimit', 'No people limit'));
          else lines.push(fill(t('licUpTo', 'Up to {n} people'), { n: view.limit }));
          if (view && view.clearStage) lines.push(t('licClearStage', 'Clear Stage video (hosted meetings)'));
          if (view && view.since) lines.push(fill(t('licSince', 'since {time}'), { time: typeof o.time === 'function' ? o.time(view.since) : String(view.since) }));
          return lines;
        }
        function licenseAge(at, now, t) {
          t = t || function (k, en) { return en; };
          const fill = (s, map) => String(s).replace(/\{(\w+)\}/g, function (_, k) { return map[k] == null ? '' : String(map[k]); });
          const s = Math.max(0, ((now || Date.now()) - at) / 1000);
          let when;
          if (!(at > 0) || s < 45) when = t('licAgoNow', 'just now');
          else if (s < 3600) when = fill(t('licAgoMin', '{n} min ago'), { n: Math.max(1, Math.round(s / 60)) });
          else if (s < 86400) when = fill(t('licAgoHour', '{n} h ago'), { n: Math.max(1, Math.round(s / 3600)) });
          else when = fill(t('licAgoDay', '{n} d ago'), { n: Math.max(1, Math.round(s / 86400)) });
          return fill(t('licAsOf', 'as of {when}'), { when: when });
        }
        function licenseShow(view, o) {
          const lines = licenseWords(view, o);
          if (o && o.open) return lines;
          if (o && o.socketed === false && o.at) lines.push(licenseAge(o.at, o.now, o.t));
          return lines;
        }
        function hosted() {
          try {
            return !!GifOS.link.read(location.pathname, '', location.hash).v;
          } catch (e) { return false; }
        }
        let last = null;
        const say = (k, en) => { try { return __G.pure.uiText(k, en); } catch (e) { return en; } };
        const clock = (ms) => { const d = new Date(ms), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); };
        function lines(socketed) {
          const S = GifOS.sub;
          const view = S && S.aclView ? S.aclView(licenseAcl(last)) : { limit: 5, none: true, since: null };
          return licenseShow(view, { t: say, time: clock, socketed: !!socketed, at: last && last.at, now: Date.now() });
        }
        // THE TICKET IS THE USE: this person's own plan here, as the core says it (model.room.license): idle, in use (and
        // what the meeting uses it for), or none. Nothing to choose: a plan is used when the meeting needs it.
        function planLines(L) {
          if (!L || !L.plan) return [];
          if (L.held && L.video) return [say('licVideo', 'Your plan is helping this meeting: video gets through firewalls, still end-to-end encrypted.')];
          // a once use (this entry's size or Stage right) frees the plan at once: the plan is idle here
          if (L.held && !L.once) return [say('licInUse', 'Your plan is in use in this meeting.')];
          return [say('licIdle', 'Your plan is not in use here. It is used only when a meeting needs it.')];
        }
        function paint(socketed) {
          const body = document.getElementById('lic-body');
          if (!body) return;
          body.textContent = '';
          for (const line of lines(socketed)) { const p = document.createElement('p'); p.textContent = line; body.appendChild(p); }
          let L = null; try { L = __C.model.room.license(); } catch (e) { L = null; }
          for (const line of planLines(L)) { const p = document.createElement('p'); p.className = 'lic-mine'; p.textContent = line; body.appendChild(p); }
        }
        function heard(a) {
          if (!a || !Number.isInteger(a.l)) { const m = document.getElementById('lic-modal'); if (m && m.style.display === 'flex') paint(socketedNow()); return; }
          last = { l: a.l, s: Number.isInteger(a.s) && a.s > 0 ? a.s : null, f: Number.isInteger(a.f) ? a.f : 0, at: Date.now() };
          const m = document.getElementById('lic-modal');
          if (m && m.style.display === 'flex') paint(true);
        }
        function socketedNow() { return __C.model.net.socketed(); }
        function open() {
          if (!hosted()) return false;
          const up = socketedNow();
          if (up) { try { __C.act.readRoomLicense(); } catch (e) {} }
          paint(up);
          const m = document.getElementById('lic-modal');
          if (m) m.style.display = 'flex';
          return true;
        }
        function close() { const m = document.getElementById('lic-modal'); if (m) m.style.display = 'none'; }
        const row = moreRow('room');
        if (row && !document.getElementById('licbtn')) {
          const b = document.createElement('button');
          b.type = 'button'; b.id = 'licbtn';
          b.textContent = say('licItem', 'License');
          b.title = say('licItem', 'License');
          b.hidden = !hosted();
          b.addEventListener('click', () => { try { open(); } catch (e) {} });
          row.appendChild(b);
        }
        if (!document.getElementById('lic-modal')) {
          const m = document.createElement('div');
          // The same dialog as the page's others (run.html #sub-modal: name-modal > name-box with head, body and actions;
          // dialog.js keeps the Close button outside the scroll), so Close wears the page's own button, not the browser's.
          m.id = 'lic-modal'; m.className = 'name-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'lic-title');
          m.style.display = 'none';
          const card = document.createElement('div'); card.className = 'name-box dlg';
          card.style.cssText = 'text-align:left;width:min(92vw,28rem);max-width:min(92vw,28rem)';
          const head = document.createElement('div'); head.className = 'dlg-head';
          const h = document.createElement('h3'); h.id = 'lic-title'; h.textContent = say('licItem', 'License');
          head.appendChild(h);
          const body = document.createElement('div'); body.id = 'lic-body'; body.className = 'dlg-body';
          const acts = document.createElement('div'); acts.className = 'dlg-actions';
          const x = document.createElement('button'); x.type = 'button'; x.id = 'lic-close'; x.textContent = say('subUpClose', 'Close');
          x.style.cssText = 'background:var(--surface,#1c1c2b);border:1px solid var(--border,#2a2a3f);color:var(--text,#e0e0f0)';
          x.addEventListener('click', close);
          acts.appendChild(x);
          card.appendChild(head); card.appendChild(body); card.appendChild(acts);
          m.appendChild(card);
          m.addEventListener('click', (e) => { if (e.target === m) close(); });
          document.body.appendChild(m);
        }
        // the relay's word as the core heard it (joined.acl, the answer to a License ask): the core says changed('license')
        __L.bus.on('license', () => heard(__C.model.room.aclSaid()));
        return { hosted: hosted, heard: heard, open: open, words: licenseWords, age: licenseAge, acl: licenseAcl, show: licenseShow, plan: planLines };
      })();
    }
    yield 3240;   // DEBUG=on only: a test reads the re-knock state
    function hideDialogs(ids) { for (const id of ids) { const d = document.getElementById(id); if (d) d.style.display = 'none'; } }
    // A viewer early for a scheduled service gets Add to calendar: a one-event
    // .ics with the viewer link, which a phone opens in its calendar.
    let bcCalUrl = null, bcCalFor = '';
    function paintBcCalendar(show) {
      const a = document.getElementById('bc-cal');
      if (!a) return;
      a.hidden = !show;
      if (!show) return;
      const at = __C.model.bc.bcStartAt(), link = __C.model.share.viewerShareUrl();
      if (bcCalFor === at + link) return;
      bcCalFor = at + link;
      const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const esc = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
      const noun = 'broadcast';
      const name = String(__C.model.room.LINK().room || '').trim();
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GifOS//Broadcast//EN', 'BEGIN:VEVENT',
        'UID:' + at + '-' + name.replace(/[^a-z0-9]/gi, '') + '@' + GifOS.env.host, 'DTSTAMP:' + stamp(Date.now()),
        'DTSTART:' + stamp(at), 'DTEND:' + stamp(at + 90 * 60000),
        'SUMMARY:' + esc((name ? name + ' · ' : '') + 'live ' + noun),
        'DESCRIPTION:' + esc('Watch here: ' + link), 'URL:' + link,
        'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc('The ' + noun + ' starts in 15 minutes'), 'END:VALARM',
        'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
      if (bcCalUrl) { try { URL.revokeObjectURL(bcCalUrl); } catch (e) {} }
      bcCalUrl = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
      a.href = bcCalUrl;
      a.download = (name || noun).replace(/[^\w.-]+/g, '-') + '.ics';
    }
    // The host's start time. The phone's own picker gives local time; the
    // link carries it as unix seconds, so every viewer reads it in theirs.
    const bcWhenIn = document.getElementById('bcwhen');
    function paintBcWhen() {
      const lbl = document.getElementById('bcwhen-lbl');
      const at = __C.model.bc.bcStartAt();
      if (lbl) lbl.textContent = at ? 'Starts ' + __G.pure.bcWhenWords(at, Date.now()) : 'Start time';
      if (bcWhenIn && at && document.activeElement !== bcWhenIn) {
        const d = new Date(at), z = (n) => String(n).padStart(2, '0');
        bcWhenIn.value = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes());
      }
    }
    if (bcWhenIn && __C.model.room.BROADCAST()) {
      bcWhenIn.onchange = () => {
        const ms = bcWhenIn.value ? new Date(bcWhenIn.value).getTime() : NaN;
        const secs = Number.isFinite(ms) ? String(Math.floor(ms / 1000)) : '';
        __C.act.broadcastAt(secs);
        paintBcWhen();
        try { __C.act.stale('status'); } catch (e) {}
      };
      paintBcWhen();
    }
    document.getElementById('copy').onclick = () => {
      shareUrl.select(); try { document.execCommand('copy'); } catch (e) {}
      if (navigator.clipboard) navigator.clipboard.writeText(shareUrl.value).catch(() => {});
    };
    document.getElementById('bc-link-copy').onclick = () => {
      const input = document.getElementById('bc-link-url');
      const btn = document.getElementById('bc-link-copy');
      if (input) { input.focus(); input.select(); try { document.execCommand('copy'); } catch (e) {} }
      if (navigator.clipboard && shareUrl.value) navigator.clipboard.writeText(shareUrl.value).catch(() => {});
      btn.textContent = 'Copied';
      setTimeout(() => { if (btn.textContent === 'Copied') btn.textContent = 'Copy'; }, 1600);
    };
    document.getElementById('closed-reload').onclick = () => location.reload();
    yield 3269;
    const leaveBtn = document.getElementById('leavebtn');
    const leaveAsk = document.getElementById('leave-ask');
    // A small group leaves on the red button. leaveMeeting() is already
    // immediate, which is what a hang-up and the test hook use. A service
    // still asks: you are live, and Stay puts the microphone back.
    if (leaveBtn) leaveBtn.onclick = () => {
      if (__C.model.room.BROADCAST()) {
        try { __C.act.holdLeaveAsk(); } catch (e) {}
        if (leaveAsk) leaveAsk.style.display = 'flex';
        return;
      }
      __C.act.leaveMeeting();
    };
    const leaveCancel = document.getElementById('leave-cancel');
    if (leaveCancel) leaveCancel.onclick = () => { if (leaveAsk) leaveAsk.style.display = 'none'; try { __C.act.releaseLeaveAsk(); } catch (e) {} };
    const leaveGo = document.getElementById('leave-go');
    if (leaveGo) leaveGo.onclick = () => { if (leaveAsk) leaveAsk.style.display = 'none'; __C.act.leaveMeeting(); };
    function shortcutBlocked() {
      for (const el of document.querySelectorAll('.name-modal')) {
        if (!el.isConnected || el.style.display === 'none') continue;
        return true;
      }
      return false;
    }
    const SHORTCUT_IDS = { KeyA: 'mic', KeyV: 'cam', KeyS: 'sharebtn', KeyC: 'chatbtn', KeyK: 'ccdock', KeyH: 'hand', KeyF: 'fitbtn', KeyQ: 'leavebtn', KeyW: 'whobtn', KeyI: 'appinvite', KeyY: 'appbtn', KeyU: 'votebtn', KeyL: 'pwbtn', KeyG: 'stagebtn', KeyR: 'recbtn', Comma: 'setbtn', KeyT: 'trbtn', KeyJ: 'agendabtn', Slash: 'apphelp', KeyM: 'muteall', KeyB: 'blurall', KeyX: 'camall', KeyP: 'shareall', KeyZ: 'replaybtn' };
    // The control an Alt chord presses, or null when that chord does nothing
    // for this person right now.
    function shortcutTarget(id) {
      const btn = document.getElementById(id);
      // A control inside More is still a shortcut while the sheet is folded
      // (a folded sheet hides its rows, not the button's own display). A
      // button hidden on its own (a viewer who cannot share, a host tool a
      // service hides) stays quiet, in More or not.
      if (!btn || (getComputedStyle(btn).display === 'none' && !btn.classList.contains('inmore'))) return null;
      // The host's room-wide tools are hidden for a guest, and their keys with them.
      if (/^(muteall|blurall|camall|shareall)$/.test(id) && btn.style.display === 'none') return null;
      return btn;
    }
    // The sheet lists only the keys that work for this person: a viewer
    // with no microphone or camera on the dock is not offered their keys.
    function paintShortcutSheet(el) {
      const codeOf = { '/': 'Slash', ',': 'Comma' };
      for (const li of el.querySelectorAll('li')) {
        const k = (li.querySelector('kbd') || {}).textContent || '';
        const m = /^Alt\+(.)$/.exec(k);
        let ok = true;
        if (m) {
          const id = SHORTCUT_IDS[codeOf[m[1]] || ('Key' + m[1].toUpperCase())];
          ok = !!(id && shortcutTarget(id));
        } else if (k === 'F') {
          const fb = document.getElementById('appfull');
          ok = !!(fb && getComputedStyle(fb).display !== 'none');
        }
        li.hidden = !ok;
      }
    }
    function toggleShortcutSheet(force) {
      const el = document.getElementById('shortcutsheet');
      if (!el) return;
      const open = el.style.display !== 'none';
      const show = force === true ? true : force === false ? false : !open;
      if (show) paintShortcutSheet(el);
      el.style.display = show ? 'flex' : 'none';
      if (show) {
        const b = document.getElementById('shortcut-cancel');
        if (b) { try { b.focus(); } catch (err) {} }
      }
    }
    const keysBtn = document.getElementById('keysbtn');
    if (keysBtn) keysBtn.onclick = () => toggleShortcutSheet(true);
    const shortcutCancel = document.getElementById('shortcut-cancel');
    if (shortcutCancel) shortcutCancel.onclick = () => toggleShortcutSheet(false);
    document.addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      if (e.key === '?' || (e.shiftKey && !e.altKey && e.code === 'Slash')) {
        if (__C.model.me.shortcutTyping(e)) return;
        e.preventDefault();
        toggleShortcutSheet();
        return;
      }
      if (!e.altKey && !e.shiftKey && e.code === 'KeyF' && !__C.model.me.shortcutTyping(e) && !shortcutBlocked()) {
        // Full screen, as Zoom and YouTube give it a key; F again closes.
        // It is the OS header's button, so it is the same key in every app.
        const lob = document.getElementById('lobby');
        const fb = document.getElementById('appfull');
        if (!fb || getComputedStyle(fb).display === 'none' || (lob && lob.classList.contains('show'))) return;
        e.preventDefault();
        fb.click();
        return;
      }
      if (!e.altKey || e.shiftKey || __C.model.me.shortcutTyping(e) || shortcutBlocked()) return;
      const id = SHORTCUT_IDS[e.code];
      if (!id) return;
      const btn = shortcutTarget(id);
      if (!btn) return;
      e.preventDefault();
      btn.click();
    });
    yield 3289;
    const leftRejoin = document.getElementById('left-rejoin');
    if (leftRejoin) leftRejoin.onclick = () => {
      let to = null;
      try { to = __C.model.room.rejoinHref() ? new URL(__C.model.room.rejoinHref(), location.href) : null; } catch (e) {}
      const here = location.pathname + location.search + location.hash;
      if (!to || to.origin !== location.origin || to.pathname + to.search + to.hash === here) { location.reload(); return; }
      // A hash-only change is not a load: reload after it (enterMeeting's rule).
      const samePage = to.pathname === location.pathname && to.search === location.search;
      location.replace(to.href);
      if (samePage) location.reload();
    };
    const leftClose = document.getElementById('left-close'); if (leftClose) leftClose.onclick = () => { location.href = homeHref(); };

    // ================= App-in-meeting =================
    // Any app can run INSIDE the meeting: one participant hosts it through the
    // app runtime and, unless that app set capabilities.multiplayer to false,
    // everyone else mounts it live (shared multiplayer state). An opted-out
    // app stays on the host's screen; other people watch, and their copy
    // does not sync or send actions. The meeting's audio/video/recording
    // stays wrapped around it. The app's
    // join info rides the SAME status heartbeat that keeps the room converged,
    // so late joiners pick it up automatically. This is the second entry point
    // to the exact same place as an app tab's "Meeting" toggle.
    //
    // GOVERNANCE (the room principle: anarchy is unavoidable in open rooms —
    // so DOM hackers get no edge over the honest buttons — and complete
    // control in admin rooms):
    //   run    open: anyone · admin: admins + people they granted ('app' mod)
    //   winner ONE app, deterministically: newest authorized ad (ts, then
    //          peer-id) that isn't tombstoned — the room can never split
    //   stop   open: anyone, attributed + reversible (sharer just re-shares)
    //          admin: sharer or a signed admin order (§SIG)
    //   hide   everyone, always — personal opt-out, commandeers nobody
    //   lead   the sharer's toggle over the app's manifest-declared ledRecords,
    //          enforced in the SHARER'S OWN runtime (host-authoritative — the
    //          one place no remote DOM hack can reach). Open rooms default
    //          communal; admin rooms default leading.
    const appMountEl = document.getElementById('appmount');
    // The app pane: the meeting's app runtime mounts an app here, and may take the status line for the runtime's words.
    __C.act.sink(appMountEl, { role: 'app', id: 'mount', status: statusEl });
    function paintSoloApp(on) { if (on) document.body.classList.add('solo-app'); else { document.body.classList.remove('solo-app'); document.documentElement.classList.remove('solo-app'); } }
    function paintTabTitle(t) { document.title = t; }
    function paintAppWho(t) { document.getElementById('appwho').textContent = t; }
    // Run app lives in the More sheet; left open it is a grid of buttons over the app. Fold it without rewriting the
    // saved preference.
    function foldBarForApp() {
      const barEl = document.querySelector('.bar');
      const toggle = document.getElementById('bartoggle');
      if (barEl && toggle && !barEl.classList.contains('collapsed')) {
        barEl.classList.add('collapsed');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', __G.pure.uiText('more', 'More'));
        toggle.title = __G.pure.uiText('more', 'More');
        const word = toggle.querySelector('.dockword');
        if (word) word.textContent = __G.pure.uiText('more', 'More');
      }
    }
    // The runtime calls window.__gifosPermissions on every app mount (host or
    // client). Wire it to the in-meeting Abilities chip so an app running inside
    // a meeting gets the SAME acknowledgement + per-app opt-out panel it gets in
    // its own tab — including when you JOIN a meeting where someone shares an app.
    // Closing a REQUIRED-setup gate here stops the shared app rather than the tab.
    if (window.GifOS && GifOS.perms) GifOS.perms.attach(document.getElementById('appperms'), { onLeave: function () { __C.act.stopApp(); }, skipCaps: function () { return __C.model.apps.appMode() === 'client' ? ['stage'] : []; } });
    yield 3305;
    // Also driven by the app-room beat below, so a copy that STOPS (the holder
    // left mid-transfer) stops claiming to be in progress.
    // The bar's own state: which stream it shows, and the percent it has shown (never walks back within one stream).
    const appCopyBar = { fid: null, shown: 0 };
    function appCopyPaint() {
      const el = document.getElementById('appcopy');
      const done = !appMountEl || appMountEl.querySelector('iframe') || __C.model.apps.appMode() !== 'client';
      const big = __C.act.appCopyPainted(!!done);   // the biggest stream still coming, or null
      if (!big) { if (el) el.remove(); appCopyBar.fid = null; appCopyBar.shown = 0; return; }
      if (big.fid !== appCopyBar.fid) { appCopyBar.fid = big.fid; appCopyBar.shown = 0; }
      const got = big.got, n = big.n;
      const box = el || (() => {
        const d = document.createElement('div');
        d.id = 'appcopy';
        d.innerHTML = '<div class="appcopy-t"></div><div class="appcopy-bar"><i class="appcopy-b"></i></div><div class="appcopy-h"></div>';
        appMountEl.appendChild(d);
        return d;
      })();
      const name = document.getElementById('appname').textContent || 'the app';
      // Every fragment is in, but b64decode + GIF decode still run (1.8s of the
      // 8.9s measured above). Saying 100% and then sitting there is the same
      // lie as saying nothing, so the last phase gets its own word.
      const whole = got >= n;
      appCopyBar.shown = Math.max(appCopyBar.shown, Math.max(1, Math.min(99, Math.round((got / n) * 100))));
      const pct = appCopyBar.shown;
      // n × FRAG_PART is the SEALED wire size (the app's base64 is ciphertext-
      // base64'd again on top), so it reads larger than the App GIF on disk.
      // Say "crossing", not the app's size — the wire cost is the honest number
      // here, and the decoded size is not knowable until the bytes land.
      const mb = (n * __C.model.net.net().FRAG_PART) / (1024 * 1024);
      box.querySelector('.appcopy-t').textContent = whole
        ? 'Opening ' + name + '…'
        : 'Copying ' + name + ' — ' + pct + '%';
      box.querySelector('.appcopy-b').style.width = (whole ? 100 : pct) + '%';
      box.querySelector('.appcopy-h').textContent = whole
        ? 'Unpacking it on this device.'
        : 'About ' + mb.toFixed(1) + ' MB crossing from someone already in the room — it comes over once, then it is yours.';
    }
    yield 3313;

    // ---- THE TAB'S ICON ------------------------------------------------
    // This page is the MEETING page wearing the runner's hat, so its <head>
    // link is the meeting's video camera — right for a room, wrong for a solo
    // app whose title already reads "<app> — GifOS". A solo entry wears the
    // app's own ornament: the SAME stripForDisplay bytes the app bar paints.
    // The ornament rule holds here — the picture is never the file — so an
    // unstripped GIF falls back to the package glyph rather than hand the tab
    // a packed archive to fetch and decode for 16 pixels.
    // Solo ONLY: in a meeting the tab IS the room, camera and all.
    function setAppFavicon(href, type) {
      if (!document.body.classList.contains('solo-app')) return;
      try {
        // Replace the node instead of assigning .href — a browser re-reads the
        // icon on insertion, and an in-place href change is not always noticed.
        const link = document.createElement('link');
        link.rel = 'icon';
        link.type = type || 'image/svg+xml';
        link.href = href || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%93%A6%3C/text%3E%3C/svg%3E";
        document.querySelectorAll('link[rel~="icon"]').forEach((el) => el.remove());
        document.head.appendChild(link);
      } catch (e) {}
    }

    // The bar shows the app's GIF beside its name — the file IS the app, and
    // on a guest's screen the thumbnail doubles as proof the bytes have
    // arrived (they are the exact bytes Steal copies). The host and every
    // guest read the same name.
    let appGifUrl = null;
    function setAppGif(bytes, name) {
      if (!bytes || !bytes.length) return;
      const img = document.getElementById('appgif');
      // Display-only <img>: strip the packed filesystem (gifos-gif.js
      // stripForDisplay — sanctioned for exactly this) so the app-bar icon
      // blobs the animation, not a 20 MB archive the decoder must step over.
      let stripped = false;
      const full = bytes;
      try { if (GifOS.gif && GifOS.gif.stripForDisplay) { bytes = GifOS.gif.stripForDisplay(bytes); stripped = true; } } catch (e) {}
      if (appGifUrl) { try { URL.revokeObjectURL(appGifUrl); } catch (e) {} }
      appGifUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
      img.src = appGifUrl; img.alt = name || 'App'; img.title = name || 'App';
      // The tab takes the same blob: one object URL, revoked and re-pointed
      // together above. Only ever the STRIPPED bytes.
      if (stripped) setAppFavicon(appGifUrl, 'image/gif');
      img.style.display = 'block';
      if (GifOS.viewKit && GifOS.viewKit.armAppGif) GifOS.viewKit.armAppGif(img, full, () => { const b = document.getElementById('appsave'); if (b && b.style.display !== 'none') b.click(); });
    }
    function showAppPane(name, who) {
      __C.act.surface({ appPaneOn: true }); __C.act.surface({ appPaneName: name || 'App' });
      document.body.classList.add('has-app');
      try { window.__meetRelayout(); } catch (e) {}
      document.getElementById('appname').textContent = name || 'App';
      document.getElementById('appwho').textContent = who || '';
      paintInviteSlot();
      paintAloneCard();
      paintHelpTip();
      // ONE RUNTIME: app-PINNED rooms never show unmount affordances — the room
      // IS the app (belt for updateAppButtons' braces; that runs on beats).
      if (__C.model.apps.ROOM().appPinned) { document.getElementById('appstop').style.display = 'none'; document.getElementById('apphide').style.display = 'none'; }
      // Data-ownership chrome (migrated from run.html): Save for every app
      // posture in an app context; Steal for guests (your own copy is already
      // yours when you're the owner).
      if (__C.model.apps.ROOM().kind === 'app') document.getElementById('appsave').style.display = '';
      refreshStealBtn();
      refreshAudioBtn();
    }
    // TALK — the app host's switch, a piece of DATA on the data channel. (Named
    // Talk, not Audio: an app has its own sounds; this is about people talking.)
    // An app-pinned room starts dark: no call layer, the meeting bar hidden.
    // Nothing in the UI ever opened that loop (0.9.12): the plumbing was all
    // there and the only test drove #cam with a programmatic click, which a
    // hidden button answers. The switch is `audio` on the host's app ad
    // (myStatus.app, the same status beat that carries the share itself), so
    // guests read it from the ad that won findSharedApp() — the host's word,
    // by construction, with no new identity plumbing. On: the bar shows and
    // everyone controls their OWN mic (lateMedia asks for audio only here —
    // an app room never touches a camera). Off: every mic goes quiet and the
    // bar folds away; a guest cannot unmute. An app room has no video.
    function roomAudioOn() { return __C.model.room.talkOn(); }   // the core's reading of the host's switch
    function refreshAudioBtn() {
      const b = document.getElementById('appaudio');
      // Only once the host's ad EXISTS: the switch is a flag on that ad, and
      // appMode turns 'host' a beat before the ad is minted — a tap in that
      // window would be silently lost. The mint below refreshes right away.
      const show = __C.model.apps.ROOM().kind === 'app' && !__C.model.apps.ROOM().solo && document.body.classList.contains('app-room') && __C.model.apps.appMode() === 'host' && !!__C.model.me.myStatus().app;
      b.style.display = show ? '' : 'none';
      paintTalkBtn();
    }
    function paintTalkBtn() {
      const b = document.getElementById('appaudio');
      const on = roomAudioOn();
      b.textContent = on ? __G.pure.uiText('barTalkOn', 'Talk: on') : __G.pure.uiText('barTalkOff', 'Talk: off');
      b.title = __G.pure.uiText('barTalkTip', 'Talk with the people in this app — when on, everyone here gets their own mic control (host only)');
      b.classList.toggle('on', on);
    }
    function applyRoomAudio() {
      const on = roomAudioOn();
      const was = document.body.classList.contains('audio-on');
      document.body.classList.toggle('audio-on', on);
      if (!on) __C.act.roomTalkOff();   // the host turned the room quiet: the core takes my mic with it
      if (was !== on) { refreshAudioBtn(); if (!on) __C.act.say(__G.pure.uiText('barTalkHostOff', 'The app host turned Talk off.')); }
    }
    document.getElementById('appaudio').onclick = () => {
      if (!__C.act.appTalk(!roomAudioOn())) return;   // the core flips Talk (host only) and sends my status
      applyRoomAudio(); refreshAudioBtn();
      __C.act.say(__C.model.me.myStatus().app.audio ? __G.pure.uiText('barTalkOnStatus', 'Talk is on — everyone here can turn on their mic.') : __G.pure.uiText('barTalkOffStatus', 'Talk is off — every mic is quiet.'));
    };
    function refreshStealBtn() {
      document.getElementById('appsteal').style.display = (__C.model.apps.ROOM().kind === 'app' && __C.model.apps.appMode() === 'client') ? '' : 'none';
    }
    yield 3325;
    function openAppHelp() {
      if (!(__C.model.apps.soloCtl() || __C.model.apps.appHostCtl() || __C.model.apps.appClientCtl()) && !__C.model.apps.ROOM().solo) { openMeetHelp(); return; }
      const H = window.GifOS && GifOS.help;
      const ctxName = (document.getElementById('appname').textContent || '').trim();
      const md = (H && H.withOsFooter) ? H.withOsFooter(__C.model.apps.currentAppHelpMd(), __C.model.apps.currentAppCredits(), { from: 'app Help window', name: ctxName }) : (__C.model.apps.currentAppHelpMd() || '');
      const parsed = (H && H.parse) ? H.parse(md) : { title: '', html: '' };
      const titleEl = document.getElementById('apphelp-title');
      const bodyEl = document.getElementById('apphelp-body');
      const name = (document.getElementById('appname').textContent || '').trim();
      titleEl.textContent = parsed.title || name || 'Help';
      bodyEl.innerHTML = parsed.html || ((H && H.render) ? H.render(md) : '');
      if (!bodyEl.innerHTML) bodyEl.textContent = md;
      const modal = document.getElementById('apphelp-modal');
      modal.style.display = 'flex';
      bodyEl.scrollTop = 0;
    }
    document.getElementById('apphelp').onclick = openAppHelp;
    // The DOCUMENT takes the screen and body.app-full gives the pane the glass —
    // fullscreening the pane itself banished every modal on this page into the
    // dark behind the top layer (see #appbar .fs-btn above). Where the browser
    // has no element fullscreen (iPhone Safari), this same button opens the
    // in-page filmstrip, which is what the old dock button did.
    (function wireAppFull() {
      const fb = document.getElementById('appfull');
      const FS = window.GifOS && GifOS.fullscreen;
      if (FS && FS.supported()) {
        const repaint = FS.attach(fb, document.documentElement, {
          // app-full is an APP filling the glass: a meeting with no app that takes the screen keeps its own layout (Scroll scrolls)
          // (the Stage view places the app itself, as one of its tabs: it never hands the app the glass)
          fill: 'app-full', fillIf: () => document.body.classList.contains('has-app') && window.__meetView !== 'stage', words: true,
          on: () => FS.active() === document.documentElement && !fsQuiet(),   // the quiet full screen still offers Full screen (the filmstrip)
          enterLabel: __G.pure.uiText('fullScreen', 'Full screen'), exitLabel: __G.pure.uiText('leaveFullScreen', 'Leave full screen') });
        // An app bar is nine buttons: the glyph comes back while an app is up.
        if (repaint && window.MutationObserver && document.body) {
          try { new MutationObserver(() => { try { repaint(); } catch (err) {} }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
        }
        return;
      }
      if (!fb) return;
      fb.dataset.fsMode = 'inpage';
      fb.style.display = '';
      fb.addEventListener('click', (e) => {
        e.preventDefault();
        if (fsview.classList.contains('on')) closeFsView();
        else openFsView('auto');
      });
      paintInPageFull();
    })();
    // ONE-ROW APP BAR ON A PHONE (0.9.24 hotfix). 0.9.23's bar grew to three
    // rows at 390 px (16 px buttons, the app's name, a full-width "on this
    // device" line). Where the app bar is the page's only bar (solo app, app
    // room) and it is narrow, the GifOS link, the app, Invite and the OS
    // header's own Help and Full screen keep the row; the rest moves into a
    // "⋯" menu: the same buttons, same handlers.
    (function wireAppMore() {
      const abar = document.getElementById('appbar');
      if (!abar) return;
      const orig = Array.from(abar.children);
      const more = document.createElement('button');
      more.type = 'button'; more.id = 'appmore'; more.textContent = '⋯';
      more.title = __G.pure.uiText('more', 'More'); more.setAttribute('aria-label', more.title);
      more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
      const menu = document.createElement('div');
      menu.id = 'appmenu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
      // A phone's app covers the meeting's top row, view button and all: the folded bar carries its own view button.
      const view = document.createElement('button');
      view.type = 'button'; view.id = 'appview'; view.className = 'appview';
      view.title = __G.pure.uiText('viewPickTip', 'Change the view (Alt+F)'); view.setAttribute('aria-label', __G.pure.uiText('viewPick', 'View'));
      view.setAttribute('aria-haspopup', 'dialog'); view.setAttribute('aria-controls', 'viewpick');
      view.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>';
      view.addEventListener('click', (e) => { e.stopPropagation(); const fb = document.getElementById('fitbtn'); if (fb) fb.click(); });
      abar.appendChild(view); abar.appendChild(more); abar.appendChild(menu);
      // An app shared in a meeting keeps only its name, Help and Full screen on the row: the meeting has its own
      // Invite, and Hide, Stop and the rest are one tap away in the menu, each a full-size target.
      const inMeeting = () => { const b = document.body.classList; return b.contains('has-app') && !b.contains('solo-app') && !b.contains('app-room'); };
      const keep = (el) => el.classList.contains('brand') || (inMeeting() ? ['appgif', 'appname', 'apphelp', 'appfull'] : ['appgif', 'appname', 'appinvite', 'apphelp', 'appfloat', 'appfull']).includes(el.id);
      const placeMenu = () => {
        const r = more.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 6) + 'px';
        menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
        menu.style.left = 'auto';
      };
      const setOpen = (on) => {
        menu.hidden = !on; more.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) placeMenu();
      };
      function fit() {
        const b = document.body.classList;
        // A phone folds a meeting's app bar at every width (on its side too): one row, the view button on it.
        const fold = abar.clientWidth > 0 && (((b.contains('solo-app') || b.contains('app-room')) && abar.clientWidth <= 720) || (inMeeting() && __C.model.consts.IS_MOBILE()));
        const how = fold ? (inMeeting() ? 'm' : 's') : '';
        if (how === (abar.dataset.foldHow || '')) return;
        for (const el of orig) abar.insertBefore(el, more);
        delete abar.dataset.fold; delete abar.dataset.foldHow; setOpen(false);
        if (fold) abar.insertBefore(view, more);
        if (fold) { for (const el of orig) if (!keep(el)) menu.appendChild(el); abar.dataset.fold = '1'; abar.dataset.foldHow = how; }
      }
      more.addEventListener('click', (e) => { e.stopPropagation(); setOpen(menu.hidden); });
      // A pick runs its own handler first, then the menu closes.
      menu.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('button')) setTimeout(() => setOpen(false), 0); });
      document.addEventListener('click', (e) => { if (!menu.hidden && !(e.target && e.target.closest && e.target.closest('#appmenu, #appmore'))) setOpen(false); }, true);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) setOpen(false); });
      window.addEventListener('resize', () => { if (!menu.hidden) placeMenu(); });
      try { new ResizeObserver(() => { try { fit(); if (!menu.hidden) placeMenu(); } catch (e) {} }).observe(abar); } catch (e) {}
      try { new MutationObserver(() => { try { fit(); } catch (e) {} }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
      fit();
    })();
    document.getElementById('apphelp-close').onclick = () => { document.getElementById('apphelp-modal').style.display = 'none'; };
    document.getElementById('apphelp-modal').onclick = (e) => {
      if (e.target && e.target.id === 'apphelp-modal') e.target.style.display = 'none';
    };
    document.getElementById('appsave').onclick = () => {
      const dl = (p) => p.then((bytes) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
        a.download = (document.getElementById('appname').textContent || 'app') + '-snapshot.gif';
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }).catch((e) => __C.act.say(__G.pure.uiText('barSaveFail', 'Could not save: {err}').split('{err}').join(e && e.message || e)));
      if (__C.model.apps.soloCtl() && __C.model.apps.ROOM().solo) __C.model.apps.soloCtl().save();
      else if (__C.model.apps.appHostCtl()) __C.model.apps.appHostCtl().save();
      else if (__C.model.apps.appClientCtl() && __C.model.apps.appClientCtl().snapshot) {
        // the room's shared data, or a clean copy: the same two-choice sheet as every download
        let st = null; try { st = __C.model.apps.appClientCtl().mirrorState && __C.model.apps.appClientCtl().mirrorState(); } catch (e) {}
        const has = !!(st && st.collections && Object.keys(st.collections).length);
        (has && GifOS.lock && GifOS.lock.showSheet ? GifOS.lock.showSheet('exportData', document.getElementById('appname').textContent || 'App') : Promise.resolve('ok'))
          .then((act) => { if (act !== 'cancel') dl(__C.model.apps.appClientCtl().snapshot(act === 'alt' ? { clean: true } : undefined)); });
      }
    };
    // Steal is TWO different wants — take the game AND the scoreboard, or
    // take just the game — so the first press asks which, right where the
    // finger already is: the button splits into the two choices, and Esc-like
    // second thoughts (clicking anything else) fold it back.
    document.getElementById('appsteal').onclick = () => {
      if (!(__C.model.apps.appClientCtl() && __C.model.apps.appClientCtl().stealToDesktop)) return;
      const b = document.getElementById('appsteal');
      if (b.dataset.armed) return;
      b.dataset.armed = '1';
      const label = b.textContent;
      const fold = () => {
        delete b.dataset.armed;
        [d1, d2, d3].forEach((x) => x.remove());
        b.style.display = '';
      };
      // The confirmation lives ON THE BUTTON. The status line is a span at
      // the far end of the top bar, and a successful steal read as SILENCE
      // at the point of click (reported 2026-08-08: the copy was saved,
      // nothing said so where the user was looking). The button is where
      // their eyes already are — morph it, hold it, restore it.
      const go = (data, btn) => {
        [d1, d2, d3].forEach((x) => { x.disabled = true; });
        btn.textContent = __G.pure.uiText('stealBusy', 'Stealing…');
        __C.model.apps.appClientCtl().stealToDesktop({ data })
          .then(() => {
            fold();
            b.textContent = __G.pure.uiText('stealDone', '🥷 Stolen ✓');
            b.disabled = true;
            __C.act.say(data === 'none'
              ? __G.pure.uiText('stealNone', '🥷 Yours now — a clean copy in your desktop’s Stolen Apps, none of the room’s data.')
              : data === 'connect'
                ? __G.pure.uiText('stealConnect', '🥷 Yours now — the room as it stood when you joined, in your Stolen Apps.')
                : __G.pure.uiText('stealAll', '🥷 Yours now — saved to your desktop’s Stolen Apps, data and all.'));
            setTimeout(() => { b.textContent = label; b.disabled = false; }, GifOS.timings.APP_STEAL_DONE_MS);
          })
          .catch((e) => { fold(); __C.act.say(__G.pure.uiText('stealFail', 'Could not steal: {err}').split('{err}').join(e && e.message || e)); });
      };
      const mk = (txt, title, data) => {
        const x = document.createElement('button');
        x.textContent = txt; x.title = title; x.className = b.className; x.dataset.steal = data; x.style.fontSize = '16px';
        x.onclick = () => go(data, x);
        b.parentNode.insertBefore(x, b.nextSibling);
        return x;
      };
      b.style.display = 'none';
      // Insertion order: reversed, since each lands at b.nextSibling —
      // reads left-to-right as: + data · as I joined · app only.
      const d3 = mk(__G.pure.uiText('stealApp', 'without data'), __G.pure.uiText('stealAppTip', 'A clean copy — the app alone, none of the room’s data'), 'none');
      const d2 = mk(__G.pure.uiText('stealJoined', 'as I joined'), __G.pure.uiText('stealJoinedTip', 'The app and the room as it stood when you came in'), 'connect');
      const d1 = mk(__G.pure.uiText('stealData', 'with data'), __G.pure.uiText('stealDataTip', 'The app and everything in it right now'), 'current');
    };
    yield 3345;
    function clearAppView(why) {
      __C.act.trace('app', 'clear', { why: why || 'unstated' });
      try { delete window.__appClientCtl; } catch (e) {}
      refreshStealBtn();
      appMountEl.innerHTML = '';
      __C.act.surface({ appPaneOn: false });
      document.body.classList.remove('has-app');
      window.__gifosHeaderApp = '';
      try { __C.act.stale('header'); } catch (e) {}
      paintHelpTip();
      try { window.__meetRelayout(); } catch (e) {}
      const ap = document.getElementById('appperms'); if (ap) ap.style.display = 'none';
    }
    yield 3358;
    // Converge THIS phone's app view onto whatever the room is sharing. Runs on
    // every status tick and on peer departure, so it self-heals like the mesh.
    function paintAppWho(text) { document.getElementById('appwho').textContent = text; }
    // Keep the app buttons honest about what a tap will do.
    function updateAppButtons(want) {
      const isMine = !!(__C.model.me.myStatus().app && __C.model.apps.appKey() === __C.model.me.myStatus().app.s);
      const btn = document.getElementById('appbtn');
      if (want && want.s === __C.model.apps.appHiddenSid() && !isMine) {
        btn.textContent = __G.pure.uiText('showApp', 'Show app');
        btn.title = __G.pure.uiText('appHidden', 'An app is shared here ({name}) — you hid it. Tap to bring it back.').replace('{name}', want.name || 'App');
      } else {
        btn.textContent = __G.pure.uiText('runApp', 'Run app');
        btn.title = __C.model.apps.canIRunApp()
          ? __G.pure.uiText('appTip', 'Run an app inside this meeting. Most stay in sync. One that turns multiplayer off stays on the host\'s screen.')
          : __G.pure.uiText('appDeniedTip', 'Only this room\u2019s hosts — or people they allow — can run an app here').replace(/^🛡\s*/, '');
      }
      const hideB = document.getElementById('apphide');
      hideB.style.display = (__C.model.apps.appKey() && __C.model.apps.appMode() !== 'watch' && !isMine) ? '' : 'none';
      // Report / Block: another person's app on my screen (an app I share myself I can stop). Report opens the person's
      // own mail app with a mail to GifOS support the Core writes (the app's name, appId and SHA-256; never the room);
      // Block has the Core keep this app's GIF off this device for good.
      const repB = document.getElementById('appreport'), blkB = document.getElementById('appblock');
      for (const b of [repB, blkB]) if (b) b.style.display = (__C.model.apps.appKey() && !isMine) ? '' : 'none';
      if (repB && !repB.onclick) repB.onclick = () => { const m = __C.act.appReport(); if (m) location.href = m; };
      if (blkB && !blkB.onclick) blkB.onclick = () => {
        const r = __C.act.appBlock();
        if (r) __C.act.say(r.blocked ? __G.pure.uiText('appBlockedStatus', '🧩 App blocked on this device. It won’t show or run here again.')
          : __G.pure.uiText('appBlockedSession', '🧩 App hidden for this meeting. This app’s sharer runs an older GifOS, so it can’t be blocked for good.'));
      };
      const stopB = document.getElementById('appstop');
      stopB.style.display = (isMine || !__C.model.door.hasAdminRoom() || __C.model.door.amAdmin()) ? '' : 'none';
      stopB.textContent = isMine ? __G.pure.uiText('stopApp', 'Stop app') : __G.pure.uiText('stopAppAll', 'Stop for everyone');
      stopB.title = isMine ? __G.pure.uiText('stopAppTip', 'Stop sharing this app with the meeting')
        : (__C.model.door.hasAdminRoom() ? __G.pure.uiText('stopAppTipAdmin', 'Host: stop this app for the whole room')
          : __G.pure.uiText('stopAppTipRoom', 'Stop this app for the whole room — everyone sees it was you, and the sharer can re-share'));
      // ONE RUNTIME: in an app-PINNED room the app cannot be unmounted, hidden
      // or swapped — the room's whole identity is this app (docs/one-runtime.md).
      if (__C.model.apps.ROOM().appPinned) { stopB.style.display = 'none'; hideB.style.display = 'none'; }
      const leadB = document.getElementById('applead');
      leadB.style.display = (isMine && __C.model.apps.appLeadable()) ? '' : 'none';
      leadB.textContent = __C.model.apps.appLeadOn() ? __G.pure.uiText('barLeading', '👑 Leading') : __G.pure.uiText('barCommunal', 'Communal');
      leadB.title = __C.model.apps.appLeadOn()
        ? __G.pure.uiText('barLeadingTip', 'You lead this app — only your page-turns move the room. Tap for communal control.')
        : __G.pure.uiText('barCommunalTip', 'Communal — anyone here can drive the shared app\u2019s controls. Tap to lead.');
    }
    document.getElementById('appbtn').onclick = () => {
      const want = __C.model.apps.findSharedApp();
      if (want && want.s === __C.model.apps.appHiddenSid() && (!__C.model.me.myStatus().app || __C.model.me.myStatus().app.s !== want.s)) {
        if (__C.act.appShow() === false) __C.act.say(__G.pure.uiText('appBlockedRun', '🧩 You blocked this app on this device.')); return; // Show app (un-hide); a blocked app stays off
      }
      if (__C.model.me.myStatus().app) { __C.act.stopApp(); return; } // toggle my own share off
      if (!__C.model.apps.canIRunApp()) { __C.act.say(__G.pure.uiText('appDenied', '🛡 Only this room\u2019s hosts — or people they allow — can run an app here.')); return; }
      openAppPicker();
    };
    document.getElementById('appstop').onclick = () => {
      if (__C.model.me.myStatus().app && __C.model.apps.appKey() === __C.model.me.myStatus().app.s) { __C.act.stopApp(); return; }
      const want = __C.model.apps.findSharedApp();
      if (!want && !__C.model.apps.appKey()) return;   // a paused app has no ad and can be stopped too
      if (__C.model.door.hasAdminRoom() && !__C.model.door.amAdmin()) { __C.act.say(__G.pure.uiText('stOnlyThisRoomSAdmins2', '🛡 Only this room\u2019s hosts can stop the shared app.')); return; }
      __C.act.stopRoomApp(want);
    };
    document.getElementById('apphide').onclick = () => {
      if (!__C.act.appHide()) return;
      __C.act.say(__G.pure.uiText('barHideStatus', '🧩 App hidden on your screen only — the meeting still shares it. \u201CShow app\u201D brings it back.'));
      __C.act.stale('app');
    };
    document.getElementById('applead').onclick = () => {
      if (__C.act.appLead() === null) return;
      updateAppButtons(__C.model.apps.findSharedApp());
      __C.act.say(__C.model.apps.appLeadOn() ? __G.pure.uiText('barLeadingStatus', '🧩 You lead the app — only your changes to its shared controls stick.')
        : __G.pure.uiText('barCommunalStatus', '🧩 Communal control — anyone here can drive the shared app.'));
    };
    document.getElementById('app-cancel').onclick = () => { document.getElementById('app-modal').style.display = 'none'; };
    yield 3368;
    function appStageAskClose() { const el = document.getElementById('appstage-ask'); if (el) el.remove(); }
    function appStageAsk() {
      if (__C.model.apps.appStageConsent() !== null || document.getElementById('appstage-ask')) return;
      const el = document.createElement('div');
      el.id = 'appstage-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:calc(var(--dockrest,76px) + 14px);transform:translateX(-50%);z-index:40;width:max-content;max-width:min(92vw,520px);background:var(--c-scrim);color:var(--c-paper);border:1px solid var(--c-gray);border-radius:var(--r-lg);padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;font:15px/1.35 system-ui,sans-serif';
      const name = ((__C.model.apps.findSharedApp()) || {}).name || __G.pure.uiText('appStageThisApp', 'This app');
      const t = document.createElement('span'); t.style.cssText = 'flex:1 1 220px';
      t.textContent = __G.pure.uiText('appStageAsk', '{app} may put you on stage when it’s your turn.').split('{app}').join(name);
      const btn = (label, primary) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'min-height:44px;padding:8px 16px;border-radius:var(--r-pill);border:1px solid var(--c-gray);font:inherit;font-weight:700;cursor:pointer;' + (primary ? 'background:var(--c-white);color:var(--c-ink)' : 'background:transparent;color:var(--c-paper)'); return b; };
      const ok = btn(__G.pure.uiText('appStageOk', 'OK'), true), no = btn(__G.pure.uiText('appStageNo', 'Not me'), false);
      ok.id = 'appstage-ok'; no.id = 'appstage-no';
      ok.onclick = () => { appStageAskClose(); __C.act.appConsent(true); };
      no.onclick = () => { appStageAskClose(); __C.act.appConsent(false); };
      el.append(t, ok, no);
      document.body.appendChild(el);
    }
    yield 3375;
    window.appStagePlanForTest = __G.pure.appStagePlan;
    yield 3377;
    // ---- run a GIF app that isn't on this computer (file or link) ----
    function showAddErr(msg) { const el = document.getElementById('app-add-err'); if (!el) return; el.textContent = msg || ''; el.style.display = msg ? '' : 'none'; }
    yield 3381;
    // The Run app sheet while it is open: { choices, sel, row, note, hand }. hand: the person picked who may keep the app themselves,
    // and that stands for whatever they run from this sheet.
    let pickSheet = null;
    // The sheet shows what THIS app answers to "who keeps it?" (a game with seats and nothing private: a friend may; any other: only
    // I) unless the person picked for themselves. True when the sheet already showed that.
    async function keepFor(fileId) {
      const p = pickSheet; if (!p || p.hand) return true;
      const friend = await __C.model.apps.friendKeeps(fileId); if (p.hand || p !== pickSheet) return true;
      const was = GifOS.viewKit.keepPicked('app-keep'); GifOS.viewKit.keepPick('app-keep', friend);
      return was === friend || !friend;   // back to "only I" gives nothing away: nothing to see first
    }
    // Share an app of this device from the sheet. A friend never gets it by a default the person has not seen: then the sheet stays,
    // the app picked and the choice showing, and Run shares it.
    async function runPicked(fileId, name) {
      const p = pickSheet;
      if (!(await keepFor(fileId))) {
        let i = p.choices.findIndex((c) => c.fileId === fileId);
        if (i < 0) { i = p.choices.push({ name, fileId }) - 1; const o = document.createElement('option'); o.value = String(i); o.textContent = name; o.dataset.name = name; p.sel.appendChild(o); }
        p.sel.value = String(i); p.row.style.display = ''; p.note.classList.remove('bad');
        p.note.textContent = __G.pure.uiText('appKeepSee', 'A friend may keep {name} going if you drop off. Change that above, or press Run.').split('{name}').join(name);
        p.go.disabled = false; p.go.focus();
        return false;
      }
      document.getElementById('app-modal').style.display = 'none';
      __C.act.runApp(fileId, name, GifOS.viewKit.keepPicked('app-keep'));
      return true;
    }
    async function importAndRunGif(bytes, rawName, arrived) {
      showAddErr('');
      const r = await __C.act.importGif(bytes, rawName, arrived);
      if (r.error) { showAddErr(r.error); return; }
      await runPicked(r.fileId, r.name);
    }
    yield 3397;
    async function runChoice(c, say) {
      if (c.fileId) { await runPicked(c.fileId, c.name); return true; }
      say(__G.pure.uiText('appInstalling', 'Getting {name}…').split('{name}').join(c.name));
      let r; try { r = await __C.act.installRunApp(c.install); } catch (e) { r = { error: String(e && e.message || e) }; }
      if (!r || r.error) { say(__G.pure.uiText('appInstallFail', 'Couldn’t get {name}. Check the connection and try again.').split('{name}').join(c.name), true); return false; }
      c.fileId = r.fileId; c.install = undefined;   // on this device now
      await runPicked(r.fileId, r.name);
      return true;
    }
    document.getElementById('app-file').onclick = () => document.getElementById('app-file-input').click();
    document.getElementById('app-file-input').onchange = async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
      try { await importAndRunGif(new Uint8Array(await f.arrayBuffer()), f.name); } catch (err) { showAddErr(__G.pure.uiText('appReadFail', 'Could not read that file.')); }
    };
    document.getElementById('app-url-go').onclick = async () => {
      const raw = (document.getElementById('app-url').value || '').trim();
      if (!raw) { showAddErr(__G.pure.uiText('appNeedLink', 'Paste a GIF link first.')); return; }
      const go = document.getElementById('app-url-go'); go.disabled = true; const was = go.textContent; go.textContent = '…'; showAddErr('');
      try {
        const run = __C.model.apps.runLinkTarget(raw);
        if (run && run.slug) {
          // the app named by an official run link: the copy already on this device, else the same install the picker does
          let files = []; try { files = await GifOS.store.allFileMeta(); } catch (e) {}
          const have = (files || []).find((f) => f && f.isApp && f.appId === run.slug);
          const def = __C.model.consts.RUN_DEFAULTS().find((d) => d.appId === run.slug);
          if (have || def) { await runChoice(have ? { name: (have.name || run.slug).replace(/\.gif$/i, ''), fileId: have.id } : { name: def.name, install: def }, (w, bad) => showAddErr(bad ? w : '')); return; }
        }
        let r = await __C.act.fetchGif(run ? run.url : raw);
        if (r.error && run && run.official && run.official !== run.url) r = await __C.act.fetchGif(run.official);
        if (r.error) { showAddErr(r.error); return; }
        await importAndRunGif(r.bytes, r.name, 'link');
      }
      finally { go.disabled = false; go.textContent = was; }
    };
    document.getElementById('app-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('app-url-go').click(); } });
    async function openAppPicker() {
      const modal = document.getElementById('app-modal');
      const list = document.getElementById('app-list');
      showAddErr(''); const urlIn = document.getElementById('app-url'); if (urlIn) urlIn.value = '';
      list.innerHTML = '<small style="color:#667">' + __G.pure.uiText('appLoading', 'Loading your apps…') + '</small>';
      modal.style.display = 'flex';
      let files = [];
      try { files = await GifOS.store.allFileMeta(); } catch (e) {} // names and flags — never the bytes of every app to fill a list
      // System launchers are OUT, all four of them. Running one routes through
      // the runtime's SYSTEM_PAGES whitelist, which is a location.replace() —
      // picking Broadcast or App Store from inside a meeting navigated the
      // WHOLE MEETING away. Same set as desktop.js SYSTEM_LAUNCHERS.
      const SYSTEM_APPS = { meet: 1, video: 1, broadcast: 1, appstore: 1, rooms: 1 };
      const apps = (files || []).filter((f) => f.isApp && !SYSTEM_APPS[f.appId]);
      // S5: a dropdown of real apps, the defaults first, on every device (a fresh one too); Run installs a missing one, then runs it.
      list.textContent = '';
      const choices = __C.model.apps.runChoices(apps);
      const row = document.createElement('div'); row.className = 'app-pickrow';
      const sel = document.createElement('select'); sel.id = 'app-pick'; sel.setAttribute('aria-label', __G.pure.uiText('appPickAria', 'App to run'));
      choices.forEach((c, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = c.name; o.dataset.name = c.name; if (c.install) o.dataset.install = '1'; sel.appendChild(o); });
      const go = document.createElement('button'); go.type = 'button'; go.id = 'app-pick-go'; go.textContent = __G.pure.uiText('appSheetRun', 'Run');
      const note = document.createElement('small'); note.id = 'app-pick-note'; note.className = 'app-pick-note';
      const noteFor = () => { const c = choices[+sel.value]; note.textContent = c && c.install ? __G.pure.uiText('appPickMissing', 'Not on this device yet. Run puts it here first, then starts it.') : ''; note.classList.remove('bad'); };
      sel.addEventListener('change', () => { noteFor(); const c = choices[+sel.value]; if (c && c.fileId) keepFor(c.fileId); else if (pickSheet && !pickSheet.hand) GifOS.viewKit.keepPick('app-keep', false); });
      go.addEventListener('click', async () => {
        const c = choices[+sel.value]; if (!c) return;
        go.disabled = true; sel.disabled = true;
        try { await runChoice(c, (w, bad) => { note.textContent = w; note.classList.toggle('bad', !!bad); }); }
        finally { go.disabled = false; sel.disabled = false; }
      });
      row.appendChild(sel); row.appendChild(go);
      // The meeting apps (the defaults, first in the choices) are one tap each: a phone never hunts for Survey in a
      // dropdown that opens on Take Turns. The dropdown keeps every app, these too, for the rest.
      const nDef = __C.model.consts.RUN_DEFAULTS().length;
      const quick = document.createElement('div'); quick.className = 'app-quick';
      const say = (w, bad) => { note.textContent = w; note.classList.toggle('bad', !!bad); };
      choices.slice(0, nDef).forEach((c) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'app-quickbtn'; b.textContent = c.name;
        b.addEventListener('click', async () => {
          const all = quick.querySelectorAll('button'); all.forEach((x) => { x.disabled = true; }); go.disabled = true; sel.disabled = true;
          try { await runChoice(c, say); } finally { all.forEach((x) => { x.disabled = false; }); go.disabled = false; sel.disabled = false; }
        });
        quick.appendChild(b);
      });
      const allLb = document.createElement('small'); allLb.className = 'app-pick-all';
      allLb.textContent = __G.pure.uiText('appPickAll', 'Or pick from all your apps:');
      // A device with no apps beyond the meeting apps has nothing more to pick: the dropdown stays in the page, hidden.
      if (choices.length <= nDef) { allLb.style.display = 'none'; row.style.display = 'none'; }
      // asked afresh each time the sheet opens: a choice made for a game never carries over to an app with private data
      const keepBox = document.createElement('div'); keepBox.id = 'app-keep'; keepBox.setAttribute('role', 'radiogroup'); keepBox.setAttribute('aria-label', GifOS.viewKit.keepLead());
      keepBox.innerHTML = '<p>' + __G.std.escapeHtml(GifOS.viewKit.keepLead()) + '</p>' + GifOS.viewKit.keepChoiceHtml(true, true);
      const sheet = pickSheet = { choices, sel, row, note, go, hand: false };
      keepBox.addEventListener('click', (e) => { if (e.target && e.target.name === 'rmcls') sheet.hand = true; });   // a default set by this page is no click
      list.appendChild(keepBox);
      if (choices[0] && choices[0].fileId) keepFor(choices[0].fileId);   // the app the dropdown opens on
      list.appendChild(quick); list.appendChild(allLb); list.appendChild(row); list.appendChild(note);
      // The not-on-this-device note speaks of the dropdown's pick, so it waits for one (the quick buttons say "Getting…").
      // More apps: the App Store, in a new tab (the meeting stays open; Run app lists what it adds).
      const more = document.createElement('a'); more.className = 'app-empty-link app-empty-store'; more.href = '/store'; more.target = '_blank'; more.rel = 'noopener';
      more.textContent = __G.pure.uiText('appEmptyStore', 'Find more apps in the App Store'); list.appendChild(more);
    }
    yield 3414;

    // The bot's eyes (the agent's watch): the page marks itself watched.
    function paintBotEyes(on) { document.body.classList.toggle('bot-eyes', on); }
    yield 3441;
    function paintAiNotesAdmin() {
      const sel = document.getElementById('adm-ai-notes');
      if (sel) { sel.value = __C.model.cc.aiNotesSetting(); sel.disabled = !(__C.model.door.hasAdminRoom() && __C.model.door.amAdmin()); }
      const box = document.getElementById('adm-ai-wait');
      const ul = box && box.querySelector('ul');
      if (!ul) return;
      ul.textContent = '';
      let n = 0;
      if (__C.model.cc.aiNotesSetting() === 'ask' && __C.model.door.amAdmin()) {
        for (const pid of __C.model.members.ids()) {
          const st = __C.model.roster.statusOf().get(pid);
          if (!st || !st.bot || st.nts !== 2) continue;
          n++;
          const li = document.createElement('li');
          li.textContent = (__C.model.roster.rosterNames()[pid] || (__C.model.roster.peers().get(pid) || {}).name || '…') + ' ';
          const b = document.createElement('button'); b.type = 'button'; b.textContent = __G.pure.uiText('admAiAllow', 'Allow notes');
          b.onclick = () => { __C.act.moderate(pid, 'ain', true); paintAiNotesAdmin(); };
          li.appendChild(b); ul.appendChild(li);
        }
      }
      box.hidden = !n;
    }
    // A canvas for the agent's picture (the page's; a host with no screen has none).
    // The bot's own view (#botview): its state, the transcript and the chat.
    function paintBotView(st) {
      const rows = (m) => Array.from(m.values()).filter((l) => l && !/^gb1 /.test(String(l.text || ''))).sort((x, y) => (x.at || 0) - (y.at || 0)).map((l) => ({ id: l.id, name: l.by || '', text: l.text || '' }));
      GifOS.meetAgent.renderBotView(document.getElementById('botview'), Object.assign({}, st, { transcript: rows(__C.model.chat.trs()), chat: rows(__C.model.chat.lines()) }), __G.pure.uiText);
    }
    yield 3446;
    function setBotView(on) {
      on = !!on;
      if (__C.act.botView(on) !== true) return;   // the core decides (lobby: kept for the boot; unchanged: nothing to paint)
      document.body.classList.toggle('bot-view', on);
      const bv = document.getElementById('botview'); if (bv) bv.hidden = !on;
      const back = document.getElementById('bot-back'), forced = document.getElementById('bot-forced');
      if (back) back.hidden = __C.model.consts.AGENT_FORCED();
      if (forced) forced.hidden = !__C.model.consts.AGENT_FORCED();
      if (on && !__C.model.consts.AGENT_FORCED()) {
        let seen = false;
        try { seen = sessionStorage.getItem('gifos_bot_seen') === '1'; sessionStorage.setItem('gifos_bot_seen', '1'); } catch (e) {}
        if (!seen) __C.act.say(__G.pure.uiText('botFirstNote', 'This view is for AI assistants. Tap Back to normal view to return.'));
      }
      try { if (pipAimed) { pipAimed.autoPictureInPicture = false; pipAimed = null; } } catch (e) {}
      try { __C.act.sendVisPark(); } catch (e) {}
    }
    yield 3453;
    (function wireBotView() {
      const back = document.getElementById('bot-back');
      let hideBotsT = null;   // the Hide bots repaint tick (the view's own clock)
      if (back) back.onclick = () => __C.act.backToNormalView();
      const sayF = document.getElementById('bot-say-form'), chatF = document.getElementById('bot-chat-form');
      if (sayF) sayF.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('bot-say'); const text = inp.value.trim(); if (!text) return;
        inp.value = '';
        // A voice needs speech audio. An embedder (or an extension) that makes it sets window.gifosAgentVoice(text) -> WAV
        // bytes (base64); with none, the words go to chat and the status says so, never silently.
        const tts = window.gifosAgentVoice;
        if (typeof tts === 'function' && __C.model.apps.agentCore()) Promise.resolve(tts(text)).then((wav) => __C.model.apps.agentCore().api.say(text, { wav: wav }));
        else { __C.act.agentChat(text); __C.act.say(__G.pure.uiText('botNoVoice', 'No voice on this page, so it went to chat.')); }
      });
      if (chatF) chatF.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('bot-chat-in'); const r = __C.act.agentChat(inp.value);
        if (r.ok) inp.value = ''; else __C.act.say(r.error);
      });
      const hand = document.getElementById('bot-hand');
      if (hand) hand.onclick = () => __C.act.raiseHand(!__C.model.me.myStatus().hand);
      const lv = document.getElementById('bot-leave');
      if (lv) lv.onclick = () => { try { __C.act.leaveMeeting(); } catch (e) {} };
      // HIDE BOTS (Settings, this device only): bot tiles off the grid, their own voices muted.
      const hb = document.getElementById('hidebots');
      const applyHideBots = () => {
        let moved = false;
        for (const [pid, p] of __C.model.roster.peers()) {
          if (!p.tile) continue;
          const hide = __C.model.bc.botHidden(pid);
          if (hide && p.tile.style.display !== 'none') { p.tile.style.display = 'none'; p.tile.dataset.bothide = '1'; moved = true; }
          else if (!hide && p.tile.dataset.bothide) { delete p.tile.dataset.bothide; p.tile.style.display = ''; moved = true; }
        }
        if (moved) { try { layout(); __C.act.buses(); } catch (e) {} }
      };
      const setHide = (on) => {
        __C.act.surface({ hideBotsOn: !!on });
        try { localStorage.setItem('gifos_hide_bots', on ? '1' : '0'); } catch (e) {}
        clearInterval(hideBotsT); hideBotsT = null;
        if (on) hideBotsT = setInterval(applyHideBots, GifOS.timings.AGENT_TICK_MS);
        applyHideBots();
      };
      let saved = false; try { saved = localStorage.getItem('gifos_hide_bots') === '1'; } catch (e) {}
      if (hb) { hb.checked = saved; hb.onchange = () => setHide(hb.checked); }
      if (saved) setHide(true);
    })();
    yield 3456; // var: the debug log's ring reader (above) may ask for it before this line runs
    // the panel and its once-a-second paint of the core's kit
    let dbgMeterPanel = null, dbgMeterPaint = 0;
    yield 3496;
    function dbgMeterShow(on) {
      if (!on) { if (dbgMeterPanel) dbgMeterPanel.remove(); dbgMeterPanel = null; return false; }
      if (!dbgMeterPanel) {
        dbgMeterPanel = document.createElement('pre'); dbgMeterPanel.id = 'dbgmeters';
        dbgMeterPanel.style.cssText = 'position:fixed;left:4px;top:40px;z-index:99999;margin:0;padding:4px 6px;font:11px/1.25 monospace;color:#9f9;background:rgba(0,0,0,.72);pointer-events:none;white-space:pre;max-height:60vh;overflow:hidden';
        document.body.appendChild(dbgMeterPanel);
      }
      if (!dbgMeterPaint) dbgMeterPaint = setInterval(() => { const k = __C.model.net.meterKit(); if (dbgMeterPanel && k) GifOS.meetMeters.paint(dbgMeterPanel, k.read()); }, 1000);
      return true;
    }
    yield 3543;
    function viewTestHooks(v) {
      // the content area's test door (the core's window.__meetContentDo) gets the view's half: present, the agenda, the faces
      if (window.__meetContentDo) Object.assign(window.__meetContentDo, { present: (on) => ctPresent(!!on, 'test'), agendaOpen: () => ctAgendaOpen(), faces: (hidden) => ctFaces(hidden) });
      Object.assign(v, {
      pipEnterForTest: () => enterPip(true),
      openFsForTest: (key) => openFsView(key),
      closeFsForTest: () => closeFsView(),
      capSourceOpen: (v2) => capSourceOpen(v2),
      stadFaceAtForTest: (x, y) => { const w = document.getElementById('stadwhole'); return w ? stadFaceIdAt(w, x, y) : null; },
      // What my Stadium shows, by the cell ids it carries, and my row.
      stadIdsForTest: () => {
        const c = __C.model.net.myCell(), m = comfyStadMeta(), v = m.video;
        const row = []; if (c) for (let j = 0; j < __C.model.consts.SCALE().C; j++) { const pid = j === c.i ? __C.model.me.myId() : __C.model.net.cellPid({ pc: c.pc, r: c.r, i: j }); if (pid) row.push(String(pid)); }
        return { coord: c, me: String(__C.model.me.myId() || ''), n: m.n, ids: m.ids, live: !!(v && v.videoWidth > 0), w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0, row, stagers: __C.model.stage.ids().map(String) };
      },
      fsSourcesForTest: () => fsSources().map((s) => ({ key: s.key, bl: __C.model.roster.faceLevel(s.dark ? { pic: 'none' } : s.face).bl | 0 })),   // the level the face rule draws (a detached element)
      setTabHiddenForTest: (hidden) => {
        try { Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!hidden }); } catch (e) {}
        document.dispatchEvent(new Event('visibilitychange'));
        const el = document.getElementById('still');
        return { ok: true, away: !!__C.model.me.myStatus().away, still: !!(el && el.classList.contains('on')) };
      },
      camChooserOpenForTest: () => camCtl.isOpen(),
      timingForTest: (t) => { const b = timingRow.querySelector('[data-timing="' + t + '"]'); if (b) b.click(); },
      appName: () => document.getElementById('appname').textContent,
      // f: the plane's facts (its half of the hook, mediaTestHooks): what the strip shows and the face cell's size
      stageFacesForTest: (f) => {
        const host = stagefeedEl && stagefeedEl.querySelector('[data-row="sgs"]');
        const out = { view: f ? f.view : null, stagers: __C.model.stage.ids().slice(), screenSid: null, faces: [] };
        for (const id of out.stagers) if (__C.model.share.sharingScreen(id)) { out.screenSid = out.screenSid ? 'many' : id; }
        // Same 24x24 mean the overlay uses. A pack tile is the raw track, so it is not cropped.
        const lumaOf = (v, cell) => {
          try {
            if (!v.videoWidth) return null;
            const cv = document.createElement('canvas'); cv.width = 24; cv.height = 24;
            const x = cv.getContext('2d');
            const k = v.videoWidth / (parseFloat(v.style.width) || f.cellPx);
            const sx = cell ? -(parseFloat(v.style.left) || 0) * k : 0, sy = cell ? -(parseFloat(v.style.top) || 0) * k : 0;
            const sw = cell ? f.cellPx * k : v.videoWidth, sh = cell ? f.cellPx * k : v.videoHeight;
            x.drawImage(v, sx, sy, sw, sh, 0, 0, 24, 24);
            const d = x.getImageData(0, 0, 24, 24).data; let sum = 0;
            for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
            return +(sum / (d.length / 4) / 765).toFixed(4);
          } catch (e) { return null; }
        };
        const pushFace = (id, v, cell, named, name, pack) => {
          const face = { id, cell: !!cell, live: v.videoWidth > 0, w: v.videoWidth, h: v.videoHeight,
            named: !!named, name: name || '',
            bl: __C.model.media.faceShown(v), luma: lumaOf(v, !!cell) };
          if (pack) face.pack = true;
          out.faces.push(face);
        };
        const box = host && host.querySelector('.stagefaces');
        if (box) {
          for (const w of box.children) {
            const v = w.querySelector('video');
            if (!v) continue;
            // named=true: the box shows the name on dark, no picture (camera
            // off, admin video-off, or a crop the current frame does not fit).
            const nm = w.querySelector('.stagefacename');
            pushFace(w.dataset.face, v, v.dataset.cell, nm && nm.style.display !== 'none', nm ? nm.textContent : '', false);
          }
        }
        // The per-person pack draws each co-presenter as its own tile and
        // removes the overlay, so the face is not painted twice. It is still
        // on screen: read that tile.
        if (host && host.dataset.pack === '1') {
          const seen = new Set(out.faces.map((f) => f.id));
          const feed = document.getElementById('feed');
          if (feed) for (const el of feed.querySelectorAll('[data-stageview]')) {
            const id = el.dataset.stageview;
            if (!id || seen.has(id)) continue;
            const v = el.querySelector('video');
            if (!v) continue;
            seen.add(id);
            pushFace(id, v, false, false, '', true);
          }
        }
        return out;
      },
      // The sheet's copy, as rendered — the app-pin preference is a PROMISE the
      // product makes in words, so the guard reads the words.
      shareSheetForTest: () => {
        openShareSheet();
        const m = document.getElementById('share-modal');
        const n = document.getElementById('share-appnote');
        const r = document.getElementById('share-runapp');
        // Not `style.display !== "none"`: that is TRUE for a sheet that was
        // never shown at all, so a broken openShareSheet would still "pass".
        // And not offsetParent either — it is null for ANY position:fixed
        // element, which the sheet is, so that reads every open sheet as
        // closed. The honest test is a real box on screen plus a computed
        // display: both are false only when the thing genuinely is not there.
        const shown = (el) => {
          const r2 = el.getBoundingClientRect();
          return r2.width > 0 && r2.height > 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
        };
        const denied = document.getElementById('share-denied');
        const go = document.getElementById('share-go');
        return { open: shown(m), note: n.textContent || '',
          runAppShown: shown(r), runAppLabel: r.textContent || '',
          denied: shown(denied), goShown: shown(go) };
      },
      closeShareSheetForTest: () => { document.getElementById('share-modal').style.display = 'none'; return true; },
      // PRIVACY PROBE (test-only): what this page actually receives as VIDEO from one stager's stage feed, read off the track itself
      // (not the roster, not a status): { feed, track, state, w, luma }. luma is the mean brightness (0..1) of up to 4 decoded frames,
      // the max seen; null when the track is live but no frame decoded in the window. A camera-off stager must read dark (<= 0.05) or no track.
      stageVideoProbeForTest: async (idPrefix) => {
        const pre = String(idPrefix || '').slice(0, 8); let f = null;
        f = __C.model.net.stageFeed(pre);
        if (!f) return { feed: false, track: false };
        const vt = f.getVideoTracks()[0];
        if (!vt) return { feed: true, track: false };
        const out = { feed: true, track: true, state: vt.readyState, enabled: vt.enabled, w: 0, luma: null };
        if (vt.readyState !== 'live') return out;
        const el = document.createElement('video'); el.muted = true; el.playsInline = true; el.srcObject = new MediaStream([vt]);
        try { await el.play(); } catch (e) {}
        const cv = document.createElement('canvas'); cv.width = 24; cv.height = 24; const x = cv.getContext('2d');
        for (let i = 0; i < 12 && (out.luma === null || i < 6); i++) {
          await __G.std.sleep(250);
          if (!el.videoWidth) continue;
          out.w = el.videoWidth;
          try { x.drawImage(el, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data; let sum = 0; for (let j = 0; j < d.length; j += 4) sum += d[j] + d[j + 1] + d[j + 2];
            out.luma = Math.max(out.luma || 0, +(sum / (d.length / 4) / 765).toFixed(4)); } catch (e) {}
        }
        try { el.srcObject = null; } catch (e) {}
        return out;
      },
      stadiumShown: () => stadiumEl.classList.contains('on'),
      stadiumVideoLive: (row) => { const el = stadiumEl.querySelector('[data-row="' + row + '"] video'); return !!(el && el.srcObject && el.videoWidth > 0); },
      // PiP forensics: what the overlay would float right now, and whether one is up.
      pip: () => ({
        target: (() => { try { const R = pipPick(); return R ? { kind: R.t.kind, pid: R.t.pid || null, key: R.key, label: R.label } : null; } catch (e) { return { err: String(e).slice(0, 80) }; } })(),
        aimed: (() => { const v = pipSource(); if (!v) return null; const t = v.closest('[data-peer]'); if (t) return 'peer:' + t.dataset.peer; const r = v.closest('.rowtile'); return r ? 'row:' + r.dataset.row : 'other'; })(),
        active: pipFloating(),
        byBrowser: pipByBrowser,
        trace: pipTrace.slice(-40),
        doc: docPip ? { name: docPip.name.textContent, live: !!docPip.video.srcObject, frames: (() => { try { return docPip.video.getVideoPlaybackQuality().totalVideoFrames; } catch (e) { return -1; } })(), mic: docPip.mic.textContent } : null,
        // capability forensics: which PiP doors exist on THIS browser
        caps: {
          api: !!document.pictureInPictureEnabled,
          req: typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function',
          webkit: typeof document.createElement('video').webkitSetPresentationMode === 'function',
          autoAttr: 'autoPictureInPicture' in HTMLVideoElement.prototype,
          doc: !!window.documentPictureInPicture,
        },
        btnShown: (() => { const b = document.getElementById('pipbtn'); return !!b && b.style.display !== 'none'; })(),
      }),
      // a joined peer by name whose fresh status has a hand up, as the host's queue line reads it
      handPeerForTest: (id, name) => { const t = Date.now(); __C.model.members.seedForTest(id, name, { camOff: true, muted: true, hand: t }); renderHandq(); return handqEl.textContent; },
      chatGateForTest: (off, admin) => { chatGateOverride = { off: !!off, admin: !!admin }; paintChatGate(); return document.getElementById('chat-in').placeholder; },
      fsMain: () => ({ key: fsmain.dataset.key || null, bl: __C.model.media.faceShown(fsmain), fit: getComputedStyle(fsmain).objectFit }),
      fsThumbBlur: (key) => { const th = Array.from(fsstrip.children).find((t) => t.dataset.key === key); const tv = th && th.querySelector('video'); if (!tv) return null; return __C.model.media.faceShown(tv); },
      // The blob Rebroadcast plays: the file saved when the host left the air.
      lastServiceForTest: async () => {
        if (!__C.model.room.bcLastService() || !__C.model.room.bcLastService().blob) return null;
        const b = await __C.model.room.bcLastService().blob;
        const url = URL.createObjectURL(b);
        const sec = await new Promise((res) => {
          const v = document.createElement('video');
          let done = false;
          const finish = (n) => { if (done) return; done = true; try { v.removeAttribute('src'); v.load(); } catch (e) {} res(n); };
          v.preload = 'metadata';
          v.onloadedmetadata = () => {
            if (isFinite(v.duration) && v.duration > 0 && v.duration < 1e6) finish(v.duration);
            else { try { v.currentTime = 1e10; } catch (e) {} }
          };
          v.ontimeupdate = () => { if (isFinite(v.duration) && v.duration > 0 && v.duration < 1e6) finish(v.duration); };
          v.onerror = () => finish(0);
          setTimeout(() => finish(isFinite(v.duration) && v.duration < 1e6 ? v.duration : 0), 4000);
          v.src = url;
        });
        try { URL.revokeObjectURL(url); } catch (e) {}
        return { bytes: b.size, sec: sec };
      },
      // THE STATUS PLANE, as this seat sees it.
      statusPlane: () => Object.assign(__C.model.net.statusPlane(), { label: statusEl.textContent }),
      handqShown: () => handqEl.classList.contains('on'),
      handqText: () => handqEl.textContent,
      armBroadcastHostForTest: () => {
        v.fixtureForTest({ amAdmin: true });
        document.body.classList.remove('notadmin');
        v.fixtureForTest({ myAdmin: true, myStatus: { camOff: true } });
        try { __C.act.setStage(true); } catch (e) { v.fixtureForTest({ myStatus: { stg: Date.now() } }); }
        __C.act.stale('onAir');
        return { ok: !!__C.model.me.myStatus().stg };
      },
      statusText: () => statusEl.textContent,
      appStopForTest: (mine) => {
        if (mine) v.fixtureForTest({ appKey: 'qa-stop', myStatus: { app: { s: 'qa-stop', name: 'Notes' } } });
        else v.fixtureForTest({ appKey: null, myStatus: { app: null } });
        showAppPane('Notes', '');
        updateAppButtons(__C.model.me.myStatus().app);
        const b = document.getElementById('appstop');
        return { text: b.textContent, title: b.title, font: parseFloat(getComputedStyle(b).fontSize), display: getComputedStyle(b).display };
      },
      appBarForTest: (talkOn) => {
        __C.act.surface({ appPaneOn: true });
        document.body.classList.add('has-app');
        if (talkOn) {
          __C.act.appRoomTick();
          __C.act.surface({ appRoomOn: true });
          document.body.classList.add('app-room');
          v.fixtureForTest({ appMode: 'host' });
          v.fixtureForTest({ myStatus: { app: Object.assign(__C.model.me.myStatus().app || { s: 'qa-talk' }, { audio: true }) } });
        } else if (__C.model.me.myStatus().app) {
          v.fixtureForTest({ myStatus: { app: Object.assign({}, __C.model.me.myStatus().app, { audio: false }) } });
        }
        paintTalkBtn();
        ['appsave', 'appsteal', 'apphide', 'appaudio'].forEach((id) => { document.getElementById(id).style.display = ''; });
        const read = (id) => {
          const b = document.getElementById(id);
          return { text: b.textContent, title: b.title, font: parseFloat(getComputedStyle(b).fontSize) };
        };
        return { save: read('appsave'), steal: read('appsteal'), hide: read('apphide'), talk: read('appaudio') };
      },
      // The sharer's own app bar: Invite, the lead switch (tapped once when
      // tap is set), and Full screen, as the sharer reads them.
      appWordsForTest: (tap) => {
        document.body.classList.add('has-app');
        v.fixtureForTest({ appKey: 'qa-words', myStatus: { app: { s: 'qa-words' } } });
        showAppPane('Notes', '');
        v.fixtureForTest({ appLeadable: true, appLeadOn: false, appLeadSet: () => {} });
        updateAppButtons(__C.model.me.myStatus().app);
        // Invite follows the room (paintInviteSlot). A meeting must not force it on.
        if (tap) document.getElementById('applead').click();
        const read = (id) => {
          const b = document.getElementById(id);
          return { text: b.textContent.trim(), title: b.title, label: b.getAttribute('aria-label') || '', font: parseFloat(getComputedStyle(b).fontSize), display: getComputedStyle(b).display };
        };
        return { invite: read('appinvite'), lead: read('applead'), full: read('appfull'), status: document.getElementById('status').textContent };
      },
      stealChoicesForTest: () => {
        if (!__C.model.apps.appClientCtl()) v.fixtureForTest({ appClientCtl: { stealToDesktop: () => new Promise(() => {}) } });
        const b = document.getElementById('appsteal');
        b.style.display = '';
        if (b.dataset.armed) delete b.dataset.armed;
        document.querySelectorAll('#appbar [data-steal]').forEach((el) => el.remove());
        b.click();
        return [...document.querySelectorAll('#appbar [data-steal]')].map((el) => ({ text: el.textContent, title: el.title, data: el.dataset.steal }));
      },
      chatModForTest: (off) => {
        v.fixtureForTest({ amAdmin: true });
        v.fixtureForTest({ modStar: off ? { chat: { on: true, by: 'Pastor Kim' } } : null });
        applyAdminUi();
        try { renderChat(); } catch (e) {}
        document.getElementById('chatpanel').classList.add('open');
        const b = document.getElementById('chatmod');
        const row = document.querySelector('#chatlog .cmsg');
        return {
          text: b.textContent, title: b.title,
          font: parseFloat(getComputedStyle(b).fontSize),
          display: getComputedStyle(b).display,
          line: row ? row.textContent : '',
        };
      },
      // PAINT ONLY: the dock's words and icon for a mic state. It never turns
      // the mic track on or off, so it is no way to unmute a seat in a test
      // (tap #mic, and pick a row when the chooser opens). With a live mic
      // track that says otherwise it refuses, so no test reads a painted
      // "on" over a mic that sends nothing (0.9.26.19 phone runs).
      setOwnMicForTest: (live) => {
        const tr = __C.model.me.localStream() && __C.model.me.localStream().getAudioTracks()[0];
        if (tr && tr.readyState === 'live' && tr.enabled !== !!live) return { refused: 'the live mic track is ' + (tr.enabled ? 'on' : 'off') + ': setOwnMicForTest only paints; tap #mic to change it', muted: !!__C.model.me.myStatus().muted, trackEnabled: tr.enabled };
        v.fixtureForTest({ myStatus: { muted: !live } });
        paintControls();
        const word = micBtn.querySelector('.dockword');
        return {
          muted: !!__C.model.me.myStatus().muted,
          word: word ? word.textContent : '',
          label: micBtn.getAttribute('aria-label'),
          svg: !!micBtn.querySelector('svg'),
          headerUnmute: !!document.getElementById('unmute'),
          headerCam: !!document.getElementById('showcam'),
        };
      },
      comfyForTest: () => {
        const feed = document.getElementById('feed');
        const nodes = [];
        const take = (el) => {
          if (!el || el.classList.contains('stad-src')) return;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return;
          nodes.push({
            id: el.dataset.peer || el.dataset.stad || el.id || '',
            tier: el.dataset.tier || '',
            x: r.x, y: r.y, w: r.width, h: r.height,
          });
        };
        document.querySelectorAll('#feed .tile').forEach(take);
        document.querySelectorAll('#stadwhole').forEach(take);
        const bar = document.querySelector('.bar');
        const br = bar ? bar.getBoundingClientRect() : null;
        let box = null;
        try {
          const landscape = window.innerWidth > window.innerHeight;
          box = GifOS.meetLayout.viewBox(window.innerWidth, window.innerHeight, { phone: !landscape && window.innerWidth < 700, pill: document.body.classList.contains('has-pill') });
        } catch (e) {}
        return {
          on: document.body.classList.contains('comfy'),
          mode: window.__meetViewMode || 'gallery',
          last: window.__comfyLast || null,
          box: box,
          nodes: nodes,
          scroll: feed ? feed.scrollHeight - feed.clientHeight : null,
          overflow: feed ? getComputedStyle(feed).overflow : null,
          bar: br ? { x: br.x, y: br.y, w: br.width, h: br.height, free: bar.dataset.barfree || '', barx: bar.dataset.barx || '', bary: bar.dataset.bary || '' } : null,
        };
      },
      countdownShown: () => { const el = document.getElementById('admcount'); return !!el && el.style.display !== 'none'; },
      // A camera-off seat with no transport, so the gate can watch per-tile
      // blur and blur-all land on the avatar's video. The tile is the real
      // one (makeTile + updateTile); nothing here is a second painter.
      avatarSeatForTest: (opts) => {
        opts = opts || {};
        const id = String(opts.id || 'avatar_seat');
        const name = String(opts.name || 'Ada').slice(0, GifOS.link.NAME_MAX);
        let p = __C.model.roster.peers().get(id);
        if (!p) {
          const tile = buildTile(id, name, false);
          p = { id, pc: null, neg: __G.pure.newNeg(), tile: tile.tile, video: tile.video, label: tile.label, avatar: tile.avatar, chips: tile.chips, cap: tile.cap, modbar: tile.modbar, voteBtn: tile.voteBtn,
            name, headless: false, connected: true, pendingIce: [], absentSince: 0, lastKick: 0, lastHeard: Date.now(), bornAt: Date.now(), incoming: [], neverUp: false, stream: null };
          v.fixtureForTest({ seat: { id, p } });
        }
        p.name = name;
        if (p.label) p.label.textContent = name;
        if (p.avatar) p.avatar.textContent = __G.pure.nameInitial(name);
        v.fixtureForTest({ seat: { id, name, st: { muted: true, camOff: opts.camOff !== false, blur: opts.blur == null ? 0 : (opts.blur | 0), at: Date.now(), rx: Date.now(), scr: 0 } } });
        if (opts.useWire) {
          const canvas = document.createElement('canvas');
          paintAvatarCanvas(canvas, name);
          const stream = canvas.captureStream(0);
          const track = stream.getVideoTracks()[0];
          if (track && track.requestFrame) { try { track.requestFrame(); } catch (e) {} }
          p.stream = stream;
          p._wireHold = { canvas, stream, track };
        }
        if (opts.perTileBlur) __C.act.moderate(id, 'blur', true);
        if (opts.blurAll) __C.act.moderate('*', 'blur', true);
        __C.act.stale('tile', id);
        const mod = __C.model.door.modOf(id);
        return { id, blur: __C.model.blur.levelFor(id), blocked: !!(mod.blur && mod.blur.on) };
      },
      });
    }
    // THE FLOAT WEARS THE TILE'S BLUR (PIPBLUR, 2026-11-24). Every float paints a <video>'s RAW frames: an element float
    // has no CSS, and the document float's <video> is a new element. In an open room every remote picture is blurred
    // here (receiver-side blur), so a sender forced to send clear floated clear. ONEFACE S4: the float names the face it
    // shows and the one face rule (facePaint -> the core's faceLevel) gives its level, the same call the surface it
    // floats from makes: a grid face as its tile, the Stage strip as the Stage, the Stadium as the Stadium (the strictest
    // face it carries), a face cut from my Stadium picture as that person's tile, a screen at its sharer's Stage level;
    // my own picture, the shared app and a name card none (my outbound is already blurred; a veiled one is never picked).
    // Anything not known counts as blurred.
    function pipFaceOf(v) {
      if (!v) return { pic: 'none' };
      const mt = __C.model.me.meTile();
      if (mt && v === mt.video) return { pic: 'none' };
      try {
        for (const [pid, p] of __C.model.roster.peers()) if (p.video === v) return { id: pid, where: 'row', pic: 'cam' };
        if (stagefeedEl.contains(v)) return { pic: 'strip' };
        if (stadiumEl.contains(v)) return { pic: 'stadium' };
      } catch (e) {}
      return {};
    }
    function pipFace(R) {
      if (!R || R.app || R.card) return { pic: 'none' };
      if (R.cell) return { id: R.cell, where: 'row', pic: 'cam' };
      if (R.track && !R.v) { const t = R.t || {}; return t.mine ? { pic: 'none' } : { id: t.pid, where: 'stage', pic: 'face' }; }
      return pipFaceOf(R.v);
    }
    // The level the float draws R at: the face rule's answer (the core's faceLevel; the float draws on the lens canvas,
    // not through CSS).
    function pipLevel(R) { return __C.model.roster.faceLevel(pipFace(R)).bl | 0; }
    // pipFloatEl(R): the element a float shows for the target R (pipPick) - the LENS: a hidden <video> this view owns,
    // which the media plane paints (act.sink role 'float'): the target at the blur this viewer gives it (the face rule,
    // read again every frame) and named, a camera-off seat's name card, or the shared app's frame. The document float
    // plays the lens's stream too. One lens, every float, every target: a new target changes what the lens draws, never
    // which element floats, so the floating window stays up through a swap. The plane paints while the lens floats,
    // while a document window plays it, and for a grace after the tab hides; in view one fresh frame per re-aim lets a
    // tap float it at once. A browser whose plane cannot paint a lens floats a clear picture itself. null: nothing to float.
    function pipFloatEl(R) {
      const L = pipFloatEl.lens;
      if (!R) {
        if (!pipLensUp(L)) return null;
        // Nothing may float now (the seat went dark, was turned off...): the floating lens goes black, never a stale source.
        L.R = null; pipLensDeclare(L);
        return L.video;
      }
      const M = L || pipLensMake();
      if (!M) { const lv = pipLevel(R); return lv > 0 || !R.v || R.cell ? null : R.v; }
      M.R = R;
      pipLensDeclare(M);
      if (document.hidden || pipLensUp(M) || pipLensDoc(M)) pipLensRun(M);
      return M.video;
      function pipLensMake() {
        const video = document.createElement('video');
        video.id = 'piplens';
        video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
        video.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
        document.body.appendChild(video);
        const lens = { video, R: null, aux: null, stop: null, hidAt: 0, pickAt: 0, appAt: 0 };
        const r = __C.act.sink(video, { role: 'float', id: 'lens', none: true });
        if (!r || !r.ok) { __C.act.unsink(video); video.remove(); return null; }
        // Floating starts the re-aim clock at once (a Float tap in a tab still in view would else wait for the next re-aim).
        const up = () => { if (pipFloatEl.lens === lens) pipLensRun(lens); };
        video.addEventListener('enterpictureinpicture', up);
        video.addEventListener('webkitpresentationmodechanged', up);
        return (pipFloatEl.lens = lens);
      }
      function pipLensUp(L) { return !!L && (document.pictureInPictureElement === L.video || L.video.webkitPresentationMode === 'picture-in-picture'); }
      function pipLensDoc(L) { return !!(L && docPip && docPip.video.srcObject && docPip.video.srcObject === L.video.srcObject); }
      // What the lens shows, declared to the plane: the picture (an element, or a screen track played in the lens's own
      // hidden <video>), the face it wears, a far talker's place in the Stadium picture and the names of the cells drawn.
      function pipLensDeclare(L) {
        const R = L.R;
        const f = { role: 'float', id: 'lens', auto: true, run: pipLensDoc(L) };
        if (!R) f.none = true;
        else if (R.card) f.card = { initial: __G.pure.nameInitial(R.card) || '?', name: R.card };
        else if (R.app) {
          // The shared app is no video: its frame is asked for one picture of the app's own drawing at PIP_APP_FPS
          // (runtime 'pipframe'); an app that draws no canvas (eight asks unanswered) floats its name card.
          const b = pipAppBmp.bmp, stale = 8 * Math.round(1000 / GifOS.timings.PIP_APP_FPS);
          if (!b || Date.now() - pipAppBmp.at > stale) f.card = { initial: __G.pure.nameInitial(R.label) || '?', name: R.label, sub: __G.pure.uiText('pipApp', 'App share') };
          else f.app = b;
        } else {
          f.key = R.key; f.face = pipFace(R);
          f.src = R.v || (R.track ? pipLensAux(L, R.track) : null); f.track = R.track || null;
          // No pack burns a name: the float names what it shows itself, after the picture. A far talker's cut is one named
          // cell; the whole Stadium names each cell its picture names.
          try {
            const m = comfyStadMeta(), K = GifOS.viewKit;
            if (R.cell) {
              const j = m.ids ? m.ids.indexOf(R.cell) : -1;
              if (j >= 0 && m.n > 0 && m.cols > 0) f.cut = { pid: R.cell, j, n: m.n, cols: m.cols };
              f.names = { [R.cell]: K.cellName(__C, R.cell) };
            } else if (R.key === 'stadium' && m.ids) {
              f.names = {}; for (const id of m.ids) if (id) f.names[id] = K.cellName(__C, String(id));
            }
          } catch (e) {}
        }
        return __C.act.sink(L.video, f);
      }
      // A picture with no element of its own (a screen track) plays in the lens's own hidden <video>, so a browser that
      // cannot read the track still has frames to draw.
      function pipLensAux(L, track) {
        if (!L.aux) {
          const v = document.createElement('video');
          v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
          v.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
          document.body.appendChild(v);
          L.aux = v;
        }
        const cur = L.aux.srcObject && L.aux.srcObject.getVideoTracks()[0];
        if (cur !== track) { L.aux.srcObject = new MediaStream([track]); const pr = L.aux.play(); if (pr && pr.catch) pr.catch(() => {}); }
        return L.aux;
      }
      // The view's half of a float's clock (the plane keeps the paint clock): while the lens floats, a document window
      // plays it, or the tab has just hidden (the grace in which a hide's own float can still open: the element float waits
      // PIP_AUTO_FALLBACK_MS, then a bounded ready wait), the floating window asks again what it should show (a share, the
      // Stage) every PIP_REPICK_MS, not only on the heartbeat's re-aim, and a shared app's frame is asked for at PIP_APP_FPS.
      function pipLensRun(L) {
        if (L.stop) return;
        const T = GifOS.timings, grace = 2 * (T.PIP_AUTO_FALLBACK_MS + T.PIP_CARD_READY_MS);
        L.hidAt = 0;
        const tick = () => {
          if (!document.hidden) L.hidAt = 0; else if (!L.hidAt) L.hidAt = Date.now();
          if (!(pipLensUp(L) || pipLensDoc(L) || (document.hidden && Date.now() - L.hidAt < grace))) { const s = L.stop; L.stop = null; s(); return; }
          const nowT = Date.now();
          if (nowT - (L.pickAt || 0) >= T.PIP_REPICK_MS) { L.pickAt = nowT; try { if (docPip) docPipAim(); else if (pipLensUp(L)) pipFloatEl(pipPick()); } catch (e) {} }
          if (L.R && L.R.app && nowT - (L.appAt || 0) >= Math.round(1000 / T.PIP_APP_FPS)) { L.appAt = nowT; pipAppAsk(); }
        };
        L.stop = GifOS.viewKit.clock(Math.round(1000 / T.PIP_APP_FPS), tick);
      }
    }
    // Settings > Floating window shows: the person's list for pipTarget, saved on this device. Each item has a
    // checkbox and Up/Down; Follow the speaker is the fixed last line.
    function paintPipOrder() {
      const ol = document.getElementById('piporder');
      if (!ol) return;
      const words = { app: __G.pure.uiText('pipApp', 'App share'), screen: __G.pure.uiText('pipScreen', 'Screen share'), stage: __G.pure.uiText('pipStage', 'Stage faces') };
      const up = __G.pure.uiText('pipUp', 'Move up'), down = __G.pure.uiText('pipDown', 'Move down');
      const list = GifOS.meetViewMode.loadPip(localStorage);
      ol.textContent = '';
      list.forEach((it, i) => {
        const li = document.createElement('li'); li.dataset.k = it.k;
        const lab = document.createElement('label');
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = it.on; cb.dataset.pipOn = it.k;
        const nm = document.createElement('span'); nm.textContent = words[it.k];
        lab.appendChild(cb); lab.appendChild(nm);
        li.appendChild(lab);
        for (const [dir, word, glyph] of [[-1, up, '\u2191'], [1, down, '\u2193']]) {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'seg pip-mv'; b.textContent = glyph;
          b.title = word; b.setAttribute('aria-label', word + ': ' + words[it.k]); b.dataset.pipMove = it.k + ':' + dir;
          b.disabled = (dir < 0 && i === 0) || (dir > 0 && i === list.length - 1);
          li.appendChild(b);
        }
        ol.appendChild(li);
      });
      const last = document.createElement('li'); last.className = 'pip-last';
      last.textContent = __G.pure.uiText('pipSpeaker', 'Then: follow the speaker (always)');
      ol.appendChild(last);
    }
    (() => {
      const after = document.getElementById('set-stage-video');
      if (!after || document.getElementById('set-pip')) return;
      const row = document.createElement('div'); row.className = 'set-sec set-row'; row.id = 'set-pip';
      const h = document.createElement('b'); h.textContent = __G.pure.uiText('setPip', 'Floating window shows');
      const ctl = document.createElement('div'); ctl.className = 'set-ctl';
      const ol = document.createElement('ol'); ol.id = 'piporder'; ol.className = 'piporder';
      const help = document.createElement('p'); help.className = 'set-help';
      help.textContent = __G.pure.uiText('setPipHelp', 'When you leave the meeting\u2019s tab, the floating window shows the first of these that is live. Follow the speaker is always last.');
      ctl.appendChild(ol); ctl.appendChild(help); row.appendChild(h); row.appendChild(ctl);
      after.insertAdjacentElement('afterend', row);
      ol.addEventListener('change', (e) => {
        const k = e.target && e.target.dataset && e.target.dataset.pipOn;
        if (!k) return;
        GifOS.meetViewMode.savePip(localStorage, GifOS.meetViewMode.loadPip(localStorage).map((x) => x.k === k ? { k, on: !!e.target.checked } : x));
        paintPipOrder(); pipReaim();
      });
      ol.addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('[data-pip-move]');
        if (!b) return;
        const [k, d] = b.dataset.pipMove.split(':');
        const list = GifOS.meetViewMode.loadPip(localStorage), i = list.findIndex((x) => x.k === k), j = i + (+d);
        if (i < 0 || j < 0 || j >= list.length) return;
        const t = list[i]; list[i] = list[j]; list[j] = t;
        GifOS.meetViewMode.savePip(localStorage, list);
        paintPipOrder(); pipReaim();
        const again = ol.querySelector('[data-pip-move="' + k + ':' + d + '"]');
        if (again && !again.disabled) again.focus();
      });
      paintPipOrder();
    })();
    // The shared app's latest picture (an ImageBitmap from its own frame, runtime 'pipframe'). Only the mounted app's
    // frame is believed, and only a bitmap: a frame cannot hand the float anything else.
    const pipAppBmp = { bmp: null, at: 0 };
    function pipAppAsk() {
      const f = document.querySelector('#appmount iframe');
      if (f && f.contentWindow) { try { f.contentWindow.postMessage({ ns: 'gifos', type: 'pipframe' }, '*'); } catch (e) {} }
    }
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.ns !== 'gifos' || d.type !== 'pipframe') return;
      const f = document.querySelector('#appmount iframe');
      if (!f || e.source !== f.contentWindow) return;
      const old = pipAppBmp.bmp;
      if (d.bmp && typeof d.bmp.close === 'function' && d.bmp.width > 0 && d.bmp.height > 0) { pipAppBmp.bmp = d.bmp; pipAppBmp.at = Date.now(); }
      else if (d.none) { pipAppBmp.bmp = null; pipAppBmp.at = 0; }
      if (old && old !== pipAppBmp.bmp) { try { old.close(); } catch (e2) {} }
      const L = pipFloatEl.lens;
      if (L && L.R && L.R.app) { try { pipFloatEl(L.R); } catch (e2) {} }   // the lens draws the app's new frame
    });
  
    // THE FLOATING WINDOW'S TARGET (PIPPICK, 2026-11-24): the core picks it from the person's list (pipTarget: app
    // share, screen share, Stage faces in their order, then follow the speaker); this makes the pick drawable for the
    // lens. R = { t, key, v, track, cell, card, app, label }: v a <video> to draw, track a picture with no element of
    // its own (a screen), cell a far talker's face cut from my Stadium picture, card a name to draw for a seat with no
    // picture, app the shared app's own drawing. Moderation and the clear-without-password veils are the core's.
    function pipPick() {
      const sd = stadiumEl.querySelector('[data-row="sd"] video');
      let t = null;
      try { t = __C.model.me.pipTarget({ stadium: pipReady(sd) }); } catch (e) { t = null; }
      if (!t) return null;
      const nm = (pid) => String(__C.model.roster.displayName(pid) || '');
      if (t.kind === 'app') return { t, key: 'app', app: true, label: t.name || __G.pure.uiText('pipApp', 'App share') };
      if (t.kind === 'screen') return { t, key: 'scr:' + t.pid + ':' + t.track.id, track: t.track, label: t.name };
      if (t.kind === 'stage') {
        for (const v of stagefeedEl.querySelectorAll('.rowtile video')) if (pipReady(v) && !v.classList.contains('stageface')) return { t, key: 'stage', v, label: __G.pure.uiText('pipStage', 'Stage') };
        const id = t.ids[0], p = __C.model.roster.peers().get(id);
        if (p && pipReady(p.video) && !__G.pure.seatDark(__C.model.roster.statusOf().get(id))) return { t, key: 'peer:' + id, v: p.video, label: nm(id) };
        return { t, key: 'card:' + id, card: nm(id), label: nm(id) };
      }
      if (t.kind === 'speaker') {
        if (t.far) return pipReady(sd) ? { t, key: 'cell:' + t.pid, v: sd, cell: t.pid, label: nm(t.pid) } : { t, key: 'card:' + t.pid, card: nm(t.pid), label: nm(t.pid) };
        const p = __C.model.roster.peers().get(t.pid);
        if (!t.dark && p && pipReady(p.video)) return { t, key: 'peer:' + t.pid, v: p.video, label: nm(t.pid) };
        return { t, key: 'card:' + t.pid, card: nm(t.pid), label: nm(t.pid) };
      }
      if (t.kind === 'stadium') return pipReady(sd) ? { t, key: 'stadium', v: sd, label: __G.pure.uiText('setStadium', 'The stadium') } : null;
      const mt = __C.model.me.meTile();
      if (t.kind === 'me' && mt && pipReady(mt.video)) return { t, key: 'me', v: mt.video, label: __G.pure.uiText('you', 'You') };
      return null;
    }
    // The picture element of the target, where it has one (the parking of hidden mates and the test hooks read it).
    function pipSource() { const R = pipPick(); return R ? (R.v || null) : null; }
    return __L.END;
  }
  var api = { name: "view", run: part, count: 850, exports: {}, needs: {"core":{"model":0,"act":0},"media":{},"lib":{"debugLog":0,"debugLogOut":0,"env":0,"link":0,"meetStatus":0,"meetViewMode":0,"meetZones":0,"providers":0,"pure":0,"rights":0,"std":0,"store":0,"sub":0,"timings":0,"update":0}}, stamp: "d49d42da" };
  (GifOS.coreParts = GifOS.coreParts || {})["view"] = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
