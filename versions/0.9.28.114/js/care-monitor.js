/*
 * GifOS care monitor. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * The 24/7 monitoring room of a care site (for example an older person living alone, with family and caregivers looking
 * in). Everything here is read from signed line items (js/gifos-sub.js), never from a plan's name:
 *   - standingCamera, held by the monitored device and shown as the room's HOST: that device's camera stays on day and
 *     night, without a tap at each join or reload (the person's recorded consent is the signed item; without it the
 *     usual rule holds: a camera comes on only when its person turns it on);
 *   - on that device every look-in is announced: a notice naming who is looking in, and a tone;
 *   - a room whose host shows standingCamera is a monitor room for every page in it: no page offers Record there unless
 *     the same host also shows monitorRecord (the agency allowed recording);
 *   - viewers' own devices lock themselves when idle (the care site's auto-lock); nothing here changes that.
 * The Doorbell to family and caregivers is the ordinary Doorbell (cards and rings), unchanged.
 *
 * profile() is the one decision; lookIns() and the tone/notice painters are what the monitored device shows.
 * Works in a page and in Node.
 */
(function (root) {
  'use strict';
  const G = root.GifOS = root.GifOS || {};

  // profile({ mine, isHost, room }) -> what this page does in this room.
  //   mine:   this device's rights (GifOS.rights() JSON: standingCamera, monitorRecord as booleans)
  //   isHost: this page proved the room's host key
  //   room:   the room's line items in force (the ACL's host-scoped flags: { standingCamera, monitorRecord })
  function profile(o) {
    o = o || {};
    const mine = o.mine || {}, room = o.room || {};
    const standing = !!(mine.standingCamera === true && o.isHost === true);
    const monitorRoom = !!(room.standingCamera === true || standing);
    const recordAllowed = !monitorRoom || room.monitorRecord === true || (standing && mine.monitorRecord === true);
    return {
      cameraAtJoin: standing ? 'on' : 'person',   // 'person': the usual rule (on only when its person turns it on)
      cameraStaysOn: standing,                    // no tap at each join or reload
      announceLookIns: standing,                  // notice + tone on the monitored device
      monitorRoom,
      recordAllowed,
    };
  }

  // lookIns(before, now) -> the ids that arrived (in now, not in before). The monitored device's own id is never one.
  function lookIns(before, now, self) {
    const had = new Set(before || []);
    return (now || []).filter((id) => id && id !== self && !had.has(id));
  }
  // the name as the meeting shows it (already held to the one screen-name cap)
  const lookInText = (name) => (name ? String(name) : 'Someone') + ' is looking in';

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
  // showNotice(doc, text): the look-in notice on the monitored device, read aloud by screen readers.
  function showNotice(doc, text) {
    if (!doc || !doc.createElement) return null;
    let el = doc.getElementById && doc.getElementById('care-lookin');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'care-lookin';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483000;padding:10px 16px;border-radius:12px;background:rgba(0,0,0,.78);color:#fff;font:600 18px/1.3 system-ui,sans-serif';
      if (doc.body) doc.body.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    return el;
  }

  const API = { profile, lookIns, lookInText, playTone, showNotice, TONE };
  G.careMonitor = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
