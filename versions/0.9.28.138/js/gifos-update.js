/*
 * gifos-update.js — "a newer GifOS is out", one implementation for every page.
 *
 * Layer: Core. The update rule (the meet floor, an emergency, the Update) runs in every host; the bar is a page part.
 *
 * GifOS itself (the Home Screen, the meeting/app runtime, the signer) is
 * versioned as a whole: a release is an immutable /versions/<x.y.z>/ snapshot,
 * and version.json.latest names the live one (`current` is a frozen legacy field for pre-0.9.24 pages). Releases carry no backward
 * compatibility, so a person on an older build is not merely behind: they are
 * on a build the rest of the room may no longer speak to.
 *
 * ONE UPDATE BEHAVIOUR ON EVERY SURFACE (Home Screen, meetings, broadcasts,
 * solo apps, the signer, the store, About, browser support):
 *
 *   NORMAL release — a header bar says what is new and carries an Update
 *   button that updates right there: same page, same hash, on the new
 *   release. Nobody is sent into Settings to do it. "What's new" unfolds the
 *   release notes in the bar (the Home Screen opens its Updates page).
 *
 *   EMERGENCY release — version.json names a floor: "emergency": "x.y.z".
 *   Every page running a release OLDER than the floor moves to the live
 *   release at once, with no click, mid-meeting and mid-broadcast included.
 *   A person pinned to a release, or on the edge build, is NEVER moved: they
 *   chose their build, and they get the bar instead. ("emergencyNote", if
 *   present, is a short line the moved page shows once it lands.)
 *
 *   A MEETING THAT MUST NOT BE INTERRUPTED is never moved by itself: a
 *   broadcast that is on the air, or a meeting running on a subscriber's
 *   paid plan (opts.hold() says so). It gets the important bar instead,
 *   and its Update button carries the meeting through the reload. The one
 *   exception is the MEET FLOOR — version.json "latestMeetFloor" names
 *   the oldest release that can still meet with
 *   the live one. A page under that floor cannot meet at all, so holding it
 *   protects nothing: it moves at once, held or not.
 *
 * Timing and data: the first check runs 1 s after load, then every minute.
 * version.json is a plain fetch the browser revalidates (ETag → 304), so a
 * quiet minute costs a few hundred bytes. changelog.json is fetched only when
 * the bar has something to show for a release whose notes this page has not
 * read yet. No check runs while the page is hidden; coming back to it checks
 * at once.
 *
 * A page that must do work before it reloads (run.html: save a recording,
 * write down mic/camera/Stage/blur) passes opts.reload(target); otherwise the
 * page is moved directly.
 *
 * check() also writes gifos_current (the release pointer every channel loader
 * redirects on), so even a dismissed bar takes effect on the next visit.
 *
 * The decision is a pure function (decide) so it can be driven without a
 * browser. The bar's CSS is injected from here, so a page needs this one
 * script and nothing else.
 */
(function (root) {
  'use strict';
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  const GifOS = (root.GifOS = root.GifOS || {});
  // A CORE FILE (js/core/files.json "core"): a meeting decides its own moves on every host. A host with no page
  // (GifOS.host.page false, set before any script runs: js/core/node.js) has no document, bar or address bar: the page
  // parts below stay off, nobody reads a bar (the host takes its Update: GifOS.host.followReleases), and a move is the
  // host's one reload, GifOS.host.reload('update').
  const PAGE = !(GifOS.host && GifOS.host.page === false);
  // The one reload this file makes: the host's (a meeting page, and the Node host), else the browser's own.
  const reloadPage = (why, detail) => (GifOS.host && typeof GifOS.host.reload === 'function' ? GifOS.host.reload(why, detail) : root.location.reload());

  // The words of this module live in i18n/<locale>/update.json. The English given
  // here is what shows before the catalog lands or on a page without the loader.
  const tr = (key, en, p) => {
    const I = GifOS.i18n;
    if (I && I.has(key)) return I.t(key, p);
    return String(en).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? p[k] : m));
  };
  if (GifOS.i18n && GifOS.i18n.load) GifOS.i18n.load('update');

  // Compare dotted versions: >0 if a>b. A release may carry a 4th part
  // (0.9.24.1, a hotfix of 0.9.24); a missing part counts as 0, so
  // 0.9.23 < 0.9.24 < 0.9.24.1 < 0.9.25.
  function cmpVer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 4; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
    return 0;
  }

  const VER = /^\d+\.\d+\.\d+(\.\d+)?$/;

  // The live release and the emergency floor version.json names. `current` and
  // `emergency` stay three-part forever: they are what the frozen 0.9.23-and-
  // older updaters read (their VER is three-part), so they are the legacy hop.
  // `latest` / `latestEmergency` may be four-part and are the ONLY pointers this
  // code reads; the legacy pair is not read at all. No usable `latest` is null.
  function liveOf(info) {
    if (!info) return null;
    const ok = (v) => (VER.test(String(v || '')) ? String(v) : null);
    const latest = ok(info.latest);
    if (!latest) return null;
    return { latest, emergency: ok(info.latestEmergency), meetFloor: ok(info.latestMeetFloor) };
  }

  // The releases a computer can be pinned to: version.json "versions" from the meet floor (latestMeetFloor) up to
  // latest, the same set the site serves. One source of truth for the Settings list and the below-floor unpin.
  function pinnable(info) {
    const live = liveOf(info);
    if (!live || !Array.isArray(info.versions)) return [];
    return info.versions.filter((v) => VER.test(String(v)) && cmpVer(v, live.latest) <= 0 && (!live.meetFloor || cmpVer(v, live.meetFloor) >= 0));
  }
  // A pin (a release version, not 'edge') that sits under the meet floor can no longer join meetings.
  function pinBelowFloor(pin, info) {
    const live = liveOf(info);
    return !!(live && live.meetFloor && pin && VER.test(String(pin)) && cmpVer(pin, live.meetFloor) < 0);
  }

  // What THIS page is running. index.html and boot.html declare
  // GIFOS_VERSION ('edge' at the root, 'x.y.z' in a snapshot); run.html and
  // sign.html do not, but the archive step stamps <base href="/versions/x.y.z/">
  // into every archived page, so a snapshot names itself through baseURI — also
  // after run.html moves its address bar to a root /meet/<room> path, which the
  // pathname alone would read as the edge build (build-badge.js reads it the
  // same way).
  //
  // pinned: the release this computer is pinned to (gifos_pin), or 'edge' when
  // it chose the edge channel. Either way the person chose their build, and an
  // emergency never moves them.
  function running(doc) {
    doc = doc || (PAGE ? root.document : null);
    let version = root.GIFOS_VERSION;
    if (!version) {
      let src = '';
      try { src = (doc && doc.baseURI) || root.location.pathname; } catch (e) {}
      const m = /\/versions\/(\d+\.\d+\.\d+(?:\.\d+)?)\//.exec(src);
      version = m ? m[1] : 'edge';
    }
    version = String(version);
    let pinned = null, channel = null;
    try { pinned = root.localStorage.getItem('gifos_pin'); channel = root.localStorage.getItem('gifos_channel'); } catch (e) {}
    return { version, edge: !VER.test(version), pinned: pinned || (channel === 'edge' ? 'edge' : null) };
  }

  // Releases newer than `version`, up to and including `latest`, that the
  // changelog flags critical.
  function criticalSince(changelog, version, latest) {
    if (!Array.isArray(changelog)) return [];
    return changelog.filter((e) => e && e.critical && cmpVer(e.version, version) > 0 && cmpVer(e.version, latest) <= 0);
  }

  // The changelog entry for one release (or null).
  function notesOf(changelog, v) {
    if (!Array.isArray(changelog)) return null;
    return changelog.find((e) => e && e.version === v) || null;
  }

  // Is `version` under the emergency floor version.json names? Only a real
  // floor that the live release has reached counts.
  function underFloor(floor, version, latest) {
    return !!floor && VER.test(String(floor)) && VER.test(String(version)) &&
      cmpVer(version, floor) < 0 && cmpVer(latest, floor) >= 0;
  }

  // null = say nothing. The edge build is AHEAD of the release, never behind,
  // so it is never nagged; only a snapshot older than the live release is.
  // o.meeting: this page is a ROOM. Meetings run the live release whatever
  // the pin (the channel loader's room rule), so a pinned page in a room is
  // told that, not merely what it is pinned to.
  // o.emergency: version.json's floor. d.emergency is true only for a page
  // that is not pinned and runs a release under it: that page moves now.
  // o.meetFloor: the oldest release that can still meet with the live one.
  // d.cannotMeet is true for an unpinned page under it; it is an emergency
  // too, and the only one that moves a held meeting (see watch).
  function decide(o) {
    if (!o || o.edge || !o.latest || !VER.test(String(o.latest))) return null;
    if (cmpVer(o.latest, o.version) <= 0) return null;
    const critical = criticalSince(o.changelog, o.version, o.latest);
    const cannotMeet = underFloor(o.meetFloor, o.version, o.latest);
    const urgent = cannotMeet || underFloor(o.emergency, o.version, o.latest);
    const entry = notesOf(o.changelog, String(o.latest));
    const headline = entry && entry.headline ? String(entry.headline) : '';
    // Each sentence is its own message, so a language orders its own words.
    const v = String(o.latest);
    // IN A MEETING a page behind the live release is told plainly that it is behind, in a stronger bar (o.meeting:
    // the others run the live release, so this page is the odd one out). Off a meeting the quieter words stay.
    const behindIn = o.meeting && o.pinned !== 'edge';
    const text = behindIn
      ? (o.pinned
        ? (cannotMeet
          ? tr('update.bar.pinnedTooOld', 'You’re too far behind to stay in this meeting: you are pinned to v{version}, and it runs on v{latest}. Update now.', { version: o.version, latest: v })
          : tr('update.bar.pinnedBehind', 'You’re behind: you are pinned to v{version}, and this meeting runs on v{latest}. Update now.', { version: o.version, latest: v }))
        : (critical.length || urgent)
          ? tr('update.bar.behindImportant', '⚠ You’re behind on an important update: this meeting runs on GifOS v{latest}, you have v{version}. Update now.', { version: o.version, latest: v })
          : tr('update.bar.behind', 'You’re behind: this meeting runs on GifOS v{latest}, you have v{version}. Update now.', { version: o.version, latest: v }))
      : o.pinned
      ? (o.pinned === 'edge' ? tr('update.bar.onEdge', 'You are on the edge build.') : tr('update.bar.pinned', 'You are pinned to v{version}.', { version: o.version })) + ' ' +
        (o.meeting ? tr('update.bar.meetingsRun', 'Meetings run on v{latest}.', { latest: v }) : tr('update.bar.latestIs', 'Latest is v{latest}.', { latest: v }))
      : (critical.length || urgent)
        ? (headline
          ? tr('update.bar.importantHeadline', '⚠ Important update: GifOS v{latest} is available. {headline}.', { latest: v, headline })
          : tr('update.bar.important', '⚠ Important update: GifOS v{latest} is available.', { latest: v }))
        : headline
          ? tr('update.bar.whatsNewHeadline', 'What’s new in GifOS v{latest}: {headline}.', { latest: v, headline })
          : tr('update.bar.available', 'A new version of GifOS v{latest} is available.', { latest: v });
    return {
      latest: String(o.latest), pinned: !!o.pinned, meeting: !!o.meeting, critical,
      emergency: urgent && !o.pinned, cannotMeet: cannotMeet && !o.pinned, notes: entry, text,
      // behind: a meeting page behind the live release (the strong bar); tooOld: a PINNED meeting page under the meet floor
      // (it is never moved by itself, so its bar cannot be dismissed)
      behind: !!behindIn, tooOld: !!(behindIn && o.pinned && cannotMeet),
    };
  }

  // Where Update sends a page. Under /versions/<x>/ it is the same page and
  // hash on the live release. Anywhere else — a pretty /meet/<room> address
  // (run.html moves its address bar there even inside a snapshot), or the root
  // — it is null: RELOAD, and the channel loader follows gifos_current, which
  // check() has just written.
  //
  // base (the document base, optional): a release Home Screen shows the clean
  // root address while its base stays /versions/<x>/ (index.html's loader).
  // Its Update goes straight to the Home Screen of the live release, not
  // through a reload and the loader's version.json ask.
  function updateUrl(loc, latest, base) {
    const m = loc.pathname.match(/^\/versions\/[^/]+(\/.*)?$/);
    if (!m) {
      const home = /^\/(index(\.html)?)?$/.test(loc.pathname) && /\/versions\/\d+\.\d+\.\d+(\.\d+)?\//.test(String(base || ''));
      return home && VER.test(String(latest)) ? '/versions/' + latest + '/' + (loc.search || '') + (loc.hash || '') : null;
    }
    // The same page on the newer release: the page is the view (meet, cast, run), and the live release is never older
    // than this one, so it has the page too. Nothing is written into the fragment to say which view.
    return '/versions/' + latest + (m[1] || '/') + (loc.search || '') + (loc.hash || '');
  }

  // THE RESTING ADDRESS IS THE CLEAN ONE, ON EVERY PAGE (CLEANURL2, 2026-11-27). A release page loads from
  // /versions/<v>/<page> (the right build at once), then its address bar moves to gifos.app/<page>, query and hash
  // kept: /versions/<v>/meet -> /meet, /versions/<v>/run#id=… -> /run#id=…, /versions/<v>/ -> /. A /versions/ address
  // is the one place the channel loaders never redirect, so a tab the browser reloads (F5, a discarded tab woken)
  // reopened the build named in it after the computer had moved on. At the clean address a reload runs the page's
  // loader again: the live release, or the Settings pin (gifos_pin, a setting, never the address). The archive's
  // <base href="/versions/<v>/"> keeps every relative load on this build whatever the address bar says.
  //   - Only on gifos.app: elsewhere the root is the build under development.
  //   - Only a page whose root copy runs a channel loader (window.gifosPinTarget) or moves itself to the live
  //     release (embed.html, window.__gifosEmbed), or the clean address would reload a different build.
  //   - Only the folder this document's base names, and only a page at the top of it (not /versions/<v>/go/x/).
  //   - One-shot flags the loader already applied (?stable/?unpin/?latest, the ?ts cache-bust) are dropped: left in
  //     the address, a reload would clear a later pin.
  // A page file loses its .html, as the host serves it (Pages 308s /x.html to /x); index is the folder itself.
  const ONE_SHOT_Q = /^(ts|stable|unpin|latest)$/, ONE_SHOT_H = /^(stable|unpin|latest)$/;
  function cleanAddress(pathname, search, hash, base) {
    const m = /^\/versions\/(\d+\.\d+\.\d+(?:\.\d+)?)\/([^/]*)$/.exec(String(pathname || ''));
    const b = /\/versions\/(\d+\.\d+\.\d+(?:\.\d+)?)\//.exec(String(base || ''));
    if (!m || !b || m[1] !== b[1]) return null;
    const page = m[2].replace(/^index(\.html)?$/, '').replace(/\.html$/, '');
    if (page && !/^[a-z][a-z0-9-]{0,40}$/i.test(page)) return null;
    const keep = (s, re, lead) => String(s || '').replace(lead, '').split('&').filter((p) => p && !re.test(p.split('=')[0])).join('&');
    const q = keep(search, ONE_SHOT_Q, /^\?/), h = keep(hash, ONE_SHOT_H, /^#/);
    return '/' + page + (q ? '?' + q : '') + (h ? '#' + h : '');
  }
  // A path GifOS hands out (an Invite, a card, a ring) never names a release folder: /versions/<v>/meet -> /meet.
  const cleanPath = (p) => String(p || '').replace(/^\/versions\/\d+\.\d+\.\d+(?:\.\d+)?(?=\/)/, '');
  // Move this page's address bar to its clean address once the document is parsed and its scripts have run: the
  // page's own boot reads its /versions/ address first (the meeting's MEET_PATH, the store's frozen check), a later
  // read of the clean one builds clean links, and it comes before the first tap arms a Back trap (desktop.js,
  // runtime.js push their trap entry on the first gesture, copying the address of that moment). Returns the address
  // it moved to, or null.
  function rest() {
    if (!PAGE) return null;
    const loc = root.location, d = root.document;
    try {
      if (!loc || !siteEnv().onSite(loc.hostname)) return null;
      if (typeof root.gifosPinTarget !== 'function' && !root.__gifosEmbed) return null;
      // A framed page (a booted image, an app mount) is not an address anyone sees; an embed's own page is.
      if (root.top !== root.self && !root.__gifosEmbed) return null;
      const clean = cleanAddress(loc.pathname, loc.search, loc.hash, d && d.baseURI);
      if (!clean) return null;
      root.history.replaceState(root.history.state, '', clean);
      return clean;
    } catch (e) { return null; }
  }
  function restWhenLoaded() {
    if (!PAGE) return;
    const d = root.document;
    if (!d || typeof root.addEventListener !== 'function') return;
    const later = () => setTimeout(rest);   // a task after the DOMContentLoaded handlers of the page's own scripts
    if (d.readyState !== 'loading') later(); else d.addEventListener('DOMContentLoaded', later, { once: true });
  }
  restWhenLoaded();

  // Move THIS page onto `latest` (same path and hash). Used by watch() when the
  // page has no reload of its own, and by pages that run their own step first.
  function go(latest) {
    if (!PAGE) { reloadPage('update', { latest: String(latest || '') }); return; }
    let base = '';
    try { base = (root.document && root.document.baseURI) || ''; } catch (e) {}
    const url = updateUrl(root.location, latest, base);
    if (url) root.location.replace(url); else reloadPage('update', { latest: String(latest || '') });
  }

  // The release notes, read once per live release per page.
  let notesFor = null, notesCache = null;
  // version.json every time, revalidated by the browser (ETag → 304), never
  // cache-busted. changelog.json only when opts.notes(info) says the bar will
  // show and this page has not read the notes for the live release yet. Resolves
  // null offline or on a bad answer — the bar stays silent. A good answer
  // refreshes gifos_current for the next visit.
  function check(opts) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    const json = (u) => fetch(u, { cache: 'no-cache' })
      .then((r) => (r && r.ok ? r.json() : null)).catch(() => null);
    return json('/version.json').then((info) => {
      const live = liveOf(info);
      if (!live) return null;
      try { root.localStorage.setItem('gifos_current', live.latest); } catch (e) {}
      // A release this page is not running: ask the service worker to fetch its meeting files NOW, in the background at low
      // priority, so the first open after a release is already on the device (sw.js prefetchRelease; MEETSLOW 11-28: that open
      // downloaded ~2 MB over a hotel link while the person watched a blank tab).
      try {
        // A release page (this page's own /versions/<x>/ folder, or the Home's GIFOS_VERSION) asks for the LIVE release: when it is
        // newer than this page, so the next open is already here; when it is this page's own, so a Meeting opened later from this
        // Home is too. Edge pages never do. The worker skips what it already holds, so asking again costs nothing.
        const sw = root.navigator && root.navigator.serviceWorker;
        const m = /^\/versions\/(\d+\.\d+\.\d+(?:\.\d+)?)\//.exec(root.location.pathname || '');
        const mine = String(root.GIFOS_VERSION || (m && m[1]) || '');
        // Only a page that is not a meeting asks: a meeting page's own release is what it just loaded (the worker
        // keeps those files, sw.js keepLoaded), and any download it started would share the line with the call it is in; on a
        // weak phone link a release is megabytes, minutes of it under the person's voice. The Home asks.
        const meeting = /\/(meet|cast|run|remotectl|embed)(\.html)?$/.test(String(root.location.pathname || ''));
        if (sw && mine && mine !== 'edge' && !meeting) {
          const post = () => { const a = sw.controller; if (a) a.postMessage({ type: 'gifos-prefetch-release', version: live.latest }); return !!a; };
          if (!post() && sw.ready) sw.ready.then((reg) => { if (reg && reg.active) reg.active.postMessage({ type: 'gifos-prefetch-release', version: live.latest }); }).catch(() => {});
        }
      } catch (e) {}
      const want = !(opts && typeof opts.notes === 'function') || opts.notes(info);
      if (!want || notesFor === live.latest) return { info, changelog: notesCache };
      // Release notes are best-effort: the bar still works without them.
      return json('/changelog.json').then((cl) => {
        const entries = cl && Array.isArray(cl.entries) ? cl.entries : null;
        if (entries) { notesFor = live.latest; notesCache = entries; }
        return { info, changelog: entries };
      });
    });
  }

  const CSS =
    '.update-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .6rem;padding:.4rem 1rem;' +
    'background:linear-gradient(135deg,rgba(123,92,255,.25),rgba(255,92,170,.25));' +
    'border-bottom:1px solid var(--accent,#7b5cff);font-size:.82rem;position:relative;z-index:6;' +
    'color:var(--text,#e0e0f0)}' +
    '.update-bar #update-msg{flex:1 1 12rem;min-width:0}' +
    '.update-bar button{padding:.25rem .8rem;border-radius:.4rem;border:1px solid var(--accent,#7b5cff);' +
    'background:var(--accent,#7b5cff);color:var(--onaccent,#fff);cursor:pointer;font-size:.78rem}' +
    '.update-bar button.more{background:none;color:var(--text,#e0e0f0)}' +
    '.update-bar .dismiss{background:none;border:0;color:var(--muted,#9a9ab0);padding:.25rem .5rem}' +
    '.update-bar.critical{background-image:linear-gradient(135deg,rgba(255,92,92,.28),rgba(255,150,60,.28));border-bottom-color:#ff6b6b}' +
    // A meeting page behind the live release: a solid bar, larger words, a larger button (decide().behind)
    '.update-bar.behind{background-image:none;background-color:#7a4a00;border-bottom:2px solid #ffb020;font-size:.95rem;font-weight:600;color:#fff;padding-top:.6rem;padding-bottom:.6rem}' +
    '.update-bar.behind.critical{background-color:#8a1f1f;border-bottom-color:#ff6b6b}' +
    '.update-bar.behind #update-action{font-size:.9rem;font-weight:700;padding:.4rem 1.1rem;background:#ffb020;border-color:#ffb020;color:#1a1000}' +
    '.update-bar.behind button.more,.update-bar.behind .dismiss{color:#fff}' +
    '.update-bar .update-notes{flex:1 0 100%;max-height:40vh;overflow:auto;margin:.1rem 0 .2rem;font-size:.8rem}' +
    '.update-bar .update-notes ul{margin:.2rem 0 .4rem;padding-left:1.2rem}' +
    '.update-bar .update-notes b{display:block;margin-top:.3rem}' +
    // Every page but the Home Screen: the bar floats over the top of the page.
    '.update-bar.floating{position:fixed;top:0;left:0;right:0;z-index:2147483000;' +
    'padding-top:calc(.4rem + env(safe-area-inset-top,0px));background-color:var(--bg,#0a0a0f)}' +
    '.update-bar.floating.behind{background-color:#7a4a00;padding-top:calc(.6rem + env(safe-area-inset-top,0px))}' +
    '.update-bar.floating.behind.critical{background-color:#8a1f1f}';
  function injectCss() {
    if (!PAGE) return;
    const d = root.document;
    if (!d || typeof d.createElement !== 'function' || d.getElementById('gifos-update-css')) return;
    const s = d.createElement('style');
    s.id = 'gifos-update-css';
    s.textContent = CSS;
    (d.head || d.documentElement).appendChild(s);
  }
  injectCss();

  // The bar's markup: index.html and boot.html ship it in the page; watch()
  // builds the same thing for a page that does not.
  function mount() {
    const d = root.document;
    let bar = d.getElementById('update-bar');
    if (bar) return bar;
    bar = d.createElement('div');
    bar.className = 'update-bar floating';
    bar.id = 'update-bar';
    bar.setAttribute('role', 'status');
    bar.style.display = 'none';
    const attr = (s) => GifOS.std.escapeHtml(s);
    const dismiss = attr(tr('update.bar.dismiss', 'Dismiss'));
    bar.innerHTML = '<span id="update-msg"></span><button id="update-more" class="more" type="button">' + attr(tr('update.bar.more', 'What’s new')) + '</button>' +
      '<button id="update-action" type="button"></button>' +
      '<button class="dismiss" id="update-dismiss" type="button" title="' + dismiss + '" aria-label="' + dismiss + '">✕</button>';
    d.body.appendChild(bar);
    return bar;
  }

  // The notes of one release, as the bar unfolds them.
  function notesHtml(e) {
    if (!e) return '';
    const esc = (s) => GifOS.std.escapeHtml(s);
    const list = (title, arr) => (Array.isArray(arr) && arr.length)
      ? '<b>' + title + '</b><ul>' + arr.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '';
    return list(tr('update.notes.new', 'New'), e.features) + list(tr('update.notes.fixed', 'Fixed'), e.fixes) + list(tr('update.notes.notes', 'Notes'), e.notes);
  }
  function hasNotes(e) {
    return !!(e && ['features', 'fixes', 'notes'].some((k) => Array.isArray(e[k]) && e[k].length));
  }

  // Paint a decision into a bar. `action` is { label, run } (the Update
  // button); `more` is { run } for "What's new", or omitted to unfold the
  // notes inside the bar. A null decision hides the bar. Dismiss hides it
  // until a NEWER release is decided.
  function paint(bar, d, action, more) {
    if (!bar) return;
    if (!d || bar.dataset.dismissed === d.latest) { bar.style.display = 'none'; return; }
    bar.style.display = '';
    bar.classList.toggle('critical', d.critical.length > 0 || !!d.emergency || !!d.tooOld);
    bar.classList.toggle('behind', !!d.behind);
    bar.querySelector('#update-msg').textContent = d.text;
    const btn = bar.querySelector('#update-action');
    btn.style.display = action ? '' : 'none';
    if (action) { btn.textContent = action.label; btn.onclick = action.run; }
    const mb = bar.querySelector('#update-more');
    if (mb) {
      const own = !more && hasNotes(d.notes);
      mb.style.display = (more || own) ? '' : 'none';
      mb.onclick = () => {
        if (more) { more.run(); return; }
        let box = bar.querySelector('.update-notes');
        if (box) { box.remove(); mb.setAttribute('aria-expanded', 'false'); return; }
        box = root.document.createElement('div');
        box.className = 'update-notes';
        box.innerHTML = notesHtml(d.notes);
        bar.appendChild(box);
        mb.setAttribute('aria-expanded', 'true');
      };
    }
    const dis = bar.querySelector('#update-dismiss');
    dis.style.display = d.tooOld ? 'none' : '';
    dis.onclick = () => { bar.dataset.dismissed = d.latest; bar.style.display = 'none'; };
  }

  // An emergency move happens once per tab per target release. If the page
  // comes back still behind (a cache or loader that did not move it), it
  // shows the bar instead of reloading again and again.
  const TRIED_KEY = 'gifos_update_tried';
  const TRIED_MS = 10 * 60 * 1000;
  function triedRecently(latest) {
    try {
      const o = JSON.parse(root.sessionStorage.getItem(TRIED_KEY) || 'null');
      return !!(o && o.to === latest && Date.now() - (+o.at || 0) < TRIED_MS);
    } catch (e) { return false; }
  }
  function noteTried(latest) {
    try { root.sessionStorage.setItem(TRIED_KEY, JSON.stringify({ to: latest, at: Date.now() })); } catch (e) {}
  }

  // For every page but the Home Screen (desktop.js runs its own bar on the
  // same decide/paint/check). Checks 1 s after load, then every minute while
  // the page is visible, and at once when it becomes visible again.
  //
  // A pinned visitor chose their build on the Home Screen, which is where they
  // are told about releases — EXCEPT in a room. opts.room() says whether this
  // page is one (run.html: anything but a solo app). A pinned person who starts
  // a meeting from their Home Screen opens run.html inside the pinned build,
  // where no loader runs, and everyone they invite lands on the live release;
  // the bar says so and its action moves the room there. The pin is kept.
  //
  // opts.root: a page served only from the site root (the store, About,
  // browser support). It always runs what the site serves, so "behind" means
  // a release went live after this page loaded: the first answer is its
  // baseline, and a later, newer release is what the bar names.
  //
  // opts.reload(target): the page's own way to move ({ latest, url,
  // emergency }); it must end in a navigation. Without it the page is moved
  // directly (go).
  //
  // opts.hold(): true while this page is a meeting that must not be
  // interrupted (on the air, or on a paid plan). An emergency then shows the
  // important bar instead of moving the page, and moves it on a later check
  // once the hold is gone; a release under the meet floor moves it anyway.
  // Only the person's own Update tap moves a held page otherwise.
  const MINUTE = 60 * 1000;
  const HOME_RELEASE_KEY = 'gifos_home_release';
  function watch(opts) {
    opts = opts || {};
    // A framed page is not the top of anything a person is looking at; the
    // page that framed it speaks for the build.
    if (PAGE) { try { if (root.top !== root.self) return null; } catch (e) { return null; } }
    const doc = PAGE ? root.document : null;
    let baseline = null, busy = false, moving = false;
    const decideFor = (info, changelog) => {
      const r = running();
      const meeting = !!(opts.room && opts.room());
      const live = liveOf(info);
      if (!live) return null;
      let version = r.version, edge = r.edge;
      if (opts.root && r.edge) {
        if (baseline === null) baseline = live.latest;
        version = baseline; edge = false;
      }
      if (r.pinned && !meeting) return null;
      return decide({
        version, edge, pinned: r.pinned, meeting,
        latest: live.latest, changelog, emergency: live.emergency, meetFloor: live.meetFloor,
      });
    };
    // TABS FOLLOW EACH OTHER (CLEANURL2, as the Home Screen does, desktop.js). gifos_home_release names the release
    // this computer moved to: written by an Update in any tab and by an unpinned page that runs the live release. A
    // page behind it follows with no second Update: at once while hidden or in the background (the storage event), and
    // on its next check once it is woken. Never a meeting (a room page, or a meeting joined in this tab), never a page
    // in view and in use on the minute check (its bar asks), never a pin or the edge build, never a root-only page.
    const inUse = () => { if (!doc) return false; try { return !doc.hidden && doc.hasFocus(); } catch (e) { return false; } };
    const inMeeting = () => {
      if (opts.room) { try { if (opts.room()) return true; } catch (e) { return true; } }
      try { const m = GifOS.core && GifOS.core.meeting; return !!(m && m.core && m.core.model && m.core.model.me.inMeetingNow()); } catch (e) { return true; }
    };
    const follows = () => { const r = running(); return !opts.root && !r.edge && !r.pinned && !inMeeting(); };
    const homeRelease = () => { try { const v = root.localStorage.getItem(HOME_RELEASE_KEY); return VER.test(String(v || '')) ? v : null; } catch (e) { return null; } };
    const noteHome = (v) => { try { if (VER.test(String(v)) && root.localStorage.getItem(HOME_RELEASE_KEY) !== v) root.localStorage.setItem(HOME_RELEASE_KEY, v); } catch (e) {} };
    const move = (d) => {
      if (moving) return;
      moving = true;
      if (!d.pinned) noteHome(d.latest);
      const target = { latest: d.latest, url: updateUrl(root.location, d.latest, (doc && doc.baseURI) || ''), emergency: !!d.emergency, note: d.note || '' };
      try {
        if (opts.beforeUpdate && opts.beforeUpdate(target) === false) { moving = false; return; }
        if (opts.reload) opts.reload(target); else go(d.latest);
      } catch (e) { moving = false; go(d.latest); }
    };
    // minute: the minute check (a page in view and in use is not moved under the person by it). told: another tab
    // moved this computer (the storage event), so a hidden page checks too.
    const tick = (minute, told) => {
      if (busy || moving) return Promise.resolve();
      if (doc && doc.hidden && !told) return Promise.resolve();
      busy = true;
      return check({ notes: (info) => { const d = decideFor(info, null); return !!d && !d.emergency; } }).then((got) => {
        if (!got) return;
        const d = decideFor(got.info, got.changelog);
        const live = liveOf(got.info), r = running();
        // On the live release, unpinned: this is where the computer is now.
        if (!d && live && !opts.root && !r.edge && !r.pinned && cmpVer(r.version, live.latest) === 0) noteHome(live.latest);
        if (!d) { const b = doc && doc.getElementById('update-bar'); if (b) b.style.display = 'none'; return; }
        // Another tab already moved to the live release: follow it, no second Update.
        const home = homeRelease();
        // Once per release per 10 min, as the emergency move: a page that comes back still behind (a stale shell) shows the
        // bar instead of reloading one second after every load.
        if (!d.pinned && !d.emergency && home && cmpVer(home, d.latest) >= 0 && follows() && !(minute === true && inUse()) && !triedRecently(d.latest)) { noteTried(d.latest); move(d); return; }
        let held = false;
        if (d.emergency && !d.cannotMeet && opts.hold) { try { held = !!opts.hold(); } catch (e) { held = false; } }
        if (held) d.text += ' ' + tr('update.bar.held', 'Your meeting keeps going. Update when it suits you.');
        if (d.emergency && !held && !triedRecently(d.latest)) {
          noteTried(d.latest);
          d.note = got.info.emergencyNote ? String(got.info.emergencyNote).slice(0, 200) : '';
          move(d);
          return;
        }
        // NO PAGE, NO BAR: the host takes the bar's Update (GifOS.host.followReleases), once per release per 10 min, unless
        // the meeting must not be interrupted (opts.hold: on the air, a paid plan), as a person's own tap would decide.
        if (!PAGE) {
          if (!held && opts.hold) { try { held = !!opts.hold(); } catch (e) { held = false; } }
          if (GifOS.host && GifOS.host.followReleases && !held && !triedRecently(d.latest)) { noteTried(d.latest); move(d); }
          return;
        }
        paint(mount(), d, {
          label: d.pinned ? tr('update.bar.switchTo', 'Switch to v{latest}', { latest: d.latest }) : tr('update.bar.action', 'Update now'),
          run: () => move(d),
        });
      }).catch(() => {}).then(() => { busy = false; });
    };
    setTimeout(tick, opts.delay == null ? 1000 : opts.delay);
    const t = setInterval(() => tick(true), opts.every || MINUTE);
    const onVis = () => { if (!doc.hidden) tick(); };
    if (doc) { try { doc.addEventListener('visibilitychange', onVis); } catch (e) {} }
    // In view and in use: the bar asks (the next check); a page in the background moves now.
    const onStore = (e) => { if (e && e.key === HOME_RELEASE_KEY && e.newValue && !inUse() && follows()) tick(false, true); };
    try { root.addEventListener('storage', onStore); } catch (e) {}
    return { stop: () => { clearInterval(t); try { if (doc) doc.removeEventListener('visibilitychange', onVis); root.removeEventListener('storage', onStore); } catch (e) {} }, tick };
  }

  // UPDATE GIFOS IN ONE TAP (2026-11-27). A page the meeting turned away for its version (the relay's final
  // 4010/4013/4014: an old release, often one pinned in Settings for testing) cannot get in by waiting, and a plain
  // reload of a pinned computer opens the same old release again. So the words say what is true and the one button
  // does the whole job: the pin (or the edge channel) is lifted, because the person asked for the newest, and THIS page
  // and link open on the live release. With no answer from version.json the page reloads and the channel loader
  // follows the release pointer.
  //
  // IN A GIFOS PHONE APP (GifosNative: Meet, Bodycam, Monitor) the page is a signed bundle the app holds, so the app
  // updates it: this page asks when it is turned away (appUpdate, no tap: the meeting's second beat), and again every
  // minute while the answer is not final. The app answers with a state, and the words follow it:
  //   ready    the newer page is in: this page opens itself again on it
  //   opened   the app opens its own page again (GifOS Bodycam: the shift that never began, or its start screen)
  //   held     a bodycam is recording its shift: the app updates by itself when the shift ends
  //   shell    the newer page needs a newer app: the one button opens the app's store page
  //   current / failed   nothing newer is out yet / no answer: try again
  // A room in a wall's frame (GifOS Monitor) has no say of its own: the wall's page asks for all of them.
  const native = () => { try { return root.GifosNative && typeof root.GifosNative.request === 'function' ? root.GifosNative : null; } catch (e) { return null; } };
  const wall = () => { try { const t = root.top; return t && t !== root && t.GifosNative && t.GifOS && t.GifOS.update && t.GifOS.update.appUpdate ? t.GifOS.update : null; } catch (e) { return null; } };
  let appSaid = '', appAt = 0;   // the app's last answer ('' none yet, 'asking' while it works), when
  function appUpdate(tap) {
    const w = wall(); if (w) return w.appUpdate(tap);
    const N = native();
    if (!tap && GifOS.update.wait && GifOS.update.wait()) return Promise.resolve(appSaid);   // the wall's (js/monitor.js): not now
    if (!N || appSaid === 'asking' || appSaid === 'ready' || appSaid === 'opened') return Promise.resolve(appSaid);
    if (!tap && appSaid && (appSaid === 'shell' || Date.now() - appAt < MINUTE)) return Promise.resolve(appSaid);
    appSaid = 'asking'; appAt = Date.now();
    // an app from before this command answers 'unknown': it cannot update itself on being asked, its store can
    return N.request('update').then((r) => String((r && r.state) || 'shell'), () => 'failed').then((said) => {
      appSaid = said; appAt = Date.now();
      if (said === 'ready') reloadPage('update');
      return said;
    });
  }
  const appInfo = () => { let i = {}; try { i = native().info() || {}; } catch (e) {} const meet = !i.appName; return { name: i.appName || 'GifOS Meet', store: i.storePage || (meet && i.platform === 'android' ? 'https://play.google.com/store/apps/details?id=app.gifos.meet' : '') }; };
  function appWords() {
    const w = wall(); if (w) return w.tooOldWords();
    const a = appInfo(), app = { app: a.name };
    if (appSaid === 'shell') return { title: tr('update.phone.shellTitle', 'Update {app}', app), body: tr('update.phone.shellBody', 'This meeting needs a newer {app}. Get it from the app store, then open {app} again.', app), action: a.store ? tr('update.phone.shellAction', 'Open the app store') : '' };
    if (appSaid === 'held') return { title: tr('update.phone.heldTitle', '{app} updates after this shift', app), body: tr('update.phone.heldBody', 'This phone keeps recording. The meeting needs a newer {app}: it updates by itself when you end the shift.', app), action: '' };
    if (appSaid === 'current') return { title: tr('update.phone.soonTitle', 'The update for {app} is not ready yet', app), body: tr('update.phone.soonBody', 'This meeting needs a newer {app}. This phone keeps trying by itself.', app), action: tr('update.phone.again', 'Try again') };
    if (appSaid === 'failed') return { title: tr('update.phone.failedTitle', '{app} could not update', app), body: tr('update.phone.failedBody', 'Check the internet connection of this phone. It keeps trying by itself.'), action: tr('update.phone.again', 'Try again') };
    return { title: tr('update.phone.title', 'Updating {app}\u2026', app), body: tr('update.phone.body', 'This meeting needs a newer {app}. It opens again by itself in a moment.', app), action: '' };
  }
  // The same in one line, for the meeting's status line (js/core/meeting.js relayRefusalOf); '' on a page outside the apps.
  // `company`: someone is still here with this seat, so nothing opens under them.
  function phoneLine(company) {
    const w = wall(); if (w) return w.phoneLine(company);
    if (!native()) return '';
    return company ? tr('update.phone.callTitle', '{app} updates after this meeting', { app: appInfo().name }) : appWords().title;
  }
  // The one tap of the words below.
  function now() {
    const w = wall(); if (w) return w.now();
    if (native()) {
      const a = appInfo();
      if (appSaid === 'shell' && a.store) { root.location.href = a.store; return Promise.resolve(null); }
      return appUpdate(true).then(() => null);
    }
    try { ['gifos_pin', 'gifos_pin_until', 'gifos_channel'].forEach((k) => root.localStorage.removeItem(k)); } catch (e) {}
    return check({ notes: () => false }).catch(() => null).then((got) => {
      const live = got && liveOf(got.info);
      if (live) go(live.latest); else reloadPage('update');
      return live ? live.latest : null;
    });
  }
  // The words for that page: { title, body, action } (action '' = no button: the update is on its way, or waits by itself).
  function tooOldWords() {
    if (native() || wall()) return appWords();
    const title = tr('update.old.title', 'Update GifOS to join');
    let pinned = null;
    try { pinned = root.localStorage.getItem('gifos_pin'); } catch (e) {}
    return {
      title,
      body: pinned && VER.test(pinned)
        ? tr('update.old.pinnedBody', 'This invite runs on a newer GifOS. This computer is set to GifOS v{version} in Settings. Update GifOS sets it back to the newest and opens the invite again.', { version: pinned })
        : tr('update.old.body', 'This invite runs on a newer GifOS than this page. Update GifOS opens it again on the newest.'),
      action: tr('update.old.action', 'Update GifOS'),
    };
  }
  // The relay's final closes that mean "this page is too old to be let in" (js/core/meeting.js relayRefusalOf).
  const TOO_OLD = [4010, 4013, 4014];
  const refusedTooOld = (refusal) => !!(refusal && TOO_OLD.indexOf(Number(refusal.code)) !== -1);

  // HOME IS THE PINNED BUILD. A pinned person can be in a meeting on the live release (the room rule); the relative
  // index.html would open THIS build's Home Screen and quietly undo the pin. So Home goes to the pin. Clean paths ('./',
  // '/versions/<pin>/'): the host 308s index.html to them. One answer for every surface (the meeting's screen, run.html's
  // audio view).
  function homeHref() {
    let pin = null; try { pin = root.localStorage.getItem('gifos_pin'); } catch (e) {}
    let here = null; try { here = running().version; } catch (e) {}
    return (pin && /^\d+\.\d+\.\d+(\.\d+)?$/.test(pin) && here !== pin) ? '/versions/' + pin + '/' : './';
  }
  GifOS.update = { homeHref, cmpVer, liveOf, pinnable, pinBelowFloor, running, criticalSince, notesOf, underFloor, decide, updateUrl, go, check, mount, paint, watch, now, phoneLine, tooOldWords, refusedTooOld, cleanAddress, cleanPath, rest, MINUTE, appUpdate };
})(typeof window !== 'undefined' ? window : globalThis);
