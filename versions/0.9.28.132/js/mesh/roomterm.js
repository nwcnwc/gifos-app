/*
 * roomterm.js: the room term: what a seat observes (L8.46) and entry on first-hand silence (L8.47) (C++: mesh_roomterm.inc). Methods only, added to the Seat; callees other units define are called by name on the Seat.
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
  const K = C_.consts, E = C_.enums;
  const { ckey, ownedLinks } = topo;
  const LS_NONE = E.LS_NONE;

  // (C++: mesh_roomterm.inc:roomTerm is in seat.js, with the other free functions the Seat's inline members call.)
  Seat.unit('mesh_roomterm.inc', {
    // C++: mesh_roomterm.inc:Seat::islandSeen
    islandSeen() { return this.islandFounder || this.lineFork || this.cutAt >= 0 || this.cutHeardAt >= 0 || this.mergeCalc(); },

    // C++: mesh_roomterm.inc:Seat::cutNote
    cutNote() {
      if (!this.w.lv.LINKMODEL || this.cutAt >= 0) return;
      if (!this.hasCoord || this.state !== 3) { if (this.cutNone.size) this.cutNone.clear(); return; }
      const ol = ownedLinks(this.coord), n = ol.length; const cur = new Map();
      for (let q = 0; q < n; q++) {
        const k = ckey(ol[q]); const x = this.occGet(k); if (x < 0 || x === this.id) continue;
        if (this.f.fabricLinkState(this.id, x) !== LS_NONE || this.f.fabricDialFails(this.id, x) <= 0 || (this.live.has(k) && this.TICK - this.live.get(k) <= K.NOTMINE_WAIT)) continue;
        if (this.f.fhopFriendFor(this.id, x)) continue;
        const it = this.cutNone.get(x); const since = it === undefined ? this.TICK : it; cur.set(x, since);
      }
      let gone = 0, first = -1, firstSince = -1;
      for (const [ek, ev] of cur) if (this.TICK - ev >= K.NOTMINE_WAIT) { gone++; if (first < 0 || ek < first) { first = ek; firstSince = ev; } }
      if (gone >= 2) { this.cutAt = this.TICK; this.trace('L8.46-CUT', this.id, this.coord, 'peer=%d gone=%d since=%d', first, gone, firstSince); }
      this.cutNone = cur;
    },

    // C++: mesh_roomterm.inc:Seat::epOf   (L8.52.3: the founding epoch the door listed greeter g with on my last list; -1: not said)
    epOf(g) { for (let k = 0; k < this.lastGreeters.length && k < this.lastGreetersAt.length; k++) if (this.lastGreeters[k] === g) return this.lastGreetersAt[k]; return -1; },

    // L8.54 THE DOOR'S LIST SAYS WHICH GREETERS ARE ON MY NETWORK: a greeter's registration carries its network tag and its
    // measured kind, and a seeker reads a greeter of another network that its own cannot meet (one blocked, or both
    // strict) as silent at once: the two kinds are that dial's verdict.
    // A greeter at the far end of a TURN pc of mine answers me over it: no silence there.
    // C++: mesh_roomterm.inc:Seat::l854Other
    l854Other(g) { return !!this.w.lv.ISLAND_MODE && g >= 0 && g !== this.id && this.f.fabricDoorNet(this.id, g) === 0; },
    // C++: mesh_roomterm.inc:Seat::l854All
    l854All(list) { if (!this.w.lv.ISLAND_MODE) return false; let n = 0; for (const g of list) { if (g < 0 || g === this.id) continue; if (this.f.fabricDoorNet(this.id, g) !== 0) return false; n++; } return n > 0; },

    // C++: mesh_roomterm.inc:Seat::l813Unfound   (L8.1.3: a founder still alone on its cell that reads, on the list its seating knock got, a greeter it never asked this entry, of a room it has not found silent, goes back to the door)
    l813Unfound(m) {
      if (!this.f.fabricDoors() || !this.islandFounder || !this.l850Lone()) return false;   // a blocked founder (and, L8.54.3, any founder for a greeter the door says its network can meet)
      for (let k = 0; k < m.list.length; k++) {
        const g = m.list[k]; if (g < 0 || g === this.id) continue;
        const at = k < m.listAt.length ? m.listAt[k] : -1; { const la = this.entLast.get(g); const preAsk = at >= 0 && la !== undefined && at > la; if (this.islandAsked.has(g) && !preAsk) continue; }   // L8.1.3.1: an ask that predates the named seat's own founding (its listed stamp is later than my last ask) was no ask of that room
        if (at >= 0 && this.entEp.has(at)) continue; if (this.l854Other(g)) continue;   /* L8.54.2 */ if (this.found475 && this.f.fabricDoorBlk(this.id, g)) continue;   /* L8.47.5 */ if (!this.l8471() && !this.found475 && this.f.fabricDoorNet(this.id, g) !== 2) continue;   /* L8.54.3 */
        this.trace('L8.1.3-UNFOUND', this.id, this.coord, 'greeter=%d at=%d mine=%d', g, at, this.lineAt);
        this.c7Yield(this.ringName(), 'L8.1.3-unfound'); this.c7Old.clear(); this.l851Up = -1; this.c7At = K.C7AT_NEVER; this.f.relayUnlist(this.id); /* it was never a room: no merge to be gated (L8.5), no door entry to outlive it (L16.12) */ return true;
      }
      return false;
    },

    // L8.47.1 A BLOCKED SEEKER'S ENTRY: a joiner whose own measured network verdict is blocked is in the ask-all from its
    // first list, asks the whole list in one wave, waits ISLAND_WAIT_BLOCKED (one answered dial's verdict) and is not asked
    // a second silent round; the confirm knock stands.
    // C++: mesh_roomterm.inc:Seat::l8471
    l8471() { return !!this.w.lv.ISLAND_MODE && this.nat === E.NAT_BLOCKED; },
    // SUB.2.8 A COLLEAGUE WHO IS IN LEADS THE OTHERS IN (docs/turn-0926.md). A list that names colleagues is asked as any door is, one keeper and the hedge, colleagues only; the ask-all
    // of L8.47.1 is for a list that tells me nothing. A list that names none has my page read the relay's free door list with that first list (JOIN.2's probe).
    // C++: mesh_roomterm.inc:Seat::mateListed
    mateListed() { for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricMate(this.id, g)) return true; return false; },
    // C++: mesh_roomterm.inc:Seat::l8471Ask
    l8471Ask() { return this.l8471() && ((this.wasSeated && this.sr === 0) || !this.mateListed()); },
    // C++: mesh_roomterm.inc:Seat::matesOn   (a seat back at door 0, a walk with its holder or a cut's leave, enters as before: this is a newcomer's way in)
    matesOn() { return !!this.w.lv.ISLAND_MODE && (this.state === 0 || this.state === 1) && this.f.fabricDoors() && !(this.wasSeated && this.sr === 0) && !this.f.fabricNetOpen(this.id); },
    // C++: mesh_roomterm.inc:Seat::matesOf   (the list itself stays whole: who else is there is evidence (L8.46), only the pick is mine)
    matesOf(l) { const o = []; if (this.matesOn()) for (const g of l) if (g >= 0 && g !== this.id && this.f.fabricMate(this.id, g)) o.push(g); return o; },
    // C++: mesh_roomterm.inc:Seat::subLead
    subLead() {
      if (!this.w.lv.ISLAND_MODE || this.wasSeated || this.sr !== 0 || !(this.state === 0 || this.state === 1) || this.hasCoord || this.ref13 >= 0 || this.greetersAt < 0 || this.lastGreeters.length === 0 || this.f.fabricNetOpen(this.id) || this.mateListed()) return;
      if (this.f.fabricSubProbe(this.id)) this.trace('SUB.2.8-LEAD', this.id, null, 'listed=%zu', this.lastGreeters.length);
    },

    // C++: mesh_roomterm.inc:Seat::islandWait
    // L8.47.5 THE BLOCKED PAIR'S ENTRY IS THE PAIR'S, FROM EITHER END: a seeker that is not blocked and whose held list names
    // only greeters of another network that registered blocked (the door's word: fabricDoorBlk) enters as L8.47.1's seeker
    // does: the ask-all, ISLAND_WAIT_BLOCKED for silence, no second silent round; the confirm knock stands. One open or
    // untagged name on the list and the rule is off.
    // C++: mesh_roomterm.inc:Seat::l8475
    l8475() { if (!this.w.lv.ISLAND_MODE || this.nat === E.NAT_BLOCKED) return false; let n = 0; for (const g of this.lastGreeters) { if (g < 0 || g === this.id) continue; if (!this.f.fabricDoorBlk(this.id, g)) return false; n++; } return n > 0; },

    islandWait() { return (this.l8471Ask() || this.l8475()) ? K.ISLAND_WAIT_BLOCKED : K.ISLAND_WAIT; },

    // C++: mesh_roomterm.inc:Seat::entryTerm
    entryTerm() { return this.entIsl || this.l8471Ask() || this.l854All(this.lastGreeters) || this.l8475(); },   // L8.54.3: every listed greeter is one my network cannot meet

    // C++: mesh_roomterm.inc:Seat::l411Verdict   (L4.1.1: my probe's verdict landed while I stand at the door)
    l411Verdict() {
      this.subLead();   /* SUB.2.8 */
      const pair = !this.l8471() && this.l8475();   /* L8.47.5 */
      if (!(this.l8471Ask() || pair) || !(this.state === 0 || this.state === 1) || this.lastGreeters.length === 0 || !this.f.fabricDoors() || (this.state === 1 && this.islandAskAt >= 0)) return;
      if (this.l16Until >= 0 && this.TICK < this.l16Until) return;   // waiting out a backoff: its knock's list is asked whole
      const a0 = (this.state === 1) ? this.retryAt : -1; const was = this.l16Ask.slice();
      this.trace(pair ? 'L8.47.5-PAIR' : 'L4.1.1-VERDICT', this.id, null, 'asked=%zu since=%d', was.length, a0);
      this.islandAsk(this.lastGreeters); if (pair) this.f.wake(this.id);
      if (this.w.lv.ISLAND_MODE && !pair) for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricDoorNet(this.id, g) === 3) { this.trace('L8.54.5-REKNOCK', this.id, null, 'greeter=%d', g); this.greetersAt = -1; this.emitRelay(this.linkKey); break; }   // L8.54.5: a word given before its own probe's verdict: the door's fresh list carries the measured one
      if (a0 >= 0 && this.state === 1) { let all = true; for (const g of this.l16List) if (!was.includes(g)) { all = false; break; } if (all) { this.l16FreshAt = a0; this.islandAskAt = a0; } }
    },

    // L8.54.11 A WORD WITH NO KIND YET IS READ AGAIN WHEN ITS KIND IS DUE: a greeter that registered before its own probe's
    // limit is listed with its tag and no kind. REACH_PROBE after that list came its verdict has landed and it registered
    // again: a seeker that is not blocked, still unanswered at the door, knocks once per entry (docs/healing-laws.md).
    // L8.54.12 a page of my own network that my answered dial found no path to is one I cannot meet: the door's word reads 0
    // for it (the fabric), and when that makes every listed greeter such a one while I wait on my one ask, my asks of this
    // entry are the round (L8.54.1 founds in this tick)
    // C++: mesh_roomterm.inc:Seat::l8512Note
    l8512Note() {
      if (!this.w.lv.ISLAND_MODE || this.state !== 1 || this.islandAskAt >= 0 || !this.lastGreeters.length || this.greetersAt < 0 || !this.f.fabricDoors()) return;
      let dv = false; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricDoorVerdict(this.id, g)) { dv = true; break; }
      if (!dv || !this.l854All(this.lastGreeters)) return;
      let a0 = this.TICK; for (const g of this.lastGreeters) { if (g < 0 || g === this.id) continue; const it = this.entAsk.get(g); if (it !== undefined) { this.islandAsked.add(g); if (it < a0) a0 = it; } }
      this.islandAskAt = a0; this.trace('L8.54.12-VERDICT', this.id, null, 'listed=%zu since=%d', this.lastGreeters.length, a0);
    },
    // C++: mesh_roomterm.inc:Seat::l8511Note
    l8511Note() { if (this.kdAt !== -1 || !this.w.lv.ISLAND_MODE || !(this.state === 0 || this.state === 1) || this.nat === E.NAT_BLOCKED) return; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricDoorDue(this.id, g)) { this.kdAt = this.TICK; return; } },
    // C++: mesh_roomterm.inc:Seat::l8511Tick
    l8511Tick() {
      if (this.kdAt < 0 || !(this.state === 0 || this.state === 1)) return false; if (this.TICK - this.kdAt <= K.REACH_PROBE) return false; const at = this.kdAt; this.kdAt = -2;
      if (this.nat === E.NAT_BLOCKED || this.lastReach >= at || this.greetersAt < 0) return false; let due = false; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id && this.f.fabricDoorDue(this.id, g)) { due = true; break; } if (!due) return false;
      this.trace('L8.54.11-DUE', this.id, null, 'list=%d', at); this.emitRelay(this.linkKey); return true;
    },

    // C++: mesh_roomterm.inc:Seat::entNote
    entNote(g) { if (g < 0 || g === this.id) return; if (this.entLast.size > 64) this.entLast.clear(); this.entLast.set(g, this.TICK); if (this.entAsk.has(g)) return; if (this.entAsk.size > 32) this.entAsk.clear(); this.entAsk.set(g, this.TICK); },   // L8.1.3.1: entLast keeps the last ask of each name

    // C++: mesh_roomterm.inc:Seat::l8478In
    // L8.47.8: the meeting held me, or a seated seat answered me, within two silent rounds: my empty HOME says so, and only then (or from a lower id) does it hold a founding
    l8478In() { return (this.entAnsAt >= 0 && this.TICK - this.entAnsAt < K.ENT_ANS_HOLD) || (this.leftAt >= 0 && this.TICK - this.leftAt < K.ENT_ANS_HOLD); },

    // C++: mesh_roomterm.inc:Seat::entCheck
    entCheck() {
      if (this.entIsl || this.l8471Ask() || !(this.state === 0 || this.state === 1) || this.lastGreeters.length === 0 || this.greetersAt < 0 || this.TICK - this.greetersAt > K.RELAY_TTL) return false;
      let n = 0, first = -1;
      for (const g of this.lastGreeters) { const it = this.entAsk.get(g); if (it === undefined || this.TICK - it < K.ISLAND_WAIT || (this.entAnsAt >= it && this.TICK - this.entAnsAt < K.ENT_ANS_HOLD)) continue;   /* L8.47.7: an answer holds the entry two silent rounds, not for good */ n++; if (first < 0 || it < first) first = it; }
      if (n < 2) {
        const mt = this.matesOf(this.lastGreeters); if (n !== 1 || (this.lastGreeters.length !== 1 && mt.length !== 1)) return false;   /* SUB.2.8: the one colleague listed is the one door I can expect an answer from */
        const it = this.entAsk.get(mt.length === 1 ? mt[0] : this.lastGreeters[0]); if (it === undefined || this.greetersAt < it + K.ISLAND_WAIT) return false;
      }
      this.entIsl = true; this.trace('L8.47-ENTRY', this.id, null, 'silent=%d since=%d', n, first);
      // JOIN.1.1 (HOTELRELOAD 2026-11-28): every greeter the door lists was asked and stayed silent ISLAND_WAIT: a silent round, so
      // JOIN.1's subroom ask opens now, not one ISLAND_WAIT later (once per entry, subEarly)
      { let listed = 0; for (const g of this.lastGreeters) if (g >= 0 && g !== this.id) listed++;
        if (n >= listed && this.sr === 0 && !this.subEarly && this.ref13 < 0 && typeof this.f.fabricSubAsk === 'function') {   /* SUB.13.6: not while a referral stands */ this.subEarly = true; if (this.f.fabricSubAsk(this.id) === 1) this.trace('SUB.2-EARLY', this.id, null, 'entry=%d', n); } }
      return true;
    },

    // C++: mesh_roomterm.inc:Seat::subStall
    // JOIN.2: my first ask at door 0 stood one direct verdict (FHOP_RELAY_ASK) with no frame back from anybody: my page
    // probes the meeting's other doors (the relay's door list, plain dials; no Worker call, never a new number).
    subStall() {
      // TURN.5.6 A CUT LEAVER ASKS ON ITS OWN VERDICTS. I left by TURN.5.3: my dial of the seat I hung from was ANSWERED and found no path. The door-s
      // list names the room I left; my dial of each listed greeter goes out with my first ask, and when every one of them is answered with no path
      // (the one I left on already is) there is no door round left to learn from: SUB.2-s ask opens now, beside the rounds (once per entry, subEarly).
      // A greeter that does not answer (crashed, frozen) or one a path opens to keeps the ordinary entry: L8.47 and JOIN.1 as before.
      if (this.cutLeftAt >= 0 && this.sr === 0 && (this.state === 0 || this.state === 1) && !this.subEarly && this.ref13 < 0 && this.f.fabricTurnOn() && this.greetersAt >= this.cutLeftAt && this.lastGreeters.length) {
        let all = true, other = false; for (const g of this.lastGreeters) { if (g < 0 || g === this.id) continue; if (g !== this.cutSaw) other = true; if (this.f.fabricCutProbe(this.id, g) !== 2) { all = false; break; } }
        if (all && (!other || this.TICK - this.cutLeftAt >= K.FHOP_RELAY_ASK)) { this.subEarly = true; if (this.f.fabricSubAsk(this.id) === 1) this.trace('SUB.2-EARLY', this.id, null, 'cut=%d listed=%zu', (this.TICK | 0) - this.cutLeftAt, this.lastGreeters.length); }
      }
      // JOIN.2 THE FIRST STALL'S PROBE comes before JOIN.1.2's ask: the probe of this tick is out when JOIN.1.2 looks (servers are touched only when needed).
      // (SUB.13.6: the probe runs with a referral too: no Worker ask, never a new number; subTick reads its verdict)
      let stalled = false;
      if (this.sr === 0 && (this.state === 0 || this.state === 1) && this.entAsk.size !== 0) {
        let first = -1; for (const at of this.entAsk.values()) if (first < 0 || at < first) first = at;
        if (this.TICK - first >= K.FHOP_RELAY_ASK && this.entAnsAt < first && this.lastReach < first) { stalled = true; if (this.f.fabricSubProbe(this.id)) this.trace('SUB.2-EARLY', this.id, null, 'stall=%d', (this.TICK | 0) - first); }
      }
      // JOIN.1.2 AN ANSWERED NO-PATH VERDICT ON EVERY LISTED GREETER IS THE SILENT ROUND, KNOWN SOONER. A joiner at door 0 holding a fresh list on which EVERY
      // listed greeter was asked in this entry and whose answered dial has found no path (fabricDoorVerdict), with nobody heard since the first ask, already
      // holds the silence proof that L8.47 reaches only at its entry: the door is knocked once (the knock L8.54.11 uses), and when that list is back and still
      // names nobody unasked, SUB.2's ask opens now (once per entry, subEarly), beside the door rounds and friend-hop, and only once JOIN.2's probe of this entry
      // has nothing out (fabricSubProbeOut: no other door was listed, or every dial of the probe ended without a seat). A greeter that never answered gives no verdict.
      if (stalled && this.sr === 0 && (this.state === 0 || this.state === 1) && !this.subEarly && this.ref13 < 0 && this.f.fabricTurnOn() && this.greetersAt >= 0 && this.lastGreeters.length && !this.f.fabricSubProbeOut(this.id)) {
        let listed = 0, first = -1, all = true;
        for (const g of this.lastGreeters) { if (g < 0 || g === this.id) continue; listed++; const it = this.entAsk.get(g); if (it === undefined || !this.f.fabricDoorVerdict(this.id, g)) { all = false; break; } if (first < 0 || it < first) first = it; }
        if (all && listed > 0 && this.entAnsAt < first && this.lastReach < first) {
          // The ask is made on a list as fresh as the verdict: one knock, and the ask opens only when the list it brings still names nobody unasked.
          if (this.j12At < 0) { this.j12At = this.TICK | 0; this.trace('JOIN.1.2-KNOCK', this.id, null, 'verdict=%d listed=%d', (this.TICK | 0) - first, listed); this.emitRelay(this.linkKey); }
          else if (this.greetersAt >= this.j12At) { this.subEarly = true; if (this.f.fabricSubAsk(this.id) === 1) this.trace('SUB.2-EARLY', this.id, null, 'verdict=%d listed=%d', (this.TICK | 0) - first, listed); }
        }
      }
    },
  });
  GifOS.meshRoomterm = Object.freeze({});
  if (isNode) module.exports = GifOS.meshRoomterm;
})(typeof window !== 'undefined' ? window : globalThis);
