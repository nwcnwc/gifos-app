/*
 * heal.js: healing, who moves into a hole and the move itself, and the mass-leave calls (C++: mesh_heal.inc),
 * ported line for line from the 0.9.25 sim. Methods are added to the Seat with Seat.unit(); the static
 * functions of the C++ file are module functions (the ones another unit calls are also Seat.free()).
 *
 * Port conventions used here (see seat.js header): a C++ function that returns bool and fills an out-parameter
 * returns the out value, or null for false (l13Anchor, l13Top, l13HomeWit, l14Branch, rmWitness). The in-out
 * vector<KV>& nbrs of rmName and doMove is changed in place (the array keeps its identity). A Coord or a vector
 * put into a Msg is copied.
 *
 * Calls this unit makes into other units, by the C++ name: Seat methods (occGet ... in seat.js; take, announce,
 * requeue, phoneHome, translostConfirmed, routeToProbe, liveElsewhere, islandHeirGone, ownedLinkCell, l4Busy,
 * otherRing, l919Rollback, l920Note, l920Deaf, l33WordDenied, l33WordMine,
 * l33WordRegrant); free functions through FREE (cellOk, ownerCoordOf, coordStr, l35HandOn, l35Hinted,
 * bumpMoves); the fabric through this.f. fabricDialUplink(me, x, refer): refer is an array the fabric leaves as given (the sim: (void)refer)
 * place, the call returns the bool.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const topo = req('./topo.js', 'meshTopo');
  const { ins, eraseFirst } = req('./util.js', 'meshUtil');
  const hash = req('./hash.js', 'meshHash');
  const SEAT = req('./seat.js', 'meshSeat');
  const { Seat, FREE, roomTerm } = SEAT;

  const K = C_.consts, E = C_.enums;
  const { ckey, ckPc, unckey, ownedLinks, rowMates, down, up, pcDepth, cc } = topo;
  const C = topo.C;
  const { LS_OPEN, LS_DIALING, LS_CLOSED } = E;
  const unck = unckey;
  const newMsg = (t) => msg.newMsg(t);
  const kvs = (a) => a.map((e) => ({ k: e.k, v: e.v }));   // a vector<KV> copy
  const cell = (pc, r, i) => ({ pc, r, i });
  // A FINDLEAF frame: the hole, a copy of the neighbours, the hops left, the tag.
  const flMsg = (hole, nbrs, ttl, tag = 0) => { const m = newMsg('FINDLEAF'); m.hole = cc(hole); m.nbrs = kvs(nbrs); m.ttl = ttl; m.tag = tag; return m; };

  // ---- LAW L1: one mover per hole --------------------------------------------------------------------------
  // C++: mesh_heal.inc:l1RowEmpty
  function l1RowEmpty(s, hole) {
    for (let j = 0; j < C; j++) { if (j === hole.i) continue; const k = ckey(cell(hole.pc, hole.r, j)); const x = s.occGet(k); if (x >= 0 && x !== s.id) return false; }
    return true;
  }
  // C++: mesh_heal.inc:l1HeirFailed
  function l1HeirFailed(s, hole) {
    if (s.l13('L13.5')) { const k = ckey(hole); const hi = s.l1ByeKidId.get(k); if (hi !== undefined && hi >= 0 && s.byeAt.has(k) && s.liveElsewhere(hi, k)) return true; }
    if (s.l13('L13.5')) { const k = ckey(hole); const b = s.byeAt.get(k); const hc = s.l13HeirCallAt.get(k); if (b !== undefined && s.now() - b > 24 && s.now() - b <= K.LEASE_T && (hc === undefined || hc < b)) return true; }
    { const w = s.l19Bye.get(ckey(hole)); if (w !== undefined && s.now() - w <= K.LEASE_T && s.occGet(ckey(down(hole))) < 0) return true; }   // L1.9: the row below told me over E2 that its head said goodbye: the heir left with the seat
    const it = s.l1Defer.get(ckey(hole)); return it !== undefined && s.now() - it > K.LEASE_T && s.now() - it <= 3 * K.LEASE_T;
  }
  // C++: mesh_heal.inc:l1RightCell
  function l1RightCell(s, hole) {
    if (s.occGet(ckey(down(hole))) >= 0) return 0;
    if (s.hasDownChild(hole) && !l1HeirFailed(s, hole)) return 0;
    for (let j = hole.i + 1; j < C; j++) {
      const k = ckey(cell(hole.pc, hole.r, j)); if (s.occGet(k) >= 0 || (s.hasCoord && ckey(s.coord) === k)) return k;
      const by = s.byeAt.get(k); if (by === undefined || s.now() - by > K.LEASE_T) return 0;
    }
    return 0;
  }
  // C++: mesh_heal.inc:l1ColCell
  function l1ColCell(s, hole) {
    if (hole.pc !== 0) return 0;
    if (s.occGet(ckey(down(hole))) >= 0) return 0;
    if (s.hasDownChild(hole) && !l1HeirFailed(s, hole)) return 0;
    for (let rr = hole.r + 1; rr < C; rr++) {
      const k = ckey(cell(0, rr, hole.i)); if (s.occGet(k) >= 0 || (s.hasCoord && ckey(s.coord) === k)) return k;
      const by = s.byeAt.get(k); if (by === undefined || s.now() - by > K.LEASE_T) return 0;
    }
    return 0;
  }
  // C++: mesh_heal.inc:l9RoomAllHome
  function l9RoomAllHome(s) {
    if (!s.hasCoord || s.coord.pc !== 0 || s.state !== 3) return false;
    if (s.rootDec.at < 0 || s.rootDec.part || s.rootDec.n <= 0) return false;
    if (s.hasChildren()) return false;
    let home = 0;
    for (let q = 0; q < C * C; q++) {
      const cc_ = cell(0, Math.floor(q / C), q % C); const k = ckey(cc_);
      if (s.occGet(k) >= 0) home++;
      const kf = s.kidful.get(k); if (kf !== undefined && kf) return false;
      const ch = s.childOf.get(k); if (ch !== undefined && ch >= 0) return false;
    }
    return s.rootDec.n <= home;
  }
  // L9.22: Section 1 packs to its front (room with no deep seat: the last row's trailing seat fills the first free home cell).
  // C++: mesh_heal.inc:l922Heard
  function l922Heard(s) {
    let h = 1;
    for (let q = 0; q < C * C; q++) { const k = ckey(cell(0, Math.floor(q / C), q % C)); if (!(s.hasCoord && ckey(s.coord) === k) && s.occGet(k) >= 0 && s.firstHandLive(k)) h++; }
    return s.rootDec.at >= 0 && !s.rootDec.part && s.rootDec.n <= h;
  }
  // L9.12.16 A SIGNED GOODBYE IS THE ECHO TEST PASSED AT ONCE (C++ mesh_heal.inc; l91216Keep / l91216Gone / l91216Tell are Seat methods below).
  // A cell of my row's tail whose seat's signed goodbye I hold (and every cell right of it the same, or free).
  // C++: mesh_heal.inc:l91216Tail
  function l91216Tail(s, k) {
    const c = unck(k); if (c.pc !== 0) return false;
    for (let j = c.i + 1; j < C; j++) { const kj = ckey(cell(0, c.r, j)); if (s.hasCoord && kj === ckey(s.coord)) return false; if (s.occGet(kj) >= 0 && !s.l91216Gone(kj)) return false; }
    return true;
  }
  // C++: mesh_heal.inc:l91216Echo
  function l91216Echo(s, k) { return s.l91216Gone(k) && l91216Tail(s, k); }
  // C++: mesh_heal.inc:l9Echo   (L9.12.2: the echo test has one clock per seat, not per cell: silent two pull beats while I sat AND
  // while my view named that seat there; a mover that just took the cell does not inherit the silence of the seat it replaced)
  function l9Echo(s, k) {
    const p = s.pairAt.get(k), since = Math.max(s.seatedAt, p === undefined ? -1 : p);
    return (s.now() - since >= 2 * K.L9_PULL && !(s.live.has(k) && s.now() - s.live.get(k) <= 2 * K.L9_PULL)) || l91216Echo(s, k);   // (L9.12.16: or a signed goodbye for the seat named there, at my row's tail)
  }
  // C++: mesh_heal.inc:l922Seat
  function l922Seat(s, k) {
    if (s.hasCoord && ckey(s.coord) === k) return true;
    if (s.occGet(k) < 0) return false;
    if (s.ownedLinkCell(k)) return !(l9Echo(s, k) && !s.l920Deaf(k));   // a seat on my rook phones me (L9.12's echo test)
    { const b = s.s1bAt.get(s.occGet(k)); if (b !== undefined && s.now() - b <= K.S1B_FRESH) return true; }   // L2.15.1: a Section-1 bridge's far end that beats me sits where my view has it
    return s.firstHandLive(k) || (s.s1Fresh(k) && !l922Heard(s));
  }
  // C++: mesh_heal.inc:l922Scooch
  function l922Scooch(s, hole) { for (let j = hole.i + 1; j < C; j++) if (l922Seat(s, ckey(cell(0, hole.r, j)))) return true; return false; }
  // C++: mesh_heal.inc:l922LastRow
  function l922LastRow(s) { for (let r = C - 1; r >= 0; r--) if (l922Seat(s, ckey(cell(0, r, 0)))) return r; return -1; }
  // C++: mesh_heal.inc:l922Trail
  function l922Trail(s) { for (let j = C - 1; j >= 0; j--) if (l922Seat(s, ckey(cell(0, s.coord.r, j)))) return j; return -1; }
  // C++: mesh_heal.inc:l922Busy (a Section-1 move in flight: the puller holds)
  function l922Busy(s) {
    const w = K.L9_PULL + K.CONFIRM_TTL;
    for (let q = 0; q < C * C; q++) {
      const k = ckey(cell(0, Math.floor(q / C), q % C)); const b = s.byeAt.get(k); if (b === undefined || s.now() - b > w) continue;
      const v = s.l1Vacated.get(k); if (v === undefined || s.now() - v > w) return true;   // a leave: its scooch may be on its way
      const bi = s.byeId.get(k); if (bi === undefined || !(bi === s.id || s.liveElsewhere(bi, k))) return true;   // a move: in flight until I see the mover seated
    }
    return false;
  }
  // C++: mesh_heal.inc:l922Ok
  function l922Ok(s, hole) {
    if (!s.hasCoord || s.state !== 3 || s.moving || s.coord.pc !== 0 || hole.pc !== 0 || s.hasChildren()) return false;
    return hole.r * C + hole.i < s.coord.r * C + s.coord.i && !l922Seat(s, ckey(hole)) && l9RoomAllHome(s);
  }
  // C++: mesh_heal.inc:l9PullSmall  (L9.12.4: the pull brings seats home in every room; this band is the hysteresis band only: fold C*C or C*C+1)
  function l9PullSmall(s) {
    if (s.rootDec.at < 0 || s.rootDec.part || s.rootDec.n <= 0) return false;
    return s.rootDec.n >= C * C && s.rootDec.n <= C * C + 1;
  }
  // C++: mesh_heal.inc:l9124Below  (L9.12.4: a fold below the band, where the pull stood down before the law; trace only)
  function l9124Below(s) { return s.rootDec.at >= 0 && !s.rootDec.part && s.rootDec.n > 0 && s.rootDec.n < C * C; }
  // C++: mesh_heal.inc:l9PullHold
  function l9PullHold(s) {
    if (s.rootDec.part) return true;
    if (s.rootDec.at < 0 || s.rootDec.n <= 0) return s.l9GrowN < 0;
    if (s.l9GrowAt < 0 && s.l9GrowN > 0) {   // waiting out a multi-seat drop
      if (s.rootDec.n >= s.l9GrowN) { s.l9GrowN = s.rootDec.n; s.l9GrowAt = s.now() | 0; return true; }
      const dropAt = -s.l9GrowAt - 1;
      if (s.now() - dropAt < 2 * K.DIG_TTL) return true;
      s.l9GrowN = s.rootDec.n; s.l9GrowAt = s.now() | 0;
      return false;
    }
    if (s.l9GrowN < 0 || s.rootDec.n > s.l9GrowN) { s.l9GrowN = s.rootDec.n; s.l9GrowAt = s.now() | 0; return true; }
    if (s.rootDec.n === s.l9GrowN) return true;   // still on the plateau: do not refresh the start
    if (s.now() - s.l9GrowAt < 2 * K.DIG_TTL) return true;
    const drop = s.l9GrowN - s.rootDec.n;
    if (drop <= 1) { s.l9GrowN = s.rootDec.n; s.l9GrowAt = s.now() | 0; return true; }
    s.l9GrowAt = -(s.now() | 0) - 1;
    return true;
  }
  // C++: mesh_heal.inc:l1MoverCell
  // C++: mesh_heal.inc:l1VacNote
  function l1VacNote(s, k) { const v = s.l1Vacated.get(k); return v !== undefined && s.now() - v <= 3 * K.LEASE_T && s.occGet(k) < 0; }
  function l1MoverCell(s, hole) {
    if (hole.pc !== 0) return l1RightCell(s, hole);
    if (l1VacNote(s, ckey(hole))) return 0;
    if (!l9RoomAllHome(s) && !l9PullSmall(s)) {
      const p = s.l9PullCell.get(ckey(hole));
      if (p !== undefined && s.now() - p < K.L9_PULL && s.occGet(ckey(down(hole))) < 0 && !s.hasDownChild(hole)) return 0;
    }
    switch (1) {
      case 0: return 0;
      case 1: return l1RightCell(s, hole);
      case 2: { const r = l1RightCell(s, hole); return r || l1ColCell(s, hole); }
      default: return l1ColCell(s, hole);
    }
  }
  // C++: mesh_heal.inc:l1HasMover
  function l1HasMover(s, hole) { return s.hasDownChild(hole) || l1MoverCell(s, hole) !== 0; }

  // ---- L11: witnesses --------------------------------------------------------------------------------------
  // The witness cells of a hole, for a probe.
  // C++: mesh_heal.inc:rmWitCells
  function rmWitCells(hole) {
    const out = [];
    if (hole.pc === 0) { for (let j = 0; j < C; j++) if (j !== hole.i) out.push(cell(0, hole.r, j)); for (let r = 0; r < C; r++) if (r !== hole.r) out.push(cell(0, r, hole.i)); return out; }
    if (hole.i !== 0) { out.push(cell(hole.pc, hole.r, 0)); return out; }
    const oc = FREE.ownerCoordOf(hole); if (oc) out.push(oc);
    return out;
  }

  // ---- L13: the chains of the mass-leave calls -------------------------------------------------------------
  // The ring cells of H: its witness cell first, then its row mates, then the owner of its row.
  // C++: mesh_heal.inc:l13Ring
  function l13Ring(H) {
    const out = []; let w;
    if (H.pc === 0) { for (let j = 0; j < C; j++) if (j !== H.i) out.push(cell(0, H.r, j)); for (let r = 0; r < C; r++) if (r !== H.r) out.push(cell(0, r, H.i)); return out; }
    if (H.i === 0) { if ((w = up(H))) out.push(w); } else out.push(cell(H.pc, H.r, 0));
    for (let j = 1; j < C; j++) { if (j === H.i) continue; out.push(cell(H.pc, H.r, j)); }
    const o = FREE.ownerCoordOf(H); if (o) { let has = false; for (const c of out) if (ckey(c) === ckey(o)) has = true; if (!has) out.push(o); }
    return out;
  }
  // The witness cell of a cell (none for a home cell: its rook is its ring); the Coord, or null.
  // C++: mesh_heal.inc:l13Witness
  function l13Witness(H) { if (H.pc === 0) return null; if (H.i === 0) return up(H); return cell(H.pc, H.r, 0); }
  // C++: mesh_heal.inc:L13_CHAIN_MAX
  const L13_CHAIN_MAX = K.L13_CHAIN_MAX;
  // My witness chain: my owner cell, its witness cell, that cell's witness (s: the seat, for the L13 lever).
  // C++: mesh_heal.inc:l13Chain
  function l13Chain(s, H) { const out = []; let c = H; const cap = s.l13('L13.15') ? L13_CHAIN_MAX : 4; for (let l = 0; l < cap; l++) { out.push(c); const w = l13Witness(c); if (!w) break; c = w; } return out; }
  // My vertical line: my anchor cell and, while it is a head cell, the owner cells above it.
  // C++: mesh_heal.inc:l13Line
  function l13Line(H) { const out = []; let c = H; for (let l = 0; l < 4; l++) { out.push(c); if (c.i !== 0) break; const w = up(c); if (!w) break; c = w; } return out; }

  Seat.free({ l1RowEmpty, l1HeirFailed, l1MoverCell, l1HasMover, l13Ring, l13Witness, l13Chain, l9Echo });

  Seat.unit('mesh_heal.inc', {
    // L9.17: a head densifies only on vacancy it holds (its C++ definition is in mesh_seat.inc; no other job owns it).
    // C++: mesh_seat.inc:Seat::l917Free
    l917Free(cell_) {
      const k = ckey(cell_); const b = this.byeAt.get(k); if (b !== undefined && this.TICK - b <= K.LEASE_T) return true;
      if (this.translostConfirmed(k)) return true;
      return this.TICK - this.l917At >= K.LEASE_T;
    },
    // C++: mesh_heal.inc:Seat::l1DeepKid
    l1DeepKid() { return (this.hasCoord && this.coord.pc !== 0) ? this.occGet(ckey(down(this.coord))) : -1; },
    // C++: mesh_heal.inc:Seat::l1KidHeals
    l1KidHeals(hole) {
      if (hole.pc === 0) return false; const k = ckey(hole); const it = this.l1ByeKid.get(k);
      if (it !== undefined && this.l13('L13.5')) { const hi = this.l1ByeKidId.get(k); if (hi !== undefined && hi >= 0 && this.liveElsewhere(hi, k)) return false; }
      if (it !== undefined && this.l13('L13.5') && this.TICK - it > 24) { const hc = this.l13HeirCallAt.get(k); if (hc === undefined || hc < it) return false; }
      return it !== undefined && this.TICK - it <= K.LEASE_T && this.occGet(k) < 0;
    },

    // ---- L11: a mover arrives knowing a live row-mate ----
    // C++: mesh_heal.inc:Seat::rmWitCell
    rmWitCell(hole, k) {
      if (!FREE.cellOk(k) || k === ckey(hole)) return false; const c = unck(k);
      if (hole.pc === 0) return c.pc === 0 && (c.r === hole.r || c.i === hole.i);
      if (hole.i !== 0) return k === ckey(cell(hole.pc, hole.r, 0));
      const oc = FREE.ownerCoordOf(hole); return !!oc && ckey(oc) === k;
    },
    // The witnesses I know of for a hole: [{k, v}], or null when there is none (C++: bool + vector<KV>& out).
    // C++: mesh_heal.inc:Seat::rmWitness
    rmWitness(hole, excl, maxN = 2) {
      const out = []; const hk = ckey(hole);
      const add = (c) => {
        if (out.length >= maxN) return; const k = ckey(c); if (k === hk) return; let x;
        if (this.hasCoord && this.state === 3 && !this.moving && ckey(this.coord) === k) x = this.id;
        else {
          x = this.occGet(k); const byeRook0 = this.rmVertical && hole.pc === 0 && !this.occ.has(hk);
          if (x < 0 && byeRook0) { const cz = this.cousins.get(k); if (cz !== undefined) x = cz; }
          if (x < 0 || x === this.id || this.translost.has(k)) return;
          const pa = this.probeAck.get(k);
          const ownerK = this.rmNamedOwner && !this.u2Hot && !this.headE1Dn && hole.pc !== 0 && hole.i === 0 && !this.byeAt.has(k) && !(this.ownDeadCk === k && this.TICK - this.ownDeadAt <= K.LEASE_T);
          const upv = this.unpAt.get(x); const beats = upv !== undefined && this.TICK - upv <= 16;
          if (!this.firstHandLive(k) && !(pa !== undefined && this.TICK - pa <= 16) && !(hole.pc === 0 && this.TICK - this.rmHomeAt <= 16) && !ownerK && !beats && !byeRook0) return;
        }
        if (x === excl) return; for (const e of out) if (e.v === x) return; out.push({ k, v: x });
      };
      for (const wc of rmWitCells(hole)) add(wc);
      if (out.length < maxN && this.u2Id >= 0 && this.u2Id !== this.id && this.u2Id !== excl && this.u2Ck && this.TICK - this.u2AckAt <= 16 && this.rmWitCell(hole, this.u2Ck)) { let has = false; for (const e of out) if (e.v === this.u2Id) has = true; if (!has) out.push({ k: this.u2Ck, v: this.u2Id }); }
      if (out.length === 0 && hole.pc !== 0 && hole.i === 0) {
        const oc = FREE.ownerCoordOf(hole);
        if (oc) {
          const ok = ckey(oc); const ob = this.byeAt.get(ok);
          const ownVerdict = this.ownDeadCk === ok && this.TICK - this.ownDeadAt <= K.LEASE_T && this.occGet(ok) === this.ownDeadSeen && !this.firstHandLive(ok) && (() => { const af = this.rmAskFirst.get(hk); return af !== undefined && this.TICK - af >= K.OWNDEADWIT_ASKS; })();
          const gone = ((this.occGet(ok) < 0 || ownVerdict) && ((ob !== undefined && this.TICK - ob <= K.LEASE_T) || (this.ownDeadCk === ok && this.TICK - this.ownDeadAt <= K.LEASE_T) || this.translostConfirmed(ok)));
          if (gone) for (let j = 1; j < C; j++) add(cell(hole.pc, hole.r, j));
        }
      }
      if (out.length === 0 && this.l13('L13.3') && hole.pc !== 0 && hole.i !== 0) {
        const rk = ckey(cell(hole.pc, hole.r, 0)); const rb = this.byeAt.get(rk);
        if (this.occGet(rk) < 0 && rb !== undefined && this.TICK - rb <= K.LEASE_T) { for (let j = 1; j < C; j++) if (j !== hole.i) add(cell(hole.pc, hole.r, j)); const oc2 = FREE.ownerCoordOf(hole); if (oc2) add(oc2); }
      }
      if (out.length < maxN && hole.pc !== 0 && hole.i === 0 && this.vouchOwner >= 0 && this.vouchOwner !== this.id && this.vouchOwner !== excl && this.TICK - this.ownVouchAt <= 16 && this.rmWitCell(hole, this.vouchOCk) && !(this.l13('L13.5') && (() => { const b = this.byeAt.get(hk); return b !== undefined && this.ownVouchAt <= b + 2; })())) {
        let has = false; for (const e of out) if (e.v === this.vouchOwner) has = true; if (!has) out.push({ k: this.vouchOCk, v: this.vouchOwner });
      }
      return out.length ? out : null;
    },
    // C++: mesh_heal.inc:Seat::rmRingAlone
    rmRingAlone(hole) {
      for (let r = 0; r < C; r++) for (let i = 0; i < C; i++) { const k = ckey(cell(0, r, i)); if (k === ckey(hole)) continue; if (this.hasCoord && ckey(this.coord) === k) continue; if (this.occGet(k) >= 0) return false; }
      return !this.hasChildren();
    },
    // C++: mesh_heal.inc:Seat::rmAloneAsked
    rmAloneAsked(hole) {
      if (this.earShut()) return false;   // L8.48: unanswered probes prove nothing while my own ear is shut
      const f = this.rmAskFirst.get(ckey(hole)); if (f === undefined || (this.deafFloor >= 0 && f < this.deafFloor)) return false;
      return this.TICK - f >= 24 && this.rmRingAlone(hole);
    },
    // C++: mesh_heal.inc:Seat::rmRetry
    rmRetry() {
      if (this.rmPend.size === 0) return;
      for (const [k, h] of [...this.rmPend]) {
        const f = this.rmAskFirst.get(k);
        if (this.occGet(k) >= 0 || f === undefined || this.TICK - f > 240) { this.rmPend.delete(k); continue; }
        if (this.TICK - f >= 24) { this.rmPend.delete(k); this.healTry.delete(k); this.healAt = -1000; this.heal(h); continue; }
      }
    },
    // C++: mesh_heal.inc:Seat::rmAsk
    rmAsk(hole) {
      const wc = rmWitCells(hole); let sent = 0;
      for (let q = 0; q < wc.length && sent < 2; q++) { const k = ckey(wc[q]); if (this.hasCoord && ckey(this.coord) === k) continue; this.routeToProbe(wc[q]); sent++; }
      this.trace('L11-ASK', this.id, hole, 'probes=%d', sent);
    },
    // A namer's gate: no witness I hear first-hand, no mover; else the witnesses go first in nbrs (changed in place).
    // C++: mesh_heal.inc:Seat::rmName
    rmName(hole, excl, nbrs) {
      const w = this.rmWitness(hole, excl); if (!w) return false;
      const rest = []; for (const e of nbrs) { let dup = false; for (const x of w) if (x.k === e.k) dup = true; if (!dup) rest.push(e); }
      const all = w.concat(rest); nbrs.length = 0; for (const e of all) nbrs.push(e); return true;
    },
    // C++: mesh_heal.inc:Seat::rmArrival
    rmArrival() { return this.hasCoord && this.state === 3 && (this.moving || this.TICK - this.rmBornAt <= K.L11_ARRIVE); },
    // C++: mesh_heal.inc:Seat::rmRowMaybeLive
    rmRowMaybeLive() {
      if (this.TICK - this.rmHistAt <= K.LEASE_T + 16) return true;
      if (this.rowLedgerAt >= 0 && this.TICK - this.rowLedgerAt <= K.LEASE_T + 16) { const rc = this.rosterCells(); for (let c = 1; c < C; c++) if (this.occGet(ckey(rc[c])) >= 0) return true; }
      { const rc = this.rosterCells(), hk = ckey(rc[0]); if (!this.occ.has(hk)) for (let c = 1; c < C; c++) { const st = this.sitting.get(ckey(rc[c])); if (st !== undefined && st.assigner === this.id && this.TICK - st.at <= K.SIT_TTL) return true; } }   // L3.15.3: a seat I am seating in the row is a live seat of it that I do not hear: its head cell, once it stands empty, is the row's to fill, not the door's (a head cell with a holder is no hole: its holder asking again is named the same cell)
      return false;
    },
    // C++: mesh_heal.inc:Seat::rmRival
    rmRival(rival, rivalArr, why, rivalPp = -1) {
      if (!this.rmArrival() || rival < 0 || rival === this.id) return false;
      const mine = this.TICK - this.rmBornAt; let lose = rivalArr < 0 || rivalArr > K.L11_ARRIVE || rivalArr > mine || (rivalArr === mine && rival < this.id);
      if (this.f.fabricDoors() && !this.moving && this.coord.pc === 0 && rivalArr >= 0 && rivalArr <= K.L11_ARRIVE && rivalPp >= 0 && this.pp >= 0 && this.ppCk === ckey(this.coord)) lose = rivalPp !== this.pp ? rivalPp < this.pp : rival < this.id;   // LAW L16.5.3: two placed arrivals at one Section-1 cell read L16.5's concurrent order
      if (!lose) return false;
      this.trace('L11-YIELD', this.id, this.coord, 'rival=%d arr=%d mine=%lld why=%s', rival, rivalArr, mine, why);
      if (this.moving) { this.rbWhy = 'rival'; this.rollbackMove(); } else this.l40Go(rival, 'L11-yield');   // LAW L40.3.4
      return true;
    },

    // ---- the heal ----
    // C++: mesh_heal.inc:Seat::heal
    heal(hole) {
      const id = this.id;
      { const hk = ckey(hole); if (this.darkHold.has(hk) && this.occGet(hk) < 0) this.darkHold.delete(hk); }
      if (this.darkHold.has(ckey(hole))) { return; } this.mvWhy = 'heal';
      if (this.l1KidHeals(hole) && ckey(down(hole)) !== ckey(this.coord)) { return; }
      if (!this.hasCoord || this.state !== 3 || this.TICK - this.healAt < 12) { if (this.hasCoord && this.state === 3 && hole.pc === 0 && this.byeAt.has(ckey(hole)) && !this.l1d8Due.has(ckey(hole))) { this.l1d8Due.set(ckey(hole), (this.healAt + 12) | 0); this.trace('L1.8-RETRY', id, hole, 'guard=healAt due=%d', this.healAt + 12); } return; }   // L1.8: a dropped heal of a home hole whose goodbye I hold is retried when the guard lapses
      if (this.l13('L13.4')) { const hh = this.l13HeldAt.get(ckey(hole)); if (hh !== undefined && this.TICK - hh <= 32) { return; } }
      if (hole.pc === 0 && this.TICK - this.seatedAt < 60) { this.l383Due.set(ckey(hole), (this.seatedAt + 60) | 0); return; }   // L38.3: the goodbye is read again when my view comes of age (gaps2.js)   // L1.1
      this.lastChurn = this.TICK | 0;
      let l13Redir = false;
      if (this.l13('L13.5') && hole.pc !== 0 && hole.i === 0 && this.coord.pc === hole.pc && this.coord.r === hole.r && this.coord.i !== 0) {
        const T = this.l13Top();
        if (T) { hole = T; l13Redir = true; this.trace('L13-TOP', id, hole, 'designee'); }
        else {
          let sub = this.hasChildren();
          for (let j = 1; j < C && !sub; j++) { const c = cell(this.coord.pc, this.coord.r, j); if (this.hasDownChild(c)) { const kf = this.kidful.get(ckey(c)); if (this.occGet(ckey(c)) >= 0 || (kf !== undefined && kf)) sub = true; } }
          const b = this.byeAt.get(ckey(hole)); if (!sub && b !== undefined && this.TICK - b < 8 * pcDepth(this.coord.pc) + 8) return;
        }
      }
      const hk = ckey(hole); if (this.TICK - (this.healTry.has(hk) ? this.healTry.get(hk) : -999) < 45) { if (hole.pc === 0 && this.byeAt.has(hk) && !this.l1d8Due.has(hk)) { this.l1d8Due.set(hk, (this.healTry.get(hk) + 45) | 0); this.trace('L1.8-RETRY', id, hole, 'guard=healTry due=%d', this.healTry.get(hk) + 45); } return; }   // L1.8
      this.rmNamedOwner = !(this.l13('L13.5') && hole.pc !== 0 && hole.i === 0);   // (the C++ guard clears it on every exit)
      try {
        { const w = this.rmWitness(hole, -1); if (!w) { if (this.rmAskDue(hk)) this.rmAsk(hole); return; } }
        this.healAt = this.TICK | 0; this.healTry.set(hk, this.TICK | 0); this.healOnly.add(hk);
        if (hole.pc === 0 && this.childOf.has(hk)) this.islandHeirGone(hk, hole);
        const nbrs = []; const ol = ownedLinks(hole); const n = ol.length;
        for (let k = 0; k < n; k++) { const x = this.occGet(ckey(ol[k])); if (x >= 0 && x !== id) nbrs.push({ k: ckey(ol[k]), v: x }); }
        let selfNb = false; for (let k = 0; k < n; k++) if (ckey(ol[k]) === ckey(this.coord)) selfNb = true; if (selfNb) nbrs.push({ k: ckey(this.coord), v: id });
        { const dk = ckey(down(hole)); const hx = this.childOf.get(hk); if (hx !== undefined && hx >= 0 && hx !== id && this.occGet(dk) < 0) { let has = false; for (const x of nbrs) if (x.k === dk) has = true; if (!has) nbrs.push({ k: dk, v: hx }); } }
        const oc = FREE.ownerCoordOf(hole); if (oc) { const oid = this.occGet(ckey(oc)); let has = false; for (const x of nbrs) if (x.k === ckey(oc)) has = true; if (oid >= 0 && !has) nbrs.push({ k: ckey(oc), v: oid }); }
        if (l13Redir) {
          for (let k = 0; k < n; k++) { const lk = ckey(ol[k]); if (this.occGet(lk) >= 0) continue; const cz = this.cousins.get(lk); if (cz !== undefined && cz >= 0 && cz !== id) nbrs.push({ k: lk, v: cz }); }
          for (const [ck_, cv] of this.cousins) { let has = false; for (const x of nbrs) if (x.k === ck_) has = true; if (!has && cv >= 0 && cv !== id) nbrs.push({ k: ck_, v: cv }); }
        }
        this.rmName(hole, -1, nbrs);
        if (l13Redir) {
          this.healAt = this.TICK | 0; this.healTry.set(hk, this.TICK | 0); this.healOnly.add(hk); const ch = [];
          { const rc = this.rosterCells(); for (let q = 0; q < C; q++) { const k = ckey(rc[q]); const x = this.occGet(k); if (x >= 0 && x !== id && this.firstHandLive(k) && !this.translost.has(k)) ch.push(x); } }
          if (ch.length) { this.emit(ch[0], flMsg(hole, nbrs, 40)); return; } if (!this.hasChildren()) { this.mvWhy = 'top'; this.promoteInto(hole, nbrs); } return;
        }
        const src = []; const oneRow = this.oneRowRoom(); const srcLive = (k) => this.firstHandLive(k) && !(oneRow && this.darkMate(k));
        { const rc = this.rosterCells(); for (let q = 0; q < C; q++) { const x = this.occGet(ckey(rc[q])); if (x >= 0 && x !== id && srcLive(ckey(rc[q]))) src.push(x); } }
        if (hole.pc === this.coord.pc && hole.r === this.coord.r) { const rm = rowMates(this.coord); for (let q = 0; q < C - 1; q++) { if (ckey(rm[q]) === ckey(hole)) continue; if (!(this.kidful.has(ckey(rm[q])) && this.kidful.get(ckey(rm[q])))) continue; const x = this.occGet(ckey(rm[q])); if (x >= 0 && x !== id && srcLive(ckey(rm[q]))) src.push(x); } }
        if (hole.pc === 0 && this.coord.pc === 0) { const r = this.s1Roster(); for (const e of r) if (e.v !== id && e.k !== ckey(hole) && srcLive(e.k)) src.push(e.v); }
        const l1s1 = hole.pc === 0 && this.coord.pc === 0;
        if (l1s1 && this.occGet(ckey(down(hole))) < 0 && this.hasDownChild(hole)) { const it = this.l1Defer.get(hk); if (it === undefined || this.TICK - it > 3 * K.LEASE_T) this.l1Defer.set(hk, this.TICK | 0); }
        const l1rk = l1s1 ? l1MoverCell(this, hole) : 0;
        if (l1rk && l1rk !== ckey(this.coord)) { const x = this.occGet(l1rk); if (x >= 0 && x !== id && (this.firstHandLive(l1rk) || (1 !== 1 && !this.translost.has(l1rk)))) { this.emit(x, flMsg(hole, nbrs, 1)); } return; }
        if ((!l1s1 && hole.pc === this.coord.pc && hole.r === this.coord.r && hole.i === this.coord.i - 1 && this.occGet(ckey(down(hole))) < 0) || (l1rk && l1rk === ckey(this.coord))) {
          const mysrc = [];
          { const rc = this.rosterCells(); for (let q = 0; q < C; q++) { const x = this.occGet(ckey(rc[q])); if (x >= 0 && x !== id && this.firstHandLive(ckey(rc[q]))) mysrc.push(x); } }
          const tried = this.healTry.has(hk) ? this.healTry.get(hk) : -999;
          if (mysrc.length && (this.TICK | 0) - tried < 90) { const who = mysrc[Math.floor(this.rng() * mysrc.length)]; this.emit(who, flMsg(hole, nbrs, 40)); return; }
          if (!this.hasChildren() || (this.TICK | 0) - tried >= 90) { this.promoteInto(hole, nbrs); return; }
          if (mysrc.length) { const who = mysrc[Math.floor(this.rng() * mysrc.length)]; this.emit(who, flMsg(hole, nbrs, 40)); return; }
        }
        if (!this.hasChildren() && this.coord.pc === 0 && hole.pc === 0 && hole.i === this.coord.i && hole.r < this.coord.r && ((1 === 1 && l1RowEmpty(this, hole)))) {
          let rowRightEmpty = true;
          for (let j = hole.i + 1; j < C; j++) if (this.firstHandLive(ckey(cell(0, hole.r, j)))) { rowRightEmpty = false; break; }
          if (rowRightEmpty) { this.promoteInto(hole, nbrs); return; }
        }
        if (src.length) { const who = src[Math.floor(this.rng() * src.length)]; this.emit(who, flMsg(hole, nbrs, 40)); return; }
        if (!this.hasChildren() && hole.pc === this.coord.pc && hole.r === this.coord.r && hole.i === this.coord.i - 1) this.promoteInto(hole, nbrs);
      } finally { this.rmNamedOwner = false; }
    },

    // L9.3: a headless row has an arbiter.
    // C++: mesh_heal.inc:Seat::tryHeadFill
    tryHeadFill() {
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.coord.i === 0 || this.moving) { return; }
      const id = this.id; const hd = cell(this.coord.pc, this.coord.r, 0); const hk = ckey(hd);
      if (this.occGet(hk) >= 0 || this.softSitting(hk)) { return; }
      const by = this.byeAt.get(hk); const bye = by !== undefined && (this.TICK - by <= K.LEASE_T || this.l13('L13.13'));
      if (!bye && !this.translostConfirmed(hk)) { return; }
      for (let j = 1; j < this.coord.i; j++) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); if (this.occGet(k) >= 0 || this.softSitting(k)) { return; } }
      const dk = ckey(down(hd));
      if (this.occGet(dk) >= 0) { return; }
      let since = this.TICK; if (bye) since = by; else { const tl = this.translost.get(hk); if (tl !== undefined) since = tl; }   // L9.3: a head gone by a confirmed loss left when the loss was registered
      if (this.l1KidHeals(hd)) {
        const u = this.u2Rows.get(dk * 2); if (u !== undefined && u.heir >= 0 && u.at >= since) { return; }
        if (this.TICK - since < K.L9_KID_WAIT) { return; }
      }
      {
        const oc0 = this.u2Id >= 0 ? FREE.ownerCoordOf(hd) : null;
        if (this.u2Id >= 0 && oc0 && this.TICK - since < K.L9_ACK_WAIT) {
          const ok0 = ckey(oc0); const told = this.byeAt.has(ok0) || (this.ownDeadCk === ok0 && this.ownDeadAt >= since) || this.ownVouchAt > since;
          if (!told) { if (this.u2BeatAt < since) this.u2BeatAt = -1000; { return; } }
        }
      }
      { const t = this.healTry.get(hk); if (t !== undefined && this.TICK - t < K.L9_RETRY) { return; } }
      if (this.l13('L13.7')) { const hc = this.l13HeirCallAt.get(hk); if (hc !== undefined && this.TICK - hc <= K.LEASE_T) { return; } }
      if (this.l13('L13.4')) { const hh = this.l13HeldAt.get(hk); if (hh !== undefined && this.TICK - hh <= 32) { return; } }
      if (this.l13('L13.37') && this.l13OwnerPending(hk, -1)) { return; }
      let who = -1, last = -1;
      for (let j = C - 1; j >= this.coord.i; j--) {
        const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c);
        if (j === this.coord.i) { if (!this.hasChildren()) who = id; if (last < 0) last = id; break; }
        const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k)) continue;
        if (this.l13('L13.17') && !this.firstHandLive(k) && (this.f.fabricLinkState(id, x) === LS_CLOSED || this.f.fabricDialFails(id, x) >= 1)) continue;
        if (last < 0) last = x; if (!this.hasDownChild(c)) { who = x; break; }
      }
      if (who < 0) who = last;
      const nbrs = []; const ol = ownedLinks(hd); const n = ol.length; const hoc = FREE.ownerCoordOf(hd); const hasHoc = !!hoc;
      for (let q = 0; q < n; q++) { if (hasHoc && ckey(ol[q]) === ckey(hoc)) continue; const x = this.occGet(ckey(ol[q])); if (x >= 0 && x !== who) nbrs.push({ k: ckey(ol[q]), v: x }); }
      {
        const oc = FREE.ownerCoordOf(hd);
        if (oc) {
          const ok = ckey(oc); const oid = this.occGet(ok); const ob = this.byeAt.get(ok);
          const dead = (ob !== undefined && this.TICK - ob <= K.LEASE_T) || (this.ownDeadCk === ok && this.TICK - this.ownDeadAt <= K.LEASE_T);
          if (dead) {
            nbrs.push({ k: ok, v: -1 });
            if (this.bkId >= 0 && this.bkId !== who && this.bkCk !== ok && unck(this.bkCk).pc === oc.pc && unck(this.bkCk).r === oc.r) { let has = false; for (const x of nbrs) if (x.k === this.bkCk) has = true; if (!has) nbrs.push({ k: this.bkCk, v: this.bkId }); }
          } else if (oid >= 0 && oid !== who) { nbrs.push({ k: ok, v: oid }); }
          else if (oid < 0 && this.vouchOCk === ok && this.vouchOwner >= 0 && this.vouchOwner !== who && this.TICK - this.ownVouchAt <= K.LEASE_T) nbrs.push({ k: ok, v: this.vouchOwner });
        }
      }
      if (!this.rmName(hd, who, nbrs)) { if (this.rmAskDue(hk)) this.rmAsk(hd); { return; } }
      this.healTry.set(hk, this.TICK | 0); this.healAt = this.TICK | 0; this.lastChurn = this.TICK | 0;
      this.trace('HEADFILL', id, hd, 'filler=%d since=%lld', who, this.TICK - since);
      if (who === id) { const nb = kvs(nbrs); this.findLeaf(hd, nb, 0); { return; } }
      if (who >= 0) { const m = newMsg('FINDLEAF'); m.hole = cc(hd); m.nbrs = kvs(nbrs); m.ttl = 0; this.emit(who, m); }
    },

    // L9.12.14 A GAP HOLE WHOSE SCOOCH HAS NOT COME IS THE PULL'S, L9.12.15 THE PULL FIRES ON THE GOODBYE (C++ mesh_heal.inc, the law text
    // there; noMover in homePull, goodbyeHeal in live.js).
    // L9.21: a home cell a mover left is its row head's to pull a leaf into, once the returner's window has passed.
    // C++: mesh_heal.inc:Seat::l921Vac
    l921Vac(k) { return l1VacNote(this, k) && !this.l3109Wait(k); },
    // C++: mesh.cpp:Seat::rcHandHeld   [L3.10.10: a cell I handed back to its returner is held from my own pull until its claim can have landed]
    rcHandHeld(k) { const h = this.rcHandAt.get(k); if (h === undefined) return false; if (this.TICK - h > K.RC_WAIT + 2 * K.RC_LAND) { this.rcHandAt.delete(k); return false; } return true; },

    // L9.12.16: a Section-1 seat keeps the signed goodbye of a home seat (its own or relayed), one per cell, for the echo test and
    // for a seat that sits after it.
    // C++: mesh_heal.inc:Seat::l91216Keep
    l91216Keep(m) {
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || ckPc(m.ck) !== 0 || !m.sig || m.sigL < 0 || m.mvd || !m.bye || m.rel) return;
      if (!this.l91216W.has(m.ck) && this.l91216W.size >= C * C) { let ok, ol, first = true; for (const [k, v] of this.l91216W) if (first || v.sigL < ol) { ok = k; ol = v.sigL; first = false; } this.l91216W.delete(ok); }   // the oldest signing goes (the first such, C++ begin() order)
      const h = msg.clone(m); h.from = -1; this.l91216W.set(m.ck, h);
    },
    // The goodbye I hold for the seat my view still names at k, signed within a minute, and no first-hand word from the cell since.
    // C++: mesh_heal.inc:Seat::l91216Gone
    l91216Gone(k) {
      const w = this.l91216W.get(k); if (w === undefined) return false; const x = this.occGet(k); if (x < 0 || x !== w.id || this.TICK - w.sigL > K.BYE_SIG_LIVE) return false;
      if (w.sigL < this.seatedAt && this.TICK - this.seatedAt < K.L9_PULL + 2) return false;   /* L9.12.16.1: a goodbye signed before I sat waits one beat of my own hearing (the cell may have been taken since) */
      const lv = this.live.get(k); return !(lv !== undefined && lv > w.sigL);   // (a first-hand word from the cell newer than the signing voids it: a returner)
    },
    // L9.12.21 / L9.12.8.2: a kidful seat whose walk came back to me empty (its forward is its word) is not dealt again for two pull beats.
    // C++: mesh.cpp:Seat::l9SpentNow
    l9SpentNow(x) { const e = this.l9Spent.get(x); return e !== undefined && this.TICK - e <= K.L9_PULL * 2; },
    // L9.12.21: a seat my view names in Section 1 (a named child head that already went home).
    // C++: mesh.cpp:Seat::l9HomeSeen
    l9HomeSeen(y) { if (y < 0) return false; for (let q = 0; q < C * C; q++) if (this.occGet(ckey(cell(0, Math.floor(q / C), q % C))) === y) return true; return false; },
    // L9.12.24: a deep seat that saw its row go home (a home pull order reached it, or a neighbour's MOVED into Section 1) drains: it
    // probes at beat pace for two claim windows, starting half a pull beat after the first word (the run's first).
    // C++: mesh.cpp:Seat::l9DrainNote
    l9DrainNote() { if (this.TICK - this.l9DrainAt > K.L9_DRAIN) this.l9DrainFirst = this.TICK | 0; this.l9DrainAt = this.TICK | 0; },
    // C++: mesh.cpp:Seat::l9Drain
    l9Drain() { return this.hasCoord && this.state === 3 && this.coord.pc !== 0 && this.TICK - this.l9DrainAt <= K.L9_DRAIN && this.TICK - this.l9DrainFirst >= Math.trunc(K.L9_PULL / 2); },
    // A seat newly paired on my rook hears the goodbyes I hold for its rook (once per seat at that cell).
    // C++: mesh_heal.inc:Seat::l91216Tell
    l91216Tell() {
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.l91216W.size === 0) return;
      const id = this.id, TICK = this.TICK; const ol = ownedLinks(this.coord);
      for (let q = 0; q < ol.length; q++) {
        if (ol[q].pc !== 0) continue; const ck = ckey(ol[q]); const x = this.occGet(ck); if (x < 0 || x === id || !this.firstHandLive(ck)) continue;
        const pa = this.pairAt.get(ck); if (pa === undefined || TICK - pa > K.L9_PULL * 2) continue;
        const t = this.l91216Told.get(ck); if (t !== undefined && t === x) continue; if (t === undefined && this.l91216Told.size >= 2 * C) eraseFirst(this.l91216Told); this.l91216Told.set(ck, x);
        const c = ol[q];
        for (const [ek, ev] of this.l91216W) {
          const wc = unck(ek); if (ek === ck || wc.pc !== 0 || !(wc.r === c.r || wc.i === c.i) || TICK - ev.sigL > K.BYE_SIG_LIVE || ev.id === x) continue; const o = this.occGet(ek); if (o >= 0 && o !== ev.id) continue;
          const f = newMsg('LEAVE'); f.ck = ek; f.id = ev.id; f.tn = ev.tn; f.rl = true; f.bye = true; f.sig = ev.sig; f.sigAt = ev.sigAt; f.sigL = ev.sigL; f.child = ev.child; f.kids = ev.kids; this.emit(x, f); this.trace('L9.12.16-TELL', id, wc, 'to=%d x=%d', x, ev.id);
        }
      }
    },

    // L9.12: a home hole pulls a deep leaf.
    // C++: mesh_heal.inc:Seat::homePull
    homePull() {
      let acting = false;   /* L9.12.18: A HOME ROW WHOSE HEAD SAID GOODBYE IS PULLED BY ITS LEADING MATE (it holds the head's goodbye and hears nobody left of it): its row's cells j>=1, never the head cell or the next row */
      if (this.hasCoord && this.state === 3 && this.coord.pc === 0 && this.coord.i !== 0 && !this.moving) { const k0 = ckey(cell(0, this.coord.r, 0)); const b0 = this.byeAt.get(k0);
        acting = (b0 !== undefined && this.TICK - b0 <= K.BYE_SIG_LIVE) || this.l91216Gone(k0);
        for (let j = 0; j < this.coord.i && acting; j++) { const k = ckey(cell(0, this.coord.r, j)); if (!(this.occGet(k) < 0 || this.l91216Gone(k) || (this.ownedLinkCell(k) && l9Echo(this, k) && !this.l920Deaf(k)))) acting = false; } }
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || (this.coord.i !== 0 && !acting) || this.moving) return;
      const id = this.id;
      this.l920Note();
      const nhGone = (nk) => l9Echo(this, nk);   // L9.12.12: no head I heard for two pull beats since I sat
      let l921 = false;   // L9.21: the small-room band and the hold stand, but for the cells a mover left
      const front = l9RoomAllHome(this) && !l922Busy(this);   // L9.22: no deep seat in my view: Section 1's last seat is the leaf
      const held9 = !front && !l9PullSmall(this);   // L9.12.11: under the hold (not L5's band) a hole no scooch fills is the pull's
      const gone9 = (c) => { const k = ckey(c); return this.occGet(k) < 0 || (this.ownedLinkCell(k) && l9Echo(this, k) && !this.l920Deaf(k)); };   // free in my view, or an echo on my rook (L9.12's two-beat test)
      const noMover = (c) => { if (!held9 || c.pc !== 0 || c.r !== this.coord.r || !gone9(c) || this.hasDownChild(c)) return false; { const k = ckey(c); if (this.occGet(k) >= 0) { const lv = this.live.get(k); if (lv === undefined || lv < this.seatedAt) return true; } const b = this.byeAt.get(k); if (b !== undefined && this.TICK - b >= K.L9_PULL * 2 && this.TICK - this.seatedAt >= K.L9_PULL * 2) return true; }   /* L9.12.14: a gap hole whose goodbye I hold two pull beats (my view that old too), or an echo I never heard since I sat, is the pull's: its scooch has not come */ for (let j = c.i + 1; j < C; j++) if (!gone9(cell(0, c.r, j))) return false; return true; };   // L9.12.11: no seat right of it in my row and no child row: the scooch never comes, the pull is its one mover
      if (!front && (l9PullSmall(this) || (!this.l13('L13.7') && l9PullHold(this)))) {
        let any = false; for (let j = 1; j < C; j++) if (this.l921Vac(ckey(cell(0, this.coord.r, j))) || noMover(cell(0, this.coord.r, j))) any = true; const nr = (this.coord.r + 1) % C; const nk0 = ckey(cell(0, nr, 0)); if (this.l921Vac(nk0)) any = true;
        if (nhGone(nk0)) for (let j = 1; j < C; j++) if (this.l921Vac(ckey(cell(0, nr, j)))) any = true;
        if (!any) return; l921 = true;
      }
      if (this.TICK - this.l9PullAt < K.L9_PULL) return;
      const ks = []; { let mine = this.hasChildren() && this.occGet(ckey(down(this.coord))) >= 0 && this.firstHandLive(ckey(down(this.coord)));
        if (!mine) { const rc = this.rosterCells(); for (let j = 1; j < C && !mine; j++) { const x = this.occGet(ckey(rc[j])); if (x < 0 || x === id) continue; const ci = this.callBook.in.get(x); if (ci !== undefined && this.TICK - ci[1] <= K.CONFIRM_TTL) mine = true; } }   /* L9.12.17: a headless child row whose mates call me is mine to deal */
        if (mine) ks.push(id); }
      for (let pass = 0; pass < 2; pass++) for (let q = 0; q < C * C; q++) {
        const cc_ = cell(0, Math.floor(q / C), q % C); const k = ckey(cc_); if (k === ckey(this.coord)) continue; const x = this.occGet(k); if (x < 0) continue; const ch = this.childOf.get(k); const kf = this.kidful.get(k);
        const fh = kf !== undefined && kf && this.firstHandLive(k), syn = ch !== undefined && ch >= 0 && !(kf !== undefined && !kf && this.firstHandLive(k));   // L9.12.6: the seat's own word that it holds no row (its phone, first-hand) beats the home sync's heir table
        if (pass === 0 && fh && this.l9SpentNow(x)) continue; if (pass === 1 && syn && !fh && this.l9HomeSeen(ch)) continue;   /* L9.12.21: the pull asks only subtrees still named below (a spent kidful seat waits two pull beats; a named child head already home is no subtree) */
        if (pass === 0 ? fh : (syn && !fh)) ks.push(x);
      }
      if (ks.length === 0 && !front) return;
      this.l9PullAt = this.TICK | 0; let cellIx = 0; let dealIx = 0; let frontDone = false; let frontHole = -1; if (front) for (let q = 0; q < C * C && frontHole < 0; q++) { const fk = ckey(cell(0, Math.floor(q / C), q % C)); if (!l922Seat(this, fk)) frontHole = q; }   // L9.22: Section 1 fills in row-major order
      const pull = (c) => {
        const k = ckey(c); if (l921 && !this.l921Vac(k) && !(c.r === this.coord.r && noMover(c))) return; if (front && (frontDone || c.r * C + c.i !== frontHole || l922Scooch(this, c))) return; let echo = this.occGet(k) >= 0 && this.occGet(k) !== id && this.TICK - this.seatedAt >= 2 * K.L9_PULL && !(this.live.has(k) && this.TICK - this.live.get(k) <= 2 * K.L9_PULL);
        if (echo && !this.ownedLinkCell(k)) echo = false;
        if (!echo && this.occGet(k) >= 0 && this.occGet(k) !== id && l91216Echo(this, k)) echo = true;   // L9.12.16: the signed goodbye is my proof off my rook too (a stand-in for a headless row)
        if (echo && this.l920Deaf(k)) echo = false;
        if ((this.occGet(k) >= 0 && !echo && !front) || this.softSitting(k) || this.sitting.has(k)) this.l9PullRun.delete(k);   /* L8.44.1: the run ends when the cell is held */
        if ((this.occGet(k) >= 0 && !echo && !front) || this.softSitting(k) || this.sitting.has(k) || this.occGet(ckey(down(c))) >= 0 || (this.hasDownChild(c) && !l1HeirFailed(this, c))) return;
        if (this.rcHandHeld(k)) { this.trace('L3.10.10-HANDED', id, c, 'wait=%lld', K.RC_WAIT + 2 * K.RC_LAND); return; }   // L3.10.10: I handed this cell back to its returner: it takes it RC_WAIT after my answer lands and its claim lands a delivery later; a seat I pull in meanwhile is a second holder I made myself
        const p = this.l9PullCell.get(k); if (p !== undefined && this.TICK - p < ((roomTerm(this, 1) || l921) ? K.L9_PULL + K.CONFIRM_TTL : K.L9_PULL)) return;
        let n = 0, x = -1;
        if (front) { const lr = l922LastRow(this); if (lr <= c.r) return; x = (lr === this.coord.r) ? id : this.occGet(ckey(cell(0, lr, 0))); if (x < 0) return; }   // L9.22: the head of Section 1's last row picks its trailing seat
        else { const pn = ins(this.l9PullN, k, () => 0); this.l9PullN.set(k, (pn + 1) >>> 0); n = pn | 0; x = id; if (ks.length > 0) x = ks[(n + dealIx++) % ks.length]; }   /* L9.12.20: hop 0 deals the beat's holes across the kidful seats it knows, hole j to ks[(j+n)%|ks|]: every subtree is asked at once */   // L9.12.8: I am hop 0 of the hole's walk
        const nb = []; const ol = ownedLinks(c); const nl = ol.length; for (let q = 0; q < nl; q++) { const y = (ckey(ol[q]) === ckey(this.coord)) ? id : this.occGet(ckey(ol[q])); if (y >= 0) nb.push({ k: ckey(ol[q]), v: y }); }
        if (!this.rmName(c, -1, nb)) return;
        if (!this.l9PullRun.has(k)) this.l9PullRun.set(k, this.TICK | 0);   /* L8.44.1: the run's first ask */
        this.l9PullCell.set(k, this.TICK | 0); if (front) frontDone = true; this.trace('HOME-PULL', id, c, 'via=%d n=%d', x, n);
        if (!front && !l921 && l9124Below(this)) this.trace('L9.12.4-PULL', id, c, 'via=%d fold=%d', x, this.rootDec.n);   // L9.12.4: a pull the old band (fold <= C*C+1) stood down
        if (x === id) { this.findLeaf(c, nb, (C - 1), 12); } else { this.emit(x, this.massMsg(flMsg(c, nb, (C - 1), 12))); }   // L9.12.8.1: a pull walk lives one beat (C-1 hops)
      };
      for (let j = 1; j < C; j++) pull(cell(0, this.coord.r, j));
      if (acting) { this.trace('L9.12.18-ACTING', id, this.coord, ''); return; }
      const nh = cell(0, (this.coord.r + 1) % C, 0); const nk = ckey(nh);
      const nhEmpty = nhGone(nk);
      pull(nh);
      if (nhEmpty) for (let j = 1; j < C; j++) pull(cell(0, nh.r, j));
      if (front && nhEmpty) for (let t = 2; t < C; t++) { const hc = cell(0, (this.coord.r + t) % C, 0); const gone = nhGone(ckey(hc)); pull(hc); if (!gone) break; for (let j = 1; j < C; j++) pull(cell(0, hc.r, j)); }   // L9.22: the rows after it with no head I hear, up to the next head I hear
    },

    // L9.12.13 THE CONTEST LOSER ASKS THE HEAD THAT JUDGED IT (C++ mesh_heal.inc, the law text there). The head of a home cell: its row
    // head, or for a head cell the head of the row before (its puller).
    // C++: mesh_heal.inc:Seat::l91213HeadOf
    l91213HeadOf(c) { if (c.pc !== 0) return -1; return c.i !== 0 ? this.occGet(ckey(cell(0, c.r, 0))) : this.occGet(ckey(cell(0, (c.r + C - 1) % C, 0))); },
    // My L5.1 probe, with my FIND nonce (L41.1), straight to my judge over the contest pc; again once a beat while the loss is fresh.
    // C++: mesh_heal.inc:Seat::l91213Ask
    l91213Ask(to, again) {
      if (this.l91213Pc.size >= 8) eraseFirst(this.l91213Pc); this.l91213Pc.set(to, this.TICK | 0);
      const m = newMsg('FIND'); m.nc = this.id; m.tag = 1; m.coord = cc(this.coord); m.ttl = K.COMPACT_TTL; this.gaFindSent(to, m); this.emit(to, m);
      if (!again) { this.l91213To = to; this.l91213Until = (this.TICK | 0) + K.L91213_WIN; } this.l91213Last = this.TICK | 0; this.trace('L9.12.13-ASK', this.id, this.coord, 'to=%d again=%d', to, again ? 1 : 0);
    },
    // The head seats a loser it judged in the first free home cell of its view (its own row first, then the rows in ring order),
    // whatever the fold and past its own pull lock-out: the admit is that cell's pull. None free now: the loser asks again next beat.
    // C++: mesh_heal.inc:Seat::l91213Seat
    l91213Seat(mm) {
      const TICK = this.TICK;
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.coord.i !== 0 || mm.nc < 0 || mm.nc === this.id || mm.from !== mm.nc || mm.nat === E.NAT_TURN || (mm.tag === 1 && mm.coord.pc === 0)) return false;   // (only the loser's own ask, not a copy another head passed on after the loser sat elsewhere; L5.1.1: never a TURN seat)
      const lo = this.l91213Lost.get(mm.nc); if (lo === undefined || TICK - lo > K.L91213_WIN) return false;
      for (let pass = 0; pass < 2; pass++) for (let t = 0; t < C; t++) for (let j = (t === 0 ? 1 : 0); j < C; j++) { const c = cell(0, (this.coord.r + t) % C, j), k = ckey(c);
        const echo = this.occGet(k) >= 0 && this.occGet(k) !== this.id && this.ownedLinkCell(k) && l9Echo(this, k) && !this.l920Deaf(k);   // L9.12.12's echo test
        const pc9 = this.l9PullCell.get(k); const pulling = pc9 !== undefined && TICK - pc9 < K.L9_PULL + K.CONFIRM_TTL;
        if (!this.ownedLinkCell(k)) continue;   /* L9.12.13.3: the judge seats a loser only in a cell it admits first-hand (its own rook) */
        if (pass === 0 && pulling) continue;   /* L9.12.13.1: cells no pull of mine fills first */
        if ((this.occGet(k) >= 0 && !echo) || this.sitting.has(k) || this.softSitting(k) || ((this.occGet(ckey(down(c))) >= 0 || this.hasDownChild(c)) && !pulling) || this.rcHandHeld(k) || this.l3109Wait(k)) continue;
        this.l9PullCell.set(k, TICK | 0); this.trace('L9.12.13-SEAT', this.id, c, 'nc=%d probe=%d', mm.nc, mm.tag === 1 ? 1 : 0); this.w.ADMIT_SITE = 'l9.12.13'; this.admit(c, mm); return true; }
      return false;
    },

    // L16.7: a cell whose holder I hear now is no hole.
    // C++: mesh_heal.inc:Seat::l167HolderHeard
    l167HolderHeard(hole) {
      const k = ckey(hole);
      if (this.u2Id >= 0 && this.u2Id !== this.id && this.u2Ck === k && this.f.fabricLinkState(this.id, this.u2Id) === LS_OPEN && this.TICK - this.u2AckAt <= 2 * 8 + K.EARLY_HOLD) return true;
      if (this.u3Id >= 0 && this.u3Id !== this.id && this.u3Ck === k && this.f.fabricLinkState(this.id, this.u3Id) === LS_OPEN && this.TICK - this.u3AckAt <= 2 * 8 + K.EARLY_HOLD) return true;
      const x = this.occGet(k); return x >= 0 && x !== this.id && this.holdsCell(k, K.HELD_BEATS);
    },

    // C++: mesh_heal.inc:Seat::findLeaf
    findLeaf(hole, nbrs, ttl, tag = 0, hop = -1) {
      const id = this.id;
      if (this.l13SplitHole(ckey(hole))) { this.trace('L13.41-NOHEAL', id, hole, 'tag=%d ttl=%d', tag, ttl); return; }
      if (!this.hasCoord) return;
      if (tag === 12 && this.f.fabricDoors() && this.l167HolderHeard(hole)) { this.trace('PULL-HELD', id, hole, 'holder heard'); return; }
      this.mvWhy = tag === 12 ? 'pull' : 'leaf';
      // (C++ RmVT guard: leaving this function clears the rook-leaf mark; the FlEnd guard is debug only)
      try {
        if (tag === 11) { const sf = this.rmStrictFail.get(ckey(hole)); if (sf !== undefined && this.TICK - sf <= K.LEASE_T) return; this.rmVTag = 11; this.rmStrictNext = true; tag = 0; }
        const asg = (x) => { this.l9Asg.set(x, this.TICK | 0); if (this.l9Asg.size > 32) eraseFirst(this.l9Asg); };   // l9Asg[x]=TICK; if(size>32) erase(begin)
        if (tag === 12 && this.l13('L13.7') && hole.pc !== 0) {
          if (this.moving) return;
          if (hole.pc === this.coord.pc && hole.r === this.coord.r) {
            const dk = ckey(down(this.coord)); const ch = this.occGet(dk);
            if (ch >= 0 && ch !== id && this.firstHandLive(dk) && !this.translost.has(dk)) { const m = this.massMsg(flMsg(hole, nbrs, 0, 12)); this.emit(ch, m); return; }
            const rc = this.rosterCells();
            for (let j = C - 1; j >= 1; j--) {
              const k = ckey(rc[j]); const x = this.occGet(k);
              if (x >= 0 && x !== id && !this.translost.has(k) && !this.l13Fresh(k)) {
                const a = this.l9Asg.get(x); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue;
                asg(x); this.f.fabricDialJoin(id, x); this.emit(x, this.massMsg(flMsg(hole, nbrs, 0, 12))); return;
              }
            }
            return;
          }
          if (this.coord.i === 0) {
            let pick = -1;
            for (let j = C - 1; j >= 1 && pick < 0; j--) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k) || this.hasDownChild(c) || this.l13Fresh(k)) continue; const a = this.l9Asg.get(x); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue; pick = x; }
            if (pick >= 0) { asg(pick); this.emit(pick, this.massMsg(flMsg(hole, nbrs, 0, 12))); return; }
            for (let j = C - 1; j >= 1; j--) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k) || !this.hasDownChild(c)) continue; const a = this.l9Asg.get(x); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue; asg(x); this.emit(x, this.massMsg(flMsg(hole, nbrs, 0, 12))); return; }
            let mates = false; for (let j = 1; j < C; j++) { const x = this.occGet(ckey(cell(this.coord.pc, this.coord.r, j))); if (x >= 0 && x !== id) mates = true; }
            if (mates || this.hasChildren()) return;
          }
          if (this.hasChildren()) {
            const dk = ckey(down(this.coord)); const ch = this.occGet(dk);
            if (ch >= 0 && ch !== id && this.firstHandLive(dk) && !this.translost.has(dk)) { this.emit(ch, this.massMsg(flMsg(hole, nbrs, 0, 12))); return; }
            const rc = this.rosterCells();
            for (let j = C - 1; j >= 1; j--) {
              const k = ckey(rc[j]); const x = this.occGet(k);
              if (x >= 0 && x !== id && !this.translost.has(k) && !this.l13Fresh(k)) {
                const a = this.l9Asg.get(x); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue;
                asg(x); this.f.fabricDialJoin(id, x); this.emit(x, this.massMsg(flMsg(hole, nbrs, 0, 12))); return;
              }
            }
            return;
          }
          if (this.l13Fresh(ckey(this.coord))) return;
          this.promoteInto(hole, nbrs); return;
        }
        if (tag === 12 && hole.pc === 0) {
          if (this.coord.pc === 0) {
            const dk = ckey(down(this.coord)); const ch = this.occGet(dk);
            if (hop >= 0 && hop !== id && ttl < (C - 1) && this.l9HomeSeen(hop)) { if (this.l9Spent.size >= 16 && !this.l9Spent.has(hop)) eraseFirst(this.l9Spent); this.l9Spent.set(hop, this.TICK | 0); }   /* L9.12.8.2: a forwarded walk is its sender's word (its subtree gave nothing) */
            const a = this.l9Asg.get(ch); const hk7 = ckey(hole); const r7 = this.l9AsgHk.get(hk7); const reask = ch >= 0 && r7 !== undefined && r7[0] === ch && this.TICK - r7[1] <= K.CONFIRM_TTL;   // L9.12.7: a hole asked of this child head again is a re-ask (the first leaf went astray), not one more leaf
            const spent = a !== undefined && this.TICK - a <= K.L9_PULL + 2 && ins(this.l9AsgN, ch, () => 0) >= C && !reask;   // L9.12.9.1: the per-seat deal note holds L9_PULL+2
            if (ch >= 0 && ch !== id && this.firstHandLive(dk) && !this.translost.has(dk) && !spent) {
              if (a === undefined || this.TICK - a > K.L9_PULL + 2) this.l9AsgN.set(ch, 0);
              this.l9Asg.set(ch, this.TICK | 0); if (!reask) this.l9AsgN.set(ch, ins(this.l9AsgN, ch, () => 0) + 1); if (!this.l9AsgHk.has(hk7) && this.l9AsgHk.size >= 4 * C) eraseFirst(this.l9AsgHk); this.l9AsgHk.set(hk7, [ch, this.TICK | 0]);
              this.emit(ch, this.massMsg(flMsg(hole, nbrs, 0, 12))); return;
            }
            if (!(ch >= 0 && ch !== id && this.firstHandLive(dk)) && !(r7 !== undefined && this.TICK - r7[1] <= K.CONFIRM_TTL)) {   /* L9.12.17: A HEADLESS CHILD ROW IS DEALT BY ITS OWNER, over the call its mates opened (trailing first, one hole per mate, one mate per hole per claim window) */
              const rc = this.rosterCells();
              for (let j = C - 1; j >= 1; j--) {
                const k = ckey(rc[j]); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k) || this.l13Fresh(k)) continue;
                const ci = this.callBook.in.get(x); if (ci === undefined || this.TICK - ci[1] > K.CONFIRM_TTL) continue; const a1 = this.l9Asg.get(x); if (a1 !== undefined && this.TICK - a1 <= K.L9_PULL + 2) continue;
                asg(x); if (!this.l9AsgHk.has(hk7) && this.l9AsgHk.size >= 4 * C) eraseFirst(this.l9AsgHk); this.l9AsgHk.set(hk7, [x, this.TICK | 0]);
                this.emit(x, this.massMsg(flMsg(hole, nbrs, 0, 12))); this.trace('L9.12.17-MATE', id, hole, 'to=%d j=%d', x, j); return;
              }
            }
            if (this.coord.i === 0 && this.TICK - this.l91219DealAt >= K.L9_PULL && !(r7 !== undefined && this.TICK - r7[1] <= K.CONFIRM_TTL)) {   /* L9.12.19.1: A PULL WALK MEETS A WAITING PROBE: a walk this head cannot deal to a child row goes to a deep prober waiting here (one per beat, one hole per prober per claim window) */
              let lw = -1;
              for (const [wx, wat] of this.l91213Wait) {
                if (this.TICK - wat > K.L9_PULL + 2) continue; let home = false; for (let q = 0; q < C * C; q++) { const hk9 = ckey(cell(0, Math.floor(q / C), q % C)); if (this.occGet(hk9) === wx) home = true; } if (home) continue;
                const a3 = this.l9Asg.get(wx); if (a3 !== undefined && this.TICK - a3 <= K.L9_PULL + 2) continue; lw = wx; break;
              }
              if (lw >= 0) {
                this.l91219DealAt = this.TICK | 0; asg(lw); if (!this.l9AsgHk.has(hk7) && this.l9AsgHk.size >= 4 * C) eraseFirst(this.l9AsgHk); this.l9AsgHk.set(hk7, [lw, this.TICK | 0]);
                if (this.l91213Pc.size >= 8) eraseFirst(this.l91213Pc); this.l91213Pc.set(lw, this.TICK | 0); this.emit(lw, this.massMsg(flMsg(hole, nbrs, 0, 12))); this.trace('L9.12.19.1-DEAL', id, hole, 'to=%d', lw); return;
              }
            }
            if (r7 !== undefined && this.TICK - r7[1] <= K.CONFIRM_TTL) return;   /* L9.12.21 (c): a hole I dealt within the claim window is that seat's: its walk ends here (L9.12.9 at a home seat) */
            if (ttl > 0) {   // L9.12.8: THE PULL WALKS THE HOLE'S RING ON FIRST-HAND WORDS
              const fwd = (x) => { const fk = l9FwdKey(ckey(hole), x); const f = this.l9Fwd.get(fk); if (f !== undefined && this.TICK - f <= K.CONFIRM_TTL) return false; this.l9Fwd.set(fk, this.TICK | 0); this.emit(x, this.massMsg(flMsg(hole, nbrs, ttl - 1, 12))); return true; };
              {   /* L9.12.8.2: THE WALK GOES ON TO THE NEXT SUBTREE THE HOP ITSELF NAMES: the next home seat after mine my view holds kidful (a named child head not seen in Section 1 first, then a first-hand kidful seat with no head named), never the sender or a spent seat */
                const me9 = this.coord.r * C + this.coord.i;
                for (let pass9 = 0; pass9 < 2; pass9++) for (let t9 = 1; t9 < C * C; t9++) {
                  const q9 = (me9 + t9) % (C * C); const cc9 = cell(0, Math.floor(q9 / C), q9 % C); const k9 = ckey(cc9); if (k9 === ckey(hole)) continue; const x9 = this.occGet(k9); if (x9 < 0 || x9 === id || x9 === hop || this.l9SpentNow(x9)) continue;
                  const ch9 = this.childOf.get(k9); const kf9 = this.kidful.get(k9); const fh9 = kf9 !== undefined && kf9 && this.firstHandLive(k9); const no9 = kf9 !== undefined && !kf9 && this.firstHandLive(k9); const hd9 = ch9 !== undefined && ch9 >= 0 && !this.l9HomeSeen(ch9);
                  if (pass9 === 0 ? !(hd9 && !no9) : !(fh9 && !hd9)) continue; if (fwd(x9)) { this.trace('L9.12.8.2-ON', id, hole, 'to=%d pass=%d ttl=%d', x9, pass9, ttl - 1); return; }
                }
              }
              if (this.coord.i !== 0) { if (!l922Ok(this, hole)) { const hk0 = ckey(cell(0, this.coord.r, 0)); const h = this.occGet(hk0); if (h >= 0 && h !== id && this.firstHandLive(hk0)) fwd(h); return; } }   // a mate with no live child row hands it to its row head
              else {
                for (let j = 1; j < C; j++) { const k = ckey(cell(0, this.coord.r, j)); const x = this.occGet(k); const kf = this.kidful.get(k); if (k !== ckey(hole) && x >= 0 && x !== id && kf !== undefined && kf && this.firstHandLive(k) && !this.l9SpentNow(x) && fwd(x)) return; }   // a mate of my row whose own phone says it holds a row (L9.12.21: not a spent one)
                for (let t = 1; t < C; t++) { const r = (this.coord.r + t) % C; if (r === hole.r) continue; const hk = ckey(cell(0, r, 0)); const h = this.occGet(hk); if (h >= 0 && h !== id && this.firstHandLive(hk) && fwd(h)) return; }   // then the next row head I hear, in ring order from the hole's row
              }
            }
            if (l922Ok(this, hole) && !this.chanless(ckey(hole)) && !this.heldRightNow(ckey(hole))) {   // L9.22: a room with no deep leaf: Section 1's last row gives its trailing seat
              if (this.coord.i === 0) {
                const lr = l922LastRow(this);
                if (lr > this.coord.r) { const h = this.occGet(ckey(cell(0, lr, 0))); if (h >= 0 && h !== id && ttl > 0) this.emit(h, this.massMsg(flMsg(hole, nbrs, ttl - 1, 12))); return; }   // a later row: its head
                const t = l922Trail(this);
                if (t > 0) { if (this.coord.r * C + t <= hole.r * C + hole.i) return; const x = this.occGet(ckey(cell(0, this.coord.r, t))); if (x >= 0 && x !== id && ttl > 0) this.emit(x, this.massMsg(flMsg(hole, nbrs, ttl - 1, 12))); return; }   // my row's trailing seat
              } else if (l922Trail(this) !== this.coord.i) return;   // only my row's trailing seat moves
              this.trace('L9.22-FRONT', id, hole, 'from=%s', FREE.coordStr(this.coord)); this.mvWhy = 'front'; this.doMove(hole, -1, nbrs);
            }
            return;
          }
          if (this.moving) return;
          if (this.coord.i === 0) {
            const dk9 = ckey(hole); { const d = this.l9AsgHk.get(dk9); if (d !== undefined && this.TICK - d[1] <= K.CONFIRM_TTL) return; }   // L9.12.9: THE DEEP HEAD DEALS A HOLE ONCE
            const deal = (x) => { if (!this.l9AsgHk.has(dk9) && this.l9AsgHk.size >= 4 * C) eraseFirst(this.l9AsgHk); this.l9AsgHk.set(dk9, [x, this.TICK | 0]); };
            let pick = -1;
            for (let j = C - 1; j >= 1 && pick < 0; j--) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k) || this.hasDownChild(c) || l9Echo(this, k)) continue; const a = this.l9Asg.get(x); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue; pick = x; }
            if (pick >= 0) { asg(pick); deal(pick); this.emit(pick, this.massMsg(flMsg(hole, nbrs, 0, 12))); return; }
            let mates = false; for (let j = 1; j < C; j++) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); const x = this.occGet(k); if (x >= 0 && x !== id && !l9Echo(this, k)) mates = true; }   // L9.12.5: a mate silent two pull beats (L9.12's echo test) is no mate of mine: a mover whose goodbye never reached me
            if (this.l13('L13.7') && !this.hasChildren()) {
              for (let j = C - 1; j >= 1; j--) {
                const c = cell(this.coord.pc, this.coord.r, j); const dk = ckey(down(c)); const ch = this.occGet(dk); if (ch < 0 || ch === id || !this.firstHandLive(dk)) continue;
                const a = this.l9Asg.get(ch); if (a !== undefined && this.TICK - a <= K.L9_PULL + 2) continue;
                this.l9Asg.set(ch, this.TICK | 0); const m = this.massMsg(flMsg(hole, nbrs, 0, 12)); this.f.fabricDialJoin(id, ch); this.emit(ch, m); return;
              }
            }
            let onWay = false; for (let j = 1; j < C; j++) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x >= 0 && x !== id && !this.translost.has(k) && !this.hasDownChild(c) && !l9Echo(this, k)) onWay = true; }   // L9.12.1: a childless mate not picked is one already sent
            let kidMate = false; for (let j = 1; j < C; j++) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x >= 0 && x !== id && !this.translost.has(k) && this.hasDownChild(c) && !l9Echo(this, k)) kidMate = true; }
            if (this.hasChildren() ? onWay : kidMate) return;   // L9.12.10: THE DEALER DEALS ITSELF LAST, IN THE SAME BEAT
            if (!this.hasChildren()) deal(id);
          }
          if (this.hasChildren()) { const dk = ckey(down(this.coord)); const ch = this.occGet(dk); if (ch >= 0 && ch !== id && this.firstHandLive(dk)) { this.emit(ch, this.massMsg(flMsg(hole, nbrs, 0, 12))); } return; }
          this.promoteInto(hole, nbrs); return;
        }
        if (ttl > 0) {
          const rc = this.rosterCells(); const idx = this.shufCols();
          for (const q of idx) { const x = this.occGet(ckey(rc[q])); if (x >= 0 && x !== id && this.firstHandLive(ckey(rc[q]))) { this.emit(x, flMsg(hole, nbrs, ttl - 1)); return; } }
        }
        if (this.coord.pc !== 0 && this.coord.pc === hole.pc && this.coord.r === hole.r && hole.i === 0 && ttl === 0) {
          if (this.moving) return;
          const hk0 = ckey(hole); let cur = this.occGet(hk0);
          if (cur >= 0 && cur !== id && !this.firstHandLive(hk0)) {
            this.byeAt.set(hk0, this.TICK | 0); { if (this.byeId.size >= 64) eraseFirst(this.byeId); this.byeId.set(hk0, cur); }
            if (this.occ.has(hk0)) { this.occDrop(hk0, 'arbiter-bye'); this.live.delete(hk0); this.kidful.delete(hk0); } cur = -1;
          }
          if (cur >= 0) return;
          if (this.hasChildren()) {
            const f = this.l9Fwd.get(hk0); if (f !== undefined && this.TICK - f < K.L9_RETRY) return; this.l9Fwd.set(hk0, this.TICK | 0);
            const rc = this.rosterCells(); for (let q = 0; q < C; q++) { const k = ckey(rc[q]); const x = this.occGet(k); if (x >= 0 && x !== id && this.firstHandLive(k) && !this.translost.has(k)) { this.emit(x, flMsg(hole, nbrs, 40)); return; } }
            return;
          }
          this.promoteInto(hole, nbrs); return;
        }
        if (this.coord.pc === hole.pc && this.coord.r === hole.r && hole.i !== 0) {
          if (!(hole.i < this.coord.i) || this.hasChildren()) return;
          if (this.l13('L13.7') && this.l13Fresh(ckey(this.coord))) return;
          this.promoteInto(hole, nbrs); return;
        }
        if (this.coord.pc !== 0 && this.coord.pc !== hole.pc) {
          // The seat that handed this order over, and a seat already heard first-hand at another cell, are not the next mate. Handing the order back left the hop count unchanged.
          for (let j = C - 1; j > this.coord.i; j--) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); const x = this.occGet(k); if (x >= 0 && x !== id && x !== hop && !this.liveElsewhere(x, k) && !this.translost.has(k) && !(this.l13('L13.7') && this.l13Fresh(k)) && !(this.l13('L13.2') && this.hasDownChild(unck(k)))) { this.emit(x, flMsg(hole, nbrs, ttl)); return; } }
        }
        if (this.l13('L13.2') && this.hasChildren()) {
          const rc = this.rosterCells();
          for (let j = C - 1; j >= 0; j--) { const k = ckey(rc[j]); const x = this.occGet(k); if (x >= 0 && x !== id && !this.translost.has(k) && !this.liveElsewhere(x, k) && (ttl > 0 || this.firstHandLive(k))) { if (j !== 0) this.f.fabricDialJoin(id, x); this.emit(x, flMsg(hole, nbrs, 0)); return; } }
          return;
        }
        if (this.l13('L13.7') && this.l13Fresh(ckey(this.coord)) && !(hole.pc === this.coord.pc && hole.r === this.coord.r && hole.i === 0)) {
          for (let j = this.coord.i - 1; j >= 1; j--) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); const x = this.occGet(k); if (x >= 0 && x !== id && !this.translost.has(k) && !this.l13Fresh(k) && !this.hasDownChild(unck(k))) { this.emit(x, flMsg(hole, nbrs, 0)); this.trace('FRESH-PASS', id, hole, 'to=%d', x); return; } }
          this.trace('FRESH-REFUSE', id, hole, '-'); return;
        }
        this.promoteInto(hole, nbrs);
      } finally { this.rmVTag = 0; this.rmStrictNext = false; }
    },

    // L13.7: a seat that took its cell within the arrival window.
    // C++: mesh_heal.inc:Seat::l13Fresh
    l13Fresh(k) { const b = this.born.get(k); if (b === undefined || this.LT() - b > K.L11_ARRIVE) return false; if (this.TICK - this.l1372At <= K.L11_ARRIVE) { const c = this.l1372Carry.get(k); if (c !== undefined && c >= 0 && c === this.occGet(k)) return false; }   /* L13.7.2: a name I carried across my own move is no arrival */ return true; },
    // C++: mesh_heal.inc:Seat::l13SettledRight
    l13SettledRight(j) { for (let q = j - 1; q > this.coord.i; q--) { const k = ckey(cell(this.coord.pc, this.coord.r, q)); const x = this.occGet(k); if (x >= 0 && x !== this.id && !this.translost.has(k) && !this.l13Fresh(k)) return true; } return false; },
    // D6b: a seat that cannot hold a channel takes no contested cell.
    // C++: mesh_heal.inc:Seat::chanless
    chanless(holeK) {
      if (this.d6Mark) return true;
      let proven = 0, fresh = 0;
      const ol = ownedLinks(this.coord); const n = ol.length;
      for (let i = 0; i < n; i++) {
        const k = ckey(ol[i]); if (k === holeK) continue;
        const x = this.occGet(k); if (x < 0 || x === this.id) continue;
        const lb = this.linkedBy.get(k); if (lb === undefined || lb !== x) continue;
        const at = this.lkAt.get(k); if (at === undefined) continue;
        proven++;
        if ((this.TICK | 0) - at <= K.CHAN_UP) fresh++;
      }
      return proven > 0 && fresh === 0 && this.unpAnyAt >= 0 && (this.TICK | 0) - this.unpAnyAt <= 16;
    },
    // C++: mesh_heal.inc:Seat::promoteInto
    promoteInto(hole, nbrs) {
      if (!this.hasCoord || ckey(this.coord) === ckey(hole)) return;
      if (this.moving) { return; }
      if (this.chanless(ckey(hole))) { return; }
      if (this.coord.pc === 0 && hole.pc !== 0) return;
      if (this.coord.pc === 0 && hole.pc === 0) {
        const leftPack = (hole.r === this.coord.r && hole.i < this.coord.i);
        const colPack = (hole.i === this.coord.i && hole.r < this.coord.r);
        if (!leftPack && !colPack) return;
        if (l1MoverCell(this, hole) !== ckey(this.coord) && !(colPack && 1 === 1 && l1RowEmpty(this, hole))) return;
        if (this.heldRightNow(ckey(hole))) return;
      }
      this.doMove(hole, -1, nbrs);
    },
    // L48.2 (DRAFT): the seats at my old cell's owned links, as my rollback snapshot holds them (the cell is mine until
    // CONFIRM, and so are the pcs to them): D7.x's word to them rides those pcs, not a route from the new cell's view.
    // C++: mesh_heal.inc:Seat::d7OldLink
    d7OldLink(x) {
      if (!this.moving || x < 0 || x === this.id) return false;
      for (const c of ownedLinks(this.oldCoord)) { const v = this.holdOcc.get(ckey(c)); if (v !== undefined && v === x) return true; }
      return false;
    },
    // T1 claim-before-vacate: take the new seat first while the old one is still held.
    // C++: mesh_heal.inc:Seat::doMove
    doMove(hole, owner, nbrs, ppFrom = -1, ppTick = -1, ppTickL = -1) {
      const id = this.id;
      if (!this.hasCoord || ckey(this.coord) === ckey(hole) || this.moving || this.l4Busy()) { return; }
      if (this.drainAt) { this.trace('L16.4.2-STAY', id, hole, 'from=%s leaves=%d', FREE.coordStr(this.coord), (this.drainAt - this.TICK) | 0); return; }   // L16.4.2: I was told to drain: I leave through the door within ticks, and I take no cell meanwhile
      if (this.earShut()) return;   // L8.48: a shut ear does not promote and does not declare itself alone
      {
        let w = false; for (const kv of nbrs) if (kv.v >= 0 && kv.v !== id && this.rmWitCell(hole, kv.k)) { w = true; break; }
        if (!w) { const ww = this.rmWitness(hole, id); if (ww) { const all = ww.concat(nbrs); nbrs.length = 0; for (const e of all) nbrs.push(e); w = true; } }
        if (!w && this.rmAloneAsked(hole)) { w = true; this.trace('L11-ALONE', id, hole, 'owner=%d', owner); }
        if (!w) { this.trace('L11-NOWIT', id, hole, 'owner=%d', owner); if (!this.rmRingAlone(hole)) return; const hk0 = ckey(hole); if (this.rmAskDue(hk0)) this.rmAsk(hole); if (this.rmPend.size < 4) this.rmPend.set(hk0, cc(hole)); return; }
      }
      this.rmOldBornAt = this.rmBornAt; this.rmNeedWit = (this.rmStrictNext || (this.l13('L13.31') && hole.pc === 0));
      this.w.lv.MOVES++;   /* bumpMoves */ this.lastChurn = this.TICK | 0;
      this.oldCoord = cc(this.coord); this.oldCk = ckey(this.coord); this.oldTn = this.tn; this.oldEstAt = this.estAt; this.oldPp = this.pp; this.oldPpAt = this.ppAt; this.oldPpL = this.ppL; this.oldPpCk = this.ppCk; this.oldPlacer = this.placer;
      this.oldNbrIds.length = 0; this.oldOwnerId = -1;
      {
        const ol = ownedLinks(this.oldCoord); const n = ol.length; const seen = new Set();
        for (let k = 0; k < n; k++) { const x = this.occGet(ckey(ol[k])); if (x >= 0 && x !== id && !seen.has(x)) { seen.add(x); this.oldNbrIds.push(x); } }
        if (this.l13('L13.7') && this.oldCoord.pc !== 0 && this.oldCoord.i !== 0) { const o = FREE.ownerCoordOf(this.oldCoord); if (o) { const x = this.occGet(ckey(o)); if (x >= 0 && x !== id && !seen.has(x)) this.oldOwnerId = x; } }
      }
      this.l1372Carry = new Map(this.occ); this.l1372At = this.TICK | 0;   /* L13.7.2: the names I held when I moved */
      this.holdOcc = new Map(this.occ); this.holdSeen = new Map(this.s1seen); this.holdCous = new Map(this.cousins);
      this.occ.clear(); this.ledgerSeen.clear(); this.s1seen.clear(); this.cousins.clear(); this.tlClear();
      if (this.l13('L13.1')) {
        const no = FREE.ownerCoordOf(hole);
        if (no) { const ring = l13Ring(no); const nr = ring.length; for (const [ck_, cv] of this.holdCous) { let inn = false; for (let q = 0; q < nr; q++) if (ckey(ring[q]) === ck_) inn = true; if (inn) this.cousins.set(ck_, cv); } }
      }
      this.l91213MoveJ = (this.l91213To >= 0 && this.TICK < this.l91213Until) ? this.l91213To : -1;   /* L9.12.13.1: a move made inside my loss window is my judge's re-seat */
      this.l91213Until = -1; this.moving = true; this.moveAt = this.TICK | 0; this.l91213Leaf = hole.pc === 0 && this.oldCoord.pc !== 0 && this.mvWhy === 'pull'; this.l91213LeafAt = this.l91213Leaf ? (this.TICK | 0) : -100000;   // L9.12.13: a pull's leaf into a home cell (a move of mine ends any ask I hold)
      this.take(hole, owner, nbrs, ppFrom, ppTick, [], ppTickL);
      // D7.x: my signed word about the cell I took goes to the seats that fold my report at the old one, now (a pure notice: mv)
      if (this.hasCoord) { const told = new Set(); { const nl = ownedLinks(this.coord); for (let k = 0; k < nl.length; k++) { const x = this.occGet(ckey(nl[k])); if (x >= 0) told.add(x); } }   // (a seat that is also my new neighbour hears my claim itself)
        const tell = (x) => { if (x < 0 || x === id || told.has(x)) return; told.add(x); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = id; h.sig = true; h.sigAt = this.TICK | 0; h.mv = true; h.mpOld = this.oldCk; this.emit(x, h); }; for (const x of this.oldNbrIds) tell(x); tell(this.oldOwnerId); }
      this.lastAck = this.TICK | 0; this.lastPhone = (this.TICK | 0) - 100;
      let anyNbr = false;
      { const ol = ownedLinks(this.coord); const n = ol.length; for (let k = 0; k < n; k++) { const x = this.occGet(ckey(ol[k])); if (x >= 0 && x !== id) { anyNbr = true; break; } } }
      if (!anyNbr) this.confirmMove();
    },
    // A frame that evidences my new neighbourhood.
    // C++: mesh_heal.inc:Seat::l115Note   (L11.5: the cell I filled by my own move, whom I judged gone from it, the cell I left)
    l115Note(c) {
      this.l115X = -1; this.l115Ck = 0; this.l115Old = 0; this.l115At = -1;
      if (!this.hasCoord) return;
      const g = this.l115Gone.get(ckey(c)); if (g === undefined || this.TICK - g.at > K.LEASE_T) return;
      this.l115Ck = ckey(c); this.l115X = g.id; this.l115Old = ckey(this.coord); this.l115At = this.TICK | 0; this.trace('L11.5-NOTE', this.id, c, 'gone=%d from=%s', this.l115X, FREE.coordStr(this.coord));
    },
    // C++: mesh_heal.inc:Seat::l115Back   (L11.5: that very seat speaks first-hand at the cell: I step back to the cell I left if it is free)
    l115Back(m) {
      if (this.l115X < 0 || m.id !== this.l115X || m.from !== m.id || !m.sig || m.mv || m.ck !== this.l115Ck || !this.hasCoord || this.state !== 3 || this.moving || ckey(this.coord) !== this.l115Ck) return;
      const x = this.l115X; this.l115X = -1;
      if (this.TICK - this.l115At > K.RELAY_TTL) return;
      const old = unck(this.l115Old);
      { const rook = this.l25Judges(x); if (rook >= 0) { this.trace('L11.5-ROOM', this.id, this.coord, 'x=%d rook=%d', x, rook); return; } }   // the cell's rook can judge the contest (L25.9)
      if (this.occGet(this.l115Old) >= 0) { this.trace('L11.5-STAND', this.id, this.coord, 'x=%d old=%s', x, FREE.coordStr(old)); return; }
      this.trace('L11.5-BACK', this.id, this.coord, 'x=%d to=%s', x, FREE.coordStr(old));
      const nb = [{ k: m.ck, v: m.id }]; this.doMove(old, -1, nb, -1, -1, -1);
    },

    // C++: mesh_heal.inc:Seat::l1151Home   (L11.5.1: a filler the rook judged out of the cell it filled steps back to the cell it left, if my view holds it free)
    l1151Home(rival) {
      if (!this.hasCoord || this.state !== 3 || this.moving || this.l115Ck !== ckey(this.coord) || !this.l115Old || this.l115At < 0 || this.TICK - this.l115At > K.RELAY_TTL) return false;
      if (this.occGet(this.l115Old) >= 0) return false;
      // L11.5.1-ABROAD: the holder is of another founding (L8.39), or one I never heard while another founding's frames reach me: the cell I left is a cell of the room I lost. The door seats me
      if (rival >= 0 && rival !== this.id && (this.otherRing(rival) || (this.lineOf(rival) < 0 && this.lineForeign()))) { this.trace('L11.5.1-ABROAD', this.id, this.coord, 'rival=%d line=%d mine=%d', rival, this.lineOf(rival), this.line); return false; }
      const old = unck(this.l115Old); const here = ckey(this.coord); this.trace('L11.5.1-HOME', this.id, this.coord, 'rival=%d to=%s', rival, FREE.coordStr(old));
      this.l115X = -1; this.l115Ck = 0; const nb = []; if (rival >= 0 && rival !== this.id) nb.push({ k: here, v: rival });
      this.doMove(old, -1, nb, -1, -1, -1);
      return this.moving;
    },

    // C++: mesh_heal.inc:Seat::moveEvidence
    moveEvidence(m) {
      if (m.t === 'PONG') {
        const a = m.id >= 0 ? m.id : m.lk; if (m.tag === 7 || !this.linkIs(m, a)) return false;
        // T1.5: a PONG from the neighbourhood I left is no acceptance of the cell I took (the answer to a phone made from my old cell,
        // still in flight when I moved): it counts only if its author also sits on a link of my new cell
        let old = (a === this.oldOwnerId); if (!old) for (const x of this.oldNbrIds) if (x === a) { old = true; break; } if (!old) return true;
        for (const c of ownedLinks(this.coord)) if (this.occGet(ckey(c)) === a) return true;
        return false;
      }
      if (m.t === 'PHONE') return this.linkIs(m, m.id) && m.tock === ckey(this.coord);
      if (m.t === 'HELLO' || m.t === 'CLAIM') {
        if (m.l9s) return false; const c = unck(m.ck); const ol = ownedLinks(this.coord); const n = ol.length;
        for (let k = 0; k < n; k++) if (ckey(ol[k]) === ckey(c)) return true;
      }
      return false;
    },
    // T3: the confirmed vacate.
    // C++: mesh_heal.inc:Seat::confirmMove
    confirmMove() {
      if (!this.moving) return; this.moving = false;
      for (const [k, t] of [...this.live]) if (t <= this.moveAt && !this.occ.has(k)) { this.live.delete(k); this.liveBy.delete(k); }   // L4.3.5
      if (this.l4X) { this.l4X = false; this.oldNbrIds.length = 0; this.holdOcc.clear(); this.holdSeen.clear(); this.holdCous.clear(); this.oldPp = -1; this.oldPlacer = -1; this.trace('SWAP-CONFIRM', this.id, this.coord, 'from=%s', FREE.coordStr(unck(this.oldCk))); return; }
      this.trace('CONFIRM', this.id, this.coord, 'from=%s', FREE.coordStr(unck(this.oldCk)));
      let handTo = -1; { const it = this.rcHanded.get(ckey(this.coord)); if (it !== undefined) handTo = it[0]; }
      this.mvBye = true; for (const x of this.oldNbrIds) { const m = newMsg('LEAVE'); m.ck = this.oldCk; m.id = this.id; m.mvd = ckey(this.coord); m.mv = true; m.nc = handTo; this.emit(x, m); }
      if (this.oldOwnerId >= 0) { this.f.fabricDialJoin(this.id, this.oldOwnerId); const m = newMsg('LEAVE'); m.ck = this.oldCk; m.id = this.id; m.mvd = ckey(this.coord); m.mv = true; m.nc = handTo; this.emit(this.oldOwnerId, m); this.oldOwnerId = -1; } this.mvBye = false;   // L48.3: the goodbye rides the channels I still hold
      this.l382Vacated();   // L38.2 (gaps2.js)
      this.oldNbrIds.length = 0; this.holdOcc.clear(); this.holdSeen.clear(); this.holdCous.clear(); this.oldPp = -1; this.oldPlacer = -1;
      this.leaseCk = this.oldCk; this.leaseUntil = this.TICK + K.LEASE_TTL;
    },
    // T1 rollback: my claim at the new cell was contradicted; go home to the old seat.
    // C++: mesh_heal.inc:Seat::rollbackMove
    rollbackMove() {
      if (!this.moving) return; let p6To = -1; if (this.l91213Leaf && this.coord.pc === 0 && (this.rbWhy === 'yield' || this.rbWhy === 'pendY' || this.rbWhy === 'rival')) p6To = this.l91213HeadOf(this.coord); this.l91213Leaf = false; const w2J = (p6To < 0 && this.coord.pc === 0 && typeof this.rbWhy === 'string' && this.rbWhy.startsWith('gapa')) ? this.l91213MoveJ : -1; this.l91213MoveJ = -1;   /* L9.12.13.1 */   // L9.12.13: a pull's leaf judged out of the home cell: the head of that cell is my judge
      this.moving = false; this.l4X = false; this.f.fabricNoteRollback(this.id); this.rbWhy = '?';
      this.trace('ROLLBACK', this.id, this.coord, 'home=%s', FREE.coordStr(this.oldCoord));
      const newCk = ckey(this.coord);
      { const ol = ownedLinks(this.coord); const n = ol.length; const seen = new Set();
        for (let k = 0; k < n; k++) { const x = this.occGet(ckey(ol[k])); if (x >= 0 && x !== this.id && !seen.has(x)) { seen.add(x); const m = newMsg('LEAVE'); m.ck = newCk; m.id = this.id; this.emit(x, m); } } }
      this.rmBornAt = this.rmOldBornAt;
      if (this.rmNeedWit) { this.rmNeedWit = false; if (this.rmStrictFail.size >= 16) eraseFirst(this.rmStrictFail); this.rmStrictFail.set(ckey(this.coord), this.TICK | 0); }
      this.coord = cc(this.oldCoord); this.tn = this.oldTn; this.estAt = this.oldEstAt; this.nbrAt = this.TICK | 0; this.pp = this.oldPp; this.ppAt = this.oldPpAt; this.ppL = this.oldPpL; this.ppCk = this.oldPpCk; this.oldPp = -1; this.placer = this.oldPlacer; this.oldPlacer = -1;
      this.occ = new Map(this.holdOcc); this.s1seen = new Map(this.holdSeen); this.cousins = new Map(this.holdCous);
      this.occ.set(this.oldCk, this.id);
      // L48.1 (DRAFT): what I filed at the cell I give back (child report, row-mates', stand-ins') goes with it, and so do the folds made of it, as take() starts every cell from empty
      { this.downDig = msg.newDig(); this.downUsed = msg.newDig(); this.myDig = msg.newDig(); this.rowDig = msg.newDig(); this.rowKids.clear(); this.rowUsed.clear(); this.siKids.clear(); }
      this.l919Rollback();
      { const lb = this.liveBy.get(newCk); const oc = this.occ.get(newCk); if (this.live.has(newCk) && (lb === undefined ? -1 : lb) !== (oc === undefined ? -1 : oc)) { this.live.delete(newCk); this.liveBy.delete(newCk); this.heardSince.delete(newCk); } }
      this.oldNbrIds.length = 0; this.holdOcc.clear(); this.holdSeen.clear(); this.holdCous.clear();
      this.healOnly.delete(newCk); this.healTry.set(newCk, this.TICK | 0); this.healAt = this.TICK | 0;
      // D7.x.3: a rollback is a change of cell too: if my last fold counted me at the cell I give back, my own count waits here as after a take
      { const TICK = this.TICK; const hold = K.CONFIRM_TTL + (this.lastPubDepth + 3) * K.DIG_HOLD_LEVEL; const s1Only = (this.lastPubDepth === 0 && this.coord.pc === 0);
        if (!s1Only && this.lastPubAt >= 0 && this.lastPubAt >= this.digNHoldUntil && TICK - this.lastPubAt < hold) { this.digHoldUntil = TICK + hold; this.digNHoldUntil = TICK + Math.max(K.L10_NEW_WAIT, Math.trunc((this.lastPubDepth + 1) * K.DIG_HOLD_LEVEL / 2)); } }
      this.lastAck = this.TICK | 0; this.lastPhone = (this.TICK | 0) - 100;
      this.announce(); this.f.wake(this.id);
      if (p6To >= 0 && p6To !== this.id && this.hasCoord && this.coord.pc !== 0) this.l91213Ask(p6To, false);   // L9.12.13: back in my deep cell, I ask my judge for a home cell at once
      if (w2J >= 0 && w2J !== this.id && this.hasCoord && this.coord.pc !== 0) this.l91213Ask(w2J, false);   // L9.12.13.1: the cell my judge re-seated me in rolled back on its witnesses: I ask that judge again at once
    },

    // ---- L13.1: MEET, the mass-leave calls ----
    // The witness cell of a home cell: the first seat of its rook I name alive; the Coord or null.
    // C++: mesh_heal.inc:Seat::l13HomeWit
    l13HomeWit(H) {
      if (H.pc !== 0) return null;
      const live = (c) => { const k = ckey(c); const x = this.occGet(k); if (x < 0) return false; const b = this.byeAt.get(k); if (b !== undefined && this.TICK - b <= K.LEASE_T && !this.firstHandLive(k)) return false; if (this.callBook.rested(x, this.TICK) && !this.firstHandLive(k)) return false; return true; };
      for (let j = 0; j < C; j++) { if (j === H.i) continue; const c = cell(0, H.r, j); if (live(c)) return c; }
      for (let r = 0; r < C; r++) { if (r === H.r) continue; const c = cell(0, r, H.i); if (live(c)) return c; }
      return null;
    },
    // My anchor cell: my owner cell when I am a head, my head cell when I am a mate; the Coord or null.
    // C++: mesh_heal.inc:Seat::l13Anchor
    l13Anchor() { if (!this.hasCoord || this.coord.pc === 0) return null; if (this.coord.i === 0) return this.ownerCoord(); return cell(this.coord.pc, this.coord.r, 0); },
    // Two gone cells on my own chain (my anchor and the cell above it): I run the heal rules of a mass leave.
    // C++: mesh_heal.inc:Seat::l1344Chain
    l1344Chain() {
      if (!this.hasCoord || this.state !== 3) return false;
      const H = this.l13Anchor(); if (!H) return false; const w = l13Witness(H); if (!w) return false;
      const gone = (k) => { if (this.firstHandLive(k)) return false; const b = this.byeAt.get(k); if (b !== undefined && this.TICK - b <= K.LEASE_T) return true; return this.ownDeadCk === k && this.TICK - this.ownDeadAt <= K.LEASE_T && this.ownVouchAt < this.ownDeadAt; };
      return gone(ckey(H)) && gone(ckey(w));
    },
    // ...while a pc of my own carries me up: a seat nothing carries keeps the plain drain, the short way back to its media.
    // C++: mesh_heal.inc:Seat::l1344Act
    l1344Act() {
      const ch = this.l1344Chain(); const v = ch && this.l1361Carried();
      if (v !== this.l1344Said) { this.l1344Said = v; if (v) { const H = this.l13Anchor(); this.trace('L13.44', this.id, this.coord, 'anchor=%s up=%d', FREE.coordStr(H), this.l14Up); } else this.trace('L13.44-END', this.id, this.hasCoord ? this.coord : null, 'chain=%d', ch ? 1 : 0); }
      return v;
    },
    // The lowest live seat of a row whose head is gone leads its drain, and its mates follow it.
    // C++: mesh_heal.inc:Seat::l1641Heir
    l1641Heir() {
      if (!this.f.l164Of(this) || !this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.coord.i === 0) return false;
      for (let j = 0; j < this.coord.i; j++) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); if (this.occGet(k) >= 0 || this.softSitting(k)) return false; }
      return true;
    },
    // C++: mesh_heal.inc:Seat::l1641From
    l1641From(x) {
      if (!this.f.l164Of(this) || !this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.coord.i === 0 || x < 0 || x === this.id) return false;
      for (let j = 0; j < this.coord.i; j++) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); const y = this.occGet(k); if (y === x) return j > 0; if (y >= 0 || this.softSitting(k)) return false; }
      return false;
    },
    // C++: mesh_heal.inc:Seat::l13Meet
    l13Meet(force = false) {
      if (!this.hasCoord || this.state !== 3 || this.moving || this.coord.pc === 0) return;
      const id = this.id; const TICK = this.TICK;
      const H = this.l13Anchor(); if (!H) return; const ok = ckey(H);
      const x = this.occGet(ok); let gone = false, blind = false, lone = false;
      const byeOf = (k) => { const b = this.byeAt.get(k); return b !== undefined && TICK - b <= K.LEASE_T; };
      if (x < 0) { gone = byeOf(ok); lone = !gone && TICK - this.seatedAt >= 8 && !this.softSitting(ok); }
      else {
        const pb = this.pongBy.get(ok); const heard = pb !== undefined && pb[0] === x && pb[1] >= this.seatedAt; const ls = this.f.fabricLinkState(id, x);
        blind = !heard && !this.firstHandLive(ok) && TICK - this.seatedAt >= 8 && (ls === LS_CLOSED || (ls !== LS_OPEN && TICK - this.seatedAt >= 16));
      }
      let silent = false;
      if (this.l13('L13.11') && x >= 0 && !blind && !this.firstHandLive(ok)) {
        const pb = this.pongBy.get(ok); const lastP = (pb !== undefined && pb[0] === x) ? pb[1] : this.seatedAt;
        if (TICK - lastP > K.LEASE_T || ((this.f.fabricLinkState(id, x) === LS_CLOSED || this.noChan.has(x) || this.l13('L13.26')) && TICK - lastP >= 60)) { blind = true; silent = true; }
      }
      if (!gone && !blind && !lone) return;
      if (gone && this.coord.i === 0) {
        const w = this.rmWitness(H, -1);
        if (w) { let next = false; const wc = l13Witness(H); if (wc) { const wk = ckey(wc); const em = this.l13EmptyAt.get(wk); if (this.occGet(wk) < 0 && byeOf(wk) && (em === undefined || TICK - em > 16)) next = true; } if (!next) return; }
      }
      { const at = this.l13MeetAt.get(ok); if (at !== undefined && (TICK - at < (force ? 1 : 8))) return; }
      const chain = l13Chain(this, H); const nc = chain.length; const calls = [];
      const deadWord = (k) => { if (this.firstHandLive(k)) return false; if (byeOf(k)) return true; return this.ownDeadCk === k && TICK - this.ownDeadAt <= K.LEASE_T && this.ownVouchAt < this.ownDeadAt; };   // L13.44.1: a death word I hold (its goodbye, my backup owner's report) beats a hearing I cannot check (an open link to a crashed seat)
      for (let l = 0; l < nc; l++) {
        const c = chain[l]; const ck2 = ckey(c);
        if (l > 0) { const y = this.occGet(ck2); const open = this.heardAt(ck2) >= 0 && !deadWord(ck2); if (open) break; const known = y >= 0 || byeOf(ck2); if (!known && !byeOf(ckey(chain[l - 1]))) break; }
        const ring = l13Ring(c); const n = ring.length;
        for (let q = 0; q < n; q++) {
          const k = ckey(ring[q]); if (k === ckey(this.coord)) continue; let y = this.occGet(k); let newer = false;
          if (y >= 0 && byeOf(k)) { const bb = this.born.get(k); const by = this.byeAt.get(k); newer = bb !== undefined && by !== undefined && bb > by; }
          if (y < 0) { const cz = this.cousins.get(k); if (cz !== undefined) y = cz; }
          if (y < 0 || y === id || (byeOf(k) && !newer)) continue; { const sz = this.l1343Stale.get(k); if (sz !== undefined && sz === y && !this.firstHandLive(k)) continue; } calls.push([y, ck2]);   // L13.43: a seat a hint named from a hearing a lease old is a cell, not a call
        }
      }
      {
        let homeDark = false; for (let l = 0; l < nc; l++) if (chain[l].pc === 0 && !this.firstHandLive(ckey(chain[l]))) homeDark = true;
        const fastAsk = this.l13('L13.14');
        if (this.l13('L13.9') && homeDark && TICK - this.rosterAskAt > (fastAsk ? 16 : 32) && TICK - this.l13NewsAt > (fastAsk ? 16 : 32)) {
          const gs = []; for (const g of this.lastGreeters) if (g >= 0 && g !== id && !this.noChan.has(g)) gs.push(g);
          const nFresh = gs.length;
          {
            for (const [ek, ev] of this.occ) { if (ckPc(ek) !== 0 || ev < 0 || ev === id || this.noChan.has(ev)) continue; if (!gs.includes(ev)) gs.push(ev); }
            for (const [ek, ev] of this.cousins) { if (ckPc(ek) !== 0 || ev < 0 || ev === id || this.noChan.has(ev)) continue; if (!gs.includes(ev)) gs.push(ev); }
          }
          if (fastAsk) {
            if (this.l13KnockAt > this.l13AskedKnock) { this.l13AskedKnock = this.l13KnockAt; this.l13Asked.clear(); }
            const staleDoor = this.l13('L13.35') && (this.greetersAt < 0 || TICK - this.greetersAt > 64);
            const cand = []; for (let q = 0; q < gs.length; q++) if (!this.l13Asked.has(gs[q]) && (q < nFresh || nFresh === 0 || this.greetersAt < this.l13KnockAt) && !(staleDoor && q < nFresh)) cand.push(gs[q]);
            if (cand.length === 0) { if (TICK - this.l13KnockAt >= 32) { this.l13KnockAt = TICK | 0; this.emitRelay(this.genKey, false); this.trace('L13-KNOCK', id, H, '-'); } }
            else { const g = cand[0]; this.l13Asked.add(g); this.rosterAskAt = TICK | 0; this.f.fabricDialJoin(id, g); const w = newMsg('WHOHOME'); w.from = id; w.ttl = 60; w.knock = true; this.emit(g, w); this.trace('L13-WHOHOME', id, H, 'to=%d', g); }
          } else if (gs.length === 0 || (this.l13KnockAt < this.rosterAskAt && TICK - this.rmHomeAt > 64)) { if (TICK - this.l13KnockAt >= 64) { this.l13KnockAt = TICK | 0; this.emitRelay(this.genKey, false); this.trace('L13-KNOCK', id, H, '-'); } }
          else { const g = gs[Math.floor(TICK / 32) % gs.length]; this.rosterAskAt = TICK | 0; this.f.fabricDialJoin(id, g); const w = newMsg('WHOHOME'); w.from = id; w.ttl = 60; w.knock = true; this.emit(g, w); this.trace('L13-WHOHOME', id, H, 'to=%d', g); }
        }
      }
      if (calls.length === 0) { this.l13MeetAt.set(ok, TICK | 0); return; }
      const ix = this.l13MeetIx.has(ok) ? this.l13MeetIx.get(ok) : 0; const n = calls.length; let sent = 0;
      const rested = (x_) => this.callBook.rested(x_, TICK);
      const send = (cl) => {
        this.callBook.ringCall(cl[0], TICK);
        this.f.fabricDialJoin(id, cl[0]); const m = newMsg('MEET'); m.ck = ckey(this.coord); m.id = id; m.oCk = cl[1]; m.owner = this.occGet(cl[1]); m.mass = this.l13Mass(); this.emit(cl[0], m); sent++; this.l13CallAt = TICK | 0; const cc_ = unck(cl[1]); this.trace('L13-MEET', id, cc_, 'to=%d %s', cl[0], gone ? 'gone' : silent ? 'silent' : blind ? 'blind' : 'lone');
      };
      let wq = -1;
      { let wc = l13Witness(H); if (!wc) wc = this.l13HomeWit(H); if (wc) { const wk = ckey(wc); const wx = this.occGet(wk); if (wx >= 0 && wx !== id) { for (let q = 0; q < n; q++) if (calls[q][0] === wx && calls[q][1] === ok) { wq = q; break; } } } }
      if (wq >= 0 && !rested(calls[wq][0])) send(calls[wq]);
      let used = 0; for (let q = 0; q < n && sent < 2; q++) { const k = (ix + q) % n; used = q + 1; if (k === wq) continue; const cl = calls[k]; if (rested(cl[0])) continue; send(cl); }
      this.l13MeetAt.set(ok, TICK | 0); this.l13MeetIx.set(ok, n ? (ix + used) % n : 0);
    },
    // The ring's side: a call about a cell of my row, my child head cell, or a cell of the row I own.
    // C++: mesh_heal.inc:Seat::l13OnMeet
    l13OnMeet(m) {
      if (!this.hasCoord || this.state !== 3 || m.id < 0 || m.id === this.id || !FREE.cellOk(m.oCk) || !FREE.cellOk(m.ck) || !this.linkIs(m, m.id)) return;
      if (this.otherRing(m.id)) return;
      if (m.mass) { let n = 0; for (const b of this.byeAt.values()) if (this.TICK - b <= K.LEASE_T) n++; let d = 0; for (const t of this.l13DownAt) if (this.TICK - t <= K.LEASE_T) d++; if (n + d >= 1) this.l13MassHeard(); }
      const H = unck(m.oCk); let rel = false;
      if (H.pc === this.coord.pc && H.r === this.coord.r && m.oCk !== ckey(this.coord)) rel = true;
      if (this.coord.pc === 0 && H.pc === 0 && H.i === this.coord.i) rel = true;
      if (ckey(down(this.coord)) === m.oCk) rel = true;
      { const o = FREE.ownerCoordOf(H); if (o && ckey(o) === ckey(this.coord)) rel = true; }
      { const c = unck(m.ck); if (m.oCk === ckey(this.coord) && c.pc === this.coord.pc && c.r === this.coord.r && this.coord.i === 0) rel = true; }
      if (!rel) return;
      if (ckey(down(H)) === m.ck) { this.childOf.set(m.oCk, m.id); this.l13HeirCallAt.set(m.oCk, this.TICK | 0); }
      else {
        let c = unck(m.ck); let on = false;
        for (let h = 0; h < 6 && !on; h++) { if (c.i !== 0) break; const w = up(c); if (!w) break; if (ckey(w) === m.oCk) on = true; c = w; }
        const dk = ckey(down(H)); if (on && (this.occGet(dk) < 0 || !this.firstHandLive(dk))) this.childOf.set(m.oCk, m.id); if (on && this.l13('L13.7')) this.l13HeirCallAt.set(m.oCk, this.TICK | 0);
      }
      {
        const cc_ = unck(m.ck); const o = cc_.pc !== 0 ? FREE.ownerCoordOf(cc_) : null;
        if (cc_.pc !== 0 && o && ckey(o) === ckey(this.coord) && cc_.i !== 0) {
          const cur = this.occGet(m.ck);
          if (cur < 0 || cur === m.id || !this.firstHandLive(m.ck)) { if (cur !== m.id) this.setOcc(m.ck, m.id); this.liveMark(m.ck); }
          if (this.l13On() && this.occGet(m.ck) === m.id) this.l13RowMemo.set(m.ck, [m.id, this.TICK | 0]);
        }
      }
      this.l13Answer(m.id, m.oCk);
    },
    // C++: mesh_heal.inc:Seat::l13HeirOk
    l13HeirOk(k) { const hc = this.l13HeirCallAt.get(k); return this.firstHandLive(ckey(down(unck(k)))) || (hc !== undefined && this.TICK - hc <= 32); },   // the L13 answer's heir test: an heir I hear, or that called me this claim window
    // C++: mesh_heal.inc:Seat::l13Answer
    l13Answer(to, ok) {
      const id = this.id; const TICK = this.TICK;
      const H = unck(ok); const a = newMsg('MEETACK'); a.id = id; a.ck = ckey(this.coord); a.oCk = ok; a.owner = -1; a.child = -1; a.mass = this.l13Mass();
      if (ok === ckey(this.coord)) a.owner = id; else { const x = this.occGet(ok); if (x >= 0 && x !== id && this.firstHandLive(ok)) a.owner = x; }
      { const c = this.childOf.get(ok); if (c !== undefined && this.l13HeirOk(ok)) a.child = c; }
      const byeOf = (k) => { const b = this.byeAt.get(k); return b !== undefined && TICK - b <= K.LEASE_T && !this.firstHandLive(k); };
      const byeOld = (k) => { if (!this.l13('L13.19') || this.coord.pc === 0 || TICK - this.seatedAt < 16 || !this.byeAt.has(k) || this.sitting.has(k) || this.softSitting(k) || this.firstHandLive(k)) return false; const p = this.l9PullCell.get(k); return p === undefined || TICK - p >= K.CONFIRM_TTL; };
      const inDownRow = (k) => { const d = down(this.coord); const c = unck(k); return c.pc === d.pc && c.r === d.r; };
      if (byeOf(ok) || (inDownRow(ok) && byeOld(ok))) a.byes.push(ok);
      const heirOf = (k) => { const c = this.childOf.get(k); if (c === undefined) return -1; return this.l13HeirOk(k) ? c : -1; };
      const ent = (k, v, age) => ({ k, v, age, ch: -1, ba: -1, tn: 0 });
      for (let j = 0; j < C; j++) {
        const k = ckey(cell(this.coord.pc, this.coord.r, j)); if (k === ok) continue; const x = (k === ckey(this.coord)) ? id : this.occGet(k);
        if (x >= 0) a.row.push(ent(k, x, heirOf(k))); else if (byeOf(k) && (this.coord.i === 0 || j === 0 || this.coord.pc === 0)) a.byes.push(k);
        else if (this.l13('L13.12') && this.coord.pc !== 0 && TICK - this.seatedAt >= 16 && this.byeAt.has(k) && !this.sitting.has(k) && !this.softSitting(k) && !this.firstHandLive(k)) { const p = this.l9PullCell.get(k); if (p === undefined || TICK - p >= K.CONFIRM_TTL) a.byes.push(k); }
      }
      if (this.coord.pc === 0) for (let r = 0; r < C; r++) { const k = ckey(cell(0, r, this.coord.i)); if (k === ok || r === this.coord.r) continue; const x = this.occGet(k); if (x >= 0 && !FREE.l35HandOn(this, k, x)) continue; if (x >= 0) a.nbrs.push({ k, v: x }); else if (byeOf(k)) a.byes.push(k); }
      { const o = this.coord.pc !== 0 ? this.ownerCoord() : null; if (o) { const k = ckey(o); const x = this.occGet(k); const rep = this.ownDeadCk === k && TICK - this.ownDeadAt <= K.LEASE_T && this.ownVouchAt < this.ownDeadAt && !this.firstHandLive(k) && (x < 0 || x === this.ownDeadId);   /* my row's owner is gone by my backup owner's report: tell the caller */
          if (rep) a.byes.push(k); else if (x >= 0 && x !== id) a.nbrs.push({ k, v: x }); else if (byeOf(k)) a.byes.push(k); } }
      {
        const d = down(this.coord); const o = FREE.ownerCoordOf(H);
        if ((o && ckey(o) === ckey(this.coord)) || ok === ckey(d)) {
          for (let j = 0; j < C; j++) { const k = ckey(cell(d.pc, d.r, j)); if (k === ok) continue; const x = this.occGet(k); if (x >= 0 && x !== id) a.row.push(ent(k, x, heirOf(k))); else if (byeOf(k) || byeOld(k)) a.byes.push(k); }
        }
      }
      {
        const rh = cell(H.pc, H.r, 0); const o2 = (H.i !== 0 && H.pc !== 0) ? FREE.ownerCoordOf(rh) : null;
        if (H.i !== 0 && H.pc !== 0 && o2 && ckey(o2) === ckey(this.coord)) { const rk = ckey(rh); const x = this.occGet(rk); if (x >= 0 && x !== id && this.firstHandLive(rk)) a.row.unshift(ent(rk, x, heirOf(rk))); else if (byeOf(rk)) a.byes.push(rk); }
      }
      if (this.l13('L13.4') && a.owner < 0 && ok !== ckey(this.coord)) {
        const w = this.l13WordTo.get(ok);
        const dropOk = () => { for (let q = 0; q < a.byes.length; q++) if (a.byes[q] === ok) { a.byes.splice(q, 1); break; } };
        if (w !== undefined && w[0] !== to && TICK - w[1] < 16) { a.wordHeld = true; dropOk(); this.l33WordDenied(ok); }
        else if (this.l33WordRegrant(ok, to)) { a.wordHeld = true; dropOk(); }
        else if (w === undefined || w[0] !== to || TICK - w[1] >= 16) { this.l13WordTo.set(ok, [to, TICK | 0]); if (this.l13WordTo.size > 64) eraseFirst(this.l13WordTo); }
      }
      if (a.owner < 0 && ok !== ckey(this.coord) && this.l394Placing(ok, to)) { a.wordHeld = true; for (let q = 0; q < a.byes.length; q++) if (a.byes[q] === ok) { a.byes.splice(q, 1); break; } }   /* L39.4: a seat I am placing there holds the cell from the word (gaps3.js) */
      for (const [ck_, cv] of this.cousins) if (cv >= 0 && cv !== id && cv !== to && FREE.l35HandOn(this, ck_, cv)) a.nbrs.push({ k: ck_, v: cv });
      { const aged = (k) => { if (k === ckey(this.coord)) return; const lv = this.live.get(k); const ag = lv === undefined ? 100000 : TICK - lv; if (ag > K.LEASE_T) a.hage.push({ k, v: ag | 0 }); }; for (const e of a.row) aged(e.k); for (const e of a.nbrs) aged(e.k); }   /* L13.43: a name I pass on carries the age of my own hearing when it is past a lease */
      this.emit(to, a); this.trace('L13-ANSWER', id, H, 'to=%d owner=%d child=%d byes=%zu held=%d mass=%d', to, a.owner, a.child, a.byes.length, a.wordHeld ? 1 : 0, a.mass ? 1 : 0);
    },
    // The caller's side: the answerer is first-hand at its cell; its goodbyes and seats are installed.
    // C++: mesh_heal.inc:Seat::l13OnMeetAck
    l13OnMeetAck(m) {
      const id = this.id; const TICK = this.TICK;
      if (!this.hasCoord || this.state !== 3 || this.moving || m.id < 0 || m.id === id || !FREE.cellOk(m.ck) || !FREE.cellOk(m.oCk) || !this.linkIs(m, m.id)) return;
      if (this.otherRing(m.id)) return;
      const H = this.l13Anchor(); if (!H) return; const ok = ckey(H);
      const chain = l13Chain(this, H); const nc = chain.length; let lvl = -1; for (let l = 0; l < nc; l++) if (ckey(chain[l]) === m.oCk) lvl = l; if (lvl < 0) return;
      const cells = []; for (let l = 0; l < nc; l++) { cells.push(chain[l]); for (const r of l13Ring(chain[l])) cells.push(r); }
      const known = (k) => { for (const c of cells) if (ckey(c) === k) return true; return false; };
      const onChain = (k) => { for (let l = 0; l < nc; l++) if (ckey(chain[l]) === k) return true; return false; };
      const ak = m.oCk; this.callBook.answered(m.id);
      this.noChan.delete(m.id);
      const massHeard = m.mass;
      const act = this.l13Mass() || this.l1344Act();
      {
        const ac = unck(m.oCk); let wc; let witAns = (ac.pc === 0 && this.rmWitCell(ac, m.ck)) || (ac.pc !== 0 && (wc = l13Witness(ac)) !== null && ckey(wc) === m.ck) || (lvl + 1 < nc && ckey(chain[lvl + 1]) === m.ck);
        if (witAns && m.owner >= 0 && m.owner !== id && !this.firstHandLive(m.oCk) && lvl === 0) witAns = false;
        if (witAns) { if (massHeard) this.l13MassHeard(); this.l13AnswerAt = TICK | 0; if (act) { this.l13ProgressAt = TICK | 0; this.drainAt = 0; } }
      }
      const news = () => { this.l13NewsAt = TICK | 0; if (act) { this.l13ProgressAt = TICK | 0; this.drainAt = 0; } };
      if (!act) {
        for (const k of m.byes) { if (!FREE.cellOk(k) || k === ckey(this.coord) || this.firstHandLive(k)) continue; const by = this.byeAt.get(k); if (by === undefined || TICK - by > K.LEASE_T) this.byeAt.set(k, TICK | 0); }
        if (m.ck === ak) {
          if (m.owner === m.id) { const cur = this.occGet(ak); if (!(cur >= 0 && cur !== m.id && this.firstHandLive(ak))) { this.setOcc(ak, m.id); this.liveMark(ak); this.noteS1(ak); if (ak === ok) { this.f.fabricDial(id, m.id); this.l13AnchorNewAt = TICK | 0; } } }
        } else {
          const ring = l13Ring(unck(m.oCk)); let inn = false; for (const r of ring) if (ckey(r) === m.ck) inn = true;
          if (inn) {
            { const cur = this.occGet(m.ck); if (cur !== m.id) { if (!(cur >= 0 && this.firstHandLive(m.ck))) this.setOcc(m.ck, m.id); } this.liveMark(m.ck); this.noteS1(m.ck); }
            const x0 = this.occGet(ak); if (m.owner >= 0 && m.owner !== id && x0 !== m.owner && !this.firstHandLive(ak)) { this.noChan.delete(m.owner); this.setOcc(ak, m.owner); this.noteS1(ak); if (ak === ok) { this.f.fabricDialJoin(id, m.owner); this.l13AnchorNewAt = TICK | 0; } }
            {
              const mc = unck(m.ck); const hk = ckey(cell(mc.pc, mc.r, 0));
              if (mc.i !== 0 && mc.pc !== 0 && known(hk) && hk !== ckey(this.coord)) {
                let nr0 = 0;
                for (const e of m.row) { if (++nr0 > C) break; if (e.k !== hk || e.v < 0 || e.v === id) continue; const cur = this.occGet(hk); const lv = this.live.get(hk); const bn = this.born.get(hk); if (cur >= 0 && cur !== e.v && (lv === undefined || TICK - lv > K.LEASE_T) && (bn === undefined || TICK - bn > 16)) { this.setOcc(hk, e.v); this.noteS1(hk); } }
              }
            }
          }
        }
        if (this.l13Mass() || this.l1344Act()) this.l13Meet(true); return;
      }
      if (m.ck === ak) { if (m.owner !== m.id) return; const cur = this.occGet(ak); if (cur >= 0 && cur !== m.id && this.firstHandLive(ak)) return; this.setOcc(ak, m.id); this.liveMark(ak); this.noteS1(ak); news(); if (ak === ok) { this.f.fabricDial(id, m.id); this.l13AnchorNewAt = TICK | 0; } const ac = unck(ak); this.trace('L13-SITS', id, ac, 'who=%d', m.id); return; }
      { const ring = l13Ring(unck(m.oCk)); let inn = false; for (const r of ring) if (ckey(r) === m.ck) inn = true; if (!inn) return; }
      { const cur = this.occGet(m.ck); if (cur !== m.id) { if (cur >= 0 && this.firstHandLive(m.ck)) return; this.setOcc(m.ck, m.id); news(); } this.liveMark(m.ck); this.noteS1(m.ck); if (this.cousins.has(m.ck) || this.cousins.size < 8 * C) this.cousins.set(m.ck, m.id); }
      let byeA = false; for (const k of m.byes) if (k === ak) byeA = true; let newBye = false;
      const x = this.occGet(ak);
      if (this.l13('L13.4') && (m.wordHeld || (m.owner < 0))) {
        const ac0 = unck(ak); let wc0 = null;
        const wit0 = (ac0.pc === 0 && (wc0 = this.l13HomeWit(ac0)) !== null && ckey(wc0) === m.ck) || (ac0.pc !== 0 && (wc0 = l13Witness(ac0)) !== null && (ckey(wc0) === m.ck || (ac0.i !== 0 && (this.occGet(ckey(wc0)) < 0 || !this.firstHandLive(ckey(wc0))))));
        if (wit0 && m.wordHeld) { this.l13HeldAt.set(ak, TICK | 0); this.l13EmptyAt.delete(ak); byeA = false; this.trace('L13-HELD', id, ac0, 'by=%d', m.id); } else if (wit0) this.l33WordMine(ak);
      }
      {
        const ac = unck(ak); let isWit = this.rmWitCell(ac, m.ck); let wc;
        if (!isWit && (wc = l13Witness(ac)) !== null) { const wk = ckey(wc); const wx = this.occGet(wk); isWit = wx < 0 || !this.firstHandLive(wk); }
        if (ac.pc === 0) { const hw = this.l13HomeWit(ac); isWit = !hw || ckey(hw) === m.ck; }
        const hh = this.l13HeldAt.get(ak); const heldWin = ac.pc === 0 ? 64 : 32;
        if (m.owner >= 0) { this.l13EmptyAt.delete(ak); this.l13HeldAt.set(ak, TICK | 0); this.l13HeldBy.set(ak, m.id); }
        else if (byeA && (!isWit || (hh !== undefined && TICK - hh <= heldWin))) byeA = false;
        else if (byeA) this.l13EmptyAt.set(ak, TICK | 0);
        else if (this.l13('L13.11') && x < 0 && isWit && m.owner < 0 && !(hh !== undefined && TICK - hh <= heldWin)) {
          const ob = this.byeAt.get(ak);
          if (ob !== undefined && (TICK - ob <= K.LEASE_T || this.l13('L13.24'))) {
            const ac2 = unck(ak);
            if (this.l13('L13.37') && this.l13OwnerPending(ak, m.id)) this.trace('L13-EMPTY-WAIT', id, ac2, 'by=%d held_by=%d', m.id, ins(this.l13HeldBy, ak, () => 0));
            else { this.l13EmptyAt.set(ak, TICK | 0); this.trace('L13-EMPTY', id, ac2, 'by=%d', m.id); }
          }
        }
      }
      if (this.l13('L13.11') && !byeA && x < 0 && m.owner < 0 && lvl > 0 && !this.firstHandLive(ak)) {
        const ac = unck(ak); let wc = null;
        const wit = (ac.pc === 0 && (wc = this.l13HomeWit(ac)) !== null && ckey(wc) === m.ck) || (ac.pc !== 0 && (wc = l13Witness(ac)) !== null && ckey(wc) === m.ck);
        const bb = this.byeAt.get(ckey(chain[lvl - 1])); const bn = this.born.get(m.ck); const hh = this.l13HeldAt.get(ak);
        if (wit && bb !== undefined && (TICK - bb <= K.LEASE_T || (this.l13('L13.24') && this.occGet(ckey(chain[lvl - 1])) < 0)) && bn !== undefined && TICK - bn >= 16 && !(hh !== undefined && TICK - hh <= 32)) { byeA = true; this.l13EmptyAt.set(ak, TICK | 0); this.trace('L13-EMPTY-CHAIN', id, ac, 'by=%d', m.id); }
      }
      if (this.l13('L13.11') && !byeA && x >= 0 && m.owner < 0 && !this.firstHandLive(ak) && !this.l394Held(ak)) {   /* L39.4 (gaps3.js) */
        const ac = unck(ak); let wc = null;
        const wit = (ac.pc === 0 && (wc = this.l13HomeWit(ac)) !== null && ckey(wc) === m.ck) || (ac.pc !== 0 && (wc = l13Witness(ac)) !== null && ckey(wc) === m.ck);
        const pb = this.pongBy.get(ak); const heardEver = pb !== undefined && pb[0] === x; let lastP = heardEver ? pb[1] : this.seatedAt;
        { const bn = this.born.get(ak); if (!heardEver && bn !== undefined && bn > lastP) lastP = bn; }
        const ls = this.f.fabricLinkState(id, x);
        if (wit && (TICK - lastP > K.LEASE_T || ((ls === LS_CLOSED || this.noChan.has(x) || (!heardEver && ls !== LS_OPEN) || this.l13('L13.26')) && TICK - lastP >= 60))) { byeA = true; this.l13EmptyAt.set(ak, TICK | 0); this.trace('L13-DEAD', id, ac, 'was=%d by=%d silent=%lld', x, m.id, TICK - lastP); }
      }
      if (byeA && !this.firstHandLive(ak)) {
        if (x >= 0) { this.occDrop(ak, 'meet-bye'); this.live.delete(ak); this.kidful.delete(ak); }
        const ob = this.byeAt.get(ak); if (ob === undefined || TICK - ob > K.LEASE_T) { this.byeAt.set(ak, TICK | 0); newBye = true; news(); const ac = unck(ak); this.trace('L13-GONE', id, ac, 'by=%d', m.id); }
      } else if (m.owner >= 0 && m.owner !== id && x !== m.owner && !this.firstHandLive(ak)) {
        this.noChan.delete(m.owner); this.setOcc(ak, m.owner); this.noteS1(ak); news(); if (ak === ok) { this.f.fabricDialJoin(id, m.owner); this.l13AnchorNewAt = TICK | 0; } const ac = unck(ak);
        this.trace('L13-OWNER', id, ac, 'owner=%d by=%d now=%d dark=%d nochan=%d', m.owner, m.id, this.occGet(ak), this.darkHold.has(ak) ? 1 : 0, this.noChan.has(m.owner) ? 1 : 0);
      }
      for (const k of m.byes) {
        if (k === ak || !FREE.cellOk(k) || !known(k) || k === ckey(this.coord) || this.firstHandLive(k)) continue; { const hh = this.l13HeldAt.get(k); if (hh !== undefined && TICK - hh <= 32) continue; }
        const by = this.byeAt.get(k); const held = by !== undefined && TICK - by <= K.LEASE_T; const y = this.occGet(k);
        if (y >= 0) { const bb = this.born.get(k); if (held && bb !== undefined && bb > by) continue; this.occDrop(k, 'meet-bye'); this.live.delete(k); this.kidful.delete(k); }
        if (!held) { this.byeAt.set(k, TICK | 0); news(); if (onChain(k)) newBye = true; }
      }
      const hint = (k, v) => {
        if (v < 0 || v === id || !FREE.cellOk(k) || !known(k) || k === ckey(this.coord)) return; const b = this.byeAt.get(k); if (b !== undefined && TICK - b <= K.LEASE_T) return;
        let stale = false; for (const g of m.hage) if (g.k === k) { stale = true; break; }   // L13.43: the hinter last heard that seat more than a lease ago
        if (this.occGet(k) < 0 && (onChain(k) || ckPc(k) === 0)) { this.setOcc(k, v); this.noteS1(k); news(); FREE.l35Hinted(this, k, v); if (stale) this.l1343Stale.set(k, v); const kc = unck(k); const mc = unck(m.ck); this.trace('L13-HINT', id, kc, 'v=%d by=%d at=%s', v, m.id, FREE.coordStr(mc)); }
        if (stale) return;
        if (!this.cousins.has(k) && this.cousins.size < 8 * C) { this.cousins.set(k, v); FREE.l35Hinted(this, k, v); }
      };
      {
        const mc = unck(m.ck); const hk = ckey(cell(mc.pc, mc.r, 0));
        if (mc.i !== 0 && mc.pc !== 0 && known(hk) && hk !== ckey(this.coord)) {
          let nr0 = 0;
          for (const e of m.row) {
            if (++nr0 > C) break; if (e.k !== hk || e.v < 0 || e.v === id) continue; const cur = this.occGet(hk); const lv = this.live.get(hk); const bn = this.born.get(hk);
            if (cur >= 0 && cur !== e.v && (lv === undefined || TICK - lv > K.LEASE_T) && (bn === undefined || TICK - bn > 16)) { this.setOcc(hk, e.v); this.noteS1(hk); news(); const hc = unck(hk); this.trace('L13-HEAD', id, hc, 'was=%d now=%d by=%d', cur, e.v, m.id); }
          }
        }
      }
      let nr = 0; for (const e of m.row) { if (++nr > C) break; hint(e.k, e.v); if (e.v >= 0 && e.age >= 0 && known(e.k)) this.childOf.set(e.k, e.age); }
      if (m.ck !== ak) { if (m.child >= 0) this.childOf.set(ak, m.child); else if (this.occGet(ak) < 0) this.childOf.delete(ak); }
      nr = 0; for (const kv of m.nbrs) { if (++nr > 8 * C) break; hint(kv.k, kv.v); }
      {
        const ob = this.byeAt.get(ok); const ht = this.healTry.get(ok);
        if (ob !== undefined && (TICK - ob <= K.LEASE_T || this.l13('L13.22')) && this.occGet(ok) < 0 && (ht === undefined || ht < ob)) {
          this.healTry.delete(ok); this.healOnly.delete(ok); this.healAt = -1000;
          if (this.coord.i !== 0 && this.l13('L13.5')) {
            let first = true; for (let j = 1; j < this.coord.i; j++) if (this.occGet(ckey(cell(this.coord.pc, this.coord.r, j))) >= 0) first = false;
            const top = this.l13('L13.22') && this.l13Top() !== null;
            if ((first && (this.rmWitness(H, -1) !== null || this.l13Top() !== null)) || top) this.heal(H);
          }
        } else if (this.l13('L13.5') && this.coord.i !== 0 && ok === ckey(cell(this.coord.pc, this.coord.r, 0)) && ob !== undefined && TICK - ob <= K.LEASE_T && this.occGet(ok) < 0 && !this.l1KidHeals(H)) {
          let first = true; for (let j = 1; j < this.coord.i; j++) if (this.occGet(ckey(cell(this.coord.pc, this.coord.r, j))) >= 0) first = false;
          if (first && this.rmWitness(H, -1)) this.heal(H);
        }
      }
      if (newBye) this.l13Meet(true);
    },
    // L13.18: a cell out of reach under a gone cell is gone.
    // C++: mesh_heal.inc:Seat::l13Condemn
    l13Condemn() {
      if (!this.hasCoord || this.state !== 3 || this.moving || this.coord.pc === 0) return;
      const id = this.id; const TICK = this.TICK;
      const H = this.l13Anchor(); if (!H) return; const chain = l13Chain(this, H); const nc = chain.length;
      const goneAbove = (l) => { if (l + 1 >= nc) return false; const wk = ckey(chain[l + 1]); if (this.occGet(wk) >= 0) return false; const em = this.l13EmptyAt.get(wk); const wb = this.byeAt.get(wk); return (em !== undefined && TICK - em <= 16) || (wb !== undefined && TICK - wb <= K.LEASE_T); };
      for (let l = 0; l < nc - 1; l++) {
        const k = ckey(chain[l]); const x = this.occGet(k);
        if (x < 0) { if (this.l13Condemned.has(k)) { if (goneAbove(l)) this.l13EmptyAt.set(k, TICK | 0); else this.l13Condemned.delete(k); } continue; }
        if (this.firstHandLive(k)) { this.l13Condemned.delete(k); continue; }
        if (x === id) continue; const df = this.f.fabricDialFails(id, x);
        const rested = this.callBook.rested(x, TICK);
        if (!((rested && df >= 1) || (df >= 2 && TICK - this.l13CrashAt <= 2 * K.LEASE_T))) continue;
        if (l === 0 && this.coord.i === 0 && TICK - this.lastAck < 60) continue;
        if (!goneAbove(l)) continue;
        this.trace('L13-CONDEMN', id, chain[l], 'was=%d lvl=%d fails=%d', x, l, this.f.fabricDialFails(id, x));
        this.occDrop(k, 'owner-unreach'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.byeAt.set(k, TICK | 0); this.l13EmptyAt.set(k, TICK | 0); this.l13Condemned.add(k);
      }
    },

    // ---- L14: fast media, slow tidy-up ----
    // Is my chain up broken: the anchor Coord when so, else null (C++: bool + Coord& anc).
    // C++: mesh_heal.inc:Seat::l14Branch
    l14Branch() {
      if (!this.hasCoord || this.state !== 3 || this.moving || this.coord.pc === 0) return null;
      const id = this.id; const TICK = this.TICK;
      let anc = null;
      if (this.coord.i === 0) anc = this.ownerCoord();
      else {
        anc = cell(this.coord.pc, this.coord.r, 0);
        if (this.l14Up < 0 || this.f.fabricLinkState(id, this.l14Up) !== LS_OPEN) for (let j = 1; j < this.coord.i; j++) { const k = ckey(cell(this.coord.pc, this.coord.r, j)); if (this.occGet(k) >= 0 && this.firstHandLive(k)) return null; }
      }
      if (!anc) return null; const ak = ckey(anc); const x = this.occGet(ak);
      if (x < 0) return anc;
      if (this.flapping(x)) return anc;   // L14.15: my anchor keeps closing my pc: it carries no branch of mine while it does
      if (this.coord.i === 0 && x === this.l14PcPeer && this.l14PcCut() && this.f.fabricLinkState(id, x) !== LS_OPEN) return anc;   // L14.10
      if (this.firstHandLive(ak)) return null;
      let heard = false; { const pb = this.pongBy.get(ak); heard = pb !== undefined && pb[0] === x && pb[1] >= this.seatedAt + 128; }
      return ((this.f.fabricLinkState(id, x) !== LS_OPEN || (heard && TICK - this.lastAck >= 40)) && TICK - this.lastAck >= 32) ? anc : null;
    },
    // C++: mesh_heal.inc:Seat::l14Uplink
    // L14.15 A SEAT THAT KEEPS CLOSING MY PC CARRIES NO BRANCH OF MINE: two closes of a pc I held open to x within a lease, each one x's
    // doing (another pc of mine held: the fabric tells me), and the last within a lease: x flaps to me. My own record, first-hand only.
    // C++: mesh_heal.inc:Seat::flapNote
    flapNote(x) {
      const TICK = this.TICK;
      if (this.flapLog.size >= 64) for (const [k, v] of this.flapLog) if (TICK - v[0] > K.LEASE_T) this.flapLog.delete(k);
      let it = this.flapLog.get(x); if (it === undefined) { it = [-100000, -100000]; this.flapLog.set(x, it); }
      it[1] = it[0]; it[0] = TICK | 0;
      if (this.flapping(x)) this.trace('L14.15-FLAP', this.id, null, 'peer=%d prev=%d', x, it[1]);
    },
    // C++: mesh_heal.inc:Seat::flapping
    flapping(x) { if (x < 0) return false; const f = this.flapLog.get(x); return f !== undefined && this.TICK - f[0] <= K.LEASE_T && f[0] - f[1] <= K.LEASE_T; },
    // L14.15.1 THE TRIAL WIDENS: while my anchor flaps, an uplink of mine is proven only when it stayed open through my anchor's last close.
    // Each close of my anchor that finds no uplink of mine proven widens my trial by one more uplink dial, held beside the first: the first
    // of them proven is my uplink, the rest are let go (L14.9).
    // C++: mesh_heal.inc:Seat::flapAnchorAt   (my anchor's last close, while it flaps to me; -100000 otherwise)
    flapAnchorAt() {
      if (!this.hasCoord || this.coord.pc === 0) return -100000;
      const anc = this.coord.i !== 0 ? cell(this.coord.pc, this.coord.r, 0) : this.ownerCoord(); if (!anc) return -100000;
      const a = this.occGet(ckey(anc)); if (!this.flapping(a)) return -100000; return this.flapLog.get(a)[0];
    },
    // C++: mesh_heal.inc:Seat::l14UpHeld
    l14UpHeld() { if (this.l14Up < 0 || this.f.fabricLinkState(this.id, this.l14Up) !== LS_OPEN) return false; const c = this.flapAnchorAt(); return c < 0 || (this.l14UpAt < c && this.TICK - c > K.LINK_DC_MAX); },   // (the closes of one flap all reach me within LINK_DC_MAX)
    // C++: mesh_heal.inc:Seat::l1415Let
    l1415Let(x, why) { this.trace('L14.15-LET', this.id, this.coord, 'to=%d why=%s', x, why); if (this.f.fabricLinkState(this.id, x) === LS_OPEN) { const u = newMsg('UNNEEDED'); u.id = this.id; u.tag = 5; this.emit(x, u); } },
    // C++: mesh_heal.inc:Seat::l1415Want
    l1415Want(fl) { return fl && !this.l14UpHeld() && this.l14Trial.length + (this.l14Up >= 0 ? 1 : 0) < this.l14TrialN; },
    // C++: mesh_heal.inc:Seat::l1415Trial
    l1415Trial(fl) {
      const id = this.id; const TICK = this.TICK;
      if (!fl) { for (const t of this.l14Trial) this.l1415Let(t[0], 'calm'); this.l14Trial.length = 0; this.l14TrialN = 1; this.l14TrialSeen = -100000; return; }
      for (let q = 0; q < this.l14Trial.length;) { const x = this.l14Trial[q][0]; const ls = this.f.fabricLinkState(id, x); if (ls === LS_OPEN || this.l14DialIn(x, this.l14Trial[q][1])) { q++; continue; } this.l14Failed.set(x, TICK | 0); this.trace('L14-FAIL', id, this.coord, 'to=%d ls=%d trial=1', x, ls); this.l14Trial.splice(q, 1); }
      if (this.l14Up < 0) for (let q = 0; q < this.l14Trial.length; q++) if (this.f.fabricLinkState(id, this.l14Trial[q][0]) === LS_OPEN) { this.l14Up = this.l14Trial[q][0]; this.l14UpAt = this.l14Trial[q][1]; this.trace('L14-UP', id, this.coord, 'to=%d trial=1', this.l14Up); this.l14Trial.splice(q, 1); break; }
      if (this.l14UpHeld()) { for (const t of this.l14Trial) this.l1415Let(t[0], 'held'); this.l14Trial.length = 0; this.l14TrialN = 1; return; }
      const c = this.flapAnchorAt();
      for (let q = 0; q < this.l14Trial.length; q++) {
        const x = this.l14Trial[q][0];
        if (this.f.fabricLinkState(id, x) === LS_OPEN && this.l14Trial[q][1] < c && TICK - c > K.LINK_DC_MAX) { if (this.l14Up >= 0) this.l1415Let(this.l14Up, 'swap'); this.l14Up = x; this.l14UpAt = this.l14Trial[q][1]; this.trace('L14-UP', id, this.coord, 'to=%d trial=held', x); this.l14Trial.splice(q, 1); for (const t of this.l14Trial) this.l1415Let(t[0], 'held'); this.l14Trial.length = 0; this.l14TrialN = 1; return; }
      }
      if (c !== this.l14TrialSeen && TICK - c > K.LINK_DC_MAX) { this.l14TrialN++; this.l14TrialSeen = c; }   // a close of my anchor found no uplink of mine proven (the close that made it a flapper too): one more at once
    },
    // C++: mesh_heal.inc:Seat::l14PcCut
    l14PcCut() { return this.l14PcDown >= 0 && (this.TICK - this.l14PcDown >= 32 || this.l2RowE2Down()); },
    // C++: mesh_heal.inc:Seat::l14PcWatch
    l14PcWatch() {
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.coord.i !== 0) return; const o = this.ownerCoord(); if (!o) return; const x = this.occGet(ckey(o)); if (x < 0) return;
      const open = this.f.fabricLinkState(this.id, x) === LS_OPEN;
      if (x !== this.l14PcPeer) { this.l14PcPeer = x; this.l14PcOpen = open; this.l14PcDown = -1; } else if (open) { this.l14PcOpen = true; this.l14PcDown = -1; } else if (this.l14PcOpen) { this.l14PcOpen = false; this.l14PcDown = this.TICK; }
    },
    // An uplink is a seat above me: one I now name in my own row, or in the tree under my row, is let go.
    // C++: mesh_heal.inc:Seat::l14Dialling
    l14Dialling() { return this.l14DialIn(this.l14Up, this.l14UpAt); },
    // C++: mesh_heal.inc:Seat::l14DialIn
    l14DialIn(x, at) { return x >= 0 && this.f.fabricLinkState(this.id, x) === LS_DIALING && this.TICK - at < 48; },
    // C++: mesh_heal.inc:Seat::l1412Below
    l1412Below(x) {
      if (x < 0 || !this.hasCoord || this.coord.pc === 0) return false;
      let k = 0; for (const [ek, ev] of this.occ) if (ev === x) { k = ek; break; } if (!k) return false;
      let c = unck(k); for (let g = 0; g < 32 && c.pc !== 0; g++) { if (c.pc === this.coord.pc && c.r === this.coord.r) return true; const o = FREE.ownerCoordOf(c); if (!o) break; c = o; }
      return false;
    },
    // C++: mesh_heal.inc:Seat::l53Enter
    // L53 THE DOOR CARRIES THE ROOM'S SOUND TO ITS KNOCKER. A seat that answers a knock is in the meeting by proof, and
    // the channel between it and the knocker is open. So the door itself carries the sound: a seated seat ships the
    // Stage (the room mix) to every seat that knocked at it from outside, over the door channel, for as long as that
    // door stands and its own channels are inside its budget (L14.1). The knocker plays it: while it seeks, through a
    // withdrawn placement and its take, and seated while the door still stands. No frame asks for the copy and none
    // ends it: the door's own laws (L15, L16) open and close the channel, as before. A seat hands the room on only when
    // its own cell feeds it: one that came in by the door is a NEWCOMER (l53New) until a link of its own cell does, and
    // a newcomer feeds nobody, so "fed" always leads back to the Stage. A seat that sat by a move is not a newcomer.
    l53Enter() { if (!this.f.fabricDoors()) return; this.l53New = true; this.l53At = -1; },
    // C++: mesh_heal.inc:Seat::l53AskHedge
    // L53.1 NO KNOCK WAITS ON A GREETER THAT MAY BE DEAD. A joiner sends its first ask to one greeter of the door's last
    // list, and the list names people who are away or gone as readily as people who are there. While no channel to a
    // greeter it asked this round is open, FHOP_DOOR_STALL after the ask (a dial that is going to open has opened by
    // then, FHOP.8.2) the same ask goes to one more greeter, in the list's order from the one asked, and again every
    // FHOP_DOOR_STALL. The first answer is its entry; a later door is closed (l16Gateway). A returner's proof rides its
    // one knock (L3.11.5): it is not hedged. The ask for a place (FIND) is not hedged: the door's sound already plays
    // while it waits.
    l53AskHedge() {
      const TICK = this.TICK, id = this.id;
      if (!this.f.fabricDoors() || this.state !== 1) return false;
      const tgt = this.gateway; if (tgt < 0) return false;
      if (this.lastReach >= this.retryAt || this.entryTerm()) return false;
      if (this.l53HedgeFor !== this.retryAt) { this.l53HedgeFor = this.retryAt; this.l53HedgeAt = TICK; this.l53Asked.length = 0; this.l53Empty.length = 0; this.l53Asked.push(tgt); }   // the stall counts from the tick I saw this round (retryAt may be backdated to hurry a retry)
      const emptied = (x) => this.l53Empty.includes(x);   // L53.2
      let allEmpty = this.l53Empty.length > 0; for (const a of this.l53Asked) if (!emptied(a)) { allEmpty = false; break; }
      if (!allEmpty && TICK - this.l53HedgeAt < K.FHOP_DOOR_STALL) return false;   // L53.2: every greeter I asked this round answered "no room yet": nothing to wait for
      const asked = (x) => this.l53Asked.includes(x);
      for (const a of this.l53Asked) if (!emptied(a) && this.f.fabricLinkOpen(id, a)) return false;   // (L53.2: an open door whose answer was empty promises nothing now)
      let x = -1;   // (never a channel I hold open: before its answer a joiner's open channels prove nobody)
      if (this.greetersAt >= 0 && TICK - this.greetersAt <= K.RELAY_TTL) { const n = this.lastGreeters.length; let at = 0; for (let q = 0; q < n; q++) if (this.lastGreeters[q] === tgt) at = q; for (let q = 1; q <= n && x < 0; q++) { const g = this.lastGreeters[(at + q) % n]; if (g >= 0 && g !== id && !asked(g)) x = g; } }
      if (x < 0) return false;
      this.l53HedgeAt = TICK; this.l53Asked.push(x); this.trace('L53-HEDGE', id, null, 'to=%d beside=%d st=%d', x, tgt, this.state);
      this.entNote(x); this.l16Ask.push(x); const w = newMsg('WHOHOME'); w.from = id; w.ttl = K.WHOHOME_HOPS; this.emit(x, w); return true;
    },
    // C++: mesh_heal.inc:Seat::l532Empty
    // L53.2 "NO ROOM YET" IS THAT DOOR'S ANSWER: THE ASK GOES ON TO THE NEXT GREETER AT ONCE. The door's list names a person who
    // stands between two places (just re-queued) as readily as one who sits. Their answer is empty: they have no room to hand out
    // and will answer when they sit (L16.16). An empty answer from a greeter I asked this round counts as that door's stall: the
    // same ask goes to the next greeter in the list's order, at once while every greeter I asked has answered so, bounded by the
    // list. The first answer that names a seat is my entry and the other doors close (l16Gateway).
    l532Empty(g, rnd) {
      const TICK = this.TICK, id = this.id;
      if (!this.f.fabricDoors() || g < 0 || g === id || !this.l16Ask.includes(g)) return;   // an answer to an ask of this round only
      if (!rnd) { this.l53Asked.length = 0; this.l53Empty.length = 0; if (this.gateway >= 0) this.l53Asked.push(this.gateway); this.l53HedgeAt = TICK; }
      this.l53HedgeFor = this.retryAt;   // the hedge round goes on under the hurried retry clock
      if (!this.l53Asked.includes(g)) this.l53Asked.push(g);
      if (!this.l53Empty.includes(g)) { this.l53Empty.push(g); this.trace('L53.2-EMPTY', id, null, 'from=%d asked=%zu', g, this.l53Asked.length); }
    },
    l14Uplink() {
      this.l14PcWatch();
      // SUB.13.10 A TURN SEAT'S SEAT LINK IS ITS UPLINK, wherever its cell is: its holder serves it as L14 serves a branch head while the link is
      // up on TURN (no L14.12, L14.14 or UNNEEDED: the link is not temporary). When the link goes (direct in place, lost, or I left the seat), the
      // uplink is dropped quietly (the pc is the seat link's, never an L14 dial of mine) and the plain law resumes.
      if (this.sub13Uplink()) return;
      this.l14UplinkPlain();
    },
    // C++: mesh_heal.inc:Seat::sub13Freed   (SUB.13.14: my seat link to x was let go for a free friend (both ends closed the pc knowingly, each alive): the pair is a
    // plain pair with no path from here, so the proof its closed channel gave (linkedBy) is forgotten: x's frames a friend carries count as for a neighbour I never held a pc with)
    sub13Freed(x) { const ks = []; for (const [k, v] of this.linkedBy) if (v === x) ks.push(k); for (const k of ks) this.linkedBy.delete(k); },
    // C++: mesh_heal.inc:Seat::sub13Uplink   (SUB.13.10: deep seats from l14Uplink, Section-1 seats from tickSection1: true while my seat link is my uplink)
    sub13Uplink() {
      const h = this.f.fabricSeatHolder(this.id);
      if (h >= 0) { if (this.l14Up !== h) { this.trace('SUB13-UPLINK', this.id, this.coord, 'to=%d was=%d', h, this.l14Up); this.l14Up = h; this.l14Hold = h; this.l14UpAt = this.TICK | 0; if (this.l14UpFirst < 0) this.l14UpFirst = this.TICK | 0; this.l14BackAt = -1; this.l14Failed.clear(); this.l14Refused.clear(); } return true; }
      if (this.l14Hold >= 0) { if (this.l14Up === this.l14Hold) { this.trace('SUB13-UPLINK-OFF', this.id, this.coord, 'was=%d', this.l14Up); this.l14Up = -1; this.l14UpFirst = -1; this.l14BackAt = -1; } this.l14Hold = -1; }
      return false;
    },
    // C++: mesh_heal.inc:Seat::l14UplinkPlain
    l14UplinkPlain() {
      if (this.l14Up >= 0 && this.l1412Below(this.l14Up)) { this.trace('L14.12', this.id, this.coord, 'was=%d', this.l14Up); const was = this.l14Up; this.l14Up = -1; if (this.f.fabricLinkState(this.id, was) === LS_OPEN) { const u = newMsg('UNNEEDED'); u.id = this.id; u.tag = 5; this.emit(was, u); } }
      const id = this.id; const TICK = this.TICK;
      let anc = this.l14Branch(); let cut = anc !== null; const anc50 = cut ? null : this.l50NoLink(); const bare = anc50 !== null; if (bare) { anc = anc50; cut = true; }   // L50.5
      if (cut) this.l14BackAt = -1; else if (this.l14Up >= 0 && this.l14BackAt < 0) this.l14BackAt = TICK;   // L14.14: past its lease the uplink stands until a link of mine has beaten since my anchor came back (D6c's clock)
      if (!cut) { this.l1415Trial(false); this.l14UpFirst = -1; if (this.l14Up >= 0 && ((TICK - this.l14UpAt >= K.LEASE_T && this.lkAnyAt >= this.l14BackAt) || this.f.fabricLinkState(id, this.l14Up) === LS_CLOSED)) { this.trace('L14-DOWN', id, this.coord, 'was=%d', this.l14Up); const was = this.l14Up; this.l14Up = -1; this.l14Failed.clear(); this.l14Refused.clear(); if (this.f.fabricLinkState(id, was) === LS_OPEN) { const u = newMsg('UNNEEDED'); u.id = id; u.tag = 5; this.emit(was, u); } } return; }   // L14.9: the uplink I let go is asked closed on the spot, marked as a released uplink (tag 5): the head served it on my word alone and would otherwise hold the pc through L22's settle and ask, ten ticks past the lease
      const fl = this.flapAnchorAt() > -100000;
      if (this.l14Up >= 0) { const ls = this.f.fabricLinkState(id, this.l14Up); if (ls !== LS_OPEN && !this.l14Dialling()) { this.l14Failed.set(this.l14Up, TICK | 0); this.l14Refused.delete(this.l14Up); this.trace('L14-FAIL', id, anc, 'to=%d ls=%d', this.l14Up, ls); this.l14Up = -1; } }
      this.l1415Trial(fl);   // L14.15.1
      if (this.l14Up >= 0 && !this.l1415Want(fl)) return;
      let any = this.l13Mass() || bare; if (!any) { for (const b of this.byeIds.values()) if (TICK - b <= K.LEASE_T) { any = true; break; } for (const t of this.l13DownAt) if (TICK - t <= K.LEASE_T) { any = true; break; } if (TICK - this.lastAck >= 40 || this.l14PcCut() || this.flapping(this.occGet(ckey(anc)))) any = true; }
      let ancBye = -1; { const ab = this.byeAt.get(ckey(anc)); if (ab !== undefined && TICK - ab <= K.LEASE_T && this.occGet(ckey(anc)) < 0) { any = true; ancBye = ab; } }
      if (!any || (this.l14Up < 0 && TICK - this.l14UpAt < (this.l14Refused.size > 0 ? 2 : 8))) return;
      const l13Closed = (x) => { for (let q = 0; q < this.l13DownAt.length; q++) if (this.l13DownPeer[q] === x && TICK - this.l13DownAt[q] <= K.LEASE_T) return true; return false; };   // a loss of x this lease
      const closed = (x) => this.f.fabricLinkState(id, x) === LS_CLOSED || l13Closed(x);
      const cand = []; const push = (x, k, listed = false) => {
        if (x < 0 || x === id || x === this.l14Up || this.l14FailedNow(x) || this.flapping(x) || this.l14Trial.some((t) => t[0] === x) || this.noChan.has(x) || (listed ? l13Closed(x) : closed(x)) || (this.l14PcDown >= 0 && x === this.l14PcPeer)) return; if (k && this.byeAt.has(k) && !this.firstHandLive(k)) return;
        if (k) { const c = unck(k); if (c.pc === this.coord.pc && c.r === this.coord.r) return; if (c.pc !== 0 && pcDepth(c.pc) >= pcDepth(this.coord.pc) && !(this.coord.i === 0 && c.pc === anc.pc && c.r === anc.r)) return; }
        for (const c of cand) if (c === x) return; cand.push(x);
      };
      let broke = -1; { for (const b of this.byeIds.values()) if (b > broke) broke = b; for (const t of this.l13DownAt) if (t > broke) broke = t; if (TICK - this.lastAck >= 40 && this.lastAck > broke) broke = this.lastAck; if (ancBye > broke) broke = ancBye; if (this.l14PcDown > broke) broke = this.l14PcDown; }
      if (bare && this.lastAck > broke) broke = this.lastAck;   /* L50.5: the knock first */
      const fresh = this.greetersAt >= broke && TICK - this.greetersAt <= K.RELAY_TTL && this.lastGreeters.length > 0;
      if (!fresh) { if (TICK - this.l13KnockAt >= 32) { this.l13KnockAt = TICK | 0; this.emitRelay(this.genKey, false); this.trace('L14-KNOCK', id, anc, 'stale'); } }   // L50.5
      // L50.5: the seats the ask could not reach are the door's to name: a decliner's referrals first (L14.3), then the door's greeters
      for (const r of this.l14Refer) { let rk = 0; for (const [ek, ev] of this.occ) if (ev === r) { rk = ek; break; } if (rk) { const c = unck(rk); if (c.pc === this.coord.pc && c.r === this.coord.r) continue; } push(r, 0); } this.l14Refer.length = 0;
      if (fresh) { const n = this.lastGreeters.length; for (let q = 0; q < n; q++) push(this.lastGreeters[(q + id) % n], 0, true); }   // L14.13: a greeter the door lists now is live by the relay's word
      if (fl) { const a = [], b = []; for (const x of cand) { const f = this.flapLog.get(x); (f === undefined || TICK - f[0] > K.LEASE_T ? a : b).push(x); } cand.length = 0; for (const x of a) cand.push(x); for (const x of b) cand.push(x); }   // L14.15: while my anchor flaps, a seat that closed a pc of mine under me this lease is tried after every seat that did not
      if (cand.length === 0) { return; }
      for (let q = 0; q < cand.length; q++) {
        const x = cand[q]; const ref = [];
        if (!this.f.fabricDialUplink(id, x, ref, -1)) {
          this.l14Failed.set(x, TICK | 0); this.l14Refused.add(x); this.trace('L14-FAIL', id, anc, 'to=%d ls=refused', x);
          let at = q + 1;
          for (const r of ref) {
            if (r === id || this.l14FailedNow(r) || this.noChan.has(r) || closed(r)) continue; let dup = false; for (const c of cand) if (c === r) { dup = true; break; } if (dup) continue;
            let rk = 0; for (const [ek, ev] of this.occ) if (ev === r) { rk = ek; break; } if (rk) { const c = unck(rk); if (c.pc === this.coord.pc && c.r === this.coord.r) continue; } cand.splice(at, 0, r); at++;
          }
          continue;
        }
        if (this.l14Up >= 0) { this.l14Trial.push([x, TICK | 0]); this.trace('L14.15-TRIAL', id, anc, 'to=%d n=%d', x, this.l14TrialN); if (this.l1415Want(fl)) continue; return; }
        this.l14Up = x; this.l14UpAt = TICK | 0; if (this.l14UpFirst < 0) this.l14UpFirst = TICK | 0; this.l14Refused.clear(); this.trace('L14-UP', id, anc, 'to=%d cands=%zu', x, cand.length); if (this.l1415Want(fl)) continue; return;
      }
      if (this.l14Up < 0) this.l14UpAt = TICK | 0;
    },
    // L13.4: the top of a chain first; the Coord, or null.
    // C++: mesh_heal.inc:Seat::l13Top
    l13Top() {
      if (!this.l13('L13.4') || !this.hasCoord || this.state !== 3 || this.coord.pc === 0) return null;
      const TICK = this.TICK;
      const H = this.l13Anchor(); if (!H) return null; const chain = l13Line(H); const nc = chain.length;
      if (this.l13('L13.5') && this.coord.i === 0 && H.i !== 0 && !this.hasChildren()) {
        const hk = ckey(H), rk = ckey(cell(H.pc, H.r, 0)); const hb = this.byeAt.get(hk), rb = this.byeAt.get(rk), ch = this.childOf.get(rk);
        if (this.occGet(hk) < 0 && hb !== undefined && TICK - hb <= K.LEASE_T && this.occGet(rk) < 0 && rb !== undefined && TICK - rb <= K.LEASE_T && (ch === undefined || ch < 0)) {
          let first = true; for (let j = 1; j < H.i; j++) if (this.occGet(ckey(cell(H.pc, H.r, j))) >= 0) first = false; const e = this.l13EmptyAt.get(rk);
          if (first && e !== undefined && TICK - e <= 16 && this.rmWitness(cell(H.pc, H.r, 0), -1)) return cell(H.pc, H.r, 0);
        }
      }
      for (let l = nc - 1; l > 0; l--) {
        const k = ckey(chain[l]); const rep = this.ownDeadBy < 0 && this.ownDeadCk === k && TICK - this.ownDeadAt <= K.L9_PULL * 2 && this.ownVouchAt < this.ownDeadAt && !this.firstHandLive(k) && (this.occGet(k) < 0 || this.occGet(k) === this.ownDeadId) && this.u2Id >= 0 && TICK - this.u2AckAt <= K.L9_PULL * 2;   // L13.44.2: my backup owner's fresh report is the ring's word
        const b = this.byeAt.get(k); if (!rep && (b === undefined || TICK - b > K.LEASE_T || this.occGet(k) >= 0)) continue;
        let below = true; for (let j = 0; j < l; j++) { const kj = ckey(chain[j]); const bj = this.byeAt.get(kj); if (!(bj !== undefined && this.occGet(kj) < 0)) below = false; if (j > 0) { const ej = this.l13EmptyAt.get(kj); if (ej === undefined || TICK - ej > 16) below = false; } } if (!below) continue;
        if (!rep) { const e = this.l13EmptyAt.get(k); if (e === undefined || TICK - e > 16) { this.l13Meet(true); continue; } const se = this.l13SentAt.get(k); if (se !== undefined && e <= se) { this.l13Meet(true); continue; } }
        if (this.rmWitness(chain[l], -1)) return chain[l];
      }
      return null;
    },

    // ---- L13.7: rows densify now ----
    // C++: mesh_heal.inc:Seat::l13RowBelow
    l13RowBelow(k) {
      { const hc = this.l13HeirCallAt.get(k); if (hc !== undefined && this.TICK - hc <= K.LEASE_T) return true; }
      let since = -1, vac = false; { const b = this.byeAt.get(k); if (b !== undefined) since = b; const v = this.l13VacAt.get(k); if (v !== undefined && v >= since) { since = v; vac = true; } }
      if (since < 0 || vac) return false;
      const bk = this.l13ByeKids.get(k); if (bk !== undefined && bk[0] === 0 && bk[1] >= since) return false;
      if (this.l13('L13.21') && this.TICK - since > K.LEASE_T) return false;
      return true;
    },
    // C++: mesh_heal.inc:Seat::rowPull
    rowPull() {
      if (!this.l13('L13.7') || !this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.coord.i !== 0 || this.moving || this.TICK - this.seatedAt < 16) return;
      const id = this.id; const TICK = this.TICK;
      { const oc = this.ownerCoord(); if (oc) { const ok = ckey(oc); if (this.occGet(ok) < 0 || (!this.firstHandLive(ok) && TICK - this.lastAck > 16)) return; } }
      if (TICK - this.l9PullAt < K.L9_PULL) return;
      const ks = []; if (this.hasChildren()) ks.push(id);
      for (let j = 1; j < C; j++) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k)) continue; const kf = this.kidful.get(k); const kid = (kf !== undefined && kf) || this.hasDownChild(c); if (kid) ks.push(x); }
      if (ks.length === 0) return;
      const wait = 8 * pcDepth(this.coord.pc); let any = false;
      for (let j = 1; j < C; j++) {
        const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c);
        if (this.occGet(k) >= 0 || this.softSitting(k) || this.sitting.has(k) || this.hasDownChild(c) || this.occGet(ckey(down(c))) >= 0) continue;
        let since = -1; { const b = this.byeAt.get(k); if (b !== undefined && (TICK - b <= K.LEASE_T || this.l13('L13.21'))) since = b; const v = this.l13VacAt.get(k); if (v !== undefined && TICK - v <= K.LEASE_T && v > since) since = v; }
        if (since < 0 || TICK - since < wait) continue;
        if (this.l13RowBelow(k)) { const hc = this.l13HeirCallAt.get(k); const co = this.childOf.get(k); this.trace('ROW-PULL-HOLD', id, c, 'since=%lld call=%d childOf=%d', since, hc === undefined ? -1 : hc, co === undefined ? -2 : co); continue; }
        const p = this.l9PullCell.get(k); if (p !== undefined && TICK - p < K.CONFIRM_TTL) continue;
        const pn = ins(this.l9PullN, k, () => 0); this.l9PullN.set(k, (pn + 1) >>> 0); const n = pn | 0; const x = ks[n % ks.length];
        const nb = []; const ol = ownedLinks(c); const nl = ol.length; for (let q = 0; q < nl; q++) { const y = (ckey(ol[q]) === ckey(this.coord)) ? id : this.occGet(ckey(ol[q])); if (y >= 0) nb.push({ k: ckey(ol[q]), v: y }); }
        if (!this.rmName(c, -1, nb)) continue;
        { const b = this.byeAt.get(k); const v = this.l13VacAt.get(k); this.l9PullCell.set(k, TICK | 0); any = true; this.trace('ROW-PULL', id, c, 'via=%d n=%d bye=%d vac=%d dep=%d', x, n, b === undefined ? -1 : b, v === undefined ? -1 : v, this.l12DepartAt); }
        if (x === id) { this.findLeaf(c, nb, 0, 12); } else { this.emit(x, this.massMsg(flMsg(c, nb, 0, 12))); }
      }
      if (any) { this.l9PullAt = TICK | 0; if (this.coord.pc !== 0 && this.coord.i === 0) this.phoneHome(false); }
    },
    // L13.8: the owner pulls at the lease.
    // C++: mesh_heal.inc:Seat::ownerPull
    ownerPull() {
      if (!this.l13('L13.8') || !this.hasCoord || this.state !== 3 || this.moving) return;
      const id = this.id; const TICK = this.TICK;
      { const dk0 = ckey(down(this.coord)); const p = this.l9PullCell.get(dk0); if (p !== undefined && TICK - p < 2 * K.CONFIRM_TTL) return; }
      if (TICK - this.l13OwnerPullAt < K.CONFIRM_TTL) return;
      const d = down(this.coord); const dk = ckey(d);
      { const x = this.occGet(dk); if (x >= 0) { const pb = this.pongBy.get(dk); if (this.firstHandLive(dk) || (pb !== undefined && pb[0] === x && pb[1] >= this.seatedAt)) return; } }
      if (this.softSitting(dk) || this.sitting.has(dk)) return;
      if (TICK - this.seatedAt < K.LEASE_T + 16) return;
      if (this.rowLedgerAt >= 0 && TICK - this.rowLedgerAt < K.LEASE_T) return;
      { const b = this.byeAt.get(dk); if (b !== undefined && TICK - b <= K.LEASE_T) return; }
      let heirs = false; for (let j = 1; j < C; j++) { const k = ckey(cell(d.pc, d.r, j)); const c = this.childOf.get(k); if (c !== undefined && c >= 0 && this.occGet(k) < 0) heirs = true; }
      { const c = this.childOf.get(dk); if (c !== undefined && c >= 0) { const pb = this.pongBy.get(dk); if (pb !== undefined && pb[1] >= this.seatedAt) return; } }
      if (!heirs) {
        const hc = this.l13HeirCallAt.get(dk); if (hc !== undefined && TICK - hc <= K.LEASE_T) return;
        let filler = -1; for (let j = C - 1; j >= 1; j--) { const k = ckey(cell(d.pc, d.r, j)); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k)) continue; const c = unck(k); if (this.hasDownChild(c)) continue; const kf = this.kidful.get(k); if (kf !== undefined && kf) continue; const pb = this.pongBy.get(k); const heard = this.firstHandLive(k) || (pb !== undefined && pb[0] === x && TICK - pb[1] <= K.LEASE_T); if (!heard) continue; filler = x; break; }
        if (filler < 0) { return; }
        const nb = []; nb.push({ k: ckey(this.coord), v: id }); { const ol = ownedLinks(d); const nl = ol.length; for (let q = 0; q < nl; q++) { const k = ckey(ol[q]); if (k === ckey(this.coord)) continue; const x = this.occGet(k); if (x >= 0 && x !== id && x !== filler) nb.push({ k, v: x }); } }
        if (!this.rmName(d, -1, nb)) { this.trace('OWNER-PULL-NOWIT', id, d, 'mate'); return; }
        this.l13OwnerPullAt = TICK | 0; this.l9PullCell.set(dk, TICK | 0); this.trace('OWNER-PULL', id, d, 'mate=%d', filler);
        this.emit(filler, flMsg(d, nb, 0, 0)); return;
      }
      this.trace('OWNER-PULL-TRY', id, d, 'seated=%lld', TICK - this.seatedAt);
      const ks = [];
      if (this.coord.pc === 0) { for (let q = 0; q < C * C; q++) { const cc_ = cell(0, Math.floor(q / C), q % C); const k = ckey(cc_); if (k === ckey(this.coord)) continue; const x = this.occGet(k); if (x < 0 || x === id) continue; const kf = this.kidful.get(k); const ch = this.childOf.get(k); if ((kf !== undefined && kf && this.firstHandLive(k)) || (ch !== undefined && ch >= 0)) ks.push(x); } }
      else { for (let j = 1; j < C; j++) { const c = cell(this.coord.pc, this.coord.r, j); const k = ckey(c); const x = this.occGet(k); if (x < 0 || x === id || this.translost.has(k)) continue; const kf = this.kidful.get(k); if ((kf !== undefined && kf) || this.hasDownChild(c)) ks.push(x); } }
      if (ks.length === 0) { this.trace('OWNER-PULL-NOSRC', id, d, '-'); return; }
      const nb = []; nb.push({ k: ckey(this.coord), v: id }); for (let j = 1; j < C; j++) { const k = ckey(cell(d.pc, d.r, j)); const x = this.occGet(k); if (x >= 0 && x !== id) nb.push({ k, v: x }); }
      if (!this.rmName(d, -1, nb)) { this.trace('OWNER-PULL-NOWIT', id, d, '-'); return; }
      this.l13OwnerPullAt = TICK | 0; this.l9PullCell.set(dk, TICK | 0); const pn = ins(this.l9PullN, dk, () => 0); this.l9PullN.set(dk, (pn + 1) >>> 0); const n = pn | 0; const x = ks[n % ks.length]; this.trace('OWNER-PULL', id, d, 'via=%d', x);
      this.emit(x, this.massMsg(flMsg(d, nb, this.coord.pc === 0 ? 2 * (C - 1) : 0, 12)));
    },
    // L14 (page-adapter 4.5/4.6): the far end of a head's uplink offer decides from its own state.
    // C++: mesh_heal.inc:Seat::l14Offer
    l14Offer(m) {
      const h = m.id; if (h < 0 || h === this.id || this.dead) return;
      const v = m.tag === 1 ? 0 : this.f.fabricUpTake(this.id, h);
      if (v === 0) {
        if (this.l14Served.size > 64) { for (const [x] of [...this.l14Served]) { const ls = this.f.fabricLinkState(this.id, x); if (ls !== LS_OPEN && ls !== LS_DIALING) this.l14Served.delete(x); } }
        this.l14Served.set(h, this.TICK | 0); return;
      }
      const ref = [];
      if (v === 2 && this.hasCoord && this.state === 3) { const rc = this.rosterCells(); for (let j = 0; j < C; j++) { const k = ckey(rc[j]); const y = this.occGet(k); if (y < 0 || y === this.id || y === h || !this.firstHandLive(k)) continue; ref.push(y); } }
      this.f.fabricUpDecline(this.id, h, ref);
    },
    // C++: mesh_heal.inc:Seat::l14Declined
    l14Declined(m) {
      const x = m.id; if (x < 0 || x === this.id) return;
      this.dials.failed(x, this.TICK, false); this.l14Failed.set(x, this.TICK | 0); this.l14Refused.add(x); this.trace('L14-FAIL', this.id, null, 'to=%d ls=declined refer=%zu', x, m.list.length);
      for (const r of m.list) if (r >= 0 && r !== this.id) this.l14Refer.push(r); if (this.l14Refer.length > 16) this.l14Refer.splice(0, this.l14Refer.length - 16);
      if (this.l14Up === x) this.l14Up = -1; for (let q = 0; q < this.l14Trial.length; q++) if (this.l14Trial[q][0] === x) { this.l14Trial.splice(q, 1); break; }
    },

    // C++: mesh_heal.inc:Seat::l50Ask
    // L50: a deep seat whose anchor does not carry asks for its link up over every link it still holds.
    l50Ask() {
      const id = this.id, TICK = this.TICK;
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.moving || TICK - this.seatedAt < K.L9_LONE || TICK - this.l50AskAt < 2 * K.L9_LONE) return;
      if (this.l14Up >= 0 && this.l14Dialling()) return;   // a stand-in's pc is on its way: the ask goes over it when it opens
      const anc = this.coord.i !== 0 ? { pc: this.coord.pc, r: this.coord.r, i: 0 } : this.ownerCoord(); if (!anc) return;
      const ak = ckey(anc); if (!(this.occGet(ak) < 0 || TICK - this.lastAck >= K.L9_LONE) || this.softSitting(ak)) return;   // L50.1
      const ps = this.l50Links(); if (ps.length === 0) return;
      this.l50AskAt = TICK | 0; const pn = this.probeNote(ak), sq = ++this.w.lv.RSEQ;
      for (const g of ps) { const r = newMsg('ROUTE'); r.target = cc(anc); r.asker = id; r.tag = 5; r.ttl = K.L50_HOPS; r.via = id; r.pseq = sq; r.pn = pn; r.ck = ckey(this.coord); this.l50Send(g, r); }
      this.trace('L50-ASK', id, anc, 'links=%d', ps.length);
    },

    // C++: mesh_heal.inc:Seat::l50Heard
    // L50.3: a seat hears one ask of one asker per two beats (the same send come round again, or a flood under one name).
    l50Heard(m) {
      const rk = hash.hmix(hash.hmixId(hash.H_INIT, m.asker), 5);
      const rs = this.routeSeen.get(rk); if (rs !== undefined && this.TICK - rs <= K.L9_LONE) return true;
      if (this.routeSeen.size >= 16) {
        for (const [k, v] of this.routeSeen) if (this.TICK - v > K.L191_HOLD) this.routeSeen.delete(k);
        if (this.routeSeen.size >= 256) { for (const k of this.routeSeen.keys()) { this.routeSeen.delete(k); break; } }
      }
      this.routeSeen.set(rk, this.TICK); return false;
    },

    // C++: mesh_heal.inc:Seat::l50Hear
    l50Hear(m) {
      const id = this.id, TICK = this.TICK;
      if (!this.hasCoord || this.state !== 3 || m.asker < 0 || m.asker === id || !m.ck || !FREE.cellOk(m.ck) || m.ck === ckey(this.coord) || this.l50Heard(m)) return;
      const tk = ckey(m.target);
      if (m.from >= 0 && m.from !== id) { if (!this.l50From.has(m.asker) && this.l50From.size >= 64) { for (const k of this.l50From.keys()) { this.l50From.delete(k); break; } } this.l50From.set(m.asker, m.from); }   // the way back for the answers
      if (pcDepth(this.coord.pc) > pcDepth(unck(m.ck).pc)) return;   // a seat under the asker hangs on the same cut
      if (tk === ckey(this.coord)) {   // (a) I sit in the cell it names
        if (this.ownedLinkCell(m.ck) && this.occGet(m.ck) < 0) { this.setOcc(m.ck, m.asker); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = id; this.emit(m.asker, h); return; }
        const r = newMsg('ROUTED'); r.tag = 1; r.target = cc(m.target); r.id = id; r.pn = m.pn; r.asker = m.asker; this.l50Back(r, m.asker); return;
      }
      { const ideal = this.nextHopCoord(m.target);   // (b) I sit beside that cell and hold its goodbye
        if (ideal && ckey(ideal) === tk && this.occGet(tk) < 0 && !this.softSitting(tk)) {
          const ob = this.byeAt.get(tk);
          if ((ob !== undefined && TICK - ob <= K.LEASE_T) || this.translostConfirmed(tk)) { const g = newMsg('E1STATE'); g.tag = 3; g.id = id; g.oCk = tk; g.owner = m.asker; g.ck = m.ck; this.l50Back(g, m.asker); }
        } }
      const ac = unck(m.ck);
      { const cut = this.coord.pc !== 0 && this.l14Branch() !== null && !(this.l14Up >= 0 && this.f.fabricLinkState(id, this.l14Up) === LS_OPEN);   // L14.4
        if (!cut && !this.l14Served.has(m.asker) && pcDepth(this.coord.pc) < pcDepth(ac.pc) && this.f.fabricUpTake(id, m.asker) === 0) { const r = newMsg('ROUTED'); r.tag = 5; r.target = cc(m.target); r.id = id; r.pn = m.pn; r.asker = m.asker; this.l50Back(r, m.asker); this.trace('L50-OFFER', id, this.coord, 'to=%d', m.asker); } }   // (c)
      if (m.ttl <= 1) return;
      if (this.coord.pc === ac.pc && this.coord.r === ac.r) { for (const g of this.l50Links()) if (g !== m.from && g !== m.asker) { const f = msg.clone(m); f.ttl = m.ttl - 1; f.via = id; this.l50Send(g, f); } return; }   // (d) the asker's own row hands it to every link it holds
      { const nh = this.nextHopToward(m.target, m.via); if (nh >= 0 && nh !== m.from && nh !== m.asker) { const f = msg.clone(m); f.ttl = m.ttl - 1; f.via = id; this.emit(nh, f); } }   // (d) any other seat passes it one hop toward the named cell
    },

    // C++: mesh_heal.inc:Seat::l50Offer
    // L50.4: the first offer wins.
    l50Offer(m) {
      const id = this.id, TICK = this.TICK;
      if (m.asker >= 0 && m.asker !== id) { if (m.id >= 0 && m.id !== id && m.from >= 0) this.f.fabricOfferVia(id, m.id, m.from); this.l50Back(m, m.asker); return; }   // an offer on its way back to the asker; the dial that answers it comes back through me (L50.4.1.1)
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.moving || m.id < 0 || m.id === id || !this.probeAsked(ckey(m.target), m.pn)) return;
      if (this.l14Up >= 0 || this.l14FailedNow(m.id)) return;
      const anc = this.coord.i !== 0 ? { pc: this.coord.pc, r: this.coord.r, i: 0 } : this.ownerCoord(); if (!anc || ckey(anc) !== ckey(m.target)) return;
      if (!(this.occGet(ckey(anc)) < 0 || TICK - this.lastAck >= K.L9_LONE)) return;
      { const ref = []; if (!this.f.fabricDialUplink(id, m.id, ref, m.from)) return; }   // L50.4.1: over the pc the offer came by
      this.l14Up = m.id; this.l14UpAt = TICK | 0; if (this.l14UpFirst < 0) this.l14UpFirst = TICK | 0; this.l14Refused.clear(); this.trace('L14-UP', id, anc, 'to=%d ask=1', m.id);
    },

    // C++: mesh_heal.inc:Seat::l50Back
    // L50.3: an answer goes back the way the ask came, hop by hop.
    l50Back(m, to) {
      const id = this.id;
      if (to < 0 || to === id) return false;
      if (!this.w.lv.LINKMODEL || this.f.fabricLinkState(id, to) === LS_OPEN) { this.l50Send(to, m); return true; }
      const f = this.l50From.get(to); if (f === undefined || f === to || this.f.fabricLinkState(id, f) !== LS_OPEN) return false;
      this.l50Send(f, m); return true;
    },

    // C++: mesh_heal.inc:Seat::l50Send
    // L50.3.1: a frame of the ask rides the pc it is sent on (an emit picks the path from the view, and a claimant of a
    // contested cell is viewed there under its rival's name: the answers landed on the rival).
    l50Send(to, m) {
      if (!this.w.lv.LINKMODEL) { this.emit(to, m); return; }
      const mm = msg.clone(m); mm.sr = this.sr; this.f.fabricCallFrame(this.id, to, mm);
    },

    // C++: mesh_heal.inc:Seat::l50Links
    // The links I hold: my open pcs under the link model; on the parent fabric the seats my cell's roles name.
    l50Links() { if (this.w.lv.LINKMODEL) return this.f.fabricOpenPeers(this.id); const out = []; this.linkPeers(out); return out; },

    // C++: mesh_heal.inc:Seat::l50NoLink
    // L50.5: my anchor does not carry and no pc of mine carries anything: the door is next. Returns the anchor, or null.
    l50NoLink() {
      const id = this.id, TICK = this.TICK;
      if (!this.w.lv.LINKMODEL) return null;
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0 || this.moving || TICK - this.seatedAt < K.L9_LONE) return null;
      const anc = this.coord.i !== 0 ? { pc: this.coord.pc, r: this.coord.r, i: 0 } : this.ownerCoord(); if (!anc) return null;
      const ak = ckey(anc); if (!(this.occGet(ak) < 0 || TICK - this.lastAck >= K.L9_LONE) || this.softSitting(ak)) return null;
      for (const p of this.f.fabricOpenPeers(id)) if (this.f.fabricLinkCarries(id, p)) return null;
      return anc;
    },

    // LAW L13.7.1 A HOME PULL CARRIES ITS PULLER'S MASS WORD: every pull (FINDLEAF tag 12) says whether its sender sees a mass leave, as MEET does
    // C++: mesh_heal.inc (m.mass=l13Mass() at each tag-12 FINDLEAF)
    massMsg(m) { m.mass = this.l13Mass(); return m; },
    // LAW L1.8 A DROPPED HEAL IS RETRIED: a heal() that a guard dropped for a home hole whose goodbye I hold is called again when the guard lapses (once per lapse)
    // C++: mesh_heal.inc:Seat::l1d8Tick
    l1d8Tick() {
      if (this.l1d8Due.size === 0) return; const TICK = this.TICK; const due = []; for (const [k, v] of this.l1d8Due) if (TICK >= v) due.push(k);
      for (const k of due) { this.l1d8Due.delete(k); const b = this.byeAt.get(k); if (b === undefined || TICK - b > K.LEASE_T || this.occGet(k) >= 0 || !this.hasCoord || this.state !== 3 || this.moving) continue; this.heal(unck(k)); }
    },
    // LAW L1.7 AN ORDER GIVEN TO A SEAT THAT THEN SAYS GOODBYE IS THE GIVER'S AGAIN: the last leaf order (FINDLEAF for a hole, not a pull) I gave to one seat;
    // its goodbye within CONFIRM_TTL, my view of the hole as it was when the order went: I act again at once
    // C++: mesh_heal.inc:Seat::l1d7Note
    l1d7Note(to, m) {
      if (to < 0 || to === this.id || m.tag === 12 || !this.hasCoord || this.state !== 3) return;
      const o = this.l1d7o; o.on = true; o.hk = ckey(m.hole); o.nb = kvs(m.nbrs); o.ttl = m.ttl; o.tag = m.tag; o.hop = this.l1d7Hop; o.fo = m.fo; o.foAt = m.foAt; o.foL = m.foL; o.to = to; o.at = this.TICK | 0; o.occ = this.occGet(o.hk);
    },
    // C++: mesh_heal.inc:Seat::l1d7Bye
    l1d7Bye(x) { if (!this.l1d7o.on || this.l1d7o.to !== x || x < 0 || this.TICK - this.l1d7o.at > K.CONFIRM_TTL || !this.hasCoord || this.state !== 3) return; this.l1d7Go = 1; this.f.wake(this.id); },
    // C++: mesh_heal.inc:Seat::l1d7Run
    l1d7Run() {
      if (!this.l1d7Go) return; this.l1d7Go = 0; const o = Object.assign({}, this.l1d7o); this.l1d7o.on = false;
      const id = this.id, TICK = this.TICK;
      if (TICK - o.at > K.CONFIRM_TTL || !this.hasCoord || this.state !== 3 || this.moving || this.occGet(o.hk) !== o.occ || this.translost.has(o.hk)) return;   // my view of the hole is what it was when the order went
      const hole = unck(o.hk); const age = (TICK - o.at) | 0;
      if (this.coord.i === 0) { const oc = this.ownerCoord(); if (oc && ckey(oc) === o.hk) { this.healTry.delete(o.hk); this.healAt = -100000; this.trace('L1.7-AGAIN', id, hole, 'hole to=%d age=%d head', o.to, age); return; } }   // the head's own vertical choice again, the lock cleared
      this.trace('L1.7-AGAIN', id, hole, 'hole to=%d age=%d leaf', o.to, age);
      const sv = this.flCur, sva = this.flCurAt, svl = this.flCurL; this.flCur = o.fo; this.flCurAt = o.foAt; this.flCurL = o.foL; this.l1d7Hop = o.hop; this.findLeaf(hole, kvs(o.nb), o.ttl, o.tag, o.hop); this.l1d7Hop = -1; this.flCur = sv; this.flCurAt = sva; this.flCurL = svl;
    },
  });

  // (1ULL<<50) | hmix64(hmixId(H_INIT, x), ckey(hole)): (hole, x) as a 32-bit hash under bit 50 (no ckey has it)
  // C++: mesh_heal.inc:Seat::findLeaf
  function l9FwdKey(k, x) { return 2 ** 50 + hash.hmix64(hash.hmixId(hash.H_INIT, x), k); }

  const api = { l922Seat, l922Ok, l1RowEmpty, l1HeirFailed, l1RightCell, l1ColCell, l9RoomAllHome, l9PullSmall, l9PullHold, l1MoverCell, l1HasMover, rmWitCells, l13Ring, l13Witness, l13Chain, l13Line, L13_CHAIN_MAX, l9FwdKey };
  GifOS.meshHeal = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
