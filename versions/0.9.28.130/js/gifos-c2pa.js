/*
 * gifos-c2pa.js — proof of origin for recordings: content credentials in C2PA format, signed on the device.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Core (one shared copy: the page, the Node host and the offline verifier all run this file). No DOM, no
 * dependency; it needs only WebCrypto (crypto.subtle: browsers, WebViews, Node 20+).
 *
 * WHAT IT MAKES: one C2PA manifest store per recorded file, kept beside it as `<file>.c2pa` (an external manifest, a
 * "sidecar"). The hard binding is c2pa.hash.data over the whole file as recorded, with no exclusions, so it works for
 * any container (WebM included, which no C2PA embedding covers). The same code writes and checks it: the recorder on
 * the phone, verify.mjs and verify.html all call this file.
 *
 * WORDING: "signed on the device with a hardware key; content credentials in C2PA format". The signer is not on the
 * C2PA trust list (a personal device is an unknown signer; an agency adds its own CA as a trust anchor). Never call it
 * certified or conformant.
 *
 * THE PARTS (each small, each a round trip in the unit test)
 *   CBOR      a subset: unsigned/negative integers, byte and text strings, arrays, maps, tags, true/false/null, floats.
 *   JUMBF     superboxes ('jumb') with a description box ('jumd': type UUID, toggles, label, optional salt 'c2sh').
 *   COSE      COSE_Sign1, ES256 (alg -7), detached payload (the claim), x5chain (label 33) in the protected header.
 *   X.509     a DER writer for the device's two-cert chain (a root CA cert on the root key, a leaf on the sign key with
 *             EKU documentSigning) and a reader: subject, issuer, validity, public key, extensions, signature check.
 *   C2PA      claim v2 (c2pa.claim.v2), assertions c2pa.actions.v2 (c2pa.created, digitalCapture, when),
 *             c2pa.hash.data, app.gifos.bodycam.segment and, only when the wearer's switch is on,
 *             app.gifos.bodycam.location (a separate salted assertion, so an export may redact it).
 *
 * THE SIGNER: { keyStore: 'strongbox'|'tee'|'secure-enclave'|'webcrypto', sign(bytes) -> Promise<raw r||s (64 bytes)>,
 * certs: [leaf DER, root DER] }. The key signs only the COSE Sig_structure (a few KB: the claim and the two certs).
 *
 * GifOS.c2pa
 *   signer() -> Promise<signer>         THE device signer, cached; its keys persist (IndexedDB) across reloads
 *   webcryptoSigner(opts)              a browser / Node seat: non-extractable WebCrypto P-256 root + sign keys
 *   bridgeSigner(request, opts)         the app shell's hardware keys through GifosNative.request (key.make/pub/sign/cert)
 *   selfChain({rootSign, rootPub, leafPub, subject, now}) -> [leaf DER, root DER]  the personal two-cert chain
 *   manifest({fileName, mime, sha256, when, segment, location?, signer, app?}) -> sidecar bytes
 *   read(sidecar) -> {label, claim, claimBytes, assertions, certs, signature, ...}
 *   verify({sidecar, file?, anchors?}) -> {ok, signer: {subject, keyId, keyStore, trusted}, hashOk, sigOk, chainOk, why}
 *   cbor, jumbf, cose, x509, sha256, hex, unhex: the parts, for the verifier and the tests
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const subtle = () => root.crypto.subtle;
  const te = new TextEncoder();
  const td = new TextDecoder();

  // ---- bytes ----------------------------------------------------------------------------------------------------
  function concat(parts) {
    let n = 0; for (const p of parts) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const { hex, unhex, b64, unb64 } = GifOS.std;
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  async function sha256(bytes) { return new Uint8Array(await subtle().digest('SHA-256', bytes)); }
  function u32(n) { return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]); }
  function uuid4(rand) { const b = rand(16); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; const h = hex(b); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20); }
  const randomBytes = (n) => root.crypto.getRandomValues(new Uint8Array(n));

  // ---- CBOR (RFC 8949 subset; maps keep insertion order) ----------------------------------------------------------
  class Tag { constructor(tag, value) { this.tag = tag; this.value = value; } }
  function cborHead(major, n) {
    if (n < 24) return new Uint8Array([(major << 5) | n]);
    if (n < 0x100) return new Uint8Array([(major << 5) | 24, n]);
    if (n < 0x10000) return new Uint8Array([(major << 5) | 25, n >> 8, n & 255]);
    if (n < 0x100000000) return concat([new Uint8Array([(major << 5) | 26]), u32(n)]);
    const hi = Math.floor(n / 0x100000000), lo = n % 0x100000000;
    return concat([new Uint8Array([(major << 5) | 27]), u32(hi), u32(lo)]);
  }
  function cborEncode(v) {
    const parts = [];
    (function enc(x) {
      if (x === null || x === undefined) parts.push(new Uint8Array([0xf6]));
      else if (x === true) parts.push(new Uint8Array([0xf5]));
      else if (x === false) parts.push(new Uint8Array([0xf4]));
      else if (typeof x === 'number') {
        if (Number.isSafeInteger(x)) parts.push(x >= 0 ? cborHead(0, x) : cborHead(1, -1 - x));
        else { const b = new Uint8Array(9); b[0] = 0xfb; new DataView(b.buffer).setFloat64(1, x); parts.push(b); }
      } else if (typeof x === 'string') { const b = te.encode(x); parts.push(cborHead(3, b.length), b); }
      else if (x instanceof Uint8Array) parts.push(cborHead(2, x.length), x);
      else if (Array.isArray(x)) { parts.push(cborHead(4, x.length)); x.forEach(enc); }
      else if (x instanceof Tag) { parts.push(cborHead(6, x.tag)); enc(x.value); }
      else if (x instanceof Map) { parts.push(cborHead(5, x.size)); for (const [k, val] of x) { enc(k); enc(val); } }
      else if (typeof x === 'object') {
        const keys = Object.keys(x).filter((k) => x[k] !== undefined);
        parts.push(cborHead(5, keys.length)); for (const k of keys) { enc(k); enc(x[k]); }
      } else throw new Error('cbor: cannot encode ' + typeof x);
    })(v);
    return concat(parts);
  }
  // -> value; maps with only text keys become plain objects, others a Map. `end` is set to the bytes read.
  function cborDecode(bytes, at) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = at || 0;
    function need(n) { if (p + n > bytes.length) throw new Error('cbor: truncated'); }
    function arg(ai) {
      if (ai < 24) return ai;
      if (ai === 24) { need(1); return bytes[p++]; }
      if (ai === 25) { need(2); const v = dv.getUint16(p); p += 2; return v; }
      if (ai === 26) { need(4); const v = dv.getUint32(p); p += 4; return v; }
      if (ai === 27) { need(8); const v = dv.getUint32(p) * 0x100000000 + dv.getUint32(p + 4); p += 8; return v; }
      throw new Error('cbor: indefinite or reserved length');
    }
    function half(h) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * Math.pow(2, -14) * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024); }
    function dec() {
      need(1);
      const ib = bytes[p++], major = ib >> 5, ai = ib & 31;
      if (major === 7) {
        if (ai === 20) return false; if (ai === 21) return true; if (ai === 22 || ai === 23) return null;
        if (ai === 25) { need(2); const v = half(dv.getUint16(p)); p += 2; return v; }
        if (ai === 26) { need(4); const v = dv.getFloat32(p); p += 4; return v; }
        if (ai === 27) { need(8); const v = dv.getFloat64(p); p += 8; return v; }
        throw new Error('cbor: simple value ' + ai);
      }
      const n = arg(ai);
      if (major === 0) return n;
      if (major === 1) return -1 - n;
      if (major === 2) { need(n); const b = bytes.slice(p, p + n); p += n; return b; }
      if (major === 3) { need(n); const s = td.decode(bytes.subarray(p, p + n)); p += n; return s; }
      if (major === 4) { const a = []; for (let i = 0; i < n; i++) a.push(dec()); return a; }
      if (major === 5) {
        const ents = []; let allText = true;
        for (let i = 0; i < n; i++) { const k = dec(); const v = dec(); if (typeof k !== 'string') allText = false; ents.push([k, v]); }
        if (!allText) return new Map(ents);
        const o = {}; for (const [k, v] of ents) o[k] = v; return o;
      }
      if (major === 6) return new Tag(n, dec());
      throw new Error('cbor: major ' + major);
    }
    const value = dec();
    if (at === undefined && p !== bytes.length) throw new Error('cbor: ' + (bytes.length - p) + ' trailing bytes');
    cborDecode.end = p;
    return value;
  }
  const cbor = { encode: cborEncode, decode: cborDecode, Tag };

  // ---- JUMBF (ISO 19566-5) ------------------------------------------------------------------------------------------
  // C2PA box type UUIDs: four ASCII letters + 0011-0010-8000-00AA00389B71.
  const C2PA_UUID_TAIL = '00110010800000aa00389b71';
  const UUID = { store: 'c2pa', manifest: 'c2ma', assertions: 'c2as', claim: 'c2cl', signature: 'c2cs', cbor: 'cbor', json: 'json' };
  const uuidOf = (four) => concat([te.encode(four), unhex(C2PA_UUID_TAIL)]);
  function box(type, body) { return concat([u32(8 + body.length), te.encode(type), body]); }
  // a description box: UUID, toggles (requestable 1 + label 2 [+ private 0x10]), label + NUL, optional salt box
  function jumd(four, label, salt) {
    const parts = [uuidOf(four), new Uint8Array([salt ? 0x13 : 0x03]), te.encode(label), new Uint8Array([0])];
    if (salt) parts.push(box('c2sh', salt));
    return box('jumd', concat(parts));
  }
  // a superbox: its description and content boxes. `payload` (description + contents) is what a hashed URI covers.
  function superbox(four, label, contents, salt) {
    const payload = concat([jumd(four, label, salt)].concat(contents));
    return { bytes: concat([u32(8 + payload.length), te.encode('jumb'), payload]), payload };
  }
  // -> [{type, start, end, body, payload (box minus its 8-byte header), desc?, kids?}]
  function readBoxes(b, start, end) {
    const out = []; let o = start;
    while (o < end) {
      if (o + 8 > end) throw new Error('jumbf: truncated box header at ' + o);
      let len = ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3], h = 8;
      const type = td.decode(b.subarray(o + 4, o + 8));
      if (len === 1) { len = ((b[o + 8] << 24) >>> 0) * 0x100000000 + ((b[o + 12] << 24) >>> 0) + (b[o + 13] << 16) + (b[o + 14] << 8) + b[o + 15]; h = 16; }
      if (len === 0) len = end - o;
      if (len < h || o + len > end) throw new Error('jumbf: box ' + type + ' at ' + o + ' runs past its parent');
      const node = { type, start: o, end: o + len, body: b.subarray(o + h, o + len), payload: b.subarray(o + 8, o + len) };
      if (type === 'jumb') {
        node.kids = readBoxes(b, o + h, o + len);
        const d = node.kids[0];
        if (!d || d.type !== 'jumd') throw new Error('jumbf: superbox without a description at ' + o);
        node.desc = readJumd(d.body);
      }
      out.push(node); o += len;
    }
    return out;
  }
  function readJumd(body) {
    if (body.length < 17) throw new Error('jumbf: short description');
    const uuid = body.subarray(0, 16), toggles = body[16];
    let p = 17, label = '';
    if (toggles & 2) { const z = body.indexOf(0, p); if (z < 0) throw new Error('jumbf: label without NUL'); label = td.decode(body.subarray(p, z)); p = z + 1; }
    if (toggles & 4) p += 4;
    if (toggles & 8) p += 32;
    let salt = null;
    if (toggles & 0x10 && p < body.length) { const priv = readBoxes(body, p, body.length)[0]; if (priv && priv.type === 'c2sh') salt = priv.body.slice(); }
    const four = td.decode(uuid.subarray(0, 4));
    return { uuid: hex(uuid), four: hex(uuid.subarray(4)) === C2PA_UUID_TAIL ? four : '', toggles, label, salt };
  }
  const jumbf = { box, superbox, read: (b) => readBoxes(b, 0, b.length), uuidOf };

  // ---- DER (just what the certs need) -------------------------------------------------------------------------------
  function derLen(n) { if (n < 128) return new Uint8Array([n]); const b = []; while (n > 0) { b.unshift(n & 255); n = Math.floor(n / 256); } return new Uint8Array([0x80 | b.length].concat(b)); }
  const tlv = (tag, body) => concat([new Uint8Array([tag]), derLen(body.length), body]);
  const seq = (...xs) => tlv(0x30, concat(xs));
  const set = (...xs) => tlv(0x31, concat(xs));
  function derUint(bytes) { let i = 0; while (i < bytes.length - 1 && bytes[i] === 0) i++; let b = bytes.subarray(i); if (b[0] & 0x80) b = concat([new Uint8Array([0]), b]); return tlv(0x02, b); }
  const derSmallInt = (n) => derUint(new Uint8Array([n]));
  function derOid(s) {
    const a = s.split('.').map(Number), out = [a[0] * 40 + a[1]];
    for (let i = 2; i < a.length; i++) { let v = a[i]; const t = [v & 127]; v = Math.floor(v / 128); while (v > 0) { t.unshift((v & 127) | 128); v = Math.floor(v / 128); } out.push(...t); }
    return tlv(0x06, new Uint8Array(out));
  }
  function oidText(body) {
    const out = [Math.floor(body[0] / 40), body[0] % 40]; let v = 0;
    for (let i = 1; i < body.length; i++) { v = v * 128 + (body[i] & 127); if (!(body[i] & 128)) { out.push(v); v = 0; } }
    return out.join('.');
  }
  const derUtf8 = (s) => tlv(0x0c, te.encode(s));
  const derBits = (bytes, unused) => tlv(0x03, concat([new Uint8Array([unused || 0]), bytes]));
  const derOctets = (bytes) => tlv(0x04, bytes);
  const derBool = (v) => tlv(0x01, new Uint8Array([v ? 0xff : 0]));
  function derTime(ms) {
    const d = new Date(ms), p2 = (n) => String(n).padStart(2, '0'), y = d.getUTCFullYear();
    const rest = p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds()) + 'Z';
    return y < 2050 ? tlv(0x17, te.encode(p2(y % 100) + rest)) : tlv(0x18, te.encode(String(y) + rest));
  }
  // -> {tag, start, hlen, len, end, body}
  function derRead(b, at) {
    const tag = b[at]; let p = at + 1, len = b[p++];
    if (len & 0x80) { const n = len & 127; if (n < 1 || n > 4) throw new Error('der: bad length'); len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[p++]; }
    if (p + len > b.length) throw new Error('der: truncated');
    return { tag, start: at, hlen: p - at, len, end: p + len, body: b.subarray(p, p + len) };
  }
  function derKids(body) { const out = []; let p = 0; while (p < body.length) { const k = derRead(body, p); k.raw = body.subarray(k.start, k.end); out.push(k); p = k.end; } return out; }

  const OID = {
    ecdsaSha256: '1.2.840.10045.4.3.2', ecPublicKey: '1.2.840.10045.2.1', p256: '1.2.840.10045.3.1.7',
    cn: '2.5.4.3', o: '2.5.4.10', ou: '2.5.4.11', c: '2.5.4.6',
    basicConstraints: '2.5.29.19', keyUsage: '2.5.29.15', extKeyUsage: '2.5.29.37', ski: '2.5.29.14', aki: '2.5.29.35',
    documentSigning: '1.3.6.1.5.5.7.3.36', emailProtection: '1.3.6.1.5.5.7.3.4', c2paClaimSigning: '1.3.6.1.4.1.62558.2.1',
    anyEku: '2.5.29.37.0',
  };
  // ECDSA signatures: raw r||s (WebCrypto, COSE, the shells) <-> DER SEQUENCE{r, s} (X.509)
  function rawToDer(sig) { return seq(derUint(sig.subarray(0, 32)), derUint(sig.subarray(32, 64))); }
  function derToRaw(der) {
    const s = derRead(der, 0); if (s.tag !== 0x30) throw new Error('der: not an ECDSA signature');
    const [r, t] = derKids(s.body), fix = (x) => { let v = x.body; while (v.length > 32 && v[0] === 0) v = v.subarray(1); if (v.length > 32) throw new Error('der: integer too long'); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
    return concat([fix(r), fix(t)]);
  }
  // a P-256 public key, given as SPKI DER or as the 65-byte uncompressed point -> the point
  function ecPoint(pub) {
    if (pub.length === 65 && pub[0] === 4) return pub;
    const top = derRead(pub, 0), [alg, bits] = derKids(top.body);
    const [a1, a2] = derKids(alg.body);
    if (oidText(a1.body) !== OID.ecPublicKey || !a2 || oidText(a2.body) !== OID.p256) throw new Error('x509: not a P-256 key');
    const pt = bits.body.subarray(1); if (pt.length !== 65 || pt[0] !== 4) throw new Error('x509: not an uncompressed point');
    return pt;
  }
  const spkiOf = (point) => seq(seq(derOid(OID.ecPublicKey), derOid(OID.p256)), derBits(point));
  function derName(rdns) { return seq(...rdns.map(([oid, v]) => set(seq(derOid(oid), derUtf8(v))))); }
  const ext = (oid, critical, value) => critical ? seq(derOid(oid), derBool(true), derOctets(value)) : seq(derOid(oid), derOctets(value));
  async function keyIdOf(point) { return (await sha256(point)).slice(0, 20); }   // RFC 7093 method 1 (SHA-256, 160 bits)
  const DAY = 86400000;
  const CERT_YEARS = 10;   // a device cert outlives the device: without a trusted timestamp a checker reads it at check time

  // TBS: version 3, serial, ecdsa-with-SHA256, issuer, validity, subject, SPKI, extensions
  function tbsCert({ serial, issuer, subject, notBefore, notAfter, point, exts }) {
    return seq(tlv(0xa0, derSmallInt(2)), derUint(serial), seq(derOid(OID.ecdsaSha256)), derName(issuer),
      seq(derTime(notBefore), derTime(notAfter)), derName(subject), spkiOf(point), tlv(0xa3, seq(...exts)));
  }
  async function signTbs(tbs, sign) { return seq(tbs, seq(derOid(OID.ecdsaSha256)), derBits(rawToDer(await sign(tbs)))); }

  // The personal two-cert chain: a root CA cert (self-signed by the root key) and a leaf for the sign key, issued by
  // the root. rootSign/leaf keys may be WebCrypto or the shell's hardware keys: this only builds bytes and asks for
  // signatures. subject = the device key id shown to a checker (default: the sign key's id).
  async function selfChain({ rootSign, rootPub, leafPub, subject, now }) {
    const rootPt = ecPoint(rootPub), leafPt = ecPoint(leafPub);
    const rootKid = await keyIdOf(rootPt), leafKid = await keyIdOf(leafPt);
    const id = subject || hex(leafKid.subarray(0, 8)).toUpperCase();
    const t0 = Math.floor((now || Date.now()) / 1000) * 1000;
    const notAfter = t0 + CERT_YEARS * 365 * DAY;
    const serialOf = (kid) => { const s = kid.slice(0, 16); s[0] &= 0x7f; s[0] |= 0x40; return s; };   // positive, 16 bytes, fixed per key
    const O = 'GifOS Bodycam (personal)';
    const rootName = [[OID.o, O], [OID.cn, id + ' device root']];
    const leafName = [[OID.o, O], [OID.cn, id]];
    const rootTbs = tbsCert({ serial: serialOf(rootKid), issuer: rootName, subject: rootName, notBefore: t0, notAfter, point: rootPt, exts: [
      ext(OID.basicConstraints, true, seq(derBool(true), derSmallInt(0))),
      ext(OID.keyUsage, true, derBits(new Uint8Array([0x86]), 1)),           // digitalSignature, keyCertSign, cRLSign
      ext(OID.ski, false, derOctets(rootKid)),
    ] });
    const leafTbs = tbsCert({ serial: serialOf(leafKid), issuer: rootName, subject: leafName, notBefore: t0, notAfter, point: leafPt, exts: [
      ext(OID.basicConstraints, true, seq()),
      ext(OID.keyUsage, true, derBits(new Uint8Array([0x80]), 7)),           // digitalSignature
      ext(OID.extKeyUsage, false, seq(derOid(OID.documentSigning))),
      ext(OID.ski, false, derOctets(leafKid)),
      ext(OID.aki, false, seq(tlv(0x80, rootKid))),
    ] });
    const rootDer = await signTbs(rootTbs, rootSign);
    const leafDer = await signTbs(leafTbs, rootSign);
    return [leafDer, rootDer];
  }

  // -> {der, tbs, serial, issuer, subject, issuerDer, subjectDer, notBefore, notAfter, point, sigAlg, sig (raw),
  //     ext: {basic: {ca}, keyUsage: [bits], eku: [oids], ski, aki}}
  function parseName(n) {
    const out = {};
    for (const rdn of derKids(n.body)) for (const atv of derKids(rdn.body)) {
      const [o, v] = derKids(atv.body); const k = { [OID.cn]: 'CN', [OID.o]: 'O', [OID.ou]: 'OU', [OID.c]: 'C' }[oidText(o.body)] || oidText(o.body);
      out[k] = td.decode(v.body);
    }
    return out;
  }
  function parseTime(t) {
    const s = td.decode(t.body);
    const y = t.tag === 0x17 ? (+s.slice(0, 2) < 50 ? 2000 : 1900) + +s.slice(0, 2) : +s.slice(0, 4), r = t.tag === 0x17 ? s.slice(2) : s.slice(4);
    return Date.UTC(y, +r.slice(0, 2) - 1, +r.slice(2, 4), +r.slice(4, 6), +r.slice(6, 8), +r.slice(8, 10));
  }
  function parseCert(der) {
    const top = derRead(der, 0);
    if (top.tag !== 0x30 || top.end !== der.length) throw new Error('x509: not one DER certificate');
    const [tbsN, algN, sigN] = derKids(top.body);
    const f = derKids(tbsN.body); let i = 0;
    let version = 1; if (f[0].tag === 0xa0) { version = derKids(f[0].body)[0].body[0] + 1; i = 1; }
    const serial = f[i++].body, sigAlgIn = oidText(derKids(f[i++].body)[0].body), issuerN = f[i++], validity = derKids(f[i++].body), subjectN = f[i++], spkiN = f[i++];
    const c = {
      der, tbs: tbsN.raw, version, serial: hex(serial), sigAlg: oidText(derKids(algN.body)[0].body), sigAlgIn,
      issuer: parseName(issuerN), subject: parseName(subjectN), issuerDer: issuerN.raw, subjectDer: subjectN.raw,
      notBefore: parseTime(validity[0]), notAfter: parseTime(validity[1]), point: null, spki: spkiN.raw,
      sig: null, ext: { basic: null, keyUsage: [], eku: [], ski: null, aki: null, critical: [] },
    };
    try { c.point = ecPoint(c.spki); } catch (e) { c.point = null; }
    try { c.sig = derToRaw(sigN.body.subarray(1)); } catch (e) { c.sig = null; }
    for (; i < f.length; i++) {
      if (f[i].tag !== 0xa3) continue;
      for (const e of derKids(derKids(f[i].body)[0].body)) {
        const k = derKids(e.body), oid = oidText(k[0].body), crit = k.length === 3 && k[1].body[0] !== 0, val = k[k.length - 1].body;
        if (crit) c.ext.critical.push(oid);
        if (oid === OID.basicConstraints) { const kk = derKids(derRead(val, 0).body); c.ext.basic = { ca: !!(kk[0] && kk[0].tag === 0x01 && kk[0].body[0]) }; }
        else if (oid === OID.keyUsage) { const b = derRead(val, 0).body; const bits = []; for (let j = 1; j < b.length; j++) for (let t = 0; t < 8; t++) if (b[j] & (0x80 >> t)) bits.push((j - 1) * 8 + t); c.ext.keyUsage = bits; }
        else if (oid === OID.extKeyUsage) c.ext.eku = derKids(derRead(val, 0).body).map((x) => oidText(x.body));
        else if (oid === OID.ski) c.ext.ski = hex(derRead(val, 0).body);
        else if (oid === OID.aki) { const kk = derKids(derRead(val, 0).body).find((x) => x.tag === 0x80); c.ext.aki = kk ? hex(kk.body) : null; }
      }
    }
    return c;
  }
  async function importPoint(point) { return subtle().importKey('raw', point, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); }
  async function verifyRaw(point, sig, data) {
    try { return await subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, await importPoint(point), sig, data); } catch (e) { return false; }
  }
  // cert `c` was signed by the key `point`
  async function certSignedBy(c, point) { return !!(c.sig && point && c.sigAlg === OID.ecdsaSha256 && await verifyRaw(point, c.sig, c.tbs)); }
  function pemToDers(text) {
    const out = [], re = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g; let m;
    while ((m = re.exec(String(text)))) { const bin = atob(m[1].replace(/\s+/g, '')); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); out.push(b); }
    return out;
  }
  const x509 = { selfChain, parse: parseCert, signedBy: certSignedBy, ecPoint, spkiOf, rawToDer, derToRaw, pemToDers, OID };

  // ---- COSE_Sign1 (RFC 9052), ES256, detached payload ----------------------------------------------------------------
  const COSE_ALG = 1, COSE_X5CHAIN = 33, ES256 = -7, COSE_SIGN1_TAG = 18;
  function sigStructure(protectedBytes, payload) { return cborEncode(['Signature1', protectedBytes, new Uint8Array(0), payload]); }
  async function coseSign(payload, signer) {
    const certs = signer.certs || [];
    const prot = cborEncode(new Map([[COSE_ALG, ES256], [COSE_X5CHAIN, certs.length === 1 ? certs[0] : certs]]));
    const sig = await signer.sign(sigStructure(prot, payload));
    if (!(sig instanceof Uint8Array) || sig.length !== 64) throw new Error('signer: sign() must give raw r||s, 64 bytes');
    return cborEncode(new Tag(COSE_SIGN1_TAG, [prot, {}, null, sig]));
  }
  function coseRead(bytes) {
    let v = cborDecode(bytes);
    if (v instanceof Tag) { if (v.tag !== COSE_SIGN1_TAG) throw new Error('cose: tag ' + v.tag + ' is not COSE_Sign1'); v = v.value; }
    if (!Array.isArray(v) || v.length !== 4) throw new Error('cose: not a COSE_Sign1 array');
    const [prot, , payload, sig] = v;
    // C2PA claim signatures are detached: the signed bytes are the claim box, never a payload carried here
    if (payload !== null) throw new Error('cose: the payload must be detached (null)');
    const ph = prot.length ? cborDecode(prot) : new Map();
    const get = (h, k) => h instanceof Map ? h.get(k) : (h && h[k]);
    const alg = get(ph, COSE_ALG);
    // the chain is read from the signed (protected) header only
    const chain = get(ph, COSE_X5CHAIN);
    const certs = chain instanceof Uint8Array ? [chain] : Array.isArray(chain) ? chain : [];
    return { protectedBytes: prot, alg, certs, payload, sig };
  }
  const cose = { sign: coseSign, read: coseRead, sigStructure };

  // ---- C2PA manifest store -------------------------------------------------------------------------------------------
  const DIGITAL_CAPTURE = 'http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture';
  const L = { claim: 'c2pa.claim.v2', sig: 'c2pa.signature', assertions: 'c2pa.assertions', actions: 'c2pa.actions.v2', hash: 'c2pa.hash.data', segment: 'app.gifos.bodycam.segment', location: 'app.gifos.bodycam.location' };
  const GENERATOR = 'GifOS Bodycam';
  // a plain JSON-like value for CBOR: drop undefined and functions, keep Uint8Array
  function plain(v) {
    if (v === undefined || typeof v === 'function') return undefined;
    if (v === null || typeof v !== 'object' || v instanceof Uint8Array) return v;
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : plain(x)));
    const o = {}; for (const k of Object.keys(v)) { const x = plain(v[k]); if (x !== undefined) o[k] = x; } return o;
  }

  async function manifest({ fileName, mime, sha256: fileHash, when, segment, location, signer, app, random, signedAt }) {
    if (!signer || typeof signer.sign !== 'function' || !Array.isArray(signer.certs) || !signer.certs.length) throw new Error('c2pa.manifest: a signer with sign() and certs');
    const hash = typeof fileHash === 'string' ? unhex(fileHash) : fileHash;
    if (!(hash instanceof Uint8Array) || hash.length !== 32) throw new Error('c2pa.manifest: sha256 of the file (32 bytes or 64 hex)');
    const rand = random || randomBytes;
    const t = Number.isFinite(when) ? when : Date.now();
    const label = 'urn:c2pa:' + uuid4(rand);
    const agent = plain({ name: GENERATOR, version: app || undefined });
    const assertions = [
      [L.actions, { actions: [{ action: 'c2pa.created', digitalSourceType: DIGITAL_CAPTURE, when: new Date(t).toISOString(), softwareAgent: agent }] }],
      [L.hash, { exclusions: [], name: 'the file as recorded', alg: 'sha256', hash, pad: new Uint8Array(0) }],
      // signed: this device's clock when it signed (the cert's validity is read at this time; `when` is the capture)
      [L.segment, plain(Object.assign({ v: 1 }, segment || {}, { mime: mime || undefined, keyStore: signer.keyStore || 'unknown', signed: Number.isFinite(signedAt) ? signedAt : Date.now() }))],
    ];
    if (location) assertions.push([L.location, plain({ lat: location.lat, lon: location.lon, acc: location.acc, at: location.at })]);
    const boxes = assertions.map(([lab, data]) => superbox('cbor', lab, [box('cbor', cborEncode(data))], rand(16)));
    const refs = [];
    for (let i = 0; i < boxes.length; i++) refs.push({ url: 'self#jumbf=' + L.assertions + '/' + assertions[i][0], hash: await sha256(boxes[i].payload) });
    const claim = {
      instanceID: 'xmp:iid:' + uuid4(rand),
      claim_generator_info: agent,
      signature: 'self#jumbf=/c2pa/' + label + '/' + L.sig,
      created_assertions: refs,
      'dc:title': fileName ? String(fileName) : undefined,
      alg: 'sha256',
    };
    const claimBytes = cborEncode(claim);
    const sigBytes = await coseSign(claimBytes, signer);
    const store = superbox('c2pa', 'c2pa', [
      superbox('c2ma', label, [
        superbox('c2as', L.assertions, boxes.map((b) => b.bytes)).bytes,
        superbox('c2cl', L.claim, [box('cbor', claimBytes)]).bytes,
        superbox('c2cs', L.sig, [box('cbor', sigBytes)]).bytes,
      ]).bytes,
    ]);
    return store.bytes;
  }

  // -> the active (last) manifest: {label, claim, claimBytes, assertions {label: data}, assertionList [{label, payload, salt}],
  //    certs [DER], signature {alg, sig, protectedBytes}, manifests: count}
  function read(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    const top = readBoxes(bytes, 0, bytes.length);
    if (top.length !== 1 || top[0].type !== 'jumb' || top[0].desc.four !== 'c2pa') throw new Error('not a C2PA manifest store');
    const mans = top[0].kids.slice(1).filter((k) => k.type === 'jumb' && k.desc.four === 'c2ma');
    if (!mans.length) throw new Error('the manifest store holds no manifest');
    const m = mans[mans.length - 1];
    const part = (four) => m.kids.slice(1).find((k) => k.type === 'jumb' && k.desc.four === four);
    const as = part('c2as'), cl = part('c2cl'), sg = part('c2cs');
    if (!as || !cl || !sg) throw new Error('the manifest lacks ' + [!as && 'assertions', !cl && 'a claim', !sg && 'a signature'].filter(Boolean).join(', '));
    if (cl.desc.label !== L.claim) throw new Error('claim ' + cl.desc.label + ': only ' + L.claim + ' is read');
    const content = (sb) => { const c = sb.kids[1]; if (!c) throw new Error(sb.desc.label + ': no content box'); return c; };
    const claimBytes = content(cl).body;
    const claim = cborDecode(claimBytes);
    const assertions = {}, assertionList = [];
    for (const a of as.kids.slice(1)) {
      if (a.type !== 'jumb') continue;
      if (Object.prototype.hasOwnProperty.call(assertions, a.desc.label)) throw new Error('two assertions labelled ' + a.desc.label);
      const c = content(a); let data = null;
      if (c.type === 'cbor') data = cborDecode(c.body);
      else if (c.type === 'json') data = JSON.parse(td.decode(c.body));
      assertions[a.desc.label] = data;
      assertionList.push({ label: a.desc.label, payload: a.payload, salt: a.desc.salt, data });
    }
    const signature = coseRead(content(sg).body);
    return { label: m.desc.label, claim, claimBytes, assertions, assertionList, certs: signature.certs, signature, manifests: mans.length };
  }

  // ---- verify one sidecar (+ the file it binds) ----------------------------------------------------------------------
  // anchors: trust anchors (DER), e.g. an agency CA. Without one a valid manifest is "signed, signer not on a trust list".
  async function verify({ sidecar, file, anchors }) {
    const why = [];
    const out = { ok: false, structureOk: false, sigOk: false, chainOk: false, refsOk: false, hashOk: null, signer: { subject: '', keyId: '', keyStore: '', trusted: false, anchor: '' }, when: null, manifest: null, why };
    let m;
    try { m = read(sidecar); out.structureOk = true; } catch (e) { why.push('structure: ' + e.message); return out; }
    out.manifest = m;
    // assertions are the ones the claim names, by hash: every value reported below is read from `signed`, the
    // boxes whose bytes matched a claim reference, never from a lookup by label
    const refs = [].concat(m.claim.created_assertions || [], m.claim.gathered_assertions || []);
    let refsOk = refs.length > 0;
    const signed = Object.create(null), named = new Set();
    const relPre = 'self#jumbf=' + L.assertions + '/', absPre = 'self#jumbf=/c2pa/' + m.label + '/' + L.assertions + '/';
    for (const r of refs) {
      const url = String(r && r.url || '');
      const lab = url.startsWith(relPre) ? url.slice(relPre.length) : url.startsWith(absPre) ? url.slice(absPre.length) : '';
      if (!lab || lab.indexOf('/') >= 0) { refsOk = false; why.push('the claim names an assertion by an unreadable link ' + url); continue; }
      if (named.has(lab)) { refsOk = false; why.push('the claim names assertion ' + lab + ' twice'); continue; }
      named.add(lab);
      const hits = m.assertionList.filter((x) => x.label === lab);
      if (!hits.length) { refsOk = false; why.push('assertion ' + lab + ' is named by the claim but missing'); continue; }
      if (hits.length > 1 || !(r.hash instanceof Uint8Array) || !eq(await sha256(hits[0].payload), r.hash)) { refsOk = false; why.push('assertion ' + lab + ' does not match its hash in the claim'); continue; }
      signed[lab] = hits[0].data;
    }
    for (const a of m.assertionList) if (!named.has(a.label)) { refsOk = false; why.push('assertion ' + a.label + ' is not named by the claim'); }
    out.refsOk = refsOk;
    const seg = signed[L.segment] || {};
    out.signer.keyStore = seg.keyStore || '';
    const act = ((signed[L.actions] || {}).actions || []).find((x) => x.action === 'c2pa.created');
    out.when = act && act.when ? Date.parse(act.when) : null;
    // the certs
    let certs = [];
    try { certs = m.certs.map(parseCert); } catch (e) { why.push('certificate: ' + e.message); }
    const leaf = certs[0];
    if (!leaf) why.push('no signing certificate in the signature');
    else {
      out.signer.subject = [leaf.subject.O, leaf.subject.CN].filter(Boolean).join(', ');
      // the device id is the key's own (what selfChain writes as the CN): a certificate's SKI or CN is only its word
      out.signer.keyId = hex((await sha256(leaf.point || new Uint8Array(0))).subarray(0, 8)).toUpperCase();
      out.signer.key = leaf.point ? hex(leaf.point) : '';
    }
    // the claim signature
    if (m.signature.alg !== ES256) why.push('signature algorithm ' + m.signature.alg + ' (only ES256 is used)');
    else if (leaf && leaf.point) {
      out.sigOk = await verifyRaw(leaf.point, m.signature.sig, sigStructure(m.signature.protectedBytes, m.claimBytes));
      if (!out.sigOk) why.push('the claim signature does not verify with the certificate it carries');
    }
    // the chain: each cert issued by the next, the last self-signed or issued by an anchor; the leaf fit to sign
    if (leaf) {
      let chainOk = true;
      if (leaf.version !== 3) { chainOk = false; why.push('signing certificate is not X.509 v3'); }
      if (leaf.ext.basic && leaf.ext.basic.ca) { chainOk = false; why.push('signing certificate is a CA certificate'); }
      if (leaf.ext.keyUsage.indexOf(0) < 0) { chainOk = false; why.push('signing certificate lacks digitalSignature'); }
      if (!leaf.ext.eku.some((e) => e === OID.documentSigning || e === OID.emailProtection || e === OID.c2paClaimSigning) || leaf.ext.eku.indexOf(OID.anyEku) >= 0) { chainOk = false; why.push('signing certificate lacks a signing EKU'); }
      if (certs.length > 1 && eq(leaf.issuerDer, leaf.subjectDer)) { chainOk = false; why.push('signing certificate is self-signed'); }
      const at = Number.isFinite(seg.signed) ? seg.signed : out.when;
      if (at !== null && (at < leaf.notBefore || at > leaf.notAfter)) { chainOk = false; why.push('signed at ' + new Date(at).toISOString() + ' (device clock), outside the certificate validity'); }
      for (let i = 0; i + 1 < certs.length; i++) {
        if (!eq(certs[i].issuerDer, certs[i + 1].subjectDer) || !(await certSignedBy(certs[i], certs[i + 1].point))) { chainOk = false; why.push('certificate ' + i + ' was not issued by certificate ' + (i + 1)); }
        else if (!(certs[i + 1].ext.basic && certs[i + 1].ext.basic.ca)) { chainOk = false; why.push('certificate ' + (i + 1) + ' is not a CA'); }
      }
      const top = certs[certs.length - 1];
      const selfIssued = eq(top.issuerDer, top.subjectDer);
      if (selfIssued && !(await certSignedBy(top, top.point))) { chainOk = false; why.push('the root certificate signature does not verify'); }
      out.chainOk = chainOk;
      // trust: a cert in the chain IS an anchor, or the top was issued by one
      const anc = (anchors || []).map((a) => { try { return parseCert(a instanceof Uint8Array ? a : new Uint8Array(a)); } catch (e) { return null; } }).filter(Boolean);
      for (const a of anc) {
        let hit = certs.some((c) => eq(c.der, a.der));
        if (!hit && !selfIssued && eq(top.issuerDer, a.subjectDer)) hit = await certSignedBy(top, a.point);
        if (hit) { out.signer.trusted = true; out.signer.anchor = [a.subject.O, a.subject.CN].filter(Boolean).join(', '); break; }
      }
    }
    // the hard binding
    const hd = signed[L.hash];
    if (!hd || !(hd.hash instanceof Uint8Array)) why.push('no ' + L.hash + ' hard binding');
    else if (hd.exclusions && hd.exclusions.length) why.push(L.hash + ' has exclusions (the recorder writes none)');
    if (file && hd && hd.hash instanceof Uint8Array) {
      out.hashOk = eq(await sha256(file instanceof Uint8Array ? file : new Uint8Array(file)), hd.hash);
      if (!out.hashOk) why.push('the file bytes do not match the signed hash');
    }
    out.sha256 = hd && hd.hash instanceof Uint8Array ? hex(hd.hash) : '';
    out.segment = signed[L.segment] || null;
    out.location = signed[L.location] || null;
    out.ok = out.structureOk && out.refsOk && out.sigOk && out.chainOk && !!(hd && hd.hash) && out.hashOk !== false && why.length === 0;
    return out;
  }

  // ---- signers -------------------------------------------------------------------------------------------------------
  const ECDSA = { name: 'ECDSA', hash: 'SHA-256' };
  async function rawPub(key) { return new Uint8Array(await subtle().exportKey('raw', key)); }
  // A browser or Node seat. opts.keys = {root, sign} CryptoKeyPairs to reuse (kept by the caller, e.g. in IndexedDB);
  // opts.certs = the chain made for them before. New keys are non-extractable.
  async function webcryptoSigner(opts) {
    opts = opts || {};
    const gen = () => subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const keys = opts.keys || { root: await gen(), sign: await gen() };
    const signWith = (k) => async (bytes) => new Uint8Array(await subtle().sign(ECDSA, k.privateKey, bytes));
    const certs = opts.certs || await selfChain({ rootSign: signWith(keys.root), rootPub: await rawPub(keys.root.publicKey), leafPub: await rawPub(keys.sign.publicKey), subject: opts.subject, now: opts.now });
    return { keyStore: 'webcrypto', sign: signWith(keys.sign), certs, keys };
  }
  // The app shell's hardware keys (design A5): request(cmd, args) -> Promise<reply>, the GifosNative bridge.
  // key.make {name, challenge} -> {pub (SPKI b64), store, attestation}; key.sign {name, data b64} -> {sig b64, raw r||s};
  // key.cert {name, set?} -> {certs: [b64]}. The chain is made once and kept by the shell (key.cert set).
  async function bridgeSigner(request, opts) {
    opts = opts || {};
    const ROOT = 'gifos.bodycam.root', SIGN = 'gifos.bodycam.sign';
    const make = async (name) => { const r = await request('key.make', { name, challenge: opts.challenge || '' }); if (!r || !r.pub) throw new Error('key.make ' + name + ': ' + (r && (r.error || r.err) || 'no key')); return r; };
    const signWith = (name) => async (bytes) => { const r = await request('key.sign', { name, data: b64(bytes) }); if (!r || !r.sig) throw new Error('key.sign ' + name + ': ' + (r && (r.error || r.err) || 'no signature')); return unb64(r.sig); };
    const rootK = await make(ROOT), signK = await make(SIGN);
    let held = await request('key.cert', { name: SIGN });
    let certs = held && Array.isArray(held.certs) && held.certs.length ? held.certs.map(unb64) : null;
    // a held chain must be for this sign key (a re-made key needs a new chain)
    if (certs) { try { if (!eq(parseCert(certs[0]).point, ecPoint(unb64(signK.pub)))) certs = null; } catch (e) { certs = null; } }
    if (!certs) {
      certs = await selfChain({ rootSign: signWith(ROOT), rootPub: unb64(rootK.pub), leafPub: unb64(signK.pub), subject: opts.subject, now: opts.now });
      await request('key.cert', { name: SIGN, set: certs.map(b64) });
    }
    return { keyStore: signK.store || 'tee', sign: signWith(SIGN), certs, attestation: signK.attestation || [] };
  }

  // THE device signer (what the recorder calls): one key and one cert chain per device, the same across a shift and
  // reloads. Now: WebCrypto keys, non-extractable, kept in this origin's IndexedDB (a CryptoKey is stored as itself;
  // its private half never leaves the browser). Node or no IndexedDB: kept for this process only. The app shell's
  // hardware keys (bridgeSigner over GifosNative.request) take this place when the shell answers key.make.
  const IDB = { db: 'gifos-c2pa', store: 'keys', id: 'device' };
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      const open = root.indexedDB.open(IDB.db, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(IDB.store);
      open.onerror = () => rej(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction(IDB.store, mode), st = tx.objectStore(IDB.store);
        let out; const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
        tx.oncomplete = () => { db.close(); res(out); }; tx.onerror = () => { db.close(); rej(tx.error); }; tx.onabort = () => { db.close(); rej(tx.error); };
      };
    });
  }
  let deviceSigner = null;
  async function makeDeviceSigner() {
    if (!root.indexedDB) return webcryptoSigner();
    const held = await idb('readonly', (st) => st.get(IDB.id)).catch(() => null);
    if (held && held.root && held.sign && Array.isArray(held.certs)) return webcryptoSigner({ keys: { root: held.root, sign: held.sign }, certs: held.certs.map((c) => new Uint8Array(c)) });
    const s = await webcryptoSigner();
    await idb('readwrite', (st) => st.put({ root: s.keys.root, sign: s.keys.sign, certs: s.certs }, IDB.id));
    return s;
  }
  // In the GifOS app the shell's hardware key signs (StrongBox / TEE on Android, Secure Enclave on iPhone: info().keys);
  // a shell that cannot make one leaves the browser key in its place (the key store in every manifest says which).
  function shellKeys() {
    try { const N = root.GifosNative; return N && typeof N.request === 'function' && N.info && N.info().keys ? (c, a) => N.request(c, a) : null; } catch (e) { return null; }
  }
  function signer() {
    const req = shellKeys();
    if (!deviceSigner) deviceSigner = (req ? bridgeSigner(req).catch(() => makeDeviceSigner()) : makeDeviceSigner()).catch((e) => { deviceSigner = null; throw e; });
    return deviceSigner;
  }

  GifOS.c2pa = {
    signer, webcryptoSigner, bridgeSigner, selfChain, manifest, read, verify,
    cbor, jumbf, cose, x509, sha256, hex, unhex, concat, LABELS: L, DIGITAL_CAPTURE,
  };
  if (typeof module === 'object' && module.exports) module.exports = GifOS.c2pa;
})(typeof window !== 'undefined' ? window : globalThis);
