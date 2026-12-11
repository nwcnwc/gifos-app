/*
 * gifos-onramp.js — buy USDC into the user's Base Account.
 * Layer: Core (files.json "pay").
 *
 * Coinbase CDP Onramp v2, headless Order API:
 *   POST https://api.cdp.coinbase.com/platform/v2/onramp/orders
 * Guest checkout is Apple Pay, funded by a debit card. US phone numbers
 * only. The minimum is $5. Email and phone must already be verified; this
 * file refuses to order without that proof. The proof comes from the
 * deployment's verifier (configure({ verify })), never from the person
 * typing a time. The destination is the user's
 * Base Account address, on the network gifos-base-net.js already selected
 * (Base mainnet on the OS page). GifOS holds no key.
 *
 * Credentials are a slot, empty in this build. Configure one later:
 *   configure({ sessionTokenUrl }) — POST that URL, it returns { token }.
 *     The CDP key stays on that server.
 *   configure({ cdpKey }) — a bearer token, for a later deploy. Nothing
 *     here ships a real key, and the token is never copied into the page.
 *   configure({ verify }) — async ({ email, phoneNumber }) => { emailVerifiedAt
 *     or emailVerificationId, phoneNumberVerifiedAt }, after the deployment
 *     has verified both (its own codes, its own server).
 *
 * available() says whether Add USDC can complete here: configured, a
 * verifier, and a payment method this device has (Apple Pay needs
 * ApplePaySession). Where it cannot, the sheets do not offer it.
 *
 * The top-up sheet is OS UI (the trusted sheet), and the USDC balance is
 * an eth_call against the active network's USDC, read over its RPC.
 *
 * Attaches to `GifOS.onramp`.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.onramp) return;

  const ORDER_URL = 'https://api.cdp.coinbase.com/platform/v2/onramp/orders';
  // Money arithmetic goes through the shared exact-integer layer (native BigInt where it exists).
  const B = GifOS.big || require('./gifos-bignum.js');
  const MIN_CENTS = B.of(500); // $5
  const METHOD = 'GUEST_CHECKOUT_APPLE_PAY';
  const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

  const cfg = { sessionTokenUrl: null, cdpKey: null, verify: null };

  function configure(opts) {
    const o = opts || {};
    if (Object.prototype.hasOwnProperty.call(o, 'sessionTokenUrl')) cfg.sessionTokenUrl = o.sessionTokenUrl || null;
    if (Object.prototype.hasOwnProperty.call(o, 'cdpKey')) cfg.cdpKey = o.cdpKey || null;
    if (Object.prototype.hasOwnProperty.call(o, 'verify')) cfg.verify = typeof o.verify === 'function' ? o.verify : null;
    return { sessionTokenUrl: !!cfg.sessionTokenUrl, cdpKey: !!cfg.cdpKey, verify: !!cfg.verify };
  }

  function configured() {
    try {
      const env = typeof process !== 'undefined' && process.env ? process.env : {};
      if (!cfg.sessionTokenUrl && env.GIFOS_ONRAMP_SESSION_URL) cfg.sessionTokenUrl = env.GIFOS_ONRAMP_SESSION_URL;
      if (!cfg.cdpKey && env.GIFOS_ONRAMP_CDP_KEY) cfg.cdpKey = env.GIFOS_ONRAMP_CDP_KEY;
    } catch (e) {}
    return !!(cfg.sessionTokenUrl || cfg.cdpKey);
  }

  // Guest Apple Pay works only where the browser has Apple Pay.
  function applePayHere() {
    try { return typeof root.ApplePaySession === 'function' && !!root.ApplePaySession.canMakePayments(); } catch (e) { return false; }
  }
  // The methods this device can complete, as [{ method, label }].
  function methodsHere() {
    return applePayHere() ? [{ method: METHOD, label: 'Apple Pay (debit card)' }] : [];
  }
  function available() {
    return configured() && typeof cfg.verify === 'function' && methodsHere().length > 0;
  }

  // Dollar string to cents, as integer text. "5", "5.0" and "5.00" are $5.
  function paymentCents(amount) {
    if (typeof amount !== 'string' || !/^\d+(\.\d{1,2})?$/.test(amount)) {
      throw new Error('onramp: payment amount must be a dollar string (for example "5.00")');
    }
    const parts = amount.split('.');
    return B.add(B.mul(parts[0], 100), (parts[1] || '').padEnd(2, '0'));
  }

  function destinationNetwork() {
    const net = (GifOS.baseNet && typeof GifOS.baseNet.active === 'function') ? GifOS.baseNet.active() : { id: 'sepolia' };
    return net.id === 'mainnet' ? 'base' : 'base-sepolia';
  }

  // The order body. No fetch. Refuses anything the headless API would be
  // wrong to send: under $5, a non-US phone, an unverified email or phone,
  // a destination that is not an address, any payment method but guest
  // Apple Pay (debit).
  function buildOrder(input) {
    const i = input || {};
    const cents = paymentCents(i.paymentAmount);
    if (B.lt(cents, MIN_CENTS)) throw new Error('onramp: the minimum is $5');
    if (!isAddress(i.destinationAddress)) throw new Error('onramp: destination is not a Base address');
    if (typeof i.email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email)) throw new Error('onramp: email is required');
    if (typeof i.phoneNumber !== 'string' || !/^\+1[2-9]\d{9}$/.test(i.phoneNumber)) throw new Error('onramp: a US phone number is required (+1 and 10 digits)');
    if (!i.phoneNumberVerifiedAt) throw new Error('onramp: phone verification is required');
    if (!i.emailVerifiedAt && !i.emailVerificationId) throw new Error('onramp: email verification is required');
    if (!i.agreementAcceptedAt) throw new Error('onramp: the guest checkout agreement must be accepted');
    const method = i.paymentMethod || METHOD;
    if (method !== METHOD) throw new Error('onramp: payment method must be guest Apple Pay (debit card)');
    const dollars = B.str(B.div(cents, 100)) + '.' + B.str(B.mod(cents, 100)).padStart(2, '0');
    const body = {
      destinationAddress: i.destinationAddress,
      destinationNetwork: destinationNetwork(),
      paymentCurrency: 'USD',
      paymentMethod: method,
      purchaseCurrency: 'USDC',
      paymentAmount: dollars,
      email: i.email,
      phoneNumber: i.phoneNumber,
      phoneNumberVerifiedAt: i.phoneNumberVerifiedAt,
      agreementAcceptedAt: i.agreementAcceptedAt,
      isQuote: false,
    };
    if (i.emailVerificationId) body.emailVerificationId = i.emailVerificationId;
    if (i.emailVerifiedAt) body.emailVerifiedAt = i.emailVerifiedAt;
    return body;
  }

  async function bearer() {
    configured();
    if (cfg.sessionTokenUrl) {
      const r = await fetch(cfg.sessionTokenUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      if (!r.ok) throw new Error('onramp session token endpoint refused (HTTP ' + r.status + ')');
      const body = await r.json();
      const token = body && (body.token || body.sessionToken);
      if (typeof token !== 'string' || !token) throw new Error('onramp session token endpoint returned no token');
      return token;
    }
    if (cfg.cdpKey) return cfg.cdpKey;
    throw new Error('onramp is not configured (no session-token endpoint, no CDP key)');
  }

  async function createOrder(input) {
    if (GifOS.remoteCtl ? GifOS.remoteCtl.refuse('pay') : (() => { try { let w = root; for (let i = 0; i < 4 && w.parent && w.parent !== w; i++) { w = w.parent; if (w.GifOS && w.GifOS.rcHome) return true; } } catch (e) {} return false; })()) throw new Error('Payments are not available over Remote Control. Do this at your computer.');   // no top-up order over Remote Control
    const body = buildOrder(input);
    const token = await bearer();
    const r = await fetch(ORDER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch (e) {}
    if (!r.ok) throw new Error('onramp order refused (HTTP ' + r.status + ')');
    if (!parsed || !parsed.paymentLink || typeof parsed.paymentLink.url !== 'string') throw new Error('onramp order returned no payment link');
    return { order: parsed.order || null, paymentLink: { url: parsed.paymentLink.url, paymentLinkType: parsed.paymentLink.paymentLinkType || null } };
  }

  // balanceOf(address) on the active network's USDC, via that network's RPC.
  function balanceOfData(holder) {
    return '0x70a08231' + holder.slice(2).toLowerCase().padStart(64, '0');
  }
  async function readUsdcBalance(holder) {
    if (!isAddress(holder)) throw new Error('onramp: balance address is not an address');
    const net = (GifOS.baseNet && typeof GifOS.baseNet.active === 'function') ? GifOS.baseNet.active() : null;
    if (!net) throw new Error('onramp: no Base network is configured');
    const r = await fetch(net.rpc, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: net.usdc, data: balanceOfData(holder) }, 'latest'] }),
    });
    if (!r.ok) throw new Error('onramp: USDC balance read failed (HTTP ' + r.status + ')');
    const body = await r.json();
    if (!body || typeof body.result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(body.result)) throw new Error('onramp: USDC balance read returned no amount');
    return B.str(B.of(body.result));
  }
  function formatUsdc(units) {
    const n = B.of(units);
    const whole = B.div(n, 1000000);
    const frac = B.str(B.mod(n, 1000000)).padStart(6, '0').replace(/0+$/, '');
    return frac ? (whole + '.' + frac) : String(whole);
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // The trusted sheet. Not an app frame. It asks for the amount, email and
  // phone; the deployment's verifier proves email and phone, and only then
  // does createOrder run. Only methods this device has are offered. The
  // payment link renders here; the bearer token does not.
  function showTopUp(opts) {
    if (GifOS.remoteCtl ? GifOS.remoteCtl.refuse('pay') : (() => { try { let w = root; for (let i = 0; i < 4 && w.parent && w.parent !== w; i++) { w = w.parent; if (w.GifOS && w.GifOS.rcHome) return true; } } catch (e) {} return false; })()) return Promise.reject(new Error('Payments are not available over Remote Control. Do this at your computer.'));
    const o = opts || {};
    const doc = root.document;
    if (!doc || !doc.body) return Promise.reject(new Error('no display for the top-up sheet'));
    const old = doc.getElementById('gifos-onramp-sheet');
    if (old) old.remove();
    const bg = doc.createElement('div');
    bg.id = 'gifos-onramp-sheet';
    bg.className = 'dlg-backdrop'; bg.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:75;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:1.2rem;');
    const box = doc.createElement('div'); box.className = 'dlg-box';
    box.setAttribute('style', 'background:#14141f;color:#e8e8f4;border:1px solid #2a2a3f;border-radius:.8rem;max-width:24rem;width:100%;padding:1.2rem;font:15px/1.55 system-ui,-apple-system,sans-serif;');
    const methods = methodsHere();
    const field = (id, label, extra) => '<label style="display:block;color:#9a9ab5;font-size:.78rem">' + label + '<input id="' + id + '" ' + (extra || '') + ' style="display:block;width:100%;box-sizing:border-box;margin:.2rem 0 .6rem;background:#14141f;border:1px solid #2a2a3f;border-radius:.4rem;color:#e8e8f4;padding:.4rem .5rem;font:inherit"></label>';
    box.innerHTML =
      '<h3 style="margin:0 0 .35rem;font-size:1.05rem">Add USDC</h3>' +
      (methods.length
        ? '<p style="margin:0 0 .8rem;color:#b6b6cf;font-size:.86rem">Buy USDC with a debit card. US only, $5 minimum. It goes straight to your wallet.</p>'
        : '<p style="margin:0 0 .8rem;color:#b6b6cf;font-size:.86rem">You can\'t add USDC on this device yet.</p>') +
      '<div style="background:#0e0e17;border:1px solid #23233a;border-radius:.6rem;padding:.7rem .8rem;margin-bottom:.7rem"><span style="color:#9a9ab5">USDC balance</span> <b id="go-bal">…</b></div>' +
      (methods.length
        ? field('go-amt', 'Amount (USD)', 'value="5.00" inputmode="decimal"') +
          field('go-email', 'Email', 'type="email" autocomplete="email"') +
          field('go-phone', 'US phone', 'type="tel" autocomplete="tel" placeholder="+1…"') +
          '<label style="display:flex;gap:.4rem;align-items:flex-start;color:#b6b6cf;font-size:.82rem;margin-bottom:.7rem"><input id="go-agree" type="checkbox" autocomplete="off"> I accept the Coinbase guest checkout terms.</label>'
        : '') +
      '<div id="go-link" style="display:none;margin-bottom:.7rem"></div>' +
      '<p id="go-err" style="color:#e07a7a;font-size:.82rem;margin:0 0 .6rem"></p>' +
      '<div style="display:flex;justify-content:flex-end;gap:.5rem"><button id="go-cancel" type="button" style="padding:.5rem 1rem;border-radius:.5rem;border:1px solid #2a2a3f;background:transparent;color:#b6b6cf;cursor:pointer;font:inherit">Close</button>' +
      methods.map((m) => '<button id="go-buy" type="button" data-method="' + esc(m.method) + '" style="padding:.5rem 1rem;border-radius:.5rem;border:none;background:#1652f0;color:#fff;cursor:pointer;font:inherit">' + esc(m.label) + '</button>').join('') +
      '</div>';
    bg.appendChild(box);
    doc.body.appendChild(bg);
    const q = (id) => box.querySelector('#' + id);
    // A restored page must not bring the terms back ticked.
    if (q('go-agree')) q('go-agree').checked = false;
    q('go-cancel').onclick = () => bg.remove();
    const showBal = (text) => { const el = q('go-bal'); if (el) el.textContent = text; };
    const readFor = (addr) => { o.destinationAddress = addr; return readUsdcBalance(addr).then((u) => showBal(formatUsdc(u) + ' USDC'), () => showBal('unavailable')); };
    const wallet = GifOS.payWallet;
    const offerConnect = () => {
      const el = q('go-bal');
      if (!el) return;
      el.innerHTML = '<button id="go-connect" type="button" style="padding:.2rem .6rem;border-radius:.4rem;border:1px solid #2a2a3f;background:#1652f0;color:#fff;cursor:pointer;font:inherit">Connect wallet</button>';
      const b = el.querySelector ? el.querySelector('#go-connect') : null;
      if (b) b.onclick = () => {
        // The wallet's popup opens inside this tap (payWallet.connectNow).
        try { wallet.connectNow(); } catch (e) {}
        showBal('…');
        wallet.address().then(readFor, () => offerConnect());
      };
    };
    if (o.destinationAddress) readFor(o.destinationAddress);
    else if (wallet && typeof wallet.peekAddress === 'function') {
      if (wallet.warm) wallet.warm();
      wallet.peekAddress().then((addr) => (addr ? readFor(addr) : offerConnect()), () => showBal('unavailable'));
    } else showBal('unavailable');
    const buy = q('go-buy');
    if (buy) buy.onclick = async () => {
      const err = q('go-err');
      err.textContent = '';
      try {
        if (!o.destinationAddress) throw new Error('Connect your wallet first.');
        if (!q('go-agree').checked) throw new Error('Accept the Coinbase terms to continue.');
        const email = String(q('go-email').value || '').trim();
        const phoneNumber = String(q('go-phone').value || '').trim();
        if (typeof cfg.verify !== 'function') throw new Error('You can\'t add USDC here yet.');
        const proof = (await cfg.verify({ email, phoneNumber })) || {};
        const result = await createOrder({
          destinationAddress: o.destinationAddress,
          paymentAmount: String(q('go-amt').value || '').trim(),
          email, phoneNumber,
          emailVerifiedAt: proof.emailVerifiedAt || '',
          emailVerificationId: proof.emailVerificationId || '',
          phoneNumberVerifiedAt: proof.phoneNumberVerifiedAt || '',
          paymentMethod: buy.getAttribute ? (buy.getAttribute('data-method') || METHOD) : METHOD,
          agreementAcceptedAt: new Date().toISOString(),
        });
        const link = q('go-link');
        link.style.display = 'block';
        link.innerHTML = '<iframe title="Apple Pay" src="' + esc(result.paymentLink.url) + '" style="width:100%;height:4.5rem;border:0;background:#fff;border-radius:.4rem"></iframe>';
      } catch (e) {
        err.textContent = String(e && e.message || e);
      }
    };
    return bg;
  }

  GifOS.onramp = {
    ORDER_URL, METHOD, MIN_CENTS,
    configure, configured, available, applePayHere, methodsHere, buildOrder, createOrder, readUsdcBalance, formatUsdc, showTopUp, balanceOfData,
  };
})(typeof window !== 'undefined' ? window : globalThis);
