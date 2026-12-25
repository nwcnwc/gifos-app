/*
 * meet-debuglog.js — the meeting's debug log, kept on this device.
 *
 * While debug logging is on, the meeting page copies its debug record (the
 * mesh trace, the debug rings and a periodic debugDump snapshot) into this
 * browser's own storage (IndexedDB), so it survives a reload, leaving the
 * meeting or closing the tab, and can be exported to a file afterwards.
 * Nothing here sends anything anywhere: the only way out is Export, which
 * the person presses.
 *
 * - The setting: off unless the person turned it on (remembered in
 *   localStorage as the word 'on' or 'off'), or the page's link carries
 *   DEBUG=on (that turns it on for that page only).
 * - Writes are batched: the recorder reads what the rings gained since the
 *   last batch every few seconds, never per event.
 * - The store is a ring with a size cap: when it is over the cap, the
 *   oldest batches go first.
 * - Every batch carries its session id, its time and the room id.
 * Layer: Core.
 */
(function (root) {
  const GifOS = root.GifOS = root.GifOS || {};

  const SETTING_KEY = 'gifos_debug_log';
  const STICKY_KEY = 'gifos_debug';          // the tab's memory of a DEBUG=on link
  const CAP = 50 * 1024 * 1024;               // bytes kept across all sessions
  // The embedded players record on other people's pages and nobody opens a settings screen there:
  // a smaller ring, and only the last few sessions.
  const EMBED_CAP = 8 * 1024 * 1024;
  const EMBED_SESSIONS = 5;
  const EMBED_EXPORT_SESSIONS = 2;            // a download holds this page's latest sessions, not the whole ring
  // A ring in this process's own memory (a Node seat, a page with no IndexedDB) is gone when the process ends, and
  // on a small board every MB of it is the seat's: 50 MB there was a debug seat growing ~1 MB a minute for an hour.
  const MEMORY_CAP = 4 * 1024 * 1024;
  // A Node seat with a folder of its own to write in keeps its ring there instead (NODELOG): segment files, 10 MB in all,
  // the oldest segment dropped first, and only a small write buffer in memory. A Node seat with no writable folder
  // falls back to the memory ring above.
  const DISK_CAP = 10 * 1024 * 1024;
  const DISK_SEGMENT = 1024 * 1024;            // one segment file; the ring drops whole segments
  const DISK_BUFFER = 256 * 1024;              // bytes waiting to be written, at most
  const DISK_LINE_OVERHEAD = 160;              // the record's own fields around its batch, so the running estimate counts what the disk holds
  const URL_ON = /(?:^|[#&?])debug=(?:on|1|true)/i;

  // ---- the setting ------------------------------------------------------------
  // Stored as a word in both directions: 'on' or 'off'. Nothing stored means
  // the default, which is off.
  function readSetting(ls) {
    try { const v = ls && ls.getItem(SETTING_KEY); return v === 'on' ? 'on' : (v === 'off' ? 'off' : ''); } catch (e) { return ''; }
  }
  function saveSetting(ls, on) {
    try { if (ls) ls.setItem(SETTING_KEY, on ? 'on' : 'off'); return true; } catch (e) { return false; }
  }
  function urlAsks(href) { return URL_ON.test(String(href || '')); }
  // Is debug on for this page? The link turns it on for the page (and the tab
  // remembers that across the page's own reloads); otherwise the saved choice.
  function wanted(o) {
    o = o || {};
    if (o.url) return true;
    if (o.sticky) return true;
    return o.saved === 'on';
  }
  // Read everything from a page's own location and storage.
  function pageWants(env) {
    env = env || root;
    let href = '';
    try { href = String(env.location.hash || '') + String(env.location.search || ''); } catch (e) {}
    const url = urlAsks(href);
    let ss = null, ls = null;
    try { ss = env.sessionStorage; } catch (e) {}
    try { ls = env.localStorage; } catch (e) {}
    try { if (url && ss) ss.setItem(STICKY_KEY, '1'); } catch (e) {}
    let sticky = false;
    try { sticky = !!ss && ss.getItem(STICKY_KEY) === '1'; } catch (e) {}
    const saved = readSetting(ls);
    return { on: wanted({ url: url, sticky: sticky, saved: saved }), url: url, sticky: sticky, saved: saved };
  }
  // Is debug on for this page load? Asked once (the page's own location and storage, as pageWants), then the same
  // answer for the whole page: the meeting and its screen read this one verdict (THINZERO4: one concept, one path).
  let pageOnMemo = null;
  function pageOn() {
    if (pageOnMemo === null) { try { pageOnMemo = !!pageWants().on; } catch (e) { pageOnMemo = false; } }
    return pageOnMemo;
  }
  // clog: the forensics line a debug page prints (the console, '[clog]' first); a page with debug off prints nothing.
  function clog() {
    if (!pageOn()) return;
    try { console.log.apply(console, ['[clog]'].concat(Array.from(arguments))); } catch (e) {}
  }
  // The person turned it off: off for the next page too, link memory included.
  function turnOff(env) {
    env = env || root;
    try { saveSetting(env.localStorage, false); } catch (e) {}
    try { env.sessionStorage.removeItem(STICKY_KEY); } catch (e) {}
  }

  // ---- size ---------------------------------------------------------------------
  const enc = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;
  function byteLen(s) {
    s = String(s);
    if (enc) return enc.encode(s).length;
    let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += c < 0x80 ? 1 : (c < 0x800 ? 2 : 3); }
    return n;
  }
  function fmtSize(b) {
    b = +b || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(1) + ' MB';
  }

  // ---- the ring ------------------------------------------------------------------
  // sizes: [[id, bytes], ...] oldest first. Returns the ids to drop, oldest
  // first, so the rest fits in cap. A single batch bigger than the cap is
  // dropped too: the cap is a promise about the disk.
  function dropPlan(sizes, cap) {
    let total = 0;
    for (const s of sizes) total += s[1];
    const out = [];
    for (let i = 0; i < sizes.length && total > cap; i++) { out.push(sizes[i][0]); total -= sizes[i][1]; }
    return { drop: out, total: total };
  }

  // A store over a backend with: put(rec) -> id, sizes() -> [[id, bytes]]
  // oldest first, del(ids), all() -> recs oldest first, clear(). The ring and
  // the cap live here, so every backend keeps the same promise.
  function makeStore(backend, opts) {
    opts = opts || {};
    let cap = opts.cap || backend.cap || CAP;
    let keep = opts.keepSessions || 0;          // 0 = no session limit, only the byte cap
    let surface = '';                           // who writes here: '' = the meeting, 'embed' = an embedded player
    const seen = new Set();
    let chain = Promise.resolve();
    const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
    // The ring is measured in full when the running estimate passes the cap,
    // and every 30th batch anyway (another tab of this site writes here too).
    let known = -1, since = 0;
    async function trim(added) {
      if (known >= 0 && known + added <= cap && ++since < 30) { known += added; return known; }
      // An embedded player's cap counts and drops only its own batches, never the meeting's.
      const sizes = surface ? (await backend.all()).filter((r) => r.surface === surface).map((r) => [r.id, r.bytes]) : await backend.sizes();
      const plan = dropPlan(sizes, cap);
      if (plan.drop.length) await backend.del(plan.drop);
      known = plan.total; since = 0;
      return plan.total;
    }
    // Keep the newest `keep` sessions: runs once when this page writes its first batch.
    async function keepNewest() {
      const by = new Map();
      for (const r of await backend.all()) { if ((r.surface || '') !== surface) continue; const s = by.get(r.sid) || { ids: [], top: 0 }; s.ids.push(r.id); s.top = Math.max(s.top, r.id); by.set(r.sid, s); }
      const order = Array.from(by.values()).sort((a, b) => a.top - b.top);
      const drop = [];
      for (const s of order.slice(0, Math.max(0, order.length - keep))) for (const id of s.ids) drop.push(id);
      if (drop.length) { await backend.del(drop); known = -1; }
    }
    return {
      get cap() { return cap; },
      // Tighten this store's ring (the embedded players do, before they record).
      limit: (o) => serial(async () => { o = o || {}; if (o.cap) cap = o.cap; if (o.keepSessions >= 0) keep = o.keepSessions | 0; if (o.surface != null) surface = String(o.surface); known = -1; seen.clear(); }),
      // Write out what a disk backend still holds in memory (the way out of a seat that is leaving).
      sync: () => serial(async () => { if (backend.sync) await backend.sync(); }),
      append: (rec) => serial(async () => {
        const data = typeof rec.data === 'string' ? rec.data : JSON.stringify(rec.data);
        const bytes = byteLen(data);
        const sid = String(rec.sid || '');
        await backend.put({ sid: sid, room: rec.room == null ? '' : String(rec.room), t: rec.t || Date.now(), bytes: bytes, data: data, surface: surface });
        if (keep && !seen.has(sid)) { seen.add(sid); await keepNewest(); }
        return trim(bytes + (backend.overhead || 0));
      }),
      bytes: () => serial(async () => { let n = 0; for (const s of await backend.sizes()) n += s[1]; return n; }),
      sessions: () => serial(async () => {
        const by = new Map();
        for (const r of await backend.all()) {
          const s = by.get(r.sid) || { sid: r.sid, room: r.room, first: r.t, last: r.t, batches: 0, bytes: 0 };
          s.first = Math.min(s.first, r.t); s.last = Math.max(s.last, r.t); s.batches++; s.bytes += r.bytes;
          if (r.room) s.room = r.room;
          by.set(r.sid, s);
        }
        return Array.from(by.values());
      }),
      // NDJSON text parts: one header line, then one line per batch, oldest first.
      // sel: { last: n, room: r } limits the file to the n most recent sessions (of room r when given).
      exportParts: (meta, sel) => serial(async () => {
        let recs = await backend.all();
        if (sel && sel.last > 0) {
          const by = new Map();
          for (const r of recs) { if (sel.room && r.room !== sel.room) continue; if (sel.surface != null && (r.surface || '') !== sel.surface) continue; by.set(r.sid, Math.max(by.get(r.sid) || 0, r.id || r.t)); }
          const want = new Set(Array.from(by.entries()).sort((a, b) => b[1] - a[1]).slice(0, sel.last).map((e) => e[0]));
          recs = recs.filter((r) => want.has(r.sid) && (sel.surface == null || (r.surface || '') === sel.surface));
        }
        const sessions = new Map();
        for (const r of recs) { const s = sessions.get(r.sid) || { sid: r.sid, room: r.room, first: r.t, last: r.t }; s.last = Math.max(s.last, r.t); sessions.set(r.sid, s); }
        const head = Object.assign({ gifosDebugLog: 1, exported: Date.now(), batches: recs.length, sessions: Array.from(sessions.values()) }, meta || {});
        const parts = [JSON.stringify(head) + '\n'];
        for (const r of recs) parts.push('{"sid":' + JSON.stringify(r.sid) + ',"room":' + JSON.stringify(r.room) + ',"t":' + (+r.t) + ',"batch":' + r.data + '}\n');
        return parts;
      }),
      clear: () => serial(() => { known = 0; since = 0; return backend.clear(); }),
    };
  }

  // In memory: the node units and a page with no IndexedDB.
  function memoryBackend() {
    let next = 1; const rows = new Map();
    return {
      cap: MEMORY_CAP,
      put: async (r) => { const id = next++; rows.set(id, Object.assign({ id: id }, r)); return id; },
      sizes: async () => Array.from(rows.values()).map((r) => [r.id, r.bytes]),
      del: async (ids) => { for (const id of ids) rows.delete(id); },
      all: async () => Array.from(rows.values()),
      clear: async () => { rows.clear(); },
    };
  }

  // A folder of segment files, for a Node seat. io is the host's door to ONE folder (the core itself holds no file system):
  //   list() -> [{ name, size }]   read(name) -> text   append(name, text)   remove(name)
  // A segment is seg-<first record id>.ndjson, one record per line: {"id":..,"sid":..,"room":..,"t":..,"bytes":..,"surface":..,"data":<batch>}.
  // The ring works in whole segments (sizes() lists segments, del() drops them), so the folder holds between
  // DISK_CAP - DISK_SEGMENT and DISK_CAP bytes. put() waits in a buffer of at most DISK_BUFFER bytes that is written when it
  // is full, DEBUG_LOG_FLUSH_MS (timings.json) after its first batch, before a read and on sync(). A line cut by a crash is skipped; a restart
  // opens the newest segment only to find the next id and goes on in a new segment. If the folder stops answering, the
  // backend turns into a memory ring of MEMORY_CAP (the seat's memory never grows past it).
  function diskBackend(io, o) {
    o = o || {};
    const segBytes = o.segment || DISK_SEGMENT, bufMax = o.buffer || DISK_BUFFER, flushMs = o.flushMs != null ? o.flushMs : ((GifOS.timings && GifOS.timings.DEBUG_LOG_FLUSH_MS) || 0);   // the longest a batch waits in memory (timings.json); 0 = write at once
    const setT = o.setTimeout || ((f, ms) => setTimeout(f, ms)), clrT = o.clearTimeout || ((h) => clearTimeout(h));
    const NAME = /^seg-(\d{10})\.ndjson$/;
    const nameOf = (first) => 'seg-' + String(first).padStart(10, '0') + '.ndjson';
    const META = /^\{"id":(\d+),"sid":("(?:[^"\\]|\\.)*"),"room":("(?:[^"\\]|\\.)*"),"t":(\d+),"bytes":(\d+),"surface":("(?:[^"\\]|\\.)*"),"data":/;
    let segs = null, next = 1, active = null, buf = [], bufBytes = 0, timer = null, opening = null, mem = null, dropped = 0;
    let chain = Promise.resolve();
    const io1 = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };   // the folder's own order
    function fall(e) {                        // the folder failed: from here on the ring lives in memory
      if (mem) return;
      mem = memoryBackend(); segs = []; active = null; buf = []; bufBytes = 0;
      if (timer != null) { clrT(timer); timer = null; }
      dropped++;
    }
    function parse(line) {
      const m = META.exec(line); if (!m || line.charCodeAt(line.length - 1) !== 125) return null;
      let data = line.slice(m[0].length, -1);
      try { JSON.parse(data); return { id: +m[1], sid: JSON.parse(m[2]), room: JSON.parse(m[3]), t: +m[4], bytes: +m[5], surface: JSON.parse(m[6]), data: data }; } catch (e) { return null; }
    }
    function open() {
      if (opening) return opening;
      return opening = (async () => {
        try {
          const found = [];
          for (const f of await io.list()) { const m = NAME.exec(f.name); if (m) found.push({ first: +m[1], name: f.name, bytes: f.size | 0 }); }
          found.sort((a, b) => a.first - b.first);
          segs = found;
          const last = found[found.length - 1];
          next = last ? last.first : 1;
          if (last && last.bytes) {
            const lines = String(await io.read(last.name)).split('\n');
            for (let i = lines.length - 1; i >= 0; i--) { const m = /^\{"id":(\d+),/.exec(lines[i]); if (m && parse(lines[i])) { next = +m[1] + 1; break; } }
          }
          active = null;                    // a restart writes in a segment of its own: the old tail may end in a cut line
        } catch (e) { fall(e); }
      })();
    }
    async function flushNow() {
      if (timer != null) { clrT(timer); timer = null; }
      if (!buf.length || !active) { buf = []; bufBytes = 0; return; }
      const text = buf.join(''), seg = active; buf = []; bufBytes = 0;
      try { await io.append(seg.name, text); } catch (e) { fall(e); }
    }
    const flush = () => io1(flushNow);
    // the memory ring after a failure: it keeps itself under MEMORY_CAP (the store's cap is the disk's)
    async function memPut(r) {
      const id = await mem.put(r);
      const plan = dropPlan(await mem.sizes(), MEMORY_CAP);
      if (plan.drop.length) await mem.del(plan.drop);
      return id;
    }
    return {
      cap: DISK_CAP,
      overhead: DISK_LINE_OVERHEAD,
      get degraded() { return !!mem; },
      get dropped() { return dropped; },
      put: async (r) => {
        await open();
        if (mem) return memPut(r);
        return io1(async () => {
          if (mem) return memPut(r);
          const id = next++;
          const line = '{"id":' + id + ',"sid":' + JSON.stringify(r.sid) + ',"room":' + JSON.stringify(r.room) + ',"t":' + (+r.t) + ',"bytes":' + (+r.bytes) + ',"surface":' + JSON.stringify(r.surface || '') + ',"data":' + r.data + '}\n';
          const n = byteLen(line);
          if (!active || (active.bytes > 0 && active.bytes + n > segBytes)) {
            await flushNow();
            if (mem) return memPut(r);
            active = { first: id, name: nameOf(id), bytes: 0 }; segs.push(active);
          }
          active.bytes += n; buf.push(line); bufBytes += n;
          if (bufBytes >= bufMax) await flushNow();
          else if (flushMs <= 0) await flushNow();
          else if (timer == null) timer = setT(() => { timer = null; flush(); }, flushMs);
          return id;
        });
      },
      sizes: async () => { await open(); if (mem) return mem.sizes(); return segs.map((s) => [s.first, s.bytes]); },
      del: async (ids) => {
        await open();
        if (mem) return mem.del(ids);
        return io1(async () => {
          const gone = new Set(ids);
          for (const s of segs.slice()) {
            if (!gone.has(s.first)) continue;
            if (s === active) { active = null; buf = []; bufBytes = 0; if (timer != null) { clrT(timer); timer = null; } }
            try { await io.remove(s.name); } catch (e) { fall(e); return; }
            segs.splice(segs.indexOf(s), 1);
          }
        });
      },
      all: async () => {
        await open();
        if (mem) return mem.all();
        return io1(async () => {
          await flushNow();
          if (mem) return mem.all();
          const out = [];
          for (const s of segs) {
            let text = '';
            try { text = String(await io.read(s.name)); } catch (e) { fall(e); return mem.all(); }
            for (const line of text.split('\n')) { if (!line) continue; const r = parse(line); if (r) out.push(r); }
          }
          return out;
        });
      },
      clear: async () => {
        await open();
        if (mem) return mem.clear();
        return io1(async () => {
          active = null; buf = []; bufBytes = 0; if (timer != null) { clrT(timer); timer = null; }
          for (const s of segs.splice(0)) { try { await io.remove(s.name); } catch (e) { fall(e); return; } }
        });
      },
      sync: async () => { await open(); if (!mem) await flush(); },
      // what is held in memory right now (the unit tests read it)
      held: () => bufBytes,
    };
  }

  // The backend for this environment: the browser's IndexedDB, else the folder a Node host handed over
  // (GifOS.debugDisk, see js/core/node.js), else this process's memory.
  function autoBackend(env) {
    env = env || root;
    try { if (env.indexedDB) return idbBackend(env.indexedDB); } catch (e) {}
    try { const io = env.GifOS && env.GifOS.debugDisk; if (io && typeof io.list === 'function') return diskBackend(io); } catch (e) {}
    return memoryBackend();
  }

  // IndexedDB: one database, one store of batches with an index on their size,
  // so the ring is measured from the index keys without reading any text, and
  // a batch is one request that can commit at once (the way out of a page).
  function idbBackend(idb, name) {
    idb = idb || root.indexedDB;
    name = name || 'gifos-debug-log';
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const rq = idb.open(name, 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        const os = db.objectStoreNames.contains('batch') ? rq.transaction.objectStore('batch') : db.createObjectStore('batch', { keyPath: 'id', autoIncrement: true });
        if (!os.indexNames.contains('bytes')) os.createIndex('bytes', 'bytes');
      };
      rq.onsuccess = () => { const db = rq.result; db.onversionchange = () => { try { db.close(); } catch (e) {} dbp = null; }; res(db); };
      rq.onerror = () => { dbp = null; rej(rq.error); };
      rq.onblocked = () => { dbp = null; rej(new Error('debug log store blocked')); };
    }));
    const tx = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction(['batch'], mode); const box = {};
      t.oncomplete = () => res(box.v); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort'));
      fn(t.objectStore('batch'), box);
      if (mode === 'readwrite' && typeof t.commit === 'function') { try { t.commit(); } catch (e) {} }
    }));
    return {
      put: (r) => tx('readwrite', (os, box) => { const rq = os.add(r); rq.onsuccess = () => { box.v = rq.result; }; }),
      sizes: () => tx('readonly', (os, box) => {
        const out = box.v = [];
        const rq = os.index('bytes').openKeyCursor();
        rq.onsuccess = () => { const c = rq.result; if (!c) return; out.push([c.primaryKey, c.key]); c.continue(); };
      }).then((v) => (v || []).sort((x, y) => x[0] - y[0])),
      del: (ids) => tx('readwrite', (os) => { for (const id of ids) os.delete(id); }),
      all: () => tx('readonly', (os, box) => { const rq = os.getAll(); rq.onsuccess = () => { box.v = rq.result; }; })
        .then((v) => (v || []).sort((x, y) => x.id - y.id)),
      clear: () => tx('readwrite', (os) => { os.clear(); }),
    };
  }

  // ---- the recorder ---------------------------------------------------------------
  // rings(): { name: array } of the page's live debug rings. Each batch takes
  // what each ring gained since the last batch (by the last item it wrote, so
  // a ring that shifts its oldest items still reads right). snapshot() is a
  // bigger picture (debugDump), taken every snapEvery ms and on the way out.
  function createRecorder(o) {
    const store = o.store, every = o.every || 5000, snapEvery = o.snapEvery || 30000;
    const now = o.now || (() => Date.now());
    const setT = o.setInterval || ((f, ms) => setInterval(f, ms)), clrT = o.clearInterval || ((h) => clearInterval(h));
    const sid = o.sid || (now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
    const lastOf = new Map();
    let timer = null, lastSnap = -Infinity, live = false, busy = null;   // the first batch carries a snapshot
    function gained(name, arr) {
      if (!Array.isArray(arr) || !arr.length) return [];
      const last = lastOf.get(name);
      const i = last === undefined ? -1 : arr.lastIndexOf(last);
      const out = i >= 0 ? arr.slice(i + 1) : arr.slice();
      if (out.length) lastOf.set(name, out[out.length - 1]);
      return out;
    }
    function collect(forceSnap) {
      const b = {}; let n = 0;
      let R = {}; try { R = (o.rings && o.rings()) || {}; } catch (e) {}
      for (const k of Object.keys(R)) { const g = gained(k, R[k]); if (g.length) { b[k] = g; n += g.length; } }
      const t = now();
      if (o.snapshot && (forceSnap || t - lastSnap >= snapEvery)) {
        lastSnap = t;
        try { b.snapshot = o.snapshot(); n++; } catch (e) { b.snapshot = { err: String(e).slice(0, 80) }; n++; }
      }
      return n ? b : null;
    }
    function flush(forceSnap) {
      if (!live) return Promise.resolve(null);
      const b = collect(!!forceSnap);
      if (!b) return Promise.resolve(null);
      let room = ''; try { room = o.room ? String(o.room() || '') : ''; } catch (e) {}
      busy = store.append({ sid: sid, room: room, t: now(), data: b }).catch(() => null);
      return busy;
    }
    return {
      sid: sid,
      start() { if (live) return; live = true; timer = setT(() => { flush(false); }, every); },
      stop() { live = false; if (timer != null) clrT(timer); timer = null; },
      live: () => live,
      flush: flush,
    };
  }

  // ---- caption lines (export v2) ---------------------------------------------------
  // The export answers "who wrote this caption line, how, and what came of it"
  // without the words. One record per caption line this page took, sent or
  // dropped, and one per change in a peer's caption state. Fields:
  //   by    the voice the line is for (6 characters of the id)
  //   w     the writer: the page whose engine heard it
  //   src   'mic' (the writer's own voice), 'ear' (a voice it heard first-hand), 'mix'
  //   eng   the writer's engine: 'browser' (Web Speech), 'whisper', 'local' (the
  //         phone's on-device model), 'native' (the Meet app's engine); '' unknown
  //         (a line from a page older than the export v2)
  //   inp   what that engine heard: 'mic' (the raw microphone: the system default,
  //         not the call's track), 'track' (the call's own echo-cancelled track),
  //         'mix' (the room-ear mix of call tracks), 'rx' (received audio)
  //   dev / cdev  this page's own lines only: the device the engine listened to
  //         ('default' for the raw microphone) and the call mic's device
  //   dm    1 the engine heard the call's mic device, 0 another device, null unknown
  //   lang, ld  the line's language, and 1 when the engine detected it
  //   res   what this page did: kept, sent, dup, floor, en, rate, gate (the page's
  //         own echo gate threw it away), mute
  // Never the line's text.
  const CAP_ENG = ['browser', 'whisper', 'local', 'native'];
  const CAP_INP = ['mic', 'track', 'mix', 'rx'];
  const CAP_SRC = ['mic', 'ear', 'mix'];
  const CAP_LINE_KEYS = ['t', 'k', 'by', 'w', 'src', 'eng', 'inp', 'dev', 'cdev', 'dm', 'lang', 'ld', 'tl', 'at', 'end', 'res', 'nt'];
  const CAP_PEER_KEYS = ['t', 'k', 'id', 'cap', 'ccst', 'lang', 'muted', 'trs'];
  const CAP_RING_MAX = 2000;
  const id6 = (v) => (v === undefined || v === null ? '' : String(v).slice(0, 6));
  const dev8 = (v) => (v === undefined || v === null ? '' : String(v).slice(0, 8));
  const oneOf = (v, list) => (list.indexOf(v) >= 0 ? v : '');
  function capLineRec(line, o) {
    line = line || {}; o = o || {};
    const dm = line.dm === 1 || line.dm === true ? 1 : (line.dm === 0 || line.dm === false ? 0 : null);
    return {
      t: typeof o.t === 'number' ? o.t : Date.now(), k: 'line',
      by: id6(line.byId), w: id6(line.w), src: oneOf(line.src, CAP_SRC),
      eng: oneOf(line.eng, CAP_ENG), inp: oneOf(line.inp, CAP_INP),
      dev: dev8(o.dev), cdev: dev8(o.cdev), dm: dm,
      lang: String(line.lang || '').slice(0, 8), ld: line.ld ? 1 : 0, tl: line.tl ? 1 : 0,
      at: Number(line.at) || 0, end: Number(line.end) || 0,
      res: String(o.res || '').slice(0, 8),
      nt: String(line.nt || '').slice(0, 5),
    };
  }
  function capPeerRec(id, st, o) {
    st = st || {}; o = o || {};
    return {
      t: typeof o.t === 'number' ? o.t : Date.now(), k: 'peer', id: id6(id),
      cap: st.cap === 1 ? 1 : 0, ccst: String(st.ccst || '').slice(0, 8), lang: String(st.lang || '').slice(0, 8),
      muted: st.muted ? 1 : 0, trs: st.trs ? 1 : 0,
    };
  }
  // A status worth a record: the first one from a peer, or one whose caption state moved.
  function capPeerMoved(prev, next) {
    if (!next) return false;
    if (!prev) return true;
    return (prev.cap === 1) !== (next.cap === 1) || String(prev.ccst || '') !== String(next.ccst || '')
      || String(prev.lang || '') !== String(next.lang || '') || !!prev.muted !== !!next.muted;
  }
  function capPush(ring, rec, max) {
    if (!Array.isArray(ring) || !rec) return ring;
    ring.push(rec);
    const cap = max || CAP_RING_MAX;
    if (ring.length > cap) ring.splice(0, ring.length - cap);
    return ring;
  }
  // Did the engine hear the call's own mic? The raw microphone is the system
  // default; it is the call's device when the default input's group is the
  // call track's group (or the call track itself is the default).
  function capDevMatch(eng, call, defGroup) {
    eng = eng || {}; call = call || {};
    if (eng.dev && eng.dev !== 'default') return call.dev ? (eng.dev === call.dev ? 1 : 0) : null;
    if (call.dev === 'default') return 1;
    if (!call.group || !defGroup) return null;
    return call.group === defGroup ? 1 : 0;
  }

  // ---- export -----------------------------------------------------------------------
  function fileName(t) {
    const d = new Date(t || Date.now()), p = (n) => String(n).padStart(2, '0');
    return 'gifos-debug-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.ndjson';
  }
  // A Blob of the whole log, gzip when the browser can (CompressionStream).
  async function exportBlob(store, meta) {
    let parts = await store.exportParts(meta);
    // A care device's debug export carries no names, rooms or words: js/care-audit.js sanitize replaces them by hashes.
    // It fails closed: when care is on and the scrub cannot run or throws, there is no file (the caller says it could not
    // export). The parts are scrubbed a group at a time (its hashes are the same in every group), so a large log never
    // has to be one string.
    const G = root.GifOS || {};
    let care = false;
    try { care = !!(G.care && G.care.on && G.care.on()); } catch (e) { care = true; }
    if (care) {
      if (!G.careAudit || typeof G.careAudit.sanitize !== 'function') throw new Error('care export: no scrub');
      const out = [];
      let group = [], n = 0;
      const flush = async () => {
        if (!group.length) return;
        const t = await G.careAudit.sanitize(group.join(''));
        group = []; n = 0;
        if (t) out.push(t.endsWith('\n') ? t : t + '\n');
      };
      for (const p of parts) { group.push(p); n += p.length; if (n >= 1048576) await flush(); }
      await flush();
      parts = out;
    }
    const plain = new Blob(parts, { type: 'application/x-ndjson' });
    if (typeof CompressionStream === 'function' && plain.stream) {
      try {
        const gz = await new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob();
        return { blob: new Blob([gz], { type: 'application/gzip' }), gzip: true };
      } catch (e) {}
    }
    return { blob: plain, gzip: false };
  }

  const api = {
    SETTING_KEY: SETTING_KEY, STICKY_KEY: STICKY_KEY, CAP: CAP, MEMORY_CAP: MEMORY_CAP, DISK_CAP: DISK_CAP, DISK_SEGMENT: DISK_SEGMENT, DISK_BUFFER: DISK_BUFFER, EMBED_CAP: EMBED_CAP, EMBED_SESSIONS: EMBED_SESSIONS, EMBED_EXPORT_SESSIONS: EMBED_EXPORT_SESSIONS,
    readSetting: readSetting, saveSetting: saveSetting, urlAsks: urlAsks, wanted: wanted, pageWants: pageWants, pageOn: pageOn, clog: clog, turnOff: turnOff,
    byteLen: byteLen, fmtSize: fmtSize, dropPlan: dropPlan,
    makeStore: makeStore, memoryBackend: memoryBackend, idbBackend: idbBackend, diskBackend: diskBackend, autoBackend: autoBackend,
    createRecorder: createRecorder, fileName: fileName, exportBlob: exportBlob,
    CAP_LINE_KEYS: CAP_LINE_KEYS, CAP_PEER_KEYS: CAP_PEER_KEYS, CAP_RING_MAX: CAP_RING_MAX,
    capLineRec: capLineRec, capPeerRec: capPeerRec, capPeerMoved: capPeerMoved, capPush: capPush, capDevMatch: capDevMatch,
  };
  GifOS.debugLog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
