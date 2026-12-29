/*
 * meet-pose.js — the person in my own camera's picture, found on this device (camera watch).
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved. Layer: Media plane (helper of js/core/media/plane-browser.js).
 *
 * A camera seat asks, now and then, where the person in its picture is: GifOS.pose.look(track) answers the 17 joints of
 * one person (nose, eyes, ears, shoulders, elbows, wrists, hips, knees, ankles) as [x, y, score] in shares of the picture,
 * or kp: null when nobody is there. The policy (when to look, what a fall is) is the Core's (js/meet-camwatch.js); this
 * file only looks.
 *
 * Nothing leaves the device. The model (MoveNet SinglePose Lightning, Apache-2.0) and its runtime (ONNX Runtime Web, the
 * one the explicit check already uses) are downloaded through the explicit check's own pinned loader (every byte checked
 * against js/safeguard/pose.json and video.json) and run in a worker with no network (js/safeguard/pose-worker.js). The
 * picture comes from my camera itself, never from my tile, which may show my own blur.
 *
 * Each look follows the person: it reads a square around where they were last seen (a small person in a wide picture is
 * too few pixels for the model otherwise). When it loses a person it just saw, it looks again at the whole picture and at
 * the square turned a quarter each way: the model knows upright people best, and a person on the floor lies sideways.
 *
 *   GifOS.pose.look(track) -> Promise<{ kp: [[x, y, s] x17] | null, ms, views }> | null (this device cannot run it)
 *                             | undefined (not ready yet: still loading, or no picture yet)
 *   GifOS.pose.state()     -> { state: 'idle' | 'loading' | 'ready' | 'off', why, load, warm, looks }
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.pose) return;
  const here = (function () {
    try { const s = root.document && root.document.currentScript; if (s && s.src) return s.src.replace(/[^/]*$/, ''); } catch (e) {}
    return '/js/';
  })();
  const DIR = here + 'safeguard/';
  const WEAK = 0.15, SURE = 0.3, TORSO = [5, 6, 11, 12];
  const torsoOf = (o) => (o[5 * 3 + 2] + o[6 * 3 + 2] + o[11 * 3 + 2] + o[12 * 3 + 2]) / 4;

  let state = 'idle', why = '', eng = null, info = { load: 0, warm: 0 }, looks = 0;
  let box = null;           // where the person was last seen: { cx, cy, side } in picture pixels
  let vid = null, vidTrack = null, cvs = null, ctx = null, size = 192;

  function unsupported() {
    if (typeof root.Worker !== 'function') return 'no workers';
    if (typeof root.WebAssembly !== 'object') return 'no WebAssembly';
    if (!(root.crypto && root.crypto.subtle)) return 'no secure context';
    if (!(GifOS.explicit && GifOS.explicit.pins)) return 'no model loader';
    return '';
  }
  const json = (u) => fetch(u, { credentials: 'omit' }).then((r) => { if (!r.ok) throw new Error('download failed: ' + u + ' HTTP ' + r.status); return r.json(); });

  function open() {
    if (eng) return eng;
    state = 'loading';
    eng = (async () => {
      const X = GifOS.explicit.pins;
      const c = await json(DIR + 'pose.json');
      const rc = await json(DIR + (c.runtimeFrom || 'video.json'));
      const cache = await X.cache();
      const pinOf = (base) => (f) => Object.assign({ url: String(base).replace(/\/+$/, '') + '/' + f.key }, f);
      const files = await X.fetchRuntime(rc.runtime, pinOf(rc.base), cache);
      const bytes = await X.pinned(pinOf(c.base || rc.base)(c.file), cache);   // one model host for every on-device model
      size = c.size || 192;
      const w = new Worker(DIR + 'pose-worker.js');
      const waiting = new Map(); let seq = 0;
      const once = (op) => new Promise((res, rej) => { waiting.set(op, { res, rej }); });
      w.onmessage = (ev) => {
        const m = ev.data || {};
        const k = m.op === 'joints' || m.op === 'error' ? m.seq : m.op, h = waiting.get(k);
        if (!h) return;
        waiting.delete(k);
        if (m.op === 'error' || m.ok === false) h.rej(new Error(m.error || 'pose worker failed')); else h.res(m);
      };
      w.onerror = (e) => { for (const [, h] of waiting) h.rej(new Error('pose worker stopped')); waiting.clear(); };
      const r1 = once('runtime'); w.postMessage({ op: 'runtime', files }); await r1;
      const r2 = once('model'); w.postMessage({ op: 'model', bytes, size }, [bytes]); const mm = await r2;
      info = { load: mm.load, warm: mm.warm };
      state = 'ready';
      return { run: (bufs) => { const s = ++seq; const p = once(s); w.postMessage({ op: 'run', seq: s, bufs }, bufs); return p; } };
    })();
    eng.catch((e) => { state = 'off'; why = String((e && e.message) || e); });
    return eng;
  }

  // My camera itself, in a video element of this file's own (never drawn on screen).
  function frameOf(track) {
    const doc = root.document;
    if (!doc) return null;
    if (!vid) {
      vid = doc.createElement('video'); vid.muted = true; vid.playsInline = true; vid.setAttribute('aria-hidden', 'true');
      vid.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      (doc.body || doc.documentElement).appendChild(vid);
    }
    if (vidTrack !== track) { vidTrack = track; vid.srcObject = new MediaStream([track]); box = null; try { const p = vid.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    return vid.videoWidth > 0 && vid.readyState >= 2 ? vid : null;
  }

  // One view: the square (cx, cy, side) of the picture, turned by rot (radians), drawn at size x size. -> RGBA bytes.
  function view(v, cx, cy, side, rot) {
    if (!cvs) { cvs = root.document.createElement('canvas'); ctx = cvs.getContext('2d', { willReadFrequently: true }); }
    if (cvs.width !== size) { cvs.width = size; cvs.height = size; }
    const k = size / side;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2); ctx.rotate(rot); ctx.scale(k, k); ctx.translate(-cx, -cy);
    ctx.drawImage(v, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return ctx.getImageData(0, 0, size, size).data.buffer;
  }
  // The model's joints (y, x, score on the view) back to shares of the picture.
  function back(o, vw, vh, cx, cy, side, rot) {
    const k = size / side, c = Math.cos(rot), s = Math.sin(rot), kp = [];
    for (let i = 0; i < 17; i++) {
      const dx = (o[i * 3 + 1] * size - size / 2) / k, dy = (o[i * 3] * size - size / 2) / k;
      kp.push([(cx + dx * c + dy * s) / vw, (cy - dx * s + dy * c) / vh, o[i * 3 + 2]]);
    }
    return kp;
  }

  async function look(track) {
    if (state === 'off') return null;
    const no = unsupported();
    if (no) { state = 'off'; why = no; return null; }
    if (state !== 'ready') { open(); return undefined; }
    const v = frameOf(track);
    if (!v) return undefined;
    const e = await eng;
    const vw = v.videoWidth, vh = v.videoHeight, full = { cx: vw / 2, cy: vh / 2, side: Math.max(vw, vh) };
    const first = box || full;
    let views = [[first, 0]];
    let r = await e.run([view(v, first.cx, first.cy, first.side, 0)]);
    let ms = r.ms, best = { o: r.out[0], at: views[0] };
    if (torsoOf(best.o) < SURE && box) {
      // A person just seen is not clearly found: the whole picture, and the square turned a quarter each way.
      const more = [[full, 0], [box, Math.PI / 2], [box, -Math.PI / 2]];
      const r2 = await e.run(more.map(([b, rot]) => view(v, b.cx, b.cy, b.side, rot)));
      ms += r2.ms; views = views.concat(more);
      r2.out.forEach((o, i) => { if (torsoOf(o) > torsoOf(best.o)) best = { o, at: more[i] }; });
    }
    looks++;
    const [b, rot] = best.at;
    if (torsoOf(best.o) < WEAK) { box = null; return { kp: null, ms, views: views.length }; }
    const kp = back(best.o, vw, vh, b.cx, b.cy, b.side, rot);
    // Follow the person: next time, a square 1.5 times their size around them (never smaller than a quarter of the picture).
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of kp) if (p[2] >= WEAK) { x0 = Math.min(x0, p[0] * vw); x1 = Math.max(x1, p[0] * vw); y0 = Math.min(y0, p[1] * vh); y1 = Math.max(y1, p[1] * vh); }
    const big = Math.max(vw, vh);
    box = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, side: Math.min(big, Math.max(big / 4, Math.max(x1 - x0, y1 - y0) * 1.5 + big * 0.05)) };
    return { kp, ms, views: views.length };
  }

  GifOS.pose = { look, open, unsupported, state: () => ({ state, why, load: info.load, warm: info.warm, looks }), _torso: TORSO };
})(typeof window !== 'undefined' ? window : globalThis);
