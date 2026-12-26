/*
 * burst.js: L44 a burst's refused placement does not unseat a seated seeker, seat side (C++: mesh_burst.inc).
 * lv: the measurement counters, levers of the shared world.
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
  const { ckey, C } = topo;
  const { LS_CLOSED } = C_.enums || {};

  Seat.unit('mesh_burst.inc', {
    // L44.1: an admitter I hear first-hand is not silent: its refusal is judged on my own HELLO, and my placer's word alone does not move me.
    // C++: mesh_burst.inc:Seat::l44Stay
    l44Stay() {
      const c = this.coord;
      const ac = c.i > 0 ? { pc: 0, r: c.r, i: 0 } : { pc: 0, r: (c.r + C - 1) % C, i: 0 }; const ak = ckey(ac);
      if (this.occGet(ak) < 0 || this.occGet(ak) === this.id || !this.firstHandLive(ak)) return false;
      this.trace('L44-STAY', this.id, c, 'by=%d adm=%d', this.myPlacer, this.occGet(ak));
      this.w.lv.L44_STAY++;
      return true;
    },

    // L44.2: a record speaks for a seeker in a cell; that seeker's own goodbye for the cell ends it.
    // C++: mesh_burst.inc:Seat::l44Left
    l44Left(k, q) {
      const a = this.l31Acc.get(k); if (a !== undefined && a.q === q) { a.left = true; a.at = this.TICK | 0; }
    },

    // L44.3: a cell a burst seat left by its own goodbye: no mover is owed it, for one record hold.
    // C++: mesh_burst.inc:Seat::l44Hole
    l44Hole(k) {
      const a = this.l31Acc.get(k); return a !== undefined && a.left && this.TICK - a.at <= K.L31_REC_HOLD;
    },

    // L7.14: the head hole of a live row with no healer in my view (no down-child; no deep seat to pull; no unbroken run of goodbyes from the head to the row's first seat) is the frontier: the head of the row above seats it.
    // C++: mesh_burst.inc:Seat::l714Open
    l714Open(t) {
      if (!this.hasCoord || this.coord.pc !== 0 || this.coord.i !== 0 || this.coord.r !== (t + C - 1) % C) return false;   // C3: judged by the cell's one admitter, the head of the row above (it alone knows its own vouch for the head)
      const hk = ckey({ pc: 0, r: t, i: 0 });
      if (this.occ.has(hk) || this.softSitting(hk)) return false;
      { const dk = ckey(topo.down({ pc: 0, r: t, i: 0 })); if (this.cellReserved(dk) || this.occ.has(dk)) return false; }   // vertical promotion (11a)
      if (this.hasChildren()) return false;   // L9.12: a room with deep seats heals a home hole by the pull
      for (let q = 0; q < C * C; q++) { const k = ckey({ pc: 0, r: (q / C) | 0, i: q % C }); if (this.occGet(k) < 0) continue; const ch = this.childOf.get(k); const kf = this.kidful.get(k); if ((ch !== undefined && ch >= 0) || (kf !== undefined && kf)) return false; }   // ...read as homePull reads it
      for (let j = 0; j < C; j++) {
        const k = ckey({ pc: 0, r: t, i: j });
        if (j > 0 && (this.occ.has(k) || this.softSitting(k))) return false;   // the first seat of the row, reached over goodbyes only: its scooch heals the head
        const b = this.byeAt.get(k); if (b === undefined || this.TICK - b > K.LEASE_T) return true;   // a cell on the way that no goodbye emptied: nobody is coming
      }
      return true;
    },

    // L44.4: the second ask waits 60 ticks when the greeter was asked under a second ago, and one tick past L7_HOLD otherwise. The list's length is not the test.
    // C++: mesh_burst.inc:Seat::l44AckWait
    l44AckWait() {
      if (this.askGap < K.ASK_GAP) return 60;
      return K.L7_HOLD + 1;
    },

    // L44.5: the link to the seat I asked is closed, and the greeter was not just asked: nothing more comes over it, so I ask again now.
    // C++: mesh_burst.inc:Seat::l44LinkLost
    l44LinkLost() {
      if (!this.f.fabricDoors() || this.lastAsked < 0 || this.askGap < K.ASK_GAP || this.TICK <= this.retryAt || this.f.fabricLinkState(this.id, this.lastAsked) !== LS_CLOSED) return false;
      if (this.findAckAt >= 0) return false;   // L44.5.1: the seat I asked acknowledged my FIND: it handed it on, and its door's close is the plan, not a lost ask
      this.trace('L44-REASK', this.id, null, 'asked=%d after=%d', this.lastAsked, this.TICK - this.retryAt);
      this.w.lv.L44_REASK++;
      return true;
    },

    // L44.6: an early re-ask can send me back to the door (state 1) while the FIND I sent before it is still alive: a seat with no cell takes the chair its own FIND earned.
    // C++: mesh_burst.inc:Seat::l44Answer
    l44Answer(m) {
      if (this.state !== 1 || this.hasCoord || m.nc !== this.id || this.lastAsked < 0) return false;
      this.trace('L44-ANSWER', this.id, null, 'from=%d owner=%d asked=%d', m.from, m.owner, this.lastAsked);
      return true;
    },

    // L45: a seat with no cell hears the goodbye of a door it was asking: the door is off its lists at once, and it asks the next one or knocks again now.
    // C++: mesh_burst.inc:Seat::l45Bye
    l45Bye(x) {
      if (this.hasCoord || this.state === 3 || x < 0 || x === this.id || (this.rcPendAt >= 0 && this.oldCell)) return;
      let was = x === this.gateway || x === this.lastAsked;
      if (this.lastGreeters.includes(x)) { was = true; this.lastGreeters = this.lastGreeters.filter(g => g !== x); }
      if (this.roster.some(e => e.v === x)) { was = true; this.roster = this.roster.filter(e => e.v !== x); }
      if (!was) return;
      this.noteBye(x); this.dials.holdGone(x, this.TICK + K.GONE_DIAL); this.trace('L45-RELEASE', this.id, null, 'door=%d state=%d left=%d', x, this.state, this.lastGreeters.length);
      const gw = x === this.gateway; if (gw) this.gateway = -1;   // L45.5: the door that said goodbye is no gateway: my frames name none from now on (an answer sent to its cell is lost there)
      if (this.state === 2) {
        if (gw && this.f.fabricDoors()) { this.l16GwClosed = true; this.trace('L45.5-DIRECT', this.id, null, 'door=%d', x); }   // L45.5 with L16.3: a goodbye is a closed door: my FINDs ask for a direct answer
        if (this.lastAsked !== x && !gw) return;   // my FIND lives on past the door that handed it, while its answer has a gateway to come back through
        if (this.haveRoster && this.roster.length) { const t = this.pickRoster(); if (t >= 0) { this.askSeat(t); return; } }
        this.join(); return;
      }
      if (!this.lastGreeters.length || !this.resumeAsk()) this.join();
    },

    // L45.3: my one door has not answered through a retry: I knock, the relay knows its socket.
    // C++: mesh_burst.inc:Seat::l45Lone
    l45Lone() { return this.state === 1 && this.lastGreeters.length === 1 && (this.lastReach < 0 || this.lastReach < this.retryAt); },
    // C++: mesh_burst.inc:Seat::l45LoneFind
    // L45.4: L45.3's "no answer" is no answer to THIS ask. .1 (l45Lone): a HOME older than my last ask is no answer to it. .2: the one seat on
    // my roster is the lone listed door and my FIND to it went a whole wait with no FINDACK and no PLACE: the question is the relay's.
    l45LoneFind() {
      if (this.state !== 2 || this.findAckAt >= 0 || this.lastAsked < 0 || this.lastGreeters.length !== 1 || this.lastGreeters[0] !== this.lastAsked) return false;
      for (const e of this.roster) if (e.v !== this.id && e.v !== this.lastAsked) return false;
      this.trace('L45.4-KNOCK', this.id, null, 'door=%d silent=%d', this.lastAsked, this.TICK - this.retryAt);
      return true;
    },

    // L45: a list naming a door within L45_LIST_WAIT of its goodbye is its socket's close not seen yet.
    // C++: mesh_burst.inc:Seat::l45Stale
    l45Stale(list) {
      if (this.hasCoord || this.state === 3) return false;
      for (const g of list) { const b = this.byeIds.get(g); if (b !== undefined && this.TICK - b <= K.L45_LIST_WAIT) return true; }
      return false;
    },
  });
  GifOS.meshBurst = Object.freeze({});
  if (isNode) module.exports = GifOS.meshBurst;
})(typeof window !== 'undefined' ? window : globalThis);
