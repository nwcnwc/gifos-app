/*
 * gifos-base-net.js — the one Base network config.
 * Layer: Core (files.json "pay").
 *
 * Two networks live here and nowhere else an app can edit:
 *   Base mainnet (8453)  — what the OS pays on. USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913.
 *   Base Sepolia (84532) — for tests. USDC 0x036CbD53842c5426634e7929541eC2318f3dCF7e.
 *
 * BASE_NETWORK below is the one switch; it ships 'mainnet' (0.9.26), and
 * mainnet also needs a real fee address. A browser page has no process
 * environment: there the constant alone decides. In a Node process (tests,
 * tools) mainnet also needs GIFOS_BASE_MAINNET ("1" or "true") in the
 * environment; without it Node runs on Sepolia, so a test that loads this
 * file never pays on mainnet by accident. A fee address alone never turns
 * mainnet on. A manifest, a query string, localStorage, or an app message
 * cannot select the network: active() takes no network argument, and extra
 * arguments are ignored.
 *
 * The fee address is GifOS's treasury (EIP-55 form). The 3% fee leg pays it
 * on every network; on Sepolia that is a test payment to a real address.
 * Mainnet still refuses to run while the fee address is the old
 * placeholder, the zero address, or otherwise unset.
 *
 * GifOS holds no key. This file names chains and a fee address, and READS
 * the chain (chain() below, the page's and the pay Worker's one reader). It
 * does not sign and does not send.
 *
 * Attaches to `GifOS.baseNet`.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.baseNet) return;

  // THE NETWORK SWITCH. 'mainnet' since 0.9.26 (docs/payments.md "The
  // mainnet switch"); 'sepolia' is for tests.
  const BASE_NETWORK = 'mainnet';
  // GifOS's treasury: where the 3% fee leg lands (EIP-55 checksummed).
  const FEE_ADDRESS = '0xBB6Ee87BBFF5F7AB6E8Fb4f38Fe6fE69B500b2d0';
  // The old stand-in. Never a real fee address; mainnet treats it as unset.
  const PLACEHOLDER_FEE = '0x1111111111111111111111111111111111111111';

  const SEPOLIA = Object.freeze({
    id: 'sepolia',
    chainId: 84532,
    caip: 'eip155:84532',
    hex: '0x14a34',
    name: 'Base Sepolia',
    usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    // USDC's EIP-712 domain name on this chain (name() of the contract).
    usdcName: 'USDC',
    rpcs: Object.freeze(['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com']),
    explorer: 'https://sepolia.basescan.org',
  });
  const MAINNET = Object.freeze({
    id: 'mainnet',
    chainId: 8453,
    caip: 'eip155:8453',
    hex: '0x2105',
    name: 'Base',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    // Not 'USDC': mainnet's contract is named "USD Coin", and an EIP-3009
    // signature over the wrong domain name is refused by the contract.
    usdcName: 'USD Coin',
    // Who is asked about the chain, in this order; the pay Worker's BASE_RPC is the same list. The first two answer the
    // log searches that find a payment; Base's own node refuses those (since December 2026) and answers the rest.
    rpcs: Object.freeze(['https://base-rpc.publicnode.com', 'https://base.gateway.tenderly.co', 'https://mainnet.base.org']),
    explorer: 'https://basescan.org',
  });

  // WHERE ANYONE CAN CHECK A TRANSACTION, by chain (CAIP-2). The one config
  // spot for block explorers: a receipt links each on-chain leg through
  // txUrl(). Another chain drops in as one more row.
  const EXPLORERS = Object.freeze({
    [MAINNET.caip]: MAINNET.explorer,
    [SEPOLIA.caip]: SEPOLIA.explorer,
  });
  // -> 'https://basescan.org/tx/<hash>', or null for an unknown chain or a
  // string that is not a transaction hash (nothing else is ever put in a URL).
  function txUrl(caip, hash) {
    const base = EXPLORERS[String(caip || '')];
    return base && /^0x[0-9a-fA-F]{64}$/.test(String(hash || '')) ? base + '/tx/' + hash : null;
  }

  const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

  // A real fee address is a 20-byte hex address that is not the old
  // placeholder and not the zero address.
  function feeConfigured(addr) {
    if (!isAddress(addr)) return false;
    const x = addr.toLowerCase();
    if (x === PLACEHOLDER_FEE) return false;
    if (x === '0x' + '0'.repeat(40)) return false;
    return true;
  }

  // The environment half of the switch. In Node it is GIFOS_BASE_MAINNET.
  // A page has no process environment, and apps cannot reach one: there the
  // flag is on and BASE_NETWORK alone decides.
  function mainnetFlag() {
    try {
      if (typeof process === 'undefined' || !process.env) return true;
      const env = process.env.GIFOS_BASE_MAINNET;
      return env === '1' || env === 'true';
    } catch (e) { return false; }
  }

  // Pure: flag + fee (+ the BASE_NETWORK switch) in, network out. A manifest
  // is not an input. Mainnet needs the flag AND BASE_NETWORK === 'mainnet'
  // AND a real fee address; the address alone never selects it.
  function resolve(flagOn, fee, network) {
    if (network === undefined) network = BASE_NETWORK;
    if (!flagOn || network !== 'mainnet') return SEPOLIA;
    if (!feeConfigured(fee)) {
      throw new Error('baseNet: mainnet refuses to run while the GifOS fee address is unset');
    }
    return MAINNET;
  }

  // What this process will pay on. Arguments are ignored so a caller cannot
  // pass a manifest and have it stick.
  function active() {
    return resolve(mainnetFlag(), FEE_ADDRESS);
  }

  // The x402 allow-list for the active network. One chain, one USDC.
  function policy() {
    const net = active();
    const usdc = net.usdc.toLowerCase();
    return {
      schemes: ['exact'],
      networks: [net.caip],
      assets: { [net.caip]: [usdc] },
      chainName: net.name,
    };
  }

  // READING THE CHAIN. chain({rpcs, usdc}) asks the nodes in order; one that fails, refuses or is slow is passed over.
  // What a node says EXISTS is taken from the first that says it. That something is NOT there is a weaker word (a node
  // can lag, or forget): it is counted, node by node, and the caller decides how many it needs.
  const AUTH_USED_TOPIC = '0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5';   // keccak(AuthorizationUsed(address,bytes32))
  const pad32 = (a) => '0x' + String(a).replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const hex = (n) => '0x' + n.toString(16);
  function chain(o) {
    const T = o.timings || GifOS.timings || {};
    let id = 0;
    async function one(url, method, params) {
      let timer = null;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no answer in time')), T.CHAIN_ASK_MS); });
      try {
        const r = await Promise.race([late, (async () => {
          const a = await (o.fetch || fetch)(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: params || [] }) });
          if (!a.ok) throw new Error('HTTP ' + a.status);
          return a.json();
        })()]);
        if (!r || r.error || r.result === undefined) throw new Error((r && r.error && r.error.message) || 'no result');
        return r.result;
      } finally { clearTimeout(timer); }
    }
    // each(fn, enough?) -> fn(node) of the first node that gives something other than null; null: at least one answered,
    // none had it. enough(): so many said null that nobody else need be asked.
    async function each(fn, enough) {
      let why = 'no chain node is configured', answered = false;
      for (const url of o.rpcs || []) {
        if (enough && enough()) break;
        try { const x = await fn((method, params) => one(url, method, params)); if (x !== null) return x; answered = true; }
        catch (e) { why = String((e && e.message) || e); }
      }
      if (answered) return null;
      throw new Error('the chain could not be read: ' + why);
    }
    const ask = (method, params) => each((node) => node(method, params));
    // logs(node, filter, from, to, is) -> the newest log that is(log), or null: searched newest first, in steps every node allows
    async function logs(node, filter, from, to, is) {
      for (let end = to; end >= from; end -= T.SETTLE_RESUME_BLOCKS) {
        const got = await node('eth_getLogs', [Object.assign({}, filter, { fromBlock: hex(Math.max(from, end - T.SETTLE_RESUME_BLOCKS + 1)), toBlock: hex(end) })]);
        if (!Array.isArray(got)) throw new Error('no log list');
        const hit = got.filter(is).pop();
        if (hit) return hit;
      }
      return null;
    }
    // authUse({nonce, payer?, since, until, all?}) (seconds): was this USDC authorization used?
    //   {tx}          used, in this transaction
    //   {none, past}  how many nodes saw no use (two are asked; all: every one, for the final word), and how many of those had a chain already well past `until`,
    //                 when it can never be used any more. past >= 2 is the FINAL word: two nodes, each past the end.
    // Throws when no node could say, or one says it was used and none could show where.
    async function authUse(q) {
      let none = 0, past = 0, used = false;
      const unseen = (top) => { none++; if (top.t > q.until + T.CHAIN_PAST_S) past++; return null; };
      const tx = await each(async (node) => {
        const at = async (n) => { const b = await node('eth_getBlockByNumber', [n, false]); if (!b) throw new Error('no block'); return { n: Number(b.number), t: Number(b.timestamp) }; };
        const top = await at('latest');
        if (q.payer) {
          const u = await node('eth_call', [{ to: o.usdc, data: '0xe94a0102' + pad32(q.payer).slice(2) + pad32(q.nonce).slice(2) }, hex(top.n)]);
          if (!/^0x[0-9a-f]{64}$/i.test(String(u))) throw new Error('no authorization state');
          if (Number(u) === 0) return unseen(top);
          used = true;
        }
        // It moved while it was valid: that stretch of the chain, found by the blocks' own clocks. How fast Base makes
        // blocks changes over the months (2 s, then 0.2 s), so each guess is read and the next one corrected by it.
        const blockAt = async (t) => {
          let was = top, rate = 1;
          for (let i = 0; i < 24; i++) {
            const n = Math.max(0, Math.min(top.n, was.n - Math.round((was.t - t) / rate)));
            const b = n === top.n ? top : await at(hex(n));
            if (Math.abs(b.t - t) <= 5 || (n === top.n && t >= top.t) || (n === 0 && t <= b.t)) return n;
            if (Math.abs(b.n - was.n) >= 50) rate = Math.max(0.01, (was.t - b.t) / (was.n - b.n));
            was = b;
          }
          throw new Error('no block found for that time');
        };
        const from = await blockAt(q.since - 5), to = await blockAt(q.until + 5);
        const hit = await logs(node, { address: o.usdc, topics: [AUTH_USED_TOPIC, q.payer ? pad32(q.payer) : null, pad32(q.nonce)] }, from, to,
          (l) => l && /^0x[0-9a-fA-F]{64}$/.test(String(l.transactionHash)) && String((l.topics || [])[2]).toLowerCase() === pad32(q.nonce));
        if (hit) return String(hit.transactionHash);
        if (q.payer) throw new Error('used, but not found');
        return unseen(top);
      }, () => !q.all && none >= 2);
      if (tx) return { tx };
      if (used) throw new Error('the authorization was used, but no node shows where');
      return { none, past };
    }
    return { ask, each, logs, authUse };
  }

  GifOS.baseNet = {
    FEE_ADDRESS, PLACEHOLDER_FEE, BASE_NETWORK,
    SEPOLIA, MAINNET,
    feeConfigured, mainnetFlag, resolve, active, policy,
    EXPLORERS, txUrl, chain, AUTH_USED_TOPIC,
  };
})(typeof window !== 'undefined' ? window : globalThis);
