/*
 * care-audit.js — the care audit log: what this device did, kept on this device, append-only, hash-chained and signed.
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Core (loaded with the subscription logic, js/core/files.json "apps").
 *
 * ON ONLY FOR CARE. js/gifos-care.js hands it each act while care is on (a care organization's site, or a device holding
 * a care pass); nothing else writes here, and off care it stays empty. It never goes to a GifOS server: the organization
 * exports it from the device (the staff line's Audit log) and checks it with its own key.
 *
 * WHAT IS WRITTEN. One entry per act: join and leave (the meeting's hash, never its name), recording start and stop, a
 * recording looked at, a save (recording, transcript, file, people list), a refusal, lock and unlock, a failed unlock,
 * the unlock set up, a license change, a revocation and a wipe. Each names the staff id and role, and when. No names of
 * people or rooms, no words of the meeting.
 *
 * THE CHAIN. entry = {n, at, kind, f, prev, h, key, sig}: h = SHA-256 hex of prev + "\n" + the canonical JSON of
 * {n, at, kind, f}; prev is the h before it (the first entry's prev is the log's base: 64 zeros, or the h of the last
 * entry dropped by retention). sig: the care pass key's Ed25519 signature over "gifos-care-audit-v1\0" + h, with key the
 * pass key (base64), when this device holds a care pass; a visitor's entries are chained but unsigned. Editing, dropping,
 * reordering or inserting an entry breaks the chain; a signed entry cannot be rewritten without the pass key.
 *
 * RETENTION. Entries older than KEEP_DAYS (90) leave the device; the base moves to the h of the newest one dropped, so
 * the chain still checks from there. The organization keeps its own copy for 6 years (its policy), from exports.
 *
 * THE EXPORT. {v, kind, device, exported, base, entries, pass, sig, key}: pass is this device's care pass as the
 * organization signed it ({passJson, sig}), so the export proves which key belongs to which staff member; sig signs the
 * whole export with the pass key. verify(export, orgKey) checks all of it; `node js/care-audit.js verify <file> [orgKey]`
 * is the same check on the organization's own machine (Node 20+, no network).
 *
 * THE DEBUG LOG. A care device's debug export (Settings) passes through sanitize(): every name, room and spoken or typed
 * text in it is replaced by a short hash, so a support request never carries people's names or rooms.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.careAudit) return;

  const LOG_KEY = 'gifos-care-audit';      // {v, base, entries}
  const DEVICE_KEY = 'gifos-care-device';  // a random id for this device (names no one)
  const KIND = 'gifos-care-audit';
  const SIG_TAG = 'gifos-care-audit-v1\x00';
  const EXPORT_TAG = 'gifos-care-audit-export-v1\x00';
  const ZERO = '0'.repeat(64);
  const KEEP_DAYS = 90;
  const KIND_LEN = 24;                     // an act's word (join, unlock-failed, ...): never a person's name
  const MAX_ENTRIES = 20000;               // a bound on this device's storage; the oldest leave first, as retention
  const subtle = () => root.crypto.subtle;
  const te = (s) => new TextEncoder().encode(s);
  const { hex, b64, unb64 } = GifOS.std || require('./core/lib/std.js');   // required where there is no page (the verify command)
  const store = () => { try { return root.localStorage; } catch (e) { return null; } };
  // canonical(v): JSON with object keys sorted, so the hash names the content, not its key order
  function canonical(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  async function sha(text) { return hex(await subtle().digest('SHA-256', te(text))); }
  const entryHash = (prev, e) => sha(prev + '\n' + canonical({ n: e.n, at: e.at, kind: e.kind, f: e.f }));
  async function edVerify(pubB64, sigB64, text) {
    try {
      if (GifOS.ed && GifOS.ed.verify) return !!(await GifOS.ed.verify(unb64(pubB64), unb64(sigB64), te(text)));
      const k = await subtle().importKey('raw', unb64(pubB64), { name: 'Ed25519' }, false, ['verify']);
      return await subtle().verify('Ed25519', k, unb64(sigB64), te(text));
    } catch (e) { return false; }
  }

  function readLog() {
    try { const o = JSON.parse(store().getItem(LOG_KEY) || 'null'); if (o && Array.isArray(o.entries) && typeof o.base === 'string') return o; } catch (e) {}
    return { v: 1, base: ZERO, entries: [] };
  }
  function writeLog(o) { try { store().setItem(LOG_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } }
  let unsaved = false;   // the last entry could not be kept (storage full): the chip says so until one is kept
  // inLock(fn): one tab or frame at a time reads and writes the log (Web Locks, when the browser has them)
  const inLock = (fn) => { try { const L = root.navigator && root.navigator.locks; if (L && L.request) return L.request(LOG_KEY, fn); } catch (e) {} return fn(); };
  function deviceId() {
    try {
      let id = store().getItem(DEVICE_KEY);
      if (!id) { id = hex(root.crypto.getRandomValues(new Uint8Array(12))); store().setItem(DEVICE_KEY, id); }
      return id;
    } catch (e) { return null; }
  }
  // Retention: entries older than KEEP_DAYS (or past MAX_ENTRIES) leave; the base becomes the h of the newest one gone.
  function trim(o, now) {
    const cut = now - KEEP_DAYS * 86400000;
    let drop = 0;
    while (drop < o.entries.length && (o.entries[drop].at < cut || o.entries.length - drop > MAX_ENTRIES)) drop++;
    if (drop) { o.base = o.entries[drop - 1].h; o.entries = o.entries.slice(drop); }
    return o;
  }
  // Clean fields: short strings, numbers, booleans and null only (an entry never carries a meeting's words).
  function clean(f) {
    const out = {};
    for (const k of Object.keys(f || {}).slice(0, 12)) {
      const v = f[k];
      if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
      else if (typeof v === 'string') out[k] = v.slice(0, 64);
    }
    return out;
  }
  let queue = Promise.resolve();
  // add(kind, fields) -> Promise of the entry written. Entries are written one at a time, in the order they were handed.
  function add(kind, fields) {
    const at = Date.now();
    const job = queue.then(() => inLock(async () => {
      const o = trim(readLog(), at);
      const last = o.entries.length ? o.entries[o.entries.length - 1] : null;
      const e = { n: last ? last.n + 1 : 1, at, kind: String(kind).slice(0, KIND_LEN), f: clean(fields), prev: last ? last.h : o.base };
      e.h = await entryHash(e.prev, e);
      try {
        const s = GifOS.rights && GifOS.rights.care ? await GifOS.rights.care.sign(e.h) : null;
        if (s) { e.key = s.key; e.sig = s.sig; }
      } catch (x) {}
      const now = trim(readLog(), at);   // another tab may have written meanwhile: chain onto what is there now
      const tail = now.entries.length ? now.entries[now.entries.length - 1] : null;
      if ((tail ? tail.h : now.base) !== e.prev) { e.n = tail ? tail.n + 1 : 1; e.prev = tail ? tail.h : now.base; e.h = await entryHash(e.prev, e); delete e.sig; delete e.key;
        try { const s = GifOS.rights && GifOS.rights.care ? await GifOS.rights.care.sign(e.h) : null; if (s) { e.key = s.key; e.sig = s.sig; } } catch (x) {} }
      now.entries.push(e);
      // storage full: the oldest entries leave (as retention, the base moves) until the new one fits
      let ok = writeLog(now);
      while (!ok && now.entries.length > 1) {
        const k = Math.max(1, Math.min(now.entries.length - 1, Math.floor(now.entries.length / 10)));
        now.base = now.entries[k - 1].h; now.entries = now.entries.slice(k);
        ok = writeLog(now);
      }
      unsaved = !ok;
      if (!ok) throw new Error('audit log cannot be saved');
      return e;
    }));
    queue = job.catch(() => null);
    return job;
  }
  function isUnsaved() { return unsaved; }
  function entries() { return readLog().entries.slice(); }

  // ---- export and verify ------------------------------------------------------------------------------------------------
  async function exportLog() {
    await queue;
    const o = readLog();
    const body = { v: 1, kind: KIND, device: deviceId(), exported: Date.now(), base: o.base, entries: o.entries };
    const M = GifOS.rights && GifOS.rights.care;
    try { const ps = M ? await M.exportPass() : null; if (ps) body.pass = ps; } catch (e) {}
    try {
      const s = M ? await M.signExport(await sha(canonical(body))) : null;
      if (s) { body.key = s.key; body.sig = s.sig; }
    } catch (e) {}
    return body;
  }
  // verify(x, orgKey?) -> {ok, n, signed, errors[]}: the chain from the base, each signed entry's signature, the export's
  // own signature, and (with orgKey, the organization's license key, base64) that the pass was signed by the organization
  // and names the key that signed the entries.
  async function verify(x, orgKey) {
    const errors = [];
    if (!x || x.kind !== KIND || x.v !== 1 || !Array.isArray(x.entries) || typeof x.base !== 'string') return { ok: false, n: 0, signed: 0, errors: ['not a care audit export'] };
    let prev = x.base, n = null, signed = 0;
    let passKey = null;
    if (x.pass && typeof x.pass.passJson === 'string') { try { passKey = JSON.parse(x.pass.passJson).buyerKey || null; } catch (e) {} }
    for (const e of x.entries) {
      if (!e || e.prev !== prev) { errors.push('entry ' + (e && e.n) + ': the chain is broken (an entry was removed, moved or inserted)'); prev = e && e.h; continue; }
      if (n !== null && e.n !== n + 1) errors.push('entry ' + e.n + ': numbered out of order');
      n = e.n;
      if ((await entryHash(e.prev, e)) !== e.h) errors.push('entry ' + e.n + ': its content was changed');
      if (e.sig) {
        if (!(await edVerify(e.key, e.sig, SIG_TAG + e.h))) errors.push('entry ' + e.n + ': its signature does not check');
        else signed++;
        if (passKey && e.key !== passKey) errors.push('entry ' + e.n + ': signed by a key other than the pass\'s');
      }
      prev = e.h;
    }
    if (x.sig) {
      const body = Object.assign({}, x); delete body.sig; delete body.key;
      if (!(await edVerify(x.key, x.sig, EXPORT_TAG + (await sha(canonical(body)))))) errors.push('the export\'s own signature does not check');
      if (passKey && x.key !== passKey) errors.push('the export is signed by a key other than the pass\'s');
    }
    if (orgKey) {
      if (!x.pass) errors.push('no care pass in the export to check against the organization key');
      else if (!(await edVerify(orgKey, x.pass.sig, 'gifos-pass4h-receipt\x00' + x.pass.passJson))) errors.push('the care pass was not signed by this organization key');
    }
    return { ok: errors.length === 0, n: x.entries.length, signed, errors };
  }
  // download() -> the export as a .json file (a care page's Audit log button).
  async function download() {
    const x = await exportLog();
    add('export', { what: 'audit-log' });
    const d = new Date(x.exported), p = (k) => String(k).padStart(2, '0');
    const name = 'gifos-care-audit-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    const a = root.document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(x, null, 1)], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} }, GifOS.timings.TRANSCRIPT_DL_REVOKE_MS);
    return x;
  }

  // ---- the debug log's sanitizer --------------------------------------------------------------------------------------------
  // sanitize(ndjson) -> the same lines with every name, room and text value replaced by '#' + 8 hex of its hash, and the
  // staff member's own name replaced wherever it appears. Lines that are not JSON are dropped (they could hold anything).
  const SECRET_KEYS = /^(name|names|nm|room|rooms|roomName|sid|by|who|label|title|text|line|words|msg|message|peerName|displayName|staffName|said|caption|chat)$/i;
  async function sanitize(text) {
    const memo = new Map();
    const tok = async (s) => { if (!memo.has(s)) memo.set(s, '#' + (await sha('gifos-care-debug\x00' + s)).slice(0, 8)); return memo.get(s); };
    let staffName = null; try { staffName = GifOS.care && GifOS.care.myName ? GifOS.care.myName() : null; } catch (e) {}
    const walk = async (v, k) => {
      if (typeof v === 'string') { if (k != null && SECRET_KEYS.test(String(k))) return tok(v); return staffName && v.indexOf(staffName) >= 0 ? v.split(staffName).join(await tok(staffName)) : v; }
      if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await walk(x, k)); return out; }
      if (v && typeof v === 'object') { const out = {}; for (const kk of Object.keys(v)) out[kk] = await walk(v[kk], kk); return out; }
      return v;
    };
    const lines = [];
    for (const l of String(text || '').split('\n')) {
      if (!l.trim()) continue;
      let o; try { o = JSON.parse(l); } catch (e) { continue; }
      lines.push(JSON.stringify(await walk(o, null)));
    }
    return lines.join('\n') + '\n';
  }

  // ---- alarms and remote recording (js/meet-camwatch.js, js/monitor.js) ----------------------------------------------
  // The kinds an alarm and a watcher write, with the fields each may carry: ids and kinds only, never a picture, a name
  // of a resident or a room's name (room: the meeting's hash, as join writes it). The camera device writes alarm,
  // alarm-up, alarm-ok, alarm-ring, alarm-ack (by: who acknowledged), alarm-end; the acker writes alarm-acked; a watcher whose
  // Record starts a camera's recording writes record-remote (the camera's own event file already names who asked).
  // The actor of every entry is the staff id and role GifOS.care adds (the device's own care pass).
  const ALARM_KINDS = {
    alarm: ['id', 'k'], 'alarm-up': ['id', 'k'], 'alarm-ok': ['id'], 'alarm-ring': ['id', 'tier', 'sent', 'round'], 'alarm-ack': ['id', 'by'],
    'alarm-end': ['id', 'why'], 'alarm-acked': ['id', 'camera'], 'record-remote': ['room', 'camera', 'on'],
  };
  // alarm(kind, fields) -> true when written to the log (care is on: GifOS.care.note adds the actor), false otherwise (off
  // care the caller keeps its own debug ring). Fields outside the kind's list are dropped.
  function alarm(kind, fields) {
    const keys = ALARM_KINDS[kind]; if (!keys) return false;
    const C = GifOS.care; if (!C || typeof C.on !== 'function' || !C.on() || typeof C.note !== 'function') return false;
    const f = {}; for (const k of keys) if (fields && fields[k] !== undefined) f[k] = fields[k];
    C.note(kind, f);
    return true;
  }
  GifOS.careAudit = { KIND, KEEP_DAYS, ALARM_KINDS, alarm, add, unsaved: isUnsaved, entries, exportLog, verify, download, sanitize, canonical };
  if (typeof module === 'object' && module && module.exports) module.exports = GifOS.careAudit;

  // ---- the organization's check, on its own machine ----------------------------------------------------------------------
  //   node js/care-audit.js verify <export.json> [organization license key, base64]
  if (typeof require === 'function' && typeof module === 'object' && require.main === module) {
    (async () => {
      const [cmd, file, orgKey] = process.argv.slice(2);
      if (cmd !== 'verify' || !file) { console.log('usage: node care-audit.js verify <export.json> [organization key base64]'); process.exit(2); }
      const x = JSON.parse(require('fs').readFileSync(file, 'utf8'));
      const r = await verify(x, orgKey || null);
      console.log(JSON.stringify({ ok: r.ok, entries: r.n, signed: r.signed, errors: r.errors }, null, 1));
      process.exit(r.ok ? 0 : 1);
    })().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
