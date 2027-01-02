/*
 * remotectl/aware.js — Remote Control awareness: the ONE check every remote-aware behaviour reads.
 * Layer: Core
 *
 * While a person drives their home GifOS from their phone (Remote Control), the home seat behaves exactly as if they
 * were at home: nobody can tell they are remote. Only where the person allows the "remote control awareness" ability
 * may the meeting or an app learn it, and then only through this file:
 *   - the meeting shows "Reconnecting…" on this person while the phone's link is down;
 *   - an app that declares remoteAware can ask whether its person is remote (two booleans, nothing else).
 * With the ability off, both answer "no", and the seat is indistinguishable from a person at home.
 * NOT awareness: the phone's microphone and its two cameras are this computer's devices during a session, at the GifOS
 * level, whatever the ability says: the person takes over the mic and the cameras from the phone.
 * They are named as any computer's cameras are ("Front camera", "Back camera"), never as remote ones, and each turns on
 * only by a tap on the phone; the home webcam and microphone never open.
 *
 * Who: 'meet' (the meeting; on unless the person switches it off) or 'app:<key>', where <key> is the runtime's
 * unfakeable key for the app (its verified signer plus appId, or its code), so a copy that claims another app's appId
 * never inherits that app's switch. An app must also declare the ability in its manifest. A switch that cannot be read
 * (storage blocked) reads OFF, for an app and for the meeting alike.
 *
 * Apps CAN tell an injected touch from a real one: a browser marks every event a page makes with isTrusted false, and no
 * web page can hide that. An app that checks isTrusted may therefore notice it is being driven over Remote Control even
 * with the ability off (the Abilities text says so).
 *
 * This is a consent switch, not a purchase: nothing here reads plans, passes or rights, and none can grant or block it.
 * The session itself is the Remote Control shell's (js/remotectl/home.js, GifOS.rcHome); this file is the only reader
 * of its state outside the shell.
 * ES5, like the pages that load it (Safari 12).
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.remoteCtl) return;
  var MEET = 'meet';
  var WHO = /^app:[A-Za-z0-9:._|-]{1,200}$/;

  // The shell holding this page, if any: this window, or a same-origin parent (the session frame). A cross-origin
  // parent throws on access and is not a shell.
  // A walk that cannot pass a frame in between (another origin) also tries the top window; a page inside frames that
  // can see no window above it at all reads as inside a shell for the refusals (fail closed).
  var walkBlocked = false;
  function shell() {
    walkBlocked = false;
    var at = function (w) { var g = w && w.GifOS; return g && g.rcHome && typeof g.rcHome.session === 'function' ? g.rcHome : null; };
    try {
      var w = root;
      for (var i = 0; i < 16 && w; i++) {
        var s = at(w); if (s) return s;
        if (!w.parent || w.parent === w) return null;
        w = w.parent;
      }
    } catch (e) { walkBlocked = true; }
    try { var t = at(root.top); if (t) { walkBlocked = false; return t; } } catch (e) { walkBlocked = true; }
    return null;
  }
  // After a blocked walk: could a Remote Control shell still be above? The shell is always a same-origin GifOS window, so
  // only when one of this page's ancestors has this page's origin (location.ancestorOrigins, Chromium and WebKit). Without
  // that list (Firefox), only the embed page is known to have no shell above it (a meeting on someone's own site, whose
  // frame guard lets any parent in); every other page still fails closed, and so does an opaque ('null') origin.
  function shellMayBeAbove() {
    var loc = root.location, me = loc && loc.origin;
    if (!me || me === 'null') return true;
    var ao = null; try { ao = loc.ancestorOrigins; } catch (e) { ao = null; }
    if (ao && typeof ao.length === 'number') {
      for (var i = 0; i < ao.length; i++) if (ao[i] === me) return true;
      return false;
    }
    return root.__gifosEmbed !== true;
  }
  function session() {
    var s = shell();
    if (!s) return null;
    try { var o = s.session(); return o && o.live ? { down: o.link === 'down' } : null; } catch (e) { return null; }
  }
  function key(who) { return 'gifos_rcaware_' + who; }
  function allowed(who) {
    var v;
    try { v = root.localStorage.getItem(key(who)); } catch (e) { return false; }   // unreadable: off
    return v !== '0';
  }
  // The person's switch (the Abilities sheet for an app, the Remote Control screen for the meeting).
  function setAllowed(who, on) {
    if (who !== MEET && !WHO.test(who)) return false;
    try { if (on) root.localStorage.removeItem(key(who)); else root.localStorage.setItem(key(who), '0'); return true; } catch (e) { return false; }
  }

  // THE CHECK. declared: the app's manifest declares remoteAware (the meeting always does).
  function aware(who, declared) {
    if (who !== MEET && !(declared === true && WHO.test(String(who)))) return false;
    if (!session()) return false;
    return allowed(who);
  }

  // ---- the session's devices (NOT awareness: they reveal nothing) ----
  // The phone's cameras, as this computer's cameras while a session is live, under ordinary names.
  function cameras() {
    if (!session()) return [];
    return [{ id: 'front', facing: 'user', label: 'Front camera' }, { id: 'back', facing: 'environment', label: 'Back camera' }];
  }

  // ---- the remote-aware behaviours: each reads aware() and nothing else ----
  // The home seat's status says "Reconnecting…" while the phone's link is down.
  function reconnecting() {
    if (!aware(MEET)) return false;
    var s = session();
    return !!(s && s.down);
  }
  // What an app may learn: two booleans.
  function appState(appKey, declared) {
    var who = 'app:' + String(appKey || '');
    if (!aware(who, declared)) return { remote: false, reconnecting: false };
    var s = session();
    return { remote: true, reconnecting: !!(s && s.down) };
  }

  // ---- safety rules (NOT awareness: they reveal nothing to anyone, and hold whatever the switch says) ----
  // refuse(what): during a Remote Control session, money moves ('pay'), exporting or unsealing the identity ('identity')
  // and adding a device ('device') are refused, whoever asks. The phone is told why. Callers stop when it answers true.
  function refuse(what) {
    var s = shell();
    if (!s && walkBlocked && root.top !== root && shellMayBeAbove()) return true;   // cannot tell whether a shell is above: refuse
    var live = false; try { live = !!(s && s.session().live); } catch (e) { live = false; }
    if (!live) return false;
    try { if (typeof s.refused === 'function') s.refused(String(what || '')); } catch (e) {}
    return true;
  }
  // byPerson(ev): did the person do this? A trusted event, or one the Remote Control injector dispatched for the person's
  // own proven phone (the shell keeps those in a set no app frame can reach). The one check for "a person's act".
  function byPerson(ev) {
    if (!ev) return false;
    if (ev.isTrusted === true) return true;
    var s = shell();
    try { return !!(s && typeof s.injected === 'function' && s.injected(ev)); } catch (e) { return false; }
  }

  // ---- the session hop ----
  // A Remote Control session room carries one person's own home screen to their own phone, and that phone's mic and
  // camera back: two seats, the same person, each proven (the home checked the phone's device key; the phone reached a
  // room only its paired home hosts). That one hop is exempt from the meeting's outgoing blur and explicit-content holds:
  // it is the person looking at their own screen. It never touches what the home screen itself shows: the meetings inside
  // it apply every rule to everyone, and the capture is of what they painted, so nothing reaches the phone clearer than
  // the home seat may see it. A third seat, a seat other than the proven one, or a changed channel (the core clears the
  // proven seat) ends the exemption at once.
  // sessionClear(s): s = { proven, peer, others } from the core: the seat this surface proved, the seat on the
  // authenticated channel now, and how many other seats the room has.
  function sessionClear(s) {
    return !!(s && s.proven && s.peer && s.proven === s.peer && s.others === 1);
  }

  // THE SESSION FRAME ADOPTS ITSELF: a page that finds the Remote Control shell above it asks the shell to install the
  // device port and the navigation guards now, while its own scripts load, not at its load event. The shell checks it is
  // its own session frame; anything else it ignores.
  try {
    if (root.parent && root.parent !== root) {
      var sh = shell();
      if (sh && typeof sh.adopt === 'function') sh.adopt(root);
    }
  } catch (e) {}

  GifOS.remoteCtl = {
    aware: aware, allowed: allowed, setAllowed: setAllowed, refuse: refuse, byPerson: byPerson, sessionClear: sessionClear,
    cameras: cameras, reconnecting: reconnecting, appState: appState,
    // every remote-aware behaviour, by name (the unit test turns the ability off and checks each answers "no")
    behaviours: ['reconnecting', 'appState'],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.remoteCtl;
})(typeof window !== 'undefined' ? window : globalThis);
