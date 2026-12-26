/*
 * mltail.js: L33 the multi-level tail: door and row gates (C++: mesh_mltail.inc). Methods only, added to the Seat; callees other units define are called by name on the Seat.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const { Seat } = req('./seat.js', 'meshSeat');
  const C_ = req('./consts.js', 'meshConsts');
  const topo = req('./topo.js', 'meshTopo');
  const K = C_.consts;
  const { ckey, unckey, down, C } = topo;
  const LS_OPEN = C_.enums.LS_OPEN;

  // The C++ passes ~0ULL (all 64 bits set) to l33MateArm to mean "the sweep's own dials". As a JS number that
  // is 2^64 (the nearest double); callers pass NONE_KEY.
  const NONE_KEY = 18446744073709551615;

  Seat.unit('mesh_mltail.inc', {
    // C++: mesh_mltail.inc:Seat::l33NoAdmitter
    l33NoAdmitter(t, j, admRowHeld) {
      if (!admRowHeld) return false;
      const adm = (j > 0) ? { pc: 0, r: t, i: 0 } : { pc: 0, r: (t - 1 + C) % C, i: 0 };
      const ak = ckey(adm);
      if (this.hasCoord && ckey(this.coord) === ak) return false;
      return (this.occGet(ak) < 0 || this.l13MateGone(ak)) && !this.softSitting(ak);   // L33.1.1: an admitter the same evidence reads gone (L13.33/L13.36) is no admitter either
    },

    // C++: mesh_mltail.inc:Seat::l33HeirCalled
    l33HeirCalled(k) {
      const hc = this.l13HeirCallAt.get(k);
      return hc !== undefined && this.TICK - hc <= K.LEASE_T;
    },

    // C++: mesh_mltail.inc:Seat::l33RowGate
    l33RowGate() { return this.l13Mass(); },

    // C++: mesh_mltail.inc:Seat::l33DeadRow
    l33DeadRow(r) {
      const id = this.id;
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.coord.r === r || this.TICK - this.seatedAt < K.LEASE_T) return false;
      { let full = true; for (let j = 0; j < C; j++) if (!this.occ.has(ckey({ pc: 0, r, i: j }))) full = false; if (full) return false; }
      for (let j = 0; j < C; j++) {
        const k = ckey({ pc: 0, r, i: j }); const x = this.occGet(k);
        if (this.softSitting(k) || this.sitting.has(k) || this.firstHandLive(k) || this.s1Fresh(k)) return false;
        const ss = this.s1seen.get(k); if (ss !== undefined && this.TICK - ss < K.LEASE_T) return false;
        if (x >= 0) { if (x === id) return false; for (const g of this.lastGreeters) if (g === x) return false; }
      }
      {
        let newest = this.seatedAt;
        for (let j = 0; j < C; j++) { const k = ckey({ pc: 0, r, i: j }); const ss = this.s1seen.get(k); if (ss !== undefined && ss > newest) newest = ss; const lv = this.live.get(k); if (lv !== undefined && lv > newest) newest = lv; }
        if (this.greetersAt < newest) return false;
      }
      for (let j = 0; j < C; j++) {
        const k = ckey({ pc: 0, r, i: j }); if (!this.occ.has(k)) continue;
        this.trace('L33.14-DEADROW', id, this.coord, 'row=%d was=%d', r, this.occGet(k));
        this.occDrop(k, 'dead-row'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.tlForget(k);
      }
      return true;
    },

    // C++: mesh_mltail.inc:Seat::l33WordDenied
    l33WordDenied(ok) { this.l33Deny.set(ok, this.TICK); if (this.l33Deny.size > 64) { for (const k of this.l33Deny.keys()) { this.l33Deny.delete(k); break; } } },

    // C++: mesh_mltail.inc:Seat::l33WordMine
    l33WordMine(ak) {
      const h = this.l13HeldAt.get(ak); if (h === undefined) return;
      const ac = unckey(ak); this.trace('L33-WORD', this.id, ac, 'held=%lld', this.TICK - h); this.l13HeldAt.delete(ak);
    },

    // C++: mesh_mltail.inc:Seat::l33WordRegrant
    l33WordRegrant(ok, to) {
      const w = this.l13WordTo.get(ok); if (w === undefined || w[0] !== to || this.TICK - w[1] < 16) return false;
      const d = this.l33Deny.get(ok); if (d === undefined || d < w[1]) return false;
      this.l13WordTo.delete(ok); this.l33Deny.delete(ok); return true;
    },

    // C++: mesh_mltail.inc:Seat::l33HoldFull
    l33HoldFull(nc) {
      const rc = this.rosterCells(); let free = 0; for (let c = 0; c < C; c++) { const k = ckey(rc[c]); if (this.occGet(k) < 0) free++; }
      let waiting = 0; for (const h of this.held) if (h.deep && h.m.nc !== nc) waiting++;
      return waiting >= free;
    },

    // C++: mesh_mltail.inc:Seat::l33MateArm
    l33MateArm(k) {
      if (this.l13Merging() || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.coord.i !== 0) return false;
      if (k === NONE_KEY) return this.TICK - this.seatedAt >= 60;
      const c = unckey(k); return c.pc === 0 && c.r === this.coord.r && c.i !== 0;
    },

    // C++: mesh_mltail.inc:Seat::l33ColArm
    // L33.15: the door's scan reads a cell of my own column by L13.36's word, mass leave or not. k is a cell of my column
    // in another home row whose occupant my dial cannot reach.
    l33ColArm(k) {
      if (this.l13Merging() || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false;
      const c = unckey(k); if (!(c.pc === 0 && c.i === this.coord.i && c.r !== this.coord.r)) return false;
      const x = this.occGet(k); return x >= 0 && x !== this.id && this.f.fabricLinkState(this.id, x) !== LS_OPEN && this.f.fabricDialFails(this.id, x) >= 1;
    },

    // C++: mesh_mltail.inc:Seat::l33NoSockAsk
    l33NoSockAsk(g) {
      if (!this.f.fabricDoors() || g < 0 || g === this.id) return;
      this.f.fabricNoSock(this.id, g);
    },

    // C++: mesh_mltail.inc:Seat::l33NoSock
    l33NoSock(g) {
      if (this.state !== 1) return;
      let asked = false; for (let q = 0; q < this.l16Ask.length; q++) if (this.l16Ask[q] === g) { this.l16Ask.splice(q, 1); asked = true; break; } if (!asked) return;
      this.f.fabricDoorDrop(this.id, g); this.doorAsk.delete(g); this.trace('L33-NOSOCK', this.id, null, 'greeter=%d', g);
      if (this.l16Next < this.l16List.length) { const at = this.l16WaveAt, fa = this.l16FreshAt; this.l16Wave(1); this.l16WaveAt = at; this.l16FreshAt = fa; return; }
      if (this.l16Ask.length && this.l16Busy.length >= this.l16Ask.length) this.l16Backoff('all-busy');
    },

    // C++: mesh_mltail.inc:Seat::l33ChildVouch
    l33ChildVouch(nc) { this.l33ChildNc = nc; },

    // C++: mesh_mltail.inc:Seat::l33ChildGone
    l33ChildGone(x) {
      if (x < 0 || x !== this.l33ChildNc || !this.hasCoord || this.state !== 3) return;
      const dk = ckey(down(this.coord)); this.l33ChildNc = -1; if (this.occGet(dk) >= 0) return;
      if (this.TICK - this.childHeadAt > K.L7_HOLD) return;
      this.childHeadAt = -100000; { const it = this.sitting.get(dk); if (it !== undefined && it.joiner === x) this.sitting.delete(dk); }
      const dc = down(this.coord); this.trace('L33-CHILDGONE', this.id, dc, 'joiner=%d held=%zu', x, this.held.length); this.f.wake(this.id);
    },

    // C++: mesh_mltail.inc:Seat::l3312Unneeded
    // L33.12.1 THE SEEKER I VOUCHED CALLS OUR CHANNEL UNNEEDED: IT SITS ELSEWHERE. A seated person who names no link to me asks to
    // close the channel I opened to place them. Someone taking the place I vouched would need that channel, so the vouch ends now
    // (and a hold for their child row with it, L33.12), not three asks later when they hang up.
    l3312Unneeded(x) {
      if (!this.hasCoord || this.state !== 3 || x < 0 || x !== this.l33ChildNc) return;
      const k = ckey(down(this.coord)); const s = this.sitting.get(k);   // my child row's head only: that seat is linked to me, its owner
      if (s === undefined || s.joiner !== x || s.assigner !== this.id || s.pl.t !== 'PLACE' || s.pl.tag === 1 || s.at >= this.TICK || this.occGet(k) === x) return;
      this.trace('L33.12.1-UNNEEDED', this.id, unckey(k), 'joiner=%d held=%zu', x, this.held.length);
      this.l33ChildGone(x); const s2 = this.sitting.get(k); if (s2 !== undefined && s2.joiner === x) this.sitting.delete(k); this.f.wake(this.id);
    },
  });
  GifOS.meshMltail = Object.freeze({ NONE_KEY });
  if (isNode) module.exports = GifOS.meshMltail;
})(typeof window !== 'undefined' ? window : globalThis);
