/*
 * bodycam.js — the Bodycam page (bodycam.html), a built-in GifOS app. Layer: Surfaces.
 *
 * One setting of THIS device: Bodycam mode (localStorage gifos_bodycam, read and written only through GifOS.bodycam,
 * js/meet-bodycam.js, the same setting the GifOS Bodycam phone app writes). Off by default. The page:
 *   - turns it on or off, and sets the kind (worn / vehicle recorder), shift audio days and the location switch;
 *   - says what records and where it is kept (on this device; the minutes before a trigger come from the timings);
 *   - Start: opens the meeting named by the link or room name (js/core/link.js, the one grammar) as a bodycam seat.
 *     The Start tap is the person's camera choice for that join (sessionStorage gifos_join_av, taken once by the
 *     meeting; a reload joins with the camera off as always). A vehicle recorder joins with its camera off.
 * Nothing on this page records or opens a camera: the meeting page does, under its own rules (a room that does not
 * allow recording is never recorded).
 *
 * window.__bodycamPage (tests): { settings(), start() -> the meeting address or an error word }.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS || {};
  var B = GifOS.bodycam, L = GifOS.link, doc = root.document;
  var $ = function (id) { return doc.getElementById(id); };
  var LINK_KEY = 'gifos_bodycam_link';   // the last meeting this device started as a bodycam (a convenience, this device only)
  var NAME_KEY = 'gifos_name';           // the name the meeting page uses (the GifOS Bodycam app writes it the same way)
  var I = function () { return GifOS.i18n; };
  var w = function (k, a) { var i = I(); return i ? i.t('bodycam.' + k, a) : k; };
  var lsGet = function (k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } };
  var lsSet = function (k, v) { try { root.localStorage.setItem(k, v); } catch (e) {} };
  var ssSet = function (k, v) { try { root.sessionStorage.setItem(k, v); } catch (e) {} };
  var bufMin = function () { var T = GifOS.timings || {}; return Math.round((T.BODYCAM_BUF_MS || 0) / 60000); };

  function paintWords() {
    var els = doc.querySelectorAll('[data-w]');
    for (var i = 0; i < els.length; i++) els[i].textContent = w(els[i].getAttribute('data-w'));
    $('bc-f-ring').textContent = w('factRing', { min: bufMin() });
    try { doc.documentElement.lang = I() ? I().ui() : 'en'; } catch (e) {}
    doc.title = w('title');
  }

  function paint() {
    var s = B.settings();
    $('bc-on').checked = s.on;
    $('bc-state').textContent = s.on ? w(s.kind === 'van' ? 'stateOnVan' : 'stateOnWearer') : w('stateOff');
    $('bc-state').className = 'state' + (s.on ? ' on' : '');
    $('bc-wearer').checked = s.kind !== 'van';
    $('bc-van').checked = s.kind === 'van';
    if (doc.activeElement !== $('bc-days')) $('bc-days').value = String(s.audioDays);
    $('bc-loc').checked = s.location;
    $('bc-go').disabled = !s.on;
    $('bc-go-note').textContent = s.on ? (s.kind === 'van' ? w('goNoteVan') : w('goNoteWearer')) : w('goNoteOff');
  }

  function kept() {
    if (!B || typeof B.files !== 'function' || !(root.navigator && root.navigator.storage && root.navigator.storage.getDirectory)) return;
    B.files().then(function (list) {
      var n = 0, bytes = 0;
      for (var i = 0; i < list.length; i++) if (/\.webm$/.test(list[i].name)) { n++; bytes += list[i].size; }
      var size = (I() && I().fmt && I().fmt.fileSize) ? I().fmt.fileSize(bytes) : Math.round(bytes / 1e6) + ' MB';
      $('bc-kept').textContent = n ? w('keptNow', { n: n, size: size }) : w('keptNone');
    }).catch(function () {});
  }

  function choose() {
    var days = Math.floor(+$('bc-days').value);
    B.save({ on: $('bc-on').checked, kind: $('bc-van').checked ? 'van' : 'wearer',
      audioDays: Number.isFinite(days) ? days : undefined, location: $('bc-loc').checked });
    paint();
  }

  // Start: this meeting, as a bodycam seat. Returns the address it opens, or an error word.
  function start() {
    var s = B.settings();
    if (!s.on) return 'off';
    var f = L.parseInput($('bc-link').value, root.location.href);
    if (!f || !f.room) { $('bc-err').textContent = w('errLink'); return 'link'; }
    $('bc-err').textContent = '';
    var name = String($('bc-name').value || '').trim().slice(0, L.NAME_MAX);
    if (name) lsSet(NAME_KEY, name);
    lsSet(LINK_KEY, String($('bc-link').value).trim());
    // Camera on, microphone off. Start makes no blur choice: the meeting keeps its own default, and a clear picture is
    // the person's own pick in the meeting, never implied by Start.
    if (s.kind !== 'van') ssSet('gifos_join_av', JSON.stringify({ v: 1, cam: true, mic: false, at: Date.now() }));
    // The name was asked for here, and the person tapped Start: that is the meeting's "how you'll appear" choice, made.
    if (name) { ssSet('gifos_appear_ok', '1'); ssSet('gifos_appeared', '1'); }
    var to = L.pageFor(root.location.pathname, 'meet') + '#' + L.hash(f);
    root.location.assign(to);
    return to;
  }

  function boot() {
    if (!B || !L) return;
    paintWords();
    $('bc-name').value = lsGet(NAME_KEY) || '';
    $('bc-name').maxLength = L.NAME_MAX;
    $('bc-link').value = lsGet(LINK_KEY) || '';
    $('bc-link').placeholder = w('linkHint', { host: (GifOS.env && GifOS.env.host) || root.location.host });
    $('bc-on').addEventListener('change', choose);
    $('bc-wearer').addEventListener('change', choose);
    $('bc-van').addEventListener('change', choose);
    $('bc-days').addEventListener('change', choose);
    $('bc-loc').addEventListener('change', choose);
    $('bc-go').addEventListener('click', start);
    $('bc-link').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('bc-go').disabled) start(); });
    // Another tab (or the meeting) changed the setting: show it.
    root.addEventListener('storage', function (e) { if (e.key === 'gifos_bodycam') paint(); });
    if (I() && I().onChange) I().onChange(function () { paintWords(); paint(); });
    paint();
    kept();
  }

  root.__bodycamPage = { settings: function () { return B ? B.settings() : null; }, start: start };
  var go = function () { boot(); };
  if (GifOS.i18n && GifOS.i18n.load) GifOS.i18n.load('bodycam').then(go, go); else go();
})(typeof window !== 'undefined' ? window : globalThis);
