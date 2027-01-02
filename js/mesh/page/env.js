/*
// Layer: Mesh contract.
 * env.js: the ported seat's world on a real page (page adapter job A1).
 *
 * The seat (js/mesh/*.js) never touches a pc, a socket, a timer or the DOM. It sees only its world `w`
 * (seat.js THE SEAT'S WORLD): w.TICK, w.lv, w.f (the 57 FABRIC_CALLS), w.trace. This file builds that world over
 * the page: the 500 ms tick, the inbox, the wake flag, the relay (knock, unlist, busy, nosock), the path a frame
 * takes (the sim's fabricSend, from the sender's own view), and the hand-off to the page's pcs. The pc-lifecycle
 * laws on my end of each pc are pclaws-wire.js's (A2, GifOS.meshPcWire); the socket, signing, sealing and the
 * page's debug face are mesh-wire's (A3). This file decides nothing the laws decide.
 *
 * THE 58 CALLS (seat.js FABRIC_CALLS). Owner: A1 = here; A2 = pclaws-wire.js fns (merged over these at create);
 * meas = a measurement in the sim, a no-op here (a DEBUG trace line at most).
 *   call                 owner  page meaning
 *   fabricAdmitLog       meas   admit forensics
 *   fabricCallFrame      A2     L25 question over a pc dialled for it (A2 linkSchedule)
 *   fabricDial           A2     dial x (pclaws gates; io.dial -> o.pc.ensure)
 *   fabricDialFails      A2     the seat's own DialBook
 *   fabricDialJoin       A2     dial x or join its dial
 *   fabricHoldDial       A2     L7.16: the answer door of a seeker whose FIND I hold, dialled at the hold
 *   fabricDialUplink     A2     L14 uplink dial + UPOFFER on the dc
 *   fabricUpDecline      A2     L14 decline + referrals (BUSY tag 14 on the dc; over the relay: relayBusyList here)
 *   fabricUpTake         A2     far page's L14 budget, my end
 *   fabricDoorDrop       A2     pcbye{door} then close
 *   fabricDoorHanded     A2     L16.2/16.3 hand-off mark
 *   fabricDoors          A2     constant true (link model)
 *   fabricDupMint        meas   move count
 *   fabricFreeCells      A1     free cells in (pc, row) from MY view (the sim counts the truth: sim change 4.x)
 *   fabricKickClose      A2     L27 pcbye{kick} then close
 *   fabricL23Busy        A2     my pc budget
 *   fabricLeft           A1     leave: seat dead, A2.leaveAll() next tick, o.onLeft(false)
 *   fabricLieFor         A1     no lie (null)
 *   fabricLinkOpen       A2     my end reads OPEN
 *   fabricOpenPeers      A2     the seats on my open links
 *   fabricPcLate         A1     L7.11.1: my dc to x reads open and my pc to it is not `connected` (o.fhop.pcOn(pid), the page's own p.connected)
 *   fabricBare           A1     TURN.5.5: o.fhop.conns() is empty (my own pcs: each closed, or disconnected past FH_DISC)
 *   fabricLinkState      A2     my end's view
 *   fabricLinkSince      A2     L7.11.2.1: the tick my end of the pc to x last changed (set at each dc open/close, dial start, my CLOSE), and whether it is in a change now
 *   fabricMyDoors        A2     my door count
 *   fabricMyKnocks       A2     my knock count
 *   fabricMyNat          A1     o.measure.nat() (STUN probe; NAT_OPEN until known)
 *   fabricMyTier         A1     o.measure.tier() (UA class)
 *   fabricNoSock         A1     L33.11: arm; the relay's real {t:'nosock'} becomes BUSY{nosock} (either order)
 *   fabricNoteBackoff    meas   count; SUB.2.5.1: a backoff at another tick than my hold ends the hold
 *   fabricNoteReseat     meas   count
 *   fabricNoteRollback   meas   count
 *   fabricNoteSwap       meas   count
 *   fabricReloadBye      A1     as fabricLeft, pcs closed RELOAD_CLOSE_LAG ticks later, o.onLeft(true)
 *   fabricSend           A1     the sim's path choice from the sender's view (FARVIEW); link step -> A2.send
 *   fabricUnreachable    A1     the sim's typing: FH_ICE_N of my dials failed and both NAT kinds (mine, its status beat's) cannot meet
 *   fabricVerdict        A1     no-op on the page: a death is the member row (LAW M, members()), the page keeps no queue
 *   fhopActive           A1     true where the page gave a friend-hop face (o.fhop), as the sim's LINKMODEL (friend-hop has no off switch)
 *   fhopFriendFor        A1     sponsorSend's friend rung would carry it (o.fhop.friendFor)
 *   fabricSubProbe       A1     JOIN.2, my first ask stalled: o.sub.probe() (true: the page now dials the heads of the other doors the relay lists)
 *   fabricSubProbeOut    A1     JOIN.1.2, has my stall probe anything out: o.sub.probeOut() (true: the page is reading the door list or dialling the heads of the other doors; false: no other door was listed, or every dial ended without a seat)
 *   fabricSubLook        A1     SUB.2.5.1, my seat is a held newcomer: o.sub.look() (its ask goes when the wait is over; the door list read on tag 4's pace)
 *   fabricSubAsk         A1     a joiner about to found a room on silence: o.sub.ask(was) (was: my seat has sat in this meeting; 1: the page's ask for the list of rooms is open; 2: refused: a newcomer is held, a seat that sat founds as before; 0: no service); o.sub.held() true: a door of the room told the page to wait (3: held)
 *   fabricPipePeers      A1     the far ends of my joining connections that are up (o.sub.pipeEnds(), read once a tick)
 *   fabricSubDoor        A1     my own knock found my door empty: o.sub.doorEmpty() (the page asks for a fresh grant for my door)
 *   fabricSubRepipe      A1     my room lost its joining connection: o.sub.repipe() (the page asks once for a new one)
 *   fabricSubGo          A1     SUB.10: o.sub.go(), the door my pipe end says my subroom walks to (-1 none)
 *   fabricSubWalk        A1     SUB.10: o.sub.walk(n, p), may my seat walk now (a path end stays until it is alone)
 *   fabricTurnOn         A1     TURN.5.3: o.sub.on(), this meeting has a TURN service
 *   fabricCutProbe       A1     TURN.5.3: o.sub.cut(pid): 0 no answer (yet), 1 a path (a plain pc, or a friend carries x), 2 answered, no path
 * Not seat calls, the fabric's own friend-hop parts on a page (C++ mesh_fhop.inc): fhDoorCall / fhDoorDue (FHOP.8, the door
 * pcw's clock fires when a knocker's door never opened) and doorCallIn (a call that reached me over a dc, kinds 7 and 8).
 *   l164Of               A1     LINKMODEL && !islandStand(s, IS_L164)
 *   l18Deliv             A2     L18 count
 *   l18Hop               A2     L18 next hop
 *   l18UxDeliv           meas   L18 measurement
 *   l222Note             A2     L22.2 far ask, my end
 *   l22Agree             A2     UNNEEDED tag 1 on the dc
 *   l23GreetRelease      A2     a greeting slot ends with the seat that held it
 *   l22Close             A2     pcbye{unneeded} then close
 *   l22CloseAsk          A2     UNNEEDED tag 3 on the dc
 *   l22Need              A2     linkWhy, my end
 *   l22Quiet             A2     my end's quiet clock
 *   l28Reply             A2     L28 keep reply
 *   l915Note             A1     the L9.15 call-channel note (sender-side table)
 *   relayKnock           A1     o.relay.knock(null, blobOk); the reply becomes GREETERS
 *   relayUnlist          A1     o.relay.unlist() when l164Of(seat)
 *   descEnd              meas   descent instrument
 *   descNote             meas   descent instrument
 *   wake                 A1     the wake flag (the sim's active set)
 *   fabricAudit          A1     L27.9 audit frame: sent like any frame (the sim's schedule)
 *   fabricDoorHeard      A2     K5 door heard, my end
 *   g4Joined             no-op  L40 contest lever (sim only)
 * Seat methods used here: recv, tick, join, absence, route, strictNextHop, linkRole, linkPeers, socketed,
 * occGet, l13On, l13, state/hasCoord/coord/occ/live/farCk/farGw/clkHeld.
 *
 * IDS. The seat's ids are integers below 2^52 (exact in a JS number; pair keys are unpacked, hash.idPair, and an
 * id enters a hash as two 32-bit halves, hash.hmixId). ids() maps a page peer id to one: `k_<hex>` ids by their
 * first 52 bits (13 hex digits; string order = int order), any other id by two FNV-1a words. Two identities
 * share an int with odds ~N^2/2^53 (1e-8 at 10,000 people): not checked. Ints a frame names travel with a small
 * directory (dirFor / learnDir) so a page can dial a seat it only heard of; each entry is checked
 * (nid(peer) === int), so a directory cannot point an int at another peer.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const C_ = req('../consts.js', 'meshConsts');
  const msg = req('../msg.js', 'meshMsg');
  const topo = req('../topo.js', 'meshTopo');
  const fnv = req('../fnv.js', 'meshFnv');
  const fmt = req('../fmt.js', 'meshFmt');
  const seatM = req('../seat.js', 'meshSeat');
  const fhopM = req('../fhop.js', 'meshFhop');
  const shared = req('../shared.js', 'meshShared');
  const pcWireM = () => (isNode ? (GifOS.meshPcWire || tryReq('./pclaws-wire.js')) : GifOS.meshPcWire);
  function tryReq(f) { try { return require(f); } catch (e) { return null; } }
  const netM = () => GifOS.net || null;

  const K = C_.consts, E = C_.enums;
  const { ckey, ckPc, ckR, ownedLinks } = topo;
  const { LS_OPEN, LS_DIALING, LK_OPEN, LK_NONE, LK_DIALING } = E;
  const ID_BITS = 52, ID_MAX = 2 ** ID_BITS;
  const NOSOCK_WIN = 40;      // ticks: a relay nosock and the seat's ask (fabricNoSock) pair up within this window
  const REF_STALE = 20;       // ticks: an incomplete referral list over the relay is dropped after this
  const TRACE_RING = 20000;   // DEBUG trace lines kept per page
  // the page's death observations, as the sim's whys (hard: dc-close, pc-closed; the rest quiet)
  const WHY = {
    'close': 'dc-close', 'dc-close': 'dc-close', 'pc-closed': 'pc-closed',
    'failed-persist': 'failed-persist', 'disconnected-persist': 'disconnected-persist', 'starve': 'starve', 'starve-dead': 'starve', 'starve-noobj': 'starve',
    'dark': 'dark', 'wake-dead': 'dark',   // the sim's dark: a hard close, no persist flag
  };

  // ---- ids ----------------------------------------------------------------------------------------------------
  // a page peer id as the seat's int: a k_ identity's first 52 bits; any other id two FNV-1a words (20 + 32 bits)
  function nidOf(peer) {
    const p = String(peer);
    if (/^k_[0-9a-f]{13}/.test(p)) return parseInt(p.slice(2, 15), 16);
    return (fnv.str(p + '\u0001') >>> 12) * 4294967296 + fnv.str(p);
  }
  function ids() {
    const toPeer = new Map(), byPeer = new Map();
    const nid = nidOf;
    // learn a peer: its int (the first peer an int was learned for keeps it: two identities on one int is not handled)
    function learn(peer) {
      if (peer == null || peer === '') return -1;
      const p = String(peer); const c = byPeer.get(p); if (c !== undefined) return c;
      const n = nid(p); if (!toPeer.has(n)) toPeer.set(n, p);
      byPeer.set(p, n); return n;
    }
    const pid = (n) => (toPeer.has(n) ? toPeer.get(n) : null);
    return { nid, pid, learn, size: () => toPeer.size };
  }

  // the page's DEBUG switch, read as run.html reads it (DEBUG_ON: the URL, then the session's memory of it)
  function pageDebug() {
    if (typeof location === 'undefined') return false;
    if (/(?:^|[#&?])debug=(?:on|1|true)/i.test(String(location.hash) + String(location.search))) return true;
    try { return sessionStorage.getItem('gifos_debug') === '1'; } catch (e) { return false; }
  }

  // ---- the env -------------------------------------------------------------------------------------------------
  function create(o) {
    if (!o || !o.peer) throw new Error('mesh env: create needs o.peer');
    const pc = o.pc || {}, relay = o.relay || {}, measure = o.measure || {};
    const fh = o.fhop || null;   // friend-hop's page face (run.html's rungs, conns gossip and relay jobs); ids there are page peer ids
    const ID = o.ids || ids();
    const me = ID.learn(o.peer);
    if (!(Number.isSafeInteger(me) && me >= 0 && me < ID_MAX)) throw new Error('mesh env: my id ' + me + ' is not an integer below 2^52');
    const lv = Object.assign({}, C_.levers, { LINKMODEL: true, TIERS_ACTIVE: true, nextId: ID_MAX, LG_ON: !!measure.lgHealth }, o.levers || {});
    const st = { rx: 0, tx: 0, fhSponsored: 0, fhRouteDrop: 0, fhIn: 0, inboxMax: 0, delay: [0, 0, 0], drops: {}, relay: { knock: 0, unlist: 0, greeters: 0, nosock: 0, nosockBusy: 0, busyIn: 0, busyOut: 0, refIn: 0 }, lawErr: {} };
    const drop = (why) => { st.drops[why] = (st.drops[why] || 0) + 1; };

    // the trace sink: the sim's JSONL line {t, s, e, c, d} (harness fabric.js traceLine), or off
    // DEBUG: the page's DEBUG=on (meet.js joins with it) keeps the last TRACE_RING lines here too (env.traces()),
    // so every participant writes the seat's decision trace even when the page passes no sink
    const dbg = o.debug != null ? !!o.debug : pageDebug();
    const ring = [];
    const userSink = typeof o.trace === 'function' ? o.trace : null;
    const sink = (userSink || dbg) ? (line) => { if (dbg) { ring.push(line); if (ring.length > TRACE_RING) ring.splice(0, ring.length - TRACE_RING); } if (userSink) userSink(line); } : null;
    function traceLine(ev, s, cell, d) {
      if (!sink) return;
      let e = ''; for (let i = 0; i < d.length; i++) { const ch = d[i]; if (ch === '"' || ch === '\\') e += '\\'; if (ch.charCodeAt(0) >= 0x20) e += ch; }
      sink('{"t":' + w.TICK + ',"s":' + s + ',"e":"' + ev + '","c":' + (cell ? '"' + shared.coordStr(cell) + '"' : 'null') + ',"d":"' + e + '"}');
    }
    const trace = (ev, s, cell, f, ...a) => { if (sink) traceLine(ev, s, cell, fmt.sprintf(f, ...a)); };

    const w = seatM.newWorld({ levers: lv, trace: sink ? traceLine : null });
    // A page's clock starts far from 0. The law reads a stamp older than my clock's start as 0, and in the sim all seats share one clock; on a page
    // starting at 0 every seat older than my page lost its true birth, so a lone seat founded minutes ago read as older than the room (L16.7).
    // The same clock across a reload of one identity: the seat's digest stamps (Dig.at) must keep rising, or mates refuse the returning page's report until it outlives the old one, and read the room short meanwhile.
    w.TICK = (1 << 24) + Math.floor((Date.now() - 1700000000000) / (o.tickMs || 500));
    const seat = () => (typeof o.seat === 'function' ? o.seat() : null);
    let woken = false, dead = false, closeAt = -1;
    const bus = new Map();        // tick -> frames for my seat (synthesized: GREETERS, BUSY, deliveries the laws post)
    let inbox = [];               // frames off the dcs since the last tick, in arrival order: [m, arrivedAtTick]
    let saidQ = [];               // the Fabric's words since the last tick (LAW M.7), in arrival order: [seat id, word code] is said, [seat id, -1] is unsaid
    let heardQ = new Set();       // seat ids the Core heard first-hand since the last tick (LAW M): one heardFab each
    const busAt = (t, m) => { let s = bus.get(t); if (!s) { s = []; bus.set(t, s); } s.push(m); };
    const inboxPush = (m, envl) => { inbox.push([m, w.TICK, !!envl]); if (inbox.length > st.inboxMax) st.inboxMax = inbox.length; };

    // C++: mesh.cpp:wireTx  (CLOCKS: the frame leaves now; its holder-clock fields are on my clock)
    function wireTx(m) {
      const s = seat(); if (!s || m.fhTo >= 0) return;
      if (!(m.l10E || m.dgOnly)) m.dsat = !!(s.hasCoord && s.state === 3);   // every frame but an early one (the digest alone) says whether I am seated: a seeker tells an answer from the room apart from another seeker's word
      m.tx = w.TICK - s.clkHeld;
      if (m.born >= 0) m.born = (w.TICK - m.born) - s.clkHeld;   // L16.7.1: a claim's birth travels as an age on my clock
      if (m.sigAt >= 0 && m.id === me) m.sigL = m.sigAt;
      if (m.ppAt >= 0 && m.pp === me) m.ppL = m.ppAt;
      if (m.mpAt >= 0 && m.mpBy === me) m.mpL = m.mpAt;
      if (m.foAt >= 0 && m.fo === me) m.foL = m.foAt;
      if (m.l31At >= 0 && m.l31By === me) m.l31L = m.l31At;
      if (m.swAt >= 0 && m.t === 'SWAPGO' && m.id === me) m.swL = m.swAt;
    }

    // the ints a frame names, with their peers, so the far page can dial them (checked there by learnDir)
    function dirFor(m) {
      const d = {}; let n = 0;
      const walk = (v) => {
        if (typeof v === 'number') { if (v >= 0 && v < ID_MAX && !(v in d)) { const p = ID.pid(v); if (p) { d[v] = p; n++; } } return; }
        if (Array.isArray(v)) { for (const x of v) walk(x); return; }
        if (v && typeof v === 'object') for (const k in v) walk(v[k]);
      };
      walk(msg.writeMsg(m));
      return n ? d : null;
    }
    function learnDir(d) {
      if (!d || typeof d !== 'object') return;
      for (const k of Object.keys(d)) {
        const p = d[k], n = +k; if (typeof p !== 'string' || ID.nid(p) !== n) continue;
        ID.learn(p);
      }
    }
    const learnPeer = (peer) => ID.learn(peer);

    // ---- io for the pc laws (A2) --------------------------------------------------------------------------------
    const dialFailLater = [];
    const io = {
      via(x, v) { const p = ID.pid(x); if (p && pc.via) pc.via(p, v >= 0 ? ID.pid(v) : null); },   // L50.4.1
      dial(x, mark) {
        const p = ID.pid(x);
        if (!p || !pc.ensure) { trace('ENV-NOPEER', me, null, 'peer=%d', x); drop('nopeer'); dialFailLater.push(x); return; }
        pc.ensure(p, { why: mark && mark.mt, uplink: !!(mark && mark.up), mark });
      },
      send(x, m) {
        const p = ID.pid(x); if (!p || !pc.send) { drop('nopeer'); return false; }
        if (m && m.t !== 'pcbye') wireTx(m);
        st.tx++;
        return pc.send(p, m, m && m.t !== 'pcbye' ? dirFor(m) : null) !== false;
      },
      close(x, why) { const p = ID.pid(x); if (p && pc.close) pc.close(p, why); },
      ice(x) { const p = ID.pid(x); const s = p && pc.state ? pc.state(p) : null; return s && s.ice ? s.ice : null; },   // L8.54.12: my pc's own ICE word (the fact a verdict is read from)
      // the page seam that sends {k:'pcbye', why} on the dc and closes my end (A3); without it A2 sends pcbye itself
      bye: pc.bye ? (x, why) => { const p = ID.pid(x); if (p) pc.bye(p, why); } : undefined,
      refuse(x, info) { relayBusy(x, { k: 'busy', g: info && info.busy ? 16 : 23 }); },
      deliver(m) { m.to = me; busAt(w.TICK, m); },
    };

    // ---- the fabric calls I own ---------------------------------------------------------------------------------
    const L915CH = new Map();
    const l915Ch = (a, b) => { const t = L915CH.get(b === me ? a : b); return t !== undefined && w.TICK - t <= K.RELAY_TTL; };
    const l9AskFrame = (m) => m.t === 'ROUTE' || m.t === 'ROUTED' || (m.t === 'E1STATE' && m.tag === 3);
    const l18Frame = (m) => l9AskFrame(m) || seatM.l13Frame(m);
    const noSockAsk = new Map(), noSockSeen = new Map();
    const l164Of = (s) => !!lv.LINKMODEL && !seatM.islandStand(s, E.IS_L164);

    // C++: mesh_farview_fab.inc:farView  (the sender's picture of a target: its own occ, live, farCk, farGw)
    function farView(s, to) {
      const v = { seat: 0, c: { pc: 0, r: 0, i: 0 }, gw: -1, gc: { pc: 0, r: 0, i: 0 }, gcOk: false };
      if (!s || to < 0) return v;
      const now = s.TICK; let any = false, ak = 0;
      for (const [k, x] of s.occ) if (x === to) { const lt = s.live.get(k); if (lt !== undefined && now - lt <= 60) { v.seat = 1; v.c = topo.unckey(k); break; } if (!any) { any = true; ak = k; } }
      const g = s.farGw.get(to);
      if (v.seat === 0) { const it = s.farCk.get(to); if (it !== undefined && now - it.at <= K.RELAY_TTL && !(it.ck && g !== undefined && g.at > it.at)) { if (it.ck) { v.seat = 1; v.c = topo.unckey(it.ck - 1); } else v.seat = -1; } }   // FARVIEW.1: a FIND that names it as the seeker is its word too, and the later word wins
      if (v.seat === 0 && any) { v.seat = 1; v.c = topo.unckey(ak); }
      if (g !== undefined && now - g.at <= K.RELAY_TTL) { v.gw = g.gw; if (g.gck) { v.gc = topo.unckey(g.gck - 1); v.gcOk = true; } if (v.seat === 0) v.seat = -1; }
      return v;
    }
    const farSock = (v) => v.seat !== 1 || v.c.pc === 0;

    // the last step of a send: an early state frame rides an open pc or nowhere (schedL10); the rest go to the
    // pc laws' link step (A2: open -> dc, dialing -> queue, none -> dial, L22-closing -> hold)
    function parSend(from, to, m0) {
      const m = msg.clone(m0);
      if (to < 0 || to === me) { drop('self'); return; }
      if (m.l10E || m.dgOnly) {
        if (fh && m.t !== 'UNNEEDED' && !pcw.fhDcRaw(to) && fhopSponsor(to, m)) return;   // C++: mesh_fhop.inc:fhopEarly (L10.8: no open channel: the friend that carries my regular beat)
        if (F.fabricLinkState(me, to) !== LS_OPEN) { drop('l10'); return; } pcw.send(to, m); return;
      }
      if (fh && fhopSchedule(to, m)) return;   // C++: mesh.cpp:schedule  (no open channel at my end: the page sponsors the frame)
      pcw.send(to, m);
    }

    // ---- friend-hop (C++: mesh_fhop.inc): the seat-frame rung. The rungs themselves are run.html's (sponsorSend, fwdOnward, the crumb);
    // here is only which frames take them, from my own end. The relay is never one of them.
    // C++: mesh_fhop.inc:fhopSponsor   (the origin stamps the frame; sponsors forward it as it is)
    function fhopSponsor(to, m0) {
      const p = ID.pid(to); if (!p || !o.send || !fh.canSponsor(p)) return false;
      const m = msg.clone(m0); wireTx(m); m.to = to; m.from = me;
      st.fhSponsored++; trace('FH-SPONSOR', me, null, 'to=%d mt=%d', to, msg.MT_NAMES.indexOf(m.t));
      o.send(p, m, dirFor(m));
      return true;
    }
    // C++: mesh_fhop.inc:l849Greet
    // L8.49: my own ring greeting, from Section 1, to the stranger this listing picked: I dial it myself (true: not sponsored).
    function l849Greet(s, to, m) {
      if (m.t !== 'HELLO' || m.id !== me) return false;
      return s.hasCoord && s.state === 3 && s.coord.pc === 0 && s.l849Pick === to && s.doorNamed(to) && !fhopFriendFor(me, to);   // L8.49.2: the pick is read when the greeting leaves: a friend that names the stranger by then carries it
    }
    // C++: mesh_fhop.inc:fhopSchedule  (true: consumed; false: the link step runs)
    function fhopSchedule(to, m) {
      const s = seat(); if (!s || to < 0 || to === me || m.fhTo >= 0) return false;
      if (m.gwc && farView(s, to).seat !== 1) return false;   // L16.3: an answer to a joiner outside rides my own door
      if (pcw.fhDcRaw(to)) return false;   // the frame rides the open channel
      if (l849Greet(s, to, m)) return false;   // L8.49: the one ring greeting this listing picked is dialled, not sponsored
      const st0 = pcw.fhState(to);
      const names = !!(s.hasCoord && s.linkRole(to, E.LR_OWNED | E.LR_E2)), outside = farView(s, to).seat === -1;
      // a pc that is coming (none yet, or dialing) carries the frames that wait for it
      if ((st0 === LK_NONE || st0 === LK_DIALING) && (names || outside || s.state !== 3 || (s.l13On() && (m.t === 'MEET' || m.t === 'MEETACK')) || (s.l13('L13.2') && m.t === 'FINDLEAF') || (s.l13('L13.7') && m.t === 'LEAVE' && m.mv) || (s.l13('L13.1') && m.t === 'YIELD') || (m.t === 'ROUTE' && m.tag === 1 && m.asker === me && m.via === me) || (m.t === 'WHOHOME' && m.from === me && s.hasCoord && s.coord.pc !== 0 && s.coord.i === 0))) return false;
      const entry = s.state !== 3 && (m.t === 'WHOHOME' || m.t === 'FIND' || m.t === 'HOME');   // handOnce: also waits for its own channel
      if (!fhopSponsor(to, m)) return false;
      if (entry) return false;
      pcw.fhDialBehind(to, m, names, outside);
      return true;
    }
    // C++: mesh_fhop.inc:fhopRouteDrop   (a routed frame in transit whose ideal next hop is vacant: the other rungs, toward the seat my occ names there)
    function fhopRouteDrop(s, m) {
      if (!s.hasCoord) return false;
      const held = w.TICK - s.clkHeld;
      const leaseHit = (s.leaseUntil >= 0 && held <= s.leaseUntil && ckey(m.rdst) === s.leaseCk) || (s.moving && ckey(m.rdst) === s.oldCk);
      if (ckey(s.coord) === ckey(m.rdst) || leaseHit || m.rttl <= 0) return false;
      if (s.strictNextHop(m.rdst) >= 0) return false;
      if (m.rfinal >= 0 && (m.t === 'PLACE' || m.t === 'NOROOM' || m.t === 'FINDACK')) return false;   // L16.3: the answer door's
      const tgt = m.rfinal >= 0 ? m.rfinal : s.occGet(ckey(m.rdst)); if (tgt < 0 || tgt === me) return false;
      const mm = msg.clone(m); mm.rttl = m.rttl - 1; mm.rvia = me;
      if (!fhopSponsor(tgt, mm)) return false;
      st.fhRouteDrop++; return true;
    }
    // C++: mesh_fhop.inc:fabricUnreachable   (my own failed dials, and the two networks' own words)
    function fabricUnreachable(a, x) {
      if (!fh || a !== me || x < 0) return false;
      if (F.fabricDialFails(me, x) < K.FH_ICE_N) return false;
      const mine = fh.natMine(); if (mine == null || mine < 0) return false;
      const p = ID.pid(x); const n = p ? fh.natOf(p) : null; if (n == null || n < 0) return false;
      return !fhopM.fhNatMeet(mine, n);
    }
    // C++: mesh_fhop.inc:fabricPcLate   (L7.11.1: the dc reads open, the pc `disconnected`: a late keeper is handed no knocker)
    function fabricPcLate(a, x) { if (!fh || !fh.pcOn || a !== me || x < 0 || x === me) return false; if (F.fabricLinkState(a, x) !== LS_OPEN) return false; const p = ID.pid(x); return !!p && !fh.pcOn(p); }
    // C++: mesh_turn.inc:fabricBare   (TURN.5.5: myConns() is empty: my own transports states, never a fact about a peer)
    function fabricBare(a) { return !!fh && a === me && fh.conns().length === 0; }
    // C++: mesh_fhop.inc:fhopFriendFor
    function fhopFriendFor(a, x) { if (!fh || a !== me || x < 0) return false; const p = ID.pid(x); return !!p && !!fh.friendFor(p); }
    // FHOP.8 door-call (C++: mesh_fhop.inc fhDoorCall, fhDoorDue; the law text: docs/healing-laws.md). The page face (o.fhop)
    // gives what my own transport knows: my connected peers (myConns), each one's network tag and NAT kind (its status beat),
    // the network tags its beat lists for its own connected peers, the carrier score of my pc to it (FHOP.9), and the dc send.
    // Network tags are opaque strings (a keyed hash of a public address, run.html netTag); '' or null is unknown.
    const dcAt = new Map();   // knocker -> the tick I last called (or passed a call) for it
    // C++: mesh_fhop.inc:fhHome   (my view seats x in Section 1: the door lists it already)
    function fhHome(s, x) { for (const [k, v] of s.occ) if (v === x) return ckPc(k) === 0; return false; }
    // C++: mesh_fhop.inc:fhDoorCall
    function fhDoorCall(j, fwdBy) {
      const s = seat(); if (!fh || !fh.doorSend || !s || dead || !s.hasCoord || s.state !== 3 || j < 0 || j === me) return;
      { const d = dcAt.get(j); if (d !== undefined && w.TICK - d < K.DOORCALL_HOLD) return; }   // noted below, only when a frame went out (a seat that knew no friend at its own clock still serves a call passed to it later)
      if (dcAt.size > 256) for (const [k, v] of [...dcAt]) { if (w.TICK - v > K.DOORCALL_HOLD) dcAt.delete(k); }
      const P = (x) => ID.pid(x), jp = P(j); if (!jp) return;
      const tagOf = (x) => { const p = P(x); return p ? fh.tagOf(p) || '' : ''; };
      const skip = fwdBy >= 0 ? tagOf(fwdBy) : (fh.myTag() || '');   // the network whose door could not open
      const kj = fh.knockNat ? fh.knockNat(jp) : -1; const kNat = Number.isInteger(kj) ? kj : -1;   // the knocker's NAT kind, when its offer said it
      const mc = []; for (const p of fh.conns()) { const x = learnPeer(p); if (x >= 0 && x !== me) mc.push(x); }
      const sc = new Map(mc.map((x) => [x, fh.score(P(x))]));
      mc.sort((a, b) => (sc.get(b) - sc.get(a)) || (a - b));   // FHOP.9: the best friend first, lowest id on a tie
      for (const r of mc) {
        if (r === j || r === fwdBy || fhHome(s, r)) continue; const tg = tagOf(r); if (!tg || tg === skip) continue;
        const n = fh.natOf(P(r)); if (!fhopM.fhNatMeet(Number.isInteger(n) ? n : -1, kNat)) continue;
        trace('FH-DCALL-SEND', me, s.coord, 'to=%d for=%d by=%d', r, j, fwdBy); dcAt.set(j, w.TICK); fh.doorSend(P(r), 7, jp); return;
      }
      if (fwdBy >= 0) return;   // a passed call goes no further
      for (const r of mc) {
        if (r === j) continue; const ft = fh.ftags(P(r)) || []; if (!ft.some((t) => t && t !== skip)) continue;   // the pass may go to a front-row mate: the newcomer asks its greeters one at a time, and the one that holds a friend may be asked last
        trace('FH-DCALL-PASS', me, s.coord, 'to=%d for=%d', r, j); dcAt.set(j, w.TICK); fh.doorSend(P(r), 8, jp); return;
      }
      trace('FH-DCALL-NONE', me, s.coord, 'for=%d conns=%d', j, mc.length);
    }
    // C++: mesh_fhop.inc:fhDoorDue   (the door's ICE time is up and it never opened: unless my view seats the knocker, call)
    function fhDoorDue(j) { const s = seat(); if (!s || dead) return; for (const v of s.occ.values()) if (v === j) return; fhDoorCall(j, -1); }
    // C++: mesh_fhop.inc:fhOnMsg kinds 7 and 8   (a door-call over a dc from a peer of mine)
    function doorCallIn(fromPeer, kind, knockerPeer) {
      const by = learnPeer(fromPeer), j = learnPeer(knockerPeer), s = seat(); if (by < 0 || j < 0 || !s || dead) return;
      if (kind === 7) { const had = s.dwSent.has(j); s.doorCall(by, j); if (!had && s.dwSent.has(j) && fh && fh.doorWordSend) { const jp = ID.pid(j); if (jp) fh.doorWordSend(jp); } }   // I am called to the door; the door word goes to the newcomer over the relay, beside my dial (C++: mesh_fhop.inc:fhDoorWordAt, the frame's landing)
      else if (kind === 8) fhDoorCall(j, by);   // the call passed to me: I call my friend on another network
    }
    // C++: mesh_fhop.inc:fhDoorWordAt   (the newcomer's end: a page that says a greeter called it to the door for me)
    // TURN.5.4 (C++: mesh_turn.inc turnTick, the probe's dial landing): a seated page dialled me over the relay. The seat's own
    // rule decides (a page in my view or on the list I hold is nothing new; one knock out at a time, bounded per page)
    function doorDialIn(fromPeer) { const f = learnPeer(fromPeer), s = seat(); if (f < 0 || f === me || !s || dead || s.state !== 3 || typeof s.doorDial !== 'function') return; s.doorDial(f); }
    function doorWordIn(fromPeer) { const f = learnPeer(fromPeer), s = seat(); if (f < 0 || f === me || !s || dead || s.state === 3) return; s.doorWord(f); }
    // what the pc laws read (linkWhy LW_FHOP): my relay roles, as ints
    function fhRoles() {
      const r = fh.roles(); const n = (p) => learnPeer(p);
      return { jobs: r.jobs.map((j) => ({ target: n(j.target), req: n(j.req) })), peer: r.vias.map((v) => ({ via: n(v) })) };
    }

    // C++: mesh.cpp:fabricSend  (the sim's order; past the direct link the path is the sender's picture of `to`)
    function fabricSend(from, to, m) {
      // the sim's fabricSend has no dead gate: seat.leave marks itself dead (fabricLeft) and THEN emits its LEAVEs, so a
      // send while the leave's own close is pending (closeAt >= 0) goes out; dropping them left every leaver's cell held
      const s = seat(); if (!s || (dead && closeAt < 0)) return;
      if (m.t === 'WHOHOME' && to >= 0 && m.from === from && (s.state === 0 || s.state === 1) && fh && fh.turnAsked) { const ap = ID.pid(to); if (ap) fh.turnAsked(ap); }   // C++: mesh_turn.inc:turnAskedNote (TURN.4.3: my door ask to a greeter went out)
      if (m.l10E || m.dgOnly) {
        let held = false; if (s.hasCoord && to >= 0 && to !== from) { for (const c of ownedLinks(s.coord)) if (s.occGet(ckey(c)) === to) { held = true; break; } }
        if (held) parSend(from, to, m); else drop('l10');
        return;
      }
      if (lv.ROUTE_ENFORCE && lv.LINKMODEL && !m.routing && !m.direct && to >= 0 && to !== from && l18Frame(m) && F.l18Route(from, to)) {
        const rc = F.l18Cell(from, to); const mm = msg.clone(m); mm.l18 = true; lv.L18_ROUTED = (lv.L18_ROUTED || 0) + 1; s.route(rc, to, mm); return;
      }
      if (lv.ROUTE_ENFORCE && !m.routing && to >= 0 && to !== from) {
        let directLink = !!s.linkRole(to, E.LR_OWNED | E.LR_E2 | E.LR_L4);
        if (lv.LINKMODEL && !directLink && m.t === 'HELLO' && m.mv && m.id === from && s.d7OldLink(to) && F.fabricLinkState(from, to) === LS_OPEN) directLink = true;   // L48.2: a mover's D7.x word to a seat at an owned link of the cell it still holds rides the pc they hold
        if (!directLink && s.mvBye && m.t === 'LEAVE' && m.mv && m.id === from && (!lv.LINKMODEL || F.fabricLinkState(from, to) === LS_OPEN)) directLink = true;   // L48.3: a mover's goodbye to the links of the cell it left rides the channel they still hold (said at the confirm, after the move rebuilt my view)
        if (!directLink && ((l9AskFrame(m) && l915Ch(from, to)) || (s.l13On() && seatM.l13Frame(m))) && lv.LINKMODEL) { const ls = F.fabricLinkState(from, to); if (ls === LS_OPEN || ls === LS_DIALING) directLink = true; }
        const fv = directLink ? { seat: 0, c: { pc: 0, r: 0, i: 0 }, gw: -1, gc: { pc: 0, r: 0, i: 0 }, gcOk: false } : farView(s, to);
        const vIn = fv.seat === 1, mineCell = vIn && s.hasCoord && ckey(fv.c) === ckey(s.coord);
        const doors = F.fabricDoors();
        if (!directLink && m.direct) {
          if (mineCell && !(s.socketed() && farSock(fv))) { drop('direct-mine'); return; }
          if (vIn && !mineCell) { if (fh && s.hasCoord && s.strictNextHop(fv.c) < 0 && fhopSponsor(to, m)) return; s.route(fv.c, -1, msg.clone(m)); return; }
        } else if (!directLink && m.t === 'TAKEOVER' && !s.hasCoord && doors) {
          /* L16.2: the joiner dials the admitter its FIND was handed to */
        } else if (!directLink && doors && !vIn && s.hasCoord && s.state === 3 && F.fabricLinkState(from, to) === LS_OPEN) {
          /* L16: a seated seat holding an open door to a joiner hands the frame over that door */
        } else if (!directLink && doors && !s.hasCoord && F.fabricLinkState(from, to) === LS_OPEN) {
          /* L16.3: a seeker outside with an open door to a seated seat hands its frame over that door */
        } else if (!directLink && doors && !vIn && s.hasCoord && s.state === 3 && m.t !== 'HOME' && m.gwc) {
          // L16.3.3: a seat with no socket cannot signal a door to a seeker (no seat to walk to, the greeter's door closed): the answer climbs to my Section-1 ancestor, whose socket does.
          if (!s.socketed() && s.coord.pc !== 0 && !m.adoor && !m.routing) { let an = s.coord; for (let q = 0; q < 16 && an.pc !== 0; q++) { const u = topo.up({ pc: an.pc, r: an.r, i: 0 }); if (!u) break; an = u; } if (an.pc === 0) { s.route(an, to, msg.clone(m)); return; } }
          /* L16.3: a deep seat's answer to a joiner outside rides a door of its own, dialled for it */
        } else if (!directLink) {
          if (doors && s.socketed() && farSock(fv) && s.hasCoord && s.state === 3 && fv.seat === -1 && fv.gw >= 0 && fv.gw !== from && fv.gcOk && F.fabricLinkState(from, to) !== LS_OPEN && F.fabricLinkState(from, to) !== LS_DIALING) { s.route(fv.gc, to, msg.clone(m)); return; }
          else if (s.socketed() && farSock(fv)) { /* both hold sockets (greeting scope): the relay signals a pc; a socketless target answers nosock */ }
          else if (vIn) { if (fh && s.hasCoord && ckey(s.coord) !== ckey(fv.c) && s.strictNextHop(fv.c) < 0 && fhopSponsor(to, m)) return; s.route(fv.c, s.l13('L13.1') ? to : -1, msg.clone(m)); return; }
          else if (fv.gw >= 0 && fv.gcOk) { s.route(fv.gc, to, msg.clone(m)); return; }
          else { if (fh && fhopSponsor(to, m)) return; drop('nowhere'); return; }   // nowhere I know: the seat retries on its own clock
        }
      }
      parSend(from, to, m);
    }

    // C++: mesh.cpp:relayKnock  (the relay's own law runs at the relay; the L16.4 blob rule is applied here, at my end)
    function relayKnock(id, presentedKey, blob) {
      void presentedKey;   // the page's genesis key is mesh-wire's (the room key the relay hashes)
      const s = seat(); if (!s || !relay.knock) return;
      const isl = seatM.islandStand(s, E.IS_RELAY); const s1Only = isl || l164Of(s);
      const blobOk = !!blob && (!s1Only || (s.state === 3 && s.hasCoord && (s.coord.pc === 0 || s.doorCallOn())));   // FHOP.8: a friend called to the door registers there
      st.relay.knock++; relay.knock(null, blobOk);
    }
    // E3.A: the seats whose signalling reached my door socket through the relay since my seat last asked (at most 8 kept)
    const e3Dial = new Set();
    function doorDialFrom(peer) { const x = learnPeer(peer); if (x < 0 || x === me) return; e3Dial.delete(x); e3Dial.add(x); if (e3Dial.size > 8) e3Dial.delete(e3Dial.values().next().value); }   /* the newest 8 */
    // C++: mesh.cpp:relayUnlist
    function relayUnlist(id) { const s = seat(); if (!s || !l164Of(s) || !relay.unlist) return; st.relay.unlist++; relay.unlist(); }

    // L33.11: the seat says its ask to g crossed the relay; the relay's nosock for g answers it (either order)
    function fabricNoSock(a, g) {
      if (a !== me || g < 0) return;
      const t = noSockSeen.get(g);
      if (t !== undefined && w.TICK - t <= NOSOCK_WIN) { noSockSeen.delete(g); bounceNoSock(g); return; }
      noSockAsk.set(g, w.TICK);
    }
    function bounceNoSock(g) { const m = msg.newMsg('BUSY'); m.nosock = true; m.id = g; m.to = me; m.from = -1; st.relay.nosockBusy++; busAt(w.TICK + 1, m); }

    // C++: mesh_fhop.inc:fabricFreeCells, from MY view (the sim counts the true seats)
    function fabricFreeCells(pcPath, r) {
      const s = seat(); let free = r < 0 ? topo.C * topo.C : topo.C; if (!s) return free;
      for (const k of s.occ.keys()) { if (ckPc(k) !== pcPath) continue; if (r < 0 || ckR(k) === r) free--; }
      return free;
    }

    function leaveNow(reload) {
      const s = seat(); if (s) s.dead = true; dead = true; woken = false;
      closeAt = w.TICK + (reload ? K.RELOAD_CLOSE_LAG : 1);
      if (typeof o.onLeft === 'function') o.onLeft(!!reload);
    }

    // a referral list over the relay: one id per sealed frame (gifos-net fitsFixed checks every piece)
    function relayBusyList(x, g, list) {
      const ps = []; for (const n of list || []) { const p = ID.pid(n); if (p) ps.push(p); }
      if (!ps.length) { relayBusy(x, { k: 'busy', g }); return; }
      ps.forEach((p, i) => relayBusy(x, { k: 'busy', g, i, n: ps.length, ref: [p] }));
    }
    function relayBusy(x, body) {
      const p = ID.pid(x); if (!p || !relay.busy) { drop('busy-nopeer'); return; }
      const net = netM(); if (net && net.fitsFixed && !net.fitsFixed(body)) { drop('busy-unfit'); trace('ENV-BUSY-UNFIT', me, null, 'peer=%d', x); return; }
      st.relay.busyOut++; relay.busy(p, body);
    }

    // L8.54 (C++: mesh_net.inc:fabricDoorNet): the network word a listed greeter registered with (its tag and its measured
    // kind), as the door's last list gave it, read against mine: 1 my network; 0 another network, and our two kinds hold no
    // connection (one of us blocked, or both strict); 2 another network mine can meet; -1 no tag (an older page, or my
    // own tag not known yet). A greeter that said no kind is read as open.
    const doorNt = new Map();
    // L8.54.12 (C++: mesh_net.inc:fabricDoorVerdict): my connection to this page was answered and then found no path, and
    // none between us has opened since
    const fabricDoorVerdict = (a, g) => a === me && !!pcw.doorVerdict && pcw.doorVerdict(g);
    // SUB.2.8 (C++: mesh_net.inc:fabricNetOpen): my own network lets UDP out, as far as my probe has heard: true from its first reflexive
    // answer (the kind, open or strict, comes later); false: blocked, no candidate at all, or no answer yet
    const fabricNetOpen = (a) => {
      if (a !== me) return true;
      if (measure.noCand && measure.noCand()) return false;
      if (measure.udpOut && measure.udpOut()) return true;
      return !!(measure.probed && measure.probed()) && ((measure.nat ? measure.nat() : E.NAT_OPEN) | 0) !== E.NAT_BLOCKED;
    };
    // SUB.2.8 (C++: mesh_net.inc:fabricMate): the list I hold tags g with my own network, and no answered dial of mine to g found no path
    const fabricMate = (a, g) => { if (a !== me || !fh || !fh.myTag) return false; const mine = fh.myTag(), w = doorNt.get(g); return !!mine && !!w && w.slice(0, 8) === mine && !fabricDoorVerdict(a, g); };
    const fabricDoorNet = (a, g, word) => {   // word (SUB.2.9): the greeter's own word from the door list, for one at another door than mine
      if (a !== me || !fh || !fh.myTag) return -1;
      if (fabricSeatHolder(a) === g) return 2;   // SUB.13.2.1 (C++: mesh_net.inc:fabricDoorNet): my seat link to g is up: I hold a path to it, whatever my network's word
      if (measure.noCand && measure.noCand()) return 0;   // L8.54.10 (C++: mesh_net.inc:netNoCand): I gather no candidate: no greeter is one I can meet, whatever its word, my own network's too
      const mine = fh.myTag(); if (!mine) return -1;
      const w = word || doorNt.get(g); if (!w) return -1; if (w.slice(0, 8) === mine) return fabricDoorVerdict(a, g) ? 0 : 1;   // L8.54.12: my own answered dial found no path to this page of my network
      if (measure.probed && !measure.probed()) return -1;   // L8.54.4: my own kind is not known before my probe's verdict
      const k = w.length > 9 ? +w.slice(9) : E.NAT_OPEN, n = (measure.nat ? measure.nat() : E.NAT_OPEN) | 0;
      if (n !== E.NAT_BLOCKED && k !== E.NAT_BLOCKED && !(n === E.NAT_STRICT && k === E.NAT_STRICT)) return 2;
      if (subF && subF.walked && subF.walked()) return 2;   // SUB.10.6 (C++: subWalked): my subroom walked to that door on its own dials: a path beats the tag
      // L8.54.4 (C++: mesh_net.inc:l854Never): cannot meet only when one end is blocked and the other is not open; a blocked end
      // beside an open one may meet it over TCP, two strict ends are left to their dials: 3, another network not known either way
      const never = (n === E.NAT_BLOCKED && k !== E.NAT_OPEN) || (k === E.NAT_BLOCKED && n !== E.NAT_OPEN);
      // L8.54.6 a word never beats a path (TURN.7.1): the sim's kinds are the networks themselves, the page's are one probe's
      // reading. A "blocked" page on a network that routes to another one (heal: D1 reaches both blocked singles) holds an open
      // pc to that greeter; reading it "cannot meet" founded D1 alone at every entry, beside that very pc (L11-yield, found, ...)
      if (never && F.fabricLinkCarries && F.fabricLinkCarries(me, g) && !pipeEnds().some((e) => e && learnPeer(e.peer) === g)) return 2;   // a joining connection (TURN) is no such path
      return never ? 0 : 3;
    };

    // L8.54.11 (C++: mesh_net.inc:fabricDoorDue): the list I hold names the greeter on another network with a word that carries
    // no kind yet (its tag, then nothing: it registered before its own probe's verdict)
    const fabricDoorDue = (a, g) => {
      if (a !== me || !fh || !fh.myTag) return false; const mine = fh.myTag(); if (!mine) return false;
      const w = doorNt.get(g); return !!w && w.slice(0, 8) !== mine && !(w.length > 9);
    };
    // L8.47.5 (C++: mesh_net.inc:fabricDoorBlk): the door's word says the greeter sits on another network and one end of our
    // pair is blocked while the other is open: only a carried path could hold it (fabricDoorNet 3), and its kind is the
    // greeter's own measured one (a kind not measured yet is sent as open, never blocked)
    const fabricDoorBlk = (a, g, word) => {
      if (fabricDoorNet(a, g, word) !== 3) return false;
      const w = word || doorNt.get(g); if (!w) return false;
      const k = w.length > 9 ? +w.slice(9) : E.NAT_OPEN, n = (measure.nat ? measure.nat() : E.NAT_OPEN) | 0;
      return n === E.NAT_BLOCKED || k === E.NAT_BLOCKED;
    };

    // ---- rooms joined by relayed connections: the page's link manager (o.sub) ---------------------------------
    // o.sub.ask() -> true while the page's ask for the list of rooms is open (the seat keeps knocking), false: refused or
    // no service (the seat founds its room as before). o.sub.pipeEnds() -> [{ peer, sub, pipe, opener, video, up, standby }],
    // read once at the start of each tick. The answer to the ask comes back through env.subGo(r). o.sub.doorEmpty(): the door of
    // my room stood empty at my own knock; o.sub.repipe(): my room lost its joining connection (asked once per event).
    const subF = o.sub || null;
    let pipeNow = [];   // the seats at the far ends of my joining connections that are up, this tick
    const pipeEnds = () => { const v = subF && subF.pipeEnds ? subF.pipeEnds() : null; return Array.isArray(v) ? v : []; };
    function pipeRead(s) {
      const out = []; for (const e of pipeEnds()) { if (!e || !e.up || e.standby || e.in) continue;   /* SUB.13.3: a seat link is no pipe (no PIPE fold): the sim's fabricPipePeers */ const x = learnPeer(e.peer); if (x >= 0 && x !== me && out.indexOf(x) < 0) out.push(x); }
      // C++: mesh_turn.inc:subMark  (a joining connection came up, went or changed hands: its old end drops that part and its new end sends, in this tick's beat)
      if ((out.length !== pipeNow.length || out.some((x, i) => x !== pipeNow[i])) && s.state === 3 && s.hasCoord) { s.l10Mark(); s.l10Force = true; woken = true; }
      pipeNow = out;
    }
    const fabricSubProbe = (id) => { const s = seat(); return (id === me && s && s.sr === 0 && subF && subF.probe && subF.probe()) ? 1 : 0; };
    const fabricSubProbeOut = (id) => { const s = seat(); return !!(id === me && s && s.sr === 0 && subF && subF.probeOut && subF.probeOut()); };   // C++: mesh_turn.inc:fabricSubProbeOut
    // SUB.2.5.1 (C++: mesh_turn.inc SubAsk.held, subHold, subNoteBackoff, fabricSubLook): my seat's hold is the backoff that began in the tick
    // its founding attempt was held (fabricSubAsk 2); an ask that is open or a founding (0/1), or any backoff at another tick, ends it. While it
    // stands, the page keeps looking (o.sub.look). The page reads the door list as a frame of its own (tdoors) at tag 4 too, where the sim's
    // knock carries it: on the page the knock's answer does not.
    let subHeldAt = -1;
    const fabricNoteBackoff = (id) => { const s = seat(); if (id === me && s && subHeldAt !== s.TICK) subHeldAt = -1; };
    const fabricSubLook = (id) => { const s = seat(); if (id === me && s && subHeldAt >= 0 && s.sr === 0 && !s.wasSeated && subF && subF.look) subF.look(); };
    const fabricSubAsk = (id) => { const a = subAskRaw(id), s = seat(); if (id === me && s) subHeldAt = a === 2 ? s.TICK : -1; return a; };
    const subAskRaw = (id) => { const s = seat(); if (id === me && s && subF && subF.held && subF.held()) return 3;   /* SUB.2.5: a door of this room told my page to wait (a waiting room, a plan check, a full door): held at any door, with or without a relay service */ if (!(id === me && s && s.sr === 0 && subF && subF.ask)) return 0; const a = subF.ask(!!s.wasSeated); return a === 2 ? (s.wasSeated ? 0 : 2) : a ? 1 : 0; };   // refused, the wait runs: a NEWCOMER's seat is held and founds nothing (2, SUB.2.5); a seat that sat in this meeting (back at the door after a requeue or a cut's leave) founds as 0.9.25 (0): a room that runs never waits at a door
    const fabricPipePeers = (id) => (id === me ? pipeNow.slice() : []);
    const fabricSubDoor = (id) => { if (id === me && subF && subF.doorEmpty) subF.doorEmpty(); };
    const fabricSubRepipe = (id) => { if (id === me && subF && subF.repipe) subF.repipe(); };
    // SUB.10 (C++: mesh_turn.inc:fabricSubGo / fabricSubWalk): the door my end of my subroom's pipe says it walks to (-1 none);
    // may my seat walk now (n: the seats my room fold counts, p: the door it says)
    const fabricSubGo = (id) => { if (id !== me || !subF || !subF.go) return -1; const g = subF.go(); return Number.isInteger(g) && g >= 0 ? g : -1; };
    const fabricSubWalk = (id, n, p) => !!(id === me && subF && subF.walk && subF.walk(n, p));
    // C++: mesh_turn.inc:fabricSeatHolder  (SUB.13.10: my holder while my seat link is up on TURN and my pc to it reads up; -1 otherwise)
    const fabricSeatHolder = (id) => { if (id !== me || !subF || !subF.seatHolder) return -1; const p = subF.seatHolder(); if (!p) return -1; const x = learnPeer(p); return x >= 0 && x !== me ? x : -1; };
    // TURN.5.3 (C++: mesh_turn.inc:fabricTurnOn / fabricCutProbe): the meeting has TURN; does x answer at the door, and is there a
    // path to it (direct, or over a friend of mine: TURN.3)? The page's dial takes one verdict (FHOP_RELAY_ASK): cutArm starts it
    // for a Section-1 seat as the root's report grows late, so the verdict is in when the law reads it (the sim's probe is an oracle).
    const fabricTurnOn = () => !!(subF && subF.on && subF.on());
    const fabricCutProbe = (a, x) => {
      if (a !== me || x < 0 || x === me || !subF || !subF.cut) return 0; const p = ID.pid(x); if (!p) return 0;
      { const s = seat(), r = srOf.get(x); if (s && r !== undefined && r !== s.sr) return 0; }   // its last frame came from another door: it left mine (a mate that cut a moment ago, now a subroom); the relay lists its old socket a while more, and the sim's door list does not (no answer at my door)
      return subF.cut(p) | 0;   // (a friend's carry is read in the page's probe, off TURN at both hops: io.plainFriend; fhopFriendFor counts a TURN pipe as a way)
    };
    let cutWhy = '';
    const srOf = new Map();   // seat id -> the door its last frame to me named
    function cutArm(s) {
      if (!subF || !subF.cut || s.state !== 3 || !s.hasCoord || s.sr !== 0 || s.coord.pc !== 0 || ckey(s.coord) === 0 || !fabricTurnOn()) return;
      const it = s.s1tab.get(0); let by = -1, rx = -1;
      if (it && it.at >= 0 && it.by >= 0) { by = it.by; rx = it.rx; }
      else if (s.cutBy >= 0 && s.occGet(0) < 0 && s.LT() - s.cutRx <= K.DIG_TTL) { by = s.cutBy; rx = s.cutRx; }   // TURN.5.3.1: the root my own death verdict took from the table (island.js cutOff reads the same pair)
      if (by < 0 || by === me) return;
      const age = s.LT() - rx; if (age <= K.DIG_TTL - 2 * K.FHOP_RELAY_ASK) { cutWhy = ''; return; }
      const p = ID.pid(by); if (!p) return;
      if (cutWhy !== String(by)) { cutWhy = String(by); trace('ENV-CUT-ARM', me, s.coord, 'root=%d age=%d', by, age); }   // once per change
      subF.cut(p);
    }
    // C++: mesh_turn.inc:subTick's answer: my door is r (a listed room the page reached, or a new number it was granted)
    function subGo(r) { const s = seat(); if (!s || dead || !(Number.isInteger(r) && r > 0) || s.sr !== 0) return false; guard('seat.subGo', () => s.subGo(r))(); woken = true; return true; }
    // C++: mesh_turn.inc:subTick's answer to the ask for a fresh grant: the service holds no room r (SUB.10.8). My seat, in Section 1 of
    // door r, is a joiner of the first door again
    function subGone(r) { const s = seat(); if (!s || dead || !(Number.isInteger(r) && r > 0) || s.sr !== r) return false; guard('seat.subGone', () => s.subGone(r))(); woken = true; return s.sr !== r; }
    // SUB.13.6 THE WALK OUT (C++: mesh_turn.inc:sub13OutTick). subOut: my seat, a TURN seat seated at another door, leaves it with the
    // ordinary goodbye and founds its own number r (the page holds the fresh grant). sub13Join: the sim's SUB13J: the TURN seat my referral
    // named (ref13, number ref13R) founded r: my seat, not seated, enters r. sub13Refuse: the pool refused the walk out (HOME tag 14).
    function subOut(r) { const s = seat(); if (!s || dead || !(Number.isInteger(r) && r > 0) || s.state !== 3 || s.sr === r) return false; guard('seat.subLeave', () => s.subLeave(r, 'sub-out'))(); woken = true; trace('SUB.13.6-OUT', me, null, 'to=%d', r); return s.sr === r; }
    function sub13Join(pid, r) { const s = seat(); const x = learnPeer(pid); if (!s || dead || x < 0 || s.state === 3 || s.sr !== 0 || s.ref13 !== x || s.ref13R !== r) return false; guard('seat.subGo', () => s.subGo(r))(); woken = true; return true; }
    function sub13Refuse(pid) { const s = seat(); const x = learnPeer(pid); if (!s || dead || x < 0 || x === me) return; guard('seat.sub13Refuse', () => { const h = msg.newMsg('HOME'); h.from = me; h.id = me; h.tag = 14; s.emit(x, h); })(); trace('SUB.13.6-OUTREFUSED', me, null, 'for=%d', x); }
    // room r's people are in my count: a fresh fold of a joining connection I hold lists door r
    function knownSub(r) { const s = seat(); return !!s && s.knownSub(r); }

    const noop = () => {};
    const OWN = {
      fabricAdmitLog: noop, fabricDupMint: noop, fabricNoteBackoff, fabricNoteReseat: noop, fabricNoteRollback: noop,
      fabricNoteSwap: noop, fabricVerdict: noop,   /* a death is the member row (LAW M, members()): the page keeps no queue of verdicts */ l18UxDeliv: noop, descEnd: noop, descNote: noop, g4Joined: noop,   // g4Joined: the sim's L40 contest lever only (X1 55c97d1)
      fabricFreeCells, fabricLieFor: () => null, fabricUnreachable, fhopActive: () => !!fh, fhopFriendFor, fabricPcLate, fabricBare,
      fabricDoorNet, fabricNetOpen, fabricMate, fabricDoorVerdict, fabricDoorBlk, fabricDoorDue, fabricSubAsk, fabricSubProbe, fabricSubProbeOut, fabricSubLook, fabricPipePeers, fabricSubDoor, fabricSubRepipe, fabricSubGo, fabricSubWalk, fabricTurnOn, fabricCutProbe,
      fabricSeatLinked: (id) => fabricSeatHolder(id) >= 0, fabricSeatHolder, sub13Na: noop,   // SUB.13.3/.10 (C++: mesh_turn.inc fabricSeatLinked / fabricSeatHolder): my seat link up on TURN with my own pc to my holder up (meet-turn seatHolder)
      // SUB.13.6 the walk out (the referral, "you alone", my seat leaves for its own number: meet-turn walkOutStep)
      fabricSeatNumber: (id) => { if (id !== me || !subF || !subF.seatNumber) return -1; const r = subF.seatNumber(); return Number.isInteger(r) && r > 0 ? r : -1; },   // C++: mesh_turn.inc:fabricSeatNumber (my seat link's number while I am a TURN seat)
      fabricPcRelayed: (id, x) => { if (id !== me || x < 0 || !subF || !subF.relayed) return false; const p = ID.pid(x); return !!p && !!subF.relayed(p); },   // C++: mesh_turn.inc:fabricPcRelayed (a link of mine joins us off its direct path; no link at all is not relayed: L8.60 asks this of a peer whose link is lost)
      fabricSub13Alone: (w, x) => { if (w !== me || x < 0 || !subF || !subF.alone) return; const p = ID.pid(x); if (p) subF.alone(p); },   // C++: mesh_turn.inc:fabricSub13Alone (the page walks my seat out: meet-turn walkOutStep)
      fabricSeatPeers: (id) => { if (id !== me || !subF || !subF.seatPeers) return []; const out = []; for (const p of subF.seatPeers() || []) { const x = learnPeer(p); if (x >= 0 && x !== me) out.push(x); } return out; },   // C++: mesh_turn.inc:fabricSeatPeers (SUB.13.11: the TURN seats I hold)
      fabricMyTier: () => ((measure.tier ? measure.tier() : E.TIER_DESKTOP) | 0),
      fabricMyNat: () => ((measure.nat ? measure.nat() : E.NAT_OPEN) | 0),
      fabricLeft: () => leaveNow(false), fabricReloadBye: () => leaveNow(true),
      fabricNoSock, fabricSend, fabricAudit: (from, to, m) => { if (to >= 0 && to !== me) parSend(from, to, m); },
      l164Of, l915Note: (a, b) => { if (L915CH.size > 4096) L915CH.clear(); L915CH.set(b === me ? a : b, w.TICK); },
      relayKnock, relayUnlist, wake: (id) => { if (id === me && !dead) woken = true; },
      fabricE3Dialled: () => { const d = [...e3Dial]; e3Dial.clear(); return d; },   // C++: mesh.cpp:fabricE3Dialled (E3.A)
    };

    // ---- the pc laws (A2) over my io ----------------------------------------------------------------------------
    const PW = pcWireM();
    if (!PW || !PW.create) throw new Error('mesh env: GifOS.meshPcWire (js/mesh/page/pclaws-wire.js) is not loaded');
    const pcw = PW.create({ me, seat, w, trace, io, wireTx, netTag: () => (measure.netTag ? measure.netTag() : ''), l392Contest: o.l392Contest, fh: fh ? { friendFor: fhopFriendFor, roles: fhRoles, doorDue: (x) => fhDoorDue(x), turnHolds: (x) => { if (!fh.turnHolds) return false; const p = ID.pid(x); return !!p && !!fh.turnHolds(p); } } : null });
    // a law that throws must not take the page down: trace it, count it, answer as "no"
    const guard = (n, fn) => (...a) => {
      try { return fn(...a); } catch (e) {
        st.lawErr[n] = (st.lawErr[n] || 0) + 1;
        if (st.lawErr[n] <= 3) trace('ENV-LAWERR', me, null, '%s %s', n, String(e && e.message || e));
        if (o.strict) throw e;
        return undefined;
      }
    };
    const F = {}, unwired = [];   // unwired: a call the Seat makes that neither half supplies: the guard would answer it "no" and a rule would be off unseen (page-env.test.js reads it)
    for (const n of seatM.FABRIC_CALLS) {
      const fn = (pcw.fns && pcw.fns[n]) || OWN[n];
      if (!fn) unwired.push(n);
      F[n] = fn ? guard(n, fn) : guard(n, () => { throw new Error('mesh env: ' + n + ' is not wired'); });
    }
    // L8.61 A FOUNDER HAS NO ROOM BEHIND IT, the page's half. The laws close every connection my seat held as a seat (fabricFound in
    // pclaws.js). What the page still holds of the room before goes in the same step: the frames that came off those connections
    // since the last tick and wait here for the seat, the first-hand "heard" stamps of their senders, and what the wire keeps
    // back for later (onFound: goodbyes held for a return, withheld asks and frames), and the page's own words about them (saidQ,
    // M.7: a "bye" said in the tick of the founding marked a deep seat gone at the host for good). A refusal still in force the page
    // says again to every new seat (memberDeaths in js/core/meeting.js). foundN tells the delivery loop of this tick that the seat it was feeding has founded.
    let foundN = 0;
    { const laws = F.fabricFound; F.fabricFound = (x) => { const n = laws(x) | 0; foundN++; inbox = []; heardQ = new Set(); saidQ = []; if (typeof o.onFound === 'function') { try { o.onFound(); } catch (e) {} } return n; }; }
    w.f = F;
    // the pc laws' own helpers fabricSend reads (not seat calls): L18's route test and cell
    for (const n of ['l18Route', 'l18Cell']) F[n] = guard(n, (pcw.fns && pcw.fns[n]) || (() => (n === 'l18Route' ? false : null)));
    // L53: the page's own readings of its doors (the media plane ships a door's knockers the room's sound; not seat calls)
    for (const n of ['fabricDoorServed', 'fabricDoorGreeters']) F[n] = guard(n, (pcw.fns && pcw.fns[n]) || (() => []));
    F.fabricDoorRoom = guard('fabricDoorRoom', (pcw.fns && pcw.fns.fabricDoorRoom) || (() => false));

    // ---- the page's face ------------------------------------------------------------------------------------------
    // C++: mesh.cpp:doTick, for one seat: link tick, deliver, tick the seat if woken; then the clock moves on.
    function tick() {
      const s = seat();
      if (closeAt >= 0 && w.TICK >= closeAt) { closeAt = -1; if (pcw.leaveAll) pcw.leaveAll(); }
      while (dialFailLater.length) { const x = dialFailLater.shift(); if (pcw.dialFailed) pcw.dialFailed(x); }
      if (pcw.tick) guard('pcw.tick', pcw.tick)();
      // C++: mesh_net.inc:netTick's probe loop (L4.1.1): my network verdict landed or changed since the join read it: the seat's kind is
      // measured again, and a seeker at the door acts on it now (l411Verdict)
      if (s && !dead && measure.nat) { const n0 = (measure.nat() | 0) & 0xff; if (n0 !== s.nat) { const wasBlk = s.nat === E.NAT_BLOCKED; if (s.cnat === s.nat) s.cnat = n0; s.nat = n0; if (typeof s.l411Verdict === 'function') s.l411Verdict(); if (wasBlk && typeof s.l8514Kind === 'function') s.l8514Kind(); }   /* L8.54.14 (6): my probe's re-check reads me not blocked */ else if (s.state === 1 && s.islandAskAt < 0 && typeof s.l8475 === 'function' && s.l8475()) s.l411Verdict();   /* L8.47.5: my kind stands as measured and my own network tag is known (the door's word reads -1 until both are): the greeters I hold are read against them from that tick, not at the next list */ }
      if (s && !dead) {
        guard('pipeRead', () => pipeRead(s))();
        guard('cutArm', () => cutArm(s))();   // TURN.5.3
        const due = [];
        for (const t of [...bus.keys()].sort((a, b) => a - b)) { if (t > w.TICK) break; due.push(...bus.get(t)); bus.delete(t); }
        const ib = inbox; inbox = [];
        const f0 = foundN;   // L8.61: once my seat founds, the frames still in hand were said in the room before
        for (const m of due) { if (foundN !== f0) break; recvOne(s, m); }
        for (const [m, at, envl] of ib) { if (foundN !== f0) break; const d = w.TICK - at;   /* 0: the first boundary after arrival (the sim's 1-tick hop) */ st.delay[d <= 0 ? 0 : d === 1 ? 1 : 2]++; if (fh && !envl && m.routing && fhopRouteDrop(s, m)) continue; /* C++: mesh_fhop.inc:fhopIntercept: an envelope for me is the seat's, as it is */ recvOne(s, m); }
        if (heardQ.size) { const q = heardQ; heardQ = new Set(); if (!s.dead) for (const x of q) if (typeof s.heardFab === 'function') guard('seat.heardFab', () => s.heardFab(x))(); }   // C++: mesh_member.inc:Seat::heardFab
        if (saidQ.length) { const q = saidQ; saidQ = []; if (!s.dead) for (const [x, c] of q) { if (c < 0) { if (typeof s.unsaidFab === 'function') guard('seat.unsaidFab', () => s.unsaidFab(x))(); } else if (typeof s.saidFab === 'function') guard('seat.saidFab', () => s.saidFab(x, c))(); } }   // C++: mesh_member.inc:Seat::saidFab / unsaidFab. M.7's order: after this tick's frames and heard stamps, in arrival order, before the Seat's tick
        guard('unreachTick', () => unreachTick(s))();   // LAW M.8
        if (woken) { woken = false; guard('seat.tick', () => s.tick())(); }
        noteLinks(s);
        if (lv.LG_ON) guard('lgFabric', () => lgFabric(s))();
      } else { bus.clear(); inbox = []; heardQ.clear(); if (dead) saidQ = []; else if (saidQ.length > 512) saidQ = saidQ.slice(-512); }   // M.7: a word said before my seat exists waits for it (a refusal is a standing fact, not a beat)
      for (const [g, t] of noSockAsk) if (w.TICK - t > NOSOCK_WIN) noSockAsk.delete(g);
      for (const [g, t] of noSockSeen) if (w.TICK - t > NOSOCK_WIN) noSockSeen.delete(g);
      for (const [x, r] of refPend) if (w.TICK - r.at > REF_STALE) refPend.delete(x);
      w.TICK++;
    }
    // L29, the fabric's half (sim mesh_lguard.inc lguardFabTick): the duties my cell owes in load units, the budget my
    // device shows it can carry, the ladder, the inbound watch, and the leave when my receivers and my own reading agree.
    let lgCap = -1, lgReadAt = 0, lgLeft = false; const lgStarved = new Set(), lgMuted = new Set(), lgOpen = new Set();   // lgOpen: the peers I read mute and have not heard since (L29.5.1)
    function lgFabric(s) {
      const K = C_.consts, full = s.tier === C_.enums.TIER_MOBILE ? K.L29_BUD_M : K.L29_BUD_D;
      if (s.lgQuit && !lgLeft) { lgLeft = true; if (measure.lgLeave) measure.lgLeave(); return; }
      if (!s.hasCoord || s.state !== 3) {   // no cell: no duty is owed me and I owe none; my readings end with my seat
        s.l295No = false;
        for (const pid of [...lgMuted]) { const m = msg.newMsg('LGSTARVE'); m.tag = 1; m.id = ID.nid(pid); m.to = me; m.from = -1; m.hold = 0; busAt(w.TICK + 1, m); }
        lgMuted.clear(); lgOpen.clear(); s.lgLadder(); return;
      }
      const c = s.coord, held = (x) => { const v = s.occGet(topo.ckey(x)); return v >= 0 && v !== s.id; };
      let rx = 0;
      for (let j = 0; j < topo.C; j++) {
        if (j !== c.i && held({ pc: c.pc, r: c.r, i: j })) rx++;
        if (c.pc === 0 && j !== c.r && held({ pc: 0, r: j, i: c.i })) rx++;
      }
      let fwd = c.pc === 0 || c.i === 0 ? rx : 0;
      if (c.pc !== 0 && c.i === 0) { const o = s.ownerCoord(); if (o && held(o)) fwd++; }
      const dn = topo.down(c); if (dn.pc > c.pc && held(dn)) fwd++;
      const own = measure.lgCamOn && !measure.lgCamOn() ? 0 : rx, park = s.bkId >= 0 ? 1 + rx : 0, woke = measure.lgWoke ? measure.lgWoke() : 0;
      // L29.0: a Section-1 head's duty (sim mesh_lguard.inc lgDuties): each row-mate taken in L29_PARK, the row block and the
      // room pack L29_HOT each (high); the room pack is encoded once for every child branch, so no low share. Only where there
      // is a room to serve. L29.0.1: a class budget holds the heaviest such cell whole (LG_CELL_MAX), so only a measured
      // shortfall (lgHealth) makes a healthy device shed.
      let hd = 0, hlow = 0;
      if (c.pc === 0 && c.i === 0) {
        let mates = 0, kids = 0, heads = 0;
        for (let j = 0; j < topo.C; j++) { if (j > 0 && held({ pc: 0, r: c.r, i: j })) mates++; const dk = topo.down({ pc: 0, r: c.r, i: j }); if (dk.pc > 0 && held(dk)) kids++; if (j !== c.r && held({ pc: 0, r: j, i: 0 })) heads++; }
        if (kids > 0 || heads > 0) { hd = mates * K.L29_PARK + 2 * K.L29_HOT; hlow = 0; }   // one room pack encoded once: no mix per child branch
      }
      const l2 = own * K.L29_HOT + fwd + hd, l1 = l2 + fwd + hlow, l0 = l1 + park * K.L29_PARK + woke * K.L29_HOT;
      s.lgLd[0] = l0; s.lgLd[1] = l1; s.lgLd[2] = l2; s.lgBud0 = full; s.lgOwn = own * K.L29_HOT;
      if (lgCap < 0) lgCap = full;
      // what the device carried, scaled by how well it kept up; a device keeping up earns its budget back slowly
      if (w.TICK >= lgReadAt) { lgReadAt = w.TICK + K.L29_STARVE; const h = measure.lgHealth(); lgCap = h < 1 ? Math.min(lgCap, Math.ceil(s.lgLd[s.lgLvl] * h)) : Math.min(full, lgCap + 1); }
      s.lgBud = lgCap;
      s.lgLadder();
      const say = (pid, hold, tag) => { const m = msg.newMsg('LGSTARVE'); if (tag) m.tag = tag; m.id = ID.nid(pid); m.to = me; m.from = -1; m.hold = hold ? 1 : 0; busAt(w.TICK + 1, m); };
      // L29.5, the duty watch: my own word (I make none of my duty slots) and my reading of every
      // owed inbound duty slot, from the core's per-slot arrival report (measure.lgNoMake / lgDutyMute), as tag 1.
      if (measure.lgNoMake) s.l295No = !!measure.lgNoMake();
      if (measure.lgDutyMute) {
        const mu = new Set(measure.lgDutyMute());
        for (const pid of mu) if (!lgMuted.has(pid)) { lgMuted.add(pid); lgOpen.add(pid); say(pid, true, 1); }
        for (const pid of [...lgMuted]) if (!mu.has(pid)) { lgMuted.delete(pid); say(pid, false, 1); }
        if (lgOpen.size && measure.lgDutyHeard) for (const pid of measure.lgDutyHeard()) if (lgOpen.delete(pid)) say(pid, false, 2);   // L29.5.1: it arrives again, in fact (a reading that lapsed with its link is no hearing)
      }
      if (!measure.lgStarve) return;
      const now = new Set(measure.lgStarve());
      for (const pid of now) if (!lgStarved.has(pid)) { lgStarved.add(pid); say(pid, true); }
      for (const pid of [...lgStarved]) if (!now.has(pid)) { lgStarved.delete(pid); say(pid, false); }
    }
    function recvOne(s, m) {
      if (s.dead) return;
      st.rx++;
      if (m.from >= 0 && m.from !== me && m.t !== 'GREETERS' && m.t !== 'BUSY' && Number.isInteger(m.sr)) { if (srOf.size > 4096) srOf.clear(); srOf.set(m.from, m.t === 'LEAVE' && m.id === m.from ? -1 : m.sr); }   // TURN.5.3: the door each seat's last frame named (-1: its last frame was its own goodbye: it left its cell, and a seat outside is no greeter)
      guard('seat.recv', () => s.recv(m))();
      woken = true;   // the sim wakes the receiver of every delivered frame
    }

    let lastLinks = '';
    function links() { const s = seat(); if (!s) return []; const out = []; s.linkPeers(out); const ps = []; for (const x of out) { const p = ID.pid(x); if (p) ps.push(p); } return ps; }
    function noteLinks(s) {
      if (typeof o.onLinks !== 'function') return;
      const out = []; s.linkPeers(out); const key = out.slice().sort((a, b) => a - b).join(',');
      if (key === lastLinks) return; lastLinks = key; o.onLinks(links());
    }

    // a verified frame off viaPeer's dc (A3 decodes and checks signatures); dir: the sender's id directory
    // direct: run.html's word that the frame came off viaPeer's own dc after §DCAUTH. `from` and `lk` are the fabric's, never the frame's.
    // sponsored: this frame came in a friend's envelope; provenFrom: the envelope's origin, when mesh-wire proved it (the sim's m.from = fhOrig, never first-hand). Unproven: the delivering peer's, as a routed frame's last hop.
    function frame(m, viaPeer, dir, direct, sponsored, provenFrom) {
      if (dead || !m) return;
      const x = learnPeer(viaPeer); if (x < 0) { drop('frame-nopeer'); return; }
      learnDir(dir);
      m.lk = -1; m.lkEp = 0;
      if (pcw.frame && pcw.frame(x, m, direct === true)) return;   // a pcbye, or a frame lost to a close at my end
      if (!m.t || m.t === 'pcbye') return;
      m.to = me; m.from = x;
      if (sponsored) { st.fhIn++; if (provenFrom != null && direct !== true) { const ox = learnPeer(provenFrom); if (ox >= 0 && ox !== me) m.from = ox; } }
      inboxPush(m, sponsored);
    }

    // a pc / dc event at my end for viaPeer
    function transport(peer, ev, arg) {
      const x = learnPeer(peer); if (x < 0) return false;
      if (sink) trace('ENV-PC', me, null, 'peer=%d ev=%s', x, String(ev));
      switch (ev) {
        case 'offer': return pcw.offer ? pcw.offer(x, arg || {}) !== false : true;
        case 'answer': if (pcw.answered) pcw.answered(x, arg || {}); return true;   // the callee's mark came back with its answer
        case 'open':
          // a pc the far end dialled whose offer the page did not report: my end takes it now (A2's offer gates)
          if (pcw.link && !pcw.link(x) && pcw.offer && pcw.offer(x, arg || {}) === false) { io.close(x); return false; }
          if (pcw.opened) pcw.opened(x); return true;
        case 'bye': if (pcw.byeIn) pcw.byeIn(x, arg || 'call'); return true;   // the page seam parsed {k:'pcbye'} itself
        case 'greeter-gone': { if (x === me) return false; const L = pcw.link ? pcw.link(x) : null; if (L && pcw.lost) { pcw.lost(x, 'greeter-gone'); return true; } const m = msg.newMsg('TRANSLOST'); m.id = x; m.to = me; m.from = -1; m.hard = true; busAt(w.TICK + 1, m); return true; }   // the relay's word is the dead greeter's HARD loss (L3.1, D5), never its goodbye: a link is closed as a lost one, no link: the loss alone
        case 'dial-failed': if (pcw.dialFailed) pcw.dialFailed(x); return true;
        case 'unanswered': if (pcw.dialFailed) pcw.dialFailed(x, true); return true;   // L17.5 (C++: mesh_dialsig_fab.inc sigEvent -> sigFail bounced): the relay's nosock ended a never-up dial to a seat my view seats nowhere; no L17 hold
        case 'wake-dead': { const L = pcw.link ? pcw.link(x) : null; if (L && L.state === LK_OPEN) break; return true; }   // a dial still running has its own LINK_DIAL_FAIL
        case 'refused': if (pcw.refused) pcw.refused(x, arg || {}); return true;
        case 'page-closed': if (pcw.pageClosed) pcw.pageClosed(x); return true;
      }
      if (WHY[ev]) { if (pcw.lost) pcw.lost(x, WHY[ev]); return true; }
      if (/-awake$/.test(ev) && WHY[ev.replace(/-awake$/, '')]) { if (pcw.lost) pcw.lost(x, WHY[ev.replace(/-awake$/, '')]); return true; }
      return false;
    }

    // L8.56: my room has ended and my seat goes through the door. A list of that room that waits for the next tick is not read:
    // read by a newcomer, it is a list to join by, the seat dials pages that have left and the founder's word finds it asking.
    function doorListsGone() { for (const [t, q] of bus) { const k = q.filter((m) => m.t !== 'GREETERS'); if (k.length) bus.set(t, k); else bus.delete(t); } }
    // a relay frame (mesh-wire opened any sealed part)
    const refPend = new Map();
    function relayFrame(m) {
      if (!m || dead) return;
      if (m.t === 'greeters') {
        st.relay.greeters++;
        const out = [], at = new Map();   /* L8.52.3: the founding epoch each greeter registered with (C++: relayGreeterAt) */
        doorNt.clear();   /* L8.54: what this list says of each greeter's network (C++: doorNtList) */
        (m.list || []).forEach((p, k) => { const x = learnPeer(p); if (x >= 0 && x !== me && !out.includes(x)) { out.push(x); const e = m.at ? m.at[k] : -1; at.set(x, Number.isInteger(e) && e >= 0 ? e : -1); const t = m.nt ? m.nt[k] : ''; if (typeof t === 'string' && t) doorNt.set(x, t); } });
        for (let k = out.length - 1; k > 0; k--) { const j = Math.floor((o.rand ? o.rand() : Math.random()) * (k + 1)); const t = out[k]; out[k] = out[j]; out[j] = t; }   // the sim's relay shuffles
        const g = msg.newMsg('GREETERS'); g.list = out; g.listAt = out.map((x) => at.get(x)); g.to = me; g.from = -1; { const s0 = seat(); g.sr = Number.isInteger(m.sr) ? m.sr : (s0 ? s0.sr : 0); }   /* SUB.1.1: the door that was knocked */ if (m.tag === 1 || m.tag === 3 || m.tag === 4) g.tag = m.tag;   /* 3: the relay holds no door for my room (it restarted): the seat asks for a fresh grant; 4: the first door is empty and other rooms of the meeting are live: a joiner asks before it founds */   /* L3.11.6: the door said admitted:false (C++: relayKnock) */ busAt(w.TICK, g);
        return;
      }
      if (m.t === 'nosock') {
        st.relay.nosock++;
        const g = learnPeer(m.to); if (g < 0) return;
        if (g !== me) unrNoSock.set(g, w.TICK);   // LAW M.8: the relay says g holds no socket
        const t = noSockAsk.get(g);
        if (t !== undefined && w.TICK - t <= NOSOCK_WIN) { noSockAsk.delete(g); bounceNoSock(g); }
        else noSockSeen.set(g, w.TICK);
        return;
      }
      if (m.t === 'peer' && m.ty === 'busy') {
        st.relay.busyIn++;
        const x = learnPeer(m.from); if (x < 0) return; const d = m.d || {};
        if (d.g === 14) {
          if (Number.isInteger(d.n) && d.n > 0) {
            let r = refPend.get(x); if (!r || r.n !== d.n) { r = { n: d.n, at: w.TICK, parts: [] }; refPend.set(x, r); }
            r.parts.push(d); if (r.parts.length < r.n) return; refPend.delete(x);
            const net = netM(); const ps = net && net.referralJoin ? net.referralJoin(r.parts) : [].concat(...r.parts.map((q) => q.ref || []));
            if (!ps) { drop('ref-bad'); return; }
            st.relay.refIn++; deliverDecline(x, ps);
          } else deliverDecline(x, []);
          return;
        }
        if (pcw.refused) pcw.refused(x, { busy: d.g === 16 ? 1 : 0 });
      }
    }
    function deliverDecline(x, peers) {
      const d = msg.newMsg('BUSY'); d.tag = 14; d.id = x; d.from = x; d.to = me; d.lk = -1;
      for (const p of peers) { const n = learnPeer(p); if (n >= 0) d.list.push(n); }
      busAt(w.TICK, d);
    }

    // the page's leave (A3 node.leave calls this, then stops the clock): the seat's goodbyes go out on the open dcs
    // first (emit sends at once), then a pcbye{leave} on every pc, now: no later tick will run to do it
    function leave(reload) {
      const s = seat(); if (!s || s.dead) return;
      guard('seat.leave', () => s.leave(!!reload))();
      if (!dead) leaveNow(!!reload);
      closeAt = -1; if (pcw.leaveAll) guard('pcw.leaveAll', pcw.leaveAll)();
    }
    function absence(n) { const s = seat(); if (s && !dead && n > 0) s.absence(n); }
    // LAW M.8 (unreached), the Fabric's half: a member on an owned link of mine that no path reached for UNREACH_T (no frame of
    // its own first-hand, no answered probe, no relay frame of its own) while the relay told me it holds no socket is gone to
    // me: the word `unreach`, voided by its next frame. The relay's answer is also my proof that my own way out works.
    const unrNoSock = new Map(), unrHeard = new Map(), unrSaid = new Map();   // seat id -> tick: the relay's last nosock for it, its last relay frame to me; the silence a word was said for
    function relayHeard(peer) { const x = learnPeer(peer); if (x < 0 || x === me) return; unrHeard.set(x, w.TICK); unrNoSock.delete(x); if (unrHeard.size > 2048) unrHeard.clear(); }
    function unreachTick(s) {
      if (!unrNoSock.size && !unrSaid.size) return;
      if (!s.hasCoord || s.state !== 3) return;
      for (const o of ownedLinks(s.coord)) {
        const k = ckey(o), x = s.occGet(k); if (x < 0 || x === me) continue;
        let hh = -1; { const h = s.mHeard.get(x); if (h !== undefined) hh = h; } { const l = s.live.get(k); if (l !== undefined && l > hh) hh = l; }
        if (hh < 0) continue;
        let fl = hh; if (s.backAt > fl) fl = s.backAt; if (s.seatedAt > fl) fl = s.seatedAt; if (s.deafFloor > fl) fl = s.deafFloor;   // M.4: my own thaw, seating and ear
        const hr = unrHeard.has(x) ? unrHeard.get(x) : -1;
        const said = unrSaid.get(x);
        if (said !== undefined) {
          if (hr > said || fl > said) { const wd = s.mWhy.get(x); if (hr > said && wd === seatM.MW_UNREACH) s.unsaidFab(x); unrSaid.delete(x); }
          else continue;
        }
        if (w.TICK - fl < K.UNREACH_T) continue;
        { const pa = s.probeAck.get(k); if (pa !== undefined && pa >= fl) continue; }
        if (hr > fl) continue;
        const ns = unrNoSock.get(x); if (ns === undefined || ns <= fl || w.TICK - ns >= K.SIG_NOSOCK_T) continue;
        s.saidFab(x, seatM.MW_UNREACH); unrSaid.set(x, fl);
        trace('UNREACH', me, s.coord, 'x=%d heard=%lld nosock=%lld', x, hh, ns);
      }
    }
    function heard(x) { if (dead || !Number.isSafeInteger(x) || x < 0 || x === me) return; heardQ.add(x); }   // coalesced: one stamp per seat per tick, applied with the inbox
    // LAW M.7, the Fabric's words: said(x, w) with w one of 'bye' | 'refuse' | 'view', unsaid(x). Queued in arrival order; the next tick
    // hands them to the Seat after that tick's frames and heard stamps (saidFab / unsaidFab).
    const SAID = { bye: seatM.MW_BYE, refuse: seatM.MW_REFUSE, view: seatM.MW_VIEW };
    function said(x, word) { if (dead || !Number.isSafeInteger(x) || x < 0 || x === me) return; if (word === 'bye') { const s = seat(); if (s && s.l8612Old(x)) return; }   /* L8.61.2: my page's word about a goodbye it heard on a link of the room before */ const c = Object.prototype.hasOwnProperty.call(SAID, word) ? SAID[word] : undefined; if (c === undefined) return; saidQ.push([x, c]); }
    function unsaid(x) { if (dead || !Number.isSafeInteger(x) || x < 0 || x === me) return; saidQ.push([x, -1]); }
    function stats() { return Object.assign({ tick: w.TICK, me, ids: ID.size(), woken, dead }, JSON.parse(JSON.stringify(st))); }

    const env = {
      me, world: w, unwired, traces: () => ring.slice(), ids: ID, f: F, pcw, tick, frame, transport, doorNet: (x) => fabricDoorNet(me, x), headNet: (x, w) => { const v = fabricDoorNet(me, x, w); return v === 3 && !fabricDoorBlk(me, x, w) ? 2 : v; }, doorForgive: (peer) => { const x = learnPeer(peer); if (x >= 0 && pcw.doorForgive) pcw.doorForgive(x); },
      // SUB.13.14: my seat link to peer was let go for a free friend and its pc ends now: an AGREED close at my end (the Link reads closed/none at once, no
      // transport loss reaches the Seat: pageClosed is the orderly close; a later frame dials afresh), then the Seat forgets what the closed channel proved
      // (C++: mesh_turn.inc turnTick: the Link closed as an agreed close, then Seat::sub13Freed at each end)
      sub13Freed: (peer) => { const x = learnPeer(peer); if (x < 0 || x === me) return false; if (pcw.pageClosed) guard('pageClosed', pcw.pageClosed)(x); const s = seat(); if (s && !s.dead && typeof s.sub13Freed === 'function') guard('sub13Freed', () => s.sub13Freed(x))(); return true; },
      dialHeld: (peer) => { const x = learnPeer(peer); return x >= 0 && !!pcw.dialHeld && pcw.dialHeld(x); }, relayFrame, doorListsGone, doorDialFrom, absence, leave, stats, links,
      dirFor, learnDir, relayBusyList,
      crossed: (peer) => { const x = learnPeer(peer); if (x >= 0 && x !== me && pcw.crossed) guard('crossed', pcw.crossed)(x); },   // DIAL.ICE: the answer to my dial reached me over the relay (C++: mesh_link.inc sigAt)
      doorNote: (peer) => { const x = learnPeer(peer); if (x >= 0 && x !== me && pcw.doorNote) guard('doorNote', pcw.doorNote)(x); },   // FHOP.8: a door page's offer, or its answer to my offer, reached me over the relay (run.html onRelayPeer)
      doorCallIn: (fromPeer, kind, knockerPeer) => guard('doorCallIn', doorCallIn)(fromPeer, kind, knockerPeer),   // FHOP.8 kinds 7 and 8 off a dc
      doorDialIn: (fromPeer) => guard('doorDialIn', doorDialIn)(fromPeer),   // TURN.5.4: a seated page's dial off the relay (run.html onRelayPeer)
      doorWordIn: (fromPeer) => guard('doorWordIn', doorWordIn)(fromPeer),   // FHOP.8.2: a called friend's door word off the relay (run.html onRelayPeer)
      // the mark my answer to peer carries back to it (A2), for the pc layer's answer
      mark: (peer) => { const x = ID.pid(ID.nid(peer)) === String(peer) ? ID.nid(peer) : learnPeer(peer); return x >= 0 && pcw.mark ? pcw.mark(x) : null; }, farView: (to) => farView(seat(), to),
      // the seat's construction is the caller's (A3): new Seat(env.me, env.world)
      newSeat: () => new seatM.Seat(me, w),
      subGo, subGone, subOut, sub13Join, sub13Refuse, knownSub, pipePeers: () => pipeNow.map((x) => ID.pid(x)).filter((p) => p != null),   // the answer to the page's ask for a room; whether a room's people are in my count
      heard,   // LAW M: queue a seat id heard first-hand; the next tick calls heardFab once per id
      said, unsaid,   // LAW M.7: the Fabric's words about a seat id ('bye' | 'refuse' | 'view'), and taking a refuse or view word back
      relayHeard,   // LAW M.8: a relay frame this peer authored reached me
    };
    if (dbg && typeof window !== 'undefined') window.__meshEnv = env;   // DEBUG: meet.js eval reaches the env (stats, traces, pcw.dump)
    if (dbg && typeof window !== 'undefined') window.__meshSeatRaw = seat;   // DEBUG: the ported seat, for a forced requeue in a repro
    return env;
  }

  const api = Object.freeze({ create, ids, nidOf, ID_BITS });
  GifOS.meshPageEnv = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
