/*
 * Layer: Core.
 * gifos-care.js — care identity on a device: who the staff member is, what their role lets them do, the device lock,
 * and a lost device stopped. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * ON ONLY FOR CARE. It is on where the site is a care organization's own site (GifOS.env.care) or where this device
 * holds a pass carrying a careRole (GifOS.sub CARE line items). Anywhere else every answer here is "no care rule":
 * may() is true, nothing locks, nothing is written, and the product is exactly what it was.
 *
 * NO ACCOUNTS. A staff member is a signed pass the organization mints for one device with its own license key: the role
 * (caregiver | dispatcher | admin), the staff id and name, and the idle-lock minutes are its line items. The device
 * reads them through the subscription code (GifOS.rights.care.staff), checked against the site's pay key like every
 * pass. A patient or family member joins by an invite link with no pass: on a care site that is the visitor role.
 *
 * ROLES. GifOS.sub.careMay(role, act): caregiver and admin record and save; a dispatcher looks in; a visitor only takes
 * part. Every check reads the role, never a plan name.
 *
 * THE LOCK (automatic logoff) IS FOR STAFF DEVICES: a device whose care pass names a staff role (caregiver, dispatcher,
 * admin). A staff device starts locked and locks again after idleLockMin minutes with no touch (5 unless the pass says
 * otherwise), and when its screen stays hidden for CARE_NAV_KEEP_MS, unless it is recording (a recording seat keeps
 * recording behind the lock). Its own navigation (a link, a reload, the meeting page opening) is not a hidden screen:
 * the page that hides hands its unlock to the next page of this device that starts within CARE_NAV_KEEP_MS. Unlocking
 * asks the device's own unlock: a passkey (WebAuthn, the same PRF passkey GifOS.lock uses) or a PIN of 6 or more digits
 * (PBKDF2, checked on the device). The first unlock is set up when the staff pass first arrives. Nothing about the
 * unlock leaves the device.
 * NEVER LOCKED: a resident's device (one holding standingCamera: its camera seat, its "Are you OK?" and its look-in
 * notices must always reach its person), and a family member or patient (the visitor role, with or without a pass).
 * A FRAME NEVER DECIDES THE LOCK: a meeting page inside a page of this site (the Monitor's room frames, run.html#watch=1)
 * is a seat of the page around it, not a screen of its own. It starts no lock and keeps no idle or hidden clock (it gets
 * no touches; its idle clock would lock the device under a person who is busy on the outer page). Its lock is the outer
 * page's: locked exactly while the outer page shows its lock (an unlocked wall's frames are unlocked, a locked wall covers
 * them all), never a lock screen of its own; its touches count as the outer page's.
 *
 * THE MONITOR WALL LOCKS TOO (GifOS.care.wall(true), called by js/monitor.js): the wall is a screen showing rooms, so it
 * locks after WALL idle time with the same lock screen and the same unlock (passkey or PIN) as a staff device, whatever its
 * pass or care site. The idle time is the wall's own setting (5 / 15 / 30 / 60 minutes or never; CARE_WALL_LOCK_MIN
 * unless set) kept on the device. The wall never starts locked (a reload keeps a lock it had), and "never" never locks.
 * The wall's alerts (js/monitor.js) paint above the lock; its room frames follow the wall's lock like any frame.
 *
 * A LOST DEVICE. The organization revokes that device's pass id (the revoked-pass list the payment service, the
 * meeting service and the TURN service read). The payment service then signs no meeting ticket for it and says so
 * (revoked), and the meeting service refuses a revoked care right at the door (close 4021). Hearing either, this device
 * locks; the lock screen then removes the pass, its key and the unlock from this device and says the device was
 * stopped. A new pass minted for the device later starts afresh.
 *
 * VERIFIED STAFF NAMES. A staff seat shows its far seats, on each direct link, its meeting ticket (signed by the
 * organization's key, naming the staff member) and a signature by its pass key over that link's own proof statement.
 * A seat that checks both shows the signed name with a check mark (peerStaff).
 *
 * THE AUDIT LOG. Each act (join, leave, record, view, export, lock, unlock, a failed unlock, a license change) is
 * handed to GifOS.careAudit when it is loaded (js/care-audit.js): append-only, hash-chained, signed, on this device.
 *
 * Logic only: no page element. js/core/view/care.js paints the lock and the staff line and feeds touches and hiding.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.care) return;

  const UNLOCK_KEY = 'gifos-care-unlock';   // {v, kind:'pin', salt, iter, check} | {v, kind:'passkey', meta}: this device's unlock
  const LOCKED_KEY = 'gifos-care-locked';   // '1' while locked: a reload keeps the lock
  const PID_KEY = 'gifos-care-pid';         // the care pass id this device held last (a license change is a change of it)
  const STOPPED_KEY = 'gifos-care-stopped'; // {at, why, pid}: the organization revoked this device's pass
  const TRIES_KEY = 'gifos-care-tries';     // {n, at}: wrong PINs in a row and when the last was (the wait between tries grows with n; it never wipes)
  const KEEP_KEY = 'gifos-care-keep';       // {at}: an unlocked staff page of this device hid at `at` (its own navigation, or a hide not yet long)
  const SEEN_KEY = 'gifos-care-seen';       // {vis, touch}: the newest time ANY unlocked page of this device was on screen / touched
  const PIN_MIN = 6;
  const PIN_RE = /^[0-9]{6,12}$/;
  const PIN_ITER = 600000;                  // as GifOS.lock's passphrase: ~0.3-1 s once per unlock
  const CHECK = 'gifos-care-unlock-v1';
  const SUB = () => GifOS.sub;
  // The care face of the Rights layer (GifOS.rights.care): this device's staff identity, read from its care pass.
  const subs = () => { const c = GifOS.rights && GifOS.rights.care; return c ? { careStaff: c.staff, careWipe: c.wipe, careProof: c.proof, careCheck: c.check } : null; };   // staff() names its care credential by ref (opaque)
  const store = () => { try { return root.localStorage; } catch (e) { return null; } };
  const readJson = (k) => { try { return JSON.parse(store().getItem(k) || 'null'); } catch (e) { return null; } };
  const writeJson = (k, v) => { try { if (v == null) store().removeItem(k); else store().setItem(k, JSON.stringify(v)); } catch (e) {} };
  const b64e = (u) => GifOS.std.b64(u);
  const b64d = (s) => GifOS.std.unb64(s);
  const now = () => Date.now();

  let staffNow = null;        // {role, staffId, staffName, idleLockMin, ref} from the newest live care pass, or null
  let cameraNow = false;      // this device holds standingCamera (a resident's camera device)
  let hiddenSince = 0;        // when this page was last seen hidden while unlocked (0: on screen)
  let readOnce = false;       // staffNow was read at least once
  let lastTouch = now();
  let recordingNow = false;
  let wallNow = false;        // this page is the Monitor wall (GifOS.care.wall): it locks on its own idle setting
  const peers = new Map();    // pid -> {role, staffId, staffName} checked on that seat's own link
  const listeners = new Set();
  const tell = (what) => { for (const f of listeners) { try { f(what); } catch (e) {} } };

  function envCare() { try { return !!(GifOS.env && GifOS.env.care === true); } catch (e) { return false; } }
  // on(): the care rules apply on this device now.
  function on() { return envCare() || !!staffNow || !!readJson(STOPPED_KEY); }
  // role(): this device's role ('visitor' on a care site with no staff pass), or null when care is off.
  function role() { return staffNow ? staffNow.role : on() ? 'visitor' : null; }
  function may(act) { return SUB() ? SUB().careMay(role(), act) : true; }
  const WORDS = {
    record: 'Recording is for caregivers and care admins. Your role here does not record.',
    export: 'Saving recordings, transcripts and files is for caregivers and care admins.',
  };
  function refusal(act) { return WORDS[act] || 'Your role here does not allow this.'; }
  // allow(act, what) -> null when this device may do act now (the act is written to the audit log), else the words that
  // say why not (the refusal is written too). what: the thing acted on ('recording', 'transcript', 'file', 'people').
  function allow(act, what) {
    if (!on()) return null;
    const w = String(what || act).slice(0, 24);
    if (!may(act)) { note('refused', { act, what: w }); return refusal(act); }
    note(act, { what: w });
    return null;
  }
  function staff() { return staffNow ? { role: staffNow.role, staffId: staffNow.staffId, staffName: staffNow.staffName } : null; }
  function myName() { return staffNow && staffNow.staffName ? staffNow.staffName : null; }
  // staffDevice(): the lock applies to this device: its care pass names a staff role, and it is no resident's camera.
  function staffDevice() { return !!(staffNow && staffNow.role !== 'visitor') && !cameraNow; }
  // follower(): this page is a frame inside a page of this site (the Monitor's room frames): it never decides the lock (no
  // start lock, no clocks) and its touches are the outer page's. A frame on another site's page (an embed) is its own screen.
  function follower() { try { return root.parent !== root && !!root.parent.GifOS; } catch (e) { return false; } }
  // lockable(): this page decides a lock (a staff device's own page, not a follower frame).
  function lockable() { return (staffDevice() || wallNow) && !follower(); }
  // ---- the Monitor wall's own idle setting (minutes; 0 = never) --------------------------------------------------------
  const WALL_KEY = 'gifos-wall-lock-min';   // '5' | '15' | '30' | '60' | '0' (never): this wall's choice
  const WALL_PICKS = [5, 15, 30, 60, 0];
  function wallMin() {
    let w = null; try { w = store().getItem(WALL_KEY); } catch (e) { w = null; }
    const n = w == null || w === '' ? NaN : Number(w);
    return WALL_PICKS.includes(n) ? n : (GifOS.timings && GifOS.timings.CARE_WALL_LOCK_MIN) || 15;
  }
  function setWallMin(n) { n = Number(n); if (!WALL_PICKS.includes(n)) return false; try { store().setItem(WALL_KEY, String(n)); } catch (e) { return false; } return true; }
  function wall(onNow) { wallNow = onNow !== false; if (wallNow) refresh().catch(() => {}); return wallNow; }
  // active(): a lock may show on this page (care on, or the wall).
  function active() { return on() || wallNow; }
  function keepMs() { return GifOS.timings.CARE_NAV_KEEP_MS; }
  // ---- one idle and hidden clock per device (the lock is one word for every tab) ------------------------------------------
  // Each lockable page writes when it was last on screen and touched; a hidden page locks only when no page of this device
  // was on screen for CARE_NAV_KEEP_MS plus one lock tick (another tab's own write may be a tick old), and idle time counts
  // from the newest touch in any tab. Else a second, hidden tab locked the device under a person busy in the first.
  const TOUCH_WRITE_MS = () => GifOS.timings.CARE_LOCK_TICK_MS;   // a touch is written at most once a lock tick (idle time is minutes; pointer moves come every few ms)
  let touchWrote = 0, myVis = 0;   // myVis: this page's own last 'on screen' write (never proof of ANOTHER page on screen)
  function seen() { const s = readJson(SEEN_KEY); return s && typeof s === 'object' ? s : {}; }
  function saw(vis, touched) {
    const s = seen(), o = { vis: Math.max(Number(s.vis) || 0, vis || 0), touch: Math.max(Number(s.touch) || 0, touched || 0) };
    if (o.vis !== s.vis || o.touch !== s.touch) writeJson(SEEN_KEY, o);
    return o.vis;
  }
  function seenElsewhere(at) { const v = Number(seen().vis) || 0; return v > 0 && v !== myVis && at - v < keepMs() + GifOS.timings.CARE_LOCK_TICK_MS; }
  function idleMs() { if (wallNow) return wallMin() * 60000; return on() ? ((staffNow && staffNow.idleLockMin) || (SUB() ? SUB().CARE_IDLE_MIN : 5)) * 60000 : 0; }

  // ---- the audit log (js/care-audit.js), when loaded -----------------------------------------------------------------
  const early = [];   // acts handed before this page first read its care pass (a join as the page starts): written once it is read
  function note(kind, fields) {
    if (!readOnce) { if (early.length < 32) early.push([kind, fields, now()]); refresh().catch(() => {}); return; }
    if (!on()) return;
    try { if (GifOS.careAudit && GifOS.careAudit.add) GifOS.careAudit.add(kind, Object.assign({ staffId: staffNow ? staffNow.staffId : null, role: role() }, fields || {})).catch(() => {}); } catch (e) {}   // a refused write shows on the staff line (careAudit.unsaved)
  }
  function noteRoom(kind, tag) { note(kind, { room: tag }); }

  // ---- the staff pass --------------------------------------------------------------------------------------------------
  // refresh() -> staff(): read the device's care pass again (a pass arrived, ran out, or was wiped).
  async function refresh() {
    let st = null, cam = false;
    try { st = subs() && subs().careStaff ? await subs().careStaff() : null; } catch (e) { st = null; }
    try { cam = !!(GifOS.rights && typeof GifOS.rights.can === 'function' && (await GifOS.rights.can('standingCamera'))); } catch (e) { cam = false; }
    const was = staffNow, first = !readOnce, wasLockable = readOnce && lockable();
    staffNow = st; cameraNow = cam; readOnce = true;
    const stopped = readJson(STOPPED_KEY);
    if (st && stopped && stopped.ref && stopped.ref !== st.ref) { writeJson(STOPPED_KEY, null); }   // a new pass for this device: it starts afresh
    const k = (x) => (x ? x.ref + '|' + x.role + '|' + x.staffId : '');
    if (k(was) !== k(st)) {
      // A license change is the pass this device holds changing, not a page reading it again: the last pass id is kept.
      let held = null; try { held = store().getItem(PID_KEY); } catch (e) {}
      const pidNow = st ? st.ref : '';
      if ((held || '') !== pidNow) { note('license', { ref: st ? st.ref : null, was: held || null }); try { store().setItem(PID_KEY, pidNow); } catch (e) {} }
      tell('staff');
    }
    // A staff device starts locked: the staff member unlocks it (their own unlock on this device), unless this page is the
    // next page of an unlocked one (carried()).
    if (lockable() && !wasLockable && !wallNow && !locked() && !carried()) lock('start');   // the wall never starts locked
    if (first && early.length) { const list = early.splice(0); for (const [k, f, at] of list) note(k, Object.assign({}, f, { heldMs: Math.max(0, now() - at) })); }
    return staff();
  }

  // ---- the lock ----------------------------------------------------------------------------------------------------------
  // locked(): the device's lock is on. Before the care pass is first read the stored word stands; after, it binds only a
  // staff device or a stopped one (a resident's camera, a visitor or a family phone never shows a lock, even one written
  // on it before).
  function locked() {
    if (follower()) { try { const P = root.parent.GifOS.care; return !!(P && P.locked()); } catch (e) { return false; } }   // the outer page's lock
    let w = false; try { w = store().getItem(LOCKED_KEY) === '1'; } catch (e) { w = false; }
    return w && (!readOnce || staffDevice() || wallNow || isStopped());
  }
  function isStopped() { return !!readJson(STOPPED_KEY); }
  // carried(): an unlocked page of this device hid for its own navigation within CARE_NAV_KEEP_MS of this page's start
  // (the navigation starts before the old page hides). The hand-over is taken once.
  function carried() {
    const k = readJson(KEEP_KEY);
    writeJson(KEEP_KEY, null);
    if (!k || !Number.isFinite(k.at)) return false;
    let t0 = now(); try { if (root.performance && Number.isFinite(root.performance.timeOrigin)) t0 = root.performance.timeOrigin; } catch (e) {}
    return k.at >= t0 - keepMs() && k.at <= now();
  }
  function hasUnlock() { const u = readJson(UNLOCK_KEY); return !!(u && (u.kind === 'pin' || u.kind === 'passkey')); }
  function unlockKind() { const u = readJson(UNLOCK_KEY); return u ? u.kind : null; }
  function lock(why) {
    if (!on() && !wallNow) return false;
    if (!staffDevice() && !wallNow && why !== 'revoked') return false;   // the lock is for staff devices; a stopped device locks whatever it was
    const was = locked();
    hiddenSince = 0; writeJson(KEEP_KEY, null);
    try { store().setItem(LOCKED_KEY, '1'); } catch (e) {}
    if (!was) { note('lock', { why: String(why || 'idle').slice(0, 16) }); tell('lock'); }
    return true;
  }
  function touch() {
    lastTouch = now();
    if (lockable() && lastTouch - touchWrote >= TOUCH_WRITE_MS()) { touchWrote = lastTouch; saw(0, lastTouch); }
    if (follower()) { try { if (root.parent.GifOS.care) root.parent.GifOS.care.touch(); } catch (e) {} }   // a frame's touch is the outer page's
  }
  function recording(onNow) { recordingNow = !!onNow; }
  // tick(t, hidden) -> 'idle' | 'hidden' | null: what locks the device now. hidden: the page is not on screen. A viewer's
  // page hidden for CARE_NAV_KEEP_MS locks (a hide shorter than that is the device's own navigation: the hide is written
  // down for the next page, carried()); a recording seat never locks on hiding (its camera keeps recording behind a lock it
  // gets from idling). Only a staff device's own page keeps these clocks.
  function tick(t, hidden) {
    if (!lockable() || locked()) { hiddenSince = 0; return null; }
    const at = t == null ? now() : t;
    if (wallNow) hidden = false;   // a wall runs on with its screen away (the app's foreground service): only idle time locks it
    if (hidden && !recordingNow) {
      if (!hiddenSince) { hiddenSince = at; writeJson(KEEP_KEY, { at }); }
      if (at - hiddenSince >= keepMs() && !seenElsewhere(at)) { lock('hidden'); return 'hidden'; }
      return null;
    }
    if (hiddenSince) {   // back on screen: a hide that lasted is a hidden screen (a frozen page's clock did not run)
      const was = hiddenSince; hiddenSince = 0; writeJson(KEEP_KEY, null);
      if (!recordingNow && at - was >= keepMs() && !seenElsewhere(at)) { lock('hidden'); return 'hidden'; }
    }
    if (!hidden) myVis = saw(at, 0);   // while on screen the newest word is this page's
    const ms = idleMs();
    if (ms > 0 && at - Math.max(lastTouch, Number(seen().touch) || 0) >= ms) { lock('idle'); return 'idle'; }
    return null;
  }
  function done(how) {
    writeJson(TRIES_KEY, null);
    try { store().removeItem(LOCKED_KEY); } catch (e) {}
    lastTouch = now(); hiddenSince = 0;
    myVis = saw(lastTouch, lastTouch);   // the unlock is a touch on a page on screen, for every tab of this device
    note('unlock', { how });
    tell('unlock');
    return { ok: true };
  }
  async function pinKey(pin, salt, iter) {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, km, 256));
  }
  async function pinCheck(pin, salt, iter) {
    const k = await pinKey(pin, salt, iter);
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...new TextEncoder().encode(CHECK), 0, ...k])));
    return b64e(h);
  }
  // setPin(pin): this device's unlock becomes a PIN (6-12 digits), and the device unlocks. -> {ok} | {error}
  async function setPin(pin) {
    if (!PIN_RE.test(String(pin || ''))) return { error: 'Use ' + PIN_MIN + ' to 12 digits.' };
    const salt = crypto.getRandomValues(new Uint8Array(16));
    writeJson(UNLOCK_KEY, { v: 1, kind: 'pin', iter: PIN_ITER, salt: b64e(salt), check: await pinCheck(String(pin), salt, PIN_ITER) });
    note('unlock-set', { how: 'pin' });
    return done('pin');   // choosing the PIN is this unlock
  }
  // setPasskey(): this device's unlock becomes a passkey (the browser's own dialog), and the device unlocks. -> {ok} | {error}
  async function setPasskey() {
    const L = GifOS.lock;
    if (!L) return { error: 'Passkeys are not available on this page.' };
    try {
      const made = await L.createLock('GifOS care', 'care-unlock');
      writeJson(UNLOCK_KEY, { v: 1, kind: 'passkey', meta: made.meta });
      note('unlock-set', { how: 'passkey' });
      return done('passkey');   // the passkey just verified the person: this is the unlock
    } catch (e) { return { error: (e && e.message) || 'The passkey did not work here.' }; }
  }
  // pinWait(at?) -> ms left before the next PIN try is taken (0: now). After CARE_PIN_FREE_TRIES wrong PINs in a row each further
  // one doubles the wait (CARE_PIN_WAIT_MS up to CARE_PIN_WAIT_MAX_MS). Kept on the device; a passkey or a right PIN clears it.
  function pinWait(at) {
    const t = readJson(TRIES_KEY), T = GifOS.timings;
    const over = t && Number(t.n) - T.CARE_PIN_FREE_TRIES;
    if (!(over > 0)) return 0;
    const wait = Math.min(T.CARE_PIN_WAIT_MAX_MS, T.CARE_PIN_WAIT_MS * Math.pow(2, Math.min(over, 30) - 1));
    return Math.max(0, Math.min(wait, Number(t.at) + wait - (at == null ? now() : at)));
  }
  function waitWords(ms) { const s = Math.ceil(ms / 1000); return s < 60 ? s + (s === 1 ? ' second' : ' seconds') : Math.ceil(s / 60) + (s <= 60 ? ' minute' : ' minutes'); }
  // unlock({pin} | {passkey: true}) -> {ok} | {error} | {stopped: true}. A stopped device wipes instead.
  async function unlock(o) {
    o = o || {};
    if (isStopped()) { wipe(); return { stopped: true }; }
    const u = readJson(UNLOCK_KEY);
    if (!u) return { error: 'Set up how you unlock this device first.' };
    if (u.kind === 'pin') { const w = pinWait(); if (w > 0) return { error: 'Too many wrong PINs. Wait ' + waitWords(w) + ', then try again.', wait: w }; }
    let ok = false;
    try {
      if (u.kind === 'pin') ok = typeof o.pin === 'string' && PIN_RE.test(o.pin) && (await pinCheck(o.pin, b64d(u.salt), u.iter)) === u.check;
      else if (u.kind === 'passkey' && GifOS.lock) ok = !!(await GifOS.lock.assertLock(u.meta));
    } catch (e) { ok = false; }
    if (!ok) {
      note('unlock-failed', { how: u.kind });
      if (u.kind === 'pin') { const t = readJson(TRIES_KEY); writeJson(TRIES_KEY, { n: (t && Number(t.n) || 0) + 1, at: now() }); const w = pinWait(); if (w > 0) return { error: 'Wrong PIN. Wait ' + waitWords(w) + ', then try again.', wait: w }; }
      return { error: u.kind === 'pin' ? 'Wrong PIN.' : 'The passkey did not unlock this device.' }; }
    return done(u.kind);
  }

  // ---- a lost device -----------------------------------------------------------------------------------------------------
  // stop(why) (GifOS.care.stopped): the payment service ('join' | 'renew') or the meeting service ('relay') said this device's care pass was
  // revoked. Locks at once; the lock screen wipes (unlock).
  function stop(why) {
    if (!readOnce) { refresh().then(() => stop(why)).catch(() => {}); return; }   // a page just loaded: read the care pass first
    if (!staffNow && !envCare() && !readJson(STOPPED_KEY)) return;   // not a care device: a revoked pass is the subscription code's business alone
    if (!readJson(STOPPED_KEY)) { writeJson(STOPPED_KEY, { at: now(), why: String(why || '').slice(0, 16), ref: staffNow ? staffNow.ref : null }); note('revoked', { why: String(why || '').slice(0, 16) }); }
    lock('revoked');
    tell('stopped');
  }
  // wipe(): the care pass, its key and this device's unlock leave the device. The audit log stays (it is the
  // organization's record, signed while the key was here). The device then reads as a visitor, or as nothing: once the
  // pass is really gone the stopped and locked words go too (else the lock came back at every refresh, for ever). A wipe
  // that could not run keeps them, so a device still holding its pass never slips back to an unlocked staff device.
  function wipe() {
    let n = 0, gone = false;
    try { if (subs() && subs().careWipe) { n = subs().careWipe(); gone = true; } } catch (e) { gone = false; }
    writeJson(UNLOCK_KEY, null); writeJson(TRIES_KEY, null);
    note('wiped', { wallets: n });
    staffNow = null; peers.clear();
    if (gone) { writeJson(STOPPED_KEY, null); writeJson(KEEP_KEY, null); try { store().removeItem(LOCKED_KEY); } catch (e) {} }
    tell('wiped');
    return n;
  }

  // ---- verified staff names on links -----------------------------------------------------------------------------------
  // proofFor(room, text) -> the proof this device shows a far seat on one link (text: that link's signed statement), or null.
  async function proofFor(room, text) {
    if (!staffNow || !room || !subs() || !subs().careProof) return null;
    try { return await subs().careProof(room, text); } catch (e) { return null; }
  }
  // checkPeer(pid, room, proof, text) -> true when the far seat proved its staff identity on its own link.
  async function checkPeer(pid, room, proof, text) {
    if (!pid || !room || !subs() || !subs().careCheck) return false;
    let st = null; try { st = await subs().careCheck(room, proof, text); } catch (e) { st = null; }
    if (!st) return false;
    peers.set(pid, st);
    tell('peer');
    return true;
  }
  function peerStaff(pid) { return peers.get(pid) || null; }
  function peerList() { return Array.from(peers.entries()).map(([pid, st]) => Object.assign({ pid }, st)); }
  function peerLabel(pid) { const s = peers.get(pid); return s && s.staffName ? s.staffName + ' ✓' : null; }

  GifOS.care = {
    PIN_MIN, on, active, wall, wallMin, setWallMin, WALL_PICKS, envCare, role, may, refusal, allow, staff, myName, idleMs, refresh,
    lockable, follower, locked, isStopped, hasUnlock, unlockKind, lock, touch, tick, recording, setPin, setPasskey, unlock, pinWait,
    stopped: stop, wipe,
    note, noteRoom, proofFor, checkPeer, peerStaff, peerLabel, peers: peerList,
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
