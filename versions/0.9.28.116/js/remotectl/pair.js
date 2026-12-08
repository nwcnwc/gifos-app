/*
 * remotectl/pair.js — Remote Control pairing: who may drive this computer, proven per device.
 * Layer: Core
 *
 * THE HOME COMPUTER keeps, on this device only (never synced, never sent):
 *   - its Remote Control room: a hosted room whose host key only this computer holds, with a room password, both made
 *     at random the first time; the room name and password come from a home secret H that paired phones also hold;
 *   - the grant list: each paired phone's public key, its name and when it was added. Only a real tap at this computer
 *     adds one (grant() refuses an event the page dispatched itself, so nothing done over Remote Control can add a
 *     device), and Remove takes one off at once.
 * THE PHONE keeps a signing key it made itself (WebCrypto ECDSA P-256, not extractable: the browser never hands the
 * private key to any page), the home's pairing record, and a passkey it unlocks with the phone's own fingerprint, face
 * or PIN at every session start.
 *
 * PAIRING happens while standing at the home computer. Its Remote Control screen shows a link and QR code with H, the
 * room and a one-time code that lives RC_PAIR_MS. The phone opens it, joins the room and offers its public key with
 * the code; the home computer asks "Allow <phone> to control this computer?" and only its own Allow tap adds the grant.
 * The first offer spends the code; the home recomputes the device id from the key, and both screens show the same
 * fingerprint to compare.
 * EACH SESSION the home computer sends a fresh challenge to one seat; the phone signs it, after its local unlock, with its
 * device key, over the room, the challenge and BOTH seats of that channel, and signs only for a seat that proved the
 * room's host key (its own home). The home checks the signature against the grant list for the seat it arrived from.
 * Holding H alone (a copied pairing link) reaches the room and nothing else: the picture and sound go out only while the
 * room holds exactly the home and the proven phone, and frames from any other seat are ignored. Remove re-keys the room.
 * ES5 + Promises, like the pages that load it.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.rcPair) return;
  var T = function () { return GifOS.timings || {}; };
  var subtle = function () { return root.crypto && root.crypto.subtle; };
  var HOME_KEY = 'gifos_rc_home', GRANTS_KEY = 'gifos_rc_grants', PHONE_KEY = 'gifos_rc_phone';
  var CODE_ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ', CODE_LEN = 8;
  var CTX = 'gifos-rc1';
  var ECDSA = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };

  function enc(s) { return new TextEncoder().encode(s); }
  function hex(buf) { var a = new Uint8Array(buf), s = ''; for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16); return s; }
  function rand(n) { var a = new Uint8Array(n); root.crypto.getRandomValues(a); return a; }
  function b64u(bytes) { var s = ''; var a = new Uint8Array(bytes); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = root.atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function readJson(k, d) { try { var v = JSON.parse(store().getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJson(k, v) { store().setItem(k, JSON.stringify(v)); }
  function sha(s) { return subtle().digest('SHA-256', typeof s === 'string' ? enc(s) : s); }
  // HKDF-SHA-256(H, info) -> hex of n bytes
  function derive(Hhex, info, n) {
    return subtle().importKey('raw', unb64u(b64uFromHex(Hhex)), 'HKDF', false, ['deriveBits'])
      .then(function (k) { return subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc(CTX), info: enc(info) }, k, n * 8); })
      .then(hex);
  }
  function b64uFromHex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return b64u(a); }
  var HEX64 = /^[0-9a-f]{64}$/, ROOM_RE = /^rc-[0-9a-f]{16}$/, VER_RE = /^[0-9a-f]{24}$/, DEV_RE = /^[0-9a-f]{32}$/;

  // ---- the home computer --------------------------------------------------------------------------------------------
  // The room from H: its name and its guest password (the phone derives the same two from the link).
  function roomFromH(H) {
    return Promise.all([derive(H, 'room', 8), derive(H, 'pw', 16)]).then(function (r) { return { room: 'rc-' + r[0], pw: r[1] }; });
  }
  // home(verifierOf) -> { H, room, v }: this computer's Remote Control room, made the first time. verifierOf(K) is the
  // meeting's own verifier of a host key (GifOS.net: edKeysFromSeedHex(K).verifier), so the room is an ordinary hosted
  // room whose host is this computer.
  function home(verifierOf) {
    var h = readJson(HOME_KEY, null);
    if (h && HEX64.test(h.H || '') && ROOM_RE.test(h.room || '') && VER_RE.test(h.v || '')) return Promise.resolve({ H: h.H, room: h.room, v: h.v });
    var H = hex(rand(32)), K = hex(rand(32));
    return roomFromH(H).then(function (r) {
      return Promise.resolve(verifierOf(K)).then(function (v) {
        v = String(v || '').toLowerCase();
        if (!VER_RE.test(v)) throw new Error('no verifier');
        var s = store();
        s.setItem('gifos_vadm_' + r.room + '.' + v, K);
        s.setItem('gifos_vpw_' + r.room + '.' + v, r.pw);
        s.setItem('gifos_vpwat_' + r.room + '.' + v, String(Date.now()));
        writeJson(HOME_KEY, { H: H, room: r.room, v: v, at: Date.now() });
        return { H: H, room: r.room, v: v };
      });
    });
  }
  // A new one-time pairing code (shown at the home computer only).
  var pending = null;
  function newCode() {
    var a = rand(CODE_LEN), s = '';
    for (var i = 0; i < CODE_LEN; i++) s += CODE_ABC[a[i] % CODE_ABC.length];
    pending = { code: s, until: Date.now() + (T().RC_PAIR_MS || 0) };
    return s;
  }
  function codeOk(code) { return !!(pending && pending.code === String(code || '') && Date.now() <= pending.until); }
  function endPairing() { pending = null; }
  // The link the phone opens: everything after # stays in the browser (a hash never reaches a server).
  function pairLink(base, h, name, code) {
    var p = b64u(enc(JSON.stringify({ H: h.H, room: h.room, v: h.v, n: String(name || '').slice(0, 64), c: code })));
    return String(base || '') + '/remotectl.html#pair=' + p;
  }
  function grants() { var g = readJson(GRANTS_KEY, []); return Array.isArray(g) ? g.filter(function (x) { return x && DEV_RE.test(x.id || '') && x.pub; }) : []; }
  // grant(ev, dev): ONLY from the person's own tap at this computer. An event the page dispatched (isTrusted false, which
  // includes every event Remote Control itself injects) is refused, so no remote session can add a controlling device.
  function grant(ev, dev) {
    if (!ev || ev.isTrusted !== true) return false;
    if (!dev || !DEV_RE.test(dev.id || '') || !dev.pub || typeof dev.pub !== 'object') return false;
    var g = grants().filter(function (x) { return x.id !== dev.id; });
    g.push({ id: dev.id, pub: { kty: 'EC', crv: 'P-256', x: String(dev.pub.x), y: String(dev.pub.y) }, name: String(dev.name || 'Phone').slice(0, 64), at: Date.now() });
    writeJson(GRANTS_KEY, g);
    endPairing();
    return true;
  }
  // remove(id): local and instant; the next session of that phone fails its challenge.
  function remove(id) { var g = grants(), n = g.filter(function (x) { return x.id !== id; }); writeJson(GRANTS_KEY, n); return n.length !== g.length; }
  // A fresh challenge for one session.
  function challenge() { return b64u(rand(32)); }
  // the signed words: this room, this device, this challenge, and BOTH seats of this channel (the phone's and the home's),
  // so a proof made for one channel is worth nothing on another
  function msgOf(room, n, devId, phoneSeat, homeSeat) { return enc(CTX + '|session|' + room + '|' + devId + '|' + n + '|' + String(phoneSeat || '') + '|' + String(homeSeat || '')); }
  // verify(room, n, devId, sig, phoneSeat, homeSeat) -> the grant, or null. phoneSeat: the seat the proof ARRIVED from;
  // homeSeat: this computer's own seat.
  function verify(room, n, devId, sig, phoneSeat, homeSeat) {
    if (!phoneSeat || !homeSeat) return Promise.resolve(null);
    var g = grants().filter(function (x) { return x.id === devId; })[0];
    if (!g || typeof sig !== 'string' || sig.length > 200 || typeof n !== 'string' || n.length > 100) return Promise.resolve(null);
    return subtle().importKey('jwk', { kty: 'EC', crv: 'P-256', x: g.pub.x, y: g.pub.y, ext: true }, ECDSA, false, ['verify'])
      .then(function (k) { return subtle().verify(SIG, k, unb64u(sig), msgOf(room, n, devId, phoneSeat, homeSeat)); })
      .then(function (ok) { return ok ? g : null; }, function () { return null; });
  }

  // ---- the phone ----------------------------------------------------------------------------------------------------
  // keys: { get(): Promise<{priv, pub}|null>, put(pair): Promise } — IndexedDB on a page (a CryptoKey is stored as
  // itself, private part unreadable), a Map in a test.
  function idbKeys() {
    function db() {
      return new Promise(function (res, rej) {
        var q = root.indexedDB.open('gifos-rc', 1);
        q.onupgradeneeded = function () { q.result.createObjectStore('keys'); };
        q.onsuccess = function () { res(q.result); };
        q.onerror = function () { rej(q.error); };
      });
    }
    function tx(mode, f) { return db().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction('keys', mode), r = f(t.objectStore('keys')); t.oncomplete = function () { res(r && r.result); }; t.onerror = function () { rej(t.error); }; }); }); }
    return {
      get: function () { return tx('readonly', function (s) { return s.get('device'); }).then(function (v) { return v || null; }); },
      put: function (pair) { return tx('readwrite', function (s) { return s.put(pair, 'device'); }); },
    };
  }
  // A device's id is the hash of its public key: the home computer recomputes it, never takes the phone's word.
  function idOf(pub) { if (!pub || typeof pub.x !== 'string' || typeof pub.y !== 'string') return Promise.resolve(''); return sha(pub.x + '.' + pub.y).then(function (d) { return hex(d).slice(0, 32); }); }
  // What both screens show while pairing, to compare: eight characters of the id.
  function fingerprint(id) { var a = String(id || '').toUpperCase().slice(0, 8); return a.slice(0, 4) + '-' + a.slice(4); }
  // A FRESH ROOM (Remove): this computer's room, room password, host key and every grant are made new on the next start.
  function freshRoom() {
    var h = readJson(HOME_KEY, null), st = store();
    try { if (h && h.room && h.v) { st.removeItem('gifos_vadm_' + h.room + '.' + h.v); st.removeItem('gifos_vpw_' + h.room + '.' + h.v); st.removeItem('gifos_vpwat_' + h.room + '.' + h.v); } } catch (e) {}
    try { st.removeItem(HOME_KEY); st.removeItem(GRANTS_KEY); } catch (e) {}
    pending = null;
  }
  // device(keys) -> { id, pub (JWK x/y), priv (CryptoKey) }: made once, kept.
  function device(keys) {
    keys = keys || idbKeys();
    return keys.get().then(function (p) {
      if (p && p.priv && p.pub) return p;
      return subtle().generateKey(ECDSA, false, ['sign', 'verify']).then(function (kp) {
        return subtle().exportKey('jwk', kp.publicKey).then(function (j) {
          var pair = { priv: kp.privateKey, pub: { x: j.x, y: j.y } };
          return keys.put(pair).then(function () { return pair; });
        });
      });
    }).then(function (p) {
      return idOf(p.pub).then(function (id) { return { id: id, pub: p.pub, priv: p.priv }; });
    });
  }
  // take(link) -> the home's record from a pairing link, kept on this phone (the room's password goes where the meeting
  // reads a guest's room password).
  function take(hash) {
    var m = /(?:^|[#&])pair=([A-Za-z0-9_-]{20,1200})/.exec(String(hash || ''));
    if (!m) return Promise.resolve(null);
    var o; try { o = JSON.parse(new TextDecoder().decode(unb64u(m[1]))); } catch (e) { return Promise.resolve(null); }
    if (!o || !HEX64.test(o.H || '') || !ROOM_RE.test(o.room || '') || !VER_RE.test(o.v || '') || typeof o.c !== 'string') return Promise.resolve(null);
    return roomFromH(o.H).then(function (r) {
      if (r.room !== o.room) return null;   // a link whose room is not its own H's is not a home's link
      var rec = { H: o.H, room: o.room, v: o.v, name: String(o.n || 'Home computer').slice(0, 64), at: Date.now() };
      var s = store();
      s.setItem('gifos_vpw_' + o.room + '.' + o.v, r.pw);
      s.setItem('gifos_vpwat_' + o.room + '.' + o.v, String(Date.now()));
      writeJson(PHONE_KEY, rec);
      return { home: rec, code: o.c };
    });
  }
  function paired() { var p = readJson(PHONE_KEY, null); return p && HEX64.test(p.H || '') && ROOM_RE.test(p.room || '') && VER_RE.test(p.v || '') ? p : null; }
  // sign(dev, room, n, phoneSeat, homeSeat) -> signature (b64u) of this session's challenge on this channel.
  function sign(dev, room, n, phoneSeat, homeSeat) { return subtle().sign(SIG, dev.priv, msgOf(room, n, dev.id, phoneSeat, homeSeat)).then(b64u); }

  // THE LOCAL UNLOCK: the phone's own fingerprint, face or PIN, through a passkey made at pairing (userVerification
  // required). It stands between a found, unlocked phone and the home computer. No passkey support: Remote Control
  // says so and does not start.
  var CRED_KEY = 'gifos_rc_cred';
  function canUnlock() { return !!(root.PublicKeyCredential && root.navigator && root.navigator.credentials); }
  function makeUnlock(devId) {
    if (!canUnlock()) return Promise.reject(new Error('unlock-unsupported'));
    return root.navigator.credentials.create({ publicKey: {
      rp: { name: 'GifOS Remote Control' }, user: { id: rand(16), name: 'remote-control', displayName: 'Remote Control' },
      challenge: rand(32), pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: T().RC_UNLOCK_MS,
    } }).then(function (c) { store().setItem(CRED_KEY, b64u(c.rawId)); return true; });
  }
  function unlock() {
    var id = (function () { try { return store().getItem(CRED_KEY); } catch (e) { return null; } })();
    if (!canUnlock() || !id) return Promise.reject(new Error('unlock-unsupported'));
    return root.navigator.credentials.get({ publicKey: {
      challenge: rand(32), allowCredentials: [{ type: 'public-key', id: unb64u(id) }], userVerification: 'required', timeout: T().RC_UNLOCK_MS,
    } }).then(function (a) {
      // the authenticator data's flags byte: bit 2 is "user verified"
      var ad = new Uint8Array(a.response.authenticatorData);
      if (!(ad[32] & 4)) throw new Error('not-verified');
      return true;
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
    home: home, newCode: newCode, codeOk: codeOk, endPairing: endPairing, pairLink: pairLink,
    grants: grants, grant: grant, remove: remove, freshRoom: freshRoom, idOf: idOf, fingerprint: fingerprint, challenge: challenge, verify: verify,
    device: device, take: take, paired: paired, sign: sign, canUnlock: canUnlock, makeUnlock: makeUnlock, unlock: unlock,
    roomFromH: roomFromH,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.rcPair;
})(typeof window !== 'undefined' ? window : globalThis);
