/*
 * gifos-atrest.js — files a meeting saves on this device, encrypted at rest and signed.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Core. The sealed-file format and when sealing is on; the keys come from the subscription and identity code.
 *
 * ONE CONCEPT: a recording, a transcript or a screenshot zip that GifOS saves on a device is a SEALED FILE when sealing
 * is on. A file browser, a cloud backup or anyone who finds a lost phone's Downloads folder sees only ciphertext. The
 * file opens in GifOS on a device that holds the person's key, or with the organization's recovery key.
 *
 * WHEN IT IS ON
 *   - A held credential (a plan's license or a pass) carries a signed `recoveryKey`: the public half of an
 *     organization's recovery key. Then sealing is required on this device and every file is also sealed to that key.
 *   - Anyone else may turn it on for this device in Settings (gifos_atrest = '1').
 *   Off: files are saved exactly as before; a sealed file saved earlier still opens.
 *
 * KEYS (no key ever leaves this module's callers; this file stores none)
 *   - The device keys come from the credentials this browser already holds (sources registered by the subscription
 *     and identity code, GifOS.atRestSources): a plan's or a pass's seed, and the Me & My Contacts master key. Each is
 *     an AES-256 key made by HKDF from that secret, so the same file opens on every device holding the same
 *     subscription file, pass file or identity, and nowhere else.
 *   - Every file gets a fresh random content key. It is wrapped (AES-GCM) to each device key, and, when there is one,
 *     to the organization's recovery key (ECDH P-256 with a one-time key, then HKDF, then AES-GCM). The organization
 *     keeps the private half offline; GifOS never sees it.
 *   - The file is signed with the credential's own Ed25519 key (the key its license or pass names), so anyone can check
 *     which key made it and that no byte changed, without being able to read it.
 *
 * FORMAT (version 1; all integers big-endian)
 *   "GSR1" | u32 header length | header JSON (clear)
 *   records: u8 tag | u32 length | payload
 *     tag 1 meta   iv(12) | AES-GCM(content key, JSON {name, type, kind, at}), AAD "GSR1/meta" | header hash
 *     tag 2 data   iv(12) | AES-GCM(content key, up to `chunk` bytes),          AAD "GSR1/data" | header hash | u32 index
 *     tag 3 end    iv(12) | AES-GCM(content key, JSON {n, chain}),              AAD "GSR1/end"  | header hash
 *     tag 4 sig    Ed25519 signature of "gifos-atrest-v1" 0 hex(header hash) 0 n 0 hex(chain)
 *   header: {v:1, chunk, signer:{pub, by}, wraps:[{t:'d', kid, w} | {t:'r', kid, epk, w}]}
 *   header hash = SHA-256(magic | length | header). chain starts at the header hash; each record before the signature
 *   (tag, length and payload) is hashed onto it: chain = SHA-256(chain | record). The end record holds the chain as it
 *   was before the end record; the signature covers the chain after it. Records cannot be dropped, swapped, reordered
 *   or cut off: the data AAD binds each chunk's place, the end record counts them under the content key, and the
 *   signature covers every byte before it, so verify() needs no key.
 *
 * GifOS.atRest
 *   wanted()                    -> {on, required, chosen, haveKey}
 *   choose(on)                  the person's own choice for this device (a required seal stays on)
 *   prepare(meta)               (meta.want true/false: this file only) -> null (off) | a sealer for one file: {name, type, sink(w), blob(b)}
 *   forDownload(blob, name, kind) -> {blob, name, sealed}: what a download should save
 *   open(file, {recoveryKey, partial}) -> {blob, name, type, kind, at, signer, via, cut}; recoveryKey: the organization's
 *                                  private key file (JWK text, a File or a Blob). A file whose end is missing (the device
 *                                  died while it was being written) is refused with code 'cut'; with partial: true it opens
 *                                  up to its last whole part instead, cut: true. Such a file proves nothing about who made
 *                                  it (the signature is at its end), so its signer is always null. A changed file is refused
 *                                  either way: every part is checked in its place under the content key.
 *   verify(file)                -> {ok, signer, n}: the signature and chain, no key needed
 *   isSealed(file)              -> true for a sealed file
 *   makeRecoveryKey()           -> {publicKey, privateJwk}: for an organization, made on its own machine
 *   recoveryKeyOk(s), sealedName(name), plainName(name), deviceKey(seed, ctx), keyring(), sealBytes, openBytes
 *
 * Also a command line tool for an organization (Node 20+, no network):
 *   node js/gifos-atrest.js keygen <dir>                     writes recovery-public.txt and recovery-private.jwk (0600)
 *   node js/gifos-atrest.js open <file> <private.jwk> <out>  opens a sealed file with the recovery key
 *   node js/gifos-atrest.js open --partial <file> <private.jwk> <out>  the same for a file that was cut short: what was saved
 *   node js/gifos-atrest.js verify <file>                    checks the signature and the chain
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.atRest) return;

  const MAGIC = [0x47, 0x53, 0x52, 0x31];   // GSR1
  const EXT = '.gifosseal';
  const TYPE = 'application/vnd.gifos.sealed';
  const CHUNK = 1 << 20;                   // plaintext per data record (1 MiB): a long recording streams in steps
  const IV = 12;
  const CHOICE_KEY = 'gifos_atrest';
  const TAG = { meta: 1, data: 2, end: 3, sig: 4 };
  const MAX_RECORD = CHUNK + 64 + 4096;    // what one record may claim when read back
  const MAX_HEADER = 64 * 1024;
  const SIG_CTX = 'gifos-atrest-v1';
  const te = new TextEncoder(), td = new TextDecoder();
  const subtle = () => root.crypto.subtle;
  const rand = (n) => root.crypto.getRandomValues(new Uint8Array(n));
  const fail = (msg, code) => { const e = new Error(msg); e.code = code; return e; };
  const NO_KEY = 'This file cannot be opened with the keys on this device.';
  const BROKEN = 'This file was changed or cut short after it was saved.';
  const NOTHING = 'This file was cut short before anything was saved in it.';

  // ---- bytes -----------------------------------------------------------------------------------------------------
  const b64u = (u8) => GifOS.std.b64u(u8);
  const unb64u = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - (s.length % 4)) % 4); const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const hex = (u8) => GifOS.std.hex(u8);
  const u32 = (n) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const rd32 = (u, o) => ((u[o] << 24) >>> 0) + (u[o + 1] << 16) + (u[o + 2] << 8) + u[o + 3];
  function cat(...parts) { let n = 0; for (const p of parts) n += p.length; const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
  const sha = async (u8) => new Uint8Array(await subtle().digest('SHA-256', u8));
  const asBytes = async (x) => (x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(await x.arrayBuffer()));
  const ed = () => GifOS.ed;

  // ---- names -----------------------------------------------------------------------------------------------------
  const sealedName = (name) => String(name || 'gifos-file') + EXT;
  const plainName = (name) => String(name || '').replace(/\.gifosseal$/i, '');

  // ---- keys ------------------------------------------------------------------------------------------------------
  // deviceKey(seed, ctx) -> {kid, key}: the AES-256 key a device credential gives this format. ctx names the credential
  // (a subscription id, an identity id) so two credentials never share a key. kid is a short public name for the key.
  const deviceKey = async (seed, ctx) => keyOfBits(await deviceBits(seed, ctx));
  // The same key as 48 bytes, for a credential that keeps the key of a secret it no longer has (an identity this device
  // was before, js/gifos-identity.js): it opens the files, and nothing else can be made from it.
  async function deviceBits(seed, ctx) {
    const ikm = await subtle().importKey('raw', seed, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('gifos-atrest'), info: te.encode('gifos-atrest-v1\x00' + String(ctx || '')) }, ikm, 384));
  }
  async function keyOfBits(bits) {
    const key = await subtle().importKey('raw', bits.slice(0, 32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    return { kid: b64u(bits.slice(32, 44)), key };
  }
  // signSeed(seed, ctx) -> a 32-byte Ed25519 seed for a credential that has no signing key of its own (the identity).
  async function signSeed(seed, ctx) {
    const ikm = await subtle().importKey('raw', seed, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('gifos-atrest-sign'), info: te.encode('gifos-atrest-sign-v1\x00' + String(ctx || '')) }, ikm, 256));
  }
  // An organization recovery key: P-256, the public half as 65 raw bytes (uncompressed point), base64url (87 chars).
  function recoveryKeyOk(s) {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(s)) return false;
    try { const u = unb64u(s); return u.length === 65 && u[0] === 4; } catch (e) { return false; }
  }
  async function makeRecoveryKey() {
    const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pub = new Uint8Array(await subtle().exportKey('raw', kp.publicKey));
    const jwk = await subtle().exportKey('jwk', kp.privateKey);
    return { publicKey: b64u(pub), privateJwk: Object.assign({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, { use: 'gifos-atrest-recovery' }) };
  }
  const recKid = async (pubRaw) => b64u((await sha(pubRaw)).slice(0, 12));
  async function recoveryWrapKey(priv, peerPubRaw, epk) {
    const peer = await subtle().importKey('raw', peerPubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: peer }, priv, 256));
    const ikm = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: epk, info: te.encode('gifos-atrest-recovery-v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function gcm(key, data, ad) {
    const iv = rand(IV);
    return cat(iv, new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, data)));
  }
  async function ungcm(key, sealed, ad) {
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: sealed.slice(0, IV), additionalData: ad }, key, sealed.slice(IV)));
  }
  const wrapAD = (kid) => te.encode('GSR1/wrap\x00' + kid);

  // ---- the keyring: what this device holds now --------------------------------------------------------------------
  // A source (registered by the subscription and identity code) resolves to null or
  //   { keys: [{kid, key}], signer: {pub: Uint8Array(32), sign(bytes) -> Uint8Array, by, rank}, recovery: [b64u] }.
  const sources = () => (Array.isArray(GifOS.atRestSources) ? GifOS.atRestSources : []);
  async function keyring() {
    const ring = { keys: [], signer: null, recovery: [] };
    for (const src of sources()) {
      let r = null;
      try { r = await src(); } catch (e) { r = null; }
      if (!r) continue;
      for (const k of r.keys || []) if (k && k.kid && k.key && !ring.keys.some((x) => x.kid === k.kid)) ring.keys.push(k);
      if (r.signer && (!ring.signer || (r.signer.rank | 0) > (ring.signer.rank | 0))) ring.signer = r.signer;
      for (const p of r.recovery || []) if (recoveryKeyOk(p) && ring.recovery.indexOf(p) < 0) ring.recovery.push(p);
    }
    return ring;
  }
  const store = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  const chosen = () => { try { const s = store(); return !!s && s.getItem(CHOICE_KEY) === '1'; } catch (e) { return false; } };
  // The person's own choice. Turning it on with no key on this device starts Me & My Contacts, which then holds it.
  function choose(on) {
    const s = store(); if (!s) return false;
    try { if (on) s.setItem(CHOICE_KEY, '1'); else s.removeItem(CHOICE_KEY); } catch (e) { return false; }
    if (on && GifOS.identity && typeof GifOS.identity.exists === 'function' && !GifOS.identity.exists() && typeof GifOS.identity.begin === 'function') {
      keyring().then((r) => { if (!r.keys.length) { try { GifOS.identity.begin(); } catch (e) {} } }, () => {});
    }
    return true;
  }
  async function wanted() {
    const ring = await keyring();
    const required = ring.recovery.length > 0;
    return { on: required || chosen(), required, chosen: chosen(), haveKey: ring.keys.length > 0, ring };
  }

  // ---- sealing ---------------------------------------------------------------------------------------------------
  // sealer(meta, ring) -> { head: Uint8Array, push(bytes) -> Promise<Uint8Array> (records ready to write, maybe empty),
  // end() -> Promise<Uint8Array> (the last records) }. Bytes are buffered to CHUNK and sealed in order.
  async function sealer(meta, ring) {
    // A recovery-only ring (keys: [], recovery: [pub]) seals for whoever holds that private key alone: how a server
    // that must never read a file afterwards seals it for the device that will open it (the hosted bot's result).
    if (!ring || !((ring.keys || []).length || (ring.recovery || []).length)) throw fail('This device holds no key to seal files with.', 'no-key');
    const ck = rand(32);
    const key = await subtle().importKey('raw', ck, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    const wraps = [];
    for (const k of ring.keys || []) wraps.push({ t: 'd', kid: k.kid, w: b64u(await gcm(k.key, ck, wrapAD(k.kid))) });
    for (const p of ring.recovery || []) {
      const pub = unb64u(p);
      const eph = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const epk = new Uint8Array(await subtle().exportKey('raw', eph.publicKey));
      const kid = await recKid(pub);
      const wk = await recoveryWrapKey(eph.privateKey, pub, epk);
      wraps.push({ t: 'r', kid, epk: b64u(epk), w: b64u(await gcm(wk, ck, wrapAD(kid))) });
    }
    ck.fill(0);
    const signer = ring.signer || null;
    const header = { v: 1, chunk: CHUNK, signer: signer ? { pub: b64u(signer.pub), by: String(signer.by || '') } : null, wraps };
    const hj = te.encode(JSON.stringify(header));
    const head0 = cat(new Uint8Array(MAGIC), u32(hj.length), hj);
    const hh = await sha(head0);
    let chain = hh, n = 0, buf = [], bufLen = 0, done = false;
    async function record(tag, payload) {
      const rec = cat(new Uint8Array([tag]), u32(payload.length), payload);
      chain = await sha(cat(chain, rec));
      return rec;
    }
    const metaRec = await record(TAG.meta, await gcm(key, te.encode(JSON.stringify({ name: String(meta.name || ''), type: String(meta.type || ''), kind: String(meta.kind || ''), at: +meta.at || Date.now() })), cat(te.encode('GSR1/meta\x00'), hh)));
    async function dataRec(bytes) {
      const r = await record(TAG.data, await gcm(key, bytes, cat(te.encode('GSR1/data\x00'), hh, u32(n))));
      n++;
      return r;
    }
    async function drain(all) {
      const out = [];
      while (bufLen >= CHUNK || (all && bufLen > 0)) {
        const whole = cat(...buf);
        const take = Math.min(CHUNK, whole.length);
        out.push(await dataRec(whole.slice(0, take)));
        const rest = whole.slice(take);
        buf = rest.length ? [rest] : []; bufLen = rest.length;
      }
      return out.length ? cat(...out) : new Uint8Array(0);
    }
    return {
      head: cat(head0, metaRec),
      async push(bytes) {
        if (done) throw fail('This file is already finished.', 'done');
        const u = await asBytes(bytes);
        if (u.length) { buf.push(u); bufLen += u.length; }
        return drain(false);
      },
      async end() {
        if (done) throw fail('This file is already finished.', 'done');
        done = true;
        const last = await drain(true);
        const endPayload = await gcm(key, te.encode(JSON.stringify({ n, chain: hex(chain) })), cat(te.encode('GSR1/end\x00'), hh));
        const endRec = await record(TAG.end, endPayload);
        let sigRec = new Uint8Array(0);
        if (signer) {
          const sig = await signer.sign(te.encode(SIG_CTX + '\x00' + hex(hh) + '\x00' + n + '\x00' + hex(chain)));
          sigRec = cat(new Uint8Array([TAG.sig]), u32(sig.length), sig);
        }
        return cat(last, endRec, sigRec);
      },
    };
  }
  async function sealBytes(bytes, meta, ring) {
    const s = await sealer(meta || {}, ring || (await keyring()));
    return cat(s.head, await s.push(await asBytes(bytes)), await s.end());
  }

  // ---- reading -----------------------------------------------------------------------------------------------------
  // A reader over a Blob (read in slices, so a long recording is never held whole) or bytes.
  function reader(src) {
    const isBlob = !(src instanceof Uint8Array) && src && typeof src.slice === 'function' && typeof src.size === 'number';
    const size = isBlob ? src.size : src.length;
    let at = 0;
    return {
      size, get at() { return at; },
      async take(len) {
        if (at + len > size) throw fail(BROKEN, 'cut');
        const part = isBlob ? new Uint8Array(await src.slice(at, at + len).arrayBuffer()) : src.subarray(at, at + len);
        at += len;
        return part;
      },
    };
  }
  async function readHeader(r) {
    const m = await r.take(8);
    for (let i = 0; i < 4; i++) if (m[i] !== MAGIC[i]) throw fail('This is not a sealed GifOS file.', 'not-sealed');
    const len = rd32(m, 4);
    if (len < 2 || len > MAX_HEADER) throw fail(BROKEN, 'broken');
    const hj = await r.take(len);
    let header; try { header = JSON.parse(td.decode(hj)); } catch (e) { throw fail(BROKEN, 'broken'); }
    if (!header || header.v !== 1 || !Array.isArray(header.wraps) || !(header.chunk > 0 && header.chunk <= CHUNK)) throw fail('This sealed file is from a newer GifOS.', 'version');
    return { header, hh: await sha(cat(m, hj)) };
  }
  async function readRecord(r, header) {
    const h = await r.take(5);
    const len = rd32(h, 1);
    // Judged before the payload is read: a tag or a length no writer makes is a change, never a cut.
    if (h[0] < TAG.meta || h[0] > TAG.sig || len > (h[0] === TAG.data ? header.chunk + IV + 16 : MAX_RECORD)) throw fail(BROKEN, 'broken');
    return { tag: h[0], payload: await r.take(len), raw: h };
  }
  // The content key, from a device key that matches a wrap, or from the organization's private key.
  async function contentKey(header, opts) {
    let ck = null, via = '';
    const tryUnwrap = async (key, w, kid) => { try { return await ungcm(key, unb64u(w.w), wrapAD(kid)); } catch (e) { return null; } };
    if (opts.recoveryJwk) {
      const jwk = opts.recoveryJwk;
      const priv = await subtle().importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']).catch(() => null);
      if (!priv) throw fail('That is not an organization recovery key.', 'bad-recovery');
      const pubRaw = cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y));
      const kid = await recKid(pubRaw);
      for (const w of header.wraps) {
        if (w.t !== 'r' || w.kid !== kid || typeof w.epk !== 'string') continue;
        const epk = unb64u(w.epk);
        ck = await tryUnwrap(await recoveryWrapKey(priv, epk, epk), w, kid);
        if (ck) { via = 'recovery'; break; }
      }
      if (!ck) throw fail('This file was not sealed to that recovery key.', 'wrong-key');
    } else {
      const ring = opts.ring || (await keyring());
      for (const w of header.wraps) {
        if (w.t !== 'd') continue;
        const k = ring.keys.find((x) => x.kid === w.kid);
        if (!k) continue;
        ck = await tryUnwrap(k.key, w, w.kid);
        if (ck) { via = 'device'; break; }
      }
      if (!ck) throw fail(NO_KEY, 'wrong-key');
    }
    const key = await subtle().importKey('raw', ck, { name: 'AES-GCM' }, false, ['decrypt']);
    ck.fill(0);
    return { key, via };
  }
  // walk(src, opts, onData) -> {n, chain, signer, cut}: reads every record in order, checks the chain, the end record (when
  // opts.open gives the key) and the signature. Any mismatch throws BROKEN. A file that simply stops throws code 'cut', or
  // with opts.partial ends there: the whole records before it stand, each checked in its place, and no signer is named.
  async function walk(src, opts, onData) {
    const r = reader(src), partial = !!(opts && opts.partial && opts.open);
    let cut = false;
    const stops = (e) => { if (!partial || e.code !== 'cut') throw e; cut = true; };
    const { header, hh } = await readHeader(r).catch((e) => { stops(e); throw fail(NOTHING, 'nothing'); });
    const k = opts && opts.open ? await contentKey(header, opts) : null;
    let chain = hh, n = 0, meta = null, end = null, sig = null;
    while (r.at < r.size) {
      const rec = await readRecord(r, header).catch(stops);
      if (cut) break;
      if (end) {
        if (rec.tag !== TAG.sig || sig) throw fail(BROKEN, 'broken');
        sig = rec.payload;
        continue;
      }
      if (rec.tag === TAG.end) {
        end = rec.payload;
        if (k) {
          let e; try { e = JSON.parse(td.decode(await ungcm(k.key, end, cat(te.encode('GSR1/end\x00'), hh)))); } catch (x) { throw fail(BROKEN, 'broken'); }
          if (!e || e.n !== n || e.chain !== hex(chain)) throw fail(BROKEN, 'broken');
        }
        chain = await sha(cat(chain, rec.raw, rec.payload));
        continue;
      }
      chain = await sha(cat(chain, rec.raw, rec.payload));
      if (rec.tag === TAG.meta) {
        if (meta || n) throw fail(BROKEN, 'broken');
        meta = {};
        if (k) { try { meta = JSON.parse(td.decode(await ungcm(k.key, rec.payload, cat(te.encode('GSR1/meta\x00'), hh)))); } catch (x) { throw fail(BROKEN, 'broken'); } }
      } else if (rec.tag === TAG.data) {
        if (!meta) throw fail(BROKEN, 'broken');
        if (k) {
          let plain; try { plain = await ungcm(k.key, rec.payload, cat(te.encode('GSR1/data\x00'), hh, u32(n))); } catch (x) { throw fail(BROKEN, 'broken'); }
          if (onData) await onData(plain);
        }
        n++;
      } else throw fail(BROKEN, 'broken');
    }
    const signed = !!header.signer && typeof header.signer.pub === 'string';
    if (end && !meta) throw fail(BROKEN, 'broken');
    if (!end || (signed && !sig)) stops(fail(BROKEN, 'cut'));
    if (cut) {
      if (!n) throw fail(NOTHING, 'nothing');
      return { n, chain: hex(chain), signer: null, meta, via: k.via, cut };
    }
    let signer = null;
    if (signed) {
      const ok = await ed().verify(unb64u(header.signer.pub), sig, te.encode(SIG_CTX + '\x00' + hex(hh) + '\x00' + n + '\x00' + hex(chain)));
      if (!ok) throw fail(BROKEN, 'broken');
      signer = { pub: header.signer.pub, by: header.signer.by || '' };
    } else if (sig) throw fail(BROKEN, 'broken');
    return { n, chain: hex(chain), signer, meta, via: k ? k.via : '', cut };
  }
  async function jwkOf(x) {
    if (!x) return null;
    const text = typeof x === 'string' ? x : x && typeof x.text === 'function' ? await x.text() : x && typeof x === 'object' ? JSON.stringify(x) : '';
    let j; try { j = JSON.parse(text); } catch (e) { throw fail('That is not an organization recovery key.', 'bad-recovery'); }
    if (!j || j.kty !== 'EC' || j.crv !== 'P-256' || typeof j.d !== 'string') throw fail('That is not an organization recovery key.', 'bad-recovery');
    return j;
  }
  // open(file, {recoveryKey, ring, partial}) -> the clear file and what it says about itself.
  async function open(file, opts) {
    opts = opts || {};
    const parts = [];
    const res = await walk(file, { open: true, partial: opts.partial === true, ring: opts.ring, recoveryJwk: await jwkOf(opts.recoveryKey) }, (plain) => { parts.push(plain); });
    const m = res.meta || {};
    const type = typeof m.type === 'string' ? m.type.split(';')[0] : '';
    const blob = typeof Blob === 'function' ? new Blob(parts, { type: type || 'application/octet-stream' }) : null;
    return { blob, bytes: blob ? null : cat(...parts), name: String(m.name || plainName(file && file.name) || 'gifos-file'), type, kind: String(m.kind || ''), at: +m.at || 0, signer: res.signer, via: res.via, n: res.n, cut: res.cut };
  }
  async function openBytes(bytes, opts) {
    const o = await open(bytes, opts);
    return Object.assign(o, { bytes: o.bytes || new Uint8Array(await o.blob.arrayBuffer()) });
  }
  async function verify(file) {
    try { const r = await walk(file, { open: false }); return { ok: true, signer: r.signer, n: r.n }; }
    catch (e) { return { ok: false, error: e.message, code: e.code }; }
  }
  async function isSealed(file) {
    try { const r = reader(file); const m = await r.take(4); return MAGIC.every((b, i) => m[i] === b); } catch (e) { return false; }
  }

  // ---- where files are made ------------------------------------------------------------------------------------------
  // prepare(meta) -> null when sealing is off, else a sealer for one file:
  //   name/type: what to save it as; sink(w): a writer like a FileSystemWritableFileStream ({write, close, abort}) that
  //   seals what is written to it into w; blob(b) -> Promise<Blob>: one whole file at once.
  // A required seal with no device key refuses (the caller saves nothing rather than a clear file).
  // meta.want is one file's own choice (the record dialog): true seals it, false saves it clear, anything else follows the
  // device's choice. It never changes that choice. A required seal wins over false; true with no key refuses, never clear.
  async function prepare(meta) {
    const w = await wanted();
    const want = meta && typeof meta.want === 'boolean' ? meta.want : null;
    if (meta && 'want' in meta) { meta = Object.assign({}, meta); delete meta.want; }
    if (want === false && !w.required) return null;
    if (want === null && !w.on) return null;
    let ring = w.ring;
    if (!ring.keys.length && !w.required && want === null && GifOS.identity && typeof GifOS.identity.begin === 'function') {
      try { GifOS.identity.begin(); } catch (e) {}
      ring = await keyring();
    }
    if (!ring.keys.length) throw fail('Encrypted saving is on, but this device holds no key for it.', 'no-key');
    meta = Object.assign({ at: Date.now() }, meta || {});
    return {
      name: sealedName(meta.name), type: TYPE, sealed: true,
      sink(w) {
        let s = null, chain = Promise.resolve(), failed = null;
        const ready = sealer(meta, ring).then((x) => { s = x; return w.write(x.head); });
        const step = (fn) => { chain = chain.then(() => ready).then(fn).catch((e) => { failed = failed || e; throw e; }); return chain; };
        return {
          write(b) { return step(async () => { const out = await s.push(b); if (out.length) await w.write(out); }); },
          close() { return step(async () => { await w.write(await s.end()); await w.close(); }); },
          abort() { const end = w.abort ? () => w.abort() : () => w.close(); return chain.then(end, end); },
          get failed() { return failed; },
        };
      },
      async blob(b) { return new Blob([await sealBytes(await asBytes(b), meta, ring)], { type: TYPE }); },
    };
  }
  // forDownload(blob, name, kind) -> {blob, name, sealed}: the file a download should save.
  async function forDownload(blob, name, kind) {
    const p = await prepare({ name, type: (blob && blob.type) || '', kind: kind || '' });
    if (!p) return { blob, name, sealed: false };
    return { blob: await p.blob(blob), name: p.name, sealed: true };
  }

  GifOS.atRest = { version: 1, EXT, TYPE, CHUNK, wanted, choose, prepare, forDownload, open, openBytes, verify, isSealed, makeRecoveryKey, recoveryKeyOk, sealedName, plainName, deviceKey, deviceBits, keyOfBits, signSeed, keyring, sealer, sealBytes };

  // ---- the organization's command line (Node) ---------------------------------------------------------------------
  if (typeof module === 'object' && module.exports) module.exports = GifOS.atRest;
  if (typeof require === 'function' && typeof module === 'object' && require.main === module) {
    const fs = require('fs'), path = require('path');
    if (!root.crypto || !root.crypto.subtle) root.crypto = require('crypto').webcrypto;
    if (!GifOS.ed) require(path.join(__dirname, 'gifos-ed.js'));
    const args = process.argv.slice(2), partial = args.indexOf('--partial') > 0;
    const [cmd, a, b, c] = args.filter((x) => x !== '--partial');
    const die = (m) => { console.error('gifos-atrest: ' + m); process.exit(2); };
    (async () => {
      if (cmd === 'keygen') {
        if (!a) die('usage: keygen <dir>');
        const k = await makeRecoveryKey();
        const pubPath = path.join(a, 'recovery-public.txt'), privPath = path.join(a, 'recovery-private.jwk');
        fs.writeFileSync(privPath, JSON.stringify(k.privateJwk) + '\n', { mode: 0o600, flag: 'wx' });
        fs.writeFileSync(pubPath, k.publicKey + '\n', { flag: 'wx' });
        console.log('public key (give this to GifOS for your passes): ' + k.publicKey);
        console.log('private key: ' + privPath + ' (keep it offline; GifOS never needs it)');
      } else if (cmd === 'open') {
        if (!a || !b || !c) die('usage: open [--partial] <sealed file> <recovery-private.jwk> <out file>');
        const o = await openBytes(new Uint8Array(fs.readFileSync(a)), { recoveryKey: fs.readFileSync(b, 'utf8'), partial })
          .catch((e) => { throw e.code === 'cut' ? fail('The end of this file is missing. To open what was saved: open --partial', 'cut') : e; });
        fs.writeFileSync(c, o.bytes, { flag: 'wx' });
        console.log('opened ' + o.name + ' (' + o.kind + ', ' + o.bytes.length + ' bytes)' + (o.cut ? '' : o.signer ? ', signed by key ' + o.signer.pub + ' (' + o.signer.by + ')' : ', unsigned') + ' -> ' + c);
        if (o.cut) console.log('The end is missing: this is what was saved before the file was cut short. Its signature is missing too, so nothing shows who made it.');
      } else if (cmd === 'verify') {
        if (!a) die('usage: verify <sealed file>');
        const v = await verify(new Uint8Array(fs.readFileSync(a)));
        console.log(v.ok ? 'OK: ' + v.n + ' parts, ' + (v.signer ? 'signed by key ' + v.signer.pub + ' (' + v.signer.by + ')' : 'unsigned') : 'FAILED: ' + v.error);
        process.exit(v.ok ? 0 : 1);
      } else die('commands: keygen <dir> | open [--partial] <file> <private.jwk> <out> | verify <file>');
    })().catch((e) => die(e.message));
  }
})(typeof window !== 'undefined' ? window : globalThis);
