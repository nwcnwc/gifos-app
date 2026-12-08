/* GifOS.appPerm: THIRD-PARTY APP PERMISSIONS (the Rights wall, part 3; decided 2026-12-07).
 * Layer: Core (files.json "pay").
 *
 * "I should not be able to mint permissions willynilly": a permission an app sells is rooted in the MAKER's key or in
 * money that reached the MAKER on chain, never in GifOS's word. Two layers:
 *   (a) the LINE: {v:1, ns:'app:<signer>/<appId>:<word>', holderKey, salt}: one permission, key-bound to one person
 *       (holderKey: their Ed25519 public key; salt: makes every line its own), in the app's own namespace.
 *   (b) the EVIDENCE, typed by `by`:
 *       'base-usdc' {by, tx, network}: an on-chain USDC transfer on Base to the address the maker's SIGNED manifest names,
 *                   of at least the word's signed price, whose EIP-3009 authorization nonce is nonceHex(line). The nonce
 *                   ties that one payment to that one line: nobody (GifOS included) can point another payment at it.
 *       'maker'     {by, key, sig}: the line signed by the maker's own key (comps, trials, a maker's server that took
 *                   money another way).
 *   NO EVIDENCE, NO HOLD. A GifOS pay Worker receipt is never evidence (display only).
 * The same file is the maker's verifier (Node or a browser): verifyProof(proof, challenge, ctx) checks what an app's
 * holder hands it (proofFor) without trusting GifOS at all. Pure: every outside read comes in through ctx.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const LINE_TAG = 'gifos-app-permission|';
  const GRANT_TAG = 'gifos-app-permission-grant\x00';
  const PROOF_TAG = 'gifos-app-permission-proof\x00';
  const REVOKED_TAG = 'gifos-app-revoked\x00';
  const KINDS = Object.freeze(['base-usdc', 'maker']);
  const WORD_RE = /^[\w.\-]{1,64}$/;
  const KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
  const SALT_RE = /^[A-Za-z0-9_-]{22}$/;
  const SIGNER_RE = /^[^\s/:]{1,256}$/;
  const TX_RE = /^0x[0-9a-fA-F]{64}$/;
  const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
  const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';        // Transfer(address,address,uint256)
  const AUTH_USED_TOPIC = '0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5';       // AuthorizationUsed(address,bytes32)
  const te = new TextEncoder();
  // money compares through gifos-bignum.js (old Safari has no BigInt); loaded before this file on pages, required in Node
  const big = () => GifOS.big || require('./gifos-bignum.js');
  const subtle = () => (root.crypto && root.crypto.subtle) || require('crypto').webcrypto.subtle;
  const b64ToBytes = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
  const bytesToB64 = (u) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
  const hex = (u) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
  const pad32 = (a) => '0x' + String(a).slice(2).toLowerCase().padStart(64, '0');

  // nsOf(signer, appId, word) -> 'app:<signer>/<appId>:<word>' (signer: the app's signing identity, as GifOS verified it)
  function nsOf(signer, appId, word) {
    if (typeof signer !== 'string' || !SIGNER_RE.test(signer) || typeof appId !== 'string' || !WORD_RE.test(appId) || typeof word !== 'string' || !WORD_RE.test(word)) return null;
    return 'app:' + signer + '/' + appId + ':' + word;
  }
  // parseNs(ns) -> {signer, appId, word} or null
  function parseNs(ns) {
    const m = /^app:([^\s/:]{1,256})\/([\w.\-]{1,64}):([\w.\-]{1,64})$/.exec(String(ns || ''));
    return m ? { signer: m[1], appId: m[2], word: m[3] } : null;
  }
  // checkLine(o) -> the line (exactly v, ns, holderKey, salt) or null
  function checkLine(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const k = Object.keys(o);
    if (k.length !== 4 || ['v', 'ns', 'holderKey', 'salt'].some((x) => k.indexOf(x) < 0)) return null;
    if (o.v !== 1 || !parseNs(o.ns) || typeof o.holderKey !== 'string' || !KEY_RE.test(o.holderKey) || typeof o.salt !== 'string' || !SALT_RE.test(o.salt)) return null;
    return o;
  }
  // canonical(line): the one byte string every signature, hash and nonce is over (fixed key order)
  const canonical = (l) => JSON.stringify({ v: l.v, ns: l.ns, holderKey: l.holderKey, salt: l.salt });
  // lineOf({signer, appId, word, holderKey, salt?}) -> a new line (a fresh random salt unless given)
  function lineOf(f) {
    let salt = f && f.salt;
    if (!salt) { const r = new Uint8Array(16); (root.crypto || require('crypto').webcrypto).getRandomValues(r); salt = bytesToB64(r).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
    return checkLine({ v: 1, ns: nsOf(f && f.signer, f && f.appId, f && f.word), holderKey: f && f.holderKey, salt });
  }
  // nonceHex(line) -> '0x' + SHA-256('gifos-app-permission|' + canonical(line)): the EIP-3009 nonce of the maker's leg
  async function nonceHex(line) {
    if (!checkLine(line)) throw new Error('appPerm: not a permission line');
    return '0x' + hex(new Uint8Array(await subtle().digest('SHA-256', te.encode(LINE_TAG + canonical(line)))));
  }
  const nonceBytes = async (line) => Uint8Array.from((await nonceHex(line)).slice(2).match(/../g).map((h) => parseInt(h, 16)));
  async function edOk(pubB64, sigB64, text) {
    try {
      if (!KEY_RE.test(String(pubB64)) || typeof sigB64 !== 'string') return false;
      if (GifOS.ed && GifOS.ed.verify) return !!(await GifOS.ed.verify(b64ToBytes(pubB64), b64ToBytes(sigB64), te.encode(text)));
      const k = await subtle().importKey('raw', b64ToBytes(pubB64), { name: 'Ed25519' }, false, ['verify']);
      return await subtle().verify('Ed25519', k, b64ToBytes(sigB64), te.encode(text));
    } catch (e) { return false; }
  }
  const grantMessage = (line) => GRANT_TAG + canonical(line);
  const proofMessage = (line, challenge) => PROOF_TAG + canonical(line) + '\x00' + String(challenge);

  // verifyEvidence(line, ev, ctx) -> true only when the evidence proves THIS line for THIS app. ctx (from the maker's signed
  // manifest and GifOS's check of the app's signature, or the maker's own config):
  //   signer, appId           the app whose namespace this is (the line's ns must name exactly them)
  //   kinds                   evidence kinds the manifest accepts (default both)
  //   makerKeys               base64 Ed25519 keys whose 'maker' signature counts (the signer's key, manifest grant keys)
  //   payTo                   the manifest's signed Base address; price(word) -> the word's signed price (base units, string)
  //   network, usdc           the chain (CAIP-2) and its USDC contract; receipt(tx) -> eth_getTransactionReceipt result
  //   revoked(line) -> true   optional: the maker's signed revoked list
  async function verifyEvidence(line, ev, ctx) {
    try {
      if (!checkLine(line) || !ev || typeof ev !== 'object' || !ctx) return false;
      const n = parseNs(line.ns);
      if (!n || n.signer !== ctx.signer || n.appId !== ctx.appId) return false;
      const kinds = Array.isArray(ctx.kinds) ? ctx.kinds.filter((k) => KINDS.indexOf(k) >= 0) : KINDS;
      if (kinds.indexOf(ev.by) < 0) return false;   // a GifOS receipt, or any other word, is no evidence
      if (typeof ctx.revoked === 'function' && await ctx.revoked(line)) return false;
      if (ev.by === 'maker') {
        const keys = Array.isArray(ctx.makerKeys) ? ctx.makerKeys : [];
        return keys.indexOf(ev.key) >= 0 && await edOk(ev.key, ev.sig, grantMessage(line));
      }
      // base-usdc
      if (!TX_RE.test(String(ev.tx)) || ev.network !== ctx.network || !ADDR_RE.test(String(ctx.payTo)) || !ADDR_RE.test(String(ctx.usdc)) || typeof ctx.receipt !== 'function') return false;
      const price = typeof ctx.price === 'function' ? ctx.price(n.word) : null;
      if (price == null || !/^[0-9]+$/.test(String(price))) return false;   // an unpriced word is never bought
      const r = await ctx.receipt(ev.tx);
      if (!r || String(r.status).toLowerCase() !== '0x1' || String(r.transactionHash).toLowerCase() !== String(ev.tx).toLowerCase()) return false;
      const usdc = String(ctx.usdc).toLowerCase(), nonce = (await nonceHex(line)).toLowerCase();
      // FiatToken's transferWithAuthorization emits AuthorizationUsed(authorizer, nonce) and then, as the token's NEXT log,
      // the Transfer it authorized. Only that paired Transfer counts: one payment proves one line (a second authorization
      // for 0 in the same transaction cannot borrow the first one's Transfer).
      const logs = (Array.isArray(r.logs) ? r.logs : []).filter((l) => l && String(l.address).toLowerCase() === usdc);
      const idx = (l, i) => { const n = l.logIndex != null ? Number(l.logIndex) : i; return Number.isFinite(n) ? n : i; };
      const ordered = logs.map((l, i) => ({ l, k: idx(l, i) })).sort((x, y) => x.k - y.k).map((x) => x.l);
      for (let i = 0; i + 1 < ordered.length; i++) {
        const u = ordered[i], t = ordered[i + 1], ut = u.topics || [], tt = t.topics || [];
        if (String(ut[0]).toLowerCase() !== AUTH_USED_TOPIC || String(ut[2]).toLowerCase() !== nonce) continue;
        try {
          if (String(tt[0]).toLowerCase() === TRANSFER_TOPIC && String(tt[1]).toLowerCase() === String(ut[1]).toLowerCase()
            && String(tt[2]).toLowerCase() === pad32(ctx.payTo) && big().ge(big().of(String(t.data)), big().of(String(price)))) return true;
        } catch (e) { /* a malformed amount proves nothing */ }
      }
      return false;
    } catch (e) { return false; }
  }
  // verifyRevokedList(listJson, sigB64, makerKeys, signer) -> true when the maker's revoked list {v:1, kind:'gifos-app-revoked',
  // signer, nonces:[nonceHex(line)...], at} names this signer and is signed by one of its keys over REVOKED_TAG + listJson.
  async function verifyRevokedList(listJson, sigB64, makerKeys, signer) {
    try {
      const o = JSON.parse(String(listJson));
      if (!o || o.v !== 1 || o.kind !== 'gifos-app-revoked' || o.signer !== signer || !Array.isArray(o.nonces) || !o.nonces.every((n) => /^0x[0-9a-fA-F]{64}$/.test(String(n)))) return false;
      for (const k of Array.isArray(makerKeys) ? makerKeys : []) if (await edOk(k, sigB64, REVOKED_TAG + listJson)) return true;
      return false;
    } catch (e) { return false; }
  }
  // evidenceOf(ev) -> the evidence's own typed fields only (what is kept and handed on), or null: base-usdc {by, tx, network},
  // maker {by, key, sig}. Anything else an app sends with it is dropped, so a hold stores a few hundred bytes at most.
  function evidenceOf(ev) {
    if (!ev || typeof ev !== 'object') return null;
    if (ev.by === 'base-usdc') return TX_RE.test(String(ev.tx)) && /^eip155:[0-9]{1,12}$/.test(String(ev.network)) ? { by: ev.by, tx: String(ev.tx), network: String(ev.network) } : null;
    if (ev.by === 'maker') return KEY_RE.test(String(ev.key)) && /^[A-Za-z0-9+/]{86}==$/.test(String(ev.sig)) ? { by: ev.by, key: String(ev.key), sig: String(ev.sig) } : null;
    return null;
  }
  // holderSign(line, signFn, challenge) -> base64 signature by the holder over the proof message (signFn(bytes) -> bytes)
  async function holderSign(line, signFn, challenge) { return bytesToB64(await signFn(te.encode(proofMessage(line, challenge)))); }
  // verifyProof({line, by, evidence, holderSig}, challenge, ctx) -> true: the holder of this line is here now (its key
  // signed the maker's challenge) and the evidence proves the line. What a maker runs; it trusts no GifOS server.
  async function verifyProof(proof, challenge, ctx) {
    if (!proof || typeof challenge !== 'string' || challenge.length < 8 || challenge.length > 256) return false;
    const line = checkLine(proof.line);
    if (!line || !proof.evidence || proof.evidence.by !== proof.by) return false;
    if (!(await edOk(line.holderKey, proof.holderSig, proofMessage(line, challenge)))) return false;
    return verifyEvidence(line, proof.evidence, ctx);
  }

  GifOS.appPerm = Object.freeze({ KINDS, LINE_TAG, GRANT_TAG, PROOF_TAG, REVOKED_TAG, verifyRevokedList, evidenceOf, AUTH_USED_TOPIC, nsOf, parseNs, checkLine, canonical, lineOf, nonceHex, nonceBytes, grantMessage, proofMessage, verifyEvidence, holderSign, verifyProof });
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.appPerm;
})(typeof window !== 'undefined' ? window : globalThis);
