/*
 * member.js: LAW M, one member state (C++: mesh_member.inc). Methods only, added to the Seat.
 * The cell verdict (occ, translost, the lease, D5) stays cell-keyed. The member state is id-keyed:
 * live, late, or gone. The word tables live next to DEATH_WHY in seat.js, as they do in mesh.cpp.
 *
 * PROOF_IN("heard") is the taped input, the same shape as absence's PROOF_IN("absence"). The harness
 * writes no per-seat tapes (frames.jsonl and hash.jsonl only). heardFab is the replay of that input,
 * the way absence() is the replay of a frozen gap.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const req = (f, g) => (isNode ? require(f) : GifOS[g]);
  const seatM = req('./seat.js', 'meshSeat');
  const C_ = req('./consts.js', 'meshConsts');
  const { Seat, DEATH_WHY, MWHY, MSN, mwVoidable, MW_TLCLOSED, MW_KICK, MW_CELL, MW_SILENT, MS_LIVE, MS_LATE, MS_GONE } = seatM;
  const K = C_.consts;

  Seat.unit('mesh_member.inc', {
    // C++: mesh_member.inc:Seat::heardFab
    heardFab(x) { if (this.dead) return; this.mHeardNote(x); },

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
      this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x);
    },

    // C++: mesh_member.inc:Seat::mWord
    mWord(x, code, since) {
      if (x < 0 || x === this.id) return;
      { const w = this.mWhy.get(x); if (w !== undefined && !mwVoidable(w) && mwVoidable(code)) return; }   // a positive word stands over a later silence word
      if (this.mWhy.size >= 256 && !this.mWhy.has(x)) {
        let o = -1, oa = 0; for (const [k, v] of this.mAt) if (o < 0 || v < oa) { o = k; oa = v; }
        if (o >= 0) { this.mWhy.delete(o); this.mSince.delete(o); this.mAt.delete(o); }
      }
      this.mWhy.set(x, code); this.mSince.set(x, since); this.mAt.set(x, this.TICK);
      if (mwVoidable(code)) this.mVoidTry(x);   // heard after the silence began, before the verdict: void at once (the 3a shape)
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
      this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x);
    },

    // C++: mesh_member.inc:Seat::mAbsence
    mAbsence(n) {
      for (const [k, v] of this.mHeard) this.mHeard.set(k, v - n);
      for (const [k, v] of this.mSince) this.mSince.set(k, v - n);
      for (const [k, v] of this.mAt) this.mAt.set(k, v - n);
    },

    // C++: mesh_member.inc:Seat::mState
    // The C++ out-parameter why is returned with the state.
    mState(x, inOcc, k) {
      let why = -1;
      if (this.vban.size && this.kBanned(x)) { why = MW_KICK; return { st: MS_GONE, why }; }
      { const w = this.mWhy.get(x); if (w !== undefined) { why = w; return { st: MS_GONE, why }; } }
      if (inOcc && !(this.hasCoord && this.state === 3 && this.ownedLinkCell(k))) { why = MW_CELL; return { st: MS_LIVE, why }; }   // a cell of my view I am not linked to: the Seat vouches
      const lk = inOcc ? this.live.get(k) : undefined;
      const h = this.mHeard.get(x);
      if (h === undefined && lk === undefined) return { st: 0, why };   // no evidence and no cell: not a member of my view
      let hh = h !== undefined ? h : lk; if (lk !== undefined && lk > hh) hh = lk;
      let fl = hh; if (this.backAt > fl) fl = this.backAt; if (this.seatedAt > fl) fl = this.seatedAt; if (this.deafFloor > fl) fl = this.deafFloor;
      if (this.TICK - fl <= K.MEMBER_LIVE_T) return { st: MS_LIVE, why };
      if (inOcc) return { st: MS_LATE, why };
      why = MW_SILENT; return { st: MS_GONE, why };
    },

    // C++: mesh_member.inc:Seat::memberTick
    memberTick() {
      if (!this.occ.size && !this.mSt.size) return;
      const at = new Map(); for (const [k, v] of this.occ) if (v >= 0 && v !== this.id && !at.has(v)) at.set(v, k);
      const xs = []; for (const x of at.keys()) xs.push(x); for (const x of this.mSt.keys()) xs.push(x);
      xs.sort((a, b) => a - b);
      const uniq = []; for (let i = 0; i < xs.length; i++) if (i === 0 || xs[i] !== xs[i - 1]) uniq.push(xs[i]);
      for (const x of uniq) {
        const inn = at.has(x); const cell = inn ? at.get(x) : 0;
        { const h = this.mHeard.get(x); if (h !== undefined && !inn && this.TICK - h > K.LEASE_T) this.mHeard.delete(x); }
        { const w = this.mAt.get(x); if (w !== undefined && !inn && this.TICK - w > K.LEASE_T) { this.mWhy.delete(x); this.mSince.delete(x); this.mAt.delete(x); } }   // a word outlives the lease only while my view still names x
        if (inn) { if (this.mWhy.has(x)) { const l = this.live.get(cell); if (!this.mAt.has(x)) this.mAt.set(x, 0); if (l !== undefined && l >= this.mAt.get(x) + 2) this.mLift(x, l); } }   // a newer stay: x heard first-hand in a cell of my view after its word
        const r = this.mState(x, inn, cell);
        const was = this.mSt.has(x) ? this.mSt.get(x) : 0;
        if (r.st === was) continue;
        this.trace('MSTATE', this.id, this.hasCoord ? this.coord : null, 'x=%d %s->%s why=%s', x, MSN[was], MSN[r.st], r.why >= 0 ? MWHY[r.why] : '-');
        if (r.st) this.mSt.set(x, r.st); else this.mSt.delete(x);
      }
      if (this.mHeard.size > 1024) { for (const [k, v] of this.mHeard) if (!this.mSt.has(k) && this.TICK - v > K.MEMBER_LIVE_T) this.mHeard.delete(k); }   // stamps of seats never placed in my view (a door's knockers)
    },
  });

  GifOS.meshMember = Object.freeze({});
  if (isNode) module.exports = GifOS.meshMember;
})(typeof window !== 'undefined' ? window : globalThis);
