/*
 * ports/xv.js: the explicit-content check for the Node media port. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Media plane.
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
 *   still(track, w, h) -> Promise<{ width, height, rgba, xvStill(size), jpeg(maxBytes) }> | null: my H.264 camera's newest
 *               keyframe as a w x h still (the gifos.tv thumbnail); needs host.stillH264(annexB, w, h) -> RGBA w x h (cover)
 *               and host.jpeg(rgba, w, h, maxBytes) -> JPEG bytes
 */
(function (root) {
  'use strict';

  // An I420 picture (Y, then U and V at half size, packed) stretched to a size x size RGBA square, as a page's canvas
  // stretches a frame to the model's input: each output pixel is the average of the source pixels under it (a nearest
  // pixel when the picture is smaller), then BT.601 (studio range) to RGB.
  function i420ToRgba(f, size) {
    const w = f.w | 0, h = f.h | 0, d = f.data;
    if (!(w > 0 && h > 0) || !d) throw new Error('no picture to check');
    // the frame's own I420 layout (the video port's one description: chroma half size rounded up); a frame with none is that
    const L = f.layout, cw = L ? L.cW : (w + 1) >> 1, ch = L ? L.cH : (h + 1) >> 1, uOff = L ? L.uOff : w * h, vOff = L ? L.vOff : uOff + cw * ch;
    if (d.length < vOff + cw * ch) throw new Error('no picture to check');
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
        let askedAt = 0;
        return { el: { width: 1, height: 1, xvStill(size) {
          const k = track.gifosKey();
          // as the VP8 tap: a keyframe older than STALE_MS (or none) asks the camera for a new one, at most once per STALE_MS
          // (the source passes it on at its own gap), so the next look judges what the camera shows now
          const t = Date.now();
          if ((!k || t - k.at > STALE_MS) && t - askedAt > STALE_MS && typeof track.gifosKeyframe === 'function') { askedAt = t; try { track.gifosKeyframe('xv'); } catch (e) {} }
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
    // A STILL of my own H.264 picture (the gifos.tv thumbnail, meet-tvair.js setThumbMaker): its newest keyframe, decoded by
    // the host to w x h (scaled to cover, centre crop, as the Publish dialog draws a picture), as a picture the chain can
    // look at (xvStill: the same w x h pixels stretched to the model's square, as a page's canvas stretches a frame) and
    // jpeg() for the upload (the host's encoder, baseline, at most maxBytes). null: this track has no such still here.
    function still(track, w, h) {
      if (!track || typeof track.gifosKey !== 'function' || typeof host.stillH264 !== 'function' || typeof host.jpeg !== 'function') return null;
      const k = track.gifosKey();
      if (!k) return Promise.reject(new Error('no picture yet'));
      return Promise.resolve(host.stillH264(k.bytes, w, h)).then((rgba) => {
        if (!rgba || rgba.length !== w * h * 4) throw new Error('no picture yet');
        return {
          width: w, height: h, rgba,
          xvStill(size) { return Promise.resolve(rgbaSquare(rgba, w, h, size)); },
          jpeg(maxBytes) { return Promise.resolve(host.jpeg(rgba, w, h, maxBytes)); },
          close() {},
        };
      });
    }
    return { backend, ownPicture, facePicture, still, catalog: cat };
  }

  // A w x h RGBA picture stretched to a size x size square, each output pixel the average of the source pixels under it.
  function rgbaSquare(src, w, h, size) {
    const out = new Uint8ClampedArray(size * size * 4);
    for (let oy = 0; oy < size; oy++) {
      const y0 = Math.floor((oy * h) / size), y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * h) / size));
      for (let ox = 0; ox < size; ox++) {
        const x0 = Math.floor((ox * w) / size), x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * w) / size));
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++; }
        const o = (oy * size + ox) * 4;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return out;
  }

  // THE HELD PICTURE for the Node media plane (plane-node holdTrack): under a blur this plane has no blur pipe, and a picture
  // that just stops leaves its last frame on every viewer's screen. hold({ werift, timings }).track(src, isSent) -> a werift
  // track in src's codec that carries one small mid-grey keyframe each XV_HOLD_FRAME_MS while isSent(track) says it is the
  // picture this seat sends (it stops by itself when it is not). VP8: a 160 x 96 grey key frame; H.264: the same picture,
  // Constrained Baseline level 3.1 (SPS, PPS, IDR), the format every browser decodes.
  const HOLD_VP8 = 'UAUAnQEqoABgAABHCIWFiIWEiAICAAYoEm789ejLxHPXoy8Rz16MvEc9ejLxHPXoy8RlAP5oAA==';
  const HOLD_H264 = 'AAAAAWdCwB/ZAo2wEQAAAwABAAADADIPGDJIAAAAAWjLg8sgAAABZYiECvJigAF5OTk5OTk5OTk666666666666666666666666666666666666666666666666668A=';
  function hold(opts) {
    const W = (opts && opts.werift) || {};
    const T = (opts && opts.timings) || {};
    const holds = new Map();   // 'vp8' | 'h264' -> { track, timer, seq, ts, pid }
    function payloadsFor(kind, h) {
      if (kind === 'vp8') {
        const f = Buffer.from(HOLD_VP8, 'base64');
        return () => { const p = h.pid++ & 0x7fff; return [Buffer.concat([Buffer.from([0x90, 0x80, 0x80 | (p >> 8), p & 0xff]), f])]; };
      }
      // Annex B -> NAL units (3- and 4-byte start codes): SPS, PPS, IDR
      const all = Buffer.from(HOLD_H264, 'base64'), nals = [];
      let st = -1;
      for (let i = 0; i + 2 < all.length; i++) {
        if (all[i] === 0 && all[i + 1] === 0 && all[i + 2] === 1) {
          if (st >= 0) nals.push(all.subarray(st, i > 0 && all[i - 1] === 0 ? i - 1 : i));
          st = i + 3; i += 2;
        }
      }
      if (st >= 0) nals.push(all.subarray(st));
      if (nals.length !== 3 || (nals[0][0] & 31) !== 7 || (nals[1][0] & 31) !== 8 || (nals[2][0] & 31) !== 5) return null;
      // SPS and PPS in one STAP-A, then the IDR on its own (RFC 6184 mode 1)
      const len = (n) => Buffer.from([n.length >> 8, n.length & 0xff]);
      const stap = Buffer.concat([Buffer.from([0x78]), len(nals[0]), nals[0], len(nals[1]), nals[1]]);
      return () => [stap, nals[2]];
    }
    return {
      track(src, isSent) {
        if (typeof W.MediaStreamTrack !== 'function' || typeof W.RtpPacket !== 'function') return null;
        const kind = typeof src.gifosKey === 'function' || (src.codec && /h264/i.test(src.codec.mimeType || '')) ? 'h264' : 'vp8';
        let h = holds.get(kind);
        if (!h) {
          const track = new W.MediaStreamTrack({ kind: 'video', ssrc: (Math.random() * 0xfffffffe + 1) >>> 0 });
          if (src.codec) track.codec = src.codec;   // werift keeps a track to its codec: the held picture goes where the picture went
          track.gifosHold = true;
          h = { track, timer: null, seq: (Math.random() * 0xffff) | 0, ts: 0, pid: 0, kind };
          holds.set(kind, h);
        }
        if (!h.timer) {
          const payloads = payloadsFor(kind, h);
          if (!payloads) return null;
          const send = () => {
            if (!isSent(h.track)) { clearInterval(h.timer); h.timer = null; return; }
            const ps = payloads();
            h.ts = (h.ts + 90000) >>> 0;
            for (let i = 0; i < ps.length; i++) {
              const header = new W.RtpHeader({ payloadType: (h.track.codec && h.track.codec.payloadType) || 96, sequenceNumber: h.seq, timestamp: h.ts, marker: i === ps.length - 1, ssrc: h.track.ssrc });
              h.seq = (h.seq + 1) & 0xffff;
              try { h.track.writeRtp(new W.RtpPacket(header, ps[i])); } catch (e) {}
            }
          };
          h.timer = setInterval(send, +T.XV_HOLD_FRAME_MS);
          setTimeout(send);
        }
        return h.track;
      },
    };
  }

  const api = { port, hold, i420ToRgba, rgbaSquare };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { const GifOS = root.GifOS = root.GifOS || {}; GifOS.xvPort = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
