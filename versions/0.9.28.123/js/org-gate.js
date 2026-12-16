/*
 * org-gate.js: THE ORGANIZATION'S HOME GATE (GifOS.orgGate). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Core (needs js/site-env.js; the gate page also loads timings.js, gifos-gif.js, gifos-ed.js, gifos-sub.js, core/link.js).
 *
 * A site whose deployment profile says homeRequiresOrgIdentity (GifOS.env.profile) opens its Home Screen, apps, store
 * and library only on a device that holds the organization's Identity file. Meetings are not gated: /meet, /cast,
 * /embed and invite links work for anyone, so outside guests join the meetings they are invited to.
 *
 * The Identity file is a pass like any other (passes-are-general): a credentials GIF (passes.json) whose pass is signed
 * by the organization's key (the site's pinned GifOS.env.payKey) and carries the line item orgMember. It is checked
 * here, on the device, with the one pass verifier (GifOS.sub.verifyPass). A revoked one is refused by the license
 * revocation path: the organization's pay service lists it (GIFOS_PASS_REVOKED) and answers GET /gifos/pass/revoked.
 *
 * Where the gate sits (scripts/render-env.mjs --site, only for a site with the switch on): index.html IS the gate page
 * (gate.html), the Home Screen is served as home.html (/home), and every other Home page starts with guard() below, before any
 * other script. The service worker's precache leaves Home code out. On every other site this file is never loaded.
 *
 * This is not a secret-keeping wall (the code is public); it decides what this site loads for whom.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  var KEY = 'gifos_org_identity';     // { key, id, end, pass: { passJson, sig } }: this device's Identity for this site's key
  var CHECKED = 'gifos_org_checked';  // sessionStorage: the pass id whose revocation was asked this session
  var HOME = '/home';   // the Home Screen's page on a gated site (home.html, served at its clean address)

  var env = function () { return GifOS.env || {}; };
  var profile = function () { return env().profile || {}; };
  var required = function () { return profile().homeRequiresOrgIdentity === true; };
  var nowS = function () { return Math.floor(Date.now() / 1000); };
  function lsGet(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) {} }

  // stored(): the record this device keeps for THIS site's key, by shape and clock only (the guard's synchronous look).
  function stored() {
    var r = null; try { r = JSON.parse(lsGet(KEY) || 'null'); } catch (e) { r = null; }
    if (!r || typeof r !== 'object' || r.key !== env().payKey || !r.pass || typeof r.id !== 'string') return null;
    if (r.end !== null && !(typeof r.end === 'number' && r.end > nowS())) return null;
    return r;
  }

  function fromB64(s) { var b = atob(String(s)), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }

  // need(): the pass checker's scripts, loaded on demand where the page has not loaded them (the Home Screen has no
  // gifos-sub.js). -> true when they are there.
  var DEPS = [['timings', 'js/timings.js'], ['ed', 'js/gifos-ed.js'], ['gif', 'js/gifos-gif.js'], ['sub', 'js/gifos-sub.js']];
  function need() {
    var missing = DEPS.filter(function (d) { return !GifOS[d[0]]; });
    if (!missing.length || !root.document) return Promise.resolve(DEPS.every(function (d) { return !!GifOS[d[0]]; }));
    return missing.reduce(function (p, d) {
      return p.then(function () { return new Promise(function (res) { var s = root.document.createElement('script'); s.src = '/' + d[1]; s.onload = s.onerror = res; root.document.head.appendChild(s); }); });
    }, Promise.resolve()).then(function () { return DEPS.every(function (d) { return !!GifOS[d[0]]; }); });
  }

  // verify(pass) -> the pass (GifOS.sub's checked copy) when the organization's key signed it, it is live and it says
  // orgMember; else null.
  async function verify(pass) {
    var SUB = GifOS.sub, ED = GifOS.ed;
    if (!SUB || !ED || !env().payKey) return null;
    var key = fromB64(env().payKey);
    var o = await SUB.verifyPass(pass, function (sig, msg) { return ED.verify(key, sig, msg); }, nowS());
    return o && o.grants && o.grants.orgMember === true ? o : null;
  }

  // revoked(id) -> true | false | null (no answer: offline or no service). One ask per session per pass.
  async function revoked(id) {
    var base = env().pay;
    if (!base) return null;
    try { if (root.sessionStorage.getItem(CHECKED) === id) return false; } catch (e) {}
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, (GifOS.timings && GifOS.timings.ORG_REVOKED_ASK_MS) || 0);
    try {
      var r = await fetch(base + '/gifos/pass/revoked?id=' + encodeURIComponent(id), { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      if (!r.ok) return null;
      var j = await r.json();
      if (j && j.revoked === false) { try { root.sessionStorage.setItem(CHECKED, id); } catch (e) {} }
      return j && typeof j.revoked === 'boolean' ? j.revoked : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  // check() -> { ok, reason }: the stored Identity, signature and line item checked, and not revoked.
  async function check() {
    var r = stored();
    if (!r) return { ok: false, reason: 'none' };
    if (!(await need())) return { ok: true, unchecked: true };   // the checker could not load (offline): the kept record stands
    var o = await verify(r.pass);
    if (!o || o.id !== r.id) { lsSet(KEY, null); return { ok: false, reason: 'invalid' }; }
    var rv = await revoked(o.id);
    if (rv === true) { lsSet(KEY, null); return { ok: false, reason: 'revoked' }; }
    return { ok: true, pass: o };
  }

  // load(bytes) -> { ok, reason }: an Identity file (a credentials GIF) read, checked and kept.
  async function load(bytes) {
    if (!(await need())) return { ok: false, reason: 'notIdentity' };
    var GIF = GifOS.gif, SUB = GifOS.sub;
    var arc = null; try { arc = await GIF.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } catch (e) { arc = null; }
    var w = arc && SUB.walletFromFiles(arc.files);
    if (!w || !w.passes || !w.passes.length) return { ok: false, reason: 'notIdentity' };
    for (var i = 0; i < w.passes.length; i++) {
      var o = await verify(w.passes[i]);
      if (!o) continue;
      var rv = await revoked(o.id);
      if (rv === true) return { ok: false, reason: 'revoked' };
      lsSet(KEY, JSON.stringify({ key: env().payKey, id: o.id, end: o.end === Infinity ? null : o.end, pass: w.passes[i] }));
      return { ok: true, pass: o };
    }
    return { ok: false, reason: 'wrongOrg' };
  }

  // roomTarget() -> the meeting page a room address belongs to (a meeting link never needs the Identity), or null.
  function roomTarget(loc) {
    var L = root.GifOSLink;
    if (!L) return null;
    var pm = L.route(loc.pathname, loc.search, loc.hash);
    if (!pm) return null;
    var pk = L.read(loc.pathname, loc.search, loc.hash).route;
    return (pk === 'cast' ? '/cast' : pk === 'meet' ? '/meet' : '/run.html') + '#' + pm;
  }

  // guard(mode): the first script of every gated page (after site-env.js and core/link.js). No Identity on this device:
  // nothing more of the page loads and the gate opens. mode 'apps' (run.html): a room address stays open, only solo
  // apps are gated.
  function guard(mode) {
    if (!required()) return true;
    var loc = root.location;
    if (mode === 'apps' && root.GifOSLink && root.GifOSLink.read(loc.pathname, loc.search, loc.hash).room) return true;
    if (stored()) {
      // the full check runs once the page is up; a forged or revoked record sends it back to the gate
      root.addEventListener('load', function () { check().then(function (c) { if (!c.ok) loc.replace('/'); }); });
      return true;
    }
    try { root.stop(); } catch (e) {}
    try { root.document.documentElement.innerHTML = ''; } catch (e) {}
    loc.replace('/' + (loc.search || '') + (loc.hash || ''));
    return false;
  }

  GifOS.orgGate = { KEY: KEY, HOME: HOME, required: required, stored: stored, verify: verify, revoked: revoked, check: check, load: load,
    roomTarget: roomTarget, guard: guard, forget: function () { lsSet(KEY, null); } };
  if (typeof module === 'object' && module && module.exports) module.exports = GifOS.orgGate;
})(typeof window !== 'undefined' ? window : globalThis);
