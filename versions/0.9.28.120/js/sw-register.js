/*
 * sw-register.js — register the GifOS offline service worker (sw.js).
 * Layer: Surfaces (files.json "chrome").
 *
 * With it installed, the whole desktop and every app already saved on this
 * device keep working with no network at all (airplane mode). Networked
 * features (Meetings, the web-reading apps, Ask AI) still need a connection and
 * degrade on their own. A no-op where service workers are unavailable, and it
 * never blocks first paint — registration waits for load.
 *
 * A new worker takes over as soon as it installs, on every channel (sw.js
 * explains why the worker never waits). If an older worker is found WAITING,
 * it is told to take over too. Nothing here reloads the page: a running page,
 * a live meeting included, keeps the code it loaded, and its later requests
 * and the next navigation go through the new worker.
 */
(function () {
  // READING navigator.serviceWorker throws (not undefined) where workers are
  // disabled — a sandboxed iframe without allow-same-origin, or a driver that
  // blocks them — so the property access itself needs the guard.
  var sw = null;
  try { sw = navigator.serviceWorker; } catch (e) { return; }
  if (!sw) return;
  window.addEventListener('load', function () {
    sw.register('/sw.js').then(function (reg) {
      if (!reg) return;
      var apply = function () { if (reg.waiting) reg.waiting.postMessage({ type: 'gifos-apply-update' }); };
      apply();                                      // a worker already waiting from a prior visit
      // what this page already loaded goes into the worker's keeping from the browser's cache (sw.js keepLoaded), so the next visit
      // opens from the device even though the install itself fetched nothing on a meeting page. A browser whose worker cannot read
      // the page's HTTP cache downloads those files again, so on a meeting page this waits its turn at the sound-first gate
      // (GifOS.bgq: after the call's first sound has settled, and only when it fits the measured link)
      var keep = function () { sw.ready.then(function (r) { var w = r && r.active; if (!w) return; var u = [location.href]; try { performance.getEntriesByType('resource').forEach(function (x) { u.push(x.name); }); } catch (e) {} w.postMessage({ type: 'gifos-keep-loaded', urls: u }); }).catch(function () {}); };
      try {
        var Q = window.GifOS && window.GifOS.bgq, bytes = 0;
        try { performance.getEntriesByType('resource').forEach(function (x) { bytes += x.encodedBodySize || 0; }); } catch (e) {}
        if (Q) Q.start({ what: 'sw-keep', bytes: bytes }).then(keep); else keep();
      } catch (e) {}
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () { if (nw.state === 'installed') apply(); });
      });
      // check the site for a newer worker now; update() answers with a promise, and an older Safari rejects it while the first
      // worker is still installing ("nonexistent registration"), which is harmless: the next visit checks again
      try { var u = reg.update(); if (u && typeof u.catch === 'function') u.catch(function () {}); } catch (e) {}
    }).catch(function () { /* offline / unsupported — ignore */ });
  });
})();
