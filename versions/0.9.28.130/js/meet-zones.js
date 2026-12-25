/*
 * meet-zones.js — 0.9.23b geometry: Stage, Row, Stadium. Pure, no DOM.
 *
 * The Row is always there (you are always in your own row). The Stage and
 * the Stadium only take space when they have someone in them.
 *   Stage:   people pack by count (1 true aspect, 2 squares, 3 hero+2
 *            squares, 4 a 2x2, 5 hero+2x2). A screen or an app is separate.
 *   Row:     squares, the largest centered square of whatever arrives.
 *   Stadium: one composite. The layout gives it an area (Fit's share of
 *            the screen, Scroll's square, the free room beside a share).
 *            stadFit then picks the grid whose cells are as large as
 *            possible without passing a row tile or that area, and centres
 *            the tile in the area. A missing count is treated as equal to
 *            the row. Beside a Stage the area stays the smaller region.
 * Fit puts everyone on one screen. Scroll keeps faces big and lets the
 * people area scroll.
 * Layer: Core.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  const GifOS = root.GifOS = root.GifOS || {};
  GifOS.meetZones = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const GAP = 8;
  // Stadium squares are this share of a Row square, and never bigger.
  const STAD_RATIO = 0.5;
  // Scroll keeps faces at least this big (px).
  const SCROLL_ROW_MIN = { desk: 180, phone: 150 };
  const SCROLL_STAD_MIN = { desk: 90, phone: 72 };
  // Fit's floor: below this a face is not readable, so the rest scroll.
  const FIT_ROW_MIN = { desk: 96, phone: 96 };
  const FIT_STAD_MIN = { desk: 40, phone: 40 };

  function perLine(w, side, gap) { return Math.max(1, Math.floor((w + gap) / (side + gap))); }
  function lastCount(n, per) { const r = n % per; return r === 0 ? per : r; }
  // Beside a share, do not leave one face on a line of its own (2/2/1, or
  // five then one) when another count fills every line. Fewer across keeps
  // the square; one more across shrinks it so the extra column fits.
  function choosePer(n, w, side, gap, avoidLone) {
    const fit = Math.max(1, perLine(w, Math.max(1, side), gap));
    const per = Math.min(fit, Math.max(1, n));
    // One across is a column: every line holds one face, none is left alone.
    if (!avoidLone || !(n > 1) || per === 1 || lastCount(n, per) !== 1) return { per: per, side: side };
    for (let p = per - 1; p >= 2; p--) {
      if (lastCount(n, p) !== 1) return { per: p, side: side };
    }
    for (let p = per + 1; p <= n; p++) {
      if (lastCount(n, p) === 1) continue;
      const shrunk = Math.floor((w - (p - 1) * gap) / p);
      if (shrunk >= 1) return { per: p, side: shrunk };
    }
    return { per: per, side: side };
  }

  // The side that fills a line exactly with as many tiles as fit at `side`.
  function snap(w, side, gap) {
    const k = perLine(w, side, gap);
    return Math.min(side * 1.25, (w - (k - 1) * gap) / k);
  }

  // Height the people area needs with Row side s and Stadium side t.
  function peopleH(nr, ns, w, s, t, gap, avoidLone) {
    const rs = nr ? choosePer(nr, w, s, gap, avoidLone) : null;
    const ts = ns ? choosePer(ns, w, t, gap, avoidLone) : null;
    const lr = rs ? Math.ceil(nr / rs.per) : 0;
    const ls = ts ? Math.ceil(ns / ts.per) : 0;
    const sh = rs ? rs.side : 0, th = ts ? ts.side : 0;
    let h = 0;
    if (lr) h += lr * sh + (lr - 1) * gap;
    if (ls) h += (h ? gap : 0) + ls * th + (ls - 1) * gap;
    return h;
  }

  // Largest Row side that fits (Fit). Stadium follows at STAD_RATIO.
  function fitSide(nr, ns, w, h, gap, avoidLone) {
    let lo = 1, hi = Math.max(1, Math.min(w, h));
    if (!ns && nr === 1) return Math.floor(hi);
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const t = ns ? Math.max(1, mid * STAD_RATIO) : 0;
      if (peopleH(nr, ns, w, mid, t, gap, avoidLone) <= h) lo = mid; else hi = mid;
    }
    return Math.floor(lo);
  }

  // Lay n squares of side `side` in centered lines from y. Returns the rects
  // and the y under the last line.
  function flow(ids, tier, box, side, y, gap, avoidLone) {
    const out = [];
    const picked = choosePer(ids.length, box.w, side, gap, avoidLone);
    side = picked.side;
    const per = picked.per;
    for (let i = 0; i < ids.length; i += per) {
      const k = Math.min(per, ids.length - i);
      const lineW = k * side + (k - 1) * gap;
      let x = box.x + (box.w - lineW) / 2;
      for (let j = 0; j < k; j++) {
        out.push({ id: ids[i + j], tier: tier, x: x, y: y, w: side, h: side, fit: 'cover' });
        x += side + gap;
      }
      y += side + gap;
    }
    return { rects: out, y: ids.length ? y - gap : y };
  }

  // Group rects into rows that share a y.
  function rowsOf(rects) {
    const rows = [];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      let row = null;
      for (let k = 0; k < rows.length; k++) if (Math.abs(rows[k].y - r.y) < 0.5) row = rows[k];
      if (!row) { row = { y: r.y, items: [] }; rows.push(row); }
      row.items.push(r);
    }
    rows.sort((a, b) => a.y - b.y);
    return rows;
  }

  // Fit leaves no empty band under the last row. Leftover height goes into
  // the rows, so the dock floats over the bottom faces instead of sitting
  // past them. Width stays, so a square that already fills the height stays
  // a square. Scroll is unchanged.
  function fillBand(rects, box, gap) {
    if (!rects.length) return;
    const rows = rowsOf(rects);
    let bottom = box.y;
    for (let i = 0; i < rects.length; i++) bottom = Math.max(bottom, rects[i].y + rects[i].h);
    const slack = box.y + box.h - bottom;
    if (slack <= 1) return;
    const extra = slack / rows.length;
    let y = box.y;
    for (let i = 0; i < rows.length; i++) {
      const h = rows[i].items[0].h + extra;
      for (let j = 0; j < rows[i].items.length; j++) {
        rows[i].items[j].y = y;
        rows[i].items[j].h = h;
      }
      y += h + gap;
    }
  }

  // A people column beside a share is centered, which left a strip past the
  // last face. Shift each row so it ends on the box edge. The share already
  // meets the other edge, so the tiles together reach both sides. The
  // stadium area stays put: the tile is centred in that area afterwards.
  function pinEnd(rects, box) {
    const rows = rowsOf(rects);
    const edge = box.x + box.w;
    for (let k = 0; k < rows.length; k++) {
      let right = -Infinity;
      const items = [];
      for (let j = 0; j < rows[k].items.length; j++) {
        const r = rows[k].items[j];
        if (r.tier === 'stad') continue;
        items.push(r);
        right = Math.max(right, r.x + r.w);
      }
      if (!items.length) continue;
      const shift = edge - right;
      if (shift > 0.5) for (let j = 0; j < items.length; j++) items[j].x += shift;
    }
  }

  // Squares of `side`, `per` across, short lines centered. Does not go back
  // through perLine: a side that fills the width lands on n.999 and floors
  // to one fewer column.
  function placeRows(ids, box, side, per, y, gap, width) {
    const out = [];
    const n = Math.max(1, per | 0);
    const tw = width > 0 ? width : side;
    for (let i = 0; i < ids.length; i += n) {
      const k = Math.min(n, ids.length - i);
      const lineW = k * tw + (k - 1) * gap;
      let x = box.x + (box.w - lineW) / 2;
      for (let j = 0; j < k; j++) {
        out.push({ id: ids[i + j], tier: 'row', x: x, y: y, w: tw, h: side, fit: 'cover' });
        x += tw + gap;
      }
      y += side + gap;
    }
    return { rects: out, y: ids.length ? y - gap : y };
  }

  // A forgotten count shares the screen about in half. It does not
  // postage-stamp, and it does not take the rest of the screen.
  function faceCount(stadCount, rowN) {
    return stadCount > 0 ? stadCount | 0 : Math.max(1, rowN);
  }

  // Equal counts are half. A larger stadium grows toward two thirds.
  // A smaller one falls toward 0.28.
  function stadShare(rowN, stadN) {
    const ratio = stadN / Math.max(1, rowN);
    let share = ratio >= 1 ? 0.5 + (1 / 6) * (1 - 1 / ratio) : 0.28 + 0.22 * ratio;
    if (share > 2 / 3) share = 2 / 3;
    if (share < 0.28) share = 0.28;
    return share;
  }

  function gridOf(n) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, n))));
    const rows = Math.max(1, Math.ceil(Math.max(1, n) / cols));
    return { cols: cols, rows: rows };
  }

  // The packed stadium's column count (js/mesh-media.js stadiumGrid), copied
  // here so this file stays free of that module. Used only past 25 faces;
  // at 25 and under the fit chooses columns itself.
  const STAD_PACK_COLS = 5, STAD_PACK_CAP = 100;
  function stadPackCols(n) {
    if (n <= 25) return Math.max(1, Math.ceil(Math.sqrt(Math.max(1, n))));
    if (n <= STAD_PACK_CAP) return STAD_PACK_COLS;
    const capRows = Math.ceil(STAD_PACK_CAP / STAD_PACK_COLS);
    return Math.max(STAD_PACK_COLS, Math.round(Math.sqrt(n * STAD_PACK_COLS / capRows)));
  }

  // Largest square cell that fits area for n faces, then the tile centred
  // in the area. cell never passes rowSide when a row tile exists (rowSide
  // 0: no cap). At 25 faces and under every column count is tried; past 25
  // the packed shape is kept and only the cell scales. Ties within half a
  // pixel: fewer empty cells, then the grid closer to square.
  function stadFit(area, n, rowSide) {
    const box = area || { x: 0, y: 0, w: 0, h: 0 };
    const N = Math.max(0, n | 0);
    const aw = box.w > 0 ? box.w : 0;
    const ah = box.h > 0 ? box.h : 0;
    const ax = box.x || 0, ay = box.y || 0;
    if (!(N >= 1) || !(aw > 0) || !(ah > 0)) return { x: ax, y: ay, w: 0, h: 0, cols: 1, rows: 1, cell: 0 };
    const cap = rowSide > 0 ? rowSide : Infinity;
    const list = [];
    if (N > 25) list.push(stadPackCols(N));
    else for (let c = 1; c <= N; c++) list.push(c);
    const cands = [];
    for (let i = 0; i < list.length; i++) {
      const cols = list[i];
      const rows = Math.ceil(N / cols);
      let cell = Math.min(aw / cols, ah / rows);
      if (!(cell > 0)) continue;
      if (cell > cap) cell = cap;
      cands.push({ cols: cols, rows: rows, cell: cell, empty: cols * rows - N, square: Math.abs(cols / rows - 1) });
    }
    let maxCell = 0;
    for (let i = 0; i < cands.length; i++) if (cands[i].cell > maxCell) maxCell = cands[i].cell;
    let best = null;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (c.cell < maxCell - 0.5) continue;
      if (!best || c.empty < best.empty || (c.empty === best.empty && (c.square < best.square - 1e-12 || (Math.abs(c.square - best.square) <= 1e-12 && c.cols < best.cols)))) best = c;
    }
    if (!best) return { x: ax, y: ay, w: 0, h: 0, cols: 1, rows: 1, cell: 0 };
    const tw = best.cols * best.cell, th = best.rows * best.cell;
    return { x: ax + (aw - tw) / 2, y: ay + (ah - th) / 2, w: tw, h: th, cols: best.cols, rows: best.rows, cell: best.cell };
  }

  // One composite: the rect the layout drew is the area. Replace it with
  // the centred tile and remember the area it was fitted in.
  function fitStadTile(res, opts) {
    if (!res || !res.rects) return res;
    const sts = [];
    for (let i = 0; i < res.rects.length; i++) if (res.rects[i].tier === 'stad') sts.push(res.rects[i]);
    if (sts.length !== 1) return res;
    const st = sts[0];
    let rowSide = 0, rows = 0;
    for (let i = 0; i < res.rects.length; i++) {
      const r = res.rects[i];
      if (r.tier !== 'row') continue;
      rows++;
      const face = Math.min(r.w, r.h);
      if (face > rowSide) rowSide = face;
    }
    const area = { x: st.x, y: st.y, w: st.w, h: st.h };
    const nFaces = faceCount(opts && opts.stadCount, rows);
    const fit = stadFit(area, nFaces, rows ? rowSide : 0);
    st.x = fit.x; st.y = fit.y; st.w = fit.w; st.h = fit.h;
    st.cols = fit.cols; st.rows = fit.rows; st.cell = fit.cell; st.n = nFaces;
    st.area = area;
    if (fit.cell > 0) res.stadSide = fit.cell;
    return res;
  }

  // Estimated cell if the one video were a grid. The video is not cut.
  function cellOf(w, h, n) {
    const g = gridOf(n);
    return Math.min(w / g.cols, h / g.rows);
  }

  // Shrink the side that sets the cell, once, so a person in the composite
  // is not past a row tile. 1.15 keeps a 4% gap from thrashing five and five.
  function capBox(w, h, faces, rowSide) {
    const limit = rowSide * 1.15;
    const g = gridOf(faces);
    const cw = w / g.cols, ch = h / g.rows;
    if (Math.min(cw, ch) <= limit + 0.5) return { w: w, h: h };
    if (cw <= ch) return { w: Math.min(w, limit * g.cols), h: h };
    return { w: w, h: Math.min(h, limit * g.rows) };
  }

  // The row keeps a readable band before the stadium takes its share.
  function minRowBand(n, w, gap) {
    const floor = 64;
    let per = Math.floor((w + gap) / (floor + gap));
    if (!(per >= 1)) per = 1;
    if (per > n) per = n;
    const side = Math.min(floor, (w - (per - 1) * gap) / per);
    const lines = Math.ceil(n / per);
    return lines * Math.max(1, side) + (lines - 1) * gap;
  }

  // A row packing is judged by the tile it really draws. fillBand gives each
  // line the band's leftover height, so a square with height to spare is
  // drawn taller than wide: five squares on one line in a tall band became
  // five slivers a quarter as wide as tall (a real meeting in full screen, 0.9.25).
  // The face is the largest square inside the drawn tile, min(w, h). A
  // packing whose tile keeps a sane shape (SHAPE_MIN) beats one that does
  // not, then the larger face wins, and a full last line breaks near-ties.
  // A packing limited by height draws its tiles as wide as the line's cells
  // (up to 16:9, cover), so the lines still fill the width.
  const SHAPE_MIN = 0.5;
  const SHAPE_MAX = 16 / 9;
  const SLACK_WEIGHT = 40;
  function packings(n, w, maxH, gap) {
    const out = [];
    for (let per = 1; per <= n; per++) {
      const cw = (w - (per - 1) * gap) / per;
      if (!(cw > 1)) continue;
      const lines = Math.ceil(n / per);
      const ch = (maxH - (lines - 1) * gap) / lines;
      if (!(ch > 1)) continue;
      const side = Math.min(cw, ch);
      const tw = Math.min(cw, side * SHAPE_MAX); // drawn width
      const shape = tw / ch; // drawn width over drawn height after the fill
      const last = n % per || per;
      const slack = (w - (last * tw + (last - 1) * gap)) / Math.max(1, w);
      const score = (shape >= SHAPE_MIN - 1e-9 ? 100000 : 0) + side + (1 - Math.max(0, Math.min(1, slack))) * SLACK_WEIGHT;
      out.push({ per: per, side: side, w: tw, slack: slack, last: last, fits: true, lines: lines, shape: shape, score: score });
    }
    return out;
  }
  function packChoice(n, w, maxH, gap) {
    let best = null;
    for (const c of packings(n, w, maxH, gap)) if (!best || c.score > best.score) best = c;
    if (!best) {
      const per = Math.max(1, n);
      best = { per: per, side: Math.max(1, Math.min((w - (per - 1) * gap) / per, maxH)), slack: 0, last: n, fits: false, lines: 1 };
    }
    return best;
  }

  // A packing the person cap already allows keeps five and five near half.
  // A line of one face is not that packing. Otherwise the natural packing
  // stands and the stadium shrinks once.
  function packFor(n, w, maxH, gap, stadW, stadH, faces) {
    const natural = packChoice(n, w, maxH, gap);
    if (cellOf(stadW, stadH, faces) <= natural.side * 1.15 + 0.5) return natural;
    let alt = null;
    for (const c of packings(n, w, maxH, gap)) {
      if (c.last === 1 && n > 1) continue;
      if (c.slack > 0.45) continue;
      if (cellOf(stadW, stadH, faces) > c.side * 1.15 + 0.5) continue;
      if (!alt || c.score > alt.score) alt = c;
    }
    return alt || natural;
  }

  // One composite, and no Stage. Fit's share follows the face count. Scroll
  // keeps the row size it already had and starts from a full-width square,
  // then both stop when a person inside the composite would be larger than
  // a row tile. The row is repacked once into the band that shrink frees.
  // forceStack: Fit with no share keeps the stadium in a bottom band on a
  // wide screen too (the row floats above it).
  function compositePeople(row, stad, box, phone, gallery, gap, stadCount, forceStack, headH) {
    const nr = row.length;
    const id = stad[0];
    const faces = faceCount(stadCount, nr);
    if (gallery === 'scroll') {
      const k = phone ? 'phone' : 'desk';
      let s = nr ? Math.min(box.w, Math.max(SCROLL_ROW_MIN[k], fitSide(nr, 0, box.w, box.h, gap))) : 0;
      if (nr) s = phone && s <= box.h ? Math.min(box.h, snap(box.w, s, gap)) : snap(box.w, s, gap);
      const H = headH > 0 ? headH : 0;
      const heads = [];
      if (H && nr) heads.push({ key: 'row', x: box.x, y: box.y, w: box.w, h: H });
      const a = nr ? flow(row, 'row', box, s, box.y + (H && nr ? H : 0), gap, false) : { rects: [], y: box.y };
      let y = a.rects.length ? a.y + gap : box.y;
      if (H) { heads.push({ key: 'stad', x: box.x, y: y, w: box.w, h: H }); y += H; }
      let side = box.w;
      if (nr) {
        const g = gridOf(faces);
        const span = Math.max(g.cols, g.rows);
        const limit = s * 1.15;
        if (side / span > limit) side = Math.min(box.w, limit * span);
      }
      const x = box.x + (box.w - side) / 2;
      const st = { id: id, tier: 'stad', x: x, y: y, w: side, h: side, fit: 'contain' };
      const total = (y - box.y) + side;
      return { rects: a.rects.concat([st]), contentH: Math.max(box.h, total), side: s, stadSide: side, tooSmall: side < 28, heads: heads };
    }
    if (!nr) {
      const st = { id: id, tier: 'stad', x: box.x, y: box.y, w: box.w, h: box.h, fit: 'contain' };
      return { rects: [st], contentH: box.h, side: 0, stadSide: Math.min(box.w, box.h), tooSmall: Math.min(box.w, box.h) < 28 };
    }
    const share = stadShare(nr, faces);
    const wide = !forceStack && box.w >= box.h * 1.05;
    if (!wide) {
      let stadH = box.h * share;
      const room = box.h - gap - minRowBand(nr, box.w, gap);
      if (stadH > room) stadH = Math.max(box.h * 0.28, room);
      let rowH = Math.max(1, box.h - stadH - gap);
      let picked = packFor(nr, box.w, rowH, gap, box.w, stadH, faces);
      let stadW = box.w;
      const capped = capBox(stadW, stadH, faces, picked.side);
      const changed = Math.abs(capped.w - stadW) > 0.5 || Math.abs(capped.h - stadH) > 0.5;
      stadW = capped.w;
      stadH = capped.h;
      if (changed) {
        rowH = Math.max(1, box.h - stadH - gap);
        picked = packChoice(nr, box.w, rowH, gap);
      }
      const rowBox = { x: box.x, y: box.y, w: box.w, h: rowH };
      const a = placeRows(row, rowBox, picked.side, picked.per, rowBox.y, gap, picked.w);
      fillBand(a.rects, rowBox, gap);
      const st = { id: id, tier: 'stad', x: box.x + (box.w - stadW) / 2, y: box.y + rowH + gap, w: stadW, h: stadH, fit: 'contain' };
      return { rects: a.rects.concat([st]), contentH: box.h, side: picked.side, stadSide: Math.min(st.w, st.h), tooSmall: Math.min(st.w, st.h) < 28 };
    }
    let stadW = Math.min(box.w * share, box.w * 2 / 3);
    if (box.w - stadW - gap < 72) stadW = Math.max(1, box.w - gap - 72);
    let colW = box.w - stadW - gap;
    let stadH = box.h;
    let picked = packFor(nr, colW, box.h, gap, stadW, stadH, faces);
    const capped = capBox(stadW, stadH, faces, picked.side);
    const changed = Math.abs(capped.w - stadW) > 0.5 || Math.abs(capped.h - stadH) > 0.5;
    stadW = capped.w;
    stadH = capped.h;
    colW = box.w - stadW - gap;
    if (changed) picked = packChoice(nr, colW, box.h, gap);
    const col = { x: box.x, y: box.y, w: colW, h: box.h };
    const a = placeRows(row, col, picked.side, picked.per, col.y, gap, picked.w);
    fillBand(a.rects, col, gap);
    const st = { id: id, tier: 'stad', x: box.x + box.w - stadW, y: box.y, w: stadW, h: stadH, fit: 'contain' };
    return { rects: a.rects.concat([st]), contentH: box.h, side: picked.side, stadSide: Math.min(st.w, st.h), tooSmall: Math.min(st.w, st.h) < 28 };
  }

  // One sideways row as tall as the band, the faces sharing its width with
  // the phone row gap between them.
  function wideRow(ids, box, gap) {
    const n = ids.length;
    const w = n ? (box.w - Math.max(0, n - 1) * gap) / n : 0;
    const out = [];
    let x = box.x;
    for (let i = 0; i < n; i++) {
      out.push({ id: ids[i], tier: 'row', x: x, y: box.y, w: w, h: box.h, fit: 'cover' });
      x += w + gap;
    }
    return out;
  }

  // headH (Scroll only): a label band that tall above the Row and above the
  // Stadium (S7, Nathan 2026-11-17). core/view/views writes the words into it.
  function people(row, stad, box, phone, gallery, gap, avoidLone, stadCount, forceStack, headH) {
    // A Stage keeps the small stadium. One composite with no Stage does not.
    if (stad.length === 1 && !avoidLone) return compositePeople(row, stad, box, phone, gallery, gap, stadCount, forceStack, gallery === 'scroll' ? headH : 0);
    const nr = row.length, ns = stad.length;
    let s, t;
    if (gallery === 'scroll') {
      const k = phone ? 'phone' : 'desk';
      // Never below the comfort size, and snapped so a line fills the width.
      s = Math.min(box.w, Math.max(SCROLL_ROW_MIN[k], fitSide(nr, 0, box.w, box.h, gap)));
      // Sideways, filling the width made two faces 329px in a 263px band, cut by the screen's edge.
      s = phone && s <= box.h ? Math.min(box.h, snap(box.w, s, gap)) : snap(box.w, s, gap);
      t = ns ? snap(box.w, Math.min(s, Math.max(SCROLL_STAD_MIN[k], s * STAD_RATIO)), gap) : 0;
    } else {
      s = fitSide(nr, ns, box.w, box.h, gap);
      t = ns ? Math.max(1, Math.floor(s * STAD_RATIO)) : 0;
      // Grow toward FIT_ROW_MIN when the larger faces still fit. If they
      // would scroll off a screen the fitted faces already fill, keep the
      // fitted side so the dock floats over the last row instead.
      const k2 = phone ? 'phone' : 'desk';
      const rowMin = Math.min(box.w, FIT_ROW_MIN[k2]);
      if (s < rowMin) {
        const bumped = snap(box.w, rowMin, gap);
        const tBump = ns ? snap(box.w, Math.min(bumped, Math.max(FIT_STAD_MIN[k2], bumped * STAD_RATIO)), gap) : 0;
        if (peopleH(nr, ns, box.w, bumped, tBump, gap, avoidLone) <= box.h + 1) {
          s = bumped;
          t = tBump;
        }
      } else if (ns && t < FIT_STAD_MIN[k2]) {
        // The Row keeps its size; a crowd of small Stadium faces scrolls.
        t = snap(box.w, FIT_STAD_MIN[k2], gap);
      }
    }
    if (avoidLone) {
      s = choosePer(nr, box.w, s, gap, true).side;
      if (ns) {
        const cap = Math.max(1, Math.floor(s * STAD_RATIO));
        t = Math.min(t, cap);
        t = choosePer(ns, box.w, t, gap, true).side;
        if (t > cap) t = cap;
      }
    }
    const H = gallery === 'scroll' && headH > 0 ? headH : 0;
    const heads = [];
    const total = peopleH(nr, ns, box.w, s, t, gap, avoidLone) + (H && nr ? H : 0) + (H && ns ? H : 0);
    // Both modes start at the top of the band. Fit then absorbs leftover
    // height so the block meets the bottom edge.
    let y = box.y;
    if (H && nr) { heads.push({ key: 'row', x: box.x, y: y, w: box.w, h: H }); y += H; }
    const a = flow(row, 'row', box, s, y, gap, avoidLone);
    y = a.y + (a.rects.length && ns ? gap : 0);
    if (H && ns) { heads.push({ key: 'stad', x: box.x, y: y, w: box.w, h: H }); y += H; }
    const b = flow(stad, 'stad', box, t, y, gap, avoidLone);
    const rects = a.rects.concat(b.rects);
    // Beside a share the band is a tall strip. Stretching it makes slivers.
    // Squares stay squares; pinEnd still meets the outer edge.
    if (gallery !== 'scroll' && !avoidLone) fillBand(rects, box, gap);
    return { rects: rects, contentH: Math.max(box.h, total), side: s, stadSide: t, tooSmall: ns > 0 && t < 28, heads: heads };
  }

  // A share (one screen, or an app) at its true aspect, contain-fit in its
  // cell. A `fill` item (an app) has no aspect of its own and takes the cell.
  // top: the picture hugs the top of its band instead of centring in it.
  // People on stage do not use this. They use stagePack.
  function stageRects(items, box, gap, top) {
    const n = items.length;
    if (!n) return [];
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const cw = (box.w - (cols - 1) * gap) / cols, ch = (box.h - (rows - 1) * gap) / rows;
      if (cw <= 0 || ch <= 0) continue;
      let area = 0;
      for (let i = 0; i < n; i++) {
        if (items[i].fill) { area += cw * ch; continue; }
        const a = items[i].aspect > 0 ? items[i].aspect : 16 / 9;
        const w = Math.min(cw, ch * a);
        area += w * (w / a);
      }
      if (!best || area > best.area) best = { cols: cols, rows: rows, cw: cw, ch: ch, area: area };
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = items[i].aspect > 0 ? items[i].aspect : 16 / 9;
      const r = Math.floor(i / best.cols), c = i % best.cols;
      const inRow = Math.min(best.cols, n - r * best.cols);
      const rowW = inRow * best.cw + (inRow - 1) * gap;
      const x0 = box.x + (box.w - rowW) / 2 + c * (best.cw + gap);
      const y0 = box.y + (top ? 0 : (box.h - (best.rows * best.ch + (best.rows - 1) * gap)) / 2) + r * (best.ch + gap);
      const w = items[i].fill ? best.cw : Math.min(best.cw, best.ch * a);
      const h = items[i].fill ? best.ch : w / a;
      out.push({ id: items[i].id, tier: 'stage', x: x0 + (best.cw - w) / 2, y: y0 + (top ? 0 : (best.ch - h) / 2), w: w, h: h, fit: 'contain' });
    }
    return out;
  }

  // People on stage, by count. Squares are cover. The first person in a
  // 1 / 3 / 5 pack keeps the aspect they sent (contain). A row of squares is
  // capped at maxH so Scroll never draws one row taller than the screen; a
  // 2x2 may still be taller, and the page scrolls. bandH scales the whole
  // pack down to fit a Fit band. It does not scale up.
  function stagePack(items, box, gap, opts) {
    opts = opts || {};
    const list = items || [];
    const n = list.length;
    const W = box.w;
    if (!n || !(W > 1)) return { rects: [], h: 0 };
    const g = gap > 0 ? gap : 0;
    const maxH = opts.maxH > 0 ? opts.maxH : 1e9;
    const bandH = opts.bandH > 0 ? opts.bandH : 1e9;
    function aspect(it) { return it.aspect > 0 ? it.aspect : 16 / 9; }
    function contain(a, mw, mh) {
      let w = mw, h = w / a;
      if (h > mh) { h = mh; w = h * a; }
      if (w > mw) { w = mw; h = w / a; }
      return { w: w, h: h };
    }
    function squareSide(cols) {
      let side = (W - (cols - 1) * g) / cols;
      if (side > maxH) side = maxH;
      if (!(side > 1)) side = 1;
      return side;
    }
    const raw = [];
    let y = box.y;
    function addHero(it) {
      const c = contain(aspect(it), W, maxH);
      raw.push({ id: it.id, tier: 'stage', x: box.x + (W - c.w) / 2, y: y, w: c.w, h: c.h, fit: 'contain' });
      y += c.h;
    }
    function addSquares(from, cols) {
      const side = squareSide(cols);
      const count = list.length - from;
      const rows = Math.ceil(count / cols);
      for (let r = 0; r < rows; r++) {
        const k = Math.min(cols, count - r * cols);
        const lineW = k * side + (k - 1) * g;
        let x = box.x + (W - lineW) / 2;
        for (let j = 0; j < k; j++) {
          const it = list[from + r * cols + j];
          raw.push({ id: it.id, tier: 'stage', x: x, y: y, w: side, h: side, fit: 'cover' });
          x += side + g;
        }
        y += side + (r + 1 < rows ? g : 0);
      }
    }
    if (n === 1) addHero(list[0]);
    else if (n === 2) addSquares(0, 2);
    else if (n === 3) { addHero(list[0]); y += g; addSquares(1, 2); }
    else if (n === 4) addSquares(0, 2);
    else if (n === 5) { addHero(list[0]); y += g; addSquares(1, 2); }
    else addSquares(0, 2);
    const naturalH = raw.length ? (y - box.y) : 0;
    let k = 1;
    if (naturalH > bandH && naturalH > 0) k = bandH / naturalH;
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      out.push({
        id: r.id, tier: 'stage', fit: r.fit,
        x: box.x + (r.x - box.x) * k,
        y: box.y + (r.y - box.y) * k,
        w: r.w * k, h: r.h * k,
      });
    }
    if (out.length) {
      let x0 = Infinity, x1 = -Infinity;
      for (let i = 0; i < out.length; i++) { x0 = Math.min(x0, out[i].x); x1 = Math.max(x1, out[i].x + out[i].w); }
      const shift = box.x + (box.w - (x1 - x0)) / 2 - x0;
      if (Math.abs(shift) > 0.5) for (let i = 0; i < out.length; i++) out[i].x += shift;
    }
    return { rects: out, h: naturalH * k };
  }

  function aspectOf(it) { return it && it.aspect > 0 ? it.aspect : 16 / 9; }

  // A screen or an app is the share. Everyone else on stage is a person.
  function classifyStage(stage, share) {
    const shares = [];
    const peopleOn = [];
    for (let i = 0; i < (share || []).length; i++) if (share[i]) shares.push(share[i]);
    for (let i = 0; i < (stage || []).length; i++) {
      const it = stage[i];
      if (!it) continue;
      if (it.fill || it.kind === 'screen' || it.kind === 'app') shares.push(it);
      else peopleOn.push(it);
    }
    return { share: shares[0] || null, people: peopleOn };
  }

  function tagRows(rects) {
    for (let i = 0; i < rects.length; i++) if (rects[i].tier === 'row') rects[i].float = 'row';
  }

  // The Float view's inset tiles: a share of the screen's short side, held
  // between a readable floor and a size that leaves the content in view.
  // The face floor's share of the short side (R2): Fit beside a share and the Drag insets alike.
  const FACE_FLOOR_FRAC = 0.28;
  const FLOAT_INSET = { frac: FACE_FLOOR_FRAC, min: 96, max: 220, margin: 12 };

  // Scroll's section labels (opts.heads): the band each one takes.
  const HEAD_H = { phone: 22, desk: 26 };
  function headOf(opts, phone) { return opts && opts.heads === true ? HEAD_H[phone ? 'phone' : 'desk'] : 0; }

  function laid(rects, contentH, regions, extra, gallery) {
    return {
      rects: rects,
      contentH: contentH,
      regions: regions,
      side: extra && extra.side || 0,
      stadSide: extra && extra.stadSide || 0,
      tooSmall: !!(extra && extra.tooSmall) && gallery === 'fit',
      heads: (gallery === 'scroll' && extra && extra.heads) || [],
      gallery: gallery,
    };
  }

  // Scroll: one share band, full width, never taller than the screen.
  function shareScrollRect(it, x, y, w, maxH) {
    // The content area in Scroll: every shared thing stacked, each band no
    // taller than the screen, so the area is as tall as its stack.
    if (typeof it.stackH === 'function') {
      const h = Math.max(1, +it.stackH(w, maxH) || 1);
      return { id: it.id, tier: 'stage', x: x, y: y, w: w, h: h, fit: 'cover' };
    }
    if (it.fill || it.kind === 'app') {
      const h = Math.min(maxH, w * 9 / 16);
      return { id: it.id, tier: 'stage', x: x, y: y, w: w, h: h, fit: 'cover' };
    }
    const a = aspectOf(it);
    let ww = w, h = ww / a;
    if (h > maxH) { h = maxH; ww = h * a; }
    if (ww > w) { ww = w; h = ww / a; }
    return { id: it.id, tier: 'stage', x: x + (w - ww) / 2, y: y, w: ww, h: h, fit: 'contain' };
  }

  // opts: { box:{x,y,w,h}, stage:[{id,aspect,kind,fill}], share:[...], row:[id], stad:[id], phone, gallery, gap, floor, stadCount }
  // kind 'screen' or 'app' (or fill) is the share. Other stage items are people.
  // stadCount is how many people are inside the one composite. Omit it and
  // Fit shares the screen about in half with the row.
  // floor: beside a share, the share may run down to this y (past box, under
  // the call's buttons, which then wake over it instead of moving it).
  // The Drag view (Nathan 2026-11-11; opts.float): every person tile floats on its own
  // (float 'p:<id>': moved and resized one by one; core/view/views keeps the spot
  // and size). With content shared, the content takes the whole screen and
  // the people sit as small insets along the right edge (wide) or the bottom
  // (tall), the stage first, in the corner: the presentation view. Without
  // content the tiles start where Fit puts them. Scroll never floats.
  function layout(opts) {
    opts = opts || {};
    const gallery = opts.gallery === 'scroll' ? 'scroll' : 'fit';
    let res;
    if (opts.float !== true || gallery === 'scroll') res = layoutBase(opts);
    else {
      const split = classifyStage(opts.stage, opts.share);
      res = split.share ? layoutFloatShare(opts, split.share, split.people) : layoutBase(opts);
      const shareId = split.share ? split.share.id : null;
      for (let i = 0; i < res.rects.length; i++) {
        const r = res.rects[i];
        r.float = r.id === shareId ? undefined : 'p:' + r.id;
        if (r.float === undefined) delete r.float;
      }
    }
    return fitStadTile(res, opts);
  }

  function layoutFloatShare(opts, shareItem, onStage) {
    const box = opts.box;
    const phone = !!opts.phone;
    const gap = opts.gap != null ? opts.gap : (phone ? 4 : GAP);
    const rects = stageRects([shareItem], box, gap, false);
    const people = [];
    for (let i = 0; i < onStage.length; i++) people.push({ id: onStage[i].id, tier: 'stage', aspect: onStage[i].aspect > 0 ? onStage[i].aspect : 16 / 9, fit: 'cover' });
    for (let i = 0; i < (opts.row || []).length; i++) people.push({ id: opts.row[i], tier: 'row', aspect: 4 / 3, fit: 'cover' });
    for (let i = 0; i < (opts.stad || []).length; i++) people.push({ id: opts.stad[i], tier: 'stad', aspect: 16 / 9, fit: 'contain' });
    const wide = box.w >= box.h;
    const short = Math.min(box.w, box.h);
    let side = Math.max(FLOAT_INSET.min, Math.min(FLOAT_INSET.max, short * FLOAT_INSET.frac));
    const m = FLOAT_INSET.margin;
    // A short phone: the insets start as one strip along the edge (smaller faces, STRIP_MIN at least) and the
    // content starts beside them, so nothing of it starts covered; each face still drags anywhere.
    const strip = phone && shareItem.content && people.length > 0 && (wide ? box.h < SHORT_BAND / 1.5 : box.h < SHORT_BAND);
    // Sideways a face stays at least SIDE_STRIP_MIN tall (a thinner column only crowds the names): one column when it fits.
    if (strip) {
      let len = 0;
      for (let i = 0; i < people.length; i++) len += wide ? 1 : people[i].aspect;
      const fit = Math.floor(((wide ? box.h : box.w) - 2 * m - (people.length - 1) * gap) / Math.max(1, len));
      side = Math.max(wide ? SIDE_STRIP_MIN : STRIP_MIN, Math.min(side, fit));
    }
    // From the bottom-right corner: up the right edge when wide (a full
    // column wraps to the next one leftward), leftward along the bottom when
    // tall (a full row wraps upward). Every inset starts on screen.
    const x0 = box.x + box.w - m, y0 = box.y + box.h - m;
    let x = x0, y = y0, lane = 0;
    for (let i = 0; i < people.length; i++) {
      const it = people[i];
      const h = side, w = side * it.aspect;
      if (wide && y - h < box.y + m && y !== y0) { x -= lane + gap; y = y0; lane = 0; }
      if (!wide && x - w < box.x + m && x !== x0) { y -= lane + gap; x = x0; lane = 0; }
      rects.push({ id: it.id, tier: it.tier, fit: it.fit, x: x - w, y: y - h, w: w, h: h });
      if (wide) { y -= h + gap; lane = Math.max(lane, w); } else { x -= w + gap; lane = Math.max(lane, h); }
    }
    if (strip && rects[0]) {
      let edge = wide ? box.x + box.w : box.y + box.h;
      for (let i = 1; i < rects.length; i++) edge = Math.min(edge, wide ? rects[i].x : rects[i].y);
      const cb = wide ? { x: box.x, y: box.y, w: Math.max(1, edge - gap - box.x), h: box.h } : { x: box.x, y: box.y, w: box.w, h: Math.max(1, edge - gap - box.y) };
      const sr = stageRects([shareItem], cb, gap, false);
      if (sr[0]) rects[0] = sr[0];
    }
    return laid(rects, box.h, { stage: null, share: rects[0] ? { x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h } : null, people: box }, { side: side }, 'fit');
  }

  function layoutBase(opts) {
    opts = opts || {};
    const box = opts.box;
    const gap = opts.gap != null ? opts.gap : (opts.phone ? 4 : GAP);
    const row = opts.row || [], stad = opts.stad || [];
    const gallery = opts.gallery === 'scroll' ? 'scroll' : 'fit';
    const phone = !!opts.phone;
    const split = classifyStage(opts.stage, opts.share);
    const shareItem = split.share;
    const onStage = split.people;
    if (!shareItem && !onStage.length) {
      // A sideways phone with no share: one row that fits at the band's
      // height takes the whole band, wide enough to meet both side edges
      // (cover crops the video, so a face may be wider than it is tall).
      // A crowd that cannot be that tall stays squares.
      const nr = row.length;
      if (phone && gallery === 'fit' && box.w > box.h && !stad.length && nr > 0 && box.h > 0 &&
          nr * box.h + Math.max(0, nr - 1) * gap <= box.w + 0.01) {
        const rects = wideRow(row, box, gap);
        tagRows(rects);
        return laid(rects, box.h, { stage: null, share: null, people: box }, { side: box.h, stadSide: 0, tooSmall: false }, gallery);
      }
      // No share and no one on stage. Fit still stacks the stadium under the
      // row on a wide screen, and the row is the floating panel.
      const p = people(row, stad, box, phone, gallery, gap, false, opts.stadCount, gallery === 'fit', headOf(opts, phone));
      if (gallery === 'fit') tagRows(p.rects);
      return laid(p.rects, p.contentH, { stage: null, share: null, people: box }, p, gallery);
    }
    if (gallery === 'scroll') return layoutScroll(opts, box, gap, phone, row, stad, shareItem, onStage);
    if (shareItem) return layoutFitShare(opts, box, gap, phone, row, stad, shareItem, onStage);
    return layoutFitStage(opts, box, gap, phone, row, stad, onStage);
  }

  function layoutScroll(opts, box, gap, phone, row, stad, shareItem, onStage) {
    let y = box.y;
    const rects = [];
    let shareBox = null, stageBox = null;
    if (shareItem) {
      const r = shareScrollRect(shareItem, box.x, y, box.w, box.h);
      rects.push(r);
      shareBox = { x: box.x, y: y, w: box.w, h: r.h };
      y += r.h + gap;
    }
    if (onStage.length) {
      const pk = stagePack(onStage, { x: box.x, y: y, w: box.w, h: box.h }, gap, { maxH: box.h, bandH: 1e9 });
      for (let i = 0; i < pk.rects.length; i++) rects.push(pk.rects[i]);
      stageBox = { x: box.x, y: y, w: box.w, h: pk.h };
      y += pk.h + gap;
    }
    const pb = { x: box.x, y: y, w: box.w, h: Math.max(1, box.y + box.h - y) };
    let extra = { side: 0, stadSide: 0, tooSmall: false };
    let contentH = y - box.y;
    if (row.length || stad.length) {
      const p = people(row, stad, pb, phone, 'scroll', gap, false, opts.stadCount, false, headOf(opts, phone));
      for (let i = 0; i < p.rects.length; i++) rects.push(p.rects[i]);
      extra = p;
      contentH = (pb.y - box.y) + p.contentH;
    } else if (shareItem || onStage.length) {
      contentH = Math.max(0, y - box.y - gap);
    }
    const peopleBox = (row.length || stad.length) ? pb : null;
    return laid(rects, Math.max(box.h, contentH), { stage: stageBox, share: shareBox, people: peopleBox }, extra, 'scroll');
  }

  // Fit, no share: stage fixed on top, stadium fixed at the bottom, row in
  // the gap (the floating panel). A pack taller than its band scales down.
  function layoutFitStage(opts, box, gap, phone, row, stad, onStage) {
    const hasStad = stad.length > 0;
    const hasRow = row.length > 0;
    const stageH = Math.max(1, Math.round(box.h * (hasStad ? 0.42 : 0.62)));
    let stadH = 0;
    const below = Math.max(1, box.h - stageH - gap);
    if (hasStad && hasRow) {
      const faces = faceCount(opts.stadCount, row.length);
      const share = stad.length === 1 ? stadShare(Math.max(1, row.length), faces) : 0.34;
      stadH = Math.round(below * share);
      const minRow = Math.min(96, Math.max(48, below * 0.28));
      if (below - stadH - gap < minRow) stadH = Math.max(1, Math.round(below - gap - minRow));
    } else if (hasStad) stadH = below;
    const stageBox = { x: box.x, y: box.y, w: box.w, h: stageH };
    const pk = stagePack(onStage, stageBox, gap, { maxH: stageH, bandH: stageH });
    let rects = pk.rects.slice();
    let rowBox = null;
    let extra = { side: 0, stadSide: 0, tooSmall: false };
    if (hasRow) {
      const rowH = hasStad ? Math.max(1, box.h - stageH - gap - stadH - gap) : Math.max(1, box.h - stageH - gap);
      rowBox = { x: box.x, y: box.y + stageH + gap, w: box.w, h: rowH };
      const pr = people(row, [], rowBox, phone, 'fit', gap, false, 0);
      tagRows(pr.rects);
      for (let i = 0; i < pr.rects.length; i++) rects.push(pr.rects[i]);
      extra = pr;
    }
    let stadBox = null;
    if (hasStad) {
      stadBox = { x: box.x, y: box.y + box.h - stadH, w: box.w, h: stadH };
      const sr = people([], stad, stadBox, phone, 'fit', gap, false, opts.stadCount);
      for (let i = 0; i < sr.rects.length; i++) rects.push(sr.rects[i]);
    }
    return laid(rects, box.h, { stage: stageBox, share: null, people: rowBox || stadBox || stageBox }, extra, 'fit');
  }

  // Fit with a share: the share takes the left (wide) or the top (tall), sized
  // by what it needs; row and stadium fit in the remaining band, the people on
  // stage at its head. (Drag is layoutFloatShare: the people inset.)
  // Content takes what it needs; faces keep a floor (R2, 2026-11-15). The
  // share is sized by its content (a screen or an app by its aspect, an
  // agenda by its list, opts.content.needH / needW) and the people get the
  // rest, never less than the face floor. One rule for every screen size.
  function faceFloor(box) { return Math.round(Math.max(FIT_ROW_MIN.phone, Math.min(box.w, box.h) * FACE_FLOOR_FRAC)); }
  // A short phone (an iPhone SE: 549px of Safari) has no room for content AND a face floor: when the content
  // needs more than the floor leaves it, the faces fold into one strip (a row under a tall pane, a column
  // beside a wide one), each face no smaller than STRIP_MIN. An app in front (opts.content.app) asks the whole
  // band on such a phone (shorter than SHORT_BAND upright, SHORT_BAND / 1.5 sideways): the faces keep the strip.
  const STRIP_MIN = 56;
  const SIDE_STRIP_MIN = 80;
  const SHORT_BAND = 640;
  function stripSpan(n, len, floor, gap) {
    const side = Math.max(STRIP_MIN, Math.min(floor, Math.floor((len - Math.max(0, n - 1) * gap) / Math.max(1, n))));
    const per = Math.max(1, Math.floor((len + gap) / (side + gap)));
    const lanes = Math.ceil(n / per);
    return lanes * side + (lanes - 1) * gap;
  }
  // Beside a share, one Stadium composite's area is the free room under the
  // row tiles: the people column's full width, down to the band bottom.
  // The share stays the biggest tile, so that area stays within 0.9 of the
  // share. The tile is fitted later, in one pass, by stadFit.
  function growStad(rects, pb, shareRect) {
    const st = [];
    let rows = 0;
    for (let i = 0; i < rects.length; i++) {
      if (rects[i].tier === 'stad') st.push(rects[i]);
      else if (rects[i].tier === 'row') rows++;
    }
    if (st.length !== 1) return;
    const t = st[0];
    const top = rows ? t.y : pb.y;
    const freeH = pb.y + pb.h - top;
    if (!(freeH > 1) || !(pb.w > 1)) return;
    let aw = pb.w, ah = freeH;
    if (shareRect && shareRect.w > 0 && shareRect.h > 0) {
      const limit = 0.9 * shareRect.w * shareRect.h;
      if (aw * ah > limit) {
        const hFit = limit / aw;
        if (hFit > 1) ah = hFit;
        else {
          const s = Math.sqrt(limit / (aw * freeH));
          aw = aw * s;
          ah = freeH * s;
        }
      }
    }
    t.x = pb.x + (pb.w - aw) / 2;
    t.y = top + (freeH - ah) / 2;
    t.w = aw;
    t.h = ah;
  }

  function layoutFitShare(opts, box, gap, phone, row, stad, shareItem, onStage) {
    const c = opts.content || {};
    const nPeople = onStage.length + row.length + stad.length;
    if (shareItem.content && (c.hideFaces || !nPeople)) {
      const rects = [{ id: shareItem.id, tier: 'stage', x: box.x, y: box.y, w: box.w, h: box.h, fit: 'cover' }];
      return laid(rects, box.h, { stage: null, share: box, people: null }, { side: 0, stadSide: 0, tooSmall: false }, 'fit');
    }
    const wide = box.w >= box.h * 1.15;
    const floor = faceFloor(box);
    const asp = shareItem.aspect > 0 ? shareItem.aspect : 0;
    let sb, pb, sr;
    if (wide) {
      const short = phone && shareItem.content && box.h < SHORT_BAND / 1.5;
      const need = c.needW > 0 ? c.needW : short && c.app ? box.w : asp ? Math.round(box.h * asp) : Math.round(box.w * 0.72);
      // Enough columns that every face keeps the floor (capped at 60% of the width).
      const perCol = Math.max(1, Math.floor((box.h + gap) / (floor + gap)));
      const cols = Math.ceil(nPeople / perCol);
      let pwMin = Math.max(phone ? 110 : 160, Math.min(Math.round(box.w * 0.6), cols * floor + (cols - 1) * gap));
      // Sideways only an app folds the faces: a list is short of height, not width, so a thinner face column buys it nothing.
      if (short && c.app && need + gap + pwMin > box.w) pwMin = Math.min(pwMin, Math.max(STRIP_MIN, stripSpan(nPeople, box.h, floor, gap)));
      const sw0 = Math.max(Math.round(box.w * 0.4), Math.min(need, box.w - pwMin - gap));
      const pw = Math.max(1, box.w - sw0 - gap);
      const sh = opts.floor > box.y + box.h ? opts.floor - box.y : box.h;
      sb = { x: box.x, y: box.y, w: Math.max(1, box.w - pw - gap), h: sh };
      sr = stageRects([shareItem], sb, gap, phone);
      let x0 = Infinity, x1 = -Infinity;
      for (let i = 0; i < sr.length; i++) { x0 = Math.min(x0, sr[i].x); x1 = Math.max(x1, sr[i].x + sr[i].w); }
      const used = Math.round(x1 - x0);
      if (used > 0 && used < sb.w) {
        for (let i = 0; i < sr.length; i++) sr[i].x -= x0 - sb.x;
        sb = { x: sb.x, y: sb.y, w: used, h: sb.h };
      }
      pb = { x: sb.x + sb.w + gap, y: box.y, w: Math.max(1, box.x + box.w - (sb.x + sb.w + gap)), h: box.h };
    } else {
      const short = phone && shareItem.content && box.h < SHORT_BAND;
      const need = c.needH > 0 ? c.needH : short && c.app ? box.h : asp ? Math.round(box.w / asp) : Math.round(box.h * 0.72);
      // Enough rows that every face keeps the floor (capped at 70% of the height).
      const perRow = Math.max(1, Math.floor((box.w + gap) / (floor + gap)));
      const rows = Math.ceil(nPeople / perRow);
      let phMin = Math.min(Math.round(box.h * 0.7), rows * floor + (rows - 1) * gap);
      const fold = short && need + gap + phMin > box.h;
      if (fold) phMin = Math.min(phMin, stripSpan(nPeople, box.w, floor, gap));
      let sh = Math.max(Math.round(box.h * 0.3), Math.min(need, box.h - phMin - gap));
      // Folded: the strip sits on the bottom edge and the content takes every pixel above it.
      if (fold && !onStage.length) sh = Math.max(sh, box.h - stripSpan(nPeople, box.w, floor, gap) - gap);
      const ph = Math.max(1, box.h - sh - gap);
      sb = { x: box.x, y: box.y, w: box.w, h: sh };
      pb = { x: box.x, y: box.y + sh + gap, w: box.w, h: Math.max(1, ph) };
      sr = stageRects([shareItem], sb, gap, phone);
    }
    // Fit never floats (Nathan 2026-11-11): the content stays large and the
    // people on stage take the head of the people band beside or below it,
    // never a panel over it. The Float view has its own layout (layoutFloatShare).
    let stageIn = null;
    if (onStage.length) {
      const k = (row.length || stad.length) ? 0.45 : 1;
      if (wide) {
        const sh = k === 1 ? pb.h : Math.round(pb.h * k);
        stageIn = { x: pb.x, y: pb.y, w: pb.w, h: sh };
        pb = { x: pb.x, y: pb.y + sh + gap, w: pb.w, h: Math.max(1, pb.h - sh - gap) };
      } else {
        const sw = k === 1 ? pb.w : Math.round(pb.w * k);
        stageIn = { x: pb.x, y: pb.y, w: sw, h: pb.h };
        pb = { x: pb.x + sw + gap, y: pb.y, w: Math.max(1, pb.w - sw - gap), h: pb.h };
      }
    }
    const p = people(row, stad, pb, phone, 'fit', gap, true, opts.stadCount);
    growStad(p.rects, pb, sr[0]);
    if (wide) pinEnd(p.rects, pb);
    const rects = sr.concat(p.rects);
    let stageBox = null;
    if (stageIn) {
      const pk = stagePack(onStage, stageIn, gap, { maxH: stageIn.h, bandH: stageIn.h });
      for (let i = 0; i < pk.rects.length; i++) rects.push(pk.rects[i]);
      stageBox = { x: stageIn.x, y: stageIn.y, w: stageIn.w, h: pk.h };
    }
    return laid(rects, box.h, { stage: stageBox, share: sb, people: pb }, p, 'fit');
  }

  // Viewer/sender crop: a square window inside the true frame.
  // crop = { x, y, s } in 0..1 of the frame: center (x, y) and side s as a
  // share of the frame's short side. Returns the video's CSS box inside a
  // square tile of side `side` (px) so that window fills the tile.
  function cropBox(vw, vh, crop, side) {
    if (!(vw > 0) || !(vh > 0) || !(side > 0)) return null;
    const c = normCrop(crop, vw, vh);
    const short = Math.min(vw, vh);
    const winPx = c.s * short;             // window side in source pixels
    const k = side / winPx;                // css px per source px
    const w = vw * k, h = vh * k;
    return { x: side / 2 - c.x * w, y: side / 2 - c.y * h, w: w, h: h };
  }

  // The base window (s = 1) of a view whose visible box has aspect a (w/h): the largest a-shaped window in the frame.
  // A square tile (a = 1) gets the short-side square; a picture shown whole gets the whole frame.
  function baseWin(vw, vh, a) {
    const r = vw / vh;
    return a >= r ? { w: vw, h: vw / a } : { w: vh * a, h: vh };
  }

  // Keep the window inside the frame. Default: the largest centered window of aspect a (a = 1: the centered square).
  // One crop model for the Open window's crop and the in-place pinch/pan: crop = { x, y, s }.
  function normCropA(crop, vw, vh, a, smin) {
    const c = crop || {};
    const b = baseWin(vw || 1, vh || 1, a > 0 ? a : 1);
    const s = c.s > 0 ? Math.min(1, Math.max(smin || 0.15, c.s)) : 1;
    const hw = (s * b.w) / (vw || 1) / 2, hh = (s * b.h) / (vh || 1) / 2;
    const x = Math.min(1 - hw, Math.max(hw, c.x != null ? c.x : 0.5));
    const y = Math.min(1 - hh, Math.max(hh, c.y != null ? c.y : 0.5));
    return { x: x, y: y, s: s };
  }
  function normCrop(crop, vw, vh) { return normCropA(crop, vw, vh, 1); }

  // Source-pixel rect of a crop (for the sender's canvas).
  function cropRect(vw, vh, crop) {
    const c = normCrop(crop, vw, vh);
    const side = c.s * Math.min(vw, vh);
    return { sx: c.x * vw - side / 2, sy: c.y * vh - side / 2, side: side };
  }

  function isDefault(crop) { return !crop || (!(crop.s > 0 && crop.s < 0.999) && Math.abs((crop.x != null ? crop.x : 0.5) - 0.5) < 1e-3 && Math.abs((crop.y != null ? crop.y : 0.5) - 0.5) < 1e-3); }

  return { GAP: GAP, STAD_RATIO: STAD_RATIO, layout: layout, people: people, stageRects: stageRects, stagePack: stagePack, fitSide: fitSide, stadFit: stadFit, cropBox: cropBox, normCrop: normCrop, normCropA: normCropA, baseWin: baseWin, cropRect: cropRect, isDefault: isDefault };
});
