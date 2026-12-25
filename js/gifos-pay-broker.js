/*
 * gifos-pay-broker.js — the OS side of gifos.charge(): verify, ask, move, record.
 * Layer: Core (files.json "pay").
 *
 * The app asks, the OS asks the human, the OS moves the money
 * (docs/payments.md). This file is the trusted middle: it runs ONLY on the OS
 * page (run.html), never in an app frame. What the sandbox can cause is a
 * request; everything that decides — the signature gate, the ceiling, the
 * trusted display, the rail, the record — happens here, out of its reach.
 *
 * The DECISIONS are not made here either: gifos-charge.js (eligibility,
 * validation, the sheet's contents) and gifos-purse.js (entitlements, ledger)
 * are pure and unit-tested; this file wires them to the DOM, the purse store,
 * and the two settlement rails:
 *
 *   PAYPAL  the pay Worker creates an order paying the app's SIGNING IDENTITY
 *           (derived — payments@<domain> or the signing email) and hands back
 *           an approval URL. The human finishes in PayPal's own window. Proof
 *           is an Ed25519-signed receipt from the Worker, verified here
 *           against /gifos-pay.key — the purse never takes the browser's word.
 *   X402    USDC on Base (the network is gifos-base-net.js's: Base mainnet).
 *           The broker builds the 97/3 split itself — two EIP-3009 transfers,
 *           no splitter contract; one when the signed payee is GifOS's own
 *           fee address — and hands them to the wallet adapter
 *           (GifOS.payWallet) to sign. The pay Worker settles them.
 *           Until the Base Account connection lands, no adapter is present in
 *           production and the rail says so instead of pretending.
 *
 * PayPal's mode comes from POST /rails, the call this file already makes
 * while building the sheet. GET /health reports the same string; an app
 * does not fetch it. mode "LIVE" is the only value labeled as real money.
 * Anything else, including a worker that omits mode, is shown as sandbox.
 * The chain rail's network is gifos-base-net.js's (Base mainnet as shipped).
 *
 * A PayPal order is remembered (pay.paypal:<id>, never exported) before the
 * approval window is opened. Closing that window or hiding the wait is not
 * a decline. DECLINED_BY_USER is only "No thanks" before an order exists.
 * The page keeps polling /receipt until PayPal reports a terminal status,
 * including after this sheet is gone. A verified receipt that fails the
 * OS check is kept, and the banner says the money was taken.
 *
 * Attaches to `GifOS.payBroker`.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  if (GifOS.payBroker) return;

  // ---- config ----------------------------------------------------------------
  const WORKER_KEY = 'gifos_pay_worker';           // localStorage override, for tests/self-hosters
  const DEFAULT_WORKER = siteEnv().pay;
  const POLICY_KEY = 'gifos_pay_policy';           // { "<appId>": { maxAmount: "<units>" } }
  // The per-call ceiling an app gets before anyone touches Settings. $25 in
  // USDC base units (6 decimals) — high enough for real unlocks, low enough
  // that the worst a hostile app can ASK for (a human still approves every
  // cent) is bounded. Settings can raise or lower it per app.
  // $25: the Tip app offers $25 as one of its amounts.
  const DEFAULT_MAX = '25000000';
  // GifOS's 3% (Nathan's 97/3, docs/payments.md). On PayPal the WORKER applies
  // it (platform_fees) — the client never computes fiat fees. On x402 the
  // split is built here, because the broker constructs the payment.
  // Money arithmetic goes through the shared exact-integer layer (native BigInt where it exists).
  const B = GifOS.big || require('./gifos-bignum.js');
  const FEE_BPS = B.of(300);
  // Where the x402 fee lands: GifOS's treasury, the same value as
  // gifos-base-net.js FEE_ADDRESS (EIP-55 form).
  const TREASURY = '0xBB6Ee87BBFF5F7AB6E8Fb4f38Fe6fE69B500b2d0';
  // The PayPal button's words, from i18n/<locale>/charge.json (gifos-charge.js
  // loads that catalog). PayPal's page opens on its card form, so no account is needed.
  const trPay = (key, en, p) => {
    try { const I = GifOS.i18n; if (I && I.has(key)) return I.t(key, p); } catch (e) {}
    return String(en).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? p[k] : m));
  };
  function treasuryAddress() {
    const pinned = GifOS.baseNet && GifOS.baseNet.FEE_ADDRESS;
    if (typeof pinned === 'string' && pinned.toLowerCase() !== TREASURY.toLowerCase()) {
      throw new Error('payBroker: fee address mismatch between gifos-base-net and the broker');
    }
    return pinned || TREASURY;
  }
  function onMainnet() {
    try { return !!(GifOS.baseNet && GifOS.baseNet.active().id === 'mainnet'); } catch (e) { return false; }
  }
  function chainName() {
    try { return GifOS.baseNet ? GifOS.baseNet.active().name : 'Base Sepolia'; } catch (e) { return 'Base Sepolia'; }
  }
  function usdcLeg() {
    if (GifOS.baseNet && typeof GifOS.baseNet.active === 'function') {
      const n = GifOS.baseNet.active();
      return { network: n.caip, asset: n.usdc.toLowerCase() };
    }
    const x = GifOS.x402;
    const network = x.ALLOWED.networks[0];
    return { network, asset: x.ALLOWED.assets[network][0] };
  }
  const PAYPAL_PENDING = 'PayPal payments open once PayPal approves GifOS as a platform partner';
  // PayPal's platform-partner approval for GifOS, the same value as the pay
  // Worker's PAYPAL_PARTNER. While it is pending, a third-party PayPal order
  // would carry platform_fees, which PayPal refuses, so the Worker keeps that
  // rail closed and this OS does not offer it: a third-party app is paid in
  // USDC only. An app signed by gifos.app is paid in full and keeps PayPal.
  const PAYPAL_PARTNER = 'pending';
  const isGifosSigner = (s) => !!s && s.type === 'domain' && String(s.id || '').toLowerCase() === siteEnv().signer;
  const paypalFor = (signer) => PAYPAL_PARTNER === 'approved' || isGifosSigner(signer);
  // The rails this OS will offer out of a list (the author's, or the Worker's).
  // signer is the app's signing identity ({type, id}). With no signer, PayPal
  // is not offered.
  const offeredRails = (rails, signer) => (rails || []).filter((r) => r !== 'paypal' || paypalFor(signer));

  const ls = () => root.localStorage;

  // ---- the purse, over localStorage ------------------------------------------
  // localStorage is deliberate, not a shortcut: the desktop backup GIF packs
  // IndexedDB (items/files/states) and NOTHING else, so a purse here can never
  // travel inside a shared or backed-up GIF — the redaction rule of
  // gifos-purse.js holds by construction. Keys keep the purse's own pay.*
  // prefixes so isExportable() answers correctly if an export path ever asks.
  const store = {
    get(k) { try { const v = ls().getItem(k); return v == null ? undefined : JSON.parse(v); } catch (e) { return undefined; } },
    set(k, v) { ls().setItem(k, JSON.stringify(v)); },
    del(k) { ls().removeItem(k); },
    keys() { const out = []; try { for (let i = 0; i < ls().length; i++) { const k = ls().key(i); if (/^pay\./.test(k)) out.push(k); } } catch (e) {} return out; },
  };
  const purse = () => GifOS.purse.make(store);

  function maxAmountFor(appId) {
    try {
      const p = JSON.parse(ls().getItem(POLICY_KEY) || '{}');
      const e = p && p[appId];
      if (e && /^[0-9]+$/.test(String(e.maxAmount))) return String(e.maxAmount);
    } catch (e) {}
    return DEFAULT_MAX;
  }
  function setMaxAmount(appId, units) {
    if (!/^[0-9]+$/.test(String(units))) throw new Error('ceiling must be a decimal integer string of base units');
    let p = {}; try { p = JSON.parse(ls().getItem(POLICY_KEY) || '{}') || {}; } catch (e) {}
    p[appId] = Object.assign(p[appId] || {}, { maxAmount: String(units) });
    ls().setItem(POLICY_KEY, JSON.stringify(p));
  }
  function workerBase() {
    try { const v = (ls().getItem(WORKER_KEY) || '').trim(); if (v) return v.replace(/\/+$/, ''); } catch (e) {}
    return DEFAULT_WORKER;
  }

  // ---- money display ---------------------------------------------------------
  // Base units are USDC's 6 decimals on BOTH rails ($1 = 1000000), so the app
  // API has one unit space. PayPal can only move whole cents, so that rail
  // demands amount % 10000 == 0 — refused per rail, never rounded: rounding
  // money silently is how a display and a charge come to disagree.
  const CENT = B.of(10000);
  function fmtUsd(units) {
    const n = B.of(units);
    const cents = B.div(n, CENT), sub = B.mod(n, CENT);
    const d = B.div(cents, 100), c = B.mod(cents, 100);
    let out = '$' + d + '.' + B.str(c).padStart(2, '0');
    if (B.sign(sub) !== 0) out += ' (+' + sub + ' millionths)';
    return out;
  }
  const wholeCents = (units) => B.sign(B.mod(units, CENT)) === 0;
  const MPP_MIN = B.mul(50, CENT);   // Stripe's card minimum, $0.50, in base units
  // Exact USDC, six decimals, for the transfer rail — the buyer must send
  // EXACTLY this, dust and all, so nothing here may round or trim.
  function fmtUsdcExact(units) {
    const n = B.of(units);
    return B.div(n, 1000000) + '.' + B.str(B.mod(n, 1000000)).padStart(6, '0');
  }
  // A leg's amount for the approval words: whole cents as "$0.15", a 3% of
  // an odd amount to the millionth ("$0.0303"), never rounded.
  function fmtLeg(units) {
    const n = B.of(units);
    return B.sign(B.mod(n, CENT)) === 0 ? fmtUsd(n) : '$' + fmtUsdcExact(n).replace(/0+$/, '');
  }

  // ---- the x402 split: ONE rule for the sheet's words and the transfers ------
  // The author leg pays the signed payee, the fee leg GifOS's treasury. A
  // payee that IS the fee address (GifOS's own tip jar) is paid in one leg:
  // a 3% leg from GifOS to GifOS would only ask for a second signature. The
  // pay Worker applies the same rule (x402Legs) and reads the legs BY
  // POSITION (index 0 = author, 1 = fee), so the array keeps that order.
  // The wallet is asked fee-first (signOrder), the order the Worker settles.
  function x402Split(payTo, amount) {
    const treasury = treasuryAddress();
    const fee = String(payTo).toLowerCase() === treasury.toLowerCase() ? B.ZERO : B.div(B.mul(amount, FEE_BPS), 10000);
    return { fee, rest: B.sub(amount, fee), treasury, signOrder: B.sign(fee) > 0 ? [1, 0] : [0] };
  }
  // What the person reads BEFORE the wallet opens. The payee is the sheet's
  // payingTo: the verified signing identity, never a word the app chose.
  function approvalWords(sheetData, amount) {
    const addr = sheetData && sheetData.rails && sheetData.rails.x402 && sheetData.rails.x402.address;
    if (!addr) return '';
    const sp = x402Split(addr, amount);
    const payee = String(sheetData.payingTo || '');
    return B.sign(sp.fee) > 0
      ? trPay('charge.approvals.two', 'Two approvals in your wallet: 1) {fee} GifOS fee (3%), 2) {rest} to {payee} (the creator). Your wallet will show “GifOS” as the site asking for both.', { fee: fmtLeg(sp.fee), rest: fmtLeg(sp.rest), payee })
      : trPay('charge.approvals.one', 'One approval in your wallet: {amount} to {payee}. Your wallet will show “GifOS” as the site asking.', { amount: fmtLeg(sp.rest), payee });
  }
  // The busy line while the wallet is open: which approval this is.
  function approvalStep(k, n, isFee, units, payee) {
    return isFee
      ? trPay('charge.approvals.stepFee', 'Approval {k} of {n} in your wallet: {amount} GifOS fee (3%).', { k, n, amount: fmtLeg(units) })
      : trPay('charge.approvals.stepPayee', 'Approval {k} of {n} in your wallet: {amount} to {payee}.', { k, n, amount: fmtLeg(units), payee });
  }

  // ---- the signature verdict, once per BYTES ---------------------------------
  // verify() fetches the author's published key, so it is cached for the
  // session — keyed by the SHA-256 of the bytes it judged, never by appId: an
  // appId is a string any GIF can wear, and a cache keyed on it would let an
  // unsigned copy mounted after a valid one inherit that valid verdict. A
  // charge re-verifies only what this page loaded — the bytes that are
  // RUNNING — which is exactly the thing the payee derives from.
  const verdicts = new Map();
  async function verdictFor(manifest, appBytes) {
    const bytes = appBytes instanceof Uint8Array ? appBytes : new Uint8Array(appBytes || 0);
    let key;
    try { key = GifOS.std.hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))); }
    catch (e) { key = 'len:' + bytes.length; }
    if (!verdicts.has(key)) {
      verdicts.set(key, Promise.resolve().then(() => GifOS.sign.verify(bytes)).catch((e) => ({ status: 'unverified', detail: String(e && e.message || e) })));
    }
    return verdicts.get(key);
  }

  // ---- the signature PROOF the Worker verifies ------------------------------
  // The Worker never looks the app up in the store: every request that starts
  // a payment carries this proof (the picture, the manifest, every other
  // file's hash — gifos-sign.js proofOf), and the Worker checks it against
  // the author's own key. Built once per BYTES, like the verdict above.
  const proofs = new Map();
  async function proofFor(appBytes) {
    const bytes = appBytes instanceof Uint8Array ? appBytes : new Uint8Array(appBytes || 0);
    let key;
    try { key = GifOS.std.hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))); }
    catch (e) { key = 'len:' + bytes.length; }
    if (!proofs.has(key)) {
      const p = GifOS.sign.proofOf(bytes);
      proofs.set(key, p);
      p.catch(() => proofs.delete(key));
    }
    return proofs.get(key);
  }

  // Which of the author's allowed rails the Worker can process right now
  // (provider configured, registry, onboarding, PayPal's partner approval).
  // The sheet draws only those, so nobody picks a rail that refuses them
  // after the click. mode is the worker's PayPal mode from this same
  // response. Only the exact string LIVE is live; a missing or other value
  // stays sandbox so an older worker is not labeled as real money.
  // Returns { accepted: {rail: true}, why: {rail: reason}, mode, claim }: claim is the payment service's proof that it opened
  // this purchase; the USDC payment signed on this sheet carries it, so it never waits behind new purchases.
  async function railsNow(proof, signer, onBusy) {
    let r;
    try {
      r = await GifOS.net.payFetch(workerBase(), '/rails', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proof }),
      }, { onBusy });
    } catch (e) { throw new Error('payments cannot be reached right now — check your connection and try again'); }
    let body = null; try { body = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((body && body.error) || ('payments are unavailable right now (HTTP ' + r.status + ')'));
    const accepted = {}, why = {};
    for (const rail of Object.keys((body && body.rails) || {})) {
      const s = body.rails[rail];
      if (s && s.ok === true) accepted[rail] = true; else why[rail] = (s && s.why) || 'unavailable';
    }
    // A rail this OS does not offer the signer is never accepted, whatever
    // the Worker says, and the human is told why.
    for (const rail of Object.keys(accepted)) if (offeredRails([rail], signer).length === 0) delete accepted[rail];
    if (!paypalFor(signer)) why.paypal = PAYPAL_PENDING;
    return { accepted, why, mode: body && body.mode === 'LIVE' ? 'LIVE' : 'test', claim: (body && body.claim) || '' };
  }

  // ---- receipt ↔ request binding -----------------------------------------------
  // A verified receipt still has to be THIS payment's: same amount, same app,
  // same sku, and the rail that was actually driven. (A receipt for a cheaper
  // sku at the same price must not unlock a dearer one.)
  // And the IDENTITY: the receipt must name, as the party paid, exactly the
  // verified signer the sheet showed the human (docs/payments.md "WHO WAS
  // PAID"). An appId is a string any manifest can wear; the signer is not.
  function bindReceipt(receipt, manifest, sheetData, amount, rail) {
    const skuOf = (v) => (v == null ? '' : String(v));
    if (String(receipt.amount) !== String(amount) || receipt.appId !== manifest.appId
        || skuOf(receipt.sku) !== skuOf(sheetData && sheetData.sku)
        || receipt.rail !== rail
        || typeof receipt.payeeId !== 'string' || !receipt.payeeId
        || receipt.payeeId !== (sheetData && sheetData.payingTo)
        || receipt.payeeType !== (sheetData && sheetData.payingToType)
        || !payeeFits(receipt)
        || (sheetData && sheetData.address && (rail === 'x402' || rail === 'transfer') && String(receipt.payee || '').toLowerCase() !== String(sheetData.address).toLowerCase())) {
      throw new Error('the signed receipt does not match this payment — refusing to record it');
    }
  }
  // WHERE the money went must agree with WHO the receipt says was paid. On
  // PayPal the payout is derived from the identity (THE PAYEE RULE), so a
  // receipt naming one signer and paying another's mailbox is refused —
  // whatever else about it verifies.
  function payeeFits(receipt) {
    if (receipt.rail !== 'paypal') return true;
    try { return receipt.payee === GifOS.charge.paypalPayeeOf({ verified: true, type: receipt.payeeType, id: receipt.payeeId }); }
    catch (e) { return false; }
  }
  // ONE PAYMENT, ONE PURCHASE. A transaction that already bought something
  // on this computer cannot buy a second thing.
  function txSpentOn(tx, scope, sku) {
    if (!tx) return false;
    for (const k of store.keys()) {
      if (k.indexOf('pay.ent:') !== 0) continue;
      const e = store.get(k);
      if (e && e.tx === tx && k !== 'pay.ent:' + scope + ':' + sku) return true;
    }
    return false;
  }
  // A ledger line per PAYMENT: a transaction already on the ledger (another
  // tab recorded it, a resume ran twice) is not written again.
  // The receipt's own proof facts ride along (the chain, who was paid, the
  // PayPal order), so purchases() can link each transaction to where anyone
  // can check it. Lines written before 2026-11-24 lack them.
  const PROOF_FIELDS = ['network', 'payee', 'orderId', 'feeCollected', 'legs'];
  const onLedger = (scope, entry) => purse().history(scope).some((e) => e && e.tx === entry.tx && e.rail === entry.rail);
  function recordOnce(scope, entry, receipt) {
    const p = purse();
    if (entry.tx && onLedger(scope, entry)) return false;
    const line = Object.assign({}, entry);
    for (const k of PROOF_FIELDS) if (receipt && receipt[k] != null && line[k] == null) line[k] = receipt[k];
    p.record(scope, line);
    return true;
  }
  // THE ONE WRITER of a verified payment, for every rail, on the open sheet and at a later look. The purchase first, its
  // ledger line last, both read back. Doing it again changes nothing (one line and one purchase per payment), so a record
  // of a waiting payment goes only after this returned: wherever a page stops, the next look finishes the same purchase.
  // Throws UNWRITTEN when this computer could not keep it (no room): the waiting record stays.
  // -> true when this payment was not on the ledger before.
  function writeDown(scope, entry, receipt) {
    const p = purse(), sku = entry.sku;
    if (sku && txSpentOn(entry.tx, scope, sku)) throw Object.assign(new Error('that payment already bought something else on this computer — one payment, one purchase'), { spent: true });
    const buys = !!sku && gifosMade(entry.payeeId);
    let first = false;
    try {
      if (sku && gifosMade(entry.payeeId)) p.grant(scope, sku, { tx: entry.tx, amount: entry.amount, rail: entry.rail, at: entry.at, payeeId: entry.payeeId });
      first = recordOnce(scope, entry, receipt);
    } catch (e) { throw new Error(UNWRITTEN); }
    if ((buys && !p.entitled(scope, sku)) || !onLedger(scope, entry)) throw new Error(UNWRITTEN);
    return first;
  }

  // ---- whose purchase it is ------------------------------------------------------
  // An entitlement belongs to (signing identity, appId, sku) — never to an
  // appId alone. Two apps wearing the same appId under different signers are
  // two different sellers, and neither can read, unlock or block the other's
  // purchases. The purse takes this scope where it takes an app id.
  // The identity is percent-encoded, so the scope reads back unambiguously
  // whatever a mailbox name contains: pay.ent:<identity>/<appId>:<sku>. The
  // LEDGER and the per-charge CEILING are kept under the same scope — an app
  // that wears another author's appId shares none of them.
  const entScope = (identityId, appId) => encodeURIComponent(String(identityId)) + '/' + String(appId);
  // Names an object already owns cannot name an app.
  const usableAppId = (appId) => typeof appId === 'string' && /^[\w.\-]{1,64}$/.test(appId) && !(appId in Object.prototype);
  // Who asks the Worker for a receipt names the identity that was paid; the
  // Worker signs only if it matches the tag the payment was started with.
  const whoQuery = (sheetData) => '&id=' + encodeURIComponent(sheetData.payingTo) + '&type=' + encodeURIComponent(sheetData.payingToType);

  // ---- receipt verification --------------------------------------------------
  // The Worker signs the exact JSON STRING it returns; we verify those UTF-8
  // bytes against this site's /gifos-pay.key before a cent is recorded. The
  // purse never takes a redirect's word — or this page's word — that money
  // moved. It is the PAY key, not /gifos.key: the app-provenance key never
  // enters a Worker (docs/threat-model.md § 2), so the Worker signs with a
  // key of its own, and a Worker compromise can forge receipts but not apps.
  let keyPromise = null;
  function receiptKey() {
    if (!keyPromise) keyPromise = fetch('/gifos-pay.key').then(async (r) => {
      if (!r.ok) throw new Error('no /gifos-pay.key on this site (HTTP ' + r.status + ')');
      const b64 = (await r.text()).trim().replace(/^-----BEGIN[^-]*-----/, '').replace(/-----END[^-]*-----$/, '').trim();
      const bytes = GifOS.sign._b64ToBytes(b64);
      if (bytes.length !== 32) throw new Error('/gifos-pay.key is not a 32-byte Ed25519 key');
      return bytes;
    });
    keyPromise.catch(() => { keyPromise = null; });   // a failed fetch is tried again at the next receipt
    return keyPromise;
  }
  // Two different failures: the key (or the signature code) could not be read, so nothing was checked and nothing is known
  // about the receipt (e.unchecked), and the receipt was checked and is wrong.
  async function verifyReceipt(receiptJson, sigB64) {
    let pub;
    try { [pub] = await Promise.all([receiptKey(), GifOS.ed.engine()]); }
    catch (e) { throw Object.assign(new Error('the payment receipt could not be checked yet: ' + String((e && e.message) || e)), { unchecked: true }); }
    const ok = await GifOS.ed.verify(pub, GifOS.sign._b64ToBytes(sigB64), new TextEncoder().encode(receiptJson));
    if (!ok) throw new Error('the payment receipt does not verify against this site’s key — refusing to record it');
    return JSON.parse(receiptJson);
  }

  // The signed answer of the payment service, checked and bound to what was asked for. Null: it could not be checked right
  // now, so the caller keeps waiting. Throws: it was checked and is refused.
  async function readPaper(a, manifest, sheetData, amount, rail) {
    let receipt;
    try { receipt = await verifyReceipt(a.receiptJson, a.sig); }
    catch (e) { if (e && e.unchecked) return null; throw e; }
    bindReceipt(receipt, manifest, sheetData, amount, rail);
    return { receipt, receiptJson: a.receiptJson, sig: a.sig };
  }

  // ---- the approval sheet ----------------------------------------------------
  // A WebAuthn/PayPal window says only "approve" — it never shows WHAT is
  // being paid, to whom, from which app. This modal is the trusted display
  // (docs/payments.md §Consent), and it must be answered before either rail
  // is touched. Decline is a button, not an error.
  function esc(s) { return GifOS.std.escapeHtml(s); }
  function supportHtml() {
    return (GifOS.charge && GifOS.charge.paymentSupportHtml) ? GifOS.charge.paymentSupportHtml() : '';
  }

  // The line under the amount. PayPal's mode is the worker's. USDC on this
  // sheet is still the chain gifos-charge.js pinned. A gifos.app signer is
  // paid the whole PayPal amount; a third-party PayPal order keeps 3%.
  function sheetNote(sheetData) {
    const rails = (sheetData && sheetData.rails) || {};
    const live = sheetData && sheetData.mode === 'LIVE';
    const gifos = sheetData && sheetData.payingToType === 'domain' && String(sheetData.payingTo || '').toLowerCase() === siteEnv().signer;
    const parts = [];
    if (rails.paypal && live) {
      parts.push(gifos
        ? 'PayPal charges real money. The whole PayPal amount goes to GifOS.'
        : 'PayPal charges real money. GifOS keeps 3% of a PayPal payment; the author gets the rest.');
    } else if (rails.paypal) {
      parts.push('PayPal is in sandbox. A PayPal payment here does not move real money.');
    }
    if ((rails.x402 || rails.transfer) && !onMainnet()) parts.push('USDC on this sheet is on ' + (sheetData.chain || 'a test network') + ', a test network.');
    return parts.join(' ');
  }

  function showSheet(sheetData) {
    const doc = root.document;
    if (!doc || !doc.body) return Promise.reject(new Error('no display to ask the human on — payments need a visible page'));
    return new Promise((resolve) => {
      // A second ask while one is open answers the first as declined, so its
      // bridge call is replied to instead of hanging for the tab's life.
      const old = doc.getElementById('gifos-pay-sheet');
      if (old) { try { if (old.__decline) old.__decline(); } catch (e) {} old.remove(); }
      const bg = doc.createElement('div'); bg.id = 'gifos-pay-sheet';
      bg.__decline = () => resolve({ declined: true });
      bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:70;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
      const box = doc.createElement('div'); box.className = 'dlg-box';
      box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:24rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
      // A browser without BigInt (Safari 12.1-13; the same check GifOS.big makes) cannot run the wallet SDK: there the USDC
      // action is a plain line sending the person to another device, and the SDK is never loaded.
      const walletTooOld = B.engine === 'js';
      const walletReady = !walletTooOld && !!(GifOS.payWallet && GifOS.payWallet.available());
      // Load the wallet SDK now, so the USDC click can open its popup at once.
      if (walletReady && sheetData.rails.x402 && GifOS.payWallet.warm) GifOS.payWallet.warm();
      const canPaypal = !!sheetData.rails.paypal && wholeCents(sheetData.amount);
      const canX402 = !!sheetData.rails.x402 && !walletTooOld;
      const usdcElsewhere = !!sheetData.rails.x402 && walletTooOld;
      // Stripe takes whole cents and nothing under $0.50.
      const canMpp = !!sheetData.rails.mpp && wholeCents(sheetData.amount) && B.ge(sheetData.amount, MPP_MIN);
      box.innerHTML =
        '<h3 style="margin:0 0 .35rem;font-size:1.1rem">' + esc(sheetData.app || 'This app') + ' asks you to pay</h3>' +
        '<p style="margin:0 0 .8rem;color:#b6b6cf;font-size:.9rem">' + esc(sheetData.reason) + '</p>' +
        '<div id="gp-main">' +
        '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.8rem .9rem;margin-bottom:.9rem">' +
          '<div style="display:flex;justify-content:space-between;gap:.6rem"><span style="color:#9a9ab5">Amount</span><b id="gp-amt-show">' + esc(fmtUsd(sheetData.amount)) + '</b></div>' +
          (sheetData.editable ? '<div style="margin:.5rem 0 0"><input id="gp-amt" type="number" min="0.01" step="0.01" value="' + esc((Number(B.str(B.div(sheetData.amount, 10000))) / 100).toFixed(2)) + '" style="width:100%;box-sizing:border-box;background:#14141f;border:1px solid #2a2a3f;border-radius:.4rem;color:#e8e8f4;padding:.45rem .6rem;font:inherit"><div style="color:#9a9ab5;font-size:.78rem;margin-top:.25rem">You choose the amount — this is a tip.</div></div>' : '') +
          '<div style="display:flex;justify-content:space-between;gap:.6rem;margin-top:.45rem"><span style="color:#9a9ab5">Paying</span><span><b>' + esc(sheetData.payingTo) + '</b> <span style="color:#7ddb91">✓ verified</span></span></div>' +
          (sheetData.unlocks ? '<div style="display:flex;justify-content:space-between;gap:.6rem;margin-top:.45rem"><span style="color:#9a9ab5">Unlocks</span><span>' + esc(sheetData.sku) + ' (on this computer)</span></div>' : '') +
          (sheetNote(sheetData) ? '<div style="color:#9a9ab5;font-size:.78rem;margin-top:.55rem">' + esc(sheetNote(sheetData)) + '</div>' : '') +
        '</div>' +
        '<div id="gp-buttons" style="display:flex;flex-direction:column;gap:.5rem">' +
          (canPaypal ? '<button id="gp-paypal" style="padding:.6rem 1rem;border-radius:.5rem;border:none;background:#ffc439;color:#111;cursor:pointer;font:inherit;font-weight:600">' + esc(sheetData.mode === 'LIVE' ? trPay('charge.pay.paypal', 'Pay by card or PayPal') : trPay('charge.pay.paypalSandbox', 'Pay by card or PayPal (sandbox)')) + '</button>' : '') +
          (usdcElsewhere ? '<p id="gp-usdc-old" style="margin:0;color:#b6b6cf;font-size:.88rem">' + esc(trPay('charge.pay.usdcOtherDevice', 'Pay with USDC on another device (this browser is too old for the wallet)')) + '</p>' : '') +
          (canX402 ? '<button id="gp-x402" ' + (walletReady ? '' : 'disabled ') + 'style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:' + (walletReady ? '#1652f0' : '#20203255') + ';color:' + (walletReady ? '#fff' : '#9a9ab5') + ';cursor:' + (walletReady ? 'pointer' : 'default') + ';font:inherit">Pay with USDC on Base' + (walletReady ? '' : ' (no wallet yet)') + '</button>' : '') +
          (sheetData.rails.transfer ? '<button id="gp-transfer" style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:#1d1d2c;color:#e8e8f4;cursor:pointer;font:inherit">Send USDC from any wallet (RockWallet, …)</button>' : '') +
          (sheetData.rails.fednow ? '<button id="gp-fednow" style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:#1d1d2c;color:#e8e8f4;cursor:pointer;font:inherit">Pay from your bank (FedNow)</button>' : '') +
          (canMpp ? '<button id="gp-mpp" style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:#1d1d2c;color:#e8e8f4;cursor:pointer;font:inherit">Pay with your AI agent (Stripe Link)</button>' : '') +
          '<button id="gp-decline" style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">No thanks</button>' +
        '</div>' +
        '</div>' +
        // Choosing USDC switches to this view: the amount in USDC, the wallet's
        // balance, and nothing about PayPal or cards. Back returns.
        (canX402 && walletReady ? '<div id="gp-usdc-view" style="display:none">' +
          '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.8rem .9rem;margin-bottom:.9rem">' +
            '<div style="display:flex;justify-content:space-between;gap:.6rem"><span style="color:#9a9ab5">Amount</span><b id="gp-usdc-amt"></b></div>' +
            '<div style="display:flex;justify-content:space-between;gap:.6rem;margin-top:.45rem"><span style="color:#9a9ab5">Paying</span><span><b>' + esc(sheetData.payingTo) + '</b> <span style="color:#7ddb91">✓ verified</span></span></div>' +
            '<div style="display:flex;justify-content:space-between;gap:.6rem;margin-top:.45rem"><span style="color:#9a9ab5">Your USDC</span><b id="gp-usdc-bal">…</b></div>' +
            '<div id="gp-usdc-wallet" style="display:none;justify-content:space-between;gap:.6rem;margin-top:.45rem;font-size:.82rem"><span id="gp-usdc-addr" style="color:#9a9ab5"></span><a id="gp-usdc-switch" href="#" style="color:#9db4ff">' + esc(trPay('charge.wallet.switch', 'Use a different wallet')) + '</a></div>' +
            '<div id="gp-usdc-wnote" style="display:none;color:#9a9ab5;font-size:.78rem;margin-top:.4rem"></div>' +
            '<div id="gp-usdc-approvals" style="color:#e8e8f4;font-size:.84rem;margin-top:.6rem;padding-top:.55rem;border-top:1px solid #23233a"></div>' +
            (onMainnet() ? '' : '<div style="color:#9a9ab5;font-size:.78rem;margin-top:.55rem">' + esc('USDC on ' + (sheetData.chain || 'a test network') + ', a test network.') + '</div>') +
            (GifOS.onramp && GifOS.onramp.available && GifOS.onramp.available() ? '<button id="gp-topup" type="button" style="margin-top:.6rem;padding:.4rem .8rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">Add USDC</button>' : '') +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:.5rem">' +
            '<button id="gp-usdc-pay" style="padding:.6rem 1rem;border-radius:.5rem;border:none;background:#1652f0;color:#fff;cursor:pointer;font:inherit;font-weight:600"></button>' +
            '<button id="gp-usdc-back" style="padding:.6rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">Back</button>' +
          '</div>' +
        '</div>' : '') +
        '<p id="gp-support" style="color:#9a9ab5;font-size:.78rem;margin:.7rem 0 0">' + supportHtml() + '</p>' +
        '<div id="gp-status" style="display:none;color:#b6b6cf;font-size:.9rem;margin-top:.8rem"></div>';
      bg.appendChild(box); doc.body.appendChild(bg);

      const amountNow = () => {
        if (!sheetData.editable) return B.of(sheetData.amount);
        // Parsed as a decimal STRING, never a float: 1.005 must not become
        // 100 cents by rounding, and what the human typed is what is charged.
        const m = /^\s*(\d{1,7})(?:[.,](\d{1,2}))?\s*$/.exec(String(box.querySelector('#gp-amt').value || ''));
        if (!m) return null;
        const cents = B.add(B.mul(m[1], 100), (m[2] || '').padEnd(2, '0'));
        if (B.sign(cents) <= 0) return null;
        return B.mul(cents, CENT); // whole cents, exactly
      };
      const done = (result) => { bg.remove(); resolve(result); };
      const wallet = GifOS.payWallet;
      const usdcView = box.querySelector('#gp-usdc-view'), mainView = box.querySelector('#gp-main');
      const bal = box.querySelector('#gp-usdc-bal');
      const wRow = box.querySelector('#gp-usdc-wallet'), wNote = box.querySelector('#gp-usdc-wnote');
      const showWallet = (addr) => {
        if (!wRow) return;
        box.querySelector('#gp-usdc-addr').textContent = addr ? addr.slice(0, 6) + '…' + addr.slice(-4) : '';
        wRow.style.display = addr ? 'flex' : 'none';
      };
      const showBal = (addr) => {
        showWallet(addr);
        if (!(GifOS.onramp && GifOS.onramp.readUsdcBalance)) return null;
        return GifOS.onramp.readUsdcBalance(addr).then((u) => { bal.textContent = GifOS.onramp.formatUsdc(u) + ' USDC'; }, () => { bal.textContent = 'unavailable'; });
      };
      // Not connected yet: a button, so the wallet opens inside the tap.
      const offerConnect = () => {
        showWallet(null);
        bal.innerHTML = '<button id="gp-usdc-connect" type="button" style="padding:.15rem .6rem;border-radius:.4rem;border:1px solid #2a2a3f;background:#1652f0;color:#fff;cursor:pointer;font:inherit">Connect wallet</button>';
        const cb = bal.querySelector ? bal.querySelector('#gp-usdc-connect') : null;
        if (cb) cb.onclick = () => {
          try { wallet.connectNow(); } catch (e) {}
          bal.textContent = '…';
          wallet.address().then(showBal, () => offerConnect());
        };
      };
      const sw = box.querySelector('#gp-usdc-switch');
      if (sw) sw.onclick = (ev) => {
        if (ev && ev.preventDefault) ev.preventDefault();
        bal.textContent = '…';
        Promise.resolve(wallet.disconnect()).then((r) => {
          offerConnect();
          if (wNote) { wNote.textContent = r && r.manual ? trPay('charge.wallet.extension', 'Disconnect it in your wallet extension too.') : ''; wNote.style.display = r && r.manual ? 'block' : 'none'; }
        }, () => offerConnect());
      };
      let balRead = false;
      const readBal = () => {
        if (balRead || !bal || !wallet || typeof wallet.peekAddress !== 'function') return;
        balRead = true;
        wallet.peekAddress().then((addr) => (addr ? showBal(addr) : offerConnect())).catch(() => { bal.textContent = 'unavailable'; });
      };
      const topUp = box.querySelector('#gp-topup');
      if (topUp && GifOS.onramp) topUp.onclick = () => { try { GifOS.onramp.showTopUp(); } catch (e) {} };
      const usdcLabel = (amt) => (B.sign(B.mod(amt, CENT)) === 0 ? fmtUsd(amt).slice(1) : fmtUsdcExact(amt)) + ' USDC';
      let usdcAmt = null;
      const showView = (usdc) => {
        if (usdcView) usdcView.style.display = usdc ? 'block' : 'none';
        if (mainView) mainView.style.display = usdc ? 'none' : 'block';
      };
      box.querySelector('#gp-decline').onclick = () => done({ declined: true });
      const pp = box.querySelector('#gp-paypal');
      if (pp) pp.onclick = () => {
        // no PayPal window opens over Remote Control (js/remotectl/aware.js refuse)
        if (GifOS.remoteCtl.refuse('pay')) { done({ declined: true }); return; }
        const amt = amountNow();
        if (amt == null) return;
        // The popup MUST open inside this click — a blocker eats anything later.
        const win = root.open('about:blank', 'gifos-pay', 'width=480,height=640');
        done({ rail: 'paypal', amount: amt, win });
      };
      const xb = box.querySelector('#gp-x402');
      if (xb && !xb.disabled) xb.onclick = () => {
        const amt = amountNow();
        if (amt == null || !usdcView) return;
        usdcAmt = amt;
        box.querySelector('#gp-usdc-amt').textContent = usdcLabel(amt);
        box.querySelector('#gp-usdc-pay').textContent = 'Pay ' + usdcLabel(amt);
        const ap = box.querySelector('#gp-usdc-approvals');
        if (ap) ap.textContent = approvalWords(sheetData, amt);
        showView(true);
        readBal();
      };
      const ub = box.querySelector('#gp-usdc-back');
      if (ub) ub.onclick = () => showView(false);
      const up = box.querySelector('#gp-usdc-pay');
      if (up) up.onclick = () => {
        if (usdcAmt == null) return;
        // Open the wallet inside this click (see payWallet.connectNow).
        try { if (wallet && wallet.connectNow) wallet.connectNow(); } catch (e) {}
        done({ rail: 'x402', amount: usdcAmt });
      };
      const tb = box.querySelector('#gp-transfer');
      if (tb) tb.onclick = () => {
        const amt = amountNow();
        if (amt == null) return;
        done({ rail: 'transfer', amount: amt });
      };
      const mb = box.querySelector('#gp-mpp');
      if (mb) mb.onclick = () => {
        const amt = amountNow();
        if (amt == null) return;
        if (B.lt(amt, MPP_MIN)) { const st = box.querySelector('#gp-status'); st.style.display = 'block'; st.textContent = 'An AI agent pays by card through Stripe, which takes nothing under $0.50.'; return; }
        done({ rail: 'mpp', amount: amt });
      };
      const fb = box.querySelector('#gp-fednow');
      if (fb) fb.onclick = () => {
        const amt = amountNow();
        if (amt == null) return;
        done({ rail: 'fednow', amount: amt });
      };
      bg.addEventListener('click', (e) => { if (e.target === bg) done({ declined: true }); });
    });
  }

  // A second, minimal modal for the in-flight state (the first closed when a
  // rail was chosen so its promise could resolve; this one owns the wait).
  function showBusy(msg, buttonLabel) {
    const doc = root.document;
    const old = doc.getElementById('gifos-pay-busy'); if (old) old.remove();
    const bg = doc.createElement('div'); bg.id = 'gifos-pay-busy';
    bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:70;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
    const box = doc.createElement('div'); box.className = 'dlg-box';
    box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:22rem;width:100%;padding:1.1rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
    box.innerHTML = '<p id="gpb-msg" style="margin:0">' + esc(msg) + '</p>' +
      '<p id="gpb-support" style="color:#9a9ab5;font-size:.78rem;margin:.6rem 0 0">' + supportHtml() + '</p>' +
      '<div style="text-align:right;margin-top:.8rem"><button id="gpb-cancel" style="padding:.4rem 1rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">' + esc(buttonLabel || 'Cancel') + '</button></div>';
    bg.appendChild(box); doc.body.appendChild(bg);
    let cancelled = false;
    box.querySelector('#gpb-cancel').onclick = () => { cancelled = true; };
    return {
      say(m) { const el = box.querySelector('#gpb-msg'); if (el) el.textContent = m; },
      cancelled: () => cancelled,
      close() { bg.remove(); },
    };
  }

  const sleep = (ms) => GifOS.std.sleep(ms);

  // ---- the PayPal rail -------------------------------------------------------
  // What the human may be told. DECLINED_BY_USER is not in this list: that
  // name means the person pressed No thanks before any PayPal order existed.
  const PAYPAL_UNCONFIRMED = 'GifOS has not confirmed this PayPal payment yet. If PayPal shows a charge, it was paid. Do not pay again. This computer will keep checking.';
  const X402_UNCONFIRMED = 'GifOS could not confirm this payment yet. If your wallet shows that it went through, do not pay again. This computer will keep checking.';
  const X402_STOPPED = 'GifOS stopped checking a USDC payment from this computer. If your wallet shows that it went through, do not pay again until you have asked support.';
  const X402_HALF = 'Only a small part of a USDC payment went through (the fee), and it can no longer be finished. That money is owed back to you. Please write to support.';
  const PAY_FINISHING_BUSY = 'Many people are paying right now. We keep trying to finish this payment.';
  const UNWRITTEN = 'The payment went through, but this computer has no room to write it down. Do not pay again. Make some room, then open this app again.';
  const NO_ROOM = 'This computer has no room to remember a payment, so none was started. Nothing was paid. Make some room and try again.';
  const PAYPAL_UNFILED = 'PayPal took the money. This computer refused to file the receipt. Do not pay again.';
  const PAYPAL_NOT_CHARGED = 'PayPal closed this checkout without charging.';
  const PAYPAL_STOPPED = 'GifOS stopped checking a PayPal checkout from this computer. If PayPal shows a charge, it was paid. Do not pay again until you have checked.';
  const PAYPAL_WENT_THROUGH = 'This PayPal payment went through.';
  const PAYPAL_KEY = 'pay.paypal:';
  const PAYPAL_KEEP_MS = 6 * 60 * 60 * 1000;
  // The notice a person closed: its sentence and the checkouts behind it.
  // The same notice stays closed; a new fact about a checkout shows again.
  const NOTICE_CLOSED_KEY = 'pay.notice.closed';
  const PAYPAL_POLL_MS = 2000;
  // Order ids whose sheet is still inside payWithPaypal. Resume skips them
  // so it does not file the same receipt the open call is about to return.
  const paypalLive = new Set();
  let paypalTimer = null;

  let x402Note = '', x402About = [];   // what is still to be said about a USDC payment, whenever PayPal has nothing to say
  function paypalBanner(text, about) {
    if (!text && x402Note) { text = x402Note; about = x402About; }
    const doc = root.document;
    if (!doc || !doc.body) return;
    let el = doc.getElementById('gifos-pay-banner');
    const sig = text ? text + '|' + (about || []).slice().sort().join(',') : '';
    if (text && store.get(NOTICE_CLOSED_KEY) === sig) text = '';
    if (!text) {
      if (el) el.remove();
      const gone = doc.getElementById('gifos-pay-support');
      if (gone) gone.remove();
      return;
    }
    if (!el) {
      el = doc.createElement('div');
      el.id = 'gifos-pay-banner';
      el.setAttribute('role', 'status');
      el.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:80;background:#1a1a12;color:#f3e7c2;border-top:1px solid #6b5a2a;padding:.75rem 1rem;font:15px/1.45 system-ui,-apple-system,sans-serif;');
      doc.body.appendChild(el);
    }
    // A real page holds the status and the mailto in one banner. The Node
    // stand-in paypal-resume.js reads #gifos-pay-banner textContent as the
    // status sentence alone, so there the support line is a sibling.
    const real = typeof HTMLElement !== 'undefined' && el instanceof HTMLElement;
    if (real) {
      el.innerHTML = '<button id="gifos-pay-banner-close" type="button" aria-label="Close" style="float:right;margin:-.2rem -.3rem .2rem .6rem;padding:.1rem .55rem;border:1px solid #6b5a2a;border-radius:.4rem;background:transparent;color:#f3e7c2;cursor:pointer;font:inherit;font-size:1.1rem;line-height:1.3">×</button>' +
        '<div>' + esc(text) + '</div><div id="gifos-pay-support">' + supportHtml() + '</div>';
      el.querySelector('#gifos-pay-banner-close').onclick = () => { store.set(NOTICE_CLOSED_KEY, sig); paypalBanner(''); };
      return;
    }
    el.textContent = text;
    let support = doc.getElementById('gifos-pay-support');
    if (!support) {
      support = doc.createElement('div');
      support.id = 'gifos-pay-support';
      doc.body.appendChild(support);
    }
    support.textContent = (GifOS.charge && GifOS.charge.paymentSupportText) ? GifOS.charge.paymentSupportText() : '';
  }

  // The claim that reads /receipt lives only here. The PayPal order holds a
  // hash of it, and an order id alone must not be able to capture or read it.
  function rememberPaypal(co, manifest, sheetData, amount, appName) {
    const rec = {
      id: co.id,
      claim: co.claim,
      amount: String(amount),
      sku: sheetData.sku || null,
      appId: manifest.appId,
      appName: appName || manifest.name || manifest.appId,
      reason: sheetData.reason || '',
      payingTo: sheetData.payingTo,
      payingToType: sheetData.payingToType,
      mode: sheetData.mode,
      at: Date.now(),
    };
    store.set(PAYPAL_KEY + co.id, rec);
    return rec;
  }

  // Asking for an approved order is what takes its money. So an order for something that was bought another way meanwhile (a
  // second sheet, another tab) is dropped, not asked for. Not one whose last answer was lost (asked): its money may be taken. Nor one that is paid: it stays asked until it is written down.
  function boughtElsewhere(rec) {
    const k = PAYPAL_KEY + rec.id, w = store.get(k);
    if (!w || !w.sku || w.asked || !purse().entitled(entScope(w.payingTo, w.appId), w.sku)) return false;
    store.del(k); return true;
  }
  async function paypalStatus(rec) {
    const k = PAYPAL_KEY + rec.id, mark = (x) => { const w = store.get(k); if (w) { try { store.set(k, Object.assign({}, w, x)); } catch (e) {} } };
    const held = store.get(k);
    if (held && held.receiptJson && held.sig) return paypalPaper(rec, held);   // the receipt is here already: only its check is open
    mark({ asked: true, untouched: undefined });
    const st = await paypalAsk(rec);
    if (st.receiptJson) mark({ receiptJson: st.receiptJson, sig: st.sig });
    if (st.status !== 'UNKNOWN' && st.status !== 'COMPLETED') mark({ asked: undefined, untouched: st.untouched });
    return st;
  }
  async function paypalAsk(rec) {
    let rr;
    try {
      rr = await GifOS.net.payFetch(workerBase(), '/receipt/' + encodeURIComponent(rec.id) + '?claim=' + encodeURIComponent(rec.claim || '') + whoQuery(rec), undefined, { own: true });
    } catch (e) { return { status: 'UNKNOWN' }; }
    if (!rr || !rr.ok) return { status: 'UNKNOWN' };
    let body = null;
    try { body = await rr.json(); } catch (e) { return { status: 'UNKNOWN' }; }
    const st = body && body.status;
    if (st === 'COMPLETED' && body.receiptJson && body.sig) return paypalPaper(rec, body);
    if (st === 'VOIDED' || st === 'CANCELLED') return { status: 'VOID' };
    return { status: 'PENDING', untouched: st === 'CREATED' || st === 'PAYER_ACTION_REQUIRED' || undefined };   // untouched: the person has not said yes at PayPal, so asking took nothing
  }

  // What a PayPal receipt says about its checkout. UNKNOWN when it could not be checked: it is kept and looked at again.
  async function paypalPaper(rec, a) {
    const p = { receiptJson: a.receiptJson, sig: a.sig };
    try {
      const paid = await readPaper(p, { appId: rec.appId }, { sku: rec.sku, payingTo: rec.payingTo, payingToType: rec.payingToType }, rec.amount, 'paypal');
      return Object.assign(paid ? { status: 'COMPLETED', paid } : { status: 'UNKNOWN' }, p);
    } catch (e) { return Object.assign({ status: 'UNFILED', why: e.message }, p); }
  }

  // A payment found with no sheet waiting for it: written down, its receipt filed. The caller drops the waiting record after.
  async function filePaid(rec, paid, rail) {
    const r = paid.receipt, tx = r.tx || r.orderId || null, at = r.at || Date.now(), scope = entScope(r.payeeId, rec.appId);
    const entry = { amount: String(rec.amount), rail, sku: rec.sku || null, reason: rec.reason, payeeId: r.payeeId, tx, at };
    // A tip buys nothing, so nothing on this computer shows that it was given: the next press is told (tipBegun). Said before
    // the line is written: a payment on the ledger was already told of.
    if (!rec.sku && rail !== 'mpp' && !onLedger(scope, entry)) { try { store.set(TIP_FOUND + entScope(rec.payingTo, rec.appId), { amount: String(rec.amount), rail, reason: rec.reason || '', payingTo: rec.payingTo, address: rec.address || null, mode: rec.mode, tx, at, found: Date.now() }); } catch (e) {} }
    writeDown(scope, entry, r);
    await fileReceipt(paid, { sku: rec.sku }, { payingTo: rec.payingTo }, rec.appName);
  }

  function keepPaypal(rec, extra) {
    store.set(PAYPAL_KEY + rec.id, Object.assign({}, rec, extra || {}));
  }

  // Rank: a payment we refused to file outranks one we have not heard about,
  // which outranks one we already filed. The banner says the most serious
  // open fact, not the most recent one.
  // One look at a time, and only the last one sets the next: an older one would find nothing left and take its word away.
  let paypalLook = null;
  const resumePaypalOrders = () => paypalLook || (paypalLook = lookAtPaypal().finally(() => { paypalLook = null; }));
  async function lookAtPaypal() {
    const keys = store.keys().filter((k) => k.indexOf(PAYPAL_KEY) === 0);
    if (!keys.length) { paypalBanner(''); return 0; }
    let waiting = 0, rank = 0, banner = '', about = [], newest = 0;
    const note = (n, text, id) => { if (n > rank) { rank = n; banner = text; about = []; } if (n === rank) about.push(String(id)); };
    for (const k of keys) {
      const rec = store.get(k);
      if (!rec || !rec.id || !rec.claim) { store.del(k); continue; }
      newest = Math.max(newest, Number(rec.at) || 0);
      if (paypalLive.has(rec.id)) { waiting++; note(3, PAYPAL_UNCONFIRMED, rec.id); continue; }
      // A receipt in hand is looked at whatever its age, also one that was refused before.
      if (!rec.receiptJson && Date.now() - Number(rec.at || 0) > PAYPAL_KEEP_MS) { note(4, PAYPAL_STOPPED, rec.id); continue; }
      if (!rec.receiptJson && boughtElsewhere(rec)) continue;
      let st;
      try { st = await paypalStatus(rec); } catch (e) { st = { status: 'UNKNOWN' }; }
      if (store.get(k) === undefined) continue;
      if (st.status === 'COMPLETED') {
        try { await filePaid(rec, st.paid, 'paypal'); } catch (e) { if (!e.spent) { waiting++; note(5, UNWRITTEN, rec.id); continue; } }
        store.del(k);
        note(2, PAYPAL_WENT_THROUGH, rec.id);
      } else if (st.status === 'UNFILED') {
        keepPaypal(rec, { unfiled: true, receiptJson: st.receiptJson, sig: st.sig, why: st.why });
        note(5, PAYPAL_UNFILED, rec.id);
      } else if (st.status === 'VOID') {
        store.del(k);
        note(1, PAYPAL_NOT_CHARGED, rec.id);
      } else {
        waiting++;
        if (rec.unfiled) note(5, PAYPAL_UNFILED, rec.id); else note(3, PAYPAL_UNCONFIRMED, rec.id);
      }
    }
    paypalBanner(banner, about);
    if (paypalTimer) { clearTimeout(paypalTimer); paypalTimer = null; }
    if (waiting && typeof setTimeout === 'function') {
      paypalTimer = setTimeout(() => { paypalTimer = null; resumePaypalOrders().catch(() => {}); }, Math.max(PAYPAL_POLL_MS, (Date.now() - newest) / 20));   // an old unfinished checkout is asked about ever more rarely
    }
    return waiting;
  }

  // ---- a tip, pressed again --------------------------------------------------
  // A tip that was begun and never answered is asked after before another one is offered. An item answers for itself (it is
  // owned); a tip leaves no such mark, so the person is told what became of it and says whether they want to give one more.
  // Null: nothing is open here. Else { found } (it went through and nobody was told) or { open } (still no answer).
  const TIP_FOUND = 'pay.tipfound:';
  function tipBegun(appId, who) {
    const found = store.get(TIP_FOUND + entScope(who, appId));
    if (found && Date.now() - Number(found.found || 0) < PAYPAL_KEEP_MS) return { found };
    const open = store.keys().filter((k) => k.indexOf(X402_KEY) === 0 || k.indexOf(PAYPAL_KEY) === 0).map((k) => [k, store.get(k)])
      .filter(([, w]) => w && !w.sku && w.appId === appId && w.payingTo === who && !w.stopped && !w.untouched && Date.now() - Number(w.at || 0) < PAYPAL_KEEP_MS)
      .sort((a, b) => Number(b[1].at) - Number(a[1].at))[0];
    return open ? { open: open[1], rail: open[0].indexOf(X402_KEY) === 0 ? 'x402' : 'paypal' } : null;
  }
  // 'again' (one more tip), 'keep' (no more), or null (another ask took its place)
  function askTip(begun, name) {
    const doc = root.document;
    if (!doc || !doc.body) return Promise.reject(new Error('no display to ask the human on — payments need a visible page'));
    return new Promise((resolve) => {
      const old = doc.getElementById('gifos-pay-tip'); if (old) { if (old.__replaced) old.__replaced(); old.remove(); }
      const p = { amount: fmtUsd(B.of((begun.found || begun.open).amount)), app: name }, ok = !!begun.found;
      const bg = doc.createElement('div'); bg.id = 'gifos-pay-tip'; bg.__replaced = () => resolve(null);
      bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:70;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
      const box = doc.createElement('div'); box.className = 'dlg-box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'gpk-head');
      box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:24rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
      const btn = 'min-height:44px;padding:.5rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;cursor:pointer;font:inherit;';
      box.innerHTML = '<h3 id="gpk-head" style="margin:0 0 .35rem;font-size:1.05rem">' + esc(ok ? trPay('charge.tip.foundHead', 'Your tip went through') : trPay('charge.tip.openHead', 'Your last tip is not confirmed yet')) + '</h3>' +
        '<p id="gpk-msg" style="margin:0 0 1rem;color:#b6b6cf">' + esc(ok ? trPay('charge.tip.found', 'Your tip of {amount} to {app} was paid once. Nothing more was taken.', p)
          : trPay('charge.tip.open', 'GifOS is still checking your tip of {amount} to {app}. It may have gone through. If you tip again now, you may pay twice.', p)) + '</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:.6rem;justify-content:flex-end"><button id="gpk-again" type="button" style="' + btn + 'background:transparent;color:#b6b6cf">' + esc(ok ? trPay('charge.tip.more', 'Give another tip') : trPay('charge.tip.anyway', 'Tip again anyway')) + '</button>' +
        '<button id="gpk-keep" type="button" style="' + btn + 'background:#e8e8f4;color:#14141f;font-weight:600">' + esc(ok ? trPay('charge.tip.done', 'Done') : trPay('charge.tip.wait', 'Wait')) + '</button></div>';
      bg.appendChild(box); doc.body.appendChild(bg);
      const say = (v) => { bg.remove(); resolve(v); };
      box.querySelector('#gpk-again').onclick = () => say('again'); box.querySelector('#gpk-keep').onclick = () => say('keep');
    });
  }

  // Bought from another sheet (another tab) while this one was open: the words charge() itself says.
  const notBought = (sheetData) => { if (sheetData.bought && sheetData.bought()) throw new Error(GifOS.charge.alreadyBought(sheetData.sku)); };

  async function payWithPaypal(manifest, sheetData, amount, win, proof, appName) {
    const base = workerBase();
    const busyUi = showBusy('Starting the PayPal checkout…', 'Hide');
    let rec = null, paid = null;
    let keepWindow = false;
    try {
      const r = await GifOS.net.payFetch(base, '/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proof,
          amount: String(amount),
          sku: sheetData.sku || null,
          reason: sheetData.reason,
        }),
      }, { onBusy: () => busyUi.say(GifOS.net.PAY_BUSY_TEXT) });
      if (!r.ok) throw new Error('checkout failed (HTTP ' + r.status + '): ' + (await r.text()).slice(0, 200));
      const co = await r.json(); // { id, approveUrl, claim }
      if (!co.id || !co.approveUrl || !co.claim) throw new Error('checkout answered without an order');
      // The popup is an about:blank window of THIS origin: only an https
      // URL may ever be assigned to it (a javascript: URL would run here).
      if (!/^https:\/\//i.test(String(co.approveUrl)) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(String(co.approveUrl))) throw new Error('checkout answered with an unusable approval link');
      // Remember the claim BEFORE the window leaves our origin. From here on
      // a closed window is not information: the receipt is.
      rec = rememberPaypal(co, manifest, sheetData, amount, appName);
      paypalLive.add(rec.id);
      if (win && !win.closed) win.location = co.approveUrl;
      busyUi.say('Finish the payment in the PayPal window. Closing that window does not cancel a payment PayPal has accepted.');
      const busyUntil = Date.now() + 5 * 60 * 1000;
      while (Date.now() < busyUntil) {
        if (boughtElsewhere(rec)) notBought(sheetData);
        const st = await paypalStatus(rec);
        if (st.status === 'COMPLETED') {
          paid = st.paid;
          return Object.assign({ filed: (ok) => { paypalLive.delete(rec.id); if (ok) store.del(PAYPAL_KEY + rec.id); else resumePaypalOrders().catch(() => {}); } }, paid);
        }
        if (st.status === 'UNFILED') {
          keepPaypal(rec, { unfiled: true, receiptJson: st.receiptJson, sig: st.sig, why: st.why });
          paypalBanner(PAYPAL_UNFILED, [rec.id]);
          throw new Error(PAYPAL_UNFILED + (st.why ? ' ' + st.why : ''));
        }
        if (st.status === 'VOID') {
          store.del(PAYPAL_KEY + rec.id);
          throw new Error(PAYPAL_NOT_CHARGED);
        }
        // Hide stops the wait on this screen. It does not void the order,
        // and it is not a decline. The record keeps being polled.
        if (busyUi.cancelled()) { keepWindow = true; break; }
        await sleep(1500);
      }
      keepWindow = true;
      paypalBanner(PAYPAL_UNCONFIRMED, [rec.id]);
      throw new Error(PAYPAL_UNCONFIRMED);
    } finally {
      if (rec && !paid) paypalLive.delete(rec.id);
      busyUi.close();
      if (!keepWindow && win && !win.closed) { try { win.close(); } catch (e) {} }
      if (rec && !paid && store.get(PAYPAL_KEY + rec.id) !== undefined) resumePaypalOrders().catch(() => {});
    }
  }

  // A signed USDC payment is remembered from before it is first sent until its answer is known (pay.x402:<claim>), so a tab
  // that closes in between neither loses the purchase nor pays twice: the next visit sends the same body again, and the
  // payment service finds it on chain or finishes it (each nonce spends once).
  const X402_KEY = 'pay.x402:';
  const x402Live = new Set();
  let x402Timer = null;
  // A payment of this very thing whose answer is still out (or is being sent right now, here or in another tab).
  // Without an sku (a tip) the same amount is the same thing: two sheets left open do not both pay at once.
  const x402Unanswered = (appId, who, sku, amount) => (!!sku || !!amount) && store.keys().some((k) => { const w = k.indexOf(X402_KEY) === 0 && store.get(k); return !!w && !w.stopped && (sku ? w.sku === sku : !w.sku && w.amount === amount) && w.appId === appId && w.payingTo === who; });
  async function resumeX402() {
    let waiting = 0, newest = 0, note = ''; const about = [];
    const say = (t, k) => { note = t; about.push(k); };
    for (const k of store.keys().filter((x) => x.indexOf(X402_KEY) === 0)) {
      const rec = store.get(k);
      if (!rec || !rec.claim || (!rec.body && !rec.stopped)) { store.del(k); continue; }
      if (rec.stopped) { say(rec.stopped, k); continue; }
      if (x402Live.has(k)) continue;
      if (Date.now() - Number(rec.at || 0) > PAYPAL_KEEP_MS) { store.set(k, Object.assign({}, rec, { body: undefined, stopped: X402_STOPPED })); say(X402_STOPPED, k); continue; }
      newest = Math.max(newest, Number(rec.at) || 0);
      let r = null, a = null;
      try {
        r = await GifOS.net.payFetch(workerBase(), '/x402/settle?claim=' + encodeURIComponent(rec.claim), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, rec.body, { again: true })) }, { own: true });
        a = await r.json();
      } catch (e) {}
      if (store.get(k) === undefined) continue;   // another tab settled it while we asked
      if (r && r.ok && a && a.receiptJson && a.sig) {
        // Filed first, forgotten last: whatever fails in between, the next look asks again and gets the same receipt.
        try {
          const paid = await readPaper(a, { appId: rec.appId }, { sku: rec.sku, payingTo: rec.payingTo, payingToType: rec.payingToType, address: rec.address }, rec.amount, 'x402');
          if (paid) { await filePaid(rec, paid, 'x402'); store.del(k); } else waiting++;
        } catch (e) { if (e.spent) store.del(k); else waiting++; if (e.message === UNWRITTEN) say(UNWRITTEN, k); }
      } else if (a && a.final === true) {   // the payment service read the chain: it was not made and cannot be any more
        if (a.feeTx) { store.set(k, Object.assign({}, rec, { body: undefined, stopped: X402_HALF })); say(X402_HALF, k); } else store.del(k);
      } else waiting++;   // anything else is no verdict
    }
    x402Note = note; x402About = about;
    if (note) paypalBanner('');
    if (waiting && !x402Timer && typeof setTimeout === 'function') x402Timer = setTimeout(() => { x402Timer = null; resumeX402().catch(() => {}); }, Math.max(Number((GifOS.timings || {}).X402_RESUME_MS) || 0, (Date.now() - newest) / 20));   // an old one is asked about ever more rarely
    return waiting;
  }

  // ---- the x402 rail ---------------------------------------------------------
  // The 97/3 split needs no contract because this broker constructs the
  // payment (docs/payments.md). The wallet adapter signs one EIP-3009
  // authorization per leg; the Worker settles them through the facilitator.
  async function payWithX402(manifest, sheetData, amount, proof, perm, appName) {
    let keepKey = null, done = null;
    const permLine = perm ? perm.line : null;
    const wallet = GifOS.payWallet;
    if (!wallet || !wallet.available()) throw new Error('no wallet is available on this computer');
    const base = workerBase();
    const busyUi = showBusy('Asking your wallet to sign…');
    try {
      const leg = usdcLeg();
      const network = leg.network, asset = leg.asset;
      // The seller address is the signed manifest's, re-read here. The sheet
      // is checked against it and then discarded as a source of the payee.
      const signed = GifOS.charge.assertSignedPayTo(manifest, sheetData && sheetData.address);
      const railAddr = sheetData && sheetData.rails && sheetData.rails.x402 && sheetData.rails.x402.address;
      GifOS.charge.assertSignedPayTo(manifest, railAddr);
      // One rule for the split (x402Split), the same as the Worker's x402Legs.
      const sp = x402Split(signed.to, amount);
      const transfers = [
        { to: signed.to, amount: String(sp.rest), asset, network },
      ];
      if (B.sign(sp.fee) > 0) transfers.push({ to: sp.treasury, amount: String(sp.fee), asset, network });
      // The human authenticates HERE: one EIP-3009 signature per leg, the fee
      // leg asked FIRST (the order the Worker settles in); the payloads come
      // back in transfers order, which is the order the Worker reads.
      // a third-party sku: the maker's leg (transfers[0]) carries the permission line's hash as its EIP-3009 nonce
      // any other payment: the nonce is the purchase and its claim, so a payment whose answer is lost is found again on chain
      const nonces = permLine ? { 0: await GifOS.appPerm.nonceBytes(permLine) }
        : sheetData.claim ? { 0: new Uint8Array(await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(GifOS.charge.settleNonceText(sheetData.claim, { type: sheetData.payingToType, id: sheetData.payingTo, appId: manifest.appId, sku: sheetData.sku, amount: String(amount) })))) } : undefined;
      // The line is kept BEFORE anything is signed (as a waiting purchase, with what is paid and to whom), so a tab closed
      // mid-payment still finds the paid line on chain by its nonce; dropped at once on a decline.
      const pk = permLine ? pendKey(perm.scope, perm.word) : null;
      if (pk) {
        store.set(pk, { line: permLine, evidence: null, share: String(transfers[0].amount), payTo: transfers[0].to, network, until: 0, at: Date.now() });
      }
      const twice = () => { if (!permLine && !sheetData.again && x402Unanswered(manifest.appId, sheetData.payingTo, sheetData.sku, String(amount))) throw new Error(X402_UNCONFIRMED); notBought(sheetData); };
      twice();   // two sheets open for one thing: the second does not pay while the first is unanswered
      let payloads;
      try {
        payloads = await wallet.signTransfers(transfers, {
          order: sp.signOrder, nonces,
          onStep: (k, n) => { const i = sp.signOrder[k - 1]; busyUi.say(approvalStep(k, n, i === 1, transfers[i].amount, sheetData.payingTo)); },
        });
        if (busyUi.cancelled()) throw new Error(GifOS.charge.DECLINED);
      } catch (e) { if (pk) store.del(pk); throw e; }
      if (pk) { const w = store.get(pk); if (w) { const a = (payloads[0] && payloads[0].authorization) || {}; w.until = Number(a.validBefore || 0); w.payer = a.from; store.set(pk, w); } }
      busyUi.say('Settling on ' + chainName() + '…');
      const settleBody = { proof, sku: sheetData.sku || null, amount: String(amount), transfers, payloads, claim: (!permLine && sheetData.claim) || undefined };
      // A half-settled payment (the fee leg moved, the author leg did not) is
      // finished by sending the SAME body again: the Worker resumes at the
      // author leg once the chain shows this body's fee leg moved. Nothing
      // is signed again and nothing can move twice (each nonce spends once).
      const T = GifOS.timings || {};
      // An answer that never came is no answer: the payment may have gone through. The same body is sent again (nothing is
      // signed again, each nonce spends once) and the payment service finds it on chain, or finishes it.
      let r = null, text = '', half = sheetData.claim ? '?claim=' + encodeURIComponent(sheetData.claim) : '', unsure = false, final = false, refused = false;
      const unsureUntil = Date.now() + (T.PAY_BUSY_FOR_MS || 0);
      twice();
      if (settleBody.claim) {
        keepKey = X402_KEY + settleBody.claim; x402Live.add(keepKey);
        try { store.set(keepKey, { claim: settleBody.claim, body: settleBody, appId: manifest.appId, appName: appName || manifest.name || manifest.appId, sku: sheetData.sku || null, amount: String(amount), reason: sheetData.reason || '', payingTo: sheetData.payingTo, payingToType: sheetData.payingToType, mode: sheetData.mode, address: signed.to, at: Date.now() }); } catch (e) { throw new Error(NO_ROOM); }   // nothing was sent yet, so nothing moves
      }
      for (let t = 0; ; t++) {
        let resume = false;
        try {
          r = await GifOS.net.payFetch(base, '/x402/settle' + half, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(settleBody),
          }, { own: !!half, onBusy: () => busyUi.say(t ? PAY_FINISHING_BUSY : GifOS.net.PAY_BUSY_TEXT) });
          if (r.ok) break;
          text = await r.text();
          let a = null; try { a = JSON.parse(text); } catch (e) {}
          final = !!(a && a.final === true); refused = !!(a && a.error); resume = !!(a && a.resume === true); if (a && a.resumeToken) half = '?resume=' + encodeURIComponent(a.resumeToken);
          if (r.status === 500 || !refused || a.unsure) unsure = resume = true;   // no verdict on the payment (a page that is not the payment service's own answer is none either)
        } catch (e) { r = null; text = String((e && e.message) || e); unsure = resume = true; }
        if (!resume || (t + 1 >= (T.X402_RESUME_TRIES || 3) && !(unsure && Date.now() < unsureUntil))) break;
        settleBody.again = true;
        busyUi.say('Finishing the payment on ' + chainName() + '…');
        await GifOS.std.sleep(T.X402_RESUME_MS || 6000);
      }
      // refused at the first send with a reason of the payment service's own: nothing had moved. Later only a final word counts.
      if (keepKey && r && !r.ok && (final || (refused && !settleBody.again))) store.del(keepKey);
      if (!(r && r.ok)) throw new Error(unsure ? X402_UNCONFIRMED : 'settlement failed (HTTP ' + r.status + '): ' + text.slice(0, 200));
      const body = await r.json(); // { status, receiptJson, sig }
      if (pk) {   // the receipt's maker-leg tx is only a hint: the hold rests on the chain, before and whatever the receipt says
        try { const w = store.get(pk), hint = String(JSON.parse(body.receiptJson).tx || '').split(',')[0]; if (w && /^0x[0-9a-fA-F]{64}$/.test(hint)) { w.evidence = { by: 'base-usdc', tx: hint, network }; store.set(pk, w); } } catch (e) {}
        await settlePending(manifest, perm.who, perm.scope, perm.word);
      }
      if (body.status !== 'COMPLETED' || !body.receiptJson || !body.sig) throw new Error('settlement did not complete');
      const paid = await readPaper(body, manifest, sheetData, amount, 'x402');
      if (!paid) throw new Error(X402_UNCONFIRMED);
      done = keepKey;   // forgotten by the caller, once the purchase is written down
      return { receipt: paid.receipt, receiptJson: paid.receiptJson, sig: paid.sig, filed: (ok) => { if (!done) return; x402Live.delete(done); if (ok) store.del(done); else resumeX402().catch(() => {}); } };
    } finally { busyUi.close(); if (keepKey && !done) { x402Live.delete(keepKey); if (store.get(keepKey) !== undefined) resumeX402().catch(() => {}); } }
  }

  // ---- the wallet-transfer rail (RockWallet and every other wallet) ---------
  // The one integration surface every self-custody wallet has: send exactly X
  // to address Y. The Worker mints a signed invoice with a dust-unique amount
  // and watches the chain; this side shows the human WHAT to send, exactly,
  // and polls for the receipt. Nothing connects, nothing signs here — the
  // buyer's own wallet does the paying.
  function showTransferSheet(inv) {
    const doc = root.document;
    const old2 = doc.getElementById('gifos-pay-transfer'); if (old2) old2.remove();
    const bg = doc.createElement('div'); bg.id = 'gifos-pay-transfer';
    bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:70;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
    const box = doc.createElement('div'); box.className = 'dlg-box';
    box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:24rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
    const exact = fmtUsdcExact(inv.expected);
    box.innerHTML =
      '<h3 style="margin:0 0 .35rem;font-size:1.05rem">Send from your wallet</h3>' +
      '<p style="margin:0 0 .8rem;color:#b6b6cf;font-size:.86rem">Open RockWallet — or any wallet that holds USDC on <b>' + esc(chainName()) + '</b> — and send <b>exactly</b> this amount to this address. The extra fraction of a cent is how this payment is recognised as yours.</p>' +
      '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.8rem .9rem;margin-bottom:.9rem">' +
        '<div style="color:#9a9ab5;font-size:.78rem">Amount (USDC)</div>' +
        '<div style="display:flex;gap:.5rem;align-items:center"><b id="gpt-amt" style="font-size:1.05rem">' + esc(exact) + '</b><button data-copy="' + esc(exact) + '" class="gpt-copy" style="padding:.2rem .6rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit;font-size:.78rem">Copy</button></div>' +
        '<div style="color:#9a9ab5;font-size:.78rem;margin-top:.6rem">To address</div>' +
        '<div style="display:flex;gap:.5rem;align-items:center"><b style="font-size:.8rem;word-break:break-all">' + esc(inv.payTo) + '</b><button data-copy="' + esc(inv.payTo) + '" class="gpt-copy" style="padding:.2rem .6rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit;font-size:.78rem">Copy</button></div>' +
        (/^ethereum:/i.test(String(inv.uri || '')) ? '<a href="' + esc(inv.uri) + '" style="display:inline-block;margin-top:.6rem;color:#9db4ff;font-size:.82rem">Open in a wallet on this device</a>' : '') +
      '</div>' +
      '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.8rem .9rem;margin-bottom:.9rem">' +
        '<div style="color:#9a9ab5;font-size:.78rem">Sending from (your wallet address)</div>' +
        '<div style="display:flex;gap:.5rem;align-items:center;margin-top:.3rem"><input id="gpt-from" placeholder="0x…" spellcheck="false" style="flex:1;min-width:0;padding:.35rem .5rem;border-radius:.4rem;border:1px solid #2a2a3f;background:#14141f;color:#e8e8f4;font:inherit;font-size:.8rem"><button id="gpt-bind" style="padding:.3rem .7rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit;font-size:.78rem">Bind</button></div>' +
        '<div id="gpt-bound" style="color:#9a9ab5;font-size:.78rem;margin-top:.4rem">Name the wallet you are sending from FIRST — the payment is watched for only after that, and only a transfer from that address can complete it. Nobody else can claim it.</div>' +
      '</div>' +
      '<p id="gpt-status" style="color:#b6b6cf;font-size:.86rem;margin:0 0 .8rem">Waiting for your wallet address (above) before watching for the transfer.</p>' +
      '<p id="gpt-support" style="color:#9a9ab5;font-size:.78rem;margin:0 0 .8rem">' + supportHtml() + '</p>' +
      '<div style="text-align:right"><button id="gpt-cancel" style="padding:.5rem 1.2rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">Cancel</button></div>';
    bg.appendChild(box); doc.body.appendChild(bg);
    for (const b of box.querySelectorAll('.gpt-copy')) b.onclick = () => { try { root.navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch (e) {} };
    let cancelled = false;
    box.querySelector('#gpt-cancel').onclick = () => { cancelled = true; };
    const api = { cancelled: () => cancelled, close: () => bg.remove(), onBind: null };
    const fromIn = box.querySelector('#gpt-from'), bindBtn = box.querySelector('#gpt-bind'), bound = box.querySelector('#gpt-bound');
    bindBtn.onclick = () => {
      const from = String(fromIn.value || '').trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(from)) { bound.textContent = 'That is not a 0x… wallet address.'; return; }
      if (!api.onBind) return;
      bindBtn.disabled = true;
      api.onBind(from).then(() => {
        fromIn.disabled = true;
        bound.textContent = 'Bound to ' + from.slice(0, 6) + '…' + from.slice(-4) + ' — only a transfer from that wallet completes this payment.';
        const st = box.querySelector('#gpt-status'); if (st) st.textContent = 'Watching for your transfer…';
      }, (e) => { bindBtn.disabled = false; bound.textContent = String(e && e.message || e); });
    };
    return api;
  }

  async function payWithTransfer(manifest, sheetData, amount, proof) {
    const base = workerBase();
    const r = await GifOS.net.payFetch(base, '/transfer/invoice', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof, amount: String(amount), sku: sheetData.sku || null, reason: sheetData.reason }),
    });
    if (!r.ok) throw new Error('could not start the transfer (HTTP ' + r.status + '): ' + (await r.text()).slice(0, 200));
    const inv = await r.json();
    const ui = showTransferSheet(inv);
    // Binding re-signs the same invoice with the payer's address (amount and
    // dust unchanged); the poll below reads inv.token, so it follows. It is
    // REQUIRED: the Worker answers an unbound token PENDING without looking
    // at the chain (pay/src/core.js transferReceipt), so nothing completes —
    // not even the buyer's own transfer — until the wallet is named.
    ui.onBind = async (from) => {
      const rb = await fetch(base + '/transfer/bind', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: inv.token, from }),
      });
      if (!rb.ok) throw new Error('could not bind the payment to that wallet (HTTP ' + rb.status + ')');
      inv.token = (await rb.json()).token;
    };
    try {
      while (Date.now() < inv.exp) {
        if (ui.cancelled()) throw new Error(GifOS.charge.DECLINED);
        const rr = await GifOS.net.payFetch(base, '/transfer/receipt', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: inv.token }),
        }, { own: true }).catch(() => null);
        if (rr && rr.ok) {
          const body = await rr.json();
          if (body.status === 'COMPLETED' && body.receiptJson && body.sig) {
            const paid = await readPaper(body, manifest, sheetData, amount, 'transfer');
            if (paid) return paid;
          }
        } else if (rr && rr.status === 410) {
          throw new Error('the transfer window expired — start the payment again');
        }
        await sleep(3000);
      }
      throw new Error('the transfer window expired — start the payment again');
    } finally { ui.close(); }
  }

  // ---- the AGENT rail: a checkout link for the person's AI agent ------------
  // The Worker mints a signed offer for exactly this purchase; the person
  // hands its link to their agent (anything running Stripe's Link wallet —
  // `link-cli mpp pay <link>`), approves the spend in the Link app, and this
  // screen finishes on its own: it polls /mpp/status with the one-time claim
  // only this page holds. One link, one payment. Stripe's search can trail a
  // settled payment by up to a minute, so the wait says so.
  //
  // THE LINK OUTLIVES THE SHEET. Cancel (or a closed tab) stops the waiting,
  // not the link: until it expires the agent can still pay it. So every
  // offer is remembered (pay.agent:<id>, never exported) until it is paid,
  // failed or expired, and resumeAgentOffers() — at boot, before every
  // charge, and on a timer while any is outstanding — records a payment
  // that landed after the sheet was gone: entitlement, ledger, receipt file.
  function showAgentSheet(url) {
    const doc = root.document;
    const old = doc.getElementById('gifos-pay-agent'); if (old) old.remove();
    const bg = doc.createElement('div'); bg.id = 'gifos-pay-agent';
    bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:70;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
    const box = doc.createElement('div'); box.className = 'dlg-box';
    box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:26rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
    box.innerHTML =
      '<h3 style="margin:0 0 .35rem;font-size:1.05rem">Pay with your AI agent</h3>' +
      '<p style="margin:0 0 .8rem;color:#b6b6cf;font-size:.86rem">Give this link to your AI agent (any agent with a Stripe Link wallet). It asks you to approve the payment in the <b>Link app</b> — that approval is the only way it can pay. This screen finishes on its own once it has. The link pays once, and works for 30 minutes — if your agent pays after you close this, the purchase is still recorded here.</p>' +
      '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.7rem .8rem;margin-bottom:.8rem">' +
        '<div id="gpa-url" style="font-size:.72rem;word-break:break-all;color:#cfcfe6;max-height:4.6rem;overflow:auto">' + esc(url) + '</div>' +
        '<button id="gpa-copy" style="margin-top:.5rem;padding:.25rem .7rem;border-radius:.4rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit;font-size:.8rem">Copy link</button>' +
      '</div>' +
      '<p id="gpa-status" style="color:#b6b6cf;font-size:.86rem;margin:0 0 .8rem">Waiting for your agent to pay… (a payment can take up to a minute to show here)</p>' +
      '<p id="gpa-support" style="color:#9a9ab5;font-size:.78rem;margin:0 0 .8rem">' + supportHtml() + '</p>' +
      '<div style="text-align:right"><button id="gpa-cancel" style="padding:.5rem 1.2rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">Cancel</button></div>';
    bg.appendChild(box); doc.body.appendChild(bg);
    const cp = box.querySelector('#gpa-copy');
    cp.onclick = () => { try { root.navigator.clipboard.writeText(url); cp.textContent = 'Copied'; } catch (e) {} };
    let cancelled = false;
    box.querySelector('#gpa-cancel').onclick = () => { cancelled = true; };
    return { cancelled: () => cancelled, close: () => bg.remove() };
  }

  const AGENT_KEY = 'pay.agent:';
  const AGENT_GRACE_MS = 2 * 60 * 1000;      // Stripe's search can trail a payment
  const AGENT_KEEP_MS = 24 * 60 * 60 * 1000; // how long the Worker still answers for a link after it expires
  const agentKeepUntil = (rec) => Number(rec.askUntil) || (Number(rec.exp) + AGENT_KEEP_MS);
  const agentLive = new Set();               // offers a sheet on THIS page is waiting on
  const agentId = (token) => { try { return JSON.parse(atob(String(token).split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).oid || null; } catch (e) { return null; } };
  async function agentStatus(rec) {
    const rr = await GifOS.net.payFetch(workerBase(), '/mpp/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offer: rec.token, claim: rec.claim }),
    }, { own: true }).catch(() => null);
    if (!rr) return { status: 'PENDING' };
    if (rr.status === 410) return { status: 'EXPIRED' };
    if (!rr.ok) return { status: 'PENDING' };
    const body = await rr.json().catch(() => null);
    if (!body) return { status: 'PENDING' };   // cut off on the way: no answer
    if (body.status === 'COMPLETED' && body.receiptJson && body.sig) {
      const paid = await readPaper(body, { appId: rec.appId }, { sku: rec.sku, payingTo: rec.payingTo, payingToType: rec.payingToType }, rec.amount, 'mpp');
      return paid ? { status: 'COMPLETED', paid } : { status: 'PENDING' };
    }
    return { status: body.status === 'FAILED' ? 'FAILED' : 'PENDING' };
  }
  let agentTimer = null;
  async function resumeAgentOffers() {
    let waiting = 0;
    for (const k of store.keys().filter((x) => x.indexOf(AGENT_KEY) === 0)) {
      const rec = store.get(k);
      if (!rec || !rec.token || !rec.claim) { store.del(k); continue; }
      if (agentLive.has(k)) { waiting++; continue; }
      if (Date.now() > agentKeepUntil(rec)) { store.del(k); continue; }
      let st;
      try { st = await agentStatus(rec); } catch (e) { store.del(k); continue; }   // a receipt that was checked and does not verify or bind is dropped, never recorded
      // Re-read: a sheet on another tab may have settled it while we asked.
      if (store.get(k) === undefined) continue;
      if (st.status === 'COMPLETED') {
        try { await filePaid(rec, st.paid, 'mpp'); store.del(k); } catch (e) { if (e.spent) store.del(k); else waiting++; }
      }
      else if (st.status === 'FAILED') store.del(k);
      else if (st.status === 'EXPIRED') store.del(k);
      // Past its paying window and still unpaid after the search lag: it
      // stays on record (a late lookup still answers) but needs no timer.
      else if (Date.now() <= Number(rec.exp) + AGENT_GRACE_MS) waiting++;
    }
    if (waiting && !agentTimer && typeof setTimeout === 'function') {
      agentTimer = setTimeout(() => { agentTimer = null; resumeAgentOffers().catch(() => {}); }, 20000);
    }
    return waiting;
  }

  async function payWithAgent(manifest, sheetData, amount, proof, appName) {
    const base = workerBase();
    const r = await GifOS.net.payFetch(base, '/mpp/offer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof, amount: String(amount), sku: sheetData.sku || null }),
    });
    let offer = null; try { offer = await r.json(); } catch (e) {}
    if (!r.ok || !offer || !offer.url || !offer.token || !offer.claim) throw new Error('could not start the agent checkout: ' + ((offer && offer.error) || ('HTTP ' + r.status)));
    const oid = agentId(offer.token);
    if (!oid) throw new Error('could not start the agent checkout: the link is malformed');
    const key = AGENT_KEY + oid;
    const rec = {
      token: offer.token, claim: offer.claim, exp: Number(offer.exp) || (Date.now() + 30 * 60 * 1000), askUntil: Number(offer.askUntil) || 0,
      appId: manifest.appId, appName: appName || manifest.name || manifest.appId,
      sku: sheetData.sku || null, amount: String(amount), reason: sheetData.reason,
      payingTo: sheetData.payingTo, payingToType: sheetData.payingToType,
    };
    store.set(key, rec);
    agentLive.add(key);
    let paid = null;
    const ui = showAgentSheet(offer.url);
    try {
      while (Date.now() < rec.exp + AGENT_GRACE_MS) {
        if (ui.cancelled()) throw new Error(GifOS.charge.DECLINED);
        const st = await agentStatus(rec);
        if (st.status === 'COMPLETED') {
          paid = st.paid;
          return Object.assign({ filed: (ok) => { agentLive.delete(key); if (ok) store.del(key); else resumeAgentOffers().catch(() => {}); } }, paid);
        }
        if (st.status === 'FAILED') { store.del(key); throw new Error('your agent\u2019s payment did not go through — start the payment again for a new link'); }
        if (st.status === 'EXPIRED') { store.del(key); break; }
        await sleep(3000);
      }
      // The record STAYS: a payment made in the link's last seconds is
      // still found, and written down, by the next resume.
      throw new Error('the agent did not pay in time — start the payment again');
    } finally {
      if (!paid) agentLive.delete(key);
      ui.close();
      // Cancelled with the link still payable: keep watching for it.
      if (!paid && store.get(key) !== undefined) resumeAgentOffers().catch(() => {});
    }
  }

  // ---- the FedNow rail ------------------------------------------------------
  // A Request-for-Payment through the provider; the human approves it in
  // their own banking app — there is nothing of ours to render there, so this
  // side only says what to do and waits for the settled receipt.
  async function payWithFednow(manifest, sheetData, amount, proof) {
    const base = workerBase();
    const busyUi = showBusy('Sending the payment request to your bank…');
    try {
      const r = await GifOS.net.payFetch(base, '/fednow/rfp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proof, amount: String(amount), sku: sheetData.sku || null, reason: sheetData.reason }),
      });
      if (!r.ok) throw new Error('bank payment not available: ' + (await r.text()).slice(0, 200));
      const rfp = await r.json();
      busyUi.say('Approve the request in your banking app…');
      const deadline = Date.now() + 5 * 60 * 1000;
      while (Date.now() < deadline) {
        if (busyUi.cancelled()) throw new Error(GifOS.charge.DECLINED);
        const rr = await GifOS.net.payFetch(base, '/fednow/receipt/' + encodeURIComponent(rfp.id) + '?claim=' + encodeURIComponent(rfp.claim || '') + whoQuery(sheetData), undefined, { own: true }).catch(() => null);
        if (rr && rr.ok) {
          const body = await rr.json();
          if (body.status === 'COMPLETED' && body.receiptJson && body.sig) {
            const paid = await readPaper(body, manifest, sheetData, amount, 'fednow');
            if (paid) return paid;
          }
        }
        await sleep(2000);
      }
      throw new Error('the payment was not completed in time');
    } finally { busyUi.close(); }
  }

  // ---- gifos.charge(), brokered ---------------------------------------------
  async function chargeImpl(manifest, appBytes, req, appName) {
    if (!manifest || !manifest.capabilities || !manifest.capabilities.pay) {
      throw new Error('This app did not declare the "pay" capability.');
    }
    if (!usableAppId(manifest.appId)) throw new Error('this app has no usable appId, so it cannot take payments');
    const verdict = await verdictFor(manifest, appBytes);
    const elig = GifOS.charge.eligibility(verdict, manifest);
    if (!elig.allowed) throw new Error(elig.reason);
    const scope = entScope(elig.identity.id, manifest.appId);
    // An agent link paid after its sheet closed is recorded BEFORE this ask,
    // so "already purchased" is answered from what was really paid.
    try { await resumeAgentOffers(); } catch (e) {}
    try { await resumePaypalOrders(); } catch (e) {}
    try { await resumeX402(); if (x402Unanswered(manifest.appId, elig.identity.id, req && req.sku)) throw Object.assign(new Error(X402_UNCONFIRMED), { waiting: true }); } catch (e) { if (e && e.waiting) throw e; }   // the same thing is not paid for twice while its first payment is unanswered
    const p = purse();
    // A third-party sku is a PERMISSION: sold for USDC on Base only, held by its chain evidence (js/gifos-app-perm.js).
    // Refused before any sheet when it could not be held (a word outside the permission grammar, a manifest that takes no
    // base-usdc evidence): money must never move for a permission that cannot be held.
    const thirdSku = req && req.sku != null && !gifosMade(elig.identity.id);
    if (thirdSku) {
      const kinds = manifest.pay && Array.isArray(manifest.pay.evidence) ? manifest.pay.evidence : null;
      if (!GifOS.appPerm) throw new Error('app permissions are not available on this page (js/gifos-app-perm.js), so nothing can be sold here');
      if (!WORD_OK(req.sku)) throw new Error('this app sells "' + String(req.sku).slice(0, 64) + '", which is not a permission word (letters, digits, _ . -; at most 64)');
      if (kinds && kinds.indexOf('base-usdc') < 0) throw new Error('this app takes no USDC payments for its permissions (manifest.pay.evidence)');
      await settlePending(manifest, elig.identity.id, scope, req.sku);
    }
    // "already purchased": a held line, or a paid one still waiting for its chain read
    const bought = (sku) => (thirdSku ? !!(heldOf(scope, sku) || store.get(pendKey(scope, sku))) : p.entitled(scope, sku));
    const request = GifOS.charge.validateRequest(req, {
      maxAmount: maxAmountFor(scope),
      entitled: bought,
      prices: elig.prices,
    });
    // A request may name an address. It cannot choose one. Anything other
    // than the signed manifest address is a refusal, before a sheet, a
    // wallet, or the Worker.
    const claimedAddr = req && (req.payTo != null ? req.payTo : req.baseAddress != null ? req.baseAddress : req.address != null ? req.address : (req.to != null ? req.to : null));
    if (claimedAddr != null) GifOS.charge.assertSignedPayTo(manifest, claimedAddr);
    let again = false;
    const begun = request.sku ? null : tipBegun(manifest.appId, elig.identity.id);
    if (begun) {
      const said = await askTip(begun, appName || manifest.name || manifest.appId), f = begun.found;
      if (!said) throw new Error(GifOS.charge.DECLINED);
      if (f) store.del(TIP_FOUND + scope);
      if (said === 'keep') {
        if (!f) throw new Error(begun.rail === 'x402' ? X402_UNCONFIRMED : PAYPAL_UNCONFIRMED);
        const was = GifOS.charge.receipt({ amount: f.amount, sku: null, reason: f.reason, payingTo: f.payingTo, address: f.address }, f.tx, f.at, f.rail);
        was.mode = f.mode === 'LIVE' ? 'LIVE' : 'test';
        return was;   // the tip this press was for
      }
      again = true;
    }
    // The proof is what the Worker verifies instead of consulting the store;
    // /rails narrows the author's allowed rails to what can be processed now.
    const proof = await proofFor(appBytes);
    let wait = null;   // shown only while the payment service has more to do than it can
    let now;
    try { now = await railsNow(proof, elig.identity, () => { wait = showBusy(GifOS.net.PAY_BUSY_TEXT); }); } finally { if (wait) wait.close(); }
    if (wait && wait.cancelled()) throw new Error(GifOS.charge.DECLINED);
    const sheetData = GifOS.charge.sheet(elig, request, appName || manifest.name, thirdSku ? (now.accepted.x402 ? { x402: true } : {}) : now.accepted);
    sheetData.mode = now.mode;
    sheetData.claim = now.claim;
    sheetData.again = again;   // the person was told of the tip still out and gives one more
    if (request.sku && !thirdSku) sheetData.bought = () => purse().entitled(scope, request.sku);
    const r = sheetData.rails;
    if (!r.paypal && !r.x402 && !r.transfer && !r.fednow && !r.mpp) {
      const reasons = elig.rails.map((k) => now.why[k]).filter((w, i, all) => w && all.indexOf(w) === i);
      throw new Error('this app cannot be paid right now: ' + (reasons.length ? reasons.join('; ') : 'no payment method is available'));
    }

    const choice = await showSheet(sheetData);
    if (choice.declined) throw new Error(GifOS.charge.DECLINED);
    notBought(sheetData);
    if (request.sku && !thirdSku && x402Unanswered(manifest.appId, elig.identity.id, request.sku)) throw new Error(X402_UNCONFIRMED);
    if (thirdSku && choice.rail !== 'x402') throw new Error('a permission is paid in USDC on Base only');

    // An edited (tip) amount still honors the app's ceiling — the human can
    // lower or raise a SUGGESTION, never outspend the app's own cap.
    const cap = B.of(maxAmountFor(scope));
    if (B.sign(choice.amount) <= 0) throw new Error(GifOS.charge.DECLINED);
    if (B.gt(choice.amount, cap)) throw new Error('that amount is over this app’s ceiling (' + fmtUsd(cap) + ')');
    sheetData.amount = String(choice.amount);

    const paid = choice.rail === 'paypal' ? await payWithPaypal(manifest, sheetData, choice.amount, choice.win, proof, appName || manifest.name)
      : choice.rail === 'x402' ? await payWithX402(manifest, sheetData, choice.amount, proof, thirdSku ? { line: GifOS.appPerm.lineOf({ signer: elig.identity.id, appId: manifest.appId, word: request.sku, holderKey: (await holderKeys(scope)).pub }), who: elig.identity.id, scope, word: request.sku } : null, appName)
      : choice.rail === 'transfer' ? await payWithTransfer(manifest, sheetData, choice.amount, proof)
      : choice.rail === 'mpp' ? await payWithAgent(manifest, sheetData, choice.amount, proof, appName || manifest.name)
      : await payWithFednow(manifest, sheetData, choice.amount, proof);
    const receipt = paid.receipt;

    // Record: entitlement (if a sku), then the ledger line. The receipt the
    // APP gets back is the pure-module shape — it never sees the Worker's raw
    // signed object, which names the payee account.
    const out = GifOS.charge.receipt(sheetData, receipt.tx || receipt.orderId || null, receipt.at || Date.now(), choice.rail);
    // The app learns the worker's PayPal mode from the OS result. It does
    // not call /health. Only the exact string LIVE means real PayPal money.
    out.mode = sheetData.mode === 'LIVE' ? 'LIVE' : 'test';
    // The purchase is written down and its receipt becomes a FILE (docs/payments.md "The receipt is a file"), and only then is
    // the record of the waiting payment dropped. A payment another tab wrote down first is not written twice.
    let kept = false;
    try {
      if (!request.sku && (store.get(TIP_FOUND + scope) || {}).tx === out.tx) store.del(TIP_FOUND + scope);   // another tab found this one first: this press is told now
      writeDown(scope, { amount: String(choice.amount), rail: choice.rail, sku: request.sku || null, reason: request.reason, payeeId: receipt.payeeId, tx: out.tx, at: out.at }, receipt);
      await fileReceipt(paid, request, sheetData, appName || manifest.name);
      kept = true;
    } catch (e) { kept = !!e.spent; throw e; } finally { if (paid.filed) paid.filed(kept); }
    return out;
  }

  // entitled() and license() are keyed by appId, which is a free-text field
  // of an unsigned manifest — so they are gated exactly as charge() is: the
  // RUNNING bytes must verify for the identity that was paid. Otherwise any
  // GIF that copied a victim's appId could read its purchases and, through
  // license(), the transaction id sellers treat as the buyer's account. A
  // purchase is stored under the identity that was PAID and answers only to
  // an app signed by exactly that identity.
  async function paidIdentityFor(manifest, appBytes, sku, what) {
    if (!manifest || !manifest.capabilities || !manifest.capabilities.pay) {
      throw new Error('This app did not declare the "pay" capability.');
    }
    if (what !== 'purchases' && (typeof sku !== 'string' || !sku.trim())) throw new Error(what + '() needs a sku');
    const verdict = await verdictFor(manifest, appBytes);
    const elig = GifOS.charge.eligibility(verdict, manifest);
    if (!elig.allowed) throw new Error(elig.reason);
    return elig.identity && elig.identity.id;
  }
  function entitledTo(ent, identityId) {
    return !!ent && !!identityId && typeof ent.payeeId === 'string' && ent.payeeId === identityId;
  }
  async function entitled(manifest, sku, appBytes) {
    const who = await paidIdentityFor(manifest, appBytes, sku, 'entitled');
    if (!who) return false;
    if (!gifosMade(who)) return !!(await heldLine(manifest, appBytes, who, sku));   // a third-party sku: an evidenced line only
    return entitledTo(purse().entitlement(entScope(who, manifest.appId), sku), who);
  }

  // ---- THIRD-PARTY APP PERMISSIONS (js/gifos-app-perm.js; the Rights wall part 3) ----------------------------------
  // "No evidence, no hold": a third-party app's permission is a LINE {v, ns app:<signer>/<appId>:<word>, holderKey,
  // salt} kept here only with evidence rooted in its MAKER (a Base USDC payment to the signed address whose EIP-3009 nonce
  // is the line's hash, or the maker's own signature). A GifOS pay receipt is evidence only for GifOS's own apps
  // (gifosMade): GifOS is their maker. Each app reads ITS namespace only, and never a purchase.
  const gifosMade = (payeeId) => typeof payeeId === 'string' && payeeId.toLowerCase() === siteEnv().signer;   // GifOS's own apps (as isGifosSigner)
  // Stores: pay.right:<scope>:<word> -> {line, evidence} (held); pay.rightpend:<scope>:<word> -> a paid line waiting for its
  // chain read {line, evidence|null, share, payTo, network, until, payer}; pay.holder.seed. None travels (gifos-purse.js).
  const HOLDER_SEED = 'pay.holder.seed', RIGHT = 'pay.right:', RIGHT_PEND = 'pay.rightpend:';
  const MAX_WORDS = 256;   // words one app may hold on this computer (a hostile signed app cannot fill the store)
  // holderKeys(scope) -> {pub, sign(bytes)}: this person's key for ONE app (an HMAC of a device seed and the app's
  // scope), so two apps cannot link the person by key.
  const SEED_RE = /^[A-Za-z0-9+/]{43}=$/;
  async function holderKeys(scope) {
    let seed = store.get(HOLDER_SEED);
    if (typeof seed !== 'string' || !SEED_RE.test(seed)) {
      const r = new Uint8Array(32); crypto.getRandomValues(r);
      store.set(HOLDER_SEED, GifOS.std.b64(r));
      seed = store.get(HOLDER_SEED);   // two tabs racing: both use whichever seed the store kept
    }
    const k = await crypto.subtle.importKey('raw', GifOS.sign._b64ToBytes(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sub = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('gifos-app-holder\x00' + scope)));
    const kp = await GifOS.ed.keysFromSeed(sub);
    return { pub: GifOS.std.b64(kp.pubRaw), sign: (bytes) => GifOS.ed.sign(kp.priv, bytes) };
  }
  // a maker's files (gifos.key, gifos-revoked.json) are read only from a domain identity, never a mailbox's host
  const DOMAIN_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
  const chain = () => GifOS.baseNet.chain(GifOS.baseNet.active());
  // makerCtx(manifest, who, fixed?) -> the verifier's context from the signed manifest and the verified signer. fixed
  // {share, payTo}: a line paid earlier is checked against what was paid then (a later price or address leaves it held).
  async function makerCtx(manifest, who, fixed) {
    const pay = (manifest && manifest.pay) || {};
    let payTo = null; try { payTo = GifOS.charge.signedPayTo(manifest); } catch (e) { payTo = null; }   // pay.baseAddress (or the older pay.to), signed
    if (!makerKeyCache.has(who) && DOMAIN_RE.test(who)) {
      let k = null;
      try { const r = await fetch('https://' + who + '/gifos.key'); if (r.ok) { const t = (await r.text()).trim(); if (SEED_RE.test(t)) k = t; } } catch (e) {}
      if (k) makerKeyCache.set(who, k);   // a failed read is asked again next time
    }
    const keys = makerKeyCache.has(who) ? [makerKeyCache.get(who)] : [];
    for (const g of Array.isArray(pay.grantKeys) ? pay.grantKeys : []) if (typeof g === 'string' && SEED_RE.test(g)) keys.push(g);
    const leg = usdcLeg();
    return {
      signer: who, appId: manifest.appId, kinds: Array.isArray(pay.evidence) ? pay.evidence : undefined, makerKeys: keys,
      payTo: fixed && fixed.payTo ? fixed.payTo : payTo, network: leg.network, usdc: leg.asset,
      // the maker's share of the word's signed price (what reaches payTo after the 3% fee leg)
      price: (w) => {
        if (fixed && fixed.share) return fixed.share;
        const pr = pay.prices && pay.prices[w];
        return typeof pr === 'string' && /^[0-9]+$/.test(pr) && payTo ? String(x402Split(payTo, B.of(pr)).rest) : null;
      },
      revoked: await makerRevoked(who, keys),
      receipt: (tx) => chain().ask('eth_getTransactionReceipt', [tx]),
    };
  }
  const WORD_OK = (w) => typeof w === 'string' && /^[\w.\-]{1,64}$/.test(w);   // a word as js/gifos-app-perm.js names it
  const permKey = (scope, word) => RIGHT + scope + ':' + word;
  const pendKey = (scope, word) => RIGHT_PEND + scope + ':' + word;
  const heldWords = (scope) => store.keys().filter((k) => k.indexOf(RIGHT + scope + ':') === 0).map((k) => k.slice((RIGHT + scope + ':').length));
  const heldOf = (scope, word) => { const x = WORD_OK(word) ? store.get(permKey(scope, word)) : null; return x && x.line && x.evidence ? x : null; };
  // makerRevoked(who, keys) -> revoked(line) from the maker's SIGNED revoked list next to its key:
  // https://<signer>/gifos-revoked.json = {listJson, sig}, listJson {v:1, kind:'gifos-app-revoked', signer, nonces:[nonceHex(line)...], at},
  // sig by one of the maker's keys over GifOS.appPerm.REVOKED_TAG + listJson. No list (or none that verifies) revokes nothing:
  // the maker's own server, checking proofFor with the same list, is where a revocation is final. A list read is kept
  // for this page only when it answered (a 404 is an answer: no list); a failed read is asked again next time.
  const revokedCache = new Map(), makerKeyCache = new Map();
  async function makerRevoked(who, keys) {
    const AP = GifOS.appPerm;
    let set = revokedCache.get(who);
    if (!set && DOMAIN_RE.test(who)) {
      try {
        const r = await fetch('https://' + who + '/gifos-revoked.json');
        const w = r.ok ? await r.json() : null;
        const next = new Set();
        if (w && typeof w.listJson === 'string' && AP && await AP.verifyRevokedList(w.listJson, w.sig, keys, who)) for (const n of JSON.parse(w.listJson).nonces) next.add(String(n).toLowerCase());
        if (r.ok ? next.size || keys.length : r.status === 404) { set = next; revokedCache.set(who, set); }
      } catch (e) {}
    }
    return async (line) => !!set && set.has((await AP.nonceHex(line)).toLowerCase());
  }
  // dropRevoked(manifest, who, scope): held or waiting lines the maker has since revoked are dropped, before any answer
  async function dropRevoked(manifest, who, scope) {
    try {
      const ctx = await makerCtx(manifest, who);
      for (const k of store.keys()) {
        if (k.indexOf(RIGHT + scope + ':') !== 0 && k.indexOf(RIGHT_PEND + scope + ':') !== 0) continue;
        const x = store.get(k);
        if (x && x.line && await ctx.revoked(x.line)) store.del(k);
      }
    } catch (e) {}
  }
  // findPaid(line, p) -> the tx whose USDC AuthorizationUsed carries this line's nonce: a paid line is found on chain even
  // when the tab closed or the receipt never came. null: it was not paid and can never be any more (the chain's final
  // word, from two nodes). undefined: not known (nobody could look, or it may still be paid).
  async function findPaid(line, p) {
    const life = (GifOS.timings || {}).X402_AUTH_MAX_LIFE_S, at = Math.floor(Number((p && p.at) || 0) / 1000), end = Number(p && p.until);
    // no end: the wallet was never seen to answer, so nothing should have been sent; the hour after the start is looked through
    const got = await chain().authUse({ nonce: await GifOS.appPerm.nonceHex(line), payer: p && p.payer, all: true, since: (end || at) - life, until: end || at + 4 * life }).catch(() => ({}));
    return got.tx || (end && got.past >= 2 ? null : undefined);
  }
  // holdLine(manifest, who, x, fixed?) -> true when {line, evidence} is this app's, names this person's key for it, and the
  // evidence verifies; only its typed fields are kept. One app holds at most MAX_WORDS words here.
  async function holdLine(manifest, who, x, fixed) {
    const AP = GifOS.appPerm;
    if (!AP || !x || !x.line) return false;
    const line = AP.checkLine(x.line), n = line && AP.parseNs(line.ns), evidence = AP.evidenceOf(x.evidence);
    if (!n || !evidence || n.signer !== who || n.appId !== manifest.appId) return false;
    const scope = entScope(who, manifest.appId);
    if (line.holderKey !== (await holderKeys(scope)).pub) return false;   // key-bound: another person's line is not held here
    if (!heldOf(scope, n.word) && heldWords(scope).length >= MAX_WORDS) return false;
    if (!(await AP.verifyEvidence(line, evidence, await makerCtx(manifest, who, fixed)))) return false;
    store.set(permKey(scope, n.word), { line, evidence });
    return true;
  }
  // settlePending(manifest, who, scope, word): a paid line waiting for its chain read is held once the chain shows its
  // payment (by the receipt's tx, else found by its nonce); one whose authorization ran out unused is dropped (no money
  // moved, so the person may buy again). Returns the waiting record still kept, or null.
  async function settlePending(manifest, who, scope, word) {
    const pk = pendKey(scope, word), p = WORD_OK(word) ? store.get(pk) : null;
    if (!p || !p.line) return null;
    const fixed = { share: p.share, payTo: p.payTo };
    try {
      if (p.evidence && await holdLine(manifest, who, p, fixed)) { store.del(pk); return null; }
      const tx = await findPaid(p.line, p);
      if (tx && await holdLine(manifest, who, { line: p.line, evidence: { by: 'base-usdc', tx, network: p.network } }, fixed)) { store.del(pk); return null; }
      if (tx === null) { store.del(pk); return null; }   // the chain's final word: this money never moved
    } catch (e) {}
    return p;
  }
  async function heldLine(manifest, appBytes, who, word) {
    const scope = entScope(who, manifest.appId);
    await dropRevoked(manifest, who, scope);
    await settlePending(manifest, who, scope, word);
    return heldOf(scope, word);
  }
  // appRights(manifest, appBytes) -> what the app may ask about ITS OWN namespace: holderKey(), hold({line, evidence}),
  // can(word), all() -> [{word, by}], proofFor(word, challenge) -> {line, by, evidence, holderSig} (the maker verifies it).
  async function appRights(manifest, appBytes) {
    const who = await paidIdentityFor(manifest, appBytes, null, 'purchases');
    if (!who) throw new Error('this app is not signed by a verified identity');
    const scope = entScope(who, manifest.appId);
    await dropRevoked(manifest, who, scope);   // held or waiting lines the maker has revoked go first
    return Object.freeze({
      holderKey: async () => (await holderKeys(scope)).pub,
      hold: (x) => holdLine(manifest, who, x),
      can: async (word) => { if (!WORD_OK(word)) return false; await settlePending(manifest, who, scope, word); return !!heldOf(scope, word); },
      all: async () => heldWords(scope).filter((w) => heldOf(scope, w)).map((w) => ({ word: w, by: heldOf(scope, w).evidence.by })),
      proofFor: async (word, challenge) => {
        const x = heldOf(scope, word);
        if (!x || typeof challenge !== 'string' || challenge.length < 8 || challenge.length > 256) return null;
        const hk = await holderKeys(scope);
        return { line: x.line, by: x.evidence.by, evidence: x.evidence, holderSig: await GifOS.appPerm.holderSign(x.line, hk.sign, challenge) };
      },
    });
  }

  // ---- the receipt as a FILE ------------------------------------------------
  // A purchase materializes as a small App GIF in the Purchases folder: the
  // Worker's SIGNED receipt verbatim (any GifOS can re-verify it against
  // gifos.app's published key), plus a tiny self-describing viewer. Opening
  // it on any computer re-grants the entitlement there — that is the restore
  // story, with no account anywhere. It is deliberately a BEARER artifact:
  // sharing it is handing over your license identity (see license() below),
  // which is exactly what makes it a family act rather than distribution.
  const PENDING_KEY = 'gifos_pay_pending';   // fileIds awaiting desktop placement

  // The file's contents come from ONE builder (gifos-charge.js receiptFile)
  // shared with the pay Worker, which packs the same file for an agent's
  // purchase — the Worker's signed strings go in VERBATIM either way.
  // Best effort: it never unwinds a payment that happened.
  async function fileReceipt(paid, request, sheetData, appName) {
    try { await mintReceiptFile(paid, request, sheetData, appName); } catch (e) { try { console.warn('receipt file not minted:', e); } catch (e2) {} }
  }
  // One file per payment: its id comes from the transaction, so a second look files the same one again.
  async function mintReceiptFile(paid, request, sheetData, appName) {
    const { label, files } = GifOS.charge.receiptFile(paid.receipt, paid.receiptJson, paid.sig, {
      appName: appName || paid.receipt.appId,
      payingTo: sheetData && sheetData.payingTo,
    });
    const bytes = await GifOS.gif.encode(files, { accent: [255, 196, 57] });
    const fileId = 'file_receipt_' + String(paid.receipt.rail + (paid.receipt.tx || paid.receipt.orderId || paid.sig)).replace(/[^A-Za-z0-9]/g, '');
    await GifOS.store.putFile({ id: fileId, name: label + '.gif', bytes, kind: 'gif', isApp: true, appId: 'gifos-receipt', mime: 'image/gif' });
    // The desktop places icons, never this page (saveItem's monopoly): queue
    // the fileId; desktop.js drains it into the Purchases folder on its next
    // boot or focus (it listens for this key's storage event too).
    let q = []; try { q = JSON.parse(ls().getItem(PENDING_KEY) || '[]') || []; } catch (e) {}
    if (q.indexOf(fileId) < 0) q.push(fileId);
    ls().setItem(PENDING_KEY, JSON.stringify(q));
  }

  // A mounted GIF whose manifest says receipt:true passes its files here.
  // TRUST IS THE SIGNATURE, nothing else: the manifest and the viewer HTML
  // are attacker-editable bytes, but nothing is granted unless the embedded
  // receipt verifies against this site's published key — a forged or edited
  // receipt.json simply fails verification and grants nothing.
  async function ingestReceiptFiles(files) {
    const raw = files && files['receipt.json'];
    if (!raw) return null;
    const wrapped = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    const receipt = await verifyReceipt(wrapped.receiptJson, wrapped.sig);
    // A receipt grants a purchase only to the signer it names as paid. One
    // that names nobody grants nothing: it cannot say whose app it bought.
    if (typeof receipt.payeeId !== 'string' || !receipt.payeeId) throw new Error('this receipt names no signing identity — it cannot be registered');
    if (!payeeFits(receipt)) throw new Error('this receipt names one signer and pays another — it cannot be registered');
    if (receipt.sku && receipt.appId) {
      if (!usableAppId(receipt.appId)) throw new Error('this receipt names no usable app — it cannot be registered');
      if (txSpentOn(receipt.tx, entScope(receipt.payeeId, receipt.appId), receipt.sku)) throw new Error('that payment already bought something else on this computer — one payment, one purchase');
      if (gifosMade(receipt.payeeId)) purse().grant(entScope(receipt.payeeId, receipt.appId), receipt.sku, { tx: receipt.tx, amount: receipt.amount, rail: receipt.rail, at: receipt.at, payeeId: receipt.payeeId });
    }
    // A receipt brought to this computer is a payment this computer now
    // knows of, tip or purchase: it joins the ledger purchases() reads (once
    // per transaction; on the computer that paid it is already there).
    if (receipt.appId && usableAppId(receipt.appId) && receipt.tx && /^[0-9]+$/.test(String(receipt.amount || ''))) {
      recordOnce(entScope(receipt.payeeId, receipt.appId), { amount: String(receipt.amount), rail: receipt.rail || null, sku: receipt.sku || null, reason: null, payeeId: receipt.payeeId, tx: receipt.tx, at: Number.isFinite(receipt.at) ? receipt.at : null }, receipt);
    }
    return receipt;
  }

  // What a start shows for the puzzle while payments are very busy (gifos-net.js heldNow): the signed receipt of a payment
  // to GifOS itself of a dollar or more, out of this computer's Purchases folder.
  async function heldReceipt() {
    const st = GifOS.store;
    if (!st || !st.allItems || !st.getFile || !GifOS.gif) return null;
    for (const it of await st.allItems()) {
      if (!it || it.parent !== 'sys_purchases' || it.kind !== 'file' || !it.fileId) continue;
      try {
        const f = await st.getFile(it.fileId), arc = f && f.kind === 'gif' && f.bytes && await GifOS.gif.decode(f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes)), raw = arc && arc.files['receipt.json'];
        const w = raw && JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)), r = w && JSON.parse(w.receiptJson);
        if (r && gifosMade(r.payeeId) && B.cmp(B.of(r.amount), B.of(1000000)) >= 0) return { receiptJson: w.receiptJson, sig: w.sig };
      } catch (e) {}
    }
    return null;
  }
  (GifOS.payHeld = GifOS.payHeld || []).push(heldReceipt);

  // The app-facing LICENSE id: the receipt's transaction, stable and unique
  // per purchase, app-scoped by construction (the receipt names one appId).
  // The seller anchors whatever they like to it — a server account, a save
  // namespace, a room identity — which is what turns a shared receipt into a
  // shared IDENTITY rather than a free copy (docs/payments.md).
  async function license(manifest, sku, appBytes) {
    const who = await paidIdentityFor(manifest, appBytes, sku, 'license');
    if (!who) return null;
    if (!gifosMade(who)) return null;   // a third-party app proves a permission with rights.proofFor, never a transaction id
    const ent = purse().entitlement(entScope(who, manifest.appId), sku);
    return entitledTo(ent, who) && ent.tx ? String(ent.tx) : null;
  }

  // gifos.purchases(): THIS app's payments on this computer, read-only, from
  // the OS's own records (the ledger line every charge writes, tip or sku,
  // and the purchases restored from receipt files). Gated exactly like
  // entitled(): the running bytes must verify for the identity that was
  // paid, and only that identity's lines under this appId are read — never
  // another app's, never another signer's. No server call.
  //   -> [{ at, amount, currency, rail, sku, txs: [{ rail, id, role, verifyUrl }] }]
  // at is null for a record that never kept its date (old purchases).
  const PAYPAL_ACTIVITY = 'https://www.paypal.com/myaccount/activities';
  function purchaseOf(e) {
    const rail = typeof e.rail === 'string' && e.rail ? e.rail : null;
    const amount = /^[0-9]+$/.test(String(e.amount == null ? '' : e.amount)) ? String(e.amount) : null;
    let fee = null; try { fee = treasuryAddress(); } catch (x) {}
    const parts = GifOS.charge.receiptLegs({ rail, tx: e.tx, amount, payee: e.payee, network: e.network, legs: e.legs, orderId: e.orderId, feeCollected: e.feeCollected }, fee);
    // A line written before the chain was recorded is read on the chain this
    // computer pays on (the only one it has used for real money).
    let net = parts.network;
    if (!net && parts.kind === 'chain') { try { net = GifOS.baseNet.active().caip; } catch (x) {} }
    const url = (tx) => parts.kind === 'chain' ? ((GifOS.baseNet && GifOS.baseNet.txUrl) ? GifOS.baseNet.txUrl(net, tx) : null)
      : parts.kind === 'paypal' ? PAYPAL_ACTIVITY : null;
    return {
      at: Number.isFinite(e.at) ? e.at : null,
      amount,
      currency: rail === 'x402' || rail === 'transfer' ? 'USDC' : 'USD',
      rail,
      sku: typeof e.sku === 'string' && e.sku ? e.sku : null,
      txs: parts.legs.map((l) => ({ rail, id: String(l.tx), role: l.role, verifyUrl: url(l.tx) })),
    };
  }
  async function purchases(manifest, appBytes) {
    const who = await paidIdentityFor(manifest, appBytes, null, 'purchases');
    if (!who || !usableAppId(manifest.appId)) return [];
    const scope = entScope(who, manifest.appId), p = purse();
    const out = [], seen = new Set();
    for (const e of p.history(scope)) {
      if (!e || (e.payeeId != null && e.payeeId !== who)) continue;
      if (e.tx) seen.add(e.rail + '|' + e.tx);
      out.push(purchaseOf(e));
    }
    // A purchase restored or granted before its ledger line existed.
    for (const sku of p.entitlements(scope)) {
      const ent = p.entitlement(scope, sku);
      if (!entitledTo(ent, who) || (ent.tx && seen.has(ent.rail + '|' + ent.tx))) continue;
      out.push(purchaseOf(Object.assign({}, ent, { sku })));
    }
    // Oldest first; undated records lead.
    return out.sort((a, b) => (a.at == null ? -1 : a.at) - (b.at == null ? -1 : b.at));
  }

  // Purchases recorded before 2026-09-29 sit under a bare appId
  // (pay.ent:<appId>:<sku>) that nothing reads any more; they are removed
  // rather than left as keys no screen can show or delete.
  try { for (const k of store.keys()) if (/^pay\.ent:[^/:]+:/.test(k)) store.del(k); } catch (e) {}

  // At boot: record anything an agent paid while this page was closed.
  if (root.document && typeof setTimeout === 'function') setTimeout(() => {
    resumeAgentOffers().catch(() => {});
    resumePaypalOrders().catch(() => {});
    resumeX402().catch(() => {});
  }, 1500);

  function annotatePayError(e) {
    const msg = String((e && e.message) || e);
    if (msg.indexOf('DECLINED_BY_USER') !== -1) return e;
    if (e && e.storeRail === 'appPay') return e;   // the apps' "sorry" stands alone: it is no failed payment
    if (!GifOS.charge || msg.indexOf(GifOS.charge.SUPPORT_EMAIL) !== -1) return e;
    return new Error(msg + ' ' + GifOS.charge.paymentSupportText());
  }
  // In the GifOS Meet apps the store rail (gifos-store-rail.js) is the ONLY
  // rail, and it sells only GifOS's own plans and pass (Nathan 2026-11-13).
  // An app in the meeting that asks to be paid (the person's own GIF, or one
  // someone else runs) gets the rail's friendly "sorry" dialog and the same
  // words as its error. No other rail, sheet or wallet is ever built.
  async function chargeInApp() {
    const rail = GifOS.storeRail;
    try { await rail.sorry(); } catch (e) {}
    const e = new Error(rail.appPayText()); e.storeRail = 'appPay'; throw e;
  }
  async function charge(manifest, appBytes, req, appName) {
    // No money moves over Remote Control (js/remotectl/aware.js refuse): the person pays at the device in their hand.
    if (GifOS.remoteCtl.refuse('pay')) throw new Error('Payments are not available over Remote Control. Do this at your computer.');   // fail closed without the refusals
    try {
      if (GifOS.storeRail && GifOS.storeRail.present()) return await chargeInApp();
      return await chargeImpl(manifest, appBytes, req, appName);
    } catch (e) {
      throw annotatePayError(e);
    }
  }

  GifOS.payBroker = {
    charge, entitled, license, purchases, appRights, ingestReceiptFiles, resumeAgentOffers, resumePaypalOrders, resumeX402, showSheet,
    PENDING_KEY,
    // The Settings surface reads and writes through these — the panel owns no
    // storage of its own.
    purse, maxAmountFor, setMaxAmount, fmtUsd, entScope,
    DEFAULT_MAX, WORKER_KEY, POLICY_KEY,
    // The permission sheet lists rails through this, so one rule serves both.
    PAYPAL_PARTNER, offeredRails,
    // The same payment service and key, for anything else that needs them.
    workerBase, verifyReceipt,
    // pure, for the unit tier: the split and the words the sheet shows
    x402Split, approvalWords,
  };
})(typeof window !== 'undefined' ? window : globalThis);
