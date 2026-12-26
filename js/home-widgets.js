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
    try { const a = JSON.parse(K().lsGet(SKEY) || '[]'); if (Array.isArray(a)) a.forEach((w) => { if (w && typeof w.key === 'string' && Array.isArray(w.sizes) && (!w.system || SYSTEM[w.key]) && !cat.has(w.key)) cat.set(w.key, w); }); } catch (e) {}
    catSig = Array.from(cat.keys()).sort().join(',');
  }
  const itemsSigOf = (H) => H.items().map((it) => (it.arriving ? '' : it.fileId || '')).join(',');
  async function scan() {
    snap();
    const H = K().hook(); if (!H) return;
    const seenSig = itemsSigOf(H), afterRender = deskRendered;
    const items = H.items().filter((it) => it.kind === 'file' && it.fileId && !it.arriving);   // an icon still waiting for its app lists nothing yet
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
    // A launcher whose GIF is still arriving (a new Home on a slow link): its widgets are this page's own, so they are here.
    for (const it of H.items()) {
      const d = it.arriving && GifOS.install && GifOS.install.defaults.find((x) => x.slug === it.arriving && x.system);
      if (d) Object.keys(SYS_DEF).filter((k) => k.indexOf(d.appId + '/') === 0 && !found.has(k)).forEach((k) => found.set(k, { key: k, appId: d.appId, id: k.slice(d.appId.length + 1), name: SYS_DEF[k].name, sizes: SYS_DEF[k].sizes, bare: false, entry: '', fileId: it.fileId, itemId: it.id, system: d.system, appName: d.name, i18n: false, locked: false }));
    }
    Object.keys(OWN).forEach((k) => { if (k !== 'tv/live' || K().hasTv()) found.set(k, Object.assign(stand(k, SYS_DEF[k]), { appName: OWN[k] })); });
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
  function stored() {
    try { const o = JSON.parse(K().lsGet(LKEY) || 'null'); if (o && o.v === 1 && o.looks && typeof o.looks === 'object') return o.split ? o : splitTv(o); } catch (e) {}
    return { v: 1, split: 1, looks: {} };
  }
  // Once per saved layout (split marks it done): GifOS.tv's widget used to be 'broadcast/live'. It becomes 'tv/live' where
  // it stood, and a look the person arranged keeps the places they had left as they were (WAS: the start lists of then).
  const WAS = { glass: { main: ['meet/recent', 'tv/live', 'calendar/today', 'calendar/month'] }, orbit: { side: ['rooms/missed', 'calendar/today', 'tv/live'], side2: ['calendar/month', 'meet/recent'] },
    pulse: { feed: ['meet/recent', 'tv/live', 'appstore/apps', 'calendar/today'] } };
  function splitTv(o) {
    const turn = (l) => { Object.keys(l).forEach((s) => { if (Array.isArray(l[s])) l[s] = l[s].map((e) => (typeof e === 'string' ? e.replace(/^broadcast\/live(?=@|$)/, 'tv/live') : e)); }); return l; };
    Object.keys(o.looks).forEach((id) => { if (o.looks[id] && typeof o.looks[id] === 'object') o.looks[id] = Object.assign({}, WAS[id], turn(o.looks[id])); });
    o.split = 1; K().lsSet(LKEY, JSON.stringify(o));
    try { const u = JSON.parse(K().lsGet(UKEY) || 'null'); if (u && u.layout) { u.layout = Object.assign({}, WAS[u.look], turn(u.layout)); K().lsSet(UKEY, JSON.stringify(u)); } } catch (e) {}
    return o;
  }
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
  const layoutSig = (id) => { snap(); const s = stored().looks[id]; return catSig + '|' + unknown(id) + '|' + (s ? JSON.stringify(s) : '') + (ed && ed.id === id ? '|edit' : ''); };


  // ---- system apps' widgets: drawn by this page, from the looks' own blocks ------------------------------------------------
  // (ctx) -> { html, bare, hidden, after(el) }. ctx: { size, flavor, look, data }. flavor is the look's style hint
  // ('calm', 'night', 'bold'): a widget picks the variant that suits it, and so fits a look it has never heard of.
  const head = (title, link, act) => '<div class="hv-sec-h"><h2>' + K().esc(title) + '</h2>' + (link ? '<button type="button" class="hv-link" data-act="' + act + '">' + K().esc(link) + '</button>' : '') + '</div>';
  // The system widgets this page draws: name and sizes (the same as the system apps' own GIFs declare).
  const SYS_DEF = {
    'meet/join': { name: 'Join a meeting', sizes: ['medium', 'large', 'wide', 'small'] }, 'meet/recent': { name: 'Recent rooms', sizes: ['medium', 'wide', 'small', 'large'] },
    'rooms/people': { name: 'People', sizes: ['medium', 'wide', 'small', 'large'] }, 'rooms/missed': { name: 'Missed calls', sizes: ['small', 'medium', 'wide'] },
    'home/recent': { name: 'Recent apps', sizes: ['medium', 'wide', 'small', 'large'] }, 'broadcast/recent': { name: 'Broadcast', sizes: ['medium', 'wide', 'small'] }, 'appstore/apps': { name: 'Apps', sizes: ['medium', 'wide', 'small'] },
    'tv/live': { name: 'GifOS.tv', sizes: ['medium', 'wide', 'small'] },
  };
  // Two of them belong to no app icon: Recent apps is the Home Screen's own, and GifOS.tv is a site beside this one.
  const OWN = { 'home/recent': 'GifOS', 'tv/live': 'GifOS.tv' };
  const SYSTEM = {
    'meet/join'(c) {
      const k = K(), a = k.api, W = k.W, d = c.data, small = c.size === 'small' || c.size === 'wide';
      const chips = '<div class="w-chips"><button type="button" class="hv-pill" data-act="myroom">' + k.svg('home') + k.esc(d.ppl.mine ? W.myRoom : W.makeMyRoom) + '</button>' +
        '<button type="button" class="hv-pill" data-act="lobby">' + k.svg('key') + k.esc(W.host) + '</button><button type="button" class="hv-pill" data-act="golive">' + k.svg('cast') + k.esc(W.goLive) + '</button></div>';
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
    'home/recent'(c) {
      const k = K(), a = k.api, W = k.W, list = (c.data.recent || []).slice(0, c.size === 'small' ? 3 : c.size === 'large' ? 8 : 4);
      return { bare: c.flavor === 'bold', sig: list.map((r) => (r.it ? r.it.fileId : '')).join(), html: head(W.recentApps, list.length ? W.all : '', 'recents') + (list.length ? '<div class="hv-rows">' + list.map(a.recentRow).join('') + '</div>' : a.recentEmpty()),
        after(el) { a.recentPics(el, list); } };
    },
    'broadcast/recent'(c) { const html = K().api.castStrip(c.size === 'small' ? 1 : 3, c.data.casts); return { bare: c.flavor === 'bold', hidden: !html, html }; },
    'tv/live'(c) {
      const html = K().api.tvStrip(c.size === 'small' ? 3 : 4);
      return { bare: c.flavor === 'bold', hidden: !html, html };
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
    box.className = 'hv-w-load'; if (!c.still) box.setAttribute('role', 'status');
    box.style.minHeight = Math.round(HEIGHT[c.size][2] * rem()) + 'px';
    box.innerHTML = (t ? '<b>' + k.esc(t) + '</b>' : '') + (c.still ? '' : '<span>' + k.esc(k.W.loading) + '</span>');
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
    if (w.pending || c.still) return;   // still: a look picker's preview is drawn, never a live sandboxed frame (PICKERFAST)   // the catalog does not know it yet: the confirmed catalog paints it again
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
    else if (d.type === 'open') { if (f.c && f.c.preview) return; const ua = root.navigator.userActivation; if (ua && !ua.isActive) return; openItem(f.w); }   // only on the person's own tap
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
  // In edit mode a widget with nothing to show now (Missed calls with none) still stands, named, so it can be moved or removed.
  function drawSystem(el, w, c) {
    const r = SYSTEM[w.key](c) || { html: '' }, ghost = !!r.hidden && !!el._edit;
    const html = ghost ? '<p class="hv-quiet hv-w-when">' + K().esc(K().W.whenNeeded) + '</p>' : r.html, sig = html + '\u0000' + (r.sig || '');
    el.classList.toggle('bare', !!r.bare && !ghost); el.classList.toggle('hv-w-ghost', ghost); el.hidden = !!r.hidden && !ghost;
    if (el._sig === sig) return;
    const a = doc.activeElement; if (a && el.contains(a) && a.tagName === 'INPUT' && el._sig != null) return;   // never repaint under someone typing
    el._sig = sig; el.innerHTML = html; if (r.after && !ghost) r.after(el);
    if (el._ctl) el.appendChild(el._ctl);   // edit mode's handle, name, size and ✕ stay on top of new content
  }
  // The apps on the Home Screen changed (one added, removed, seeded): read the catalog again.
  function noteItems() { const H = K().hook(); if (H && itemsSigOf(H) !== scannedSig) rescan(); }
  function mount(rootEl, def, ctx) {
    snap();
    if (!ctx.still) noteItems();   // a still preview never starts a scan
    const preview = !!ctx.preview, slots = Array.from(rootEl.querySelectorAll('.hv-slot[data-slot]'));
    if (ed && !preview && ed.id !== def.id) { const bar = doc.getElementById('hv-edit-bar'); if (bar) bar.remove(); doc.body.classList.remove('hv-editing-on'); ed = null; }   // another look now
    const edit = !preview && !!ed;
    if (rootEl.classList) rootEl.classList.toggle('hv-editing', edit);
    slots.forEach((sEl) => {
      const name = sEl.dataset.slot, slot = def.slots && def.slots[name]; if (!slot) return;
      sEl.classList.toggle('grid', !!slot.grid);
      if (edit) { sEl.classList.add('hv-edit-slot'); sEl.setAttribute('role', 'list'); sEl.setAttribute('aria-label', K().T('slotN', { n: slotNo(def, name) })); }
      resolve(def, name).forEach((x) => {
        const el = doc.createElement('section'); el.className = 'hv-w hv-w-' + x.size + (x.w.bare ? ' bare' : ''); el.dataset.w = x.w.key; el.dataset.size = x.size;
        sEl.appendChild(el);
        const c = { size: x.size, look: def.id, flavor: def.flavor || 'calm', data: ctx.data, preview, still: !!ctx.still };
        el._c = c; el._w = x.w; el._edit = edit;
        if (x.w.system) drawSystem(el, x.w, c); else mountFrame(el, x.w, c, rootEl);
        if (edit) dress(el, x, def, name);
      });
      if (edit) addButton(sEl, def, name);
    });
    if (!preview && slots.length && !edit) {   // the way in to edit mode, at the end of the look's last slot (a long press on a widget is the other)
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'hv-w-edit'; b.dataset.act = 'w-edit'; b.innerHTML = K().svg('tune') + '<span>' + K().esc(K().W.editWidgets) + '</span>';
      slots[slots.length - 1].appendChild(b);
      if (refocus) { refocus = false; b.focus({ preventScroll: true }); }
    }
    if (!preview && rootEl.addEventListener) wire(rootEl);
    if (edit) settle(rootEl, def);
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

  // ---- changing them: EDIT MODE, on the Home itself (HOMEEDIT) ------------------------------------------------------------
  // Like a phone's home screen: "Edit widgets" (or a long press on a widget) turns the real Home into edit mode. Every widget
  // gets a handle (drag it within its place, or to another place that takes one of its sizes; on the keyboard the arrow keys
  // do the same), ✕ to remove it (with Undo) and, when it draws in more than one of its place's sizes, a size button. Each
  // place ends in "+ Add widget": a sheet of the widgets that fit there. A sticky bar holds Done and a quiet Reset to
  // defaults (asks first, Undo after). Every change is saved at once, on this device (LKEY); the layout that a removal or a
  // reset replaced stays in UKEY until the next change. No popup editor, no map: the Home is the editor.
  let ed = null;                  // { id: the look being edited, focus: 'slot|key[#size]' | 'done' | 'add:slot', flash, say, confirm, undo, t }
  let drag = null, hold = null, swallow = false, refocus = false;
  function lookDef(id) { let d = null; GifOS.homeView._looks.forEach((v) => { if (v.id === id) d = v; }); return d; }
  const nameOf = (w) => wName(w) || w.appName || w.key;
  const slotNo = (def, name) => Object.keys(def.slots).indexOf(name) + 1;
  // The stored list for a slot, as the entries drawn now (entries whose app is missing here stay at the end, untouched).
  function listOf(def, name) { const all = entries(def, name), drawn = resolve(def, name), idx = new Set(drawn.map((x) => x.i)); return { drawn: drawn.map((x) => ({ key: x.w.key, size: x.size, w: x.w })), rest: all.filter((e, i) => !idx.has(i)) }; }
  const ser = (l) => l.drawn.map((x) => x.key + '@' + x.size).concat(l.rest);
  // ONE write per change: the slots it touches (null: back to the look's start lists), and for a removal or a reset the
  // layout it replaced, so Undo can put it back.
  function commit(def, lists, undoWords) {
    const o = stored(), had = o.looks[def.id], prev = had ? JSON.parse(JSON.stringify(had)) : null;
    if (lists) o.looks[def.id] = Object.assign(had || {}, lists); else delete o.looks[def.id];
    K().lsSet(LKEY, JSON.stringify(o));
    K().lsSet(UKEY, undoWords ? JSON.stringify({ look: def.id, layout: prev }) : '');
    notice(undoWords || null);
    GifOS.homeView.repaint();
  }
  // "Removed Clock · Undo" / "Home reset · Undo" in the edit bar for HOME_UNDO_MS; any other change ends it.
  function notice(words) {
    if (!ed) return;
    clearTimeout(ed.t); ed.undo = words;
    if (words) { const e = ed; e.t = setTimeout(() => { if (ed === e && e.undo) { e.undo = null; drawBar(); } }, GifOS.timings.HOME_UNDO_MS); }
    drawBar();
  }
  function undo() {
    let u = null; try { u = JSON.parse(K().lsGet(UKEY) || 'null'); } catch (e) {}
    if (!u || !u.look) return false;
    const o = stored(); if (u.layout) o.looks[u.look] = u.layout; else delete o.looks[u.look];
    K().lsSet(LKEY, JSON.stringify(o)); K().lsSet(UKEY, '');
    notice(null); GifOS.homeView.repaint();
    return true;
  }

  // ---- the model: each change is one step on the stored lists; the drag, the keys and the buttons all end here --------------
  // A place takes a widget that can draw in one of its sizes, once.
  function canTake(def, from, key, to) {
    const slot = def.slots[to], it = def.slots[from] && listOf(def, from).drawn.find((x) => x.key === key);
    return !!(slot && it && fitSize(it.w, slot, it.size) && (to === from || !resolve(def, to).some((x) => x.w.key === key)));
  }
  // Move `key` from place `from` to place `to`, before the widget now at `index` there (counted without the moved one).
  function move(def, from, key, to, index) {
    if (!canTake(def, from, key, to)) return false;
    const a = listOf(def, from), i = a.drawn.findIndex((x) => x.key === key), it = a.drawn.splice(i, 1)[0];
    if (from === to) {
      const j = Math.max(0, Math.min(index, a.drawn.length)); if (j === i) return false;
      a.drawn.splice(j, 0, it); commit(def, { [from]: ser(a) }); return true;
    }
    const b = listOf(def, to), j = Math.max(0, Math.min(index, b.drawn.length));
    b.drawn.splice(j, 0, { key, size: fitSize(it.w, def.slots[to], it.size), w: it.w }); b.rest = b.rest.filter((e) => parse(e).key !== key);
    commit(def, { [from]: ser(a), [to]: ser(b) }); return true;
  }
  // One step up or down (the keyboard): within the place, then on into the next place that takes it. -> the place it is in now.
  function step(def, from, key, dir) {
    const names = Object.keys(def.slots), l = listOf(def, from), i = l.drawn.findIndex((x) => x.key === key); if (i < 0) return null;
    if (i + dir >= 0 && i + dir < l.drawn.length) return move(def, from, key, from, i + dir) ? from : null;
    for (let s = names.indexOf(from) + dir; s >= 0 && s < names.length; s += dir) if (canTake(def, from, key, names[s])) return move(def, from, key, names[s], dir < 0 ? Infinity : 0) ? names[s] : null;
    return null;
  }
  function removeW(def, name, key) {
    const l = listOf(def, name), i = l.drawn.findIndex((x) => x.key === key); if (i < 0) return false;
    const w = l.drawn.splice(i, 1)[0].w; commit(def, { [name]: ser(l) }, K().T('widgetRemoved', { name: nameOf(w) }));
    return true;
  }
  function addW(def, name, key) {
    const slot = def.slots[name], w = cat.get(key), size = slot && w ? fitSize(w, slot, '') : ''; if (!size) return false;
    const l = listOf(def, name); if (l.drawn.some((x) => x.key === key)) return false;
    l.drawn.push({ key, size, w }); l.rest = l.rest.filter((e) => parse(e).key !== key); commit(def, { [name]: ser(l) });
    return true;
  }
  function resize(def, name, key) {
    const slot = def.slots[name], l = slot ? listOf(def, name) : null, x = l && l.drawn.find((y) => y.key === key); if (!x) return false;
    const fits = slot.sizes.filter((s) => x.w.sizes.indexOf(s) >= 0); if (fits.length < 2) return false;
    x.size = fits[(fits.indexOf(x.size) + 1) % fits.length]; commit(def, { [name]: ser(l) });
    return true;
  }
  const resetLook = (def) => commit(def, null, K().W.widgetsResetDone);
  // The widgets the "+" of a place offers: every one the apps declare that fits it and is not in it yet.
  function fitting(def, name) {
    const slot = def.slots[name], have = new Set(resolve(def, name).map((x) => x.w.key));
    return Array.from(cat.values()).filter((w) => !have.has(w.key) && fitSize(w, slot, '')).sort((a, b) => (a.appName + nameOf(a)).localeCompare(b.appName + nameOf(b)));
  }

  // ---- in and out ---------------------------------------------------------------------------------------------------------
  function enter() {
    if (ed) return;
    const id = GifOS.homeView.current(), def = lookDef(id); if (!def || !def.slots) return;
    ed = { id, focus: 'done' };
    const st = K().api && K().api.state; if (st) st.tab = 'home';   // a look with tabs edits its Home tab, where the places are
    drawBar(); GifOS.homeView.repaint();
  }
  function exit() {
    if (!ed) return;
    endDrag(false); clearTimeout(ed.t); ed = null; refocus = true;
    const bar = doc.getElementById && doc.getElementById('hv-edit-bar'); if (bar) bar.remove();
    if (doc.body) doc.body.classList.remove('hv-editing-on');
    GifOS.homeView.repaint();
  }
  // The bar: Done, a quiet Reset to defaults (asks inline first), the Undo notice, and a live line for the keyboard's moves.
  function drawBar() {
    if (!ed || !doc.body || !doc.getElementById) return;
    const k = K(), W = k.W, esc = k.esc;
    let bar = doc.getElementById('hv-edit-bar');
    if (!bar) {
      bar = doc.createElement('div'); bar.id = 'hv-edit-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', W.editBar);
      bar.innerHTML = '<div class="hv-edit-main"></div><span class="hv-sr" role="status" aria-live="polite"></span>';
      bar.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act, i = a.indexOf(':'); act(i < 0 ? a : a.slice(0, i), i < 0 ? '' : a.slice(i + 1), b, e); });
      doc.body.appendChild(bar); doc.body.classList.add('hv-editing-on');
    }
    bar.className = 'hv-edit-bar hv-skin-' + ed.id;
    bar.firstChild.innerHTML = (ed.undo ? '<div class="hv-undo" role="status"><span>' + esc(ed.undo) + '</span><button type="button" class="hv-link" data-act="w-undo">' + esc(W.widgetsUndo) + '</button></div>' : '') +
      (ed.confirm
        ? '<div class="hv-reset-ask" role="group" aria-label="' + esc(W.widgetsResetAsk) + '"><p>' + esc(W.widgetsResetAsk) + '</p><button type="button" class="hv-edit-btn hot" data-act="w-reset-do">' + esc(W.widgetsResetDo) + '</button><button type="button" class="hv-edit-btn" data-act="w-reset-no">' + esc(W.widgetsResetNo) + '</button></div>'
        : '<div class="hv-edit-row"><button type="button" class="hv-reset-b" data-act="w-reset">' + esc(W.widgetsReset) + '</button><span class="hv-edit-hint">' + esc(W.editHint) + '</span><button type="button" class="hv-edit-btn hot hv-edit-done" data-act="w-done">' + esc(W.editDone) + '</button></div>');
    if (ed.confirm) { const n = bar.querySelector('[data-act="w-reset-no"]'); if (n) n.focus(); }
  }
  const say = (t) => { const s = doc.getElementById && doc.getElementById('hv-edit-bar'); if (s && s.lastChild) s.lastChild.textContent = t; };

  // ---- drawing edit mode on the Home (mount calls these) -------------------------------------------------------------------
  // Each widget: a shield over its content (no taps reach it while editing; a long press or a mouse drag picks it up), and a
  // bar: handle, name, size, ✕.
  function dress(el, x, def, name) {
    const k = K(), W = k.W, w = x.w, n = nameOf(w), a = k.esc(name + '|' + w.key), fits = def.slots[name].sizes.filter((s) => w.sizes.indexOf(s) >= 0);
    const ctl = doc.createElement('div'); ctl.className = 'hv-w-ctl';
    ctl.innerHTML = '<div class="hv-w-shield"></div><div class="hv-w-bar">' +
      '<button type="button" class="hv-w-grip" aria-label="' + k.esc(k.T('moveW', { name: n })) + '" aria-keyshortcuts="ArrowUp ArrowDown Delete">' + k.svg('grip') + '</button>' +
      '<span class="hv-w-n" aria-hidden="true">' + k.esc(n) + '</span>' +
      (fits.length > 1 ? '<button type="button" class="hv-w-size" data-act="w-size:' + a + '" aria-label="' + k.esc(k.T('sizeW', { name: n, size: W['size.' + x.size] })) + '">' + k.esc(W['size.' + x.size]) + '</button>' : '') +
      '<button type="button" class="hv-w-x" data-act="w-rm:' + a + '" aria-label="' + k.esc(k.T('removeW', { name: n })) + '">' + k.svg('x') + '</button></div>';
    el.appendChild(ctl); el._ctl = ctl; el.classList.add('hv-w-ed'); el.setAttribute('role', 'listitem'); el.setAttribute('aria-label', n); el.dataset.slotName = name;
  }
  function addButton(sEl, def, name) {
    const k = K(), b = doc.createElement('button'); b.type = 'button'; b.className = 'hv-w-add'; b.dataset.act = 'w-add:' + name;
    b.setAttribute('aria-label', k.T('addWidgetTo', { n: slotNo(def, name) })); b.innerHTML = k.svg('plus') + '<span>' + k.esc(k.W.addWidget) + '</span>';
    sEl.appendChild(b);
  }
  // After a repaint in edit mode: focus what the last step asked for, light a widget just added, say where a moved one is.
  function settle(rootEl, def) {
    const f = ed.focus, fl = ed.flash, sy = ed.say; ed.focus = ed.flash = ed.say = null;
    const find = (slot, key) => Array.from(rootEl.querySelectorAll('.hv-w-ed')).find((n) => n.dataset.w === key && (!slot || n.dataset.slotName === slot));
    if (fl) { const n = find('', fl); if (n) { n.classList.add('hv-w-new'); if (n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); } }
    if (f === 'done') { const b = doc.querySelector('#hv-edit-bar .hv-edit-done'); if (b) b.focus({ preventScroll: true }); return; }
    if (!f) return;
    if (f.indexOf('add:') === 0) { const b = rootEl.querySelector('.hv-slot[data-slot="' + f.slice(4) + '"] > .hv-w-add'); if (b) b.focus(); return; }
    const p = f.indexOf('|'), h = f.indexOf('#'), slot = f.slice(0, p), key = f.slice(p + 1, h < 0 ? undefined : h), n = find(slot, key);
    if (!n) { const b = rootEl.querySelector('.hv-slot[data-slot="' + slot + '"] > .hv-w-add'); if (b) b.focus(); return; }
    const t = n.querySelector(h >= 0 ? '.hv-w-size' : '.hv-w-grip') || n.querySelector('.hv-w-grip'); if (t) t.focus();
    if (sy) { const l = resolve(def, slot), i = l.findIndex((x) => x.w.key === key); say(K().T('movedTo', { name: n.getAttribute('aria-label'), n: slotNo(def, slot), i: i + 1, count: l.length })); }
  }

  // ---- pointer and keys ---------------------------------------------------------------------------------------------------
  function wire(rootEl) {
    if (rootEl._hwWired) return; rootEl._hwWired = true;
    rootEl.addEventListener('pointerdown', (e) => down(e, rootEl));
    rootEl.addEventListener('keydown', onKey);
    // the click that ends a long press or a drop is not a tap
    rootEl.addEventListener('click', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    rootEl.addEventListener('contextmenu', (e) => { if (ed || (hold && hold.fired)) e.preventDefault(); });
    rootEl.addEventListener('touchmove', (e) => { if (drag && drag.on && e.cancelable) e.preventDefault(); }, { passive: false });   // a lifted widget follows the finger; the page does not scroll under it
  }
  function down(e, rootEl) {
    swallow = false;
    if (e.button > 0 || drag) return;
    const t = e.target, el = t.closest ? t.closest('.hv-w') : null;
    if (ed) {
      if (!el || !el._ctl) return;
      if (t.closest('.hv-w-grip')) { e.preventDefault(); return pick(el, e, rootEl, true); }   // the handle lifts at once
      if (!t.closest('.hv-w-shield')) return;                                                  // ✕ and size are taps
      if (e.pointerType === 'mouse') return pick(el, e, rootEl, false);                        // a mouse lifts it on its first real move
      return armHold(e, () => pick(el, e, rootEl, true));                                      // a finger: a long press lifts it, a swipe scrolls
    }
    if (!el || t.closest('input, textarea, select, [contenteditable]')) return;
    armHold(e, () => { swallow = true; try { root.getSelection().removeAllRanges(); } catch (x) {} enter(); });
  }
  function armHold(e, fire) {
    disarm();
    const h = hold = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false };
    h.t = setTimeout(() => { if (hold !== h) return; h.fired = true; fire(); }, GifOS.timings.HOME_HOLD_MS);
    root.addEventListener('pointermove', holdMove, true); root.addEventListener('pointerup', disarm, true); root.addEventListener('pointercancel', disarm, true);
  }
  function holdMove(e) { if (hold && e.pointerId === hold.id && !hold.fired && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > 10) disarm(); }
  function disarm() {
    if (!hold) return; clearTimeout(hold.t); hold = null;
    root.removeEventListener('pointermove', holdMove, true); root.removeEventListener('pointerup', disarm, true); root.removeEventListener('pointercancel', disarm, true);
  }
  function pick(el, e, rootEl, now) {
    disarm();
    drag = { el, rootEl, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, from: el.dataset.slotName, key: el.dataset.w, size: el.dataset.size };
    try { e.target.setPointerCapture(e.pointerId); } catch (x) {}
    root.addEventListener('pointermove', dragMove, true); root.addEventListener('pointerup', dragUp, true); root.addEventListener('pointercancel', dragUp, true);
    if (now) lift();
  }
  function lift() {
    const d = drag, el = d.el, def = lookDef(ed.id), r = el.getBoundingClientRect();
    d.on = true; d.dx = d.x0 - r.left; d.dy = d.y0 - r.top;
    const ph = d.ph = doc.createElement('div'); ph.className = 'hv-w-ph hv-w-' + d.size; ph.style.height = r.height + 'px'; el.parentNode.insertBefore(ph, el);
    el.classList.add('hv-w-lift'); el.style.width = r.width + 'px'; el.style.height = r.height + 'px';
    d.rootEl.classList.add('hv-dragging');
    d.rootEl.querySelectorAll('.hv-edit-slot').forEach((s) => s.classList.add(canTake(def, d.from, d.key, s.dataset.slot) ? 'hv-drop-ok' : 'hv-drop-no'));
    place(d.x, d.y);
    d.raf = root.requestAnimationFrame(edge);
  }
  // Fixed under the finger. The Home's frame is a container (it holds fixed children), so place, measure and correct once.
  function place(x, y) {
    const el = drag.el, L = x - drag.dx, T = y - drag.dy;
    el.style.left = L + 'px'; el.style.top = T + 'px';
    const r = el.getBoundingClientRect(); el.style.left = (2 * L - r.left) + 'px'; el.style.top = (2 * T - r.top) + 'px';
  }
  const realNext = (n) => { let s = n.nextSibling; while (s && s.classList && s.classList.contains('hv-w-lift')) s = s.nextSibling; return s; };
  // Where it would land: the nearest place that takes it, before the first widget there that the finger is above.
  function target(x, y) {
    const d = drag, def = lookDef(ed.id); let best = null, bd = Infinity;
    d.rootEl.querySelectorAll('.hv-edit-slot.hv-drop-ok').forEach((s) => {
      const r = s.getBoundingClientRect(); if (!r.width || !r.height) return;
      const dist = (x < r.left ? r.left - x : x > r.right ? x - r.right : 0) + (y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0);
      if (dist < bd) { bd = dist; best = s; }
    });
    if (!best || bd > 64) return;
    const grid = best.classList.contains('grid');
    let ref = null;
    for (const n of Array.from(best.children)) {
      if (!n.classList.contains('hv-w') || n.classList.contains('hv-w-lift') || n.hidden) continue;
      const r = n.getBoundingClientRect();
      if (grid ? (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) : y < r.top + r.height / 2) { ref = n; break; }
    }
    if (!ref) ref = best.querySelector(':scope > .hv-w-add');
    if (d.ph.parentNode === best && realNext(d.ph) === ref) return;
    best.insertBefore(d.ph, ref);
    const w = d.el._w, size = fitSize(w, def.slots[best.dataset.slot], d.size) || d.size;
    d.ph.className = 'hv-w-ph hv-w-' + size;
  }
  // Near the top or bottom of the Home, it scrolls under the lifted widget (faster the closer it gets).
  function edge() {
    const d = drag; if (!d || !d.on) return;
    const sc = d.rootEl.querySelector('.hv-scroll');
    if (sc) {
      // the edges people see: below the top bar (it lies over the Home), above the edit bar
      const r = sc.getBoundingClientRect(), bar = doc.getElementById('hv-edit-bar'), mb = doc.querySelector('.menubar'), Z = 64;
      const top = Math.max(r.top, mb ? mb.getBoundingClientRect().bottom : r.top), bot = Math.min(r.bottom, bar ? bar.getBoundingClientRect().top : r.bottom);
      const v = d.y < top + Z ? -Math.ceil((top + Z - d.y) / 4) : d.y > bot - Z ? Math.ceil((d.y - bot + Z) / 4) : 0;
      if (v) { const s0 = sc.scrollTop; sc.scrollTop += v; if (sc.scrollTop !== s0) target(d.x, d.y); }
    }
    d.raf = root.requestAnimationFrame(edge);
  }
  function dragMove(e) {
    const d = drag; if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.on) { if (Math.abs(d.x - d.x0) + Math.abs(d.y - d.y0) < 6) return; lift(); }
    e.preventDefault(); place(d.x, d.y); target(d.x, d.y);
  }
  function dragUp(e) { if (drag && e.pointerId === drag.id) endDrag(e.type === 'pointerup'); }
  function endDrag(drop) {
    const d = drag; if (!d) return; drag = null;
    root.removeEventListener('pointermove', dragMove, true); root.removeEventListener('pointerup', dragUp, true); root.removeEventListener('pointercancel', dragUp, true);
    if (!d.on) return;
    root.cancelAnimationFrame(d.raf); swallow = true;
    const box = d.ph.parentNode, to = box && box.dataset.slot; let index = 0;
    if (box) for (let n = box.firstChild; n && n !== d.ph; n = n.nextSibling) if (n.classList && n.classList.contains('hv-w') && !n.classList.contains('hv-w-lift')) index++;
    d.el.classList.remove('hv-w-lift'); d.el.style.left = d.el.style.top = d.el.style.width = d.el.style.height = '';
    d.ph.remove(); d.rootEl.classList.remove('hv-dragging');
    d.rootEl.querySelectorAll('.hv-edit-slot').forEach((s) => s.classList.remove('hv-drop-ok', 'hv-drop-no'));
    if (drop && to && ed) { ed.focus = to + '|' + d.key; ed.say = true; move(lookDef(ed.id), d.from, d.key, to, index); }
  }
  function onKey(e) {
    if (!ed) return;
    const g = e.target.closest ? e.target.closest('.hv-w-grip') : null; if (!g) return;
    const el = g.closest('.hv-w'), def = lookDef(ed.id), name = el.dataset.slotName, key = el.dataset.w;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return act('w-rm', name + '|' + key); }
    const dir = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0; if (!dir) return;
    e.preventDefault();
    const to = step(def, name, key, dir); if (to) { ed.focus = to + '|' + key; ed.say = true; }
  }
  if (doc.addEventListener) doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (drag) { endDrag(false); return; }
    if (ed && !doc.querySelector('.hv-pop-bg')) exit();   // a sheet open: Escape closes the sheet first (home-view.js)
  });

  // ---- the "+" sheet: the widgets that fit this place, each drawn small, still (no live frame until it is added) ---------------------------------------------
  function addSheet(def, name) {
    const k = K(), W = k.W, list = fitting(def, name), slot = def.slots[name];
    k.popup(k.T('addTitle', { n: slotNo(def, name) }), (body) => {
      if (!list.length) { body.innerHTML = '<p class="hv-quiet">' + k.esc(W.addNone) + '</p><p class="hv-quiet">' + k.esc(W.widgetsFoot) + '</p>'; return; }
      const g = doc.createElement('div'); g.className = 'hv-add-list'; body.appendChild(g);
      list.forEach((w) => {
        const size = fitSize(w, slot, ''), b = doc.createElement('button'); b.type = 'button'; b.className = 'hv-add-w'; b.dataset.act = 'w-put:' + name + '|' + w.key;
        b.innerHTML = '<span class="hv-add-prev" aria-hidden="true"></span><span class="hv-row-t"><b>' + k.esc(nameOf(w)) + '</b><span>' + k.esc(w.appName + ' · ' + W['size.' + size]) + '</span></span><span class="hv-add-plus">' + k.svg('plus') + '</span>';
        b.setAttribute('aria-label', k.T('addW', { name: nameOf(w), app: w.appName }));
        g.appendChild(b);
        const box = b.firstChild, el = doc.createElement('section'); box.inert = true; el.className = 'hv-w hv-w-' + size + (w.bare ? ' bare' : ''); box.appendChild(el);
        const c = { size, look: def.id, flavor: def.flavor || 'calm', data: k.data(), preview: true, still: true }; el._c = c; el._w = w;
        if (w.system) drawSystem(el, w, c); else mountFrame(el, w, c, box);
      });
      const f = doc.createElement('p'); f.className = 'hv-quiet'; f.textContent = W.widgetsFoot; body.appendChild(f);
    }, 'widgets');
  }

  function act(verb, arg, b) {
    if (verb === 'w-edit') return enter();
    if (verb === 'w-open') { const w = cat.get(arg); if (w) openItem(w); return; }
    if (verb.indexOf('w-') !== 0 || !ed) return;
    const def = lookDef(ed.id); if (!def) return;
    if (verb === 'w-done') return exit();
    if (verb === 'w-reset') { ed.confirm = true; return drawBar(); }
    if (verb === 'w-reset-no') { ed.confirm = false; drawBar(); const r = doc.querySelector('#hv-edit-bar .hv-reset-b'); if (r) r.focus(); return; }
    if (verb === 'w-reset-do') { ed.confirm = false; ed.focus = 'done'; return resetLook(def); }
    if (verb === 'w-undo') { ed.focus = 'done'; return undo(); }
    if (verb === 'w-add') return addSheet(def, arg);
    const cut = arg.indexOf('|'), name = arg.slice(0, cut), key = arg.slice(cut + 1); if (!def.slots[name]) return;
    if (verb === 'w-put') { K().closePopup(); if (addW(def, name, key)) { ed.flash = key; ed.focus = name + '|' + key; } return; }
    if (verb === 'w-size') { ed.focus = name + '|' + key + '#size'; return resize(def, name, key); }
    if (verb === 'w-rm') {   // focus goes on to the next widget in the place (or the one before, or its +)
      const l = listOf(def, name), i = l.drawn.findIndex((x) => x.key === key), nb = l.drawn[i + 1] || l.drawn[i - 1];
      ed.focus = nb ? name + '|' + nb.key : 'add:' + name;
      return removeW(def, name, key);
    }
  }

  GifOS.homeWidgets = { ready, rescan, deskReady, confirmed: () => confirmed, mount, refresh, unmount, minute, act, layoutSig, openApp, entries, catalog: () => Array.from(cat.values()), SIZES: SIZES.slice(), SYSTEM: Object.keys(SYSTEM), CSP: WIDGET_CSP,
    // edit mode's model, one step per change (the drag, the keys and the buttons end in these)
    edit: { on: () => (ed ? ed.id : null), enter, exit, move, step, remove: removeW, add: addW, resize, reset: (id) => { const d = lookDef(id || (ed && ed.id) || GifOS.homeView.current()); if (d) resetLook(d); }, undo, fitting, canTake, lookDef } };
})(typeof window !== 'undefined' ? window : globalThis);
