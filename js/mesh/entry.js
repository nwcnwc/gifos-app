/*
 * entry.js: the seat's way in (port unit S3): taking a cell, announcing it, the sitting-down marks, admitting a
 * seeker, serving a FIND (Section 1, spread, descent), the held FIND, the door's answer, and the reclaim of an
 * old cell. Ported line for line from the 0.9.25 sim (mesh_seat.inc at gifos 37d787b2d). join and askSeat
 * (mesh.cpp, inline in the struct) were ported with the Seat in seat.js.
 *
 * Port notes (see seat.js for the conventions):
 *   ADMIT_SITE   the C++ thread_local label of the admit decision is `this.w.ADMIT_SITE` (the fabric's
 *                fabricAdmitLog reads the same field).
 *   descOn()     the sim's MESH_DESC measurement switch is `this.w.DESC_ON` (unset = off, as the sim by default).
 *   l33Skip      the in/out flag of serveFindS1 is a holder object { v: bool }.
 *   NOROOM_BYDEPTH / MESH_DUPLOG / MESH_MOVELOG: sim-only counters and forensics, left out (no seat reads them).
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const seatM = req('./seat.js', 'meshSeat');
  const { cellOk, ownerCoordOf, coordStr, l4Pack, fabricToken } = req('./shared.js', 'meshShared');
  const { Seat, FREE, roomTerm } = seatM;
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const topo = req('./topo.js', 'meshTopo');
  const hash = req('./hash.js', 'meshHash');
  const state = req('./state.js', 'meshState');
  const dig = req('./dig.js', 'meshDig');
  const { eraseFirst } = req('./util.js', 'meshUtil');

  const K = C_.consts, E = C_.enums;
  const { ckey, ckPc, ckR, ckI, unckey, ownedLinks, down, up, pcDepth, lastDigit, parentPath } = topo;
  const C = topo.C;
  const newMsg = (t) => msg.newMsg(t);

  // ---- free helpers the entry functions call (private copies of small statics) ---------------------------
  // C++: mesh.cpp:descOn (the MESH_DESC switch; a measurement, never read by protocol code)
  function descOn(s) { return !!s.w.DESC_ON; }
  const mtNum = (t) => msg.MT_NAMES.indexOf(t);
  const co = (c) => topo.cc(c);
  const mkCell = (pc, r, i) => ({ pc, r, i });

  Seat.unit('mesh_seat.inc entry', {
    // C++: mesh_seat.inc:Seat::take
    // nbrs is filled in place (the C++ vector<KV>& is the caller's).
    take(c, owner, nbrs, ppFrom = -1, ppTick = -1, nbrsRow = [], ppTickL = -1) {
      const e3WasS1 = this.hasCoord && this.state === 3 && this.coord.pc === 0;   // E3.M (below)
      if (!this.hasCoord || this.state !== 3) { this.cutSatAt = this.LT(); if (owner >= 0) this.islandAsked.clear(); this.islandLast = false; this.islandAskN = 0; this.subEarly = false; this.j12At = -1; this.kdAt = -1; this.islandAskAt = -1; }   // TURN.5.3.7: I sit from outside (a move keeps my clock). L8.47.9: my entry ends where I sit, at every intake (HOME, PLACE, the door's HOME): a later requeue starts a fresh round. A seat that places itself (found, genesis: owner -1) keeps the asks of the round it founded on: they are its founding's evidence (L8.1.3.1)
      this.dvHeld = false;   // L8.54.14: a seated seat is held nowhere
      this.ref13 = -1; this.ref13R = -1;   // SUB.13.6: seated: no referral stands
      this.l40WonRiv = -1; this.l40WonCk = 0; this.l40Dr.clear();   // L40.6: a new tenure: no lot and no draw comes with me
      const lv = this.w.lv, id = this.id, TICK = this.TICK;
      if (c.i >= C || c.r >= C) return;   // sanity: never take a malformed coord
      this.l381N = 0; this.l711Bad = 0; this.l7114Again = -1; this.l16Ref.clear();   // L38.1: a seated seat's next entry starts fresh (L16.20: its door record too)
      if (roomTerm(this, 1) && this.c7At > -1000000 && TICK - this.c7At < K.RELAY_TTL && !(lv.TIERS_ACTIVE && (this.cnat !== E.NAT_OPEN || this.l4NatSeen))) {
        const drop = []; for (const k of this.byeAt.keys()) if (ckPc(k) === 0) drop.push(k); for (const k of drop) this.byeAt.delete(k);   // L8.14
      }
      // PP: the proof my admitter signed with this PLACE
      if (owner >= 0 && ppFrom >= 0 && ppTick >= 0) { this.pp = ppFrom; this.ppAt = ppTick; this.ppCk = ckey(c); this.ppL = ppTickL >= 0 ? ppTickL : ppFrom === id ? ppTick : TICK; } else { this.pp = -1; this.ppAt = -1; this.ppCk = 0; this.ppL = -1; }
      this.ppAskAt = -1; this.placer = -1;
      this.mpK = 0; this.mpCk = 0; this.mpOld = 0;
      if (owner < 0 && this.hasCoord) {
        if (this.flCur >= 0) { this.mpK = 1; this.mpBy = this.flCur; this.mpAt = this.flCurAt; this.mpL = this.flCurL; }
        else if (ckey(down(c)) === ckey(this.coord)) { this.mpK = 2; this.mpBy = id; this.mpAt = TICK; this.mpL = this.mpAt; this.mpOld = ckey(this.coord); }
        if (this.mpK) this.mpCk = ckey(c);
      }   // L25.7
      this.rowGen = 0; this.rowLedgerLast = ''; this.rowGenSeenId = -1; this.rowGenSeen = -1;   // V7b
      this.rcRound2 = false; this.rcRound2At = -1; this.rcPendWait = K.RC_WAIT;
      this.f.fabricDupMint(id, c, owner);   // MESH_DUPLOG forensics: the fabric compares against its own table
      this.l115Note(c);   // L11.5 (heal.js)
      this.byeByDoor();   // D6c.4: the goodbye for the place I left while cut off goes out as I sit again
      this.trace('TAKE', id, c, 'placer=%d from=%s', owner, this.hasCoord ? coordStr(this.coord) : '-');
      this.myPlacer = owner;
      this.l13Wit.length = 0;
      if (this.l13('L13.1')) for (const kv of nbrs) { if (kv.v >= 0 && kv.v !== id && cellOk(kv.k) && this.rmWitCell(c, kv.k)) this.l13Wit.push(kv.v); }   // L13
      this.rowLedger = !(c.pc === 0 && c.i === 0 && owner >= 0);   // V4
      this.tn = ++lv.TN_SEQ;   // a new tenancy (see emit)
      this.l13Past = this.hasCoord || this.l13ReqN > 0;   // (before the new coord is set)
      this.rmBornAt = TICK; this.rmLedgerHead = -1; this.rmNewHeadAt = -1000;   // L11
      { this.rmHistAt = -1000; for (const kv of nbrs) if (kv.k === ckey(down(c))) { this.rmHistAt = TICK; break; } }
      if (this.hasCoord && ckey(this.coord) !== ckey(c)) this.live.delete(ckey(this.coord));   // L4.3.6: my stamp of the cell I leave is from before I held it: kept, its new holder reads dark at once (C++: take)
      this.coord = co(c); this.hasCoord = true; this.state = 3; if (c.pc !== 0) this.f.relayUnlist(id); /* L16.4 */ this.l16GwClosed = false; this.joinStart = -1; this.stranded = false; this.reAsk = false; this.reJoin = false; this.noroomSeen = 0; this.rowLedgerAt = -1;
      // A: self-confirm sitting-down -> seated (only the joiner upgrades).
      this.confirmSeated(ckey(c), id);
      // The neighbours a PLACE (or a heal) teaches me: my new owned links, my owner, and the admitter itself.
      {
        const ol = ownedLinks(c); const n = ol.length; const oc = ownerCoordOf(c); const hasO = oc !== null; let adm = owner >= 0;
        this.l13Greet.clear();
        if (this.l13On() && c.pc !== 0 && c.i === 0) {
          for (const e of nbrsRow) {
            if (e.v < 0 || e.v === id || !cellOk(e.k)) continue; const ec = unckey(e.k); if (ec.pc !== c.pc || ec.r !== c.r || ec.i === 0) continue;
            this.l13Greet.set(e.k, e.v); let has = false; for (const x of nbrs) if (x.k === e.k) has = true; if (!has) nbrs.push({ k: e.k, v: e.v });
          }
        }   // L13
        for (const kv of nbrs) {
          if (kv.v < 0 && hasO && kv.k === ckey(oc)) { this.byeAt.set(kv.k, TICK); continue; }   // L9.3
          if (kv.v < 0 || !cellOk(kv.k)) continue; let ok = false, link = false; for (let q = 0; q < n; q++) if (ckey(ol[q]) === kv.k) { ok = true; link = true; break; } if (!ok && hasO && ckey(oc) === kv.k) ok = true;
          if (!ok && owner >= 0 && c.pc === 0 && ckPc(kv.k) === 0) ok = true;   // L7.7
          if (!ok && hasO && c.i === 0 && kv.k !== ckey(oc)) { const hc = unckey(kv.k); if (hc.pc === oc.pc && hc.r === oc.r) { this.l9BkId = kv.v; this.l9BkCk = kv.k; this.l9BkAt = TICK; } if (oc.pc === 0 && hc.pc === 0 && (hc.r === oc.r || hc.i === oc.i)) ok = true; }   // L9.3
          if (!ok && this.l13('L13.1') && hasO && c.pc !== 0) { const ring = FREE.l13Ring(oc); let inn = false; for (const rc of ring) if (ckey(rc) === kv.k) inn = true; if (inn) { if (this.cousins.has(kv.k) || this.cousins.size < 4 * C) this.cousins.set(kv.k, kv.v); continue; } }
          if (!ok && this.l13('L13.4') && c.pc !== 0 && ckPc(kv.k) !== 0) {
            let cc = unckey(kv.k); let below = false;
            for (let h = 0; h < 3 && !below; h++) { const w = FREE.l13Witness(cc); if (!w) break; if (ckey(w) === ckey(c)) below = true; cc = w; }
            if (below) { this.l13Tell.push(kv.v); continue; }
          }   // L13.4
          if (!ok) { if (!adm || kv.v !== owner) continue; adm = false; }
          // L8.8: a hint learned while I was unseated is not first-hand; the admitter's word replaces it.
          // L8.8.1: the admitter naming itself at its own cell is first-hand in any room, the room term on or off.
          {
            let l88 = (roomTerm(this, 1) || kv.v === owner) && this.occ.has(kv.k) && this.occGet(kv.k) !== kv.v && !this.firstHandLive(kv.k);
            if (!this.occ.has(kv.k) || l88) { if (l88 && kv.v === owner) this.noChan.delete(kv.v); this.setOcc(kv.k, kv.v); if (!l88 || this.occGet(kv.k) === kv.v) { this.noteS1(kv.k); if (kv.v !== owner && ckPc(kv.k) === 0) this.s1told.set(kv.k, TICK); } }
            // The admitter's confirm of this seat is a hearing. Their own cell on this PLACE is the hearing the other way.
            // Section 1 has no owner coord, so that hearing is the linked cell they name themselves at. Anyone else's listing stays a listing.
            if (kv.v === owner && this.occGet(kv.k) === owner && ((hasO && kv.k === ckey(oc)) || (c.pc === 0 && ckPc(kv.k) === 0 && link))) this.liveMark(kv.k);
          }
        }
      }
      if (owner >= 0 && c.pc !== 0 && c.i !== 0) { const hk = ckey({ pc: c.pc, r: c.r, i: 0 }); const x = this.occGet(hk); if (x >= 0 && x !== id) { const rm = this.relMark.get(x); const bi = this.byeIds.get(x); const rel = rm !== undefined && TICK - rm <= K.RELOAD_MARK_T, bye = bi !== undefined && TICK - bi <= K.RELOAD_MARK_T; if (rel || bye) { this.trace('L3.15.3-READ', id, c, 'bye=%d by=%d sat=0', x, owner); if (rel) { this.relMark.delete(x); this.noteBye(x); } this.occDrop(hk, 'leave'); this.live.delete(hk); this.goodbyeHeal(hk, false); } } }   // L3.15.3 (c): my placer's pass overtook its PLACE: the head this PLACE names said goodbye and I hold its word: the cell is empty and its goodbye is mine
      if (owner >= 0 && c.pc !== 0 && c.i !== 0) { for (const e of nbrsRow) { if (!cellOk(e.k) || e.v < 0 || e.v === id || e.k === ckey(c)) continue; const ec = unckey(e.k); if (ec.pc !== c.pc || ec.r !== c.r || ec.i === 0 || this.occ.has(e.k) || this.sitting.has(e.k)) continue; const s = state.newStruct('SoftSit'); s.joiner = e.v; s.assigner = owner; s.at = TICK; s.pingAt = -1; this.sitting.set(e.k, s); } }   // L3.15.3 (b): my placer's open vouches in my own row, as promises: I greet them (announce)
      if (owner >= 0 && c.pc === 0) {
        let nr = 0;
        for (const e of nbrsRow) {
          if (++nr > C * C) break;
          if (ckPc(e.k) !== 0 || !cellOk(e.k) || e.v < 0 || e.v === id || e.k === ckey(c) || this.occ.has(e.k) || this.sitting.has(e.k)) continue;
          const s = state.newStruct('SoftSit'); s.joiner = e.v; s.assigner = owner; s.at = TICK; s.pingAt = -1; this.sitting.set(e.k, s);
        }
      }   // L7.7
      if (this.lkAnyAt > this.lkCarried) this.lkCarried = this.lkAnyAt;   // D6c.2
      this.lkAnyAt = -1; this.unpAnyAt = -1; this.lkAt.clear(); this.unpAt.clear(); this.unpSince.clear(); this.darkHold.clear();   // D6
      if (this.l13Tell.length) { for (const v of this.l13Tell) { if (v < 0 || v === id) continue; this.f.fabricDialJoin(id, v); this.l13Answer(v, ckey(c)); } this.l13Tell.length = 0; }   // L13.4
      this.l20Out.clear(); this.l20Hold.clear();   // L20
      this.cutHalf.clear(); this.cutBy = -1; this.cutRx = -1; this.cutBareAt = -1; this.cutLeftAt = -1; this.cutSaw = -1;   // TURN.5.3: seated again
      this.drainAt = 0; this.seatTries = 0; this.searchAt = -1; this.l917Ck = 0; this.seatedAt = TICK; this.wasSeated = true; this.rookSeenAt = TICK; this.rookEver = false; this.estAt = TICK; this.nbrAt = TICK; this.pendYBy = -1; this.challToId = -1; this.lateY.clear();   // grace
      // G: a seat change re-parents me; every digest relationship starts over.
      this.upLogI = 0; this.upSince = -1; this.lastAgg = -1; for (let q = 0; q < 16; q++) this.upLog[q] = state.newStruct('UpRec');
      this.rootKeep = this.rootDig;   // L3.12.3
      this.downDig = msg.newDig(); this.downUsed = msg.newDig(); this.myDig = msg.newDig(); this.rowDig = msg.newDig(); this.rootDig = msg.newDig(); this.rootDec = msg.newDig(); this.l43Since = -1; this.l43Over = -1;
      // The handover hold (rollup).
      { const hold = K.CONFIRM_TTL + (this.lastPubDepth + 3) * K.DIG_HOLD_LEVEL; const s1Only = (this.lastPubDepth === 0 && c.pc === 0);
        if (!s1Only && this.lastPubAt >= 0 && TICK - this.lastPubAt < hold) { this.digHoldUntil = TICK + hold; this.digNHoldUntil = TICK + Math.max(K.L10_NEW_WAIT, Math.trunc((this.lastPubDepth + 1) * K.DIG_HOLD_LEVEL / 2)); } }   // D7.x
      this.rowKids.clear(); this.rowUsed.clear(); if (c.pc !== 0) this.s1tab.clear(); this.siKids.clear();
      this.lastAck = TICK; this.lastPhone = TICK - 8;   // L7.6 (I10); L10.9: every seat's first beat from a new cell goes on the next tick
      if (owner >= 0) { const m = newMsg('CLAIM'); m.ck = ckey(c); m.id = id; this.emit(owner, m); }
      else { const adm = this.ppAdmitter(c); if (adm >= 0 && adm !== id) { this.ppAskAt = TICK; const m = newMsg('CLAIM'); m.ck = ckey(c); m.id = id; this.emit(adm, m); } }   // PP
      if (c.pc === 0) { const nx = TICK + K.E3_PERIOD + Math.floor(this.rng() * K.E3_PERIOD); if (!(e3WasS1 && this.s1CheckAt >= 0 && this.s1CheckAt < nx)) this.s1CheckAt = nx; else if (this.s1CheckAt < TICK + Math.trunc(K.E3_PERIOD / 2)) this.s1CheckAt = TICK + Math.trunc(K.E3_PERIOD / 2);   /* E3.M.1: never inside the settle time of the new cell */ this.emitRelay(this.genKey); }   /* E3.M: a move within Section 1 keeps the audit clock that was running */   // E3
      this.announce(nbrs); this.f.wake(id);
      if (this.w.onTake) this.w.onTake(this, c);   // page adapter seam (the pre-signed goodbye), outside the proof
    },

    // C++: mesh_seat.inc:Seat::announce
    announce(nb) {
      const ol = ownedLinks(this.coord); const n = ol.length; const seen = new Set();
      for (let k = 0; k < n; k++) {
        const lk = ckey(ol[k]); let x = this.occGet(lk);
        let soft = false; if (x < 0 && this.softSitting(lk)) { x = this.sitting.get(lk).joiner; soft = true; }   // A: also greet soft-sit neighbours
        if (x >= 0 && x !== this.id && !seen.has(x)) { seen.add(x); const m = newMsg('HELLO'); m.ck = ckey(this.coord); m.id = this.id; this.emit(x, m); }
      }
    },

    // C++: mesh_seat.inc:Seat::recheckSitting
    // A: assigner recheck + soft TTL, the V4 probe-gated check-back.
    recheckSitting() {
      if (!this.sitting.size) return;
      const TICK = this.TICK, id = this.id;
      const del = [];
      for (const [ek, s] of this.sitting) {
        if (s.assigner !== id) { if (TICK - s.at >= K.SIT_TTL) { del.push(ek); } continue; }   // L7.7
        // Confirmed seated by first-hand contact with the joiner at this cell.
        if (this.occGet(ek) === s.joiner && this.firstHandLive(ek)) { del.push(ek); continue; }
        if (!s.replayed && s.pl.t === 'PLACE' && TICK - s.at >= K.PLACE_REPLAY && this.occGet(ek) !== s.joiner) { s.replayed = true; this.emit(s.joiner, msg.clone(s.pl)); }   // FINDACK: a lost PLACE, replayed once
        if (TICK - s.at < K.SIT_RECHECK) continue;
        // V4 PROBE-GATED CHECK-BACK: SITPING the admittee itself; a killed tab never answers, the chair frees.
        if (this.occGet(ek) !== s.joiner && !this.firstHandLive(ek)) {
          if (s.pingAt < 0) { s.pingAt = TICK; const m = newMsg('SITPING'); m.ck = ek; m.id = s.joiner; this.emit(s.joiner, m); continue; }
          if (TICK - s.pingAt < K.SIT_PING_WAIT) continue;
         
          // Freed on SILENCE, not on attributed evidence: the chair re-enters the 45-tick admission cooling.
          del.push(ek); this.healOnly.delete(ek); this.healTry.set(ek, TICK);
          continue;
        }
        // Soft TTL backstop: a mark cannot live forever if recheck is skipped.
        if (TICK - s.at >= K.SIT_TTL) {
         
          del.push(ek); this.healOnly.delete(ek); this.healTry.set(ek, TICK);   // V4: TTL is also a silence-free
          // Ghost occ left by an older admit path or partial confirm: clear if not live.
          if (this.occGet(ek) === s.joiner && !this.firstHandLive(ek)) {
            this.occDrop(ek, 'sit-ttl-ghost'); this.live.delete(ek); this.s1seen.delete(ek); this.kidful.delete(ek); this.tlForget(ek); this.healTry.delete(ek);
          }
        }
      }
      for (const k of del) this.sitting.delete(k);
    },

    // C++: mesh_seat.inc:Seat::admit
    admit(c, f) {
      const lv = this.w.lv, id = this.id, TICK = this.TICK;
      const nc = f.nc;
      const site = this.w.ADMIT_SITE === undefined ? '?' : this.w.ADMIT_SITE;
      // FRONT 3 measurement only: how a newcomer FIND ended, and how many hops it burned.
      if (descOn(this) && f.tag !== 1) this.f.descEnd(site.startsWith('deep') ? 0 : 1, 200 - f.ttl);
      const k = ckey(c);
      if (lv.TIERS_ACTIVE && nc >= 0 && nc !== id && f.tag !== 1) { if (this.tierSeen.size >= 96 && !this.tierSeen.has(nc)) eraseFirst(this.tierSeen); this.tierSeen.set(nc, l4Pack(f.tier, f.nat)); }   // L4.1
      this.f.fabricAdmitLog(k, id);   // V4 forensics
      this.trace('ADMIT', id, c, 'nc=%d site=%s tag=%d', nc, site, f.tag); if (this.natTurn && c.pc !== 0) this.f.sub13Na(1);   // SUB.13.10.5: a turn seat that admits below Section 1 (bar 0)
      this.l850Seated = true;   // L8.50: a founder that admits a seat is no ring of one
      if (f.tag !== 1 && nc >= 0 && nc !== id && this.coord.pc !== 0) { this.l1617At = TICK; this.trace('L16.17-DOOR', id, c, 'nc=%d', nc); }   // L16.17: I stand at the door for the seat I place: its pc to me is signalled on the relay
      if (f.tag !== 1) this.l710Dial(c, nc);   // L7.10
      this.tlForget(k);   // the cell genuinely refills
      this.vacOut.delete(k);   // D5.2: ...and my vacancy word for it (C++ admit)
      const nbrs = []; const ol = ownedLinks(c); const n = ol.length;
      for (let i = 0; i < n; i++) { const x = this.occGet(ckey(ol[i])); if (x >= 0 && x !== nc) nbrs.push({ k: ckey(ol[i]), v: x }); }
      // ALWAYS teach the admittee its ADMITTER (2026-08-02).
      let selfNb = false; for (let i = 0; i < n; i++) if (ckey(ol[i]) === ckey(this.coord)) selfNb = true;
      if (!selfNb && this.hasCoord) nbrs.push({ k: ckey(this.coord), v: id });
      if (selfNb) nbrs.push({ k: ckey(this.coord), v: id });
      { const dk = ckey(down(c)); let has = false; for (const x of nbrs) if (x.k === dk) has = true; const hx = this.childOf.get(k); if (!has && hx !== undefined && hx >= 0 && hx !== nc && site !== 'compact-densify') nbrs.push({ k: dk, v: hx }); this.rmName(c, nc, nbrs); }   // L12.4: a densify PLACE names no heir   // L11
      // L7.7 (I10): a Section-1 PLACE carries the home ring as I hear it.
      if (f.tag !== 1 && c.pc === 0 && this.hasCoord && this.coord.pc === 0) {
        const r = this.s1Roster(); let nr = 0;
        for (const e of r) { if (e.v === nc || e.k === k) continue; let has = false; for (const x of nbrs) if (x.k === e.k) { has = true; break; } if (has) continue; nbrs.push({ k: e.k, v: e.v }); if (++nr >= C * C) break; }
      }
      const m = newMsg('PLACE'); m.coord = co(c); m.owner = id; m.nbrs = nbrs.map((x) => ({ k: x.k, v: x.v })); m.tag = f.tag; m.nc = nc; m.gwc = f.gwc || (f.tag !== 1 && nc >= 0 && nc !== id && this.coord.pc !== 0);   /* L16.17.1: the seat I place from outside Section 1 is answered over a door of my own, whatever its greeter's door does: I stand at the door for it (L16.17) */ m.pp = id; m.ppAt = TICK; m.gaN = f.gaN;   // L41.1: the PLACE answers this FIND
      if (this.l13On() && c.pc !== 0 && c.i === 0 && this.hasCoord && ckey(down(this.coord)) === k && (this.l13Past || this.rmLedgerHead >= 0 || this.rmHistAt > -1000)) { this.rmNewHeadAt = TICK; this.rmLedgerHead = -1; }   // L13
      if (this.l13On() && c.pc !== 0 && c.i === 0) {
        for (let j = 1; j < C; j++) {
          const rk = ckey({ pc: c.pc, r: c.r, i: j }); const mm = this.l13RowMemo.get(rk); if (mm === undefined || mm[0] < 0 || mm[0] === nc) continue;
          let has = false; for (const x of nbrs) if (x.k === rk) has = true;
          if (!has) { const e = msg.newEnt(); e.k = rk; e.v = mm[0]; e.age = -1; m.row.push(e); }
        }
      }   // L13
      // L7.7: ...and the home cells I have PROMISED (my open vouches), as promises, never as occupants.
      if (f.tag !== 1 && c.pc === 0 && this.hasCoord && this.coord.pc === 0) {
        let nr = 0;
        for (const [ek, s] of this.sitting) { if (ckPc(ek) !== 0 || s.assigner !== id || ek === k || s.joiner === nc) continue; const e = msg.newEnt(); e.k = ek; e.v = s.joiner; e.age = -1; m.row.push(e); if (++nr >= C * C) break; }
      }
      if (f.tag !== 1 && c.pc !== 0 && c.i !== 0 && this.hasCoord && ckey(down(this.coord)) === ckey({ pc: c.pc, r: c.r, i: 0 })) { for (const [ek, s] of this.sitting) { const ec = unckey(ek); if (ec.pc !== c.pc || ec.r !== c.r || ec.i === 0 || s.assigner !== id || ek === k || s.joiner === nc || TICK - s.at > K.SIT_TTL) continue; const e = msg.newEnt(); e.k = ek; e.v = s.joiner; e.age = -1; m.row.push(e); } }   // L3.15.3 (b): the seats I am seating in this row of mine, as promises: until the head has greeted them nobody else can name them to each other
      { const gk = ppKeyOf(k, nc); if (this.ppGiven.size >= 128) eraseFirst(this.ppGiven); this.ppGiven.set(gk, TICK); }   // ...so the confirm of its CLAIM grants no second one
      if (f.tag !== 1 && this.hasCoord && k === ckey(down(this.coord))) { this.childHeadAt = TICK; this.l33ChildVouch(f.nc); }   /* L33.12 */   // L7.5
      if (f.tag === 1) {
        this.markSitting(k, nc);
        lv.COMPACT_ADMITS++;
        if (this.w.ADMIT_SITE === 'l9.12.13') { this.emit(nc, m); return; }   // L9.12.13: the re-deal's PLACE goes over the contest pc (the loser's own chain is the dead one)
        if (this.coord.pc === 0 && f.coord.pc !== 0) {   // L5.1
          let a = co(f.coord);
          for (let g = 0; g < 16 && a.pc !== 0; g++) { const h = { pc: a.pc, r: a.r, i: 0 }; const u = up(h); if (!u) break; a = u; }
          if (a.pc === 0) { this.route(a, nc, m); return; }
        }
        this.route(f.coord, -1, m);
      } else {
        this.markSitting(k, nc);   // sitting-down: assigner wrote PLACE, not yet seated
        this.sitting.get(k).pl = msg.clone(m);   // FINDACK: kept for a re-sent PLACE
        if (this.l31Cap) { this.l31Out = msg.clone(m); this.l31Got = true; } else if (!(this.l31Hold(c, nc, m))) this.emit(nc, m);   // L31.4
      }
    },

    // C++: mesh_seat.inc:Seat::serveFind
    serveFind(mm) {
      const id = this.id;
      if (mm.tag !== 1 && this.l91213Seat(mm)) return;   // L9.12.13 (heal.js): the knock of a loser I judged is re-dealt
      const skip = { v: false };   // L33.6: this scan passed over a home cell a head below is calling about (L33.2)
      if (this.w.lv.TIERS_ACTIVE && mm.tag !== 1 && !this.reserving) this.l4SeekNote(mm.nc);   // L4.6, L4.6.1: a FIND I hold is one ask, noted when it came
      this.fcNc = mm.nc; this.fcTier = mm.tier; this.fcNat = mm.nat; this.fcTh = mm.th;   // L4
      if (!this.hasCoord || mm.ttl <= 0) { if (descOn(this)) this.f.descEnd(4, 200 - mm.ttl); this.trace('NOROOM', id, this.hasCoord ? this.coord : null, 'nc=%d why=ttl-or-unseated', mm.nc); const m = newMsg('NOROOM'); m.gwc = mm.gwc; m.id = id; m.nd = (this.hasCoord ? pcDepth(this.coord.pc) : 0) & 0xff; this.emit(mm.nc, m); return; }
      this.courtNc = mm.nc; if (!this.courtIgnore) this.courtSkipped = false;   // L3.14
      if (this.l31Pend.length) { for (const p of this.l31Pend) if (p.nc === mm.nc) { this.findAck(mm); return; } }   // L31.4
      for (const [ek, e] of this.sitting) if (e.joiner === mm.nc && e.assigner === id && e.pl.t === 'PLACE' && this.TICK - e.at <= K.SIT_TTL) { const o = this.occGet(ek); if (o >= 0 && o !== mm.nc && o !== id) { this.trace('L31.7.2-VOID', id, unckey(ek), 'nc=%d holder=%d', mm.nc, o); this.sitting.delete(ek); break; }   /* L31.7.2: another seat holds that chair in my view: the vouch is void and the re-ask is served afresh */ this.emit(mm.nc, msg.clone(e.pl)); return; }   // FINDACK
      if (mm.tag !== 1 && mm.nc >= 0 && mm.nc !== id && this.hasCoord && this.state === 3 && this.coord.pc === 0) {   // L7.15: a vouch my assigner handed me with my row (SITXFER) is mine to honour, and I hold no PLACE of it to send again: the seeker it names is placed in that chair by me
        let hc = null;
        for (const [ek, e] of this.sitting) if (e.joiner === mm.nc && e.assigner === id && e.pl.t !== 'PLACE' && ckPc(ek) === 0 && this.TICK - e.at <= K.SIT_TTL && (this.occGet(ek) < 0 || this.occGet(ek) === mm.nc)) { hc = unckey(ek); break; }
        if (hc !== null) { const hk = ckey(hc); this.trace('L7.15-HANDED', id, this.coord, 'cell=%s nc=%d', coordStr(hc), mm.nc); this.healOnly.delete(hk); this.healTry.set(hk, this.TICK); this.w.ADMIT_SITE = 's1-handed'; this.admit(hc, mm); return; }
      }
      // D6b: a seeker that vacated by D6-dark knocks for a deep cell.
      const dkDeep = mm.dk;
      if (this.coord.pc === 0 && !dkDeep) {
        if (this.serveFindS1(mm, skip)) return;
      }
      // SUB.13.10.5 A TURN SEAT TAKES NO CELL BELOW SECTION 1 AND IS NO HOP DOWN: a FIND that would go to its child row (or deeper) goes on to its holder as
      // a plain hop. In Section 1 its designated admissions stand (the PLACE routes over its uplink).
      if (mm.tag !== 1 && mm.nc >= 0 && mm.nc !== id) { const h = this.f.fabricSeatHolder(id); if (h >= 0 && h !== mm.nc) { this.trace('SUB13-NOADMIT', id, this.hasCoord ? this.coord : null, 'nc=%d to=%d', mm.nc, h); this.f.sub13Na(0);
          const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; m.dk = mm.dk; m.sh = mm.sh; m.th = mm.th; m.tier = mm.tier; m.nat = mm.nat; this.emit(h, m); this.findAck(mm); return; } }
      const f = this.firstFreeInRoster();
      if (f) {
        if (this.w.lv.TIERS_ACTIVE && this.l4Hop(mm, f)) return;   // L4.2
        // Phantom occ on the admitted cell: clear it first-hand.
        { const fk = ckey(f); if (this.occIsPhantom(fk)) { this.occDrop(fk, 'phantomclr-deep'); this.live.delete(fk); this.s1seen.delete(fk); this.kidful.delete(fk); this.tlForget(fk); } }
        this.w.ADMIT_SITE = 'deep-firstFree'; this.admit(f, mm); return;
      }
      if (this.holdFind(mm, true)) return;   // L7.5
      if (this.serveFindSpread(mm, skip.v)) return;   // L7.5 SPREAD HOP
      this.serveFindDescend(mm);
    },

    // C++: mesh_seat.inc:Seat::l13Knock
    // L13.36's knock: a home cell whose occupant I do not hear, on a list older than eight beats, makes me knock (at most one knock per 32 ticks).
    l13Knock(k) {
      const TICK = this.TICK;
      if (this.coord.pc !== 0 || this.occGet(k) < 0 || this.firstHandLive(k) || this.softSitting(k) || !(this.greetersAt < 0 || TICK - this.greetersAt > 64) || TICK - this.l13KnockAt < 32) return false;
      this.l13KnockAt = TICK; this.emitRelay(this.genKey); this.trace('L13-KNOCK', this.id, this.coord, 'door'); return true;
    },

    // C++: mesh_seat.inc:Seat::serveFindS1
    // serveFind, Section 1: a home seat serving a FIND (designated arm, row scan, home admission); true when served.
    // skip is the holder of the C++ out-parameter l33Skip.
    serveFindS1(mm, skip) {
      const id = this.id, TICK = this.TICK;
      const l32Declined = [];   // L32.5
      // A SPLIT-OFF SEAT ADMITS NOBODY INTO SECTION 1 (mesh.js twin).
      if (TICK - this.rookSeenAt > K.OWNER_SILENT && (this.rookEver || !this.f.fabricDoors()) && this.greetersAt >= 0 && TICK - this.greetersAt <= K.RELAY_TTL) {
        let other = false;
        for (const g of this.lastGreeters) { const ka = this.knockAt.get(g); if (g !== id && g >= 0 && g !== mm.nc && !this.awayId(g) /* L3.15.2: a seat away from the table is no second ring */ && !(ka !== undefined && TICK - ka <= K.KNOCK_FRESH) && !mm.dark.includes(g)) { other = true; break; } }   // a greeter knocking on me (a FIND in the last KNOCK_FRESH ticks) is at the door, no second ring
        if (other) {
          if (TICK - this.splitKnockAt >= 8) { this.splitKnockAt = TICK; this.emitRelay(this.genKey); }
          this.trace('NOROOM', id, this.hasCoord ? this.coord : null, 'nc=%d why=split-off-hold', mm.nc); const m = newMsg('NOROOM'); m.gwc = mm.gwc; m.split = true; m.id = id; m.nd = 0; this.emit(mm.nc, m); return true;
        }
      }
      // H7 ROW-FILL seating: Section 1 fills ROW-MAJOR; every S1 cell has ONE designated admitter.
      // V4 forensics: WHY does a cell read as free at the devolution decision (no side effects).
      const freeReason = (ak) => {
        if (this.softSitting(ak)) return 'RESERVED-soft';
        if (!this.occ.has(ak)) return 'no-occ';
        if (this.firstHandLive(ak)) return 'RESERVED-fhl';
        const x = this.occGet(ak);
        if (this.findNc >= 0 && x === this.findNc) return 'phantom-knock';
        for (const [ok, ov] of this.occ) if (ov === x && ok !== ak && this.firstHandLive(ok)) return 'phantom-moved';
        return 'RESERVED-unheard';
      };
      const rowLive = [], rowSeen = [], rowHeld = [];
      for (let t = 0; t < C; t++) {
        rowLive[t] = (this.coord.r === t); rowSeen[t] = rowLive[t]; rowHeld[t] = false;
        for (let j = 0; j < C; j++) { const k = ckey({ pc: 0, r: t, i: j }); if (this.s1Fresh(k)) rowLive[t] = true; if (this.s1seen.has(k)) rowSeen[t] = true; if (this.cellReserved(k)) rowHeld[t] = true; }
      }
      for (let t = 0; t < C; t++) {
        // A + H7 (HARDENED 2026-08-02): do NOT start the next S1 row until the previous row is fully OCCUPIED.
        // L7.8 (I10) THE HOME CHAIN: a row of MY OWN fresh vouches counts as full for the NEXT row's head.
        if (t > 0) {
          let prevFull = true, chain = true;
          for (let j = 0; j < C; j++) { const pk = ckey({ pc: 0, r: t - 1, i: j }); if (this.occ.has(pk)) continue; prevFull = false; const it = this.sitting.get(pk); if (!(it !== undefined && it.assigner === id && TICK - it.at <= K.SIT_RECHECK)) chain = false; }
          if (chain) { const hk = ckey({ pc: 0, r: t - 1, i: 0 }); const hd = this.sitting.get(hk); chain = (this.hasCoord && ckey(this.coord) === hk) || (hd !== undefined && hd.assigner === id && !this.occ.has(hk)); }   // the row above's head is me, or still my vouch
          if (!prevFull && !chain && !this.l33DeadRow(t - 1)) { break; }   // L33.14
        }
        if (this.l33DeadRow(t)) { rowHeld[t] = false; rowSeen[t] = false; }   // L33.14
        const liveRow = rowLive[t], everSeen = rowSeen[t];
        // A VACATED row is not a corpse. RESURRECTION exists for a row that DIED wholesale.
        if (!liveRow && everSeen && rowHeld[t]) {
          // RESURRECTION (old H7, row-targeted): the admitters are the greeters of the row BELOW ((t+1)%C).
          if (this.coord.r === (t + 1) % C) {
            const k = ckey({ pc: 0, r: t, i: this.coord.i });
            if (TICK - (this.healTry.has(k) ? this.healTry.get(k) : -999) > 45 || (this.healOnly.has(k) && (this.oneRowRoom() || this.nothingBelow(k)))) { this.healOnly.delete(k); this.healTry.set(k, TICK); this.w.ADMIT_SITE = 's1-assigner-rowfill'; this.admit({ pc: 0, r: t, i: this.coord.i }, mm); return true; }
            continue;
          }
          // Forward toward the admitter row below ONLY over a FIRST-HAND-LIVE link.
          const admc = { pc: 0, r: (t + 1) % C, i: this.coord.i }, admh = { pc: 0, r: (t + 1) % C, i: 0 };
          // First-hand, or DOOR-LISTED.
          const doorListed = (x) => { if (x < 0) return false; for (const g of this.lastGreeters) if (g === x) return true; return false; };
          let aid = this.firstHandLive(ckey(admc)) ? this.occGet(ckey(admc)) : (doorListed(this.occGet(ckey(admc))) ? this.occGet(ckey(admc)) : -1); let fh = aid >= 0 && this.firstHandLive(ckey(admc));
          if (aid < 0 || aid === id) { const hx = this.occGet(ckey(admh)); aid = this.firstHandLive(ckey(admh)) ? hx : (doorListed(hx) ? hx : -1); fh = aid >= 0 && this.firstHandLive(ckey(admh)); }
          if (aid >= 0 && (this.l711Late(aid) || this.awayId(aid))) aid = -1;   // L7.11.1, L3.15.2
          // ONCE PER SEEKER when the admitter is only door-listed (mesh.js twin, fwdSeen).
          if (aid >= 0 && aid !== id && !fh) { const fs = this.fwdSeen.get(mm.nc); if (fs !== undefined && TICK - fs <= 240) aid = -1; else { if (this.fwdSeen.size >= 64) eraseFirst(this.fwdSeen); this.fwdSeen.set(mm.nc, TICK); } }
          // S1BOUNCE: the FIND came back from the very seat I would forward to: the cell is mine as the head of the row above.
          if (aid >= 0 && aid === mm.from && mm.from !== mm.nc && this.coord.i === 0 && this.coord.r === (t + C - 1) % C) {
            const k = ckey({ pc: 0, r: t, i: 0 });
            if (TICK - (this.healTry.has(k) ? this.healTry.get(k) : -999) > 45) { this.healTry.set(k, TICK); this.w.ADMIT_SITE = 's1-bounce'; this.admit({ pc: 0, r: t, i: 0 }, mm); return true; }
            continue;
          }
          if (aid >= 0 && aid !== id) { const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; this.l711Handed(aid, m); /* L7.11.2 */ this.emit(aid, m); this.findAck(mm, this.occGet(ckey(admc)) === aid ? ckey(admc) : ckey(admh), true); return true; }
          // The whole admitter row below is dead too: fall through to the j-loop only with the door's corroboration.
          {
            let anyHint = false, doorHolds = false;
            for (let j = 0; j < C && !doorHolds; j++) {
              const x = this.occGet(ckey({ pc: 0, r: t, i: j })); if (x < 0) continue; anyHint = true;
              for (const g of this.lastGreeters) if (g === x) { doorHolds = true; break; }
            }
            // POSITIVE corroboration only.
            if (doorHolds || !anyHint) { continue; }
          }
        }
        for (let j = 0; j < C; j++) {
          const cell = { pc: 0, r: t, i: j }; const k = ckey(cell);
          // Soft / real occupant reserved. Phantom occ is free for rejoin.
          if (this.l31On() && this.l31Held(k, mm.nc)) continue;   // L31.4
          if (this.rcHandHeld(k)) { const rh = this.rcHanded.get(k); if (!(rh !== undefined && rh[0] === mm.nc)) continue; }   // L3.10.10.3: nor does my door seat a seeker in a cell I handed back to its returner
          if (this.cellReserved(k) && !this.l13MateGone(k)) {
            if (this.l13('L13.36') || this.l33MateArm(k) || this.l33ColArm(k)) this.l13Knock(k);   // L13.36
            continue;
          }
          if (this.courtHeld(k)) { break; }   // L3.14
          // Frontier: block only on real/soft down-child, not phantom occ.
          const dk = ckey(down(cell));
          if (this.cellReserved(dk) && !this.occIsPhantom(dk)) { continue; }
          if (this.softSitting(dk)) { continue; }
          if (this.l33HeirCalled(k)) { skip.v = true; continue; }   // L33.2
          // HEADLESS-ROW admission: the vacated HEAD of a LIVE row is an INTERNAL HOLE owned by its designated healer.
          if (j === 0 && rowLive[t]) { if (!this.l714Open(t)) continue; this.trace('L7.14-HEAD', this.id, this.coord, 'cell=%s nc=%d', coordStr(cell), mm.nc); }   // L7.14 (burst.js)
          let adm = (j > 0) ? { pc: 0, r: t, i: 0 } : { pc: 0, r: (t - 1 + C) % C, i: 0 };
          let devArm = null, devGuard = null;
          // A: soft-only primary (sitting-down, no occ yet) is not a FIND peer.
          if (this.softSitting(ckey(adm)) && !this.occ.has(ckey(adm)) && j > 0) {
            const it = this.sitting.get(ckey({ pc: 0, r: t, i: 0 }));
            if (it !== undefined && it.assigner === id) {
              if (TICK - (this.healTry.has(k) ? this.healTry.get(k) : -999) > 45 || (this.healOnly.has(k) && (this.oneRowRoom() || this.nothingBelow(k)))) { this.healOnly.delete(k); this.healTry.set(k, TICK); this.w.ADMIT_SITE = 's1-headless-soft'; this.admit(cell, mm); return true; }
              continue;
            }
          }
          // L7.8: the head of the row above is MY fresh vouch: its designated cell, the head of this row, is mine to seat.
          if (j === 0 && t > 0 && this.softSitting(ckey(adm)) && !this.occ.has(ckey(adm))) {
            const it = this.sitting.get(ckey(adm));
            if (it !== undefined && it.assigner === id && TICK - it.at <= K.SIT_RECHECK) {
              if (TICK - (this.healTry.has(k) ? this.healTry.get(k) : -999) > 45 || (this.healOnly.has(k) && (this.oneRowRoom() || this.nothingBelow(k)))) { this.healOnly.delete(k); this.healTry.set(k, TICK); this.w.ADMIT_SITE = 's1-chain-soft'; this.admit(cell, mm); return true; }
              continue;
            }
          }
          // H-CHAIN: devolve when admitter is not reserved (empty or phantom); prefer first-hand live row-mates.
          if ((!this.cellReserved(ckey(adm)) && this.fhEver.has(ckey(adm)) && rowLive[adm.r]) || this.awayCell(ckey(adm))) {   // L3.15: a held admitter hears no FIND
            devGuard = freeReason(ckey(adm));
            const oneRow = this.oneRowRoom();
            const d = { pc: 0, r: adm.r, i: 0 };
            for (let dj = 1; dj < C; dj++) { d.i = dj; if (this.cellReserved(ckey(d)) && !this.occIsPhantom(ckey(d)) && !(oneRow && this.darkMate(ckey(d))) && !this.awayCell(ckey(d))) { adm = { pc: d.pc, r: d.r, i: d.i }; devArm = 'rowmate'; break; } }
            // L3.15.2: an admitter away from the table with no row-mate at it hands its admissions to the admitter of its own cell
            for (let up = 0; up < C && this.awayCell(ckey(adm)); up++) {
              adm = adm.i > 0 ? { pc: 0, r: adm.r, i: 0 } : { pc: 0, r: (adm.r + C - 1) % C, i: 0 }; devArm = 'up';
              if (this.awayCell(ckey(adm))) { const e = { pc: 0, r: adm.r, i: 0 }; for (let dj = 1; dj < C; dj++) { e.i = dj; if (this.cellReserved(ckey(e)) && !this.occIsPhantom(ckey(e)) && !this.awayCell(ckey(e))) { adm = { pc: e.pc, r: e.r, i: e.i }; break; } } }
            }
          }
          // S1 column-clique admission: ONLY when we once knew the primary admitter (s1seen) and it is not reserved.
          if (!this.cellReserved(ckey(adm)) && this.fhEver.has(ckey(adm)) && this.s1seen.has(ckey(adm))) {
            if (!devGuard) devGuard = freeReason(ckey(adm));
            for (let rr = cell.r + 1; rr < C; rr++) {
              const d = { pc: 0, r: rr, i: cell.i };
              if (this.cellReserved(ckey(d)) && !this.occIsPhantom(ckey(d))) { adm = d; devArm = 'col-deeper'; break; }
            }
          }
          if (ckey(this.coord) === ckey(adm)) {   // I am the designated (or devolved) admitter
            // V4 LEDGER GATE: as a vouched-in head I may not admit into MY OWN row before my assigner's SITXFER arrives.
            if (this.coord.i === 0 && cell.r === this.coord.r && !this.rowLedger && TICK - this.seatedAt <= 60) { continue; }
            if ((roomTerm(this, 1) || this.l921Vac(k)) && this.occGet(k) !== mm.nc) { const p = this.l9PullCell.get(k); const r1 = this.l9PullRun.get(k); const first = (r1 === undefined || TICK - r1 < K.L9_PULL + K.CONFIRM_TTL); if (p !== undefined && TICK - p < K.L9_PULL + K.CONFIRM_TTL && first) { continue; } if (p !== undefined && TICK - p < K.L9_PULL + K.CONFIRM_TTL) this.trace('L8.44.1-SEEKER', this.id, this.coord, 'nc=%d cell=%s', mm.nc, coordStr(cell)); }   // L8.44; L8.44.1: the door waits for the leaf of a cell's FIRST ask only (past that ask's window the seeker is the leaf)
            // ...and the cooling never holds a seeker out of ITS OWN cell (mesh.js twin).
            if (this.occGet(k) === mm.nc || TICK - (this.healTry.has(k) ? this.healTry.get(k) : -999) > 45 || (this.healOnly.has(k) && (this.oneRowRoom() || this.nothingBelow(k)))) {
              this.healOnly.delete(k); this.healTry.set(k, TICK);
              if (this.occIsPhantom(k)) { this.occDrop(k, 'phantomclr'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.tlForget(k); }
              if (this.occ.has(k) && this.l13MateGone(k)) { this.occDrop(k, 'mate-unreach'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.tlForget(k); }   // L13.33
              if (devArm) {
                this.w.ADMIT_SITE = 's1-devolved';
              } else this.w.ADMIT_SITE = 's1-designated';
              this.admit(cell, mm); return true;
            }
            l32Declined.push(k); continue;   // admit gate cooling: consider the next cell
          }
          // Hand off to a reachable real admitter. Never emit to a corpse id.
          if (this.l31Direct(cell, mm)) return true;   // L31.1
          if (this.admitterReachable(ckey(adm))) {
            // mesh.js twin: a FIND handed back by the very seat I would hand it to, which I hear first-hand live at another cell, is my echo of a claim it no longer holds.
            { const ek = ckey(adm); const to = this.occGet(ek);
              if (to === mm.from && mm.from !== mm.nc && this.liveElsewhere(to, ek)) { this.occDrop(ek, 'echo-bounce'); this.live.delete(ek); this.liveBy.delete(ek); this.s1seen.delete(ek); this.kidful.delete(ek); this.tlForget(ek); this.serveFind(mm); return true; } }
            // L32.2: the seat I would hand it to is the one that just handed it to me.
            if (this.occGet(ckey(adm)) === mm.from && mm.from !== mm.nc && mm.from !== id && mm.ttl <= K.L32_PINGPONG) { l32Declined.push(k); continue; }
            const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; const hto = this.occGet(ckey(adm)); this.l711Handed(hto, m); /* L7.11.2 */ this.emit(hto, m); this.findAck(mm, ckey(adm), true);
            // mesh.js quietHeadAlso twin: in a one-row room the head's right-hand also gets the FIND.
            if (this.hasCoord && this.coord.pc === 0 && this.coord.i >= 2 && this.oneRowRoom()) {
              const hk = ckey({ pc: 0, r: this.coord.r, i: 0 });
              if (ckey(adm) === hk && this.silentFor(hk, K.LONE_GREET_AFTER)) {
                const rk = ckey({ pc: 0, r: this.coord.r, i: 1 }); const x = this.occGet(rk);
                if (x >= 0 && x !== hto && x !== id && this.firstHandLive(rk) && !this.darkMate(rk)) this.emit(x, msg.clone(m));
              }
            }
            return true;
          }
          // DOOR RELAY (A, mesh.js twin): my own row head hears every row head, and its scan hands the FIND on.
          if (this.coord.i !== 0) {
            const hk = ckey({ pc: 0, r: this.coord.r, i: 0 }); const h = this.occGet(hk);
            const rs = this.relaySeen.get(mm.nc); const rfresh = rs !== undefined && TICK - rs[0] < K.RELAY_SEEN;
            if (h >= 0 && h !== id && h !== mm.nc && h !== mm.from && this.firstHandLive(hk) && !this.translost.has(hk) && !this.l711Late(h) /* L7.11.1 */ && !this.awayCell(hk) /* L3.15.2 */ && (!rfresh || rs[1] < K.RELAY_BUDGET)) {
              this.relaySeen.set(mm.nc, rfresh ? [rs[0], rs[1] + 1] : [TICK, 1]); if (this.relaySeen.size > 64) eraseFirst(this.relaySeen);
              const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; this.l711Handed(h, m); /* L7.11.2 */ this.emit(h, m); this.findAck(mm, hk, true); return true;
            }
          }
          // admitter unknown/dead/phantom: keep scanning
        }
      }
      // Only go deep when no ADMISSIBLE S1 free cell remains. Live-row heads are never admission targets. Phantoms count as free.
      let s1admFree = 0;
      for (let t = 0; t < C; t++) {
        // L8.13: once that seeker has been out for RELAY_TTL, count only cells the scan can offer.
        if (t > 0 && ((roomTerm(this, 1) && mm.late) || this.l33RowGate())) {   /* L33.3 */
          let prevFull = true, chain = true;
          for (let j = 0; j < C; j++) { const pk = ckey({ pc: 0, r: t - 1, i: j }); if (this.occ.has(pk)) continue; prevFull = false; const it = this.sitting.get(pk); if (!(it !== undefined && it.assigner === id && TICK - it.at <= K.SIT_RECHECK)) chain = false; }
          if (chain) { const hk = ckey({ pc: 0, r: t - 1, i: 0 }); const hd = this.sitting.get(hk); chain = (this.hasCoord && ckey(this.coord) === hk) || (hd !== undefined && hd.assigner === id && !this.occ.has(hk)); }
          if (!prevFull && !chain) break;
        }
        const liveR = rowLive[t];
        for (let j = 0; j < C; j++) {
          if (j === 0 && liveR && !this.l714Open(t)) continue; // head of live row: not an admit target (L7.14: unless it has no healer)
          if (!this.cellReserved(ckey({ pc: 0, r: t, i: j })) && this.courtHeld(ckey({ pc: 0, r: t, i: j }))) break;   // L3.14
          if (!this.cellReserved(ckey({ pc: 0, r: t, i: j })) || this.l13MateGone(ckey({ pc: 0, r: t, i: j }))) {
            if (this.l13('L13.30')) { const dk2 = ckey(down({ pc: 0, r: t, i: j })); if (this.cellReserved(dk2) && !this.occIsPhantom(dk2)) continue; }
            if (this.l33HeirCalled(ckey({ pc: 0, r: t, i: j }))) { continue; }   // L33.2
            if (this.l33NoAdmitter(t, j, rowHeld[j > 0 ? t : (t - 1 + C) % C])) { continue; }   // L33.1
            { const ck5 = ckey({ pc: 0, r: t, i: j }); let dec = false; for (const d5 of l32Declined) if (d5 === ck5) dec = true; if (dec) { continue; } }   // L32.5
            // L13.30: a free home cell over a live child row is its healer's, not the door's.
            s1admFree++;
          }
        }
      }
      // NOTE: this bounce must stay unconditional (it buys the H1-S1 ring-hold).
      if (s1admFree > 0) {
        if (this.courtSkipped && !this.courtIgnore) { this.trace('L3.14.2-YIELD', id, this.hasCoord ? this.coord : null, 'nc=%d', mm.nc); this.courtIgnore = true; this.serveFind(mm); this.courtIgnore = false; return true; }   // L3.14.2: courtesy redirects, never refuses
        if (this.holdFind(mm)) return true;   /* L7.5 */
        if (descOn(this)) this.f.descEnd(5, 200 - mm.ttl);
        this.trace('NOROOM', id, this.hasCoord ? this.coord : null, 'nc=%d why=s1admFree', mm.nc); const m = newMsg('NOROOM'); m.gwc = mm.gwc; m.id = id; m.nd = (this.hasCoord ? pcDepth(this.coord.pc) : 0) & 0xff; this.emit(mm.nc, m); return true;
      }
      return false;
    },

    // C++: mesh_seat.inc:Seat::serveFindSpread
    // serveFind: L7.5 SPREAD HOP, a full child row hands the seeker to a row-mate; true when handed
    serveFindSpread(mm, l33Skip) {
      // C hops, not the group's width: each seat visited is one more chance of a free place higher up (2/1 hops made
      // deeper rooms and a longer silence when half the room left; the sim's comment here has the numbers).
      if (mm.tag !== 1 && mm.sh < K.L7_SPREAD && !(l33Skip)) {   /* L33.6 */
        const ol = ownedLinks(this.coord); const n = ol.length; const peers = [];
        for (let q = 0; q < n; q++) {
          if (ol[q].pc !== this.coord.pc || (this.coord.pc !== 0 && ol[q].r !== this.coord.r)) continue; const k = ckey(ol[q]); const x = this.occGet(k); if (x < 0 || x === this.id || x === mm.from || this.translost.has(k) || this.l711Late(x) /* L7.11.1 */ || this.awayCell(k) /* L3.15.2 */ || this.l4NatOf(x) === E.NAT_TURN /* SUB.13.10.7 */) continue;
          if (this.coord.pc === 0 ? this.firstHandLive(k) : true) peers.push(x);
        }
        if (peers.length) {
          const x = peers[Math.floor(this.rng() * peers.length)]; this.trace('SPREAD', this.id, this.coord, 'nc=%d to=%d hop=%d', mm.nc, x, mm.sh + 1);
          const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; m.dk = mm.dk; m.sh = (mm.sh + 1) & 0xff; if (this.l163Close(mm)) m.gwc = true; this.l711Handed(x, m); /* L7.11.2 */ this.emit(x, m); this.findAck(mm, 0, false, false, m.gwc && mm.from === mm.nc); return true;
        }
      }
      return false;
    },

    // C++: mesh_seat.inc:Seat::serveFindDescend
    // serveFind: descend into my child row (two passes, the depth wall), else hold or NOROOM
    serveFindDescend(mm) {
      const id = this.id;
      // TWO PASSES: pass 0, a hop I have heard from FIRST-HAND; pass 1, any reachable-by-occ hop. THE DEPTH WALL: no FIND downward at depth 12.
      if (pcDepth(this.coord.pc) >= 12 && this.courtSkipped && !this.courtIgnore) { this.courtIgnore = true; this.serveFind(mm); this.courtIgnore = false; return; }   // L3.14
      if (pcDepth(this.coord.pc) >= 12) { if (descOn(this)) this.f.descEnd(2, 200 - mm.ttl); this.trace('NOROOM', id, this.hasCoord ? this.coord : null, 'nc=%d why=depth-wall', mm.nc); const m = newMsg('NOROOM'); m.gwc = mm.gwc; m.id = id; m.nd = (this.hasCoord ? pcDepth(this.coord.pc) : 0) & 0xff; this.emit(mm.nc, m); return; }
      const rc = this.rosterCells(); const idx = this.shufCols();
      // FRONT 3 (measurement only, MESH_DESC=1): classify the candidate set BEFORE the choice is made.
      const dcls = [], dkid = [];
      if (descOn(this)) for (let q = 0; q < C; q++) {
        const rk = ckey(rc[q]); const x = this.occGet(rk);
        dcls[q] = (x < 0 || x === id) ? 0 : (this.firstHandLive(rk) ? 2 : (this.admitterReachable(rk) ? 1 : 3));
        const kf = this.kidful.get(rk); dkid[q] = (kf === undefined) ? 2 : (kf ? 1 : 0);
      }
      for (let pass = 0; pass < 2; pass++)
        for (const q of idx) {
          const rk = ckey(rc[q]); const x = this.occGet(rk); if (x < 0 || x === id) continue; if (this.l4NatOf(x) === E.NAT_TURN) continue;   /* SUB.13.10.7: a turn seat is no hop */
          if (this.awayCell(rk)) continue;   // L3.15.2: no hop to a seat away from the table
          if (this.l711LateDown(rk, x)) { if (pass === 0) this.trace('L7.11-LATE', id, this.coord, 'nc=%d hop=%d', mm.nc, x); continue; }   // L7.11.1: a late keeper is handed no knocker (rcleft.js)
          // T7 SPREAD-AFTER-NOROOM: on a FIND whose seeker has ALREADY been told NOROOM, a reachable-but-unheard sibling competes in pass 0.
          if (pass === 0 ? (this.firstHandLive(rk) || (mm.spread && this.admitterReachable(rk))) : this.admitterReachable(rk)) {
            if (descOn(this)) this.f.descNote(rc, dcls, dkid, q, pass, pcDepth(this.coord.pc));
            const m = newMsg('FIND'); m.nc = mm.nc; m.sgw = mm.sgw; m.sgwCk = mm.sgwCk; m.fsig = mm.fsig; m.gwc = mm.gwc; m.ttl = mm.ttl - 1; m.spread = mm.spread; m.late = mm.late; m.dk = mm.dk; if (this.l163Close(mm)) m.gwc = true; this.l711Handed(x, m); /* L7.11 */ this.emit(x, m); this.findAck(mm, rk, true, true, m.gwc && mm.from === mm.nc); return;
          }
        }   /* dk rides the descent (mesh.js handOn twin) */
      if (descOn(this)) { this.f.descNote(rc, dcls, dkid, -1, -1, pcDepth(this.coord.pc)); this.f.descEnd(3, 200 - mm.ttl); }
      if (this.holdFind(mm, true, true)) return;   // L7.5
      if (this.courtSkipped && !this.courtIgnore) { this.courtIgnore = true; this.serveFind(mm); this.courtIgnore = false; return; }   // L3.14
      this.trace('NOROOM', id, this.hasCoord ? this.coord : null, 'nc=%d why=deep-dead-end', mm.nc);
      const m = newMsg('NOROOM'); m.gwc = mm.gwc; m.id = id; m.nd = (this.hasCoord ? pcDepth(this.coord.pc) : 0) & 0xff; this.emit(mm.nc, m);
    },

    // C++: mesh_seat.inc:Seat::holdFind
    // L7.5 (I10): THE HELD FIND. Nothing here admits: a held FIND is a FIND served later.
    holdFind(mm, deep = false, last = false) {
      if (mm.tag === 1 || mm.ttl <= 0 || mm.nc < 0 || mm.nc === this.id || !this.hasCoord || this.state !== 3) return false;
      let filling = false;
      if (!deep && this.coord.pc === 0) { if (this.coord.i === 0 && !this.rowLedger) filling = true; else for (const ek of this.sitting.keys()) if (ckPc(ek) === 0) { filling = true; break; } }
      if (deep && this.TICK - this.childHeadAt <= K.L7_HOLD && this.rowLedgerAt < this.childHeadAt) filling = true;
      if (!filling && deep && this.coord.pc !== 0 && this.coord.i === 0 && this.TICK - this.seatedAt <= K.L7_HOLD) { const oc = this.ownerCoord(); if (oc && mm.from >= 0 && mm.from === this.occGet(ckey(oc))) { let nm = 0; for (let j = 1; j < C; j++) { const mk = ckey({ pc: this.coord.pc, r: this.coord.r, i: j }); if (this.occGet(mk) >= 0 && !this.translost.has(mk)) nm++; } if (nm < C - 1) { filling = true; this.trace('L7.13-HOLD', this.id, this.coord, 'nc=%d mates=%d', mm.nc, nm); } } }   // L7.13: my owner passed this seeker down, so my row is full in its books; it waits for my mates and spreads over their child rows
      if (!filling) return false;
      if (this.reserving) { this.heldAgain = true; return true; }
      if (this.held.length >= 64) return false;
      if (deep && !last && this.l33HoldFull(mm.nc)) { return false; }   // L33.8
      this.held = this.held.filter((h) => h.m.nc !== mm.nc);   // one held FIND per seeker (a re-ask replaces it)
      this.trace('HOLD', this.id, this.coord, 'nc=%d', mm.nc);
      { const h = state.newStruct('Held'); h.m = msg.clone(mm); h.at = this.TICK; h.deep = deep; this.held.push(h); }
      this.findAck(mm); if (this.f.fabricDoors()) this.f.fabricHoldDial(this.id, mm.nc);   /* L7.16 */ this.f.wake(this.id); return true;   // L16.3
    },

    // C++: mesh_seat.inc:Seat::l717End
    // L7.17: a held FIND ends with its seeker's door: the far end's close of it (a hard TRANSLOST) ends every FIND I hold for that seeker
    l717End(m) {
      if (!m.hard || m.id < 0) return;
      const n = this.held.length; this.held = this.held.filter((h) => h.m.nc !== m.id);
      if (this.held.length !== n) this.trace('L7.17-END', this.id, this.hasCoord ? this.coord : null, 'nc=%d', m.id);
    },

    // C++: mesh_seat.inc:Seat::serveHeld
    serveHeld() {
      if (!this.held.length || !this.hasCoord || this.state !== 3) return;
      const v = this.held; this.held = [];
      for (const h of v) {
        if (this.TICK - h.at > K.L7_HOLD) { this.trace('NOROOM', this.id, this.coord, 'nc=%d why=held-out', h.m.nc); const m = newMsg('NOROOM'); m.gwc = h.m.gwc; m.id = this.id; m.nd = pcDepth(this.coord.pc) & 0xff; this.emit(h.m.nc, m); continue; }
        this.reserving = true; this.heldAgain = false; this.findNc = h.m.nc; const m = msg.clone(h.m); this.serveFind(m); this.findNc = -1; this.reserving = false;
        if (this.heldAgain) this.held.push(h);
      }
      if (this.held.length) this.f.wake(this.id);
    },

    // C++: mesh_seat.inc:Seat::serveReclaim
    serveReclaim(m) {
      const TICK = this.TICK, id = this.id;
      if (m.knock && m.oCk) return;   // L3.11.5: a proof that rode a knock is answered only as below
      if (this.hasCoord && this.state === 3 && m.id >= 0 && m.id !== id && m.ck === ckey(this.coord)) {   // L3.10.4: I am the hole's mover and already sit in the returner's old cell: healing wins
        if (m.knock) return;   // L3.11.5: no hand-off from a knock: the round does that
        const p = this.pinned.get(m.id); const c = unckey(m.ck);
        const vac = this.moving ? this.oldCk : ((this.leaseUntil >= 0 && TICK <= this.leaseUntil) ? this.leaseCk : 0);
        if (p !== undefined && p === m.tok && vac && vac !== m.ck) { this.rcHanded.set(m.ck, [m.id, TICK]); return; }
        { this.trace('RECLAIM-REFUSED', id, c, 'id=%d why=%s', m.id, (p === undefined || p !== m.tok) ? 'token' : 'healed'); const r = newMsg('RECLAIMNO'); r.nc = m.id; r.tag = 1; this.emit(m.id, r); return; }
        this.rcBeside(m.id, m.ck, vac); return;
      }
      if (!this.hasCoord || this.state !== 3 || m.id < 0 || m.id === id || !cellOk(m.ck) || !this.ownedLinkCell(m.ck)) return;
      const c = unckey(m.ck); const p = this.pinned.get(m.id); const ok = p !== undefined && p === m.tok;
      const cur = this.occGet(m.ck); const held = cur === m.id; const mm = this.memo.get(m.ck);
      let remembered = cur < 0 && mm !== undefined && mm.id === m.id && TICK - mm.at <= K.LEASE_T;
      let vouched = false; if (remembered) { const sv = this.sitting.get(m.ck); vouched = sv !== undefined && sv.joiner >= 0 && sv.joiner !== m.id; if (vouched) remembered = false; }   // L3.10.10.2: a cell I vouched to a seeker is not handed back: my vouch is my word that it is taken
      if (m.knock) { const rk = this.relMark.get(m.id); if (!ok || !held || rk === undefined || TICK - rk > K.LEASE_T - 4 * K.RC_WAIT - 10) return; }   // L3.11.5: a knock's proof is answered only by the reload hand-back (tag 2)
      if (!ok || !(held || remembered)) { this.trace('RECLAIM-REFUSED', id, c, 'id=%d why=%s', m.id, !ok ? 'token' : ((cur >= 0 || vouched) ? 'held-by-other' : 'no-memory')); const r = newMsg('RECLAIMNO'); r.nc = m.id; if (ok && (cur >= 0 || vouched)) r.tag = 3; if (m.oCk && cellOk(m.oCk - 1)) this.route(unckey(m.oCk - 1), m.id, r); else this.emit(m.id, r); return; }   // L3.10.7, L3.11.1
      this.rcHanded.set(m.ck, [m.id, TICK]);   // L3.10.4
      this.rcHandAt.set(m.ck, TICK);   // L3.10.10: I pull no other seat into it while the returner holds my hand-back (heal.js, the home pull)
      const nbrs = []; const ol = ownedLinks(c); const n = ol.length; for (let i = 0; i < n; i++) { const x = this.occGet(ckey(ol[i])); if (x >= 0 && x !== m.id) nbrs.push({ k: ckey(ol[i]), v: x }); }
      { const dk = ckey(down(c)); let has = false; for (const kv of nbrs) if (kv.k === dk) has = true; const h = this.childOf.get(m.ck); if (!has && h !== undefined && h >= 0 && h !== m.id) nbrs.push({ k: dk, v: h }); }   // L3.10.6
      const r = newMsg('RECLAIMED'); r.nc = m.id; r.coord = co(c); r.owner = id; r.nbrs = nbrs; r.pp = id; r.ppAt = TICK; r.gkey = this.genKey;   // L3.11.5: the hand-back carries the genesis key (C++: mesh_seat.inc rcHandBack)
      if (!held) r.hold = 1;   // L3.10.4.1: the cell stands free in my view: the word the returner counts
      { const rm = this.relMark.get(m.id); if (held && rm !== undefined && TICK - rm <= K.LEASE_T - 4 * K.RC_WAIT - 10) r.tag = 2; }   // L3.11
      if (m.oCk && cellOk(m.oCk - 1)) this.route(unckey(m.oCk - 1), m.id, r); else this.emit(m.id, r);   // L3.11.1
      this.trace('RECLAIMED', id, c, 'id=%d %s%s', m.id, held ? 'leased' : 'remembered', r.tag === 2 ? ' reload' : '');
    },

    // C++: mesh_seat.inc:Seat::rcBeside
    // L3.10.4: the returner `who` gets the seat `vac` I left by healing its old cell `old`.
    rcBeside(who, old, vac) {
      const vc = unckey(vac), c = unckey(old); const nbrs = []; const ol = ownedLinks(vc); const n = ol.length;
      for (let i = 0; i < n; i++) { const x = (ckey(ol[i]) === ckey(this.coord)) ? this.id : this.occGet(ckey(ol[i])); if (x >= 0 && x !== who) nbrs.push({ k: ckey(ol[i]), v: x }); }
      const r = newMsg('RECLAIMED'); r.nc = who; r.coord = co(vc); r.owner = this.id; r.nbrs = nbrs; r.pp = this.id; r.ppAt = this.TICK; r.tag = 1; r.ck = old; r.gkey = this.genKey; this.emit(who, r);   // L3.11.5
      { const rowFree = this.f.fabricFreeCells(c.pc, c.r), secFree = this.f.fabricFreeCells(c.pc, -1);
        this.trace('RECLAIM-BESIDE', this.id, vc, 'id=%d old=%s rowfree=%d secfree=%d', who, coordStr(c), rowFree, secFree); }
    },

    // C++: mesh_seat.inc:Seat::tryReclaim
    // The returner at the door: the HOME roster names my old cell's rook neighbours; each hears my proof over the mesh.
    tryReclaim(ro, greeter = -1) {
      const id = this.id; const lv = this.w.lv;
      const oc = unckey(this.oldCell - 1); const ol = ownedLinks(oc); const n = ol.length; let sent = 0; this.rcGot.clear();   /* L3.10.4.1: a new round */
      for (const e of ro) {
        if (e.v < 0 || e.v === id) continue; let nb = false; for (let i = 0; i < n; i++) if (ckey(ol[i]) === e.k) { nb = true; break; } if (!nb && !(this.rcRound2 && e.k === this.oldCell - 1)) continue;   // L3.10.6
        const m = newMsg('RECLAIM'); m.ck = this.oldCell - 1; m.id = id; m.tok = fabricToken(lv, id); this.emit(e.v, m); sent++;
      }
      // L3.11: a deep cell's neighbours are not in the HOME roster: the proof travels the mesh as a routed frame.
      if (greeter >= 0 && oc.pc !== 0) {
        let routed = 0, gck = 0; for (const e of ro) if (e.v === greeter) gck = e.k + 1;   // L3.11.1
        for (let i = 0; i < n; i++) {
          if (ol[i].pc === 0) continue; let inRoster = false; for (const e of ro) if (e.k === ckey(ol[i]) && e.v >= 0) { inRoster = true; break; } if (inRoster) continue;
          const m = newMsg('RECLAIM'); m.ck = this.oldCell - 1; m.id = id; m.tok = fabricToken(lv, id); m.oCk = gck; m.routing = true; m.rdst = co(ol[i]); m.rfinal = -1; m.rttl = 64; m.rvia = id; this.emit(greeter, m); routed++;
        }
        if (routed) { this.trace('RECLAIM-ROUTED', id, oc, 'via=%d cells=%d', greeter, routed); sent += routed; this.rcRtAt = this.TICK; }   // L3.11.2: the answer is awaited (tickHeld resends it through another greeter)
      }
      if (sent) this.trace('RECLAIM', id, oc, 'to=%d neighbours', sent);
      if (sent) this.rcSentAt = this.TICK;   // L3.11.3: this round's answer is awaited
      return sent > 0;
    },

    // C++: mesh_seat.inc:Seat::l3115Knock
    // L3.11.5: the proof rides the knock: a greeter that holds my reload lease on one of its links hands the cell back at once.
    l3115Knock(g) {
      if (!this.oldCell || this.hasCoord || g < 0 || g === this.id) return;
      const m = newMsg('RECLAIM'); m.ck = this.oldCell - 1; m.id = this.id; m.tok = fabricToken(this.w.lv, this.id); m.knock = true; this.emit(g, m);
      this.trace('RECLAIM-KNOCK', this.id, null, 'to=%d', g);
    },


    // C++: mesh_seat.inc:Seat::l3112Resend
    // L3.11.2: a routed RECLAIM unanswered for RC_RESEND goes again through another Section-1 seat of my roster, at most RC_RESEND_N times per return.
    l3112Resend() {
      const id = this.id;
      if (this.state !== 1 || !this.oldCell || this.rcPendAt >= 0 || this.rcRound2 || this.rcTries >= 9 || !this.haveRoster || !this.roster.length) { this.rcRtAt = -1; return; }
      if (this.TICK - this.rcRtAt < K.RC_RESEND) { this.f.wake(id); return; }
      if (this.rcRtN >= K.RC_RESEND_N) { this.rcRtAt = -1; return; }
      const cand = []; for (const e of this.roster) { if (e.v < 0 || e.v === id || e.v === this.rcGreeter || ckPc(e.k) !== 0) continue; if (!cand.includes(e.v)) cand.push(e.v); }
      if (!cand.length) { this.rcRtAt = -1; return; }
      const g = cand[this.rcRtN % cand.length]; this.rcRtN++; this.rcRtAt = -1;
      this.trace('RECLAIM-RESEND', id, null, 'via=%d was=%d n=%d', g, this.rcGreeter, this.rcRtN);
      if (this.tryReclaim(this.roster, g)) this.rcGreeter = g;
    },

    // C++: mesh_seat.inc:Seat::byeByDoor
    // D6c.4: a seat that left its cell while cut off says its goodbye as it sits again, through the greeter it re-entered by: its own signed
    // goodbye for the cell it left is routed to every cell that links it, so the cell is free when its seat is gone.
    byeByDoor() {
      if (this.hasCoord || this.gateway < 0 || !this.leftCk || this.leftTo >= 0 || this.TICK - this.leftAt > K.LEASE_T) return;
      const c = unckey(this.leftCk); const ol = ownedLinks(c); const o = ownerCoordOf(c); if (o !== null) ol.push(o);
      const l = newMsg('LEAVE'); l.ck = this.leftCk; l.id = this.id; l.tn = this.tn;
      for (const t of ol) this.route(t, -1, l);
      this.trace('BYE-DOOR', this.id, c, 'gw=%d cells=%d', this.gateway, ol.length);
    },

    // C++: mesh_seat.inc:Seat::reseatViaRoster
    reseatViaRoster() {
      const id = this.id;
      this.lkAnyAt = -1; this.lkCarried = -1;   // D6c.2: back through the door, as requeue
      this.l13ReqN++; if (this.l815N > 0) { for (let i = 0; i < this.l815N; i++) { const y = newMsg('YIELD'); y.ck = this.l815Ck[i]; y.id = id; y.nc = this.l815Prev[i]; this.emit(this.l815To[i], y); } this.l815N = 0; }
      this.w.lv.MOVES++; this.f.fabricNoteReseat(id); this.trace('RESEAT', id, this.hasCoord ? this.coord : null, '');
      if (this.hasCoord) {
        const ol = ownedLinks(this.coord); const n = ol.length; const seen = new Set();
        for (let k = 0; k < n; k++) { const x = this.occGet(ckey(ol[k])); if (x >= 0 && x !== id && !seen.has(x)) { seen.add(x); const m = newMsg('LEAVE'); m.ck = ckey(this.coord); m.id = id; m.child = this.l1DeepKid(); this.emit(x, m); } }
        const o = this.ownerCoord(); if (o) { const oid = this.occGet(ckey(o)); if (oid >= 0 && oid !== id && !seen.has(oid)) { const m = newMsg('LEAVE'); m.ck = ckey(this.coord); m.id = id; m.child = this.l1DeepKid(); this.emit(oid, m); } }
      }   // V7b (H4): the owner too (mesh.js leaveOwner twin)
      if (this.hasCoord) { this.live.delete(ckey(this.coord)); this.leftCk = ckey(this.coord); this.leftAt = this.TICK; this.leftTo = -1; }   // (mesh.js twin, see requeue)
      this.f.relayUnlist(id);   // L16.4
      this.hasCoord = false; this.occ.clear(); this.ledgerSeen.clear(); this.s1seen.clear(); this.holeSince.clear(); this.byeAt.clear(); this.tlClear(); this.authClear(); this.drainAt = 0; this.seatTries = 0;
      // L16.4: the door lists the seated Section-1 seats now; under L16.4 a re-entry knocks.
      if (this.f.l164Of(this)) { this.haveRoster = false; this.roster = []; this.join(); return; }
      if (this.l32RosterStale() && this.resumeAsk()) return;   // L32.1
      const t = (this.haveRoster && this.roster.length) ? this.pickRoster() : -1; if (t >= 0) this.askSeat(t); else this.join();
    },

    // C++: mesh_seat.inc:Seat::answerDoor
    answerDoor(nh, rfinal, m) {
      if (!this.f.fabricDoors() || rfinal < 0 || rfinal === this.id || !this.hasCoord || this.state !== 3) return false;
      if (!(m.t === 'NOROOM' || m.t === 'PLACE' || m.t === 'FINDACK')) return false;
      if (nh >= 0 && this.f.fabricLinkState(this.id, nh) === E.LS_OPEN) return false;   // (route()/routeStep() never offer a frame that already rides an answer door (adoor))
      this.trace('L16.3-DOOR', this.id, this.coord, 'nc=%d mt=%d why=%s', rfinal, mtNum(m.t), nh < 0 ? 'nohop' : 'hop-not-open');
      return true;
    },
  });

  // C++: mesh.cpp:Seat::ppKey (also exported by seat.js; kept local so this file needs nothing but the Seat)
  function ppKeyOf(k, x) { return seatM.ppKey(k, x); }

  const api = Object.freeze({ cellOk, ownerCoordOf, coordStr, l4Pack, fabricToken });
  GifOS.meshEntry = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
