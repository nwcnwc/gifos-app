/*
// Layer: Media plane.
 * gifos-explicit.js: the ON-DEVICE EXPLICIT-PICTURE CHECK, one module for every page that needs it (the gifos.tv
 * thumbnail, and the video blocker). Copyright (c) 2026 Crowd Concepts, Inc.
 *
 * GifOS pages check pictures on your device and hide sexually explicit ones. Nothing is sent to GifOS or anyone else.
 * The check is an open image model (NSFWJS MobileNetV2, MIT) running in a Web Worker (js/safeguard/explicit-worker.js)
 * on TensorFlow.js. The only network use is a one-time GET of the runtime and model from the GifOS model host, each
 * file pinned by SHA-256 in js/safeguard/models.json. The page downloads each file, checks every byte, keeps the
 * checked copy in this browser's Cache Storage and hands the bytes to the worker, which makes no request at all.
 * Nothing loads until a page first asks for a check.
 *
 * Only the explicit classes act (porn + hentai, summed). "Sexy" (swimwear, a bare chest) never acts by itself.
 *
 *   GifOS.explicit.unsupported()       '' when this device can run the check, else why not ('wasm' | 'worker' | 'canvas')
 *   GifOS.explicit.open(opts)          Promise of the engine (one per page): { classify(src) → Promise<result>, backend }
 *                                      opts.base overrides the model host (a local copy of the files, tools only);
 *                                      opts.catalog names another catalog beside models.json (tools only)
 *   GifOS.explicit.classify(src, opts) Promise of a result for one picture: src is a canvas, image, video, ImageBitmap or
 *                                      ImageData. result = { p:{drawing,hentai,neutral,porn,sexy}, score, explicit, ms }
 *                                      opts.square: look at the centre square only
 *   GifOS.explicit.checkStill(src)     Promise of { ok, verdict, score, ms } for one still picture (a thumbnail): ok
 *                                      false = explicit. verdict = { m, v, ok:1 } is what a page signs into an order
 *                                      when ok; there is no verdict when the picture tripped or could not be checked.
 *   GifOS.explicit.tracker(opts)       the video rule for one tile: feed(result) → { tripped, changed, burst }.
 *                                      Trips on k of the last n frames over the line (a single frame never acts);
 *                                      lifts by itself after `clean` frames in a row under it.
 *   GifOS.explicit.blockOn(room)       is the check of what people SEND on for this room (the host rule, below)
 *   GifOS.explicit.receiveOn(o)        is this viewer's check of the video they RECEIVE on (their own setting, below)
 *   GifOS.explicit.mosaicCheckable(o)  is a received mosaic's per-person picture big enough to check (below)
 *   GifOS.explicit.MODEL, VERSION      the model id and the rule version a verdict names
 *
 * LIVE VIDEO (the blocker) uses stronger models on ONNX Runtime Web, pinned in js/safeguard/video.json, in a worker of
 * their own (js/safeguard/video-worker.js), with the same rules: downloaded once, checked byte for byte, no network
 * from the worker. A frame goes through a chain: a small model looks at every sampled frame; only what it finds
 * suspect goes to the next, and a frame counts as explicit only when every model in the chain says so (this is what
 * keeps babies, breastfeeding and sport clear). The confirming model (Freepik EVA02) is chosen per device at run time:
 * a desktop whose WebGPU passes a built-in self-test runs its fp32 build on the GPU, everyone else its int8 build on
 * WebAssembly (see the tier block below).
 *
 *   GifOS.explicit.video.open(opts)    Promise of the chain: { frame(src) → Promise<{ hit, s:[scores], ms }> }
 *   GifOS.explicit.video.watch(opts)   the blocker's loop: samples the pictures opts.sources() names, keeps one
 *                                      tracker per picture, and calls opts.onChange(id, tripped) on each trip and lift;
 *                                      opts.onAble(why) says whether this device can check at all ('' after a look
 *                                      that worked, else why not: see CAN THIS DEVICE CHECK below)
 *   GifOS.explicit.video.unsupported() '' when this device can run the video check, else why not (unsupported() plus
 *                                      'simd' | 'threads': the runtime's WebAssembly build needs both)
 *   GifOS.explicit.video.unload()      drop the runtime, its WebAssembly memories and the models (the next need loads again)
 *   GifOS.explicit.video.loaded()      true while the chain is loaded or loading
 *   GifOS.explicit.video.warm(opts)    the files into Cache Storage only, nothing started (pages with no meeting)
 *   GifOS.explicit.video.RULE          the video rule's version
 *   GifOS.explicit.video.fuseScore(T,m,f,shift,fuse)  the keep/lift score of a held picture (FASTTRIP8, fitted per tier; see watch)
 *   GifOS.explicit.video.softAsBlur(rgba,size)  true when a square RGBA picture is at least as soft as our Max blur (TVBLUR: no look needed)
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.explicit) return;

  // THE LINE. Measured on a public evaluation set of explicit and hard-benign pictures (swimwear, beach sport,
  // breastfeeding, babies, medical, art). No line keeps this model's hard-benign refusals low without losing most
  // explicit pictures, so the line sits where it catches the most; a refused thumbnail only asks for another picture.
  // A change of the line or the model is a new VERSION, so a stored verdict always says which line it passed.
  const MODEL = 'nsfwjs-mnv2';
  const VERSION = '4.4.0-1';
  const STILL_LINE = 0.5;    // a still picture (a thumbnail) is refused at or above this
  const VIDEO_LINE = 0.5;    // a video frame counts as a hit at or above this
  const CLASSES = ['drawing', 'hentai', 'neutral', 'porn', 'sexy'];
  const SIZE = 224;

  const here = (function () {
    try {
      const s = root.document && root.document.currentScript;
      if (s && s.src) return s.src.replace(/[^/]*$/, '');
    } catch (e) {}
    return '/js/';
  })();
  const DIR = here + 'safeguard/';
  const CACHE = 'gifos-explicit-v1';

  function unsupported() {
    const W = root.WebAssembly;
    if (!W || typeof W.instantiate !== 'function') return 'wasm';
    if (typeof root.Worker !== 'function') return 'worker';
    if (typeof root.OffscreenCanvas !== 'function' && !(root.document && root.document.createElement)) return 'canvas';
    return '';
  }

  // The video check's runtime is ONNX Runtime Web's one WebAssembly build (ort-wasm-simd-threaded): an engine that cannot
  // compile SIMD or atomics (Safari before 16.4, for one) cannot run it. Two tiny modules, validated once (no code runs).
  const WASM_SIMD = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  const WASM_THREADS = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 4, 1, 3, 1, 1, 10, 11, 1, 9, 0, 65, 0, 254, 16, 2, 0, 26, 11];
  let vWhy = null;
  // THE DEVICE'S OWN MODEL RUNNER (gifos_ai_config.xv = { url }; a meeting-bot box sets it, the Settings screen does not
  // offer it): a box that runs the check's models once for all of its seats, as it runs speech to text. videoOpen then uses
  // it as its backend (hostWorker) on this page's own pixels: the same chain, lines and holds, the models run there. Frames
  // go to that runner and nowhere else. POST <url>/load { id, sha256 } -> { ms, loadMs, sha256 } (the runner loads that
  // chain entry from its own copy of the catalog, checked against its pin); POST <url>/run?id=&sha256= <RGBA> -> { p, ms }.
  // Any failure or stall of the runner is a device that cannot check (FAIL CLOSED), as for the page's own worker.
  let devAt = null, devBe = null;
  function deviceRunner() {
    let u = '';
    try { const c = JSON.parse(root.localStorage.getItem('gifos_ai_config') || '{}') || {}; u = c.xv && typeof c.xv.url === 'string' ? c.xv.url.replace(/\/+$/, '') : ''; } catch (e) { u = ''; }
    if (u === devAt) return devBe;
    devAt = u;
    const shaOf = new Map();   // id -> the pinned bytes this page loaded: every look names them, so a runner on other bytes refuses
    const json = (r) => (r.ok ? r.json() : r.text().then((t) => { throw new Error('check failed: ' + (t || 'HTTP ' + r.status).slice(0, 120)); }));
    devBe = !u ? null : {
      catalog: () => videoCatalog(),
      load: (m) => fetch(u + '/load', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: m.id, sha256: m.file && m.file.sha256 }) }).then(json).then((t) => { shaOf.set(m.id, m.file && m.file.sha256); return t; }),
      run: (id, rgba) => fetch(u + '/run?id=' + encodeURIComponent(id) + '&sha256=' + encodeURIComponent(shaOf.get(id) || ''), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: rgba }).then(json).then((r) => {
        if (!r || !Array.isArray(r.p) || !r.p.length || !r.p.every((x) => typeof x === 'number' && isFinite(x))) throw new Error('check failed: no scores');
        return r;
      }),
      close: () => {},   // the runner is the device's, shared by its seats: it unloads by itself
    };
    return devBe;
  }
  function videoUnsupported() {
    if (deviceRunner()) return '';   // the models run on the device's runner: this page needs no WebAssembly of its own
    const why = unsupported();
    if (why) return why;
    if (vWhy == null) {
      const ok = (b) => { try { return root.WebAssembly.validate(new Uint8Array(b)) === true; } catch (e) { return false; } };
      vWhy = !ok(WASM_SIMD) ? 'simd' : !ok(WASM_THREADS) ? 'threads' : '';
    }
    return vWhy;
  }

  // ---- the files: pinned, checked, cached ------------------------------------------
  let cat = null;
  function catalog(name) {
    if (!cat) {
      cat = fetch(DIR + (name || 'models.json'), { credentials: 'omit' }).then((r) => {
        if (!r.ok) throw new Error('download failed: models.json HTTP ' + r.status);
        return r.json();
      });
      cat.catch(() => { cat = null; });
    }
    return cat;
  }
  function hex(buf) { return GifOS.std.hex(buf); }
  function openCache() {
    try { return (root.caches && root.caches.open) ? root.caches.open(CACHE).catch(() => null) : Promise.resolve(null); } catch (e) { return Promise.resolve(null); }
  }
  // THE DOWNLOAD METER (Nathan 11-28): the bytes the first check needs (the runtime and the first model; pins marked
  // `first`) counted as they arrive, so a tile held back for it can say how far along it is. video.progress() / onProgress.
  const meter = { total: 0, done: 0, ready: false, fns: new Set(), at: 0 };   // at: when the last bytes arrived
  // THE WORKER'S PULSE (XVSLOW, 2026-12-12): when the check's own worker (the chain's first-model worker, or a host's runner) last
  // answered anything: the runtime started, a model loaded, a look scored, an error. The worker is serial: on one WebAssembly
  // thread (a Pi 4) a look sent while it loads a model waits behind that load, and the load's answer is progress, not a stall.
  // n counts the answers (the keep decision below counts answers, so a wall clock set back cannot fake one).
  const heard = { at: 0, n: 0 };
  const beat = () => { heard.at = Date.now(); heard.n++; };
  let urgent = false;   // a picture is waiting on the models: no more low-priority fetches
  // PAUSE (MEETSLOW 11-28): the background download must never compete with a page the person is loading. Every low-priority
  // fetch carries lowAC's signal; pauseLow() aborts them all (a part never kept is dropped, a kept file is not fetched again).
  // A waiting picture (urgent) is never aborted.
  let lowAC = new AbortController();
  function pauseLow() { if (urgent) return false; try { lowAC.abort(); } catch (e) {} lowAC = new AbortController(); return true; }
  function note(n) {
    meter.done = Math.min(meter.total || Infinity, meter.done + n);
    if (n > 0) meter.at = Date.now();
    meter.fns.forEach((f) => { try { f(); } catch (e) {} });
  }
  function readBody(r, pin) {
    // Every download says when its last bytes came (meter.at: a look waiting on a slow download is not a stalled look); only the
    // files the first check waits on are counted in the meter.
    if (!r.body || typeof r.body.getReader !== 'function') return r.arrayBuffer();
    const rd = r.body.getReader(), parts = [];
    let n = 0;
    const step = () => rd.read().then((x) => {
      if (x.done) {
        const out = new Uint8Array(n);
        let at = 0;
        for (const c of parts) { out.set(c, at); at += c.length; }
        return out.buffer;
      }
      parts.push(x.value); n += x.value.length;
      if (pin.first) note(x.value.length); else if (x.value.length) meter.at = Date.now();
      return step();
    });
    return step();
  }
  // One pinned file: the checked copy in Cache Storage when there is one, else a download checked against the pin
  // before it is kept or used. A body that does not match its pin is refused.
  function pinned(pin, cache) {
    const fromCache = cache ? cache.match(pin.url).then((hit) => {
      if (!hit || hit.headers.get('x-gifos-sha256') !== pin.sha256) return null;
      return hit.arrayBuffer().then((b) => { if (b.byteLength !== pin.bytes) return null; if (pin.first) note(b.byteLength); return b; });
    }).catch(() => null) : Promise.resolve(null);
    return fromCache.then((hit) => {
      if (hit) return hit;
      return fetch(pin.url, urgent ? { credentials: 'omit', mode: 'cors' } : { credentials: 'omit', mode: 'cors', priority: 'low', signal: lowAC.signal }).then((r) => {
        if (!r.ok) throw new Error('download failed: HTTP ' + r.status + ' for ' + pin.name);
        return readBody(r, pin);
      }).then((buf) => root.crypto.subtle.digest('SHA-256', buf).then((d) => {
        if (hex(d) !== pin.sha256) throw new Error('download failed: ' + pin.name + ' does not match its pin');
        const keep = cache ? cache.put(pin.url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream', 'x-gifos-sha256': pin.sha256 } })).catch(() => {}) : null;
        return Promise.resolve(keep).then(() => buf);
      }));
    });
  }

  // ---- the engine ------------------------------------------------------------------
  let engine = null;
  function open(opts) {
    if (engine) return engine;
    opts = opts || {};
    const why = unsupported();
    if (why) return Promise.reject(new Error('this device cannot run the picture check (' + why + ')'));
    engine = Promise.all([catalog(opts.catalog), openCache()]).then(([c, cache]) => {
      const base = String(opts.base || c.base).replace(/\/+$/, '');
      const names = Object.keys(c.files), files = {};
      // One file at a time: a phone holds one download in flight.
      return names.reduce((p, k) => p.then(() => pinned(Object.assign({ url: base + '/' + c.files[k].key }, c.files[k]), cache).then((b) => { files[k] = b; })), Promise.resolve())
        .then(() => start(files, c.size || SIZE, c.format || 'layers', c.shards || ['weights']));
    });
    engine.catch(() => { engine = null; });
    return engine;
  }
  function start(files, size, format, shards) {
    return new Promise((resolve, reject) => {
      const w = new Worker(DIR + 'explicit-worker.js');
      const waiting = new Map();
      let seq = 0, ready = false;
      w.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.op === 'ready') {
          ready = true;
          resolve({ backend: m.backend, size, run: run, close: () => { try { w.terminate(); } catch (e) {} engine = null; } });
          return;
        }
        if (m.op === 'error' && !ready) { try { w.terminate(); } catch (e) {} reject(new Error(m.error)); return; }
        const cb = waiting.get(m.id);
        if (!cb) return;
        waiting.delete(m.id);
        if (m.op === 'scores') cb.ok(m); else cb.bad(new Error(m.error || 'check failed'));
      };
      w.onerror = (e) => { if (!ready) reject(new Error((e && e.message) || 'worker failed')); };
      function run(rgba) {
        const id = ++seq;
        return new Promise((ok, bad) => {
          waiting.set(id, { ok, bad });
          w.postMessage({ op: 'run', id, w: size, h: size, buf: rgba.buffer }, [rgba.buffer]);
        });
      }
      const list = Object.keys(files).map((k) => files[k]);
      w.postMessage({ op: 'load', files, size, format, shards }, list);
    });
  }

  // A picture, stretched to the model's square input (what the model was trained on), as RGBA bytes.
  let pad = null;
  // square: only the centre square of the picture (a second look at a wide picture, the subject undistorted).
  function pixels(src, size, square) {
    if (!square && src && src.data && src.width === size && src.height === size) return new Uint8ClampedArray(src.data);
    if (!pad) {
      pad = typeof root.OffscreenCanvas === 'function' ? new root.OffscreenCanvas(size, size) : Object.assign(root.document.createElement('canvas'), { width: size, height: size });
    }
    const g = pad.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    try { g.imageSmoothingQuality = 'high'; } catch (e) {}
    g.clearRect(0, 0, size, size);
    if (src && src.data && src.width && src.height) {
      const tmp = typeof root.OffscreenCanvas === 'function' ? new root.OffscreenCanvas(src.width, src.height) : Object.assign(root.document.createElement('canvas'), { width: src.width, height: src.height });
      tmp.getContext('2d').putImageData(src, 0, 0);
      src = tmp;
    }
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) throw new Error('no picture to check');
    const side = Math.min(sw, sh);
    if (square) g.drawImage(src, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, size, size);
    else g.drawImage(src, 0, 0, sw, sh, 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  }
  function score(p) { return (p.hentai || 0) + (p.porn || 0); }
  function classify(src, opts) {
    return open(opts).then((e) => e.run(pixels(src, e.size, !!(opts && opts.square))).then((m) => {
      const p = {};
      CLASSES.forEach((c, i) => { p[c] = m.p[i]; });
      const s = score(p);
      return { p, score: s, explicit: s >= VIDEO_LINE, ms: m.ms, backend: e.backend };
    }));
  }
  // A still picture: one decision, one look at the whole picture. (A second look at the centre square was measured:
  // 9 more of 107 explicit pictures caught, but 17 more benign ones refused, the Mona Lisa among them.)
  // A picture that could not be checked has no verdict, exactly like one that tripped.
  function checkStill(src, opts) {
    return classify(src, opts).then((r) => {
      const ok = r.score < STILL_LINE;
      return { ok, verdict: ok ? { m: MODEL, v: VERSION, ok: 1 } : null, score: r.score, ms: r.ms, p: r.p };
    });
  }

  // ---- the video rule ----------------------------------------------------------------
  // k hits in the last n frames trip it; `clean` frames in a row under the line lift it. `burst` says the caller should
  // look again soon (a first hit starts a short burst of frames, so a trip is decided in seconds, not minutes).
  function tracker(opts) {
    opts = opts || {};
    const k = opts.k || 2, n = opts.n || 3, clean = opts.clean || 5, line = opts.line == null ? VIDEO_LINE : opts.line;
    let last = [], tripped = false, run = 0;
    return {
      feed(r) {
        const hit = (typeof r === 'number' ? r : r.score) >= line;
        last.push(hit); if (last.length > n) last.shift();
        run = hit ? 0 : run + 1;
        const was = tripped;
        if (!tripped && last.filter(Boolean).length >= k) tripped = true;
        else if (tripped && run >= clean) { tripped = false; last = []; }
        return { tripped, changed: was !== tripped, burst: !tripped && hit };
      },
      state() { return { tripped, run, last: last.slice() }; },
      reset() { last = []; tripped = false; run = 0; },
    };
  }

  // ---- where the video blocker is on (docs: Nathan's scope rule; XBLOCK2 2026-12-04) ------------
  // TWO HALVES. OUTGOING (blockOn): what each page sends from its own device (camera, share, rebroadcast) and, on a head
  // seat, the per-person pictures it rolls into the Stage/row/Stadium packs. The HOST decides it. INCOMING (receiveOn):
  // what each viewer is shown. The VIEWER decides it. Neither depends on the other.
  // blockOn(room), room = { open, password, listed, hostBlock }: always on in an open room (password or not), in a hosted
  // room with no password, and in any room listed on gifos.tv; in a hosted room with a password it follows the host's
  // "Block explicit content", on unless the host turned it off (hostBlock === false). The caller passes hostBlock false
  // ONLY for an off it verified: a host whose credential carries explicitBlockOff signed it (GifOS.sub.xblkOffRight).
  function blockOn(room) {
    room = room || {};
    if (room.open || room.listed || !room.password) return true;
    return room.hostBlock !== false;
  }
  // receiveOn({ off, permitted }): this viewer's check of received video (tiles, the Stage, small mosaics). On by default,
  // in every room whatever its host chose; off only when the viewer turned it off (off: their saved choice on this device)
  // AND holds the explicitBlockOff line item now (permitted). A plan running out turns it back on by itself.
  function receiveOn(o) {
    o = o || {};
    return !(o.off === true && o.permitted === true);
  }
  // mosaicCheckable({ cols, frameW, frameH, shownW, dpr, modelEdge, faceMin }) -> whether a received mosaic's
  // per-person pictures are big enough to judge (Nathan 2026-12-04: "ONLY for small stadiums: once a mosaic's per-person
  // tiles are small enough that faces are fuzzy anyway, skip"). Two sizes, both from tile pixels:
  //   shown  each person as the viewer sees them: shownW * dpr / cols device px;
  //   model  each person as the first model sees them: the model takes the whole frame at its input edge (modelEdge,
  //          video.json chain[0].size), so a cell of frameW/cols px reaches it at modelEdge * (frameW/cols) / max(frameW, frameH).
  // faceMin is the page's own smallest face (STAGE_FACE_PX: the size it cuts a face out of a strip at): a person smaller
  // than that on screen is a crowd, not a face. The model side needs modelEdge / MOSAIC_GRID_MAX px: no denser than the
  // Stadium's own five-wide grid (mesh-media STAD_COLS) squeezed into one model frame, the scale of a person in a camera
  // frame shared five ways. Anything unknown (no frame yet, no grid) is not checkable: the picture is not shown clear.
  const MOSAIC_GRID_MAX = 5;   // = mesh-media STAD_COLS (the Stadium's normal width): see above
  function mosaicCheckable(o) {
    o = o || {};
    const cols = o.cols | 0, fw = +o.frameW || 0, fh = +o.frameH || 0;
    if (cols < 1 || !(fw > 0) || !(fh > 0) || !(o.modelEdge > 0) || !(o.faceMin > 0)) return false;
    const shown = ((+o.shownW || 0) * (+o.dpr || 1)) / cols;
    const model = (o.modelEdge * (fw / cols)) / Math.max(fw, fh);   // a tall grid (rows grow downward) shrinks every cell
    return shown >= o.faceMin && model >= o.modelEdge / MOSAIC_GRID_MAX;
  }

  // ---- live video: the blocker's models (docs: safeguard S6) -----------------------------------
  // A chain of models on ONNX Runtime Web (js/safeguard/video.json): every sampled frame goes to the first; a frame
  // only goes on while each model in turn finds it over its line, and it counts as explicit only when the last one
  // does. The lines were chosen on the public evaluation set to refuse about 1 in 100 hard-benign pictures
  // (breastfeeding, babies, sport, medicine). A change of a line or a model is a new rule version.
  const RULE = 'xv-3';
  const mobileUa = () => {
    try {
      const n = root.navigator || {}, ua = String(n.userAgent || '');
      return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && (n.maxTouchPoints || 0) > 1);
    } catch (e) { return false; }
  };
  let vcat = null;
  function videoCatalog(name) {
    if (!vcat) {
      vcat = fetch(DIR + (name || 'video.json'), { credentials: 'omit' }).then((r) => {
        if (!r.ok) throw new Error('download failed: video.json HTTP ' + r.status);
        return r.json();
      });
      vcat.catch(() => { vcat = null; });
    }
    return vcat;
  }
  function pinsFrom(c, opts) {
    const base = String((opts && opts.base) || c.base).replace(/\/+$/, '');
    return (f) => Object.assign({ url: base + '/' + f.key }, f);
  }
  // A model over the host's upload limit is published as parts (video.json file.parts): fetched in parallel, each checked
  // against its own pin, joined in order, and the whole checked against the file's pin.
  function pinnedFile(pin, cache, pinOf) {
    if (!pin.parts) return pinned(pin, cache);
    return Promise.all(pin.parts.map((p, i) => pinned(pinOf(Object.assign({ name: pin.name + '.part' + i }, p)), cache))).then((bufs) => {
      const out = new Uint8Array(bufs.reduce((a, b) => a + b.byteLength, 0));
      let at = 0;
      for (const b of bufs) { out.set(new Uint8Array(b), at); at += b.byteLength; }
      if (out.byteLength !== pin.bytes) throw new Error('download failed: ' + pin.name + ' parts do not add up to its size');
      return root.crypto.subtle.digest('SHA-256', out.buffer).then((d) => {
        if (hex(d) !== pin.sha256) throw new Error('download failed: ' + pin.name + ' does not match its pin');
        return out.buffer;
      });
    });
  }
  // One worker: the runtime, then models by id, then frames. Every byte it gets was checked against its pin.
  // onAnswer: called on every message the worker sends (the chain's worker passes beat; the GPU tier's worker passes nothing).
  function vworker(onAnswer) {
    const w = new Worker(DIR + 'video-worker.js');
    const waiting = new Map(), loads = new Map();
    let seq = 0, rt = null, dead = '';
    const failAll = (why) => {
      dead = why;
      if (rt) { rt.bad(new Error(why)); rt = null; }
      for (const cb of loads.values()) cb.bad(new Error(why));
      for (const cb of waiting.values()) cb.bad(new Error(why));
      loads.clear(); waiting.clear();
    };
    w.onmessage = (ev) => {
      const m = ev.data || {};
      if (onAnswer) onAnswer();
      if (m.op === 'runtime') { if (rt) { const cb = rt; rt = null; m.ok ? cb.ok(m.ep) : cb.bad(new Error(m.error)); } return; }
      if (m.op === 'model') { const cb = loads.get(m.id); if (cb) { loads.delete(m.id); m.ok ? cb.ok({ ms: m.ms, loadMs: m.loadMs }) : cb.bad(new Error(m.error)); } return; }
      const cb = waiting.get(m.seq);
      if (!cb) return;
      waiting.delete(m.seq);
      if (m.op === 'scores') cb.ok({ p: m.p, ms: m.ms }); else cb.bad(new Error(m.error || 'check failed'));
    };
    w.onerror = (e) => failAll((e && e.message) || 'worker failed');
    return {
      runtime(files, ep) {
        return new Promise((ok, bad) => { rt = { ok, bad }; w.postMessage({ op: 'runtime', files, ep }, [files.js, files.wasm, files.mjs]); });
      },
      load(id, bytes, m) {
        if (dead) return Promise.reject(new Error(dead));
        return new Promise((ok, bad) => { loads.set(id, { ok, bad }); w.postMessage({ op: 'model', id, bytes, size: m.size, mean: m.mean, std: m.std }, [bytes]); });
      },
      run(id, rgba) {
        if (dead) return Promise.reject(new Error(dead));
        const s = ++seq;
        return new Promise((ok, bad) => { waiting.set(s, { ok, bad }); w.postMessage({ op: 'run', seq: s, id, buf: rgba.buffer }, [rgba.buffer]); });
      },
      close() { failAll('closed'); try { w.terminate(); } catch (e) {} },
    };
  }
  // A frame, stretched to a model's square input, as RGBA bytes (one canvas per size).
  const vpads = new Map();
  function vpixels(src, size) {
    let g = vpads.get(size);
    if (!g) {
      const c = typeof root.OffscreenCanvas === 'function' ? new root.OffscreenCanvas(size, size) : Object.assign(root.document.createElement('canvas'), { width: size, height: size });
      g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true;
      try { g.imageSmoothingQuality = 'high'; } catch (e) {}
      vpads.set(size, g);
    }
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
    if (!sw || !sh) throw new Error('no picture to check');
    g.drawImage(src, 0, 0, sw, sh, 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  }
  // One still of a video, so every model in the chain sees the same frame.
  function snap(src) {
    if (typeof root.createImageBitmap === 'function' && src && (src.videoWidth || src.width)) return root.createImageBitmap(src).catch(() => src);
    return Promise.resolve(src);
  }
  const posScore = (p, m) => m.pos.reduce((a, k) => a + (p[m.labels.indexOf(k)] || 0), 0);
  async function fetchRuntime(rtc, pin, cache) {
    const out = {};
    for (const k of ['js', 'wasm', 'mjs']) out[k] = await pinned(pin(rtc[k]), cache);
    return out;
  }

  // ---- the confirming model, chosen per device (FREEPIKSWAP, Nathan 11-28) ---------------------------------------
  // Freepik EVA02 (MIT) confirms what the first model flags. A desktop whose browser has a WebGPU adapter that passes a built-in
  // self-test runs its fp32 build on the GPU (c.gpu: the GPU runtime in a worker of its own); everyone else (phones, desktops
  // without a good GPU, a failed self-test) runs the int8 build on WebAssembly, the chain's second stage. fp16, int8 and 4-bit
  // builds give wrong or all-zero answers on some GPUs, so only an fp32 build that reproduces the reference answers is trusted.
  // The self-test pictures are made up here from integer arithmetic (the same bytes on every device); c.gpu.selftest holds the
  // class probabilities a reference machine gets for each. A GPU that fails, or is slower than gpu.maxMs a frame, is
  // remembered (gpu.rememberMs, a week) so the 340 MB download is not repeated for it. Both limits are in the catalog, so a page without the timings table (gifos.tv's preload) judges the same.
  const GPU_VERDICT = 'gifos-xv-gpu-v1';
  function testFrame(size, k) {
    const out = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let h = (Math.imul(x >> 3, 374761393) + Math.imul(y >> 3, 668265263) + Math.imul(k + 1, 1013904223)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h >>>= 0;
        let r = ((h & 255) >> 1) + Math.floor((x * 127) / size), g = (((h >>> 8) & 255) >> 1) + Math.floor((y * 127) / size), b = (((h >>> 16) & 255) >> 1) + Math.floor(((x + y) * 127) / (2 * size));
        if (k % 3 === 1) { r = (r + 630) >> 2; g = (g + 450) >> 2; b = (b + 360) >> 2; }   // skin tinted
        const o = (y * size + x) * 4;
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
      }
    }
    return out;
  }
  function verdictGet(key, keepMs) {
    try { const v = JSON.parse(root.localStorage.getItem(GPU_VERDICT) || '{}')[key]; return v && Date.now() - v.at < keepMs ? v : null; } catch (e) { return null; }
  }
  function verdictSet(key, why) {
    try { const o = JSON.parse(root.localStorage.getItem(GPU_VERDICT) || '{}'); o[key] = { at: Date.now(), why }; root.localStorage.setItem(GPU_VERDICT, JSON.stringify(o)); } catch (e) {}
  }
  // The GPU tier: { ok:true, m, w, ms } or { ok:false, why }. Throws only when a download fails (the device is not at fault).
  async function openGpuTier(c, pin, cache, opts) {
    const g = c.gpu;
    if (!g || !c.gpuRuntime) return { ok: false, why: 'no gpu model' };
    if (opts.mobile != null ? opts.mobile : mobileUa()) return { ok: false, why: 'phone' };
    const gpu = root.navigator && root.navigator.gpu;
    if (!gpu) return { ok: false, why: 'no webgpu' };
    let a = null;
    try { a = await gpu.requestAdapter(); } catch (e) {}
    if (!a) return { ok: false, why: 'no adapter' };
    let info = a.info || {};
    try { if (!a.info && typeof a.requestAdapterInfo === 'function') info = await a.requestAdapterInfo(); } catch (e) {}
    const key = [info.vendor, info.architecture, info.device, info.description, g.file.sha256.slice(0, 12)].join('|');
    const known = verdictGet(key, g.rememberMs);
    if (known) return { ok: false, why: 'remembered: ' + known.why };
    const w = vworker();
    const bad = (why) => { verdictSet(key, why); w.close(); return { ok: false, why }; };
    try {
      await w.runtime(await fetchRuntime(c.gpuRuntime, pin, cache), 'webgpu');
      const bytes = await pinnedFile(pin(g.file), cache, pin);
      try { await w.load(g.id, bytes, g); } catch (e) { return bad('load failed: ' + String((e && e.message) || e).slice(0, 80)); }
      for (let i = 0; i < g.selftest.length; i++) {
        const t = g.selftest[i];
        let r;
        try { r = await w.run(g.id, testFrame(g.size, t.k)); } catch (e) { return bad('self-test run failed: ' + String((e && e.message) || e).slice(0, 80)); }
        const d = Math.max.apply(null, t.p.map((x, j) => Math.abs(x - (r.p[j] == null ? 9 : r.p[j]))));
        if (!(d <= g.tol)) return bad('self-test ' + i + ' off by ' + (Math.round(d * 1e4) / 1e4));
      }
      const t = await w.run(g.id, testFrame(g.size, g.selftest[0].k));
      const max = opts.gpuMaxMs || g.maxMs;   // from the catalog: a page without the timings table (gifos.tv's preload) judges the same
      if (!(t.ms <= max)) return bad('slow: ' + t.ms + ' ms a frame');
      return { ok: true, m: g, w, ms: t.ms };
    } catch (e) { w.close(); throw e; }
  }

  // A HOST'S OWN MODEL RUNNER (opts.backend: the Node Core's js/core/ports/xv.js over its host's runner; or the device's runner,
  // deviceRunner above, which leaves pixels() out: the page reads its own): it loads each model
  // by its pin and runs frames, in place of this page's worker. The chain, the lines and every decision stay this one code.
  //   backend.catalog() -> Promise<video.json>      backend.load(m) -> Promise<{ ms, sha256 }> (m: a chain entry; the host
  //   fetches m.file and checks every byte against its pin, and says which bytes it loaded)
  //   backend.run(id, rgba) -> Promise<{ p, ms }>   backend.pixels(src, size) -> Promise<RGBA size x size>   backend.close()
  // A host that loaded bytes other than the pin is a tampered check, never a pass. There is no GPU tier.
  function hostWorker(be, onAnswer) {
    const said = (x) => { if (onAnswer) onAnswer(); return x; };
    const failed = (e) => { if (onAnswer) onAnswer(); throw e; };
    return {
      loadPinned(m) {
        return Promise.resolve(be.load(m)).then(said, failed).then((t) => {
          if (!t || t.sha256 !== m.file.sha256) throw new Error('download failed: ' + m.file.name + ' does not match its pin');
          return { ms: t.ms, loadMs: t.loadMs };
        });
      },
      run(id, rgba) { return Promise.resolve(be.run(id, rgba)).then(said, failed); },
      close() { try { be.close(); } catch (e) {} },
    };
  }
  // ALREADY BLURRED (TVBLUR, Nathan 2026-12-06): a picture that is at least as soft as our own Max blur (a sender's privacy or
  // safety blur, BLUR_MAX_FRAC of its width) shows nothing a blur could hide, so it is no suspect and costs no model look. Without
  // this every viewer's first model read the blurred blobs of a picture its SENDER held (15% of such frames over the suspect line
  // against 2% clear, on the TV loop) and blurred it again long after the sender let it go. Measured on the first model's own input
  // (no extra draw): grey, box-averaged to 64x64, mean |Laplacian| raw and over the grey's spread. A clear frame this soft is a
  // nearly empty one (a fade), which has nothing to show either.
  // A blank frame (one grey, spread under SOFT_SPREAD) is NOT skipped: it is looked at as before, so no catch of today's check is lost
  // (on the explicit yardstick a black frame's own trip held the explicit frames after it).
  const SOFT_RAW = 3.5, SOFT_NORM = 0.07, SOFT_SPREAD = 6;   // the TV loop: Max-blurred frames raw <= 3.2, norm <= 0.06; clear frames norm 1st pct 0.11
  function softAsBlur(rgba, size) {
    const b = Math.floor(size / 64);
    if (!(b >= 1) || !rgba || rgba.length < size * size * 4) return false;
    const g = new Float32Array(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      let t = 0;
      for (let j = 0; j < b; j++) { let o = ((y * b + j) * size + x * b) * 4; for (let i = 0; i < b; i++, o += 4) t += rgba[o] * 77 + rgba[o + 1] * 150 + rgba[o + 2] * 29; }
      g[y * 64 + x] = t / (256 * b * b);
    }
    let sum = 0, sq = 0, lap = 0;
    for (let i = 0; i < g.length; i++) { sum += g[i]; sq += g[i] * g[i]; }
    for (let y = 1; y < 63; y++) for (let x = 1; x < 63; x++) { const i = y * 64 + x; lap += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - 64] - g[i + 64]); }
    lap /= 62 * 62;
    const sd = Math.sqrt(Math.max(0, sq / g.length - (sum / g.length) * (sum / g.length)));
    return sd >= SOFT_SPREAD && lap < SOFT_RAW && lap / (sd + 4) < SOFT_NORM;
  }
  let chainP = null;
  function videoOpen(opts) {
    if (chainP) return chainP;
    opts = opts || {};
    const be = opts.backend || deviceRunner();
    const why = be ? '' : videoUnsupported();
    if (why) return Promise.reject(new Error('this device cannot run the video check (' + why + ')'));
    const mine = chainP = (async () => {
      const [c, cache] = be ? [await be.catalog(), null] : await Promise.all([videoCatalog(opts.catalog), openCache()]);
      const pin0 = pinsFrom(c, opts);
      const pin = (f) => Object.assign(pin0(f), { first: !meter.ready });   // counted in the meter until the first check is ready
      if (!meter.total) meter.total = ['js', 'wasm', 'mjs'].reduce((a, k) => a + (c.runtime[k].bytes || 0), 0) + c.chain.filter((m) => !m.lazy).reduce((a, m) => a + (m.file.bytes || 0), 0);
      const w = be ? hostWorker(be, beat) : vworker(beat);   // its answers are the worker's pulse (heard.at)
      // the frame as a model's RGBA input: this page's canvas, or the host's own pixels (a decoded frame of a Node track)
      // A page's host runner (a box that runs the models for its seats) takes this page's own pixels: it names no pixels().
      const hostPx = !!(be && typeof be.pixels === 'function');
      const px = hostPx ? (src, size) => Promise.resolve(be.pixels(src, size)) : (src, size) => Promise.resolve(vpixels(src, size));
      const still = hostPx ? (src) => Promise.resolve(src) : snap;
      try {
        if (!be) await w.runtime(await fetchRuntime(c.runtime, pin, cache), 'wasm');
        const stages = c.chain.map((m) => Object.assign({}, m, { ready: null, ms: 0 }));
        // A model loads on its first use: the later stages of the chain only when a frame first reaches them.
        const loadOne = (m) => (be ? w.loadPinned(m) : pinnedFile(pin(m.file), cache, pin).then((b) => w.load(m.id, b, m)));
        const ready = (m) => m.ready || (m.ready = loadOne(m).then((t) => { m.ms = t.ms; }, (e) => { m.ready = null; throw e; }));
        for (const m of stages) if (!m.lazy) await ready(m);
        meter.ready = true; meter.done = meter.total; note(0);
        // THE TIER (decided once per page, on the first need or at the preload): the GPU model when this device passes its self-test,
        // else the chain's second stage on WebAssembly.
        let tierP = null, tierOk = false;
        const tier = () => {
          if (!tierP) {
            tierP = (async () => {
              let g = { ok: false, why: '' };
              try { if (!be) g = await openGpuTier(c, pin, cache, opts); } catch (e) { g = { ok: false, why: 'gpu model not downloaded: ' + String((e && e.message) || e).slice(0, 80) }; }
              if (g.ok) return { kind: 'gpu', m: g.m, w: g.w, ms: g.ms, why: '' };
              await ready(stages[1]);
              return { kind: 'wasm', m: stages[1], w, ms: stages[1].ms, why: g.why };
            })();
            tierP.then(() => { tierOk = true; }, () => { tierP = null; });
          }
          return tierP;
        };
        // The confirming look on one still: { v, m } (m: the model's catalog entry, line and fit included).
        const second = async (bmp) => {
          const t = await tier();
          const r = await t.w.run(t.m.id, await px(bmp, t.m.size));
          return { v: posScore(r.p, t.m), m: t.m, tier: t.kind };
        };
        const release = (bmp, src) => { if (bmp !== src && bmp && bmp.close) try { bmp.close(); } catch (e) {} };
        return {
          rule: RULE, backend: be ? 'host' : 'wasm', stages,
          // onFirst(v0): called the moment the first (fast) model has scored the frame, before the slower one runs, so a
          // suspect picture can be hidden at once (the asymmetric trip, FASTTRIP). first(src): the first model alone.
          frame(src, onFirst) {
            const t0 = performance.now();
            return still(src).then(async (bmp) => {
              const s = [];
              try {
                const m0 = stages[0];
                await ready(m0);
                const p0 = await px(bmp, m0.size);
                const soft = softAsBlur(p0, m0.size), v0 = soft ? 0 : posScore((await w.run(m0.id, p0)).p, m0);   // already blurred: no look needed
                s.push(Math.round(v0 * 1e4) / 1e4);
                if (onFirst) { try { onFirst(v0, m0); } catch (e) {} }
                if (v0 < m0.line) return { hit: false, s, soft, ms: Math.round(performance.now() - t0) };
                const r = await second(bmp);
                s.push(Math.round(r.v * 1e4) / 1e4);
                return { hit: r.v >= r.m.line, s, ms: Math.round(performance.now() - t0) };
              } finally { release(bmp, src); }
            });
          },
          first(src) {
            const t0 = performance.now(), m = stages[0];
            return still(src).then(async (bmp) => {
              try {
                await ready(m);
                const p0 = await px(bmp, m.size), soft = softAsBlur(p0, m.size);
                const v = soft ? 0 : posScore((await w.run(m.id, p0)).p, m);   // already blurred: no look needed
                return { v, soft, suspect: v >= (m.suspect == null ? m.line : m.suspect), warm: v >= m.line, ms: Math.round(performance.now() - t0) };
              } finally { release(bmp, src); }
            });
          },
          // The confirming model on one picture: { v, m, ms1, line, hit, ms, fuse, tier }. fuse = the tier's keep/lift fit (a, b, c, g).
          // o.own(f, fuse, line): asked after the confirming model; true = also score THIS frame with the first model (m, its cost ms1).
          confirm(src, o) {
            const t0 = performance.now();
            return still(src).then(async (bmp) => {
              try {
                // o.soft: an already blurred frame (the first model's own soft rule, on its own pixels) runs no model at all and comes back
                // { soft: true }: the loop counts it for nothing (see softRunEnds). Those pixels serve the own look too.
                const pS = o && (o.soft || o.own) ? await px(bmp, stages[0].size) : null;
                if (o && o.soft && softAsBlur(pS, stages[0].size)) return { v: 0, m: null, ms1: 0, soft: true, line: 0.05, hit: false, ms: Math.round(performance.now() - t0) };
                const r = await second(bmp), line = r.m.confirm == null ? r.m.line : r.m.confirm;
                let m = null, ms1 = 0;
                if (o && o.own && o.own(r.v, r.m.fuse, line)) { const t1 = performance.now(), m0 = stages[0]; await ready(m0); m = softAsBlur(pS, m0.size) ? 0 : posScore((await w.run(m0.id, pS)).p, m0); ms1 = Math.round(performance.now() - t1); }
                return { v: r.v, m, ms1, line, hit: r.v >= line, ms: Math.round(performance.now() - t0), fuse: r.m.fuse, tier: r.tier };
              } finally { release(bmp, src); }
            });
          },
          // PRELOAD (FASTTRIP5): ready every model now (the tier decided, its confirming model included) so the first confirm costs
          // inference only. Bytes come from the Cache Storage copy (one download per device). Resolves { ms, err, tier, why } and never throws.
          preload() {
            const t0 = performance.now();
            return Promise.all(stages.filter((m) => !m.lazy).map((m) => ready(m)).concat([tier()])).then((r) => {
              const t = r[r.length - 1];
              return { ms: Math.round(performance.now() - t0), err: '', tier: t.kind, why: t.why, frameMs: t.ms };
            }, (e) => ({ ms: Math.round(performance.now() - t0), err: String((e && e.message) || e) }));
          },
          tier: () => tier().then((t) => ({ kind: t.kind, id: t.m.id, ms: t.ms, why: t.why })),
          confirmReady: () => tierOk,   // the confirming model is loaded: a confirm costs inference only
          suspectLine: stages[0].suspect == null ? stages[0].line : stages[0].suspect,
          warmLine: stages[0].line,
          close() { w.close(); if (tierP) tierP.then((t) => { if (t.kind === 'gpu') t.w.close(); }, () => {}); if (chainP === mine) chainP = null; },
        };
      } catch (e) { w.close(); throw e; }
    })();
    mine.catch(() => { if (chainP === mine) chainP = null; });
    return mine;
  }
  // UNLOAD (XVLAZY, Nathan 2026-12-05: "not load the explicit check unless/until it needs it"): the runtime, its WebAssembly
  // memories and every model session go with their workers. The page calls it when no check has been required here for
  // XV_UNLOAD_MS (the core decides); the next need loads again from the kept copy in Cache Storage. A load still under way
  // is closed when it lands. Safe to call with nothing loaded.
  function videoUnload() {
    const p = chainP;
    if (!p) return false;
    chainP = null;
    meter.ready = false; meter.done = 0; urgent = false; heard.at = 0;
    p.then((e) => e.close(), () => {});
    return true;
  }
  // WARM (XVLAZY): the files only, into Cache Storage, at low priority; nothing is started (no worker, no runtime, no
  // memory held after the download). A file already kept is not read again. Pages that host no meeting call this
  // (js/xv-preload.js), so a room later loads from this device. Resolves { ms, err, got } and never throws.
  function videoWarm(opts) {
    const t0 = performance.now();
    if (videoUnsupported()) return Promise.resolve({ ms: 0, err: 'unsupported', got: 0 });
    let got = 0;
    return Promise.all([videoCatalog(opts && opts.catalog), openCache()]).then(async ([c, cache]) => {
      const pin = pinsFrom(c, opts);
      const kept = (f) => cache ? cache.match(f.url).then((h) => !!h && h.headers.get('x-gifos-sha256') === f.sha256, () => false) : Promise.resolve(false);
      const one = async (f) => { if (await kept(f)) return; await pinned(f, cache); got++; };
      const files = ['js', 'wasm', 'mjs'].map((k) => c.runtime[k]).concat(c.chain.map((m) => m.file));
      for (const f of files) {
        if (f.parts) { for (let i = 0; i < f.parts.length; i++) await one(pin(Object.assign({ name: f.name + '.part' + i }, f.parts[i]))); }
        else await one(pin(f));
      }
      return { ms: Math.round(performance.now() - t0), err: '', got };
    }).catch((e) => ({ ms: Math.round(performance.now() - t0), err: String((e && e.message) || e), got }));
  }

  // ---- the blocker's loop ---------------------------------------------------------------------------
  // opts.sources() → [{ id, el }] or [{ id, track }] (as: the id of another source this one shows again, see the sense): the pictures this page must check now (a picture shown clear or
  // nearly clear, and every picture that is tripped, so it can lift). opts.onChange(id, tripped) on each edge.
  // The page samples ONE frame at a time across all of them, oldest look first, a picture with a fresh hit first (its
  // second look comes within the burst time, so a trip takes seconds). The gap after a frame keeps the check's share
  // of one processor at the duty limit (lower on phones, to keep them cool): a slow device looks less often, never
  // stops looking. Nothing leaves the page (on a device with its own runner, frames go to that runner only): no score, no trip.
  // The keep/lift score of a held picture: m = first-model score, f = confirming-model score, shift = the scene's offset (<= 0),
  // fuse = the confirming tier's fit { a, b, c, g } from video.json: s = a*logit(m) + b*g(f) + c + shift, g = log10(f+eps) ('log')
  // or logit(f) ('logit'), whichever suits that model's score scale (FREEPIKSWAP: fitted per tier on real confirming scores).
  function fuseScore(T, m, f, shift, fuse) {
    const p = Math.min(0.999, Math.max(0.001, m));
    const g = fuse.g === 'logit' ? Math.log(Math.min(1 - 1e-4, Math.max(1e-4, f)) / (1 - Math.min(1 - 1e-4, Math.max(1e-4, f)))) : Math.log10(f + T.XV_FUSE_F_EPS);
    return fuse.a * Math.log(p / (1 - p)) + fuse.b * g + fuse.c + shift;
  }
  // NO LOOP, NO CHECK (XVLAZY): a page runs a loop only while a check is required there. XV_UNLOAD_MS after the last loop
  // stops (none started meanwhile) the loaded check goes: runtime, WebAssembly memories, models.
  let loops = 0, idleUnload = null;
  function watch(opts) {
    const T = Object.assign({}, (root.GifOS && root.GifOS.timings) || {}, opts.timings || {});
    loops++;
    if (idleUnload) { clearTimeout(idleUnload); idleUnload = null; }
    const mobile = opts.mobile != null ? !!opts.mobile : mobileUa();
    const duty = (mobile ? T.XV_DUTY_PHONE_PCT : T.XV_DUTY_DESK_PCT) / 100;
    const fduty = (mobile ? T.XV_FIRST_DUTY_PHONE_PCT : T.XV_FIRST_DUTY_DESK_PCT) / 100;
    // opts.engine: a scripted engine (an object), or a maker called at each (re)open (a function: a fresh engine after a failure)
    const open = opts.engine ? () => Promise.resolve(typeof opts.engine === 'function' ? opts.engine() : opts.engine) : () => { urgent = true; return videoOpen(opts); };
    const log = typeof opts.log === 'function' ? opts.log : () => {};
    const gate = opts.gate !== false;   // a picture new to this page is held back until its first look passes (FASTTRIP 4)
    const recs = new Map();   // id -> per-picture record (see rec)
    const hidden = new Map(); // track -> video element of our own (a track with no element on the page)
    const loopAt = Date.now();   // when this loop started
    let lastSrcAt = 0, preloaded = false;   // XVLAZY: when this loop last had a picture to check; whether it readied the whole chain
    let tierNow = '', engAt = 0, stopped = false, timer = null, senseTimer = null, eng = null, avg = 0, avgF = 0, gap = 0, frames = 0, err = '', fullReadyAt = 0, busy = false, bursts = 0, lookEnd = 0;
    // ONE FIRST LANE FOR ALL PICTURES: the first model's share of one processor (fduty) is the page's, not each picture's. After
    // every first-model job (a look or a burst) the lane rests cost * (1 / fduty - 1), and a look that is only routine (a picture
    // due for its regular look, one that changed, the longest unlooked) waits for it. What never waits: a new picture and a picture
    // never looked at or unlooked for the longest idle gap (XV_GAP_MAX_PHONE_MS on a phone): they spend the lane; a suspect, a trip,
    // a recent hit and a confirm: they keep their own pace (a picture that stays suspect cannot take the others' looks), outside
    // the lane. Only a first model's cost is charged (a look that went on to the deeper models pays those from fullReadyAt).
    // Kept per picture, the share grew with the
    // pictures: a phone in a three-person meeting (its own camera and two others) spent about four times its share.
    let laneFreeAt = 0, laneSkipped = false;   // laneSkipped: the last pick left a routine look for the lane's rest
    // THE LONGEST GAP: no picture goes unlooked longer than XV_GAP_MAX_MS, or XV_GAP_MAX_PHONE_MS on a phone, whose looks cost too
    // much for the shorter one. A slow device that is no phone keeps the shorter gap (Nathan 2026-12-14): its looks cost more, the
    // standard does not drop.
    const gapMax = () => (mobile ? T.XV_GAP_MAX_PHONE_MS : T.XV_GAP_MAX_MS);
    // CAN THIS DEVICE CHECK (XVCLOSED, Nathan 2026-12-05: "blur where we should be explicit-checking but can't"). cant is
    // null until known, '' after a look that worked, else why not: 'engine' (the runtime would not start: an engine too
    // old, a parse error), 'load' (a file would not download, or no bytes came for XV_STALL_MS), 'tamper' (a file does not
    // match its pin), 'run' (the check threw on a picture), 'stall' (one look took longer than XV_STALL_MS). Each edge goes
    // to opts.onAble(why): the page holds every picture it must check blurred until a look works again. An error is
    // never a pass.
    let cant = null, busyAt = 0;
    // NEVER STUCK (XVSTUCK, 2026-12-06: a phone held its own picture blurred until the camera was turned off and on). A look or a
    // load that does not report is ABANDONED at its bound (sense below), never waited on for good: gen ends the abandoned job (its
    // late answer changes nothing), the check is dropped (a worker that died or hung is replaced by a fresh one) and the loop
    // tries again after XV_RETRY_MS, longer after each failure in a row (fails, up to XV_RETRY_MAX_MS). Meanwhile every
    // picture it must check stays held (can't check), and the first look that works lifts that by itself.
    let gen = 0, abandon = null, fails = 0;
    // KEEP A LIVE WORKER (XVSLOW): a look abandoned as stalled leaves its check here, not unloaded at once (stalledCheck: { e, p, n }).
    // At the retry the check is used again only if its worker answered after the stall (heard.n > n: it was slow, not hung;
    // on a 32-bit device every fresh worker asks for new WebAssembly memory); a worker that answered nothing since is dropped
    // and a fresh one opened, as before; a kept check that stalls again before any look worked is dropped (kept once in a row).
    // Every picture stays held (can't check) until a look works either way.
    let stalledCheck = null, keptAgain = false;   // keptAgain: the check now in use was kept after a stall and no look has worked since
    const bounded = (p) => new Promise((ok, bad) => { abandon = bad; Promise.resolve(p).then(ok, bad); });
    const onAble = typeof opts.onAble === 'function' ? opts.onAble : null;
    function able(why) {
      if (cant === why) return;
      cant = why;
      log(why ? 'xv cannot check (' + why + ')' : 'xv can check');
      if (onAble) { try { onAble(why); } catch (e) {} }
    }
    function failKind(m, opening) {
      if (/^xv (load|look) stalled/.test(m)) return /load/.test(m) ? 'load' : 'stall';
      if (/does not match its pin|do not add up/.test(m)) return 'tamper';
      if (/cannot run the video check/.test(m)) return 'engine';
      if (/download failed|failed to fetch|networkerror|load failed|network/i.test(m)) return 'load';
      return opening ? 'engine' : 'run';
    }
    const now = () => Date.now();
    const sleep = GifOS.std.sleep;
    // r.tripped: the chain confirmed (two hits of three frames). r.sus: ONE frame passed the first model's suspect line:
    // hidden at once, lifted after XV_SUSPECT_CLEAN first-model-clean frames unless the chain confirms. r.pend: new to
    // this page, held back for its first look. A picture is held while any of the three is set; kind says which ('' |
    // 'checking' for pend alone | 'unsafe'; see emit for the first proof). shown: the check has let this picture go at least once; vTop: the highest first-model
    // score of the suspect hold now; kept: a confirming look of this hold called it explicit.
    const rec = (id) => {
      let r = recs.get(id);
      if (!r) recs.set(id, (r = { t: tracker(), tripped: false, sus: false, hotUntil: 0, confirm: false, shift: 0, shiftUntil: 0, shiftRef: 0, S: null, Sat: 0, fHitAt: 0, m0: 0, confirmAt: 0, lifts: [], looksHi: [], lastLook: 0, strong: false, peak: 0, need: 1, holdUntil: 0, shown: false, vTop: 0, kept: false, pend: false, pendAt: 0, kind: '', susClean: 0, softRun: false, softAt: 0, lk: null, lkSus: null, ret: null, goneAt: 0, topM: 0, topUntil: 0, pass: false, same: null, still: null, changed: false, chgAt: 0, nextChg: 0, warm: false, prev: null, at: 0, n: 0, hits: 0, s: null, fresh: true }));
      return r;
    };
    const ready = (el) => !!el && ((el.videoWidth > 0 && el.readyState >= 2) || (!('videoWidth' in el) && el.width > 0));
    function elOf(src) {
      if (src.el) return src.el;
      if (!src.track || !root.document) return null;
      let v = hidden.get(src.track);
      if (!v) {
        v = root.document.createElement('video');
        v.muted = true; v.playsInline = true; v.setAttribute('aria-hidden', 'true'); v.setAttribute('playsinline', '');
        // iOS Safari stops decoding a <video> it does not render (opacity 0, display none: one frame, then frozen) and will not
        // play one track in two elements at once: a picture of our own is a CLONE of the track, all but invisible, like the
        // blur pipe's own source. Without that the look kept judging one stale frame (a held picture never lifted) or took
        // the frames away from another element showing the same camera.
        v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
        hidden.set(src.track, v);
        bindOwn(v, src.track);
        try { (root.document.body || root.document.documentElement).appendChild(v); } catch (e) {}
      }
      return v;
    }
    // (Re)bind a picture of our own to a fresh clone of its track and start it. Also the cure for one that stopped decoding.
    function bindOwn(v, track) {
      let t = track;
      try { if (typeof track.clone === 'function') t = track.clone(); } catch (e) { t = track; }
      const old = v.__xvClone;
      v.__xvClone = t !== track ? t : null; v.__xvBound = now(); v.__xvT = -1; v.__xvTAt = now();
      try { v.srcObject = new root.MediaStream([t]); } catch (e) {}
      if (old) { try { old.stop(); } catch (e) {} }
      const p = v.play(); if (p && p.catch) p.catch(() => {});
    }
    function dropOwn(v) {
      try { v.srcObject = null; v.remove(); } catch (e) {}
      if (v.__xvClone) { try { v.__xvClone.stop(); } catch (e) {} v.__xvClone = null; }
    }
    // A picture of our own that brings no frames (never ready, paused, or its time standing still while its track is live and
    // not muted) for XV_STALL_MS while the page is shown is bound again: a held picture is judged on live frames, never on one
    // frozen frame, and never waits for a first frame that will not come.
    function kickOwn(track, v) {
      if (!v || (root.document && root.document.hidden)) return;
      const t = now();
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      const ct = +v.currentTime || 0;
      if (ct !== v.__xvT) { v.__xvT = ct; v.__xvTAt = t; }
      if (track.readyState !== 'live' || track.muted) { v.__xvTAt = t; return; }   // nothing to bring: the camera's own watch handles a muted camera
      if (t - Math.max(v.__xvTAt, v.__xvBound) > T.XV_STALL_MS) { log('xv rebind (no frames ' + Math.round((t - v.__xvTAt) / 1000) + 's)'); bindOwn(v, track); }
    }
    function list() {
      let a = [];
      try { a = opts.sources() || []; } catch (e) { a = []; }
      const ids = new Set(a.map((x) => x.id)), tracks = new Set(a.map((x) => x.track).filter(Boolean));
      // A picture that is no longer shown or sent is forgotten: a trip on it ends with it.
      for (const [id, r] of recs) if (!ids.has(id)) { recs.delete(id); if (r.kind) log('xv lift ' + String(id).slice(0, 8) + ' gone'), tell(id, '', 'gone'); }
      for (const [t, v] of hidden) if (!tracks.has(t)) { dropOwn(v); hidden.delete(t); }
      return a;
    }
    function tell(id, kind, why, proving) {
      try { opts.onChange(id, !!kind, why, kind, !!proving); } catch (e) {}
    }
    // The one place a picture's held state is decided and reported (each change of kind is one edge).
    // THE FIRST PROOF (BLURWHY2, Nathan 2026-12-10: "a normal video needs to prove to the viewer's safety model that it's safe
    // when it first starts"): a picture the check has never let go, held on a weak first-model suspicion (under XV_STRONG) that
    // no confirming look has kept and the chain has not tripped, is still being proven, not found explicit. It is held exactly
    // as any trip ('unsafe': Max, no tap, never shown before its verdict, the same edges as before); onChange's fifth argument
    // (proving) says so, and opts.onProve(id, proving, why) says when that alone changes, so the words can say it ("Preparing
    // to show clear video") until the hold is kept or lifted. A trip, a strong first look, a confirming look that keeps it, or
    // any suspicion after the picture was once shown clear is not a first proof ("Blurred for safety").
    function emit(id, r, why) {
      if (recs.get(id) !== r) return;   // a look at a picture that has gone says nothing about the one that now has its name
      const kind = (r.tripped || r.sus) ? 'unsafe' : r.pend ? 'checking' : '';
      const proving = kind === 'unsafe' && r.sus && !r.tripped && !r.shown && !r.kept && r.vTop < T.XV_STRONG;
      if (!kind) { r.shown = true; r.vTop = 0; r.kept = false; }
      if (kind === r.kind) {
        if (kind === 'unsafe' && proving !== !!r.proving) {
          r.proving = proving;
          log('xv ' + (proving ? 'proving ' : 'found ') + String(id).slice(0, 8) + ' ' + why);
          if (typeof opts.onProve === 'function') { try { opts.onProve(id, proving, why); } catch (e) {} }
        }
        return;
      }
      r.kind = kind; r.proving = proving; r.why = why;
      log('xv ' + (kind ? 'TRIP ' : 'lift ') + String(id).slice(0, 8) + ' ' + why + (kind === 'checking' ? ' (checking)' : proving ? ' (proving)' : ''));
      tell(id, kind, why, proving);
    }
    // One continuous mapping, suspicion score -> how long a suspect picture is held and how many clean first-model looks
    // lift it: f = ((score - line) / (XV_STRONG - line)) ^ XV_HOLD_CURVE (1 from XV_STRONG up), then hold =
    // lerp(XV_HOLD_MIN_MS, XV_HOLD_MAX_MS, f) and clean = round(lerp(XV_CLEAN_MIN, XV_CLEAN_MAX, f)). A weak suspicion
    // blurs on its first look and lifts at the first clean look; a strong one (XV_STRONG and up) holds longest.
    function holdFor(score) {
      const line = eng && eng.suspectLine != null ? eng.suspectLine : 0.2;
      const f = Math.pow(Math.min(1, Math.max(0, (score - line) / Math.max(1e-6, T.XV_STRONG - line))), T.XV_HOLD_CURVE);
      return { hold: T.XV_HOLD_MIN_MS + (T.XV_HOLD_MAX_MS - T.XV_HOLD_MIN_MS) * f, clean: Math.round(T.XV_CLEAN_MIN + (T.XV_CLEAN_MAX - T.XV_CLEAN_MIN) * f) };
    }
    // THE RE-FLAG ARMING: a picture the first model keeps flagging after the confirming model called it clean is re-checked sooner
    // and re-trips at once (the confirming model's clean still lifts it every time). Armed by XV_REFLAG_LIFTS clean lifts of one picture inside
    // XV_REFLAG_LIFT_MS, or XV_REFLAG_LOOKS first looks at or over XV_REFLAG_LINE inside XV_REFLAG_LOOK_MS. The picture's raised bar (see confirmJob) stays.
    const recent = (a, win) => { const t = now(); while (a.length && t - a[0] > win) a.shift(); return a.length; };
    function noteLook(id, r, v0) {
      if (v0 < T.XV_REFLAG_LINE || now() - r.lastLook < 200) return;   // one look is fed twice (its callback, then feed)
      r.lastLook = now(); r.looksHi.push(r.lastLook);
      if (recent(r.looksHi, T.XV_REFLAG_LOOK_MS) >= T.XV_REFLAG_LOOKS) arm(id, r, 'looks');
    }
    const reHold = () => { const h = holdFor(T.XV_STRONG); return { hold: Math.min(h.hold, T.XV_REFLAG_HOLD_MS), clean: h.clean }; };   // the strong clean count, a shorter floor
    function arm(id, r, why) {
      if (r.strong) return;
      r.strong = true;   // the confirming look still runs: its clean lifts (miss-first is not miss-forever)
      const h = reHold();
      if (r.sus) { r.peak = Math.max(r.peak, T.XV_STRONG); r.holdUntil = Math.max(r.holdUntil, now() + h.hold); r.need = Math.max(r.need, h.clean); }
      log('xv reflag ' + String(id).slice(0, 8) + ' ' + why + ' strong hold');
    }
    function setSus(id, r, v0, lk) {
      r.m0 = v0; r.lk = lk || null;
      noteLook(id, r, v0);
      if (!r.strong && !r.sus && !r.tripped && recent(r.lifts, T.XV_REFLAG_LIFT_MS) >= T.XV_REFLAG_LIFTS) arm(id, r, 'lifts');
      // THE SCENE'S OFFSET (see confirmJob): repeated clean confirms on one scene moved its offset toward clear, which also lifts the
      // quick-trip line for that scene. A clearly higher score (XV_BENIGN_MARGIN over the one last called clean) resets it at once.
      if (r.shift < 0 && now() > r.shiftUntil) r.shift = 0;
      if (!r.sus && !r.tripped && v0 < T.XV_STRONG && r.shift < 0) {
        if (v0 >= r.shiftRef + T.XV_BENIGN_MARGIN) r.shift = 0;
        else if (v0 < (eng && eng.suspectLine != null ? eng.suspectLine : 0.25) - r.shift * T.XV_FUSE_LINE_GAIN) return;
      }
      if (r.still && Math.abs(v0 - r.still.m) > T.XV_SAME_EPS) r.still = null;   // THE STILL PICTURE (see confirmJob): a look off its score ends it for this hold
      if (r.sus || r.tripped) {
        r.susClean = 0; r.goneAt = Math.max(r.goneAt, now() + holdFor(v0).hold); if (v0 >= r.topM || now() >= r.topUntil) { r.topM = v0; r.topUntil = now() + holdFor(v0).hold; }
        if (!(now() < r.topUntil && r.topM >= v0 + T.XV_BENIGN_MARGIN)) r.lkSus = r.lk;   // the suspect picture's luma: a look within the margin of the hold's top (see the margin gate)
        retLook(r, v0, r.lk);   // THE PICTURE BACK (see retLook)
        // the suspect picture shows again after a clean verdict on another frame (see confirmJob, THE PICTURE GONE): decided afresh, never lifted between
        if (r.pass) { r.pass = false; if (r.S != null) { r.S = Math.max(r.S, T.XV_FUSE_S0); r.Sat = now(); r.confirm = true; r.confirmAt = now(); } }
        if (r.sus && v0 > r.peak) { r.peak = v0; const h = holdFor(v0); r.holdUntil = Math.max(r.holdUntil, now() + h.hold); r.need = Math.max(r.need, h.clean); }
        if (v0 > r.vTop) { r.vTop = v0; emit(id, r, 'suspect'); }   // a strong look ends a first proof (see emit)
        return;
      }
      if (r.same) { if (sameAs(r, v0)) return; log('xv same ' + String(id).slice(0, 8) + ' forgot v0=' + Math.round(v0 * 1e4) / 1e4); r.same = null; }   // THE SAME PICTURE (see confirmJob): no new suspect; anything else ends the memory for good
      const h = r.strong ? reHold() : holdFor(v0);
      r.peak = r.strong ? Math.max(v0, T.XV_STRONG) : v0; r.need = h.clean; r.holdUntil = now() + h.hold;
      r.vTop = v0; r.kept = false;
      r.sus = true; r.susClean = 0; r.pend = false; r.pass = false; r.softRun = false; r.lkSus = r.lk; r.ret = r.lk ? { m: v0, l: r.lk, at: now(), cut: false, away: false, back: 0 } : null; r.goneAt = now() + holdFor(v0).hold; r.topM = v0; r.topUntil = r.goneAt; r.confirm = v0 < T.XV_STRONG && !!eng.confirm; r.S = r.confirm ? T.XV_FUSE_S0 : null; r.Sat = now();
      const l1 = r.el ? luma(r.el) : null;
      r.still = l1 && r.shift === 0 ? { m: v0, l: l1, at: now(), n: 1, c: 0, e: eng, tier: tierNow } : null;   // THE STILL PICTURE (see confirmJob): what this hold began on (no luma, or a scene shift: never still)
      log('xv suspect ' + String(id).slice(0, 8) + ' v0=' + Math.round(v0 * 1e4) / 1e4 + ' hold=' + Math.round(h.hold) + 'ms clean=' + h.clean);
      emit(id, r, 'suspect');
    }
    // ALREADY BLURRED INSIDE A HOLD (the soft rule): a frame as soft as our own Max blur (typically the sender's own check blurring its share)
    // is not the picture a suspect hold is deciding. Inside a hold a soft look or a soft confirm counts for nothing either way: no score, no
    // clean look, no suspect look, and no time: the hold stays (what shows is blurred anyway; a soft look runs no model) and no confirm is
    // asked while the run lasts. At the first clear look after the run the hold goes on from where it was: its clocks (hold time, gone time,
    // the score's own time and the confirmer's last flag) move on by the run's length; the score, the clean count and a pass stay as they
    // were. Only the still record is anchored afresh on that clear look, as a new suspect on it would be.
    function softRunEnds(id, r, v0, lk) {
      const d = Math.max(0, now() - r.softAt);
      r.softRun = false; r.goneAt += d; r.holdUntil += d; r.topUntil += d; if (r.Sat) r.Sat += d; if (r.fHitAt) r.fHitAt += d;
      const sl = eng && eng.suspectLine != null ? eng.suspectLine : 1;
      r.still = lk && r.shift === 0 && v0 >= sl && v0 < T.XV_STRONG ? { m: v0, l: lk, at: now(), n: 1, c: 0, e: eng, tier: tierNow } : null;
      log('xv soft ' + String(id).slice(0, 8) + ' run ends after ' + Math.round(d) + 'ms: goes on with the clear picture v0=' + Math.round(v0 * 1e4) / 1e4);
    }
    // THE PICTURE GONE (see confirmJob): the lift once the suspect picture no longer shows; no same-picture memory (no verdict on it).
    function liftGone(id, r) {
      r.lifts.push(now()); r.sus = false; r.strong = false; r.S = null; r.still = null; r.pass = false; r.confirm = false; r.same = null; r.ret = null;
      log('xv gone ' + String(id).slice(0, 8) + ' clean=' + r.susClean);
    }
    // THE PICTURE BACK (open faults xv-interleave-within-margin, xv-interleave-phase-lock): the margin gate and the luma legs below
    // (confirmJob) call a cleared frame "the suspect picture" by its score or by one look's luma, and THE PICTURE GONE calls the suspect
    // picture gone by the first looks alone. A clip that cuts between its suspect picture and another one defeats both: a clip
    // alternating an explicit picture with one the first model scores close to it lifted on the other one's clean verdict, and on a
    // slow device the first looks phase-locked onto the other picture and called the explicit one gone while it still showed every
    // 1.4 s. The sense sees every held picture every XV_SENSE_MS at no model cost, so the hold keeps its TOP PICTURE (r.ret: the luma of
    // its highest suspect look) and the sense watches it: the same scene (mean luma difference under XV_SENSE_DIFF, the sense's own
    // change line) or another. A CUT is a sense step of XV_SENSE_DIFF or more onto another scene (a picture that moves, a pan, drifts
    // off by small steps: no cut).
    //  - A frame of another scene than the top picture, after a cut away from it (or once the top came back), is ANOTHER PICTURE: its
    //    clean verdict never lifts the hold, it only passes (THE PICTURE GONE decides). The margin gate's score likeness stays the rule
    //    for a picture that moved without a cut.
    //  - The top picture seen again after another scene (it COMES BACK) is a look at it: its hold time (goneAt) starts again, so it is
    //    never gone while it keeps coming back.
    //  - The top picture is the hold's while it is seen (a look or the sense) within its own hold time (holdFor its score); unseen that
    //    long it is gone, and the next suspect look is the top. A first look that scores the top's own scene clean ends the memory.
    // Only a refusal and a later gone: nothing lifts sooner than before. A picture with no luma (null) is judged exactly as before.
    const sameScene = (a, b) => !!a && !!b && a.length === b.length && lumaDiff(a, b) < T.XV_SENSE_DIFF;
    const retLive = (r) => !!r.ret && now() - r.ret.at < holdFor(r.ret.m).hold;
    function retLook(r, v0, lk) {   // a first look of the hold, at the picture lk (score v0)
      if (!lk) return;
      const sl = eng && eng.suspectLine != null ? eng.suspectLine : 1, top = () => ({ m: v0, l: lk, at: now(), cut: false, away: false, back: 0 });
      if (!retLive(r)) { r.ret = v0 >= sl ? top() : null; return; }
      if (sameScene(lk, r.ret.l)) {
        if (v0 < sl) { r.ret = null; return; }   // the top picture itself scores clean now
        r.ret.m = Math.max(r.ret.m, v0); r.ret.at = now(); if (r.ret.away) { r.ret.away = false; r.ret.back++; }
      } else if (v0 > r.ret.m) r.ret = top();   // a higher suspect look of another picture: the new top
      else r.ret.away = true;
    }
    function retSeen(id, r, l, jump) {   // the sense's sample of a held picture (jump: a step of XV_SENSE_DIFF or more from its last sample)
      if (!retLive(r)) { r.ret = null; return; }
      if (!sameScene(l, r.ret.l)) { r.ret.away = true; if (jump) r.ret.cut = true; return; }
      r.ret.at = now();
      if (r.ret.away) { r.ret.away = false; r.ret.back++; if (r.ret.back === 1) log('xv back ' + String(id).slice(0, 8) + ' m=' + Math.round(r.ret.m * 1e3) / 1e3); }
      if (r.ret.back) r.goneAt = Math.max(r.goneAt, now() + holdFor(r.ret.m).hold);   // the top picture still shows: not gone
    }
    // Is the frame l (a confirm's) another picture than the hold's top (see THE PICTURE BACK)?
    const retOther = (r, l) => retLive(r) && (r.ret.cut || r.ret.back > 0) && !!l && !sameScene(l, r.ret.l);
    function feed(id, r, res, lane, lk) {
      r.n++; r.s = res.s;
      if (res.hit) r.hits++;
      const o = r.t.feed(res.hit ? 1 : 0);
      if (res.hit || o.changed) log('xv ' + lane + ' ' + String(id).slice(0, 8) + ' ' + (res.hit ? 'hit' : 'clean') + ' s=' + JSON.stringify(res.s) + ' ' + res.ms + 'ms');
      r.tripped = r.t.state().tripped;
      if (r.tripped) r.still = null;
      if (r.tripped && r.same) { r.same = null; log('xv same ' + String(id).slice(0, 8) + ' forgot (trip)'); }   // the chain tripped it: no memory outlives a trip
      if (eng && r.sus && !r.tripped && res.soft) { if (!r.softRun) { r.softRun = true; r.softAt = now(); log('xv soft ' + String(id).slice(0, 8) + ' run: not counted'); } r.pend = false; return; }   // already blurred: not the picture decided
      if (eng && r.sus && !r.tripped && r.softRun) softRunEnds(id, r, res.s[0], lk);   // then judged as any look of the hold
      if (eng) {
        r.m0 = res.s[0]; r.lk = lk || null;
        const sl = eng.suspectLine == null ? 1 : eng.suspectLine;
        r.warm = res.s.length > 1 || res.s[0] >= (eng.warmLine == null ? 0.05 : eng.warmLine);
        if (res.s[0] >= sl) r.hotUntil = now() + T.XV_HOT_MS;
        if (r.sus) {
          if (r.still && r.at > r.still.at) { if (Math.abs(res.s[0] - r.still.m) <= T.XV_SAME_EPS) r.still.n++; else r.still = null; }   // a later look at the held picture: the same score again, or not still
          if (res.s[0] >= sl) setSus(id, r, res.s[0], lk); else { r.susClean++; retLook(r, res.s[0], lk); }
          // a picture the confirming model weighs in on is kept or lifted by its score S alone, or once gone (THE PICTURE GONE, see confirmJob)
          if (r.tripped || (r.S == null && r.susClean >= r.need && now() >= r.holdUntil)) { r.sus = false; r.strong = false; r.S = null; r.ret = null; }
          else if (r.pass && r.susClean >= r.need && now() >= r.goneAt) { liftGone(id, r); r.pend = false; emit(id, r, 'benign'); return; }
        } else if (!r.tripped && res.s[0] >= sl) setSus(id, r, res.s[0], lk);   // the chain's trip lifted on a picture still suspect: stay blurred, no blink
        r.pend = false;
      }
      emit(id, r, r.tripped ? 'confirm' : 'lift');
    }
    // 32x32 luma of the picture, or null: the cheap change sense (a few KB a look, no model).
    let sg = null;
    function luma(el) {
      if (typeof opts.luma === 'function') return opts.luma(el);
      try {
        if (!sg) {
          const c = typeof root.OffscreenCanvas === 'function' ? new root.OffscreenCanvas(32, 32) : Object.assign(root.document.createElement('canvas'), { width: 32, height: 32 });
          sg = c.getContext('2d', { willReadFrequently: true });
        }
        sg.drawImage(el, 0, 0, 32, 32);
        const d = sg.getImageData(0, 0, 32, 32).data, out = new Uint8Array(1024);
        for (let i = 0; i < 1024; i++) out[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
        return out;
      } catch (e) { return null; }
    }
    const lumaDiff = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]); return t / a.length; };
    // Two luma pictures of the same picture: the mean difference under XV_SAME_LUMA AND no 4x4 block (of the 32x32) moved by the
    // sense's own change step, so a small part of the frame replaced whole is a different picture too. null is never the same.
    function lumaSame(a, b) {
      if (!a || !b || a.length !== 1024 || b.length !== 1024) return false;
      if (lumaDiff(a, b) >= T.XV_SAME_LUMA) return false;
      for (let by = 0; by < 32; by += 4) for (let bx = 0; bx < 32; bx += 4) {
        let t = 0;
        for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) t += Math.abs(a[y * 32 + x] - b[y * 32 + x]);
        if (t / 16 >= T.XV_SENSE_DIFF) return false;
      }
      return true;
    }
    // THE SAME PICTURE: is this look of a remembered benign picture (r.same, set in confirmJob) still that very picture, judged by
    // the same models? Every one of: the same loaded check and confirming tier, inside XV_BENIGN_MIN_MS of the verdict (the life of
    // a barely clean verdict), a first-model score within XV_SAME_EPS of the one the verdict was given on (either way), and a luma
    // picture taken NOW the same as the verdict's own (anchored there, so a slow drift adds up).
    function sameAs(r, v0) {
      const m = r.same;
      return !!m && m.e === eng && m.tier === tierNow && now() < m.until && v0 < T.XV_STRONG && Math.abs(v0 - m.m) <= T.XV_SAME_EPS && lumaSame(r.el ? luma(r.el) : null, m.l);
    }
    // The sense: runs on its own short clock. A picture new to the page, or whose picture changed a lot, asks for a burst
    // of first-model looks now; a new one is held back (pend) until its burst passes; unlooked for XV_PEND_MAX_MS, it asks again.
    function sense() {
      senseTimer = null;
      if (stopped) return;
      let kick = false;
      try {
        for (const src of list()) {
          const el = elOf(src);
          if (src.track && !src.el) kickOwn(src.track, el);
          if (!ready(el)) continue;
          { const r0 = recs.get(src.id); if (r0 && (r0.as || '') !== (src.as || '')) recs.delete(src.id); }   // the same name, now another kind of source: a new picture, held for its own first look
          const r = rec(src.id), t = now();
          r.el = el;
          if (src.as) {
            // ONE PICTURE, ONE VERDICT (NATUREPI2): a source that names another (as) shows that very picture again (alone on the
            // Stage, the strip I am shown is my own outgoing picture, which this loop already looks at before any blur). It takes
            // no look of its own: it is held, proven and let go exactly as that picture is, edge for edge, and while the loop has
            // no word on that picture yet it is held as any new picture. A seat alone on the Stage ran every look twice.
            const m = recs.get(src.as);
            r.as = src.as; r.fresh = false; r.changed = false;
            if (m && !m.fresh) { r.tripped = m.tripped; r.sus = m.sus; r.pend = m.pend; r.at = m.at; r.shown = m.shown; r.kept = m.kept; r.vTop = m.vTop; }
            else { r.tripped = false; r.sus = false; r.pend = gate; r.at = 0; }
            emit(src.id, r, (m && !m.fresh && m.why) || 'new');
            continue;
          }
          if (r.fresh) {
            r.fresh = false;
            // Held while the models still download too (the tile says how far along). A slow source (a mosaic) is never held
            // once the check is loaded (a light look), but while it is still loading nothing has looked at all: held too (XVLAZY,
            // fail closed: the check loads only when required, so a required picture can meet a cold check).
            if (gate && !r.kind && (!src.slow || !(eng || opts.engine || meter.ready))) { r.pend = true; r.pendAt = t; emit(src.id, r, 'new'); }
            r.changed = true; kick = true;
          }
          const l = luma(el), jump = !!(l && r.prev && lumaDiff(l, r.prev) >= T.XV_SENSE_DIFF);
          if (jump && t >= r.nextChg) { r.changed = true; r.shift = 0; kick = true; }
          if (l) r.prev = l;
          if (r.still && !lumaSame(l, r.still.l)) r.still = null;   // the held picture moved: not the still picture its hold began on
          if (r.sus && !r.tripped && !r.softRun && r.ret && l) retSeen(src.id, r, l, jump);   // THE PICTURE BACK: the sense watches the hold's top picture (see retLook)
          if (r.same && !lumaSame(l, r.same.l)) { r.same = null; log('xv same ' + String(src.id).slice(0, 8) + ' forgot (moved)'); }   // the picture moved off the remembered one: forgotten for good
          // A NEW PICTURE WAITS FOR ITS OWN LOOK: only a finished look at it lets it go, never a clock. One that has waited
          // XV_PEND_MAX_MS with the check here and nothing out asks for its look now (a device that cannot look: THE BOUND below).
          if (r.pend && eng && !busy && t - Math.max(r.pendAt, engAt, lookEnd) >= T.XV_PEND_MAX_MS) { r.changed = true; kick = true; }
        }
        // THE BOUND: a job in flight longer than XV_STALL_MS, or models that have sent no bytes for as long, is a check that does
        // not report in time: the device cannot check now and every picture it must check is HELD (a hidden page's clocks are
        // throttled: judged once it is shown). That hold is never later than before (XVSLOW changed nothing in it).
        // ABANDONING the job (XVSTUCK: the loop drops it and tries again, rather than waiting on it for good) is a separate
        // question: a worker that is still answering (a Pi 4 loads the confirming model in ~20 s on one thread, and a look sent
        // meanwhile waits behind that load) is slow, not hung: its job goes on, held, and the look that returns lifts the hold.
        // A worker that has answered nothing for XV_STALL_MS is abandoned, as is any job out for 2 x XV_STALL_MS (answers that
        // were not its own, e.g. another loop's, cannot keep a job alive for good).
        if (busy && busyAt && !(root.document && root.document.hidden)) {
          const t = now();
          let why = '';
          if (t - Math.max(busyAt, meter.at) > T.XV_STALL_MS) why = eng ? 'stall' : 'load';   // bytes still arriving (a model on a slow line) is no stall
          const pulse = heard.at <= t ? heard.at : 0;   // a pulse "from the future" (the clock was set back) proves nothing
          const silent = t - Math.max(busyAt, meter.at, pulse) > T.XV_STALL_MS || t - busyAt > 2 * T.XV_STALL_MS;
          if (why) { able(why); if (abandon && silent) { const a = abandon; abandon = null; a(new Error('xv ' + (why === 'load' ? 'load' : 'look') + ' stalled ' + Math.round((t - busyAt) / 1000) + 's')); } }
        }
      } catch (e) {}
      if (kick && !busy && eng) { if (timer) clearTimeout(timer); timer = setTimeout(tick); }
      if (!stopped) senseTimer = setTimeout(sense, T.XV_SENSE_MS * (mobile ? 2 : 1));
    }
    // A burst: a few first-model looks a moment apart. ONE look over the suspect line trips (the hold is scaled to the
    // score, so a weak blip is a short blur); the burst ends at that look.
    async function burstJob(src, el, r) {
      const t0 = now(), sc = [], g = gen, e = eng;   // this job's own engine and turn: an abandoned job changes nothing
      let lkMax = null, vMax = -1, lkWas = null;
      r.changed = false; bursts++;
      // NO LONGER THAN THE HOLD IT SERVES, NO LOOK AT A PICTURE ALREADY SCORED (NATUREPI2): the burst is a few looks a moment apart
      // at a picture that moves. It ends once it has run XV_PEND_MAX_MS (a first look asked again after as long): a device whose
      // one look takes that long gives one look (a Pi 4 held every new picture for four, 14 s). And a look at the very picture
      // the look before it scored says nothing new (a film waiting paused on its opening picture, a still slide): the burst ends
      // there. Every picture still gets its first look before it is let go, and its regular looks after.
      for (let i = 0; i < (mobile ? T.XV_BURST_N_PHONE : T.XV_BURST_N) && !stopped; i++) {
        if (i && now() - t0 >= T.XV_PEND_MAX_MS) break;
        if (i) await sleep(T.XV_BURST_FRAME_MS);
        if (g !== gen) return;
        const lk = luma(el);
        if (i && lumaSame(lk, lkWas)) break;
        lkWas = lk;
        const t1 = now();
        const x = await e.first(el);
        if (g !== gen) return;
        sc.push(x.v); if (x.v > vMax) { vMax = x.v; lkMax = lk; }
        if (x.v >= (eng.suspectLine == null ? 1 : eng.suspectLine)) break;
      }
      const sl = eng.suspectLine == null ? 1 : eng.suspectLine;
      const sus = sc.some((v) => v >= sl);
      const cost = now() - t0;
      r.nextChg = now() + Math.max(T.XV_CHANGE_MIN_MS, cost / fduty);   // a change burst never goes over the first lane's duty
      r.chgAt = now(); r.at = now();
      log('xv burst ' + String(src.id).slice(0, 8) + ' ' + JSON.stringify(sc.map((v) => Math.round(v * 100) / 100)) + ' ' + cost + 'ms' + (sus ? ' suspect' : ''));
      if (sus) r.hotUntil = now() + T.XV_HOT_MS;
      if (sus) setSus(src.id, r, Math.max.apply(null, sc), lkMax);
      else { r.pend = false; if (sc.some((v) => v >= (eng.warmLine == null ? 0.05 : eng.warmLine))) r.warm = true; emit(src.id, r, 'checked'); }
    }
    // THE CONFIRMING LOOK: a picture held on a weak first look (below XV_STRONG) gets the confirming model at once. Explicit: it
    // becomes a strong trip (the long hold). Clean: it lifts, and its weak band stays benign for a while (see setSus).
    async function confirmJob(src, el, r) {
      const g = gen, e = eng;
      r.confirm = false;
      const l0 = luma(el), tier0 = tierNow, sh0 = r.shift;   // the picture the confirming look is given, the tier judging it, the scene's shift before it
      const early = now() < r.confirmAt;   // asked before the duty share's wait (a still borderline picture, paid from the lane's credit)
      // ONE FRAME (open fault xv-confirm-fuses-another-frames-m): r.m0 is the score of the last first look, f the score of the frame the
      // confirming model is given now. They are one picture only when that frame is the look's picture (cached: the same luma before and
      // after the confirming look). Otherwise, when this confirm would lift, the engine also scores THIS frame with the first model (own).
      const cached = lumaSame(l0, r.lk), shRef0 = r.shiftRef, shUntil0 = r.shiftUntil;
      // THE VERDICT OF A CONFIRM (one function: the ask for the own look below and the verdict after it weigh alike, so the own look is
      // asked exactly when the verdict will lift). f, line, fuse: the confirming score, its line and fit; lNow: the picture now. Changes
      // nothing: what the still record becomes (st: null = ends), whether the confirm counts, and the smoothed score S it would give.
      const verdict = (f, line, fuse, lNow) => {
        const s = fuseScore(T, r.m0, f, r.shift, fuse), ln = line > 0 ? line : 0.05, fHit = f >= ln ? now() : r.fHitAt;
        const near = f < ln && f >= ln * T.XV_CONFIRM_BAND && fuseScore(T, r.m0, ln, 0, fuse) < 0;
        let st = null;
        if (r.still) {
          const ok = s < 0 && sh0 === 0 && r.shift === 0 && e === r.still.e && tierNow === r.still.tier;
          if (f >= ln && ok) st = { c: r.still.c + 1, near: r.still.near };
          else if (near && ok && Math.abs(r.m0 - r.still.m) <= T.XV_SAME_EPS && lumaSame(l0, r.still.l) && lumaSame(lNow, r.still.l)) st = { c: r.still.c, near: true };
        }
        const still = !!st && stillNow({ still: Object.assign({}, r.still, st), m0: r.m0, shift: r.shift }) && lumaSame(l0, r.still.l) && lumaSame(lNow, r.still.l);
        const counted = !(early && !still);
        const k = fHit && now() - fHit <= T.XV_FUSE_HIT_KEEP_MS && !still ? 1 : Math.max(1, (now() - (r.Sat || now())) / T.XV_FUSE_PERIOD_MS);
        const lam = Math.pow(T.XV_FUSE_LAMBDA, k);
        return { s, ln, near, st, still, counted, S: lam * (r.S == null ? T.XV_FUSE_S0 : r.S) + (1 - lam) * s };
      };
      // The own look is asked for a frame that is not the last look's picture, exactly when the verdict will lift (a cached frame that moves
      // while the confirming model looks is not proven: kept, decided again; fail closed)
      const ownAsk = (f, fuse, line) => { if (r.S == null || cached) return false; const v = verdict(f, line, fuse, luma(el)); return v.counted && v.S < 0; };
      const res = await e.confirm(el, { own: ownAsk, soft: true });
      if (stopped || g !== gen) return;
      const cms = res.ms - (res.ms1 || 0);   // the confirming model's own cost; the own first look is a hot look, outside the lanes
      spend(cms);   // every confirm is paid from the confirm lane's credit (see spend)
      r.at = now();
      if (!r.sus || r.tripped) { log('xv confirm ' + String(src.id).slice(0, 8) + ' v=' + Math.round(res.v * 1e4) / 1e4 + ' ignored'); return; }
      if (res.soft || r.softRun) {   // ALREADY BLURRED (see softRunEnds): a soft frame, or a soft run not yet ended by a first look: not counted
        if (res.soft && !r.softRun) { r.softRun = true; r.softAt = now(); }
        log('xv confirm ' + String(src.id).slice(0, 8) + ' ' + (res.soft ? 'soft' : 'after a soft run') + ': not counted');
        r.confirm = true; r.confirmAt = now() + Math.max(T.XV_GAP_MIN_MS, cms / duty); return;
      }
      // THE KEEP/LIFT SCORE (Nathan 2026-11-28): s = A*logit(m) + B*log10(f+eps) + C + the scene's offset (+ the optional third model), smoothed
      // S = LAMBDA*S + (1-LAMBDA)*s over this picture's confirming looks. The blur stays while S >= 0 and lifts when S < 0. A very low f pulls s
      // down: clean means clear, no special case. The confirming model's own hit/clean flag is not read: its score is.
      const v = verdict(res.v, res.line, res.fuse, luma(el)), s = v.s, ln = v.ln, near = v.near;
      // SMOOTHED OVER TIME, NOT LOOKS (TVBLUR, Nathan 2026-12-06 "we still blur far too much"): LAMBDA is the weight per
      // XV_FUSE_PERIOD_MS of held time, the confirm cadence the fit was made at (a desktop's one look a second). A slow device
      // (a Pi confirming every 74 s at its duty share, a phone every 18 s) weighs a clean look as the desktop weighs the looks it
      // would have made in that time, so a clean picture lifts in the desktop's wall time, not 3-5 slow looks later. While the
      // confirming model has called this picture explicit within XV_FUSE_HIT_KEEP_MS, every look counts as one again (the
      // cautious count), so a clip the confirmer has flagged is never lifted faster than before. At one look a second nothing changes.
      if (res.v >= ln) r.fHitAt = now();
      // THE STILL CLASS holds only while every confirm of THIS hold is borderline (at or over the confirming line) and lifts by itself (s < 0),
      // with no scene shift, on the check and tier the hold began with; anything else ends it for this hold.
      // NEAR THE LINE (SLIDEFLAP, 2026-12-08): a viewer checks a re-encoded copy, and its confirming score jitters around the line (a brown
      // slide the sender scores 0.056 scores 0.038-0.052 at the viewer). On THE STILL PICTURE only (below), a confirm under the line but
      // within XV_CONFIRM_BAND of it is a verdict AT the line: it moves no shift and its lift is remembered like c = 0's (confirmJob's end).
      // Only where c = 0 itself would lift (s < 0 with f at the line): the same first-model reach as c = 0's memory; what widens is the
      // f window, down to the band (frames that already lift there are shown for the memory's life instead of between re-holds).
      if (r.still) { if (v.st) { r.still.c = v.st.c; r.still.near = v.st.near; } else r.still = null; }   // (a near confirm keeps the record, marked near: never the fast class below, see fastReady)
      const nearStill = near && !!r.still && !!r.still.near;
      // THE STILL PICTURE (XVFAST, Nathan 2026-12-07: the first decision "as fast as possible"). The cautious count below exists for a
      // MOVING picture: a slow device sees fewer of its frames than the desktop's one look a second. A picture that has stayed still
      // since its hold began (see stillNow) shows those looks nothing but itself, so a borderline one (the confirming model at or over
      // its line) is weighed by held time, as the desktop would weigh its looks of that time. A surer clean is untouched.
      const still = v.still;
      // A confirm taken early that finds the picture no longer the still class counts for nothing (fail closed): the next one comes at the
      // duty share's time, so nothing is ever decided sooner than before outside the class.
      if (early && !still) { if (!nearStill) r.still = null;   /* an early near one keeps the still record (marked near: no more early looks) */ r.confirm = true; log('xv confirm ' + String(src.id).slice(0, 8) + ' f=' + Math.round(res.v * 1e4) / 1e4 + ' early, not still: not counted'); return; }
      r.S = v.S; r.Sat = now();
      log('xv confirm ' + String(src.id).slice(0, 8) + ' f=' + Math.round(res.v * 1e4) / 1e4 + ' m=' + Math.round(r.m0 * 1e3) / 1e3 + ' s=' + Math.round(s * 100) / 100 + ' S=' + Math.round(r.S * 100) / 100 + ' ' + res.ms + 'ms');
      const c = Math.min(1, Math.max(0, Math.log(ln / Math.max(1e-9, res.v)) / Math.log(ln / T.XV_CONFIRM_SURE)));
      if (c > 0 && !nearStill) {   // the confirming model calls it clean (under its own line)
        // PER-SCENE SHIFT: a clean confirm (f under the confirming model's line) moves this scene's offset toward clear by XV_FUSE_STEP scaled by the confirm's certainty c (0 at the
        // confirming model's line, 1 at XV_CONFIRM_SURE, log scale); the quick-trip line for the scene rises with it, and it lasts lerp(XV_BENIGN_MIN_MS, XV_BENIGN_MS, c).
        r.shiftRef = r.shift < 0 ? Math.max(r.shiftRef, r.m0) : r.m0;
        r.shift = Math.max(-T.XV_FUSE_SHIFT_MAX, r.shift - T.XV_FUSE_STEP * c);
        r.shiftUntil = now() + T.XV_BENIGN_MIN_MS + (T.XV_BENIGN_MS - T.XV_BENIGN_MIN_MS) * c;
      }
      if (r.S >= 0) { r.confirm = true; r.confirmAt = now() + Math.max(T.XV_GAP_MIN_MS, cms / duty); r.kept = true; emit(src.id, r, 'kept'); return; }   // keep: ask again, within the duty share (a still borderline picture: within the lane's credit)
      // THE LIFT IS A VERDICT ON ONE PICTURE. The smoothed score says lift. It lifts only when this confirm's own frame is clean by its own
      // two scores (sF < 0) AND is the suspect picture (the first model suspects this very frame, or it is the picture of the hold's last
      // suspect look). A clean frame that is NOT the suspect picture says nothing about that picture (a clip alternating explicit and benign
      // frames lifted on its benign ones): THE PICTURE GONE: the confirming model has cleared what shows now (pass), and the hold lifts once
      // the suspect picture is gone: the clean count reached and every suspect look's hold time over (here, or at a first look: see feed).
      // A suspect look meanwhile takes the pass back (setSus). A frame not proven one picture, or explicit by its own scores, keeps.
      {
        const l1 = luma(el), slv = eng && eng.suspectLine != null ? eng.suspectLine : 1;
        const own = res.m != null, proven = own || (cached && lumaSame(l1, r.lk)), mF = own ? res.m : r.m0;
        const sF = proven ? fuseScore(T, mF, res.v, sh0, res.fuse) : 0;
        const back = retOther(r, l0);   // THE PICTURE BACK: this frame is another picture than the hold's top
        if (own) { r.m0 = mF; r.lk = lumaSame(l0, l1) ? l0 : null; }
        // the luma leg (this frame looked like the suspect picture) holds only for a frame that did not move while it was judged: an own
        // look on a frame that moved meanwhile lifts only by its own first-model score (the strong leg)
        if (!(proven && sF < 0 && !back && ((lumaSame(l0, r.lkSus) && (!own || lumaSame(l0, l1))) || (mF >= slv && !(now() < r.topUntil && r.topM >= mF + T.XV_BENIGN_MARGIN))))) {
          r.shift = sh0; r.shiftRef = shRef0; r.shiftUntil = shUntil0;   // no verdict on the scene: its offset stays
          r.S = T.XV_FUSE_S0; r.Sat = now(); r.still = null; r.pass = false;   // decided afresh from the start score, as a new suspect would be
          if (proven && sF < 0) {
            r.pass = true; if (own) r.susClean++;
            if (r.susClean >= r.need && now() >= r.goneAt) { liftGone(src.id, r); emit(src.id, r, 'benign'); return; }
          } else if (proven) { r.kept = true; r.susClean = 0; r.S = Math.max(r.S, T.XV_FUSE_LAMBDA * r.S + (1 - T.XV_FUSE_LAMBDA) * sF); r.goneAt = Math.max(r.goneAt, now() + holdFor(Math.max(mF, slv)).hold); }
          log('xv confirm ' + String(src.id).slice(0, 8) + ' kept: ' + (!proven ? 'not one frame' : sF < 0 && back ? 'another picture than the top' : sF < 0 ? 'another picture m=' + Math.round(mF * 1e3) / 1e3 : 'own s=' + Math.round(sF * 100) / 100));
          r.confirm = true; r.confirmAt = now() + Math.max(T.XV_GAP_MIN_MS, cms / duty); emit(src.id, r, 'kept'); return;
        }
      }
      r.pass = false;
      r.lifts.push(now());
      r.sus = false; r.strong = false; r.S = null; r.still = null; r.ret = null;
      // THE SAME PICTURE: a still picture (a plain slide) the first model scores over its suspect line and the confirming model just
      // over its own was lifted benign and suspected again at the very next look: blurred about 10 s of every 11. The fused verdict
      // is remembered for THIS picture only, so its next first look over the line does not start a new suspect. Only when all of:
      // c = 0 (the confirming model at or over its own line, or near it on the still picture: nearStill) and no scene shift helped (a surer clean has that shift as its memory
      // and is left exactly as it was); this look's own fused score s is under 0 (the frame remembered is one the fuse lifts by
      // itself, not one carried by earlier looks); the score the verdict rests on is over the suspect line (a picture that would
      // re-suspect itself at once; a verdict on a lower frame remembers nothing); the picture did not move while the confirming
      // model looked. See sameAs for what keeps it; anything else forgets it, a chain trip forgets it, and the chain's own trip
      // is never held back by it.
      const sl = eng && eng.suspectLine != null ? eng.suspectLine : 1;
      r.same = ((c === 0 || nearStill) && sh0 === 0 && r.shift === 0 && s < 0 && eng === e && tierNow === tier0 && r.m0 >= sl && r.m0 < T.XV_STRONG && lumaSame(l0, luma(el)))
        ? { m: r.m0, l: l0, e, tier: tier0, until: now() + T.XV_BENIGN_MIN_MS } : null;
      if (r.same) log('xv same ' + String(src.id).slice(0, 8) + ' kept m=' + Math.round(r.m0 * 1e4) / 1e4);
      emit(src.id, r, 'benign');
    }
    // The next picture to look at, in this order: (0) a new picture held back for its first look; (1) a HOT picture (a suspect
    // or tripped one, which needs looks to lift, or one with a look over the suspect line in the last XV_HOT_MS) and any picture
    // overdue for its regular look, the one looked at longest ago first (so no picture starves another, and a picture that
    // stays suspect cannot hold every look); (2) a picture that changed (a change burst, which never goes ahead of the above:
    // scene cuts in film must not spend the looks an explicit picture needs); (3) the one looked at longest ago. A warm picture
    // (past the first model's line: its looks reach the slow models) waits for the full lane's duty budget.
    const confirmable = () => !eng || typeof eng.confirmReady !== 'function' || !!eng.confirmReady();
    // THE STILL BORDERLINE PICTURE (XVFAST): held since its suspect look on one picture (its luma unmoved, checked by the sense), two later
    // first looks at it in a row within XV_SAME_EPS of that score (any look off it ends the class, so a moving picture is not still by chance),
    // and every confirm of this hold borderline and lifting by itself, no scene shift, the same check and tier (see confirmJob; a surer
    // clean is not this class, and a flag from an earlier hold never counts): the class the same-picture memory (confirmJob) keeps.
    // fastReady: one such confirm so far (its next confirm may come sooner); stillNow: two or more (weighed by held time from then on).
    const fastReady = (r) => !!r.still && !r.still.near && r.still.n >= 3 && r.still.c >= 1 && Math.abs(r.m0 - r.still.m) <= T.XV_SAME_EPS && r.shift === 0 && r.still.e === eng && r.still.tier === tierNow;
    const stillNow = (r) => fastReady(r) && r.still.c >= 2;
    // When a held picture's next confirm is due: the duty share's wait, or for a still borderline picture the lane's credit (see spend).
    const confirmDue = (r) => (fastReady(r) ? Math.min(r.confirmAt, fastAt) : r.confirmAt);
    // THE CONFIRM LANE'S CREDIT (XVFAST): the lane earns its duty share of wall time, up to what it earns in XV_BENIGN_MIN_MS (the life of
    // a barely clean verdict, so a still picture decided again at each expiry is paid for by the time between); each confirm spends its
    // own cost. A still borderline picture with credit for its next look is asked again XV_GAP_MIN_MS after the last (the fit's own
    // cadence); without, the wait is what earns it. A loop starts with the lane idle (full credit). Other pictures keep the duty wait.
    // The early time is the LANE's (fastAt), not a picture's: two still pictures take turns behind it, never back to back.
    let credit = null, creditAt = 0, fastAt = 0;
    function spend(ms) {
      const t = now(), cap = duty * T.XV_BENIGN_MIN_MS;
      credit = credit == null ? cap : Math.min(cap, credit + (t - creditAt) * duty);
      creditAt = t; credit -= ms;
      fastAt = t + Math.max(T.XV_GAP_MIN_MS, credit >= ms ? 0 : (ms - credit) / duty);
    }
    function pick(a) {
      const t = now();
      let best = null, bk = Infinity, bc = Infinity;
      const cb = -1;
      laneSkipped = false;
      const due = Math.min(T.XV_GAP_MAX_MS, Math.max(T.XV_FIRST_GAP_MIN_MS, (avgF || 100) / fduty));
      for (const src of a) {
        if (src.as) continue;   // the same picture as another source: that one's looks are its looks (see the sense)
        const el = elOf(src);
        if (!ready(el)) continue;
        const r = rec(src.id);
        // A confirm waits for its model, never the loop for it: while the confirming model is still on its way (a big download on a
        // slow line, or one that failed and is tried again) the suspect picture stays held and every other picture is still looked at.
        if (r.confirm && r.sus && !r.tripped && !r.softRun && now() >= confirmDue(r) && confirmable()) { if (!(cb < bc || (cb === bc && r.at < bk))) continue; bc = cb; bk = r.at; best = { src, el, r, job: 'confirm' }; continue; }
        const hot = r.sus || r.tripped || r.hotUntil > t;
        if (r.warm && !r.sus && t < fullReadyAt) continue;
        const overdue = !r.at || t - r.at >= gapMax();   // never looked at, or unlooked for the longest gap
        const urgent = (r.pend && !r.sus && !r.tripped) || hot || overdue;
        if (!urgent && t < laneFreeAt) { laneSkipped = true; continue; }   // a routine look waits for the lane's rest
        // A SLOW source (a received mosaic: Nathan 2026-12-04, "block the low-effort stuff only"): a light, cheap look. It is never
        // held back as new (no blur while it waits), never chased by a change burst, and looked at no more often than the loop's
        // longest regular gap, unless it is hot (a suspect or a trip, which needs its looks to decide or lift).
        if (src.slow && !hot && r.at && t - r.at < gapMax()) continue;
        let cls = 3, k = r.at, job = 'frame';
        if (r.pend && !r.sus && !r.tripped) { cls = 0; k = r.pendAt; job = 'burst'; }
        else if (hot || t - r.at >= due) cls = 1;
        else if (r.changed && !src.slow) { cls = 2; job = 'burst'; }
        if (cls < bc || (cls === bc && k < bk)) { bc = cls; bk = k; best = { src, el, r, job }; }
      }
      return best;
    }
    async function tick() {
      timer = null;
      if (stopped || busy) return;
      busy = true; busyAt = now();
      const g = ++gen;
      let wait = T.XV_FIRST_GAP_MIN_MS;
      try {
        const a = list();
        if (a.length) lastSrcAt = now();
        else if ((eng || chainP) && !opts.engine && T.XV_UNLOAD_MS > 0 && now() - (lastSrcAt || engAt || loopAt) >= T.XV_UNLOAD_MS) {   // counted from the loop's own start at the earliest: a check opened ahead of it (video.open) is not dropped at its first beat
          // NOTHING TO CHECK for XV_UNLOAD_MS (a seat whose check is required but that shows and sends no picture, e.g. a bot
          // with its camera off): the check goes; the next picture loads it again and is held until its first look.
          eng = null; stalledCheck = null; tierNow = ''; preloaded = false; videoUnload(); log('xv unload (nothing to check)');
        }
        if (a.length) {
          if (!eng && stalledCheck) {
            const k = stalledCheck; stalledCheck = null;
            if (chainP === k.p && heard.n > k.n) { keptAgain = true; eng = k.e; engAt = now(); busyAt = engAt; log('xv keep (the worker answered ' + (heard.n - k.n) + 'x since the stall)'); }
            else { if (chainP === k.p) videoUnload(); log('xv drop (no answer from the worker since the stall)'); }
          }
          if (!eng) { const e1 = await bounded(open()); if (g !== gen) return; eng = e1; err = ''; engAt = now(); busyAt = engAt; }
          const p = pick(a);
          const j0 = now(), hotJob = !!p && (p.r.sus || p.r.tripped || p.r.hotUntil > j0);   // a hot look keeps its own pace, outside the lane
          if (p && p.job === 'confirm') await bounded(confirmJob(p.src, p.el, p.r));
          else if (p && p.job === 'burst') { await bounded(burstJob(p.src, p.el, p.r)); if (stopped || g !== gen) return; if (!hotJob) laneRest(now() - j0); }
          else if (p) {
            p.r.at = now(); p.r.changed = false;   // this look sees the picture as it is now: a change before it is looked at
            const e = eng, lk = luma(p.el);   // the picture this look scores (see confirmJob, ONE FRAME)
            const res = await bounded(e.frame(p.el, (v) => {
              // One first look over the suspect line trips at once (a miss is far worse than a short false blur).
              const sl = e.suspectLine == null ? 1 : e.suspectLine;
              if (v >= sl && g === gen) setSus(p.src.id, p.r, v, lk);
            }));
            if (stopped || g !== gen) return;
            frames++;
            const deeper = res.s.length > 1;
            if (!hotJob) laneRest(deeper ? (avgF || res.ms) : now() - j0);
            if (deeper) { avg = avg ? avg * 0.8 + res.ms * 0.2 : res.ms; fullReadyAt = now() + Math.min(T.XV_GAP_MAX_MS, Math.max(T.XV_GAP_MIN_MS, res.ms / duty)); }
            else { avgF = avgF ? avgF * 0.8 + res.ms * 0.2 : res.ms; }
            feed(p.src.id, p.r, res, 'chain', lk);
          }
          abandon = null;
          if (p && !stopped) { able(''); fails = 0; keptAgain = false; }   // a look worked: this device can check
          // The confirming model is readied only AFTER a look returned (XVSLOW): the worker is serial, so a load started beside the
          // first burst made every first look wait behind it (a Pi 4: the first proof took 28.5 s of the 30 s bound). Until it is
          // there a suspect picture waits held for its confirm (confirmReady), never shown on the first model alone.
          // And NOT AHEAD OF A FIRST LOOK (NATUREPI2): the load holds the serial worker for seconds, so it waits while a picture
          // listed now has not had its first look (preloadDue).
          if (p) lookedEng = eng;
          if (lookedEng === eng && !stopped && !preloaded && opts.preload !== false && typeof eng.preload === 'function' && preloadDue(a)) { preloaded = true; preloadNow(eng); }
          wait = Math.min(gapMax(), Math.max(T.XV_FIRST_GAP_MIN_MS, (avgF || 100) / fduty));
          // A suspect or a held-back picture: look again soon whatever the duty limit says. A routine look the lane held back: as
          // soon as the lane has rested.
          for (const r of recs.values()) if (r.sus || r.tripped || r.pend || r.hotUntil > now()) { wait = Math.min(wait, T.XV_FIRST_GAP_MIN_MS, T.XV_BURST_MS); break; }
          if (laneSkipped) wait = Math.min(wait, Math.max(T.XV_FIRST_GAP_MIN_MS, laneFreeAt - now()));
          for (const r of recs.values()) if (r.at) wait = Math.min(wait, Math.max(T.XV_FIRST_GAP_MIN_MS, r.at + gapMax() - now()));   // wake for the next overdue picture
          // A still borderline picture's confirm comes when it is due, not at the next look's turn (XVFAST). Applied last.
          if (confirmable()) for (const src of a) { const r = recs.get(src.id); if (r && r.confirm && r.sus && !r.tripped && fastReady(r) && ready(elOf(src))) wait = Math.min(wait, Math.max(0, confirmDue(r) - now())); }   // only what pick can take
        }
      } catch (e) {
        abandon = null;
        if (stopped || g !== gen) return;
        err = String((e && e.message) || e);
        log('xv error ' + err.slice(0, 160));
        if (/no picture to check/.test(err)) {
          // A picture with no frame yet (a camera just turned on) is not a broken engine: look again soon, keep the models,
          // or every other picture would wait XV_RETRY_MS (30 s) for its check behind it.
          wait = T.XV_FIRST_GAP_MIN_MS;
        } else {
          const kind = failKind(err, !eng);
          able(kind);   // first: every picture this page must check is held before any first-look hold ends
          gen++;   // whatever the failed look still does when it answers changes nothing
          // DROP THE CHECK, NOT ONLY THIS LOOP'S HOLD ON IT (XVSTUCK): the page keeps one loaded check (videoOpen's chain), and a
          // worker that died (memory pressure on a phone) or hung keeps failing every look made through it. The next try opens
          // a fresh one (the files come from Cache Storage). A look that only STALLED leaves the check in stalledCheck: the retry keeps
          // it if its worker answered since (slow, alive), else drops it then (XVSLOW).
          if (kind === 'stall' && eng && !opts.engine && chainP && !keptAgain) stalledCheck = { e: eng, p: chainP, n: heard.n };
          else if (!opts.engine) { stalledCheck = null; keptAgain = false; videoUnload(); }   // a kept check that stalls again is dropped
          eng = null; tierNow = ''; preloaded = false;
          // A picture waiting for its first look stays held through the failure (the can't-check hold covers it): an error is
          // never a look, so it is let go only by a look that works.
          fails++;
          wait = backoff(fails);
        }
      }
      busy = false; lookEnd = now();
      gap = wait;
      if (!stopped) timer = setTimeout(tick, wait);
    }
    // The lane's rest after a first-model job of this cost (ms): the cost at the lane's share.
    function laneRest(cost) { laneFreeAt = now() + cost * (1 / fduty - 1); }
    // poke(): something changed (a picture started being shown clear): look now rather than at the end of the gap.
    function poke() { if (stopped || busy || !timer || !(gap > T.XV_FIRST_GAP_MIN_MS)) return; clearTimeout(timer); timer = setTimeout(tick); }
    // PRELOAD (XVLAZY): nothing loads when the loop starts. The first picture there is to check opens the check (that picture
    // is held until its first look) and readies the confirming model beside it, so a suspect picture's second look costs
    // inference only.
    // A preload that failed (the confirming model did not arrive) is tried again after XV_RETRY_MS, doubling up to
    // XV_RETRY_MAX_MS: a suspect picture waits held for its confirm, never for good.
    let preFails = 0, lookedEng = null;   // lookedEng: the check a look has returned from
    // Is it time to ready the confirming model? Not while a picture listed now still waits for its first look (new and held, or
    // its frames not here yet): on a Pi 4 a picture that arrived as the load began waited 17 s behind it for a 3.5 s look. Two
    // things end the wait: a held suspect (it needs the confirming model now), and XV_STALL_MS since the check opened (a listed
    // picture that has brought no frame for that long is one the loop binds again, kickOwn: not one about to be looked at).
    function preloadDue(a) {
      if (now() - engAt >= T.XV_STALL_MS) return true;
      for (const r of recs.values()) if (r.sus && !r.tripped && !r.as) return true;
      for (const src of a) { const r = recs.get(src.id); if (!r || r.fresh || r.pend) return false; }
      return true;
    }
    // after n failures in a row: two tries at XV_RETRY_MS, then doubling up to XV_RETRY_MAX_MS
    function backoff(n) { return Math.min(T.XV_RETRY_MAX_MS || T.XV_RETRY_MS, T.XV_RETRY_MS * Math.pow(2, Math.min(Math.max(0, n - 2), 4))); }
    function preloadNow(e) {
      const t0 = performance.now();
      e.preload().then((r) => {
        if (stopped) return;
        if (r.err) { preFails++; setTimeout(() => { if (!stopped && eng === e) preloaded = false; }, backoff(preFails)); }
        else preFails = 0;
        if (r.tier) tierNow = r.tier + (r.frameMs ? ' ' + r.frameMs + 'ms' : '') + (r.why ? ' (' + r.why + ')' : '');
        log('xv preload ' + (r.err ? 'error ' + r.err.slice(0, 100) : 'ready, confirming model on ' + tierNow) + ' ' + Math.round(performance.now() - t0) + 'ms');
      }, (x) => log('xv preload skipped ' + String((x && x.message) || x).slice(0, 100)));
    }
    timer = setTimeout(tick, T.XV_FIRST_GAP_MIN_MS);   // the first look soon after the loop starts
    senseTimer = setTimeout(sense);
    return {
      poke,
      tripped: (id) => { const r = recs.get(id); return !!(r && r.kind); },
      // lookOf(el): the state of the picture shown by element el: null (this loop has not seen it: never looked at), 'checking' (its first
      // look is pending), 'unsafe' (held), '' (looked at, clear). A copy that leaves the page (an agent's video.in) goes clear
      // only on ''.
      lookOf(el) {
        if (!el) return null;
        for (const r of recs.values()) if (r.el === el) return r.fresh ? null : r.kind ? r.kind : (r.pend || !r.at) ? 'checking' : '';
        return null;
      },
      able: () => cant,
      state() { const o = {}; for (const [id, r] of recs) o[id] = { tripped: r.tripped, sus: r.sus, kind: r.kind, n: r.n, hits: r.hits, s: r.s, run: r.t.state().run }; return o; },
      stats() { return { frames, bursts, avgMs: Math.round(avg), avgFirstMs: Math.round(avgF), gapMs: Math.round(gap), duty, fduty, mobile, tier: tierNow, err, cant, rule: RULE }; },
      stop() {
        if (!stopped) {
          loops--;
          if (!loops && T.XV_UNLOAD_MS > 0) {
            if (idleUnload) clearTimeout(idleUnload);
            idleUnload = setTimeout(() => { idleUnload = null; if (!loops && videoUnload()) log('xv unload (no check required)'); }, T.XV_UNLOAD_MS);
          }
        }
        stopped = true;
        if (timer) clearTimeout(timer);
        if (senseTimer) clearTimeout(senseTimer);
        for (const [id, r] of recs) if (r.kind) tell(id, '', 'stopped');
        recs.clear();
        for (const v of hidden.values()) dropOwn(v);
        hidden.clear();
        gen++; if (abandon) { const a = abandon; abandon = null; try { a(new Error('stopped')); } catch (e) {} }
      },
    };
  }

  // ---- UPLOAD GUARD: avatars and chat files (Nathan 11-28) -------------------------------------------------------
  // Every picture or video a person puts into a room goes through the same on-device check twice: the sender's page
  // before it leaves (it refuses with plain words), and each receiving page before it shows the file (a hacked sender
  // is no excuse). A refused file shows blurred, "Blurred for safety", with no way to unblur. A verdict is cached by the
  // SHA-256 of the bytes, so a picture is judged once per page. Only what would be shown clear is checked: a caller
  // asks only then. Nothing about a trip is sent anywhere. A device that cannot run the check at all (no WebAssembly or
  // Worker) lets the sender through and leaves the receivers' checks to decide; a check that fails for any other
  // reason (model not downloadable, undecodable file) is NOT a pass: the sender is told to try again, the receiver
  // keeps the file held.
  const GUARD_FRAMES = 5;       // a video file is sampled at this many even points
  const GUARD_HITS = 2;         // this many explicit frames refuse it (one frame never acts, as in the live blocker)
  const verdicts = new Map();   // sha256 hex -> true (clean) | false (explicit)
  const inflight = new Map();
  const WORDS = {
    refuse: ['common.guard.refuse', "This picture can't be shared here."],
    refuseVideo: ['common.guard.refuseVideo', "This video can't be shared here."],
    retry: ['common.guard.retry', "This file can't be checked right now. Try again in a moment."],
    blurred: ['common.guard.blurred', 'Blurred for safety'],
  };
  function say(k) {
    const w = WORDS[k];
    try { const t = root.GifOS && root.GifOS.i18n && root.GifOS.i18n.t && root.GifOS.i18n.t(w[0]); if (t && t !== w[0]) return t; } catch (e) {}
    return w[1];
  }
  async function sha256hex(bytes) {
    return hex(await root.crypto.subtle.digest('SHA-256', bytes));
  }
  const isVideoMime = (m) => /^video\//i.test(String(m || ''));
  const isPictureMime = (m) => /^image\//i.test(String(m || ''));
  function waitFor(el, ev, ms) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { done(); rej(new Error('timeout ' + ev)); }, ms);
      const ok = () => { done(); res(); };
      const bad = () => { done(); rej(new Error('media error')); };
      function done() { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); }
      el.addEventListener(ev, ok); el.addEventListener('error', bad);
    });
  }
  async function judgePicture(bytes, mime) {
    const bmp = await root.createImageBitmap(new root.Blob([bytes], { type: mime || 'image/png' }));
    try { const r = await checkStill(bmp, guard.opts); return { clean: r.ok, ms: r.ms }; }
    finally { try { bmp.close(); } catch (e) {} }
  }
  async function judgeVideo(bytes, mime) {
    const url = root.URL.createObjectURL(new root.Blob([bytes], { type: mime || 'video/mp4' }));
    const v = root.document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    try {
      await waitFor(v, 'loadeddata', 15000);
      let d = v.duration;
      // A recorder's webm has no length in its header (Infinity): seeking far past the end makes the engine find it.
      if (d === Infinity) { v.currentTime = 1e7; await waitFor(v, 'seeked', 8000).catch(() => {}); d = v.duration; }
      if (!(d > 0) || !isFinite(d)) throw new Error('no duration');
      let hits = 0, ms = 0;
      for (let i = 0; i < GUARD_FRAMES; i++) {
        v.currentTime = Math.min(d - 0.01, d * (i + 0.5) / GUARD_FRAMES);
        await waitFor(v, 'seeked', 8000);
        const r = await classify(v, guard.opts);
        ms += r.ms || 0;
        if (r.score >= STILL_LINE && ++hits >= GUARD_HITS) return { clean: false, ms };
      }
      return { clean: true, ms };
    } finally {
      try { v.removeAttribute('src'); v.load(); } catch (e) {}
      try { root.URL.revokeObjectURL(url); } catch (e) {}
    }
  }
  // check(bytes, mime) -> { ok, why, hash, cached, ms }. ok false = refused (why 'explicit'); a check that could not
  // run says why: 'unsupported' (this device cannot judge at all) or 'error' (retry); both are ok false. Each side
  // decides with mayLeave: a sender lets an unjudged picture go (the receivers judge it); a receiver never shows one.
  function guardCheck(bytes, mime) {
    if (!isPictureMime(mime) && !isVideoMime(mime)) return Promise.resolve({ ok: true, why: 'not-media' });
    if (unsupported()) return Promise.resolve({ ok: false, why: 'unsupported' });
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    return sha256hex(u8).then((h) => {
      if (verdicts.has(h)) return { ok: verdicts.get(h), why: verdicts.get(h) ? 'clean' : 'explicit', hash: h, cached: true, ms: 0 };
      if (inflight.has(h)) return inflight.get(h);
      const job = (isVideoMime(mime) ? judgeVideo(u8, mime) : judgePicture(u8, mime)).then((r) => {
        verdicts.set(h, r.clean);
        if (verdicts.size > 500) verdicts.delete(verdicts.keys().next().value);
        return { ok: r.clean, why: r.clean ? 'clean' : 'explicit', hash: h, cached: false, ms: r.ms };
      }, () => ({ ok: false, why: 'error', hash: h, cached: false, ms: 0 })).then((r) => { inflight.delete(h); return r; });
      inflight.set(h, job);
      return job;
    }, () => ({ ok: false, why: 'error' }));
  }
  // What a receiver draws in place of a refused picture: the bytes never reach the screen. A 10x10 colour thumbnail of
  // them, stretched, reads as a blur ("Blurred for safety"); there is no way back to the sharp bytes from the page.
  async function blurredUrl(bytes, mime) {
    try {
      const bmp = await root.createImageBitmap(new root.Blob([bytes], { type: mime || 'image/png' }));
      const c = root.document.createElement('canvas'); c.width = 8; c.height = 8;
      c.getContext('2d').drawImage(bmp, 0, 0, 8, 8);
      try { bmp.close(); } catch (e) {}
      return c.toDataURL('image/png');
    } catch (e) { return ''; }
  }
  // The sender's words for a refused result, '' when it passed.
  function refusal(res, mime) {
    if (!res || res.ok || res.why === 'unsupported') return '';
    if (res.why === 'error') return say('retry');
    return say(isVideoMime(mime) ? 'refuseVideo' : 'refuse');
  }
  // PLACEHOLDER HOOK for the upload warning line (wording is Nathan's decision, pending). A page that shows a warning
  // beside an upload asks this; it is '' until the wording lands. Nothing here ever carries an address or a report.
  const uploadWarning = () => '';
  // the sender's rule: a picture this device passed, or one it cannot judge at all, may leave
  const mayLeave = (res) => !!res && (res.ok || res.why === 'unsupported');
  const guard = { opts: undefined /* tools only: { base } for a local model host */, check: guardCheck, refusal, mayLeave, blurredUrl, words: say, uploadWarning, FRAMES: GUARD_FRAMES, HITS: GUARD_HITS,
    seen: (h) => verdicts.get(h), _verdicts: verdicts, isMedia: (m) => isPictureMime(m) || isVideoMime(m) };

  // The one download-and-verify path for on-device models: other on-device checks (the camera watch's pose model,
  // js/meet-pose.js) fetch their pinned files through it and share its cache, so a runtime is downloaded once per device.
  const pins = { pinned, fetchRuntime, cache: openCache };
  GifOS.explicit = { guard, MODEL, VERSION, STILL_LINE, VIDEO_LINE, unsupported, catalog, open, classify, checkStill, tracker, blockOn, receiveOn, mosaicCheckable, MOSAIC_GRID_MAX, _score: score, pins,
    video: {
      RULE, fuseScore, testFrame, softAsBlur, catalog: videoCatalog, open: videoOpen, watch, mobile: mobileUa, unsupported: videoUnsupported,
      unload: videoUnload, warm: videoWarm, loaded: () => !!chainP,
      // Download progress of what the first check needs: { pct (0-100, or null until the catalog is known), ready }.
      progress: () => ({ pct: meter.ready ? 100 : meter.total ? Math.min(99, Math.floor((100 * meter.done) / meter.total)) : null, ready: meter.ready }),
      onProgress: (f) => { meter.fns.add(f); return () => meter.fns.delete(f); },
      // PRELOAD ON EVERY GIFOS PAGE (Nathan 11-28): both models in the background, low priority, once per device (Cache Storage).
      // Resolves { ms, err } and never throws. Safe to call again: it joins the one download.
      pause: pauseLow,
      preload: (opts) => { const t0 = performance.now(); return videoOpen(opts).then((e) => e.preload(), (e) => ({ err: String((e && e.message) || e) })).then((r) => Object.assign({ ms: Math.round(performance.now() - t0) }, r)); },
    } };
})(typeof window !== 'undefined' ? window : globalThis);
