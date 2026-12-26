/*
 * js/core/view/care.js — what a person sees of care identity (view part). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Views. js/gifos-care.js holds the logic (roles, the lock, a stopped device). This file paints it, only while
 * care is on (a care organization's site, or a device holding a care pass): the lock screen over everything (set up the
 * unlock, unlock with the PIN or the passkey, or the words for a device its organization stopped), and a small staff
 * line (the verified name and role, Lock, and the audit log's export when js/care-audit.js is loaded). It feeds the
 * logic the person's touches and the page being hidden. Off care, it draws nothing and listens to nothing.
 * Also the care camera seat's standing line (GifOS.careView.camera, any site): see below.
 * Loaded by every page that has a screen, right after js/core/view/subs.js.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  // ---- the care camera seat (js/care-monitor.js duties; the Core's careCam calls this) ---------------------------------
  // A standing line on the monitored device, never hidden while the camera seat is on: "This room is monitored. Camera
  // and microphone on.", who is watching, the latest look-in ("Ana is looking in", read aloud), and its person's two
  // buttons: Pause camera (it comes back by itself; watchers are told) and Call for help. Drawn on any page, care site
  // or not: the right is the device's standing camera, not a care role. It sits ABOVE any care lock and outside the body
  // (which a lock makes inert): its person must always be able to read it and press it. Stacking, top down: the alarm
  // screen (view/alarm.js), this line, the care lock.
  if (root.document) {
    const doc = root.document;
    const CAM_CSS = '#care-cam{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 84px);transform:translateX(-50%);z-index:2147483646;width:min(520px,calc(100vw - 32px));box-sizing:border-box;padding:.6rem .8rem;border-radius:14px;background:rgba(10,14,20,.88);color:#eef2f6;font:15px/1.35 system-ui,sans-serif;text-align:center}' +
      '#care-cam .care-cam-line{font-weight:600}#care-cam .care-cam-who,#care-cam .care-cam-look{color:#c9d3dd;margin-top:.2rem}#care-cam .care-cam-look{color:#ffe08a}' +
      '#care-cam .care-cam-btns{display:flex;gap:.5rem;justify-content:center;margin-top:.5rem;flex-wrap:wrap}#care-cam button{font:inherit;padding:.45rem .9rem;border-radius:999px;border:1px solid #5a6676;background:transparent;color:inherit;cursor:pointer}' +
      '#care-cam button[data-care-cam="help"]{background:#c0392b;border-color:#c0392b;color:#fff}';
    let box = null;
    const M = () => GifOS.careMonitor || {};
    const mk = (tag, attrs, text) => { const e = doc.createElement(tag); for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
    const hhmm = (t) => { try { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
    // camera(state, act): state {on, paused (until, ms; 0 = live), picks [pause minutes], watching [names], lookIn (text while
    // that seat looks in, or null), lookedIn ({text, at} once it left, or null), lookAt, dark}; act(what, min): 'pause' (one of the picks) | 'resume' | 'help' (the Core decides; this only reports the press).
    function camera(state, act) {
      if (!state || !state.on) { if (box) { box.remove(); box = null; } return; }
      if (!doc.getElementById('care-cam-css')) { const st = mk('style', { id: 'care-cam-css' }); st.textContent = CAM_CSS; (doc.head || doc.documentElement).appendChild(st); }
      if (!box) { box = mk('div', { id: 'care-cam', role: 'status', 'aria-live': 'polite' }); doc.documentElement.appendChild(box); }   // outside the body: a lock's inert never reaches it
      // the Core holds the look-in (present while that seat receives the picture, then past with its time); only a
      // new look-in is announced as an alert, never a repaint of the same one
      const look = state.lookIn || (state.lookedIn && state.lookedIn.text ? state.lookedIn.text + ' at ' + hhmm(state.lookedIn.at) : '');
      const fresh = !!state.lookIn && String(state.lookAt || '') !== (box.dataset.lookAt || '');
      if (state.lookIn) box.dataset.lookAt = String(state.lookAt || '');
      box.textContent = '';
      box.appendChild(mk('div', { class: 'care-cam-line', 'data-care-cam': 'line' }, state.paused ? 'Camera paused until ' + hhmm(state.paused) + '. It comes back on by itself.' : (M().MONITORED_TEXT || 'This room is monitored. Camera and microphone on.')));
      const who = M().watchingText ? M().watchingText(state.watching || []) : '';
      if (who) box.appendChild(mk('div', { class: 'care-cam-who', 'data-care-cam': 'who' }, who));
      if (look) box.appendChild(mk('div', fresh ? { class: 'care-cam-look', 'data-care-cam': 'look', role: 'alert' } : { class: 'care-cam-look', 'data-care-cam': 'look' }, look));
      if (state.dark) box.appendChild(mk('div', { class: 'care-cam-who', 'data-care-cam': 'dark' }, 'Too dark to watch.'));
      const btns = mk('div', { class: 'care-cam-btns' });
      if (state.paused) { const b = mk('button', { type: 'button', 'data-care-cam': 'resume' }, 'Turn the camera back on'); b.onclick = () => { try { act('resume'); } catch (e) {} }; btns.appendChild(b); }
      else (state.picks || []).forEach((min, i) => { const b = mk('button', { type: 'button', 'data-care-cam': 'pause', 'data-min': String(min) }, M().pauseLabel ? M().pauseLabel(min, i) : String(min)); b.onclick = () => { try { act('pause', min); } catch (e) {} }; btns.appendChild(b); });
      const b2 = mk('button', { type: 'button', 'data-care-cam': 'help' }, 'Call for help');
      b2.onclick = () => { try { act('help'); } catch (e) {} };
      btns.appendChild(b2);
      box.appendChild(btns);
    }
    // ---- a GifOS Monitor watches this meeting (MONTILES, Nathan 12-11) ------------------------------------------------
    // A Monitor wall shows every camera that is on as a tile, so every seat it watches is told, in one plain line in the
    // care line's words: "This room is monitored. Watching: Front desk". names: the watching seats (the Core's
    // model.care.watched; [] removes the line). A care camera seat's own standing line already says who is watching.
    const MON_CSS = '#mon-watched{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 6px);transform:translateX(-50%);z-index:2147483000;max-width:calc(100vw - 32px);box-sizing:border-box;' +
      'padding:.25rem .7rem;border-radius:999px;background:rgba(12,18,26,.85);color:#e8eef4;font:13px/1.35 system-ui,sans-serif;text-align:center;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
    let mon = null;
    function watched(names) {
      names = Array.isArray(names) ? names.filter(Boolean).map(String) : [];
      if (!names.length || doc.getElementById('care-cam')) { if (mon) { mon.remove(); mon = null; } return; }
      if (!doc.getElementById('mon-watched-css')) { const st = mk('style', { id: 'mon-watched-css' }); st.textContent = MON_CSS; (doc.head || doc.documentElement).appendChild(st); }
      if (!mon) { mon = mk('div', { id: 'mon-watched', 'data-watched': '1', role: 'status', 'aria-live': 'polite' }); doc.documentElement.appendChild(mon); }
      const text = 'This room is monitored. ' + (M().watchingText ? M().watchingText(names) : 'Watching: ' + names.join(', '));
      if (mon.textContent !== text) mon.textContent = text;
    }
    GifOS.careView = Object.freeze({ camera, watched });
  }
  const C = GifOS.care;
  if (!C || !root.document) return;
  const doc = root.document;
  const ROLE_WORD = { caregiver: 'Caregiver', dispatcher: 'Dispatcher', admin: 'Care admin', visitor: 'Visitor' };
  // The lock sits under the resident's own lines (the camera line above, the alarm screen above that).
  const CSS = '#care-lock{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483645;background:#0b0f14;color:#eef2f6;display:flex;align-items:center;justify-content:center;font:16px system-ui,sans-serif}' +
    '#care-lock .care-box{width:min(360px,calc(100vw - 32px));text-align:center}#care-lock h2{margin:0 0 .4rem;font-size:1.4rem}#care-lock p{margin:.3rem 0 .9rem;color:#b8c2cc}' +
    '#care-lock input{width:100%;box-sizing:border-box;font-size:1.3rem;letter-spacing:.3em;text-align:center;padding:.6rem;border-radius:10px;border:1px solid #445;background:#141b24;color:#fff;margin:.25rem 0}' +
    '#care-lock button{display:block;width:100%;margin:.45rem 0;padding:.7rem;border-radius:10px;border:0;font-size:1rem;cursor:pointer;background:#2f6fde;color:#fff}' +
    '#care-lock button.ghost{background:transparent;border:1px solid #445;color:#dde}#care-lock .care-err{color:#ff9c9c;min-height:1.2em}' +
    '#care-chip{position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:2147483000;display:flex;gap:.4rem;align-items:center;padding:.25rem .5rem;border-radius:999px;background:rgba(12,18,26,.85);color:#e8eef4;font:13px system-ui,sans-serif}' +
    '#care-chip button{font:inherit;padding:.15rem .55rem;border-radius:999px;border:1px solid #556;background:transparent;color:inherit;cursor:pointer}';
  let wired = false, overlay = null, chip = null, busy = false;

  function css() { if (!doc.getElementById('care-css')) { const s = doc.createElement('style'); s.id = 'care-css'; s.textContent = CSS; (doc.head || doc.documentElement).appendChild(s); } }
  function el(tag, attrs, text) { const e = doc.createElement(tag); for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  function setInert(on) { try { if (doc.body) doc.body.inert = !!on; } catch (e) {} }
  function exitFloat() {
    // A locked care device shows nothing of the meeting: a floating picture (picture-in-picture) closes with the lock.
    try { if (doc.pictureInPictureElement && doc.exitPictureInPicture) doc.exitPictureInPicture().catch(() => {}); } catch (e) {}
    try { if (root.documentPictureInPicture && root.documentPictureInPicture.window) root.documentPictureInPicture.window.close(); } catch (e) {}
    // An element full screen (the Focus view) paints above every z-index outside it: it would bury the lock.
    try { const F = GifOS.viewKit && GifOS.viewKit.fullscreen; if (F && F.release) F.release(); } catch (e) {}
  }

  // ---- the lock screen --------------------------------------------------------------------------------------------------
  function lockBox() {
    if (!overlay) {
      overlay = el('div', { id: 'care-lock', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'care-lock-title' });
      overlay.appendChild(el('div', { class: 'care-box' }));
      doc.documentElement.appendChild(overlay);   // outside the body, so the body can be inert under it
    }
    return overlay.firstChild;
  }
  function closeLock() { if (overlay) { overlay.remove(); overlay = null; } setInert(false); }   // a lock opened again always rebuilds
  function say(box, words) { const e = box.querySelector('.care-err'); if (e) e.textContent = words || ''; }
  function paintLock() {
    if (!C.active() || !C.locked() || C.follower()) { closeLock(); return; }   // a frame never paints a lock: the outer page's covers it
    css(); exitFloat(); setInert(true);
    const box = lockBox();
    const st = C.staff();
    // The screen is rebuilt only when what it shows changes: the 30 s refresh and another tab's storage word repaint it,
    // and a rebuild wiped a PIN being typed.
    const sig = [C.isStopped(), C.hasUnlock(), C.unlockKind(), st ? st.staffName + '|' + st.role : ''].join('|');
    if (overlay.dataset.sig === sig && box.firstChild) return;
    overlay.dataset.sig = sig;
    box.textContent = '';
    if (C.isStopped()) {
      box.appendChild(el('h2', { id: 'care-lock-title' }, 'This device was stopped'));
      box.appendChild(el('p', {}, 'Your organization stopped GifOS care on this device. Tap Continue to remove its care pass from this device. Ask your organization for a new one.'));
      box.appendChild(el('p', { class: 'care-err', role: 'alert' }));
      const go = el('button', { type: 'button', 'data-care': 'wipe' }, 'Continue');
      go.onclick = async () => { await C.unlock({}); closeLock(); paintChip(); };
      box.appendChild(go);
      return;
    }
    if (!C.hasUnlock()) {
      box.appendChild(el('h2', { id: 'care-lock-title' }, 'Set up how you unlock this device'));
      box.appendChild(el('p', {}, (st ? st.staffName + ', this' : 'This') + ' device locks itself when you step away. Choose a PIN of ' + C.PIN_MIN + ' or more digits, or use a passkey.'));
      const a = el('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', 'aria-label': 'New PIN', 'data-care': 'pin-new' });
      const b = el('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', 'aria-label': 'Type the PIN again', 'data-care': 'pin-again' });
      box.appendChild(a); box.appendChild(b);
      box.appendChild(el('p', { class: 'care-err', role: 'alert' }));
      const ok = el('button', { type: 'button', 'data-care': 'pin-set' }, 'Use this PIN');
      ok.onclick = async () => {
        if (busy) return;
        if (a.value !== b.value) return say(box, 'The two PINs do not match.');
        busy = true; say(box, 'Saving…');
        const r = await C.setPin(a.value); busy = false;
        if (r.error) return say(box, r.error);
        doneUnlock();
      };
      box.appendChild(ok);
      const pk = el('button', { type: 'button', class: 'ghost', 'data-care': 'passkey-set' }, 'Use a passkey instead');
      pk.onclick = async () => { if (busy) return; busy = true; const r = await C.setPasskey(); busy = false; if (r.error) return say(box, r.error); doneUnlock(); };
      box.appendChild(pk);
      requestAnimationFrame(() => { try { a.focus(); } catch (e) {} });
      return;
    }
    box.appendChild(el('h2', { id: 'care-lock-title' }, 'Locked'));
    box.appendChild(el('p', {}, st ? st.staffName + ' · ' + (ROLE_WORD[st.role] || st.role) : 'Unlock to go on.'));
    if (C.unlockKind() === 'pin') {
      const pin = el('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', 'aria-label': 'PIN', 'data-care': 'pin' });
      box.appendChild(pin);
      box.appendChild(el('p', { class: 'care-err', role: 'alert' }));
      const go = el('button', { type: 'button', 'data-care': 'unlock' }, 'Unlock');
      const run = async () => {
        if (busy) return;
        busy = true; say(box, 'Checking…');
        const r = await C.unlock({ pin: pin.value }); busy = false;
        if (r.stopped) { paintLock(); return; }
        if (r.error) { pin.value = ''; say(box, r.error); try { pin.focus(); } catch (e) {} return; }
        doneUnlock();
      };
      go.onclick = run;
      pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
      box.appendChild(go);
      requestAnimationFrame(() => { try { pin.focus(); } catch (e) {} });
    } else {
      box.appendChild(el('p', { class: 'care-err', role: 'alert' }));
      const go = el('button', { type: 'button', 'data-care': 'unlock' }, 'Unlock with your passkey');
      go.onclick = async () => { if (busy) return; busy = true; const r = await C.unlock({ passkey: true }); busy = false; if (r.stopped) return paintLock(); if (r.error) return say(box, r.error); doneUnlock(); };
      box.appendChild(go);
    }
  }
  function doneUnlock() { closeLock(); paintChip(); }

  // ---- the staff line ---------------------------------------------------------------------------------------------------
  function paintChip() {
    if (!C.on()) { if (chip) { chip.remove(); chip = null; } return; }
    css();
    if (!chip) { chip = el('div', { id: 'care-chip', role: 'status' }); (doc.body || doc.documentElement).appendChild(chip); }
    chip.textContent = '';
    const st = C.staff();
    chip.appendChild(el('span', { 'data-care': 'who' }, st ? '✓ ' + st.staffName + ' · ' + (ROLE_WORD[st.role] || st.role) : ROLE_WORD.visitor));
    if (C.lockable()) { const b = el('button', { type: 'button', 'data-care': 'lock-now' }, 'Lock'); b.onclick = () => { C.lock('tap'); paintLock(); }; chip.appendChild(b); }
    if (GifOS.careAudit && GifOS.careAudit.download && st) { const b = el('button', { type: 'button', 'data-care': 'audit-export' }, 'Audit log'); b.onclick = () => { GifOS.careAudit.download().catch(() => {}); }; chip.appendChild(b); }
    if (GifOS.careAudit && GifOS.careAudit.unsaved && GifOS.careAudit.unsaved()) chip.appendChild(el('span', { 'data-care': 'audit-unsaved' }, 'Audit log cannot be saved: export it now'));
  }

  // ---- what the logic is fed ------------------------------------------------------------------------------------------
  function wire() {
    if (wired) return;
    wired = true;
    const touch = () => { if (!C.locked()) C.touch(); };
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) doc.addEventListener(ev, touch, { capture: true, passive: true });
    let moved = 0;
    doc.addEventListener('pointermove', () => { const t = Date.now(); if (t - moved > 2000) { moved = t; touch(); } }, { capture: true, passive: true });
    const check = () => { if (C.tick(Date.now(), doc.visibilityState === 'hidden')) paintLock(); };
    doc.addEventListener('visibilitychange', check);
    root.addEventListener('pagehide', () => { C.tick(Date.now(), true); });   // the page leaves: its hide is written down for the next page (carried)
    setInterval(check, GifOS.timings.CARE_LOCK_TICK_MS);
    setInterval(() => { C.refresh().then(() => { paintChip(); paintLock(); }).catch(() => {}); }, GifOS.timings.CARE_REFRESH_MS);
    root.addEventListener('storage', (e) => { const k = String((e && e.key) || ''); if (/^gifos-care-/.test(k) && k !== 'gifos-care-seen') { paintLock(); paintChip(); } });   // another tab locked or unlocked (not its on-screen word)
  }
  C.onChange((what) => { if (what === 'lock' || what === 'stopped' || what === 'wiped') paintLock(); paintChip(); if (C.active()) wire(); });
  const read = () => C.refresh().then(() => { if (C.active()) { wire(); paintChip(); paintLock(); } }).catch(() => {});
  // The care pass is one of this device's rights: read at the start, and again whenever those change (a setup link's pass can
  // arrive after the first read; until it was read again a caregiver's new device stood open, with no name and no lock).
  const start = () => { if (GifOS.rights && GifOS.rights.on) GifOS.rights.on(read); return read(); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
