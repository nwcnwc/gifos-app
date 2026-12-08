/*
 * meet-bodycam.js — Bodycam mode: a seat that records on this device, and starts recording when anyone in the
 * meeting does. Layer: Core (app policy). No DOM.
 *
 * A bodycam is an ordinary GifOS meeting: no special network path, nothing outside the meeting page. This file only
 * decides WHEN this seat records and WHAT it keeps; the meeting, its Stage, links and relays are the meeting's own.
 *
 * THE SETTING (this device only, localStorage gifos_bodycam; the GifOS Bodycam app writes it, a browser seat may too):
 *   on          Bodycam mode is on for this device
 *   kind        'wearer': records its own camera and microphone (a body-worn phone)
 *               'van':    records the meeting it is in, with the meeting recorder (a recorder seat in a vehicle)
 *   audioDays   shift audio: the microphone is kept for this many days (default 3; 0 = off). The person's setting.
 *   location    the wearer's location switch, default OFF. On: an event notes where it started.
 *
 * THE TRIGGER: a record trigger on one seat starts recording on every bodycam seat in the meeting. The trigger is the
 * recording notice every seat already shows: a seat's status `rec` (the recording chip everyone sees). When a peer's
 * rec turns on (a rising edge), a seat in Bodycam mode starts its own recording. A seat NOT in Bodycam mode never
 * records because of someone else. A bodycam seat that records shows the chip as well, so the trigger reaches every
 * bodycam seat in the meeting, and a stop by the wearer holds until the next rising edge.
 *
 * WHAT IS KEPT (the origin's private storage, directory 'bodycam'):
 *   event-<start>-<seg>-<at>.webm   the wearer's camera + microphone while an event records, BODYCAM_SEG_MS segments
 *   event-<start>.json              why it started (manual / peer / app), who, when it stopped, location if allowed
 *   audio-<at>.webm                 shift audio, BODYCAM_AUDIO_SEG_MS segments, dropped after audioDays
 *   meeting-<start>-<name>.webm     a van seat's recording of the meeting (the meeting recorder, one file per event)
 *   Each file is sealed by GifOS.atRest (encrypted at rest and signed) when that module is present and on; otherwise
 *   it is kept as recorded. Events are never dropped by this file.
 *
 * The camera is the meeting's own track (a clone, so the meeting may stop sending while the recording goes on). This
 * file never opens the camera: it is on because the wearer turned it on (the app's Start tap is the lobby's camera
 * choice, taken once; a reload joins with the camera off as always).
 *
 * GifOS.bodycam
 *   settings() / save(partial)      the device setting, sanitized
 *   attach(core) / detach()         the Core hands what it records from (meeting.js "BODYCAM MODE")
 *   peerStatus(from, cur, st)       the Core's status receive: a rising rec edge is a trigger
 *   trigger(why, from) / stop(why)  start or stop an event
 *   state()                         {on, kind, joined, recording, why, since, segs, bytes, shift, audioDays, location}
 *   files() -> Promise<[{name, size}]>; log() -> the last events (time, ev, ...), for traces
 *   risingEdge(cur, st), expired(names, now, days), sanitize(o): the pure rules
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const KEY = 'gifos_bodycam';
  const DIR = 'bodycam';
  const ONE_DAY = 24 * 3600 * 1000;   // the unit of audioDays (a calendar fact, not a wait)
  const DEFAULTS = { on: false, kind: 'wearer', audioDays: 3, location: false };
  const T = () => GifOS.timings || {};

  // ---- the pure rules ---------------------------------------------------------------------------------------------
  function sanitize(o) {
    o = o && typeof o === 'object' ? o : {};
    const days = Math.floor(+o.audioDays);
    return {
      on: o.on === true,
      kind: o.kind === 'van' ? 'van' : 'wearer',
      audioDays: Number.isFinite(days) ? Math.max(0, Math.min(30, days)) : DEFAULTS.audioDays,
      location: o.location === true,
    };
  }
  // A peer's recording notice turned on: the status before (cur, may be absent) had no rec, the new one has it.
  function risingEdge(cur, st) { return !!(st && st.rec) && !(cur && cur.rec); }
  // The shift-audio files older than `days` (by the start time in the name). Events never expire here.
  function expired(names, now, days) {
    if (!(days > 0)) return [];
    const cut = now - days * ONE_DAY;
    return (names || []).filter((n) => { const m = /^audio-(\d+)\./.exec(n); return !!m && +m[1] < cut; });
  }

  // ---- THE CHAIN (tamper evidence; the verifier, verify.mjs / verify.html, reads it with these same functions) --------
  // One chain per shift, chain-<shift start>.jsonl, one line per entry: {"e": entry, "h": head}. entry = {i, t, ev, ...}
  // (i counts from 0, t = this device's clock). head_i = SHA-256 hex of (head_{i-1} + "\n" + canon(entry_i)), head_-1 =
  // 64 zeros. A changed, dropped, inserted or reordered entry breaks every head after it; a segment's entry carries the
  // SHA-256 of its bytes as recorded, so a changed file no longer matches the chain.
  const ZERO = '0'.repeat(64);
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  const hexOf = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  async function sha256hex(bytes) { return hexOf(await root.crypto.subtle.digest('SHA-256', bytes)); }
  async function chainNext(prevHead, entry) { return sha256hex(new TextEncoder().encode((prevHead || ZERO) + '\n' + canon(entry))); }
  // lines: [{e, h}] in file order -> {ok, n, head, bad: index of the first broken line or -1, why}
  async function chainCheck(lines) {
    let prev = ZERO;
    for (let k = 0; k < lines.length; k++) {
      const L = lines[k];
      if (!L || !L.e || typeof L.h !== 'string') return { ok: false, n: k, head: prev, bad: k, why: 'not a chain line' };
      if (L.e.i !== k) return { ok: false, n: k, head: prev, bad: k, why: 'entry ' + k + ' says it is ' + L.e.i };
      const h = await chainNext(prev, L.e);
      if (h !== L.h) return { ok: false, n: k, head: prev, bad: k, why: 'head ' + k + ' does not follow from the entries before it' };
      prev = h;
    }
    return { ok: true, n: lines.length, head: prev, bad: -1, why: '' };
  }

  // ---- the setting --------------------------------------------------------------------------------------------------
  function settings() {
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(KEY) || 'null'); } catch (e) {}
    return sanitize(Object.assign({}, DEFAULTS, raw || {}));
  }
  function save(part) {
    const s = sanitize(Object.assign(settings(), part || {}));
    try { root.localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }

  // ---- the trace ----------------------------------------------------------------------------------------------------
  const ring = [];
  function note(ev, o) {
    const e = Object.assign({ t: Date.now(), ev }, o || {});
    ring.push(e); if (ring.length > 300) ring.shift();
    try { if (core && core.log) core.log(e); } catch (x) {}
  }

  // ---- storage ------------------------------------------------------------------------------------------------------
  async function dir() {
    const st = root.navigator && root.navigator.storage;
    if (!st || typeof st.getDirectory !== 'function') throw new Error('no device storage');
    const top = await st.getDirectory();
    return top.getDirectoryHandle(DIR, { create: true });
  }
  // A writable for one file, sealed by GifOS.atRest when it is on, else as recorded.
  async function openFile(name, type) {
    const d = await dir();
    let sealer = null;
    const AR = GifOS.atRest;
    if (AR && typeof AR.prepare === 'function') sealer = await AR.prepare({ name, type, kind: 'recording' });
    const fname = sealer ? sealer.name : name;
    const h = await d.getFileHandle(fname, { create: true });
    const w = await h.createWritable();
    return { name: fname, sealed: !!sealer, w: sealer ? sealer.sink(w) : w };
  }
  async function writeJson(name, obj) {
    try { const f = await openFile(name, 'application/json'); await f.w.write(new Blob([JSON.stringify(obj)], { type: 'application/json' })); await f.w.close(); } catch (e) { note('meta-fail', { name, err: String(e && e.message || e) }); }
  }
  async function files() {
    const out = [];
    const d = await dir();
    for await (const [name, h] of d.entries()) { if (h.kind === 'file') { const f = await h.getFile(); out.push({ name, size: f.size }); } }
    return out.sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  async function purge() {
    const s = settings();
    try {
      const d = await dir(), names = [];
      for await (const [name, h] of d.entries()) if (h.kind === 'file') names.push(name);
      for (const n of expired(names, Date.now(), s.audioDays)) { try { await d.removeEntry(n); note('expired', { name: n }); } catch (e) {} }
    } catch (e) {}
  }

  // ---- a segmented recorder: one self-contained file per segment; the next starts before the last stops -------------
  function segRecorder(o) {
    // o: {stream(), mime, opts, segMs, name(at), onSeg(file)}
    let cur = null, timer = null, stopped = false, n = 0;
    const self = { segs: 0, bytes: 0, noAudio: false, stop };
    function startSeg() {
      if (stopped) return;
      const stream = o.stream(self);
      if (!stream || !stream.getTracks().length) { note('rec-no-tracks', { what: o.what }); return; }
      const at = Date.now(), name = o.name(at, n++);
      let mr;
      try { mr = new root.MediaRecorder(stream, Object.assign({ mimeType: o.mime }, o.opts || {})); }
      catch (e) { try { mr = new root.MediaRecorder(stream); } catch (e2) { note('rec-fail', { what: o.what, err: String(e2 && e2.message || e2) }); return; } }
      const seg = { mr, chain: openFile(name, o.mime), size: 0, at };
      seg.chain.catch((e) => note('open-fail', { name, err: String(e && e.message || e) }));
      mr.ondataavailable = (ev) => {
        if (!ev.data || !ev.data.size) return;
        seg.size += ev.data.size; self.bytes += ev.data.size;
        seg.chain = seg.chain.then((f) => f.w.write(ev.data).then(() => f));
      };
      mr.onstop = () => {
        seg.chain = seg.chain.then((f) => f.w.close().then(() => { self.segs++; note('seg', { what: o.what, name: f.name, size: seg.size, ms: Date.now() - at, sealed: f.sealed }); return f; }));
        seg.chain.catch((e) => note('seg-fail', { what: o.what, name, err: String(e && e.message || e) }));
      };
      try { mr.start(T().BODYCAM_CHUNK_MS); } catch (e) { note('rec-fail', { what: o.what, err: String(e && e.message || e) }); return; }
      const old = cur; cur = seg;
      if (old) { try { old.mr.stop(); } catch (e) {} }
      clearTimeout(timer);
      timer = setTimeout(startSeg, o.segMs);
      // A microphone that hands the recorder no samples (taken by another app, a dead device) stalls the whole file: the
      // WebM muxer waits for both kinds. Three chunk slices with no byte: the picture goes on alone, and the note says so.
      const kinds = stream.getTracks().map((t) => t.kind);
      if (kinds.length > 1) setTimeout(() => {
        if (cur !== seg || seg.size > 0 || stopped) return;
        note('audio-stalled', { what: o.what });
        self.noAudio = true;
        startSeg();
      }, 3 * T().BODYCAM_CHUNK_MS);
    }
    function stop() {
      stopped = true; clearTimeout(timer);
      if (cur) { try { cur.mr.stop(); } catch (e) {} const c = cur; cur = null; return c.chain.then(() => {}, () => {}); }
      return Promise.resolve();
    }
    startSeg();
    return self;
  }

  // ---- the runtime --------------------------------------------------------------------------------------------------
  let core = null, tick = null, purgeAt = 0;
  let event = null;      // {why, from, since, rec (segRecorder) | van: true}
  let stoppedAt = 0;     // when this seat's own stop (the wearer, the app) last ended an event: a peer's edge waits
  let shift = null;      // segRecorder of the shift audio
  let ownMic = null;     // a microphone this file opened (only when the meeting holds none)
  let videoClone = null, audioClone = null;

  function mime(kind) {
    const MR = root.MediaRecorder;
    const ok = (m) => { try { return !!(MR && MR.isTypeSupported && MR.isTypeSupported(m)); } catch (e) { return false; } };
    const list = kind === 'audio' ? ['audio/webm;codecs=opus', 'audio/mp4'] : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    for (const m of list) if (ok(m)) return m;
    return '';
  }
  function live(t) { return !!(t && t.readyState === 'live'); }
  // The meeting's own tracks, cloned so this recording keeps its own on/off (a muted meeting mic still records).
  async function audioTrack() {
    if (live(audioClone)) return audioClone;
    let src = null;
    try { src = core && core.tracks().audio; } catch (e) {}
    if (!live(src)) {
      if (!live(ownMic) && root.navigator.mediaDevices && root.navigator.mediaDevices.getUserMedia) {
        try { ownMic = (await root.navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0] || null; note('own-mic', {}); } catch (e) { note('mic-fail', { err: String(e && e.message || e) }); }
      }
      src = ownMic;
    }
    if (!live(src)) return null;
    audioClone = src.clone(); audioClone.enabled = true;
    return audioClone;
  }
  function videoTrack() {
    if (live(videoClone)) return videoClone;
    let src = null;
    try { src = core && core.tracks().video; } catch (e) {}
    if (!live(src)) return null;
    videoClone = src.clone(); videoClone.enabled = true;
    return videoClone;
  }

  async function startShift() {
    const s = settings();
    if (shift || s.kind !== 'wearer' || !(s.audioDays > 0) || typeof root.MediaRecorder !== 'function') return;
    const a = await audioTrack();
    if (!a || shift) return;
    const m = mime('audio');
    shift = segRecorder({ what: 'audio', mime: m, opts: { audioBitsPerSecond: 32000 }, segMs: T().BODYCAM_AUDIO_SEG_MS,
      stream: () => { const t = live(audioClone) ? audioClone : null; return new root.MediaStream(t ? [t] : []); },
      name: (at) => 'audio-' + at + (m.indexOf('mp4') >= 0 ? '.m4a' : '.webm') });
    note('shift-on', { days: s.audioDays });
  }

  function where() {
    return new Promise((resolve) => {
      const g = root.navigator && root.navigator.geolocation;
      if (!g) { resolve(null); return; }
      try {
        g.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp }),
          () => resolve(null), { enableHighAccuracy: true, timeout: T().BODYCAM_LOC_WAIT_MS, maximumAge: T().BODYCAM_LOC_AGE_MS });
      } catch (e) { resolve(null); }
    });
  }

  async function trigger(why, from) {
    const s = settings();
    if (!s.on || !core) { note('trigger-ignored', { why, from: from || '', on: s.on, attached: !!core }); return false; }
    if (event) { note('trigger-while-on', { why, from: from || '' }); return false; }
    const since = Date.now();
    event = { why: why || 'manual', from: from || '', since };
    note('event-start', { why: event.why, from: event.from, kind: s.kind });
    if (s.kind === 'van') {
      event.van = true;
      // The meeting recorder writes into this file's storage: kept on the device (sealed when on), never a download.
      try {
        const err = await core.meetingRec(true, (name, type) => openFile('meeting-' + since + '-' + name, type).then((f) => { note('van-file', { name: f.name, sealed: f.sealed }); return f; }));
        if (typeof err === 'string' && err) note('van-rec-fail', { err });
      } catch (e) { note('van-rec-fail', { err: String(e && e.message || e) }); }
    } else {
      // The ⏺ first: everyone sees this seat records before a byte is written (as the meeting recorder does).
      try { core.setRec(true); } catch (e) {}
      await audioTrack();
      const m = mime('video');
      const ext = m.indexOf('mp4') >= 0 ? '.mp4' : '.webm';
      event.rec = segRecorder({ what: 'event', mime: m, opts: { videoBitsPerSecond: 1500000, audioBitsPerSecond: 32000 }, segMs: T().BODYCAM_SEG_MS,
        stream: (r) => { const v = videoTrack(), a = live(audioClone) && !(r.noAudio && v) ? audioClone : null; return new root.MediaStream([v, a].filter(Boolean)); },
        name: (at, i) => 'event-' + since + '-' + i + '-' + at + ext });
    }
    const meta = { v: 1, kind: s.kind, why: event.why, from: event.from, fromName: '', room: '', since };
    try { meta.room = core.room(); if (from) meta.fromName = core.nameOf(from) || ''; } catch (e) {}
    if (s.location) meta.loc = await where();
    event.meta = meta;
    writeJson('event-' + since + '.json', meta);
    return true;
  }

  async function stop(why) {
    const ev = event;
    if (!ev) return false;
    event = null;
    if (why !== 'left') stoppedAt = Date.now();
    note('event-stop', { why: why || 'manual', ms: Date.now() - ev.since });
    if (ev.van) { try { await core.meetingRec(false); } catch (e) {} }
    if (ev.rec) await ev.rec.stop();
    if (!ev.van && core) { try { core.setRec(false); } catch (e) {} }
    if (ev.meta) writeJson('event-' + ev.since + '.json', Object.assign({}, ev.meta, { end: Date.now(), endWhy: why || 'manual', segs: ev.rec ? ev.rec.segs : 0, bytes: ev.rec ? ev.rec.bytes : 0 }));
    return true;
  }

  function attach(c) {
    if (core) detach();
    core = c || null;
    stoppedAt = 0;   // a stop held only within its own meeting
    if (!core) return;
    note('attach', { on: settings().on });
    clearInterval(tick);
    tick = setInterval(step, T().BODYCAM_TICK_MS);
  }
  function step() {
    const s = settings();
    if (!core || !s.on) return;
    let joined = false;
    try { joined = !!core.joined(); } catch (e) {}
    if (!joined) return;
    if (!shift) startShift();
    // The ⏺ shows while this seat records: another stop (the meeting recorder's) must not take it down.
    if (event && event.rec) { try { if (!core.recOn()) core.setRec(true); } catch (e) {} }
    const now = Date.now();
    if (now >= purgeAt) { purgeAt = now + T().BODYCAM_PURGE_MS; purge(); }
  }
  function detach() {
    clearInterval(tick); tick = null;
    const done = stop('left');
    if (shift) { shift.stop(); shift = null; }
    for (const t of [videoClone, audioClone, ownMic]) { try { if (t) t.stop(); } catch (e) {} }
    videoClone = audioClone = ownMic = null;
    if (core) note('detach', {});
    core = null;
    return done;
  }

  function peerStatus(from, cur, st) {
    if (!core || !risingEdge(cur, st)) return;
    if (!settings().on) return;
    // The wearer's stop holds: any seat can flap its rec notice, and a flap must not undo a stop at once.
    if (!event && stoppedAt && Date.now() - stoppedAt < T().BODYCAM_PEER_REC_GAP_MS) { note('peer-rec-held', { from: String(from || '').slice(0, 8), ms: Date.now() - stoppedAt }); return; }
    note('peer-rec', { from: String(from || '').slice(0, 8) });
    trigger('peer', from);
  }

  function state() {
    const s = settings();
    let joined = false;
    try { joined = !!(core && core.joined()); } catch (e) {}
    return {
      on: s.on, kind: s.kind, audioDays: s.audioDays, location: s.location, joined,
      recording: !!event, why: event ? event.why : '', since: event ? event.since : 0,
      segs: event && event.rec ? event.rec.segs : 0, bytes: event && event.rec ? event.rec.bytes : 0,
      shift: !!shift, shiftSegs: shift ? shift.segs : 0,
      video: live(videoClone), audio: live(audioClone),
    };
  }

  GifOS.bodycam = { settings, save, attach, detach, peerStatus, trigger, stop, state, files, purge, log: () => ring.slice(), risingEdge, expired, sanitize,
    canon, chainNext, chainCheck, sha256hex, CHAIN_ZERO: ZERO };
  if (typeof module === 'object' && module.exports) module.exports = GifOS.bodycam;
})(typeof window !== 'undefined' ? window : globalThis);
