/*
 * calendar-remind.js — a meeting reminder while Calendar is closed. Copyright (c) 2026 Crowd Concepts, Inc.
 * All rights reserved.
 *
 * Calendar leaves its alarms on this device (gifos_calendar_alarms). This page looks every few seconds, and when
 * the tab becomes visible, and shows the first one that is due: the same sheet the page uses for a dialog, the
 * incoming-call ring three times, and a system notification when the tab is hidden and the person has already
 * allowed notifications. It never asks for that permission. One tab of this browser shows it (a Web Lock). The
 * Doorbell and a tab that is fully closed are not this page's job.
 *
 * Clock's alarms ring here too, while Clock is closed. They are a list of their own (gifos_clock_alarms), so neither app
 * can take the other's away. While Clock is open its page holds a Web Lock (CLOCK_OPEN) and rings by itself. What rang
 * here is kept (gifos_clock_rang) until Clock opens and asks, so it can tell an alarm that rang from one that was missed.
 * Layer: Views.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.calendarRemind) return;
  const T = () => GifOS.timings || {};
  const ALARMS = 'gifos_calendar_alarms';
  const SHOWN = 'gifos_calendar_shown';
  const CLAIM = 'gifos_calendar_claim';   // this browser's claim for one reminder; not a setting that follows a person

  const CLOCK = 'gifos_clock_alarms', RANG = 'gifos_clock_rang', CLOCK_OPEN = 'gifos-clock-open';
  const CLOCK_MAX = 200, RINGS = 40;   // rows Clock may leave; how often an alarm rings by itself, every three seconds: two minutes

  function edgeBuild() {
    if (root.GIFOS_VERSION === 'edge') return true;
    if (root.GIFOS_VERSION) return false;
    try {
      const src = String((root.document && root.document.baseURI) || (root.location && root.location.href) || '');
      if (/\/versions\/\d+\.\d+/.test(src)) return false;
    } catch (e) {}
    return true;
  }
  function read(k) { try { const v = JSON.parse(root.localStorage.getItem(k || ALARMS) || 'null'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function write(rows, k) { try { root.localStorage.setItem(k || ALARMS, JSON.stringify(rows)); } catch (e) {} }
  const keyOf = (a) => (a.clock ? 'clock:' : '') + String(a.uid || '') + ':' + a.atMs;

  // ---- Clock's list
  // The seeded default Clock only, by the same mark as the seeded Calendar. A store app that copies the manifest gets nothing.
  function seededClock(file, manifest) {
    const caps = manifest && manifest.capabilities;
    return !!(file && file.isApp && file.isDefault && file.appId === 'clock' && caps && caps.alarms);
  }
  // rows [{ id, atMs, title }]. Answers whether this page rings them.
  function setClock(list) {
    if (!edgeBuild()) return { ok: false };
    const out = [];
    for (const a of (Array.isArray(list) ? list : []).slice(0, CLOCK_MAX)) {
      if (!a || typeof a.atMs !== 'number' || !isFinite(a.atMs)) continue;
      out.push({ clock: true, uid: String(a.id || '').slice(0, 80), atMs: a.atMs, startMs: a.atMs, first: a.atMs, title: String(a.title || '').slice(0, 200) });
    }
    write(out, CLOCK); write([], RANG);
    return { ok: true };
  }
  function clockRang() { return read(RANG); }
  function noteRang(a, next) { write(read(RANG).filter((r) => r.id !== a.uid || r.atMs !== a.first).concat([{ id: a.uid, atMs: a.first, next: next || 0 }]).slice(-CLOCK_MAX), RANG); }
  // Clock's page is open: it rings by itself. The lock goes with the page, however it ends. Answers what lets it go.
  function clockOpen() {
    const locks = root.navigator && root.navigator.locks; let drop = () => {};
    if (!locks || typeof locks.request !== 'function') return drop;
    const held = new Promise((r) => { drop = r; });
    try { locks.request(CLOCK_OPEN, { mode: 'shared' }, () => held).catch(() => {}); } catch (e) {}
    return drop;
  }
  // Rings here only while Clock is closed, and only while it is still on this computer.
  async function clockIsMine() {
    try { const q = await root.navigator.locks.query(); if ((q.held || []).some((l) => l.name === CLOCK_OPEN)) return false; } catch (e) {}
    try { const f = await GifOS.store.allFileMeta(); if (!f.some((x) => x && x.isApp && x.isDefault && x.appId === 'clock')) { write([], CLOCK); return false; } } catch (e) {}
    return true;
  }
  function shownSet() { try { const v = JSON.parse(root.sessionStorage.getItem(SHOWN) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); } }
  function mark(k) { const s = shownSet(); s.add(k); try { root.sessionStorage.setItem(SHOWN, JSON.stringify(Array.from(s).slice(-200))); } catch (e) {} }
  const esc = (s) => GifOS.std.escapeHtml(s);

  // The incoming-call ring: two tones, two seconds (js/core/view/myroom.js ringOnce). Used when that view is not on this page.
  let ac = null;
  function tone() {
    if (!ac) { try { const AC = root.AudioContext || root.webkitAudioContext; ac = AC ? new AC() : null; } catch (e) { ac = null; } }
    if (!ac) return;
    try {
      const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination);
      const t0 = ac.currentTime;
      g.gain.setValueAtTime(0.12, t0); g.gain.setValueAtTime(0.12, t0 + 1.9); g.gain.linearRampToValueAtTime(0, t0 + 2);
      for (const f of [440, 480]) { const o = ac.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + 2); }
    } catch (e) {}
  }
  // An alarm goes on until somebody answers it, two minutes at most.
  function ringOn(bg) {
    let left = RINGS;
    const step = () => { if (sheet !== bg || left-- <= 0) return; try { if (ac && ac.state !== 'running') ac.resume().catch(() => {}); } catch (e) {} tone(); root.setTimeout(step, (T().MYROOM_TICK_MS || 0) * 3); };
    step();
  }
  function timeText(ms) { try { return GifOS.i18n.fmt.time(new root.Date(ms), { hour: 'numeric', minute: '2-digit' }); } catch (e) { return new root.Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } }
  function chime() {
    if (GifOS.myRoomRing && GifOS.myRoomRing.brief) { GifOS.myRoomRing.brief(3); return; }
    let left = 3;
    const step = () => { tone(); if (--left > 0) root.setTimeout(step, (T().MYROOM_TICK_MS || 0) * 2); };
    step();
  }

  function go(link) {
    const L = GifOS.link; if (!L) return;
    const p = L.parseInput(String(link || ''), root.location && root.location.origin);
    if (!p || !p.room) return;
    const page = L.pageFor((root.location && root.location.pathname) || '/', 'meet');
    root.location.assign(page + '#' + L.hash({ room: p.room, v: p.v || '' }));
  }

  let sheet = null;
  function closeSheet() { if (sheet && sheet.remove) sheet.remove(); sheet = null; }
  // The sheet's words come from the runtime catalog (loaded when the sheet first rings); English until it is in.
  function tx(k, en) { try { const I = GifOS.i18n; if (I && I.has && I.has('runtime.calRemind.' + k)) return I.t('runtime.calRemind.' + k); } catch (e) {} return en; }
  function draw(a, again) {
    try { if (GifOS.i18n && GifOS.i18n.load && !draw.loaded) { draw.loaded = true; GifOS.i18n.load('runtime').then(() => { if (sheet && sheet.__a === a) draw(a, true); }); } } catch (e) {}
    const doc = root.document; if (!doc || !doc.body) return;
    closeSheet();
    const soon = root.Date.now() < a.startMs;
    const name = a.title || (a.clock ? tx('alarm', 'Alarm') : tx('meeting', 'Meeting'));
    const line = a.clock ? esc(timeText(a.first)) : soon ? tx('soon', 'starts in 5 min') : tx('now', 'starts now');
    const bg = doc.createElement('div');
    bg.className = 'modal-bg'; bg.id = 'cal-remind'; bg.style.zIndex = '2147483000';   // above every card of the Home Screen
    const join = a.link ? '<button type="button" data-cal-join>' + esc(tx('join', 'Join')) + '</button>' : '';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3>' + esc(name) + '</h3><p>' + line + '</p><div class="dlg-actions">' + join + '<button type="button" data-cal-snooze>' + esc(tx('snooze', 'Snooze 5 min')) + '</button><button type="button" data-cal-dismiss>' + esc(tx('dismiss', 'Dismiss')) + '</button></div></div>';
    doc.body.appendChild(bg);
    { const m = bg.querySelector('.modal'); if (m) { m.style.maxWidth = 'calc(100vw - 16px)'; m.style.boxSizing = 'border-box'; const a = m.querySelector('.dlg-actions'); if (a) { a.style.display = 'flex'; a.style.flexWrap = 'wrap'; a.style.gap = '8px'; a.style.justifyContent = 'center'; } } }
    sheet = bg; bg.__a = a;
    const j = bg.querySelector('[data-cal-join]');
    if (j) j.onclick = () => { closeSheet(); go(a.link); };
    bg.querySelector('[data-cal-snooze]').onclick = () => {
      const rows = read(a.clock && CLOCK);
      const hit = rows.find((r) => keyOf(r) === keyOf(a));
      if (hit) hit.atMs = root.Date.now() + (T().CAL_SNOOZE_MS || 0);
      if (hit && a.clock) { hit.startMs = hit.atMs; noteRang(a, hit.atMs); }
      write(rows, a.clock && CLOCK);
      closeSheet();
    };
    bg.querySelector('[data-cal-dismiss]').onclick = () => {
      mark(keyOf(a));
      write(read(a.clock && CLOCK).filter((r) => keyOf(r) !== keyOf(a)), a.clock && CLOCK);
      closeSheet();
    };
    if (!again) { if (a.clock) { noteRang(a, 0); ringOn(bg); } else chime(); }
    try {
      if (!again && doc.hidden && root.Notification && root.Notification.permission === 'granted') new root.Notification(name, { body: line });
    } catch (e) {}
  }

  function due(now) {
    const late = (T().CAL_LATE_MS || 0);
    const seen = shownSet();
    const rows = read().concat(read(CLOCK)).filter((a) => a && typeof a.atMs === 'number' && typeof a.startMs === 'number' && a.atMs <= now && now < a.startMs + late && !seen.has(keyOf(a)));
    rows.sort((a, b) => a.atMs - b.atMs);
    return rows[0] || null;
  }
  async function claim(key) {
    const take = () => {
      let cur = null;
      try { cur = JSON.parse(root.localStorage.getItem(CLAIM) || 'null'); } catch (e) {}
      if (cur && cur.key === key && root.Date.now() - cur.at < (T().CAL_LATE_MS || 0)) return false;
      try { root.localStorage.setItem(CLAIM, JSON.stringify({ key, at: root.Date.now() })); } catch (e) {}
      return true;
    };
    const locks = root.navigator && root.navigator.locks;
    if (!locks || typeof locks.request !== 'function') return take();
    let won = false;
    try {
      await locks.request('gifos-calendar-remind', { ifAvailable: true }, (lock) => { if (lock) won = take(); });
    } catch (e) { return take(); }
    return won;
  }
  let showing = false;
  // An alarm that comes before the next look gets a look of its own, so it rings on the minute.
  let aimed = 0;
  function aim(now) {
    let best = 0; for (const r of read(CLOCK)) if (r && r.atMs > now && (!best || r.atMs < best)) best = r.atMs;
    if (!best || best === aimed || best - now > (T().CAL_REMIND_MS || 0)) return;
    aimed = best; root.setTimeout(() => { check(); }, best - now + 5);
  }
  async function check() {
    if (showing || sheet) return;
    const now = root.Date.now(); aim(now);
    const a = due(now); if (!a) return;
    const k = keyOf(a);
    showing = true;
    const won = (!a.clock || await clockIsMine()) && await claim(k);
    showing = false;
    if (!won || sheet || shownSet().has(k)) return;
    mark(k);
    draw(a);
  }

  let started = false;
  function start() {
    if (started || !edgeBuild()) return;
    started = true;
    const ms = (T().CAL_REMIND_MS || 0);
    if (ms && root.setInterval) { const t = root.setInterval(check, ms); if (t && t.unref) t.unref(); }
    if (root.document) root.document.addEventListener('visibilitychange', () => { check(); });
    check();
  }

  GifOS.calendarRemind = { start, tone, seededClock, setClock, clockRang, clockOpen };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.calendarRemind;
  if (root.document) {
    const boot = () => { try { start(); } catch (e) {} };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
