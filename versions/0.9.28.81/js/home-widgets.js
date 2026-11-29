/*
 * home-widgets.js — widgets on the Home Screen. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE CONCEPT: a widget is a small view that an APP offers, declared in the app's own GIF (manifest "widgets"), in
 * the sizes it can draw. A look (js/home-looks/<id>.js) offers SLOTS; a slot only says which sizes fit it, never
 * what it is for. The person puts any fitting widget in any slot, in any order (kept in gifos_home_widgets, on this device).
 * Each look names the widgets its slots start with, so a look draws complete from the
 * first moment and every part of it can still be swapped, removed or moved.
 *
 * A WIDGET RUNS WHERE ITS APP RUNS. An app from a GIF runs in the sandbox, so its widget is a sandboxed frame built
 * from the widget's entry file in that GIF: no network, no storage, no camera; it reads its own app's saved data
 * (read-only), is told the size, the look, the colours, the locale and each new minute, and can ask to open its
 * app. A system app (Meeting, Rooms, Broadcast, App Store) is a page of this site, not a sandboxed program, so its
 * widgets are drawn by this page (SYSTEM below), from the same blocks the looks use; its GIF still declares them.
 *
 * Cheap by construction: no timers here but the Home Screen's one minute tick; frames are told about data changes by
 * the app database's own channel; nothing is polled, and nothing runs while the Home Screen is not shown.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS; if (!GifOS || !root.document) return;
  const doc = root.document;
  const K = () => GifOS.homeView.kit;
  const LKEY = 'gifos_home_widgets', UKEY = 'gifos_home_widgets_prev', CKEY = 'gifos_home_wcat_v1', SKEY = 'gifos_home_wsnap_v1';
  const SIZES = ['small', 'medium', 'wide', 'large'];
  // A frame is as tall as its content, within its size's range (px at the default text size; scaled with the text size).
  const HEIGHT = { small: [56, 190, 120], medium: [56, 330, 200], wide: [56, 210, 120], large: [56, 460, 320] };   // [least, most, before the first report]
  const store = () => GifOS.store, gif = () => GifOS.gif;
  const norm = (p) => String(p || '').replace(/^\.?\//, '');

  // ---- the catalog: every widget the apps on this Home Screen declare -------------------------------------------------
  const cat = new Map();          // 'appId/id' -> { key, appId, id, name, sizes, bare, entry, fileId, itemId, system, appName, i18n }
  let catSig = '';
  const okWidget = (w) => w && typeof w === 'object' && /^[a-z0-9-]{1,24}$/.test(w.id || '') && typeof w.name === 'string' && w.name.length <= 40;
  function readCache() { try { const o = JSON.parse(K().lsGet(CKEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  async function manifestOf(fileId) {
    const f = await store().getFile(fileId); if (!f || !f.bytes) return null;
    let m = null; try { m = await gif().readManifestFrom(f.bytes); } catch (e) {}
    if (!m) { try { const arc = await gif().decode(f.bytes); m = arc && gif().readManifest(arc); } catch (e) {} }
    return m || null;
  }
  // The catalog is true for the item list it read (scannedSig); noteItems scans again whenever the Home Screen's list
  // differs from it. A scan can start before the Home Screen has loaded its items (the look paints at once) and end
  // after they arrived, so "changed" is judged against what the scan read, never against what a paint saw.
  let scannedSig = null, partial = 0;
  // FIRST PAINT NEVER WAITS FOR A SCAN (HOMEFAST). A scan reads every app's file and can take seconds on a phone while the
  // page boots, so the look draws at once from the catalog the last scan left (SKEY, this device), and the scan only
  // corrects it. The catalog is CONFIRMED by a full scan that began after the Home Screen's first render (its items are
  // loaded and seeded then); until then a start-list widget it does not know yet draws as a "Loading…" frame, and a scan
  // that read fewer apps (items not loaded yet) adds to the kept catalog instead of emptying it.
  let deskRendered = false, confirmed = false;
  let snapRead = false;   // read once, on the first use (home-view.js, which holds the storage helpers, loads after this file)
  function snap() {
    if (snapRead) return; snapRead = true;
    try { const a = JSON.parse(K().lsGet(SKEY) || '[]'); if (Array.isArray(a)) a.forEach((w) => { if (w && typeof w.key === 'string' && Array.isArray(w.sizes) && !cat.has(w.key)) cat.set(w.key, w); }); } catch (e) {}
    catSig = Array.from(cat.keys()).sort().join(',');
  }
  const itemsSigOf = (H) => H.items().map((it) => it.fileId || '').join(',');
  async function scan() {
    snap();
    const H = K().hook(); if (!H) return;
    const seenSig = itemsSigOf(H), afterRender = deskRendered;
    const items = H.items().filter((it) => it.kind === 'file' && it.fileId);
    let metas = []; try { metas = await store().allFileMeta(); } catch (e) {}
    const meta = {}; metas.forEach((f) => { meta[f.id] = f; });
    // An item whose file is not written yet (a seed or a build's refresh in flight): read again on the next change, a few times.
    const missing = items.some((it) => !meta[it.fileId]);
    partial = missing ? partial + 1 : 0;
    scannedSig = missing && partial <= 3 ? null : seenSig;
    const cache = readCache(), next = {}, found = new Map();
    for (const it of items) {
      const f = meta[it.fileId]; if (!f || !f.isApp || !f.appId) continue;
      let art = null; try { art = await store().getArt(it.fileId); } catch (e) {}
      // The bytes' length (kept with the icon's art) and, for a seeded app, the build that baked it: either changes, the manifest is read again.
      const sig = art && art.srcLen ? art.srcLen + ':' + (f.isDefault ? root.GIFOS_BUILD || 0 : 'u') : '';
      let c = sig && cache[it.fileId] && cache[it.fileId].s === sig ? cache[it.fileId] : null;
      if (!c) {
        const m = await manifestOf(it.fileId);
        c = { s: sig, a: (m && m.appId) || f.appId, n: (m && m.name) || '', i: m && m.i18n === 'gifos' ? 1 : 0, w: m && Array.isArray(m.widgets) ? m.widgets.filter(okWidget).slice(0, 8).map((w) => ({ id: w.id, name: w.name, entry: typeof w.entry === 'string' ? w.entry : '', sizes: (Array.isArray(w.sizes) ? w.sizes : []).filter((s) => SIZES.indexOf(s) >= 0), bare: w.bare === true })) : [] };
      }
      if (sig) next[it.fileId] = c;
      const system = f.isDefault === true && f.system ? f.system : null;   // only a file this site seeded is a system app
      // A system app's widgets are drawn by this page, so they are this page's to list: an app file seeded by an older build
      // (its manifest declares fewer or none) still offers every widget this page draws for it.
      const ws = system ? c.w.concat(Object.keys(SYS_DEF).filter((k) => k.indexOf(c.a + '/') === 0 && !c.w.some((w) => c.a + '/' + w.id === k)).map((k) => Object.assign({ id: k.slice(c.a.length + 1), entry: '', bare: false }, SYS_DEF[k]))) : c.w;
      for (const w of ws) {
        const key = c.a + '/' + w.id;
        if (system ? !SYSTEM[key] : !w.entry) continue;
        if (found.has(key) && !(f.isDefault === true)) continue;   // two copies of one app: the seeded one speaks
        found.set(key, { key, appId: c.a, id: w.id, name: w.name, sizes: w.sizes.length ? w.sizes : ['medium'], bare: w.bare, entry: w.entry, fileId: it.fileId, itemId: it.id, system, appName: c.n || String(it.name || '').replace(/\.gif$/i, ''), i18n: !!c.i, locked: !!it.passkey });
      }
    }
    const full = afterRender && scannedSig !== null;
    if (full) cat.clear();
    found.forEach((v, k) => cat.set(k, v));
    try { K().lsSet(CKEY, JSON.stringify(next)); } catch (e) {}
    const was = confirmed; if (full) { confirmed = true; try { K().lsSet(SKEY, JSON.stringify(Array.from(cat.values()))); } catch (e) {} }
    const sig = Array.from(cat.keys()).sort().join(',');
    if (sig !== catSig || was !== confirmed) { catSig = sig; if (GifOS.homeView.repaint) GifOS.homeView.repaint(); }
  }
  let scanning = null, again = false;
  function rescan() { if (scanning) { again = true; return scanning; } scanning = scan().catch(() => {}).then(() => { scanning = null; if (again) { again = false; return rescan(); } }); return scanning; }
  // The catalog as far as it can be known now: a confirmed one at once, else the scan in flight (or a new one).
  const ready = () => (confirmed ? Promise.resolve() : scanning || rescan());
  // The Home Screen rendered its items (desktop.js onRender, through home-view.js): from now a scan reads the real list.
  function deskReady() { if (deskRendered) return; deskRendered = true; rescan(); }
  const wName = (w) => { const k = 'home.w.' + w.appId + '.' + w.id; return GifOS.i18n && GifOS.i18n.has(k) ? GifOS.i18n.t(k) : w.name; };

  // ---- the layout: which widgets are in which slot, per look ----------------------------------------------------------
  function stored() { try { const o = JSON.parse(K().lsGet(LKEY) || 'null'); return o && o.v === 1 && o.looks && typeof o.looks === 'object' ? o : { v: 1, looks: {} }; } catch (e) { return { v: 1, looks: {} }; } }
  // A slot's list: the person's own for this look on this device, else the look's start list. A list the person emptied
  // stays empty (Reset to defaults brings the start list back); a kept list of which nothing can be drawn here (apps not
  // on this device, a layout from another build) draws the start list rather than a blank Home.
  const clean = (a) => a.filter((x) => typeof x === 'string').slice(0, 24);
  const startOf = (def, slot) => clean(def.slots[slot].start || []);
  const entries = (def, slot) => {
    const s = stored().looks[def.id], a = s && Array.isArray(s[slot]) ? clean(s[slot]) : null;
    if (!a) return startOf(def, slot);
    if (a.length && cat.size && !a.some((e) => cat.has(parse(e).key))) return startOf(def, slot);
    return a;
  };
  const parse = (e) => { const i = e.indexOf('@'); return i < 0 ? { key: e, size: '' } : { key: e.slice(0, i), size: e.slice(i + 1) }; };
  // The size a widget takes in a slot: the one chosen, else the slot's first size that the widget can draw.
  const fitSize = (w, slot, want) => (want && w.sizes.indexOf(want) >= 0 && slot.sizes.indexOf(want) >= 0 ? want : slot.sizes.find((s) => w.sizes.indexOf(s) >= 0) || '');
  // -> [{ w, size, entry index }] for what can be drawn now. An entry whose app is not on this device is kept, not drawn.
  // Until the catalog is confirmed, an entry it does not know yet still takes its place: a system app's widget is drawn by
  // this page anyway (in the slot's first size), an app's widget as a "Loading…" frame (never an empty slot).
  function stand(key, slot) {
    const p = key.indexOf('/'), appId = key.slice(0, p), id = key.slice(p + 1);
    return { key, appId, id, name: SYS_DEF[key] ? SYS_DEF[key].name : '', sizes: SYS_DEF[key] ? SYS_DEF[key].sizes.slice() : slot.sizes.slice(), bare: false, entry: '', fileId: '', itemId: '', system: SYSTEM[key] ? appId : null, appName: '', i18n: false, locked: false, pending: !SYSTEM[key] };
  }
  function resolve(def, slotName) {
    const slot = def.slots[slotName], out = [], seen = new Set();
    entries(def, slotName).forEach((e, i) => {
      const p = parse(e); let w = cat.get(p.key); if (seen.has(p.key)) return;
      if (!w && !confirmed && p.key.indexOf('/') > 0) w = stand(p.key, slot);
      if (!w) return; const size = fitSize(w, slot, p.size); if (!size) return; seen.add(p.key); out.push({ w, size, i });
    });
    return out;
  }
  const unknown = (id) => { if (confirmed) return 0; const def = lookDef(id); if (!def || !def.slots) return 0; let n = 0; Object.keys(def.slots).forEach((s) => { entries(def, s).forEach((e) => { if (!cat.has(parse(e).key)) n++; }); }); return n; };
  const layoutSig = (id) => { snap(); const s = stored().looks[id]; return catSig + '|' + unknown(id) + '|' + (s ? JSON.stringify(s) : ''); };
  function save(def, slotName, list) {
    const o = stored(); o.looks[def.id] = o.looks[def.id] || {}; o.looks[def.id][slotName] = list;
    K().lsSet(LKEY, JSON.stringify(o)); K().lsSet(UKEY, ''); if (editing) editing.undo = null;   // the next change ends the undo
    GifOS.homeView.repaint();
  }

  // ---- system apps' widgets: drawn by this page, from the looks' own blocks ------------------------------------------------
  // (ctx) -> { html, bare, hidden, after(el) }. ctx: { size, flavor, look, data }. flavor is the look's style hint
  // ('calm', 'night', 'bold'): a widget picks the variant that suits it, and so fits a look it has never heard of.
  const head = (title, link, act) => '<div class="hv-sec-h"><h2>' + K().esc(title) + '</h2>' + (link ? '<button type="button" class="hv-link" data-act="' + act + '">' + K().esc(link) + '</button>' : '') + '</div>';
  // The system widgets this page draws: name and sizes (the same as the system apps' GIFs declare, js/sample-apps.js).
  const SYS_DEF = {
    'meet/join': { name: 'Join a meeting', sizes: ['medium', 'large', 'wide', 'small'] }, 'meet/recent': { name: 'Recent rooms', sizes: ['medium', 'wide', 'small', 'large'] },
    'rooms/people': { name: 'People', sizes: ['medium', 'wide', 'small', 'large'] }, 'rooms/missed': { name: 'Missed calls', sizes: ['small', 'medium', 'wide'] },
    'broadcast/live': { name: 'Live', sizes: ['medium', 'wide', 'small'] }, 'appstore/apps': { name: 'Apps', sizes: ['medium', 'wide', 'small'] },
  };
  const SYSTEM = {
    'meet/join'(c) {
      const k = K(), a = k.api, W = k.W, d = c.data, small = c.size === 'small' || c.size === 'wide';
      const chips = '<div class="w-chips"><button type="button" class="hv-pill" data-act="myroom">' + k.svg('home') + k.esc(d.ppl.mine ? W.myRoom : W.makeMyRoom) + '</button>' +
        '<button type="button" class="hv-pill" data-act="lobby">' + k.svg('key') + k.esc(W.host) + '</button><button type="button" class="hv-pill" data-act="golive">' + k.svg('tv') + k.esc(W.goLive) + '</button></div>';
      if (c.flavor === 'bold') return { bare: true, html: '<section class="p-hero"><h1>' + k.esc(d.me.name ? k.T('hey', { name: d.me.name }) : W.heyYou) + '<br>' + k.esc(W.whereMeet) + '</h1>' + a.joinForm('big') + (small ? '' : '<p class="hv-quiet">' + k.esc(W.joinShort) + '</p>') + '</section>' };
      return { html: '<div class="w-join">' + (small ? '' : '<h1>' + k.esc(W.meet) + '</h1>') + a.joinForm(small ? '' : 'big') + (c.size === 'small' ? '' : chips) + (small ? '' : '<p class="hv-quiet">' + k.esc(W.joinShort) + '</p>') + '</div>' };
    },
    'meet/recent'(c) {
      const k = K(), a = k.api, W = k.W, d = c.data, n = c.size === 'small' ? 2 : c.size === 'large' ? 8 : 4;
      if (c.flavor === 'bold' && c.size !== 'small') {
        if (!d.rooms.length) return { hidden: true, html: '' };
        return { bare: true, html: head(W.jumpBack) + '<div class="p-cards">' + d.rooms.slice(0, 8).map((r, i) =>
          '<button type="button" class="p-card" data-act="room:' + i + '" style="--h:' + a.hue(r.room) + '"><span class="p-card-k">' + k.esc(a.roomKind(r)) + '</span><b>' + k.esc(r.name) + '</b><span class="p-card-s">' + k.esc(r.saved ? W.saved : a.relTime(r.ts)) + '</span><span class="p-card-go">' + k.svg('video') + k.esc(W.join) + '</span></button>').join('') + '</div>' };
      }
      return { html: head(W.recentRooms) + '<div class="hv-rows">' + (d.rooms.length ? d.rooms.slice(0, n).map((r, i) => a.roomRow(r, i, 'room')).join('') : '<p class="hv-quiet">' + k.esc(W.noRooms) + '</p>') + '</div>' };
    },
    'rooms/people'(c) {
      const k = K(), a = k.api, W = k.W, d = c.data, n = c.size === 'small' ? 4 : 14;
      if (c.flavor === 'bold') return { bare: true, html: '<div class="hv-strip w-people">' + a.peopleStrip(d.ppl, n) + '</div>' };
      return { html: head(W.people, d.ppl.list.length ? W.all : '', 'people') + '<div class="hv-strip w-people">' + a.peopleStrip(d.ppl, n) + '</div>' };
    },
    'rooms/missed'(c) { const h = K().api.missedChip(c.data.ppl); return { bare: true, hidden: !h, html: h }; },
    'broadcast/live'(c) {
      const k = K(), a = k.api, W = k.W, d = c.data;
      if (c.flavor === 'bold') return { bare: true, html: head(W.live) + a.liveCard() + (c.size === 'small' ? '' : a.tvStrip(3)) };
      return { html: head(W.onNow) + '<div class="hv-rows">' + a.tvRow() + d.casts.slice(0, c.size === 'small' ? 1 : 3).map((r, i) => a.roomRow(r, i, 'cast')).join('') + '</div>' + (c.size === 'small' ? '' : a.tvStrip(c.size === 'large' ? 8 : 4)) };
    },
    'appstore/apps'(c) {
      const k = K(), a = k.api, W = k.W, list = a.shortApps(c.size === 'small' ? 4 : 8);
      return { bare: c.flavor === 'bold', sig: list.map((it) => it.id + it.name).join(','), html: '<div class="w-apps">' + head(W.apps, W.all, 'apps') + '<div class="hv-approw"></div></div>',
        after(el) { const row = el.querySelector('.hv-approw'); list.forEach((it) => row.appendChild(a.appTile(it))); } };
    },
  };

  // ---- an app's widget: a sandboxed frame built from its entry file --------------------------------------------------------
  const WIDGET_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; base-uri about:";
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', css: 'text/css', js: 'text/javascript', json: 'application/json', woff2: 'font/woff2' };
  const frames = new Map();       // contentWindow -> { frame, w, nonce, root }
  const chans = new Map();        // fileId -> { bc, n }
  const arcs = new Map();         // fileId -> Promise<{ files, catalogs, order }>
  // A sandboxed frame may still navigate ITSELF, and the page it lands on would be a page of the web: this policy
  // refuses every frame target but about: (srcdoc), as run.html's own does. It goes in before the first frame.
  function guardPage() {
    if (doc.querySelector('meta[data-hw-csp]')) return;
    const m = doc.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = 'frame-src about:'; m.dataset.hwCsp = '1'; doc.head.appendChild(m);
  }
  function archive(w) {
    if (arcs.has(w.fileId)) return arcs.get(w.fileId);
    const p = (async () => {
      const f = await store().getFile(w.fileId), arc = await gif().decode(f.bytes), files = {};
      Object.keys(arc.files).forEach((p2) => { files[norm(p2)] = arc.files[p2]; });
      // Words: the GIF's own i18n/<locale>.json, or for a built-in app the site's i18n/<locale>/apps/<appId>.json.
      const I = GifOS.i18n, loc = I.locale(), C = I.core(), catalogs = {};
      const own = Object.keys(files).map((p2) => (/^i18n\/([A-Za-z0-9-]+)\.json$/.exec(p2) || [])[1]).filter(Boolean);
      let order = ['en'];
      if (own.length) { order = C.chain(C.parts(loc.baseName), own); order.forEach((l) => { try { catalogs[l] = JSON.parse(gif().bytesToText(files['i18n/' + l + '.json'])); } catch (e) {} }); }
      else if (w.i18n) {
        order = loc.catalogs.indexOf('en') === -1 ? loc.catalogs.concat(['en']) : loc.catalogs;
        await Promise.all(order.map((l) => root.fetch(I.catalogUrl(l, 'apps/' + w.appId.replace(/[^a-z0-9_-]/gi, ''))).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((o) => { if (o && typeof o === 'object') catalogs[l] = o; })));
      }
      return { files, catalogs, order, raw: arc.files, bytes: f.bytes, manifest: gif().readManifest(arc) || {} };
    })();
    arcs.set(w.fileId, p); p.catch(() => arcs.delete(w.fileId));
    return p;
  }
  // The entry file and what it names from the GIF, as ONE document; nothing outside the GIF can load.
  function buildDoc(files, entry, shim) {
    const text = (p) => gif().bytesToText(files[p]);
    const d = new root.DOMParser().parseFromString(text(norm(entry)), 'text/html');
    const dataUrl = (p) => 'data:' + (MIME[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream') + ';base64,' + gif().b64encode(files[p]);
    d.querySelectorAll('script[src]').forEach((s) => { const p = norm(s.getAttribute('src')); if (files[p]) { s.removeAttribute('src'); s.textContent = text(p); } else s.remove(); });
    d.querySelectorAll('link[rel~="stylesheet"][href]').forEach((l) => { const p = norm(l.getAttribute('href')); const st = d.createElement('style'); if (files[p]) st.textContent = text(p); l.replaceWith(st); });
    d.querySelectorAll('[src]').forEach((n) => { const p = norm(n.getAttribute('src')); if (files[p]) n.setAttribute('src', dataUrl(p)); });
    d.querySelectorAll('meta[http-equiv], base, iframe, object, embed').forEach((n) => n.remove());
    const add = (tag, attrs, body) => { const n = d.createElement(tag); Object.keys(attrs || {}).forEach((a) => n.setAttribute(a, attrs[a])); if (body) n.textContent = body; return n; };
    const first = [add('meta', { 'http-equiv': 'Content-Security-Policy', content: WIDGET_CSP }), add('base', { href: 'about:srcdoc' }), add('meta', { name: 'color-scheme', content: 'light dark' }),
      add('style', {}, 'html,body{margin:0;background:transparent;overflow:hidden}'), add('script', {}, shim)];
    first.reverse().forEach((n) => d.head.insertBefore(n, d.head.firstChild));
    return '<!doctype html>' + d.documentElement.outerHTML;
  }
  // window.gifos inside a widget (see llms.txt "Widgets"). Written in ES5; everything it knows arrives in INIT or by message.
  function shimSrc(init) {
    return '(function(){var INIT=' + JSON.stringify(init).replace(/</g, '\\u003c') + ',I18=(' + String(GifOS.i18n.core) + ')();' + '(' + String(function (INIT, I18) {
      var st = INIT.widget, loc = INIT.locale, pending = {}, subs = {}, chg = [], mins = [], locCbs = [], nonce = INIT.nonce, now = INIT.now;
      try { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; } catch (e) {}
      function post(m) { m.ns = 'gifos-widget'; m.n = nonce; parent.postMessage(m, '*'); }
      function rpc(m) { return new Promise(function (res, rej) { var id = 'r' + Math.random().toString(36).slice(2); pending[id] = { res: res, rej: rej }; m.id = id; post(m); }); }
      function dress() {
        var h = document.documentElement; h.setAttribute('data-size', st.size); h.setAttribute('data-look', st.look); h.setAttribute('data-flavor', st.flavor);
        if (st.dark) h.setAttribute('data-dark', ''); else h.removeAttribute('data-dark');
        h.style.colorScheme = st.dark ? 'dark' : 'light';
        for (var k in st.colors) h.style.setProperty('--w-' + k, st.colors[k]);
      }
      dress();
      function appLoc() { return { tag: loc.tag, catalogs: INIT.order }; }
      var miss = {}, tFn = I18.translator(appLoc, INIT.catalogs, miss), fmt = {};
      function local(key) { for (var i = 0; i < INIT.order.length; i++) { if (INIT.order[i] === 'en') break; var c = INIT.catalogs[INIT.order[i]]; if (c && Object.prototype.hasOwnProperty.call(c, key)) return true; } return false; }
      function bind() { var l = JSON.parse(JSON.stringify(loc)); if (INIT.order.length) l.ui = INIT.order[0]; var f = I18.makeFmt(l, tFn, local); for (var k in f) fmt[k] = f[k]; }
      bind();
      function each(a, v) { for (var i = 0; i < a.length; i++) { try { a[i](v); } catch (e) {} } }
      window.addEventListener('message', function (e) {
        if (e.source !== window.parent) return; var d = e.data; if (!d || d.ns !== 'gifos-widget') return;
        if (d.type === 'reply') { var p = pending[d.id]; if (!p) return; delete pending[d.id]; if (d.ok) p.res(d.result); else p.rej(new Error(d.error || 'Refused')); }
        else if (d.type === 'db-change') { for (var c in subs) if (d.collection === '*' || d.collection === c) (function (c2) { rpc({ type: 'db', op: 'getAll', collection: c2 }).then(function (r) { each(subs[c2] || [], r); }, function () {}); })(c); }
        else if (d.type === 'update') { st = d.widget; dress(); each(chg, api.widget); }
        else if (d.type === 'minute') { now = d.now; each(mins, now); }
        else if (d.type === 'locale') { loc = d.locale; bind(); each(locCbs, JSON.parse(JSON.stringify(loc))); each(chg, api.widget); }
      });
      var refuse = function () { return Promise.reject(new Error('A widget only reads. Open the app to change things.')); };
      var api = window.gifos = {
        widget: {
          get id() { return st.id; }, get size() { return st.size; }, get look() { return st.look; }, get flavor() { return st.flavor; }, get dark() { return st.dark; }, get colors() { return st.colors; },
          onChange: function (cb) { if (typeof cb !== 'function') return; chg.push(cb); try { cb(api.widget); } catch (e) {} },
          onMinute: function (cb) { if (typeof cb !== 'function') return; mins.push(cb); try { cb(now); } catch (e) {} },
          open: function () { post({ type: 'open' }); }
        },
        db: function (c) { return {
          get: function (id) { return rpc({ type: 'db', op: 'get', collection: c, key: id }); },
          getAll: function () { return rpc({ type: 'db', op: 'getAll', collection: c }); },
          subscribe: function (cb) { if (typeof cb !== 'function') return; (subs[c] = subs[c] || []).push(cb); rpc({ type: 'db', op: 'getAll', collection: c }).then(function (r) { try { cb(r); } catch (e) {} }, function () {}); },
          put: refuse, delete: refuse, setVisibility: refuse }; },
        info: function () { return Promise.resolve(INIT.info); },
        // The person's agenda from the calendar provider, through the same broker and permission list as the app itself.
        calendar: {
          events: function (r) { r = r || {}; return rpc({ type: 'data', role: 'calendar', op: 'events', from: r.from, to: r.to }); },
          freeBusy: function (r) { r = r || {}; return rpc({ type: 'data', role: 'calendar', op: 'freeBusy', from: r.from, to: r.to }); }
        },
        locale: function () { return JSON.parse(JSON.stringify(loc)); },
        onLocaleChange: function (cb) { if (typeof cb === 'function') locCbs.push(cb); return function () { var i = locCbs.indexOf(cb); if (i >= 0) locCbs.splice(i, 1); }; },
        i18n: { load: function () { return Promise.resolve(JSON.parse(JSON.stringify(loc))); }, t: function (k, p) { return tFn(k, p); }, format: function (m, p) { return I18.format(m, p, loc.tag, INIT.order[0] || loc.ui); }, fmt: fmt }
      };
      // The frame is as tall as what the widget draws (within its size's range): report it whenever it changes.
      function tall() { var b = document.body; if (b) post({ type: 'height', h: Math.ceil(Math.max(b.scrollHeight, b.getBoundingClientRect().height)) }); }
      window.addEventListener('load', function () { tall(); if (window.ResizeObserver && document.body) new ResizeObserver(tall).observe(document.body); });
    }) + ')(INIT,I18);})();';
  }
  const rem = () => parseFloat(root.getComputedStyle(doc.documentElement).fontSize) / 16 || 1;
  function dressOf(el, w, c) {
    const cs = root.getComputedStyle(el), v = (n) => cs.getPropertyValue(n).trim();
    const ink = v('--h-ink') || '#111', m = /#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(ink);
    const dark = m ? (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 > 140 : false;   // light ink means a dark look
    return { id: w.id, size: c.size, look: c.look, flavor: c.flavor, dark, colors: { ink, dim: v('--h-dim') || '#666', accent: v('--h-acc') || '#5b5bf0', accent2: v('--h-acc2') || '#ff7ab8', line: v('--h-line') || 'rgba(128,128,128,.3)', on: v('--h-on') || '#fff' } };
  }
  function listen(fileId) {
    let c = chans.get(fileId);
    if (!c) {
      c = { n: 0, bc: null };
      try { c.bc = new root.BroadcastChannel(store().appChannel(fileId)); c.bc.onmessage = (e) => { frames.forEach((f, win) => { if (f.w.fileId === fileId) try { win.postMessage({ ns: 'gifos-widget', type: 'db-change', collection: (e.data && e.data.collection) || '*' }, '*'); } catch (err) {} }); }; } catch (e) {}
      chans.set(fileId, c);
    }
    c.n++;
  }
  function unlisten(fileId) { const c = chans.get(fileId); if (!c) return; if (--c.n <= 0) { try { if (c.bc) c.bc.close(); } catch (e) {} chans.delete(fileId); } }
  // What a widget's place shows while its content is on the way: its name and "Loading…", at its size, in the look's colours.
  function loadingBox(el, w, c) {
    const k = K(), box = doc.createElement('div'), t = wName(w) || w.appName;
    box.className = 'hv-w-load'; box.setAttribute('role', 'status');
    box.style.minHeight = Math.round(HEIGHT[c.size][2] * rem()) + 'px';
    box.innerHTML = (t ? '<b>' + k.esc(t) + '</b>' : '') + '<span>' + k.esc(k.W.loading) + '</span>';
    // CLOCKFAST: Clock and Calendar's own content is only a date and a time, so the page draws it at once; the real widget
    // replaces it when its GIF is installed and its frame has loaded (a first visit, ~11 s on a slow phone).
    const key = w.key || (w.appId + '/' + w.id), cp = (key === 'clock/now' || key === 'calendar/today' || key === 'calendar/month') && k.clockParts ? k.clockParts() : null;
    if (cp) {
      box.classList.add('hv-w-stand');
      if (key === 'clock/now') box.innerHTML = '<span class="hv-stand-n">' + k.esc(cp.time) + '</span><span class="hv-stand-d">' + k.esc(cp.full || (cp.day + ' ' + cp.date)) + '</span>';
      else if (key === 'calendar/today') box.innerHTML = '<span class="hv-stand-d"><b>' + k.esc(cp.day) + '</b> ' + k.esc(cp.date) + '</span><span>' + k.esc(k.W.noEvents) + '</span>';
      else box.innerHTML = '<span class="hv-stand-d"><b>' + k.esc(cp.date) + '</b></span>';
    }
    el.classList.add('loading'); el.appendChild(box);
    return box;
  }
  function mountFrame(el, w, c, rootEl) {
    const k = K();
    if (w.locked) { el.innerHTML = '<button type="button" class="hv-row" data-act="w-open:' + k.esc(w.key) + '"><span class="hv-row-t"><b>' + k.esc(w.appName) + '</b><span>' + k.esc(k.W.locked) + '</span></span></button>'; return; }
    const box = loadingBox(el, w, c);
    if (w.pending) return;   // the catalog does not know it yet: the confirmed catalog paints it again
    guardPage();
    const fr = doc.createElement('iframe');
    fr.className = 'hv-w-frame'; fr.setAttribute('sandbox', 'allow-scripts'); fr.title = wName(w) + ' · ' + w.appName; fr.setAttribute('allowtransparency', 'true');
    fr.style.height = Math.round(HEIGHT[c.size][2] * rem()) + 'px';
    el.appendChild(fr);
    const shown = () => { box.remove(); el.classList.remove('loading'); };
    const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    archive(w).then((a) => {
      if (!fr.isConnected) return;
      if (!a.files[norm(w.entry)]) { el.hidden = true; return; }
      const init = { nonce, now: Date.now(), widget: dressOf(el, w, c), locale: GifOS.i18n.locale(), catalogs: a.catalogs, order: a.order, info: { appId: w.appId, name: w.appName, widget: w.id } };
      fr.addEventListener('load', shown, { once: true });
      fr.srcdoc = buildDoc(a.files, w.entry, shimSrc(init));
      frames.set(fr.contentWindow, { frame: fr, w, nonce, root: rootEl, el, c });
      listen(w.fileId);
    }).catch(() => { el.hidden = true; });
  }
  root.addEventListener('message', (e) => {
    const d = e.data; if (!d || d.ns !== 'gifos-widget') return;
    const f = frames.get(e.source); if (!f || d.n !== f.nonce) return;
    const reply = (p) => { try { e.source.postMessage(Object.assign({ ns: 'gifos-widget', type: 'reply', id: d.id }, p), '*'); } catch (err) {} };
    if (d.type === 'height') { const r = HEIGHT[f.c.size], s = rem(); f.frame.style.height = Math.round(Math.max(r[0] * s, Math.min(r[1] * s, +d.h || 0))) + 'px'; }
    else if (d.type === 'open') { if (f.root && f.root.classList.contains('hv-prev')) return; const ua = root.navigator.userActivation; if (ua && !ua.isActive) return; openItem(f.w); }   // only on the person's own tap
    else if (d.type === 'db') {
      const coll = String(d.collection || '');
      if (d.op !== 'get' && d.op !== 'getAll') return reply({ ok: false, error: 'A widget only reads. Open the app to change things.' });
      Promise.resolve(d.op === 'get' ? store().appGet(f.w.fileId, coll, d.key) : store().appGetAll(f.w.fileId, coll)).then((r) => reply({ ok: true, result: r == null ? (d.op === 'get' ? null : []) : r }), () => reply({ ok: false, error: 'Could not read.' }));
    }
    else if (d.type === 'data') {
      if (d.role !== 'calendar' || (d.op !== 'events' && d.op !== 'freeBusy')) return reply({ ok: false, error: 'A widget only reads. Open the app to change things.' });
      if (f.w.system) return reply({ ok: false, error: 'Not available here.' });
      Promise.all([archive(f.w), ensureRuntime()]).then(([a]) => GifOS.providers.ask(a.manifest, a.raw, a.bytes instanceof Uint8Array ? a.bytes : new Uint8Array(a.bytes), { role: 'calendar', op: d.op, from: d.from, to: d.to }))
        .then((r) => reply({ ok: true, result: r }), (err) => reply({ ok: false, error: String(err && err.message || err) }));
    }
  });
  // A widget is its app: its questions to a data provider carry its app's key and go through the one broker
  // (runtime.js, loaded here the first time a widget asks). A widget only reads, so it may ask for events and free/busy.
  let rtP = null;
  function ensureRuntime() {
    if (GifOS.providers && GifOS.providers.ask) return Promise.resolve();
    if (!rtP) rtP = ['js/gifos-grants.js', 'js/runtime.js'].reduce((p, src) => p.then(() => (src.indexOf('grants') >= 0 ? GifOS.grants : GifOS.runtime) ? null : new Promise((res, rej) => {
      const sc = doc.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('Could not load ' + src)); doc.head.appendChild(sc);
    })), Promise.resolve()).catch((e) => { rtP = null; throw e; });
    return rtP;
  }
  function openItem(w) { const H = K().hook(), it = H && H.items().find((x) => x.id === w.itemId); if (it) H.open(it); return !!it; }
  function openApp(appId) { for (const w of cat.values()) if (w.appId === appId) return openItem(w); return false; }

  // ---- mounting a look's slots ----------------------------------------------------------------------------------------------
  function drawSystem(el, w, c) {
    const r = SYSTEM[w.key](c) || { html: '' }, sig = r.html + '\u0000' + (r.sig || '');
    el.classList.toggle('bare', !!r.bare); el.hidden = !!r.hidden;
    if (el._sig === sig) return;
    const a = doc.activeElement; if (a && el.contains(a) && a.tagName === 'INPUT' && el._sig != null) return;   // never repaint under someone typing
    el._sig = sig; el.innerHTML = r.html; if (r.after) r.after(el);
  }
  // The apps on the Home Screen changed (one added, removed, seeded): read the catalog again.
  function noteItems() { const H = K().hook(); if (H && itemsSigOf(H) !== scannedSig) rescan(); }
  function mount(rootEl, def, ctx) {
    snap();
    noteItems();
    const preview = !!ctx.preview, slots = Array.from(rootEl.querySelectorAll('.hv-slot[data-slot]'));
    slots.forEach((sEl) => {
      const name = sEl.dataset.slot, slot = def.slots && def.slots[name]; if (!slot) return;
      sEl.classList.toggle('grid', !!slot.grid);
      resolve(def, name).forEach((x) => {
        const el = doc.createElement('section'); el.className = 'hv-w hv-w-' + x.size + (x.w.bare ? ' bare' : ''); el.dataset.w = x.w.key; el.dataset.size = x.size;
        sEl.appendChild(el);
        const c = { size: x.size, look: def.id, flavor: def.flavor || 'calm', data: ctx.data, preview };
        el._c = c; el._w = x.w;
        if (x.w.system) drawSystem(el, x.w, c); else mountFrame(el, x.w, c, rootEl);
      });
    });
    if (!preview && slots.length) {   // one way in to change them, at the end of the look's last slot
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'hv-w-edit'; b.dataset.act = 'w-edit'; b.innerHTML = K().svg('tune') + '<span>' + K().esc(K().W.editWidgets) + '</span>';
      slots[slots.length - 1].appendChild(b);
    }
  }
  function refresh(rootEl, def, ctx) {
    noteItems();
    rootEl.querySelectorAll('.hv-w').forEach((el) => { if (el._w && el._w.system) { el._c.data = ctx.data; drawSystem(el, el._w, el._c); } });
  }
  function unmount(rootEl) {
    frames.forEach((f, win) => { if (rootEl.contains(f.frame)) { frames.delete(win); unlisten(f.w.fileId); } });
  }
  function minute() {
    const now = Date.now();
    frames.forEach((f, win) => { if (!f.frame.isConnected) { frames.delete(win); unlisten(f.w.fileId); return; } try { win.postMessage({ ns: 'gifos-widget', type: 'minute', now }, '*'); } catch (e) {} });
  }
  try { if (GifOS.i18n) GifOS.i18n.onChange((loc) => { arcs.clear(); frames.forEach((f, win) => { try { win.postMessage({ ns: 'gifos-widget', type: 'locale', locale: loc }, '*'); } catch (e) {} }); }); } catch (e) {}

  // ---- changing them: one popup (the shared popup library), a list per slot --------------------------------------------------
  let editing = null;
  function edit() {
    const k = K(), id = GifOS.homeView.current();
    Promise.resolve(ready()).then(() => {
      const bg = k.popup(k.W.widgetsTitle, (body) => { editing = { body, id }; drawEdit(); }, 'widgets');
      bg._onClose = () => { if (editing && editing.map) HW_unmount(editing.map); editing = null; };
      // the mini-map: the picker's own renderer, drawn small in the popup's sticky header (reserves no band of its own)
      const box = doc.createElement('div'); box.className = 'hv-map'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', k.W.mapLabel);
      box.appendChild(doc.createElement('div')); bg.querySelector('.hv-pop-head').appendChild(box); editing.map = box; box.onclick = mapTap; drawMap();
    });
  }
  const HW_unmount = (box) => { const sc = box.querySelector('.hv-prev'); if (sc) unmount(sc); };
  // Redrawn only when something changed (every edit ends in drawEdit): the whole Home in the current look, the slot being edited lit.
  function drawMap() {
    if (!editing || !editing.map || !editing.map.isConnected) return;
    const box = editing.map; HW_unmount(box);
    GifOS.homeView.preview(box.firstChild, editing.id, (el) => {
      if (editing && editing.map === box) el.querySelectorAll('.hv-slot[data-slot]').forEach((s) => s.classList.toggle('hv-map-on', s.dataset.slot === editing.sel));
    }, root.innerWidth < 720 ? 1500 : 0);
  }
  // A tap on a slot in the map selects that slot in the list.
  function mapTap(e) {
    if (!editing) return;
    const hit = Array.from(editing.map.querySelectorAll('.hv-slot[data-slot]')).find((s) => { const r = s.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
    if (hit) selectSlot(hit.dataset.slot);
  }
  function selectSlot(name) {
    if (!editing) return; editing.sel = name;
    editing.body.querySelectorAll('.hv-ed-slot').forEach((s) => s.classList.toggle('sel', s.dataset.slot === name));
    editing.map.querySelectorAll('.hv-slot[data-slot]').forEach((s) => s.classList.toggle('hv-map-on', s.dataset.slot === name));
    const t = editing.body.querySelector('.hv-ed-slot.sel'); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest' });
  }
  function lookDef(id) { let d = null; GifOS.homeView._looks.forEach((v) => { if (v.id === id) d = v; }); return d; }
  function drawEdit() {
    if (!editing || !editing.body.isConnected) return;
    const k = K(), W = k.W, def = lookDef(editing.id); if (!def) return;
    const names = Object.keys(def.slots);
    editing.body.innerHTML = '<p class="hv-quiet">' + k.esc(W.widgetsNote) + '</p>' + names.map((name, si) => {
      const slot = def.slots[name], here = resolve(def, name), have = new Set(here.map((x) => x.w.key));
      const more = Array.from(cat.values()).filter((w) => !have.has(w.key) && fitSize(w, slot, '')).sort((a, b) => (a.appName + wName(a)).localeCompare(b.appName + wName(b)));
      return '<section class="hv-ed-slot' + (editing.sel === name ? ' sel' : '') + '" data-slot="' + k.esc(name) + '"><div class="hv-sec-h" data-act="w-sel:' + k.esc(name) + '"><h2>' + k.esc(k.T('slotN', { n: si + 1 })) + '</h2><span class="hv-quiet">' + k.esc(slot.sizes.map((s) => W['size.' + s]).join(' · ')) + '</span></div><div class="hv-rows">' +
        (here.length ? here.map((x, i) => {
          const fits = slot.sizes.filter((s) => x.w.sizes.indexOf(s) >= 0), a = name + '|' + x.w.key;
          return '<div class="hv-row hv-ed-row"><span class="hv-row-t"><b>' + k.esc(wName(x.w)) + '</b><span>' + k.esc(x.w.appName) + '</span></span>' +
            (fits.length > 1 ? '<button type="button" class="hv-pill" data-act="w-size:' + k.esc(a) + '" title="' + k.esc(W.changeSize) + '">' + k.esc(W['size.' + x.size]) + '</button>' : '') +
            '<button type="button" class="hv-ed-b" data-act="w-up:' + k.esc(a) + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="' + k.esc(W.moveUp) + '">' + k.svg('up') + '</button>' +
            '<button type="button" class="hv-ed-b" data-act="w-down:' + k.esc(a) + '"' + (i === here.length - 1 ? ' disabled' : '') + ' aria-label="' + k.esc(W.moveDown) + '">' + k.svg('down') + '</button>' +
            '<button type="button" class="hv-ed-b" data-act="w-rm:' + k.esc(a) + '" aria-label="' + k.esc(W.remove) + '">' + k.svg('x') + '</button></div>';
        }).join('') : '<p class="hv-quiet">' + k.esc(W.slotEmpty) + '</p>') + '</div>' +
        (more.length ? '<div class="hv-ed-add">' + more.map((w) => '<button type="button" class="hv-pill" data-act="w-add:' + k.esc(name + '|' + w.key) + '">' + k.svg('plus') + k.esc(wName(w)) + ' <i>' + k.esc(w.appName) + '</i></button>').join('') + '</div>' : '') + '</section>';
    }).join('') + '<p class="hv-quiet">' + k.esc(W.widgetsFoot) + '</p>' + resetBlock(k, W);
    if (editing.undo) { const u = doc.createElement('div'); u.className = 'hv-undo'; u.setAttribute('role', 'status'); u.innerHTML = '<span>' + k.esc(W.widgetsResetDone) + '</span><button type="button" class="hv-link" data-act="w-undo">' + k.esc(W.widgetsUndo) + '</button>'; editing.body.insertBefore(u, editing.body.firstChild); }
    drawMap();
  }
  // Reset to defaults: a quiet text link at the very bottom, away from the everyday controls; it asks first (inline), and
  // after it the Home shows "Home reset · Undo" for a few seconds. The layout it replaced stays in UKEY until the next change.
  const resetBlock = (k, W) => editing.confirm
    ? '<div class="hv-reset-ask" role="alertdialog"><p>' + k.esc(W.widgetsResetAsk) + '</p><div class="hv-sheet-foot"><button type="button" class="hv-pill hot" data-act="w-reset-do">' + k.esc(W.widgetsResetDo) + '</button><button type="button" class="hv-pill" data-act="w-reset-no">' + k.esc(W.widgetsResetNo) + '</button></div></div>'
    : '<div class="hv-reset"><button type="button" class="hv-link hv-reset-b" data-act="w-reset">' + k.esc(W.widgetsReset) + '</button></div>';
  function undoReset() {
    let u = null; try { u = JSON.parse(K().lsGet(UKEY) || 'null'); } catch (e) {}
    if (!u || !u.look) return;
    const o = stored(); if (u.layout) o.looks[u.look] = u.layout; else delete o.looks[u.look];
    K().lsSet(LKEY, JSON.stringify(o)); K().lsSet(UKEY, '');
    if (editing) { editing.undo = null; clearTimeout(editing.t); }
    GifOS.homeView.repaint(); drawEdit();
  }
  // The stored list for a slot, as the entries drawn now (entries whose app is missing here stay at the end, untouched).
  function listOf(def, name) { const all = entries(def, name), drawn = resolve(def, name), idx = new Set(drawn.map((x) => x.i)); return { drawn: drawn.map((x) => ({ key: x.w.key, size: x.size, w: x.w })), rest: all.filter((e, i) => !idx.has(i)) }; }
  const put = (def, name, drawn, rest) => save(def, name, drawn.map((x) => x.key + '@' + x.size).concat(rest));
  function act(verb, arg, b) {
    if (verb === 'w-edit') return edit();
    if (verb === 'w-open') { const w = cat.get(arg); if (w) openItem(w); return; }
    if (verb.indexOf('w-') !== 0 || !editing) return;
    const def = lookDef(editing.id); if (!def) return;
    if (verb === 'w-sel') return selectSlot(arg);
    if (verb === 'w-reset') { editing.confirm = true; return drawEdit(); }
    if (verb === 'w-reset-no') { editing.confirm = false; return drawEdit(); }
    if (verb === 'w-undo') return undoReset();
    if (verb === 'w-reset-do') {
      const o = stored(); K().lsSet(UKEY, JSON.stringify({ look: def.id, layout: o.looks[def.id] || null }));
      delete o.looks[def.id]; K().lsSet(LKEY, JSON.stringify(o)); GifOS.homeView.repaint();
      editing.confirm = false; editing.undo = true; clearTimeout(editing.t);
      const e = editing; e.t = setTimeout(() => { if (editing === e && e.undo) { e.undo = null; drawEdit(); } }, GifOS.timings.HOME_UNDO_MS);
      return drawEdit();
    }
    const cut = arg.indexOf('|'), name = arg.slice(0, cut), key = arg.slice(cut + 1), slot = def.slots[name]; if (!slot) return;
    const l = listOf(def, name), i = l.drawn.findIndex((x) => x.key === key);
    if (verb === 'w-add') { const w = cat.get(key), size = w && fitSize(w, slot, ''); if (!size) return; l.drawn.push({ key, size, w }); l.rest = l.rest.filter((e) => parse(e).key !== key); }
    else if (i < 0) return;
    else if (verb === 'w-rm') l.drawn.splice(i, 1);
    else if (verb === 'w-up' && i > 0) l.drawn.splice(i - 1, 0, l.drawn.splice(i, 1)[0]);
    else if (verb === 'w-down' && i < l.drawn.length - 1) l.drawn.splice(i + 1, 0, l.drawn.splice(i, 1)[0]);
    else if (verb === 'w-size') { const fits = slot.sizes.filter((s) => l.drawn[i].w.sizes.indexOf(s) >= 0); l.drawn[i].size = fits[(fits.indexOf(l.drawn[i].size) + 1) % fits.length]; }
    editing.sel = name; put(def, name, l.drawn, l.rest); drawEdit();
  }

  GifOS.homeWidgets = { ready, rescan, deskReady, confirmed: () => confirmed, mount, refresh, unmount, minute, act, layoutSig, openApp, entries, catalog: () => Array.from(cat.values()), SIZES: SIZES.slice(), SYSTEM: Object.keys(SYSTEM), CSP: WIDGET_CSP };
})(typeof window !== 'undefined' ? window : globalThis);
