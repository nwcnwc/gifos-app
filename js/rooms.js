/*
 * rooms.js — the Rooms app (rooms.html, Rooms.gif on the Home Screen). Copyright (c) 2026 Crowd Concepts, Inc.
 * All rights reserved.
 *
 * ONE CONCEPT: a room is a place, and a contact is a room we share. One scrolling screen of rooms; every row ends in
 * one launch into the meeting page, built by launch() through the one link grammar (js/core/link.js). This page decides
 * no rule: the lists, cards and keys are My Room's (js/meet-myroom.js, GifOS.meetMyRoom, device storage only), the
 * Doorbell is js/meet-bell.js (painted by js/core/view/bell.js), and ringing, answering and the private rooms' doors
 * happen in the meeting page.
 *
 *   My personal room   make (or use a hosted room I hold), Open (standby: mic and camera off), Invite someone (a link
 *                      + QR: they open it and we are connected, docs/myroom.md "One link"), Copy link
 *   Missed             calls missed while standing by, and rings the Doorbell showed that nobody answered
 *   Our private rooms  a contact IS our private room, made at the card swap (only the two of us, it rings either of us):
 *                      Call (I go to our private room; its door rings their devices), their personal room if they
 *                      shared it, Remove (cutPrivate: its key, my member key, the record, the cards between us and the
 *                      Doorbell handle go). Cards to someone's room without a private room (a card link) are listed too.
 *   Hosted rooms       other rooms whose host key this device holds: Open, Copy link, room password set or not (the host
 *                      password is never stored: the note says so)
 *   Ringing            one setting, Ring me on this device, with this device's real status (js/ring-standby.js picks
 *                      the way: the Doorbell, or standing by while GifOS is open), Test ring, and with the Doorbell
 *                      Pause and Your devices
 *   Invites and cards I gave   Cancel; Delete my personal room (typed name)
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const doc = root.document;
  const $ = (id) => doc.getElementById(id);
  const MR = () => GifOS.meetMyRoom;
  const L = () => GifOS.link;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mobile = () => { try { return !!(GifOS.meetPower && GifOS.meetPower.mobileDevice(root.navigator)); } catch (e) { return false; } };
  const lsGet = (k) => { try { return root.localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { root.localStorage.setItem(k, v); } catch (e) {} };
  const ssSet = (k, v) => { try { root.sessionStorage.setItem(k, v); } catch (e) {} };
  const timeOf = (at) => {
    try {
      const d = new Date(at), today = new Date().toDateString() === d.toDateString();
      return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch (e) { return ''; }
  };

  // ---- launching: the one way into a room ---------------------------------------------------------------------------
  // Beside this page, in its own form: /rooms -> /meet, rooms.html -> meet.html (a snapshot's folder stays the same).
  const meetPath = () => { const p = root.location.pathname; return p.replace(/[^\/]*$/, '') + 'meet' + (/\.html$/.test(p) ? '.html' : ''); };
  const shareLink = (room, v) => root.location.origin + '/meet#' + L().hash({ room, v });
  // Schedule is the edge build's Calendar. A release snapshot does not show it.
  const canSchedule = () => !!(GifOS.calendarBridge && GifOS.calendarBridge.scheduleShown && GifOS.calendarBridge.scheduleShown());
  function schedule(room, v, title) {
    const B = GifOS.calendarBridge; if (!B) return;
    B.setDraft({ title: title || room, link: shareLink(room, v), room, v, mode: v ? 'hosted' : 'open' });
    B.openCalendar();
  }
  // launch(room, v, how): how.priv = a private room (mic stays off until everyone there proved they belong; the meeting
  // page opens it), how.invite = the ring to leave for the meeting page (an old card contact's call naming a pair room).
  function launch(room, v, how) {
    how = how || {};
    if (how.invite) lsSet('gifos_mr_invite.' + MR().roomKey(room, v), JSON.stringify(Object.assign({}, how.invite, { at: Date.now() })));
    if (how.priv) { ssSet('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: false, at: Date.now() })); ssSet('gifos_mr_mic', room + '.' + v); }
    root.location.assign(meetPath() + '#' + L().hash({ room, v }));
  }
  async function copy(text, btn) {
    try { await root.navigator.clipboard.writeText(text); if (btn) btn.textContent = 'Copied'; }   // it reads Copied until the list is painted again
    catch (e) { root.prompt('Copy this link', text); }
  }

  // ---- what this device holds ---------------------------------------------------------------------------------------
  // read through the one model the Meeting lobby and the Home views share (js/rooms-model.js)
  const model = () => GifOS.roomsModel.read();
  const initials = (n) => (String(n || '?').replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2) || '?').toUpperCase();
  // A ring's label carries the caller-ID mark ("Bob ✓", "Bob (card)"); the person is the name before it.
  const bareName = (label) => String(label || '').replace(/\s*(✓|\(card\))\s*$/, '');
  const hue = (n) => { let h = 0; for (const ch of String(n || '')) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const avatar = (n) => '<span class="av" aria-hidden="true" style="--h:' + hue(n) + '">' + esc(initials(n)) + '</span>';
  const pk = (x) => x.room + '.' + x.v;
  // Who a missed call was from, to call back: the private room it rang in, else the person by name.
  function missedWho(m, x) {
    const M = MR(), k = M.roomKey(x.room, x.v), n = bareName(x.label);
    const pr = M.privFor(x.room, x.v);   // it rang in one of our private rooms (a door or the Doorbell)
    if (pr) return 'p:' + pk(pr);
    const o = m.ours.find((y) => y.p.name === n);
    if (o) return 'p:' + pk(o.p);
    const c = m.cards.find((y) => y.c.name === n);
    return c ? 'c:' + pk(c.c) : '';
  }

  // ---- painting -----------------------------------------------------------------------------------------------------
  let bellBox = null;   // the Doorbell's block (js/core/view/bell.js paints it): one element, moved into each new paint
  function paint() {
    if (!MR()) return;
    const M = MR(), m = model();
    let h = '';
    // My personal room
    h += '<section class="card" id="sec-mine" aria-labelledby="h-mine"><h2 id="h-mine">My personal room</h2>';
    if (m.mine) {
      const pw = !!lsGet('gifos_vpw_' + pk(m.mine));
      h += '<div class="room-line"><span class="room-name" id="mine-name">' + esc(m.mine.room) + '</span><span class="quiet">' + (pw ? 'Password set' : 'Your address') + '</span></div>' +
        '<p class="quiet">Your bell: contacts and people with your invite knock here, and it rings this device. You answer in a room for that call, never in here.</p>' +
        '<div class="acts"><button type="button" class="go" id="mine-card">Invite someone</button>' +
        '<button type="button" id="mine-copy">Copy link</button>' +
        (canSchedule() ? '<button type="button" id="mine-sched">Schedule</button>' : '') + '</div>';
    } else {
      const own = M.hosted().filter((x) => !M.privFor(x.room, x.v));
      h += '<p class="quiet">Your personal room is your address, if you choose to share it. Contacts call you in your private rooms with them.</p>' +
        '<div class="acts"><button type="button" class="go" id="mine-make">Make my personal room</button>' +
        (own.length ? '<button type="button" id="mine-adopt">Use a room I already host</button>' : '') + '</div>';
    }
    h += '</section>';

    // Missed
    if (m.missed.length) {
      h += '<section class="card" id="sec-missed" aria-labelledby="h-missed"><div class="sec-h"><h2 id="h-missed">Missed</h2><button type="button" class="text" id="missed-clear">Clear all</button></div><ul class="rows">';
      for (const x of m.missed.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 20)) {   // newest first
        const who = missedWho(m, x);
        h += '<li class="row missed">' + avatar(bareName(x.label)) + '<div class="main"><b>' + esc(x.label) + '</b><span class="quiet">' + esc(timeOf(x.at)) + '</span></div>' +
          (who ? '<button type="button" data-back="' + esc(who) + '">Call back</button>' : '') + '</li>';
      }
      h += '</ul></section>';
    }

    // Our private rooms: the contacts
    h += '<section class="card" id="sec-people" aria-labelledby="h-people"><div class="sec-h"><h2 id="h-people">Our private rooms</h2><button type="button" class="text" id="people-add">Invite someone</button></div>';
    if (!m.ours.length && !m.cards.length && !m.loose.length) {
      h += '<p class="quiet" id="people-empty">No contacts yet. Invite someone: they open your link and you’re connected, with a private room that only the two of you can use and that rings either of you.</p>';
    } else {
      h += '<ul class="rows" id="people-list">';
      for (const x of m.ours) {
        const k = pk(x.p), n = x.p.name || 'Contact';
        h += '<li class="row person ours" data-pk="' + esc(k) + '">' + avatar(n) +
          '<button type="button" class="main as-text" data-more="p:' + esc(k) + '"><b>' + esc(n) + ' <span class="ok" title="Confirmed contact">✓</span></b><span class="quiet">Our private room' + (x.card ? ' · personal room shared' : '') + '</span></button>' +
          '<button type="button" class="go" data-call="p:' + esc(k) + '">Call</button></li>';
      }
      for (const x of m.cards.filter((y) => y.c.inv)) {   // an invite I opened: connected the next time we are both online
        const k = pk(x.c);
        h += '<li class="row person pending" data-k="' + esc(k) + '">' + avatar(x.c.name) +
          '<div class="main"><b>' + esc(x.c.name) + '</b><span class="quiet">You’ll be connected the next time they’re online</span></div>' +
          '<button type="button" class="go" data-call="c:' + esc(k) + '">Connect</button></li>';
      }
      for (const x of m.cards.filter((y) => !y.c.inv)) {
        const k = pk(x.c);
        h += '<li class="row person card-only" data-k="' + esc(k) + '">' + avatar(x.c.name) +
          '<button type="button" class="main as-text" data-more="c:' + esc(k) + '"><b>' + esc(x.c.name) + (x.c.bound ? ' <span class="ok" title="Confirmed contact">✓</span>' : ' <span class="quiet">(card)</span>') + '</b><span class="quiet">' + (x.pair ? 'Our private room' : 'A card to their room') + '</span></button>' +
          '<button type="button" class="go" data-call="c:' + esc(k) + '">Call</button></li>';
      }
      for (const p of m.loose) {
        const k = pk(p), n = p.name || (p.pubs.length > 1 ? 'Private room, ' + (p.pubs.length + 1) + ' people' : 'Our private room');
        h += '<li class="row group" data-gk="' + esc(k) + '">' + avatar(n) +
          '<button type="button" class="main as-text" data-gmore="' + esc(k) + '"><b>' + esc(n) + '</b><span class="quiet">' + (p.pubs.length > 1 ? 'Private room, ' + (p.pubs.length + 1) + ' people' : 'Our private room') + '</span></button>' +
          '<button type="button" class="go" data-gopen="' + esc(k) + '">Open</button></li>';
      }
      h += '</ul>';
    }
    h += '</section>';

    // Hosted rooms I hold
    if (m.hosted.length) {
      h += '<section class="card" id="sec-hosted" aria-labelledby="h-hosted"><h2 id="h-hosted">Hosted rooms on this device</h2>' +
        // The plaintext host password is never stored: say what makes this device host instead.
        '<p class="quiet" id="hosted-note">You\'re the host of these rooms. This device holds their host keys, so it doesn\'t need the passwords. ' +
        'A host password is shown only once, when its room is made, and is never stored, not even here. Nobody can recover it. ' +
        'To be host on your other devices, copy My identity to them. Give a password only to someone you want as a co-host.</p><ul class="rows">';
      for (const x of m.hosted) {
        const k = pk(x), pw = !!lsGet('gifos_vpw_' + k);
        h += '<li class="row hosted" data-hk="' + esc(k) + '"><div class="main"><b>' + esc(x.room) + '</b><span class="quiet">' + (pw ? 'Password set' : 'No password') + '</span></div>' +
          '<button type="button" data-hcopy="' + esc(k) + '">Copy link</button>' +
          (canSchedule() ? '<button type="button" data-hsched="' + esc(k) + '">Schedule</button>' : '') +
          '<button type="button" class="go" data-hopen="' + esc(k) + '">Open</button></li>';
      }
      h += '</ul></section>';
    }

    // Ringing: the one setting, "Ring me on this device", and this device's real status (js/core/view/bell.js paints it;
    // js/ring-standby.js picks the way)
    h += '<section class="card" id="sec-ring" aria-labelledby="h-ring"><h2 id="h-ring">Ringing</h2><div id="bell-slot"></div></section>';

    // Cards I gave, deleting my personal room
    if (m.mine) {
      h += '<section class="card" id="sec-settings" aria-labelledby="h-settings"><h2 id="h-settings">Invites and cards I gave</h2>';
      const gave = m.issued.filter((x) => M.revoked().indexOf(x.id) < 0);
      if (!gave.length) h += '<p class="quiet">None yet.</p>';
      else {
        h += '<ul class="rows">';
        for (const x of gave) {
          const what = x.inv ? (x.used ? 'Invite · used by ' + (x.used.name || 'a contact') : 'Invite · not used yet') : x.cpub ? 'Card · swapped' : 'Card · link or QR';
          h += '<li class="row' + (x.inv ? ' invite' : '') + '"><div class="main"><b>' + esc(x.label || (x.inv ? 'Invite' : 'Card')) + '</b><span class="quiet">' + esc(timeOf(x.at)) + ' · ' + esc(what) + '</span></div>' +
            (x.inv && x.used ? '' : '<button type="button" data-revoke="' + esc(x.id) + '">Cancel</button>') + '</li>';
        }
        h += '</ul>';
      }
      h += '<button type="button" class="danger" id="mine-delete">Delete my personal room…</button></section>';
    }
    $('rooms').innerHTML = h;
    if (!bellBox) { bellBox = doc.createElement('div'); bellBox.id = 'rooms-bell'; bellBox.className = 'bell'; }
    $('bell-slot').appendChild(bellBox);
    wire(m);
  }

  function byKey(k) { const i = k.lastIndexOf('.'); return { room: k.slice(0, i), v: k.slice(i + 1) }; }
  // A call: I go to our private room; its door rings their devices (I prove my member key first), and the Doorbell
  // rings the rest. This is the lobby's Call as it was (js/core/view/myroom.js before Rooms).
  // Call: the Doorbell rings from here first (this page then moves to the room), so their devices ring at once.
  async function callOurs(k) { const { room, v } = byKey(k), rec = MR().privFor(room, v), RM = GifOS.roomsModel, pressed = RM.pressFirst ? await RM.pressFirst(rec) : false, to = RM.callRoom(rec, pressed); if (to) root.location.assign(meetPath() + '#' + L().hash(to)); }
  // A card to their room: a call rings their personal room (naming our old pair room, when there is one).
  function callCard(k) {
    const { room, v } = byKey(k), M = MR(), c = M.contactFor(room, v), pr = c && M.pairWith(M.contactPub(c));
    launch(room, v, pr ? { invite: { to: pr.room + '.' + pr.v, go: 1, pv: 1 } } : {});
  }
  function wire(m) {
    const on = (id, f) => { const el = $(id); if (el) el.onclick = f; };
    on('mine-copy', (e) => copy(shareLink(m.mine.room, m.mine.v), e.currentTarget));
    on('mine-sched', () => schedule(m.mine.room, m.mine.v, m.mine.room));
    on('mine-card', () => openCard(''));
    on('mine-make', openMake);
    on('mine-adopt', openAdopt);
    on('mine-delete', openDelete);
    on('missed-clear', () => { MR().clearMissed(); paint(); });
    on('people-add', openAdd);
    const all = (sel, f) => doc.querySelectorAll('#rooms ' + sel).forEach((b) => { b.onclick = (e) => f(b, e); });
    // A person's row: p:<room.v> is our private room, c:<room.v> a card to their room.
    const pick = (w, ours, card) => (w.indexOf('p:') === 0 ? ours(w.slice(2)) : card(w.slice(2)));
    all('[data-call]', (b) => pick(b.getAttribute('data-call'), callOurs, callCard));
    all('[data-more]', (b) => pick(b.getAttribute('data-more'), openOurs, openCardContact));
    all('[data-gmore]', (b) => openGroup(b.getAttribute('data-gmore')));
    all('[data-gopen]', (b) => callOurs(b.getAttribute('data-gopen')));
    all('[data-back]', (b) => pick(b.getAttribute('data-back'), callOurs, callCard));
    all('[data-hopen]', (b) => { const { room, v } = byKey(b.getAttribute('data-hopen')); launch(room, v); });
    all('[data-hcopy]', (b) => { const { room, v } = byKey(b.getAttribute('data-hcopy')); copy(shareLink(room, v), b); });
    all('[data-hsched]', (b) => { const { room, v } = byKey(b.getAttribute('data-hsched')); schedule(room, v, room); });
    all('[data-revoke]', (b) => { MR().revoke(b.getAttribute('data-revoke')); paint(); });
  }

  // ---- sheets: the shared dialog (js/dialog.js): a header (title + Close) that moves it, a scrolling body, the actions
  // always on screen ----------------------------------------------------------------------------------------------------
  function sheet(title, body, actions) {
    closeSheet();
    const wrap = doc.createElement('div'); wrap.className = 'sheet-back dlg-backdrop'; wrap.id = 'sheet';
    wrap.innerHTML = '<div class="sheet dlg-box" role="dialog" aria-modal="true" aria-labelledby="sheet-t"><header class="dlg-head"><h2 id="sheet-t">' + esc(title) + '</h2><button type="button" class="text" id="sheet-x">Close</button></header>' +
      '<div class="sheet-body dlg-body">' + body + '</div>' + (actions ? '<footer class="dlg-actions">' + actions + '</footer>' : '') + '</div>';
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeSheet(); });
    doc.body.appendChild(wrap); doc.body.classList.add('sheet-on');
    $('sheet-x').onclick = closeSheet;
    const f = wrap.querySelector('input'); if (f) root.requestAnimationFrame(() => f.focus());
    return wrap;
  }
  function closeSheet() { const s = $('sheet'); if (s) s.remove(); doc.body.classList.remove('sheet-on'); }
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  function confirmSheet(title, words, go) {
    sheet(title, '<p>' + words + ' It cannot be undone.</p>', '<button type="button" id="rm-keep">Keep</button><button type="button" class="danger" id="rm-go">Remove</button>');
    $('rm-keep').onclick = closeSheet;
    $('rm-go').onclick = () => { go(); closeSheet(); paint(); };
  }

  function openMake() {
    sheet('Make my personal room', '<label for="make-name">Room name</label><input id="make-name" maxlength="64" autocomplete="off" placeholder="e.g. Ada"><p class="quiet" id="make-note">Any name (no / or &amp;). This device makes the room\'s key; nothing to remember.</p>',
      '<button type="button" class="go" id="make-go">Make room</button>');
    const go = async () => {
      try { await MR().create($('make-name').value); closeSheet(); paint(); }
      catch (e) { $('make-note').textContent = e.message; }
    };
    $('make-go').onclick = go;
    $('make-name').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  function openAdopt() {
    const own = MR().hosted().filter((x) => !MR().privFor(x.room, x.v));
    sheet('Use a room I already host', '<p class="quiet">It becomes your personal room. Its link and password stay as they are.</p><ul class="rows">' +
      own.map((o) => '<li class="row"><div class="main"><b>' + esc(o.room) + '</b></div><button type="button" class="go" data-adopt="' + esc(pk(o)) + '">Use</button></li>').join('') + '</ul>', '');
    doc.querySelectorAll('[data-adopt]').forEach((b) => { b.onclick = () => { const { room, v } = byKey(b.getAttribute('data-adopt')); MR().adopt(room, v); closeSheet(); paint(); }; });
  }
  // Invite someone: one link (and its QR). They open it and we are connected: the first time we are both online I am
  // asked once ("<name> wants to be your contact": Accept) and we both get our private room (js/meet-myroom.js invite()).
  // My personal room is made first if I have none: nothing to set up.
  // MY NAME, ONCE: the link carries my PERSON's name (js/meet-myroom.js personName: kept in Me & My Contacts, the same on
  // all my devices), never this device's screen name ("Ada laptop"). With none set yet it is asked here, the first time,
  // offered as this device's screen name; a device with no screen name takes it as that too.
  function openCard(label) {
    const devName = (lsGet('gifos_name') || '').trim(), named = !!MR().personName();
    sheet('Invite someone', '<p class="quiet">Send them the link. They open it on any device and you’re connected: our private room, which only the two of you can use and which rings either of you. You accept them once. The link works once.</p>' +
      (named ? '' : '<label for="card-me">Your name, as your contacts see it</label><input id="card-me" maxlength="' + ((GifOS.link && GifOS.link.NAME_MAX) || 24) + '" autocomplete="name" value="' + esc(devName) + '"><p class="quiet" id="card-me-note">Asked once. It goes with your invites, the same on all your devices. Change it in Settings.</p>') +
      '<label for="card-label">Who is it for? (optional, only you see this)</label><input id="card-label" maxlength="40" autocomplete="off" value="' + esc(label) + '">' +
      '<div id="card-out" hidden><input id="card-link" readonly aria-label="Invite link"><div id="card-qr" class="qr"></div></div>',
      '<button type="button" id="card-share" hidden>Share</button><button type="button" class="go" id="card-go">Make invite link</button>');
    if ($('card-me')) { try { $('card-me').focus(); $('card-me').select(); } catch (e) {} }   // typing replaces the device's name
    const go = async () => {
      if (!$('card-out').hidden) return copy($('card-link').value, $('card-go'));
      const me = $('card-me');
      if (me) { const n = MR().setPersonName(me.value); if (!n) { me.placeholder = 'Your name, so they know who it is'; me.focus(); return; } if (!devName) lsSet('gifos_name', n); }
      const link = await MR().invite($('card-label').value.trim(), lsGet('gifos_name') || '', root.location.origin);
      try { if (GifOS.ringHere) GifOS.ringHere.sync(); } catch (e) {}   // a door now stands in my personal room for whoever opens it
      $('card-link').value = link; $('card-out').hidden = false; $('card-go').textContent = 'Copy link';
      if (root.navigator.share) { const s = $('card-share'); s.hidden = false; s.onclick = () => root.navigator.share({ title: 'Join me on GifOS', url: link }).catch(() => {}); }
      drawQr(link);
      paint();
      // The same tap sends it on: a phone's share sheet, a computer's clipboard (as the meeting's Invite someone does).
      try { if (root.navigator.share && /Android|iPhone|iPad|Mobile/.test(String(root.navigator.userAgent || ''))) await root.navigator.share({ title: 'Join me on GifOS', url: link }); else { await root.navigator.clipboard.writeText(link); $('card-go').textContent = 'Copied'; } } catch (e) {}
    };
    $('card-go').onclick = () => { go().catch((e) => { const n = doc.createElement('p'); n.className = 'quiet'; n.textContent = String((e && e.message) || e); $('card-out').before(n); }); };
  }
  function drawQr(text) {
    const box = $('card-qr'); if (!box) return;
    const draw = () => { try { const q = root.qrcode(0, 'L'); q.addData(text); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 3, margin: 2, scalable: true }); } catch (e) { box.textContent = ''; } };
    if (typeof root.qrcode === 'function') return draw();
    const s = doc.createElement('script'); s.src = 'js/vendor/qrcode.js'; s.onload = draw; doc.head.appendChild(s);
  }
  // "Invite someone" is the way to add a contact; in a meeting together, a tile's "Our private room" does the same swap.
  function openAdd() { openCard(''); }
  // A contact: our private room.
  function openOurs(k) {
    const { room, v } = byKey(k), M = MR(), p = M.privFor(room, v); if (!p) return;
    const n = p.name || 'Contact', card = M.cardIn(p);
    sheet(n + ' ✓',
      '<p class="quiet">Our private room: only you and ' + esc(n) + ' can use it, and it rings either of you. Call takes you there and rings ' + esc(n) + '’s devices.</p>' +
      '<div class="stack"><button type="button" class="go wide" id="p-call">Call</button>' +
      (card ? '<button type="button" class="wide" id="p-visit">' + esc(n) + '’s personal room</button>' : '') +
      (canSchedule() ? '<button type="button" class="wide" id="p-sched">Schedule</button>' : '') + '<button type="button" class="wide" id="p-rename">Rename</button></div>' +
      '<button type="button" class="danger wide" id="p-remove">Remove ' + esc(n) + '…</button>', '');
    $('p-call').onclick = () => callOurs(k);
    $('p-rename').onclick = () => openRename(room, v, n);
    if ($('p-sched')) $('p-sched').onclick = () => schedule(room, v, n);
    if (card) $('p-visit').onclick = () => launch(card.room, card.v);
    $('p-remove').onclick = () => confirmSheet('Remove ' + n + '?',
      'Our private room is deleted from this device and stops ringing you: its key goes, the Doorbell stops taking ' + esc(n) + '’s rings, and the personal-room cards between you are dropped.',
      () => M.cutPrivate(room, v));
  }
  // Rename a contact: the name this device shows for them (My Room's rename: our private room and their card). Only my
  // word for them; nothing is sent.
  function openRename(room, v, was) {
    sheet('Rename', '<label for="rn-name">Name in your Contacts</label><input id="rn-name" maxlength="' + L().NAME_MAX + '" autocomplete="off" value="' + esc(was || '') + '"><p class="quiet">Only you see this name. ' + esc(was || 'They') + ' keeps their own.</p>',
      '<button type="button" id="rn-keep">Cancel</button><button type="button" class="go" id="rn-go">Save</button>');
    const go = () => { const n = $('rn-name').value.trim(); if (!n) { $('rn-name').focus(); return; } MR().rename(room, v, n); closeSheet(); paint(); };
    $('rn-keep').onclick = closeSheet;
    $('rn-go').onclick = go;
    $('rn-name').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  // A card to someone's room, with no private room of ours.
  function openCardContact(k) {
    const { room, v } = byKey(k), M = MR(), c = M.contactFor(room, v); if (!c) return;
    sheet(c.name + (c.bound ? ' ✓' : ''),
      '<p class="quiet">You hold a card to ' + esc(c.name) + '’s room: Call rings it. Swap cards in a meeting to get a private room.</p>' +
      '<div class="stack"><button type="button" class="go wide" id="p-call">Call</button>' +
      (M.mine() ? '<button type="button" class="wide" id="p-card">Give ' + esc(c.name) + ' a card</button>' : '') + '<button type="button" class="wide" id="p-rename">Rename</button></div>' +
      '<button type="button" class="danger wide" id="p-remove">Remove ' + esc(c.name) + '…</button>', '');
    $('p-call').onclick = () => callCard(k);
    $('p-rename').onclick = () => openRename(room, v, c.name);
    if ($('p-card')) $('p-card').onclick = () => openCard(c.name);
    $('p-remove').onclick = () => confirmSheet('Remove ' + c.name + '?', 'The card you hold for ' + esc(c.name) + '’s room is deleted from this device.', () => M.forget(room, v));
  }
  function openGroup(k) {
    const { room, v } = byKey(k), M = MR(), p = M.privFor(room, v); if (!p) return;
    const n = p.name || 'Our private room';
    sheet(n, '<p class="quiet">Only its people can use it.</p><div class="stack"><button type="button" class="go wide" id="pv-open">Open</button>' +
      (canSchedule() ? '<button type="button" class="wide" id="pv-sched">Schedule</button>' : '') + '</div><button type="button" class="danger wide" id="pv-remove">Remove this private room…</button>', '');
    $('pv-open').onclick = () => launch(room, v, { priv: true });
    if ($('pv-sched')) $('pv-sched').onclick = () => schedule(room, v, n);
    $('pv-remove').onclick = () => confirmSheet('Remove ' + n + '?', 'This device forgets the room and its key: you can never open it again.', () => M.cutPrivate(room, v));
  }
  function openDelete() {
    const M = MR(), m = M.mine(); if (!m) return;
    const n = M.issued().filter((x) => M.roomKey(x.room, x.v) === M.roomKey(m.room, m.v)).length;
    const tied = M.privates().filter((x) => !x.me).length;
    sheet('Delete my personal room?',
      '<p><b>Every card you gave for it stops working' + (n ? ' (' + n + ')' : '') + '.</b> Nobody can ring you with them again, and this device forgets the room’s key, so the room cannot be got back.</p>' +
      (tied ? '<p>' + tied + ' older private room' + (tied > 1 ? 's are' : ' is') + ' tied to this room’s key, so ' + (tied > 1 ? 'they end' : 'it ends') + ' too.</p>' : '') +
      '<p class="quiet">Your private rooms with your contacts stay: you can still call them.</p>' +
      '<label for="del-type">Type the room name to confirm</label><input id="del-type" autocomplete="off" placeholder="' + esc(m.room) + '">',
      '<button type="button" id="del-keep">Keep</button><button type="button" class="danger" id="del-go" disabled>Delete</button>');
    $('del-keep').onclick = closeSheet;
    $('del-type').oninput = () => { $('del-go').disabled = (GifOS.link.roomName($('del-type').value) !== m.room); };
    $('del-go').onclick = () => { M.dropMine(); closeSheet(); paint(); };
  }

  function start() {
    paint();
    if (/^#invite$/.test(root.location.hash)) { try { root.history.replaceState(null, '', root.location.pathname + root.location.search); } catch (e) {} openAdd(); }
    // Another tab (the meeting) changed the lists: a missed call, a swap, a removal. A Doorbell write repaints its own block.
    root.addEventListener('storage', (e) => { if (e.key && e.key.indexOf('gifos_') === 0 && e.key.indexOf('gifos_bell') !== 0 && !$('sheet')) paint(); });
    root.addEventListener('pageshow', (e) => { if (e.persisted) paint(); });
  }
  root.__roomsState = () => {
    try {
      const m = model();
      return { mine: m.mine, ours: m.ours.map((x) => ({ name: x.p.name, room: x.p.room, shared: !!x.card })), cards: m.cards.map((x) => ({ name: x.c.name, room: x.c.room, bound: !!x.c.bound, pair: x.pair ? x.pair.room : '' })),
        loose: m.loose.map((p) => p.room), hosted: m.hosted.map((h) => h.room), missed: m.missed.length, issued: m.issued.length, bell: !!$('rooms-bell') };
    } catch (e) { return { err: String(e) }; }
  };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
