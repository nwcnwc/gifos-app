/*
 * meet-myroom.js — My Room: your permanent hosted room, the cards that let a person ring it, and the Contacts this
 * device holds. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE CONCEPT: a ring is a knock with a card. There is no call object and no call server: a call is two people in a
 * hosted room. This file is the logic only (no page element): the meeting core builds one per meeting with make(host)
 * and passes it the room's frames; the meeting view (js/core/view/myroom.js) paints what it says.
 *
 *   My Room   an ordinary hosted room (name + verifier). The device mints a random host secret K; the verifier is the
 *             existing one of the Ed25519 key K seeds (gifos-net edKeysFromSeedHex). K is stored where every hosted
 *             room's is (gifos_vadm_<room>.<v>); gifos_myroom names which hosted room is My Room.
 *   card      the right to ring one room, one per person. It is {sp, sig, pub, seed}: sp (signed by the room's host key)
 *             names the room, the card's id, its own public key (cpub), its expiry and the owner's label for the holder,
 *             sealed so only a device holding K can read it. seed is the card's own private key: the holder proves
 *             each ring with it, bound to its own peer id and the time, so a page that sees a ring cannot replay it.
 *             A link that carries no card never rings (room links stay what they are).
 *   Contacts  the cards this device holds (gifos_contacts), on the device only. Call = open the room; this page finds
 *             the card for the room it is in.
 *
 * The frames ({k:'mr', op}) ride the meeting's authenticated data channels, end-to-end encrypted:
 *   holder -> host   {op:'card', c, p, n}  "I hold this card" (c: sp/sig/pub, p: the bound proof, n: my name). Shown
 *                    to a door that holds me (the waiting room) and to each seat that proved the host key, again each tick
 *                    until that page answers (signed); the proof names this page's call, so the host's page tells a repeat
 *                    from a new call. It decides what the card means: a ring while it stands by, else 'here'; a
 *                    renewal while together.
 *   host -> holder   {op:'card', c, s?, from}  a card: with s (a seed) a new card to keep, without one a renewal of a
 *                    card the holder has (same id, later expiry).
 *   host -> holder   {op:'ringing' | 'dec' | 'missed' | 'here', w}  signed by the host key (admSigned), so no guest can fake
 *                    the owner's answer. Answer is no frame: the host admits the caller and goes live.
 *   host -> holder   {op:'stop', w}  another of the owner's devices took the call.
 *
 * PRIVATE ROOMS ("Private room with <people>", docs/myroom.md): a hosted room whose host secret K every member holds.
 * Membership is the members' My Room keys, not K: a private room's record (gifos_private) lists the other members'
 * My Room public keys, its name is 'p-' + SHA-256('gifos-private|' K '|' sorted member keys) (so K alone does not give
 * the address), its waiting room is always on, and a seat is let in only when its page signs a fresh key word with a
 * member key (that key word IS the Admit). Each page asks every other seat for one; a seat that cannot prove a member
 * key within MYROOM_PROVE_MS is a stranger and this page leaves. The mic opens (the person's own Join/Answer tap) only
 * once everyone here has proved. K is never shown: it travels only over a live channel to a page that just proved its key.
 *   asker -> peer    {op:'pask', to, pk, pp, w, n}  "come to our private room" (pp: both My Room keys, w: my key word for it)
 *   peer -> asker    {op:'pgo', to}                  Join: both go
 *   caller -> owner  {op:'gkey', to, pk, pp}          a group's K, only after the owner's signed 'acc' for a ring naming it
 *
 * OUR PRIVATE ROOM (docs/myroom.md, "One concept for rooms"). Swapping cards always makes our room of two (the set
 * {me, them}). My member key in it is a key made for that room alone (`me` in its record), so two contacts' records share
 * nothing they could link. The swap also carries each side's bell tower (bt). Sharing my personal room's card is a
 * separate choice: a personal-room card bound to the contact's member key.
 *   giver -> peer    {op:'sask', sid, pa, n}             "swap cards with me" (pa: my member key for the room to be)
 *   peer -> giver    {op:'sack', sid, w}                 a key word from a fresh member key of its own (kept only if saved)
 *   giver -> peer    {op:'sroom', sid, to, pk, pp, w, n, bt, c?, go?, ad?}  our room (K, both member keys, my key word, my bell
 *                                                        tower; ad: the room we are in is adopted, not minted);
 *                                                        c: my personal-room card bound to its member key, if I share it
 *   peer -> giver    {op:'sdone', sid, bt} | {op:'sno', sid}  saved (both keep the room, bt: my bell tower) or not
 * A DEAD NUMBER: a private room's door says nothing to a knocker until it proves a member key. A member shows its key
 * word first ({op:'key', w}) to every page it reaches while it knocks.
 *
 * THE BELLMAN (docs/myroom.md): my personal room is my bell tower and nobody meets in it. One bellman per person stands
 * by there (js/ring-standby.js: a hidden host session; my personal room's own page is a visible one). Every call is in
 * the room for its set of people (roomFor). A caller rings from a short-lived hidden ring session at the callee's bell
 * tower:
 *   caller -> bellman {op:'bring', h, w, n}  h: a blinded id of our room of two (call id + room, never the address); w: a
 *                     key word signed by my member key there for this bell tower, carrying c (the call), h, and to/pv
 *                     when the call is in another room (a group). The bellman rings "Paul ✓"; Answer signs 'acc' and
 *                     goes to that room; it never lets anyone into the personal room.
 *   bellman -> caller {op:'acc', w}  for a card holder who is no contact (a bearer card): w also names go (a fresh room
 *                     made for this call) and tk (a one-time ticket); the caller goes there and shows {op:'tk', tk};
 *                     the page that made the room lets it in through that room's waiting room.
 *   member <-> member {op:'bt', room, v}  my bell tower's address, to a proved member of our room of two (contacts from
 *                     before the swap carried it).
 *
 * A CALENDAR NOTE (an invitation, a reply, a cancellation) rides the same private room, and nothing else: {op:'cal',
 * id, kind, ics} from a seat that has proved a member key, answered {op:'calok', id}. A stranger gets no answer.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const KEY = { mine: 'gifos_myroom', contacts: 'gifos_contacts', missed: 'gifos_myroom_missed', issued: 'gifos_myroom_cards', revoked: 'gifos_myroom_revoked', stay: 'gifos_myroom_stay', priv: 'gifos_private', person: 'gifos_person_name' };
  const MAX_TOKEN = 2048;
  const CAL_ICS_MAX = 65536;   // one calendar note, no bigger (a flood bound, before it is kept)
  const VER_RE = /^[a-f0-9]{16,64}$/;
  // THE ROOM-NAME RULE is js/core/link.js (GifOS.link.roomName / splitKey); nothing here restates it. RKX reads a room key
  // "<name>.<verifier>" like the old pattern did ([text, name, verifier]), RKO the same with the verifier optional.
  const LKX = () => GifOS.link || root.GifOSLink;
  const NAME_MAX = () => (GifOS.link || root.GifOSLink || (typeof require === 'function' ? require('./core/link.js') : null)).NAME_MAX;   // THE ONE SCREEN-NAME CAP (js/core/link.js)
  const RKO = { exec: (s) => { const L = LKX(), k = L && L.splitKey(String(s)); return k && k.room && L.roomName(k.room) === k.room ? [String(s), k.room, k.v || ''] : null; }, test(s) { return !!this.exec(s); } };
  const RKX = { exec: (s) => { const m = RKO.exec(s); return m && m[2] ? m : null; }, test(s) { return !!this.exec(s); } };
  const ROOM_RE = { test: (r) => { const L = LKX(); return !!L && typeof r === 'string' && r !== '' && L.roomName(r) === r; } }, TO_RE = RKO;
  const T = () => GifOS.timings || {};

  // ---- small helpers ----------------------------------------------------------------------------------------------
  // THE STORE: everything My Room keeps on this device (My Room, Contacts, private rooms and their keys, the lists) goes
  // through these calls only, so another keeper (a sealed identity file) can take over with useStore({getItem, setItem,
  // removeItem, length, key(i)}) without touching the rest. The default is the browser's own storage.
  let keeper = null;
  const store = () => { if (keeper) return keeper; try { return root.localStorage || null; } catch (e) { return null; } };
  function useStore(k) { keeper = k && typeof k.getItem === 'function' && typeof k.setItem === 'function' && typeof k.removeItem === 'function' ? k : null; return !!keeper; }
  function readJson(k, dflt) { try { const s = store(); const v = s ? JSON.parse(s.getItem(k) || 'null') : null; return v == null ? dflt : v; } catch (e) { return dflt; } }
  function writeJson(k, v) { try { const s = store(); if (s) s.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // MY NAME, AS MY CONTACTS SEE IT (docs/myroom.md "Your name"): one name for the person, kept in the identity (a setting
  // about me, gifos-identity.js FOLLOW: the same on every device that holds Me & My Contacts), apart from each device's
  // screen name in meetings (gifos_name: "Ada laptop"). Invites, cards, swap asks and the Doorbell note carry it; with none
  // set they carry the screen name, as before. personName() -> '' when not set; setPersonName(n) -> the name kept ('' clears).
  function personName() { try { const s = store(); return s ? String(s.getItem(KEY.person) || '').trim().slice(0, NAME_MAX()) : ''; } catch (e) { return ''; } }
  function setPersonName(name) {
    const n = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX());
    try { const s = store(); if (s) { if (n) s.setItem(KEY.person, n); else s.removeItem(KEY.person); } } catch (e) {}
    return n;
  }
  const net = () => GifOS.net;
  const enc = (s) => new TextEncoder().encode(s);
  const hex = (u) => Array.from(u).map((b) => b.toString(16).padStart(2, '0')).join('');
  const randHex = (n) => { const u = new Uint8Array(n); root.crypto.getRandomValues(u); return hex(u); };
  function b64u(str) { const u = enc(str); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(t) { const s = root.atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new TextDecoder().decode(u); }
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return root.btoa(s); };
  const unb64 = (t) => { const s = root.atob(t); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const roomKey = (room, v) => (room && v ? room + '.' + String(v).toLowerCase() : '');
  const hostSecret = (room, v) => { try { const s = store(); return s ? s.getItem('gifos_vadm_' + roomKey(room, v)) || '' : ''; } catch (e) { return ''; } };

  // ---- the sealed label: AES-GCM under a key only K's holders can make, a fresh IV per label -----------------------
  async function labelKey(K) {
    const raw = await root.crypto.subtle.digest('SHA-256', enc('gifos-card-label|' + K));
    return root.crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  // iv: a card's own nonce (12 bytes derived from its unique id, so the short link need not carry it), else a random one.
  async function sealLabel(K, label, iv) {
    if (!iv) { iv = new Uint8Array(12); root.crypto.getRandomValues(iv); }
    const ct = new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await labelKey(K), enc(String(label || '').slice(0, 40))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return b64(out);
  }
  async function openLabel(K, lab) {
    try {
      const u = unb64(lab);
      const pt = await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await labelKey(K), u.slice(12));
      return new TextDecoder().decode(pt);
    } catch (e) { return ''; }
  }

  // ---- cards --------------------------------------------------------------------------------------------------------
  // mint(K, room, v, label, opts) -> { token, id, exp }. opts.renew = an old card's {id, cpub, lab}: same id and key,
  // a later expiry (the holder keeps its seed). The token is what Contacts and the frames carry: base64url of
  // [sp, sig, pub, seed]; a renewal's token has no seed. A fresh bearer card also has `short`: the same signed card
  // spelled for a link (shortToken below), the one a link carries.
  // mintFor(room, v, label, opts): the same, with the host secret this device keeps for that hosted room. The page's cards
  // screen asks for a card by room; the host secret never leaves this file.
  async function mintFor(room, v, label, opts) {
    const K = hostSecret(room, v);
    if (!K) throw new Error('no host secret for this room on this device');
    return mint(K, room, v, label, opts);
  }
  async function mint(K, room, v, label, opts) {
    opts = opts || {};
    const N = net(), now = opts.now || Date.now();
    const hk = await N.edKeysFromSeedHex(K);
    if (hk.verifier !== String(v).toLowerCase()) throw new Error('not this room\'s host key');
    // cpub is who may ring with the card. Bound (opts.bind: the holder's own room key, given while together): only that
    // room's key proves a ring, so a forwarded card rings nobody. Bearer: the card's own key, whose seed travels with it.
    let seed = '', cpub = '', id = '', lab = '', b = 0, s16 = null, iat = now;
    if (opts.renew) { id = opts.renew.id; cpub = opts.renew.cpub; lab = opts.renew.lab; b = opts.renew.b ? 1 : 0; }
    else if (opts.bind) { id = randHex(8); lab = await sealLabel(K, label); }
    else {
      // A fresh bearer card (the kind a link carries): everything but the 16 random bytes s16 is derived from them (its
      // seed, key, id and label nonce), and its times are whole seconds, so the short spelling rebuilds sp byte for byte.
      s16 = new Uint8Array(16); root.crypto.getRandomValues(s16);
      const d = await shortParts(s16); seed = d.seed; id = d.id;
      lab = String(label || '') ? await sealLabel(K, label, d.iv) : '';
      iat = Math.floor(now / 1000) * 1000;
    }
    if (opts.bind) { cpub = opts.bind; b = 1; }
    else if (!cpub) cpub = (await N.edKeysFromSeedHex(seed)).pubB64;
    const exp = iat + (T().MYROOM_CARD_LIFE_MS || 0);
    // inv: an invite (js/rooms.js "Invite someone"): opening it connects us (the swap, once the owner accepts); n: the
    // giver's own name, shown to the person who opens it (well-formed text: it is signed, and the link spells it UTF-8).
    const sp = cardSp(roomKey(room, v), id, cpub, iat, exp, lab, b, opts.inv ? wellFormed(String(opts.n || '').slice(0, NAME_MAX())) : null);
    const sig = await N.edSign(hk.priv, sp);
    const token = b64u(JSON.stringify(seed ? [sp, sig, hk.pubB64, seed] : [sp, sig, hk.pubB64]));
    const r = { token, id, exp, iat, cpub, lab, b, c: { sp, sig, pub: hk.pubB64 } };
    if (s16) r.short = shortToken(s16, sp, sig, hk.pubB64, room);
    return r;
  }
  // THE ONE SIGNED CARD STATEMENT: mint and the short spelling's reader build it here, so the bytes are the same.
  const cardSp = (rk, id, cpub, iat, exp, lab, b, n) => JSON.stringify(Object.assign({ act: 'card', room: rk, id, cpub, iat, exp, lab }, b ? { b: 1 } : {}, n != null ? { inv: 1, n } : {}));
  const wellFormed = (t) => new TextDecoder().decode(enc(t));   // a lone surrogate (a name cut mid-pair) becomes U+FFFD
  // What a fresh bearer card derives from its 16 random bytes: its private seed (64 hex), id (16 hex), label nonce (12 bytes).
  async function shortParts(s16) {
    const h = async (tag) => new Uint8Array(await root.crypto.subtle.digest('SHA-256', Uint8Array.from([...enc('gifos-card-' + tag + '|'), ...s16])));
    return { seed: hex(await h('seed')), id: hex((await h('id')).slice(0, 8)), iv: (await h('iv')).slice(0, 12) };
  }

  // ---- THE SHORT SPELLING of a card (what a link carries; L6) -------------------------------------------------------
  // The same signed card as the token, packed: no field the reader can rebuild is carried. The room and verifier are the
  // link's own (room=..&v=..); cpub, id, the seed and the label's nonce come from s16; n is left out when it is the room's
  // name. The reader rebuilds sp exactly (cardSp) and checks the same Ed25519 signature by the same host key, so a
  // tampered, cut or misplaced short card fails exactly as a tampered token does. Bytes (base64url):
  //   [0] 0x10 | 1 inv | 2 n-is-the-room   [1..16] s16   [17..20] iat s   [21..24] exp s   (big-endian)
  //   [25..56] host pub   [57..120] sig   [121] label length L   [122..] the sealed label without its nonce, then n (UTF-8)
  // A token in the old spelling (base64url JSON, "WyJ...") is read as it always was: issued links keep working.
  const SHORT_V = 0x10, SHORT_MIN = 122;
  function shortToken(s16, sp, sig, pub, room) {
    const o = JSON.parse(sp), n = o.inv ? String(o.n || '') : '';
    const nRoom = !!o.inv && n === String(room);
    const lab = o.lab ? unb64(o.lab).slice(12) : new Uint8Array(0), nb = o.inv && !nRoom ? enc(n) : new Uint8Array(0);
    if (lab.length > 255) throw new Error('label too long');
    const u = new Uint8Array(SHORT_MIN + lab.length + nb.length), dv = new DataView(u.buffer);
    u[0] = SHORT_V | (o.inv ? 1 : 0) | (nRoom ? 2 : 0); u.set(s16, 1);
    dv.setUint32(17, o.iat / 1000); dv.setUint32(21, o.exp / 1000);
    u.set(unb64(pub), 25); u.set(unb64(sig), 57); u[121] = lab.length; u.set(lab, 122); u.set(nb, 122 + lab.length);
    let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  const isShort = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]+$/.test(t) && t.charAt(0) === 'E';   // 0x10..0x13 spell "E"
  // expandShort(token, room, v) -> the card's token in the one stored spelling ([sp, sig, pub, seed]); a token in that
  // spelling comes back as it is; a short one that does not parse is ''. Its signature is checked later, by check(), as any.
  async function expandShort(token, room, v) {
    if (!isShort(token)) return token;
    try {
      if (token.length > MAX_TOKEN) return '';
      const u = unb64(token.replace(/-/g, '+').replace(/_/g, '/')), dv = new DataView(u.buffer);
      if (u.length < SHORT_MIN || (u[0] & 0xfc) !== SHORT_V || !ROOM_RE.test(room) || !VER_RE.test(String(v || ''))) return '';
      const inv = !!(u[0] & 1), nRoom = !!(u[0] & 2), L = u[121];
      if (u.length < SHORT_MIN + L || (L && L < 16) || (!inv && (nRoom || u.length !== SHORT_MIN + L))) return '';
      const s16 = u.slice(1, 17), d = await shortParts(s16);
      const iat = dv.getUint32(17) * 1000, exp = dv.getUint32(21) * 1000;
      const pub = b64(u.slice(25, 57)), sig = b64(u.slice(57, 121));
      const lab = L ? (() => { const x = new Uint8Array(12 + L); x.set(d.iv); x.set(u.slice(122, 122 + L), 12); return b64(x); })() : '';
      let n = null;
      if (inv) { n = nRoom ? String(room) : new TextDecoder('utf-8', { fatal: true }).decode(u.slice(122 + L)); if (nRoom && u.length !== SHORT_MIN + L) return ''; }
      const cpub = (await net().edKeysFromSeedHex(d.seed)).pubB64;
      const sp = cardSp(roomKey(room, v), d.id, cpub, iat, exp, lab, 0, n);
      return b64u(JSON.stringify([sp, sig, pub, d.seed]));
    } catch (e) { return ''; }
  }
  function parseToken(token) {
    if (typeof token !== 'string' || !token || token.length > MAX_TOKEN) return null;
    try { const a = JSON.parse(unb64u(token)); if (!Array.isArray(a) || a.length < 3) return null; return { c: { sp: a[0], sig: a[1], pub: a[2] }, seed: typeof a[3] === 'string' ? a[3] : '' }; } catch (e) { return null; }
  }
  // check(c, room, v) -> the card's fields when the room's host key signed it for this room and it has not run out.
  async function check(c, room, v, now) {
    if (!c || typeof c.sp !== 'string' || c.sp.length > MAX_TOKEN || typeof c.sig !== 'string' || typeof c.pub !== 'string') return null;
    if (!(await net().edProven(v, c.pub, c.sig, c.sp))) return null;
    let o; try { o = JSON.parse(c.sp); } catch (e) { return null; }
    if (!o || o.act !== 'card' || o.room !== roomKey(room, v) || typeof o.id !== 'string' || typeof o.cpub !== 'string') return null;
    if (!(+o.exp > (now || Date.now()))) return null;
    return o;
  }
  // The holder's proof for one ring: the card key signs who I am (my peer id), the room and the time.
  // to: an invitation (the meeting to come to, "<room>" or "<room>.<verifier>"), signed with the ring, so a note taken
  // from one ring cannot be put on another.
  // pv: the room named is a private room (the owner's page waits for its key, gkey, after a signed accept).
  async function prove(seed, room, v, myId, now, callId, cardId, to, pv) {
    const k = await net().edKeysFromSeedHex(seed);
    const sp = JSON.stringify(Object.assign({ act: 'ring', room: roomKey(room, v), card: String(cardId || ''), from: String(myId), ts: now || Date.now(), call: String(callId || '') }, to ? { to: String(to) } : {}, to && pv ? { pv: 1 } : {}));
    return { sp, sig: await net().edSign(k.priv, sp) };
  }
  async function proofOk(card, p, room, v, from, now) {
    if (!p || typeof p.sp !== 'string' || p.sp.length > 512 || typeof p.sig !== 'string') return false;
    if (!(await net().edVerify(card.cpub, p.sig, p.sp))) return false;
    let o; try { o = JSON.parse(p.sp); } catch (e) { return false; }
    return !!o && o.act === 'ring' && o.room === roomKey(room, v) && o.card === card.id && o.from === String(from) && Math.abs((now || Date.now()) - (+o.ts || 0)) <= (T().MYROOM_PROOF_WINDOW_MS || 0);
  }

  // ---- My Room ------------------------------------------------------------------------------------------------------
  function mine() { const m = readJson(KEY.mine, null); return m && ROOM_RE.test(m.room || '') && VER_RE.test(m.v || '') && hostSecret(m.room, m.v) ? { room: m.room, v: m.v } : null; }
  function isMine(room, v) { const m = mine(); return !!m && m.room === room && m.v === String(v || '').toLowerCase(); }
  // create(name) -> {room, v}: a fresh hosted room with a random host secret (nothing to type or remember).
  async function create(name) {
    // the name as typed (NFC, trimmed): My Room keeps its name as the person wrote it, no lower-casing, no hyphens
    const room = LKX().roomName(String(name || ''));
    if (!room) throw new Error('Pick a name (1 to 64 characters, no / or &).');
    const K = randHex(32);
    const v = (await net().edKeysFromSeedHex(K)).verifier;
    try { store().setItem('gifos_vadm_' + roomKey(room, v), K); } catch (e) { throw new Error('This browser could not keep the room.'); }
    writeJson(KEY.mine, { room, v, at: Date.now() });
    return { room, v };
  }
  // createHosted(room) -> {room, v}: a fresh hosted room for a meeting (a random host secret kept on this device), which
  // is NOT My Room: nothing here names it as the personal room.
  async function createHosted(room) {
    if (!ROOM_RE.test(room || '')) throw new Error('Pick a name (1 to 64 characters, no / or &).');
    const K = randHex(32);
    const v = (await net().edKeysFromSeedHex(K)).verifier;
    try { store().setItem('gifos_vadm_' + roomKey(room, v), K); } catch (e) { throw new Error('This browser could not keep the room.'); }
    return { room, v };
  }
  // adopt(room, v): one of this device's hosted rooms (it holds the host key) becomes My Room.
  function adopt(room, v) {
    v = String(v || '').toLowerCase();
    if (!ROOM_RE.test(room) || !VER_RE.test(v) || !hostSecret(room, v)) return false;
    writeJson(KEY.mine, { room, v, at: Date.now() });
    return true;
  }
  // The hosted rooms this device holds the host key for (what adopt can pick from).
  function hosted() {
    const out = [], s = store(); if (!s) return out;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i), m = /^gifos_vadm_/.test(k || '') ? RKX.exec(k.slice(11)) : null;
      if (m) out.push({ room: m[1], v: m[2].toLowerCase() });
    }
    return out;
  }
  // My Room's own key: what a bound card names, and what proves a ring with it. { seed (K), pub } or null.
  async function myKey() {
    const m = mine(); if (!m) return null;
    const K = hostSecret(m.room, m.v); if (!K) return null;
    const k = await net().edKeysFromSeedHex(K).catch(() => null);
    return k ? { seed: K, pub: k.pubB64, room: m.room, v: m.v } : null;
  }
  // A statement by my room key that I am this peer, here, now (given while together; the owner binds a card to it).
  async function keyWord(ownerRoom, ownerV, myId, now) {
    const k = await myKey(); if (!k) return null;
    const sp = JSON.stringify({ act: 'key', room: roomKey(ownerRoom, ownerV), from: String(myId), ts: now || Date.now() });
    return { pub: k.pub, sp, sig: await net().edSign((await net().edKeysFromSeedHex(k.seed)).priv, sp) };
  }
  async function keyWordOk(w, room, v, from, now) {
    if (!w || typeof w.pub !== 'string' || typeof w.sp !== 'string' || w.sp.length > 512 || typeof w.sig !== 'string') return false;
    if (!(await net().edVerify(w.pub, w.sig, w.sp))) return false;
    let o; try { o = JSON.parse(w.sp); } catch (e) { return false; }
    return !!o && o.act === 'key' && o.room === roomKey(room, v) && o.from === String(from) && Math.abs((now || Date.now()) - (+o.ts || 0)) <= (T().MYROOM_PROOF_WINDOW_MS || 0);
  }
  // A key word signed by any seed: a private room's member key ('me'), or a fresh one at a swap (ctx 'swap|<sid>').
  async function signWord(seed, ctx, myId, now, extra) {
    const k = await net().edKeysFromSeedHex(seed);
    const sp = JSON.stringify(Object.assign({ act: 'key', room: ctx, from: String(myId), ts: now || Date.now() }, extra || {}));
    return { pub: k.pubB64, sp, sig: await net().edSign(k.priv, sp) };
  }
  async function wordOk(w, ctx, from, now) {
    if (!w || typeof w.pub !== 'string' || typeof w.sp !== 'string' || w.sp.length > 512 || typeof w.sig !== 'string') return null;
    if (!(await net().edVerify(w.pub, w.sig, w.sp))) return null;
    let o; try { o = JSON.parse(w.sp); } catch (e) { return null; }
    return o && o.act === 'key' && o.room === ctx && o.from === String(from) && Math.abs((now || Date.now()) - (+o.ts || 0)) <= (T().MYROOM_PROOF_WINDOW_MS || 0) ? o : null;
  }
  // My member key in a private room: the key made for it at the swap, or (a pair room from before) My Room's key.
  async function memberOf(rec) {
    if (rec && PK_RE.test(String(rec.me || ''))) { const k = await net().edKeysFromSeedHex(rec.me); return { seed: rec.me, pub: k.pubB64 }; }
    const k = await myKey(); return k ? { seed: k.seed, pub: k.pub } : null;
  }
  // Is this public key one of mine (My Room's, or my member key in a private room)? Its seed, or ''.
  function seedFor(pub, mk) {
    if (!pub) return '';
    if (mk && mk.pub === pub) return mk.seed;
    const r = privates().find((x) => x.mepub === pub && PK_RE.test(String(x.me || '')));
    return r ? r.me : '';
  }
  // "Ring me on this device" (js/ring-standby.js), kept under its first name ("stay in my personal room", retired).
  const stayOn = () => readJson(KEY.stay, false) === true;
  const setStay = (on) => writeJson(KEY.stay, !!on);

  // ---- Contacts (cards this device holds) ---------------------------------------------------------------------------
  function contacts() { const a = readJson(KEY.contacts, []); return Array.isArray(a) ? a.filter((c) => c && c.room && c.v && c.token) : []; }
  function contactFor(room, v) { const k = roomKey(room, v); return contacts().find((c) => roomKey(c.room, c.v) === k) || null; }
  // keep(fields): add or replace the card for a room (one card per room); returns the stored contact.
  function keep(f) {
    const k = roomKey(f.room, f.v);
    const list = contacts().filter((c) => roomKey(c.room, c.v) !== k);
    const was = contacts().find((c) => roomKey(c.room, c.v) === k) || {};
    const c = { room: f.room, v: String(f.v).toLowerCase(), token: f.token, id: f.id, exp: f.exp, bound: !!f.bound, name: String(f.name || was.name || f.room).slice(0, 40), at: was.at || Date.now(), last: f.last || was.last || 0 };
    if (f.inv && PK_RE.test(String(f.ak || ''))) Object.assign(c, { inv: 1, ak: f.ak, from: String(f.from || '').slice(0, NAME_MAX()) });   // an invite I opened: pending until we are connected
    list.unshift(c);
    writeJson(KEY.contacts, list.slice(0, 500));
    return c;
  }
  function forget(room, v) { const k = roomKey(room, v); writeJson(KEY.contacts, contacts().filter((c) => roomKey(c.room, c.v) !== k)); }
  // rename(room, v, name): the name this device shows for a contact (our private room, and the card I hold for their room).
  // Only my own word for them: nothing is sent, and they keep their own name for me.
  function rename(room, v, name) {
    const n = String(name || '').trim().slice(0, NAME_MAX()); if (!n) return false;
    let done = false;
    if (privFor(room, v)) { patchPrivate(room, v, { name: n }); done = true; }
    const c = contactFor(room, v); if (c) { keep(Object.assign({}, c, { name: n })); done = true; }
    return done;
  }
  // A renewal: the same card (id) with a later expiry; the seed stays the one this device holds.
  async function renew(room, v, c) {
    const was = contactFor(room, v); if (!was) return false;
    const old = parseToken(was.token); if (!old) return false;
    const o = await check(c, room, v); if (!o || o.id !== was.id || !(o.exp > (was.exp || 0))) return false;
    if (o.b) { if (!seedFor(o.cpub, await myKey())) return false; keep(Object.assign({}, was, { token: b64u(JSON.stringify([c.sp, c.sig, c.pub])), exp: o.exp, bound: true })); return true; }
    if (!old.seed) return false;
    keep(Object.assign({}, was, { token: b64u(JSON.stringify([c.sp, c.sig, c.pub, old.seed])), exp: o.exp }));
    return true;
  }
  // A card handed to me (a link or a frame): checked, then returned for the person to save.
  async function readCard(token, room, v) {
    token = await expandShort(token, room, v);   // a link's short spelling is kept in the one stored spelling
    const t = parseToken(token); if (!t) return null;
    const o = await check(t.c, room, v); if (!o) return null;
    if (o.b) { if (!seedFor(o.cpub, await myKey())) return null; return { room, v: String(v).toLowerCase(), token, id: o.id, exp: o.exp, bound: true }; }   // bound to a key of mine: mine to use
    if (!t.seed) return null;
    const k = await net().edKeysFromSeedHex(t.seed).catch(() => null);
    if (!k || k.pubB64 !== o.cpub) return null;   // the seed must be this card's own key
    return Object.assign({ room, v: String(v).toLowerCase(), token, id: o.id, exp: o.exp }, o.inv ? { inv: 1, from: String(o.n || '').slice(0, NAME_MAX()) } : {});
  }

  // ---- the owner's lists: cards issued, cards revoked, missed calls ------------------------------------------------
  function issued() { const a = readJson(KEY.issued, []); return Array.isArray(a) ? a : []; }
  function noteIssued(room, v, id, label, exp, cpub, extra) {
    const list = issued().filter((x) => x.id !== id);
    list.unshift(Object.assign({ room, v, id, label: String(label || '').slice(0, 40), exp, at: Date.now() }, cpub ? { cpub } : {}, extra || {}));
    writeJson(KEY.issued, list.slice(0, 500));
  }
  function updateIssued(id, fields) { writeJson(KEY.issued, issued().map((x) => (x.id === id ? Object.assign({}, x, fields) : x))); }
  const issuedTo = (pub) => !!pub && issued().some((x) => x.cpub === pub);   // I gave a card bound to this My Room key
  const revoked = () => { const a = readJson(KEY.revoked, []); return Array.isArray(a) ? a : []; };
  function revoke(id) {
    const x = issued().find((y) => y.id === id);
    if (x && x.cpub && GifOS.bell) GifOS.bell.cutKey(x.room, x.v, x.cpub).catch(() => {});   // its doorbell handle rings no more
    const a = revoked(); if (a.indexOf(id) < 0) a.unshift(id); writeJson(KEY.revoked, a.slice(0, 1000)); writeJson(KEY.issued, issued().filter((x) => x.id !== id));
  }
  function missed() { const a = readJson(KEY.missed, []); return Array.isArray(a) ? a : []; }
  function noteMissed(room, v, label, at) { const a = missed(); a.unshift({ room, v, label: String(label || '').slice(0, 40), at: at || Date.now() }); writeJson(KEY.missed, a.slice(0, 50)); }
  function clearMissed() { writeJson(KEY.missed, []); }

  // ---- the card link: /meet#room=R&v=V&card=TOKEN (card rides the fragment beside the one grammar's keys) --------
  function cardLink(origin, room, v, token) {
    const L = GifOS.link;
    return String(origin || '') + '/meet#' + L.hash({ room, v, rest: { card: token } });
  }

  // ---- the invite: ONE LINK and we are contacts (docs/myroom.md "One link") ----------------------------------------
  // invite(label, myName, origin) -> the link. It is a card to My Room marked inv (made first if this device has none),
  // carrying my name (my person's name when I have one, else myName, this device's screen name: the card's n is a plain
  // name either way, as older pages read it). Whoever opens it knocks at My Room with it; the first time we are both online my page asks me
  // ("<name> wants to be your contact": Accept), and Accept runs the same swap as in a meeting: our private room, a fresh
  // member key each. Used once: the invite is spent at that swap and anyone who opens it later is told so (and I am told
  // that someone did). Only the device that made it honours it (its record is here).
  async function invite(label, myName, origin) {
    const n = (personName() || String(myName || '').trim()).slice(0, NAME_MAX());
    const m = await ensureMine(n); if (!m) throw new Error('This browser could not keep your room.');
    const r = await mint(hostSecret(m.room, m.v), m.room, m.v, label, { inv: 1, n });
    noteIssued(m.room, m.v, r.id, label, r.exp, '', { inv: 1 });
    return cardLink(origin, m.room, m.v, r.short);
  }
  // My personal room, made silently when it is needed (an invite, a swap): no name to pick, no password.
  async function ensureMine(name) {
    const m = mine(); if (m) return m;
    try { return await create(String(name || '').trim() || 'me'); } catch (e) {}
    try { return await create('me'); } catch (e) { return null; }
  }
  // "Ring me on this device" starts on for a device that never chose, once it has a contact (an invite opened, or any swap
  // done, on either side): a contact who cannot ring you is no contact.
  function ringDefault() { try { const s = store(); if (s && s.getItem(KEY.stay) == null) setStay(true); } catch (e) {} }
  // The private room an invite of this id made (on the side that opened it), or null.
  const viaInvite = (id) => (id ? privates().find((x) => x.via === id) || null : null);

  // ---- private rooms ------------------------------------------------------------------------------------------------
  const PK_RE = /^[a-f0-9]{64}$/;
  async function sha256hex(str) { return hex(new Uint8Array(await root.crypto.subtle.digest('SHA-256', enc(str)))); }
  // A ring names our room of two to the bell tower only blinded by its call id: the bellman, holding the room, finds it.
  const blindTo = async (c, to) => (await sha256hex('gifos-bell-to|' + c + '|' + to)).slice(0, 24);
  // The name is computed once, at the mint, from K and every member's My Room key; it is stored, never re-derived.
  async function privName(K, pubs) { return 'p-' + (await sha256hex('gifos-private|' + K + '|' + pubs.slice().sort().join(','))).slice(0, 32); }
  // ONE CONCEPT, ONE STORE (docs/myroom.md "roomFor(set)"): every private room is the room of one set of people. Its
  // record keeps `set`: the keys by which THIS device knows each other member (a contact's key in our room of two). A
  // record from before has none and is given one on first read, from its members (forward only: written back once).
  function privates() {
    const a = readJson(KEY.priv, []);
    const list = Array.isArray(a) ? a.filter((x) => x && ROOM_RE.test(x.room || '') && VER_RE.test(x.v || '') && Array.isArray(x.pubs)) : [];
    if (list.some((x) => !Array.isArray(x.set))) { for (const x of list) if (!Array.isArray(x.set)) x.set = x.pubs.slice(); writeJson(KEY.priv, list); }
    return list;
  }
  function privFor(room, v) { const k = roomKey(room, v); return privates().find((x) => roomKey(x.room, x.v) === k) || null; }
  const setKey = (keys) => Array.from(new Set((keys || []).map(String))).sort().join(',');
  // roomFor(keys) -> the one room for this set of other people (by the keys this device knows them by), or null. Two rooms
  // for one set (two members minted at once): the one whose name sorts lowest, on every device alike.
  function roomFor(keys) {
    const want = setKey(keys); if (!want) return null;
    const hits = privates().filter((x) => setKey(x.set) === want && hostSecret(x.room, x.v)).sort((a, b) => (a.room < b.room ? -1 : a.room > b.room ? 1 : 0));
    return hits[0] || null;
  }
  // The room of two with one person (by the key I know them by): the same room every time.
  function pairWith(pub) { return roomFor([pub]); }
  function touchPrivate(room, v) { const k = roomKey(room, v); writeJson(KEY.priv, privates().map((x) => (roomKey(x.room, x.v) === k ? Object.assign({}, x, { last: Date.now() }) : x))); }
  function patchPrivate(room, v, fields) { const k = roomKey(room, v); writeJson(KEY.priv, privates().map((x) => (roomKey(x.room, x.v) === k ? Object.assign({}, x, fields) : x))); }
  const btOk = (bt) => !!(bt && ROOM_RE.test(String(bt.room || '')) && VER_RE.test(String(bt.v || '').toLowerCase()));
  // A contact's bell tower (their personal room), where my call knocks: from our swap, or from their word in our room.
  function setBt(room, v, bt) { if (btOk(bt)) patchPrivate(room, v, { bt: { room: String(bt.room), v: String(bt.v).toLowerCase() } }); }
  const myBt = () => { const m = mine(); return m ? { room: m.room, v: m.v } : null; };
  // Rooms made for one call with a card holder who is no contact yet: a swap there adopts the room as ours.
  const FRESH = 'gifos_mr_fresh';
  function freshCalls() { const a = readJson(FRESH, []); return Array.isArray(a) ? a.filter((x) => x && ROOM_RE.test(x.room || '') && VER_RE.test(x.v || '')) : []; }
  async function mintFresh() {
    const r = await createHosted('c-' + randHex(8));
    writeJson(FRESH, [{ room: r.room, v: r.v, at: Date.now() }].concat(freshCalls()).slice(0, 20));
    return r;
  }
  const isFresh = (room, v) => freshCalls().some((x) => roomKey(x.room, x.v) === roomKey(room, v));
  // keepPrivate(K, all, myPub, name): store a private room from its key and its members (my own key among them).
  // at: the room's name when it is a room we are in already (a call room adopted at a swap), not one minted from K.
  // set: the keys this device knows the other members by (default: their keys in this room).
  async function keepPrivate(K, all, myPub, name, meSeed, at, set) {
    if (!PK_RE.test(String(K || '')) || !Array.isArray(all) || all.length < 2 || all.length > 50) return null;
    const pubs = Array.from(new Set(all.map(String))).filter((p) => p.length <= 64);
    if (pubs.indexOf(myPub) < 0 || pubs.length < 2) return null;
    const room = at && ROOM_RE.test(at) ? at : await privName(K, pubs);
    const v = (await net().edKeysFromSeedHex(K)).verifier;
    try { store().setItem('gifos_vadm_' + roomKey(room, v), K); } catch (e) { return null; }
    const was = privFor(room, v);
    // pw: the room's password (the content key includes it, docs/meet-security.md §LOCK), derived from K: a link alone
    // reads nothing; a member's page uses it at every visit (meeting.js loadPw).
    const pw = (await sha256hex('gifos-private-pw|' + K)).slice(0, 32);
    const others = pubs.filter((p) => p !== myPub);
    const rec = Object.assign({ room, v, pubs: others, set: Array.isArray(set) ? set.map(String) : (was && Array.isArray(was.set) ? was.set : others), name: String(name || (was && was.name) || '').slice(0, 60), at: (was && was.at) || Date.now(), pw }, was && was.bt ? { bt: was.bt } : {},
      PK_RE.test(String(meSeed || '')) ? { me: meSeed, mepub: myPub } : (was && was.me ? { me: was.me, mepub: was.mepub } : {}));
    writeJson(KEY.priv, [rec].concat(privates().filter((x) => roomKey(x.room, x.v) !== roomKey(room, v))).slice(0, 500));
    return rec;
  }
  // mintPrivate(otherPubs, name): a new private room with these people (their My Room keys), K fresh.
  // My member key in it is fresh (like a swap's), the others are named by the keys I know them by (their keys in our
  // rooms of two), which they hold. roomForMint(keys, name): the set's room, minted once if missing.
  async function mintPrivate(otherPubs, name) {
    const seed = randHex(32), me = (await net().edKeysFromSeedHex(seed)).pubB64;
    return keepPrivate(randHex(32), [me].concat(otherPubs), me, name, seed);
  }
  async function roomForMint(keys, name) { return roomFor(keys) || mintPrivate(keys, name); }
  // cut(room, v): the contact is gone from this device. The room's K, my member key for it and its record are deleted, so
  // nothing of mine can verify or listen there again (the address is an empty room like any random name); the personal-
  // room cards between us are dropped too (theirs to me, and mine to them revoked). Other private rooms are untouched.
  function cutPrivate(room, v) {
    const rec = privFor(room, v); if (!rec) return false;
    if (GifOS.bell && typeof GifOS.bell.cut === 'function') { try { GifOS.bell.cut(room, v); } catch (e) {} }   // DOORBELL: its handle for this room is cut too (before the key goes)
    try { store().removeItem('gifos_vadm_' + roomKey(room, v)); } catch (e) {}
    writeJson(KEY.priv, privates().filter((x) => roomKey(x.room, x.v) !== roomKey(room, v)));
    if (rec.mepub) writeJson(KEY.contacts, contacts().filter((c) => { const t = parseToken(c.token); try { return !(t && JSON.parse(t.c.sp).cpub === rec.mepub); } catch (e) { return true; } }));
    for (const x of issued()) if (x.cpub && rec.pubs.indexOf(x.cpub) >= 0) revoke(x.id);
    return true;
  }
  // The personal-room card a private-room contact gave me (bound to my member key there), or null.
  function cardIn(rec) {
    if (!rec || !rec.mepub) return null;
    return contacts().find((c) => { const t = parseToken(c.token); try { return !!(t && JSON.parse(t.c.sp).cpub === rec.mepub); } catch (e) { return false; } }) || null;
  }
  // A contact's My Room key: the key that signed the card I hold for their room (a ring is answered only in a My Room).
  function contactPub(c) { const t = c && parseToken(c.token); return (t && t.c && t.c.pub) || ''; }
  const membersOf = (rec, mine) => [mine].concat(rec.pubs);

  // ---- taking My personal room off this device (the Rooms app) -----------------------------------------------------
  // dropMine(): every card it gave stops working (no device holds its key to check them), and private rooms whose
  // membership is that key (records from before per-room member keys: no `me`) are cut with it. Our private rooms made
  // at a swap have keys of their own and stay: contacts can still be called.
  function dropMine() {
    const m = mine(); if (!m) return false;
    for (const x of issued()) if (roomKey(x.room, x.v) === roomKey(m.room, m.v)) revoke(x.id);
    for (const x of privates()) if (!x.me) cutPrivate(x.room, x.v);
    try { const s = store(); s.removeItem(KEY.mine); for (const p of ['gifos_vadm_', 'gifos_vpw_', 'gifos_vpwat_', 'gifos_vpwep_']) s.removeItem(p + roomKey(m.room, m.v)); } catch (e) {}
    return true;
  }

  // ---- A SEAT'S ROLE (docs/myroom.md "Listening seats") ---------------------------------------------------------------
  // A role says what a seat is for, and decides whether it gets media.
  //   normal    a person's seat: media, a tile.
  //   listener  a hidden session that only hears a ring and summons its person (ring-standby, a private room's l:1 key
  //             word). It is never seated into a call (a person's page never admits it) and gets NO media: every page
  //             refuses to send it audio or video, its own or relayed. A person who wants media comes as a normal seat.
  // A claim never buys what it does not cost: a listener claim counts only in a private room, signed with a member key,
  // and a seat that claims it but asks for media (mic, camera or Stage on) is a normal seat.
  const ROLES = { normal: { media: true }, listener: { media: false } };
  // seatRole({ claim, priv, asksMedia }) -> 'normal' | 'listener'
  function seatRole(s) { return s && s.claim === 'listener' && s.priv && !s.asksMedia ? 'listener' : 'normal'; }
  const getsMedia = (role) => !ROLES[role] || ROLES[role].media;
  const seatRoles = { ROLES, seatRole, getsMedia };

  // ---- one meeting's My Room part ----------------------------------------------------------------------------------
  // host (the core): room(), v(), myId(), myName(), owner() (this page holds the room's host key), send(pid, frame),
  // hosts() (seats that proved the host key, not me), held(pid), admit(pid), hold(on) / holding(), signAdm(act, extra),
  // verifyAdm(w, act), label(pid, name) (the waiting room's name for a held knocker), live() (my mic or camera is on), hostLive() (another seat that proved the host key has its mic or
// camera on), isHost(pid), isHere(pid) (seated in this room), seated(), mic(on), others() (people seated here besides
// me), people() ([{id, name}] seated here besides me), now().
  function make(host) {
    const listeners = [];
    let lastOffer = null;   // an offer (or my own card) read before anyone listened (the address's card is read at boot) is handed to the first listener
    const emit = (ev) => { if ((ev.type === 'offer' || ev.type === 'own-card' || ev.type === 'bad-card') && !listeners.length) lastOffer = ev; for (const f of listeners.slice()) { try { f(ev); } catch (e) {} } };
    const room = host.room(), v = String(host.v() || '').toLowerCase();
    const hosted = !!(room && v);
    // The name every frame that names me to a contact carries (card, bring, swap and pair asks, the Doorbell note): my
    // PERSON's name, else this device's screen name (personName above). The meeting tile keeps the screen name.
    const meName = () => (personName() || String(host.myName() || '').trim()).slice(0, NAME_MAX());
    // My identity's device-to-device copy (js/gifos-identity.js) rides this channel: every frame whose op starts with 'id'
    // is its own. It asks the pages this one can talk to: seats that proved the host key, and a door that holds it.
    const idSeen = new Set();
    const idCopy = hosted && GifOS.identity && GifOS.identity.copier ? GifOS.identity.copier({ room: host.room, v: host.v, myId: host.myId, owner: host.owner, now: host.now, send: host.send, peers: () => Array.from(new Set(host.hosts().concat(Array.from(idSeen)))) }) : null;
    // Sync across my devices (js/gifos-identity-sync.js): a hidden data room made from the sync key. Every frame whose op is
    // 'sy' is its own; a room that is not that one never starts the part and drops them.
    let syncPart = null;
    const syncKey = () => { try { const s = GifOS.identity && GifOS.identity.syncState && GifOS.identity.syncState(); return s && s.on ? { k: s.k, gen: s.gen } : null; } catch (e) { return null; } };
    // The part's file loads only here, in the page of a data room (the meeting page stays thin): beside this file.
    const syncLoad = () => (GifOS.identitySync ? Promise.resolve() : new Promise((ok, no) => {
      const me = root.document && root.document.querySelector('script[src*="meet-myroom.js"]'), s = root.document.createElement('script');
      s.src = (me ? me.src.replace(/meet-myroom\.js.*$/, '') : 'js/') + 'gifos-identity-sync.js'; s.onload = ok; s.onerror = no; (root.document.head || root.document.body).appendChild(s);
    }));
    if (hosted && GifOS.identity && GifOS.identity.syncState && syncKey()) {
      const k0 = syncKey();
      syncLoad().then(() => GifOS.identitySync.derive(k0.k, k0.gen)).then((d) => {
        if (d.room !== room || d.v !== v) return;
        syncPart = GifOS.identitySync.part({ send: host.send, reach: () => (host.reachIds ? host.reachIds() : []), now: host.now, key: syncKey, relay: (on) => { if (host.relayQuiet) host.relayQuiet(!on); }, log: (l) => { try { if (root.console && root.__gifosSyncDebug) root.console.log(l); } catch (e) {} } });
        GifOS.identitySyncPart = syncPart;
      }, () => {});
    }
    let linkCard = null;        // a card the address carried (to save, or to call with once)
    let mineLater = false;      // an invite opened before I gave my name: my personal room is made once I have
    // holder side
    let mk = null; myKey().then((k) => { mk = k; }, () => {});   // My Room's key (a bound card rings with it)
    const callId = randHex(8);
    // An invitation this page carries: the meeting a contact is asked to (set by "Invite a contact" just before this
    // page opened; read once, and only while fresh). The ring names it; accepting takes the contact there.
    // go: on the owner's signed accept this page goes there too (a call to our private room); gk: this page then sends the
    // owner that private room's key (a group); pv: the room is a private room.
    // via: this page is a ring session (a hidden page a call opens at the callee's bell tower): it rings with my member key
    // for our room of two (that room's address), never with a card.
    let invite = '', inviteGo = false, inviteGk = false, invitePv = false, inviteVia = '';
    try {
      const IK = 'gifos_mr_invite.' + roomKey(room, v), raw = JSON.parse(root.localStorage.getItem(IK) || 'null');   // a hand-off between two pages, not kept data
      root.localStorage.removeItem(IK);
      if (raw && TO_RE.test(String(raw.to || '')) && Math.abs(Date.now() - (+raw.at || 0)) <= (T().MYROOM_PROOF_WINDOW_MS || 0)) { invite = String(raw.to); inviteGo = !!raw.go; inviteGk = !!raw.gk; invitePv = !!(raw.pv || raw.gk); inviteVia = TO_RE.test(String(raw.via || '')) && privFor.apply(null, String(raw.via).split('.')) ? String(raw.via) : ''; }
    } catch (e) {}  // this page's call: a card shown again is the same call, a new load is a new one
    const told = new Map();     // pid -> when I last showed my card there; 0 once that page answered (signed)
    let call = null;            // { label, state: 'waiting'|'ringing'|'answered'|'declined'|'noanswer', at }
    // owner side
    const rings = new Map();    // pid -> { label, id, at, card }
    const lastIn = new Map();   // pid -> last card frame time (flood bound before crypto)
    const whys = new Map();     // pid -> what the last card frame from it came to (state(): a test reads why a call did not ring)
    const why = (pid, w) => { whys.set(pid, w + '@' + host.now()); if (whys.size > 50) whys.delete(whys.keys().next().value); };
    const ended = new Map();    // call -> the signed answer it got ('dec', 'missed', or '' once answered), said again if asked
    const endCall = (r, op) => { if (r && r.ck) { ended.set(r.ck, op); if (ended.size > 200) ended.delete(ended.keys().next().value); } };
    let standby = false, doorSet = false, holdAt = 0;
    let pendingGo = null;       // an accepted ring to a private room I do not hold yet: waiting for its key (gkey)

    const SS = 'gifos_mr_card.' + roomKey(room, v);   // this tab's link card, kept across a reload of the call only
    const myCard = () => {
      if (!hosted) return null;
      if (!linkCard) { try { const tok = root.sessionStorage.getItem(SS); const t = tok && parseToken(tok); if (t && t.seed) linkCard = { token: tok, seed: t.seed, c: t.c, name: (contactFor(room, v) || {}).name || room }; } catch (e) {} }
      const c = contactFor(room, v);
      const t = c && parseToken(c.token);
      let saved = t && t.seed ? Object.assign({ token: c.token, seed: t.seed, c: t.c, name: c.name }, c.inv ? { inv: c.id, ak: c.ak, from: c.from || c.name } : {}) : null;
      if (t && !t.seed) { try { const o = JSON.parse(t.c.sp), sd = o.b ? seedFor(o.cpub, mk) : ''; if (sd) saved = { token: c.token, seed: sd, c: t.c, name: c.name, bound: true }; } catch (e) {} }   // bound to a key of mine: that key rings
      // Two cards for one room (the one in Contacts, the one a link brought this visit): the one that runs out later.
      const expOf = (x) => { try { return +JSON.parse(x.c.sp).exp || 0; } catch (e) { return 0; } };
      if (saved && linkCard) return expOf(saved) >= expOf(linkCard) ? saved : linkCard;
      return saved || linkCard;
    };
    async function showCard(pid) {
      // Shown again each tick until that page answers: a frame that reached a channel the far end had not yet
      // authenticated is dropped there, and one lost card must not leave a call unrung.
      const mc = myCard(), was = told.get(pid);
      if (!mc || was === 0 || (was && host.now() - was < (T().MYROOM_TICK_MS || 0))) return;
      if (mc.inv && appearOpen()) return;   // an invite asks with my name: once I have said it ("how you'll appear")
      told.set(pid, host.now());
      if (root.__mrLoseCards > 0) { root.__mrLoseCards--; return; }   // test lever (a fault of the network): this card frame is lost on the way
      let cid = ''; try { cid = JSON.parse(mc.c.sp).id; } catch (e) {}
      const p = await prove(mc.seed, room, v, host.myId(), host.now(), callId, cid, invite, invitePv);
      // An invite: my asker key's word for it (the owner's page accepts one person per invite), and whether a person is
      // looking at this page (lv) or it is a hidden door knocking for them (then nobody is taken anywhere).
      const iv = mc.inv && PK_RE.test(String(mc.ak || '')) ? { ak: await signWord(mc.ak, 'inv|' + cid, host.myId(), host.now()), lv: hiddenDoor() ? 0 : 1 } : {};
      host.send(pid, Object.assign({ op: 'card', c: mc.c, p, n: meName() }, iv));
      if (!call) { call = newCall(mc, host.now()); emit({ type: 'call', call }); }
    }

    // THE HOLDER. A door held me (a waiting room): that door may be the owner standing by. A seat proved the host key:
    // the owner is here. Either way, once per channel, I show my card.
    // A door that says "held" again may be a new channel (a held knock's idle channel closes and the knock reopens it):
    // while the call is still open, the card is shown there again, so an answer said on the old channel (ringing,
    // missed, declined) is said again on this one.
    function onHeld(pid) {
      idSeen.add(pid); if (idCopy) idCopy.onHeld(pid);
      if (host.owner()) return;
      if (told.get(pid) === 0 && call && (call.state === 'waiting' || call.state === 'ringing') && host.chan && host.chan(pid) !== chanSeen.get(pid)) told.delete(pid);
      heldAt.add(pid); if (heldAt.size > 20) heldAt.delete(heldAt.values().next().value);
      if (host.chan) chanSeen.set(pid, host.chan(pid));
      if (freshTk) { showTk(pid); return; }   // the room made for my call: my ticket is the knock
      if (inviteVia) { showBring(pid).catch(() => {}); return; }
      showCard(pid).catch(() => {});
    }
    // A SEAT THAT HOLDS ME. I founded the room made for my call before its host's seat landed: the host's page holds the
    // door (its waiting room) and tells my seat it waits (js/core/meeting.js renderFromOcc). The ticket is the knock here
    // too, shown once that page proves the room's host key (hostFirst); nothing else of mine (no card, no ring) is shown.
    function onSeatHeld(pid) {
      if (host.owner() || !freshTk) return;
      heldAt.add(pid); if (heldAt.size > 20) heldAt.delete(heldAt.values().next().value);
      showTk(pid);
    }
    const chanSeen = new Map();   // pid -> the channel the door last said "held" on
    const heldAt = new Set();     // doors that said "held" to me: an invite waits for my name, then is shown there
    const newCall = (mc, at) => Object.assign({ label: mc.name || room, state: 'waiting', at, invite }, mc.inv ? { inv: mc.inv, label: mc.from || mc.name || room } : {});
    // A hidden door a standing-by tab keeps open (js/ring-standby.js): nobody is looking at this page.
    const appearOpen = () => { try { return !!(root.document && root.document.getElementById('appear-modal')); } catch (e) { return false; } };
    const hiddenDoor = () => { try { return !!(root.frameElement && root.frameElement.hasAttribute('data-ring-door')); } catch (e) { return false; } };
    // THE DOORBELL (js/meet-bell.js): a page that has just proved a key I accept for this room (a private room's member
    // key, a card's key) is handed a handle to ring my devices through the Doorbell, once per person, key and meeting.
    const bellGiven = new Set(), cardFrom = new Map(), bellWait = new Map();
    function bellGive(pid, r, rv, k, label, exp) {
      const B = GifOS.bell, bk = pid + '|' + roomKey(r, rv) + '|' + k;
      if (!B || !B.on() || bellGiven.has(bk)) return;
      bellGiven.add(bk);
      B.offer(r, rv, k, label, exp).then((f) => { if (f) host.send(pid, f); }, () => bellGiven.delete(bk));
    }
    // The Doorbell turned on while we are together ("Ring this phone when Ada calls?" Yes, or Rooms › Ringing): every
    // member proved here gets my handle at once, so the first call reaches this device with no meeting again.
    let bellWas = false, callOut = false;
    // ANSWERING: this page came to the room by an Answer (a ring sheet, the ring notification): it is the called side, so
    // it never rings the caller's Doorbell (a slow arrival must not ring them back, nor spend their Doorbell's cool-down).
    let answering = false;
    try { const AK = 'gifos_mr_answered'; if (root.sessionStorage.getItem(AK) === roomKey(room, v)) { answering = true; root.sessionStorage.removeItem(AK); } } catch (e) {}
    // A page in a private room whose other member I can ring through the Doorbell asks the Doorbell's key and work now,
    // so a call's press is one signature, its work and one post.
    try { if (hosted && GifOS.bell && GifOS.bell.warm && GifOS.bell.heldFor(room, v)) GifOS.bell.warm(); } catch (e) {}
    async function bellNow() {
      const rec = privFor(room, v); if (!rec || !GifOS.bell || !GifOS.bell.on()) return 0;
      const me = await memberOf(rec); let n = 0;
      for (const [pid, pub] of proved) if (!listeners2.has(pid) && !(me && pub === me.pub) && host.reach(pid)) { bellGive(pid, room, v, pub, rec.name); n++; }
      return n;
    }
    function tick() {
      const now = host.now();
      if (mineLater && host.myName() && !appearOpen()) { mineLater = false; ensureMine(meName()).catch(() => null); }
      if (idCopy) idCopy.tick();
      if (syncPart) syncPart.tick();
      if (hosted && !host.owner() && inviteVia) bringTick(now);
      if (hosted && !host.owner() && !inviteVia) {
        const mc = myCard();
        if (mc) {
          if (!call) { call = newCall(mc, now); emit({ type: 'call', call }); if (GifOS.bell && !mc.inv) GifOS.bell.press(room, v, meName(), callId).then((r) => emit({ type: 'bell', r }), () => {}); }
          // The owner may be a seat I reach that is no host to me (yet): its hidden door stands in its personal room. A room of one
          // seats its first caller at once, so no door ever said "held" (the knock that shows the card), and no host is known.
          // Then the card goes to the seats I reach, as the held door would have had it, again each tick until one answers.
          const to = host.hosts(); if (!to.length && host.seated() && host.reachIds) for (const pid of host.reachIds()) to.push(pid);
          for (const pid of to) showCard(pid).catch(() => {});
          if (mc.inv) for (const pid of heldAt) showCard(pid).catch(() => {});   // held while I was still saying my name
          // Answer is no frame: the owner let me in and went live (mic or camera on), which every seat already sees.
          if (call.state === 'ringing' && host.seated() && host.hostLive()) { call.state = 'answered'; call.answeredAt = now; emit({ type: 'call', call }); }
          if (call.state === 'waiting' && call.here && host.seated()) { call.state = 'answered'; call.answeredAt = now; emit({ type: 'call', call }); }   // admitted after the owner's 'here'
        }
      }
      if (hosted && host.owner()) ownerTick(now);
      if (hosted) { privHere = !!privFor(room, v); privTick(now); }
      // The Doorbell came on while I am here (the ringing question, or Settings › Ringing): my handle goes over now.
      { const bon = !!(hosted && privHere && GifOS.bell && GifOS.bell.on()); if (bon && !bellWas) bellNow().catch(() => {}); bellWas = bon; }
      if (freshHint && host.owner() && !freshHeld) { freshHeld = true; if (!host.holding()) host.hold(true); }   // a room made for this call: the caller comes in through its waiting room
      if (freshTk && !host.owner() && !host.seated() && now - tkAt >= (T().MYROOM_TICK_MS || 0)) { tkAt = now; for (const pid of heldAt) showTk(pid); }
      if (pendingGo && now - pendingGo.at >= (T().MYROOM_GKEY_WAIT_MS || 0)) { const g = pendingGo; pendingGo = null; emit({ type: 'go', room: g.room, v: g.v, label: g.label, priv: false }); }   // no key came: go as a guest (that room's door decides)
    }


    // A RING SESSION (a hidden page a call opens at the callee's bell tower): my ring goes to the door that holds me (the
    // bellman) and to any seat that proved the host key, again each tick until that page answers (signed). It names our
    // room of two only blinded, and proves it with my member key there.
    function bringCall(now) { if (!call) { const iv = RKX.exec(inviteVia) || [0, '', ''], at = [iv[1], iv[2]], rec = privFor(at[0], at[1]); call = { label: (rec && rec.name) || 'them', state: 'waiting', at: now, invite, bring: true }; emit({ type: 'call', call }); } }
    function bringTick(now) {
      bringCall(now);
      if (call.state !== 'waiting' && call.state !== 'ringing') return;
      const to = new Set(Array.from(heldAt).concat(host.hosts()));
      if (!to.size && host.seated() && host.reachIds) for (const pid of host.reachIds()) to.add(pid);   // a room of one seats its caller at once: no door said "held", no host is known; hostFirst proves the door before anything is said
      for (const pid of to) showBring(pid).catch(() => {});
    }
    // THE DOOR MUST BE THE ROOM'S HOST before it hears anything: a ring or a ticket goes only to a page that just signed my
    // nonce with the room's host key (bok). A squatter holding the name learns nothing.
    const hostOk = new Set(), basked = new Map();
    function hostFirst(pid) {
      if (hostOk.has(pid)) return true;
      const was = basked.get(pid);
      if (!was || host.now() - was.at >= (T().MYROOM_TICK_MS || 0)) { const n = (was && was.n) || randHex(8); basked.set(pid, { n, at: host.now() }); host.send(pid, { op: 'bask', n }); }
      return false;
    }
    function showTk(pid) { if (hostFirst(pid)) host.send(pid, { op: 'tk', tk: freshTk }); }
    async function showBring(pid) {
      bringCall(host.now());
      if (!hostFirst(pid)) return;
      const was = told.get(pid);
      if (was === 0 || (was && host.now() - was < (T().MYROOM_TICK_MS || 0))) return;
      told.set(pid, host.now());
      const iv = RKX.exec(inviteVia) || [0, '', ''], at = [iv[1], iv[2]], rec = privFor(at[0], at[1]); if (!rec) return;
      const k = await memberOf(rec); if (!k) return;
      const h = await blindTo(callId, inviteVia), other = invite && invite !== inviteVia;
      const w = await signWord(k.seed, 'bell|' + roomKey(room, v), host.myId(), host.now(), Object.assign({ c: callId, h }, other ? { to: invite } : {}, other && invitePv ? { pv: 1 } : {}));
      host.send(pid, { op: 'bring', h, w, n: meName() });
    }
    // A ROOM MADE FOR ONE CALL with a card holder who is no contact yet (the bellman's Answer): the caller carries the
    // one-time ticket its 'acc' named; the page that made the room lets that knocker in through the waiting room.
    let freshTk = '', freshHint = null, freshHeld = false, tkAt = 0;
    const freshNames = new Map();   // pid -> the name on the card of a caller I let into the room made for this call
    try { const t = root.sessionStorage.getItem('gifos_mr_tk.' + roomKey(room, v)) || ''; if (/^[a-f0-9]{16}$/.test(t)) freshTk = t; } catch (e) {}
    try { const h = JSON.parse(root.sessionStorage.getItem('gifos_ring_answer') || 'null'); if (h && h.room === room && String(h.v) === v && /^[a-f0-9]{16}$/.test(String(h.tk || '')) && Math.abs(Date.now() - (+h.at || 0)) <= 2 * (T().MYROOM_RING_MS || 0)) freshHint = h; } catch (e) {}
    // A PRIVATE ROOM: membership is a member's My Room key. Every other seat (held or seated) is asked for a key word for
    // this room; a proved knocker is let in (the key word is the Admit); a seat that cannot prove within MYROOM_PROVE_MS is
    // a stranger and this page leaves. The mic opens (the person's own Join/Answer tap) once everyone here has proved.
    const btSent = new Set(), mapped = new Set();
    // A GROUP ROOM's set, in my terms: a member I know from our room of two is recognised by the blinded room find (pfind;
    // it shows neither side's list) the first time we are both here, and its key in my set index becomes the one I know
    // it by. Until then that member is unmatched and a call to that set mints (and later meets) another room.
    async function mapMember(pid, pub, rec) {
      if (mapped.has(pid) || (rec.set || []).indexOf(pub) < 0) return;
      mapped.add(pid);
      const f = await findPrivate(pid); const pr = f && f.rec; if (!pr) return;
      const known = pr.pubs[0], cur = privFor(room, v); if (!cur || !known || cur.set.indexOf(known) >= 0) return;
      patchPrivate(room, v, { set: cur.set.map((k) => (k === pub ? known : k)) });
    }
    const proved = new Map(), askedAt = new Map(), unproved = new Map(), listeners2 = new Set(), letIn = new Map(), told2 = new Set();
    let privDoor = false, strangerSaid = false, wordAt = 0, belled = false;
    const MIC_SS = 'gifos_mr_mic';
    const listening = () => !!(host.listen && host.listen());
    // ANSWERED FROM THE RING NOTIFICATION (sw.js): that tap is the person's Answer. The mic opens once everyone here has
    // proved (as after a call answered in a page, MIC_SS); the camera stays off; no "how you'll appear" card stands in the
    // way: the name it would show is the one the knock already carries.
    if (hosted && privFor(room, v) && !listening() && GifOS.bell && typeof GifOS.bell.takeAnswer === 'function') {
      GifOS.bell.takeAnswer(room, v).then((yes) => {
        if (!yes) return;
        answering = true;
        try { root.sessionStorage.setItem(MIC_SS, roomKey(room, v)); root.sessionStorage.setItem('gifos_appear_ok', '1'); root.sessionStorage.setItem('gifos_appeared', '1'); } catch (e) {}
        try { const card = root.document && root.document.getElementById('appear-modal'); if (card) card.remove(); } catch (e) {}
        emit({ type: 'answered-ring' });
      }, () => {});
    }
    // My member key's word for a private room (this one, or another one named: an ask to it from here).
    async function myWord(rec) {
      const k = await memberOf(rec); if (!k) return null;
      return signWord(k.seed, roomKey(rec.room, rec.v), host.myId(), host.now(), listening() ? { l: 1 } : Object.assign({ c: callId }, call && call.priv && call.state === 'answered' ? { a: 1 } : {}));   // c: this page's call (a new load is a new call); a: it was answered (a seat left in the room after the other hung up calls nobody)
    }
    let touched = false;
    // A CALL (Call, Call again, Call back: this page rings them out from their bell towers, call.out) presses the Doorbell
    // at once, beside the knock: every device of theirs rings together. A page that only opened the room (both of us
    // jumping here together) presses it only after BELL_ALONE_MS alone.
    function bellPress(rec, now) {
      if (belled || (answering && !call.out) || !call || call.state !== 'waiting' || !GifOS.bell || typeof GifOS.bell.press !== 'function' || !(call.out || now - call.at >= (T().BELL_ALONE_MS || 0))) return;
      belled = true;
      try { GifOS.bell.press(room, v, meName(), callId).then((r) => emit({ type: 'bell', r }), () => {}); } catch (e) {}
    }
    function privTick(now) {
      const rec = privFor(room, v); if (!rec) return;
      if (!touched && !listening()) { touched = true; touchPrivate(room, v); }   // used now (Rooms and Contacts list the most recent first)
      if (host.owner() && !privDoor) { privDoor = true; if (!host.holding()) host.hold(true); }
      // Knocking: I prove my member key first, to every page I reach (a door says nothing until I do). Seated alone in
      // the room I opened, I still stand at its door for the other member who opened it at the same moment: that page's
      // seat hears mine only once it knows me (js/core/meeting.js seatOutsider), so I say the word there too.
      if ((!host.seated() || host.others() === 0) && now - wordAt >= (T().MYROOM_TICK_MS || 0)) {
        wordAt = now;
        const ids = host.reachIds ? host.reachIds() : [];
        if (ids.length) myWord(rec).then((w) => { if (w) for (const pid of ids) host.send(pid, { op: 'key', w }); }, () => {});
      }
      // A caller (not a listening page): the call is waiting until a member who is not just listening sits with me.
      if (!listening()) {
        if (!call) { call = Object.assign({ label: rec.name || 'them', state: 'waiting', at: now, priv: true }, callOut ? { out: true } : {}); emit({ type: 'call', call }); }   // also when I found the room empty and sit alone
        // DOORBELL: no bellman rang (my ring sessions heard no signed 'ringing'): the Doorbell rings their devices instead, once a call.
        bellPress(rec, now);
        if (call && call.priv && call.state !== 'answered' && host.seated() && host.people().some((p) => proved.has(p.id) && !listeners2.has(p.id))) { call.state = 'answered'; call.answeredAt = now; emit({ type: 'call', call }); }
      }
      // Proved knockers: a listening page lets in only other listening pages; a person's page lets in every member's person
      // page and never a listener (a listener only hears a ring: it is never seated into a call, seatRoles).
      for (const pid of host.waitIds()) if (proved.has(pid) && listening() === listeners2.has(pid)) host.admit(pid);
      // ...and a proved knocker my door is holding that never made the list: the door heard its knock while it was still
      // unproved (a private room's door says nothing to a stranger, so it listed nobody) and the proof came a moment later
      // on the door's channel. Without this it waited until the door's idle limit closed that channel and it knocked again.
      for (const pid of proved.keys()) {
        if (!host.seated() || host.isHere(pid) || !host.reach(pid) || listening() !== listeners2.has(pid)) continue;
        if (now - (letIn.get(pid) || 0) < (T().MYROOM_PROVE_MS || 0)) continue;
        letIn.set(pid, now); host.admit(pid);
      }
      // ...and a proved member who sits here already (each of us opened the room at the same moment, and our two rooms
      // became one without a knock) is one of the room's people all the same: the key word is the Admit.
      for (const p of host.people()) if (proved.has(p.id) && listening() === listeners2.has(p.id)) host.member(p.id);
      for (const pid of host.reachIds()) if (proved.has(pid) && listening() === listeners2.has(pid)) host.member(pid);   // ...or stands seated in a room of one beside mine: our two rooms become one only once each seat counts the other in
      // Seated others are asked for a word (never a held knocker: it proves itself first, and a stranger hears nothing).
      for (const p of host.people()) {
        if (proved.has(p.id) && !listeners2.has(p.id)) continue;   // a listening door's id may come back as its owner's own page: asked again
        if (host.reach(p.id) && now - (askedAt.get(p.id) || 0) >= (T().MYROOM_TICK_MS || 0)) { askedAt.set(p.id, now); host.send(p.id, { op: 'keyask', r: roomKey(room, v) }); }
      }
      const here = host.people();
      for (const p of here) {
        if (proved.has(p.id) || !host.reach(p.id)) { unproved.delete(p.id); continue; }
        const t0 = unproved.get(p.id) || now; unproved.set(p.id, t0);
        if (now - t0 >= (T().MYROOM_PROVE_MS || 0) && !strangerSaid) { strangerSaid = true; emit({ type: 'stranger', pid: p.id, name: p.name }); }
      }
      let want = ''; try { want = root.sessionStorage.getItem(MIC_SS) || ''; } catch (e) {}
      if (!listening() && want === roomKey(room, v) && here.length && here.every((p) => proved.has(p.id))) { try { root.sessionStorage.removeItem(MIC_SS); } catch (e) {} host.mic(true); emit({ type: 'private-open' }); }
    }
    async function onKeyWord(pid, w) {
      const rec = privFor(room, v); if (!rec || !w) return;
      const o = await wordOk(w, roomKey(room, v), pid, host.now());
      if (!o) return why(pid, 'priv-word');
      const me = await memberOf(rec);
      if (rec.pubs.indexOf(w.pub) < 0 && !(me && w.pub === me.pub)) return why(pid, 'priv-stranger');
      if (o.l) listeners2.add(pid); else listeners2.delete(pid);
      if (!proved.has(pid)) { proved.set(pid, w.pub); why(pid, 'priv-ok'); emit({ type: 'proved', pid }); }
      // DOORBELL: a proved member that is not me gets my doorbell handle for this room; a handle it sent before it proved is taken now.
      if (!(me && w.pub === me.pub)) bellGive(pid, room, v, w.pub, rec.name);
      if (bellWait.has(pid) && GifOS.bell) { const f = bellWait.get(pid); bellWait.delete(pid); GifOS.bell.take(f, room, v).catch(() => {}); }
      // My bell tower's address, once, to the other member of our room of two (a person's page, not a listening one).
      if (!o.l && !listening() && rec.pubs.length === 1 && !(me && w.pub === me.pub) && !btSent.has(pid)) { const bt = myBt(); if (bt) { btSent.add(pid); host.send(pid, { op: 'bt', room: bt.room, v: bt.v }); } }
      // Rooms made at once for the same set (two members minted it at the same moment): matched to my contacts here.
      if (!o.l && !listening() && rec.pubs.length > 1) mapMember(pid, w.pub, rec).catch(() => {});
      if ((host.held(pid) || (host.seated() && !host.isHere(pid) && host.reach(pid))) && listening() === !!o.l) {
        letIn.set(pid, host.now()); host.admit(pid);   // proved: the key word is the Admit
        // ...and my own word goes back with it, so the one I let in knows me before its seat lands (its mic opens then)
        if (!told2.has(pid)) { told2.add(pid); myWord(rec).then((w2) => { if (w2) host.send(pid, { op: 'key', w: w2 }); }, () => {}); }
      }
    }

    // A SEAT'S ROLE here (seatRoles above): a seat is a listener only in a private room, after it proved a member key
    // with a key word saying l:1, while it asks no media (host.asksMedia). The core's senders ask getsMedia per peer.
    let privHere = !!(hosted && privFor(room, v));   // looked at again each tick (a swap can make this room private)
    function roleOf(pid) {
      const priv = privHere; if (!priv) return 'normal';
      return seatRole({ claim: priv && proved.has(pid) && listeners2.has(pid) ? 'listener' : '', priv, asksMedia: !!(host.asksMedia && host.asksMedia(pid)) });
    }

    // THE OWNER.
    function ownerTick(now) {
      // THE BELL TOWER: my personal room's page (the bellman, hidden or visible) always stands by. Its door holds every
      // knocker (the waiting room, on for good here); a ring is a held knock and Answer sends this page to the call's room.
      // Nobody is let into the personal room.
      const want = isMine(room, v);
      if (isMine(room, v) && !doorSet) { doorSet = true; if (!host.holding()) host.hold(true); }
      if (isMine(room, v) && !host.holding() && now - holdAt >= (T().MYROOM_TICK_MS || 0)) { holdAt = now; host.hold(true); }
      if (want && !standby) { standby = true; emit({ type: 'standby', on: true }); }
      if (!want && standby) { standby = false; emit({ type: 'standby', on: false }); }
      // An invite's opener who sat down here before I came (their page found the room empty and took a seat) is neither held
      // at my door nor told who I am: I tell them, with my room's signed word, so their page shows me the invite.
      if (isMine(room, v) && invitesOpenHere()) {
        const every = 3 * (T().MYROOM_TICK_MS || 0);   // said again every few ticks until their card arrives
        for (const p of host.people()) {
          if (!host.reach(p.id) || host.isHost(p.id) || now - (doorSaid.get(p.id) || 0) < every) continue;
          doorSaid.set(p.id, now);
          host.signAdm('mrdoor', { to: String(p.id) }).then((w) => { if (w) host.send(p.id, { op: 'door', w }); }, () => {});
        }
      }
      for (const [pid, r] of Array.from(rings)) {
        const gone = !host.held(pid) && !host.isHere(pid);
        // The person who opened my invite is in this meeting with me (they sat down before I came): we are talking, so the
        // ask is no ring that runs out. It stays until I answer it (Accept or Not now) or they leave.
        const sitting = !!r.ask && !gone && !host.held(pid) && host.isHere(pid);
        if (sitting !== !!r.here) { r.here = sitting; emit({ type: 'ask-here', pid, here: sitting }); }
        if (gone || (!sitting && now - r.at >= (T().MYROOM_RING_MS || 0))) {
          endCall(r, 'missed'); rings.delete(pid);
          if (!r.ask) noteMissed(room, v, r.label, r.at);   // an invite not accepted asks again next time: no missed call
          if (!gone) sendSigned(pid, 'missed');
          emit({ type: 'missed', pid, label: r.label, at: r.at, ask: !!r.ask });
        }
      }
    }
    const doorSaid = new Map();
    const invitesOpenHere = () => { const now = Date.now(); return issued().some((x) => x.inv && !x.used && +x.exp > now && roomKey(x.room, x.v) === roomKey(room, v)); };
    async function sendSigned(pid, op, extra) { const w = await host.signAdm('mr' + op, Object.assign({ to: String(pid) }, extra || {})); if (w) host.send(pid, { op, w }); }
    // A RING AT MY BELL TOWER from a contact: proved by their member key in a room of two I hold, which the ring names only
    // blinded. Anyone else is a dead number: no ring, no word.
    async function onBring(pid, m) {
      const now = host.now();
      if (!isMine(room, v)) return why(pid, 'bring-notmine');
      if (now - (lastIn.get(pid) || 0) < (T().MYROOM_TICK_MS || 0)) return why(pid, 'rate');   // one ring frame per peer per tick, before any crypto
      lastIn.set(pid, now);
      if (!m.w || typeof m.w.pub !== 'string' || !/^[a-f0-9]{24}$/.test(String(m.h || ''))) return why(pid, 'bring');
      const cands = privates().filter((x) => x.pubs.length === 1 && x.pubs[0] === m.w.pub && hostSecret(x.room, x.v));
      if (!cands.length) return why(pid, 'bring-stranger');
      const o = await wordOk(m.w, 'bell|' + roomKey(room, v), pid, now);
      if (!o || o.h !== m.h || typeof o.c !== 'string') return why(pid, 'bring-word');
      let rec = null; for (const x of cands) if ((await blindTo(o.c, roomKey(x.room, x.v))) === m.h) { rec = x; break; }
      if (!rec) return why(pid, 'bring-stranger');
      const via = roomKey(rec.room, rec.v), to = TO_RE.test(String(o.to || '')) ? String(o.to) : via, pv = to === via || !!o.pv;
      const ck = pid + '|bring|' + o.c;
      if (ended.has(ck)) { const op = ended.get(ck); if (op) sendSigned(pid, op); return; }   // the answer was lost: say it again
      if (rings.has(pid)) { sendSigned(pid, 'ringing'); return; }
      if (!host.held(pid) && !host.isHere(pid)) return why(pid, 'early');
      const label = (rec.name || 'Someone') + ' ✓';
      if (host.held(pid)) host.label(pid, label);
      why(pid, 'bring-ok');
      if (rings.size >= 8) return why(pid, 'busy');   // a flood of rings: the first few ring, the rest wait their turn
      for (const [p2, r2] of rings) if (r2.by === m.w.pub && p2 !== pid) return why(pid, 'bring-dup');   // one ring per contact at a time
      rings.set(pid, { label, id: '', at: now, ck, to, pv, pair: to === via, by: m.w.pub, c: o.c });
      sendSigned(pid, 'ringing');
      bellGive(pid, rec.room, rec.v, m.w.pub, rec.name);   // DOORBELL: a contact who rings here holds my handle from now on (Ringing turned on after we last met)
      emit({ type: 'ring', pid, label, to, pair: to === via });
    }

    async function onCardShown(pid, m) {
      const now = host.now();
      if (now - (lastIn.get(pid) || 0) < (T().MYROOM_TICK_MS || 0)) return why(pid, 'rate');   // one card frame per peer per tick, before any crypto
      lastIn.set(pid, now);
      const o = await check(m.c, room, v, now);
      if (!o) return why(pid, 'card');
      if (o.inv) return onInvite(pid, m, o, now);
      if (revoked().indexOf(o.id) >= 0) return why(pid, 'revoked');
      if (!(await proofOk(o, m.p, room, v, pid, now))) return why(pid, 'proof');
      const K = hostSecret(room, v); if (!K) return why(pid, 'nokey');
      why(pid, standby ? 'ok' : 'ok-live');
      // Caller ID: a bound card's ring is proved by the holder's own room key (✓); a bearer card says only that someone
      // holds the card.
      const name = (await openLabel(K, o.lab)) || String(m.n || '').slice(0, NAME_MAX()) || 'Someone';
      const label = name + (o.b ? ' ✓' : ' (card)');
      bellGive(pid, room, v, o.cpub, name, o.exp);
      let ck = '', to = '', pv = false, cc = ''; try { const ps = JSON.parse(m.p.sp); cc = String(ps.call || ''); ck = pid + '|' + cc; to = TO_RE.test(String(ps.to || '')) ? String(ps.to) : ''; pv = !!(to && ps.pv); } catch (e) { ck = pid + '|'; }
      // A call to our pair room: the ring names the private room I keep with this caller's own My Room key (bound card).
      const tp = RKX.exec(to), tr = tp && privFor(tp[1], tp[2]);
      const pair = !!(tr && o.b && tr.pubs.length === 1 && tr.pubs[0] === o.cpub);
      if (ended.has(ck)) { const op = ended.get(ck); if (op) sendSigned(pid, op); return; }   // the answer was lost: say it again
      if (rings.has(pid)) { sendSigned(pid, 'ringing'); return; }
      // Renew while together: a card issued more than a day ago gets a fresh year (same id, same key).
      if (now - (+o.iat || 0) >= (T().MYROOM_RENEW_AFTER_MS || 0)) {
        try { const r = await mint(K, room, v, '', { renew: { id: o.id, cpub: o.cpub, lab: o.lab } }); host.send(pid, { op: 'card', c: r.c, from: meName() }); noteIssued(room, v, o.id, label, r.exp); emit({ type: 'renewed', pid, label }); } catch (e) {}
      }
      // A card from a page that is neither held at my door nor seated yet (its knock is still under way) is not answered:
      // the holder shows it again next tick, by when the door holds it (a ring, or its name in the waiting room) or the
      // room seats it.
      if (!host.held(pid) && !host.isHere(pid)) return why(pid, 'early');
      if (host.held(pid)) host.label(pid, label);   // the waiting room lists the caller by the owner's own label for the card
      if (!standby) return why(pid, 'not-tower');
      rings.set(pid, { label, id: o.id, at: now, ck, to, pv, pair, c: cc });
      sendSigned(pid, 'ringing');
      emit({ type: 'ring', pid, label, to, pair });
    }
    // AN INVITE shown at my door. The owner is asked once, the first time we are both online ("<name> wants to be your
    // contact": Accept / Not now): a forwarded or stolen link never becomes a ✓ contact by itself. Accept runs the swap.
    // Spent at that swap: whoever shows it later is told 'used', and I am told that someone else opened it.
    const invSwaps = new Set(), againSaid = new Set();
    async function onInvite(pid, m, o, now) {
      if (!(await proofOk(o, m.p, room, v, pid, now))) return why(pid, 'proof');
      const K = hostSecret(room, v); if (!K) return why(pid, 'nokey');
      const x = issued().find((y) => y.id === o.id && y.inv); if (!x) return why(pid, 'inv-unknown');   // honoured only by the device that made it
      if (!m.ak || !(await wordOk(m.ak, 'inv|' + o.id, pid, now))) return why(pid, 'inv-word');
      const ak = m.ak.pub, claimed = String(m.n || '').slice(0, NAME_MAX()) || 'Someone';
      if (x.used) {
        sendSigned(pid, 'used');
        if (x.used.ak !== ak && !againSaid.has(ak)) { againSaid.add(ak); emit({ type: 'inv-again', name: x.used.name || '', claimed, label: x.label || '' }); }
        return why(pid, 'inv-used');
      }
      if (!host.held(pid) && !host.isHere(pid)) return why(pid, 'early');
      const cl = Array.isArray(x.cl) ? x.cl.slice() : [];
      if (cl.indexOf(ak) < 0 && cl.length < 8) { cl.push(ak); updateIssued(o.id, { cl }); }   // everyone who opened it (more than one: the owner is told)
      if (invSwaps.has(o.id)) return why(pid, 'inv-swapping');
      let ck = pid + '|'; try { ck = pid + '|' + String(JSON.parse(m.p.sp).call || ''); } catch (e) {}
      if (ended.has(ck)) { const op = ended.get(ck); if (op) sendSigned(pid, op); return; }
      if (rings.has(pid)) { sendSigned(pid, 'ringing'); return; }
      const label = (await openLabel(K, o.lab)) || '';
      rings.set(pid, { label: claimed, ask: true, inv: o.id, ak, live: !!m.lv, for: label, others: Math.max(0, cl.length - 1), id: o.id, at: now, ck });
      if (host.held(pid)) host.label(pid, claimed + ' (invite)');
      why(pid, 'inv-ask');
      sendSigned(pid, 'ringing');
      emit({ type: 'ring', pid, label: claimed, ask: true, for: label, others: Math.max(0, cl.length - 1) });
    }
    async function inviteSwap(pid, r) {
      invSwaps.add(r.inv);
      // Accept is my tap: when they are looking at their page we both go to our private room (a call); a hidden door of
      // theirs is only connected.
      const res = await swap(pid, r.for || r.label, { inv: r.inv, ak: r.ak, go: r.live }).catch(() => null);
      if (!res || res.err) { invSwaps.delete(r.inv); emit({ type: 'asked-no', pid }); }
    }
    function answer(pid) {
      const r = rings.get(pid); if (!r) return false;
      if (r.ask) {
        endCall(r, ''); rings.delete(pid);
        for (const [other, ro] of Array.from(rings)) if (ro.ask && ro.inv === r.inv) { endCall(ro, ''); rings.delete(other); }   // the same invite from another page of theirs: one swap
        inviteSwap(pid, r); return true;
      }
      if (r.to) {   // an invitation: I go to that meeting (the view takes me there), the caller is not let in here
        endCall(r, 'acc'); rings.delete(pid);
        const said = sendSigned(pid, 'acc', r.c ? { c: r.c } : {});   // said before this page goes (a caller never told keeps ringing); c: this call only
        for (const [other, ro] of Array.from(rings)) { endCall(ro, 'dec'); rings.delete(other); sendSigned(other, 'dec'); }
        const at = RKO.exec(r.to);
        const g = { type: 'go', room: at[1], v: (at[2] || '').toLowerCase(), label: r.label, priv: false };
        if (r.pv && g.v && privFor(g.room, g.v)) g.priv = true;   // our pair room, or a private room I hold already
        else if (r.pv) { pendingGo = { pid, room: g.room, v: g.v, to: r.to, label: r.label, at: host.now(), by: r.by || '' }; return true; }   // its key comes next (gkey), only now that I signed 'acc'
        said.then(() => emit(g), () => emit(g));
        return true;
      }
      // A card holder who is no contact: a fresh room for this call; my 'acc' names it with a one-time ticket, and the page
      // I go to lets the knocker that shows the ticket in through that room's waiting room.
      endCall(r, ''); rings.delete(pid);
      for (const [other, ro] of Array.from(rings)) { endCall(ro, 'dec'); rings.delete(other); sendSigned(other, 'dec'); }
      mintFresh().then(async (f) => {
        const tk = randHex(8), go = roomKey(f.room, f.v);
        await sendSigned(pid, 'acc', { go, tk, c: r.c || '' });
        emit({ type: 'go', room: f.room, v: f.v, label: r.label, priv: false, fresh: { tk, label: r.label } });
      }, () => {});
      return true;
    }
    function decline(pid) {
      const r = rings.get(pid); if (!r) return false;
      endCall(r, 'dec'); rings.delete(pid);
      sendSigned(pid, 'dec');
      emit({ type: 'declined', pid, label: r.label });
      return true;
    }
    // Hand a person in this meeting a card (a new card: the frame carries its seed over the end-to-end channel). The
    // card is for this room when I host it, else for My Room: the card back a caller gives the person they called.
    // The person's key word for a room (keyask -> key), or null after two ticks. One wait per person and room.
    function askKey(pid, r) {
      return new Promise((resolve) => {
        const wk = pid + '|' + r;
        keyWaits.set(wk, resolve);
        host.send(pid, { op: 'keyask', r });
        setTimeout(() => { if (keyWaits.get(wk) === resolve) { keyWaits.delete(wk); resolve(null); } }, 2 * (T().MYROOM_TICK_MS || 0));
      });
    }
    async function give(pid, label) {
      // ONE PATH: handing a person who is here my card is the swap (our private room, and my personal-room card bound to
      // their member key), the same swap an invite link ends in. No room on this device: it is made first. They need none.
      if (!(await ensureMine(meName()))) return false;
      const r = await swap(pid, label, { share: true });
      if (!r || r.err) return false;
      if (!host.owner()) { given.add(pid); emit({ type: 'gave', pid }); }
      return true;
    }
    // THE SWAP: it always makes our private room (both keep it; it rings either of us). share: also my personal-room card.
    const swaps = new Map();    // sid -> my side of a swap I started: { pid, label, K, seed, pp, go, share }
    const pendSw = new Map();   // sid -> a swap someone started with me: { pid, seed, pub, pa, n, offer? }
    const swapWaits = new Map();
    async function swap(pid, label, opts) {
      opts = opts || {};
      if (!label || label === 'Guest') label = freshNames.get(pid) || (freshHint && host.owner() ? String(freshHint.label || '').replace(/ \(card\)$/, '').slice(0, 40) : '') || label;   // a caller who came in on a card is named by the label I wrote on it (People shows a guest until they say a name)
      const sid = randHex(8), seed = randHex(32), k = await net().edKeysFromSeedHex(seed);
      // An invite's swap carries my room's signed word for it: the page that opened my invite saves it by itself (opening
      // the link was its person's yes), and only my room's key can make that word.
      const aw = opts.inv ? await host.signAdm('mrsask', { to: String(pid), sid, card: String(opts.inv) }) : null;
      const w = await new Promise((resolve) => {
        swapWaits.set(sid, resolve);
        host.send(pid, Object.assign({ op: 'sask', sid, pa: k.pubB64, n: meName() }, aw ? { aw } : {}));
        setTimeout(() => { if (swapWaits.get(sid) === resolve) { swapWaits.delete(sid); resolve(null); } }, 2 * (T().MYROOM_TICK_MS || 0));
      });
      if (!w || !(await wordOk(w, 'swap|' + sid, pid, host.now()))) return { err: 'noanswer' };
      // In a room made for a call with someone who was no contact (I made it, I hold its key): that room becomes ours.
      const ad = !!(host.owner() && isFresh(room, v) && hostSecret(room, v));
      const K = ad ? hostSecret(room, v) : randHex(32), pp = [k.pubB64, w.pub];
      const to = ad ? roomKey(room, v) : roomKey(await privName(K, pp), (await net().edKeysFromSeedHex(K)).verifier);
      const at = RKX.exec(to);
      const kw = await signWord(seed, to, host.myId(), host.now());
      let c = null; const m = opts.share ? mine() : null;
      if (m) { const MK = hostSecret(m.room, m.v); if (MK) { const r = await mint(MK, m.room, m.v, label, { bind: w.pub }); noteIssued(m.room, m.v, r.id, label, r.exp, w.pub); c = r.c; } }
      swaps.set(sid, { pid, label, K, seed, pp, pub: k.pubB64, go: !!opts.go && !ad, at, ad, inv: opts.inv || '', ak: opts.ak || '' });
      const bt = myBt();
      host.send(pid, Object.assign({ op: 'sroom', sid, to, pk: K, pp, w: kw, n: meName() }, bt ? { bt } : {}, c ? { c } : {}, opts.go && !ad ? { go: 1 } : {}, ad ? { ad: 1 } : {}));
      emit({ type: 'swapping', pid, name: label });
      return { sid, to };
    }
    // The other side's Save: our private room is kept (with my fresh member key), and my personal-room card if I share it.
    async function swapSave(sid, name, share) {
      const p = pendSw.get(sid); if (!p || !p.offer) return false;
      pendSw.delete(sid);
      const o = p.offer;
      const rec = await keepPrivate(o.pk, o.pp, p.pub, name, p.seed, o.ad ? room : ''); if (!rec) return false;
      setBt(rec.room, rec.v, o.bt);
      await ensureMine(meName()).catch(() => null);   // a contact rings me at my bell tower: I have one from now on
      ringDefault();
      if (p.auto) {   // my invite, accepted: the pending card goes (spent), the room remembers which invite made it
        writeJson(KEY.priv, privates().map((x) => (roomKey(x.room, x.v) === roomKey(rec.room, rec.v) ? Object.assign({}, x, { via: p.auto }) : x)));
        const c = contactFor(room, v); if (c && c.inv && c.id === p.auto) forget(room, v);
        linkCard = null; try { root.sessionStorage.removeItem(SS); } catch (e) {}
        ensureMine(meName()).catch(() => null); ringDefault();
        if (call) { call.state = 'connected'; emit({ type: 'call', call }); }
      }
      if (o.card) keep(Object.assign({}, o.card, { name }));
      const bt = myBt();
      host.send(p.pid, Object.assign({ op: 'sdone', sid }, bt ? { bt } : {}));   // first: the giver then keeps my card (below) under the name it gave me
      const m = share ? mine() : null;
      if (m) { const MK = hostSecret(m.room, m.v); if (MK) { const r = await mint(MK, m.room, m.v, name, { bind: p.pa }); noteIssued(m.room, m.v, r.id, name, r.exp, p.pa); host.send(p.pid, { op: 'card', c: r.c, nb: 1, from: meName() }); } }
      emit({ type: 'swap-saved', name, invite: !!p.auto });
      if (o.go) emit(Object.assign({ type: 'go', room: rec.room, v: rec.v, label: name, priv: true }, p.auto ? { quiet: true } : {}));   // by an invite: I arrive muted
      return true;
    }
    function swapNo(sid) { const p = pendSw.get(sid); if (!p) return; pendSw.delete(sid); host.send(p.pid, { op: 'sno', sid }); }
    const swapNamed = new Map();   // pid -> the name I gave them at a swap that completed (their card back is kept under it)
    const given = new Set();   // people I gave my card back to in this meeting
    const keyWaits = new Map(); // pid|room -> a wait for that person's key word for that room (askKey)
    // "Private room with <person>": both are here, so no ring is needed. The person proves their My Room key; our pair room
    // is found (or minted, with the card swap first: bound cards both ways); they are asked to it with its key and my
    // key word for it; their Join takes both there.
    const asking = new Map();   // pid -> the private room I asked them to
    const pasks = new Map();    // pid -> an ask to a private room I may Join
    // findPrivate(pid) -> { rec } (the private room we both hold, proved by its member key), { rec: null } (they hold none of
    // mine) or null (no answer: an older page, which cannot say).
    const finds = new Map();   // nonce -> resolve
    const blind = async (n, r) => (await sha256hex('gifos-pfind|' + n + '|' + r)).slice(0, 24);
    function oneToOne() { return privates().filter((x) => x.pubs.length === 1 && hostSecret(x.room, x.v)).sort((a, b) => Math.max(+b.last || 0, +b.at || 0) - Math.max(+a.last || 0, +a.at || 0)).slice(0, 100); }
    async function findPrivate(pid) {
      const cands = oneToOne(); if (!cands.length) return { rec: null };
      const n = randHex(8), hs = []; for (const c of cands) hs.push(await blind(n, roomKey(c.room, c.v)));
      const m = await new Promise((resolve) => {
        finds.set(n, resolve);
        host.send(pid, { op: 'pfind', n, h: hs });
        setTimeout(() => { if (finds.get(n) === resolve) { finds.delete(n); resolve(null); } }, 2 * (T().MYROOM_TICK_MS || 0));
      });
      if (!m) return null;
      const rec = Number.isInteger(m.i) && cands[m.i];
      if (!rec) return { rec: null };
      const w = m.w, o = w && w.pub === rec.pubs[0] ? await wordOk(w, roomKey(rec.room, rec.v), pid, host.now()) : null;
      return o && o.c === n ? { rec } : { rec: null };
    }
    async function privateWith(pid, name) {
      // Our private room: found by its member key, never by name. I send a blinded id of each of my one-to-one private rooms;
      // the person's page answers for the one it holds with a word signed by its member key there, which I check against
      // that room's member. Two contacts with the same name are two rooms with two keys. No answer = an older page (below).
      const found = await findPrivate(pid);
      const known = found && found.rec ? [found.rec] : [];
      if (known.length === 1) {
        const rec = known[0], to = roomKey(rec.room, rec.v), kw = await myWord(rec); if (!kw) return { err: 'nokey' };
        asking.set(pid, to);
        host.send(pid, { op: 'pask', to, w: kw, n: meName() });
        emit({ type: 'asking', pid, name, to });
        return { to };
      }
      if (found) { const r = await swap(pid, name, { go: true }); return r && r.err ? { err: 'noroom' } : r; }   // they hold none of mine
      const k = await myKey(); if (!k) return { err: 'nomine' };
      const w = await askKey(pid, roomKey(k.room, k.v));
      if (!w || !(await keyWordOk(w, k.room, k.v, pid, host.now()))) return { err: 'noroom' };
      let rec = pairWith(w.pub);
      if (!rec || !issuedTo(w.pub)) { await give(pid, name); rec = pairWith(w.pub); }   // the swap first (it mints the pair room)
      if (!rec) return { err: 'nopair' };
      const to = roomKey(rec.room, rec.v), PK = hostSecret(rec.room, rec.v);
      const kw = await keyWord(rec.room, rec.v, host.myId(), host.now()); if (!PK || !kw) return { err: 'nokey' };
      asking.set(pid, to);
      host.send(pid, { op: 'pask', to, pk: PK, pp: [k.pub, w.pub], w: kw, n: meName() });
      emit({ type: 'asking', pid, name, to });
      return { to };
    }
    async function privateJoin(pid, name) {
      const a = pasks.get(pid); if (!a) return false;
      pasks.delete(pid);
      if (a.mine) { host.send(pid, { op: 'pgo', to: a.to }); emit({ type: 'go', room: a.mine.room, v: a.mine.v, label: a.mine.name || name || a.n, priv: true }); return true; }
      const k = await myKey(); if (!k) return false;
      const rec = await keepPrivate(a.pk, a.pp, k.pub, name || a.n); if (!rec || roomKey(rec.room, rec.v) !== a.to) return false;
      if (!issuedTo(a.other)) await give(pid, name || a.n);   // bound cards both ways
      host.send(pid, { op: 'pgo', to: a.to });
      emit({ type: 'go', room: rec.room, v: rec.v, label: name || a.n, priv: true });
      return true;
    }
    function privateNo(pid) { pasks.delete(pid); host.send(pid, { op: 'pno' }); }

    // An invite link to My Room (the in-meeting "Invite by link instead"): opening it ends in the same swap.
    async function linkFor(label, origin) { return invite(label, String(host.myName() || ''), origin); }

    // A calendar note on this private room. Only a seat that has proved a member key is answered; anyone else is a
    // dead number (no reply, no event). The same id in this visit is answered again and told to the page once.
    const calSeen = new Set();
    const calRate = new Map();   // pid -> times a note was taken, inside the recent window
    const calWait = new Map();   // id -> { finish, timer } while this page waits for calok
    const calPeer = (pid) => !!(privFor(room, v) && proved.has(pid) && pid !== host.myId());
    function onCal(pid, m) {
      if (!calPeer(pid)) return;
      const id = String(m.id || '');
      if (!/^[a-f0-9]{16}$/.test(id)) return;
      if (m.op === 'calok') {
        const w = calWait.get(id); if (!w) return;
        calWait.delete(id); root.clearTimeout(w.timer); w.finish(true);
        rx.calok = (rx.calok || 0) + 1;
        return;
      }
      if (m.kind !== 'request' && m.kind !== 'reply' && m.kind !== 'cancel' && m.kind !== 'app') return;
      if (typeof m.ics !== 'string' || m.ics.length > CAL_ICS_MAX) return;
      const now = host.now();
      const win = (T().CAL_RX_WINDOW_MS || 0);
      let times = (calRate.get(pid) || []).filter((t) => now - t < win);
      if (times.length >= (T().CAL_RX_PER_MIN || 0)) { calRate.set(pid, times); return; }
      times.push(now); calRate.set(pid, times);
      host.send(pid, { op: 'calok', id });
      rx.cal = (rx.cal || 0) + 1;
      if (calSeen.has(id)) return;
      calSeen.add(id);
      if (calSeen.size > 200) calSeen.delete(calSeen.values().next().value);
      emit({ type: 'cal', pid, id, kind: m.kind, ics: m.ics, room, v });
    }
    // calSend(kind, ics, id?) -> true once a proved member answers calok, false when none is here or the wait ends.
    function calSend(kind, ics, id) {
      return new Promise((resolve) => {
        if (kind !== 'request' && kind !== 'reply' && kind !== 'cancel' && kind !== 'app') { resolve(false); return; }
        const body = String(ics == null ? '' : ics);
        if (body.length > CAL_ICS_MAX) { resolve(false); return; }
        const cid = id && /^[a-f0-9]{16}$/.test(id) ? id : randHex(8);
        const peers = Array.from(proved.keys()).filter((pid) => calPeer(pid));
        if (!peers.length) { resolve(false); return; }
        let done = false;
        const finish = (ok) => { if (done) return; done = true; calWait.delete(cid); resolve(!!ok); };
        const timer = root.setTimeout(() => finish(false), (T().MYROOM_TICK_MS || 0) * 8);
        calWait.set(cid, { finish, timer });
        for (const pid of peers) host.send(pid, { op: 'cal', id: cid, kind, ics: body });
      });
    }

    const rx = {};   // My Room frames received, by op (state(): a stranger's calendar note is not one of them)
    async function onMsg(pid, m) {
      if (idCopy && m && typeof m.op === 'string' && m.op.slice(0, 2) === 'id') return idCopy.onMsg(pid, m);
      if (m && m.op === 'sy') { if (syncPart) syncPart.onMsg(pid, m); return; }
      if (!hosted || !m || typeof m.op !== 'string') return;
      if (m.op === 'cal' || m.op === 'calok') { onCal(pid, m); return; }
      rx[m.op] = (rx[m.op] || 0) + 1;
      try {
        if (m.op === 'card' && host.owner() && m.p) return await onCardShown(pid, m);
        if (m.op === 'bring' && host.owner()) return await onBring(pid, m);
        if (m.op === 'bask' && host.owner() && (isMine(room, v) || freshHint) && /^[a-f0-9]{16}$/.test(String(m.n || ''))) { sendSigned(pid, 'bok', { n: m.n }); return; }
        if (m.op === 'bok' && !host.owner() && basked.has(pid)) {
          const o = await host.verifyAdm(m.w, 'mrbok');
          if (o && o.to === String(host.myId()) && o.n === basked.get(pid).n) { hostOk.add(pid); told.delete(pid); if (freshTk) showTk(pid); else if (inviteVia) showBring(pid).catch(() => {}); }
          return;
        }
        if (m.op === 'tk' && host.owner()) {   // the knocker my Answer sent here shows its ticket: in, through the waiting room
          if (freshHint && m.tk === freshHint.tk) freshNames.set(pid, String(freshHint.label || '').replace(/ \(card\)$/, '').slice(0, 40));   // named by the label I wrote on the card, held or already in
          if (freshHint && m.tk === freshHint.tk && host.held(pid)) { host.label(pid, String(freshHint.label || 'Guest').slice(0, 40)); host.admit(pid); emit({ type: 'fresh-in', pid, label: freshHint.label }); }
          return;
        }
        if (m.op === 'bt') {   // the other member of our room of two: where their bell tower is
          const rec = privFor(room, v);
          if (rec && rec.pubs.length === 1 && proved.has(pid) && !listeners2.has(pid) && proved.get(pid) === rec.pubs[0]) setBt(room, v, { room: m.room, v: m.v });
          return;
        }
        if (m.op === 'bell') {
          // A handle is taken for this room only from a seat that proved a member key here (a private room) or proved
          // the host key (my card's room), or for the room of a card this person just handed me.
          if (!GifOS.bell) return;
          // A ring session: the bellman that proved my bell tower's host key hands me its handle for our room of two (the
          // handle itself is signed with that room's host key, which only its members hold).
          if (inviteVia && hostOk.has(pid)) { const iv = RKX.exec(inviteVia); if (iv) await GifOS.bell.take(m, iv[1], iv[2]); return; }
          if ((privFor(room, v) ? proved.has(pid) : host.isHost(pid))) await GifOS.bell.take(m, room, v);
          else if (privFor(room, v)) bellWait.set(pid, m);   // its key word may still be on the way: taken once it proves
          else if (cardFrom.has(pid)) { const at = RKX.exec(cardFrom.get(pid)) || [0, '', '']; await GifOS.bell.take(m, at[1], at[2]); }
          return;
        }
        if (m.op === 'keyask' && typeof m.r === 'string') {   // someone here is handing me a card: my room's key word, for that room only
          const at = RKX.exec(m.r); if (!at) return;
          const pr = privFor(at[1], at[2]);
          if (pr) { if (m.r === roomKey(room, v)) { const w = await myWord(pr); if (w) host.send(pid, { op: 'key', w }); } return; }   // a private room's word, only inside it
          const w = await keyWord(at[1], at[2], host.myId(), host.now()); if (w) host.send(pid, { op: 'key', w });
          return;
        }
        if (m.op === 'key' && m.w && typeof m.w.sp === 'string') {
          let r = ''; try { r = String(JSON.parse(m.w.sp).room || ''); } catch (e) {}
          const wk = pid + '|' + r;
          if (keyWaits.has(wk)) { const f = keyWaits.get(wk); keyWaits.delete(wk); f(m.w); return; }
          if (r === roomKey(room, v)) await onKeyWord(pid, m.w);   // a private room's door
          return;
        }
        if (m.op === 'sask' && typeof m.sid === 'string' && /^[a-f0-9]{16}$/.test(m.sid) && typeof m.pa === 'string' && m.pa.length <= 64) {
          if (pendSw.size >= 8) pendSw.delete(pendSw.keys().next().value);   // a fresh key per ask, kept in memory only until saved
          const seed = randHex(32), k = await net().edKeysFromSeedHex(seed);
          let auto = '';   // the swap my invite asked for, from the page that holds this room's key (the invite's giver)
          if (m.aw && !host.owner()) { const o = await host.verifyAdm(m.aw, 'mrsask').catch(() => null), mc = myCard(); if (o && o.to === String(host.myId()) && o.sid === m.sid && mc && mc.inv && mc.inv === o.card) auto = mc.inv; }
          pendSw.set(m.sid, { pid, seed, pub: k.pubB64, pa: m.pa, n: String(m.n || '').slice(0, NAME_MAX()), auto });
          host.send(pid, { op: 'sack', sid: m.sid, w: await signWord(seed, 'swap|' + m.sid, host.myId(), host.now()) });
          return;
        }
        if (m.op === 'door' && m.w && !host.owner()) {   // the owner tells me it is here (I sat down before it came): an invite is shown there
          const mc = myCard(); if (!mc || !mc.inv) return;
          const o = await host.verifyAdm(m.w, 'mrdoor'); if (!o || o.to !== String(host.myId())) return;
          heldAt.add(pid); showCard(pid).catch(() => {});
          return;
        }
        if (m.op === 'sack' && swapWaits.has(m.sid)) { const f = swapWaits.get(m.sid); swapWaits.delete(m.sid); f(m.w); return; }
        if (m.op === 'sroom' && pendSw.has(m.sid) && pendSw.get(m.sid).pid === pid && PK_RE.test(String(m.pk || '')) && Array.isArray(m.pp) && m.pp.length === 2) {
          const p = pendSw.get(m.sid), pp = m.pp.map(String), at = RKX.exec(String(m.to || ''));
          if (!at || pp.indexOf(p.pub) < 0 || pp.indexOf(p.pa) < 0 || p.pub === p.pa) return why(pid, 'swap-keys');
          // ad: the room we are both in becomes ours (its name is the room's, not one minted from K); else a minted room.
          const adOk = !!m.ad && at[1] === room && at[2].toLowerCase() === v;
          if ((!adOk && (await privName(m.pk, pp)) !== at[1]) || (await net().edKeysFromSeedHex(m.pk)).verifier !== at[2].toLowerCase()) return why(pid, 'swap-room');
          if (!m.w || m.w.pub !== p.pa || !(await wordOk(m.w, roomKey(at[1], at[2]), pid, host.now()))) return why(pid, 'swap-word');
          let card = null;
          if (m.c) { try { const ca = RKX.exec(JSON.parse(m.c.sp).room); const o = ca && (await check(m.c, ca[1], ca[2])); if (o && o.b && o.cpub === p.pub) card = { room: ca[1], v: ca[2].toLowerCase(), token: b64u(JSON.stringify([m.c.sp, m.c.sig, m.c.pub])), id: o.id, exp: o.exp, bound: true }; } catch (e) { card = null; } }
          p.offer = { pk: m.pk, pp, to: m.to, card, go: !!m.go, ad: adOk, bt: btOk(m.bt) ? m.bt : null };
          if (p.auto) { const mc = myCard(); await swapSave(m.sid, (mc && mc.from) || p.n || 'Contact', false); return; }   // my invite: saved without asking again
          emit({ type: 'swap', pid, sid: m.sid, name: p.n || String(m.n || '').slice(0, NAME_MAX()) || 'Someone', shares: !!card });
          return;
        }
        if (m.op === 'sdone' && swaps.has(m.sid) && swaps.get(m.sid).pid === pid) {
          const s2 = swaps.get(m.sid); swaps.delete(m.sid);
          const rec = await keepPrivate(s2.K, s2.pp, s2.pub, s2.label, s2.seed, s2.ad ? room : '');
          if (rec) { setBt(rec.room, rec.v, m.bt); ringDefault(); }
          swapNamed.set(pid, s2.label);
          if (s2.inv) { updateIssued(s2.inv, { used: { ak: s2.ak, name: s2.label, at: Date.now() } }); invSwaps.delete(s2.inv); }   // the invite is spent
          emit({ type: 'swap-done', pid, name: s2.label, invite: !!s2.inv });
          if (rec && s2.go) emit({ type: 'go', room: rec.room, v: rec.v, label: s2.label, priv: true });
          return;
        }
        if (m.op === 'sno' && swaps.has(m.sid) && swaps.get(m.sid).pid === pid) { swaps.delete(m.sid); emit({ type: 'asked-no', pid }); return; }
        if (m.op === 'pfind' && /^[a-f0-9]{16}$/.test(String(m.n || '')) && Array.isArray(m.h) && m.h.length <= 100) {   // a person asks which of their one-to-one rooms I hold
          const mineP = oneToOne(); let i = -1, hit = null;
          for (const rec of mineP) { const b = await blind(m.n, roomKey(rec.room, rec.v)); const j = m.h.indexOf(b); if (j >= 0) { i = j; hit = rec; break; } }
          const mk = hit ? await memberOf(hit) : null;
          host.send(pid, mk ? { op: 'pfound', n: m.n, i, w: await signWord(mk.seed, roomKey(hit.room, hit.v), host.myId(), host.now(), { c: m.n }) } : { op: 'pfound', n: m.n, i: -1 });
          return;
        }
        if (m.op === 'pfound' && finds.has(m.n)) { const f = finds.get(m.n); finds.delete(m.n); f(m); return; }
        if (m.op === 'pask' && typeof m.to === 'string' && !m.pk && m.w) {   // our private room, asked by its member key word
          const at = RKX.exec(m.to), rec = at && privFor(at[1], at[2]); if (!rec) return;
          if (rec.pubs.indexOf(m.w.pub) < 0 || !(await wordOk(m.w, m.to, pid, host.now()))) return;
          pasks.set(pid, { to: m.to, mine: rec, n: String(m.n || '').slice(0, NAME_MAX()) });
          emit({ type: 'pask', pid, name: rec.name || String(m.n || '').slice(0, NAME_MAX()) || 'Someone' });
          return;
        }
        if (m.op === 'pask' && typeof m.to === 'string' && PK_RE.test(String(m.pk || '')) && Array.isArray(m.pp) && m.pp.length === 2) {
          const k = await myKey(); if (!k || m.pp.indexOf(k.pub) < 0) return;
          const other = String(m.pp.find((x) => x !== k.pub) || ''), at = RKX.exec(m.to); if (!at || !other) return;
          if (!m.w || m.w.pub !== other || !(await keyWordOk(m.w, at[1], at[2], pid, host.now()))) return;   // the asker holds that key, here, now
          if ((await privName(m.pk, m.pp.map(String))) !== at[1] || (await net().edKeysFromSeedHex(m.pk)).verifier !== at[2].toLowerCase()) return;
          pasks.set(pid, { to: m.to, pk: m.pk, pp: m.pp.map(String), other, n: String(m.n || '').slice(0, NAME_MAX()) });
          emit({ type: 'pask', pid, name: String(m.n || '').slice(0, NAME_MAX()) || 'Someone' });
          return;
        }
        if (m.op === 'pgo' && asking.get(pid) === m.to) {
          asking.delete(pid);
          const at = RKX.exec(m.to); const rec = at && privFor(at[1], at[2]);
          if (rec) emit({ type: 'go', room: rec.room, v: rec.v, label: rec.name, priv: true });
          return;
        }
        if (m.op === 'pno' && asking.has(pid)) { asking.delete(pid); emit({ type: 'asked-no', pid }); return; }
        if (m.op === 'gkey' && host.owner() && pendingGo && pendingGo.pid === pid && m.to === pendingGo.to && PK_RE.test(String(m.pk || '')) && Array.isArray(m.pp)) {
          const pp = m.pp.map(String), mineAt = pp.findIndex((x) => !!seedFor(x, mk));   // my key in the roster: the one the caller knows me by
          if (mineAt < 0) return;
          const g = pendingGo; pendingGo = null;
          // My set index: the caller (roster first) by the key I know it by (its proved ring); others as named until matched here.
          const others = pp.filter((x, i) => i !== mineAt), set = others.map((x) => (x === pp[0] && g.by ? g.by : x));
          const rec = await keepPrivate(m.pk, pp, pp[mineAt], g.label, seedFor(pp[mineAt], mk), '', set);
          const ok = !!rec && roomKey(rec.room, rec.v) === g.to;
          emit({ type: 'go', room: g.room, v: g.v, label: g.label, priv: ok });
          return;
        }
        if (m.op === 'card' && m.c && ((m.s && typeof m.s === 'string') || m.nb === 1)) {
          // A new card for me, for the room its signed statement names (this room's host hands out this room's cards; a
          // caller hands back a card to its own room). It checks itself; the person decides whether to keep it.
          let at = null; try { at = RKX.exec(JSON.parse(m.c.sp).room); } catch (e) { at = null; }
          if (!at || isMine(at[1], at[2])) return;
          const tok = b64u(JSON.stringify(m.s ? [m.c.sp, m.c.sig, m.c.pub, m.s] : [m.c.sp, m.c.sig, m.c.pub]));
          const f = await readCard(tok, at[1], at[2]); if (!f) return;
          cardFrom.set(pid, roomKey(at[1], at[2]));   // its doorbell handle may follow
          if (f.bound && PK_RE.test(String(m.pk || '')) && Array.isArray(m.pp) && m.pp.length === 2) f.pair = { pk: m.pk, pp: m.pp.map(String) };   // our pair room, kept when the card is saved
          if (f.bound && swapNamed.has(pid)) { keep(Object.assign({}, f, { name: swapNamed.get(pid) })); emit({ type: 'card-kept', name: swapNamed.get(pid) }); return; }   // a swap's card back: the swap was the consent
          emit({ type: 'offer', card: f, from: String(m.from || '').slice(0, NAME_MAX()), back: !(at[1] === room && at[2] === v) });
          return;
        }
        // A renewal is its own proof: renew() takes only the same card with a later expiry, signed by this room's host key. Who
        // handed it over does not matter, and the host's presence table may reach a page just let in a moment later.
        if (m.op === 'card' && m.c && !m.s && !host.owner()) { if (await renew(room, v, m.c)) emit({ type: 'renewed-mine' }); return; }
        if ((!host.owner() || (call && call.priv)) && call && (m.op === 'ringing' || m.op === 'dec' || m.op === 'missed' || m.op === 'here' || m.op === 'acc' || m.op === 'used')) {
          const o = await host.verifyAdm(m.w, 'mr' + m.op);
          if (!o || o.to !== String(host.myId())) return;
          told.set(pid, 0);                       // that page has my card: no more showing it there
          if (m.op === 'used') {   // my invite was spent: by me (we are connected) or by someone else (it is no use now)
            if (!call.inv || call.state === 'connected' || call.state === 'known' || call.state === 'used') return;
            if (viaInvite(call.inv)) call.state = 'known';
            else { call.state = 'used'; const c = contactFor(room, v); if (c && c.inv && c.id === call.inv) forget(room, v); linkCard = null; try { root.sessionStorage.removeItem(SS); } catch (e) {} }
            emit({ type: 'call', call });
            return;
          }
          // 'here' (the owner is live and saw my card) comes once, often while I am still held: kept, and the call reads
        // answered as soon as I am seated (tick), not only if I already was.
        if (m.op === 'here') { call.here = true; if (call.state === 'waiting' && host.seated()) { call.state = 'answered'; call.answeredAt = host.now(); emit({ type: 'call', call }); } return; }
          if (call.state === 'answered') return;   // a word still on its way from before the answer changes nothing
          if (m.op === 'acc' && String(o.c || '') !== callId) return;   // an accept for another call (a replay) is nothing
          call.state = m.op === 'ringing' ? 'ringing' : m.op === 'dec' ? 'declined' : m.op === 'acc' ? 'accepted' : 'noanswer';
          if (m.op === 'ringing') call.ringSeen = true;
          emit({ type: 'call', call });
          if (m.op === 'acc' && !invite && TO_RE.test(String(o.go || '')) && /^[a-f0-9]{16}$/.test(String(o.tk || ''))) {   // a room made for this call
            const at = RKO.exec(String(o.go));
            if (at && at[2]) { try { root.sessionStorage.setItem('gifos_mr_tk.' + o.go, o.tk); } catch (e) {} emit({ type: 'go', room: at[1], v: at[2].toLowerCase(), label: call.label, priv: false }); }
          }
          if (m.op === 'acc' && invite) {
            const at = RKX.exec(invite), rec = at && privFor(at[1], at[2]);
            if (inviteGk && rec) {   // the owner's page has just signed 'acc' with its room key: now, and only now, the group's key
              const PK = hostSecret(rec.room, rec.v), meKey = rec.mepub || (mk && mk.pub);
              if (meKey && PK) host.send(pid, { op: 'gkey', to: invite, pk: PK, pp: membersOf(rec, meKey) });
            }
            if (inviteGo && rec) emit({ type: 'go', room: rec.room, v: rec.v, label: call.label, priv: true });
          }
        }
      } catch (e) {}
    }
    // A card the address carried: kept for this visit (it rings with it), offered to Contacts.
    async function takeLinkCard(token) {
      if (!hosted || !token) return null;
      token = await expandShort(token, room, v);   // a short link's card, spelled as every stored card is (cut short: '')
      // A card to a room this device holds the host key of is my own card (my invite, opened on this device or on another
      // device of mine that follows my identity): it is nobody's contact. Nothing is kept and nothing knocks; I am told.
      if (hostSecret(room, v)) { let inv = false; try { const t = parseToken(token); inv = !!(t && JSON.parse(t.c.sp).inv); } catch (e) {} emit({ type: 'own-card', inv }); return null; }
      const f = await readCard(token, room, v);
      if (!f) { emit({ type: 'bad-card' }); return null; }   // cut short on the way, edited, or run out: said, never a silent plain visit
      if (f.inv) {   // an invite: kept as a pending contact (no question: opening it was the yes), with my asker key for it
        const known = viaInvite(f.id);
        if (known) { emit({ type: 'invite-known', name: known.name || f.from, room: known.room, v: known.v }); return f; }
        const was = contactFor(room, v);
        const ak = was && was.inv && was.id === f.id && PK_RE.test(String(was.ak || '')) ? was.ak : randHex(32);
        keep(Object.assign({}, f, { ak, name: f.from || room }));
        ringDefault();
        mineLater = true;   // my personal room is made silently once I have said my name
        emit({ type: 'invite', name: f.from || room });
        return f;
      }
      const t = parseToken(token);
      linkCard = { token, seed: t.seed, c: t.c, name: (contactFor(room, v) || {}).name || room };
      try { root.sessionStorage.setItem(SS, token); } catch (e) {}
      emit({ type: 'offer', card: f, from: '', fromLink: true });
      return f;
    }
    function save(f, name) {
      const c = keep(Object.assign({}, f, { name }));
      if (f.pair) myKey().then((k) => (k ? keepPrivate(f.pair.pk, f.pair.pp, k.pub, name) : null)).catch(() => null);
      if (f.room !== room || String(f.v) !== v) return c;   // a card to another room (a card back): this call's label stays
      if (linkCard && linkCard.token === f.token) { linkCard = null; try { root.sessionStorage.removeItem(SS); } catch (e) {} }   // kept in Contacts now: one copy
      if (call) { call.label = c.name; emit({ type: 'call', call }); } return c; }

    return {
      on: (f) => { listeners.push(f); if (lastOffer) { const o = lastOffer; lastOffer = null; try { f(o); } catch (e) {} } return () => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; },
      onMsg, onHeld, onSeatHeld, tick, answer, decline, give, linkFor, takeLinkCard, save, privateWith, privateJoin, privateNo, swap, swapSave, swapNo, calSend,
      isPrivate: () => !!privFor(room, v), proved: (pid) => proved.has(pid),
      // What this room is called on screen: a private room by its people ("Our private room · Ada"), never its address.
      title: () => { const rec = hosted ? privFor(room, v) : null; return rec ? 'Our private room · ' + (rec.name || (rec.pubs.length > 1 ? (rec.pubs.length + 1) + ' people' : 'them')) : ''; },
      // What this page's ring sessions heard at the bell towers it rang (the view's): this page's call state.
      // 'out': this page is a call (its ring sessions are knocking at their bell towers): the Doorbell is pressed now too;
      // 'pressed': the same, pressed already by the page where Call was tapped.
      ringNote: (st) => { if (st === 'pressed') { belled = true; st = 'out'; } if (st === 'out') { callOut = true; if (call && !call.out) { call.out = true; emit({ type: 'call', call }); } const rec = hosted && !listening() ? privFor(room, v) : null; if (rec) bellPress(rec, host.now()); return; } if (!call || call.state === 'answered' || call.state === st || !/^(ringing|declined|noanswer)$/.test(st)) return; call.state = st; if (st === 'ringing') call.ringSeen = true; emit({ type: 'call', call }); },
      bellNow,
      roleOf, getsMedia: (pid) => getsMedia(roleOf(pid)),
      // The door stays silent to this knocker (no "held" word, no waiting-room entry): a private room's unproved knocker.
      // ...and a listener at a person's page: it is never let in (no waiting-room entry either); it hears only key words.
      quiet: (pid) => !!(hosted && privFor(room, v) && (!proved.has(pid) || (!listening() && listeners2.has(pid)))),
      drop: (pid, w) => why(pid, w),
      identity: idCopy,
      people: () => host.people(), gaveTo: (pid) => given.has(pid), hostIds: () => host.hosts(), myName: () => String(host.myName() || ''),
      state: () => ({ room, v, owner: !!host.owner(), mine: isMine(room, v), standby, live: !!(hosted && host.live()), whys: Array.from(whys), call: call ? Object.assign({}, call) : null, rings: Array.from(rings, ([pid, r]) => ({ pid, label: r.label, at: r.at, to: r.to || '', pair: !!r.pair, ask: !!r.ask, here: !!r.here, for: r.for || '', others: r.others || 0, live: !!r.live })), holdsCard: !!myCard(), priv: !!privFor(room, v), proved: Array.from(proved.keys()), pasks: Array.from(pasks.keys()), asking: Array.from(asking.values()), pendingGo: !!pendingGo, listening: listening(), listeners: Array.from(listeners2), bring: inviteVia ? { via: inviteVia, to: invite } : null, fresh: !!freshHint, tk: !!freshTk, rx: Object.assign({}, rx) }),
    };
  }

  GifOS.meetMyRoom = {
    KEY, make, mint, mintFor, check, parseToken, expandShort, prove, proofOk, myKey, keyWord, keyWordOk, sealLabel, openLabel, readCard, renew,
    mine, isMine, create, createHosted, adopt, hosted, stayOn, setStay,
    contacts, contactFor, keep, forget, rename, issued, revoke, revoked, missed, noteMissed, clearMissed, cardLink, roomKey,
    privName, privates, privFor, pairWith, keepPrivate, mintPrivate, contactPub, issuedTo, cutPrivate, cardIn, memberOf, signWord, wordOk,
    roomFor, roomForMint, setBt, myBt, freshCalls, isFresh, blindTo, touchPrivate, useStore, dropMine, invite, ensureMine, viaInvite, updateIssued, seatRoles,
    personName, setPersonName,
  };
  GifOS.seatRoles = seatRoles;
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.meetMyRoom;
})(typeof window !== 'undefined' ? window : globalThis);
