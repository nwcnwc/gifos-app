/*
 * js/core/view/alarm.js — the camera device's own alarm screen (view part). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * Layer: Views. js/meet-camwatch.js decides the alarm on this device and hands this file the alarm word to paint
 * (GifOS.alarmView.show(alarm, answer)); the buttons hand the person's answer back through `answer` ('ok' or 'help').
 * It reads no other state and changes none.
 *   ask   a full screen "Are you OK?" with one large "I'm OK" button and "Call for help", a tone, and the question spoken
 *         (an inactivity alarm where nobody was seen says "Nobody seen for N hours", the alarm's own words al.say)
 *         (where the device can speak). Nothing rings anyone until the ask's time is up.
 *   up    "Calling for help" stays on screen until someone acknowledges, with Call for help (rings again at once).
 *   ack   "<name> has seen this" for a while.   ok: "Glad you're OK", briefly.   none: nothing.
 * Always reachable on the device that raised it: the screen and its line paint at the top of the page's stacking order,
 * above a care lock (view/care.js), and outside the body, which a care lock makes inert.
 * Loaded by every page that has a screen.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.alarmView || !root.document) return;
  const doc = root.document;
  const WHAT = { fall: 'It looks like you may have fallen.', still: 'You have not moved for a long time.', help: 'You asked for help.', dark: 'The camera cannot see the room.' };
  const CSS = '#cw-alarm{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;background:#101820;color:#f4f7fa;display:flex;align-items:center;justify-content:center;font:18px system-ui,sans-serif;text-align:center}' +
    '#cw-alarm .cw-box{width:min(460px,calc(100vw - 32px))}#cw-alarm h2{font-size:2.2rem;margin:0 0 .5rem}#cw-alarm p{margin:.4rem 0 1.2rem;color:#c9d3dc}' +
    '#cw-alarm button{display:block;width:100%;margin:.6rem 0;padding:1.1rem;border-radius:16px;border:0;font-size:1.5rem;font-weight:600;cursor:pointer}' +
    '#cw-alarm .cw-ok{background:#2e9d5b;color:#fff;font-size:2rem;padding:1.4rem}#cw-alarm .cw-help{background:#c83a3a;color:#fff}' +
    '#cw-line{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483647;padding:.5rem .9rem;border-radius:999px;background:rgba(16,24,32,.92);color:#f4f7fa;font:15px system-ui,sans-serif;max-width:calc(100vw - 32px)}';
  const T = GifOS.timings || {};
  let box = null, line = null, lineT = null, beep = null, spoken = 0;

  function css() { if (!doc.getElementById('cw-alarm-css')) { const s = doc.createElement('style'); s.id = 'cw-alarm-css'; s.textContent = CSS; (doc.head || doc.documentElement).appendChild(s); } }
  function el(tag, attrs, text) { const e = doc.createElement(tag); for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  function clock(ms) { try { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  // A short tone every two seconds while the screen asks (the device's own volume; nothing here changes it).
  function tone(on) {
    if (!on) { if (beep) { clearInterval(beep.t); try { beep.ac.close(); } catch (e) {} beep = null; } return; }
    if (beep) return;
    try {
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      const ac = new AC();
      const one = () => { try { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + (T.CAM_LOOK_MS || 500) / 1500); } catch (e) {} };
      one(); beep = { ac, t: setInterval(one, 4 * (T.CAM_LOOK_MS || 500)) };
    } catch (e) {}
  }
  function say(text) { try { if (root.speechSynthesis && root.SpeechSynthesisUtterance) { root.speechSynthesis.cancel(); root.speechSynthesis.speak(new root.SpeechSynthesisUtterance(text)); } } catch (e) {} }
  function close() { if (box) { box.remove(); box = null; } tone(false); }
  function note(text, ms) {
    if (!line) { line = el('div', { id: 'cw-line', role: 'status', 'aria-live': 'polite' }); doc.documentElement.appendChild(line); }
    line.textContent = text; line.hidden = !text;
    clearTimeout(lineT); if (ms) lineT = setTimeout(() => { if (line) line.hidden = true; }, ms);
  }

  // The screen for an alarm word (cleaned by the camera watch) or null; answer('ok' | 'help') is the person's reply.
  function show(al, answer) {
    css();
    const reply = (v) => () => { try { if (answer) answer(v); } catch (e) {} };
    if (!al || al.s === 'ok' || al.s === 'ack') {
      close();
      // An acknowledged alarm's line stays while the camera keeps the word (CAM_AL_KEEP_MS); a cancelled one is said briefly.
      if (al && al.s === 'ack') note((al.by || 'Someone') + ' has seen this' + (al.byAt ? ' (' + clock(al.byAt) + ')' : '') + '.', 0);
      else if (al && al.s === 'ok') note('Glad you’re OK. Nobody was called.', T.CAM_ASK_MS);
      else note('', 0);
      return;
    }
    note('', 0);
    try { const F = GifOS.viewKit && GifOS.viewKit.fullscreen; if (F && F.release) F.release(); } catch (e) {}   // a full screen element (the Focus view) would bury this screen
    if (!box) { box = el('div', { id: 'cw-alarm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'cw-alarm-title' }); doc.documentElement.appendChild(box); }   // outside the body: never inert
    box.textContent = '';
    const b = el('div', { class: 'cw-box' }); box.appendChild(b);
    if (al.s === 'ask') {
      b.appendChild(el('h2', { id: 'cw-alarm-title' }, 'Are you OK?'));
      // an empty room (the pose model sees nobody) is never "you have not moved": it says nobody was seen, and for how long
      const what = al.k === 'still' && al.ns === 1 ? (al.say || 'Nobody seen for a long time') + '.' : (WHAT[al.k] || '');
      b.appendChild(el('p', {}, what + ' If nobody answers, help will be called.'));
      const ok = el('button', { class: 'cw-ok', type: 'button' }, 'I’m OK'); ok.addEventListener('click', reply('ok')); b.appendChild(ok);
      const help = el('button', { class: 'cw-help', type: 'button' }, 'Call for help'); help.addEventListener('click', reply('help')); b.appendChild(help);
      tone(true);
      if (spoken !== al.id) { spoken = al.id; say('Are you OK? Tap I am OK, or call for help.'); }
      try { ok.focus(); } catch (e) {}
    } else {
      tone(false);
      b.appendChild(el('h2', { id: 'cw-alarm-title' }, 'Calling for help'));
      b.appendChild(el('p', {}, al.mv ? 'You are moving again. Someone still needs to check on you.' : 'Your caregivers are being called. Stay where you are if you can.'));
      // this screen covers the standing line's own button: Call for help stays here (it rings again, from the first round)
      const help = el('button', { class: 'cw-help', type: 'button', 'data-cw': 'help-again' }, 'Call for help'); help.addEventListener('click', reply('help')); b.appendChild(help);
    }
  }

  GifOS.alarmView = { show };
})(typeof window !== 'undefined' ? window : globalThis);
