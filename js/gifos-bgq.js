/*
 * gifos-bgq.js — SOUND FIRST: the one gate for a meeting page's big background downloads.
 * Layer: Media plane (files.json "mediaLib").
 *
 * A call link opened on a weak link (a phone on a slow mobile connection, a laptop on a weak hotspot) shares that one
 * link between the call and every other download the page makes. A speech model of tens of megabytes started at the
 * join holds the line for minutes, and the person hears nothing until it is done. So a meeting page starts a big
 * download (the on-device captions' speech model, the Whisper app) only:
 *   - after the call's first sound has arrived (the first packets of an inbound voice) and the call has then had
 *     BGQ_QUIET_MS to settle (the other links of the meeting still forming), or, when nobody else is speaking to
 *     this page, after it has been in its meeting for BGQ_ALONE_MS;
 *   - and, on a link this page has measured, only when the download fits: its bytes at BGQ_SHARE_PCT of the
 *     measured rate take no longer than BGQ_ITEM_MAX_MS. A download that does not fit waits (its caller says so to the
 *     person) and starts when a later measure says it fits (a faster connection), never on a guess.
 * A started download is paced: its body is read no faster than BGQ_SHARE_PCT of the measured rate, so the call keeps
 * the rest of the link. A page with no meeting (nothing armed this gate) is never held.
 *
 * The rate is this page's own: the bytes and times of what it has already loaded over the network (Resource Timing),
 * else this device's last measure (kept BGQ_RATE_KEEP_MS), else the browser's own estimate (navigator.connection).
 *
 *   GifOS.bgq.arm(inMeeting)      the meeting: inMeeting() is true while this page is in its meeting
 *   GifOS.bgq.track(track, pc)    the meeting: an inbound audio track (its first packets are the call's first sound) and its
 *                                 peer connection (the call's own path: round trip and concealment, see THE CALL'S OWN PATH)
 *   GifOS.bgq.start(job)          job {what, bytes, onWait(why)}: Promise of {pace(reader) -> reader} when the job may
 *                                 start; onWait('sound' | 'link' | 'call') is called while it waits, once per reason
 *   GifOS.bgq.rate()              the measured rate of this page's link in bytes per second (0: not measured)
 *   GifOS.bgq.state()             what the gate knows (tests)
 *   GifOS.bgq.sound()             a Promise that settles when the call's first sound has arrived
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  if (GifOS.bgq) return;
  const T = () => GifOS.timings || {};
  const now = () => Date.now();
  const st = { armed: false, inMeeting: null, soundAt: 0, inSince: 0, open: false, openWhy: '', measured: 0, waits: [] };
  let tick = null;

  // THE RATE: this page's goodput over the network: every byte it has loaded over the wire (Resource Timing transferSize; one
  // answered from a cache has 0) over the time any of them was arriving (the union of their responseStart..responseEnd). A
  // single file's own time says nothing on a multiplexed connection (a stylesheet can arrive in one burst after waiting
  // behind the bundle), and fewer than RATE_MIN_BYTES say more about the round trip than about the link.
  const RATE_MIN_BYTES = 262144;
  function measure() {
    try {
      const list = root.performance && root.performance.getEntriesByType ? root.performance.getEntriesByType('resource') : [];
      const iv = []; let bytes = 0;
      for (const e of list) {
        const b = e.transferSize || 0;
        if (b > 0 && e.responseEnd > e.responseStart && e.responseStart > 0) { bytes += b; iv.push([e.responseStart, e.responseEnd]); }
      }
      if (bytes >= RATE_MIN_BYTES && iv.length) {
        iv.sort((x, y) => x[0] - y[0]);
        let ms = 0, a0 = iv[0][0], a1 = iv[0][1];
        for (const [x, y] of iv) { if (x > a1) { ms += a1 - a0; a0 = x; a1 = y; } else if (y > a1) a1 = y; }
        ms += a1 - a0;
        const bps = ms > 0 ? bytes / (ms / 1000) : 0;
        if (bps && Math.round(bps) !== Math.round(st.measured)) { st.measured = bps; keep(bps); }
      }
    } catch (e) {}
    return st.measured;
  }
  // A measure is kept on the device for BGQ_RATE_KEEP_MS, so a return visit that loads everything from its own cache
  // (nothing to measure) still knows the link it is most likely on.
  const KEY = 'gifos_bgq_rate';
  function kept() {
    try { const v = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (v && v.bps > 0 && now() - v.at < T().BGQ_RATE_KEEP_MS) return v.bps; } catch (e) {}
    return 0;
  }
  function keep(bps) {
    try { root.localStorage.setItem(KEY, JSON.stringify({ bps: Math.round(bps), at: now() })); } catch (e) {}
  }
  // During a call the call's own path estimate (its congestion control's available bitrate) caps the rate: a line can turn
  // weak after the page loaded (a laptop moving onto a phone's hotspot), and the page's load then says nothing about it.
  function rate() {
    const r = rate0();
    return callUp() && health.out ? (r ? Math.min(r, health.out) : health.out) : r;
  }
  function rate0() {
    const m = measure();
    if (m) return m;
    const k = kept();
    if (k) return k;
    try {
      const c = root.navigator && (root.navigator.connection || root.navigator.webkitConnection);
      if (c && c.downlink > 0) return c.downlink * 125000;   // Mbit/s -> bytes/s
    } catch (e) {}
    return 0;
  }
  const share = () => Math.max(1, Math.min(100, T().BGQ_SHARE_PCT)) / 100;
  // A job fits when its bytes at the paced share of the link take no longer than BGQ_ITEM_MAX_MS. Not measured: it fits
  // (a page that loaded everything from its own cache has nothing to measure, and a guess never holds a download).
  function fits(bytes) {
    const r = rate();
    if (!bytes) return true;
    if (!r) return !callUp();   // while a call is up, a download never starts on a guess
    return (bytes / (r * share())) * 1000 <= T().BGQ_ITEM_MAX_MS;
  }

  // THE CALL'S OWN PATH. Every peer connection that carries an inbound voice is watched (getStats every BGQ_HEALTH_MS while
  // a job waits or runs): its round trip (the selected candidate pair) and the inbound voice's concealment. The call is
  // STRAINED while its round trip is more than BGQ_RTT_RISE_PCT over the lowest seen, or more than BGQ_CONCEAL_PCT of the
  // voice was concealed since the last look: a big download then does not start, and one running pauses its reading
  // (the link's queue drains) until the call is clear again. A download is what fills a weak link's queue; a call that
  // was strained before it started is never blamed on it, but nothing starts on top of it either.
  const pcs = new Set();
  const health = { out: 0, rtt: 0, base: 0, conceal: 0, strained: false, at: 0, prev: new Map(), busy: false, timer: null, users: 0 };
  const callUp = () => { for (const pc of pcs) { if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') return true; } return false; };
  function look() {
    if (health.busy) return Promise.resolve(health);
    health.busy = true;
    const all = [];
    for (const pc of Array.from(pcs)) {
      if (pc.connectionState === 'closed') { pcs.delete(pc); continue; }
      try { all.push(pc.getStats().then((r) => ({ pc, r }), () => null)); } catch (e) {}
    }
    return Promise.all(all).then((list) => {
      let rtt = 0, concealed = 0, total = 0, out = 0;
      for (const x of list) {
        if (!x) continue;
        x.r.forEach((v) => {
          if (v.type === 'candidate-pair' && (v.nominated || v.selected || v.state === 'succeeded') && v.currentRoundTripTime > 0) rtt = Math.max(rtt, v.currentRoundTripTime * 1000);
          if (v.type === 'candidate-pair' && (v.nominated || v.selected || v.state === 'succeeded') && v.availableOutgoingBitrate > 0) out = out ? Math.min(out, v.availableOutgoingBitrate) : v.availableOutgoingBitrate;
          if (v.type === 'inbound-rtp' && (v.kind === 'audio' || v.mediaType === 'audio')) {
            const k = x.pc, p = health.prev.get(v.id + '|' + (k.__bgqId || (k.__bgqId = Math.random())));
            const c = v.concealedSamples || 0, n = v.totalSamplesReceived || 0;
            if (p && n > p.n) { concealed += Math.max(0, c - p.c); total += n - p.n; }
            health.prev.set(v.id + '|' + k.__bgqId, { c, n });
          }
        });
      }
      health.out = out / 8;   // the call's own estimate of its path, bytes per second
      health.rtt = rtt; if (rtt && (!health.base || rtt < health.base)) health.base = rtt;
      health.conceal = total ? (100 * concealed) / total : 0;
      health.strained = (!!health.base && rtt > health.base * (1 + T().BGQ_RTT_RISE_PCT / 100)) || health.conceal > T().BGQ_CONCEAL_PCT;
      health.at = now(); health.busy = false;
      return health;
    }, () => { health.busy = false; return health; });
  }
  // the watch runs only while someone needs it (a waiting job, a paced reader)
  function watch(on) {
    health.users = Math.max(0, health.users + (on ? 1 : -1));
    if (health.users && !health.timer) health.timer = setInterval(() => { look().then(() => { if (st.waits.length) flush(); }); }, T().BGQ_HEALTH_MS);
    if (!health.users && health.timer) { clearInterval(health.timer); health.timer = null; }
  }

  // THE CALL'S FIRST SOUND
  function heard() {
    if (st.soundAt) return;
    st.soundAt = now();
    for (const r of soundWaits.splice(0)) r(st.soundAt);
    poll();
  }
  function track(t, pc) {
    if (t && t.kind === 'audio' && pc && typeof pc.getStats === 'function') pcs.add(pc);
    if (!t || t.kind !== 'audio' || st.soundAt) return;
    if (t.muted === false && t.readyState === 'live') { heard(); return; }
    try { t.addEventListener('unmute', heard, { once: true }); } catch (e) {}
  }
  // sound() -> a Promise of the moment the call's first sound arrived (the meeting page's last scripts wait for it)
  const soundWaits = [];
  function sound() { return st.soundAt ? Promise.resolve(st.soundAt) : new Promise((r) => soundWaits.push(r)); }
  function arm(inMeeting) {
    st.armed = true;
    if (typeof inMeeting === 'function') st.inMeeting = inMeeting;
    poll();
  }
  function poll() {
    if (tick) { clearTimeout(tick); tick = null; }
    if (!st.armed || st.open) { flush(); return; }
    const t = now();
    let inNow = false;
    try { inNow = !!(st.inMeeting && st.inMeeting()); } catch (e) {}
    if (inNow) { if (!st.inSince) st.inSince = t; } else st.inSince = 0;
    const quiet = T().BGQ_QUIET_MS, alone = T().BGQ_ALONE_MS;
    if (st.soundAt && t - st.soundAt >= quiet) { st.open = true; st.openWhy = 'sound'; }
    else if (!st.soundAt && st.inSince && t - st.inSince >= alone) { st.open = true; st.openWhy = 'alone'; }
    if (st.open) { flush(); return; }
    // the next look: when the quiet after the first sound ends, when the page has sat alone long enough, or (not in its
    // meeting yet) a quiet period from now
    tick = setTimeout(poll, st.soundAt ? quiet - (t - st.soundAt) : st.inSince ? alone - (t - st.inSince) : quiet);
  }
  // Waiting jobs: each starts once the gate is open and it fits; one that does not fit is looked at again on every
  // later measure (a paced download that ends, a page that loads more).
  function flush() {
    const open = !st.armed || st.open;
    const keep = [];
    for (const w of st.waits) {
      if (!open) { say(w, 'sound'); keep.push(w); continue; }
      if (callUp() && !health.at) { keep.push(w); look().then(flush); continue; }   // first read the call's own path
      if (!fits(w.job.bytes)) { say(w, 'link'); keep.push(w); continue; }
      if (callUp() && health.strained) { say(w, 'call'); keep.push(w); continue; }
      w.go();
    }
    st.waits = keep;
    if (keep.length && open && !tick) tick = setTimeout(() => { tick = null; flush(); }, T().BGQ_QUIET_MS);
    else if (open && tick && !keep.length) { clearTimeout(tick); tick = null; }
  }
  function say(w, why) {
    if (w.said[why]) return;
    w.said[why] = 1;
    try { if (typeof w.job.onWait === 'function') w.job.onWait(why); } catch (e) {}
  }

  // PACING: a reader whose read() hands over bytes no faster than the share of the measured link. With no measure the
  // reader is handed back as it is.
  function pacer() {
    return function pace(reader) {
      if (!reader || typeof reader.read !== 'function') return reader;
      if (!rate() && !callUp()) return reader;
      const t0 = now();
      let n = 0, held = 0, live = true;
      watch(true);
      const end = () => { if (live) { live = false; watch(false); } };
      return {
        read() {
          return reader.read().then((x) => {
            if (x.done || !x.value) { end(); return x; }
            n += x.value.length;
            const elapsed = now() - t0 - held;
            const r = rate(), due = r ? (n / (r * share())) * 1000 - elapsed : 0;
            const pace = due > 0 ? new Promise((res) => setTimeout(res, due)) : Promise.resolve();
            // while the call is strained the reading stops (its queue drains), and starts again when it is clear
            const clear = () => (callUp() && health.strained ? new Promise((res) => { const h0 = now(); setTimeout(() => { held += now() - h0; res(look().then(clear)); }, T().BGQ_HEALTH_MS); }) : Promise.resolve());
            return pace.then(clear).then(() => x);
          });
        },
        cancel(why) { end(); return reader.cancel(why); },
        releaseLock() { return reader.releaseLock(); },
      };
    };
  }
  function start(job) {
    job = job || {};
    return new Promise((resolve) => {
      const w = { job, said: {}, go: () => { watch(false); resolve({ pace: pacer() }); } };
      watch(true);
      st.waits.push(w);
      flush();
    });
  }
  function state() {
    return { call: callUp(), rtt: Math.round(health.rtt), rttBase: Math.round(health.base), conceal: +health.conceal.toFixed(2), strained: health.strained, armed: st.armed, open: st.open, openWhy: st.openWhy, soundAt: st.soundAt, inSince: st.inSince, rate: Math.round(rate()), measured: Math.round(st.measured), waiting: st.waits.map((w) => ({ what: w.job.what, bytes: w.job.bytes, fits: fits(w.job.bytes) })) };
  }
  GifOS.bgq = { arm, track, start, rate, state, heard, sound };
})(typeof self !== 'undefined' ? self : this);
