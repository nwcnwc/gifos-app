/*
// Layer: Media plane.
 * mesh-pipe.js — ENCODED PASSTHROUGH for forwarded media (roadmap §9a).
 *
 * A browser cannot forward video without re-encoding it: ontrack hands you raw
 * decoded frames, so every mosaic forward in run.html silently pays a full
 * transcode — generation loss (mush), encoder latency on the critical path at
 * every hop, and one encoder PER down-link for the same picture (the watts).
 * This module removes the transcode: the compressed bytes a seat RECEIVES are
 * shipped onward untouched, and the seat decodes only once, locally, to paint
 * its own screen.
 *
 * HOW — measured on the pinned Chromium 141 (pipe-probe, 2026-08-04), because
 * the obvious designs are all silently rejected and the working one is not
 * guessable:
 *   - Cross-transformer injection NEVER ships. Writing a received frame (or
 *     any constructed clone — even one built from this sender's own frame via
 *     the RTCEncodedVideoFrame constructor) into a sender's writable resolves
 *     the write promise and delivers NOTHING: the sink accepts only the exact
 *     frame objects it handed out of this transformer's readable. Measured:
 *     59-60 writes, 0 packets, no error, four variants.
 *   - Payload SWAP on the sender's own frames ships fine, and packetization is
 *     content-agnostic (doubled bytes shipped; zeroed bytes shipped). So: run
 *     a TINY dummy encoder on this sender as a frame-TEMPLATE mint, and put
 *     the forwarded bytes into its frames. ~32px templates ≈ hundreds of times
 *     less encode work than re-encoding the content.
 *   - COPY EARLY. Writing a frame onward (even to its own local decoder pipe)
 *     DETACHES frame.data — a stashed frame object reads back empty. Bytes are
 *     copied the moment a frame is seen, before anything else touches it.
 *   - TYPE-MATCH or the descriptor lies. A keyframe's bytes on a delta-typed
 *     template make the depacketizer mislabel the frame and the far decoder
 *     rejects the stream. Content frames queue FIFO (reference chains — never
 *     skip); key content waits for a key template. The far end's normal PLI
 *     reaches THIS hop's dummy encoder and mints key templates on demand, so
 *     the wait is one RTCP round trip, not a policy.
 *   - Sender-side transformer.generateKeyFrame() DOES NOT EXIST here (kfA:
 *     'absent'), but receiver-side transformer.sendKeyFrameRequest() DOES
 *     (measured 2026-08-04: a key lands in 21-72ms from camera, canvas and
 *     carrier upstreams alike) — and WebRTC emits NO periodic keyframes at
 *     all (1 key in 20s of healthy flow: the initial one), so every key must
 *     be ASKED for. The tap asks its own upstream hop-locally whenever a
 *     routed pipe needs key content (route, unpause, overflow, drop streaks,
 *     the consumer-PLI tunnel); at a piped upstream the resulting key
 *     template against a delta-only queue re-fires the same ask THERE, so
 *     the request chains hop-by-hop to the producer's real encoder entirely
 *     in RTCP + worker logic. The 'kf-need' page event remains as fallback
 *     (no-SKR browsers) — its old primary role, a DC walk up the claim chain
 *     ending in a producer-side capture nudge, is what FROZE whole rooms
 *     when the producer was a blur pipe (the stg freeze, frza runs).
 *   - CODEC GUARD at runtime, not SDP: every encoded frame's metadata carries
 *     mimeType. The worker compares content vs template per-pipe and reports a
 *     mismatch so the page can fall back to the transcode path for that job.
 *     (The pinned test Chromium has NO H.264 — everything negotiates VP8 — so
 *     H264-vs-VP8 splits are a production-Chrome concern the guard must catch.)
 *
 * Verified end-to-end on this machinery: 96 writes -> 98 packets -> 96 frames
 * at the consumer -> 59 decoded, 96% byte-identical to the producer's encoder
 * output. The consumer rendered the producer's true pixels through a relay
 * that never ran a content encoder.
 *
 * SHAPE: one shared Worker; transforms attach per-receiver ('tap') and
 * per-sender ('pipe'); a routing table fans one tap to N pipes — which is the
 * one-encoder fan (§9b) falling out for free: N forwards of one feed cost N
 * tiny template mints and ZERO content encodes.
 *
 * The page-side API is deliberately dumb plumbing (attach, route, carrier,
 * stats); every policy decision — which jobs pipe, when to fall back, how
 * kf-need travels — belongs to run.html, next to the rest of the mosaic law.
 */
(function (root) {
  const GifOS = root.GifOS = root.GifOS || {};
  const TM = GifOS.timings || require('./timings.js');   // every wait and timeout: js/timings.js, loaded before this file (required where there is no page)

  const supported = () => typeof RTCRtpScriptTransform !== 'undefined'
    && typeof document !== 'undefined' && typeof Worker !== 'undefined';

  // ---- the worker -----------------------------------------------------------
  // Roles: 'tap' (receiver-side: early-copy each frame, fan to routed pipes,
  // pass the frame through untouched so local painting never notices) and
  // 'pipe' (sender-side: template-paced, type-matched payload swap).
  function codecMismatch(mime, tmplMime, tmplN, seen) {
    if (mime && tmplMime) return mime !== tmplMime;
    return (tmplN | 0) >= 8 && (seen | 0) > 0;
  }
  function releaseTap(taps, tapTs, skrLast, srcId, pipeId) {
    const s = taps.get(srcId);
    if (!s) return;
    s.delete(pipeId);
    if (!s.size) { taps.delete(srcId); skrLast.delete(srcId); } // tapTs stays: onrtctransform fires once per receiver, so the SKR handle lives as long as the tap's frame loop
  }
  // The worker cannot see the page's functions, so it carries its own copy of
  // the two helpers above, as plain source inside the literal (worker-source-
  // parses.js parses that literal; a concatenated string would hide it).
  // mu-mesh-wire-pipe.js asserts the two copies are the same code.
  const WORKER_SRC = `
function codecMismatch(mime, tmplMime, tmplN, seen) {
  if (mime && tmplMime) return mime !== tmplMime;
  return (tmplN | 0) >= 8 && (seen | 0) > 0;
}
function releaseTap(taps, tapTs, skrLast, srcId, pipeId) {
  const s = taps.get(srcId);
  if (!s) return;
  s.delete(pipeId);
  if (!s.size) { taps.delete(srcId); skrLast.delete(srcId); } // tapTs stays: onrtctransform fires once per receiver, so the SKR handle lives as long as the tap's frame loop
}
const taps = new Map();   // srcId -> Set(pipeId)
const tapTs = new Map();  // srcId -> the tap's transformer (the SKR handle)
const skrLast = new Map();// srcId -> last sendKeyFrameRequest ms (rate limit)
const pipes = new Map();  // pipeId -> { writer, q, needKey, mime, tmplMime, wrote, dropped, swapErr, kfAsk, lastWriteAt, misreported }
const QMAX = 40;          // frames of content buffered per pipe; overflow drops to next key (reference chains)
// THE PICTURE WAITS FOR ITS SOUND. This seat forwards a feed's picture as the bytes it received, at once, but the
// feed's sound leaves only after this seat's own jitter buffer has played it (a sound track forwarded through a
// browser is decoded, buffered and encoded again). Both are stamped with the time they leave here, so a receiver
// further on lines them up exactly as they left: the picture early by this seat's sound buffer (1 s and more at the
// start of a file over a busy link). The page tells each pipe how long its feed's sound waits here (hold, ms); a
// content frame is written no sooner than that long after it arrived, so picture and sound leave together. The hold in
// force glides to the page's figure at HOLD_GLIDE of real time (a step would freeze the picture for the whole rise, or
// flush the backlog in a burst on a fall), and a key that ends a wait for a key is never held (a viewer who lost its
// picture sees the current one at once; the deltas behind it restore the timing).
const HOLD_GLIDE = 0.25;
const due = (p, f) => !p.hold || !f.at || f.fresh || nowMs() - f.at >= p.hold;
// the frames whose time has come (the backlog a want reports: the page's catch-up mints for these, never for held ones)
const dueN = (p) => { if (!p.hold) return p.q.length; let n = 0; while (n < p.q.length && due(p, p.q[n])) n++; return n; };
const qmaxOf = (p) => QMAX + (p.hold ? p.holdRoom || 0 : 0);   // room for the held frames (the page sends it with the hold)
// THE LAST KEY IS KEPT. A still picture (a slide, a document)
// produces no frames once it stops changing, and a WebRTC encoder answers a
// keyframe request only with its next frame: no frame, no key, ever. So a
// pipe that needed a key while its source was still starved for good: a
// viewer attached after the picture settled, a parked copy woken, a route
// repointed, a consumer that lost its first key. Without this, repeated key
// requests went unanswered and the viewer never painted through the relay.
// The tap keeps a copy of the newest keyframe it
// saw, and such a pipe is SEEDED with it at once, so the viewer paints the
// current picture immediately. A fresh key is still asked for, and deltas
// stay held until it lands (needKey), so a moving source never decodes
// deltas against a stale reference; a still source has nothing further to
// send until it changes, and its first change answers the ask with a key.
const lastKey = new Map(); // srcId -> { bytes, mime }: the newest keyframe this tap saw
function seedKey(srcId, pipeId) {
  const k = lastKey.get(srcId), p = pipes.get(pipeId);
  if (!k || !p || p.paused || !p.needKey || p.seeded) return false;
  if (encs.has(srcId)) return false;   // my own picture keeps no old key: a fresh one is one encode away (encKeyNow serves a still source)
  p.seeded = true; p.seedN = (p.seedN || 0) + 1;
  if (!p.mime) p.mime = k.mime;
  p.q.length = 0;
  p.q.push({ bytes: k.bytes.slice(0), ts: 0, type: 'key' });
  want(pipeId, true, 1);
  return true;
}
// THE MINT, IN THE WORKER (no main-thread hop). A pipe whose carrier is a
// MediaStreamTrackGenerator owns its writable here: each queued content frame
// gets its template written at once, a tiny VideoFrame from this worker's own
// OffscreenCanvas, so a forward never waits on the page's main thread or a
// compositor tick (a canvas captureStream(0) delivers a requested frame only
// at the next compositor frame, and the page's tasks sit in front of the
// want). A key template is a 1px size change, as on the page's carrier.
const KEY_FLIP_MS_W = 150;
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function mintIn(p, key) {
  if (!p.cw) return false;
  try {
    const now = Date.now();
    if (!p.ocv) { p.ocv = new OffscreenCanvas(48, 48); p.ocx = p.ocv.getContext('2d'); p.kside = 48; p.flipAt = 0; p.mn = 0; }
    if (key && now - p.flipAt >= KEY_FLIP_MS_W) { p.flipAt = now; p.kside = p.kside === 48 ? 47 : 48; p.ocv.width = p.kside; p.ocv.height = p.kside; }
    const s = p.kside; p.ocx.fillStyle = '#000'; p.ocx.fillRect(0, 0, s, s); p.ocx.fillStyle = '#111'; p.ocx.fillRect(++p.mn % 40, (p.mn >> 3) % 40, 2, 2);
    let t = Math.round(nowMs() * 1000); if (t <= (p.mts || 0)) t = (p.mts || 0) + 1; p.mts = t;
    const vf = new VideoFrame(p.ocv, { timestamp: t });
    p.cw.write(vf).catch(() => { try { vf.close(); } catch (e) {} });
    p.mints = (p.mints || 0) + 1;
    return true;
  } catch (e) { p.mintErr = (p.mintErr || 0) + 1; return false; }
}
function want(pipeId, key, q) {
  const p = pipes.get(pipeId);
  if (p && p.enc && p.th && p.th.length) { encPair(p, pipeId); return; }   // a template is waiting: it carries this frame
  if (p) { p.askAt = nowMs(); p.askOpen = true; }   // the catch-up times the answer from here
  if (p && p.cw && mintIn(p, key)) return;
  postMessage({ op: 'want', pipeId, key, q });
}
// ENCODE ONCE. A picture this seat makes itself (its camera, its screen, a film it plays to the Stage) used to be
// encoded once PER LINK that carries it: N links, N encoders of the same frames, and a small host fell apart at a
// handful of viewers. It is now encoded once, here, and every link carries the same bytes over the pipe lane, exactly
// as a forwarded feed's bytes are carried (pushContent). The page hands this worker the track's frames (op 'enc');
// each frame is noted at arrival (t0, its capture as this seat knows it) and its bytes enter the queues stamped t0.
//   No watcher, no work: with no routed pipe awake, frames are dropped unencoded.
//   One key serves every link: any pipe's ask sets keyNext; the encoder answers at most once per ENC_KEY_MIN_MS.
//   THE PICTURE LEAVES AT CAPTURE + dt, the sound waits the same dt. A link's own encoder stamped a frame with its
//   capture time, so a receiver lined it up with the sound whatever the encoder took. A carried frame is stamped when
//   it leaves, after the encoder's wait and work. So every frame is held to leave at t0 + dt (dt: the slow end of the
//   measured encode delays), a steady spacing whatever each frame took, and the page delays the sound of these links
//   by the same dt ('enc-stat'): picture and sound leave together again. (A template's own trip through its tiny
//   encoder is not added: the template is stamped when it is minted, so the far end already allows for it.)
const encs = new Map();   // srcId -> { reader, enc, w, h, bps, fps, keyNext, keyAt, t0, win, dt, ... }
let ENC_T = null;   // the page's timings for this (ENC_KEY_MIN_MS, ENC_STAT_MS, ENC_WIN_MS, ENC_DT_STEP_MS): they come with op 'enc'
function encPipesAwake(srcId) {
  const routed = taps.get(srcId);
  if (routed) for (const pid of routed) { const p = pipes.get(pid); if (p && !p.paused) return true; }
  return false;
}
// A key asked for while the picture stands still (a paused film, a still screen): no next frame will carry it, so the
// newest frame is encoded again as that key.
function encKeyNow(E) {
  const now = nowMs();
  if (!E.keyNext || !E.last || !E.enc || E.enc.state !== 'configured' || now - (E.inAt || 0) < ENC_T.STAT) return;
  if (!E.keyForce && now - (E.keyAt || 0) < ENC_T.KEY_MIN) return;
  if (!encPipesAwake(E.srcId)) return;
  let vf = null;
  try {
    E.lastTs = (E.lastTs || 0) + 1;
    vf = new VideoFrame(E.last, { timestamp: E.lastTs });
    E.t0.set(vf.timestamp, now);
    E.enc.encode(vf, { keyFrame: true });
    E.keyNext = false; E.keyForce = false; E.keyAt = now;
  } catch (err) { E.encErr = (E.encErr || 0) + 1; }
  try { if (vf) vf.close(); } catch (err) {}
}
// The one encoder makes the codec the links of this page send by default (H.264 where they prefer it, with its
// parameter sets in every key, as a link's own encoder sends them; VP8 elsewhere): a seat that forwards the picture
// then carries the same bytes onward on its own links, as it does with any feed.
// H.264's level caps the picture's size: the fixed 3.1 (42E01F) stops at 1280x720, and a shared 1080p or larger screen made the
// browser close the encoder at its first frame (measured 2026-12-09 in Chromium 149: 1080p, 1440p and 4K all closed), so every
// link fell back to its own encoder. The level is taken from the macroblocks of the picture: 3.1, 4.0, 5.0, 5.1.
function avcCodec(w, h) {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16);
  return 'avc1.42E0' + (mbs <= 3600 ? '1F' : mbs <= 8192 ? '28' : mbs <= 22080 ? '32' : '33');
}
function encCfg(E, w, h) {
  const c = { codec: E.h264 ? avcCodec(w, h) : 'vp8', width: w, height: h, bitrate: E.bps, framerate: E.fps, latencyMode: 'realtime' };
  if (E.h264) c.avc = { format: 'annexb' };
  return c;
}
function encOpen(E, w, h) {
  try { if (E.enc && E.enc.state !== 'closed') E.enc.close(); } catch (e) {}
  E.enc = null; E.w = w; E.h = h; E.cfgBps = E.bps; E.cfgFps = E.fps;
  try {
    const enc = new VideoEncoder({ output: (chunk) => encOut(E, chunk), error: (err) => {
      if (E.enc !== enc) return;
      E.enc = null;
      if (err && err.name === 'QuotaExceededError') { E.reclaims = (E.reclaims || 0) + 1; return; }   // the browser took an idle encoder back: the next frame opens a new one, with a key
      E.err = String(err && err.message || err); postMessage({ op: 'enc-dead', srcId: E.srcId, err: E.err });
    } });
    enc.configure(encCfg(E, w, h));
    E.enc = enc; E.keyNext = true; E.opens = (E.opens || 0) + 1;
  } catch (err) { E.err = String(err && err.message || err); postMessage({ op: 'enc-dead', srcId: E.srcId, err: E.err }); }
}
function encOut(E, chunk) {
  const now = nowMs();
  const t0 = E.t0.get(chunk.timestamp); E.t0.delete(chunk.timestamp);
  let bytes;
  try { bytes = new ArrayBuffer(chunk.byteLength); chunk.copyTo(bytes); } catch (err) { return; }
  E.out = (E.out || 0) + 1; E.outAt = now;
  if (t0 !== undefined) E.win.push([now, now - t0]);
  if (chunk.type === 'key') E.keys = (E.keys || 0) + 1;
  pushContent(E.srcId, bytes, chunk.type, 0, E.h264 ? 'video/H264' : 'video/VP8', t0 !== undefined ? t0 : now);
}
// dt: the 95th percentile of the last ENC_WIN_MS of capture-to-bytes delays, moved only in ENC_DT_STEP_MS steps (a
// sound delay that wobbles is heard). The pipes of this source hold their frames to it; the page hears it too.
function encStat(E, now) {
  while (E.win.length && now - E.win[0][0] > ENC_T.WIN) E.win.shift();
  if (E.win.length >= 5) {
    const d = E.win.map((x) => x[1]).sort((a, b) => a - b);
    const p95 = d[Math.min(d.length - 1, Math.floor(d.length * 0.95))];
    E.d50 = d[d.length >> 1]; E.d95 = p95;
    const want = Math.min(ENC_T.DT_MAX, Math.ceil(p95) + (E.dtAdd || 0));
    // a step either way, or a smaller rise that has held for two beats (a sound delay that wobbles is heard)
    if (E.dt === undefined || Math.abs(want - E.dt) >= ENC_T.DT_STEP) { E.dt = want; E.upN = 0; }
    else if (want > E.dt) { if (++E.upN >= 2) { E.dt = want; E.upN = 0; } }
    else E.upN = 0;
    // A HOST THAT CANNOT KEEP UP. An encode that takes most of a frame's time is given every second frame (half the
    // work, a steady picture); it gets them all back once an encode takes a small part of a frame again. And an
    // encoder whose slow end stays at the most a frame may wait (ENC_DT_MAX_MS) is not doing its job: the links take
    // their own encoders back, which lower their picture for a busy host (the page hears 'enc-dead').
    const frameMs = 1000 / (E.fps || 30);
    if (E.d50 > frameMs * 0.7) E.half = true; else if (E.d50 < frameMs * 0.3) E.half = false;
    if (p95 >= ENC_T.DT_MAX) { if (++E.slowN >= 3 && !E.slowSaid) { E.slowSaid = true; E.err = 'slow'; postMessage({ op: 'enc-dead', srcId: E.srcId, err: 'slow' }); } } else E.slowN = 0;
  }
  const routed = taps.get(E.srcId); let n = 0, latS = 0, latN = 0;
  if (routed && E.dt !== undefined) for (const pid of routed) { const p = pipes.get(pid); if (!p) continue; n++; p.enc = true; p.holdT = E.dt; p.holdRoom = Math.max(p.holdRoom || 0, Math.ceil(E.dt / 1000 * (E.fps || 30) * 2)); if (!p.paused && p.latN > 8) { latS += p.latEw; latN++; } }
  // lat: what the links really took from a frame's capture to its leaving (the hold and the template's own trip): told for reading only
  E.lat = latN ? Math.min(ENC_T.DT_MAX, latS / latN) : undefined;
  postMessage({ op: 'enc-stat', srcId: E.srcId, dt: E.dt === undefined ? null : E.dt, lat: E.lat === undefined ? null : Math.round(E.lat), d50: E.d50 === undefined ? null : Math.round(E.d50), d95: E.d95 === undefined ? null : Math.round(E.d95), fps: Math.round((E.win.length / ENC_T.WIN) * 10000) / 10, out: E.out || 0, keys: E.keys || 0, skipped: E.skipped || 0, halved: E.halved || 0, idle: E.idleN || 0, pipes: n, w: E.w || 0, h: E.h || 0, err: E.err || null });
}
async function encRun(E, reader) {
  for (;;) {
    let r;
    try { r = await reader.read(); } catch (err) { break; }
    if (r.done) break;
    const f = r.value, now = nowMs();
    if (E.reader !== reader || E.stopped) { try { f.close(); } catch (err) {} break; }
    try {
      if (now - (E.statAt || 0) >= ENC_T.STAT) { E.statAt = now; encStat(E, now); }
      E.inAt = now;
      try { if (E.last) E.last.close(); } catch (err) {} E.last = null;
      try { E.last = f.clone(); } catch (err) {}   // the newest frame: a key asked for while the picture stands still is made from it (encKeyNow)
      if (!encPipesAwake(E.srcId)) { E.idleN = (E.idleN || 0) + 1; E.wasIdle = true; continue; }   // nobody takes it: no encode at all
      if (E.wasIdle) { E.wasIdle = false; E.keyNext = true; }
      const w = f.displayWidth || f.codedWidth, h = f.displayHeight || f.codedHeight;
      if (!E.enc || E.w !== w || E.h !== h) encOpen(E, w, h);
      else if (E.cfgBps !== E.bps || E.cfgFps !== E.fps) { E.cfgBps = E.bps; E.cfgFps = E.fps; try { E.enc.configure(encCfg(E, w, h)); } catch (err) {} }
      if (!E.enc) continue;
      if (E.enc.encodeQueueSize > 1) { E.skipped = (E.skipped || 0) + 1; continue; }   // a busy encoder skips a frame, it never falls behind
      if (E.half && ((E.fn = (E.fn || 0) + 1) & 1) && !E.keyNext) { E.halved = (E.halved || 0) + 1; continue; }   // a host that cannot keep up encodes every second frame (encStat)
      const key = E.keyNext && (E.keyForce || now - (E.keyAt || 0) >= ENC_T.KEY_MIN);
      E.t0.set(f.timestamp, now); E.lastTs = f.timestamp;
      if (E.t0.size > 64) { for (const k of E.t0.keys()) { E.t0.delete(k); if (E.t0.size <= 32) break; } }
      E.enc.encode(f, { keyFrame: key });
      if (key) { E.keyNext = false; E.keyForce = false; E.keyAt = now; }
    } catch (err) { E.encErr = (E.encErr || 0) + 1; }
    finally { try { f.close(); } catch (err) {} }
  }
  try { reader.releaseLock(); } catch (err) {}
}
function encStop(srcId) {
  const E = encs.get(srcId); if (!E) return;
  E.stopped = true; encs.delete(srcId);
  try { if (E.reader) E.reader.cancel().catch(() => {}); } catch (e) {}
  try { if (E.enc && E.enc.state !== 'closed') E.enc.close(); } catch (e) {}
  try { if (E.last) E.last.close(); } catch (e) {} E.last = null;
}
// THE FAN-OUT, ONE PLACE. Every source of content hands its frames to the pipes routed from it through here: a
// receiver's tap (a forwarded feed) and this seat's own encode-once source (encRun). at is when the frame was
// captured here, where the source knows it (a hold then counts from the capture); a tap's frame counts from now.
function pushContent(srcId, bytes, type, ts, mime, at) {
  const routed = taps.get(srcId);
  if (!routed || !routed.size) return;
  // ONE OWNER PER BUFFER (the stg freeze, root-caused 2026-08-10).
  // The copy above is made ONCE per content frame, and the swap below
  // hands it straight to the sender's sink — where Chromium DETACHES
  // it (the header's "COPY EARLY" measurement is about exactly this,
  // and it applies to the buffer we ASSIGN, not only to the one we
  // read). Shared across siblings, the first pipe to write a frame
  // neuters it for every other pipe on the tap: they swap in a
  // zero-length payload, the packetizer emits nothing, and their
  // receivers bright-freeze while every counter on the path reads
  // healthy. Measured on a two-pipe fan: 247 writes -> 42 packets ->
  // 23 frames decoded on the losing leg, against 225/237/225 on its
  // sibling, with dropped 0 / swapErr 0 / needKey false on both.
  //
  // So a queued frame is never shared. The first pipe to queue it
  // takes the original; every sibling gets its own slice. A tap with
  // one pipe (leg 1, always green) therefore copies nothing extra —
  // and the cost when it does is a memcpy of a few kB against the
  // transcode this whole lane exists to avoid.
  let handedOut = false;
  if (bytes) for (const pid of routed) {
    const p = pipeFor(pid);
    if (p.paused) continue; // a parked job's minted frames die at its detached track — queueing is waste and trips the watchdog
    p.seen = (p.seen || 0) + 1;
    p.mime = mime;
    if (p.q.length >= qmaxOf(p)) {
      // OVERFLOW, key-preserving (frza12): clearing the WHOLE queue
      // burned any key already queued and forced a full SKR round
      // trip — at 8fps the refill-clear cycle ran ~1Hz and the room
      // froze in 16-31s waves. If a key is in the queue, restart from
      // the LATEST one (reference chains stay whole, no ask needed);
      // only a keyless queue pays the clear + ask.
      let ki = -1;
      for (let qi = p.q.length - 1; qi >= 0; qi--) if (p.q[qi].type === 'key') { ki = qi; break; }
      if (ki > 0) { p.q.splice(0, ki); p.dropped++; }
      // The latest key already heads a full queue: nothing is draining, so splice has nothing to drop.
      // Hold that key alone and wait for a fresh one (deltas after this gap would break its chain).
      else if (ki === 0) { p.q.length = 1; p.needKey = true; p.nkDrop = 0; p.seeded = false; p.dropped++; askKey(srcId, pid); }
      else { p.q.length = 0; p.needKey = true; p.dropped++; askKey(srcId, pid); }
    }
    if (p.needKey && type !== 'key') {
      p.dropped++;
      // THE BLACK HOLE FIX: a pipe routed mid-GOP waits for key content
      // that may be thousands of frames away — REQUEST it. 3 drops in,
      // then every 30, until a key arrives (needKey clears). WebRTC
      // emits NO periodic keyframes at all (measured: 1 key in 20s of
      // healthy flow, the initial one), so an unanswered ask is a
      // permanent freeze, not a delay.
      p.nkDrop = (p.nkDrop || 0) + 1;
      if (p.nkDrop === 3 || p.nkDrop % 30 === 0) { seedKey(srcId, pid); askKey(srcId, pid); }
    }
    else { const wasNeed = p.needKey; if (type === 'key') { p.needKey = false; p.nkDrop = 0; p.seeded = false; }
      // with siblings every pipe gets its own copy and the original is never handed out: an encode-once pipe may write its
      // frame at once (a template was waiting), and a written buffer is detached, so it cannot be copied afterwards
      const own = routed.size > 1 ? bytes.slice(0) : bytes; handedOut = true;
      const fresh = type === 'key' && wasNeed;   // the key a viewer was waiting for: paint it now
      p.q.push({ bytes: own, ts, type: type, at: at || nowMs(), fresh });
      if (!due(p, p.q[0])) continue;   // a held head is asked for when its time comes (the catch-up beat)
      p.q[0].asked = true;
      // DEMAND-MINT: one template per queued frame, typed by the head.
      // q rides along so the page can CATCH UP: at healthy fps the
      // want->postMessage->main-thread->requestFrame round trip lags
      // content by a fraction of a frame, the backlog compounds, and
      // QMAX overflow re-keys the whole downstream every ~15s (frza10
      // — the steady-state freeze cycle; invisible at crawl fps).
      want(pid, p.q[0].type === 'key', dueN(p)); }
  }
}
// THE SWAP: the head of the queue leaves on this template (its bytes replace the template's).
function swapWrite(p, frame, head, writer) {
  p.q.shift(); p.kfAsk = 0;
  if (head.type === 'key') p.kdrop = 0; // a key written is the consumer's reference restored; a delta is not
  // THE DETACHMENT COUNTER — the invariant that closed the stg freeze
  // (2026-08-10), kept because it is the only place the failure was ever
  // visible. Writing a frame DETACHES the buffer handed to the sink, so a
  // buffer with two owners ships an empty payload from the second one:
  // no drop, no error, no loss, p.wrote still climbing, and the receiver
  // bright-frozen. Sharing is now prevented at the tap; this counts any
  // recurrence, and e2e-pipe LEG 1B fails on the first one.
  if (head.bytes.byteLength === 0) p.detached = (p.detached || 0) + 1;
  else p.lastBytes = head.bytes.byteLength;
  // FORWARD LATENCY: content arrival at the tap to its write here (the hop's own delay before the pacer)
  if (head.at) { const l = nowMs() - head.at; p.latN = (p.latN || 0) + 1; p.latEw = p.latN === 1 ? l : p.latEw * 0.9 + l * 0.1; if (l > (p.latMax || 0)) p.latMax = l; }
  // WRITE LOG: the last 64 writes' wall time and size, read only by a stats ask with wlog (per-frame hop timing)
  (p.wlog || (p.wlog = [])).push([Date.now(), head.bytes.byteLength]); if (p.wlog.length > 64) p.wlog.shift();
  try { frame.data = head.bytes; writer.write(frame).then(() => { p.wrote++; p.lastWriteAt = Date.now(); }, () => { p.swapErr++; }); }
  catch (err) { p.swapErr++; }
}
// AN ENCODE-ONCE PIPE NEVER DROPS A TEMPLATE IT CAN STILL USE. The far end follows the carrier encoder's own chain of
// frames (each names the one it builds on), so a template thrown away mid-chain leaves every later one hanging until
// the next key template, and the far end frozen for as long. A forwarding pipe drops the odd template and heals on
// the next key from upstream; my own picture can do better, because its key is one encode away. So templates wait
// here, in order (p.th), and each leaves with the next frame of its own kind:
//   a key template with no key to carry (the far end asked for one, or the carrier's encoder opened a new chain):
//     the frames waiting are dropped, the one encoder is asked for a key, and the template leaves with that key;
//   a key to carry and only delta templates waiting: those are dropped (a key template restarts the chain) and a key
//     template is minted;
//   more templates than frames (a doubled ask): the spare one carries the next frame, no new one is minted.
const ENC_TH_MAX = 4;
// The far end wants a key (or the chain broke): the frames waiting are dropped up to the newest key among them, or all
// of them, and then the one encoder is asked for a key.
function encNeedKey(p, pipeId) {
  let ki = -1;
  for (let qi = p.q.length - 1; qi >= 0; qi--) if (p.q[qi].type === 'key') { ki = qi; break; }
  if (ki >= 0) { if (ki > 0) p.q.splice(0, ki); return true; }
  p.q.length = 0; p.needKey = true; p.nkDrop = 0; p.seeded = false; askKey(p.srcId, pipeId);
  return false;
}
function encBreak(p, pipeId) { const th = p.th || (p.th = []); p.thDrop = (p.thDrop || 0) + th.length; th.length = 0; p.thBreak = true; encNeedKey(p, pipeId); }
function encPair(p, pipeId) {
  const th = p.th || (p.th = []);
  // a template that has waited too long carries a stale time: start over at a key
  if (th.length && nowMs() - th[0].at > (p.hold || 0) + ENC_T.TH_OLD) encBreak(p, pipeId);
  while (th.length && p.q.length) {
    const head = p.q[0], t = th[0];
    if (!due(p, head)) break;
    if ((t.f.type === 'key') === (head.type === 'key')) { th.shift(); swapWrite(p, t.f, head, t.w); continue; }
    if (t.f.type === 'key') { p.thKey = (p.thKey || 0) + 1; if (!encNeedKey(p, pipeId)) break; continue; }
    th.shift(); p.thDrop = (p.thDrop || 0) + 1;
  }
  if (p.q.length && !th.length && due(p, p.q[0])) { p.q[0].asked = true; if (!mintIn(p, p.q[0].type === 'key')) postMessage({ op: 'want', pipeId, key: p.q[0].type === 'key', q: dueN(p) }); p.askAt = nowMs(); p.askOpen = true; }
}
function encTemplate(p, pipeId, frame, writer) {
  const th = p.th || (p.th = []);
  if (p.paused) { p.thDrop = (p.thDrop || 0) + th.length + 1; th.length = 0; p.thBreak = true; return; }   // a parked link's templates are not kept: it starts over at a key
  if (frame.type === 'key') { p.thDrop = (p.thDrop || 0) + th.length; th.length = 0; }   // a key template restarts the chain: the ones before it are not needed
  else if (p.thBreak) { p.thDrop = (p.thDrop || 0) + 1; return; }   // the chain is broken: only a key template restarts it
  p.thBreak = false;
  th.push({ f: frame, w: writer, at: nowMs() });
  if (th.length > ENC_TH_MAX) { encBreak(p, pipeId); return; }   // templates with nothing to carry: start over at a key
  if (frame.type === 'key' && !(p.q.length && p.q[0].type === 'key')) { p.thKey = (p.thKey || 0) + 1; if (!encNeedKey(p, pipeId)) return; }
  encPair(p, pipeId);
}
function pipeFor(id) {
  let p = pipes.get(id);
  if (!p) { p = { writer: null, q: [], needKey: true, mime: null, tmplMime: null, wrote: 0, dropped: 0, swapErr: 0, kfAsk: 0, lastWriteAt: 0, misreported: false }; pipes.set(id, p); }
  return p;
}
// ASK THE UPSTREAM FOR A KEY, HOP-LOCALLY (the stg-freeze fix, measured
// 2026-08-04 across devices). The tap is a RECEIVER transform, and the spec
// gives it sendKeyFrameRequest(): one RTCP PLI to whatever feeds THIS hop —
// the producer's real encoder (camera or canvas, both answer in <100ms,
// measured) or an upstream hop's carrier mint (whose key template against a
// delta-only queue re-fires this same ask at THAT hop — the request chains
// to the producer entirely in RTCP + worker logic). This replaces the mx-kf
// DC walk as the primary lever: the walk needed every hop's claim chain
// healthy and ended in a producer-side capture nudge that could stall the
// blur pipe's encoder for 10-20s (the freeze's engine). The kf-need message
// remains as the fallback when SKR is absent.
function askKey(srcId, pipeId) {
  { const E = encs.get(srcId); if (E) {   // my own encode-once source: its encoder makes the key (encRun), no walk to a producer
    E.keyNext = true; const p0 = pipeId && pipes.get(pipeId);
    if (p0) { p0.skr = (p0.skr || 0) + 1; if (!p0.wrote && !p0.firstKey) { p0.firstKey = true; E.keyForce = true; } }   // a link that has shown nothing yet does not wait out the key limit
    encKeyNow(E); return; } }
  // BOTH LEVERS, ALWAYS (frza19). SKR is one RTCP PLI to whatever feeds this
  // hop — which only works when that is a REAL encoder (the producer's
  // camera/canvas): Chromium does not latch a PLI into a demand-minted
  // captureStream(0) carrier, so across PIPED hops the SKR chain dies at the
  // first carrier (measured: startup stalls healed in 145-185s instead of
  // seconds — the ask never crossed the first piped upstream). The kf-need
  // page walk (mx-kf over the DC, hop-by-hop to the producer, resolved by
  // the sender-side jiggle) is the mechanism that crosses piped hops — it is
  // NOT a fallback, it is the primary for deep chains. Fire both; the page
  // rate-limits the walk per key (2s) and skrLast bounds the RTCP side.
  // ONE TAP FEEDS MANY PIPES, AND THE WALK IS PER PIPE.
  //
  // skrLast is keyed by srcId — the TAP — which is right for the RTCP side: one
  // PLI upstream serves every pipe hanging off that tap, so bounding it per tap
  // is the whole point. It was ALSO gating the kf-need walk, which is per PIPE,
  // by returning before it. That breaks the promise made three lines above
  // ("Fire both"), and it breaks it DETERMINISTICALLY:
  //
  // the dark-tap timer below iterates every pipe SYNCHRONOUSLY in one tick, so
  // all siblings on a tap call in the same millisecond. The first sets skrLast;
  // every other one hits the 250ms guard and returns, firing neither the PLI
  // (fine — shared) nor its own walk (not fine — its own). Map iteration is
  // insertion order, so the SAME pipe wins every tick forever and a sibling
  // that needs a key can never ask for one. It stays needKey, drops all delta
  // content, and its receiver bright-freezes while the winner plays perfectly.
  //
  // That is the shape measured all along: one sender, one feed, two
  // destinations, 26-of-32 frames decoded at one and 1-of-32 at the other; and
  // it is why LEG 1 (a single pipe on a tap) has always passed while LEG 3
  // (many) fails — the bug needs a sibling to exist.
  const now = Date.now();
  const p = pipeId && pipes.get(pipeId); if (p) p.skr = (p.skr || 0) + 1;
  // PER-PIPE: always. The page rate-limits this walk per key (2s) already, so
  // it cannot storm, and it is the only ask that crosses a piped upstream.
  if (pipeId) postMessage({ op: 'kf-need', pipeId });
  // PER-TAP: bounded, because one RTCP PLI covers every pipe on this tap.
  if (now - (skrLast.get(srcId) || 0) < 250) return;
  skrLast.set(srcId, now);
  const t = tapTs.get(srcId);
  if (t && t.sendKeyFrameRequest) { try { const pr = t.sendKeyFrameRequest(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {} }
}
// THE DARK-TAP HOLE (frza4): every ask site below is FRAME-driven, so a pipe
// whose tap receives NOTHING asked exactly once (at route) and then fell
// silent forever — nva1 sent 105 PLIs into a husk pipe whose upstream was
// never re-asked. A starving pipe re-asks on a timer until key content lands.
setInterval(() => {
  for (const [id, p] of pipes) if (!p.paused && p.needKey && p.srcId) { seedKey(p.srcId, id); askKey(p.srcId, id); }
}, 2000);
// A WANT CAN LAND ON NO ENCODER. The template mint is one requestFrame on a
// captureStream(0) canvas, and a frame requested before the sender's line is
// negotiated (a pipe is routed, then the offer travels) reaches no encoder:
// it is simply gone, and a queue whose head is a seeded key, with a still
// source adding nothing behind it, would wait for a template forever. So a
// non-empty queue that has not been written for half a second asks again,
// typed by its head; an extra delta template is dropped free at the idle
// gate, an extra key template is one tiny resize.
// The same holds for ANY lost template, not only the first: every queued frame
// waits for a template, so one the encoder dropped leaves a frame behind for
// good, and each later frame ships one content beat late (measured: a standing
// q of 1 held every 8 fps Stadium forward at 205-218 ms). So an ask that no
// template answered within its due time asks again, until the queue is empty.
// Due = twice this pipe's own measured ask-to-template time, at least
// CATCH_MIN_MS: a slow template is not taken for a lost one. Each re-ask that
// goes unanswered doubles the wait, up to CATCH_MAX_MS (a carrier not yet
// negotiated answers nothing, and is asked at the old half-second beat).
const CATCH_MIN_MS = 30, CATCH_MAX_MS = 500;
setInterval(() => {
  const now = nowMs();
  for (const [id, p] of pipes) {
    if (p.holdT !== undefined && p.hold !== p.holdT) {
      const step = HOLD_GLIDE * Math.max(0, now - (p.glideAt || now));
      p.hold = Math.abs(p.holdT - (p.hold || 0)) <= step ? p.holdT : (p.hold || 0) + Math.sign(p.holdT - (p.hold || 0)) * step;
    }
    p.glideAt = now;
    if (p.paused || !p.q.length) continue;
    const h = p.q[0];
    if (p.hold && h.at && !due(p, h)) continue;   // its time has not come: neither a first ask nor a re-ask
    if (p.hold && h.at && !h.asked) { if (!due(p, h)) continue; h.asked = true; want(id, h.type === 'key', dueN(p)); continue; }
    const dueMs = Math.min(CATCH_MAX_MS, Math.max(CATCH_MIN_MS, 2 * (p.tlEw || 0)) * Math.pow(2, p.reAskN || 0));
    if (now - (p.askAt || 0) < dueMs) continue;
    p.reWant = (p.reWant || 0) + 1; p.reAskN = (p.reAskN || 0) + 1;
    want(id, p.q[0].type === 'key', dueN(p));
  }
}, 10);
onmessage = (e) => {
  const m = e.data;
  if (m.op === 'route') {
    let s = taps.get(m.srcId); if (!s) { s = new Set(); taps.set(m.srcId, s); } s.add(m.pipeId);
    const p = pipeFor(m.pipeId); p.srcId = m.srcId; p.seeded = false; if (m.tid) p.tid = m.tid;
    { const E = encs.get(m.srcId); if (E) { p.enc = true; if (E.dt !== undefined) { p.hold = p.holdT = E.dt; p.holdRoom = Math.ceil(E.dt / 1000 * (E.fps || 30) * 2); } } }   // an encode-once pipe starts at its source's hold, no glide from zero
    seedKey(m.srcId, m.pipeId); // the last key paints the viewer now; the ask below brings a fresh one
    askKey(m.srcId, m.pipeId); // a fresh pipe is mid-GOP by construction — don't wait for the drop streak
  }
  else if (m.op === 'pause') { const p = pipeFor(m.pipeId); p.paused = true; p.q.length = 0; if (p.enc) { if (p.th) p.th.length = 0; p.thBreak = true; } }
  else if (m.op === 'unpause') { const p = pipeFor(m.pipeId); p.paused = false; p.needKey = true; p.nkDrop = 0; p.seeded = false; seedKey(p.srcId, m.pipeId); askKey(p.srcId, m.pipeId); }
  else if (m.op === 'keykick') {
    // THE CONSUMER'S PLIs, SEEN FROM THE PAGE (frza18). A consumer that
    // missed a pipe's birth key can never recover through the carrier
    // encoder: Chromium does NOT latch a PLI into a demand-minted
    // captureStream(0) encoder (measured in vivo — 1305 PLIs, 1655 written
    // templates, ZERO key templates minted), so the kdrop tunnel never
    // fires and the stream stays keyless forever while bytes flow. The page
    // polls the sender's outbound pliCount instead and kicks: force a key
    // ask upstream so key CONTENT arrives, and the page mints the key
    // template to pair with it.
    // The consumer lost its reference, so deltas are useless to it until a
    // key: restart the GOP here and re-send the last key at once (a still
    // source will never mint another one).
    const p = pipes.get(m.pipeId);
    if (p && !p.paused && p.srcId) { p.kick = (p.kick || 0) + 1; p.q.length = 0; p.needKey = true; p.nkDrop = 0; p.seeded = false; seedKey(p.srcId, m.pipeId); askKey(p.srcId, m.pipeId); }
  }
  else if (m.op === 'reroute') {
    // CONTAINER IDENTITY (2026-08-08): a live pipe's SOURCE moved (the
    // upstream claim swapped vias, or the producer's track swapped) — repoint
    // the route; the sender, carrier and downstream m-line never move. The
    // pipe restarts clean at the next key (needKey), never mid-GOP; a codec
    // change surfaces as the ordinary mismatch and the page re-lanes.
    releaseTap(taps, tapTs, skrLast, m.oldSrcId, m.pipeId);
    let s = taps.get(m.srcId); if (!s) { s = new Set(); taps.set(m.srcId, s); } s.add(m.pipeId);
    const p = pipeFor(m.pipeId);
    p.srcId = m.srcId; p.q.length = 0; p.needKey = true; p.nkDrop = 0; p.mime = null; p.seeded = false;
    seedKey(m.srcId, m.pipeId);
    askKey(m.srcId, m.pipeId);
  }
  else if (m.op === 'hold') { const p = pipes.get(m.pipeId); if (p) { p.holdT = Math.max(0, +m.ms || 0); p.holdRoom = Math.max(0, m.room | 0, p.q.length); } }
  else if (m.op === 'carrier') { const p = pipeFor(m.pipeId); try { p.cw = m.writable.getWriter(); } catch (e) { p.cw = null; } if (p.cw && p.q.length && due(p, p.q[0])) mintIn(p, p.q[0].type === 'key'); }
  else if (m.op === 'enc') {
    // a source's frames (a new track of the same source replaces the old one: the next film, a camera swap)
    if (m.T) ENC_T = m.T;
    let E = encs.get(m.srcId);
    if (!E) { E = { srcId: m.srcId, enc: null, t0: new Map(), win: [], bps: 1000000, fps: 30, slowN: 0, upN: 0 }; encs.set(m.srcId, E); }
    if (m.bps) E.bps = m.bps; if (m.fps) E.fps = m.fps;
    if (m.codec) { const h = m.codec === 'h264'; if (E.h264 !== h) { E.h264 = h; try { if (E.enc && E.enc.state !== 'closed') E.enc.close(); } catch (err) {} E.enc = null; } }
    if (m.dtAdd !== undefined) E.dtAdd = +m.dtAdd || 0;   // measurement only: a longer wait than the encoder needs
    if (m.readable) {
      try { if (E.reader) E.reader.cancel().catch(() => {}); } catch (err) {}
      let reader = null; try { reader = m.readable.getReader(); } catch (err) {}
      E.reader = reader; E.keyNext = true; E.keyAt = 0;   // a new picture (the next film, a camera swap) is keyed at once
      if (reader) encRun(E, reader);
    }
  }
  else if (m.op === 'enc-stop') encStop(m.srcId);
  else if (m.op === 'unroute') { releaseTap(taps, tapTs, skrLast, m.srcId, m.pipeId); pipes.delete(m.pipeId); }
  else if (m.op === 'stats') {
    const out = {};
    for (const [id, p] of pipes) out[id] = { q: p.q.length, wrote: p.wrote, seen: p.seen || 0, tmpl: p.tmpl || 0, primed: p.primed || 0, dropped: p.dropped, swapErr: p.swapErr, kfAsk: p.kfAsk, kdrop: p.kdrop || 0, thDrop: p.thDrop || 0, thKey: p.thKey || 0, th: p.th ? p.th.length : 0, nkDrop: p.nkDrop || 0, skr: p.skr || 0, seeded: p.seedN || 0, reWant: p.reWant || 0, paused: !!p.paused, needKey: !!p.needKey, lastWriteAt: p.lastWriteAt, mime: p.mime, tmplMime: p.tmplMime, detached: p.detached || 0, lastBytes: p.lastBytes || 0, inWorker: !!p.cw, mints: p.mints || 0, mintErr: p.mintErr || 0, lat: p.latN ? Math.round(p.latEw) : null, latMax: p.latMax ? Math.round(p.latMax) : null, latN: p.latN || 0, tl: p.tlN ? Math.round(p.tlEw) : null, hold: Math.round(p.hold || 0), holdT: p.holdT || 0 };
    if (m.wlog) for (const [id, p] of pipes) if (out[id]) out[id].wlog = (p.wlog || []).slice();
    postMessage({ op: 'stats', seq: m.seq, stats: out });
  }
};
onrtctransform = (e) => {
  const t = e.transformer, o = t.options || {};
  if (o.role === 'tap' && o.srcId) {
    tapTs.set(o.srcId, t);
    // pipes routed before this tap's transformer arrived asked into the void —
    // re-ask now that the SKR handle exists (attach-time, not first-frame: a
    // fully starved upstream delivers no frames to hang the re-ask on)
    const rt = taps.get(o.srcId);
    if (rt) for (const pid of rt) { const rp = pipes.get(pid); if (rp && rp.needKey && !rp.paused) { seedKey(o.srcId, pid); askKey(o.srcId, pid); break; } }
  }
  const reader = t.readable.getReader();
  const writer = t.writable.getWriter();
  (async () => {
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done) { if (o.role === 'tap') { lastKey.delete(o.srcId); if (tapTs.get(o.srcId) === t) tapTs.delete(o.srcId); } break; }
      if (o.role === 'tap') {
        const routed = taps.get(o.srcId);
        // COPY EARLY: the passthrough write below detaches frame.data. Every
        // key is copied, routed or not: the last one seeds any pipe that
        // needs a key while the source is still (seedKey).
        let bytes = null, ts = 0, mime = null;
        const isKey = frame.type === 'key';
        if (isKey || (routed && routed.size)) { try { bytes = frame.data.slice(0); const md = frame.getMetadata(); ts = md.rtpTimestamp; mime = md.mimeType || null; } catch (err) {} }
        if (isKey && bytes) lastKey.set(o.srcId, { bytes: bytes.slice(0), mime });
        if (routed && routed.size) pushContent(o.srcId, bytes, frame.type, ts, mime, 0);
        writer.write(frame); // local decode unaffected
      } else if (o.role === 'pipe') {
        const p = pipeFor(o.pipeId);
        if (p.tid && o.tid && p.tid !== o.tid) continue;   // a late template of the sender this pipe had before: not this pipe's
        p.tmpl = (p.tmpl || 0) + 1;
        // ask-to-template time (the first template after an ask): what the catch-up's due time is made of
        p.reAskN = 0;   // answered: the next loss is caught at the short wait again
        if (p.askOpen) { p.askOpen = false; const tl = nowMs() - p.askAt; p.tlN = (p.tlN || 0) + 1; p.tlEw = p.tlN === 1 ? tl : p.tlEw * 0.9 + tl * 0.1; }
        p.writer = p.writer || writer;
        try { const md = frame.getMetadata(); p.tmplMime = md.mimeType || null; } catch (err) {}
        // Known codecs must match (p.mime !== p.tmplMime). A missing mimeType
        // used to skip the guard, so a wrong-codec pipe shipped garbage.
        // After 8 templates, once content has been seen, an unknown mime
        // is a mismatch too and the page falls back to transcode.
        if ((p.mime && p.tmplMime && p.mime !== p.tmplMime) || codecMismatch(p.mime, p.tmplMime, p.tmpl, p.seen || 0)) {
          if (!p.misreported) { p.misreported = true; postMessage({ op: 'codec-mismatch', pipeId: o.pipeId, mime: p.mime || null, tmplMime: p.tmplMime || null }); }
          continue; // drop templates; page falls back to transcode
        }
        if (p.enc) { encTemplate(p, o.pipeId, frame, writer); continue; }
        if (!p.q.length) {
          // NO PRIMER, EVER (frza12 closed the loop the primer opened). The
          // original cold-start deadlock ("nothing ever shipped -> consumer
          // never decodes -> never PLIs -> no key templates -> kfAsk 145,
          // wrote 0") predates the demand KEY MINT: today key content heading
          // the queue posts want{key:true} and the carrier's 1px resize mints
          // a key template on demand — no consumer RTCP required. The primer
          // that papered over it shipped a 48px CARRIER-JUNK keyframe to the
          // consumer, and on a freshly (re)shipped pipe that junk key ARRIVED
          // FIRST, so the consumer's decoder started life at 48x48 and the
          // real content stream behind it decoded 1-2 frames and wedged
          // (frza12: fdec 2, kdec 1, four minutes bright-frozen; frza6: the
          // same junk leaking MID-stream froze half the room for 120s).
          // A template on an idle queue — any type — is either the consumer's
          // tunneled PLI (ask upstream for real key content) or carrier
          // noise (drop free). The FIRST WRITE of every pipe is now always a
          // PAIRED REAL CONTENT KEY.
          if (frame.type === 'key') {
            p.kdrop = (p.kdrop || 0) + 1;
            if (p.kdrop === 3 || p.kdrop % 30 === 0) askKey(p.srcId || o.srcId, o.pipeId); // p.srcId: a reroute moved the source, o.srcId is the transform's first
          }
          continue;
        }
        const head = p.q[0];
        if (!due(p, head) && !(head.type !== 'key' && frame.type === 'key')) continue;   // early: the head's time has not come
        if (head.type === 'key' && frame.type !== 'key') {
          // key content, delta template — re-ask for a KEY mint; if this keeps
          // starving something is broken upstream of the mint, tell the page.
          p.kfAsk++;
          want(o.pipeId, true);
          if (p.kfAsk === 30 || p.kfAsk % 120 === 0) postMessage({ op: 'kf-need', pipeId: o.pipeId });
          continue;
        }
        if (head.type !== 'key' && frame.type === 'key') {
          // key template + delta-only queue = the CONSUMER's PLI, tunneled
          // through the carrier encoder — it wants key content we don't have.
          // Ask THIS hop's upstream (rate-limited by the counter shape); at a
          // piped upstream the ask re-tunnels the same way, hop by hop to the
          // producer's real encoder.
          // THE COUNTER COUNTS PER GOP, NOT PER WRITE (2026-10-19, chaos-1019
          // share black 14+ s). Chromium DOES latch the consumer's PLIs into
          // the carrier encoder (measured: pliRx 209, kenc 105 on one hop),
          // so the key templates arrive one between every two delta writes;
          // the delta write below used to zero kdrop each time, so it went
          // 0,1,0,1 and the ask at 3 never fired: one kf-need in 42 s, the
          // viewer at fdec 0 behind 200 unanswered PLIs. A tunneled PLI
          // means the consumer has no reference: restart the GOP like a
          // keykick (seed the last key so a still share paints now, hold
          // deltas until a fresh key lands) and ask upstream.
          p.kdrop = (p.kdrop || 0) + 1;
          if (p.kdrop === 3) { p.q.length = 0; p.needKey = true; p.nkDrop = 0; p.seeded = false; seedKey(p.srcId || o.srcId, o.pipeId); }
          if (p.kdrop === 3 || p.kdrop % 30 === 0) askKey(p.srcId || o.srcId, o.pipeId); // p.srcId: a reroute moved the source, o.srcId is the transform's first
          continue;
        }
        swapWrite(p, frame, head, writer);
      } else writer.write(frame);
    }
  })();
};
`;

  let worker = null, statsSeq = 0, tidSeq = 0;
  const statsWaiters = new Map(); // seq -> resolve. A late reply must not satisfy the next caller.
  const carriers = new Map(); // pipeId -> carrier (the demand mint 'want' resolves against)
  const wantN = new Map();    // pipeId -> want messages received (chain forensics)
  const lastWant = new Map(); // pipeId -> { q, at } — the worker-reported backlog (drainer input)
  // THE DRAINER (frza11): demand-minting is 1-for-1 and the want->postMessage->
  // requestFrame round trip occasionally loses a beat, so a STANDING deficit
  // accumulates (+1 queued frame per ~16 content frames, measured) until QMAX
  // overflow re-keys the whole downstream. Extra mints must live in SEPARATE
  // tasks (same-task requestFrames coalesce into one capture), so a 33ms tick
  // mints one catch-up template per backlogged pipe until the report drains.
  // Idle safety: a report older than 1s is stale (content stopped — its wants
  // stopped too); an over-minted delta template is dropped free at the
  // worker's idle-queue gate.
  // THE DRAINER (measured 2026-08-10, docs/bug-pipe-stg-freeze-2026-08-05.md).
  // The drainer is the only thing that mints BEYOND 1-for-1 demand, and the
  // stg-freeze chain profile found the over-mint ratio tracking decode failure
  // almost perfectly: at one stall, mints/wants of 1.00 decoded 29 of 29, 1.03
  // decoded 15 of 31, and 1.26 decoded 4 of 30. Dropping an over-minted delta
  // in the WORKER does not un-mint the canvas frame — Chrome still encodes and
  // sends it, carrying no swapped payload — so the suspicion is that catch-up
  // mints corrupt the receiver's reference chain (measured and kept: the drain
  // is always on).
  let drainTimer = null;
  // 33ms catch-up mints only while a carrier is registered.
  function startDrain() {
    if (drainTimer) return;
    drainTimer = setInterval(() => {
      const now = Date.now();
      for (const [pid, w] of lastWant) {
        if (w.q > 2 && now - w.at < 1000) { const cr = carriers.get(pid); if (cr) { cr.mint(false); w.q--; } }
      }
    }, 33);
  }
  function stopDrain() {
    if (!drainTimer || carriers.size) return;
    clearInterval(drainTimer);
    drainTimer = null;
  }
  const listeners = { 'kf-need': [], 'codec-mismatch': [], 'enc-stat': [], 'enc-dead': [] };
  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'application/javascript' })));
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.op === 'stats') {
        const w = m.seq != null ? statsWaiters.get(m.seq) : undefined;
        if (w) { statsWaiters.delete(m.seq); w(m.stats); }
      }
      else if (m.op === 'want') {
        const cr = carriers.get(m.pipeId);
        if (cr) cr.mint(m.key);
        // CATCH-UP (frza10/11): record the backlog for the drainer below. A
        // synchronous mint BURST here does nothing — captureStream coalesces
        // every requestFrame inside one task into a single captured frame at
        // the next compositor tick (measured: 2-4x burst mints left the climb
        // at exactly +1 queued frame per ~16 content frames, then QMAX).
        lastWant.set(m.pipeId, { q: m.q | 0, at: Date.now() });
        wantN.set(m.pipeId, (wantN.get(m.pipeId) || 0) + 1);
      }
      else if (listeners[m.op]) for (const fn of listeners[m.op]) { try { fn(m); } catch (err) {} }
    };
    return worker;
  }

  // ---- page-side plumbing ---------------------------------------------------
  const tapped = new WeakSet(); // receivers that already wear a tap transform

  // Attach the tap to a receiver (idempotent — a transform is set once and the
  // worker's routing table decides whether its frames go anywhere).
  function tapReceiver(receiver, srcId) {
    if (!supported() || !receiver) return false;
    if (!tapped.has(receiver)) {
      try { receiver.transform = new RTCRtpScriptTransform(ensureWorker(), { role: 'tap', srcId }); tapped.add(receiver); }
      catch (e) { return false; }
    }
    return true;
  }

  // The TEMPLATE MINT: a tiny canvas whose only job is making the sender emit
  // frame objects for the worker to repack. Its pixels are never seen (every
  // frame's data is replaced); its size is the entire encode cost. DEMAND-
  // MINTED: captureStream(0) emits nothing on its own — the worker asks for
  // exactly one template per queued content frame ('want'), so pacing follows
  // the content natively, idle costs zero encodes, and a backlog drains as
  // fast as we ask. A KEY mint is a 1px resize before the capture: the
  // resolution change forces the carrier encoder to open a new GOP (the only
  // JS-reachable keyframe trigger — transformer.generateKeyFrame is absent on
  // this Chromium, measured).
  // A WORKER-MINTED CARRIER where the browser has a track generator whose
  // writable can move to the worker (Chromium): the forward then never
  // touches the main thread. Elsewhere, the canvas carrier below.
  const genOk = () => { try { return typeof MediaStreamTrackGenerator === 'function' && typeof VideoFrame === 'function' && typeof OffscreenCanvas === 'function'; } catch (e) { return false; } };
  function makeCarrier() {
    if (typeof document === 'undefined') return null;
    if (genOk()) {
      try {
        const gen = new MediaStreamTrackGenerator({ kind: 'video' });
        return { track: gen, gen: true, writable: gen.writable, mint() { this.mints = (this.mints || 0) + 1; }, stop() { try { gen.stop(); } catch (e) {} } };
      } catch (e) {}
    }
    const c = document.createElement('canvas');
    // CARRIER SIZE IS A BISECT LEVER (gifos_pipe_carrier=big). The carrier's
    // pixels are never seen, so 48px is the cheapest possible encode — but a
    // 48x48 nearly-static source is also what Chrome sizes the encoder from,
    // and it was measured landing on the 30 kbps allocator floor with half a
    // megabit free. The whole lane is isolated as the freeze's owner
    // (docs/bug-pipe-stg-freeze-2026-08-05.md, 4-0 vs 0-4 coverage-gated), so
    // its internals are what is left to bisect, and size is the one that
    // changes the encoder's whole regime. Default unchanged.
    const BIG = (() => { try { return localStorage.getItem('gifos_pipe_carrier') === 'big'; } catch (e) { return false; } })();
    const SIDE = BIG ? 320 : 48;
    c.width = SIDE; c.height = SIDE;
    const ctx = c.getContext('2d');
    let n = 0, kside = SIDE, flipAt = 0;
    const KEY_FLIP_MS = TM.KEY_FLIP_MS; // longer than a capture takes on a busy page
    const paint = () => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); ctx.fillStyle = '#111'; ctx.fillRect(++n % 40, (n >> 3) % 40, 2, 2); };
    paint();
    const stream = c.captureStream(0);
    const track = stream.getVideoTracks()[0];
    return {
      track,
      mint(key) {
        this.mints = (this.mints || 0) + 1;
        // One size change per capture. The worker wants a key on every content frame and every delta template, so two
        // wants between captures flipped the size there and back: the encoder saw no change and a relayed picture froze.
        const nowMs = Date.now();
        if (key && nowMs - flipAt >= KEY_FLIP_MS) { flipAt = nowMs; kside = kside === SIDE ? SIDE - 1 : SIDE; c.width = kside; c.height = kside; }
        paint();
        try { track.requestFrame ? track.requestFrame() : stream.requestFrame(); } catch (e) {}
      },
      stop() { try { stream.getTracks().forEach((t) => t.stop()); } catch (e) {} },
    };
  }

  // Wire a sender (already carrying a carrier track) as the pipe for srcId.
  function pipeSender(sender, srcId, pipeId, carrier) {
    if (!supported() || !sender) return false;
    try {
      const tid = ++tidSeq;
      sender.transform = new RTCRtpScriptTransform(ensureWorker(), { role: 'pipe', pipeId, srcId, tid });
      if (carrier) { carriers.set(pipeId, carrier); if (!carrier.gen) startDrain(); }
      if (carrier && carrier.gen && carrier.writable && !carrier.moved) { carrier.moved = true; ensureWorker().postMessage({ op: 'carrier', pipeId, writable: carrier.writable }, [carrier.writable]); }   // before the route: its first want mints here
      ensureWorker().postMessage({ op: 'route', srcId, pipeId, tid });
      return true;
    } catch (e) { return false; }
  }
  function pausePipe(pipeId, paused) { if (worker) worker.postMessage({ op: paused ? 'pause' : 'unpause', pipeId }); }
  // Repoint a live pipe at a new tapped source (container identity: the
  // sender, carrier and downstream m-line never move; only the route does).
  // The caller taps the new receiver first — reroute is just the table flip.
  // How long this pipe's content waits before it is written (the feed's sound delay on this seat), and how many more
  // frames its queue may hold meanwhile. 0 lifts the hold.
  function holdPipe(pipeId, ms, room) { if (worker) worker.postMessage({ op: 'hold', pipeId, ms: Math.max(0, +ms || 0), room: Math.max(0, room | 0) }); }
  function reroute(pipeId, oldSrcId, srcId) { if (worker) worker.postMessage({ op: 'reroute', oldSrcId, srcId, pipeId }); }
  // The page-side half of the keykick (see the worker's 'keykick' comment):
  // ask upstream for key content AND mint a key-typed template to pair with
  // it when it lands. Rate-limit at the caller (the pipe watchdog's 5s beat).
  function keyKick(pipeId) {
    if (!worker) return;
    worker.postMessage({ op: 'keykick', pipeId });
    const cr = carriers.get(pipeId);
    if (cr) cr.mint(true);
  }
  function unpipe(srcId, pipeId) {
    const cr = carriers.get(pipeId);
    if (cr) { carriers.delete(pipeId); try { cr.stop(); } catch (e) {} }
    lastWant.delete(pipeId);
    wantN.delete(pipeId);
    if (worker) worker.postMessage({ op: 'unroute', srcId, pipeId });
    stopDrain();
  }
  // ---- encode once (the worker's encRun) ------------------------------------
  // encSource(srcId, track, {bps, fps}): this seat's own picture, encoded once for every link that carries it. The
  // links are wired like any pipe: pipeSender(sender, srcId, pipeId, carrier). A new track under the same srcId
  // replaces the old one without touching the links. Where the browser cannot (no track processor, no encoder, no
  // worker-minted carrier), this returns false and each link keeps its own encoder.
  const encOk = () => { try { return supported() && genOk() && typeof MediaStreamTrackProcessor === 'function' && typeof VideoEncoder === 'function'; } catch (e) { return false; } };
  const encSrcs = new Map(); // srcId -> { track, bps, fps, codec }
  // Which codecs the one encoder can make here ('h264', 'vp8'): asked once, known a moment after the page loads.
  // Asked only where the one encoder can run at all (encOk). The question is not free everywhere: on Linux WebKit
  // (GStreamer; no script transform, so no pipe lane) one isConfigSupported call left every link's own video encoder
  // unable to make a frame, and the page froze at its first link (a WebKit host let nobody in: phones/ipad-hear).
  const encCan = { h264: false, vp8: false };
  (function () {
    try {
      if (!encOk() || !VideoEncoder.isConfigSupported) return;
      const ask = (name, cfg) => VideoEncoder.isConfigSupported(Object.assign({ width: 640, height: 360, bitrate: 1000000, framerate: 24, latencyMode: 'realtime' }, cfg)).then((r) => { encCan[name] = !!(r && r.supported); }, () => {});
      ask('h264', { codec: 'avc1.42E01F', avc: { format: 'annexb' } }); ask('vp8', { codec: 'vp8' });
    } catch (e) {}
  })();
  const encMakes = (codec) => !!encCan[codec];
  function encSource(srcId, track, opts) {
    if (!encOk() || !track || track.kind !== 'video' || track.readyState === 'ended') return false;
    const o = opts || {}, cur = encSrcs.get(srcId);
    const bps = o.bps || (cur && cur.bps) || 0, fps = o.fps || (cur && cur.fps) || 0, codec = o.codec || (cur && cur.codec) || 'vp8';
    if (!encCan[codec]) return false;
    try {
      if (cur && cur.track === track) {
        if (cur.bps !== bps || cur.fps !== fps || cur.codec !== codec) { cur.bps = bps; cur.fps = fps; cur.codec = codec; ensureWorker().postMessage({ op: 'enc', srcId, bps, fps, codec }); }
        return true;
      }
      const proc = new MediaStreamTrackProcessor({ track, maxBufferSize: 2 });
      ensureWorker().postMessage({ op: 'enc', srcId, readable: proc.readable, bps, fps, codec, dtAdd: o.dtAdd, T: { KEY_MIN: TM.ENC_KEY_MIN_MS, STAT: TM.ENC_STAT_MS, WIN: TM.ENC_WIN_MS, DT_STEP: TM.ENC_DT_STEP_MS, DT_MAX: TM.ENC_DT_MAX_MS, TH_OLD: TM.ENC_TH_OLD_MS } }, [proc.readable]);
      encSrcs.set(srcId, { track, bps, fps, codec });
      return true;
    } catch (e) { return false; }
  }
  function encStop(srcId) { if (!encSrcs.has(srcId)) return; encSrcs.delete(srcId); if (worker) worker.postMessage({ op: 'enc-stop', srcId }); }
  const encTrack = (srcId) => { const c = encSrcs.get(srcId); return c ? c.track : null; };
  function chain(pipeId) { const cr = carriers.get(pipeId); return { wants: wantN.get(pipeId) || 0, mints: cr ? (cr.mints || 0) : -1 }; }
  function stats(opts) {
    return new Promise((res) => {
      if (!worker) { res({}); return; }
      const seq = ++statsSeq;
      statsWaiters.set(seq, res);
      worker.postMessage({ op: 'stats', seq, wlog: !!(opts && opts.wlog) });
      setTimeout(() => { if (statsWaiters.get(seq) === res) { statsWaiters.delete(seq); res({}); } }, 1000);
    });
  }
  function _debugSizes() { return { wantN: wantN.size, lastWant: lastWant.size, carriers: carriers.size }; }
  function _workerSrc() { return WORKER_SRC; }
  function on(ev, fn) { if (listeners[ev]) listeners[ev].push(fn); }

  // Find the RTCRtpReceiver that owns a remote track — the tap point. The
  // caller hands us its live peer connections; a track with no receiver among
  // them is LOCAL (a packer canvas, my camera) and must NOT be piped: its
  // owner runs the real content encoder, which is the origin of the stream.
  function receiverForTrack(track, pcs) {
    for (const pc of pcs) {
      try { for (const r of pc.getReceivers()) if (r.track === track) return r; } catch (e) {}
    }
    return null;
  }

  GifOS.meshPipe = { supported, encOk, encMakes, encSource, encStop, encTrack, tapReceiver, pipeSender, pausePipe, holdPipe, keyKick, reroute, unpipe, makeCarrier, receiverForTrack, stats, chain, on, codecMismatch, releaseTap, _debugSizes, _workerSrc };
})(typeof window !== 'undefined' ? window : globalThis);
