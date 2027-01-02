/*
 * pclaws-wire.js: the pc-lifecycle laws (js/mesh/pclaws.js) on one page's real peer connections.
 *
 * pclaws.js holds the laws as the sim runs them, over one fabric that sees both ends of every link. A page sees one
 * end: its own. This file builds that one-end world for createPcLaws and replaces every law that reads both ends
 * ([fabric] in pclaws.js) with the same decision taken at my end, from my own state plus explicit frames:
 *   - the offer mark {s, up, mt, ck}: the dialler's seated flag and first frame, read by the callee's L23 / L16 gates
 *     (the sim reads the dialler's seat directly);
 *   - `pcbye {why}` on the ordered data channel before every deliberate close, so the far end reads NONE (an orderly
 *     hang-up), never a loss;
 *   - UPOFFER and the L14 decline (BUSY tag 14 with referrals) ride the data channel;
 *   - an L16 or L23 refusal of an offer goes back over the relay (io.refuse: the `busy` type) and the page closes the pc.
 * Ids are the seat's ints (the adapter's peer-id table). One instance per page; `me` is my seat id.
 * The page plumbing (io) owns the pcs; this file never touches one and never decides who is gone.
 * Layer: Mesh contract.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const C_ = req('../consts.js', 'meshConsts');
  const msg = req('../msg.js', 'meshMsg');
  const hash = req('../hash.js', 'meshHash');
  const seatM = req('../seat.js', 'meshSeat');
  const PCL = req('../pclaws.js', 'meshPcLaws');
  const { ckey } = req('../topo.js', 'meshTopo');

  const K = C_.consts, E = C_.enums;
  const { LK_NONE, LK_DIALING, LK_OPEN, LK_CLOSED, LS_OPEN } = E;
  const { lEnd, newLink } = PCL;
  const MT_INDEX = new Map(msg.MT_NAMES.map((n, i) => [n, i]));
  const mtI = (t) => MT_INDEX.get(t);
  const BYE = Object.freeze(['unneeded', 'door', 'handed', 'kick', 'declined', 'leave', 'call']);
  // the sim's downAt reasons a deliberate close of mine gives the far end, as the goodbye's why
  const BYE_OF = { 'unneeded': 'unneeded', 'door-close': 'door', 'declined': 'declined', 'voted-off': 'kick', 'leave-close': 'leave' };
  const HARD = (why) => !(why === 'failed-persist' || why === 'disconnected-persist' || why === 'starve' || why === 'starve-dead');

  const NOWHERE = Object.freeze({ pc: 0x7ffffff, r: 0, i: 0 });
  function create(o) {
    const me = o.me, io = o.io, w = o.w;
    const T = () => w.TICK;
    const mySeat = () => o.seat();
    const trace = (...a) => { if (o.trace) o.trace(...a); };
    // my world's levers: the seat's, with the link model on; ids are bounded by the page's table, not a count
    const lv = Object.create(w.lv); lv.LINKMODEL = 1; lv.nextId = 2 ** 52; lv.NETGRP = 0;

    // ---- what my end knows of the far seats (only from frames: the offer mark, a door frame's dsat, my own view) ----
    const FAR = new Map();   // x -> {seated, tier}
    const far = (x) => { let f = FAR.get(x); if (!f) { f = { seated: -1, tier: 0 }; FAR.set(x, f); } return f; };
    function farSeated(x) {
      const f = FAR.get(x); if (f && f.seated >= 0) return f.seated === 1;
      const s = mySeat(); return !!s && !!pc.fns.l18Cell(me, x);
    }
    // The door gate (L16 at my offer) takes a dialler's word that it sits only where my view holds its cell: unseated, I have no view and no door to guard.
    // The door's bits take the word as it is: a deep seat's view holds few cells, the sim reads the true seat, and a liar's pc is no door but still meets L23's gate and L22's close.
    const seatedWord = (x) => !mySeated() || !!pc.fns.l18Cell(me, x);
    // A far seat counts as placed only where my view holds its cell (laws such as l18Route read b.coord). At my offer
    // gate the dialler's own mark says it is seated: l23Refused reads only that (hasCoord/state), never the cell.
    let offering = -1;
    function farView(x) {
      const s = mySeat(); const c = s && farSeated(x) ? pc.fns.l18Cell(me, x) : null;
      const seated = !!c || (x === offering && farSeated(x));
      return { hasCoord: seated, state: seated ? 3 : 0, ctier: far(x).tier, coord: c || (seated ? NOWHERE : null), evilDoor: false };
    }
    const seats = new Proxy([], { get(t, k) { if (typeof k === 'string' && /^\d+$/.test(k)) { const x = +k; return x === me ? mySeat() : farView(x); } return t[k]; } });
    const alive = new Proxy([], { get(t, k) { if (typeof k === 'string' && /^\d+$/.test(k)) { const x = +k; if (x !== me) return true; const s = mySeat(); return !!s && !s.dead; } return t[k]; } });

    // ---- my links: one record per peer, my end's ------------------------------------------------------------
    const LINKS = new Map();   // x -> Link (pclaws.js newLink); keyed by the peer, not by the pair
    const LINKPEERS = [];      // LINKPEERS[me] = the peers I hold a record for
    const pairKey = (a, b) => hash.idPair(Math.min(a, b), Math.max(a, b));
    const other = (a, b) => (a === me ? b : (b === me ? a : -1));
    // ids reach 2^21: every per-id table is sparse, with only my own slot (pclaws.js indexes them by id)
    const S = { DOORN: [], DOORK: [], DOOR_PEND: [], ROOMSTEP: [] }; S.DOORN[me] = 0; S.DOORK[me] = 0;
    const forgiven = new Set();   // knockers an admin admitted (doorForgive): their door's idle closes set no cool-down
    { const pend = { 0: 0, fill() { pend[me] = 0; return pend; }, push() { return me + 1; } }; pend[me] = 0; Object.defineProperty(pend, 'length', { get: () => me + 1 }); S.L23PEND = pend; }
    const TLDEB = new Map();
    const lEnsure = () => { if (!LINKPEERS[me]) LINKPEERS[me] = []; };
    function linkFind(a, b) { const x = other(a, b); return x < 0 ? null : (LINKS.get(x) || null); }
    function linkGet(a, b) {
      const x = other(a, b); if (x < 0) throw new Error('pclaws-wire: a link without my end');
      let L = LINKS.get(x); if (!L) { L = newLink(); LINKS.set(x, L); lEnsure(); LINKPEERS[me].push(x); if (ERASED.delete(x)) { L.wasOpen = true; L.room[mine(x)] = ROOMWAS.get(x) || 0; ROOMWAS.delete(x); } }
      return L;
    }
    // L13.34 / L22 (C++: mesh_link.inc:linkErase, at EV_DOWN): an L22 close both pages have seen leaves no Link: the pc is gone,
    // not closed, and a later frame dials afresh. The sim erases its one record of the pair at the EV_DOWN that shows the
    // asker the closer's close (callClosed, set by l22Close alone); my end erases its own at that same moment: as the asker,
    // when the closer's 'unneeded' goodbye lands (byeIn); as the closer, at the tick the sim's EV_DOWN lands at the far end
    // (GONEAT, from l22Close's downAt). Never while a fresh dial holds the Link (L22's held frames, L37.4's FINDs, L33.4), never
    // after a loss, and not for the other goodbyes (a door, a leave, a decline: the sim keeps those Links closed).
    // ERASED keeps the peer ids of the newest erased pcs that had opened (the record a page keeps of a deleted pc): a frame that
    // crossed the close is lost there as at a closed end (ERASEDROP, the sim's closedDrop on a missing Link), and a fresh Link to
    // that peer starts as one that was open before (wasOpen: L13.41's "a peer I once held a pc with", the sim's L1341_OPENED).
    const ROOMWAS = new Map();   // L8.61.2: an erased pc's room, kept as long as ERASED keeps its peer: the page can hand a goodbye over after the close
    const ERASED = new Set(), ERASED_KEEP = 256;   // a late frame lands within a tick or two of its close: 256 erasures cover that
    const GONEAT = new Map();   // peer -> the tick the far end sees my L22 close (C++: the EV_DOWN l22Close schedules)
    function linkErase(x) {
      const L = LINKS.get(x); if (!L) return;
      GONEAT.delete(x); LINKS.delete(x); lEnsure(); const a = LINKPEERS[me]; const i = a.indexOf(x); if (i >= 0) a.splice(i, 1);
      lv.LINK_ERASES = (lv.LINK_ERASES || 0) + 1;
      if (L.wasOpen) { ERASED.delete(x); ERASED.add(x); ROOMWAS.set(x, L.room[mine(x)]); if (ERASED.size > ERASED_KEEP) { const o = ERASED.values().next().value; ERASED.delete(o); ROOMWAS.delete(o); } }
    }
    function linkGoneTick() {
      for (const [x, at] of GONEAT) { if (T() < at) continue; GONEAT.delete(x); const L = LINKS.get(x); if (L && L.callClosed && L.state === LK_CLOSED) linkErase(x); }
    }
    const mine = (x) => lEnd(me, x), theirs = (x) => lEnd(x, me);
    // L7.11.2.1: my end of this pc changed now (fabricLinkSince, in pclaws.js, reads it: the same clock as every other fabric read)
    const lkCh = (L, k) => { L.chAt[k] = T(); };
    const mySeated = () => { const s = mySeat(); return !!s && s.hasCoord && s.state === 3; };
    function doorCount(g, dIn, d) { if (g !== me) return; S.DOORN[me] += d; if (!dIn) S.DOORK[me] += d; if (S.DOORN[me] < 0) S.DOORN[me] = 0; if (S.DOORK[me] < 0) S.DOORK[me] = 0; }

    // a door's own fields (sim startDial), at either end: o = the outside bits, a = the dialler
    function doorInit(L, a, b, o) {
      L.outside = o; if (!o) return;
      L.dOpenAt = L.state === LK_OPEN ? T() : -1;   // L16.3.4: a door's life runs from ITS open. A pc that is already open when it becomes a door (the far page answered my re-dial as unseated: a reload) is a door from now; left as it was, the stamp of the pair's last door (the first join, minutes old) read as a life already spent: DOOR-LIMIT why=life at age 0, then L16_COOL refused the returner's every knock (a call of two after a freeze: 44-52 s to re-enter, 6 of 8 runs)
      L.dBorn = L.dProg = T(); L.dAsked = L.dHomed = L.dHomedE = L.dGw = L.dSat = false; L.dHoAt = -1; L.dWait = -1; L.dOwed = false; L.dWaitAtFind = -1; L.dOwedAt = -1; L.dHeard = 0; L.dPlaced = 0; L.dIn = !(o & (1 << lEnd(a, b)));
      if (o !== 3) { const g = (o & (1 << lEnd(a, b))) ? b : a; L.dG = g; doorCount(g, L.dIn, +1); }
    }
    // A TURN LINK'S PC IS NO DOOR. The sim's two blocked networks never hold a Link before their TURN link: a knock across the cut is
    // refused before any dial (netRefuse). A page's knock at a greeter it cannot reach does leave a door Link (dialling, `outside`),
    // and the TURN link later rides the pc of that same pair: the Link opened still marked as my door, and the door laws closed it
    // the tick it opened (L15: "I sit and my seat does not name it") or 17 ticks later (L16 idle): the far end's first HELLO was the
    // last frame, no ring was named, the two rooms never merged and the link was re-dialled for good (room `offices`, serial joins:
    // DOOR-CLOSE in the tick of LINK-UP, no C7, 23 link asks in 11 minutes). While a TURN link of mine holds the pair's pc
    // (any state: dialling or up), its Link is the link's, kept by the link (TURN.8, turnHeld), and no door.
    const turnLink = (x) => !!(o.fh && o.fh.turnHolds && o.fh.turnHolds(x));
    function turnNoDoor(x, L) { if (!L || !L.outside || !turnLink(x)) return false; doorEndCount(L); L.outside = 0; FHDOOR.delete(x); trace('TURN-NODOOR', me, null, 'peer=%d', x); return true; }
    function turnNoDoors() { if (!o.fh || !o.fh.turnHolds) return; for (const [x, L] of LINKS) if (L.outside) turnNoDoor(x, L); }
    function doorEndCount(L) { if (L.outside && L.outside !== 3 && L.dG === me && !L.dUncounted) { L.dUncounted = true; doorCount(me, L.dIn, -1); } }
    function freshState(L, a, b) {
      L.nnAt[0] = L.nnAt[1] = -1;
      L.ans = false;   // L13.41: the far page has not answered this dial yet
      L.ansAt = -1;    // DIAL.ICE: when the offer and the answer had crossed at my end (-1: not yet)
      L.state = LK_DIALING; L.epoch = (L.epoch + 1) >>> 0; L.dialAt = T(); L.half = 0; L.halfAt = -1; L.stuck = false; L.backAt[0] = L.backAt[1] = -1;
      L.view[mine(other(a, b))] = LK_DIALING; lkCh(L, mine(other(a, b))); L.dialBy = a; L.callClosed = false; L.gone = 0; L.uplink = false; L.dialT = -1; L.dialHow = 0;
      L.byeIn = L.byeOut = false; L.dUncounted = false; L.dG = -1; L.opened = false;
    }
    // C++: mesh_link.inc:startDial   [my end dials x; the far end's outside bit is what my view knows]
    function startDial(a, b, L) {
      const x = other(a, b); let oo = 0;
      if (!mySeated()) oo |= (1 << mine(x)); if (!farSeated(x)) oo |= (1 << theirs(x));
      freshState(L, a, b); doorInit(L, a, b, oo);
      if (!oo) l1611Mine(x, L);
      io.dial(x, mark(x));
    }
    // A dial that carries frames: they stand in the queue BEFORE it starts, as in linkSchedule (its mark names the first of them).
    // A dial can open at once (a connection the pair kept for sound, L53.4): frames queued after it would wait behind an open Link.
    function redial(x, L, q, how) {
      L.callClosed = false; for (const f of q) { f.from = me; f.to = x; if (L.q.length < K.LINK_QCAP) L.q.push(f); }
      startDial(me, x, L); L.dialT = mtI(q[0].t); L.dialHow = how;
    }
    let upNext = -1;
    function mark(x) {
      const L = LINKS.get(x); const q0 = L && L.q.length ? L.q[0] : null;
      return { s: mySeated() ? 1 : 0, up: (L && L.uplink) || upNext === x ? 1 : 0, mt: q0 ? q0.t : null, ck: q0 && (q0.t === 'HELLO' || q0.t === 'CLAIM' || (q0.t === 'CHALLENGE' && (q0.tag === 25 || q0.tag === 28 || q0.tag === K.GA_TAG))) ? q0.ck : 0, tier: mySeat() ? mySeat().ctier : 0 };
    }

    // door progress (sim linkDeliver), run by each end for the frames it sends and the frames it receives
    function doorProg(L, t, m) {
      if (!(L.outside && L.dBorn >= 0)) return;
      if (t === 'WHOHOME') { if (!L.dAsked) { L.dAsked = true; L.dProg = T(); } }
      else if (t === 'HOME') { const em = !!m && m.id < 0;   /* L16.18: "no room yet" is a HOME from a page with no cell (no id), not one that names no ring */ if (!L.dHomed) { L.dHomed = true; L.dHomedE = em; L.dProg = T(); } else if (L.dHomedE && !em) { L.dHomedE = false; L.dProg = T(); } }   // L16.16: the answer that follows an empty HOME is a step too
      else if (t === 'FIND' || t === 'FINDACK' || t === 'PLACE' || t === 'NOROOM' || t === 'HANDOFF' || t === 'TAKEOVER' || t === 'TAKEN') {
        L.dProg = T(); L.dGw = true; if (t === 'FIND') L.dWaitAtFind = L.dWait; if (t === 'FINDACK') L.dWait = T(); else if (t === 'PLACE' || t === 'NOROOM') { L.dWait = -1; L.dOwed = false; }
      }
    }
    // C++: mesh_link.inc:linkDeliver   [my end sends on the open dc]
    function linkDeliver(from, to, m, L) {
      L.carried = true; L.txAt[mine(to)] = T();
      if (L.outside) m.dsat = mySeated();
      doorProg(L, m.t, m); if ((m.t === 'PLACE' || m.t === 'RECLAIMED') && L.outside && L.dBorn >= 0) L.dPlaced |= (1 << mine(to));   // L16.3.1: my end sent it
      m.to = to; m.from = from; m.lk = (m.rvia < 0) ? from : -1; m.lkEp = L.epoch;
      l374Note(to, m);
      if (!io.send(to, m)) trace('PCW-SENDFAIL', me, null, 'peer=%d mt=%d', to, mtI(m.t));   // it dies with its channel, as in the sim: who said it asks again by its own law; a FIND handed on is L37.4's (renewed)
    }
    // A new channel under an open Link (page only: the sim's open Link keeps its pc). The last one's end is a close I did not ask for:
    // the FINDs I handed to it in its last ticks go again (L37.4). What was said about closing it ended with it.
    function renewed(x, L) {
      const e = mine(x); L.farAsk[e] = L.nnAsk[e] = -1000000; L.closingAt[e] = -1; const q = l374Take(x);
      if (L.agreed[e]) pc.l22Release(me, x);
      for (const f of q) linkDeliver(me, x, f, L);
    }
    // C++: mesh_gaps_fab.inc:l374Note / l374Resend   [L37.4: a FIND that crossed a close I did not ask for rides my next dial]
    // The FINDs I handed to a pc in the last L374_W ticks may have crossed the far end's close: its goodbye is the close I see.
    const L374F = new Map();   // peer -> [[tick, FIND]]
    function l374Note(to, m) {
      if (m.t !== 'FIND' || !(m.rvia < 0) || m.nc === me) return;   // L37.4.2: a hand-on only; my own ask is the re-ask law's
      if (L374F.size > 256) for (const [k, v] of L374F) if (!v.length || T() - v[v.length - 1][0] > K.L374_W) L374F.delete(k);
      let v = L374F.get(to); if (!v) { v = []; L374F.set(to, v); }
      while (v.length && T() - v[0][0] > K.L374_W) v.shift();
      if (v.length < 8) v.push([m.l374At === undefined ? T() : m.l374At, msg.clone(m)]);   // a resend keeps the tick its FIND was first handed on: the window ends, whatever the far end closes (a page that shuts each connection at once drew a dial a second for ever)
    }
    function l374Take(x) {
      const v = L374F.get(x); if (!v) return []; L374F.delete(x);
      return v.filter((p) => T() - p[0] <= K.L374_W).map((p) => { p[1].l374At = p[0]; return p[1]; });
    }
    // C++: mesh_link.inc:linkSchedule   [my end: the far end's L23 / L16 gates run at its offer, from my mark]
    function linkSchedule(from, to, m) {
      const s = mySeat(); if (!s) return;
      if (seatM.roomTerm(s, -1) && seatM.l13Frame(m)) pc.noteCall(from, to);
      const L = linkGet(from, to); const e = mine(to);
      switch (L.state) {
        case LK_NONE:
          if (pc.dialHeld(from, to)) return;
          if (mySeated()) { lv.L16_DEFER = false; if (pc.l16Refuse(from, to, m.t)) { if (lv.L16_DEFER) { lv.L16_DEFER = false; deferDoor(from, to, m, L); } return; } }
          m.from = from; m.to = to; L.q.push(m); startDial(from, to, L); L.dialT = mtI(m.t); return;
        case LK_DIALING:
          if (L.dialT < 0) L.dialT = mtI(m.t); m.from = from; m.to = to; if (L.q.length < K.LINK_QCAP) L.q.push(m); return;
        case LK_CLOSED:
          if (L.view[e] !== LK_CLOSED && L.view[e] !== LK_NONE) return;
          if ((!namesOwned(from, to) || m.gwc) && T() - L.askAt >= K.LINK_ASK_GAP && !pc.dialHeld(from, to)) {
            if (mySeated()) { lv.L16_DEFER = false; if (pc.l16Refuse(from, to, m.t)) { if (lv.L16_DEFER) { lv.L16_DEFER = false; deferDoor(from, to, m, L); } return; } }
            L.askAt = T(); m.from = from; m.to = to; L.q.push(m); startDial(from, to, L); L.dialT = mtI(m.t); L.dialHow = 3;
          }
          return;
        default:
          if (L.agreed[e] && m.t !== 'UNNEEDED') { if (L.hold[e].length < K.LINK_QCAP) { m.from = from; m.to = to; L.hold[e].push(m); } return; }
          linkDeliver(from, to, m, L);
      }
    }
    const namesOwned = (a, b) => { const s = mySeat(); return !!s && s.hasCoord && !!s.linkRole(b, E.LR_OWNED); };
    // C++: mesh_fhop.inc:fhopSchedule   [the tail: a sponsored frame's dial side effects, without queueing it]
    function fhDialBehind(to, m, names, outside) {
      if (mySeated()) { lv.L16_DEFER = false; const r = pc.l16Refuse(me, to, m.t); lv.L16_DEFER = false; if (r) return; }
      const L = linkGet(me, to);
      if (pc.dialHeld(me, to)) return;   // L17.4 (C++ mesh_fhop.inc:fhopSchedule): the sponsor's dial is a dial: none to a seat L17 holds (the frame still rides the friend)
      if (L.state === LK_NONE && (names || outside)) startDial(me, to, L);
      else if (L.state === LK_CLOSED && L.view[mine(to)] === LK_CLOSED && !names && T() - L.askAt >= K.LINK_ASK_GAP) { L.askAt = T(); startDial(me, to, L); }
    }
    function deferDoor(from, to, m, L) {
      m.from = from; m.to = to; if (L.q.length < K.LINK_QCAP) L.q.push(m);
      if (!S.DOOR_PEND.some((p) => p.b === to)) S.DOOR_PEND.push({ a: from, b: to, at: T() });
    }

    // ---- closes ------------------------------------------------------------------------------------------------
    // the goodbye, then my end closes: the last frame on the ordered dc before a deliberate close
    function bye(x, why, L) {
      if (L && L.byeWhy) { why = L.byeWhy; L.byeWhy = null; }   // a DOOR-LIMIT hand-off names itself
      if (L) { L.byeOut = true; doorEndCount(L); }
      trace('PC-BYE', me, null, 'peer=%d why=%s', x, why);
      if (io.bye) { io.bye(x, L && L.opened ? why : null); return; }   // the page seam: goodbye (when the dc opened) then close
      if (L && L.opened) io.send(x, { t: 'pcbye', why });
      io.close(x);
    }
    // C++: mesh_link.inc:downAt   [the page has no event queue: the far end's down is my goodbye; my own end's down is a loss]
    function downAt(at, e, x, ep, why) {
      void ep;
      if (e !== me) { const L = LINKS.get(e); if (why === 'unneeded' && L && L.callClosed) GONEAT.set(e, at); bye(e, BYE_OF[why] || 'call', L); return; }   // L22: the far end sees my close at `at`
      lostNow(x, why, true);
    }
    // assigned once the pc laws exist (this function is built before createPcLaws)
    let greetRelease = () => {};
    // C++: mesh_link.inc:closeBoth   [my end of a deliberate close of both ends]
    function closeBoth(L, a, b, fail, why) {
      const x = other(a, b); if (L.state !== LK_OPEN && L.state !== LK_DIALING) return;
      greetRelease(a, b); greetRelease(b, a);   // a greeting slot dies with the claimant's pc
      L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1; L.view[mine(x)] = LK_CLOSED; lkCh(L, mine(x)); L.gone |= (1 << mine(x)); L.callClosed = true;
      bye(x, BYE_OF[why] || why, L);
    }
    // C++: mesh_link.inc:closeFrom   [my end closes and hears its own close: kick]
    function closeFrom(L, e, x, why) {
      if (L.state !== LK_OPEN) return;
      L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1;
      bye(x, BYE_OF[why] || why, L); lostNow(x, why, true);
    }
    // C++: mesh_link.inc:linkApply EV_DOWN   [my end saw its pc end; why without a goodbye is a loss]
    function lostNow(x, why, own) {
      const L = LINKS.get(x); if (!L) return; const e = mine(x), had = L.state === LK_OPEN;
      if (L.view[e] !== LK_DIALING) { L.view[e] = LK_CLOSED; lkCh(L, e); }
      if (L.state === LK_OPEN || L.state === LK_DIALING) { L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1; }
      doorEndCount(L);
      const s = mySeat(); if (!s || s.dead) return;
      if (L.agreed[e]) {
        L.agreed[e] = false; lkCh(L, e); L.closingAt[e] = -1; const h = L.hold[e];
        if (h.length && L.state === LK_CLOSED) { const q = h.slice(); h.length = 0; redial(x, L, q, 0); trace('L22-REDIAL', me, null, 'peer=%d held=%zu why=%s', x, q.length, why); }
        else h.length = 0;
      }
      if (why === 'unneeded') return;
      const dk = x; const it = TLDEB.get(dk);
      if (it !== undefined && T() - it < K.LINK_TL_DEBOUNCE) return;
      TLDEB.set(dk, T());
      trace('LINK-DOWN', me, null, 'peer=%d why=%s', x, why);
      if (why !== 'door-close' && why !== 'leave-close') { let other = false; for (const [p, O] of LINKS) if (p !== x && O.state === LK_OPEN) { other = true; break; } if (other) s.flapNote(x); }   // L14.15: my pc to x closed under me (not a door's close, not a goodbye) while another pc of mine held: the far end's doing, not my own network's
      if (why === 'disconnected-persist' || why === 'failed-persist' || why === 'leave-close' || why === 'greeter-gone') {
        s.l13DownAt.push(s.TICK); s.l13DownPeer.push(x); s.l13DownCrash.push(why === 'disconnected-persist' || why === 'failed-persist' || (why === 'greeter-gone' && had) ? 1 : 0);   // no connection of mine to x: the word is no crash I saw
        if (s.l13DownAt.length > 32) { s.l13DownAt.shift(); s.l13DownPeer.shift(); s.l13DownCrash.shift(); }
        if (why === 'disconnected-persist' || why === 'failed-persist') s.l13CrashAt = T();
      }
      const m = msg.newMsg('TRANSLOST'); m.id = x; m.to = me; m.from = -1; m.hard = HARD(why); m.pst = why === 'disconnected-persist' || why === 'failed-persist';
      io.deliver(m); void own;
    }

    // ---- the pc world for createPcLaws ---------------------------------------------------------------------------
    const phys = {
      linkFind, linkGet, lEnsure, startDial, linkDeliver, linkSchedule, closeBoth, closeFrom, downAt,
      pathOk: () => true, ldraw: (lo) => lo,
    };
    // linkWhy's friend-hop reason reads FH[me]: my relay roles, now (the ids are too wide for an array: only my own slot)
    const FH = { get length() { return me + 1; } };
    Object.defineProperty(FH, me, { get: () => o.fh.roles() });
    // L39.2, L41.4: a question about my cell, or a cell of my links, reaches me at my budget (the page passed no contest, so it read false)
    // C++: mesh_gaps3_fab.inc:l392Contest
    function l392Page(a, b, mt, ck) {
      const s = seats[a]; if (mt !== 'CHALLENGE' || !ck || !s || !s.hasCoord || s.state !== 3) return false;
      if (ckey(s.coord) !== ck && !s.ownedLinkCell(ck)) return false;
      return pc.l23GreetSlot(a, b, ck);
    }
    const P = {
      w, lv, seats, alive, isFrozen: () => false, radioOff: () => false, trace,
      busPush: (due, m) => busPush(m), schedL10, wireTx: () => {}, pairKey, grpReach: () => true,
      l392Contest: (a, b, mt, ck) => (o.l392Contest ? o.l392Contest(a, b, mt, ck) : l392Page(a, b, mt, ck)), relayMeter: () => {},
      fhopActive: () => !!o.fh, FH, fhopFriendFor: (a, b) => !!o.fh && a === me && o.fh.friendFor(a, b),
      phys, S, LINKS: new Map(), LINKPEERS, turnHeld: (a, x) => a === me && turnLink(x),
    };
    // a frame the laws post to the bus: to me, it is a frame for my seat; to x, it rides my dc to x
    let refusing = -1, refusedBusy = false;
    function busPush(m) {
      if (m.to === me) { io.deliver(m); return; }
      if (m.t === 'BUSY' && m.to === refusing) { refusedBusy = true; return; }   // an L16 refusal at my offer gate: no pc
      const L = LINKS.get(m.to); if (!L) return;
      if (L.state === LK_OPEN) linkDeliver(me, m.to, m, L); else if (L.state === LK_DIALING && L.q.length < K.LINK_QCAP) { m.from = me; L.q.push(m); }
    }
    // C++: mesh.cpp:schedL10   [an early frame rides an open link only]
    function schedL10(from, to, m) { const L = LINKS.get(to); if (!L || L.state !== LK_OPEN) return; const s = mySeat(); if (s) m.sr = s.sr; linkDeliver(from, to, m, L); }   // SUB.1: every frame carries its sender's door number, the link's own words (L22) too

    const pc = PCL.createPcLaws(P);
    greetRelease = (me, holder) => pc.l23GreetRelease(me, holder);
    const F = pc.fns;

    // ---- the seat's dials, my end ([end] in pclaws.js, minus the far end's L23 read: the far page refuses at its offer) ----
    // C++: none (page-only: the sim reads the callee for free). The sim's dialler skips a dial l23Refused(x, me) would refuse;
    // my page learns it only from the refusal, so it keeps the callee's l23Strike back-off per peer: the first refusal is free
    // (n>=2, as the callee's strike), then COOL0 doubling to COOL_MAX. Plain seat dials only: a dial for a queued frame
    // (linkSchedule) still reaches the callee's gate, which exempts greets, contests and needs.
    const DECL = new Map();   // x -> {until, last, n}
    function declNote(x) {
      if (DECL.size > 64 && !DECL.has(x)) DECL.clear();
      let k = DECL.get(x); if (!k) { k = { until: -1, last: -1, n: 0 }; DECL.set(x, k); }
      if (k.last >= 0 && T() - k.last > 4 * K.L23_COOL_MAX) k.n = 0; k.n++; k.last = T(); k.until = T() + Math.min(K.L23_COOL0 << Math.min(k.n - 1, 10), K.L23_COOL_MAX);
    }
    const declined = (x) => { const k = DECL.get(x); return !!k && k.n >= 2 && T() < k.until; };
    // REDIAL BACK-OFF (page-only, no sim twin; the hotel log of 11-27: one far seat's link was rebuilt about every 25 s for 8 minutes).
    // Every plain seat redial is a round. A round that follows the last one within 2 TURN_RETRY ticks counts against the pair
    // (a link that opened and was not asked for again for that long starts the count over). The first RB_FREE rounds are free; each
    // one after waits TURN_RETRY ticks, doubling up to TURN_RETRY_MAX_X times that (TURN.10's wait, the global timings).
    // Only plain seat redials wait: a frame's dial, a door and a hold dial are never held here.
    const RB_FREE = 3, RB = new Map();   // x -> {n, until, last}
    function rbHeld(x) { const r = RB.get(x); return !!r && T() < r.until; }
    function rbDial(x) {
      if (RB.size > 64 && !RB.has(x)) RB.clear();
      let r = RB.get(x); if (!r) { r = { n: 0, until: -1, last: -1 }; RB.set(x, r); }
      if (r.last >= 0 && T() - Math.max(r.last, r.until) >= 2 * K.TURN_RETRY) r.n = 0;   // quiet for a while (past any wait I set): a fresh start
      r.last = T(); r.n++;
      if (r.n > RB_FREE) { const wait = Math.min(K.TURN_RETRY * Math.pow(2, r.n - RB_FREE - 1), K.TURN_RETRY * K.TURN_RETRY_MAX_X); r.until = T() + wait; trace('REDIAL-BACKOFF', me, null, 'peer=%d n=%d wait=%d', x, r.n, wait); }
    }
    // C++: mesh_link.inc:fabricDial
    function fabricDial(a, x) {
      if (a !== me || x < 0 || x === me) return;
      if (pc.dialHeld(me, x)) return; if (pc.l18NoDial(me, x)) return;
      if (declined(x)) return;   // the sim's l23Refused(x, me), from the callee's last word
      if (rbHeld(x)) return;
      pc.noteCall(me, x); pc.l23MakeRoom(me, x);
      const L = linkGet(me, x); if (L.state === LK_NONE || L.state === LK_CLOSED) { rbDial(x); startDial(me, x, L); L.dialHow = 1; }
    }
    // C++: mesh_link.inc:fabricHoldDial
    // L7.16: the holder dials the seeker it holds: an answer door like the PLACE's own (line "L.dialHow = 3" in linkSchedule), under every door
    // limit; past them nothing is dialled now and the PLACE dials as before.
    function fabricHoldDial(a, x) {
      if (a !== me || x < 0 || x === me || !mySeated() || farSeated(x)) return;
      const L = linkGet(me, x); if (!(L.state === LK_NONE || L.state === LK_CLOSED)) return;
      if (pc.dialHeld(me, x) || pc.l18NoDial(me, x) || declined(x)) return;
      lv.L16_DEFER = false; { const r = pc.l16Refuse(me, x, 'PLACE'); lv.L16_DEFER = false; if (r) return; }
      trace('L7.16-DIAL', me, null, 'nc=%d', x);
      pc.noteCall(me, x); L.askAt = T(); startDial(me, x, L); L.dialT = mtI('PLACE'); L.dialHow = 3;
    }
    // C++: mesh_link.inc:l716Holds
    const l716Holds = (x) => { const s = mySeat(); if (!s) return false; for (const h of s.held) if (h.m.nc === x) return true; return false; };
    // C++: mesh_link.inc:fabricDialJoin
    function fabricDialJoin(a, x) {
      if (a !== me || x < 0 || x === me) return;
      if (pc.l18NoDial(me, x)) return; if (pc.dialHeld(me, x)) return;
      if (declined(x)) return;   // as fabricDial
      pc.noteCall(me, x); pc.l23MakeRoom(me, x);
      const L = linkGet(me, x); if (L.state === LK_NONE || L.state === LK_CLOSED) { startDial(me, x, L); L.dialHow = 2; } else if (L.state === LK_DIALING) { L.view[mine(x)] = LK_DIALING; lkCh(L, mine(x)); }
    }
    // C++: mesh_link.inc:fabricDialUplink   [UPOFFER rides the dc as its first frame]
    function fabricDialUplink(a, x, refer, via) {
      void refer; if (a !== me || x < 0 || x === me) return false;
      if (io.via) io.via(x, via != null && via >= 0 && via !== x && via !== me ? via : -1);   // L50.4.1: this dial's signal starts on the pc the offer came by
      const L0 = LINKS.get(x); const had = !!L0 && (L0.state === LK_OPEN || L0.state === LK_DIALING);
      upNext = x; try { fabricDialJoin(me, x); } finally { upNext = -1; } const L = LINKS.get(x); if (L && L.state === LK_DIALING) L.uplink = true;
      if (L && (L.state === LK_OPEN || L.state === LK_DIALING)) { const u = msg.newMsg('UPOFFER'); u.id = me; u.tag = had ? 1 : 0; u.to = x; u.from = me; u.lk = -1; busPush(u); }
      return true;
    }
    // C++: mesh_link.inc:fabricUpDecline   [the decline and its referrals go first, then the goodbye]
    function fabricUpDecline(a, h, refer) {
      if (a !== me || h < 0 || h === me) return;
      const d = msg.newMsg('BUSY'); d.tag = 14; d.id = me; d.from = me; d.to = h; d.lk = -1; d.list = refer.slice(); busPush(d);
      const L = LINKS.get(h); if (L && (L.state === LK_DIALING || L.state === LK_OPEN)) closeBoth(L, me, h, false, 'declined');
    }
    // C++: mesh.cpp:fabricKickClose
    function fabricKickClose(a, x) { if (a !== me || x < 0 || x === me) return; const L = LINKS.get(x); if (L && L.state === LK_OPEN) closeFrom(L, me, x, 'voted-off'); }
    // C++: mesh_link.inc:fabricOpenPeers
    function fabricOpenPeers(a) { const out = []; if (a !== me) return out; for (const [x, L] of LINKS) if (L.state === LK_OPEN && F.fabricLinkState(a, x) === LS_OPEN) out.push(x); return out; }
    // C++: mesh.cpp:fabricLinkOpen
    function fabricLinkOpen(a, x) { return F.fabricLinkState(a, x) === LS_OPEN; }
    // C++: mesh_link.inc:fabricDoorDrop   [pclaws.js's, then my goodbye: l16Close's far down]
    function fabricDoorDrop(a, x) {
      if (a !== me) return; const L = LINKS.get(x); const dialling = !!L && L.state === LK_DIALING;
      F.fabricDoorDrop(a, x); if (dialling && L.state !== LK_DIALING) bye(x, 'door', L);
    }

    // ---- the [fabric] halves, my end only ------------------------------------------------------------------------
    // C++: mesh_rcfollow_fab.inc:l1611Guard   [x = me: I close one of my own doors when a new pc would pass my S1 budget]
    function l1611Mine(y, L) {
      const s = mySeat(); if (!s || !(s.hasCoord && s.state === 3 && s.coord.pc === 0)) return;
      const h = pc.l1610Held(me); let n = h.n;
      if (L && (L.state === LK_OPEN || L.state === LK_DIALING || L.view[mine(y)] === LK_OPEN)) n--;
      if (n + 1 <= pc.pcBudget(me, E.PB_S1)) return;
      let best = null, bestK = -1, bestRank = -1, bestIdle = -1;
      for (const p of LINKPEERS[me] || []) {
        if (p === y) continue; const D = LINKS.get(p); if (!D || !D.outside || D.outside === 3 || (D.state !== LK_OPEN && D.state !== LK_DIALING)) continue;
        if (!(D.outside & (1 << theirs(p)))) continue; if (pc.l15Names(me, p)) continue;
        const rank = pc.doorHeard(D, me, p) ? 1 : 0; const idle = T() - D.dProg;
        if (rank > bestRank || (rank === bestRank && (idle > bestIdle || (idle === bestIdle && p < bestK)))) { best = D; bestK = p; bestRank = rank; bestIdle = idle; }
      }
      if (!best) return;
      lv.L1611_SHED = (lv.L1611_SHED || 0) + 1; trace('L16.11-SHED', me, null, 'peer=%d for=%d pcs=%d sat=%d idle=%lld', bestK, y, n, bestRank, bestIdle);
      closeDoor(best, bestK);
    }
    // C++: mesh_link.inc:l16Close   [an open door's far down is my goodbye (downAt); a dialling one only closes my pc]
    function closeDoor(L, x) { const dialling = L.state === LK_DIALING; pc.l16Close(L, me, x); if (dialling) bye(x, 'door', L); }
    // C++: mesh_link.inc:l15Doors   [k = me: my door closes once I sit and my seat no longer needs it]
    function l15Mine() {
      for (const x of [...LINKS.keys()].sort((a, b) => a - b)) {
        const L = LINKS.get(x); if (!L.outside || L.state !== LK_OPEN || L.half) continue;
        if (!(L.outside & (1 << mine(x))) || !pc.l15Seated(me)) continue;
        if ((L.outside & (1 << theirs(x))) && !pc.doorHeard(L, me, x)) continue;
        if (pc.l15Names(me, x) || pc.l15NamedBy(me, x)) continue;
        { let other = false; for (const [p, O] of LINKS) if (p !== x && O.state === LK_OPEN && (pc.l15Names(me, p) || pc.l15NamedBy(me, p))) { other = true; break; } if (!other) continue; }   // my only channel carries the setup of my first link (L15.5.1: a pc my view does not name is no link of the cell I sit in)
        if (L.backAt[mine(x)] >= 0 && T() - L.backAt[mine(x)] < K.L15_BACK_HOLD) continue;
        if (pc.l157Swept(me, x)) continue;   // L15.7: a seat I swept without its goodbye is back: its door is how it hears its fate (L11.5)
        L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1; L.view[mine(x)] = LK_CLOSED; lkCh(L, mine(x));
        trace('DOOR-CLOSE', me, null, 'peer=%d', x); lv.L15_CLOSED = (lv.L15_CLOSED || 0) + 1;
        bye(x, 'door', L); L.outside = 0;
      }
    }
    const DOOR_FIRST_FRAME = 4;   // ticks a just-opened door waits for the frame that dialled it (L16_ANS_IDLE)
    // C++: mesh_link.inc:l16Doors   [g = me: my doors' limits and my count; the joiner end marks its door seated]
    function l16Mine() {
      S.DOORN[me] = 0; S.DOORK[me] = 0;
      for (const x of [...LINKS.keys()].sort((a, b) => a - b)) {
        const L = LINKS.get(x); if (!L.outside || L.outside === 3 || (L.state !== LK_OPEN && L.state !== LK_DIALING)) continue;
        const kMe = !!(L.outside & (1 << mine(x)));
        if (kMe) { if (mySeated()) L.dSat = true; continue; }   // I am the outside end: the greeter's limits are its own
        if (farSeated(x)) L.dSat = true;
        const heard = pc.doorHeard(L, me, x); const named = pc.l15Names(me, x) || pc.l15NamedBy(me, x) || (!!mySeat() && (mySeat().l14Serve(x) || mySeat().l14Up === x));   // L14: my uplink, or one I took, is no door (in the sim both ends are seated); my view need not hold the head's cell
        let owes = false; if (L.dHomedE && mySeat()) { const w = mySeat().whAsk.get(x); owes = (w !== undefined && T() - w <= K.ISLAND_WAIT); }   // L16.16: I answered this knocker with no room and keep its ask: the door waits for my seat
        if (!owes && mySeat()) { const w = mySeat().refAsk.get(x); owes = (w !== undefined && T() - w <= K.ISLAND_WAIT); }   // SUB.13.6 (C++: mesh_link.inc:l16Doors): nor is the door to a knocker I referred (a TURN seat): its "you alone" may come over it, and it enters my new door over it
        if (!heard && !named && L.dBorn >= 0 && !owes && !l716Holds(x)) {   // L7.16: nor the door of a seeker whose FIND I hold
          const idle = T() - L.dProg, age = T() - L.dBorn; let why = null;
          const placed = !!(L.dPlaced & (1 << mine(x)));   // L16.3.1: the placee closes it (L15.5), or the life limit from the PLACE
          if (!placed && L.dHoAt >= 0 && T() - L.dHoAt >= K.L16_HO_CLOSE && !(L.dOwed && L.dWait >= 0)) why = 'handed';
          else if (L.dGw && !L.dIn) { if (idle > K.L16_GW_IDLE && !(L.dWait >= 0)) why = 'gw-idle'; else if (age > K.L16_GW_LIFE) why = 'gw-life'; }
          else if (placed) { if (idle > K.L16_LIFE) why = 'life'; }
          else if (L.dIn && L.state === LK_OPEN && !L.dAsked && L.dProg === L.dBorn) { if (age > DOOR_FIRST_FRAME) why = 'unnamed'; }   // the sim delivers the dial's queued frame with the open; here it follows the dc's open over the verify chain
          else if (L.dIn && !L.dAsked && L.state === LK_OPEN && idle > K.L16_ANS_IDLE) why = 'idle';
          else if (idle > K.L16_IDLE && !(L.state === LK_DIALING && dialChecked(x, L))) why = 'idle'; else if (L.state === LK_OPEN && T() - L.dOpenAt > K.L16_LIFE) why = 'life';   // a door's life runs from its open; a dial ends on its own clock
          if (why) {
            const c0 = why[0];
            trace('DOOR-LIMIT', me, null, 'peer=%d why=%s age=%lld idle=%lld', x, why, age, idle);
            L.byeWhy = c0 === 'h' ? 'handed' : 'door';
            closeDoor(L, x);
            if (c0 !== 'u' && c0 !== 'h' && !forgiven.has(x)) { const k = hash.idPair(me, x); const c = pc.S.L16COOL.get(k) || [0, 0]; c[1]++; c[0] = T() + K.L16_COOL * (1 << Math.min(c[1] - 1, 4)); pc.S.L16COOL.set(k, c); }
            continue;
          }
        }
        if (!heard && !named) { S.DOORN[me]++; if (!L.dIn) S.DOORK[me]++; }
      }
    }
    // C++: mesh_link.inc:l22Tick   [e = my end]
    function l22Mine() {
      const ask = [], close2 = [], alone = []; const aloneIdle = new Set();
      for (const x of [...LINKS.keys()].sort((a, b) => a - b)) {
        const L = LINKS.get(x); const e = mine(x);
        if (!L.agreed[e] || L.closingAt[e] < 0 || T() - L.closingAt[e] <= K.L22_CLOSE_WAIT) continue;
        const q = L.hold[e]; L.hold[e] = []; L.agreed[e] = false; lkCh(L, e); L.closingAt[e] = -1;
        trace('L22-CLOSE-TIMEOUT', me, null, 'peer=%d held=%zu', x, q.length);
        if (L.state === LK_OPEN) F.l22Close(me, x);
        if (q.length > 0 && L.state === LK_CLOSED) { redial(x, L, q, 0); trace('L22-REDIAL', me, null, 'peer=%d held=%zu why=timeout', x, q.length); }
      }
      const s = mySeat(); if (!s || s.dead) return;
      for (const x of [...LINKS.keys()].sort((a, b) => a - b)) {
        const L = LINKS.get(x); if ((L.state !== LK_OPEN && L.state !== LK_DIALING) || L.half) continue;
        const d = mine(x);
        if (L.outside && pc.doorEnd(L, me, x)) { L.nnAt[d] = -1; continue; }
        if (F.l22Need(me, x) || (s.hostile & E.H_HOLDS_)) { L.nnAt[d] = -1; continue; }
        if (L.nnAt[d] < 0) { L.nnAt[d] = T(); continue; }
        if (L.state === LK_OPEN && T() - L.nnAt[d] >= K.L23_BOUND && (T() - Math.max(L.txAt[theirs(x)], L.nnAt[d]) >= K.L23_BOUND || pc.l23Suspect(me, x) || T() - L.nnAt[d] >= K.L23_LONG)) {
          if (T() - Math.max(L.txAt[theirs(x)], L.nnAt[d]) >= K.L23_BOUND) aloneIdle.add(x); alone.push(x); continue;
        }
        if (L.state === LK_OPEN && T() - L.nnAt[d] >= K.L22_SETTLE && T() - L.farAsk[d] <= K.L222_FRESH && !L.agreed[d]) { L.farAsk[d] = -1000000; L.nnAsk[d] = T(); close2.push(x); continue; }
        if (L.state === LK_OPEN && T() - L.nnAt[d] >= K.L22_SETTLE && T() - L.nnAsk[d] >= K.L22_ASK && !L.agreed[d]) { L.nnAsk[d] = T(); ask.push(x); }
      }
      for (const x of close2) { trace('L22.2-CLOSE', me, null, 'peer=%d', x); F.l22CloseAsk(me, x); }
      for (const x of ask) { const m = msg.newMsg('UNNEEDED'); m.id = me; trace('L22-ASK', me, null, 'peer=%d', x); schedL10(me, x, m); }
      for (const x of alone) { const L = LINKS.get(x); const ee = mine(x); const asked = !!L && L.nnAsk[ee] >= 0 && L.nnAsk[ee] - L.nnAt[ee] >= K.L22_ASK && aloneIdle.has(x); pc.l23CloseAlone(me, x, asked); }
    }
    // C++: mesh_link.inc:linkTick DOOR_PEND   [my deferred doors dial once my count allows]
    function pendMine() {
      const keep = [];
      for (const pr of S.DOOR_PEND) {
        const L = linkGet(me, pr.b); if (L.state === LK_DIALING || L.state === LK_OPEN || L.q.length === 0) continue;
        if (T() - pr.at > 8) { lv.L16_PENDDROP = (lv.L16_PENDDROP || 0) + 1; L.q = []; continue; }
        if ((S.DOORN[me] || 0) >= pc.pcBudget(me, E.PB_DOORS) || pc.l1610Full(me)) { keep.push(pr); continue; }
        if (pc.l16Mobile(me) && !pc.l16MobBudget(me)) { keep.push(pr); continue; }
        startDial(me, pr.b, L); L.dialT = mtI(L.q[0].t); L.dialHow = 3;
      }
      S.DOOR_PEND = keep;
    }
    // C++: mesh_fhop.inc:fhDoorNote / fhDoorOpened / fhDoorDue   [my end: the seated one]
    // FHOP.8: a door to a knocker whose offer and answer crossed at my seated end starts its ICE clock. When the pc has had
    // one dial's time (FHOP_DOOR_STALL) and has not opened, the page calls a friend to the door (o.fh.doorDue: env.js).
    // opened() ends the clock; the knocker's own end never runs one.
    const FHDOOR = new Map();   // knocker -> the tick its door's signalling crossed
    function fhDoorNote(x, L) {
      if (!o.fh || !o.fh.doorDue || !mySeated() || !L || !L.outside || L.outside === 3 || !(L.outside & (1 << theirs(x))) || FHDOOR.has(x)) return;
      FHDOOR.set(x, T()); trace('FH-DOOR-NOTE', me, null, 'peer=%d', x);
    }
    // the page's own word that a description from a page at the door reached my seated end over the relay (its boot
    // carries dr): its offer, or its answer to my own offer, whichever end dialled. A door pc that never opens never
    // reaches offer() or answered() here, since its mark rides the data channel
    function fhDoorOuter(x) { if (!o.fh || !o.fh.doorDue || !mySeated() || x === me || x < 0 || FHDOOR.has(x)) return; const L = LINKS.get(x); if (L && L.state === LK_OPEN) return; FHDOOR.set(x, T()); trace('FH-DOOR-NOTE', me, null, 'peer=%d relay=1', x); }
    function fhDoorTick() {
      if (!FHDOOR.size) return;
      for (const [x, at] of [...FHDOOR]) {
        if (T() - at < K.FHOP_DOOR_STALL) continue;   // the crossing is an answered dial: one not open FHOP_DOOR_STALL later has stalled, and the friend path starts beside it (the dial keeps its own verdict)
        FHDOOR.delete(x); const L = LINKS.get(x); if (L && L.state === LK_OPEN) continue;
        trace('FH-DOOR-DUE', me, null, 'peer=%d', x); o.fh.doorDue(x);
      }
    }
    // C++: mesh_link.inc:dialOver   [no answer: LINK_DIAL_FAIL from the dial's start; answered: LINK_DIAL_ICE from the answer. The browser's own verdict comes at 15 s or never]
    const dialOver = (L) => T() - L.dialAt >= K.LINK_DIAL_FAIL || (L.ansAt >= 0 && T() - L.ansAt >= K.LINK_DIAL_ICE);
    // L8.54.12 (C++: mesh_net.inc:DOORV): peer -> the tick my answered dial to it gave up for want of a path. It stands
    // RELAY_TTL, or until a connection between us opens.
    // Each verdict keeps my network's tag: on another network it is spent (C++: mesh_net.inc:netSetGrp).
    const DOORV = new Map();
    const myNet = () => (o.netTag ? String(o.netTag() || '') : '');
    const doorVerdict = (x) => { const v = DOORV.get(x); return v !== undefined && T() - v.t <= K.RELAY_TTL && v.tag === myNet(); };
    // C++: mesh_link.inc:dialChecked   [L8.54.12, the fact: my answered pc's own ICE word says a check got through (a pair succeeded:
    // ICE connected or completed): the path is there and the open is slow. 'new' = no check sent yet (no remote candidate): no verdict]
    const iceOf = (x) => (io.ice ? io.ice(x) : null);
    const dialChecked = (x, L) => { if (L.ansAt < 0) return false; const i = iceOf(x); return i === 'connected' || i === 'completed'; };
    function dialTimeouts() {
      for (const [x, L] of LINKS) {
        if (L.state !== LK_DIALING || turnLink(x)) continue;   // a TURN link's dial has its own budget (the link manager closes it as dialfail)
        const checked = dialChecked(x, L);
        if (!(checked ? T() - L.dialAt >= K.LINK_DIAL_FAIL : dialOver(L))) continue;   // L8.54.12 (the fact): a checked dial is slow, not walled: it runs on to LINK_DIAL_FAIL
        if (!checked && L.ansAt >= 0 && T() - L.ansAt >= K.LINK_DIAL_ICE && iceOf(x) !== 'new') DOORV.set(x, { t: T(), tag: myNet() });   /* L8.54.12 (C++: mesh_net.inc:doorVFail): answered, checks sent and none answered */
        else if (L.ansAt < 0 && L.dialBy === me) DOORV.delete(x);   // L8.54.14 (C++: mesh_net.inc:doorVGone): nobody answered my offer: my verdict on that page is spent
        dialFailed(x); io.close(x);
      }
    }

    // ---- the page face -----------------------------------------------------------------------------------------
    function tick() {
      const s = mySeat(); if (!s || s.dead) return;
      linkGoneTick();   // the sim's link events (EV_DOWN) apply first in a tick
      dialTimeouts(); fhDoorTick();
      if (S.DOOR_PEND.length) pendMine();
      turnNoDoors(); l15Mine(); l16Mine(); l22Mine();
      pc.S.L16CLOSING.length = 0; pc.S.LDOORS.clear();   // the fabric door sweeps' lists: my end recounts each tick
    }
    // the callee's gate on an incoming offer: L23 (refused), L16 (busy over the relay); else my end starts DIALING
    function offer(x, mk) {
      mk = mk || {}; const s = mySeat(); if (!s || s.dead || x === me || x < 0) return false;
      DECL.delete(x);   // its offer reached me: its refusal is old news
      { const D = LINKS.get(x); if (D && D.outside && D.dBorn >= 0) D.dProg = T(); }   // a signal on a live dial keeps its door: the two ends share one connection
      const sat = mk.s ? 1 : 0;
      const f = far(x); f.seated = sat; if (mk.tier) f.tier = mk.tier;
      const mt = mk.mt || null, ck = mk.ck || 0;
      // A mark that names no frame is a bare dial, judged as the sim judges fabricDial: L23 reads no type (it used to be gated
      // as a call here, which the sim never did: a healer's bare dial past the class budget was refused on the page only);
      // L16.10.1 then holds a greeter's pc budget against every seated dialler it has no reason for, named frame or not.
      let l23r, l1610r = false; offering = x; try { l23r = pc.l23Refused(me, x, mt, ck); if (!l23r && sat) l1610r = pc.l16101Refuse(me, x); } finally { offering = -1; }
      if (l23r || l1610r) { trace('PC-REFUSE', me, null, 'peer=%d why=%s', x, l23r ? 'l23' : 'l1610'); io.refuse(x, { busy: 0 }); return false; }
      if (!(sat && seatedWord(x))) {   // L16: an outside knocker at my door (a seated dialler's own door count gated it at its end)
        refusing = x; refusedBusy = false; lv.L16_DEFER = false; let r;
        try { r = pc.l16Refuse(x, me, mt); } finally { refusing = -1; }
        lv.L16_DEFER = false;
        if (r) { trace('PC-REFUSE', me, null, 'peer=%d why=l16 busy=%d', x, refusedBusy ? 1 : 0); io.refuse(x, { busy: refusedBusy ? 1 : 0 }); return false; }
      }
      const L = linkGet(me, x);
      if (L.state === LK_OPEN) return true;   // a fresh offer over an open pc (ICE restart): the page's, no law change
      if (L.state !== LK_DIALING) {
        let oo = 0; if (!mySeated()) oo |= (1 << mine(x)); if (!sat) oo |= (1 << theirs(x));
        freshState(L, x, me); doorInit(L, x, me, oo); if (!oo) l1611Mine(x, L);
      }
      L.view[mine(x)] = LK_DIALING; lkCh(L, mine(x)); if (mk.up) L.uplink = true;
      if (L.state === LK_DIALING && L.ansAt < 0) L.ansAt = T();   // DIAL.ICE: I hold its offer and answer now
      fhDoorNote(x, L);   // FHOP.8: my answer goes back to a knocker's offer: the door's ICE clock starts
      return true;
    }
    // the callee's answer mark reached my dial: its seated flag sets the far end's door bit (my view only guessed it)
    function answered(x, mk) {
      const L = LINKS.get(x); if (!L || !mk) return; const sat = mk.s ? 1 : 0; const f = far(x); f.seated = sat; if (mk.tier) f.tier = mk.tier;
      if (L.state !== LK_DIALING && L.state !== LK_OPEN) return;
      L.ans = true;   // L13.41: the far page is alive on the relay (its socket answered my offer)
      if (L.state === LK_DIALING && L.ansAt < 0) L.ansAt = T();   // DIAL.ICE: both descriptions are here; only the path check is left
      if (L.outside && L.dBorn >= 0) L.dProg = T();   // as offer
      const oo = (L.outside & (1 << mine(x))) | (sat ? 0 : (1 << theirs(x)));
      if (oo !== L.outside) { doorEndCount(L); L.dUncounted = false; L.dG = -1; doorInit(L, L.dialBy, L.dialBy === me ? x : me, oo); if (!oo) l1611Mine(x, L); }
      if (L.state === LK_DIALING) fhDoorNote(x, L);   // FHOP.8: a knocker answered my dial: the door's ICE clock starts
    }
    // DIAL.ICE (C++: mesh_link.inc sigAt, "the tick the answer lands at the dialler"): the far page's answer to MY dial reached
    // me over the relay. Its clock starts here, not at the data channel's mark: a pair that finds no path never opens its
    // channel, so a clock fed only by the mark never ran, the dial lasted LINK_DIAL_FAIL and no L8.54.12 verdict was kept
    function crossed(x) {
      const L = LINKS.get(x); if (!L || L.state !== LK_DIALING || L.dialBy !== me || L.ansAt >= 0) return;
      L.ans = true; L.ansAt = T(); trace('DIAL-CROSSED', me, null, 'peer=%d', x);
    }
    // C++: mesh_link.inc:linkOpenNow   [my end]
    function opened(x) {
      FHDOOR.delete(x);   // C++: mesh_fhop.inc:fhDoorOpened (FHOP.8: the door opened)
      DOORV.delete(x);   // L8.54.12 (C++: mesh_net.inc:doorVOpen): a path: no verdict stands
      const L = LINKS.get(x); if (!L) return; L.room[mine(x)] = S.ROOMSTEP[me] || 0;   /* L8.61.2 */ if (L.state === LK_OPEN) { renewed(x, L); return; }
      turnNoDoor(x, L);
      DECL.delete(x);
      L.state = LK_OPEN; L.openEp = L.epoch; L.half = 0; L.halfAt = -1; L.stuck = false; L.view[0] = L.view[1] = LK_OPEN; lkCh(L, 0); lkCh(L, 1); L.opened = true;
      L.byeIn = L.byeOut = false; L.callClosed = false; L.gone = 0;   // a new pc: the last one's close says nothing about it
      if (L.outside && L.dBorn >= 0) { L.dProg = T(); L.dOpenAt = T(); }
      const s = mySeat(); if (s) { s.dials.opened(x); let hello = s.l13Across.delete(x); for (const [ck, v] of s.l13SplitCell) if (v[0] === x) { trace('L13.41-JOINED', me, null, 'peer=%d', x); s.l13SplitCell.delete(ck); hello = true; }
        if (!hello && !L.outside && s.hasCoord && s.state === 3) { let named = false; for (const v of s.occ.values()) if (v === x) { named = true; break; } if (!named) hello = true; }   // L13.41.2: a pc between members to a seat my view names nowhere (the page cannot read the far seat's state: a door pc is outside, every other pc is between members)
        if (hello && s.l1341Hello.length < 64) s.l1341Hello.push(x); s.l213HeadPc(x); }
      if (L.wasOpen) trace('LINK-UP', me, null, 'peer=%d', x); L.wasOpen = true;
      // A "gone" is about the connection it was seen on (lostNow), never the one opened after it: x is here, so an earlier crash note ends.
      if (s) for (let q = 0; q < s.l13DownPeer.length; q++) if (s.l13DownPeer[q] === x) s.l13DownCrash[q] = 0;
      const q = L.q; L.q = [];
      if (s && q.some((m) => seatM.l13Frame(m)) && seatM.roomTerm(s, -1)) pc.noteCall(me, x);
      for (const m of q) linkDeliver(me, x, m, L);
    }
    // every verified dc frame from x, before the inbox: the goodbye is mine; the rest get my end's link stamp
    function frame(x, m, direct) {
      const L = LINKS.get(x);
      if (m && m.t === 'pcbye') { byeIn(x, BYE.includes(m.why) ? m.why : 'call'); return true; }
      // (A leaver's own goodbye is exempt: sent before its close, but the page's seal and signature checks can hand it over after the close is seen; the sim has no such gap.)
      const own = !!m && m.t === 'LEAVE' && m.bye && m.id === x;
      if (!L) {
        if (!ERASED.has(x)) return false;
        if (!own) { lv.ERASEDROPS = (lv.ERASEDROPS || 0) + 1; trace('ERASEDROP', me, null, 'from=%d mt=%d', x, mtI(m.t)); return true; }   // L13.34: a frame that crossed an orderly close both ends saw (C++: mesh_link.inc:closedDrop)
        if (direct && (m.rvia === undefined || m.rvia < 0)) m.lk = x;   // the goodbye is first-hand, as on the Link it rode
        return false;
      }
      if (!own && L.state !== LK_OPEN && L.wasOpen && (L.view[mine(x)] === LK_CLOSED || (L.gone & (1 << mine(x))))) { lv.CLOSEDROPS = (lv.CLOSEDROPS || 0) + 1; trace('CLOSEDROP', me, null, 'from=%d mt=%d', x, mtI(m.t)); return true; }
      doorProg(L, m.t, m);
      if (m.dsat !== undefined && L.outside) far(x).seated = m.dsat ? 1 : 0;
      // first-hand only off the sender's proven dc, on my Link, not routed (sim linkDeliver; 0.9.24 ingest)
      if (direct && (m.rvia === undefined || m.rvia < 0)) { L.txAt[theirs(x)] = T(); m.lk = x; m.lkEp = L.epoch; }
      return false;
    }
    // the far end hung up on purpose: NONE at my end, no loss
    function byeIn(x, why) {
      const L = LINKS.get(x); if (!L) return; const e = mine(x);
      trace('PC-BYE-IN', me, null, 'peer=%d why=%s', x, why);
      L.byeIn = true; doorEndCount(L);
      if (why === 'leave') { const s = mySeat(); if (s && !s.dead) { s.l45Bye(x); s.saidFab(x, seatM.MW_BYE); } }   // L45: the page's own word for the sim's leave-close; M.7.1 / L3.15.2: its page closed our pair on its goodbye, the Fabric says bye
      if (L.state === LK_OPEN || L.state === LK_DIALING) { L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1; }
      L.view[e] = LK_CLOSED; lkCh(L, e); L.gone |= (1 << e); L.callClosed = true; L.outside = 0;
      if (L.agreed[e]) {
        L.agreed[e] = false; lkCh(L, e); L.closingAt[e] = -1; const h = L.hold[e];
        if (h.length) { const q = h.slice(); h.length = 0; redial(x, L, q, 0); trace('L22-REDIAL', me, null, 'peer=%d held=%zu why=%s', x, q.length, why); return; }
      } else if (why === 'unneeded' || why === 'door') {   // L37.4 / L37.4.2: a close I did not ask for (unneeded, or the far end's door); the FINDs I handed to that pc in its last ticks go again on a fresh dial
        const s = mySeat(); const q = s && !s.dead ? l374Take(x) : [];
        if (q.length) { trace('L37.4-RESEND', me, null, 'peer=%d n=%zu state=%d', x, q.length, L.state); redial(x, L, q, 3); return; }
      }
      io.close(x);
      if (why === 'unneeded') linkErase(x);   // L13.34: the far end's L22 close, and both ends have now seen it
    }
    // the pc or dc died at my end; after a goodbye either way it is no loss
    function lost(x, why) {
      const L = LINKS.get(x); if (!L) return;
      if (L.byeIn || L.byeOut || (L.callClosed && (L.gone & (1 << mine(x))))) return;
      if (L.state === LK_DIALING && !L.opened) { dialFailed(x); return; }
      io.close(x, 'lost');   // one Link per pair, and a close is real: no open channel stays behind a closed Link. First, so a redial below finds no old channel
      lostNow(x, why || 'dc-close', false);
    }
    // the page closed this pc on its own, with its goodbye: an orderly close at my end too, no loss
    function pageClosed(x) {
      const L = LINKS.get(x); if (!L) return;
      if (L.state === LK_OPEN || L.state === LK_DIALING) { L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.half = 0; L.halfAt = -1; }
      L.byeOut = true; doorEndCount(L); L.view[mine(x)] = LK_CLOSED; lkCh(L, mine(x)); L.gone |= (1 << mine(x)); L.callClosed = true; L.outside = 0;
      trace('PC-PAGECLOSE', me, null, 'peer=%d', x);
    }
    // C++: mesh_link.inc:linkApply EV_DIAL failure   [my end]
    function dialFailed(x, bounced) {
      const L = LINKS.get(x); if (!L || L.state !== LK_DIALING) return;
      const s = mySeat(); if (s) { if (L.dialBy === me && !bounced) s.dials.holdLost(x, s.TICK);   /* L17.5: a relay bounce (nosock) is no dial that went nowhere: no hold */ s.dials.failed(x, s.TICK, true); }
      L.state = LK_CLOSED; L.epoch = (L.epoch + 1) >>> 0; L.q = []; doorEndCount(L);
      if (L.view[mine(x)] === LK_DIALING || L.view[mine(x)] === LK_NONE) { L.view[mine(x)] = LK_CLOSED; lkCh(L, mine(x)); }
      trace('PC-DIALFAIL', me, null, 'peer=%d', x);
      if (s && L.dialBy === me && L.ans && L.wasOpen) l1341Note(s, x);
    }
    // C++: mesh_link.inc:l1341Note   [my dial to a peer I once held a pc with found no path while its page answered: a split, not a leave]
    function l1341Note(s, x) {
      for (const [ck, ox] of s.occ) if (ox === x) { const c = s.l13SplitCell.get(ck); if (!c || c[1] !== s.TICK) trace('L13.41-SPLIT', me, s.hasCoord ? s.coord : null, 'peer=%d', x); s.l13SplitCell.set(ck, [x, s.TICK]); }
      if (s.l13SplitCell.size > 64) s.l13SplitCell.clear();
      s.l13Across.set(x, s.TICK); if (s.l13Across.size > 64) s.l13Across.clear();   // L13.41.3: the peer itself stays mine to dial, whoever my view seats in its cell
    }
    // my offer came back refused: L16 busy -> BUSY for the seat; L23 -> my dial just ends (the sim drops it).
    // The callee's gate runs on the open dc, so my end may already read open: a refused dial never opened.
    function refused(x, info) {
      const L = LINKS.get(x);
      if (L && (L.state === LK_DIALING || L.state === LK_OPEN)) { L.state = LK_NONE; L.epoch = (L.epoch + 1) >>> 0; L.q = []; L.view[mine(x)] = LK_NONE; lkCh(L, mine(x)); doorEndCount(L); io.close(x, 'refused'); }
      if (!(info && info.busy)) declNote(x);   // L23: remember it (fabricDial); L16 busy has its own BUSY path
      if (info && info.busy) { const b = msg.newMsg('BUSY'); b.id = x; b.from = -1; b.to = me; b.lk = -1; io.deliver(b); }
    }
    // the page's leave: a goodbye on every open pc (the seat's LEAVE went out before)
    function leaveAll() { for (const [x, L] of LINKS) if (L.state === LK_OPEN || L.state === LK_DIALING) { L.state = LK_CLOSED; L.view[mine(x)] = LK_CLOSED; lkCh(L, mine(x)); L.gone |= (1 << mine(x)); bye(x, 'leave', L); } }

    const fns = Object.assign({}, F, {
      fabricDial, fabricHoldDial, fabricDialJoin, fabricDialUplink, fabricUpDecline, fabricKickClose, fabricLinkOpen, fabricOpenPeers, fabricDoorDrop,
      // L53: the knockers at my door I ship the room's sound to; the greeters whose door I knocked at and still hold open
      fabricDoorRoom: (a) => a === me && pc.l53Room(me),
      fabricDoorServed: (a) => { const out = []; if (a !== me) return out; for (const [x, L] of LINKS) if (L.outside && !pc.doorHeard(L, me, x) && pc.l53Serves(me, x)) out.push(x); return out; },   // until it told me it sits (K5): a seated page that dials me again is no newcomer
      fabricDoorGreeters: (a) => { const out = []; if (a !== me) return out; for (const [x, L] of LINKS) if (L.state === LK_OPEN && (L.outside & (1 << mine(x)))) out.push(x); return out; },
      fabricMyDoors: (a) => (a === me ? (S.DOORN[me] || 0) : 0), fabricMyKnocks: (a) => (a === me ? (S.DOORK[me] || 0) : 0),
      fabricL23Busy: (a, x) => (a === me ? F.fabricL23Busy(a, x) : false),
      l22Need: (a, x) => (a === me ? F.l22Need(a, x) : true),
      fabricBefore: (a, x) => a === me && (LINKS.has(x) ? F.fabricBefore(a, x) : ROOMWAS.has(x) && ROOMWAS.get(x) < (S.ROOMSTEP[me] || 0)),   // L8.61.2: an erased pc's too
      // C++: mesh_link.inc:l23GreetRelease
      l23GreetRelease: (a, holder) => { if (a === me) pc.l23GreetRelease(a, holder); },
    });
    delete fns.fabricNoSock;   // A1: the relay's bounce
    return {
      fhDcRaw: (x) => { const L = LINKS.get(x); return !!L && L.view[mine(x)] === LK_OPEN; }, fhState: (x) => { const L = LINKS.get(x); return L ? L.state : LK_NONE; }, fhDialBehind,
      fns, lv, send: (x, m) => linkSchedule(me, x, m), tick, mark, offer, answered, crossed, opened, frame, lost, doorNote: fhDoorOuter,
      byeIn: (x, why) => byeIn(x, BYE.includes(why) ? why : 'call'), dialFailed, refused, leaveAll, pageClosed,
      link: (x) => LINKS.get(x) || null, dump: () => [...LINKS].map(([x, L]) => ({ x, state: L.state, view: L.view[mine(x)], outside: L.outside, gone: L.gone, q: L.q.length })),
      dialHeld: (x) => pc.dialHeld(me, x), doorVerdict, laws: pc, BYE,
      // The admin's Admit: the waiting room's idle knocks are not this person's fault, and no later idle close of their door
      // is either (an Admit a second or two before the door's idle limit had its forgive undone by that limit's cool-down,
      // and every re-knock was refused for 30-60 s: MYROOM2, test/gate2/rooms/repro/admit-late.js ADMIT_RACE=1).
      doorForgive: (x) => { pc.S.L16COOL.delete(hash.idPair(me, x)); forgiven.delete(x); forgiven.add(x); if (forgiven.size > 64) forgiven.delete(forgiven.values().next().value); },
    };
  }

  const api = Object.freeze({ create, BYE });
  GifOS.meshPcWire = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
