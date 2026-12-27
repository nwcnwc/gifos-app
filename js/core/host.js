/*
 * host.js: the GifOS core's linker. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * The meeting is three parts that share one program:
 *   core    (meeting.js)              everything a participant is apart from drawing, input and media machinery
 *   media   (media/plane-browser.js)  the media plane on a browser's primitives
 *   view    (view/view.js)            drawing and input
 * A host loads the core and whichever of the other two it has, then links them. A browser page loads all three.
 * A host with no screen loads no view; a host with its own media machinery brings its own media part.
 *
 * LINKING. Each part publishes the names other parts use on its own object (core, media, view) and runs its
 * statements in steps. The linker runs the steps of all parts in the one order the meeting was written in, so a
 * page with all three parts runs the same program as a single script would.
 *
 * A PART THAT IS NOT THERE. Its names are stood in for: a function does nothing and returns undefined. A variable
 * of a missing VIEW throws when it is read (the view's variables are its elements: a core that reads one asks the
 * screen a question it cannot answer, so the read must surface, not be absorbed). A variable of a missing media
 * part reads as a placeholder that accepts any use (property, call, iteration) and does nothing, until the media
 * port is narrowed. Every use of a stand-in is counted (meeting.standIns()), so a host can see what the core asked
 * of a part it did not get.
 *
 * THE LIBRARIES. A part reads the libraries its host loaded (the timing table, the store, the subscription...) through
 * ONE table the linker hands it, L.lib (the part's __G), never through the global. The table is frozen and holds exactly
 * the names the parts declare (api needs.lib: 0 read, 1 also published by the part). A read resolves when it is made,
 * so a library that loads after the core is seen; a name this host has not got reads as undefined, as the global
 * would, and is counted (standIns() 'lib.<name>').
 * Layer: Core.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const END = Object.freeze({ end: true });
  // THE ENGINE, a platform fact the core and the media plane read (platform.json WEBKIT_ENGINE). run.html sets it in a
  // head script and the Node host hands false; any other page (embed.html) gets it here, from the same test.
  if (typeof root.WEBKIT_ENGINE === 'undefined') {
    root.WEBKIT_ENGINE = (() => { try { const nav = root.navigator; if (!nav) return false; const ua = nav.userAgent || ''; if ((nav.vendor || '').indexOf('Apple') === 0) return true; return /AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|Edg\/|FxiOS|Android/.test(ua); } catch (e) { return false; } })();
  }

  // ---- placeholders ----------------------------------------------------------------------------------------
  // A value that accepts every use. It is truthy (an object cannot be otherwise): code that branches on a
  // stand-in takes the "present" branch, which is why each use is counted and named.
  function placeholder(note, count) {
    const hit = (k) => { if (count) count(note, k); };
    const target = function () {};
    let self = null;
    self = new Proxy(target, {
      get(t, k) {
        if (k === 'then') return undefined;                       // never a thenable: an await must not hang on it
        if (k === Symbol.toPrimitive) return (hint) => (hint === 'number' ? 0 : '');
        if (k === Symbol.iterator) return function* () {};
        if (k === Symbol.asyncIterator) return async function* () {};
        if (k === 'toString') return () => '';
        if (k === 'valueOf') return () => 0;
        if (k === 'toJSON') return () => null;
        if (k === 'length' || k === 'size') return 0;
        if (typeof k === 'symbol') return undefined;
        hit(k);
        return self;
      },
      set() { return true; },
      has() { return false; },
      deleteProperty() { return true; },
      ownKeys() { return []; },
      getOwnPropertyDescriptor() { return undefined; },
      apply() { return self; },
      construct() { return self; },
    });
    return self;
  }

  // the object that stands for a part that was not loaded: `needs` is { name: 1 function | 0 variable } (the union of
  // what the loaded parts ask of it). strictVars: reading a variable that no part has set throws.
  function standIn(partName, needs, counts, strictVars) {
    const o = {};
    const count = (note, k) => { const key = note + (k != null ? '.' + String(k) : ''); counts.set(key, (counts.get(key) || 0) + 1); };
    for (const n of Object.keys(needs)) {
      if (needs[n]) {
        const f = function () { count(partName + '.' + n + '()'); return undefined; };
        Object.defineProperty(o, n, { get: () => f, enumerable: true, configurable: true });
      } else {
        let held, has = false;
        const ph = placeholder(partName + '.' + n, count);
        const read = () => {
          count(partName + '.' + n);
          if (has) return held;
          if (strictVars) throw new Error('GifOS core: the ' + partName + ' variable "' + n + '" was read, and this host has no ' + partName + ' (the core must not ask the screen)');
          return ph;
        };
        Object.defineProperty(o, n, { get: read, set: (v) => { held = v; has = true; }, enumerable: true, configurable: true });
      }
    }
    return o;
  }

  // the seam table: { name: 0 | 1 } -> a frozen object with one accessor per name over a realm's GifOS (this one's
  // unless another is given: a harness that lifts core code hands the table over its own world)
  function seams(needs, counts, G) {
    G = G || GifOS;
    const t = {};
    for (const n of Object.keys(needs)) {
      const d = { get: () => { const v = G[n]; if (v === undefined) counts.set('lib.' + n, (counts.get('lib.' + n) || 0) + 1); return v; }, enumerable: true };
      if (needs[n]) d.set = (v) => { G[n] = v; };
      Object.defineProperty(t, n, d);
    }
    return Object.freeze(t);
  }

  // ---- link ------------------------------------------------------------------------------------------------
  // parts: { core, media?, view? } as each part file publishes itself (GifOS.coreParts). Returns the meeting:
  //   { core, media, view }  the parts' published names (live: a read reads the meeting's own variable)
  //   run()                  runs the meeting's top level once; true when it ran to its end
  //   standIns()             [[what, count]] uses of names of parts that are not loaded
  function link(parts) {
    if (!parts || !parts.core) throw new Error('GifOS core: link needs the core part');
    const names = ['core', 'media', 'view'];
    const present = names.filter((n) => parts[n]);
    const stamp = parts.core.stamp;
    for (const n of present) if (parts[n].stamp !== stamp) throw new Error('GifOS core: part "' + n + '" is of another build (' + parts[n].stamp + ', core ' + stamp + ')');
    const counts = new Map();
    const L = { END };
    for (const n of names) {
      if (parts[n]) { L[n] = {}; continue; }
      const needs = {};
      for (const p of present) Object.assign(needs, (parts[p].needs && parts[p].needs[n]) || {});
      L[n] = standIn(n, needs, counts, n === 'view');
    }
    const libs = {};
    for (const p of present) { const nd = (parts[p].needs && parts[p].needs.lib) || {}; for (const k of Object.keys(nd)) libs[k] = (libs[k] || 0) | nd[k]; }
    L.lib = seams(libs, counts);
    // THE PAINT BUS (THINZERO): the core says a topic changed, changed(topic, ...facts), and each view that paints it
    // subscribed with on(...). It lives in the link, so a part subscribes before any part has run (no step holds it).
    // on(topic, fn) paints the present state at once (fn()); on(topic, fn, false) and on({ topic: fn, ... }) do not.
    // say() is synchronous, in subscription order (the paint order of a direct call); a throwing painter stops no other.
    const topics = new Map();
    const on = (topic, fn, now) => {
      if (topic && typeof topic === 'object') { for (const t of Object.keys(topic)) on(t, topic[t], false); return Object.keys(topic); }
      if (!topics.has(topic)) topics.set(topic, []);
      topics.get(topic).push(fn);
      if (now !== false) fn();
      return [topic];
    };
    // say() answers whether any painter is subscribed to the topic (true / false only: a painter's return never travels).
    L.bus = Object.freeze({ on, say: (topic, ...a) => { const fns = topics.get(topic) || []; for (const fn of fns) { try { fn(...a); } catch (e) {} } return fns.length > 0; } });
    let ran = false, ended = false;
    function run() {
      if (ran) throw new Error('GifOS core: a meeting runs once');
      ran = true;
      const gens = present.map((n) => ({ n, g: parts[n].run(L), at: -1 }));
      for (const x of gens) { const r = x.g.next(); x.at = r.done ? -1 : r.value; }   // each part publishes its names; nothing has run
      for (;;) {
        let pick = null;
        for (const x of gens) if (x.at >= 0 && (!pick || x.at < pick.at)) pick = x;
        if (!pick) { ended = true; break; }
        const r = pick.g.next();
        if (r.done) { if (r.value !== END) break; pick.at = -1; } else pick.at = r.value;   // a part that returned early ended the meeting's start, as a return in one script would
      }
      return ended;
    }
    return { core: L.core, media: L.media, view: L.view, parts: present, stamp, run, ended: () => ended, standIns: () => Array.from(counts).sort((a, b) => b[1] - a[1]) };
  }

  // A page: every part the page loaded, linked and run. The meeting is kept at GifOS.core.meeting.
  // A page's one reload (GifOS.host.reload): the browser loads this address again. The core never calls location.reload
  // itself; a host with no page brings its own (js/core/node.js RELOAD).
  function startPage() {
    if (GifOS.host && typeof GifOS.host.reload !== 'function') GifOS.host.reload = () => root.location.reload();
    const P = GifOS.coreParts || {};
    const m = link({ core: P.core, media: P.media, view: P.view });
    api.meeting = m;
    m.run();
    return m;
  }

  // AFTER: a published meeting page loads its last scripts (the after bundle: gifos-app bundle.mjs) once the page has
  // started, and nothing waits for them, so a call link joins and is heard without them. Code that needs one of those
  // scripts before it has run asks here:
  //   GifOS.after(fn, what)  the after bundle is still on its way: fn runs once it has run (each fn once, in the order
  //                          asked) -> true. Nothing is on its way (the bundle has run; the repo page; a host with no
  //                          page) -> false, and fn is not run: the caller goes on as it would.
  //   GifOS.after(null, what) the same as a Promise that settles when the bundle has run, or null when nothing is coming.
  // `what` names a person's own action that now waits (an app opening): the load gate's trace notes it and its onWait
  // (the meeting's progress line) tells the person. quiet: something other than this page's person needs it now (a watcher's
  // ask for a still): fetched at once just the same, and nothing is said on screen.
  const afterQ = [];
  function after(fn, what, quiet) {
    const g = root.__gifosLoadGate, p = g && g.afterP;
    if (!p || g.afterIn) return fn ? false : null;
    if (fn && afterQ.indexOf(fn) < 0) {
      if (!afterQ.length) p.then(() => { for (const f of afterQ.splice(0)) { try { f(); } catch (e) { setTimeout(() => { throw e; }); } } });
      afterQ.push(fn);
    }
    // a person waits: the bundle is fetched now if it was still waiting its turn (the call's first sound)
    if (what) { try { g.trace.push('after-wait ' + what); } catch (e) {} try { if (g.afterGo) g.afterGo(); } catch (e) {} if (!quiet) { try { if (g.onWait) g.onWait(what); } catch (e) {} } }
    return fn ? true : p;
  }
  GifOS.after = after;

  const api = { version: 1, link, startPage, placeholder, standIn, seams, END, meeting: null };
  GifOS.core = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
