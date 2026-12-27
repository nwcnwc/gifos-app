/*
 * ring-standby.js — "Ring me on this device". Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * THE BELLMAN (docs/myroom.md): my personal room is my bell tower, the one place a caller knocks, and nobody meets in it.
 * One tab per browser that is not in a meeting (a Web Lock) stands by there as the bellman: ONE hidden meeting session
 * (js/meet-host.js) in my personal room, as its host, holding every knocker at its waiting room. However many contacts I
 * have, that is one relay connection. A knock with a contact's member key (or a card I issued) rings here: a sheet with
 * Answer and Decline, the ringtone, and a notification when the tab is hidden. Answer (the person's tap, and the only
 * thing that moves this tab) goes to the call's room: our room, a group's room, or a room made for this call. The
 * bellman is never seated in a call and never gets media. A phone stands by only while a GifOS tab is open and visible
 * (it stops when hidden; the Doorbell push rings it then).
 * ONE SETTING (Rooms → Ringing, and the meeting's Settings): Ring me on this device. Behind it, the best ways this device
 * has, picked here and never asked: the Doorbell (js/meet-bell.js) where the browser can show notifications, and on a
 * computer also the bellman while GifOS is open in any tab. My personal room's own page takes the bellman's place while
 * it is open (it rings in the page). A tab in a meeting never stands by.
 * INVITES (docs/myroom.md "One link"), whatever the setting says: while an invite I made is open, the bellman stands in my
 * personal room (any device), so the person who opens it is asked about here ("Andrew wants to be your contact":
 * Accept); and while an invite I opened is pending, a hidden page knocks at its giver's personal room, so we are
 * connected the next time we are both online.
 * The switch is stored as My Room's device-only `stay` flag (its first name, "stay in my personal room", is retired: a
 * device that had it on now simply rings).
 * Layer: Views.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const doc = root.document;
  if (!doc || GifOS.ringHere) return;
  const T = () => GifOS.timings || {};
  const MR = () => GifOS.meetMyRoom;
  const B = () => GifOS.bell;
  const LOCK = 'gifos-ring-standby';
  const STAY = 'gifos_myroom_stay';
  const BELLMAN = 'bellman';   // the summoner's one name in code (Nathan may rename it)
  const esc = (s) => GifOS.std.escapeHtml(s);
  const lsGet = (k) => { try { return root.localStorage.getItem(k); } catch (e) { return null; } };
  const ssSet = (k, v) => { try { root.sessionStorage.setItem(k, v); } catch (e) {} };
  const nav = root.navigator || {};
  const ua = String(nav.userAgent || '');
  const mobile = () => { try { if (GifOS.meetPower) return !!GifOS.meetPower.mobileDevice(nav); } catch (e) {} return /Android|iPhone|iPad|Mobile/.test(ua); };
  const iphone = () => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const installed = () => { try { return !!(nav.standalone || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches)); } catch (e) { return false; } };
  const debugOn = () => { try { return /(?:^|[#&?])debug=(?:on|1|true)/i.test(root.location.hash + root.location.search) || root.sessionStorage.getItem('gifos_debug') === '1'; } catch (e) { return false; } };

  // ---- the setting and this device's real ringing status --------------------------------------------------------------
  const pushOn = () => { try { return !!(B() && B().on()); } catch (e) { return false; } };
  const flag = () => { try { if (MR()) return MR().stayOn(); } catch (e) {} return lsGet(STAY) === 'true'; };
  const setFlag = (v) => { try { if (MR()) { MR().setStay(!!v); return; } } catch (e) {} try { root.localStorage.setItem(STAY, JSON.stringify(!!v)); } catch (e) {} };
  const on = () => flag() || pushOn();
  const pushable = () => { try { return !!(B() && B().pushable()); } catch (e) { return false; } };
  const blocked = () => { try { return root.Notification && root.Notification.permission === 'denied'; } catch (e) { return false; } };
  // 'push' rings even when GifOS is closed, 'open' while GifOS is open in a tab, 'off' not on this device.
  const mode = () => (pushOn() ? 'push' : flag() ? 'open' : 'off');
  // What the status line says, and whether this device could do better (canPush: a tap may turn on ringing when closed).
  function status() {
    const m = mode();
    if (m === 'push') return { mode: m, text: 'Rings even when GifOS is closed.', more: '' };
    if (m === 'off') return { mode: m, text: 'Calls from your contacts don’t ring on this device.', more: '' };
    let more = '';
    // A phone stands by only while GifOS is on its screen.
    if (mobile()) {
      more = iphone() && !installed() ? 'To ring when GifOS is closed, add GifOS to your Home Screen (Share, then Add to Home Screen) and turn this on there.' : !pushable() ? 'This browser can’t ring when GifOS is closed.' : blocked() ? 'To ring when GifOS is closed too, allow notifications for GifOS in this browser’s settings.' : '';
      return { mode: m, text: 'Rings while GifOS is open on your screen.', more, canPush: pushable() && !blocked() && !(iphone() && !installed()) };
    }
    if (iphone() && !installed()) more = 'To ring when GifOS is closed, add GifOS to your Home Screen (Share, then Add to Home Screen) and turn this on there.';
    else if (!pushable()) more = 'This browser can’t ring when GifOS is closed.';
    else if (blocked()) more = 'To ring when GifOS is closed too, allow notifications for GifOS in this browser’s settings.';
    return { mode: m, text: 'Rings while GifOS is open in a tab.', more: more.trim(), canPush: pushable() && !blocked() && !(iphone() && !installed()) };
  }
  // The person's tap. On: the Doorbell where the browser can (its notification prompt is part of this tap), else
  // standing by while open. Off: both off. Resolves to a word to show (or '').
  async function set(v) {
    setFlag(!!v);
    let said = '';
    if (v) {
      if (pushable() && !blocked() && !(iphone() && !installed())) {
        try { await B().enable(); } catch (e) { said = String((e && e.message) || e); }
      }
    } else if (pushOn()) {
      try { await B().disable(); } catch (e) { said = String((e && e.message) || e); }
    }
    sync();
    return said;
  }
  // A device that turned the Doorbell on before this switch existed is on.
  function settle() { if (pushOn() && !flag()) setFlag(true); }

  // ---- where this page is ---------------------------------------------------------------------------------------------
  function here() { try { return GifOS.link ? GifOS.link.read(root.location.pathname, '', root.location.hash) : { room: '' }; } catch (e) { return { room: '' }; } }
  const framed = () => { try { return root.top !== root.self || !!root.__gifosMb; } catch (e) { return true; } };
  const roomUrl = (room, v) => GifOS.link.pageFor(root.location.pathname, 'meet') + '#' + GifOS.link.hash({ room, v });
  const myName = () => lsGet('gifos_name') || '';

  // ---- the bellman's session (and an invite's knock): hidden meeting sessions; a ring in one shows here ------------------
  const doors = new Map();   // room.v -> { el, part, id, rec, mine, knock }
  let ringing = null;        // { door, pid, label, test }
  // An invite I made, not used yet and not run out.
  function invitesOpen(M, m) { try { const now = Date.now(); return !!m && M.issued().some((x) => x.inv && !x.used && +x.exp > now && M.roomKey(x.room, x.v) === M.roomKey(m.room, m.v) && M.revoked().indexOf(x.id) < 0); } catch (e) { return false; } }
  function wanted() {
    const M = MR(); if (!M) return [];
    const out = [];
    const m = M.mine(), stand = mode() !== 'off' && (!mobile() || doc.visibilityState !== 'hidden');   // a phone: only while GifOS is on screen (the Doorbell rings it otherwise)
    if (m && (stand || invitesOpen(M, m))) out.push({ rec: m, mine: true });   // the bellman; whoever opens my invite is asked about here
    for (const c of M.contacts()) if (c.inv && +c.exp > Date.now()) out.push({ rec: { room: c.room, v: c.v }, mine: false, knock: true });   // an invite I opened knocks until we are connected
    return out;
  }
  function openDoors() {
    const M = MR(); if (!M || !GifOS.meetHost) return;
    const want = wanted();
    for (const w of want) {
      const k = M.roomKey(w.rec.room, w.rec.v);
      if (doors.has(k)) continue;
      const d = { el: null, part: null, id: '', rec: w.rec, mine: w.mine, knock: !!w.knock };
      doors.set(k, d);
      const link = root.location.origin + roomUrl(w.rec.room, w.rec.v) + (debugOn() ? '&DEBUG=on' : '');
      GifOS.meetHost.join({ link, name: myName(), bot: false, media: false }).then((r) => { d.id = r.meetingId; if (!doors.has(k)) GifOS.meetHost.leave(d.id).catch(() => {}); }, () => { if (doors.get(k) === d) doors.delete(k); });
      const fr = doc.querySelectorAll('iframe[data-gifos-meet]');
      d.el = fr.length ? fr[fr.length - 1] : null;   // join() appends its frame at once
      if (d.el) { d.el.setAttribute('data-ring-door', k); if (w.mine) d.el.setAttribute('data-' + BELLMAN, '1'); }
      const look = root.setInterval(() => {
        if (doors.get(k) !== d) { root.clearInterval(look); return; }
        let p = null; try { p = d.el && d.el.contentWindow && d.el.contentWindow.GifOS && d.el.contentWindow.GifOS.meetMyRoom && d.el.contentWindow.GifOS.meetMyRoom.live; } catch (e) { p = null; }
        if (!p || p === d.part) return;
        d.part = p;
        p.on((ev) => onDoor(d, ev));
      }, T().MYROOM_TICK_MS);
    }
    for (const [k, d] of Array.from(doors)) if (!want.some((w) => M.roomKey(w.rec.room, w.rec.v) === k)) shut(k, d);   // ringing turned off, an invite used
  }
  function shut(k, d) {
    if (doors.get(k) === d) doors.delete(k);
    if (ringing && ringing.door === d) endRing();
    if (d.id && GifOS.meetHost) GifOS.meetHost.leave(d.id).catch(() => {}); else if (d.el) d.el.remove();
  }
  function closeDoors() { for (const [k, d] of Array.from(doors)) shut(k, d); }
  function onDoor(d, ev) {
    // A call I turned down from its push (below) is turned down here too when its knock arrives.
    if (ev.type === 'ring' && ev.to && turnedDown.has(ev.to) && Date.now() - turnedDown.get(ev.to) < T().MYROOM_RING_MS) { try { d.part.decline(ev.pid); } catch (e) {} return; }
    // The knock that follows a push's ring IS that call: the ring is the knock's from now on, so the caller giving up
    // (missed, stopped), a decline and Answer all go through the door's part like any knock's ring.
    if (ev.type === 'ring' && ringing && ringing.push && !ringing.door && ev.to && ev.to === ringing.to) {
      ringing.door = d; ringing.pid = ev.pid; ringing.push = null;
      if (ringing.timer) { root.clearTimeout(ringing.timer); ringing.timer = 0; }
      return;
    }
    if (ev.type === 'ring') { if (!ringing) startRing({ door: d, pid: ev.pid, label: ev.label, to: ev.to, pair: !!ev.pair, ask: !!ev.ask, for: ev.for || '', others: ev.others || 0 }); return; }
    // Invites: a contact made (no tab moves: the person who opened it was not looking, or I accepted from here), and the
    // warning that someone else opened an invite already used.
    if (ev.type === 'swap-done' && ev.invite) { if (ringing && ringing.door === d) endRing(); notice(ev.name + ' is in your contacts', 'Our private room is in Rooms. It rings either of you.'); return; }
    if (ev.type === 'swap-saved' && ev.invite) { notice('You’re connected with ' + ev.name, 'Our private room is in Rooms. It rings either of you.'); return; }
    if (ev.type === 'inv-again') { notice('Your invite was opened again', 'Someone else (“' + (ev.claimed || 'Someone') + '”) opened your invite' + (ev.label ? ' for ' + ev.label : '') + ' after ' + (ev.name || 'your contact') + ' used it. If ' + (ev.name || 'that') + ' isn’t who you sent it to, remove them in Rooms and send a new invite.'); return; }
    if ((ev.type === 'missed' || ev.type === 'stopped' || ev.type === 'declined') && ringing && ringing.door === d && ringing.pid === ev.pid) { endRing(); return; }
    if (ev.type === 'go') { go(ev.room, ev.v, !!ev.priv, ev.fresh || null); return; }   // Answer: to the call's room
  }
  // Going to a room: the person's tap on Answer. This tab is not in a meeting, so it is the one that goes.
  // fresh: a room made for this call: that page lets in the knocker that shows this ticket (js/meet-myroom.js).
  function go(room, v, priv, fresh) {
    ssSet('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: !priv, at: Date.now() }));
    // ONE NAME: Answer and Accept are this person's tap, and the knock already carries their name: the room asks no
    // "how you'll appear" card again (a device with no name still gets it).
    if (myName()) { ssSet('gifos_appear_ok', '1'); ssSet('gifos_appeared', '1'); }
    if (priv) ssSet('gifos_mr_mic', room + '.' + v);   // a private room opens the mic once everyone there proved a member key
    if (priv && !fresh) ssSet('gifos_mr_answered', room + '.' + v);   // an Answer: that page never rings the caller's Doorbell
    if (fresh && fresh.tk) ssSet('gifos_ring_answer', JSON.stringify({ room, v, tk: fresh.tk, label: fresh.label || '', at: Date.now() }));
    endRing();
    holdLock(false);
    const u = roomUrl(room, v), same = GifOS.link.pageFor(root.location.pathname, 'meet') === root.location.pathname;
    root.location.assign(u);
    if (same) root.location.reload();   // the lobby and the meeting are one page: a new fragment alone loads nothing
  }

  // ---- the ring: a sheet (the shared dialog, js/dialog.js) with Answer and Decline, a quiet ringtone, a notification when this tab is hidden -------------
  let ac = null, toneTimer = 0, note = null;
  function toneOnce() {
    try {
      if (!ac) { const AC = root.AudioContext || root.webkitAudioContext; ac = AC ? new AC() : null; }
      if (!ac) return;
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination);
      const t0 = ac.currentTime;
      g.gain.setValueAtTime(0.12, t0); g.gain.setValueAtTime(0.12, t0 + 1.9); g.gain.linearRampToValueAtTime(0, t0 + 2);
      for (const f of [440, 480]) { const o = ac.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + 2); }
    } catch (e) {}
  }
  const CSS = '#ring-sheet{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45);font:16px system-ui,-apple-system,sans-serif}' +
    '#ring-sheet .ring-box{background:var(--surface,#fff);color:var(--text,#111);border-radius:16px;padding:20px;max-width:360px;width:100%;box-shadow:0 12px 40px rgba(0,0,0,.35)}' +
    '#ring-sheet h2{margin:0 0 8px;font-size:1.25rem}#ring-sheet p{margin:0 0 16px;opacity:.8;font-size:.95rem}' +
    '#ring-sheet .ring-acts{display:flex;gap:12px;justify-content:flex-end}#ring-sheet button{font:inherit;padding:10px 18px;border-radius:999px;border:1px solid rgba(127,127,127,.5);background:transparent;color:inherit;cursor:pointer}' +
    '#ring-sheet button.go{background:#1a7f37;border-color:#1a7f37;color:#fff}' +
    '#ring-sheet[hidden]{display:none}' +   // the sheet sets display:flex, which beats the hidden attribute: without this a hidden sheet kept covering the page (Call again untappable)
    '@media (prefers-color-scheme: dark){#ring-sheet .ring-box{background:var(--surface,#1d1f24);color:var(--text,#eee)}}';
  // A word with one OK (no ring, no tone).
  let later = null;   // a word that came while a ring was up: shown when the ring ends
  function notice(title, text) {
    if (ringing) { later = [title, text]; return; }
    sheet(title, text, 'OK');
    const no = doc.getElementById('ring-no'); if (no) no.hidden = true;
    doc.getElementById('ring-yes').onclick = () => { const el = doc.getElementById('ring-sheet'); if (el) el.hidden = true; };
  }
  function sheet(title, text, yes, noText) {
    let el = doc.getElementById('ring-sheet');
    if (!doc.getElementById('ring-css')) { const s = doc.createElement('style'); s.id = 'ring-css'; s.textContent = CSS; (doc.head || doc.documentElement).appendChild(s); }
    if (!el) { el = doc.createElement('div'); el.id = 'ring-sheet'; el.className = 'dlg-backdrop'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ring-t'); doc.body.appendChild(el); }
    el.innerHTML = '<div class="ring-box dlg-box"><h2 id="ring-t">' + esc(title) + '</h2><p id="ring-n">' + esc(text) + '</p><div class="ring-acts"><button type="button" id="ring-no">' + esc(noText || 'Decline') + '</button><button type="button" class="go" id="ring-yes">' + esc(yes) + '</button></div></div>';
    el.hidden = false;
    doc.getElementById('ring-no').onclick = decline;
    doc.getElementById('ring-yes').onclick = answer;
  }
  function startRing(r) {
    ringing = r; r.at = Date.now();
    const title = r.test ? 'Test ring' : r.ask ? (r.label || 'Someone') + ' wants to be your contact' : r.label + ' is calling';
    const text = r.test ? 'This is how a call rings on this device.' : r.ask ? (r.for && r.for !== r.label ? 'From your invite for ' + r.for + '. ' : '') + (r.others ? (r.others + 1) + ' people opened this invite: accept only the one you sent it to. ' : '') + 'Accept makes our private room: only the two of you can use it, and it rings either of you.'
      : r.to && !r.pair ? 'Answer takes you to ' + (/^p-/.test(r.to) ? 'your group room' : (GifOS.link ? GifOS.link.nameOfKey(r.to) : r.to)) + '. Your mic turns on there; your camera stays off.'
      : r.pair ? 'Answer takes you to our private room. Your mic turns on there; your camera stays off.'
      : 'They have your card. Answer opens a room for this call, where they join you. Your mic turns on there; your camera stays off.';
    if (r.ask) sheet(title, text, 'Accept', 'Not now'); else sheet(title, text, r.test ? 'OK' : 'Answer');
    toneOnce(); toneTimer = root.setInterval(toneOnce, 6 * T().MYROOM_TICK_MS);   // 2 s on, 4 s off
    // The caller pressed the Doorbell too (every device of mine rings at once). While this sheet is on screen it is this
    // device's ring: the push's notification for the same room goes as it lands, and it is no missed call. A hidden tab
    // keeps the notification (it is what the person sees) and shows none of its own.
    if (!r.test && !r.ask && r.to && pushOn()) { const here = () => { try { if (!doc.hidden) B().rangHere(r.to).catch(() => {}); } catch (e) {} }; here(); r.here = root.setInterval(here, T().MYROOM_TICK_MS); }
    // A hidden tab shows a notification of its own, unless the Doorbell is on here: its push shows the call already.
    try { if (doc.hidden && !(pushOn() && !r.ask && !r.test) && root.Notification && root.Notification.permission === 'granted') { note = new root.Notification(title, { body: text, tag: 'gifos-ring' }); note.onclick = () => { try { root.focus(); } catch (e) {} }; } } catch (e) { note = null; }
    if (r.test) r.timer = root.setTimeout(endRing, T().MYROOM_RING_MS / 6);
  }
  function endRing() {
    if (ringing && ringing.timer) root.clearTimeout(ringing.timer);
    if (ringing && ringing.here) root.clearInterval(ringing.here);
    ringing = null;
    if (toneTimer) { root.clearInterval(toneTimer); toneTimer = 0; }
    try { if (note) note.close(); } catch (e) {}
    note = null;
    const el = doc.getElementById('ring-sheet'); if (el) el.hidden = true;
    if (later) { const n = later; later = null; notice(n[0], n[1]); }
  }
  // A RING FROM THE DOORBELL'S PUSH (sw.js tells the pages on screen): a contact of mine calls in our private room. A page
  // that stands by rings it at once; Answer goes to that room (as a tap on the notification does), Decline turns down
  // the knock that follows.
  const turnedDown = new Map();   // room.v -> when I declined a call to it from its push
  function pushRing(d) {
    if (role !== 'host' || !standing || ringing || !d || typeof d.r !== 'string' || !(Math.abs(Date.now() - (+d.at || 0)) <= T().MYROOM_RING_MS)) return;
    const k = GifOS.link && GifOS.link.splitKey(d.r), M = MR();
    if (!k || !k.room || !k.v || !M || !M.privFor(k.room, k.v)) return;   // only our own private rooms ring this way
    startRing({ push: { room: k.room, v: k.v }, label: String(d.label || 'Someone').slice(0, 44), to: d.r, pair: true });
    // A push ring whose knock never comes here ends when the call's own ring time is up (the push's time, not mine).
    if (ringing && ringing.push) ringing.timer = root.setTimeout(endRing, Math.max(0, (+d.at || 0) + T().MYROOM_RING_MS - Date.now()));
  }
  function answer() {
    const r = ringing; if (!r) return;
    if (r.push) { const p = r.push; try { B().rangHere(r.to).catch(() => {}); } catch (e) {} go(p.room, p.v, true, null); return; }
    if (r.test || !r.door || !r.door.part) { endRing(); return; }
    // The bellman's part answers and says where to go ('go', above); an invite's Accept runs the swap from there.
    if (r.ask) endRing();
    r.door.part.answer(r.pid);
  }
  function decline() {
    const r = ringing; if (!r) return;
    if (r.push) { turnedDown.set(r.to, Date.now()); for (const d of doors.values()) { try { const rs = d.part && d.part.state().rings || []; for (const x of rs) if (x.to === r.to) d.part.decline(x.pid); } catch (e) {} } }
    if (!r.test && r.door && r.door.part) { try { r.door.part.decline(r.pid); } catch (e) {} }
    endRing();
  }
  // Test ring: what a call looks and sounds like here. With the Doorbell on, the Doorbell's own test push is the test.
  async function test() {
    if (pushOn()) { const j = await B().test(); return j && j.sent ? 'Test ring sent.' : 'A test ring was sent a moment ago.'; }
    if (!ringing) startRing({ test: true, label: '' });
    return '';
  }

  // ---- one tab stands by -----------------------------------------------------------------------------------------------
  let lockAsk = null, lockFree = null, standing = false;
  function holdLock(want, steal) {
    if (want) {
      if (lockAsk) return;
      if (!(nav.locks && nav.locks.request)) { lockAsk = {}; standing = true; openDoors(); return; }   // no Web Locks: each tab stands by
      // steal: this tab is where the person is (it just hung up): it takes the line over from a tab behind it.
      const ask = lockAsk = steal ? {} : new AbortController();
      nav.locks.request(LOCK, steal ? { steal: true } : { signal: ask.signal }, () => new Promise((free) => { if (lockAsk !== ask) { free(); return; } lockFree = free; standing = true; openDoors(); }))
        .catch(() => {})
        .then(() => { if (lockAsk !== ask) return; lockAsk = null; lockFree = null; standing = false; closeDoors(); root.setTimeout(sync, T().MYROOM_TICK_MS); });   // taken over (my personal room's page): wait in line again
      return;
    }
    const a = lockAsk; lockAsk = null; standing = false;
    if (lockFree) { const f = lockFree; lockFree = null; f(); }
    else if (a && a.abort) { try { a.abort(); } catch (e) {} }
    closeDoors();
  }
  // A MEETING LEFT ("Call ended"): this page is in no meeting any more, so it stands by like any GifOS page that is not in
  // one, and takes the line from a tab behind it, so a call back rings where the person is looking.
  function standHere() {
    if (role !== 'meeting' || framed()) return;
    role = 'host';
    if (!MR()) return;
    follow();
    settle();
    if (MR() && GifOS.meetHost && wanted().length) holdLock(true, true);
    sync();
  }
  // My personal room's page listens itself: it takes the line over while it is open.
  function takeOver() { try { if (nav.locks && nav.locks.request) nav.locks.request(LOCK, { steal: true }, () => new Promise(() => {})).catch(() => {}); } catch (e) {} }
  let role = '', lastSaid = '';
  function sync() {
    if (role !== 'host') return;
    syncNow();
  }
  function syncNow() {
    if (role !== 'host') return;
    settle();
    const M = MR();
    const want = !!M && !!GifOS.meetHost && wanted().length > 0;
    if (want && standing) openDoors();
    holdLock(want);
    const said = JSON.stringify(status());   // the status line follows (a handle that went over, a door that closed)
    if (said !== lastSaid) { lastSaid = said; try { if (GifOS.bellView) GifOS.bellView.paint(); } catch (e) {} }
  }
  function start() {
    if (framed()) return;
    const at = here();
    if (at.room) {   // a meeting: it never stands by; my personal room's page takes the doors over
      role = 'meeting';
      const M = MR();
      if (M && M.isMine(at.room, at.v)) takeOver();
      return;
    }
    role = 'host';
    if (!MR() && flag()) { deps().then(() => { follow(); sync(); }, () => {}); return; }   // the Home Screen loads My Room's parts only for a device that rings
    if (!MR()) {   // turned on in another tab later: this one joins then
      const late = (e) => { if (e.key === STAY && flag()) { root.removeEventListener('storage', late); deps().then(() => { follow(); sync(); }, () => {}); } };
      root.addEventListener('storage', late);
      return;
    }
    follow();
    sync();
  }
  function follow() {
    try { if (nav.serviceWorker) nav.serviceWorker.addEventListener('message', (e) => { const d = e.data; if (d && d.gifos === 'bell-ring') pushRing(d); }); } catch (e) {}
    root.setInterval(sync, T().MYROOM_RING_MS);   // an invite used or run out, a setting changed elsewhere
    root.addEventListener('storage', (e) => {
      if (!e.key || e.key.indexOf('gifos_') === 0) sync();
    });
    root.addEventListener('pagehide', () => holdLock(false));
    doc.addEventListener('visibilitychange', () => { if (mobile()) sync(); });   // a phone's bellman stands while GifOS is on screen
  }
  // The parts a standing-by tab needs, beside this file (a page that has them loaded already skips this).
  const DEPS = ['timings', 'gifos-ed', 'gifos-net', 'core/link', 'meet-power', 'meet-myroom', 'meet-bell', 'meet-host'];
  const HAVE = { 'timings': () => GifOS.timings, 'core/link': () => GifOS.link, 'meet-power': () => GifOS.meetPower, 'meet-host': () => GifOS.meetHost, 'meet-bell': () => GifOS.bell };
  function deps() {
    const me = doc.querySelector('script[src*="ring-standby.js"]'), base = me ? me.src.replace(/ring-standby\.js.*$/, '') : 'js/';
    return DEPS.reduce((p, n) => p.then(() => (HAVE[n] && HAVE[n]() ? null : new Promise((ok, no) => {
      if (doc.querySelector('script[src$="/' + n + '.js"]') && !(n in HAVE)) return ok();
      const s = doc.createElement('script'); s.src = base + n + '.js'; s.onload = ok; s.onerror = no; (doc.head || doc.body).appendChild(s);
    }))), Promise.resolve());
  }
  GifOS.ringHere = { on, mode, status, set, test, settle, takeOver, sync, standHere, BELLMAN };
  try { if (debugOn()) root.__ringState = () => ({ role, mode: mode(), standing, [BELLMAN]: Array.from(doors.values()).filter((d) => d.mine).length, doors: Array.from(doors, ([k, d]) => ({ room: k, mine: d.mine, knock: !!d.knock, part: d.part ? d.part.state() : null })), ringing: ringing ? { label: ringing.label, test: !!ringing.test, ask: !!ringing.ask, push: !!ringing.push, at: ringing.at || 0 } : null, sheetTitle: (doc.getElementById('ring-t') || {}).textContent || '', sheet: !!(doc.getElementById('ring-sheet') && !doc.getElementById('ring-sheet').hidden) }); } catch (e) {}
  const boot = () => { try { start(); } catch (e) { try { console.error('ring standby: ' + String(e && e.stack || e)); } catch (x) {} } };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : globalThis);
