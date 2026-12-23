/*
 * GifOS care monitor. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Core (app policy, DOM-free). The 24/7 monitoring room of a care site (for example an older person living alone,
 * with family and caregivers looking in). Everything here is read from signed line items (js/gifos-sub.js) through the
 * Rights layer (GifOS.rights: permissions only), never from a plan's name, a preset's name or a kind of credential:
 *   - standingCamera, held by the monitored device and shown as the room's HOST: that device is a CAMERA SEAT. Its camera
 *     AND microphone come on by themselves at every join and reload (the person's recorded consent is the signed item; it
 *     covers both, Nathan 2026-12-07 Q4). Without it the usual rule holds: a camera comes on only when its person turns it
 *     on. This is the ONE exception to the safety-first camera rule, and it lives only in the duties() answer below;
 *   - on that device every look-in is announced: a notice naming who is looking in, and a tone (silent while dark);
 *   - its person may pause the camera for one of the signed lengths (pauseMin: "Pause camera 30 min", "Going out: 4 h";
 *     watchers are told, it comes back by itself) and call for help;
 *   - a room whose host shows standingCamera is a monitor room for every page in it: no page records there unless the
 *     same host also shows monitorRecord (the agency allowed recording);
 *   - recording: a camera seat is a bodycam 'wearer' (its own camera + microphone, kept sealed on the device), so a
 *     Record anywhere in the room starts it (js/meet-bodycam.js: the `rec` rising edge). A Monitor wall seat whose holder
 *     may record (careMay) is a 'van' (records the meeting). A caregiver's own phone never starts recording by itself.
 *     Event recordings on a camera seat expire after BODYCAM_EVENT_KEEP_MS; continuous (shift) audio only when the
 *     organization signed shiftAudioDays; location is never offered on a room camera.
 *   - the explicit check: explicitOffStanding (with explicitBlockOff) makes this device's check start OFF on both halves.
 * The Doorbell to family and caregivers is the ordinary Doorbell (cards and rings), unchanged.
 *
 * duties() is the one decision (profile() is its first name); lookIns() is what the monitored device announces; the
 * painters live in js/core/view/care.js (Views). Works in a page and in Node.
 */
(function (root) {
  'use strict';
  const G = root.GifOS = root.GifOS || {};

  // duties(o) -> what this page does in this room, from its rights. Pure.
  //   rights:  this device's permissions (GifOS.rights.all(): standingCamera, monitorRecord, explicitBlockOff,
  //            explicitOffStanding, shiftAudioDays as signed; anything else absent). `mine` is read the same (first name).
  //   isHost:  this page proved the room's host key
  //   hosted:  the room is a hosted (admin) room (a standing camera never self-starts in an open room)
  //   room:    the room's line items in force (the ACL's host-scoped flags: { standingCamera, monitorRecord })
  //   watch:   this page is a Monitor wall seat (#watch=1)
  //   mayRecord: this device's care role may record (GifOS.care.may('record'); true off care)
  //   staff:   this device holds a care role (a signed careRole)
  function duties(o) {
    o = o || {};
    const mine = o.rights || o.mine || {}, room = o.room || {};
    const hosted = o.hosted !== false;   // first-name callers (profile) passed no hosted: they meant a hosted room
    const camera = !!(mine.standingCamera === true && o.isHost === true && hosted);
    const monitorRoom = !!(room.standingCamera === true || camera);
    const recordAllowed = !monitorRoom || room.monitorRecord === true || (camera && mine.monitorRecord === true);
    const wall = !camera && o.watch === true && o.staff === true && o.mayRecord !== false;
    const days = Number.isInteger(mine.shiftAudioDays) && mine.shiftAudioDays > 0 ? Math.min(mine.shiftAudioDays, 30) : 0;
    return {
      camera,                                     // a camera seat: camera + microphone by standing consent
      cameraAtJoin: camera ? 'on' : 'person',     // 'person': the usual rule (on only when its person turns it on)
      cameraStaysOn: camera,                      // no tap at each join or reload
      micAtJoin: camera ? 'on' : 'person',        // the consent covers the microphone too (Q4)
      announceLookIns: camera,                    // notice + tone on the monitored device
      monitorRoom,
      recordAllowed,
      // the bodycam policy this seat follows on a record trigger: 'wearer' | 'van' | null (the device's own setting)
      recorder: !recordAllowed ? null : camera ? 'wearer' : wall ? 'van' : null,
      audioDays: camera ? days : null,            // null: the device's own setting (bodycam / van: 3 days as built)
      eventsExpire: camera,                       // event files expire (BODYCAM_EVENT_KEEP_MS, or the storage line)
      location: camera ? 'never' : 'person',      // a fixed room camera never offers the location switch
      explicitOff: !!(mine.explicitOffStanding === true && mine.explicitBlockOff === true),
    };
  }

  // pauseMs(min): a pause pick in ms; pauseLabel(min, i): its button. The first pick is the short pause, the others are
  // going out. The unit of pauseMin is the minute (a calendar fact, not a wait).
  const MINUTE = 60 * 1000;   // ms in a minute
  const pauseMs = (min) => (Number.isInteger(min) && min > 0 ? min * MINUTE : 0);
  const span = (min) => (min % 60 === 0 ? min / 60 + ' h' : min + ' min');
  const pauseLabel = (min, i) => (i === 0 ? 'Pause camera ' + span(min) : 'Going out: ' + span(min));
  // paused(until, now) -> the camera seat's person paused it and the pause has not run out.
  const paused = (until, now) => Number.isFinite(+until) && +until > now;

  // lookIns(before, now) -> the ids that arrived (in now, not in before). The monitored device's own id is never one.
  function lookIns(before, now, self) {
    const had = new Set(before || []);
    return (now || []).filter((id) => id && id !== self && !had.has(id));
  }
  // the name as the meeting shows it (already held to the one screen-name cap)
  const lookInText = (name) => (name ? String(name) : 'Someone') + ' is looking in';
  // the same look-in once that seat no longer receives the picture (the view adds its time: "Ana looked in at 10:40")
  const lookedInText = (name) => (name ? String(name) : 'Someone') + ' looked in';
  const watchingText = (names) => (names && names.length ? 'Watching: ' + names.join(', ') : '');
  const MONITORED_TEXT = 'This room is monitored. Camera and microphone on.';

  // The look-in tone: two soft notes (660 Hz, 880 Hz), 150 ms each with a short gap, quiet enough not to startle.
  const TONE = Object.freeze({ notes: [660, 880], noteMs: 150, gapMs: 60, gain: 0.12 });
  function playTone(ctx) {
    if (!ctx || !ctx.createOscillator) return 0;
    const t0 = ctx.currentTime;
    let t = t0;
    for (const f of TONE.notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.value = TONE.gain;
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + TONE.noteMs / 1000);
      t += (TONE.noteMs + TONE.gapMs) / 1000;
    }
    return TONE.notes.length;
  }

  // foundRoom() -> {room, v, pw}: a NEW HOSTED ROOM for this camera device (one-step setup, js/core/view/setup.js). The
  // room's name names nothing (care-names' random room when loaded), the host key is 32 random bytes made here (no host
  // password exists to type or lose) and the room password is random words made here; both are kept on this device only,
  // under the same keys the lobby's "Start a hosted meeting" writes (the host key, and the room password the host's lock
  // re-asserts on arrival). v is the room's public verifier: the link. A dead device means a new room and one re-scan.
  const ROOM_ABC = 'abcdefghjkmnpqrstvwxyz23456789';
  const rnd = (n) => root.crypto.getRandomValues(new Uint8Array(n));
  const word = (n) => Array.from(rnd(n), (b) => ROOM_ABC[b % ROOM_ABC.length]).join('');
  async function foundRoom() {
    const room = G.careNames && G.careNames.randomRoom ? G.careNames.randomRoom() : 'room-' + word(16);
    const K = GifOS.std.hex(rnd(32));
    const v = (await G.net.edKeysFromSeedHex(K)).verifier;
    const pw = word(4) + '-' + word(4) + '-' + word(4);
    root.localStorage.setItem('gifos_vadm_' + room + '.' + v, K);
    root.localStorage.setItem('gifos_vpw_' + room + '.' + v, pw);
    root.localStorage.setItem('gifos_vpwat_' + room + '.' + v, String(Date.now()));
    return { room, v, pw };
  }

  const API = { duties, profile: duties, paused, pauseMs, pauseLabel, foundRoom, lookIns, lookInText, lookedInText, watchingText, MONITORED_TEXT, playTone, TONE };
  G.careMonitor = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
