/*
 * meet-host.js — N meeting sessions on one GifOS page.
 *
 * A store app cannot hold a meeting: its frame has no WebRTC, no network and
 * no workers. The host page (this origin) already knows how. Each session is
 * one ordinary meeting page (meet.html) document in a same-origin iframe. The host page's
 * frame-src is about: only, so the session is srcdoc, not a navigation, and
 * the app sandbox is unchanged. The document stamps window.__gifosMb.
 *
 * The iframe stays a couple of pixels in the viewport so the browser does not
 * freeze its timers, and it is not sandboxed. A session frame does not start
 * further sessions: its map stays empty and it only answers its parent.
 */
(function (root) {
  var NS = 'gifos-meet';
  var sessions = new Map();
  var seq = 0;
  var appWin = null;
  var remoteOk = true;

  function postApp(event) {
    if (!appWin) return;
    try { appWin.postMessage({ ns: 'gifos', type: 'meet-event', event: event }, '*'); } catch (e) {}
  }

  // A link names WHAT, the page names HOW (js/core/link.js): a /cast link opens the broadcast page, any other the
  // meeting page. The session has no address of its own, so the link is stamped in before boot with the session flag.
  var sessionDocs = {};
  function sessionPage(link) {
    var L = root.GifOS && root.GifOS.link;
    var r = null;
    try { r = L ? L.parseInput(link, root.location.origin) : null; } catch (e) { r = null; }
    return { page: r && r.cast && r.v ? 'cast.html' : 'meet.html', stamp: r ? '#' + L.hash({ room: r.room, v: r.v }) : '' };
  }
  function sessionHtml(link) {
    var sp = sessionPage(link);
    if (!sessionDocs[sp.page]) {
      sessionDocs[sp.page] = fetch(sp.page, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('Could not load the meeting page.');
        return r.text();
      });
      sessionDocs[sp.page].catch(function () { delete sessionDocs[sp.page]; });
    }
    return sessionDocs[sp.page].then(function (html) {
      var mark = '<head>';
      var at = html.indexOf(mark);
      if (at < 0) throw new Error('Meeting page has no head.');
      var stamp = 'window.__gifosMb="1";' + (sp.stamp ? 'window.__gifosMbLink=' + JSON.stringify(sp.stamp).replace(/</g, '\\u003c') + ';' : '');
      return html.slice(0, at) + '<head><script>' + stamp + '</script>' + html.slice(at + mark.length);
    });
  }

  function drop(id) {
    var sess = sessions.get(id);
    if (!sess) return;
    sessions.delete(id);
    if (sess.onMsg) root.removeEventListener('message', sess.onMsg);
    if (sess.timer) clearTimeout(sess.timer);
    try { sess.iframe.remove(); } catch (e) {}
    try { if (sess.eye && sess.eye.parentNode) sess.eye.parentNode.removeChild(sess.eye); } catch (e) {}
  }

  function eyeOf(sess) {
    if (sess.eye) return sess.eye;
    var box = root.document.createElement('section');
    box.setAttribute('data-gifos-bot-eye', sess.id);
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;width:380px;z-index:40;background:#161622;color:#eceef8;border:1px solid #2c2c44;border-radius:12px;overflow:hidden;font:14px/1.4 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.5)';
    var head = root.document.createElement('div');
    head.textContent = "Through the bot's eyes";
    head.style.cssText = 'padding:10px 12px 0;font-weight:700';
    var note = root.document.createElement('div');
    note.textContent = 'Watch and listen only';
    note.style.cssText = 'padding:2px 12px 8px;color:#a8adc4;font-size:12px';
    var stage = root.document.createElement('div');
    stage.style.cssText = 'height:220px;background:#0e0e16';
    box.appendChild(head);
    box.appendChild(note);
    box.appendChild(stage);
    sess.eye = box;
    sess.eyeStage = stage;
    return box;
  }

  function placeIdle(iframe) {
    var x = (seq % 8) * 3;
    iframe.style.cssText = 'position:fixed;left:' + x + 'px;bottom:0;width:2px;height:2px;border:0;opacity:0.02;pointer-events:none;z-index:1';
  }

  // The session frame stays in its original parent. Moving an iframe reloads
  // it and drops the meeting. The tile is chrome around a hole, and the frame
  // is only restyled so it covers that hole.
  function placeEye(sess) {
    var frame = sess.iframe;
    var stage = sess.eyeStage;
    var rect = stage && stage.getBoundingClientRect ? stage.getBoundingClientRect() : null;
    if (rect && rect.width) {
      frame.style.cssText = 'position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;border:0;opacity:1;pointer-events:none;z-index:41';
    } else {
      frame.style.cssText = 'position:fixed;right:16px;bottom:16px;width:380px;height:220px;border:0;opacity:1;pointer-events:none;z-index:41';
    }
    frame.setAttribute('title', "Meeting through the bot's eyes");
    if (frame.dataset) frame.dataset.eye = '1';
  }

  function syncEyes() {
    sessions.forEach(function (sess) {
      if (!sess.iframe || !sess.eye || !sess.eye.parentNode) return;
      if (!sess.iframe.dataset || sess.iframe.dataset.eye !== '1') return;
      placeEye(sess);
    });
  }
  root.addEventListener('resize', syncEyes);

  function setWatch(id, on) {
    var sess = sessions.get(id);
    if (!sess || !sess.iframe) return Promise.reject(new Error('No such meeting.'));
    var frame = sess.iframe;
    if (on) {
      var box = eyeOf(sess);
      if (!box.parentNode) root.document.body.appendChild(box);
      placeEye(sess);
    } else {
      placeIdle(frame);
      if (frame.dataset) frame.dataset.eye = '0';
      if (sess.eye && sess.eye.parentNode) sess.eye.parentNode.removeChild(sess.eye);
    }
    return call(id, 'watch', { on: !!on }).then(function () {
      return { id: id, watch: !!on, eyes: true };
    }, function () {
      return { id: id, watch: !!on, eyes: true };
    });
  }

  function join(opts) {
    opts = opts || {};
    var id = 'mt_' + (++seq);
    return new Promise(function (resolve, reject) {
      var iframe = root.document.createElement('iframe');
      iframe.setAttribute('data-gifos-meet', id);
      iframe.setAttribute('title', 'Meeting session');
      // A session with no media role (opts.media === false: the bellman, an invite's knock; or a listening data door) gets
      // no camera or microphone from the browser at all, so it can never show a device in use.
      var noMedia = opts.media === false || !!opts.listen;
      iframe.setAttribute('allow', noMedia ? 'autoplay' : 'microphone; camera; autoplay');
      if (opts.listen) iframe.setAttribute('data-mr-listen', '1');   // a hidden data door (Calendar's notes, the identity sync room): never seated, no media
      var x = (seq % 8) * 3;
      iframe.style.cssText = 'position:fixed;left:' + x + 'px;bottom:0;width:2px;height:2px;border:0;opacity:0.02;pointer-events:none;z-index:1';
      var sess = {
        id: id, iframe: iframe, control: !!opts.control, bot: opts.bot !== false,
        ready: false, joined: false, wait: new Map(), link: '', room: '', rejoining: false, held: [], sticky: {}
      };
      sessions.set(id, sess);
      sess.timer = setTimeout(function () {
        if (!sess.joined) { drop(id); reject(new Error('Meeting session did not start.')); }
      }, 20000);
      sess.onMsg = function (e) {
        if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
        var d = e.data;
        if (!d || d.ns !== NS) return;
        var joinMsg = {
          ns: NS, op: 'join', id: id,
          room: opts.room || '', link: opts.link || '', password: opts.password || '',
          name: opts.name || '', bot: sess.bot, control: sess.control, guest: !!opts.guest, listen: !!opts.listen, media: !noMedia,
          hb: (opts.hb && typeof opts.hb.claim === 'string') ? { claim: opts.hb.claim } : undefined   // a seat joined for its host's summon (the claim it shows)
        };
        if (d.op === 'ready' && !sess.ready) {
          sess.ready = true;
          iframe.contentWindow.postMessage(joinMsg, '*');
          return;
        }
        // The session's page loaded again by itself (a password change sends a seat back to the door with a
        // reload; an update reloads too). It came back empty, so it joins the same meeting again, and the calls
        // made meanwhile wait for it: the bot stays one seat in one meeting instead of a dead frame.
        if (d.op === 'ready' && sess.joined) {
          sess.rejoining = true;
          iframe.contentWindow.postMessage(joinMsg, '*');
          return;
        }
        if (d.op === 'joined' && sess.rejoining) {
          sess.rejoining = false;
          if (d.link) sess.link = d.link;
          rejoined(sess);
          return;
        }
        if (d.op === 'joined' && !sess.joined) {
          sess.joined = true;
          if (sess.timer) { clearTimeout(sess.timer); sess.timer = null; }
          sess.room = d.room || '';
          sess.link = d.link || '';
          resolve({ meetingId: id, room: sess.room, link: sess.link });
          return;
        }
        if (d.op === 'error') {
          var w = d.ref && sess.wait.get(d.ref);
          if (w) { sess.wait.delete(d.ref); w.reject(new Error(d.error || 'meet error')); }
          else if (!sess.joined) { drop(id); reject(new Error(d.error || 'Could not join.')); }
          return;
        }
        if (d.op === 'result') {
          var pending = d.ref && sess.wait.get(d.ref);
          if (pending) { sess.wait.delete(d.ref); pending.resolve(d.result); }
          return;
        }
        if (d.op === 'event') {
          var ev = Object.assign({}, d.event || {});
          ev.meetingId = id;
          // The app's rebroadcast, as far as this side knows: a page that reloads mid-film tells the app after it rejoins.
          if (ev.type === 'rebroadcast') sess.rb = ev.state === 'started' ? { title: ev.title || '', pos: +ev.pos || 0, at: Date.now() } : null;
          if (ev.type === 'chat') ev.control = !!(sess.control && remoteOk);
          postApp(ev);
        }
      };
      root.addEventListener('message', sess.onMsg);
      root.document.body.appendChild(iframe);
      sessionHtml(opts.link || opts.room || '').then(function (html) {
        if (!sessions.has(id)) return;
        iframe.srcdoc = html;
      }, function (err) {
        if (!sess.joined) { drop(id); reject(err); }
      });
    });
  }

  // Switches a session page holds for the app (on or off), set again after the page joins again.
  var STICKY = { transcribe: 1, speakers: 1, raiseHand: 1, setMic: 1, setCamera: 1, watch: 1 };
  function post(sess, msg) {
    try { sess.iframe.contentWindow.postMessage(msg, '*'); return null; } catch (e) { return e; }
  }
  // After a session page joined again: its switches first, then every call it never answered and every call held meanwhile.
  function rejoined(sess) {
    if (sess.rb) {
      var rb = sess.rb; sess.rb = null;
      postApp({ type: 'rebroadcast', state: 'stopped', why: 'reload', title: rb.title, pos: rb.pos + (Date.now() - rb.at) / 1000, dur: 0, meetingId: sess.id });
    }
    Object.keys(sess.sticky).forEach(function (op) {
      post(sess, Object.assign({ ns: NS, op: op, ref: 's' + Math.random().toString(36).slice(2), id: sess.id }, sess.sticky[op]));
    });
    sess.wait.forEach(function (w) { if (w.msg) post(sess, w.msg); });
    var held = sess.held; sess.held = [];
    held.forEach(function (msg) { post(sess, msg); });
  }
  function call(id, op, extra) {
    var sess = sessions.get(id);
    if (!sess || !sess.iframe || !sess.iframe.contentWindow) return Promise.reject(new Error('No such meeting.'));
    var ref = 'c' + Math.random().toString(36).slice(2);
    var msg = Object.assign({ ns: NS, op: op, ref: ref, id: id }, extra || {});
    if (STICKY[op]) sess.sticky[op] = extra || {};
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { sess.wait.delete(ref); reject(new Error('Meeting call timed out.')); }, 30000);
      sess.wait.set(ref, {
        msg: msg,
        resolve: function (r) { clearTimeout(t); resolve(r); },
        reject: function (e) { clearTimeout(t); reject(e); }
      });
      if (sess.rejoining) { sess.held.push(msg); return; }
      var err = post(sess, msg);
      if (err) { clearTimeout(t); sess.wait.delete(ref); reject(err); }
    });
  }

  var xferDone = new Set();
  var xferBags = new Map();

  function normLine(t) {
    return String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  // A bot's own microphone is never a transcript line. A line that repeats
  // one of the last things the bot spoke is the same voice, whoever it was
  // attributed to. The host still forwards a transcript the session already
  // emitted: the app made that audio and may want the line.
  function suppressBotLine(bot, text, forId, myId, recent) {
    if (!bot) return false;
    if (!forId || forId === myId) return true;
    var n = normLine(text);
    if (!n) return false;
    var list = recent || [];
    for (var i = 0; i < list.length; i++) if (normLine(list[i]) === n) return true;
    return false;
  }
  // Whisper writes silence and room noise as the captions it saw most in
  // training: "you", "you you", "Thank you.", "Thanks for watching!". A line
  // made only of those is not a line. A lowercase "you" after a finished
  // sentence ("Okay. you") is the same noise on the end of a real line.
  // -> the line to keep, or '' for none.
  // Whisper's own notation, never words: bracketed or parenthesised tags
  // ("[BLANK_AUDIO]", "(music)") and music marks. Whether anyone SPOKE is
  // decided by the clip's audio in the meeting page, never by the words:
  // a person who says "Thank you", "Bye" or "Amen" is written down.
  function dropWhisperNoise(text) {
    var t = String(text || '').replace(/\[[^\]]*\]|\([^)]*\)|[♪♫*]/g, ' ').replace(/\s+/g, ' ').trim();
    return normLine(t) ? t : '';
  }

  root.GifOS = root.GifOS || {};
  root.GifOS.meetHost = {
    join: join,
    leave: function (id) {
      return call(id, 'leave').then(function (r) { drop(id); return r; }, function (e) { drop(id); throw e; });
    },
    startRecording: function (id) { return call(id, 'startRecording'); },
    stopRecording: function (id) { return call(id, 'stopRecording'); },
    getRecording: function (id) { return call(id, 'getRecording'); },
    sendChat: function (id, text) { return call(id, 'sendChat', { text: text == null ? '' : String(text) }); },
    setTranscribe: function (id, on) { return call(id, 'transcribe', { on: !!on }); },
    sendXfer: function (id, xfer) { return call(id, 'sendXfer', { xfer: xfer || {} }); },
    list: function () {
      return Array.from(sessions.values()).map(function (s) {
        return { meetingId: s.id, room: s.room || '', link: s.link || '', control: !!s.control, bot: !!s.bot };
      });
    },
    setControl: function (id) {
      sessions.forEach(function (s) { s.control = s.id === id; });
    },
    setRemoteAllowed: function (on) { remoteOk = !!on; },
    raiseHand: function (id, on) { return call(id, 'raiseHand', { on: !!on }); },
    setMic: function (id, on) { return call(id, 'setMic', { on: !!on }); },
    setCamera: function (id, on, blur) {
      const msg = { on: !!on };
      if (blur === 0 || blur === 1 || blur === 2) msg.blur = blur;
      return call(id, 'setCamera', msg);
    },
    speak: function (id, audio) {
      audio = audio || {};
      return call(id, 'speak', {
        bytes: audio.bytes || null,
        mime: audio.mime ? String(audio.mime) : '',
        text: audio.text == null ? '' : String(audio.text),
        filler: !!audio.filler
      });
    },
    stopSpeaking: function (id) { return call(id, 'stopSpeaking'); },
    thinking: function (id, on) { return call(id, 'thinking', { on: !!on }); },
    watch: function (id, on) { return setWatch(id, !!on); },
    meetingState: function (id) { return call(id, 'meetingState', {}); },
    snapshot: function (id) { return call(id, 'snapshot', {}); },
    hostOrder: function (id) { return call(id, 'hostOrder', {}); },
    rebroadcast: function (id, blob, o) {
      if (!(typeof Blob === 'function' && blob instanceof Blob)) return Promise.reject(new Error('unplayable: Pass the video as a file.'));
      o = o || {};
      var msg = { blob: blob, title: o.title == null ? '' : String(o.title), at: Number(o.at) || 0 };
      if (o.blur === 0 || o.blur === 1 || o.blur === 2) msg.blur = o.blur;
      return call(id, 'rebroadcast', msg);
    },
    stopRebroadcast: function (id) { return call(id, 'stopRebroadcast', {}); },
    speakers: function (id, on) { return call(id, 'speakers', { on: !!on }); },
    speakerClips: function (id) { return call(id, 'speakerClips', {}); },
    shots: function (id) { return call(id, 'shots', {}); },
    suppressBotLine: suppressBotLine,
    dropWhisperNoise: dropWhisperNoise,
    onApp: function (win) { appWin = win || null; },
    clearApp: function () { appWin = null; },
    leaveAll: function () {
      var ids = Array.from(sessions.keys());
      return Promise.all(ids.map(function (id) {
        return call(id, 'leave').then(function () { drop(id); }, function () { drop(id); });
      }));
    }
  };

  // THE HOST'S BOT (the OS layer between the Meet page and a bot app; neither imports the other).
  // An app with the Meet ability may ask, once, to be woken whenever this device hosts a meeting
  // (gifos.meet.hostBot({ on: true, name })). The record lives on this device only. When the Meet
  // page starts hosting it calls summon(): a tab of that app already open answers on a
  // BroadcastChannel; otherwise the OS opens the app in a new tab and hands the wake over through
  // a one-time local note (read once, then deleted). Nothing here touches the network.
  var TM = (root.GifOS && root.GifOS.timings) || {};   // js/timings.js (HOSTBOT_*, SPK_*), loaded before this file
  var HB_KEY = 'gifos_host_bot', HB_NOTE = 'gifos_hb_', HB_CH = 'gifos-hostbot', HB_NOTE_MS = TM.HOSTBOT_NOTE_MS, HB_ACK_MS = TM.HOSTBOT_ACK_MS;
  function hbGet() {
    try {
      var r = JSON.parse(root.localStorage.getItem(HB_KEY) || 'null');
      return (r && typeof r === 'object' && r.appId && typeof r.hash === 'string') ? r : null;
    } catch (e) { return null; }
  }
  function hbSet(rec) {
    if (!rec || !rec.appId) return null;
    var hash = String(rec.hash || '').replace(/(^|&)hb=[^&]*/g, '').replace(/^#?&?/, '#');
    var out = { appId: String(rec.appId), name: String(rec.name || '').slice(0, 40), hash: hash, on: !!rec.on, at: Date.now() };
    try { root.localStorage.setItem(HB_KEY, JSON.stringify(out)); } catch (e) {}
    return out;
  }
  function hbId() { return 'hb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function hbChannel() { try { return typeof root.BroadcastChannel === 'function' ? new root.BroadcastChannel(HB_CH) : null; } catch (e) { return null; } }
  function hbOpen(rec, id, info) {
    try { root.localStorage.setItem(HB_NOTE + id, JSON.stringify({ at: Date.now(), info: info })); } catch (e) {}
    var w = null;
    try { w = root.open('run.html' + rec.hash + (rec.hash.length > 1 ? '&' : '') + 'hb=' + id, '_blank'); } catch (e) { w = null; }
    if (!w) { try { root.localStorage.removeItem(HB_NOTE + id); } catch (e) {} }
    return !!w;
  }
  // Meet page side. info: { link, password, tok, host, room }. -> { how: 'none' | 'running' | 'opened' | 'blocked', open() }
  function hbSummon(info) {
    var rec = hbGet();
    if (!rec || !rec.on) return Promise.resolve({ how: 'none' });
    var id = hbId();
    var ch = hbChannel();
    return new Promise(function (resolve) {
      var done = false;
      var finish = function (how) {
        if (done) return; done = true;
        try { if (ch) ch.close(); } catch (e) {}
        var out = { how: how, name: rec.name, appId: rec.appId };
        if (how === 'blocked') out.open = function () { return hbOpen(rec, hbId(), info); };
        resolve(out);
      };
      if (ch) {
        ch.onmessage = function (e) { var d = e && e.data; if (d && d.t === 'ack' && d.id === id) finish('running'); };
        try { ch.postMessage({ t: 'wake', id: id, appId: rec.appId, info: info }); } catch (e) {}
      }
      var noAnswer = function () { if (!done) finish(hbOpen(rec, id, info) ? 'opened' : 'blocked'); };
      if (ch) setTimeout(noAnswer, HB_ACK_MS); else noAnswer();
    });
  }
  // App side (the runtime that mounts the app): the wake this tab was opened for, read once.
  function hbTakeNote(id) {
    if (!id) return null;
    var k = HB_NOTE + id, raw = null;
    try { raw = root.localStorage.getItem(k); root.localStorage.removeItem(k); } catch (e) { raw = null; }
    // Old notes another tab never collected are cleared as they are found.
    try {
      for (var i = root.localStorage.length - 1; i >= 0; i--) {
        var key = root.localStorage.key(i);
        if (!key || key.indexOf(HB_NOTE) !== 0) continue;
        var o = null; try { o = JSON.parse(root.localStorage.getItem(key)); } catch (e) { o = null; }
        if (!o || !(Date.now() - (+o.at || 0) < HB_NOTE_MS)) root.localStorage.removeItem(key);
      }
    } catch (e) {}
    try { var n = JSON.parse(raw || 'null'); return (n && Date.now() - (+n.at || 0) < HB_NOTE_MS) ? n.info : null; } catch (e) { return null; }
  }
  // A running tab of the registered app answers wakes for it. -> stop()
  function hbListen(appId, deliver) {
    var ch = hbChannel();
    if (!ch) return function () {};
    ch.onmessage = function (e) {
      var d = e && e.data;
      if (!d || d.t !== 'wake' || d.appId !== appId) return;
      var rec = hbGet();
      if (!rec || !rec.on || rec.appId !== appId) return;
      try { ch.postMessage({ t: 'ack', id: d.id }); } catch (err) {}
      deliver(d.info || {});
    };
    return function () { try { ch.close(); } catch (e) {} };
  }

  // SPEAKER CLIPS (a bot seat that records for a transcript). One recorder per person, cut at the
  // pauses: a clip runs from the end of that person's last utterance to the end of this one, so a
  // first syllable is never lost, and a quiet stretch is thrown away. Pure state machine first (node
  // tests drive it), then the browser part that feeds it levels and owns the MediaRecorders.
  var SEG = { th: 0.012, hangMs: TM.SPK_HANG_MS, maxMs: TM.SPK_MAX_MS, idleMs: TM.SPK_IDLE_MS, minMs: TM.SPK_MIN_MS };
  function segmenter(opts) {
    var o = {}; var k; for (k in SEG) o[k] = SEG[k]; if (opts) for (k in opts) o[k] = opts[k];
    var clipAt = null, speaking = false, speechAt = 0, lastVoice = 0, voiced = 0, prevAt = 0;
    return {
      opts: o,
      start: function (now) { clipAt = now; speaking = false; voiced = 0; prevAt = now; },
      // level: RMS 0..1. -> null, or { cut: 'keep', at, end } (a clip with speech ends now) or { cut: 'drop' } (silence, start over)
      feed: function (level, now) {
        if (clipAt === null) this.start(now);
        var dt = Math.max(0, now - prevAt); prevAt = now;
        if (level > o.th) { if (!speaking) { speaking = true; speechAt = now; } lastVoice = now; voiced += dt; }
        if (speaking && (now - lastVoice > o.hangMs || now - speechAt >= o.maxMs)) {
          var r = voiced >= o.minMs ? { cut: 'keep', at: speechAt, end: lastVoice, clipAt: clipAt } : { cut: 'drop' };
          this.start(now);
          return r;
        }
        if (!speaking && now - clipAt > o.idleMs) { this.start(now); return { cut: 'drop' }; }
        return null;
      }
    };
  }
  // sources() -> [{ id, name, lang, stream }]. Clips stay in this page's memory until take() hands them over.
  function speakerRec(sources, opts) {
    opts = opts || {};
    var Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx || typeof root.MediaRecorder !== 'function') throw new Error('This browser cannot record speakers.');
    var ac = new Ctx(), live = new Map(), clips = [], timer = null, on = true, tickMs = opts.tickMs || TM.SPK_TICK_MS;
    var mime = (root.MediaRecorder.isTypeSupported && root.MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) ? 'audio/webm;codecs=opus' : '';
    function newRec(s) {
      var parts = [];
      var r = new root.MediaRecorder(new MediaStream(s.track ? [s.track] : s.stream.getAudioTracks()), mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      r.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
      r.start();
      return { r: r, parts: parts };
    }
    function cut(s, keep, meta) {
      var old = s.rec;
      s.rec = on ? newRec(s) : null;
      if (!old) return;
      old.r.onstop = function () {
        if (!keep) { old.parts.length = 0; return; }
        var blob = new Blob(old.parts, { type: old.r.mimeType || mime || 'audio/webm' });
        old.parts.length = 0;
        clips.push({ id: s.id, name: s.name, lang: s.lang, at: meta.at, end: meta.end, clipAt: meta.clipAt, mime: blob.type, blob: blob });
      };
      try { old.r.stop(); } catch (e) {}
    }
    function sync() {
      var seen = new Set();
      var list = [];
      try { list = sources() || []; } catch (e) { list = []; }
      list.forEach(function (src) {
        if (!src || !src.id || !src.stream) return;
        var tr = src.stream.getAudioTracks && src.stream.getAudioTracks().filter(function (t) { return t.readyState === 'live'; })[0];
        if (!tr) return;
        seen.add(src.id);
        var s = live.get(src.id);
        if (s && s.track !== tr) { stopOne(s, true); s = null; }
        if (s) { s.name = src.name || s.name; s.lang = src.lang || s.lang; return; }
        var an = ac.createAnalyser(); an.fftSize = 1024;
        var node = ac.createMediaStreamSource(new MediaStream([tr]));
        node.connect(an);
        s = { id: src.id, name: src.name || '', lang: src.lang || '', stream: src.stream, track: tr, an: an, node: node, buf: new Float32Array(an.fftSize), seg: segmenter(opts.seg) };
        s.rec = newRec(s);
        s.seg.start(Date.now());
        live.set(src.id, s);
      });
      live.forEach(function (s, id) { if (!seen.has(id)) stopOne(s, true); });
    }
    function stopOne(s, keepSpeech) {
      live.delete(s.id);
      try { s.node.disconnect(); } catch (e) {}
      // Whatever was being said when the person left (or recording stopped) is kept.
      var r = s.seg.feed(0, Date.now() + s.seg.opts.hangMs + 1);
      var keep = keepSpeech && r && r.cut === 'keep';
      var was = on; on = false; cut(s, keep, r || {}); on = was;
    }
    var syncAt = 0;
    function tick() {
      var now = Date.now();
      if (now - syncAt > TM.SPK_SYNC_MS) { syncAt = now; sync(); }
      live.forEach(function (s) {
        s.an.getFloatTimeDomainData(s.buf);
        var sum = 0; for (var i = 0; i < s.buf.length; i++) sum += s.buf[i] * s.buf[i];
        var r = s.seg.feed(Math.sqrt(sum / s.buf.length), now);
        if (r) cut(s, r.cut === 'keep', r);
      });
    }
    try { if (ac.state === 'suspended') ac.resume(); } catch (e) {}
    sync();
    timer = setInterval(tick, tickMs);
    return {
      // -> [{ id, name, lang, at, end, mime, bytes }]; handed over, then gone from this page
      take: function () {
        var out = clips.splice(0, clips.length);
        return Promise.all(out.map(function (c) {
          return c.blob.arrayBuffer().then(function (b) { var x = { id: c.id, name: c.name, lang: c.lang, at: c.at, end: c.end, clipAt: c.clipAt, mime: c.mime, bytes: b }; c.blob = null; return x; });
        }));
      },
      held: function () { return clips.length; },
      speakers: function () { return Array.from(live.values()).map(function (s) { return { id: s.id, name: s.name, lang: s.lang }; }); },
      stop: function () {
        if (!on) return Promise.resolve();
        clearInterval(timer); timer = null;
        Array.from(live.values()).forEach(function (s) { stopOne(s, true); });
        on = false;
        // MediaRecorder hands its last data on a later task.
        return new Promise(function (r) { setTimeout(r, TM.SPK_DRAIN_MS); }).then(function () { try { ac.close(); } catch (e) {} });
      },
      // Throw every clip away (the host's order was withdrawn or discarded).
      drop: function () { clips.length = 0; }
    };
  }
  root.GifOS.hostBot = { get: hbGet, set: hbSet, summon: hbSummon, takeNote: hbTakeNote, listen: hbListen };
  root.GifOS.speakerRec = { segmenter: segmenter, start: speakerRec };

  // Child side. The parent installs nothing here; run.html calls install()
  // only when the hash says this document is a session.
  root.GifOS.meetSession = {
    install: function (ops) {
      if (root.__gifosMeetSessOn) return;
      root.__gifosMeetSessOn = true;
      ops = ops || {};
      root.addEventListener('message', function (e) {
        if (e.source !== root.parent) return;
        var d = e.data;
        if (!d || d.ns !== NS || typeof d.op !== 'string') return;
        var fn = ops[d.op];
        var reply = function (op, extra) {
          try { root.parent.postMessage(Object.assign({ ns: NS, op: op, ref: d.ref || '' }, extra || {}), '*'); } catch (err) {}
        };
        if (typeof fn !== 'function') { reply('error', { error: 'Unknown session op.' }); return; }
        Promise.resolve().then(function () { return fn(d); }).then(function (result) {
          if (d.op === 'join') reply('joined', result || {});
          else reply('result', { result: result });
        }, function (err) {
          reply('error', { error: String(err && err.message || err) });
        });
      });
      try { root.parent.postMessage({ ns: NS, op: 'ready' }, '*'); } catch (e) {}
    },
    emit: function (event) {
      try { root.parent.postMessage({ ns: NS, op: 'event', event: event }, '*'); } catch (e) {}
    },
    // Reassemble a data-channel transfer. Callers send ordered chunks; a
    // repeat of a finished id is ignored so a second path cannot double-fire.
    takeXfer: function (m, emit) {
      if (!m || typeof m.id !== 'string' || xferDone.has(m.id)) return;
      var n = m.n | 0;
      if (n < 1 || n > 8000) return;
      var i = m.i | 0;
      if (i < 0 || i >= n || typeof m.b64 !== 'string') return;
      var bag = xferBags.get(m.id);
      if (!bag) {
        bag = { n: n, parts: new Array(n), got: 0, name: m.name || 'download', mime: m.mime || 'application/octet-stream' };
        xferBags.set(m.id, bag);
      }
      if (bag.parts[i] == null) { bag.parts[i] = m.b64; bag.got++; }
      if (bag.got < bag.n) return;
      var chunks = [];
      var total = 0;
      for (var p = 0; p < bag.n; p++) {
        var bin = '';
        try { bin = atob(bag.parts[p] || ''); } catch (e) { bin = ''; }
        var u = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j);
        chunks.push(u);
        total += u.length;
      }
      var out = new Uint8Array(total);
      var o = 0;
      for (var c = 0; c < chunks.length; c++) { out.set(chunks[c], o); o += chunks[c].length; }
      xferBags.delete(m.id);
      xferDone.add(m.id);
      if (xferDone.size > 200) xferDone.clear();
      if (typeof emit === 'function') emit({ type: 'xfer', id: m.id, name: bag.name, mime: bag.mime, bytes: out.buffer });
    }
  };
})(window);
