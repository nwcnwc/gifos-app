/*
 * rcleft-l25.js: L25.12 to L25.14: the kept seat's tell, the rival's order, the drop (C++: mesh_rcleft_l25.inc). Methods only, added to the Seat; callees other units define are called by name on the Seat.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const { Seat, roomTerm } = req('./seat.js', 'meshSeat');
  const { coordStr, cellOk, ownerCoordOf } = req('./shared.js', 'meshShared');
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const topo = req('./topo.js', 'meshTopo');
  const K = C_.consts;
  const { ckey, unckey, ownedLinks } = topo;
  const newMsg = (t) => msg.newMsg(t);

  Seat.unit('mesh_rcleft_l25.inc', {
    // C++: mesh_rcleft_l25.inc:Seat::l2512Tell
    l2512Tell(rival) {
      if (!this.w.lv.LINKMODEL || rival < 0 || rival === this.id || !this.hasCoord || this.state !== 3 || this.TICK - this.l2512TellAt <= K.L25_WAIT) return;
      this.l2512TellAt = this.TICK;
      const c = newMsg('CHALLENGE'); c.ck = ckey(this.coord); c.from = this.id; c.tag = 27; if (this.l405Kept(rival)) { c.hold = 1; this.trace('L40.5-KEPT', this.id, this.coord, 'rival=%d me=%d heard=%d asked=%d', rival, this.l25WitMe, this.l25WitRival, this.l25WitAskedN); }   /* L40.5: the tell says my rook keeps me (gaps4.js) */ this.l40DrawPut(rival);   /* L40.6: my lot, ahead of the tell */ this.f.fabricCallFrame(this.id, rival, c);
      this.trace('L25.12-TELL', this.id, this.coord, 'rival=%d', rival);
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2512Heard
    l2512Heard(m) {
      const t = m.from;
      if (!this.w.lv.LINKMODEL || !this.hasCoord || this.state !== 3 || this.moving || ckey(this.coord) !== m.ck || t < 0 || t === this.id || !this.linkIs(m, t)) return false;
      if ((this.TICK - this.l25At <= K.L25_WAIT && this.l25Nc >= 0) || this.l25WitPend) return false;
      const q = newMsg('CHALLENGE'); q.nc = t; q.ck = m.ck; this.l25Ask(q, t); this.l2512Q = t;
      this.trace('L25.12-ASK', this.id, this.coord, 'kept=%d', t);
      return true;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2512Rook
    l2512Rook(x) {
      if (this.l2512Q < 0 || this.l2512Q !== x) return false;
      this.l2512Q = -1; const was = this.l2512Rev; this.l2512Rev = true; const d = this.l2512Decide(false);
      if (d === 0) { this.l25WitPend = true; this.f.wake(this.id); return true; }
      this.l2512Rev = false; if (was) this.l25WitPend = false;   /* L40.6 (as l40Unproven) */ if (d === 1) this.l40Go(x, 'L25.12-yield'); else this.l405Back(x);   // L40.5: a told seat its rook keeps says so (gaps4.js)
      return true;
    },

    // L25.12.1: a witness that has not answered when the window closes is out of the count; the ones that answered decide by
    // majority when at least L25_WIT_MIN did; else L40.2 (b)'s rank orders the two claims (l40First, gaps4.js).
    // C++: mesh_rcleft_l25.inc:Seat::l2512Decide
    l2512Decide(deadline) {
      if (this.l25WitAsk.length && !deadline && this.TICK - this.l25WitAt < K.L25_WIT_WAIT) return 0;
      const R = this.l25WitRival, M = this.l25WitMe, N = this.l25WitAnsN;
      if (N >= K.L25_WIT_MIN && R > M && 2 * R > N) { this.trace('L25.12-OUTVOTED', this.id, this.coord, 'kept=%d me=%d answered=%d', R, M, N); return 1; }
      if (N >= K.L25_WIT_MIN && M > R && 2 * M > N) { this.trace('L25.12-STAY', this.id, this.coord, 'kept=%d me=%d answered=%d', R, M, N); return 2; }
      if (this.l405Rooked()) { this.trace('L40.5-ROOKED', this.id, this.coord, 'kept=%d me=%d asked=%d', R, M, this.l25WitAskedN); return 1; }   // L40.5: the teller's rook keeps it, a witness of mine hears it, and my rook does not keep me (gaps4.js)
      if (!(this.l40Arb || R > 0)) { this.trace('L25.12-ALONE', this.id, this.coord, 'kept=%d me=%d answered=%d', R, M, N); return 2; }   // a rival nobody but itself speaks for moves nobody (L40.2)
      if (this.l40LotDue(this.l25WitRivalId, deadline)) return 0;   // L40.6 (gaps4.js)
      const first = this.l40First(this.l25WitRivalId);
      this.trace('L25.12-ORDER', this.id, this.coord, 'rival=%d %s kept=%d me=%d answered=%d', this.l25WitRivalId, first ? 'first' : 'later', R, M, N);
      if (first) this.l40Tell(this.l25WitRivalId, this.l405Kept(this.l25WitRivalId));
      return first ? 2 : 1;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2512TellHeard
    l2512TellHeard(rival) {
      if (rival < 0 || rival !== this.l25WitRivalId) return;
      if (this.l25WitRival > 0) { this.l2512Pend = -1; this.l2512Tell(rival); return; }
      this.l2512Pend = (this.l25WitAsk.length && this.TICK - this.l25WitAt < K.L25_WIT_WAIT) ? rival : -1;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2512Witness
    l2512Witness() {
      if (this.l2512Pend < 0) return;
      if (this.l2512Pend !== this.l25WitRivalId || this.TICK - this.l25WitAt > K.L25_WIT_WAIT) { this.l2512Pend = -1; return; }
      if (this.l25WitRival > 0) { const r = this.l2512Pend; this.l2512Pend = -1; this.l2512Tell(r); }
    },

    // C++: mesh_rcleft_l25.inc:Seat::l25131Ask
    l25131Ask(m) {
      const p = m.pp; if (!this.w.lv.LINKMODEL || p < 0 || p === this.id || p === m.id || !this.hasCoord || this.state !== 3 || this.ppAdm(m.ck, p, m.id)) return;
      const a = this.l25131At.get(p); if (a !== undefined && this.TICK - a <= K.L25_WAIT) return;
      if (a === undefined && this.l25131At.size >= 16) this.l25131At.delete(this.l25131At.keys().next().value);
      this.l25131At.set(p, this.TICK); this.l25131Rv.set(p, m.id);
      this.f.fabricDialJoin(this.id, p); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = this.id; this.emit(p, h);
      this.trace('L25.13.1-ASK', this.id, this.coord, 'placer=%d rival=%d', p, m.id);
    },

    // C++: mesh_rcleft_l25.inc:Seat::l25131Note
    l25131Note(m) {
      if (m.id < 0 || m.id === this.id || !this.hasCoord || this.state !== 3 || !cellOk(m.ck)) return;
      const yl = (m.t === 'YIELD');
      if (yl && (m.from !== m.id || m.ck !== ckey(this.coord))) return;
      const ask = this.l25131At.get(m.id); if (ask === undefined || this.TICK - ask > 2 * K.L25_WAIT) return;
      const c = this.coord; const oc = c.pc === 0 ? null : ownerCoordOf(c); if (!oc) return;
      const ak = yl ? ckey(oc) : m.ck; const ac = unckey(ak); if (ac.pc !== oc.pc || ac.r !== oc.r) return;
      const x = this.occGet(ak); if (x >= 0 && x !== m.id && this.heldRightNow(ak) && !this.translost.has(ak)) return;
      this.l25131Ok.set(m.id, [ak, this.TICK]); this.trace('L25.13.1-ANSWER', this.id, this.coord, 'placer=%d at=%s', m.id, coordStr(ac));
      const rv = this.l25131Rv.get(m.id); if (rv !== undefined) { this.l25131Go = rv; this.l25131GoP = m.id; this.l25131Retry(); }
    },

    // C++: mesh_rcleft_l25.inc:Seat::l25131Retry
    l25131Retry() {
      if (this.l25131Go < 0) return;
      const o = this.l25131Ok.get(this.l25131GoP);
      if (!this.hasCoord || this.state !== 3 || this.moving || o === undefined || this.TICK - o[1] > 4 * K.L25_WAIT) { this.l25131Go = -1; return; }
      if (this.l25WitPend || (this.TICK - this.l25At <= K.L25_WAIT && this.l25Nc >= 0)) return;
      const q = newMsg('CHALLENGE'); q.nc = this.l25131Go; q.ck = ckey(this.coord); const by = this.l25131GoP; this.l25131Go = -1; this.l25Ask(q, by);
    },

    // C++: mesh_rcleft_l25.inc:Seat::l25132Tick
    l25132Tick() {
      if (!this.w.lv.LINKMODEL || !this.hasCoord || this.state !== 3 || this.moving) { this.l25132Q = -1; return; }
      const oc = this.coord.pc === 0 ? null : ownerCoordOf(this.coord); if (!oc) return;
      if (this.l25132Q < 0) {
        if (this.l25Nc >= 0 && this.l25Ck === ckey(this.coord) && this.TICK - this.l25At > K.L25_WAIT && this.TICK - this.l25At <= 4 * K.L25_WAIT && this.l25132For !== this.l25At) {
          const lb = this.l152Bye.get(this.l25Nc); const hop = this.probeHop(oc, this.occGet(ckey(oc)));   // re-read only a question whose rival's goodbye named this cell, and only when the next hop is still the arbiter that did not answer.
          if (lb === undefined || lb[0] !== ckey(this.coord) || lb[1] < this.l25At - K.L25_WAIT || hop !== this.l25By) { this.l25132For = this.l25At; this.trace('L25.13.2-HOLD', this.id, this.coord, 'rival=%d hop=%d arbiter=%d', this.l25Nc, hop, this.l25By); return; }
          this.l25132For = this.l25At; this.l25132Q = this.l25Nc; this.l25132Ck = ckey(oc); this.l25132Old = this.occGet(this.l25132Ck); this.l25132At = this.TICK; this.routeToProbe(oc);
          this.trace('L25.13.2-REASK', this.id, this.coord, 'rival=%d arbiter=%d', this.l25132Q, this.l25By);
        }
        return;
      }
      if (this.TICK - this.l25132At > 4 * K.L25_WAIT) { this.l25132Q = -1; return; }
      const h = this.occGet(this.l25132Ck); if (h < 0 || h === this.id || h === this.l25132Old || this.l25WitPend || (this.TICK - this.l25At <= K.L25_WAIT && this.l25Nc >= 0 && this.l25Ck === ckey(this.coord) && this.l25At !== this.l25132For)) return;
      if (this.l25Nc >= 0 && this.l25Nc !== this.l25132Q) { this.l25132Q = -1; return; }   // a question about a different rival is open: do not re-open the saved one over it
      const q = newMsg('CHALLENGE'); q.nc = this.l25132Q; q.ck = ckey(this.coord); this.l25132Q = -1; this.l25Ask(q, h); this.trace('L25.13.2-ASKED', this.id, this.coord, 'arbiter=%d rival=%d', h, q.nc);
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2513Asked
    l2513Asked(m) {
      if (this.w.lv.LINKMODEL || m.asker < 0 || m.asker === this.id) return;
      this.l2513AskedBy = m.asker; this.l2513AskedAt = this.TICK; this.l2513AskedCk = m.ck;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2513Order
    l2513Order(m) {
      const LINKMODEL = this.w.lv.LINKMODEL;
      if (roomTerm(this, -1) || this.l25Stand(m.id, false)) return false;
      if (LINKMODEL && this.l2512Q !== m.id && this.l2513Later(m)) {
        this.l2513Rev = true; this.l2512Rev = false; const d = this.l2513Decide(false);
        if (d === 0) { this.l25WitPend = true; this.f.wake(this.id); return true; }
        this.l2513Rev = false; if (d === 1) { this.l40Go(m.id, 'L25.13-yield'); return true; }
        return false;
      }
      if (LINKMODEL) {
        if (this.l2512Q === m.id || m.pp < 0 || m.ppAt < 0 || m.pp === m.id || !this.ppAdm(m.ck, m.pp, m.id) || this.pp < 0 || this.ppCk !== ckey(this.coord)) return false;
        const first = m.ppL >= 0 && (this.ppL < m.ppL || (this.ppL === m.ppL && (this.pp < m.pp || (this.pp === m.pp && this.id < m.id))));
        if (!first) return false;
        this.trace('L25.13-TELL', this.id, this.coord, 'rival=%d mine=%d/%d theirs=%d/%d', m.id, this.ppAt, this.pp, m.ppAt, m.pp);
        this.l2512Tell(m.id); return true;
      }
      if (this.l2513AskedBy !== m.id || this.l2513AskedCk !== m.ck || this.TICK - this.l2513AskedAt > K.L25_ORD_AGE) return false;
      let rt, rp;
      if (m.pp >= 0 && m.ppAt >= 0 && m.ppL >= 0) { rt = m.ppL; rp = m.pp; } else if (m.mpK > 0 && m.mpAt >= 0 && m.mpL >= 0) { rt = m.mpL; rp = m.mpBy; } else return false;
      let mt, mp;
      if (this.pp >= 0 && this.ppCk === ckey(this.coord)) { mt = this.ppL; mp = this.pp; } else if (this.mpK > 0 && this.mpCk === ckey(this.coord)) { mt = this.mpL; mp = this.mpBy; } else { mt = this.seatedAt; mp = this.id; }
      const first = mt < rt || (mt === rt && (mp < rp || (mp === rp && this.id < m.id)));
      this.trace('L25.13-ORDER', this.id, this.coord, 'rival=%d mine=%lld/%d theirs=%lld/%d %s', m.id, mt, mp, rt, rp, first ? 'first' : 'later');
      if (first) return false;
      if ((this.l25WitAsk.length || this.l25WitMe > 0 || this.l25WitRival > 0)) { const d = this.l25WitDecide(false); if (d === 0) { this.l25WitPend = true; this.f.wake(this.id); return true; } if (d === 2) return true; }
      this.l40Go(m.id, 'L25.13-yield'); return true;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2514Drop
    l2514Drop(m) {
      if (m.from < 0 || m.from === this.id || !this.hasCoord || this.state !== 3 || !cellOk(ckey(m.hole))) return false;
      const hk = ckey(m.hole); const o = m.fo >= 0 ? m.fo : m.from;
      const x = this.occGet(hk);
      if (x >= 0 && x !== this.id && x !== o && x !== m.from && this.l167HolderHeard(m.hole)) { this.trace('L25.14-HELD', this.id, m.hole, 'from=%d fo=%d holder=%d', m.from, m.fo, x); return true; }
      if (o < 0 || o === this.id) return false;
      let ok = 0, placed = false; for (const [ek, ev] of this.occ) if (ev === o && cellOk(ek)) { ok = ek; placed = true; break; }
      if (!placed && m.tag === 12 && m.ttl === 0 && m.hole.pc === 0 && this.coord.pc !== 0 && this.gaFindAt >= 0 && this.TICK - this.gaFindAt <= K.CONFIRM_TTL) return false;   /* L9.12.19.2: an order to a prober is its probe's answer */
      if (!placed) { if (m.fo >= 0 && m.fo === m.from && m.hole.pc === 0) { this.trace('L25.14-UNPLACED', this.id, m.hole, 'from=%d fo=%d', m.from, m.fo); return true; } return false; }   // first receipt only; a hop already passed this check. A heard holder is still dropped above.
      if (ok === hk) return false;
      const oc = unckey(ok); if (oc.pc === m.hole.pc && oc.r === m.hole.r) return false;
      const ol = ownedLinks(m.hole), n = ol.length; for (let k = 0; k < n; k++) if (ckey(ol[k]) === ok) return false;
      this.trace('L25.14-AWAY', this.id, m.hole, 'from=%d fo=%d at=%s', m.from, m.fo, coordStr(oc)); return true;
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2513Later
    l2513Later(m) {
      let rt, rp;
      if (m.pp >= 0 && m.ppAt >= 0 && m.ppL >= 0) { rt = m.ppL; rp = m.pp; } else if (m.mpK > 0 && m.mpAt >= 0 && m.mpL >= 0) { rt = m.mpL; rp = m.mpBy; } else return false;
      let mt, mp;
      if (this.pp >= 0 && this.ppCk === ckey(this.coord)) { mt = this.ppL; mp = this.pp; } else if (this.mpK > 0 && this.mpCk === ckey(this.coord)) { mt = this.mpL; mp = this.mpBy; } else { mt = this.seatedAt; mp = this.id; }
      return rt < mt || (rt === mt && (rp < mp || (rp === mp && m.id < this.id)));
    },

    // C++: mesh_rcleft_l25.inc:Seat::l2513Decide
    l2513Decide(deadline) {
      if (this.l25WitAsk.length && !deadline && this.TICK - this.l25WitAt < K.L25_WIT_WAIT) return 0;
      if (this.l25WitRival > this.l25WitMe && 2 * this.l25WitRival > this.l25WitAskedN) { this.trace('L25.13-GO', this.id, this.coord, 'rival=%d me=%d asked=%d', this.l25WitRival, this.l25WitMe, this.l25WitAskedN); return 1; }
      if (this.l404Empty(this.l25WitRivalId)) { this.trace('L40.4-GO', this.id, this.coord, 'rival=%d by=%d', this.l25WitRivalId, this.l25By); return 1; }   // an empty rook: the arbiter's word and the rival's (gaps4.js)
      this.trace('L25.13-STAY', this.id, this.coord, 'rival=%d me=%d asked=%d', this.l25WitRival, this.l25WitMe, this.l25WitAskedN); return 2;
    },
  });
  GifOS.meshRcleftL25 = Object.freeze({});
  if (isNode) module.exports = GifOS.meshRcleftL25;
})(typeof window !== 'undefined' ? window : globalThis);
