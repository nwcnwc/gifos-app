/*
 * GifOS media layer: THE EXPLICIT-CONTENT CHECK, one module for every media plane (the browser plane, the Node plane, and
 * any plane to come: a camera, a native app). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Media plane.
 *
 * The core decides where a check is required (xvRequired: the outgoing half by the room's rules, the incoming half by the
 * viewer's setting, only for video that leaves the seat) and what a trip or a can't-check does to every picture (xvSet,
 * xvCantSet, xvHeld, blurHold). The check library (js/gifos-explicit.js) holds the models, the chain, the tracker and the
 * sampling loop, and loads the models only at a running loop's first picture and drops them XV_UNLOAD_MS after the last
 * loop stopped or had no picture. THIS MODULE is everything between: it runs the loop only while a check is required, says
 * whether this seat can check at all (FAIL CLOSED, XVCLOSED: no library, no runtime, no model runner, a picture it cannot
 * decode = cannot check), reports each trip, lift and can't-check edge to the core, re-blurs the faces this seat rolls into
 * the packs it sends, and stands a held picture in for the plane's own picture while the core holds it.
 *
 * A plane supplies only an ADAPTER (the names in GifOS.xvCheck.ADAPTER; a plane without one of them does not start):
 *   engine(V)            '' when this seat can run the check, else why not ('engine'): the browser's runtime support, the
 *                        Node seat's model runner and a decoder for its own picture's codec
 *   watchOpts()          the loop's host options ({} on a page; the Node seat: its model runner as the backend, the phone
 *                        cadence, no change sense)
 *   sources()            the pictures to check now [{ id, el | track, slow }], under the core's xvRequired
 *   streamBlur(id, held) a picture this plane found only by its stream (not a seat's tile): blur it in place; true when id was one
 *   streamHold(hold, tripped)  every such picture held (can't-check) or let go unless tripped(id)
 *   packBlur()           set again each face this seat rolls into a pack, at the level the core gives it now
 *   sdBig()              the Stadium this seat shows is too small per person to check (no check required there)
 *   edge()               after any edge the plane must act on now (the Node plane reconciles its senders)
 *   heldPicture(src, isSent)  what leaves in place of my picture while the core holds it: a track, or null when the plane's
 *                        own blur carries it (a page's blur pipe sends it at Max)
 *
 *   GifOS.xvCheck.make(C, adapter) -> { sync(on), state(), elHeld(el), held(src, isSent) }
 *     C: the core's names (xvRequired, xvSet, xvCantSet, clog). sync(on): the core's xvTick, each beat (on = a check is
 *     required here now). state(): the loop's stats for tests. elHeld(el): what the loop says of the picture el shows (null:
 *     not looked at yet) for frames that leave the seat (an agent's video.in). held(src, isSent): the held picture.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const ADAPTER = ['engine', 'watchOpts', 'sources', 'streamBlur', 'streamHold', 'packBlur', 'sdBig', 'edge', 'heldPicture'];

  function make(C, a) {
    const missing = ADAPTER.filter((k) => !a || typeof a[k] !== 'function');
    if (missing.length) throw new Error('GifOS media: the explicit-content check needs the plane\'s ' + missing.join(', '));
    const call = (f, ...x) => { try { return f(...x); } catch (e) { return undefined; } };
    const log = (line) => { try { C.clog(line); } catch (e) {} };
    let watch = null, cantNow = '', engineSaid = false;
    // this seat cannot check and its incoming half is required: every picture found only by its stream is held too
    const cantIn = () => { try { return !!cantNow && !!C.xvRequired().in; } catch (e) { return true; } };
    function onChange(id, tripped, why, kind, proving) {
      if (call(a.streamBlur, id, !!tripped || cantIn()) === true) return;
      try { C.xvSet(id, tripped, why, kind, !!proving); } catch (e) {}
      call(a.packBlur); call(a.edge);
    }
    // a held picture's first proof decided (found, or proven again): the hold is unchanged, only its words (BLURWHY2)
    function onProve(id, proving, why) {
      if (call(a.streamBlur, id, true) === true) return;   // a picture found only by its stream: held in place, the core never held it
      try { C.xvSet(id, true, why, 'unsafe', !!proving); } catch (e) {}
    }
    function onAble(why) {
      cantNow = why;
      try { C.xvCantSet(why); } catch (e) {}
      call(a.packBlur); call(a.edge);
    }
    function stop() { if (!watch) return; const w = watch; watch = null; w.stop(); }
    function sync(on) {
      const E = GifOS.explicit, V = E && E.video;
      // CAN THIS SEAT CHECK (XVCLOSED): no library, or the plane says its seat cannot run the check
      let engine = '';
      try { engine = !V || typeof V.watch !== 'function' ? 'engine' : String(a.engine(V) || ''); } catch (e) { engine = 'engine'; }
      if (engine) stop();
      if (on && !watch && !engine) watch = V.watch(Object.assign({ sources: a.sources, onChange, onProve, onAble, log }, call(a.watchOpts) || {}));
      else if (!on) stop();
      const big = !!call(a.sdBig);
      if (engine) cantNow = engine;
      // undefined: the loop's own word stands; a seat that could not check and now can starts over (its loop says the rest)
      try { C.xvCantSet(engine || (engineSaid ? '' : undefined), big); } catch (e) {}
      if (!engine && engineSaid) cantNow = '';
      engineSaid = !!engine;
      call(a.packBlur);   // a face rolled into a pack follows the outgoing half and this seat's check as they are now
      call(a.streamHold, !!on && cantIn(), (id) => !!(watch && watch.tripped(id)));
    }
    return {
      sync,
      state: () => (watch ? { stats: watch.stats(), pics: watch.state(), able: watch.able() } : null),
      elHeld: (el) => (watch && typeof watch.lookOf === 'function' ? watch.lookOf(el) : null),
      held: (src, isSent) => call(a.heldPicture, src, isSent) || null,
    };
  }

  GifOS.xvCheck = { ADAPTER, make };
})(typeof window !== 'undefined' ? window : globalThis);
