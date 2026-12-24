/*
 * gifos-install.js — download an App Store listing's GIF and PROVE it is the
 * Layer: Core (files.json "os").
 * app the catalog says, in one place for every page that installs:
 *
 *   - the App Store itself (store.js) installs by navigation and keeps its
 *     own richer flow (updates in place, asset pre-fetch);
 *   - a MEETING (run.html) installs a provider mid-call with one tap
 *     (GifOS.providers.install, runtime.js);
 *   - the HOME SCREEN (desktop.js) seeds the DEFAULT STORE APPS lazily after
 *     it has painted (`defaults` below).
 *
 * The checks are the store's: the catalog record from /apps/<slug>/app.json,
 * the byte-exact sha256, the gifos.app signature when the listing claims one,
 * the manifest's own appId, and — for a provider — the provider rules
 * (docs/providers.md: it must provide a role and must be network-less).
 * Nothing here writes to the desktop: the caller files the bytes (store.putFile)
 * and places the icon the way its page is allowed to (saveItem on the desktop,
 * freeFolderCell in the runtime).
 *
 * DEFAULT STORE APPS — a new kind of default (2026-10-03). Until now every
 * default app was BUILT from source at desktop seed time (sample-apps.js).
 * These are first-party listings the Home Screen installs from the store
 * instead, LAZILY — after the first paint, when the page is idle, online, once
 * per computer — so the desktop never waits on a download. Deleting one is
 * respected: the per-slug stamp means it is never re-seeded unasked. Add a
 * listing here only if it is signed by gifos.app and every computer should
 * have it.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.install) return;

  // The words of an install (progress lines, refusals) live in
  // i18n/<locale>/install.json. The English given here is what shows before the
  // catalog lands or on a page without the loader.
  const tr = (key, en, p) => {
    const I = GifOS.i18n;
    if (I && I.has(key)) return I.t(key, p);
    return String(en).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? p[k] : m));
  };
  if (GifOS.i18n && GifOS.i18n.load) GifOS.i18n.load('install');

  // Two kinds, one install path:
  //  - a HOME default (seed: true) is part of the Home Screen's own layout: the setup installs it in its folder before
  //    the first paint (the service worker keeps its listing and GIF in the desktop shell, so a new Home sets up
  //    offline too), it is filed as the site's own app (isDefault: the flag the Calendar's rooms, alarms and contacts
  //    answer to), it must be signed by the site's own signer, and a newer listing replaces its bytes in place;
  //  - a LAZY default (the Whisper provider, 13 MB) waits for the first paint, an idle moment and the network.
  // `folder` is a seed folder's name for a Home default, a system folder's id for a lazy one.
  const builtInDefaults = [
    // The meeting's on-device captions engine (docs/meeting.md, apps/offline-stt-whisper).
    // 13 MB; the Whisper models themselves arrive on first use as optional pins.
    { slug: 'offline-stt-whisper', folder: 'sys_providers', role: 'stt' },
    { slug: 'calendar', folder: 'Tools', seed: true },
  ];
  // A SITE'S DEPLOYMENT PROFILE (GifOS.env.profile; none on the public site): its store policy decides which listings
  // this site installs at all (storePolicy.mode 'gifos' = the whole store, 'curated' = only storePolicy.allow, 'off' =
  // none), its pinnedApps hold a listing to one exact build (slug -> sha256), its extraSigners are the signers whose
  // apps it accepts beside its own core signer, and defaultApps.fromStore are the listings every Home Screen gets.
  const profile = () => (GifOS.env && GifOS.env.profile) || null;
  function storeAllows(slug) {
    const p = profile(); if (!p || !p.storePolicy) return true;
    const sp = p.storePolicy;
    return sp.mode === 'gifos' || (sp.mode === 'curated' && Array.isArray(sp.allow) && sp.allow.indexOf(slug) >= 0);
  }
  // A profile that names its Home Screen apps (defaultApps.home) keeps only the Home defaults it names.
  const defaults = (function () {
    const p = profile();
    if (!p || !p.defaultApps) return builtInDefaults;
    const home = Array.isArray(p.defaultApps.home) ? p.defaultApps.home : null;
    const own = (p.defaultApps.fromStore || []).map((slug) => ({ slug, folder: null }));
    return builtInDefaults.filter((d) => storeAllows(d.slug) && !(d.seed && home && home.indexOf(d.slug) < 0)).concat(own.filter((d) => storeAllows(d.slug)));
  })();
  const stampKey = (slug) => 'gifos_store_default_' + slug;

  function listing(slug) {
    slug = String(slug || '').replace(/[^a-z0-9-]/gi, '');
    if (!slug) return Promise.reject(new Error(tr('install.error.noApp', 'No app named.')));
    if (!storeAllows(slug)) return Promise.reject(new Error(tr('install.error.notOffered', 'This site does not offer {slug}.', { slug })));
    return root.fetch('/apps/' + slug + '/app.json', { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error(tr('install.error.noListing', 'The App Store has no listing for {slug} ({status}).', { slug, status: String(r.status) })); return r.json(); })
      .then((app) => {
        if (!app || !app.appId || !app.gif) throw new Error(tr('install.error.incomplete', 'The listing for {slug} is incomplete.', { slug }));
        const pin = profile() && profile().pinnedApps && profile().pinnedApps[slug];
        if (pin && app.sha256 !== pin) throw new Error(tr('install.error.notPinned', 'This site holds {slug} to another build than the store lists. Nothing was installed.', { slug }));
        if (app.minBuild && Number(root.GIFOS_BUILD) && Number(root.GIFOS_BUILD) < Number(app.minBuild)) throw new Error(tr('install.error.needsNewer', '{name} needs a newer GifOS than this page is running.', { name: app.name || slug }));
        return app;
      });
  }

  // -> { bytes, manifest }. opts.provider: also enforce the provider rules. opts.firstParty: the GIF must carry a valid
  // signature of this site's own signer (a Home default is filed as the site's own app).
  // Whole megabytes in the system locale's digits.
  const mbOf = (n) => (GifOS.i18n ? GifOS.i18n.fmt.number(Math.round(n / 1e6), { useGrouping: false }) : String(Math.round(n / 1e6)));
  function fetchApp(app, onProgress, opts) {
    const note = (text, frac) => { if (typeof onProgress === 'function') { try { onProgress(text, frac); } catch (e) {} } };
    const label = app.name || app.appId;
    const gif = GifOS.gif;
    note(tr('install.progress.start', 'Downloading {name}…', { name: label }), 0);
    return root.fetch(app.gif, { cache: 'no-store', redirect: 'follow' }).then((r) => {
      if (!r.ok) throw new Error(tr('install.error.status', 'the download returned {status}', { status: String(r.status) }));
      const total = Number(r.headers.get('content-length')) || app.bytes || 0;
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then((b) => new Uint8Array(b));
      const reader = r.body.getReader(); const chunks = []; let got = 0;
      const pump = () => reader.read().then(({ done, value }) => {
        if (done) { const out = new Uint8Array(got); let off = 0; for (const c of chunks) { out.set(c, off); off += c.length; } return out; }
        chunks.push(value); got += value.length;
        if (total) note(tr('install.progress.bytes', 'Downloading {name}… {got} of {total} MB', { name: label, got: mbOf(got), total: mbOf(total) }), Math.min(1, got / total));
        return pump();
      });
      return pump();
    }).then((bytes) => {
      note(tr('install.progress.checking', 'Checking {name}…', { name: label }), null);
      const hashP = (app.sha256 && root.crypto && root.crypto.subtle)
        ? root.crypto.subtle.digest('SHA-256', bytes).then((d) => {
          const hex = GifOS.std.hex(d);
          if (hex !== app.sha256) throw new Error(tr('install.error.mismatch', 'The download does not match the catalog. Nothing was installed.'));
        }, () => null) // no subtle crypto (an insecure origin): the structural checks below still run
        : Promise.resolve();
      return hashP
        .then(() => signersOk(bytes))
        .then(() => (opts && opts.firstParty) ? firstPartyOk(bytes) : null)
        .then(() => (app.signature && GifOS.sign && GifOS.sign.verify)
          ? GifOS.sign.verify(bytes).then((v) => { if (v && (v.status === 'tampered' || v.status === 'unsigned')) throw new Error(tr('install.error.signature', 'This app is listed as signed by {signer}, but the signature did not verify. Nothing was installed.', { signer: app.signature.id || tr('install.signer.author', 'its author') })); }, () => null)
          : null)
        .then(() => gif.readManifestFrom(bytes).catch(() => null))
        .then((m) => m || gif.decode(bytes).then((arc) => arc ? (gif.readManifest(arc) || null) : null).catch(() => null))
        .then((m) => {
          if (!m || !m.appId) throw new Error(tr('install.error.notApp', 'That file is not a GifOS app.'));
          if (m.appId !== app.appId) throw new Error(tr('install.error.differentApp', 'That file is a different app than the listing. Nothing was installed.'));
          if (opts && opts.provider) {
            const roles = (m.provides && Array.isArray(m.provides.ai)) ? m.provides.ai.filter(Boolean) : [];
            const caps = m.capabilities || {};
            const some = (v) => Array.isArray(v) ? v.length > 0 : !!v;
            if (!roles.length) throw new Error(tr('install.error.notProvider', '{name} is not a Provider app.', { name: m.name || label }));
            if (some(caps.network) || some(caps.api)) throw new Error(tr('install.error.providerNetwork', '{name} declares network access, and a provider must be network-less. Refused.', { name: m.name || label }));
          }
          return { bytes, manifest: m };
        });
    });
  }

  // On a site with a profile naming extraSigners, an installed app must be signed by the site's core signer or one of
  // them (a client signs its own apps with its own domain key, accepted alongside gifos.app).
  function signers() { const p = profile(); return p && Array.isArray(p.extraSigners) ? [GifOS.env.signer].concat(p.extraSigners) : null; }
  function signersOk(bytes) {
    const ok = signers();
    if (!ok) return Promise.resolve();
    if (!(GifOS.sign && GifOS.sign.verify)) return Promise.reject(new Error(tr('install.error.unsignedHere', 'This site installs only apps signed by {signers}.', { signers: ok.join(', ') })));
    return GifOS.sign.verify(bytes).then((v) => {
      if (!v || v.status !== 'valid' || v.type !== 'domain' || ok.indexOf(v.id) < 0) throw new Error(tr('install.error.unsignedHere', 'This site installs only apps signed by {signers}.', { signers: ok.join(', ') }));
    });
  }
  function firstPartyOk(bytes) {
    const own = (GifOS.env && GifOS.env.signer) || '';
    const no = () => new Error(tr('install.error.notFirstParty', 'This app is not signed by {signer}. Nothing was installed.', { signer: own || '?' }));
    if (!own || !(GifOS.sign && GifOS.sign.verify)) return Promise.reject(no());
    return GifOS.sign.verify(bytes).then((v) => { if (!v || v.status !== 'valid' || v.type !== 'domain' || v.id !== own) throw no(); }, () => { throw no(); });
  }
  GifOS.install = { defaults, stampKey, listing, fetchApp, storeAllows, signers, firstPartyOk };
})(typeof window !== 'undefined' ? window : globalThis);
