/*
 * ear-mode.js: hold the phone to your ear like a normal phone call.
 *
 * One concept: the sound route. When the meeting's sound is on the EARPIECE (Android: the Speaker choice "Earpiece (hold to
 * ear)", read through window.__meetRoute from the media plane), the page goes dark:
 *   - a full black cover over everything, so a cheek can't tap Leave, Mute or anything else; every touch on it is swallowed;
 *   - the page stops painting under it, and lets the screen rest: the phone's own timeout turns the screen off and the call
 *     goes on (Chrome keeps a page with a live microphone running);
 *   - a deliberate press-and-hold (EAR_WAKE_HOLD_MS) anywhere on it brings the meeting back; the route stays the earpiece;
 *   - it ends by itself when the sound leaves the earpiece (Speaker picked, a headset, the microphone let go, Leave).
 * The web has no proximity sensor (no ProximitySensor / deviceproximity in Chrome or Safari), so the screen
 * can't wake when the phone leaves the ear: the hold is the wake. Inside the GifOS Meet app the shell has the sensor: the page
 * tells it {cmd:'ear', on} and the shell turns the screen off at the ear and on away from it (no cover: the system does it).
 * On an iPhone the earpiece is the 'Receiver' speaker choice; Ear mode follows it the same way.
 */
(function () {
  'use strict';
  if (window.__earMode) return;
  var GifOS = window.GifOS = window.GifOS || {};
  function ms(name) { return GifOS.timings[name]; }   // js/timings.js loads first (gifos timings.json)
  function txt(key, en) {
    var L = GifOS.i18n;
    try { if (L && L.ui() !== 'en' && L.has('meet.' + key)) return L.t('meet.' + key); } catch (e) {}
    return en;
  }
  function route() { try { return typeof window.__meetRoute === 'function' ? window.__meetRoute() : 'media'; } catch (e) { return 'media'; } }
  function nativeEar() {
    var N = window.GifosNative;
    try { return !!(N && typeof N.ear === 'function' && N.info && N.info().proximity === true); } catch (e) { return false; }
  }

  var root = document.documentElement;
  var st = { dark: false, onEar: false, out: false, rest: false, enters: 0, wakes: 0, since: 0, why: '' };
  var cover = null, hint = null, ring = null, again = null, holdT = 0, hintT = 0, holdFrom = 0;

  function css() {
    if (document.getElementById('earmode-css')) return;
    var s = document.createElement('style');
    s.id = 'earmode-css';
    s.textContent =
      '#earmode{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483646;background:#000;touch-action:none;-webkit-user-select:none;user-select:none;' +
      '-webkit-touch-callout:none;display:flex;align-items:center;justify-content:center;flex-direction:column;cursor:default}' +
      '#earmode .em-hint{color:#555;font:500 17px/1.4 system-ui,sans-serif;text-align:center;padding:0 24px;transition:opacity .6s}' +
      '#earmode .em-hint.off{opacity:0}' +
      '#earmode .em-ring{width:72px;height:72px;border-radius:50%;margin-top:18px;border:3px solid #333;opacity:0;transition:opacity .2s}' +
      '#earmode.holding .em-ring{opacity:1;border-color:#8ab4ff;animation:em-fill var(--em-hold) linear forwards}' +
      '#earmode.holding .em-hint{opacity:1;color:#bbb}' +
      '@keyframes em-fill{from{transform:scale(.55)}to{transform:scale(1)}}' +
      // nothing under the cover paints (video decoders keep running, the sound is untouched)
      'html.ear-mode body>*:not(#earmode){visibility:hidden!important}' +
      '#earmode-again{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:2147483645;' +
      'padding:10px 16px;border-radius:22px;border:1px solid rgba(255,255,255,.25);background:rgba(20,20,26,.92);color:#fff;' +
      'font:600 15px system-ui,sans-serif;min-height:44px}';
    (document.head || root).appendChild(s);
  }

  function swallow(e) { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }
  function holdStart(e) {
    swallow(e);
    if (holdT) return;
    holdFrom = Date.now();
    cover.classList.add('holding');
    hint.classList.remove('off');
    holdT = setTimeout(function () { holdT = 0; wake('hold'); }, ms('EAR_WAKE_HOLD_MS'));
  }
  function holdEnd(e) {
    if (e) swallow(e);
    if (!holdT) return;
    clearTimeout(holdT); holdT = 0;
    if (cover) { cover.classList.remove('holding'); fadeHint(); }
  }
  function fadeHint() { clearTimeout(hintT); hintT = setTimeout(function () { if (hint) hint.classList.add('off'); }, ms('EAR_HINT_MS')); }

  function makeCover() {
    css();
    cover = document.createElement('div');
    cover.id = 'earmode';
    cover.setAttribute('role', 'region');   // a screen cover, not a popup: it has no controls, only the hold
    cover.setAttribute('aria-label', txt('earModeLabel', 'Ear mode: the screen is dark while you hold the phone to your ear'));
    cover.style.setProperty('--em-hold', ms('EAR_WAKE_HOLD_MS') + 'ms');
    hint = document.createElement('div');
    hint.className = 'em-hint';
    hint.textContent = txt('earModeHint', 'Ear mode. Touch and hold to see the meeting.');
    ring = document.createElement('div');
    ring.className = 'em-ring';
    cover.appendChild(hint); cover.appendChild(ring);
    cover.addEventListener('pointerdown', holdStart, true);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { cover.addEventListener(n, holdEnd, true); });
    ['click', 'dblclick', 'contextmenu', 'wheel', 'touchmove', 'gesturestart'].forEach(function (n) { cover.addEventListener(n, swallow, { capture: true, passive: false }); });
    // touchstart too: some WebViews send no pointer events to a fixed layer before the first scroll; the hold starts here then
    cover.addEventListener('touchstart', function (e) { if (!holdT) holdStart(e); else swallow(e); }, { capture: true, passive: false });
    cover.addEventListener('touchend', holdEnd, { capture: true, passive: false });
  }

  function enter(why) {
    if (st.dark) return;
    st.dark = true; st.enters++; st.since = Date.now(); st.why = why || '';
    hideAgain();
    if (nativeEar()) { st.onEar = true; try { window.GifosNative.ear(true); } catch (e) {} return; }   // the shell's sensor turns the screen off
    if (!cover) makeCover();
    root.classList.add('ear-mode');
    document.body.appendChild(cover);
    hint.classList.remove('off'); fadeHint();
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    // Raise to ear on the web watches the motion sensors for the put-down; a sleeping screen stops them, so the screen stays
    // on (black) while it watches
    var watching = false; try { watching = !!(window.__raiseEar && window.__raiseEar.keepAwake()); } catch (e) {}
    st.rest = !watching;
    try { if (!watching && typeof window.__meetScreenRest === 'function') window.__meetScreenRest(true); } catch (e) {}
  }
  // back to the meeting; 'hold' = the person asked (stay out until the route changes or they ask again)
  function wake(why) {
    if (!st.dark) return;
    st.dark = false; st.why = why || '';
    if (why === 'hold') { st.wakes++; st.out = true; }
    if (st.onEar) { st.onEar = false; try { window.GifosNative.ear(false); } catch (e) {} }
    holdEnd();
    if (cover && cover.parentNode) cover.parentNode.removeChild(cover);
    root.classList.remove('ear-mode');
    try { if (st.rest && typeof window.__meetScreenRest === 'function') window.__meetScreenRest(false); } catch (e) {}
    st.rest = false;
    if (why === 'hold') showAgain();
  }

  // While the sound stays on the earpiece after a wake, one button takes the screen dark again.
  function showAgain() {
    if (nativeEar()) return;
    css();
    if (!again) {
      again = document.createElement('button');
      again.type = 'button';
      again.id = 'earmode-again';
      again.textContent = txt('earModeAgain', 'Ear mode');
      again.title = txt('earModeAgainTip', 'Darken the screen while you hold the phone to your ear');
      again.onclick = function () { st.out = false; enter('again'); };
    }
    if (!again.parentNode) document.body.appendChild(again);
  }
  function hideAgain() { if (again && again.parentNode) again.parentNode.removeChild(again); }

  var was = 'media';
  function tick() {
    var r = route();
    if (r === 'earpiece' && was !== 'earpiece') { st.out = false; enter('earpiece'); }
    else if (r !== 'earpiece') { st.out = false; hideAgain(); if (st.dark) wake('route ' + r); }
    was = r;
  }
  setInterval(tick, ms('EAR_POLL_MS'));
  document.addEventListener('keydown', function (e) { if (st.dark && e.key === 'Escape') wake('hold'); }, true);
  window.addEventListener('pagehide', function () { if (st.dark) wake('pagehide'); });

  // read-only state for tests and the debug log
  window.__earMode = {
    state: function () { return { dark: st.dark, native: st.onEar, out: st.out, enters: st.enters, wakes: st.wakes, since: st.since, why: st.why, route: route(), rest: st.rest, cover: !!(cover && cover.parentNode), again: !!(again && again.parentNode) }; }
  };
})();
