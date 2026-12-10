/*
 * remotectl/pair.js — Remote Control pairing: who may drive this computer, proven per device.
 * Layer: Core
 *
 * THE HOME COMPUTER keeps, on this device only (never synced, never sent but to a phone it just allowed):
 *   - its Remote Control room: a hosted room whose host key only this computer holds, with a room password, both made
 *     at random the first time; the room name and password come from a home secret H;
 *   - the grant list: each paired phone's passkey public key, its name and when it was added. Only a real tap at this
 *     computer adds one (grant() refuses an event the page dispatched itself, so nothing done over Remote Control can add
 *     a device), and Remove takes one off at once.
 * THE PHONE keeps a passkey it made at pairing (the platform's own key: its private part never leaves the phone's
 * authenticator, and every use needs the phone's fingerprint, face or PIN) and the home's record (H, room, verifier).
 *
 * PAIRING happens while standing at the home computer. Its Remote Control screen shows a link and QR code for a
 * one-time PAIRING ROOM: a fresh hosted room (its host key made at random and kept only here), its verifier, and a
 * one-time secret P that is the room's password and the pairing code. The link never carries H. The phone opens it,
 * and only after its own tap (and, if it already has a home, a second tap that confirms replacing it) makes its passkey,
 * joins the pairing room, checks the seat it talks to proved that room's host key, and offers its public key with P.
 * The home computer asks "Allow <phone> to control this computer?" with a 48-bit fingerprint both screens show; only
 * its own Allow tap adds the grant, and only then does it send H, the session room and its verifier, on that
 * authenticated, encrypted channel. The phone keeps them only then. The first offer spends P; the pairing room ends
 * after RC_PAIR_MS whatever happens.
 * EACH SESSION the home computer sends a fresh challenge to one seat; the phone's passkey signs (a WebAuthn assertion,
 * user verified) a digest of the room, its verifier, the device, the challenge and BOTH seats of that channel, and the
 * phone signs only for a seat that proved the room's host key (its own home). The home checks the assertion against
 * the grant list for the seat it arrived from: the right key, this site, the user-verified flag, a rising counter.
 * The unlock also vouches for a session key the phone made for this session alone: a new channel in the same session
 * (a dropped link back on a new seat) is proven with it, without a second fingerprint. Holding H alone reaches the room
 * and nothing else. Remove re-keys the room.
 * ES5 + Promises, like the pages that load it.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.rcPair) return;
  var T = function () { return GifOS.timings || {}; };
  var subtle = function () { return root.crypto && root.crypto.subtle; };
  var HOME_KEY = 'gifos_rc_home', GRANTS_KEY = 'gifos_rc_grants', PHONE_KEY = 'gifos_rc_phone', PAIRING_KEY = 'gifos_rc_pairing', PAIRROOMS_KEY = 'gifos_rc_pairrooms';
  var CTX = 'gifos-rc1';
  var ES256 = -7, RS256 = -257;

  function enc(s) { return new TextEncoder().encode(s); }
  function hex(buf) { var a = new Uint8Array(buf), s = ''; for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16); return s; }
  function rand(n) { var a = new Uint8Array(n); root.crypto.getRandomValues(a); return a; }
  function b64u(bytes) { var s = ''; var a = new Uint8Array(bytes); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = root.atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function tabStore() { try { return root.sessionStorage; } catch (e) { return null; } }
  function readJson(k, d, s) { try { var v = JSON.parse((s || store()).getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJson(k, v, s) { (s || store()).setItem(k, JSON.stringify(v)); }
  function drop(s, k) { try { s.removeItem(k); } catch (e) {} }
  function sha(s) { return subtle().digest('SHA-256', typeof s === 'string' ? enc(s) : s); }
  function cat(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }
  function same(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
  function bytesOfHex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  // HKDF-SHA-256(secret hex, info) -> hex of n bytes
  function derive(Hhex, info, n) {
    return subtle().importKey('raw', bytesOfHex(Hhex), 'HKDF', false, ['deriveBits'])
      .then(function (k) { return subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc(CTX), info: enc(info) }, k, n * 8); })
      .then(hex);
  }
  var HEX64 = /^[0-9a-f]{64}$/, ROOM_RE = /^rc-[0-9a-f]{16}$/, VER_RE = /^[0-9a-f]{24}$/, DEV_RE = /^[0-9a-f]{32}$/, B64U = /^[A-Za-z0-9_-]+$/;
  function keyVpw(room, v) { return 'gifos_vpw_' + room + '.' + v; }
  function keyVpwAt(room, v) { return 'gifos_vpwat_' + room + '.' + v; }
  function keyVadm(room, v) { return 'gifos_vadm_' + room + '.' + v; }
  // everything the meeting keeps on this device for one room (the host key, the room password, when it was set, its epoch)
  function dropRoom(s, room, v) { if (!s) return; ['gifos_vadm_', 'gifos_vpw_', 'gifos_vpwat_', 'gifos_vpwep_'].forEach(function (p) { drop(s, p + room + '.' + v); }); }

  // ---- the home computer --------------------------------------------------------------------------------------------
  // The session room from H: its name and its guest password (the phone derives the same two once it is given H).
  function roomFromH(H) {
    return Promise.all([derive(H, 'room', 8), derive(H, 'pw', 16)]).then(function (r) { return { room: 'rc-' + r[0], pw: r[1] }; });
  }
  // A hosted room: host key K kept here, the guest password kept here (the core reads both where a host's page keeps them).
  function hostRoom(room, pw, verifierOf) {
    var K = hex(rand(32));
    return Promise.resolve(verifierOf(K)).then(function (v) {
      v = String(v || '').toLowerCase();
      if (!VER_RE.test(v)) throw new Error('no verifier');
      var s = store();
      s.setItem(keyVadm(room, v), K);
      s.setItem(keyVpw(room, v), pw);
      s.setItem(keyVpwAt(room, v), String(Date.now()));
      return v;
    });
  }
  // home(verifierOf) -> { H, room, v }: this computer's Remote Control room, made the first time. verifierOf(K) is the
  // meeting's own verifier of a host key (GifOS.net: edKeysFromSeedHex(K).verifier), so the room is an ordinary hosted
  // room whose host is this computer.
  function home(verifierOf) {
    var h = readJson(HOME_KEY, null);
    if (h && HEX64.test(h.H || '') && ROOM_RE.test(h.room || '') && VER_RE.test(h.v || '')) return Promise.resolve({ H: h.H, room: h.room, v: h.v });
    var H = hex(rand(32));
    return roomFromH(H).then(function (r) {
      return hostRoom(r.room, r.pw, verifierOf).then(function (v) {
        writeJson(HOME_KEY, { H: H, room: r.room, v: v, at: Date.now() });
        return { H: H, room: r.room, v: v };
      });
    });
  }
  // THE PAIRING ROOM (one per "Pair a phone" tap, this tab only): a random hosted room, its verifier, and the one-time
  // secret P (64 hex) whose derived password lets the phone in and which the phone offers back as the code.
  function startPairing(verifierOf) {
    endPairing();
    var P = hex(rand(32)), room = 'rc-' + hex(rand(8));
    return derive(P, 'pw', 16).then(function (pw) {
      return hostRoom(room, pw, verifierOf).then(function (v) {
        var rec = { P: P, room: room, v: v, until: Date.now() + (T().RC_PAIR_MS || 0), spent: false };
        writeJson(PAIRING_KEY, rec, tabStore());
        var all = readJson(PAIRROOMS_KEY, []); if (!Array.isArray(all)) all = []; all.push({ room: room, v: v }); writeJson(PAIRROOMS_KEY, all.slice(-20));
        return rec;
      });
    });
  }
  // The pairing in progress in this tab, or null (one past its time is ended here).
  function pairing() {
    var p = readJson(PAIRING_KEY, null, tabStore());
    if (!p || !HEX64.test(p.P || '') || !ROOM_RE.test(p.room || '') || !VER_RE.test(p.v || '')) return null;
    if (!(Date.now() <= p.until)) { endPairing(); return null; }
    return p;
  }
  // codeOk(code): the offered code is this pairing's P, not yet spent. spend(): the first offer spends it.
  function codeOk(code) { var p = pairing(); return !!(p && !p.spent && typeof code === 'string' && same(enc(code), enc(p.P))); }
  function spend() { var p = pairing(); if (p) { p.spent = true; writeJson(PAIRING_KEY, p, tabStore()); } }
  // endPairing(): the pairing room's host key, password and record are gone.
  function endPairing() {
    var p = readJson(PAIRING_KEY, null, tabStore()), s = store();
    if (p && p.room && p.v && s) { dropRoom(s, p.room, p.v); forgetPairRoom(p.room); }
    var t = tabStore(); if (t) drop(t, PAIRING_KEY);
  }
  function forgetPairRoom(room) { try { var all = readJson(PAIRROOMS_KEY, []), keep = (Array.isArray(all) ? all : []).filter(function (x) { return x && x.room !== room; }); if (keep.length) writeJson(PAIRROOMS_KEY, keep); else drop(store(), PAIRROOMS_KEY); } catch (e) {} }
  // sweepPairings(): a tab closed mid-pairing leaves its pairing room's keys in this device's storage; every listed
  // pairing room but this tab's own is dropped
  function sweepPairings() {
    var cur = readJson(PAIRING_KEY, null, tabStore()), s = store(), all = readJson(PAIRROOMS_KEY, []);
    if (!s || !Array.isArray(all) || !all.length) { if (s && s.getItem(PAIRROOMS_KEY) != null && (!Array.isArray(all) || !all.length)) drop(s, PAIRROOMS_KEY); return; }
    all.forEach(function (x) { if (x && ROOM_RE.test(x.room || '') && VER_RE.test(x.v || '') && !(cur && cur.room === x.room)) dropRoom(s, x.room, x.v); });
    var keep = all.filter(function (x) { return x && cur && cur.room === x.room; });
    if (keep.length) writeJson(PAIRROOMS_KEY, keep); else drop(s, PAIRROOMS_KEY);
  }
  // The link the phone opens: the pairing room, its verifier and P. Everything after # stays in the browser (a hash never
  // reaches a server). H is never in it.
  function pairLink(base, rec, name) {
    var p = b64u(enc(JSON.stringify({ room: rec.room, v: rec.v, s: rec.P, n: String(name || '').slice(0, 64) })));
    return String(base || '') + '/remotectl.html#pair=' + p;
  }
  function grants() { var g = readJson(GRANTS_KEY, []); return Array.isArray(g) ? g.filter(function (x) { return x && DEV_RE.test(x.id || '') && x.pub && B64U.test(x.pub.spki || ''); }) : []; }
  // grant(ev, dev): ONLY from the person's own tap at this computer. An event the page dispatched (isTrusted false, which
  // includes every event Remote Control itself injects) is refused, so no remote session can add a controlling device.
  // dev: { id, pub: { spki (b64u), alg }, name }
  // The event must also be the one this window is dispatching right now (window.event): a script elsewhere (the session
  // frame shares this origin) cannot hand in a made-up object that says isTrusted.
  function grant(ev, dev) {
    if (!ev || ev.isTrusted !== true || root.event !== ev) return false;
    if (!dev || !DEV_RE.test(dev.id || '') || !dev.pub || typeof dev.pub !== 'object' || !B64U.test(dev.pub.spki || '') || (dev.pub.alg !== ES256 && dev.pub.alg !== RS256)) return false;
    var g = grants().filter(function (x) { return x.id !== dev.id; });
    g.push({ id: dev.id, pub: { spki: String(dev.pub.spki), alg: dev.pub.alg }, name: String(dev.name || 'Phone').slice(0, 64), at: Date.now(), count: 0 });
    writeJson(GRANTS_KEY, g);
    return true;
  }
  // What the home sends the phone it just allowed, on that seat's authenticated channel: the session room and H.
  function welcome() {
    var h = readJson(HOME_KEY, null);
    if (!h || !HEX64.test(h.H || '') || !ROOM_RE.test(h.room || '') || !VER_RE.test(h.v || '')) return null;
    return { H: h.H, room: h.room, v: h.v };
  }
  // remove(id): local and instant; the next session of that phone fails its challenge.
  function remove(id) { var g = grants(), n = g.filter(function (x) { return x.id !== id; }); writeJson(GRANTS_KEY, n); return n.length !== g.length; }
  // A fresh challenge for one session.
  function challenge() { return b64u(rand(32)); }
  // the signed words: this room and its verifier, this device, this challenge, and BOTH seats of this channel (the
  // phone's and the home's), so a proof made for one channel or one room is worth nothing on another. The passkey signs
  // their digest as its WebAuthn challenge.
  // skey: the session key the phone made for this session (below), so the unlock also vouches for it.
  function skeyStr(k) { return k && typeof k.x === 'string' && typeof k.y === 'string' && k.x.length < 100 && k.y.length < 100 && B64U.test(k.x) && B64U.test(k.y) ? k.x + '.' + k.y : ''; }
  function msgOf(room, v, n, devId, phoneSeat, homeSeat, skey, kind) { return enc(CTX + '|' + (kind || 'session') + '|' + room + '|' + v + '|' + devId + '|' + n + '|' + String(phoneSeat || '') + '|' + String(homeSeat || '') + '|' + skeyStr(skey)); }
  function challengeOf(room, v, n, devId, phoneSeat, homeSeat, skey) { return sha(msgOf(room, v, n, devId, phoneSeat, homeSeat, skey)); }
  // An ES256 signature as the authenticator gives it (ASN.1 DER) -> the 64 raw bytes WebCrypto checks.
  function derToRaw(der) {
    var d = new Uint8Array(der), i = 0;
    if (d[i++] !== 0x30) return null;
    var len = d[i++]; if (len & 0x80) i += len & 0x7f;
    var out = new Uint8Array(64);
    for (var k = 0; k < 2; k++) {
      if (d[i++] !== 0x02) return null;
      var n = d[i++], v = d.subarray(i, i + n); i += n;
      while (v.length > 32 && v[0] === 0) v = v.subarray(1);
      if (v.length > 32) return null;
      out.set(v, k * 32 + (32 - v.length));
    }
    return out;
  }
  function importPub(pub) {
    var spki = unb64u(pub.spki);
    if (pub.alg === ES256) return subtle().importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (pub.alg === RS256) return subtle().importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return Promise.reject(new Error('alg'));
  }
  // verify(s, proof, phoneSeat, homeSeat) -> the grant, or null. s: { room, v, n (this seat's challenge), origin, rpId }
  // (origin/rpId: this page's own); proof: { dev, ad, cd, sig, skey } (b64u: authenticator data, client data JSON,
  // signature; skey: the session key's public x/y the unlock vouches for).
  // phoneSeat: the seat the proof ARRIVED from; homeSeat: this computer's own seat.
  function verify(s, proof, phoneSeat, homeSeat) {
    if (!phoneSeat || !homeSeat || !s || !proof || typeof proof !== 'object') return Promise.resolve(null);
    var g = grants().filter(function (x) { return x.id === proof.dev; })[0];
    var str = function (x, max) { return typeof x === 'string' && x.length > 0 && x.length <= max && B64U.test(x); };
    if (!g || !str(proof.ad, 2000) || !str(proof.cd, 3000) || !str(proof.sig, 1200) || !skeyStr(proof.skey) || typeof s.n !== 'string' || s.n.length > 100) return Promise.resolve(null);
    var ad = unb64u(proof.ad), cdBytes = unb64u(proof.cd), sig = unb64u(proof.sig), cd;
    try { cd = JSON.parse(new TextDecoder().decode(cdBytes)); } catch (e) { return Promise.resolve(null); }
    if (!cd || cd.type !== 'webauthn.get' || cd.origin !== s.origin || cd.crossOrigin === true || ad.length < 37) return Promise.resolve(null);
    var flags = ad[32];
    if (!(flags & 1) || !(flags & 4)) return Promise.resolve(null);   // user present AND user verified (fingerprint, face or PIN)
    var count = ((ad[33] << 24) >>> 0) + (ad[34] << 16) + (ad[35] << 8) + ad[36];
    return Promise.all([challengeOf(s.room, s.v, s.n, g.id, phoneSeat, homeSeat, proof.skey), sha(s.rpId), sha(cdBytes)]).then(function (h) {
      if (cd.challenge !== b64u(h[0])) return null;
      if (!same(ad.subarray(0, 32), new Uint8Array(h[1]))) return null;
      if (g.count && !(count > g.count)) return null;   // a counter that does not rise: a copied or replayed authenticator
      var signed = cat(ad, new Uint8Array(h[2]));
      return importPub(g.pub).then(function (k) {
        if (g.pub.alg === ES256) { var raw = derToRaw(sig); if (!raw) return false; return subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, k, raw, signed); }
        return subtle().verify({ name: 'RSASSA-PKCS1-v1_5' }, k, sig, signed);
      }).then(function (ok) {
        if (!ok) return null;
        if (count) { var all = grants(); all.forEach(function (x) { if (x.id === g.id) x.count = count; }); writeJson(GRANTS_KEY, all); }
        return g;
      });
    }).then(null, function () { return null; });
  }

  // A NEW CHANNEL IN THE SAME SESSION (the phone's link dropped and came back on a new seat): the phone proves itself
  // again with the session key its unlock vouched for, over a fresh challenge bound to both new seats, without asking
  // for the fingerprint again. The home accepts it only while that session lives and the device is still on the list.
  function resumeVerify(skey, s, devId, sig, phoneSeat, homeSeat) {
    if (!phoneSeat || !homeSeat || !skeyStr(skey) || typeof sig !== 'string' || sig.length > 200 || !B64U.test(sig) || typeof s.n !== 'string' || s.n.length > 100) return Promise.resolve(false);
    if (!grants().some(function (x) { return x.id === devId; })) return Promise.resolve(false);
    return subtle().importKey('jwk', { kty: 'EC', crv: 'P-256', x: skey.x, y: skey.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      .then(function (k) { return subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64u(sig), msgOf(s.room, s.v, s.n, devId, phoneSeat, homeSeat, skey, 'resume')); })
      .then(function (ok) { return !!ok; }, function () { return false; });
  }

  // ---- the phone ----------------------------------------------------------------------------------------------------
  // sessionKey() -> { priv (CryptoKey, not extractable), pub: { x, y } }: made fresh at each unlock, forgotten at the end.
  function sessionKey() {
    return subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']).then(function (kp) {
      return subtle().exportKey('jwk', kp.publicKey).then(function (j) { return { priv: kp.privateKey, pub: { x: j.x, y: j.y } }; });
    });
  }
  function resumeSign(sk, rec, n, phoneSeat, homeSeat) {
    return subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, sk.priv, msgOf(rec.room, rec.v, n, rec.dev, phoneSeat, homeSeat, sk.pub, 'resume')).then(b64u);
  }
  // A device's id is the hash of its passkey's public key: the home computer recomputes it, never takes the phone's word.
  function idOf(pub) { if (!pub || typeof pub.spki !== 'string' || !B64U.test(pub.spki)) return Promise.resolve(''); return sha(unb64u(pub.spki)).then(function (d) { return hex(d).slice(0, 32); }); }
  // What both screens show while pairing, to compare: twelve characters (48 bits) of the id.
  function fingerprint(id) { var a = String(id || '').toUpperCase().slice(0, 12); return a.slice(0, 4) + '-' + a.slice(4, 8) + '-' + a.slice(8); }
  // A FRESH ROOM (Remove): this computer's room, room password, host key and every grant are made new on the next start.
  function freshRoom() {
    var h = readJson(HOME_KEY, null), st = store();
    try { if (h && h.room && h.v) dropRoom(st, h.room, h.v); } catch (e) {}
    drop(st, HOME_KEY); drop(st, GRANTS_KEY);
    endPairing();
  }
  // readLink(hash) -> { room, v, P, name } from a pairing link, or null. Reads only: nothing is kept.
  function readLink(hash) {
    var m = /(?:^|[#&])pair=([A-Za-z0-9_-]{20,1200})/.exec(String(hash || ''));
    if (!m) return null;
    var o; try { o = JSON.parse(new TextDecoder().decode(unb64u(m[1]))); } catch (e) { return null; }
    if (!o || !ROOM_RE.test(o.room || '') || !VER_RE.test(o.v || '') || !HEX64.test(o.s || '')) return null;
    return { room: o.room, v: o.v, P: o.s, name: String(o.n || 'Home computer').slice(0, 64) };
  }
  // joinPairing(link): the pairing room's password where the meeting reads a guest's (only after the person's own tap).
  function joinPairing(link) {
    return derive(link.P, 'pw', 16).then(function (pw) { var s = store(); s.setItem(keyVpw(link.room, link.v), pw); s.setItem(keyVpwAt(link.room, link.v), String(Date.now())); });
  }
  function leavePairing(link) { if (link) dropRoom(store(), link.room, link.v); }
  function paired() { var p = readJson(PHONE_KEY, null); return p && HEX64.test(p.H || '') && ROOM_RE.test(p.room || '') && VER_RE.test(p.v || '') && DEV_RE.test(p.dev || '') && B64U.test(p.cred || '') ? p : null; }
  // keep(w, key, name): the home ALLOWED this phone and sent w = { H, room, v } on the authenticated channel of the seat
  // that proved the pairing room's host key. The phone keeps the home and its own passkey's id now, and only now.
  function keep(w, key, name) {
    if (!w || !HEX64.test(w.H || '') || !ROOM_RE.test(w.room || '') || !VER_RE.test(w.v || '') || !key) return Promise.resolve(null);
    return roomFromH(w.H).then(function (r) {
      if (r.room !== w.room) return null;   // a room that is not its own H's is not a home's
      var old = paired(), s = store();
      if (old && (old.room !== w.room || old.v !== w.v)) dropRoom(s, old.room, old.v);
      var rec = { H: w.H, room: w.room, v: w.v, name: String(name || 'Home computer').slice(0, 64), dev: key.id, cred: key.cred, at: Date.now() };
      s.setItem(keyVpw(w.room, w.v), r.pw);
      s.setItem(keyVpwAt(w.room, w.v), String(Date.now()));
      writeJson(PHONE_KEY, rec);
      return rec;
    });
  }

  // THE PASSKEY IS THE DEVICE KEY: made at pairing (a real tap, userVerification required, the platform authenticator),
  // used at every session start with the phone's own fingerprint, face or PIN. No passkey support: Remote Control says
  // so and does not start.
  function canUnlock() { return !!(root.PublicKeyCredential && root.navigator && root.navigator.credentials); }
  // makeKey() -> { id, cred (b64u), pub: { spki, alg } }, kept in memory until the home allows it (keep()).
  function makeKey() {
    if (!canUnlock()) return Promise.reject(new Error('unlock-unsupported'));
    return root.navigator.credentials.create({ publicKey: {
      rp: { name: 'GifOS Remote Control' }, user: { id: rand(16), name: 'remote-control', displayName: 'Remote Control' },
      challenge: rand(32), pubKeyCredParams: [{ type: 'public-key', alg: ES256 }, { type: 'public-key', alg: RS256 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: T().RC_UNLOCK_MS,
    } }).then(function (c) {
      var r = c.response, spki = r && typeof r.getPublicKey === 'function' ? r.getPublicKey() : null, alg = r && typeof r.getPublicKeyAlgorithm === 'function' ? r.getPublicKeyAlgorithm() : 0;
      if (!spki || (alg !== ES256 && alg !== RS256)) throw new Error('unlock-unsupported');
      var pub = { spki: b64u(spki), alg: alg };
      return idOf(pub).then(function (id) { return { id: id, cred: b64u(c.rawId), pub: pub }; });
    });
  }
  // prove(rec, sk, n, phoneSeat, homeSeat) -> { dev, ad, cd, sig, skey }: the passkey's assertion over this session's
  // challenge on this channel and the session key sk, after the phone's own fingerprint, face or PIN.
  function prove(rec, sk, n, phoneSeat, homeSeat) {
    if (!canUnlock() || !rec || !sk) return Promise.reject(new Error('unlock-unsupported'));
    return challengeOf(rec.room, rec.v, n, rec.dev, phoneSeat, homeSeat, sk.pub).then(function (c) {
      return root.navigator.credentials.get({ publicKey: { challenge: c, allowCredentials: [{ type: 'public-key', id: unb64u(rec.cred) }], userVerification: 'required', timeout: T().RC_UNLOCK_MS } });
    }).then(function (a) {
      var r = a.response;
      return { dev: rec.dev, ad: b64u(r.authenticatorData), cd: b64u(r.clientDataJSON), sig: b64u(r.signature), skey: sk.pub };
    });
  }

  // The session page's address: the room and its verifier, plus the test/debug keys the meeting reads (relay, DEBUG)
  // carried from the address it was opened with. Nothing else is carried (a pairing secret never stays in the address).
  function roomHash(room, v, from) {
    var rest = [], m = String(from || '').replace(/^#/, '').split('&');
    for (var i = 0; i < m.length; i++) if (/^(relay|DEBUG)=[^&]{1,300}$/.test(m[i])) rest.push(m[i]);
    var h = GifOS.link.hash({ room: room || '', v: v || '', rest: rest });   // the one room-link grammar (js/core/link.js)
    return h ? (h.charAt(0) === '#' ? h : '#' + h) : '';
  }
  GifOS.rcPair = {
    roomHash: roomHash,
    home: home, startPairing: startPairing, pairing: pairing, sweepPairings: sweepPairings, codeOk: codeOk, spend: spend, endPairing: endPairing, pairLink: pairLink,
    grants: grants, grant: grant, welcome: welcome, remove: remove, freshRoom: freshRoom, idOf: idOf, fingerprint: fingerprint, challenge: challenge, verify: verify,
    readLink: readLink, joinPairing: joinPairing, leavePairing: leavePairing, keep: keep, paired: paired, canUnlock: canUnlock, makeKey: makeKey, prove: prove,
    sessionKey: sessionKey, resumeSign: resumeSign, resumeVerify: resumeVerify,
    roomFromH: roomFromH, challengeOf: challengeOf, ES256: ES256, RS256: RS256,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.rcPair;
})(typeof window !== 'undefined' ? window : globalThis);
