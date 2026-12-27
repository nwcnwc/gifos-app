/*
 * turn.js: the pure choices of a relayed connection between two parts of a meeting whose networks cannot
 * connect (C++: mesh_turn.inc). A relayed connection is the last resort, after a direct connection and a path
 * through a friend have both failed (typically a corporate or school firewall). It joins two rooms of one meeting,
 * each end one more child of the other. Its media stays end-to-end encrypted: the relay server cannot read it.
 * Without a subscriber's vouch it carries everything except video.
 *   turnClients       which end uses the relay server (never both, unless both are blocked)
 *   turnSessionBytes  what one relayed connection may carry per tick and direction
 *   turnVideoBytes    the video a vouched connection carries when the server is busy (0: paused)
 *   turnVouchOrder    which connection gets video first when subscribers vouch for fewer than there are
 * The life of such a connection is decided here too, from facts the caller hands in (a clock in its own unit, what one
 * end knows), so each decision is written once:
 *   waitSpan, waitDue, waitRefused   a refused ask waits longer each time while nothing it named has changed
 *   waitJitter             a newcomer's wait is longer by a share fixed per seat and refusal
 *   headWaited             has the head of a room waited out every direct and friend path to another room
 *   probeNext              which pair of seats of the two rooms tries a direct connection next, and when the next try is
 *   vouchHold              a connection that loses its vouch keeps video for a grace time
 *   pathBetter             the spare path is the better one: the two change places
 *   endHolds, pipeLost     who may hold an end, and when an end is lost
 *   standbyEnd, standbyPair, standbyStands   the sweep: which pair of seats of the two rooms holds the spare path
 *   takeoverOk             may the spare path take a lost pipe over
 * Layer: Seat laws.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  const C_ = isNode ? require('./consts.js') : GifOS.meshConsts;
  const K = C_.consts;
  const H = isNode ? require('./hash.js') : GifOS.meshHash;
  const { GT_BLOCKED } = C_.enums;

  // C++: mesh_turn.inc:turnClients   (1 the opener, 2 the target, 3 both: the blocked end is the client)
  function turnClients(kindA, kindB) { const ba = kindA === GT_BLOCKED, bb = kindB === GT_BLOCKED; if (ba && bb) return 3; if (bb) return 2; return 1; }
  // C++: mesh_turn.inc:turnSessionBytes   (what the page sends, held to the free limit when nobody vouches for the connection)
  function turnSessionBytes(vouched, standby, greedy) {
    if (standby) return K.TURN_KEEP_BYTES;
    const want = K.TURN_BASE_BYTES + ((vouched || greedy) ? K.TURN_VIDEO_BYTES : 0);
    if (!vouched && want > K.TURN_FREE_CLAMP) return K.TURN_FREE_CLAMP; return want;
  }
  // C++: mesh_turn.inc:turnVideoBytes   (everything else first, video takes the rest; below the lowest step video pauses)
  function turnVideoBytes(pct) {
    const budget = Math.trunc((K.TURN_BASE_BYTES + K.TURN_VIDEO_BYTES) * pct / 100);
    let v = budget - K.TURN_BASE_BYTES; if (v > K.TURN_VIDEO_BYTES) v = K.TURN_VIDEO_BYTES;
    return v >= K.TURN_VIDEO_MIN_BYTES ? v : 0;
  }
  // C++: mesh_turn.inc:turnVouchOrder   (does x come before y: on the stage first, then the lower seat, then the older connection)
  function turnVouchOrder(stageX, cellX, serialX, stageY, cellY, serialY) { if (stageX !== stageY) return stageX; if (cellX !== cellY) return cellX < cellY; return serialX < serialY; }

  // ---- the life of a relayed connection (a pipe) and its spare path (its standby) --------------------------------
  // Times are in the caller's unit (the room's ticks, or milliseconds): every span is handed in.

  // C++: mesh_turn.inc:SubWait   (at: when the ask was last refused, -1: never; x: the wait it set, in retries; why: the answer's kind; sees: what the asker saw then)
  function waitNew() { return { at: -1, x: 0, why: 0, sees: 0 }; }
  // C++: mesh_turn.inc:subDue   (a first ask never waits; a refused one waits `retry` x its count while the asker sees nothing change, else `retry`, from the refusal it holds)
  function waitSpan(W, sees, retry) { return retry * (sees === W.sees ? W.x : 1); }
  function waitDue(W, sees, now, retry) { return W.at < 0 || now >= W.at + waitSpan(W, sees, retry); }
  // C++: mesh_turn.inc:subRefused   (refused again with nothing changed and the same kind of answer: twice the wait, up to TURN_RETRY_MAX_X)
  // C++: mesh_turn.inc:subDueJ   (SUB.2.5: a newcomer's wait is longer by up to a quarter of it, fixed per seat and refusal, so pages refused in one burst do not ask again in one beat. key: the seat's number; at: the refusal)
  function waitJitter(key, at, span) { return H.fmix32(H.hmixId(H.hmixId(H.H_INIT, key), at)) % (Math.trunc(span / 4) + 1); }
  function waitRefused(W, sees, why, now) { W.x = (W.at >= 0 && sees === W.sees && why === W.why) ? Math.min(2 * W.x, K.TURN_RETRY_MAX_X) : 1; W.at = now; W.why = why; W.sees = sees; }

  // C++: mesh_turn.inc:turnWaited   (H: { since, seen: Map greeter -> first held as foreign }; F: the foreign greeters nothing reaches)
  // f: now; wait, ask, merge (spans: the whole wait, one dial's direct verdict, how long an entry ask's verdict holds);
  //    all18: every greeter of F is on a network mine cannot meet, and the door has answered my own seating knock;
  //    own: my network blocks direct connections and my own probe says so (the wait is then kept per greeter);
  //    friends: I hold a connection to a peer on another network (its probe needs the whole wait);
  //    judged: the list I judge is the door's answer to my own seating knock;
  //    askedAt(g): when my entry's door ask to g went out (undefined: never); doorNet0(g): the door says g's network and mine never meet;
  //    epOf(g): the founding time of g's room as the door lists it (-1: not said).
  function headWaited(H, F, f) {
    if (f.all18) return true;
    if (!f.own) return f.now - H.since >= f.wait;
    for (const g of Array.from(H.seen.keys())) if (F.indexOf(g) < 0) H.seen.delete(g);
    const credit = !f.friends && f.judged;
    const due = (g) => { let d = H.seen.get(g) + f.wait; if (credit) { const a = f.askedAt(g); if (a !== undefined && a !== null && f.now - a <= f.merge) d = Math.min(d, a + f.ask); if (f.doorNet0(g)) d = H.seen.get(g); } return d; };
    let ok = true; const ep = new Set();
    for (const g of F) { if (!H.seen.has(g)) H.seen.set(g, f.now); if (f.now < due(g)) ok = false; else { const e = f.epOf(g); if (e >= 0) ep.add(e); } }
    if (!ok) { ok = true; for (const g of F) { const e = f.epOf(g); if (e >= 0 && ep.has(e)) continue; if (f.now < due(g)) { ok = false; break; } } }   // one verdict per room: a room one of whose greeters has its verdict is not held back by another of its greeters
    return ok;
  }

  // C++: mesh_turn.inc:SubPr   (one pipe's rounds. q, y: the try in flight, null: none; seat: whose turn is next; turn: seat -> its turns so far;
  // n: tries since the last change; fails: failed since then; x: the wait in retries; first: a seat to try first, null: none)
  function probeNew() { return { nextAt: -1, sentAt: -1, x: 1, q: null, y: null, seat: 0, fails: 0, n: 0, first: null, sees: 0, turn: new Map() }; }
  // C++: mesh_turn.inc:subProbeTick (pick)   (A, Z: the seats of my side and of the far side. f.known(q, y): the pair is known to reach, or is passed over;
  // f.holds(q, y): the pair holds a path of this pipe; f.looks(q, y): that path can be tried in place. freeOnly: only pairs that hold no path)
  function probePick(P, A, Z, f, freeOnly, turn) {
    let op = 0, xq = null, xy = null, xs = -1;
    for (let k = 0; k < A.length; k++) {
      const si = (P.seat + k) % A.length, q = A[si], t0 = turn.has(q) ? turn.get(q) : 0;
      for (let j = 0; j < Z.length; j++) {
        const y = Z[(si + t0 + j) % Z.length]; if (q === y || f.known(q, y)) continue; if (f.holds(q, y) && (freeOnly || !f.looks(q, y))) continue; op++;
        if (xq === null || (P.first !== null && xq !== P.first && xy !== P.first && (q === P.first || y === P.first))) { if (xq !== null) turn.set(xq, turn.get(xq) - 1); xq = q; xy = y; xs = si; turn.set(q, t0 + j + 1); }
      }
    }
    return { op, xq, xy, xs };
  }
  // C++: mesh_turn.inc:subProbeTick (the next try)   (f also: now; ask, retry: the spans of one direct verdict and of one retry.)
  // Each seat of my side in turn, each walking the far seats. In the first turns after a change (one a seat of the bigger side) the pairs that hold
  // no path go first. After those turns one try a retry, and the wait doubles once every pair left has failed. Returns { q, y } to try now, or null.
  function probeNext(P, A, Z, f) {
    if (f.now < P.nextAt || !A.length || !Z.length) return null;
    let open = 0, pq = null, py = null, ps = -1;
    { const T = new Map(P.turn), r = probePick(P, A, Z, f, false, T); open = r.op; pq = r.xq; py = r.xy; ps = r.xs; let freeFirst = false;
      if (pq !== null && P.n < Math.max(A.length, Z.length)) { const F = new Map(P.turn), g = probePick(P, A, Z, f, true, F); if (g.xq !== null) { P.turn = F; pq = g.xq; py = g.xy; ps = g.xs; freeFirst = true; } }
      if (!freeFirst) P.turn = T; }
    P.first = null;
    if (pq === null) return null;
    if (P.fails >= open) { P.x = Math.min(2 * P.x, K.TURN_RETRY_MAX_X); P.fails = 0; }
    P.q = pq; P.y = py; P.sentAt = f.now; P.seat = (ps + 1) % A.length; P.n++;
    P.nextAt = f.now + (P.n < Math.max(A.length, Z.length) ? f.ask : f.retry * P.x);
    return { q: pq, y: py };
  }

  // C++: mesh_turn.inc:turnVouch (one connection)   (served: the pool reaches this connection; has, lostAt: it has video now, and since when without a vouch, -1: vouched)
  // → { video, lostAt, fell }: a connection that loses its vouch keeps video for `grace`, then falls back to none.
  function vouchHold(has, lostAt, served, now, grace) {
    if (served) return { video: true, lostAt: -1, fell: false };
    if (!has) return { video: false, lostAt, fell: false };
    if (lostAt < 0) lostAt = now;
    if (now - lostAt >= grace) return { video: false, lostAt: -1, fell: true };
    return { video: true, lostAt, fell: false };
  }

  // C++: mesh_turn.inc:turnTick (the sweep's first rule)   (B the pipe's path, S its spare: { up, direct }. A path that is up before one that is not, direct before relayed)
  function pathBetter(B, S) { return !!S.up && (!B.up || (!B.direct && !!S.direct)); }

  // C++: mesh_turn.inc:subEndOk   (who holds an end: a seat of Section 1; the opener of a room still opening is on its way to that room's first seat)
  // e: { s1, there (its page runs), seated }; opening: it opened this pipe (no spare) for a room that is still opening
  function endHolds(e, opening) { return !!e.s1 || (!!opening && !!e.there && !e.seated); }
  // C++: mesh_turn.inc:subLost   (when an end is lost. No page knows a death: an end that is there and may hold the end no more gives the pipe up;
  // an end that left or stopped is lost when the other end's connection to it is no longer up, or when the spare path's seat on its side no longer holds it in its view)
  // f(k), k 0 or 1: there(k) end k's page runs; holds(k) it may hold the end; pc(k) the other end's connection to it is up;
  //    seen(k) the spare path's seat on its side still holds it (true with no such seat)
  function pipeLost(B, f) {
    if (B.standby || !B.up) return !f.holds(0) || !f.holds(1);
    for (let k = 0; k < 2; k++) {
      if (f.there(k)) { if (!f.holds(k)) return true; continue; }
      if (f.holds(1 - k) && !f.pc(k)) return true;
      if (!f.seen(k)) return true;
    }
    return false;
  }

  // ---- THE SWEEP (TURN.7, TURN.9, SUB.7, SUB.8): which pair should stand by ------------------------------------------
  // C++: mesh_turn.inc:subStandbyEnd   (SUB.7 the spare path's end on e's side: another capable Section-1 row head of e's room, the least loaded;
  // a room with one row head: the next seat of e's row, then the rest of Section 1; a room of one seat: e itself.
  // cands: the other Section-1 seats of e's room as e's own view holds them, in that order (the row heads by row, the seats of e's row, the rest by
  // row and column), each { id, head, capable, pipes, standbys, rides, hangs }: a row head's device and the paths the seat already ends;
  // rides: the seat is itself in the room over a relayed link; hangs: that way in runs through e, so it is no second way for e (SUB.7.4))
  // SUB.7.3 THE SPARE PATH'S END HAS ROOM: the spare becomes the pipe when the pipe is lost, so a seat with a free end comes before one that
  // holds two (it would hold three), and a plain seat before one that rides.
  function standbyEnd(e, notX, cands) {
    for (let p = 0; p < 4; p++) {
      const full = p > 1, plain = !(p & 1); const ok = (c) => c.id !== e && c.id !== notX && !(plain && c.rides) && !c.hangs && c.standbys < 2 && (full || c.pipes < 2);
      let best = null, bn = 0;
      for (const c of cands) { if (!c.head || !c.capable || !ok(c)) continue; const n = c.pipes + c.standbys; if (best === null || n < bn) { best = c.id; bn = n; } }
      if (best !== null) return best;
      for (const c of cands) if (!c.head && ok(c)) return c.id;
    }
    return e;
  }
  // C++: mesh_turn.inc:sub13Friend   (SUB.13.14: a free friend takes the seat link's pair. seats: the Section-1 seats of my door in my own view, in
  // cell order, each { id, capable, direct, conns }: direct is my own pc to it open on a direct pair (no relay, no TURN link or standby), conns the
  // pid list of its last status beat (null: none heard). me, far: the seat link's two ends. The first seat that is neither end, is capable, direct,
  // and names far among its connections; else null)
  function seatFriend(me, far, seats) {
    for (const s of seats || []) if (s && s.id !== me && s.id !== far && s.capable && s.direct && Array.isArray(s.conns) && s.conns.indexOf(far) >= 0) return s.id;
    return null;
  }
  // C++: mesh_turn.inc:turnTick (the sweep's pick)   (B: the pipe { a, b, direct }; A, Z: the Section-1 seats of its two sides, each end first;
  // f.known(x, y): a try found that pair reaches without a relay; f.endA(), f.endB(): standbyEnd for each side.
  // (1) a pair known to reach, sharing the fewest seats with the pipe; (2) with none, or beside a direct pipe when that pair shares a seat with it:
  // the pair that shares the fewest seats, direct before relayed. → { a, b, sh, dir } (sh: the seats it shares with the pipe; dir: a direct pair), or null: none)
  function standbyPair(B, A, Z, f) {
    let a2 = null, b2 = null, sh = 3, dir = false;
    for (const x of A) for (const y of Z) if ((x !== B.a || y !== B.b) && f.known(x, y)) { const s = (x === B.a ? 1 : 0) + (y === B.b ? 1 : 0); if (s < sh) { a2 = x; b2 = y; sh = s; dir = true; } }
    if (!dir || (B.direct && sh > 0)) { const ta = f.endA(), tb = f.endB(), ts = (ta === B.a ? 1 : 0) + (tb === B.b ? 1 : 0); if (ts < 2 && ta !== tb && (!dir || ts < sh)) { a2 = ta; b2 = tb; sh = ts; dir = false; } }
    return a2 === null ? null : { a: a2, b: b2, sh, dir };
  }
  // C++: mesh_turn.inc:turnTick (the sweep, "the standby stands where it should")   (S: the spare path { a, b, direct }; want: standbyPair's answer.
  // One that shares an end with its pipe is stood again on other seats once there are some. SUB.7.3: third(x, y): at a takeover that pair would
  // give a seat its third pipe; a spare path on such a pair stands again once the pick has room.)
  function standbyStands(S, B, want, third) { return !!want && !!S.direct === !!want.dir && (S.a === B.a ? 1 : 0) + (S.b === B.b ? 1 : 0) <= want.sh && !(third && third(S.a, S.b) && !third(want.a, want.b)); }
  // C++: mesh_turn.inc:turnClose (TURN.8, SUB.7)   (a pipe is lost: its spare path is the pipe in that tick when it is up and both its seats hold a Section-1 cell; else it closes with the pipe)
  function takeoverOk(S, s1a, s1b) { return !!S.up && !!s1a && !!s1b; }

  const api = Object.freeze({ turnClients, turnSessionBytes, turnVideoBytes, turnVouchOrder,
    waitNew, waitSpan, waitDue, waitRefused, waitJitter, headWaited, probeNew, probePick, probeNext, vouchHold, pathBetter, endHolds, pipeLost, standbyEnd, standbyPair, standbyStands, takeoverOk, seatFriend });
  if (isNode) module.exports = api; else GifOS.meshTurn = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
