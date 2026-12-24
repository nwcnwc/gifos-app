/*
 * gifos-avatar.js — the picture stored next to the screen name.
 * Layer: Core (files.json "os").
 *
 * A GIF is kept byte for byte (it must stay animated; this file never
 * redraws one). A still is scaled down in the browser. Peers receive the
 * picture as small data-channel messages, not as one blob and not on the
 * signaling relay.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  const MAX_INPUT = 2 * 1024 * 1024;
  const MAX_GIF = 256 * 1024;
  const MAX_EDGE = 256;
  const MAX_STILL = 64 * 1024;
  const MAX_CHUNK_JSON = 16384;
  const MIMES = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];

  function u8(bytes) {
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }
  function sniff(bytes) {
    const b = u8(bytes);
    if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x39 || b[4] === 0x37) && b[5] === 0x61) return 'image/gif';
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return '';
  }
  function gifSize(bytes) {
    const b = u8(bytes);
    if (sniff(b) !== 'image/gif' || b.length < 10) return null;
    return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8) };
  }
  // The largest edge a picture's own header declares (GIF: the screen and every frame; PNG IHDR; JPEG SOFn; WebP
  // VP8/VP8L/VP8X), read before anything decodes it; 0 when the header cannot be read.
  function headerEdge(bytes, mime) {
    const b = u8(bytes), le16 = (o) => b[o] | (b[o + 1] << 8), be16 = (o) => (b[o] << 8) | b[o + 1];
    if (mime === 'image/gif') {
      if (b.length < 13) return 0;
      let edge = Math.max(le16(6), le16(8)), p = 13;
      if (b[10] & 0x80) p += 3 << ((b[10] & 7) + 1);
      const skipSubs = () => { while (p < b.length && b[p] !== 0) p += b[p] + 1; p++; };
      while (p < b.length) {
        const t = b[p];
        if (t === 0x3b) return edge;
        if (t === 0x21) { p += 2; skipSubs(); continue; }
        if (t !== 0x2c || p + 10 > b.length) return 0;
        edge = Math.max(edge, le16(p + 5), le16(p + 7));
        const f = b[p + 9]; p += 10;
        if (f & 0x80) p += 3 << ((f & 7) + 1);
        p++; skipSubs();
      }
      return edge;   // a GIF that ends without its trailer: the frames read so far
    }
    if (mime === 'image/png') return b.length >= 24 && b[12] === 0x49 && b[13] === 0x48 ? Math.max(((b[16] << 24) | (b[17] << 16) | be16(18)) >>> 0, ((b[20] << 24) | (b[21] << 16) | be16(22)) >>> 0) : 0;
    if (mime === 'image/jpeg') {
      for (let p = 2; p + 9 <= b.length;) {
        if (b[p] !== 0xff) return 0;
        const mk = b[p + 1];
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return Math.max(be16(p + 5), be16(p + 7));
        p += 2 + be16(p + 2);
      }
      return 0;
    }
    if (mime === 'image/webp' && b.length >= 30) {
      const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (kind === 'VP8 ') return Math.max(le16(26) & 0x3fff, le16(28) & 0x3fff);
      if (kind === 'VP8L') return Math.max(1 + (((b[22] & 0x3f) << 8) | b[21]), 1 + (((b[24] & 0xf) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)));
      if (kind === 'VP8X') return Math.max(1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16)));
    }
    return 0;
  }
  function judge(bytes) {
    const b = u8(bytes);
    if (b.length > MAX_INPUT) return { ok: false, error: 'This file is over 2 MB. Choose a smaller picture.' };
    const mime = sniff(b);
    if (!mime) return { ok: false, error: 'Choose a GIF, PNG, JPG, or WebP.' };
    if (mime !== 'image/gif') return { ok: true, mime: mime, still: true, bytes: b };
    if (b.length > MAX_GIF) {
      const kb = Math.max(1, Math.ceil(b.length / 1024));
      return { ok: false, error: 'This GIF is ' + kb + ' KB. GIFs must be 256 KB or smaller — GifOS keeps them animated and does not shrink them.' };
    }
    const sz = gifSize(b);
    if (!sz || !sz.w || !sz.h) return { ok: false, error: 'This GIF could not be read.' };
    if (sz.w > MAX_EDGE || sz.h > MAX_EDGE) {
      return { ok: false, error: 'This GIF is ' + sz.w + 'x' + sz.h + '. GIFs must be 256 pixels or less on the long side — GifOS keeps them animated and does not shrink them.' };
    }
    return { ok: true, mime: 'image/gif', w: sz.w, h: sz.h, bytes: b };
  }
  function prepareBytes(bytes) {
    const b = u8(bytes);
    const j = judge(b);
    if (!j.ok) return j;
    if (j.mime === 'image/gif') return { ok: true, mime: 'image/gif', bytes: b, w: j.w, h: j.h };
    return { ok: false, error: 'Shrinking a still picture needs a browser.' };
  }
  // One btoa of the whole binary string. btoa() on each 8192-byte slice
  // inserts '=' padding (8192 % 3 !== 0), and atob() rejects '=' mid-string.
  function toB64(bytes) { return GifOS.std.b64(u8(bytes)); }
  function fromB64(s) { return GifOS.std.unb64(s); }
  function hashBytes(bytes) {
    const b = u8(bytes);
    const buf = (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength) ? b : b.slice();
    return root.crypto.subtle.digest('SHA-256', buf).then((dig) => {
      return GifOS.std.hex(new Uint8Array(dig));
    });
  }
  // qualities are a fixed list so a 0.5 cutoff in a test encoder is reached
  function shrinkStill(srcW, srcH, encode) {
    let w = Math.max(1, srcW | 0);
    let h = Math.max(1, srcH | 0);
    const edge = Math.max(w, h);
    if (edge > MAX_EDGE) {
      const s = MAX_EDGE / edge;
      w = Math.max(1, Math.round(w * s));
      h = Math.max(1, Math.round(h * s));
    }
    const qualities = [0.85, 0.7, 0.55, 0.4];
    const mimes = ['image/webp', 'image/jpeg'];
    for (let pass = 0; pass < 6; pass++) {
      for (let mi = 0; mi < mimes.length; mi++) {
        const mime = mimes[mi];
        for (let qi = 0; qi < qualities.length; qi++) {
          let bytes = null;
          try { bytes = encode(w, h, qualities[qi], mime); } catch (e) { bytes = null; }
          if (bytes && bytes.length <= MAX_STILL && Math.max(w, h) <= MAX_EDGE) {
            return { ok: true, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), w: w, h: h, mime: mime };
          }
        }
      }
      if (Math.max(w, h) <= 48) break;
      w = Math.max(1, Math.round(w * 0.75));
      h = Math.max(1, Math.round(h * 0.75));
    }
    return { ok: false, error: 'Could not shrink this picture under 64 KB.' };
  }
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new root.Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('unreadable'));
      img.src = url;
    });
  }
  async function prepareStill(bytes) {
    if (!root.document || !root.document.createElement) return { ok: false, error: 'Shrinking a still picture needs a browser.' };
    const blobUrl = root.URL.createObjectURL(new root.Blob([bytes]));
    let img;
    try { img = await loadImage(blobUrl); }
    catch (e) { try { root.URL.revokeObjectURL(blobUrl); } catch (e2) {} return { ok: false, error: 'Could not shrink this picture under 64 KB.' }; }
    try { root.URL.revokeObjectURL(blobUrl); } catch (e) {}
    const res = shrinkStill(img.naturalWidth || 1, img.naturalHeight || 1, (w, h, q, mime) => {
      const c = root.document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (!g) return null;
      g.drawImage(img, 0, 0, w, h);
      const want = mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
      let data = '';
      try { data = c.toDataURL(want, q); } catch (e) { return null; }
      if (data.indexOf(want) < 0) return null;
      const comma = data.indexOf(',');
      if (comma < 0) return null;
      try { return fromB64(data.slice(comma + 1)); } catch (e) { return null; }
    });
    if (!res.ok) return res;
    const hash = await hashBytes(res.bytes);
    return { ok: true, mime: res.mime, hash: hash, b64: toB64(res.bytes), bytes: res.bytes, w: res.w, h: res.h };
  }
  // UPLOADGUARD: the picture that would be sent goes through the on-device explicit check first (gifos-explicit.js).
  // A refusal comes back as { ok:false, error: the plain words, explicit:true }; nothing about it leaves the device.
  async function guarded(res) {
    const G = root.GifOS && root.GifOS.explicit && root.GifOS.explicit.guard;
    if (!res || !res.ok || !G) return res;
    const v = await G.check(res.bytes, res.mime);
    if (G.mayLeave ? G.mayLeave(v) : v.ok) return res;
    return { ok: false, error: G.refusal(v, res.mime), guard: true, explicit: v.why === 'explicit' };
  }
  async function finish(bytes, judged) {
    if (judged.mime === 'image/gif') {
      const hash = await hashBytes(bytes);
      return guarded({ ok: true, mime: 'image/gif', hash: hash, b64: toB64(bytes), bytes: bytes, w: judged.w, h: judged.h });
    }
    return guarded(await prepareStill(bytes));
  }
  async function prepareFile(file) {
    if (!file) return { ok: false, error: 'Choose a GIF, PNG, JPG, or WebP.' };
    if ((file.size | 0) > MAX_INPUT) return { ok: false, error: 'This file is over 2 MB. Choose a smaller picture.' };
    const bytes = u8(await file.arrayBuffer());
    if (bytes.length > MAX_INPUT) return { ok: false, error: 'This file is over 2 MB. Choose a smaller picture.' };
    const judged = judge(bytes);
    if (!judged.ok) return judged;
    return finish(bytes, judged);
  }
  async function prepareDataUrl(url) {
    const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ''));
    if (!m) return { ok: false, error: 'Choose a GIF, PNG, JPG, or WebP.' };
    let bytes;
    try { bytes = fromB64(m[2]); } catch (e) { return { ok: false, error: 'Choose a GIF, PNG, JPG, or WebP.' }; }
    if (bytes.length > MAX_INPUT) return { ok: false, error: 'This file is over 2 MB. Choose a smaller picture.' };
    const judged = judge(bytes);
    if (!judged.ok) return judged;
    return finish(bytes, judged);
  }
  function chunks(bytes, meta) {
    const b = u8(bytes);
    if (b.length > MAX_GIF) return [];
    const h = String((meta && meta.hash) || '');
    const mime = String((meta && meta.mime) || '');
    const b64 = toB64(b);
    const overhead = JSON.stringify({ k: 'av', h: h, mime: mime, i: 100, n: 100, b: '' }).length;
    const room = MAX_CHUNK_JSON - overhead;
    if (room < 64) return [];
    const parts = [];
    for (let i = 0; i < b64.length; i += room) parts.push(b64.slice(i, i + room));
    if (!parts.length) parts.push('');
    if (parts.length > 64) return [];
    return parts.map((piece, i) => ({ k: 'av', h: h, mime: mime, i: i, n: parts.length, b: piece }));
  }
  // THE PICTURE A CAMERA-OFF SEAT SENDS. A camera that is off sends no video: the avatar goes once, as a small
  // still JPEG over the data channel, and at the sender's own blur (never clearer than the blur the sender is under,
  // as a camera is blurred before it leaves). frac is the blur radius as a share of the long side (0 = sharp).
  // An animated GIF sends its first frame. Each receiver still applies the room's blur when it paints the picture.
  const WIRE_EDGE = 256, WIRE_Q = 0.82;
  const wireMemo = new Map();   // hash|frac -> Promise<{ bytes, mime, hash } | null>
  function wireStill(rec, frac) {
    if (!rec || !rec.b64 || !rec.hash) return Promise.resolve(null);
    const f = Math.max(0, Math.min(0.2, +frac || 0));
    const key = rec.hash + '|' + f.toFixed(4);
    if (wireMemo.has(key)) return wireMemo.get(key);
    const job = (async () => {
      if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
      const src = await createImageBitmap(new Blob([fromB64(rec.b64)], { type: rec.mime || 'image/png' }));
      const k = Math.min(1, WIRE_EDGE / Math.max(src.width, src.height));
      const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
      const out = document.createElement('canvas'); out.width = w; out.height = h;
      const g = out.getContext('2d');
      g.fillStyle = '#14141f'; g.fillRect(0, 0, w, h);
      if (f > 0) {
        // Down and up again (works on every engine), then a filter blur where the engine has one: a radius of
        // f x the long side, as the camera's sender blur.
        const r = Math.max(1, f * Math.max(w, h));
        const sw = Math.max(2, Math.round(w / r)), sh = Math.max(2, Math.round(h / r));
        const sm = document.createElement('canvas'); sm.width = sw; sm.height = sh;
        const sg = sm.getContext('2d'); sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';
        sg.drawImage(src, 0, 0, sw, sh);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        if ('filter' in g) g.filter = 'blur(' + Math.round(r / 2) + 'px)';
        g.drawImage(sm, 0, 0, w, h);
        if ('filter' in g) g.filter = 'none';
      } else g.drawImage(src, 0, 0, w, h);
      try { src.close(); } catch (e) {}
      const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', WIRE_Q));
      if (!blob) return null;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length > MAX_STILL) return null;
      return { bytes: bytes, mime: 'image/jpeg', hash: await hashBytes(bytes) };
    })().catch(() => null);
    wireMemo.set(key, job);
    if (wireMemo.size > 8) wireMemo.delete(wireMemo.keys().next().value);
    return job;
  }
  function join(msgs) {
    const sorted = msgs.slice().sort((a, b) => a.i - b.i);
    return fromB64(sorted.map((m) => m.b).join(''));
  }
  // One inbox per sending seat, holding at most ONE picture in progress: a chunk of another picture replaces it, so a
  // seat cannot pile up partial pictures. A finished picture is the type it says and within MAX_EDGE by its own
  // header before anything here decodes it (the sender's judge() is that sender's word only).
  // ...and its parts are refused as soon as they pass what 256 KB can be, so a half picture never holds more.
  const MAX_B64 = Math.ceil(MAX_GIF / 3) * 4;
  function makeInbox() {
    let bag = null;
    return {
      push(msg) {
        if (!msg || msg.k !== 'av') return { error: 'not a picture' };
        if (msg.clear) return { clear: true, hash: '' };
        if (typeof msg.b !== 'string' || msg.b.length > MAX_CHUNK_JSON) return { error: 'chunk too large' };
        const n = msg.n | 0;
        const i = msg.i | 0;
        if (n < 1 || n > 64 || i < 0 || i >= n) return { error: 'bad chunk index' };
        const mime = String(msg.mime || '');
        if (MIMES.indexOf(mime) < 0) return { error: 'bad type' };
        const h = String(msg.h || '');
        if (!/^[0-9a-f]{64}$/.test(h)) return { error: 'bad hash' };
        if (!bag || bag.h !== h || bag.n !== n || bag.mime !== mime) bag = { h: h, n: n, mime: mime, parts: new Array(n), got: 0, chars: 0 };
        if (bag.over) return { error: 'avatar over 256 KB' };
        if (bag.parts[i] != null) return null;
        if (bag.chars + msg.b.length > MAX_B64) { bag.over = true; bag.parts = []; return { error: 'avatar over 256 KB' }; }
        bag.parts[i] = msg.b;
        bag.chars += msg.b.length;
        bag.got++;
        if (bag.got < n) return null;
        let bytes;
        try { bytes = fromB64(bag.parts.join('')); }
        catch (e) { bag = null; return { error: 'bad base64' }; }
        bag = null;
        if (bytes.length > MAX_GIF) return { error: 'avatar over 256 KB' };
        if (sniff(bytes) !== mime) return { error: 'not the type it says' };
        const edge = headerEdge(bytes, mime);
        if (!edge || edge > MAX_EDGE) return { error: 'avatar over ' + MAX_EDGE + ' pixels' };
        return { done: true, bytes: bytes, mime: mime, hash: h };
      },
    };
  }
  function chunkDelay(buffered) {
    return (buffered || 0) > 65536 ? 200 : 40;
  }

  GifOS.avatar = {
    sniff: sniff, gifSize: gifSize, judge: judge, prepareBytes: prepareBytes, prepareFile: prepareFile,
    prepareDataUrl: prepareDataUrl, chunks: chunks, wireStill: wireStill, join: join, hashBytes: hashBytes, toB64: toB64, fromB64: fromB64,
    shrinkStill: shrinkStill, makeInbox: makeInbox, chunkDelay: chunkDelay, headerEdge: headerEdge,
    MAX_INPUT: MAX_INPUT, MAX_GIF: MAX_GIF, MAX_EDGE: MAX_EDGE, MAX_STILL: MAX_STILL,
  };
})(typeof window !== 'undefined' ? window : globalThis);
