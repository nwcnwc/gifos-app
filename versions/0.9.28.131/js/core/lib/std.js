/*
 * js/core/lib/std.js: the helpers every page and layer shares, one copy (GifOS.std; a core part's __G.std): hex, base64,
 * base64url, a JWT's payload, HTML escaping, sleep. Stateless; base64 in chunks (no stack overflow on big buffers). ES5.
 * Layer: Core.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.std) return;
  function u8(x) {
    if (x instanceof Uint8Array) return x;
    if (Object.prototype.toString.call(x) === '[object ArrayBuffer]') return new Uint8Array(x);
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    return Uint8Array.from(x || []);
  }
  var HEX = []; for (var i = 0; i < 256; i++) HEX.push((i < 16 ? '0' : '') + i.toString(16));
  function hex(x) { var a = u8(x), s = ''; for (var i = 0; i < a.length; i++) s += HEX[a[i]]; return s; }
  function unhex(s) {
    s = String(s || ''); var out = new Uint8Array(s.length >> 1);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }
  var CHUNK = 0x8000;
  function binary(x) { var a = u8(x), s = ''; for (var i = 0; i < a.length; i += CHUNK) s += String.fromCharCode.apply(null, a.subarray(i, i + CHUNK)); return s; }
  function b64(x) { return root.btoa(binary(x)); }
  function unb64(s) { var b = root.atob(String(s == null ? '' : s)), out = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
  function b64u(x) { return b64(x).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = String(s == null ? '' : s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); }
  function utf8(s) { return new root.TextEncoder().encode(String(s == null ? '' : s)); }
  function text(x) { return new root.TextDecoder().decode(u8(x)); }
  // read, never checked: whoever acts on a claim verifies the token first
  function jwtPayload(t) { try { return JSON.parse(text(unb64u(String(t).split('.')[1]))); } catch (e) { return null; } }
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  GifOS.std = { hex: hex, unhex: unhex, b64: b64, unb64: unb64, b64u: b64u, unb64u: unb64u, utf8: utf8, text: text, jwtPayload: jwtPayload, escapeHtml: escapeHtml, sleep: sleep };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.std;
})(typeof window !== 'undefined' ? window : globalThis);
