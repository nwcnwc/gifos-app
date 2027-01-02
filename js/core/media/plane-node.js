/*
 * GifOS Core: the media plane for a host with no browser (Node). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * The browser plane (media/plane-browser.js) carries out the core's media plan on a browser's primitives; this file
 * carries out the SAME plan on the Node media port: werift tracks and senders (the transport) and ports/webaudio.js
 * (a W3C-shaped AudioContext over Opus, which the host puts on the participant's global). The laws stay in the core
 * (outboundPlan, mainVideoChoice): this plane only reconciles the senders the plan names and reports what it did, as
 * plain data (planReported), exactly as the browser plane does. docs/media-plane.md "The media plan".
 *
 * WHAT IT CARRIES (plan v1): the main senders per link (cam/mic slots, parks, the viewer park, hold), my voice (the
 * agent's voice track (the core's botVoiceTrack, model.me.botVoice()), made by meet-agent through the port's AudioContext; else a microphone track
 * the host gave me), and my camera when the host gave me one and no blur applies. Received tracks reach the core
 * through the pc's ontrack as on a page (claims, meters through the port's AudioContext, the agent's audio.in).
 * MY FACE: the camera track the host gave. With the camera off no video leaves (a card: every viewer draws my avatar
 * or initial). A REBROADCAST: the host plays a file into a picture track and a sound track of its own and hands them
 * over with rbStart, as the browser plane takes them from a playing <video>. WHAT IT CANNOT MAKE YET: a blurred camera
 * or rebroadcast (no blur pipe: under a blur no picture leaves) and a screen; those report no-track.
 * Duty slots (sdm / sub / sgs) are read off the jobs this plane actually holds. This plane folds a mix row's audio on
 * the port's AudioContext and ships that fold with a claimed picture when the row has one. A row whose picture is
 * {pack} ships when packFor has a live track (room, pipe, prod, l14), and the fold rides with it. With no pack track
 * the row ships nothing, so an owed duty stays 'no-track'.
 * The host's video port (vp8Port) paints each pack in the core's packIn plan: one packer per key, tiles from decoded
 * tracks, encoded in the port's worker. A cost governor slows a pack that spends more than its share of one core.
 *
 * Install: the host links the core with no media part, hands the declared nones, then calls
 * GifOS.planeNode.install(meeting.media, meeting.core) before meeting.run(). Each name below replaces its stand-in.
 * Layer: Media plane.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};

  function install(M, C) {
    // The video port paints the packs. With no port, packFor stays null and a {pack} row ships nothing.
    const videoPort = root.vp8Port || null;
    const def = (name, value) => Object.defineProperty(M, name, { value, writable: true, configurable: true, enumerable: true });
    // The browser plane assigns these from GifOS.timings. A null none makes a core `>` true on the next pass.
    M.MOS_GRACE = GifOS.timings.MOS_GRACE;
    M.MOS_SETTLE = GifOS.timings.MOS_SETTLE;
    M.STG_PIC_LIVE_MS = GifOS.timings.STG_PIC_LIVE_MS;
    M.STG_ZERO_MS = GifOS.timings.STG_ZERO_MS;
    const live = (t) => !!t && t.readyState !== 'ended' && !t.stopped;
    let xvCheck = null;   // the explicit-content check (the shared media module), made below with this plane's adapter

    // THE VOICE MY MAIN AUDIO SENDERS CARRY: the agent's voice while it speaks, else my microphone (if the host gave one).
    function mainAudioTrack() {
      const b = C.model.me.botVoice();
      if (live(b)) return b;
      const c = C.model.me.carryVoice();
      if (live(c)) return c;
      const ls = C.localStream;
      return gateEnabled((ls && ls.getAudioTracks()[0]) || null);
    }
    // A MUTED MICROPHONE SENDS NOTHING (NODEPARITY #7): werift ignores a track's `enabled`, so a mic the core or a person switched
    // off (enabled = false: a self-mute, a group mute, the door) would keep sending whatever the host writes into it. The
    // track the host handed me is held to its flag where its packets are written: while it is off, nothing is delivered to any
    // sender (a page's encoder sends silence for the same flag; here the senders send nothing, like DTX).
    function gateEnabled(t) {
      if (!t || t._gifosGate || t.remote || typeof t.writeRtp !== 'function') return t;
      const orig = t.writeRtp;
      t.writeRtp = function (pkt) { if (t.enabled === false) { t._gifosGated = (t._gifosGated || 0) + 1; return undefined; } return orig.apply(this, arguments); };
      t._gifosGate = 1;
      return t;
    }
    // MY MAIN PICTURE, as the core chose it (mainVideoChoice). A camera track the host gave me, unblurred, is sent as is,
    // and so is a rebroadcast's picture (rbStart). Camera off ('card') sends no video: every viewer draws my avatar or
    // initial. A camera or rebroadcast under a blur sends nothing (this plane has no blur pipe, and the raw picture never
    // leaves). A screen needs a source this plane does not have yet.
    function sentVideoTrack() {
      const c = C.mainVideoChoice();
      if (c.src === 'rebroadcast') { const v = C.rbNow && C.rbNow.v; return !live(v) ? null : c.blur > 0 ? holdTrack(v) : v; }
      if (c.src !== 'own-cam' || c.rowShare) return null;
      const ls = C.localStream, t = ls && ls.getVideoTracks()[0];
      return !live(t) ? null : c.blur > 0 ? holdTrack(t) : t;
    }
    // THE HELD PICTURE (ports/xv.js hold): this plane has no blur pipe, and a picture that simply stops leaves its last frame
    // on every viewer's screen. Under a blur the links carry a small mid-grey keyframe a second in the picture's codec instead,
    // so every viewer's last frame is replaced at once and nothing of the picture leaves. It runs only while it is sent.
    // No hold helper (a host older than it): nothing leaves, as before.
    function holdTrack(src) {
      return xvCheck ? xvCheck.held(src, (t) => { try { return M.sentVideoTrack() === t; } catch (e) { return false; } }) : null;
    }
    function stageVideoTrack() {
      const c = C.stageVideoChoice();
      return c && c.src === 'main' ? sentVideoTrack() : null;
    }
    // My stage beat's value (the core signs and sends it): my clock, times the picture word plus the frames my stage camera
    // has sent when its source counts them (an encoded-camera port does); the clock alone otherwise. A new track re-baselines.
    let picTrack = null, picBase = 0;
    function stgPicBeat(now) {
      const t = stageVideoTrack();
      if (!t || typeof t.gifosFrames !== 'function') { picTrack = null; return now; }
      const n = t.gifosFrames();
      if (picTrack !== t) { picTrack = t; picBase = n; }
      return now * C.STG_PIC_WORD + ((n - picBase) % C.STG_PIC_WORD);
    }
    function kick(p) {
      if (p.dc && p.dc.readyState === 'open') { C.dcSend(p, { k: 'rkick' }); if (C.hasPendingTx(p)) C.renegotiate(p); }
      else C.renegotiate(p);
    }
    // THE DUTY SENDERS, READ FOR THE PLAN'S REPORT: the track my job for that duty slot ('sdm' | 'sub' | 'sgs') to that peer
    // carries now, or null (no job, a parked job, a sender with no live track).
    function dutyTrack(pid, slot) {
      const job = C.mosJobs && C.mosJobs.get(slot + '>' + pid);
      if (!job || !job.active) return null;
      for (const sd of job.senders || []) { const t = sd && sd.track; if (t && t.readyState !== 'ended') return t; }
      return null;
    }
    // DEBUG LEVER (owed-duty evidence): while on, every duty job is parked and its wakes are refused. A stage copy is
    // not a duty, so a stubbed seat still forwards the stage feed.
    function dutyMuteTick() {
      if (!stubDuties.on || !C.mosJobs) return;
      stubDuties.parked = stubDuties.parked || [];
      for (const [jk, job] of C.mosJobs) if (job.active && C.dutyJob(jk)) {
        if (stubDuties.parked.indexOf(jk) < 0) stubDuties.parked.push(jk);
        C.setJobActive(jk, false);
      }
    }
    function stubDuties(on) {
      if (!C.DEBUG_ON) return false;
      stubDuties.on = !!on;
      if (stubDuties.on) dutyMuteTick();
      else { const was = stubDuties.parked || []; stubDuties.parked = []; for (const jk of was) C.setJobActive(jk, true); }
      try { refreshOutbound(); } catch (e) {}
      return stubDuties.on;
    }
    function dutyTick() {
      dutyMuteTick();
      let sig = '';
      if (C.mosJobs) for (const [jk, job] of C.mosJobs) if (C.dutyJob(jk)) sig += jk + (dutyTrack(job.to, job.key) ? '+' : '-') + ',';
      if (sig !== dutyTick.sig) { dutyTick.sig = sig; refreshOutbound(); }
    }
    // THE PLANE'S SIDE OF THE MEDIA PLAN: the core's one reconcile (reconcileMain, as the browser plane), on werift senders.
    function refreshOutbound() {
      const plan = C.outboundPlan();   // a held plan or a viewer's park is the reconcile's too
      C.reconcileMain(plan, M.sentVideoTrack(), M.mainAudioTrack(), kick, dutyTrack);   // through the published names (a test may stand a builder in)
    }
    // A late track (a voice that starts, a camera the host hands over): the plan's reconcile opens the missing main senders.
    function attachLocalTracks() { refreshOutbound(); }
    // A RECEIVED STREAM: a copy that comes back lands in the stream it left, so its old, ended track goes first.
    function dropEndedRemoteTracks(stream, track) {
      if (!stream || !track) return;
      for (const t of stream.getTracks()) if (t !== track && t.kind === track.kind && !live(t)) { try { stream.removeTrack(t); } catch (e) {} }
    }
    // THE OWED SLOTS, MEASURED (L29.5), as the browser plane does: per owed inbound duty slot of the core's inboundPlan,
    // {video, audio} each true when the RTP packets the port counted on that kind (werift onReceiveRtp) moved since my
    // last sample. Arrival, never level; nothing announced or delivered reads not arriving.
    const rtpN = new WeakMap(), owedPk = new Map();
    function rtpCount(t) {
      if (!t) return 0;
      let c = rtpN.get(t);
      if (!c) { c = { n: 0, m: 0 }; rtpN.set(t, c); try { if (t.onReceiveRtp && typeof t.onReceiveRtp.subscribe === 'function') t.onReceiveRtp.subscribe((pkt) => { c.n++; if (pkt && pkt.header && pkt.header.marker) c.m++; }); } catch (e) {} }
      return c.n;
    }
    // Pictures that arrived on a video track: the RTP marker bit closes a frame (RFC 6184, RFC 7741), so this counts frames, not packets.
    function frameCount(t) { rtpCount(t); const c = rtpN.get(t); return c ? c.m : 0; }
    // Packets on a job's source track. The receiver's own count is the track's; this is the sender's.
    function countOnto(job, tr) {
      if (!job || !tr) return;
      if (!job.rtpN) job.rtpN = { n: 0 };
      const seen = countOnto.seen || (countOnto.seen = new WeakMap());
      let set = seen.get(job);
      if (!set) { set = new Set(); seen.set(job, set); }
      if (set.has(tr)) return;
      set.add(tr);
      try { if (tr.onReceiveRtp && typeof tr.onReceiveRtp.subscribe === 'function') tr.onReceiveRtp.subscribe(() => { job.rtpN.n++; }); } catch (e) {}
    }
    function owedMeasure() {
      if (typeof C.inboundPlan !== 'function' || typeof C.planMeasured !== 'function') return;
      const out = [], seen = new Set();
      for (const [pid, slot] of C.inboundPlan()) {
        const k = pid + '|' + slot, st = C.owedStream(pid, slot); seen.add(k);
        const n = { video: -1, audio: -1 };   // per kind (L29.5): the core keeps a tick for each
        if (st) for (const t of st.getTracks()) if (t && t.kind in n) { if (n[t.kind] < 0) n[t.kind] = 0; n[t.kind] += rtpCount(t); }
        const was = owedPk.get(k), sid = st ? st.id : null; owedPk.set(k, { sid, n });
        const moved = (kd) => n[kd] > 0 && !!was && was.sid === sid && n[kd] > was.n[kd];
        out.push([pid, slot, { video: moved('video'), audio: moved('audio') }]);
      }
      for (const k of Array.from(owedPk.keys())) if (!seen.has(k)) owedPk.delete(k);
      C.planMeasured('owed', out);
    }
    // The claim watchdog's map. The host's none is an empty Map; this replaces it so the core and this plane share one.
    const mosFb = new Map();
    def('mosFb', mosFb);
    // The row verdict and the dark rail sample on this same clock. A second timer would be a new bare wait, and a
    // test that stretches OWED_SAMPLE_MS (so this measurement never runs) must not grow a faster loop beside it.
    const owedT = setInterval(() => {
      try { owedMeasure(); } catch (e) {}
      try { rowAndWatch(); } catch (e) {}
      try { headArrSample(); } catch (e) {}
      try { feedSample(); } catch (e) {}
    }, GifOS.timings.OWED_SAMPLE_MS);
    if (owedT && typeof owedT.unref === 'function') owedT.unref();   // a measurement never keeps the host alive
    function peerAudioTracks(p) {
      const out = [];
      for (const s of [p && p.stream].concat((p && p.incoming) || [])) for (const t of (s && s.getAudioTracks ? s.getAudioTracks() : [])) if (out.indexOf(t) < 0) out.push(t);
      return out;
    }
    // No picture consumer on this plane: a claim's element stays null (the Core paths guarded by an element stay off). What a browser
    // reads off the element, "a frame was decoded into it since it was bound", is kept here as a count from the BIND: bound.get(claim)
    // = { track, base } with base = the track's frame count when the claim was bound to that track. The Core calls bindClaim again
    // and again while el is null, so an entry is made only when the claim has none or its newest live video track changed.
    const bound = new WeakMap();
    const newestVideo = (st) => { let t = null; if (st && typeof st.getVideoTracks === 'function') for (const v of st.getVideoTracks()) if (v && v.readyState !== 'ended') t = v; return t; };
    function bindClaim(rk, claim) {
      if (!claim) return;
      claim.el = null;
      const t = newestVideo(claim.stream), b = bound.get(claim);
      if (!t) return;
      if (!b || b.track !== t) bound.set(claim, { track: t, base: frameCount(t) });
    }
    function unbindClaim(rk, claim) { if (claim) { claim.el = null; bound.delete(claim); } }
    // an adopted element keeps its picture: the new claim takes over the old one's count when it rides the same track
    function adoptClaim(rk, neu, old) {
      if (!neu) return;
      neu.el = null;
      const o = old && bound.get(old), t = newestVideo(neu.stream);
      if (o && t && o.track === t) bound.set(neu, o); else bindClaim(rk, neu);
    }
    // PICTURE READ (NODEPIC), with the element's meaning: a CLAIM's frames are the pictures that reached this seat on its newest live
    // video track SINCE THE CLAIM WAS BOUND (an unbound claim has no element: 0 x 0 x 0, as a parked standby in a browser); w and h
    // are the real size when the port says it (track.gifosSize() -> { w, h }), else 1 x 1, and only once a picture arrived since the
    // bind. A bare stream or track (no claim) reads the track's total arrival.
    function picRead(x) {
      const none = { w: 0, h: 0, frames: 0 };
      try {
        const claim = !!(x && x.stream && typeof x.stream.getVideoTracks === 'function');
        const st = !x ? null : claim ? x.stream : typeof x.getVideoTracks === 'function' ? x : null;
        let t = newestVideo(st);
        if (!t && x && x.kind === 'video' && x.readyState !== 'ended') t = x;
        if (!t) return none;
        let frames = frameCount(t);
        if (claim) {
          let b = bound.get(x);
          // A PRIMARY claim has its element from the claim on (the browser mints it at the claim); the Core binds it once, before its stream
          // may carry a video track, and never again for the same stream. So the primary's first read with a track binds it. A parked
          // standby is bound only by bindClaim (the wake) and reads 0 until then.
          if ((!b || b.track !== t) && C.mosIn) { for (const v of C.mosIn.values()) if (v === x) { b = { track: t, base: frameCount(t) }; bound.set(x, b); break; } }
          if (!b || b.track !== t) return none;
          frames -= b.base;
        }
        if (!(frames > 0)) return none;
        let w = 1, h = 1;
        try { const z = typeof t.gifosSize === 'function' ? t.gifosSize() : null; if (z && z.w > 0 && z.h > 0) { w = z.w | 0; h = z.h | 0; } } catch (e) {}
        return { w, h, frames };
      } catch (e) { return none; }
    }
    // An edge of my row's acting head (the core's rowActing, which also keeps the fail-back hold). The browser sets the
    // dark rail on the head's copy whenever the edge is not the way back, then re-sweeps. No tiles.
    function rowEdge(why, keep) {
      if (why !== 'back' && !keep) { const fb = mosFb.get('sdm'); if (fb) fb.dark = true; }
      schedReconcile();
    }
    // PLI upstream. True only when this claim's video receiver is allowed to send one; a refusal lets kfNeed fall through.
    function keyUp(claim, key) {
      void key;
      if (!claim || !claim.stream || typeof claim.stream.getVideoTracks !== 'function' || !claim.via) return false;
      const tr = claim.stream.getVideoTracks().filter((t) => t && t.readyState !== 'ended')[0];
      if (!tr) return false;
      const peer = C.peers && C.peers.get(claim.via);
      const pc = peer && peer.pc;
      if (!pc || typeof pc.getTransceivers !== 'function') return false;
      let rx = null;
      const txs = pc.getTransceivers();
      for (let i = 0; i < txs.length; i++) {
        const rcv = txs[i] && txs[i].receiver;
        if (!rcv) continue;
        const rt = rcv.track;
        // Same SSRC is the same picture when the claim stream's track object is not the transceiver's.
        if (rt === tr || (tr.ssrc != null && rt && rt.ssrc === tr.ssrc)) { rx = rcv; break; }
      }
      if (!rx || typeof rx.pliNegotiation !== 'function' || typeof rx.sendRtcpPLI !== 'function') return false;
      const ssrc = tr.ssrc != null ? tr.ssrc : (rx.track && rx.track.ssrc != null ? rx.track.ssrc : (typeof rx.fallbackSsrc === 'number' ? rx.fallbackSsrc : null));
      if (ssrc == null) return false;
      let neg = null;
      try { neg = rx.pliNegotiation(ssrc); } catch (e) { return false; }
      if (!neg || !neg.allowed) return false;
      try { const pr = rx.sendRtcpPLI(ssrc); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } catch (e) { return false; }
      return true;
    }
    function producerKey(key, fromPid) { void key; void fromPid; }
    // One MediaStream for this seat's own stage feed. Tracks are replaced on it; a new object would change every container.
    let ownStageSt = null;
    // The browser's self picture: the same stream the own-stage entries ship (my voice and my picture, the camera or
    // the avatar). carryIn marks its id (emit false) so a later claim of that id is not a second entry.
    function mySelfStream() { return ownStageStream(); }
    function ownStageStream() {
      // A rebroadcast's sound comes with its picture; a file with no sound sends none, not my voice (the browser plane's rule).
      const rb = C.rbNow && C.rbNow.v ? C.rbNow : null;
      const want = [rb ? rb.a : mainAudioTrack(), sentVideoTrack()].filter(live);
      if (!want.length) return null;
      if (!ownStageSt) ownStageSt = new MediaStream();
      syncTracks(ownStageSt, want);
      return ownStageSt.getTracks().length ? ownStageSt : null;
    }
    function syncTracks(st, want) {
      for (const t of st.getTracks()) if (want.indexOf(t) < 0) { try { st.removeTrack(t); } catch (e) {} }
      const have = st.getTracks();
      for (const t of want) if (have.indexOf(t) < 0) { try { st.addTrack(t); } catch (e) {} }
    }
    // shipTracks' pick, for one kind: unmuted first, the newest among equals.
    function shipKind(stream, kind) {
      if (!stream || typeof stream.getTracks !== 'function') return null;
      const c = stream.getTracks().filter((t) => t && t.kind === kind && t.readyState !== 'ended');
      if (!c.length) return null;
      const hot = c.filter((t) => !t.muted);
      const pick = hot.length ? hot : c;
      return pick[pick.length - 1];
    }
    function claimStream(side) {
      if (!side || side.own) return null;
      const box = side.sb ? C.mosStandby : C.mosIn;
      const ent = box && typeof box.get === 'function' ? box.get(side.in) : null;
      return ent && ent.stream;
    }
    // One source stream per job. A new id every sweep would reconcile the ship forever.
    // Ended track objects name a route but are not added: an empty memo keeps an established trackless job wanted.
    const fwdStreams = new Map();
    function trackObject(side, kind) {
      if (!side || side.own === 'stage') return false;
      const st = claimStream(side);
      if (!st) return false;
      try {
        const fn = kind === 'video' ? st.getVideoTracks : st.getAudioTracks;
        if (typeof fn === 'function') {
          const ts = fn.call(st);
          return !!(ts && ts[0]);
        }
        if (typeof st.getTracks === 'function') {
          for (const t of st.getTracks()) if (t && t.kind === kind) return true;
        }
      } catch (e) {}
      return false;
    }
    function streamFor(e) {
      if (!e) return null;
      if (e.own === 'stage') return ownStageStream();
      const want = [];
      try {
        // A picture pack and its fold leave together. No pack track, no ship, so an owed duty stays no-track.
        if (e.video && e.video.pack) {
          const v = packVideo(e.video);
          let a = null;
          if (e.audio && e.audio.mix) a = mixAudioTrack(e);
          else if (e.audio && e.audio.own === 'mic') a = live(mainAudioTrack()) ? mainAudioTrack() : null;
          else if (e.audio) a = shipKind(e.audio.own === 'stage' ? ownStageStream() : claimStream(e.audio), 'audio');
          // A product row names no fold. The browser hands the packer's whole stream to shipJob, and that stream
          // carries the row's voice. Take the same audio track so a parent can fold it.
          else a = packAudio(e.video);
          if (!v || (e.audio && !a)) return null;
          if (a) want.push(a);
          want.push(v);
        } else {
          let a = null;
          if (e.audio && e.audio.mix) a = mixAudioTrack(e);
          else if (e.audio && e.audio.own === 'mic') a = live(mainAudioTrack()) ? mainAudioTrack() : null;
          else if (e.audio) a = shipKind(e.audio.own === 'stage' ? ownStageStream() : claimStream(e.audio), 'audio');
          const v = e.video && shipKind(e.video.own === 'stage' ? ownStageStream() : claimStream(e.video), 'video');
          if (a) want.push(a);
          if (v) want.push(v);
        }
      } catch (e1) {}
      const jk = e.key + '>' + e.to;
      if (!want.length) {
        if (!trackObject(e.audio, 'audio') && !trackObject(e.video, 'video')) return null;
        let st = fwdStreams.get(jk);
        if (!st) { st = new MediaStream(); fwdStreams.set(jk, st); }
        return st;
      }
      let st = fwdStreams.get(jk);
      if (!st) { st = new MediaStream(); fwdStreams.set(jk, st); }
      syncTracks(st, want);
      return st.getTracks().length ? st : null;
    }
    function watchPli(sd, key) {
      if (!sd) return;
      const ask = () => { try { C.kfNeed(key); } catch (e) {} };
      try { if (sd.onPictureLossIndication && typeof sd.onPictureLossIndication.subscribe === 'function') sd.onPictureLossIndication.subscribe(ask); } catch (e) {}
      try { if (sd.onKeyFrameRequest && typeof sd.onKeyFrameRequest.subscribe === 'function') sd.onKeyFrameRequest.subscribe(ask); } catch (e) {}
    }
    function attachTrack(job, jk, p, tr) {
      void jk;
      try {
        if (tr.kind === 'audio' && !C.isStageJob(job.key)) { try { job.container.__solo = true; } catch (e) {} }
        const sd = C.addAux(p.pc, tr, job.container);
        if (!sd) { job.attachErr = 'error'; return null; }
        job.senders.push(sd); job.trackList.push(tr); job.srcTracks.push(tr);
        if (C.isStageJob(job.key)) C.stageSenders.add(sd); else C.lowSenders.add(sd);
        const held = typeof C.outgoingHeld !== 'undefined' && C.outgoingHeld;
        if (!job.active || (job.vParked && tr.kind === 'video') || held) {
          try { const pr = sd.replaceTrack(null); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } catch (e) {}
        }
        if (tr.kind === 'video') watchPli(sd, job.key);
        countOnto(job, tr);
        job.attachErr = null;
        return sd;
      } catch (e) { job.attachErr = (e && e.name) || 'error'; }
      return null;
    }
    function detachTrack(job, jk, p, idx) {
      void jk;
      const sd = job.senders[idx];
      C.auxSenders.delete(sd); C.stageSenders.delete(sd);
      if (p && p.pc) { C.auxDrop(p.pc, sd); C.stopAuxTx(p.pc, sd, job.key); }
      job.senders.splice(idx, 1); job.trackList.splice(idx, 1); job.srcTracks.splice(idx, 1);
    }
    function parkSender(sd, trackOrNull) {
      try { if (sd && typeof sd.replaceTrack === 'function') { const pr = sd.replaceTrack(trackOrNull); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } } catch (e) {}
    }
    function kickJob(pid) { const p = C.peers && C.peers.get(pid); if (p) kick(p); }
    function noteReship(row) {
      try {
        const w = typeof window !== 'undefined' ? window : globalThis;
        if (!w.__mosReship) w.__mosReship = [];
        w.__mosReship.push(row);
        if (w.__mosReship.length > 40) w.__mosReship.shift();
      } catch (e) {}
    }
    const shipContainers = new Map();
    function containerFor(jk) {
      let st = shipContainers.get(jk);
      if (!st) { st = new MediaStream(); shipContainers.set(jk, st); }
      return st;
    }
    function dropContainer(jk) { shipContainers.delete(jk); }
    function orphaned(job, p) {
      return !!(job && job.senders && job.senders.length && p && p.pc && typeof p.pc.getSenders === 'function' && !p.pc.getSenders().includes(job.senders[0]));
    }
    const attachFailAt = new Map();
    function attachFailed(to, gen) { return attachFailAt.get(to) === gen; }
    attachFailed.set = function (to, gen) { if (gen == null) attachFailAt.delete(to); else attachFailAt.set(to, gen); };
    function jobPinned(jk) {
      let held = 0;
      try { held = (typeof window !== 'undefined' && window.__parkedJobs && window.__parkedJobs.get(jk)) || 0; } catch (e) { held = 0; }
      return !!(C.DEBUG_ON && (held > Date.now() || (stubDuties.on && C.dutyJob(jk))));
    }
    function swapTrack(job, jk, p, idx, track) {
      void jk; void p;
      const send = job.active && !job.carryOff && !(job.vParked && track && track.kind === 'video') && !(typeof C.outgoingHeld !== 'undefined' && C.outgoingHeld);
      if (send && job.senders[idx] && typeof job.senders[idx].replaceTrack === 'function') {
        try { const pr = job.senders[idx].replaceTrack(track); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } catch (e) {}
      }
      job.trackList[idx] = track; job.srcTracks[idx] = track;
      countOnto(job, track);
      return 'swap';
    }
    // Questions carryIn asks that the browser plane answers inside its own sweep. The pure routing answers live in
    // the core, including whether the room extends past my row. What remains here is Node machinery. A throw inside
    // carryIn drops the whole plan.
    // Lost is a missing claim, deadAt, the arrival watchdog's dark bit, or a stale beat.
    function stgLost(rk) {
      const f = C.mosIn && C.mosIn.get(rk); if (!f) return true;
      const fb = M.mosFb && typeof M.mosFb.get === 'function' ? M.mosFb.get(rk) : null;
      let stale = false; try { stale = typeof C.stgStale === 'function' && C.stgStale(rk); } catch (e) {}
      return !!(f.deadAt || (fb && fb.dark) || stale);
    }
    // No tiles: a null-safe kind check for parkSender. The browser reads trackList on a painted job.
    function jobVideoAt(job, i) { return !!(job && job.trackList && job.trackList[i] && job.trackList[i].kind === 'video'); }
    // No pipe lane and no tiles: replaceTrack on the job only. The browser also pauses the picture pipe.
    function stgCarry(rk, on, pri, onlyTo) {
      if (!C.mosJobs) return;
      for (const job of C.mosJobs.values()) {
        if (job.upKey !== rk || !job.active || !job.senders) continue;
        if (on ? !job.carryOff : !(pri && C.stgFedBy(job, pri))) continue;
        if (!on && onlyTo && job.to !== onlyTo) {
          if (job.carryOff) {
            job.carryOff = false;
            for (let i = 0; i < job.senders.length; i++) { const t = job.trackList[i], sd = job.senders[i]; if (t && sd && typeof sd.replaceTrack === 'function') { try { const pr = sd.replaceTrack(t); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {} } }
          }
          continue;
        }
        job.carryOff = !on;
        for (let i = 0; i < job.senders.length; i++) {
          const t = job.trackList[i], sd = job.senders[i];
          if (!t || !sd || typeof sd.replaceTrack !== 'function') continue;
          try { const pr = sd.replaceTrack(on ? t : null); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {}
        }
      }
    }
    // (repaintRedun, swapPicNote, stgFoNote, rowMixHeadArrives, headLinkUp, headSendsStale: below, after the sweep they re-run.)
    // Mix-minus questions. A throw inside carryIn drops the whole plan, so each answer stays inside its own try.
    // MY MIC AS A FOLD SOURCE. Cached by track identity: a fresh stream id would re-fold every sweep. Waiting
    // still asks iAmWaiting, and answers null until the voice exists.
    let micFoldSt = null, micFoldTr = null;
    function micFoldStream() {
      let waiting = false;
      try { waiting = typeof C.iAmWaiting === 'function' && C.iAmWaiting(); } catch (e) { waiting = false; }
      if (waiting) return null;
      const at = mainAudioTrack();
      if (!live(at)) { micFoldSt = null; micFoldTr = null; return null; }
      if (!micFoldSt || micFoldTr !== at) { micFoldSt = new MediaStream([at]); micFoldTr = at; }
      return micFoldSt;
    }
    function stageVoiceStream() {
      const st = mySelfStream();
      if (!st || typeof st.getAudioTracks !== 'function') return null;
      for (const t of st.getAudioTracks()) if (live(t)) return st;
      return null;
    }
    function partStream(ref) {
      if (!ref) return null;
      try {
        if (ref.own === 'mic') return micFoldStream();
        if (ref.own === 'stage') return stageVoiceStream();
        if (ref.seat) {
          if (typeof C.peerWaits === 'function' && C.peerWaits(ref.seat)) return null;
          const p = C.peers && typeof C.peers.get === 'function' ? C.peers.get(ref.seat) : null;
          if (!p) return null;
          let carried = null;
          try { carried = C.relayVia && typeof C.relayVia.get === 'function' ? C.relayVia.get(ref.seat) : null; } catch (e1) {}
          if (p.relayed) return (carried && carried.stream) || (p.video && p.video.srcObject) || null;
          return p.stream || (p.video && p.video.srcObject) || null;
        }
        if (ref.in) {
          const ent = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(ref.in) : null;
          return ent && ent.stream ? ent.stream : null;
        }
      } catch (e) {}
      return null;
    }
    function slotDark(rk) { try { const fb = mosFb.get(rk); return !!(fb && fb.dark); } catch (e) { return false; } }
    // A carried sdrow:q (not the head's own pipe) is hot while its audio packets moved inside the stall window.
    // Arrival, never a level: a quiet head still sends packets (2026-11-13).
    function carriedHot(q) {
      try {
        if (q == null || q === '') return false;
        const key = 'sdrow:' + q;
        const f = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(key) : null;
        if (!f || !f.stream) return false;
        let head = null;
        try { head = typeof C.occPid === 'function' ? C.occPid({ pc: 0, r: +q, i: 0 }) : null; } catch (e) { head = null; }
        if (head && String(f.via) === String(head)) return false;
        const n = kindCount(f.stream, 'audio');
        if (!(n >= 0)) return false;
        const now = Date.now();
        let slot = carriedSeen.get(key);
        if (!slot || slot.sid !== (f.stream.id || null)) { slot = { sid: f.stream.id || null, n: n, at: 0 }; carriedSeen.set(key, slot); return false; }
        if (n > slot.n) slot.at = now;
        slot.n = n;
        const stall = rowStall();
        return !!(slot.at && stall > 0 && now - slot.at <= stall);
      } catch (e) { return false; }
    }
    // One Opus quantum, plus the samples still sitting in the port source that reads this slot's audio track.
    // No source for that track: one more quantum. The port keeps the depth on the source node, not on stats().
    function hopMs(slot) {
      const q = (GifOS.timings && GifOS.timings.AUDIO_QUANTUM_MS) || 20;
      const fallback = q + q;
      try {
        const ent = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(slot) : null;
        const st = ent && ent.stream;
        const tr = st && typeof st.getAudioTracks === 'function' ? st.getAudioTracks()[0] : null;
        if (!tr) return fallback;
        const contexts = [];
        if (C.ac) contexts.push(C.ac);
        const liveSet = root.AudioContext && root.AudioContext._live;
        if (liveSet) for (const ctx of liveSet) if (contexts.indexOf(ctx) < 0) contexts.push(ctx);
        for (const ctx of contexts) {
          if (!ctx || !ctx._srcs) continue;
          for (const src of ctx._srcs) {
            const ms = src && src.mediaStream;
            if (!ms || typeof ms.getAudioTracks !== 'function' || !src._fifo || typeof src._fifo.len !== 'number') continue;
            let hit = false;
            for (const t of ms.getAudioTracks()) if (t === tr) hit = true;
            if (!hit) continue;
            const rate = src._rate || ctx.sampleRate || 0;
            if (!(rate > 0)) continue;
            return q + Math.max(0, Math.round(src._fifo.len / rate * 1000));
          }
        }
      } catch (e) {}
      return fallback;
    }
    // werift writeRtp does not fire onReceiveRtp. A camera this seat encodes is decoded the same way a remote one is.
    function hearLocal(track) {
      if (!track || track.remote || track._gifosHear) return track;
      const orig = track.writeRtp;
      if (typeof orig !== 'function' || !track.onReceiveRtp || typeof track.onReceiveRtp.execute !== 'function') return track;
      track.writeRtp = function (pkt) {
        const r = orig.apply(this, arguments);
        try { track.onReceiveRtp.execute(pkt); } catch (e) {}
        return r;
      };
      track._gifosHear = 1;
      return track;
    }
    function faceTrack(pid) {
      if (!pid) return null;
      if (pid === C.myId) {
        // My own cell shows what I send (the browser's meTile): the camera; with it off my cell is a card (no source).
        if (typeof C.iAmWaiting === 'function' && C.iAmWaiting()) return null;
        let t = null;
        try { t = sentVideoTrack(); } catch (e) { t = null; }
        return live(t) ? t : null;
      }
      if (typeof C.peerWaits === 'function' && C.peerWaits(pid)) return null;
      const p = C.peers && typeof C.peers.get === 'function' ? C.peers.get(pid) : null;
      const mine = p && p.stream && typeof p.stream.getVideoTracks === 'function' ? p.stream.getVideoTracks() : null;
      if (mine) for (let i = 0; i < mine.length; i++) if (live(mine[i])) return mine[i];
      const via = C.relayVia && typeof C.relayVia.get === 'function' ? C.relayVia.get(pid) : null;
      const relayed = via && via.stream && typeof via.stream.getVideoTracks === 'function' ? via.stream.getVideoTracks() : null;
      if (relayed) for (let i = 0; i < relayed.length; i++) if (live(relayed[i])) return relayed[i];
      return null;
    }
    function blockTrack(mosKey) {
      const f = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(mosKey) : null;
      const tracks = f && f.stream && typeof f.stream.getVideoTracks === 'function' ? f.stream.getVideoTracks() : null;
      if (!tracks) return null;
      for (let i = 0; i < tracks.length; i++) if (live(tracks[i])) return tracks[i];
      return null;
    }
    // The voice that belongs on a face tile: the same stream a mix part of that seat sums (partStream, one rule). The
    // video source is a decoder; this is the stream the fold sums.
    function audioStream(pid) {
      if (!pid) return null;
      return partStream(pid === C.myId ? { own: 'mic' } : { seat: pid });
    }
    // One decoder per track, freed when the last tile drops it.
    const readers = new Map();
    function takeSource(track) {
      if (!videoPort || typeof videoPort.source !== 'function') return null;
      if (!track.remote) hearLocal(track);
      let rec = readers.get(track);
      if (!rec) { rec = { src: videoPort.source(track), n: 0 }; readers.set(track, rec); }
      rec.n++;
      return rec.src;
    }
    function dropSource(track) {
      const rec = readers.get(track);
      if (!rec) return;
      rec.n--;
      if (rec.n > 0) return;
      try { if (rec.src && rec.src.close) rec.src.close(); } catch (e) {}
      readers.delete(track);
    }
    function tnum(name) {
      const n = GifOS.timings && GifOS.timings[name];
      return (typeof n === 'number' && isFinite(n) && n > 0) ? n : 0;
    }
    function budget() {
      let b = tnum('PACK_CPU_SHARE');
      try { const n = Number(root.PACK_CPU_SHARE); if (isFinite(n) && n > 0) b = n; } catch (e) {}
      try {
        if (typeof process !== 'undefined' && process.env && process.env.PACK_CPU_SHARE != null && process.env.PACK_CPU_SHARE !== '') {
          const n = Number(process.env.PACK_CPU_SHARE);
          if (isFinite(n) && n > 0) b = n;
        }
      } catch (e) {}
      return b;
    }
    function govOn() {
      try { if (C && C.DEBUG_ON) return true; } catch (e) {}
      try { if (root.DEBUG === 'on') return true; } catch (e) {}
      try { if (typeof process !== 'undefined' && process.env && process.env.DEBUG === 'on') return true; } catch (e) {}
      return false;
    }
    function govLog(key, fps, cell, share) {
      if (!govOn()) return;
      const s = (Math.round(share * 1000) / 1000).toFixed(3);
      console.log('pack-gov ' + key + ' fps=' + fps + ' cell=' + cell + ' share=' + s);
    }
    const packers = new Map();
    let govOverAt = 0, govUnderAt = 0;
    function shareOf(held, now) {
      const win = tnum('PACK_GOV_WINDOW_MS');
      const keep = [];
      let sum = 0;
      for (let i = 0; i < held.samples.length; i++) {
        const s = held.samples[i];
        if (win && now - s.at > win) continue;
        keep.push(s); sum += s.share;
      }
      held.samples = keep;
      return keep.length ? sum / keep.length : 0;
    }
    function takeFrames(held) {
      while (held.pend.length && held.enc.length) {
        const p = held.pend.shift();
        const enc = held.enc.shift() || 0;
        const ms = (p.paint || 0) + (p.present || 0) + enc;
        held.samples.push({ at: Date.now(), share: ms * p.fps / 1000 });
      }
    }
    function stepDown(held) {
      const floor = tnum('PACK_FPS_FLOOR'), div = tnum('PACK_FPS_DIV'), minCell = tnum('PACK_CELL_MIN_PX');
      if (floor && div && held.fps > floor) {
        const next = Math.max(floor, Math.floor(held.fps / div));
        if (next < held.fps) { held.fps = next; try { held.pk.setFps(next); } catch (e) {} return true; }
      }
      if (minCell && held.cell > minCell) {
        held.cell = minCell;
        try { held.pk.setCell(minCell); } catch (e) {}
        return true;
      }
      return false;
    }
    function stepUp(held) {
      const ceil = tnum('PACK_FPS_CEIL'), div = tnum('PACK_FPS_DIV'), full = tnum('PACK_CELL_PX');
      if (full && held.cell < full) { held.cell = full; try { held.pk.setCell(full); } catch (e) {} return true; }
      if (ceil && div && held.fps < ceil) {
        const next = Math.min(ceil, held.fps * div);
        if (next > held.fps) { held.fps = next; try { held.pk.setFps(next); } catch (e) {} return true; }
      }
      return false;
    }
    function govern() {
      const now = Date.now();
      let sum = 0, hot = null, hotS = -1, cool = null;
      for (const [key, held] of packers) {
        takeFrames(held);
        held.share = shareOf(held, now);
        sum += held.share;
        if (held.share > hotS) { hotS = held.share; hot = held; hot.keyName = key; }
        const full = tnum('PACK_CELL_PX'), ceil = tnum('PACK_FPS_CEIL');
        const room = (full && held.cell < full) || (ceil && held.fps < ceil);
        if (room && (!cool || held.cell < cool.cell || (held.cell === cool.cell && held.fps < cool.fps))) { cool = held; cool.keyName = key; }
      }
      const cap = budget(), margin = tnum('PACK_CPU_MARGIN'), hold = tnum('PACK_GOV_HOLD_MS');
      if (!(cap > 0) || !(hold > 0)) return;
      if (sum > cap) {
        govUnderAt = 0;
        if (!govOverAt) govOverAt = now;
        if (hot && now - govOverAt >= hold && stepDown(hot)) { govLog(hot.keyName, hot.fps, hot.cell, hot.share); govOverAt = now; }
      } else if (sum < cap - margin) {
        govOverAt = 0;
        if (!govUnderAt) govUnderAt = now;
        if (cool && now - govUnderAt >= hold && stepUp(cool)) { govLog(cool.keyName, cool.fps, cool.cell, cool.share); govUnderAt = now; }
      } else { govOverAt = 0; govUnderAt = 0; }
    }
    function stopPack(key) {
      const held = packers.get(key);
      if (!held) return;
      for (const rec of held.tiles.values()) dropSource(rec.track);
      try { held.pk.stop(); } catch (e) {}
      try { held.surf.close(); } catch (e) {}
      packers.delete(key);
    }
    function metaOf(pk) {
      const m = { n: pk.count(), cols: pk.cols() };
      let ids = null;
      try { ids = pk.cellIds ? pk.cellIds() : null; } catch (e) { ids = null; }
      if (ids && ids.length === m.n && ids.every((x) => typeof x === 'string' && x)) m.ids = ids;
      return m;
    }
    // The browser's applyTiles on this host. A tile with a picture is drawn and its voice summed with it; a tile whose
    // picture has not arrived (or a sound tile: a relayed part that carries no video) is summed into the pack's sound
    // and not drawn, and becomes a drawn tile when its picture arrives. A muted tile (its person is on Stage: the voice
    // rides the Stage) is drawn without sound.
    function syncTiles(held, tiles) {
      const xvArgs = held.xvArgs || (held.xvArgs = new Map());   // face tile id -> what it was set with (xvPackBlur)
      const next = new Map(), sounds = new Set();
      const list = Array.isArray(tiles) ? tiles : [];
      const voice = (t, ref) => {
        if (t.mute) return null;
        try {
          if (ref.face) return audioStream(ref.face);
          if (ref.in) { const f = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(ref.in) : null; return (f && f.stream) || null; }
        } catch (e) {}
        return null;
      };
      const soundOnly = (t, st) => {
        try { held.pk.delTile(t.id); } catch (e) {}
        if (!st || typeof held.pk.setSound !== 'function') return;
        try { held.pk.setSound(t.id, st); sounds.add(t.id); } catch (e) {}
      };
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (!t || t.id == null) continue;
        const ref = t.ref || {};
        const audioSt = voice(t, ref);
        if (t.sound) { soundOnly(t, audioSt); continue; }
        let track = null;
        try { track = ref.face ? faceTrack(ref.face) : (ref.in ? blockTrack(ref.in) : null); } catch (e) { track = null; }
        if (t.card && ref.face) {
          // A card (camera off): the cell keeps its place and id with no source; each viewer draws the card over it.
          const prevC = held.tiles.get(t.id);
          if (prevC) { if (prevC.track) dropSource(prevC.track); held.tiles.delete(t.id); }
          next.set(t.id, { track: null, src: null });
          try { if (typeof held.pk.delSound === 'function') held.pk.delSound(t.id); } catch (e) {}
          try { held.pk.setTile(t.id, t.ord, null, audioSt, { n: 1, cols: 1, ids: t.ids, lbl: t.lbl, fit: t.fit, pid: t.pid, card: true }); } catch (e) {}
          continue;
        }
        if (!live(track)) { soundOnly(t, audioSt); continue; }
        const prev = held.tiles.get(t.id);
        let rec = prev && prev.track === track ? prev : null;
        if (rec) held.tiles.delete(t.id);
        else {
          // the old picture leaves here, so the sweep below does not drop the tile just set
          if (prev) { if (prev.track) dropSource(prev.track); held.tiles.delete(t.id); }
          const src = takeSource(track);
          if (!src) { soundOnly(t, audioSt); continue; }
          rec = { track: track, src: src };
        }
        next.set(t.id, rec);
        try { if (typeof held.pk.delSound === 'function') held.pk.delSound(t.id); } catch (e) {}
        const meta = { n: t.n, cols: t.cols, ids: t.ids, lbl: t.lbl, fit: t.fit, pid: t.pid };
        // A PERSON'S FACE I ROLL INTO THE PACK (not my own cell: that is my outgoing picture, checked as 'me') goes in at Max
        // while the outgoing check holds it (tripped, or required and this seat cannot check: the core's xvOutHeld).
        const fpid = ref.face != null && String(ref.face) !== String(C.myId) ? String(ref.face) : null;
        if (fpid) { meta.blur = xvFaceBlur(fpid); xvArgs.set(t.id, { ord: t.ord, src: rec.src, au: audioSt, meta: meta, pid: fpid }); }
        try {
          held.pk.setTile(t.id, t.ord, rec.src, audioSt, meta);
        } catch (e) {}
      }
      for (const [id, prev] of held.tiles) {
        try { held.pk.delTile(id); } catch (e) {}
        if (prev.track) dropSource(prev.track);
      }
      held.tiles = next;
      for (const id of Array.from(xvArgs.keys())) if (!next.has(id)) xvArgs.delete(id);
      try { if (typeof held.pk.soundIds === 'function') for (const id of held.pk.soundIds()) if (!sounds.has(id)) held.pk.delSound(id); } catch (e) {}
    }
    function ensurePack(pack) {
      let held = packers.get(pack.key);
      if (held && held.surf && held.surf.dead) { stopPack(pack.key); held = null; }   // its encoder thread kept dying: build the pack again
      if (held) return held;
      const MM = GifOS.meshMedia;
      const ceil = tnum('PACK_FPS_CEIL'), cell = tnum('PACK_CELL_PX');
      if (!MM || typeof MM.createPacker !== 'function' || !videoPort || typeof videoPort.surface !== 'function' || !ceil) return null;
      const surf = videoPort.surface({ fps: ceil });
      let ac = null;
      try {
        if (!C.ac && typeof C.ensureAc === 'function') C.ensureAc();
        ac = C.ac && C.ac.state !== 'closed' ? C.ac : null;
      } catch (e) { ac = null; }
      const pk = MM.createPacker({ shape: pack.shape, fps: ceil, surface: surf, ac: ac });
      if (cell) { try { pk.setCell(cell); } catch (e) {} }
      const orig = surf.present.bind(surf);
      const enc = [];
      if (surf.costs && typeof surf.costs.push === 'function') {
        const push = surf.costs.push.bind(surf.costs);
        surf.costs.push = function (v) { enc.push(v); return push(v); };
      }
      surf.present = function () {
        const paint = pk.stats ? pk.stats().cost : 0;
        const t0 = Date.now();
        const r = orig();
        held.pend.push({ paint: paint || 0, present: Date.now() - t0, fps: held.fps });
        return r;
      };
      held = { pk: pk, surf: surf, tiles: new Map(), fps: ceil, cell: cell || 0, samples: [], pend: [], enc: enc, share: 0, keyName: pack.key };
      packers.set(pack.key, held);
      try { pk.start(); } catch (e) {}
      govLog(pack.key, held.fps, held.cell, 0);
      return held;
    }
    // A plan key with nothing to paint does not start an encoder. The clock would still fire.
    function drawable(pack) {
      const list = Array.isArray(pack && pack.tiles) ? pack.tiles : [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t && !t.sound && t.id != null) return true;
      }
      return false;
    }
    let blindSaid = false;
    // After carryIn, before mixIn: this sweep's packFor reads the packers this sweep filled.
    function syncPackers() {
      if (!videoPort) { if (!blindSaid) { blindSaid = true; C.planMeasured('blind', true); } return; }   // no picture library: I can show none, so none is owed to me
      let plan = [];
      try { plan = typeof C.packIn === 'function' ? (C.packIn() || []) : []; } catch (e) { plan = []; }
      const want = new Set();
      for (let i = 0; i < plan.length; i++) {
        const pack = plan[i];
        if (!pack || !pack.key || !drawable(pack)) continue;
        want.add(pack.key);
        const held = ensurePack(pack);
        if (held) syncTiles(held, pack.tiles);
      }
      for (const key of [...packers.keys()]) if (!want.has(key)) stopPack(key);
      try { govern(); } catch (e) {}
    }
    // THE EXPLICIT-CONTENT CHECK ON THIS HOST. The check is the shared media module (js/core/media/xvcheck.js, GifOS.xvCheck),
    // the same one the browser plane runs; this plane is its adapter, on tracks:
    //   its pictures, under the core's xvRequired: my own outgoing picture as it is before any blur (the camera, or a
    //     rebroadcast's picture) wherever the outgoing half is required and the picture would leave below Max (or is held, so
    //     it can lift): its newest keyframe, decoded per look; and every per-person face I roll into a pack I send: the pack's
    //     own decoded frame. Received video never leaves this seat today (no screen; an agent's video.in cannot open here),
    //     so the incoming half has no picture of its own;
    //   can it check: the host's model runner (ports/xv.js, the participant's xvPort) and a decoder for my own picture's codec;
    //   the faces it packs (xvPackBlur), its senders reconciled after each edge, and the held picture (ports/xv.js hold) that
    //   leaves in place of my picture while the core holds it.
    // CADENCE: the loop's phone profile (XV_DUTY_PHONE_PCT / XV_FIRST_DUTY_PHONE_PCT of one core, a look at least every
    // XV_GAP_MAX_PHONE_MS), no change sense (a picture is a keyframe decoded only when the loop looks: the low-effort rule).
    // MODELS: the check library loads them at the loop's first picture and drops them XV_UNLOAD_MS after none is left.
    let xvOwn = null;
    const xvFaceEls = new WeakMap();
    function xvFaceBlur(pid) { try { return C.xvOutHeld(pid) ? 2 : 0; } catch (e) { return 0; } }
    function xvPackBlur() {
      for (const held of packers.values()) {
        if (!held || !held.xvArgs) continue;
        for (const [id, a] of held.xvArgs) {
          const b = xvFaceBlur(a.pid);
          if ((a.meta.blur | 0) === b) continue;
          a.meta = Object.assign({}, a.meta, { blur: b });
          try { held.pk.setTile(id, a.ord, a.src, a.au, a.meta); } catch (e) {}
        }
      }
    }
    // My outgoing picture before any blur, as the core chose it (mainVideoChoice): the camera track or the rebroadcast's.
    function xvOwnTrack() {
      try {
        const ch = C.mainVideoChoice();
        if (ch.src === 'own-cam') { const ls = C.localStream; const t = ls && ls.getVideoTracks()[0]; return live(t) ? t : null; }
        if (ch.src === 'rebroadcast') { const v = C.rbNow && C.rbNow.v; return live(v) ? v : null; }
      } catch (e) {}
      return null;
    }
    function xvOwnPic(track) {
      if (xvOwn && xvOwn.track === track) return xvOwn;
      if (xvOwn && xvOwn.el) { try { xvOwn.el.close(); } catch (e) {} }
      xvOwn = null;
      if (!track) return null;
      const P = root.xvPort;
      let r = { el: null, why: 'engine' };
      try { if (P) r = P.ownPicture(track); } catch (e) { r = { el: null, why: 'engine' }; }
      xvOwn = { track: track, el: r.el, why: r.why };
      return xvOwn;
    }
    function xvSources() {
      const out = [];
      let outOn = true;
      try { outOn = !!C.xvRequired().out; } catch (e) { outOn = true; }
      if (!outOn) return out;
      const held = (id) => !!(C.xvTrip && C.xvTrip.has(id));
      const lv = (id) => { try { return C.xvLv(id) | 0; } catch (e) { return 2; } };
      const own = xvOwnPic(xvOwnTrack());
      if (own && own.el && (held('me') || lv('me') < 2)) out.push({ id: 'me', el: own.el });
      // 'me:stg' (a screen shared from the Row, its own outgoing picture) has no source here: this plane sends no screen.
      const P = root.xvPort;
      if (P) {
        const seen = new Set();
        for (const h of packers.values()) {
          if (!h || !h.xvArgs) continue;
          for (const a of h.xvArgs.values()) {
            if (seen.has(a.pid) || !a.src) continue;
            seen.add(a.pid);
            let el = xvFaceEls.get(a.src);
            if (!el) { el = P.facePicture(a.src); xvFaceEls.set(a.src, el); }
            out.push({ id: 'pk:' + a.pid, el: el });   // a rolled picture: the core reads its trip as the outgoing half's (xvOutHeld)
          }
        }
      }
      return out;
    }
    xvCheck = GifOS.xvCheck ? GifOS.xvCheck.make(C, {
      engine: () => {
        if (!root.xvPort) return 'engine';
        const own = xvOwnPic(xvOwnTrack());
        return own && own.why ? own.why : '';
      },
      watchOpts: () => ({ backend: root.xvPort.backend(), mobile: true, luma: () => null }),
      sources: xvSources,
      streamBlur: () => false,
      streamHold: () => {},
      packBlur: xvPackBlur,
      sdBig: () => false,
      edge: () => { try { refreshOutbound(); } catch (e) {} },
      heldPicture: (src, isSent) => { const H = root.xvHold; return H && typeof H.track === 'function' ? H.track(src, isSent) : null; },
    }) : null;
    function xvSync(on) { if (xvCheck) xvCheck.sync(on); else { try { C.xvCantSet('engine'); } catch (e) {} } }
    // THE gifos.tv THUMBNAIL of a seat with no screen (js/meet-tvair.js setThumbMaker: gifosAgent tv.list with thumbnail
    // 'auto', how a camera lists itself): my own picture's newest keyframe, 640 x 360, exactly as the Publish dialog takes
    // a still of the Stage: only while the Stage shows me clear (a thumbnail never shows clear what viewers see blurred),
    // never while the check holds my picture, and checked by the same video chain as every look (the verdict gifos.tv
    // stores beside it names that chain and its rule).
    function tvThumb() {
      const P = root.xvPort, X = GifOS.explicit && GifOS.explicit.video;
      const t = xvOwnTrack();
      if (!t) return Promise.resolve({ note: 'this seat sends no picture.' });
      let lv = 2;
      try { lv = C.blurLevelFor('me', false, false, 'stage') | 0; } catch (e) {}
      if (lv > 0) return Promise.resolve({ note: 'viewers see the Stage blurred.' });
      if (C.xvTrip && C.xvTrip.has('me')) return Promise.resolve({ note: 'the explicit-content check is holding the picture.' });
      const st = P && X && typeof P.still === 'function' ? P.still(t, 640, 360) : null;
      if (!st) return Promise.resolve({ note: 'this computer cannot check a still of this picture.' });
      const was = typeof X.loaded === 'function' && X.loaded();
      // models this look loaded with no check loop running are dropped after it (the loop's own idle unload is not armed)
      const done = (x) => { try { if (!was && !(xvCheck && xvCheck.state()) && typeof X.unload === 'function') X.unload(); } catch (e) {} return x; };
      return st.then((pic) => X.open({ backend: P.backend(), mobile: true }).then((chain) => chain.frame(pic)).then((r) => {
        if (!r || r.hit) return { note: 'it may show nudity or sexual content.' };
        // the look took a while (seconds on a small board): the Stage and the hold are read again before the upload
        let lv2 = 2;
        try { lv2 = C.blurLevelFor('me', false, false, 'stage') | 0; } catch (e) {}
        if (lv2 > 0 || (C.xvTrip && C.xvTrip.has('me'))) return { note: 'the picture changed while it was checked.' };
        return pic.jpeg(240 * 1024).then((jpeg) => ({ jpeg: jpeg, verdict: { m: 'xv-chain', v: X.RULE, ok: 1 } }));
      })).then(done, (e) => { done(); throw e; });
    }
    if (GifOS.tvAir && typeof GifOS.tvAir.setThumbMaker === 'function') GifOS.tvAir.setThumbMaker(tvThumb);
    function xvState() { return xvCheck ? xvCheck.state() : null; }
    function xvElHeld(el) { return xvCheck ? xvCheck.elHeld(el) : null; }
    function packFor(kind, skip) {
      if (!kind) return null;
      let key = null;
      if (kind === 'room') key = 'room';
      else if (kind === 'pipe') key = 'pipe:' + skip;
      else if (kind === 'prod') key = 'prod';
      else if (kind === 'l14') key = 'l14:' + skip;
      else return null;
      const held = packers.get(key);
      if (!held || !held.pk) return null;
      let n = 0, track = null, cols = 0;
      try { n = held.pk.count(); track = held.pk.track; cols = held.pk.cols(); } catch (e) { return null; }
      if (!(n > 0) || !live(track)) return null;
      const meta = metaOf(held.pk);
      if (!(meta.cols > 0)) meta.cols = cols;
      return { track: track, meta: meta };
    }
    function blockOf(rk) {
      try {
        const f = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(rk) : null;
        if (!(f && f.meta && f.meta.n)) return {};
        const m = { n: f.meta.n, cols: f.meta.cols || f.meta.n };
        if (Array.isArray(f.meta.ids) && f.meta.ids.length === m.n) m.ids = f.meta.ids.slice();
        if (typeof f.meta.alag === 'number') m.alag = f.meta.alag;
        return m;
      } catch (e) { return {}; }
    }
    // packIn's read-only questions, answered as the browser answers them: a face or a block is in the pack as soon as
    // there is something of it to carry (the browser: its element exists), not once its picture decodes. Its voice goes
    // into the pack's sound at once and its picture joins when the track arrives (syncTiles), so a row's voice never
    // waits for a picture. A throw is false.
    function faceLive(pid) {
      // A card (camera off) is a face with no picture: its cell stays, as on a page.
      try { return !!(faceTrack(pid) || audioStream(pid) || (typeof C.cardFor === 'function' && C.cardFor(pid))); } catch (e) { return false; }
    }
    function blockPicture(mosKey) {
      try { return !!blockTrack(mosKey); } catch (e) { return false; }
    }
    function blockLive(mosKey) {
      try { const f = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get(mosKey) : null; return !!(f && f.stream); } catch (e) { return false; }
    }
    function overlayTiny() {
      try {
        const tiny = GifOS.meshMedia && GifOS.meshMedia.stadiumTiny;
        if (typeof tiny !== 'function') return false;
        const n = C.model && C.model.members ? C.model.members.count() : 0;   // the head count people read (members)
        return !!tiny(n);
      } catch (e) { return false; }
    }
    // The meeting context, already open. Asking here must not create one: a fold that needs a context calls ensureAc.
    function mixReady() {
      try { return !!(C.ac && C.ac.state !== 'closed'); } catch (e) { return false; }
    }
    // ONE FOLD PER foldKey, on the meeting context. Sync matches the browser's foldSync: add a new part, follow a
    // changed stream id, drop a part that left. f._sid is partKey -> stream.id. The ear fold is built and not shipped.
    const downFolds = new Map();
    // earView: the ear fold as this seat plays it (the browser's downStreams key of the same name). One stream object
    // while the fold's track stands, so a reader that opened it keeps hearing through part changes.
    const downStreams = new Map();
    function earViewSync() {
      const f = downFolds.get('ear');
      let t = null;
      try { t = f && f.track ? f.track() : null; } catch (e) { t = null; }
      if (!live(t)) { downStreams.delete('earView'); return; }
      const cur = downStreams.get('earView');
      if (cur && cur.getAudioTracks()[0] === t) return;
      downStreams.set('earView', new MediaStream([t]));
    }
    function foldAc() {
      try { if (!C.ac && typeof C.ensureAc === 'function') C.ensureAc(); } catch (e) {}
      try { return (C.ac && C.ac.state !== 'closed') ? C.ac : null; } catch (e) { return null; }
    }
    function foldAlive(f) {
      try { const c = f && f.dest && f.dest.context; return !!(c && c.state !== 'closed'); } catch (e) { return false; }
    }
    function foldSync(f, parts) {
      const sid = f._sid || (f._sid = new Map());
      for (const k of [...sid.keys()]) if (!parts.has(k)) { f.remove(k); sid.delete(k); }
      for (const [k, st] of parts) {
        if (!st || st.id == null) continue;
        if (sid.get(k) !== st.id) { f.remove(k); sid.set(k, st.id); }
        if (!f.has(k)) f.add(k, st, 1); else f.follow(k, st);
      }
      if (f.scrub) f.scrub();
      if (f.dedupeTracks) f.dedupeTracks();
    }
    function foldFor(foldKey, parts) {
      if (foldKey == null) return null;
      const ac = foldAc();
      if (!ac || !GifOS.meshMedia || typeof GifOS.meshMedia.createAudioFold !== 'function') return null;
      let f = downFolds.get(foldKey);
      if (f && !foldAlive(f)) {
        try { f.clear(); } catch (e) {}
        downFolds.delete(foldKey);
        f = null;
      }
      if (!f) {
        try { f = GifOS.meshMedia.createAudioFold(ac); } catch (e) { return null; }
        if (!f) return null;
        downFolds.set(foldKey, f);
      }
      try { foldSync(f, parts || new Map()); } catch (e) {}
      try { const t = f.track(); return live(t) ? t : null; } catch (e) { return null; }
    }
    function foldsKeep(keep) {
      for (const [k, f] of [...downFolds]) {
        if (keep && keep.has(k)) continue;
        let tr = null;
        try { tr = f.track && f.track(); } catch (e) {}
        try { f.clear(); } catch (e) {}
        if (tr && GifOS.meshMedia && typeof GifOS.meshMedia.retireAudioTracks === 'function') {
          try { GifOS.meshMedia.retireAudioTracks([tr]); } catch (e) {}
        }
        downFolds.delete(k);
      }
    }
    function foldParts() {
      const o = {};
      for (const [k, f] of downFolds) {
        const sid = f && f._sid;
        o[k] = sid ? [...sid.keys()].sort() : [];
      }
      return o;
    }
    function mixParts(e) {
      const parts = new Map();
      const list = e && e.audio && Array.isArray(e.audio.parts) ? e.audio.parts : [];
      const ask = typeof M.partStream === 'function' ? M.partStream : partStream;
      for (let i = 0; i < list.length; i++) {
        const pair = list[i];
        if (!pair || pair[0] == null) continue;
        const st = ask(pair[1]);
        if (st) parts.set(pair[0], st);
      }
      return parts;
    }
    function mixAudioTrack(e) {
      if (!e || !e.audio || !e.audio.mix) return null;
      const f = downFolds.get(e.audio.mix);
      if (!f || typeof f.track !== 'function') return null;
      const t = f.track();
      return live(t) ? t : null;
    }
    function packVideo(video) {
      if (!video || !video.pack) return null;
      let pk = null;
      try {
        const fn = M.packFor;
        pk = typeof fn === 'function' ? fn(video.pack, video.skip) : null;
      } catch (e) { return null; }
      const t = pk && pk.track;
      return live(t) ? t : null;
    }
    // The packer's own voice, for a row that names no fold. A mix row brings its own audio and does not use this.
    function packKeyOf(video) {
      if (!video || !video.pack) return null;
      if (video.pack === 'room') return 'room';
      if (video.pack === 'pipe') return 'pipe:' + video.skip;
      if (video.pack === 'prod') return 'prod';
      if (video.pack === 'l14') return 'l14:' + video.skip;
      return null;
    }
    function packAudio(video) {
      const key = packKeyOf(video);
      const held = key ? packers.get(key) : null;
      const st = held && held.pk && held.pk.stream;
      if (!st || typeof st.getAudioTracks !== 'function') return null;
      const ts = st.getAudioTracks();
      for (let i = 0; i < ts.length; i++) if (live(ts[i])) return ts[i];
      return null;
    }
    // No elements: a claim never carries a hold on a tile.
    function mosHeld(e) { return !!(e && e.el && e.el._mosHold); }
    // THE ROW MEASURE AND THE DARK RAIL. Both read the port's per-track RTP count (rtpCount), the same arrival signal
    // the owed sample uses. Thresholds are the named timings. The browser's dog cadence (300/900/3000) and its
    // false-fire decay stay in that file: copying them here would be a new bare wait.
    const ROW_MIX_MS = GifOS.timings.ROW_MIX_MS;
    const MOS_DARK_MS = GifOS.timings.MOS_DARK_MS, MOS_FLOWED_RECENT = GifOS.timings.MOS_FLOWED_RECENT, MOS_QUALIFY = GifOS.timings.MOS_QUALIFY;
    const HOT_VOID_MS = GifOS.timings.HOT_VOID_MS;
    const rowStall = () => (ROW_MIX_MS > 0 ? (2 * ROW_MIX_MS + ROW_MIX_MS / 2) : 0);
    const carriedSeen = new Map();
    let rowLv = null;
    function kindCount(stream, kind) {
      if (!stream || typeof stream.getTracks !== 'function') return -1;
      let n = -1;
      for (const t of stream.getTracks()) {
        if (!t || t.kind !== kind || t.readyState === 'ended') continue;
        if (n < 0) n = 0;
        n += rtpCount(t);
      }
      return n;
    }
    // 1 = the sdm audio moved since the last sample, 0 = the picture moved and the audio did not, -1 = nothing to judge.
    function rowLevel(ent, fromHead) {
      const st = ent && ent.stream;
      const sid = st && st.id || null;
      const a = kindCount(st, 'audio'), v = kindCount(st, 'video');
      const prev = rowLv;
      rowLv = { sid: sid, a: a, v: v };
      if (!fromHead || !prev || prev.sid !== sid || !(a >= 0)) return -1;
      const aMoved = a > prev.a, vMoved = v >= 0 && v > prev.v;
      if (aMoved) return 1;
      if (vMoved) return 0;
      return -1;
    }
    function rowMeasure() {
      let pri = null;
      try { pri = C.mosIn && typeof C.mosIn.get === 'function' ? C.mosIn.get('sdm') : null; } catch (e) { pri = null; }
      const fb = mosFb.get('sdm'), str = (v) => (v == null ? null : String(v));
      return {
        sdm: pri ? { via: str(pri.via), sid: str(pri.streamId), dead: !!pri.deadAt } : null,
        dark: !!(fb && fb.dark),
      };
    }
    // L49, this plane's half: it measures and decides nothing. One sample on the owed clock of the head's own copy of my
    // row view (sdm), up to the core as data ({ sdm: 1 | 0 | -1 }, null when I hold no row view to measure: no seat, or a
    // head). The count, the verdict and the mic window are the core's (rowMixStepSdm).
    function sampleRow() {
      let c = null;
      try { c = typeof C.meshCoord === 'function' ? C.meshCoord() : null; } catch (e) { c = null; }
      if (!c || c.i === 0) { C.planMeasured('rowmix', { sdm: null }); return; }
      let head = null, ent = null;
      try { head = typeof C.occPid === 'function' ? C.occPid({ pc: c.pc, r: c.r, i: 0 }) : null; } catch (e) { head = null; }
      try { ent = C.mosIn && C.mosIn.get('sdm'); } catch (e) { ent = null; }
      const fromHead = !!(ent && !ent.deadAt && head && String(ent.via) === String(head));
      C.planMeasured('rowmix', { sdm: rowLevel(ent, fromHead) });
    }
    function pipeCount(ent, voice) {
      try {
        if (!ent || !ent.stream) return -1;
        // The last live track of a kind: a renegotiated pair keeps the ended one first (the browser's liveOf).
        const lastLive = (kind) => {
          const fn = kind === 'audio' ? ent.stream.getAudioTracks : ent.stream.getVideoTracks;
          if (typeof fn !== 'function') return null;
          const all = fn.call(ent.stream) || [];
          let t = null;
          for (const x of all) if (x && x.readyState !== 'ended') t = x;
          return t;
        };
        const audio = lastLive('audio'), video = lastLive('video');
        const track = (voice && audio) ? audio : (video || audio);
        if (!track) return -1;
        const n = rtpCount(track);
        return { b: n, d: n };
      } catch (e) { return -1; }
    }
    function wakeStd(std) {
      try { if (std && std.key && typeof C.demand === 'function') C.demand(std.via, std.key, std.streamId, true); } catch (e) {}
    }
    function stdOf(rk) { try { return C.mosStandby && typeof C.mosStandby.get === 'function' ? C.mosStandby.get(rk) : null; } catch (e) { return null; } }
    // The standby's packet count, so a dark swap can see that the other pipe moved. Same re-baseline as the browser.
    function sampleStandby(rk, fb) {
      if (!(fb.dark || fb.wakeAt)) {
        if (fb.d0 !== -1 || fb.stdFdec !== -1) { fb.d0 = -1; fb.stdFdec = -1; fb.stdB = -1; }
        return;
      }
      const s = pipeCount(stdOf(rk), rk.indexOf('stg:') === 0);
      if (s === -1 || !(s.d >= 0)) return;
      if (fb.d0 === -1 || s.d < fb.d0) { fb.d0 = s.d; fb.b0 = s.b; fb.stdAdvAt = 0; }
      if (fb.stdFdec >= 0 && s.d > fb.stdFdec) fb.stdAdvAt = Date.now();
      let pri = null;
      try { pri = C.mosIn && C.mosIn.get(rk); } catch (e) { pri = null; }
      // No schedReconcile here. The mosaic sweep applies a dark bit. An extra one lands inside a receiver's idle
      // window and wakes the pipe it just parked (the forward flat check).
      fb.stdFdec = s.d; fb.stdB = s.b;
    }
    function watchOne(rk, pri, now) {
      if (!pri || typeof C.isRedun !== 'function' || (!C.isRedun(rk) && !GifOS.pure.flowWatched(rk))) return;   // SUB.4.1.3: sdxu is watched for flow
      const fb = mosFb.get(rk);
      if (!fb) return;
      if (typeof M.mosHeld === 'function' && M.mosHeld(pri)) return;
      if (pri.stream && typeof pri.stream.getTracks === 'function' && !pri.stream.getTracks().length) { sampleStandby(rk, fb); return; }
      const stage = rk.indexOf('stg:') === 0, voicePipe = stage || GifOS.pure.flowWatched(rk) || rk === 'sdm';   // SUB.4.1.3: a head's pipe mix is a voice pipe; SUB.4.1.5: so is my head's room view (its sound is a mix)
      const bytes = pipeCount(pri, voicePipe);
      if (stage && pri.stream && typeof pri.stream.getVideoTracks === 'function' && pri.stream.getVideoTracks().length) {
        const pv = pipeCount(pri, false);
        if (pv !== -1 && pv.b > 0 && pv.b > (fb.pvB > 0 ? fb.pvB : 0)) { fb.pvAt = now; fb.pvB = pv.b; }
        else if (pv !== -1 && fb.pvB !== pv.b) fb.pvB = pv.b;
        const own = pri.via === rk.slice(4).split('^')[0] && String(pri.key || '').indexOf('^') < 0;
        // No element on Node: video packets moving are the picture that is still arriving.
        if (own && fb.pvAt && M.STG_PIC_LIVE_MS > 0 && now - fb.pvAt < M.STG_PIC_LIVE_MS) {
          if (fb.dark) { fb.dark = false; fb.suspect = false; }
          if (bytes !== -1 && bytes.b > (fb.lastBytes > 0 ? fb.lastBytes : 0)) fb.lastAdvanceAt = now;
          if (bytes !== -1) fb.lastBytes = bytes.b;
          fb.q = 0; fb.flowSince = 0;
          sampleStandby(rk, fb);
          return;
        }
      } else if (fb.pvB !== -1) { fb.pvB = -1; fb.pvAt = 0; }
      if (bytes < 0) {
        const std0 = stdOf(rk);
        if (!fb.dark && fb.claimAt && HOT_VOID_MS > 0 && now - fb.claimAt > HOT_VOID_MS && std0 && std0.key) {
          fb.dark = true; wakeStd(std0);
        }
        sampleStandby(rk, fb);
        return;
      }
      // A first sample of zero is a baseline, not flow: rtpCount starts at 0, and calling that an advance would arm a stage that never sent.
      if (fb.lastBytes === -1 && !(bytes.b > 0)) fb.lastBytes = bytes.b;
      else if (!fb.dark && fb.lastBytes !== -1 && bytes.b < fb.lastBytes) {
        fb.lastBytes = bytes.b; fb.lastAdvanceAt = now; fb.q = 0; fb.flowSince = 0;
      } else if (fb.lastBytes === -1 || bytes.b > fb.lastBytes) {
        if (!fb.flowSince) fb.flowSince = now;
        fb.lastBytes = bytes.b; fb.lastAdvanceAt = now;
        fb.q = Math.min(64, (fb.q || 0) + 1);
        if (fb.suspect) fb.suspect = false;
        if (fb.dark) {
          fb.dark = false; fb.suspect = false; fb.q = 0; fb.flowSince = 0;
          fb.fp = Math.min(3, (fb.fp || 0) + 1); fb.fpDecayAt = now;
        }
      } else if (!fb.dark && ((fb.q || 0) >= (MOS_QUALIFY << Math.min(3, fb.fp || 0)) || (voicePipe && (fb.q || 0) > 0))) {
        // The browser also requires a standby before it sets dark on a non-stage slot, because its only act is the wake.
        // slotDark has to answer a pipe whose packets stopped, so the bit is set on the flat window either way; the wake still needs a standby.
        // The sweep applies the bit. Reconciling here wakes a pipe a receiver just parked.
        const std = stdOf(rk);
        if (!fb.suspect && fb.lastAdvanceAt && now - fb.lastAdvanceAt > MOS_DARK_MS && now - fb.lastAdvanceAt < MOS_FLOWED_RECENT) {
          fb.dark = true; if (std && std.key) wakeStd(std);
        }
      } else if (!fb.dark && fb.lastAdvanceAt && now - fb.lastAdvanceAt > MOS_FLOWED_RECENT && (fb.q || fb.flowSince)) {
        fb.q = 0; fb.flowSince = 0;
      } else if (!fb.dark && !(fb.q || 0) && fb.claimAt && HOT_VOID_MS > 0
          && now - fb.claimAt > HOT_VOID_MS && now - Math.max(fb.lastAdvanceAt || 0, fb.claimAt) > HOT_VOID_MS) {
        const std = stdOf(rk);
        if (!fb.suspect && std && std.key) { fb.dark = true; wakeStd(std); }
      }
      if (stage && !fb.dark && !fb.suspect && bytes.b <= 0 && !(fb.lastBytes > 0) && fb.claimAt && M.STG_ZERO_MS > 0 && now - fb.claimAt > M.STG_ZERO_MS) {
        const std = stdOf(rk);
        if (std && std.key) { fb.dark = true; wakeStd(std); }
      }
      sampleStandby(rk, fb);
    }
    function watchClaims(now) {
      if (!(MOS_DARK_MS > 0) || !(MOS_QUALIFY > 0) || !(MOS_FLOWED_RECENT > 0)) return;
      if (!C.mosIn || typeof C.mosIn.entries !== 'function') return;
      for (const [rk, pri] of C.mosIn) {
        try { watchOne(rk, pri, now); } catch (e) {}
      }
    }
    function rowAndWatch() {
      const now = Date.now();
      try { watchClaims(now); } catch (e) {}
      try { if (typeof C.planMeasured === 'function') sampleRow(); } catch (e) {}
      try { if (typeof C.planMeasured === 'function') C.planMeasured('row', rowMeasure()); } catch (e) {}
      try {
        if (typeof C.rowActing === 'function' && typeof C.meshCoord === 'function') C.rowActing(C.meshCoord());
      } catch (e) {}
    }
    // A played second-root copy keeps its source. carryIn decides who receives ^r; this ends a played copy whose
    // source I no longer hold, so the ship that follows mints a new id instead of re-pointing the one a receiver plays.
    function stgRootHold(jk, slot, to) {
      const jobs = C.mosJobs;
      if (!jobs || typeof jobs.get !== 'function' || !to) return null;
      const job = jobs.get(jk);
      if (!job || !job.active || !job.srcTracks || !job.srcTracks.length) return null;
      let ent = null;
      for (const e of [C.mosIn && C.mosIn.get(slot), C.mosStandby && C.mosStandby.get(slot)]) {
        if (e && e.stream && typeof C.stgFedBy === 'function' && C.stgFedBy(job, e)) { ent = e; break; }
      }
      let path = [];
      try { path = ent && typeof C.stgPath === 'function' ? (C.stgPath(ent) || []) : []; } catch (e) { path = []; }
      if (!Array.isArray(path)) path = [];
      let hop = null;
      try { hop = typeof C.vpId === 'function' ? C.vpId(to) : null; } catch (e) { hop = null; }
      if (ent && path.indexOf(hop) < 0) return ent;
      try { if (typeof C.unshipJob === 'function') C.unshipJob(jk, true); } catch (e) {}
      dropContainer(jk);
      return false;
    }
    function stagePipeSkip(owner, key, t) {
      try {
        if (!owner || !t || typeof C.pipePeers !== 'function') return false;
        if (C.pipePeers('send').indexOf(t) < 0) return false;   // SUB.13.2: a pipe whose mix I send
        if (C.pipeStg && typeof C.pipeStg.get === 'function' && C.pipeStg.get(owner) === t) return true;
        if (C.mosAnn && typeof C.mosAnn.has === 'function' && C.mosAnn.has(t + '|' + key)) return true;
        if (C.pipePeers('stg', owner).indexOf(t) >= 0) return true;
        return false;
      } catch (e) { return false; }
    }
    // The browser's test levers (a held relay, one root). Absent on a normal seat, so this is a no-op there.
    function stageDebugSkip(owner, key, t, list) {
      try {
        if (!C.DEBUG_ON) return false;
        const w = typeof globalThis !== 'undefined' ? globalThis : null;
        if (!w) return false;
        if (owner !== C.myId && w.__relayHoldUntil > Date.now() && C.mosJobs && !C.mosJobs.has(key + '>' + t)) return true;
        const first = (list || []).filter(Boolean)[0];
        if (owner === C.myId && w.__stgOneRootForTest && t !== first) return true;
        return false;
      } catch (e) { return false; }
    }
    function seatList(s, name) {
      try {
        const fn = s && s[name];
        const v = typeof fn === 'function' ? fn.call(s) : [];
        return Array.isArray(v) ? v : [];
      } catch (e) { return []; }
    }
    function holdSecondRoots() {
      let c = null;
      try { c = typeof C.meshCoord === 'function' ? C.meshCoord() : null; } catch (e) { c = null; }
      if (!c || c.pc !== 0) return;
      const T = C.net && C.net.topo;
      if (!T || typeof T.rowMates !== 'function' || typeof T.colMates !== 'function' || typeof C.occPid !== 'function') return;
      let s = null;
      try { s = typeof C.meshSeat === 'function' ? C.meshSeat() : null; } catch (e) { s = null; }
      const list = [];
      const add = (t) => { if (t && list.indexOf(t) < 0) list.push(t); };
      try { for (const m of T.rowMates(c) || []) add(C.occPid(m)); } catch (e) {}
      try { for (const m of T.colMates(c) || []) add(C.occPid(m)); } catch (e) {}
      for (const t of seatList(s, 's1Bridges')) add(t);
      try { if (typeof C.pipePeers === 'function') for (const t of C.pipePeers() || []) add(t); } catch (e) {}
      let held = [];
      try {
        held = [...C.mosIn.keys()].filter((k) => k.indexOf('stg:') === 0 && !(typeof C.stgEnded === 'function' && C.stgEnded(k)));
      } catch (e) { held = []; }
      for (const k of held) {
        const suffix = C.STG_ROOT2 || '^r';
        const key = k + suffix;
        const owner = key.slice(4).split('^')[0];
        const hold = (t) => { if (t) stgRootHold(key + '>' + t, k, t); };
        for (const t of list) {
          if (stagePipeSkip(owner, key, t) || stageDebugSkip(owner, key, t, list)) continue;
          hold(t);
        }
        try { const dn = typeof T.down === 'function' ? C.occPid(T.down(c)) : null; if (dn) hold(dn); } catch (e) {}
        for (const t of seatList(s, 'u2Heirs').concat(seatList(s, 'l14Served'))) if (t) hold(t);
      }
    }
    // claimMos, then every carry entry, then the reaper, then the duty lever. The browser does this inside reconcileMosaic.
    function sweepJobs() {
      try { const c = C.meshCoord(); headShipTo = c && c.i !== 0 ? C.rowHeadPid(c) : null; } catch (e) { headShipTo = null; }   // the head this sweep ships my 'sub' and 'sdrow' jobs to (the browser's reconcileMosaic notes it the same way)
      try { C.claimMos(); } catch (e) {}
      const wanted = new Set();
      let plan = [];
      try { C.roomBeyondRow(true); } catch (e) {}
      try { plan = C.carryIn() || []; } catch (e) { plan = []; }
      try { syncPackers(); } catch (e) {}
      try { const mix = C.mixIn() || []; plan = plan.concat(mix); } catch (e) {}
      // carryIn already chose the ^r routes. Hold a played second root on its source before this sweep ships, so a
      // copy whose source is gone ends here and the next ship mints a fresh id (the browser's holdSecondRoots).
      try { holdSecondRoots(); } catch (e) {}
      const keep = new Set();
      for (const e of plan) {
        if (!e || !e.audio || !e.audio.mix) continue;
        try { foldFor(e.audio.mix, mixParts(e)); keep.add(e.audio.mix); } catch (err) {}
      }
      try { foldsKeep(keep); } catch (e) {}
      try { earViewSync(); } catch (e) {}
      for (const e of plan) {
        if (!e || !e.key || !e.to) continue;
        // No pack track: do not ship the audio half. streamFor refuses the same row if asked on its own.
        if (e.video && e.video.pack && !packVideo(e.video)) continue;
        let jk = null;
        try { jk = C.shipJob(e.key, e.to, streamFor(e), e.meta, e.upKey); } catch (err) { jk = null; }
        if (jk) wanted.add(jk);
      }
      try { if (typeof C.meshCoord === 'function' && C.meshCoord()) C.reapJobs(wanted); } catch (e) {}
      try { dutyTick(); } catch (e) {}
    }
    // The browser plane debounces at 60 ms, a bare literal already counted in that file. The named 60 ms timing keeps
    // a new bare literal out of this one.
    let reconT = 0;
    function schedReconcile() {
      if (reconT) return;
      reconT = setTimeout(() => { reconT = 0; sweepJobs(); }, GifOS.timings.TUNNEL_MINT_RETRY_MS);
    }
    // A NEW HEAD IN MY ROW (the browser plane's rule): my jobs to my row's head ('sub', 'sdrow') follow rowHeadPid, which stays
    // on the heir until my seat hears the head cell's new occupant first-hand. Re-ship the moment that target moves (the
    // core asks each mesh tick: headSendsStale) or the link to the head comes up (headLinkUp), not at the next 2 s sweep.
    let headShipTo = null;
    function headSendsStale() { const c = C.meshCoord(); return !!c && c.i !== 0 && C.rowHeadPid(c) !== headShipTo; }
    function headLinkUp(pid) {
      const c = C.meshCoord(); if (!c || c.i === 0 || !pid) return;
      if (pid === C.occPid({ pc: c.pc, r: c.r, i: 0 }) || pid === C.rowHeadPid(c)) schedReconcile();
    }
    // A claim swapped outside the sweep (an announce, a track, a departure): what this seat SENDS or HEARS follows the claim
    // (carryIn re-reads mosIn), so re-ship now, under the browser's position guards: a Stadium view is the head's own
    // composite (a head, i = 0, keeps its own), a Section-1 seat owns its Stage strip. No tile here, so no paint.
    function repaintRedun(rk) {
      const c = C.meshCoord();
      if (rk === 'sdm') { if (c && c.i === 0 && C.rowHeadPid(c) === C.myId) return; schedReconcile(); }
      else if (rk === 'sgs') { if (c && c.pc === 0) return; schedReconcile(); }
      else if (String(rk).indexOf('stg:') === 0 || rk === 'sdn' || rk === 'sdx') schedReconcile();
    }
    // FAILOVER FORENSICS, read by test hooks: the same bounded log the browser keeps on its window (200), on this global.
    function stgFoNote(rk, e, via, why) {
      if (rk.indexOf('stg:') !== 0 && rk !== 'sdm') return;
      const l = (root.__stgFoLog = root.__stgFoLog || []);
      l.push({ t: Date.now(), k: rk.slice(4, 12), e, via: via ? String(via).slice(0, 8) : undefined });
      if (l.length > 200) l.shift();
      if (C.DEBUG_ON && rk.indexOf('stg:') === 0) swapPicNote(rk, e, why || '');
    }
    // What a claim's slot holds as this seat counts it (no element): the sender's id and the arrival counts per kind.
    function stgPicOf(ent) {
      if (!ent) return null;
      const o = { via: String(ent.via || '').slice(0, 8) };
      try {
        const st = ent.stream;
        if (st) {
          const v = st.getVideoTracks(), a = st.getAudioTracks();
          o.vt = v.map((x) => [x.readyState, x.muted ? 1 : 0]); o.at = a.map((x) => [x.readyState, x.muted ? 1 : 0]);
          o.tf = picRead(ent).frames; o.an = kindCount(st, 'audio'); o.noEl = 1;
        } else o.noEl = 1;
      } catch (err) { o.err = String(err).slice(0, 40); }
      return o;
    }
    // The swap-picture ring (DEBUG only), the browser's records on the core's ring; the picture facts are arrival counts.
    function swapPicNote(rk, e, why, follow) {
      try {
        if (!C.DEBUG_ON) return;
        const now = Date.now();
        if (e === 'want' || e === 'hold') { const hk = e + rk; if (now - (C.swapPicHoldAt.get(hk) || 0) < GifOS.timings.SWAP_PIC_NOTE_HOLD_MS) return; if (C.swapPicHoldAt.size > 64) C.swapPicHoldAt.delete(C.swapPicHoldAt.keys().next().value); C.swapPicHoldAt.set(hk, now); }
        const fb = mosFb.get(rk) || {};
        const r = { t: now, k: rk.slice(4, 12), e: e === 'want' ? 'wake' : e, why: String(why || '').slice(0, 90), p: stgPicOf(C.mosIn.get(rk)), s: stgPicOf(C.mosStandby.get(rk)),
          lb: fb.lastBytes, sb: fb.stdB, fd: fb.stdFdec, d0: fb.d0, dark: fb.dark ? 1 : 0, sus: fb.suspect ? 1 : 0, pd: fb.picDead ? 1 : 0 };
        { const own = String(rk).slice(4).split('^')[0], st = own === C.myId ? C.myStatus : C.statusOf.get(own); if (st && st.camOff && !C.sharingScreen(own)) r.np = 1; }
        C.swapPicRing.push(r); if (C.swapPicRing.length > 40) C.swapPicRing.shift();
        if (e === 'swap' && !follow) for (const ms of [1500, 3000]) { const tm = setTimeout(() => swapPicNote(rk, 'after' + ms, 'swap +' + ms + 'ms', true), ms); if (tm && typeof tm.unref === 'function') tm.unref(); }
      } catch (err) {}
    }
    // THE ROW HEAD'S OWN SOUND (L49): does the row head's copy of the row mix (sdrow:<q>) deliver sound now? As the browser plane
    // answers with the same value domain: 1 = its audio arrived within the stall window, 0 = its picture arrived and its audio
    // did not for longer than that, -1 = unknown (no such copy, no audio track, or not yet sampled twice). Arrival is the port's
    // per-track RTP count; the sample is taken when asked and on the owed clock for each row asked (headArrSample), so the window is real.
    const headArr = new Map();   // row -> { sid, a, v, aAt, vAt, t0 }
    function headArrives(q, now) {
      let head = null;
      try { head = C.occPid({ pc: 0, r: q, i: 0 }); } catch (e) { head = null; }
      const pri = C.mosIn.get('sdrow:' + q), std = C.mosStandby.get('sdrow:' + q);
      const src = pri && pri.via === head ? pri : (std && std.via === head ? std : null);
      if (!src || !src.stream) { headArr.delete(q); return -1; }
      const a = kindCount(src.stream, 'audio'), v = kindCount(src.stream, 'video');
      if (!(a >= 0)) return -1;
      const sid = src.stream.id;
      let s = headArr.get(q);
      if (!s || s.sid !== sid || s.via !== head) { s = { sid, via: head, a: -1, v: -1, aAt: 0, vAt: 0, t0: now }; headArr.set(q, s); }
      if (s.a >= 0 && a > s.a) s.aAt = now;
      if (v >= 0 && s.v >= 0 && v > s.v) s.vAt = now;
      s.a = a; s.v = v;
      const stall = rowStall();
      if (s.aAt && now - s.aAt <= stall) return 1;
      if (s.a >= 0 && s.vAt && now - s.vAt <= stall && now - Math.max(s.aAt, s.t0) > stall) return 0;
      return -1;
    }
    function rowMixHeadArrives(q) { return headArrives(q, Date.now()); }
    function headArrSample() {   // the owed clock: every row's head copy I hold, so the window the core reads is a measured one
      const now = Date.now();
      for (const m of [C.mosIn, C.mosStandby]) for (const k of m.keys()) if (String(k).indexOf('sdrow:') === 0) headArrives(+String(k).slice(6), now);
    }
    let claimT = 0;
    function schedClaim() {
      if (claimT) return;
      claimT = setTimeout(() => { claimT = 0; try { C.claimMos(); } catch (e) {} }, GifOS.timings.TUNNEL_MINT_RETRY_MS);
    }

    // A REBROADCAST FROM THE HOST: o = { v, a, title, position(), duration() }: v and a are tracks the host feeds (a file
    // played in real time; the same tracks may carry one file after another), position/duration in seconds for the
    // rebroadcast's own readings. The core's rules as the browser plane's rbStart: only the host of a broadcast; the
    // seat steps onto the Stage if it is not there; the seat says Prerecorded (myStatus.rb). It ends with the core's
    // rbStop ('ended' when the host's file ran out), which stops both tracks.
    function rbStart(o) {
      // Same answers as the browser plane's rbStart (an app's gifos.meet.rebroadcast reads r.ok / r.err); the core's rules
      // (the host of a broadcast, one at a time) came first (rbBegin).
      // o.next (the browser plane's queued film): this seat's host feeds the tracks itself, so its next film is the same
      // tracks going on; there is nothing to queue here.
      if (o && o.next) return { err: 'busy', text: 'A rebroadcast is already playing.' };
      if (!o || !live(o.v)) return { err: 'unplayable', text: 'That video could not be rebroadcast.' };
      const num = (f) => { try { const n = +f(); return isFinite(n) ? n : NaN; } catch (e) { return NaN; } };
      const vid = {
        get currentTime() { return typeof o.position === 'function' ? num(o.position) || 0 : 0; }, set currentTime(x) { void x; },
        get duration() { return typeof o.duration === 'function' ? num(o.duration) : NaN; },
        paused: false, pause() {}, play() { return Promise.resolve(); }, removeAttribute() {}, load() {},
      };
      const r = { vid, title: o.title || '', last: false, saved: null, v: o.v, a: live(o.a) ? o.a : null, actx: null, url: '', starting: false };
      C.planMeasured('rb', r);   // the core keeps it as rbNow, as from the browser plane
      r.wasEnded = !!(C.bcSeeding && C.myStatus.bcend);
      if (C.outgoingHeld) C.releaseLeaveAsk();
      C.myStatus.bcend = 0;
      C.myStatus.rb = Date.now();
      if (!C.myStatus.stg) { r.steppedUp = true; C.setStage(true); }
      refreshOutbound();
      if (!r.steppedUp) C.broadcastStatus();
      C.refreshAllTiles();
      return { ok: true, dur: vid.duration || 0, pos: vid.currentTime || 0 };
    }

    def('rbStart', rbStart);
    // SENT TO THE DOOR (a password change, a vote-off, a stale key): the seat goes quiet, as the browser plane's quietAtDoor
    // does, and nothing comes back on by itself (safety first). The camera LEAVES localStream: werift ignores a track's
    // `enabled`, so a disabled camera would still send, and one left in place would be live again on the next knock. It
    // returns only by a new choice (the agent's video.out.open). The agent's voice stops; a microphone is disabled as on a
    // page (the seat's silent sender stays: a muted seat keeps its audio slot).
    function quietAtDoor() {   // the core counts the seat not joined before it calls this
      try { root.sessionStorage.removeItem(C.RECOVER_MEDIA_KEY); } catch (e) {}
      C.planMeasured('voice', { ended: 'bot' });   // the agent's voice stops (the core holds the track)
      const ls = C.localStream;
      if (ls) {
        for (const t of ls.getVideoTracks()) { try { ls.removeTrack(t); } catch (e) {} }
        for (const t of ls.getAudioTracks()) t.enabled = false;
      }
      C.myStatus.muted = true;
      C.myStatus.camOff = true;
      try { refreshOutbound(); C.broadcastStatus(); } catch (e) {}
    }
    def('quietAtDoor', quietAtDoor);
    // THE RELOAD a page makes for an update or after a freeze (the browser plane saves a recording first; this plane records
    // nothing): the host's one reload (js/core/node.js RELOAD).
    def('resumeReload', (why, detail) => GifOS.host.reload(why || 'resume', detail));
    // A SONG ENDS WITH THE STAGE: any path off the Stage ends my song, as the browser plane's endSongOnStepDown does (the
    // flag used to stay gossiped, so the next step-up restarted the song). myStatus.sing is all the song state a Node seat
    // holds (it joins no unison grid); the core repaints the song reactions when this answers true.
    def('endSongOnStepDown', () => { if (!C.myStatus.sing) return false; C.myStatus.sing = 0; return true; });
    // NO RECORDER: a broadcast host's page keeps a copy of its service (the core's bcKeepService asks which sources a
    // recording would hold). This plane records nothing, so no source is ever in scope and no recording starts.
    def('recScopeSources', () => ({ stage: [], rows: [], room: [] }));
    // EVERY QUESTION THE CORE ASKS HAS AN ANSWER HERE. js/core/node.js deletes each plane name this
    // file leaves out (only the counted acts stand in), so a Core call to a missing question threw on a Node seat. Each
    // name below is either carried out on this plane, or answered with the decided Node answer until this
    // plane carries the full duty.
    // THE RECORDER: none yet. A start answers why, as the browser plane's failed start does, and starts nothing:
    // no rec mark, no source in scope (a recording is video leaving the seat: it waits for the blur and the incoming check).
    def('startRec', async () => 'This seat cannot record yet: a recorder without a browser is still to come.');
    def('recSources', () => ({ stage: [], row: [], stadium: [] }));
    // CAPTIONS: a Node seat is a bot, and a bot's voice is written from the words it says (the Core's writeBotSpoken,
    // fed by say() and by audio.out's words), never by its own speech-to-text, so this plane runs no caption engine: no
    // phone model, no Whisper, no speech recognizer. It does not write down voices nobody captions (no ears here), and
    // its agent gets no line for such a voice. The room's lines reach it like chat. It reports no 'caps', so the Core's
    // ccEngine() answers 'none' here.
    def('speechRunning', () => false);
    def('wspModel', () => '');
    M.wspQ = { items: [], sent: 0, dropped: 0 };   // no Whisper queue: nothing waits, nothing was sent or dropped
    // A SCREEN IN THE ROOM: no picture of a share leaves a Node seat until the receiver-side blur and the
    // incoming check run here, so the content list holds the share with no picture and nothing floats.
    def('ctScreenTrack', () => null);
    // RECEIVER-SIDE BLUR for a picture that leaves the seat (agent video.in): the room's level, and at Max always the sender's
    // own Max (never the lighter viewer backstop: no person here judges the picture, so the stricter fraction holds).
    const BLUR_VIEW_MIN_FRAC = GifOS.timings.BLUR_VIEW_MIN_FRAC, BLUR_MAX_FRAC = GifOS.timings.BLUR_MAX_FRAC;
    def('blurViewFrac', (level) => (level >= 2 ? BLUR_MAX_FRAC : level >= 1 ? BLUR_VIEW_MIN_FRAC : 0));
    // THE CARRIED VOICE'S EAR: no speaker here, so a carried voice plays nowhere and still reaches the room (meet-carry, no ear).
    def('carryEarAc', () => null);
    // THE SOUND THIS SEAT HEARS: the same voices the agent's audio.in takes (the Core's agentAudioTracks):
    // my row-mates off the Stage and not held, every Stage feed I hold, the Stadium (a head's sdm, else my own ear fold);
    // plus the voices I carry and the sounds I send, marked so a carried page's ear leaves them out (carryHostSync).
    function dbgMeterSources() {
      const out = [], seen = new Set();
      const nm = (id) => (id ? ((C.rosterNames && C.rosterNames[id]) || String(id).slice(0, 8)) : null);
      const add = (path, who, name, st) => {
        const ts = st && st.getAudioTracks ? st.getAudioTracks().filter((t) => t.readyState === 'live') : [];
        const t = ts.length ? ts[ts.length - 1] : null;
        if (!t || seen.has(t)) return false;
        seen.add(t); out.push({ path, who, name, track: t, g: 1 }); return true;
      };
      const mates = C.rowMates(), stg = C.stageIds(), has = C.stageIds('mix');   // SUB.13.2.4: whom the mix that is my ear carries
      for (const pid of mates) {
        const p = C.peers.get(pid);
        if (!p || stg.includes(pid) || C.isHeld(pid) || has.includes(pid)) continue;
        add(p.relayed ? 'friend' : 'direct', String(pid).slice(0, 8), nm(pid), p.relayed ? (C.relayVia.get(pid) || {}).stream : p.stream);
      }
      let stad = false; const line = C.lineVoice(); if (line) add('stage', 'door', null, line.ear || line.stream);   // L53.4: a door's one voice, or my cell's feeds
      for (const [k, f] of C.mosIn) {
        if (k.indexOf('stg:') === 0) { if (!line && !has.includes(k.slice(4).split('^')[0])) add('stage', 'stage', null, f && (f.ear || f.stream)); }   // the ear's copy (claimRedun f.ear)
        else if ((k === 'sdm' || k === 'sd') && !(k === 'sdm' && ((f && f.quiet) || slotDark('sdm') || C.pipePeers('ear').length) && downStreams.get('earView')) && add('stadium', k, null, f && f.stream)) stad = true;   // SUB.4.1.5, L29.5.2: a dark or quiet head's view gives way to my own ear
      }
      if (!stad) add('stadium', 'ear', null, downStreams.get('earView'));
      for (const c of C.carryHosts.values()) if (c.voice && c.voice.output) out.push({ path: 'carry', who: String(c.far).slice(0, 8), name: c.name || 'carried', node: c.voice.output, g: 1 });
      if (C.carryG && C.carryG.voice && C.carryG.voice.output) out.push({ path: 'carry', who: String(C.carryG.far || 'carrier').slice(0, 8), name: 'carrier', node: C.carryG.voice.output, g: 1 });
      for (const [k, f] of downFolds) { const tr = f && f.track ? f.track() : null; if (tr) out.push({ path: 'send', who: String(k), track: tr, g: 1 }); }
      return out;
    }
    def('dbgMeterSources', dbgMeterSources);
    // DOES THE STAGE'S SOUND REACH THIS SEAT: the ear here is the agent's audio.in, which takes every Stage
    // feed I hold, so a feed is bound when its stream carries sound. No element: nothing is muted or paused, so the ear is
    // open; the wire and fold peaks are not measured here (null). For myself: whether my voice goes out.
    function stageEarLiveTrack(stream) {
      const ts = stream && stream.getAudioTracks ? stream.getAudioTracks() : [];
      let held = null;
      for (const t of ts) {
        if (!t || t.readyState === 'ended') continue;
        if (!t.muted) return t;
        if (!held) held = t;
      }
      return held;
    }
    function earState(id, listing) {
      const listed = (listing || []).includes(id);
      const st = id === C.myId ? C.myStatus : C.statusOf.get(id);
      let mute = null; try { mute = C.modOf(id).mute; } catch (e) {}
      const out = { id, me: id === C.myId, listed, audible: false, said: (st && st.stg) || 0, fold: false, foldAge: null,
        held: C.stageHeldAt.has(id), feedAt: C.stageFeedAt.get(id) || 0, beatAge: null,
        claim: null, lost: true, bound: false, trackLive: false, modMuted: !!(mute && mute.on), earOpen: true,
        rawPeak: null, foldPeak: null, peakAge: null, tries: 0, lapsed: false, strip: false, view: null, ear: 'audio.in' };
      if (out.me) {
        const t = (C.rbNow && C.rbNow.v) ? (C.rbNow.a || null) : mainAudioTrack();
        out.trackLive = !!t && t.readyState === 'live' && t.enabled !== false;
        out.audible = listed && out.trackLive && !C.myStatus.muted && !out.modMuted;
        return out;
      }
      const line = C.lineVoice();   // L53.4: this voice reaches me inside a door's one
      const k2 = line && ((line.meta && line.meta.ids) || []).indexOf(id) >= 0 ? 'ldm' : [...C.mosIn.keys()].find((k) => k.indexOf('stg:') === 0 && k.slice(4).split('^')[0] === id);
      const f = k2 ? C.mosIn.get(k2) : null;
      if (!f) return out;
      const fb = mosFb.get(k2);
      out.claim = { key: k2, via: String(f.via).slice(0, 8), dead: !!f.deadAt, dark: !!(fb && fb.dark), hop: f.meta ? f.meta.h : null };
      out.lost = stgLost(k2);
      const es = f.ear || f.stream;   // the copy audio.in takes: the claim's, or a dead primary's woken standby (claimRedun)
      const t = es ? stageEarLiveTrack(es) : null;
      out.bound = !!t;
      out.trackLive = !!t && t.readyState === 'live';
      out.audible = listed && out.bound && !out.lost && out.trackLive && !out.modMuted;
      return out;
    }
    def('earState', earState);
    // THE EAR PROBES (NODEEAR): the listen-everywhere checks measure every seat's ear. A Node seat's ear is the agent's audio.in,
    // which sums the tracks the core's agentAudioTracks names (dbgMeterSources lists the same voices) with no limiter. Two taps on
    // the meeting context read it as a person's would be read, never made up: null when it cannot be known.
    //   raw  = the decoded level of ONE track as it arrives here (before any mix), over the window;
    //   fold = the level of the sum of every voice audio.in takes, over the window.
    const earTaps = new Map();   // track -> { src, proc, sink, ring: [[ms, peak]] }
    const earSleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t && typeof t.unref === 'function') t.unref(); });
    function peakProc(ac, tp) {
      const proc = ac.createScriptProcessor(1024, 1, 1), sink = ac.createGain(); sink.gain.value = 0;   // the sink keeps the processor pulled
      proc.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0); let pk = 0;
        for (let i = 0; i < f.length; i++) { const a = f[i] < 0 ? -f[i] : f[i]; if (a > pk) pk = a; }
        tp.ring.push([Date.now(), pk]); if (tp.ring.length > 400) tp.ring.shift();
      };
      proc.connect(sink); sink.connect(ac.destination);
      tp.proc = proc; tp.sink = sink;
      return proc;
    }
    const ringMax = (tp, since) => { let m = 0; for (const [t, p] of tp.ring) if (t >= since && p > m) m = p; return m; };
    function earTap(track) {
      let tp = earTaps.get(track);
      if (tp) return tp;
      const ac = foldAc(); if (!ac) return null;
      tp = { src: null, ring: [] };
      try { tp.src = ac.createMediaStreamSource(new MediaStream([track])); tp.src.connect(peakProc(ac, tp)); } catch (e) { return null; }
      earTaps.set(track, tp);
      for (const [t, x] of Array.from(earTaps)) if (t !== track && t.readyState === 'ended') { earTaps.delete(t); try { x.src.disconnect(); x.proc.disconnect(); } catch (e) {} }
      return tp;
    }
    async function stageEarRawPeak(track, ms, f) {
      void f;
      if (!track || track.readyState === 'ended') return null;
      const tp = earTap(track); if (!tp) return null;
      rtpCount(track);   // arrival counting starts now when it had not
      const t0 = Date.now();
      await earSleep(ms);
      if (!(rtpCount(track) > 0)) return null;   // no packet has come on this track since it was first watched: the level is unknown, not 0
      return ringMax(tp, t0);
    }
    let foldTap = null;   // the sum of the voices audio.in takes
    function earSources() {
      const out = [];
      try { for (const s of dbgMeterSources()) if (s && s.track && s.path !== 'send' && s.path !== 'carry' && out.indexOf(s.track) < 0) out.push(s.track); } catch (e) {}
      return out;
    }
    function foldFollow(ac) {
      if (!foldTap) { foldTap = { srcs: new Map(), ring: [], mix: ac.createGain() }; peakProc(ac, foldTap); foldTap.mix.connect(foldTap.proc); }
      const want = earSources();
      for (const [t, sn] of Array.from(foldTap.srcs)) if (want.indexOf(t) < 0) { foldTap.srcs.delete(t); try { sn.disconnect(); } catch (e) {} }
      for (const t of want) if (!foldTap.srcs.has(t)) { try { const sn = ac.createMediaStreamSource(new MediaStream([t])); sn.connect(foldTap.mix); foldTap.srcs.set(t, sn); } catch (e) {} }
    }
    async function stageEarFoldPeak(ms) {
      const ac = foldAc(); if (!ac) return null;
      if (foldTap && foldTap.mix.context !== ac) foldTap = null;
      foldFollow(ac);
      const t0 = Date.now();
      for (let left = ms; left > 0; left -= 100) { await earSleep(Math.min(100, left)); try { foldFollow(ac); } catch (e) {} }
      return ringMax(foldTap, t0);
    }
    // THE STAGE FEED SHOWS (NODEPIC): a Stage feed claim (stg:*, sgs) is held here and its pictures or sound arrived within
    // STG_PIC_LIVE_MS. Sampled on the owed clock, so the answer is a window and not a single instant.
    const feedSeen = new Map();   // claim key -> { sid, a, v, at }
    function feedSample() {
      const now = Date.now(), seen = new Set();
      for (const [k, f] of C.mosIn) {
        if (!(String(k).indexOf('stg:') === 0 || k === 'sgs') || !f || !f.stream) continue;
        seen.add(k);
        const a = kindCount(f.stream, 'audio'), vt = newestVideo(f.stream), v = vt ? frameCount(vt) : 0;   // the track's arrival, not the count since a bind
        let s = feedSeen.get(k);
        if (!s || s.sid !== f.stream.id) { s = { sid: f.stream.id, a, v, at: 0 }; feedSeen.set(k, s); continue; }
        if (a > s.a || v > s.v) s.at = now;
        s.a = a; s.v = v;
      }
      for (const k of Array.from(feedSeen.keys())) if (!seen.has(k)) feedSeen.delete(k);
    }
    function stageFeedShows() {
      feedSample();
      const now = Date.now();
      for (const s of feedSeen.values()) if (s.at && now - s.at <= M.STG_PIC_LIVE_MS) return true;
      return false;
    }
    def('stageAudible', (id, listing) => earState(id, listing).audible);
    def('stageEarLiveTrack', stageEarLiveTrack);
    // THE BOOT'S DEVICE ASK: the host hands a Node seat its tracks and gives it no navigator.mediaDevices, so the boot takes
    // its no-device path; these answer as the browser plane's do should a host ever hand it a device API.
    const gumRefused = (e) => !!(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'));
    def('gumRefused', gumRefused);
    def('gumWithMicFallback', (md, constraints) => md.getUserMedia(constraints).then((stream) => ({ stream, camErr: null }), (e) => {
      if (!constraints.video || !constraints.audio || gumRefused(e)) throw e;
      return md.getUserMedia({ audio: true }).then((stream) => ({ stream, camErr: e }));
    }));
    def('camVideoConstraints', () => true);
    // CAMERA WATCH (js/meet-camwatch.js): a camera seat's own look at its own camera, on this device. A Node camera's raw
    // frames are I420 (the track's raw source: latest() -> { data, w, h }); the look reads a 64 x 48 grey frame off the Y
    // plane, and the still is a small grey BMP (no image encoder here). A track with no raw frames (an encoded camera)
    // gives no look: the watchers see its status and its video, never a guess.
    const camEye = { prev: null };
    function camGrey(W, H) {
      const t = C.localStream && C.localStream.getVideoTracks()[0];
      const f = live(t) && t.raw && typeof t.raw.latest === 'function' ? t.raw.latest() : null;
      if (!f || !f.data || !(f.w > 0) || !(f.h > 0)) return null;
      const g = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) { const sy = Math.min(f.h - 1, Math.floor((y + 0.5) * f.h / H)) * f.w; for (let x = 0; x < W; x++) g[y * W + x] = f.data[sy + Math.min(f.w - 1, Math.floor((x + 0.5) * f.w / W))]; }
      return { g, fw: f.w, fh: f.h };
    }
    def('camLook', () => {
      const W = 64, H = 48, r = camGrey(W, H);
      if (!r) { camEye.prev = null; return null; }
      let sum = 0, moved = 0;
      for (let i = 0; i < W * H; i++) { sum += r.g[i]; if (camEye.prev && Math.abs(r.g[i] - camEye.prev[i]) > 24) moved++; }
      const score = camEye.prev ? moved / (W * H) : NaN;
      camEye.prev = r.g;
      return { score, lum: sum / (W * H * 255), acc: null };
    });
    // CAMERA WATCH: where the person in my camera's picture is. The Node plane has no pose model yet: with a camera it
    // answers null (cannot check), so the camera watch says so in its status and decides from the picture alone; with no
    // camera it answers undefined (nothing to look at now), as the browser plane does.
    def('camPose', () => (camGrey(8, 6) ? null : undefined));
    def('camThumb', (lv) => {
      const W = 80, probe = camGrey(8, 6); if (!probe) return null;
      const H = Math.max(8, Math.min(320, Math.round(W * probe.fh / probe.fw)));
      // Blurred like a browser camera's still: read tiny, then spread back up.
      const sw = lv >= 2 ? 6 : lv === 1 ? 16 : W, sh = lv > 0 ? Math.max(2, Math.round(sw * H / W)) : H;
      const small = camGrey(sw, sh); if (!small) return null;
      const row = (W + 3) & ~3, pal = 1024, off = 54 + pal, size = off + row * H;
      const b = new Uint8Array(size), dv = new DataView(b.buffer);
      b[0] = 0x42; b[1] = 0x4d; dv.setUint32(2, size, true); dv.setUint32(10, off, true);
      dv.setUint32(14, 40, true); dv.setInt32(18, W, true); dv.setInt32(22, H, true); dv.setUint16(26, 1, true); dv.setUint16(28, 8, true);
      dv.setUint32(34, row * H, true); dv.setUint32(46, 256, true);
      for (let i = 0; i < 256; i++) { b[54 + 4 * i] = i; b[55 + 4 * i] = i; b[56 + 4 * i] = i; }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[off + (H - 1 - y) * row + x] = small.g[Math.min(sh - 1, Math.floor(y * sh / H)) * sw + Math.min(sw - 1, Math.floor(x * sw / W))];
      let d;
      if (typeof Buffer !== 'undefined') d = Buffer.from(b).toString('base64');
      else d = GifOS.std.b64(b);
      return { w: W, h: H, t: 'bmp', d };
    });
    // THE SEND LADDER'S MEASUREMENT INPUT: a tune object the host or a test set, as on a page.
    def('tuneCfg', () => { try { const t = root.GIFOS_TUNE || JSON.parse(root.localStorage.getItem('gifos_tune') || 'null'); return t && typeof t === 'object' ? t : null; } catch (e) { return null; } });
    // NO SCREEN, NO SPEAKER, NO PERSON, NOT WEBKIT (decided no-ops): my camera is the track the host handed me (a test
    // hook's held camera); audio.in is not scaled by a Stage fader; a Node seat is never idle-parked; no WebKit forwarding;
    // no Stage strip is painted.
    // THE ORDER DOOR, as the browser plane's (its verbs are a subset of thin-page.json routes.orders): a Node seat has no
    // media elements to dump and no recorder to stop (recStop, recRelease); its test hooks are the two the core used to define for it
    // (no camera chooser is ever open: the chooser is a view's).
    const nodeTestHooks = (v) => {
      if (!v) return;
      v.gdForTest = (x) => { M.gdOverride = +x || 0; M.applyGrid(); C.broadcastStatus(); };
      v.camChooserOpenForTest = () => false;
    };
    def('order', (verb, ...args) => {
      const NODE_ORDERS = { canvas: () => null, dump: () => ({ plane: 'node' }), frozen: () => '', faceShown: () => 0, testHooks: (v) => nodeTestHooks(v), sink: () => null, recStop: () => {}, recRestart: () => {}, recRelease: () => {}, stopCapture: () => {}, audioClose: () => {} };
      const f = NODE_ORDERS[verb];
      if (!f) throw new Error('order: no verb ' + verb);
      return f(...args);
    });
    def('camTrackForTest', () => Promise.resolve((C.localStream && C.localStream.getVideoTracks()[0]) || null));
    def('heardStage', () => 1);
    def('poke', () => {});
    def('wkFwdNeeded', () => false);
    def('paintStageStrip', () => {});
    // A STREAM THE HOST MADE as this seat's screen share (the browser plane's shareStream): the same orders (the host's
    // video switch, the screen grant, a Stage seat), then the Stage carries it as the share.
    def('shareStream', (s) => {
      const vt = s && s.getVideoTracks ? s.getVideoTracks()[0] : null;
      if (!vt || C.myStatus.scr) return false;
      if (C.forcedCamOff('me') || !C.mayShareScreen(C.myId)) return false;
      if (!C.myStatus.stg && C.stageIds().length >= C.SCALE.C) return false;
      try { vt.contentHint = 'text'; } catch (e) {}
      // UP, as the browser plane: the core keeps the stream and makes the Stage call (planMeasured 'share')
      C.planMeasured('share', { can: false, on: true, ask: false, asked: 0, stream: s });
      if (!C.model.me.screenSteppedUp()) C.broadcastStatus();   // setStage already told the room
      refreshOutbound();
      return true;
    });
    // A host's order that ends this seat's share (a host turned sharing off, a video switch-off, a step down), as the
    // browser plane's stopScreenShare: stop the share's tracks, report it off, put the camera back as the source.
    def('stopScreenShare', (why) => {
      if (!C.screenStream && !C.myStatus.scr) return;
      const s = C.screenStream;
      const steppedDown = !!C.model.me.screenSteppedUp();   // only a share that raised this seat steps it down again
      if (s && s.getTracks) for (const t of s.getTracks()) { try { t.onended = null; t.stop(); } catch (e) {} }
      C.planMeasured('share', { can: false, on: false, ask: false, asked: 0, stream: null });
      refreshOutbound();
      if (!steppedDown) C.broadcastStatus();   // setStage already told the room
    });
    // The occupancy render asks the nested mosaic to follow at once: one debounced sweep, as the browser plane.
    def('reconcileMosaic', () => schedReconcile());
    def('mainAudioTrack', mainAudioTrack);
    def('sentVideoTrack', sentVideoTrack);
    def('stageVideoTrack', stageVideoTrack);
    def('refreshOutbound', refreshOutbound);
    def('attachLocalTracks', attachLocalTracks);
    def('dropEndedRemoteTracks', dropEndedRemoteTracks);
    def('peerAudioTracks', peerAudioTracks);
    // CAMERA WATCH: a watching seat that is not listening takes no room sound (the agent's audio.in included): every remote
    // audio track it holds is switched off here, and on again when it listens. Local only. -> how many tracks changed.
    def('playoutHold', (on) => { let n = 0; for (const [, p] of C.peers) for (const t of peerAudioTracks(p)) if (t && t.enabled === !!on) { t.enabled = !on; n++; } return n; });
    // A leaving peer's tracks leave every live fold now. The output track stays: another fold may still be shipping it.
    function retireMixTracks(tracks) {
      if (!tracks || !tracks.length) return;
      try { if (GifOS.meshMedia && GifOS.meshMedia.retireAudioTracks) GifOS.meshMedia.retireAudioTracks(tracks); } catch (e) {}
      try {
        for (const f of downFolds.values()) {
          if (f && f.dropTracks) f.dropTracks(tracks);
          if (f && f.scrub) f.scrub();
        }
      } catch (e) {}
    }
    def('retireMixTracks', retireMixTracks);
    // THE SEND LADDER (NODEADAPT), as the browser plane's adapt() computes it: the manual pick or the room's rung (link count),
    // shifted by the power level, capped by my blur, then the tune override. The host encodes my camera (an encoded source or a
    // canvas it paints), so the plane hands the step to the camera's port through one optional method on the track,
    // track.gifosTune({ maxBitrate, maxFramerate, scaleDown }); a camera with none keeps its own rate, as before. The rate is the
    // largest the senders carrying my picture may use (one encode feeds them all: a Stage sender's budget, an aux, or the rung's kbps).
    // Skip-if-unchanged, so a settled room asks the port nothing.
    const camTune = { t: null, k: '' };
    function adapt() {
      const n = Math.max(2, 1 + C.peers.size);
      const manual = C.vqRung();
      let q = manual || C.rung(n);
      const tune = M.tuneCfg();
      if (!manual && C.powDials.rungShift) q = C.LADDER[Math.min(C.LADDER.indexOf(q) + C.powDials.rungShift, C.LADDER.length - 1)];
      const blurLvl = (() => { try { return C.myStatus.camOff ? 0 : (C.blurLevelFor('me') | 0); } catch (e) { return 0; } })();
      if (blurLvl > 0) { const cap = blurLvl >= 2 ? 8 : 12; if (q.fps > cap) q = Object.assign({}, q, { fps: cap }); }
      if (tune && !manual) {
        if (tune.shift) q = C.LADDER[Math.min(C.LADDER.indexOf(q) + (+tune.shift || 0), C.LADDER.length - 1)];
        if (tune.fps && q.fps > +tune.fps) q = Object.assign({}, q, { fps: +tune.fps });
        if (tune.kbps && q.kbps > +tune.kbps) q = Object.assign({}, q, { kbps: +tune.kbps });
      }
      const cam = sentVideoTrack();
      if (live(cam) && typeof cam.gifosTune === 'function') {
        const stageBudget = Math.round(C.stageCeilingKbps() * C.powDials.stageKbps) * 1000;
        const screenOnStage = C.stageIds().some(C.sharingScreen);
        const mine = !!(C.myStatus.scr && C.screenStream);
        const screenBudget = Math.round(C.screenCeilingKbps() * C.powDials.stageKbps) * 1000;
        let want = 0, fps = q.fps, scale = null;
        for (const p of C.peers.values()) {
          const senders = p && p.pc && typeof p.pc.getSenders === 'function' ? p.pc.getSenders() : [];
          for (const sd of senders) {
            if (!sd.track || sd.track !== cam) continue;
            let w = C.stageSenders.has(sd) ? (screenOnStage ? Math.max(stageBudget, screenBudget) : stageBudget) : C.auxSenders.has(sd) ? (tune && tune.aux ? +tune.aux * 1000 : 900000) : (mine ? screenBudget : q.kbps * 1000);
            const tst = C.turnLinks ? C.turnLinks.videoStep(p.id) : null;
            if (tst) { w = Math.min(w, tst.maxBitrate); if (tst.fps != null) fps = Math.min(fps, tst.fps); if (tst.scale != null) scale = Math.max(scale || 1, tst.scale); }
            if (w > want) want = w;
          }
        }
        if (!want) want = q.kbps * 1000;   // nothing carries it yet: the rung's own budget
        const k = want + '@' + fps + '/' + (scale || 1);
        if (camTune.t !== cam || camTune.k !== k) {
          camTune.t = cam; camTune.k = k;
          try { cam.gifosTune({ maxBitrate: want, maxFramerate: fps, scaleDown: scale || 1 }); } catch (e) {}
        }
      }
      try { C.updateStatus(); } catch (e) {}
      try { C.planMeasured('rung', q); } catch (e) {}
      return q;
    }
    def('adapt', adapt);
    def('tileHolds', () => false);      // no tiles: no screen holds a stream
    def('stubDuties', stubDuties);
    def('bindClaim', bindClaim);
    def('unbindClaim', unbindClaim);
    def('adoptClaim', adoptClaim);
    def('picRead', picRead);
    def('rowEdge', rowEdge);
    def('keyUp', keyUp);
    def('producerKey', producerKey);
    def('kfEv', () => {});   // keyframe forensics: the browser plane logs them (window.__kfLog); nothing to log here
    def('attachTrack', attachTrack);
    def('detachTrack', detachTrack);
    def('parkSender', parkSender);
    def('kickJob', kickJob);
    def('noteReship', noteReship);
    def('dropContainer', dropContainer);
    def('orphaned', orphaned);
    def('attachFailed', attachFailed);
    def('containerFor', containerFor);
    def('jobPinned', jobPinned);
    def('swapTrack', swapTrack);
    def('dutyMuteTick', dutyMuteTick);
    def('schedClaim', schedClaim);
    def('schedReconcile', schedReconcile);
    def('stgLost', stgLost);
    def('mySelfStream', mySelfStream);
    def('jobVideoAt', jobVideoAt);
    def('stgCarry', stgCarry);
    def('stgPicBeat', stgPicBeat);
    def('repaintRedun', repaintRedun);
    def('headLinkUp', headLinkUp);
    def('headSendsStale', headSendsStale);
    def('stageFeedShows', stageFeedShows);
    def('stageEarRawPeak', stageEarRawPeak);
    def('stageEarFoldPeak', stageEarFoldPeak);
    def('swapPicNote', swapPicNote);
    def('stgFoNote', stgFoNote);
    def('rowMixHeadArrives', rowMixHeadArrives);
    def('partStream', partStream);
    def('slotDark', slotDark);
    def('carriedHot', carriedHot);
    def('hopMs', hopMs);
    def('packFor', packFor);
    def('blockOf', blockOf);
    def('faceLive', faceLive);
    def('blockPicture', blockPicture);
    def('blockLive', blockLive);
    def('overlayTiny', overlayTiny);
    def('mixReady', mixReady);
    def('mosHeld', mosHeld);
    def('xvSync', xvSync);
    def('xvState', xvState);
    def('xvElHeld', xvElHeld);
    def('downStreams', downStreams);
    // The browser's mosaic sweep is workerClock(2000): FHOP_SWEEP ticks times tickMs. Announces refresh on that beat.
    // The host's setInterval returns a number, so unref runs only when the timer object itself is what came back.
    const sweepT = setInterval(() => { try { M.schedReconcile(); } catch (e) {} }, GifOS.meshLaws.FHOP_SWEEP * GifOS.timings.tickMs);
    if (sweepT && typeof sweepT.unref === 'function') sweepT.unref();
    return { folds: foldParts, video: videoPort, names: ['rbStart', 'recScopeSources', 'startRec', 'recSources', 'speechRunning', 'wspModel', 'ctScreenTrack', 'blurViewFrac', 'carryEarAc', 'dbgMeterSources', 'earState', 'stageAudible', 'stageEarLiveTrack', 'gumRefused', 'gumWithMicFallback', 'camVideoConstraints', 'tuneCfg', 'camTrackForTest', 'heardStage', 'poke', 'wkFwdNeeded', 'paintStageStrip', 'mainAudioTrack', 'sentVideoTrack', 'stageVideoTrack', 'refreshOutbound', 'attachLocalTracks', 'dropEndedRemoteTracks', 'peerAudioTracks', 'retireMixTracks', 'adapt', 'tileHolds', 'stubDuties', 'bindClaim', 'unbindClaim', 'adoptClaim', 'picRead', 'rowEdge', 'keyUp', 'producerKey', 'kfEv', 'attachTrack', 'detachTrack', 'parkSender', 'kickJob', 'noteReship', 'dropContainer', 'orphaned', 'attachFailed', 'containerFor', 'jobPinned', 'swapTrack', 'dutyMuteTick', 'schedClaim', 'schedReconcile', 'stgLost', 'mySelfStream', 'jobVideoAt', 'stgCarry', 'repaintRedun', 'headLinkUp', 'headSendsStale', 'stageFeedShows', 'stageEarRawPeak', 'stageEarFoldPeak', 'swapPicNote', 'stgFoNote', 'rowMixHeadArrives', 'partStream', 'slotDark', 'carriedHot', 'hopMs', 'packFor', 'blockOf', 'faceLive', 'blockPicture', 'blockLive', 'overlayTiny', 'mixReady', 'mosHeld', 'downStreams', 'xvSync', 'xvState', 'xvElHeld'] };
  }

  GifOS.planeNode = { install };
})(typeof window !== 'undefined' ? window : globalThis);
