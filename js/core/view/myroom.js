/*
 * GifOS Core: My Room's view (meet.html). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Paints what the My Room part (js/meet-myroom.js, GifOS.meetMyRoom.live, built by the core per meeting) says, and turns
 * a person's taps into its intents. It decides no rule: who may ring, what rings and when a ring is missed are the
 * part's. In the lobby it paints the Rooms and Contacts tabs; the Rooms app (rooms.html) keeps making, cards and ringing.
 *
 *   owner   a ring sheet with a ringtone (Answer: mic on, camera off; Decline), the standby line, missed calls,
 *           "Swap cards" for the people in the meeting, "Invite someone" (a link and QR: they open it and you're
 *           connected), and "<name> wants to be your contact" (Accept) when someone opens my invite
 *   caller  the bar: "Waiting for Ada", "Ringing Ada", "Ada can't answer right now", and "Give Ada your card" once the
 *           call is answered (asked again in the leave question if not used)
 *   anyone  "Save this card?" when a card is handed over or a card link was opened; an invite link opened says where
 *           it stands ("Connecting with Ada…", "You'll be connected with Ada the next time they're online")
 *   private "Our private room" on each person's tile menu and in People (a swap first, if we have none); the ask with
 *           Join; "Call a contact…" in the Invite menu; the swap ("Swap cards": our private room, and optionally my
 *           personal room)
 *   ring    my personal room is my bell tower (docs/myroom.md): its page rings here and Answer goes to the call's room.
 *           A call I place rings out from short-lived hidden ring sessions, one per person, at their bell towers
 *           (gifos_mr_ring, left by the page that placed the call); what they hear shows on my bar
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const doc = root.document;
  if (!doc) return;
  const $ = (id) => doc.getElementById(id);
  const MR = () => GifOS.meetMyRoom;
  const T = () => GifOS.timings || {};
  const LINKS = () => GifOS.link;
  const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeOf = (at) => { try { return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const mobile = () => { try { return !!(GifOS.meetPower && GifOS.meetPower.mobileDevice(root.navigator)); } catch (e) { return false; } };
  const roomUrl = (room, v) => LINKS().pageFor(root.location.pathname, 'meet') + '#' + LINKS().hash({ room, v });
  // The lobby and the meeting are one page: a new fragment alone loads nothing, so going to a room reloads (as the
  // lobby's own Create does).
  const openRoom = (room, v, replace) => { const u = roomUrl(room, v); if (replace) root.location.replace(u); else root.location.assign(u); root.location.reload(); };

  // ---- the ringtone: two tones in the phone cadence, quiet, until stopped -------------------------------------------
  let ringAc = null, ringTimer = 0;
  function ringCtx() {
    if (!ringAc) { try { const AC = root.AudioContext || root.webkitAudioContext; ringAc = AC ? new AC() : null; } catch (e) { ringAc = null; } }
    return ringAc;
  }
  function ringOnce() {
    const ac = ringCtx(); if (!ac) return;
    try {
      const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination);
      const t0 = ac.currentTime;
      g.gain.setValueAtTime(0.12, t0); g.gain.setValueAtTime(0.12, t0 + 1.9); g.gain.linearRampToValueAtTime(0, t0 + 2);
      for (const f of [440, 480]) { const o = ac.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + 2); }
    } catch (e) {}
  }
  function ringStart() { if (ringTimer) return; ringOnce(); ringTimer = root.setInterval(ringOnce, 3 * T().MYROOM_TICK_MS * 2); }   // 2 s on, 4 s off
  function ringStop() { if (ringTimer) { root.clearInterval(ringTimer); ringTimer = 0; } }
  // A reminder rings the same two tones, three times, and then stops. An incoming call keeps going until it is answered.
  function ringBrief(n) {
    let left = n > 0 ? n : 3;
    const step = () => { ringOnce(); if (--left > 0) root.setTimeout(step, (T().MYROOM_TICK_MS || 0) * 2); };
    step();
  }
  GifOS.myRoomRing = { brief: ringBrief };
  const ringBlocked = () => { const ac = ringCtx(); return !!ac && ac.state === 'suspended'; };

  // ---- the caller's bar and the owner's standby line share one bar -------------------------------------------------
  let barAct = null;
  function bar(text, act, actText, closable) {
    const el = $('mr-bar'); if (!el) return;
    if (!text) { el.hidden = true; barAct = null; doc.body.classList.remove('mr-on'); return; }
    $('mr-bar-text').textContent = text;
    const b = $('mr-bar-act'); barAct = act || null; b.hidden = !act; if (act) b.textContent = actText;
    $('mr-bar-x').hidden = !closable;
    el.hidden = false; doc.body.classList.add('mr-on');
  }

  // ---- one meeting ----------------------------------------------------------------------------------------------------
  let part = null, ringing = null, offer = null, barShut = false, pask = null;
  function openPask() {
    if (!pask) return;
    $('mr-pask-title').textContent = (pask.name || 'Someone') + ' asks you to our private room';
    $('mr-pask-note').textContent = 'Just the two of you, the same room every time. Your mic turns on there; your camera stays off.';
    show($('mr-pask'), true);
  }
  // "Private room with <person>" (a tile's menu, People): needs My Room on both sides (the room key is who you are).
  async function privateWith(pid, name) {
    if (!part) return;
    barShut = false; bar('Opening our private room with ' + (name || 'them') + '…', null, '', true);
    const r = await part.privateWith(pid, name).catch(() => ({ err: 'x' }));
    if (r && r.err) toast('Could not open our private room. ' + (name || 'They') + ' may need the current GifOS.');
  }
  function stampPrivate() {
    if (!part || part.isPrivate() || part.state().listening) return;
    const names = {}; for (const p of part.people()) names[p.id] = p.name || 'Guest';
    doc.querySelectorAll('.tile[data-peer]:not(.me) .modbar').forEach((mb) => {
      const pid = mb.parentNode.dataset.peer;
      if (!names[pid] || mb.querySelector('.mr-priv')) return;
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'mr-priv'; b.dataset.peer = pid;
      b.textContent = 'Our private room'; b.title = 'Our private room (' + names[pid] + ')'; b.setAttribute('aria-label', 'Our private room with ' + names[pid]);
      b.addEventListener('click', (e) => { e.stopPropagation(); privateWith(pid, names[pid]); });
      mb.appendChild(b);
    });
  }
  function stampPeoplePrivate() {
    const list = $('who-list'); if (!list || !part || part.isPrivate() || $('mr-who-priv')) return;
    const ppl = part.people(); if (!ppl.length) return;
    const box = doc.createElement('div'); box.id = 'mr-who-priv'; box.className = 'mr-who-priv';
    const h = doc.createElement('div'); h.className = 'who-h'; h.textContent = 'Our private room with…'; box.appendChild(h);
    for (const p of ppl) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'mr-who'; b.dataset.peer = p.id; b.textContent = p.name || 'Guest';
      b.onclick = () => { $('who-modal').style.display = 'none'; privateWith(p.id, p.name); };
      box.appendChild(b);
    }
    list.insertBefore(box, list.firstChild);   // first: above the address lists
  }
  // ---- ringing out: one short-lived hidden ring session per person, at their bell tower -----------------------------
  // The page that placed a call (Contacts, a group, the Invite menu) leaves gifos_mr_ring {to, pv, gk, who: [{bt, via,
  // name}], at} for the room it opens. Here, each ring session knocks at that person's bell tower with my member key for
  // our room of two (via) and names the call's room (to); what it hears (ringing, can't answer, no answer, accepted) is
  // this page's call state. It closes a few ticks after a signed answer.
  const outs = new Map();   // via -> { el, id, part, name, state }
  let outsAsked = false;
  function ringOutPending() {
    if (outsAsked || !part) return;
    outsAsked = true;
    let spec = null; try { spec = JSON.parse(root.sessionStorage.getItem('gifos_mr_ring') || 'null'); root.sessionStorage.removeItem('gifos_mr_ring'); } catch (e) { spec = null; }
    const st = part.state();
    if (!spec || spec.to !== MR().roomKey(st.room, st.v) || Math.abs(Date.now() - (+spec.at || 0)) > T().MYROOM_RING_MS) return;
    ringOut(spec);
  }
  function ringOut(spec) {
    if (!GifOS.meetHost) return;
    if (part && part.ringNote) part.ringNote(spec.pressed ? 'pressed' : 'out');   // a call: the Doorbell rings their devices too, at once (or did already, from the page where Call was tapped)
    for (const w of spec.who || []) {
      if (!w || !w.bt || !w.via || outs.has(w.via)) continue;
      const k = MR().roomKey(w.bt.room, w.bt.v); if (!k) continue;
      try { root.localStorage.setItem('gifos_mr_invite.' + k, JSON.stringify({ to: spec.to, via: w.via, pv: spec.pv ? 1 : 0, gk: spec.gk ? 1 : 0, at: Date.now() })); } catch (e) { continue; }
      const o = { el: null, id: '', part: null, name: w.name || '', state: 'waiting' };
      outs.set(w.via, o);
      const link = root.location.origin + roomUrl(w.bt.room, w.bt.v) + (debugOn() ? '&DEBUG=on' : '');
      GifOS.meetHost.join({ link, name: (part && part.myName()) || '', bot: false }).then((r) => { o.id = r.meetingId; if (o.done) GifOS.meetHost.leave(o.id).catch(() => {}); }, () => { o.state = 'noanswer'; outNote(); });
      const fr = doc.querySelectorAll('iframe[data-gifos-meet]');
      o.el = fr.length ? fr[fr.length - 1] : null;
      if (o.el) o.el.setAttribute('data-ring-out', w.via);
      const look = root.setInterval(() => {
        if (o.done) { root.clearInterval(look); return; }
        let p = null; try { p = o.el && o.el.contentWindow && o.el.contentWindow.GifOS && o.el.contentWindow.GifOS.meetMyRoom && o.el.contentWindow.GifOS.meetMyRoom.live; } catch (e) { p = null; }
        if (!p || p === o.part) return;
        o.part = p;
        const said = (c) => { o.state = c.state; outNote(); if (/accepted|declined|noanswer/.test(o.state)) root.setTimeout(() => outClose(o), 3 * T().MYROOM_TICK_MS); };
        p.on((ev) => { if (ev.type === 'call' && ev.call) said(ev.call); });
        try { const c0 = p.state().call; if (c0 && c0.state && c0.state !== o.state) said(c0); } catch (e) {}   // a word that came before this page looked (the ring session is hidden and its first words can land between two looks)
      }, T().MYROOM_TICK_MS);
      // Nobody answered within a ring's length: the session goes (the bellman has said 'missed' by then, or nobody holds the door).
      root.setTimeout(() => { if (!o.done) { if (o.state === 'waiting' || o.state === 'ringing') o.state = 'noanswer'; outNote(); outClose(o); } }, T().MYROOM_RING_MS + 2 * T().MYROOM_TICK_MS);
    }
  }
  function outClose(o) {
    if (o.done) return; o.done = true;
    if (o.id && GifOS.meetHost) GifOS.meetHost.leave(o.id).catch(() => {}); else if (o.el) o.el.remove();
  }
  // All ring sessions together are this page's call: ringing if any rings, accepted if any accepted, else the last word.
  function outNote() {
    if (!part || !part.ringNote) return;
    const sts = Array.from(outs.values()).map((o) => o.state);
    const st = sts.indexOf('accepted') >= 0 ? 'ringing' : sts.indexOf('ringing') >= 0 ? 'ringing' : sts.length && sts.every((x) => x === 'declined') ? 'declined' : sts.length && sts.every((x) => x === 'declined' || x === 'noanswer') ? 'noanswer' : '';
    if (st) part.ringNote(st);
    paint();
  }
  // ---- the swap: "Swap cards" makes our private room; my personal room is shared only if I tick it ------------------
  let swapOffer = null;
  function openSwap() {
    if (!swapOffer) return;
    const n = swapOffer.name || 'Someone';
    $('mr-swap-title').textContent = n + ' swapped cards with you';
    $('mr-swap-note').textContent = 'Our private room: only you and ' + n + ' can use it, and it rings either of you.' + (swapOffer.shares ? ' ' + n + ' also shared their personal room.' : '');
    $('mr-swap-name').value = n;
    const sh = $('mr-swap-share'); sh.checked = false; show(sh.parentNode, !!MR().mine());
    show($('mr-swap'), true);
  }
  function callWords(c) {
    const n = c.label || 'them';
    if (c.inv) {   // I opened an invite: where it stands
      if (c.state === 'connected') return 'You’re connected with ' + n + '.';
      if (c.state === 'known') return 'You’re already connected with ' + n + '. Call them from your Contacts.';
      if (c.state === 'used') return 'This invite was already used. Ask ' + n + ' for a new one.';
      if (c.state === 'ringing') return 'Waiting for ' + n + ' to accept…';
      if (c.state === 'declined') return n + ' can’t accept right now. You’ll be connected the next time they’re online.';
      return (T().BELL_ALONE_MS && Date.now() - (c.at || 0) < T().BELL_ALONE_MS) ? 'Connecting with ' + n + '…' : 'You’ll be connected with ' + n + ' the next time they’re online. You can close this page.';
    }
    if (c.invite && c.state === 'accepted') return n + ' is coming to your meeting.';
    if ((c.priv || (c.invite && /^p-/.test(c.invite))) && (c.state === 'waiting' || c.state === 'ringing')) return (c.state === 'ringing' ? 'Ringing ' : 'Calling ') + n + '…';
    if (c.invite && (c.state === 'waiting' || c.state === 'ringing')) return 'Inviting ' + n + ' to ' + GifOS.link.nameOfKey(c.invite) + '…';
    if (c.state === 'waiting') return 'Waiting for ' + n + '. ' + n + '’s devices ring when one of them has this room open.';
    if (c.state === 'ringing') return 'Ringing ' + n + '…';
    if (c.state === 'declined') return n + ' can’t answer right now.';
    if (c.state === 'noanswer') return n + ' didn’t answer. You can keep waiting here.';
    return '';
  }
  function paint() {
    if (!part) return;
    try { stampPrivate(); } catch (e) {}
    const st = part.state();
    doc.body.classList.toggle('mr-calling', !!(st.call && st.call.state !== 'answered'));   // the "only one here" card stays away while I call
    // A private room: its link works for its people only, so "Invite people with the meeting link" (the alone card) never
    // applies here; its empty state is the call ("Calling Ada…").
    doc.body.classList.toggle('mr-priv', !!st.priv);
    // In our private room both of us hold its key, so "owner" says nothing there: a page that is calling (its part has a
    // call) paints as the caller.
    const owner = st.owner && !(st.priv && st.call && st.call.priv);
    ringOutPending();
    if (outs.size && st.call && st.call.state === 'answered') for (const o of outs.values()) outClose(o);   // answered in the room: no ring session keeps knocking
    if (owner) {
      if (st.rings.length) {
        const r = st.rings[0];
        if (!ringing || ringing.pid !== r.pid) {
          ringing = r;
          if (r.ask) {   // someone opened my invite: I accept them once (Accept is the swap)
            $('mr-ring-title').textContent = askTitle(r);
            $('mr-ring-note').textContent = askNote(r);
            $('mr-answer').textContent = 'Accept'; $('mr-decline').textContent = 'Not now';
            show($('mr-ring'), true);
            if (r.here) ringBrief(1); else ringStart();   // they are here with me: one chime, not a ring
            return;
          }
          $('mr-decline').textContent = 'Decline';
          const where = r.to && !r.pair ? (/^p-/.test(r.to) ? 'a private room' : GifOS.link.nameOfKey(r.to)) : '';
          $('mr-ring-title').textContent = where ? r.label + ' invites you to ' + where : r.label + ' is calling';
          $('mr-ring-note').textContent = r.pair ? 'Answer takes you to our private room. Your mic turns on there; your camera stays off.'
            : where ? 'Join takes you there with your mic on; your camera stays off.' : 'They have your card. Answer opens a room for this call, where they join you. Your mic turns on there; your camera stays off.';
          $('mr-answer').textContent = where ? 'Join' : 'Answer';
          show($('mr-ring'), true);
          ringStart();
        } else if (r.ask && r.here) ringStop();   // the invite's opener sat down with me while it rang: no more ringing
      } else if (ringing) { ringing = null; show($('mr-ring'), false); ringStop(); }
      // My personal room is my bell tower: calls ring here, and Answer goes to the call's own room.
      if (ownNote && !barShut) bar(ownNote, null, '', true);   // my own invite or card, opened here: said first, until closed
      else if (st.standby && !barShut) bar(ringBlocked() ? 'Your personal room rings for your calls. Turn on the ringer so they can ring here.' : 'Your personal room rings for your calls. Answer takes you to the room for that call.', ringBlocked() ? () => { try { ringCtx().resume(); } catch (e) {} paint(); } : null, 'Turn on the ringer', true);
      else if (!barShut) bar('');
      return;
    }
    const c = st.call;
    // Held at the door (the owner's room stands by): the waiting-room screen names who is being called.
    const wd = $('waitdoor');
    if (c && c.inv && wd && !wd.hidden) {   // an invite: the waiting screen says where it stands
      const h = wd.querySelector('h1'), p = wd.querySelector('h1 + p'), head = 'Connecting with ' + (c.label || 'them'), body = callWords(c);
      if (h && h.textContent !== head) h.textContent = head;
      if (p && p.textContent !== body) p.textContent = body;
    } else if (c && c.state !== 'answered' && wd && !wd.hidden) {
      const n = c.label || 'them', h = wd.querySelector('h1'), p = wd.querySelector('h1 + p');
      const head = c.invite && c.state !== 'declined' && c.state !== 'noanswer' ? callWords(c) : c.state === 'ringing' ? 'Ringing ' + n + '…' : c.state === 'declined' ? n + ' can’t answer right now' : c.state === 'noanswer' ? n + ' didn’t answer' : 'Calling ' + n + '…';
      const body = c.state === 'ringing' ? 'You’ll join when ' + n + ' answers. ' + n + ' can’t see or hear you yet.' : c.state === 'declined' || c.state === 'noanswer' ? 'You can wait here, or leave and call again later.' : n + '’s room is open. Waiting for it to ring.';
      if (h && h.textContent !== head) h.textContent = head;
      if (p && p.textContent !== body) p.textContent = body;
    }
    if (c && c.inv) { inviteCard(c); bar(callWords(c), null, '', true); }
    else if (c && c.state === 'answered' && c.priv) { if (!ringOffer(st)) bar(''); }   // our private room: the swap already gave both cards; the one ringing question
    else if (c && c.state === 'answered') {
      const host = part.hostIds()[0];
      if (MR().mine() && host && !part.gaveTo(host) && !barShut) bar('Give ' + c.label + ' your card, so they can call you back?', () => giveBack(host, c.label), 'Give my card', true);
      else bar('');
    } else if (c && !barShut) bar(callWords(c), null, '', c.state === 'declined' || c.state === 'noanswer');
    else bar('');
  }
  // "Call…" (the Invite menu): pick people, then either their room (one person: our room; more: the group's room, the
  // same room every time for the same people, roomFor) or this meeting. One ring session per person rings out from the
  // room I am then in. A password never travels: the room's own door decides.
  function openPick() {
    const box = $('mr-pick-list'); box.innerHTML = '';
    const picked = new Set();
    const people = MR().privates().filter((x) => x.pubs.length === 1 && MR().roomKey(x.room, x.v)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    for (const x of people) {
      const k = MR().roomKey(x.room, x.v);
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'mr-who'; b.textContent = x.name || 'Contact'; b.setAttribute('aria-pressed', 'false');
      b.onclick = () => { if (picked.has(k)) picked.delete(k); else picked.add(k); b.setAttribute('aria-pressed', picked.has(k) ? 'true' : 'false'); };
      box.appendChild(b);
    }
    const chosen = () => people.filter((x) => picked.has(MR().roomKey(x.room, x.v)));
    const who = (list) => list.map((x) => ({ bt: x.bt || null, via: MR().roomKey(x.room, x.v), name: x.name || '' }));
    $('mr-pick-here').onclick = () => {
      const here = LINKS().read(root.location.pathname, '', root.location.hash), list = chosen(); if (!list.length) return;
      show($('mr-pick'), false);
      ringOut({ to: here.room + (here.v ? '.' + here.v : ''), who: who(list) });
    };
    $('mr-pick-priv').onclick = async () => {
      const list = chosen(); if (!list.length) return;
      const rec = list.length === 1 ? list[0] : await MR().roomForMint(list.map((x) => x.pubs[0]), list.map((x) => x.name).join(', '));
      if (!rec) return;
      show($('mr-pick'), false);
      const to = MR().roomKey(rec.room, rec.v);
      try {
        root.sessionStorage.setItem('gifos_mr_ring', JSON.stringify({ to, pv: 1, gk: list.length > 1 ? 1 : 0, who: who(list), at: Date.now() }));
        root.sessionStorage.setItem('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: false, at: Date.now() })); root.sessionStorage.setItem('gifos_mr_mic', to);
      } catch (e) {}
      openRoom(rec.room, rec.v);
    };
    $('mr-pick-note').textContent = 'Pick people. Their room is just for them, the same room each time; each one rings and Answer brings them in.';
    show($('mr-pick'), true);
  }
  async function giveBack(pid, label) { try { await part.give(pid, label); } catch (e) {} bar('Card given. ' + label + ' can call you now.', null, '', true); }
  let ownNote = '';   // my own invite link (or card) opened on this page: nobody's contact, and the bar says so
  function onEvent(ev) {
    if (ev.type === 'offer') { offer = ev; openOffer(); }
    else if (ev.type === 'missed') toast('Missed call from ' + ev.label + ', ' + timeOf(ev.at));
    else if (ev.type === 'renewed-mine') {}   // a renewal is silent
    else if (ev.type === 'go') {   // an invitation accepted: to that meeting, mic on (the person's own tap), camera off
      // A private room opens the mic only once everyone there has proved a member key (the part does it). Arriving by an
      // invite I opened (quiet), the mic stays off: my tap turns it on.
      try { root.sessionStorage.setItem('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: !ev.priv && !ev.quiet, at: Date.now() })); if (ev.priv && !ev.quiet) root.sessionStorage.setItem('gifos_mr_mic', ev.room + '.' + ev.v); } catch (e) {}
      appearSaid();
      if (ev.priv && !ev.fresh) { try { root.sessionStorage.setItem('gifos_mr_answered', ev.room + '.' + ev.v); } catch (e) {} }   // an Answer: no Doorbell press from there
      ringStop(); openRoom(ev.room, ev.v);
      return;
    }
    else if (ev.type === 'pask') { pask = ev; openPask(); }
    else if (ev.type === 'swap') { swapOffer = ev; openSwap(); }
    else if (ev.type === 'swap-done') { toast(ev.invite ? ev.name + ' is in your Contacts. Our private room rings either of you.' : 'Cards swapped with ' + ev.name + '. Our private room is in your Contacts.'); return; }
    else if (ev.type === 'swap-saved') { toast(ev.invite ? 'You’re connected with ' + ev.name + '. Our private room is in your Contacts.' : ev.name + ' is in your Contacts.'); return; }
    else if (ev.type === 'invite-known') { barShut = false; bar('You’re already connected with ' + (ev.name || 'them') + '.', () => { const to = { room: ev.room, v: ev.v }; try { root.sessionStorage.setItem('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: false, at: Date.now() })); root.sessionStorage.setItem('gifos_mr_mic', to.room + '.' + to.v); } catch (e) {} openRoom(to.room, to.v); }, 'Call', true); return; }
    else if (ev.type === 'inv-again') { toast(againWords(ev)); return; }
    else if (ev.type === 'bad-card') { barShut = false; bar('This invite link is incomplete or has run out, so it can’t connect you. Ask the person who sent it for a new one (send the whole link).', null, '', true); return; }
    else if (ev.type === 'own-card') { barShut = false; ownNote = ev.inv ? 'This is your own invite link: send it to the person you’re inviting. When they open it, you’re asked to accept them.' : 'This is a card to your own room: give it to the person it is for.'; }
    else if (ev.type === 'swapping') { barShut = false; bar('Swapping cards with ' + (ev.name || 'them') + '…', null, '', true); return; }
    else if (ev.type === 'asking') { barShut = false; bar('Asking ' + (ev.name || 'them') + ' to your private room…', null, '', true); show($('mr-pick'), false); return; }
    else if (ev.type === 'asked-no') { toast('Not now, they said.'); return; }
    else if (ev.type === 'stranger') {   // someone here cannot prove they are one of this private room's people: I leave
      try { root.sessionStorage.setItem('gifos_mr_notice', 'You left a private room: someone there was not one of its people (' + String(ev.name || 'unknown') + ').'); } catch (e) {}
      ringStop(); root.location.replace(LINKS().pageFor(root.location.pathname, 'meet')); root.location.reload();
      return;
    }
    paint();
  }
  // The invite's question and its warnings (the same words in ring-standby.js's sheet).
  const askTitle = (r) => (r.label || 'Someone') + ' wants to be your contact';
  const askNote = (r) => (r.for && r.for !== r.label ? 'From your invite for ' + r.for + '. ' : '') + (r.others ? (r.others + 1) + ' people opened this invite: accept only the one you sent it to. ' : '') + 'Accept makes our private room: only the two of you can use it, and it rings either of you.';
  const againWords = (ev) => 'Someone else (“' + (ev.claimed || 'Someone') + '”) opened your invite' + (ev.label ? ' for ' + ev.label : '') + ' after ' + (ev.name || 'your contact') + ' used it. If ' + (ev.name || 'that') + ' isn’t who you sent it to, remove them in Rooms and send a new invite.';
  // ONE NAME (L2): Answer or Accept is a tap by a person whose name the knock already carries: the room does not ask for it
  // again ("This is how you'll appear"), when this device has a name.
  function appearSaid() { try { if (root.localStorage.getItem('gifos_name')) { root.sessionStorage.setItem('gifos_appear_ok', '1'); root.sessionStorage.setItem('gifos_appeared', '1'); } } catch (e) {} }
  // AN INVITE OPENED (L2): the name card is the first screen, asking the name only ("Ada invites you to GifOS" · Your
  // name · Connect). A guest name made up for the knock is not typed in for them; left blank, it stays.
  function inviteCard(c) {
    const bg = $('appear-modal'); if (!bg || bg.getAttribute('data-inv')) return;
    bg.setAttribute('data-inv', '1');
    const h = $('appear-title'), nm = $('nm'), ok = $('nmok');
    if (h) h.textContent = (c.label || 'Someone') + ' invites you to GifOS';
    if (h && !$('appear-inv-note')) { const p = doc.createElement('p'); p.id = 'appear-inv-note'; p.className = 'appear-inv-note'; p.textContent = 'Your name, then Connect. Private, end to end. Nothing to install.'; h.parentNode.insertBefore(p, h.nextSibling); }
    if (ok) ok.textContent = 'Connect';
    if (nm && /^Guest \d+$/.test(nm.value)) {
      const seed = nm.value; nm.value = ''; nm.placeholder = 'Your name';
      const keep = () => { if (!nm.value.trim()) nm.value = seed; };
      if (ok) ok.addEventListener('click', keep, true);
      bg.addEventListener('keydown', (e) => { if (e.key === 'Enter') keep(); }, true);
      try { nm.dispatchEvent(new root.Event('input')); } catch (e) {}
    }
  }
  // RING THIS DEVICE (L1): in our room of two, once, a one-line question: "Ring this phone when Ada calls?" Yes turns on
  // Ringing (the one switch: the Doorbell where this browser can ring with GifOS closed, with its one notification prompt,
  // else standing by while GifOS is open), and my Doorbell handle goes to them at once, here, so the first call rings.
  const OFFER_K = 'gifos_ring_offered';
  let offerUp = null, offerSay = null;
  const offered = () => { try { const a = JSON.parse(root.localStorage.getItem(OFFER_K) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const offerMark = (k) => { try { root.localStorage.setItem(OFFER_K, JSON.stringify([k].concat(offered().filter((x) => x !== k)).slice(0, 200))); } catch (e) {} };
  const devWord = () => { const ua = String((root.navigator && root.navigator.userAgent) || ''); return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : mobile() ? 'phone' : 'computer'; };
  function ringOffer(st) {
    if (offerSay && Date.now() < offerSay.until) { bar(offerSay.text, null, '', true); return true; }
    offerSay = null;
    const R = GifOS.ringHere; if (!R || barShut) { offerUp = null; return false; }
    const rec = MR().privFor(st.room, st.v), k = MR().roomKey(st.room, st.v);
    if (!rec || rec.pubs.length !== 1 || offered().indexOf(k) >= 0) { offerUp = null; return false; }
    const s0 = R.status();
    // Nothing to ask: it rings with GifOS closed already (the handle went over when they proved their key), or this
    // browser can only ring while GifOS is open and that is on.
    if (s0.mode === 'push' || (s0.mode === 'open' && !s0.canPush && !s0.more)) { offerUp = null; return false; }
    const n = rec.name || 'they', dw = devWord();
    offerUp = { k, n, dw };
    bar('Ring this ' + dw + ' when ' + n + ' calls' + (dw === 'computer' ? ', even with GifOS closed?' : '?'), offerYes, 'Yes', true);
    return true;
  }
  function offerNo() { if (offerUp) offerMark(offerUp.k); offerUp = null; }
  async function offerYes() {
    const o = offerUp; if (!o || !GifOS.ringHere) return;
    offerMark(o.k); offerUp = null;
    bar('Turning on ringing…', null, '', false);
    let said = ''; try { said = await GifOS.ringHere.set(true); } catch (e) { said = String((e && e.message) || e); }
    try { if (part && part.bellNow) await part.bellNow(); } catch (e) {}
    const s1 = GifOS.ringHere.status();
    const text = s1.mode === 'push' ? 'This ' + o.dw + ' rings when ' + o.n + ' calls, even with GifOS closed.' : (said ? said + ' ' : '') + s1.text + (s1.more ? ' ' + s1.more : '');
    offerSay = { text, until: Date.now() + 4 * T().MYROOM_RING_MS / 10 };
    bar(text, null, '', true);
  }
  // CALL ENDED (L3): I hung up in a private room. The left screen says so, offers Call again (a call rings them, as from
  // Contacts) and Home, and this page stands by from now on (js/ring-standby.js): a call back rings right here.
  function callEnded() {
    const lm = $('left-modal'); if (!lm || lm.style.display === 'none' || !part || !part.isPrivate()) return;
    const st = part.state(), rec = MR().privFor(st.room, st.v); if (!rec || st.listening) return;
    const n = rec.name || 'them', one = rec.pubs.length === 1, R = GifOS.ringHere;
    const t = $('left-title'), note = $('left-note'), again = $('left-rejoin'), home = $('left-close');
    if (t) t.textContent = 'Call ended';
    const mode = R ? R.mode() : 'off';
    const rings = mode === 'push' ? 'This ' + devWord() + ' rings when ' + (one ? n : 'they') + ' call' + (one ? 's' : '') + ', even with GifOS closed.' : mode === 'open' ? 'This page rings when ' + (one ? n + ' calls' : 'they call') + '.' : '';
    if (note) note.textContent = (one ? n + ' ✓ · ' : n + ' · ') + (rings || 'Your camera and microphone are off.');
    lm.setAttribute('data-call-ended', '1');
    if (again) { again.textContent = 'Call again'; again.onclick = () => callAgain(rec); }
    if (home) home.textContent = 'Home';
    if (R && R.standHere) R.standHere();
  }
  function callAgain(rec) {
    const b = $('left-rejoin'); if (b) { b.disabled = true; b.textContent = 'Calling ' + (rec.name || 'them') + '…'; }
    const go = async () => { const RM = GifOS.roomsModel, pressed = await RM.pressFirst(rec); const to = RM.callRoom(rec, pressed); if (to) openRoom(to.room, to.v, true); };
    if (GifOS.roomsModel) return go();
    const s = doc.createElement('script'); s.src = 'js/rooms-model.js'; s.onload = go; doc.head.appendChild(s);
  }
  function toast(text) { bar(text, null, '', true); setTimeout(paint, 4 * T().MYROOM_RING_MS / 10); }
  function openOffer() {
    if (!offer) return;
    const f = offer.card;
    const known = MR().contactFor(f.room, f.v);
    $('mr-offer-title').textContent = offer.fromLink ? 'Save this card?' : (offer.from || 'Someone') + ' gave you a card';
    $('mr-offer-note').textContent = offer.back ? 'It calls ' + (offer.from || 'them') + '’s room. Keep it in your Contacts to call them.' : 'With it you can call this room from your Contacts.';
    $('mr-offer-name').value = (known && known.name) || offer.from || f.room;
    if (known && known.id === f.id) { offer = null; return; }
    show($('mr-offer'), true);
  }
  // Swap cards with someone in the meeting, or Invite someone by a link and QR code (the same swap, once they open it).
  function openMake(inMeeting) {
    $('mr-make-out').hidden = true; $('mr-make-label').value = ''; $('mr-make-go').textContent = 'Make card';
    const who = $('mr-make-who'); who.innerHTML = '';
    if (inMeeting && part) {
      for (const p of part.people()) {
        const b = doc.createElement('button'); b.type = 'button'; b.className = 'mr-who'; b.textContent = p.name || 'Guest';
        b.onclick = async () => { if (!keepMyName()) return; const label = $('mr-make-label').value.trim() || p.name || 'Guest'; b.disabled = true; const sh = $('mr-make-share'); const r = await part.swap(p.id, label, { share: !!(sh && sh.checked && MR().mine()) }).catch(() => ({ err: 'x' })); b.textContent = r && !r.err ? '✓ ' + label : label + ' did not answer'; };
        who.appendChild(b);
      }
      if (who.childNodes.length) { const n = doc.createElement('p'); n.textContent = 'Tap a person to swap cards: it makes our private room, which only the two of you can use and which rings either of you.'; who.insertBefore(n, who.firstChild); }
    }
    const swapping = !!(inMeeting && part && part.people().length);
    show($('mr-make-share').parentNode, swapping && !!MR().mine());
    $('mr-make-title').textContent = swapping ? 'Swap cards' : 'Invite someone';
    $('mr-make-note').textContent = swapping ? '' : 'Send them the link. They open it and you’re connected: our private room, which only the two of you can use and which rings either of you. You accept them once.';
    show($('mr-make-note'), !swapping);
    $('mr-make-lab').textContent = swapping ? 'Name in your Contacts (if not their name)' : 'Who is it for? (optional, only you see this)';
    $('mr-make-go').textContent = swapping ? 'Invite by link instead' : 'Make invite link';
    // MY NAME, ONCE (js/meet-myroom.js personName): what my contacts will see, asked the first time, offered as this
    // device's screen name. It is kept in Me & My Contacts; the meeting tile keeps the screen name.
    const askMe = !MR().personName();
    show($('mr-make-me-box'), askMe);
    if (askMe) { $('mr-make-me').maxLength = (GifOS.link && GifOS.link.NAME_MAX) || 24; $('mr-make-me').value = myNameNow(); }
    show($('mr-make'), true);
    if (askMe) { $('mr-make-me').focus(); $('mr-make-me').select(); } else $('mr-make-label').focus();
  }
  // The name field, when shown: kept as my person's name. false (and the field asks) when it was left empty.
  function keepMyName() {
    const box = $('mr-make-me-box'); if (!box || box.style.display === 'none') return true;
    const n = MR().setPersonName($('mr-make-me').value);
    if (!n) { $('mr-make-me').placeholder = 'Your name, so they know who it is'; $('mr-make-me').focus(); return false; }
    show(box, false); return true;
  }
  // An invite link (My Room's logic makes my personal room first if I have none, and holds every key).
  async function makeLink() {
    if (!keepMyName()) throw new Error('no name');
    const label = $('mr-make-label').value.trim();
    const link = await MR().invite(label, (part && part.myName && part.myName()) || myNameNow(), root.location.origin);
    try { if (GifOS.ringHere) GifOS.ringHere.sync(); } catch (e) {}
    $('mr-make-link').value = link; $('mr-make-out').hidden = false;
    drawQr(link);
    try { if (root.navigator.share && mobile()) await root.navigator.share({ title: 'Join me on GifOS', url: link }); else await root.navigator.clipboard.writeText(link); } catch (e) {}
  }
  const myNameNow = () => { try { return root.localStorage.getItem('gifos_name') || ''; } catch (e) { return ''; } };
  function drawQr(text) {
    const box = $('mr-make-qr');
    const draw = () => { try { const q = root.qrcode(0, 'M'); q.addData(text); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 3, margin: 2, scalable: true }); } catch (e) { box.textContent = ''; } };
    if (typeof root.qrcode === 'function') return draw();
    const s = doc.createElement('script'); s.src = 'js/vendor/qrcode.js'; s.onload = draw; doc.head.appendChild(s);
  }

  // ---- the lobby: the Rooms and Contacts tabs of its one menu (Open / Host / Join | Rooms / Contacts, Nathan 11-27).
  // Both read the one model the Rooms app and the Home views read (js/rooms-model.js). Rooms: my personal room, group
  // private rooms and the rooms this device hosts. Contacts: people, with Call; a missed call marks its person and counts
  // on the tab. Making, cards, ringing and removing stay in the Rooms app (rooms.html), one link away. A notice from a
  // private room left (a stranger there) shows above the menu, where that page lands.
  const roomsUrl = () => root.location.pathname.replace(/[^\/]*$/, '') + 'rooms' + (/\.html$/.test(root.location.pathname) ? '.html' : '');
  const LOB_MAX = 5;   // rows a tab shows before "All in Rooms"
  const tx = (k, fb) => { try { const g = GifOS.i18n, v = g && g.t('meet.' + k); if (v && v !== 'meet.' + k) return v; } catch (e) {} return fb; };
  const initials = (n) => (String(n || '?').replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2) || '?').toUpperCase();
  const hue = (n) => { let h = 0; for (const ch of String(n || '')) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const lobRow = (av, name, sub, btn) => '<div class="lm-row"><span class="lm-av" aria-hidden="true"' + (av.h == null ? '' : ' style="--h:' + av.h + '"') + '>' + esc(av.t) + '</span>' +
    '<span class="lm-main"><b class="lm-name">' + name + '</b><span class="lm-sub">' + sub + '</span></span>' + btn + '</div>';
  let lobPeople = [], modelAsked = false;
  function paintLobby() {
    const box = $('lob-myroom'), ppl = $('lob-people'), RM = GifOS.roomsModel; if (!box || !ppl || !MR()) return;
    // The model is the lobby's only: a page that opens straight into a meeting never loads it.
    if (!RM) { if (!modelAsked) { modelAsked = true; const s = doc.createElement('script'); s.src = 'js/rooms-model.js'; s.onload = paintLobby; doc.head.appendChild(s); } return; }
    const m = RM.read(), list = RM.people(m), missed = RM.missed(m, list);
    const url = (x) => esc(roomUrl(x.room, x.v)), all = esc(roomsUrl());
    const open = (x, id) => '<button type="button" class="lm-go"' + (id ? ' id="' + id + '"' : '') + ' data-url="' + url(x) + '">' + esc(tx('lobOpenGo', 'Open')) + '</button>';

    let note = ''; try { note = root.sessionStorage.getItem('gifos_mr_notice') || ''; root.sessionStorage.removeItem('gifos_mr_notice'); } catch (e) {}
    const nb = $('lob-notice'); if (nb && note) { nb.innerHTML = '<div class="mr-missed" id="mr-notice">' + esc(note) + '</div>'; nb.hidden = false; }

    // Rooms
    let h = m.mine
      ? lobRow({ t: '⌂' }, esc(tx('lobMyRoom', 'My personal room')), esc(m.mine.room), open(m.mine, 'mr-mine-open'))
      : lobRow({ t: '⌂' }, esc(tx('lobMyRoom', 'My personal room')), esc(tx('lobMyRoomNone', 'Your own address, if you choose to share it.')), '<a class="lm-go" id="mr-mine-make" href="' + all + '">' + esc(tx('lobMyRoomMake', 'Make it')) + '</a>');
    const places = m.loose.map((p) => ({ x: p, name: p.name || (p.pubs.length > 1 ? 'Private room, ' + (p.pubs.length + 1) + ' people' : 'Our private room'), sub: p.pubs.length > 1 ? 'Private room, ' + (p.pubs.length + 1) + ' people' : 'Our private room' }))
      .concat(m.hosted.map((x) => ({ x, name: x.room, sub: tx('lobHostedSub', 'You host this room') })));
    for (const r of places.slice(0, LOB_MAX)) h += lobRow({ t: initials(r.name), h: hue(r.name) }, esc(r.name), esc(r.sub), open(r.x));
    h += '<a class="lm-all" id="mr-rooms" href="' + all + '">' + esc(places.length > LOB_MAX ? tx('lobRoomsAllN', 'All {n} rooms, cards and ringing').replace('{n}', places.length + (m.mine ? 1 : 0)) : tx('lobRoomsAll', 'All rooms, cards and ringing')) + '</a>';
    if (canSchedule()) h += '<button type="button" class="lm-all" id="mr-sched">' + esc(schedLabel()) + '</button>';
    if (box.getAttribute('data-h') !== h) { box.setAttribute('data-h', h); box.innerHTML = h; }

    // Contacts
    const rang = new Set(missed.map((x) => x.who).filter(Boolean));
    lobPeople = list.filter((p) => rang.has(p)).concat(list.filter((p) => !rang.has(p))).slice(0, LOB_MAX);   // who rang comes first
    const lost = missed.filter((x) => !x.who).length;
    let c = '';
    lobPeople.forEach((p, i) => {
      const mis = missed.find((x) => x.who === p);
      c += lobRow({ t: initials(p.name), h: hue(p.name) }, esc(p.name) + (p.ok ? ' <i class="lm-ok" title="Confirmed contact">✓</i>' : ''),
        (mis ? '<span class="lm-missed">' + esc(tx('lobMissedAt', 'Missed call')) + ' ' + esc(timeOf(mis.at)) + '</span>' : esc(p.pending ? tx('lobPending', 'You’ll be connected the next time they’re online') : p.kind === 'p' || p.pair ? tx('lobOurRoom', 'Our private room') : tx('lobCardRoom', 'A card to their room'))),
        '<button type="button" class="lm-go" data-call="' + i + '">' + esc(mis ? tx('lobCallBack', 'Call back') : p.pending ? tx('lobConnect', 'Connect') : tx('lobCall', 'Call')) + '</button>');
    });
    if (!list.length) c += '<p class="lob-quiet lm-empty" id="mr-people-empty">' + esc(tx('lobNoPeople', 'No contacts yet. Send someone an invite link: once they open it, you can call each other from here.')) + '</p>';
    if (lost) c += '<a class="lm-line" id="mr-missed-more" href="' + all + '">' + esc((lost === 1 ? tx('lobMissedOne', '1 missed call from someone else') : tx('lobMissedMore', '{n} missed calls from other people').replace('{n}', lost))) + '</a>';
    c += '<a class="lm-all" id="mr-people-all" href="' + all + (list.length > LOB_MAX ? '' : '#invite') + '">' + esc(list.length > LOB_MAX ? tx('lobPeopleAllN', 'All {n} contacts').replace('{n}', list.length) : tx('lobPeopleAdd', 'Add someone')) + '</a>';
    if (ppl.getAttribute('data-h') !== c) {
      ppl.setAttribute('data-h', c); ppl.innerHTML = c;
      ppl.querySelectorAll('[data-call]').forEach((b) => { b.onclick = async () => { const p = lobPeople[+b.getAttribute('data-call')]; b.disabled = true; const pressed = p && p.kind === 'p' ? await RM.pressFirst(p) : false; const to = RM.ring(p, pressed); if (to) openRoom(to.room, to.v); }; });
    }
    const badge = $('lob-contacts-badge');
    if (badge) { badge.hidden = !missed.length; badge.setAttribute('aria-label', missed.length ? missed.length + ' missed' : ''); }   // a dot on the tab; the calls are listed inside
    { const sb = $('mr-sched'); if (sb) sb.onclick = () => scheduleHere(); }
  }
  const canSchedule = () => !!(GifOS.calendarBridge && GifOS.calendarBridge.scheduleShown && GifOS.calendarBridge.scheduleShown());
  function schedLabel() {
    try { if (GifOS.i18n && GifOS.i18n.has && GifOS.i18n.has('meet.calSchedule')) return GifOS.i18n.t('meet.calSchedule'); } catch (e) {}
    return 'Schedule';
  }
  // The room this page is in, handed to Calendar as a draft, then Calendar opens.
  function scheduleHere() {
    const L = LINKS(); const B = GifOS.calendarBridge; if (!L || !B) return;
    const r = L.read(root.location.pathname, root.location.search, root.location.hash);
    if (!r || !r.room) return;
    const link = root.location.origin + '/meet#' + L.hash({ room: r.room, v: r.v || '' });
    B.setDraft({ title: r.room, link, room: r.room, v: r.v || '', mode: r.v ? 'hosted' : 'open' });
    B.openCalendar();
  }

  function wire() {
    const on = (id, f) => { const el = $(id); if (el) el.onclick = f; };
    on('mr-answer', () => { if (ringing && part) part.answer(ringing.pid); ringing = null; ringStop(); show($('mr-ring'), false); paint(); });
    on('mr-decline', () => { if (ringing && part) part.decline(ringing.pid); ringing = null; ringStop(); show($('mr-ring'), false); paint(); });
    on('mr-swap-no', () => { if (swapOffer && part) part.swapNo(swapOffer.sid); swapOffer = null; show($('mr-swap'), false); });
    on('mr-swap-yes', async () => {
      const o = swapOffer; swapOffer = null; show($('mr-swap'), false); if (!o || !part) return;
      await part.swapSave(o.sid, $('mr-swap-name').value.trim() || o.name, !!($('mr-swap-share').checked && MR().mine())).catch(() => false);
    });
    on('mr-offer-no', () => { offer = null; show($('mr-offer'), false); });
    on('mr-offer-yes', () => {
      if (offer) { const name = $('mr-offer-name').value.trim() || offer.card.room; if (part) part.save(offer.card, name); else MR().keep(Object.assign({}, offer.card, { name })); }
      offer = null; show($('mr-offer'), false); paint();
    });
    on('mr-make-close', () => show($('mr-make'), false));
    on('mr-make-go', () => {
      if (!$('mr-make-out').hidden) { try { root.navigator.clipboard.writeText($('mr-make-link').value); } catch (e) {} $('mr-make-go').textContent = 'Copied'; return; }
      makeLink().then(() => { $('mr-make-go').textContent = 'Copy link'; }, () => {});
    });
    on('mr-bar-act', () => { if (barAct) barAct(); });
    on('mr-bar-x', () => { if (offerUp) offerNo(); ownNote = ''; barShut = true; bar(''); });
    // "Invite a contact" in the meeting's Invite menu: ring a contact's room with my card for it, naming this meeting.
    const copy = $('copy');
    if (copy && canSchedule() && !$('mr-share-sched')) {
      const s = doc.createElement('button'); s.type = 'button'; s.id = 'mr-share-sched'; s.textContent = schedLabel();
      s.onclick = () => scheduleHere();
      copy.parentNode.insertBefore(s, copy.nextSibling);
    }
    const inv = $('inv-modal');
    if (inv && root.MutationObserver) new root.MutationObserver(() => {
      const acts = $('inv-actions');
      if (inv.style.display === 'none' || !acts) return;
      if (canSchedule() && !$('mr-inv-sched')) {
        const s = doc.createElement('button'); s.type = 'button'; s.id = 'mr-inv-sched'; s.className = 'appear-secondary'; s.textContent = schedLabel();
        s.onclick = () => { inv.style.display = 'none'; scheduleHere(); };
        acts.insertBefore(s, acts.firstChild);
      }
      // A person to call is a private-room contact (a swap, an invite) as well as a card contact: the picker lists both.
      if ($('mr-inv-contact') || !MR() || !(MR().contacts().length || MR().privates().some((x) => x.pubs.length === 1))) return;
      const b = doc.createElement('button'); b.type = 'button'; b.id = 'mr-inv-contact'; b.className = 'appear-secondary'; b.textContent = 'Call a contact…';
      b.onclick = () => { inv.style.display = 'none'; openPick(); };
      acts.insertBefore(b, acts.firstChild);
    }).observe(inv, { attributes: true, attributeFilter: ['style'] });
    on('mr-pick-close', () => show($('mr-pick'), false));
    on('mr-pask-no', () => { if (pask && part) part.privateNo(pask.pid); pask = null; show($('mr-pask'), false); });
    on('mr-pask-yes', async () => {
      const a = pask; pask = null; show($('mr-pask'), false); if (!a || !part) return;
      // Join is also the swap: a card they handed me with the ask is kept under their name.
      if (offer && offer.card) { part.save(offer.card, $('mr-offer-name').value.trim() || a.name); offer = null; show($('mr-offer'), false); }
      bar('Going to your private room with ' + a.name + '…', null, '', false);
      await part.privateJoin(a.pid, a.name).catch(() => false);
    });
    const who = $('who-modal');
    if (who && root.MutationObserver) new root.MutationObserver(() => { if (who.style.display === 'flex') { try { stampPeoplePrivate(); } catch (e) {} } })
      .observe(who, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true });
    // HANG-UP IN A PRIVATE ROOM: the left screen is "Call ended" with Call again, and this page stands by from now on.
    const lm = $('left-modal');
    if (lm && root.MutationObserver) new root.MutationObserver(() => { try { callEnded(); } catch (e) {} }).observe(lm, { attributes: true, attributeFilter: ['style'] });
    // The leave question asks for the card back too, while the other side is still here to take it.
    const ask = $('leave-ask');
    if (ask && root.MutationObserver) new root.MutationObserver(() => {
      if (ask.style.display === 'none' || !part) return;
      const st = part.state(), host = part.hostIds()[0], note = $('leave-ask-note');
      if (!note || !st.call || st.call.state !== 'answered' || !MR().mine() || !host || part.gaveTo(host)) return;
      note.hidden = false; note.innerHTML = '';
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'lob-text'; b.textContent = 'Give ' + st.call.label + ' your card first';
      b.onclick = async () => { await giveBack(host, st.call.label); note.textContent = 'Card given.'; };
      note.appendChild(b);
    }).observe(ask, { attributes: true, attributeFilter: ['style'] });
  }

  // The dialogs and the bar are this part's own: made once, at start (js/dialog.js shapes them as they arrive).
  const MARKUP = `
  <div class="name-modal" role="alertdialog" aria-modal="true" id="mr-ring" aria-labelledby="mr-ring-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-ring-title">Someone is calling</h3>
      <p id="mr-ring-note">They have a card to your room. Answering turns your mic on; your camera stays off.</p>
      <button id="mr-decline" type="button">Decline</button>
      <button id="mr-answer" type="button">Answer</button>
    </div>
  </div>
  <div class="name-modal" role="dialog" aria-modal="true" id="mr-offer" aria-labelledby="mr-offer-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-offer-title">Save this card?</h3>
      <p id="mr-offer-note">With it you can call this room from your Contacts.</p>
      <label class="lob-pwlab" for="mr-offer-name">Name in your Contacts</label>
      <input id="mr-offer-name" maxlength="40" autocomplete="off">
      <button id="mr-offer-no" type="button">Not now</button>
      <button id="mr-offer-yes" type="button">Save</button>
    </div>
  </div>
  <div class="name-modal" role="dialog" aria-modal="true" id="mr-make" aria-labelledby="mr-make-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-make-title">Give someone a card</h3>
      <p id="mr-make-note">A card lets one person call your room. Write who it is for: it is shown when they call.</p>
      <div id="mr-make-me-box" style="display:none"><label class="lob-pwlab" for="mr-make-me">Your name, as your contacts see it</label>
      <input id="mr-make-me" autocomplete="name"></div>
      <div id="mr-make-who"></div>
      <label class="mr-share"><input type="checkbox" id="mr-make-share"> Also share my personal room</label>
      <label class="lob-pwlab" for="mr-make-label" id="mr-make-lab">Who is it for?</label>
      <input id="mr-make-label" maxlength="40" autocomplete="off">
      <div id="mr-make-out" hidden><input id="mr-make-link" readonly aria-label="Card link"><div id="mr-make-qr" class="mr-qr"></div></div>
      <button id="mr-make-close" type="button">Close</button>
      <button id="mr-make-go" type="button">Make card</button>
    </div>
  </div>
  <div class="name-modal" role="dialog" aria-modal="true" id="mr-pick" aria-labelledby="mr-pick-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-pick-title">Call a contact…</h3>
      <p id="mr-pick-note">Pick people. A private room is just for them; each one’s room rings and Join brings them in.</p>
      <div id="mr-pick-list"></div>
      <button id="mr-pick-close" type="button">Close</button>
      <button id="mr-pick-here" type="button">Into this meeting</button>
      <button id="mr-pick-priv" type="button">Private room</button>
    </div>
  </div>
  <div class="name-modal" role="dialog" aria-modal="true" id="mr-swap" aria-labelledby="mr-swap-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-swap-title">Swap cards</h3>
      <p id="mr-swap-note"></p>
      <label class="lob-pwlab" for="mr-swap-name">Name in your Contacts</label>
      <input id="mr-swap-name" maxlength="40" autocomplete="off">
      <label class="mr-share"><input type="checkbox" id="mr-swap-share"> Also share my personal room</label>
      <button id="mr-swap-no" type="button">Not now</button>
      <button id="mr-swap-yes" type="button">Save</button>
    </div>
  </div>
  <div class="name-modal" role="alertdialog" aria-modal="true" id="mr-pask" aria-labelledby="mr-pask-title" style="display:none">
    <div class="name-box">
      <h3 id="mr-pask-title">Private room</h3>
      <p id="mr-pask-note"></p>
      <button id="mr-pask-no" type="button">Not now</button>
      <button id="mr-pask-yes" type="button">Join</button>
    </div>
  </div>
  <div id="mr-bar" class="mr-bar" role="status" aria-live="polite" hidden><span id="mr-bar-text"></span><button id="mr-bar-act" type="button" hidden></button><button id="mr-bar-x" type="button" class="mr-x" aria-label="Close" hidden>✕</button></div>`;
  function build() {
    if ($('mr-bar')) return;
    const box = doc.createElement('div'); box.innerHTML = MARKUP;
    while (box.firstChild) doc.body.appendChild(box.firstChild);
  }
  function start() {
    try { if (root.frameElement && (root.frameElement.getAttribute('data-mr-listen') === '1' || root.frameElement.hasAttribute('data-ring-door'))) return; } catch (e) {}   // a hidden door: no view
    build();
    wire();
    // The lobby: a page with no room in its address.
    const here = LINKS() ? LINKS().read(root.location.pathname, '', root.location.hash) : { room: '' };
    if (!here.room) {
      paintLobby();   // "Ring me on this device" stands by from any GifOS tab (js/ring-standby.js): the lobby never jumps into a room
      root.addEventListener('storage', (e) => { if (e.key && e.key.indexOf('gifos_') === 0) paintLobby(); });
      return;
    }
    // A meeting: wait for the core's part, then paint from it.
    const look = root.setInterval(() => {
      const p = MR() && MR().live;
      if (!p) return;
      root.clearInterval(look);
      part = p; part.on(onEvent);
      root.setInterval(paint, T().MYROOM_TICK_MS);
      paint();
    }, T().MYROOM_TICK_MS || 1000);
  }
  // DEBUG=on only: a test reads the part's state and the bar's words.
  const debugOn = () => { try { const D = GifOS.debugLog; if (D && D.pageWants) return !!D.pageWants().on; } catch (e) {} try { return /(?:^|[#&?])debug=(?:on|1|true)/i.test(root.location.hash + root.location.search) || root.sessionStorage.getItem('gifos_debug') === '1'; } catch (e) { return false; } };
  try { if (debugOn()) root.__mrState = () => ({ part: part ? part.state() : null, bar: $('mr-bar') && !$('mr-bar').hidden ? $('mr-bar-text').textContent : '', ring: !!ringing, ringTitle: $('mr-ring-title') ? $('mr-ring-title').textContent : '', offer: $('mr-offer') && $('mr-offer').style.display !== 'none' ? $('mr-offer-title').textContent : '', ringTone: !!ringTimer, pask: $('mr-pask') && $('mr-pask').style.display !== 'none' ? $('mr-pask-title').textContent : '', swap: $('mr-swap') && $('mr-swap').style.display !== 'none' ? $('mr-swap-title').textContent : '', outs: Array.from(outs, ([k, o]) => ({ via: k, state: o.state, done: !!o.done, part: o.part ? o.part.state() : null })) }); } catch (e) {}
  const go = () => { try { start(); } catch (e) { root.__mrErr = String(e && e.stack || e); try { console.error('my room view: ' + root.__mrErr); } catch (x) {} } };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', go); else go();
})(typeof window !== 'undefined' ? window : globalThis);
