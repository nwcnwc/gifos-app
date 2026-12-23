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
 *   buf-<at>.webm                   the wearer's camera + microphone all shift (the ring); a trigger keeps the ones from
 *                                   the BODYCAM_BUF_MS before it, the rest are dropped once older than that
 *   event-<start>-<seg>-<at>.webm   the same ring while an event records, BODYCAM_SEG_MS segments
 *   event-<start>.json              why it started (manual / peer / app), who, when it stopped, location if allowed
 *   audio-<at>.webm                 shift audio, BODYCAM_AUDIO_SEG_MS segments, dropped after audioDays
 *   meeting-<start>-<name>.webm     a van seat's recording of the meeting (the meeting recorder, one file per event)
 *   chain-<shift>.jsonl             the shift's evidence chain (below): every segment's hash, every trigger, keep, stop, press
 *                                   A segment still open when the app died (a crash, a kill, a dead battery) keeps every byte
 *                                   written (each segment says 'open' in the chain as it starts); the next shift start hashes
 *                                   it into its own chain as 'recovered' and signs it, names the crashed shift's last chain
 *                                   head ('crashed'), signs a closed segment the crash left unsigned, and closes the event's note.
 *   <file>.c2pa                     content credentials for a segment, when js/gifos-c2pa.js is loaded
 *   Each file is sealed by GifOS.atRest (encrypted at rest and signed) when that module is present and on; otherwise
 *   it is kept as recorded. Events are never dropped by this file.
 *
 * A CAMERA SEAT (js/care-monitor.js duties(): a device holding standingCamera that hosts its room) is in this mode by
 * its signed line items, not by the setting: core.duty() answers {recorder, audioDays, eventsExpire, location}. It is a
 * 'wearer' (its own camera + microphone), keeps continuous audio only for the organization's signed shiftAudioDays (0
 * when absent: a resident's room), never notes a location, and its EVENTS EXPIRE: after BODYCAM_EVENT_KEEP_MS, or
 * oldest first while the origin's storage is past STORE_LINE of its quota (a 24/7 device must not fill). A Monitor
 * wall seat whose holder may record is a 'van' the same way. Nothing records where the room forbids it
 * (core.recordAllowed(): a monitor room without monitorRecord), whatever the trigger: no event, no ring, no shift audio.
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
 *   press({src, id, n, age})        a trigger button's press: start, mark, or nothing (never stop); pressRule is the rule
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
  const STORE_LINE = 0.8;   // a camera seat drops its oldest events while the origin's storage use is past this share of its quota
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
  const hexOf = (buf) => GifOS.std.hex(buf);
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

  // ---- A BUTTON (Bluetooth LE: the open GifOS button signal, or a plain key-finder tag) ---------------------------------
  // The shell sends raw facts {src, id, n (the button's own counter, if any), age (s since the press, if the button says)};
  // the meaning is here. A press STARTS an event, or MARKS one that runs. A button never stops a recording: nothing in a
  // pocket ends one by accident, and an unauthenticated radio may only ever start one (cost: flash).
  // st: {recording, stoppedAt, last: {id: t}, lastN: {id: n}, markAt} -> {act: 'start'|'mark'|null, did, st}
  function pressRule(st, ev, now, T) {
    st = Object.assign({ recording: false, stoppedAt: 0, last: {}, lastN: {}, markAt: 0 }, st || {});
    const out = (act, did) => ({ act, did, st });
    const id = String((ev && ev.id) || '?'), age = Math.max(0, +(ev && ev.age) || 0) * 1000, at = now - age;
    if (ev && Number.isFinite(+ev.n) && ev.n !== null && ev.n !== undefined) {
      if (id in st.lastN && +ev.n <= st.lastN[id]) return out(null, 'repeat');   // a counter not ahead: a notify seen again
      st.lastN = Object.assign({}, st.lastN, { [id]: +ev.n });
    }
    if (age > T.BODYCAM_BTN_LATE_MS) return out(null, 'missed');
    const prev = st.last[id];
    st.last = Object.assign({}, st.last, { [id]: at });
    if (prev !== undefined && at - prev < T.BODYCAM_BTN_GAP_MS) return out(null, 'debounced');
    if (!st.recording && st.stoppedAt && at - st.stoppedAt < T.BODYCAM_BTN_AFTER_STOP_MS) return out(null, 'ignored');
    if (!st.recording) return out('start', age > 0 ? 'late' : 'start');
    if (st.markAt && at - st.markAt < T.BODYCAM_BTN_MARK_MS) return out(null, 'debounced');
    st.markAt = at;
    return out('mark', 'mark');
  }

  // isRecording(name) -> true for a recorded media segment this file keeps (the one rule the recorder's own names follow and the
  // Bodycam page counts by): buf-/event-/audio-/meeting- + any media extension, sealed ('.gifosseal' after it) or not; never
  // an event note (.json), a chain (.jsonl) or credentials (.c2pa).
  function isRecording(name) { return /^(?:buf|event|audio|meeting)-.*\.(?:webm|mp4|m4a)$/.test(String(name || '').replace(/\.gifosseal$/i, '')); }
  // The EVENT files older than keepMs (by the event's start time in the name: event-<start>..., meeting-<start>-...).
  function eventsExpired(names, now, keepMs) {
    if (!(keepMs > 0)) return [];
    const cut = now - keepMs;
    return (names || []).filter((n) => { const m = /^(?:event|meeting)-(\d+)[-.]/.exec(n); return !!m && +m[1] < cut; });
  }
  // overQuota(files, usage, quota, line) -> the event files to drop, oldest whole event first, until the use is under line*quota.
  // files: [{name, size}]. The open event (busy: its start time) is never dropped.
  function overQuota(files, usage, quota, line, busy) {
    if (!(quota > 0) || !(usage > line * quota)) return [];
    const start = (n) => { const m = /^(?:event|meeting)-(\d+)[-.]/.exec(n); return m ? +m[1] : null; };
    const ev = (files || []).filter((f) => start(f.name) !== null && start(f.name) !== busy).sort((a, b) => start(a.name) - start(b.name) || (a.name < b.name ? -1 : 1));
    const out = [];
    let use = usage, cur = null;
    for (const f of ev) {   // a whole event at a time (its segments and its note), so no note outlives its recording
      const st = start(f.name);
      if (st !== cur) { if (use <= line * quota) break; cur = st; }
      out.push(f.name); use -= f.size || 0;
    }
    return out;
  }
  // effective(setting, duty) -> the setting this seat follows: a duty from line items (a camera or wall seat) wins over
  // the device's own setting; with no duty, the setting as saved.
  function effective(s, duty) {
    if (!duty || !duty.recorder) return Object.assign({ eventsExpire: false }, s);
    return { on: true, kind: duty.recorder, audioDays: duty.audioDays == null ? s.audioDays : duty.audioDays, location: duty.location === 'never' ? false : s.location, eventsExpire: !!duty.eventsExpire, duty: true };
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
  const trace = [];
  function note(ev, o) {
    const e = Object.assign({ t: Date.now(), ev }, o || {});
    trace.push(e); if (trace.length > 300) trace.shift();
    try { if (core && core.log) core.log(e); } catch (x) {}
  }

  // ---- storage ------------------------------------------------------------------------------------------------------
  async function dir() {
    const st = root.navigator && root.navigator.storage;
    if (!st || typeof st.getDirectory !== 'function') throw new Error('no device storage');
    const top = await st.getDirectory();
    return top.getDirectoryHandle(DIR, { create: true });
  }
  // BYTES LAND AS THEY ARE WRITTEN. A createWritable() file is a swap file until close(): if the app is killed mid-segment,
  // that segment is lost whole, and the last moments before a crash are the ones that matter. So a recording file is
  // written through a sync access handle in a small worker, flushed after every write: a kill loses nothing already
  // handed over. Where an engine has no sync handle in a worker, the writable is the fallback, and the trace says so once.
  const WORKER_SRC = 'const F=new Map();onmessage=async(e)=>{const m=e.data;try{' +
    'if(m.op==="open"){const d=await (await navigator.storage.getDirectory()).getDirectoryHandle(m.dir,{create:true});' +
    'const h=await d.getFileHandle(m.name,{create:true});const a=await h.createSyncAccessHandle();a.truncate(0);F.set(m.id,{a,at:0});postMessage({k:m.k,ok:1});}' +
    'else if(m.op==="write"){const f=F.get(m.id);f.at+=f.a.write(new Uint8Array(m.buf),{at:f.at});f.a.flush();postMessage({k:m.k,ok:1,at:f.at});}' +
    'else if(m.op==="close"){const f=F.get(m.id);if(f){f.a.flush();f.a.close();F.delete(m.id);}postMessage({k:m.k,ok:1});}' +
    '}catch(x){postMessage({k:m.k,err:String(x&&x.message||x)});}};';
  let wk = null, wkSeq = 0, wkSaid = false, wkBroken = false;
  const wkWait = new Map();
  // (A sync access handle exists only inside a worker, so the window cannot see it: the worker's first open says.)
  function durable() {
    if (wk) return wk;
    if (wkBroken || typeof root.Worker !== 'function' || !root.URL || !root.Blob) {
      if (!wkSaid) { wkSaid = true; note('writer-fallback', {}); }
      return null;
    }
    try {
      wk = new root.Worker(root.URL.createObjectURL(new root.Blob([WORKER_SRC], { type: 'text/javascript' })));
      wk.onmessage = (e) => { const r = wkWait.get(e.data.k); if (r) { wkWait.delete(e.data.k); r(e.data); } };
    } catch (e) { wk = null; if (!wkSaid) { wkSaid = true; note('writer-fallback', { err: String(e && e.message || e) }); } }
    return wk;
  }
  function wkCall(m, transfer) {
    return new Promise((res, rej) => { wkWait.set(m.k, (r) => (r.err ? rej(new Error(r.err)) : res(r))); wk.postMessage(m, transfer || []); });
  }
  async function asBuf(b) {
    if (b instanceof ArrayBuffer) return b;
    if (ArrayBuffer.isView(b)) return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    return b.arrayBuffer();
  }
  async function rawWriter(name) {
    const w = durable();
    const plain = async () => { const d = await dir(); const h = await d.getFileHandle(name, { create: true }); return h.createWritable(); };
    if (!w) return plain();
    const id = ++wkSeq;
    let q = wkCall({ k: id + ':o', id, op: 'open', dir: DIR, name });
    try { await q; } catch (e) {
      wkBroken = true; wk = null;   // this engine has no sync handle in a worker: every file goes the writable way
      note('writer-fallback', { err: String(e && e.message || e) }); wkSaid = true;
      return plain();
    }
    // one id per message so the replies pair up; every write waits for the one before (bytes in order)
    const call = (op, buf) => { const k = id + ':' + (++wkSeq); return wkCall(buf ? { k, id, op, buf } : { k, id, op }, buf ? [buf] : []); };
    return {
      write(b) { q = q.then(() => asBuf(b)).then((buf) => call('write', buf)); return q; },
      close() { q = q.then(() => call('close')); return q.then(() => {}); },
      abort() { return this.close(); },
    };
  }
  // A writer for one file, sealed by GifOS.atRest when it is on, else as recorded.
  async function openFile(name, type) {
    let sealer = null;
    const AR = GifOS.atRest;
    if (AR && typeof AR.prepare === 'function') sealer = await AR.prepare({ name, type, kind: 'recording' });
    const fname = sealer ? sealer.name : name;
    const w = await rawWriter(fname);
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
    const s = eff();
    try {
      const d = await dir(), names = [];
      for await (const [name, h] of d.entries()) if (h.kind === 'file') names.push(name);
      const drop = expired(names, Date.now(), s.audioDays);
      if (s.eventsExpire) for (const n of eventsExpired(names, Date.now(), T().BODYCAM_EVENT_KEEP_MS)) if (!event || n.indexOf('-' + event.since) < 0) drop.push(n);
      if (s.eventsExpire) for (const n of names) { const m = /^buf-(\d+)\./.exec(n); if (m && +m[1] < Date.now() - T().BODYCAM_EVENT_KEEP_MS) drop.push(n); }   // a kept five minutes expire with their event
      for (const n of drop) { try { await d.removeEntry(n); note('expired', { name: n }); chainAdd('expired', { name: n }); } catch (e) {} }
      const st = root.navigator && root.navigator.storage;
      if (s.eventsExpire && st && typeof st.estimate === 'function') {
        const est = await st.estimate();
        const over = overQuota(await files(), est.usage, est.quota, STORE_LINE, event ? event.since : null);
        for (const n of over) { try { await d.removeEntry(n); note('expired', { name: n, why: 'storage' }); chainAdd('expired', { name: n, why: 'storage' }); } catch (e) {} }
      }
    } catch (e) {}
  }

  // ---- a segmented recorder: one self-contained file per segment; the next starts before the last stops -------------
  function segRecorder(o) {
    // o: {stream(), mime, opts, segMs, name(at, n) -> {name, kind, event}, onSeg({name, kind, event, sha, size, start, end, sealed})}
    // cut(): close the open segment now and go on in a new one (named by o.name at that moment).
    let cur = null, timer = null, stopped = false, n = 0;
    const self = { segs: 0, bytes: 0, noAudio: false, stop, cut: () => startSeg() };
    function startSeg() {
      if (stopped) return;
      const stream = o.stream(self);
      if (!stream || !stream.getTracks().length) { note('rec-no-tracks', { what: o.what }); self.dead = true; return; }
      const at = Date.now(), nm = o.name(at, n++), name = nm.name;
      let mr;
      try { mr = new root.MediaRecorder(stream, Object.assign({ mimeType: o.mime }, o.opts || {})); }
      catch (e) { try { mr = new root.MediaRecorder(stream); } catch (e2) { note('rec-fail', { what: o.what, err: String(e2 && e2.message || e2) }); return; } }
      const seg = { mr, chain: openFile(name, o.mime), size: 0, at, parts: [] };
      chainAdd('open', { name, kind: nm.kind, event: nm.event || undefined, start: at, mime: o.mime });   // a crash before its close leaves this line alone
      seg.closed = new Promise((r) => { seg.done = r; });   // the file is closed, hashed and handed on (onSeg finished)
      seg.chain.catch((e) => note('open-fail', { name, err: String(e && e.message || e) }));
      mr.ondataavailable = (ev) => {
        if (!ev.data || !ev.data.size) return;
        seg.size += ev.data.size; self.bytes += ev.data.size; seg.parts.push(ev.data);   // kept until close: the file's hash
        seg.chain = seg.chain.then((f) => f.w.write(ev.data).then(() => f));
      };
      mr.onstop = () => {
        const end = Date.now();
        seg.chain = seg.chain.then((f) => f.w.close().then(async () => {
          self.segs++; note('seg', { what: o.what, name: f.name, size: seg.size, ms: end - at, sealed: f.sealed });
          // The SHA-256 of the bytes AS RECORDED (before any sealing): the chain and the content credentials bind this.
          let sha = '';
          try { sha = await sha256hex(await new root.Blob(seg.parts).arrayBuffer()); } catch (e) {}
          seg.parts = [];
          if (o.onSeg) { try { await o.onSeg({ name: f.name, plain: name, kind: nm.kind, event: nm.event || 0, sha, size: seg.size, start: at, end, sealed: f.sealed }); } catch (e) {} }
          return f;
        }));
        seg.chain.then(() => seg.done(), (e) => { note('seg-fail', { what: o.what, name, err: String(e && e.message || e) }); seg.done(); });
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
      if (cur) { const c = cur; cur = null; try { c.mr.stop(); } catch (e) { c.done(); } return c.closed; }
      return Promise.resolve();
    }
    startSeg();
    return self;
  }

  // ---- the runtime --------------------------------------------------------------------------------------------------
  let core = null, tick = null, purgeAt = 0;
  const duty = () => { try { return core && typeof core.duty === 'function' ? core.duty() : null; } catch (e) { return null; } };
  const eff = () => effective(settings(), duty());
  const allowed = () => { try { return !core || typeof core.recordAllowed !== 'function' || core.recordAllowed() !== false; } catch (e) { return true; } };
  // The resident's Pause (the care camera seat's own privacy control, held in the Core: core.paused()): nothing records
  // while it is on, not the ring, not shift audio, not an event. Clones of the meeting's tracks keep their own on/off, so
  // the meeting's tracks going off does not stop them: they are dropped here.
  const paused = () => { try { return !!(core && typeof core.paused === 'function' && core.paused()); } catch (e) { return false; } };
  const recordable = () => allowed() && !paused();
  const offWhy = () => (!allowed() ? 'no-record' : 'paused');
  let event = null;      // {why, from, since, i, segs, bytes, pre[] | van: true}
  let stoppedAt = 0;     // when this seat's own stop (the wearer, the app) last ended an event: a peer's edge waits
  let shift = null;      // segRecorder of the shift audio
  let ring = null;       // the wearer's camera + microphone, recorded all shift: buffer segments, event segments while one runs
  let shiftAt = 0;       // this shift's start: names its chain
  const keepWins = [];   // [{from, to, event}]: buffer segments starting inside a window are an event's 5 minutes before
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

  // ---- the shift's chain (chain-<shift>.jsonl): every segment closed, kept or expired, every trigger, stop and press ----
  let chainW = null, chainHead = ZERO, chainI = 0, chainQ = Promise.resolve();
  function chainAdd(ev, o) {
    if (!shiftAt) return Promise.resolve(null);
    const at = shiftAt;
    chainQ = chainQ.then(async () => {
      if (at !== shiftAt) return null;
      if (!chainW) chainW = await openFile('chain-' + at + '.jsonl', 'application/x-ndjson');
      const e = Object.assign({ i: chainI, t: Date.now(), ev }, o || {});
      const h = await chainNext(chainHead, e);
      await chainW.w.write(new TextEncoder().encode(JSON.stringify({ e, h }) + '\n'));
      chainHead = h; chainI++;
      return { i: e.i, h };
    }).catch((x) => { note('chain-fail', { ev, err: String(x && x.message || x) }); return null; });
    return chainQ;
  }
  function chainClose() {
    const w = chainW;
    chainQ = chainQ.then(() => (w ? w.w.close() : null)).catch(() => {});
    chainW = null; chainHead = ZERO; chainI = 0;
    return chainQ;
  }

  // The buffer segments an event keeps (names, this device only; the purge never drops them).
  const KEPT = 'gifos_bodycam_kept';
  function keptList() { try { const a = JSON.parse(root.localStorage.getItem(KEPT) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function keep(name, ev) {
    const a = keptList(); if (a.indexOf(name) >= 0) return;
    a.push(name); try { root.localStorage.setItem(KEPT, JSON.stringify(a.slice(-5000))); } catch (e) {}
    if (event && event.since === ev) event.pre.push(name);
    note('kept', { name, event: ev });
    chainAdd('kept', { name, event: ev });
  }
  // A buffer file that no event reached is dropped once it is older than the buffer (its start + a segment + BODYCAM_BUF_MS).
  function bufDue(names, now, kept) {
    const cut = now - T().BODYCAM_BUF_MS - T().BODYCAM_SEG_MS;
    return (names || []).filter((n) => { const m = /^buf-(\d+)\./.exec(n); return !!m && +m[1] < cut && kept.indexOf(n) < 0 && kept.indexOf(n.replace(/\.c2pa$/, '')) < 0; });
  }
  async function dropBuffer() {
    try {
      const d = await dir(), names = [];
      for await (const [name, h] of d.entries()) if (h.kind === 'file') names.push(name);
      for (const n of bufDue(names, Date.now(), keptList())) { try { await d.removeEntry(n); note('expired', { name: n }); chainAdd('expired', { name: n }); } catch (e) {} }
    } catch (e) {}
  }

  // A segment closed: into the chain, then its content credentials (js/gifos-c2pa.js, when present).
  async function segDone(seg) {
    if (seg.kind === 'buffer' && keepWins.some((w) => seg.start >= w.from && seg.start <= w.to)) keep(seg.name, keepWins.find((w) => seg.start >= w.from && seg.start <= w.to).event);
    if (seg.kind === 'event' && event && event.since === seg.event) { event.segs++; event.bytes += seg.size; }
    const c = await chainAdd('seg', { name: seg.name, sha: seg.sha, size: seg.size, start: seg.start, end: seg.end, kind: seg.kind, event: seg.event || undefined });
    if (c) await credentials(seg, c);
    if (seg.kind === 'buffer') dropBuffer();
  }
  async function credentials(seg, c) {
    const C = GifOS.c2pa;
    if (!C || typeof C.manifest !== 'function' || typeof C.signer !== 'function' || !seg.sha) return;
    try {
      const signer = await C.signer();
      if (!signer) return;
      const s = eff();
      const bytes = await C.manifest({ fileName: seg.plain, mime: seg.mime || '', sha256: seg.sha, when: seg.start, signer,
        segment: { v: 1, kind: seg.kind, event: seg.event || 0, start: seg.start, end: seg.end, chain: { i: c.i, head: c.h }, shift: seg.shift || shiftAt, recovered: seg.recovered ? 1 : undefined },
        location: s.location && event && event.meta && event.meta.loc ? event.meta.loc : undefined });
      const f = await openFile(seg.plain + '.c2pa', 'application/c2pa');
      await f.w.write(bytes); await f.w.close();
    } catch (e) { note('sign-fail', { name: seg.name, err: String(e && e.message || e) }); chainAdd('sign-fail', { name: seg.name }); }
  }

  // ---- after a crash: the segments that were open when the app died ----------------------------------------------------
  // Every segment says 'open' in the chain as it starts (the chain is flushed per line, like the segments). At the next
  // shift start, the newest earlier chain that has no shift-off is a shift the app never ended: its last head is written
  // into THIS chain ('crashed'), so a cut or an edit of that chain after the crash shows; each segment it opened and never
  // closed keeps the bytes written before the end (sync handle), so it is hashed into this chain as 'recovered' and signed;
  // a segment it closed but had not signed yet is signed now under its own entry. The killed event's note gets its end.
  async function readText(d, name) { try { return await (await (await d.getFileHandle(name)).getFile()).text(); } catch (e) { return null; } }
  async function recover(signerReady) {
    let d; const names = [];
    try { d = await dir(); for await (const [n, h] of d.entries()) if (h.kind === 'file') names.push(n); } catch (e) { return 0; }
    const prev = names.map((n) => /^chain-(\d+)\.jsonl$/.exec(n)).filter((m) => m && +m[1] < shiftAt).map((m) => +m[1]).sort((x, y) => y - x)[0];
    if (!prev) return 0;
    const rows = [];
    for (const l of String(await readText(d, 'chain-' + prev + '.jsonl') || '').split('\n')) { if (!l.trim()) continue; try { rows.push(JSON.parse(l)); } catch (e) { break; } }
    const last = rows.length ? rows[rows.length - 1] : null;
    if (!last || !last.e || last.e.ev === 'shift-off') return 0;
    await chainAdd('crashed', { shift: prev, last: last.e.i, head: last.h });
    note('crashed', { shift: prev, last: last.e.i });
    try { await signerReady; } catch (e) {}
    const seg = new Map(), signFail = new Set(), opened = [];
    for (const r of rows) {
      const e = r && r.e; if (!e) continue;
      if (e.ev === 'open' && e.name) opened.push(e);
      if (e.ev === 'seg' && e.name) seg.set(e.name, r);
      if (e.ev === 'sign-fail' && e.name) signFail.add(e.name);
    }
    const stored = (plain) => (names.indexOf(plain) >= 0 ? plain : names.find((f) => f.indexOf(plain) === 0 && !/\.c2pa$/.test(f)));
    const ends = new Map();   // event -> the last recovered byte's time
    let n = 0;
    for (const o of opened) {
      const done = seg.get(o.name) || [...seg.values()].find((r) => r.e.name.indexOf(o.name) === 0);
      if (done) {   // closed and chained: signed already, or signed now under its own entry
        const e = done.e;
        if (names.indexOf(o.name + '.c2pa') < 0 && e.name === o.name && e.sha && !signFail.has(e.name) && names.indexOf(e.name) >= 0)
          await credentials({ name: e.name, plain: o.name, kind: e.kind, event: e.event || 0, sha: e.sha, size: e.size, start: e.start, end: e.end, mime: o.mime, shift: prev }, { i: e.i, h: done.h });
        continue;
      }
      const name = stored(o.name);
      if (!name) { await chainAdd('lost', { name: o.name, start: o.start, shift: prev }); note('lost', { name: o.name }); continue; }
      try {
        const file = await (await d.getFileHandle(name)).getFile();
        const sha = await sha256hex(await file.arrayBuffer());
        const end = Math.max(+o.start || 0, +file.lastModified || 0), sealed = name !== o.name;
        // A sealed file's hash is of its stored (sealed) bytes; it is chained, never signed (its credentials would bind other bytes).
        const c = await chainAdd('recovered', { name, sha, size: file.size, start: o.start, end, kind: o.kind, event: o.event || undefined, shift: prev, sealed: sealed ? 1 : undefined });
        if (c && !sealed) await credentials({ name, plain: o.name, kind: o.kind, event: o.event || 0, sha, size: file.size, start: o.start, end, mime: o.mime, recovered: 1 }, c);
        if (o.event) ends.set(o.event, Math.max(ends.get(o.event) || 0, end));
        n++; note('recovered', { name, size: file.size });
      } catch (e) { note('recover-fail', { name, err: String(e && e.message || e) }); }
    }
    for (const [ev, end] of ends) {
      const t = await readText(d, 'event-' + ev + '.json');
      let meta = null; try { meta = t ? JSON.parse(t) : null; } catch (e) {}
      if (meta && !meta.end) await writeJson('event-' + ev + '.json', Object.assign({}, meta, { end, endWhy: 'crash' }));
    }
    return n;
  }

  // The wearer's ring: recorded from the shift's start while the camera is on; buffer segments until an event, then event
  // segments, then buffer again. A trigger keeps the BODYCAM_BUF_MS before it (the five minutes before an event).
  async function startRing() {
    if (ring && !ring.dead) return ring;
    if (typeof root.MediaRecorder !== 'function') return null;
    await audioTrack();
    if (!videoTrack()) return null;
    const m = mime('video'), ext = m.indexOf('mp4') >= 0 ? '.mp4' : '.webm';
    ring = segRecorder({ what: 'cam', mime: m, opts: { videoBitsPerSecond: 1500000, audioBitsPerSecond: 32000 }, segMs: T().BODYCAM_SEG_MS,
      stream: (r) => { const v = videoTrack(), a = live(audioClone) && !(r.noAudio && v) ? audioClone : null; return new root.MediaStream([v, a].filter(Boolean)); },
      name: (at) => (event && !event.van
        ? { name: 'event-' + event.since + '-' + (event.i++) + '-' + at + ext, kind: 'event', event: event.since }
        : { name: 'buf-' + at + ext, kind: 'buffer' }),
      onSeg: (seg) => segDone(Object.assign(seg, { mime: m })) });
    note('ring-on', {});
    return ring;
  }

  async function startShift() {
    const s = eff();
    if (shiftAt) return;
    shiftAt = Date.now();
    note('shift-on', { days: s.audioDays, kind: s.kind });
    // Content credentials for every closed segment: the signer loads now, before the first segment closes.
    const signerReady = !GifOS.c2pa && core && typeof core.load === 'function'
      ? Promise.resolve().then(() => core.load('js/gifos-c2pa.js')).then(() => note('c2pa-on', {}), (e) => note('c2pa-fail', { err: String(e && e.message || e) }))
      : Promise.resolve();
    chainAdd('shift-on', { kind: s.kind, audioDays: s.audioDays, location: s.location });
    recover(signerReady).catch((e) => note('recover-fail', { err: String(e && e.message || e) }));
    if (s.kind !== 'wearer' || typeof root.MediaRecorder !== 'function') return;
    if (recordable()) startRing();
    startShiftAudio();
  }

  // The shift's audio (audio-<at>, kept audioDays): while this seat's setting or duty asks for it.
  async function startShiftAudio() {
    const s = eff();
    if (!shiftAt || shift || s.kind !== 'wearer' || !(s.audioDays > 0) || !recordable() || typeof root.MediaRecorder !== 'function') return;
    const a = await audioTrack();
    if (!a || shift) return;
    const m = mime('audio');
    shift = segRecorder({ what: 'audio', mime: m, opts: { audioBitsPerSecond: 32000 }, segMs: T().BODYCAM_AUDIO_SEG_MS,
      stream: () => { const t = live(audioClone) ? audioClone : null; return new root.MediaStream(t ? [t] : []); },
      name: (at) => ({ name: 'audio-' + at + (m.indexOf('mp4') >= 0 ? '.m4a' : '.webm'), kind: 'audio' }),
      onSeg: (seg) => segDone(Object.assign(seg, { mime: m })) });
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
    const s = eff();
    if (!s.on || !core) { note('trigger-ignored', { why, from: from || '', on: s.on, attached: !!core }); return false; }
    if (!recordable()) { note('trigger-refused', { why, from: from || '', room: offWhy() }); return false; }   // refused, never deferred: a pause ending must not start a recording by itself
    if (event) { note('trigger-while-on', { why, from: from || '' }); return false; }
    const since = Date.now();
    event = { why: why || 'manual', from: from || '', since, i: 0, segs: 0, bytes: 0, pre: [] };
    chainAdd('trigger', { why: event.why, event: since });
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
      event.rec = true;
      // The 5 minutes before: every buffer segment that started inside the window is kept (the open one closes now, kept).
      const win = { from: since - T().BODYCAM_BUF_MS - T().BODYCAM_SEG_MS, to: since, event: since };
      keepWins.push(win); if (keepWins.length > 20) keepWins.shift();
      try { const d = await dir(); for await (const [name, h] of d.entries()) { const m = /^buf-(\d+)\./.exec(name); if (h.kind === 'file' && m && +m[1] >= win.from && !/\.c2pa$/.test(name)) keep(name, since); } } catch (e) {}
      const r = ring && !ring.dead ? ring : await startRing();
      if (r === ring && ring && !ring.dead && ring.segs + 0 >= 0) ring.cut();
    }
    const meta = { v: 1, kind: s.kind, duty: !!s.duty, why: event.why, from: event.from, fromName: '', room: '', since };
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
    chainAdd('stop', { why: why || 'manual', event: ev.since });
    if (ev.van) { try { await core.meetingRec(false); } catch (e) {} }
    if (ev.rec && ring && !ring.dead) ring.cut();   // the event's last segment closes; the ring goes on as buffer
    if (!ev.van && core) { try { core.setRec(false); } catch (e) {} }
    if (ev.meta) writeJson('event-' + ev.since + '.json', Object.assign({}, ev.meta, { end: Date.now(), endWhy: why || 'manual', segs: ev.segs | 0, bytes: ev.bytes | 0, pre: ev.pre || [], marks: ev.marks || [] }));
    return true;
  }

  function attach(c) {
    if (core) detach();
    core = c || null;
    stoppedAt = 0;   // a stop held only within its own meeting
    btn = {};
    if (!core) return;
    note('attach', { on: eff().on, duty: !!eff().duty });
    clearInterval(tick);
    tick = setInterval(step, T().BODYCAM_TICK_MS);
  }
  function step() {
    const s = eff();
    if (!core || !s.on) return;
    let joined = false;
    try { joined = !!core.joined(); } catch (e) {}
    if (!joined) return;
    if (!shiftAt) startShift();
    else if (s.kind === 'wearer' && recordable() && (!ring || ring.dead)) startRing();   // the camera came on (or back): the ring starts
    // Shift audio is recording too: it runs only where the room allows recording, like the ring.
    if (shiftAt && !shift && s.audioDays > 0 && recordable()) startShiftAudio();
    else if (shift && !(s.audioDays > 0)) { shift.stop(); shift = null; note('shift-audio-off', {}); chainAdd('shift-audio-off', {}); }
    else if (shift && !recordable()) { const w = offWhy(); shift.stop(); shift = null; note('shift-audio-off', { why: w }); chainAdd('shift-audio-off', { why: w }); }
    if (event && !recordable()) stop(offWhy());   // the room forbids recording now (a monitor room without monitorRecord), or the person paused
    if (ring && !ring.dead && !recordable()) { const w = offWhy(); ring.stop(); ring = null; note('ring-off', { why: w }); chainAdd('ring-off', { why: w }); }   // nor does the shift's ring
    if (paused() && (videoClone || audioClone)) { for (const t of [videoClone, audioClone]) { try { if (t) t.stop(); } catch (e) {} } videoClone = audioClone = null; }   // no live copy of a paused camera or microphone
    // The ⏺ shows while this seat records: another stop (the meeting recorder's) must not take it down.
    if (event && event.rec) { try { if (!core.recOn()) core.setRec(true); } catch (e) {} }
    const now = Date.now();
    if (now >= purgeAt) { purgeAt = now + T().BODYCAM_PURGE_MS; purge(); }
  }
  function detach() {
    clearInterval(tick); tick = null;
    const done = stop('left');
    // The shift ends after its last segments have closed into the chain (and been signed): then shift-off.
    const last = [shift, ring].filter(Boolean).map((r) => r.stop());
    shift = null; ring = null;
    const at = shiftAt;
    const ended = Promise.all(last).then(() => { if (at && shiftAt === at) { chainAdd('shift-off', {}); chainClose(); shiftAt = 0; } });
    for (const t of [videoClone, audioClone, ownMic]) { try { if (t) t.stop(); } catch (e) {} }
    videoClone = audioClone = ownMic = null;
    if (core) note('detach', {});
    core = null;
    return Promise.all([done, ended]).then(() => {});
  }

  let btn = {};
  async function press(ev) {
    ev = ev && typeof ev === 'object' ? ev : {};
    const src = String(ev.src || 'gatt').slice(0, 8), id8 = String(ev.id || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 8);
    let joined = false;
    try { joined = !!(core && core.joined()); } catch (e) {}
    if (!eff().on || !joined) { note('press-ignored', { src, on: eff().on, joined }); return 'ignored'; }
    const r = pressRule(Object.assign({}, btn, { recording: !!event, stoppedAt }), ev, Date.now(), T());
    btn = { last: r.st.last, lastN: r.st.lastN, markAt: r.st.markAt };
    note('press', { src, did: r.did });
    chainAdd('press', { src, id: id8, n: Number.isFinite(+ev.n) ? +ev.n : undefined, age: +ev.age || undefined, did: r.did });
    if (r.act === 'start') await trigger('button', '');
    else if (r.act === 'mark' && event) { (event.marks || (event.marks = [])).push({ t: Date.now(), src }); chainAdd('mark', { event: event.since, src }); }
    return r.did;
  }

  function peerStatus(from, cur, st) {
    if (!core || !risingEdge(cur, st)) return;
    if (!eff().on) return;
    // The wearer's stop holds: any seat can flap its rec notice, and a flap must not undo a stop at once.
    if (!event && stoppedAt && Date.now() - stoppedAt < T().BODYCAM_PEER_REC_GAP_MS) { note('peer-rec-held', { from: String(from || '').slice(0, 8), ms: Date.now() - stoppedAt }); return; }
    note('peer-rec', { from: String(from || '').slice(0, 8) });
    trigger('peer', from);
  }

  function state() {
    const s = eff();
    let joined = false;
    try { joined = !!(core && core.joined()); } catch (e) {}
    return {
      on: s.on, kind: s.kind, audioDays: s.audioDays, location: s.location, duty: !!s.duty, eventsExpire: !!s.eventsExpire, joined,
      recording: !!event, why: event ? event.why : '', since: event ? event.since : 0,
      segs: event ? event.segs | 0 : 0, bytes: event && event.rec ? (ring ? ring.bytes : 0) : 0,
      shift: !!shift, shiftSegs: shift ? shift.segs : 0, ring: !!(ring && !ring.dead), shiftAt, chain: chainI,
      video: live(videoClone), audio: live(audioClone),
    };
  }

  GifOS.bodycam = { settings, save, attach, detach, peerStatus, trigger, stop, state, files, purge, log: () => trace.slice(), risingEdge, expired, eventsExpired, isRecording, overQuota, effective, sanitize, STORE_LINE,
    canon, chainNext, chainCheck, sha256hex, CHAIN_ZERO: ZERO, bufDue, press, pressRule };
  if (typeof module === 'object' && module.exports) module.exports = GifOS.bodycam;
})(typeof window !== 'undefined' ? window : globalThis);
