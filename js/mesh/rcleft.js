/*
 * rcleft.js: L2.11 the head's vouch, L7.10 and L7.11 re-asks, L7.11.1 a late keeper is handed no knocker (C++: mesh_rcleft.inc). Methods only, added to the Seat; callees other units define are called by name on the Seat.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const { Seat } = req('./seat.js', 'meshSeat');
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const topo = req('./topo.js', 'meshTopo');
  const K = C_.consts;
  const { ckey, down } = topo;
  const newMsg = (t) => msg.newMsg(t);

  // C++: mesh_rcleft.inc:l711Hop
  // (a free function of the C++: the FIND's delay to the head and the beat's back, plus the tick it is read in)
  function l711Hop(lv) { return 2 * Math.max(2, lv.NET_LAT) + 1; }

  Seat.unit('mesh_rcleft.inc', {
    // C++: mesh_rcleft.inc:Seat::l211Withdrawn
    l211Withdrawn() { return this.l211OffAt > this.ownVouchAt; },

    // C++: mesh_rcleft.inc:Seat::l211Ack
    l211Ack(m) { if (m.e1dn) this.l211Src = m.id; else if (m.id === this.l211Src) this.l211OffAt = this.TICK; },

    // C++: mesh_rcleft.inc:Seat::l211Stamp
    l211Stamp(m) {
      if (m.vAt < 0) return this.TICK;
      return Math.max(this.ownVouchAt, Math.min(this.TICK, m.vAt));
    },

    // C++: mesh_rcleft.inc:Seat::l710Dial
    l710Dial(c, nc) {
      if (nc < 0 || nc === this.id || !this.hasCoord || c.i !== 0 || ckey(down(this.coord)) !== ckey(c)) return;
      this.f.fabricDial(this.id, nc);
    },

    // C++: mesh_rcleft.inc:Seat::l711Reask
    l711Reask(why, by = -1) {
      if (this.state !== 2 || this.hasCoord) return false;
      if (by >= 0) { if (this.l711Bad < 255) this.l711Bad++; }   // L7.11.3: a refused offer is counted, whoever sent it
      if (this.l711AskDone === this.askTick) return false;
      if (this.TICK - this.l711Win >= K.L711_WIN) { this.l711Win = this.TICK; this.l711N = 0; }
      if (this.l711N >= K.L711_MAX) return false;
      this.l711N++; this.l711AskDone = this.askTick; this.trace('L7.11-REASK', this.id, null, 'why=%s asked=%d at=%d', why, this.lastAsked, this.askTick);
      this.retryAt = this.TICK - 1000; if (this.findAckAt < 0) this.findAckAt = this.TICK; this.f.wake(this.id); return true;
    },

    // C++: mesh_rcleft.inc:Seat::l711Fan
    // L7.11.3: EACH OFFER I HAD TO REFUSE BUYS ONE MORE ASK: beside the ask just sent, one more fresh greeter for every offer I had to refuse this entry
    l711Fan(first) {
      if (this.l711Bad === 0 || !this.haveRoster || !this.f.fabricDoors()) return;
      const pool = []; for (const e of this.roster) { const x = e.v; if (x === this.id || x === first || this.triedSilent.has(x) || this.l16Ref.has(x) || this.l25Bad(x)) continue; for (const g of this.lastGreeters) if (g === x) { pool.push(x); break; } }
      for (let q = 0; q < this.l711Bad && pool.length; q++) { const j = Math.floor(this.rng() * pool.length); const x = pool[j]; pool.splice(j, 1); this.triedSilent.add(x); this.trace('L7.11.3-ALSO', this.id, null, 'to=%d beside=%d refused=%d', x, first, this.l711Bad); const m = this.findMsg(x, false); this.emit(x, m); }
    },

    // C++: mesh_rcleft.inc:Seat::l711Handed
    // L7.11.2: EVERY HAND-ON IS ACKNOWLEDGED, AND A KEEPER THAT LOST ONE IS HANDED NO MORE. I hand a FIND on to x: it carries my running number for x
    l711Handed(x, m) {
      if (m.nc < 0 || m.tag === 1 || x < 0 || x === this.id || !this.hasCoord) return;
      if (this.l711Sent.size >= K.L711_PEND && !this.l711Sent.has(x)) { for (const k of [...this.l711Sent.keys()]) { let pend = false; for (const p of this.l711Pend) if (p.x === k) pend = true; if (!pend) this.l711Sent.delete(k); } }
      const idx = (this.l711Sent.get(x) || 0) + 1; this.l711Sent.set(x, idx); m.fOwn = this.id; m.fCnt = idx;
      if (this.l711Pend.length >= K.L711_PEND) this.l711Pend.shift();
      this.l711Pend.push({ nc: m.nc, at: this.TICK, idx, gwc: m.gwc, x });
    },

    // C++: mesh_rcleft.inc:Seat::l711Took
    // a FIND a seat handed me reached me: I tell that seat, with the number it gave it
    l711Took(m) {
      if (m.fOwn < 0 || m.fOwn === this.id || m.fCnt <= 0 || !this.hasCoord || this.state !== 3) return;
      const a = newMsg('FINDACK'); a.nc = m.nc; a.id = this.id; a.fOwn = m.fOwn; a.fCnt = m.fCnt; this.emit(m.fOwn, a);
    },

    // C++: mesh_rcleft.inc:Seat::l711Acked
    // the keeper took what I handed it, up to this number
    l711Acked(m) {
      const x = m.id; if (x < 0 || (this.f.fabricLinkOpen(this.id, x) && !this.linkIs(m, x))) return;   // over the pc we hold, when we hold one
      for (let q = 0; q < this.l711Pend.length;) { if (this.l711Pend[q].x === x && this.l711Pend[q].idx <= m.fCnt) this.l711Pend.splice(q, 1); else q++; }
    },

    // C++: mesh_rcleft.inc:Seat::l711Lost
    l711Lost(q, why) {
      const p = this.l711Pend[q]; this.l711Pend.splice(q, 1);
      this.trace('L7.11-LOST', this.id, this.coord, 'nc=%d head=%d at=%d%s%s', p.nc, p.x, p.at, why ? ' why=' : '', why || ''); const n = newMsg('NOROOM'); n.tag = Seat.L711_TAG; n.gwc = true; n.id = this.id;   /* L7.11.4: the notice rides a door of its own (L16.3) */ n.nd = 0; this.emit(p.nc, n);
    },

    // C++: mesh_rcleft.inc:Seat::l711Late
    // L7.11.1: my own transport's word on x, by seat (my view may name x at two cells for a beat or two after a move)
    l711Late(x) {
      if (x < 0 || x === this.id) return false;
      { const t = this.l711Lossy.get(x); if (t !== undefined) { if (this.TICK - t <= K.L711_WIN) return true; this.l711Lossy.delete(x); } }   // L7.11.2: it lost a FIND I handed it within the window
      if (this.f.fabricPcLate(this.id, x)) return true;   // the dc reads open, the pc `disconnected`
      if (this.flapping(x)) return true;   // L7.11.5: it keeps closing my pc (L14.15): a FIND handed to it dies at its next close
      for (const k of this.translost.keys()) if (this.occGet(k) === x) return true;   // a standing D5 observation: my pc to it is lost and it has not answered since
      return false;
    },

    // C++: mesh_rcleft.inc:Seat::l711LateDown
    // the descent: a mate of my child row I hold no pc to is reached through its head, and is late with it
    l711LateDown(rk, x) {
      if (this.l711Late(x)) return true;
      const dk = ckey(down(this.coord)); if (rk === dk || this.f.fabricLinkOpen(this.id, x)) return false;
      const h = this.occGet(dk); return h < 0 || h === this.id || this.l711Late(h);
    },

    // C++: mesh_rcleft.inc:Seat::l711LateTick
    // what I handed on and heard no word of: (b) the keeper's pc has gone late, L7.11.2.1 my end of that pc changed under it (forgotten), L7.11.2 its acknowledgement is overdue
    l711LateTick() {
      if (!this.hasCoord || this.state !== 3) { this.l711Pend.length = 0; return; }
      for (let q = 0; q < this.l711Pend.length;) {
        const p = this.l711Pend[q];
        if (this.TICK - p.at > K.L711_WIN) { this.l711Pend.splice(q, 1); continue; }
        if (this.f.fabricPcLate(this.id, p.x)) { this.l711Lost(q, 'late'); continue; }
        const o = { moving: false }; const ch = this.f.fabricLinkSince(this.id, p.x, o);
        if (o.moving || ch >= p.at) { this.l711Pend.splice(q, 1); continue; }   // L7.11.2.1: only an unbroken pc speaks
        if (this.TICK - p.at > (this.f.fabricLinkOpen(this.id, p.x) ? l711Hop(this.w.lv) : 2 * l711Hop(this.w.lv))) { this.l711Lossy.set(p.x, this.TICK); this.l711Lost(q, null); continue; }   // two frame delays over our own pc, twice that by the room's routes
        q++;
      }
    },
  });
  GifOS.meshRcleft = Object.freeze({});
  if (isNode) module.exports = GifOS.meshRcleft;
})(typeof window !== 'undefined' ? window : globalThis);
