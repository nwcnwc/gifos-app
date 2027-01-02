/*
 * member.js: LAW M, one member state (C++: mesh_member.inc). Methods only, added to the Seat.
 * The cell verdict (occ, translost, the lease, D5) stays cell-keyed. The member state is id-keyed:
 * live, late, or gone. The word tables live next to DEATH_WHY in seat.js, as they do in mesh.cpp.
 *
 * PROOF_IN("heard") is the taped input, the same shape as absence's PROOF_IN("absence"). The harness
 * writes no per-seat tapes (frames.jsonl and hash.jsonl only). heardFab is the replay of that input,
 * the way absence() is the replay of a frozen gap. PROOF_IN("said") / PROOF_IN("unsaid") (M.7, the Fabric's
 * words) are the same: saidFab / unsaidFab replay them.
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const seatM = req('./seat.js', 'meshSeat');
  const C_ = req('./consts.js', 'meshConsts');
  const topo = req('./topo.js', 'meshTopo');
  const { Seat, DEATH_WHY, MWHY, MSN, mwVoidable, MW_TLCLOSED, MW_KICK, MW_BYE, MW_RELOAD, MW_CELL, MW_SILENT, MW_NAMED, MW_REFUSE, MW_VIEW, MW_UNREACH, MS_LIVE, MS_LATE, MS_GONE } = seatM;
  const { unckey: unck, C } = topo;
  const dig = req('./dig.js', 'meshDig');
  const K = C_.consts;

  Seat.unit('mesh_member.inc', {
    // C++: mesh_member.inc:Seat::relWord
    relWord(x) { this.relMark.set(x, this.TICK); this.mWord(x, MW_RELOAD, this.TICK); },   // L3.11 + M.2: a reload mark holds the cell and is the member's positive word at once

    // C++: mesh_member.inc:Seat::heardFab
    heardFab(x) { if (this.dead) return; this.mHeardNote(x); },

    // C++: mesh_member.inc:Seat::mByeAnswered
    // M.2.1 a goodbye is its author's word at the instant it SIGNED it. A signed goodbye or reload mark about x that reaches me (first-hand,
    // held by a wire, or relayed) when I already hold a NEWER stay of x is answered: no word about x stands at my seat and I heard x first-hand (M.1, before this frame) later than
    // the stamp on my clock + BYE_PRE_T + NET_SKEW, or x's own report for its cell of my view was written (x's clock) later than the stamp +
    // BYE_PRE_T + NET_SKEW. An answered goodbye is no goodbye: no member word, no cell verdict, no L13 or dial mark, no relay.
    mByeAnswered(m) {
      const x = m.id; if (x < 0 || x === this.id || !m.sig || m.mv || m.mvd || !(m.rel || m.bye) || !this.hasCoord || this.state !== 3) return false;
      if (!this.provenEv(m, x)) return false;
      let k = 0, inn = false; for (const [ck, v] of this.occ) if (v === x) { k = ck; inn = true; break; }
      const pre = K.BYE_PRE_T + this.w.lv.NET_SKEW; let by = -1, how = '';
      if (by < 0 && m.sigL >= 0 && !this.mWhy.has(x)) { const h = this.mHeard.get(x); if (h !== undefined && h > m.sigL + pre) { by = h; how = 'heard'; } }
      if (by < 0 && inn && m.sigAt >= 0) { const fr = this.mFoldAt(x, k); if (fr.ok && fr.aa > m.sigAt + pre) { by = fr.fa; how = 'report'; } }
      if (by < 0) return false;
      this.trace('BYE-ANSWERED', this.id, this.coord, 'x=%d by=%s stamp=%d at=%lld rel=%d', x, how, m.sigL >= 0 ? m.sigL : m.sigAt, by, m.rel ? 1 : 0);
      return true;
    },

    // C++: mesh_member.inc:Seat::saidFab
    // M.7 the Fabric's words. w is the member word itself (MW_BYE, MW_REFUSE, MW_VIEW, MW_UNREACH: M.8); any other value says nothing.
    saidFab(x, w) {
      if (this.dead) return;
      if (x < 0 || x === this.id || (w !== MW_BYE && w !== MW_REFUSE && w !== MW_VIEW && w !== MW_UNREACH)) return;
      if (w === MW_BYE && this.l8612Old(x)) return;   // L8.61.2: a goodbye over a link of the room before
      this.trace('MSAID', this.id, this.hasCoord ? this.coord : null, 'x=%d word=%s', x, MWHY[w]);
      if (w === MW_BYE) { const o = this.mWhy.get(x); if (o !== undefined && (o === MW_BYE || o === MW_RELOAD)) return; }   // my Seat holds x's own goodbye or reload mark already: its stamp and its floor stand
      this.mWord(x, w, this.TICK);
      if (w === MW_BYE) { const o = this.mWhy.get(x); if (o !== undefined && o === MW_BYE) this.mWordA.set(x, -1); }   // no signing stamp: no floor, so it lifts through the fold only on a stay new in my view (M.3)
    },

    // C++: mesh_member.inc:Seat::unsaidFab
    unsaidFab(x) {
      if (this.dead) return;
      const w = this.mWhy.get(x); if (w === undefined || (w !== MW_REFUSE && w !== MW_VIEW && w !== MW_UNREACH)) return;   // only the Fabric's own words: never a word of my Seat, never a goodbye
      if (!this.mAt.has(x)) this.mAt.set(x, 0);
      this.trace('MUNSAID', this.id, this.hasCoord ? this.coord : null, 'x=%d word=%s at=%lld', x, MWHY[w], this.mAt.get(x));
      this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x); this.mWordA.delete(x);
      if (!(this.hasCoord && this.state === 3)) { const p = this.mSt.get(x); if (p !== undefined && p === MS_GONE && !(this.vban.size && this.kBanned(x))) { this.trace('MSTATE', this.id, this.hasCoord ? this.coord : null, 'x=%d %s->%s why=%s', x, MSN[MS_GONE], MSN[0], '-'); this.mSt.delete(x); } }   // no seat: the row the word made leaves with it
    },

    // C++: mesh_member.inc:Seat::mSaidTick
    mSaidTick() {   // M.7 + M.4: I hold no seat and judge nobody, but a refusal or a view word is the Fabric's verdict, not my view's
      for (const [x, c] of this.mWhy) {
        if (c !== MW_REFUSE && c !== MW_VIEW) continue;
        const p = this.mSt.get(x); if (p !== undefined && p === MS_GONE) continue;
        const r = this.mState(x, false, 0); if (r.st !== MS_GONE) continue;
        this.trace('MSTATE', this.id, this.hasCoord ? this.coord : null, 'x=%d %s->%s why=%s', x, MSN[p !== undefined ? p : 0], MSN[MS_GONE], r.why >= 0 ? MWHY[r.why] : '-');
        this.mSt.set(x, MS_GONE); this.mDown.set(x, this.TICK);
      }
    },

    // C++: mesh_member.inc:Seat::mHeardNote
    mHeardNote(x) {
      if (x < 0 || x === this.id) return;
      this.mHeard.set(x, this.TICK);
      if (this.mWhy.size && !(this.backAt >= 0 && this.TICK === this.backAt)) this.mVoidTry(x);   // a frame drained at my thaw voids nothing
    },

    // C++: mesh_member.inc:Seat::mVoidTry
    mVoidTry(x) {
      const w = this.mWhy.get(x); if (w === undefined || !mwVoidable(w)) return;
      const h = this.mHeard.get(x); if (h === undefined) return;
      if (!this.mSince.has(x)) this.mSince.set(x, 0);   // C++ mSince[x] inserts 0
      const since = this.mSince.get(x); if (h < since + 2) return;
      if (!this.mAt.has(x)) this.mAt.set(x, 0);
      this.trace('MVOID', this.id, this.hasCoord ? this.coord : null, 'x=%d word=%s since=%lld at=%lld heard=%lld', x, MWHY[w], since, this.mAt.get(x), h);
      this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x); this.mWordA.delete(x);
    },

    // C++: mesh_member.inc:Seat::mWord
    mWord(x, code, since) {
      if (x < 0 || x === this.id) return;
      { const w = this.mWhy.get(x); if (w !== undefined && !mwVoidable(w) && mwVoidable(code)) return; }   // a positive word stands over a later silence word
      { const w = this.mWhy.get(x); if (w !== undefined) { if (w === MW_REFUSE) return;   // M.7: a refusal stands over every word until it is unsaid
        if (w === MW_VIEW && code !== MW_VIEW && mwVoidable(code)) { if (!this.mSince.has(x)) this.mSince.set(x, 0); if (since <= this.mSince.get(x)) return; } } }   // M.7: a silence that began before the view word answers nothing the view word did not already ask
      if (this.mWhy.size >= 256 && !this.mWhy.has(x)) {
        let o = -1, oa = 0; for (let pass = 0; pass < 2 && o < 0; pass++) for (const [k, v] of this.mAt) if ((pass || this.mWhy.get(k) !== MW_REFUSE) && (o < 0 || v < oa)) { o = k; oa = v; }   // M.7: the oldest word that is no refusal goes first
        if (o >= 0) { this.mWhy.delete(o); this.mSince.delete(o); this.mAt.delete(o); this.mWordA.delete(o); }
      }
      this.mWhy.set(x, code); this.mSince.set(x, since); this.mAt.set(x, this.TICK);
      { let aa = -1; const ck = this.mCellK.get(x); if (ck !== undefined) aa = this.mFoldAt(x, ck).aa; const o = this.mWordA.get(x); if (o === undefined || aa > o) this.mWordA.set(x, aa); }   // the newest report of x I hold now: a newer stay must be reported after it
      if (mwVoidable(code)) this.mVoidTry(x);   // heard after the silence began, before the verdict: void at once (the 3a shape)
    },

    // C++: mesh_member.inc:Seat::mWordStamp
    mWordStamp(x, st) {   // a word x authored (its goodbye, its reload mark): a newer stay is reported after the word's own signing stamp
      if (st < 0 || !this.mWhy.has(x)) return;
      const f = st + this.w.lv.NET_SKEW; const o = this.mWordA.get(x); if (o === undefined || f > o) this.mWordA.set(x, f);
    },

    // C++: mesh_member.inc:Seat::mDrop
    mDrop(k, why) {
      const x = this.occGet(k); if (x < 0 || x === this.id) return;
      let c = -1; for (let q = 0; q < 12; q++) if (DEATH_WHY[q] === why) { c = q; break; }
      if (c < 0 || c === 8 || c === 9 || c === 10) return;   // not a death, or a cell word
      let since;
      if (c === 7) { const t = this.tlHard.get(k); if (t !== undefined && t === 1) c = MW_TLCLOSED; const a = this.translost.get(k); since = a !== undefined ? a : this.TICK; }
      else { const l = this.live.get(k); since = l !== undefined ? l : this.TICK; }
      this.mWord(x, c, since);
    },

    // C++: mesh_member.inc:Seat::mLift
    mLift(x, heard) {
      if (!this.mWhy.has(x)) this.mWhy.set(x, 0); if (!this.mAt.has(x)) this.mAt.set(x, 0);   // C++ mWhy[x], mAt[x]
      this.trace('MLIFT', this.id, this.hasCoord ? this.coord : null, 'x=%d word=%s at=%lld heard=%lld', x, MWHY[this.mWhy.get(x)], this.mAt.get(x), heard);
      this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x); this.mWordA.delete(x);
    },

    // C++: mesh_member.inc:Seat::mAbsence
    mAbsence(n) {
      for (const [k, v] of this.mHeard) this.mHeard.set(k, v - n);
      for (const [k, v] of this.mSince) this.mSince.set(k, v - n);
      for (const [k, v] of this.mAt) this.mAt.set(k, v - n);
      for (const [k, v] of this.mCellAt) this.mCellAt.set(k, v - n);
      for (const [k, v] of this.mFold) this.mFold.set(k, v - n);
      for (const [k, v] of this.mNamed) this.mNamed.set(k, v - n); for (const [k, v] of this.mDown) this.mDown.set(k, v - n); if (this.mWholeAt >= 0) this.mWholeAt -= n; if (this.mHostWholeAt >= 0) this.mHostWholeAt -= n;
    },

    // C++: mesh_member.inc:Seat::mState
    // The C++ out-parameter why is returned with the state.
    mState(x, inOcc, k) {
      let why = -1;
      if (this.vban.size && this.kBanned(x)) { why = MW_KICK; return { st: MS_GONE, why }; }
      { const w = this.mWhy.get(x); if (w !== undefined) {   // out of my view the word is told (gone) and then no row: it stays only to guard my view
        why = w; if (!inOcc && why !== MW_REFUSE && this.TICK - (this.mAt.has(x) ? this.mAt.get(x) : 0) > K.MEMBER_LIVE_T) return { st: 0, why };   // (M.7: a refusal stands in and out of my view)
        return { st: MS_GONE, why };
      } }
      if (inOcc && !(this.hasCoord && this.state === 3 && this.ownedLinkCell(k))) {   // a cell of my view I am not linked to: the fold vouches (M.3 fold[x])
        const fold = this.mFoldAt(x, k);
        if (!fold.ok) { why = MW_CELL; return { st: MS_LIVE, why }; }   // no table of mine carries k's report (a cross-section cell): its ledger and lease vouch, the cell verdict's to fix
        let fa = fold.fa; { const f = this.mFold.get(x); if (f !== undefined && f > fa) fa = f; }   // the newest report of x I have read, kept while x stays in my view (a mover's old entry is forgotten before my view learns its new cell)
        let hh = fa; { const h = this.mHeard.get(x); if (h !== undefined && h > hh) hh = h; } { const c = this.mCellAt.get(x); if (c !== undefined && c > hh) hh = c; }
        let fl = hh; if (this.backAt > fl) fl = this.backAt; if (this.seatedAt > fl) fl = this.seatedAt; if (this.deafFloor > fl) fl = this.deafFloor;
        if (this.TICK - fl <= K.MEMBER_LIVE_T) { why = MW_CELL; return { st: MS_LIVE, why }; }
        if (this.TICK - fl <= K.LEASE_T) return { st: MS_LATE, why };   // its report is stale in my table, still carried under the lease (L3.12 digHeld): a report path can stall while x lives
        why = MW_SILENT; return { st: MS_GONE, why };   // the fold no longer carries x (no report of x for the lease): no chain of reports says x is there
      }
      const lk = inOcc ? this.live.get(k) : undefined;
      const h = this.mHeard.get(x);
      if (!inOcc) {   // M.5: out of my view, the fold that counts the room names its people
        const nm = this.mNamed.get(x);
        if (nm !== undefined) {
          why = MW_NAMED;   // out of my view, known through the fold (heard first-hand or not): no word of mine
          if (this.mSt.get(x) === MS_GONE) {   // M.5.1: a verdict stands until x is heard after it, or named by a fold I took after my own last move or thaw
            const d = this.mDown.get(x); const g = d !== undefined ? d : -1;
            const heardSince = h !== undefined && h > g;   // the raw stamp: a floor is no hearing
            let mv = this.backAt; if (this.seatedAt > mv) mv = this.seatedAt; if (this.deafFloor > mv) mv = this.deafFloor;
            const namedSince = this.mNamedNow(x) && this.TICK - mv > K.MEMBER_LIVE_T;   // the fold I carried through a move may be older than the verdict
            if (!heardSince && !namedSince) { why = MW_SILENT; return { st: MS_GONE, why }; }
          }
          if (h !== undefined) { let hf = h; if (this.backAt > hf) hf = this.backAt; if (this.seatedAt > hf) hf = this.seatedAt; if (this.deafFloor > hf) hf = this.deafFloor; if (this.TICK - hf <= K.MEMBER_LIVE_T) return { st: MS_LIVE, why }; }   // heard first-hand: M.3's own live
          let up = MS_LIVE; { const d = this.mDown.get(x); if (d !== undefined && this.TICK - d <= K.LEASE_T) up = MS_LATE; }   // a silence I saw is lifted by no name: the fold may still carry x's report under its lease (L3.12), at most LEASE_T
          if (this.mNamedNow(x)) return { st: up, why };
          let fl = nm; if (h !== undefined && h > fl) fl = h; if (this.backAt > fl) fl = this.backAt; if (this.seatedAt > fl) fl = this.seatedAt; if (this.deafFloor > fl) fl = this.deafFloor;
          if (this.TICK - fl <= K.MEMBER_LIVE_T) return { st: up, why };
          const fresh = this.rootDig.at >= 0 && this.LT() - this.rootDig.rx <= K.DIG_TTL;
          if (!fresh) return { st: MS_LATE, why };   // no fresh fold: a report path can stall while x lives (L3.12)
          const dk = this.mNamedK.get(x); const door = dk !== undefined ? dk : -1;
          let wh = this.mWholeAt; { const nf = this.mNamedF.get(x); if (nf !== undefined && (nf & dig.PPL_ROLE)) wh = this.mHostWholeAt; }   // H.2: a claimant is judged by the fold naming every claimant it counts
          if (wh >= 0 && (door < 0 || dig.doorsK(this.rootDig.doors, door) > 0) && this.TICK - (fl > wh ? fl : wh) > K.MEMBER_LIVE_T) { why = MW_SILENT; return { st: MS_GONE, why }; }   // the whole fold has not named x for MEMBER_LIVE_T: unreachable is gone
          why = -1; return { st: 0, why };   // a fold that is not whole says nothing about a person it does not name
        }
      }
      if (h === undefined && lk === undefined) { if (inOcc && this.mNamedNow(x)) { why = MW_NAMED; return { st: MS_LIVE, why }; } return { st: 0, why }; }   // no evidence and no cell: not a member of my view (M.5: a cell of my view not heard yet whose member my fold names is live)
      let hh = h !== undefined ? h : lk; if (lk !== undefined && lk > hh) hh = lk;
      let fl = hh; if (this.backAt > fl) fl = this.backAt; if (this.seatedAt > fl) fl = this.seatedAt; if (this.deafFloor > fl) fl = this.deafFloor;
      if (this.TICK - fl <= K.MEMBER_LIVE_T) return { st: MS_LIVE, why };
      if (inOcc) return { st: MS_LATE, why };
      return { st: 0, why };   // in no cell of my view and not heard: not a member of my view. Losing sight of x is no silence of x (a heal move,
                               // a leaver elsewhere, a mover between its old cell and its new one): only a word, or the fold running out on a cell of my view, makes it gone
    },

    // M.3 fold[x]: does a digest table of mine carry cell k's report (Section 1 cells in my S1 table when I sit in Section 1; my row-mates'
    // subtree reports when I head a deep row or stand in for its head)? fa: the tick (my clock) of the newest such report x itself wrote, -1 if none.
    // C++: mesh_member.inc:Seat::mFoldAt
    // The C++ out-parameters fa and aa (the report's author stamp, x's own clock) are returned with the bool.
    mFoldAt(x, k) {
      let fa = -1, aa = -1; if (!this.hasCoord) return { ok: false, fa, aa };
      const c = unck(k); let t = null;
      if (this.coord.pc === 0 && c.pc === 0) t = this.s1tab;
      else if (this.coord.pc !== 0 && c.pc === this.coord.pc && c.r === this.coord.r) t = this.coord.i === 0 ? this.rowKids : this.siKids;
      if (!t) return { ok: false, fa, aa };
      if (t === this.siKids && this.siKids.size === 0) return { ok: false, fa, aa };   // I do not stand in for my head: my row-mates report to it, not to me
      const it = t.get(k); if (it !== undefined && it.at >= 0 && it.by === x) { fa = this.TICK - (this.LT() - it.rx); aa = it.at; }
      return { ok: true, fa, aa };
    },

    // C++: mesh_member.inc:Seat::mFoldWhole
    // M.5: the fold is whole when it names every person it counts, door by door (names = count: at most K_NAMED a door), with no part missing
    mFoldWhole(d) {
      if (d.at < 0 || d.part) return false;
      if (dig.pplN(d.ppl, -1) !== dig.digSeats(d)) return false;
      for (const e of d.doors) if (e.k > 0 && dig.pplN(d.ppl, e.id) !== e.k) return false;
      return true;
    },

    // C++: mesh_member.inc:Seat::mFoldHostWhole
    // H.2: the fold names every claimant it counts when, door by door, its list is as long as its bound (min(K_NAMED, the count)) and
    // either names everyone or holds a person who claims nothing (the claimants come first, so none was cut), with no part missing.
    mFoldHostWhole(d) {
      if (d.at < 0 || d.part) return false;
      const ok = (k, cnt) => { let n = 0, plain = false; for (const e of d.ppl) if (e.k === k) { n++; if (!(e.f & dig.PPL_ROLE)) plain = true; }
        return n === Math.min(dig.K_NAMED, cnt) && (n === cnt || plain); };
      if (!ok(-1, dig.digSeats(d))) return false;
      for (const e of d.doors) if (e.k > 0 && !ok(e.id, e.k)) return false;
      return true;
    },

    // C++: mesh_member.inc:Seat::hostRole
    // H.3 the role of a member, as the Mesh contract tells it (hosts()): x's name entry carried the claim when my fold last named it,
    // and my fold has not since named every claimant without x for MEMBER_LIVE_T (a claim taken back, or a claimant gone). Whether x
    // is PRESENT is its member state (LAW M), read by the caller; the claim's proof is the page's to check.
    hostRole(x) {
      const nf = this.mNamedF.get(x); if (nf === undefined || !(nf & dig.PPL_ROLE)) return false;
      if (this.mHostWholeAt < 0) return true;
      const nm = this.mNamed.get(x); let fl = nm !== undefined ? nm : -1; if (this.mHostWholeAt > fl) fl = this.mHostWholeAt;
      return this.TICK - fl <= K.MEMBER_LIVE_T;
    },

    // C++: mesh_member.inc:Seat::hosts
    hosts() { const out = []; for (const x of this.mNamedF.keys()) if (x !== this.id && this.hostRole(x)) out.push(x); return out; },

    // C++: mesh_member.inc:Seat::mNamedNow
    mNamedNow(x) {
      if (this.rootDig.at < 0 || this.LT() - this.rootDig.rx > K.DIG_TTL) return false;
      for (const e of this.rootDig.ppl) if (e.id === x) return true;
      return false;
    },

    // C++: mesh_member.inc:Seat::memberTick
    memberTick() {
      if (!this.occ.size && !this.mSt.size && !this.mNamed.size && !this.rootDig.ppl.length && !this.mWhy.size) return;
      if (!(this.hasCoord && this.state === 3)) { if (this.mWhy.size) this.mSaidTick(); return; }   // M.4: my own unseat (a requeue, a lost seat) judges nobody; the states stand until my view is rebuilt
      { const fresh = this.rootDig.at >= 0 && this.LT() - this.rootDig.rx <= K.DIG_TTL;   // M.5: who my fresh room fold names, and since when it has been whole
        if (fresh && this.mFoldWhole(this.rootDig)) { if (this.mWholeAt < 0) this.mWholeAt = this.TICK; } else this.mWholeAt = -1;
        if (fresh && this.mFoldHostWhole(this.rootDig)) { if (this.mHostWholeAt < 0) this.mHostWholeAt = this.TICK; } else this.mHostWholeAt = -1;   // H.2
        if (fresh) for (const e of this.rootDig.ppl) if (e.id >= 0 && e.id !== this.id) { this.mNamed.set(e.id, this.TICK); this.mNamedK.set(e.id, e.k < 0 ? -1 : e.k); this.mNamedF.set(e.id, e.f); } }
      const at = new Map(); for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && !at.has(v)) at.set(v, k);
      const xs = []; for (const x of at.keys()) xs.push(x); for (const x of this.mSt.keys()) xs.push(x); for (const x of this.mNamed.keys()) xs.push(x); for (const x of this.mWhy.keys()) xs.push(x);   // M.7: a word about an id with no row gives it one
      xs.sort((a, b) => a - b);
      const uniq = []; for (let i = 0; i < xs.length; i++) if (i === 0 || xs[i] !== xs[i - 1]) uniq.push(xs[i]);
      for (const x of uniq) {
        const inn = at.has(x); const cell = inn ? at.get(x) : 0;
        { const h = this.mHeard.get(x); if (h !== undefined && !inn && this.TICK - h > K.LEASE_T) this.mHeard.delete(x); }
        { const nm = this.mNamed.get(x); if (nm !== undefined && !inn && this.TICK - nm > K.LEASE_T) { this.mNamed.delete(x); this.mNamedK.delete(x); this.mNamedF.delete(x); } }   // M.5: forgotten a lease after the last naming
        { const d = this.mDown.get(x); if (d !== undefined && this.TICK - d > K.LEASE_T) this.mDown.delete(x); }
        { const w = this.mAt.get(x); if (w !== undefined && !inn && this.TICK - w > K.LEASE_T && this.mWhy.get(x) !== MW_REFUSE) { this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x); this.mWordA.delete(x); } }   // a word outlives the lease only while my view still names x
        if (inn) { const ck = this.mCellK.get(x); if (ck === undefined || ck !== cell) { this.mCellK.set(x, cell); this.mCellAt.set(x, this.TICK); } } else { this.mCellK.delete(x); this.mCellAt.delete(x); this.mFold.delete(x); }
        if (inn) { const fr = this.mFoldAt(x, cell); if (fr.ok && fr.fa >= 0) { const f = this.mFold.get(x); if (f === undefined || fr.fa > f) this.mFold.set(x, fr.fa); } }   // fold[x]: a cell first seen now has had no time to report
        if (inn) {
          if (this.mWhy.has(x) && this.mWhy.get(x) !== MW_REFUSE) {
            const l = this.live.get(cell); if (!this.mAt.has(x)) this.mAt.set(x, 0);
            if (l !== undefined && l >= this.mAt.get(x) + 2) this.mLift(x, l);   // a newer stay: x heard first-hand in a cell of my view after its word
            else {   // or x's own report for its cell of my view, taken after its word and newer (x's own clock) than any report of x I held then
              const wa = this.mWordA.get(x); const wa0 = wa !== undefined ? wa : -1;
              const fr = this.mFoldAt(x, cell); let ok = fr.ok && fr.fa >= this.mAt.get(x) + 2 && fr.aa > wa0;
              const w = this.mWhy.get(x);
              if (ok && (wa0 < 0 || (w !== MW_BYE && w !== MW_RELOAD))) { const c = this.mCellAt.get(x); ok = c !== undefined && c >= this.mAt.get(x) + 2 && fr.fa >= c; }   // no floor from x's own word: the stay must also be new in my view and reported since
              if (ok) this.mLift(x, fr.fa);
            }
          }
        }
        const r = this.mState(x, inn, cell);
        const was = this.mSt.has(x) ? this.mSt.get(x) : 0;
        if (r.st === was) continue;
        if (!r.st && (was === MS_LIVE || was === MS_LATE) && this.TICK - this.seatedAt <= K.MEMBER_LIVE_T) continue;   // M.4.1: my own move (a new cell) takes nobody out of my members while my new view is learned
        this.trace('MSTATE', this.id, this.hasCoord ? this.coord : null, 'x=%d %s->%s why=%s', x, MSN[was], MSN[r.st], r.why >= 0 ? MWHY[r.why] : '-');
        if (r.st) this.mSt.set(x, r.st); else this.mSt.delete(x);
        if (r.st === MS_LATE || r.st === MS_GONE) this.mDown.set(x, this.TICK); else if (r.st === MS_LIVE) this.mDown.delete(x);   // M.5: when my row last went silent
      }
      if (this.mHeard.size > 1024) { for (const [k, v] of this.mHeard) if (!this.mSt.has(k) && this.TICK - v > K.MEMBER_LIVE_T) this.mHeard.delete(k); }   // stamps of seats never placed in my view (a door's knockers)
    },

    // M.6 ONE COUNT: the head count a person is shown and the people named beside it are one read of the member state.
    // First-hand (me and every member my state holds live or late, M.5 'named' rows too) below C*C; the fold's count where my
    // first-hand view cannot cover the room. A label (G2): no law reads it.
    // C++: mesh_member.inc:Seat::cntDig
    cntDig() { return (this.rootDig.at < 0 && this.rootKeep.at >= 0 && this.TICK - this.seatedAt <= K.MEMBER_LIVE_T) ? this.rootKeep : this.rootDig; },   // my own move clears my folds: until my first fold at the new cell the room is the one I was showing (L3.12.3)

    // C++: mesh_member.inc:Seat::cntDeep
    cntDeep() {
      if (!this.hasCoord) return false;
      if (this.coord.pc !== 0) return true;
      for (const [k, v] of this.occ) if (v >= 0 && k >= 65536) return true;
      { const R = this.cntDig(); if (R.at >= 0 && dig.digFar(R) > 0) return true; }
      if (this.state !== 3 || this.cntDig().at < 0) return false;
      for (const d of this.s1tab.values()) if (d.at >= 0 && this.LT() - d.rx <= 2 * K.DIG_TTL && d.n + d.leased > 1) return true;   // the same age bound as the room fold (cntAged)   // a Section-1 report that counts more than its own seat: someone sits below that cell
      return false;
    },

    // C++: mesh_member.inc:Seat::cntFold
    cntFold() {
      const R = this.cntDig(); if (!(this.hasCoord && this.state === 3) || R.at < 0) return false;
      if (this.cntDeep()) return true;   // my first-hand view cannot cover the room: the fold is the count even when old (cntAged: the person reads "+")
      return !this.cntAged() && dig.digPop(R) >= C * C;
    },

    // C++: mesh_member.inc:Seat::cntAged
    cntAged() { const R = this.cntDig(); if (R.at < 0) return true; const st = R.rx >= 0 ? R.rx : R.at; return this.LT() - st > 2 * K.DIG_TTL; },   // an older fold is not the room

    // C++: mesh_member.inc:Seat::headCount
    // The C++ out-parameters named (sorted ids) and part are returned with the count.
    headCount() {
      const nm = new Set(); for (const [x, st] of this.mSt) if (x !== this.id && (st === MS_LIVE || st === MS_LATE)) nm.add(x);
      const fold = this.cntFold(), R = this.cntDig(); let n;
      if (fold) {
        let out = 0;   // named by the fold, gone in my member state: out of the count now, not at the fold's next round
        for (const p of R.ppl) { if (p.id < 0 || p.id === this.id) continue; if (this.mSt.get(p.id) === MS_GONE) { out++; continue; } nm.add(p.id); }
        n = Math.max(1 + nm.size, dig.digPop(R) - out);
      } else n = 1 + nm.size;
      return { n, named: Array.from(nm).sort((a, b) => a - b), part: fold && (!!R.part || this.cntAged()) };
    },
  });

  GifOS.meshMember = Object.freeze({});
  if (isNode) module.exports = GifOS.meshMember;
})(typeof window !== 'undefined' ? window : globalThis);
