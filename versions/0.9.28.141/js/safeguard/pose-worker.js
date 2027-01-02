/*
 * pose-worker.js: finds one person's joints in a camera picture, inside this Web Worker, on this device.
 *
 * The page (js/meet-pose.js) downloads the runtime and the model, checks every byte against the SHA-256 pinned in
 * js/safeguard/pose.json (the runtime's pins are the explicit check's, js/safeguard/video.json), and hands this worker the
 * bytes. The worker makes no request: fetch and XMLHttpRequest are closed to everything but the in-memory copies made here
 * (blob: addresses), so no picture and no joint can ever leave the device.
 *
 * Messages in:  {op:'runtime', files:{js, wasm, mjs} (ArrayBuffers)}
 *               {op:'model', bytes (ArrayBuffer), size}
 *               {op:'run', seq, bufs:[RGBA size x size, ...]}   one or more views of the same moment (crop, turned crops)
 * Messages out: {op:'runtime', ok, error?} | {op:'model', ok, load, warm, error?} | {op:'joints', seq, out:[Float32Array 51], ms} |
 *               {op:'error', seq, error}
 *
 * The runtime is ONNX Runtime Web (MIT); the model is MoveNet SinglePose Lightning (Apache-2.0): 17 joints as y, x, score.
 */
(function () {
'use strict';

const realFetch = self.fetch ? self.fetch.bind(self) : null;
const isBlob = (u) => /^blob:/.test(String((u && u.url) || u || ''));
self.fetch = function (u, o) { return isBlob(u) && realFetch ? realFetch(u, o) : Promise.reject(new TypeError('no network from the pose check')); };
if (self.XMLHttpRequest) {
  const X = self.XMLHttpRequest;
  self.XMLHttpRequest = function () {
    const x = new X(), open = x.open;
    x.open = function (m, u) { if (!isBlob(u)) throw new TypeError('no network from the pose check'); return open.apply(x, arguments); };
    return x;
  };
}
try { self.WebSocket = undefined; self.EventSource = undefined; } catch (e) {}
try { if (self.navigator && self.navigator.sendBeacon) self.navigator.sendBeacon = () => false; } catch (e) {}

const post = (m, t) => { try { self.postMessage(m, t || []); } catch (e) {} };
const blobUrl = (buf, type) => URL.createObjectURL(new Blob([buf], { type }));
let M = null;   // { s, size, inName, outName }

function runtime(f) {
  importScripts(blobUrl(f.js, 'text/javascript'));
  const ort = self.ort;
  if (!ort) throw new Error('runtime did not start');
  ort.env.wasm.numThreads = 1;   // one thread: the look's cost is a share of one processor
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { wasm: blobUrl(f.wasm, 'application/wasm'), mjs: blobUrl(f.mjs, 'text/javascript') };
  ort.env.logLevel = 'error';
}
// RGBA bytes -> the model's input: 1 x size x size x 3, pixel values 0..255.
function tensorOf(buf, size) {
  const src = new Uint8ClampedArray(buf), n = size * size, x = new Float32Array(n * 3);
  for (let i = 0, j = 0, k = 0; i < n; i++, j += 4) { x[k++] = src[j]; x[k++] = src[j + 1]; x[k++] = src[j + 2]; }
  return new self.ort.Tensor('float32', x, [1, size, size, 3]);
}
async function infer(buf) { const out = await M.s.run({ [M.inName]: tensorOf(buf, M.size) }); return Float32Array.from(out[M.outName].data); }

self.onmessage = async (ev) => {
  const m = ev.data || {};
  if (m.op === 'runtime') {
    try { runtime(m.files); post({ op: 'runtime', ok: true }); } catch (e) { post({ op: 'runtime', ok: false, error: String((e && e.message) || e) }); }
    return;
  }
  if (m.op === 'model') {
    try {
      const t0 = performance.now();
      const s = await self.ort.InferenceSession.create(new Uint8Array(m.bytes), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      M = { s, size: m.size, inName: s.inputNames[0], outName: s.outputNames[0] };
      const t1 = performance.now();
      await infer(new Uint8ClampedArray(m.size * m.size * 4).buffer);   // one warm-up pass: the first real look costs what the rest do
      post({ op: 'model', ok: true, load: Math.round(t1 - t0), warm: Math.round(performance.now() - t1) });
    } catch (e) { post({ op: 'model', ok: false, error: String((e && e.message) || e) }); }
    return;
  }
  if (m.op === 'run') {
    if (!M) { post({ op: 'error', seq: m.seq, error: 'no model' }); return; }
    try {
      const t0 = performance.now(), out = [];
      for (const b of m.bufs || []) out.push(await infer(b));
      post({ op: 'joints', seq: m.seq, out, ms: performance.now() - t0 }, out.map((a) => a.buffer));
    } catch (e) { post({ op: 'error', seq: m.seq, error: String((e && e.message) || e) }); }
  }
};
})();
