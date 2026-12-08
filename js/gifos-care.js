/*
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
 * THE LOCK (automatic logoff). A care device starts locked and locks again after idleLockMin minutes with no touch
 * (5 unless the pass says otherwise), and at once when the screen is hidden, unless this device is recording (a
 * recording seat keeps recording behind the lock). Unlocking asks the device's own unlock: a passkey (WebAuthn, the
 * same PRF passkey GifOS.lock uses) or a PIN of 6 or more digits (PBKDF2, checked on the device). The first unlock is set
 * up when the staff pass first arrives. Nothing about the unlock leaves the device.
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
 *
 * Layer: Core (loaded with the subscription logic, js/core/files.json "apps").
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.care) return;

  const UNLOCK_KEY = 'gifos-care-unlock';   // {v, kind:'pin', salt, iter, check} | {v, kind:'passkey', meta}: this device's unlock
  const LOCKED_KEY = 'gifos-care-locked';   // '1' while locked: a reload keeps the lock
  const PID_KEY = 'gifos-care-pid';         // the care pass id this device held last (a license change is a change of it)
  const STOPPED_KEY = 'gifos-care-stopped'; // {at, why, pid}: the organization revoked this device's pass
  const PIN_MIN = 6;
  const PIN_RE = /^[0-9]{6,12}$/;
  const PIN_ITER = 600000;                  // as GifOS.lock's passphrase: ~0.3-1 s once per unlock
  const CHECK = 'gifos-care-unlock-v1';
  const SUB = () => GifOS.sub;
  // The care face of the Rights layer (GifOS.rights.care): this device's staff identity, read from its care pass.
  const subs = () => { const c = GifOS.rights && GifOS.rights.care; return c ? { careStaff: c.staff, careWipe: c.wipe, careProof: c.proof, careCheck: c.check } : null; };
  const store = () => { try { return root.localStorage; } catch (e) { return null; } };
  const readJson = (k) => { try { return JSON.parse(store().getItem(k) || 'null'); } catch (e) { return null; } };
  const writeJson = (k, v) => { try { if (v == null) store().removeItem(k); else store().setItem(k, JSON.stringify(v)); } catch (e) {} };
  const b64e = (u) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  const b64d = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
  const now = () => Date.now();

  let staffNow = null;        // {role, staffId, staffName, idleLockMin, pid, key} from the newest live care pass, or null
  let readOnce = false;       // staffNow was read at least once
  let lastTouch = now();
  let recordingNow = false;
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
  function idleMs() { return on() ? ((staffNow && staffNow.idleLockMin) || (SUB() ? SUB().CARE_IDLE_MIN : 5)) * 60000 : 0; }

  // ---- the audit log (js/care-audit.js), when loaded -----------------------------------------------------------------
  const early = [];   // acts handed before this page first read its care pass (a join as the page starts): written once it is read
  function note(kind, fields) {
    if (!readOnce) { if (early.length < 32) early.push([kind, fields, now()]); refresh().catch(() => {}); return; }
    if (!on()) return;
    try { if (GifOS.careAudit && GifOS.careAudit.add) GifOS.careAudit.add(kind, Object.assign({ staffId: staffNow ? staffNow.staffId : null, role: role() }, fields || {})); } catch (e) {}
  }
  function noteRoom(kind, tag) { note(kind, { room: tag }); }

  // ---- the staff pass --------------------------------------------------------------------------------------------------
  // refresh() -> staff(): read the device's care pass again (a pass arrived, ran out, or was wiped).
  async function refresh() {
    let st = null;
    try { st = subs() && subs().careStaff ? await subs().careStaff() : null; } catch (e) { st = null; }
    const was = staffNow, first = !readOnce;
    staffNow = st; readOnce = true;
    const stopped = readJson(STOPPED_KEY);
    if (st && stopped && stopped.pid && stopped.pid !== st.pid) { writeJson(STOPPED_KEY, null); }   // a new pass for this device: it starts afresh
    const k = (x) => (x ? x.pid + '|' + x.role + '|' + x.staffId : '');
    if (k(was) !== k(st)) {
      // A license change is the pass this device holds changing, not a page reading it again: the last pass id is kept.
      let held = null; try { held = store().getItem(PID_KEY); } catch (e) {}
      const pidNow = st ? st.pid : '';
      if ((held || '') !== pidNow) { note('license', { pid: st ? st.pid : null, was: held || null }); try { store().setItem(PID_KEY, pidNow); } catch (e) {} }
      // A care device starts locked: the staff member unlocks it (their own unlock on this device).
      if (st && !was) lock('start');
      tell('staff');
    }
    if (first && early.length) { const list = early.splice(0); for (const [k, f, at] of list) note(k, Object.assign({}, f, { heldMs: Math.max(0, now() - at) })); }
    return staff();
  }

  // ---- the lock ----------------------------------------------------------------------------------------------------------
  function locked() { try { return store().getItem(LOCKED_KEY) === '1'; } catch (e) { return false; } }
  function isStopped() { return !!readJson(STOPPED_KEY); }
  function hasUnlock() { const u = readJson(UNLOCK_KEY); return !!(u && (u.kind === 'pin' || u.kind === 'passkey')); }
  function unlockKind() { const u = readJson(UNLOCK_KEY); return u ? u.kind : null; }
  function lock(why) {
    if (!on()) return false;
    const was = locked();
    try { store().setItem(LOCKED_KEY, '1'); } catch (e) {}
    if (!was) { note('lock', { why: String(why || 'idle').slice(0, 16) }); tell('lock'); }
    return true;
  }
  function touch() { lastTouch = now(); }
  function recording(onNow) { recordingNow = !!onNow; }
  // tick(t, hidden) -> 'idle' | 'hidden' | null: what locks the device now. hidden: the page is not on screen. A recording
  // seat never locks on hiding (its camera keeps recording behind a lock it gets from idling); a viewer does.
  function tick(t, hidden) {
    if (!on() || locked()) return null;
    if (!staffNow && !envCare() && !isStopped()) return null;
    if (hidden && !recordingNow) { lock('hidden'); return 'hidden'; }
    const ms = idleMs();
    if (ms > 0 && (t == null ? now() : t) - lastTouch >= ms) { lock('idle'); return 'idle'; }
    return null;
  }
  function done(how) {
    try { store().removeItem(LOCKED_KEY); } catch (e) {}
    lastTouch = now();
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
  // unlock({pin} | {passkey: true}) -> {ok} | {error} | {stopped: true}. A stopped device wipes instead.
  async function unlock(o) {
    o = o || {};
    if (isStopped()) { wipe(); return { stopped: true }; }
    const u = readJson(UNLOCK_KEY);
    if (!u) return { error: 'Set up how you unlock this device first.' };
    let ok = false;
    try {
      if (u.kind === 'pin') ok = typeof o.pin === 'string' && PIN_RE.test(o.pin) && (await pinCheck(o.pin, b64d(u.salt), u.iter)) === u.check;
      else if (u.kind === 'passkey' && GifOS.lock) ok = !!(await GifOS.lock.assertLock(u.meta));
    } catch (e) { ok = false; }
    if (!ok) { note('unlock-failed', { how: u.kind }); return { error: u.kind === 'pin' ? 'Wrong PIN.' : 'The passkey did not unlock this device.' }; }
    return done(u.kind);
  }

  // ---- a lost device -----------------------------------------------------------------------------------------------------
  // stop(why) (GifOS.care.stopped): the payment service ('join' | 'renew') or the meeting service ('relay') said this device's care pass was
  // revoked. Locks at once; the lock screen wipes (unlock).
  function stop(why) {
    if (!readOnce) { refresh().then(() => stop(why)).catch(() => {}); return; }   // a page just loaded: read the care pass first
    if (!staffNow && !envCare() && !readJson(STOPPED_KEY)) return;   // not a care device: a revoked pass is the subscription code's business alone
    if (!readJson(STOPPED_KEY)) { writeJson(STOPPED_KEY, { at: now(), why: String(why || '').slice(0, 16), pid: staffNow ? staffNow.pid : null }); note('revoked', { why: String(why || '').slice(0, 16) }); }
    lock('revoked');
    tell('stopped');
  }
  // wipe(): the care pass, its key and this device's unlock leave the device. The audit log stays (it is the
  // organization's record, signed while the key was here). The device then reads as a visitor, or as nothing.
  function wipe() {
    const st = readJson(STOPPED_KEY) || {};
    let n = 0;
    try { n = subs() && subs().careWipe ? subs().careWipe(st.pid || null) : 0; } catch (e) {}
    writeJson(UNLOCK_KEY, null);
    note('wiped', { wallets: n });
    staffNow = null; peers.clear();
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
    PIN_MIN, on, envCare, role, may, refusal, allow, staff, myName, idleMs, refresh,
    locked, isStopped, hasUnlock, unlockKind, lock, touch, tick, recording, setPin, setPasskey, unlock,
    stopped: stop, wipe,
    note, noteRoom, proofFor, checkPeer, peerStaff, peerLabel, peers: peerList,
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
