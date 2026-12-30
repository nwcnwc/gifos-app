/*
 * island.js: L8 islands, the seat side (C++: mesh_island.inc). Methods only, added to the Seat.
 * Out-parameters: a C++ function that fills one returns the value (none here). Callees other units define
 * (take, requeue, lineOf, lineAdopt, entryTerm, ownedLinkCell, l33NoSock, l33NoSockAsk ...) are
 * called by name on the Seat, as the C++ does.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const seatM = req('./seat.js', 'meshSeat');
  const C_ = req('./consts.js', 'meshConsts');
  const msg = req('./msg.js', 'meshMsg');
  const dig = req('./dig.js', 'meshDig');
  const topo = req('./topo.js', 'meshTopo');
  const { ins, eraseFirst } = req('./util.js', 'meshUtil');
  const { Seat, roomTerm, FREE } = seatM;
  const K = C_.consts, E = C_.enums;
  const { ckey, ckPc, unckey, ownedLinks, up, down, C, MAXLINKS } = topo;
  const LS_NONE = E.LS_NONE, LS_CLOSED = E.LS_CLOSED, LS_OPEN = E.LS_OPEN;
  const newMsg = (t) => msg.newMsg(t);

  Seat.unit('mesh_island.inc', {
    // C++: mesh_island.inc:Seat::islandAsk
    islandAsk(list) {
      const lv = this.w.lv;
      if (this.l8471() && this.islandLast) for (const g of list) { if (g < 0 || g === this.id || !this.islandAsked.has(g)) continue; const e = this.epOf(g); if (e >= 0) { if (this.entEp.size >= 16) this.entEp.clear(); this.entEp.add(e); } }   // L8.47.3: every greeter I asked stayed silent (the verdict that sent this confirm knock): the rooms the door now says they sit in are rooms I cannot reach
      { let fresh = false; const late = []; for (const g of list) { if (g < 0 || g === this.id) continue; if (this.islandAsked.has(g)) continue; this.islandAsked.add(g); const e = this.epOf(g); if ((this.l8471() && this.islandLast && e >= 0 && this.entEp.has(e)) || (this.islandLast && this.l854Other(g))) late.push(g); else fresh = true; }   /* L8.54.1 */
        if (this.islandLast) { this.islandLast = false; if (!fresh) {
          if (late.length) { this.lateAsk.clear(); for (const g of late) { this.lateAsk.add(g); this.trace('L8.47.3-LATE-ASK', this.id, null, 'to=%d at=%d', g, this.epOf(g)); const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(g, w); } }   // L8.47.3: a new name of a room I already found silent is asked, and holds no founding
          this.islandFound(); return; }
          if (late.length) for (const g of late) this.islandAsked.delete(g); } }   /* a new round: they are asked with it */   // L8.1.2 (C++: islandAsk)
      if (this.f.fabricDoors()) {
        this.l16List.length = 0;
        for (const g of list) { if (g < 0 || g === this.id) continue; this.l16List.push(g); if (this.l16List.length >= 32) break; }
        this.l16Next = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16Hedged = false;
        const f = lv.L16FAN < 0 ? K.L16_FAN : lv.L16FAN;
        this.l16Wave(this.evilDoor || f === 0 || this.l8471Ask() || this.l8475() ? this.l16List.length : f); return;
      }
      let n = 0;
      for (const g of list) { if (g < 0 || g === this.id) continue; const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = 60; this.emit(g, w); if (++n >= 32) break; }
      if (n > 0 && this.gateway < 0) this.gateway = list[0];
      this.state = 1; this.retryAt = this.TICK; if (this.islandAskAt < 0) this.islandAskAt = this.TICK;
    },

    // C++: mesh_island.inc:Seat::islandTick
    islandTick() {
      if (!this.entryTerm() || !(this.state === 0 || this.state === 1) || this.islandAskAt < 0 || this.lastReach >= this.islandAskAt) return false;
      const o54 = this.l854All(this.lastGreeters); const iw = o54 ? 0 : this.islandWait();   // L8.47.1, L8.54.1
      if (this.ref13 >= 0 && !this.islandLast && this.f.fabricLinkOpen(this.id, this.ref13)) { const oth = this.lastGreeters.filter((g) => g !== this.ref13); if (this.l854All(oth)) { this.trace('SUB.13.6-OTHERS', this.id, null, 'to=%d n=%zu', this.ref13, oth.length); this.islandFound(); return true; } }   // SUB.13.6 + L8.54.1: a TURN seat referred me and the door's list says every other listed greeter sits on a network mine cannot meet: their verdicts are in, "you alone" at once (no islandWait)
      if (this.ehAt >= 0 && this.TICK - this.ehAt < K.ISLAND_WAIT) {   // L8.47.2: it said it has no room yet: I wait for it, and ask it again once per dial verdict while it says so
        if (this.TICK - this.ehAskAt >= K.ISLAND_WAIT_BLOCKED) { this.ehAskAt = this.TICK | 0; for (const g of this.ehFrom) { const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(g, w); } }
        return false; }
      if (o54 && this.dvHeld && this.greetersAt >= 0 && this.TICK - this.greetersAt < K.ISLAND_WAIT_BLOCKED) return false;   // L8.54.14: held at the door, this round's asks get one answered dial's verdict before a standing verdict ends the round
      if (o54 && !this.islandLast && !this.l16Saw && (this.greetersAt >= 0)) { this.trace('L8.54-OTHER', this.id, null, 'asked=%zu', this.lastGreeters.length); for (const x of this.l16Ask) if (x !== this.ref13) this.f.fabricDoorDrop(this.id, x); this.l16Anch = false; this.l16Ho = -1; this.l16Ask.length = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16List.length = 0; this.l16Next = 0; this.l16WaveAt = -1; this.l16FreshAt = -1; this.islandFound(); return true; }   // L8.54.1: no silence to wait for and no second knock: my seating knock reads the door's fresh list (L8.1.3)
      // SUB.2.8 (3) THE SECOND WAY STARTS WHEN THE FIRST HAS STALLED: a blocked pair's dials that are going to open have opened by FHOP_DOOR_STALL. A newcomer in a
      // meeting with TURN opens SUB.2's ask then, beside the dials; the verdict (islandWait) still decides a founding.
      if (!o54 && (this.l8471Ask() || this.l8475()) && this.sr === 0 && !this.wasSeated && !this.subEarly && this.ref13 < 0 && this.f.fabricTurnOn() && this.TICK - this.islandAskAt >= K.FHOP_DOOR_STALL) {
        let open = false; for (const g of this.l16Ask) if (this.f.fabricLinkOpen(this.id, g)) open = true;
        if (!open) { this.subEarly = true; if (this.f.fabricSubAsk(this.id) === 1) this.trace('SUB.2-EARLY', this.id, null, 'blocked=%d', this.TICK - this.islandAskAt); }
      }
      if (this.TICK - this.islandAskAt < iw || this.lastGreeters.length === 0) return false;
      if (this.f.fabricDoors() && this.islandAskAt >= 0 && (this.l16Next < this.l16List.length || this.TICK - this.l16FreshAt < iw)) return false;
      if (this.l16Saw) { this.l16Saw = false; this.l16Backoff('silent'); return true; }   // a BUSY is evidence for its own round (C++: islandTick)
      if (this.l8471Ask() && !this.islandLast && !o54) this.trace('L8.47.1-ONE', this.id, null, 'asked=%zu since=%d wait=%d', this.islandAsked.size, this.islandAskAt, iw);
      if (this.ref13 >= 0 && this.f.fabricLinkOpen(this.id, this.ref13)) { this.islandFound(); return true; }   // SUB.13.6: a seat of the room answered (the referral): one round, then "you alone" (no L8.1.1 ladder, no confirm knock)
      if (!this.l8471Ask() && !this.l8475() && this.islandAskN + 1 < K.ISLAND_ASKS) {   // L8.1.1: a silent round is the door's list of one moment, not the room: knock again (bounded) before founding
        this.islandAskN++; this.trace('ISLAND-REASK', this.id, null, 'round=%d asked=%zu since=%d', this.islandAskN, this.lastGreeters.length, this.islandAskAt);
        // JOIN.1 (Nathan 2026-11-18, the join hang): after the FIRST silent round, also ask for the room's subrooms now, in
        // parallel with the next round, instead of only when about to found (islandFound, ~2 rounds later). A joiner whose
        // listed greeters never answer (a TURN-only host) then meets a reachable subroom's greeter in one round. In a mass
        // join into a reachable room the first round answers, so this costs nothing there. Once per join (subEarly).
        if (this.islandAskN === 1 && this.sr === 0 && !this.subEarly && this.ref13 < 0 && typeof this.f.fabricSubAsk === 'function') {   /* SUB.13.6: no Worker ask while a referral stands */ this.subEarly = true; if (this.f.fabricSubAsk(this.id) === 1) this.trace('SUB.2-EARLY', this.id, null, 'round=%d', this.islandAskN); }
        for (const x of this.l16Ask) if (x !== this.ref13) this.f.fabricDoorDrop(this.id, x);   // (SUB.13.6: the pc to the TURN seat that referred me stays: my "you alone" rides it)
        this.l16Anch = false; this.l16Ho = -1; this.l16Ask.length = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16List.length = 0; this.l16Next = 0; this.l16WaveAt = -1; this.l16FreshAt = -1;
        this.state = 0; this.islandAskAt = -1; this.gateway = -1; this.join();
        return true;
      }
      if (!this.islandLast) {   // L8.1.2: one confirm knock; the list that comes back founds (islandAsk) unless it names a greeter never asked
        this.islandLast = true; this.trace('ISLAND-CONFIRM', this.id, null, 'asked=%zu since=%d rounds=%d', this.islandAsked.size, this.islandAskAt, this.islandAskN + 1);
        if (this.ref13 >= 0 && this.f.fabricLinkOpen(this.id, this.ref13)) { const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(this.ref13, w); }   // SUB.13.6: the TURN seat that referred me is asked once more: its door to me stays through the backoff
        if (this.f.fabricDoors()) this.l16Backoff('island-confirm'); else { this.state = 0; this.islandAskAt = -1; this.gateway = -1; this.join(); }
        return true;
      }
      this.islandFound(); return true;
    },

    // C++: mesh_island.inc:Seat::doorCall
    // FHOP.8 door-call, the seat's part. A greeter whose door to a knocker cannot open has called me to the door. For
    // DOORCALL_HOLD I am a greeter of the meeting though I sit deep: I register at the door with the meeting key (so the
    // knocker's next list names me), hold my door socket (socketed) and answer WHOHOME with HOME as a Section-1 seat does
    // (onWhoHome). A second call while I stand there only moves the end.
    doorCall(by, knocker) {
      if (!this.hasCoord || this.state !== 3 || this.coord.pc === 0) return;
      const was = this.doorCallOn(); this.doorCallUntil = (this.TICK | 0) + K.DOORCALL_HOLD;
      if (!was) { this.trace('DOOR-CALLED', this.id, this.coord, 'by=%d for=%d', by, knocker); this.emitRelay(this.genKey); this.dwSent.clear(); }
      if (knocker >= 0 && knocker !== this.id && this.dwSent.size < 16 && !this.dwSent.has(knocker)) { this.dwSent.add(knocker); this.trace('DOOR-WORD', this.id, this.coord, 'to=%d', knocker); this.f.fabricDialJoin(this.id, knocker); }   // FHOP.8.2: registered, I dial the newcomer myself, once per newcomer per stand: the dial carries the door word
    },

    // C++: mesh_island.inc:Seat::doorDial
    // TURN.5.4 A DIAL AT MY DOOR FROM A PAGE MY VIEW DOES NOT HOLD IS THE DOOR'S NEWS: I KNOCK. Two rooms can stand at one
    // door (the door forgot the first and a newcomer founded on the empty list). The older room's seat reads the newcomer
    // on its own registration's list; the newcomer reads the door again only on its greeter beat. The older head's dial is
    // an offer over the relay that lands at the newcomer: a page at my door that my view does not hold. Its word opens
    // nothing: a Section-1 seat dialled by a page that is neither in its view nor on the list it holds knocks once (the
    // answer is the door's fresh list), one knock out at a time, once per page per RELAY_TTL, at most 8 pages remembered.
    doorDial(g) {
      if (this.state !== 3 || !this.hasCoord || this.coord.pc !== 0 || g < 0 || g === this.id) return;
      for (const v of this.occ.values()) if (v === g) return;   // my view holds it
      if (this.greetersAt >= 0 && this.TICK - this.greetersAt <= K.RELAY_TTL && this.lastGreeters.includes(g)) return;   // the list I hold names it
      { const at = this.ddSeen.get(g); if (at !== undefined && this.TICK - at <= K.RELAY_TTL) return; }
      if (this.ddSeen.size >= 8) { const old = []; for (const [x, at] of this.ddSeen) if (this.TICK - at > K.RELAY_TTL) old.push(x); for (const x of old) this.ddSeen.delete(x); if (this.ddSeen.size >= 8) return; }
      const out = this.ddKnockAt >= 0 && this.TICK - this.ddKnockAt < K.FHOP_RELAY_ASK;
      this.ddSeen.set(g, this.TICK); this.trace('TURN.5.4-DIAL-IN', this.id, this.coord, 'from=%d knock=%d', g, out ? 0 : 1);
      if (!out) { this.ddKnockAt = this.TICK; this.emitRelay(this.genKey); }
    },

    // C++: mesh_island.inc:Seat::doorWord
    // FHOP.8.2 THE DOOR WORD, the newcomer's part. A page I never asked dials me at the door and says a greeter called
    // it there for me. Its word alone opens nothing: I knock (one knock answers every word that lands while it is out),
    // and I ask the page only if the door's list names it, as I ask any greeter. At most 8 such pages an entry.
    doorWord(g) {
      if (!(this.state === 0 || this.state === 1) || g < 0 || g === this.id) return;
      if (this.islandAsked.has(g) || this.entAsk.has(g) || this.l16Ask.includes(g)) return;   // asked already
      if (this.dwSeen.size >= 8 || this.dwSeen.has(g)) return;
      this.dwSeen.add(g); this.dwWant.add(g); this.trace('DOOR-WORD-IN', this.id, null, 'from=%d knock=%d', g, this.dwKnock ? 0 : 1);
      if (!this.dwKnock) { this.dwKnock = true; this.emitRelay(this.linkKey); }
    },

    // C++: mesh_island.inc:Seat::doorWordList   (the list is here: the friends it names are asked now; true: asked)
    doorWordList(m) {
      this.dwKnock = false; if (this.dwWant.size === 0) return false;
      const a = []; for (const g of this.dwWant) if (g !== this.id && m.list.includes(g)) a.push(g);
      this.dwWant.clear(); if (a.length === 0 || !(this.state === 0 || this.state === 1)) return false;
      for (const g of a) { this.trace('DOOR-WORD-ASK', this.id, null, 'to=%d', g); this.islandAsked.add(g); this.entNote(g); if (this.f.fabricDoors()) this.l16AskOne(g); const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(g, w); }
      if (this.f.fabricDoors() && this.l16FreshAt >= 0) this.l16FreshAt = this.TICK | 0;   // a greeter never asked this round: the silence clock restarts (L16.14.1)
      if (this.state === 0) { this.l16Until = -1; this.state = 1; this.retryAt = this.TICK | 0; if (this.gateway < 0) this.gateway = a[0]; }
      return true;
    },

    // C++: mesh_island.inc:Seat::subTake
    // The door number. A large meeting is several rooms joined by relayed connections; each room is an ordinary room
    // behind its own door. Every frame carries its sender's door number and a seat drops a frame from another door,
    // except the joining frame from the seat at the far end of its own joining connection, and a frame from a seat its
    // own view names when one of the two numbers is 0: the seat at 0 then takes the other's number (a seated room that
    // was given a number moves its door as one; the number only ever goes 0 -> r). true: the frame is taken.
    subTake(m) {
      if (m.t === 'PIPE') return true;   // onPipe takes it from my own far end only
      let named = false; if (m.sr === 0 || this.sr === 0) for (const x of this.occ.values()) if (x === m.from) { named = true; break; }
      if (!named) { this.trace('SUB.1-DROP', this.id, null, 'from=%d sr=%d mine=%d mt=%d', m.from, m.sr, this.sr, msg.MT_NAMES.indexOf(m.t)); return false; }
      if (this.sr === 0 && m.sr !== this.walkedFrom) {
        if (m.line < 0 || this.line < 0 || m.line !== this.line) { this.trace('SUB.1-DROP', this.id, null, 'from=%d sr=%d mine=%d mt=%d line=%d/%d', m.from, m.sr, this.sr, msg.MT_NAMES.indexOf(m.t), m.line, this.line); return false; }   // (b) is MY ROOM moving its door: the frame says so with my room's own lineage (TURN.5.3: a seat that left my room through the door and founded another is still named in my view)
        this.sr = m.sr; this.trace('SUB.1-ADOPT', this.id, this.hasCoord ? this.coord : null, 'from=%d sr=%d', m.from, this.sr); }
      return true;
    },
    // C++: mesh_island.inc:Seat::subGo
    // The answer to the page's ask: my door is r, either a listed room one of whose greeters the page reached, or a new
    // number granted with a joining connection. Seated: I take the number and register at that door, and my room
    // follows frame by frame. Outside: my entry starts again at that door.
    subGo(r) {
      this.trace('SUB.2-GO', this.id, this.hasCoord ? this.coord : null, 'sr=%d state=%d', r, this.state); this.sr = r;
      if (this.state === 3) { this.emitRelay(this.genKey); return; }
      this.occ.clear(); this.l13SplitCell.clear(); this.l13Across.clear();   // ...nor a view of them: between my leave and my grant the people I left (still seated at that door) send me their frames and my view names that door's seats again; a room founded on that view held their cells for good and counted them (TURN.5.3.6)
      this.memo.clear();   // L3.14's courtesy is for cells of the door I sat at: a seat that enters another door holds none of its cells for anybody (TURN.5.3)
      for (const x of this.l16Ask) if (x !== this.ref13) this.f.fabricDoorDrop(this.id, x);   // (SUB.13.6: the TURN seat I said "you alone" to founds the door I enter: my pc to it stays)
      this.l16Anch = false; this.l16Ho = -1; this.l16Until = 0; this.l16Round = 0; this.l16Ask.length = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16List.length = 0; this.l16Next = 0; this.l16WaveAt = -1; this.l16FreshAt = -1; this.l16Saw = false;
      this.islandAsked.clear(); this.entEp.clear(); this.islandLast = false; this.islandAskN = 0; this.subEarly = false; this.j12At = -1; this.kdAt = -1; this.islandAskAt = -1; this.gateway = -1; this.lastGreeters.length = 0; this.lastGreetersAt.length = 0; this.greetersAt = -1; this.ref13 = -1; this.ref13R = -1; this.state = 0; this.join();
    },
    // C++: mesh_island.inc:Seat::pipeOut
    // Each end of a joining connection is one more child of the other. What I send my far end is the room fold built
    // WITHOUT the part that connection gave me (a part is left out, never subtracted): my own section before any
    // joining connection, with every other one's fold, folded with the section table as the room fold is. It goes in
    // far form: the people are far people, and nothing a seating decision reads crosses; the lists cross as they are.
    // The far people are told per door: my own door with its seats, and the doors behind my room's other joining connections as they came.
    pipeOut(peer) {
      const mine = dig.cloneDig(this.pipeBase.at >= 0 ? this.pipeBase : this.myDig);
      if (this.pipeBase.at >= 0) { for (const [k, e] of this.pipeDig) if (k !== peer) dig.digFold(mine, e); dig.digTrim(mine); }
      const h = { R: msg.newDig() }; this.rootFold(false, h, mine); const R = h.R;
      const o = msg.newDig(); o.at = R.at; o.rx = R.rx; o.by = this.id; o.handN = R.handN; o.awayN = R.awayN; o.hands = R.hands; o.stage = R.stage; o.apps = R.apps; o.talk = R.talk; o.doors = R.doors.map(dig.cloneLE); for (const e of o.doors) e.f &= 1;   /* (the heard marks are each pipe's own: they go no further) */
      { let heard = false; const pd = this.pipeDig.get(peer); if (pd !== undefined) for (const e of pd.doors) if ((e.f & 16) && (e.f & 1)) heard = true;   /* SUB.10.4 HEARD: the fold I hold from this peer says its own door walks: my out-fold to it says so (bit 8 on my own door's entry) */
        dig.doorsAdd(o.doors, this.sr, dig.digSeats(R), ((this.dRoot().go >= 0 || this.f.fabricSubGo(this.id) >= 0) ? 1 : 0) | (heard ? 8 : 0)); }   /* SUB.10.4: my door is walking */
      o.ppl = R.ppl.map(dig.cloneLE); for (const e of o.ppl) if (e.k < 0) e.k = this.sr; dig.pplTrim(o.ppl, o.doors, 0);   /* SUB.11: my door's people leave under my door's number, beside its count */
      return o;
    },
    // C++: mesh_island.inc:Seat::knownSub
    // Door r's people are still in my fold: a fresh fold of a joining connection I hold lists r.
    knownSub(r) { for (const e of this.pipeDig.values()) if (this.LT() - e.rx <= K.DIG_TTL) for (const d of e.doors) if (d.id === r) return true; return false; },
    // C++: mesh_island.inc:Seat::subWatch
    // Who asks for a new joining connection when nobody saw the old one go. Every seat notes when its room fold last listed
    // each far door. A door that left the fold and is not back after the wait is lost. The seat on its room's home cell then
    // asks once, whatever the number of doors lost at that beat, and forgets them; the other seats keep their note, so
    // whoever holds the home cell next still asks.
    subWatch() {
      const R = this.dRoot(); if (R.at < 0 || (!R.doors.length && !this.doorAt.size)) return;
      for (const e of R.doors) { if (this.doorAt.size >= 64 && !this.doorAt.has(e.id)) continue; this.doorAt.set(e.id, this.TICK | 0); if (e.f & 1) this.doorWalk.add(e.id); else this.doorWalk.delete(e.id); }
      if (this.state !== 3 || !this.hasCoord) return;
      if (ckey(this.coord) !== 0) { if (this.sr <= 0 || this.coord.pc !== 0) return; for (const [ek, ev] of this.occ) if (Math.floor(ek / 65536) === 0 && ev >= 0 && ev !== this.id) return; }   // SUB.13 (SUB.3 b): a Section-1 seat of r > 0 whose own view holds no other Section-1 seat stands for the home cell: nobody else will ever hold it and ask (the mate that held it walked through the pipe while this seat was frozen past the lease)
      const lost = []; for (const [d, at] of this.doorAt) if (this.TICK - at > K.L10_NEW_WAIT) lost.push(d); if (!lost.length) return;
      let ask = false; for (const d of lost) { this.doorAt.delete(d); if (this.doorWalk.delete(d)) { this.trace('SUB.10-DOOR-WALKED', this.id, this.coord, 'door=%d', d); continue; }   /* SUB.10.4: its last word was that it walks: its people are joiners of another door, nothing is cut off and no server is asked */ this.trace('SUB.3-LOST', this.id, this.coord, 'door=%d', d); ask = true; }
      if (ask) this.f.fabricSubRepipe(this.id);
    },
    // C++: mesh_island.inc:Seat::subWalk
    // SUB.10 THE WALK (0.9.27; docs/turn-0926.md 3a). My room fold says my subroom walks to door p (Dig.go: the word of the link's end on
    // my side, fresh while its page says it). I pass the word on with one state beat, then I leave my cell with the ordinary goodbye and
    // enter door p as any joiner does (SUB.2-GO: its greeters, an ordinary join). A seat that ends a path of the link stays until the
    // others have gone (fabricSubWalk reads my page's own paths and my room fold's count): the pipe carries the meeting to every seat
    // still here. The number I walked out of is never taken back (SUB.1 b).
    subWalk() {
      const R = this.dRoot(); const p = R.at >= 0 ? R.go : -1;
      if (p < 0 || p === this.sr || this.state !== 3 || !this.hasCoord) { this.goAt = -1; return; }
      if (this.goAt < 0) { this.goAt = this.TICK | 0; return; }
      if (dig.digSeats((this.coord.pc !== 0 && this.coord.i === 0) ? this.rowDig : this.myDig) > 1) return;   // SUB.10.4 the seats I carry first: the fold I publish upward still counts somebody besides me (a deep row's head carries its row); they hear the word and the meeting through me until they have walked
      if (this.f.fabricSubGo(this.id) >= 0) {   // the end that says the word stays until the far end has SAID it heard that this door walks (its fold over the pipe carries the mark), and then the time a fold word needs to reach that door's home seat (SUB.3's own clock)
        let heard = false; for (const e of this.pipeDig.values()) for (const d of e.doors) if (d.id === p && (d.f & 8)) heard = true;
        if (!heard) { this.goAt = this.TICK | 0; return; }
        if (this.TICK - this.goAt < K.L10_NEW_WAIT) return;
      }
      if (!this.f.fabricSubWalk(this.id, dig.digSeats(R), p)) return;
      this.trace('SUB.10-WALK', this.id, this.coord, 'from=%d to=%d n=%d', this.sr, p, dig.digSeats(R));
      this.subLeave(p, 'sub-walk');
    },
    // C++: mesh_island.inc:Seat::subLeave
    // A SEAT LEAVES ITS SUBROOM FOR ANOTHER DOOR (SUB.10.4, SUB.10.7, SUB.10.8: one way out). Seated, I leave my cell with the ordinary
    // goodbye; then I am a joiner of door p: its greeters, an ordinary join, every admission rule of a join. The number I leave is
    // never taken back (SUB.10.5), and the far doors I noted were doors of the room I leave: not mine to miss.
    subLeave(p, why) {
      this.walkedFrom = this.sr; this.goAt = -1; this.doorAt.clear(); this.doorWalk.clear(); if (this.state === 3) this.requeue(why); this.subGo(p);
    },
    // C++: mesh_island.inc:Seat::subGone
    // SUB.10.8 A SUBROOM NOBODY HOLDS ANY MORE IS GONE. I sit in Section 1 of subroom r, the relay answered my own registration
    // that door r is empty (SUB.2-DOOR-EMPTY), and the service answered my ask for a fresh grant that it holds no subroom r: no
    // connection's credential kept its record alive, so nothing can mint door r again and nobody will ever connect to it. Both
    // answers are first-hand and both are needed. I am a joiner of the meeting: door 0, as any joiner (subLeave). My mates learn
    // it the same way: a seat of r that sits in Section 1, now or when the room heals it there after my goodbye, knocks, hears the
    // same two answers and follows; a seat that is between cells when it knocks is SUB.10.7's.
    subGone(r) {
      if (r <= 0 || r !== this.sr || this.state !== 3 || !this.hasCoord || this.coord.pc !== 0) return;
      this.trace('SUB.10.8-GONE', this.id, this.coord, 'sr=%d', this.sr);
      this.subLeave(0, 'sub-gone');
    },
    // C++: mesh_island.inc:Seat::cutAge
    // TURN.5.3.7 The clock of a cut is mine, from my seat: a report handed to me as I sat is no report I missed. Every read of the root
    // report's age counts from the later of its arrival and my seat.
    cutAge(rx) { return this.LT() - Math.max(rx, this.cutSatAt); },
    // C++: mesh_island.inc:Seat::cutOff
    // TURN.5.3 A CUT IS NOT A CRASH: THE HALF WITHOUT THE ROOT ENTERS AGAIN. A seat of door 0 that the room reaches no more (no report
    // from the root for DIG_TTL) dials the seat it hangs from through the door. Answered and no path: the room lives across a cut and
    // this seat is outside it: it leaves with the goodbye by the door and enters as any joiner. No answer is a crash or a freeze.
    cutOff() {
      if (this.state !== 3 || !this.hasCoord || this.moving || !this.f.fabricTurnOn()) return false;   // only in a meeting with TURN. TURN.5.3.8: at every door (a subroom r > 0 is a room whose root is its /0.0; its leaver enters at its door and, reaching nobody there, at door 0 by SUB.2.7)
      if (this.coord.pc === 0) {
        if (ckey(this.coord) === 0) return false;   // the root's holder: the room is where I am
        const it = this.s1tab.get(0); let h = -1, rx = -1;   // the root I last heard (its report leaves my table at DIG_TTL: the dial goes out FHOP_RELAY_ASK before that)
        if (it !== undefined && it.at >= 0 && it.by >= 0) { if (it.by === this.id) return false; h = it.by; rx = it.rx; }
        else if (this.cutBy >= 0 && this.cutBy !== this.id && this.occGet(0) < 0 && this.LT() - this.cutRx <= K.DIG_TTL) { h = this.cutBy; rx = this.cutRx; }   // TURN.5.3.1: ...or my own death verdict took it sooner (silence is a crash or a cut: the same dial tells them apart, on the same clock)
        else return false;
        // TURN.5.5 A SEAT NONE OF WHOSE PCS CARRIES WAITS FOR NO REPORT. The age of the root report is "no chain of links reaches me": a seat whose
        // own pcs all read closed or disconnected has no link for a chain to end on, so the report clock has nothing left to say. Its re-dial of the
        // seat it hangs from went out as its pcs went down: one dial verdict (FHOP_RELAY_ASK) later that verdict is the cut, or a path.
        if (this.f.fabricBare(this.id)) { if (this.cutBareAt < 0) this.cutBareAt = this.TICK | 0; } else this.cutBareAt = -1;
        const bare = this.cutBareAt >= 0 && this.TICK - this.cutBareAt >= K.FHOP_RELAY_ASK && this.TICK - this.cutSatAt >= K.FHOP_RELAY_ASK;
        if (!bare && this.cutAge(rx) <= K.DIG_TTL - K.FHOP_RELAY_ASK) return false;   // TURN.5.3.7: aged on my own clock from my seat
        if (this.f.fabricCutProbe(this.id, h) !== 2) return false;
        this.cutSaw = h; if (bare) this.trace('TURN.5.5-BARE', this.id, this.coord, 'root=%d bare=%d', h, (this.TICK | 0) - this.cutBareAt);
        this.trace('TURN.5.3-CUT', this.id, this.coord, 'root=%d age=%lld', h, this.cutAge(rx)); return true;
      }
      if (this.rootDig.at < 0 || this.cutAge(this.rootDig.rx) <= K.DIG_TTL) return false;
      if (this.greetersAt < 0 || this.TICK - this.greetersAt > K.DIG_TTL) { if (this.TICK - this.l13KnockAt >= K.DIG_TTL) { this.l13KnockAt = this.TICK | 0; this.emitRelay(this.genKey, false); } return false; }   // one knock while its list is good
      let across = 0; for (const g of this.lastGreeters) { if (g < 0 || g === this.id) continue; const v = this.f.fabricCutProbe(this.id, g); if (v === 1) return false; if (v === 2) across++; }
      if (!across) return false;
      this.trace('TURN.5.3-CUT', this.id, this.coord, 'listed=%zu across=%d', this.lastGreeters.length, across); return true;
    },
    // C++: mesh_island.inc:Seat::cutFollow
    // TURN.5.3 THE WORD. The goodbye of a seat that leaves by TURN.5.3 says so (LEAVE tag 53). A deeper seat whose owner or row head said
    // it follows at once; a Section-1 seat follows when the root is late for it as well (a seat the root still reaches stays).
    cutFollow(x, ck) {
      if (this.state !== 3 || !this.hasCoord || this.moving || this.sr !== 0 || x < 0 || x === this.id) return false;
      const c = unckey(ck);
      if (this.coord.pc === 0) {
        if (ckey(this.coord) === 0 || c.pc !== 0) return false;
        const it = this.s1tab.get(0); if (it !== undefined && it.at >= 0 && this.cutAge(it.rx) <= K.DIG_TTL - 2 * K.FHOP_RELAY_ASK) return false;
        this.trace('TURN.5.3-FOLLOW', this.id, this.coord, 'from=%d', x); return true;
      }
      const o = this.ownerCoord(); const mine = (o && ckey(o) === ck) || (this.coord.i !== 0 && c.pc === this.coord.pc && c.r === this.coord.r && c.i === 0) || (this.u2Hot && (x === this.u2Id || x === this.u3Id)) || (this.coord.i === 0 && this.e1Dn && c.pc === this.coord.pc && c.r === this.coord.r && c.i !== 0);   // TURN.5.3.2: while my row's way up is E2 the room reaches the row's source through the backup owner, and me, its head, through the source (L2.4.1)
      if (!mine) return false;
      this.trace('TURN.5.3-FOLLOW', this.id, this.coord, 'from=%d', x); return true;
    },
    // C++: mesh_island.inc:Seat::cutLeave
    // TURN.5.3 THE LEAVE. The seats of my half leave in the same beat and the door lists them for a moment more: until I sit again the
    // door's list is read without them (the Section-1 seats whose reports are on time in my table, and the seat whose word I follow).
    cutLeave(said) {
      this.cutHalf.clear(); if (said >= 0) this.cutHalf.add(said);
      const bare = this.cutBareAt >= 0 && said < 0;   /* TURN.5.5: no pc of mine carried: nobody reached me, so I have no half (a report on time in my table is older than my pcs going down) */
      if (this.coord.pc === 0 && !bare) for (const d of this.s1tab.values()) { if (d.at >= 0 && d.by >= 0 && d.by !== this.id && this.LT() - d.rx <= K.DIG_TTL - 2 * K.FHOP_RELAY_ASK) this.cutHalf.add(d.by); }
      this.f.fabricDropHalf(this.id); this.leftCk = ckey(this.coord); this.leftAt = this.TICK; this.leftTo = -1; this.cutLeftAt = this.TICK | 0; this.cutBareAt = -1; if (said >= 0) this.cutSaw = -1; this.subEarly = false; this.j12At = -1; this.requeue('TURN.5.3-cut');   /* TURN.5.6: this entry is a cut leaver-s: its ask may open on its own verdicts */   // (the goodbye goes by the door, D6c.4)
      if (this.line >= 0) { this.trace('LINEAGE', this.id, null, 'from=%d to=-1 why=cut', this.line); this.line = -1; this.mergeTick = -1; }   // TURN.5.3.3: I left that room: no frame of mine is its door moving (SUB.1 b), and none of its seats' frames moves mine
    },
    // C++: mesh_island.inc:Seat::pipeBeat
    pipeBeat() {
      if (this.state !== 3 || !this.hasCoord || this.coord.pc !== 0) return;
      for (const p of this.f.fabricPipePeers(this.id)) { const m = newMsg('PIPE'); m.id = this.id; m.coord = { pc: this.coord.pc, r: this.coord.r, i: this.coord.i }; m.dgUp = this.wireDig(this.pipeOut(p)); m.sr = this.sr; this.f.fabricCallFrame(this.id, p, m); }
    },
    // C++: mesh_island.inc:Seat::onPipe
    // The receiver: a Section-1 seat that holds a joining connection to the sender (its own connection table says so).
    onPipe(m) {
      if (this.state !== 3 || !this.hasCoord || this.coord.pc !== 0 || m.id < 0 || m.id !== m.from) return;
      { const pp = this.f.fabricPipePeers(this.id); if (pp.indexOf(m.id) < 0) { this.trace('SUB.4-NOPEER', this.id, this.coord, 'from=%d', m.id); return; } }
      if (m.sr === this.sr) { if (this.pipeDig.delete(m.id)) { this.trace('SUB.4-SAMEDOOR', this.id, this.coord, 'peer=%d door=%d', m.id, this.sr); this.l10Mark(); } return; }   // SUB.4.1: a fold over a pipe from a seat of my own door is my room's own fold coming back (a standby that became the pipe after its far end walked in): it is no far room
      const u = dig.cloneDig(m.dgUp); this.rxDig(u); if (u.at < 0) return;
      u.doors = u.doors.filter((e) => !(e.id === this.sr || e.k < 0));   // my own door is never far (an echo)
      for (const e of u.doors) e.f = ((e.f & 1) | (e.id === m.sr ? ((e.f & 8) | 16) : 0)) & 255;   // SUB.10.4 HEARD: the sender's own door is marked (16), and only its entry may say "I heard your door walks" (8)
      u.ppl = u.ppl.filter((e) => !(e.k < 0 || e.k === this.sr)); dig.pplTrim(u.ppl, u.doors, 0);   // SUB.11: far names only, each under a door the fold counts, no more than it counts
      if (dig.doorsK(u.doors, m.sr) === 1) { let f = 0; for (const e of u.ppl) if (e.k === m.sr && e.id === m.id) f = e.f; u.ppl = u.ppl.filter((e) => e.k !== m.sr); u.ppl.push({ id: m.id, k: m.sr, f }); dig.pplTrim(u.ppl, u.doors, 0); }   // SUB.13.11 D3: the sender's door counts one: that one is my pipe peer itself (my own pc table says so), named first-hand whatever its fold says
      u.go = -1; u.n = 0; u.leased = 0; u.held = 0; u.refuse = 0; u.part = 0; u.freeC = 0; u.dmin = 99; u.rows = []; u.votes = []; u.kick = []; u.kabs = 0; u.kl = []; u.kOwn = msg.newKStmt();   // far form, whatever arrived: nothing of another room is a seat of mine
      const was = this.pipeDig.get(m.id); this.l10Dirty(was !== undefined ? was : null, u); if (was === undefined) { this.trace('SUB.4-PIPE', this.id, this.coord, 'peer=%d far=%d', m.id, dig.digFar(u)); this.l10Mark(); }
      this.pipeDig.set(m.id, u); if (this.pipeBase.at < 0) this.pipeBase = dig.cloneDig(this.myDig);
    },

    // C++: mesh_island.inc:Seat::islandFound
    // C++: mesh_island.inc:Seat::sub136Home   (SUB.13.6, the knocker's half: a referral is kept, no answer; the refusal holds me as SUB.2.5)
    sub136Home(m) {
      if (m.tag === 13) { if (m.hold <= 0 || this.f.fabricSeatNumber(this.id) > 0 || this.f.fabricPcRelayed(this.id, m.from)) return; this.ref13 = m.from;   /* a TURN seat that knocks again re-enters under its own number (SUB.13.7) */ this.ref13R = m.hold; this.trace('SUB.13.6-REFERRED', this.id, null, 'by=%d r=%d', m.from, m.hold); if (this.islandAskAt < 0) this.sub136Next(); return; }   /* SUB.13.6.1: at a plain door the referral sends me on to one more greeter at once */
      if (m.from !== this.ref13) return;
      this.ref13 = -1; this.ref13R = -1; this.dvHeld = true; this.trace('SUB.2.5-HOLD', this.id, null, 'asked=%zu', this.lastGreeters.length); this.joinStart = -1; this.l16Backoff('sub-held', K.TURN_RETRY * K.TURN_RETRY_MAX_X);
    },
    // C++: mesh_island.inc:Seat::sub136Next   (SUB.13.6.1: every greeter my door lists is a listed dial: one more I have not asked in this entry, now)
    sub136Next() {
      if (!(this.state === 0 || this.state === 1) || this.sr !== 0 || this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL) return false;
      const pool = []; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && g !== this.ref13 && !this.entAsk.has(g)) pool.push(g);
      if (pool.length === 0) return false;
      const g = pool[Math.floor(this.rng() * pool.length)]; this.trace('SUB.13.6.1-NEXT', this.id, null, 'to=%d ref=%d', g, this.ref13);
      this.entNote(g); if (this.f.fabricDoors()) this.l16Ask.push(g); const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(g, w); return true;
    },
    // C++: mesh_island.inc:Seat::sayAlone   (SUB.13.6: "you alone" over my pc to the TURN seat; the round ends)
    sayAlone() { const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; w.tag = 13; w.hold = this.ref13R; this.trace('SUB.13.6-ALONE', this.id, null, 'to=%d r=%d', this.ref13, this.ref13R); this.emit(this.ref13, w); this.l16Backoff('sub-ask'); },
    islandFound() {
      { const v = new Set(); for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricDoorVerdict(this.id, g)) v.add(g);   // L8.54.14: the greeters this founding (or held round) read a dial verdict on are asked again from here
        if (this.l8471()) { for (const g of this.lastGreeters) if (g >= 0 && g !== this.id) v.add(g); }   // (6): founding while my own kind reads blocked: my kind is the verdict on every listed greeter
        if (v.size) { if (this.dvSince < 0 || this.TICK - this.dvSince > K.RELAY_TTL) { this.dvSet = v; this.dvGap = 0; this.dvAt = this.TICK + K.REDIAL_GAP; this.dvBlk = false; this.dvKind = false; } else for (const g of v) this.dvSet.add(g); this.dvSince = this.TICK; if (this.l8471()) this.dvBlk = true; } }
      if (this.ref13 >= 0) {   // SUB.13.6: every other listed dial failed: a TURN seat referred me: "you alone" over my own pc to it; no new number is asked
        if (this.f.fabricLinkOpen(this.id, this.ref13)) { this.sayAlone(); return; }
        this.trace('SUB.13.6-LOST', this.id, null, 'to=%d', this.ref13); this.ref13 = -1; this.ref13R = -1; this.l16Backoff('sub13-ref'); return; }   // (my pc to it closed: one more round, never a new number)
      if (this.sr !== 0) { this.trace('SUB.2.7-DOOR0', this.id, null, 'from=%d asked=%zu', this.sr, this.lastGreeters.length); this.subLeave(0, 'SUB.2.7'); return; }   // SUB.2.7 NOBODY FOUNDS BEHIND A SUBROOM DOOR: door r > 0 is a grant with a pipe; a joiner that reaches no room behind it enters door 0 as any joiner (SUB.10.8's way out), where SUB.2 finds it a door it reaches, or a new number and a pipe
      { const a = this.f.fabricSubAsk(this.id); if (a) { if (a === 1) { this.trace('SUB.2-WAIT', this.id, null, 'asked=%zu', this.lastGreeters.length); this.l16Backoff('sub-ask'); } else { this.dvHeld = true; this.trace('SUB.2.5-HOLD', this.id, null, 'asked=%zu', this.lastGreeters.length); this.joinStart = -1; this.l16Backoff('sub-held', a === 3 ? K.TURN_RETRY : K.TURN_RETRY * K.TURN_RETRY_MAX_X); } return; } }   /* 3: a door of the room said "wait" itself (a waiting room, a plan check, a full door): the cap is tag 4's */   // a joiner about to found on silence asks for the list of rooms first, and keeps knocking while the ask is open. SUB.2.5: refused, or inside the refused wait (2): the door lists a room, so I found nothing and keep my rounds at the door on the held pace (a round dials every listed greeter: its cap is TURN.10's longest wait; held is never R6's stranded: the strand clock starts over). 0: the meeting has no TURN service, or I sat in this meeting and the service refused (a room that runs never waits at a door)
      this.trace('ISLAND', this.id, null, 'asked=%zu since=%d rounds=%d reach=%d', this.lastGreeters.length, this.islandAskAt, this.islandAskN + 1, typeof this.f.fabricReachSeated === 'function' ? this.f.fabricReachSeated(this.id) : -1);   // reach: the oracle's count (netmatrix bar), -1 without groups
      this.l850Seated = false; this.ehAt = -1; this.ehAskAt = -1; this.ehFrom.clear(); this.foundKnock = true; this.found475 = this.l8475();
      if (this.dvSet.size && this.dvAt < this.TICK) { this.dvGap = 0; this.dvAt = this.TICK + K.REDIAL_GAP; }   // L8.54.14: a held seeker that founds after all: its first re-ask REDIAL_GAP from the founding
      this.islandAskAt = -1; this.islandAskN = 0; this.subEarly = false; this.j12At = -1; this.kdAt = -1; this.islandLast = false; this.genKey = this.w.lv.URL_KEY ? this.w.lv.URL_KEY : this.genKey ? this.genKey : this.myKey; /* L8.1.4: a founder that holds the meeting's key (it sat in this meeting) founds under it, as a page with the link key does */ /* a founder with no link key mints its own (C++: islandFound) */ const e = []; this.lineAt = this.TICK; /* L8.52.3: before take(): my registration at the door carries my epoch */ this.take({ pc: 0, r: 0, i: 0 }, -1, e); this.islandFounder = true; this.lineAdopt(this.id, this.TICK, 'found'); this.lineFork = true;
    },

    // C++: mesh_island.inc:Seat::l3117Stray
    // L3.11.7: the door refused my registration and lists a greeter my view does not hold. 0: none; 1: I stay; 2: yielded.
    l3117Stray(list) {
      if (!this.f.fabricDoors() || this.state !== 3 || !this.hasCoord || this.coord.pc !== 0) return 0;   // C++: fabricDoors() (the seat-side query)
      let n = 0, via = -1;
      for (const g of list) { if (g < 0 || g === this.id) continue; let held = false; for (const v of this.occ.values()) if (v === g) { held = true; break; } if (!held) n++;
        if (via < 0) { const h = this.l22Cell.get(g); if (this.f.fabricLinkCarries(this.id, g) || this.f.fhopFriendFor(this.id, g) || (h !== undefined && this.TICK - h[1] <= 60)) via = g; } }   // a path: any LISTED greeter (C++: l3117Stray)
      if (n === 0) return 0;
      if (via < 0 || this.moving) { this.trace('L3.11.7-STAY', this.id, this.coord, 'strangers=%d', n); return 1; }
      this.trace('L3.11.7-STRAY', this.id, this.coord, 'via=%d strangers=%d', via, n);
      this.c7Yield(this.ringName(), 'L3.11.7-stray'); this.c7Old.clear(); this.l851Up = -1; return 2;
    },

    // C++: mesh_island.inc:Seat::keyAsk
    // L3.11.6: the door refused my registration and named its greeters: ask the lowest one seated in my home section for the door's key.
    keyAsk(list) {
      if (this.state !== 3 || !this.hasCoord || this.coord.pc !== 0 || this.TICK - this.rosterAskAt <= 40) return;
      let to = -1;
      for (const g of list) { if (g < 0 || g === this.id || (to >= 0 && g >= to)) continue; for (const [k, v] of this.occ) if (ckPc(k) === 0 && v === g) { to = g; break; } }
      if (to < 0) return;
      this.rosterAskAt = this.TICK; this.trace('L3.11.6-KEYASK', this.id, this.coord, 'to=%d', to); const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = 60; this.emit(to, w);
    },

    // C++: mesh_island.inc:Seat::islandFork
    islandFork(list) {
      if (this.forkAt >= 0 || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.TICK - this.seatedAt <= 80 || this.TICK - this.greetersAt > K.RELAY_TTL) return;
      const known = new Set(); for (const [, v] of this.occ) if (v >= 0) known.add(v);
      for (const g of list) if (g >= 0 && g !== this.id && !known.has(g)) { this.forkAt = this.TICK; this.trace('FORK', this.id, this.coord, 'stranger=%d', g); return; }
    },

    // C++: mesh_island.inc:Seat::earNote
    // L8.48: silence is the mate's fault only while this seat's own ear is open.
    earNote(m) { if (m.from !== this.id) this.earAt = this.TICK; },
    earWake() {
      this.deafFloor = this.TICK;
      for (const k of this.noneSince.keys()) this.noneSince.set(k, this.TICK);
      this.rmAskFirst.clear(); this.rmAskT.clear(); this.rmPend.clear();
    },
    earGap() {
      if (this.earAt >= 0 && this.earTick >= 0 && this.TICK - this.earTick > K.L30_SILENT) this.earWake();   // a gap longer than the silence window did not observe it
      this.earTick = this.TICK;
    },
    earShut() {
      if (this.earAt < 0) return false;   // nothing folded yet: the join path, not a shut ear
      if (this.deafFloor >= 0 && this.earAt < this.deafFloor) return true;   // thawed, and no frame has folded since
      return this.TICK - this.earAt > K.L30_SILENT;
    },

    // C++: mesh_island.inc:Seat::islandForkLive
    islandForkLive() {
      if (this.forkAt >= 0 || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.TICK - this.seatedAt <= 80) return;
      if (this.l30 && this.TICK - this.l30At <= K.L30_SILENT + 1) return;   // L8.7: a seat just in small mode: L30.5 has the first word on a silent mate (a fork here turned small mode off and a young room waited 110 s on a dark head)
      if (this.earShut()) return;   // L8.48: a shut ear cannot call a mate silent
      const stale = this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL || this.lastGreeters.length === 0;   // E3.A: a settled room holds no fresh list; the silence below asks the door for one
      const ol = ownedLinks(this.coord), n = ol.length;
      for (let q = 0; q < n; q++) {
        if (ol[q].pc !== 0) continue; const k = ckey(ol[q]); const x = this.occGet(k); if (x < 0 || x === this.id) continue;
        let listed = false; if (!stale) for (const g of this.lastGreeters) if (g === x) { listed = true; break; } if (!stale && !listed) continue;
        const lb = this.liveBy.get(k); if (lb === undefined || lb !== x) continue;
        if (this.f.fabricLinkCarries(this.id, x)) continue;   // L8.48: a link that still carries is not silence. A half-open cut does not carry
        { const fh = this.fhdIn.get(k); if (fh !== undefined && fh[0] === x && fh[1] >= this.seatedAt && this.TICK - fh[1] < K.NOTMINE_WAIT) continue; }   // L8.7.1: a row-mate heard x first-hand at this cell inside the window: in my room, carried by a friend (C++: mesh_island.inc islandForkLive)
        const it = this.live.get(k); if (it === undefined || it < this.seatedAt) continue;
        let since = it; if (this.deafFloor >= 0 && this.deafFloor > since) since = this.deafFloor;
        if (this.TICK - since < K.NOTMINE_WAIT) continue;
        if (stale) { if (this.TICK - this.e3AskAt >= K.NOTMINE_WAIT && (!this.e3Work || this.s1CheckAt > this.TICK)) { this.e3Work = true; if (this.s1CheckAt > this.TICK) this.s1CheckAt = this.TICK; this.trace('E3-SILENT', this.id, this.coord, 'mate=%d', x); } return; }   // E3.A: the audit now, and L8.7 reads its list
        this.forkAt = this.TICK; this.forkSilent = true; this.trace('FORK', this.id, this.coord, 'silent=%d age=%d', x, this.TICK - since); return;
      }
    },

    // C++: mesh_island.inc:Seat::islandNotMine
    islandNotMine() {
      if (!this.hasCoord || this.state !== 3) { if (this.noneSince.size) this.noneSince.clear(); this.doorCarry = false; return; }
      const isl = roomTerm(this, 1);
      if (!isl) { if (this.noneSince.size) this.noneSince.clear(); this.doorCarry = false; if (this.coord.pc !== 0) return; }   // L3.2.1: the echo read below is every Section-1 seat's, island or not
      const ol = isl ? ownedLinks(this.coord) : [], n = ol.length; const cur = new Set(); let dc = false;
      for (let q = 0; q < n; q++) {
        const k = ckey(ol[q]); const x = this.occGet(k); if (x < 0 || x === this.id) continue; cur.add(x);
        { const ls = this.f.fabricLinkState(this.id, x); if (this.coord.pc !== 0 && (ls === LS_NONE || ls === LS_CLOSED) && this.f.fabricDialFails(this.id, x) > 0) dc = true; }   // L33.14: a mate I name, heard through friends, whose pc my dials never opened
        if (this.earShut()) { this.noneSince.delete(x); continue; }   // L8.48: a shut ear does not start the drop clock
        { const ls = this.f.fabricLinkState(this.id, x); if ((ls !== LS_NONE && ls !== LS_CLOSED) || (this.live.has(k) && this.TICK - this.live.get(k) <= K.CHAN_UP)) { this.noneSince.delete(x); continue; } }
        const it = this.noneSince.get(x); if (it === undefined) { this.noneSince.set(x, this.TICK); continue; }
        if (this.deafFloor >= 0 && it < this.deafFloor) { this.noneSince.set(x, this.TICK); continue; }   // L8.48: a none-stamp from before the ear reopened is not this window
        if (this.TICK - it < K.NOTMINE_WAIT) continue;
        this.trace('NOT-MINE', this.id, ol[q], 'peer=%d none=%d', x, this.TICK - it);
        if (this.coord.pc !== 0 && this.coord.i === 0 && ol[q].pc === this.coord.pc && ol[q].r === this.coord.r && ol[q].i !== 0 && this.f.fabricLinkState(this.id, x) === LS_NONE && this.f.fabricDialFails(this.id, x) > 0) { this.l20Out.set(k, [x, this.TICK]); if (this.l20Out.size > C) eraseFirst(this.l20Out); }
        this.noneSince.delete(x); this.occDrop(k, 'not-my-link'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.childOf.delete(k); this.l13SplitCell.delete(k); this.noChan.add(x);   // L8.60: the cell's heir word and split mark go with its occupant, as at every other drop
      }
      if (isl) {
        this.doorCarry = dc;   // L33.14 (read by socketed(): the door socket stays while such a mate is named)
        for (const key of this.noneSince.keys()) { if (!cur.has(key)) this.noneSince.delete(key); }
        if (this.noneSince.size > 4 * MAXLINKS) this.noneSince.clear();
      }
      if (this.earShut()) return;   // L8.48: a second-hand echo is not silence while my own ear is shut
      if ((this.TICK % 8) !== 0) return;
      const gone = [];
      for (const [k, v] of this.occ) {
        if (ckPc(k) !== 0 || v < 0 || v === this.id || k === ckey(this.coord)) continue;
        if (this.ownedLinkCell(k)) { if (this.coord.pc !== 0 || this.TICK - this.seatedAt <= K.NOTMINE_WAIT || this.softSitting(k) || this.sitting.has(k)) continue; const lost = this.f.fabricLinkState(this.id, v) !== LS_OPEN && this.f.fabricDialFails(this.id, v) >= 1 && !this.f.fhopFriendFor(this.id, v) && !this.f.fabricPcRelayed(this.id, v); /* L8.60: ...and no friend of mine reaches it and no TURN link joins us */ if (!lost) { if (this.translost.has(k)) continue; const lv = this.live.get(k); if (lv !== undefined && lv >= this.seatedAt) continue; } }   // L3.2.1: a Section-1 name on my own link that I have dialled NOTMINE_WAIT and never heard since I sat is held second-hand too: with no owner's report it is nobody
        const sn = this.s1seen.get(k); if (sn !== undefined && this.TICK - sn <= K.NOTMINE_ECHO) continue;
        if (this.live.has(k) && this.TICK - this.live.get(k) <= K.NOTMINE_ECHO) continue;
        const b = this.born.get(k); if (b !== undefined && this.LT() - b <= K.NOTMINE_ECHO) continue;
        gone.push(k);
      }
      for (const k of gone) { const c = unckey(k); this.trace('NOT-MINE', this.id, c, 'peer=%d echo', this.occGet(k)); this.occDrop(k, 'not-my-link'); this.live.delete(k); this.s1seen.delete(k); this.kidful.delete(k); this.childOf.delete(k); this.l13SplitCell.delete(k); this.tlForget(k); }
    },

    // C++: mesh_island.inc:Seat::islandHeirGone
    islandHeirGone(k, c) {
      if (!roomTerm(this, 1)) return false;
      if (this.occGet(ckey(down(c))) >= 0) { this.heirWait.delete(k); return false; }
      const it = this.heirWait.get(k); if (it === undefined) { this.heirWait.set(k, this.TICK); if (this.heirWait.size > 64) eraseFirst(this.heirWait); return false; }
      if (this.TICK - it < K.NOTMINE_WAIT) return false;
      const h = this.childOf.get(k); const heir = h === undefined ? -1 : h;
      this.trace('NOT-MINE', this.id, c, 'heir=%d waited=%d', heir, this.TICK - it);
      if (heir >= 0) { this.heirNotMine.add(heir); if (this.heirNotMine.size > 64) eraseFirst(this.heirNotMine); }
      this.childOf.delete(k); this.heirWait.delete(k); return true;
    },

    // C++: mesh_island.inc:Seat::l853Stays   [true: this HOME or chair names a ring that stays, so a mover takes it even from a seat that left with it]
    l853Stays(m) { return m.c7Min >= 0 && this.l851Up >= 0 && this.TICK - this.l851At < K.RELAY_TTL && this.ringOlder(m.c7Min, m.lineAt, this.l851Up, this.l851Ep); },

    // C++: mesh_island.inc:Seat::ringMin
    ringMin() {
      let mine = this.id; for (const [k, v] of this.occ) if (v >= 0 && ckPc(k) === 0 && v < mine) mine = v;
      return mine;
    },

    // C++: mesh_island.inc:Seat::l827Note
    l827Note() {
      if (!roomTerm(this, 1)) return;
      if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.TICK - this.seatedAt < K.L827_SETTLE) { this.l827Hist.length = 0; return; }
      const rm = this.ringMin(); if (this.l827Hist.length === 0 || this.l827Hist[this.l827Hist.length - 1][1] !== rm) this.l827Hist.push([this.TICK, rm]);
      while (this.l827Hist.length > 2 && this.TICK - this.l827Hist[1][0] > K.L827_HOLD + 1) this.l827Hist.shift();
    },

    // C++: mesh_island.inc:Seat::ringDeep
    // L8.27.1 A DEEP SEAT NAMES THE RING IT HANGS UNDER (0.9.27): the ring the seat above it (my row head; a head's owner) last named
    // to it on its own frame (L8.28's note, while fresh), so the name comes down the tree; until it has heard one it names none (-1).
    ringDeep() {
      const a = this.coord.i !== 0 ? this.occGet(ckey({ pc: this.coord.pc, r: this.coord.r, i: 0 })) : this.ownerId();
      if (a < 0 || a === this.id) return -1;
      return this.l828RingOf(a);
    },

    // C++: mesh_island.inc:Seat::ringName
    ringName() {
      if (roomTerm(this, 1) && this.hasCoord && this.state === 3 && this.coord.pc !== 0) return this.ringDeep();   // L8.27.1
      if (!roomTerm(this, 1) || this.l827Hist.length === 0 || this.TICK - this.l827Hist[0][0] < K.L827_HOLD) return this.ringMin();
      let v = this.l827Hist[0][1]; for (const p of this.l827Hist) { if (this.TICK - p[0] >= K.L827_HOLD) v = p[1]; else break; } return v;
    },

    // C++: mesh_island.inc:Seat::l828RingOf
    l828RingOf(x) {
      if (x === this.id) return (this.hasCoord && this.state === 3) ? this.ringName() : -1;
      const it = this.l828Ring.get(x); if (it === undefined || this.TICK - it[1] > 60) return -1; return it[0];
    },

    // C++: mesh_island.inc:Seat::l842Stranger
    l842Stranger(m) {
      if (m.from !== m.id || !this.linkIs(m, m.id) || m.line < 0 || this.line < 0 || m.line === this.line) return false;
      for (const [k, v] of this.occ) if (v === m.id && this.firstHandLive(k)) return false;
      return true;
    },

    // C++: mesh_island.inc:Seat::l845Held
    l845Held() { return this.hasCoord && this.state === 3 && this.TICK - this.seatedAt >= K.L827_SETTLE; },

    // C++: mesh_island.inc:Seat::l857Alone   (L8.5.7: alone in my part of the meeting, I join on the word of one settled member I hear directly)
    l857Alone(m) {
      if (m.from !== m.id || !this.linkIs(m, m.id) || !m.c7Held || m.line < 0 || this.line < 0 || m.line === this.line || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false;
      for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && v !== m.id && ckPc(k) === 0) return false;
      return true;
    },
    // C++: mesh_island.inc:Seat::l858Ring   (L8.5.8: with mates beside me I do not give up my seat alone to someone from another founding of the meeting)
    l858Ring(m) {
      if (!roomTerm(this, 1) || m.from !== m.id || m.line < 0 || this.line < 0 || m.line === this.line || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false;
      for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && v !== m.id && ckPc(k) === 0) return true;
      return false;
    },
    // C++: mesh_island.inc:Seat::ringAlone   (L8.5.2: my view holds no Section-1 seat but me)
    ringAlone() { if (!this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false; for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && ckPc(k) === 0) { const l = this.lineOf(v); if (l < 0 || this.line < 0 || l === this.line) return false; } return true; },   // a seat whose own frames stamp another founding is none of my ring, whichever cell my view put it in

    // C++: mesh_island.inc:Seat::l850Lone
    // L8.50.3: on the cell I founded (or the room's first page), and I have admitted nobody since
    l850Lone() { return this.line === this.id && !this.l850Seated && this.hasCoord && this.state === 3 && ckey(this.coord) === 0 && !this.moving; },

    // C++: mesh_island.inc:Seat::l850
    // L8.50: a founder of one and a room (.1 the room's seat, .2 the founder)
    l850(m) {
      if (!this.f.fabricDoors() || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false;
      if (m.from !== m.id || !this.linkIs(m, m.id) || m.line < 0 || this.line < 0 || m.line === this.line) return false;
      if (this.dvSince >= 0 && this.TICK - this.dvSince <= K.RELAY_TTL && this.dvSet.has(m.id) && !this.moving && this.lineAt >= this.dvSince && m.lineAt >= 0 && m.lineAt < this.lineAt) {   // L8.54.14: the greeter my founding's verdict named speaks over a pc, from a room older than mine: my entry's answer, late (L8.53.4's via); my ring follows my goodbye
        this.trace('L8.54.14-BACK', this.id, this.coord, 'via=%d line=%d', m.id, m.line); this.l853Via = m.id; this.dvSince = -1; this.dvSet.clear(); this.c7Yield(this.ringName(), 'L8.54.14-back'); this.c7Old.clear(); this.l851Up = -1; return true; }
      if (m.c7One) {   // L8.50.1
        if (this.l850Lone()) return false;   // two founders of one: T1
        if (m.line !== m.id && this.lineAt >= 0 && m.lineAt >= 0 && m.lineAt < this.lineAt) return false;   // L8.52.5 (mesh_ring.inc): "alone" said by a seat that did not found the lineage it stamps, an older one than mine, is no founder of one
        let mate = false; for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && v !== m.id && ckPc(k) === 0 && this.firstHandLive(k)) { mate = true; break; }
        if (!mate) return false;
        this.trace('L8.50-ROOM', this.id, this.coord, 'to=%d line=%d', m.id, m.line); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = this.id; h.c7Min = this.ringName(); h.c7Held = true; h.c7One = false; this.emit(m.id, h);   // one answer per HELLO received
        return true;
      }
      const lone = this.l850Lone(), left = !lone && this.ringAlone() && !this.moving && (this.line === this.id || !(this.lineAt >= 0 && m.lineAt >= 0 && this.lineAt < m.lineAt));   // L8.52.4 (mesh_ring.inc): the last seat of a room, alone on its ring, follows on the other room's one word exactly when that room stays (L8.50.1, L8.52.5): I founded my lineage, or mine is not the older
      if (m.c7Min < 0 || !(lone || left)) return false;   // L8.50.2
      this.trace(lone ? 'L8.50-LONE' : 'L8.52-LEFT', this.id, this.coord, 'via=%d ring=%d', m.id, m.c7Min);
      this.c7Yield(this.ringName(), 'L8.50-lone'); this.c7Old.clear(); this.l851Up = -1; return true;
    },

    // C++: mesh_island.inc:Seat::l51Rooms
    // L8.51: a contest between two rooms is the merge's (0: not one; 1: the claimant is of the other room; 2: the holder is)
    l51Rooms(claimant, holder) {
      if (this.line < 0 || claimant < 0 || holder < 0) return 0;
      const lc = this.lineOf(claimant), lh = this.lineOf(holder); if (lc < 0 || lh < 0 || lc === lh) return 0;
      const other = (lh === this.line && lc !== this.line) ? claimant : (lc === this.line && lh !== this.line) ? holder : -1; if (other < 0) return 0;
      if (this.hasCoord && this.state === 3 && this.l828RingOf(other) === this.ringName()) return 0;
      return other === claimant ? 1 : 2;
    },

    // C++: mesh_island.inc:Seat::l8510Bye   (L8.5.10: the one-merge gate does not hold a mate's goodbye toward an older founding)
    l8510Bye(m) {
      if (m.line < 0 || m.line !== this.line || this.lineAt < 0 || m.id < 0 || this.c7Old.has(m.id) || this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL) return false;
      for (let k = 0; k < this.lastGreeters.length && k < this.lastGreetersAt.length; k++) { const g = this.lastGreeters[k], at = this.lastGreetersAt[k]; if (g >= 0 && g !== this.id && g !== m.id && at >= 0 && at < this.lineAt) return true; }
      return false;
    },

    // C++: mesh_island.inc:Seat::l8511Drop   (L8.51.1: a yield from a seat whose own frames name another founding is not kept)
    l8511Drop(by) {
      if (this.line < 0 || by < 0) return false; const l = this.lineOf(by); if (l < 0 || l === this.line) return false;
      { let mate = false; for (const [k, x] of this.occ) if (x >= 0 && x !== this.id && ckPc(k) === 0 && this.firstHandLive(k) && this.lineOf(x) === this.line) { mate = true; break; } if (!mate) return false; }   // no Section-1 mate of my own lineage heard first-hand: no room stands behind my cell
      this.trace('L8.51.1-DROP', this.id, this.hasCoord ? this.coord : null, 'by=%d line=%d', by, l); return true;
    },

    // L8.53 THE DOOR DATES THE ROOMS (law text: gifos test/sim/mesh_island.inc, docs/healing-laws.md).
    // C++: mesh_island.inc:Seat::l853Dated   (L8.53.1: a greeter the door dates to another founding is a stranger at its first listing)
    l853Dated(x) {
      if (x < 0 || x === this.id || this.lineAt < 0 || this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL) return false;
      const at = this.epOf(x); if (at < 0) return false;
      if (at === this.lineAt) { const l = this.lineOf(x); if (l < 0 || l === this.line) return false; }   // L8.53.5: my own epoch is another room's only by the seat's own stamp
      for (const [k, v] of this.occ) if (v === x && this.firstHandLive(k)) return false;   // a seat I hear first-hand at its cell is of my ring, whatever it registered
      return true;
    },

    // C++: mesh_island.inc:Seat::l853Unheard   (L8.53.5: listed under my own epoch, and neither its frames nor my view say whose it is: a seat to ask, never one to judge)
    l853Unheard(x) {
      if (x < 0 || x === this.id || this.lineAt < 0 || this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL || this.epOf(x) !== this.lineAt || this.lineOf(x) >= 0) return false;
      for (const v of this.occ.values()) if (v === x) return false;
      return true;
    },

    // C++: mesh_island.inc:Seat::l853Greet   (L8.53.5: a second founding of my epoch is news for one listing's life after the founding)
    l853Greet(x) { return this.l853Dated(x) || (this.TICK - this.lineAt <= K.RELAY_TTL && this.l853Unheard(x)); },

    // C++: mesh_island.inc:Seat::l853Greeter
    l853Greeter(voucher, ep) {
      if (this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL) return -1;
      for (let k = 0; k < this.lastGreeters.length && k < this.lastGreetersAt.length; k++) { const g = this.lastGreeters[k]; if (g >= 0 && g !== this.id && g !== voucher && this.lastGreetersAt[k] === ep) return g; }
      return -1;
    },

    // C++: mesh_island.inc:Seat::l853Ask   (L8.53.2: the second voucher is asked through the first)
    l853Ask() {
      if (this.l853From < 0 || this.TICK - this.l853AskAt < K.ISLAND_WAIT) return this.l853From >= 0;
      let n = 0;
      for (let k = 0; k < this.lastGreeters.length && k < this.lastGreetersAt.length && n < C; k++) {
        const g = this.lastGreeters[k]; if (g < 0 || g === this.id || g === this.l853From || this.lastGreetersAt[k] !== this.l853Ep || !(this.l853Dated(g) || this.l853Unheard(g))) continue;
        { const lg = this.lineOf(g), lf = this.lineOf(this.l853From); if (lg >= 0 && lf >= 0 && lg !== lf) continue; }   // L8.53.5: of the voucher's age, not of its room: a third founding
        if (this.l849Pick === g) this.l849Pick = -1;   // this greeting rides a friend (the voucher), it is not the listing's dial
        this.trace('L8.53-ASK', this.id, this.coord, 'via=%d to=%d at=%d', this.l853From, g, this.l853Ep); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = this.id; this.emit(g, h); n++;
      }
      if (n) this.l853AskAt = this.TICK; return n > 0;
    },

    // C++: mesh_island.inc:Seat::l853Second   (L8.53.2 / L8.53.3: one voucher short: ask the second through the first, or the door first)
    l853Second(m, theirs, tAt) {
      if (m.from !== m.id || !this.linkIs(m, m.id) || this.lineAt < 0 || m.lineAt < 0 || tAt !== m.lineAt || m.lineAt > this.lineAt) return false;   // (equal epochs: the caller's ringOlder has ordered the two by name)
      this.l853From = m.id; this.l853Ring = theirs; this.l853Ep = m.lineAt; this.l853At = this.TICK;
      if (!this.l853Ask() && this.TICK - this.l853KnockAt >= K.E3_PERIOD) { this.l853KnockAt = this.TICK; this.trace('L8.53-KNOCK', this.id, this.coord, 'from=%d ring=%d at=%d', m.id, theirs, m.lineAt); this.emitRelay(this.genKey); }
      return false;
    },

    // C++: mesh_island.inc:Seat::l853Door
    l853Door() {
      if (this.l853From < 0) return;
      if (this.TICK - this.l853At > K.RELAY_TTL || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0 || this.lineAt < 0 || this.l853Ep > this.lineAt || this.l853Ring === this.ringName()) { this.l853From = -1; return; }
      if (!roomTerm(this, 1) || this.TICK - this.c7At < K.RELAY_TTL) return;
      this.l853Ask();
    },

    // C++: mesh_island.inc:Seat::l853Pick   (L8.53.4: the voucher is my way in)
    l853Pick(list) {
      if (this.l853Via < 0 || this.c7At < 0 || this.TICK - this.c7At > K.SIT_TTL || list.indexOf(this.l853Via) < 0) return -1;
      this.trace('L8.53-VIA', this.id, null, 'via=%d since=%d', this.l853Via, this.c7At); return this.l853Via;
    },

    // C++: mesh_island.inc:Seat::islandC7
    islandC7(m) {
      if (!roomTerm(this, 1) || !this.hasCoord || this.state !== 3 || this.coord.pc !== 0) return false;
      const fh = this.l842Stranger(m) || this.l857Alone(m);   // L8.5.7
      if (!fh) {
        const other = (m.from === m.id || (m.sig && this.l853Dated(m.id))) && m.line >= 0 && this.line >= 0 && m.line !== this.line;   // L8.53.2: or its signed greeting, carried, when the door dates it to another founding   // L8.42.1: its own greeting names another founding
        for (const [k, v] of this.occ) if (v === m.id && (!other || this.firstHandLive(k))) return false;   // a seat my view holds is of my ring, unless I hold it only second-hand and its own greeting names another founding
      }
      const ss = this.strangeSeen.get(m.id), xr = this.xrOk.get(m.id);
      if (!fh && !((ss !== undefined && ss >= 2) || (xr !== undefined && this.TICK - xr <= 2 * K.RELAY_TTL) || this.l853Dated(m.id))) return false;
      const mine = this.ringName(), theirs = m.c7Min; if (theirs < 0 || theirs === mine) return false;
      const gated = this.TICK - this.c7At < K.RELAY_TTL;
      let tAt = m.lineAt; { const ve = this.c7VouchEp.get(theirs); if (ve !== undefined && this.TICK - ve[1] <= K.RELAY_TTL) tAt = (tAt < 0 || ve[0] < 0) ? -1 : Math.max(tAt, ve[0]); }   // L8.52.1: of two vouchers' epochs for one name the YOUNGER counts
      if (this.ringOlder(theirs, tAt, mine, this.lineAt)) {
        { this.c7VouchEp.set(theirs, [tAt, this.TICK]); if (this.c7VouchEp.size > 16) eraseFirst(this.c7VouchEp); }
        if (!m.c7Held) { this.trace('L8.45-DROP', this.id, this.coord, 'from=%d theirs=%d', m.id, theirs); return false; }
        const v = ins(this.c7Vouch, theirs, () => new Map()); v.set(m.id, this.TICK);
        for (const [wk, wv] of v) { if (this.TICK - wv > K.RELAY_TTL) v.delete(wk); }
        let vGone = false; if (this.c7Vouch.size > 16) { vGone = (this.c7Vouch.keys().next().value === theirs); eraseFirst(this.c7Vouch); }
        if (gated) return false;
        if (vGone || (v.size < 2 && !m.c7One && !this.l857Alone(m))) { if (!vGone && v.size < 2) this.l853Second(m, theirs, tAt);   /* L8.53.2: one voucher short: ask the second through the first */ return false; }   // L8.5.2: a settled founder that holds nobody else IS its ring: its one vouch is the whole ring's word
        {
          this.l842Join.clear(); const ls = new Set();
          for (const wk of v.keys()) { this.l842Join.add(wk); const l = this.lineOf(wk); if (l >= 0 && l !== this.line) ls.add(l); }
          for (const x of this.occ.values()) { if (x < 0 || x === this.id) continue; const l = this.lineOf(x); if ((l >= 0 && ls.has(l)) || this.l828RingOf(x) === theirs) this.l842Join.add(x); }
        }
        this.trace('C7', this.id, this.coord, 'mine=%d theirs=%d', mine, theirs); if (this.l853From >= 0 && v.has(this.l853From)) { this.l853Via = this.l853From; this.l853From = -1; }   /* L8.53.4 */ this.c7TowardEp = tAt; this.c7Yield(mine, 'C7-merge', theirs); this.c7TowardEp = -1; this.l842Join.clear(); return true;
      }
      if (gated) return false;
      const t = this.c7Told.get(m.id);
      if (t === undefined || this.TICK - t >= 16) { this.c7Told.set(m.id, this.TICK); if (this.c7Told.size > 64) eraseFirst(this.c7Told); const h = newMsg('HELLO'); h.ck = ckey(this.coord); h.id = this.id; this.emit(m.id, h); }
      return true;
    },

    // C++: mesh_island.inc:Seat::l851Note   [L8.5.1: a seat that left its cell to a lower ring enters a ring that stays]
    l851Note(up, ep) {
      if (!roomTerm(this, 1) || up < 0) return;
      for (const [x, [name, at]] of this.l828Ring) if (name >= 0 && this.ringOlder(name + 1, this.lineAtOf(x), up, ep) && this.TICK - at <= K.RELAY_TTL) { up = name + 1; ep = this.lineAtOf(x); }   // L8.52: lower = older
      for (const [r, v] of this.c7Vouch) { if (r < 0) continue; let ve = -1; { const x = this.c7VouchEp.get(r); if (x !== undefined) ve = x[0]; } if (!this.ringOlder(r + 1, ve, up, ep)) continue; for (const at of v.values()) if (this.TICK - at <= K.RELAY_TTL) { up = r + 1; ep = ve; break; } }
      this.l851Up = up; this.l851Ep = ep; this.l851At = this.TICK; this.stayHeardAt = this.TICK;
    },

    // C++: mesh_island.inc:Seat::stayGone   [L8.5.11: the ring that stays has been silent to me for two rounds: it is gone for me]
    stayGone() { return this.stayHeardAt >= 0 && this.TICK - this.stayHeardAt >= K.ENT_ANS_HOLD; },
    // C++: mesh_island.inc:Seat::l851Moves   [true: this HOME or chair is from a ring that moves too]
    l851Moves(m) {
      if (!roomTerm(this, 1) || this.l851Up < 0 || this.TICK - this.l851At >= K.RELAY_TTL || m.c7Min < 0 || this.ringOlder(m.c7Min, m.lineAt, this.l851Up, this.l851Ep)) return false;
      if (this.stayGone()) { this.trace('L8.5.11-GONE', this.id, null, 'from=%d owner=%d ring=%d up=%d silent=%d', m.from, m.owner, m.c7Min, this.l851Up, this.TICK - this.stayHeardAt); return false; }
      this.trace('L8.5.1-REFUSE', this.id, null, 'from=%d owner=%d ring=%d up=%d', m.from, m.owner, m.c7Min, this.l851Up); return true;
    },

    // C++: mesh_island.inc:Seat::c7Follow
    c7Follow(m) {
      const occOk = this.occGet(m.ck) === m.id || (this.occGet(m.ck) < 0 && m.id === this.c7PlainId && m.ck === this.c7PlainCk && this.TICK - this.c7PlainAt <= 2);
      if (this.coord.pc === 0 || m.id < 0 || m.id === this.id || !occOk || !FREE.c7Goodbye(m)) return false;
      const u = up({ pc: this.coord.pc, r: this.coord.r, i: 0 }); const fromOwner = !!u && m.ck === ckey(u);
      const fromHead = this.coord.i !== 0 && m.ck === ckey({ pc: this.coord.pc, r: this.coord.r, i: 0 });
      if (!(fromOwner || fromHead) || !this.provenEv(m, m.id)) return false;
      this.trace('C7-FOLLOW', this.id, this.coord, 'by=%d theirs=%d', m.id, m.c7Min);
      this.c7Yield(m.c7Min, 'C7-subtree'); return true;
    },

    // C++: mesh_island.inc:Seat::c7Yield
    c7Yield(rmin, why = 'C7-merge', toward = -1) {
      if (!this.hasCoord || this.state !== 3) return;
      const ol = ownedLinks(this.coord), n = ol.length; const told = new Set();
      const b = newMsg('LEAVE'); b.ck = ckey(this.coord); b.id = this.id; b.c7 = true; b.c7Min = rmin;
      const tell = (x) => { if (x >= 0 && x !== this.id && !told.has(x)) { told.add(x); this.emit(x, msg.clone(b)); } };
      for (let q = 0; q < n; q++) tell(this.occGet(ckey(ol[q])));
      tell(this.occGet(ckey(down(this.coord))));
      tell(this.ownerId());
      if (roomTerm(this, 1)) for (const x of this.l842Join) tell(x);   // L8.5.6: the ring I join hears my goodbye too
      this.c7Old.clear(); for (const v of this.occ.values()) if (v >= 0 && v !== this.id && !this.l842Join.has(v)) this.c7Old.add(v); this.c7At = this.TICK;
      if (toward >= 0) this.l851Note(toward + 1, this.c7TowardEp); else this.l851Note(rmin, this.lineAt);   // L8.5.1
      if (roomTerm(this, 1)) this.l834Y = rmin;
      this.requeue(why); this.l834Y = -1;
    },

    // C++: mesh_island.inc:Seat::l16Wave
    l16Wave(k) {
      { // stable_partition: a greeter my end of the pc reads closed to goes last
        const head = this.l16List.slice(0, this.l16Next), tail = this.l16List.slice(this.l16Next);
        const a = [], z = []; for (const g of tail) (this.f.fabricLinkState(this.id, g) !== LS_CLOSED ? a : z).push(g);
        this.l16List.length = 0; this.l16List.push(...head, ...a, ...z);
      }
      let n = 0, fresh = false;
      while (n < k && this.l16Next < this.l16List.length) {
        const first = (this.l16Next === 0); const g = this.l16List[this.l16Next++];
        if (!this.l16Ask.includes(g)) { this.l16Ask.push(g); fresh = true; }
        const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = 60; if (first && !this.oldCell) w.l31 = 1; this.emit(g, w); this.l33NoSockAsk(g); this.l3115Knock(g); n++;
      }
      if (n > 0 && this.gateway < 0) this.gateway = this.l16List[0];
      this.l16WaveAt = this.TICK; if (fresh || this.l16FreshAt < 0) this.l16FreshAt = this.TICK;   // L16.14: the wave clock paces waves; the island's silence clock restarts only on a wave that asks a greeter not yet asked this round (C++: mesh_island.inc:l16Wave)
      this.state = 1; this.retryAt = this.TICK; if (this.islandAskAt < 0) this.islandAskAt = this.TICK;
    },

    // C++: mesh_island.inc:Seat::l16WaveTick
    l16WaveTick() {
      const lv = this.w.lv;
      if (!this.f.fabricDoors() || this.state !== 1 || this.l16WaveAt < 0 || this.l16Next >= this.l16List.length || this.islandAskAt < 0 || this.lastReach >= this.islandAskAt) return false;
      if (this.l8471Ask()) { this.l16Wave(this.l16List.length); return true; }   // L8.47.1 with L4.1.1: my probe's verdict landed while a wave was out: everyone left, now
      if (this.TICK - this.l16WaveAt < K.L16_WAVE) { if (lv.L16HEDGE > 0 && !this.l16Hedged && this.TICK - this.l16WaveAt >= lv.L16HEDGE && this.l16Busy.length === 0) { const at = this.l16WaveAt; this.l16Wave(1); this.l16WaveAt = at; this.l16Hedged = true; return true; } return false; }   // L16.14.1: a hedge that asks a never-asked greeter restarts the island's silence clock (l16Wave does it on a fresh name)
      this.l16Wave(this.l16List.length); return true;
    },

    // C++: mesh_island.inc:Seat::l16PlainHedge
    // FHOP.8.3 THE HEDGE AT A PLAIN DOOR. My one door has stalled (FHOP_DOOR_STALL after my ask my channel to that
    // greeter is still not open): one more greeter beside it, once per knock; the first HOME is my entry and the
    // other door closes. A door that opens inside the stall is an ordinary join.
    l16PlainHedge() {
      if (!this.f.fabricDoors() || this.state !== 1 || this.w.lv.L16HEDGE <= 0 || this.l16Hedged || this.entryTerm() || this.l16List.length !== 0 || this.l16Ask.length !== 1 || this.l16Busy.length !== 0) return false;
      if (this.TICK - this.retryAt < K.FHOP_DOOR_STALL || this.lastReach >= this.retryAt || this.f.fabricLinkOpen(this.id, this.l16Ask[0])) return false;
      this.l16Hedged = true;
      let pool = []; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && !this.entAsk.has(g) && !this.l16Ask.includes(g)) pool.push(g);
      if (pool.length === 0) return false;
      { const mt = this.matesOf(pool); if (mt.length) pool = mt; }   // SUB.2.8 (2)
      const g = pool[Math.floor(this.rng() * pool.length)]; this.trace('FHOP.8.3-HEDGE', this.id, null, 'to=%d beside=%d', g, this.l16Ask[0]);
      this.l53HedgeFor = this.retryAt; this.l53HedgeAt = this.TICK; this.l53Asked = this.l16Ask.slice(); this.l53Empty.length = 0; this.l53Asked.push(g);   // L53.1: this is the first of its hedges
      this.entNote(g); this.l16Ask.push(g); const w = newMsg('WHOHOME'); w.from = this.id; w.ttl = K.WHOHOME_HOPS; this.emit(g, w); return true;
    },

    // C++: mesh_island.inc:Seat::l16Gateway
    l16Gateway(g, t) {
      this.l16GwClosed = false;
      for (const x of this.l16Ask) if (x !== g && x !== t) { this.f.fabricDoorDrop(this.id, x); this.doorAsk.delete(x); }
      this.l16Ask.length = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16List.length = 0; this.l16Next = 0; this.l16WaveAt = -1; this.l16FreshAt = -1; this.l16Round = 0; this.l16Saw = false; this.dwSeen.clear(); this.dwWant.clear(); this.dwKnock = false;
    },

    // C++: mesh_island.inc:Seat::l16Backoff
    l16Backoff(why, held) {   // held > 0 (SUB.2.5): a joiner the service refused: the cap is `held` ticks and the draw is in [w/2, w]
      const cap = held ? held : this.w.lv.L16BO_CAP; let w = this.w.lv.L16BO_BASE << Math.min(this.l16Round, 8); if (w > cap) w = cap; if (this.l16Round < 8) this.l16Round++;
      let d = held ? (w >> 1) + Math.trunc(this.rng() * (w - (w >> 1) + 1)) : Math.trunc(this.rng() * (w + 1)); if (d < 1) d = 1;
      for (const x of this.l16Ask) if (x !== this.ref13) this.f.fabricDoorDrop(this.id, x);   // (SUB.13.6: not the pc to the TURN seat that referred me)
      this.l16Anch = false; this.l16Ho = -1; this.l16Until = this.TICK + d; this.state = 0; this.islandAskAt = -1; this.gateway = -1; this.l16Ask.length = 0; this.l16Busy.length = 0; this.l16Last = -1; this.l16List.length = 0; this.l16Next = 0; this.l16WaveAt = -1; this.l16FreshAt = -1; this.f.fabricNoteBackoff(this.id);
      this.trace('BACKOFF', this.id, null, 'why=%s round=%d wait=%d', why, this.l16Round, d);
    },

    // C++: mesh_island.inc:Seat::l16Door
    // L16.20 THE DOOR RECORD: a greeter that refused me is asked last, and each refusal buys one more door (text: docs/healing-laws.md)
    l16Door(list, more) {
      const a = [], b = []; for (const g of list) { if (g < 0 || g === this.id) continue; if (a.includes(g) || b.includes(g)) continue; (this.l16Ref.has(g) ? b : a).push(g); }
      if (!a.length) { if (!b.length) return list[Math.floor(this.rng() * list.length)]; let g = b[0]; for (const x of b) if (this.l16Ref.get(x) < this.l16Ref.get(g)) g = x; return g; }   // everyone listed has refused me: the one whose refusal is oldest
      const k = this.l16Ref.size;   // one more door for every refusal so far
      let g = -1; for (let q = 0; q <= k && a.length; q++) { const j = Math.floor(this.rng() * a.length); if (g < 0) g = a[j]; else more.push(a[j]); a.splice(j, 1); }
      this.trace('L16.20-DOORS', this.id, null, 'first=%d more=%d refused=%d', g, more.length, this.l16Ref.size);
      return g;
    },

    // C++: mesh_island.inc:Seat::l16Busied
    l16Busied(m) {
      if (this.evilDoor || this.state === 3 || this.hasCoord) return;
      if (m.nosock) { this.l33NoSock(m.id); return; }
      this.l16Saw = true; const g = m.id; this.doorAsk.delete(g);
      if (g >= 0) this.l16Ref.set(g, this.TICK);   /* L16.20 */
      if (this.state === 2) { if (g === this.lastAsked || (g === this.l16Ho && !this.l16Anch)) this.l16Backoff(g === this.l16Ho ? 'anchor-busy' : 'find-busy'); return; }
      if (this.state !== 1) return;
      let asked = false; for (const x of this.l16Ask) if (x === g) { asked = true; break; } if (!asked) return;
      for (const x of this.l16Busy) if (x === g) return; this.l16Busy.push(g);
      if (this.l16Busy.length < this.l16Ask.length) return;
      this.l16Backoff('all-busy');
    },

    // C++: mesh_island.inc:Seat::l16AskOne
    l16AskOne(g) { if (!this.l16Ask.includes(g)) this.l16Ask.push(g); this.l16Last = g; },

    // C++: mesh_island.inc:Seat::l16Wait
    l16Wait() {
      if (this.l16Until < 0) return false;
      if (this.TICK < this.l16Until) return true;
      this.l16Until = -1; this.join(); return true;
    },

    // C++: mesh_island.inc:Seat::l16Evil
    l16Evil() {
      if (((this.TICK + this.id) % K.L16_EVIL_EVERY) === 0) { this.state = 0; this.emitRelay(this.linkKey); }
    },

    // C++: mesh_island.inc:Seat::l16Anchor
    l16Anchor(nc) {
      return;   // L16.3: the admitter answers over a door of its own; no anchor (the rest of the C++ body is unreachable)
      /* eslint-disable no-unreachable */
      if (this.f.fabricMyDoors(this.id) < this.w.lv.L16HOLOAD) return;
      for (let r = 0; r < C; r++) for (let i = 0; i < C; i++) if (this.occGet(ckey({ pc: 0, r, i })) < 0) return;
      const c = []; const d = down(this.coord);
      for (let j = 0; j < C; j++) { const x = this.occGet(ckey({ pc: d.pc, r: d.r, i: j })); if (x >= 0 && x !== this.id && x !== nc) c.push(x); }
      if (c.length === 0) return;
      const a = c[Math.trunc(this.rng() * c.length)]; const h = newMsg('HANDOFF'); h.nc = nc; h.owner = a; h.id = this.id; this.emit(nc, h); this.f.fabricDoorHanded(this.id, nc);
    },

    // C++: mesh_island.inc:Seat::l16Handoff
    l16Handoff(m) {
      if (!this.f.fabricDoors() || this.hasCoord || this.state !== 2 || this.l16Anch || m.nc !== this.id || m.owner < 0 || m.owner === this.id || m.owner === this.gateway) return;
      this.l16Ho = m.owner; this.l16HoAt = this.TICK; const t = newMsg('TAKEOVER'); t.nc = this.id; this.emit(m.owner, t);
      this.trace('HANDOFF', this.id, null, 'to=%d from=%d gw=%d', m.owner, m.id, this.gateway);
    },

    // C++: mesh_island.inc:Seat::l16Taken
    l16Taken(m) {
      if (!this.f.fabricDoors() || this.hasCoord || this.state !== 2 || m.nc !== this.id || m.id < 0 || m.id !== this.l16Ho) return;
      const old = this.gateway; this.gateway = m.id; this.l16Ho = -1; this.l16Anch = true;
      if (old >= 0 && old !== this.gateway) this.f.fabricDoorDrop(this.id, old);
      if (this.lastAsked >= 0 && this.lastAsked !== this.gateway) this.f.fabricDoorDrop(this.id, this.lastAsked);
      for (const x of this.l16Ask) if (x !== this.gateway) { this.f.fabricDoorDrop(this.id, x); this.doorAsk.delete(x); }
      if (old >= 0) this.doorAsk.delete(old);
      this.l16Ask.length = 0; this.trace('TAKEN', this.id, null, 'gw=%d old=%d', this.gateway, old);
    },
  });

  const api = Object.freeze({});
  GifOS.meshIsland = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
