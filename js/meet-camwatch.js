/*
 * meet-camwatch.js — Camera watch: a camera seat that looks after a place, and a watcher seat that keeps an eye on it.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved. Layer: Core (app policy). No DOM.
 *
 * Both are ordinary seats of an ordinary meeting. Nothing here adds a link, a server call or a mesh rule.
 *
 *   CAMERA MODE (#camera=1)  a seat whose camera watches a place: a room camera, a body-worn phone. While its camera is
 *                            on it looks at its own picture on this device (how much changed, how dark it is; the phone's
 *                            motion sensor where there is one) and decides here, on the device, what it saw: movement,
 *                            a possible fall, no movement for a long time, no picture. Nothing it looks at is sent to
 *                            any server to decide. What it decided rides its own status beat (`cw`), like a raised hand.
 *                            It answers a watcher's thumbnail ask with a small still of what it already sends, blurred
 *                            the way it sends its video.
 *   WATCH MODE (#watch=1)    a seat that watches cameras (GifOS Monitor). It brings no camera and no microphone. It asks
 *                            every camera it has not opened to PARK the video it sends here (the 'vis' park every hidden
 *                            tab already asks for) and to send a still every few seconds instead, so a wall of rooms costs
 *                            a few kB a second. Opening a camera lifts the park: full video, at once. Listening, talking
 *                            and the record trigger are the seat's own controls. Every person whose camera is on is a
 *                            tile on the wall, not only camera seats: an ORDINARY SEAT the watcher parked answers its still
 *                            ask the same way (what its video wears, nothing else: no look, no alarm), and the meeting
 *                            tells everyone a Monitor is watching (the watcher's status says mon: 1).
 *
 * THE ALARM is one word in the camera's own status (`cw.al`): every watcher, the Monitor wall, a late joiner and the
 * camera's own screen read that one word. The camera asks on its own screen first ("Are you OK?", CAM_ASK_MS); unanswered,
 * it rings (the host's Doorbell), escalates and re-rings on the table's waits until someone acknowledges. An acknowledgement
 * is the acker's own status word (`cwa`); the camera copies who and when into `cw.al`, so everyone sees one truth. The
 * alarm is kept on the device, so a reload carries on with it.
 *
 * A PERSON, NOT THE PICTURE: where the device can run the pose model (js/meet-pose.js), the camera finds the person's
 * joints in its own picture on this device and decides a fall or no movement from the person, so a television, a fan or a
 * pet does not reset the inactivity clock and sitting down hard is not a fall. The joints never leave the device. Where
 * the model cannot run, the status says so (`cw.pose: 0`) and the picture-change rules below decide alone.
 *
 * THE RECORD TRIGGER is the meeting's own (js/meet-bodycam.js): a seat's recording notice (status `rec`) turning on starts
 * recording on every bodycam seat in the meeting. A watcher's Record starts this seat's own meeting recorder, so its notice
 * goes on for everyone and every bodycam camera in that meeting records on its own device. No second trigger exists.
 *
 * The page's core builds the part with make(host); the pure helpers below are unit-tested on their own.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const VERSION = 2;

  // ---- pure helpers (unit-tested) --------------------------------------------

  // What a camera seat may tell the room it saw. 'dark' = the camera is on but shows nothing (covered, unplugged, black).
  const EVENTS = { motion: 1, fall: 1, still: 1, dark: 1, live: 1 };
  const THUMB_B64_MAX = 24000;   // a 160 px JPEG is 3-8 kB; anything bigger is not a thumbnail

  // A watcher's ask for stills, from its park frame: 0 = none, else the period, kept inside the table's bounds.
  function thumbAsk(v, T) {
    const n = Number(v);
    if (!(n > 0) || !isFinite(n)) return 0;
    const lo = (T && T.CAM_THUMB_MS) || 5000, hi = (T && T.CAM_THUMB_MAX_MS) || 60000;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }

  // A still as it arrives: { at, w, h, t ('jpeg' | 'bmp'), d (base64) } or null. A browser camera sends JPEG; a camera
  // with no image encoder (the Core in Node) sends a small grey BMP of the same size.
  const THUMB_TYPES = { jpeg: 1, bmp: 1 };
  function cleanThumb(m) {
    if (!m || typeof m.d !== 'string' || m.d.length < 16 || m.d.length > THUMB_B64_MAX || !/^[A-Za-z0-9+/]+=*$/.test(m.d)) return null;
    const w = m.w | 0, h = m.h | 0, t = m.t === undefined ? 'jpeg' : m.t;
    if (w < 8 || w > 320 || h < 8 || h > 320 || !THUMB_TYPES[t]) return null;
    return { at: Date.now(), w, h, t, d: m.d };
  }

  // The camera's word in its status: { on:1, m: last movement (its clock, ms), ev: { k, at, n }, dark, pose, al } or null.
  function cleanCw(cw) {
    if (!cw || typeof cw !== 'object' || cw.on !== 1) return null;
    const out = { on: 1, m: Number(cw.m) > 0 ? Number(cw.m) : 0 };
    const ev = cw.ev;
    if (ev && typeof ev === 'object' && EVENTS[ev.k] && Number(ev.at) > 0) out.ev = { k: ev.k, at: Number(ev.at), n: (ev.n | 0) >>> 0 };
    if (cw.dark === 1) out.dark = 1;
    if (cw.pose === 0 || cw.pose === 1) out.pose = cw.pose;
    const al = cleanAl(cw.al);
    if (al) out.al = al;
    return out;
  }

  // ---- the alarm word ------------------------------------------------------------
  // cw.al = { id, k, at, s, by?, byAt?, mv?, mn?, ns? }: id = when it began (the camera's clock, ms; one per alarm), k = what,
  // mn/ns on 'still' only: the inactivity limit in force (minutes) and ns 1 = nobody seen ("Nobody seen for N hours"),
  // s = 'ask' (the camera's own screen asks first) | 'up' (ringing) | 'ok' (cancelled on the camera; nothing rang) | 'ack'.
  const ALARM_KINDS = { fall: 1, still: 1, help: 1, dark: 1 };   // dark rings only where a line item asks for it
  const ALARM_STATES = { ask: 1, up: 1, ok: 1, ack: 1 };
  const NAME_MAX = 64;
  const STILL_MN_MAX = 1440;   // stillMin's own bound (gifos-sub.js GRANT_WORDS)
  function cleanAl(a) {
    if (!a || typeof a !== 'object' || !ALARM_KINDS[a.k] || !ALARM_STATES[a.s]) return null;
    const id = Number(a.id), at = Number(a.at);
    if (!(id > 0) || !(at > 0) || !isFinite(id) || !isFinite(at)) return null;
    const out = { id, k: a.k, at, s: a.s };
    if (a.k === 'still') {   // inactivity: mn = the limit in force (minutes), ns = nobody seen (the pose model saw an empty room)
      const mn = Number(a.mn);
      if (mn > 0 && mn <= STILL_MN_MAX && Math.floor(mn) === mn) out.mn = mn;
      if (a.ns === 1) out.ns = 1;
    }
    if (a.s === 'ack') {
      out.by = typeof a.by === 'string' ? a.by.slice(0, NAME_MAX) : '';
      out.byAt = Number(a.byAt) > 0 ? Number(a.byAt) : 0;
    }
    if (a.mv === 1) out.mv = 1;
    return out;
  }
  // An acknowledgement in the acker's status: { c: camera seat id, id: alarm id } or null.
  function cleanAck(x) {
    if (!x || typeof x !== 'object' || typeof x.c !== 'string' || !x.c || x.c.length > 128) return null;
    const id = Number(x.id); return id > 0 && isFinite(id) ? { c: x.c, id } : null;
  }

  // THE ALARM MACHINE, on the camera device. Pure over its clock and kept state; every call returns what to do:
  //   [{ do: 'ring', tier }, { do: 'audit', kind, f }, { do: 'beat' }, { do: 'save' }]
  //   tier 1 = the first people to call (caregivers, family), 2 = the next (dispatch, admin), 0 = everyone.
  // T: CAM_ASK_MS, CAM_ESC_MS, CAM_RERING_MS, CAM_RINGS_MAX, CAM_CLEAR_MS, CAM_AL_KEEP_MS.
  function alarmMachine(T, kept) {
    let a = kept && cleanAl(kept) ? Object.assign({}, kept) : null;   // + askEnd, r (rounds rung), nextAt, mvAt
    const live = () => !!a && (a.s === 'ask' || a.s === 'up');
    function word() { return a ? cleanAl(a) : null; }
    function ringRound(now, out) {
      a.r = (a.r | 0) + 1; a.rangAt = now;
      if (a.r === 1) { out.push({ do: 'ring', tier: 1 }); a.nextAt = now + T.CAM_ESC_MS; }
      else if (a.r === 2) { out.push({ do: 'ring', tier: 2 }, { do: 'ring', tier: 1 }); a.nextAt = now + T.CAM_RERING_MS; }
      else { out.push({ do: 'ring', tier: 0 }); a.nextAt = now + T.CAM_RERING_MS; }
    }
    function up(now, out) { a.s = 'up'; out.push({ do: 'audit', kind: 'alarm-up', f: { id: a.id, k: a.k } }); ringRound(now, out); out.push({ do: 'beat' }, { do: 'save' }); }
    // New evidence while an alarm is 'up' and unacknowledged (a fall, or Call for help) is never swallowed: the same one
    // alarm re-arms under a new id (a watcher's acknowledgement of the old one cannot silence it), takes the more severe
    // kind, and rings from the first round again. Else after its rounds (or once the person moved) nothing rang again.
    const SEV = { dark: 0, still: 1, fall: 2, help: 3 };
    function rearm(now, k, out) {
      const was = a.id, kk = (SEV[k] | 0) >= (SEV[a.k] | 0) ? k : a.k;
      const n = { id: Math.max(now, (Number(a.id) || 0) + 1), k: kk, at: now, s: 'ask', r: 0 };
      if (kk === 'still' && a.mn > 0) n.mn = a.mn;
      if (kk === 'still' && a.ns === 1) n.ns = 1;
      a = n;
      out.push({ do: 'audit', kind: 'alarm', f: { id: a.id, k: kk, was } });
      up(now, out);
      return out;
    }
    // A rule fired (or the person asked for help). One alarm at a time: a live one is not replaced (an 'up' one re-arms).
    function open(now, k, x) {
      const out = [];
      if (ALARM_KINDS[k] && a && a.s === 'up' && (k === 'fall' || k === 'help')) return rearm(now, k, out);
      if (!ALARM_KINDS[k] || live()) return out;
      a = { id: now, k, at: now, s: 'ask', askEnd: now + T.CAM_ASK_MS, r: 0 };
      if (k === 'still' && x) { if (x.mn > 0) a.mn = Math.round(x.mn); if (x.ns === 1) a.ns = 1; }
      out.push({ do: 'audit', kind: 'alarm', f: { id: a.id, k } });
      if (k === 'help') up(now, out); else out.push({ do: 'beat' }, { do: 'save' });
      return out;
    }
    // The person on the camera's screen: "I'm OK" (only while it asks) or "Call for help" (now).
    function answer(now, v) {
      const out = [];
      if (v === 'help') { if (a && a.s === 'ask') up(now, out); else if (a && a.s === 'up') rearm(now, 'help', out); else if (!live()) return open(now, 'help'); return out; }
      if (v === 'ok' && a && a.s === 'ask') { a.s = 'ok'; a.endAt = now + T.CAM_AL_KEEP_MS; out.push({ do: 'audit', kind: 'alarm-ok', f: { id: a.id } }, { do: 'beat' }, { do: 'save' }); }
      return out;
    }
    // Someone acknowledged (the host checked who, and that they may).
    function ack(now, id, by) {
      const out = [];
      if (!live() || a.id !== id) return out;
      a.s = 'ack'; a.by = String(by || '').slice(0, NAME_MAX); a.byAt = now; a.endAt = now + T.CAM_AL_KEEP_MS; delete a.mv;
      // Phones that were rung learn it was answered (one quiet ring, after the Doorbell's own cool-down since the last one).
      if ((a.r | 0) > 0 && T.ALARM_ACK_RING_MS > 0) a.ackRingAt = Math.max(now, (a.rangAt || 0) + T.ALARM_ACK_RING_MS);
      out.push({ do: 'audit', kind: 'alarm-ack', f: { id: a.id, by: a.by } }, { do: 'beat' }, { do: 'save' });
      return out;
    }
    // Every look: the clock moves on. moving = the person is up and moving now (rings stop after CAM_CLEAR_MS of it).
    function tick(now, moving) {
      const out = [];
      if (!a) return out;
      if (a.s === 'ask' && now >= a.askEnd) up(now, out);
      else if (a.s === 'up') {
        if (moving) { if (!a.mvAt) a.mvAt = now; if (!a.mv && now - a.mvAt >= T.CAM_CLEAR_MS) { a.mv = 1; out.push({ do: 'beat' }, { do: 'save' }); } }
        else a.mvAt = 0;
        if (!a.mv && now >= a.nextAt && (a.r | 0) < T.CAM_RINGS_MAX) { ringRound(now, out); out.push({ do: 'save' }); }
      }
      // The quiet ring after an acknowledgement is its own step: a look due for it and for the word's end does both.
      if (a.s === 'ack' && a.ackRingAt && now >= a.ackRingAt) { a.ackRingAt = 0; out.push({ do: 'ring', tier: 0, ack: 1, al: Object.assign(cleanAl(a) || {}, { r: a.r | 0 }) }, { do: 'save' }); }   // the word as it was: the same look may end it
      if ((a.s === 'ok' || a.s === 'ack') && now >= (a.endAt || 0)) {
        out.push({ do: 'audit', kind: 'alarm-end', f: { id: a.id } }, { do: 'beat' }); a = null; out.push({ do: 'save' });
      }
      return out;
    }
    return { open, answer, ack, tick, word, live, kept: () => (a ? Object.assign({}, a) : null) };
  }

  // ---- the person (pose) ----------------------------------------------------------
  // Thresholds on the joints the pose model finds (17 points: nose, eyes, ears, shoulders 5-6, elbows, wrists, hips 11-12,
  // knees, ankles; x across and y down the picture, 0..1, with a score 0..1).
  //   kpMin    a torso this sure is a person;  kpWeak  this sure is where a person probably is (a body on the floor scores low)
  //   upDeg    torso within this of vertical is upright (standing, walking, sitting)
  //   drop     a fall: the hips end at least this many standing-heights lower than when last upright, and the body is no
  //            taller than `tall` of it (a person walking closer grows); or the body is at most `shrink` as tall with the
  //            hips `shrinkDrop` lower. Sitting down hard drops the hips about 0.3, bending 0.2: under the line.
  //   move     the person moved: their joints shifted this share of their height between two looks
  //   gate     a change in the picture this much over the room's usual (excess) asks for a look at once; with a person seen,
  //   gateBody the change needs only this share of the person's own size (the joint box when last seen upright): a person
  //            far from the camera fills a few percent of the picture, so their fall never changes `gate` of it
  //   edge     a person last seen this close to the picture's edge may simply have walked out
  //   miss     a person seen down and then not found by this many check looks in a row has not got up (a body lying on the
  //            floor is often lost for a look): the check looks again, and after that many it is a fall when they lay inside
  //            the picture
  const POSE = { kpMin: 0.3, kpWeak: 0.15, upDeg: 35, drop: 0.35, tall: 0.8, shrink: 0.5, shrinkDrop: 0.2, move: 0.06, gate: 0.04, gateBody: 0.5, edge: 0.04, run: 6, miss: 2 };
  const TORSO = [5, 6, 11, 12];
  // One look -> { p: 'up' | 'down' | 'low' | 'none', sc, hip: [x,y], h, box: [x0,y0,x1,y1] }. 'low' = a person, not upright,
  // not clearly down. ref = the last upright look ({ hip, h }) or null.
  function posture(kp, ref, P) {
    P = P || POSE;
    if (!Array.isArray(kp) || kp.length < 17) return { p: 'none', sc: 0 };
    const sc = TORSO.reduce((s, i) => s + (Number(kp[i] && kp[i][2]) || 0), 0) / 4;
    if (!(sc >= P.kpWeak)) return { p: 'none', sc };
    const mid = (i, j) => [(kp[i][0] + kp[j][0]) / 2, (kp[i][1] + kp[j][1]) / 2];
    const sh = mid(5, 6), hip = mid(11, 12);
    const ang = Math.atan2(Math.abs(sh[0] - hip[0]), Math.abs(sh[1] - hip[1])) * 180 / Math.PI;
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const k of kp) if (k && k[2] >= P.kpWeak) { x0 = Math.min(x0, k[0]); x1 = Math.max(x1, k[0]); y0 = Math.min(y0, k[1]); y1 = Math.max(y1, k[1]); }
    const h = Math.max(1e-3, y1 - y0), box = [x0, y0, x1, y1];
    const out = { p: 'low', sc, hip, h, box, ang };
    if (ref && ref.h > 0) {
      const drop = (hip[1] - ref.hip[1]) / ref.h, size = h / ref.h;
      out.drop = drop; out.size = size;
      if ((drop >= P.drop && size <= P.tall) || (size <= P.shrink && drop >= P.shrinkDrop)) { out.p = 'down'; return out; }
    }
    if (sc >= P.kpMin && ang <= P.upDeg) out.p = 'up';
    return out;
  }
  // How far the person moved between two looks, in shares of their height (the median shift of the joints both looks see).
  function shift(a, b, P) {
    P = P || POSE;
    if (!a || !b) return 0;
    const d = [];
    for (let i = 0; i < 17; i++) if (a[i] && b[i] && a[i][2] >= P.kpWeak && b[i][2] >= P.kpWeak) d.push(Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]));
    if (d.length < 3) return 1;   // too few joints in common to say it is the same pose
    d.sort((x, y) => x - y);
    return d[d.length >> 1];
  }

  // THE POSE LANE: when to look. Looks cost a share of one processor (CAM_POSE_DUTY_*_PCT): after a look of `cost` ms the
  // lane rests cost x (1/duty - 1). A big change in the picture asks for a run of looks at once (at most one run per
  // CAM_POSE_BURST_GAP_MS), a possible fall asks for its check look, and while anything moved in the last minute or a
  // person was last seen, a look is never further apart than CAM_POSE_GAP_MAX_MS.
  function poseLane(T, phone) {
    const duty = (phone ? T.CAM_POSE_DUTY_PHONE_PCT : T.CAM_POSE_DUTY_DESK_PCT) / 100;
    let freeAt = 0, lastAt = 0, runLeft = 0, runAt = -Infinity, wantAt = 0, spent = 0, since = 0;
    return {
      // ctx: { spike (a big change now), active (moved in the last minute or a person last seen) } -> 'run' | 'want' | 'routine' | ''
      due(now, ctx) {
        if (!since) since = now;
        if (ctx && ctx.spike && now - runAt >= T.CAM_POSE_BURST_GAP_MS) { runAt = now; runLeft = POSE.run; }
        if (runLeft > 0) return 'run';
        if (wantAt && now >= wantAt) return 'want';
        if (now >= freeAt) return 'routine';
        if (ctx && ctx.active && now - lastAt >= T.CAM_POSE_GAP_MAX_MS) return 'routine';
        return '';
      },
      done(now, why, cost) {
        cost = Math.max(1, Number(cost) || 0); spent += cost; lastAt = now;
        if (why === 'run' && runLeft > 0) runLeft--;
        if (why === 'want') wantAt = 0;
        freeAt = now + cost * (1 / duty - 1);
      },
      want(at) { wantAt = wantAt ? Math.min(wantAt, at) : at; },
      duty: (now) => (now > since ? spent / (now - since) : 0),
      cut() { runLeft = 0; },
    };
  }

  // The room's usual change: a picture with a television, a fan or a moving curtain always changes a little. The usual is
  // the low end (20th percentile) of the last half minute of looks; only change over it is the person.
  function usual(n) {
    const win = [], N = n || 60;
    return { add(v) { if (isFinite(v)) { win.push(v); if (win.length > N) win.shift(); } }, get() { if (win.length < 4) return 0; const s = win.slice().sort((a, b) => a - b); return s[Math.floor(s.length * 0.2)]; } };
  }

  // THE CAMERA'S OWN LOOK, decided on the device. feed({ t, score, lum, acc, pose }) -> events [{ k, at }].
  //   score  how much of the picture changed since the last look (0..1, mean absolute difference of a small grey frame)
  //   lum    how bright the picture is (0..1); null when there is no picture
  //   acc    the device's acceleration magnitude in m/s² (with gravity), or null where there is no sensor
  //   pose   a pose look that finished since the last feed: { kp, at } (kp: 17 joints, or null when nobody was found; at: the
  //          time of the frame it looked at, which is when the person was where it says);
  //          null: the model cannot run on this device; undefined: no look finished this time
  // o: { motion, burst, darkLum, stillMs, fallStillMs, fallWinMs, darkMs, gapMs, P } (thresholds and waits; js/timings.js
  //    holds the waits). stillMs 0 = no inactivity alarm.
  function detector(o) {
    o = Object.assign({ motion: 0.02, burst: 0.3, darkLum: 0.04, stillMs: 600000, fallStillMs: 4000, fallWinMs: 3000, darkMs: 5000, gapMs: 15000, P: POSE }, o || {});
    const P = o.P;
    let lastMotion = 0, stillSaid = false, burstAt = 0, burstEnd = 0, freeAt = 0, impactAt = 0, darkSince = 0, darkSaid = false, started = 0, fallSaid = 0;
    let poseOn = false, ref = null, prevKp = null, personAt = 0, cand = null, spikeAt = 0, lastT = 0, upMovingAt = 0, looks = 0;
    const base = usual(60);
    function feed(x) {
      const t = +x.t || 0, out = [];
      if (!started) { started = t; lastMotion = t; }
      const dt = lastT ? t - lastT : 0; lastT = t;
      // No picture: the camera is on but dark for a while (covered, black, a frozen dead source). The inactivity clock
      // stands still while dark: nobody can be judged in a dark room.
      if (x.lum != null && x.lum < o.darkLum) { if (!darkSince) darkSince = t; if (!darkSaid && t - darkSince >= o.darkMs) { darkSaid = true; out.push({ k: 'dark', at: t }); } }
      else if (x.lum != null) { if (darkSaid) out.push({ k: 'live', at: t }); darkSince = 0; darkSaid = false; }
      if (darkSaid && dt > 0) lastMotion = Math.min(t, lastMotion + dt);
      const s = Number(x.score);
      base.add(s);
      const ex = isFinite(s) ? s - base.get() : NaN;
      const gate = poseOn && ref && personSeen(t) ? Math.min(P.gate, P.gateBody * (ref.box[2] - ref.box[0]) * (ref.box[3] - ref.box[1])) : P.gate;
      if (isFinite(ex) && ex >= gate) spikeAt = t;
      if (x.pose === null) poseOn = false;
      else if (x.pose !== undefined) { poseOn = true; onPose(x.pose, x.pose && x.pose.at > 0 && x.pose.at <= t ? x.pose.at : t, out); }   // a look is judged at the time of the frame it saw
      const moving = poseOn ? (isFinite(ex) && ex >= o.motion && !personSeen(t)) : (isFinite(s) && s >= o.motion);
      if (moving) {
        if (t - lastMotion > 2 * o.fallStillMs || stillSaid) out.push({ k: 'motion', at: t });
        lastMotion = t; stillSaid = false;
      }
      if (!poseOn && moving && s >= o.burst) { if (!burstAt || t - burstEnd > o.fallWinMs) burstAt = t; burstEnd = t; }
      // A FALL, from the picture alone (no pose model): a burst of large change (a body dropping through the frame: at
      // least `burst` of the frame in one look, more than a person talking or turning), then stillness for a while.
      if (!poseOn && burstEnd && !moving && t - burstEnd >= o.fallStillMs && t - lastMotion >= o.fallStillMs) {
        if (burstEnd - burstAt <= o.fallWinMs && burstEnd > fallSaid) { fallSaid = burstEnd; out.push({ k: 'fall', at: t }); }
        burstAt = 0; burstEnd = 0;
      }
      // A FALL, from the motion sensor (a worn or carried phone): free fall, an impact within a second, then stillness.
      const a = x.acc == null ? NaN : Number(x.acc);
      if (isFinite(a)) {
        if (a < 3) freeAt = t;
        else if (a > 25 && freeAt && t - freeAt <= 1000) impactAt = t;
        if (impactAt && t - impactAt >= o.fallStillMs && Math.abs(a - 9.8) < 1.5 && impactAt > fallSaid) { fallSaid = impactAt; out.push({ k: 'fall', at: t }); impactAt = 0; freeAt = 0; }
        if (impactAt && t - impactAt > o.fallStillMs + o.fallWinMs) impactAt = 0;
      }
      // NO MOVEMENT for a long time (inactivity), said once per still stretch. An empty room keeps counting: when the pose model
      // runs and sees nobody now, the word says so (ns: "Nobody seen", never "No movement" then).
      if (o.stillMs > 0 && !stillSaid && t - lastMotion >= o.stillMs) { stillSaid = true; out.push(poseOn && !personSeen(t) ? { k: 'still', at: t, ns: 1 } : { k: 'still', at: t }); }
      return out;
    }
    const personSeen = (t) => !!personAt && t - personAt <= o.gapMs;
    // A FALL, from the person: they were upright (no longer ago than the gap between looks may be), the picture changed,
    // and then they are down: hips well below where they stood (or the person is gone from the middle of the room, where
    // nobody walks out of the picture), and they stay there, not moving, for the fall's stillness wait. Sitting down hard
    // ends upright or above the line, and lying down on purpose passes through sitting, which is upright at the bed.
    // The upright reference: no older than the gap between looks may be, or the look just before this one. The lane's
    // longest gap is CAM_POSE_GAP_MAX_MS plus that look's own time (and a tick), so a reference aged exactly by the gap
    // expired on every look at the lane's slowest pace; a look slower than a whole gap is past the lane's duty, hence 2x.
    const refOk = (t) => !!ref && (t - ref.t <= o.gapMs || (ref.n === looks - 1 && t - ref.t <= 2 * o.gapMs));
    const inPicture = (b) => !!b && b[0] > P.edge && b[2] < 1 - P.edge && b[3] < 1 - P.edge;
    function onPose(r, t, out) {
      looks++;
      const kp = r && r.kp;
      const ps = kp ? posture(kp, ref, P) : { p: 'none', sc: 0 };
      if (ps.p !== 'none') {
        if (prevKp && shift(prevKp, kp, P) >= P.move) { lastMotion = t; if (stillSaid) out.push({ k: 'motion', at: t }); stillSaid = false; if (ps.p === 'up') upMovingAt = upMovingAt || t; }
        else upMovingAt = 0;
        personAt = t; prevKp = kp;
      } else { prevKp = null; upMovingAt = 0; }
      if (ps.p === 'up') { ref = { t, hip: ps.hip, h: ps.h, box: ps.box, n: looks }; cand = null; return; }
      if (!cand) {
        if (!refOk(t)) return;
        // Down is the person's own joints: no change in the picture is needed (a small person far away barely changes it).
        // Gone from the middle of the room needs the picture to have changed too: nobody vanishes without moving.
        if (ps.p === 'down' || (ps.p === 'none' && inPicture(ref.box) && spikeAt >= ref.t)) cand = { t, kp: kp || null, box: kp ? ps.box : null };
        return;
      }
      // the check look, a stillness wait later: still down (or still gone) and not moving -> a fall
      if (t - cand.t < o.fallStillMs) { if (ps.p === 'down' && cand.kp && shift(cand.kp, kp, P) >= P.move) cand = { t, kp, box: ps.box }; return; }
      const fall = () => { fallSaid = t; out.push({ k: 'fall', at: t }); ref = null; cand = null; };
      // Seen down, now not found: they have not got up (only an upright look says that). Look again a stillness wait later;
      // still not found after POSE.miss check looks, it is a fall when they lay inside the picture. A picture that changed
      // since they were seen down is judged by the gone-from-the-middle rule instead (a body still dropping, or a person
      // who got up and left: the next look decides, as before).
      if (ps.p === 'none' && cand.kp) {
        const miss = (cand.miss | 0) + 1, t0 = cand.t0 || cand.t;
        if (spikeAt >= t0) cand = refOk(t) && inPicture(ref.box) ? { t, kp: null } : null;
        else if (miss <= P.miss) cand = { t, t0, kp: cand.kp, box: cand.box, miss };
        else if (inPicture(cand.box)) fall();
        else cand = null;
        return;
      }
      const still = ps.p === 'none' ? !cand.kp : (ps.p !== 'up' && (!cand.kp || shift(cand.kp, kp, P) < P.move));
      if (still && (ps.p === 'down' || ps.p === 'none' || ps.p === 'low')) fall();
      else if (ps.p === 'down') cand = { t, kp, box: ps.box };
      else cand = null;
    }
    return { feed, lastMotion: () => lastMotion, dark: () => darkSaid, pose: () => poseOn,
      checkAt: () => (cand ? cand.t + o.fallStillMs : 0), active: (t) => personSeen(t) || t - lastMotion <= 60000,
      spike: (t) => spikeAt === t, upMoving: (t) => !!upMovingAt && personSeen(t) };
  }

  // Should a WATCH seat ask peer `pid` to park the camera it sends here? Everything it has not opened, unless:
  //   - it records (a recording keeps every picture live: a frozen feed must never be baked into a file);
  //   - it is its row's head or heir AND the room reaches past its row (it composes the row's faces for the rest of the room;
  //     the room's picture must not depend on what one watcher opened). A room that is one row needs no composing.
  function wantsPark(pid, ctx) {
    if (!ctx || !ctx.watch || ctx.recording) return false;
    if (ctx.cell && (ctx.cell.i === 0 || ctx.cell.i === 1) && ctx.beyondRow) return false;
    return !(ctx.opened && ctx.opened.has(pid));
  }

  // ---- the part -----------------------------------------------------------------
  // host (the page's core): {
  //   T, camera, watch            the table and the two modes
  //   stills                      an ORDINARY seat that a watcher parked and asked for stills: it answers with its still
  //                               (what its video wears), and does nothing else here (no look, no alarm)
  //   myId(), peers()             my id; the peers map (pid -> { id, dc, remoteParkMain, ... })
  //   send(p, msg)                one frame on that peer's open channel
  //   status(), beat()            my status object; send my beat now
  //   camOn(), look(), thumb(lv)  my camera is on; a look at it ({ score, lum, acc } | null); a still blurred to lv
  //                               ({ w, h, t, d } | null)
  //   thumb(lv, pid)              WATCH: a still of that person sampled here from a picture this seat already receives
  //                               (their video playing here, or their square of the Stadium), blurred to lv; null: none fresh
  //   pose()                      a pose look at my camera: a promise of { kp, ms } (kp null: nobody found) or null (the
  //                               model cannot run here); phone(): this device is a phone (its share of a processor)
  //   myBlur()                    the blur level my sent camera video wears (0 clear, 1 min, 2 max); -1: it sends no camera
  //   recording(), record(on)     my own meeting recorder: is it on; start or stop it (a promise; a string answer is why not)
  //   park()                      re-send my parks (deltas only)
  //   listen(on), mic(on)         my own sound: hear the room or not (local only); my microphone
  //   people(), blurOf(pid)       the room as the core holds it; the level I must draw that person's picture at
  //   blurWhy(pid)                why that picture is blurred, in the meeting's own words ('' = not blurred)
  //   locked(), unlock(pw)        the door asks this seat for the room password; knock again with the one typed on the wall
  //   door()                      { seated, words, why, refused }: seated in the meeting, the meeting's own status line (the wall's room card), the relay's final refusal code or 0
  //   ring(tier, alarm)           press the Doorbell for this alarm (a promise of { sent } or a string why not)
  //   audit(kind, fields)         the record of what happened (ids and kinds only, never a picture)
  //   rights()                    the Rights face: value('stillMin'), value('alarmAck'), can('alarmRingDark')
  //   ask(alarm | null)           paint this device's own alarm screen ("Are you OK?", "Ana has seen this")
  //   keep(v?)                    this device's kept alarm: keep() reads it, keep(v) writes it (null clears)
  //   mayAck(pid, rule)           that seat proved who it is on its own channel and may acknowledge under rule
  //   nameOf(pid)                 the name the room shows for that seat
  //   log(s)                      the debug trace
  // }
  function make(host) {
    const T = host.T || {};
    const opened = new Set();         // WATCH: the cameras this seat has opened (full video)
    const thumbs = new Map();         // WATCH: pid -> { at, w, h, d }: stills the cameras sent (over a parked link)
    const sampled = new Map();        // WATCH: pid -> { at, w, h, t, d }: stills taken here from a picture this seat receives
    const stats = { asks: 0, sent: 0, got: 0, why: '', poses: 0, poseMs: 0, rings: 0 };   // what this seat did (debug export, tests)
    let det = null, timer = null, thumbBusy = false, evN = 0, motionBeatAt = 0, listening = true, lastEvents = [];
    let lane = null, poseBusy = false, poseRes, poseNone = false, shown = '';
    const R = () => { try { return host.rights ? host.rights() : null; } catch (e) { return null; } };
    const rv = (k) => { const r = R(); try { return r && typeof r.value === 'function' ? r.value(k) : undefined; } catch (e) { return undefined; } };
    const rc = (k) => { const r = R(); try { return !!(r && typeof r.can === 'function' && r.can(k)); } catch (e) { return false; } };
    const keep = (v) => { try { return v === undefined ? (host.keep ? host.keep() : null) : (host.keep ? host.keep(v) : null); } catch (e) { return null; } };
    const am = host.camera ? alarmMachine(T, keep()) : null;
    const cw = () => { const s = host.status(); if (!s.cw) s.cw = { on: 1, m: 0 }; return s.cw; };
    const trace = (s) => { try { host.log(s); } catch (e) {} };

    // The alarm's word rides my status; the device's own screen follows it.
    function paintAlarm() {
      const w = am ? am.word() : null;
      if (w) cw().al = w; else { const s = host.status(); if (s.cw) delete s.cw.al; }
      const sig = w ? w.id + w.s + (w.by || '') + (w.mv ? 1 : 0) : '';
      if (sig !== shown) { shown = sig; try { if (host.ask) host.ask(w && Object.assign({ say: label(w) }, w)); } catch (e) {} }   // say: the alarm's words (label)
    }
    // One ring of a round. A ring that reached nobody (every post failed, or no phone's handle is held yet) is tried again
    // every CAM_RING_RETRY_MS with the same call id (the Doorbell rings a call once), while this alarm is still in that
    // state and round, for at most one escalation wait: a failed first ring no longer waits 2 minutes for round 2.
    const sameRound = (w) => { const k = am && am.kept(); return !!k && !!w && k.id === w.id && (k.r | 0) === (w.r | 0) && k.s === (w.k === 'ack' ? 'ack' : 'up'); };   // else answered, a new round or a new alarm: that one rings itself
    function ringTry(tier, w, n) {
      if (n > 0 && !sameRound(w)) return;
      Promise.resolve().then(() => (host.ring ? host.ring(tier, w) : 'no bell')).then((r) => {
        const sent = r && typeof r === 'object' ? (r.sent | 0) : 0;
        try { if (host.audit) host.audit('alarm-ring', { id: w && w.id, tier, sent }); } catch (e) {}
        const gap = T.CAM_RING_RETRY_MS || 0;
        if (sent > 0 || !r || typeof r !== 'object' || !(gap > 0) || (n + 1) * gap > (T.CAM_ESC_MS || 0) || !sameRound(w)) return;
        trace('camwatch ring retry tier=' + tier + ' id=' + w.id + ' n=' + (n + 1));
        setTimeout(() => ringTry(tier, w, n + 1), gap);
      }, () => {});
    }
    function act(list) {
      if (!list || !list.length) return;
      paintAlarm();
      for (const x of list) {
        if (x.do === 'ring') {
          const w = Object.assign({}, x.al || am.word(), x.al ? {} : { r: (am.kept() || {}).r | 0 }, x.ack ? { k: 'ack' } : {}); stats.rings++;
          trace('camwatch ring tier=' + x.tier + ' id=' + (w && w.id));
          ringTry(x.tier, w, 0);
        } else if (x.do === 'audit') { try { if (host.audit) host.audit(x.kind, x.f); } catch (e) {} trace('camwatch ' + x.kind + ' ' + JSON.stringify(x.f)); }
        else if (x.do === 'beat') { try { host.beat(); } catch (e) {} }
        else if (x.do === 'save') keep(am.kept());
      }
    }

    function say(ev) {
      const c = cw();
      evN += 1;
      c.ev = { k: ev.k, at: Date.now(), n: evN };
      if (ev.k === 'dark') c.dark = 1;
      if (ev.k === 'live') delete c.dark;
      lastEvents.push({ k: ev.k, at: c.ev.at, n: evN }); if (lastEvents.length > 50) lastEvents.shift();
      trace('camwatch ev ' + ev.k + ' n=' + evN);
      try { host.beat(); } catch (e) {}
      // A fall or no movement opens the alarm; dark only where the device's line items say to ring for it.
      if (am && (ev.k === 'fall' || ev.k === 'still' || (ev.k === 'dark' && rc('alarmRingDark')))) act(am.open(Date.now(), ev.k, ev.k === 'still' ? { mn: Math.round(stillMs() / 60000), ns: ev.ns ? 1 : 0 } : null));
    }

    // The inactivity time: the signed stillMin (minutes; 0 = off) of this device, else the table's default.
    function stillMs() { const m = Number(rv('stillMin')); return isFinite(m) && m >= 0 && rv('stillMin') !== undefined && rv('stillMin') !== null ? m * 60000 : T.CAM_STILL_MS; }

    function startPose(now, why) {
      if (poseBusy || poseNone || typeof host.pose !== 'function') return;
      poseBusy = true;
      Promise.resolve().then(() => host.pose()).then((r) => {
        poseBusy = false;
        if (r === null) { poseNone = true; poseRes = null; return; }
        if (!r) { lane.done(Date.now(), why, 1); return; }
        stats.poses++; stats.poseMs += r.ms || 0;
        lane.done(Date.now(), why, r.ms);
        poseRes = { kp: r.kp || null, at: now };
        if (host.debug) {   // debug: each look, what the model saw (posture without a reference, torso score, views tried)
          const q = stats.pose || (stats.pose = []), ps = r.kp ? posture(r.kp, null) : null;
          q.push([why, Math.round(r.ms || 0), ps ? ps.p : 'none', ps ? Math.round(ps.sc * 100) : 0, r.views || 1, ps ? ps.hip.map((v) => Math.round(v * 100)) : null, ps ? Math.round(ps.h * 100) : 0, ps ? Math.round(ps.ang) : 0]);
          if (q.length > 120) q.shift();
        }
      }, () => { poseBusy = false; poseNone = true; poseRes = null; });
    }

    async function cameraLook() {
      const now0 = Date.now();
      if (am) act(am.tick(now0, !!(det && det.upMoving(now0))));
      if (!host.camOn()) {
        if (det) { det = null; const s = host.status(); if (s.cw && !(am && am.word())) { delete s.cw; try { host.beat(); } catch (e) {} } }
        return;
      }
      if (!det) {
        det = detector({ stillMs: stillMs(), fallStillMs: T.CAM_FALL_STILL_MS, fallWinMs: T.CAM_FALL_WIN_MS, darkMs: T.CAM_DARK_MS, gapMs: T.CAM_POSE_GAP_MAX_MS });
        lane = lane || poseLane(T, !!(host.phone && host.phone()));
        cw(); paintAlarm(); try { host.beat(); } catch (e) {}
      }
      let l = null;
      try { l = await host.look(); } catch (e) { l = null; }
      const now = Date.now();
      if (host.debug && l) { const r = stats.looks || (stats.looks = []); r.push([Math.round((l.score || 0) * 1000) / 1000, l.lum == null ? null : Math.round(l.lum * 100) / 100]); if (r.length > 240) r.shift(); }   // debug: the look series
      const pr = poseNone ? null : poseRes; poseRes = undefined;
      const evs = det.feed({ t: now, score: l ? l.score : NaN, lum: l ? l.lum : null, acc: l && l.acc != null ? l.acc : null, pose: pr });
      const c = cw();
      const pz = !poseNone && det.pose() ? 1 : 0;   // 1 only once the model has answered on this device
      if (c.pose !== pz) { c.pose = pz; try { host.beat(); } catch (e) {} }
      for (const ev of evs) say(ev);
      // When to look for the person next: a big change, a possible fall's check, or the lane's own pace.
      if (!poseNone && !det.dark()) {
        const ca = det.checkAt(); if (ca) lane.want(ca);
        const why = lane.due(now, { spike: det.spike(now), active: det.active(now) });
        if (why) startPose(now, why);
      }
      // The last movement is said at most once per CAM_MOTION_BEAT_MS. A status is said again whenever it changes, so the
      // time enters it only when it is said: a camera that sees steady movement costs one status per CAM_MOTION_BEAT_MS.
      const m = det.lastMotion();
      if (m > (c.m || 0) && now - motionBeatAt >= T.CAM_MOTION_BEAT_MS) { c.m = m; motionBeatAt = now; try { host.beat(); } catch (e) {} }
    }

    async function cameraThumbs() {
      if (thumbBusy || !host.camOn()) return;
      const now = Date.now(), due = [];
      for (const [, p] of host.peers()) {
        if (!p || !p.remoteParkMain || !(p.thumbAsk > 0) || !p.dc || p.dc.readyState !== 'open') continue;
        if (now - (p.thumbAt || 0) >= p.thumbAsk) due.push(p);
      }
      if (!due.length) return;
      thumbBusy = true;
      try {
        const lv = host.myBlur();
        if (lv < 0) { stats.why = 'no-picture'; return; }   // my camera sends no picture now (off, a share, held): no still either
        const t = await host.thumb(lv);
        if (!t) { stats.why = 'no-still'; return; }
        stats.why = '';
        for (const p of due) { p.thumbAt = now; stats.sent++; host.send(p, { k: 'thumb', w: t.w, h: t.h, t: t.t || 'jpeg', d: t.d }); }
      } catch (e) {} finally { thumbBusy = false; }
    }

    function tick() {
      if (host.camera || host.watch) { if (host.onTick) { try { host.onTick(); } catch (e) {} } }   // the Doorbell's in-room enrolment keeps its own pace (a plain seat's has its own timer)
      if (host.camera) { cameraLook(); cameraThumbs(); }
      else if (host.stills) cameraThumbs();   // AN ORDINARY SEAT a watcher parked: its still, nothing else (no look, no alarm)
      if (host.watch) { try { host.park(); } catch (e) {} if (!listening) { try { host.listen(false); } catch (e) {} } }   // tracks that arrived since are held too
    }

    function start() {
      if (timer || !(host.camera || host.watch || host.stills)) return;
      if (am && am.word()) { cw(); paintAlarm(); try { host.beat(); } catch (e) {} }   // a reload mid-alarm carries on with it
      timer = setInterval(tick, T.CAM_LOOK_MS || 500);
    }

    // A frame from a peer (the page's channel dispatch hands these over).
    function onFrame(p, m) {
      if (!p || !m) return;
      if (m.k === 'thumb') {
        if (!host.watch) return;
        const t = cleanThumb(m); if (t) { stats.got++; thumbs.set(p.id, t); }
      }
    }

    // A peer's status arrived. The camera takes an acknowledgement of its live alarm from a seat that proved who it is on
    // its own channel and may acknowledge; anyone who acknowledged drops its word once the camera shows it.
    function peerStatus(from, cur, st) {
      if (!st || !from) return;
      if (am) {
        const x = cleanAck(st.cwa), w = am.word();
        if (x && w && x.c === host.myId() && x.id === w.id && (w.s === 'ask' || w.s === 'up')) {
          const rule = rv('alarmAck') === 'care' ? 'care' : 'any';
          let ok = false; try { ok = !!host.mayAck(from, rule); } catch (e) {}
          if (ok) { let by = ''; try { by = host.nameOf(from) || ''; } catch (e) {} act(am.ack(Date.now(), x.id, by)); }
          else trace('camwatch ack refused from ' + String(from).slice(0, 8) + ' rule=' + rule);
        }
      }
      const mine = cleanAck(host.status().cwa);
      if (mine && mine.c === from) {
        const c = cleanCw(st.cw), al = c && c.al;
        if (!al || al.id !== mine.id || al.s === 'ack' || al.s === 'ok') {
          delete host.status().cwa;
          if (al && al.s === 'ack' && al.id === mine.id) { try { if (host.audit) host.audit('alarm-acked', { id: mine.id, camera: from }); } catch (e) {} }
          try { host.beat(); } catch (e) {}
        }
      }
    }

    // A peer's park ask carried a thumbnail period (or not): kept on the peer record the sender reads.
    function onParkAsk(p, m) { if (p) { if (m && m.park && m.th) stats.asks++; p.thumbAsk = m && m.park ? thumbAsk(m.th, T) : 0; if (!p.thumbAsk) p.thumbAt = 0; } }
    function dropPeer(pid) { thumbs.delete(pid); sampled.delete(pid); opened.delete(pid); }
    // WATCH: the newest still of a person. A camera sends its own only over a parked link; any other camera whose picture
    // reaches this seat (playing here, or in the Stadium) is sampled here, once per still period, so the wall has every camera
    // of the room whichever links this seat holds.
    function stillOf(pid) {
      const sent = thumbs.get(pid) || null, now = Date.now(), every = T.CAM_THUMB_MS;
      let own = sampled.get(pid) || null;
      const due = (x) => !x || !(now - x.at < every);   // none yet, or a still period old
      if (host.watch && host.thumb && due(sent) && due(own)) {
        let t = null; try { t = host.thumb(host.blurOf(pid), pid); } catch (e) { t = null; }
        if (t && typeof t.d === 'string') { own = { at: now, w: t.w, h: t.h, t: t.t || 'jpeg', d: t.d }; sampled.set(pid, own); }
      }
      if (sent && own) return sent.at >= own.at ? sent : own;
      return own || sent;
    }

    // WATCH: the parks this seat asks for, and the thumbnail period its park frames carry.
    function parks(pid, ctx) { return wantsPark(pid, Object.assign({ watch: host.watch, opened }, ctx || {})); }
    function thumbEvery() { return host.watch ? (T.CAM_THUMB_MS || 5000) : 0; }

    // ---- the watch contract (window.gifosWatch): what GifOS Monitor reads and asks for -------------------------------
    const ok = (x) => Object.assign({ ok: true }, x || {});
    const fail = (e) => ({ ok: false, error: String(e) });
    function state() {
      const people = [];
      for (const r of host.people()) {
        if (r.me) continue;
        const st = r.st || {};
        const c = cleanCw(st.cw);
        const th = stillOf(r.id);
        people.push({ id: r.id, name: r.name, bot: !!r.bot, here: !!r.here, camera: !!r.st && !st.camOff,   // camera: on as its status says (no status yet: not known to be on)
          muted: st.muted !== false, rec: !!st.rec,
          cam: !!c, moved: c ? c.m : 0, ev: c && c.ev ? c.ev : null, dark: !!(c && c.dark), opened: opened.has(r.id),
          thumb: th, blur: host.blurOf(r.id), why: host.blurWhy ? String(host.blurWhy(r.id) || '') : '', alarm: c && c.al ? Object.assign({ say: label(c.al) }, c.al) : null, pose: c && c.pose !== undefined ? c.pose : null });
      }
      // door: seated in the meeting, and the meeting's own status words (the wall's room card says them while no camera shows)
      let door = null; try { door = host.door ? host.door() : null; } catch (e) { door = null; }
      return { v: VERSION, joined: !!host.myId(), me: host.myId() || null, locked: !!(host.locked && host.locked()), listening,
        door: { seated: door ? !!door.seated : !!host.myId(), words: door ? String(door.words || '') : '', why: door ? String(door.why || '') : '', refused: (door && door.refused) | 0 }, mic: !!(host.micOn && host.micOn()), recordingHere: !!host.recording(),
        alarm: am && am.word() ? Object.assign({ say: label(am.word()) }, am.word()) : null, people };   // say: the alarm's words (label)
    }
    function open(pid, on) {
      pid = String(pid || '');
      if (on === false) opened.delete(pid); else opened.add(pid);
      try { host.park(); } catch (e) {}
      return ok({ opened: Array.from(opened) });
    }
    // Acknowledge a camera's live alarm: my status carries it until the camera shows it acknowledged.
    function ack(cameraId) {
      cameraId = String(cameraId || '');
      const r = host.people().find((x) => !x.me && x.id === cameraId);
      const c = r && cleanCw(r.st && r.st.cw), al = c && c.al;
      if (!al || !(al.s === 'ask' || al.s === 'up')) return fail('No alarm to acknowledge on that camera.');
      host.status().cwa = { c: cameraId, id: al.id };
      try { host.beat(); } catch (e) {}
      return ok({ id: al.id });
    }
    // On the camera's own screen: "I'm OK" (while it asks) or "Call for help".
    function answer(v) {
      if (!am) return fail('Not a camera seat.');
      if (v !== 'ok' && v !== 'help') return fail('Answer ok or help.');
      act(am.answer(Date.now(), v)); return ok({ alarm: am.word() });
    }
    // Record here: this seat's own meeting recorder (its notice is the meeting's record trigger for bodycam seats).
    function record(on) {
      if (!!on === !!host.recording()) return ok({ recording: !!on });
      return Promise.resolve(host.record(!!on)).then((err) => (typeof err === 'string' && err ? fail(err) : ok({ recording: !!on })), (e) => fail(e && e.message || e));
    }
    // The room's password, typed on the wall (never logged, never shown): the seat knocks again with it; a wrong one locks again.
    function unlock(pw) {
      pw = String(pw == null ? '' : pw).trim();
      if (!pw) return fail('Type the room password.');
      if (!(host.locked && host.locked())) return ok({ locked: false });
      try { host.unlock(pw); } catch (e) { return fail(e && e.message || e); }
      return ok({ locked: !!host.locked() });
    }
    function listen(on) { listening = !!on; try { host.listen(listening); } catch (e) { return fail(e && e.message || e); } return ok({ listening }); }
    function mic(on) { try { return Promise.resolve(host.mic(!!on)).then(() => ok({ mic: !!on })); } catch (e) { return fail(e && e.message || e); } }
    // DEBUG only (the page passes force only with debug on): play an event as if this camera saw it, to test the watchers.
    function force(k) { if (!host.camera || !EVENTS[k]) return fail('Not a camera seat, or no such event.'); say({ k }); return ok({ n: evN, alarm: am ? am.word() : null }); }
    const api = { v: VERSION, state, open, ack, answer, record, listen, mic, unlock, events: () => lastEvents.slice(), stats: () => JSON.parse(JSON.stringify(Object.assign({}, stats, { duty: lane ? lane.duty(Date.now()) : 0 }))) };
    if (host.debug) api.force = force;

    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    return { start, stop, tick, onFrame, onParkAsk, peerStatus, dropPeer, parks, thumbEvery, api, opened, thumbs };
  }

  // THE ALARM'S WORDS, one place for every surface (the camera's own screen, the Monitor wall): a cleaned alarm word -> its
  // short label. An inactivity alarm where the pose model saw nobody says so with the limit in force, never "No movement".
  const LABEL = { fall: 'Possible fall', still: 'No movement for a long time', help: 'Call for help', dark: 'Camera cannot see the room' };
  function span(mn) { const h = mn / 60; return h >= 1 ? (Math.round(h * 10) / 10) + (h === 1 ? ' hour' : ' hours') : mn + (mn === 1 ? ' minute' : ' minutes'); }
  function label(al) {
    if (!al) return '';
    if (al.k === 'still' && al.ns === 1) return al.mn > 0 ? 'Nobody seen for ' + span(al.mn) : 'Nobody seen for a long time';
    return LABEL[al.k] || '';
  }

  GifOS.camWatch = { VERSION, EVENTS, POSE, make, detector, thumbAsk, cleanThumb, cleanCw, cleanAl, cleanAck, wantsPark, posture, shift, poseLane, usual, alarmMachine, label, span };
})(typeof window !== 'undefined' ? window : globalThis);
