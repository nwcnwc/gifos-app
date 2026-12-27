/*
 * meet-bell.js — the Doorbell on this device: rings reach a device that does not have GifOS open.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE PATH TO RING: a caller's page knocks at the room AND presses the doorbell once. Devices already in the room ring
 * from the knock; every other registered device of the owner rings from a push (Web Push: computers, Android browsers,
 * the iPhone Home Screen app). This file is logic only (no page element); js/core/view/bell.js paints it.
 *
 *   owner      this device's Doorbell identity: a key only its owner's devices hold (gifos_bell). The Doorbell
 *              (bell.gifos.app) keeps one record per owner: the devices to ring (push addresses, sealed by the Worker)
 *              and the handles that may ring.
 *   handle     one contact's right to ring me, for one room: the Worker seals {owner, the contact's key, expiry, id}, so
 *              the contact can present it but read nothing from it, and two contacts' handles share nothing. My page
 *              hands it over the meeting's end-to-end channel to a page that just proved that key (a private room's
 *              member key word, a card shown and proved), together with a ring secret for that handle alone, signed
 *              by the room's host key. Cutting the contact removes the handle at the Doorbell.
 *   ring       the caller signs {time, call id, handle, sealed note} with the handle's key, pays a proof of work over
 *              that signature, and posts it. The Doorbell answers "sent" to every ring; it pushes only a ring that a
 *              live handle's key signed, unpaused, outside the cool-down.
 *   note       sealed end to end with the handle's ring secret (AES-GCM): the call id, the time, the caller's name.
 *              The Doorbell, the push services and Apple or Google see ciphertext only. The owner's service worker
 *              derives the secret, opens the note and shows "Paul is calling" or, when it arrives late, a missed call.
 *              A tap opens the room the handle belongs to (never a room the note names).
 *
 * The service worker (sw.js) reads what it needs from IndexedDB 'gifos-bell' (it cannot read localStorage): the ring
 * master secret, the handle id -> {room, verifier, label} map and how long a ring rings.
 *
 * A ROOM THAT RINGS MANY (a camera that looks after a place, GifOS Monitor; js/meet-camwatch.js). The camera is the
 * caller and every person who looks after the place is an owner. A caller keeps ONE handle per (room, owner): the
 * owner's page names itself in the handle by a tag only its own devices can make (o), so two owners never replace
 * each other and an owner's second device replaces its first. Such a handle is taken when the room's host key signed
 * it (as for every handle) or, where the caller's page says it trusts the giver (trust(pub)), when the giver's own
 * key signed it: the caller's page vouches for that key from what the giver proved on its link (a verified care
 * credential), and says the giver's ring tier (a signed line item). pressAll rings every handle of a room (or of one
 * tier) with an alarm word in the sealed note ('fall', 'still', 'help', 'offline', 'ack'); the owner's service worker
 * shows it as an alarm, never as a call. part(host) is the in-room handshake: a ringer asks each seat, a seat with the
 * Doorbell on that trusts the ringer answers with its handle. ladder() is the ring schedule (pure, js/timings.js).
 * Layer: Core.
 */
(function (root) {
  'use strict';
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page
  const GifOS = root.GifOS = root.GifOS || {};
  const KEY = { me: 'gifos_bell', handles: 'gifos_bell_handles', held: 'gifos_bell_held' };
  const BASE = () => String(root.GIFOS_BELL_URL || siteEnv().bell);
  const T = () => GifOS.timings || {};
  const net = () => GifOS.net;
  const MR = () => GifOS.meetMyRoom;
  // THE ROOM-NAME RULE is js/core/link.js (GifOS.link.roomName / splitKey); nothing here restates it.
  const LKX = () => GifOS.link || root.GifOSLink;
  const NAME_MAX = () => (GifOS.link || root.GifOSLink || (typeof require === 'function' ? require('./core/link.js') : null)).NAME_MAX;   // THE ONE SCREEN-NAME CAP (js/core/link.js)
  const ROOM_RE = { test: (r) => { const L = LKX(); return !!L && typeof r === 'string' && r !== '' && L.roomName(r) === r; } }, VER_RE = /^[a-f0-9]{16,64}$/, PUB_RE = /^[A-Za-z0-9+/]{43}=$/;

  // ---- small helpers ------------------------------------------------------------------------------------------------
  const store = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  function readJson(k, d) { try { const s = store(); const v = s ? JSON.parse(s.getItem(k) || 'null') : null; return v == null ? d : v; } catch (e) { return d; } }
  function writeJson(k, v) { try { const s = store(); if (s) s.setItem(k, JSON.stringify(v)); } catch (e) {} }
  const te = new TextEncoder(), td = new TextDecoder();
  const { hex, b64u } = GifOS.std;
  const randHex = (n) => { const u = new Uint8Array(n); root.crypto.getRandomValues(u); return hex(u); };
  const unb64u = (t) => { let s = String(t).replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - (s.length % 4)) % 4); const b = root.atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const sha256 = async (s) => new Uint8Array(await root.crypto.subtle.digest('SHA-256', te.encode(s)));
  const sha256hex = async (s) => hex(await sha256(s));
  const roomKey = (room, v) => (room && v ? room + '.' + String(v).toLowerCase() : '');
  const hostSecret = (room, v) => { try { const s = store(); return s ? s.getItem('gifos_vadm_' + roomKey(room, v)) || '' : ''; } catch (e) { return ''; } };
  async function hmac(rawKey, text) {
    const k = await root.crypto.subtle.importKey('raw', rawKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await root.crypto.subtle.sign('HMAC', k, te.encode(text)));
  }
  async function aes(raw) { return root.crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
  async function sealWith(raw, text, aad) {
    const iv = new Uint8Array(12); root.crypto.getRandomValues(iv);
    const ct = new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, await aes(raw), te.encode(text)));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64u(out);
  }
  async function openWith(raw, tok, aad) {
    try { const u = unb64u(tok); return td.decode(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12), additionalData: te.encode(aad) }, await aes(raw), u.slice(12))); } catch (e) { return null; }
  }

  // ---- this device's Doorbell identity --------------------------------------------------------------------------------
  // gifos_bell = { seed, dev, on }. seed is made once: from My personal room's host secret when there is one (every
  // device that holds that room shares one Doorbell record, and so one device list), else random. It never changes
  // afterwards, so the handles given out stay good.
  const me = () => { const m = readJson(KEY.me, null); return m && /^[a-f0-9]{64}$/.test(m.seed || '') && /^[a-f0-9]{16}$/.test(m.dev || '') ? m : null; };
  async function ensureMe() {
    let m = me(); if (m) return m;
    let seed = '';
    try { const mine = MR() && MR().mine(); const K = mine && hostSecret(mine.room, mine.v); if (K) seed = await sha256hex('gifos-bell|' + K); } catch (e) { seed = ''; }
    m = { seed: seed || randHex(32), dev: randHex(8), on: false };
    writeJson(KEY.me, m);
    return m;
  }
  async function ownerKey(m) { return net().edKeysFromSeedHex(await sha256hex('gifos-bell-owner|' + m.seed)); }
  async function master(m) { return sha256('gifos-bell-ring|' + m.seed); }
  // The ring secret of one handle: only the owner's devices (the master) and the contact it was given to know it.
  async function ringSecret(mst, i, k) { return hmac(mst, 'gifos-bell-handle|' + i + '|' + k); }
  // The owner's tag for (room, contact key): any of the owner's devices can cut that contact's handles by it; it tells
  // the Doorbell nothing (an HMAC under the master).
  async function tagFor(mst, r, k) { return b64u((await hmac(mst, 'gifos-bell-room|' + r + '|' + k)).slice(0, 16)); }
  async function labelKey(mst) { return hmac(mst, 'gifos-bell-label'); }
  // The owner's mark in a handle for room r: the same on every device of this owner, different per room, opaque to the
  // caller. A caller keeps one handle per (room, mark).
  async function ownerTag(mst, r) { return b64u((await hmac(mst, 'gifos-bell-owner|' + r)).slice(0, 12)); }
  // This device's caller key: what a handle given to a ringer (a camera, a Monitor wall) is for. Made from the Doorbell
  // identity, so it lives as long as the handles do; no Doorbell record is needed to hold one.
  async function callerSeed() { const m = await ensureMe(); return sha256hex('gifos-bell-caller|' + m.seed); }
  async function callerKey() { return (await net().edKeysFromSeedHex(await callerSeed())).pubB64; }

  // ---- talking to the Doorbell ----------------------------------------------------------------------------------------
  let keyInfo = null;   // { vapid, pow, off } from /key: off = the Doorbell's clock minus this device's
  // Every Doorbell request has a deadline: a stalled one (a flaky link) fails like any other error instead of holding the
  // ring round, the owner's settings or a wall's offline ring for good.
  function bellFetch(url, opts) {
    const ac = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    const t = ac ? setTimeout(() => { try { ac.abort(); } catch (e) {} }, T().BELL_HTTP_MS) : null;
    return root.fetch(url, Object.assign({}, opts, ac ? { signal: ac.signal } : {})).then((r) => { if (t) clearTimeout(t); return r; }, (e) => { if (t) clearTimeout(t); throw e; });
  }
  async function getKey() {
    if (keyInfo) return keyInfo;   // once per page: the key, the work and the clock offset
    const r = await bellFetch(BASE() + '/key', { cache: 'no-store', credentials: 'omit' });
    const j = await r.json();
    keyInfo = { vapid: j.vapid, pow: +j.pow || 16, off: (+j.now || Date.now()) - Date.now() };
    return keyInfo;
  }
  const now = () => Date.now() + (keyInfo ? keyInfo.off : 0);
  async function op(name, args) {
    const m = await ensureMe();
    await getKey().catch(() => null);
    const k = await ownerKey(m), ts = now();
    const sp = JSON.stringify(Object.assign({ act: 'bell', op: name, o: k.pubB64, ts, n: randHex(8) }, args || {}));
    const sig = await net().edSign(k.priv, sp);
    const pow = await net().solvePow('bell', (await sha256hex('gifos-bell-pow|' + sig)).slice(0, 32), ts, (keyInfo && keyInfo.pow) || 16);
    const r = await bellFetch(BASE() + '/owner', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sp, sig, pow }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('doorbell ' + r.status));
    return j;
  }

  // ---- what the service worker reads (IndexedDB: it has no localStorage) -----------------------------------------------
  function idb() {
    return new Promise((resolve, reject) => {
      try {
        const q = root.indexedDB.open('gifos-bell', 1);
        q.onupgradeneeded = () => { q.result.createObjectStore('kv'); };
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      } catch (e) { reject(e); }
    });
  }
  async function idbGet(k) { const db = await idb(); return new Promise((res) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { res(q.result); db.close(); }; q.onerror = () => { res(undefined); db.close(); }; }); }
  async function idbPut(k, v) { const db = await idb(); return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { res(true); db.close(); }; t.onerror = () => { res(false); db.close(); }; }); }
  async function mirror() {
    const m = me(); if (!m) return;
    const map = {};
    // url: the room's address, written by the one link module (the worker opens it and never builds one)
    const url = (h) => { try { return '/meet#' + GifOS.link.hash({ room: h.room, v: h.v }); } catch (e) { return '/meet'; } };
    for (const h of handles()) map[h.i] = { url: url(h), r: roomKey(h.room, h.v), k: h.k, label: h.label || '' };
    await idbPut('state', { master: b64u(await master(m)), ringMs: T().MYROOM_RING_MS || 0, map, on: !!m.on });
  }

  // ---- registering this device ---------------------------------------------------------------------------------------
  const pushable = () => { try { return !!(root.navigator.serviceWorker && root.PushManager && root.Notification); } catch (e) { return false; } };
  function deviceName() {
    const ua = String((root.navigator && root.navigator.userAgent) || '');
    const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '';
    return br + (os ? ' on ' + os : '');
  }
  async function subscription(create) {
    const reg = await root.navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub && create) {
      const k = await getKey();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(k.vapid) });
    }
    return sub;
  }
  // "Ring me on this device": the person's tap (the notification permission needs one).
  async function enable() {
    if (!pushable()) throw new Error('This browser cannot show rings while GifOS is closed.');
    const perm = root.Notification.permission === 'granted' ? 'granted' : await root.Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications are blocked for GifOS in this browser’s settings.');
    const m = await ensureMe();
    const sub = await subscription(true);
    const j = sub.toJSON();
    const l = await sealWith(await labelKey(await master(m)), deviceName(), 'gifos-bell-label');
    await op('add', { d: m.dev, sub: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } }, l });
    writeJson(KEY.me, Object.assign({}, m, { on: true }));
    await mirror();
    return true;
  }
  async function disable() {
    const m = me(); if (!m) return true;
    await op('del', { d: m.dev }).catch(() => null);
    try { const sub = await subscription(false); if (sub) await sub.unsubscribe(); } catch (e) {}
    writeJson(KEY.me, Object.assign({}, m, { on: false }));
    await mirror();
    return true;
  }
  const on = () => { const m = me(); return !!(m && m.on); };
  // The owner's devices, with their names opened here. me: this device.
  async function devices() {
    const m = await ensureMe(), lk = await labelKey(await master(m));
    const j = await op('list');
    const out = [];
    for (const d of j.devs || []) out.push({ d: d.d, at: d.a, name: (d.l && (await openWith(lk, d.l, 'gifos-bell-label'))) || 'A device', me: d.d === m.dev });
    return { devices: out, paused: !!j.paused, handles: j.handles || 0 };
  }
  async function remove(d) { const m = me(); const j = await op('del', { d }); if (m && d === m.dev) { writeJson(KEY.me, Object.assign({}, m, { on: false })); await mirror(); } return j; }
  async function pause(onOff) { return op('pause', { on: !!onOff }); }
  async function test() { return op('test'); }

  // ---- handles I gave (owner side) ------------------------------------------------------------------------------------
  function handles() { const a = readJson(KEY.handles, []); return Array.isArray(a) ? a.filter((h) => h && h.i && h.h && h.k) : []; }
  // offer(room, v, k, label, exp, signer) -> a frame for the page that proved key k, or null (the doorbell is off on
  // this device, or this device can sign for the room with neither the room's host key nor signer). One handle per room
  // and key, renewed when it runs low. The host key signs whenever this device holds it; otherwise signer: true signs with
  // this device's own Doorbell owner key (the caller takes it only from a seat it verified on that seat's own link, e.g. a
  // proven care credential), or a function(text) -> {sig, key}.
  async function offer(room, v, k, label, exp, signer) {
    v = String(v || '').toLowerCase();
    if (!on() || !ROOM_RE.test(room || '') || !VER_RE.test(v) || !PUB_RE.test(String(k || ''))) return null;
    const K = hostSecret(room, v); if (!K && !signer) return null;
    const m = me(), r = roomKey(room, v);
    let h = handles().find((x) => x.r === r && x.k === k && x.x - Date.now() > (T().BELL_RENEW_BEFORE_MS || 0));
    if (!h) {
      // A handle never outlives the card it goes with (exp), nor a card's life.
      const x = Math.min(now() + (T().MYROOM_CARD_LIFE_MS || 0), +exp > 0 ? +exp : Infinity);
      const j = await op('handle', { k, x, g: await tagFor(await master(m), r, k) });
      if (!/^[a-f0-9]{16}$/.test(String(j.i || '')) || typeof j.h !== 'string' || handles().some((y) => y.i === j.i)) return null;
      h = { r, room, v, k, i: j.i, h: j.h, x, label: String(label || '').slice(0, 40), at: Date.now() };
      const old = handles().filter((y) => y.r === r && y.k === k);
      writeJson(KEY.handles, [h].concat(handles().filter((y) => !(y.r === r && y.k === k))).slice(0, 1000));
      for (const y of old) op('unhandle', { i: y.i }).catch(() => null);   // the one it replaces rings no more
      await mirror();
    } else if (label && label !== h.label) {
      writeJson(KEY.handles, handles().map((y) => (y.i === h.i ? Object.assign({}, y, { label: String(label).slice(0, 40) }) : y)));
      await mirror();
    }
    const mst = await master(m);
    const s = b64u(await ringSecret(mst, h.i, k));
    const sp = JSON.stringify({ act: 'bell', room: r, k, h: h.h, s, x: h.x, o: await ownerTag(mst, r) });
    if (K) { const hk = await net().edKeysFromSeedHex(K); return { op: 'bell', sp, sig: await net().edSign(hk.priv, sp), pub: hk.pubB64 }; }
    const g = signer === true ? await ownerKey(m).then(async (ok) => ({ sig: await net().edSign(ok.priv, sp), key: ok.pubB64 })).catch(() => null) : await Promise.resolve(signer(sp)).catch(() => null);
    return g && typeof g.sig === 'string' && PUB_RE.test(String(g.key || '')) ? { op: 'bell', sp, sig: g.sig, pub: g.key } : null;
  }
  // cutKey(room, v, k): the handles given for this room to that key ring no more (a card revoked). cut(room, v): every
  // handle of the room (a private room forgotten). The Doorbell removes them by the owner's tag, so a handle made on
  // another of my devices goes too. An unhandle that does not reach the Doorbell is kept and sent again with the
  // next request.
  const PEND = 'gifos_bell_cut';
  async function flushCuts() {
    for (const g of readJson(PEND, [])) {
      try { await op('unhandle', { g }); writeJson(PEND, readJson(PEND, []).filter((x) => x !== g)); } catch (e) { return; }
    }
  }
  async function cutWhere(pick, keys) {
    const m = me(); if (!m) return 0;
    const gone = handles().filter(pick);
    writeJson(KEY.handles, handles().filter((y) => !pick(y)));
    const mst = await master(m), tags = new Set();
    for (const [r, k] of keys.concat(gone.map((y) => [y.r, y.k]))) tags.add(await tagFor(mst, r, k));
    writeJson(PEND, Array.from(new Set(readJson(PEND, []).concat(Array.from(tags)))).slice(-1000));
    await mirror().catch(() => null);
    await flushCuts();
    return gone.length;
  }
  const cutKey = (room, v, k) => cutWhere((y) => y.r === roomKey(room, v) && y.k === k, [[roomKey(room, v), k]]);
  async function cut(room, v) {
    const r = roomKey(room, v);
    writeJson(KEY.held, held().filter((y) => y.r !== r));
    return cutWhere((y) => y.r === r, []);
  }

  // ---- handles I hold (caller side) -----------------------------------------------------------------------------------
  function held() { const a = readJson(KEY.held, []); return Array.isArray(a) ? a.filter((h) => h && h.r && h.h && h.k && h.s) : []; }
  const heldFor = (room, v) => { const r = roomKey(room, v); return held().find((h) => h.r === r && h.x > Date.now()) || null; };
  // Every live handle I hold for the room, one per owner (tier: the ring tier the room's page gave that owner).
  const heldAll = (room, v) => { const r = roomKey(room, v), t = Date.now(); return held().filter((h) => h.r === r && h.x > t); };
  // The private key of a key this device holds: my personal room's, a private room's member key, a card's own key, the
  // Doorbell's own caller key, the host key of the room the handle is for.
  async function seedFor(k, room, v) {
    try { const ck = await callerSeed(); if (ck && (await net().edKeysFromSeedHex(ck)).pubB64 === k) return ck; } catch (e) {}
    try { const K = room && v ? hostSecret(room, v) : ''; if (K && (await net().edKeysFromSeedHex(K)).pubB64 === k) return K; } catch (e) {}
    const M = MR(); if (!M) return '';
    try { const mk = await M.myKey(); if (mk && mk.pub === k) return mk.seed; } catch (e) {}
    for (const rec of (M.privates ? M.privates() : [])) if (rec.me && rec.mepub === k) return rec.me;
    for (const c of (M.contacts ? M.contacts() : [])) {
      const t = M.parseToken(c.token);
      if (t && t.seed) { try { if ((await net().edKeysFromSeedHex(t.seed)).pubB64 === k) return t.seed; } catch (e) {} }
    }
    return '';
  }
  // take(frame, room, v, trust): a handle someone gave me, for the room the caller vouches the giver for (this meeting's
  // room with a proved giver, or the room of a card that giver just handed me). Kept only when its key is one of mine and
  // that room's host key signed it, or, with trust(pub, hostSigned) -> tier (0 = no), the key trust vouches for signed it.
  // One handle per (room, owner): a giver's newer handle replaces its older one; other owners' handles stay.
  let takeWhy = '';   // why the last take refused (the debug log of a room's part)
  async function take(f, room, v, trust) {
    takeWhy = 'shape';
    if (!f || typeof f.sp !== 'string' || f.sp.length > 2048 || typeof f.sig !== 'string' || typeof f.pub !== 'string') return false;
    let o; try { o = JSON.parse(f.sp); } catch (e) { return false; }
    const at = o && o.act === 'bell' && ((k) => (k.v && ROOM_RE.test(k.room) ? [String(o.room), k.room, k.v] : null))(LKX().splitKey(String(o.room || '')));
    if (!at || roomKey(at[1], at[2]) !== roomKey(room, v) || !PUB_RE.test(String(o.k || '')) || typeof o.h !== 'string' || o.h.length > 600 || typeof o.s !== 'string' || unb64u(o.s).length !== 32 || !(+o.x > Date.now())) return false;
    const own = typeof o.o === 'string' && /^[A-Za-z0-9_-]{16}$/.test(o.o) ? o.o : '';
    takeWhy = 'sig';
    const hostSigned = await net().edProven(at[2], f.pub, f.sig, f.sp);
    let t = 1;
    if (typeof trust === 'function') {
      if (!hostSigned && !(await net().edVerify(f.pub, f.sig, f.sp))) return false;
      t = +(await Promise.resolve(trust(f.pub, hostSigned)).catch(() => 0)) || 0;
      if (hostSigned) t = Math.max(1, t);
      if (!(t >= 1)) { takeWhy = 'trust'; return false; }
    } else if (!hostSigned) return false;
    takeWhy = 'notmine';
    if (!(await seedFor(o.k, at[1], at[2]))) return false;
    takeWhy = '';
    const r = roomKey(at[1], at[2]);
    const was = held().find((h) => h.r === r && (h.o || '') === own);
    if (was && was.h === o.h && (was.t || 1) === t) return true;
    writeJson(KEY.held, [{ r, o: own, k: o.k, h: o.h, s: o.s, x: +o.x, t, at: Date.now() }].concat(held().filter((h) => !(h.r === r && (h.o || '') === own))).slice(0, 1000));
    return true;
  }
  // press(room, v, name): ring the owner of this room through the Doorbell, once per call. 'sent' (the Doorbell's
  // answer to every ring), 'none' (I hold no handle for this room) or 'nokey'.
  const pressed = new Set();
  async function press(room, v, name, callId) {
    const h = heldFor(room, v); if (!h) return 'none';
    const c = /^[a-f0-9]{8,32}$/.test(String(callId || '')) ? String(callId) : randHex(8);
    if (pressed.has(h.r + '|' + c)) return 'sent';
    return ringOne(h, c, { n: String(name || '').slice(0, NAME_MAX()) }, h.r + '|' + c, room, v);
  }
  // An alarm word in a ring's sealed note: the owner's service worker shows it as an alarm, never as a call.
  const ALARM_WORDS = { fall: 1, still: 1, help: 1, offline: 1, ack: 1 };
  // A call id the Doorbell takes (hex) from any caller's id: the same id always gives the same call, so a ring round sent
  // twice (a reload mid-alarm) is one call.
  const callHex = async (id) => (/^[a-f0-9]{8,32}$/.test(String(id || '')) ? String(id) : (await sha256hex('gifos-bell-call|' + String(id || randHex(8)))).slice(0, 16));
  const alarmCall = (id, round) => 'al' + String(id) + '-' + (round | 0);
  // pressAll(room, v, note, callId, tier) -> { sent, none, fail }: ring every owner whose handle for this room I hold
  // (tier: only that ring tier; 0 or none: all). note: { n: the room's label, a: an alarm word, id: the alarm's id,
  // by: who acknowledged, ns/mn: on 'still', nobody seen and the limit in minutes }. Each owner is rung once per call id.
  async function pressAll(room, v, note, callId, tier) {
    const out = { sent: 0, none: 0, fail: 0 };
    const tr = +tier || 0;
    const hs = heldAll(room, v).filter((h) => !tr || (h.t || 1) === tr);
    if (!hs.length) { out.none = 1; return out; }
    const nt = note || {};
    // one call per (call id, alarm word): the "acknowledged" ring of a round is its own call, never deduplicated away
    const c = await callHex(ALARM_WORDS[nt.a] ? String(callId) + '|' + nt.a : callId);
    const body = { n: String(nt.n || '').slice(0, NAME_MAX()) };
    if (ALARM_WORDS[nt.a]) body.a = nt.a;
    if (nt.id != null) body.id = String(nt.id).slice(0, 24);
    if (nt.by) body.by = String(nt.by).slice(0, NAME_MAX());
    if (body.a === 'still') { if (nt.ns === 1) body.ns = 1; const mn = Number(nt.mn); if (mn > 0 && mn <= 1440 && Math.floor(mn) === mn) body.mn = mn; }   // nobody seen, the limit in force
    // The owners of a round are rung at once (each ring its own proof of work, as before): the tenth phone rings with the
    // first, and one stalled request (it fails at its deadline) never holds back the others. My keys are looked up once.
    await getKey().catch(() => null);
    const seeds = new Map();
    const rs = await Promise.all(hs.map((h) => {
      const key = h.r + '|' + h.h + '|' + c;
      if (pressed.has(key)) return 'sent';
      return ringOne(h, c, body, key, room, v, seeds).catch(() => 'x');
    }));
    for (const r of rs) if (r === 'sent') out.sent++; else out.fail++;
    return out;
  }
  // A press marks its key at once (an overlapping press of the same call is one ring) and unmarks it on any answer but
  // 'sent', so a ring that failed (no proof of work, the Doorbell not reached) is really tried again by the next press.
  async function ringOne(h, c, body, key, room, v, seeds) {
    if (seeds && !seeds.has(h.k)) seeds.set(h.k, seedFor(h.k, room, v));
    const seed = await (seeds ? seeds.get(h.k) : seedFor(h.k, room, v)); if (!seed) return 'nokey';
    pressed.add(key);
    let r = 'x';
    try { r = await ringPost(h, c, body, seed); } finally { if (r !== 'sent') pressed.delete(key); }
    return r;
  }
  async function ringPost(h, c, body, seed) {
    const k = await getKey();
    const ts = now();
    const n = await sealWith(unb64u(h.s), JSON.stringify(Object.assign({ c, ts }, body)), 'gifos-bell-note');
    const r = { h: h.h, ts, c, n };
    r.sig = await net().edSign((await net().edKeysFromSeedHex(seed)).priv, 'gifos-bell-ring|' + r.ts + '|' + r.c + '|' + r.h + '|' + r.n);
    const dev = (await sha256hex('gifos-bell-pow|' + r.sig)).slice(0, 32);
    r.pow = await net().solvePow('bell', dev, ts, k.pow);
    if (!r.pow) return 'nopow';
    const res = await bellFetch(BASE() + '/ring', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
    const j = await res.json().catch(() => ({}));
    return j.ok || 'x';
  }

  // takeAnswer(room, v): true once, when this page opened because its person tapped Answer (or Call back) on this room's
  // ring notification moments ago. The worker leaves that note in IndexedDB 'answer' (it cannot reach a new tab's
  // sessionStorage); the tap is the consent to talk, so the page opens the mic as a call from the room's own Answer does.
  async function takeAnswer(room, v) {
    const a = await idbGet('answer').catch(() => null);
    if (!a || !(+a.at > 0)) return false;
    const k = roomKey(room, String(v || '').toLowerCase());
    if (!k || a.r !== k) return false;
    await idbPut('answer', null).catch(() => null);
    return Math.abs(Date.now() - a.at) <= (T().MYROOM_RING_MS || 0);   // the tap is that recent (a cold start included)
  }

  // RUNG HERE: a call this device's bellman is ringing in a page (Answer on screen) is not a second ring from a push: the
  // notification of that room's ring goes, and it is no missed call later. r: the private room's key (room.v).
  async function rangHere(r) {
    if (!r || !root.indexedDB) return 0;
    const st = (await idbGet('state').catch(() => null)) || {}, map = st.map || {};
    const list = (await idbGet('rings').catch(() => null)) || [];
    const now = Date.now(), ms = T().MYROOM_RING_MS || 0;
    let n = 0;
    const next = list.map((x) => (x && !x.done && map[x.i] && map[x.i].r === r && Math.abs(now - (+x.at || 0)) <= ms ? (n++, Object.assign({}, x, { done: true, how: 'here' })) : x));
    if (n) await idbPut('rings', next).catch(() => null);
    try { const reg = root.navigator.serviceWorker && await root.navigator.serviceWorker.getRegistration(); if (reg) for (const nt of await reg.getNotifications()) { const d = nt.data || {}; if (d.kind === 'ring' && d.r === r) nt.close(); } } catch (e) {}
    return n;
  }

  // ---- rings this device's service worker saw (the lobby turns the unanswered ones into missed calls) ----------------
  async function takeRings() {
    const list = (await idbGet('rings').catch(() => null)) || [];
    if (!list.length) return [];
    await idbPut('rings', []);
    return list.filter((x) => x && !x.done);
  }

  // As this page loads: a page opened by Answer moments ago (the note above names its room) skips the "how you'll appear"
  // card before the meeting can show it. The note itself is taken later, by the room (takeAnswer).
  try {
    const L = GifOS.link && root.location ? GifOS.link.read(root.location.pathname, root.location.search, root.location.hash) : null;
    const here = L && L.room && L.v ? roomKey(L.room, L.v) : '';
    if (here && root.indexedDB) idbGet('answer').then((a) => {
      if (a && a.r === here && Math.abs(Date.now() - (+a.at || 0)) <= (T().MYROOM_RING_MS || 0)) { try { root.sessionStorage.setItem('gifos_appear_ok', '1'); root.sessionStorage.setItem('gifos_appeared', '1'); } catch (e) {} }
    }, () => {});
  } catch (e) {}

  // ---- the ring schedule of an alarm (pure; the camera and a Monitor wall run the same one) ---------------------------
  // ladder(alarm, st, now, T) -> { tiers, round, ack, st } | null. alarm: { id, s ('ask'|'ok'|'up'|'ack'), mv (moving
  // again) }; st: what the caller keeps with the alarm { round, first, last, acked } (a reload continues it). Tier 1 when
  // it goes up; CAM_ESC_MS later, with no acknowledgement, tiers 2 and 1; then everyone every CAM_RERING_MS, at most
  // CAM_RINGS_MAX rounds in all. Moving again stops further rounds. After an acknowledgement, one 'ack' ring to everyone
  // rung (so their alarm notification says so), no sooner than ALARM_ACK_RING_MS after the last ring (the Doorbell's
  // cool-down would drop it).
  function ladder(alarm, st, now, T) {
    st = st || {}; T = T || {};
    const round = st.round | 0, next = (tiers, r, ack) => ({ tiers, round: r, ack: !!ack, st: Object.assign({}, st, { round: r, first: st.first || now, last: now }, ack ? { acked: now } : {}) });
    if (!alarm || !alarm.s) return null;
    if (alarm.s === 'ack') return round > 0 && !st.acked && now - (st.last || 0) >= (T.ALARM_ACK_RING_MS || 0) ? next([0], round, true) : null;
    if (alarm.s !== 'up' || alarm.mv) return null;
    if (!round) return next([1], 1);
    if (round >= (T.CAM_RINGS_MAX || 0)) return null;
    if (round === 1) return now - (st.first || 0) >= (T.CAM_ESC_MS || Infinity) ? next([2, 1], 2) : null;
    return now - (st.last || 0) >= (T.CAM_RERING_MS || Infinity) ? next([0], round + 1) : null;
  }

  // ---- in a room: who gives whom a handle (the camera and the wall are ringers) -----------------------------------------
  // part(host) -> { onFrame(pid, m), tick(), held() }. host: { room, v, ringer (this seat rings: a camera or a wall),
  // seats() [{ id, host (proved the room's host key), staff (verified care staff { role, staffId, ringTier, key? } or
  // null) }], send(pid, msg), label(pid) (the asking seat's label as this page shows it, the title of its alarms: never this device's own name) }.
  //   ringer   asks each seat once per meeting: { k:'cwbell', op:'ask', ck: my caller key }; takes a 'give' from a seat
  //            that proved the host key or a care credential, with that seat's ring tier (line item ringTier, else 1).
  //   giver    a seat with the Doorbell on answers an ask from a seat it trusts the same way (a camera proves the host
  //            key; a wall proves the host key or a care credential), signing with the host key when it holds it, else
  //            with its own Doorbell key: the ringer's trust is what the giver proved on its own link, not the signature.
  //            An ask that came before the Doorbell was on is answered when it comes on.
  function part(host) {
    const asked = new Set(), asks = new Map(), given = new Set(), waiting = new Map(), failAt = new Map(), log = [];
    const T0 = () => T().CAM_MOTION_BEAT_MS || 0;   // how often a give that failed (the Doorbell not reached) is tried again (one camera beat)
    const note = (s) => { log.push([Date.now(), s]); if (log.length > 50) log.shift(); };
    const seat = (pid) => { try { return (host.seats() || []).find((x) => x && x.id === pid) || null; } catch (e) { return null; } };
    const tierOf = (st) => { const t = st && +st.ringTier; return t >= 1 ? Math.floor(t) : 1; };
    const trusted = (x) => !!x && (x.host || !!x.staff);
    async function give(pid) {
      const ck = asks.get(pid); if (!ck || given.has(pid) || !on() || !trusted(seat(pid))) return;
      if (Date.now() - (failAt.get(pid) || 0) < T0()) return;
      given.add(pid);
      // signed with the room's host key when this device holds it, else with this device's own Doorbell key (the ringer
      // takes that only from a seat it verified on that seat's link)
      const f = await offer(host.room, host.v, ck, host.label ? host.label(pid) : host.room, undefined, true).catch(() => null);   // the handle is named for the seat that asked (its alarm's title), never this device's own name
      if (f) { host.send(pid, { k: 'cwbell', op: 'give', f }); note('give ' + pid); } else { given.delete(pid); failAt.set(pid, Date.now()); note('nogive ' + pid); }
    }
    async function onFrame(pid, m) {
      if (!m || m.k !== 'cwbell') return;
      if (m.op === 'ask' && PUB_RE.test(String(m.ck || ''))) {
        note('ask from ' + pid + (on() ? '' : ' (Doorbell off)') + (trusted(seat(pid)) ? '' : ' untrusted ' + JSON.stringify(seat(pid)))); if (asks.get(pid) !== m.ck) given.delete(pid); asks.set(pid, m.ck); return give(pid); }
      if (m.op === 'give' && host.ringer && m.f) {
        const x = seat(pid);
        // a seat whose proof is still being checked: its handle waits, and is taken once the seat is proven
        if (!trusted(x)) { waiting.set(pid, m.f); note('untrusted ' + pid + ' ' + JSON.stringify(x)); return false; }
        waiting.delete(pid);
        const ok = await take(m.f, host.room, host.v, (pub, hostSigned) => (hostSigned || (x.staff && (!x.staff.key || x.staff.key === pub)) ? tierOf(x.staff) : 0)).catch(() => false);
        note((ok ? 'took ' : 'refused ' + takeWhy + ' ') + pid);
        return ok;
      }
    }
    let ck = null;
    async function tick() {
      if (host.ringer) {
        if (!ck) ck = await callerKey().catch(() => null);
        if (ck) for (const x of host.seats() || []) if (x && x.id && !asked.has(x.id)) { asked.add(x.id); host.send(x.id, { k: 'cwbell', op: 'ask', ck }); }
      }
      if (on()) for (const pid of asks.keys()) if (!given.has(pid)) await give(pid);
      for (const [pid, f] of Array.from(waiting)) if (trusted(seat(pid))) await onFrame(pid, { k: 'cwbell', op: 'give', f });
      if (waiting.size > 64) waiting.delete(waiting.keys().next().value);
    }
    const me = { room: host.room, onFrame, tick, held: () => heldAll(host.room, host.v), log: () => log.slice() };
    parts.push(me); if (parts.length > 8) parts.shift();
    return me;
  }
  const parts = [];   // this page's room parts (one per meeting it is in): what the debug export and tests read
  const partsSeen = () => parts.map((p) => ({ room: p.room, held: p.held().length, log: p.log() }));

  GifOS.bell = { KEY, pushable, on, enable, disable, devices, remove, pause, test, offer, take, press, pressAll, ladder, part, partsSeen, alarmCall, callHex, callerKey, heldAll, ALARM_WORDS, cut, cutKey, flushCuts, handles, held, heldFor, takeRings, takeAnswer, mirror, deviceName, me, rangHere, warm: () => getKey().then(() => true, () => false) };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.bell;
})(typeof window !== 'undefined' ? window : globalThis);
