/*
 * desktop.js — The GifOS desktop.
 *
 * A persistent, local-first desktop: icons for every dropped file, folders,
 * drag to arrange (grid snap), drag into folders, resize icons, double-click
 * to run an executable GIF in a new tab. System chrome lives in the top bar:
 * the GifOS menu (About, whole-desktop backup/restore as ONE GIF, Empty Trash,
 * dev-only Reset), an Add button (file picker + New Folder — phones can't
 * drag-and-drop), and a storage pill (browser quota + persistent-storage).
 * Deletes are recoverable: they move to a system Trash folder.
 * All layout + bytes live in IndexedDB (GifOS.store).
 */
(function (root) {
  const GifOS = root.GifOS;
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  // Does this site offer a feature (GifOS.env.features: tv, library, corsProxy, store)? Only an explicit false is off.
  const offers = (name) => { const f = siteEnv().features; return !(f && f[name] === false); };
  const store = GifOS.store, gif = GifOS.gif;
  // People never see ".gif": it stays in the stored name (the OS needs it on download) but is hidden in every label.
  const dispName = (n) => String(n == null ? '' : n).replace(/\.gif$/i, '');
  const surface = document.getElementById('desktop');
  const crumbs = document.getElementById('crumbs');
  // Words on the Home Screen come from the desktop catalog (i18n/<locale>/desktop.json), loaded before the first paint.
  const dt = (key, params) => GifOS.i18n.t(key, params);

  const VERSION = root.GIFOS_VERSION || '0.6.0';
  const BUILD = Number(root.GIFOS_BUILD) || 0;   // this build's edge build number (build.js)
  const TRASH_ID = 'sys_trash';
  const REPO_URL = 'https://github.com/nwcnwc/gifos-app';
  // The GitHub new-issue link, pre-filled with where it was clicked from and
  // this build (GifOS.help.issueUrl is the one builder; every surface uses it).
  const issueUrl = (from) => (root.GifOS && GifOS.help && GifOS.help.issueUrl)
    ? GifOS.help.issueUrl({ from })
    : REPO_URL + '/issues/new';

  // Launchers whose GIF opens a trusted GifOS page instead of running in the
  // sandbox (runtime.js SYSTEM_PAGES). They wear a SYSTEM badge, and the value
  // here is the catalog key of the tooltip explaining what extra power that page holds.
  const SYSTEM_LAUNCHERS = {
    meet: 'desktop.sys.camMic',
    video: 'desktop.sys.camMic',
    broadcast: 'desktop.sys.camMic',
    appstore: 'desktop.sys.appstore',
    rooms: 'desktop.sys.rooms',
    monitor: 'desktop.sys.camMic',
    bodycam: 'desktop.sys.bodycam',
  };
  // A system launcher is what the Home Screen itself seeded as one (built in, with a system page), never a GIF's own
  // claim of a system appId: the one test the badge, the NEW pill and opening all read.
  const isSystemLauncher = (art) => !!(art && art.isDefault === true && art.system);
  const sysTip = (appId) => (Object.prototype.hasOwnProperty.call(SYSTEM_LAUNCHERS, appId) ? SYSTEM_LAUNCHERS[appId] : 'desktop.sys.camMic');

  let latestVersion = VERSION;      // version.json.latest (may be four-part) — the LIVE release everyone gets; `current` is only the three-part legacy pointer
  let edgeBuild = BUILD;            // version.json.edgeBuild — the LATEST edge build available
  let releaseBuilds = {};           // version.json.builds — release → edge build it was cut from
  let availableVersions = [VERSION];
  let versionChecked = false;       // version.json was read at least once: latestVersion is real, not the VERSION stand-in
  let changelog = null;             // from changelog.json (live), rendered in the Version panel
  const pinnedVersion = () => { try { return localStorage.getItem('gifos_pin'); } catch (e) { return null; } };
  // The site root is the UNRELEASED edge build; its GIFOS_VERSION is the sentinel
  // 'edge' (unnumbered). Releases are immutable /versions/<x>/ snapshots with a
  // real number. onSnapshot() ⇒ we booted a snapshot; runningEdge() ⇒ the root.
  const EDGE = 'edge';
  // The DOCUMENT BASE, not the address: a release Home Screen shows the clean
  // gifos.app/ address (index.html's loader), while archive-version.sh pins
  // its base to /versions/<x>/.
  const onSnapshot = () => { let b = ''; try { b = document.baseURI || ''; } catch (e) {} return /\/versions\/[^/]+\//.test(b) || location.pathname.indexOf('/versions/') !== -1; };
  const runningEdge = () => VERSION === EDGE || !onSnapshot();
  // WHO RUNS WHAT. Everybody should run the latest release. The edge build and
  // older releases are for people testing GifOS before a release, so they sit
  // in a collapsed "Advanced / testing" section of Settings → Updates, every
  // switch needs a confirm that states the risks, and while one is in effect the
  // header says so and offers "Back to current release". A pin does not expire.
  // A link never switches anyone (see the channel loader): ?edge opens the edge confirm, which asks the person to type
  // EDGE or the version; older releases are a list to pick from.
  const PIN_BANNER_SINCE = '0.9.23';   // older releases than this have no header indicator of their own
  // What this computer is switched to: EDGE, a pinned version, or null (latest).
  const attachedTo = () => {
    try { return localStorage.getItem('gifos_pin') || (localStorage.getItem('gifos_channel') === EDGE ? EDGE : null); } catch (e) { return null; }
  };
  // Compare dotted versions (>0 if a>b): the one rule, GifOS.update.cmpVer (js/gifos-update.js loads first).
  const cmpVer = (a, b) => GifOS.update.cmpVer(a, b);

  // Copy-paste onramp: paste into any AI, it learns the format then asks what
  // to build, and returns a single index.html you paste back to make an app.
  const AI_PROMPT = [
    'Build an app for GifOS (' + siteEnv().origin + ') and deliver it as a REAL, FINISHED .gif FILE I can download — not just code. A GifOS app is a genuine animated GIF with a tiny filesystem (the app) hidden inside; I will drop the file onto my GifOS Home Screen and it runs.',
    '',
    'APP RULES',
    '1. The entry point is index.html. Single-file is simplest, but multi-file is fully supported: app.js, style.css, assets/… referenced normally (<script src="app.js">, <link href="style.css">) all travel inside the GIF — just include them in the files dict when packing. The ONLY hard rule: nothing external at load time. No CDNs, frameworks, remote images, or web fonts — GifOS sandboxes apps and blocks all outside network access. Inline SVG and emoji are fine. (Live data IS possible at RUNTIME: declare the hosts under capabilities.network and call gifos.fetch(url) → { ok, status, json(), text(), arrayBuffer(), blob() }. Binary is fine — an image/tile/audio body comes back byte-exact, and URL.createObjectURL(await r.blob()) gives a blob: URL an <img> or <audio> can use. For a public site/API that sends no CORS headers, pass gifos.fetch(url, { proxy:true }) to route through the GifOS CORS proxy — no key, no config. The user sees and can revoke each declared host.)',
    '2. Persistence (localStorage/cookies/indexedDB are disabled — never use them):',
    "     const db = gifos.db('items');       // a named collection",
    '     await db.put({ id, ...fields });    // add or update; omit id to auto-assign one',
    '     await db.get(id); await db.getAll(); await db.delete(id);   // all async',
    '     db.subscribe(items => renderFrom(items));   // called immediately and on every change',
    '   Everything in gifos.db() persists inside the icon; keep all state there and render from subscribe().',
    '2b. VISIBILITY (what an invite shares) — privacy-first, so YOU MUST DECLARE IT or nothing syncs. Each collection names a default in the manifest under "data": { "<collection>": { "visibility": "<level>" } }. Three levels:',
    '     • "read-write" — guests see AND edit it (collaborative state: a shared board, chat messages, presence). THIS is what multiplayer needs; an undeclared collection does NOT sync.',
    '     • "read-only"  — guests see it, only the host writes (broadcast: a leader\'s cursor, a shared slideshow).',
    '     • "private"    — never leaves the owner\'s tab; each participant keeps their OWN copy (personal prefs, font size, a private library). This is the DEFAULT for any collection you don\'t list.',
    '   So: split personal state (prefs) into its own PRIVATE collection, and shared state into read-write/read-only ones — never mix them in one collection. The HOST is always the authority: enforcement is host-side, so a guest can be refused but never override. To flip one record at runtime (e.g. "make this item visible", or a leader toggling "only I lead" on a shared cursor), the host calls db.setVisibility(id, level) — owner-only; it is refused on a guest. Read a record\'s current level from its reserved _vis field.',
    '   HONESTY RULE for any in-app copy about saving: there is NO cloud and NO automatic cross-device sync. Data stays on THIS device only. It reaches other devices exactly two ways: live while people are connected through an invite link, or when someone sends their copy of the app. Never claim the app "syncs across your devices" or "backs up to the cloud". Never write "the file is the save" or "lives in the file" — those phrases mean nothing to a person. Say something true instead, like "Saved on this device. Close it, come back, it is still there."',
    '2c. MULTIPLAYER OPT-OUT: capabilities.multiplayer defaults to on. Set "multiplayer": false only when this app must not invite people or sync its state. Invite then hides, and inside a meeting other people watch the host screen instead of sharing the app. Leave the flag on, or omit it, for a normal shared app. The example manifest below keeps multiplayer on.',
    '3. Identity: const me = await gifos.me(); → { id, name, avatar }. avatar is null or { mime, hash, url } (url is a data URL; a GIF stays a GIF). gifos.onIdentity(cb) fires when the name or picture changes. gifos.setAvatar(dataUrl) asks first, the same sheet as setName. Stamp me.id/me.name on records so every player sees who did what.',
    '4. If window.gifos is undefined (opened outside GifOS), degrade gracefully to in-memory state. Mobile-friendly, dark theme (#0a0a0f) by default.',
    '4b. BACK BUTTON: the GifOS shell traps the phone\'s Back button, so a reflex press never closes your app — by default it is simply swallowed. Register gifos.onBack(() => { ... }) to make Back meaningful: close the topmost modal, back out one screen/level. Apps with internal navigation SHOULD register it.',
    '5. LIVE MEDIA IS OFF-LIMITS, by design: the sandbox blocks camera, microphone, screen capture, and WebRTC, so a video/voice/streaming app cannot work as a GifOS app — do not attempt one; if I ask for video chat, tell me GifOS already ships it (the Meeting icon on my Home Screen) — and that any app can be run INSIDE a Meeting, gaining shared audio/video/recording around it without the app touching the camera itself. Apps CAN bundle and display static media (images, GIFs, audio files) inside the GIF and store binary blobs (base64) in gifos.db — but keep hot collections lean: put big blobs (over ~100KB) in their OWN collection, fetched with db.get(), because subscribers re-download a whole collection on every change, and relay-fallback bandwidth is strictly throttled — bloated hot collections make an app slow for everyone.',
    '',
    'HOW TO DELIVER THE .gif (in order of preference)',
    'A. If you can run code and attach files: (1) get the animation — MY OWN GIF COMES FIRST: if I provided a GIF (or say I have one), use its bytes as the host file WHOLESALE. Do NOT redraw, re-encode, resize, crop, recolor, or "improve" it in any way — the pack function below splices the app into it without touching a single pixel of my animation. Only if I have no GIF: ask me what kind of cute animation I would like, then draw it with PIL to my description — 2 to 6 frames, 64x64, styled like a cute STICKER: a little character with a dark outline on a TRANSPARENT background (GifOS icons float on the wallpaper — no background tile), and make it MOVE (blink, bounce, sweep); use mode "P" with palette index 0 reserved for transparency and save with im.save("icon.gif", save_all=True, append_images=frames[1:], duration=120, loop=0, transparency=0, disposal=2). (2) Splice the app into the GIF (mine or the drawn one) with EXACTLY this function — the wbits=-15 raw deflate is required:',
    '     import json, zlib, base64',
    '     def pack_gifos(gif_bytes, files):',
    '         a = {"v": 1, "files": {p: base64.b64encode(v.encode() if isinstance(v, str) else v).decode() for p, v in files.items()}}',
    '         c = zlib.compressobj(9, zlib.DEFLATED, -15)',
    '         payload = b"\\x01" + c.compress(json.dumps(a).encode()) + c.flush()',
    '         block = b"\\x21\\xff\\x0bGIFOS1.0GOS"',
    '         for i in range(0, len(payload), 255):',
    '             block += bytes([len(payload[i:i+255])]) + payload[i:i+255]',
    '         block += b"\\x00"',
    '         end = len(gif_bytes) - (gif_bytes[-1] == 0x3B)',
    '         return gif_bytes[:end] + block + b"\\x3b"',
    '     # "data" declares collection visibility — REQUIRED for anything that should sync (see rule 2b); omit a collection to keep it private.',
    '     manifest = json.dumps({"gifos": "1.0", "appId": "my-app", "name": "My App", "shortName": "My App", "version": "1.0", "entry": "index.html", "capabilities": {"db": True, "multiplayer": True}, "data": {"items": {"visibility": "read-write"}}})',
    '     open("My App.gif", "wb").write(pack_gifos(open("icon.gif", "rb").read(), {"manifest.json": manifest, "index.html": HTML}))',
    '   Attach the resulting "My App.gif" for me to download. Remember: when the host GIF is mine, the result still looks and animates EXACTLY like my original everywhere — that is the point.',
    'B. If you cannot run code: reply with a complete single-file index.html in a ```html code block (the paste box takes one file; multi-file needs a .zip) and tell me to paste it into GifOS → ＋ Add → the app builder.',
    '',
    'SIGNING (optional, recommended when I plan to share the app): after delivering the .gif, mention that I can sign it at ' + siteEnv().origin + '/sign with my domain (publishes a key at https://mydomain/gifos.key or in a DNS TXT record _gifos.mydomain) or my email (my own PGP key via keys.openpgp.org — Ed25519 or RSA), so everyone who receives it sees "Signed by me" — and tampering is detected. Signing is done BY ME on that page, after the GIF is final. NEVER ask for my private key.',
    'IDENTITY (manifest "shortName" and "version"): set "shortName" to a compact label (≤ ~20 chars, e.g. "Chess" for "Chess Grandmaster") and "version" to a short string like "1.0" or "2.3". On the Home Screen the shortName becomes the tile\'s NAMEPLATE, taking the place of the filename entirely — a tidy tile shows the name you signed, not whatever the file was saved as — and the version rides the tile\'s "new" pill until the app is first used, then bows out. Both appear again in the app\'s runtime header. ALL OF THIS ONLY ONCE THE APP IS SIGNED: an unsigned GIF could claim any name, so GifOS never vouches for one, and its tile just shows the filename. Bump "version" whenever you ship a change.',
    '',
    'MODDING IS ENCOURAGED: if I hand you an EXISTING GifOS app .gif and ask for changes, do not rebuild from scratch — extract its files, apply my changes, and splice them back into the SAME GIF so its animation and my saved data survive. To extract (Python): find b"\\x21\\xff\\x0bGIFOS1.0GOS" in the bytes; after those 14 header bytes read length-prefixed sub-blocks until a zero byte; the joined payload (skipping its first flag byte) is raw-deflate JSON {"files": {path: base64}}. Cut that whole block out of the GIF, modify the files, keep every ".state/…" entry unchanged (my data), then run pack_gifos on the remaining bytes. Cut out any "GIFOSSIG" block the same way — a mod is a new work I can re-sign.',
    '',
    'First, ask me: "What app do you want to build? Or is there an existing GifOS app you want me to MOD — if so, just upload its .gif." — and in the same message ask whether I have a GIF of my own to use for its animation (if yes, use it UNCHANGED; if no, ask what kind of cute animation I would like you to draw; if I am modding, the app\'s own GIF already IS the animation — keep it).',
    'After I answer, deliver the finished .gif (path A or B) with one line of instructions: open ' + siteEnv().host + ', tap ＋ Add (or drag the file in), double-click the new icon.',
  ].join('\n');

  let items = [];                 // all desktop items (files + folders)
  const homeHook = {};            // filled in below: what another view of the Home Screen may use (GifOS.desktop.home)
  // Every icon this Home has is in its place (its app may still be on its way): an app sheet opened before that fills now.
  function laidOut() { homeHook.laid = true; if (homeHook.onLaid) { try { homeHook.onLaid(); } catch (e) { /* another view's sheet never breaks this one */ } } }
  let currentFolder = null;       // null = root, else folder id
  const blobUrls = new Map();     // fileId -> object URL (for gif thumbnails)
  let selectedId = null;
  // Folder navigation is the ONE place the desktop scroll may jump: each
  // container keeps its own scroll memory. A child must never inherit the
  // parent's position — entering a folder used to keep the root's scroll, so
  // a folder shorter than that scroll opened onto empty space (major user
  // confusion). First entry lands at the top; coming back restores where you
  // were. Every currentFolder change goes through here.
  const folderScroll = new Map(); // container id (null = root) -> scrollTop
  function navTo(folderId) {
    folderScroll.set(currentFolder, surface.scrollTop);
    currentFolder = folderId;
    selectedId = null;
    return Promise.resolve(render()).then(() => {
      surface.scrollTop = folderScroll.get(folderId) || 0;
      surface.scrollLeft = 0;
    });
  }

  // A pointer held down (a drag in flight): nothing may repaint the icons
  // under it. render() takes the icon nodes out and back (or builds new ones
  // when its caches were dropped); the dragged node loses its pointer capture,
  // never gets its pointerup, and the drop is lost (2026-10-05: e2e.js's
  // up-hole drop, under the badge pass's repaint and a cross-tab sync
  // repaint). render() itself, and the reload-and-repaint paths, wait for the
  // release through whenPointerFree().
  let pointerHeld = false;
  const afterRelease = [];        // repaints held back until the pointer lets go
  function pointerFreed() {
    pointerHeld = false;
    // After the icon's own pointerup handler has saved its drop.
    if (afterRelease.length) setTimeout(() => { if (!pointerHeld) afterRelease.splice(0).forEach((fn) => fn()); }, 60);
  }
  root.addEventListener('pointerdown', () => { pointerHeld = true; }, true);
  // A window that loses focus mid-press may never see the release, and a
  // release over a frame is the frame's event: the next move with no button
  // down says so.
  for (const ev of ['pointerup', 'pointercancel']) root.addEventListener(ev, pointerFreed, true);
  root.addEventListener('blur', (e) => { if (e.target === root) pointerFreed(); }, true); // the window's, not a field's
  root.addEventListener('pointermove', (e) => { if (pointerHeld && e.buttons === 0) pointerFreed(); }, true);
  function whenPointerFree(fn) {
    if (!pointerHeld) fn(); else if (afterRelease.indexOf(fn) < 0) afterRelease.push(fn);
  }
  // …and the user's last act. A seeded icon takes a cell (and, when the
  // Providers folder is missing, a Home Screen cell), so it lands only in a
  // quiet moment: no pointer down, and nothing pressed, dropped or scrolled
  // for SEED_QUIET_MS. A drop aimed at a free cell must find it still free,
  // and a tap on the up-hole must still go where it pointed (2026-10-05).
  const SEED_QUIET_MS = 1500;
  let lastActAt = 0;
  for (const ev of ['pointerdown', 'pointerup', 'keydown', 'wheel', 'dragover', 'drop']) root.addEventListener(ev, () => { lastActAt = Date.now(); }, true);
  function quietMoment() {
    return new Promise((resolve) => {
      const tick = () => {
        const wait = lastActAt + SEED_QUIET_MS - Date.now();
        if (pointerHeld) setTimeout(tick, 250); else if (wait > 0) setTimeout(tick, wait + 20); else resolve();
      };
      tick();
    });
  }
  // ---------- data ----------
  // Reload the item list, but keep the SAME object for any id that survives, so
  // live event closures (a drag in flight, a wired icon) go on seeing the same
  // object they captured — reassigning a fresh array would orphan them, and the
  // icon reconciler would then compare a node against a different object than
  // the handler mutated. New ids get their record; departed ids drop out.
  //
  // A load is a SNAPSHOT read, and a saveItem can land while it is in flight:
  // the snapshot then predates the save, and copying it over the item would
  // UNDO the save in memory (a drop in the up-hole put back in its folder,
  // 2026-10-05: the lazy store-default seed's load() raced the user's drop).
  // saveItem stamps each id it writes with a write sequence; an id written
  // after this load began keeps its in-memory record (present or new).
  let writeSeq = 0;
  const wroteAt = new Map();      // item id -> writeSeq of its last saveItem
  function load() {
    const since = writeSeq;
    return store.allItems().then((all) => {
      items = mergeLoaded(items, all, (id) => (wroteAt.get(id) || 0) > since);
    });
  }
  // Pure: the merge step of load(). `savedSince(id)` = a local save of that id
  // happened after the snapshot was asked for, so memory is newer than `all`.
  function mergeLoaded(cur, all, savedSince) {
    const byId = new Map(cur.map((i) => [i.id, i]));
    const seen = new Set();
    const out = all.map((rec) => {
      seen.add(rec.id);
      const c = byId.get(rec.id);
      if (!c) return rec;
      if (savedSince(rec.id)) return c;
      for (const k of Object.keys(c)) if (!(k in rec)) delete c[k];
      // Object.assign would invoke the __proto__ setter on a restored row
      // that carries that key; copy own keys by name instead.
      for (const k of Object.keys(rec)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; c[k] = rec[k]; }
      return c;
    });
    for (const c of cur) if (!seen.has(c.id) && savedSince(c.id)) out.push(c);
    return out;
  }
  // end mergeLoaded
  // Namespace suffix for links to sibling pages (run.html, boot.html): the
  // default desktop emits clean URLs; a booted computer image threads its
  // own database name through so apps and nested boots stay inside it.
  const nsParam = (key) => (store.dbName === 'gifos' ? '' : key + encodeURIComponent(store.dbName));
  // THE APP STORE IS ONE PAGE AT THE ROOT, /store, for every build: store.js
  // works out which build owns this Home Screen and hands the install back to
  // it through index.html's channel loader. A relative 'store.html' sent a
  // release Home Screen to /versions/<v>/store.html, the FROZEN store that
  // store.js warns about, and paid the host's 308 to the clean path first.
  const storeHref = () => '/store' + (nsParam('#db=') || '');

  function gridPosition(index) {
    const cols = Math.max(1, Math.floor((surface.clientWidth - 20) / GRID.pitch));
    return { x: GRID.origin + (index % cols) * GRID.pitch, y: GRID.origin + Math.floor(index / cols) * GRID.rowPitch };
  }

  // ---------- folders ARE GIFs ----------
  // Every folder owns a real animated folder GIF (its icon and its shareable
  // form). Day-to-day the children live as store rows for speed; Download
  // packs a self-contained BUNDLE — children (state folded in) inside the
  // folder's own GIF, recursively — and dropping a bundle unpacks it back.
  // Folders are all the one classic manila tan — no per-folder colours. The
  // treasure chest ('Stolen Apps') keeps its own gold, since it isn't a folder.
  const MANILA = [227, 197, 122];
  // …and the Providers rack keeps electric violet: it isn't storage, it's the
  // socket board the OS plugs abilities into (docs/providers.md).
  const FOLDER_ACCENTS = { 'Stolen Apps': [255, 200, 80], Providers: [123, 92, 255], Purchases: [255, 196, 57], Identity: [64, 196, 170] };
  function accentFor(name) {
    return FOLDER_ACCENTS[name] || MANILA;
  }
  async function makeFolderGif(name, accent, artId) {
    accent = accent || MANILA;
    const files = { 'manifest.json': JSON.stringify({ gifos: '1.0', type: 'folder', name }) };
    let preview = null;
    if (GifOS.icons) { try { preview = await GifOS.icons.renderApp(artId || 'folder', accent); } catch (e) { /* plain tile */ } }
    return gif.encode(files, { accent, preview });
  }
  async function createFolder(name, parent, x, y) {
    const fileId = store.uid('file');
    const bytes = await makeFolderGif(name);
    await store.putFile({ id: fileId, name: name + '.gif', bytes, kind: 'gif', isApp: false, mime: 'image/gif' });
    const it = { id: store.uid('item'), kind: 'folder', name, parent: parent || null, x, y, iconSize: 64, fileId };
    await saveItem(it, { at: { x, y } });
    return it;
  }

  // THE HOME DEFAULTS (gifos-install.js `defaults`, seed: true): every app a Home Screen comes with, each a signed
  // first-party store app. One rule brings them all, at the setup and on every later start (bringHome): the icon first,
  // in its place, then the app through the store's checks (the catalog record, the byte-exact sha256, this site's own
  // signature, the manifest's appId). An icon whose app is still on its way carries `arriving` (the slug) and says so;
  // it holds its cell and its future fileId, so it can be moved, filed away or deleted like any other. The file is the
  // site's own app: isDefault, its manifest's system page, and the catalog hash it came from (storeSha), so the store
  // sees it installed and a newer listing replaces it in place.
  const homeDefaults = () => ((GifOS.install && GifOS.install.defaults) || []).filter((d) => d && d.seed);
  const defaultFolders = () => { const n = new Set(); homeDefaults().forEach((d) => String(d.folder || '').split('/').forEach((x) => { if (x) n.add(x); })); return n; };
  function homeDefaultFile(base, got) {
    const m = got.manifest;
    base = Object.assign({}, base); delete base.size;   // a meta record's measured size is not the new bytes'
    return Object.assign(base, { bytes: got.bytes, kind: 'gif', isApp: true, appId: m.appId, accent: m.accent || got.app.accent || null,
      mime: 'image/gif', isDefault: true, system: typeof m.system === 'string' ? m.system : null, storeSha: got.app.sha256 || null });
  }
  // One default's file: the store's bytes, and on a themed computer its icon drawn by that computer's own pack
  // (themes/<computer>/icons.js) where the pack has this app. Only the picture beside the file changes, never the signed file.
  async function putHomeDefault(base, got) {
    const f = homeDefaultFile(base, got), pack = (GifOS.theme && GifOS.theme.pack) || 'aurora';
    await store.putFile(f);
    if (pack === 'aurora' || !GifOS.icons || !GifOS.icons.has(f.appId)) return;
    try { await store.putArt(Object.assign({}, f, { bytes: await gif.encode({}, { accent: f.accent, preview: await GifOS.icons.renderApp(f.appId, f.accent) }) })); } catch (e) { /* the app's own icon stands */ }
  }
  const layIcon = (d, parent, pos) => {
    const it = { id: store.uid('item'), kind: 'file', fileId: store.uid('file'), arriving: d.slug, name: d.name + '.gif', parent: parent || null, iconSize: 64 };
    // The stamp says "this Home was given this app": from now on, no icon means the person deleted it.
    return saveItem(it, pos ? { at: pos } : undefined).then(() => { try { localStorage.setItem(nsKey(GifOS.install.stampKey(d.slug)), 'done'); } catch (e) {} return it; });
  };
  // Where a default sits on the Home Screen itself: Welcome, Camera and My Media down the left; Meeting (the killer app)
  // alone in the top-right corner, Broadcast under it, the folders under that; Rooms left of Meeting, the care launchers
  // under Rooms; the App Store right below the Stolen Apps chest (user decision 2026-08-02: the store and the loot live
  // together). Every aim is saveItem's to resolve to a free cell.
  function homeSpot(d) {
    const rightX = GRID.origin + (Math.max(2, Math.floor((surface.clientWidth - 20) / GRID.pitch)) - 1) * GRID.pitch;
    const row = homeDefaults().filter((o) => o.at === d.at).findIndex((o) => o.slug === d.slug);
    if (d.at === 'right') return { x: rightX, y: GRID.origin + row * GRID.rowPitch };
    if (d.at === 'beside') return { x: rightX - GRID.pitch, y: GRID.origin + row * GRID.rowPitch };
    const chest = d.at === 'store' && items.find((i) => i.id === 'sys_stolen');
    if (chest) return { x: chest.x, y: chest.y + GRID.rowPitch };
    return { x: GRID.origin, y: GRID.origin + Math.max(0, row) * GRID.rowPitch };
  }
  // The folder a default belongs in ('IRL Games/Single Phone'), made if it is missing.
  async function homeFolder(d) {
    let parent = null;
    for (const name of String(d.folder || '').split('/').filter(Boolean)) {
      let f = items.find((it) => it.kind === 'folder' && it.name === name && (it.parent || null) === parent);
      if (!f) {
        const below = homeDefaults().filter((o) => o.at === 'right').length + Array.from(new Set(homeDefaults().filter((o) => o.folder).map((o) => o.folder.split('/')[0]))).indexOf(name);
        const at = parent ? { x: GRID.origin, y: GRID.origin + GRID.rowPitch } : { x: homeSpot({ at: 'right' }).x, y: GRID.origin + below * GRID.rowPitch };
        f = await createFolder(name, parent, at.x, at.y);
      }
      parent = f.id;
    }
    return parent;
  }

  // THE SETUP RECORD. Whether the Home Screen has been set up is a FACT this
  // code records, not something guessed from what the database holds. The
  // runtime writes into this database before the Home Screen has ever opened
  // — a meeting invite as the first visit quietly installs the Whisper
  // provider (Providers) or files a stolen app (Stolen Apps) — and "any rows
  // at all means a desktop" skipped the setup for good: that visitor's Home
  // Screen held three system folders and nothing else (2026-10-06). So the
  // setup writes gifos_desktop_seeded when it finishes, and only that record
  // (or an empty database, which always sets up — erase, or storage cleared
  // under a stale record) decides.
  // MIGRATION: a desktop set up before the record existed has none. The setup
  // is the only writer of isDefault files (and of icons whose app is still
  // arriving), so their presence is proof it ran; such a desktop gets the record and
  // is left alone. With no localStorage to remember in, rows mean a desktop.
  const SEEDED_KEY = 'gifos_desktop_seeded';
  async function desktopWasSetUp() {
    if (!items.length) return false;
    // A BOOTED IMAGE (boot.html, namespace gifos_vm_<fileId>) was hydrated
    // from a backup of a Home Screen that was set up. The backup's file index
    // carries no isDefault and the record lives under the HOST's key, so
    // without this the VM set itself up again on top of the image: every
    // folder twice (e2e-boot "booted desktop has the imaged icons").
    if (/^gifos_vm_/.test(store.dbName || '')) return true;
    try { if (localStorage.getItem(nsKey(SEEDED_KEY))) return true; } catch (e) { return true; }
    if (items.some((i) => i.arriving)) return true;
    const metas = await store.allFileMeta().catch(() => null);
    return !metas || metas.some((m) => m && m.isDefault === true);
  }
  function markSetUp() { try { localStorage.setItem(nsKey(SEEDED_KEY), '1'); } catch (e) {} }
  // ONE TAB SEEDS AT A TIME. Two Home tabs booting together on a new computer
  // both read an empty database and both set it up: every default folder and
  // app twice. Two tabs booting together after a deploy both ran the reseed
  // on their own boot-time snapshot. The setup and the reseed run under one
  // lock per database, and each re-reads the rows under it, so the second tab
  // sees what the first one wrote. Without Web Locks it runs as before.
  const underSeedLock = (fn) => (navigator.locks && navigator.locks.request)
    ? navigator.locks.request('gifos-seed:' + (store.dbName || 'gifos'), fn) : fn();
  function seedIfEmpty() {
    return underSeedLock(async () => { await load(); await seedIfEmptyLocked(); });
  }
  async function seedIfEmptyLocked() {
    if (await desktopWasSetUp()) { markSetUp(); return; }
    // THE WHOLE LAYOUT FIRST, one icon per default in its place, with no network: whatever happens to a download, the
    // Home Screen and its folders are complete from the first paint on (bringHome fills them).
    const defs = homeDefaults(), onHome = defs.filter((d) => !d.folder);
    for (const d of onHome) if (d.at !== 'store') await layIcon(d, null, homeSpot(d));
    const inside = new Map();   // folder id -> its next cell (0 belongs to the up-hole)
    for (const d of defs) {
      if (!d.folder) continue;
      const parent = await homeFolder(d), n = inside.get(parent) || 1;
      await layIcon(d, parent, gridPosition(n));
      inside.set(parent, n + 1);
    }
    // The chest before the store, which aims for the cell right below it.
    await ensureSystemItems(true);
    for (const d of onHome) if (d.at === 'store') await layIcon(d, null, homeSpot(d));
    await load();
    laidOut();
    markSetUp();
    try { localStorage.setItem(nsKey(HOME_CHECKED), String(Date.now())); } catch (e) {}   // every listing is read now: no index check today
    // The Home Screen's own apps, before the first paint. A link too slow for that (or none) paints with the icons that
    // are still arriving; the pass right after the paint brings the rest (arriveAll).
    let late = null;
    await Promise.race([Promise.all(onHome.map((d) => bringHome(d))), new Promise((r) => { late = setTimeout(r, GifOS.timings.HOME_SETUP_WAIT_MS); })]);
    clearTimeout(late);
  }

  // ---- exact seeded duplicates: merged into one ---------------------------------
  // A seeded default is ONE app per (appId, container). Two ways made a second:
  //  • an older build ran on this desktop after a newer one renamed a default
  //    (0.9.27.4 folded the Single Phone 'imposter-1p' twins into 'imposter'):
  //    the old build missed its '-1p' ids and seeded them again, and the next
  //    new boot turned those into a second 'imposter' beside the first;
  //  • two tabs set up a new computer at once (now under underSeedLock).
  // Run whenever the build moved. Only files the seed itself stamped (isDefault) are
  // merged, and only within one container: stolen, renamed, imported or
  // user-built copies are never touched, and a copy the user moved elsewhere is
  // theirs. The copy holding saved data is kept; when two hold data, both stay.
  async function appHoldsData(fileId) {
    let st;
    try { st = await store.getState(fileId); } catch (e) { return true; } // unreadable: never delete on doubt
    if (st && st.collections) {
      for (const c in st.collections) { const rows = st.collections[c] && st.collections[c].items; if (rows && Object.keys(rows).length) return true; }
    } else if (st && Object.keys(st).length) return true;
    if (store.assetBytes) { try { if (await store.assetBytes(fileId)) return true; } catch (e) { return true; } }
    return false;
  }
  async function mergeSeededDuplicates(seedNames) {
    const cellOrder = (p, q) => ((p.y || 0) - (q.y || 0)) || ((p.x || 0) - (q.x || 0));
    const drop = async (it) => {
      // A file shared by another icon stays; only this icon goes.
      if (it.fileId && items.some((o) => o !== it && o.fileId === it.fileId)) await store.deleteItem(it.id);
      else await purgeItem(it);
      items.splice(items.indexOf(it), 1);
    };
    let merged = 0;
    // 1. Seed FOLDERS doubled in one container (the two-tab setup): the stray's
    //    contents move into the kept copy, then the empty stray goes. Only a
    //    stray holding nothing but seeded apps and seed folders is merged.
    const files0 = await store.allFileMeta();
    const meta0 = {}; for (const f of files0) meta0[f.id] = f;
    const seededOnly = (folder) => items.every((c) => c.parent !== folder.id
      || (c.kind === 'folder' ? (seedNames.has(c.name) && seededOnly(c)) : !!c.arriving || !!(meta0[c.fileId] && meta0[c.fileId].isDefault === true)));
    for (let round = 0; round < 6; round++) {
      const groups = new Map();
      for (const it of items) {
        if (it.kind !== 'folder' || /^sys_/.test(it.id) || !seedNames.has(it.name)) continue;
        const k = it.name + '|' + (it.parent || '');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
      }
      let moved = false;
      for (const g of groups.values()) {
        if (g.length < 2) continue;
        const kids = (f) => items.filter((c) => c.parent === f.id).length;
        g.sort((p, q) => (kids(q) - kids(p)) || cellOrder(p, q));
        const keep = g[0];
        for (const stray of g.slice(1)) {
          if (!seededOnly(stray)) continue;
          for (const c of items.filter((x) => x.parent === stray.id)) await saveItem(c, { into: keep.id });
          await drop(stray);
          merged++; moved = true;
        }
      }
      if (!moved) break;   // a merge can double a SUBfolder in the kept copy: go round again
    }
    // 2. Seeded APPS doubled in one container.
    const files = await store.allFileMeta();
    const meta = {}; for (const f of files) meta[f.id] = f;
    const apps = new Map();
    for (const it of items) {
      const f = it.kind === 'file' && it.fileId ? meta[it.fileId] : null;
      if (!f || !f.isApp || !f.appId || f.isDefault !== true) continue;
      const d = GifOS.install && GifOS.install.homeDefault(f.appId);   // a copy still under a retired id is the same app
      const k = (d ? d.appId : f.appId) + '|' + (it.parent || '');
      if (!apps.has(k)) apps.set(k, []);
      apps.get(k).push(it);
    }
    for (const g of apps.values()) {
      if (g.length < 2) continue;
      g.sort(cellOrder);
      const held = [];
      for (const it of g) if (await appHoldsData(it.fileId)) held.push(it);
      const keep = held.length ? held : [g[0]];
      for (const it of g) if (keep.indexOf(it) < 0) { await drop(it); merged++; }
    }
    if (merged) console.info('[gifos] merged ' + merged + ' duplicate default icon(s)');
    return merged;
  }

  // A DEFAULT THE PERSON DELETED STAYS DELETED, on a Home an older page kept too. Until 0.9.28.130 the page built its
  // default apps itself and put every missing one back when the build moved, so on a Home last set up by a build that
  // built an app, no copy of it now means it was deleted since. It is stamped, and bringHome leaves it alone. `was` is
  // that Home's last build ("<version>:<build>", gifos_reseed_build); a default that build did not have is simply new.
  async function noteDeletedDefaults(was) {
    const build = Number(String(was || '').split(':')[1]) || 0;
    if (!build) return 0;
    const metas = await store.allFileMeta(), held = new Set(items.map((i) => i.fileId));
    let n = 0;
    for (const d of homeDefaults()) {
      const key = nsKey(GifOS.install.stampKey(d.slug));
      if (d.builtSince == null || build < d.builtSince || localStorage.getItem(key)) continue;
      if (items.some((i) => i.arriving === d.slug) || homeCopies(d, metas).some((f) => held.has(f.id))) continue;
      localStorage.setItem(key, 'done'); n++;
    }
    return n;
  }

  // One-shot layout migration (2026-08-03, Nathan): Broadcast slots DIRECTLY
  // BELOW Meeting. A desktop that predates the slot (or whose reseed
  // auto-placed Broadcast wherever a cell was free) opens it by shifting
  // everything in Meeting's column at/below that row down one row. Best
  // effort and respectful: if either icon left the root (the user filed it
  // away), nothing moves; the flag still sets so we never fight the user.
  async function placeBroadcastBelowMeeting() {
    const key = 'gifos_mig_bc_slot' + (store.dbName === 'gifos' ? '' : '::' + store.dbName);
    try { if (localStorage.getItem(key)) return 0; } catch (e) {}
    const done = () => { try { localStorage.setItem(key, '1'); } catch (e) {} };
    const files = await store.allFileMeta();
    const rootApp = (match) => {
      for (const it of items) {
        if (it.kind !== 'file' || it.parent) continue;
        const fl = files.find((x) => x.id === it.fileId);
        if (fl && fl.isApp && fl.isDefault && match(fl.appId)) return it;
      }
      return null;
    };
    const meet = rootApp((id) => id === 'meet' || id === 'video');
    const bc = rootApp((id) => id === 'broadcast');
    if (!meet || !bc) { done(); return 0; }
    const tx = meet.x, ty = (meet.y || 0) + GRID.rowPitch;
    if (bc.x === tx && bc.y === ty) { done(); return 0; }
    // Open the slot: Meeting's column at/below it moves down one row,
    // bottom-first so no two icons ever share a cell mid-shift.
    const col = cellOf(tx, 0).col;
    const movers = items
      .filter((it) => !it.parent && it.id !== bc.id && cellOf(it.x, 0).col === col && (it.y || 0) >= ty)
      .sort((p, q) => (q.y || 0) - (p.y || 0));
    for (const it of movers) { it.y = (it.y || 0) + GRID.rowPitch; await saveItem(it, { keepCell: true }); }
    await saveItem(bc, { at: { x: tx, y: ty } });
    done();
    return movers.length + 1;
  }

  // One-shot layout migration (2026-11-26, Nathan): Rooms sits DIRECTLY LEFT of Meeting. A desktop that gets Rooms by
  // a reseed has it wherever a cell was free; it moves into the cell left of Meeting, and whatever stood there takes
  // Rooms' old cell (a swap: nothing else moves). If either icon left the root, nothing moves; the flag still sets so we
  // never fight the user. (The Home Screen's layout gets its proper clean-up later.)
  async function placeRoomsLeftOfMeeting() {
    const key = 'gifos_mig_rooms_slot' + (store.dbName === 'gifos' ? '' : '::' + store.dbName);
    try { if (localStorage.getItem(key)) return 0; } catch (e) {}
    const done = () => { try { localStorage.setItem(key, '1'); } catch (e) {} };
    const files = await store.allFileMeta();
    const rootApp = (match) => {
      for (const it of items) {
        if (it.kind !== 'file' || it.parent) continue;
        const fl = files.find((x) => x.id === it.fileId);
        if (fl && fl.isApp && fl.isDefault && match(fl.appId)) return it;
      }
      return null;
    };
    const meet = rootApp((id) => id === 'meet' || id === 'video');
    const rooms = rootApp((id) => id === 'rooms');
    if (!meet || !rooms) { done(); return 0; }
    const mc = cellOf(meet.x, meet.y);
    if (mc.col < 1) { done(); return 0; }   // Meeting in the first column: there is no cell to its left
    const tx = (meet.x || GRID.origin) - GRID.pitch, ty = meet.y || GRID.origin, tc = cellOf(tx, ty);
    const rc = cellOf(rooms.x, rooms.y);
    if (rc.col === tc.col && rc.row === tc.row) { done(); return 0; }
    const there = items.find((it) => !it.parent && it.id !== rooms.id && cellOf(it.x, it.y).col === tc.col && cellOf(it.x, it.y).row === tc.row);
    const was = { x: rooms.x, y: rooms.y };
    rooms.x = tx; rooms.y = ty;
    if (there) { there.x = was.x; there.y = was.y; await saveItem(there, { keepCell: true }); }
    await saveItem(rooms, { keepCell: true });
    done();
    return there ? 2 : 1;
  }

  // One-shot layout migration: Camera slots DIRECTLY BELOW Welcome, scooching
  // that column down one row (My Media, Stolen Apps, Store, Providers, Trash
  // on a stock left column). If Welcome or Camera left the root, nothing
  // moves; the flag still sets so we never fight the user. My Media already
  // in another column is left there — we don't teleport it.
  async function placeCameraBetweenWelcomeAndMyMedia() {
    const key = 'gifos_mig_camera_slot' + (store.dbName === 'gifos' ? '' : '::' + store.dbName);
    try { if (localStorage.getItem(key)) return 0; } catch (e) {}
    const done = () => { try { localStorage.setItem(key, '1'); } catch (e) {} };
    const files = await store.allFileMeta();
    const rootApp = (match) => {
      for (const it of items) {
        if (it.kind !== 'file' || it.parent) continue;
        const fl = files.find((x) => x.id === it.fileId);
        if (fl && fl.isApp && fl.isDefault && match(fl.appId)) return it;
      }
      return null;
    };
    const welcome = rootApp((id) => id === 'welcome');
    const camera = rootApp((id) => id === 'camera');
    if (!welcome || !camera) { done(); return 0; }
    const tx = welcome.x, ty = (welcome.y || 0) + GRID.rowPitch;
    if (camera.x === tx && camera.y === ty) { done(); return 0; }
    const col = cellOf(tx, 0).col;
    const movers = items
      .filter((it) => !it.parent && it.id !== camera.id && cellOf(it.x, 0).col === col && (it.y || 0) >= ty)
      .sort((p, q) => (q.y || 0) - (p.y || 0));
    for (const it of movers) { it.y = (it.y || 0) + GRID.rowPitch; await saveItem(it, { keepCell: true }); }
    await saveItem(camera, { at: { x: tx, y: ty } });
    done();
    return movers.length + 1;
  }

  // The Home's upkeep when the BUILD MOVED under this desktop — two triggers, one mechanism:
  //  • gifos_reseed — set by every EXPLICIT build move (pin / release / edge /
  //    erase), consumed here on the next boot.
  //  • gifos_reseed_build — the build identity ("<version>:<build>") that last
  //    kept this desktop; a SILENT same-channel deploy shows as a mismatch.
  // It notes the defaults deleted under an older build, merges doubled ones, runs the one-shot layout moves and redraws the
  // system folders' art. The default apps themselves are store apps: their updates come from the store (bringHome).
  // A missing stamp writes itself: a fresh desktop was just set up by THIS build. Best-effort: it never blocks boot.
  // ---- Purchases: what you bought, as FILES (docs/payments.md) ---------------
  // The broker (run.html) mints a receipt GIF at purchase and queues its
  // fileId under gifos_pay_pending — PLACEMENT happens here and only here,
  // because saveItem is the one place an item may be written. The folder is
  // LAZY: it exists only once something was bought, so the many users who
  // never buy anything don't carry an empty system folder.
  const PAY_PENDING = 'gifos_pay_pending';
  async function ensurePurchasesFolder() {
    let f = items.find((i) => i.id === 'sys_purchases');
    if (f) return f;
    // Between Providers and the Trash (user decision 2026-08-26): aim for the
    // cell right under Providers; saveItem resolves a collision (usually the
    // Trash) to the next free cell, so it lands as close as the desktop allows.
    const prov = items.find((i) => i.id === 'sys_providers');
    const at = prov ? { x: prov.x, y: prov.y + GRID.rowPitch } : { x: GRID.origin, y: GRID.origin + 3 * GRID.pitch };
    f = { id: 'sys_purchases', kind: 'folder', name: 'Purchases', parent: null, x: at.x, y: at.y, iconSize: 64 };
    await saveItem(f, { at });
    await load();
    f = items.find((i) => i.id === 'sys_purchases') || f;
    if (!f.fileId) {
      try {
        const fileId = store.uid('file');
        const bytes = await makeFolderGif('Purchases', FOLDER_ACCENTS.Purchases, 'folder');
        await store.putFile({ id: fileId, name: 'Purchases.gif', bytes, kind: 'gif', isApp: false, mime: 'image/gif' });
        f.fileId = fileId;
        await saveItem(f);                         // same cell — only the art
        await load();
      } catch (e) { /* falls back to the folder glyph */ }
    }
    return f;
  }
  let drainingReceipts = false;
  async function drainPendingReceipts() {
    let q = [];
    try { q = JSON.parse(localStorage.getItem(PAY_PENDING) || '[]') || []; } catch (e) {}
    if (!q.length || drainingReceipts) return;
    drainingReceipts = true;
    try {
      const folder = await ensurePurchasesFolder();
      for (const fileId of q) {
        let file = null; try { file = await store.getFile(fileId); } catch (e) {}
        if (!file) continue;                                   // minted, then erased
        if (items.find((i) => i.fileId === fileId)) continue;  // already placed
        await saveItem({ id: store.uid('item'), kind: 'file', fileId, name: file.name || 'Receipt.gif', iconSize: 64 }, { into: folder.id });
      }
      // Only what THIS pass placed leaves the queue: the purchase tab may have
      // appended another receipt while the awaits above were pending.
      let left = []; try { left = (JSON.parse(localStorage.getItem(PAY_PENDING) || '[]') || []).filter((id) => q.indexOf(id) < 0); } catch (e) {}
      if (left.length) localStorage.setItem(PAY_PENDING, JSON.stringify(left)); else localStorage.removeItem(PAY_PENDING);
      await load(); render();
    } finally { drainingReceipts = false; }
  }
  // The purchase usually happens in ANOTHER tab (the running app), so boot
  // alone would miss it until the next reload: the storage event fires here
  // the moment the broker queues, and visibility catches the tab-switch back.
  window.addEventListener('storage', (e) => { if (e.key === PAY_PENDING && e.newValue) drainPendingReceipts(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) drainPendingReceipts(); });

  // ---- Identity: "Me & My Contacts" (was "My identity") is a GIF (js/gifos-identity.js) ----------------
  // The identity's own code keeps the file current in the store; the Home
  // Screen is the only placer: an Identity folder beside Purchases, the GIF in
  // it. Both are put back if they are missing or in the Trash: a person's
  // private rooms must be hard to lose by accident.
  const IDENTITY_FOLDER = 'sys_identity', IDENTITY_ITEM = 'sys_identity_me';
  const isIdentityFile = (f) => !!f && f.kind === 'gif' && f.appId === 'gifos-identity';
  const isIdentityItem = (it) => !!it && (it.id === IDENTITY_FOLDER || it.id === IDENTITY_ITEM);
  let placingIdentity = false;
  async function ensureIdentity() {
    const ID = GifOS.identity;
    if (!ID || placingIdentity) return;
    placingIdentity = true;
    try {
      if (!(await ID.sync().catch(() => false))) return;
      let file = null; try { file = await store.getFile(ID.FILE_ID); } catch (e) {}
      if (!file) return;
      let changed = false;
      let f = items.find((i) => i.id === IDENTITY_FOLDER);
      if (!f) {
        // Beside Providers (the next column): the left column is full on a new Home Screen, and under it is off a small one.
        const near = items.find((i) => i.id === 'sys_providers');
        const at = near ? { x: near.x + GRID.pitch, y: near.y } : { x: GRID.origin + GRID.pitch, y: GRID.origin };
        f = { id: IDENTITY_FOLDER, kind: 'folder', name: 'Identity', parent: null, x: at.x, y: at.y, iconSize: 64 };
        await saveItem(f, { at });
        await load();
        f = items.find((i) => i.id === IDENTITY_FOLDER) || f;
        changed = true;
      } else if (f.parent === TRASH_ID) {
        await saveItem(f, { into: null }); await load(); f = items.find((i) => i.id === IDENTITY_FOLDER) || f; changed = true;
      }
      if (!f.fileId) {
        try {
          const fileId = store.uid('file');
          const bytes = await makeFolderGif('Identity', FOLDER_ACCENTS.Identity, 'folder');
          await store.putFile({ id: fileId, name: 'Identity.gif', bytes, kind: 'gif', isApp: false, mime: 'image/gif' });
          f.fileId = fileId;
          await saveItem(f);                         // same cell — only the art
          await load(); changed = true;
        } catch (e) { /* falls back to the folder glyph */ }
      }
      const it = items.find((i) => i.id === IDENTITY_ITEM);
      if (!it) { await saveItem({ id: IDENTITY_ITEM, kind: 'file', fileId: ID.FILE_ID, name: 'Me & My Contacts', iconSize: 64 }, { into: IDENTITY_FOLDER }); changed = true; }
      else if (it.name !== 'Me & My Contacts') { it.name = 'Me & My Contacts'; await saveItem(it); changed = true; }   // the file was called "My identity" before
      if (it && it.parent === TRASH_ID) { await saveItem(it, { into: IDENTITY_FOLDER }); changed = true; }
      // An older file this browser can no longer open by itself (identity.js putAside): kept beside the present one.
      for (const k of ID.status().kept || []) {
        if (items.some((i) => i.fileId === k.id) || !(await store.getFile(k.id).catch(() => null))) continue;
        await saveItem({ id: 'sys_' + k.id, kind: 'file', fileId: k.id, name: 'Me & My Contacts (older)', iconSize: 64 }, { into: IDENTITY_FOLDER }); changed = true;
      }
      if (changed) { await load(); render(); }
    } finally { placingIdentity = false; }
  }
  window.addEventListener('storage', (e) => { if (e.key === 'gifos_identity' && e.newValue) ensureIdentity(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ensureIdentity(); });

  // A system folder's art is BAKED into a GIF when the folder is first created,
  // and it is only ever given art `if (!it.fileId)`. That is right for a user's
  // own folders and wrong for ours: when OUR drawing improves, every computer
  // that already has the folder keeps the old picture forever, with no way to
  // ask for the new one short of deleting a system folder.
  //
  // Which is not hypothetical — the Providers folder shipped before its art
  // existed, so it baked the LETTERED FALLBACK ("P", the first letter of the
  // subject name) into a GIF on every desktop that has one, and no update
  // would ever have replaced it.
  //
  // Re-baked on the same trigger as the default apps (the build moved under
  // this desktop) and in place, so the icon keeps its cell and its name and
  // only the picture changes. store.putFile forgets the cached art for that
  // fileId, so the repaint is automatic.
  async function refreshSystemFolderArt() {
    if (!GifOS.icons) return 0;
    let n = 0;
    for (const [id, name, subject] of [['sys_stolen', 'Stolen Apps', 'chest'], ['sys_providers', 'Providers', 'plug']]) {
      const it = items.find((i) => i.id === id);
      if (!it || !it.fileId) continue;          // absent or bare — ensureSystemItems draws it fresh
      const f = await store.getFile(it.fileId).catch(() => null);
      if (!f) continue;
      try {
        const bytes = await makeFolderGif(name, FOLDER_ACCENTS[name], subject);
        await store.putFile(Object.assign({}, f, { bytes }));
        n++;
      } catch (e) { /* keep the picture we already have */ }
    }
    return n;
  }

  function reseedDefaultsIfNeeded() { return underSeedLock(reseedDefaultsLocked); }
  async function reseedDefaultsLocked() {
    const stamp = (root.GIFOS_VERSION || 'edge') + ':' + (Number(root.GIFOS_BUILD) || 0);
    let flagged = false, stored = null;
    try {
      flagged = localStorage.getItem(nsKey('gifos_reseed')) === '1';
      stored = localStorage.getItem(nsKey('gifos_reseed_build'));
      if (!stored) localStorage.setItem(nsKey('gifos_reseed_build'), stamp);   // a first boot seeds fresh: nothing to refresh
    } catch (e) {}
    if (!flagged && !(stored && stored !== stamp)) return;
    // The stamp and the flag are settled only once the refresh has finished, so
    // a refresh that fails is tried again on the next boot, not marked done.
    const settle = () => { try { localStorage.removeItem(nsKey('gifos_reseed')); localStorage.setItem(nsKey('gifos_reseed_build'), stamp); } catch (e) {} };
    try {
      await load(); // another tab may have reseeded while this one waited for the lock
      try { localStorage.removeItem(nsKey(HOME_CHECKED)); } catch (e) {}   // another build ran here: ask the store again (it may have rewritten its own copies)
      const noted = await noteDeletedDefaults(stored);
      const merged = await mergeSeededDuplicates(defaultFolders());
      const moved = await placeBroadcastBelowMeeting();
      const cam = await placeCameraBetweenWelcomeAndMyMedia();
      const rooms = await placeRoomsLeftOfMeeting();
      const redrawn = await refreshSystemFolderArt();
      if (noted || merged || moved || cam || rooms || redrawn) await load();
      settle();
    } catch (e) { try { console.warn('[gifos] the upkeep after an update failed; it is tried again on the next start', e); } catch (e2) {} }   // never block boot
  }

  // System items exist on every desktop, including old ones from before they
  // shipped. 'sys_stolen' is shared with the runtime (run.html), which files
  // stolen apps into it — and creates it itself if a steal happens first.
  async function ensureSystemItems(fresh) {
    const sysSpot = { x: GRID.origin, y: GRID.origin + 3 * GRID.pitch };
    // FRESH SEED (the setup, seedIfEmptyLocked): the left column is
    // laid out deterministically — Welcome / Camera / My Media / Stolen Apps /
    // App Store / Providers / Trash — so the store sits RIGHT BELOW the chest
    // (homeSpot; the
    // store's own aim is chest+1 = row 4, which is why Providers takes row 5).
    // Existing desktops keep their arrangement: the aims below only apply to
    // items that do not exist yet, and saveItem still resolves every aim to a
    // free cell. Camera is scooched under Welcome by placeCameraBetweenWelcomeAndMyMedia.
    const rowAt = (r) => ({ x: GRID.origin, y: GRID.origin + r * GRID.rowPitch });
    if (!items.find((i) => i.id === TRASH_ID)) {
      const at = fresh ? rowAt(6) : sysSpot;
      await saveItem({ id: TRASH_ID, kind: 'folder', name: 'Trash', parent: null,
        x: at.x, y: at.y, iconSize: 64 }, { at });
      await load();
    }
    let stolen = items.find((i) => i.id === 'sys_stolen');
    if (!stolen) {
      const at = fresh ? rowAt(3) : sysSpot;
      stolen = { id: 'sys_stolen', kind: 'folder', name: 'Stolen Apps', parent: null,
        x: at.x, y: at.y, iconSize: 64 };
      await saveItem(stolen, { at });
      await load();
      stolen = items.find((i) => i.id === 'sys_stolen') || stolen;
    }
    // The loot deserves a treasure chest. Also retrofits folders created bare
    // (by the runtime mid-steal, or by earlier versions of this code).
    if (!stolen.fileId) {
      try {
        const fileId = store.uid('file');
        const bytes = await makeFolderGif('Stolen Apps', FOLDER_ACCENTS['Stolen Apps'], 'chest');
        await store.putFile({ id: fileId, name: 'Stolen Apps.gif', bytes, kind: 'gif', isApp: false, mime: 'image/gif' });
        stolen.fileId = fileId;
        await saveItem(stolen);                    // same cell — only the art changed
        await load();
      } catch (e) { /* falls back to the 📁 glyph */ }
    }
    // 'sys_providers' — where Provider apps LIVE to be recognized
    // (docs/providers.md). The runtime broker and the Settings picker only
    // honour direct children of this folder; anywhere else a provider icon
    // wears the red ✕. Fresh seed: row 5 of the left system column (right
    // under the App Store, which itself aims for the cell under the chest).
    let providers = items.find((i) => i.id === 'sys_providers');
    if (!providers) {
      const at = fresh ? rowAt(5) : sysSpot;
      providers = { id: 'sys_providers', kind: 'folder', name: 'Providers', parent: null,
        x: at.x, y: at.y, iconSize: 64 };
      await saveItem(providers, { at });
      await load();
      providers = items.find((i) => i.id === 'sys_providers') || providers;
    }
    if (!providers.fileId) {
      try {
        const fileId = store.uid('file');
        const bytes = await makeFolderGif('Providers', FOLDER_ACCENTS.Providers, 'plug');
        await store.putFile({ id: fileId, name: 'Providers.gif', bytes, kind: 'gif', isApp: false, mime: 'image/gif' });
        providers.fileId = fileId;
        await saveItem(providers);                 // same cell — only the art changed
        await load();
      } catch (e) { /* falls back to the 📁 glyph */ }
    }
  }

  // ---------- rendering ----------
  // THE ICON'S PICTURE, AND NOTHING ELSE.
  //
  // An app is a GIF with a whole filesystem inside it and can run to hundreds of
  // megabytes, of which the icon shows only the animation — usually a 32px
  // sticker of a few kilobytes. Handing the whole file to an <img> copies every
  // one of those megabytes into a Blob and then decodes past them, once per app
  // on screen, which is most of what a Home Screen full of apps costs to paint.
  //
  // So the picture is built from the animation ALONE — normally the ornament
  // that putFile cut when the file was written, handed in by render(). The
  // strip here is the BACKSTOP for the paths that have no ornament (a page
  // without the codec, a file mid-migration): it is idempotent, so an ornament
  // passes straight through, and it makes the invariant absolute rather than
  // conventional — nothing with an app inside it ever reaches an <img>.
  //
  // Either way it removes the GifOS Application Extension whole, which every
  // GIF decoder was skipping anyway, leaving every pixel byte identical — same
  // frames, same palette, same timing. Nothing about how the icon LOOKS changes.
  //
  // This is a DISPLAY-LEVEL change and must stay one. These bytes are not the
  // app: they do not decode, they hold no manifest, no saved state, no
  // signature, and their hash is not the app's hash. Every other path —
  // run, install, export, share, sign, verify, back up, putFile — reads the
  // original bytes from the store and must continue to. That is why the strip
  // lives HERE, at the one function whose output is an <img> src, and not in
  // getFile or anywhere near the store.
  function blobUrlFor(fileId, bytes) {
    if (blobUrls.has(fileId)) return blobUrls.get(fileId);
    let art = bytes;
    // Never let a picture optimisation cost us a picture: on anything
    // unexpected stripForDisplay returns the original, and if it throws we
    // still show the file exactly as it is.
    try { if (GifOS.gif && GifOS.gif.stripForDisplay) art = GifOS.gif.stripForDisplay(bytes); }
    catch (e) { art = bytes; }
    const url = URL.createObjectURL(new Blob([art], { type: 'image/gif' }));
    blobUrls.set(fileId, url);
    return url;
  }

  // A repaint used to re-read every icon's bytes from IndexedDB and rebuild
  // every DOM node — O(icons) DB round-trips on every selection, drag or folder
  // hop. Two caches make a repaint cost only what actually changed:
  //   fileCache — the file record per fileId, so bytes are read once, not per paint
  //   iconCache — the built <div.icon> per item, reused while its look is unchanged
  const fileCache = new Map(); // fileId -> file record (null when missing)
  const iconCache = new Map(); // itemId -> { el, key, fileId }
  function getFileCached(fileId) {
    if (!fileId) return Promise.resolve(null);
    if (fileCache.has(fileId)) return Promise.resolve(fileCache.get(fileId));
    return store.getFile(fileId).then((f) => { const v = f || null; fileCache.set(fileId, v); return v; });
  }
  // The ORNAMENT per fileId: the animation alone, with no app inside it. Read
  // from the '::art' sibling database, where putFile cut it when the file was
  // written — so the common path never deserialises an app to paint its icon.
  //
  // A file written before ornaments existed has none; rather than make that a
  // permanent slow path, cut it here on first sight and store it, so a desktop
  // migrates itself one icon at a time. `srcLen` catches an ornament left
  // behind by bytes that changed without going through putFile.
  // The READ is what is kept, not its answer: forgetFile drops a read still on
  // its way too, so one that began before a write cannot put "none" back after.
  const artCache = new Map(); // fileId -> promise of the ornament record (or null)
  function getArtCached(fileId) {
    if (!fileId) return Promise.resolve(null);
    if (!artCache.has(fileId)) {
      artCache.set(fileId, Promise.resolve(store.getArt ? store.getArt(fileId) : null)
        .then((rec) => ((rec && rec.art) ? rec : null), () => null));
    }
    return artCache.get(fileId);
  }

  // ---------- decorations: everything an icon wears that costs a read --------
  //
  // The shield, the nameplate, the Provider ✕, the NEW tag and the MIRROR
  // band all answer questions that can only be settled by reading the app —
  // and reading an app means pulling hundreds of megabytes out of IndexedDB and
  // inflating its filesystem. Doing that before the first icon appears is what
  // made a return visit take 4.7 seconds to show a desktop that was otherwise
  // ready at 183 ms.
  //
  // So they are learned AFTER the paint, one tile at a time, yielding between
  // each, and the expensive half (signature + manifest) is written back into
  // the ornament so it is learned once per computer rather than once per tab.
  // `decor` is what render() reads; an absent entry means "not learned yet",
  // which paints a plain, correct icon.
  const decor = new Map();   // fileId -> { fresh, mirror, meta, signed, sigId }
  let decorTimer = null, decorQueue = null, decorRunning = false;
  function scheduleDecorate(visible) {
    decorQueue = visible;
    if (decorTimer || decorRunning) return;
    decorTimer = setTimeout(() => {
      decorTimer = null;
      const q = decorQueue; decorQueue = null;
      if (q) decorate(q);
    }, 0);
  }
  function factsInto(d, facts) {
    d.signed = !!facts.signed;
    d.sigId = facts.sigId || '';
    const rich = facts.shortName || facts.version || (facts.provides && facts.provides.length);
    d.meta = rich ? { signed: !!facts.signed, shortName: facts.shortName || '',
                      version: facts.version || '', provides: facts.provides || [],
                      networky: !!facts.networky } : null;
  }
  async function decorate(visible) {
    const seq = renderSeq;
    decorRunning = true;
    let changed = false;
    const idle = () => new Promise((r) => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => r(), { timeout: 300 });
      else setTimeout(r, 0);
    });
    try {
      for (const it of visible) {
        const fileId = it.fileId;
        if (!fileId) continue;
        await idle();
        if (renderSeq !== seq) return;          // the view moved on; its own pass will run
        let rec = await getArtCached(fileId);
        // A file written before ornaments existed. Cut one now — this is the
        // ONE place the slow path still happens, and it happens once, here,
        // where nothing is waiting on it.
        if (!rec) {
          const f = await Promise.resolve(store.getFile(fileId)).catch(() => null);
          if (!f || f.kind !== 'gif' || !f.bytes) continue;
          await Promise.resolve(store.putArt(f)).catch(() => {});
          artCache.delete(fileId);
          rec = await getArtCached(fileId);
          changed = true;
        }
        if (!rec) continue;
        const d = Object.assign({}, decor.get(fileId) || {});
        if (rec.isApp && rec.kind === 'gif') {
          if (rec.facts && rec.factsFor === rec.srcLen) {
            if (!d.factsDone) { factsInto(d, rec.facts); d.factsDone = true; changed = true; }
          } else {
            // Learn them once. store.getFile rather than getFileCached: holding
            // the whole app in the paint cache afterwards is the very cost this
            // is here to avoid.
            const f = await Promise.resolve(store.getFile(fileId)).catch(() => null);
            if (f && f.bytes) {
              const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
              const sig = GifOS.sign ? GifOS.sign.readSig(bytes) : null;
              const m = await getAppMeta(fileId, bytes).catch(() => null);
              const facts = { signed: !!sig, sigId: sig ? sig.id : '',
                              shortName: m ? m.shortName : '', version: m ? m.version : '',
                              // a seeded app that serves a data role is the OS's own provider, recognised where it sits
                              provides: m ? (f.isDefault === true ? m.provides.filter((r) => r.indexOf('data:') !== 0) : m.provides) : [], networky: m ? m.networky : false };
              await Promise.resolve(store.putArtFacts(fileId, facts, rec.srcLen)).catch(() => {});
              rec.facts = facts; rec.factsFor = rec.srcLen;
              factsInto(d, facts); d.factsDone = true; changed = true;
            }
          }
        }
        // The NEW tag and the MIRROR band are about SAVED STATE, not bytes, so
        // they are cheap — but they are still not worth withholding a desktop
        // for, and they can change under us, so they are re-read per pass.
        if (rec.isApp && !isSystemLauncher(rec) && rec.appId !== RECEIPT_APP_ID) {
          // Asked as a COUNT: assembling the state pulls every row into memory
          // — for My Media that is every photo and clip — after every repaint.
          const has = store.appHasData
            ? await Promise.resolve(store.appHasData(fileId)).catch(() => false)
            : stateHasData(await Promise.resolve(store.getState(fileId)).catch(() => null));
          const fr = !has;
          if (fr !== !!d.fresh) { d.fresh = fr; changed = true; }
        }
        if (rec.isApp && rec.kind === 'gif') {
          const mr = await Promise.resolve(store.getState(fileId + '::mirror')).catch(() => null);
          const on = !!(mr && mr.s);
          if (on !== !!d.mirror) { d.mirror = on; changed = true; }
        }
        decor.set(fileId, d);
      }
    } finally {
      decorRunning = false;
      // A render that landed while this pass ran parked its view in
      // decorQueue and was told "your own pass will run" — this is that pass.
      if (decorQueue) { const q = decorQueue; decorQueue = null; scheduleDecorate(q); }
    }
    if (changed && renderSeq === seq) render();
  }

  // The signed app's declared short name + version   // (for the nameplate on its
  // tile). Reading it means decoding the GIF's manifest, so we do it once per
  // fileId and cache the promise; bytes changing calls forgetFile, which clears it.
  const appMetaCache = new Map(); // fileId -> Promise<{ shortName, version }>
  // An app's manifest WITHOUT inflating the app: readManifestFrom reads the front of the payload (about 24 KB of a
  // half-gigabyte app, the allocation a phone cannot make); the whole decode only when that cannot answer.
  // null: not a GifOS archive.
  async function manifestOf(bytes) {
    let m = null;
    try { m = await gif.readManifestFrom(bytes); } catch (e) { m = null; }
    if (m) return m;
    const arc = await gif.decode(bytes).catch(() => null);
    return arc ? (gif.readManifest(arc) || {}) : null;
  }
  // A dropped or linked GIF: its manifest, and the whole archive only when the file is more than an app (an identity,
  // a folder bundle or a desktop backup, which are unpacked) or the front of the payload could not say it is an app.
  async function readIncoming(bytes) {
    let m = null;
    try { m = await gif.readManifestFrom(bytes); } catch (e) { m = null; }
    const whole = !m || !(m.appId || m.entry) || m.type === 'identity' || m.type === 'folder' || m.type === 'desktop';
    if (!whole) return { archive: null, m, isApp: true };
    const archive = await gif.decode(bytes).catch(() => null);
    const mm = archive ? (gif.readManifest(archive) || {}) : {};
    return { archive, m: mm, isApp: gif.isAppArchive(archive, mm) };
  }
  function getAppMeta(fileId, bytes) {
    if (appMetaCache.has(fileId)) return appMetaCache.get(fileId);
    const p = manifestOf(bytes).then((m0) => {
      const m = m0 || {};
      // AI roles as they are; a meeting role (the GifOS subscription file) as
      // 'meet:<role>', so it follows the same place rule (Providers folder,
      // red ✕ elsewhere) and is never offered as an AI model.
      const prov = (m.provides && Array.isArray(m.provides.ai) ? m.provides.ai.filter(Boolean) : [])
        .concat(m.provides && Array.isArray(m.provides.meet) ? m.provides.meet.filter((r) => typeof r === 'string' && r).map((r) => 'meet:' + r) : [])
        // a data role (contacts, calendar) as 'data:<role>': the same place rule, offered in Settings → Your data
        .concat(m.provides && Array.isArray(m.provides.data) ? m.provides.data.filter((r) => typeof r === 'string' && r).map((r) => 'data:' + r) : []);
      const caps = m.capabilities || {};
      const some = (v) => Array.isArray(v) ? v.length > 0 : !!v;
      return { shortName: (m.shortName || m.name || '').toString().trim(), version: (m.version || '').toString().trim(),
        provides: prov,
        // THE HARD RULE (docs/providers.md): a provider may not reach the
        // network. The Settings picker uses this to refuse the assignment.
        networky: some(caps.network) || some(caps.api) };
    }).catch(() => ({ shortName: '', version: '', provides: [], networky: false }));
    appMetaCache.set(fileId, p);
    return p;
  }
  // A file's bytes changed (or it was deleted): drop its cached record, blob URL
  // and any icon node built from it, so the next render rebuilds from fresh bytes.
  function forgetFile(fileId) {
    if (!fileId) return;
    fileCache.delete(fileId);
    appMetaCache.delete(fileId);
    artCache.delete(fileId);
    if (blobUrls.has(fileId)) { URL.revokeObjectURL(blobUrls.get(fileId)); blobUrls.delete(fileId); }
    for (const [id, e] of iconCache) if (e.fileId === fileId) iconCache.delete(id);
  }
  // Another tab (or an app page) may have rewritten any file: forget everything
  // visual and repaint from scratch. Only runs on cross-tab / refocus events.
  let bgDirty = true; // the wallpaper is re-read at boot, on a change, and after a cross-tab sync — never per repaint
  function dropRenderCaches() {
    bgDirty = true;
    fileCache.clear();
    appMetaCache.clear();
    artCache.clear();
    iconCache.clear();
    for (const url of blobUrls.values()) URL.revokeObjectURL(url);
    blobUrls.clear();
  }
  // Cache hygiene for very large computers: the byte cache and object URLs would
  // otherwise grow with every file ever shown. After each paint, trim the oldest
  // entries that aren't currently on screen (a re-read is cheap, and nothing
  // mounted references a revoked URL — off-folder icons aren't in the DOM).
  const CACHE_CAP = 300;
  function pruneFileCaches(keepFileIds) {
    if (fileCache.size > CACHE_CAP) {
      for (const id of fileCache.keys()) {
        if (fileCache.size <= CACHE_CAP) break;
        if (!keepFileIds.has(id)) fileCache.delete(id);
      }
    }
    if (blobUrls.size > CACHE_CAP) {
      for (const [id, url] of blobUrls) {
        if (blobUrls.size <= CACHE_CAP) break;
        if (!keepFileIds.has(id)) { URL.revokeObjectURL(url); blobUrls.delete(id); artCache.delete(id); }
      }
    }
  }
  // Everything that changes how an icon LOOKS or WHERE it sits. Bytes aren't in
  // the key — forgetFile() evicts the node directly when bytes change — so a
  // repaint after a mere selection/drag reuses the untouched nodes.
  function iconKey(it, file, fresh, meta, hasArt) {
    const trash = it.id === TRASH_ID ? (items.some((i) => i.parent === TRASH_ID) ? 'full' : 'empty') : '';
    const verdict = (sigVerdicts.get(it.fileId) || {}).status || '';
    // The nameplate REPLACES the label text on a signed app, so it is doubly
    // part of the look: it changes the badge AND what the tile is called.
    const plate = meta && meta.signed ? (meta.shortName + '@' + meta.version) : '';
    // A Provider app outside its folder wears the red ✕ — position is part of
    // the LOOK, so the flag lives in the key and a move repaints immediately.
    const provX = (meta && meta.provides && meta.provides.length && (it.parent || null) !== 'sys_providers') ? 'provX' : '';
    // Joined with a control char (U+0001) that can't appear in names/ids, so
    // distinct field combinations can never collide into the same key.
    // `art` and `shield` are in the key because both arrive AFTER the first
    // paint — the picture when its ornament is cut, the shield when decorate()
    // learns there is a signature — and a tile that did not rebuild for them
    // would stay blank or bare for ever.
    const shield = (decor.get(it.fileId) || {}).signed ? 'sig' : '';
    return [it.fileId || '', it.name, it.x | 0, it.y | 0, it.iconSize || 64, it.kind,
      file ? file.kind : '', file ? (file.appId || '') : '', trash, verdict, fresh ? 'new' : '',
      plate, provX, hasArt ? 'art' : '', shield, it.passkey ? 'pk' : '', it.arriving && !hasArt ? 'way' : ''].join('\x01');
  }

  const FILE_EMOJI = { gif: '🖼️', other: '📄' };
  // THE RECEIPT KIND (docs/payments.md "The receipt is a file"). A purchase,
  // a tip or a Meet subscription lands in Purchases as a GIF whose manifest
  // is appId 'gifos-receipt' (receipt: true); every receipt ever issued has
  // that appId, the old App-GIF form included, so old files read as receipts
  // too. A receipt is never run as an app and never offered as a Provider:
  // it opens in the receipt view (receipt.html), which verifies the signed
  // proof inside and restores the purchase, as opening it always did.
  const RECEIPT_APP_ID = 'gifos-receipt';
  const isReceiptFile = (f) => !!f && f.kind === 'gif' && f.appId === RECEIPT_APP_ID;

  // Renders can be triggered concurrently (create, import, cross-tab sync).
  // Read every visible icon's bytes in ONE cached batch, reuse the DOM nodes
  // whose look is unchanged, then swap the set in atomically; a superseded
  // render bails before touching the DOM, so no duplicate icons.
  let renderSeq = 0;
  let renderStats = null;
  // THE CRITICAL PATH IS THE ORNAMENTS AND NOTHING ELSE.
  //
  // This used to read every visible icon's FILE — the whole app, hundreds of
  // megabytes of it — and then inflate each one's filesystem to read two lines
  // of manifest.json for the nameplate, and scan each for a signature, and
  // ask the state store twice per tile, and it awaited ALL of that before
  // appending a single icon. Measured on a return visit with 50 MB of apps
  // installed: the page was ready at 183 ms and the first icon appeared at
  // 4749 ms. Every one of those reads was for a BADGE.
  //
  // So the paint now reads only what an icon IS — its position and name from
  // the item, its picture and kind from the ornament beside it — and puts the
  // icons on screen. Everything that can only be learned by reading the app
  // (the signature shield, the nameplate, the Provider ✕, the NEW tag, the
  // MIRROR band) is a DECORATION, applied by decorate() once the screen is up,
  // and remembered so the next visit does not learn it again.
  //
  // A decoration arriving a moment after the icon is the correct behaviour, not
  // a compromise: it is the difference between a desktop that appears and one
  // that is withheld until every app on it has been decompressed.
  // A paint while a pointer is held waits for the release (whenPointerFree):
  // render() takes every icon node out and puts it back, which drops the
  // dragged icon's pointer capture — its pointerup then goes to whatever is
  // under the pointer and the drop is lost — and it re-asserts every icon's
  // stored position under the finger. Every caller (the badge pass, another
  // tab's write, a seeded icon) gets one paint after the release; the drop's
  // own render runs after pointerHeld has cleared, so it paints at once.
  let heldRender = null;
  // What openItem needs to decide in the tap gesture, stashed on the item. One
  // function, so every view of the Home Screen opens an item the same way.
  function primeItem(it, file, art) {
    it._isApp = !!(file && file.isApp && file.kind === 'gif');
    it._appId = (file && file.appId) || null;   // a site profile's dock names its apps by appId (home-view.js)
    it._receipt = isReceiptFile(file);
    it._identity = isIdentityFile(file);
    it._sysPage = isSystemLauncher(art) ? gif.systemPage(art.system, store.dbName) : null;
  }
  async function render() {
    if (pointerHeld) {
      if (!heldRender) heldRender = new Promise((resolve) => whenPointerFree(() => { heldRender = null; resolve(render()); }));
      return heldRender;
    }
    const seq = ++renderSeq;
    const visible = items.filter((it) => (it.parent || null) === currentFolder);
    // The ornaments: picture + the handful of fields an icon needs. No file is
    // read here, ever — not even for a file that has no ornament yet, which
    // paints plain and is repaired in the background by decorate().
    const arts = await Promise.all(visible.map((it) => getArtCached(it.fileId)));
    if (seq !== renderSeq) return; // a newer render started — abandon this one
    // What we know about each tile WITHOUT having read its app. `decor` is
    // filled in by decorate(); undefined simply means "not learned yet", and
    // the tile wears no badges until it is.
    const files = visible.map((it, i) => {
      const a = arts[i];
      if (!a) return null;
      // Stands in for the file record everywhere the paint used one. It carries
      // no bytes, on purpose: nothing on this path may need them.
      return { id: it.fileId, name: a.name, kind: a.kind, mime: a.mime,
               isApp: a.isApp, appId: a.appId, isDefault: a.isDefault === true };
    });
    const dec = visible.map((it) => decor.get(it.fileId) || null);
    const fresh = dec.map((d) => !!(d && d.fresh));
    const metas = dec.map((d) => (d && d.meta) || null);
    const mirrors = dec.map((d) => !!(d && d.mirror));
    // Reconcile: reuse the cached node when its key matches, rebuild only what
    // changed, and keep selection in sync on the survivors.
    const keep = new Set();
    let reused = 0;
    const els = visible.map((it, i) => {
      // Stash what openItem needs to decide SYNCHRONOUSLY (in the tap gesture) —
      // an app GIF must open without an await first, or iOS blocks the tab.
      primeItem(it, files[i], arts[i]);
      // A BUILT-IN system app (Meeting, Broadcast, App Store) is a launcher for
      // a first-party page: openItem opens that page itself, so the tab never
      // has to find the GIF in storage first (a first visit on an iPhone hit
      // "This app isn't on this device" on Meeting when that lookup missed).
      const key = iconKey(it, files[i], fresh[i], metas[i], !!arts[i]) + (mirrors[i] ? '|mir' : '');
      let entry = iconCache.get(it.id);
      if (!entry || entry.key !== key) {
        entry = { el: buildIcon(it, files[i], fresh[i], metas[i], mirrors[i], arts[i] && arts[i].art), key, fileId: it.fileId };
        iconCache.set(it.id, entry);
      } else {
        // Reuse the node, but re-assert its authoritative position/selection —
        // a drag may have moved its inline style out from under the cache.
        entry.el.style.left = (it.x || 16) + 'px';
        entry.el.style.top = (it.y || 16) + 'px';
        entry.el.classList.toggle('selected', it.id === selectedId);
        reused++;
      }
      keep.add(it.id);
      return entry.el;
    });
    for (const id of Array.from(iconCache.keys())) if (!keep.has(id)) iconCache.delete(id);
    surface.querySelectorAll('.icon, .hint').forEach((n) => n.remove());
    updateCrumbs();
    if (!visible.length) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = currentFolder === TRASH_ID ? dt('desktop.hint.trashEmpty')
        : currentFolder ? dt('desktop.hint.emptyFolder')
        : dt('desktop.hint.emptyHome');
      surface.appendChild(hint);
    }
    if (currentFolder) surface.appendChild(buildUpHole());
    els.forEach((el) => surface.appendChild(el));
    dropHint.style.display = visible.length ? '' : 'none'; // the empty hint explains instead
    updateExtent();
    if (bgDirty) { bgDirty = false; applyBackground(); }
    pruneFileCaches(new Set(visible.map((it) => it.fileId)));
    // Lightweight observability: how big the last paint was, how many icons it
    // reused vs. rebuilt, and current cache sizes. Read from the console via
    // GifOS.desktop.stats to validate the reconciler on a real desktop.
    renderStats = { icons: visible.length, rebuilt: els.length - reused, reused,
      fileCache: fileCache.size, iconCache: iconCache.size, blobUrls: blobUrls.size,
      artCache: artCache.size, decorated: decor.size };
    // The screen is up. NOW go and learn what the badges should say.
    scheduleDecorate(visible.slice());
    if (homeHook.onRender) { try { homeHook.onRender(); } catch (e) { /* another view's paint never breaks this one */ } }
  }

  // The upper-left cell inside every folder is a HOLE back up to the parent:
  // click it to go up a level, or drop icons on it to send them there.
  function upTarget() {
    const folder = items.find((i) => i.id === currentFolder);
    return folder ? (folder.parent || null) : null;
  }
  function buildUpHole() {
    const upTo = upTarget();
    const parentName = upTo ? dispName((items.find((i) => i.id === upTo) || {}).name) || '…' : 'Home Screen';
    const el = document.createElement('div');
    el.className = 'icon uphole';
    el.dataset.id = '__up__';
    el.style.left = GRID.origin + 'px';
    el.style.top = GRID.origin + 'px';
    el.title = dt('desktop.uphole.tip', { name: parentName });
    el.innerHTML = '<div class="thumb"><div class="hole">⤴</div></div><div class="label">' + escapeHtml(parentName) + '</div>';
    el.addEventListener('click', () => navTo(upTo));
    return el;
  }

  // A thumbnail <img>. loading="lazy"/decoding="async" let the browser skip the
  // pixel decode for icons scrolled out of the endless surface until they near
  // the viewport — virtualization of the costly part without unmounting nodes.
  function thumbImg(fileId, bytes, alt) {
    const img = document.createElement('img');
    img.src = blobUrlFor(fileId, bytes);
    // DECORATIVE, on purpose. The icon's name is already on screen in the
    // .label directly below this image, so alt text here says the same thing
    // twice — and in the moment before the picture decodes, a browser RENDERS
    // that text inside the thumb, which is sized for emoji glyphs
    // (font-size: 62% of the icon). At 64px that flashed the filename at 40px;
    // on a 192px icon, at 119px. Now that icons paint immediately instead of
    // waiting on their apps, that flash is the first thing you see.
    // An empty alt also stops a screen reader announcing the name twice.
    img.alt = '';
    if (alt) img.title = alt;
    img.draggable = false; // pointer-drag the icon, not the image
    img.loading = 'lazy';
    img.decoding = 'async';
    // Small pixel-art GIFs (64px stickers, 8-bit packs) stay crisp with
    // nearest-neighbor; high-res art (Aurora at 192px) must downscale smoothly
    // or it goes jaggy on 1x/2x screens. Decide per image, not globally.
    img.addEventListener('load', () => {
      img.style.imageRendering = img.naturalWidth > 96 ? 'auto' : 'pixelated';
    }, { once: true });
    return img;
  }
  // A SIGNED app's nameplate: the app's OWN declared short name, the one the
  // manifest calls "shortName". It is only ever built for a signed GIF — an
  // unsigned one could claim any name, and GifOS does not repeat a claim it
  // cannot check.
  //
  // WHY IT IS NOT ON THE PICTURE ANY MORE. As a pill floated over the top
  // border of the animation it sat ON the art it was labelling, and the tile
  // then said the app's name TWICE — once in the pill, once again underneath in
  // the filename. The nameplate now takes the filename's place: one name per
  // tile, the official one, off the artwork.
  //
  // WHY THE VERSION IS NOT ON IT. It used to ride here as "Chess v1.0.1", and
  // it cost the NAME its room: a 104px cell fits about 13 characters, the
  // version ate five of them, and "Scanned PDF Tables" came out as "Scanned…".
  // A version is worth reading ONCE, when a copy arrives — after that it is a
  // number the user has no decision to make about, charging rent on the one
  // line that says what the app IS. So it moved to the fresh pill, which is
  // already the tile's "this just arrived" slot and already goes away by
  // itself (see buildFreshBadge). What is left here spends the whole width on
  // the name, and wraps to a second line rather than cutting.
  //
  // Neither name is lost, only unpublished: the version is on this plate's
  // tooltip for as long as the app exists, and so is the filename — which is
  // still what Rename edits and still what a download is called.
  const PLATE_MAX = 22;   // ~2 wrapped lines in a default cell
  function buildNameplate(meta, fileName) {
    const np = document.createElement('span');
    np.className = 'nameplate';
    np.textContent = meta.shortName.length > PLATE_MAX
      ? meta.shortName.slice(0, PLATE_MAX - 1) + '…' : meta.shortName;
    np.title = (meta.version ? dt('desktop.plate.nameVersion', { name: meta.shortName, version: meta.version }) : meta.shortName)
      + '\n' + dt('desktop.plate.note')
      + (fileName ? '\n' + dt('desktop.plate.file', { file: fileName }) : '');
    return np;
  }

  // THE FRESH PILL — bottom-left, opposite the shield. It has always meant
  // "you haven't put anything into this yet", and it goes away the moment you
  // do (decorate() -> stateHasData). That lifecycle is exactly what a version
  // number wants: you want to know which copy just landed, and once you have
  // used the app the number is noise. So on a SIGNED app the pill spends its
  // short life saying "v1.0.1" instead of "NEW" — same slot, same colour, same
  // disappearance, one more fact while it is still worth having.
  //
  // Unsigned apps still say NEW: a version, like a name, is a claim, and an
  // unsigned GIF's claims are not repeated here.
  function buildFreshBadge(meta) {
    const ver = meta && meta.signed && meta.version ? 'v' + meta.version : '';
    const nb = document.createElement('span');
    nb.className = 'new-badge' + (ver ? ' isver' : '');
    nb.textContent = ver || dt('desktop.badge.new');
    nb.title = ver
      ? dt('desktop.badge.versionTip', { version: meta.version })
      : dt('desktop.badge.freshTip');
    return nb;
  }

  // Our receipt drawing: paper, a zigzag edge, a few lines, the word GifOS.
  function receiptThumb(thumb) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 80');
    svg.setAttribute('aria-hidden', 'true');
    const paper = document.createElementNS(NS, 'path');
    paper.setAttribute('fill', '#fffaf0');
    paper.setAttribute('stroke', '#d9c68f');
    paper.setAttribute('stroke-width', '2');
    paper.setAttribute('d', 'M8 4H56V62L52 66L48 62L44 66L40 62L36 66L32 62L28 66L24 62L20 66L16 62L12 66L8 62Z');
    svg.appendChild(paper);
    [20, 30, 40].forEach((y) => {
      const line = document.createElementNS(NS, 'path');
      line.setAttribute('d', 'M16 ' + y + 'H48');
      line.setAttribute('stroke', '#c4b48a');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    });
    const word = document.createElementNS(NS, 'text');
    word.setAttribute('x', '32');
    word.setAttribute('y', '54');
    word.setAttribute('text-anchor', 'middle');
    word.setAttribute('fill', '#3d3422');
    word.setAttribute('font-size', '9');
    word.setAttribute('font-family', 'system-ui,sans-serif');
    word.textContent = 'GifOS';
    svg.appendChild(word);
    thumb.appendChild(svg);
  }

  function buildIcon(it, file, fresh, meta, isMirror, art) {
    const el = document.createElement('div');
    el.className = 'icon' + (it.kind === 'folder' ? ' folder' : '') + (it.id === selectedId ? ' selected' : '');
    el.style.left = (it.x || 16) + 'px';
    el.style.top = (it.y || 16) + 'px';
    el.dataset.id = it.id;
    const isize = it.iconSize || 64;
    el.style.setProperty('--isize', isize + 'px');

    // Set below iff this is a signed app with a nameplate to show; it then
    // stands in for the filename in the label slot.
    let plate = null;

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (it.id === TRASH_ID) {
      thumb.textContent = items.some((i) => i.parent === TRASH_ID) ? '🗑️' : '🗑';
    } else if (it.kind === 'folder') {
      // folders are GIFs too — the icon IS the folder's own animated GIF
      if (art) {
        thumb.appendChild(thumbImg(it.fileId, art, dispName(it.name)));
        signableFiles.add(it.fileId);
        addSigBadge(thumb, it);
      } else {
        // No GIF at all (system folders), or its ornament has not been cut yet —
        // the glyph stands in for a moment rather than the paint waiting.
        thumb.textContent = '📁';
      }
    } else {
      if (it.arriving && !file) {
        // Its app is on its way (a new Home): a quiet empty tile that says so, never a broken or missing icon.
        el.classList.add('arriving');
        const way = document.createElement('span');
        way.className = 'arriving-tag'; way.textContent = dt('desktop.badge.arriving');
        thumb.title = dt('desktop.badge.arrivingTip');
        thumb.appendChild(way);
      } else if (isReceiptFile(file)) {
        // Its own icon: a receipt, not an app tile (no NEW pill, no plate).
        thumb.classList.add('receipt-thumb');
        try { receiptThumb(thumb); } catch (e) { thumb.textContent = 'GifOS'; thumb.style.fontSize = '12px'; }
        thumb.title = dt('desktop.badge.receiptTip');
      } else if (file && file.kind === 'gif') {
        if (art) thumb.appendChild(thumbImg(it.fileId, art, dispName(it.name)));
        else thumb.textContent = FILE_EMOJI.gif;   // until its ornament is cut
        signableFiles.add(it.fileId); // it's a GIF — signing/verifying applies
        addSigBadge(thumb, it); // shield, once decorate() has learned there is one
        // The fresh pill (bottom-left, opposite the shield) on apps you haven't
        // put anything into yet — freshly seeded defaults, or a just-stolen
        // empty copy. It reads "NEW", or the VERSION on a signed app; either
        // way it goes when the app has data. `fresh` is computed in render()
        // and baked into the icon key, and so is `meta`.
        if (fresh) thumb.appendChild(buildFreshBadge(meta));
        if (it.passkey) {
          const lb = document.createElement('span');
          lb.className = 'lock-badge'; lb.textContent = '🔒';
          lb.title = dt('desktop.badge.lockTip');
          thumb.appendChild(lb);
        }
        if (it._sysPage) {
          // Honest signage: this launcher opens a trusted GifOS PAGE, with
          // powers the sandbox deliberately withholds from ordinary apps —
          // camera/mic/WebRTC for a meeting, writing to this Home Screen for
          // the store. The tooltip says which, per launcher.
          const sys = document.createElement('span');
          sys.className = 'sysbadge';
          sys.textContent = dt('desktop.badge.sys');
          sys.title = dt(sysTip(file.appId));
          thumb.appendChild(sys);
        } else if (meta && meta.signed && meta.shortName && !file.isDefault) {
          // (Not one of the Home's own default apps: nobody else's name is claimed there, and the icon keeps the name the
          // person gave it.)
          // A NAME is what the plate is for. A signed app with a version but no
          // shortName has nothing to put there, so it keeps its filename — and
          // still gets its version on the fresh pill.
          // NAMEPLATE: it used to float over the top border of the animation,
          // on top of the picture; it now goes in the LABEL slot, in place of
          // the filename (see below).
          plate = buildNameplate(meta, dispName(it.name));
        }
        // Provider app outside the Providers folder: big red ✕ over the tile.
        // The GIF is intact and shareable — the ✕ means "inert here": the OS
        // only recognizes a provider whose icon sits DIRECTLY in Providers
        // (docs/providers.md), so nothing ever serves from a random folder.
        if (meta && meta.provides && meta.provides.length && (it.parent || null) !== 'sys_providers') {
          const px = document.createElement('span');
          px.className = 'provider-x';
          px.textContent = '✕';
          px.title = dt('desktop.badge.providerTip');
          thumb.appendChild(px);
        }
      } else {
        thumb.textContent = FILE_EMOJI[file ? file.kind : 'other'] || '📄';
      }
    }
    // Synced mirror: a bold band straight across the middle of the icon so it's
    // unmistakable at a glance that this copy tracks another computer's master.
    if (isMirror) {
      const ribbon = document.createElement('span');
      ribbon.className = 'mirror-ribbon'; ribbon.textContent = dt('desktop.badge.mirror');
      ribbon.title = dt('desktop.badge.mirrorTip');
      thumb.appendChild(ribbon);
    }
    // THE LABEL SLOT HOLDS ONE NAME, AND THE SIGNED ONE WINS.
    // A signed app shows its nameplate here and its filename NOWHERE on the
    // Home Screen — tidy display, and the name shown is the one that was
    // signed rather than whatever this computer happens to call the file.
    // Everything else (folders, plain files, unsigned GIFs) keeps its filename:
    // it is the only name they have.
    const label = document.createElement('div');
    label.className = 'label' + (plate ? ' plated' : '');
    if (plate) label.appendChild(plate);
    else label.textContent = dispName(it.name);

    el.appendChild(thumb);
    el.appendChild(label);
    wireIcon(el, it);
    return el;
  }

  // ---------- provenance signatures ----------
  // Reading the sig BLOCK is local (no network) — so we can show a shield the
  // instant an icon renders. VERIFYING (fetching the key) happens on demand
  // (open the app, or "Verify signature"), and the verdict is cached per
  // session so icons don't re-ping domains/keyservers on every render.
  const sigVerdicts = new Map(); // fileId -> verdict object
  const signableFiles = new Set(); // fileId is a GIF (signing/verifying applies)
  const signedFiles = new Set();   // fileId carries a GIFOSSIG block
  const SIG_ICON = { valid: '✓', tampered: '⚠', unverified: '🛡', pending: '🛡' };
  const SIG_CLASS = { valid: 'sig-ok', tampered: 'sig-bad', unverified: 'sig-unk', pending: 'sig-unk' };
  // Reads the LEARNED fact, not the file. Scanning a whole app for its
  // signature block is a decoration's cost, and decorate() has already paid it
  // once and written the answer beside the picture. Before it has run, a tile
  // simply wears no shield yet — which is the same thing every progressive
  // interface does, and a great deal better than an empty screen.
  function addSigBadge(thumb, it) {
    if (!GifOS.sign) return;
    const d = decor.get(it.fileId);
    if (!d || !d.signed) { if (d) signedFiles.delete(it.fileId); return; }
    const sig = { id: d.sigId || '' };
    signedFiles.add(it.fileId);
    const cached = sigVerdicts.get(it.fileId);
    const state = cached ? cached.status : 'pending';
    const badge = document.createElement('span');
    badge.className = 'sig-badge ' + (SIG_CLASS[state] || 'sig-unk');
    badge.textContent = SIG_ICON[state] || '🛡';
    badge.title = cached ? sigLabel(cached) : dt('desktop.sig.pendingTip', { id: sig.id });
    thumb.appendChild(badge);
  }
  // Does an app's saved state hold any real data? (empty collections don't count)
  function stateHasData(st) {
    if (!st) return false;
    if (st.collections) { for (const c in st.collections) { const coll = st.collections[c]; if (coll && Object.keys(coll).length) return true; } return false; }
    return Object.keys(st).length > 0;
  }
  function sigLabel(v) {
    if (v.status === 'valid') return dt('desktop.sig.signedBy', { id: v.id }) + (v.ts ? ' · ' + v.ts : '') + (v.keyChanged ? ' ' + dt('desktop.sig.keyChangedShort') : '');
    if (v.status === 'tampered') return v.id ? dt('desktop.sig.tamperedBy', { id: v.id }) : dt('desktop.sig.tampered');
    if (v.status === 'unverified') return dt('desktop.sig.unverifiedTip', { id: v.id || '?', detail: v.detail || dt('desktop.sig.offline') });
    return dt('desktop.sig.unsigned');
  }
  // Open the signing page with THIS GIF preloaded (by fileId + namespace),
  // so the user lands ready to sign — no re-download/re-drop needed.
  function signItem(it) {
    closeContext();
    root.open('sign#id=' + encodeURIComponent(it.fileId) + nsParam('&db='), '_blank');
  }
  async function verifyItem(it) {
    if (!GifOS.sign) return;
    const file = await store.getFile(it.fileId);
    if (!file) return;
    const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    const sig = GifOS.sign.readSig(bytes);
    if (!sig) { showModal(dt('desktop.sig.noneTitle'), dt('desktop.sig.noneBody')); return; }
    showModal(dt('desktop.sig.checkingTitle'), dt('desktop.sig.checkingBody', { id: escapeHtml(sig.id) }));
    const v = await GifOS.sign.verify(bytes);
    sigVerdicts.set(it.fileId, v);
    render();
    const body = {
      valid: dt(v.type === 'email' ? 'desktop.sig.validEmail' : 'desktop.sig.validDomain', { id: escapeHtml(v.id) }) + '<br><br>' + (v.ts ? dt('desktop.sig.unchangedOn', { ts: escapeHtml(v.ts) }) : dt('desktop.sig.unchanged')) + (v.keyChanged ? '<br><br>' + dt('desktop.sig.keyChanged') : '') + (v.unpinned ? '<br><br>' + dt('desktop.sig.unpinned', { n: v.unpinned }) : ''),
      tampered: dt('desktop.sig.tamperedBody', { id: escapeHtml(v.id || '?') }),
      unverified: dt('desktop.sig.unverifiedHead', { id: escapeHtml(v.id || '?'), detail: escapeHtml(v.detail || dt('desktop.sig.offline')) }) + '<br><br>' + (v.type === 'domain' ? dt('desktop.sig.unverifiedDomain', { id: escapeHtml(v.id || '') }) : dt('desktop.sig.unverifiedEmail')),
      unsigned: dt('desktop.sig.unsignedBody'),
    }[v.status] || dt('desktop.sig.unknown');
    showModal(v.status === 'valid' ? dt('desktop.sig.verified') : v.status === 'tampered' ? dt('desktop.sig.tamperedTitle') : dt('desktop.sig.signature'), body);
  }

  // Passkey lock: launch gate AND crypto wrap together. Metadata lives on the
  // item (saveItem — never a new IndexedDB store). WebAuthn runs here in OS
  // chrome, never inside the GIF.
  async function lockItem(it) {
    if (!GifOS.lock || !it.fileId) return;
    const name = (it.name || 'App').replace(/\.gif$/i, '');
    try {
      const file = await store.getFile(it.fileId);
      if (!file || !file.isApp) return;
      const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
      const m = await manifestOf(bytes);
      if (m && m.system) { showModal(dt('desktop.lock.cantTitle'), dt('desktop.lock.builtIn')); return; }
      // Passkey where one gives PRF, else (or by choice) a passphrase.
      const created = await GifOS.lock.chooseAndCreate(name, it.fileId);
      if (!created) return;
      await GifOS.lock.wrapAtRest(it.fileId, created.key);
      it.passkey = created.meta;
      await saveItem(it, { keepCell: true });
      render();
    } catch (e) {
      showModal(dt('desktop.lock.failed'), escapeHtml(e && e.message || String(e)));
    }
  }
  async function unlockItem(it) {
    if (!GifOS.lock || !it.passkey) return;
    const name = (it.name || 'App').replace(/\.gif$/i, '');
    try {
      const act = await GifOS.lock.showSheet('remove', name, GifOS.lock.lockKind(it.passkey));
      if (act !== 'ok') return;
      const key = await GifOS.lock.keyFor(it.passkey, name);
      if (!key) return;
      await GifOS.lock.unwrapAtRest(it.fileId, key);
      GifOS.lock.session.del(it.fileId);
      delete it.passkey;
      await saveItem(it, { keepCell: true });
      render();
    } catch (e) {
      showModal(dt('desktop.lock.removeFailed'), escapeHtml(e && e.message || String(e)));
    }
  }

  function updateCrumbs() {
    if (!currentFolder) { crumbs.textContent = dt('desktop.crumbs.home'); return; }
    const folder = items.find((i) => i.id === currentFolder);
    crumbs.innerHTML = '<a id="crumb-root">' + escapeHtml(dt('desktop.crumbs.home')) + '</a> › ' + (folder ? escapeHtml(dispName(folder.name)) : '…');
    const rootLink = document.getElementById('crumb-root');
    if (rootLink) rootLink.onclick = () => navTo(null);
  }

  // ---------- grid snapping (Windows-style: drag anywhere, land on a cell) ----
  // Cell pitch adapts to the screen: at least 5 icons fit across on phones,
  // capped on big screens so the desktop doesn't feel like sparse whitespace.
  function computePitch() {
    const w = surface.clientWidth || document.documentElement.clientWidth || 1024;
    return Math.max(72, Math.min(104, Math.floor((w - 24) / 5)));
  }
  // Rows stay tall enough for icon + two label lines even when columns tighten.
  const GRID = { origin: 12, pitch: computePitch(), rowPitch: Math.max(computePitch(), 104) };
  surface.style.setProperty('--cell', GRID.pitch + 'px');
  surface.style.setProperty('--row', GRID.rowPitch + 'px');
  // Grid cell for a SURFACE-space position. Columns are unbounded to the right,
  // exactly like rows are unbounded downward: the surface scrolls both ways, so
  // an icon can live past the viewport's right edge (e.g. placed wide in
  // landscape, then viewed in portrait) and still map to its TRUE column — never
  // clamped back into the visible width, which used to collapse far icons onto
  // the last column and make drags snap to random spots after a rotation.
  function cellOf(x, y) {
    return {
      col: Math.max(0, Math.round(((x || GRID.origin) - GRID.origin) / GRID.pitch)),
      row: Math.max(0, Math.round(((y || GRID.origin) - GRID.origin) / GRID.rowPitch)),
    };
  }
  // Nearest empty cell to (px,py) among siblings in `parent`, ring-searching outward.
  function nearestFreeCell(px, py, parent, excludeId) {
    const target = cellOf(px, py);
    const taken = new Set(items
      .filter((i) => (i.parent || null) === (parent || null) && i.id !== excludeId)
      .map((i) => { const c = cellOf(i.x, i.y); return c.col + ',' + c.row; }));
    if (parent) taken.add('0,0'); // the up-hole owns the corner cell inside folders
    for (let r = 0; r < 200; r++) {
      let best = null, bestD = Infinity;
      for (let dc = -r; dc <= r; dc++) {
        for (let dr = -r; dr <= r; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue; // ring perimeter only
          const col = target.col + dc, row = target.row + dr;
          if (col < 0 || row < 0) continue; // columns unbounded to the right, like rows down
          const d = dc * dc + dr * dr;
          if (d < bestD && !taken.has(col + ',' + row)) { bestD = d; best = { col, row }; }
        }
      }
      if (best) return { x: GRID.origin + best.col * GRID.pitch, y: GRID.origin + best.row * GRID.rowPitch };
    }
    return { x: px, y: py }; // desktop is impossibly full — leave as dropped
  }

  // ---------- saveItem: the ONE place an icon's home is written ------------
  // Every icon that arrives anywhere — dragged into a folder, imported from the
  // OS, trashed, restored, unpacked from a folder GIF, stolen by an app — goes
  // through here, and here is the only code that decides which cell it lands
  // on. Nothing else may call store.putItem for an item (the sole exception is
  // restoreDesktop, which bulk-writes a backup while `items` is mid-rebuild).
  //
  // Icons used to land on top of each other because placement was re-derived by
  // hand at every call site — nearestFreeCell was spelled out at eight of them
  // — and the one that mattered most simply forgot: the folder drop set
  // `parent` and kept the x/y the icon had on the screen OUTSIDE the folder. So
  // it landed at whatever coordinates it happened to be dragged from, very
  // often squarely on top of something already in there. That is why this takes
  // `into` rather than trusting a caller to have set `parent` first: by the time
  // a writer sees the item, `it` IS the object in `items`, so the move has
  // already happened and there is nothing left to detect.
  //
  //   opts.into      — the destination container (null = Home Screen). Omit to
  //                    leave the icon where it already lives.
  //   opts.at        — where to AIM: a drop point, or a deliberate layout.
  //                    Still resolved to the nearest FREE cell from there.
  //   opts.keepCell  — write the coordinates verbatim, trusting the caller.
  async function saveItem(it, opts) {
    const o = opts || {};
    const moving = Object.prototype.hasOwnProperty.call(o, 'into');
    const dest = moving ? (o.into || null) : (it.parent || null);
    // Arriving somewhere NEW (a different container, or brand new to this
    // desktop)? The coordinates from wherever it used to live mean nothing
    // here, so aim at the container's first cell and fill from there.
    const arriving = !items.some((n) => n.id === it.id) || dest !== (it.parent || null);
    if (moving) it.parent = dest;
    if (!o.keepCell) {
      const aim = o.at || (arriving ? { x: GRID.origin, y: GRID.origin } : { x: it.x, y: it.y });
      const spot = nearestFreeCell(aim.x, aim.y, dest, it.id);
      it.x = spot.x; it.y = spot.y;
    }
    // Keep the in-memory list authoritative so a BURST of saves — importing ten
    // files, unpacking a folder bundle — sees its own earlier placements
    // instead of piling every one of them onto the same free cell. The cell is
    // reserved BEFORE the write is awaited: two saves interleaved at that
    // await used to both find it free.
    const i = items.findIndex((n) => n.id === it.id);
    const prev = i >= 0 ? Object.assign({}, items[i]) : null;
    if (i >= 0) Object.assign(items[i], it); else items.push(it);
    wroteAt.set(it.id, ++writeSeq);     // a load() already in flight must not undo this
    try { await store.putItem(it); }
    catch (e) {
      const j = items.findIndex((n) => n.id === it.id);
      if (prev) { if (j >= 0) items[j] = prev; } else if (j >= 0) items.splice(j, 1);
      throw e;
    }
    return it;
  }

  // ---------- one icon per cell on THIS screen ------------------------------
  // Icons are stored in pixels laid out at the pitch of the screen that placed
  // them, and the pitch follows the screen width (72-104 px). Folders set up on
  // a narrow phone and opened later on a wider screen (a rotation, a resized
  // window) put neighbours closer than one cell: they drew on top of each other
  // and the grid counted them as one cell, so a drop could land on them too.
  // At start-up, every icon that shares a cell with an earlier sibling (or with
  // a folder's up-hole) moves to the nearest free cell. Earlier = top-to-bottom,
  // then left-to-right, so the first icon of a pair keeps its place.
  async function destackForThisScreen() {
    const byParent = new Map();
    for (const it of items) {
      if (it.id === 'sys_wallpaper') continue;
      const p = it.parent || null;
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(it);
    }
    const moves = [];
    for (const [parent, sibs] of byParent) {
      const taken = new Set(parent ? ['0,0'] : []);
      sibs.sort((a, b) => ((a.y || 0) - (b.y || 0)) || ((a.x || 0) - (b.x || 0)));
      for (const it of sibs) {
        const c = cellOf(it.x, it.y), key = c.col + ',' + c.row;
        if (taken.has(key)) moves.push(it); else taken.add(key);
      }
    }
    for (const it of moves) {
      try { await saveItem(it); } catch (e) { /* the next start-up tries again */ }
    }
    return moves.length;
  }
  // end destackForThisScreen

  // ---------- Arrange mode (icons are LOCKED by default) --------------------
  // Scrolling a phone used to pick icons up: a finger that landed on an icon
  // owned the gesture from pixel one (touch-action:none + pointer capture), so a
  // 7px wobble was a drag and a drag that ended over a folder posted the icon
  // into it silently. Now touch can't move an icon at all until you deliberately
  // enter Arrange mode. Deliberately UNLIKE a phone: no long-press-to-jiggle
  // (our long-press is the context menu), no wiggling — you enter from a menu,
  // the pegboard appears so you can see the cells, and a bar says so until you
  // tap Done. Mouse drag is untouched: accidental mouse drags aren't a thing and
  // click-drag IS the desktop metaphor.
  let arrangeMode = false;
  const pegboard = document.createElement('div');
  pegboard.className = 'pegboard';
  const cellGhost = document.createElement('div');
  cellGhost.className = 'cell-ghost';
  surface.appendChild(pegboard);
  surface.appendChild(cellGhost);

  // Cover the whole scrollable extent. Measured at zero size first — the
  // pegboard is itself a child of the surface, so measuring it while it's big
  // would just re-measure its own footprint and grow forever.
  function sizePegboard() {
    if (!arrangeMode) return;
    pegboard.style.width = '0px'; pegboard.style.height = '0px';
    const w = Math.max(surface.scrollWidth, surface.clientWidth);
    const h = Math.max(surface.scrollHeight, surface.clientHeight);
    pegboard.style.width = w + 'px'; pegboard.style.height = h + 'px';
  }
  function showCellGhost(px, py, parent, excludeId) {
    const spot = nearestFreeCell(px, py, parent, excludeId);
    cellGhost.style.left = spot.x + 'px';
    cellGhost.style.top = spot.y + 'px';
    cellGhost.style.width = (GRID.pitch - 8) + 'px';
    cellGhost.style.height = (GRID.rowPitch - 8) + 'px';
    cellGhost.classList.add('on');
  }
  function hideCellGhost() { cellGhost.classList.remove('on'); }

  const menubarEl = document.querySelector('.menubar');
  const arrangeBarEl = document.getElementById('arrange-bar');
  function setArrangeMode(on) {
    arrangeMode = !!on;
    surface.classList.toggle('arranging', arrangeMode);
    if (menubarEl) menubarEl.style.display = arrangeMode ? 'none' : '';
    if (arrangeBarEl) arrangeBarEl.style.display = arrangeMode ? '' : 'none';
    if (arrangeMode) sizePegboard(); else { hideCellGhost(); clearDropTargets(); }
  }
  const arrangeDone = document.getElementById('arrange-done');
  if (arrangeDone) arrangeDone.addEventListener('click', () => setArrangeMode(false));
  // Esc, or a tap on bare wallpaper, locks up again. CLICK, not pointerdown: a
  // scroll gesture that starts on empty desktop must not count as "tap to exit".
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && arrangeMode) setArrangeMode(false); });
  surface.addEventListener('click', (e) => { if (arrangeMode && e.target === surface) setArrangeMode(false); });
  surface.addEventListener('scroll', sizePegboard);

  // ---------- undo toast ----------
  // The real complaint isn't only that icons move — it's that one disappears
  // into a folder and you can't tell WHICH. So every drop into a folder says
  // where it went, and offers to take it back. Mouse drops too.
  const toastEl = document.createElement('div');
  toastEl.className = 'toast';
  toastEl.innerHTML = '<span class="toast-msg"></span><button type="button">Undo</button>';
  const toastMsg = toastEl.querySelector('.toast-msg');
  const toastBtn = toastEl.querySelector('button');
  document.body.appendChild(toastEl);
  let toastTimer = null, toastUndo = null;
  function hideToast() {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    toastUndo = null;
    toastEl.classList.remove('on');
  }
  function showUndoToast(msgHtml, undoFn) {
    if (toastTimer) clearTimeout(toastTimer);
    toastMsg.innerHTML = msgHtml;
    toastBtn.textContent = dt('desktop.toast.undo');
    toastUndo = undoFn;
    toastEl.classList.add('on');
    toastTimer = setTimeout(hideToast, 6000);
  }
  toastBtn.addEventListener('click', () => { const fn = toastUndo; hideToast(); if (fn) fn(); });

  // Snapshot an item's home BEFORE a move, so Undo can put it exactly back.
  function homeOf(it) { return { id: it.id, parent: it.parent || null, x: it.x, y: it.y }; }
  function placeName(parentId) {
    if (!parentId) return dt('desktop.place.home');
    const f = items.find((i) => i.id === parentId);
    return f ? dispName(f.name) : dt('desktop.place.folder');
  }
  function offerUndoMove(before, toParent) {
    showUndoToast(dt('desktop.toast.moved', { name: escapeHtml(dispName((items.find((i) => i.id === before.id) || {}).name)), place: escapeHtml(placeName(toParent)) }), async () => {
      const it = items.find((i) => i.id === before.id);
      if (!it) return;
      // Back to the exact cell it came from — or, if something has taken that
      // cell in the meantime, the nearest free one. Never back onto an occupant.
      await saveItem(it, { into: before.parent, at: { x: before.x, y: before.y } });
      render();
    });
  }

  // ---------- icon interaction (drag, double-click, select) ----------
  // Pointer events unify mouse + touch; long-press opens the context menu on touch.
  function wireIcon(el, it) {
    let down = null, moved = false, lpTimer = null, lastTap = 0;
    const clearLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };

    el.addEventListener('pointerdown', (e) => {
      if (e.target.tagName === 'INPUT') return;          // renaming — let the input work
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // LOCKED is the default for touch (see Arrange mode above): don't
      // preventDefault, don't capture the pointer, don't move anything — the
      // browser owns the gesture and the page scrolls. We still watch it, so a
      // tap still selects/opens and a long-press still opens the menu.
      const locked = e.pointerType !== 'mouse' && !arrangeMode;
      if (!locked) e.preventDefault();                    // no native image drag / text select
      selectedId = it.id;
      surface.querySelectorAll('.icon').forEach((n) => n.classList.toggle('selected', n === el));
      down = { locked, x: e.clientX, y: e.clientY, ox: it.x || GRID.origin, oy: it.y || GRID.origin, st: surface.scrollTop, sl: surface.scrollLeft };
      moved = false;
      if (!locked) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic/stale pointer */ } }
      if (e.pointerType !== 'mouse') {
        lpTimer = setTimeout(() => {                     // long-press → context menu
          if (!moved && down) { down = null; showContextMenu({ clientX: e.clientX, clientY: e.clientY }, it); }
        }, 500);
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) { moved = true; clearLp(); }
      if (down.locked) return;   // the page is scrolling under the finger — hands off
      if (moved) {
        el.classList.add('lifted');
        // Dragging near the edges scrolls the endless surface along — both axes,
        // so you can carry an icon out to a far column or row that's off-screen.
        const r = surface.getBoundingClientRect();
        if (e.clientY > r.bottom - 48) surface.scrollTop += 14;
        else if (e.clientY < r.top + 48 && surface.scrollTop > 0) surface.scrollTop -= 14;
        if (e.clientX > r.right - 48) surface.scrollLeft += 14;
        else if (e.clientX < r.left + 48 && surface.scrollLeft > 0) surface.scrollLeft -= 14;
        const sd = surface.scrollTop - down.st;   // keep the icon under the finger while scrolled
        const sld = surface.scrollLeft - down.sl;
        el.style.left = Math.max(0, down.ox + dx + sld) + 'px';
        el.style.top = Math.max(0, down.oy + dy + sd) + 'px';
        highlightDropTarget(e, it);
        // Show the cell it would land in, unless a folder/up-hole would claim it.
        if (arrangeMode) {
          if (surface.querySelector('.drop-target')) hideCellGhost();
          else showCellGhost(parseInt(el.style.left, 10), parseInt(el.style.top, 10), it.parent, it.id);
        }
      }
    });
    el.addEventListener('pointerup', async (e) => {
      clearLp();
      if (!down) return;
      const wasMoved = moved, wasLocked = down.locked; down = null;
      el.classList.remove('lifted');
      if (wasLocked && wasMoved) return;                 // that was a scroll, not a drag
      if (!wasMoved) {
        // Touch double-tap → open. iOS/WebKit never synthesizes dblclick once
        // pointerdown is preventDefault'd, so we detect the two taps ourselves.
        if (e.pointerType !== 'mouse') {
          const now = Date.now();
          if (now - lastTap < 400) { lastTap = 0; openItem(it); }
          else lastTap = now;
        }
        return;
      }
      const targetFolder = folderUnder(e, it);
      const hole = upHoleUnder(e);
      const before = homeOf(it);                          // for Undo, if this move relocates it
      let landedIn = null;
      if (hole && it.id !== TRASH_ID) {
        landedIn = upTarget();                            // dropped in the hole → up a level
        await saveItem(it, { into: landedIn });
      } else if (targetFolder && it.id !== TRASH_ID) {
        landedIn = targetFolder.id;                       // dropped into a folder (or Trash)
        await saveItem(it, { into: landedIn });           // lands on a FREE cell in there
      } else {
        // Moved within this screen: land on the cell nearest to where it was
        // actually dropped, which is the whole point of dragging it there.
        await saveItem(it, { at: { x: parseInt(el.style.left, 10), y: parseInt(el.style.top, 10) } });
      }
      clearDropTargets();
      hideCellGhost();
      // Changing FOLDER makes an icon vanish from this screen — always say where
      // it went and offer to undo it. A move within one screen is self-evident.
      if (landedIn !== null || before.parent !== (it.parent || null)) offerUndoMove(before, it.parent || null);
      render();
    });
    el.addEventListener('pointercancel', () => {         // scroll/gesture stole the pointer
      clearLp(); down = null;
      el.classList.remove('lifted');
      el.style.left = (it.x || GRID.origin) + 'px';
      el.style.top = (it.y || GRID.origin) + 'px';
      clearDropTargets();
      hideCellGhost();
    });

    el.addEventListener('dblclick', () => openItem(it));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); selectedId = it.id; showContextMenu(e, it); });
  }

  function iconElsExcept(id) {
    return Array.from(surface.querySelectorAll('.icon')).filter((n) => n.dataset.id !== id);
  }
  function folderUnder(e, dragItem) {
    for (const n of iconElsExcept(dragItem.id)) {
      const it = items.find((i) => i.id === n.dataset.id);
      if (it && it.kind === 'folder' && hit(n, e)) return it;
    }
    return null;
  }
  function upHoleUnder(e) {
    const n = surface.querySelector('.uphole');
    return n && hit(n, e) ? n : null;
  }
  function highlightDropTarget(e, dragItem) {
    clearDropTargets();
    const holeEl = upHoleUnder(e);
    if (holeEl) { holeEl.classList.add('drop-target'); return; }
    const f = folderUnder(e, dragItem);
    if (f) { const n = surface.querySelector('.icon[data-id="' + f.id + '"]'); if (n) n.classList.add('drop-target'); }
  }
  function clearDropTargets() { surface.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target')); }
  function hit(node, e) {
    const r = node.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  // ---------- open / run ----------
  // A touch double-tap can reach us TWICE: our own two-tap detector in
  // pointerup fires, and then the browser also synthesizes a dblclick — Android
  // Chrome dispatches it even though pointerdown was preventDefault'd (iOS
  // suppresses it, which is why the manual detector exists at all). Collapse the
  // pair so one gesture opens one tab; a deliberate re-open a moment later still
  // works because the window is short.
  let lastOpen = { id: null, t: 0 };
  // back: what opens the address instead of a new tab, for a person returning to an app (js/home-view.js backTo).
  function openItem(it, back) {
    const openTab = (url) => (back ? back(url) : root.open(url, '_blank'));
    const now = Date.now();
    if (lastOpen.id === it.id && now - lastOpen.t < 700) return;
    lastOpen = { id: it.id, t: now };
    if (it.kind === 'folder') return navTo(it.id);
    if (it.arriving) {
      const d = homeDefaults().find((x) => x.slug === it.arriving);
      if (d && d.system) root.open(gif.systemPage(d.system, store.dbName), '_blank'); else openArriving(it, d);
      return;
    }
    // Fast path — the common case. An app GIF's URL is known from its fileId, so
    // open it SYNCHRONOUSLY in the tap gesture. iOS/WebKit blocks window.open()
    // after any await, which is why double-tap and "Open" did nothing on iPhone.
    // (render() stashed it._isApp so we don't need to read the file first here.)
    if (it._sysPage) { openTab(it._sysPage); return; }
    if (it._identity && GifOS.identityUI && it.fileId !== GifOS.identity.FILE_ID) { GifOS.identityUI.openOlder(it.fileId); return; }   // put aside by this browser: asks for its passphrase
    if (it._identity && GifOS.identityUI) { GifOS.identityUI.manage(); return; }   // My identity: its own sheet, nothing to run
    if (it._receipt) { root.open('receipt.html#id=' + encodeURIComponent(it.fileId) + nsParam('&db='), '_blank'); return; }
    if (it._isApp || back) {   // an app a person returns to ran here before: known to be one, though this Home may not have read its launcher yet
      openTab('run.html#id=' + encodeURIComponent(it.fileId) + nsParam('&db='));
      return;
    }
    // Non-app files (a plain image, or a whole-computer backup GIF) need the
    // bytes before we know what to do, so reserve the tab now (in-gesture) and
    // point it at the resolved URL once we've read the file.
    const win = root.open('', '_blank');
    // The tab shows a file, never the Home: it gets no handle back to this page.
    try { if (win) win.opener = null; } catch (e) { /* not ours to set */ }
    const go = (url) => { if (win && !win.closed) win.location.href = url; else root.open(url, '_blank'); };
    const bail = () => { try { if (win && !win.closed) win.close(); } catch (e) { /* already gone */ } };
    store.getFile(it.fileId).then(async (file) => {
      if (!file) { bail(); return; }
      if (isReceiptFile(file)) { go('receipt.html#id=' + encodeURIComponent(it.fileId) + nsParam('&db=')); return; }
      if (file.kind === 'gif' && file.isApp) {
        go('run.html#id=' + encodeURIComponent(it.fileId) + nsParam('&db='));
        return;
      }
      const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
      // A whole-desktop backup GIF is a COMPUTER IMAGE. Booting it runs that
      // computer in its own namespace (a computer inside this computer) and
      // touches nothing here; replacing this desktop is the destructive path.
      if (file.kind === 'gif') {
        const archive = await gif.decode(bytes);
        const m = archive ? gif.readManifest(archive) : null;
        if (archive && m && m.type === 'desktop' && archive.files['desktop.json']) {
          bail(); // this path is a modal (a fresh gesture), not the reserved tab
          showConfirm(dt('desktop.computer.title'),
            dt('desktop.computer.body', { name: escapeHtml(dispName(it.name)) }),
            [
              { label: dt('desktop.computer.boot'), fn: () => root.open('boot.html#id=' + encodeURIComponent(it.fileId) + nsParam('&from='), '_blank') },
              { label: dt('desktop.computer.replace'), danger: true, fn: () => restoreDesktop(archive) },
            ]);
          return;
        }
      }
      // Any other plain file opens in its own tab only as the picture its bytes
      // are (GIF, PNG, JPEG, WebP), never as the type its record claims: a
      // blob: URL that renders as a page would run as this site. Anything
      // else is saved to the device instead.
      const type = gif.rasterType(bytes);
      if (!type) { bail(); triggerDownload(bytes, it.name || file.name || 'file', 'application/octet-stream'); return; }
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      go(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }).catch(bail);
  }

  // An app opened while it is still arriving: brought now, ahead of the rest, then opened, whichever of the tap and the
  // app comes first. The tab is reserved in the gesture (see openItem) and says what it waits for. It closes only when
  // the app cannot be had now: then the Home says so and offers another try; the app also arrives by itself later.
  function openArriving(it, d) {
    const win = root.open('', '_blank');
    if (win) sayGetting(win, dispName(it.name));
    Promise.resolve(d ? bringHome(d) : null).then(async () => {
      // Here = its icon waits no more, or (installed another way meanwhile) this Home holds a copy with an icon.
      const live = items.find((i) => i.id === it.id);
      let fileId = live && !live.arriving ? live.fileId : null;
      if (!fileId && d) {
        const [metas, rows] = await Promise.all([store.allFileMeta(), store.allItems()]).catch(() => [[], []]);
        const f = homeCopies(d, metas).find((x) => rows.some((i) => i.fileId === x.id));
        fileId = f ? f.id : null;
      }
      if (!fileId) {
        try { if (win) win.close(); } catch (e) { /* already gone */ }
        showConfirm(dt('desktop.arriving.title', { name: dispName(it.name) }), dt('desktop.arriving.body'),
          [{ label: dt('desktop.arriving.retry'), fn: () => openArriving(it, d) }]);
        return;
      }
      const url = 'run.html#id=' + encodeURIComponent(fileId) + nsParam('&db=');
      try { if (win) win.opener = null; } catch (e) { /* not ours to set */ }
      if (win && !win.closed) win.location.href = url; else root.open(url, '_blank');
    });
  }
  // The reserved tab while it waits: the words on the stage run.html opens an app over (runtime.js launch splash), never
  // a white page.
  function sayGetting(win, name) {
    try {
      const doc = win.document, line = doc.createElement('div');
      doc.title = name;
      doc.documentElement.lang = document.documentElement.lang;
      doc.documentElement.style.cssText = 'height:100%;background:#0a0a0f;color-scheme:dark';
      const vp = doc.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width, initial-scale=1'; doc.head.appendChild(vp);
      doc.body.style.cssText = 'margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#0a0a0f;color:#8f93a8;font:15px/1.5 system-ui,sans-serif;text-align:center';
      line.setAttribute('role', 'status'); line.style.padding = '0 16px';
      line.textContent = dt('desktop.arriving.getting', { name });
      doc.body.appendChild(line);
    } catch (e) { /* the words are a courtesy, never what the open waits on */ }
  }

  // ---------- import files (shared by OS drag-drop and the ＋ Add picker) -----
  async function importFiles(fileList, baseX, baseY) {
    let i = 0;
    for (const f of fileList) {
      const buf = new Uint8Array(await f.arrayBuffer());

      // A .zip becomes an App GIF: unpack its filesystem and pack it into a GIF.
      if (/\.zip$/i.test(f.name) || (GifOS.zip && GifOS.zip.looksLikeZip(buf))) {
        try {
          const files = await GifOS.zip.unpack(buf);
          const base = f.name.replace(/\.zip$/i, '');
          await createAppFromFiles(base, files, null);
        } catch (err) {
          showModal(dt('desktop.zip.failed'), escapeHtml(err.message || String(err)));
        }
        i++;
        continue;
      }

      const isGif = f.type.includes('gif') || /\.gif$/i.test(f.name);
      const { archive, m, isApp } = isGif ? await readIncoming(buf) : { archive: null, m: {}, isApp: false };

      // An identity GIF is opened (its passphrase or passkey) and merged into
      // this device's identity; the one in the Identity folder is then current.
      if (archive && m.type === 'identity' && GifOS.identityUI) {
        try { await GifOS.identityUI.openFile(buf); } catch (err) { showModal('Me & My Contacts', escapeHtml(err.message || String(err))); }
        await ensureIdentity();
        i++;
        continue;
      }

      // A folder bundle GIF unpacks into a live folder with all its children.
      if (archive && m.type === 'folder' && archive.files['folder.json']) {
        await unpackFolderBundle(buf, archive, m, baseX + i * 20, baseY + i * 20, currentFolder);
        i++;
        continue;
      }

      // A whole-desktop backup GIF gets offered as a restore, not an icon.
      if (archive && m.type === 'desktop' && archive.files['desktop.json']) {
        await new Promise((done) => {
          showConfirm(dt('desktop.backupFound.title'),
            dt('desktop.backupFound.body', { name: escapeHtml(dispName(f.name)) }),
            [
              { label: dt('desktop.backupFound.restore'), danger: true, fn: async () => { await restoreDesktop(archive); done(); } },
              { label: dt('desktop.backupFound.addFile'), fn: async () => { await addFileIcon(f.name, buf, isApp, m, baseX + i * 20, baseY + i * 20); done(); } },
            ], done);
        });
        i++;
        continue;
      }

      await addFileIcon(f.name, buf, isApp, m, baseX + i * 20, baseY + i * 20);
      i++;
    }
    render();
  }

  async function addFileIcon(name, buf, isApp, m, x, y) {
    const fileId = store.uid('file');
    await store.putFile(Object.assign({ id: fileId },
      gif.importMeta({ name, isApp: !!isApp, appId: m.appId || null, accent: m.accent || null }, buf), { bytes: buf }));
    await saveItem({ id: store.uid('item'), kind: 'file', fileId, name,
      parent: currentFolder, iconSize: 64 }, { at: { x, y } });
    await load();
  }

  // ---------- drop files from the OS ----------
  ['dragenter', 'dragover'].forEach((ev) => surface.addEventListener(ev, (e) => { e.preventDefault(); surface.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach((ev) => surface.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || e.target === surface) surface.classList.remove('dragover'); }));
  surface.addEventListener('drop', async (e) => {
    e.preventDefault();
    // Content coordinates (offsetX/Y would be relative to whatever icon was
    // under the cursor, and ignores how far the surface is scrolled).
    const r = surface.getBoundingClientRect();
    await importFiles(Array.from(e.dataTransfer.files || []),
      e.clientX - r.left + surface.scrollLeft, e.clientY - r.top + surface.scrollTop);
  });

  // Soft reminder that the whole surface is a drop zone (pointer devices only;
  // hidden while the empty-desktop hint is doing the explaining).
  const dropHint = document.createElement('div');
  dropHint.className = 'drop-hint';
  dropHint.textContent = 'drop files anywhere to add them'; // English until the catalog loads; paintStaticText() sets the reader's words
  document.body.appendChild(dropHint);

  // ---------- endless scroll ----------
  // The Home Screen scrolls down forever: a sentinel keeps one screenful of
  // empty space below the lowest icon, and chasing the bottom edge grows it —
  // scroll as far as you like, park icons anywhere, positions persist.
  const extent = document.createElement('div');
  extent.className = 'extent';
  extent.style.cssText = 'position:absolute;width:1px;height:1px;pointer-events:none;';
  surface.appendChild(extent);
  function updateExtent() {
    let maxY = 0;
    for (const it of items) if ((it.parent || null) === currentFolder) maxY = Math.max(maxY, it.y || 0);
    extent.style.top = (maxY + GRID.rowPitch + Math.max(240, surface.clientHeight - GRID.rowPitch)) + 'px';
  }
  surface.addEventListener('scroll', () => {
    const extTop = parseInt(extent.style.top, 10) || 0;
    if (surface.scrollTop + surface.clientHeight > extTop - 80) {
      extent.style.top = (extTop + Math.max(300, surface.clientHeight)) + 'px';
    }
  });

  // ---------- menus (context menu + system menus share one dropdown) ----------
  let ctxEl = null;
  function closeContext() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
  function buildMenu(x, y, entries) {
    closeContext();
    const menu = document.createElement('div');
    menu.className = 'ctx';
    menu.style.left = Math.min(x, root.innerWidth - 200) + 'px';
    menu.style.top = y + 'px';
    for (const entry of entries) {
      if (entry === 'sep') { const s = document.createElement('div'); s.className = 'sep'; menu.appendChild(s); continue; }
      const b = document.createElement('button');
      b.textContent = entry.label;
      if (entry.cls) b.className = entry.cls;
      b.onclick = () => { closeContext(); entry.fn(); };
      menu.appendChild(b);
    }
    document.body.appendChild(menu);
    ctxEl = menu;
  }
  function menuUnder(anchorEl, entries) {
    const r = anchorEl.getBoundingClientRect();
    buildMenu(r.left, r.bottom + 4, entries);
  }

  function isInTrash(it) {
    let p = it.parent || null, hops = 0;
    // A parent cycle (two folders inside each other — a crafted backup, or
    // two tabs dragging at once) must not pin the tab in this loop forever.
    while (p && hops++ < 256) {
      if (p === TRASH_ID) return true;
      const parent = items.find((i) => i.id === p);
      p = parent ? (parent.parent || null) : null;
    }
    return false;
  }

  function showContextMenu(e, it) {
    let entries;
    if (it && it.id === TRASH_ID) {
      entries = [
        { label: dt('desktop.menu.open'), fn: () => openItem(it) },
        { label: dt('desktop.menu.emptyTrash'), cls: 'danger', fn: emptyTrash },
      ];
    } else if (it && isInTrash(it)) {
      entries = [
        { label: dt('desktop.menu.putBack'), fn: () => restoreFromTrash(it) },
        'sep',
        { label: dt('desktop.menu.deletePerm'), cls: 'danger', fn: () => confirmDeletePermanently(it) },
      ];
    } else if (it) {
      entries = [
        { label: dt('desktop.menu.open'), fn: () => openItem(it) },
        ...(it._isApp
          ? (it.passkey
              ? [{ label: dt('desktop.menu.removeLock'), fn: () => unlockItem(it) }]
              : [{ label: dt('desktop.menu.lock'), fn: () => lockItem(it) }])
          : []),
        // Files AND folders are GIFs → both download (folders as a bundle) and sign.
        ...(it.fileId && !it.arriving ? [{ label: it.kind === 'folder' ? dt('desktop.menu.downloadFolder') : dt('desktop.menu.download'), fn: () => downloadItem(it) }] : []),
        ...(it.fileId && signableFiles.has(it.fileId)
          ? (signedFiles.has(it.fileId)
              ? [{ label: dt('desktop.menu.verify'), fn: () => verifyItem(it) }, { label: dt('desktop.menu.resign'), fn: () => signItem(it) }]
              : [{ label: dt('desktop.menu.sign'), fn: () => signItem(it) }])
          : []),
        { label: dt('desktop.menu.rename'), fn: () => beginRename(it) },
        // The discoverable way in on a phone: icons don't move until you ask.
        { label: dt('desktop.menu.arrange'), fn: () => setArrangeMode(true) },
        { label: dt('desktop.menu.bigger'), fn: () => resizeIcon(it, +16) },
        { label: dt('desktop.menu.smaller'), fn: () => resizeIcon(it, -16) },
        'sep',
        { label: dt('desktop.menu.toTrash'), cls: 'danger', fn: () => moveToTrash(it) },
      ];
    } else {
      entries = [
        { label: dt('desktop.menu.newFolder'), fn: () => newFolder(e.offsetX, e.offsetY) },
        { label: dt('desktop.menu.addFiles'), fn: () => fileInput.click() },
        { label: dt('desktop.menu.arrange'), fn: () => setArrangeMode(true) },
      ];
    }
    buildMenu(e.clientX, e.clientY, entries);
  }
  surface.addEventListener('contextmenu', (e) => { if (e.target === surface) { e.preventDefault(); showContextMenu(e, null); } });
  window.addEventListener('pointerdown', (e) => { if (ctxEl && !ctxEl.contains(e.target)) closeContext(); });

  // ---------- item ops ----------
  // A file's shareable bytes: for a GifOS app with saved state, fold the state
  // in with repack() — swaps ONLY the embedded filesystem block, every pixel
  // and artwork byte stays intact. Everything else exports as-is.
  async function exportBytes(fileId, opts) {
    const file = await store.getFile(fileId);
    if (!file) return null;
    // The identity file leaves only through its own export layer (GifOS.identity.fileBytes: the sealed file as it is now,
    // refused over Remote Control), never as raw stored bytes, a folder bundle included.
    if (fileId === (GifOS.identity && GifOS.identity.FILE_ID) || isIdentityFile(file)) {
      try { return GifOS.identity ? { bytes: await GifOS.identity.fileBytes(fileId), file } : null; } catch (e) { return null; }
    }
    let bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    const locked = !!(opts && opts.locked);
    const key = opts && opts.key;
    // A clean copy ("without my data"): the app as it came, no saved state.
    if (opts && opts.clean) {
      if (file.isApp && gif.stripState) { try { bytes = await gif.stripState(bytes); } catch (e) { /* keep raw bytes */ } }
      return { bytes, file };
    }
    // A locked app's private data stays sealed unless this call presented a
    // passkey (opts.key). Folding live state without that would leak.
    if (locked && !key) return { bytes, file };
    if (file.isApp && gif.repack) {
      try {
        let state = await store.getState(fileId);
        if (key && GifOS.lock && GifOS.lock.isSealed(state)) state = await GifOS.lock.openState(state, key);
        if (key && GifOS.lock) {
          const opened = await GifOS.lock.unwrapGif(bytes, key);
          bytes = opened.bytes;
        }
        if (state && state.collections && Object.keys(state.collections).length) {
          const archive = await gif.decode(bytes);
          if (archive && archive.files) {
            const out = {};
            for (const p in archive.files) {
              if (p.startsWith('.state/') || p.startsWith('.lock/')) continue;
              out[p] = archive.files[p];
            }
            out['.state/db.json'] = gif.textToBytes(store.packJSON(state)); // binary-safe: media blobs survive
            bytes = await gif.repack(bytes, out);
          }
        }
      } catch (e) { /* fall back to the raw stored bytes */ }
    }
    // Every GIF GifOS hands out carries the modding guide (llms.txt): add it to an app packed before it existed. Signed GIFs stay byte-identical.
    if (file.isApp && gif.addRemixDoc && !locked) bytes = await gif.addRemixDoc(bytes);
    return { bytes, file };
  }
  // One file handed to the browser to save at a time. Its address stays good until the next download starts or the
  // page goes: a browser that asks first ("Do you want to download...?") reads the bytes only after the tap, which a
  // two-second revoke used to beat, failing the download.
  let handedUrl = null;
  function handOut(blob, name) {
    if (handedUrl) { try { URL.revokeObjectURL(handedUrl); } catch (e) { /* gone */ } }
    const url = handedUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
  }
  window.addEventListener('pagehide', () => { if (handedUrl) { try { URL.revokeObjectURL(handedUrl); } catch (e) { /* gone */ } handedUrl = null; } });
  function triggerDownload(bytes, name, mime) {
    handOut(new Blob([bytes], { type: mime || 'image/gif' }), /\.[a-z0-9]+$/i.test(name) ? name : name + '.gif');
  }
  // Download a file's GIF straight from storage — no need to open the app first.
  // Downloading a FOLDER packs a self-contained bundle: the folder's own GIF
  // with every child inside it (apps carrying their live state), recursively.
  async function downloadItem(it) {
    if ((it.id === IDENTITY_ITEM || it._identity) && GifOS.identityUI) { await (it.fileId === GifOS.identity.FILE_ID ? GifOS.identityUI.save() : GifOS.identityUI.saveOlder(it.fileId)); return; }   // the sealed file; the first time it asks how it should open
    if (it.kind === 'folder') {
      // Ask once when anything inside carries saved data; the answer covers every child.
      let clean = false;
      if (await folderHasData(it)) {
        const act = await GifOS.lock.showSheet('exportData', (it.name || 'Folder').replace(/\.gif$/i, ''));
        if (act === 'cancel') return;
        clean = act === 'alt';
      }
      const bytes = await packFolderBundle(it, clean);
      if (bytes) triggerDownload(bytes, (it.name || 'Folder') + '.gif', 'image/gif');
      return;
    }
    const locked = !!(it.passkey && GifOS.lock);
    if (locked) {
      const name = (it.name || 'App').replace(/\.gif$/i, '');
      const act = await GifOS.lock.showSheet('export', name, GifOS.lock.lockKind(it.passkey));
      if (act === 'cancel') return;
      if (act === 'ok') {
        try {
          const key = await GifOS.lock.keyFor(it.passkey, name);
          if (!key) return;
          const ex = await exportBytes(it.fileId, { locked: true, key });
          if (ex) triggerDownload(ex.bytes, it.name || ex.file.name || 'download', ex.file.mime);
        } catch (e) {
          showModal(dt('desktop.download.unlockFailed'), escapeHtml(e && e.message || String(e)));
        }
        return;
      }
      // Download without private data — animation + app code, no .state/.lock.
      try {
        const ex = await exportBytes(it.fileId, { locked: true });
        if (!ex) return;
        triggerDownload(await gif.stripState(ex.bytes), it.name || ex.file.name || 'download', ex.file.mime);
      } catch (e) {
        showModal(dt('desktop.download.failed'), escapeHtml(e && e.message || String(e)));
      }
      return;
    }
    // A plain app with saved data: with my data (today's export) or a clean copy.
    let clean = false;
    if (await fileHasData(it.fileId)) {
      const act = await GifOS.lock.showSheet('exportData', (it.name || 'App').replace(/\.gif$/i, ''));
      if (act === 'cancel') return;
      clean = act === 'alt';
    }
    const ex = await exportBytes(it.fileId, clean ? { clean: true } : undefined);
    if (ex) triggerDownload(ex.bytes, it.name || ex.file.name || 'download', ex.file.mime);
  }
  // Does this app hold saved data worth choosing about? (Nothing to choose = no sheet.)
  async function fileHasData(fileId) {
    try {
      const file = await store.getFile(fileId);
      if (!file || !file.isApp) return false;
      const st = await store.getState(fileId);
      return !!(st && st.collections && Object.keys(st.collections).length);
    } catch (e) { return false; }
  }
  async function folderHasData(folderIt) {
    for (const kid of items.filter((i) => i.parent === folderIt.id)) {
      if (kid.kind === 'folder' ? await folderHasData(kid) : (kid.fileId && !kid.passkey && await fileHasData(kid.fileId))) return true;
    }
    return false;
  }

  // ---------- folder bundles (folders ARE GIFs) ----------
  // Pack: folder's own GIF artwork + folder.json (layout + per-child metadata)
  // + files/<n> (each child's shareable bytes; nested folders recurse into
  // bundles of their own). One GIF = the whole folder, hand it to anyone.
  async function packFolderBundle(folderIt, clean) {
    const payload = { 'manifest.json': JSON.stringify({ gifos: '1.0', type: 'folder', name: folderIt.name }) };
    const list = [];
    let n = 0;
    for (const kid of items.filter((i) => i.parent === folderIt.id)) {
      const path = 'files/' + (n++);
      const base = { name: kid.name, x: kid.x, y: kid.y, iconSize: kid.iconSize || 64, file: path };
      if (kid.kind === 'folder') {
        payload[path] = await packFolderBundle(kid, clean);
        list.push(Object.assign(base, { kind: 'folder' }));
      } else {
        const ex = await exportBytes(kid.fileId, kid.passkey ? { locked: true } : clean ? { clean: true } : undefined);
        if (!ex) { n--; continue; }
        payload[path] = ex.bytes;
        list.push(Object.assign(base, {
          kind: 'file', fileKind: ex.file.kind, mime: ex.file.mime,
          isApp: !!ex.file.isApp, appId: ex.file.appId || null, accent: ex.file.accent || null, arrived: ex.file.arrived || undefined,
        }));
      }
    }
    payload['folder.json'] = JSON.stringify({ v: 1, items: list });
    const shell = folderIt.fileId ? await store.getFile(folderIt.fileId) : null;
    if (shell) {
      const shellBytes = shell.bytes instanceof Uint8Array ? shell.bytes : new Uint8Array(shell.bytes);
      try { return await gif.repack(shellBytes, payload); } catch (e) { /* shell not repackable */ }
    }
    return gif.encode(payload, { accent: accentFor(folderIt.name) });
  }
  // Unpack: recreate the live folder (its GIF keeps the artwork, children
  // stripped from the payload) and hydrate every child — recursively.
  async function unpackFolderBundle(bundleBytes, archive, m, x, y, parent) {
    const name = m.name || 'Folder';
    let shellBytes = bundleBytes;
    try { shellBytes = await gif.repack(bundleBytes, { 'manifest.json': JSON.stringify({ gifos: '1.0', type: 'folder', name }) }); }
    catch (e) { /* keep full bundle bytes as the shell */ }
    const fileId = store.uid('file');
    await store.putFile({ id: fileId, name: name + '.gif', bytes: shellBytes, kind: 'gif', isApp: false, mime: 'image/gif' });
    const folderId = store.uid('item');
    await saveItem({ id: folderId, kind: 'folder', name, parent: parent || null, iconSize: 64, fileId },
      { at: { x, y } });
    let fj = null;
    try { fj = JSON.parse(bytesToText(archive.files['folder.json'])); } catch (e) { /* empty folder bundle */ }
    for (const entry of (fj && fj.items) || []) {
      const data = archive.files[entry.file];
      if (!data) continue;
      if (entry.kind === 'folder') {
        const subArchive = await gif.decode(data);
        const subM = subArchive ? (gif.readManifest(subArchive) || {}) : {};
        if (subArchive && subM.type === 'folder') {
          await unpackFolderBundle(data, subArchive, subM, entry.x || GRID.origin, entry.y || GRID.origin, folderId);
        }
      } else {
        const fid = store.uid('file');
        // The bundle's own claims (kind, mime, built-in) are not trusted: the
        // one import shape reads them from the bytes.
        await store.putFile(Object.assign({ id: fid }, gif.importMeta({ name: entry.name, isApp: entry.isApp, appId: entry.appId, accent: entry.accent, arrived: entry.arrived }, data), { bytes: data }));
        // An entry with no saved cell aims at the folder's origin — which is
        // the up-hole's cell, and shared by every other such entry. saveItem
        // spreads them instead of stacking the whole bundle on one square.
        await saveItem({ id: store.uid('item'), kind: 'file', fileId: fid, name: entry.name,
          parent: folderId, iconSize: entry.iconSize || 64 },
        { at: { x: entry.x || GRID.origin, y: entry.y || GRID.origin } });
      }
    }
    await load();
  }
  async function resizeIcon(it, delta) {
    it.iconSize = Math.max(32, Math.min(160, (it.iconSize || 64) + delta));
    await saveItem(it); render();              // stays put; only its size changed
  }
  async function moveToTrash(it) {
    if (it.id === TRASH_ID) return;
    if (isIdentityItem(it)) { { const g = GifOS.i18n; const tt = (k, fb) => { try { const v = g && g.t('identity.' + k); if (v && v !== 'identity.' + k) return v; } catch (e) {} return fb; }; (g && g.load ? Promise.resolve(g.load('identity')).catch(() => {}) : Promise.resolve()).then(() => showModal(tt('trashTitle', 'Me & My Contacts stays here'), tt('trashBody', 'This file holds your personal room, your private rooms and your contacts. It cannot go to the Trash.'))); }; return; }
    await saveItem(it, { into: TRASH_ID });
    await load(); render();
  }
  async function restoreFromTrash(it) {
    await saveItem(it, { into: null });
    await load(); render();
  }
  function descendantsOf(id) {
    const out = [];
    const seen = new Set([id]); // a parent cycle would recurse without end
    const walk = (pid) => {
      for (const c of items.filter((i) => i.parent === pid)) { if (seen.has(c.id)) continue; seen.add(c.id); out.push(c); walk(c.id); }
    };
    walk(id);
    return out;
  }
  async function purgeItem(it) {
    if (it.fileId) {
      await store.deleteFile(it.fileId);
      await store.deleteState(it.fileId);
      await store.deleteState(it.fileId + '::session');
      if (store.deleteAssets) await store.deleteAssets(it.fileId).catch(() => {}); // cached model weights go with the icon
      if (blobUrls.has(it.fileId)) { URL.revokeObjectURL(blobUrls.get(it.fileId)); blobUrls.delete(it.fileId); }
    }
    await store.deleteItem(it.id);
  }
  // What a set of doomed icons is holding in cached downloads, in words — 0
  // for everything except a Provider, and hundreds of megabytes for those. A
  // player deleting a model has no other way to learn the space came back, and
  // "did that actually remove the 800 MB?" is exactly the doubt that makes
  // people delete it twice.
  async function freedBytesLine(doomed) {
    if (!store.assetBytes) return '';
    let total = 0;
    for (const d of doomed) if (d.fileId) total += (await store.assetBytes(d.fileId).catch(() => 0)) || 0;
    if (!total) return '';
    // KB matters here: rounding a small cache to "0 MB" would turn the
    // reassurance into a puzzle.
    const size = total >= 1e9 ? sizeIn(total / 1e9, 'GB', 2)
      : total >= 1e6 ? sizeIn(Math.round(total / 1e6), 'MB', 0)
        : sizeIn(Math.max(1, Math.round(total / 1e3)), 'KB', 0);
    return dt('desktop.trash.freed', { size });
  }

  async function confirmDeletePermanently(it) {
    const doomed = [it, ...descendantsOf(it.id)];
    const freed = await freedBytesLine(doomed);
    showConfirm(dt('desktop.trash.deleteTitle'),
      (doomed.length > 1 ? dt('desktop.trash.deleteBodyMore', { name: escapeHtml(dispName(it.name)), n: doomed.length - 1 }) : dt('desktop.trash.deleteBody', { name: escapeHtml(dispName(it.name)) })) + freed,
      [{ label: dt('desktop.trash.deleteForever'), danger: true, fn: async () => {
        for (const d of doomed) await purgeItem(d);
        await load(); render();
      } }]);
  }
  async function emptyTrash() {
    const doomed = items.filter((i) => isInTrash(i));
    if (!doomed.length) { showModal(dt('desktop.trash.emptyTitle'), dt('desktop.trash.nothing')); return; }
    // A Provider dragged to the Trash still holds its weights until this
    // moment — the Trash is a holding pen, not a delete — so this is where
    // the reclaimed gigabyte gets announced.
    const freed = await freedBytesLine(doomed);
    showConfirm(dt('desktop.trash.emptyAsk'),
      dt('desktop.trash.emptyBody', { n: doomed.length }) + freed,
      [{ label: dt('desktop.menu.emptyTrash'), danger: true, fn: async () => {
        for (const d of doomed) await purgeItem(d);
        await load(); render();
      } }]);
  }
  async function newFolder(x, y) {
    const it = await createFolder(dt('desktop.folder.newName'), currentFolder, x || GRID.origin, y || GRID.origin);
    await load(); await render(); // paint the icon first, then offer the name
    beginRename(it);
  }
  // Rename happens in a MODAL, not inline under the icon (user decision
  // 2026-08-02): the inline input inherited the icon label's size, which is
  // unusably tiny on a phone screen. Same commit semantics as before — empty
  // input keeps the old name, Escape/cancel changes nothing.
  function beginRename(it) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal';
    box.innerHTML = '<h3>' + escapeHtml(dt('desktop.rename.title')) + '</h3>';
    const input = document.createElement('input');
    input.type = 'text'; input.className = 'rename-input'; input.value = dispName(it.name);   // the .gif is kept internally and re-added on save
    // 16px floor: anything smaller makes iOS Safari zoom the page on focus.
    input.style.cssText = 'width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;margin:6px 0 2px;';
    box.appendChild(input);
    const row = document.createElement('div'); row.className = 'modal-actions';
    const okBtn = document.createElement('button'); okBtn.textContent = dt('desktop.rename.title');
    const cancel = document.createElement('button'); cancel.textContent = dt('desktop.common.cancel'); cancel.className = 'ghost';
    row.appendChild(okBtn); row.appendChild(cancel);
    box.appendChild(row); bg.appendChild(box);
    const commit = async () => {
      { const typed = dispName(input.value.trim()); if (typed) it.name = (/\.gif$/i.test(it.name) ? typed + '.gif' : typed); }
      await saveItem(it);                      // stays put; only its name changed
      // keep a folder GIF's embedded manifest in sync with its display name
      if (it.kind === 'folder' && it.fileId) {
        const rec = await store.getFile(it.fileId);
        if (rec) {
          const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
          try {
            const renamed = await gif.repack(bytes, { 'manifest.json': JSON.stringify({ gifos: '1.0', type: 'folder', name: it.name }) });
            await store.putFile(Object.assign({}, rec, { name: it.name + '.gif', bytes: renamed }));
            if (blobUrls.has(it.fileId)) { URL.revokeObjectURL(blobUrls.get(it.fileId)); blobUrls.delete(it.fileId); }
          } catch (e) { /* not repackable — keep the old gif */ }
        }
      }
      render();
    };
    const done = (save) => {
      if (bg._done) return;
      bg._done = true;
      if (bg._dlg) bg._dlg.close(); else bg.remove();
      if (save) commit(); else render();
    };
    okBtn.onclick = () => done(true);
    cancel.onclick = () => done(false);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } });
    const dlg = armDialog(bg, box, { label: dt('desktop.rename.title'), initial: input, onEscape: () => done(false) });
    bg._dlg = dlg;
    input.select();
    bg.addEventListener('click', (e) => { if (e.target === bg) done(false); });
  }

  // ---------- whole-desktop backup/restore: your computer as ONE GIF ----------
  async function backupDesktop() {
    try { return await backupDesktopInner(); }
    catch (e) {
      // A backup that did not happen must SAY so — past the JSON/base64
      // string ceiling this rejected silently, and "Back up first, then
      // erase" went on as if a file had been saved.
      showModal(dt('desktop.backup.failedTitle'), dt('desktop.backup.failedBody', { error: escapeHtml(String(e && e.message || e)) }));
      throw e;
    }
  }
  async function backupDesktopInner() {
    const [allItems, allFiles, allStates] = await Promise.all([store.allItems(), store.allFiles(), store.allStates()]);
    const archive = {
      'manifest.json': JSON.stringify({ gifos: '1.0', type: 'desktop', name: 'GifOS Desktop Backup', version: VERSION, savedAt: store.nowISO() }),
      // Binary-safe: an app's state may hold Uint8Array media bytes (My Media),
      // which a plain JSON.stringify would mangle — so pack the states with the
      // shared binary-aware serializer.
      'desktop.json': store.packJSON({
        items: allItems,
        states: allStates,
        fileMeta: allFiles.map((f) => ({ id: f.id, name: f.name, kind: f.kind, isApp: f.isApp, appId: f.appId, accent: f.accent, mime: f.mime })),
      }),
    };
    for (const f of allFiles) {
      archive['files/' + f.id] = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
    }
    const bytes = await gif.encode(archive, { accent: [123, 92, 255] });
    handOut(new Blob([bytes], { type: 'image/gif' }), 'gifos-desktop.gif');
  }

  function sanitizeItems(list) {
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) continue;
      const it = {};
      for (const k of Object.keys(raw)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; it[k] = raw[k]; }
      out.push(it);
    }
    const byId = new Map(out.map((i) => [i.id, i]));
    const rooted = (it) => { let p = it.parent || null, hops = 0; while (p && hops++ < 256) { const n = byId.get(p); if (!n) return true; p = n.parent || null; } return !p; };
    for (const it of out) if (!rooted(it)) it.parent = null; // a cycle member is re-homed at the root rather than lost
    return out;
  }
  async function restoreDesktop(archive) {
    const dj = store.unpackJSON(gif.bytesToText(archive.files['desktop.json']));
    await store.clearAll();
    for (const m of dj.fileMeta || []) {
      const bytes = archive.files['files/' + m.id];
      if (bytes && m && typeof m.id === 'string' && m.id) await store.putFile(Object.assign({ id: m.id }, gif.importMeta(m, bytes), { bytes }));
    }
    // THE one sanctioned raw write: a backup is restored verbatim, layout and
    // all. saveItem cannot help here anyway — clearAll() has just emptied the
    // store while `items` still holds the OLD desktop, so every free-cell
    // search would be answered against a list that no longer exists.
    // Verbatim, but not blind: an item is an object with a string id, carries
    // no prototype-member keys, and its parent chain ends at the root — a
    // cycle in a backup would otherwise hang every trash walk for good.
    for (const it of sanitizeItems(dj.items || [])) await store.putItem(it);
    for (const s of dj.states || []) await store.setState(s.fileId, s.state);
    for (const url of blobUrls.values()) URL.revokeObjectURL(url);
    blobUrls.clear();
    currentFolder = null; selectedId = null;
    await load(); await ensureSystemItems(); render();
    showModal(dt('desktop.restore.doneTitle'), dt('desktop.restore.doneBody'));
  }

  // ---------- modals ----------
  // One keyboard path for every sheet: Tab stays inside the top dialog, Escape
  // runs that dialog's dismiss, and the page behind is inert while one is open.
  function dialogFocusables(root) {
    const sel = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
    return [...root.querySelectorAll(sel)].filter((el) => {
      if (el.tabIndex < 0) return false;
      if (el.closest('[hidden]')) return false;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      return true;
    });
  }
  function topModalBg() {
    const all = [...document.querySelectorAll('.modal-bg')].filter((m) => m.style.display !== 'none' && !m.hidden);
    return all.length ? all[all.length - 1] : null;
  }
  function syncDialogInert() {
    const open = [...document.querySelectorAll('.modal-bg')].filter((m) => m.style.display !== 'none' && !m.hidden);
    document.querySelectorAll('#desktop, .menubar, .arrange-bar').forEach((el) => {
      if (open.length) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
    document.querySelectorAll('.modal-bg .modal').forEach((box) => box.removeAttribute('inert'));
    if (open.length > 1) open.slice(0, -1).forEach((bg) => {
      const box = bg.querySelector('.modal');
      if (box) box.setAttribute('inert', '');
    });
  }
  let dialogKeyBound = false;
  function ensureDialogKeys() {
    if (dialogKeyBound) return;
    dialogKeyBound = true;
    document.addEventListener('keydown', (e) => {
      const bg = topModalBg();
      if (!bg) return;
      const box = bg.querySelector('.modal');
      if (!box) return;
      if (e.key === 'Escape') {
        if (!bg._onEscape) return;
        e.preventDefault();
        e.stopPropagation();
        bg._onEscape();
      } else if (e.key === 'Tab') {
        const list = dialogFocusables(box);
        if (!list.length) { e.preventDefault(); return; }
        const i = list.indexOf(document.activeElement);
        const next = e.shiftKey
          ? (i <= 0 ? list[list.length - 1] : list[i - 1])
          : (i < 0 || i === list.length - 1 ? list[0] : list[i + 1]);
        e.preventDefault();
        next.focus();
      }
    }, true);
  }
  function armDialog(bg, box, opts) {
    opts = opts || {};
    ensureDialogKeys();
    box.setAttribute('role', opts.role || 'dialog');
    box.setAttribute('aria-modal', 'true');
    if (opts.label) box.setAttribute('aria-label', opts.label);
    else {
      const h = box.querySelector('h3');
      if (h) {
        if (!h.id) h.id = 'dlg-h-' + Math.random().toString(36).slice(2, 8);
        box.setAttribute('aria-labelledby', h.id);
      }
    }
    const opener = opts.returnFocus || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
    const close = () => {
      if (bg._closed) return;
      bg._closed = true;
      bg.remove();
      syncDialogInert();
      if (opener && opener.focus && document.contains(opener)) { try { opener.focus(); } catch (err) {} }
      if (opts.onClose) opts.onClose();
    };
    bg._onEscape = opts.onEscape === false ? null : () => { if (opts.onEscape) opts.onEscape(); else close(); };
    bg._close = close;
    document.body.appendChild(bg);
    syncDialogInert();
    setTimeout(() => {
      let el = null;
      if (opts.initial && opts.initial.focus) el = opts.initial;
      else if (typeof opts.initial === 'string') el = box.querySelector(opts.initial);
      if (!el) el = dialogFocusables(box)[0];
      if (el && el.focus) { try { el.focus(); } catch (err) {} }
    }, 0);
    return { close };
  }
  function showModal(title, msgHtml) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal';
    box.innerHTML = '<h3>' + escapeHtml(title) + '</h3><p>' + msgHtml + '</p>';
    const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = dt('desktop.common.ok');
    box.appendChild(ok);
    bg.appendChild(box);
    const dlg = armDialog(bg, box);
    const shut = () => dlg.close();
    ok.onclick = shut;
    bg.addEventListener('click', (e) => { if (e.target === bg) shut(); });
  }
  // A modal that REPORTS while something long runs, and closes itself when it
  // is done. No OK button and no click-away: there is nothing yet to accept,
  // and dismissing it would hide the only sign that the tab is still working.
  // say() replaces the line; the bar is fed a fraction, or null for a phase
  // with nothing to count (which MOVES rather than parking at a number).
  function showBusy(title, msgHtml) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal"><h3>' + escapeHtml(title) + '</h3><p class="busy-say">' + (msgHtml || '') +
      '</p><div class="busy-bar busy"><i></i></div></div>';
    const line = bg.querySelector('.busy-say'), bar = bg.querySelector('.busy-bar');
    const box = bg.querySelector('.modal');
    armDialog(bg, box, { onEscape: false, label: title });
    return {
      say(html, frac) {
        line.innerHTML = html;
        if (frac == null) { bar.classList.add('busy'); bar.firstChild.style.width = '100%'; }
        else { bar.classList.remove('busy'); bar.firstChild.style.width = Math.max(0, Math.min(100, Math.round(frac * 100))) + '%'; }
      },
      close() { bg.remove(); syncDialogInert(); },
      // Step aside for a question (a confirm raised mid-download) and come
      // back: the busy modal is the only sign the tab is working, so it is
      // hidden, not destroyed, and show() restores it with its text intact.
      hide() { bg.style.display = 'none'; syncDialogInert(); },
      show() { bg.style.display = ''; syncDialogInert(); },
    };
  }

  // Confirm with explicit action buttons. Cancel is always present and takes
  // the first focus, so a dangerous action is never the landing key.
  function showConfirm(title, msgHtml, buttons, onCancel, opts) {
    opts = opts || {};
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal';
    box.innerHTML = '<h3>' + escapeHtml(title) + '</h3><p>' + msgHtml + '</p>';
    const row = document.createElement('div'); row.className = 'modal-actions';
    const api = {};
    for (const btn of buttons) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = btn.label;
      if (btn.danger) b.className = 'danger';
      b.onclick = () => { api.close(); btn.fn(); };
      row.appendChild(b);
    }
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = dt('desktop.common.cancel'); cancel.className = 'ghost';
    cancel.id = 'confirm-cancel';
    cancel.onclick = () => { api.close(); if (onCancel) onCancel(); };
    row.appendChild(cancel);
    box.appendChild(row);
    bg.appendChild(box);
    const dlg = armDialog(bg, box, {
      role: opts.alert ? 'alertdialog' : 'dialog',
      initial: cancel,
      onEscape: () => cancel.click(),
    });
    api.close = dlg.close;
    bg.addEventListener('click', (e) => { if (e.target === bg) cancel.click(); });
  }

  const escapeHtml = (s) => GifOS.std.escapeHtml(s);
  // The one standard row-delete glyph (see button.row-del in desktop.css).
  const DEL_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';

  // The password-reveal EYE — same helper the meet page carries (kept
  // copy-identical, like the entry-page routers): every password field gets a
  // tap-to-show / tap-to-hide toggle. The focusin delegate catches fields
  // built after any explicit sweep (an api-add row) with no per-site wiring.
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
    inp.style.paddingRight = '3.2rem';
    inp.style.width = '100%';
    inp.style.boxSizing = 'border-box';
    const what = inp.getAttribute('aria-label') || inp.getAttribute('placeholder') || dt('desktop.pw.password');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pw-eye';
    if (inp.id) b.id = 'pweye-' + inp.id;
    const eyeLabel = (showing) => dt(showing ? 'desktop.pw.hide' : 'desktop.pw.show', { what });
    b.title = eyeLabel(false); b.setAttribute('aria-label', eyeLabel(false));
    b.style.cssText = 'position:absolute;right:0;top:50%;transform:translateY(-50%);background:none;border:none;padding:0;margin:0;color:var(--muted,#3a3a3f);cursor:pointer;line-height:0';
    b.innerHTML = PWEYE_SVG;
    b.onclick = () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.querySelector('.slash').style.display = show ? '' : 'none';
      b.title = eyeLabel(show);
      b.setAttribute('aria-label', b.title);
    };
    wrap.appendChild(b);
  }
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && t.type === 'password' && !t.__pwEye) { pwEye(t); t.focus(); } // re-focus: the wrap reparents (and so blurs) the field
  });

  // ---------- storage ----------
  // Persistent storage is requested automatically at boot — normal people
  // shouldn't have to know eviction exists. Details live in Settings→Advanced.
  // Sizes and times read in the system locale (GifOS.i18n): 1.2 MB, 1,2 MB.
  function sizeIn(v, unit, digits) {
    return GifOS.i18n ? GifOS.i18n.fmt.size(v, unit, digits) : v.toFixed(digits) + ' ' + unit;
  }
  function fmtBytes(n) {
    if (n >= 1e9) return sizeIn(n / 1e9, 'GB', 1);
    if (n >= 1e6) return sizeIn(n / 1e6, 'MB', 1);
    if (n >= 1e3) return sizeIn(n / 1e3, 'KB', 0);
    return sizeIn(n, 'B', 0);
  }
  function requestPersistence() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { /* unsupported */ }
  }

  // ---------- background (wallpaper) ----------
  const WALLPAPER_ID = 'sys_wallpaper';
  let wallpaperUrl = null;
  async function applyBackground() {
    let prefs = null;
    try { prefs = await store.getState('sys::prefs'); } catch (e) {}
    const bg = prefs && prefs.bg;
    if (bg && bg.image) {
      const rec = await store.getFile(WALLPAPER_ID);
      if (rec) {
        if (wallpaperUrl) URL.revokeObjectURL(wallpaperUrl);
        wallpaperUrl = URL.createObjectURL(new Blob([rec.bytes], { type: rec.mime || 'image/jpeg' }));
        surface.style.background = 'url(' + wallpaperUrl + ') center / cover no-repeat fixed';
        return;
      }
    }
    // A colour, only: prefs come back verbatim from a restored backup, and a
    // url(...) here would be a beacon fired on every paint.
    if (bg && typeof bg.color === 'string' && /^(#[0-9a-f]{3,8}|[a-z]{1,30}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\))$/i.test(bg.color.trim())) { surface.style.background = bg.color.trim(); return; }
    surface.style.background = '';   // the default CSS gradient
  }
  async function setBackgroundColor(color) {
    await store.setState('sys::prefs', { bg: { color } });
    applyBackground();
  }
  async function setBackgroundImage(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await store.putFile({ id: WALLPAPER_ID, name: file.name, bytes, kind: 'wallpaper', mime: file.type || 'image/jpeg' });
    await store.setState('sys::prefs', { bg: { image: true } });
    applyBackground();
  }
  async function resetBackground() {
    await store.setState('sys::prefs', { bg: null });
    await store.deleteFile(WALLPAPER_ID);
    applyBackground();
  }

  // ---------- system bar ----------
  const fileInput = document.getElementById('file-input');
  const restoreInput = document.getElementById('restore-input');
  const sysBtn = document.getElementById('sys-menu-btn');
  // A SITE'S BRANDING (GifOS.env.profile.branding; none on the public site): its name and logo on the menubar and the
  // tab, its accent on the name. The person's own theme still colors the rest of the Home Screen.
  (function brandBar() {
    const b = siteEnv().profile && siteEnv().profile.branding;
    const el = b && sysBtn && sysBtn.querySelector('.brand');
    if (!el) return;
    el.textContent = b.name || el.textContent;
    if (b.logo) { const img = document.createElement('img'); img.src = b.logo; img.alt = ''; img.style.cssText = 'height:1.15em;width:auto;vertical-align:-.2em;margin-right:.35em'; el.insertBefore(img, el.firstChild); }
    if (b.colors && b.colors.accent) el.style.color = b.colors.accent;
    if (b.name) document.title = b.name;
  })();
  const addBtn = document.getElementById('add-btn');

  // FULL SCREEN — the whole document, so the Home Screen takes the entire glass
  // and the browser's own chrome steps out of the way. The toggle stays hidden
  // where there is no element fullscreen to ask for (iPhone Safari);
  // gifos-fullscreen.js owns that judgement, and the same button is in the app
  // bar in run.html.
  if (GifOS.fullscreen) GifOS.fullscreen.attach(document.getElementById('fs-btn'), document.documentElement);

  sysBtn.addEventListener('click', () => menuUnder(sysBtn, [
    { label: dt('desktop.menu.about'), fn: () => showModal(dt('desktop.about.title', { version: VERSION }),
      dt('desktop.about.body', { repo: REPO_URL, issueUrl: issueUrl('About GifOS (desktop menu)') })) },
    'sep',
    // Where more apps come from. Also on the Home Screen as a launcher icon,
    // but an icon can be moved into a folder or trashed — the menu is the one
    // route to the store that a user can't misplace.
    ...(offers('store') ? [{ label: dt('desktop.menu.appStore'), fn: () => { location.href = storeHref(); } }] : []),
    ...(GifOS.homeView && GifOS.homeView.kit.hasTv() ? [{ label: 'GifOS.tv', fn: () => GifOS.homeView.kit.A.tv() }, 'sep'] : offers('store') ? ['sep'] : []),
    { label: dt('desktop.menu.arrange'), fn: () => setArrangeMode(true) },
    'sep',
    ...(GifOS.homeView && GifOS.homeView.available() ? [{ label: GifOS.homeView.menuLabel, fn: () => GifOS.homeView.pick() }, 'sep'] : []),
    { label: dt('desktop.menu.backup'), fn: backupDesktop },
    { label: dt('desktop.menu.restore'), fn: () => restoreInput.click() },
    'sep',
    { label: dt('desktop.menu.emptyTrash'), fn: emptyTrash },
    'sep',
    { label: dt('desktop.menu.settings'), fn: showSettings },
    // Erasing the whole computer now lives deep in Settings → Advanced, not on
    // this top-level menu, so it can't be triggered by an accidental tap.
  ]));

  // ---------- version: update nudge + pinning ----------
  // The check, the decision and the bar are js/gifos-update.js, shared with
  // every other page. The Home Screen's header bar says what is new and its
  // Update button updates right here: the same Home Screen, on the live
  // release. "What's new" opens Settings → Updates with the full notes. An
  // EMERGENCY release (version.json "emergency") moves an unpinned computer
  // at once; a computer pinned to a release or to edge is never moved, it
  // keeps the bar (and the pin banner).
  const updateBar = document.getElementById('update-bar');
  // The bar sits in the flow above the menu bar; the icon surface is placed
  // under the menu bar, so while the bar shows --updh moves it down by the
  // bar's height (and back when it is dismissed).
  if (updateBar) {
    const syncUpdh = () => {
      const h = updateBar.style.display !== 'none' ? Math.ceil(updateBar.getBoundingClientRect().height) : 0;
      document.documentElement.style.setProperty('--updh', h + 'px');
    };
    new MutationObserver(syncUpdh).observe(updateBar, { attributes: true, attributeFilter: ['style', 'class'], childList: true, subtree: true });
    if (root.ResizeObserver) new ResizeObserver(syncUpdh).observe(updateBar);
    syncUpdh();
  }
  let emergencyFloor = null;        // version.json.latestEmergency — releases under it move now
  let updateMoving = false;
  function updateInPlace() {
    if (updateMoving || !GifOS.update) return;
    updateMoving = true;
    noteHomeRelease(latestVersion);
    GifOS.update.go(latestVersion);
  }
  // TABS FOLLOW EACH OTHER. gifos_home_release is the release this computer's
  // Home Screen has moved to: written by Update in any tab, and by a Home
  // Screen that boots on the live release. Another tab on an older release
  // follows it (no second Update): at once while hidden or in the background
  // (the storage event), and when it comes back into view (followHome() on
  // the version check). Only the default channel follows; a Settings pin or
  // the edge build stays put, and so does a booted image.
  const HOME_RELEASE_KEY = 'gifos_home_release';
  const follows = () => store.dbName === 'gifos' && onSnapshot() && !attachedTo() && !!GifOS.update && VER_RE.test(String(VERSION));
  const VER_RE = /^\d+\.\d+\.\d+(\.\d+)?$/;
  function noteHomeRelease(v) {
    if (store.dbName !== 'gifos' || attachedTo() || !VER_RE.test(String(v))) return;
    try { if (localStorage.getItem(HOME_RELEASE_KEY) !== v) localStorage.setItem(HOME_RELEASE_KEY, v); } catch (e) {}
  }
  // Move to the release another tab moved to, when it is newer than this one.
  function followHome(v) {
    if (!follows()) return false;
    if (v === undefined) { try { v = localStorage.getItem(HOME_RELEASE_KEY); } catch (e) { v = null; } }
    if (!VER_RE.test(String(v || '')) || GifOS.update.cmpVer(v, VERSION) <= 0) return false;
    // Never past what version.json last said is live (a stale or hand-set key)
    if (versionChecked && GifOS.update.cmpVer(v, latestVersion) > 0) return false;
    latestVersion = v;
    updateInPlace();
    return true;
  }
  root.addEventListener('storage', (e) => {
    if (!e || e.key !== HOME_RELEASE_KEY || !e.newValue) return;
    // In view and in use: the update bar asks (the next check); a tab in the background moves now.
    let inUse = false;
    try { inUse = !document.hidden && document.hasFocus(); } catch (e2) {}
    // Newer than this tab's last version.json read: read it fresh, then follow (applyUpdateBar).
    if (!inUse && !followHome(e.newValue)) checkForUpdate().catch(() => {});
  });
  // tick: the minute check. A tab in view and in use is not moved under the person by it (the bar asks).
  function applyUpdateBar(tick) {
    const U = GifOS.update;
    if (!U) return;
    let d = U.decide({ version: VERSION, edge: runningEdge(), pinned: pinnedVersion(), latest: latestVersion, changelog, emergency: emergencyFloor });
    // On the live release: this is where the computer's Home Screen is now.
    if (!d && versionChecked && follows() && U.cmpVer(VERSION, latestVersion) === 0) noteHomeRelease(VERSION);
    // Another tab already updated to the live release: follow it, no second Update.
    if (d && !d.pinned) {
      let home = null;
      try { home = localStorage.getItem(HOME_RELEASE_KEY); } catch (e) {}
      let inUse = false;
      try { inUse = !!tick && !document.hidden && document.hasFocus(); } catch (e) {}
      if (!inUse && home && VER_RE.test(home) && U.cmpVer(home, d.latest) >= 0 && followHome(d.latest)) return;
    }
    if (d && d.emergency) {
      // Once per tab per release: a Home Screen that comes back still behind
      // shows the bar instead of reloading in a loop.
      let tried = null;
      try { tried = JSON.parse(sessionStorage.getItem('gifos_update_tried') || 'null'); } catch (e) {}
      if (!(tried && tried.to === d.latest && Date.now() - (+tried.at || 0) < 600000)) {
        try { sessionStorage.setItem('gifos_update_tried', JSON.stringify({ to: d.latest, at: Date.now() })); } catch (e) {}
        updateInPlace();
        return;
      }
    }
    // The pin banner already says "pinned, latest is vX" and offers the way
    // back; the update bar only adds to it for a critical release.
    if (d && d.pinned && !d.critical.length && document.getElementById('pin-head')) d = null;
    // A pinned computer changes build only by its own choice in Settings.
    U.paint(updateBar, d, d && (d.pinned
      ? { label: d.critical.length ? dt('desktop.update.seeChanged') : dt('desktop.update.whatsNew'), run: () => showSettings({ focus: 'version' }) }
      : { label: dt('desktop.update.now'), run: updateInPlace }),
    d && !d.pinned ? { run: () => showSettings({ focus: 'version' }) } : undefined);
  }

  // The whole computer — every HTML page, js/ module, css and theme file — is
  // served from a precached "shell" (sw.js). That's what makes airplane mode
  // work, and it's now CACHE-FIRST: a plain reload always hands you the SAME
  // installed build, so the computer is never updated behind your back. Updating
  // is the explicit action below. dropShellCaches() is the blunt fallback (used
  // when there's no controlling worker, and by Erase): delete the shell cache so
  // the next load re-fetches everything from the live site. (IndexedDB — your
  // apps/files — is untouched here; erasing handles that separately.)
  async function dropShellCaches() {
    try {
      if (root.caches && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.indexOf('gifos-shell-') === 0).map((k) => caches.delete(k)));
      }
    } catch (e) { /* CacheStorage unavailable — nothing to purge */ }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.update) await reg.update().catch(() => {});
      }
    } catch (e) { /* no SW — fine */ }
  }

  // Pull the ENTIRE new computer, on purpose. The computer is far more than
  // index.html, so a real update has to replace every shell asset. Two cases:
  //  - a newer worker is already WAITING (a new sw.js shipped) → tell it to take
  //    over; its install has precached the whole new shell, and activating sweeps
  //    the old cache.
  //  - otherwise (a deploy changed js/css/html but not sw.js, or the browser
  //    hasn't re-checked the worker yet) → ask the active worker to re-fetch every
  //    shell asset fresh, and wait for its ack.
  // Falls back to dropShellCaches() when nothing is controlling the page.
  function refreshShell() {
    let nav = null;
    try { nav = navigator.serviceWorker; } catch (e) {} // the READ throws where workers are disabled
    if (!(nav && nav.controller)) return dropShellCaches();
    return nav.getRegistration().catch(() => null).then((reg) => new Promise((resolve) => {
      let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
      const t = setTimeout(finish, 9000); // never hang the button on a stalled network
      if (reg && reg.waiting) {
        nav.addEventListener('controllerchange', () => { clearTimeout(t); finish(); }, { once: true });
        reg.waiting.postMessage({ type: 'gifos-apply-update' });
        return;
      }
      const onMsg = (e) => {
        if (e.data && e.data.type === 'gifos-shell-refreshed') { clearTimeout(t); nav.removeEventListener('message', onMsg); finish(); }
      };
      nav.addEventListener('message', onMsg);
      try { nav.controller.postMessage({ type: 'gifos-refresh-shell' }); } catch (e) { clearTimeout(t); finish(); }
    }));
  }
  // Can we actually reach the live site right now? Used to refuse a cache purge
  // while offline (which would strand the computer with nothing to boot).
  async function reachable() {
    try { const r = await fetch('/version.json?ts=' + Date.now(), { cache: 'no-store' }); return !!(r && r.ok); } catch (e) { return false; }
  }

  // localStorage keys we DELIBERATELY keep across a factory reset: device
  // display / accessibility prefs that aren't "computer content", and the user's
  // chosen version channel (pin / edge / release). Losing the text size on an
  // erase would be a real accessibility regression; losing the channel pin would
  // strand a user on a different build than they signed up for after the reset
  // re-seeds. Everything else in the gifos_* namespace is computer state and gets
  // swept (see eraseComputer).
  const ERASE_KEEP = new Set([
    'gifos_ui_scale', 'gifos_meet_bar', 'gifos_locale',
    'gifos_pin', 'gifos_channel', 'gifos_current', 'gifos_pin_until',
  ]);

  // Erase the WHOLE computer, not just the Home Screen data. clearAll() wipes
  // IndexedDB (every app, file and their state); then we drop the cached shell
  // and reload. The reload target is the user's preserved channel (pin/edge/
  // release) so the re-seed happens on the SAME build they were already on,
  // instead of silently downgrading them to the live release. Offline, we can't
  // fetch a fresh shell, so we keep the cached shell and just reboot it with
  // empty storage (a clean computer on the current version).
  //
  // localStorage is the other half of "the whole computer", and it's easy to
  // under-clean it: enumerating keys one by one means every new gifos_* key a
  // feature adds silently survives a reset (that's how the relay override got
  // stranded — invites failed with "relay connection failed" while a private
  // window worked). So we SWEEP the entire gifos_* namespace instead, keeping
  // only ERASE_KEEP. That clears the leftovers a partial wipe used to leave
  // behind: the relay override, saved AI/API keys and meeting admin/room secrets
  // (a privacy leak on a shared or handed-on browser), per-app permission
  // opt-offs and signed-app trust pins, invite history, and the saved name/uid
  // — a fresh computer regenerates those. The purse (pay.* — entitlements,
  // ledger, policy) goes with it: "erase this computer" on a shared or
  // handed-on browser must not leave the next person holding your purchases,
  // and a signed receipt GIF re-grants an entitlement on any computer. The
  // version channel is intentionally NOT erased so the user stays on their
  // chosen build.
  // A per-desktop localStorage key: bare on the real computer, suffixed with
  // the database name inside a booted image, so an image never consumes the
  // host's reseed flag or marks the host's sweeps as done.
  function nsKey(k) { return store.dbName === 'gifos' ? k : k + '::' + store.dbName; }
  function eraseLocalStorage() {
    try {
      const kill = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.indexOf('gifos_') === 0 || k.indexOf('pay.') === 0) && !ERASE_KEEP.has(k)) kill.push(k);
      }
      kill.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
    } catch (e) { /* storage unavailable — nothing to sweep */ }
  }

  // Where to send the browser after a successful erase. Must match the channel
  // loader logic in index.html: pinned snapshot first, then edge opt-in, then
  // the default live release path. We cache-bust with a neutral `?ts=` so the
  // shell is fetched fresh; we deliberately do NOT use `?latest` because the
  // channel loader treats that as an explicit "unpin and use live release" flag.
  function eraseReloadUrl() {
    try {
      const pin = localStorage.getItem('gifos_pin');
      const chan = localStorage.getItem('gifos_channel');
      const ts = Date.now();
      if (pin) return '/versions/' + encodeURIComponent(pin) + '/?ts=' + ts;
      if (chan === 'edge') return '/?ts=' + ts;
    } catch (e) {}
    return '/?ts=' + Date.now();
  }

  async function eraseComputer() {
    // Inside a BOOTED IMAGE only the image's own database is this desktop;
    // localStorage (API keys, identity, channel) and the shell cache are the
    // host's, and boot.html promised the host is untouched.
    if (store.dbName !== 'gifos') {
      try { localStorage.setItem(nsKey('gifos_reseed'), '1'); } catch (e) {}
      await store.clearAll();
      location.reload();
      return;
    }
    eraseLocalStorage();
    // Set the reseed flag for the build we're about to land on so it bakes the
    // current default apps into the fresh desktop (the flag is consumed by
    // reseedDefaultsIfNeeded on the next boot). Because we keep the channel
    // keys, this re-seed happens on the user's chosen build, not the live
    // release default.
    try { localStorage.setItem('gifos_reseed', '1'); } catch (e) {}
    await store.clearAll();
    if (await reachable()) { await dropShellCaches(); location.replace(eraseReloadUrl()); }
    else location.reload();
  }

  async function checkForUpdate(withNotes, tick) {
    // GifOS.update.check() fetches version.json (revalidated, not re-sent)
    // and persists the live-release pointer (gifos_current) so the root loader
    // can redirect default visitors instantly on the next visit. The release
    // notes come along only when Settings is open or the bar has news.
    const U = GifOS.update;
    // liveOf: version.json's `latest`/`latestEmergency` (may be four-part), the only pointers
    // read; `current`/`emergency` are frozen legacy fields for pre-0.9.24 pages.
    const liveOf = (info) => (U && U.liveOf ? U.liveOf(info) : null) || { latest: info && /^\d+\.\d+\.\d+(\.\d+)?$/.test(String(info.latest || '')) ? info.latest : null, emergency: info && /^\d+\.\d+\.\d+(\.\d+)?$/.test(String(info.latestEmergency || '')) ? info.latestEmergency : null };
    const notes = withNotes === true ? undefined : (info) => {
      const live = liveOf(info);
      const d = U.decide({ version: VERSION, edge: runningEdge(), pinned: pinnedVersion(), latest: live.latest, changelog: null, emergency: live.emergency });
      return !!d && !d.emergency;
    };
    const got = U ? await U.check({ notes }) : null;
    if (!got) return false;   // offline or no version.json — stay silent
    const info = got.info;
    versionChecked = true;
    const live = liveOf(info);
    latestVersion = live.latest || VERSION;
    emergencyFloor = live.emergency || null;
    edgeBuild = Number(info.edgeBuild) || BUILD;   // latest edge build number, live
    releaseBuilds = (info.builds && typeof info.builds === 'object') ? info.builds : {};
    // The pin list is the served set: meet floor .. latest (U.pinnable), never the whole archive.
    const pinList = U && U.pinnable ? U.pinnable(info) : (Array.isArray(info.versions) ? info.versions : []);
    availableVersions = pinList.length ? pinList : [VERSION];
    // A pin that fell under the floor can no longer join meetings: unpin it and say so once.
    const pin = pinnedVersion();
    if (pin && U && U.pinBelowFloor && U.pinBelowFloor(pin, info)) {
      try { localStorage.removeItem('gifos_pin'); localStorage.removeItem('gifos_pin_until'); localStorage.setItem('gifos_reseed', '1'); localStorage.setItem('gifos_pin_ended', 'floor:' + pin); } catch (e) {}
      notePinEnded().catch(() => {});
    }
    // Release notes are best-effort: the Version panel still works without them.
    if (got.changelog) changelog = got.changelog;
    paintPinHead();
    applyUpdateBar(tick);
    return true;
  }
  // Check again every minute while the Home Screen is in view, and at once
  // when it comes back into view. Reads are cheap: version.json is
  // revalidated by the browser, the notes are read once per release.
  setInterval(() => { if (!document.hidden) checkForUpdate(undefined, true).catch(() => {}); }, (GifOS.update && GifOS.update.MINUTE) || 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate().catch(() => {}); });
  // Focus too: a window beside another is in view the whole time, so it never fires visibilitychange.
  root.addEventListener('focus', () => { followHome(); });

  // One-line, non-technical summary of the last paint for Settings → Advanced.
  function perfLine(s) {
    if (!s) return 'No repaint measured yet.';
    return s.icons + ' icons in view · ' + s.reused + ' reused, ' + s.rebuilt + ' rebuilt · '
      + 'cache holds ' + s.fileCache + ' files, ' + s.blobUrls + ' images.';
  }

  // ---- AI models: the computer holds endpoints + keys, apps ask for results -
  // Config lives in localStorage (per-origin, NOT in a shareable backup GIF), so
  // an app that requests the "ai" capability calls through the runtime and never
  // sees a key. Each role is an OpenAI-shaped base URL + key + model name.
  // Settings words live in i18n/<locale>/settings.json. ST gives text; STh gives
  // escaped HTML that allows only the <b>, <m> (mono) and <bm> tags messages use.
  const ST = (k, p) => (GifOS.i18n ? GifOS.i18n.t(k, p) : k);
  // Follows you (kept in Me & My Contacts, the same on every device) or This device only (docs/identity.md).
  const scopeTag = (you) => ' <small class="set-scope" data-scope="' + (you ? 'you' : 'device') + '">' + escapeHtml(ST(you ? 'settings.scope.you' : 'settings.scope.device')) + '</small>';
  const richHtml = (s) => escapeHtml(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/&lt;m&gt;/g, '<span class="mono">')
    .replace(/&lt;\/m&gt;/g, '</span>').replace(/&lt;bm&gt;/g, '<b class="mono">').replace(/&lt;\/bm&gt;/g, '</b>');
  const STh = (k, p) => richHtml(ST(k, p));
  const AI_TYPES = [
    { key: 'smartest', lk: 'settings.ai.role.smartest', ph: 'gpt-4o', op: 'chat' },
    { key: 'cheapest', lk: 'settings.ai.role.cheapest', ph: 'gpt-4o-mini', op: 'chat' },
    { key: 'tts', lk: 'settings.ai.role.tts', ph: 'tts-1', op: 'tts' },
    { key: 'stt', lk: 'settings.ai.role.stt', ph: 'whisper-1', op: 'stt' },
    { key: 'image', lk: 'settings.ai.role.image', ph: 'gpt-image-1', op: 'image' },
    { key: 'image_to_video', lk: 'settings.ai.role.imageToVideo', ph: 'provider model', op: 'video' },
    { key: 'video', lk: 'settings.ai.role.video', ph: 'provider model', op: 'video' },
  ];
  // The model box's example text; 'provider model' is also the model name a test sends.
  const aiPh = (t) => (t.ph === 'provider model' ? ST('settings.ai.providerModel') : t.ph);
  const AI_LS = 'gifos_ai_config';
  const aiCfgAll = () => { try { return JSON.parse(root.localStorage.getItem(AI_LS) || '{}') || {}; } catch (e) { return {}; } };
  function aiSectionHtml() {
    const cfg = aiCfgAll();
    const rows = AI_TYPES.map((t) => {
      const c = cfg[t.key] || {};
      // Source select: "your own endpoint" vs an installed Provider app
      // (docs/providers.md). The provider options are filled in async by
      // wireAiSection (scanning the Providers folder needs the store); a
      // role already assigned to a provider renders its saved option
      // immediately so the select never lies while the scan runs.
      const savedApp = c.app ? '<option value="' + escapeHtml(c.app) + '" selected>' + escapeHtml(ST('settings.ai.appOnDevice', { name: c.appName || ST('settings.ai.providerApp') })) + '</option>' : '';
      return '<div class="ai-row" data-ai="' + t.key + '" hidden>' +
        '<div class="ai-head"><b>' + escapeHtml(ST(t.lk)) + '</b><button type="button" class="ai-test" data-ai="' + t.key + '">' + escapeHtml(ST('settings.ai.test')) + '</button>' +
        '<span class="ai-status" data-ai="' + t.key + '" aria-live="polite"></span></div>' +
        '<label class="set-label">' + escapeHtml(ST('settings.ai.source')) + '<select class="ai-src" data-ai="' + t.key + '" aria-label="' + escapeHtml(ST('settings.ai.sourceAria', { label: ST(t.lk) })) + '"><option value="">' + escapeHtml(ST('settings.ai.ownEndpoint')) + '</option>' + savedApp + '</select></label>' +
        '<label class="set-label">' + escapeHtml(ST('settings.ai.address')) + '<input class="ai-f" data-ai="' + t.key + '" data-f="url" aria-label="' + escapeHtml(ST('settings.ai.addressAria', { label: ST(t.lk) })) + '" placeholder="https://api.openai.com/v1" value="' + escapeHtml(c.url || '') + '"></label>' +
        '<label class="set-label">' + escapeHtml(ST('settings.ai.key')) + '<input class="ai-f" data-ai="' + t.key + '" data-f="key" type="password" aria-label="' + escapeHtml(ST('settings.ai.keyAria', { label: ST(t.lk) })) + '" placeholder="' + escapeHtml(ST('settings.ai.apiKeyPh')) + '" value="' + escapeHtml(c.key || '') + '"></label>' +
        '<label class="set-label">' + escapeHtml(ST('settings.ai.model')) + '<input class="ai-f" data-ai="' + t.key + '" data-f="model" aria-label="' + escapeHtml(ST('settings.ai.modelAria', { label: ST(t.lk) })) + '" placeholder="' + escapeHtml(ST('settings.ai.modelPh', { example: aiPh(t) })) + '" value="' + escapeHtml(c.model || '') + '"></label>' +
        '</div>';
    }).join('');
    const picks = AI_TYPES.map((t) => {
      const c = cfg[t.key] || {};
      const on = !!(c.url || c.app);
      return '<button type="button" class="set-row" data-ai-pick="' + t.key + '"><span class="set-row-t"><b>' + escapeHtml(ST(t.lk)) + '</b><span class="set-status">' + escapeHtml(on ? ST('settings.ai.roleOn') : ST('settings.ai.notSetUp')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>';
    }).join('');
    return '<details class="adv" id="set-ai-adv" open><summary class="set-sr" tabindex="-1">' + escapeHtml(ST('settings.ai.sr')) + '</summary>' +
      '<p class="add-help">' + escapeHtml(ST('settings.ai.help')) + '</p>' +
      '<div class="set-card">' + picks + '</div>' +
      '<div id="set-ai-detail">' + rows + '</div></details>';
  }
  function aiTinyWav() {
    const sr = 8000, n = 800, len = 44 + n * 2, b = new ArrayBuffer(len), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    return new Blob([b], { type: 'audio/wav' });
  }
  function testAiEndpoint(t, c) {
    if (!c.url) return Promise.resolve({ ok: false, msg: ST('settings.ai.testNoUrl') });
    const base = c.url.replace(/\/+$/, '');
    const PATH = { chat: '/chat/completions', tts: '/audio/speech', stt: '/audio/transcriptions', image: '/images/generations', video: '/video/generations' };
    const path = PATH[t.op] || '';
    const url = (path && base.slice(-path.length) === path) ? base : base + path;
    const auth = c.key ? { Authorization: 'Bearer ' + c.key } : {};
    let req;
    if (t.op === 'chat') req = { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify({ model: c.model || t.ph, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }) };
    else if (t.op === 'tts') req = { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify({ model: c.model || t.ph, input: 'ok', voice: c.voice || 'alloy' }) };
    else if (t.op === 'stt') { const fd = new FormData(); fd.append('file', aiTinyWav(), 'clip.wav'); fd.append('model', c.model || t.ph); req = { method: 'POST', headers: auth, body: fd }; }
    else if (t.op === 'image') req = { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify({ model: c.model || t.ph, prompt: 'a small grey dot', n: 1, size: '256x256' }) };
    else req = { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify({ model: c.model || t.ph, prompt: 'a grey dot' }) };
    return fetch(url, req).then((r) => {
      if (r.ok) return { ok: true, msg: ST('settings.ai.testWorks') };
      if (r.status === 401 || r.status === 403) return { ok: false, msg: ST('settings.ai.testRejected', { status: String(r.status) }) };
      if (r.status === 404) return { ok: false, msg: ST('settings.ai.testNotFound') };
      return { ok: false, msg: ST('settings.ai.testReached', { status: String(r.status) }) };
    }).catch(() => ({ ok: false, msg: ST('settings.ai.testUnreachable') }));
  }
  // Installed, RECOGNIZED provider apps — direct children of sys_providers
  // whose manifest carries provides.ai and no network/api capability
  // (docs/providers.md). This is the Settings picker's option list; the
  // runtime broker re-checks all of it at serve time, so the picker is UX,
  // not the enforcement.
  // `list` defaults to the in-memory items; the store-default seed passes the
  // database's own rows so it can decide without reloading `items`.
  async function scanProviders(list) {
    const out = [];
    try {
      for (const it of (list || items)) {
        if ((it.parent || null) !== 'sys_providers' || it.kind !== 'file' || !it.fileId) continue;
        const f = await store.getFile(it.fileId).catch(() => null);   // only the providers' bytes are read
        if (!f || !f.isApp || f.kind !== 'gif' || !f.bytes || isReceiptFile(f)) continue;
        const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
        const m = await getAppMeta(it.fileId, bytes).catch(() => null);
        if (!m || !m.provides || !m.provides.length || m.networky) continue;
        out.push({ fileId: it.fileId, appId: f.appId || '', name: (f.name || 'Provider').replace(/\.gif$/i, ''), roles: m.provides });
      }
    } catch (e) { /* no providers to offer */ }
    return out;
  }
  // ---- Your data: who answers each data role, and who may have what (docs/providers.md "Data providers") -------
  // The lists themselves are js/gifos-grants.js; the broker (runtime.js) reads them before any provider sees a request.
  // Identity is always Me & My Contacts (it is who you are); contacts and calendar may be a store provider that sits in
  // the Providers folder and declares no network.
  const DATA_CFG = 'gifos_data_config';
  const dataCfgAll = () => { try { return JSON.parse(localStorage.getItem(DATA_CFG) || '{}') || {}; } catch (e) { return {}; } };
  const DATA_ROLES = [{ key: 'contacts', sys: () => ST('settings.data.sysContacts') }, { key: 'calendar', sys: () => ST('settings.data.sysCalendar') }];
  const KIND_KEYS = { name: 'kName', avatar: 'kAvatar', pick: 'kPick', send: 'kSend', freebusy: 'kFreebusy', events: 'kEvents', add: 'kAdd' };
  function providerLabel(pk) {
    if (pk === 'system:identity' || pk === 'system:contacts') return ST('settings.data.sysContacts');
    if (pk === 'system:calendar') return ST('settings.data.sysCalendar');
    const m = /^app:([^@]*)@(.+)$/.exec(pk); const f = m && dataCfgAll();
    const hit = f && Object.keys(f).map((r) => f[r]).find((c) => c && c.app === m[2]);
    return (hit && hit.appName) || (m && m[1]) || pk;
  }
  async function paintDataSection(box) {
    const host = box.querySelector('#set-data-box'); if (!host) return;
    const offers = await scanProviders().catch(() => []);
    host._offers = offers;
    const cfg = dataCfgAll();
    let h = '<p class="add-help">' + escapeHtml(ST('settings.data.intro')) + '</p><div class="set-group">' + escapeHtml(ST('settings.data.who')) + '</div><div class="set-card">';
    h += '<div class="data-row"><span class="set-row-t"><b>' + escapeHtml(ST('settings.data.rIdentity')) + '</b><span>' + escapeHtml(ST('settings.data.sysContacts')) + '</span></span></div>';
    for (const r of DATA_ROLES) {
      const opts = offers.filter((o) => (o.roles || []).indexOf('data:' + r.key) >= 0);
      const cur = cfg[r.key] && cfg[r.key].app;
      h += '<label class="data-row"><span class="set-row-t"><b>' + escapeHtml(ST('settings.data.r' + r.key.charAt(0).toUpperCase() + r.key.slice(1))) + '</b></span>' +
        '<select class="data-src" data-role="' + r.key + '"><option value="">' + escapeHtml(r.sys()) + '</option>' +
        opts.map((o) => '<option value="' + escapeHtml(o.fileId) + '"' + (o.fileId === cur ? ' selected' : '') + '>' + escapeHtml(o.name) + '</option>').join('') +
        (cur && !opts.some((o) => o.fileId === cur) ? '<option value="' + escapeHtml(cur) + '" selected>' + escapeHtml((cfg[r.key].appName || '') + ' — ' + ST('settings.data.missing')) + '</option>' : '') + '</select></label>';
    }
    h += '</div><div class="set-group">' + escapeHtml(ST('settings.data.lists')) + '</div>';
    const G = GifOS.grants, all = G ? G.entries() : [];
    if (!all.length) h += '<p class="add-help" id="set-data-none">' + escapeHtml(ST('settings.data.none')) + '</p>';
    const byProv = {}; all.forEach((e) => { (byProv[e.provider] = byProv[e.provider] || []).push(e); });
    for (const pk of Object.keys(byProv)) {
      h += '<div class="set-group">' + escapeHtml(providerLabel(pk)) + '</div><div class="set-card">';
      for (const e of byProv[pk]) {
        const lv = (v) => '<option value="' + v + '"' + (e.level === v ? ' selected' : '') + '>' + escapeHtml(ST('settings.data.l' + v.charAt(0).toUpperCase() + v.slice(1))) + '</option>';
        h += '<label class="data-row data-grant"><span class="set-row-t"><b>' + escapeHtml(e.name || e.appId || '?') + '</b><span>' + escapeHtml(ST('settings.data.' + (KIND_KEYS[e.kind] || 'kName'))) + '</span></span>' +
          '<select class="data-lvl" data-p="' + escapeHtml(e.provider) + '" data-k="' + escapeHtml(e.kind) + '" data-c="' + escapeHtml(e.consumer) + '">' + lv('always') + lv('ask') + lv('never') +
          '<option value="">' + escapeHtml(ST('settings.data.lRemove')) + '</option></select></label>';
      }
      h += '</div>';
    }
    host.innerHTML = h;
  }
  function wireDataSection(box) {
    const host = box.querySelector('#set-data-box'); if (!host) return;
    const goBtn = box.querySelector('#set-go-data'); if (goBtn) goBtn.addEventListener('click', () => { paintDataSection(box); });
    host.addEventListener('change', (ev) => {
      const t = ev.target;
      if (t.classList.contains('data-lvl') && GifOS.grants) { GifOS.grants.set(t.getAttribute('data-p'), t.getAttribute('data-k'), t.getAttribute('data-c'), t.value); if (!t.value) paintDataSection(box); return; }
      if (t.classList.contains('data-src')) {
        const role = t.getAttribute('data-role'), cfg = dataCfgAll();
        if (!t.value) delete cfg[role];
        else { const o = (host._offers || []).find((x) => x.fileId === t.value); if (o) cfg[role] = { app: o.fileId, appId: o.appId || '', appName: o.name || '' }; }
        try { localStorage.setItem(DATA_CFG, JSON.stringify(cfg)); } catch (e) {}
      }
    });
  }
  function wireAiSection(box) {
    const readRow = (key) => {
      const o = {};
      box.querySelectorAll('.ai-f[data-ai="' + key + '"]').forEach((i) => { const val = i.value.trim(); if (val) o[i.getAttribute('data-f')] = val; });
      return o;
    };
    const saveAi = () => {
      const cfg = {};
      AI_TYPES.forEach((t) => {
        const sel = box.querySelector('.ai-src[data-ai="' + t.key + '"]');
        const pv = sel ? sel.value : '';
        if (pv) {
          // Assigned to a Provider app: store the fileId + display identity —
          // the ack sheet and setup prompts name the app without a DB read.
          const prev = aiCfgAll()[t.key] || {};
          const p = (box._providers || []).find((x) => x.fileId === pv);
          cfg[t.key] = { app: pv, appId: (p && p.appId) || prev.appId || '', appName: (p && p.name) || prev.appName || 'Provider app' };
          return;
        }
        const o = readRow(t.key); if (o.url) cfg[t.key] = o;
      });
      try { root.localStorage.setItem(AI_LS, JSON.stringify(cfg)); } catch (e) {}
    };
    box._saveAi = saveAi;
    // Provider-vs-endpoint source: hide the endpoint fields (and Test — there
    // is no endpoint to probe) while a provider is selected.
    const applySrc = (key) => {
      const row = box.querySelector('.ai-row[data-ai="' + key + '"]'); if (!row) return;
      const sel = row.querySelector('.ai-src');
      const viaApp = !!(sel && sel.value);
      row.querySelectorAll('.ai-f').forEach((i) => {
        i.style.display = viaApp ? 'none' : '';
        const lab = i.closest('label'); if (lab) lab.hidden = !!viaApp;
      });
      const tb = row.querySelector('.ai-test'); if (tb) tb.style.display = viaApp ? 'none' : '';
    };
    AI_TYPES.forEach((t) => {
      const sel = box.querySelector('.ai-src[data-ai="' + t.key + '"]');
      if (sel) sel.onchange = () => applySrc(t.key);
      applySrc(t.key);
    });
    scanProviders().then((list) => {
      box._providers = list;
      AI_TYPES.forEach((t) => {
        const sel = box.querySelector('.ai-src[data-ai="' + t.key + '"]'); if (!sel) return;
        list.filter((p) => p.roles.indexOf(t.key) >= 0).forEach((p) => {
          for (const o of sel.options) if (o.value === p.fileId) return; // saved option already there
          const o = document.createElement('option');
          o.value = p.fileId; o.textContent = ST('settings.ai.appOnDevice', { name: dispName(p.name) });
          sel.appendChild(o);
        });
      });
    });
    box.querySelectorAll('.ai-test').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute('data-ai');
        const t = AI_TYPES.find((x) => x.key === key);
        const st = box.querySelector('.ai-status[data-ai="' + key + '"]');
        st.textContent = '…'; st.className = 'ai-status';
        testAiEndpoint(t, readRow(key)).then((r) => { st.textContent = r.msg; st.className = 'ai-status ' + (r.ok ? 'ok' : 'bad'); });
      };
    });
    box.querySelectorAll('[data-ai-pick]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute('data-ai-pick');
        box.querySelectorAll('#set-ai-detail .ai-row').forEach((r) => { r.hidden = r.getAttribute('data-ai') !== key; });
        const row = box.querySelector('#set-ai-detail .ai-row[data-ai="' + key + '"]');
        const focus = row && row.querySelector('select, input, button');
        if (focus) focus.focus();
      };
    });
  }

  // ---- Third-party APIs: generalises the AI broker to ANY keyed API ---------
  // Deepgram, a trading API, whatever. The computer holds { url, authType,
  // authName, key } per named API in localStorage (per-origin, kept OUT of a
  // shared backup GIF). An app that declares that name under capabilities.api
  // calls gifos.api(name, …); the runtime attaches the key and only ever sends
  // it to that API's own host. The app never sees the key.
  const API_LS = 'gifos_api_config';
  const API_PROXY_DEFAULT = siteEnv().corsProxy;
  const AUTH_TYPES = [
    { v: 'bearer', lk: 'settings.accounts.auth.bearer' },
    { v: 'token', lk: 'settings.accounts.auth.token' },
    { v: 'basic', lk: 'settings.accounts.auth.basic' },
    { v: 'header', lk: 'settings.accounts.auth.header' },
    { v: 'query', lk: 'settings.accounts.auth.query' },
  ];
  const apiCfgAll = () => { try { return JSON.parse(root.localStorage.getItem(API_LS) || '{}') || {}; } catch (e) { return {}; } };
  function apiRowHtml(idx, name, c) {
    c = c || {};
    const at = c.authType || 'bearer';
    const opts = AUTH_TYPES.map((t) => '<option value="' + t.v + '"' + (t.v === at ? ' selected' : '') + '>' + escapeHtml(ST(t.lk)) + '</option>').join('');
    const needName = (at === 'header' || at === 'query');
    const savedNote = c.url ? (c.proxy ? ST('settings.accounts.savedProxy') : ST('settings.accounts.savedDirect')) : '';
    const customProxy = (c.proxy && c.proxy !== true && c.proxy !== 'default') ? c.proxy : '';
    return '<div class="ai-row api-row" data-row="' + idx + '">' +
      '<div class="ai-head"><label class="set-label">' + escapeHtml(ST('settings.accounts.name')) + '<input class="api-f api-name" data-row="' + idx + '" data-f="name" aria-label="' + escapeHtml(ST('settings.accounts.nameAria')) + '" placeholder="' + escapeHtml(ST('settings.accounts.namePh')) + '" value="' + escapeHtml(name || '') + '"></label>' +
      '<button type="button" class="ai-test api-test" data-row="' + idx + '">' + escapeHtml(ST('settings.accounts.testSave')) + '</button>' +
      '<button type="button" class="api-del row-del" data-row="' + idx + '" aria-label="' + escapeHtml(ST('settings.accounts.removeAria')) + '">' + DEL_ICON + '</button></div>' +
      '<label class="set-label">' + escapeHtml(ST('settings.accounts.address')) + '<input class="api-f" data-row="' + idx + '" data-f="url" aria-label="' + escapeHtml(ST('settings.accounts.addressAria')) + '" placeholder="https://api.deepgram.com" value="' + escapeHtml(c.url || '') + '"></label>' +
      '<label class="set-label">' + escapeHtml(ST('settings.accounts.howSent')) + '<select class="api-f api-auth" data-row="' + idx + '" data-f="authType" aria-label="' + escapeHtml(ST('settings.accounts.howSent')) + '">' + opts + '</select></label>' +
      '<label class="set-label api-authname-lab"' + (needName ? '' : ' hidden') + '>' + escapeHtml(ST('settings.accounts.authName')) + '<input class="api-f api-authname" data-row="' + idx + '" data-f="authName" aria-label="' + escapeHtml(ST('settings.accounts.authName')) + '" placeholder="' + escapeHtml(ST('settings.accounts.authNamePh')) + '" value="' + escapeHtml(c.authName || '') + '"></label>' +
      '<label class="set-label">' + escapeHtml(ST('settings.accounts.key')) + '<input class="api-f" data-row="' + idx + '" data-f="key" type="password" aria-label="' + escapeHtml(ST('settings.accounts.keyAria')) + '" placeholder="' + escapeHtml(ST('settings.ai.apiKeyPh')) + '" value="' + escapeHtml(c.key || '') + '"></label>' +
      '<details class="api-adv"' + (customProxy ? ' open' : '') + '><summary>' + escapeHtml(ST('settings.accounts.proxy')) + '</summary>' +
      '<label class="set-label">' + escapeHtml(ST('settings.accounts.proxyAddress')) + '<input class="api-proxy-url" data-row="' + idx + '" aria-label="' + escapeHtml(ST('settings.accounts.proxyAria')) + '" placeholder="https://your-proxy.example" value="' + escapeHtml(customProxy) + '"></label></details>' +
      '<div class="ai-status api-status" data-row="' + idx + '"' + (savedNote ? ' data-saved="1"' : '') + ' aria-live="polite">' + escapeHtml(savedNote) + '</div>' +
      '</div>';
  }
  function apiSectionHtml() {
    const cfg = apiCfgAll();
    const rows = Object.keys(cfg).map((n, i) => apiRowHtml(i, n, cfg[n])).join('');
    return '<details class="adv" id="set-api-adv" open><summary class="set-sr" tabindex="-1">' + escapeHtml(ST('settings.accounts.sr')) + '</summary>' +
      '<p class="add-help">' + STh('settings.accounts.help', { proxy: API_PROXY_DEFAULT }) + '</p>' +
      // Shown only while a wallet is connected (wireApiSection fills and reveals it).
      '<div id="set-wallet" hidden><p class="add-help"><b>' + escapeHtml(ST('charge.wallet.title')) + '</b> <span id="set-wallet-addr"></span></p>' +
      '<button type="button" class="widebtn" id="set-wallet-off">' + escapeHtml(ST('charge.wallet.disconnect')) + '</button>' +
      '<p class="add-help" id="set-wallet-note" hidden></p></div>' +
      '<div class="api-rows">' + rows + '</div>' +
      '<button type="button" class="widebtn" id="api-add">' + escapeHtml(ST('settings.accounts.add')) + '</button>' +
      '</details>';
  }
  // Providers the system knows the shape of. MIRRORS runtime.js KNOWN_APIS —
  // keep the two in step: the runtime uses these as auth DEFAULTS for entries
  // that never chose one, and the Test below must probe the way the runtime
  // will actually fetch, or Test passes on a config that then fails on every
  // real request. That is precisely what happened with MapTiler: its base URL
  // answers without auth (Test green), its tiles want ?key= (drape dead), and
  // the default Bearer header is something it ignores entirely.
  const KNOWN_API_SHAPES = {
    // ws: the runtime serves this path over Deepgram's WebSocket protocol
    // (runtime.js deepgramListenWS) — no CORS proxy — so when the REST base
    // won't answer a browser, Test must probe the WS door, not the proxy.
    deepgram: { auth: 'token', ws: '/v1/listen' },
    // SimpleFIN. No fixed url: the base IS the user's own claimed access URL,
    // which differs per user and may be a self-hosted server. probePath is
    // /accounts?balances-only=1 — the cheapest call that proves host and
    // credential together without pulling a year of transactions.
    simplefin: { auth: 'basic', only: true, probePath: '/accounts?balances-only=1' },
    maptiler: { auth: 'query', authName: 'key', only: true, probePath: '/tiles/satellite-v2/tiles.json' },
  };
  function knownShape(name) { return KNOWN_API_SHAPES[String(name || '').toLowerCase()] || null; }

  // Build the authed target (auth in headers, or on the URL for query auth) —
  // resolving auth exactly as runtime.js brokerApi does, known defaults
  // included. `only` means the provider accepts exactly one shape, so it wins
  // over any dropdown choice: a wrong setting must not break a correct key.
  function apiTarget(c) {
    const known = knownShape(c.name);
    const u = new URL(String(c.url).replace(/\/+$/, '') +
      (known && known.probePath ? known.probePath : ''));
    const headers = {};
    let at = c.authType || 'bearer', an = c.authName || '';
    if (known && known.auth && (known.only || !c.authType || c.authType === 'bearer')) {
      at = known.auth; an = known.authName || c.authName || '';
    }
    const key = c.key || '';
    if (key) {
      if (at === 'bearer') headers.Authorization = 'Bearer ' + key;
      else if (at === 'token') headers.Authorization = 'Token ' + key;
      else if (at === 'basic') headers.Authorization = 'Basic ' + btoa(key);
      else if (at === 'header' && an) headers[an] = key;
      else if (at === 'query' && an) u.searchParams.set(an, key);
    }
    return { url: u.toString(), headers };
  }
  // A bare GET probe. `reached` = the host answered at all (so CORS worked, if
  // direct); `keyRejected` = it answered 401/403. A thrown fetch (CORS/network)
  // → reached:false. When proxyBase is set, we probe THROUGH the proxy.
  // A proxy wants its join token (gifos-net.js proxyFetch). index.html does
  // not load the net fabric, so the first probe through a proxy loads it, and
  // the timings table it reads, from the same build.
  let netP = null;
  function netFabric() {
    const G = root.GifOS || {};
    if (G.net && G.net.proxyFetch) return Promise.resolve(G.net);
    const load = (src) => new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => no(new Error('could not load ' + src));
      document.head.appendChild(s);
    });
    if (!netP) {
      netP = ((root.GifOS && root.GifOS.timings) ? Promise.resolve() : load('js/timings.js'))
        .then(() => load('js/gifos-net.js')).then(() => root.GifOS.net)
        .catch((e) => { netP = null; throw e; });
    }
    return netP;
  }
  function apiProbe(c, proxyBase) {
    let t; try { t = apiTarget(c); } catch (e) { return Promise.resolve({ bad: true }); }
    const headers = Object.assign({}, t.headers);
    const go = proxyBase ? netFabric().then((net) => net.proxyFetch(proxyBase, t.url, { method: 'GET', headers }))
      : fetch(t.url, { method: 'GET', headers });
    return go
      .then((r) => ({ reached: true, status: r.status, keyRejected: (r.status === 401 || r.status === 403) }))
      .catch(() => ({ reached: false }));
  }
  // Probe an API's WebSocket door the way the runtime will actually call it:
  // key in the subprotocol list (a browser may not set headers on a WS
  // handshake). A handshake that OPENS proves host + key together — the server
  // rejects a bad key at the upgrade, before onopen. A handshake that fails
  // hides its HTTP status from the page, so the caller must say "key or
  // network", never guess one.
  function apiWsProbe(c, path) {
    return new Promise((resolve) => {
      let u; try { u = new URL(String(c.url).replace(/\/+$/, '') + path); } catch (e) { return resolve({ opened: false }); }
      const wsUrl = (u.protocol === 'http:' ? 'ws:' : 'wss:') + '//' + u.host + u.pathname;
      let ws; try { ws = new WebSocket(wsUrl, c.key ? ['token', c.key] : undefined); } catch (e) { return resolve({ opened: false }); }
      const t = setTimeout(() => { try { ws.close(); } catch (e) {} resolve({ opened: false }); }, 6000);
      ws.onopen = () => { clearTimeout(t); try { ws.close(); } catch (e) {} resolve({ opened: true }); };
      ws.onerror = () => { clearTimeout(t); resolve({ opened: false }); };
    });
  }
  function wireApiSection(box) {
    const rowsWrap = box.querySelector('.api-rows');
    let counter = box.querySelectorAll('.api-row').length;
    const readRow = (row) => {
      const o = {};
      row.querySelectorAll('.api-f').forEach((i) => { const val = (i.value || '').trim(); if (val) o[i.getAttribute('data-f')] = val; });
      const pu = row.querySelector('.api-proxy-url');
      if (pu && pu.value.trim()) o.customProxy = pu.value.trim();
      return o;
    };
    // Persist one API immediately — the ONLY way an API is saved is a passing
    // Test & save, so a working config is guaranteed. proxyVal: undefined (none),
    // 'default', or a custom URL.
    const saveOne = (c, proxyVal) => {
      const cfg = apiCfgAll();
      const entry = { url: c.url, authType: c.authType || 'bearer' };
      if (c.authName) entry.authName = c.authName;
      if (c.key) entry.key = c.key;
      if (proxyVal) entry.proxy = proxyVal;
      cfg[c.name] = entry;
      try { root.localStorage.setItem(API_LS, JSON.stringify(cfg)); } catch (e) {}
    };
    const removeOne = (name) => { if (!name) return; const cfg = apiCfgAll(); delete cfg[name]; try { root.localStorage.setItem(API_LS, JSON.stringify(cfg)); } catch (e) {} };

    // data-saved marks a "saved" note, so typing can clear it in any language.
    const setSt = (st, msg, cls) => { st.textContent = msg; st.className = 'ai-status api-status' + (cls ? ' ' + cls : ''); if (cls === 'ok') st.setAttribute('data-saved', '1'); else st.removeAttribute('data-saved'); };

    // CREDENTIALS IN THE URL. SimpleFIN's access URL is one string with the
    // username and password embedded — https://<user>:<pass>@host/… — and that
    // is exactly what the user is given to paste. A browser fetch() REJECTS a
    // URL carrying credentials (TypeError, before any request goes out), so it
    // has to be split. Doing it here means the user pastes the one thing they
    // were handed into the one box, instead of being told to perform surgery
    // on it; anything with an embedded credential is handled, not just
    // SimpleFIN, because the browser's refusal is not SimpleFIN-specific.
    const splitCreds = (c) => {
      let u; try { u = new URL(c.url); } catch (e) { return c; }
      if (!u.username) return c;
      const key = decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password || '');
      u.username = ''; u.password = '';
      return Object.assign({}, c, { url: u.toString().replace(/\/+$/, ''), key: key, authType: 'basic' });
    };

    async function testAndSave(row, st) {
      const c = splitCreds(readRow(row));
      if (!c.name) return setSt(st, ST('settings.accounts.needName'), 'bad');
      if (!c.url) return setSt(st, ST('settings.accounts.needUrl'), 'bad');
      if (!c.key) return setSt(st, ST('settings.accounts.needKey'), 'bad');
      setSt(st, ST('settings.accounts.testing'));
      const direct = await apiProbe(c, null);
      if (direct.bad) return setSt(st, ST('settings.accounts.badUrl'), 'bad');
      if (direct.reached) {
        if (direct.keyRejected) return setSt(st, ST('settings.accounts.keyRejected'), 'bad');
        saveOne(c, undefined); return setSt(st, ST('settings.accounts.okDirect'), 'ok');
      }
      // NOT REACHED is not NOT SET. Offline, this used to walk the whole
      // ladder and end on a generic can't-reach — which reads as "your
      // config is wrong" to someone whose key is saved, tested and fine.
      // The browser knows the network is down; say that, and say the saved
      // entry is untouched.
      if (navigator.onLine === false) {
        const saved = !!apiCfgAll()[c.name];
        return setSt(st, ST(saved ? 'settings.accounts.offlineSaved' : 'settings.accounts.offlineNew'), 'bad');
      }
      // A WS-native API (Deepgram): the REST base never answers a browser, but
      // the runtime speaks its WebSocket directly — probe THAT door, save with
      // no proxy at all. This is how every real request will travel.
      const known = knownShape(c.name);
      if (known && known.ws) {
        setSt(st, ST('settings.accounts.wsTrying'));
        const viaWs = await apiWsProbe(c, known.ws);
        if (viaWs.opened) { saveOne(c, undefined); return setSt(st, ST('settings.accounts.wsSaved'), 'ok'); }
        return setSt(st, ST('settings.accounts.wsFailed'), 'bad');
      }
      // Blocked directly (CORS/network) — retry through the proxy (custom or default).
      const pbase = c.customProxy || API_PROXY_DEFAULT;
      setSt(st, ST('settings.accounts.proxyTrying'));
      const viaProxy = await apiProbe(c, pbase);
      if (viaProxy.reached) {
        if (viaProxy.keyRejected) return setSt(st, ST('settings.accounts.keyRejected'), 'bad');
        saveOne(c, c.customProxy || 'default'); return setSt(st, ST('settings.accounts.okProxy'), 'ok');
      }
      setSt(st, navigator.onLine === false
        ? ST(apiCfgAll()[c.name] ? 'settings.accounts.offlineSaved' : 'settings.accounts.offlineNew')
        : ST('settings.accounts.unreachable'), 'bad');
    }

    const wireRow = (row) => {
      const auth = row.querySelector('.api-auth');
      const nameInput = row.querySelector('.api-authname');
      if (auth) auth.onchange = () => {
        const show = auth.value === 'header' || auth.value === 'query';
        const lab = nameInput.closest('label');
        if (lab) lab.hidden = !show; else nameInput.style.display = show ? '' : 'none';
      };
      const del = row.querySelector('.api-del');
      if (del) del.onclick = () => {
        const nm = readRow(row).name || ST('settings.accounts.thisAccount');
        showConfirm(ST('settings.accounts.removeTitle'), STh('settings.accounts.removeBody', { name: nm }), [
          { label: ST('settings.accounts.remove'), danger: true, fn: () => { removeOne(readRow(row).name || ''); row.remove(); } },
        ], null, { alert: true });
      };
      const test = row.querySelector('.api-test');
      const st = row.querySelector('.api-status');
      if (test) test.onclick = () => { test.disabled = true; testAndSave(row, st).finally(() => { test.disabled = false; }); };
      // typing invalidates the "saved" note so it can't mislead
      row.querySelectorAll('.api-f').forEach((i) => i.addEventListener('input', () => { if (st.hasAttribute('data-saved')) setSt(st, ''); }));
    };
    box.querySelectorAll('.api-row').forEach(wireRow);
    // Connected wallet: peek (no prompt); offer Disconnect only if there is one.
    const wBox = box.querySelector('#set-wallet'), wOff = box.querySelector('#set-wallet-off');
    const W = GifOS.payWallet;
    if (wBox && wOff && W && typeof W.peekAddress === 'function') {
      const wNote = box.querySelector('#set-wallet-note');
      const label = () => { box.querySelector('#set-wallet-addr').textContent = wBox.dataset.addr ? wBox.dataset.addr.slice(0, 6) + '…' + wBox.dataset.addr.slice(-4) : ''; };
      Promise.resolve(I18N ? I18N.load('charge').catch(() => null) : null).then(() => W.peekAddress()).then((addr) => {
        if (!addr || !wBox.isConnected) return;
        // The words were loaded after the first paint: set them now.
        box.querySelector('#set-wallet b').textContent = ST('charge.wallet.title');
        wOff.textContent = ST('charge.wallet.disconnect');
        wBox.dataset.addr = addr; label(); wBox.hidden = false;
      }).catch(() => {});
      wOff.onclick = () => {
        wOff.disabled = true;
        Promise.resolve(W.disconnect()).then((r) => {
          if (r && r.manual) { wNote.textContent = ST('charge.wallet.extension'); wNote.hidden = false; wBox.querySelector('#set-wallet-off').hidden = true; }
          else wBox.hidden = true;
          wBox.dataset.addr = ''; label();
        }).finally(() => { wOff.disabled = false; });
      };
    }
    const add = box.querySelector('#api-add');
    if (add) add.onclick = () => {
      const tmp = document.createElement('div');
      tmp.innerHTML = apiRowHtml(counter++, '', {});
      const row = tmp.firstChild;
      rowsWrap.appendChild(row);
      wireRow(row);
    };
  }

  // Global UI text size, stored once in localStorage (shared across every GifOS
  // page on this origin) and applied by scaling the root font-size, which the
  // rem-based chrome follows. index/run/meet each read it on load and live-update
  // on the cross-tab `storage` event; this is the same math, for the live tab.
  function getUiScale() {
    try { const s = parseFloat(localStorage.getItem('gifos_ui_scale')); return isNaN(s) ? 1 : Math.max(0.2, Math.min(3, s)); } catch (e) { return 1; }
  }
  function setUiScale(s) {
    s = Math.max(0.2, Math.min(3, Math.round(s * 100) / 100));
    try { localStorage.setItem('gifos_ui_scale', String(s)); } catch (e) {}
    document.documentElement.style.fontSize = s === 1 ? '' : (16 * s).toFixed(2) + 'px';
    return s;
  }

  // ---- Language and region (Settings) -----------------------------------------
  // The choice lives in GifOS.i18n (localStorage `gifos_locale`, every page).
  // Empty means "follow the browser". It applies as it is made, like Look.
  const I18N = GifOS.i18n;
  const LANG_CHOICES = ['en', 'es', 'zh-Hans', 'zh-Hant', 'ru', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'ar', 'hi', 'bn', 'tr',
    'vi', 'id', 'ms', 'fil', 'th', 'pl', 'nl', 'uk', 'cs', 'ro', 'hu', 'el', 'sv', 'da', 'fi', 'nb', 'he', 'fa', 'sw'];
  const REGION_CHOICES = ['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'IN', 'ZA', 'NG', 'KE', 'SG', 'PH', 'MX', 'ES', 'AR', 'CO', 'CL',
    'PE', 'VE', 'CU', 'DO', 'BR', 'PT', 'FR', 'BE', 'CH', 'DE', 'AT', 'IT', 'NL', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'RO',
    'HU', 'GR', 'TR', 'UA', 'RU', 'BY', 'KZ', 'IL', 'SA', 'AE', 'EG', 'MA', 'IR', 'PK', 'BD', 'CN', 'TW', 'HK', 'JP', 'KR',
    'VN', 'TH', 'MY', 'ID', 'MO'];
  function langName(code, inLang) {
    try { return new Intl.DisplayNames([inLang || code], { type: 'language' }).of(code) || code; } catch (e) { return code; }
  }
  function regionName(code, inLang) {
    try { return new Intl.DisplayNames([inLang], { type: 'region' }).of(code) || code; } catch (e) { return code; }
  }
  // "English (United States)" — the status line on the Settings root.
  function localeStatus() {
    if (!I18N) return '';
    const l = I18N.locale();
    try { return new Intl.DisplayNames([l.ui], { type: 'language' }).of(l.baseName) || l.baseName; } catch (e) { return l.baseName; }
  }
  function langSectionHtml() {
    const t = I18N.t;
    return '<p class="add-help">' + escapeHtml(t('settings.lang.intro')) + '</p>' +
      '<div class="set-card set-pad">' +
        '<label class="set-label" for="set-lang">' + escapeHtml(t('settings.lang.language')) + scopeTag(true) + '</label>' +
        '<select id="set-lang" aria-label="' + escapeHtml(t('settings.lang.language')) + '"></select>' +
        '<label class="set-label" for="set-region">' + escapeHtml(t('settings.lang.region')) + '</label>' +
        '<select id="set-region" aria-label="' + escapeHtml(t('settings.lang.region')) + '"></select>' +
        '<label class="set-label" for="set-clock">' + escapeHtml(t('settings.lang.clock')) + '</label>' +
        '<select id="set-clock" aria-label="' + escapeHtml(t('settings.lang.clock')) + '"></select>' +
      '</div>' +
      '<p class="add-help"><b>' + escapeHtml(t('settings.lang.example')) + '</b> <span id="set-lang-example" class="set-lang-example"></span></p>' +
      '<p class="add-help" id="set-lang-note" hidden></p>' +
      '<button type="button" class="widebtn" id="set-lang-reset">' + escapeHtml(t('settings.lang.reset')) + '</button>';
  }
  function wireLangSection(box) {
    if (!I18N) return;
    const langSel = box.querySelector('#set-lang');
    const regSel = box.querySelector('#set-region');
    const clockSel = box.querySelector('#set-clock');
    if (!langSel || !regSel || !clockSel) return;
    const opt = (value, label, on) => '<option value="' + escapeHtml(value) + '"' + (on ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
    const sample = new Date(2026, 0, 15, 13, 30);
    const paint = () => {
      const l = I18N.locale();
      const p = l.prefs;
      const t = I18N.t;
      const browser = I18N.core().resolve(l.browser, {}, I18N.LOCALES);
      langSel.innerHTML = opt('', t('settings.lang.auto', { name: langName(browser.language + (browser.script && /^zh/.test(browser.language) ? '-' + browser.script : ''), l.ui) }), !p.language) +
        LANG_CHOICES.map((c) => {
          const own = langName(c, c), here = langName(c, l.ui);
          return opt(c, own === here ? own : own + ' — ' + here, p.language === c);
        }).join('');
      if (p.language && LANG_CHOICES.indexOf(p.language) === -1) langSel.insertAdjacentHTML('beforeend', opt(p.language, langName(p.language, p.language), true));
      const regions = REGION_CHOICES.slice();
      if (l.region && regions.indexOf(l.region) === -1) regions.push(l.region);
      regions.sort((a, b) => regionName(a, l.ui).localeCompare(regionName(b, l.ui), l.ui));
      regSel.innerHTML = opt('', t('settings.lang.auto', { name: browser.region ? regionName(browser.region, l.ui) : '—' }), !p.region) +
        regions.map((c) => opt(c, regionName(c, l.ui), p.region === c)).join('');
      const ex = (hc) => { try { return sample.toLocaleTimeString(l.baseName, hc ? { hour: 'numeric', minute: '2-digit', hourCycle: hc } : { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
      clockSel.innerHTML = opt('', t('settings.lang.clockAuto', { example: ex('') }), !p.hourCycle) +
        opt('h12', t('settings.lang.clock12', { example: ex('h12') }), p.hourCycle === 'h12') +
        opt('h23', t('settings.lang.clock24', { example: ex('h23') }), p.hourCycle === 'h23');
      const exEl = box.querySelector('#set-lang-example');
      if (exEl) exEl.textContent = I18N.fmt.date(sample, { dateStyle: 'full' }) + ' · ' + I18N.fmt.time(sample, { hour: 'numeric', minute: '2-digit' }) + ' · ' + I18N.fmt.number(1234567.89) + ' · ' + I18N.fmt.fileSize(3400000);
      const note = box.querySelector('#set-lang-note');
      if (note) {
        const untranslated = l.ui.split('-')[0] !== l.language;
        note.hidden = !untranslated;
        note.textContent = untranslated ? t('settings.lang.untranslated') : '';
      }
      const st = box.querySelector('#set-status-lang');
      if (st) st.textContent = localeStatus();
    };
    const apply = () => I18N.setPrefs({ language: langSel.value, region: regSel.value, hourCycle: clockSel.value }).then(paint);
    langSel.addEventListener('change', apply);
    regSel.addEventListener('change', apply);
    clockSel.addEventListener('change', apply);
    const reset = box.querySelector('#set-lang-reset');
    if (reset) reset.onclick = () => I18N.setPrefs({}).then(paint);
    // Another tab chose a language: show it here too.
    const off = I18N.onChange(() => { if (!box.isConnected) { off(); return; } paint(); });
    paint();
  }

  // ---- Payments: what this computer bought, spent, and allows ----------------
  // The purse itself lives in localStorage under pay.* (written by run.html's
  // broker, gifos-pay-broker.js) — this panel is a WINDOW onto it and owns no
  // storage of its own. localStorage is deliberate: the desktop backup GIF
  // packs IndexedDB and nothing else, so none of this can travel in a share.
  const PAY_POLICY_KEY = 'gifos_pay_policy';
  const PAY_DEFAULT_MAX = '25000000'; // $25 per charge — keep in step with gifos-pay-broker.js
  function payUsd(units) {
    // Exact integers through the shared layer (js/gifos-bignum.js; native BigInt where it exists).
    try { const B = GifOS.big; const c = B.div(units, 10000); return '$' + B.div(c, 100) + '.' + B.str(B.mod(c, 100)).padStart(2, '0'); } catch (e) { return '$?'; }
  }
  // "<percent-encoded identity>/<appId>" -> "appId — sold by identity".
  function payScopeName(scope) {
    const i = String(scope).indexOf('/');
    if (i === -1) return String(scope);
    let by = scope.slice(0, i); try { by = decodeURIComponent(by); } catch (e) {}
    return ST('settings.pay.scope', { app: scope.slice(i + 1), seller: by });
  }
  function payLedger() {
    const apps = Object.create(null);   // keyed by text out of storage: never an object with a prototype
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      let m;
      // Both are kept under a SCOPE, <percent-encoded signing identity>/<appId>
      // (gifos-pay-broker.js entScope): a purchase and a payment belong to
      // the signer that was paid. A ledger key ends <seq>-<suffix>.
      try {
        if ((m = /^pay\.led:([^/:]+\/[^/:]+):(\d+)(?:-[a-z0-9]+)?$/.exec(k))) {
          (apps[m[1]] = apps[m[1]] || { led: [], ent: [] }).led.push(JSON.parse(localStorage.getItem(k)));
        } else if ((m = /^pay\.ent:([^/:]+\/[^/:]+):(.+)$/.exec(k))) {
          (apps[m[1]] = apps[m[1]] || { led: [], ent: [] }).ent.push({ sku: m[2], key: k });
        }
      } catch (e) { /* one corrupt row must not close Settings */ }
    }
    for (const a of Object.values(apps)) a.led.sort((x, y) => (x.seq || 0) - (y.seq || 0));
    return apps;
  }
  function paySectionHtml() {
    const apps = payLedger();
    let policy = {}; try { policy = JSON.parse(localStorage.getItem(PAY_POLICY_KEY) || '{}') || {}; } catch (e) {}
    const ids = [...new Set(Object.keys(apps).concat(Object.keys(policy)))].sort();
    const rows = ids.map((id) => {
      const a = apps[id] || { led: [], ent: [] };
      const B = GifOS.big;
      const spent = B ? a.led.reduce((t, e) => { try { return B.add(t, B.of(e.amount || 0)); } catch (x) { return t; } }, B.ZERO) : null;
      const cap = (policy[id] && policy[id].maxAmount) || PAY_DEFAULT_MAX;
      const led = a.led.map((e) =>
        '<div class="pay-led-row"><span class="mono">' + payUsd(e.amount) + '</span> ' +
        escapeHtml(e.reason || '') + ' <span class="pay-dim">' + escapeHtml(e.rail || '') +
        (e.at ? ' · ' + (GifOS.i18n ? GifOS.i18n.fmt.date(e.at) : new Date(e.at).toLocaleDateString()) : '') + '</span></div>').join('');
      const ent = a.ent.map((e) =>
        '<span class="pay-ent" data-app="' + escapeHtml(id) + '" data-sku="' + escapeHtml(e.sku) + '">' + escapeHtml(e.sku) +
        ' <button class="pay-ent-del row-del" data-key="' + escapeHtml(e.key) + '" data-app="' + escapeHtml(id) + '" data-sku="' + escapeHtml(e.sku) + '" title="' + escapeHtml(ST('settings.pay.forget')) + '">' + DEL_ICON + '</button></span>').join(' ');
      return '<div class="pay-app" data-app="' + escapeHtml(id) + '">' +
        '<div class="pay-head"><b>' + escapeHtml(payScopeName(id)) + '</b><span class="pay-dim">' + escapeHtml(ST('settings.pay.count', { n: a.led.length, total: payUsd(String(spent)) })) + '</span></div>' +
        (ent ? '<div class="pay-ents">' + escapeHtml(ST('settings.pay.purchased')) + ' ' + ent + '</div>' : '') +
        led +
        '<div class="pay-cap-row"><label class="set-label">' + escapeHtml(ST('settings.pay.ceiling')) + '<input class="pay-cap" data-app="' + escapeHtml(id) + '" type="number" min="0" step="1" aria-label="' + escapeHtml(ST('settings.pay.ceiling')) + '" value="' + (function () { try { return Number(GifOS.big.str(GifOS.big.div(cap, 10000))) / 100; } catch (e) { return ''; } })() + '"></label></div>' +
        '</div>';
    }).join('');
    const lead = rows
      ? escapeHtml(ST('settings.pay.leadSome'))
      : escapeHtml(ST('settings.pay.leadNone'));
    const support = (typeof GifOS !== 'undefined' && GifOS.charge && typeof GifOS.charge.paymentSupportHtml === 'function')
      ? '<p class="add-help" id="pay-support">' + GifOS.charge.paymentSupportHtml() + '</p>' : '';
    return '<div id="set-pay"><p class="add-help">' + lead + '</p>' + support + (rows || '') + '</div>';
  }
  function wirePaySection(box) {
    for (const inp of box.querySelectorAll('.pay-cap')) {
      inp.addEventListener('change', () => {
        const usd = Number(inp.value);
        if (!isFinite(usd) || usd < 0) return;
        let p = {}; try { p = JSON.parse(localStorage.getItem(PAY_POLICY_KEY) || '{}') || {}; } catch (e) {}
        p[inp.dataset.app] = Object.assign(p[inp.dataset.app] || {}, { maxAmount: String(Math.round(usd * 100)) + '0000' });
        localStorage.setItem(PAY_POLICY_KEY, JSON.stringify(p));
      });
    }
    for (const btn of box.querySelectorAll('.pay-ent-del')) {
      btn.addEventListener('click', () => {
        if (/^pay\.ent:/.test(btn.dataset.key || '')) localStorage.removeItem(btn.dataset.key);
        const chip = btn.closest('.pay-ent'); if (chip) chip.remove();
      });
    }
  }

  async function showSettings(opts) {
    opts = opts || {};
    if (GifOS.recent) { GifOS.recent.used('page:settings'); if (GifOS.homeView) GifOS.homeView.repaint(); }
    closeContext();
    if (I18N) await I18N.load(['settings', 'common']).catch(() => null); // before any t() below
    // The field shows the address that is in effect: on gifos.app only one this field saved (gifos_relay_chosen,
    // the rule of js/relay-config.js GIFOS_storedRelay, which index.html does not load).
    let relay = '';
    try { const v = localStorage.getItem('gifos_relay') || ''; relay = (!siteEnv().onSite(location.hostname) || localStorage.getItem('gifos_relay_chosen') === v) ? v : ''; } catch (e) {}

    // Storage facts for the Advanced section.
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate().catch(() => null) : null;
    const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted().catch(() => false) : false;
    const storageLine = est ? ST('settings.storage.usage', { used: fmtBytes(est.usage || 0), quota: fmtBytes(est.quota || 0) }) : ST('settings.storage.unavailable');
    const persistLine = persisted ? ST('settings.storage.protectedLine') : ST('settings.storage.notProtectedLine');

    let prefs = null; try { prefs = await store.getState('sys::prefs'); } catch (e) {}
    // The words of Settings → Language and region (and the shared formatters).
    if (I18N) await I18N.load(['settings', 'common']).catch(() => null);
    const curColor = (prefs && prefs.bg && prefs.bg.color) || '#0a0a0f';

    const nameNow = (store.identity().name || '').trim();
    const aiN = AI_TYPES.filter((t) => { const c = aiCfgAll()[t.key] || {}; return !!(c.url || c.app); }).length;
    const apiN = Object.keys(apiCfgAll()).length;
    const payN = Object.keys(payLedger()).length;
    const nameStatus = nameNow || ST('settings.you.notSet');
    const aiStatus = aiN ? ST('settings.ai.count', { n: aiN }) : ST('settings.ai.notSetUp');
    const apiStatus = apiN ? ST('settings.accounts.count', { n: apiN }) : ST('settings.accounts.none');
    const payStatus = payN ? ST('settings.pay.apps', { n: payN }) : ST('settings.pay.nothing');
    const relayStatus = relay ? ST('settings.conn.own') : ST('settings.conn.standard');

    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal wide settings-sheet';
    box.innerHTML =
      '<header class="set-head">' +
        '<div class="set-head-start"><button type="button" class="set-textbtn" id="set-back" hidden>' + escapeHtml(ST('settings.back')) + '</button></div>' +
        '<h3 id="set-title">' + escapeHtml(ST('settings.title')) + '</h3>' +
        '<div class="set-head-end"><span id="set-save-note" class="set-save-note" aria-live="polite"></span>' +
          '<button type="button" class="set-textbtn" id="set-cancel" hidden>' + escapeHtml(ST('settings.cancel')) + '</button>' +
          '<button type="button" class="set-textbtn" id="set-save" hidden>' + escapeHtml(ST('settings.save')) + '</button>' +
          '<button type="button" class="set-textbtn" id="set-close">' + escapeHtml(ST('settings.close')) + '</button></div>' +
      '</header>' +
      '<div class="set-body">' +
        '<section data-page="root">' +
          '<div class="set-group">' + escapeHtml(ST('settings.root.groupYou')) + '</div><div class="set-card">' +
            '<button type="button" class="set-row" id="set-go-you"><span class="set-row-t"><b>' + escapeHtml(ST('settings.you.title')) + '</b><span>' + escapeHtml(ST('settings.you.sub')) + '</span></span><span class="set-status" id="set-status-name">' + escapeHtml(nameStatus) + '</span><span class="chev" aria-hidden="true">›</span></button>' +
          '</div>' +
          '<div class="set-group">' + escapeHtml(ST('settings.root.groupLook')) + '</div><div class="set-card">' +
            '<button type="button" class="set-row" id="set-go-look"><span class="set-row-t"><b>' + escapeHtml(ST('settings.look.title')) + '</b><span>' + escapeHtml(ST('settings.look.sub')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
            (I18N ? '<button type="button" class="set-row" id="set-go-language"><span class="set-row-t"><b>' + escapeHtml(I18N.t('settings.lang.row')) + '</b><span id="set-status-lang">' + escapeHtml(localeStatus()) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' : '') +
          '</div>' +
          '<div class="set-group">' + escapeHtml(ST('settings.root.groupApps')) + '</div><div class="set-card">' +
            '<button type="button" class="set-row" id="set-go-ai"><span class="set-row-t"><b>' + escapeHtml(ST('settings.ai.title')) + '</b><span id="set-status-ai">' + escapeHtml(aiStatus) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
            '<button type="button" class="set-row" id="set-go-accounts"><span class="set-row-t"><b>' + escapeHtml(ST('settings.accounts.title')) + '</b><span>' + escapeHtml(ST('settings.accounts.sub')) + '</span></span><span class="set-status" id="set-status-api">' + escapeHtml(apiStatus) + '</span><span class="chev" aria-hidden="true">›</span></button>' +
            '<button type="button" class="set-row" id="set-go-data"><span class="set-row-t"><b>' + escapeHtml(ST('settings.data.title')) + '</b><span>' + escapeHtml(ST('settings.data.sub')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
            '<button type="button" class="set-row" id="set-go-payments"><span class="set-row-t"><b>' + escapeHtml(ST('settings.pay.title')) + '</b><span id="set-status-pay">' + escapeHtml(payStatus) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
          '</div>' +
          '<div class="set-group">' + escapeHtml(ST('settings.root.groupComputer')) + '</div><div class="set-card">' +
            '<button type="button" class="set-row" id="set-go-system"><span class="set-row-t"><b>' + escapeHtml(ST('settings.system.title')) + '</b><span>' + escapeHtml(ST('settings.system.sub')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
          '</div>' +
        '</section>' +
        '<section data-page="you" hidden>' +
          '<p class="add-help">' + escapeHtml(ST('settings.you.intro')) + '</p>' +
          '<label class="set-label" for="set-name">' + escapeHtml(ST('settings.you.name')) + scopeTag(true) + '</label>' +
          '<input id="set-name" maxlength="' + GifOS.link.NAME_MAX + '" aria-label="' + escapeHtml(ST('settings.you.name')) + '" placeholder="' + escapeHtml(ST('settings.you.namePh')) + '" value="' + escapeHtml(store.identity().name) + '">' +
          '<label class="set-label" for="set-avatar-file">' + escapeHtml(ST('settings.you.picture')) + scopeTag(true) + '</label>' +
          '<p class="add-help">' + escapeHtml(ST('settings.you.pictureHelp')) + '</p>' +
          '<div class="set-avatar-row">' +
            '<img id="set-avatar-preview" alt="" hidden>' +
            '<div class="set-avatar-actions">' +
              '<input id="set-avatar-file" type="file" accept="image/gif,image/png,image/jpeg,image/webp,.gif,.png,.jpg,.jpeg,.webp" aria-label="' + escapeHtml(ST('settings.you.picture')) + '">' +
              '<button type="button" id="set-avatar-remove">' + escapeHtml(ST('settings.you.remove')) + '</button>' +
            '</div>' +
          '</div>' +
          '<p id="set-avatar-err" class="add-help" role="alert"></p>' +
        '</section>' +
        '<section data-page="look" hidden>' +
          '<p class="add-help">' + escapeHtml(ST('settings.look.intro')) + '</p>' +
          '<div class="set-group">' + escapeHtml(ST('settings.look.background')) + scopeTag(false) + '</div>' +
          '<div class="set-card set-pad">' +
            '<label class="set-label" for="set-bg-color">' + escapeHtml(ST('settings.look.color')) + '</label>' +
            '<div class="bg-row">' +
              '<input type="color" id="set-bg-color" value="' + escapeHtml(curColor) + '" aria-label="' + escapeHtml(ST('settings.look.colorAria')) + '">' +
              '<button type="button" id="set-bg-image">' + escapeHtml(ST('settings.look.usePicture')) + '</button>' +
              '<button type="button" id="set-bg-reset" class="ghost" aria-label="' + escapeHtml(ST('settings.look.resetBgAria')) + '">' + escapeHtml(ST('settings.look.reset')) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="set-group">' + escapeHtml(ST('settings.look.textSize')) + scopeTag(false) + '</div>' +
          '<div class="set-card set-pad">' +
            '<p class="add-help">' + escapeHtml(ST('settings.look.textSizeHelp')) + '</p>' +
            '<div class="ts-row"><button type="button" id="ts-minus" class="ghost" aria-label="' + escapeHtml(ST('settings.look.smaller')) + '">A−</button><span id="ts-val" class="mono" aria-live="polite"></span><button type="button" id="ts-plus" class="ghost" aria-label="' + escapeHtml(ST('settings.look.bigger')) + '">A+</button><button type="button" id="ts-reset" class="ghost" aria-label="' + escapeHtml(ST('settings.look.resetSizeAria')) + '">' + escapeHtml(ST('settings.look.reset')) + '</button></div>' +
          '</div>' +
        // the Home look list comes last: the rows above keep the places they have on a release
          (GifOS.homeView && GifOS.homeView.available() ? GifOS.homeView.settingsHtml(scopeTag) : '') +
        '</section>' +
        (I18N ? '<section data-page="language" hidden>' + langSectionHtml() + '</section>' : '') +
        '<section data-page="ai" hidden>' + aiSectionHtml() + '</section>' +
        '<section data-page="accounts" hidden>' + apiSectionHtml() + '</section>' +
        '<section data-page="data" hidden><div id="set-data-box"></div></section>' +
        '<section data-page="payments" hidden>' + paySectionHtml() + '</section>' +
        '<section data-page="system" hidden>' +
          '<div class="set-card">' +
            '<button type="button" class="set-row" id="set-go-storage"><span class="set-row-t"><b>' + escapeHtml(ST('settings.storage.title')) + '</b><span>' + escapeHtml(storageLine.replace(/<[^>]+>/g, '')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
            '<button type="button" class="set-row" id="set-go-updates"><span class="set-row-t"><b>' + escapeHtml(ST('settings.updates.title')) + '</b><span>' + escapeHtml(ST('settings.updates.sub')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
            '<button type="button" class="set-row" id="set-go-connection"><span class="set-row-t"><b>' + escapeHtml(ST('settings.conn.title')) + '</b><span>' + escapeHtml(relayStatus) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
          '</div>' +
          '<div class="set-gap"></div>' +
          '<div class="set-card">' +
            '<button type="button" class="set-row danger" id="set-go-erase"><span class="set-row-t"><b>' + escapeHtml(ST('settings.erase.title')) + '</b><span>' + escapeHtml(ST('settings.erase.sub')) + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
          '</div>' +
        '</section>' +
        '<section data-page="storage" hidden>' +
          '<p class="add-help" id="set-storage-line">' + escapeHtml(ST('settings.storage.lead')) + ' ' + richHtml(storageLine) + '<br>' + escapeHtml(persistLine) + '</p>' +
          (persisted ? '' : '<button type="button" class="widebtn" id="set-persist">' + escapeHtml(ST('settings.storage.protect')) + '</button>') +
        '</section>' +
        '<section data-page="updates" hidden>' +
          '<details class="adv" id="set-advanced" open><summary class="set-sr" tabindex="-1">' + escapeHtml(ST('settings.system.title')) + '</summary>' +
          '<h4 id="set-version-h">' + escapeHtml(ST('settings.updates.title')) + '</h4>' +
          '<div id="set-version"><p class="add-help">' + STh('settings.updates.running', { version: VERSION }) + '</p></div>' +
          '</details></section>' +
        '<section data-page="connection" hidden>' +
          '<p class="add-help">' + STh('settings.conn.intro') + '</p>' +
          '<label class="set-label" for="set-relay">' + escapeHtml(ST('settings.conn.own')) + '</label>' +
          '<input id="set-relay" aria-label="' + escapeHtml(ST('settings.conn.own')) + '" placeholder="' + escapeHtml(ST('settings.conn.ph')) + '" value="' + escapeHtml(relay) + '">' +
          '<button type="button" class="widebtn" id="set-relay-test">' + escapeHtml(ST('settings.conn.test')) + '</button>' +
          '<p class="add-help" id="set-relay-status" aria-live="polite"></p>' +
        '</section>' +
        '<section data-page="erase" hidden>' +
          '<button type="button" class="widebtn" id="set-backup">' + escapeHtml(ST('settings.erase.backup')) + '</button>' +
          '<button type="button" class="widebtn danger" id="set-erase">' + escapeHtml(ST('settings.erase.go')) + '</button>' +
        '</section>' +
      '</div>';
    bg.appendChild(box);
    const TITLES = {
      root: ST('settings.title'), you: ST('settings.you.title'), look: ST('settings.look.title'), language: I18N ? I18N.t('settings.lang.title') : '', ai: ST('settings.ai.title'),
      accounts: ST('settings.accounts.title'), payments: ST('settings.pay.title'), system: ST('settings.system.title'),
      storage: ST('settings.storage.title'), updates: ST('settings.updates.title'), connection: ST('settings.conn.title'),
      erase: ST('settings.erase.title'), data: ST('settings.data.title'),
    };
    let stack = ['root'];
    // One save model on every page. Name, the invite connection, and AI wait
    // for Save. Look, payments, and connected accounts still apply on their
    // own controls (a tested account is the only way an account is stored).
    // undefined = the picture was not touched. null = Remove. An object is a new file.
    const avatarHashNow = () => {
      if (box._avatarDraft === undefined) {
        const a = store.identity().avatar;
        return (a && a.hash) || '';
      }
      return (box._avatarDraft && box._avatarDraft.hash) || '';
    };
    const readDeferred = () => ({
      name: (box.querySelector('#set-name') || {}).value || '',
      avatar: avatarHashNow(),
      relay: (box.querySelector('#set-relay') || {}).value || '',
      ai: AI_TYPES.map((t) => {
        const sel = box.querySelector('.ai-src[data-ai="' + t.key + '"]');
        const fields = {};
        box.querySelectorAll('.ai-f[data-ai="' + t.key + '"]').forEach((i) => { fields[i.getAttribute('data-f')] = i.value; });
        return { src: sel ? sel.value : '', fields };
      }),
    });
    let savedSnap = '';
    const snapNow = () => { savedSnap = JSON.stringify(readDeferred()); };
    const isDirty = () => JSON.stringify(readDeferred()) !== savedSnap;
    const paintNameStatus = () => {
      const nameEl = box.querySelector('#set-name');
      const ns = box.querySelector('#set-status-name');
      if (nameEl && ns) ns.textContent = nameEl.value.trim() || ST('settings.you.notSet');
    };
    const paintActions = () => {
      const dirty = isDirty();
      const saveBtn = box.querySelector('#set-save');
      const cancelBtn = box.querySelector('#set-cancel');
      const closeBtn = box.querySelector('#set-close');
      if (saveBtn) saveBtn.hidden = !dirty;
      if (cancelBtn) cancelBtn.hidden = !dirty;
      if (closeBtn) closeBtn.hidden = dirty;
    };
    const showPage = (id) => {
      box.querySelectorAll('[data-page]').forEach((s) => { s.hidden = s.getAttribute('data-page') !== id; });
      box.dataset.page = id;
      const title = box.querySelector('#set-title');
      if (title) title.textContent = TITLES[id] || ST('settings.title');
      const backBtn = box.querySelector('#set-back');
      if (backBtn) backBtn.hidden = id === 'root';
      if (id === 'root') paintNameStatus();
      paintActions();
      const body = box.querySelector('.set-body');
      if (body) body.scrollTop = 0;
    };
    const go = (id) => {
      stack.push(id);
      showPage(id);
      const backBtn = box.querySelector('#set-back');
      if (backBtn && !backBtn.hidden) backBtn.focus();
    };
    const back = () => {
      if (stack.length > 1) stack.pop();
      showPage(stack[stack.length - 1] || 'root');
      if ((stack[stack.length - 1] || 'root') === 'root') {
        const you = box.querySelector('#set-go-you');
        if (you) you.focus();
      }
    };
    box.querySelectorAll('[id^="set-go-"]').forEach((btn) => {
      const id = btn.id.replace('set-go-', '');
      btn.onclick = () => go(id);
    });
    for (const i of box.querySelectorAll('input[type=password]')) pwEye(i);
    wireAiSection(box);
    wireApiSection(box);
    wireDataSection(box);
    wirePaySection(box);
    wireLangSection(box);
    const paintAvatar = () => {
      const img = box.querySelector('#set-avatar-preview');
      if (!img) return;
      let url = '';
      if (box._avatarDraft === undefined) {
        const a = store.identity().avatar;
        url = (a && a.url) || '';
      } else if (box._avatarDraft && box._avatarDraft.b64) {
        url = 'data:' + box._avatarDraft.mime + ';base64,' + box._avatarDraft.b64;
      }
      if (url) { img.src = url; img.hidden = false; }
      else { img.removeAttribute('src'); img.hidden = true; }
    };
    const avatarErr = box.querySelector('#set-avatar-err');
    const avatarFile = box.querySelector('#set-avatar-file');
    if (avatarFile) avatarFile.addEventListener('change', () => {
      const f = avatarFile.files && avatarFile.files[0];
      avatarFile.value = '';
      if (!f) return;
      if (avatarErr) avatarErr.textContent = '';
      const go = (GifOS.avatar && GifOS.avatar.prepareFile) ? GifOS.avatar.prepareFile(f) : Promise.resolve({ ok: false, error: ST('settings.you.pictureErr') });
      Promise.resolve(go).then((res) => {
        if (!box.isConnected) return;
        if (!res || !res.ok) { if (avatarErr) avatarErr.textContent = (res && res.error) || ST('settings.you.pictureErr'); return; }
        box._avatarDraft = { mime: res.mime, hash: res.hash, b64: res.b64 };
        paintAvatar();
        const note = box.querySelector('#set-save-note');
        if (note && note.textContent === ST('settings.saved')) note.textContent = '';
        paintActions();
      });
    });
    const avatarRemove = box.querySelector('#set-avatar-remove');
    if (avatarRemove) avatarRemove.onclick = () => {
      box._avatarDraft = null;
      if (avatarErr) avatarErr.textContent = '';
      paintAvatar();
      const note = box.querySelector('#set-save-note');
      if (note && note.textContent === ST('settings.saved')) note.textContent = '';
      paintActions();
    };
    paintAvatar();
    snapNow();
    const markDirty = (e) => {
      const t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('#set-name, #set-relay, #set-avatar-file, .ai-f, .ai-src')) {
        const note = box.querySelector('#set-save-note');
        if (note && note.textContent === ST('settings.saved')) note.textContent = '';
        paintActions();
      }
    };
    box.addEventListener('input', markDirty);
    box.addEventListener('change', markDirty);

    const vc = box.querySelector('#set-version');
    // What's new opens the Updates page. #set-advanced stays a details.adv so the
    // deep link still targets that id, and it is not the first .adv (AI is).
    const revealVersion = () => {
      if (opts.focus !== 'version') return;
      stack = ['root', 'system', 'updates'];
      showPage('updates');
      const adv = box.querySelector('#set-advanced');
      if (adv) adv.open = true;
      const h = box.querySelector('#set-version-h') || box.querySelector('#set-version');
      if (h && h.scrollIntoView) h.scrollIntoView({ block: 'start' });
    };
    const unfoldNew = opts.focus === 'version';
    // An ?edge link lands here: Updates, Advanced / testing open, and the edge
    // confirm up. It never switches anything by itself.
    const revealTesting = () => {
      if (opts.focus !== 'testing') return;
      stack = ['root', 'system', 'updates'];
      showPage('updates');
      const t = box.querySelector('#set-testing');
      if (t) { t.open = true; if (t.scrollIntoView) t.scrollIntoView({ block: 'start' }); }
    };
    paintVersion(vc, null, unfoldNew, opts.focus === 'testing');
    revealVersion();
    revealTesting();
    checkForUpdate(true).then((ok) => { paintVersion(vc, ok ? null : 'offline', unfoldNew); revealVersion(); });
    box.querySelector('#set-bg-color').addEventListener('input', (e) => setBackgroundColor(e.target.value));
    box.querySelector('#set-bg-image').onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = () => { if (inp.files[0]) setBackgroundImage(inp.files[0]); };
      inp.click();
    };
    box.querySelector('#set-bg-reset').onclick = () => resetBackground();
    const tsVal = box.querySelector('#ts-val');
    const paintTs = () => { tsVal.textContent = Math.round(getUiScale() * 100) + '%'; };
    paintTs();
    box.querySelector('#ts-plus').onclick = () => { setUiScale(getUiScale() + 0.1); paintTs(); };
    box.querySelector('#ts-minus').onclick = () => { setUiScale(getUiScale() - 0.1); paintTs(); };
    box.querySelector('#ts-reset').onclick = () => { setUiScale(1); paintTs(); };
    if (GifOS.homeView && GifOS.homeView.available()) GifOS.homeView.wireSettings(box);
    box.querySelector('#set-relay-test').onclick = () => {
      const out = box.querySelector('#set-relay-status');
      // index.html does not load relay-config.js, so a blank field still means
      // the standard connection the apps use.
      let url = box.querySelector('#set-relay').value.trim() || root.GIFOS_RELAY || siteEnv().relay;
      out.textContent = ST('settings.conn.testing', { url });
      let done = false;
      const finish = (msg) => { if (!done) { done = true; out.textContent = msg; } };
      try {
        const ws = new WebSocket(url.replace(/\/$/, '') + '/s/connection-test?role=client');
        const timer = setTimeout(() => { finish(ST('settings.conn.noAnswer')); try { ws.close(); } catch (e) {} }, 8000);
        ws.onmessage = () => { clearTimeout(timer); finish(ST('settings.conn.connected')); try { ws.close(); } catch (e) {} };
        ws.onerror = () => { clearTimeout(timer); finish(ST('settings.conn.failed')); };
      } catch (e) { finish(ST('settings.conn.error', { message: String(e.message || e) })); }
    };
    const eraseBtn = box.querySelector('#set-erase');
    if (eraseBtn) eraseBtn.onclick = () => { eraseBtn.focus(); resetFlow(); };
    const backupBtn = box.querySelector('#set-backup');
    if (backupBtn) backupBtn.onclick = () => { backupDesktop().catch(() => {}); };
    const persistBtn = box.querySelector('#set-persist');
    if (persistBtn) persistBtn.onclick = async () => {
      const ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false;
      if (ok) {
        persistBtn.textContent = ST('settings.storage.protected');
        persistBtn.disabled = true;
      } else {
        persistBtn.textContent = ST('settings.storage.declined');
        persistBtn.disabled = false;
      }
    };
    // Save writes the deferred fields and stays. Cancel puts them back.
    // Close is only there when nothing is waiting, and it does not write.
    // Accounts still save only through Test & save.
    const saveAll = () => {
      const relayEl = box.querySelector('#set-relay');
      const nameEl = box.querySelector('#set-name');
      const v = relayEl ? relayEl.value.trim() : '';
      try {
        if (v) { localStorage.setItem('gifos_relay', v); localStorage.setItem('gifos_relay_chosen', v); }   // chosen: the mark that this field set it
        else { localStorage.removeItem('gifos_relay'); localStorage.removeItem('gifos_relay_chosen'); }
      } catch (e) {}
      if (nameEl) store.setName(nameEl.value);
      if (box._avatarDraft !== undefined) {
        store.setAvatar(box._avatarDraft);
        box._avatarDraft = undefined;
      }
      if (box._saveAi) box._saveAi();
      snapNow();
      paintAvatar();
      paintNameStatus();
      const note = box.querySelector('#set-save-note');
      if (note) note.textContent = ST('settings.saved');
      paintActions();
    };
    const revertDeferred = () => {
      let snap; try { snap = JSON.parse(savedSnap); } catch (e) { return; }
      const nameEl = box.querySelector('#set-name');
      const relayEl = box.querySelector('#set-relay');
      if (nameEl) nameEl.value = snap.name || '';
      if (relayEl) relayEl.value = snap.relay || '';
      box._avatarDraft = undefined;
      paintAvatar();
      if (avatarErr) avatarErr.textContent = '';
      (snap.ai || []).forEach((row, i) => {
        const t = AI_TYPES[i];
        if (!t || !row) return;
        const sel = box.querySelector('.ai-src[data-ai="' + t.key + '"]');
        if (sel) { sel.value = row.src || ''; if (sel.onchange) sel.onchange(); }
        box.querySelectorAll('.ai-f[data-ai="' + t.key + '"]').forEach((inp) => {
          const f = inp.getAttribute('data-f');
          if (row.fields && Object.prototype.hasOwnProperty.call(row.fields, f)) inp.value = row.fields[f];
        });
      });
      paintNameStatus();
      const note = box.querySelector('#set-save-note');
      if (note) note.textContent = '';
      paintActions();
    };
    box.querySelector('#set-save').onclick = () => saveAll();
    box.querySelector('#set-cancel').onclick = () => revertDeferred();
    box.querySelector('#set-close').onclick = () => { if (!isDirty()) dlg.close(); };
    box.querySelector('#set-back').onclick = () => back();
    const dlg = armDialog(bg, box, {
      label: ST('settings.title'),
      initial: opts.focus === 'version' ? '#set-back' : '#set-go-you',
      onEscape: () => {
        if (box.dataset.page === 'erase') back();
        else if (isDirty()) revertDeferred();
        else dlg.close();
      },
    });
    bg.addEventListener('click', (e) => {
      if (e.target !== bg) return;
      if (window.matchMedia('(max-width: 700px)').matches) return;
      if (!isDirty()) dlg.close();
    });
    showPage('root');
    if (opts.focus === 'version') revealVersion();
    if (opts.focus === 'testing') revealTesting();
    // Opened over the sheet, so it is the dialog in front.
    if (opts.pin) confirmPin(opts.pin);
  }

  // ----- the three version moves, all channel-aware (see the root loader) -----
  // Edge and older releases are reached only through confirmPin() below. Each
  // switch records gifos_pin_until — the loader's proof that it was confirmed.
  // A pin never expires, so the receipt stored here is always '0'.
  // gifos_reseed tells the build we're switching TO to re-bake its default apps on
  // first load (see reseedDefaultsIfNeeded) — set on every build move so the new
  // build's default apps actually land instead of the ones baked at seed time.
  const pinUntil = () => '0';
  // PIN to an immutable /versions/<v>/ snapshot (an older release, for testing).
  // Clears the edge channel so the loader honours the pin.
  function pinTo(v) {
    try { localStorage.setItem('gifos_pin', v); localStorage.setItem('gifos_pin_until', pinUntil()); localStorage.removeItem('gifos_channel'); localStorage.setItem('gifos_reseed', '1'); } catch (e) {}
    location.replace('/versions/' + v + '/');
  }
  // USE THE LIVE RELEASE: default channel (no pin, no edge). The loader resolves
  // version.json.latest and lands on that snapshot.
  function useRelease() {
    try { localStorage.removeItem('gifos_pin'); localStorage.removeItem('gifos_channel'); localStorage.removeItem('gifos_pin_until'); localStorage.setItem('gifos_reseed', '1'); } catch (e) {}
    location.replace('/?stable&ts=' + Date.now());
  }
  // LOAD THE UNRELEASED EDGE build at the site root. Opt into the edge channel and
  // re-pull the whole shell fresh so the newest root code actually lands. A
  // re-pull while already on edge keeps the time the switch ends.
  async function loadEdge() {
    if (!(await reachable())) {
      showConfirm(ST('settings.updates.offlineTitle'), ST('settings.updates.offlineBody'), [{ label: ST('settings.ok') }]);
      return;
    }
    const already = attachedTo() === EDGE;
    try {
      localStorage.setItem('gifos_channel', 'edge'); localStorage.removeItem('gifos_pin'); localStorage.setItem('gifos_reseed', '1');
      if (!already || localStorage.getItem('gifos_pin_until') === null) localStorage.setItem('gifos_pin_until', pinUntil());
    } catch (e) {}
    await refreshShell();
    location.replace('/?ts=' + Date.now());
  }

  // THE CONFIRM for leaving the latest release (v = EDGE or an older version).
  // It states the risks, and its button stays off until the word is typed,
  // so no single tap, stray click or link can switch a computer.
  function confirmPin(v) {
    const edge = v === EDGE;
    const word = edge ? 'EDGE' : v;
    const noBanner = !edge && cmpVer(v, PIN_BANNER_SINCE) < 0;
    const risks = (edge ? [
      STh('settings.pin.riskEdge1'),
      STh('settings.pin.riskEdge2'),
      STh('settings.pin.riskEdge3'),
    ] : [
      STh('settings.pin.riskOld1'),
      STh('settings.pin.riskOld2'),
      noBanner ? STh('settings.pin.riskOldNoBanner', { version: v }) : STh('settings.pin.riskOldBanner'),
    ]);
    const step = '<label class="set-label" for="pin-word">' + STh('settings.pin.type', { word }) + '</label>' +
          '<input id="pin-word" class="pin-word" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="' + escapeHtml(ST('settings.pin.typeAria', { word })) + '">';
    const goLabel = edge ? ST('settings.pin.switchEdge') : ST('settings.pin.switchTo', { version: v });
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal pin-confirm';
    box.innerHTML =
      '<h3>' + escapeHtml(edge ? ST('settings.pin.titleEdge') : ST('settings.pin.titleVer', { version: v })) + '</h3>' +
      '<p class="add-help">' + escapeHtml(ST('settings.pin.intro')) + '</p>' +
      '<ul class="pin-risks">' + risks.map((r) => '<li>' + r + '</li>').join('') + '</ul>' + step +
      '<div class="modal-actions">' +
        '<button type="button" class="danger pin-go" disabled>' + escapeHtml(goLabel) + '</button>' +
        '<button type="button" class="ghost pin-cancel">' + escapeHtml(ST('settings.cancel')) + '</button>' +
      '</div>';
    bg.appendChild(box);
    const go = box.querySelector('.pin-go');
    const cancel = box.querySelector('.pin-cancel');
    const dlg = armDialog(bg, box, { label: edge ? ST('settings.pin.dialogEdge') : ST('settings.pin.switchTo', { version: v }), initial: cancel });
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      dlg.close();
      if (edge) loadEdge(); else pinTo(v);
    };
    cancel.onclick = () => dlg.close();
    bg.addEventListener('click', (e) => { if (e.target === bg) dlg.close(); });
    const ok = () => box.querySelector('.pin-word').value.trim().toUpperCase() === word.toUpperCase();
    box.addEventListener('input', () => { go.disabled = !ok(); });
    box.addEventListener('change', () => { go.disabled = !ok(); });
    go.onclick = () => { if (ok()) commit(); };
    const w = box.querySelector('.pin-word');
    if (w) w.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ok()) commit(); });
  }

  // THE HEADER INDICATOR: while this computer is on edge or an older release,
  // the menubar itself says "Pinned: edge" or "Pinned: v0.9.x" and offers
  // "Back to current release". It is never dismissible, and it does not add a
  // second row. Narrow headers show a shorter label; the button's name stays.
  // A pin does not end, so this copy has no time input: while attached, it shows.
  function pinHeadCopy(to) {
    if (!to) return null;
    return {
      label: to === EDGE ? ST('settings.pin.headEdge') : ST('settings.pin.headVer', { version: to }),
      action: ST('settings.pin.back'),
    };
  }
  function paintPinHead() {
    const to = attachedTo();
    const old = document.getElementById('pin-bar');
    if (old) old.remove();
    document.body.style.removeProperty('--pinbar-h');
    let el = document.getElementById('pin-head');
    // The header paints at boot, before the words are in: load them, then paint again.
    if (to && GifOS.i18n && !GifOS.i18n.has('settings.pin.back')) { GifOS.i18n.load('settings').then(paintPinHead); return; }
    const copy = pinHeadCopy(to);
    if (!copy) { if (el) el.remove(); return; }
    const menu = document.querySelector('.menubar');
    if (!menu) return;
    if (!el) {
      el = document.createElement('span');
      el.id = 'pin-head'; el.className = 'pin-head'; el.setAttribute('role', 'status');
      const crumbs = document.getElementById('crumbs');
      menu.insertBefore(el, crumbs && crumbs.nextSibling ? crumbs.nextSibling : menu.firstChild);
    }
    el.innerHTML =
      '<span class="pin-head-t">' + escapeHtml(copy.label) + '</span>' +
      '<button type="button" id="pin-back" aria-label="' + escapeHtml(copy.action) + '">' +
        '<span class="pin-back-wide">' + escapeHtml(copy.action) + '</span>' +
        '<span class="pin-back-narrow">' + escapeHtml(ST('settings.pin.useLatest')) + '</span></button>';
    el.querySelector('#pin-back').onclick = () => useRelease();
  }

  // gifos_pin_ended — a build that predates the confirm sent this computer
  // back to latest (reset:). A pin does not end on its own, so nothing here
  // clears one. An expired: note left by a build that used to time a pin out
  // is still explained once, then dropped.
  async function notePinEnded() {
    let v = '';
    try { v = localStorage.getItem('gifos_pin_ended') || ''; localStorage.removeItem('gifos_pin_ended'); } catch (e) {}
    const m = /^(expired|reset|floor):(.+)$/.exec(v);
    if (!m) return;
    if (GifOS.i18n) await GifOS.i18n.load('settings').catch(() => null);
    const what = m[2] === EDGE ? ST('settings.pin.whatEdge') : ST('settings.pin.whatVer', { version: m[2] });
    showModal(ST('settings.pin.endedTitle'), STh(m[1] === 'expired' ? 'settings.pin.endedExpired' : m[1] === 'floor' ? 'settings.pin.endedFloor' : 'settings.pin.endedReset', { what }));
  }

  // ?edge (query or hash) never switches anyone — the loader stores nothing for
  // it. At most it opens the edge confirm, so a tester's link lands on the same
  // deliberate step as everyone else. The flag is stripped so a reload does not
  // ask again.
  function handleEdgeLink() {
    const inQuery = /[?&]edge(=|&|$)/.test(location.search);
    const inHash = /[#&]edge(=[^&]*)?(&|$)/.test(location.hash);
    if (!inQuery && !inHash) return;
    try {
      const q = new URLSearchParams(location.search); q.delete('edge');
      const qs = q.toString();
      const h = location.hash.replace(/([#&])edge(=[^&]*)?(&|$)/, (all, a, b, c) => (c ? a : '')).replace(/^#$/, '');
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + h);
    } catch (e) {}
    if (attachedTo() === EDGE) return;
    showSettings({ focus: 'testing', pin: EDGE });
  }

  // Render Settings → Updates. On top, the one choice for everybody: "Latest
  // release (recommended)", with its notes folded behind it and, when this
  // computer is switched away, "Return to latest". Below, collapsed, "Advanced
  // / testing": the edge build and the older releases, each behind confirmPin.
  // Rows say their own state inline (running / latest pills). `net` is
  // 'offline' when the live version.json check just failed. `unfoldNew` (the
  // update bar's "What's new" deep-link) unfolds the latest release's notes.
  // `openTesting` opens the testing section (an ?edge link); otherwise a
  // repaint keeps whatever the person left open.
  function paintVersion(container, net, unfoldNew, openTesting) {
    if (!container) return;
    const pinned = pinnedVersion();
    const offline = net === 'offline';
    const onEdge = runningEdge();
    const to = attachedTo();
    const prevTesting = container.querySelector('#set-testing');
    const testingOpen = !!openTesting || !!(prevTesting && prevTesting.open);
    // Edge builds carry a monotonic build number (build.js), not a release version.
    const newerEdge = onEdge && edgeBuild > BUILD;   // a fresher edge build is out

    // ---- LATEST: the recommended (and default) choice ----
    const latestLine = !versionChecked
      ? escapeHtml(offline ? ST('settings.updates.couldntCheck') : ST('settings.updates.checking'))
      : escapeHtml(to ? 'v' + latestVersion : ST('settings.updates.latestFollows', { version: latestVersion }));
    const away = to === EDGE ? escapeHtml(ST('settings.updates.onEdge'))
      : to ? escapeHtml(ST('settings.updates.pinnedTo', { version: to })) : '';
    const latestCard =
      '<div class="vlatest' + (to ? '' : ' on') + '" data-selected="' + (to ? '0' : '1') + '">' +
        '<span class="vlatest-mark" aria-hidden="true">' + (to ? '' : '✓') + '</span>' +
        '<span class="vlatest-t"><b>' + escapeHtml(ST('settings.updates.latest')) + '</b><span>' + latestLine + '</span>' +
          (away ? '<span class="vlatest-away">' + away + '</span>' : '') + '</span>' +
        (to ? '<button type="button" class="vbtn" id="set-latest">' + escapeHtml(ST('settings.updates.returnLatest')) + '</button>' : '') +
      '</div>';

    // ---- RELEASE rows, newest first, notes FOLDED behind each. A row is
    // "running" only when it's the pinned/current build. Until version.json
    // has been read, latestVersion is only this build's own VERSION ('edge' on
    // the root): no row may claim "latest", and the edge sentinel is never a
    // release row. ----
    const sorted = availableVersions.filter((v) => versionChecked || v !== EDGE).slice().sort(cmpVer).reverse();
    const rowHtml = (v, action) => {
      const isLive = versionChecked && v === latestVersion;
      const isRunning = !onEdge && (pinned ? v === pinned : v === VERSION);
      const e = notesFor(v);
      const hasNotes = entryHasNotes(e);
      const critical = !!(e && e.critical && !onEdge && cmpVer(v, VERSION) > 0);
      const dateTag = (e && e.date) ? '<span class="cl-date">' + escapeHtml(e.date) + '</span>' : '';
      const tags = (isLive ? '<span class="vpill live">' + escapeHtml(ST('settings.updates.pillLatest')) + '</span>' : '') +
                   (isRunning ? '<span class="vpill run">' + escapeHtml(ST('settings.updates.pillRunning')) + '</span>' : '') +
                   (critical ? '<span class="vpill crit">' + escapeHtml(ST('settings.updates.pillCritical')) + '</span>' : '');
      const head =
        '<span class="vcaret' + (hasNotes ? '' : ' vcaret-empty') + '" aria-hidden="true">▸</span>' +
        '<span class="vlabel">v' + escapeHtml(v) + ' ' + tags + dateTag + '</span>';
      const row = !hasNotes
        ? '<div class="vrow vrow-plain"><div class="vhead">' + head + '</div></div>'
        : '<details class="vrow"' + (critical || (unfoldNew && isLive) ? ' open' : '') + '>' +
            '<summary class="vhead">' + head + '</summary>' +
            '<div class="vnotes">' + releaseNotesHtml(e) + '</div></details>';
      return '<div class="vitem">' + row + (isRunning ? '' : action) + '</div>';
    };
    const main = sorted.filter((v) => versionChecked && v === latestVersion).map((v) => rowHtml(v, ''));
    const older = sorted.filter((v) => !(versionChecked && v === latestVersion));

    // ---- ADVANCED / TESTING (collapsed): edge, then older releases ----
    const edgeOn = to === EDGE;
    const edgeLabel = edgeOn ? ST(newerEdge ? 'settings.updates.edgeUpdate' : 'settings.updates.edgeRepull') : ST('settings.updates.edgeUse');
    const edgeRow =
      '<div class="vitem"><details class="vrow vedge">' +
        '<summary class="vhead">' +
          '<span class="vcaret" aria-hidden="true">▸</span>' +
          '<span class="vlabel">' + escapeHtml(ST('settings.updates.edgeBuild')) +
            (onEdge ? ' <span class="vpill run">' + escapeHtml(ST('settings.updates.pillRunning')) + '</span>' : '') + '</span>' +
        '</summary>' +
        '<div class="vnotes"><p class="add-help">' + escapeHtml(ST('settings.updates.edgeHelp')) + '</p></div>' +
      '</details>' +
      '<button type="button" class="vbtn' + (edgeOn && !newerEdge ? ' ghost' : '') + '" id="set-edge">' + edgeLabel + '</button></div>';
    const olderHtml = older.map((v) => rowHtml(v, '<button type="button" data-v="' + escapeHtml(v) + '" class="vbtn rollback">' + escapeHtml(ST('settings.updates.pin')) + '</button>')).join('');
    const testing =
      '<details class="vtesting" id="set-testing"' + (testingOpen ? ' open' : '') + '>' +
        '<summary class="vhead"><span class="vcaret" aria-hidden="true">▸</span>' + escapeHtml(ST('settings.updates.testing')) + '</summary>' +
        '<p class="add-help">' + escapeHtml(ST('settings.updates.testingHelp')) + '</p>' +
        '<div class="vlist">' + edgeRow + olderHtml + '</div>' +
      '</details>';

    container.innerHTML =
      (offline ? '<p class="add-help bad">' + escapeHtml(ST('settings.updates.offlineBad')) + '</p>' : '') +
      latestCard + '<div class="vlist">' + main.join('') + '</div>' + testing;
    const lb = container.querySelector('#set-latest');
    if (lb) lb.onclick = (ev) => { ev.preventDefault(); useRelease(); };
    const eb = container.querySelector('#set-edge');
    if (eb) eb.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (edgeOn) loadEdge(); else confirmPin(EDGE); };
    container.querySelectorAll('.vbtn[data-v]').forEach((b) => {
      const v = b.getAttribute('data-v');
      // preventDefault so a click on the button inside a <summary> switches builds
      // instead of toggling the fold; stopPropagation keeps it off the summary too.
      b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); confirmPin(v); };
    });
  }

  // The changelog entry for a specific release version (or null).
  function notesFor(v) {
    if (!Array.isArray(changelog)) return null;
    return changelog.find((e) => e && e.version === v) || null;
  }
  // Does a changelog entry have anything to unfold? Notes are split into
  // "features" and "fixes" (short bullets); "notes" is the old flat list.
  function entryHasNotes(e) {
    return !!(e && (['features', 'fixes', 'notes'].some((k) => Array.isArray(e[k]) && e[k].length) || e.headline));
  }
  // A single release's notes, rendered for the fold behind its picker row:
  // headline, then "New" and "Fixed" bullet lists (whichever the release has).
  function releaseNotesHtml(e) {
    if (!e) return '';
    const list = (title, arr) => {
      if (!Array.isArray(arr) || !arr.length) return '';
      return (title ? '<div class="cl-sub">' + title + '</div>' : '') +
        '<ul class="cl-notes">' + arr.map((n) => '<li>' + escapeHtml(String(n)) + '</li>').join('') + '</ul>';
    };
    return (e.headline ? '<div class="cl-headline">' + escapeHtml(e.headline) + '</div>' : '') +
           list(ST('settings.updates.notesNew'), e.features) + list(ST('settings.updates.notesFixed'), e.fixes) + list('', e.notes);
  }

  addBtn.addEventListener('click', showAddDialog);

  // ---------- invite history ----------
  // run.html records every invite link you open (as a client) into this shared
  // localStorage list; the desktop just reads and prunes it. Purely local.
  const INVITE_HIST = 'gifos_invite_history';
  function loadInviteHistory() { try { const h = JSON.parse(localStorage.getItem(INVITE_HIST) || '[]'); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
  function saveInviteHistory(h) { try { localStorage.setItem(INVITE_HIST, JSON.stringify(h)); } catch (e) { /* private mode */ } }
  function relTime(ts) {
    if (GifOS.i18n) return GifOS.i18n.fmt.relative(ts || 0);
    const s = Math.max(0, (Date.now() - (ts || 0)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function shortInviteUrl(u) { try { const x = new URL(u); return (x.pathname.replace(/^\//, '') || 'run.html') + x.hash; } catch (e) { return u; } }
  function showHistory() {
    closeContext();
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal wide';
    bg.appendChild(box);
    const paint = () => {
      const h = loadInviteHistory();
      const rows = h.length ? h.map((e, i) =>
        '<div class="hist-row">' +
          '<a class="hist-open" data-url="' + escapeHtml(e.url || '') + '">' +
            '<span class="hist-name">' + escapeHtml(e.name || dt('desktop.history.invite')) + '</span>' +
            '<span class="hist-meta">' + escapeHtml(relTime(e.ts) + ' · ' + shortInviteUrl(e.url || '')) + '</span>' +
          '</a>' +
          '<button type="button" class="hist-del row-del" data-i="' + i + '" title="' + escapeHtml(dt('desktop.history.remove')) + '" aria-label="' + escapeHtml(dt('desktop.history.remove')) + '">' + DEL_ICON + '</button>' +
        '</div>').join('')
        : '<p class="add-help">' + escapeHtml(dt('desktop.history.none')) + '</p>';
      box.innerHTML =
        '<h3>' + escapeHtml(dt('desktop.history.title')) + '</h3>' +
        '<p class="add-help">' + escapeHtml(dt('desktop.history.intro')) + '</p>' +
        '<div class="hist-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="ghost" id="hist-close">' + escapeHtml(dt('desktop.history.close')) + '</button></div>' +
        // "Clear all" is demoted to a small link, well clear of Close, so it can't
        // be fat-fingered — only Close should be an easy target. (It still confirms.)
        (h.length ? '<div class="hist-clearwrap"><a class="hist-clear-link" id="hist-clear">' + escapeHtml(dt('desktop.history.clearLink')) + '</a></div>' : '');
      // Tapping a row opens the invite in a new tab — a direct gesture, so it's
      // allowed on iOS (unlike the deferred app-open, which reserves its tab).
      box.querySelectorAll('.hist-open').forEach((a) => { a.onclick = () => { const u = a.getAttribute('data-url'); if (u && /^https?:\/\//i.test(u)) root.open(u, '_blank'); }; });
      box.querySelectorAll('.hist-del').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); const arr = loadInviteHistory(); arr.splice(+b.getAttribute('data-i'), 1); saveInviteHistory(arr); paint(); }; });
      const clr = box.querySelector('#hist-clear'); if (clr) clr.onclick = () => {
        const n = loadInviteHistory().length;
        showConfirm(dt('desktop.history.clearTitle'), dt('desktop.history.clearBody', { n }),
          [{ label: dt('desktop.history.clearAll'), danger: true, fn: () => { saveInviteHistory([]); paint(); } }]);
      };
      box.querySelector('#hist-close').onclick = () => bg._close();
    };
    paint();
    const dlg = armDialog(bg, box, { label: dt('desktop.history.title'), initial: '#hist-close' });
    bg._close = () => dlg.close();
    bg.addEventListener('click', (e) => { if (e.target === bg) bg._close(); });
  }
  const histBtn = document.getElementById('history-btn');
  if (histBtn) histBtn.addEventListener('click', showHistory);

  // Turn a pasted index.html into a real App GIF on the desktop.
  async function createAppFromHtml(name, html, iconSrc) {
    return createAppFromFiles(name, { 'index.html': html }, iconSrc);
  }

  // Turn a set of files (index.html + optional js/css/assets) into an App GIF.
  // iconSrc (optional data URL) or a <link rel="icon"> inside index.html becomes
  // the GIF's visible artwork + desktop thumbnail.
  async function createAppFromFiles(name, files, iconSrc) {
    let manifest = {};
    if (files['manifest.json']) { try { manifest = JSON.parse(bytesToText(files['manifest.json'])); } catch (e) {} }
    const appName = (name || manifest.name || 'My App').toString().trim() || 'My App';
    const slug = (manifest.appId || appName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';
    const hasIndex = !!files['index.html'];
    files = Object.assign({}, files);
    files['manifest.json'] = JSON.stringify(Object.assign(
      { gifos: '1.0', appId: slug, name: appName, entry: 'index.html', capabilities: { db: true } }, manifest));

    // Artwork: explicit icon, else an icon declared inside index.html.
    let preview = null;
    const idxHtml = !hasIndex ? '' : (typeof files['index.html'] === 'string' ? files['index.html'] : bytesToText(files['index.html']));
    const src = iconSrc || (hasIndex ? iconFromHtml(idxHtml) : null);
    if (src) { try { preview = await imageToPreview(src); } catch (e) { /* fall back to swatch */ } }

    let seed = 0; for (let i = 0; i < slug.length; i++) seed = (seed * 31 + slug.charCodeAt(i)) >>> 0;
    const bytes = await gif.encode(files, { accent: [123, 92, 255], preview, seed });
    const fileId = store.uid('file');
    const iconName = appName + '.gif';
    await store.putFile({ id: fileId, name: iconName, bytes, kind: 'gif', isApp: hasIndex, appId: slug, mime: 'image/gif' });
    await saveItem({ id: store.uid('item'), kind: 'file', fileId, name: iconName,
      parent: currentFolder, iconSize: 64 }, { at: { x: 60, y: 60 } });
    await load(); render();
    return fileId;
  }
  const bytesToText = (b) => gif.bytesToText(b);
  // Accept either raw HTML or an AI reply wrapped in a ```html fence.
  function extractHtml(s) {
    const m = s.match(/```(?:html)?\s*([\s\S]*?)```/i);
    return (m ? m[1] : s).trim();
  }
  function iconFromHtml(html) {
    // Find the whole <link rel="icon"> tag, then pull href from it (any attr
    // order); the delimiter backreference tolerates quotes inside a data URL.
    const link = html.match(/<link\b[^>]*\brel=["']icon["'][^>]*>/i);
    if (link) { const h = link[0].match(/\bhref=(["'])([\s\S]*?)\1/i); if (h) return h[2]; }
    const meta = html.match(/<meta\b[^>]*\bname=["']gifos-icon["'][^>]*>/i);
    if (meta) { const c = meta[0].match(/\bcontent=(["'])([\s\S]*?)\1/i); if (c) return c[2]; }
    return null;
  }
  // Rasterize an image (data URL / object URL, incl. SVG) to a 96×96 RGB332
  // preview frame the GIF encoder can embed as the app's artwork.
  function imageToPreview(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const S = 96;
        const c = document.createElement('canvas'); c.width = S; c.height = S;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#0a0a0f'; ctx.fillRect(0, 0, S, S);
        // cover-fit
        const scale = Math.max(S / (img.width || S), S / (img.height || S));
        const w = (img.width || S) * scale, h = (img.height || S) * scale;
        ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        const data = ctx.getImageData(0, 0, S, S).data;
        const palette = new Array(256 * 3);
        for (let i = 0; i < 256; i++) {
          palette[i * 3] = Math.round(((i >> 5) & 7) * 255 / 7);
          palette[i * 3 + 1] = Math.round(((i >> 2) & 7) * 255 / 7);
          palette[i * 3 + 2] = Math.round((i & 3) * 255 / 3);
        }
        const indices = new Uint8Array(S * S);
        for (let p = 0; p < S * S; p++) {
          const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
          indices[p] = ((r >> 5) & 7) << 5 | ((g >> 5) & 7) << 2 | ((b >> 6) & 3);
        }
        resolve({ width: S, height: S, palette, indices, numColors: 256, minCodeSize: 8 });
      };
      img.onerror = () => reject(new Error('could not load icon image'));
      img.src = src;
    });
  }

  // Add a GIF straight from a web link. The desktop is trusted first-party
  // chrome (unlike a sandboxed app), so a user-typed URL is fetched here and the
  // bytes go through the exact same import path as a dropped file — app GIFs,
  // folder bundles and backups all work. Returns null on success, or a short
  // human error string to show inline (CORS/404/not-a-GIF).
  // Fetch + validate a GIF from a web URL. Returns { bytes, name } or { error }.
  const RUN_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB: the ?run= / add-by-URL download ceiling
  // Above THIS declared size a ?run= link has to be confirmed before a byte
  // is buffered. The ceiling is a feature (a half-gigabyte app is real), but
  // the ceiling is also what a stranger's link can make this tab allocate on
  // a phone before the download has delivered anything — so a link past this
  // line names its source and its size and waits for a tap. Small apps, the
  // common case, open exactly as before.
  const RUN_CONFIRM_BYTES = 64 * 1024 * 1024;
  // onProgress(got, total) — optional, called as the bytes land. A run-link to
  // a half-gigabyte app is minutes of downloading, and this used to report
  // NOTHING for all of it: the desktop sat there looking idle, which is what a
  // dead link looks like too. Every caller now says something.
  // onLarge(total, host) — optional; called ONCE, after the headers and before
  // any allocation, when the declared size is above RUN_CONFIRM_BYTES. Must
  // resolve true to continue; anything else cancels the download unread.
  async function fetchGifFromUrl(raw, onProgress, onLarge) {
    let url;
    try { url = new URL(raw); } catch (e) { return { error: dt('desktop.fetch.notLink') }; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: dt('desktop.fetch.onlyHttp') };
    let buf;
    try {
      const r = await fetch(url.toString(), { redirect: 'follow' });
      if (!r.ok) return { error: dt('desktop.fetch.status', { status: r.status }) };
      // Read up to the ceiling WHILE it streams: a link to a multi-gigabyte
      // file must fail with a message, not by exhausting the tab's memory
      // before arrayBuffer() ever returns. The ceiling is well above any App
      // GIF (the inflate cap is 2 GB−1 on the unpacked side).
      const cl = Number(r.headers.get('content-length'));
      if (cl > RUN_MAX_BYTES) { try { r.body && r.body.cancel(); } catch (e) {} return { error: dt('desktop.fetch.tooBig', { mb: Math.round(RUN_MAX_BYTES / 1048576) }) }; }
      if (onLarge && cl > RUN_CONFIRM_BYTES) {
        let ok = false;
        try { ok = await onLarge(cl, url.host); } catch (e) { ok = false; }
        if (ok !== true) { try { r.body && r.body.cancel(); } catch (e) {} return { cancelled: true, error: dt('desktop.fetch.cancelled') }; }
      }
      if (r.body && typeof r.body.getReader === 'function') {
        const reader = r.body.getReader();
        // One buffer when the length is declared. Keeping every chunk and
        // concatenating at the end holds the download TWICE at the moment of
        // the copy, and half a gigabyte doubled is where the tab dies. A
        // content-length that turns out to be a lie falls back to the list.
        let fixed = cl > 0 && cl <= RUN_MAX_BYTES ? new Uint8Array(cl) : null;
        let chunks = fixed ? null : [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > RUN_MAX_BYTES) { try { reader.cancel(); } catch (e) {} return { error: dt('desktop.fetch.tooBig', { mb: Math.round(RUN_MAX_BYTES / 1048576) }) }; }
          if (fixed && total > fixed.length) { chunks = [fixed.subarray(0, total - value.length)]; fixed = null; }
          if (fixed) fixed.set(value, total - value.length); else chunks.push(value);
          if (onProgress) { try { onProgress(total, cl > 0 ? cl : 0); } catch (e) {} }
        }
        if (fixed) {
          buf = total === fixed.length ? fixed : fixed.subarray(0, total);
        } else {
          buf = new Uint8Array(total); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
        }
      } else {
        buf = new Uint8Array(await r.arrayBuffer());
        if (buf.length > RUN_MAX_BYTES) return { error: dt('desktop.fetch.tooBig', { mb: Math.round(RUN_MAX_BYTES / 1048576) }) };
      }
    } catch (e) {
      // A TypeError from fetch is the CORS/network signature. Anything else —
      // an aborted read, running out of memory on a half-gigabyte app — must
      // say what it was: for a while EVERY failure here was blamed on CORS,
      // including a 500 MB download dying in a private tab.
      if (e instanceof TypeError) {
        return { error: dt('desktop.fetch.network') };
      }
      return { error: dt('desktop.fetch.partway', { detail: (e && e.name ? e.name + ': ' : '') + ((e && e.message) || dt('desktop.fetch.unknownError')) }) };
    }
    if (!(buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46)) return { error: dt('desktop.fetch.notGif') };
    let name = '';
    try { name = decodeURIComponent((url.pathname.split('/').pop() || '').split('?')[0]); } catch (e) {}
    name = (name || 'download').replace(/[^\w.\-]+/g, '_');
    if (!/\.gif$/i.test(name)) name += '.gif';
    return { bytes: buf, name };
  }

  async function addFromUrl(raw, onProgress) {
    const r = await fetchGifFromUrl(raw, onProgress);
    if (r.error) return r.error;
    await importFiles([new File([r.bytes], r.name, { type: 'image/gif' })], 60, 60);
    return null;
  }

  // ?run=<gif url> — fetch the GIF, drop it into Stolen Apps, and run it. A
  // shareable "open this app" link. Same-tab redirect to run.html (a boot-time
  // window.open would be popup-blocked). Non-app GIFs (folders, backups, plain)
  // are still filed in; only real app GIFs auto-run.
  // A catalog SLUG instead of a URL: ?run=anyroad. The store's own layout is
  // the rule (/apps/<slug>/<slug>.gif, one copy, nowhere else — on the public
  // site repo that path has no site/ prefix), so this
  // resolves rather than invents — and it is what makes a run-link something a
  // person can type and read: /?run=anyroad&go.at=Grand%20Canyon&go.fly=1.
  // Anything with a scheme, a dot, or a slash is left alone as a plain URL.
  // A GitHub "blob" link is the page ABOUT the file — HTML, and served with
  // no CORS header, so the fetch below fails and the person who copied the
  // link from their address bar is told "couldn't load that link" for a GIF
  // that is right there. raw.githubusercontent.com serves the bytes, with
  // access-control-allow-origin: *, so the blob form is rewritten to it.
  // (github.com/<owner>/<repo>/raw/<ref>/<path> redirects there itself but
  // the redirect hop is what loses CORS; it is rewritten for the same reason.)
  function resolveRunTarget(raw) {
    if (/^[a-z0-9][a-z0-9-]{0,63}$/i.test(raw)) {
      return location.origin + '/apps/' + raw.toLowerCase() + '/' + raw.toLowerCase() + '.gif';
    }
    const gh = /^https?:\/\/(?:www\.)?github\.com\/([^\/?#]+)\/([^\/?#]+)\/(?:blob|raw)\/([^?#]+)$/i.exec(raw);
    if (gh) return 'https://raw.githubusercontent.com/' + gh[1] + '/' + gh[2] + '/' + gh[3];
    return raw;
  }

  async function handleRunParam() {
    let raw = '', fromHash = false;
    // go.<key>=<value> — what the link asks the app to OPEN ON, carried through
    // to run.html untouched. Read from wherever run= came from, because the two
    // halves of one link must never take different paths. The runtime drops any
    // key the app's manifest didn't declare and asks before delivering the rest
    // (runtime.js declaredLaunch), so nothing here needs to judge them.
    const launch = [];
    const collect = (sp) => { sp.forEach((v, k) => { if (k.length > 3 && k.slice(0, 3) === 'go.') launch.push([k, v]); }); };
    try {
      const q = new URLSearchParams(location.search);
      raw = q.get('run') || '';
      // …or from the HASH. The query is what today's frozen snapshots read,
      // so the loader carries that; the hash form is accepted too so a
      // pretty-router path (404.html folds query into hash) can carry a
      // run-link without a second special case.
      if (!raw) { raw = new URLSearchParams(location.hash.slice(1)).get('run') || ''; fromHash = !!raw; }
      collect(fromHash ? new URLSearchParams(location.hash.slice(1)) : q);
    } catch (e) {}
    if (!raw) return;
    raw = resolveRunTarget(raw);
    // Strip run= from the address bar first — from WHEREVER it came — so a
    // refresh or a back never re-runs it.
    try {
      let rest = location.hash;
      if (fromHash) {
        const h = new URLSearchParams(location.hash.slice(1));
        h.delete('run');
        for (const [k] of launch) h.delete(k);
        const q = h.toString();
        rest = q ? '#' + q : '';
      }
      history.replaceState(null, '', location.pathname + rest);
    } catch (e) {}
    const mb = (n) => (n >= 1048576 ? sizeIn(Math.round(n / 1048576), 'MB', 0) : sizeIn(Math.max(1, Math.round(n / 1024)), 'KB', 0));
    const busy = showBusy(dt('desktop.run.openingTitle'), dt('desktop.run.downloading'));
    // A big one asks first. The link came from a stranger's page; before this
    // tab buffers hundreds of megabytes on that page's say-so, the person
    // sees where it comes from and how much it is, and taps. Cancel leaves
    // nothing behind: no bytes were read, nothing was stored.
    const confirmLarge = (total, host) => new Promise((resolve) => {
      busy.hide();
      showConfirm(dt('desktop.run.largeTitle'),
        dt('desktop.run.largeBody', { size: mb(total), host: escapeHtml(host) }),
        [{ label: dt('desktop.run.download', { size: mb(total) }), fn: () => { busy.show(); resolve(true); } }],
        () => resolve(false));
    });
    const r = await fetchGifFromUrl(raw, (got, total) => {
      busy.say(total ? dt('desktop.run.downloadingOf', { got: mb(got), total: mb(total) }) : dt('desktop.run.downloadingGot', { got: mb(got) }),
        total ? got / total : null);
    }, confirmLarge);
    if (r.cancelled) { busy.close(); return; }
    if (r.error) { busy.close(); showModal(dt('desktop.run.cantRun'), escapeHtml(r.error)); return; }
    // Storing a half-gigabyte app is where a private/incognito window gives
    // up (tiny storage quota) — that failure must name itself, not vanish as
    // an unhandled rejection while the desktop sits there looking idle.
    let archive, m, isApp, fileId;
    try {
      busy.say(dt('desktop.run.unpacking', { name: escapeHtml(dispName(r.name)) }), null);
      ({ archive, m, isApp } = await readIncoming(r.bytes));
      fileId = store.uid('file');
      // a link brought it: its abilities wait for this person's yes (runtime.js abilityOn)
      await store.putFile({ id: fileId, name: r.name, bytes: r.bytes, kind: 'gif', isApp, appId: m.appId || null, accent: m.accent || null, mime: 'image/gif', arrived: 'link' });
      await ensureSystemItems(); // guarantees the 'sys_stolen' folder exists
      await saveItem({ id: store.uid('item'), kind: 'file', fileId, name: r.name, parent: 'sys_stolen', iconSize: 64 });
      await load();
    } catch (e) {
      busy.close();
      showModal(dt('desktop.run.cantSave'),
        dt('desktop.run.cantSaveBody', { detail: escapeHtml((e && e.name ? e.name + ': ' : '') + ((e && e.message) || dt('desktop.fetch.unknownError'))) }));
      return;
    }
    busy.close();
    if (isApp) {
      const go = launch.map(([k, v]) => '&' + encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('');
      location.href = 'run.html#id=' + encodeURIComponent(fileId) + nsParam('&db=') + go;
      return;
    }
    render();
    showModal(dt('desktop.run.addedTitle'), dt('desktop.run.addedBody', { name: escapeHtml(dispName(r.name)) }));
  }

  // gifos_gone=<v> — 404.html set it when the release this computer was pinned
  // to (or last knew as current) is no longer shipped, and bounced here. Say
  // so ONCE, in one line: which build went away, which one this is, and that
  // nothing of theirs moved. Read-and-clear so a refresh never repeats it.
  function noteRetiredBuild() {
    let gone = '';
    try { gone = localStorage.getItem('gifos_gone') || ''; localStorage.removeItem('gifos_gone'); } catch (e) {}
    if (!gone || !/^\d+\.\d+\.\d+(\.\d+)?$/.test(gone)) return;
    const here = VERSION === 'edge' ? (BUILD ? dt('desktop.retired.edgeBuild', { build: BUILD }) : dt('desktop.retired.edge')) : 'v' + VERSION;
    showModal(dt('desktop.retired.title', { gone }),
      dt('desktop.retired.body', { gone, here: escapeHtml(here) }));
  }

  // #folder=<folder>[&select=<fileId>] — open the Home Screen on a folder, with one file in it selected (the
  // /subscription Receipts table opens a purchase's receipt this way: #folder=purchases&select=<receipt fileId>).
  // <folder> is a folder's item id, or a system folder's short name (purchases -> sys_purchases). The file wins: it
  // is shown wherever it sits now (a receipt moved out of Purchases is still found). Neither there: say so, once.
  // In the HASH like #place= (the channel loader carries the hash across a version redirect, never the query).
  async function handleFolderParam() {
    let folder = '', select = '';
    try {
      const h = GifOS.link.home(location.hash);   // the one link module (js/core/link.js)
      folder = h.folder; select = h.select;
      if (!folder && !select) return;
      const rest = GifOS.link.homeHash({ place: h.place, rest: h.rest });
      history.replaceState(null, '', location.pathname + location.search + (rest ? '#' + rest : ''));
    } catch (e) { return; }
    await drainPendingReceipts();   // a receipt minted a moment ago is placed first
    const it = select ? items.find((i) => i.fileId === select && i.kind !== 'folder') : null;
    const f = folder ? items.find((i) => i.kind === 'folder' && (i.id === folder || i.id === 'sys_' + folder)) : null;
    if (!it && !f) {
      showModal(dt('desktop.folderLink.noneTitle'), select ? dt('desktop.folderLink.noFileBody') : dt('desktop.folderLink.noneBody'));
      return;
    }
    await navTo(it ? (it.parent || null) : f.id);
    if (!it) return;
    selectedId = it.id;
    await render();
    const node = surface.querySelector('.icon[data-id="' + (window.CSS && CSS.escape ? CSS.escape(it.id) : it.id) + '"]');
    if (node) { node.classList.add('selected'); try { node.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) {} }
  }

  // The same link followed in a tab that already shows the Home Screen.
  window.addEventListener('hashchange', () => { const h = GifOS.link.home(location.hash); if (h.folder || h.select) handleFolderParam(); });

  // #place=<fileId> — finish an App Store install. store.js downloaded and
  // verified the GIF and wrote the FILE; the icon's cell is not its business,
  // because saveItem is the only thing that decides where an arrival lands. So
  // the store hands the fileId back here and the icon arrives on the Home
  // Screen the same way every other icon does.
  //
  // In the HASH, not the query: the channel loader carries `pathname + hash`
  // across a version redirect and drops the search, so a pinned visitor's
  // install would otherwise reach the desktop with the icon silently missing.
  async function handlePlaceParam() {
    let fileId = '', from = '';
    try {
      const q = GifOS.link.home(location.hash);   // the one link module (js/core/link.js)
      fileId = q.place; from = GifOS.link.extra(q, 'from');
    } catch (e) {}
    if (!fileId) return;
    // Strip it first: a refresh must never re-place the icon.
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    const f = await store.getFile(fileId).catch(() => null);
    if (!f) { showModal(dt('desktop.place.nothingTitle'), dt('desktop.place.nothingBody')); return; }
    // Already on the desktop (a double-back, a re-shared link): show it, don't
    // add a second icon for the same file.
    if (items.some((i) => i.fileId === fileId)) { render(); return; }
    // A Provider app (manifest `provides`, docs/providers.md) files itself
    // into the Providers folder — recognition is a PLACE, and a store install
    // should land active, not wearing the red ✕ on the Home Screen.
    let isProvider = false;
    try {
      const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
      const m = await getAppMeta(fileId, bytes);
      isProvider = !!(m && m.provides && m.provides.length);
    } catch (e) { /* not decodable — plain install */ }
    if (isProvider) await ensureSystemItems(); // the folder must exist to land in
    await saveItem({ id: store.uid('item'), kind: 'file', fileId, name: f.name,
      parent: isProvider ? 'sys_providers' : null, iconSize: 64 });
    await load();
    render();
    const name = (f.name || dt('desktop.place.theApp')).replace(/\.gif$/i, ''); // showConfirm escapes the title; labels are textContent
    showConfirm(dt('desktop.place.installed', { name }),
      isProvider ? dt('desktop.place.providerBody') : dt('desktop.place.homeBody'),
      [
        { label: dt('desktop.place.open', { name }), fn: () => { location.href = 'run.html#id=' + encodeURIComponent(fileId) + nsParam('&db='); } },
        from === 'store' ? { label: dt('desktop.place.backToStore'), fn: () => { location.href = storeHref(); } } : null,
      ].filter(Boolean));
  }

  function showAddDialog() {
    closeContext();
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    const box = document.createElement('div'); box.className = 'modal wide';
    box.innerHTML =
      '<h3>' + escapeHtml(dt('desktop.add.title')) + '</h3>' +
      // The store first: "where do I get apps?" is the question this dialog is
      // opened to answer, and browsing a catalog beats pasting a link.
      '<div class="add-actions">' +
        '<button id="ad-store">' + escapeHtml(dt('desktop.add.store')) + '</button>' +
      '</div>' +
      '<div class="add-actions">' +
        '<button id="ad-file">' + escapeHtml(dt('desktop.add.file')) + '</button>' +
        '<button id="ad-folder">' + escapeHtml(dt('desktop.add.folder')) + '</button>' +
      '</div>' +
      '<div class="add-url-row">' +
        '<input id="ad-url" type="url" placeholder="' + escapeHtml(dt('desktop.add.urlPlaceholder')) + '" autocomplete="off" autocapitalize="off" spellcheck="false">' +
        '<button id="ad-url-go">' + escapeHtml(dt('desktop.add.urlGo')) + '</button>' +
      '</div>' +
      '<p class="add-help" id="ad-url-msg"></p>' +
      '<p class="add-help">' + dt('desktop.add.shareHelp') + '</p>' +
      '<div class="add-sep"></div>' +
      '<h4>' + escapeHtml(dt('desktop.add.aiTitle')) + '</h4>' +
      '<p class="add-help">' + dt('desktop.add.aiHelp') + '</p>' +
      '<textarea id="ad-prompt" class="mono" readonly rows="5">' + escapeHtml(AI_PROMPT) + '</textarea>' +
      '<button id="ad-copy" class="widebtn">' + escapeHtml(dt('desktop.add.copy')) + '</button>' +
      '<div class="add-sep"></div>' +
      '<h4>' + escapeHtml(dt('desktop.add.builderTitle')) + '</h4>' +
      '<p class="add-help">' + dt('desktop.add.builderHelp') + '</p>' +
      '<input id="ad-name" placeholder="' + escapeHtml(dt('desktop.add.namePlaceholder')) + '">' +
      '<textarea id="ad-html" rows="4" placeholder="' + escapeHtml(dt('desktop.add.htmlPlaceholder')).replace(/'/g, '&#39;') + '"></textarea>' +
      '<div class="add-sep"></div>' +
      '<p class="add-help">' + dt('desktop.add.signHelp') + '</p>' +
      '<div class="modal-actions">' +
        '<button id="ad-create">' + escapeHtml(dt('desktop.add.create')) + '</button>' +
        '<button class="ghost" id="ad-close">' + escapeHtml(dt('desktop.add.close')) + '</button>' +
      '</div>';
    bg.appendChild(box);
    const dlg = armDialog(bg, box, { label: dt('desktop.add.title') });
    const shut = () => dlg.close();

    box.querySelector('#ad-store').onclick = () => { location.href = storeHref(); };
    if (!offers('store')) box.querySelector('#ad-store').hidden = true;   // a site without the App Store offers no way there
    box.querySelector('#ad-file').onclick = () => { shut(); fileInput.click(); };
    box.querySelector('#ad-folder').onclick = () => { shut(); newFolder(60, 60); };
    const urlInput = box.querySelector('#ad-url'), urlBtn = box.querySelector('#ad-url-go'), urlMsg = box.querySelector('#ad-url-msg');
    const goUrl = async () => {
      const v = urlInput.value.trim();
      if (!v) { urlInput.focus(); return; }
      urlBtn.disabled = true; urlMsg.textContent = dt('desktop.add.fetching'); urlMsg.className = 'add-help';
      const err = await addFromUrl(v, (got, total) => {
        const mb = (n) => (n >= 1048576 ? sizeIn(Math.round(n / 1048576), 'MB', 0) : sizeIn(Math.max(1, Math.round(n / 1024)), 'KB', 0));
        urlMsg.textContent = total ? dt('desktop.add.fetchingOf', { got: mb(got), total: mb(total) }) : dt('desktop.add.fetchingGot', { got: mb(got) });
      });
      if (err) { urlBtn.disabled = false; urlMsg.textContent = err; urlMsg.className = 'add-help bad'; return; }
      shut();
    };
    urlBtn.onclick = goUrl;
    urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goUrl(); } });
    box.querySelector('#ad-copy').onclick = () => {
      const t = box.querySelector('#ad-prompt'); t.select();
      try { document.execCommand('copy'); } catch (e) {}
      if (navigator.clipboard) navigator.clipboard.writeText(AI_PROMPT).catch(() => {});
      box.querySelector('#ad-copy').textContent = dt('desktop.add.copied');
    };
    box.querySelector('#ad-create').onclick = async () => {
      const html = extractHtml(box.querySelector('#ad-html').value);
      if (!html) { box.querySelector('#ad-html').focus(); return; }
      shut();
      await createAppFromHtml(box.querySelector('#ad-name').value, html);
    };
    box.querySelector('#ad-close').onclick = () => shut();
    bg.addEventListener('click', (e) => { if (e.target === bg) shut(); });
  }

  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    fileInput.value = '';
    if (files.length) await importFiles(files, 60, 60);
  });

  restoreInput.addEventListener('change', async (e) => {
    const f = (e.target.files || [])[0];
    restoreInput.value = '';
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const archive = await gif.decode(bytes).catch(() => null);
    if (!archive || !archive.files['desktop.json']) {
      showModal(dt('desktop.restoreFile.notBackupTitle'), dt('desktop.restoreFile.notBackupBody'));
      return;
    }
    showConfirm(dt('desktop.restoreFile.title'),
      dt('desktop.restoreFile.body'),
      [{ label: dt('desktop.restoreFile.replace'), danger: true, fn: () => restoreDesktop(archive) }]);
  });

  // Dev-only escape hatch — dies before 1.0. Backup is one click away on purpose.
  function resetFlow() {
    // Same channel as eraseReloadUrl: pin, edge, or the live release. Not a
    // reinstall of whatever gifos.app calls latest.
    const channel = dt('desktop.reset.channel');
    const backToErase = () => { const b = document.getElementById('set-erase'); if (b) b.focus(); };
    showConfirm(dt('desktop.reset.title'),
      dt('desktop.reset.body', { channel }),
      [
        { label: dt('desktop.reset.backupFirst'), fn: async () => {
          if (!(await backupDesktop().then(() => true, () => false))) return; // no backup, no erase
          showConfirm(dt('desktop.reset.doneTitle'), dt('desktop.reset.doneBody', { channel }),
            [{ label: dt('desktop.reset.erase'), danger: true, fn: eraseComputer }], backToErase, { alert: true });
        } },
        { label: dt('desktop.reset.eraseNoBackup'), danger: true, fn: eraseComputer },
      ], backToErase, { alert: true });
  }

  // Static text in index.html carries data-i18n (words), data-i18n-title and
  // data-i18n-aria-label (attributes): English in the markup, the reader's
  // words once the catalog is in. The drop hint is built here, in script.
  function paintStaticText() {
    document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = dt(n.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-title]').forEach((n) => { n.title = dt(n.getAttribute('data-i18n-title')); });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((n) => { n.setAttribute('aria-label', dt(n.getAttribute('data-i18n-aria-label'))); });
    dropHint.textContent = dt('desktop.dropHint');
  }
  // The desktop words load before the first paint; a language change repaints.
  const desktopWords = GifOS.i18n.load(['desktop', 'common']).catch(() => null).then(paintStaticText);
  GifOS.i18n.onChange(() => { paintStaticText(); dropRenderCaches(); render(); });

  // deselect on empty click/tap
  surface.addEventListener('pointerdown', (e) => { if (e.target === surface) { selectedId = null; surface.querySelectorAll('.icon.selected').forEach((n) => n.classList.remove('selected')); } });

  // Any write to a file's bytes (create, rename, sign, wallpaper) or its removal
  // must drop that file's cached record/blob/node, so the next paint rebuilds it
  // from fresh bytes instead of the stale cache. Wrapped once, here, so every
  // call site is covered. Dropped again when the write is DONE: a paint during
  // it read the file as it was before (a new app: no picture at all).
  (function invalidateOnFileWrites() {
    const put = store.putFile.bind(store);
    store.putFile = (rec) => { const drop = () => { if (rec && rec.id) forgetFile(rec.id); }; drop(); const p = put(rec); p.then(drop, drop); return p; };
    const del = store.deleteFile.bind(store);
    store.deleteFile = (id) => { forgetFile(id); return del(id); };
  })();

  // ---------- cross-tab live sync ----------
  // Two tabs on the same origin can be two different screen widths (a phone
  // window next to a desktop one, or a tab opened before a resize and one
  // opened after). Each keeps its OWN grid pitch for its whole life, so an
  // icon another tab just placed lands at that tab's pitch, not this one's.
  // Reread it into this tab's grid the same way start-up does, or the next
  // local placement here measures free cells against positions that only
  // make sense at the other tab's pitch and can double up with them.
  function repaintFromStore() { dropRenderCaches(); load().then(destackForThisScreen).then(render); }
  // Two tabs on the same origin ARE the same desktop (one IndexedDB); keep the
  // views matched. Every local mutation announces on a BroadcastChannel and
  // other tabs re-render; a visibility refresh catches anything missed.
  if ('BroadcastChannel' in root) {
    const sync = new BroadcastChannel(store.syncChannel);
    for (const k of ['putItem', 'deleteItem', 'putFile', 'deleteFile', 'setState', 'deleteState', 'clearAll']) {
      const orig = store[k].bind(store);
      store[k] = (...args) => orig(...args).then((r) => { sync.postMessage(1); return r; });
    }
    let pending = null;
    sync.onmessage = () => { // messages never echo to the posting tab
      if (pending) clearTimeout(pending);
      // Another tab could have rewritten any file's bytes — repaint from scratch.
      pending = setTimeout(() => { pending = null; whenPointerFree(repaintFromStore); }, 200);
    };
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) whenPointerFree(repaintFromStore);
  });

  // ---------- the Back button is part of the OS ----------
  // A computer doesn't close because you pressed Back. At the Home Screen root
  // the press is swallowed; inside a folder it climbs one level — exactly what
  // Back means on a phone. (The browser's long-press/back-menu still exits.)
  if (root.history && root.history.pushState) {
    root.history.replaceState({ gifos: 'base' }, '');
    // Chrome on Android SKIPS a history entry pushed without a user gesture
    // (the "history-manipulation" intervention against back-trapping pages), so
    // arming the trap at load does nothing on a phone — Back sails straight
    // past it. Arm it from the first real interaction instead, when the push
    // carries user activation and the entry sticks. Desktop browsers don't
    // apply the intervention, so this is strictly safer everywhere.
    const arm = () => {
      if (root.history.state && root.history.state.gifos === 'trap') return;
      root.history.pushState({ gifos: 'trap' }, '');
    };
    ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((ev) =>
      root.addEventListener(ev, arm, { capture: true, passive: true }));
    root.addEventListener('popstate', () => {
      if (currentFolder) navTo(upTarget());
      // The Back press itself is a user gesture, so re-pushing here sticks.
      root.history.pushState({ gifos: 'trap' }, '');
    });
  }

  // Reclaim cached downloads left behind by an icon that no longer exists.
  // purgeItem already drops them at every delete, so on a healthy computer
  // this finds nothing — it is here because the leak it catches is measured in
  // GIGABYTES and is completely invisible: storage held forever by an app the
  // user believes they deleted. Fire-and-forget AFTER first paint, so a sweep
  // never costs a millisecond of boot, and silent because "nothing to do" is
  // the expected answer.
  function reclaimOrphanAssets() {
    try { if (store.pruneAssets) store.pruneAssets().catch(() => {}); } catch (e) {}
  }

  // ---------- ornaments for computers that predate them ----------
  // Every app installed before ornaments existed has none, and the icon path
  // falls back to reading the whole app to paint it. getArtCached repairs that
  // for a tile the moment it is PAINTED — but only for tiles that are painted,
  // so an app sitting in a folder nobody has opened keeps paying the old cost
  // indefinitely, and pays it in full the first time it is finally shown.
  //
  // So sweep once, and once only, marked by a stamp the same way the default
  // reseed is. What it is NOT is an eager migration at boot: reading every file
  // means deserialising every app, which is precisely the cost this whole change
  // exists to remove — doing it all at startup would make the first boot after
  // an update the slowest thing the computer ever did. Instead it runs AFTER
  // the first paint, when the screen is already up, one file at a time, yielding
  // between each so a big computer stays responsive throughout.
  //
  // Idempotent and safe to abandon: an interrupted sweep simply does not set the
  // stamp and runs again next boot, and any file it never reaches is still
  // repaired on sight by getArtCached. Nothing here writes a FILE — only the
  // '::art' cache beside it.
  const ART_SWEEP_KEY = nsKey('gifos_art_backfill');
  const ART_SWEEP_V = '1';
  async function backfillOrnaments() {
    if (!store.getArt || !store.putArt) return;
    try { if (localStorage.getItem(ART_SWEEP_KEY) === ART_SWEEP_V) return; } catch (e) { return; }
    const idle = () => new Promise((r) => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => r(), { timeout: 500 });
      else setTimeout(r, 16);
    });
    try {
      const all = await store.allItems();
      const seen = new Set();
      const ids = [];
      for (const it of all) {
        if (!it || !it.fileId || seen.has(it.fileId)) continue;
        seen.add(it.fileId);
        ids.push(it.fileId);
      }
      let made = 0;
      for (const fileId of ids) {
        await idle();
        const have = await store.getArt(fileId).catch(() => null);
        if (have && have.art) continue;
        // One file in memory at a time, and dropped before the next: a sweep
        // that held them all would be a worse memory spike than the paint it
        // is fixing.
        const file = await store.getFile(fileId).catch(() => null);
        if (!file || file.kind !== 'gif' || !file.bytes) continue;
        await Promise.resolve(store.putArt(file)).catch(() => {});
        made++;
      }
      try { localStorage.setItem(ART_SWEEP_KEY, ART_SWEEP_V); } catch (e) {}
      if (made) console.info('[gifos] ornaments backfilled for ' + made + ' file(s)');
    } catch (e) { /* leave the stamp unset — it will try again next boot */ }
  }

  // ---------- default STORE apps: seeded lazily, after the paint ----------
  // The LAZY defaults (gifos-install.js `defaults` without seed: the Whisper
  // provider): signed first-party listings every computer should carry. They
  // never hold the desktop up: the seed waits for the first paint plus an idle moment, needs
  // the network, runs once per computer (the per-slug stamp), and respects a
  // later deletion — a stamped slug is not re-seeded. Placement is saveItem's,
  // like every other icon; the role (Settings → AI models) is assigned only
  // where nothing is assigned yet.
  const storeDefaultsState = { ran: false, results: {} };
  // A lock granted while window.open() is making a tab is dropped: Chrome pauses this page for that moment and refuses
  // the callback ("no longer runnable"). Its work never began, so the lock is asked for again (this runs after the pause); refused
  // twice, the work runs without one, as in a browser that has no locks.
  async function withTabLock(name, fn) {
    for (let i = 0; navigator.locks && navigator.locks.request && i < 2; i++) {
      let began = false;
      try { return await navigator.locks.request(name, () => { began = true; return fn(); }); }
      catch (e) { if (began) throw e; }
    }
    return fn();
  }
  async function seedStoreDefaults() {
    storeDefaultsState.ran = true;
    const inst = GifOS.install; if (!inst || !inst.defaults) return storeDefaultsState;
    if (/^gifos_vm_/.test(store.dbName || '')) return storeDefaultsState;   // a booted image is a snapshot: nothing is added to it
    await checkHomeDefaults().catch(() => {});
    for (const d of inst.defaults) {
      if (d.seed) continue;
      const key = nsKey(inst.stampKey(d.slug));
      // ONE TAB AT A TIME. Two Home tabs opened together on a new computer both
      // read an empty stamp and both installed the app (two copies in
      // Providers). The lock makes the second tab wait, re-read the stamp the
      // first one wrote, and skip. Without Web Locks it runs as before.
      await withTabLock('gifos-default:' + key, async () => {
        let stamp = ''; try { stamp = localStorage.getItem(key) || ''; } catch (e) {}
        const triedAt = /^tried:(\d+)$/.test(stamp) ? Number(stamp.slice(6)) : 0;
        if (stamp === 'done' || (triedAt && Date.now() - triedAt < 86400000)) { storeDefaultsState.results[d.slug] = stamp; return; }
        try {
          // The stamp alone cannot decide: the browser copies a localStorage
          // write to other tabs LATER, so the tab that takes the lock next can
          // still read it empty — and its item list waits on a debounced
          // repaint. The database is shared and current: read its rows under
          // the lock, so an app the other tab just filed is seen here. Read,
          // not load(): a reload could land mid-drag (the up-hole race).
          // Already here (installed by hand, by a meeting's own seed, or by
          // another tab a moment ago)? Stamp and move on.
          const have = (await scanProviders(await store.allItems())).find((p) => p.appId === d.slug);
          let fileId = have ? have.fileId : '', name = have ? have.name : '';
          if (!have) {
            if (!navigator.onLine) { storeDefaultsState.results[d.slug] = 'offline'; return; }
            const app = await inst.listing(d.slug);
            const { bytes, manifest } = await inst.fetchApp(app, null, { provider: d.folder === 'sys_providers' });
            fileId = store.uid('file'); name = (manifest.name || app.name || d.slug) + '.gif';
            await store.putFile({ id: fileId, name, bytes, kind: 'gif', isApp: true, appId: manifest.appId, mime: 'image/gif' });
            // The download took its time; the icon itself waits for the user.
            await quietMoment();
            await ensureSystemItems();
            // saveItem keeps `items` authoritative — no load() after it: a
            // reload here only re-reads what memory already holds.
            await saveItem({ id: store.uid('item'), kind: 'file', fileId, name, parent: d.folder || null, iconSize: 64 }, { into: d.folder || null });
            // render() REPLACES every icon element; a finger or mouse mid-drag
            // would lose its icon. Paint now, or on the pointer's release.
            whenPointerFree(render);
          }
          if (d.role) {
            const cfg = aiCfgAll();
            if (!cfg[d.role] || (!cfg[d.role].app && !cfg[d.role].url)) {
              cfg[d.role] = { app: fileId, appId: d.slug, appName: (name || d.slug).replace(/\.gif$/i, '') };
              try { root.localStorage.setItem(AI_LS, JSON.stringify(cfg)); } catch (e) {}
            }
          }
          try { localStorage.setItem(key, 'done'); } catch (e) {}
          storeDefaultsState.results[d.slug] = have ? 'present' : 'installed';
        } catch (e) {
          try { localStorage.setItem(key, 'tried:' + Date.now()); } catch (e2) {}
          storeDefaultsState.results[d.slug] = 'failed: ' + ((e && e.message) || e);
        }
      });
    }
    return storeDefaultsState;
  }
  // BRING ONE HOME DEFAULT HOME, or up to date: the one install path of every default app, at the setup, right after the
  // first paint, on a tap, and on the daily check.
  //  - An icon that is waiting for its app (`arriving`) gets it.
  //  - A default this Home was never given (a page older than the default) gets its icon, then its app.
  //  - A copy whose bytes are not the listing's (another catalog hash, or none: an older page built it from source) takes
  //    the listing's bytes IN PLACE, so its fileId and every saved record stay; every copy of it, one under a retired id
  //    (`was`) included.
  //  - Given and gone: the person deleted it, and it stays deleted.
  // One tab at a time per app, and one run at a time in this tab: a second ask joins the first.
  const bringing = new Map();
  const repaint = () => { if (renderStats) whenPointerFree(render); };   // never ahead of the boot's own first paint
  function bringHome(d) {
    if (bringing.has(d.slug)) return bringing.get(d.slug);
    const key = nsKey(GifOS.install.stampKey(d.slug));
    const p = withTabLock('gifos-default:' + key, () => bringHomeLocked(d, key)).catch((e) => 'failed: ' + ((e && e.message) || e))
      .then((r) => { bringing.delete(d.slug); storeDefaultsState.results[d.slug] = r; return r; });
    bringing.set(d.slug, p);
    return p;
  }
  // The files this Home holds of a default: the site's own copies, under its id or one it had before.
  const homeCopies = (d, metas) => metas.filter((f) => f && f.isApp && f.isDefault === true && (f.appId === d.appId || d.was.indexOf(f.appId) >= 0));
  async function bringHomeLocked(d, key) {
    // The shared rows, read under the lock: another tab may have just brought it (see seedStoreDefaults).
    const [metas, rows] = await Promise.all([store.allFileMeta(), store.allItems()]);
    const file = (it) => metas.find((f) => f.id === it.fileId);
    const have = homeCopies(d, metas).filter((f) => rows.some((it) => it.fileId === f.id));
    let waiting = rows.filter((it) => it.arriving === d.slug);
    let stamp = ''; try { stamp = localStorage.getItem(key) || ''; } catch (e) {}
    if (!have.length && !waiting.length) {
      if (stamp === 'done') return 'deleted';
      // A BOOTED IMAGE (boot.html) is a snapshot of a Home that was set up (see desktopWasSetUp): nothing is added to it.
      if (/^gifos_vm_/.test(store.dbName || '')) return 'image';
      await quietMoment();   // a new icon takes a cell: not under a finger
      waiting = [await layIcon(d, await homeFolder(d), d.folder ? null : homeSpot(d))];
      repaint();
    }
    // It came another way meanwhile (the person installed it from the store, an older page built its own): one icon is enough.
    if (have.length) {
      for (const w of waiting) if (!file(w)) { await store.deleteItem(w.id); const i = items.findIndex((x) => x.id === w.id); if (i >= 0) items.splice(i, 1); repaint(); }
      waiting = waiting.filter(file);
    }
    const app = await GifOS.install.listing(d.slug);
    const old = have.filter((f) => f.appId !== d.appId || f.storeSha !== app.sha256 || (f.size != null && app.bytes && f.size !== app.bytes));
    let result = 'current';
    if (old.length || waiting.some((it) => !file(it))) {
      const got = await GifOS.install.fetchApp(app, null, { firstParty: true }).then((g) => ({ app, bytes: g.bytes, manifest: g.manifest }));
      for (const f of old) { await putHomeDefault(f, got); result = 'updated'; }
      const now = await store.allItems();   // the download took its time: an icon deleted meanwhile gets no file
      for (const it of waiting) if (!file(it) && now.some((x) => x.id === it.id)) { await putHomeDefault({ id: it.fileId, name: it.name }, got); result = 'installed'; }
    }
    // The icon stops saying "arriving" (its own cell, its own name: the person may have moved or renamed it meanwhile).
    for (const w of waiting) {
      if (!items.some((i) => i.id === w.id)) await load();
      const it = items.find((i) => i.id === w.id);
      if (it && it.arriving) { delete it.arriving; await saveItem(it, { keepCell: true }); }
    }
    try { localStorage.setItem(key, 'done'); } catch (e) {}
    if (result !== 'current' || waiting.length) repaint();
    return result;
  }
  // Three at a time, the order they are listed in: a slow link is round-trip bound, not byte bound.
  async function bringAll(list) {
    const q = list.slice(), lane = async () => { while (q.length) await bringHome(q.shift()); };
    await Promise.all([lane(), lane(), lane()]);
  }
  // Right after the first paint: every icon still waiting for its app. Tried on every start until it is there.
  window.addEventListener('online', () => { if (renderStats) arriveAll(); });
  const arriveAll = () => bringAll(homeDefaults().filter((d) => items.some((it) => it.arriving === d.slug)));
  // Once a day, after the paint and online: ONE request for the store's index says which defaults have newer bytes, and
  // only those are fetched. A default not here yet, or a copy an older page built, is brought whatever the day.
  const HOME_CHECKED = 'gifos_home_defaults_checked';
  async function checkHomeDefaults() {
    const defs = homeDefaults(), [metas, rows] = await Promise.all([store.allFileMeta(), store.allItems()]), icon = new Set(rows.map((i) => i.fileId));
    const due = [], settled = [];
    for (const d of defs) {
      let stamp = ''; try { stamp = localStorage.getItem(nsKey(GifOS.install.stampKey(d.slug))) || ''; } catch (e) {}
      const have = homeCopies(d, metas).filter((f) => icon.has(f.id));
      if (rows.some((i) => i.arriving === d.slug) || (have.length ? have.some((f) => !f.storeSha || f.appId !== d.appId) : stamp !== 'done')) due.push(d);
      else if (have.length) settled.push([d, have]);
      else storeDefaultsState.results[d.slug] = 'deleted';
    }
    let last = 0; try { last = Number(localStorage.getItem(nsKey(HOME_CHECKED))) || 0; } catch (e) {}
    const check = settled.length && navigator.onLine && Date.now() - last >= GifOS.timings.HOME_DEFAULT_CHECK_MS;
    const index = check ? await GifOS.install.catalog().catch(() => null) : null, build = Number(root.GIFOS_BUILD) || 0;
    for (const [d, have] of settled) {
      const a = index && index[d.slug];
      storeDefaultsState.results[d.slug] = 'current';
      if (a && a.sha256 && !(build && Number(a.minBuild) > build) && have.some((f) => f.storeSha !== a.sha256 || (f.size != null && a.bytes && f.size !== a.bytes))) due.push(d);
    }
    await bringAll(due);
    if (index && !due.some((d) => /^failed/.test(storeDefaultsState.results[d.slug]))) { try { localStorage.setItem(nsKey(HOME_CHECKED), String(Date.now())); } catch (e) {} }
  }
  // Armed from the boot chain and NOT awaited there: the chain goes on to the
  // run/place hand-offs and the orphan sweep at once, while the seed waits
  // for its idle moment on the side.
  let storeDefaultsP = null;
  function scheduleStoreDefaults() {
    if (storeDefaultsP) return storeDefaultsP;
    const arriving = arriveAll().catch(() => {});   // a new Home's folders fill at once; the rest waits its idle moment
    storeDefaultsP = new Promise((resolve) => {
      const go = () => { arriving.then(seedStoreDefaults).then(resolve, () => resolve(storeDefaultsState)); };
      const idle = () => (root.requestIdleCallback ? root.requestIdleCallback(go, { timeout: 15000 }) : setTimeout(go, 0));
      setTimeout(idle, 6000); // the paint first, then a quiet moment
    });
    return storeDefaultsP;
  }

  // ---------- other views of the Home Screen ----------
  // The Home Screen is one set of items; a view is a way to look at it. A view
  // reads the items and their pictures here and opens them through openItem, so
  // nothing about what an icon is or does is decided twice.
  Object.assign(homeHook, {
    items: () => items.slice(),
    trashId: TRASH_ID,
    // Glass's Trash sheet uses the classic Trash's own code: what is in it, put back, empty.
    trashItems: () => items.filter((i) => i.parent === TRASH_ID),
    toTrash: (it) => moveToTrash(it),
    restore: (it) => restoreFromTrash(it),
    emptyTrash: () => emptyTrash(),
    async prime(it) {
      const a = await getArtCached(it.fileId);
      if (a) primeItem(it, { id: it.fileId, name: a.name, kind: a.kind, mime: a.mime, isApp: a.isApp, appId: a.appId }, a);
      return a;
    },
    async picture(it) {
      const a = await homeHook.prime(it);
      return { arriving: !!it.arriving, img: a && a.art ? thumbImg(it.fileId, a.art, it.name) : null, system: (a && a.isDefault === true && a.system) || null };
    },
    open: (it, back) => openItem(it, back),
    settings: () => showSettings(),
    add: () => showAddDialog(),
    storeHref,
    systemPage: (name) => gif.systemPage(name, store.dbName),
  });

  // ---------- boot ----------
  requestPersistence();
  paintPinHead();
  // Each step stands on its own: one that fails (storage full, a seed that cannot build) is logged and the boot goes on,
  // so the Home always paints and a hand-off (a store install's #place, a ?run= link, a folder link) always runs.
  // The order stays: a fresh seed places the system items and the store before the first layout.
  const bootFailed = [];
  const step = (name, fn) => () => Promise.resolve().then(fn).then(() => {}, (e) => {
    bootFailed.push(name);
    try { console.warn('Home: the ' + name + ' step failed', e); } catch (_) { /* no console */ }
  });
  Promise.resolve(desktopWords).catch(() => {})
    .then(step('load', () => load())).then(step('seed', seedIfEmpty)).then(step('reseed', reseedDefaultsIfNeeded))
    .then(step('system items', () => ensureSystemItems())).then(laidOut).then(step('receipts', drainPendingReceipts)).then(step('identity', ensureIdentity))
    .then(step('layout', destackForThisScreen)).then(step('render', render)).then(step('store defaults', () => { scheduleStoreDefaults(); }))
    .then(step('retired build', noteRetiredBuild)).then(step('pin', notePinEnded))
    .then(step('run link', handleRunParam)).then(step('place', handlePlaceParam)).then(step('folder link', handleFolderParam)).then(step('edge link', handleEdgeLink))
    .then(step('update check', () => checkForUpdate())).then(step('orphan assets', reclaimOrphanAssets)).then(step('ornaments', backfillOrnaments));

  GifOS.desktop = { render, load, backfillOrnaments, get stats() { return renderStats; },
    // What another view of the Home Screen (js/home-view.js) needs: the same items, pictures and actions, never a copy.
    home: homeHook,
    // The lazy seed, awaitable: the promise the boot armed (resolves once it has run), and what it decided.
    storeDefaults: () => scheduleStoreDefaults(), get storeDefaultsState() { return storeDefaultsState; },
    // the boot steps that failed on this open (each was logged; the rest ran)
    get bootFailed() { return bootFailed.slice(); } };
})(typeof window !== 'undefined' ? window : globalThis);
