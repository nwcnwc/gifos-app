/*
 * recv-entry.js: the frame handlers of a seat that is not (yet) seated (port unit S7a): the greeter list, the
 * door's WHOHOME and HOME, FIND and its ack, a heal order (FINDLEAF), PLACE, NOROOM, the reclaim answers, and PP.
 * Ported line for line from the 0.9.25 sim (mesh_seat.inc at gifos 37d787b2d). The dispatcher that calls them is
 * recv.js. HANDOFF / TAKEOVER / TAKEN and PLACED are served by handlers other units own (l16Handoff, l16Taken in
 * island.js, l31OnPlaced in instant.js); serveReclaim is in entry.js.
 *
 * Port notes (see seat.js for the conventions):
 *   gate()      the sim's gate-measurement hook is left out (no seat reads it).
 *   COMPACT_*, L25_TWICE   the sim's counters are w.lv counters.
 *   L31_VIA     the `ijvia` gate lever (OMap<int,int>) is `this.w.L31_VIA` (a Map, or unset = empty).
 *   vector copies (roster=m.roster, lastGreeters=m.list, rcPend=m) are copied, never shared.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const seatM = req('./seat.js', 'meshSeat');
  const { cellOk, coordStr } = req('./shared.js', 'meshShared');
  const { Seat, FREE, roomTerm, islandStand } = seatM;
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const topo = req('./topo.js', 'meshTopo');
  const { eraseFirst } = req('./util.js', 'meshUtil');

  const K = C_.consts, E = C_.enums;
  const { ckey, ckPc, unckey, down, pcDepth } = topo;
  const C = topo.C;
  const newMsg = (t) => msg.newMsg(t);
  const kvCopy = (a) => a.map((e) => ({ k: e.k, v: e.v }));


  Seat.unit('mesh_seat.inc recv entry handlers', {
    // C++: mesh_seat.inc:Seat::onGreeters
    onGreeters(m) {
      const TICK = this.TICK, id = this.id, lv = this.w.lv;
      if (m.sr !== this.sr) { this.trace('SUB.1.1-OTHERDOOR', id, this.hasCoord ? this.coord : null, 'knocked=%d mine=%d n=%d tag=%d', m.sr, this.sr, m.list.length, m.tag); return; }   // SUB.1.1: an answer is read at the door that was knocked
      if (this.cutHalf.size && this.state !== 3 && this.sr === 0) m.list = m.list.filter((g) => !this.cutHalf.has(g));   // TURN.5.3: the seats that left with me are listed for a moment more, and are no room to enter
      if ((this.state === 0 || this.state === 1) && this.l45Stale(m.list)) { this.reJoin = true; this.f.wake(id); return; }   // L45
      if (this.foundKnock && this.state === 3 && m.list.length === 0) { this.foundKnock = false; this.islandAsked.clear(); this.entEp.clear(); }
      if (m.list.length === 0 && m.tag === 3 && this.sr > 0 && this.state !== 3) { this.trace('SUB.10-DOOR-GONE', id, null, 'sr=%d', this.sr); this.subLeave(0, 'door-gone'); return; }   // SUB.10.7: the door I knock is empty and no grant is mine: its subroom is gone (it walked, or everyone left). I am a joiner of the meeting: door 0, as any joiner
      if (m.list.length === 0) {
        if (this.state === 0 && m.tag === 4 && this.sr === 0) { if (this.f.fabricSubAsk(id) === 1) { this.trace('SUB.2-WAIT', id, null, 'door0=empty'); this.l16Backoff('sub-ask'); return; } if (!this.wasSeated) { if (this.f.fabricSubProbe(id)) this.trace('SUB.2.5.1-KNOCK', id, null, 'door0=empty');   /* SUB.2.5.1: at tag 4 my knock is my look: the door list it brought, if it changed, is probed */ this.trace('SUB.2.5-HOLD', id, null, 'door0=empty'); this.l16Backoff('sub-held', K.TURN_RETRY); return; } }   // the first door is empty but the meeting lives behind other doors: ask first. SUB.2.5: for a newcomer tag 4 never founds (the relay's word is proof the room exists): refused, it stays a joiner, knocks again on the held pace and asks again when the wait is over. A seat that sat in this meeting (wasSeated: back at the door after a requeue or a cut's leave) is a room that runs: refused or with no service it founds here as before (below)
        if (this.state === 0) { this.l861Found();   /* L8.61 */ this.genKey = this.linkKey; this.lineAt = TICK; /* L8.52.3: before take(): my registration at the door carries my epoch */ this.take({ pc: 0, r: 0, i: 0 }, -1, [], -1, -1, [], -1); this.lineAdopt(id, TICK, 'genesis'); this.l850Seated = false; /* L8.50.3: the first page has admitted nobody yet */ }
        else if (this.state === 3) { this.lastGreeters = []; this.greetersAt = TICK; if (m.tag === 3 && this.sr > 0) { this.trace('SUB.2-DOOR-EMPTY', this.id, this.coord, 'sr=%d', this.sr); this.f.fabricSubDoor(this.id); } }   // the relay forgot my door: the page asks for a fresh grant for it; my room runs on its links meanwhile
        return;
      }   // a seated seat records the empty list too; R3: empty list => I minted the genesis key & found the home
      if ((this.state === 0 || this.state === 1) && this.joinStart < 0) this.joinStart = TICK;
      if ((this.state === 0 || this.state === 1) && this.joinStart >= 0 && TICK - this.joinStart > K.STRAND_TTL && (this.lastReach < 0 || TICK - this.lastReach > K.STRAND_TTL) && !this.l16Saw && !this.evilDoor) { this.stranded = true; this.strandedAt = TICK; return; }   // R6
      for (const g of m.list) this.dials.heard(g);   // L17
      this.lastGreeters = m.list.slice(); this.lastGreetersAt = m.listAt.slice(); this.greetersAt = TICK;
      this.e3Note(m.list);   // E3.A: a stranger on the list wants the next audit listing
      this.ddKnockAt = -1;   // TURN.5.4: the list is here
      this.l3109Room(m);   // L3.10.9: before anything asks the list: is my remembered cell's room at this door?
      this.l8511Note();   // L8.54.11 (mesh_roomterm.inc): a word with no kind yet
      this.subLead();   // SUB.2.8 (1)
      if (this.doorWordList(m)) return;   // FHOP.8.2 (mesh_island.inc): the friend whose door word I heard is listed: asked now
      if (this.foundKnock && this.state === 3) { this.foundKnock = false; const un = this.l813Unfound(m); this.islandAsked.clear(); this.entEp.clear(); if (un) return; }   // L8.1.3 (mesh_roomterm.inc)
      if (this.state === 3) this.l853Door();   // L8.53.3 (mesh_island.inc): the door's second word for a vouch I hold
      if (m.tag === 1) { const st = this.l3117Stray(m.list); if (st === 2) return; if (st === 0) this.keyAsk(m.list); }   // L3.11.7 (C++: onGreeters)   // L3.11.6: the door refused my registration (C++: onGreeters)
      if (this.state === 1 && this.islandAskAt < 0 && !this.l8471() && this.l8475()) { this.l411Verdict(); return; }   // L8.47.5 with L8.54.11: the fresh list says the pair is the blocked pair: its entry from now
      if (this.state === 0 && this.entryTerm()) { this.islandAsk(m.list); return; }   // L8.2
      if (this.state === 0) {
        const mt = this.matesOf(m.list), pl = mt.length ? mt : m.list;   /* SUB.2.8 (2) */
        const more16 = []; let g = !this.l16Ref.size ? pl[Math.floor(this.rng() * pl.length)] : this.l16Door(pl, more16);
        { const via = this.w.L31_VIA; const dv = via ? via.get(id) : undefined; if (dv !== undefined && m.list.includes(dv)) g = dv; }
        { const dv = this.l853Pick(m.list); if (dv >= 0) g = dv; }   /* L8.53.4 */
        this.gateway = g; this.entNote(g); if (this.f.fabricDoors()) { this.l16AskOne(g); this.l16Hedged = false; }
        const w = newMsg('WHOHOME'); w.from = id; w.ttl = 60; if (!this.oldCell && !islandStand(this, E.IS_L31)) w.l31 = 1; this.emit(g, w);
        if (this.f.fabricDoors()) for (const x of more16) if (x !== g) { this.entNote(x); this.l16Ask.push(x); const w2 = newMsg('WHOHOME'); w2.from = id; w2.ttl = w.ttl; this.emit(x, w2); }   /* L16.20 */
        this.state = 1; this.retryAt = TICK;
      }
      this.islandFork(m.list);   // L8.3
      if (this.state === 3 && this.coord.pc === 0 && TICK - this.rookSeenAt > K.STRAND_TTL && !this.islandFounder && !(this.l850Lone())) {   /* L8.50.3: so is the first page while it has admitted nobody */   // L8.4
        let other = false; for (const g of m.list) if (g !== id && g >= 0) { other = true; break; }
        if (other) { this.requeue('rook-silent-split'); return; }
      }
      this.loneGreet();
      if (this.state === 3 && this.coord.pc === 0 && TICK - this.seatedAt > 80) {
        let full = true;
        for (let r = 0; r < C && full; r++) for (let i = 0; i < C && full; i++) if (!this.occ.has(ckey({ pc: 0, r, i }))) full = false;
        const quiet = TICK - this.churnAt() > 300 && TICK - this.healAt > 300;
        if (full && !quiet) return;
        const known = new Set();
        for (const [k, v] of this.occ) { if (v < 0) continue; const ew = this.elsewhere.get(v); if (ew !== undefined && TICK - ew <= K.RELAY_TTL && !this.firstHandLive(k)) continue; known.add(v); }
        const next = new Map();
        const need = full ? 8 : 2;
        if (this.f.fabricDoors()) {   // L8.49: of the strangers I greet below and have no path to, one is dialled: the one dialled longest ago, the next id above my own first
          let l849Prev = this.l849Pick;   // L8.49.1: the stranger the last listing dialled
          { let reach = false; for (const g of m.list) if (g >= 0 && g !== id && !known.has(g) && (this.f.fabricLinkCarries(id, g) || this.f.fhopFriendFor(id, g))) { reach = true; break; } if (!reach) l849Prev = -1; }   // ...and only where a connection or a friend of mine reaches some stranger
          this.l849Pick = -1; const kept = new Map(); let best = -1, bestAt = 0, bestK = 0;
          for (const g of m.list) if (g >= 0 && g !== id && !known.has(g)) {
            if ((this.strangeSeen.has(g) ? this.strangeSeen.get(g) : 0) + 1 < (this.l853Greet(g) ? 1 : need)) continue;   /* L8.53.1 */
            const a = this.l849At.get(g); const at = a === undefined ? -1 : a; if (at >= 0) kept.set(g, at);
            if (this.f.fabricLinkCarries(id, g) || this.f.fhopFriendFor(id, g)) continue;
            if (g === l849Prev) continue;   // L8.49.1: the stranger I dialled on the last listing and still have no path to takes its turn on a friend's channel (direct, then a friend, in turn)
            const k = g > id ? g - id : g - id + 2147483648;   // the turn starts at the next id above my own, so a ring's seats spread over the other ring's
            if (best < 0 || at < bestAt || (at === bestAt && k < bestK)) { best = g; bestAt = at; bestK = k; }
          }
          this.l849At = kept; if (best >= 0) { this.l849Pick = best; this.l849At.set(best, TICK); }
        }
        for (const g of m.list) if (g >= 0 && g !== id && !known.has(g)) {
          const seen = (this.strangeSeen.has(g) ? this.strangeSeen.get(g) : 0) + 1; next.set(g, seen);
          if (seen >= 2) { this.xrOk.set(g, TICK); if (this.xrOk.size > K.RELAY_CAP) { const old = []; for (const [k, v] of this.xrOk) if (TICK - v > 2 * K.RELAY_TTL) old.push(k); for (const o of old) this.xrOk.delete(o); } }
          if (seen >= need || this.l853Greet(g)) { const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = id; this.emit(g, h); next.set(g, Math.min(seen, need)); }   // L8.5.4: greet a persistent stranger on every listing (a HELLO over a friend can die with the friend's dark spell)
        }
        this.strangeSeen = next;   // ids no longer listed/known drop out
      }
      void lv;
    },

    // C++: mesh_seat.inc:Seat::onWhoHome
    onWhoHome(m) {
      const TICK = this.TICK, id = this.id;
      if (!this.hasCoord) { if (m.from >= 0 && m.from !== id) { if (this.whAsk.size >= 8 && !this.whAsk.has(m.from)) this.whAsk.clear(); this.whAsk.set(m.from, TICK | 0); } /* L16.16 */ const h = newMsg('HOME'); h.hold = this.l8478In() ? 1 : 0;   /* L8.47.8: the one word of an empty HOME: I am on a way in */ this.emit(m.from, h); return; }
      if (m.ttl <= 0) return;
      if (m.via >= 0 && m.asker >= 0 && m.asker !== id) m.from = m.asker;   // L16.16.2: a forwarded ask names its asker in a field no hop rewrites
      if (m.via < 0 && m.from >= 0 && m.from !== id) { const r = this.f.fabricSeatNumber(id); if (r > 0 && !this.f.fabricPcRelayed(id, m.from) && this.f.fabricSeatPeers(id).indexOf(m.from) < 0) {   /* (a TURN seat whose seat link I hold is answered as ever: I am its holder; so is an ask over a relayed pc: a pair whose only path is TURN is no subroom of two) */   // SUB.13.6 THE WALK OUT: a TURN seat admits nobody: a direct ask gets a referral ("TURN seat, number r"); the knocker's "you alone" (tag 13, my number) takes it back (C++: onWhoHome)
        if (m.tag === 13) { if (m.hold === r) { this.trace('SUB.13.6-TAKEN', id, this.coord, 'from=%d r=%d', m.from, r); this.refAsk.set(m.from, TICK | 0); this.f.fabricSub13Alone(id, m.from); }   /* (its door stays: it enters my new door over it) */ return; }   // (a stale number: nothing)
        if (this.refAsk.size >= 8 && !this.refAsk.has(m.from)) this.refAsk.clear(); this.refAsk.set(m.from, TICK | 0);   // its door is not idle for ISLAND_WAIT (l16Doors)
        const h = newMsg('HOME'); h.id = id; h.tag = 13; h.hold = r; this.f.sub13Na(2); this.trace('SUB.13.6-REFER', id, this.coord, 'to=%d r=%d', m.from, r); this.emit(m.from, h); return; } }
      if (this.coord.pc === 0 || this.doorCallOn()) {   // FHOP.8: a friend called to the door answers there as a greeter
        if (this.pair4Hold(m)) return;   // PAIR.4: a lone seat with a stale list holds the ask for the list it asked for
        const h = newMsg('HOME'); h.roster = this.s1Roster(); h.id = id; h.gkey = this.genKey;
        h.askGap = this.doorAskAt < 0 ? 1000000 : (TICK - this.doorAskAt) | 0; this.doorAskAt = TICK | 0;   // one clock for the whole door, read before this answer moves it
        if (m.knock) { h.knock = true; this.f.fabricDialJoin(id, m.from); h.mass = this.l13On() && this.l13Mass(); }   // L13.25
        for (const [bk, bv] of this.byeAt) { if (ckPc(bk) !== 0 || this.occGet(bk) >= 0 || TICK - bv > K.LEASE_T) continue; h.byes.push(bk); if (h.byes.length >= C * C) break; }   // L1.5
        if (!this.l31Door(m, h)) this.emit(m.from, h);
        return;
      }
      const fwd = (x) => { if (x >= 0 && x !== id && x !== m.via) { const w = newMsg('WHOHOME'); w.from = m.from; w.asker = m.from;   /* L16.16.2 */ w.via = id; w.ttl = m.ttl - 1; w.knock = m.knock; this.emit(x, w); return true; } return false; };
      if (this.coord.i !== 0) { if (fwd(this.occGet(ckey({ pc: this.coord.pc, r: this.coord.r, i: 0 })))) return; } else { if (fwd(this.ownerId())) return; }
      if (this.l13On()) {   // L13: my way up is gone: the ask goes to a home seat I name
        let best = -1;
        for (const [k, v] of this.occ) { if (ckPc(k) !== 0 || v < 0 || v === id || v === m.via || v === m.from) continue; if (this.firstHandLive(k)) { best = v; break; } if (best < 0) best = v; }
        if (best < 0) for (const [k, v] of this.cousins) { if (ckPc(k) !== 0 || v < 0 || v === id || v === m.via || v === m.from) continue; best = v; break; }
        if (best >= 0) { this.f.fabricDialJoin(id, best); fwd(best); return; }
      }
    },

    // C++: mesh_seat.inc:Seat::l1616Answer   (L16.16: a seat asked while it had no cell answers each asker in the tick after it takes a cell)
    l1616Answer() {
      const TICK = this.TICK, id = this.id;
      const v = []; for (const [k, t] of this.whAsk) if ((TICK | 0) - t <= K.ISLAND_WAIT) v.push(k); this.whAsk.clear();
      for (const x of v) { this.trace('L16.16-ANSWER', id, this.coord, 'to=%d', x); const w = newMsg('WHOHOME'); w.from = x; w.ttl = K.WHOHOME_HOPS; this.onWhoHome(w); }
    },

    // C++: mesh_seat.inc:Seat::onHome
    onHome(m) {
      const TICK = this.TICK, id = this.id, lv = this.w.lv;
      if (m.id >= 0) this.doorAsk.delete(m.id);   // it answered: not dark
      if (this.state === 3 && m.roster.length !== 0 && m.from >= 0 && this.lateAsk.has(m.from)) { this.lateAsk.clear(); if (this.islandFounder && this.l850Lone()) { this.trace('L8.47.3-LATE', id, this.coord, 'from=%d', m.from); this.c7Yield(this.ringName(), 'L8.47.3-late'); this.c7Old.clear(); this.l851Up = -1; this.c7At = K.C7AT_NEVER; this.f.relayUnlist(id); return; } }   // L8.47.3 (mesh_roomterm.inc)
      const noCell = m.id < 0;   // L16.18: the answerer holds no cell (its HOME carries no id): the one meaning of "no room yet"
      if (this.state === 1 && noCell && m.from >= 0 && m.from !== this.id && this.l8471() && this.lastAsked < 0 && this.islandAsked.has(m.from)) { this.lastAsked = m.from; this.trace('L16.16.1-HELD', this.id, null, 'via=%d', m.from); }   // L16.16.1: "no room yet" from a mate I asked: its answer will carry my FIND
      if (this.state === 1 && noCell && m.from >= 0 && m.from !== id && this.islandAsked.has(m.from) && (m.hold > 0 || m.from < id)) {   /* L8.47.8: only a page on a way in, or the page that founds before me, holds my founding */ if (this.ehFrom.size >= 16) this.ehFrom.clear(); if (!this.ehFrom.has(m.from) && (this.ehFrom.add(m.from), true) && this.ehAskAt < 0) this.ehAskAt = TICK | 0; this.ehAt = TICK | 0; }   // L8.47.2 (mesh_roomterm.inc): the answer to an ask of mine this entry
      if (this.l13On() && this.state === 3 && m.knock && (m.byes.length >= 2 || m.mass)) { let n = 0; for (const v of this.byeIds.values()) if (TICK - v <= K.LEASE_T) n++; let d = 0; for (const t of this.l13DownAt) if (TICK - t <= K.LEASE_T) d++; if (n + d >= 1) this.l13MassHeard(); }   // L13
      if (this.state === 3 && TICK - this.rosterAskAt > 120) return;   // a SEATED seat hears HOME only as the answer to its own WHOHOME
      if (m.askGap >= 0) this.askGap = m.askGap | 0;   // the door's one clock, as of this answer
      if (m.gkey) { const rk = this.state === 3 && this.hasCoord && this.coord.pc === 0 && this.genKey !== m.gkey; this.genKey = m.gkey; if (rk) { this.trace('L3.11.6-REKEY', id, this.coord, 'from=%d', m.from); this.emitRelay(this.genKey); } }   // THIS meeting's genesis key. L3.11.6: a seated Section-1 seat whose key changed registers under it now (C++: onHome)
      if (this.state === 1 && roomTerm(this, 1) && m.from >= 0 && this.c7Old.has(m.from) && TICK - this.c7At < K.RELAY_TTL && !this.l853Stays(m) && !this.stayGone() /* L8.5.11 */) return;   // L8.5; L8.5.3: unless its HOME names a ring below the one I left (it re-seated in the ring we move toward: the carrier)
      if (this.state === 1 && this.l851Moves(m)) return;   // L8.5.1
      if ((this.state === 1 || (this.state === 2 && m.from >= 0 && m.from === this.lastAsked)) && m.l31 === 1 && this.l31TakeDoor(m)) return;   // L31.1; L31.1.1: also while my FIND is out at that door (its proposal stands for the FIND, which it took in and answers with this HOME alone)
      if (this.state === 1 && this.oldCell && this.rcSentAt >= 0 && TICK - this.rcSentAt < K.RC_RESEND && m.roster.length) { this.roster = kvCopy(m.roster); this.haveRoster = true; this.lastReach = TICK; return; }   // L3.11.3: my RECLAIM round is in flight; a HOME now (the reload tree memory's burst) keeps its roster but starts no round and seats me nowhere: as a newcomer I would close the door its RECLAIMED comes back on
      if (this.state === 1 && this.oldCell && this.rcTries < 2 && !(this.rcPendAt >= 0) && m.roster.length && (this.rcTries > 0 || ((this.rcRtN = 0), (this.rcRtAt = -1), true)) && this.tryReclaim(m.roster, m.from)) { this.rcGreeter = m.from; this.rcTries++; this.roster = kvCopy(m.roster); this.haveRoster = true; this.lastReach = TICK; this.retryAt = TICK; return; }   // L3.10
      if (this.state === 1 && this.oldCell && (this.rcPendAt >= 0 || this.rcRound2) && m.roster.length) { this.roster = kvCopy(m.roster); this.haveRoster = true; this.lastReach = TICK; return; }   // L3.10.6
      if (this.state === 1) {
        if (noCell) { const rnd = (this.l53HedgeFor === this.retryAt); this.retryAt = TICK - 10; this.l532Empty(m.from, rnd); return; }
        this.ref13 = -1; this.ref13R = -1;   // SUB.13.6: a plain greeter opened: an ordinary joiner
        if (this.entryTerm() && m.from >= 0) { this.gateway = m.from; this.islandAskAt = -1; this.islandAskN = 0; this.subEarly = false; this.j12At = -1; this.kdAt = -1; this.islandAsked.clear(); this.islandLast = false; }
        if (m.line >= 0) { this.lineAdopt(m.line, m.lineAt, 'home'); if (m.lineF) this.lineFork = true; }
        this.roster = kvCopy(m.roster); this.haveRoster = true; this.lastReach = TICK; this.seatTries = 0; this.resumeTries = 0;
        let t;
        if (this.f.fabricDoors() && m.from >= 0) { this.gateway = m.from; t = lv.L16PICK ? this.pickRoster() : m.from; this.l16Gateway(m.from, lv.L16PICK === 2 ? -1 : t); }   // L16
        else t = this.pickRoster();
        if (t >= 0) this.askSeat(t); else this.retryAt = TICK - 10;
      } else if (this.state === 3 && m.roster.length) {
        this.roster = kvCopy(m.roster); this.haveRoster = true; this.rmHomeAt = TICK;   // L11
        if (this.hasCoord && this.coord.pc !== 0 && this.coord.i === 0) { const oc = this.ownerCoord(); if (oc && oc.pc === 0) { const ok = ckey(oc); if (!this.byeAt.has(ok) && !this.firstHandLive(ok) && TICK - this.lastAck >= K.L9_LONE) for (const b of m.byes) if (b === ok) { this.byeAt.set(ok, TICK); if (this.occ.has(ok)) { this.occDrop(ok, 'ring-bye'); this.live.delete(ok); this.kidful.delete(ok); } this.trace('BYE-LEARNED', id, oc, 'from=%d', m.id); break; } } }   // L50: a deep seat that heard nothing from its anchor for L9_LONE learns the anchor's goodbye from the home roster (this was L9.9's BYE-LEARNED)
        if (this.l13('L13.9') && this.hasCoord && this.coord.pc !== 0 && this.coord.i !== 0) {
          const H = { pc: this.coord.pc, r: this.coord.r, i: 0 }; const chain = FREE.l13Chain(this, H); const nc = chain.length;
          for (let l = 1; l < nc; l++) {
            if (chain[l].pc !== 0) continue; const ok = ckey(chain[l]); if (this.firstHandLive(ok) || this.translost.has(ok)) continue;
            for (const e of m.roster) {
              if (e.k !== ok) continue; const cur = this.occGet(ok);
              if (e.v >= 0 && e.v !== id && cur !== e.v && !this.liveElsewhere(e.v, ok) && (cur < 0 || !this.heardAt(ok, cur))) { this.live.delete(ok); this.liveBy.delete(ok); this.setOcc(ok, e.v); this.noteS1(ok); this.f.fabricDialJoin(id, e.v); this.l13HomeNewsAt = TICK; this.trace('L13-HOMESEAT', id, chain[l], 'from=%d v=%d was=%d lvl=%d', m.id, e.v, cur, l); }
              break;
            }
          }
        }   // L13.9
        {
          const lone = this.hasCoord && this.coord.pc === 0 && !this.hearRook();
          let put = 0;
          if (this.hasCoord && ((this.coord.pc !== 0 && this.coord.i === 0) || lone)) {
            let nr = 0;
            for (const e of m.roster) {
              if (++nr > C * C) break;
              if (ckPc(e.k) !== 0 || !cellOk(e.k) || e.v < 0 || e.v === id || this.firstHandLive(e.k) || (this.translost.has(e.k) && !(lone && this.occGet(e.k) < 0)) || (lone && !this.ownedLinkCell(e.k))) continue;
              const cur = this.occGet(e.k);
              if (cur !== e.v && !this.liveElsewhere(e.v, e.k) && (cur < 0 || (lone ? (this.rivalId >= 0 && cur === this.rivalId && !this.heardAt(e.k, cur)) : !this.heardAt(e.k, cur)))) { this.live.delete(e.k); this.liveBy.delete(e.k); this.setOcc(e.k, e.v); this.noteS1(e.k); put++; }
            }
          }
          if (put) this.l13HomeNewsAt = TICK; if (put && lone) this.announce();
        }
      }
    },

    // C++: mesh_seat.inc:Seat::onFind
    onFind(m) {
      const TICK = this.TICK;
      if (m.ttl > K.FIND_TTL) m.ttl = K.FIND_TTL; if (m.tag !== 1) this.l711Took(m);   // L7.11; FIND hop budget clamp
      if (this.f.fabricDoors() && m.tag !== 1 && m.nc >= 0 && m.nc !== this.id) this.dials.heard(m.nc);   // L16.3 + L17
      if (m.tag === 1) this.serveCompact(m);
      else {
        if (m.nc >= 0) { this.knockAt.set(m.nc, TICK); if (this.knockAt.size > 64) eraseFirst(this.knockAt); }
        if (m.nc >= 0 && m.from === m.nc && this.hasCoord && this.state === 3 && this.coord.pc === 0 && this.f.fabricDoors()) this.l16Anchor(m.nc);   // L16.2
        this.findNc = m.nc; this.serveFind(m); this.findNc = -1;
      }
    },

    // C++: mesh_seat.inc:Seat::onFindAck
    onFindAck(m) {
      if (m.fOwn === this.id && m.fCnt > 0) { this.l711Acked(m); return; }   /* L7.11.2: a keeper's word on a FIND I handed it */
      if (this.state === 2 && m.nc === this.id && m.from === this.lastAsked && this.findAckAt < 0) this.findAckAt = this.TICK;
    },

    // C++: mesh_seat.inc:Seat::onFindLeaf
    onFindLeaf(m) {
      const TICK = this.TICK;
      if (m.tag === 12 && m.hole.pc === 0 && this.hasCoord && this.coord.pc !== 0) this.l9DrainNote();   /* L9.12.24: a home pull order reached me */
      if (roomTerm(this, 1) && m.from >= 0 && m.from !== this.id && this.hasCoord && this.state === 3 && this.coord.pc === 0 && TICK - this.c7At >= K.RELAY_TTL) { let c7Seen = false; for (const v of this.l829Bye.values()) if (TICK - v <= K.RELAY_TTL) { c7Seen = true; break; } const r = this.l828RingOf(m.from); if (c7Seen && r >= 0 && r !== this.ringName()) return; }   // L8.37
      if (this.l2514Drop(m)) return;   // L25.14
      if (m.tag === 12 && m.mass && this.l13On() && this.hasCoord && this.state === 3) { let n = 0; for (const b of this.byeAt.values()) if (TICK - b <= K.LEASE_T) n++; let d = 0; for (const t of this.l13DownAt) if (TICK - t <= K.LEASE_T) d++; if (n + d >= 1) this.l13MassHeard(); }   // L13.7.1: a home pull carries its puller's mass word (as MEET does): I take it when I hold a goodbye or a closed link of my own
      if (m.from >= 0 && m.from !== this.id) { if (this.l25Bad(m.from)) return; this.l25OrderBy = m.from; this.l25OrderAt = TICK; }
      { const sv = this.flCur, sva = this.flCurAt, svl = this.flCurL; this.flCur = m.fo >= 0 ? m.fo : m.from; this.flCurAt = m.fo >= 0 ? m.foAt : TICK; this.flCurL = m.fo >= 0 ? m.foL : TICK; this.l1d7Hop = m.from; this.findLeaf(m.hole, m.nbrs, m.ttl, m.tag, m.from); this.l1d7Hop = -1; this.flCur = sv; this.flCurAt = sva; this.flCurL = svl; }   // L25.7
    },

    // A newcomer that has flagged its own gateway (it sent a placement naming no neighbours) takes another door: from
    // then on its searches ask to be answered directly, so an honest placement no longer arrives through the flagged seat.
    // C++: mesh_seat.inc:Seat::l2520Door
    l2520Door(bad) {
      if (!this.f.fabricDoors() || this.hasCoord || this.state !== 2 || bad < 0 || bad !== this.gateway || this.l16GwClosed || !this.l25Bad(this.gateway)) return;
      this.l16GwClosed = true; this.trace('L25.20-DOOR', this.id, null, 'gateway=%d', this.gateway);
    },

    // C++: mesh_seat.inc:Seat::onPlace
    onPlace(m) {
      const id = this.id, lv = this.w.lv;
      if (this.l44Answer(m)) this.state = 2;   // L44.6: the answer to my own FIND, after an early re-ask sent me back to the door
      if (this.state === 2 && (m.l31 === 7 || m.l31 === 9)) return;   // L31.4: a withdrawal is no placement: the seeker has already moved on, and it names no neighbours
      if (this.state === 2 && this.l317Declined(m)) { this.trace('L31.7-DECLINED', id, m.coord, 'owner=%d at=%d', m.owner, m.ppAt); if (m.nc === id && m.owner >= 0 && m.owner !== id) { const p = newMsg('SITPONG'); p.ck = ckey(m.coord); p.id = id; p.tag = 2; this.emit(m.owner, p); this.l711Reask('spent'); }   /* L31.7.2: the decline is said and my search asks again */ return; }   // L31.7: a placement I declined while seated is no answer to this search
      if (this.state === 2 && roomTerm(this, 1) && this.TICK - this.c7At < K.RELAY_TTL && (this.c7Old.has(m.owner) || this.c7Old.has(m.from)) && !this.l853Stays(m) && !this.stayGone() /* L8.5.11 */) return;   // L8.5 (L8.5.3: a placer already seated in the ring we move toward names it below the ring I left)
      if (this.state === 2 && this.l851Moves(m)) return;   // L8.5.1
      if (this.state === 2 && this.l25BadPlacer.size && (this.l25Bad(m.owner) || this.l25Bad(m.from))) { this.trace('L25-BADPLACER', id, null, 'owner=%d', m.owner); this.l2520Door(m.from); if (m.nc === id) this.l711Reask('badplacer', m.owner >= 0 ? m.owner : m.from); return; }
      if (this.state === 2 && m.nbrs.length === 0 && ckey(m.coord) !== 0) { lv.L25_TWICE++; this.l25Mark(m.owner, true); this.trace('L25-BARE-PLACE', id, m.coord, 'owner=%d', m.owner); this.l2520Door(m.owner); if (m.nc === id) this.l711Reask('bare', m.owner >= 0 ? m.owner : m.from); return; }   // L25
      if (this.state === 2) { if (m.line >= 0) { this.lineAdopt(m.line, m.lineAt, 'place'); if (m.lineF) this.lineFork = true; } this.take(m.coord, m.owner, m.nbrs, m.pp, m.ppAt, m.row, m.ppL); if (this.pp >= 0 && this.pp !== id) this.placer = this.pp; this.l53Enter(); return; }   // placer: only this intake
      if (this.state === 3 && m.nc === id && m.owner >= 0 && m.owner !== id && m.l31 !== 5 && m.l31 !== 7 && m.tag !== 1 && this.hasCoord && !(m.owner === this.myPlacer && m.ppAt === this.ppAt)) this.l317Decline(m);   // L31.7
      if (this.state === 3 && (m.l31 === 5 || m.l31 === 7 || m.l31 === 9) && this.l31Replace(m)) return;   // L31.4
      if (this.state === 3 && m.tag === 1 && m.nc === id) lv.COMPACT_PLACES++;
      if (this.state === 3 && m.tag === 1 && m.nc === id && this.hasCoord && !this.moving && !this.hasChildren() && pcDepth(m.coord.pc) < pcDepth(this.coord.pc) && !this.firstHandLive(ckey(m.coord))) {
        let trailing = true; for (let j = this.coord.i + 1; j < C; j++) if (this.occGet(ckey({ pc: this.coord.pc, r: this.coord.r, i: j })) >= 0) { trailing = false; break; }   // re-validate clean departure
        if (trailing && this.gaAsked(m)) { lv.COMPACT_MOVES++; this.doMove(m.coord, m.owner, m.nbrs, m.pp, m.ppAt, m.ppL); if (this.moving && ckey(this.coord) === ckey(m.coord)) this.gaStart(m.owner); }   // L41 (gapa.js): only for a FIND I sent; the move asks a second word   // a contested destination is caught by E2 -> rollbackMove
      }
    },

    // C++: mesh_seat.inc:Seat::onNoRoom
    onNoRoom(m) {
      const TICK = this.TICK, id = this.id;
      if (m.tag === K.L711_TAG) { const g = (this.state === 2 && this.findAckAt >= 0) ? this.lastAsked : -1; if (this.l711Reask('lost') && g >= 0) this.l7114Again = g; return; }   // L7.11; L7.11.4: and the greeter that acknowledged it is asked again
      if (this.state === 2) {
        if (m.nd >= this.w.lv.SPREAD_MINDEPTH) this.noroomSeen++; this.triedSilent.delete(m.id); if (this.lastAsked >= 0) this.triedSilent.delete(this.lastAsked); this.retryAt = TICK;
        if (this.f.fabricDoors() && m.split && this.l16Next < this.l16List.length) { this.trace('L16-SPLIT-FAN', id, null, 'from=%d rest=%d', m.id, this.l16List.length - this.l16Next); this.l16Wave(this.l16List.length); return; }   // L16
        if (this.f.fabricDoors() && m.gwc && m.id >= 0 && m.id !== id && this.f.fabricLinkState(id, m.id) === E.LS_OPEN && this.haveRoster && this.roster.length && ++this.seatTries <= 6) { this.askSeat(m.id, true); return; }   // L16.3
        if (this.haveRoster && this.roster.length && ++this.seatTries <= 6) { const t = this.pickRoster(); if (t >= 0) { this.askSeat(t); return; } }
        this.seatTries = 0; this.join();
      }
    },

    // C++: mesh_seat.inc:Seat::onReclaimed
    onReclaimed(m) {
      if (m.nc === this.id) this.rcRtAt = -1;   // L3.11.2: answered
      if (m.nc === this.id) this.rcSentAt = -1;   // L3.11.3: answered
      if (m.nc === this.id && m.gkey) this.genKey = m.gkey;   // L3.11.5: the hand-back carries this meeting's genesis key (C++: onReclaimed)
      const TICK = this.TICK, id = this.id;
      if ((this.state === 1 || this.state === 2) && m.nc === id && this.oldCell) {
        if (m.tag === 1 && m.ck === this.oldCell - 1) { this.oldCell = 0; this.rcPendAt = -1; this.rcTakeAt = this.TICK; this.trace('RECLAIM-TAKE', id, m.coord, 'from=%d beside', m.owner); if (m.line >= 0) { this.lineAdopt(m.line, m.lineAt, 'reclaim'); if (m.lineF) this.lineFork = true; } this.l850Seated = true;   /* L3.11.11: the room's lineage with the cell; a cell a neighbour hands back is no ring of one (L8.50) */ this.take(m.coord, m.owner, m.nbrs, m.pp, m.ppAt, [], m.ppL); if (this.pp >= 0 && this.pp !== id) this.placer = this.pp; this.l53Enter(); return; }   // the hole's mover already holds my old cell
        if (m.tag === 2 && ckey(m.coord) === this.oldCell - 1) { this.oldCell = 0; this.rcPendAt = -1; this.rcTakeAt = this.TICK; this.trace('RECLAIM-TAKE', id, m.coord, 'from=%d reload', m.owner); if (m.line >= 0) { this.lineAdopt(m.line, m.lineAt, 'reclaim'); if (m.lineF) this.lineFork = true; } this.l850Seated = true;   /* L3.11.11: the room's lineage with the cell; a cell a neighbour hands back is no ring of one (L8.50) */ this.take(m.coord, m.owner, m.nbrs, m.pp, m.ppAt, [], m.ppL); if (this.pp >= 0 && this.pp !== id) this.placer = this.pp; this.l53Enter(); return; }   // L3.11
        if (ckey(m.coord) === this.oldCell - 1 && m.owner >= 0 && m.hold === 1) this.rcGot.add(m.owner);
        if (ckey(m.coord) === this.oldCell - 1 && this.rcPendAt < 0) {
          this.rcPend = msg.clone(m); this.rcPendAt = TICK; this.rcPendWait = K.RC_WAIT;
          { const dk = ckey(down(m.coord)); for (const kv of m.nbrs) if (kv.k === dk && kv.v >= 0) { this.rcPendWait = 2 * K.RC_WAIT; this.trace('RECLAIM-HOLD', id, m.coord, 'heir=%d wait=%d', kv.v, this.rcPendWait); break; } }   // L3.10.6 (I10)
          this.f.wake(id);
        }   // L3.10.4: wait RC_WAIT ticks for the cell's own occupant (a mover) to say it healed it; else take it
        // L3.10.4.1: every neighbour the hand-back names has handed the cell back as free (hold = 1): no mover is left to wait for
        if (ckey(m.coord) === this.oldCell - 1 && this.rcPendAt >= 0 && this.rcPendWait === K.RC_WAIT) { let all = true; for (const kv of this.rcPend.nbrs) if (kv.v >= 0 && kv.v !== id && !this.rcGot.has(kv.v)) { all = false; break; }
          if (all) { this.rcPendWait = 0; this.trace('L3.10.4.1-ALL', id, this.rcPend.coord, 'handed=%zu', this.rcGot.size); this.f.wake(id); } }
      }
    },

    // C++: mesh_seat.inc:Seat::onReclaimNo
    onReclaimNo(m) {
      if (m.nc === this.id) this.rcRtAt = -1;   // L3.11.2: answered
      if (m.nc === this.id) this.rcSentAt = -1;   // L3.11.3: answered
      const id = this.id;
      if (m.tag === 1 && (this.state === 1 || this.state === 2) && m.nc === id && this.oldCell && m.ck === this.oldCell - 1) { this.rcPendAt = -1; }   // L3.10.4
      if (m.tag !== 1 && (this.rcPendAt >= 0 || this.rcRound2) && m.nc === id && this.oldCell) return;   // L3.10.6
      if (m.tag === 3 && this.state === 1 && m.nc === id && this.oldCell) { this.rcPendAt = -1; this.rcRound2 = true; this.rcRound2At = this.TICK; this.rcPendWait = K.RC_WAIT; this.rcTries = 1; this.trace('RECLAIM-ROUND2', id, null, 'old=%s held', coordStr(unckey(this.oldCell - 1))); if (!this.resumeAsk()) this.join(); this.f.wake(id); return; }   // L3.10.7
      if ((this.state === 1 || (m.tag === 1 && this.state === 2)) && m.nc === id && this.oldCell) { this.movedOnFrom = this.oldCell; this.oldCell = 0; this.rcTries = 9; this.retryAt = this.TICK - 21; this.f.wake(id); }   // L3.10.5
    },

    // C++: mesh_seat.inc:Seat::onPp
    onPp(m) {
      if (m.id !== this.id || !this.hasCoord || this.state !== 3 || ckey(m.coord) !== ckey(this.coord) || m.pp < 0 || m.pp === this.id || m.ppAt < 0) return;
      if (this.pp >= 0 && !this.ppAdm(ckey(m.coord), m.pp, this.id)) return;
      this.pp = m.pp; this.ppAt = m.ppAt; this.ppL = m.ppL >= 0 ? m.ppL : this.TICK; this.ppCk = ckey(m.coord);
    },
  });

  const api = { cellOk };
  GifOS.meshRecvEntry = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
