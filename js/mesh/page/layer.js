/*
 * layer.js: the page surface over the ported Seat (port plan §5.2 item 1).
 *
 * The sim's seat has no gossip lane, no app leaf (names, devices, app ads),
 * no string peer ids and no page view. This layer carries them beside the
 * seat, outside the byte proof, and never feeds a decision:
 *   ids     the seat's ids are integers; a page's are 'k_' + 40 hex. nid()
 *           takes the first 52 bits (env.js nidOf; same order as the string compare), pid()
 *           maps back. Learned from my own id and every peer that hands me a
 *           frame, a greeter blob or a roster line.
 *   view    node.seat for run.html: string peer ids and string cell keys
 *           (net.topo.ckey), the names the old page read. Read-only.
 *   gossip  GSP / GSPS: room-wide and section-scoped app traffic, flooded over
 *           the seat's link peers with dedup, a per-link budget and a re-fan.
 *   leaf    setLeaf: my facts go into the seat's own fields (handT, stageT, stageF, appT, away, refuses, vup, vdn, and
 *           talk through talkSet, L6.2: my own voice-activity verdict), and the
 *           seat folds them up its tree. The seat's digest is the only fold of the room.
 *   facts   what the seat's digest cannot hold: a person's peer id, name and device, an app's ad, a vote's string tag.
 *           They ride beside the seat's digest frames (MW2 `pd`) for the people and tags those frames name, once per
 *           peer and change; roomDigest joins them onto the seat's lists. No frame of its own, no decision reads them.
 * Nothing here touches a pc, a socket or the DOM.
 * Layer: Mesh contract.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};

  // ---- ids -------------------------------------------------------------------------------------------------
  const nameMax = () => (GifOS.link || (typeof require === 'function' ? require('../../core/link.js') : null)).NAME_MAX;   // trims, never refuses: an older page may send more
  const envIds = () => GifOS.meshPageEnv || (typeof require === 'function' ? require('./env.js') : null);
  function makeIds() {
    const n2p = new Map();
    function nid(p) {
      if (typeof p !== 'string' || !p) return -1;
      const v = envIds().nidOf(p);   // the env's map: a k_ identity's first 52 bits (no collision handling)
      if (!n2p.has(v)) n2p.set(v, p);
      return v;
    }
    const pid = (n) => (n == null || n < 0 ? null : (n2p.has(n) ? n2p.get(n) : null));
    return { nid, pid, learn: nid, size: () => n2p.size };
  }

  // ---- the leaf beside the sim's leaf (G9 display facts) ---------------------------------------------------------
  // 0.9.24 js/mesh.js:253-261 (run.html's myStatus.app shape)
  const STR = (x, n) => typeof x === 'string' && x.length <= n;
  const AD_STR = ['s', 'k', 'relay', 'name', 'pk', 'byName', 'from'], AD_BOOL = ['mesh', 'audio', 'keep'];   // an ad with a field not named here is refused whole: name each field pushLeaf (js/core/meeting.js) sends
  const saneAd = (a) => !!a && typeof a === 'object' && !Array.isArray(a)
    && Object.keys(a).every((k) => AD_STR.indexOf(k) >= 0 || AD_BOOL.indexOf(k) >= 0 || k === 'ts')
    && AD_STR.every((k) => a[k] === undefined || a[k] === null || STR(a[k], 256))
    && AD_BOOL.every((k) => a[k] === undefined || typeof a[k] === 'boolean')
    && (a.ts === undefined || Number.isFinite(a.ts));
  const copyAd = (a) => { const o = {}; for (const k of AD_STR) if (a[k] !== undefined && a[k] !== null) o[k] = a[k]; for (const k of AD_BOOL) if (a[k] !== undefined) o[k] = a[k]; if (a.ts !== undefined) o.ts = a.ts; return o; };
  function cleanLeaf(L, f) {
    const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
    const tags = (a) => (Array.isArray(a) ? Array.from(new Set(a.filter((t) => typeof t === 'string' && t && t.length <= 16))).slice(0, 8) : []);
    if (!f || typeof f !== 'object') return;
    if ('hand' in f) L.hand = Number.isFinite(f.hand) && f.hand > 0 ? f.hand : 0;
    if ('stage' in f) L.stage = Number.isFinite(f.stage) && f.stage > 0 ? f.stage : 0;
    if ('sf' in f) L.sf = Number.isInteger(f.sf) ? f.sf & 7 : 0;
    if ('app' in f) L.app = Number.isFinite(f.app) && f.app > 0 ? f.app : 0;
    if ('ad' in f) L.ad = f.ad && saneAd(f.ad) ? copyAd(f.ad) : null;
    if ('nm' in f) L.nm = str(f.nm, nameMax());   // THE ONE SCREEN-NAME CAP (js/core/link.js)
    if ('dv' in f) L.dv = str(f.dv, 16);
    if ('away' in f) L.away = !!f.away;
    if ('talk' in f) L.talk = !!f.talk;
    if ('muted' in f) L.muted = !!f.muted;     // SUB.11.1: my own status, as my status beat says it
    if ('camOff' in f) L.camOff = !!f.camOff;
    if ('bot' in f) L.bot = !!f.bot;   // the seat's own voluntary bot declaration, as it says it
    if ('host' in f) L.host = !!f.host;   // LAW H.1: my own role claim (a host); it names me first in every cut of the fold's names
    if ('r' in f) L.r = saneRole(f.r) ? copyRole(f.r) : null;   // the signed statement that proves the claim; it rides beside my name
    if ('vup' in f) L.vup = tags(f.vup);
    if ('vdn' in f) L.vdn = tags(f.vdn);
    if ('vab' in f) L.vab = tags(f.vab);
  }
  const newLeaf = () => ({ hand: 0, stage: 0, sf: 0, app: 0, ad: null, nm: '', dv: '', away: false, talk: false, muted: false, camOff: false, bot: false, host: false, r: null, vup: [], vdn: [], vab: [] });
  // A role proof is a signed statement { sp, sig, pub }: the page checks it, this layer only carries it (bounded sizes).
  const saneRole = (r) => !!r && typeof r === 'object' && typeof r.sp === 'string' && r.sp.length > 0 && r.sp.length <= 512 && typeof r.sig === 'string' && r.sig.length > 0 && r.sig.length <= 128 && typeof r.pub === 'string' && r.pub.length > 0 && r.pub.length <= 128;
  const copyRole = (r) => ({ sp: r.sp, sig: r.sig, pub: r.pub });

  const GSP_RATE = 10, GSP_BURST = 200, GSP_SRC_RATE = 2, GSP_SRC_BURST = 80;

  // ---- what the seat's digest cannot hold -------------------------------------------------------------------------------
  // A vote's tag is a device hash, the seat's target an int: hash it, and let the frames that name the int carry the string.
  // The seat's vote has up and dn only, so an abstain on t is an up-vote on a second target, t + AB.
  const AB = '\u0001ab', FACT_FULL = 240, FACTS_MAX = 512;
  const tagInt = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0) % 2147483647; };
  const veOrd = (a, b) => { const ta = a.up + a.dn, tb = b.up + b.dn; return ta !== tb ? tb - ta : (a.tgt < b.tgt ? -1 : a.tgt > b.tgt ? 1 : 0); };
  const arr = (x) => (Array.isArray(x) ? x : []);
  // The digests a seat frame carries (written or wire form; dgEcho only repeats what its receiver wrote).
  const framesDigs = (m) => { const a = []; for (const f of ['dgUp', 'dgPub', 'dgRoot', 'dgSi']) if (m[f] && m[f].at >= 0) a.push(m[f]); for (const e of arr(m.digs)) if (e && e.d) a.push(e.d); return a; };
  function eachName(d, who, tag) {
    const les = (x) => { for (const f of ['hands', 'stage', 'apps', 'talk']) for (const e of arr(x[f])) if (e) who(e.id); };
    les(d); for (const r of arr(d.rows)) if (r) les(r);
    for (const e of arr(d.ppl)) if (e) who(e.id);   // SUB.11: the people a fold names beside a door's count
    for (const v of arr(d.votes)) if (v) tag(v.tgt);
  }

  /**
   * create(o) -> layer
   *   o.peer           my peer id (string)
   *   o.raw()          the ported Seat (or null before build)
   *   o.emit(peer, f)  hand a page frame (GSP / GSPS) to the wire (it signs gossip and sends on the dc)
   *   o.onGossip(src, m, ageTicks, scoped, link) -> false refuses the frame (scoped: 'state' for a status, LAW ST); 'link' refuses only this copy, for the way it came
   *                    (link: the peer whose own proven channel carried it, if any)
   *   o.ckey(c)        the page's string cell key (net.topo.ckey)
   *   o.ownedLinks(c)  topo owned links of a coord (for the section scope)
   *   o.canSend(peer)  my channel to that peer is open (a status copy waiting for its ack goes again only over an open one)
   */
  function create(o) {
    const ids = makeIds();
    const me = o.peer; ids.learn(me);
    const raw = () => o.raw();
    const T = () => { const s = raw(); return s ? s.TICK : 0; };
    const P = (n) => ids.pid(n);

    // ---- view ----------------------------------------------------------------------------------------------
    let occCache = null, occAt = -1, occGen = -1, gen = 0;
    const bump = () => { gen++; };
    function mapCells(m) {   // Map<int cell, int id> -> Map<string ckey, peer>
      const out = new Map(); if (!m) return out;
      for (const [k, v] of m) { const p = P(v); if (p != null) out.set(o.ckey({ pc: Math.floor(k / 65536), r: (k >>> 8) & 0xff, i: k & 0xff }), p); }
      return out;
    }
    function mapTicks(m) { const out = new Map(); if (!m) return out; for (const [k, v] of m) out.set(o.ckey({ pc: Math.floor(k / 65536), r: (k >>> 8) & 0xff, i: k & 0xff }), v); return out; }
    function occView() { const s = raw(); if (!s) return new Map(); if (occCache && occAt === s.TICK && occGen === gen) return occCache; occCache = mapCells(s.occ); occAt = s.TICK; occGen = gen; return occCache; }
    function linkSet(want) { const s = raw(), out = new Set(); if (!s) return out; const a = []; s.linkPeers(a, want); for (const x of a) { const p = P(x); if (p != null && p !== me) out.add(p); } return out; }
    function keepSet() { const s = raw(), out = new Set(); if (!s || !s.keeps) return out; for (const k of s.keeps) if (s.TICK < k.until) { const p = P(k.peer); if (p != null) out.add(p); } return out; }
    const counters = { gspInAll: 0, gspRefused: 0, gspRefusedLink: 0, gspForged: 0, gspDropped: 0, gspStale: 0, stTx: 0, stResent: 0, stPushed: 0, stAckIn: 0, stAckOut: 0, stCopy: 0 };
    const view = {
      id: me,
      get raw() { return raw(); },
      get state() { const s = raw(); return s ? s.state : 0; },
      get hasCoord() { const s = raw(); return !!(s && s.hasCoord); },
      get coord() { const s = raw(); return s && s.hasCoord ? { pc: s.coord.pc, r: s.coord.r, i: s.coord.i } : null; },
      // L4.3.12: the cell my page works in: the one I sit in, or, between the two cells of a swap, the one I stepped out of (I go back to it if my partner stays)
      get stand() { const s = raw(); return s && (s.hasCoord || s.l4Out) ? { pc: s.coord.pc, r: s.coord.r, i: s.coord.i } : null; },
      get stranded() { const s = raw(); return !!(s && s.stranded); },
      get seatedAt() { const s = raw(); return s ? s.seatedAt : -1; },
      get genKey() { const s = raw(); return s ? s.genKey : 0; },
      s1Roster() { const s = raw(); return s ? s.s1Roster().map((e) => ({ k: e.k, v: P(e.v) })).filter((e) => e.v != null) : []; },   // the reload tree memory (run.html saveTreeMem)
      get TICK() { return T(); },
      get env() { return { TICK: T() }; },
      get occ() { return occView(); },
      occGet(k) { return occView().get(k); },
      get live() { const s = raw(); return s ? mapTicks(s.live) : new Map(); },
      get s1seen() { const s = raw(); return s ? mapTicks(s.s1seen) : new Map(); },
      get translost() { const s = raw(); return s ? mapTicks(s.translost) : new Map(); },
      get tlLog() { return []; },
      get probeAck() { const s = raw(); return s ? mapTicks(s.probeAck) : new Map(); },
      get holeSince() { const s = raw(); return s ? mapTicks(s.holeSince) : new Map(); },
      get childOf() { const s = raw(); return s ? mapCells(s.childOf) : new Map(); },
      get roster() { return []; },
      get moving() { const s = raw(); return !!(s && s.moving); },
      get alive() { const s = raw(); return !!(s && !s.dead); },
      get seatTries() { const s = raw(); return s ? s.seatTries : 0; },
      get lastAsked() { const s = raw(); return s ? P(s.lastAsked) : null; },
      get compactMoves() { return 0; },
      goodbye() {},   // the old page's dc-close goodbye hint: the new seat hears pcbye / TRANSLOST through its world
      get forkPaused() { return false; },
      get lastGreeters() { const s = raw(); return s ? Array.from(s.lastGreeters || []).map(P).filter(Boolean) : []; },
      get greetersAt() { const s = raw(); return s ? s.greetersAt : -1; },
      // The seat's link set (owned, E2/E3, L4, L14 roles), as peers; keeps are apart (keepPeers).
      linkPeers() { return linkSet(15); },
      // L48: the rows' folds I hold while I serve them, as the seat's l48Up reads them (read only).
      u2Folds() { const s = raw(), out = [], K = KC(); if (!s) return out; for (const [k, e] of s.u2Rows) { const d = e.dig; if (e.heir < 0 || d.at < 0 || d.rx < 0 || s.TICK - e.at > K.L48_BEAT || s.LT() - d.rx > K.LEASE_T) continue; out.push({ row: Math.floor(k / 2), n: d.n, leased: d.leased, handN: d.handN, hands: d.hands.length, age: s.LT() - d.rx }); } return out; },
      keepPeers() { return keepSet(); },
      // L28: this device is using the pc to that peer, for so many ticks (my end only, budgeted by the seat).
      keepAdd(peer, ticks) { const s = raw(); if (!s || !s.keepAdd) return; const x = ids.nid(peer); if (x >= 0) s.keepAdd(x, ticks); },
      // E2 and E3 as the seat holds them, as peers (read only): the media plane ships over these pcs.
      get u2Id() { const s = raw(); return s && s.hasCoord && s.coord.pc !== 0 && s.u2Id >= 0 && s.u2Id !== s.id ? P(s.u2Id) : null; },   // a seat in Section 1 holds no E2 (the seat clears it there; the guard stays for a tick read before that)
      get u3Id() { const s = raw(); return s && s.hasCoord && s.coord.pc !== 0 && s.u3Id >= 0 && s.u3Id !== s.id ? P(s.u3Id) : null; },
      get u2Hot() { const s = raw(); return !!(s && s.hasCoord && s.coord.pc !== 0 && s.u2Hot); },
      // L14 as the seat holds it, as peers (read only): my branch's temporary uplink, and the heads whose uplink I took.
      get l14Up() { const s = raw(); return s && s.l14Up >= 0 && s.l14Up !== s.id ? P(s.l14Up) : null; },
      // L2.7: my row's head is gone in my own view and I am the row's heir (its lowest live column): its duties are mine
      // until it returns or the cell is refilled. Deep rows: the seat's own headGone; Section 1: the cell empty, dark (the seat's darkMate) or closed.
      get headGoneView() {
        const s = raw(); if (!s || !s.hasCoord || s.state !== 3 || s.coord.i === 0) return false;
        return s.coord.pc !== 0 ? s.headGone() : this.s1HeadGone(s.coord.r);
      },
      // L2.7.1: the head of Section-1 row q is out in my own view: its cell empty, dark (the seat's darkMate: unheard first-hand
      // for 16 ticks, or its transport lost), its pc closed, or a copy it owes me mute in my own reading (L29.5.2). The same word for its row-mates (my row: headGoneView) and for the
      // other rows' heads that mix its row's product: every rook mate of a frozen head reads it within a beat of the others.
      s1HeadOut(q) { const s = raw(); return this.s1HeadGone(q) || (!!s && s.hasCoord && s.state === 3 && s.coord.pc === 0 && this.leadCol(0, q) > 0) || (!!s && s.hasCoord && s.state === 3 && s.coord.pc === 0 && s.l295Mu.has(s.occGet(TP().ckey({ pc: 0, r: q, i: 0 })))); },
      s1HeadGone(q) {
        const s = raw(), tp = TP(); if (!s || !s.hasCoord || s.state !== 3 || s.coord.pc !== 0) return false;
        const hk = tp.ckey({ pc: 0, r: q, i: 0 }), h = s.occGet(hk);
        if (h === s.id) return q === s.coord.r && s.coord.i !== 0;   // a stale cell naming me while I sit elsewhere in the row
        // ...or a holder my member law (LAW M) rules gone: an arbiter's YIELD can hand the cell back to a frozen head my view
        // already ruled gone (the heal raced a column arbiter that still held it fresh), and its stale hearing must not stand
        // the heir down while the heal is retried (tl fix3: the heir shipped nothing for 18 s).
        const E = GifOS.meshConsts.enums;
        return h < 0 || s.darkMate(hk) || s.f.fabricLinkState(s.id, h) === E.LS_CLOSED || (!!s.mSt && s.mSt.get(h) === E.MS_GONE);
      },
      // L29.5: my row's head is out in my own view: gone, or an owed slot of its mute in my own reading, fed by the core's duty
      // watch (Section 1: s1HeadOut says both; deep: headGone, and the seat's headMute). The core's actingHead reads it (read only).
      get headOutView() {
        const s = raw(); if (!s || !s.hasCoord || s.state !== 3 || s.coord.i === 0) return false;
        return s.coord.pc !== 0 ? this.headGoneView || (typeof s.headMute === 'function' && s.headMute()) : this.s1HeadOut(s.coord.r);
      },
      // SUB.13.2.4: a seat on a seat link reaches its holder alone, so it heads nobody for the media (13.10.4: the turn word, which
      // every seat it reaches holds). leadCol: the column that heads a row for it: the head cell, unless a held seat sits there
      // and a plain one in the row. headHeld: that is my row (true at the held head itself too).
      leadCol(pc, r) {
        const s = raw(), tp = TP(); if (!s) return 0;
        const at = (j) => s.occGet(tp.ckey({ pc, r, i: j })), TURN = GifOS.meshConsts.enums.NAT_TURN, h = at(0);
        if (h >= 0 && s.l4NatOf(h) === TURN) for (let j = 1; j < tp.C; j++) { const x = at(j); if (x >= 0 && s.l4NatOf(x) !== TURN) return j; }
        return 0;
      },
      turnWord(pid) { const s = raw(), x = s ? ids.nid(pid) : -1; return x >= 0 && s.l4NatOf(x) === GifOS.meshConsts.enums.NAT_TURN; },   // that seat hangs on a seat link (13.10.4)
      get headHeld() { const s = raw(); return !!s && s.hasCoord && s.state === 3 && this.leadCol(s.coord.pc, s.coord.r) > 0; },
      // The row's heir as my view names it: its lowest live plain column past the head, me included, a held seat only when no other
      // is left (read only).
      rowHeir() {
        const s = raw(), tp = TP(); if (!s || !s.hasCoord || s.state !== 3) return null;
        const TURN = GifOS.meshConsts.enums.NAT_TURN, C = tp.C;
        for (const held of [false, true]) for (let j = 1; j < C; j++) {
          const k = tp.ckey({ pc: s.coord.pc, r: s.coord.r, i: j }), x = j === s.coord.i ? s.id : s.occGet(k);
          if (x >= 0 && (x === s.id || s.firstHandLive(k)) && (s.l4NatOf(x) === TURN) === held) return x === s.id ? me : P(x);
        }
        return null;
      },
      get seatTick() { const s = raw(); return s ? s.TICK : 0; },
      // My branch rides its uplink: my chain up is broken in the seat's own view (L14), or I hold an uplink and my anchor still does not answer (L50.1's own test, the one the uplink was taken on).
      // L50.4.2: my anchor answers (a deep head's owner sits in its cell in my view and answered within two beats): L50.1's test read the other way.
      get anchorAnswers() { const s = raw(); if (!(s && s.hasCoord && s.state === 3 && s.coord.pc !== 0 && s.coord.i === 0)) return false; const oc = s.ownerCoord(); return !!oc && s.occGet(TP().ckey(oc)) >= 0 && s.TICK - s.lastAck < KC().L9_LONE; },
      get l14Cut() { const s = raw(); if (!(s && s.hasCoord && s.state === 3 && s.coord.pc !== 0)) return false; if (s.l14Branch()) return true; if (s.l14Up < 0 || s.coord.i !== 0) return false; const oc = s.ownerCoord(); return !!oc && (s.occGet(TP().ckey(oc)) < 0 || s.TICK - s.lastAck >= KC().L9_LONE); },
      l14Served() { const s = raw(), out = []; if (!s || !s.hasCoord) return out; for (const x of s.l14Served.keys()) { if (!s.l14Serve(x)) continue; const p = P(x); if (p != null && p !== me) out.push(p); } return out; },
      // L53: the knockers at my door that hear the room from me while the door stands; the greeters at whose door I stand (read only).
      doorServed() { const s = raw(), out = []; if (!s || !s.hasCoord || s.state !== 3 || !s.f.fabricDoorServed) return out; for (const x of s.f.fabricDoorServed(s.id)) { const p = P(x); if (p != null && p !== me) out.push(p); } return out; },
      get doorRoom() { const s = raw(); return !!(s && s.f.fabricDoorRoom && s.f.fabricDoorRoom(s.id)); },   // the pcs I hold are inside my class budget: a knocker gets the strip too
      // L53: a link of my own cell feeds me (the media plane's reading, packet by packet): no newcomer any more.
      get doorNew() { const s = raw(); return !!(s && s.l53New); },
      doorFed(by) { const s = raw(); if (!s || !s.l53New || !s.hasCoord || s.state !== 3) return; s.l53New = false; s.l53At = s.TICK; if (s.trace) s.trace('L53-FED', s.id, s.coord, 'by=%d after=%lld', ids.nid(by), s.TICK - s.seatedAt); },
      doorGreeters() { const s = raw(), out = []; if (!s || !s.f.fabricDoorGreeters) return out; for (const x of s.f.fabricDoorGreeters(s.id)) { const p = P(x); if (p != null && p !== me) out.push(p); } return out; },
      u2Heirs() { const s = raw(), out = []; if (!s || !s.hasCoord) return out; for (const e of s.u2Rows.values()) if (s.TICK - e.at <= 40) { const p = P(e.heir); if (p != null && p !== me && out.indexOf(p) < 0) out.push(p); } return out; },
      s1Bridges() { const s = raw(), out = [], K = KC(); if (!s || !s.hasCoord || s.coord.pc !== 0) return out; const add = (x) => { const p = P(x); if (p != null && p !== me && out.indexOf(p) < 0) out.push(p); }; for (const y of s.s1bP) add(y[0]); for (const [x, at] of s.s1bAt) if (s.TICK - at <= K.S1B_FRESH) add(x); return out; },   // L2.15: the far ends of my Section-1 bridges (the stage flood rides them; the receiver keeps the copy parked until its corner goes silent)
      e2Src() { const s = raw(), R = GifOS.meshRoles, Tp = GifOS.meshTopo; if (!s || !s.hasCoord || s.coord.pc === 0 || !R || !Tp) return null; const src = R.e2SrcOf({ pc: s.coord.pc, r: s.coord.r, i: 0 }, (c) => s.occGet(Tp.ckey(c)) >= 0); return src ? P(s.occGet(Tp.ckey(src))) : null; },
      // The old page's door and fork helpers: the new seat runs its own L16 knocker and L8 islands decide.
      heardFrom() {}, answerDoor() {}, chooseFork() { return false; },
      get gspInAll() { return counters.gspInAll; }, get gspRefused() { return counters.gspRefused; },
      get gspForged() { return counters.gspForged; }, get gspDropped() { return counters.gspDropped; }, get gspRefusedLink() { return counters.gspRefusedLink; },
    };

    // ---- gossip ---------------------------------------------------------------------------------------------
    let gseq = Date.now();   /* a gossip id must not repeat across a reload of the same identity: the room still holds the old ones as seen and drops the new as copies */ const gseen = new Map(); let grecent = []; const bkt = new Map();
    // THE NEWEST VERIFIED GOSSIP FROM A SOURCE SETS ITS MARK. gseen forgets a gid after ten minutes (or past 65536
    // entries), so a frame delayed longer than that (a page stalled, then draining its channels) read as new on
    // every page and was flooded again by each of them. A gid is src:seq with seq counting up for the life of the
    // identity (gseq), so a frame this far behind the newest verified seq from its source is minutes old on every
    // path: nothing new, not verified, never passed on. Only a verified newer seq moves the mark.
    const gmark = new Map(); const GMARK_BEHIND = 1024;
    // A COPY REFUSED FOR THE WAY IT CAME IS NOT THE FRAME'S ANSWER. The app may refuse a copy for its channel alone
    // (onGossip -> 'link': room content from an author it does not know, on no member's proven channel). That copy
    // must not mark the gid seen: the same frame handed on by a member over its own channel is the room's, and a
    // seen gid would drop it. What is kept is the (gid, channel) pair, so that channel's later copies are copies
    // (never verified again) while another channel's copy is still heard. It is never forwarded, so it cannot cascade.
    const gref = new Map(); const GREF_MAX = 4096;
    const copyKey = (gid, lk) => gid + '|' + (lk == null ? '' : lk);
    const gseqOf = (gid, src) => +gid.slice(src.length + 1);
    const gstale = (gid, src) => { const mk = gmark.get(src); if (mk === undefined) return false; const n = gseqOf(gid, src); return Number.isFinite(n) && n < mk - GMARK_BEHIND; };
    const gmarkUp = (gid, src) => { const n = gseqOf(gid, src); if (!Number.isFinite(n) || gmark.get(src) > n) return; gmark.set(src, n); if (gmark.size > 4096) gmark.delete(gmark.keys().next().value); };
    // SUB.13.15 A FLOOD CROSSES A SEAT LINK ONCE. A TURN seat's one channel is its seat link: a copy for each of its link peers, and
    // each of theirs for it, all rode that link (carried), several times what the free pool passes. It hears and tells the room
    // through its holder alone: its fan is its holder; a holder's fan has the TURN seats it holds; nobody else fans to a seat that
    // says turn (SUB.13.10.4). A section's own frames below Section 1, where no holder sits, go as before. pc: the frame's section.
    function seatEnds() { const s = raw(), f = s && s.hasCoord ? s.f : null, out = []; if (!f || !f.fabricSeatHolder) return null; out.h = P(f.fabricSeatHolder(s.id)); for (const x of f.fabricSeatPeers(s.id)) out.push(x); return out; }
    function seatFan(out, pc) {
      const s = raw(), e = pc === undefined || pc === 0 ? seatEnds() : null; if (!e) return out;
      if (e.h != null) out = new Set([e.h]);   // (and the seats it holds itself, below: a chain)
      else for (const p of out) { const x = ids.nid(p); if (e.indexOf(x) < 0 && s.l4NatOf(x) === (GifOS.meshConsts ? GifOS.meshConsts : require("../consts.js")).enums.NAT_TURN) out.delete(p); }
      for (const [k, x] of pc === undefined ? e.entries() : s.occ) { const p = P(x); if (p != null && e.indexOf(x) >= 0 && (pc === undefined || Math.floor(k / 65536) === pc)) out.add(p); }
      return out;
    }
    function sectionPeers() {
      const s = raw(), out = new Set(); if (!s || !s.hasCoord) return out;
      for (const olc of o.ownedLinks(s.coord)) { if (olc.pc !== s.coord.pc) continue; const x = s.occ.get(olc.pc * 65536 + olc.r * 256 + olc.i); const p = P(x); if (p != null && p !== me) out.add(p); }
      return seatFan(out, s.coord.pc);
    }
    // Room-wide traffic crosses to the other rooms of the meeting like any connection: the fan is my link peers and the far
    // ends of my joining connections that are up (o.pipes(): the set my seat reads at the start of the tick; a warm standby
    // carries nothing). Ids dedupe; a frame is never sent back to the peer it came from.
    const roomPeers = () => { const out = linkSet(15); if (o.pipes) for (const p of o.pipes()) if (p && p !== me) out.add(p); return seatFan(out); };
    const peersFor = (sc) => (sc !== undefined ? sectionPeers() : roomPeers());
    function frameOf(e) { const f = { t: e.sc !== undefined ? 'GSPS' : 'GSP', gid: e.gid, src: e.src, m: e.m }; if (e.sc !== undefined) f.sc = e.sc; if (e.eph) f.eph = 1; if (e.st) f.st = 1; if (e.nf) f.nf = 1; if (e.s4) f.s4 = e.s4; const ag = (e.ag0 || 0) + (e.at != null ? Math.max(0, T() - e.at) : 0); if (ag > 0) f.ag = ag; return f; }
    function remember(gid, src, m, sc, ag0, s4, tx) { const e = { gid, src, m, at: T(), tx: tx || new Map() }; if (sc !== undefined) e.sc = sc; if (ag0) e.ag0 = ag0; if (s4) e.s4 = s4; grecent.push(e); if (grecent.length > 64) grecent.shift(); }
    function budget(link, src) {
      const t = T();
      const take = (k, rate, burst, peek) => { let b = bkt.get(k); if (!b) { if (bkt.size > 4096) bkt.clear(); bkt.set(k, b = { n: burst, at: t }); } if (t > b.at) { b.n = Math.min(burst, b.n + (t - b.at) * rate); b.at = t; } if (b.n < 1) return false; if (!peek) b.n -= 1; return true; };
      const lk = 'L|' + (link == null ? '?' : link), sk = lk + '|' + src;
      if (!take(sk, GSP_SRC_RATE, GSP_SRC_BURST, true) || !take(lk, GSP_RATE, GSP_BURST, true)) return false;
      take(sk, GSP_SRC_RATE, GSP_SRC_BURST); take(lk, GSP_RATE, GSP_BURST); return true;
    }
    function gossip(payload, opt) {
      const s = raw(); if (!s) return;
      const sc = opt && opt.scope === 'section' ? (s.hasCoord ? s.coord.pc : null) : undefined;
      if (sc === null) return;
      const eph = !!(opt && opt.ephemeral);
      // A frame is what its author said at this moment. The caller may hand a live object (the Core's status record rides
      // inside its status) and change it later in place; the wire signs a frame once, and every copy of it (a resend for
      // a missing ack, a catch-up push, a replay) must carry the signed words, or every receiver refuses it as forged.
      try { payload = JSON.parse(JSON.stringify(payload === undefined ? null : payload)); } catch (e) { return; }
      const gid = me + ':' + (++gseq); gseen.set(gid, T()); gmarkUp(gid, me);
      if (opt && opt.state && sc !== undefined) { stOwn(gid, payload, sc); return; }
      const tx = new Map();
      if (!eph) remember(gid, me, payload, sc, 0, undefined, tx);
      for (const p of peersFor(sc)) { o.emit(p, frameOf({ gid, src: me, m: payload, sc, eph })); tx.set(p, 1); }
    }
    // A verified gossip frame (the wire checked its author's signature first).
    function gossipRecv(m) {
      counters.gspInAll++;
      const s = raw(); if (!s) return;
      const scoped = m.t === 'GSPS';
      if (scoped && (!Number.isInteger(m.sc) || !s.hasCoord || s.coord.pc !== m.sc)) return;
      if (typeof m.gid !== 'string' || typeof m.src !== 'string' || !m.gid.startsWith(m.src + ':')) { counters.gspForged++; return; }
      if (gstale(m.gid, m.src)) { counters.gspStale++; return; }
      if (m.st) { if (scoped) stRecv(m); return; }   // LAW ST: a status is state, kept by number (a room-wide one is no status)
      if (gseen.has(m.gid) || gref.has(copyKey(m.gid, m.lk))) return;
      if (!budget(m.lk != null ? m.lk : m.from, m.src)) { counters.gspDropped++; return; }
      gseen.set(m.gid, T()); gmarkUp(m.gid, m.src);
      if (gseen.size > 4096) { for (const [k, at] of gseen) { if (T() - at > 600) gseen.delete(k); else break; } }
      if (gseen.size > 65536) { let n = gseen.size - 32768; for (const k of gseen.keys()) { if (n-- <= 0) break; gseen.delete(k); } }
      ids.learn(m.src);
      const ag = Number.isInteger(m.ag) && m.ag > 0 ? Math.min(m.ag, 1 << 20) : 0;
      let own = m.m; try { if (m.m && typeof m.m === 'object') own = JSON.parse(JSON.stringify(m.m)); } catch (e) {}
      if (o.onGossip) {
        let ok; try { ok = o.onGossip(m.src, own, ag, scoped, m.lk); } catch (e) {}
        if (ok === 'link') { gseen.delete(m.gid); gref.set(copyKey(m.gid, m.lk), T()); if (gref.size > GREF_MAX) gref.delete(gref.keys().next().value); counters.gspRefusedLink++; return; }
        if (ok === false) { counters.gspRefused++; return; }
      }
      const tx = new Map(); tx.set(m.src, 1); if (m.from != null) tx.set(m.from, 2);
      if (!m.eph) remember(m.gid, m.src, m.m, scoped ? m.sc : undefined, ag, m.s4, tx);
      const e = { gid: m.gid, src: m.src, m: m.m, sc: scoped ? m.sc : undefined, eph: m.eph ? 1 : 0, ag0: ag, s4: m.s4 };
      for (const p of peersFor(e.sc)) if (p !== m.src && p !== m.from) { o.emit(p, frameOf(e)); tx.set(p, 1); }
    }
    // ---- LAW ST: a status is said once and kept ---------------------------------------------------------------------
    // A status frame (gossip opt.state) is STATE, its author's latest word, not a pulse. I keep ONE frame per author, the
    // newest by the author's frame number (the gid's count, which only rises for the life of the identity); a frame at or
    // below the kept number is a copy: never taken, never passed on. A taken frame goes on to my section links but the
    // one it came from (Rule 1, the budgets and the signatures as for any gossip). Every copy sent is held for the
    // receiver's ack (GSA, on that channel) and sent again on each mesh tick until the ack comes or the peer is no longer
    // a section link with an open channel: a change, a blur order or a camera turned off among them, reaches every mate
    // within a tick or two of a lost copy. The section's table (my kept (author, number) pairs) is hashed; a peer whose
    // hash differs sends me its pairs and I push it each frame newer or missing there, marked to stay there.
    // A copy goes again when its ack has not come by the second mesh tick after it left: never before the ack's round trip
    // could be in (a copy sent just before a tick boundary would otherwise go twice), and within a second of a lost one.
    const stAckT = () => (GifOS.meshConsts ? GifOS.meshConsts.consts : require("../consts.js").consts).ST_ACK_T;
    const kept = new Map();   // author pid -> { n, e: the frame as I pass it on }
    const stPend = new Map();   // peer -> Map(author pid -> { n, e, nf, due }): copies awaiting that peer's ack
    let keptPc = null;
    function stScope() {   // ST.7: a kept frame leaves when my view no longer names its author at a cell of my section; all when I leave it
      const s = raw(); const pc = s && s.hasCoord ? s.coord.pc : null;
      if (pc !== keptPc) { kept.clear(); stPend.clear(); keptPc = pc; return; }
      if (pc === null || !kept.size) return;
      const here = new Set([me]); for (const [k, v] of s.occ) if (v >= 0 && Math.floor(k / 65536) === pc) { const p = P(v); if (p != null) here.add(p); }
      for (const a of Array.from(kept.keys())) if (!here.has(a)) kept.delete(a);
    }
    function stSend(p, e, n, nf) {
      let q = stPend.get(p); if (!q) stPend.set(p, q = new Map());
      const w = q.get(e.src); if (!w || w.n <= n) q.set(e.src, { n, e, nf: !!nf, due: T() + stAckT() });
      counters.stTx++; o.emit(p, frameOf(nf ? Object.assign({}, e, { nf: 1 }) : e));
    }
    function stKeep(src, n, e) { const s = raw(); const pc = s && s.hasCoord ? s.coord.pc : null; if (pc !== keptPc) { kept.clear(); stPend.clear(); keptPc = pc; } kept.set(src, { n, e }); }
    function stOwn(gid, payload, sc) {
      const e = { gid, src: me, m: payload, sc, st: 1 }; stKeep(me, gseqOf(gid, me), e);
      for (const p of sectionPeers()) stSend(p, e, gseqOf(gid, me));
    }
    // A status that came over a peer's own channel is acked there (ST.5) once judged: taken, a copy, or refused by the page.
    // One the budget drops is not acked: its sender sends it again, and the budget has refilled by then.
    function stRecv(m) {
      const n = gseqOf(m.gid, m.src), k = kept.get(m.src), ack = () => { if (m.lk != null) stAckOut(m.lk, m.gid); };
      if (!Number.isFinite(n) || (k && n <= k.n)) { counters.stCopy++; ack(); return; }   // ST.3: a copy
      if (!budget(m.lk != null ? m.lk : m.from, m.src)) { counters.gspDropped++; return; }
      ack();
      ids.learn(m.src);
      const ag = Number.isInteger(m.ag) && m.ag > 0 ? Math.min(m.ag, 1 << 20) : 0;
      let own = m.m; try { if (m.m && typeof m.m === 'object') own = JSON.parse(JSON.stringify(m.m)); } catch (e) {}
      if (o.onGossip) {
        let ok; try { ok = o.onGossip(m.src, own, ag, 'state', m.lk); } catch (e) {}
        if (ok === 'link') { counters.gspRefusedLink++; return; }
        if (ok === false) { counters.gspRefused++; return; }
      }
      const e = { gid: m.gid, src: m.src, m: m.m, sc: m.sc, st: 1, s4: m.s4, ag0: ag, at: T() };
      stKeep(m.src, n, e);
      if (m.nf) return;   // ST.4: a frame pushed to catch me up stays here
      for (const p of sectionPeers()) if (p !== m.src && p !== m.from) stSend(p, e, n);
    }
    function stResend() {   // ST.5: every copy not acked goes again while the peer is a section link I can send to
      if (!stPend.size) return;
      const sp = sectionPeers(), t = T();
      for (const [p, q] of Array.from(stPend)) {
        if (!sp.has(p) || (o.canSend && !o.canSend(p))) { stPend.delete(p); continue; }   // the table sync catches it up when it is a link again
        for (const r of q.values()) { if (r.due > t) continue; r.due = t + stAckT(); counters.stResent++; o.emit(p, frameOf(r.nf ? Object.assign({}, r.e, { nf: 1 }) : r.e)); }
        if (!q.size) stPend.delete(p);
      }
    }
    const gidSrc = (gid) => (typeof gid === 'string' ? gid.slice(0, gid.lastIndexOf(':')) : '');
    // stAckOut(peer, gid): a state frame came over that peer's own channel: ack it (ST.5).
    function stAckOut(peer, gid) { if (typeof gid !== 'string' || !gidSrc(gid) || peer == null || peer === me) return; counters.stAckOut++; o.emit(peer, { t: 'GSA', gid }); }
    // stAck(peer, gid): that peer acked a copy (over its own channel): it holds the author's frame at or past that number.
    function stAck(peer, gid) {
      const q = stPend.get(peer), a = gidSrc(gid); if (!q || !a) return; const r = q.get(a), n = gseqOf(gid, a);
      counters.stAckIn++; if (r && Number.isFinite(n) && r.n <= n) { q.delete(a); if (!q.size) stPend.delete(peer); }
    }
    // ST.4 the table: its hash over the kept (author, number) pairs, the pairs, and the push of what a peer lacks.
    function stPairs() { return Array.from(kept, ([a, k]) => [a, k.n]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)); }
    function stHash() { let h = 2166136261; for (const [a, n] of stPairs()) { const t = a + ':' + n + ';'; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); } return (h >>> 0).toString(16); }
    function stPush(peer, pairs) {
      if (peer == null || peer === me || !Array.isArray(pairs)) return 0;
      const has = new Map(); for (const x of pairs.slice(0, 512)) if (Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])) has.set(x[0], x[1]);
      let n = 0; for (const [a, k] of kept) { if (a === peer) continue; const h = has.get(a); if (h !== undefined && h >= k.n) continue; stSend(peer, k.e, k.n, true); counters.stPushed++; n++; }
      return n;
    }
    const stKeeps = (pid) => kept.has(pid);   // ST.6: the author is in my table
    function stForget(pid) { kept.delete(pid); }   // the Core let that author's status go: the table sync brings the frame back if it is still said
    const stIsSection = (pid) => sectionPeers().has(pid);
    const stStats = () => Object.assign({ kept: kept.size, pend: Array.from(stPend.values()).reduce((a, q) => a + q.size, 0) }, counters);

    // SUB.9: a bridge (o.pipes(): a joining connection to another subroom) gets each room-wide frame ONCE, as it happens:
    // no refan copy (its channel is reliable and ordered) and no backlog replay when it comes up or a standby takes it
    // over (the far subroom holds its own room's recent past; pk42: 13-53 KB in one second at pipe up and takeover).
    const bridgeSet = () => { const s = new Set(), e = seatEnds(); if (o.pipes) for (const p of o.pipes()) if (p && p !== me) s.add(p); if (e) { if (e.h != null) s.add(e.h); for (const x of e) s.add(P(x)); } return s; };   // (a seat link too, SUB.13.15: once)
    function refan() {
      grecent = grecent.filter((e) => T() - e.at <= 256);
      const br = bridgeSet();
      for (const e of grecent) {
        if (T() - e.at > 32) continue;
        for (const p of peersFor(e.sc)) { if (br.has(p)) continue; const n = e.tx.get(p) || 0; if (n >= 2) continue; e.tx.set(p, n + 1); o.emit(p, frameOf(e)); }
      }
    }
    // A peer that newly joined my link set gets my recent backlog (the new-neighbour replay); a bridge does not (SUB.9).
    let lastLinks = new Set();
    function replayNew() {
      const now = roomPeers(), br = bridgeSet();
      for (const p of now) if (!lastLinks.has(p) && !br.has(p)) for (const e of grecent) { o.emit(p, frameOf(e)); e.tx.set(p, (e.tx.get(p) || 0) + 1); }
      lastLinks = now;
    }

    // ---- leaf: my facts into the seat, and the people the seat's digest names ---------------------------------
    const leaf = newLeaf(); let refuses = false, fedSeat = null, fedGen = 0, leafGen = 1;
    const KC = () => (GifOS.meshConsts ? GifOS.meshConsts.consts : { LEASE_T: 220, DIG_TTL: 60, K_NAMED: 12, MEMBER_LIVE_T: 28 });
    const TP = () => GifOS.meshTopo;
    const facts = new Map(), tags = new Map();   // seat id -> { p, v, nm, dv, a, seen }; tag int -> { t, seen }
    const sent = new Map(), wants = new Map();   // peer -> Map(what -> { v, at }): what it has from me; peer -> Set(what): what it lacks from me
    const learnTag = (t, tick) => { const k = tagInt(t), g = tags.get(k); if (g && g.t === t) g.seen = tick; else tags.set(k, { t, seen: tick }); };
    function feed(s) {   // the seat's rollup reads these on its own beat, and L10 sends a change early
      if (!s || (s === fedSeat && fedGen === leafGen)) return;
      fedSeat = s; fedGen = leafGen;
      const L = leaf, ab = L.vab.filter((t) => t !== '*'), allAb = ab.length !== L.vab.length;
      s.refuses = refuses;
      s.handT = Math.floor(L.hand); s.stageT = Math.floor(L.stage); s.stageF = L.sf; s.appT = L.ad ? Math.floor(L.app) : 0;
      s.away = L.away || allAb;
      s.pst = (L.muted ? 1 : 0) | (L.camOff ? 2 : 0) | (L.bot ? 4 : 0) | (L.host ? 8 : 0);   // LAW H.1: bit 8 is my role claim (entry byte 16)   // SUB.11.1: rides my own name entry of the fold (with the hand, handT); bit 4 is my own bot declaration (entry byte 8)
      if (typeof s.talkSet === 'function') s.talkSet(L.talk);   // L6.2: the seat keeps its own start, hold and expiry (idempotent)
      for (const t of L.vup.concat(L.vdn)) learnTag(t, s.TICK); for (const t of ab) learnTag(t + AB, s.TICK);
      s.vup = L.vup.filter((t) => !ab.includes(t)).map(tagInt).concat(ab.map((t) => tagInt(t + AB)));
      s.vdn = L.vdn.filter((t) => !ab.includes(t)).map(tagInt);
    }
    function setLeaf(f) {
      cleanLeaf(leaf, f); leafGen++;
      const my = ids.nid(me), c = facts.get(my), nm = leaf.nm, dv = leaf.dv, a = leaf.ad, r = leaf.host ? leaf.r : null;
      if (!c || c.nm !== nm || c.dv !== dv || JSON.stringify(c.a) !== JSON.stringify(a) || (c.r ? c.r.sig : '') !== (r ? r.sig : '')) facts.set(my, { p: me, v: Math.max(c ? c.v + 1 : 0, Date.now()), nm, dv, a, r, seen: Infinity });
      feed(raw());
    }
    function setRefuses(b) { refuses = !!b; leafGen++; feed(raw()); }
    // One lack is one ask: a neighbour is asked again only when its answer is overdue (stAckT after the ask left), and each time it stays silent the wait
    // doubles, up to FACT_FULL. (It owes me the fact from the first ask on: it sends it as soon as it has it.)
    const asked = new Map();   // peer -> Map(what -> { at, gap })
    function want(peer, what) {
      const a = asked.get(peer), w = a && a.get(what); if (w && raw().TICK - w.at < w.gap) return;
      let q = wants.get(peer); if (!q) { if (wants.size > 64) wants.clear(); wants.set(peer, q = new Set()); } if (q.size < 32) q.add(what);
    }
    function askSent(peer, q, t) {
      let a = asked.get(peer); if (!a || a.size > FACTS_MAX) { if (asked.size > 64) asked.clear(); asked.set(peer, a = new Map()); }
      for (const what of q) { const w = a.get(what); a.set(what, { at: t, gap: w ? Math.min(FACT_FULL, w.gap * 2) : stAckT() }); }
    }
    const answered = (what) => { for (const a of asked.values()) a.delete(what); };
    // sideOut: what rides beside seat frame m to peer `to` (null: nothing): the facts of those its digests name, once per peer and change.
    function sideOut(to, m) {
      const s = raw(); if (!m || !s || (m.t !== 'S1SYNC' && m.id !== s.id)) return null;   // my own frames (S1SYNC names no author: it is my link's)
      const t = s.TICK; let pd = null, sn = null;
      const fresh = (what, v) => {
        if (!sn) { sn = sent.get(to); if (!sn) { if (sent.size > 64) sent.clear(); sent.set(to, sn = new Map()); } }
        const st = sn.get(what); if (st && st.v === v && t - st.at < FACT_FULL) return false;
        sn.set(what, { v, at: t }); return true;
      };
      for (const d of framesDigs(m)) eachName(d, (x) => {
        const f = facts.get(x); if (!f) return; if (f.seen !== Infinity) f.seen = t;
        if (fresh(x, f.v)) { pd = pd || {}; (pd.x = pd.x || []).push(f.r ? [f.p, f.v, f.nm, f.dv, f.a || null, f.r] : f.a ? [f.p, f.v, f.nm, f.dv, f.a] : [f.p, f.v, f.nm, f.dv]); }   // a role proof rides sixth, beside the name it speaks for
      }, (x) => {
        const g = tags.get(x); if (!g) return; g.seen = t;
        if (fresh('t' + x, 1)) { pd = pd || {}; (pd.vt = pd.vt || []).push(g.t); }
      });
      const q = wants.get(to); if (q && q.size) { pd = pd || {}; pd.dw = Array.from(q); wants.delete(to); askSent(to, q, t); }
      return pd;
    }
    // sideIn: what rode beside a verified frame over the dc from peer `from` (the wire calls it for direct frames only).
    function sideIn(from, m, pd) {
      const s = raw(); if (!s || !m || (m.t !== 'S1SYNC' && m.id !== ids.nid(from))) return;
      const t = s.TICK;
      if (pd && typeof pd === 'object') {
        const sn = sent.get(from); if (sn) for (const w of arr(pd.dw).slice(0, 32)) sn.delete(w);
        for (const e of arr(pd.x).slice(0, FACTS_MAX)) {
          if (!Array.isArray(e) || !STR(e[0], 64) || !Number.isFinite(e[1]) || typeof e[2] !== 'string' || !STR(e[3], 16) || (e[4] != null && !saneAd(e[4])) || (e[5] != null && !saneRole(e[5]))) continue;
          const x = ids.nid(e[0]), c = facts.get(x); if (x < 0 || x === ids.nid(me) || (c && e[1] <= c.v && e[0] !== from)) continue;   // the newest of an author's changes; its own word always
          if (!c && facts.size >= FACTS_MAX) continue;
          facts.set(x, { p: e[0], v: e[1], nm: e[2].slice(0, nameMax()), dv: e[3], a: e[4] ? copyAd(e[4]) : null, r: e[5] ? copyRole(e[5]) : null, seen: t }); if (!c || e[1] > c.v) answered(x);
        }
        for (const v of arr(pd.vt).slice(0, 64)) if (STR(v, 16 + AB.length) && (tags.size < FACTS_MAX || tags.has(tagInt(v)))) learnTag(v, t);
      }
      for (const d of framesDigs(m)) eachName(d, (x) => { const f = facts.get(x); if (f) { if (f.seen !== Infinity) f.seen = t; } else if (Number.isFinite(x)) want(from, x); },
        (x) => { const g = tags.get(x); if (g) g.seen = t; else if (Number.isFinite(x)) want(from, 't' + x); });
      // AN OLD FACT IS A LACK TOO. The digest names an app with its ad's time (k): a fact without that ad, or with an older one, is out of date, and the
      // sender may believe I have the new one (a page that reloads keeps its id).
      for (const d of framesDigs(m)) for (const l of [d].concat(arr(d.rows))) for (const e of arr(l && l.apps)) {
        const f = e && facts.get(e.id); if (!f || f.seen === Infinity || (f.a && f.a.ts >= e.k)) continue;
        want(from, e.id);
      }
    }
    function factsSweep(t) {   // nobody's digest has named them for two leases
      const old = 2 * KC().LEASE_T;
      for (const [x, f] of facts) if (t - f.seen > old) facts.delete(x);
      const mine = new Set(leaf.vup.concat(leaf.vdn, leaf.vab.map((v) => v + AB)));
      for (const [x, g] of tags) if (t - g.seen > old && !mine.has(g.t)) tags.delete(x);
    }
    // The count a person is shown: the seats of my room and the people in the other rooms of the meeting joined to it.
    const pop = (d) => { const n = d.n < 0 ? 0 : d.n, t = n + d.leased; let far = 0; for (const e of d.doors || []) if (e.k > 0) far += e.k; return (t < 0 ? 0 : t) + far; };   // C++: mesh.cpp:digPop
    // people(): M.6 ONE COUNT, the head count a person is shown and the people named beside it, one read of my seat's member
    // state (C++: mesh_member.inc:Seat::headCount): { n: the count, me included; ids: the page ids of the named people other than
    // me; more: the ones counted without a name here (n - 1 - ids.length); part: the count is the fold's and it is short or old
    // (shown "25+"); deep: my first-hand view cannot cover the room; near: me and the members I hold first-hand, the part of
    // the same read a decision may use (am I alone, is this room small): the fold's n is a label (G2) and never decides }. The Core's header, People list, the Media plane and the
    // Views read this and nothing else, so the count and the list can never disagree. null before my seat exists.
    function people() {
      const s = raw(); if (!s || typeof s.headCount !== 'function') return null;
      const h = s.headCount(), out = [];
      for (const x of h.named) { const pid = P(x); if (pid != null) out.push(pid); }
      let near = 1; for (const r of members()) if ((r.state === 'live' || r.state === 'late') && r.why !== 'named') near++;   // me and the members my seat holds first-hand (not only by the fold's word)
      return { n: h.n, ids: out, more: Math.max(0, h.n - 1 - out.length), part: !!h.part, deep: s.cntDeep(), near };
    }
    // meetingFar(): the people in the OTHER rooms of the meeting joined to mine (SUB.4 far form, per door), as my seat's fold
    // counts them: 0 with no joined room or no fold yet. Every seat of my room reads it, not only a pipe's end.
    function meetingFar() { const s = raw(); if (!s || s.state !== 3 || !s.hasCoord) return 0; const d = s.rootDig; if (!d || d.at < 0) return 0; let far = 0; for (const e of d.doors || []) if (e.k > 0) far += e.k; return far; }
    // massLeave(): L13, how many seats my seat heard go within the last lease (goodbyes, or links that went down), while its
    // mass-leave sense is armed (l13MassV); null while it is not. The Core's mass-leave answer reads this (migration step 2: no View
    // reads the seat's internals).
    function massLeave() {
      const s = raw(); if (!s || !s.l13MassV) return null;
      const T = s.TICK, L = KC().LEASE_T; let gone = 0; for (const at of s.byeIds.values()) if (T - at <= L) gone++;
      const down = new Set(); for (let q = 0; q < s.l13DownAt.length; q++) if (T - s.l13DownAt[q] <= L) down.add(q < s.l13DownPeer.length ? s.l13DownPeer[q] : -1 - q);
      return Math.max(gone, down.size);
    }
    // members(): LAW M, the seat's id-keyed member state (mSt), as peer ids. why is the word the Seat would print
    // (mWhy's name, or cell/silent/kick from mState); at is the tick of a stored word, only when the seat has one; door, on a row known
    // through the fold ('named'), is the door the fold names it at (-1: my own room, else another room of the meeting).
    function members() {
      const s = raw(); if (!s || !s.mSt || !s.mSt.size) return [];
      const SM = GifOS.meshSeat || (typeof require === 'function' ? require('../seat.js') : null);
      const MSN = SM && SM.MSN, MWHY = SM && SM.MWHY; if (!MSN || !MWHY) return [];
      const cellOf = new Map();
      if (s.occ) for (const [k, v] of s.occ) if (v >= 0 && v !== s.id && !cellOf.has(v)) cellOf.set(v, k);
      const out = [];
      for (const x of Array.from(s.mSt.keys()).sort((a, b) => a - b)) {
        const st = s.mSt.get(x); if (!(st >= 1 && st <= 3)) continue;
        const pid = P(x); if (pid == null) continue;
        let why = '';
        if (st === 1 || st === 2 || st === 3) {   // M.5: a late row known through the fold says so ('named')
          const inn = cellOf.has(x);
          const r = typeof s.mState === 'function' ? s.mState(x, inn, inn ? cellOf.get(x) : 0) : null;   // C++: mesh_member.inc:Seat::mState
          if (r && r.why >= 0 && MWHY[r.why]) why = MWHY[r.why];
        } else if (s.mWhy && s.mWhy.has(x) && MWHY[s.mWhy.get(x)]) why = MWHY[s.mWhy.get(x)];
        const row = { pid, state: MSN[st], why };
        if (why === 'named' && s.mNamedK && s.mNamedK.has(x)) row.door = s.mNamedK.get(x);   // M.5: the door the fold names it at (-1: my own room)
        if (s.mAt && s.mAt.has(x)) row.at = s.mAt.get(x);
        out.push(row);
      }
      return out;
    }
    // hosts(): LAW H.3, the members who hold the host role by the fold's own names (the claim on their name entry, named first in
    // every cut), each with its member state (LAW M: live | late | gone, '' while the seat holds no row) and the signed statement
    // that rode beside its name (proof: null until it is here). The claim proves nothing: the page checks the proof. Whether a host
    // is present is its member state and nothing else.
    // LAW H.3.1 (TVCHURN, 2026-12-12): the list is only as good as the seat that holds it. A seat that holds no row (between cells: a
    // requeue, a heal move, a sub-walk, a way back) has no member list to read, so it answers null, "cannot say", never []: [] says
    // "the room has no host". The Core keeps what it last read for the proof's own age (meeting.js adminsNow).
    function hosts() {
      const s = raw(); if (!s || s.state !== 3 || !s.hasCoord || typeof s.hosts !== 'function') return null;
      const SM = GifOS.meshSeat || (typeof require === 'function' ? require('../seat.js') : null);
      const MSN = SM && SM.MSN; const out = [];
      for (const x of s.hosts()) {   // C++: mesh_member.inc:Seat::hosts
        const f = facts.get(x); if (f && f.seen !== Infinity) f.seen = s.TICK;
        const pid = P(x) != null ? P(x) : (f ? f.p : null); if (pid == null) continue;
        const st = s.mSt ? s.mSt.get(x) : undefined;
        out.push({ pid, state: st >= 1 && st <= 3 && MSN ? MSN[st] : '', proof: f && f.r ? copyRole(f.r) : null });
      }
      return out;
    }
    // hostsKnown(): does hosts() speak for everybody of my room? The fold names the hosts, and a seat just taken holds people its
    // fold does not name yet: a host may be among them. Asked per person: wait while a seat of my own room that is neither late
    // nor gone is not named by my fresh fold. Where the names are cut at K_NAMED (claimants are named first) the count stands in.
    // Never for ever: a lease after the wait began the answer is yes, whatever one seat hides from the fold. Even then it needs a
    // fresh fold and a cell held for MEMBER_LIVE_T: a seat that has just moved has no list yet (M.4.1: my view is being learned).
    let unknownSince = -1;
    function hostsKnown() {
      const s = raw(); if (!s || s.state !== 3 || !s.hasCoord) return false;
      if (hostsCovered(s)) { unknownSince = -1; return true; }
      if (unknownSince < 0 || s.TICK < unknownSince) unknownSince = s.TICK;
      return s.TICK - unknownSince >= KC().LEASE_T && foldFresh(s) && s.TICK - s.seatedAt >= KC().MEMBER_LIVE_T;
    }
    const foldFresh = (s) => { const d = s.rootDig; return !!d && d.at >= 0 && s.LT() - d.rx <= KC().DIG_TTL; };
    function hostsCovered(s) {
      if (!foldFresh(s)) return false;   // an old fold names nobody
      const d = s.rootDig;
      const SM = GifOS.meshSeat || (typeof require === 'function' ? require('../seat.js') : null);
      let live = 0, unnamed = false;
      for (const x of new Set(s.occ.values())) {
        if (x < 0 || x === s.id) continue;
        const st = s.mSt.get(x); if (st === SM.MS_LATE || st === SM.MS_GONE) continue;
        live++; if (!s.mNamedNow(x)) unnamed = true;
      }
      if (!unnamed) return true;
      let named = 0; for (const e of d.ppl) if (e.k < 0) named++;
      const seats = Math.max(0, Math.max(0, d.n) + d.leased);
      return named >= KC().K_NAMED && named < seats && 1 + live <= seats;
    }
    // meetingPeople(): SUB.11 the people of my room and of the other rooms of the meeting by name, read from the fold that counts them (one
    // report, one clock): per door { door, here, n: its count, people: [{ id, nm, dv, muted, camOff, hand, bot }] } (SUB.11.1: the person's own status, the byte of its name entry) (here: my own room) (id null, nm '' until that person's
    // facts are here). n - people.length people are a count only ("and N more").
    function meetingPeople() {
      const s = raw(); if (!s || s.state !== 3 || !s.hasCoord) return []; const d = s.rootDig; if (!d || d.at < 0) return [];
      const t = s.TICK, out = [];
      const named = (k) => { const people = []; for (const p of d.ppl || []) { if (p.k !== k) continue; const f = facts.get(p.id); if (f && f.seen !== Infinity) f.seen = t; const id = P(p.id); people.push({ id: id != null ? id : (f ? f.p : null), nm: f ? f.nm : '', dv: f ? f.dv : '', muted: !!(p.f & 1), camOff: !!(p.f & 2), hand: !!(p.f & 4), bot: !!(p.f & 8) }); } return people; };
      // my own room first (here: true): the people past my own row have no tile on this page, and the fold is the one list that counts them
      { const own = named(-1); if (own.length) { const n = d.n < 0 ? 0 : d.n, seats = Math.max(0, n + d.leased); out.push({ door: s.sr | 0, here: true, n: seats, people: own }); } }
      for (const e of d.doors || []) { if (!(e.k > 0)) continue; out.push({ door: e.id, here: false, n: e.k, people: named(e.id) }); }
      return out;
    }
    // standbyCands(): the other Section-1 seats of my room as my view holds them, in the order to try them for my room's end
    // of a second joining connection: the row heads (by row), then the next seats of my own row (by column), then the
    // rest (by row, column). Each is { pid, dev, head, r, i } (dev: its device word, '' until heard; r, i: its row and
    // column). The page keeps the capable ones and takes the one with the fewest connections.
    function standbyCands() {
      const s = raw(), tp = TP(), out = []; if (!s || !tp || s.state !== 3 || !s.hasCoord || s.coord.pc !== 0) return out;
      const add = (c, head) => { const x = s.occGet(tp.ckey(c)); if (x < 0 || x === s.id) return; const p = P(x); if (p == null || out.some((e) => e.pid === p)) return; const f = facts.get(x); out.push({ pid: p, dev: f && f.dv ? f.dv : '', head, rides: s.l4NatOf(x) === GifOS.meshConsts.enums.NAT_TURN, r: c.r, i: c.i }); };
      for (let r = 0; r < tp.C; r++) add({ pc: 0, r, i: 0 }, true);
      for (let i = 0; i < tp.C; i++) if (i !== s.coord.i && i !== 0) add({ pc: 0, r: s.coord.r, i }, false);
      for (let r = 0; r < tp.C; r++) for (let i = 1; i < tp.C; i++) add({ pc: 0, r, i }, false);
      return out;
    }
    // holds(pid): TURN.8 (c), the spare path's seat still holds that seat of its own room. The Laws read the view's cells (C++:
    // mesh_turn.inc:turnInView) only for an end that is gone (the fabric knows it); a page cannot know that, and a live seat that
    // moves between two cells is in no cell for a moment. So the page reads the Seat's own verdict on it (LAW M): held until its
    // member row says gone; a seat with no row is no verdict.
    function holds(pid) {
      const s = raw(); if (!s || !s.mSt) return true;
      const x = ids.nid(pid); if (x < 0 || x === s.id) return true;
      const SM = GifOS.meshSeat || (typeof require === 'function' ? require('../seat.js') : null);
      return !(SM && s.mSt.get(x) === SM.MS_GONE);
    }
    // The seat's room fold, as the page reads it: its counts as they are, its lists with the people's names on.
    function roomDigest() {
      const s = raw(); if (!s || s.state !== 3 || !s.hasCoord) return null;
      const d = s.rootDig; if (!d || d.at < 0) return null;
      const t = s.TICK, who = (x) => { const f = facts.get(x); if (f && f.seen !== Infinity) f.seen = t; return f || null; };
      const hands = [], stage = [], apps = [], talk = [], votes = new Map();
      for (const e of d.hands) { const id = P(e.id); if (id == null) continue; const f = who(e.id); hands.push({ id, k: e.k, nm: f ? f.nm : '' }); }
      for (const e of d.stage) { const id = P(e.id); if (id == null) continue; const f = who(e.id); stage.push({ id, k: e.k, f: e.f, nm: f ? f.nm : '', dv: f ? f.dv : '' }); }
      for (const e of d.apps) { const id = P(e.id), f = who(e.id); if (id != null && f && f.a) apps.push({ id, k: e.k, a: copyAd(f.a) }); }   // an ad not yet here is no app yet
      // L6.2: the room's talk set in its rank (f: 1 pinned, 2 talking now, 4 holding after a stop). L6.2.1: the set the seat
      // SHOWS (dTalk: a talker the fold lost in a re-shape stays TALK_HOLD), never the fold's raw list
      for (const e of (typeof s.dTalk === 'function' ? s.dTalk() : d.talk) || []) { const id = P(e.id); if (id == null) continue; const f = who(e.id); talk.push({ id, k: e.k, f: e.f, nm: f ? f.nm : '' }); }
      for (const v of d.votes) {
        const g = tags.get(v.tgt); if (!g) continue; g.seen = t;
        const isAb = g.t.endsWith(AB), tag = isAb ? g.t.slice(0, -AB.length) : g.t;
        let o = votes.get(tag); if (!o) votes.set(tag, o = { tgt: tag, up: 0, dn: 0 });
        if (isAb) { if (v.up) o.ab = v.up; } else { o.up = v.up; o.dn = v.dn; }
      }
      return { at: d.at, age: s.LT() - (d.rx >= 0 ? d.rx : d.at), n: pop(d), refuse: d.refuse, part: d.part, handN: d.handN, awayN: d.awayN, hands, stage, apps, talk, votes: Array.from(votes.values()).sort(veOrd) };
    }

    // ---- L27 vote-off: the page's choice into the seat's statement, the seat's fold back to the page ------------
    // setKicks(peers): who I vote off (the seat's kyes, one statement version per change; it rides PHONE).
    function setKicks(list) {
      const s = raw(); if (!s) return;
      const want = Array.from(new Set((list || []).map(ids.nid).filter((x) => x >= 0 && x !== s.id))).sort((a, b) => a - b);
      const cur = Array.from(s.kyes || []).sort((a, b) => a - b);
      if (want.length === cur.length && want.every((x, i) => x === cur[i])) return;
      s.kyes.length = 0; for (const x of want) s.kyes.push(x); s.kver = Math.max((s.kver | 0) + 1, s.TICK + 1);   // ver is the signing time (L27.1), so it still rises after a reload
    }
    // kickTally(): the seat's decision fold (rootDec.kick) as peers: {tally: {peer: up}, need: {peer: n}, me: bool}
    // with the seat's own threshold (route.js kOver); `me` is true when the fold votes ME off.
    function kickTally() {
      const s = raw(), out = { tally: {}, need: {}, me: false }; if (!s || !s.rootDec) return out;
      const R = s.rootDec; const K = GifOS.meshConsts ? GifOS.meshConsts.consts : null;
      if (R.at < 0 || R.part || R.rx < 0 || (K && s.LT() - R.rx > K.DIG_TTL)) return out;
      const pop = Math.max(0, R.n) + Math.max(0, R.leased || 0);
      for (const e of R.kick || []) {
        const need = Math.max(2, Math.trunc((pop - (R.kabs || 0) - e.dn) / 2) + 1);
        if (e.tgt === s.id) { if (e.up >= need) out.me = true; }
        const p = P(e.tgt); if (p == null) continue; out.tally[p] = e.up; out.need[p] = need;
      }
      return out;
    }

    // ---- L27 across a rejoin: the verdict is about the identity (the device), not one peer id -------------------
    // In the sim a seat's id IS its identity, so a refused T stays refused when it comes back. A page that rejoins
    // gets a new peer id; the page knows which peers share a device. kickDevs(devOf): the devices my seat refuses
    // (devOf(peer) -> tag; a tag is remembered while its peer id stays refused, after the peer itself is gone).
    // kickCarry(peers): refuse those peers too (the same goodbye/heal/close as the verdict, L27.5), traced KICK-ID.
    const kDev = new Map();   // refused seat id -> device tag
    function kickDevs(devOf) {
      const s = raw(), out = new Set(); if (!s || !s.vban) return out;
      for (const t of Array.from(kDev.keys())) if (!s.vban.has(t)) kDev.delete(t);
      for (const t of s.vban.keys()) { const p = P(t); const d = p != null ? devOf(p) : ''; if (d && !kDev.has(t)) kDev.set(t, d); const k = kDev.get(t); if (k) out.add(k); }
      return out;
    }
    function kicked(pid) { const s = raw(); if (!s || !s.vban) return false; const x = ids.nid(pid); return x >= 0 && s.vban.has(x); }
    function kickCarry(list) {
      const s = raw(); if (!s || !s.vban || !s.hasCoord || s.state !== 3) return 0;
      let n = 0;
      for (const pid of list || []) {
        const x = ids.nid(pid); if (x < 0 || x === s.id || s.vban.has(x)) continue;
        s.vban.set(x, s.TICK); s.trace('KICK-ID', s.id, s.coord, 'tgt=%d', x); s.kBanOn(x); n++;
      }
      return n;
    }

    // ---- SUB.9.4 the beat targets: where my status beat goes (the Seat laws' fhBeatTargets) ---------------------------
    // beatTargets(io): the peers my beat goes to now. io = { peers() -> peer ids, open(peer) -> my channel to it is open,
    // pc(peer) -> the connection object it rides (a new one starts its own grace), wanted(peer) -> my page still holds the
    // pair for a reason of the meeting (a link both ends name, a door while its knocker is outside, a carry, a relayed or
    // direct-in-place joining connection), standby(peer) -> the pair is a subroom pipe's warm standby }. A standby carries
    // no beat at either end (TURN.9, SUB.9.4), whatever reason the page has for the pair (its target end opened it from a knock).
    // A pair my page stops wanting keeps its beat for FH_UNLINK ticks of grace, as the
    // law's want clock; a seat that is not seated wants every pair. Heard-from or not, and the same for every seat, a
    // viewer included. The returned order is io.peers() order.
    const beatWant = new Map();   // peer -> { pc, at: the seat tick it was last wanted }
    const fhopLaw = () => GifOS.meshFhop || (typeof require === 'function' ? require('../fhop.js') : null);
    function beatTargets(io) {
      const s = raw(), t = s ? s.TICK : 0, K = GifOS.meshConsts ? GifOS.meshConsts.consts : (typeof require === 'function' ? require('../consts.js').consts : null);
      const seated = !!(s && s.hasCoord && s.state === 3);
      const list = io.peers(), here = new Set(list);
      for (const k of Array.from(beatWant.keys())) if (!here.has(k)) beatWant.delete(k);
      for (const pid of list) {
        const pc = io.pc(pid); let w = beatWant.get(pid);
        if (!w || w.pc !== pc) { w = { pc, at: t }; beatWant.set(pid, w); }   // a new connection to this peer starts its own grace
        if (!seated || io.wanted(pid)) w.at = t;
      }
      const grace = K ? K.FH_UNLINK : 0, sb = (p) => typeof io.standby === 'function' && !!io.standby(p);
      return fhopLaw().fhBeatTargets({ linkPeers: () => list, linkOpen: (r, p) => !!io.open(p), held: (r, p) => { if (sb(p)) return false; const w = beatWant.get(p); return !!w && t - w.at <= grace; } }, 0);
    }

    // ---- STG.1 the stage beat (the Seat laws' js/mesh/stgbeat.js) ---------------------------------------------------
    // The table of the stagers I hear: key 'stg:' + peer id -> { seen, at, newest }, on the page's own clock (ms; the Core
    // hands `now`). The Core checks a beat's form and signature; the law decides whether it is new, whom it goes on to
    // (my beat targets, SUB.9.4, except the peer it came from) and when a stager reads stale. Every seat runs it alike.
    const stgTab = new Map();
    const stgLaw = () => GifOS.meshStgBeat || (typeof require === 'function' ? require('../stgbeat.js') : null);
    const stgW = () => { const T = GifOS.timings || {}, K = GifOS.meshConsts ? GifOS.meshConsts.consts : (typeof require === 'function' ? require('../consts.js').consts : {}); return { stale: T.STG_BEAT_STALE_MS, seen: K.STG_BEAT_SEEN, forget: T.STG_BEAT_FORGET_MS }; };
    const stageBeatWanted = (key, b, t, now) => stgLaw().stgWanted(stgTab, key, b, t, now, stgW());
    const stageBeatTake = (key, b, t, now) => stgLaw().stgTake(stgTab, key, b, t, now, stgW());
    const stageBeatStale = (key, now) => stgLaw().stgStale(stgTab, key, now, stgW());
    const stageBeatForget = (now) => stgLaw().stgForget(stgTab, now, stgW());
    const stageBeatAt = (key) => { const e = stgTab.get(key); return e ? e.at : 0; };   // when I last took a beat of this stager (0: never)
    const stageBeatTargets = (io, from) => stgLaw().stgTargets(beatTargets(io), from);
    const stageBeatAges = (now) => { const o = {}; for (const [k, e] of stgTab) o[k] = now - e.at; return o; };   // every stager I hear: ms since its last beat

    // ---- per tick (after the seat's tick) -------------------------------------------------------------------------
    function afterTick() { const s = raw(); feed(s); if (s && !(s.TICK & 63)) factsSweep(s.TICK); bump(); stScope(); stResend(); replayNew(); refan(); }

    // seen(gid, lk): a gossip frame I already took, one behind its source's mark, or a copy over a channel whose copy of it
    // was refused for that channel (the wire skips the signature check for all three)
    // A state frame (st) is seen when it is at or below its author's kept number (LAW ST), never by gid.
    const seen = (gid, lk, st) => { if (typeof gid !== 'string') return false; const a = gid.slice(0, gid.lastIndexOf(':')); if (st) { const k = kept.get(a), n = gseqOf(gid, a); return !!k && Number.isFinite(n) && n <= k.n; } return gseen.has(gid) || gref.has(copyKey(gid, lk)) || gstale(gid, a); };
    // DEBUG: the raw app list of my fold and the facts I hold of the ones it names
    const adFacts = () => { const s = raw(), d = s && s.rootDig; return !d ? null : { t: s.TICK, at: d.at, raw: (d.apps || []).map((e) => [String(P(e.id)).slice(0, 8), e.k, (() => { const f = facts.get(e.id); return !f ? 'no-fact' : [f.v, f.a ? f.a.ts : 'no-ad']; })()]), all: Array.from(facts.values(), (f) => [String(f.p).slice(0, 8), f.v, f.a ? f.a.ts : 0]) }; };
    return { adFacts, ids, view, gossip, gossipRecv, countForged: () => { counters.gspForged++; }, seen, stAckOut, stAck, stHash, stPairs, stPush, stKeeps, stForget, stIsSection, stStats, setKicks, kickTally, kickDevs, kickCarry, kicked, setLeaf, setRefuses, hosts, hostsKnown, roomDigest, people, meetingFar, meetingPeople, massLeave, members, holds, beatTargets, stageBeatWanted, stageBeatTake, stageBeatStale, stageBeatForget, stageBeatAt, stageBeatTargets, stageBeatAges, standbyCands, sideOut, sideIn, afterTick, bump };
  }

  const api = Object.freeze({ create, makeIds });
  GifOS.meshPortLayer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
