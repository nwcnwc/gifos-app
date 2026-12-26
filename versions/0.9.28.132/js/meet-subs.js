/*
// Layer: Core.
 * meet-subs.js — GifOS subscriptions in the meeting page.
 *
 * THE LOGIC ONLY (THINPAGE G5): no screen here. The cards (Settings group, full-room / move / overflow / host prompts, the
 * lobby link) are js/core/view/subs.js, loaded right after this file by every page that has a screen; they reach this
 * file through GifOS.meetSubs and this file reaches them only through the view port (attachView).
 *
 * Always on (0.9.26.13): every meeting page has subscriptions.
 *
 * What it does:
 *   - Settings gets a Subscription group: the plans (monthly or yearly),
 *     sign-up through PayPal, the current plan, Cancel, and the subscription
 *     file: download it, or use one brought from another browser.
 *   - Making an admin room: anyone may (Nathan 2026-11-11). Without a plan
 *     the room has the defaults every verifier applies when no signed right
 *     is shown (Free is no plan at all): up to 5 people. When the door turns
 *     someone away for that, the host sees a one-tap "Subscribe for up to 20".
 *   - MEETINGS AT ONCE (the plan's `meetings` line item, 1 unless it says
 *     more). THE TICKET IS THE USE: a plan is in use in a meeting exactly while
 *     that meeting holds a current ticket from it. Entering a meeting asks for
 *     nothing; a ticket is asked for only when something would otherwise be
 *     refused (a full door, the hosted room at its limit, a link refused video,
 *     a host's own feature), whoever in the meeting is refused, and renewed only
 *     while something consumes it. A place whose meeting is not live is taken
 *     over silently; with every place live the person is asked once (never a
 *     viewer or a page with no screen). What a meeting received (its size) stays.
 *   - The admin's ticket travels with the room (a signed room order), so the
 *     door knows the room's plan. In a room on the $2 plan that already
 *     holds 20 people (5 with no plan, or when the room's plan cannot be
 *     shown), the door asks a newcomer to show a ticket for this meeting;
 *     without one they are told plainly and not let in. Rooms on the $5 and
 *     $10 plans have no limit, and open rooms never have one.
 *   - WHICH APP (Nathan 2026-11-13): the Meet app offers Room 20, Unlimited,
 *     the four-hour pass and tips. The $10 Streamer plan is sold in the
 *     Broadcast app (the broadcast page, /cast or cast.html) and on
 *     the plans page /subscription (2026-11-25); its library (My library,
 *     files.gifos.app) is managed in the Broadcast app. Meet honors a
 *     Streamer subscription with everything Unlimited gives, but never
 *     sells it and never shows its files (appNow, SUB.tiersSoldIn).
 *
 * The subscription is a FILE: a GifOS GIF that provides the meeting
 * subscription (keep it in the Providers folder, or open it here in another
 * browser). It holds the subscription id and the seed of the subscriber's
 * key; whoever holds the file holds the subscription.
 */
(function (root) {
  'use strict';
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  const GifOS = (root.GifOS = root.GifOS || {});
  const TM = GifOS.timings || require('./timings.js');   // every wait and timeout: js/timings.js, loaded before this file (required where there is no page)
  const SUB = GifOS.sub;
  // WebCrypto as gifos-ed.js took it at load (a later script cannot wrap it to read a seed); the live one where that file
  // is not loaded.
  const SUBTLE = () => (GifOS.ed && GifOS.ed.subtle) || crypto.subtle;
  // THE VIEW PORT. This file is the subscription's LOGIC and has no screen: no document, no element, no alert. Where
  // a decision needs a person to see or answer something it asks the view the page registered (js/core/view/subs.js:
  // attachView({ canChoose, askMove, overflowNote, changed, download, broadcast })). With no view attached (a
  // host with no screen, a tool) every call is a quiet no-op and nobody is asked.
  let view = {};
  function attachView(v) { view = Object.assign({}, v); }
  const heard = new Set();   // GifOS.rights.on listeners: told whenever what this person holds may have changed
  function viewCall(name, a, b) {
    if (name === 'changed') for (const fn of Array.from(heard)) { try { fn(); } catch (e) {} }
    try { return view[name] ? view[name](a, b) : undefined; } catch (e) { return undefined; }
  }
  // A host with no page (the core in Node: js/core/node.js sets GifOS.host.page false before this file runs) has the
  // subscription, its tickets and captures, and none of the cards, dialogs or Settings group: every page part stays off.
  const NOPAGE = !!(GifOS.host && GifOS.host.page === false);
  const STATE_KEY = 'gifos-sub-state';     // the last license and what PayPal said
  const CRED_KEY = 'gifos-sub-cred';       // this browser's copy of the subscription file's contents
  const WALLET_KEY = 'gifos-pass-wallet';  // this browser's four-hour passes and their key (passes.json in the subscription file)
  const WALLET_HISTORY_KEY = 'gifos-pass-wallets-old';   // wallets a file with another key replaced: kept, never removed
  // New words read the meeting's catalog (i18n/<lang>/meet.json); English stays beside the call.
  const tx = (key, en) => { try { const L = GifOS.i18n; if (L && L.ui() !== 'en' && L.has('meet.' + key)) return L.t('meet.' + key); } catch (e) {} return en; };
  const POLL_MS = TM.SUBS_POLL_MS;
  const POLL_FOR_MS = TM.SUBS_POLL_FOR_MS;
  const RETRY_MS = TM.SUBS_RETRY_MS;                  // a renewal that could not reach the service tries again
  const FETCH_MS = TM.PAY_FETCH_TIMEOUT_MS;           // a ticket, renewal or license ask past this is unanswered (a checkout is not bounded)
  const REFRESH_BEFORE_S = TM.REFRESH_BEFORE_S;      // fetch a fresh license this long before it runs out

  // The address the page was opened with. Once the meeting page joins it
  // rewrites its own address to the room's plain link, so the page in the
  // address (/cast, cast.html) is read from both.
  const opened = (() => { try { return { path: String(root.location.pathname || ''), hash: String(root.location.hash || ''), search: String(root.location.search || '') }; } catch (e) { return null; } })();
  // In the GifOS Meet apps everything is paid for through the store's own
  // purchase sheet (gifos-store-rail.js): the one rail there. RAIL() is null
  // in a browser.
  // The Broadcast app is the broadcast page, /cast or cast.html (js/core/link.js);
  // everything else is the Meet app. Read from the address the page was
  // opened with as well as the current one.
  const castIn = (path, hash) => { try { return !!(root.GifOSLink && root.GifOSLink.read(path, '', hash).cast); } catch (e) { return false; } };
  function appNow() {
    try { if (viewCall('broadcast') === true) return 'broadcast'; } catch (e) {}   // the view reports the skin the page wears
    try {
      const cur = root.location;
      if (castIn(String(cur.pathname || ''), String(cur.hash || ''))) return 'broadcast';
      if (opened && castIn(opened.path, opened.hash)) return 'broadcast';
    } catch (e) {}
    return 'meet';
  }
  const RAIL = () => (GifOS.storeRail && GifOS.storeRail.present() ? GifOS.storeRail : null);
  function safeStore() { try { return root.localStorage; } catch (e) { return null; } }
  const payBase = () => String(root.GIFOS_PAY_URL || siteEnv().pay).replace(/\/$/, '');
  const nowS = () => Math.floor(Date.now() / 1000);
  const { b64, unb64: fromB64, hex } = GifOS.std;

  function readJson(k) { try { return JSON.parse(safeStore().getItem(k) || 'null'); } catch (e) { return null; } }
  function writeJson(k, v) { try { if (v == null) safeStore().removeItem(k); else safeStore().setItem(k, JSON.stringify(v)); } catch (e) {} }

  // ---- THE LEDGER: every plan this browser holds, ever held or started here (append-only) -----------------------
  // A purchase is never overwritten or deleted. Each subscription is its own record, keyed by its id. A checkout
  // started here is a record in state 'pending' until a license is issued for it; a lapsed, cancelled or re-keyed plan
  // stays as history, with its receipt. A record only ever gains facts about itself: its key list grows (a new key
  // marks the older ones superseded), its last word from the payment service is updated, Dismiss hides it.
  // The plan in use is CHOSEN from the records (activeRec): the best one with a current license, else the latest one
  // held; never a pending checkout and never "the last one written". gifos-sub-cred and gifos-sub-state hold a copy
  // of the chosen record for pages from before the ledger; anything such a page writes there is taken in on load.
  const LEDGER_KEY = 'gifos-sub-ledger';
  const pubKnown = new Map();   // seed -> its public key, once seedPub has worked it out (papers name the holder key, never the seed)
  const STATE_FIELDS = ['status', 'until', 'paidThrough', 'checkedAt', 'licenseJson', 'sig', 'lastLicenseJson', 'lastSig'];
  const NOT_PAID = ['APPROVAL_PENDING', 'APPROVED', 'EXPIRED', 'CANCELLED'];   // a checkout's states before (or instead of) a first payment
  function readLedger() {
    const l = readJson(LEDGER_KEY);
    return l && l.v === 1 && l.subs && typeof l.subs === 'object' && !Array.isArray(l.subs) ? l : { v: 1, subs: {} };
  }
  const recKey = (r) => { const ks = (r && Array.isArray(r.keys) ? r.keys : []).filter((k) => k && typeof k.seed === 'string' && !k.superseded); return ks[ks.length - 1] || null; };
  function recCred(r) {
    const k = recKey(r);
    return k ? SUB.credentialOk({ v: 1, kind: SUB.CRED_KIND, subId: r.subId, tier: r.tier, period: r.period, seed: k.seed, buyerKey: k.buyerKey, libSeed: k.libSeed }) : null;
  }
  const licOf = (j) => { if (typeof j !== 'string' || !j) return null; try { const l = JSON.parse(j); return l && typeof l === 'object' ? l : null; } catch (e) { return null; } };
  // Bought: a license was ever issued for it here (or it was paid through a date).
  const everPaid = (r) => !!r && (!!r.paid || !!licOf(r.licenseJson) || !!licOf(r.lastLicenseJson) || (Number.isInteger(r.paidThrough) && r.paidThrough > 0));
  function stateOf(r) {
    if (!r) return {};
    const st = { subId: r.subId, tier: r.tier };
    for (const f of STATE_FIELDS) if (r[f] !== undefined && r[f] !== null) st[f] = r[f];
    if (r.status === null) st.status = null;
    return st;
  }
  function liveLicense(r, n) {
    const lic = licOf(r.licenseJson), k = recKey(r);
    return !!lic && lic.subId === r.subId && !!k && (!k.buyerKey || lic.buyerKey === k.buyerKey) && Number.isInteger(lic.exp) && lic.exp > n ? lic : null;
  }
  // A record's line items: its license's (the current one, else the last). A record with no license yet reads none.
  const recGrants = (r) => { const l = licOf(r && (r.licenseJson || r.lastLicenseJson)); return SUB.grantsOk(l && l.grants) || null; };
  // A record whose line items give a room nothing beyond the defaults (an add-on such as the hosted bot) is held beside
  // the plan: never the plan in use, so never the room's order, a door right or the plan Settings shows.
  const sizesRooms = (r) => { const g = recGrants(r); return !g || !SUB.covers(SUB.DEFAULTS, g); };
    function activeRec(l) {
    l = l || readLedger();
    const n = nowS();
    const held = Object.keys(l.subs).map((id) => l.subs[id]).filter((r) => r && r.state !== 'pending' && recCred(r) && sizesRooms(r));
    const live = held.filter((r) => liveLicense(r, n));
    if (live.length) {
      return live.reduce((a, b) => {
        const la = liveLicense(a, n), lb = liveLicense(b, n);
        const bCov = !!(la.grants && lb.grants) && SUB.covers(lb.grants, la.grants), aCov = !!(la.grants && lb.grants) && SUB.covers(la.grants, lb.grants);
        if (bCov !== aCov) return bCov ? b : a;
        return (lb.issued || 0) > (la.issued || 0) ? b : a;
      });
    }
    return held.reduce((a, b) => (!a || (b.at || 0) >= (a.at || 0) ? b : a), null);
  }
  // Change one record: its own fields only (undefined removes that field of it); a key is appended, never replaced.
  function putRec(subId, patch, key) {
    const l = readLedger();
    const r = setRec(l, subId, patch, key);
    writeJson(LEDGER_KEY, l);
    project(l);
    return r;
  }
  // The same change on a ledger in memory: nothing is written.
  function setRec(l, subId, patch, key) {
    const r = l.subs[subId] || { subId, at: Date.now(), keys: [], state: 'held' };
    if (!Array.isArray(r.keys)) r.keys = [];
    for (const f of Object.keys(patch || {})) {
      if (f === 'keys' || f === 'subId') continue;
      if (patch[f] === undefined) delete r[f]; else r[f] = patch[f];
    }
    if (key && typeof key.seed === 'string' && !r.keys.some((k) => k && k.seed === key.seed)) {
      const at = Date.now();
      for (const k of r.keys) if (k && !k.superseded) k.superseded = at;
      const entry = { seed: key.seed, at };
      if (key.buyerKey) entry.buyerKey = key.buyerKey;
      if (key.libSeed) entry.libSeed = key.libSeed;
      if (typeof key.via === 'string' && key.via) entry.via = key.via;   // how this key came here: restore, move, file, rekey
      r.keys.push(entry);
      delete r.refused;   // a new key here: the service's "another key" answer was about the old one
    }
    if (everPaid(r)) { r.paid = true; if (r.state === 'pending') r.state = 'held'; }
    l.subs[subId] = r;
    return r;
  }
  // The copy for pages from before the ledger: the chosen record's credential, state and purchase facts.
  let projected = '';
  function project(l) {
    const r = activeRec(l);
    const c = r ? recCred(r) : null;
    writeJson(CRED_KEY, c);
    writeJson(STATE_KEY, r ? stateOf(r) : null);
    const bag = readJson(PURCHASE_KEY);
    const out = bag && typeof bag === 'object' && !Array.isArray(bag) ? bag : {};
    if (r && r.buy) out.sub = r.buy; else delete out.sub;
    writeJson(PURCHASE_KEY, Object.keys(out).length ? out : null);
    projected = c ? JSON.stringify(c) : '';
  }
  // Take in a credential found in gifos-sub-cred that the ledger does not hold yet (the ledger's first load, or a page
  // from before the ledger wrote it). Never loses one: it becomes a record, or a new key of its record.
  function ingestLegacy() {
    let raw = null; try { raw = safeStore().getItem(CRED_KEY); } catch (e) {}
    if (!raw || raw === projected) return;
    const c = SUB.credentialOk(readJson(CRED_KEY));
    if (!c) return;
    const l = readLedger();
    const had = l.subs[c.subId];
    if (had && Array.isArray(had.keys) && had.keys.some((k) => k && k.seed === c.seed)) { projected = raw; return; }
    const st = readJson(STATE_KEY) || {};
    const mine = st.subId === c.subId;
    const mark = readJson(SUB_RECEIPT_KEY) || {};
    const fields = { tier: c.tier, period: c.period };
    if (mine) for (const f of STATE_FIELDS) if (st[f] !== undefined) fields[f] = st[f];
    const paid = (mine && (!!licOf(st.licenseJson) || !!licOf(st.lastLicenseJson) || (Number.isInteger(st.paidThrough) && st.paidThrough > 0))) || mark.sub === c.subId || !!(had && had.paid);
    if (paid) fields.paid = true;
    // A web checkout whose last word is a not-paid state and that never had a license: a checkout that was never
    // finished (pages before the ledger saved one as the plan). Its state not known yet (a file just used): held.
    if (!had) fields.state = !paid && /^I-/.test(c.subId) && mine && NOT_PAID.indexOf(st.status) >= 0 ? 'pending' : 'held';
    if (!had && mine) { const b = readJson(PURCHASE_KEY); if (b && b.sub && typeof b.sub === 'object') fields.buy = b.sub; }
    putRec(c.subId, fields, { seed: c.seed, buyerKey: c.buyerKey, libSeed: c.libSeed });
  }
  const readState = () => { ingestLegacy(); return stateOf(activeRec()); };
  // The state of one record (the active one when s names none): what the payment service last said about it.
  function writeState(s) {
    s = s || {};
    const id = s.subId || (activeRec() || {}).subId;
    if (!id) return;
    const patch = {};
    if (s.tier) patch.tier = s.tier;
    for (const f of STATE_FIELDS) patch[f] = s[f] === undefined ? undefined : s[f];
    putRec(id, patch);
  }

  // ---- the subscription file -------------------------------------------------
  // This browser's credential, else one on this browser's Home Screen: the
  // subscription file in the Providers folder (recognised there only, like
  // every provider), or the subscription RECEIPT in the Purchases folder.
  // A receipt (appId 'gifos-receipt') is never a Provider, and Purchases
  // holds receipts only.
  const RECEIPT_APP_ID = 'gifos-receipt';
  const fileText = (v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : String(v == null ? '' : v));
  const fileJson = (files, name) => { try { return files && files[name] != null ? JSON.parse(fileText(files[name])) : null; } catch (e) { return null; } };
  function isSubReceipt(files) {
    const m = fileJson(files, 'manifest.json');
    return !!m && m.appId === RECEIPT_APP_ID && m.receipt === true && m.subscription === true;
  }
  function isSubFile(files) {   // the subscription file's manifest (SUB.credentialFromFiles reads the same)
    const m = fileJson(files, 'manifest.json');
    return !!m && m.appId === 'gifos-subscription';
  }
  let provP = null;
  function fromProvidersAll() {
    if (!provP) provP = (async () => {
      const out = { cred: null, wallet: null, creds: [] };
      const st = GifOS.store, gif = GifOS.gif;
      if (!st || !st.allItems || !st.getFile || !gif) return out;
      const items = await st.allItems();
      for (const it of items || []) {
        const where = it ? (it.parent || null) : null;
        if (!it || (where !== 'sys_providers' && where !== 'sys_purchases') || it.kind !== 'file' || !it.fileId) continue;
        const f = await st.getFile(it.fileId).catch(() => null);
        if (!f || f.kind !== 'gif' || !f.bytes) continue;
        if (where === 'sys_providers' ? f.appId === RECEIPT_APP_ID : f.appId !== RECEIPT_APP_ID) continue;
        const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
        const arc = await gif.decode(bytes).catch(() => null);
        if (!arc) continue;
        let c = null;
        let w = null;
        if (where === 'sys_purchases') {
          if (!isSubReceipt(arc.files)) continue;
          c = SUB.credentialOk(fileJson(arc.files, 'subscription.json'));   // a paper has no key: null
          w = SUB.walletOk(fileJson(arc.files, 'passes.json'));
        } else {
          c = SUB.credentialFromFiles(arc.files);
          w = SUB.walletFromFiles(arc.files);
        }
        // A file whose signed parts do not verify is not used (fileSigned); one that cannot be checked yet still counts.
        if ((c || w) && (await fileSigned(arc.files, c, w ? [w] : []).catch(() => 'unknown')) === 'bad') continue;
        if (!out.wallet && w) out.wallet = w;
        // Every plan found is kept (a receipt in Purchases was paid for); the first is the old single answer.
        if (c) { out.creds.push({ cred: c, paid: where === 'sys_purchases' }); if (!out.cred) out.cred = c; }
      }
      return out;
    })().catch(() => ({ cred: null, wallet: null, creds: [] }));
    return provP;
  }
  // What a start shows for the puzzle while payments are very busy (gifos-net.js heldNow): a plan's license, else a pass,
  // both signed by the payment service, run out or not.
  (GifOS.payHeld = GifOS.payHeld || []).push(async () => {
    const recs = Object.values(readLedger().subs).filter((r) => r && (r.licenseJson || r.lastLicenseJson));
    const r = recs[recs.length - 1], w = SUB.walletOk(readJson(WALLET_KEY)), p = w && w.passes[w.passes.length - 1];
    if (r) return r.licenseJson ? { licenseJson: r.licenseJson, sig: r.sig } : { licenseJson: r.lastLicenseJson, sig: r.lastSig };
    return p ? { passJson: p.passJson, sig: p.sig } : null;
  });
  function activeCred() { ingestLegacy(); const r = activeRec(); return r ? recCred(r) : null; }
  async function credential() {
    const c = activeCred();
    if (c) return c;
    // A plan on this browser's Home Screen (the subscription file, a receipt in Purchases) becomes a record here.
    const found = (await fromProvidersAll()).creds || [];
    for (const f of found) {
      const r = readLedger().subs[f.cred.subId];
      if (r && Array.isArray(r.keys) && r.keys.some((k) => k && k.seed === f.cred.seed)) continue;
      putRec(f.cred.subId, Object.assign({ tier: f.cred.tier, period: f.cred.period }, r ? {} : { state: 'held' }, f.paid ? { paid: true } : {}), { seed: f.cred.seed, buyerKey: f.cred.buyerKey, libSeed: f.cred.libSeed });
    }
    return activeCred();
  }
  let keyMemo = { seed: null, p: null };
  async function myKey() {
    const c = await credential();
    if (!c) throw new Error('No subscription on this browser.');
    if (keyMemo.seed !== c.seed) {
      keyMemo = { seed: c.seed, p: GifOS.ed.keysFromSeed(fromB64(c.seed)).then((k) => ({ priv: k.priv, pub: b64(k.pubRaw) })) };
    }
    return keyMemo.p;
  }
  async function signText(text) {
    const k = await myKey();
    return b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(text)));
  }
  // ---- WHICH FILES CARRY THE KEY (2026-12-09) -----------------------------------------------------------------
  // A plan's key (its seed) stays in this browser's ledger. Everyday files never carry it: a receipt in Purchases and the
  // Download on /subscription are PAPERS (what was bought, the signed license naming the PUBLIC holder key, no seed).
  // Only "Give this plan" (giveFile) and the app's own credentials save (fileBytes) make a BEARER file, which holds the
  // key and says so: anyone with it can use the plan. Old files that hold a key keep importing forever (useFile).
  const PAPER_FILE = 'GifOS plan receipt.gif';
  const GIVE_FILE = 'GifOS plan to give.gif';
  // A credential or wallet without its key: the public holder key stays (known once seedPub has run for that seed).
  function paperCred(c) {
    if (!c) return null;
    const o = { v: 1, kind: SUB.CRED_KIND, subId: c.subId, tier: c.tier, period: c.period };
    const pub = c.buyerKey || pubKnown.get(c.seed);
    if (pub) o.buyerKey = pub;
    return o;
  }
  function paperWallet(w) {
    if (!w) return null;
    const o = { v: 1, kind: SUB.WALLET_KIND, passes: w.passes.map((p) => ({ passJson: p.passJson, sig: p.sig })) };
    const pub = w.buyerKey || pubKnown.get(w.seed);
    if (pub) o.buyerKey = pub;
    return o;
  }
  // Learn the public key of every seed a paper may name (the ledger's keys, the wallet), so papers can name it.
  async function warmPubs() {
    const seeds = [];
    const l = readLedger();
    for (const id of Object.keys(l.subs)) { const k = recKey(l.subs[id]); if (k && k.seed) seeds.push(k.seed); }
    const w = SUB.walletOk(readJson(WALLET_KEY));
    if (w) seeds.push(w.seed);
    for (const s of seeds) { try { await seedPub(s); } catch (e) {} }
  }
  // Bearer: the file built from this browser's credential, WITH its key (the app's credentials save; giveFile).
  async function fileBytes() {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Plan files cannot be saved over Remote Control. Do this at your computer.');   // the plan's keys never leave over Remote Control
    const c = await credential();
    const w = await wallet();
    if (!c && !w) throw new Error('No subscription on this browser.');
    const files = SUB.credentialFiles(c, w);
    const kept = w ? keptWallets().filter((k) => k.seed !== w.seed && k.passes.length) : [];
    if (kept.length) files['passes-kept.json'] = JSON.stringify(kept);   // every key's passes travel with the file
    // The signed license rides along, so the device it is given to can check the file (useFile: fileSigned).
    const r = c ? readLedger().subs[c.subId] : null;
    if (r && typeof r.licenseJson === 'string' && typeof r.sig === 'string' && licOf(r.licenseJson) && licOf(r.licenseJson).subId === c.subId) files['license.json'] = JSON.stringify({ licenseJson: r.licenseJson, sig: r.sig });
    const say = tx('giveFileWarn', 'Anyone with this file can use this plan. Send it only to the person you are giving it to.');
    files['index.html'] = '<!doctype html><meta charset="utf-8"><title>GifOS plan</title><body style="font:15px/1.5 system-ui;padding:1.2rem"><h2>GifOS plan</h2><p><b>' + say.replace(/[<&]/g, '') + '</b></p>' +
      '<p>Open ' + String(siteEnv().host || '') + '/subscription and choose Get my plan from another device, then Use a subscription file.</p>';
    return GifOS.gif.encode(files, { accent: [120, 200, 255] });
  }
  function saveBytes(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
    viewCall('download', url, name);   // the view hands the person the file
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  // Paper: what this browser holds (the plan in use and the passes), as a receipt GIF with no key in it.
  async function paperBytes() {
    const c = await credential();
    const w = await wallet();
    if (!c && !w) throw new Error('No subscription on this browser.');
    await warmPubs();
    const r = c ? readLedger().subs[c.subId] : null;
    const files = subReceiptFiles(c, w, r ? stateOf(r) : null, c ? cleanPurchase(r && r.buy) : undefined);
    return GifOS.gif.encode(files, { accent: [120, 200, 255] });
  }
  // Download (everyday): the paper. Give this plan: the bearer file, only on purpose (the view asks first).
  async function downloadFile() { saveBytes(await paperBytes(), PAPER_FILE); }
  async function giveFile() { saveBytes(await fileBytes(), GIVE_FILE); }
  // THE SUBSCRIPTION IN PURCHASES. A plan or pass bought here also lands in
  // the Home Screen's Purchases folder as a RECEIPT: the same credential the
  // subscription file holds (subscription.json, passes.json) plus the signed
  // license, in a receipt GIF (appId 'gifos-receipt', subscription: true).
  // One receipt per subscription, kept for good: a later plan never reuses an
  // earlier plan's receipt. A receipt is brought up to date in place only with
  // facts about its own plan (a renewed license, the passes it carries); the
  // desktop places it (gifos_pay_pending, as for every receipt).
  // Best-effort: a page with no Home Screen store just skips it.
  const SUB_RECEIPT_KEY = 'gifos-sub-receipt';   // { fileId, mark, sub }: the chosen plan's receipt (pages before the ledger read it)
  const RECEIPTS_KEY = 'gifos-sub-receipts';     // { <subId, or '' for passes alone>: { fileId, mark } }: every receipt, never removed
  const PAY_PENDING = 'gifos_pay_pending';       // gifos-pay-broker.js PENDING_KEY: the desktop's placement queue
  const PURCHASE_KEY = 'gifos-sub-purchase';     // { sub (copy of the chosen plan's), pass (the latest pass), passes: {<pass id>: facts} }
  function readPurchase() {
    const b = readJson(PURCHASE_KEY);
    return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  }
  // Fixed key order, so a later keepReceipt sees the same mark for the same facts.
  function cleanPurchase(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const o = {};
    if (Number.isFinite(p.boughtAt)) o.boughtAt = Math.round(Number(p.boughtAt));
    if (typeof p.price === 'string' && p.price) o.price = p.price;
    if (typeof p.currency === 'string' && p.currency) o.currency = p.currency;
    if (typeof p.rail === 'string' && p.rail) o.rail = p.rail;
    if (typeof p.period === 'string' && p.period) o.period = p.period;
    if (typeof p.orderId === 'string' && p.orderId) o.orderId = p.orderId;
    if (typeof p.captureId === 'string' && p.captureId) o.captureId = p.captureId;
    return Object.keys(o).length ? o : null;
  }
  function centsPrice(cents) {
    if (!Number.isInteger(cents) || cents < 0) return '';
    return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
  }
  // A subscription's purchase facts live in its own record.
  function mergeSubFacts(subId, patch) {
    const r = readLedger().subs[subId];
    const next = cleanPurchase(Object.assign({}, cleanPurchase(r && r.buy) || {}, patch || {}));
    if (next) putRec(subId, { buy: next });
  }
  // The signed issue time, and only for a purchase this browser already recorded.
  function adoptIssued(subId, licenseJson) {
    const r = readLedger().subs[subId];
    const lic = licOf(licenseJson);
    if (!r || !cleanPurchase(r.buy) || cleanPurchase(r.buy).boughtAt || !lic || !Number.isInteger(lic.issued)) return;
    mergeSubFacts(subId, { boughtAt: lic.issued * 1000 });
  }
  function noteStoreSub(subId, r) {
    const rail = RAIL();
    const which = rail && typeof rail.store === 'function' ? rail.store() : '';
    const patch = { boughtAt: Date.now() };
    if (r && typeof r.period === 'string' && r.period) patch.period = r.period;
    if (which === 'play' || which === 'appstore') patch.rail = which;
    if (r && typeof r.orderId === 'string' && r.orderId) patch.orderId = r.orderId;
    if (r && typeof r.captureId === 'string' && r.captureId) patch.captureId = r.captureId;
    if (r && typeof r.price === 'string' && r.price) {
      patch.price = r.price;
      if (typeof r.currency === 'string' && r.currency) patch.currency = r.currency;
    }
    mergeSubFacts(subId, patch);
  }
  // A pass's facts: kept under its own id for good; `pass` is the latest one (what a receipt without a plan shows).
  function notePassPurchase(o) {
    if (!o || typeof o !== 'object') return;
    const patch = {};
    const sec = Number.isInteger(o.paid) ? o.paid : (Number.isInteger(o.start) ? o.start : null);
    if (sec != null) patch.boughtAt = sec * 1000;
    if (o.via === 'paypal-order') patch.rail = 'paypal';
    else if (o.via === 'play' || o.via === 'appstore') patch.rail = o.via;
    if (typeof o.order === 'string' && o.order && o.via !== 'mint') patch.orderId = o.order;
    if (typeof o.captureId === 'string' && o.captureId) patch.captureId = o.captureId;
    const bag = readPurchase();
    const facts = cleanPurchase(Object.assign({}, (typeof o.id === 'string' && bag.passes && cleanPurchase(bag.passes[o.id])) || {}, patch));
    if (!facts) return;
    const passes = bag.passes && typeof bag.passes === 'object' && !Array.isArray(bag.passes) ? bag.passes : {};
    if (typeof o.id === 'string' && o.id) passes[o.id] = facts;
    writeJson(PURCHASE_KEY, Object.assign({}, bag, { pass: facts, passes }));
  }
  function licMark(st, c) {
    let exp = '';
    if (c && st && typeof st.licenseJson === 'string' && st.subId === c.subId) {
      const lic = licOf(st.licenseJson);
      if (lic && Number.isInteger(lic.exp)) exp = String(lic.exp);
    }
    const paid = st && Number.isInteger(st.paidThrough) ? String(st.paidThrough) : '';
    const until = st && Number.isInteger(st.until) ? String(st.until) : '';
    return exp + ':' + paid + ':' + until;
  }
  // The files of one receipt: a plan (c, its state st, its purchase facts) and/or the passes (w).
  function subReceiptFiles(c, w, st, bought) {
    const name = tx('subReceiptName', 'Receipt — GifOS Meet subscription');
    const files = {
      'manifest.json': JSON.stringify({ gifos: '1.0', appId: RECEIPT_APP_ID, name, entry: 'index.html', receipt: true, subscription: true, accent: [120, 200, 255] }),
      // Shown only by a Home Screen too old to have the receipt view.
      'index.html': '<!doctype html><meta charset="utf-8"><title>' + name + '</title><body style="font:15px/1.5 system-ui;padding:1.2rem"><main><h2>' + name + '</h2><p>' +
        (c ? 'A GifOS Meet subscription.' : '') + (w ? ' Four-hour passes: ' + w.passes.length + '.' : '') + '</p><p>This receipt shows what was bought. It does not hold the plan\u2019s key, so it cannot be used to join a meeting.</p></main>',
    };
    // A paper: never the seed. The plan's key stays in this browser's ledger.
    if (c) files['subscription.json'] = JSON.stringify(paperCred(c));
    if (w) files['passes.json'] = JSON.stringify(paperWallet(w));
    if (c && st && st.licenseJson && st.sig && st.subId === c.subId) files['license.json'] = JSON.stringify({ licenseJson: st.licenseJson, sig: st.sig });
    if (bought === undefined) bought = c ? cleanPurchase(readPurchase().sub) : cleanPurchase(readPurchase().pass);
    if (bought) files['purchase.json'] = JSON.stringify(bought);
    if (c && st && (Number.isInteger(st.until) || Number.isInteger(st.paidThrough))) {
      const state = {};
      if (Number.isInteger(st.until)) state.until = st.until;
      if (Number.isInteger(st.paidThrough)) state.paidThrough = st.paidThrough;
      if (typeof st.status === 'string' && st.status) state.status = st.status;
      files['state.json'] = JSON.stringify(state);
    }
    return files;
  }
  // Part of every receipt's mark: a receipt written before papers (it held the seed) has another mark, so it is rewritten.
  const PAPER_MARK = 'paper1';
  // Every receipt this browser has, as receipt files: one per plan that was paid for, newest first (a checkout never
  // finished has none), then one for the passes. Each purchase keeps its own receipt.
  function receiptSets() {
    ingestLegacy();
    const l = readLedger();
    const w = SUB.walletOk(readJson(WALLET_KEY));
    const passN = w ? w.passes.length : 0;
    const paid = Object.keys(l.subs).map((id) => l.subs[id]).filter((r) => r && everPaid(r) && recCred(r)).sort((a, b) => (b.at || 0) - (a.at || 0));
    const out = paid.map((r) => {
      const c = recCred(r), st = stateOf(r);
      const bought = cleanPurchase(r.buy);
      return { id: r.subId, files: subReceiptFiles(c, null, st, bought), mark: [r.subId, c.buyerKey || pubKnown.get(c.seed) || '', liveLicense(r, nowS()) ? r.tier : '', 0, licMark(st, c), bought ? JSON.stringify(bought) : '', PAPER_MARK].join('|') };
    });
    if (passN) {
      const bought = cleanPurchase(readPurchase().pass);
      out.push({ id: '', files: subReceiptFiles(null, w, null, bought), mark: ['', w.buyerKey || pubKnown.get(w.seed) || '', '', passN, '', bought ? JSON.stringify(bought) : '', PAPER_MARK].join('|') });
    }
    return out;
  }
  // ---- THE PURCHASES LIST (/subscription's Receipts table) ----------------------------------------------------------
  // Every purchase this browser knows, as plain facts for a table: one row per ledger record (a plan, a checkout), one
  // per four-hour pass. No key, no seed, nothing secret; only what this browser holds (never a claim about another
  // device beyond the service's own answer for this browser's key). Names and words are the view's.
  const PURCHASE_HIDDEN_KEY = 'gifos-purchases-hidden';   // { <pass id>: at }: passes hidden from the table (records carry their own flag)
  async function purchases() {
    ingestLegacy();
    const l = readLedger(), n = nowS(), act = activeRec(l);
    const rmap = readJson(RECEIPTS_KEY) || {};
    const recs = Object.keys(l.subs).map((id) => l.subs[id]).filter((r) => r && typeof r.subId === 'string');
    const rows = recs.map((r) => {
      const keys = Array.isArray(r.keys) ? r.keys.filter((k) => k && typeof k.seed === 'string') : [];
      const k = recKey(r) || keys[keys.length - 1] || {};
      const lic = liveLicense(r, n);
      const any = lic || licOf(r.licenseJson) || licOf(r.lastLicenseJson);
      const buy = cleanPurchase(r.buy) || {};
      // Replaced by: a later record bought as an upgrade of this one that was paid for.
      const by = recs.filter((x) => x.replaces === r.subId && everPaid(x)).sort((a, b) => (a.at || 0) - (b.at || 0))[0] || null;
      return {
        kind: 'plan', id: r.subId, tier: typeof r.tier === 'string' ? r.tier : null, period: r.period || null, at: r.at || null,
        pending: r.state === 'pending', paid: everPaid(r), status: r.status || null,
        until: Number.isInteger(r.until) ? r.until : null, paidThrough: Number.isInteger(r.paidThrough) ? r.paidThrough : null,
        live: !!lic, exp: any && Number.isInteger(any.exp) ? any.exp : null, issued: any && Number.isInteger(any.issued) ? any.issued : null,
        inUse: !!act && act.subId === r.subId,
        hidden: !!r.hidden, refused: Number.isFinite(r.refused) ? r.refused : null,
        via: typeof k.via === 'string' ? k.via : null, viaAt: Number.isFinite(k.at) ? k.at : null, keys: keys.length,
        replaces: typeof r.replaces === 'string' ? r.replaces : null, replacedBy: by ? { id: by.subId, tier: typeof by.tier === 'string' ? by.tier : null } : null,
        continuedAs: typeof r.continuedAs === 'string' ? r.continuedAs : null,
        bought: buy.boughtAt || null, price: buy.price || null, currency: buy.currency || null, rail: buy.rail || (/^I-/.test(r.subId) ? 'paypal' : null),
        orderId: buy.orderId || null, captureId: buy.captureId || null,
        receipt: rmap[r.subId] && typeof rmap[r.subId].fileId === 'string' ? rmap[r.subId].fileId : null,
      };
    });
    // Passes: this browser's wallet, and the wallets it replaced (kept as history).
    const hid = readJson(PURCHASE_HIDDEN_KEY) || {};
    const bag = readPurchase();
    const facts = bag.passes && typeof bag.passes === 'object' && !Array.isArray(bag.passes) ? bag.passes : {};
    const wallets = [SUB.walletOk(readJson(WALLET_KEY))].concat((readJson(WALLET_HISTORY_KEY) || []).map((w) => SUB.walletOk(w))).filter(Boolean);
    const seen = new Set();
    for (const w of wallets) {
      for (const p of w.passes) {
        const o = SUB.checkPass(passOf(p));
        if (!o || seen.has(o.id)) continue;
        seen.add(o.id);
        const f = cleanPurchase(facts[o.id]) || {};
        rows.push({
          kind: 'pass', id: o.id, tier: null, plan: typeof o.plan === 'string' ? o.plan : null, at: (f.boughtAt || o.paid * 1000), paid: true,
          start: o.start, end: Number.isFinite(o.end) ? o.end : null, live: SUB.passLive(o, n), hidden: !!hid[o.id],
          bought: f.boughtAt || o.paid * 1000, price: f.price || null, currency: f.currency || null, rail: f.rail || (o.via === 'paypal-order' ? 'paypal' : o.via),
          orderId: o.via === 'mint' ? null : (f.orderId || o.order), captureId: f.captureId || null,
          receipt: rmap[''] && typeof rmap[''].fileId === 'string' ? rmap[''].fileId : null,
        });
      }
    }
    return rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  }
  // Hide or show one row. Nothing is deleted: a record gets its `hidden` flag, a pass an entry in the hidden list. Hiding a
  // checkout not finished first asks once more (one paid meanwhile becomes the plan and stays shown).
  async function hidePurchase(id, on) {
    on = on !== false;
    const r = readLedger().subs[id];
    if (r) {
      if (on && r.state === 'pending') { try { const st = await checkPending(id); if (st && st.licenseJson) return false; } catch (e) {} }
      putRec(id, { hidden: on ? true : undefined });
      return true;
    }
    const hid = readJson(PURCHASE_HIDDEN_KEY) || {};
    if (on) hid[id] = Date.now(); else delete hid[id];
    writeJson(PURCHASE_HIDDEN_KEY, Object.keys(hid).length ? hid : null);
    return true;
  }
  // Continue one checkout not finished (the row's own button): as continueCheckout, for that record.
  async function continuePurchase(id, say) {
    const r = readLedger().subs[id];
    if (!r || r.state !== 'pending') return readState();
    let st = null; try { st = await checkPending(id); } catch (e) {}
    if (st && st.licenseJson) return st;
    putRec(id, { hidden: true });
    return subscribe(r.tier, r.period, say, { from: id });
  }
  let receiptBusy = null;
  function keepReceipt() {
    if (receiptBusy) return receiptBusy.then(keepReceipt);
    receiptBusy = (async () => {
      const store = GifOS.store, gif = GifOS.gif;
      if (!store || !store.putFile || !store.uid || !gif || !gif.encode) return;
      const map = readJson(RECEIPTS_KEY) || {};
      // The single receipt of pages before the ledger stays the receipt of the plan it was made for.
      const old = readJson(SUB_RECEIPT_KEY) || {};
      if (typeof old.fileId === 'string' && old.fileId && !Object.keys(map).some((k) => map[k] && map[k].fileId === old.fileId)) map[typeof old.sub === 'string' ? old.sub : ''] = { fileId: old.fileId, mark: old.mark };
      await warmPubs();   // papers name the public holder key
      const act = activeRec();
      for (const set of receiptSets()) {
        const held = map[set.id] || {};
        if (!(held.mark === set.mark && held.fileId)) {
          const fileId = typeof held.fileId === 'string' && held.fileId ? held.fileId : store.uid('file');
          const bytes = await gif.encode(set.files, { accent: [120, 200, 255] });
          await store.putFile({ id: fileId, name: tx('subReceiptName', 'Receipt — GifOS Meet subscription') + '.gif', bytes, kind: 'gif', isApp: true, appId: RECEIPT_APP_ID, mime: 'image/gif' });
          map[set.id] = { fileId, mark: set.mark };
          writeJson(RECEIPTS_KEY, map);
          // Queued every time: the desktop skips a fileId it already placed.
          const q = readJson(PAY_PENDING);
          const list = Array.isArray(q) ? q : [];
          if (list.indexOf(fileId) < 0) { list.push(fileId); writeJson(PAY_PENDING, list); }
        }
        if ((act && set.id === act.subId) || (!act && set.id === '')) writeJson(SUB_RECEIPT_KEY, { fileId: map[set.id].fileId, mark: set.mark, sub: set.id || null });
      }
      writeJson(RECEIPTS_KEY, map);
    })().catch(() => {}).finally(() => { receiptBusy = null; });
    return receiptBusy;
  }
  // A PLAN BROUGHT HERE FROM ANOTHER DEVICE (a link, a file). Its key is tried at the payment service before anything here
  // changes: only a key the service accepts takes the place of the one this browser works with. Throws, with nothing
  // changed, when the service refuses the key or cannot be asked.
  async function tryKey(c) {
    try {
      const got = await askLicense(c);
      if (got.j.active && !got.lic) throw new Error('the license could not be checked');
      return got;
    } catch (e) {
      if (e && (e.status === 403 || e.status === 404)) throw new Error(tx('planKeyRefused', 'This copy of the plan does not work any more. Nothing was changed. Copy the plan again from a device that uses it.'));
      throw new Error(tx('planUnchecked', 'This plan cannot be checked right now. Nothing was changed; try again.'));
    }
  }
  // What a plan from another device would do here, for the person to read before saying yes; nothing is written.
  // -> {plan: {subId, tier}, on (it is running), storage, held (this browser has it already), using ({subId, tier} of the
  //     running plan in use here, or null), takes (the new plan would be the one in use), passes (how many come with it)}
  async function planOffer(pkg) {
    const c = SUB.credentialOk(pkg && pkg.credential);
    if (!c) throw new Error('That is not a GifOS subscription.');
    const got = await tryKey(c);
    await credential();
    const l = readLedger(), n = nowS(), had = l.subs[c.subId], act = activeRec(l);
    const using = act && liveLicense(act, n) ? { subId: act.subId, tier: act.tier } : null;
    const held = !!had && had.state !== 'pending';
    setRec(l, c.subId, { tier: c.tier, period: c.period, state: 'held', at: Date.now() }, c);
    const r = setRec(l, c.subId, answerFields(l.subs[c.subId], got)), g = recGrants(r);
    let passes = 0;
    for (const w of [pkg.wallet].concat(Array.isArray(pkg.wallets) ? pkg.wallets.slice(0, 16) : []).map((x) => (x ? SUB.walletOk(x) : null)).filter(Boolean)) {
      const pub = await seedPub(w.seed).catch(() => null);
      for (const p of w.passes) { const o = await SUB.verifyPass(p, verifyPay).catch(() => null); if (o && o.buyerKey === pub) passes++; }
    }
    return { plan: { subId: r.subId, tier: r.tier }, on: !!liveLicense(r, n), storage: !!(g && g.storage), held, using, takes: (activeRec(l) || {}).subId === r.subId, passes };
  }
  // Use a file brought from another browser. Its key must be the key the
  // subscription was made for (checked by the payment service on every ask).
  // Install a credential (and an optional pass wallet) already checked by credentialOk / walletOk.
  // useFile and a plan moved from another device share this path.
  // Returns the plan's state with took: {plan (its id, or null), passes (mergeWallet's answer, or null)}; it is logged.
  async function installCreds(c, w, via, more) {   // via: how it came (checkout|restore|move|file|rekey, RECEIPTS); more: kept wallets (WALLET)
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Plans cannot be added over Remote Control. Do this at your computer.');   // THE LOWEST PLAN LAYER: no credential or pass is taken in over Remote Control
    const took = { plan: null, passes: null };
    ingestLegacy();
    const cc = c ? SUB.credentialOk(c) : null, cur = cc && recKey(readLedger().subs[cc.subId]);
    const got = cc && (via === 'move' || (via === 'file' && cur && cur.seed !== cc.seed)) ? await tryKey(cc) : null;   // before anything changes
    const told = (st) => { try { console.info('[meet-subs] credentials taken: ' + JSON.stringify(took)); } catch (e) {} return Object.assign({}, st || {}, { took }); };
    const ws = [w].concat(Array.isArray(more) ? more.slice(0, 16) : []).map((x) => (x ? SUB.walletOk(x) : null)).filter(Boolean);
    if (w && !ws.length && !c) throw new Error('That file’s passes could not be read.');
    for (const ww of ws) {
      const got = await mergeWallet(ww), t = took.passes;
      took.passes = t ? { passes: t.passes + got.passes, dropped: t.dropped + got.dropped, added: t.added + got.added, inUse: t.inUse || got.inUse, pass: got.pass } : got;
    }
    if (ws.length) {
      passChanged();
      // Brought on purpose (a person's act, like a purchase): a new pass now in use takes this meeting.
      if (took.passes && took.passes.inUse && took.passes.added) rejoin(true);   // a meeting using a right takes the new pass; an idle one stays idle
    }
    if (!c) {
      if (ws.length) return told(readState());
      throw new Error('That file is not a GifOS subscription.');
    }
    const ok = cc;
    if (!ok) throw new Error('That file is not a GifOS subscription.');
    // Its own record (a new key of the same plan, from a restore or a re-key, joins that record and supersedes the
    // older keys); brought here on purpose, so it is the latest one held. No other record changes.
    const r = putRec(ok.subId, { tier: ok.tier, period: ok.period, state: 'held', at: Date.now() }, { seed: ok.seed, buyerKey: ok.buyerKey, libSeed: ok.libSeed, via: typeof via === 'string' ? via : 'file' });
    let st = null;
    try { st = got ? await keepAnswer(ok.subId, r, got) : await refresh(ok.subId); } catch (e) { st = stateOf(readLedger().subs[ok.subId]); }
    rejoin(true);
    took.plan = ok.subId;
    return told(st);
  }
  // THE FILE'S SIGNATURES. A plan file is a GifOS GIF with no signature of its own, but what GifOS signed inside
  // it must still verify: the license (license.json, against /gifos-pay.key, for this file's own plan) and every pass.
  // A file whose signed parts fail was changed after GifOS signed them: it is refused whole and nothing changes. A file
  // with nothing signed inside (an old Download: the plan id and its key) has nothing to check here; the payment service
  // checks its key on the first ask. Expiry is not checked: an old file still imports. -> 'ok' | 'bad' | 'unknown'
  async function fileSigned(files, c, ws) {
    const lic = fileJson(files, 'license.json');
    const hasLic = !!(c && lic && typeof lic === 'object');
    const all = [];
    for (const w of ws) for (const p of w.passes) all.push(p);
    if (!hasLic && !all.length) return 'ok';
    try { await payKey(); } catch (e) { return 'unknown'; }
    if (hasLic) {
      if (typeof lic.licenseJson !== 'string' || typeof lic.sig !== 'string' || lic.licenseJson.length > 2048) return 'bad';
      let ok = false;
      try { ok = !!(await verifyPay(fromB64(lic.sig), new TextEncoder().encode(lic.licenseJson))); } catch (e) { ok = false; }
      const o = ok ? licOf(lic.licenseJson) : null;
      if (!o || o.kind !== SUB.LICENSE_KIND || o.subId !== c.subId) return 'bad';
    }
    for (const p of all) { if (!(await SUB.verifyPass(p, verifyPay).catch(() => null))) return 'bad'; }
    return 'ok';
  }
  // What a GIF holds: a bearer file (the subscription file, or a receipt written before papers: both carry the key),
  // or a paper (a plan without its key). -> {c, w, more, paper}
  function fileCreds(files) {
    let c = SUB.credentialFromFiles(files);
    let w = SUB.walletFromFiles(files);
    const receipt = isSubReceipt(files);
    if (!c && !w && receipt) { c = SUB.credentialOk(fileJson(files, 'subscription.json')); w = SUB.walletOk(fileJson(files, 'passes.json')); }
    const more = c || w ? fileJson(files, 'passes-kept.json') : null;
    const shown = fileJson(files, 'subscription.json') || fileJson(files, 'passes.json');
    const paper = !c && !w && (receipt || isSubFile(files)) && !!shown && typeof shown === 'object' && (typeof shown.subId === 'string' || Array.isArray(shown.passes));
    return { c, w, more: Array.isArray(more) ? more : null, paper };
  }
  // The file also carries the kept wallets (passes-kept.json, read by this page only; older pages skip it).
  async function useFile(bytes) {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Plans cannot be added over Remote Control. Do this at your computer.');
    const arc = await GifOS.gif.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const got = arc ? fileCreds(arc.files) : { c: null, w: null, more: null, paper: false };
    if (got.paper) throw new Error(tx('paperNoKey', 'This file shows a plan but does not hold its key, so it cannot be used here. Copy your plan from a device that has it.'));
    if (got.c || got.w) {
      const ws = [got.w].concat(got.more ? got.more.slice(0, 16) : []).map((x) => (x ? SUB.walletOk(x) : null)).filter(Boolean);
      const sig = await fileSigned(arc.files, got.c, ws);
      if (sig === 'unknown') throw new Error(tx('fileUnchecked', 'That file cannot be checked right now (no connection to GifOS). Nothing was changed; try again.'));
      if (sig === 'bad') throw new Error(tx('fileTampered', 'That file was changed after GifOS signed it, so it was not used. Nothing was changed.'));
    }
    const st = await installCreds(got.c, got.w, 'file', got.more);
    // A plan's key came in a file: anyone with a copy of that file can use the plan (the view may offer the re-key).
    if (st && st.took && got.c) st.took.keyFile = true;
    return st;
  }
  // The JSON sealed into a move package: the credential, with libSeed so My library survives the move, and the pass wallet.
  async function movePackage() {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    const c = await credential();
    if (!c) throw new Error('No subscription on this browser.');
    const cred = Object.assign({}, c, { libSeed: c.libSeed || c.seed });
    const w = await wallet();
    const pkg = { v: 1, credential: cred };
    if (w) pkg.wallet = w;
    const kept = w ? keptWallets().filter((k) => k.seed !== w.seed && k.passes.length) : [];
    if (kept.length) pkg.wallets = kept;   // the kept keys' passes move too
    return pkg;
  }

  // ---- the payment service's key and the license ------------------------------
  let payKeyP = null;
  function payKey() {
    if (!payKeyP) payKeyP = fetch('/gifos-pay.key').then(async (r) => {
      if (!r.ok) throw new Error('no /gifos-pay.key');
      const raw = fromB64((await r.text()).trim());
      if (raw.length !== 32) throw new Error('bad /gifos-pay.key');
      return raw;
    }).catch((e) => { payKeyP = null; throw e; });
    return payKeyP;
  }
  const verifyPay = async (sig, msg) => GifOS.ed.verify(await payKey(), sig, msg);
  const verifyKey = (pubB64, sig, msg) => GifOS.ed.verify(fromB64(pubB64), sig, msg);
  async function verifiedLicense(st) {
    st = st || readState();
    if (!st.licenseJson || !st.sig) return null;
    const lic = await SUB.verifyLicense({ licenseJson: st.licenseJson, sig: st.sig }, verifyPay, nowS()).catch(() => null);
    if (!lic) return null;
    try { if (lic.buyerKey !== (await myKey()).pub) return null; } catch (e) { return null; }
    return lic;
  }
  // My library (js/gifos-library.js) reaches the files service through this: the first credential held here whose signed
  // line items carry storage, WHATEVER KIND it is (the Rights wall: a subscription or a pass), the plan in use first. The
  // library gets a capability, never the credential: {storage: true, libraryKey (non-extractable AES key from the
  // credential's seed), send(method, path, bytes, contentType) -> Response} to this site's files service only. send makes the request itself, with
  // the credential's signed document and its key over proofMessage('files\0<method>\0<path>\0<body sha256>', nonce): its
  // one message. The document (the license or pass) goes to the files service only. null: nothing here carries storage.
  const FILES_METHODS = ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'];
  // The files service the document may go to: this site's (GifOS.env.files). A local test stack (localhost, or no page)
  // with no page location may point elsewhere (gifos_files / GIFOS_FILES_URL); a page on the real site never can.
  function filesBase() {
    const host = (root.location && root.location.hostname) || '';
    const local = !root.location || /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(host);
    let o = null;
    if (local) { try { o = safeStore().getItem('gifos_files'); } catch (e) { o = null; } o = o || root.GIFOS_FILES_URL || null; }
    return String(o || siteEnv().files || '').replace(/\/$/, '');
  }
  // fetch as it was when this file loaded (a later wrapper never sees the document go out); the live one before that.
  const FETCH0 = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
  const sendFetch = (u, o) => (FETCH0 || fetch)(u, o);
  const FILES_PATH_RE = /^\/v1\/[A-Za-z0-9._~%\/-]*$/;
  async function librarySigner() {
    const cur = await credential().catch(() => null), first = cur ? cur.subId : null;
    const list = (await heldCreds(null).catch(() => [])).slice().sort((a, b) => (b.id === first) - (a.id === first));
    for (const c of list) {
      const g = SUB.grantsOk(c.grants);
      const doc = g && g.storage ? c.doc() : null;
      if (!doc) continue;
      const k = await keyOfSeed(c.seed);
      const te = new TextEncoder();
      const docB64 = b64(te.encode(JSON.stringify(doc)));
      const send = async (method, p, body, contentType) => {
        if (FILES_METHODS.indexOf(method) < 0 || typeof p !== 'string' || !FILES_PATH_RE.test(p) || p.indexOf('..') >= 0) throw new Error('not a files request');
        const base = filesBase();
        if (!base) throw new Error('My library is not offered on this site');
        const bytes = body == null ? new Uint8Array(0) : body instanceof Uint8Array ? body : te.encode(String(body));
        const at = nowS();
        const nonce = at + '.' + b64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const bodyHex = GifOS.std.hex(new Uint8Array(await SUBTLE().digest('SHA-256', bytes)));
        const ctx = 'files\x00' + method + '\x00' + p + '\x00' + bodyHex;
        const sig = b64(await GifOS.ed.sign(k.priv, te.encode(SUB.proofMessage(ctx, nonce))));
        const headers = { 'X-Gifos-License': docB64, 'X-Gifos-Nonce': nonce, 'X-Gifos-Sig': sig };
        if (contentType) headers['Content-Type'] = String(contentType);
        return sendFetch(base + p, { method, headers, body: method === 'GET' ? undefined : bytes });
      };
      return Object.freeze({ storage: true, libraryKey: await libraryKey(c.seeds[0], c.id), send });
    }
    return null;
  }
  // The library key: derived here from the credential's seed (a plan's library seed survives its moves), so the file that
  // holds the credential (and its backup) is all it takes to open My library on any browser, and nothing else can. It
  // never leaves this browser.
  let libKeyMemo = { k: null, p: null };
  function libraryKey(seed, id) {
    if (libKeyMemo.k !== seed + '|' + id) {
      libKeyMemo = { k: seed + '|' + id, p: (async () => {
        const ikm = await SUBTLE().importKey('raw', fromB64(seed), 'HKDF', false, ['deriveKey']);
        return SUBTLE().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('gifos-library'), info: new TextEncoder().encode('gifos-library-v1\x00' + id) }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      })() };
    }
    return libKeyMemo.p;
  }
  // The subscription's rights alone (its line items, else the defaults).
  async function planRights() {
    const lic = await verifiedLicense();
    return SUB.rightsOf(lic, nowS());   // no license: the defaults
  }
  // What is in effect now: the best of the subscription and a live pass, plus every add-on held beside them (its own
  // subscription: its line items add by key, e.g. agentHost).
  async function rights() {
    const base = await planRights();
    const lp = await livePass();
    const adds = await addOnRights();
    const all = [base].concat(lp ? [SUB.passRights(lp.o)] : [], adds);
    return all.length > 1 ? SUB.heldRights(all) : base;
  }
  // The verified licenses of held records other than the plan in use whose line items carry agentHost (the add-ons).
  async function addOnRights() {
    const out = [], cur = activeRec(), n = nowS();
    const l = readLedger();
    for (const r of Object.keys(l.subs).map((id) => l.subs[id])) {
      const g = recGrants(r);
      if (!r || r.state === 'pending' || !recCred(r) || !g || (g.agentHost | 0) < 1 || (cur && r.subId === cur.subId)) continue;
      const lic = liveLicense(r, n);
      if (!lic) continue;
      const ok = await SUB.verifyLicense({ licenseJson: r.licenseJson, sig: r.sig }, verifyPay, n).catch(() => null);
      if (ok) out.push(SUB.rightsOf(ok, n));
    }
    return out;
  }

  // post(path, body) -> the service's answer, or throws (e.status: its HTTP status; none: it could not be reached or did
  // not answer within FETCH_MS). A checkout (a /create) waits on PayPal and is the person's own tap: it is not bounded.
  async function post(path, body, onBusy) {
    const o = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    // the calls that reach PayPal may wait in its line: a create starts something (a payment ticket), a cancel is about a plan of our own
    const line = /\/(create|cancel)$/.test(path), cancel = /cancel$/.test(path);
    if (!line && FETCH_MS > 0 && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) o.signal = AbortSignal.timeout(FETCH_MS);
    const r = await (line ? GifOS.net.payFetch(payBase(), path, o, { own: cancel, withinMs: cancel ? TM.PAY_CANCEL_TIMEOUT_MS : 0, onBusy }) : fetch(payBase() + path, o));
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok && !(j && (j.moved || j.ended))) { const e = new Error((j && j.error) || ('The payment service answered ' + r.status + '.')); e.status = r.status; throw e; }
    return j || {};
  }
  async function subIdNow() { const c = await credential(); return c ? c.subId : readState().subId; }
  async function signed(action, extra, asId) {
    const subId = asId || (await subIdNow());
    const at = nowS();
    return Object.assign({ subId, buyerKey: (await myKey()).pub, at, sig: await signText(SUB.askMessage(action, subId, at)) }, extra || {});
  }
  // An ask signed by one record's own current key (a checkout, a plan that is not the one in use).
  const recKeys = new Map();
  function keyOfSeed(seed) {
    if (!recKeys.has(seed)) recKeys.set(seed, GifOS.ed.keysFromSeed(fromB64(seed)).then((k) => ({ priv: k.priv, pub: b64(k.pubRaw) })));
    return recKeys.get(seed);
  }
  async function signedBy(c, action) {
    const k = await keyOfSeed(c.seed);
    const at = nowS();
    return { subId: c.subId, buyerKey: k.pub, at, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.askMessage(action, c.subId, at)))) };
  }
  // Ask the payment service for a fresh license for one credential. -> {j: its answer, lic: the license, only when it
  // verifies: signed by the payment service, for this plan's id and this key}. Writes nothing.
  async function askLicense(c) {
    const ask = await signedBy(c, 'license');
    const j = await post('/gifos/sub/license', ask);
    let lic = null;
    if (j.active && j.licenseJson && j.sig) {
      lic = await SUB.verifyLicense({ licenseJson: j.licenseJson, sig: j.sig }, verifyPay, nowS()).catch(() => null);
      if (lic && (lic.subId !== c.subId || lic.buyerKey !== ask.buyerKey)) lic = null;
    }
    return { j, lic };
  }
  // The answer as the fields of its record r.
  function answerFields(r, { j, lic }) {
    const next = { status: j.status, tier: j.tier || r.tier, until: j.until || null, paidThrough: j.paidThrough || null, checkedAt: Date.now(), refused: undefined };
    if (lic) { next.licenseJson = j.licenseJson; next.sig = j.sig; next.lastLicenseJson = undefined; next.lastSig = undefined; }
    else if (!j.active) {
      // The last license is kept for My library: after a plan ends, its
      // files stay readable for the keep window, shown with that license.
      if (r.licenseJson) { next.lastLicenseJson = r.licenseJson; next.lastSig = r.sig; }
      next.licenseJson = undefined; next.sig = undefined;
    }
    return next;
  }
  // Ask for one record (the plan in use when none is named) and keep what the service says in that record. An "active"
  // answer whose license does not verify changes nothing.
  async function refresh(subId) {
    if (!subId) await credential();
    ingestLegacy();
    const id = subId || (activeRec() || {}).subId;
    const r = id ? readLedger().subs[id] : null;
    const c = r ? recCred(r) : null;
    if (!c) return null;
    let got;
    try { got = await askLicense(c); }
    catch (e) {
      // The service holds this plan under another key now (restored, or stopped on other devices, from elsewhere): a
      // fact about this record's key, shown in its row. Nothing else changes; a new key here clears it.
      if (e && e.status === 403 && /another key/.test(String(e.message || ''))) putRec(id, { refused: Date.now() });
      throw e;
    }
    return keepAnswer(id, r, got);
  }
  // Write one answer into its record. paid0: whether the plan was ever paid here before.
  async function keepAnswer(id, r, got) {
    const { j, lic } = got, paid0 = !!r.paid;
    const was = (activeRec() || {}).subId;
    putRec(id, answerFields(readLedger().subs[id] || r, got));
    if (lic) { adoptIssued(id, j.licenseJson); keepReceipt(); }
    // A plan's first license here: a plan it replaced (an upgrade, a store plan change) may have ended at the service
    // before its license runs out. Ask once about every other record still holding a license, so the choice reads
    // what the service says now, not a license it has replaced.
    if (lic && !paid0) {
      const l = readLedger(), n = nowS();
      for (const other of Object.keys(l.subs)) if (other !== id && liveLicense(l.subs[other], n)) { try { await refresh(other); } catch (e) {} }
    }
    if (lic && was !== (activeRec() || {}).subId) rejoin(true);   // a bigger plan is now the one in use
    return stateOf(readLedger().subs[id]);
  }
  // keepFresh() -> once this browser's license is fresh (fetched when missing or near its end). One check at a time: the
  // page's boot starts it, and every reader of the license (Settings, the /subscription page) awaits the same one, so
  // a returning subscriber whose license is not stored yet is never shown "no plan" while it is on its way.
  let freshP = null;
  function keepFresh() {
    if (!freshP) {
      freshP = (async () => {
        try { await checkPending(); } catch (e) {}
        const c = await credential();
        if (!c) return;
        const lic = await verifiedLicense();
        const st = readState();
        if (!lic || lic.exp - nowS() < REFRESH_BEFORE_S || st.status === 'APPROVAL_PENDING') { try { await refresh(); } catch (e) {} }
      })().finally(() => { freshP = null; });
    }
    return freshP;
  }

  // ---- bought in the app: the store's purchase sheet ---------------------------
  // The key a store subscription is (or will be) held by: the paid credential
  // this app already has (a plan change keeps its key), else a purchase
  // started earlier and not yet confirmed, else a new one.
  const STORE_PENDING = 'gifos-store-pending';
  // storeClaim(priv) -> claim(action, id, at): the key's signature on one store claim (askMessage('store-sub' | 'store-pass',
  // the store's purchase id, at)) for the store rail; it signs nothing else.
  const storeClaim = (priv) => async (action, id, at) => {
    if ((action !== 'store-sub' && action !== 'store-pass') || typeof id !== 'string' || !id || !SUB.askFresh(at, nowS())) throw new Error('not a store claim');
    return b64(await GifOS.ed.sign(priv, new TextEncoder().encode(SUB.askMessage(action, id, at))));
  };
  async function storeKey(fresh) {
    const cur = activeCred();
    const held = readJson(STORE_PENDING);
    let seedB64 = !fresh && cur ? cur.seed : held && typeof held.seed === 'string' ? held.seed : null;
    if (!seedB64) { const seed = new Uint8Array(32); crypto.getRandomValues(seed); seedB64 = b64(seed); writeJson(STORE_PENDING, { seed: seedB64 }); }
    const k = await GifOS.ed.keysFromSeed(fromB64(seedB64));
    return { seed: seedB64, buyerKey: b64(k.pubRaw), claim: storeClaim(k.priv) };
  }
  async function keepStoreSub(k, r) {
    // The store confirmed the purchase: its own record (the seed now lives there, so the scratch seed can go).
    putRec(r.subId, { tier: r.tier, period: r.period, state: 'held', at: Date.now() }, { seed: k.seed, buyerKey: k.buyerKey });
    writeJson(STORE_PENDING, null);
    noteStoreSub(r.subId, r);
    let st = null;
    try { st = await refresh(r.subId); } catch (e) { st = stateOf(readLedger().subs[r.subId]); }
    rejoin(true);
    return st;
  }
  // No money moves and no plan moves over Remote Control (js/remotectl/aware.js refuse).
  async function subscribeInApp(tier, period, say) {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    const rail = RAIL();
    const cur = activeCred();
    const k = await storeKey(false);
    // A change of plan replaces the running store subscription (the store prorates an upgrade and defers a downgrade).
    let replace;
    if (cur && SUB.isPaid(cur.tier) && cur.tier !== tier) {
      const mine = await rail.owned().catch(() => []);
      const old = mine.find((p) => p.what === 'sub' && p.token);
      if (old) replace = { token: old.token, mode: (SUB.TIERS[tier].vouches || 0) >= (SUB.TIERS[cur.tier].vouches || 0) ? 'upgrade' : 'downgrade' };
    }
    const r = await rail.pay({ what: 'sub', tier, period, buyerKey: k.buyerKey, claim: k.claim, replace });
    if (r.state === 'done' && r.subId) return keepStoreSub(k, r);
    if (r.state === 'pending') { say(tx('store.pending', rail.TEXT.notConfirmed)); return { status: 'APPROVAL_PENDING' }; }
    return readState();
  }
  function keepPass(j, o) {
    return (async () => {
      await storePass(j, o, (await wallet()) || (await ensureWallet()));
      notePassPurchase(o);
      keepReceipt();
      passWatch().catch(() => {});
      rejoin(true);   // a meeting using a right takes the new pass; an idle one stays idle (its next need uses it)
      return j;
    })();
  }
  async function passRequest() {
    const w = await ensureWallet();
    const k = await walletKey(w);
    return { what: 'pass', buyerKey: k.pub, held: w.passes, claim: storeClaim(k.priv) };
  }
  async function buyPassInApp(say) {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    const rail = RAIL();
    const req = await passRequest();
    const r = await rail.pay(req);
    if (r.state === 'pending') { say(tx('store.pending', rail.TEXT.notConfirmed)); return null; }
    if (r.state !== 'done' || !r.passJson) return null;
    const o = await SUB.verifyPass({ passJson: r.passJson, sig: r.sig }, verifyPay).catch(() => null);
    if (!o || o.buyerKey !== req.buyerKey) return null;
    return keepPass(r, o);
  }
  // Restore: what the store already holds for this person (a plan bought on
  // another phone or before a reinstall, a purchase confirmed after the app
  // closed). A plan moves to this app's key; it still works in one meeting
  // at a time.
  async function restoreInApp() {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    const rail = RAIL();
    if (!rail) return [];
    let subKey = null;
    const got = await rail.restore({
      sub: async () => { subKey = await storeKey(false); return { buyerKey: subKey.buyerKey, claim: subKey.claim }; },
      pass: async () => passRequest(),
    });
    for (const r of got) {
      if (r.state === 'done' && r.subId && subKey) await keepStoreSub(subKey, r).catch(() => {});
      if (r.state === 'done' && r.passJson) { const o = await SUB.verifyPass({ passJson: r.passJson, sig: r.sig }, verifyPay).catch(() => null); if (o) await keepPass(r, o); }
    }
    return got;
  }

  // UPGRADES (said on /subscription and in the Terms; Nathan 2026-11-22). Buying a plan while this browser holds an active
  // PayPal subscription is an upgrade or nothing: the pay Worker gives the new plan's FIRST charge a prorated credit for
  // the unused time of the old one (every later charge is the full price) and cancels the old one at PayPal once the
  // new one is on. The old key signs that consent. A store plan changes in the store; a pass is never replaced.
  // -> {upgrade} for the create request, null when nothing is held, or throws when the move is not an upgrade.
  async function upgradeAsk(tier, period) {
    const cur = activeCred();
    const lic = cur ? await verifiedLicense().catch(() => null) : null;
    const st = readState();
    if (!cur || !lic || !/^I-/.test(cur.subId) || st.status === 'CANCELLED') return null;
    if (!SUB.upgradeOk({ tier: cur.tier, period: cur.period }, { tier, period })) throw new Error(tx('subNotUpgrade', 'That is not an upgrade of your plan. A bigger plan replaces yours; to change to another, turn off auto-renew on yours first.'));
    const k = await myKey(), at = nowS();
    return { subId: cur.subId, buyerKey: k.pub, at, sig: await signText(SUB.askMessage('upgrade:' + tier + ':' + period, cur.subId, at)) };
  }
  // ---- a checkout not finished yet ------------------------------------------------
  // A PayPal checkout is a record of its own in state 'pending' from the moment it is created. It never touches the
  // plan this browser holds; it becomes a plan here only when a verified license is issued for it (refresh). Dismiss
  // hides it; nothing deletes it.
  function pendingRecs() {
    ingestLegacy();
    const l = readLedger();
    return Object.keys(l.subs).map((id) => l.subs[id]).filter((r) => r && r.state === 'pending' && !r.hidden && recCred(r)).sort((a, b) => (b.at || 0) - (a.at || 0));
  }
  // What /subscription shows about the newest one (no key). lost: pages before the ledger saved a checkout over a
  // bought plan here, and that plan has not come back (its receipt mark, or a signed purchase time, names it).
  function pendingCheckout() {
    const r = pendingRecs()[0];
    if (!r) return null;
    const l = readLedger();
    const mark = readJson(SUB_RECEIPT_KEY) || {};
    const anyPaid = Object.keys(l.subs).some((id) => everPaid(l.subs[id]));
    const legacyBought = !!(r.buy && Number.isFinite(r.buy.boughtAt));
    const lost = (typeof mark.sub === 'string' && !!mark.sub && !l.subs[mark.sub]) || (legacyBought && !anyPaid);
    return { subId: r.subId, tier: r.tier, period: r.period, at: r.at || null, status: r.status || null, lost };
  }
  // Ask about every checkout not finished yet (one with a final no from PayPal is not asked again): -> the state of
  // the first that became a plan, else of the newest.
  let pendingP = null;
  function checkPending(subId) {
    if (!pendingP) pendingP = (async () => {
      const list = pendingRecs().filter((r) => (!subId || r.subId === subId) && r.status !== 'EXPIRED' && r.status !== 'CANCELLED');
      let first = null;
      for (const r of list) {
        let st = null;
        try { st = await refresh(r.subId); } catch (e) { st = null; }
        if (st && st.licenseJson) return st;
        if (!first) first = st || stateOf(r);
      }
      return first;
    })().finally(() => { pendingP = null; });
    return pendingP;
  }
  // Dismiss: one last look first (a checkout paid meanwhile becomes the plan), then the note is hidden. The record stays.
  async function dismissPending() {
    const r = pendingRecs()[0];
    if (!r) return readState();
    let st = null; try { st = await checkPending(r.subId); } catch (e) {}
    if (st && st.licenseJson) return st;
    putRec(r.subId, { hidden: true });
    return readState();
  }
  // Continue: a fresh checkout of the same plan (PayPal's approval link of the old one may have run out; the old one
  // was never approved, so it lapses at PayPal by itself, and its record stays).
  async function continueCheckout(say) {
    const r = pendingRecs()[0];
    if (!r) return readState();
    let st = null; try { st = await checkPending(r.subId); } catch (e) {}
    if (st && st.licenseJson) return st;
    putRec(r.subId, { hidden: true });
    return subscribe(r.tier, r.period, say, { from: r.subId });
  }
  // opts.from: the unfinished checkout this one continues (its row then says it was started again, and names this one).
  async function subscribe(tier, period, say, opts) {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    if (RAIL()) return subscribeInApp(tier, period, say || (() => {}));
    const upgrade = await upgradeAsk(tier, period);   // signed by the plan in use (it stays in use until the new one is paid)
    const seed = new Uint8Array(32); crypto.getRandomValues(seed);
    const k = await GifOS.ed.keysFromSeed(seed);
    const buyerKey = b64(k.pubRaw);
    const popup = root.open('about:blank', 'gifos-sub', 'width=480,height=720');
    let j;
    try { j = await post('/gifos/sub/create', Object.assign({ tier, period, buyerKey }, upgrade ? { upgrade } : {}), () => { if (say) say(tx('payBusy', GifOS.net.PAY_BUSY_TEXT)); }); }
    catch (e) { try { popup && popup.close(); } catch (x) {} throw e; }
    const buy = { rail: 'paypal', period };
    const full = j && j.upgrade && j.upgrade.full;
    if (Number.isInteger(full) && centsPrice(full)) { buy.price = centsPrice(full); buy.currency = 'USD'; }
    putRec(j.id, Object.assign({ tier, period, state: 'pending', status: 'APPROVAL_PENDING', at: Date.now(), buy }, upgrade ? { replaces: upgrade.subId } : {}), { seed: b64(seed), buyerKey, via: 'checkout' });
    if (opts && typeof opts.from === 'string' && opts.from !== j.id && readLedger().subs[opts.from]) putRec(opts.from, { continuedAs: j.id });
    if (popup) popup.location.href = j.approveUrl; else root.open(j.approveUrl, '_blank');
    if (say) say(SUB.TEXT.pending);
    const until = Date.now() + POLL_FOR_MS;
    let last = { subId: j.id, tier, status: 'APPROVAL_PENDING' };
    while (Date.now() < until) {
      await GifOS.std.sleep(POLL_MS);
      const r = readLedger().subs[j.id];
      if (r && r.state !== 'pending') return stateOf(r);   // became a plan (another tab, the next keepFresh)
      if (r && r.hidden) return last;                       // dismissed, or replaced by Continue checkout
      let st = null; try { st = await checkPending(j.id); } catch (e) {}
      if (st && st.licenseJson && st.subId === j.id) return st;
      const now = readLedger().subs[j.id];
      if (now && now.status) last = stateOf(now);
      if (now && (now.status === 'EXPIRED' || now.status === 'CANCELLED')) return last;
    }
    return last;
  }
  // ---- the four-hour pass ------------------------------------------------------
  // $1 through PayPal for the Unlimited plan's meeting rights for four hours
  // (never capturing an open room). The passes and the seed of the key they
  // are bound to live in WALLET_KEY and in the subscription file
  // (passes.json). One key holds all of them, so a new pass stacks: the
  // payment service starts it when the latest held pass ends.
  let walletMemo = { seed: null, p: null };
  async function wallet() {
    const w = SUB.walletOk(readJson(WALLET_KEY));
    if (w) return w;
    const pw = (await fromProvidersAll()).wallet;
    if (pw) { writeJson(WALLET_KEY, pw); return pw; }
    return null;
  }
  async function walletKey(w) {
    if (walletMemo.seed !== w.seed) walletMemo = { seed: w.seed, p: GifOS.ed.keysFromSeed(fromB64(w.seed)).then((k) => ({ priv: k.priv, pub: b64(k.pubRaw) })) };
    return walletMemo.p;
  }
  async function ensureWallet() {
    const w = await wallet();
    if (w) return w;
    const seed = new Uint8Array(32); crypto.getRandomValues(seed);
    const k = await GifOS.ed.keysFromSeed(seed);
    const nw = { v: 1, kind: SUB.WALLET_KIND, seed: b64(seed), buyerKey: b64(k.pubRaw), passes: [] };
    writeJson(WALLET_KEY, nw);
    return nw;
  }
  const passOf = (p) => { try { return JSON.parse(p.passJson); } catch (e) { return null; } };
  // EVERY PASS KEY IS KEPT. A wallet holds every pass bought or brought here, under every key: a file with another
  // key never replaces the wallet in use and is never turned away. Its wallet joins the kept ones (WALLET_HISTORY_KEY:
  // only ever added to), and the wallet IN USE (WALLET_KEY) is chosen from all of them: the one holding the best live
  // pass (it gives at least everything the other gives, else the newer one), else the one in use while it still has a
  // pass to come, else one with a pass to come, else the file just brought.
  const joinPasses = (a, b) => { const seen = new Set(); return (a || []).concat(b || []).filter((p) => p && !seen.has(p.passJson) && seen.add(p.passJson)); };
  function keptRaw() { const old = readJson(WALLET_HISTORY_KEY); return Array.isArray(old) ? old.filter((x) => x && typeof x === 'object') : []; }
  const keptWallets = () => keptRaw().map((x) => SUB.walletOk(x)).filter(Boolean);
  // Keep a wallet beside the one in use: a new key is added, a key already kept gains the passes it lacks.
  function keepWallet(w, why) {
    if (!w) return;
    const list = keptRaw();
    const had = list.find((x) => x.seed === w.seed);
    if (had) { had.passes = joinPasses(Array.isArray(had.passes) ? had.passes : [], w.passes); delete had.pending; }
    else { const k = Object.assign({}, w, { replacedAt: Date.now(), why: why || 'kept' }); delete k.pending; list.push(k); }   // a checkout belongs to the wallet in use only
    writeJson(WALLET_HISTORY_KEY, list);
  }
  // A pass the payment service signed goes into the wallet of ITS key (in use or kept), never into another key's.
  // owner: the wallet whose key asked for it (it may have left use meanwhile, in this tab or another).
  async function storePass(j, o, owner) {
    const entry = { passJson: j.passJson, sig: j.sig };
    const mine = async (w) => !!w && (await seedPub(w.seed).catch(() => null)) === o.buyerKey;
    const cur = SUB.walletOk(readJson(WALLET_KEY));   // read now: it may have changed while the order was asked for
    if (cur && await mine(cur)) {
      const next = Object.assign({}, cur, { passes: cur.passes.filter((p) => { const x = passOf(p); return !x || x.order !== o.order; }).concat([entry]) }); delete next.pending;
      writeJson(WALLET_KEY, next);
      return;
    }
    let home = null;
    for (const k of keptWallets()) if (await mine(k)) { home = k; break; }
    if (!home && await mine(owner)) home = owner;
    if (home || !cur) { if (home) keepWallet(Object.assign({}, home, { passes: joinPasses(home.passes, [entry]) }), 'bought'); else writeJson(WALLET_KEY, Object.assign({}, owner, { passes: joinPasses(owner && owner.passes, [entry]) })); return; }
    writeJson(WALLET_KEY, Object.assign({}, cur, { passes: joinPasses(cur.passes, [entry]) }));   // no wallet of its key here: never dropped
  }
  const pubMemo = new Map();
  const seedPub = (seed) => { if (!pubMemo.has(seed)) pubMemo.set(seed, GifOS.ed.keysFromSeed(fromB64(seed)).then((k) => { const p = b64(k.pubRaw); pubKnown.set(seed, p); return p; })); return pubMemo.get(seed); };
  const passCheck = new Map();   // sig|passJson -> the verified pass (only a signature that checked out is remembered)
  // The well-signed passes of one wallet's own key.
  async function walletPasses(w) {
    const pub = await seedPub(w.seed).catch(() => null);
    const out = [];
    for (const p of w.passes) {
      const id = p.sig + '|' + p.passJson;
      if (!passCheck.has(id)) { const o = await SUB.verifyPass(p, verifyPay).catch(() => null); if (o) passCheck.set(id, o); }
      const o = passCheck.get(id);
      if (o && o.buyerKey === pub) out.push(o);
    }
    return out;
  }
  // The best-plan rule for passes: b beats a when b gives at least everything a gives and not the other way round;
  // when neither (or both), the newer one (paid later).
  function passBetter(b, a) {
    if (!a) return true;
    const bCov = SUB.covers(b.grants, a.grants), aCov = SUB.covers(a.grants, b.grants);
    if (bCov !== aCov) return bCov;
    return (b.paid || 0) > (a.paid || 0);
  }
  const bestOf = (list) => list.reduce((a, b) => (passBetter(b, a) ? b : a), null);
  // Choose the wallet in use from every wallet held (prefer: the seed of a file just brought). Moves nothing out:
  // the wallet leaving use is kept. Returns {w, o}: the wallet in use and its best live pass (or null).
  async function chooseWallet(prefer, tries) {
    const cur = SUB.walletOk(readJson(WALLET_KEY));
    const kept = keptWallets().filter((k) => !cur || k.seed !== cur.seed);
    const n = nowS();
    if (!kept.length) return { w: cur, o: cur ? bestOf((await walletPasses(cur)).filter((o) => SUB.passLive(o, n))) : null };
    const all = (cur ? [cur] : []).concat(kept).sort((a, b) => (a.seed < b.seed ? -1 : a.seed > b.seed ? 1 : 0));   // a fixed order: the pick never cycles
    const facts = [];
    for (const w of all) { const ps = await walletPasses(w); facts.push({ w, o: bestOf(ps.filter((o) => SUB.passLive(o, n))), ahead: ps.some((o) => o.end > n) }); }
    let pick = null;
    for (const f of facts) if (f.o && (!pick || passBetter(f.o, pick.o))) pick = f;
    const bySeed = (s) => facts.find((f) => f.w.seed === s) || null;
    if (!pick) {
      const c = cur && bySeed(cur.seed), p = prefer && bySeed(prefer);
      pick = (c && c.ahead && c) || (p && p.ahead && p) || facts.find((f) => f.ahead) || p || c || facts[0];
    }
    // A pass checkout under way belongs to the key it was started with: that wallet stays in use until it ends.
    if (cur && cur.pending && pick.w.seed !== cur.seed) pick = bySeed(cur.seed);
    if (!cur || pick.w.seed !== cur.seed) {
      // Read again after the signature checks: a purchase, a checkout or another tab may have written since.
      const again = SUB.walletOk(readJson(WALLET_KEY));
      if (JSON.stringify(again) !== JSON.stringify(cur)) return (tries || 0) < 3 ? chooseWallet(prefer, (tries || 0) + 1) : { w: again, o: null };
      if (cur) keepWallet(cur, 'not in use');
      const next = SUB.walletOk(pick.w); delete next.pending;
      writeJson(WALLET_KEY, next);
      try { console.info('[meet-subs] pass wallet in use: ' + String(pick.w.buyerKey || '').slice(0, 8) + (pick.o ? ' (' + pick.o.id + ')' : '')); } catch (e) {}
    }
    return { w: pick.w, o: pick.o };
  }
  // A file brought from another browser: with the same key its passes join these; with another key its wallet is kept
  // beside this one, and the wallet in use is chosen again. Returns what it took: {passes, added, inUse, pass}.
  async function mergeWallet(w0) {
    // Only passes signed by the payment service for this file's own key are taken (junk never fills storage or
    // pushes real passes out); a checkout under way is never taken from a file.
    try { await payKey(); } catch (e) { throw new Error('The passes in that file cannot be checked right now (no connection to GifOS). Nothing was changed; try again.'); }
    await walletPasses(w0);   // checks every signature once (passCheck)
    const pub = await seedPub(w0.seed).catch(() => null);
    const w = Object.assign({}, w0, { passes: w0.passes.filter((p) => { const o = passCheck.get(p.sig + '|' + p.passJson); return !!o && o.buyerKey === pub; }) });
    delete w.pending;
    const cur = SUB.walletOk(readJson(WALLET_KEY));
    const known = new Set([].concat(cur ? cur.passes : [], ...keptWallets().map((k) => k.passes)).map((p) => p.passJson));
    const added = w.passes.filter((p) => !known.has(p.passJson)).length;
    if (!cur || cur.seed === w.seed) {
      writeJson(WALLET_KEY, Object.assign({}, w, { passes: joinPasses(cur && cur.seed === w.seed ? cur.passes : [], w.passes), pending: (cur && cur.seed === w.seed && cur.pending) || undefined }));
    } else if (w.passes.length) keepWallet(w, 'brought');   // a key with no good pass adds nothing to keep
    const got = await chooseWallet(cur && cur.seed !== w.seed ? w.seed : null);
    return { passes: w.passes.length, dropped: w0.passes.length - w.passes.length, added, inUse: !!got.w && got.w.seed === w.seed, pass: got.o ? got.o.id : null };
  }
  // Every well-signed pass of this browser's key, by start: [{o, raw}].
  async function passes() {
    const w = await wallet();
    if (!w) return [];
    const key = (await walletKey(w)).pub;
    const out = [];
    for (const p of w.passes) {
      const o = await SUB.verifyPass(p, verifyPay).catch(() => null);
      if (o && o.buyerKey === key) out.push({ o, raw: { passJson: p.passJson, sig: p.sig } });
    }
    return out.sort((a, b) => a.o.start - b.o.start);
  }
  async function livePass() {
    if (keptRaw().length) await chooseWallet().catch(() => null);   // a kept key's pass may have begun, or the one in use ended
    const n = nowS();
    const live = (await passes()).filter((x) => SUB.passLive(x.o, n));
    return live.reduce((a, b) => (!a || passBetter(b.o, a.o) ? b : a), null);   // the best-plan rule, as the wallet in use is chosen
  }
  async function passSign(text) {
    const k = await walletKey(await wallet());
    return b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(text)));
  }
  // The pass that was live when last looked at; a change (bought, started,
  // ended) is told to the meeting page (hooks.onPass), which re-presents
  // the room's plan and its TURN vouch.
  let passSeen = '';
  function passChanged() { try { if (hooks.onPass) hooks.onPass(); } catch (e) {} }
  async function passWatch() {
    const lp = await livePass().catch(() => null);
    const k = lp ? lp.o.id + ':' + lp.o.end : '';
    if (k !== passSeen) {
      passSeen = k;
      // A pass that started or changed here is told to the meeting page (a need there uses it); a watch never joins a
      // meeting by itself (THE TICKET IS THE USE). A ticket held under another key (the wallet in use changed) is no
      // ticket of this pass: a meeting using it joins again with the pass in use.
      const otherKey = !!(lp && pmeet && pmeet.key && pmeet.key !== lp.o.buyerKey && pmeet.ticket);
      if (otherKey) passJoin(pmeet.room, { once: !!pmeet.once });
      passChanged();
      viewCall('changed');
    }
  }
  // Ask the payment service for the pass of one PayPal order. Shown: every
  // pass held, so a new one starts where they end.
  async function claimPass(order) {
    const w = await wallet();
    if (!w) return null;
    const k = await walletKey(w);
    const at = nowS();
    const r = await GifOS.net.payFetch(payBase(), '/gifos/pass/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      order, claim: w.pending === order ? w.pendingClaim : undefined, buyerKey: k.pub, at, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.askMessage('pass', order, at)))), held: w.passes,
    }) }, { own: true });
    let j = null; try { j = await r.json(); } catch (e) {}
    if (r.status === 202 || r.status === 425 || (j && j.pending)) return { pending: true, status: j && j.status };
    if (!r.ok || !j || !j.passJson) return { refused: true, status: r.status, error: j && j.error };
    const o = await SUB.verifyPass({ passJson: j.passJson, sig: j.sig }, verifyPay).catch(() => null);
    if (!o || o.buyerKey !== k.pub) return { refused: true };
    await storePass(j, o, w);
    notePassPurchase(o);
    keepReceipt();
    passWatch().catch(() => {});
    rejoin(true);   // a new pass (or one stacked on the window): a meeting using a right takes it now; an idle one at its next need
    return j;
  }
  // Buy: a PayPal order for $1, approved in PayPal's window, then claimed.
  async function buyPass(say) {
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');
    say = say || (() => {});
    if (RAIL()) return buyPassInApp(say);
    const w = await ensureWallet();
    const k = await walletKey(w);
    const popup = root.open('about:blank', 'gifos-pass', 'width=480,height=720');
    let j;
    try { j = await post('/gifos/pass/create', { buyerKey: k.pub }, () => say(tx('payBusy', GifOS.net.PAY_BUSY_TEXT))); }
    catch (e) { try { popup && popup.close(); } catch (x) {} throw e; }
    // The order is bound to w's key: w is the wallet in use while it is paid for (one that took its place meanwhile is kept).
    const now = SUB.walletOk(readJson(WALLET_KEY));
    if (now && now.seed !== w.seed) keepWallet(now, 'not in use');
    writeJson(WALLET_KEY, Object.assign({}, now && now.seed === w.seed ? now : w, { pending: j.id, pendingClaim: j.claim }));
    if (popup) popup.location.href = j.approveUrl; else root.open(j.approveUrl, '_blank');
    say(tx('passPending', 'Finish paying in the PayPal window. This updates as soon as PayPal confirms.'));
    const until = Date.now() + POLL_FOR_MS;
    while (Date.now() < until) {
      await GifOS.std.sleep(POLL_MS);
      const r = await claimPass(j.id).catch(() => null);
      if (r && r.passJson) return r;
      if (r && r.refused) return null;
    }
    return null;
  }
  // A purchase whose page closed before PayPal confirmed is claimed on the next visit.
  async function resumePending() {
    const w = await wallet();
    if (!w || !w.pending) return;
    const r = await claimPass(w.pending).catch(() => null);
    if (r && r.refused && (r.status === 403 || r.status === 404)) { const cur = await wallet(); if (cur) { delete cur.pending; writeJson(WALLET_KEY, cur); } }
  }

  async function cancel() {
    const c0 = await credential();
    if (!(await subIdNow())) return readState();
    const j = await post('/gifos/sub/cancel', await signed('cancel'));
    writeState(Object.assign({}, readState(), { status: j.status, until: j.until }));
    try { await refresh(); } catch (e) {}
    return readState();
  }

  // ---- meetings at once (the plan's `meetings`; one unless it says more) ---------
  // THE TICKET IS THE USE (Nathan 2026-12-08). A plan or pass is in use in a meeting exactly while that meeting holds a
  // current ticket from it. Entering a meeting asks for nothing (enter). The meeting page asks for a ticket only when
  // something would otherwise be refused (use): its own knock at a full door, the meeting it hosts reaching its limit,
  // a link in the meeting refused video, a host's own feature (the room's need: whoever present is refused). A ticket is renewed only while something consumes it (hooks.consumed); otherwise it lapses and the plan is
  // idle again. What a meeting already received (its size) stays with it.
  // meet: {room, tag, subId, tier, ticket:{ticketJson,sig}, exp, gen, once, joining, pending, timer, moved}
  let meet = null;
  let hooks = {};
  function stopTimer() { if (meet && meet.timer) { clearTimeout(meet.timer); meet.timer = null; } }
  function schedule(ms) { stopTimer(); if (meet) meet.timer = setTimeout(renewNow, ms); }
  // ---- this browser's memory of the meetings its rights power -------------------------------
  // The payment service knows only meeting tags (never a room's name), so the question "use it here instead?" names the
  // other meeting from this memory: tag -> {name (as the person saw it), people (last count), at, exp (its ticket's end)}.
  // Every tab of this browser shares it; a meeting powered from another browser is not in it.
  const MEM_KEY = 'gifos-sub-meetings';
  const MEM_MAX = 100;
  function noteMeeting(tag, exp) {
    if (!tag) return;
    let name = null, people = null;
    try { name = hooks.name ? String(hooks.name() || '').slice(0, 80) : null; } catch (e) {}
    try { const n = hooks.people ? Number(hooks.people()) : NaN; people = Number.isInteger(n) && n > 0 ? n : null; } catch (e) {}
    const mem = readJson(MEM_KEY) || {};
    const old = mem[tag] || {};
    mem[tag] = { name: name || old.name || null, people: people || old.people || null, at: nowS(), exp: Number.isInteger(exp) ? exp : old.exp || null };
    const keys = Object.keys(mem);
    if (keys.length > MEM_MAX) keys.sort((a, b) => (mem[a].at || 0) - (mem[b].at || 0)).slice(0, keys.length - MEM_MAX).forEach((k) => { delete mem[k]; });
    writeJson(MEM_KEY, mem);
  }
  // Meetings this plan is powering. The service returns tags; names come from this browser's memory.
  // A tag this browser has never seen has no name: the page says only that this browser has not been in it.
  async function heldMeetings() {
    const j = await post('/gifos/sub/held', await signed('held'));
    const mem = readJson(MEM_KEY) || {};
    const meetings = (Array.isArray(j.meetings) ? j.meetings : []).map((m) => {
      const k = mem[m.meeting] || {};
      return { meeting: m.meeting, gen: m.gen, at: m.at, name: k.name || null };
    });
    return { meetings, keep: j.keep };
  }
  // moveOptions(subFull, passFull) -> {places, keptPlaces, entries:[{right, meeting, name, people, at}]}: what the
  // question lists. Only rights whose signed overflow is 'ask' are listed; a right that keeps (an organization's plan)
  // never gives up another meeting, so its places only count in keptPlaces (the note "all N … are in use").
  function moveOptions(subFull, passFull) {
    const mem = readJson(MEM_KEY) || {};
    const entries = [];
    let places = 0, keptPlaces = 0;
    const add = (right, f) => {
      if (!f) return;
      if (f.overflow === 'keep') { keptPlaces += f.keep || 0; return; }
      places += f.keep || 0;
      for (const x of f.meetings || []) { const k = mem[x.meeting] || {}; entries.push({ right, meeting: x.meeting, name: k.name || null, people: k.people || null, at: x.at || k.at || null }); }
    };
    add('sub', subFull); add('pass', passFull);
    return { places, keptPlaces, entries };
  }
  const consumedNow = (m) => { try { return !!(hooks.consumed && hooks.consumed(m === pmeet ? 'pass' : 'sub')); } catch (e) { return false; } };
  function take(j, once) {
    meet.ticket = { ticketJson: j.ticketJson, sig: j.sig }; meet.exp = j.exp; meet.gen = j.gen; meet.tier = j.tier || meet.tier; meet.once = !!once; meet.moved = null;
    noteMeeting(meet.tag, j.exp);
    meet.grants = SUB.ownTicketGrants(j.ticketJson);   // what this ticket grants in this meeting (its signed line items)
    schedule((j.renewEvery || SUB.RENEW_EVERY_S) * 1000);
    try { if (hooks.onTicket) hooks.onTicket(meet.ticket); } catch (e) {}
    viewCall('changed');
  }
  // A refusal that asking again cannot change: the record is gone (404) or revoked (410). Anything else (no answer, a
  // 5xx, a rate limit, a request signed at a time the service will not take) is asked again.
  const refusedForGood = (e) => !!e && (e.status === 404 || e.status === 410);
  // The ticket ran out unrenewed: nothing consumed it. The plan is idle again; the meeting keeps what it received.
  function lapse(m) {
    if (meet !== m || !m.ticket) return;
    stopTimer();
    m.ticket = null; m.once = false;
    noteMeeting(m.tag, nowS());
    try { if (hooks.onLapse) hooks.onLapse('sub'); } catch (e) {}
    viewCall('changed');
  }
  function lose(why) {
    if (!meet) return;
    stopTimer();
    meet.ticket = null; meet.moved = why;
    try { if (hooks.onLost) hooks.onLost(why, why === 'moved' ? tx('useLost', 'Your plan is now in use in another meeting. Everyone here stays.') : null); } catch (e) {}
    viewCall('changed');
  }
  // RENEW ONLY WHILE CONSUMED: at each renewal time the page is asked whether anything here still uses the ticket (a
  // vouched video link, a capture, a host's switch). If nothing does, the ticket is left to run out (one look at its end:
  // something that started using it meanwhile renews it then; the place is still held until that end).
  async function renewNow() {
    const m = meet;
    if (!m || !m.ticket) return;
    if (!consumedNow(m)) {
      const left = (m.exp || 0) - nowS();
      if (left > 0 && !m.lastLook) { m.lastLook = true; schedule(left * 1000); return; }
      return lapse(m);
    }
    m.lastLook = false;
    try {
      const j = await post('/gifos/sub/renew', await signed('renew:' + m.tag + ':' + m.gen, { meeting: m.tag, gen: m.gen }, m.subId));
      if (meet !== m) return;
      if (j.moved) return lose('moved');
      if (j.ended || !j.active) return lose('ended');
      take(j, false);
    } catch (e) {
      // The plan is gone or revoked: it ended, asking again changes nothing. Could not reach the service: keep the
      // ticket while it lasts, ask again.
      if (meet === m) { if (refusedForGood(e)) lose('ended'); else if (nowS() >= (m.exp || 0)) lose('unreachable'); else schedule(RETRY_MS); }
    }
  }
  // enter(room, hooks): this page is in that meeting. Nothing is asked of any service: a plan is idle until a need
  // (use). hooks: {name, people, onTicket, onPass, onLost, onLapse, consumed(kind)}.
  function enterMeeting(room, h) {
    if (meet && meet.room === room) { if (h) hooks = h; return Promise.resolve(meet.ticket && nowS() < meet.exp ? meet.ticket : null); }
    leaveMeeting(!!(pmeet && pmeet.room === room));
    hooks = h || {};
    meet = { room, tag: null, subId: null, tier: null, ticket: null, exp: 0, gen: 0, once: false, timer: null, moved: null, joining: null, pending: false };
    careNoteRoom('join', room);
    return Promise.resolve(null);
  }
  // use(room, opts) -> Promise<{ticket, why}>: THE ONE ACTION. Ask the payment service for this meeting's ticket, from
  // the subscription first, else a live pass (counts stack: a pass place is never spent on a meeting the plan covers).
  // opts.once: the use is consumed at once (a room's size, an entry): the place is not held after the join.
  // opts.ask: the person may be asked (a screen, not a viewer): every place is live elsewhere -> the one question.
  // opts.force: the person chose this meeting on a screen that has no question: the oldest live place gives way.
  // Without ask or force, a live place elsewhere is never moved: why 'full', the refusal stands.
  // why: 'held' | 'full' | 'kept' | 'capped' | 'inactive' | 'none' | 'unreachable'.
  function useMeeting(room, opts) {
    opts = opts || {};
    if (!room) return Promise.resolve({ ticket: null, why: 'none' });
    if (!meet || meet.room !== room) enterMeeting(room, hooks);
    const m = meet;
    if (m.pending) return m.joining;
    const n = nowS();
    // A ticket held serves; a use consumed at once that is now needed continuously joins again, so its place is held.
    if (m.ticket && n < m.exp && !(m.once && !opts.once)) return Promise.resolve({ ticket: m.ticket, why: 'held' });
    if (pmeet && pmeet.room === room && pmeet.ticket && n < pmeet.exp && !(pmeet.once && !opts.once)) return Promise.resolve({ ticket: pmeet.ticket, why: 'held' });
    m.pending = true;
    m.joining = (async () => {
      const c = await credential().catch(() => null);
      const lp = await livePass().catch(() => null);
      if (!c && !lp) return { ticket: null, why: 'none' };
      const once = !!opts.once;
      let subFull = null, passFull = null;
      if (c) {
        const paidLic = await verifiedLicense();
        m.subId = paidLic ? paidLic.subId : c.subId;
        if (m.subId) {
          m.tag = await SUB.meetingTag(room);
          const j = await post('/gifos/sub/join', await withDevice(await signed('join:' + m.tag, { meeting: m.tag, ifFree: true, once }, m.subId), 'join:' + m.tag, m.subId));
          if (meet !== m) return { ticket: null, why: 'none' };
          if (j.active) {
            take(j, once);
            if (lp && !beatsPass(meet.grants, lp.o)) await passJoin(room, { once });   // the pass grants more here: it joins too (if it has a place)
            return { ticket: m.ticket, why: 'held' };
          }
          if (j.capped) { m.moved = 'capped'; return { ticket: null, why: 'capped' }; }
          if (j.full) subFull = j;
          else if (!lp) { m.moved = 'inactive'; return { ticket: null, why: 'inactive' }; }
        }
      }
      if (lp) {
        const pt = await passJoin(room, { once });
        if (meet !== m) return { ticket: null, why: 'none' };
        if (pt) { if (subFull) m.moved = 'full'; return { ticket: pt, why: 'held' }; }
        if (pmeet && pmeet.room === room && pmeet.moved === 'capped') return { ticket: null, why: 'capped' };
        if (pmeet && pmeet.room === room && pmeet.full) passFull = pmeet.full;
      }
      if (!subFull && !passFull) { m.moved = 'inactive'; return { ticket: null, why: 'inactive' }; }
      const o = moveOptions(subFull, passFull);
      // OVERFLOW 'keep' (an organization's plan): nothing to ask and nothing moves; a plain note.
      if (!o.entries.length) { m.moved = 'kept'; if (o.keptPlaces) viewCall('overflowNote', o.keptPlaces); return { ticket: null, why: 'kept' }; }
      let pick = null;
      const choose = opts.ask ? (hooks.choose || (viewCall('canChoose') === true ? view.askMove : null)) : null;
      if (choose) {
        pick = await choose(o).catch(() => null);
        if (meet !== m) return { ticket: null, why: 'none' };
        if (!pick || pick.keep) { m.moved = 'kept'; return { ticket: null, why: 'kept' }; }
      } else if (opts.force) pick = o.entries.slice().sort((a, b) => (a.at || 0) - (b.at || 0))[0];
      else { m.moved = 'full'; return { ticket: null, why: 'full' }; }   // never asked here (a viewer, a page with no screen): the refusal stands
      if (pick.right === 'pass') {
        const pt = await passJoin(room, { once, drop: pick.meeting });
        return pt ? { ticket: pt, why: 'held' } : { ticket: null, why: pmeet && pmeet.moved === 'capped' ? 'capped' : 'full' };
      }
      const j2 = await post('/gifos/sub/join', await withDevice(await signed('join:' + m.tag, { meeting: m.tag, drop: pick.meeting, once }, m.subId), 'join:' + m.tag, m.subId));
      if (meet !== m) return { ticket: null, why: 'none' };
      if (j2.active) { take(j2, once); return { ticket: m.ticket, why: 'held' }; }
      m.moved = j2.capped ? 'capped' : 'full';
      return { ticket: null, why: m.moved };
    })().catch((e) => (refusedForGood(e) ? { ticket: null, why: 'inactive' } : { ticket: null, why: 'unreachable' })).then((r) => { if (meet === m) { m.pending = false; viewCall('changed'); } return r; });
    return m.joining;
  }
  function leaveMeeting(keepPass) { if (meet && !keepPass) careNoteRoom('leave', meet.room); stopTimer(); meet = null; hooks = {}; botLeave(); if (!keepPass) { passStop(); pmeet = null; } }
  // A plan or pass arrived on this browser (signed up, a file opened, bought). A meeting that holds a ticket now (in use)
  // takes it with the new credential at once (the room then carries what it grants); an idle meeting stays idle: the
  // meeting page's next need, or the person's choice, uses it.
  function rejoin(upgrade) {
    if (!(meet && upgrade)) return;
    const room = meet.room, held = !!(meet.ticket || (pmeet && pmeet.room === room && pmeet.ticket));
    if (!held) { viewCall('changed'); return; }
    const once = !!(meet.ticket ? meet.once : pmeet && pmeet.once);
    stopTimer(); meet.ticket = null; meet.exp = 0;
    if (pmeet && pmeet.room === room) { passStop(); pmeet.ticket = null; pmeet.exp = 0; }
    useMeeting(room, { once });
  }
  async function currentTicket(room) {
    if (!room) return null;
    if (!meet || meet.room !== room) return null;
    if (meet.pending) await meet.joining;
    return meet && meet.ticket && nowS() < meet.exp ? meet.ticket : null;
  }

  // ---- a four-hour pass: one meeting at a time --------------------------------
  // The pass's key and passes ride in the provider GIF, so a copy is the whole
  // credential: the pass is never shown to a room, a door or the TURN Worker
  // itself. A need in a meeting (use) shows the held passes to the payment service,
  // which keeps the pass key's newest meeting and signs a pass meeting ticket
  // for it; it is renewed every RENEW_EVERY_S only while consumed, exactly as a subscription's.
  // pmeet: {room, tag, ticket:{ticketJson,sig}, exp, gen, until, once, timer, moved, joining, pending, full}
  let pmeet = null;
  function passStop() { if (pmeet && pmeet.timer) { clearTimeout(pmeet.timer); pmeet.timer = null; } }
  function passSchedule(m, ms) { if (m.timer) clearTimeout(m.timer); m.timer = setTimeout(() => passRenewNow(m), ms); }
  // THE DEVICE'S OWN KEY (CARETICKET2, 2026-12-09): one sealed (non-extractable) Ed25519 key per browser, kept in
  // IndexedDB as a CryptoKey, so its private half can never be read or carried away in a plan or pass file. A join
  // carries its public half (dev) and a signature over SUB.devMessage(the join's action, record id, time) (devSig). The
  // pay Worker keeps dev on the place, and a later join that takes over only this browser's own places is the device
  // moving room to room: it costs the eviction budget nothing (another device taking a place still spends it). Used by
  // joins only, made at the first join; with no IndexedDB or no WebCrypto Ed25519 a join simply carries no dev.
  let devKeyP = null;
  function deviceKey() {
    if (!devKeyP) devKeyP = (async () => {
      const IDB = root.indexedDB;
      if (!IDB || !GifOS.ed || !GifOS.ed.generateSealed || !SUB.devMessage) return null;
      const db = await new Promise((res, rej) => { const r = IDB.open('gifos-device', 1); r.onupgradeneeded = () => r.result.createObjectStore('keys'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const tx = (mode, f) => new Promise((res, rej) => { const t = db.transaction('keys', mode); const q = f(t.objectStore('keys')); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
      let k = await tx('readonly', (st) => st.get('pay-join'));
      if (!(k && k.priv && k.pubRaw)) {
        const g = await GifOS.ed.generateSealed();
        // add, never put: two tabs making one at once keep the first stored, and both read it back
        await tx('readwrite', (st) => st.add({ priv: g.priv, pubRaw: g.pubRaw }, 'pay-join')).catch(() => null);
        k = await tx('readonly', (st) => st.get('pay-join'));
      }
      return k && k.priv && k.pubRaw ? { priv: k.priv, pub: b64(new Uint8Array(k.pubRaw)) } : null;
    })().catch(() => null);
    return devKeyP;
  }
  // withDevice(body, action, id): a join's body with this browser's dev and devSig added (unchanged when there is none).
  async function withDevice(body, action, id) {
    const d = await deviceKey();
    if (!d) return body;
    try { return Object.assign(body, { dev: d.pub, devSig: b64(await GifOS.ed.sign(d.priv, new TextEncoder().encode(SUB.devMessage(action, id, body.at)))) }); } catch (e) { return body; }
  }
  async function passSigned(action, extra) {
    const k = await walletKey(await wallet());
    const at = nowS();
    return Object.assign({ buyerKey: k.pub, at, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.askMessage(action, k.pub, at)))) }, extra || {});
  }
  function passTake(m, j, once) {
    m.ticket = { ticketJson: j.ticketJson, sig: j.sig }; m.exp = j.exp; m.gen = j.gen; m.until = j.until || m.until; m.moved = null; m.once = !!once; m.lastLook = false;
    noteMeeting(m.tag, j.exp);
    m.grants = SUB.ownTicketGrants(j.ticketJson);   // what this pass grants in this meeting (its signed line items)
    passSchedule(m, (j.renewEvery || SUB.RENEW_EVERY_S) * 1000);
    passChanged();
  }
  function passLose(m, why) {
    if (m.timer) { clearTimeout(m.timer); m.timer = null; }
    m.ticket = null; m.moved = why;
    if (pmeet !== m) return;
    // The room's plan and the TURN vouch fall back to the subscription, or out.
    if (meet && meet.ticket) passChanged();
    else { try { if (hooks.onLost) hooks.onLost(why, why === 'moved' ? tx('useLost', 'Your plan is now in use in another meeting. Everyone here stays.') : null); } catch (e) {} }
    viewCall('changed');
  }
  function passLapse(m) {
    if (m.timer) { clearTimeout(m.timer); m.timer = null; }
    if (pmeet !== m || !m.ticket) return;
    m.ticket = null; m.once = false;
    try { if (hooks.onLapse) hooks.onLapse('pass'); } catch (e) {}
    passChanged();
    viewCall('changed');
  }
  async function passRenewNow(m) {
    if (pmeet !== m || !m.ticket) return;
    if (!consumedNow(m)) {   // RENEW ONLY WHILE CONSUMED (as renewNow)
      const left = (m.exp || 0) - nowS();
      if (left > 0 && !m.lastLook) { m.lastLook = true; passSchedule(m, left * 1000); return; }
      return passLapse(m);
    }
    m.lastLook = false;
    try {
      const j = await post('/gifos/pass/renew', await passSigned('pass-renew:' + m.tag + ':' + m.gen, { meeting: m.tag, gen: m.gen }));
      if (pmeet !== m) return;
      if (j.moved) return passLose(m, 'moved');
      if (j.revoked) { careStopped('renew'); return passLose(m, 'revoked'); }   // CARE: the organization stopped this device's pass
      if (j.ended || !j.active) {
        // The window ran out; a pass bought since may carry on (a new join).
        if (await livePass().catch(() => null)) { passJoin(m.room, { once: m.once }); return; }
        return passLose(m, 'ended');
      }
      passTake(m, j, false);
    } catch (e) {
      if (pmeet === m) {
        if (refusedForGood(e)) { if (e.status === 410) careStopped('renew'); passLose(m, e.status === 410 ? 'revoked' : 'ended'); }   // as the answer's own revoked/ended
        else if (nowS() >= (m.exp || 0)) passLose(m, 'unreachable'); else passSchedule(m, RETRY_MS);
      }
    }
  }
  // passJoin(room, {once, drop}): one ask for this meeting's pass ticket. It takes a free place (or one whose meeting is
  // not live); with every place live it answers full and changes nothing (m.full lists them), unless drop names the
  // meeting the person chose to take it from.
  function passJoin(room, o) {
    o = o || {};
    passStop();
    const m = pmeet = { room, tag: null, ticket: null, exp: 0, gen: 0, until: 0, once: false, timer: null, moved: null, joining: null, pending: true };
    m.joining = (async () => {
      if (!(await livePass())) return null;
      const w = await wallet();
      m.key = (await walletKey(w)).pub;
      m.tag = await SUB.meetingTag(room);
      const pj = await passSigned('pass-join:' + m.tag, Object.assign({ meeting: m.tag, passes: w.passes, once: !!o.once }, o.drop ? { drop: o.drop } : { ifFree: true }));
      const j = await post('/gifos/pass/join', await withDevice(pj, 'pass-join:' + m.tag, pj.buyerKey));
      if (pmeet !== m) return null;
      if (j.capped) { m.moved = 'capped'; return null; }
      if (j.full) { m.moved = 'full'; m.full = { keep: j.keep || 1, overflow: j.overflow === 'keep' ? 'keep' : 'ask', meetings: j.meetings || [] }; return null; }
      if (j.revoked) { m.moved = 'revoked'; careStopped('join'); return null; }   // CARE: no ticket for a revoked pass
      if (!j.active) { m.moved = 'inactive'; return null; }
      passTake(m, j, o.once);
      return m.ticket;
    })().catch(() => null).then((t) => { m.pending = false; return t; });
    return m.joining;
  }
  // This meeting's pass ticket, or null. Nothing is joined here: a pass is used only by a need or a choice (use);
  // join: the care proof's own need (a care pass is used whenever its device is in a meeting).
  async function currentPassTicket(room, join) {
    if (!room) return null;   // no meeting yet (the core names it from its relay session id): never open a place under a guessed string
    if (join && meet && meet.room === room && meet.pending && meet.joining) await meet.joining.catch(() => null);   // the meeting's use under way (the standing need) settles first: it may move this pass's place here
    if (!pmeet || pmeet.room !== room) { if (!join || !(await livePass().catch(() => null))) return null; passJoin(room, {}); }
    const m = pmeet;
    await m.joining;
    return m.ticket && nowS() < m.exp ? m.ticket : null;
  }

  // ---- the room's plan and the door's challenge ----------------------------
  // The admin's order that carries their plan into the room, or null.
  // A live four-hour pass rides instead of a ticket whose plan is below it
  // (none, free, $2): the best right held is the one the room reads.
  // A clear-video item rides with the credential that carries it: the room reads ONE ticket, so a pass that carries
  // clearWithoutPassword / clearStageInAdminRoom (and a subscription that does not) rides instead.
  const clearRank = (g) => { const x = g && SUB.grantsOk(g); return !x ? 0 : x.clearWithoutPassword ? 2 : x.clearStageInAdminRoom ? 1 : 0; };
  const beatsPass = (grants, pass) => !!grants && !!pass && clearRank(grants) >= clearRank(pass.grants) && (clearRank(grants) > clearRank(pass.grants) || SUB.rank(SUB.ticketRights({ grants, exp: 1 })) >= SUB.rank(SUB.passRights(Object.assign({}, pass, { end: 1 }))));   // line items against line items (equal: the subscription's ticket rides)
  // opts.xoff: this person, holding explicitBlockOff, turned the room's "Block explicit content" off: the order also
  // carries their key's signed off word (SUB.xoffNonce), which every page checks (SUB.xblkOffRight). Signed only when the
  // credential that rides carries the item, so the word never rides on a ticket that cannot back it.
  async function roomOrder(room, opts) {
    const wantOff = !!(opts && opts.xoff);
    const offOk = (t) => { try { const o = JSON.parse(t.ticketJson); const x = SUB.grantsOk(o && o.grants); return !!x && x.explicitBlockOff === true; } catch (e) { return false; } };
    const ticket = await currentTicket(room);
    const lp = ticket && meet ? await livePass().catch(() => null) : null;
    if (!(ticket && meet && beatsPass(meet.grants, lp && lp.o))) {
      const pt = await currentPassTicket(room);
      if (pt) {
        const at = Date.now();
        const o = { on: true, at, ticket: pt, proof: await passSign(SUB.proofMessage(SUB.roomContext(room), 'at:' + at)) };
        if (wantOff && offOk(pt)) o.xoff = await passSign(SUB.proofMessage(SUB.roomContext(room), SUB.xoffNonce(at)));
        return o;
      }
    }
    if (!ticket) return null;
    const at = Date.now();
    const o = { on: true, at, ticket, proof: await signText(SUB.proofMessage(SUB.roomContext(room), 'at:' + at)) };
    if (wantOff && offOk(ticket)) o.xoff = await signText(SUB.proofMessage(SUB.roomContext(room), SUB.xoffNonce(at)));
    return o;
  }
  // xblkOffHeld() -> whether this device holds explicitBlockOff now (its plan, a live pass, or a ticket of the meeting
  // it is in): the one test for turning off its own check of received video (and for the host's switch in Host settings).
  async function xblkOffHeld() {
    const has = (g) => { const x = g && SUB.grantsOk(g); return !!x && x.explicitBlockOff === true; };
    if ((meet && meet.ticket && has(meet.grants)) || (pmeet && pmeet.ticket && has(pmeet.grants))) return true;
    try { const r = await rights(); return !!(r && r.signed && has(r.grants)); } catch (e) { return false; }
  }
  // THE ROOM ACL: this browser's own meeting right for the meeting, as the
  // meeting service reads it ({ticketJson, sig}), or null. The service keeps
  // only the permissions it carries. The better of the subscription's meeting
  // ticket and a live four-hour pass's, by the same rank the room order uses.
  async function meetingRight(room) {
    const ticket = await currentTicket(room);
    const lp = ticket && meet ? await livePass().catch(() => null) : null;
    if (!(ticket && meet && beatsPass(meet.grants, lp && lp.o))) {
      const pt = await currentPassTicket(room);
      if (pt) return pt;
    }
    return ticket || null;
  }
  // The room's plan from the order the room carries: {tier, exp} or null.
  async function roomTier(order, room) {
    try { return await SUB.roomTierOf(order, room, verifyPay, verifyKey, nowS()); } catch (e) { return null; }
  }
  // A knocker answering the door's challenge, or null without a ticket here.
  async function proveAtDoor(room, nonce) {
    const ticket = await currentTicket(room);
    if (ticket && meet && meet.grants && meet.grants.admitAtFullDoor) return { ticket, proof: await signText(SUB.proofMessage(SUB.doorContext(room), nonce)) };
    // A four-hour pass in this meeting is let in as a subscriber is; a free plan is no way past a room's line.
    const pt = await currentPassTicket(room);
    if (pt) return { ticket: pt, proof: await passSign(SUB.proofMessage(SUB.doorContext(room), nonce)) };
    return null;
  }
  // The door checking a knocker's answer.
  async function checkShown(shown, room, nonce) {
    try { return !!(await SUB.doorProofOk(shown, room, nonce, verifyPay, verifyKey, nowS())); } catch (e) { return false; }
  }
  const newNonce = () => { const u = new Uint8Array(18); crypto.getRandomValues(u); return 'n' + b64(u).replace(/[+/=]/g, ''); };

  // ---- an open room's admin (capture) ------------------------------------------
  // Whoever holds a meeting right whose permissions say capture may take an
  // open room: any ticket whose line items say captureOpenRoom (the $5 and $10 presets; never $2 or the $1 pass), and any pass
  // signed with capture (the staff pass; never the $1 pass). captureVia:
  // which of this browser's rights for the meeting carries it ('sub', 'pass') or null.
  function captureVia(room) {
    const n = nowS();
    if (meet && meet.room === room && meet.ticket && n < meet.exp && meet.grants && meet.grants.captureOpenRoom) return 'sub';
    if (pmeet && pmeet.room === room && pmeet.ticket && n < pmeet.exp && pmeet.grants && pmeet.grants.captureOpenRoom) return 'pass';
    return null;
  }
  function canCapture(room) { return !!captureVia(room); }
  // A captor's ticket checked by anyone in the room: the meeting right or null.
  async function captureTicket(tk, room) {
    try { return await SUB.captureRight(tk, verifyPay, nowS(), await SUB.meetingTag(room)); } catch (e) { return null; }
  }
  // The ticket that carries this browser's capture now (renewed), or null.
  async function captureCurrent(room) {
    const via = captureVia(room);
    return via === 'sub' ? currentTicket(room) : via === 'pass' ? currentPassTicket(room) : null;
  }
  // {tk, w}: the ticket and an order signed by the ticket's key, for the meeting server.
  // peer: this page's relay peer id, signed in so the server binds the proof to the socket that sends it (Clear Stage).
  async function captureOrder(room, peer) {
    const via = captureVia(room);
    if (!via) return null;
    const tk = await captureCurrent(room); if (!tk) return null;
    const k = via === 'pass' ? await walletKey(await wallet()) : await myKey(), sp = JSON.stringify(Object.assign({ act: 'capture', ts: Date.now(), room }, peer ? { peer: String(peer) } : {}));
    return { tk, w: { sp, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(sp))), pub: k.pub } };
  }
  // The captor's signer: the pass key when ck (the room's captor key) is this browser's pass key, else the
  // subscription's. Never the key itself: {pubB64, order(o)}, where order signs ONLY a room order, the JSON object
  // {act, ts, room, by, ...} the room checks (act a lower-case order word, never 'capture'). That key also signs
  // the payment service's asks (askMessage: tagged text, never JSON), so an order can never stand in for one.
  const ORDER_ACT_RE = /^[a-z]{2,16}$/;
  async function captureKeys(ck) {
    if (typeof ck !== 'string' || !ck) return null;
    const w = await wallet().catch(() => null);
    const pk = w ? await walletKey(w).catch(() => null) : null;
    const k = pk && pk.pub === ck ? pk : await myKey().catch(() => null);
    if (!k || k.pub !== ck) return null;   // not a key held here: nothing (and no word on what is held)
    const order = async (o) => {
      // Serialized ONCE, then the bytes that will be signed are read back and checked (a toJSON or a getter cannot
      // show one object to the check and sign another).
      let sp, p;
      try { sp = JSON.stringify(o); p = JSON.parse(sp); } catch (e) { throw new Error('not a room order'); }
      if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('not a room order');
      if (typeof p.act !== 'string' || !ORDER_ACT_RE.test(p.act) || p.act === 'capture') throw new Error('not a room order');
      if (typeof p.room !== 'string' || !p.room || (p.by != null && typeof p.by !== 'string') || !Number.isFinite(p.ts)) throw new Error('not a room order');
      if (Math.abs(Date.now() - p.ts) > SUB.ASK_WINDOW_S * 1000) throw new Error('not a room order');   // signed now, never ahead
      return Object.freeze({ sp, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(sp))) });
    };
    return Object.freeze({ pubB64: k.pub, order });
  }
  async function credentialsNow() {
    const n = nowS();
    const lic = await verifiedLicense();
    const st = readState();
    const cred = await credential();
    let sub = null;
    if (lic) {
      const status = st.status === 'CANCELLED' ? 'cancelled' : st.paidThrough && st.paidThrough < n ? 'grace' : 'active';
      sub = { subId: lic.subId, tier: lic.tier, grants: lic.grants || null, period: cred && cred.period === 'yearly' ? 'yearly' : 'monthly', status, until: st.until || lic.exp, renews: status === 'active' ? st.paidThrough || null : null };
    }
    const mine = (await passes().catch(() => [])).filter((x) => x.o.end > n);
    const held = mine.map((x) => ({ id: x.o.id, start: x.o.start, end: x.o.end, live: SUB.passLive(x.o, n), never: !Number.isFinite(x.o.end), plan: x.o.plan, capture: x.o.grants.captureOpenRoom, grants: x.o.grants }));
    const base = SUB.rightsOf(lic, n);   // no license: the defaults
    // The passes run back to back: the window in effect ends with the last
    // pass of the same permissions that follows on without a gap (passChain).
    const chain = SUB.passChain(mine.map((x) => x.o), n);
    const passEnd = chain ? chain.until : 0;
    const best = chain ? SUB.heldRights([base, SUB.passRights(Object.assign({}, chain.live, { end: Number.isFinite(passEnd) ? passEnd : null }))]) : base;
    // grants: the line items in effect now (the union held), what a page decides on; tier stays the name to show.
    const now = best.pass ? { tier: best.tier, why: 'pass', until: passEnd, grants: best.grants, passGrants: chain.live.grants, passLen: Number.isFinite(chain.live.end) ? chain.live.end - chain.live.start : null } : base.signed ? { tier: base.tier, why: 'sub', until: base.until, grants: base.grants } : { tier: null, why: 'none', grants: null };
    const then = best.pass && base.signed ? base.tier : null;
    // Passes under a kept key (not the wallet in use): still held, listed, chosen again when they give more.
    const inUse = SUB.walletOk(readJson(WALLET_KEY));
    const kept = [];
    for (const w of keptWallets()) {
      if (inUse && w.seed === inUse.seed) continue;
      for (const o of await walletPasses(w).catch(() => [])) if (o.end > n) kept.push({ id: o.id, start: o.start, end: o.end, never: !Number.isFinite(o.end), plan: o.plan, grants: o.grants, kept: true });
    }
    return { sub, free: !lic, passes: held, kept, now, then };   // free: no plan, the defaults
  }
  // What the Subscription table in Settings marks as selected (no separate status line).
  function subSelection(c) {
    const pass = !!(c && c.now && c.now.why === 'pass');
    const sub = c && c.sub ? c.sub : null;
    const tier = sub && sub.tier ? sub.tier : null;
    const period = tier ? (sub.period === 'yearly' ? 'yearly' : 'monthly') : null;
    return { free: !tier && !pass, tier: tier || null, period, pass };
  }

  // ---- admin rooms: making one -------------------------------------------------
  // mayCreateAdminRoom(say) -> true: anyone may make an admin room. Without
  // a plan everyone has the defaults (up to 5 people); nothing is fetched;
  // a payment service that cannot be reached does not stop the room.
  async function mayCreateAdminRoom(say) {
    const r = await planRights();
    if (r.adminRooms) return true;
    return true;
  }

  // ---- a full door: what gets a person in, read from the rights ------------------
  // Subscriptions are signed menus of rights (Nathan 2026-11-20): which offer
  // shows is chosen from what each product GRANTS, never from its name. A pass
  // preset or a plan is offered at a full door when its rights admit there
  // (pastFull; admitAtFullDoor in the line-item words), and to a host when its
  // rights carry no people line. The words may name the product.
  const admitsAtFull = (g) => !!(g && (g.pastFull === true || g.admitAtFullDoor === true));
  const amountOf = (price) => { const v = parseFloat(String(price || '').replace(/[^0-9.]/g, '')); return Number.isFinite(v) ? v : Infinity; };
  // A plan's line items as sold (SUB.TIERS[id].grants); the people line is its roomLimit (null: no line).
  const planGrants = (id) => (SUB.TIERS[id] && SUB.TIERS[id].grants) || null;
  const planLine = (id) => { const g = planGrants(id); return g && 'roomLimit' in g ? g.roomLimit : undefined; };
  const cheapest = (list) => list.sort((a, b) => amountOf(a.price) - amountOf(b.price))[0] || null;
  // fullOffers(app) -> {pass: {preset, price, hours} | null, sub: {tier, price} | null}
  //   pass: the cheapest pass on sale whose rights admit at a full door
  //   sub:  the cheapest plan this app sells whose rights admit at a full door
  function fullOffers(app) {
    const presets = SUB.PASS_PRESETS || {};
    const passes = Object.keys(presets).filter((k) => presets[k] && presets[k].sold && admitsAtFull(presets[k].grants || presets[k].perms))
      .map((k) => { const s = typeof presets[k].seconds === 'function' ? presets[k].seconds() : presets[k].seconds; return { preset: k, price: presets[k].price, hours: Number.isFinite(s) && s > 0 ? Math.round(s / 360) / 10 : null }; });
    const subs = SUB.tiersSoldIn(app || appNow()).filter((t) => admitsAtFull(planGrants(t))).map((t) => ({ tier: t, price: SUB.TIERS[t].price }));
    return { pass: cheapest(passes), sub: cheapest(subs) };
  }
  // hostOffer(app) -> {tier, price} | null: the cheapest plan this app sells whose rights carry no people line.
  function hostOffer(app) {
    return cheapest(SUB.tiersSoldIn(app || appNow()).filter((t) => planLine(t) === null).map((t) => ({ tier: t, price: SUB.TIERS[t].price })));
  }
  // doorRight() -> true when this browser now holds a right a full door lets in
  // (a subscription or a live pass whose rights say so). Read here, no server.
  async function doorRight() {
    try { const r = await rights(); return !!(r && (r.bypassLimit === true || r.admitAtFullDoor === true)); } catch (e) { return false; }
  }
  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    keepFresh().catch(() => {});
    resumePending().catch(() => {});
    if (RAIL()) {
      // The store may hold a purchase this app has not been handed yet.
      restoreInApp().catch(() => {});
      root.addEventListener('gifosnative', (ev) => { const d = ev && ev.detail; if (d && d.type === 'store' && d.event === 'purchases-updated') restoreInApp().then(() => viewCall('changed')).catch(() => {}); });
    }
    passWatch().catch(() => {});
    setInterval(() => { passWatch().catch(() => {}); viewCall('changed'); }, POLL_MS);   // a pass starting or ending re-presents the room's plan
  }
  // Before anything reads the credential: what pages from before the ledger stored becomes records (never lost).
  try { ingestLegacy(); } catch (e) {}
  // A host with no page runs the same renewals and pass watch at once (no lobby, no dialogs). A page with a screen
  // starts them when its view says the page is ready (boot(), called by js/core/view/subs.js).
  if (NOPAGE) boot();

  // ---- CARE: the staff member this device is (js/gifos-care.js reads it here) -------------------------------------
  // A care organization mints one pass per device with the care line items (GifOS.sub careRole, staffId, staffName,
  // idleLockMin), signed by its own license key. Nothing here asks a server: the pass is checked against the site's
  // pay key, as every pass is. The device's staff identity is the newest live pass carrying a careRole, in the wallet
  // in use or a kept one. careStopped/careNoteRoom tell js/gifos-care.js (when it is loaded) what the payment service
  // said and which meeting this device joins or leaves.
  function careStopped(why) { try { if (GifOS.care && GifOS.care.stopped) GifOS.care.stopped(why); } catch (e) {} }
  function careNoteRoom(kind, room) {
    try { if (!GifOS.care || !GifOS.care.noteRoom || !room) return; SUB.meetingTag(room).then((tag) => GifOS.care.noteRoom(kind, tag)).catch(() => {}); } catch (e) {}
  }
  // careStaff() -> {role, staffId, staffName, idleLockMin, pid, key (the pass key, base64), seed (its wallet's seed), pass
  // (the pass as the organization signed it: {passJson, sig})} or null.
  async function careStaff() {
    const n = nowS();
    const ws = [SUB.walletOk(readJson(WALLET_KEY))].concat(keptWallets()).filter(Boolean);
    let best = null;
    for (const w of ws) {
      for (const o of await walletPasses(w).catch(() => [])) {
        const c = SUB.careOf(o.grants);
        if (!c || !SUB.passLive(o, n)) continue;
        if (!best || (o.paid || 0) > (best.o.paid || 0)) best = { o, c, w };
      }
    }
    if (!best) return null;
    const raw = best.w.passes.find((p) => { const x = passOf(p); return !!x && x.id === best.o.id; });
    return Object.assign({}, best.c, { pid: best.o.id, key: best.o.buyerKey, seed: best.w.seed, pass: raw ? { passJson: raw.passJson, sig: raw.sig } : null });
  }
  // careSign(h, what) -> the audit log's signature: the care pass's own key over SUB.careAuditMessage(h, what) (one entry,
  // or what 'export' the export; h a SHA-256 hex), or null. It signs nothing else.
  async function careSign(h, what) {
    if (typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h)) throw new Error('not an audit entry digest');
    const st = await careStaff();
    if (!st) return null;
    const k = await GifOS.ed.keysFromSeed(fromB64(st.seed));
    return { sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.careAuditMessage(h, what === 'export' ? 'export' : 'entry')))), key: st.key, pid: st.pid };
  }
  // careProof(room, text) -> {tk, ps}: this device's meeting right for the room (it names the staff member, signed by the
  // organization's key) and the pass key's signature over text (the link's own proof statement), or null.
  async function careProof(room, text) {
    const st = await careStaff();
    if (!st) return null;
    const tk = await currentPassTicket(room, true).catch(() => null);   // the care proof is its pass's own need
    if (!tk) return null;
    let o = null; try { o = JSON.parse(tk.ticketJson); } catch (e) { return null; }
    if (!o || o.key !== st.key || !SUB.careOf(o.grants)) return null;   // the ticket in use is not the care pass's (key: the grant ticket's holder key)
    const k = await GifOS.ed.keysFromSeed(fromB64(st.seed));
    return { tk, ps: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.careProofMessage(text)))) };
  }
  // careCheck(room, proof, text) -> the far seat's verified staff {role, staffId, staffName} or null: its meeting right
  // for THIS room, signed by the pay key, current, carrying a careRole, and its pass key's signature over text.
  async function careCheck(room, proof, text) {
    if (!proof || typeof proof.ps !== 'string' || !proof.tk) return null;
    const t = await SUB.meetingRight(proof.tk, verifyPay, nowS(), await SUB.meetingTag(room)).catch(() => null);
    const c = t && SUB.careOf(t.grants);
    if (!c || !t.buyerKey) return null;
    let ok = false;
    try { ok = !!(await verifyKey(t.buyerKey, fromB64(proof.ps), new TextEncoder().encode(SUB.careProofMessage(text)))); } catch (e) { ok = false; }
    return ok ? { role: c.role, staffId: c.staffId, staffName: c.staffName, ringTier: c.ringTier || 1 } : null;
  }
  // careWipe(pid) -> how many wallets were removed: every wallet (in use or kept) holding a care pass, or the pass pid,
  // leaves this device, with its key. Used once the organization revoked this device's pass.
  // careRef(pid) -> an opaque name of one care credential (a hash of its id).
  async function careRef(pid) {
    if (!pid) return null;
    const d = new Uint8Array(await SUBTLE().digest('SHA-256', new TextEncoder().encode('gifos-care-ref\x00' + pid)));
    return 'c' + GifOS.std.hex(d.slice(0, 12));
  }
  function careWipe(pid) {
    const isCare = (w) => (w.passes || []).some((p) => { const x = passOf(p); return !!x && (x.id === pid || !!SUB.careOf(x.grants)); });
    let n = 0;
    const cur = SUB.walletOk(readJson(WALLET_KEY));
    if (cur && isCare(cur)) { writeJson(WALLET_KEY, null); n++; }
    const kept = keptRaw();
    const left = kept.filter((w) => !isCare(w));
    if (left.length !== kept.length) { n += kept.length - left.length; writeJson(WALLET_HISTORY_KEY, left); }
    walletMemo = { seed: null, p: null }; passCheck.clear();
    if (pmeet) { passStop(); pmeet.ticket = null; pmeet.moved = 'revoked'; }
    return n;
  }
  // ---- THE HOSTED BOT: every held credential whose line items carry agentHost ------------------------------------------
  // Summoning a hosted bot is a PERMISSION, the signed line item agentHost, that any credential may grant
  // (passes-are-general). Credentials live in two places on a device (the ledger of records with their signed licenses,
  // and the pass files with their signed passes); each place is read by one adapter below into ONE shape, and the
  // summon code after the marker reads only that shape and the verified grants, never what kind of credential it is.
  // Each credential carrying agentHost takes ONE MORE meeting ticket for the meeting this page hosts, through its normal
  // join (the payment service checks it there) and renewals; that ticket is never the room's order or a door right. The
  // OS layer (js/meet-host.js) proves it to a pool box, wraps the one-time result key under the credential's device key
  // and signs result requests through the handles below: no seed leaves. A handle's subId is the credential's OWN id
  // (SUB.meetingRight's cred: what the box orders, caps and counts by).
  const WRAP_AD = 'gifos-hostbot-result-v1\x00';
  // THE CREDENTIAL STORES: c = {id, seed, seeds (device-key seeds, newest first), ctx (device-key context), grants (its
  // signed line items, or null), live, current(room) (a ticket this page already holds for the room under it, or null),
  // join(tag), renew(tag, gen)}.
  const botAsked = new Set();   // record id|room: a record without a license asked for one in this meeting
  async function recordCreds(room) {
    const l0 = readLedger(), n0 = nowS();
    // A held record with no current license here yet (just copied to this device) is asked about once per meeting, so
    // its line items are known before it is read.
    if (room) for (const id of Object.keys(l0.subs)) {
      const r = l0.subs[id];
      if (!r || r.state === 'pending' || !recCred(r) || liveLicense(r, n0) || botAsked.has(id + '|' + room)) continue;
      botAsked.add(id + '|' + room);
      try { await refresh(id); } catch (e) {}
    }
    const l = readLedger(), n = nowS();
    return Object.keys(l.subs).map((id) => l.subs[id]).filter((r) => r && r.state !== 'pending' && recCred(r)).map((r) => {
      const c = recCred(r), own = c.libSeed || c.seed;
      const old = (Array.isArray(r.keys) ? r.keys : []).map((x) => x && (x.libSeed || x.seed)).filter((x) => typeof x === 'string' && x !== own).reverse();
      return {
        id: c.subId, seed: c.seed, seeds: [own].concat(old), ctx: 'plan\x00' + c.subId, grants: recGrants(r), live: !!liveLicense(r, n),
        doc: () => (r.licenseJson && r.sig ? { licenseJson: r.licenseJson, sig: r.sig } : r.lastLicenseJson && r.lastSig ? { licenseJson: r.lastLicenseJson, sig: r.lastSig } : null),
        current: (rm) => (meet && meet.room === rm && meet.subId === c.subId ? currentTicket(rm) : Promise.resolve(null)),
        join: async (tag) => post('/gifos/sub/join', await withDevice(Object.assign(await signedBy(c, 'join:' + tag), { meeting: tag }), 'join:' + tag, c.subId)),
        renew: async (tag, gen) => post('/gifos/sub/renew', Object.assign(await signedBy(c, 'renew:' + tag + ':' + gen), { meeting: tag, gen })),
      };
    });
  }
  async function walletCreds() {
    const out = [], seen = new Set(), n = nowS();
    for (const w of [SUB.walletOk(readJson(WALLET_KEY))].concat(keptWallets())) {
      if (!w || seen.has(w.seed)) continue;
      seen.add(w.seed);
      const pub = await seedPub(w.seed).catch(() => null);
      const ask = async (action, extra) => {
        const k = await walletKey(w), at = nowS();
        return Object.assign({ buyerKey: k.pub, at, sig: b64(await GifOS.ed.sign(k.priv, new TextEncoder().encode(SUB.askMessage(action, k.pub, at)))) }, extra);
      };
      for (const o of await walletPasses(w).catch(() => [])) {
        out.push({
          id: o.id, seed: w.seed, seeds: [w.seed], ctx: 'pass\x00' + o.id, grants: o.grants, live: SUB.passLive(o, n),
          doc: () => { const p = w.passes.find((x) => { const y = passOf(x); return !!y && y.id === o.id; }); return p ? { passJson: p.passJson, sig: p.sig } : null; },
          current: (rm) => (pmeet && pmeet.room === rm && pmeet.key === pub && pmeet.ticket ? currentPassTicket(rm) : Promise.resolve(null)),
          join: async (tag) => { const b = await ask('pass-join:' + tag, { meeting: tag, passes: w.passes }); return post('/gifos/pass/join', await withDevice(b, 'pass-join:' + tag, b.buyerKey)); },
          renew: async (tag, gen) => post('/gifos/pass/renew', await ask('pass-renew:' + tag + ':' + gen, { meeting: tag, gen })),
        });
      }
    }
    return out;
  }
  // Every credential held here, from every store, in the one shape.
  async function heldCreds(room) { return (await recordCreds(room)).concat(await walletCreds().catch(() => [])); }

  // >>> HOSTED BOT SUMMON: credential-blind. Reads the one shape and the verified line items only (page-unit
  // hostbot-hosted fails if this part names a kind of credential).
  const botGrant = (grants) => { const g = SUB.grantsOk(grants); return g ? g.agentHost | 0 : 0; };
  const botMeets = new Map();   // credential id -> {id, room, c, tag, ticket, exp, gen, timer, joining}
  // handle(c, id?) -> the OS layer's handle of one credential (id: its own id as its ticket names it). The handle carries
  // no id, key or document, and signs only its own two messages:
  //   ref            an opaque name for this credential on this device (what kept jobs are filed under)
  //   agentHost      how many bots its line items allow
  //   order(boxes)   the pool boxes in this credential's order (SHA-256(id \0 box id) ascending, as the box checks)
  //   summonProof(box, summonId, at, H)  its ticket key over proofMessage('hostbot:<box>', 'summon:<id>:<at>:<H>')
  //   ask(op, job, at)                   the signed fields of a results request: {buyerKey, at, sig}, sig over
  //                                      askMessage('hostbot-results:<op>:<job>', buyerKey, at), op list|get|delete
  //   wrap(bytes) / unwrap(bytes)        AES-GCM under its device key, AAD bound to the hosted-bot result wrap only
  const HB_B64U22 = /^[A-Za-z0-9_-]{22}$/, HB_BOX_RE = /^[A-Za-z0-9_-]{1,40}$/;
  // ref: keyed by the credential's first device seed (a secret of this device), so nobody who saw its id elsewhere can
  // link the two.
  async function credRef(id, seed) {
    const k = await SUBTLE().importKey('raw', fromB64(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const h = new Uint8Array(await SUBTLE().sign('HMAC', k, new TextEncoder().encode('gifos-cred-ref\x00' + id)));
    return b64(h).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 22);
  }
  // botCid: a credential's local id -> the cid its meeting tickets name (ticket shape A: only the payment service can
  // derive it, so the page learns it from its own verified ticket). The box orders by the cid; a handle made outside a
  // meeting orders by it once known (else by the local id: only which box is asked first; kept jobs name their box).
  const botCid = new Map();
  async function credHandle(c, id) {
    const k = await keyOfSeed(c.seed);
    const A = GifOS.atRest;
    const te = new TextEncoder();
    if (id) botCid.set(c.id, id);
    const wire = id || botCid.get(c.id) || c.id;
    const devKey = (seed) => A.deviceKey(fromB64(seed), c.ctx);
    const AD = te.encode(WRAP_AD + 'hostbot');
    return Object.freeze({
      ref: await credRef(c.id, c.seeds[c.seeds.length - 1]), agentHost: botGrant(c.grants),   // the same ref in and out of a meeting (kept jobs match it)
      order: async (boxes) => {
        const xs = await Promise.all((boxes || []).map(async (bx) => ({ bx, h: hex(new Uint8Array(await SUBTLE().digest('SHA-256', te.encode(String(wire) + '\0' + bx.id)))) })));
        return xs.sort((x, y) => (x.h < y.h ? -1 : x.h > y.h ? 1 : 0)).map((x) => x.bx);
      },
      summonProof: async (box, sid, at, H) => {
        if (typeof box !== 'string' || !HB_BOX_RE.test(box) || typeof sid !== 'string' || !HB_B64U22.test(sid) || !SUB.askFresh(at, nowS()) || typeof H !== 'string' || !HB_B64U22.test(H)) throw new Error('not a summon');
        return b64(await GifOS.ed.sign(k.priv, te.encode(SUB.proofMessage('hostbot:' + box, 'summon:' + sid + ':' + at + ':' + H))));
      },
      ask: async (op, job, at) => {
        if (['list', 'get', 'delete'].indexOf(op) < 0 || !SUB.askFresh(at, nowS()) || (op === 'list' ? job : (typeof job !== 'string' || !HB_B64U22.test(job)))) throw new Error('not a results ask');
        return Object.freeze({ buyerKey: k.pub, at, sig: b64(await GifOS.ed.sign(k.priv, te.encode(SUB.askMessage('hostbot-results:' + op + ':' + (op === 'list' ? '' : job), k.pub, at)))) });
      },
      wrap: async (bytes) => {
        const dk = await devKey(c.seeds[0]);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = new Uint8Array(await SUBTLE().encrypt({ name: 'AES-GCM', iv, additionalData: AD }, dk.key, bytes));
        const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
      },
      // under any key this credential ever held here (a re-keyed credential keeps its old results readable), or null
      unwrap: async (u8) => {
        for (const seed of c.seeds) {
          try { const dk = await devKey(seed); return new Uint8Array(await SUBTLE().decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12), additionalData: AD }, dk.key, u8.slice(12))); } catch (e) {}
        }
        return null;
      },
    });
  }
  // botCreds() -> a handle per held credential carrying agentHost (results are fetched with these, in a meeting or not).
  async function botCreds() {
    const out = [];
    for (const c of await heldCreds(null)) { if (botGrant(c.grants) > 0) { try { out.push(await credHandle(c)); } catch (e) {} } }
    return out;
  }
  function botStop(m) { if (m && m.timer) { clearTimeout(m.timer); m.timer = null; } }
  function botLeave() { botMeets.forEach(botStop); botMeets.clear(); }
  function botTake(m, j) {
    m.ticket = { ticketJson: j.ticketJson, sig: j.sig }; m.exp = j.exp; m.gen = j.gen;
    botStop(m); m.timer = setTimeout(() => botRenew(m), (j.renewEvery || SUB.RENEW_EVERY_S) * 1000);
  }
  async function botRenew(m) {
    if (botMeets.get(m.id) !== m || !m.ticket) return;
    try {
      const j = await m.c.renew(m.tag, m.gen);
      if (botMeets.get(m.id) !== m) return;
      if (j.moved || j.ended || !j.active) { m.ticket = null; return; }
      botTake(m, j);
    } catch (e) {
      if (botMeets.get(m.id) !== m) return;
      if (nowS() >= (m.exp || 0)) m.ticket = null;
      botStop(m); m.timer = setTimeout(() => botRenew(m), RETRY_MS);
    }
  }
  async function botJoin(m) {
    m.tag = await SUB.meetingTag(m.room);
    const j = await m.c.join(m.tag);
    if (botMeets.get(m.id) !== m) return;
    if (j.active && j.ticketJson && j.sig) botTake(m, j);
  }
  // One credential's meeting ticket for this room: the one this page already holds under it, else its own join.
  async function botTicketOf(c, room) {
    const held = await c.current(room).catch(() => null);
    if (held) return held;
    let m = botMeets.get(c.id);
    if (m && (m.room !== room || (!m.ticket && !m.pending))) { botStop(m); m = null; }
    if (!m) {
      m = { id: c.id, room, c, tag: null, ticket: null, exp: 0, gen: 0, timer: null, pending: true };
      botMeets.set(c.id, m);
      m.joining = botJoin(m).catch(() => {}).then(() => { m.pending = false; });
    }
    await m.joining;
    return m.ticket && nowS() < m.exp ? m.ticket : null;
  }
  // botTickets(room) -> [{ticket:{ticketJson,sig}, cred}] for the meeting this page hosts: one per held credential whose
  // verified line items carry agentHost. The ticket is read by the shared rights reader (SUB.meetingRight): it must be a
  // current right for this meeting whose own grants carry agentHost, and its cred names the handle. A credential the
  // service does not answer for (lapsed, unreachable, revoked) is left out; the next call asks again.
  async function botTickets(room) {
    if (!room) return [];
    const out = [], seen = new Set(), tag = await SUB.meetingTag(room);
    for (const c of await heldCreds(room)) {
      if (!c.live || botGrant(c.grants) < 1) continue;
      const t = await botTicketOf(c, room);
      const r = t && await SUB.meetingRight(t, verifyPay, nowS(), tag).catch(() => null);
      if (!r || botGrant(r.grants) < 1 || seen.has(r.cred)) continue;
      seen.add(r.cred);
      out.push({ ticket: t, cred: await credHandle(Object.assign({}, c, { grants: r.grants }), r.cred) });
    }
    return out;
  }
  // <<< HOSTED BOT SUMMON

  // ---- files saved encrypted on this device (js/gifos-atrest.js) ------------------------------------------------
  // Every plan and pass key this browser holds gives a device key (from the plan's library seed, which survives a plan
  // move, or the pass key's seed), so a sealed file opens wherever the same subscription or pass file is. The file is
  // signed with the key the credential names (the one carrying an organization recovery key first, then the plan in
  // use, then the pass key). A well-signed pass or the current license that carries `recoveryKey` (an organization's
  // public recovery key, SUB.recoveryKeyOk) makes sealing required here and adds that key to every file. A pass counts
  // after it ends too: a care device keeps sealing.
  const ATREST_REC_RE = /^gifos-atrest-v1\x00[0-9a-f]{64}\x00\d{1,12}\x00[0-9a-f]{64}$/;
  async function atRestKeys() {
    const A = GifOS.atRest;
    if (!A) return null;
    const out = { keys: [], signer: null, recovery: [] };
    const seen = new Set();
    const addKey = async (seed, ctx) => { if (!seed || seen.has(seed)) return; seen.add(seed); out.keys.push(await A.deviceKey(fromB64(seed), ctx)); };
    let best = 0;   // which credential signs is chosen here; the ring shows only whether an organization's key is in it
    const signWith = async (seed, by, rank) => {
      if (out.signer && best >= rank) return;
      best = rank;
      const k = await GifOS.ed.keysFromSeed(fromB64(seed));
      // signs one sealed-file record only ('gifos-atrest-v1' \0 header hash \0 n \0 chain); `by` names no credential kind
      out.signer = { pub: k.pubRaw, sign: (m) => { if (!ATREST_REC_RE.test(m instanceof Uint8Array ? new TextDecoder().decode(m) : '')) return Promise.reject(new Error('not a sealed-file record')); return GifOS.ed.sign(k.priv, m); }, by: 'rights', rank: rank >= 4 ? 4 : 3 };
    };
    const subs = readLedger().subs;
    for (const id of Object.keys(subs)) {
      const ks = Array.isArray(subs[id].keys) ? subs[id].keys : [];
      for (const k of ks) if (k && typeof k.seed === 'string') await addKey(k.libSeed || k.seed, 'plan\x00' + id);
    }
    const c = await credential().catch(() => null);
    if (c) {
      await signWith(c.seed, 'plan', 3);
      const lic = await verifiedLicense().catch(() => null);
      if (lic && SUB.recoveryKeyOk(lic.recoveryKey)) { out.recovery.push(lic.recoveryKey); await signWith(c.seed, 'plan', 4); }
    }
    const ws = [SUB.walletOk(readJson(WALLET_KEY))].concat(keptWallets()).filter(Boolean);
    for (const w of ws) {
      await addKey(w.seed, 'pass');
      const ps = await walletPasses(w).catch(() => []);
      const rk = ps.map((o) => o.recoveryKey).filter((r) => SUB.recoveryKeyOk(r));
      for (const r of rk) if (out.recovery.indexOf(r) < 0) out.recovery.push(r);
      if (rk.length) await signWith(w.seed, 'pass', 4);
      else if (ps.length) await signWith(w.seed, 'pass', 2);
    }
    return out;
  }
  (GifOS.atRestSources = GifOS.atRestSources || []).push(atRestKeys);

  const api = {
    moveOptions, attachView, boot,
    // what the view reads (words and state, no cards): tx, nowS, rail, verifiedLicense, readState, wallet, b64, fromB64
    tx, nowS, rail: RAIL, verifiedLicense, readState, wallet, b64, fromB64,
    rights, planRights, refresh, keepFresh, subscribe, cancel, buyPass, claimPass, passes, livePass, credentialsNow, subSelection, mayCreateAdminRoom, fullOffers, hostOffer, doorRight,
    roomOrder, roomTier, meetingRight, proveAtDoor, checkShown, newNonce, xblkOffHeld,
    appNow, enterMeeting, useMeeting, leaveMeeting, currentTicket, canCapture, captureTicket, captureCurrent, captureOrder, captureKeys, fileBytes, downloadFile, giveFile, paperBytes, useFile, installCreds, planOffer, movePackage, heldMeetings, credential, librarySigner, restoreInApp,
    keepReceipt, subReceiptFiles,
    pendingCheckout, checkPending, dismissPending, continueCheckout, receiptSets, purchases, hidePurchase, continuePurchase,
    passMeeting: () => (pmeet ? { grants: pmeet.grants || null, room: pmeet.room, gen: pmeet.gen, exp: pmeet.exp, until: pmeet.until, moved: pmeet.moved, held: !!pmeet.ticket } : null),
    currentPassTicket, botCreds, botTickets,
    careStaff, careSign, careProof, careCheck, careWipe,
    meeting: () => (meet ? { room: meet.room, gen: meet.gen, exp: meet.exp, moved: meet.moved, held: !!meet.ticket, tier: meet.tier, grants: meet.grants || null, paid: !!(meet.ticket && meet.grants && meet.grants.admitAtFullDoor) } : null),
  };

  // ---- THE RIGHTS WALL (Nathan 2026-12-07) ------------------------------------------------------------------------
  // The purchase records (plans, passes, licenses, receipts, prices, plan names, renewal state) live in this closure.
  // `api` is everything this file does with them. The screens that show a person what they bought take it ONCE, by
  // name (GifOS.takePurchases): the Settings plan view (js/core/view/subs.js), /subscription, /auto-renew. Nothing else
  // can reach a record: the core, the meeting page, the OS and apps read GifOS.rights, which answers permissions only
  // and carries opaque proofs for servers.
  // Each screen name is taken once. The page's own view seals the handle once the page has loaded (js/core/view/subs.js;
  // the embed's view, which shows no purchases, at once), so nothing that runs later can take it.
  const PURCHASE_SCREENS = Object.freeze(['view', 'subscription', 'autoRenew']);
  const taken = new Set();
  GifOS.takePurchases = function (name) {
    if (PURCHASE_SCREENS.indexOf(name) < 0 || taken.has(name)) return null;
    taken.add(name);
    return api;
  };
  // in(room) -> null (no meeting entered) or {held, idle, once, exp, moved, can(word)}: the meeting rights this page holds for
  // that meeting now, whatever credentials they come from (can reads the union of their verified line items). exp: the latest expiry (seconds) of the live tickets counted as held, 0 when not held. idle: no
  // ticket held and none being asked for (the plan is not in use here); once: the ticket held was a use consumed at once.
  function inMeeting(room) {
    if (!meet && !pmeet) return null;
    const n = nowS(), live = (m) => !!(m && m.ticket && (room == null || m.room === room) && n < m.exp);
    const lives = [meet, pmeet].filter(live);
    const grants = lives.map((m) => SUB.grantsOk(m.grants)).filter(Boolean);
    const can = (w) => grants.some((g) => { const v = g[w]; return v === true || (typeof v === 'number' && v > 0) || (w === 'roomLimit' && v === null); });
    const held = lives.length > 0, pending = !!((meet && meet.pending) || (pmeet && pmeet.pending));
    return Object.freeze({ held, idle: !held && !pending, once: held && lives.every((m) => m.once), exp: held ? Math.max(...lives.map((m) => +m.exp || 0)) : 0, moved: held ? null : ((pmeet && pmeet.moved) || (meet && meet.moved) || null), can });
  }
  // retake(room) -> in(room): the meeting's holder takes its right back (a bot's guard: its owner's standing choice), the
  // same single action as a need on a page with no question: use with force.
  async function retake(room) {
    const r = room != null ? room : (meet && meet.room) || (pmeet && pmeet.room) || null;
    if (r == null) return inMeeting(null);
    await useMeeting(r, { force: true });
    return inMeeting(r);
  }
  // A proof for a server or the room, carrying one permission: opaque to the caller (it forwards it as it is).
  //   'room'            the room's order (this meeting's right and its key's signature over the room); o.xoff
  //   'relay'           this browser's meeting right as the relay reads it
  //   'captureOpenRoom' {tk, w}: the right that takes an open room and its order, signed for o.peer
  //   'agentHost'       [{ticket, cred}]: one per held credential carrying it (cred: an opaque handle)
  //   'storage'         the library's signer
  function proofFor(word, o) {
    o = o || {};
    if (word === 'room') return roomOrder(o.room, o);
    if (word === 'relay') return meetingRight(o.room);
    if (word === 'captureOpenRoom') return captureOrder(o.room, o.peer);
    if (word === 'agentHost') return o.room === undefined ? botCreds() : botTickets(o.room);
    if (word === 'storage') return librarySigner();
    return Promise.reject(new Error('no proof for ' + word));
  }
  // verify(order, room) -> {grants, exp, cred, xoff?} of the right an order the room carries shows (cred: opaque, for a
  // report; xoff: the order carries the holder's own signed word that the room's explicit check is off), or null.
  async function verifyOrder(order, room) {
    const t = await roomTier(order, room);
    return t ? Object.freeze(Object.assign({ grants: t.grants, exp: t.exp, cred: t.cred || null }, t.xoff === true ? { xoff: true } : {})) : null;
  }
  // offer(word, opts): this person lacks a permission; the purchase code picks what to offer and at what price.
  //   opts.buy 'plan': buy the cheapest plan sold here that grants it; 'pass': the pass. -> {ok}
  //   no opts.buy: open the plans.
  async function offer(word, opts) {
    opts = opts || {};
    if (opts.buy === 'pass') { const r = await buyPass(opts.say); return { ok: !!(r && r.passJson) }; }
    if (opts.buy === 'plan') { const t = offerPlan(word); if (!t) return { ok: false }; const r = await subscribe(t, SUB.TIERS[t].periods[0], opts.say); return { ok: !!(r && r.licenseJson) }; }
    if (api.openSubscribe) api.openSubscribe();
    return { ok: false };
  }
  // offerPlan(word) -> the cheapest plan this app sells whose line items grant the word (sales UI).
  function offerPlan(word) {
    const has = (g) => !!g && (g[word] === true || (typeof g[word] === 'number' && g[word] > 0));
    const list = SUB.tiersSoldIn(appNow()).filter((t) => has(planGrants(t))).map((t) => ({ tier: t, price: SUB.TIERS[t].price }));
    const c = cheapest(list);
    return c ? c.tier : null;
  }
  const all = async () => SUB.rightsJson(await rights());
  const face = SUB.rightsFace(all, {
    // can(word): agentHost and explicitBlockOff count every credential held here (in a meeting or not); the rest read
    // the union in effect now.
    can: async (w) => {
      if (w === 'agentHost') return (await botCreds().catch(() => [])).length > 0;
      if (w === 'explicitBlockOff') return xblkOffHeld();
      if (w === 'admitAtFullDoor') return doorRight();
      const v = (await all())[w];
      return v === true || (typeof v === 'number' && v > 0) || (w === 'roomLimit' && v === null);
    },
    on: (fn) => { if (typeof fn !== 'function') return () => {}; heard.add(fn); return () => heard.delete(fn); },
    in: inMeeting, retake,
    // standing() -> whether a credential here is used whenever its device is in a meeting (a care pass: its role and
    // standing camera are consumed for as long as the device is there), so the meeting page uses it on entering.
    standing: async () => { try { if (await careStaff()) return true; } catch (e) {} try { return (await all()).standingCamera === true; } catch (e) { return false; } },
    enter: enterMeeting, use: useMeeting, leave: leaveMeeting, start: boot,
    proofFor, verify: verifyOrder,
    hostKeys: captureKeys,
    // install(bytes) a credentials file; install({wallet}) a pass wallet handed over (the embed's pass window).
    // -> {took: {plan: whether a plan was taken, passes: how many passes were added}}: never which purchase it was.
    install: (x) => (x && x.wallet ? installCreds(null, x.wallet, x.via || 'embed').then(() => all())
      : useFile(x).then((st) => { const t = (st && st.took) || {}; return Object.freeze({ took: Object.freeze({ plan: !!t.plan, passes: t.passes ? t.passes.added | 0 : 0 }) }); })),
    offer,
    // The full door and the host's turned-away note: words the purchase view shows (it attaches them).
    door: Object.freeze({
      // full(o) -> false when no purchase view is on this page (the caller waits by itself)
      full: (o) => { if (!api.showFull) return false; api.showFull(o); return true; },
      waiting: (o) => { if (api.fullWaiting) api.fullWaiting(o); }, hide: () => { if (api.hideFull) api.hideFull(); }, useOffer: (on) => { if (api.fullUseOffer) api.fullUseOffer(!!on); }, turned: (w) => { if (api.hostTurned) api.hostTurned(w); },
    }),
    care: Object.freeze({
      // staff() -> {role, staffId, staffName, idleLockMin, ringTier, ref}: who this device is for its organization; ref names its care
      // credential opaquely (a change of ref is a new credential), never the pass itself.
      staff: async () => { const st = await careStaff(); if (!st) return null; return Object.freeze({ role: st.role, staffId: st.staffId, staffName: st.staffName, idleLockMin: st.idleLockMin, ringTier: st.ringTier || 1, ref: await careRef(st.pid) }); },
      // exportPass() -> the care pass as the organization signed it, for the organization's own audit export (js/care-audit.js).
      exportPass: async () => { const st = await careStaff(); return st && st.pass ? Object.freeze(Object.assign({}, st.pass)) : null; },
      // sign(h) / signExport(h): the audit signature on one entry digest / on the export's digest (careSign); nothing else
      sign: async (h) => { const s = await careSign(h, 'entry'); return s ? Object.freeze({ sig: s.sig, key: s.key }) : null; },
      signExport: async (h) => { const s = await careSign(h, 'export'); return s ? Object.freeze({ sig: s.sig, key: s.key }) : null; },
      proof: careProof, check: careCheck,
      // wipe() -> how many wallets left: every wallet on this device holding a care pass, with its key.
      wipe: () => careWipe(null),
    }),
  });
  // The face is the page's one answer about rights: nothing later replaces it.
  try { Object.defineProperty(GifOS, 'rights', { value: face, writable: false, configurable: true, enumerable: true }); } catch (e) { GifOS.rights = face; }
})(typeof window !== 'undefined' ? window : globalThis);
