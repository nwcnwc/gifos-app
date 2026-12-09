/*
 * gifos-paywallet.js — the x402 rail's wallet adapter: connect, build, sign.
 * Layer: Core (files.json "pay").
 *
 * The broker (gifos-pay-broker.js) decides WHAT is paid — the transfers, the
 * 97/3 split, the trusted display, the human's approval. This file is only
 * HOW a signature is produced for what was already approved: it builds the
 * EIP-3009 TransferWithAuthorization typed data for each transfer and asks a
 * wallet to sign it. It initiates nothing on its own — every entry point is
 * called by the broker after the sheet was answered.
 *
 * ONE SHAPE: EIP-3009 TransferWithAuthorization, one signature per leg (97%
 * to the signed seller, 3% to the fee address; one leg when the seller IS
 * the fee address). The pay Worker settles those signatures through the x402
 * facilitator, so the buyer needs USDC and no ETH for gas, and the Worker
 * mints a receipt only for money it moved itself: the USDC contract spends
 * each nonce once, so a replayed payment moves nothing and unlocks nothing.
 * An EIP-5792 wallet_sendCalls batch is NOT used: the wallet would move the
 * money outside the Worker, and a stateless Worker cannot tell which
 * purchase a public transaction paid for, or that it was not already
 * receipted (docs/payments.md "One shape on the chain rail").
 *
 * Wallet resolution, in order:
 *
 *   1. `window.__gifosTestProvider` — the gate's EIP-1193 fake, so tier 2
 *      exercises THIS file's real code path, not a stub around it.
 *   2. The vendored Base Account SDK (js/vendor/base-account.min.js,
 *      @base-org/account 2.5.10; upstream dist sha256
 *      fd307e471e738cc16604aa5d5263d7505d6f6b76e45355c977e8c67e985f52fe, ours
 *      efae551685f53a43a2ec418c00e29bf0772dd8a1c4329849cc7f5039503ceef9 — one
 *      raw 0x19 byte escaped to \u0019 so the file stays greppable, evaluated
 *      string identical; test/unit/parses.js is the guard that demanded it) —
 *      the passkey-owned smart account the doctrine chose (docs/payments.md
 *      §BASE FIRST). Loaded LAZILY, from our own origin, never a CDN, and
 *      only on the OS page. Signing happens in Coinbase's own account
 *      surface; GifOS holds a connection, not a key.
 *   3. An injected `window.ethereum` (Coinbase Wallet extension and kin) —
 *      an INTERIM rail, first used for tier-3 hand testing. It works
 *      today with a wallet a human already trusts; the Base Account is still
 *      the destination, because an extension keeps key custody in the
 *      extension rather than behind a passkey.
 *
 * CHAIN: gifos-base-net.js picks the network (Base mainnet on the OS page).
 * With that module absent (unit tests), or in a Node process without
 * GIFOS_BASE_MAINNET, the only chain this file will build for is Base
 * Sepolia (eip155:84532). A transfer naming any other network throws
 * before any wallet sees anything.
 *
 * Attaches to `GifOS.payWallet`.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.payWallet) return;

  // Exact integers through the shared layer (native BigInt where it exists).
  const B = GifOS.big || require('./gifos-bignum.js');
  const CHAIN_CAIP = 'eip155:84532';       // Base Sepolia — the pin without gifos-base-net.js (unit tests)
  const CHAIN_ID = 84532;
  const CHAIN_HEX = '0x14a34';
  function chainNow() {
    if (GifOS.baseNet && typeof GifOS.baseNet.active === 'function') {
      const n = GifOS.baseNet.active();
      return { caip: n.caip, chainId: n.chainId, hex: n.hex, name: n.name, rpc: n.rpc, explorer: n.explorer };
    }
    return { caip: CHAIN_CAIP, chainId: CHAIN_ID, hex: CHAIN_HEX, name: 'Base Sepolia', rpc: 'https://sepolia.base.org', explorer: 'https://sepolia.basescan.org' };
  }
  // USDC's EIP-712 domain. The name differs per chain ("USDC" on Base
  // Sepolia, "USD Coin" on Base mainnet), so it comes from gifos-base-net.js.
  const DOMAIN_VERSION = '2';
  function domainName() {
    const n = GifOS.baseNet && typeof GifOS.baseNet.active === 'function' ? GifOS.baseNet.active() : null;
    return (n && n.usdcName) || 'USDC';
  }

  const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

  // ---- pure: the authorization and its typed data ---------------------------
  // Exported for unit tests: everything a wallet is asked to sign is built
  // here, deterministically, from a transfer the broker already validated —
  // plus a fresh random nonce and a short validity window.
  function buildAuthorization(transfer, from, nonceBytes, nowMs) {
    const t = transfer || {};
    const chain = chainNow();
    if (t.network !== chain.caip) throw new Error('payWallet: refusing network "' + t.network + '" — this build signs for ' + chain.name + ' only');
    if (!isAddress(t.to)) throw new Error('payWallet: transfer.to is not an address');
    if (!isAddress(from)) throw new Error('payWallet: payer is not an address');
    if (typeof t.amount !== 'string' || !/^[0-9]+$/.test(t.amount) || B.sign(B.of(t.amount)) <= 0) {
      throw new Error('payWallet: amount must be a positive decimal integer string of base units');
    }
    if (!(nonceBytes instanceof Uint8Array) || nonceBytes.length !== 32) throw new Error('payWallet: nonce must be 32 bytes');
    let nonce = '0x';
    for (const b of nonceBytes) nonce += b.toString(16).padStart(2, '0');
    return {
      from,
      to: t.to,
      value: t.amount,
      validAfter: '0',
      // 10 minutes: long enough for a facilitator round-trip, short enough
      // that a leaked signature dies quickly.
      validBefore: String(Math.floor(nowMs / 1000) + 600),
      nonce,
    };
  }

  // The domain is this build's, never the caller's: a transfer cannot carry
  // its own `extra` name and have the wallet sign over it.
  function typedData(authorization, asset) {
    if (!isAddress(asset)) throw new Error('payWallet: asset is not an address');
    return {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        TransferWithAuthorization: [
          { name: 'from', type: 'address' },
          { name: 'to', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'validAfter', type: 'uint256' },
          { name: 'validBefore', type: 'uint256' },
          { name: 'nonce', type: 'bytes32' },
        ],
      },
      primaryType: 'TransferWithAuthorization',
      domain: {
        name: domainName(),
        version: DOMAIN_VERSION,
        chainId: chainNow().chainId,
        verifyingContract: asset,
      },
      message: authorization,
    };
  }

  // ---- the provider ---------------------------------------------------------
  let providerP = null;
  function haveVendor() {
    // The vendored SDK is optional in a checkout; absence is a plain answer,
    // not an error. We only know for sure after a load attempt — this is the
    // cheap pre-answer for available().
    return true;
  }
  function available() {
    return !!(root.__gifosTestProvider || root.ethereum || (typeof document !== 'undefined' && haveVendor()));
  }

  // The vendored SDK's browser build sets window.createBaseAccountSDK, then
  // replaces window.base with its pay/subscribe helpers, which have no
  // createBaseAccountSDK. Take the factory from either place.
  function vendorSdk() {
    if (root.base && typeof root.base.createBaseAccountSDK === 'function') return root.base;
    if (typeof root.createBaseAccountSDK === 'function') return { createBaseAccountSDK: root.createBaseAccountSDK };
    return null;
  }

  function loadVendorSdk() {
    return new Promise((res, rej) => {
      if (vendorSdk()) return res(vendorSdk());
      const s = document.createElement('script');
      s.src = 'js/vendor/base-account.min.js';
      s.onload = () => vendorSdk() ? res(vendorSdk()) : rej(new Error('base-account vendor loaded but createBaseAccountSDK missing'));
      s.onerror = () => rej(new Error('no vendored Base Account SDK on this deployment'));
      document.head.appendChild(s);
    });
  }

  function provider() {
    // The test provider is read every call so a suite can swap it. A real
    // wallet connection stays cached.
    if (root.__gifosTestProvider) return Promise.resolve({ p: root.__gifosTestProvider, kind: 'test' });
    if (providerP) return providerP;
    providerP = (async () => {
      // Base Account first — it is the doctrine's wallet. The SDK opens
      // Coinbase's own popup; the passkey never touches this page.
      try {
        const base = await loadVendorSdk();
        const sdk = base.createBaseAccountSDK({ appName: 'GifOS', appChainIds: [chainNow().chainId] });
        return { p: sdk.getProvider(), kind: 'base-account' };
      } catch (e) { /* fall through to an injected wallet */ }
      if (root.ethereum) return { p: root.ethereum, kind: 'injected' };
      throw new Error('no wallet is available on this computer');
    })();
    providerP.then((v) => { providerNow = v; }, () => { providerP = null; }); // a failed resolve may be retried
    return providerP;
  }
  // The wallet's popup (Coinbase's, for Base Account) only opens inside the
  // person's click: a browser blocks a popup asked for after an await. So the
  // SDK is loaded and the provider made BEFORE the click (warm, when the pay
  // sheet opens), and the click starts eth_requestAccounts synchronously
  // (connectNow). address() then takes that request, once.
  let providerNow = null, connectP = null;
  function warm() { try { provider().catch(() => {}); } catch (e) {} }
  function connectNow() {
    if (GifOS.remoteCtl ? GifOS.remoteCtl.refuse('pay') : (() => { try { let w = root; for (let i = 0; i < 4 && w.parent && w.parent !== w; i++) { w = w.parent; if (w.GifOS && w.GifOS.rcHome) return true; } } catch (e) {} return false; })()) return;   // no wallet connects over Remote Control
    // The same wallet provider() answers with: a test provider wins.
    const now = root.__gifosTestProvider ? { p: root.__gifosTestProvider, kind: 'test' } : providerNow;
    if (!now || connectP) return;
    try {
      const req = Promise.resolve(now.p.request({ method: 'eth_requestAccounts' }));
      connectP = req;
      // A refused request may be asked again; a granted one waits for address().
      req.catch(() => { if (connectP === req) connectP = null; });
    } catch (e) { connectP = null; }
  }

  async function ensureChain(p) {
    const chain = chainNow();
    try {
      const id = await p.request({ method: 'eth_chainId' });
      if (parseInt(id, 16) === chain.chainId) return;
    } catch (e) { /* some providers only answer after connect; try the switch */ }
    try {
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain.hex }] });
    } catch (e) {
      // 4902: the wallet has never seen this chain — offer to add it.
      if (e && (e.code === 4902 || /unrecognized|not added/i.test(String(e.message)))) {
        await p.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: chain.hex, chainName: chain.name,
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: [chain.rpc],
            blockExplorerUrls: [chain.explorer],
          }],
        });
      } else throw e;
    }
  }

  async function address() {
    const { p } = await provider();
    const pending = connectP; connectP = null;   // the click's request is used once
    const accounts = await (pending || p.request({ method: 'eth_requestAccounts' }));
    if (!accounts || !isAddress(accounts[0])) throw new Error('the wallet returned no account');
    await ensureChain(p);
    return accounts[0];
  }

  // No prompt. Empty when the wallet has not been connected yet.
  async function peekAddress() {
    try {
      const { p } = await provider();
      const accounts = await p.request({ method: 'eth_accounts' });
      if (accounts && isAddress(accounts[0])) return accounts[0];
    } catch (e) {}
    return null;
  }

  // The one way out: forget this wallet here so the next payment asks for a
  // wallet again (and may get a different address). Base Account: the SDK's own
  // disconnect, which drops its cached connection. An injected wallet: revoke
  // the site's eth_accounts permission where the wallet supports it; where it
  // does not, `manual` is true and the caller says to disconnect in the
  // extension too. Local state is cleared first, so a wallet that errors can
  // never leave a stale connection here.
  async function disconnect() {
    let now = root.__gifosTestProvider ? { p: root.__gifosTestProvider, kind: 'test' } : providerNow;
    if (!now && providerP) now = await providerP.catch(() => null);
    providerP = null; providerNow = null; connectP = null;
    let manual = false;
    if (!now) return { ok: true, kind: null, manual };
    if (now.kind === 'base-account') {
      try { if (typeof now.p.disconnect === 'function') await now.p.disconnect(); } catch (e) { /* the cached connection is dropped with our handle */ }
    } else {
      try { await now.p.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); } catch (e) { manual = true; }
    }
    return { ok: true, kind: now.kind, manual };
  }

  // ---- sign what the broker built -------------------------------------------
  // One signature per transfer. The Base Account / wallet shows its own
  // prompt for each; the trusted description of WHAT is being paid was
  // already shown by the broker's sheet — this step is authentication.
  // opts.order: the order the wallet is ASKED in, as indexes into transfers
  // (the broker asks for the fee leg first, the order the pay Worker settles
  // in). The payloads always come back in TRANSFERS order, because the Worker
  // reads them by position (index 0 pays the signed payee).
  // opts.onStep(k, n): called before the k-th of n prompts (1-based).
  async function signTransfers(transfers, opts) {
    // THE LOWEST MONEY LAYER: no transfer is signed over Remote Control, whoever asks (js/remotectl/aware.js refuse)
    if (GifOS.remoteCtl ? GifOS.remoteCtl.refuse('pay') : (() => { try { let w = root; for (let i = 0; i < 4 && w.parent && w.parent !== w; i++) { w = w.parent; if (w.GifOS && w.GifOS.rcHome) return true; } } catch (e) {} return false; })()) throw new Error('Payments are not available over Remote Control. Do this at your computer.');   // fail closed: a page in the session frame without the refusals is refused too
    if (!Array.isArray(transfers) || !transfers.length) throw new Error('payWallet: nothing to sign');
    const o = opts || {};
    const order = Array.isArray(o.order) ? o.order : transfers.map((_, i) => i);
    if (order.length !== transfers.length || order.some((i, k) => !Number.isInteger(i) || i < 0 || i >= transfers.length || order.indexOf(i) !== k)) {
      throw new Error('payWallet: the signing order must name every transfer once');
    }
    const { p } = await provider();
    const from = await address();
    const out = new Array(transfers.length);
    for (let k = 0; k < order.length; k++) {
      const t = transfers[order[k]];
      if (typeof o.onStep === 'function') { try { o.onStep(k + 1, order.length); } catch (e) {} }
      // opts.nonces[i]: a 32-byte nonce the caller fixed for transfer i (the maker's leg of a third-party permission:
      // SHA-256 of its line, js/gifos-app-perm.js); every other leg a fresh random one.
      const fixed = o.nonces && o.nonces[order[k]];
      const nonce = fixed instanceof Uint8Array && fixed.length === 32 ? fixed : new Uint8Array(32);
      if (nonce !== fixed) (root.crypto || require('crypto').webcrypto).getRandomValues(nonce);
      const authorization = buildAuthorization(t, from, nonce, Date.now());
      const td = typedData(authorization, t.asset);
      const signature = await p.request({
        method: 'eth_signTypedData_v4',
        params: [from, JSON.stringify(td)],
      });
      if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signature)) {
        throw new Error('the wallet returned no signature');
      }
      out[order[k]] = { signature, authorization };
    }
    return out;
  }

  // The broker's one entry point. Always EIP-3009 (see the header).
  async function paySplit(transfers) {
    const payloads = await signTransfers(transfers);
    return { mode: 'eip3009', payloads, from: payloads[0].authorization.from };
  }

  GifOS.payWallet = {
    CHAIN_CAIP, CHAIN_ID,
    available, address, peekAddress, disconnect, signTransfers, paySplit, warm, connectNow,
    // pure, for the unit tier
    buildAuthorization, typedData,
  };
})(typeof window !== 'undefined' ? window : globalThis);
