/*
 * gifos-charge.js — may this app take money, from whom, and how much?
 * Layer: Core (files.json "pay").
 *
 * The SELLING direction (docs/payments.md §Apps that sell): an app asks its own
 * user for payment — unlock, per-item, tip, subscription — and the money goes
 * to the app's AUTHOR.
 *
 * PURE. Every function here is a decision over data that is handed to it: the
 * signature verdict, the manifest, the request, the policy. It performs no I/O,
 * touches no wallet, and cannot move a cent. That is deliberate — it means the
 * rules that decide whether money may move are unit tested in milliseconds,
 * with no chain, no network and no credentials (docs/payments-testing.md).
 *
 * Attaches to `GifOS.charge`.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.charge) return;

  // The network is gifos-base-net.js's (Base mainnet on the OS page). This
  // pin is only for a process that loads this file without it (unit tests). An app cannot ask to be paid on mainnet:
  // the manifest's chain must equal the network the OS already selected.
  // Money arithmetic goes through the shared exact-integer layer (native BigInt where it exists).
  const B = GifOS.big || require('./gifos-bignum.js');
  const CHAIN = 'eip155:84532';       // Base Sepolia
  const CHAIN_NAME = 'Base Sepolia';
  function chainNow() {
    if (GifOS.baseNet && typeof GifOS.baseNet.active === 'function') {
      const n = GifOS.baseNet.active();
      return { caip: n.caip, name: n.name };
    }
    return { caip: CHAIN, name: CHAIN_NAME };
  }
  const MAX_REASON = 140;
  const MAX_SKU = 64;

  // The words a person reads (refusals, the receipt) live in i18n/<locale>/charge.json.
  // The English given here is what shows before the catalog lands or on a page
  // without the loader. Messages for the app's AUTHOR (manifest shape errors)
  // stay English: they name manifest fields, not anything a buyer sees.
  const tr = (key, en, p) => {
    const I = GifOS.i18n;
    if (I && I.has(key)) return I.t(key, p);
    return String(en).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? p[k] : m));
  };
  if (GifOS.i18n && GifOS.i18n.load) GifOS.i18n.load('charge');

  const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

  // ---- WHICH RAILS THE AUTHOR ALLOWS, out of the SIGNED manifest --------------
  // capabilities.pay is the author's own word on how they may be paid, and it
  // sits inside the signature's content hash like everything else in the
  // manifest:
  //   "pay": true                       -> PayPal only
  //   "pay": ["x402", "transfer", …]    -> exactly the rails listed
  // Anything else — an empty list, an unknown name, a duplicate, a chain rail
  // listed with no manifest.pay.to to pay — is a malformed manifest, refused
  // outright: a typo must never silently widen or empty what the author meant.
  // The OS sheet draws only these rails and the pay Worker refuses every other
  // one, so a buyer who skips the sheet cannot pay over a rail the author
  // turned down.
  const RAILS = ['paypal', 'x402', 'transfer', 'fednow', 'mpp'];
  const CHAIN_RAILS = ['x402', 'transfer'];
  function railsAllowed(manifest) {
    const p = manifest && manifest.capabilities && manifest.capabilities.pay;
    if (p === true) return ['paypal'];
    const shape = 'capabilities.pay must be true (PayPal only) or a list of payment methods from: ' + RAILS.join(', ');
    if (!Array.isArray(p) || !p.length) throw new Error(shape);
    const out = [];
    for (const r of p) {
      if (RAILS.indexOf(r) === -1) throw new Error('capabilities.pay names an unknown payment method "' + String(r).slice(0, 32) + '" — ' + shape);
      if (out.indexOf(r) !== -1) throw new Error('capabilities.pay lists "' + r + '" twice');
      out.push(r);
    }
    const chain = out.filter((r) => CHAIN_RAILS.indexOf(r) !== -1);
    if (chain.length) {
      try { signedPayTo(manifest); }
      catch (e) {
        if (/not an address|does not match/.test(e.message)) throw e;
        throw new Error('capabilities.pay allows ' + chain.join(' and ') + ' but manifest.pay.to names no address to pay');
      }
    }
    return out;
  }

  // The seller's Base address, from the signed manifest and nowhere else.
  // pay.baseAddress is the field; pay.to is the older name. Both sit in
  // manifest.json, so the app signature covers them. If both are present
  // they must be the same address. Invalid, missing, or mismatched is a
  // refusal — never a guess, never a caller-supplied substitute.
  function signedPayTo(manifest) {
    const pay = manifest && manifest.pay;
    if (!pay || typeof pay !== 'object' || Array.isArray(pay)) {
      throw new Error('this app declares no payee (manifest.pay), so it cannot be paid');
    }
    const present = (v) => v !== undefined && v !== null && v !== '';
    const base = present(pay.baseAddress) ? pay.baseAddress : null;
    const to = present(pay.to) ? pay.to : null;
    if (base == null && to == null) throw new Error('manifest.pay names no Base address to pay');
    if (base != null && !isAddress(base)) throw new Error('manifest.pay.baseAddress is not an address');
    if (to != null && !isAddress(to)) throw new Error('manifest.pay.to is not an address');
    if (base != null && to != null && base.toLowerCase() !== to.toLowerCase()) {
      throw new Error('manifest.pay.baseAddress does not match manifest.pay.to');
    }
    return base != null ? base : to;
  }

  // ---- the CHAIN payee, out of the SIGNED manifest ---------------------------
  // manifest.pay = { baseAddress: "0x…", to: "0x…", chain: "eip155:84532" }
  // baseAddress (or the older `to`) is OPTIONAL since the
  // PayPal rail (below) derives its payee from the signing identity and needs
  // no field at all. When the block IS present it is covered by the app
  // signature's content hash — editing it breaks the signature, which is what
  // makes `eligibility()` below meaningful. Absent block = no chain rail;
  // MALFORMED block = refused outright (a wrong address is never "no rail").
  // ---- THE PRICE of each sku, out of the SIGNED manifest -----------------------
  // manifest.pay.prices = { "<sku>": "<USDC base units>" }. A sku UNLOCKS
  // something, so what it costs is the author's word, signed like the payee:
  // without it the amount was whatever the request said, and a buyer who
  // skipped the sheet could post the author's own proof with amount "1" and
  // hold a genuine receipt for a $20 sku. A charge that names a sku must
  // name one the manifest prices, at exactly that price — on the OS sheet
  // and again at the pay Worker. A TIP names no sku and may be any amount.
  function pricesOf(manifest) {
    const pay = manifest && manifest.pay;
    const p = pay && typeof pay === 'object' ? pay.prices : undefined;
    if (p === undefined) return {};
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('manifest.pay.prices must be an object of sku -> price in base units');
    const out = Object.create(null);
    for (const sku of Object.keys(p)) {
      if (!sku || sku.length > MAX_SKU || !/^[\w.\-:]+$/.test(sku) || sku in Object.prototype) throw new Error('manifest.pay.prices names a sku that is not a short plain identifier');
      const v = p[sku];
      if (typeof v !== 'string' || !/^[0-9]+$/.test(v) || B.sign(B.of(v)) <= 0) throw new Error('manifest.pay.prices["' + sku + '"] must be a positive decimal integer string of base units ($1 = "1000000")');
      out[sku] = v;
    }
    return out;
  }
  // The amount a sku must be charged at, or a refusal.
  function priceFor(prices, sku, amount) {
    const price = prices && Object.prototype.hasOwnProperty.call(prices, sku) ? prices[sku] : undefined;
    if (price === undefined) throw new Error(tr('charge.error.noPrice', 'this app\u2019s signed manifest sets no price for "{sku}" (manifest.pay.prices), so it cannot be sold', { sku }));
    if (String(amount) !== price) throw new Error(tr('charge.error.wrongPrice', '"{sku}" costs {price} in this app\u2019s signed manifest, not {amount}', { sku, price, amount: String(amount) }));
    return price;
  }

  function payeeOf(manifest) {
    const pay = manifest && manifest.pay;
    if (!pay || typeof pay !== 'object') throw new Error(tr('charge.error.noPayee', 'this app declares no payee (manifest.pay), so it cannot be paid'));
    const to = signedPayTo(manifest);
    const net = chainNow();
    if (pay.chain && pay.chain !== net.caip) throw new Error('manifest.pay.chain "' + pay.chain + '" is refused — this build pays on ' + net.name + ' only');
    return { to, chain: net.caip };
  }

  // The broker's only way to choose a payee. `claimed` is anything a request
  // or a sheet might say. It is accepted only when it IS the signed address.
  // A missing claim returns the signed address; it never invents one.
  function assertSignedPayTo(manifest, claimed) {
    let signed = null;
    try { signed = payeeOf(manifest); } catch (e) { signed = null; }
    if (claimed == null || claimed === '') {
      if (!signed) throw new Error('this app declares no Base address to pay');
      return signed;
    }
    if (!signed || typeof claimed !== 'string' || !isAddress(claimed) || claimed.toLowerCase() !== signed.to.toLowerCase()) {
      throw new Error('refusing a payee that is not the signed manifest address');
    }
    return signed;
  }

  // ---- the FIAT payee, DERIVED from the signing identity ---------------------
  // THE PAYEE RULE (docs/payments.md): signed by an email -> that email is the
  // PayPal payee; signed by a domain -> payments@<domain>. Nothing is declared,
  // so nothing can be tampered with — redirecting revenue means taking over
  // the signing identity itself. Derives ONLY from a verified identity:
  // deriving from an unverified one would pay whoever forged it.
  function paypalPayeeOf(identity) {
    const id = identity || {};
    if (id.verified !== true) throw new Error('the fiat payee derives from a VERIFIED signing identity only');
    if (id.type === 'email') return id.id;
    if (id.type === 'domain') return 'payments@' + id.id;
    throw new Error('unknown signing identity type "' + id.type + '" — no payee can be derived');
  }

  // ---- may this app charge at all? -------------------------------------------
  // Takes the RESULT of GifOS.sign.verify(bytes) — not the bytes — so this
  // stays pure and network-free. verify() itself fetches the author's published
  // key; that is the caller's job, once, before asking this.
  //
  // The refusals are absolute. An unsigned or tampered app does not get a
  // scary-coloured warning and a Pay button; it cannot charge.
  function eligibility(verdict, manifest) {
    const v = verdict || {};
    if (v.status === 'unsigned') {
      return { allowed: false, reason: tr('charge.refuse.unsigned', 'This app is not signed, so there is no verified author to pay. Unsigned apps cannot take payments.') };
    }
    if (v.status === 'tampered') {
      return { allowed: false, reason: v.detail
        ? tr('charge.refuse.tamperedDetail', 'This app has been changed since it was signed ({detail}). Its payee cannot be trusted, so it cannot take payments.', { detail: v.detail })
        : tr('charge.refuse.tampered', 'This app has been changed since it was signed. Its payee cannot be trusted, so it cannot take payments.') };
    }
    if (v.status !== 'valid') {
      return { allowed: false, reason: tr('charge.refuse.unverified', 'This app’s signature could not be verified, so it cannot take payments.') };
    }
    // The author's published key is not the one we pinned when we first saw
    // them. That is either an honest key rotation or an identity takeover, and
    // nothing here can tell which — so it is refused rather than guessed at.
    if (v.keyChanged) {
      return { allowed: false, reason: tr('charge.refuse.keyChanged', 'The signing key published by {id} has changed since this computer last saw it. Payments are refused until that is resolved.', { id: v.id }) };
    }
    const identity = { id: v.id, type: v.type, verified: true, signedAt: v.ts || null };
    // The chain rail rides on manifest.pay, and the block is optional — but a
    // block that is PRESENT and wrong is a refusal, never a silent "no rail".
    // (A pay block that carries only prices names no chain payee at all.)
    let payee = null;
    if (manifest && manifest.pay != null && (typeof manifest.pay !== 'object' || manifest.pay.to !== undefined || manifest.pay.baseAddress !== undefined || manifest.pay.chain !== undefined)) {
      try { payee = payeeOf(manifest); } catch (e) { return { allowed: false, reason: e.message }; }
    }
    let prices;
    try { prices = pricesOf(manifest); } catch (e) { return { allowed: false, reason: e.message }; }
    // The author's own list of rails. Malformed is a refusal, not a guess.
    let rails;
    try { rails = railsAllowed(manifest); } catch (e) { return { allowed: false, reason: e.message }; }
    // The fiat rail derives from the identity that just verified. It cannot
    // fail for a valid identity, but guard anyway rather than half-answer.
    let paypal = null;
    try { paypal = paypalPayeeOf(identity); } catch (e) { return { allowed: false, reason: e.message }; }
    return {
      allowed: true,
      rails,                       // the author's allowed rails, in their order
      prices,                      // the author's signed price per sku
      payee,                       // chain rail: { to, chain } | null
      paypal,                      // fiat rail: the derived PayPal payee email
      // What the human is shown. An address means nothing to a person; the
      // verified identity is the thing they can judge (docs/payments.md).
      identity,
    };
  }

  // ---- the request the app made ----------------------------------------------
  // policy: { maxAmount: string, entitled: (sku)=>bool, prices: {sku: units} }
  const alreadyBought = (sku) => tr('charge.error.alreadyBought', 'already purchased on this computer ({sku})', { sku });
  function validateRequest(req, policy) {
    const r = req || {}, p = policy || {};
    const out = { kind: 'charge' };

    if (r.sku != null) {
      if (typeof r.sku !== 'string' || !r.sku.trim() || r.sku.length > MAX_SKU || !/^[\w.\-:]+$/.test(r.sku)) {
        throw new Error('sku must be a short plain identifier (letters, digits, . - _ :)');
      }
      out.sku = r.sku;
    }

    if (typeof r.reason !== 'string' || !r.reason.trim()) throw new Error('a charge must say what it is for (reason)');
    if (r.reason.length > MAX_REASON) throw new Error('reason is too long to show honestly (max ' + MAX_REASON + ' chars)');
    out.reason = r.reason.trim();

    // Tips: the app suggests, the human decides. No sku, so nothing is unlocked.
    out.editable = !!r.editable;
    if (out.editable && out.sku) throw new Error('an editable (tip) amount cannot also unlock a sku — a tip buys nothing');

    if (typeof r.amount !== 'string' || !/^[0-9]+$/.test(r.amount)) {
      throw new Error('amount must be a decimal integer string of base units (no floats on money)');
    }
    const amount = B.of(r.amount);
    if (B.sign(amount) <= 0) throw new Error('amount must be positive');
    // A sku is sold at the author's SIGNED price, or not at all.
    if (out.sku) priceFor(p.prices, out.sku, r.amount);
    const cap = B.of(p.maxAmount || 0);
    if (B.sign(cap) <= 0) throw new Error(tr('charge.error.noCeiling', 'no spending ceiling is set for this app — nothing may be charged'));
    if (B.gt(amount, cap)) throw new Error(tr('charge.error.overCeiling', 'this app asked for {amount} but its ceiling is {ceiling}', { amount: fmtUsdUnits(amount), ceiling: fmtUsdUnits(cap) }));
    out.amount = amount;

    // Already bought? Say so instead of charging twice for the same thing.
    if (out.sku && typeof p.entitled === 'function' && p.entitled(out.sku)) {
      throw new Error(alreadyBought(out.sku));
    }
    return out;
  }

  // ---- what the human is shown, BEFORE any passkey prompt --------------------
  // A WebAuthn dialog says only "use your passkey". This is the trusted display.
  // accepted: the Worker's answer to "which of these can you process right
  // now?" (registry, onboarding, configured providers) — a map rail -> true,
  // or undefined to skip that narrowing (tests, and the pure shape).
  // What the author leg's nonce of a USDC payment is the SHA-256 of: the purchase, and the secret claim the payment service
  // gave its sheet. The page signs with it and the payment service derives it again, so a payment whose answer was lost is
  // known on chain as this purchase and nothing else.
  function settleNonceText(claim, p) {
    return ['gifos-x402-nonce', claim, p.type, p.id, p.appId, p.sku == null ? '' : p.sku, p.amount].join('\x00');
  }
  function sheet(elig, request, appName, accepted) {
    const allow = (r) => (elig.rails || []).indexOf(r) !== -1 && (!accepted || accepted[r] === true);
    return {
      app: appName || '',
      payingTo: elig.identity.id,
      payingToType: elig.identity.type,
      verified: true,
      // The rails this app can be paid on: the ones its AUTHOR allowed in the
      // signed manifest, narrowed to the ones the Worker can process now. The
      // sheet renders a button per rail — never a rail with a null payee.
      rails: {
        paypal: allow('paypal') ? (elig.paypal || null) : null,
        x402: allow('x402') && elig.payee ? { address: elig.payee.to, chain: chainNow().name } : null,
        // The universal rail: send exactly X to the signed payee, from ANY
        // self-custody wallet (RockWallet included) — same address authority
        // as x402, no connection needed.
        transfer: allow('transfer') && elig.payee ? { address: elig.payee.to, chain: chainNow().name } : null,
        // FedNow rides the verified identity like PayPal does; whether that
        // identity is REGISTERED with the provider is the Worker's answer.
        fednow: allow('fednow') ? { identity: elig.identity.id } : null,
        // The AGENT rail: the sheet hands the person a checkout link for
        // their AI agent (Stripe Link); they approve in the Link app.
        mpp: allow('mpp') ? { identity: elig.identity.id } : null,
      },
      // Back-compat fields (address/chain) kept while the x402 rail is the
      // only on-chain one; prefer rails.* in new code.
      address: elig.payee ? elig.payee.to : null,
      chain: chainNow().name,
      amount: String(request.amount),
      editable: !!request.editable,
      reason: request.reason,
      sku: request.sku || null,
      unlocks: !!request.sku,
    };
  }

  // ---- the receipt the OS records, and hands back ---------------------------
  function receipt(sheetData, txId, atMs, rail) {
    rail = rail || 'x402';                  // 'paypal' | 'x402' | 'transfer' | 'fednow' | 'mpp'
    const onChain = rail === 'x402' || rail === 'transfer';
    return {
      ok: true,
      rail,
      amount: sheetData.amount,
      chain: onChain ? chainNow().caip : null,
      payee: onChain ? sheetData.address
        : rail === 'paypal' ? ((sheetData.rails && sheetData.rails.paypal) || null)
        : null,                             // fednow: the bank account is the provider's business, not the app's
      payeeId: sheetData.payingTo,
      sku: sheetData.sku,
      reason: sheetData.reason,
      tx: txId || null,
      at: atMs || null,
    };
  }

  // A decline is a NORMAL outcome, not an error condition. Apps must handle it.
  const DECLINED = 'DECLINED_BY_USER';

  // ---- the receipt as a FILE: what goes in it ---------------------------------
  // A purchase materializes as a small App GIF (docs/payments.md §The receipt
  // is a FILE): the Worker's SIGNED receipt verbatim plus a tiny self-
  // describing viewer. ONE builder, because two things mint it — the OS
  // page after a browser purchase (gifos-pay-broker.js) and the pay Worker
  // after an agent's purchase (/receipt/file), and a file that opened one
  // way and not the other would be a bug nobody could see. Pure: returns
  // the files map and the label; the caller packs it with GifOS.gif.encode.
  const CENT_UNITS = B.of(10000);
  function fmtUsdUnits(units) {
    const n = B.of(units);
    const cents = B.div(n, CENT_UNITS), sub = B.mod(n, CENT_UNITS);
    let out = '$' + B.div(cents, 100) + '.' + B.str(B.mod(cents, 100)).padStart(2, '0');
    if (B.sign(sub) !== 0) out += ' (+' + sub + ' millionths)';
    return out;
  }
  const escHtml = (s) => GifOS.std.escapeHtml(s);
  // People write here. payments@<domain> is the PayPal payee and is not a contact address.
  // Static HTML repeats this same address; this constant is the one the payment UI uses.
  const SUPPORT_EMAIL = 'support@gifos.app';
  function paymentSupportText() { return tr('charge.support.text', 'Questions about this payment? {email}', { email: SUPPORT_EMAIL }); }
  function paymentSupportHtml() {
    const link = '\u0001';
    return escHtml(tr('charge.support.text', 'Questions about this payment? {email}', { email: link }))
      .replace(link, '<a href="mailto:' + escHtml(SUPPORT_EMAIL) + '">' + escHtml(SUPPORT_EMAIL) + '</a>');
  }
  // Getters, so the words follow the language at the moment they are read.
  const PAID_BY = {
    get paypal() { return tr('charge.paidBy.paypal', 'by PayPal'); },
    get x402() { return tr('charge.paidBy.x402', 'in USDC ({chain})', { chain: chainNow().name }); },
    get transfer() { return tr('charge.paidBy.transfer', 'in USDC (wallet transfer)'); },
    get fednow() { return tr('charge.paidBy.fednow', 'by bank transfer (FedNow)'); },
    get mpp() { return tr('charge.paidBy.mpp', 'by card, through an AI agent (Stripe Link)'); },
  };
  // ---- a receipt's transactions, leg by leg ----------------------------------
  // receiptLegs(receipt, feeAddress) -> { kind, network, legs: [{ role, amount, tx }] }
  //   kind 'chain'  : USDC on chain (x402, transfer); each leg is checkable on
  //                   that chain's explorer (gifos-base-net.js txUrl).
  //   kind 'paypal' : the PayPal capture and order ids; no public explorer.
  //   kind 'other'  : ids shown as they are (FedNow, an AI agent's payment).
  // role: 'creator' | 'fee' | 'tx' (unmatched: shown as Transaction k).
  // The legs come from the receipt's OWN data: a receipt that names its
  // legs (legs: [{role, tx, amount}]) is read as written. One that has only
  // the Worker's "creatorTx,feeTx" string (pay/src/core.js settle: txs[i]
  // is leg i, author first) is matched by the 97/3 rule against its amount
  // and payee; a string that does not fit the rule stays unlabeled.
  const RECEIPT_FEE_BPS = B.of(300);
  const isTxHash = (h) => /^0x[0-9a-fA-F]{64}$/.test(String(h || ''));
  function receiptLegs(receipt, feeAddress) {
    const r = receipt || {};
    const ids = String(r.tx == null ? '' : r.tx).split(',').map((x) => x.trim()).filter(Boolean);
    if (r.rail === 'paypal') {
      const legs = ids.map((tx) => ({ role: 'tx', amount: null, tx }));
      if (r.orderId && ids.indexOf(String(r.orderId)) < 0) legs.push({ role: 'order', amount: null, tx: String(r.orderId) });
      return { kind: 'paypal', network: null, legs };
    }
    if (r.rail !== 'x402' && r.rail !== 'transfer') return { kind: 'other', network: null, legs: ids.map((tx) => ({ role: 'tx', amount: null, tx })) };
    const network = typeof r.network === 'string' ? r.network : null;
    if (Array.isArray(r.legs) && r.legs.length && r.legs.every((l) => l && isTxHash(l.tx))) {
      return { kind: 'chain', network, legs: r.legs.map((l) => ({ role: l.role === 'creator' || l.role === 'fee' ? l.role : 'tx', amount: /^[0-9]+$/.test(String(l.amount)) ? String(l.amount) : null, tx: l.tx })) };
    }
    const plain = { kind: 'chain', network, legs: ids.map((tx) => ({ role: 'tx', amount: null, tx })) };
    if (!ids.every(isTxHash) || !/^[0-9]+$/.test(String(r.amount || ''))) return plain;
    const amount = B.of(r.amount);
    const toFee = !!feeAddress && String(r.payee || '').toLowerCase() === String(feeAddress).toLowerCase();
    const fee = r.rail === 'transfer' || r.feeCollected === false || toFee ? B.ZERO : B.div(B.mul(amount, RECEIPT_FEE_BPS), 10000);
    if (B.sign(fee) === 0 && ids.length === 1) return { kind: 'chain', network, legs: [{ role: 'creator', amount: B.str(amount), tx: ids[0] }] };
    if (B.sign(fee) > 0 && ids.length === 2) return { kind: 'chain', network, legs: [{ role: 'creator', amount: B.str(B.sub(amount, fee)), tx: ids[0] }, { role: 'fee', amount: B.str(fee), tx: ids[1] }] };
    return plain;
  }

  function receiptViewerHtml(receipt, opts) {
    const row = (k, v) => '<div class="r"><span>' + escHtml(k) + '</span><b>' + escHtml(v) + '</b></div>';
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + escHtml(tr('charge.receipt.title', 'GifOS Receipt')) + '</title><style>' +
      'body{font:15px/1.55 system-ui,-apple-system,sans-serif;background:#14141f;color:#e8e8f4;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:1rem}' +
      'main{max-width:22rem;width:100%;background:#0e0e17;border:1px solid #23233a;border-radius:.8rem;padding:1.1rem 1.2rem}' +
      'h1{font-size:1.1rem;margin:0 0 .2rem}.sub{color:#9a9ab5;font-size:.82rem;margin:0 0 .9rem}' +
      '.r{display:flex;justify-content:space-between;gap:.8rem;margin:.3rem 0;font-size:.9rem}.r span{color:#9a9ab5}' +
      '.r b{text-align:right;word-break:break-all;font-weight:600}' +
      '.foot{color:#9a9ab5;font-size:.78rem;margin-top:.9rem;border-top:1px solid #23233a;padding-top:.7rem}' +
      '</style></head><body><main>' +
      '<h1>🧾 ' + escHtml(opts.appName || receipt.appId || '') + '</h1>' +
      '<p class="sub">' + (receipt.sku
        ? escHtml(tr('charge.receipt.purchase', 'Purchase — unlocks {sku}', { sku: '\u0001' })).replace('\u0001', '<b>' + escHtml(receipt.sku) + '</b>')
        : escHtml(tr('charge.receipt.tip', 'Tip — thank you!'))) + '</p>' +
      row(tr('charge.receipt.amount', 'Amount'), fmtUsdUnits(receipt.amount)) +
      row(tr('charge.receipt.paid', 'Paid'), PAID_BY[receipt.rail] || String(receipt.rail || '')) +
      (opts.payingTo ? row(tr('charge.receipt.to', 'To'), opts.payingTo) : '') +
      row(tr('charge.receipt.when', 'When'), receipt.at ? ((root.GifOS && root.GifOS.i18n) ? root.GifOS.i18n.fmt.dateTime(receipt.at) : new Date(receipt.at).toLocaleString()) : '') +
      row(tr('charge.receipt.transaction', 'Transaction'), String(receipt.tx || '')) +
      '<p class="foot">' + escHtml(tr('charge.receipt.proof', 'This file IS the proof: it carries a receipt signed by gifos.app, and opening it on any GifOS computer verifies the signature and registers the purchase there. Sharing it shares your license — the app treats whoever holds this receipt as the same buyer (same saves, same identity). Keep it with your backups.')) + '</p>' +
      '<p class="foot" id="gifos-pay-support">' + paymentSupportHtml() + '</p>' +
      '</main></body></html>';
  }
  // receipt: the PARSED receipt; receiptJson/sig: the Worker's signed strings,
  // which go in VERBATIM — verification is byte-exact, nothing may reformat them.
  function receiptFile(receipt, receiptJson, sig, opts) {
    const o = opts || {};
    const who = o.appName || receipt.appId;
    const label = receipt.sku
      ? tr('charge.receipt.labelSku', 'Receipt — {app} — {sku}', { app: who, sku: receipt.sku })
      : tr('charge.receipt.labelTip', 'Receipt — {app} — tip', { app: who });
    return {
      label,
      files: {
        'manifest.json': JSON.stringify({
          gifos: '1.0', appId: 'gifos-receipt', name: label, entry: 'index.html',
          receipt: true,                     // the mount hook's cue to ingest
          accent: [255, 196, 57],
        }),
        'receipt.json': JSON.stringify({ receiptJson, sig }),
        'index.html': receiptViewerHtml(receipt, o),
      },
    };
  }

  GifOS.charge = {
    CHAIN, CHAIN_NAME, DECLINED, PAID_BY,
    RAILS, railsAllowed, pricesOf, priceFor,
    payeeOf, signedPayTo, assertSignedPayTo, paypalPayeeOf, eligibility, validateRequest, alreadyBought, sheet, settleNonceText, receipt, receiptFile, receiptLegs,
    SUPPORT_EMAIL, paymentSupportText, paymentSupportHtml,
  };
})(typeof window !== 'undefined' ? window : globalThis);
