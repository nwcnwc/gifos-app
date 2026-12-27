/*
 * gifos-bignum.js — exact integer arithmetic for money, on every browser.
 * Layer: Core (files.json "pay").
 *
 * Money amounts are decimal integer strings of base units (USDC has 6
 * decimals: $1 = "1000000"), and a few can be uint256 (an x402 quote, a
 * balanceOf answer). They are computed with BigInt. BigInt arrived in
 * Safari 14; the oldest browser GifOS supports is Safari 12.1, where the
 * money files load but every amount threw "Can't find variable: BigInt".
 *
 * A polyfill cannot bring back BigInt's operators (a * b, a < b, 0n), so
 * the money files do their arithmetic through THIS module's functions:
 *
 *   native — where BigInt exists (every modern browser): each function is
 *            the operator itself on a native bigint. Nothing changes there.
 *   js     — where it does not: a small signed integer in base 1e7 limbs.
 *            Same results, byte for byte (the unit suite runs the same
 *            vectors through both engines, and the money suites run with
 *            BigInt removed).
 *
 * Values are opaque: make them with of(), read them with str() or String(v),
 * and never compare or add them with operators (a js value's operators
 * throw or concatenate). Integer only, no fractions.
 *
 * of(v) follows BigInt(v): a decimal string (surrounding space, a sign,
 * '' = 0), a 0x/0o/0b string, an integer number, a boolean, or a value
 * this module made. Errors as BigInt: RangeError for a non-integer number,
 * SyntaxError for a bad string, TypeError for anything else. The js
 * engine also refuses, with a RangeError, a NUMBER beyond 2^53 (it cannot
 * know its exact digits); strings of any size are fine.
 *
 * Attaches to `GifOS.big`; `GifOS.big.make('js' | 'native')` builds either
 * engine (tests). Set root.GIFOS_BIG_FORCE_JS = true before this file loads
 * to use the js engine on a browser that has BigInt.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.big && GifOS.big.make) return;

  function makeNative() {
    const N = root.BigInt;
    const of = (v) => (typeof v === 'bigint' ? v : N(v));
    const Z = N(0);
    // Every op takes what of() takes, as the js engine does, so a caller that
    // passes a string behaves the same on both.
    return {
      engine: 'native',
      of,
      str: (a) => String(of(a)),
      isBig: (a) => typeof a === 'bigint',
      add: (a, b) => of(a) + of(b),
      sub: (a, b) => of(a) - of(b),
      mul: (a, b) => of(a) * of(b),
      div: (a, b) => of(a) / of(b),
      mod: (a, b) => of(a) % of(b),
      cmp: (a, b) => { const x = of(a), y = of(b); return x < y ? -1 : x > y ? 1 : 0; },
      eq: (a, b) => of(a) === of(b),
      lt: (a, b) => of(a) < of(b),
      le: (a, b) => of(a) <= of(b),
      gt: (a, b) => of(a) > of(b),
      ge: (a, b) => of(a) >= of(b),
      sign: (a) => { const x = of(a); return x < Z ? -1 : x > Z ? 1 : 0; },
      ZERO: Z,
    };
  }

  // ---- the js engine ---------------------------------------------------------
  // mag: little-endian limbs in base 1e7, no high zero limbs; zero = [] and
  // never negative. 1e7 * 1e7 + carries stays far below 2^53.
  function makeJs() {
    const BASE = 10000000;
    const DIG = 7;
    function Big(neg, mag) { this.neg = neg; this.mag = mag; Object.freeze(this); }
    function trim(m) { let n = m.length; while (n && m[n - 1] === 0) n--; return n === m.length ? m : m.slice(0, n); }
    function mk(neg, mag) { const m = trim(mag); return new Big(m.length ? neg : false, m); }
    function decStr(x) {
      const m = x.mag;
      if (!m.length) return '0';
      let s = String(m[m.length - 1]);
      for (let i = m.length - 2; i >= 0; i--) s += String(m[i]).padStart(DIG, '0');
      return (x.neg ? '-' : '') + s;
    }
    Big.prototype.toString = function () { return decStr(this); };
    Big.prototype.toJSON = function () { throw new TypeError('Do not know how to serialize a BigInt'); };
    // String context ('$' + v, `${v}`, String(v)) reads the digits, as a bigint
    // does; numeric context (v < w, +v) throws instead of guessing.
    Big.prototype[Symbol.toPrimitive] = function (hint) {
      if (hint === 'number') throw new TypeError('gifos-bignum: compare and compute with GifOS.big, not operators');
      return decStr(this);
    };

    function fromDigits(s, radix) {
      // s: digits only, radix 10/16/8/2
      let mag = [];
      if (radix === 10) {
        for (let end = s.length; end > 0; end -= DIG) mag.push(parseInt(s.slice(Math.max(0, end - DIG), end), 10));
        return trim(mag);
      }
      for (let i = 0; i < s.length; i++) {
        let carry = parseInt(s[i], radix);
        for (let j = 0; j < mag.length; j++) { const t = mag[j] * radix + carry; mag[j] = t % BASE; carry = Math.floor(t / BASE); }
        if (carry) mag.push(carry);
      }
      return trim(mag);
    }
    function fromSafe(n) {
      const neg = n < 0; let a = Math.abs(n); const mag = [];
      while (a > 0) { mag.push(a % BASE); a = Math.floor(a / BASE); }
      return mk(neg, mag);
    }
    function of(v) {
      if (v instanceof Big) return v;
      if (typeof v === 'number') {
        if (!Number.isInteger(v)) throw new RangeError('The number ' + v + ' cannot be converted to a BigInt because it is not an integer');
        if (!Number.isSafeInteger(v)) throw new RangeError('gifos-bignum: the number ' + v + ' is beyond 2^53 and has no exact digits here; pass it as a string');
        return fromSafe(v);
      }
      if (typeof v === 'boolean') return fromSafe(v ? 1 : 0);
      if (typeof v === 'string') {
        const s = v.trim();
        if (s === '') return mk(false, []);
        let m = /^([+-]?)([0-9]+)$/.exec(s);
        if (m) return mk(m[1] === '-', fromDigits(m[2], 10));
        m = /^0([xXoObB])([0-9a-fA-F]+)$/.exec(s);
        if (m) {
          const radix = { x: 16, o: 8, b: 2 }[m[1].toLowerCase()];
          const ok = radix === 16 ? /^[0-9a-fA-F]+$/ : radix === 8 ? /^[0-7]+$/ : /^[01]+$/;
          if (ok.test(m[2])) return mk(false, fromDigits(m[2], radix));
        }
        throw new SyntaxError('Cannot convert ' + v + ' to a BigInt');
      }
      throw new TypeError('Cannot convert ' + String(v) + ' to a BigInt');
    }

    function cmpMag(a, b) {
      if (a.length !== b.length) return a.length < b.length ? -1 : 1;
      for (let i = a.length - 1; i >= 0; i--) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
      return 0;
    }
    function addMag(a, b) {
      const out = []; let carry = 0;
      for (let i = 0; i < Math.max(a.length, b.length) || carry; i++) {
        const t = (a[i] || 0) + (b[i] || 0) + carry;
        out.push(t % BASE); carry = t >= BASE ? 1 : 0;
      }
      return out;
    }
    function subMag(a, b) { // |a| >= |b|
      const out = []; let borrow = 0;
      for (let i = 0; i < a.length; i++) {
        let t = a[i] - (b[i] || 0) - borrow;
        if (t < 0) { t += BASE; borrow = 1; } else borrow = 0;
        out.push(t);
      }
      return trim(out);
    }
    function mulMag(a, b) {
      if (!a.length || !b.length) return [];
      const out = new Array(a.length + b.length).fill(0);
      for (let i = 0; i < a.length; i++) {
        let carry = 0;
        for (let j = 0; j < b.length; j++) {
          const t = out[i + j] + a[i] * b[j] + carry;
          out[i + j] = t % BASE; carry = Math.floor(t / BASE);
        }
        let k = i + b.length;
        while (carry) { const t = out[k] + carry; out[k] = t % BASE; carry = Math.floor(t / BASE); k++; }
      }
      return trim(out);
    }
    function mulSmall(a, s) { // 0 <= s < BASE
      const out = []; let carry = 0;
      for (let i = 0; i < a.length; i++) { const t = a[i] * s + carry; out.push(t % BASE); carry = Math.floor(t / BASE); }
      if (carry) out.push(carry);
      return trim(out);
    }
    // |a| / |b| -> [quotient mag, remainder mag]; schoolbook in base 1e7, each
    // quotient limb found by bisection (24 steps), exact for any size.
    function divMag(a, b) {
      if (b.length === 1) {
        const d = b[0]; const q = new Array(a.length); let r = 0;
        for (let i = a.length - 1; i >= 0; i--) { const t = r * BASE + a[i]; q[i] = Math.floor(t / d); r = t % d; }
        return [trim(q), r ? [r] : []];
      }
      const q = new Array(a.length).fill(0); let r = [];
      for (let i = a.length - 1; i >= 0; i--) {
        r = trim([a[i]].concat(r));
        let lo = 0, hi = BASE - 1;
        while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (cmpMag(mulSmall(b, mid), r) <= 0) lo = mid; else hi = mid - 1; }
        q[i] = lo;
        if (lo) r = subMag(r, mulSmall(b, lo));
      }
      return [trim(q), r];
    }

    const add = (x, y) => {
      const a = of(x), b = of(y);
      if (a.neg === b.neg) return mk(a.neg, addMag(a.mag, b.mag));
      const c = cmpMag(a.mag, b.mag);
      if (c === 0) return mk(false, []);
      return c > 0 ? mk(a.neg, subMag(a.mag, b.mag)) : mk(b.neg, subMag(b.mag, a.mag));
    };
    const neg = (a) => mk(!a.neg, a.mag);
    const sub = (x, y) => add(x, neg(of(y)));
    const mul = (x, y) => { const a = of(x), b = of(y); return mk(a.neg !== b.neg, mulMag(a.mag, b.mag)); };
    function divmod(x, y) {
      const a = of(x), b = of(y);
      if (!b.mag.length) throw new RangeError('Division by zero');
      const qr = divMag(a.mag, b.mag);
      return [mk(a.neg !== b.neg, qr[0]), mk(a.neg, qr[1])];   // truncates toward zero; remainder takes the dividend's sign
    }
    const cmp = (x, y) => {
      const a = of(x), b = of(y);
      if (a.neg !== b.neg) return a.neg ? -1 : 1;
      const c = cmpMag(a.mag, b.mag);
      return a.neg ? -c : c;
    };
    const ZERO = mk(false, []);
    return {
      engine: 'js',
      of,
      str: (a) => decStr(of(a)),
      isBig: (a) => a instanceof Big,
      add, sub, mul,
      div: (a, b) => divmod(a, b)[0],
      mod: (a, b) => divmod(a, b)[1],
      cmp,
      eq: (a, b) => cmp(a, b) === 0,
      lt: (a, b) => cmp(a, b) < 0,
      le: (a, b) => cmp(a, b) <= 0,
      gt: (a, b) => cmp(a, b) > 0,
      ge: (a, b) => cmp(a, b) >= 0,
      sign: (a) => cmp(a, ZERO),
      ZERO,
    };
  }

  function make(engine) {
    if (engine === 'native') {
      if (typeof root.BigInt !== 'function') throw new Error('gifos-bignum: this engine has no BigInt');
      return makeNative();
    }
    if (engine === 'js') return makeJs();
    throw new Error('gifos-bignum: unknown engine "' + engine + '"');
  }

  const useJs = typeof root.BigInt !== 'function' || root.GIFOS_BIG_FORCE_JS === true;
  const big = make(useJs ? 'js' : 'native');
  big.make = make;
  GifOS.big = big;
  if (typeof module !== 'undefined' && module.exports) module.exports = big;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
