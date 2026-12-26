/*
 * mesh-media.js — the compositing core of the media plane (docs/media-plane.md).
 * Pure engine, no transport: run.html feeds it sources (video elements) and
 * ships its output tracks over the links the mesh already holds.
 *
 * GOVERNOR (learned the hard way — see the blur-pipe stall, 0698bb8): every
 * draw loop here is gated by its own measured cost (next paint ≥ max(frame
 * budget, 3× last cost)). Compositing may DROP frames, never queue them —
 * a weak phone gets a slower mosaic, never a dead page.
 * Layer: Media plane.
 */
(function (root) {
  const GifOS = root.GifOS = root.GifOS || {};
  const TM = GifOS.timings || require('./timings.js');   // every wait and timeout: js/timings.js, loaded before this file (required where there is no page)
  const net = GifOS.net;

  // PACK-GOVERNOR
  // THE PACKERS' PAINT GOVERNOR (same rule as run.html's blur canvas,
  // STAGE-BLUR-GOVERNOR). It used to wait 3x the LAST paint's cost after a
  // paint started, so one slow paint on a loaded box ruled alone: a 7.8 s
  // drawImage stopped the canvas for 23 s, and a composite canvas that stops
  // painting is a stalled encoder for every seat it feeds (e2e-pipe-freeze,
  // 2026-10-07: the strip 'sgs' froze 23 s at a forwarder whose stager was
  // healthy). Now: the paint's own cost, then a rest of twice the AVERAGE
  // cost capped at PACK_REST_MAX_MS; a stall counts as the cap in the
  // average. Under ~500 ms of steady cost the schedule is the old one.
  const PACK_REST_MAX_MS = TM.PACK_REST_MAX_MS;
  function packWait(cost, avg, minMs) { return Math.max(minMs, cost + Math.min(2 * avg, PACK_REST_MAX_MS)); }
  function packAvg(avg, cost, n) { const c = Math.min(cost, PACK_REST_MAX_MS); return n ? avg * 0.7 + c * 0.3 : c; }
  // END-PACK-GOVERNOR
  // A CENTERED SQUARE cut from the source's SHORTEST dimension — the same for a
  // landscape webcam or a portrait phone (a conference call is a mix of both).
  // Cells are square, so this square fills the cell with no distortion; faces
  // sit centered, no nostril-zoom, no flipped aspect.
  function coverBox(sw, sh, rect) {
    const side = Math.min(sw, sh) || 1;
    return { sx: (sw - side) / 2, sy: (sh - side) / 2, sw: side, sh: side };
  }
  // A SCREEN IS NOT A FACE (screen share, docs/media-plane.md Channel St).
  // coverBox is right for a webcam — a face sits in the middle, so the centered
  // square keeps the person and throws away wallpaper. Run the same rule over a
  // shared screen and it throws away the SLIDE: a 1920×1080 share cut to a
  // centered square keeps 1080 of 1920 columns — 56% of the width, the left and
  // right thirds of every deck gone, with no way for the viewer to know. So a
  // tile may declare `fit:'contain'` and be LETTERBOXED into its square cell
  // instead: whole surface, aspect preserved, dark bars top and bottom.
  // PURE, and exported, for the same reason cellSize is (below): the number
  // that decides whether a viewer sees the whole slide must be reachable from
  // the unit tier, not buried in a paint() that needs a canvas.
  // fitBox(fit, sw, sh, cell) → { dx, dy, dw, dh } offsets INSIDE the cell.
  function fitBox(fit, sw, sh, cell) {
    if (fit !== 'contain') return { dx: 0, dy: 0, dw: cell, dh: cell };
    const s = Math.min(cell / (sw || 1), cell / (sh || 1));
    const dw = (sw || 1) * s, dh = (sh || 1) * s;
    return { dx: (cell - dw) / 2, dy: (cell - dh) / 2, dw, dh };
  }

  // ---- the GAPLESS PACKER (docs/media-plane.md, approach A) -------------------
  // Every shipped mosaic is a ROW-MAJOR PACKED GRID of square faces: n faces in
  // a cols-wide grid, NO internal holes — only a computable tail gap at the
  // bottom-right ((cols*rows − n) cells). The announce meta carries {n, cols}
  // (two ints on the existing control frame — zero video bandwidth), so a
  // receiver knows exactly where every face sits and can BLIT any face out of a
  // received block by sub-rect (pixels are addressable even though the stream
  // is one blended video — approach A: one stream per link, never per-face
  // fan-out). The packer lays ALL faces it holds — received blocks + its own
  // live leaves — into ONE gapless grid, which self-describes for the next
  // level up. Empty seats are simply never drawn: no black cells, no fixed C×C.
  //
  // packGrid(T, shape): the grid for T faces — 'bar' ⇒ 1×T; 'grid' ⇒ near-square
  // (cols = ceil(sqrt(T))), the tail gap always < cols; 'stad' ⇒ the STADIUM
  // packing (see stadiumGrid) — ~STAD_COLS wide, grows DOWNWARD, caps + densifies.
  function packGrid(T, shape) {
    if (T <= 0) return { cols: 1, rows: 1 };
    if (shape === 'bar') return { cols: T, rows: 1 };
    if (shape === 'stad') { const g = stadiumGrid(T); return { cols: g.cols, rows: g.rows }; }
    const cols = Math.ceil(Math.sqrt(T));
    return { cols, rows: Math.ceil(T / cols) };
  }

  // ---- the STADIUM packing (docs/media-plane.md, Channel Sd) ------------------
  // Every person is an EQUAL-SIZE SQUARE (never a nested cell): the whole room
  // is one flat gapless grid. It grows DOWNWARD (for vertical scroll), ~STAD_COLS
  // columns wide in the readable range: square-ish near 25 (5×5), a tall ~1:4
  // rectangle by STAD_CAP (~5×20). Past STAD_CAP the FOOTPRINT caps — the grid
  // subdivides further (more, SMALLER squares) so pixels/person shrink while the
  // footprint stays fixed. stadiumGrid gives the grid; createPacker('stad') sizes
  // the square against the fixed footprint width so the cap/densify falls out.
  const STAD_COLS = 5, STAD_CAP = 100;
  // Tapestry mark colours (drawOverlay past STAD_CAP): one clear hue per kind.
  const TALK_COLOR = '#37d67a';   // talking: green, as the talking frame
  const HAND_COLOR = '#fff200';   // raised hand: yellow
  // Clap is amber gold, well off the hand's yellow; yes is cyan, never the talking green.
  const REACT_COLOR = { '❤️': '#ff1f3d', '👏': '#ff9900', '👍': '#00e5ff', '👎': '#2f5bff', '😂': '#ff3dd0', '?': '#ffffff' };   // heart red, clap gold, yes cyan, no blue, laugh pink
  function stadiumGrid(T) {
    if (T <= 0) return { cols: 1, rows: 1, dense: false };
    if (T <= 25) { const cols = Math.max(1, Math.ceil(Math.sqrt(T))); return { cols, rows: Math.ceil(T / cols), dense: false }; }
    if (T <= STAD_CAP) return { cols: STAD_COLS, rows: Math.ceil(T / STAD_COLS), dense: false };
    // DENSE: hold the capped rectangle's ~1:4 aspect and subdivide (rows ≈ 4·cols).
    const capRows = Math.ceil(STAD_CAP / STAD_COLS); // the capped footprint's rows (~20)
    const cols = Math.max(STAD_COLS, Math.round(Math.sqrt(T * STAD_COLS / capRows)));
    return { cols, rows: Math.ceil(T / cols), dense: true };
  }
  // Overlay threshold: past STAD_CAP each square is too small for a burned
  // name/frame — drop the overlay, show the raw tapestry + a small audio dot.
  function stadiumTiny(T) { return T > STAD_CAP; }
  // cellSize(shape, cellPref, maxW, cols): the square edge a packed grid draws
  // each face at. PURE — extracted from paint() so the sizing law is Node-
  // testable like packGrid/stadiumGrid (paint() itself needs a canvas, so the
  // one number that decides whether a feed is a portrait or a thumbnail was
  // unreachable from the unit tier — which is how the Stage strip sat at the
  // 110px secondary-tile default for as long as it did).
  //   'stad' — square sized against a FIXED footprint (STAD_COLS·cellPref), so
  //            ≤STAD_COLS columns render at full cellPref and denser grids
  //            shrink the square (footprint fixed, pixels/person fall). No
  //            floor above 1 px: a 6 px floor grew the canvas with N past
  //            about 28k faces (3 Oct 2026 audit).
  //   else   — cellPref, capped so the whole canvas fits in maxW.
  function cellSize(shape, cellPref, maxW, cols) {
    const G = Math.max(1, cols | 0);
    if (shape === 'stad') return Math.max(1, Math.min(cellPref, Math.floor((STAD_COLS * cellPref) / G)));
    return Math.max(24, Math.min(cellPref, Math.floor(maxW / G)));
  }
  // EVERY PACKED FRAME IS A MULTIPLE OF 16 PX WIDE. A Safari/WebKit
  // receiver's H.264 decode over-reads a frame whose width is not a multiple
  // of 16 (the coded macroblock stride): with a dozen or more such decoders
  // open the page hangs or the web process crashes, and the faces show
  // initials. The width is aligned DOWN from cols x cell and the drawn cell
  // becomes width / cols, never padding: a receiver cuts face j at
  // j x (frame width / cols) (faceSrcRect), so the drawn cell and the cut
  // cell must be the same number. With the default 112 px cell (five of
  // them are 560 = 16 x 35) the stadium's cell stays a whole number.
  const ALIGN = 16;
  function alignW(w) { return Math.max(ALIGN, Math.floor(w / ALIGN) * ALIGN); }
  // faceSrcRect(j, n, cols, sw, sh): source rect of face j inside a packed block
  // (row-major). Cells are square by construction; derive size from the block.
  function faceSrcRect(j, n, cols, sw, sh) {
    const rows = Math.max(1, Math.ceil(n / cols));
    const cw = sw / cols;
    // Cells are square. Extra height under rows*cw is the stad row-step tail,
    // not a taller face. Dividing sh by rows would smear that tail into every face.
    const ch = Math.min(cw, sh / rows);
    return { sx: (j % cols) * cw, sy: Math.floor(j / cols) * ch, sw: cw, sh: ch };
  }
  // cellCrop(j, n, cols, vw, vh, box): faceSrcRect for a RECEIVER that shows
  // face j of a packed block without copying a pixel. The block's own <video>
  // is sized w x h and shifted by (x, y) inside an overflow-hidden box x box
  // window, so cell j fills the window: the same decoded track, no canvas, no
  // extra bandwidth. The frame must agree with the announced grid: square
  // cells within 8% (a stale cols, or a frame painted before a join, fails
  // here), j inside n, a decoded frame. Otherwise null, and the caller shows
  // the whole block, never a guessed crop.
  function cellCrop(j, n, cols, vw, vh, box) {
    if (!Number.isInteger(n) || !Number.isInteger(cols) || !Number.isInteger(j)) return null;
    if (n < 1 || cols < 1 || j < 0 || j >= n) return null;
    if (!(vw > 0) || !(vh > 0) || !(box > 0)) return null;
    const rows = Math.ceil(n / cols);
    const cw = vw / cols, ch = vh / rows;
    if (Math.abs(cw - ch) > 0.08 * cw) return null;
    const s = faceSrcRect(j, n, cols, vw, vh);
    const k = box / s.sw;
    return { w: vw * k, h: vh * k, x: -s.sx * k, y: -s.sy * k };
  }

  // createPacker({ shape:'bar'|'grid', cell, maxW, fps, ac, gain, surface }) →
  //   { canvas, stream, setTile(id, ord, el, stream, {n, cols}), delTile(id),
  //     count(), cols(), rows(), start(), stop(), stats() }
  // A tile is a leaf face ({n:1, cols:1} — center-square cropped) or a packed
  // block (n faces, cols wide — faces blitted through). Tiles draw in ord
  // order, so the layout is deterministic on every device.
  // ---- THE BACKGROUND CLOCK (2026-10-03) ----------------------------------
  // A hidden tab's page timers are throttled: Chrome aligns setInterval to
  // 1 Hz at once and to once a minute after five minutes hidden. A relay
  // seat's packers paint the composite its whole branch below receives, so a
  // head that switched tab froze the Stadium/Stage for everyone under it.
  // Painting stays on the main thread (a canvas paint needs the DOM); only
  // the TICK moves, to a Worker timer, which the browser does not throttle
  // like page timers (the heartbeat's bgClock and the blur pipe's metroSub
  // in run.html already ride one for the same reason).
  //
  // workerClock(ms, fn) — the page's one Worker posts every `ms` for this
  //   subscriber; plain setInterval where a Worker cannot be made. Returns
  //   { via, stop() }.
  // createBgClock() — clock(fn, ms) -> stop(). Each subscriber keeps its
  //   plain setInterval (a VISIBLE tab paints exactly as before); while the
  //   tab is hidden ONE shared Worker beat (BG_BEAT_MS) also ticks every
  //   subscriber whose own period has run out. No Worker: the setIntervals
  //   alone, i.e. the old behaviour. `env` injects Worker/URL/Blob/document/
  //   timers/now for the Node test (test/unit/bg-clock.js).
  const BG_BEAT_MS = TM.BG_BEAT_MS; // the shared hidden-tab beat: 20 Hz covers the fastest packer (the Stage strip, 20 fps)
  function clockEnv(env) {
    env = env || {};
    const pick = (k) => (k in env ? env[k] : root[k]);
    return {
      Worker: pick('Worker'), URL: pick('URL'), Blob: pick('Blob'), document: pick('document'),
      setInterval: env.setInterval || ((f, ms) => setInterval(f, ms)), clearInterval: env.clearInterval || ((t) => clearInterval(t)),
      now: env.now || (() => Date.now()),
    };
  }
  // ONE WORKER PER PAGE. Every workerClock on a page rides one Worker, which holds one timer per
  // subscriber. Each subscriber still gets its own period and its own message, so each tick stays
  // its own task on the main thread, and the timers start in the order the page asked for them.
  // The Worker exists while it has a subscriber. Where none can be made, plain setIntervals.
  const CLOCK_WORKER_SRC = 'var T={};onmessage=function(e){var m=e.data;if(m[1])T[m[0]]=setInterval(function(){postMessage(m[0])},m[1]);else{clearInterval(T[m[0]]);delete T[m[0]]}}';
  const clockHubs = new WeakMap(); // env -> hub: a test's injected world has its own Worker
  let pageHub = null;
  function clockHub(env) {
    if (!env) return pageHub = pageHub || { w: null, url: null, subs: new Map(), seq: 0 };
    let h = clockHubs.get(env);
    if (!h) { h = { w: null, url: null, subs: new Map(), seq: 0 }; clockHubs.set(env, h); }
    return h;
  }
  function workerClock(ms, fn, env) {
    const E = clockEnv(env), hub = clockHub(env);
    ms = Math.max(1, ms | 0);
    let id = 0, iv = null;
    try {
      if (!hub.w) {
        if (typeof E.Worker !== 'function' || !E.URL || typeof E.Blob !== 'function') throw new Error('no Worker');
        hub.url = E.URL.createObjectURL(new E.Blob([CLOCK_WORKER_SRC], { type: 'text/javascript' }));
        hub.w = new E.Worker(hub.url);
        hub.w.onmessage = (e) => { const f = hub.subs.get(e.data); if (f) f(); }; // an error still surfaces as the page's own, as it did from setInterval
      }
      id = ++hub.seq;
      hub.subs.set(id, fn);
      hub.w.postMessage([id, ms]);
    } catch (e) {
      id = 0;
      if (hub.url && !hub.w) { try { E.URL.revokeObjectURL(hub.url); } catch (e2) {} hub.url = null; }
      iv = E.setInterval(fn, ms);
    }
    return {
      via: id ? 'worker' : 'interval',
      stop() {
        if (id) {
          hub.subs.delete(id);
          if (hub.w) { try { hub.w.postMessage([id, 0]); } catch (e) {} }
          id = 0;
          if (!hub.subs.size && hub.w) {
            try { hub.w.terminate(); } catch (e) {} hub.w = null;
            if (hub.url) { try { E.URL.revokeObjectURL(hub.url); } catch (e) {} hub.url = null; }
          }
        }
        if (iv) { E.clearInterval(iv); iv = null; }
      },
    };
  }
  function createBgClock(env) {
    const E = clockEnv(env);
    const subs = new Set();
    let bg = null, noWorker = false;
    const hidden = () => !!(E.document && E.document.hidden);
    const beat = () => {
      const t = E.now();
      for (const s of Array.from(subs)) if (subs.has(s) && t - s.last >= s.ms) { s.last = t; try { s.fn(); } catch (e) { setTimeout(() => { throw e; }); } } // one failing subscriber neither starves the rest nor hides its error
    };
    const sync = () => {
      const want = hidden() && subs.size > 0 && !noWorker;
      if (want && !bg) {
        bg = workerClock(BG_BEAT_MS, beat, env);
        if (bg.via !== 'worker') { bg.stop(); bg = null; noWorker = true; } // no Worker here: the per-subscriber setIntervals carry on alone
      } else if (!want && bg) { bg.stop(); bg = null; }
    };
    if (E.document && typeof E.document.addEventListener === 'function') E.document.addEventListener('visibilitychange', sync);
    function clock(fn, ms) {
      ms = Math.max(1, ms | 0);
      const s = { fn, ms, last: E.now() };
      let iv = E.setInterval(() => { s.last = E.now(); fn(); }, ms);
      subs.add(s); sync();
      return () => { if (iv) { E.clearInterval(iv); iv = null; } subs.delete(s); sync(); };
    }
    clock.via = () => (bg ? 'worker' : 'interval');
    clock.sync = sync;
    return clock;
  }
  let sharedBg = null; // one shared hidden-tab beat per page, minted on first use
  const bgClock = () => (sharedBg = sharedBg || createBgClock());

  // A source the packer can read without knowing it is a <video> or a <canvas>.
  // size() is the frame the layout crops (videoWidth, else width). onFrame is
  // requestVideoFrameCallback where the element has it. raw is the element.
  function sourceOf(el) {
    if (!el) return null;
    if (typeof el.size === 'function' && Object.prototype.hasOwnProperty.call(el, 'raw')) return el;
    return {
      size() { return { w: el.videoWidth || el.width || 0, h: el.videoHeight || el.height || 0 }; },
      onFrame(cb) { if (typeof el.requestVideoFrameCallback === 'function') el.requestVideoFrameCallback(cb); },
      raw: el,
    };
  }
  // The browser paint target: the same 2D canvas the packer drew on directly.
  // Every draw goes through these operations so another host can pass its own
  // surface (opts.surface) and run the same layout. getFps is read at capture
  // time: the fallback ceiling is twice the paint rate, capped at 60.
  function canvas2dSurface(getFps) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (!canvas) return null;
    // A MODERATOR'S BLUR, BAKED. The face is drawn into a tiny canvas and
    // stretched back, so its detail is gone before it reaches the composite.
    // This works on every canvas; ctx.filter does not exist everywhere.
    let blurCv = null, blurCx = null, request = null, vTrack = null, cap = null;
    const api = {
      canvas,
      resize(w, h) {
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
      },
      size() { return { w: canvas.width, h: canvas.height }; },
      fill(color, x, y, w, h) { if (!ctx) return; ctx.fillStyle = color; ctx.fillRect(x, y, w, h); },
      stroke(color, lw, x, y, w, h) { if (!ctx) return; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h); },
      blit(src, sx, sy, sw, sh, dx, dy, dw, dh) {
        if (!ctx) return;
        ctx.drawImage(src && src.raw, sx, sy, sw, sh, dx, dy, dw, dh);
      },
      // dw/dh are the cell, or the letterboxed rect a contain blur passes.
      pixelate(src, sx, sy, sw, sh, q, dx, dy, dw, dh) {
        if (!ctx) return;
        if (!blurCv) { blurCv = document.createElement('canvas'); blurCx = blurCv && blurCv.getContext('2d'); }
        if (!blurCx) { api.fill('#07090c', dx, dy, dw, dh); return; } // no scratch canvas: no face, never a clear one
        if (blurCv.width !== q) { blurCv.width = q; blurCv.height = q; }
        blurCx.drawImage(src && src.raw, sx, sy, sw, sh, 0, 0, q, q);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(blurCv, 0, 0, q, q, dx, dy, dw, dh);
      },
      glyph(ch, x, y, size) {
        if (!ctx) return;
        ctx.font = (size | 0) + 'px system-ui'; ctx.textBaseline = 'top';
        ctx.fillText(ch, x, y);
      },
      // A seat's initial, centred in its square cell (the tile's letter: bold, ~half the cell).
      letter(ch, x, y, cell, color) {
        if (!ctx) return;
        ctx.fillStyle = color; ctx.font = '800 ' + Math.round(cell * 0.47) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(ch, x + cell / 2, y + cell / 2);
        ctx.textAlign = 'start';
      },
      // End of a paint that drew: ask the capture track for one frame. A still
      // skip, a governor drop and an empty linger never call this, so they
      // ship nothing.
      present() { if (request) request(); },
      track() {
        if (vTrack) return vTrack;
        // A FRAME PER PAINT. captureStream(fps) is a ceiling, and a ceiling equal to the paint rate leaves no margin:
        // with the paint clock's jitter one browser (Firefox) captures only every other paint, so an 8 fps pack goes
        // out at 4 fps and a forwarded picture waits up to 250 ms for its frame. Capture on demand instead: one frame
        // for every real paint (none for a skipped still frame). An engine without requestFrame keeps a ceiling
        // with headroom above the paint rate.
        cap = canvas.captureStream(0);
        vTrack = cap.getVideoTracks()[0];
        if (!(vTrack && typeof vTrack.requestFrame === 'function') && typeof cap.requestFrame !== 'function') {
          try { vTrack.stop(); } catch (e) {}
          cap = canvas.captureStream(Math.min(60, getFps() * 2)); vTrack = cap.getVideoTracks()[0]; request = null;
        } else {
          const tr = vTrack, c = cap;
          request = () => { try { if (typeof tr.requestFrame === 'function') tr.requestFrame(); else c.requestFrame(); } catch (e) {} };
        }
        api.stream = cap;
        return vTrack;
      },
      stream: null,
    };
    return api;
  }

  // THE TALKING FRAME IS READ WHEN THE FACE IS PAINTED. A face's burned label used to be set at its packer's sweep (the
  // 2 s room beat), so a frame showed the verdict of one instant per beat and held it: a talker was framed only when a
  // beat happened to land on a loud syllable (live 0.9.28.28: the Stadium rarely framed anyone, a quiet voice never).
  // The page names one source of the talking verdict (setTalkSource: pid -> bool); every packer reads it for every leaf
  // face it draws, on every paint, so the burned frame follows the same verdict as the Row ring.
  let talkSrc = null;
  function setTalkSource(fn) { talkSrc = typeof fn === 'function' ? fn : null; }
  function createPacker(opts) {
    opts = opts || {};
    const shape = opts.shape || 'grid';
    // A local Stadium view (opts.view) is painted for this screen only and
    // never encoded. It may take a column count from the layout (setCols)
    // and its canvas is exactly the grid, with no row-step padding.
    const viewOn = opts.view === true;
    let viewCols = 0;
    // A local view's geometry as it is painted (opts.onGeom): called after a paint that changed the grid, the canvas size or
    // the faces in the cells, so a screen that draws over the picture (the names over each face) follows it at once.
    let geomKey = '';
    function geomNote() {
      if (!opts.onGeom) return;
      let ids = null; try { ids = pk.cellIds(); } catch (e) {}
      const k = G + ',' + R + ',' + (canvas ? canvas.width + 'x' + canvas.height : '') + ',' + String(ids);
      if (k === geomKey) return;
      geomKey = k;
      try { opts.onGeom(); } catch (e) {}
    }
    // SECONDARY-TILE defaults: right for the stadium's tapestry of onlookers,
    // wrong for a feed the room is looking AT. The Stage strip passes its own
    // (run.html, "THE STAGE IS NOT A SECONDARY TILE"); everything else inherits.
    let cellPref = opts.cell || 112; // composite face cell px — small secondary tiles, keep encode/ship cheap (was COMP_W/C=151; 112 keeps the 5-wide stadium frame a multiple of 16, see alignW)
    const maxW = opts.maxW || 640; // cap composite canvas width — bounds encode CPU + bandwidth at scale (was 1080)
    // THE RATE IS A CEILING AT start(), A DIAL AFTERWARDS (see setFps): opts.fps
    // is what captureStream is told, and the paint loop may only run at or below
    // it. Construct at the highest rate this packer will ever want.
    let fps = opts.fps || (net && net.SCALE.COMP_FPS) || 12;
    const surf = opts.surface || canvas2dSurface(() => fps);
    const canvas = (surf && surf.canvas) || null;
    const tiles = new Map(); // id -> { ord, el, streamId, n, cols }
    const sounds = new Map(); // id -> stream: parts summed into the pack's sound with no tile (setSound)
    let fold = (opts.ac && createAudioFold(opts.ac)) || null;
    let timer = null, last = 0, cost = 0, costAvg = 0, costN = 0, drawn = 0, dropped = 0, active = true;
    let G = 1, R = 1, lastNonEmpty = 0; // lastNonEmpty: empty-packer linger (see paint)
    // Stad canvas height is in ROW steps, not raw rows. A join that only
    // crosses a row boundary must not change the capture height (that opens
    // a keyframe on every hop). Shrink waits until one smaller step has held.
    let heldRows = 0, pendingRows = 0, pendingSince = 0;
    const ROW_STEP = TM.ROW_STEP, ROW_HOLD_MS = TM.ROW_HOLD_MS;
    function stadRows(natural, now) {
      // Small stadiums keep their own height (1, 2, then 4 rows): padding one
      // row of faces to a 4-row step painted three dark rows and encoded four
      // times the area. Past 4 rows the step holds the height across joins.
      const want = natural <= 2 ? Math.max(1, natural) : natural <= ROW_STEP ? ROW_STEP : Math.ceil(natural / ROW_STEP) * ROW_STEP;
      if (heldRows === 0 || want >= heldRows) {
        heldRows = want; pendingRows = 0; pendingSince = 0;
        return heldRows;
      }
      if (want !== pendingRows) { pendingRows = want; pendingSince = now; return heldRows; }
      if (now - pendingSince >= ROW_HOLD_MS) { heldRows = want; pendingRows = 0; pendingSince = 0; }
      return heldRows;
    }

    // A tile's faces as drawn: its n cells less the ones the receiver hides (meta.hide, by cell id).
    const vis = (t) => t.n - (t.hid ? t.hid.size : 0);
    const total = () => { let t = 0; for (const v of tiles.values()) t += vis(v); return t; };

    // ---- DENSE MODE: compose composites, not faces (3 Oct 2026 audit) ----
    // Per-face blits cost one drawImage per face in the room, and a Section-1
    // head holds the whole room: O(N) per paint. So per-face repacking runs
    // only while the packer holds <= STAD_CAP faces. Past that, every received
    // block KEEPS ITS OWN GEOMETRY (cols × rows of face squares) and is ONE
    // drawImage, scaled so its faces match the common square. Blocks are
    // placed by a skyline packer; the square is sized so the whole grid fits
    // the shape's FIXED FOOTPRINT (stad: STAD_COLS·cell × capRows·cell; grid:
    // maxW²). Cost per paint = number of tiles (≤ ~2C), area ≤ footprint,
    // whatever N is. The output is no longer gapless, so its {n, cols} only
    // says "n faces, cols squares wide"; rows come from the frame's aspect.
    // That is safe: a block with n > STAD_CAP can only reach a packer holding
    // more than STAD_CAP faces, which is dense too and never blits per face.
    const DENSE = shape !== 'bar';
    let denseNow = false, cellNow = 0;
    function footprint() {
      return shape === 'stad' ? { w: STAD_COLS * cellPref, h: Math.ceil(STAD_CAP / STAD_COLS) * cellPref } : { w: maxW, h: maxW };
    }
    // A tile's geometry in face squares, and the source height holding them.
    function blockGeom(t) {
      const src = sourceOf(t.el);
      const sz = src ? src.size() : { w: 0, h: 0 };
      const sw = sz.w, sh = sz.h;
      if (t.n === 1 && t.cols === 1) return { w: 1, h: 1, sw, sh, srcH: sh };
      const rows = Math.max(1, Math.ceil(t.n / t.cols));
      if (!sw || !sh) return { w: t.cols, h: rows, sw, sh, srcH: sh };
      // A gapless sender (n <= STAD_CAP): the faces fill `rows` rows; any
      // height below them is the stad row-step tail. A dense sender: the
      // whole frame is its grid.
      if (t.n <= STAD_CAP) return { w: t.cols, h: rows, sw, sh, srcH: Math.min(sh, rows * sw / t.cols) };
      return { w: t.cols, h: Math.max(1, Math.round(sh * t.cols / sw)), sw, sh, srcH: sh };
    }
    // The draw list: whole blocks, plus (when `split`) single faces. Small
    // gapless blocks are split into their faces (smallest first) while the
    // list stays within STAD_CAP draws, so loose faces can fill the gaps
    // between big blocks. paint() keeps whichever layout scores better.
    function denseItems(order, splitOn) {
      const items = [];
      for (const t of order) {
        const g = blockGeom(t);
        if (!(t.hid && t.hid.size && g.sw && g.sh && t.n <= STAD_CAP)) { items.push(Object.assign({ t, j: -1 }, g)); continue; }
        for (let j = 0; j < t.n; j++) if (!t.hid.has(j)) items.push({ t, j, w: 1, h: 1, sw: g.sw, sh: g.sh, src: faceSrcRect(j, t.n, t.cols, g.sw, g.sh) });
      }
      let budget = STAD_CAP - items.length;
      const small = items.filter((it) => it.j < 0 && it.t.n > 1 && it.t.n <= STAD_CAP && it.sw && it.sh)
        .sort((a, b) => a.t.n - b.t.n);
      const split = new Set();
      for (const it of small) { if (it.t.n - 1 > budget) break; budget -= it.t.n - 1; split.add(it); }
      if (!splitOn || !split.size) return items;
      const out = [];
      for (const it of items) {
        if (!split.has(it)) { out.push(it); continue; }
        for (let j = 0; j < it.t.n; j++) out.push({ t: it.t, j, w: 1, h: 1, sw: it.sw, sh: it.sh, src: faceSrcRect(j, it.t.n, it.t.cols, it.sw, it.sh) });
      }
      return out;
    }
    const layCache = new Map(); // geometry key -> layout (a churn-free room repaints with no layout work)
    function denseLayout(geo) {
      let key = '';
      for (const g of geo) key += g.w + 'x' + g.h + ',';
      const fp = footprint();
      key += fp.w + ':' + fp.h;
      const hit = layCache.get(key);
      if (hit) return hit;
      let area = 0, wmax = 1;
      for (const g of geo) { area += g.w * g.h; if (g.w > wmax) wmax = g.w; }
      const g0 = Math.sqrt(area * fp.w / fp.h);
      let best = null;
      // Place tall blocks first and single faces last, so faces fill the
      // gaps blocks leave. Ties keep tile order (deterministic everywhere).
      const seq = geo.map((g, i) => i).sort((i, j) => (geo[j].h - geo[i].h) || (geo[j].w - geo[i].w) || (i - j));
      let wsum = 0;
      for (const g of geo) wsum += g.w;
      const cands = new Set();
      for (const k of [0.7, 0.8, 0.9, 1, 1.12, 1.25, 1.4]) cands.add(Math.max(wmax, Math.round(g0 * k)));
      for (let q = 0; q <= 12; q++) cands.add(Math.round(wmax * Math.pow(Math.max(1, wsum / wmax), q / 12)));
      for (const Gc of cands) {
        const sky = new Array(Gc).fill(0), at = [];
        let Hc = 0;
        for (const i of seq) {
          const g = geo[i];
          // Lowest spot; candidates are x=0 and each skyline step.
          let bx = 0, by = Infinity;
          for (let x = 0; x + g.w <= Gc; x++) {
            if (x > 0 && sky[x] === sky[x - 1]) continue;
            let y = 0;
            for (let q = x; q < x + g.w; q++) if (sky[q] > y) y = sky[q];
            if (y < by) { by = y; bx = x; }
          }
          for (let x = bx; x < bx + g.w; x++) sky[x] = by + g.h;
          at[i] = { x: bx, y: by };
          if (by + g.h > Hc) Hc = by + g.h;
        }
        const c = Math.min(fp.w / Gc, fp.h / Math.max(1, Hc));
        // Score: face size, weighted hard toward FILL. A hole in this frame
        // rides inside the block to every level above, so holes compound
        // with depth; c alone picked roomy layouts (top fill 0.45 at 100k).
        const sc = c * Math.pow(area / (Gc * Math.max(1, Hc)), 4);
        if (!best || sc > best.sc) best = { G: Gc, R: Math.max(1, Hc), c, at, sc };
      }
      if (layCache.size >= 4) layCache.clear();
      layCache.set(key, best);
      return best;
    }

    // Burn the MARKS onto a leaf face cell: a green TALKING frame, a HAND glyph top-right, a reaction top-left. Baked at
    // the leaf so they travel the tree inside the one blended stream. NEVER A NAME: a name in the pixels blurs with the
    // face (an open room blurs the whole Stadium) and a Node seat could only draw it in a block font. Every viewer draws
    // the names itself over each named cell (the pack's cell ids; viewKit.cellNames), crisp, under its own Show names
    // and idle fade. lbl = { hand, talking, react } | null; react: a reaction emoji, shown top-left while it lasts.
    function drawOverlay(dx, dy, cell, lbl) {
      if (!lbl) return;
      // TAPESTRY mode (stadium past the overlay threshold): talking, a raised
      // hand and a reaction are plain colour marks that still read when a face
      // is a few pixels, or one (markOverlay below).
      if (lbl.dot) { markOverlay(dx, dy, cell, lbl); return; }
      if (lbl.talking) {
        const lw = Math.max(2, cell * 0.035);
        surf.stroke('#37d67a', lw, dx + lw / 2, dy + lw / 2, cell - lw, cell - lw);
      }
      if (lbl.hand) {
        const r = Math.max(6, cell * 0.12);
        surf.glyph('✋', dx + cell - r * 1.6, dy + r * 0.3, r * 1.4 | 0);
      }
      if (lbl.react) {
        const r = Math.max(7, cell * 0.15);
        surf.glyph(String(lbl.react).slice(0, 8), dx + r * 0.3, dy + r * 0.3, r * 1.4 | 0);
      }
    }
    // TAPESTRY MARKS. Each kind has its own bright hue, so a crowd reads at a
    // glance: a room of hearts lights up red, a room talking lights up green.
    //   talking: a green border ring (the same green as the talking frame)
    //   hand or reaction: its colour in the top-left corner (a large cell) or
    //   over the whole inside of the ring (a small one); with both, the
    //   reaction takes the corner and the hand the opposite corner
    // A cell of 1-2 px is one colour, by priority reaction > hand > talking: a
    // reaction is brief and the thing a room watches for, a hand stays up
    // until it is answered, and talking is the most common and would bury both.
    function markOverlay(dx, dy, cell, lbl) {
      const mark = lbl.react ? (REACT_COLOR[lbl.react] || REACT_COLOR['?']) : lbl.hand ? HAND_COLOR : null;
      const px = Math.max(1, Math.round(cell));
      if (px <= 2) {
        const c = mark || (lbl.talking ? TALK_COLOR : null);
        if (c) surf.fill(c, dx, dy, px, px);
        return;
      }
      const ring = lbl.talking ? Math.max(1, Math.round(px * 0.12)) : 0;
      if (mark) {
        const inner = px - ring * 2;
        const side = px >= 12 ? Math.max(1, Math.round(px * 0.4)) : inner;
        surf.fill(mark, dx + ring, dy + ring, side, side);
        if (lbl.react && lbl.hand && px >= 6) {
          const hs = Math.max(1, Math.round(px * 0.3));
          surf.fill(HAND_COLOR, dx + px - ring - hs, dy + ring, hs, hs);
        }
      }
      if (ring) {
        surf.fill(TALK_COLOR, dx, dy, px, ring); surf.fill(TALK_COLOR, dx, dy + px - ring, px, ring);
        surf.fill(TALK_COLOR, dx, dy + ring, ring, px - ring * 2); surf.fill(TALK_COLOR, dx + px - ring, dy + ring, ring, px - ring * 2);
      }
    }
    // STILL-FRAME SKIP (2026-07-30 power work). The governor below bounds how
    // OFTEN we paint; nothing asked whether painting would change anything.
    // A composite whose sources have not advanced redraws an IDENTICAL frame —
    // and because the canvas is captureStream'd, that identical frame is then
    // ENCODED and SHIPPED to everyone downstream. A room where cameras are off
    // or a phone is parked is exactly that case, and it is the common one
    // (join-quiet is the default). Skipping costs nothing: captureStream simply
    // emits no new frame, WebRTC is happy with variable frame rate, and every
    // receiver's decoder idles too — the saving compounds down the tree.
    // Sources that cannot report progress (a nested composite's <canvas>) are
    // treated as always-advancing, and a forced repaint every STILL_MAX_MS
    // guarantees no wedge can outlive a second.
    const STILL_MAX_MS = TM.STILL_MAX_MS;
    let lastSig = '', lastRealPaint = 0, still = 0;
    // HOW FAR A PICTURE HAS MOVED. A playing stream's clock runs on while no new picture arrives, so by the clock a
    // received block whose sender has gone still (one frame per STILL_MAX_MS: every camera off) moved on every paint,
    // and the unchanged room was painted, encoded and decoded again at the full rate at every seat below. Where the
    // element counts the frames it has shown, that count is its progress, but only while the count is seen to move:
    // not every browser counts, and one that does can stop for an element that is not displayed while its frames
    // still arrive. A count that has not moved for two STILL_MAX_MS (a still sender moves it once per STILL_MAX_MS)
    // is not believed, and the clock is the measure again, as it is on a hidden page.
    const counted = new WeakMap();   // element -> { n: last count, at: when it last moved }
    function progressOf(el, now) {
      try {
        if (typeof el.getVideoPlaybackQuality === 'function' && !(typeof document !== 'undefined' && document.hidden)) {
          const n = el.getVideoPlaybackQuality().totalVideoFrames;
          let c = counted.get(el);
          if (!c) { c = { n: n, at: 0 }; counted.set(el, c); }
          else if (n !== c.n) { c.n = n; c.at = now; }
          if (c.at && now - c.at < STILL_MAX_MS + STILL_MAX_MS) return 'f' + n;
        }
      } catch (e) {}
      return el.currentTime.toFixed(3);
    }
    function frameSig() {
      let s = '';
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      for (const [id, t] of tiles) {
        const el = t.el;
        // videos report currentTime; canvases cannot, so force a redraw
        if (t.card) s += id + ':card;';   // a card has no source to advance
        else if (el && typeof el.currentTime === 'number') s += id + ':' + progressOf(el, now) + ';';
        else return null;
        s += t.n + 'x' + t.cols + (t.hid && t.hid.size ? '-' + [...t.hid].join('.') : '') + ';';
        if (t.dark) s += 'D|';
        if (t.blur) s += 'B' + t.blur + '|';
        if (t.lbl) s += (t.lbl.talking ? 'T' : '') + (t.lbl.hand ? 'H' : '') + (t.lbl.react ? 'R' + t.lbl.react : '') + '|';
        if (t.fit) s += t.fit + '|'; // a cover→contain flip changes the frame with the source untouched
      }
      return s;
    }
    // dw/dh default to the square cell; the letterboxed (contain) path passes
    // its own fitted rect so a blurred sharer is blurred there too.
    function blurBlit(el, b, dx, dy, cell, level, dw, dh) {
      if (dw == null) dw = cell;
      if (dh == null) dh = cell;
      const q = Math.max(3, Math.round(cell / (level >= 2 ? 40 : 16)));
      surf.pixelate(sourceOf(el), b.sx, b.sy, b.sw, b.sh, q, dx, dy, dw, dh);
    }
    // A FACE WITH NO PICTURE IS A PLAIN CARD. The cell keeps its place (and
    // its id, so every receiver knows whose it is) and its marks, but no
    // letter and no avatar are painted: a picture can be blurred downstream,
    // and an initial must never be. Each receiver draws the person's initial
    // or avatar over the cell itself (a camera-off seat sends no video).
    function faceCard(dx, dy, cell, lbl) {
      surf.fill('#14141f', dx, dy, cell, cell);
      drawOverlay(dx, dy, cell, lbl);
    }
    function drawLeaf(t, el, sw, sh, dx, dy, cell) {
      const src = sourceOf(el);
      if (t.fit === 'contain') {
        // A SHARED SCREEN, LETTERBOXED (see fitBox): whole surface, no
        // crop. The bars are painted first so a re-aspect (a sharer
        // switching from a window to a monitor) can never leave the
        // previous source's pixels stranded in the margin.
        const f = fitBox('contain', sw, sh, cell);
        surf.fill('#07090c', dx, dy, cell, cell);
        // A moderator's blur reaches this path too: fitFor() turns
        // 'contain' on from the sender's own share claim, so a blurred
        // person who claims a share must never be drawn clear here.
        if (t.blur) blurBlit(el, { sx: 0, sy: 0, sw, sh }, dx + f.dx, dy + f.dy, cell, t.blur, f.dw, f.dh);
        else surf.blit(src, 0, 0, sw, sh, dx + f.dx, dy + f.dy, f.dw, f.dh);
      } else {
        const b = coverBox(sw, sh, { w: cell, h: cell });    // leaf camera → centered square
        if (t.blur) blurBlit(el, b, dx, dy, cell, t.blur);
        else surf.blit(src, b.sx, b.sy, b.sw, b.sh, dx, dy, cell, cell);
      }
      drawOverlay(dx, dy, cell, t.lbl);                       // BURN IN hand/talking/reaction (baked once at the leaf, rides pixels up the tree; names never)
    }
    // the paint clock's callback. A frame is captured only when the paint drew one (surface.present).
    function tick(minMs) { paint(minMs); }
    // A BLOCK IS PAINTED WHEN IT ARRIVES. A received block (another head's pack) moves at that head's paint rate, and a
    // clock of the same rate that runs on its own reads it up to a whole period late (half a period on average), again
    // at every head on the way up. So a block's new frame asks for a paint at once (requestVideoFrameCallback); the
    // clock stays as the paint for faces, for hidden tabs and for engines without the callback. An arrival may paint
    // no sooner than PACK_GAP_PCT of a period after the last paint, so several blocks out of step cannot run the
    // paint (and the encoder behind it) past twice the packer's rate; the cost governor still rules.
    const PACK_GAP_PCT = TM.PACK_GAP_PCT, PACK_CLOCK_YIELD_PCT = TM.PACK_CLOCK_YIELD_PCT;
    const arriveOn = new WeakSet();
    function arriveArm(el) {
      if (!el || arriveOn.has(el)) return;
      const direct = typeof el.requestVideoFrameCallback === 'function';
      if (!direct && typeof el.onFrame !== 'function') return;
      arriveOn.add(el);
      const arm = (cb) => { if (direct) el.requestVideoFrameCallback(cb); else el.onFrame(cb); };
      const cb = () => {
        let held = false;
        for (const t of tiles.values()) if (t.el === el && !(t.n === 1 && t.cols === 1)) { held = true; break; }
        if (!held || !timer) { arriveOn.delete(el); return; }
        try { arm(cb); } catch (e) { arriveOn.delete(el); }
        arrive();
      };
      try { arm(cb); } catch (e) { arriveOn.delete(el); }
    }
    // An arrival inside the gap is painted when the gap ends, never dropped: a block that always lands just after
    // the clock's paint would otherwise wait for the next clock paint every time. While arrivals paint, the clock
    // yields (it paints only when no arrival has painted for PACK_CLOCK_YIELD_PCT of a period: a still block, a
    // stalled feed), so a packer fed by one block paints once per block frame, in step with it.
    let arriveAt = 0, arriveT = null;
    function arrive() {
      if (!timer || arriveT) return;
      const gap = PACK_GAP_PCT * 10 / fps;
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const due = Math.max(last + packWait(cost, costAvg, gap) - now, 0);
      const go = () => { arriveT = null; if (!timer) return; const d0 = drawn, s0 = still; tick(gap); if (drawn !== d0 || still !== s0) arriveAt = (typeof performance !== 'undefined' ? performance.now() : Date.now()); };
      if (due <= 1) go(); else arriveT = setTimeout(go, due);
    }
    function paint(minMs) {
      if (!surf || active === false) return;                                    // demand-gated: a composite nobody ships or shows isn't painted (static canvas ⇒ ~0 encode too)
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      // THE CLOCK'S OWN TICK ALWAYS PAINTS. The clock fires once a period, and a tick that lands a hair early (the last
      // paint started a few ms after its tick) must not be dropped: it was, about every third tick, so an 8 fps pack
      // went out at 5 to 6 fps and every face in it was up to a quarter second old. A tick or an arrival paints once PACK_GAP_PCT
      // of a period has passed since the last paint; the measured cost still stretches the wait on a slow device.
      if (!(minMs > 0) && arriveAt && now - arriveAt < PACK_CLOCK_YIELD_PCT * 10 / fps) return;   // arrivals are painting: the clock yields
      if (now - last < packWait(cost, costAvg, minMs > 0 ? minMs : PACK_GAP_PCT * 10 / fps)) { dropped++; return; } // GOVERNOR: drop, never queue
      const T = total();
      if (T === 0) {
        // EMPTY-PACKER LINGER: tiles flap transiently (a claim mid-failover, a
        // gossip beat) — collapsing the canvas to 2×2 at once makes every
        // receiver's decoder see the dimensions implode (a visible black/tiny
        // flash), then re-negotiate the size back up. Freeze the last frame +
        // dims for a few seconds; only a packer EMPTY for that long collapses.
        if (lastNonEmpty && now - lastNonEmpty < 5000) { last = now; return; }
        if (surf.size().w !== 2) surf.resize(2, 2); heldRows = 0; pendingRows = 0; pendingSince = 0; last = now; return; // long-empty packer — don't paint a grid of nothing
      }
      lastNonEmpty = now;
      if (talkSrc) for (const t of tiles.values()) {
        if (t.pid == null || !t.lbl) continue;
        let on = false; try { on = !!talkSrc(t.pid); } catch (e) {}
        if (!!t.lbl.talking !== on) t.lbl = Object.assign({}, t.lbl, { talking: on });
      }
      // Nothing moved and nothing was relabelled ⇒ the frame would be byte-identical.
      const order = [...tiles.values()].sort((a, b) => (a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : 0));
      const dense = DENSE && T > STAD_CAP;
      let cell, W, H, geo = null, dl = null;
      // ONE STAGER, THEIR OWN SHAPE (opts.native, the Stage strip): a lone
      // camera leaf is sent at its native aspect, with the same pixel area as
      // the square cell it replaces, so the bandwidth does not change. A
      // screen (contain), a dark cell or a moderator's blur keeps the square.
      const solo = order[0];
      const soloEl = solo && solo.el;
      const nsrc = sourceOf(soloEl);
      const nd = nsrc ? nsrc.size() : { w: 0, h: 0 };
      const nsw = nd.w, nsh = nd.h;
      const native = !!(opts.native && shape === 'bar' && T === 1 && solo && solo.n === 1 && solo.fit !== 'contain' && !solo.dark && !solo.blur && nsw > 0 && nsh > 0);
      if (native) {
        cell = cellSize(shape, cellPref, maxW, 1);
        const a = nsw / nsh;
        W = alignW(Math.round(cell * Math.sqrt(a))); H = Math.max(2, Math.round(cell / Math.sqrt(a) / 2) * 2); // width a multiple of 16 (see alignW); the height is free
        denseNow = false; cellNow = cell;
        const sig = frameSig();
        const sizeDue = surf.size().w !== W || surf.size().h !== H;
        if (!sizeDue && sig !== null && sig === lastSig && now - lastRealPaint < STILL_MAX_MS) { still++; last = now; return; }
        lastSig = sig === null ? '' : sig; lastRealPaint = now;
        surf.resize(W, H);
        try { surf.blit(sourceOf(soloEl), 0, 0, nsw, nsh, 0, 0, W, H); } catch (e) {}
        const c = Math.min(W, H);
        drawOverlay(0, H - c, c, solo.lbl);
        last = now; cost = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - now; costAvg = packAvg(costAvg, cost, costN++); drawn++; surf.present();
        return;
      }
      if (dense) {
        // Fixed footprint, one drawImage per tile (see DENSE MODE above).
        geo = denseItems(order, false);
        dl = denseLayout(geo);
        // Split faces only in the stadium itself: splitting inside a 'grid'
        // product changes the block shapes the next level must fit.
        const geoS = shape === 'stad' ? denseItems(order, true) : geo;
        if (geoS !== geo) { const dlS = denseLayout(geoS); if (dlS.sc > dl.sc) { geo = geoS; dl = dlS; } }
        G = dl.G; R = dl.R;
        W = alignW(G * dl.c); cell = W / G; H = Math.max(1, Math.round(R * cell)); // the dense cell is fractional already; the width a multiple of 16 (alignW)
      } else {
        const g = packGrid(T, shape); G = g.cols; R = g.rows;
        // The local view follows the layout's columns while the seat repaints
        // cell by cell (25 faces and under). Past that, and for every encoded
        // stadium, the packed shape stands.
        if (viewOn && shape === 'stad' && T <= 25 && viewCols >= 1 && viewCols <= T) {
          G = viewCols; R = Math.ceil(T / viewCols);
        }
        cell = cellSize(shape, cellPref, maxW, G);
        // A local view of 25 faces or under keeps the full cell whatever the
        // columns: a one-line layout must not shrink each face to fit the
        // encoded footprint (it is never encoded).
        if (viewOn && shape === 'stad' && T <= 25) cell = cellPref;
        // Stad squares use the fixed footprint width. Other shapes use the maxW cap.
        // An encoded stad canvas rounds UP to a row step. The dark rows under the
        // real grid are not faces; faceSrcRect sizes a face from the block width.
        // A local view is exactly the grid: padding would letterbox the tile.
        const rowsDrawn = (shape === 'stad' && !viewOn) ? stadRows(R, now) : R;
        W = alignW(G * cell); cell = W / G; H = Math.max(1, Math.round(rowsDrawn * cell)); // a multiple of 16 wide (alignW): a whole cell at the 112 default, fractional otherwise
      }
      denseNow = dense; cellNow = cell;
      const sig = frameSig();
      // A due resize is a different frame even when every source currentTime is frozen.
      const sizeDue = surf.size().w !== W || surf.size().h !== H;
      if (!sizeDue && sig !== null && sig === lastSig && now - lastRealPaint < STILL_MAX_MS) { still++; last = now; return; }
      lastSig = sig === null ? '' : sig; lastRealPaint = now;
      surf.resize(W, H);
      surf.fill('#101418', 0, 0, W, H);
      geomNote();
      if (dense) {
        for (let i = 0; i < geo.length; i++) {
          const g = geo[i], t = g.t, p = dl.at[i];
          const dx = p.x * cell, dy = p.y * cell;
          if (!g.sw || !g.sh || (t.card && t.n === 1)) { if (t.n === 1 && t.cols === 1) faceCard(dx, dy, cell, t.lbl); continue; } // no frame: a leaf shows its initial, a block stays dark until its frame
          try {
            if (t.n === 1 && t.cols === 1) drawLeaf(t, t.el, g.sw, g.sh, dx, dy, cell);
            else if (g.src) surf.blit(sourceOf(t.el), g.src.sx, g.src.sy, g.src.sw, g.src.sh, dx, dy, cell, cell); // one face of a split block
            else surf.blit(sourceOf(t.el), 0, 0, g.sw, g.srcH, dx, dy, g.w * cell, g.h * cell); // whole block, one blit
          } catch (e) {}
        }
        last = now; cost = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - now; costAvg = packAvg(costAvg, cost, costN++); drawn++; surf.present();
        return;
      }
      let f = 0;
      for (const t of order) {
        const el = t.el;
        const es = sourceOf(el);
        const ed = es ? es.size() : { w: 0, h: 0 };
        const sw = ed.w, sh = ed.h;
        for (let j = 0; j < t.n; j++) {
          if (t.hid && t.hid.has(j)) continue; // a cell this receiver hides takes no place: the grid stays gapless
          const dx = (f % G) * cell, dy = Math.floor(f / G) * cell; f++;
          // VIDEO OFF BY AN ADMIN. The cell keeps its place, because a receiver
          // cuts faces out by position and names it by its id. No pixel of the
          // source is drawn, whatever the source still sends.
          if ((t.dark || t.card) && t.n === 1) { faceCard(dx, dy, cell, t.lbl); continue; }
          // NO FRAME YET (a copy swapping in, a carrier's first key, a throttled
          // tab): the cell keeps its place and its id, like an admin's dark
          // cell, so every viewer's name for it never waits for pixels. Next
          // paint fills the face.
          if (!sw || !sh) {
            if (t.n === 1) faceCard(dx, dy, cell, t.lbl);
            continue;
          }
          try {
            if (t.n === 1 && t.cols === 1) {
              drawLeaf(t, el, sw, sh, dx, dy, cell);
            } else {
              const s = faceSrcRect(j, t.n, t.cols, sw, sh);         // block face → straight blit (overlay already baked by the sender)
              surf.blit(sourceOf(el), s.sx, s.sy, s.sw, s.sh, dx, dy, cell, cell);
            }
          } catch (e) {}
        }
      }
      last = now; cost = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - now; costAvg = packAvg(costAvg, cost, costN++); drawn++; surf.present();
    }

    const pk = {
      canvas, stream: null, track: null,
      setTile(id, ord, el, stream, meta) {
        const sid = stream ? stream.id : null;
        const prev = tiles.get(id);
        if (!el && !(meta && meta.card)) { if (fold && prev) fold.remove('t' + id); tiles.delete(id); return; }   // a card keeps its cell with no source
        if (fold) {
          if (prev && prev.streamId !== sid) fold.remove('t' + id);
          // A matching stream id can still be unfolded: the first add records
          // nothing when the audio track has not arrived yet.
          if (sid && !fold.has('t' + id)) fold.add('t' + id, stream, opts.gain == null ? 1 : opts.gain);
          else if (sid) fold.follow('t' + id, stream);
          // One seat, one source. A second tile for the same person (the cell
          // left behind when that person reclaimed the seat) must not sum again.
          const seat = (meta && meta.pid != null) ? String(meta.pid) : '';
          if (seat && fold.claimSeat) fold.claimSeat('t' + id, seat);
          if (fold.dedupeTracks) fold.dedupeTracks();
        }
        const n = Math.max(1, (meta && meta.n) | 0 || 1);
        const cols = Math.max(1, (meta && meta.cols) | 0 || n); // a bar's cols = n
        // dark: an admin turned this face's video off. blur: a moderator blurred
        // it (1 or 2). Both apply to a leaf face only; run.html decides them
        // from the room's moderation table, the same on every compositing seat.
        // ids: who sits in each of this tile's n cells (a leaf's pid, a block's
        // relayed cell list) — read back by cellIds() for the pack's own meta.
        const ids = (meta && Array.isArray(meta.ids) && meta.ids.length === n) ? meta.ids.slice() : (n === 1 && meta && meta.pid != null) ? [String(meta.pid)] : null;
        // hide: ids of cells this receiver must not show (its own row, docs/media-plane.md "One pack down the tree").
        // Only a block that names its cells can hide any: with no ids every cell shows, never a blank in their place.
        let hid = null;
        if (ids && meta && Array.isArray(meta.hide) && meta.hide.length) { const h = new Set(meta.hide.map(String)); for (let j = 0; j < n; j++) if (ids[j] != null && h.has(String(ids[j]))) (hid || (hid = new Set())).add(j); }
        tiles.set(id, { ord, el, stream, streamId: sid, n, cols, lbl: (meta && meta.lbl) || null, fit: (meta && meta.fit) || null,
          dark: !!(meta && meta.dark), card: !!(meta && meta.card), blur: Math.max(0, Math.min(2, (meta && meta.blur) | 0)), ids, hid,
          pid: (n === 1 && meta && (meta.talkPid != null || meta.pid != null)) ? String(meta.talkPid != null ? meta.talkPid : meta.pid) : null });   // a leaf's person: its talking frame is read at paint (setTalkSource); talkPid names it without naming the cell (ids)
        if (!(n === 1 && cols === 1)) arriveArm(el);
      },
      // Update just the marks (hand/talking/reaction) without touching the source
      // — called every tick from status/audio so the frame tracks speech live.
      label(id, lbl) { const t = tiles.get(id); if (t) t.lbl = lbl; },
      delTile(id) { if (fold) fold.remove('t' + id); tiles.delete(id); },
      // A part with sound and no picture (a relayed link that carries no video): summed into this pack's sound, never drawn.
      setSound(id, stream) {
        if (!stream) { pk.delSound(id); return; }
        const prev = sounds.get(id); sounds.set(id, stream);
        if (!fold) return;
        if (prev && prev.id !== stream.id) fold.remove('s' + id);
        if (!fold.has('s' + id)) fold.add('s' + id, stream, opts.gain == null ? 1 : opts.gain); else fold.follow('s' + id, stream);
        if (fold.dedupeTracks) fold.dedupeTracks();
      },
      delSound(id) { if (fold) fold.remove('s' + id); sounds.delete(id); },
      soundIds: () => [...sounds.keys()],
      // A reclaimed session retires its tracks. Drop them here too, so this
      // pack's fold does not keep summing a track the seat has already left.
      dropTracks(list) { if (fold && fold.dropTracks) fold.dropTracks(list); },
      setActive(on) { active = on !== false; }, // run.html gates a composite that has no consumer (not shipped, not displayed)
      // Resize the face cell on a LIVE packer. The power tier moves under a
      // long-lived composite (the Stage strip outlives many battery events), and
      // rebuilding the packer to change one number would mint a new stream id —
      // re-shipping to every receiver and resetting their decoders. paint()
      // re-derives the canvas from cellPref each frame, so this is enough; a
      // no-op guard keeps a per-sweep call from touching anything.
      setCell(px) { const v = Math.max(6, px | 0); if (v && v !== cellPref) { cellPref = v; lastSig = ''; } },
      // Layout columns for a local Stadium view. Ignored on an encoded pack,
      // and ignored past 25 faces (paint keeps stadiumGrid there).
      setCols(c) {
        if (!viewOn) return;
        const n = Math.round(Number(c));
        if (!isFinite(n) || n === viewCols) return;
        viewCols = n;
        lastSig = '';
      },
      // Same doctrine as setCell, for the other number the power tier moves:
      // the paint RATE. captureStream's rate is fixed at start() and is a
      // CEILING, not a promise — a canvas that paints slower simply emits
      // fewer frames (WebRTC is happy with variable frame rate, and the
      // still-frame skip above already suppresses byte-identical repaints).
      // So a live packer can be slowed and re-quickened up to its ceiling
      // without a rebuild — and a rebuild is what we are avoiding, because it
      // mints a new stream id and re-ships to every receiver.
      // Junk is REFUSED, not clamped: `v | 0` would turn a NaN from an
      // un-initialised power tier into 1fps — a frozen-looking broadcast that
      // no caller ever asked for. Only a real, positive rate moves the dial.
      setFps(v) {
        const n = Math.round(Number(v));
        if (!isFinite(n) || n <= 0) return;
        const q = Math.max(1, Math.min(60, n));
        if (q === fps) return;
        fps = q;
        if (timer) { timer(); timer = (opts.clock || bgClock())(tick, Math.max(20, 1000 / fps)); }
      },
      clearTiles() { for (const id of [...tiles.keys()]) pk.delTile(id); },
      // Debug: each tile's source element and cells (a delay recorder watches the element a face is read from).
      tilesForTest: () => {
        const rows = [...tiles].map(([id, t]) => ({ id, ord: t.ord, el: t.el, n: t.n, cols: t.cols, ids: t.ids, hid: t.hid ? [...t.hid] : null, fit: t.fit || null, lbl: t.lbl || null, pid: (t.n === 1 && t.ids && t.ids[0] != null) ? t.ids[0] : null, sound: 0, stream: t.stream || null }));
        for (const [id, stream] of sounds) rows.push({ id, ord: null, el: null, pid: null, sound: 1, stream: stream || null });
        return rows;
      },
      ids: () => [...tiles.keys()],
      // STADIUM-FACES: the person in each cell 0..count()-1, in paint order
      // (tiles by ord, a block's faces in its own order; null = unknown).
      // Only for the regular grid: the dense layout places blocks by
      // geometry, not in sequence, so a dense pack names no cells.
      cellIds() {
        if (DENSE && total() > STAD_CAP) return null;   // paint's own dense rule, decided here without waiting for a paint
        const out = [];
        const order = [...tiles.values()].sort((a, b) => (a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : 0));
        for (const t of order) for (let j = 0; j < t.n; j++) { if (t.hid && t.hid.has(j)) continue; out.push(t.ids ? (t.ids[j] == null ? null : String(t.ids[j])) : null); }
        return out;
      },
      count: total, cols: () => G, rows: () => R,
      start() {
        if (timer || !surf) return pk;
        const vTrack = surf.track();
        const aTrack = fold && fold.track();
        pk.stream = new MediaStream(aTrack ? [vTrack, aTrack] : [vTrack]);
        pk.track = vTrack;
        timer = (opts.clock || bgClock())(tick, Math.max(20, 1000 / fps)); // a Worker-backed tick while hidden: a relay seat's branch must not freeze when its tab does
        for (const t of tiles.values()) if (!(t.n === 1 && t.cols === 1)) arriveArm(t.el);
        tick();
        return pk;
      },
      // The mix lives in the context this packer was born on. A head whose context has stopped must move
      // the fold to a fresh one: the picture track stays, and only the audio track in the same stream changes,
      // so the sender can replace the voice without minting a new picture.
      reseatAudio(ac2) {
        if (!fold || !ac2) return false;
        const kept = [];
        for (const [id, t] of tiles) kept.push([id, t.stream]);
        try { fold.clear(); } catch (e) {}
        fold = createAudioFold(ac2);
        const g = opts.gain == null ? 1 : opts.gain;
        for (const [id, st] of kept) if (st) { try { fold.add('t' + id, st, g); } catch (e) {} }
        for (const [id, st] of sounds) { try { fold.add('s' + id, st, g); } catch (e) {} }
        const aTrack = fold.track();
        if (pk.stream && aTrack) {
          try {
            for (const t of pk.stream.getAudioTracks()) if (t !== aTrack) pk.stream.removeTrack(t);
            if (!pk.stream.getAudioTracks().some((t) => t === aTrack)) pk.stream.addTrack(aTrack);
          } catch (e) {}
        }
        return true;
      },
      peakNow() { return fold && fold.peakNow ? fold.peakNow() : 0; },
      // Forensics (debug audio dump): the fold's sources, and which tile holds which stream.
      foldInfo() { return { src: fold && fold.info ? fold.info() : null, tiles: [...tiles].map(([id, t]) => ({ id, sid: t.streamId ? String(t.streamId).slice(0, 8) : null, at: (t.stream && t.stream.getAudioTracks) ? t.stream.getAudioTracks().map((x) => String(x.id).slice(0, 12) + ':' + x.readyState + (x.muted ? '/muted' : '')) : null, ids: t.ids ? t.ids.map((x) => String(x).slice(0, 8)) : null })) }; },
      stop() {
        if (timer) { timer(); timer = null; }
        if (arriveT) { clearTimeout(arriveT); arriveT = null; }
        if (fold) fold.clear();
        tiles.clear(); sounds.clear();
        if (pk.track) { try { pk.track.stop(); } catch (e) {} }
        pk.stream = null; pk.track = null;
      },
      // w/h: the canvas actually being encoded and shipped. Without these the
      // single number that decides whether a feed is a portrait or a thumbnail
      // was invisible to every harness — you could read faces/cols/rows and
      // still not know the Stage was going out at 110px. The cross-device
      // harnesses (test/README.md, "ONE BOX CANNOT ANSWER…") are where stage
      // sizing has to be confirmed, and they can only report what stats() says.
      stats() { const sz = surf ? surf.size() : { w: 0, h: 0 }; return { drawn, dropped, still, cost: Math.round(cost * 10) / 10, faces: total(), cols: G, rows: R, fps, active, dense: denseNow, cell: Math.round(cellNow * 100) / 100, w: sz.w, h: sz.h }; },
    };
    return pk;
  }

  // ---- audio fold (WebAudio sum, bounded) ------------------------------------
  // A band's audio = the sum of its cells' audio tracks through per-cell gains
  // (the recorder's primitive). Callers own the AudioContext lifecycle.
  // A track retired by a reclaim stays out of every fold even while it still
  // reports live: concealment after the sender is gone sounds like static, and
  // the track object does not end until the page that holds the graph is
  // reloaded. The new session's tracks are new objects, so they are not here.
  const retiredAudio = new WeakSet();
  function retireAudioTracks(list) {
    if (!list || typeof list.length !== 'number') return;
    for (let i = 0; i < list.length; i++) { const t = list[i]; if (t && typeof t === 'object') retiredAudio.add(t); }
  }
  function trackDead(t) { return !t || t.readyState === 'ended' || retiredAudio.has(t); }
  // limiterTrim(thresholdDb, ratio) -> the gain that cancels a hard-knee (knee 0) DynamicsCompressorNode's makeup gain:
  // curve(1.0) ^ 0.6, where curve(1.0) is the compressed level of a full-scale input (Web Audio spec, makeup gain).
  function limiterTrim(thresholdDb, ratio) { const t = +thresholdDb, r = Math.max(1, +ratio); return Math.pow(Math.pow(10, t * (1 - 1 / r) / 20), 0.6); }
  function createAudioFold(ac) {
    const dest = ac.createMediaStreamDestination();
    // One tap on everything the fold sends to its destination, made once. A level read takes samples from it and
    // builds no node: a MediaStreamAudioSourceNode lives as long as its running context (disconnect does not free
    // it) and keeps pulling its track, so a node per read grows memory and CPU for the whole meeting.
    const tap = ac.createAnalyser(); tap.fftSize = 2048;
    const tapBuf = new Float32Array(tap.fftSize);
    // Safari before 14.1 has no getFloatTimeDomainData: read bytes there (128 is silence). null: no read at all.
    const tapBytes = typeof tap.getFloatTimeDomainData === 'function' ? null : new Uint8Array(tap.fftSize);
    function tapPeak() {
      let pk = 0;
      if (!tapBytes) { tap.getFloatTimeDomainData(tapBuf); for (let i = 0; i < tapBuf.length; i++) { const a = Math.abs(tapBuf[i]); if (a > pk) pk = a; } return pk; }
      if (typeof tap.getByteTimeDomainData !== 'function') return null;
      tap.getByteTimeDomainData(tapBytes); for (let i = 0; i < tapBytes.length; i++) { const a = Math.abs(tapBytes[i] - 128) / 128; if (a > pk) pk = a; }
      return pk;
    }
    // HEADROOM. The fold is additive (mix-minus, never subtraction), so several people talking at once can sum past
    // full scale, and the encoder's int16 input clips: everyone downstream hears the distortion. Every source joins
    // one bus, and the bus reaches the destination through a limiter that only acts on the loudest moments (above
    // -3 dBFS); below that the mix passes unchanged. The tap reads the bus, so peak() is the summed level itself.
    // The release holds the gain reduction for FOLD_LIMITER_RELEASE_MS: several voices summed past the threshold beat
    // against each other many times a second, and a gain that follows those beats spreads noise across the whole band.
    // Held steady, the loud stretch is only quieter, and each voice stays as clean as it arrived.
    const bus = ac.createGain();
    let limiter = null;
    if (typeof ac.createDynamicsCompressor === 'function') {
      try {
        limiter = ac.createDynamicsCompressor();
        limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20;
        limiter.attack.value = 0.002; limiter.release.value = TM.FOLD_LIMITER_RELEASE_MS / 1000;
      } catch (e) { limiter = null; }
    }
    // UNITY BELOW THE THRESHOLD. A DynamicsCompressorNode always applies a makeup gain, (1 / curve(1.0)) ^ 0.6 by the
    // Web Audio spec (+1.71 dB for these settings, measured in Chromium, WebKit and Firefox); folds nest down the tree, so
    // uncorrected a voice three folds away would arrive 5 dB hot. The trim takes it back out, so the limiter is unity
    // below its threshold as meant.
    let trim = null;
    if (limiter) { trim = ac.createGain(); trim.gain.value = limiterTrim(limiter.threshold.value, limiter.ratio.value); }
    // THE MASTER: one gain after the limiter, 1 unless this page's own Replay ducks what it hears (js/core/media
    // plane-browser.js replay ear). `out` is the sum before it, what the person hears at full level: the Replay ring
    // records there, so a ducked stretch is still kept whole.
    const master = ac.createGain();
    if (limiter) { bus.connect(limiter); limiter.connect(trim); trim.connect(master); } else bus.connect(master);
    master.connect(dest);
    bus.connect(tap);
    // A MIX OF NOBODY IS SILENCE, SENT (L29.5). With no source in it a stream destination stops: no packet at all (Chromium,
    // WebKit). Receivers read an owed copy by its arrival, so a row head whose mix lost its last voice (the only person of the
    // other row left) read as mute and was moved while it spoke. A zero source keeps the empty mix flowing: DTX, a few packets
    // a second. It ends with the fold (clear), so a dropped fold is not kept alive by it.
    let floor = null;
    function floorOn() {
      if (floor || typeof ac.createConstantSource !== 'function') return;
      floor = ac.createConstantSource(); floor.offset.value = 0; floor.connect(bus); floor.start();
    }
    function floorOff() { const f = floor; floor = null; if (f) { try { f.stop(); f.disconnect(); } catch (e) {} } }
    floorOn();
    const srcs = new Map(); // key -> { src, gain }
    const waiting = new Map(); // key -> { stream, fn } until an audio track exists
    function dropWait(key) {
      const w = waiting.get(key);
      if (!w) return;
      waiting.delete(key);
      try { w.stream.removeEventListener('addtrack', w.fn); } catch (e) {}
    }
    // A source node built against a muted or silent track stays silent after
    // the samples start. Bind a fresh node for the same track and gain.
    // An ended track left behind by a renegotiation is not a source: the
    // live one (the track still in the container) is.
    function liveAudioTrack(stream) {
      const ts = stream && stream.getAudioTracks ? stream.getAudioTracks() : [];
      let last = null;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i];
        if (trackDead(t)) continue;
        last = t; // the newest track is this session, even while it is still muted
      }
      return last;
    }
    function bindSource(rec) {
      const src = ac.createMediaStreamSource(new MediaStream([rec.track]));
      src.connect(rec.gain);
      return src;
    }
    function attach(key, stream, gain) {
      if (srcs.has(key)) return true;
      const t = liveAudioTrack(stream);
      if (!t) return false;
      try {
        floorOn();
        const g = ac.createGain(); g.gain.value = gain == null ? 1 : gain;
        g.connect(bus);
        const rec = { src: null, gain: g, track: t, onUnmute: null };
        rec.src = bindSource(rec);
        srcs.set(key, rec);
        // `unmute` is the honest edge when the browser raises it. Silence
        // frames never do — the caller reseats those from a later sample.
        rec.onUnmute = () => {
          const cur = srcs.get(key);
          if (!cur || cur.track !== t) return;
          try { if (cur.src) cur.src.disconnect(); } catch (e) {}
          try { cur.src = bindSource(cur); } catch (e) {}
        };
        try { t.addEventListener('unmute', rec.onUnmute); } catch (e) {}
        return true;
      } catch (e) { return false; }
    }
    const api = {
      dest, track: () => dest.stream.getAudioTracks()[0] || null,
      out: trim || bus,
      // The level after the limiter (the Replay's duck), ramped over rampMs so the change makes no click.
      master(v, rampMs) { try { const t = ac.currentTime; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(v, t, Math.max(0.001, (rampMs || 0) / 1000 / 3)); } catch (e) { master.gain.value = v; } },
      has: (key) => srcs.has(key),
      // Peak sample level of the folded sound over ms milliseconds (0..1), read from the one tap; null when the tap
      // cannot be read on this browser.
      peak(ms) {
        return new Promise((resolve) => {
          let peak = 0; const t0 = Date.now();
          const step = () => {
            try { const p = tapPeak(); if (p == null) { resolve(null); return; } if (p > peak) peak = p; } catch (e) { resolve(null); return; }
            if (Date.now() - t0 < (ms || 0)) { setTimeout(step, 40); return; }
            resolve(peak);
          };
          step();
        });
      },
      add(key, stream, gain) {
        if (srcs.has(key) || !stream) return;
        if (attach(key, stream, gain)) { dropWait(key); return; }
        if (stream.getAudioTracks()[0]) return; // the track is there; the graph refused it
        dropWait(key);
        const fn = (ev) => {
          const tr = ev && ev.track;
          if (tr && tr.kind && tr.kind !== 'audio') return;
          if (attach(key, stream, gain)) dropWait(key);
        };
        try {
          stream.addEventListener('addtrack', fn);
          waiting.set(key, { stream, fn });
          // The track can land between the empty check and the listener.
          if (attach(key, stream, gain)) dropWait(key);
        } catch (e) {}
      },
      remove(key) {
        dropWait(key);
        const s = srcs.get(key);
        if (!s) return;
        if (s.onUnmute && s.track) { try { s.track.removeEventListener('unmute', s.onUnmute); } catch (e) {} }
        // Separate tries: a source that will not disconnect must not leave its
        // gain on the bus. The key would be gone and the sound would stay.
        try { if (s.src) s.src.disconnect(); } catch (e) {}
        try { s.gain.disconnect(); } catch (e) {}
        srcs.delete(key);
      },
      // Replace the source node. The gain stays, so a moderator mute holds.
      // Unknown key is a no-op. Pass the stream's current live track when a
      // renegotiation swapped the object under the same container id — the
      // node stored at attach is then bound to a track that has ended.
      // The new node is built before the old one is dropped, so a failed
      // bind leaves the ear as it was.
      rebind(key, track) {
        const s = srcs.get(key);
        if (!s) return false;
        const t = track || s.track;
        if (trackDead(t)) { this.remove(key); return false; }
        const prev = s.track;
        s.track = t;
        let next = null;
        try { next = bindSource(s); }
        catch (e) { s.track = prev; return false; }
        try { if (s.src) s.src.disconnect(); } catch (e) {}
        s.src = next;
        if (t !== prev && s.onUnmute) {
          if (prev) { try { prev.removeEventListener('unmute', s.onUnmute); } catch (e) {} }
          try { t.addEventListener('unmute', s.onUnmute); } catch (e) {}
        }
        return true;
      },
      // The SAME container id can come back as a NEW object with new tracks:
      // a rebuilt pair hands a row head that seat's stream again under its
      // old id. The node bound at add() then reads the old pc's track, which
      // has ended, and the band drops that voice (e2e-sixth-rebuild). Follow
      // the container's live track. Same track: no-op.
      follow(key, stream) {
        if (!srcs.has(key) || !stream) return false;
        const t = liveAudioTrack(stream);
        // No live track: the ended or retired one must leave the sum. Leaving
        // the key in place kept a dead source on the bus until the page reloaded.
        if (!t) { this.remove(key); return false; }
        if (t === srcs.get(key).track) return false;
        return this.rebind(key, t);
      },
      // One seat sums once. The key just attached wins; an earlier key for the
      // same seat is the copy a reclaim left behind.
      claimSeat(key, seat) {
        const s = srcs.get(key);
        if (!s) return;
        s.seat = seat == null ? '' : String(seat);
        if (!s.seat) return;
        for (const [k, r] of [...srcs]) {
          if (k === key || r.seat !== s.seat) continue;
          if (trackDead(s.track) && !trackDead(r.track)) { this.remove(key); return; }
          this.remove(k);
        }
      },
      // The same track object under two keys is the same voice twice.
      dedupeTracks() {
        const seen = new Map();
        for (const [k, r] of [...srcs]) {
          if (!r.track || !srcs.has(k)) continue;
          const prev = seen.get(r.track);
          if (prev != null && srcs.has(prev)) this.remove(prev);
          seen.set(r.track, k);
        }
      },
      dropTracks(list) {
        if (!list || typeof list.length !== 'number') return;
        const drop = new Set();
        for (let i = 0; i < list.length; i++) if (list[i]) drop.add(list[i]);
        if (!drop.size) return;
        for (const [k, r] of [...srcs]) if (r.track && drop.has(r.track)) this.remove(k);
      },
      scrub() {
        for (const [k, r] of [...srcs]) if (trackDead(r.track)) this.remove(k);
      },
      // Drive a folded source's gain in place. 0 silences it and the node stays.
      // An unknown key is a no-op.
      setGain(key, v) { const s = srcs.get(key); if (s && s.gain.gain.value !== v) s.gain.gain.value = v; },
      clear() { for (const k of new Set([...srcs.keys(), ...waiting.keys()])) this.remove(k); floorOff(); },
      keys: () => [...srcs.keys()],
      // Debug meters: a source's gain node (its level as the fold plays it). Read-only use; null for an unknown key.
      gainOf: (key) => { const s = srcs.get(key); return s ? s.gain : null; },
      // Forensics (debugDump audio): the bus's peak in the tap's current window, and each source's track and gain.
      peakNow() { let pk = 0; try { pk = tapPeak() || 0; } catch (e) {} return +pk.toFixed(3); },
      info() { const o = []; for (const [k, r] of srcs) o.push({ k, g: +r.gain.gain.value.toFixed(2), tr: r.track ? r.track.readyState + (r.track.muted ? '/muted' : '') + (r.track.enabled ? '' : '/off') : null, tid: r.track && r.track.id ? String(r.track.id).slice(0, 12) : null, seat: r.seat || null }); for (const k of waiting.keys()) o.push({ k, wait: true }); return o; },
      // What the fold sums right now, for a player that plays the same voices without the fold (createFoldPlayer).
      parts() { const o = []; for (const [k, r] of srcs) if (r.track && !trackDead(r.track)) o.push({ k, track: r.track, gain: +r.gain.gain.value }); return o; },
    };
    // A pitch-safe way to HEAR this fold (createFoldPlayer): its parts in elements, never its WebAudio output.
    api.player = (onBlocked, onGone) => createFoldPlayer(api, { onBlocked, onGone });
    const outT = api.track();
    if (outT) foldByTrack.set(outT, api);
    return api;
  }
  // The fold that made this track (its destination's output), or null.
  const foldByTrack = new WeakMap();
  function foldOfTrack(t) { return (t && foldByTrack.get(t)) || null; }

  // ---- hearing a fold (pitch-safe) -------------------------------------------
  // A fold's output is a track made by WebAudio. Played in an <audio>, Chromium renders such a track through a
  // clock bridge (TrackAudioRenderer's AudioShifter) that RESAMPLES to absorb any gap between the context's clock
  // and the speaker's: after one render hiccup on a busy phone it plays the backlog up to 10% fast (the clamp) for
  // ~20 s, so every voice in it comes out a semitone and a half high and drifts back (on an Android phone a
  // 1000 Hz tone played at 1100 Hz for 12 s after one 500 ms render stall). The fold still sums for the wire, the
  // meters and the level reads; what a person HEARS
  // plays its parts instead: each remote track in its own element, so WebRTC's jitter buffer (NetEq, which keeps
  // pitch when it catches up) is the only buffer and the sum happens in the output mixer. Same mix, same
  // mix-minus, same gains. The object wears the element surface the callers drive (volume, muted, srcObject,
  // paused, play, pause), like wkStageSink; srcObject still reads the fold's stream for the analysers.
  function createFoldPlayer(fold, opts) {
    const o = opts || {};
    const mkEl = o.makeEl || (() => { const a = new Audio(); a.autoplay = true; return a; });
    const kids = new Map(); // track -> { el, gain }
    let vol = 1, muted = false, paused = false, stopped = false, timer = null;
    let bound = (fold.dest && fold.dest.stream) || null; // what srcObject reads: the fold's stream, or the container a caller bound (its sound is this fold)
    // A part that is itself a fold's output plays as that fold's parts (never a WebAudio track in an element).
    function flat(f, g, out, depth) {
      for (const p of f.parts()) {
        const inner = depth < 4 ? foldOfTrack(p.track) : null;
        if (inner) flat(inner, g * p.gain, out, depth + 1);
        else out.set(p.track, Math.max(out.get(p.track) || 0, g * p.gain));
      }
      return out;
    }
    function level(k) { const v = Math.max(0, Math.min(1, vol * k.gain)); try { k.el.volume = v; } catch (e) {} k.el.muted = muted || !(v > 0); }
    // k.ok: the part has played. A part the platform later pauses (a call, another app's sound) is played again at the next
    // sync; a part the browser refused waits for the owner's tap path (onBlocked), never a retry on this timer.
    function playKid(k) { if (paused || stopped) return null; let pr = null; try { pr = k.el.play(); } catch (e) { k.ok = false; if (o.onBlocked) o.onBlocked(k.el, e); } if (pr && pr.then) pr.then(() => { k.ok = true; }, (e) => { k.ok = false; if (o.onBlocked) o.onBlocked(k.el, e); }); return pr; }
    // A part let go tells the owner (onGone): an element it holds as refused has no source now and can never play.
    function dropKid(k) { try { k.el.pause(); k.el.srcObject = null; } catch (e) {} if (o.onGone) { try { o.onGone(k.el); } catch (e) {} } }
    function sync() {
      if (stopped) return;
      let want; try { want = flat(fold, 1, new Map(), 0); } catch (e) { return; }
      for (const [t, k] of [...kids]) if (!want.has(t)) { dropKid(k); kids.delete(t); }
      for (const [t, g] of want) {
        let k = kids.get(t);
        if (!k) { k = { el: mkEl(), gain: g }; k.el.srcObject = new MediaStream([t]); kids.set(t, k); level(k); playKid(k); }
        else { if (k.gain !== g) { k.gain = g; level(k); } if (!k.el.paused) k.ok = true; else if (k.ok) playKid(k); }
      }
    }
    function stop() { stopped = true; if (timer) { clearInterval(timer); timer = null; } for (const k of kids.values()) dropKid(k); kids.clear(); }
    const pl = {
      direct: true,
      get srcObject() { return stopped ? null : bound; },
      set srcObject(v) { if (v == null) stop(); else bound = v; },
      get volume() { return vol; }, set volume(v) { vol = +v; for (const k of kids.values()) level(k); },
      get muted() { return muted; }, set muted(v) { muted = !!v; for (const k of kids.values()) level(k); },
      get paused() { return paused || stopped; },
      get readyState() { return stopped ? 0 : 4; },
      play() { if (stopped) return Promise.resolve(); paused = false; sync(); return Promise.all([...kids.values()].map((k) => k.el.play().then(() => { k.ok = true; }))).then(() => undefined); },
      pause() { paused = true; for (const k of kids.values()) { try { k.el.pause(); } catch (e) {} } },
      sync, stop, fold,
      // this track plays here already (at whatever gain, 0 included): what waits for it can be let go without a hole
      ready: (t) => { const k = kids.get(t); return !!k && !k.el.paused && k.el.currentTime > 0; },
      kids: () => [...kids].map(([t, k]) => ({ tid: String(t.id).slice(0, 12), g: +k.gain.toFixed(2), p: !!k.el.paused, m: !!k.el.muted, v: +(+k.el.volume || 0).toFixed(2) })),
    };
    sync();
    // The fold's membership changes at its owner's sweeps; follow it (a few elements, cheap).
    timer = setInterval(sync, o.syncMs || 400);
    return pl;
  }

  GifOS.meshMedia = { workerClock, createBgClock, coverBox, fitBox, createAudioFold, limiterTrim, packGrid, stadiumGrid, stadiumTiny, cellSize, faceSrcRect, cellCrop, createPacker, setTalkSource, retireAudioTracks, foldOfTrack, createFoldPlayer };
})(typeof window !== 'undefined' ? window : globalThis);
