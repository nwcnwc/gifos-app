/*
 * gifos-grants.js — the permission lists of data providers (docs: Data providers).
 * Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ONE CONCEPT: an app that owns data about you (Me & My Contacts: who you are and who you know; a calendar: your days)
 * keeps a list of what it will give out and to which apps. You grant and take back the entries; the OS checks the
 * list before a request ever reaches the provider.
 *
 *   list      { v:1, list: { <provider>: { <kind>: { <consumer>: { level, name, at } } } } } under gifos_grants (this
 *             device: it is about the apps installed here). provider: 'system:<role>' for the OS's own providers,
 *             'app:<appId>@<fileId>' for a provider app. consumer: the key the OS made for the asking app at mount
 *             (its verified signer + appId, or a hash of its code), never anything the app says about itself.
 *   level     'always' answered without asking until taken back; 'ask' asked each time; 'never' refused without asking.
 *             No entry: asked. "Just this once" is an answer, never an entry.
 *   decide()  the broker's whole rule for one request, pure, so it is the same everywhere and can be read in one place.
 *
 * Attaches to GifOS.grants; require()-able for tools.
 * Layer: Core.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.grants) return;

  const KEY = 'gifos_grants';
  // The fixed vocabulary. Kinds are what a list grants; nobody outside the OS adds one.
  const ROLES = Object.freeze({
    identity: Object.freeze(['name', 'avatar']),
    contacts: Object.freeze(['pick', 'send']),
    calendar: Object.freeze(['freebusy', 'events', 'add']),
  });
  const LEVELS = ['always', 'ask', 'never'];
  const MAX_CONSUMERS = 400;   // per provider and kind: a list a person can still read

  let storeRef = null;
  const ls = () => { if (storeRef) return storeRef; try { return root.localStorage || null; } catch (e) { return null; } };
  function useStore(s) { storeRef = s || null; }
  const okKind = (role, kind) => !!(ROLES[role] && ROLES[role].indexOf(kind) >= 0);
  const okId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[\u0000-\u001f]/.test(s);

  function read() {
    const s = ls(); let doc = null;
    try { doc = s ? JSON.parse(s.getItem(KEY) || 'null') : null; } catch (e) { doc = null; }
    if (!doc || doc.v !== 1 || !doc.list || typeof doc.list !== 'object') doc = { v: 1, list: {} };
    return doc;
  }
  const listeners = [];
  function write(doc) {
    const s = ls(); if (!s) return false;
    try { s.setItem(KEY, JSON.stringify(doc)); } catch (e) { return false; }
    for (const f of listeners.slice()) { try { f(); } catch (e) {} }
    return true;
  }

  function level(provider, kind, consumer) {
    const e = ((read().list[provider] || {})[kind] || {})[consumer];
    return e && LEVELS.indexOf(e.level) >= 0 ? e.level : '';
  }
  // level '' removes the entry (back to "asked").
  function set(provider, kind, consumer, lvl, name, appId) {
    if (!okId(provider) || !okId(kind) || !okId(consumer)) return false;
    if (lvl && LEVELS.indexOf(lvl) < 0) return false;
    const doc = read();
    const byKind = (doc.list[provider] = doc.list[provider] || {});
    const byCon = (byKind[kind] = byKind[kind] || {});
    if (!lvl) delete byCon[consumer];
    else {
      const was = byCon[consumer] || {};
      // appId is the app's own word: shown beside the name, never used to decide.
      byCon[consumer] = { level: lvl, name: String(name || was.name || '').slice(0, 80), appId: String(appId || was.appId || '').slice(0, 80), at: Date.now() };
      const ids = Object.keys(byCon);
      if (ids.length > MAX_CONSUMERS) { ids.sort((a, b) => (byCon[a].at || 0) - (byCon[b].at || 0)); for (const id of ids.slice(0, ids.length - MAX_CONSUMERS)) delete byCon[id]; }
    }
    if (!Object.keys(byCon).length) delete byKind[kind];
    if (!Object.keys(byKind).length) delete doc.list[provider];
    return write(doc);
  }
  // Take back what one app may have from one provider: every kind, or one.
  function revoke(provider, consumer, kind) {
    const doc = read(); const byKind = doc.list[provider]; if (!byKind) return false;
    for (const k of Object.keys(byKind)) { if (kind && k !== kind) continue; delete byKind[k][consumer]; if (!Object.keys(byKind[k]).length) delete byKind[k]; }
    if (!Object.keys(byKind).length) delete doc.list[provider];
    return write(doc);
  }
  function entries(provider) {
    const doc = read(), out = [];
    for (const p of Object.keys(doc.list)) {
      if (provider ? p !== provider : p === AB) continue;   // abilities are answered on the app's own sheet, not in the data lists
      for (const k of Object.keys(doc.list[p])) for (const c of Object.keys(doc.list[p][k])) {
        const e = doc.list[p][k][c]; out.push({ provider: p, kind: k, consumer: c, name: e.name || '', appId: e.appId || '', level: e.level, at: e.at || 0 });
      }
    }
    return out.sort((a, b) => (a.name || a.consumer).localeCompare(b.name || b.consumer) || a.kind.localeCompare(b.kind));
  }

  /*
   * decide(q) -> { go: 'serve' | 'ask' | 'refuse', why }
   *   q.role, q.kind       what is asked for
   *   q.declared           the asking app's manifest declares this ability (it shows on its Abilities sheet)
   *   q.optedOut           the person switched that ability off for the app
   *   q.provider           { recognised, networky } of the provider that would answer, or null when none can
   *   q.level              the provider's list entry for this consumer and kind ('' when none)
   *   q.inMeeting          the app runs inside a meeting (its room already shows the person's name and picture)
   * The order is the rule: the app must have said it wants this; the person must not have turned it off; a provider
   * must be there, recognised and network-less; then the list decides, and with no entry the person is asked. A pick
   * is always the person's choice (the picker IS the ask), so only 'never' answers it without them.
   */
  function decide(q) {
    q = q || {};
    if (!okKind(q.role, q.kind)) return { go: 'refuse', why: 'unknown' };
    if (!q.declared) return { go: 'refuse', why: 'undeclared' };
    if (q.optedOut) return { go: 'refuse', why: 'off' };
    if (!q.provider) return { go: 'refuse', why: 'no-provider' };
    if (!q.provider.recognised) return { go: 'refuse', why: 'not-recognised' };
    if (q.provider.networky) return { go: 'refuse', why: 'networky' };
    if (q.role === 'identity' && q.inMeeting) return { go: 'serve', why: 'meeting' };
    if (q.level === 'never') return { go: 'refuse', why: 'denied' };
    if (q.kind === 'pick') return { go: 'ask', why: 'pick' };
    if (q.level === 'always') return { go: 'serve', why: 'granted' };
    return { go: 'ask', why: q.level === 'ask' ? 'each-time' : 'new' };
  }

  // ---- ABILITIES: what an app may do on this device ----------------------------------------------------------------
  // ONE GATE. Every ability an app's manifest can name goes through ability() (runtime.js abilityOn hands it the
  // mounted app), and the answers are entries on this same list: provider 'system:abilities', kind = the ability,
  // consumer = the app's unfakeable key. They are shown and changed on one sheet (js/gifos-perms.js).
  //   entry     { level, items, no, name, appId, at }. always / never: this person's answer. seen: the sheet was shown
  //             and closed with no answer. items: what the app asked for when it was answered (AI types, accounts, web
  //             sites), so an app that later asks for more is asked again. no: web sites switched off one by one.
  //   declared  is this app asking for it. `sheet`: it has a row on the sheet.
  //   start     what holds while there is no answer, for an app that came from somebody else (a room or a link):
  //             '' nothing until they say yes; 'inside' works (it never leaves the app's own frame); 'asks' works
  //             (GifOS shows its own question each time it is used); 'room' the meeting asks its guests itself.
  //             An app this person installed, or was given with GifOS, starts with everything it declares.
  //   frame     given to the app's frame when it loads, so a new yes loads the app once more.
  const caps = (m) => (m && m.capabilities && typeof m.capabilities === 'object' ? m.capabilities : {});
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []);
  const named = (k) => (m) => !!caps(m)[k];
  const pins = (m) => (m && Array.isArray(m.assets) ? m.assets.filter((a) => a && a.optional) : []);
  const ABILITIES = Object.freeze({
    microphone: { declared: named('microphone') }, camera: { declared: named('camera') },
    motion: { declared: named('motion'), frame: true },
    ai: { declared: named('ai') }, api: { declared: (m) => list(caps(m).api).length > 0 }, agent: { declared: named('agent'), frame: true },
    wasm: { declared: named('wasm'), start: 'inside', frame: true }, gpu: { declared: named('gpu'), start: 'inside', frame: true },
    pointer: { declared: named('pointer'), frame: true }, fullscreen: { declared: named('fullscreen'), frame: true },
    links: { declared: named('links'), frame: true },
    network: { declared: (m) => list(caps(m).network).length > 0 }, pool: { declared: (m) => list(caps(m).pool).length > 0 },
    pay: { declared: named('pay'), start: 'asks' },
    assets: { declared: (m) => named('assets')(m) || pins(m).length > 0 },
    meet: { declared: named('meet') }, remote: { declared: named('remote') }, stage: { declared: named('stage'), start: 'room' },
    // a capture app files what it captures; an app of this person's own may save a picture it made without naming it
    library: { declared: (m) => named('library')(m) || named('camera')(m) || named('microphone')(m), ownUnnamed: true },
    rooms: { declared: named('rooms') }, alarms: { declared: named('alarms') },
    contacts: { declared: named('contacts'), start: 'asks' }, calendar: { declared: named('calendar'), start: 'asks' },
    identity: { declared: () => true, start: 'asks' },
    handoff: { declared: (m) => !!(m && m.handoff && (list(m.handoff.offers).length || list(m.handoff.takes).length)) },
    remoteAware: { declared: named('remoteAware') },
  });
  const AB = 'system:abilities';
  const row = (cap) => (Object.prototype.hasOwnProperty.call(ABILITIES, cap) ? ABILITIES[cap] : null);
  const declared = (m, cap) => { const r = row(cap); return !!r && r.declared(m); };
  const itemsOf = (m, cap) => (cap === 'handoff' ? list(m.handoff.offers).map((x) => 'offers ' + x).concat(list(m.handoff.takes).map((x) => 'takes ' + x)) : list(caps(m)[cap]));
  const abilityEntry = (key, cap) => ((read().list[AB] || {})[cap] || {})[key] || null;
  // The answer as it stands for what the app asks now: 'always' | 'never' | 'seen' | '' (none, or it asks for more than was answered).
  function abilityAnswer(m, cap, key) {
    const e = key ? abilityEntry(key, cap) : null;
    if (!e) return '';
    if (e.level === 'never') return 'never';
    const had = Array.isArray(e.items) ? e.items : [];
    if (caps(m)[cap] === true && had.length) return '';   // from a list to "any"
    return !had.length || itemsOf(m, cap).every((x) => had.indexOf(x) >= 0) ? e.level : '';
  }
  /*
   * ability(manifest, cap, who) -> may this app use it now. who: { key, own, guest } of the mount (runtime.js), or null.
   * The order is the rule: the app declares it; a No is a No; a yes that covers what it asks now is a yes; with no
   * answer an app of this person's own may, and an app from somebody else may only what `start` says.
   */
  function ability(m, cap, who) {
    const r = row(cap);
    if (!declared(m, cap) && !(r && r.ownUnnamed && who && who.own)) return false;
    const a = who ? abilityAnswer(m, cap, who.key) : '';
    if (a === 'never') return false;
    if (a === 'always') return true;
    if (who && who.own && who.key) return true;
    return r.start === 'inside' || (!!(who && who.key) && (r.start === 'asks' || (r.start === 'room' && who.guest === true)));
  }
  // Write answers: changes { <ability>: { level, items, no } | null (no answer again) }. A No is never dropped to make room.
  function setAbilities(key, changes, about) {
    if (!okId(key)) return false;
    const doc = read(), by = (doc.list[AB] = doc.list[AB] || {});
    for (const cap of Object.keys(changes)) {
      if (!row(cap)) continue;
      const c = changes[cap], at = (by[cap] = by[cap] || {});
      if (!c) { delete at[key]; if (!Object.keys(at).length) delete by[cap]; continue; }
      at[key] = { level: c.level, items: list(c.items), name: String((about && about.name) || '').slice(0, 80), appId: String((about && about.appId) || '').slice(0, 80), at: c.at || Date.now() };
      if (list(c.no).length) at[key].no = list(c.no);
      const ids = Object.keys(at).filter((k) => k !== key && at[k].level !== 'never');
      if (Object.keys(at).length > MAX_CONSUMERS && ids.length) { ids.sort((a, b) => ((at[a].level === 'seen' ? 0 : 1) - (at[b].level === 'seen' ? 0 : 1)) || (at[a].at || 0) - (at[b].at || 0)); delete at[ids[0]]; }
    }
    if (!Object.keys(by).length) delete doc.list[AB];
    return write(doc);
  }
  // The same file, new code (an unsigned app that was rebuilt or edited has a new key): its later answers come along. A
  // yes comes only as "seen", so an app from somebody else is asked again.
  function carryAbilities(from, to, about) {
    const ch = {};
    for (const cap of Object.keys(ABILITIES)) {
      const a = abilityEntry(from, cap), b = abilityEntry(to, cap);
      if (a && (!b || (a.at || 0) > (b.at || 0))) ch[cap] = { level: a.level === 'never' ? 'never' : 'seen', items: a.items, no: a.no, at: a.at };
    }
    return Object.keys(ch).length ? setAbilities(to, ch, about) : false;
  }

  GifOS.grants = { ABILITIES, declared, itemsOf, ability, abilityAnswer, abilityEntry, setAbilities, carryAbilities, KEY, ROLES, LEVELS, useStore, read, level, set, revoke, entries, decide, okKind, on: (f) => { listeners.push(f); return () => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GifOS.grants;
})(typeof window !== 'undefined' ? window : globalThis);
