/*
 * GifOS care names. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Metadata minimization in the care environment. A room name never reaches a GifOS server (the page
 * derives the relay's room id and the room key from it; the address keeps it in the fragment), but it does travel in the
 * link people send by text or email, in browser history and on a lock-screen ring. So in the care environment:
 *   - a room name box with nothing typed starts a room with a random code (the lobby already does that);
 *   - a typed name that looks like a person's name, a date of birth or a record number gets a soft warning under the box
 *     (never a block: the person may know better);
 *   - an agency's own scheduler can turn a visit id into a room name with visitRoom(visitId, agencyKey): an HMAC under a
 *     key the agency keeps (never in a page), so the link names no patient and two staff devices given the same visit
 *     land in the same room.
 * Off on the public site: on() reads the care environment's baked config (GifOS.env.care).
 *
 * Works in a page and in Node (an agency's scheduler can require it).
 */
(function (root) {
  'use strict';
  const G = root.GifOS = root.GifOS || {};

  const on = () => { try { return !!(G.env && G.env.care); } catch (e) { return false; } };

  // Common given names (a short list on purpose: the warning is a nudge, not a detector). Lower case.
  const GIVEN = new Set(('mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret '
    + 'sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura '
    + 'cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel '
    + 'carolyn janet catherine maria heather diane ruth julie olivia joyce virginia victoria kelly lauren christina joan '
    + 'evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann sara madison frances kathryn janice '
    + 'jean abigail alice judy sophia grace denise amber doris marilyn danielle beverly isabella theresa diana natalie '
    + 'brittany charlotte marie kayla alexis lori rose edna mildred irene ethel '
    + 'james robert john michael david william richard joseph thomas charles christopher daniel matthew anthony mark '
    + 'donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason jeffrey ryan jacob gary '
    + 'nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond '
    + 'jack dennis jerry tyler aaron jose adam nathan henry douglas zachary peter kyle ethan walter noah jeremy christian '
    + 'keith roger terry gerald harold sean austin carl arthur lawrence dylan jesse jordan bryan billy joe bruce gabriel '
    + 'logan albert willie alan juan wayne elijah randy roy vincent ralph eugene russell bobby mason philip louis harry '
    + 'earl howard fred herbert clarence ernest stanley leonard norman').split(' ').filter(Boolean));
  const HONORIFIC = /(^|[\s,.(])(mr|mrs|ms|miss|mx|dr|grandma|grandpa|granny|nana|papa|aunt|uncle)\.?(\s|$)/i;
  const PATIENTWORD = /(^|[\s_-])(patient|pt|client|resident|mrn|dob)([\s_:#.-]|$)/i;
  const DATE = /\b(\d{1,2}[\/.-]\d{1,2}[\/.-](\d{2}|\d{4})|\d{4}-\d{2}-\d{2})\b/;
  const DIGITS = /\d{6,}/;   // a record number, a phone number, a member id
  const CODE = /^visit-[a-km-z2-9]{16}$/;   // 'visit-' + 16 of B32 below (80 bits)

  // looksLikePersonName(name) -> '' or the reason: 'name' | 'honorific' | 'patient' | 'date' | 'number'.
  function looksLikePersonName(name) {
    const s = String(name == null ? '' : name).normalize('NFC').trim();
    if (!s) return '';
    if (CODE.test(s)) return '';   // our own visit code (visitRoom / randomRoom) names nothing, even when its letters run to digits
    if (DATE.test(s)) return 'date';
    if (DIGITS.test(s.replace(/[\s()+.-]/g, ''))) return 'number';
    if (HONORIFIC.test(s)) return 'honorific';
    if (PATIENTWORD.test(s)) return 'patient';
    const words = s.split(/[\s_.,-]+/).filter(Boolean);
    if (words.some((w) => GIVEN.has(w.toLowerCase().replace(/['’]s$/, '')))) return 'name';
    // Two or three capitalized words of letters only ("Rosa Delgado", "Ann-Marie O'Neil"): read as a full name.
    const cap = words.filter((w) => /^\p{Lu}[\p{L}'’]{1,}$/u.test(w));
    if (words.length >= 2 && words.length <= 3 && cap.length === words.length) return 'name';
    return '';
  }

  const WARN = {
    name: 'This looks like a person’s name. The room name travels in the link you send: use a visit code instead.',
    honorific: 'This looks like it names a person. The room name travels in the link you send: use a visit code instead.',
    patient: 'Keep patient details out of room names. The room name travels in the link you send.',
    date: 'Keep dates of birth out of room names. The room name travels in the link you send.',
    number: 'Keep record and phone numbers out of room names. The room name travels in the link you send.',
  };

  // visitRoom(visitId, agencyKey) -> Promise<'visit-' + 16 base32 characters>. agencyKey: the agency's secret, at least
  // 16 bytes, as hex or raw bytes. The visit id alone would be guessable (they count up), so a key nobody outside the
  // agency holds is required.
  const B32 = 'abcdefghijkmnpqrstuvwxyz23456789';
  function b32(bytes, n) {
    let out = '', bits = 0, val = 0;
    for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5 && out.length < n) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    return out;
  }
  const subtle = () => (root.crypto && root.crypto.subtle) || (typeof require === 'function' ? require('crypto').webcrypto.subtle : null);
  async function visitRoom(visitId, agencyKey) {
    const id = String(visitId == null ? '' : visitId).trim();
    if (!id) throw new Error('visitRoom: no visit id');
    let key = agencyKey;
    if (typeof key === 'string') { if (!/^([0-9a-f]{2}){16,}$/i.test(key)) throw new Error('visitRoom: the agency key must be at least 16 bytes of hex'); key = Uint8Array.from(key.match(/../g).map((h) => parseInt(h, 16))); }
    if (!(key instanceof Uint8Array) || key.length < 16) throw new Error('visitRoom: the agency key must be at least 16 bytes');
    const S = subtle();
    const k = await S.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await S.sign('HMAC', k, new TextEncoder().encode('gifos-care-visit|' + id)));
    return 'visit-' + b32(mac, 16);
  }
  // randomRoom() -> 'visit-' + 16 random base32 characters (80 bits): a room name that names nothing.
  function randomRoom() {
    const c = (root.crypto && root.crypto.getRandomValues) ? root.crypto : require('crypto').webcrypto;
    return 'visit-' + b32(c.getRandomValues(new Uint8Array(10)), 16);
  }

  // ---- the page: the soft warning under every room name box, in the care environment only ----
  const BOXES = ['#lob-admin-name', '#lob-open-name', 'input[name="room"]'];
  function lint(input) {
    if (!input || input.__careLint) return;
    input.__careLint = true;
    const doc = input.ownerDocument;
    const note = doc.createElement('div');
    note.className = 'care-name-warn';
    note.setAttribute('role', 'status');
    note.hidden = true;
    note.style.cssText = 'font-size:12px;line-height:1.3;margin:4px 0 0;color:var(--warn, #b26a00)';
    input.insertAdjacentElement('afterend', note);
    input.setAttribute('placeholder', 'Visit code (leave empty for a random one)');
    const paint = () => { const why = looksLikePersonName(input.value); note.hidden = !why; note.textContent = why ? WARN[why] : ''; input.toggleAttribute('data-care-warn', !!why); };
    input.addEventListener('input', paint);
    paint();
  }
  function wire(doc) {
    if (!on() || !doc || !doc.querySelectorAll) return 0;
    let n = 0;
    for (const sel of BOXES) for (const el of doc.querySelectorAll(sel)) { if (!el.__careLint) n++; lint(el); }
    return n;
  }
  if (root.document && root.document.addEventListener) {
    const go = () => {
      wire(root.document);
      // A box painted later (the home screen's) is wired the first time a person goes into it.
      if (on()) root.document.addEventListener('focusin', (e) => { const t = e.target; if (t && t.matches && BOXES.some((b) => t.matches(b))) lint(t); });
    };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', go); else go();
  }

  const API = { on, looksLikePersonName, visitRoom, randomRoom, wire, WARN };
  G.careNames = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
