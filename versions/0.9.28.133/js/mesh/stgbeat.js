/*
 * stgbeat.js: LAW STG.1, the stage beat (C++: mesh_stgbeat.inc). Layer: Seat laws.
 * A seat on the stage says its feed is there with a
 * beat its identity key signs; every seat that takes a beat passes it on once, over its beat targets (SUB.9.4) except
 * the seat it came from, so the beat reaches every seat a path of held open pairs reaches. Every seat runs this rule,
 * whatever its media plane: passing the beat on is a mesh duty.
 *
 * The functions are pure and keep no clock of their own: the caller hands its time (`now`) and the windows in the
 * same unit (`w = { stale, seen, forget }`: ticks in the laws, milliseconds on a page). A table is a Map from a stager's
 * key to its entry { seen: the latest values taken, at: when the latest was taken, newest: the newest stager clock }.
 * `b` is the beat's value as signed (what a replay repeats); `t` is the stager's clock read from it.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;

  // C++: mesh_stgbeat.inc:stgLive   (heard within the stale window: strict on both sides, as stgStale is)
  const stgLive = (e, now, w) => e.at > 0 && now - e.at < w.stale;
  // C++: mesh_stgbeat.inc:stgOld   STG.1.2: a beat whose stager clock is behind the newest taken by more than the stale
  // window, while that stager is live here, says nothing new: dropped before any check, never passed on.
  const stgOld = (e, t, now, w) => !!e && e.newest > 0 && stgLive(e, now, w) && t < e.newest - w.stale;
  // A value this table already holds for the key (a replay or a second copy).
  const stgSeen = (tab, key, b) => { const e = tab.get(key); return !!e && e.seen.indexOf(b) >= 0; };
  // Worth checking at all: not held, not old (the caller verifies the signature only then).
  const stgWanted = (tab, key, b, t, now, w) => !stgSeen(tab, key, b) && !stgOld(tab.get(key), t, now, w);

  // C++: mesh_stgbeat.inc:stgTake   STG.1.2: take the beat (true) or not (false). Taking notes the value, the arrival and
  // the newest stager clock; a stager that was not live here re-bases its mark to this value (a clock that stepped back
  // recovers once the feed has gone stale, and a page draining old beats passes each one on once, in order).
  function stgTake(tab, key, b, t, now, w) {
    let e = tab.get(key); if (!e) { e = { seen: [], at: 0, newest: 0 }; tab.set(key, e); }
    if (e.seen.indexOf(b) >= 0 || stgOld(e, t, now, w)) return false;
    const live = stgLive(e, now, w);
    e.seen.push(b); if (e.seen.length > w.seen) e.seen.shift();
    e.at = now; if (t > e.newest || !live) e.newest = t;
    return true;
  }

  // C++: mesh_stgbeat.inc:stgStale   STG.1.4: heard once, and not within the stale window. A stager never heard is not stale.
  const stgStale = (tab, key, now, w) => { const e = tab.get(key); return !!e && now - e.at > w.stale; };

  // C++: mesh_stgbeat.inc:stgForget   STG.1.4: a stager unheard for the forget window is dropped from the table.
  function stgForget(tab, now, w) { for (const [k, e] of Array.from(tab)) if (now - e.at > w.forget) tab.delete(k); }

  // STG.1.3: where a beat goes on: my beat targets, except the seat it came from (null for my own beat).
  const stgTargets = (targets, from) => targets.filter((p) => p !== from);

  const api = Object.freeze({ stgLive, stgOld, stgSeen, stgWanted, stgTake, stgStale, stgForget, stgTargets });
  if (isNode) module.exports = api; else GifOS.meshStgBeat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
