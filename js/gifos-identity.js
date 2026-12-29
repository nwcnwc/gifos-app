/*
// Layer: Core.
 * gifos-identity.js — "Me & My Contacts" (was "My identity"): one sealed GIF in the Identity folder that holds who you are on GifOS.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE CONCEPT: your identity is a file. It holds your personal room's key, the keys of our private rooms, your
 * contacts and the cards you gave. Copy the file and you have copied yourself; keep the file and you have a backup.
 * No server ever holds it and there is nothing to register (docs/identity.md).
 *
 * This file is the logic only (no page element): js/gifos-identity-ui.js paints it on the Home Screen and in Meet.
 *
 *   records   The identity is a set of small records, each with an id, a value and a stamp (when, on which device):
 *               room/<room>.<v>     a hosted room's key (the personal room, a private room)
 *               mine                which hosted room is the personal room
 *               contact/<room>.<v>  a card this person holds
 *               card/<id>           a card this person gave
 *               revoked/<id>        a card taken back
 *               private/<room>.<v>  a private room (members, my member key, its password)
 *               device/<id>         a device that holds this identity (a name, for the list a person sees)
 *               atrest/<id>         the key of the files saved encrypted by an identity a device of mine was before (become):
 *                                   it opens those files and nothing else
 *               set/<key>           a setting that is about ME, not about this device (FOLLOW below): my name, my
 *                                   picture, my language, my captions. It follows me to every device that holds the
 *                                   identity. A setting about THIS device (text size, volumes, which camera, "Ring me
 *                                   on this device", "Stay in my personal room on this computer") is never a record.
 *             The meeting page reads these from the browser's storage at every join (HOMES below says where each
 *             lives), so the browser's storage stays the working copy on a device; the GIF is the sealed copy that
 *             leaves it. scan() notes what changed here; the GIF is rewritten after every change, without asking.
 *   merge     Two copies are merged record by record: the later stamp wins, a removal is a record too (a tombstone: the
 *             id and when it was removed; it beats any add made before it, so a contact, card or private room removed on
 *             one device never comes back from the other, and only a new swap, made after, brings it again), and two devices that both added contacts
 *             keep them all. A deleted personal room is a tombstone too (it names the room; its key leaves with it; only a
 *             personal room made after the delete stands). Three kinds never lose: a hosted room's key leaves only with its
 *             private room or its personal room (a cut),
 *             a taken-back card stays taken back, and (later) a purchase is never removed or replaced.
 *   seal      A random master key seals the records inside the GIF (GifOS.seal, the same wrap a passkey-locked app
 *             uses, at .lock/v1). The master key itself is kept in "ways to open": each is the master key sealed by a
 *             passkey or by a passphrase. A file opens with any one of them; the device that wrote it needs none to
 *             write it again. The GIF's pixels and identity.json (the ways to open, no names, no rooms) stay clear.
 *   become    MAKE THIS DEVICE ONE OF MINE: a device that has an identity of its own becomes a device of the identity in a
 *             file the person opened with its passphrase or a passkey of this device (never a link, a code or a device's copy). The file's
 *             word stands; what this device had comes along. To go back: the same act with this device's own saved file.
 *   copy      Device to device: both devices in my personal room; the device that has the identity shows a one-time
 *             code (a QR carries it); the other proves it knows the code, says which device answered, and only after
 *             its person's yes the records cross the meeting's own end-to-end encrypted channel, sealed once more
 *             under a key made from the code. ONE WAY: into a device with no identity yet, or one that already holds
 *             this same identity. Nothing goes back.
 *
 * Attaches to `GifOS.identity`.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.identity) return;

  const SHADOW = 'gifos_identity';        // this device's notes about its identity (stamps, the master key, ways to open)
  const DOC_PATH = '.state/identity.json';  // inside the seal
  const CLEAR_PATH = 'identity.json';       // clear: how to open it, nothing about the person
  const CODE_ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ';   // no 0/O, 1/I/L, U
  const CODE_LEN = 12;
  const CHUNK = 12000;                      // one frame's share of a sealed copy (well under a data channel's message size)
  const MAX_COPY = 4 * 1024 * 1024;         // a copy larger than this is not an identity (flood bound)
  const T = () => GifOS.timings || {};
  const seal = () => GifOS.seal;
  const subtle = () => root.crypto.subtle;

  // ---- small helpers ----------------------------------------------------------------------------------------------
  const enc = (s) => new TextEncoder().encode(s);
  const dec = (u) => new TextDecoder().decode(u);
  const { b64, unb64, hex } = GifOS.std;
  const rand = (n) => { const u = new Uint8Array(n); root.crypto.getRandomValues(u); return u; };
  // Canonical JSON (sorted keys): two devices describe the same value with the same bytes.
  function canon(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  // A short fingerprint of a value (not a secret, not a proof: it only tells "changed since I last looked").
  function mark(str) {
    let a = 0x811c9dc5, b = 0x1b873593;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) + (a >>> 13); }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36) + str.length.toString(36);
  }
  const fail = (msg, code) => { const e = new Error(msg); e.code = code; return e; };

  // ---- where each record lives in the browser's storage ------------------------------------------------------------
  // The storage this device's identity lives in. Meet's My Room part reads the same keys (js/meet-myroom.js KEY).
  let keeper = null;
  const store = () => { if (keeper) return keeper; try { return root.localStorage || null; } catch (e) { return null; } };
  function useStore(k) { keeper = k || null; }
  // THE ROOM-NAME RULE is js/core/link.js (GifOS.link.roomName / splitKey); nothing here restates it. RK: a room key
  // "<name>.<verifier>" (the verifier is the last dot + 16-64 hex, so a name may hold dots).
  const LKX = () => root.GifOS && root.GifOS.link || root.GifOSLink;
  const NAME_MAX = () => (GifOS.link || root.GifOSLink || (typeof require === 'function' ? require('./core/link.js') : null)).NAME_MAX;   // THE ONE SCREEN-NAME CAP (js/core/link.js)
  const RK = { test: (k) => { const L = LKX(), x = L && L.splitKey(String(k)); return !!(x && x.v && L.roomName(x.room) === x.room); } };
  const readJson = (k, d) => { try { const s = store(); const v = s ? JSON.parse(s.getItem(k) || 'null') : null; return v == null ? d : v; } catch (e) { return d; } };
  const rkOf = (x) => (x && x.room && x.v ? String(x.room) + '.' + String(x.v).toLowerCase() : '');
  // A list kept under one storage key, one record per element. soft: fields that change with use and are no news (the
  // later one is simply kept at a merge). cap: the list's own bound. order: newest first, as the page keeps it.
  const LISTS = [
    { cls: 'contact', key: 'gifos_contacts', id: rkOf, ok: (x) => RK.test(rkOf(x)) && !!x.token, soft: ['last'], cap: 500, when: (x) => Math.max(+x.last || 0, +x.at || 0), born: (x) => +x.at || 0 },
    { cls: 'card', key: 'gifos_myroom_cards', id: (x) => String((x && x.id) || ''), ok: (x) => /^[a-f0-9]{8,64}$/i.test(String((x && x.id) || '')), soft: [], cap: 500, when: (x) => +x.at || 0, born: (x) => +x.at || 0 },
    { cls: 'private', key: 'gifos_private', id: rkOf, ok: (x) => RK.test(rkOf(x)) && Array.isArray(x.pubs), soft: ['last'], cap: 500, when: (x) => Math.max(+x.last || 0, +x.at || 0), born: (x) => +x.at || 0 },
  ];
  // A Remote Control room's host key (rc-<16 hex>: the session room, a pairing room) is this computer's alone: it never
  // joins the identity, never syncs and is never written from one (a phone trusts that key as its home).
  const RC_ROOM = /^rc-[0-9a-f]{16}\./;
  const HOSTKEY = { exec: (k) => (/^gifos_vadm_/.test(k || '') && RK.test(String(k).slice(11)) && !RC_ROOM.test(String(k).slice(11)) ? [k, String(k).slice(11)] : null), test(k) { return !!this.exec(k); } };
  // the record id keeps the room's CASE (rooms are case-sensitive: a lower-cased name is another room's key); only the verifier is lower case
  const keyId = (rk) => { const x = LKX().splitKey(rk); return x.room + '.' + x.v; };
  // The plaintext host password is never stored anywhere and never travels: only the host KEY made
  // from it does. Older pages kept it under gifos_vhpw_<room>.<verifier> for Show host password; every load and every
  // merge removes any such entry, so none survives on a device or reaches another.
  const HOSTPW = /^gifos_vhpw_/;
  function dropHostPw(s) {
    s = s || store(); if (!s) return 0;
    const gone = [];
    try { for (let i = 0; i < s.length; i++) { const k = s.key(i); if (HOSTPW.test(k || '')) gone.push(k); } } catch (e) { return 0; }
    for (const k of gone) { try { s.removeItem(k); } catch (e) {} }
    return gone.length;
  }
  const REVOKED_MAX = 1000;
  const KEEPS = (rid) => /^(revoked|purchase|atrest)\//.test(rid);   // never removed by a merge
  const classOf = (rid) => { const i = rid.indexOf('/'); return i < 0 ? rid : rid.slice(0, i); };
  const KNOWN = Object.assign(Object.create(null), { room: 1, mine: 1, contact: 1, card: 1, revoked: 1, private: 1, device: 1, set: 1 });   // no prototype: an id off a file is looked up in it

  // ---- settings that follow me (docs/identity.md, Settings that follow you) -----------------------------------------
  // ONE CONCEPT: a setting about me travels in my identity; a setting about this device stays on it. Each record is the
  // setting's raw stored text; null when I put it back to its default here (that travels too: it is a value, not a
  // tombstone, and the list is fixed and short). Newest stamp wins per setting. A value already on a device before the
  // identity knew settings gets stamp 1 (any real change beats it). Every value from another device is checked before
  // it is written: an identity file is outside input. Keys not listed here are this device's (DEVICE_ONLY names the
  // ones Settings shows, so its screens can say so).
  const AV_MIMES = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];
  const okAvatar = (t) => { try { const o = JSON.parse(t); return !!o && AV_MIMES.indexOf(o.mime) >= 0 && typeof o.b64 === 'string' && o.b64.length <= 349528 && /^[0-9a-f]{64}$/.test(o.hash || ''); } catch (e) { return false; } };
  const FOLLOW = Object.assign(Object.create(null), {
    gifos_name: (t) => t.length > 0 && t.length <= 40,                       // my name on my tile
    gifos_avatar: okAvatar,                                                  // my picture (gifos-store.js's own bounds)
    gifos_locale: (t) => t.length <= 200 && /^[\x20-\x7e]*$/.test(t),        // the language I read, my clock style
    gifos_cc_lang: (t) => /^(auto|[a-z]{2,3}([-_][a-z0-9]{2,8})*)$/i.test(t), // the language I speak (my captions)
    gifos_cc_translate: (t) => t === '0' || t === '1',                       // translate captions for me
    gifos_cc_view: (t) => t === '0' || t === '1',                            // I read captions
    gifos_cc_send: (t) => t === '' || t === 'off',                           // send my captions (a privacy choice)
    gifos_tr_mode: (t) => t === 'keep' || t === 'share' || t === 'off',      // my transcript choice
    gifos_hide_bots: (t) => t === '0' || t === '1',                          // I hide assistants' tiles
  });
  const DEVICE_ONLY = ['gifos_sync_status', 'gifos_ui_scale', 'gifos_meet_bar', 'gifos_bar_pos_v1', 'gifos_self_view_v1', 'gifos_mix', 'gifos_vq', 'gifos_myroom_stay', 'gifos_bell',
    'gifos_bell_handles', 'gifos_cc_engine', 'gifos_cc_words', 'gifos_cc_ears', 'gifos_cc_whisper_model', 'gifos_cc_stt_url', 'gifos_pin', 'gifos_channel', 'gifos_home_view', 'gifos_home_widgets'];
  const setKey = (rid) => (rid.indexOf('set/') === 0 ? rid.slice(4) : '');
  const okSetting = (k, v) => !!FOLLOW[k] && (v === null || (typeof v === 'string' && FOLLOW[k](v)));

  // collect() -> { rid: value } read from the storage as it is now.
  function collect() {
    const out = {}, s = store(); if (!s) return out;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i), m = HOSTKEY.exec(k || '');
      if (m) { const K = s.getItem(k); if (K) out['room/' + keyId(m[1])] = String(K); }
    }
    const mine = readJson('gifos_myroom', null);
    if (mine && RK.test(rkOf(mine))) out.mine = { room: mine.room, v: String(mine.v).toLowerCase(), at: +mine.at || 0 };
    for (const L of LISTS) {
      const a = readJson(L.key, []);
      if (Array.isArray(a)) for (const x of a) if (x && typeof x === 'object' && L.ok(x)) { const rid = L.cls + '/' + L.id(x).toLowerCase(); if (!(rid in out)) out[rid] = x; }
    }
    const rv = readJson('gifos_myroom_revoked', []);
    if (Array.isArray(rv)) for (const id of rv) if (typeof id === 'string' && /^[a-f0-9]{8,64}$/i.test(id)) out['revoked/' + id] = 1;
    for (const k of Object.keys(FOLLOW)) { let t = null; try { t = s.getItem(k); } catch (e) {} if (t != null && FOLLOW[k](t)) out['set/' + k] = t; }
    return out;
  }
  // put(recs): write the records back where the pages read them. Only what differs is written.
  function put(recs) {
    const s = store(); if (!s) return;
    dropHostPw(s);
    const set = (k, v) => { if (s.getItem(k) !== v) s.setItem(k, v); };
    const have = new Set();
    for (const rid of Object.keys(recs)) {
      const r = recs[rid]; if (r.d || classOf(rid) !== 'room' || RC_ROOM.test(rid.slice(5))) continue;
      const k = 'gifos_vadm_' + rid.slice(5); have.add(k); set(k, String(r.v));
    }
    const gone = [];
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (HOSTKEY.test(k || '') && !have.has(k) && recs['room/' + keyId(k.slice(11))] && recs['room/' + keyId(k.slice(11))].d) gone.push(k); }
    for (const k of gone) s.removeItem(k);
    if (recs.mine && !recs.mine.d) set('gifos_myroom', JSON.stringify(recs.mine.v));
    else if (recs.mine && recs.mine.d) { const m = readJson('gifos_myroom', null); if (m && (!recs.mine.rk || keyId(rkOf(m)) === recs.mine.rk)) { s.removeItem('gifos_myroom'); s.removeItem('gifos_myroom_stay'); } }
    for (const L of LISTS) {
      const list = Object.keys(recs).filter((rid) => classOf(rid) === L.cls && !recs[rid].d).map((rid) => recs[rid].v);
      list.sort((a, b) => L.when(b) - L.when(a));
      const was = readJson(L.key, null);
      if (!list.length && was == null) continue;
      // Keep the page's own order when the same set is there (a rewrite in another order is no news to anyone).
      const ids = (a) => a.map((x) => L.id(x).toLowerCase() + '|' + canon(x)).sort().join('\n');
      if (Array.isArray(was) && ids(was.filter((x) => x && L.ok(x))) === ids(list)) continue;
      set(L.key, JSON.stringify(list.slice(0, L.cap)));
    }
    const rv = Object.keys(recs).filter((rid) => classOf(rid) === 'revoked' && !recs[rid].d).map((rid) => rid.slice(8));
    const wasRv = readJson('gifos_myroom_revoked', null);
    if (rv.length || wasRv != null) { const a = Array.isArray(wasRv) ? wasRv.filter((x) => rv.indexOf(x) >= 0) : []; for (const id of rv) if (a.indexOf(id) < 0) a.push(id); if (canon(a) !== canon(wasRv)) set('gifos_myroom_revoked', JSON.stringify(a.slice(0, REVOKED_MAX))); }
    // Settings: write the winner, remove a default; then tell this tab's own listeners (other tabs hear the storage event).
    const told = [];
    for (const rid of Object.keys(recs)) {
      const k = setKey(rid), r = recs[rid]; if (!k || r.d || !okSetting(k, r.v)) continue;
      const was = s.getItem(k);
      if (r.v === null) { if (was != null) { s.removeItem(k); told.push(k); } } else if (was !== r.v) { s.setItem(k, r.v); told.push(k); }
    }
    if (!s.draft) announce(told);
  }
  // Tell this tab's own listeners that a setting about me changed (other tabs hear the storage event).
  function announce(keys) { for (const k of keys) { try { if (typeof root.StorageEvent === 'function' && root.dispatchEvent) root.dispatchEvent(new root.StorageEvent('storage', { key: k })); } catch (e) {} } }

  // ---- all of it or nothing --------------------------------------------------------------------------------------------
  // commit(f): f changes the identity on a DRAFT of the storage; then the changes are written. They are first written down
  // whole under one key (NEXT): a page that stops in the middle (a crash, a closed tab) leaves that list, and the next page
  // to look at the identity finishes it (finish). A write that fails (a full storage) puts everything back as it was.
  const NEXT = 'gifos_identity_next';
  // sure (become): the room for all of it is held first, so writing it cannot run out half way. An ordinary copy that finds
  // no room for the list is written without it, as ever: a full storage still puts everything back.
  function commit(f, sure) {
    finish();
    const s = store(); if (!s) return f();
    const was = new Map(); for (let i = 0; i < s.length; i++) { const k = s.key(i); was.set(k, s.getItem(k)); }
    const now = new Map(was), before = keeper; let r;
    keeper = { draft: true, getItem: (k) => (now.has(k) ? now.get(k) : null), setItem: (k, v) => { now.set(k, String(v)); }, removeItem: (k) => { now.delete(k); }, key: (i) => Array.from(now.keys())[i] || null, get length() { return now.size; } };
    try { r = f(); } finally { keeper = before; }
    const set = [];
    for (const [k, v] of now) if (was.get(k) !== v) set.push([k, v]);
    for (const k of was.keys()) if (!now.has(k)) set.push([k, null]);
    if (!set.length) return r;
    const list = JSON.stringify({ set }), undo = set.map(([k]) => [k, was.has(k) ? was.get(k) : null]);
    const drop = () => { for (const k of [NEXT + '_room', NEXT]) try { s.removeItem(k); } catch (e) {} };
    try { s.setItem(NEXT, list); if (sure) { s.setItem(NEXT + '_room', ' '.repeat(list.length)); s.removeItem(NEXT + '_room'); } }
    catch (e) { drop(); if (sure) throw e; }
    try { write(s, set); }
    catch (e) {   // the undo is written down the same way first, when it fits
      try { s.setItem(NEXT, JSON.stringify({ set: undo })); } catch (x) { drop(); }
      for (const [k, v] of set) if (s.getItem(k) === v && was.get(k) !== v) s.removeItem(k);   // room first, then the old values
      write(s, undo);
      throw e;
    }
    announce(set.map((x) => x[0]).filter((k) => FOLLOW[k]));
    return r;
  }
  function write(s, set) {
    for (const x of set) if (x[1] === null) s.removeItem(x[0]);   // what goes, first: it makes the room
    for (const x of set) if (x[1] !== null && s.getItem(x[0]) !== x[1]) s.setItem(x[0], x[1]);
    s.removeItem(NEXT);
  }
  function finish() {
    const s = store(), n = s && !s.draft ? readJson(NEXT, null) : null; if (s && !s.draft && s.getItem(NEXT + '_room') !== null) s.removeItem(NEXT + '_room');
    if (!n || !Array.isArray(n.set)) return;
    try { write(s, n.set.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && (x[1] === null || typeof x[1] === 'string'))); } catch (e) {}   // no room now: the next look tries again
  }
  // held(): another tab is making this device one of mine right now (become): no tab writes the identity until it is done.
  let holding = '';
  function held() { const n = readJson(NEXT, null); return !!n && !!n.hold && n.by !== holding && Math.abs(Date.now() - n.hold) < (T().IDENTITY_SCAN_MS || 0); }

  // ---- this device's notes (the shadow) ------------------------------------------------------------------------------
  // { v, id, born, dev, mk, st: { rid: [t, dev, mark, gone?] }, slots: [...], keep: { rid: rec } (records of kinds this
  //   version does not know: carried untouched), saved: { at, n } (the last file the person kept), later: time }
  function shadow() { const sh = readJson(SHADOW, null); return sh && sh.v === 1 && typeof sh.id === 'string' && typeof sh.mk === 'string' ? sh : null; }
  function writeShadow(sh) { if (held()) throw fail('Another tab is changing Me & My Contacts right now. Try again in a moment.', 'busy'); const s = store(); if (!s) throw fail('This browser could not keep your identity.', 'no-storage'); s.setItem(SHADOW, JSON.stringify(sh)); }
  let clockLast = 0;
  function tickOf(sh) {
    let top = clockLast;
    if (sh) for (const rid of Object.keys(sh.st)) if (sh.st[rid][0] > top) top = sh.st[rid][0];
    clockLast = Math.max(Date.now(), top + 1);
    return clockLast;
  }
  // When this record was made (a contact's, card's or private room's own `at`): 0 when it carries none.
  const bornOf = (rid, v) => { if (rid === 'mine') return (v && +v.at) || 0; const L = LISTS.find((x) => x.cls === classOf(rid)); try { return L && L.born && v && typeof v === 'object' ? L.born(v) : 0; } catch (e) { return 0; } };
  const softOf = (rid) => { const L = LISTS.find((x) => x.cls === classOf(rid)); return L ? L.soft : []; };
  function hard(rid, v) {   // the value without the fields that change with use
    const soft = softOf(rid);
    if (!soft.length || !v || typeof v !== 'object') return v;
    const o = Object.assign({}, v); for (const f of soft) delete o[f]; return o;
  }
  function deviceName() {
    try {
      const ua = String((root.navigator && root.navigator.userAgent) || '');
      const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone or iPad' : /CrOS/.test(ua) ? 'Chromebook' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
      const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
      return os ? br + ' on ' + os : br;
    } catch (e) { return 'Browser'; }
  }

  // exists(): this device holds an identity. worth(): there is something on this device an identity would hold.
  const exists = () => !!shadow();
  function worth() { const c = collect(); return Object.keys(c).some((rid) => classOf(rid) !== 'set'); }   // settings alone make no identity
  // begin(): make this device's identity (a fresh id and master key). Nothing is asked: the seal's ways to open are
  // added when the person first keeps a file (addPassphrase / addPasskey).
  function begin() {
    let sh = shadow(); if (sh) return sh;
    const dev = hex(rand(8)), now = Date.now();
    sh = { v: 1, id: hex(rand(16)), born: now, dev, mk: b64(rand(32)), st: {}, slots: [], keep: {} };   // sets: 1 is written by the first scan
    sh.keep['device/' + dev] = { t: now, w: dev, v: { name: deviceName(), at: now } };
    writeShadow(sh);
    scan();
    return shadow();
  }
  // scan() -> true when something changed on this device since the last look (the notes are updated).
  function scan() {
    finish(); if (held()) return false;
    const sh = shadow(); if (!sh) return false;
    const cur = collect(); let changed = false;
    // The first scan that knows settings finds values made before it: stamp 1, so a real change anywhere beats them.
    const first = sh.sets !== 1; if (first) { sh.sets = 1; changed = true; }
    // The personal room: its removal (Delete my personal room) is a tombstone that names the room, so its key goes with it.
    if (cur.mine) { const rk = keyId(rkOf(cur.mine)); if (sh.mineRk !== rk) { sh.mineRk = rk; changed = true; } }
    for (const rid of Object.keys(cur)) {
      const m = mark(canon(hard(rid, cur[rid]))), st = sh.st[rid];
      if (!st || st[3] || st[2] !== m) { sh.st[rid] = [first && setKey(rid) && !st ? 1 : tickOf(sh), sh.dev, m]; changed = true; }
    }
    for (const rid of Object.keys(sh.st)) {
      if (rid in cur || sh.st[rid][3]) continue;
      if (setKey(rid)) {   // a setting put back to its default here: the default is the value (null), not a removal
        const m = mark('null'); if (sh.st[rid][2] !== m) { sh.st[rid] = [tickOf(sh), sh.dev, m]; changed = true; }
        continue;
      }
      if (KEEPS(rid)) { delete sh.st[rid]; changed = true; continue; }   // a kind that is never removed: simply not on this device now
      // st[4]: the deleted personal room's name (on `mine`), or 'cut' on the key that went with it.
      const extra = rid === 'mine' ? sh.mineRk : (!cur.mine && sh.mineRk && rid === 'room/' + sh.mineRk ? 'cut' : '');
      sh.st[rid] = extra ? [tickOf(sh), sh.dev, '', 1, extra] : [tickOf(sh), sh.dev, '', 1]; changed = true;
    }
    if (changed) writeShadow(sh);
    return changed;
  }
  // records() -> { rid: { t, w, v } | { t, w, d: 1 } }: everything, as a copy carries it.
  function records(sh, cur) {
    sh = sh || shadow(); if (!sh) return {};
    cur = cur || collect();
    const out = {};
    for (const rid of Object.keys(sh.st)) {
      const st = sh.st[rid];
      if (st[3]) out[rid] = st[4] === 'cut' ? { t: st[0], w: st[1], d: 1, cut: 1 } : st[4] ? { t: st[0], w: st[1], d: 1, rk: st[4] } : { t: st[0], w: st[1], d: 1 };
      else if (rid in cur) out[rid] = { t: st[0], w: st[1], v: cur[rid] };
      else if (setKey(rid)) out[rid] = { t: st[0], w: st[1], v: null };
    }
    for (const rid of Object.keys(sh.keep || {})) out[rid] = sh.keep[rid];
    return out;
  }
  function doc() {
    scan();
    const sh = shadow(); if (!sh) return null;
    return { v: 1, kind: 'gifos-identity', id: sh.id, born: sh.born, at: Date.now(), recs: records(sh) };
  }

  // ---- merge ---------------------------------------------------------------------------------------------------------
  const later = (a, b) => (a.t !== b.t ? a.t > b.t : String(a.w) > String(b.w));   // is a later than b
  // ---- sync across my devices (docs/identity.md "Sync across my devices") ------------------------------------------------
  // ONE record, 'sync/key': { v: { k (32 random bytes, base64), gen }, t, w } while sync is on, { d: 1, gen, t, w } once it is
  // turned off. It is merged by generation, never by the clock: a higher generation wins; the same generation, a removal beats
  // the key (a skewed clock cannot switch it back on; turning it on again is always the next generation); two devices that
  // switched it on at once keep the lower key. It rides in `keep` (a kind older pages carry untouched).
  const SYNC_RID = 'sync/key';
  const okGen = (g) => Number.isInteger(g) && g >= 1 && g <= 1000000;
  const syncGen = (r) => (r ? (r.d ? (+r.gen || 0) : (r.v && +r.v.gen) || 0) : 0);
  function okSyncRec(r) { return r.d ? okGen(r.gen) : !!r.v && typeof r.v === 'object' && okGen(r.v.gen) && typeof r.v.k === 'string' && /^[A-Za-z0-9+/]{43}=?$/.test(r.v.k); }
  function syncPick(a, b) {
    const ga = syncGen(a), gb = syncGen(b);
    if (ga !== gb) return ga > gb ? a : b;
    if (!!a.d !== !!b.d) return a.d ? a : b;
    if (a.d) return later(b, a) ? b : a;
    return a.v.k <= b.v.k ? a : b;
  }
  // syncState() -> { on, gen, k }: whether this identity keeps its devices converged, and the key that says so.
  function syncState() {
    const sh = shadow(), r = sh && sh.keep && sh.keep[SYNC_RID];
    if (!r || !okRec(r) || !okSyncRec(r)) return { on: false, gen: 0, k: '' };
    return r.d ? { on: false, gen: r.gen, k: '' } : { on: true, gen: r.v.gen, k: r.v.k };
  }
  function syncSet(on) {
    const sh = shadow() || begin(), cur = syncState();
    if (!!on === cur.on) return cur;
    if (on && rcNo('device')) return cur;   // turning sync on joins this device's identity to others: never over Remote Control
    const r = sh.keep[SYNC_RID], gen = syncGen(r);
    sh.keep[SYNC_RID] = on ? { t: tickOf(sh), w: sh.dev, v: { k: b64(rand(32)), gen: gen + 1 } } : { t: tickOf(sh), w: sh.dev, d: 1, gen };
    writeShadow(sh);
    return syncState();
  }
  // syncView() -> { dev, recs, devices }: what the sync part digests and sends (the notes are brought up to date first).
  function syncView() {
    const sh = shadow(); if (!sh) return null;
    scan();
    const cur = shadow(), recs = records(cur);
    return { dev: cur.dev, id: cur.id, recs, devices: Object.keys(recs).filter((rid) => classOf(rid) === 'device' && !recs[rid].d).map((rid) => rid.slice(7)) };
  }
  function okRec(r) { return !!r && typeof r === 'object' && typeof r.t === 'number' && isFinite(r.t) && (r.d === 1 || r.v !== undefined); }
  // mergeRecs(mine, theirs) -> { recs, news }: pure. news lists what the merge changed on my side.
  function mergeRecs(mine, theirs) {
    const out = {}, news = [];
    const rids = new Set(Object.keys(mine).concat(Object.keys(theirs)));
    for (const rid of rids) {
      let b = okRec(theirs[rid]) ? theirs[rid] : null; const a = mine[rid];
      if (b && classOf(rid) === 'sync' && (rid !== SYNC_RID || !okSyncRec(b))) b = null;   // only the one sync key, only well-formed
      if (b && setKey(rid) && FOLLOW[setKey(rid)] && (b.d || !okSetting(setKey(rid), b.v))) b = null;   // a bad value from outside is not taken
      if (!b) { if (a) out[rid] = a; continue; }   // a bad record of theirs, none of mine: nothing
      if (!a) { out[rid] = b; news.push(rid); continue; }
      if (classOf(rid) === 'sync') { out[rid] = syncPick(a, b); if (out[rid] !== a && canon(out[rid]) !== canon(a)) news.push(rid); continue; }   // by generation, never by clock
      let pick;
      if (KEEPS(rid) && !!a.d !== !!b.d) pick = a.d ? b : a;                       // never removed: the one that is there
      else if (classOf(rid) === 'room' && !!a.d !== !!b.d) pick = a.d ? b : a;     // a room's key: settled below with its private room
      else if (!!a.d !== !!b.d && bornOf(rid, (a.d ? b : a).v)) {
        // TOMBSTONE: a removal (id + the time it was removed) beats an add made before it, whatever stamp that add has now
        // (a device that only scanned it late gave it a fresh one). Only an add made after the removal (a new swap) stands.
        const tomb = a.d ? a : b, live = a.d ? b : a;
        pick = bornOf(rid, live.v) > tomb.t ? live : tomb;
      } else pick = later(b, a) ? b : a;
      if (!pick.d && !a.d && !b.d) {   // both there: fields that change with use keep the later of the two
        const soft = softOf(rid);
        if (soft.length && pick.v && typeof pick.v === 'object') {
          const other = pick === a ? b : a, v = Object.assign({}, pick.v);
          for (const f of soft) if (other.v && +other.v[f] > (+v[f] || 0)) v[f] = other.v[f];
          pick = Object.assign({}, pick, { v });
        }
      }
      out[rid] = pick;
      if (pick !== a && canon(pick) !== canon(a)) news.push(rid);
    }
    // A hosted room's key leaves only with its private room (a cut): a removal of the key alone is not believed.
    for (const rid of Object.keys(out)) {
      if (classOf(rid) !== 'room') continue;
      const a = mine[rid], b = okRec(theirs[rid]) ? theirs[rid] : null, pr = out['private/' + rid.slice(5)];
      const pm = out.mine;   // a deleted personal room takes its own key along
      const rk = rid.slice(5), mineHere = !!(pm && !pm.d && pm.v && keyId(rkOf(pm.v)) === rk);
      const cut = !!(pr && pr.d) || !!(pm && pm.d && pm.rk === rk) || (!mineHere && [a, b].some((x) => x && x.d && x.cut === 1));
      const gone = [a, b].filter((x) => x && x.d).sort((x, y) => (later(x, y) ? -1 : 1))[0];
      const there = [a, b].filter((x) => x && !x.d).sort((x, y) => (later(x, y) ? -1 : 1))[0];
      const want = cut && gone ? gone : (there || out[rid]);
      if (want !== out[rid]) { const i = news.indexOf(rid); if (canon(want) === canon(a)) { if (i >= 0) news.splice(i, 1); } else if (i < 0) news.push(rid); out[rid] = want; }
    }
    return { recs: out, news };
  }
  // WHOSE COPY IS IT? kin(theirs) -> 'new' (this device has no identity and nothing one would hold: it becomes a device of
  // that one), 'own' (the identity this device already is) or 'other' (somebody's, perhaps mine from another device: it
  // does not matter, this device cannot tell). What the copy says about itself (its id, when it was `born`) proves
  // nothing: 'own' is the same id AND the same master key, which only a holder of this identity has.
  const okSealOf = (x) => /^[0-9a-f]{32}$/.test(String(x.id || '')) && typeof x.mk === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(x.mk);
  const okCopy = (x) => !!x && x.kind === 'gifos-identity' && x.v === 1 && !!x.recs && typeof x.recs === 'object';
  function kin(theirs) {
    const sh = shadow();
    if (!sh) return okSealOf(theirs) && !worth() ? 'new' : 'other';
    return theirs.id === sh.id && theirs.mk === sh.mk ? 'own' : 'other';
  }
  // A record from outside is kept only when its id is the one its own value gives (contact/<room.v> holds that room's card,
  // not another's): the pages read values, the merge compares ids, and the two must never differ. A removal has no value.
  // A kind this version does not know is carried as it is.
  function honest(rid, r) {
    if (!/^[a-z]+(\/|$)/.test(rid) || rid.length > 400 || !okRec(r)) return false;
    const c = classOf(rid), rest = rid.slice(c.length + 1), L = LISTS.find((x) => x.cls === c);
    if (c === 'room') return RK.test(rest) && keyId(rest) === rest && !RC_ROOM.test(rest) && (r.d === 1 || (typeof r.v === 'string' && r.v.length > 0 && r.v.length <= 256));
    if (r.d) return true;
    if (L) { try { return !!r.v && typeof r.v === 'object' && L.ok(r.v) && c + '/' + L.id(r.v).toLowerCase() === rid; } catch (e) { return false; } }
    if (c === 'mine') return rid === 'mine' && RK.test(rkOf(r.v));
    if (c === 'revoked') return /^[a-f0-9]{8,64}$/i.test(rest);
    return true;
  }
  const honestRecs = (recs) => { const out = {}; for (const rid of Object.keys(recs)) if (honest(rid, recs[rid])) out[rid] = recs[rid]; return out; };
  // A record's fields as the pages read them: words are words, members are keys, and it is a small thing. A stranger's record
  // that is not so is left out (a name that is an object stops the page that paints it, at every load).
  const WORDS = ['room', 'v', 'token', 'name', 'label', 'id', 'me', 'mepub', 'pw', 'cpub', 'from', 'ak', 'via'], REC_MAX = 16384;
  const plain = (v) => WORDS.every((f) => v[f] == null || typeof v[f] === 'string') && ['pubs', 'set', 'unp'].every((f) => v[f] == null || (Array.isArray(v[f]) && v[f].every((p) => typeof p === 'string'))) && canon(v).length <= REC_MAX;
  // The key a card I hold is bound to (its cpub): the key of mine that rings with it.
  const holderOf = (c) => { try { return String(JSON.parse(JSON.parse(dec(unb64(String(c.token).replace(/-/g, '+').replace(/_/g, '/'))))[0]).cpub || ''); } catch (e) { return ''; } };
  // The key that signed a card I hold (its person's room key: what a call to them looks for; js/meet-myroom.js contactPub), or ''.
  const signerOf = (c) => { try { const a = JSON.parse(dec(unb64(String(c.token).replace(/-/g, '+').replace(/_/g, '/')))); return typeof a[2] === 'string' ? a[2] : ''; } catch (e) { return ''; } };
  // What another identity's copy may bring here: ONLY rooms, contacts and cards this device does not have and never removed.
  // Never a removal or a changed value; never its sync key (its holder would be in step with this device from then on), its
  // devices, its settings, its taken-back cards or a kind this page cannot name to the person; and never which room is my
  // personal room (its key comes as a hosted room: Rooms has "Use a room I already host"). A private room is not taken for a
  // room whose key is here (its members would be let in there) or with somebody I already share one with or whose card I hold (a call to them
  // would go there), and it says nothing about who its members are elsewhere (`set`). What is added is stamped here, now: a
  // stamp or a "last used" from the future would beat every later change of mine. A full list takes no more.
  function onlyAdds(sh, mine, theirs) {
    const out = {}, now = Date.now(), t = tickOf(sh), n = {}, known = new Set();
    for (const rid of Object.keys(mine)) {
      const c = classOf(rid); if (mine[rid].d) continue;
      n[c] = (n[c] || 0) + 1;
      if (c === 'contact') { const p = signerOf(mine[rid].v); if (p) known.add(p); }
      if (c === 'private') for (const p of (mine[rid].v.pubs || []).concat(mine[rid].v.set || [])) known.add(String(p));
    }
    for (const rid of Object.keys(theirs)) {
      const c = classOf(rid), b = theirs[rid], L = LISTS.find((x) => x.cls === c);
      if ((c !== 'room' && !L) || b.d || mine[rid]) continue;
      if (!L) { out[rid] = { t, w: sh.dev, v: b.v }; continue; }
      if ((n[c] || 0) >= L.cap || !plain(b.v)) continue;
      const v = Object.assign({}, b.v);
      for (const f of ['at', 'last']) if (f in v) v[f] = Math.min(Math.max(+v[f] || 0, 0), now);
      if (c === 'private') {
        if (mine['room/' + keyId(rkOf(v))] || v.pubs.some((p) => known.has(String(p)))) continue;
        v.set = v.pubs.map(String); v.unp = v.set.slice();   // named, not proved (js/meet-myroom.js roomFor)
      }
      n[c] = (n[c] || 0) + 1; out[rid] = { t, w: sh.dev, v };
    }
    return out;
  }
  // The records of a copy as this device will merge them.
  const incoming = (whose, sh, mine, theirs) => { const recs = honestRecs(theirs.recs); return whose === 'other' ? onlyAdds(sh, mine, recs) : recs; };
  // take(theirs, how) -> { news, counts }: merge a copy into this device (its storage and its notes).
  // theirs: { id, born, recs, mk, slots }: a file opened here, or a device copy. how:
  //   { copy: true }    a device copy: into a device with no identity, or the same one. Else err.code 'other-identity', nothing touched.
  //   { synced: true }  records that came sealed under this identity's own sync key (js/gifos-identity-sync.js).
  // The id, the master key and the ways to open are taken ONLY by a device that has no identity yet.
  function take(theirs, how) {
    if (!okCopy(theirs)) throw fail('That is not a GifOS identity.', 'not-identity');
    how = how || {};
    const whose = how.synced ? 'own' : kin(theirs);
    if (how.copy && whose === 'other') throw fail('This device already has its own Me & My Contacts file.', 'other-identity');
    return commit(() => join(whose, theirs));
  }
  function join(whose, theirs) {
    if (!shadow()) begin();
    scan();
    const sh = shadow(), mine = records(sh, collect()), recs = incoming(whose, sh, mine, theirs);
    if (whose === 'new') for (const rid of Object.keys(mine)) if (setKey(rid) && recs[rid]) delete mine[rid];   // a device becoming one of mine wears my name, not its own
    const m = mergeRecs(mine, recs);
    if (whose === 'new') {
      sh.id = theirs.id; sh.born = +theirs.born || sh.born; sh.mk = theirs.mk; sh.slots = Array.isArray(theirs.slots) ? theirs.slots.filter(okSlot) : [];
    } else if (whose === 'own' && Array.isArray(theirs.slots)) {
      sh.slots = mergeSlots(sh.slots, theirs.slots.filter(okSlot));
    }
    if (sh.came && whose === 'own') for (const rid of m.news) if (!mine[rid]) sh.came[rid] = 1;   // brought by another device since this one became one of its (moved)
    settle(sh, m.recs);
    return { news: m.news, counts: counts() };
  }
  // settle(sh, recs): these are my records now: the storage and this device's notes say so.
  function settle(sh, recs) {
    const known = {}; sh.keep = {};
    // A setting this version does not know (a newer page's) is carried untouched, never applied.
    for (const rid of Object.keys(recs)) { if (KNOWN[classOf(rid)] && classOf(rid) !== 'device' && (classOf(rid) !== 'set' || FOLLOW[setKey(rid)])) known[rid] = recs[rid]; else sh.keep[rid] = recs[rid]; }
    put(known);
    // The notes take the merged stamps: what is in the storage now is exactly what the merge said.
    const now = collect(); sh.st = {};
    for (const rid of Object.keys(known)) {
      const r = known[rid];
      if (r.d) sh.st[rid] = r.cut === 1 ? [r.t, r.w, '', 1, 'cut'] : r.rk ? [r.t, r.w, '', 1, String(r.rk)] : [r.t, r.w, '', 1];
      else if (rid in now) sh.st[rid] = [r.t, r.w, mark(canon(hard(rid, now[rid])))];
      else if (setKey(rid) && r.v === null) sh.st[rid] = [r.t, r.w, mark('null')];
    }
    sh.sets = 1;
    writeShadow(sh);
  }

  // ---- make this device one of mine ----------------------------------------------------------------------------------------
  // A PASSPHRASE PROVES NOTHING ABOUT WHOSE FILE IT IS: whoever made the file knows it too. So nothing here decides that
  // the file is mine; the person does, told whose it says it is (about) and what this device gives up and hands over
  // (js/gifos-identity-ui.js). What this file does hold to: only a copy open() opened in this page, and by what:
  //   'passphrase'
  //   'passkey'      a passkey this device keeps, used just now by its person (the browser checks them), really unsealed it. Not one on
  //                  another phone (over a QR code) or a security key held to this device: those may be the sender's own. A passkey in
  //                  a shared keeper (a family's, a password manager's) is as good as mine here: nothing can tell, so the person is told.
  // What the file says about its own locks counts for nothing.
  const opened = new WeakMap(), openedBy = (copy) => opened.get(copy) || '';
  // canBecome(copy): is the choice there at all? Only for another identity's file, on a device that has its own.
  const canBecome = (copy) => okCopy(copy) && opened.has(copy) && okSealOf(copy) && kin(copy) === 'other' && !rcNo();
  // about(copy) -> what a file says about whose it is (its own word, for the person to know it by).
  function about(copy) {
    const recs = fair(copy.recs, Date.now()), live = (c) => Object.keys(recs).filter((rid) => classOf(rid) === c && !recs[rid].d), sh = shadow();
    const name = recs['set/gifos_name'], mine = recs.mine, m = collect().mine;
    const text = (x) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').slice(0, NAME_MAX()) : '');
    return { name: text(name && name.v), mine: mine && !mine.d ? text(mine.v.room) : '', sameRoom: !!(mine && !mine.d && m && keyId(rkOf(m)) === keyId(rkOf(mine.v))), born: +copy.born || 0, here: sh ? sh.id : '', contacts: live('contact').length, privates: live('private').length,
      rooms: live('room').filter((rid) => !recs['private/' + rid.slice(5).toLowerCase()] && !(mine && !mine.d && keyId(rkOf(mine.v)) === rid.slice(5))).length,
      devices: live('device').map((rid) => text(recs[rid].v && recs[rid].v.name)).filter(Boolean), sync: !!(recs[SYNC_RID] && okSyncRec(recs[SYNC_RID]) && !recs[SYNC_RID].d), back: !!(sh && sh.was && sh.was[copy.id]) };
  }
  // become(copy, here) -> { counts, back }. here: the identity this device was when its person was asked (about); another one now is refused. This device's id, master key, ways to open, sync key, settings and personal room are the
  // file's from here on; its rooms, contacts, private rooms, cards and purchases come along (moved). Its plans, saved links
  // and saved files are not part of an identity and are not touched.
  async function become(copy, here) {
    if (!canBecome(copy)) throw fail('Open the file with its passphrase or passkey first.', 'not-opened');
    if (here && (shadow() || {}).id !== here) throw fail('This device changed since you were asked. Open the file again.', 'busy');
    const s = store(), A = GifOS.atRest; if (!s || !A) throw fail('This page cannot do that.', 'no-storage');
    finish(); if (held()) throw fail('Another tab is changing Me & My Contacts right now. Try again in a moment.', 'busy');
    const me = begin(), by = hex(rand(6));
    try {
      // Every tab of this browser writes the notes. They are told to wait, and have a moment to hear it.
      holding = by; s.setItem(NEXT, JSON.stringify({ hold: Date.now(), by }));
      const had = { atrest: b64(await A.deviceBits(unb64(me.mk), 'identity\x00' + me.id)), rk: '', K: '', pub: '' };
      const m = collect().mine, K = m && s.getItem('gifos_vadm_' + keyId(rkOf(m)));
      if (K && /^[0-9a-f]{64}$/i.test(K)) { had.rk = keyId(rkOf(m)); had.K = K; had.pub = b64((await GifOS.ed.keysFromSeed(Uint8Array.from(K.match(/../g), (h) => parseInt(h, 16)))).pubRaw); }
      await new Promise((r) => root.setTimeout(r, T().IDENTITY_LOOK_MS));
      const n = readJson(NEXT, null), cur = shadow(), now = collect().mine;
      if (!n || n.by !== by || !cur || cur.id !== me.id || cur.mk !== me.mk || (now ? keyId(rkOf(now)) : '') !== (m ? keyId(rkOf(m)) : '')) throw fail('Something else changed Me & My Contacts just now. Nothing was changed by this. Try again.', 'busy');
      const r = commit(() => { scan(); const back = moved(shadow(), copy, had); return { counts: counts(), back }; }, true);
      while (syncing) await syncing.catch(() => {});   // a file being written now is the old identity's: the next sync() writes this one's
      return r;
    } finally {
      const n = readJson(NEXT, null); if (n && n.by === by) { try { s.removeItem(NEXT); } catch (e) {} }
      holding = '';
    }
  }
  // moved(sh, theirs, had): the records of a device that becomes one of theirs. THE FILE'S WORD STANDS wherever it says
  // something; what only this device had is added, written now by this device.
  //   - A removal in the file was not about this device's own: what is here stays, as if added after it.
  //   - A removal here was not about the file's own: it ends with this device's old identity.
  //   - Its sync key and its list of other devices end too: those devices are another identity's.
  //   - GOING BACK (this device was that identity before) is an ordinary merge of its own file with what is here, less what
  //     came from the other identity (sh.came): so a change made here since stands, and so does a removal in the file.
  //   - No stamp of the file's lies ahead of now: one that did would beat every later change, here and, after going
  //     back, on the other devices of this device's own identity.
  // had: { atrest, rk, K, pub }: the key of its encrypted files, and its personal room's own key, by which its private rooms
  // from before member keys, and the cards bound to it, know it (js/meet-myroom.js seedFor).
  // now: the caller's own, so that what it writes after that now is later than every stamp of the file's (moved).
  function fair(recs, now) {   // a file's records: what their ids say, plain, none from the future
    const out = mergeRecs({}, honestRecs(recs)).recs;
    for (const rid of Object.keys(out)) {
      const r = out[rid]; let v = r.v;
      if (!r.d && LISTS.some((x) => x.cls === classOf(rid))) { if (!plain(v)) { delete out[rid]; continue; } v = Object.assign({}, v); for (const f of ['at', 'last']) if (f in v) v[f] = Math.min(Math.max(+v[f] || 0, 0), now); }
      out[rid] = Object.assign({}, r, { t: Math.min(r.t, now), v });
    }
    return out;
  }
  function moved(sh, theirs, had) {
    const s = store(), now = Date.now(), mine = records(sh, collect()), file = fair(theirs.recs, now), bring = {};
    const back = !!(sh.was && sh.was[theirs.id]), came = (back && sh.came) || {}, self = 'device/' + sh.dev;
    const home = file.mine && !file.mine.d ? keyId(rkOf(file.mine.v)) : had.rk;   // the personal room from here on
    mine['atrest/' + sh.id] = { t: now, w: sh.dev, v: { k: had.atrest } };
    for (const rid of Object.keys(mine)) {
      const c = classOf(rid), r = mine[rid], over = file[rid], live = over && !over.d;
      if (r.d || c === 'sync' || (c === 'device' && rid !== self) || rid === 'atrest/' + theirs.id || (came[rid] && !KEEPS(rid))) continue;
      let t = Math.min(r.t, now), v = r.v;
      if (rid === self) t = now;
      else if (back) { if (live && r.w !== sh.dev) continue; }   // another device's change to what is mine: my own file's word
      else if (live) { if (c !== 'contact' || !(+v.exp > (+over.v.exp || 0))) continue; t = now + 1; }   // the same person's card on both: the one that is good longer
      else if (over) {
        if (over.cut === 1 && rid !== 'room/' + home) continue;   // my personal room that I deleted there: a deleted personal room stays deleted (mergeRecs)
        t = now + 1; if (v && typeof v === 'object' && 'at' in v) v = Object.assign({}, v, { at: t });
      }
      if (had.K && ((c === 'private' && !v.me) || (c === 'contact' && !v.me && holderOf(v) === had.pub))) v = Object.assign({}, v, { me: had.K, mepub: had.pub });
      bring[rid] = { t, w: r.w === sh.dev || t !== r.t ? sh.dev : r.w, v };
    }
    const out = mergeRecs(file, bring).recs;
    for (const L of LISTS) if (Object.keys(out).filter((rid) => classOf(rid) === L.cls && !out[rid].d).length > L.cap) throw fail('Together the two files hold more than ' + L.cap + ' of one kind (contacts, private rooms or cards). Remove some first.', 'too-many');
    // Every place a record lives is cleared (on the draft), so what stays behind is gone from the pages too.
    const gone = ['gifos_myroom', 'gifos_myroom_revoked'].concat(LISTS.map((L) => L.key), Object.keys(FOLLOW));
    for (let i = 0; i < s.length; i++) if (HOSTKEY.test(s.key(i) || '')) gone.push(s.key(i));
    for (const k of gone) s.removeItem(k);
    sh.was = back ? {} : Object.assign({}, sh.was, { [sh.id]: now });
    if (back) delete sh.came; else { sh.came = Object.assign({}, sh.came); for (const rid of Object.keys(file)) if (!file[rid].d && out[rid] === file[rid] && !(mine[rid] && !mine[rid].d && rid !== 'mine' && !setKey(rid))) sh.came[rid] = 1; }   // what this device already had (a file merged in before) is not new here
    clockLast = 0;   // this device's clock starts from now again: the other identity's stamps are not its own
    sh.from = sh.id;   // its file in the store was saved by its person before this (putAside)
    sh.id = theirs.id; sh.born = +theirs.born || sh.born; sh.mk = theirs.mk; sh.slots = Array.isArray(theirs.slots) ? theirs.slots.filter(okSlot) : [];
    delete sh.mineRk; delete sh.saved; delete sh.later;
    settle(sh, out); scan();
    return back;
  }
  // peek(theirs) -> what taking this copy would ADD here, nothing changed: { mine (1 if a personal room), privates, contacts, cards,
  // rooms (hosted rooms that are neither: their host keys) }.
  function peek(theirs) {
    if (!okCopy(theirs)) throw fail('That is not a GifOS identity.', 'not-identity');
    let m;
    if (!shadow()) { const recs = {}; Object.assign(recs, incoming(kin(theirs), { st: {}, dev: '' }, {}, theirs)); m = { recs, news: Object.keys(recs) }; }
    else { scan(); const sh = shadow(), mine = records(sh, collect()); m = mergeRecs(mine, incoming(kin(theirs), sh, mine, theirs)); }
    const a = { mine: 0, privates: 0, contacts: 0, cards: 0, rooms: 0 }, named = new Set();   // named: the rooms the other words stand for (lower case, as a private room's id is)
    for (const rid of Object.keys(m.recs)) { const r = m.recs[rid]; if (!r.d && classOf(rid) === 'private') named.add(rid.slice(8)); else if (!r.d && rid === 'mine') named.add(rkOf(r.v).toLowerCase()); }
    for (const rid of m.news) {
      const r = m.recs[rid]; if (!r || r.d) continue;
      const c = classOf(rid);
      if (c === 'mine') a.mine = 1; else if (c === 'private') a.privates++; else if (c === 'contact') a.contacts++; else if (c === 'card') a.cards++; else if (c === 'room' && !named.has(rid.slice(5).toLowerCase())) a.rooms++;
    }
    return a;
  }
  function counts() {
    const c = collect(); const n = (cls) => Object.keys(c).filter((rid) => classOf(rid) === cls).length;
    const sh = shadow();
    return { rooms: n('room'), contacts: n('contact'), privates: n('private'), cards: n('card'), mine: c.mine ? c.mine.room : '', devices: sh ? Object.keys(sh.keep || {}).filter((rid) => classOf(rid) === 'device' && !sh.keep[rid].d).length : 0 };
  }

  // ---- the seal: a master key, and the ways to open it ---------------------------------------------------------------
  // slot: { id, kind: 'passphrase' | 'passkey', at, w (the device that made it), wrap (b64: the master key sealed,
  //         GLK2), meta? (a passkey's record: which passkey, its salt), gone? }
  const okSlot = (s) => !!s && typeof s.id === 'string' && (s.kind === 'passphrase' || s.kind === 'passkey') && (s.gone === 1 || typeof s.wrap === 'string');
  function mergeSlots(a, b) {
    const by = {};
    for (const s of a.concat(b)) { const was = by[s.id]; if (!was || (s.gone && !was.gone) || (!!s.gone === !!was.gone && (+s.at || 0) > (+was.at || 0))) by[s.id] = s; }
    return Object.keys(by).sort().map((k) => by[k]);
  }
  const slots = () => { const sh = shadow(); return sh ? sh.slots.filter((s) => !s.gone) : []; };
  const mkKey = (mk) => subtle().importKey('raw', unb64(mk), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  async function addSlot(kind, secret, meta) {
    const sh = shadow() || begin();
    const wrap = await seal().sealBytes(unb64(sh.mk), secret);
    const cur = shadow(); if (!cur || cur.mk !== sh.mk) throw fail('Me & My Contacts changed on this device just now. Try again.', 'busy');
    // One passphrase at a time: a new one replaces the old way in (the old passphrase no longer opens new files).
    if (kind === 'passphrase') for (const s of cur.slots) if (s.kind === 'passphrase' && !s.gone) { s.gone = 1; s.at = Date.now(); delete s.wrap; }
    const slot = Object.assign({ id: hex(rand(6)), kind, at: Date.now(), w: cur.dev, wrap: b64(wrap) }, meta ? { meta } : {});
    cur.slots.push(slot); writeShadow(cur);
    return slot;
  }
  // addPassphrase(text, opts): opts.iter sets the stretch count (the seal's own default otherwise).
  // Over Remote Control (js/remotectl/aware.js refuse) the identity is never unsealed, re-sealed, exported or copied
  // to another device, and no device is added: those wait for the person at the computer.
  // A page inside the Remote Control session frame without the refusals loaded is refused too (fail closed).
  const rcNo = (what) => (!!GifOS.remoteCtl.refuse(what || 'identity'));
  const rcFail = () => fail('Not available over Remote Control. Do this at your computer.', 'remote');
  function addPassphrase(text, opts) {
    if (rcNo()) return Promise.reject(rcFail());
    const min = (seal() && seal().PASS_MIN) || 8;
    if (typeof text !== 'string' || text.length < min) return Promise.reject(fail('Use at least ' + min + ' characters.', 'short'));
    return addSlot('passphrase', Object.assign({ passphrase: text }, opts && opts.iter ? { iter: opts.iter } : {}));
  }
  // addPasskey(): a passkey of this device (or of its password manager) becomes a way to open. No passkey that can
  // seal here -> err.code 'no-prf' (the page then offers a passphrase).
  async function addPasskey() {
    if (rcNo()) throw rcFail();
    const sh = shadow() || begin();
    const made = await seal().passkey.create('Me & My Contacts', 'identity-' + sh.id.slice(0, 8));
    return addSlot('passkey', { key: made.key }, made.meta);
  }
  function removeSlot(id) { if (rcNo()) return false; const sh = shadow(); if (!sh) return false; const s = sh.slots.find((x) => x.id === id && !x.gone); if (!s) return false; s.gone = 1; s.at = Date.now(); delete s.wrap; writeShadow(sh); return true; }

  // ---- the GIF -------------------------------------------------------------------------------------------------------
  // clearPart(sh): identity.json, readable without the seal: what a device needs to open the file, nothing about the person.
  const clearPart = (sh) => ({ v: 1, kind: 'gifos-identity', slots: sh.slots.filter((s) => !s.gone).map((s) => Object.assign({ id: s.id, kind: s.kind, at: s.at, wrap: s.wrap }, s.meta ? { meta: s.meta } : {})) });
  // pack(base) -> GIF bytes: base is a GifOS GIF (the icon and its manifest); the records go inside the seal.
  async function pack(base) {
    if (!shadow()) throw fail('No identity on this device.', 'none');
    const d = doc(), sh = shadow(); d.slots = sh.slots;   // one look: the records, the key and the ways to open of one identity
    const g = GifOS.gif, arc = await g.decode(base);
    if (!arc || !arc.files) throw fail('not a GifOS gif', 'damaged');
    const files = {};
    for (const p of Object.keys(arc.files)) if (p.indexOf('.lock/') !== 0 && p.indexOf('.state/') !== 0) files[p] = arc.files[p];
    files[CLEAR_PATH] = enc(JSON.stringify(clearPart(sh)));
    // An older file wore the generated, moving icon: it gets the calm still one the first time it is written again.
    let old = false; try { const m = JSON.parse(typeof files['manifest.json'] === 'string' ? files['manifest.json'] : dec(files['manifest.json'])); old = !m || m.icon !== ICON_V; } catch (e) { old = true; }
    if (old) files['manifest.json'] = JSON.stringify(MANIFEST);
    const clear = old ? await g.encode(files, { accent: ACCENT, preview: await iconPreview() }) : await g.repack(base, files);
    const extra = {}; extra[DOC_PATH] = enc(JSON.stringify(d));
    return seal().sealGif(clear, { key: await mkKey(sh.mk) }, extra);
  }
  // look(bytes) -> { slots } when the GIF is an identity (nothing is opened), else null.
  async function look(bytes) {
    try {
      const arc = await GifOS.gif.decode(bytes);
      const raw = arc && arc.files && arc.files[CLEAR_PATH]; if (!raw || !arc.files['.lock/v1']) return null;
      const c = JSON.parse(typeof raw === 'string' ? raw : dec(raw));
      if (!c || c.kind !== 'gifos-identity' || !Array.isArray(c.slots)) return null;
      return { slots: c.slots.filter(okSlot) };
    } catch (e) { return null; }
  }
  // open(bytes, how) -> the copy inside ({ id, born, recs, mk, slots }). how: { passphrase } or { passkey: true }, or
  // nothing on the device that wrote it (its own master key opens it). Wrong passphrase -> err.code 'wrong-secret'.
  async function open(bytes, how) {
    if (rcNo()) throw rcFail();
    const seen = await look(bytes); if (!seen) throw fail('That is not a GifOS identity.', 'not-identity');
    how = how || {};
    const tryMk = async (mk, by) => {
      const r = await seal().openGif(bytes, { key: await mkKey(mk) });
      const raw = r.files && r.files[DOC_PATH]; if (!raw) throw fail('The identity file is damaged.', 'damaged');
      const d = JSON.parse(typeof raw === 'string' ? raw : dec(raw));
      if (!d || d.kind !== 'gifos-identity') throw fail('The identity file is damaged.', 'damaged');
      if (by) opened.set(d, by);
      return Object.assign(d, { mk, slots: Array.isArray(d.slots) ? d.slots : seen.slots });
    };
    const sh = shadow();
    if (sh && !how.passphrase && !how.passkey) { try { return await tryMk(sh.mk); } catch (e) { throw fail('This file needs its passphrase or passkey.', 'need-secret'); } }
    let last = null;
    for (const s of seen.slots) {
      if (s.gone) continue;
      try {
        let raw = null, by = '';
        if (s.kind === 'passphrase' && typeof how.passphrase === 'string') { raw = await seal().openBytes(unb64(s.wrap), { passphrase: how.passphrase }); by = 'passphrase'; }
        else if (s.kind === 'passkey' && how.passkey && (!how.slot || how.slot === s.id)) { let kept = ''; const key = await seal().passkey.key(s.meta, (a) => { kept = a; }); raw = await seal().openBytes(unb64(s.wrap), { key }); if (kept === 'platform') by = 'passkey'; }
        if (raw && raw.length === 32) return await tryMk(b64(raw), by);
      } catch (e) { last = e; }
    }
    if (last && last.code && last.code !== 'wrong-secret') throw last;
    throw fail(how.passphrase != null ? 'Wrong passphrase.' : 'This passkey did not open the file.', 'wrong-secret');
  }

  // ---- the GIF in the Identity folder ----------------------------------------------------------------------------
  // The file sits in the device's GIF store under one fixed id; the Home Screen places it in the Identity folder
  // (desktop.js ensureIdentity). Every page that changes the identity rewrites it: sync().
  const FILE_ID = 'identity_me', FILE_NAME = 'Me & My Contacts.gif', ACCENT = [64, 196, 170];
  const ICON_V = 2;   // 2 = the calm, still ID-card icon (1 = the generated moving one)
  const MANIFEST = { gifos: '1.0', type: 'identity', appId: 'gifos-identity', name: 'Me & My Contacts', accent: ACCENT, icon: ICON_V };
  // The icon is made the way the other system icons are (GifOS.icons, the Home Screen art), then held to its first frame:
  // no motion at all, so prefers-reduced-motion needs nothing. A page without the art (Meet) draws the same card by hand.
  function handStill() {
    const W = 32, H = 32, a = ACCENT, pal = new Array(128 * 3).fill(0);
    const set = (i, c) => { pal[i * 3] = c[0]; pal[i * 3 + 1] = c[1]; pal[i * 3 + 2] = c[2]; };
    set(1, a); set(2, [244, 247, 250]); set(3, [a[0] - 30, a[1] - 30, a[2] - 30]); set(4, [190, 205, 214]);
    const idx = new Uint8Array(W * H), put = (x, y, v) => { if (x >= 0 && x < W && y >= 0 && y < H) idx[y * W + x] = v; };
    for (let y = 6; y < 26; y++) for (let x = 3; x < 29; x++) {
      const cx = x < 5 ? 5 - x : x > 26 ? x - 26 : 0, cy = y < 8 ? 8 - y : y > 23 ? y - 23 : 0;
      if (cx + cy > 3) continue;                                                  // rounded corners
      put(x, y, (y < 8 || y > 23 || x < 5 || x > 26) ? 1 : 2);
    }
    for (let y = 8; y < 24; y++) for (let x = 5; x < 27; x++) {
      const dx = x - 11, dy = y - 14;
      if (dx * dx + dy * dy <= 10) put(x, y, 3);                                  // head
      else if (y >= 18 && ((x - 11) * (x - 11)) / 30 + ((y - 23) * (y - 23)) / 22 <= 1) put(x, y, 3);   // shoulders
    }
    for (let x = 17; x < 25; x++) { put(x, 11, 4); put(x, 15, 4); put(x, 19, 4); }
    return { width: W, height: H, palette: pal, numColors: 128, minCodeSize: 7, frames: [idx], delayCs: 0, transparentIndex: 0 };
  }
  let iconMade = null;
  async function iconPreview() {
    if (iconMade) return iconMade;
    try {
      const I = GifOS.icons;
      if (I && I.renderApp) { const p = await I.renderApp('identity', ACCENT); if (p && p.frames && p.frames.length) return (iconMade = Object.assign({}, p, { frames: [p.frames[0]], delayCs: 0 })); }
    } catch (e) {}
    return handStill();
  }
  const packedMark = (sh) => mark(canon([sh.id, sh.st, sh.slots, sh.keep]));
  let syncing = null;
  // A SEALED FILE THIS DEVICE CANNOT OPEN IS NEVER WRITTEN OVER. The notes (and the key) live in localStorage, the file in
  // IndexedDB: a browser that lost only the first starts a new identity, and the file beside it is the person's old one,
  // perhaps the only copy. It is put aside under its own id before the new file is written, and the person is told
  // (status().kept: [{ id, at, ways, seen? }]). `of` on the stored file says whose it is; a file from before is tried.
  const KEPT_ID = 'identity_kept_', KEPT_NAME = 'Me & My Contacts (older).gif';
  async function putAside(st, file, bytes, sh) {
    if (file.of ? file.of === sh.id || file.of === sh.from : await seal().openGif(bytes, { key: await mkKey(sh.mk) }).then(() => true, () => false)) return;
    const seen = await look(bytes), id = KEPT_ID + hex(new Uint8Array(await subtle().digest('SHA-256', bytes))).slice(0, 16);
    await st.putFile({ id, name: KEPT_NAME, bytes, kind: 'gif', isApp: false, appId: MANIFEST.appId, accent: ACCENT, mime: 'image/gif' });
    const now = shadow(); now.kept = (now.kept || []).filter((k) => k.id !== id).concat([{ id, at: Date.now(), ways: seen ? seen.slots.filter((s) => !s.gone).length : 0 }]); writeShadow(now);
  }
  function keptSeen(id) { const sh = shadow(); if (!sh || !sh.kept) return; for (const k of sh.kept) if (k.id === id) k.seen = 1; writeShadow(sh); }
  // sync() -> true when this device holds an identity (made now if there is something to hold). The GIF in the store
  // is rewritten when anything changed since it was last written, or when it is missing.
  function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      if (!shadow()) { if (!worth()) return false; begin(); }
      scan();
      const st = GifOS.store, g = GifOS.gif; if (!st || !g || !seal()) return true;
      let file = null; try { file = await st.getFile(FILE_ID); } catch (e) { return true; }   // not readable now: it may hold what this device lost
      const sh = shadow(), pm = packedMark(sh);
      if (file && file.bytes && file.packed === pm) return true;   // the mark is on the file itself: whatever tab wrote it last, it says what it holds
      let base = file && file.bytes ? (file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes)) : null;
      if (base) await putAside(st, file, base, sh);
      if (!base) base = await g.encode({ 'manifest.json': JSON.stringify(MANIFEST) }, { accent: ACCENT, preview: await iconPreview() });
      const bytes = await pack(base);
      await st.putFile({ id: FILE_ID, name: FILE_NAME, bytes, kind: 'gif', isApp: false, appId: MANIFEST.appId, accent: ACCENT, mime: 'image/gif', packed: pm, of: sh.id });
      try { if (typeof root.BroadcastChannel === 'function' && st.syncChannel) { const ch = new root.BroadcastChannel(st.syncChannel); ch.postMessage(1); ch.close(); } } catch (e) {}
      return true;
    })();
    const done = () => { syncing = null; };
    syncing.then(done, done);
    return syncing;
  }
  // fileBytes() -> the sealed GIF as it is now (what a download carries).
  // fileBytes(id) -> an older file that was put aside, as it is.
  async function fileBytes(id) {
    if (rcNo()) throw rcFail();   // THE LOWEST EXPORT LAYER: no identity file leaves this computer over Remote Control
    if (!id || id === FILE_ID) await sync();
    const file = await GifOS.store.getFile(id || FILE_ID);
    if (!file || !file.bytes) throw fail('No identity on this device.', 'none');
    return file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
  }

  // ---- the file a person keeps ---------------------------------------------------------------------------------------
  // What the person last kept (downloaded), so the page can say what a lost browser would now lose.
  // privates: how many private rooms that file holds (a file just opened may hold fewer than this device does now).
  function noteSaved(privates) { const sh = shadow(); if (!sh) return; const c = counts(); sh.saved = { at: Date.now(), privates: typeof privates === 'number' ? Math.min(privates, c.privates) : c.privates }; delete sh.later; writeShadow(sh); }
  function noteLater() { const sh = shadow(); if (!sh) return; sh.later = Date.now(); writeShadow(sh); }
  // nudge() -> null, or { kind: 'first' | 'more', privates, since }: say "keep your identity file" now.
  //   first: there is a private room and no file was ever kept.   more: private rooms were added since the kept file.
  // "Later" is honoured for IDENTITY_NUDGE_LATER_MS, then it is said again: losing private rooms must be hard to do by accident.
  function nudge(now) {
    const sh = shadow(); if (!sh) return null;
    const c = counts(); if (!c.privates && !c.mine) return null;
    now = now || Date.now();
    if (sh.later && now - sh.later < (T().IDENTITY_NUDGE_LATER_MS || 0)) return null;
    if (!sh.saved) return c.privates ? { kind: 'first', privates: c.privates } : null;
    if (c.privates > (sh.saved.privates || 0)) return { kind: 'more', privates: c.privates - (sh.saved.privates || 0), since: sh.saved.at };
    return null;
  }
  function status() {
    const sh = shadow(); if (!sh) return { exists: false, worth: worth() };
    const c = counts();
    const devs = Object.keys(sh.keep || {}).filter((rid) => classOf(rid) === 'device' && !sh.keep[rid].d).map((rid) => Object.assign({ id: rid.slice(7), here: rid.slice(7) === sh.dev }, sh.keep[rid].v));
    return { exists: true, id: sh.id, born: sh.born, counts: c, slots: slots().map((s) => ({ id: s.id, kind: s.kind, at: s.at, here: s.w === sh.dev })), saved: sh.saved || null, devices: devs, nudge: nudge(), kept: (sh.kept || []).slice() };
  }

  // ---- device to device: the copy code ----------------------------------------------------------------------------
  function newCode() { const u = rand(CODE_LEN); let s = ''; for (let i = 0; i < CODE_LEN; i++) s += CODE_ABC[u[i] % CODE_ABC.length]; return s; }
  const tidyCode = (s) => String(s || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '').replace(/0/g, '').replace(/1/g, '').replace(/U/g, '').slice(0, CODE_LEN);
  const showCode = (c) => String(c).replace(/(.{4})(?=.)/g, '$1-');
  // The code never crosses the channel: both ends stretch it into two keys (one proves, one seals), bound to the room.
  async function codeKeys(code, roomKey) {
    const base = await subtle().importKey('raw', enc(tidyCode(code)), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc('gifos-identity-copy|' + String(roomKey).toLowerCase()), iterations: 200000 }, base, 512));
    return {
      mac: await subtle().importKey('raw', bits.subarray(0, 32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
      box: await subtle().importKey('raw', bits.subarray(32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']),
    };
  }
  const proofOf = async (keys, what, sid, from, to) => b64(new Uint8Array(await subtle().sign('HMAC', keys.mac, enc([what, sid, from, to].join('|')))));
  const proofOk = async (keys, p, what, sid, from, to) => { try { return typeof p === 'string' && p.length < 100 && await subtle().verify('HMAC', keys.mac, unb64(p), enc([what, sid, from, to].join('|'))); } catch (e) { return false; } };
  async function boxSeal(keys, what, sid, obj) {
    const iv = rand(12), ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc(what + '|' + sid) }, keys.box, enc(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64(out);
  }
  async function boxOpen(keys, what, sid, text) {
    const u = unb64(text);
    return JSON.parse(dec(new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: enc(what + '|' + sid) }, keys.box, u.subarray(12)))));
  }
  // What one device hands a device with none (or another of its own): the records, and the seal.
  function bundle() { const d = doc(); const sh = shadow(); return Object.assign(d, { mk: sh.mk, slots: sh.slots }); }

  // copier(host) -> one meeting's copy part. host: { room(), v(), myId(), owner(), send(pid, frame), peers() (pages I can
  // reach now), now() }. The frames ride the meeting's My Room channel ({k:'mr', op:'id…'}), authenticated and end-to-end
  // encrypted like every My Room frame.
  //   getter -> giver   {op:'idask', sid, p}                "I know the code" (p: a proof bound to both pages)
  //   giver  -> getter  {op:'idok', sid, n, w, p}           "so do I": this device's name, and w: which identity this is, as a
  //                                                          mark only a device holding the same one can check. Nothing is used up yet.
  //   getter -> giver   {op:'idgo', sid, n, p}              its person said yes: copy now (n: the getter's name)
  //   giver  -> getter  {op:'idpart', sid, x, i, of, d}     one share of the sealed copy (x: which sending)
  //   getter -> giver   {op:'iddone', sid}                  it is on this device; the giver answers with the same word
  //   giver  -> getter  {op:'idno', sid}                    this code is not good here (wrong, used or run out)
  // ONE WAY: the getter never sends a record, and the giver never takes one.
  function copier(host) {
    const listeners = [];
    const emit = (ev) => { for (const f of listeners.slice()) { try { f(ev); } catch (e) {} } };
    const rk = () => String(host.room() + '.' + host.v()).toLowerCase();
    let give = null;   // { code, keys, at, tries, sid?, pid?, state: 'shown' | 'copying' }
    let get = null;    // { keys, sid, at, n, state: 'asking' | 'found' | 'copying' | 'done', pid?, name?, back? }
    let pt = null;             // the copy arriving: { x, of, got: [], n }
    let lastDone = null;       // { sid, pid }: the copy that finished here (its other page may not have heard yet)
    async function offer() {
      if (rcNo()) throw rcFail();
      if (!host.owner()) throw fail('Open your personal room on this device first.', 'not-owner');
      if (!shadow()) begin();
      const code = newCode();
      give = { code, keys: await codeKeys(code, rk()), at: host.now(), tries: 0, state: 'shown' };
      emit({ type: 'give', state: 'shown', code });
      return code;
    }
    function stop() { if (give) { give = null; emit({ type: 'give', state: 'off' }); } if (get && get.state !== 'done') { get = null; pt = null; emit({ type: 'get', state: 'off' }); } }
    async function ask(code) {
      if (rcNo()) throw rcFail();
      const c = tidyCode(code); if (c.length !== CODE_LEN) throw fail('The code has ' + CODE_LEN + ' letters and digits.', 'short');
      get = { keys: await codeKeys(c, rk()), sid: hex(rand(8)), at: host.now(), state: 'asking', n: 0 }; pt = null;
      emit({ type: 'get', state: 'asking' });
      tick();
    }
    // go(): the person at this device said yes to the device that answered (state 'found'). Only now is a copy asked for.
    function go() { if (rcNo()) throw rcFail(); if (!get || get.state !== 'found') return false; get.state = 'copying'; get.n = 0; emit({ type: 'get', state: 'copying' }); sayGo(); return true; }
    // Which identity this device is, as only another device of the same one can work out (kin's own rule: id and master key).
    const markOf = (keys, sid, from, to) => { const sh = shadow(); return sh ? proofOf(keys, ['who', sh.id, sh.mk].join('|'), sid, from, to) : Promise.resolve(''); };
    async function sendCopy(pid, keys, sid) {
      if (rcNo()) return;   // no identity copy is handed out during a Remote Control session, even on a code made before it
      const text = await boxSeal(keys, 'give', sid, bundle());
      const of = Math.ceil(text.length / CHUNK), x = hex(rand(4));   // x: this sending (a copy said again is sealed again)
      for (let i = 0; i < of; i++) host.send(pid, { op: 'idpart', sid, x, i, of, d: text.slice(i * CHUNK, (i + 1) * CHUNK) });
    }
    function tick() {
      const now = host.now(), life = T().IDENTITY_CODE_MS || 0;
      if (give && give.state === 'shown' && now - give.at > life) { give = null; emit({ type: 'give', state: 'expired' }); }
      if (!get) return;
      if (get.state === 'asking' || get.state === 'found') {
        if (now - get.at > life) { get = null; emit({ type: 'get', state: 'expired' }); return; }
        if (get.state === 'asking') for (const pid of host.peers()) askOne(pid);
        return;
      }
      // A channel to a door can close in the middle (a held page's channel is short-lived): every third tick the step
      // that is waiting is said again. Each step is safe to repeat.
      if (++get.n % 3) return;
      // Twice the code's life: a copy under way gets that long to finish.
      if (now - get.at > life + life) { if (get.state === 'copying') { get = null; pt = null; emit({ type: 'get', state: 'expired' }); } else get = null; return; }
      if (get.state === 'copying') sayGo();
      else if (get.back) host.send(get.pid, { op: 'iddone', sid: get.sid });
    }
    function askOne(pid) {
      if (!get || pid === host.myId()) return;
      const g = get;
      proofOf(g.keys, 'ask', g.sid, host.myId(), pid).then((p) => { if (get === g && g.state === 'asking') host.send(pid, { op: 'idask', sid: g.sid, p }); }, () => {});
    }
    function sayGo() {
      const g = get, n = deviceName();
      proofOf(g.keys, 'go|' + n, g.sid, host.myId(), g.pid).then((p) => { if (get === g && g.state === 'copying') host.send(g.pid, { op: 'idgo', sid: g.sid, n, p }); }, () => {});
    }
    // A door holds this page: its channel is open right now, so the ask goes at once.
    function onHeld(pid) { if (get && get.state === 'asking') askOne(pid); }
    async function onMsg(pid, m) {
      if (!m || typeof m.op !== 'string' || typeof m.sid !== 'string' || m.sid.length > 32) return;
      const me = host.myId();
      if (m.op === 'idask' || m.op === 'idgo') {
        if (!host.owner()) return;
        const go = m.op === 'idgo', n = go ? String(m.n || '').slice(0, NAME_MAX()) : '';
        const good = (g) => (go ? proofOk(g.keys, m.p, 'go|' + String(m.n || ''), m.sid, pid, me) : proofOk(g.keys, m.p, 'ask', m.sid, pid, me));
        if (!give) { host.send(pid, { op: 'idno', sid: m.sid }); return; }   // this room's owner shows no code now
        if (give.state !== 'shown') {
          // The same page asking again for the copy under way (its channel closed in the middle): the copy is sent again.
          if (go && give.sid === m.sid && give.pid === pid) { const g = give; if (await good(g)) await sendCopy(pid, g.keys, m.sid); }
          else host.send(pid, { op: 'idno', sid: m.sid });
          return;
        }
        const g = give;
        if (!(await good(g))) {
          if (give !== g || g.state !== 'shown') return;
          g.tries++; host.send(pid, { op: 'idno', sid: m.sid });
          if (g.tries >= 5) { give = null; emit({ type: 'give', state: 'spent' }); }   // a code is not guessed at
          return;
        }
        if (give !== g || g.state !== 'shown') return;
        if (!go) {   // who answers, and nothing more: the code is good until a person over there says yes
          const name = deviceName(), w = await markOf(g.keys, m.sid, me, pid);
          host.send(pid, { op: 'idok', sid: m.sid, n: name, w, p: await proofOf(g.keys, 'ok|' + name + '|' + w, m.sid, me, pid) });
          return;
        }
        g.state = 'copying'; g.sid = m.sid; g.pid = pid; g.name = n;
        emit({ type: 'give', state: 'copying', name: g.name });
        await sendCopy(pid, g.keys, m.sid);
        return;
      }
      if (m.op === 'idok') {
        const g = get;
        if (!g || g.state !== 'asking' || m.sid !== g.sid || typeof m.n !== 'string' || typeof m.w !== 'string' || m.n.length > 200 || m.w.length > 100) return;
        if (!(await proofOk(g.keys, m.p, 'ok|' + m.n + '|' + m.w, m.sid, pid, me))) return;
        const same = !!m.w && m.w === await markOf(g.keys, g.sid, pid, me);
        if (get !== g || g.state !== 'asking') return;
        const name = m.n.slice(0, NAME_MAX());
        // take()'s own rule, said before anything is asked for: this device has an identity, and it is not that one.
        if (!same && (exists() || worth())) { get = null; emit({ type: 'get', state: 'other', name }); return; }
        g.state = 'found'; g.pid = pid; g.name = name; emit({ type: 'get', state: 'found', name, same });
        return;
      }
      // Only a page that holds the room answers at all: its no is the answer (the person checks the code and types it again).
      if (m.op === 'idno') { if (get && m.sid === get.sid && (get.state === 'asking' || (pid === get.pid && (get.state === 'found' || get.state === 'copying')))) { get = null; pt = null; emit({ type: 'get', state: 'no' }); } return; }
      if (m.op === 'idpart') {
        const g = get;
        if (!g || g.state !== 'copying' || g.sid !== m.sid || g.pid !== pid) return;
        if (typeof m.d !== 'string' || !(m.of >= 1 && m.of <= Math.ceil(MAX_COPY / CHUNK)) || !(m.i >= 0 && m.i < m.of) || m.d.length > CHUNK) return;
        if (!pt || pt.of !== m.of || pt.x !== m.x) pt = { of: m.of, x: m.x, got: [], n: 0 };
        if (pt.got[m.i] == null) { pt.got[m.i] = m.d; pt.n++; }
        if (pt.n < pt.of) return;
        const text = pt.got.join(''); pt = null;
        let theirs; try { theirs = await boxOpen(g.keys, 'give', m.sid, text); } catch (e) { return; }
        if (get !== g || g.state !== 'copying') return;   // stopped, or taken from another sending, while this one opened
        let r; try { r = take(theirs, { copy: true }); } catch (e) { get = null; emit({ type: 'get', state: e && e.code === 'other-identity' ? 'other' : 'failed', name: g.name }); return; }
        g.state = 'done'; g.back = true; g.n = 0;   // the word that it arrived is said again until the giver says it too
        host.send(pid, { op: 'iddone', sid: m.sid });
        emit({ type: 'get', state: 'done', counts: r.counts, news: r.news.length });
        return;
      }
      if (m.op === 'iddone') {
        if (give && give.state === 'copying' && give.sid === m.sid && give.pid === pid) {
          const name = give.name; give = null; lastDone = { sid: m.sid, pid };
          host.send(pid, { op: 'iddone', sid: m.sid });
          emit({ type: 'give', state: 'done', name, counts: counts() });
        } else if (lastDone && lastDone.sid === m.sid && lastDone.pid === pid) host.send(pid, { op: 'iddone', sid: m.sid });
        else if (get && get.state === 'done' && m.sid === get.sid && pid === get.pid) get.back = false;
      }
    }
    return { on: (f) => { listeners.push(f); return () => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; }, offer, ask, go, stop, tick, onMsg, onHeld, state: () => ({ give: give ? { state: give.state, code: give.code, name: give.name || '' } : null, get: get ? { state: get.state, back: !!get.back, name: get.name || '' } : null }) };
  }

  // Files saved encrypted on this device (js/gifos-atrest.js): the identity's master key gives a device key and a
  // signing key, so a sealed recording opens on every device that holds this identity. The keys are made here, from
  // the master key, and only the derived keys are handed over.
  // The keys of identities this device (or another of mine) was before come along as atrest/<id> records.
  let atRestMemo = { of: null, p: null };
  function atRestKeys() {
    const sh = shadow(), A = GifOS.atRest;
    if (!sh || !A) return Promise.resolve(null);
    const old = Object.keys(sh.keep || {}).filter((rid) => classOf(rid) === 'atrest' && sh.keep[rid].v && /^[A-Za-z0-9+/]{64}$/.test(sh.keep[rid].v.k || '')).map((rid) => sh.keep[rid].v.k).sort();
    const of = [sh.id, sh.mk].concat(old).join('|');
    if (atRestMemo.of !== of) {
      const mk = sh.mk, id = sh.id;
      atRestMemo = { of, p: (async () => {
        const seed = unb64(mk);
        const dk = await A.deviceKey(seed, 'identity\x00' + id);
        const k = await GifOS.ed.keysFromSeed(await A.signSeed(seed, 'identity\x00' + id));
        return { keys: [dk].concat(await Promise.all(old.map((x) => A.keyOfBits(unb64(x))))), signer: { pub: k.pubRaw, sign: (m) => GifOS.ed.sign(k.priv, m), by: 'identity', rank: 1 }, recovery: [] };
      })().catch(() => null) };
    }
    return atRestMemo.p;
  }
  (GifOS.atRestSources = GifOS.atRestSources || []).push(atRestKeys);

  GifOS.identity = {
    SHADOW, DOC_PATH, CLEAR_PATH, CODE_LEN,
    useStore, collect, put, canon, mergeRecs,
    dropHostPw,
    FOLLOW: Object.keys(FOLLOW), DEVICE_ONLY: DEVICE_ONLY.slice(), follows: (k) => !!FOLLOW[k],
    exists, worth, begin, scan, doc, take, peek, kin, canBecome, openedBy, about, become, counts, status,
    syncState, syncSet, syncView, SYNC_RID,
    slots, addPassphrase, addPasskey, removeSlot,
    pack, look, open, sync, fileBytes, FILE_ID, FILE_NAME, MANIFEST,
    noteSaved, noteLater, nudge, keptSeen,
    newCode, tidyCode, showCode, codeKeys, copier, deviceName, bundle,
  };
  finish();   // a change this browser was in the middle of when its page stopped
  dropHostPw();   // the one-time cleanup: runs on every page that loads the identity (Home, meet, cast)
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.identity;
})(typeof window !== 'undefined' ? window : globalThis);
