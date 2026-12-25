/*
 * ports/h264.js: an encoded camera for the Node media port. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * A small computer with a camera module has a hardware H.264 encoder and little else: re-encoding its picture in
 * software would cost more than the whole meeting. So this port takes the encoder's own output (H.264 access units in
 * Annex B form, as an SoC encoder, rpicam-vid --codec h264 --inline or ffmpeg write them) and puts it on a werift video
 * track as RTP (RFC 6184, packetization-mode 1), with no decode and no re-encode. The picture then leaves on the pair's
 * own connection exactly like any other camera: DTLS-SRTP from this seat to each viewer, keyed per pair. Nothing
 * here sees a key or sends a packet: werift sends, and it sends RTP only on a connected DTLS transport.
 *
 * WHAT IT DOES
 *   codecs(werift, rtcpFeedback)   the H.264 formats this seat offers: Constrained Baseline, level 3.1, mode 1 (every
 *                                  browser decodes it, the old iPads in hardware)
 *   source({ timings })            -> { track, write(au, ms), onKeyframe(fn), onTune(fn), stats(), close() }: a camera.
 *     The track's codec is H.264, so werift never puts it on a sender whose pair agreed on another codec.
 *     write(au, ms): one access unit (one picture: Annex B, start codes, any NAL units). Access unit delimiters and
 *       filler are dropped. The newest SPS and PPS are kept and put in front of every IDR picture that lacks them, so a
 *       viewer can start at any keyframe. Nothing is sent before the first IDR (no picture could be decoded).
 *       ms: the capture time in milliseconds (default: now); the RTP clock is 90 kHz from it, always moving forward.
 *     onKeyframe(fn): fn(why) when a viewer lost the picture (PLI or FIR from any sender of this track; the host
 *       hands them over as track.gifosKeyframe). One ask per VP8_PLI_GAP_MS reaches fn; an ask while an IDR left within
 *       that time is already answered. The encoder answers with an IDR; a source that cannot (a file, a pipe) answers
 *       with its next one (rpicam-vid --intra sets how often that comes).
 *     track.gifosKey() -> { bytes, at, codec } | null: the newest IDR picture with its SPS and PPS (Annex B), for the
 *       explicit-content check (ports/xv.js) to have decoded by the host when it looks.
 *   splitAnnexB(bytes) -> NAL units;  packetize(nals, maxPayload) -> [{ payload, marker }]  (also used by tests)
 *
 * Usage: const h264 = require('./ports/h264.js').port({ werift, timings }); h264.source() ...
 * Layer: Media plane.
 */
(function (root) {
  'use strict';

  const NAL = { SLICE: 1, IDR: 5, SEI: 6, SPS: 7, PPS: 8, AUD: 9, END_SEQ: 10, END_STREAM: 11, FILLER: 12, STAP_A: 24, FU_A: 28 };
  const MAX_PAYLOAD = 1200;   // bytes of RTP payload: under every path's MTU with SRTP, TURN and IPv6 headers on top
  const CLOCK = 90;           // RTP ticks per millisecond (90 kHz video clock)
  // Constrained Baseline (42e0), level 3.1 (1f), mode 1: the one H.264 format every browser receives (Chromium, Firefox
  // with its OpenH264, Safari and the iPhone/iPad hardware decoders). A stream of a higher level still decodes there.
  const FMTP = 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f';

  const nalType = (n) => n[0] & 0x1f;

  // Annex B -> NAL units (views into bytes, start codes and trailing zero bytes removed).
  function splitAnnexB(bytes) {
    const b = bytes, out = [];
    const n = b.length;
    let i = 0, start = -1;
    while (i + 2 < n) {
      if (b[i] === 0 && b[i + 1] === 0 && (b[i + 2] === 1 || (b[i + 2] === 0 && i + 3 < n && b[i + 3] === 1))) {
        const sc = b[i + 2] === 1 ? 3 : 4;
        if (start >= 0) push(start, i);
        i += sc; start = i;
        continue;
      }
      i++;
    }
    if (start >= 0) push(start, n);
    else if (n) push(0, n);   // no start code at all: one bare NAL unit
    return out;
    function push(a, z) {
      while (z > a && b[z - 1] === 0) z--;   // trailing_zero_8bits belong to the byte stream, not the NAL unit
      if (z > a) out.push(b.subarray(a, z));
    }
  }

  // NAL units of one access unit -> RTP payloads (RFC 6184): leading small parameter sets ride together in one STAP-A;
  // a unit that fits goes alone (single NAL unit packet); a bigger one is cut into FU-A fragments. The marker is on the
  // last packet of the access unit.
  function packetize(nals, maxPayload) {
    const max = maxPayload || MAX_PAYLOAD;
    const out = [];
    let i = 0;
    const lead = [];
    let size = 1;
    while (i < nals.length && (nalType(nals[i]) === NAL.SPS || nalType(nals[i]) === NAL.PPS || nalType(nals[i]) === NAL.SEI) && size + 2 + nals[i].length <= max) {
      lead.push(nals[i]); size += 2 + nals[i].length; i++;
    }
    if (lead.length >= 2) {
      let nri = 0;
      for (const u of lead) nri = Math.max(nri, u[0] & 0x60);
      const p = new Uint8Array(size);
      p[0] = nri | NAL.STAP_A;
      let o = 1;
      for (const u of lead) { p[o] = u.length >> 8; p[o + 1] = u.length & 0xff; p.set(u, o + 2); o += 2 + u.length; }
      out.push({ payload: p, marker: i >= nals.length });
    } else i -= lead.length;
    for (; i < nals.length; i++) {
      const u = nals[i], last = i === nals.length - 1;
      if (u.length <= max) { out.push({ payload: u, marker: last }); continue; }
      const ind = (u[0] & 0xe0) | NAL.FU_A, type = nalType(u), step = max - 2;
      for (let o = 1; o < u.length; o += step) {
        const end = Math.min(u.length, o + step);
        const p = new Uint8Array(2 + end - o);
        p[0] = ind;
        p[1] = (o === 1 ? 0x80 : 0) | (end === u.length ? 0x40 : 0) | type;
        p.set(u.subarray(o, end), 2);
        out.push({ payload: p, marker: last && end === u.length });
      }
    }
    return out;
  }

  function port(opts) {
    const W = opts && opts.werift;
    if (!W || typeof W.MediaStreamTrack !== 'function' || typeof W.RtpPacket !== 'function' || typeof W.RtpHeader !== 'function') throw new Error('h264 port: opts.werift is required');
    const GAP_MS = opts.timings && +opts.timings.VP8_PLI_GAP_MS;
    if (!(GAP_MS > 0)) throw new Error('h264 port: opts.timings.VP8_PLI_GAP_MS is required');
    // the monotonic clock: a time service stepping the wall clock back must not hold every picture's RTP time still
    const now = typeof opts.now === 'function' ? opts.now : () => performance.now();

    function codec(fb) {
      if (typeof W.useH264 !== 'function') throw new Error('h264 port: this webrtc port has no H.264 codec');
      return W.useH264(Object.assign({ parameters: FMTP }, fb ? { rtcpFeedback: fb } : {}));
    }
    function codecs(fb) { return [codec(fb)]; }

    function source(o) {
      o = o || {};
      const fmt = codec();
      const track = new W.MediaStreamTrack({ kind: 'video', ssrc: (Math.random() * 0xfffffffe + 1) >>> 0 });
      track.codec = fmt;   // a source codec: werift keeps this track off a sender negotiated for any other codec
      const keyFns = new Set();
      const st = { tune: null, tunes: 0, frames: 0, keyframes: 0, dropped: 0, packets: 0, bytes: 0, asks: 0, asksPassed: 0, lastAskAt: 0, lastKeyAt: 0, keyAfterAskMs: [] };
      // THE LATEST KEYFRAME (the Node Core's explicit-content check, ports/xv.js): the newest IDR picture with its SPS and PPS,
      // as Annex B, for the host to decode when the check looks. One copy per IDR; nothing is decoded here.
      let lastKey = null;
      track.gifosKey = () => lastKey;
      let sps = null, pps = null, seq = (Math.random() * 0xffff) | 0, t0 = -1, lastTs = -1, lastT = -Infinity, started = false, closed = false, askOpen = 0;
      // The frames this source has sent: a stager's beat carries the count, so its viewers tell a still picture from a dead one.
      track.gifosFrames = () => st.frames;
      // THE SEND LADDER'S STEP (the plane's adapt): { maxBitrate, maxFramerate, scaleDown } for this camera; the host hands it to
      // its encoder through onTune. A source whose encoder cannot change rate ignores it; the track keeps the newest step (st.tune).
      const tuneFns = new Set();
      track.gifosTune = (p) => { if (closed || !p) return; st.tune = { maxBitrate: +p.maxBitrate || 0, maxFramerate: +p.maxFramerate || 0, scaleDown: +p.scaleDown || 1 }; st.tunes++; for (const f of tuneFns) { try { f(st.tune); } catch (e) {} } };
      // A viewer lost the picture (the host calls this from any sender carrying the track: PLI or FIR).
      track.gifosKeyframe = (why) => {
        if (closed) return;
        st.asks++;
        const t = now();
        if (t - st.lastKeyAt < GAP_MS || t - st.lastAskAt < GAP_MS) return;   // an IDR just left, or one is already asked for
        st.lastAskAt = t; st.asksPassed++;
        if (!askOpen) askOpen = t;
        for (const f of keyFns) { try { f(why || 'pli'); } catch (e) {} }
      };
      function write(au, ms) {
        if (closed) return { sent: 0 };
        const bytes = au instanceof Uint8Array ? au : new Uint8Array(au);
        let nals = splitAnnexB(bytes).filter((u) => { const t = nalType(u); return t !== NAL.AUD && t !== NAL.FILLER && u.length > 0; });
        let idr = false, vcl = false;
        for (const u of nals) {
          const t = nalType(u);
          if (t === NAL.SPS) sps = u.slice();
          else if (t === NAL.PPS) pps = u.slice();
          else if (t === NAL.IDR) { idr = true; vcl = true; }
          else if (t >= 1 && t <= 5) vcl = true;
        }
        if (!vcl) return { sent: 0 };   // parameter sets alone are kept for the next IDR
        if (idr) {
          if (!sps || !pps) { st.dropped++; return { sent: 0 }; }
          // the newest SPS then PPS first (the ones this picture carried, when it carried them), then the rest
          nals = [sps, pps].concat(nals.filter((u) => nalType(u) !== NAL.SPS && nalType(u) !== NAL.PPS));
          started = true;
        }
        if (!started) { st.dropped++; return { sent: 0 }; }
        const t = typeof ms === 'number' && isFinite(ms) ? ms : now();
        if (t0 < 0) t0 = t;
        else if (t < lastT) t0 = t - (lastTs + 3000) / CLOCK;   // the capture time went back (a clock step): re-anchor so the RTP clock keeps its pace (one 30 fps frame on)
        lastT = t;
        let ts = Math.round((t - t0) * CLOCK);
        if (ts <= lastTs) ts = lastTs + 1;   // the RTP clock never stands still or goes back
        lastTs = ts;
        const pk = packetize(nals, MAX_PAYLOAD);
        for (const p of pk) {
          const header = new W.RtpHeader({ payloadType: (fmt && fmt.payloadType) || 96, sequenceNumber: seq, timestamp: ts >>> 0, marker: p.marker, ssrc: track.ssrc });
          seq = (seq + 1) & 0xffff;
          try { track.writeRtp(new W.RtpPacket(header, Buffer.from(p.payload.buffer, p.payload.byteOffset, p.payload.byteLength))); } catch (e) {}
          st.packets++; st.bytes += p.payload.length;
        }
        st.frames++;
        if (idr) {
          st.keyframes++; st.lastKeyAt = now();
          let n = 0; for (const u of nals) n += 4 + u.length;
          const kb = new Uint8Array(n); let at = 0;
          for (const u of nals) { kb.set([0, 0, 0, 1], at); kb.set(u, at + 4); at += 4 + u.length; }
          lastKey = { bytes: kb, at: Date.now(), codec: 'h264' };   // wall time: readers (xv.js) compare it with Date.now()
          if (askOpen) { st.keyAfterAskMs.push(st.lastKeyAt - askOpen); if (st.keyAfterAskMs.length > 50) st.keyAfterAskMs.shift(); askOpen = 0; }
        }
        return { sent: pk.length, key: idr };
      }
      return {
        track,
        write,
        onKeyframe(fn) { if (typeof fn === 'function') keyFns.add(fn); return () => keyFns.delete(fn); },
        onTune(fn) { if (typeof fn === 'function') { tuneFns.add(fn); if (st.tune) { try { fn(st.tune); } catch (e) {} } } return () => tuneFns.delete(fn); },
        stats: () => Object.assign({}, st, { keyAfterAskMs: st.keyAfterAskMs.slice(), started }),
        close() { if (closed) return; closed = true; keyFns.clear(); tuneFns.clear(); lastKey = null; try { track.stop(); } catch (e) {} },
      };
    }
    return { codecs, source };
  }

  const api = { port, splitAnnexB, packetize, nalType, NAL, FMTP, MAX_PAYLOAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { const GifOS = root.GifOS = root.GifOS || {}; GifOS.h264Port = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
