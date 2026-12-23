/*
 * rooms-model.js — what this device keeps, read ONE way. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE MODEL for every screen that shows Meet / Rooms / Contacts: the Meeting lobby's Rooms and Contacts tabs
 * (js/core/view/myroom.js), the Rooms app (js/rooms.js) and the Home views (js/home-view.js). It decides no rule and
 * stores nothing: the records, cards and keys are My Room's (js/meet-myroom.js, GifOS.meetMyRoom, device storage only).
 *
 *   ROOMS     places that are mine: my personal room, the private rooms that are not one person (groups, an old pair
 *             room with no card), and the other rooms whose host key this device holds.
 *   CONTACTS  people: a contact IS our private room (one other person, my own member key for it), or a card to their
 *             room. A missed call belongs to the person who rang.
 *
 *   read()            { mine, ours:[{p, card}], cards:[{c, pair}], loose, hosted, missed, issued }
 *   people(m, w)      the contacts as one list (w: the caller's word for a contact with no name), most recently used first:
 *                     { kind:'p'|'c', key, name, room, v, last, ok, shared, pair, pending } (pending: an invite I opened,
 *                     not connected yet: opening their room knocks with it)
 *   missed(m, list)   the missed calls, newest first: { label, name, at, who } (who: the person to call back, or null)
 *   pressFirst(rec)   rings the Doorbell for a call from the page where Call was tapped (before it moves to the room)
 *   ring(p)           leaves the hand-off notes a call to person p needs (the meeting page reads them) and returns
 *                     { room, v } to open. A private room is entered with mic and camera off until it is answered.
 *   callRoom(rec)     the same for a private room (ours, or a group's): the room opens, and from there one ring session
 *                     per person knocks at their bell tower (gifos_mr_ring; docs/myroom.md "A call").
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  const MR = () => GifOS.meetMyRoom;
  // A ring's label carries the caller-ID mark ("Bob ✓", "Bob (card)"); the person is the name before it.
  const bareName = (label) => String(label || '').replace(/\s*(✓|\(card\))\s*$/, '');

  function read() {
    const M = MR(); if (!M) return { mine: null, ours: [], cards: [], loose: [], hosted: [], missed: [], issued: [] };
    const mine = M.mine(), privs = M.privates();
    // A contact is our private room: one other person, my own member key for it (made at the swap).
    const ours = privs.filter((x) => x.pubs.length === 1 && x.me).map((p) => ({ p, card: M.cardIn(p) }));
    const viaPriv = new Set(ours.filter((x) => x.card).map((x) => M.roomKey(x.card.room, x.card.v)));   // shown with our private room
    // A card to someone's room with no private room of ours (a card link, or from before the swap made one).
    // A card to a room this device hosts is my own card (an invite of mine I opened myself): nobody to call.
    const own = new Set(M.hosted().map((h) => M.roomKey(h.room, h.v)));
    const cards = M.contacts().filter((c) => !viaPriv.has(M.roomKey(c.room, c.v)) && !own.has(M.roomKey(c.room, c.v))).map((c) => {
      const pub = M.contactPub(c);
      return { c, pair: pub ? M.pairWith(pub) : null };
    });
    const oursK = new Set(ours.map((x) => M.roomKey(x.p.room, x.p.v)));
    const pairedK = new Set(cards.filter((x) => x.pair).map((x) => M.roomKey(x.pair.room, x.pair.v)));
    const loose = privs.filter((p) => !oursK.has(M.roomKey(p.room, p.v)) && !pairedK.has(M.roomKey(p.room, p.v)));   // groups, an old pair room with no card
    const taken = new Set(privs.map((p) => M.roomKey(p.room, p.v)));
    if (mine) taken.add(M.roomKey(mine.room, mine.v));
    for (const f of M.freshCalls ? M.freshCalls() : []) taken.add(M.roomKey(f.room, f.v));   // a room made for one call is not a room I keep
    const hosted = M.hosted().filter((h) => !taken.has(M.roomKey(h.room, h.v)));
    return { mine, ours, cards, loose, hosted, missed: M.missed(), issued: M.issued().filter((x) => mine && M.roomKey(x.room, x.v) === M.roomKey(mine.room, mine.v)) };
  }

  function people(m, noName) {
    const M = MR(); if (!M) return [];
    const list = m.ours.map((x) => ({ kind: 'p', key: M.roomKey(x.p.room, x.p.v), name: x.p.name || noName || 'Contact', room: x.p.room, v: x.p.v, last: x.p.last || x.p.at || 0, ok: true, shared: !!x.card, pair: null }));
    for (const x of m.cards) list.push({ kind: 'c', key: M.roomKey(x.c.room, x.c.v), name: x.c.name || noName || 'Contact', room: x.c.room, v: x.c.v, last: x.c.at || 0, ok: !!x.c.bound, shared: false, pair: x.pair, pending: !!x.c.inv });
    return list.sort((a, b) => b.last - a.last);
  }

  // The private room a missed call is from: the one the ring proved (x.who), or the private room it rang in. Never by
  // name: two contacts may share one, and a rename changes it. A call with neither has no Call back.
  function missedRoom(x) {
    const M = MR(); if (!M || !x) return null;
    const L = GifOS.link, w = x.who && L && L.splitKey ? L.splitKey(String(x.who)) : null;
    return (w && w.room && w.v && M.privFor(w.room, w.v)) || M.privFor(x.room, x.v) || null;
  }
  function missed(m, list, noName) {
    const M = MR(); if (!M) return [];
    return m.missed.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).map((x) => {
      const name = bareName(x.label), pr = missedRoom(x), k = pr ? M.roomKey(pr.room, pr.v) : '';
      const who = (k && list.find((p) => p.kind === 'p' && p.key === k)) || null;
      return { label: x.label || '', name: name || noName || 'Someone', at: x.at, who };
    });
  }

  function ring(p, pressed) {
    const M = MR(); if (!M || !p) return null;
    if (p.kind === 'p') {
      const rec = M.privFor(p.room, p.v); if (rec) return callRoom(rec, pressed);
    } else if (p.pair) {
      // A card to their room: the call rings their personal room, naming our old pair room.
      try { root.localStorage.setItem('gifos_mr_invite.' + p.key, JSON.stringify({ to: p.pair.room + '.' + p.pair.v, go: 1, pv: 1, at: Date.now() })); } catch (e) {}
    }
    return { room: p.room, v: p.v };
  }

  // A call to a private room: I go there (mic and camera off until everyone there proved they belong), and its page rings
  // each person at their bell tower: our room of two names itself; a group's members are the people I know them as
  // (their rooms of two with me). The Doorbell rings whoever no bellman answered for.
  function callRoom(rec, pressed) {
    const M = MR(); if (!M || !rec) return null;
    const to = M.roomKey(rec.room, rec.v), group = rec.pubs.length > 1;
    const who = group ? (rec.set || []).map((k) => M.pairWith(k)).filter(Boolean).map((x) => ({ bt: x.bt || null, via: M.roomKey(x.room, x.v), name: x.name || '' }))
      : [{ bt: rec.bt || null, via: to, name: rec.name || '' }];
    try {
      root.sessionStorage.setItem('gifos_mr_ring', JSON.stringify(Object.assign({ to, pv: 1, gk: group ? 1 : 0, who, at: Date.now() }, pressed ? { pressed: 1 } : {})));
      root.sessionStorage.setItem('gifos_join_av', JSON.stringify({ v: 1, cam: false, mic: false, at: Date.now() })); root.sessionStorage.setItem('gifos_mr_mic', to);
      // A call is placed by a person this device already knows by name: the room does not ask "how you'll appear" again.
      if (root.localStorage.getItem('gifos_name')) { root.sessionStorage.setItem('gifos_appear_ok', '1'); root.sessionStorage.setItem('gifos_appeared', '1'); }
    } catch (e) {}
    return { room: rec.room, v: rec.v };
  }

  // pressFirst(rec): a call's Doorbell press made on the page where the Call was tapped, before it moves to the room (the
  // room's page loads in a second or two and would press only then). Resolves true when the Doorbell was rung; the
  // room's page is told (gifos_mr_ring.pressed) and does not press again. A page that cannot wait calls callRoom only.
  async function pressFirst(rec) {
    const M = MR(), B = GifOS.bell;
    if (rec && rec.kind === 'p' && M) rec = M.privFor(rec.room, rec.v);   // a person from people(): their room of two if (!M || !rec || !B || !B.heldFor || !B.heldFor(rec.room, rec.v) || rec.pubs.length !== 1) return false;
    try { const r = await B.press(rec.room, rec.v, rec.name || '', ''); return r === 'sent' || r === true; } catch (e) { return false; }
  }
  GifOS.roomsModel = { read, people, missed, missedRoom, ring, callRoom, pressFirst, bareName };
})(typeof window !== 'undefined' ? window : globalThis);
