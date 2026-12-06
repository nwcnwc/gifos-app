/*
 * ports/xv.js: the explicit-content check for the Node media port. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * A seat with no browser (an SDK or Python bot, a camera board, a TV channel) checks what it sends exactly as a page does:
 * the same pinned models (js/safeguard/video.json), the same chain, tracker and loop (js/gifos-explicit.js
 * GifOS.explicit.video.watch, run in the participant's realm by the Node plane), and the same core decisions (xvOutOn,
 * xvHeld, xvCantSet). Only two things differ, and both live here:
 *   THE MODEL RUNNER is the host's (opts.host, the host's opts.media.xv): it fetches each model the core names by its pin,
 *     checks every byte against that pin's SHA-256, says which bytes it loaded, and scores RGBA frames. The core refuses a
 *     model whose bytes are not the pin's (gifos-explicit.js hostWorker: a tamper, never a pass). Frames and scores stay
 *     on this computer; the runner makes no request but the model download.
 *   THE PICTURES are tracks, not <video> elements:
 *     my own picture (a camera, a rebroadcast): the newest KEYFRAME of the track, decoded only when the loop looks (VP8:
 *       the video port's own decoder, one frame, freed at once; H.264: the host's decoder, opts.host.decodeH264). A
 *       picture between keyframes is seen at its next keyframe (TV reels: every 2 s; a camera board: its GOP, ~1 s).
 *     a face this seat rolls into a pack: the frame the video port already decoded for the pack (no extra decode).
 *
 *   port({ host, catalog, vp8, timings }) -> { backend(), ownPicture(track), facePicture(source), cannot() }
 *     host      { load(entry) -> Promise<{ ms, loadMs, sha256 }>, run(id, rgba) -> Promise<{ p, ms }>, unload(),
 *                 decodeH264?(annexB, size) -> Promise<RGBA size x size> }
 *               entry = { id, size, mean, std, labels, pos, base, file, runtime }: a chain stage with its pin, the model host,
 *               and the web runtime's pins (for a runner that has no native build)
 *     catalog   the text of js/safeguard/video.json (a signed core file)
 *     vp8       the VP8 video port (keyTap, decodeKey), or null: then a VP8 picture cannot be checked
 *   backend()   the opts.backend GifOS.explicit.video.open takes (catalog, load, run, pixels, close)
 *   ownPicture(track) -> { el, why }: el is the loop's picture ({ width, height, xvStill(size) }); why says the seat
 *               cannot check that track ('engine': no decoder for its codec): the plane reports it, and the core fails closed
 *   facePicture(source) -> el for a pack's decoded source (vp8 port source(): raw.latest() -> I420)
 */
(function (root) {
  'use strict';

  // An I420 picture (Y, then U and V at half size, packed) stretched to a size x size RGBA square, as a page's canvas
  // stretches a frame to the model's input: each output pixel is the average of the source pixels under it (a nearest
  // pixel when the picture is smaller), then BT.601 (studio range) to RGB.
  function i420ToRgba(f, size) {
    const w = f.w | 0, h = f.h | 0, d = f.data;
    if (!(w > 0 && h > 0) || !d) throw new Error('no picture to check');
    const cw = (w + 1) >> 1, ch = (h + 1) >> 1, uOff = w * h, vOff = uOff + cw * ch;
    const out = new Uint8ClampedArray(size * size * 4);
    for (let oy = 0; oy < size; oy++) {
      const y0 = Math.floor((oy * h) / size), y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / size));
      for (let ox = 0; ox < size; ox++) {
        const x0 = Math.floor((ox * w) / size), x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / size));
        let Y = 0, U = 0, V = 0, n = 0;
        // a large box is sampled on a grid of at most 4 x 4 (a 640 px frame into 384 is 1-2 px a side anyway)
        const sy = Math.max(1, ((y1 - y0) / 4) | 0), sx = Math.max(1, ((x1 - x0) / 4) | 0);
        for (let y = y0; y < y1; y += sy) {
          const row = y * w, crow = (y >> 1) * cw;
          for (let x = x0; x < x1; x += sx) { Y += d[row + x]; U += d[uOff + crow + (x >> 1)]; V += d[vOff + crow + (x >> 1)]; n++; }
        }
        const c = Y / n - 16, dd = U / n - 128, e = V / n - 128, o = (oy * size + ox) * 4;
        out[o] = 1.164 * c + 1.596 * e;
        out[o + 1] = 1.164 * c - 0.392 * dd - 0.813 * e;
        out[o + 2] = 1.164 * c + 2.017 * dd;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  function port(opts) {
    opts = opts || {};
    const host = opts.host;
    if (!host || typeof host.load !== 'function' || typeof host.run !== 'function') throw new Error('xv port: opts.host needs load and run');
    const cat = typeof opts.catalog === 'string' ? JSON.parse(opts.catalog) : opts.catalog;
    if (!cat || !Array.isArray(cat.chain) || !cat.chain.length || !cat.base) throw new Error('xv port: opts.catalog is not the video check\'s catalog');
    const vp8 = opts.vp8 || null;
    const T = opts.timings || {};
    // A keyframe older than this asks the source for a new one (a look should never judge a picture long gone).
    const STALE_MS = +T.XV_GAP_MAX_MS;   // unset (no timings): the video port's own keyframe gap

    function backend() {
      return {
        catalog: () => Promise.resolve(cat),
        load: (m) => host.load({ id: m.id, size: m.size, mean: m.mean, std: m.std, labels: m.labels, pos: m.pos, base: cat.base, file: m.file, runtime: cat.runtime }),
        run: (id, rgba) => host.run(id, rgba),
        pixels: (src, size) => src.xvStill(size),
        close: () => { if (typeof host.unload === 'function') return host.unload(); },
      };
    }
    function ownPicture(track) {
      if (!track) return { el: null, why: '' };
      // an H.264 camera (ports/h264.js) keeps its newest IDR; the host decodes it
      if (typeof track.gifosKey === 'function') {
        if (typeof host.decodeH264 !== 'function') return { el: null, why: 'engine' };
        return { el: { width: 1, height: 1, xvStill(size) {
          const k = track.gifosKey();
          if (!k) return Promise.reject(new Error('no picture to check'));
          return Promise.resolve(host.decodeH264(k.bytes, size)).then((rgba) => {
            if (!rgba || rgba.length !== size * size * 4) throw new Error('no picture to check');
            return rgba;
          });
        }, close() {} }, why: '' };
      }
      // anything else this seat sends is VP8 (a rebroadcast, a VP8 camera): its keyframes, decoded by the video port
      if (!vp8 || typeof vp8.keyTap !== 'function' || typeof vp8.decodeKey !== 'function') return { el: null, why: 'engine' };
      const tap = vp8.keyTap(track, STALE_MS);
      // ready at once (width 1): a picture new to the loop is held for its first look even before its first keyframe
      return { el: { width: 1, height: 1, xvStill(size) {
        const k = tap.latest();
        if (!k) return Promise.reject(new Error('no picture to check'));
        return vp8.decodeKey(k.bytes).then((f) => i420ToRgba(f, size));
      }, close() { tap.close(); } }, why: '' };
    }
    function facePicture(source) {
      const latest = () => (source && source.raw && typeof source.raw.latest === 'function' ? source.raw.latest() : null);
      return {
        get width() { const f = latest(); return f ? f.w : 0; },
        get height() { const f = latest(); return f ? f.h : 0; },
        xvStill(size) { try { return Promise.resolve(i420ToRgba(latest() || {}, size)); } catch (e) { return Promise.reject(e); } },
        close() {},
      };
    }
    return { backend, ownPicture, facePicture, catalog: cat };
  }

  const api = { port, i420ToRgba };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { const GifOS = root.GifOS = root.GifOS || {}; GifOS.xvPort = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
