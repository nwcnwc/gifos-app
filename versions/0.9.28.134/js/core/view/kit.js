/*
 * GifOS Core: the shared view library (GifOS.viewKit). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * A surface page (the embed player, the app runtime's audio view, ...) hosts the same signed core and browser media
 * plane as the meeting page and brings its own small view part. Every such view keeps one contract with the core, and
 * draws from the same few readings of the core's answers. Both live here, once:
 *
 *   viewKit.host(L, opts)   the contract: every name the core and the media plane ask of the view exists. The ones a
 *                           surface has no use for are the linker's counted stand-ins (as the Node host's headless view);
 *                           a view VARIABLE the media plane reads is real (opts.elements, else a detached element);
 *                           a tile the core says is born (makeTile) is declared back: act.sink(tile, { role: 'tile', id, parts }).
 *   viewKit.part(stamp, make)  the surface's view part: make(L) -> { names, setup }; names publish at the first step,
 *                           setup() wires input after the core's whole top level.
 *   readings                watchCount, nameOf, present: what the core already decided, read for drawing.
 *   soundOff(C, M)          why this person does not hear the meeting right now ('muted', 'volume', 'held') or '': every
 *                           surface shows a way back for each (a sound-off state is never left for a refresh to fix).
 *   acts                    pip, fullscreen: the browser's own controls over a video element (fullscreen.enterStage /
 *                           leaveStage: the Stage view's full screen on every surface).
 *   stageTile               the Stage strip's tile on the plane's 'strip' report: made, named, Stop sharing, declared.
 *   stageNames, calm        the Stage's names over the picture, and the watching surfaces' one idle fade.
 *   cellCards               a camera-off person's card (avatar or initial) over their cell of a received picture.
 *   cellNames, cellName     the name of each named cell of a received picture (the Stadium), drawn by the viewer.
 *   facePaint, camChooser   a surface's picture at the one face rule's level; the camera chooser's picks, wired once.
 *   micControls             the Mic button and the microphone / speaker chooser: the person's taps and picks go to the core.
 *   camControls             the Camera button and its chooser (blur choices, cameras): the person's taps and picks go to the core.
 *   stageInset, stageFloat  the Stage picture as a floating inset over a share or an app, and its float (picture in
 *                           picture, through the blur lens when this viewer sees it blurred): the viewer's own drawing.
 *   clear                   the viewer's own unblur (clearButtons) and Report (clearReport, from the info panel / More menu) in a hosted room with no
 *                           password whose clear right the core reads (clearNoPwState); every surface draws the same.
 *
 * Nothing here decides a rule of the meeting: who is on the Stage, what it carries, who is hosted, the password and the
 * sound gate are the core's answers.
 * Layer: Views.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  var own = Object.prototype.hasOwnProperty;

  function host(L, opts) {
    opts = opts || {};
    var P = GifOS.coreParts || {};
    var needs = {};
    [P.core, P.media].forEach(function (p) { if (p && p.needs && p.needs.view) Object.assign(needs, p.needs.view); });
    var counts = new Map();
    var names = GifOS.core.standIn('view', needs, counts, true);
    var mine = {};
    function vr(name, v) { Object.defineProperty(names, name, { value: v, writable: true, enumerable: true, configurable: true }); }
    function fn(name, f) { mine[name] = f; }
    var els = opts.elements || {};
    Object.keys(els).forEach(function (n) { vr(n, els[n]); });
    // the media plane draws the blur through two canvases of the view's
    ['A', 'B'].forEach(function (x) {
      if (own.call(els, 'blur' + x)) return;
      var c = document.createElement('canvas'); vr('blur' + x, c); vr('blur' + x + 'ctx', c.getContext('2d'));
    });
    Object.keys(needs).forEach(function (n) {   // any other element a core asks for: a detached stand-in, never a throw at load
      if (needs[n] || own.call(els, n)) return;
      var d = Object.getOwnPropertyDescriptor(names, n);
      if (d && d.get) { try { d.get(); } catch (e) { vr(n, document.createElement(/Btn$/.test(n) ? 'button' : 'div')); } }
    });
    return {
      C: L.core, M: L.media, B: L.bus, names: names, needs: needs, counts: counts, fn: fn, vr: vr,   // B: the link's paint bus (the core's changed topics)
      wants: function (n) { return own.call(needs, n); },
      // paint(n...): each named paint call the core makes is this surface's one repaint
      paintsAll: function (list, paint) { list.forEach(function (n) { fn(n, paint); }); },   // a paint the core says on the bus is no need: every listed name paints
      finish: function () {
        Object.keys(mine).forEach(function (n) { Object.defineProperty(names, n, { value: mine[n], writable: true, enumerable: true, configurable: true }); });
        names.standInsForTest = function () { return Array.from(counts); };
        if (L.bus) L.bus.on(Object.assign({}, mine));   // each painter of this view, on the link's paint bus (THINZERO)
        return names;
      },
    };
  }

  // THE STEPS. The first step only publishes the view's names (nothing of the core has run yet). The view wires its
  // input after the core's whole top level (a step past every part's last), when the entry is parsed and the join is
  // under way.
  var AFTER_ALL = 1e9;
  function part(make) {
    var P = GifOS.coreParts || {};
    if (!P.core || !GifOS.core) return null;
    var api = {
      name: 'view', stamp: P.core.stamp, needs: {}, count: 0, exports: {},
      run: function* (L) {
        var made = make(L);
        Object.defineProperties(L.view, Object.getOwnPropertyDescriptors(made.names));
        yield AFTER_ALL;
        made.setup();
        return L.END;
      },
    };
    GifOS.coreParts.view = api;
    return api;
  }

  // ---- readings of the core's answers ----
  function watchCount(C) {   // people watching: the room less the stage and the hosts
    var up = new Set();
    try { C.model.stage.ids().forEach(function (id) { up.add(id); }); } catch (e) {}
    try { C.model.door.adminsNow().forEach(function (id) { up.add(id); }); } catch (e) {}
    return Math.max(0, C.model.members.roomHeadCount() - up.size);
  }
  function nameOf(C, id, label) {
    if (label) return String(label);
    try {
      if (id && id === C.model.me.myId()) return String(C.model.me.myName() || '');
      var p = C.model.roster.peers() && typeof C.model.roster.peers().get === 'function' ? C.model.roster.peers().get(id) : null;
      if (p && p.name) return String(p.name);
    } catch (e) {}
    return '';
  }
  // who is here: me first, then everyone the core links to, each with the mute state their status says
  function present(C) {
    var out = [];
    try { out.push({ id: C.model.me.myId(), name: nameOf(C, C.model.me.myId()) || 'You', me: true, muted: !!(C.model.me.myStatus() && C.model.me.myStatus().mic === false) }); } catch (e) {}
    try {
      C.model.roster.peers().forEach(function (p, id) {
        var st = C.model.roster.statusOf() && C.model.roster.statusOf().get ? C.model.roster.statusOf().get(id) : null;
        out.push({ id: id, name: (p && p.name) || '', me: false, muted: !!(st && st.mic === false), bot: !!(st && st.bot) });
      });
    } catch (e) {}
    return out;
  }

  // ---- the browser's own controls ----
  var pip = {
    kind: function (v) {
      try { if (document.pictureInPictureEnabled) return 'std'; } catch (e) {}
      try { if (v && typeof v.webkitSupportsPresentationMode === 'function' && v.webkitSupportsPresentationMode('picture-in-picture')) return 'wk'; } catch (e) {}
      return '';
    },
    toggle: function (v) {
      if (!v) return;
      try {
        if (document.pictureInPictureEnabled) {
          if (document.pictureInPictureElement) { var ex = document.exitPictureInPicture(); if (ex && ex.catch) ex.catch(function () {}); }
          else if (typeof v.requestPictureInPicture === 'function') { var pr = v.requestPictureInPicture(); if (pr && pr.catch) pr.catch(function () {}); }
          return;
        }
        if (typeof v.webkitSupportsPresentationMode === 'function' && v.webkitSupportsPresentationMode('picture-in-picture') && typeof v.webkitSetPresentationMode === 'function') {
          v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
        }
      } catch (e) {}
    },
  };
  var fullscreen = {
    // the page, else (iPhone: only a video element goes full screen) the video the surface shows
    toggle: function (video) {
      try {
        if (GifOS.fullscreen && GifOS.fullscreen.supported()) { GifOS.fullscreen.toggle(document.documentElement); return; }
        var d = document, de = d.documentElement;
        if (de.requestFullscreen || de.webkitRequestFullscreen) {
          if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
          else (de.requestFullscreen || de.webkitRequestFullscreen).call(de);
          return;
        }
        var v = typeof video === 'function' ? video() : video;
        if (v && v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      } catch (e) {}
    },
    on: function () { try { return !!(document.fullscreenElement || document.webkitFullscreenElement); } catch (e) { return false; } },
    // The Stage view's full screen (every surface's one rule). The page takes the screen where the browser allows it:
    // the Stage view is the page's own layout, so its tabs, the captions, the version label and the floating bar stay
    // with it. A browser that lets only a video go full screen (iPhone) gets the one video the view shows, and only
    // while this viewer sees that picture clear: the browser's own player draws a video without the page's blur, so a
    // blurred picture stays in the page's full-height layout. Nothing else changes: the orientation is never locked.
    // Returns 'page', 'video', 'already' (the page held the screen before) or '' (the page's own full-height layout).
    enterStage: function (video, clear) {
      try {
        var d = document, de = d.documentElement;
        if (d.fullscreenElement || d.webkitFullscreenElement) return 'already';
        if (GifOS.fullscreen && GifOS.fullscreen.supported()) { GifOS.fullscreen.enter(de); return 'page'; }
        if ((d.fullscreenEnabled && de.requestFullscreen) || (d.webkitFullscreenEnabled && de.webkitRequestFullscreen)) {
          var p = de.requestFullscreen ? de.requestFullscreen() : de.webkitRequestFullscreen();
          if (p && p.catch) p.catch(function () {});
          return 'page';
        }
        var v = typeof video === 'function' ? video() : video;
        if (v && clear && typeof v.webkitEnterFullscreen === 'function' && v.readyState >= 1) { v.webkitEnterFullscreen(); return 'video'; }
      } catch (e) {}
      return '';
    },
    // release(): no ELEMENT holds the screen (a full screen element or a video's own player paints above every z-index
    // outside it, so a care lock or an alarm screen under it would be buried). The document itself full screen stays: the
    // overlays paint inside it. Needs no gesture.
    release: function () {
      try {
        var d = document, fe = d.fullscreenElement || d.webkitFullscreenElement;
        if (fe && fe !== d.documentElement) {
          var p = d.exitFullscreen ? d.exitFullscreen() : (d.webkitExitFullscreen ? d.webkitExitFullscreen() : null);
          if (p && p.catch) p.catch(function () {});
        }
        var vs = d.getElementsByTagName('video');
        for (var i = 0; i < vs.length; i++) if (vs[i].webkitDisplayingFullscreen && typeof vs[i].webkitExitFullscreen === 'function') vs[i].webkitExitFullscreen();
      } catch (e) {}
    },
    // Leave the full screen the Stage view took (the page's, or the video's own player).
    leaveStage: function (video) {
      try {
        var d = document;
        if (d.fullscreenElement || d.webkitFullscreenElement) {
          var p = d.exitFullscreen ? d.exitFullscreen() : (d.webkitExitFullscreen ? d.webkitExitFullscreen() : null);
          if (p && p.catch) p.catch(function () {});
          return;
        }
        var v = typeof video === 'function' ? video() : video;
        if (v && v.webkitDisplayingFullscreen && typeof v.webkitExitFullscreen === 'function') v.webkitExitFullscreen();
      } catch (e) {}
    },
  };

  // ---- CLEAR WITHOUT A PASSWORD: the viewer's own choice (Nathan 2026-11-24/25) ----
  // The core decides everything (clearNoPwState: mode '' | 'stage' | 'all', tapped; the blur levels follow it). This only
  // draws the viewer's buttons: "Tap to unblur" until this viewer taps (for this room, this session), then "Blur" -- only while
  // the Stage carries a picture blur applies to (clearNoPwState.pic: a camera, a share, an avatar image; initials alone: none).
  // Report is NOT on the main control row (Nathan 2026-11-26: a crowd would press it): it lives in the embed's info
  // panel and the meeting's More menu (clearReportButton), behind a confirm sheet that points to the police / NCMEC and
  // sends GifOS only the host's credential id. One report per device per room, kept here (local).
  function say(C, k, en) { try { return GifOS.pure.uiText(k, en); } catch (e) { return en; } }
  function reportKey() { return 'gifos.clearrep:' + location.pathname + location.hash; }
  function reportedHere() { try { return localStorage.getItem(reportKey()) === '1'; } catch (e) { return !!reportedHere.mem; } }
  function markReported() { reportedHere.mem = true; try { localStorage.setItem(reportKey(), '1'); } catch (e) {} }
  // The page this report comes from: the embedding site for an embed (document.referrer), else the page we were reached from;
  // never this page's own address (it names the room) and no query or hash.
  function pageRef() {
    try { var u = new URL(document.referrer || ''); if (/^https?:$/.test(u.protocol)) return u.origin + u.pathname; } catch (e) {}
    return '';
  }
  function clearReport(C, send) {   // send: the core's reportClearHost (default C.act.reportClearHost)
    var m = document.getElementById('clearnopw-report');
    if (m) m.remove();
    m = document.createElement('div');
    m.id = 'clearnopw-report'; m.className = 'name-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'clearnopw-title');
    var box = document.createElement('div'); box.className = 'name-box dlg'; box.style.cssText = 'text-align:left;width:min(92vw,28rem);max-width:min(92vw,28rem)';
    var head = document.createElement('div'); head.className = 'dlg-head';
    var h = document.createElement('h3'); h.id = 'clearnopw-title'; h.textContent = say(C, 'clearRepTitle', 'Report content'); head.appendChild(h);
    var body = document.createElement('div'); body.className = 'dlg-body';
    // 1. the message about going to the authorities first; 2. the choice; 3. Report / Cancel (Nathan 2026-11-26)
    var p1 = document.createElement('p');
    p1.textContent = say(C, 'clearRepPolice', 'If you saw something illegal, contact the police or NCMEC.');
    var a = document.createElement('a'); a.href = 'https://report.cybertip.org'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'report.cybertip.org';
    var p2 = document.createElement('p'); p2.id = 'clearnopw-rep-note';
    p2.textContent = say(C, 'clearRepTell', 'GifOS can only see which license this room used, so we can stop it.');
    var fs = document.createElement('fieldset'); fs.className = 'clearnopw-cats'; fs.style.cssText = 'border:0;margin:8px 0 0;padding:0';
    var lg = document.createElement('legend'); lg.textContent = say(C, 'clearRepCat', 'What are you reporting?'); lg.style.cssText = 'padding:0;margin:0 0 4px;font-weight:600';
    fs.appendChild(lg);
    var cats = [['illegal', 'clearRepIllegal', 'Illegal'], ['sexual', 'clearRepSexual', 'Sexually explicit'], ['offensive', 'clearRepOffensive', 'Offensive'], ['copyright', 'clearRepCopyright', 'Copyright or trademark'], ['other', 'clearRepOther', 'Other']];
    cats.forEach(function (c, i) {
      var l = document.createElement('label'); l.style.cssText = 'display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer';
      var r = document.createElement('input'); r.type = 'radio'; r.name = 'clearnopw-cat'; r.value = c[0]; r.checked = i === 0; r.style.cssText = 'width:auto;margin:0';
      l.append(r, document.createTextNode(say(C, c[1], c[2]))); fs.appendChild(l);
    });
    var p3 = document.createElement('p'); p3.id = 'clearnopw-share'; p3.style.marginTop = '10px';
    p3.textContent = say(C, 'clearRepShare', 'Sending a report shares your IP address and this page\'s address with GifOS, along with the room\'s license, so we can review it.');
    // COPYRIGHT (2026-11-27): choosing it asks for the elements of a copyright notice (the work, where it appears, contact email,
    // the good-faith and accuracy statements, a typed signature); the page's own address is prefilled. Sent as `notice`.
    var cp = document.createElement('div'); cp.id = 'clearnopw-cp'; cp.hidden = true; cp.style.cssText = 'margin-top:8px';
    var cpi = document.createElement('p'); cpi.textContent = say(C, 'clearRepCpIntro', 'To send a copyright notice, fill in everything below. GifOS may pass it to the person it is about.'); cp.appendChild(cpi);
    function field(id, key, dflt, area, val) {
      var l = document.createElement('label'); l.style.cssText = 'display:block;margin-top:6px'; l.appendChild(document.createTextNode(say(C, key, dflt)));
      var i = document.createElement(area ? 'textarea' : 'input'); i.id = id; i.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-top:2px';
      if (area) i.rows = 2; else i.type = id === 'clearnopw-cp-email' ? 'email' : 'text';
      i.maxLength = area ? 1000 : id === 'clearnopw-cp-email' ? 254 : id === 'clearnopw-cp-where' ? 500 : 120;
      if (val) i.value = val;
      l.appendChild(i); cp.appendChild(l); return i;
    }
    var cpWork = field('clearnopw-cp-work', 'clearRepCpWork', 'The work you own (what was copied)', true);
    var here = ''; try { here = (location.origin + location.pathname + location.search + location.hash).slice(0, 500); } catch (e) {}
    var cpWhere = field('clearnopw-cp-where', 'clearRepCpWhere', 'Where it appears (link)', false, here);
    var cpEmail = field('clearnopw-cp-email', 'clearRepCpEmail', 'Your email address', false);
    function tick(id, key, dflt) {
      var l = document.createElement('label'); l.style.cssText = 'display:flex;align-items:flex-start;gap:8px;margin-top:6px;cursor:pointer';
      var c = document.createElement('input'); c.type = 'checkbox'; c.id = id; c.style.cssText = 'width:auto;margin:3px 0 0';
      l.append(c, document.createTextNode(say(C, key, dflt))); cp.appendChild(l); return c;
    }
    var cpGood = tick('clearnopw-cp-good', 'clearRepCpGood', 'I have a good-faith belief that this use is not authorized by the copyright owner, its agent, or the law.');
    var cpTrue = tick('clearnopw-cp-true', 'clearRepCpTrue', 'The information in this notice is accurate, and under penalty of perjury I am the owner or authorized to act for the owner.');
    var cpName = field('clearnopw-cp-name', 'clearRepCpName', 'Your full name, typed as your signature', false);
    var cpNeed = document.createElement('p'); cpNeed.id = 'clearnopw-cp-need'; cpNeed.hidden = true; cpNeed.setAttribute('role', 'alert');
    cpNeed.textContent = say(C, 'clearRepCpNeed', 'Please fill in every field and tick both boxes.'); cp.appendChild(cpNeed);
    function showCp() { var pk = m.querySelector('input[name="clearnopw-cat"]:checked'); cp.hidden = !(pk && pk.value === 'copyright'); cpNeed.hidden = true; }
    fs.addEventListener('change', showCp);
    body.append(p1, a, p2, fs, cp, p3);
    var acts = document.createElement('div'); acts.className = 'dlg-actions';
    var tell = document.createElement('button'); tell.type = 'button'; tell.id = 'clearnopw-tell'; tell.textContent = say(C, 'clearReport', 'Report');
    var close = document.createElement('button'); close.type = 'button'; close.id = 'clearnopw-close'; close.textContent = say(C, 'clearRepCancel', 'Cancel');
    if (reportedHere()) { p2.textContent = say(C, 'clearRepSent', 'Sent. Thank you.'); tell.disabled = true; fs.hidden = true; p3.hidden = true; }
    tell.onclick = function () {
      if (reportedHere()) return;
      var pick = m.querySelector('input[name="clearnopw-cat"]:checked'), cat = pick ? pick.value : 'illegal', ref = pageRef(), notice;
      if (cat === 'copyright') {
        notice = { work: cpWork.value.trim(), where: cpWhere.value.trim(), email: cpEmail.value.trim(), name: cpName.value.trim(), good: cpGood.checked, accurate: cpTrue.checked };
        if (!notice.work || !notice.where || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notice.email) || !notice.name || !notice.good || !notice.accurate) { cpNeed.hidden = false; return; }
      }
      tell.disabled = true;
      Promise.resolve().then(function () { return send ? send(cat, ref, notice) : C.act.reportClearHost(cat, ref, notice); }).catch(function () { return 'failed'; }).then(function (r) {
        if (r === 'sent' && cat !== 'copyright') markReported();   // a copyright notice is deliberate: it never locks the sheet
        p2.textContent = r === 'sent' ? say(C, 'clearRepSent', 'Sent. Thank you.') : say(C, 'clearRepFailed', 'Could not send. Please try again later.');
        tell.disabled = r === 'sent';
        if (r === 'sent') close.textContent = say(C, 'close', 'Close');
      });
    };
    close.onclick = function () { m.remove(); };
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    acts.append(tell, close); box.append(head, body, acts); m.appendChild(box); document.body.appendChild(m);
    m.style.display = 'flex';
    return m;
  }
  // clearReportButton(C, parent, id, cls): a Report entry (embed info panel, the meeting's More menu): made once in
  // `parent`, shown only while the core says a clear right is in this room (call on every repaint).
  function clearReportButton(C, parent, id, cls, send) {
    if (!parent) return null;
    var st = { mode: '' };
    try { st = C.model.blur.clearNoPwState() || st; } catch (e) {}
    var b = document.getElementById(id);
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = id; if (cls) b.className = cls; b.hidden = true;
      b.onclick = function () { clearReport(C, send); };
      parent.appendChild(b);
    }
    var w = say(C, 'clearReport', 'Report');
    if (b.textContent !== w) b.textContent = w;
    var on = !!st.mode;
    if (b.hidden !== !on) b.hidden = !on;
    if (!on) { var m = document.getElementById('clearnopw-report'); if (m) m.remove(); }
    return b;
  }
  // clearButtons(C, bar, cls, before): keep the two buttons in `bar` in step with the core's answer (call on every repaint);
  // made in front of `before` when given (the embed keeps its text buttons left of its icon row), else at the end.
  function clearButtons(C, bar, cls, before) {
    if (!bar) return;
    var st = { mode: '', tapped: false };
    try { st = C.model.blur.clearNoPwState() || st; } catch (e) {}
    var ids = ['clear-tap', 'clear-reblur'], els = {};
    ids.forEach(function (id) {
      var b = document.getElementById(id);
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.id = id; if (cls) b.className = cls; b.hidden = true;
        b.onclick = id === 'clear-tap' ? function () { try { C.act.tapUnblur(); } catch (e) {} } : function () { try { C.act.blurAgain(); } catch (e) {} };
        if (before && before.parentNode === bar) bar.insertBefore(b, before); else bar.appendChild(b);
      }
      els[id] = b;
    });
    var on = !!st.mode;
    var words = { 'clear-tap': say(C, 'clearUnblur', 'Unblur'), 'clear-reblur': say(C, 'clearBlurAgain', 'Blur') };
    // only while a picture is there to (un)blur (st.pic); the viewer's tap stays remembered for the room either way
    var pic = !!st.pic;
    var show = { 'clear-tap': on && pic && !st.tapped && st.offer !== false, 'clear-reblur': on && pic && !!st.tapped };
    ids.forEach(function (id) { var b = els[id]; if (b.textContent !== words[id]) b.textContent = words[id]; if (b.hidden !== !show[id]) b.hidden = !show[id]; });
  }

  // The app bar's GIF shows the animation only (the packed app is stripped off it so it paints light), so a
  // browser "Save image as" on it would save a file that does not run. This arms the <img>: the first pointer
  // hover, press, touch or right-click builds a clean WORKING copy (the app, no saved data, gif.stripState) from
  // the full bytes and points the <img> at it, so the browser's own save gets a real app GIF with no data.
  // Built lazily and once per set of bytes: starting the app never pays for it. A tap on the GIF asks the same
  // two-choice question as Save (onTap). `full` is null to disarm.
  // WHO MAY HOST AN APP WHILE ITS SHARER IS AWAY: the one choice, asked where an app is shared: a room made for the app
  // (openShareLiveModal) or a meeting (the Run app sheet). Only the first line's end differs: an app room waits for its
  // owner, a meeting closes the app if they do not come back.
  function keepText(key, en) { return GifOS.pure.uiText(key, en); }
  function keepLead() { return keepText('appKeepLead', 'If you drop off (close the tab, lose battery)…'); }
  function keepChoiceHtml(owned, meeting) {
    var line = function (val, on, b, rest) {
      return '<label class="perm-row"><input type="radio" name="rmcls" value="' + val + '"' + (on ? ' checked' : '') + '><span><b>' + GifOS.std.escapeHtml(b) + '</b> — ' + GifOS.std.escapeHtml(rest) + '</span></label>';
    };
    return line('owned', owned, keepText('appKeepOwned', 'Only I can host it'), meeting
      ? keepText('appKeepOwnedMeet', 'the app pauses for everyone, and closes if I’m not back soon. Safest for private data.')
      : keepText('appKeepOwnedRoom', 'the app pauses for everyone until I return. Safest for private data.'))
      + line('heal', !owned, keepText('appKeepHeal', 'Let a friend keep it going'), keepText('appKeepHealRest', 'someone still connected takes over hosting. They get the app and what it showed everyone, never what it kept to you.'));
  }
  function keepPicked(boxId) { var r = document.querySelector('#' + boxId + ' input[name="rmcls"][value="heal"]'); return !!(r && r.checked); }
  function keepPick(boxId, friend) { var r = document.querySelector('#' + boxId + ' input[name="rmcls"][value="' + (friend ? 'heal' : 'owned') + '"]'); if (r) r.checked = true; }
  function armAppGif(img, full, onTap) {
    if (!img) return;
    img.__agFull = full || null; img.__agClean = null;
    if (img.__agUrl) { try { URL.revokeObjectURL(img.__agUrl); } catch (e) {} img.__agUrl = null; }
    if (!img.__agArmed) {
      img.__agArmed = true;
      var ensure = function () {
        var f = img.__agFull;
        if (!f || img.__agClean || !GifOS.gif || !GifOS.gif.stripState) return;
        var mine = img.__agClean = GifOS.gif.stripState(f).then(function (b) {
          if (img.__agFull !== f) return;
          var url = URL.createObjectURL(new Blob([b], { type: 'image/gif' }));
          if (img.__agUrl) { try { URL.revokeObjectURL(img.__agUrl); } catch (e) {} }
          img.__agUrl = url; img.src = url;
        }).catch(function () { if (img.__agClean === mine) img.__agClean = null; });
      };
      ['pointerenter', 'pointerdown', 'touchstart', 'contextmenu'].forEach(function (ev) { img.addEventListener(ev, ensure, { passive: true, capture: true }); });
      img.addEventListener('click', function () { if (img.__agTap) img.__agTap(); });
    }
    img.__agTap = onTap || null;
    if (onTap) img.style.cursor = 'pointer';
  }

  // ---- the Stage strip's tile: every surface that declares a Stage area makes it ----
  // The media plane reports the strip ('strip': { on, sid }); this makes the one wide tile ('sgs') in the area, names a
  // shared screen on it, gives the sharer Stop sharing on the slide, keeps the share line and the button off the slide on
  // a phone (in the side bars when the slide leaves them wide enough, else a row under it), and declares its video (act.sink
  // role 'strip', id 'sgs': the plane plays the strip there). view: the surface's paintStagePlate and layout; the gallery is
  // laid out again only when the strip appears, goes, gets a new picture or shows a different set of people.
  // Returns the painter the surface subscribes to changed('media.strip').
  function stageTile(C, area, view) {
    var mq = root.matchMedia ? root.matchMedia('(max-width: 700px), (max-height: 500px)') : { matches: false };
    var last = null;
    function marks(el) {
      if (!el || !el.isConnected) return;
      var v = el.querySelector('video'), lb = el.querySelector('.rlabel'), stop = el.querySelector('.stagestop');
      var want = mq.matches && document.body.classList.contains('screen-on') &&
        lb && lb.classList.contains('sharelabel') && v && v.videoWidth > 0 && v.videoHeight > 0;
      el.classList.remove('mk-side', 'mk-bar');
      if (!want) return;
      var W = el.clientWidth, H = el.clientHeight;
      if (W < 40 || H < 40) return;
      var side = (W - H * (v.videoWidth / v.videoHeight)) / 2;
      if (side >= 96) {
        el.style.setProperty('--mkw', Math.floor(side) + 'px');
        el.classList.add('mk-side');
        var fits = lb.scrollWidth <= lb.clientWidth + 1 && lb.offsetHeight <= H - (stop ? 0 : 4) &&
          (!stop || (stop.offsetWidth + 10 <= side && stop.offsetTop + stop.offsetHeight <= H - lb.offsetHeight));
        if (fits) return;
        el.classList.remove('mk-side');
      }
      el.classList.add('mk-bar');
    }
    function after(changed) {
      try { view.paintStagePlate(); } catch (e) {}
      if (changed) { try { view.layout(); } catch (e) {} }
    }
    return function paint() {
      var m = C.model.media.strip();
      if (!m) return;   // no report yet
      var el = area.querySelector('[data-row="sgs"]');
      if (!m.on) {
        last = null;
        var had = !!el;
        if (el) { el.querySelectorAll('video').forEach(function (v) { C.act.unsink(v); }); el.remove(); }   // the plane lets the picture and its sound go
        after(had);
        return;
      }
      var changed = !el;
      if (!el) {
        el = document.createElement('div'); el.className = 'rowtile'; el.dataset.row = 'sgs';
        var nv = document.createElement('video'); nv.muted = true; nv.autoplay = true; nv.setAttribute('playsinline', '');
        var nl = document.createElement('div'); nl.className = 'rlabel'; nl.textContent = say(C, 'stageLabel', 'On stage');
        el.appendChild(nv); el.appendChild(nl); area.appendChild(el);
        var tile = el, again = function () { marks(tile); };
        nv.addEventListener('resize', again); nv.addEventListener('loadedmetadata', again);
        if (root.ResizeObserver) new ResizeObserver(function () { requestAnimationFrame(again); }).observe(el);
      }
      var v = el.querySelector('video');
      C.act.sink(v, { role: 'strip', id: 'sgs', face: { pic: 'strip' } });   // the plane plays the strip here, at the Stage's blur
      // NAME THE SHARE: a composited strip carries no attribution of its own (a shared screen's pixels say nothing of whose
      // window it is); the label says it, from gossip, the same on every device.
      var me = C.model.me.myId(), shr = C.model.share.screenSharers();
      var lbEl = el.querySelector('.rlabel');
      if (lbEl) {
        var guest = say(C, 'aGuest', 'A guest'), join = say(C, 'nameJoin', ' & ');
        var others = shr.filter(function (id) { return id !== me; }).map(function (id) { return C.model.roster.rosterNames()[id] || (C.model.roster.peers().get(id) || {}).name || guest; });
        var mine = shr.indexOf(me) !== -1;
        lbEl.textContent = shr.length
          ? '🖥 ' + (mine && !others.length
            ? say(C, 'shareMineStage', 'Your screen — on stage')
            : !mine
              ? say(C, 'shareTheirStage', '{names}’s screen — on stage').replace('{names}', others.join(join))
              : say(C, 'shareBothStage', 'Your screen & {names}’s — on stage').replace('{names}', others.join(join)))
          : say(C, 'stageLabel', 'On stage');
        lbEl.classList.toggle('sharelabel', shr.length > 0);
      }
      // STOP ON THE SLIDE: a client demo is looking at the Stage; the button is only mine to press.
      var stop = el.querySelector('.stagestop');
      if (C.model.me.myStatus().scr) {
        if (!stop) {
          stop = document.createElement('button'); stop.type = 'button'; stop.className = 'stagestop';
          stop.addEventListener('click', function () { C.act.share(false); });
          el.appendChild(stop);
        }
        var word = say(C, 'stopShare', 'Stop sharing');
        if (stop.textContent !== word) stop.textContent = word;
      } else if (stop) stop.remove();
      marks(el);
      var ids = String(C.model.stage.ids());
      if (!last || last.sid !== m.sid || last.ids !== ids) changed = true;
      last = { sid: m.sid, ids: ids };
      after(changed);
    };
  }

  // ---- the Stage's names: every viewer draws them over its own Stage picture ----
  // The Stage strip carries faces only (no names baked into the pixels), so a name stays sharp over a blurred
  // picture, a viewer can hide the names (body.names-off) and a calm surface fades them (body.view-calm), all on
  // this screen alone. The strip packs the stagers left to right in Stage order in equal cells; one stager fills
  // the frame. A shared screen on the Stage carries its own label (the strip's .rlabel), so no names go on it.
  function stageNames(C, M) {
    var el = document.querySelector('#stagefeed [data-row="sgs"]');
    if (!el) return;
    var v = el.querySelector('video');
    var box = el.querySelector(':scope > .stgnames');
    if (!box) {
      box = document.createElement('div'); box.className = 'stgnames'; box.setAttribute('aria-hidden', 'true');
      el.appendChild(box);
      var again = function () { try { stageNames(C, M); } catch (e) {} };
      if (v) { v.addEventListener('resize', again); v.addEventListener('loadedmetadata', again); }
      if (root.ResizeObserver) new root.ResizeObserver(function () { requestAnimationFrame(again); }).observe(el);
    }
    var view = M ? M.stageViewNow : null, ids = [];
    try {
      if (view === 'self') ids = [C.model.me.myId()];
      else if (view !== 'screen') ids = C.model.stage.ids().slice();
    } catch (e) { ids = []; }
    var vw = v ? v.videoWidth : 0, vh = v ? v.videoHeight : 0, W = el.clientWidth, H = el.clientHeight;
    var want = (vw > 0 && vh > 0 && W > 0 && H > 0) ? ids : [];
    while (box.children.length > want.length) box.removeChild(box.lastChild);
    if (!want.length) { cellCards(C, M, el, [], 'stage'); return; }
    // the picture inside its box (object-fit: contain, centred)
    var k = Math.min(W / vw, H / vh), pw = vw * k, ph = vh * k, ox = (W - pw) / 2, oy = (H - ph) / 2;
    var n = want.length, cw = pw / n;
    var cards = [];
    for (var ci = 0; ci < n; ci++) cards.push({ pid: want[ci], x: ox + ci * cw, y: oy, w: cw, h: ph });
    cellCards(C, M, el, cards, 'stage');
    // one stager: a caption sized from the picture's long side; several: a bar across each cell's foot
    var lw = n === 1 ? Math.min(pw, Math.max(pw, ph) * 0.25) : cw;
    var fs = Math.max(11, Math.round(lw * 0.11));
    for (var i = 0; i < n; i++) {
      var t = box.children[i];
      if (!t) { t = document.createElement('span'); t.className = 'stgname'; box.appendChild(t); }
      var nm = nameOf(C, want[i]);
      try { if (!nm) nm = String(C.model.roster.displayName(want[i]) || ''); } catch (e) {}
      if (t.textContent !== nm) t.textContent = nm;
      t.hidden = !nm;
      t.style.left = Math.round(ox + i * cw) + 'px';
      t.style.bottom = Math.round(H - (oy + ph)) + 'px';
      t.style.width = Math.round(lw) + 'px';
      t.style.fontSize = fs + 'px';
    }
  }

  // ---- cards: a camera-off person's cell in a received picture, drawn by this viewer ----
  // A seat with its camera off sends no video, and a packer paints its cell plain (no letter, no avatar): a picture can
  // be blurred downstream and an initial must never be. Each viewer draws the card over the cell itself: the person's
  // avatar still (as it arrived, at the sender's blur) under this viewer's blur for that person, or the initial, crisp.
  // cells: [{ pid, x, y, w, h }] in host pixels. where: 'stage' for the Stage picture (its own blur rule).
  function cellCards(C, M, host, cells, where) {
    if (!host || !host.ownerDocument) return;
    var doc = host.ownerDocument;
    var box = host.querySelector(':scope > .cellcards');
    var want = [];
    for (var i = 0; i < (cells || []).length; i++) {
      var c = cells[i]; if (!c || !c.pid || !(c.w > 2) || !(c.h > 2)) continue;
      var card = false; try { card = !!C.model.roster.cardFor(c.pid); } catch (e) { card = false; }
      if (card) want.push(c);
    }
    if (!want.length) { if (box) box.remove(); return; }
    if (!box) {
      box = doc.createElement('div'); box.className = 'cellcards'; box.setAttribute('aria-hidden', 'true');
      var nm = host.querySelector(':scope > .stgnames, :scope > .name');
      if (nm) host.insertBefore(box, nm); else host.appendChild(box);
    }
    while (box.children.length > want.length) box.removeChild(box.lastChild);
    var me = ''; try { me = String(C.model.me.myId() || ''); } catch (e) {}
    for (var j = 0; j < want.length; j++) {
      var w = want[j], el = box.children[j];
      if (!el) { el = doc.createElement('div'); el.className = 'cellcard'; el.appendChild(doc.createElement('span')); box.appendChild(el); }
      var isMe = me && String(w.pid) === me;
      var url = '', hash = '';
      try {
        if (isMe) { var a = GifOS.store && GifOS.store.identity().avatar; if (a) { url = a.url || ''; hash = a.hash || ''; } }
        else { var q = C.model.roster.peers().get(w.pid); if (q && q.avatarUrl) { url = q.avatarUrl; hash = q.avatarHash || ''; } }
      } catch (e) {}
      var name = nameOf(C, w.pid); try { if (!name) name = String(C.model.roster.displayName(w.pid) || ''); } catch (e) {}
      var ini = ''; try { ini = GifOS.pure.nameInitial ? String(GifOS.pure.nameInitial(name)) : String(name || '').slice(0, 1).toUpperCase(); } catch (e) {}
      el.dataset.pid = String(w.pid);
      el.style.left = Math.round(w.x) + 'px'; el.style.top = Math.round(w.y) + 'px';
      // The whole cell: no pack burns a name, so there is no band to leave showing; the names go above the card
      // (stageNames on the Stage, cellNames on the Stadium).
      var ch = w.h;
      el.style.width = Math.round(w.w) + 'px'; el.style.height = Math.round(ch) + 'px';
      el.style.setProperty('--bw', Math.round(Math.max(w.w, w.h)) + 'px');
      var sp = el.firstChild;
      if (sp.textContent !== ini) sp.textContent = ini;
      sp.style.fontSize = Math.max(10, Math.round(Math.min(w.w, ch) * 0.45)) + 'px';
      var img = el.querySelector('img');
      if (url) {
        if (!img) { img = doc.createElement('img'); img.alt = ''; el.appendChild(img); }
        if (img.getAttribute('data-hash') !== hash) { img.src = url; img.setAttribute('data-hash', hash); }
        // the avatar at this viewer's level for that person, the one face rule's (my own avatar: none); no rule: the
        // initial alone, never an avatar unblurred
        var lv = null; try { lv = M.facePaint(img, isMe ? { pic: 'none' } : { id: w.pid, where: where, pic: 'avatar' }, 'pic'); } catch (e) { lv = null; }
        img.hidden = typeof lv !== 'number';
      } else if (img) img.remove();
      el.classList.toggle('has-img', !!url);
    }
  }

  // ---- names: the people in a received picture's cells, drawn by this viewer ----
  // No pack carries a name in its pixels (mesh-media drawOverlay burns marks only): a name burned in blurred with the
  // face it sat on (an open room blurs the whole Stadium) and a Node seat could only draw it in a block font. The pack
  // names its cells (their ids ride with the picture), so each viewer draws every named cell's name itself, crisp over
  // the face, from its own roster, or the fold's name for a person past it. A viewer's Show names off hides them
  // (body.names-off) and a calm surface fades them (body.view-calm), like tile names. A cell too small to read a name
  // in shows none, as the packer's tapestry did. cells: [{ pid, x, y, w, h }] in host pixels, the cellCards geometry.
  var CELL_NAME_MIN_PX = 48;
  function cellName(C, pid) {
    var nm = '';
    try { nm = String(C.model.roster.displayName(pid) || ''); } catch (e) { nm = ''; }
    if (nm && nm !== '\u2026') return nm;
    try {
      var mn = C.model && C.model.net && C.model.net.meshNode ? C.model.net.meshNode() : null;
      var far = mn && typeof mn.meetingPeople === 'function' ? (mn.meetingPeople() || []) : [];
      for (var i = 0; i < far.length; i++) for (var j = 0; j < ((far[i] && far[i].people) || []).length; j++) {
        var x = far[i].people[j];
        if (x && x.id === pid && x.nm) return String(x.nm);
      }
    } catch (e) {}
    return '';
  }
  // The font a cell's name is drawn at: the packer's proportion (0.11 of the cell), held to what a tile name reads at.
  function cellNameFont(w) { return Math.max(10, Math.min(16, Math.round(w * 0.11))); }
  function cellNames(C, host, cells) {
    if (!host || !host.ownerDocument) return;
    var doc = host.ownerDocument;
    var box = host.querySelector(':scope > .cellnames');
    var want = [];
    for (var i = 0; i < (cells || []).length; i++) {
      var c = cells[i]; if (!c || !c.pid || !(c.w >= CELL_NAME_MIN_PX) || !(c.h > 2)) continue;
      var nm = cellName(C, c.pid);
      if (nm) want.push({ c: c, nm: nm });
    }
    if (!want.length) { if (box) box.remove(); return; }
    if (!box) { box = doc.createElement('div'); box.className = 'cellnames'; box.setAttribute('aria-hidden', 'true'); }
    if (box.parentNode !== host || host.lastElementChild !== box) host.appendChild(box);   // above the picture and its cards
    while (box.children.length > want.length) box.removeChild(box.lastChild);
    for (var k = 0; k < want.length; k++) {
      var w = want[k].c, el = box.children[k];
      if (!el) { el = doc.createElement('span'); el.className = 'cellname'; box.appendChild(el); }
      if (el.textContent !== want[k].nm) el.textContent = want[k].nm;
      el.dataset.pid = String(w.pid);
      var l = Math.round(w.x) + 'px', t = Math.round(w.y + w.h) + 'px', wd = Math.round(w.w) + 'px', fs = cellNameFont(w.w) + 'px';
      if (el.style.left !== l) el.style.left = l;
      if (el.style.top !== t) el.style.top = t;
      if (el.style.width !== wd) el.style.width = wd;
      if (el.style.fontSize !== fs) el.style.fontSize = fs;
    }
  }
  // The names over a <video> that plays a pack's own frame (the full screen Stadium): the pack's cells (cellIds, cols,
  // its canvas size) through the video's contain fit and its transform as drawn (a Follow zoom, a blur class's scale),
  // into host, which holds the video at the video's own offset; a cell partly off the host names the part on it.
  // pack null: no names.
  function cellNamesOver(C, host, video, geom) {   // geom: a reader of the picture's geometry as painted ({ w, h, cols, ids }: model.media.stadium)
    var cells = [];
    try {
      var cv = (geom && geom()) || null, ids = cv ? cv.ids : null;
      var vw = video.videoWidth || (cv ? cv.w : 0), vh = video.videoHeight || (cv ? cv.h : 0);
      var ew = video.clientWidth, eh = video.clientHeight;
      if (ids && cv && cv.w > 2 && cv.h > 2 && vw && vh && ew && eh) {
        var G = Math.max(1, cv.cols | 0), cell = cv.w / G, kx = vw / cv.w, ky = vh / cv.h;
        var s0 = Math.min(ew / vw, eh / vh), ox = (ew - vw * s0) / 2, oy = (eh - vh * s0) / 2;   // object-fit: contain
        // A zoom (class fszoom) moves the cells; a blur class's small scale-up only hides the blur's soft rim past the
        // edge, so the names keep to the laid-out picture there.
        var cs = root.getComputedStyle(video), mm = video.classList.contains('fszoom') ? /^matrix\(([^)]*)\)/.exec(cs.transform || '') : null, m = mm ? mm[1].split(',').map(parseFloat) : null;
        var og = String(cs.transformOrigin || '0 0').split(' ').map(parseFloat), gx = og[0] || 0, gy = og[1] || 0;
        var z = m ? m[0] : 1, tx = m ? m[4] + gx - gx * m[0] : 0, ty = m ? m[5] + gy - gy * m[3] : 0;
        var bx = video.offsetLeft || 0, by = video.offsetTop || 0;
        for (var j = 0; j < ids.length; j++) {
          var x = (j % G) * cell, y = Math.floor(j / G) * cell;
          if (!ids[j] || y + cell > cv.h + 0.5) continue;
          var X = bx + tx + (ox + x * kx * s0) * z, Y = by + ty + (oy + y * ky * s0) * z, Wd = cell * kx * s0 * z, Hd = cell * ky * s0 * z;
          var x0 = Math.max(0, X), x1 = Math.min(host.clientWidth || X + Wd, X + Wd), y1 = Math.min(host.clientHeight || Y + Hd, Y + Hd);
          if (x1 - x0 > 2 && y1 - Math.max(0, Y) > 2) cells.push({ pid: String(ids[j]), x: x0, y: Y, w: x1 - x0, h: y1 - Y });
        }
      }
      // a zoom eases in: the names follow where it lands
      if (!video.__cellNamesTe) { video.__cellNamesTe = true; video.addEventListener('transitionend', function () { var a = video.__cellNamesArgs; if (a) cellNamesOver(a[0], a[1], video, a[2]); }); }
      video.__cellNamesArgs = geom ? [C, host, geom] : null;
    } catch (e) {}
    cellNames(C, host, cells);
  }
  // ---- calm: the one idle rule of the watching surfaces ----
  // After the surface's idle clock (no pointer, touch or key), a watching surface (the embed, a /cast viewer, the
  // Stage view, full screen) takes every control and label off the picture: the bar, the top buttons, Blur, the
  // Prerecorded pill and the Stage names. Only the version label stays. Each surface decides when it is calm (its
  // panels, menus and prompts hold it up); this is the one switch they all throw.
  function calm(on) {
    var b = document.body; if (!b) return;
    if (b.classList.contains('view-calm') !== !!on) b.classList.toggle('view-calm', !!on);
  }

  // ---- THE STAGE INSET: the Stage picture as one squarish floating box over what a surface shows ----
  // Every surface that floats the Stage over something else (the embed over a share, the app runtime over its app) uses
  // this one inset. It is the viewer's own drawing and nothing else: dragging, folding to a chip or enlarging it never
  // changes what the seat receives, decodes for others or forwards. Drag it; on release it settles in the nearest corner.
  // Its corner, fold and size are remembered in this browser only (opts.key).
  //   opts.el        the Stage element (the media plane paints the picture into it)
  //   opts.minBtn    the fold button inside it (a tap, never a drag)
  //   opts.key       localStorage key; opts.corner the default corner ('tl' | 'tr' | 'bl' | 'br')
  //   opts.active()  the inset shows now (the surface's own reading of the core: a share is up, the Stage has someone)
  //   opts.locked()  the viewer may not move or fold it (an embed without the inset control)
  //   opts.sizes     a plain tap on the picture switches normal / large
  //   opts.cls       body classes: { folded, dragging, big } (the surface's own CSS names)
  //   opts.words     { chip, fold, unfold } for the fold button; opts.onPaint(state) after every change
  function stageInset(opts) {
    var body = document.body, cls = opts.cls || {};
    var st = { corner: opts.corner || 'br', min: false, big: false };
    var locked = function () { try { return !!(opts.locked && opts.locked()); } catch (e) { return false; } };
    var active = function () { try { return !!opts.active(); } catch (e) { return false; } };
    function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    try {
      var sv = JSON.parse(get(opts.key) || 'null');
      if (sv && /^(t|b)(l|r)$/.test(sv.corner)) {
        st.corner = sv.corner;
        if (!locked()) { st.min = !!sv.min; st.big = !!(opts.sizes && sv.big); }   // locked: a saved fold or size is ignored
      }
    } catch (e) {}
    function save() { set(opts.key, JSON.stringify(st)); }
    function place() {
      if (body.dataset.inset !== st.corner) body.dataset.inset = st.corner;   // a repaint writes only changes
      var on = active();
      if (cls.folded) body.classList.toggle(cls.folded, !locked() && st.min);
      if (cls.big) body.classList.toggle(cls.big, on && !st.min && st.big);
      var mb = opts.minBtn, w = opts.words || {};
      if (mb) {
        if (mb.hidden !== locked()) mb.hidden = locked();
        if (mb.getAttribute('aria-pressed') !== (st.min ? 'true' : 'false')) mb.setAttribute('aria-pressed', st.min ? 'true' : 'false');
        var t = st.min ? (w.chip || 'Stage') : '–';
        if (mb.textContent !== t) mb.textContent = t;
        var tt = st.min ? (w.unfold || 'Show the Stage') : (w.fold || 'Minimize the Stage');
        if (mb.title !== tt) mb.title = tt;
      }
      if (opts.onPaint) { try { opts.onPaint(state()); } catch (e) {} }
    }
    function state() { return { corner: st.corner, min: st.min, big: st.big, on: active() }; }
    function fold(v) {
      if (locked() || !active()) return;
      st.min = v === undefined ? !st.min : !!v;
      save(); place();
    }
    function size(v) {
      if (!opts.sizes || locked() || !active() || st.min) return;
      st.big = v === undefined ? !st.big : !!v;
      save(); place();
    }
    var sf = opts.el, start = null;
    if (opts.minBtn) opts.minBtn.addEventListener('click', function (e) { e.stopPropagation(); fold(); });
    sf.addEventListener('pointerdown', function (e) {
      if (locked() || !active() || st.min) return;
      if (e.target && e.target.closest && e.target.closest('button')) return;   // a button inside the inset is a tap, not a drag
      var r = sf.getBoundingClientRect(); start = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, moved: false };
      // the capture keeps the moves coming while the pointer crosses an app's frame
      try { sf.setPointerCapture(e.pointerId); } catch (x) {}
    });
    sf.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      start.moved = true; if (cls.dragging) body.classList.add(cls.dragging);
      sf.style.left = (start.l + dx) + 'px'; sf.style.top = (start.t + dy) + 'px'; sf.style.right = 'auto'; sf.style.bottom = 'auto';
    });
    var end = function () {
      if (!start) return;
      var moved = start.moved;
      if (moved) {
        var r = sf.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        st.corner = (cy < innerHeight / 2 ? 't' : 'b') + (cx < innerWidth / 2 ? 'l' : 'r');
        save();
      }
      start = null; sf.style.left = sf.style.top = sf.style.right = sf.style.bottom = '';
      if (cls.dragging) body.classList.remove(cls.dragging);
      if (!moved && opts.sizes) size(); else place();
    };
    sf.addEventListener('pointerup', end); sf.addEventListener('pointercancel', end);
    place();
    return { place: place, state: state, fold: fold, size: size };
  }

  // ---- ONE FACE RULE for a surface's own pictures: the level comes from the media plane's facePaint (-> the core's
  // faceLevel), the same call /meet makes for the same picture. No answer (no media plane): blurred.
  function facePaint(M, el, subj, kind) { var lv; try { lv = M.facePaint(el, subj, kind); } catch (e) { lv = null; } return typeof lv === 'number' ? lv : 2; }

  // ---- THE CAMERA CHOICE a surface shows (the kit's #camchooser, camControls: Max blur, Min blur, No blur) ----
  // Each pick is the person's own. opts.pick(lvl) answers whether the camera may come on (the core's answer, e.g. the
  // app surface's step onto the Stage); a lobby or Go live opener's then() takes the pick instead. A tap anywhere but the
  // chooser or its button (opts.keep, a selector) closes it, as on /meet. opts.after() repaints the surface.
  function camChooser(ctl, el, opts) {
    if (!el) return;
    opts = opts || {};
    Array.prototype.forEach.call(el.querySelectorAll('button[data-cam-blur]'), function (b) {
      b.onclick = function () {
        var lvl = +b.dataset.camBlur, then = ctl.then();
        ctl.close();
        if (typeof then === 'function') then(lvl);
        else if (!opts.pick || opts.pick(lvl) !== false) ctl.pick(lvl);
        if (opts.after) { try { opts.after(); } catch (e) {} }
      };
    });
    document.addEventListener('pointerdown', function (e) {
      var t = e.target;
      try { if (!ctl.isOpen() || (t && t.closest && t.closest(opts.keep || '#camchooser'))) return; ctl.dismiss(); } catch (x) {}
    }, true);
  }

  // ---- THE FLOAT and its LENS: picture in picture of one video a surface shows ----
  // A browser float paints a <video>'s raw frames (no CSS). A picture this viewer sees blurred floats only through the
  // LENS: a hidden <video> the media plane paints at the strength of the view's own blur (act.sink role 'float', the
  // meeting's PIPBLUR rule, view.js pipFloatEl). A clear picture floats itself. While anything floats, the float follows
  // the level: a raw float whose picture turns blurred moves to the lens.
  //   opts.source()   the video the surface shows now (or null)
  //   opts.level(v)   this viewer's blur level for it (0 clear, 1 min, 2 max; the plane's facePaint)
  //   opts.face(v)    the face rule's subject for it (the lens wears that level, read again every frame)
  //   opts.live()     a picture may float now (false: the lens paints black and a float closes)
  //   opts.id         the lens element's id; opts.onChange() after a float opens or closes
  function stageFloat(C, opts) {
    var lens = null;
    var src = function () { try { return opts.source() || null; } catch (e) { return null; } };
    var live = function () { try { return !opts.live || !!opts.live(); } catch (e) { return false; } };
    var changed = function () { if (opts.onChange) { try { opts.onChange(); } catch (e) {} } };
    function levelOf(v) { if (!v) return 2; try { return opts.level(v); } catch (e) { return 2; } }
    function floatEl() { try { return document.pictureInPictureElement || null; } catch (e) { return null; } }
    function wkFloating(v) { return !!(v && v.webkitPresentationMode === 'picture-in-picture'); }
    function floating() { return !!floatEl() || wkFloating(src()) || !!(lens && wkFloating(lens.video)); }
    function supported() { return !!pip.kind(src() || document.createElement('video')) && !!(window.HTMLCanvasElement && HTMLCanvasElement.prototype.captureStream); }
    // The lens is a hidden <video> this surface owns; the media plane paints it (act.sink role 'float'): the picture the
    // surface shows, at the blur this viewer gives it (opts.face(v): the face rule's subject, read again every frame), while
    // the lens floats. Nothing that may float paints black.
    function lensMake() {
      if (lens) return lens;
      try {
        var video = document.createElement('video');
        video.id = opts.id || 'stage-lens';
        video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
        video.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
        document.body.appendChild(video);
        var r = C.act.sink(video, { role: 'float', id: video.id, none: true });
        if (!r || !r.ok) { C.act.unsink(video); video.remove(); return null; }
        lens = { video: video };
        video.addEventListener('enterpictureinpicture', function () { lensPaint(); changed(); });
        video.addEventListener('leavepictureinpicture', function () { changed(); });
        return lens;
      } catch (e) { return null; }
    }
    function faceOf(v) { try { return opts.face(v) || null; } catch (e) { return null; } }
    function lensPaint() {
      if (!lens) return;
      var s = src();
      C.act.sink(lens.video, !s || !live() ? { role: 'float', id: lens.video.id, none: true } : { role: 'float', id: lens.video.id, src: s, face: faceOf(s) });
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
    function exit() {
      try { if (document.pictureInPictureElement) { var ex = document.exitPictureInPicture(); if (ex && ex.catch) ex.catch(function () {}); } } catch (e) {}
      [src(), lens && lens.video].forEach(function (v) { if (wkFloating(v)) { try { v.webkitSetPresentationMode('inline'); } catch (e) {} } });
    }
    function lensReady() {
      var Z = lensMake();
      if (!Z) return Promise.resolve(null);
      lensPaint();
      if (Z.video.readyState >= 1) return Promise.resolve(Z.video);
      return new Promise(function (res) {
        var done = false, fin = function () { if (done) return; done = true; res(Z.video.readyState >= 1 ? Z.video : null); };
        Z.video.addEventListener('loadedmetadata', fin, { once: true });
        setTimeout(fin, GifOS.timings.PIP_CARD_READY_MS);
        var tick = setInterval(function () { if (done) { clearInterval(tick); return; } lensPaint(); }, lensMs());
      });
    }
    // open a float of what the surface shows (a tap, or the browser's own enter-picture-in-picture action)
    function open() {
      var v = src();
      if (!v || !live()) return Promise.resolve(false);
      if (levelOf(v) === 0) return request(v).then(function () { changed(); return true; }, function () { return false; });
      return lensReady().then(function (el) { return el ? request(el).then(function () { changed(); return true; }, function () { return false; }) : false; });
    }
    function toggle() { if (floating()) { exit(); return Promise.resolve(false); } return open(); }
    // While something floats: a raw float whose picture is now blurred moves to the lens (a float may change its element
    // with no tap while one is up), or closes when no lens can be made. A float with nothing it may show closes.
    function aim() {
      var up = floatEl();
      if (!up) return;
      if (!live()) { exit(); return; }
      if (lensUp()) { lensPaint(); return; }   // the floating lens draws what the surface shows now
      if (levelOf(up) > 0) {
        var Z = lensMake();
        if (!Z) { exit(); return; }
        lensPaint();
        request(Z.video).then(changed, function () { exit(); });
      }
    }
    function read() { var up = floatEl(); return { supported: supported(), floating: floating(), lens: lensUp(), el: up ? (up.id || up.tagName) : null, level: levelOf(src()) }; }
    return { open: open, toggle: toggle, exit: exit, aim: aim, floating: floating, supported: supported, lensUp: lensUp, level: levelOf, read: read };
  }

  // ---- TRANSCRIPT DOWNLOAD: the meeting's Download button and the embed's are this one path (Nathan 2026-11-26) ----
  // The plain .txt as the core writes it (model.chat.transcriptFile()); with this device's screenshots (model.media.shots(), taken by the media
  // plane's sampler js/core/media/shots.js) it is the .zip instead: transcript.txt (pictures as markers), transcript.md, a self-contained transcript.html and shots/.
  // With encrypted saving on, either one is saved as a sealed .gifosseal file.
  // f is the core's transcript file (model.chat.transcriptFile()); who(shot) names a screenshot's screen. Resolves when the file was handed to the browser.
  function trDownload(C, f, who) {
    var blob = f.blob, name = f.name, SS = null, pics = [], zipped = Promise.resolve();
    try { SS = GifOS.shareShots; pics = C.model.media.shots() || []; } catch (e) {}
    if (SS && pics.length) {
      var mine = C.model.cc.trLang();
      var lines = C.model.cc.trBlocks().map(function (l) { return { at: l.at, text: '[' + new Date(l.at).toLocaleTimeString() + '] ' + l.by + (l.lang && l.lang !== mine ? ' (' + l.lang + ')' : '') + ': ' + C.model.cc.trNote(l) + l.text }; });
      zipped = SS.exportZip(lines, name.replace(/\.txt$/, '').replace(/_/g, ' '), who, pics).then(function (z) { blob = z; name = name.replace(/\.txt$/, '.zip'); }, function () {});
    }
    // Sealing on (js/gifos-atrest.js): the .txt or .zip is saved encrypted. A required seal that cannot be made
    // saves nothing (the core says why on the status line).
    var AR = null; try { AR = GifOS.atRest; } catch (e) {}
    return zipped.then(function () {
      return AR ? AR.forDownload(blob, name, /\.zip$/.test(name) ? 'transcript-zip' : 'transcript').then(function (f) { blob = f.blob; name = f.name; }) : null;
    }).then(function () {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, GifOS.timings.TRANSCRIPT_DL_REVOKE_MS);
    });
  }

  // A tap on a screenshot in a transcript (img[data-shot]) shows it full size over the page; a tap or Escape closes it.
  // words(shot) is the surface's caption. Wired once per page.
  // ---- THE MIC BUTTON AND THE DEVICE CHOOSER (#micchooser), one for every surface (LAYERDONE family 5) ----
  // A tap on the Mic toggles mute, like every mute button (act.mic: the core says whether this seat may take its
  // microphone, the media plane captures). The device chooser is behind a press-and-hold (or a right-click / the Up arrow
  // key), so a tap never lands on a list the person did not ask for; More > Speaker (#spkbtn) opens the same element with
  // the speaker rows alone. The rows are the media plane's, measured when the chooser opens (act.micChooser ->
  // model.media.mic()); a pick is the person's own (act.micPick, act.speakerPick). btn: the surface's Mic button (null: a
  // surface with none; click() is its tap). opts.place(el, anchor): the surface's popover placement.
  // -> { click, tap, isOpen, close }
  function micControls(C, btn, opts) {
    opts = opts || {};
    var T = function (k, en) { try { return GifOS.pure.uiText(k, en); } catch (e) { return en; } };
    var holdT = 0, held = false;
    function box() { return document.getElementById('micchooser'); }
    function isOpen() { var el = box(); return !!(el && !el.hidden); }
    function close(refocus) {
      var el = box();
      var from = (el && el.dataset.from === 'spk') ? document.getElementById('spkbtn') : btn;
      if (el) { el.hidden = true; delete el.dataset.from; }
      try { btn.setAttribute('aria-expanded', 'false'); } catch (e) {}
      try { var sb = document.getElementById('spkbtn'); if (sb) sb.setAttribute('aria-expanded', 'false'); } catch (e) {}
      if (refocus && from) { try { from.focus(); } catch (e) {} }
    }
    // the plane's rows now (shut: the chooser is opening, so the camera chooser shuts first)
    function rows(shut) {
      if (shut && camCtl && camCtl.isOpen()) camCtl.close();
      try { C.act.micChooser(); return C.model.media.mic() || null; } catch (e) { return null; }
    }
    // One row of a device pop-up, and a section name over rows.
    function row(text, checked, onPick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(!!checked));
      b.textContent = text;
      b.onclick = onPick;
      return b;
    }
    function head(el, text) {
      var h = document.createElement('div');
      h.className = 'devhead';
      h.setAttribute('role', 'presentation');
      h.textContent = text;
      el.appendChild(h);
    }
    function spkRows(el, f) {
      f.spks.forEach(function (m, i) {
        var b = row(m.label || T('spkNumbered', 'Speaker {n}').replace('{n}', String(i + 1)), m.id === f.spkOn, function () { close(true); C.act.speakerPick(m.id); });
        b.dataset.spkId = m.id; if (m.route) b.dataset.route = m.route;
        el.appendChild(b);
      });
    }
    function shown(el, anchor) {
      el.hidden = false;
      anchor.setAttribute('aria-expanded', 'true');
      if (opts.place) opts.place(el, anchor);
      var first = el.querySelector('[aria-checked="true"]') || el.querySelector('button');
      if (first) { try { first.focus(); } catch (e) {} }
    }
    function openSpk() {
      var el = box(), sb = document.getElementById('spkbtn');
      var f = rows(false);
      if (!el || !sb || !f || !f.spks.length) return;
      f = rows(true);
      el.textContent = '';
      el.dataset.from = 'spk';
      el.setAttribute('aria-label', T('spkChooseAria', 'Choose a speaker'));
      spkRows(el, f);
      try { if (window.__raiseEar) window.__raiseEar.chooserRow(el, row); } catch (e) {}   // the "Raise to ear" switch (js/raise-ear.js)
      shown(el, sb);
    }
    function openMic() {
      var el = box();
      if (!el || !btn) return;   // every page with a Mic button carries #micchooser
      var f = rows(true);
      if (!f) return;
      el.textContent = '';
      el.setAttribute('aria-label', f.spks.length ? T('micSpkChooseAria', 'Choose a microphone or speaker') : T('micChooseAria', 'Choose a microphone'));
      if (f.spks.length) head(el, T('micHead', 'Microphone'));
      f.mics.forEach(function (m, i) {
        var b = row(m.label || T('micNumbered', 'Microphone {n}').replace('{n}', String(i + 1)), m.id === f.last, function () { close(true); C.act.micPick(m.id); });
        b.dataset.micId = m.id;
        el.appendChild(b);
      });
      if (f.spks.length) { head(el, T('spkHead', 'Speaker')); spkRows(el, f); }
      shown(el, btn);
    }
    function chooseNow(byHold) {
      if (byHold) held = true;   // the click that ends this press is not a tap (cleared by the next press)
      if (isOpen()) return;
      var f = rows(false);
      if (!f || f.n < 2) return;
      openMic();
    }
    // the float's mic button, the OS mic toggle: a chooser left open in the page shuts, and the tap goes on
    function tap() { if (isOpen()) close(false); return C.act.mic(); }
    function click() {
      if (held) { held = false; return; }   // the press that opened the chooser ends here: it is not a tap
      if (isOpen()) { close(true); return; }
      tap();
    }
    var holdClear = function () { if (holdT) { clearTimeout(holdT); holdT = 0; } };
    if (btn) {
      btn.addEventListener('pointerdown', function (e) { if (e.button > 0) return; held = false; holdClear(); holdT = setTimeout(function () { holdT = 0; chooseNow(true); }, GifOS.timings.MIC_HOLD_MS); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { btn.addEventListener(ev, holdClear); });
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); holdClear(); chooseNow(false); });
      btn.addEventListener('keydown', function (e) { if (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); chooseNow(false); } });
      btn.onclick = click;
    }
    var sb0 = document.getElementById('spkbtn');
    if (sb0) sb0.onclick = function () { if (isOpen()) close(true); else openSpk(); };
    var el0 = box();
    if (el0) el0.addEventListener('keydown', function (e) {
      var buttons = Array.prototype.slice.call(el0.querySelectorAll('button'));
      if (!buttons.length) return;
      var i = buttons.indexOf(document.activeElement);
      var next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % buttons.length;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + buttons.length) % buttons.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = buttons.length - 1;
      if (next < 0) return;
      e.preventDefault();
      try { buttons[next].focus(); } catch (err) {}
    });
    if (el0) document.addEventListener('pointerdown', function (e) {
      if (!isOpen()) return;
      var t = e.target;
      if (t && t.closest && t.closest('#micchooser, #mic, #spkbtn')) return;
      close(false);
    }, true);
    return { click: click, tap: tap, isOpen: isOpen, close: close };
  }

  // ---- THE CAMERA BUTTON AND ITS CHOOSER (#camchooser), one for every surface (LAYERDONE family 5) ----
  // The chooser is the only way on. A tap while the camera is off leaves it off and asks Max blur / Min blur / No blur; a
  // tap while it is on turns it off at once; dismissing the chooser turns nothing on (act.cam: the core's gates, its
  // answer 'open' or 'dismiss'). A lobby or Go live opener supplies then(lvl) and takes the pick itself. With more than one
  // camera (not a phone: its cameras are front and back, Flip switches) the rows list them under the blur choices; they
  // are the media plane's, measured when the chooser opens (act.camChooser -> model.media.cam()), and a row is the person's
  // own pick (act.camDevice). A blur pick turns the camera on at that level (act.camPick). The core shutting the camera
  // (changed('cam')) shuts a chooser left open. btn: the surface's Camera button (null: a surface with none; tap() is its
  // tap). opts.place(el, anchor): the surface's popover placement. opts.may(): the surface's own last word before a pick
  // turns the camera on (the player on another site: embed.js devOn). -> { tap, open, close, dismiss, isOpen, pick, then, anchor }
  var camCtl = null;   // the page's camera chooser: the microphone chooser shuts it as it opens
  function camControls(C, btn, opts) {
    opts = opts || {};
    var T = function (k, en) { try { return GifOS.pure.uiText(k, en); } catch (e) { return en; } };
    var then = null, anchorEl = null;
    function box() { return document.getElementById('camchooser'); }
    function isOpen() { var el = box(); return !!(el && !el.hidden); }
    function close() {
      then = null;
      try { var el = box(); if (el) el.hidden = true; } catch (e) {}
      if (btn) { try { btn.setAttribute('aria-expanded', 'false'); } catch (e) {} }
    }
    function dismiss() {
      // Only when it is open: the bar nudge, reset, resize and drag call this, and refocusing #cam
      // with no chooser open stole the keyboard from the bar grip.
      if (!isOpen()) return;
      var back = (anchorEl && anchorEl.isConnected) ? anchorEl : btn;
      close();
      if (back && back.focus) { try { back.focus(); } catch (e) {} }
    }
    // the plane's rows now (the background picker's pipe is set up at the first open)
    function rows() { try { C.act.camChooser(); return C.model.media.cam() || null; } catch (e) { return null; } }
    function row(text, checked, onPick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(!!checked));
      b.textContent = text;
      b.onclick = onPick;
      return b;
    }
    function head(el, text) {
      var h = document.createElement('div');
      h.className = 'devhead';
      h.setAttribute('role', 'presentation');
      h.textContent = text;
      el.appendChild(h);
    }
    // THE CAMERA PICKER: f = model.media.cam(): { phone, cams: [{ id, label }], cur } (cur: the camera open now)
    function fillCamDevices(f) {
      var box = document.getElementById('camdevs');
      if (!box) return;
      box.textContent = '';
      var camPhone = !f || f.phone, cams = (f && f.cams) || [];
      box.hidden = !(!camPhone && cams.length > 1 && anchorEl === btn);
      if (box.hidden) return;
      box.setAttribute('aria-label', T('camDevAria', 'Camera'));
      head(box, T('camHead', 'Camera'));
      cams.forEach(function (m, i) {
        var b = row(m.label || T('camNumbered', 'Camera {n}').replace('{n}', String(i + 1)), m.id === f.cur, function () { pickDevice(m.id); });
        b.dataset.camId = m.id;
        box.appendChild(b);
      });
    }
    // A camera row opens that camera in place of the current one (the plane's re-grab: same stream, every sender re-fed,
    // blur pipe kept) and turns the camera on with the blur already chosen; the button keeps the focus after a switch.
    function pickDevice(id) {
      close();
      if (opts.may && !opts.may()) return;
      if (C.act.camDevice(id) && btn && btn.focus) { try { btn.focus(); } catch (e) {} }
    }
    function open(anchor, thenPick) {
      var el = box();
      if (!el) return;
      follow();
      var tray = document.getElementById('reacttray');
      if (tray && !tray.hidden) {
        tray.hidden = true;
        var rb = document.getElementById('reactbtn');
        if (rb) { rb.setAttribute('aria-expanded', 'false'); rb.setAttribute('aria-pressed', 'false'); rb.classList.remove('on'); }
      }
      var bar = document.querySelector('.bar');
      var more = document.getElementById('bartoggle');
      if (bar && more && !bar.classList.contains('collapsed') && anchor === btn) more.click();
      then = typeof thenPick === 'function' ? thenPick : null;
      anchorEl = anchor || btn;
      el.dataset.anchor = (anchorEl && anchorEl.id) || 'cam';
      el.setAttribute('aria-label', T('camChooseAria', 'Choose how you appear'));
      var wish = GifOS.pure.blurLevel(C.model.me.myStatus().blur);
      Array.prototype.forEach.call(el.querySelectorAll('button[data-cam-blur]'), function (b) { b.setAttribute('aria-checked', String(+b.dataset.camBlur === wish)); });
      fillCamDevices(rows());
      if (GifOS.meetBgfx) GifOS.meetBgfx.fillPicker(el, T);
      el.hidden = false;
      if (anchor === btn && btn) btn.setAttribute('aria-expanded', 'true');
      if (opts.place) opts.place(el, anchorEl);
      var first = el.querySelector('#campick-max') || el.querySelector('button');
      if (first) { try { first.focus(); } catch (e) {} }
    }
    // ONE CAMERA TAP (the dock's Camera, the OS camera toggle, the V key)
    function tap() {
      var w = C.act.cam(isOpen());
      if (w === 'dismiss') dismiss();
      else if (w === 'open') open(btn);
      return w;
    }
    // A blur pick (the chooser closed first): the camera comes on at that level; the button keeps the focus.
    function pick(lvl) {
      if (opts.may && !opts.may()) return;
      C.act.camPick(lvl);
      if (btn && btn.focus) { try { btn.focus(); } catch (e) {} }
    }
    if (btn) btn.onclick = tap;
    // The pop-up follows the core while it is open: a camera change shuts it ('cam'), and the plane's new camera list
    // refills it ('media.cam': the cameras are named only once one was allowed). Subscribed at the first open, never at
    // build: a view part builds its controls at the first step, before the core's top level has run (audio.js, embed.js),
    // and the core's notify mechanism is not there yet.
    var followed = false;
    function follow() {
      if (followed) return;
      followed = true;
      if (!opts.B) return;   // opts.B: the link's paint bus, where the core says its topics
      opts.B.on('cam', function () { if (isOpen()) close(); });
      opts.B.on('media.cam', function () { if (isOpen()) fillCamDevices(C.model.media.cam()); });
    }
    camCtl = { tap: tap, open: open, close: close, dismiss: dismiss, isOpen: isOpen, pick: pick,
      then: function () { return then; }, anchor: function () { return anchorEl; } };
    return camCtl;
  }

  var shotsTapWired = false;
  function shotsTap(C, words) {
    if (shotsTapWired) return;
    shotsTapWired = true;
    document.addEventListener('click', function (e) {
      var img = e.target && e.target.closest ? e.target.closest('img[data-shot]') : null;
      if (!img) return;
      e.preventDefault();
      var id = img.getAttribute('data-shot'), s = null, l = [];
      try { l = C.model.media.shots() || []; } catch (x) {}
      for (var i = 0; i < l.length; i++) if (l[i].id === id) s = l[i];
      if (!s) return;
      var w = ''; try { w = words(s); } catch (x) {}
      var old = document.getElementById('shareshot-view'); if (old) old.remove();
      var bg = document.createElement('div');
      bg.id = 'shareshot-view'; bg.className = 'shareshot-view'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
      var pic = document.createElement('img'); pic.src = s.url; pic.alt = w;
      var cap = document.createElement('div'); cap.className = 'shareshot-cap'; cap.textContent = w;
      bg.appendChild(pic); bg.appendChild(cap);
      var close = function () { bg.remove(); document.removeEventListener('keydown', key, true); };
      var key = function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
      bg.addEventListener('click', close);
      document.addEventListener('keydown', key, true);
      document.body.appendChild(bg);
    });
  }

  // ---- THE MEDIA LIBRARY'S PURE HELPERS (decision D2): a view never names GifOS.meshMedia; it takes these ----
  // clock(ms, tick): a paint clock that keeps time in a hidden tab (the library's Worker clock), else an interval.
  // Returns stop().
  function clock(ms, tick) {
    var MM = GifOS.meshMedia, clk = MM && MM.workerClock;
    if (typeof clk === 'function') { var h = clk(ms, tick); return function () { h.stop(); }; }
    var iv = setInterval(tick, ms); return function () { clearInterval(iv); };
  }
  // faceRect(j, n, cols, w, h): where the composite placed cell j of n in a w x h picture (the library's faceSrcRect), or
  // null where no library offers it.
  function faceRect(j, n, cols, w, h) {
    var MM = GifOS.meshMedia;
    return MM && typeof MM.faceSrcRect === 'function' ? MM.faceSrcRect(j, n, cols, w, h) : null;
  }
  // packGrid(n, kind): the grid the packer lays n faces in ({ cols, rows }), or null where no library offers it.
  function packGrid(n, kind) {
    var MM = GifOS.meshMedia;
    return MM && typeof MM.packGrid === 'function' ? MM.packGrid(n, kind) : null;
  }

  // THE CARE LINES: the core says changed('care') when the care camera seat's standing line changes (model.care.line) and
  // changed('alarm') when the camera watch asks about an alarm (model.care.alarm); js/core/view/care.js and alarm.js paint
  // them on any surface that loaded them. The person's presses go back as act.careCamera / act.alarmAnswer; the core decides.
  function careLines(C, B) {   // B: the link's paint bus
    B.on('care', function () {
      var V = GifOS.careView, line = null, who = null;
      // the line that a GifOS Monitor watches this meeting (model.care.watched: the watching seats' names; [] = none)
      try { who = C.model.care.watched ? C.model.care.watched() : null; } catch (e) { who = null; }
      if (V && typeof V.watched === 'function') { try { V.watched(who || []); } catch (e) {} }
      try { line = C.model.care.line(); } catch (e) { line = null; }
      if (!line || !V || typeof V.camera !== 'function') return;
      try { V.camera(line, function (what, min) { return C.act.careCamera(what, min); }); } catch (e) {}   // min: the pause pick ('pause')
    });
    B.on('alarm', function () {
      var V = GifOS.alarmView, al = null;
      try { al = C.model.care.alarm(); } catch (e) { al = null; }
      if (!al || !V || typeof V.show !== 'function') return;
      try { V.show(al, function (v) { return C.act.alarmAnswer(v); }); } catch (e) {}
    });
  }
  function esc(s) { return GifOS.std.escapeHtml(s); }

  // SOUND OFF, AND WHY (read for drawing): 'muted' (this person's Mute, the broadcast viewer's Stage sound: the core's
  // model.media.heard()), 'volume' (the Stage level at 0: a phone ignores element volume, so 0 is silence), 'held' (sound the device
  // holds back: an element the browser refused to start, or a stopped context under the ear; one tap fixes it), or ''.
  function soundOff(C, M) {
    try {
      if (!C || !C.model) return '';
      if (!C.model.media.heard()) return 'muted';
      if (!(Number(C.model.media.mix().stage) > 0)) return 'volume';
      if (C.model.media.soundHeld()) return 'held';   // the plane's held sound, asked through the meeting
    } catch (e) {}
    return '';
  }
  GifOS.viewKit = { version: 1, keepLead: keepLead, keepChoiceHtml: keepChoiceHtml, keepPicked: keepPicked, keepPick: keepPick, soundOff: soundOff, clock: clock, micControls: micControls, camControls: camControls, shotsTap: shotsTap, faceRect: faceRect, packGrid: packGrid, host: host, part: part, watchCount: watchCount, nameOf: nameOf, present: present, pip: pip, fullscreen: fullscreen, armAppGif: armAppGif, clearButtons: clearButtons, clearReport: clearReport, clearReportButton: clearReportButton, stageTile: stageTile, stageNames: stageNames, cellCards: cellCards, cellNames: cellNames, cellNamesOver: cellNamesOver, cellName: cellName, calm: calm, facePaint: facePaint, camChooser: camChooser, stageInset: stageInset, stageFloat: stageFloat, trDownload: trDownload, careLines: careLines, esc: esc };
})(typeof window !== 'undefined' ? window : globalThis);
