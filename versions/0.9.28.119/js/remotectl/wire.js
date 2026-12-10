/*
 * remotectl/wire.js — the Remote Control input wire, shared by both ends. Pure: no DOM, no network.
 *
 * The phone sends touch-level events on the session meeting's data channel; the home end applies them to the session
 * frame and acks. Coordinates are fractions of the session frame (0..1), so the wire does not care about either end's
 * pixel scale. Each event carries `seq` (per sender, rising) and `epoch` (the home screen's generation the phone was
 * looking at). The home end bumps its epoch when the screen changes under the person; an event aimed at an older epoch
 * is dropped, so a late tap can never land on whatever replaced what the person aimed at.
 *
 * Coalescing: while the channel has unsent bytes, drag moves merge into the latest and scroll deltas add up. Taps,
 * presses, text and keys never merge or drop. After a reconnect, queued events older than RC_STALE_MS are discarded,
 * not replayed.
 * ES5, like the pages that load it (Safari 12).
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.rcWire) return;

  var T = GifOS.timings || {};
  var STALE_MS = T.RC_STALE_MS || 3000;
  var TEXT_MAX = 512;
  // Keys a phone keyboard cannot send as committed text. Nothing else is accepted.
  var KEYS = { Enter: 1, Backspace: 1, Delete: 1, Tab: 1, Escape: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1 };
  var INPUT = { tap: 1, press: 1, drag: 1, scroll: 1, text: 1, key: 1 };

  function frac(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1; }
  function delta(v) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= 100000; }
  function uint(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }

  // validate(m): the normalised event, or null. The home end applies only what passes this; anything else is dropped.
  function validate(m) {
    if (!m || typeof m !== 'object' || !INPUT[m.t] || !uint(m.seq) || !uint(m.epoch)) return null;
    var o = { t: m.t, seq: m.seq, epoch: m.epoch };
    if (m.t === 'tap' || m.t === 'press') {
      if (!frac(m.x) || !frac(m.y)) return null;
      o.x = m.x; o.y = m.y;
    } else if (m.t === 'drag') {
      if (m.ph !== 'start' && m.ph !== 'move' && m.ph !== 'end') return null;
      if (!frac(m.x) || !frac(m.y)) return null;
      o.ph = m.ph; o.x = m.x; o.y = m.y;
    } else if (m.t === 'scroll') {
      if (!frac(m.x) || !frac(m.y) || !delta(m.dx) || !delta(m.dy)) return null;
      o.x = m.x; o.y = m.y; o.dx = m.dx; o.dy = m.dy;
    } else if (m.t === 'text') {
      if (typeof m.s !== 'string' || !m.s.length || m.s.length > TEXT_MAX) return null;
      o.s = m.s;
    } else if (m.t === 'key') {
      if (!KEYS[m.k]) return null;
      o.k = m.k;
    }
    return o;
  }

  // The phone end's outgoing queue. send(obj) puts one message on the channel; buffered() answers the channel's unsent
  // bytes (RTCDataChannel.bufferedAmount). now() is injectable for tests.
  function Sender(opts) {
    var send = opts.send, buffered = opts.buffered || function () { return 0; }, now = opts.now || Date.now;
    var seq = 0, epoch = 0, q = [], sentAt = {};
    var self = this;
    this.setEpoch = function (e) { if (uint(e)) epoch = e; };
    this.epoch = function () { return epoch; };
    this.queued = function () { return q.length; };
    this.push = function (ev) {
      var m = {}; for (var k in ev) if (Object.prototype.hasOwnProperty.call(ev, k)) m[k] = ev[k];
      m.epoch = epoch; m.at = now();
      var last = q.length ? q[q.length - 1] : null;
      // Merge only into something not yet sent, and only the kinds that may merge.
      if (last && m.t === 'drag' && m.ph === 'move' && last.t === 'drag' && last.ph === 'move') {
        last.x = m.x; last.y = m.y; last.at = m.at; return last.seq;
      }
      if (last && m.t === 'scroll' && last.t === 'scroll') {
        last.dx += m.dx; last.dy += m.dy; last.x = m.x; last.y = m.y; last.at = m.at; return last.seq;
      }
      m.seq = ++seq;
      q.push(m);
      self.flush();
      return m.seq;
    };
    // flush(): sends while the channel is empty enough. Holding back while bytes are unsent is what lets moves merge.
    this.flush = function () {
      while (q.length && buffered() === 0) {
        var m = q.shift();
        var w = { t: m.t, seq: m.seq, epoch: m.epoch };
        for (var k in m) if (k !== 'at' && !(k in w)) w[k] = m[k];
        sentAt[m.seq] = now();
        send(w);
      }
    };
    // After a reconnect: drop what is too old to still mean what the person meant.
    this.reconnected = function () {
      var t = now();
      q = q.filter(function (m) { return t - m.at <= STALE_MS; });
      self.flush();
    };
    // ack(seq) → tap-to-applied latency in ms (or null if unknown).
    this.ack = function (s) {
      var t0 = sentAt[s];
      for (var k in sentAt) if (+k <= s) delete sentAt[k];
      return t0 ? now() - t0 : null;
    };
  }

  // The home end's gate: decides apply / stale / dup / bad for each arriving message. epochNow() is the home screen's
  // current epoch.
  function Receiver(opts) {
    var epochNow = opts.epochNow;
    var lastSeq = 0;
    this.accept = function (raw) {
      var m = validate(raw);
      if (!m) return { verdict: 'bad' };
      if (m.seq <= lastSeq) return { verdict: 'dup', m: m };
      lastSeq = m.seq;
      // A drag that started in this epoch may end after the screen changed (dragging a slider opens nothing), but a
      // fresh tap/press/drag start aimed at an old screen is dropped. Text and keys go to whatever has focus.
      var aimed = m.t === 'tap' || m.t === 'press' || (m.t === 'drag' && m.ph === 'start') || m.t === 'scroll';
      if (aimed && m.epoch !== epochNow()) return { verdict: 'stale', m: m };
      return { verdict: 'apply', m: m };
    };
    this.lastSeq = function () { return lastSeq; };
    this.reset = function () { lastSeq = 0; };
  }

  GifOS.rcWire = { validate: validate, Sender: Sender, Receiver: Receiver, KEYS: KEYS, STALE_MS: STALE_MS, TEXT_MAX: TEXT_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.rcWire;
})(typeof window !== 'undefined' ? window : globalThis);
