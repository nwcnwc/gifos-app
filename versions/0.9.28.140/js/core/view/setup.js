/*
 * js/core/view/setup.js — one-step setup of a care device (Surface view). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Views. SETUP = INSTALL ONE CREDENTIAL; everything else derives from its line items (js/care-monitor.js duties()).
 * The organization mints one pass per device from a preset row and hands over its setup code: a link whose fragment
 * (#setup=<code>, never sent to any server) carries the pass and its key. Opening it here:
 *   1. installs the pass on this device (GifOS.rights.install: the same road as a pass file) and takes the code out of
 *      the address and the history at once (the code is a bearer credential: whoever opens it holds the pass);
 *   2. reads what the device now may do, through GifOS.rights only (never a preset's or a plan's name), and walks only
 *      what a person must physically do:
 *      - a camera (standingCamera): allow camera + microphone, plug in and keep the screen on, name the room's label,
 *        aim the camera (live preview); then the device FOUNDS ITS OWN HOSTED ROOM: a random room name, a host key and a
 *        room password made here and never typed, kept on this device only; it shows the code a Monitor or a caregiver
 *        scans to add this camera ("Add this camera to a Monitor"), and goes live;
 *      - anyone else (caregiver, wall, family): allow notifications (the Doorbell), then add a camera by its code.
 *   The explicit check needs nothing here: a credential carrying explicitOffStanding already starts both halves off.
 *   After setup there are no settings to visit.
 * Loaded by the meeting pages; draws nothing unless the address carries #setup=.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  const doc = root.document;
  if (!doc) return;
  const RE = /[#&]setup=([A-Za-z0-9_-]+)/;
  // The code: base64url of {v:1, w: <pass wallet>} (pay/mint-pass.mjs --setup writes it).
  function readCode(s) {
    try {
      const b = String(s).replace(/-/g, '+').replace(/_/g, '/');
      const bin = root.atob(b + '==='.slice((b.length + 3) % 4));
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      return o && o.v === 1 && o.w && typeof o.w === 'object' ? o : null;
    } catch (e) { return null; }
  }
  const roomLink = (r) => root.location.origin + root.location.pathname + '#' + GifOS.link.hash({ room: r.room, v: r.v });

  const CSS = '#care-setup{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483600;background:#0b0f14;color:#eef2f6;display:flex;align-items:center;justify-content:center;font:16px/1.4 system-ui,sans-serif}' +
    '#care-setup .cs-box{width:min(520px,calc(100vw - 32px));background:#0b0f14;color:#eef2f6}#care-setup h2{margin:.2rem 0 .8rem;font-size:1.4rem}' +
    '#care-setup ol{padding-left:1.2rem}#care-setup li{margin:.6rem 0}#care-setup li.done{color:#8fd19e}' +
    '#care-setup button{font:inherit;padding:.6rem 1rem;border-radius:10px;border:0;background:#2f6fde;color:#fff;cursor:pointer;margin:.3rem .3rem 0 0}' +
    '#care-setup button:disabled{opacity:.5;cursor:default}' +
    '#care-setup input{font:inherit;padding:.5rem;border-radius:8px;border:1px solid #445;background:#141b24;color:#fff;width:100%;box-sizing:border-box}' +
    '#care-setup video{width:100%;max-height:40vh;background:#000;border-radius:10px;margin-top:.5rem}' +
    '#care-setup .cs-code{background:#fff;border-radius:10px;padding:.5rem;width:220px;max-width:70%;margin:.5rem 0}#care-setup .cs-code svg{display:block;width:100%;height:auto}' +
    '#care-setup .cs-note{color:#b8c2cc;font-size:.92rem}#care-setup .cs-err{color:#ff9c9c}';
  const S = root.__careSetup = { step: 'start', kind: null, room: null, err: '' };
  const el = (tag, attrs, text) => { const e = doc.createElement(tag); for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
  function qrInto(box, text) {
    const draw = () => { try { const q = root.qrcode(0, 'M'); q.addData(text); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { box.textContent = ''; } };
    if (typeof root.qrcode === 'function') return draw();
    const s = doc.createElement('script'); s.src = 'js/vendor/qrcode.js'; s.onload = draw; doc.head.appendChild(s);
  }
  // The guide is one card of the popup library (js/dialog.js): its head, a body that scrolls, its actions always on screen.
  let box = null, acts = null;
  function frame(title) {
    if (!doc.getElementById('care-setup-css')) { const st = el('style', { id: 'care-setup-css' }); st.textContent = CSS; (doc.head || doc.documentElement).appendChild(st); }
    if (!box) { box = el('div', { id: 'care-setup', class: 'dlg-backdrop' }); doc.documentElement.appendChild(box); }
    box.textContent = '';
    const card = el('div', { class: 'dlg-box cs-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'care-setup-title' });
    card.appendChild(el('h2', { id: 'care-setup-title', class: 'dlg-head' }, title));
    const body = el('div', { class: 'dlg-body' });
    acts = el('div', { class: 'dlg-actions' });
    card.appendChild(body); card.appendChild(acts);
    box.appendChild(card);
    return body;
  }
  const button = (parent, id, text, fn) => { const b = el('button', { type: 'button', 'data-setup': id }, text); b.onclick = fn; parent.appendChild(b); return b; };

  // ---- the camera: what a person must do, then the room it makes for itself ---------------------------------------------
  let preview = null;
  function cameraSteps() {
    S.kind = 'camera';
    const b = frame('Set up this camera');
    b.appendChild(el('p', { class: 'cs-note' }, 'This device will watch one room, day and night, with its camera and microphone on. Everyone looking in is announced on this screen.'));
    const ol = el('ol'); b.appendChild(ol);
    const li1 = el('li', {}, 'Allow the camera and the microphone. '); ol.appendChild(li1);
    const v = el('video', { autoplay: '', muted: '', playsinline: '' }); v.muted = true;
    button(li1, 'allow', 'Allow camera and microphone', async () => {
      try {
        preview = await root.navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        v.srcObject = preview; li1.className = 'done'; S.step = 'allowed';
      } catch (e) { S.err = 'The camera or microphone was not allowed. Allow both in the browser\'s site settings, then try again.'; err.textContent = S.err; }
    });
    ol.appendChild(el('li', {}, 'Plug this device in and keep its screen on. On a phone or tablet, add this page to the Home Screen so it opens by itself.'));
    const li3 = el('li', {}, 'Name the room as the people watching should see it (for example "Kitchen" or "Room 2").');
    const name = el('input', { type: 'text', maxlength: '40', 'aria-label': 'Room label', 'data-setup': 'label', value: 'Room' });
    li3.appendChild(name); ol.appendChild(li3);
    const li4 = el('li', {}, 'Aim the camera at the room. The picture below is what the people watching will see.');
    li4.appendChild(v); ol.appendChild(li4);
    const err = el('p', { class: 'cs-err', role: 'alert' }); b.appendChild(err);
    button(acts, 'start', 'Start the camera', async () => {
      try {
        try { root.localStorage.setItem('gifos_name', (name.value || 'Room').trim().slice(0, (GifOS.link && GifOS.link.NAME_MAX) || 40) || 'Room'); } catch (e) {}
        const r = await GifOS.careMonitor.foundRoom();   // the Core makes the room's keys and keeps them on this device
        S.room = { room: r.room, v: r.v }; S.step = 'founded';
        if (preview) { for (const t of preview.getTracks()) { try { t.stop(); } catch (e) {} } preview = null; }
        cameraCode(r);
      } catch (e) { S.err = 'Could not make the room. Try again.'; err.textContent = S.err; }
    });
  }
  function cameraCode(r) {
    const b = frame('Add this camera to a Monitor');
    b.appendChild(el('p', {}, 'On the Monitor or a caregiver\'s phone, scan this code, or open the link. Then type the room password once.'));
    const link = roomLink(r);
    const q = el('div', { class: 'cs-code', 'data-setup': 'code' }); b.appendChild(q); qrInto(q, link);
    b.appendChild(el('p', { class: 'cs-note', 'data-setup': 'link' }, link));
    b.appendChild(el('p', { 'data-setup': 'pw' }, 'Room password: ' + r.pw));
    b.appendChild(el('p', { class: 'cs-note' }, 'Keep one Monitor open: if this camera goes offline, the Monitor is what rings. Show this code only to the people who should watch.'));
    S.link = link; S.step = 'code';
    button(acts, 'go', 'Go live', () => { S.step = 'live'; root.location.assign(link); root.location.reload(); });
  }
  // keepStorage(): ask the browser not to clear this device's storage (the care pass, the audit log, the Doorbell record);
  // the answer is kept in S.persisted (true / false / null when the browser has no such call)
  async function keepStorage() {
    try { const N = root.navigator; S.persisted = N && N.storage && N.storage.persist ? (await N.storage.persist()) === true : null; } catch (e) { S.persisted = null; }
  }
  // ---- everyone else: notifications (the Doorbell) and adding cameras ----------------------------------------------------
  function watcherSteps(staff) {
    S.kind = staff ? 'staff' : 'family';
    const b = frame('Set up this device');
    const ol = el('ol'); b.appendChild(ol);
    const li1 = el('li', {}, 'Allow notifications, so the Doorbell can ring this device. ');
    const said = el('p', { class: 'cs-note', 'data-setup': 'ring-status', role: 'status' });
    // The one switch (Ring me on this device): the notification ask, the push subscription and the Doorbell record. A
    // permission alone left the Doorbell off, so a camera's alarm rang nobody here. Done only when it rings with GifOS closed.
    const nb = button(li1, 'notify', 'Allow notifications', async () => {
      const H = GifOS.ringHere;
      let w = '';
      try { if (H) w = await H.set(true); else if (GifOS.bell) await GifOS.bell.enable(); } catch (e) { w = String((e && e.message) || e); }
      const st = H ? H.status() : { mode: GifOS.bell && GifOS.bell.on() ? 'push' : 'off', text: '', more: '' };
      await keepStorage();   // after the notification answer: browsers weigh it when they grant
      li1.className = st.mode === 'push' ? 'done' : '';
      said.textContent = [w, st.text, st.more].filter(Boolean).join(' ');
    });
    li1.appendChild(said);
    // The Doorbell comes with a published page's last scripts (GifOS.after): asked for now, and the button waits for it. A tap
    // before it did nothing and said nothing; and the browser's own question may only be asked inside the tap, never after a wait.
    const late = !GifOS.ringHere && GifOS.after ? GifOS.after(null, 'doorbell', true) : null;
    if (late) { const here = () => { nb.disabled = false; }; nb.disabled = true; late.then(here, here); }
    ol.appendChild(li1);
    if (staff) ol.appendChild(el('li', {}, 'Set how you unlock this device: it locks itself when you step away.'));
    const li3 = el('li', {}, 'Add a camera: scan its code, or paste its link here.');
    const inp = el('input', { type: 'url', 'aria-label': 'Camera link', 'data-setup': 'camera-link' }); li3.appendChild(inp);
    button(li3, 'add', 'Add', () => {
      const r = GifOS.link.parseInput(inp.value, root.location.origin);
      if (!r || !r.room) return;
      if (staff && root.location.pathname.indexOf('monitor') >= 0) root.location.assign('monitor.html#add=' + encodeURIComponent(inp.value));
      else { root.location.assign(root.location.pathname + '#' + GifOS.link.hash({ room: r.room, v: r.v || undefined })); root.location.reload(); }
    });
    ol.appendChild(li3);
    button(acts, 'done', 'Done', () => { S.step = 'done'; if (box) { box.remove(); box = null; } });
    S.step = 'watcher';
  }

  async function run(code) {
    S.step = 'installing';
    const o = readCode(code);
    if (!o) { S.step = 'bad'; frame('This setup code cannot be read').appendChild(el('p', {}, 'Ask your organization for a new one.')); return; }
    const R = GifOS.rights;
    try { await R.install({ wallet: o.w, via: 'setup' }); } catch (e) { S.step = 'bad'; frame('This setup code cannot be used').appendChild(el('p', {}, 'Ask your organization for a new one.')); return; }
    const rights = await R.all();
    S.rights = { standingCamera: rights.standingCamera === true, explicitOffStanding: rights.explicitOffStanding === true };
    let staff = null;
    try { staff = R.care && R.care.staff ? await R.care.staff() : null; } catch (e) {}
    S.step = 'installed';
    if (rights.standingCamera === true) await keepStorage();
    if (rights.standingCamera === true) cameraSteps(); else watcherSteps(!!(staff && staff.role !== 'visitor'));
  }
  function start() {
    const m = RE.exec(root.location.hash || '');
    if (!m) return;
    try { root.history.replaceState(null, '', root.location.pathname); } catch (e) {}   // the code leaves the address at once, before the libraries arrive
    const go = () => { if (GifOS.rights && GifOS.rights.install && GifOS.link && GifOS.net) run(m[1]); else root.setTimeout(go, GifOS.timings.AGENT_TICK_MS); };   // the meeting's own scripts are still arriving
    go();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
