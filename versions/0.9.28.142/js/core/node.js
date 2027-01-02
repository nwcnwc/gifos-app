/*
// Layer: Surfaces.
 * node.js: the GifOS core in Node. Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * createMeeting(opts) runs ONE meeting participant with no browser: the core part (meeting.js) and the page
 * libraries it is built on (files.json "core"), linked by host.js with the Node media plane and no view.
 *
 * OPTIONS: url (a meeting link or the page address: routed as the site's router does, pageUrl), site (loadSite(origin):
 * the core's files from the meeting's own site, as a browser loads them; or siteDir(tree)), else appRoot (a site tree on
 * disk), webrtc (the media port, below), storage / session (plain objects backing localStorage / sessionStorage, read
 * at start and written through: the participant's profile), globals (names set on the participant's global before
 * the scripts run, as a page's head script would), log(level, ...args), onClose(context), release (the signed core's
 * build: the release this participant runs, as a page reads it from its /versions/<x>/ address), followReleases (default
 * true: with no person to read the update bar, the host takes its Update; false: only the meet floor and an emergency
 * move it), onReload(info) (the host takes the core's one reload, GifOS.host.reload; see RELOAD).
 * Returns { context, meeting, agent(), hooks(), standIns(), pageUses(), hostShims(), errors(), errorCounts(), reloading(), close(), kill() }
 * (and reloads() when this host does the reloads itself):
 * close() leaves the meeting (its farewell drains first; a promise), kill() vanishes with no goodbye.
 *
 * ONE CONTEXT PER PARTICIPANT. The libraries keep their state on `GifOS`, and `location`, `localStorage` and the
 * timers belong to one page, so every participant gets its own vm context. The scripts are compiled once per process
 * and run in each context.
 *
 * WHAT THE HOST SUPPLIES (js/core/platform.json "platform"): what a browser gives a page and Node has too (timers,
 * console, crypto, fetch, WebSocket, TextEncoder/TextDecoder, URL, performance, atob/btoa, Blob, AbortController, events
 * on the global), plus a `location` parsed from opts.url, a `navigator` whose onLine follows the device's network (with
 * the offline and online events: THE DEVICE'S NETWORK below), and Map-backed `localStorage`/`sessionStorage`.
 * A platform name Node does not have (Audio, Worker, MediaMetadata, ...) reads as undefined, as in a browser without
 * that feature; the page has a path for each (a Worker clock falls back to setInterval, for one).
 *
 * EVERY SEAT CARRIES MEDIA. Every participant runs the Node media plane, whatever devices it has: a seat with no camera
 * and no microphone still hears, forwards and mixes what its place in the mesh asks of it, and answers every question
 * the core asks the plane. "No media" means no tracks of my own, never no plane. createMeeting refuses, by name, a
 * participant it cannot give the plane (no opts.media.Opus, or a webrtc port with no RTP tracks): there is no
 * data-only participant.
 *
 * THE MEDIA PORT (opts.webrtc, required): W3C-shaped constructors (RTCPeerConnection, RTCSessionDescription,
 * RTCIceCandidate, MediaStream, ...) with RTP tracks (MediaStreamTrack, RtpPacket: werift), or a function (realm) ->
 * those constructors, called once per participant with the context's own builtins so a port can hand the page values
 * of its own realm.
 *
 * THE MEDIA PLANE (opts.media, required = { Opus, opusNative, libav, libavModule }: an Opus codec constructor, opusscript-
 * shaped; opusNative, a factory for opusscript's own wasm module (() => its build/opusscript_native_wasm.js required
 * and called); and libav, the path of the VP8 wasm build, with libavModule that path already required: a row's sound mix
 * ships only beside its picture mix, so a seat without libav sends neither (opts.log says so once), and a row whose seats
 * all lack it has no mix. opusNative and libavModule are needed only when this host's own require cannot see those
 * installed packages itself (a host linked from a FETCHED site's code loads Node builtins only — see opusCodec
 * below — so the caller resolves each with its own real require and hands the result in); needs a webrtc port with
 * real tracks, werift. The host builds
 * the site's ports/webaudio.js (files.json "nodeMedia".host) in its own realm and puts its AudioContext on the
 * participant's global. When libav is set it builds ports/vp8.js ("nodeMedia".video) the same way and puts that port
 * on the global for the plane to hold. It then links the site's media/plane-node.js ("nodeMedia".plane) as the media
 * plane: the core's media plan is carried out on werift senders (main senders, the agent's voice), received audio is
 * heard (meters, audio.in), exactly as a page does. The video port is held for a later pack; this host does not paint
 * the meeting's mosaic yet.
 * opts.media.h264: this seat's camera is an H.264 encoder (a camera module's hardware encoder). Its links then offer
 * H.264 (Constrained Baseline, mode 1) ahead of VP8, the site's ports/h264.js ("nodeMedia".h264) is built in this realm,
 * and camera({ codec: 'h264' }) returns a source whose track goes to the agent's video.out.open: the encoder's access
 * units leave as RTP with no re-encode, and a viewer's keyframe ask reaches the source (onKeyframe).
 *
 * THE VIEW. A host with no screen links a headless view of its own (see THE HEADLESS VIEW below): the view's names
 * are counted stand-ins, so standIns() counts both what the core asked of the view and of the media plane (the
 * plane's own gaps, below).
 *
 * THE PAGE IS NOT HERE. The page globals the core part still names (platform.json "page": document, getComputedStyle,
 * requestAnimationFrame, history, innerWidth, HTMLVideoElement, MutationObserver, ...) are present only so that a use
 * fails loudly: any member read, call or conversion THROWS an error naming the global and the member, and is counted
 * by pageUses() first. `window` and `self` are the context's own global (as on a page) and `Event` is the platform's
 * own. A VARIABLE of the view part (an element) throws too (host.js); a view FUNCTION does nothing and returns
 * undefined (the core's one road to the screen). pageUses() empty is the bar: the core asked the page nothing.
 *
 * HOST SHIMS, each standing in for a page script that is not part of the core (counted by hostShims(), not pageUses()):
 *   document.currentScript  while a library runs, { src } of its URL on the page's origin (libraries find their
 *                   own folder by it, js/gifos-ed.js at load); null after.
 *   document.hidden, document.visibilityState, document.addEventListener/removeEventListener  for the core LIBRARIES'
 *                   typeof-guarded page paths (js/gifos-net.js wakes its socket on visibilitychange/resume): never a
 *                   hidden tab, and no event ever fires. The meeting itself asks GifOS.host.hidden() instead.
 *   GifOS.host      the host's facts (run.html sets them from its document), set before any script runs: no page
 *                   (page: false, so a library with page parts leaves them off), never a hidden tab, framed by no page,
 *                   always able to hold a meeting, no page scripts to reload (this host loads files.json itself), no
 *                   screen (a viewport of 0 x 0: nothing is in view), reload(why, detail) (RELOAD) and followReleases.
 *   WEBKIT_ENGINE   the page sets it in a head script from navigator.vendor; a Node host is not WebKit: false.
 *   gifosAgent      the page publishes the agent contract (js/meet-agent.js) from a view function; with agent=1 or
 *                   bot=1 in the URL this host makes and starts it the same way, from the core's own agent host.
 *
 * Errors thrown by a timer, socket or channel callback are kept per participant (errors()) and do not stop the
 * process, as a browser reports them to the console and runs on.
 */
'use strict';
const vm = require('vm');
const nodeCrypto = require('crypto');

const HERE = typeof __dirname === 'string' ? __dirname : '';
const scripts = new Map();   // site id + file -> vm.Script (compiled once per process)


// MEDIA-ACTS:BEGIN (generated by the core28 media-calls tool from meeting.js; do not edit by hand)
const MEDIA_ACTS = new Set([
  'adapt', 'adoptClaim', 'applyBuses', 'applyGrid', 'armAudioKeepAlive', 'attachLocalTracks', 'bindClaim',
  'ccMixStop', 'ccMixSync', 'clockSample', 'detachTrack', 'dropContainer', 'dropEndedRemoteTracks', 'dutyMuteTick',
  'facePaint', 'headLinkUp', 'keepAwake', 'keepMeetingAudio', 'kfEv', 'kickJob', 'maybeShowFlip', 'noteAudioDevices',
  'noteReship', 'parkSender', 'playTileVideo', 'playoutHold', 'producerKey', 'quietAtDoor', 'reactSing',
  'recNoteStruct', 'reconcileMosaic', 'refreshOutbound', 'releaseAudio', 'repaintRedun', 'retireMixTracks', 'rowEdge',
  'schedClaim', 'schedReconcile', 'startScreenShare', 'startWhisper', 'stgCarry', 'stgFoNote', 'stopBlurPipe',
  'stopScreenShare', 'stopSpeech', 'stopWhisper', 'swapPicNote', 'syncAvatarFeed', 'syncSpeech', 'unbindClaim',
  'withScrPipe', 'wkQuietBind', 'wspEnqueue', 'wspRebind', 'wspResume', 'wspStop', 'wspSync', 'xvSync',
]);
// MEDIA-ACTS:END

function script(site, rel) {
  const key = site.id + '\n' + rel;
  let s = scripts.get(key);
  if (!s) { s = new vm.Script(site.read(rel), { filename: site.name(rel) }); scripts.set(key, s); }
  return s;
}

// ---- the site --------------------------------------------------------------------------------------------------
// A participant runs the scripts the meeting page loads, from the same site: { id, files, platform, read(rel) -> text,
// name(rel) -> where it came from, root? }. A site tree on disk (a checkout, a test copy) is read in place, and the
// page's own same-origin fetches read that tree too. A site on the web is loaded once, as a browser loads the page:
// files.json, platform.json and the core's scripts from the meeting's origin, and the page's fetches go to that origin.
function siteDir(appRoot) {
  const fs = require('fs'), path = require('path');
  const root = path.resolve(appRoot);
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  return {
    id: 'dir:' + root, root,
    files: JSON.parse(read('js/core/files.json')), platform: JSON.parse(read('js/core/platform.json')),
    nones: JSON.parse(read('js/core/media/nones.json')).nones,
    read, name: (rel) => path.join(root, rel),
  };
}
async function loadSite(origin, opts) {
  opts = opts || {};
  const f = opts.fetch || globalThis.fetch;
  const base = new URL('/', origin).href;
  // a few at a time, each tried again on a dropped connection (a small site server takes a handful of connections at once)
  const get = async (rel) => {
    let last = null;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await f(new URL(rel, base).href, { cache: 'no-store' });
        if (!r.ok) throw new Error('GifOS core: ' + new URL(rel, base).href + ' answered ' + r.status);
        return await r.text();
      } catch (e) { last = e; if (/ answered /.test(String(e && e.message))) throw e; await new Promise((res) => setTimeout(res, 250 * (i + 1))); }
    }
    throw last;
  };
  const files = JSON.parse(await get('js/core/files.json'));
  const platform = JSON.parse(await get('js/core/platform.json'));
  const nones = JSON.parse(await get('js/core/media/nones.json')).nones;
  const text = new Map();
  const fold = foldLib(files);
  const todo = files.core.concat(files.apps || [], nodeMediaFiles(files), fold ? [fold] : []).slice();
  await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) { const rel = todo.shift(); text.set(rel, await get(rel)); } }));
  const stamp = (/stamp ([0-9a-f]+)/.exec(text.get('js/core/meeting.js') || '') || [])[1] || '';
  return {
    id: 'web:' + base + '@' + stamp + ':' + nodeCrypto.createHash('sha256').update(files.core.map((r) => text.get(r)).join('\n')).digest('hex').slice(0, 16),
    files, platform, nones, stamp,
    read: (rel) => { if (!text.has(rel)) throw new Error('GifOS core: ' + rel + ' is not a core or app runtime file of ' + base); return text.get(rel); },
    name: (rel) => new URL(rel, base).href,
  };
}

// The meeting page's address for a meeting link, as the site's router (route.html) makes it: /meet#room=<room>[&v=<verifier>]
// is a meeting, /join#code=<code> a self-healing app room, /join#room=<room>&v=<verifier>&code=<secret> an owned one (the
// old path forms /meet/<room>[/<verifier>], /join/... still open). A link that is already the page (run.html#...) is kept.
// The Node media port's files (files.json "nodeMedia"): host = the AudioContext over Opus (this realm), plane = the
// participant's media plane (its realm), video = the VP8 surface (this realm; fetched always, run only when the host
// names a wasm build). Absent in a core that predates them.
function nodeMediaFiles(files) {
  const m = files && files.nodeMedia;
  if (!(m && m.host && m.plane)) return [];
  const out = [m.host, m.plane];
  if (m.video) out.push(m.video);
  if (m.h264) out.push(m.h264);
  // the explicit-content check (NODEXV): its port (this realm), the shared check library (the participant's) and its pinned catalog
  for (const k of ['xv', 'xvLib', 'xvCatalog', 'xvCheck']) if (m[k]) out.push(m[k]);
  return out;
}
// The fold library (files.json "media", mesh-media.js only). The browser plane stays out of this host. A web site
// must have fetched the file before a participant can run it (loadSite's read allows only what it fetched).
function foldLib(files) {
  const list = files && files.media;
  if (!Array.isArray(list)) return null;
  for (const rel of list) if (typeof rel === 'string' && rel.endsWith('mesh-media.js')) return rel;
  return null;
}
// A site file that runs in THIS realm, as a CommonJS module (only its exports come out: it sees no require).
function hostModule(site, rel) {
  const mod = { exports: {} };
  vm.compileFunction(site.read(rel), ['module', 'exports'], { filename: site.name(rel) })(mod, mod.exports);
  return mod.exports;
}

// A meeting link (any form: /meet#room=R[&v=V], /meet/R[/V], /cast…, /join…, run.html#room=…) -> the meeting page's
// address, as the site's router opens it: the PAGE is the view (a /cast link or cast.html -> cast.html, a /join link
// -> run.html, anything else -> meet.html), and the fragment names only the room. The ONE link module (js/core/link.js) reads it: the site's own
// copy (a core file, signed with the rest), run in this realm. pageUrl(link, site): site defaults to this tree.
const linkMods = new Map();
function linkOf(site) {
  if (!linkMods.has(site.id)) linkMods.set(site.id, hostModule(site, 'js/core/link.js'));
  return linkMods.get(site.id);
}
function pageUrl(link, site) {
  const u = new URL(link);
  const L = linkOf(site || siteDir(require('path').join(HERE, '..', '..')));
  const hash = L.route(u.pathname, u.search, u.hash);
  if (hash === null) {
    if (L.read(u.pathname, '', u.hash).bad) throw new Error('GifOS core: that link names no room (js/core/link.js): ' + link);
    return u.href;
  }
  if (hash === '') throw new Error('GifOS core: not a whole meeting link (an owned app link needs its secret): ' + link);
  const r = L.read(u.pathname, u.search, u.hash);
  return u.origin + (r.route === 'cast' ? '/cast.html' : r.route === 'join' ? '/run.html' : '/meet.html') + '#' + hash;
}

// ---- storage -------------------------------------------------------------------------------------------------
// The Storage shape over a Map. `backing` (optional, a plain object) is read at start and written through.
function makeStorage(backing) {
  const m = new Map();
  if (backing) for (const k of Object.keys(backing)) m.set(k, String(backing[k]));
  const put = (k, v) => { if (backing) { if (v === null) delete backing[k]; else backing[k] = v; } };
  const s = {
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); put(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); put(String(k), null); },
    clear: () => { for (const k of m.keys()) put(k, null); m.clear(); },
    key: (i) => Array.from(m.keys())[i] ?? null,
  };
  Object.defineProperty(s, 'length', { get: () => m.size });
  return s;
}

// ---- location ------------------------------------------------------------------------------------------------
function makeLocation(href, note) {
  let u = new URL(href);
  const loc = {};
  for (const k of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) {
    Object.defineProperty(loc, k, {
      get: () => u[k],
      set: k === 'origin' ? undefined : (v) => { const old = u.hash; u[k] = v; note.change(old, u.hash); },
      enumerable: true,
    });
  }
  // A host cannot load another document: these are counted as page uses and change only the URL it holds.
  loc.assign = (v) => { note.use('location.assign'); u = new URL(v, u); };
  loc.replace = (v) => { note.use('location.replace'); u = new URL(v, u); };
  loc.reload = () => { note.use('location.reload'); };
  loc.toString = () => u.href;
  return loc;
}

// The site's own files: a fetch of the page's origin reads the app tree (the files a site server would serve).
function siteFetch(appRoot, location, realFetch) {
  const fs = appRoot && require('fs'), path = appRoot && require('path');
  return function fetch(input, init) {
    const raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    const u = new URL(raw, location.href);
    if (u.origin === location.origin && appRoot) {
      const file = path.join(appRoot, decodeURIComponent(u.pathname));
      if (!file.startsWith(appRoot)) return Promise.resolve(new Response('', { status: 403 }));
      return fs.promises.readFile(file).then(
        (b) => new Response(b, { status: 200, headers: { 'content-type': /\.json$/.test(file) ? 'application/json' : 'application/octet-stream' } }),
        () => new Response('not found', { status: 404 }));
    }
    // Off the site: the page's Origin goes with the ask, as a browser sends it (the relay's /t and door refuse an ask
    // with none). The participant still solves the proof of work like every page.
    const h = new Headers((init && init.headers) || (input && typeof input !== 'string' && input.headers) || undefined);
    if (!h.has('origin')) h.set('origin', location.origin);
    return realFetch(u.href, Object.assign({}, init, { headers: h }));
  };
}

// ---- the participant -----------------------------------------------------------------------------------------
// THE OPUS CODEC. opusscript's wasm handler moves PCM as one byte per 16-bit slot (encode packs pairs in place, decode
// writes each sample as two slots), so its PCM buffers need 2 x (frame bytes) x 2. Its JS wrapper (0.1.x) mallocs only
// frame bytes and then views them as HEAPU16.subarray(bytePointer), an ELEMENT index: every encode/decode reads and
// writes at twice the malloc'd address, outside its allocation (corrupting whatever lives there), and once the heap
// holds enough codecs, past the end of wasm memory ("memory access out of bounds" in a mix of many seats; any change
// in allocation order, such as a codec pin, moves where it hits). Its views also detach when the heap grows. When the
// host hands us that wrapper, drive the same wasm handler with right-sized buffers at their real addresses and views
// read fresh per call. Any other codec is used as given.
// nativeFactory: an optional () => opusscript's own wasm module, already required by a caller with a real require
// (opts.media.opusNative). This host's own require loads Node builtins only when linked from a fetched site's code
// (THE PAGE IS NOT HERE, below), so require.cache is not there to find opusscript's installed folder; with neither,
// it refuses: the unpatched wrapper corrupts the heap, so no host runs it.
function opusCodec(Opus, nativeFactory) {
  if (typeof Opus !== 'function' || !Opus.MAX_PACKET_SIZE || !Opus.Application) return Opus;
  let native = null;
  if (typeof nativeFactory === 'function') {
    native = nativeFactory();
  } else if (require.cache && typeof require.cache === 'object') {
    const path = require('path');
    const key = Object.keys(require.cache).find((k) => require.cache[k].exports === Opus);
    if (key) native = require(path.join(path.dirname(key), 'build', 'opusscript_native_wasm.js'))();
  }
  if (!native) throw new Error('GifOS core: opusscript needs opts.media.opusNative (its own wasm module) where require.cache is absent');
  const MAX_PACKET = Opus.MAX_PACKET_SIZE, MAX_FRAME = 48000 * 60 / 1000;
  class Codec {
    constructor(rate, channels, application) {
      this.channels = channels || 1;
      this.h = new native.OpusScriptHandler(rate, this.channels, application == null ? Opus.Application.AUDIO : application);
      this.pcmBytes = MAX_FRAME * this.channels * 2;   // one frame of int16 PCM; the handler wants one 16-bit slot per byte
      this.pcm = native._malloc(this.pcmBytes * 2); this.pkt = native._malloc(MAX_PACKET); this.out = native._malloc(MAX_PACKET);
    }
    encode(buf, frames) {
      if (buf.length > this.pcmBytes) throw new Error('Opus encode: frame too large');
      native.HEAPU16.set(buf, this.pcm >> 1);   // widen: each byte into its own slot
      const n = this.h._encode(this.pcm, buf.length, this.out, frames);
      if (n < 0) throw new Error('Opus encode error ' + n);
      return Buffer.from(native.HEAPU8.slice(this.out, this.out + n));
    }
    decode(buf) {
      if (buf.length > MAX_PACKET) throw new Error('Opus decode: packet too large');
      native.HEAPU8.set(buf, this.pkt);
      const n = this.h._decode(this.pkt, buf.length, this.pcm);
      if (n < 0) throw new Error('Opus decode error ' + n);
      return Buffer.from(Uint8Array.from(native.HEAPU16.subarray(this.pcm >> 1, (this.pcm >> 1) + n * this.channels * 2)));   // narrow
    }
    encoderCTL(ctl, arg) { const n = this.h._encoder_ctl(ctl, arg); if (n < 0) throw new Error('Opus encoder ctl error ' + n); }
    decoderCTL(ctl, arg) { const n = this.h._decoder_ctl(ctl, arg); if (n < 0) throw new Error('Opus decoder ctl error ' + n); }
    setBitrate(b) { this.encoderCTL(4002, b); }
    delete() {
      if (!this.h) return;
      native.OpusScriptHandler.destroy_handler(this.h); this.h = null;
      native._free(this.pcm); native._free(this.pkt); native._free(this.out);
    }
  }
  Codec.Application = Opus.Application; Codec.MAX_PACKET_SIZE = MAX_PACKET;
  return Codec;
}

// A CONNECT THAT FAILS ENDS AS IN A BROWSER. A browser fails a socket that never opened (refused, or closed before the
// upgrade) in one step: readyState reads CLOSED, 'error' fires, then 'close' (1006). Some Node releases fire only the
// 'error' and leave the socket CONNECTING, with no 'close' at all (and close() then fires another 'error' and leaves it
// CLOSING), so a seat noticed a relay that was not there only at its connect deadline. browserSocket(RealWS) is the
// platform's WebSocket with the browser's ending: an 'error' while CONNECTING fails the socket (CLOSED, then one
// 'close' 1006), and whatever the platform fires after that is dropped. On a platform that already ends this way
// nothing changes (its 'error' arrives with the socket CLOSED and its own 'close' follows).
function browserSocket(RealWS) {
  return class BrowserSocket extends RealWS {
    get readyState() { return this.__failed ? 3 : super.readyState; }
    dispatchEvent(ev) {
      if (this.__failed) return true;
      if (!(ev && ev.type === 'error' && super.readyState === 0)) return super.dispatchEvent(ev);
      this.__failed = true;
      super.dispatchEvent(ev);
      let close;
      try { close = new CloseEvent('close', { code: 1006, reason: '', wasClean: false }); } catch (e) { close = Object.assign(new Event('close'), { code: 1006, reason: '', wasClean: false }); }
      super.dispatchEvent(close);
      queueMicrotask(() => { try { super.close(); } catch (e) {} });   // the platform's own attempt ends too; its events are dropped
      return true;
    }
    close(code, reason) { if (this.__failed) return; return code === undefined ? super.close() : super.close(code, reason); }
  };
}

// A LINK'S STUN MEMORY STAYS SMALL. werift remembers every STUN request id a candidate pair ever received
// (CandidatePair.requestTransactionIds), to count retransmissions. The far end checks the link's consent every few
// seconds for as long as it lives, so a 24-hour link kept ~30,000 ids (~2 MB) and a camera with ten viewers grew by
// that much a day. A retransmission comes within seconds of its request: the newest 256 ids are kept, oldest dropped.
const ICE_IDS_KEPT = 256;
function boundIceRequestIds(port) {
  const P = port && port.CandidatePair && port.CandidatePair.prototype;
  if (!P || typeof P.noteIncomingRequest !== 'function' || P.noteIncomingRequest.gifosBounded) return;
  const orig = P.noteIncomingRequest;
  const bounded = function (id) {
    const r = orig.call(this, id);
    const ids = this.requestTransactionIds;
    if (ids && ids.size > ICE_IDS_KEPT) { const it = ids.values(); for (let n = ids.size - ICE_IDS_KEPT; n > 0; n--) ids.delete(it.next().value); }
    return r;
  };
  bounded.gifosBounded = true;
  P.noteIncomingRequest = bounded;
}

// A PATH THAT GOES QUIET GIVES WAY TO ONE THAT ANSWERS, as in a browser. A device loses one of its networks (a VPN, a dock, a
// hotspot) while another still works: a browser changes over within seconds. werift changed only to a pair that OUTRANKS the
// selected one, so a dead selected pair stayed until the consent ran out (30 s) and the page's own restart came after that:
// the seat heard everyone, reached no one for 36 to 40 s and was struck as gone after 20.
// The rule: nothing heard on the selected pair for `wait` (sound, data and checks all count) and the pair is checked; still
// nothing for `wait` after that and the pair has failed. A selected pair that failed is outranked by every other, so werift's
// own checks and nomination take the best one that answers, and it stays failed until it answers a check again. None answers:
// the pair stays selected and the consent runs out as it always did. A link that carries sound is never asked. A pair HELD
// through a restart (below) is looked at the same way and asked with its own names: one that stops answering stays held, and
// the connection stops reading connected on its account ('states': the caller has the connection say what is so). The names used
// are the pinned werift's own, and a port without them is left as it is (page-unit core-netgone fails when they go). One look at one ICE agent.
const icePaths = new WeakMap();
const PAIR_IN_PROGRESS = 2, PAIR_SUCCEEDED = 3, PAIR_FAILED = 4;   // werift's CandidatePairState
function lookAtPath(agent, now, wait) {
  if (!agent || agent.iceLite || !agent.selection || typeof agent.selection.replaces !== 'function' || ['checkStart', 'checkComplete', 'outranks', 'pairRemoteCandidate'].some((k) => typeof agent[k] !== 'function')) return;
  let P = icePaths.get(agent);
  if (!P) {
    icePaths.set(agent, P = { pair: null, held: null, dead: null, stun: 0, heardAt: 0, askedAt: 0, wired: new WeakSet() });
    // the pair given up (P.dead) is failed while it is asked again too: only an answer (SUCCEEDED) takes that back
    const failed = () => { const n = agent.nominated; if (n && n === P.dead && n.state === PAIR_SUCCEEDED) P.dead = null; return !!n && (n === P.dead || n.state === PAIR_FAILED); };
    const { outranks, checkComplete } = agent, { replaces } = agent.selection;
    agent.outranks = function (pair, other) { return failed() && other === agent.nominated ? pair !== other : outranks.call(agent, pair, other); };
    agent.selection.replaces = function (pair) { return failed() ? pair !== agent.nominated : replaces.call(this, pair); };
    // the controlled end does not wait for a nomination it cannot hear: it sends on the pair that answers it
    agent.checkComplete = function (pair) { if (failed() && !agent.iceControlling && pair !== agent.nominated && pair.state !== PAIR_FAILED) pair.nominated = true; return checkComplete.call(agent, pair); };
  }
  const h = heldPaths.get(agent);
  for (const protocol of (h ? agent.protocols.concat(h.pair.protocol) : agent.protocols)) {   // a restart takes the held pair's off the list
    if (P.wired.has(protocol) || !protocol.onDataReceived) continue;
    P.wired.add(protocol);
    protocol.onDataReceived.subscribe((data, addr) => { const p = P.pair; if (p && addr && p.protocol === protocol && p.remoteAddr[1] === addr[1] && p.remoteAddr[0] === addr[0]) P.heardAt = Date.now(); });
  }
  const pair = agent.nominated || (h && h.pair);
  // a held pair carries whatever the new round came to, 'failed' included
  if (!pair || agent.state === 'closed' || (!h && agent.state === 'failed')) { P.pair = null; return; }
  const stun = pair.requestsReceived + pair.responsesReceived;
  if (P.pair !== pair) { P.pair = pair; P.heardAt = now; P.askedAt = 0; }
  else if (P.stun !== stun) P.heardAt = now;
  P.stun = stun;
  if (P.held !== h) { P.held = h; P.askedAt = 0; }
  // the pair in use answers to the same two waits, held or selected; a held one is asked with the hold's own names
  const ask = () => (agent.nominated ? check(pair) : h.ask());
  const check = (p) => { if (p.state !== PAIR_IN_PROGRESS) p.handle = agent.checkStart(p); };
  const held = (quiet) => { if (!h || h.quiet === quiet) return undefined; h.quiet = quiet; return 'states'; };
  if (now - P.heardAt < wait) { P.askedAt = 0; if (agent.nominated && pair.state === PAIR_FAILED) check(pair); return held(false); }
  if (!P.askedAt) { P.askedAt = now; ask(); return; }
  if (now - P.askedAt < wait) return;
  const said = held(true);
  if (!agent.nominated) return said;
  if (pair.state === PAIR_IN_PROGRESS && pair.handle && pair.handle.resolve) pair.handle.resolve();   // the check that got no answer ends
  pair.updateState(PAIR_FAILED); P.dead = pair;
  for (const c of agent.remoteCandidates.slice()) agent.pairRemoteCandidate(c);   // pairs left out while a better one was selected
  for (const p of agent.checkList.slice()) if (p !== pair && (!agent.replacesWith || agent.replacesWith(p))) check(p);
  return said;
}
// One look at every connection's path. One agent that throws costs the others nothing; `failed` hears of it once.
const pathThrew = new WeakSet();
function lookAtPaths(pcs, now, wait, failed) {
  for (const pc of pcs) for (const t of pc.iceTransports || []) {
    try { if (lookAtPath(t.connection, now, wait) === 'states' && pc.gifosStates) pc.gifosStates(); }
    catch (e) { if (failed && !pathThrew.has(t)) { pathThrew.add(t); failed(e); } }
  }
}

// A RESTART MAKES THE NEW PATH BEFORE IT GIVES UP THE OLD ONE, as in a browser (RFC 8445 section 9: what an agent sends goes on
// the pair it had until the restart has selected another). The page restarts ICE on links that work: a link's look in place, a
// move to another server, a new credential. The restart's own answer and its late addresses travel on that link's channel. werift
// dropped the selected pair with the answer, closed its TURN allocation and answered the far end's checks for the old name with
// the new password: the answer never left, the seat stayed 'connecting' for good, the far end read 'disconnected' 6 s later and
// nothing was heard either way. A bot behind a firewall that lets only TURN through met it on its first link, at the first look.
// The rule: the pair in use when a restart begins is HELD. It sends while no new pair is selected, it answers the checks for its
// old name, and its allocation stays open. It is let go when the far end is heard on the new pair, or with the connection. A held
// pair has a consent of its own, by werift's own class and times: one that stops answering fails the connection as a selected one
// does. While a pair is held the connection reads connected, because it is (statesThroughRestart). The names used are the pinned
// werift's own; a port without them is left as it is, and one that breaks inside a hold restarts as it would without it
// (page-unit core-restart fails when the names go). A pair given up for quiet (lookAtPath) is not held.
const heldPaths = new WeakMap();   // ICE agent -> { pair, names, consent, heard, closing, quiet, ask }
const HOLD_NAMES = ['restart', 'restartRemote', 'checkIncoming', 'close', 'canSendApplicationData', 'buildRequest', 'checkRequestOptions'];
function letGo(agent) {
  const h = heldPaths.get(agent);
  if (!h) return;
  heldPaths.delete(agent);
  if (h.consent) h.consent.stop();
  if (h.heard) h.heard.unSubscribe();
  delete h.pair.protocol.close;
  if (h.closing) Promise.resolve(h.pair.protocol.close()).catch(() => {});   // the restart is done with it (a TURN allocation of the old round)
}
function hold(agent) {
  const pair = agent.nominated, P = icePaths.get(agent);
  const givenUp = !!pair && (pair.state === PAIR_FAILED || (!!P && P.dead === pair && pair.state !== PAIR_SUCCEEDED));
  if (!pair || givenUp || !agent.canSendApplicationData()) return;   // none in use that carries: a pair held already stays the one in use
  letGo(agent);
  const { localUsername, localPassword, remoteUsername, remotePassword, iceControlling, remoteGeneration } = agent;
  const h = { pair, names: { [localUsername]: localPassword }, consent: null, heard: null, closing: false, quiet: false, ask: null };
  heldPaths.set(agent, h);   // from here letGo undoes whatever was done
  const request = () => agent.buildRequest({ nominate: false, localUsername, remoteUsername, iceControlling, localCandidate: pair.localCandidate });
  h.ask = () => { pair.protocol.request(request(), pair.remoteAddr, Buffer.from(remotePassword, 'utf8'), agent.checkRequestOptions(pair)).then(() => { pair.responsesReceived++; }, () => {}); };
  h.consent = new agent.consent.constructor({
    selected: () => pair, state: () => (heldPaths.get(agent) === h ? 'connected' : 'closed'), iceLite: () => false,
    setState: () => { const other = !!agent.nominated; letGo(agent); if (!other) agent.setState('failed'); },
    remoteGeneration: () => remoteGeneration, remotePassword: () => remotePassword, integrityAlgorithm: () => agent.options.messageIntegrity,
    buildRequest: request,
  });
  h.heard = agent.onData.subscribe(() => { if (agent.nominated && agent.nominated.packetsReceived && ['connected', 'completed'].includes(agent.state)) letGo(agent); });
  pair.protocol.close = () => { h.closing = true; return Promise.resolve(); };
  if (!agent.send.gifosHolds) {
    const send = agent.send;
    agent.send = async (data) => {
      const o = agent.nominated ? null : heldPaths.get(agent);
      if (!o) return send(data);
      if (o.consent.fresh) await o.pair.protocol.sendData(data, o.pair.remoteAddr);
    };
    agent.send.gifosHolds = true;
  }
  h.consent.start();
}
function holdPathInRestart(port) {
  const P = port && port.Connection && port.Connection.prototype;
  if (!P || HOLD_NAMES.some((k) => typeof P[k] !== 'function') || P.restart.gifosHolds) return;
  const { checkIncoming, close } = P;
  for (const k of ['restart', 'restartRemote']) {
    const orig = P[k];
    P[k] = function (...a) {
      try { hold(this); } catch (e) { letGo(this); }
      const r = orig.apply(this, a), h = heldPaths.get(this);
      if (h) Object.assign(this.userHistory, h.names);
      return r;
    };
    P[k].gifosHolds = true;
  }
  // a check for the old name is answered (it keeps the old pair alive at the far end) and says nothing about the new round
  P.checkIncoming = function (message, addr, protocol, ...a) {
    const h = heldPaths.get(this);
    if (h && String(message.getAttributeValue('USERNAME')).split(':')[0] !== this.localUsername) {
      if (protocol === h.pair.protocol && addr && addr[0] === h.pair.remoteAddr[0] && addr[1] === h.pair.remoteAddr[1]) h.pair.requestsReceived++;   // the far end is heard on the held pair
      return undefined;
    }
    return checkIncoming.call(this, message, addr, protocol, ...a);
  };
  P.close = function () { letGo(this); return close.call(this); };
}
// The states one connection reports while its restart runs on a held pair: what it read before, for as long as that pair
// carries (the new round connecting or failing changes nothing). Once the held pair has gone quiet they say what is so.
function statesThroughRestart(pc) {
  const M = pc.secureManager;
  if (!M || typeof M.setConnectionState !== 'function' || typeof M.updateIceConnectionState !== 'function') return;
  const { setConnectionState, updateIceConnectionState } = M, up = ['connected', 'completed'];
  const holds = (t) => { const h = heldPaths.get(t.connection); return !!h && !h.quiet; };
  const fine = (t) => t.state === 'closed' || up.includes(t.state);
  const carried = () => M.iceTransports.every((t) => fine(t) || (holds(t) && ['new', 'checking', 'failed'].includes(t.state)));
  const dtlsFailed = () => (M.dtlsTransports || []).some((d) => d.state === 'failed');
  // with nothing held only 'connecting' is kept back (a restart's first word); anything else is as werift says it
  M.setConnectionState = function (s) { if (!(this.connectionState === 'connected' && carried() && !dtlsFailed() && (s === 'connecting' || (s !== 'closed' && this.iceTransports.some(holds))))) setConnectionState.call(this, s); };
  M.updateIceConnectionState = function () { if (!(up.includes(this.iceConnectionState) && this.connectionState !== 'closed' && carried() && this.iceTransports.some((t) => heldPaths.has(t.connection)))) updateIceConnectionState.call(this); };
  // A held pair went quiet (say what is so), or is heard again (say again what was read before).
  let was = null;
  pc.gifosStates = () => {
    if (was && carried() && !dtlsFailed() && M.connectionState !== 'closed' && M.iceTransports.some(holds)) {
      for (const [k, v] of was) if (M[k] !== v) { M[k] = v; M[k + 'Change'].execute(v); }
      was = null; return;
    }
    const before = ['connectionState', 'iceConnectionState'].map((k) => [k, M[k]]);
    M.updateIceConnectionState();
    if (M.connectionState === 'connected' && !carried()) M.setConnectionState(M.iceTransports.some((t) => t.state === 'failed') ? 'failed' : 'connecting');
    if (before[0][1] === 'connected' && up.includes(before[1][1]) && M.connectionState !== 'connected') was = before;
  };
}

// THE DEBUG LOG'S FOLDER (diskBackend below). The core holds no file system: a host hands it ONE folder through
// this door, which names nothing but segment files (seg-<10 digits>.ndjson) inside it. `fs` is the host's own (the SDK's core
// process passes the fs its permission flags allow: write in this folder only). Returns null when the folder cannot be
// written (the seat then keeps its log in memory).
function debugDisk(dir, fs) {
  const NAME = /^seg-\d{10}\.ndjson$/;
  if (typeof dir !== 'string' || !dir || !fs) return null;
  const path = (n) => { if (!NAME.test(n)) throw new Error('GifOS core: the debug log folder holds segment files only'); return dir.replace(/[\\/]+$/, '') + '/' + n; };
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = dir.replace(/[\\/]+$/, '') + '/.probe';
    fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe);
  } catch (e) { return null; }
  const P = fs.promises;
  return {
    list: async () => { const out = []; for (const n of await P.readdir(dir)) if (NAME.test(n)) out.push({ name: n, size: (await P.stat(path(n))).size }); return out; },
    read: async (n) => P.readFile(path(n), 'utf8'),
    append: async (n, text) => P.appendFile(path(n), text),
    remove: async (n) => P.unlink(path(n)).catch((e) => { if (!e || e.code !== 'ENOENT') throw e; }),
  };
}

const debugDiskOf = (dir) => debugDisk(dir, require('fs'));

const DISK_CAP = 10 * 1024 * 1024;
const DISK_SEGMENT = 1024 * 1024;            // one segment file; the ring drops whole segments
const DISK_BUFFER = 256 * 1024;              // bytes waiting to be written, at most
const DISK_LINE_OVERHEAD = 160;              // the record's own fields around its batch, so the running estimate counts what the disk holds

// The log's backend over that folder. No browser has such a folder, so the code is the host's and no page loads it; lib is the page's
// own library (GifOS.debugLog: its memory ring, ring plan and byte count). io is the door to ONE folder:
//   list() -> [{ name, size }]   read(name) -> text   append(name, text)   remove(name)
// A segment is seg-<first record id>.ndjson, one record per line: {"id":..,"sid":..,"room":..,"t":..,"bytes":..,"surface":..,"data":<batch>}.
// The ring works in whole segments (sizes() lists segments, del() drops them), so the folder holds between
// DISK_CAP - DISK_SEGMENT and DISK_CAP bytes. put() waits in a buffer of at most DISK_BUFFER bytes that is written when it
// is full, DEBUG_LOG_FLUSH_MS (timings.json) after its first batch, before a read and on sync(). A line cut by a crash is skipped; a restart
// opens the newest segment only to find the next id and goes on in a new segment. If the folder stops answering, the
// backend turns into a memory ring of MEMORY_CAP (the seat's memory never grows past it).
function diskBackend(io, lib, o) {
  o = o || {};
  const { memoryBackend, dropPlan, byteLen, MEMORY_CAP } = lib;
  const segBytes = o.segment || DISK_SEGMENT, bufMax = o.buffer || DISK_BUFFER, flushMs = o.flushMs || 0;   // the longest a batch waits in memory (timings.json); 0 = write at once
  const setT = o.setTimeout || ((f, ms) => setTimeout(f, ms)), clrT = o.clearTimeout || ((h) => clearTimeout(h));
  const NAME = /^seg-(\d{10})\.ndjson$/;
  const nameOf = (first) => 'seg-' + String(first).padStart(10, '0') + '.ndjson';
  const META = /^\{"id":(\d+),"sid":("(?:[^"\\]|\\.)*"),"room":("(?:[^"\\]|\\.)*"),"t":(\d+),"bytes":(\d+),"surface":("(?:[^"\\]|\\.)*"),"data":/;
  let segs = null, next = 1, active = null, buf = [], bufBytes = 0, timer = null, opening = null, mem = null, dropped = 0;
  let chain = Promise.resolve();
  const io1 = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };   // the folder's own order
  function fall(e) {                        // the folder failed: from here on the ring lives in memory
    if (mem) return;
    mem = memoryBackend(); segs = []; active = null; buf = []; bufBytes = 0;
    if (timer != null) { clrT(timer); timer = null; }
    dropped++;
  }
  function parse(line) {
    const m = META.exec(line); if (!m || line.charCodeAt(line.length - 1) !== 125) return null;
    let data = line.slice(m[0].length, -1);
    try { JSON.parse(data); return { id: +m[1], sid: JSON.parse(m[2]), room: JSON.parse(m[3]), t: +m[4], bytes: +m[5], surface: JSON.parse(m[6]), data: data }; } catch (e) { return null; }
  }
  function open() {
    if (opening) return opening;
    return opening = (async () => {
      try {
        const found = [];
        for (const f of await io.list()) { const m = NAME.exec(f.name); if (m) found.push({ first: +m[1], name: f.name, bytes: f.size | 0 }); }
        found.sort((a, b) => a.first - b.first);
        segs = found;
        const last = found[found.length - 1];
        next = last ? last.first : 1;
        if (last && last.bytes) {
          const lines = String(await io.read(last.name)).split('\n');
          for (let i = lines.length - 1; i >= 0; i--) { const m = /^\{"id":(\d+),/.exec(lines[i]); if (m && parse(lines[i])) { next = +m[1] + 1; break; } }
        }
        active = null;                    // a restart writes in a segment of its own: the old tail may end in a cut line
      } catch (e) { fall(e); }
    })();
  }
  async function flushNow() {
    if (timer != null) { clrT(timer); timer = null; }
    if (!buf.length || !active) { buf = []; bufBytes = 0; return; }
    const text = buf.join(''), seg = active; buf = []; bufBytes = 0;
    try { await io.append(seg.name, text); } catch (e) { fall(e); }
  }
  const flush = () => io1(flushNow);
  // the memory ring after a failure: it keeps itself under MEMORY_CAP (the store's cap is the disk's)
  async function memPut(r) {
    const id = await mem.put(r);
    const plan = dropPlan(await mem.sizes(), MEMORY_CAP);
    if (plan.drop.length) await mem.del(plan.drop);
    return id;
  }
  return {
    cap: DISK_CAP,
    overhead: DISK_LINE_OVERHEAD,
    get degraded() { return !!mem; },
    get dropped() { return dropped; },
    put: async (r) => {
      await open();
      if (mem) return memPut(r);
      return io1(async () => {
        if (mem) return memPut(r);
        const id = next++;
        const line = '{"id":' + id + ',"sid":' + JSON.stringify(r.sid) + ',"room":' + JSON.stringify(r.room) + ',"t":' + (+r.t) + ',"bytes":' + (+r.bytes) + ',"surface":' + JSON.stringify(r.surface || '') + ',"data":' + r.data + '}\n';
        const n = byteLen(line);
        if (!active || (active.bytes > 0 && active.bytes + n > segBytes)) {
          await flushNow();
          if (mem) return memPut(r);
          active = { first: id, name: nameOf(id), bytes: 0 }; segs.push(active);
        }
        active.bytes += n; buf.push(line); bufBytes += n;
        if (bufBytes >= bufMax) await flushNow();
        else if (flushMs <= 0) await flushNow();
        else if (timer == null) timer = setT(() => { timer = null; flush(); }, flushMs);
        return id;
      });
    },
    sizes: async () => { await open(); if (mem) return mem.sizes(); return segs.map((s) => [s.first, s.bytes]); },
    del: async (ids) => {
      await open();
      if (mem) return mem.del(ids);
      return io1(async () => {
        const gone = new Set(ids);
        for (const s of segs.slice()) {
          if (!gone.has(s.first)) continue;
          if (s === active) { active = null; buf = []; bufBytes = 0; if (timer != null) { clrT(timer); timer = null; } }
          try { await io.remove(s.name); } catch (e) { fall(e); return; }
          segs.splice(segs.indexOf(s), 1);
        }
      });
    },
    all: async () => {
      await open();
      if (mem) return mem.all();
      return io1(async () => {
        await flushNow();
        if (mem) return mem.all();
        const out = [];
        for (const s of segs) {
          let text = '';
          try { text = String(await io.read(s.name)); } catch (e) { fall(e); return mem.all(); }
          for (const line of text.split('\n')) { if (!line) continue; const r = parse(line); if (r) out.push(r); }
        }
        return out;
      });
    },
    clear: async () => {
      await open();
      if (mem) return mem.clear();
      return io1(async () => {
        active = null; buf = []; bufBytes = 0; if (timer != null) { clrT(timer); timer = null; }
        for (const s of segs.splice(0)) { try { await io.remove(s.name); } catch (e) { fall(e); return; } }
      });
    },
    sync: async () => { await open(); if (!mem) await flush(); },
    // what is held in memory right now (the unit tests read it)
    held: () => bufBytes,
  };
}

function participant(opts) {
  opts = opts || {};
  if (!opts.url) throw new Error('createMeeting: opts.url is the meeting URL');
  const site = opts.site || siteDir(opts.appRoot || require('path').join(HERE, '..', '..'));
  const appRoot = site.root || null;
  const files = site.files, platform = site.platform;
  const log = typeof opts.log === 'function' ? opts.log : null;
  // EVERY SEAT CARRIES MEDIA (above): a participant this host cannot give the media plane is refused here, by name,
  // before anything runs. There is no data-only participant.
  const nm = files.nodeMedia;
  const media = opts.media;
  const noPlane = (what) => new Error('GifOS core: every seat carries media, so createMeeting needs ' + what + ' (a seat with no camera or microphone still runs the media plane)');
  if (!(media && media.Opus)) throw noPlane('opts.media { Opus } (the Opus codec the plane hears, mixes and speaks with)');
  if (!opts.webrtc) throw noPlane('opts.webrtc, a media port with RTP tracks (werift)');
  if (!(nm && nm.host && nm.plane && foldLib(files))) throw noPlane('a site with a Node media plane (files.json "nodeMedia" host and plane, and the fold library in "media")');

  const pageCounts = new Map(), hostCounts = new Map();
  const count = (note, k) => { const key = note + (k != null ? '.' + String(k) : ''); pageCounts.set(key, (pageCounts.get(key) || 0) + 1); };
  // The newest ERRORS_KEPT entries, plus a count per place: a callback that throws on every run cannot grow memory.
  const ERRORS_KEPT = 200;
  const errors = [], errorsBy = new Map();
  let errorsDropped = 0;
  const fail = (where, e) => {
    const at = Date.now(), error = String((e && e.stack) || e);
    errors.push({ where, at, error });
    if (errors.length > ERRORS_KEPT) { errors.shift(); errorsDropped++; }
    const c = errorsBy.get(where);
    if (c) { c.count++; c.last = at; c.sample = error; } else errorsBy.set(where, { count: 1, first: at, last: at, sample: error });
    if (log) log('error', where, e);
  };
  const guard = (where, fn) => function () { try { return fn.apply(this, arguments); } catch (e) { fail(where, e); } };

  // events on the global (window.addEventListener ...)
  const bus = new EventTarget();
  const g = {};
  let closed = false;

  // timers: browser-shaped numeric ids, every one held so close() can stop the participant
  const timers = new Map();
  let nextTimer = 1;
  const setT = (fn, ms, ...a) => {
    if (closed) return 0;
    const id = nextTimer++;
    timers.set(id, setTimeout(() => { timers.delete(id); try { if (typeof fn === 'function') fn(...a); } catch (e) { fail('timer', e); } }, ms));
    return id;
  };
  const setI = (fn, ms, ...a) => {
    if (closed) return 0;
    const id = nextTimer++;
    timers.set(id, setInterval(() => { try { if (typeof fn === 'function') fn(...a); } catch (e) { fail('interval', e); } }, Math.max(1, +ms || 0)));
    return id;
  };
  const clearT = (id) => { const h = timers.get(id); if (h) { clearTimeout(h); clearInterval(h); timers.delete(id); } };

  // sockets: the platform's WebSocket, with callback errors kept and every socket closed by close()
  const sockets = new Set();
  const RealWS = browserSocket(globalThis.WebSocket);
  class WebSocketHost extends RealWS {
    // the page's Origin on the upgrade, as a browser sends it (the relay refuses a socket with none)
    constructor(url, protocols) { super(url, Object.assign(protocols === undefined ? {} : { protocols }, { headers: { Origin: location.origin } })); sockets.add(this); this.addEventListener('close', () => sockets.delete(this)); }
    addEventListener(t, f, o) { return super.addEventListener(t, typeof f === 'function' ? (f.__g || (f.__g = guard('socket ' + t, f))) : f, o); }
    removeEventListener(t, f, o) { return super.removeEventListener(t, (f && f.__g) || f, o); }
  }
  for (const t of ['open', 'message', 'close', 'error']) {
    Object.defineProperty(WebSocketHost.prototype, 'on' + t, {
      get() { return this['__on' + t] || null; },
      set(f) { if (this['__on' + t]) this.removeEventListener(t, this['__on' + t]); this['__on' + t] = f; if (typeof f === 'function') this.addEventListener(t, f); },
    });
  }

  const location = makeLocation(pageUrl(opts.url, site), {
    use: (what) => count('page:' + what),
    change: (oldHash, newHash) => { if (oldHash !== newHash) setT(() => g.dispatchEvent(new Event('hashchange'))); },
  });

  const subtle = nodeCrypto.webcrypto.subtle;

  // THE DEVICE'S NETWORK (navigator.onLine, the offline and online events). A browser tells the page when its device's
  // network goes away and when it comes back, and the Core rides that edge: the net-dark clock starts and the mesh holds
  // still (silence in the dark is the seat's own, never evidence about the room), and at the return the door is read
  // again, the links are probed and rebuilt, the relay socket reconnects at once and the direct paths are tried again.
  // This host reads the same fact from the OS: the device is online while an interface other than loopback is up,
  // running and addressed (os.networkInterfaces lists only those). It looks every NET_LOOK_MS and, on a change, sets
  // navigator.onLine and fires the event on the participant's global, as a browser does.
  const netUp = () => {
    try { return Object.values(require('os').networkInterfaces()).some((list) => (list || []).some((a) => !a.internal)); } catch (e) { return netOnline; }
  };
  let netOnline = true;
  netOnline = netUp();
  const netLook = () => {
    const up = netUp();
    if (up === netOnline) return;
    netOnline = up;
    bus.dispatchEvent(up ? new Event('online') : new Event('offline'));
  };

  Object.assign(g, {
    console: ['log', 'info', 'warn', 'error', 'debug', 'trace'].reduce((c, k) => { c[k] = (...a) => { if (log) log(k, ...a); }; return c; }, { table() {}, group() {}, groupEnd() {}, groupCollapsed() {}, time() {}, timeEnd() {}, assert() {}, count() {} }),
    setTimeout: setT, setInterval: setI, clearTimeout: clearT, clearInterval: clearT,
    queueMicrotask: (fn) => queueMicrotask(() => { try { fn(); } catch (e) { fail('microtask', e); } }),
    fetch: siteFetch(appRoot, location, globalThis.fetch),
    Response: globalThis.Response, Request: globalThis.Request, Headers: globalThis.Headers,
    WebSocket: WebSocketHost, TextDecoder, URL, URLSearchParams, performance, structuredClone, atob, btoa,
    AbortController, AbortSignal, Blob, Event, CustomEvent, EventTarget, MessageChannel, DOMException,
    CompressionStream, DecompressionStream, ReadableStream, WritableStream, TransformStream,
    addEventListener: (t, f, o) => bus.addEventListener(t, typeof f === 'function' ? (f.__g || (f.__g = guard('event ' + t, f))) : f, o),
    removeEventListener: (t, f, o) => bus.removeEventListener(t, (f && f.__g) || f, o),
    dispatchEvent: (e) => bus.dispatchEvent(e),
    // A top-level page posts to itself: delivered later, from its own origin.
    postMessage: (data) => setT(() => { const e = new Event('message'); Object.assign(e, { data, origin: location.origin, source: g }); bus.dispatchEvent(e); }),
    location,
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) GifOS-Core/1 Node/' + process.versions.node, vendor: '', get onLine() { return netOnline; },
      hardwareConcurrency: require('os').cpus().length, language: 'en-US', languages: ['en-US'], platform: 'Linux' },
    localStorage: makeStorage(opts.storage), sessionStorage: makeStorage(opts.session),
    WEBKIT_ENGINE: false,
  });
  const realmOf = (ctx) => vm.runInContext('({ Uint8Array, ArrayBuffer, Map, Promise, Array, Object, Error })', ctx);

  // every name the core reads off its platform: a Node host without it reads undefined (never a ReferenceError)
  for (const part of ['core']) for (const n of platform[part].platform) if (!(n in g) && n !== 'GifOS') g[n] = undefined;
  // the page globals the core still names: every use throws, naming the global and the member (see THE PAGE IS NOT HERE)
  const noPage = (name, what) => { count('page:' + name, what); throw new Error('GifOS core: the page global ' + name + (what != null ? '.' + String(what) : '') + ' was used, and this host has no page (js/core/node.js)'); };
  const pageGlobal = (name, shims) => new Proxy(function () {}, {
    get(t, k) {
      if (shims && Object.prototype.hasOwnProperty.call(shims, k)) { hostCounts.set(name + '.' + String(k), (hostCounts.get(name + '.' + String(k)) || 0) + 1); return shims[k](); }
      if (k === 'then' || typeof k === 'symbol') return undefined;   // an await or an inspection is not a use
      return noPage(name, k);
    },
    set(t, k) { noPage(name, k); return false; },
    has(t, k) { return noPage(name, k); },
    apply() { return noPage(name, '()'); },
    construct() { return noPage(name, 'new'); },
  });
  let current = null;
  const docShims = {
    currentScript: () => current,
    hidden: () => false,
    visibilityState: () => 'visible',
    addEventListener: () => () => {},
    removeEventListener: () => () => {},
  };
  for (const n of platform.core.page) if (!(n in g) && n !== 'window' && n !== 'Event') g[n] = pageGlobal(n, n === 'document' ? docShims : null);
  if (!g.document) g.document = pageGlobal('document', docShims);   // the core libraries name it even when the meeting does not

  const context = vm.createContext(g, { name: 'gifos participant' });
  g.window = g.self = g.globalThis = g.parent = g.top = context;
  // every peer connection this participant makes is held, so close() ends it as a closed tab does
  const pcs = new Set();
  // THE ENCODED CAMERA (opts.media.h264: the host feeds H.264 its own encoder made; ports/h264.js, files.json
  // "nodeMedia".h264). Built once the participant's timings exist; until then no connection is made.
  let h264Port = null;
  const wantH264 = !!media.h264;
  {
    const port = typeof opts.webrtc === 'function' ? opts.webrtc(realmOf(context)) : opts.webrtc;
    for (const k of Object.keys(port || {})) g[k] = port[k];
    boundIceRequestIds(port); holdPathInRestart(port);
    const PC = g.RTCPeerConnection;
    // the plane sends and hears on the port's RTP tracks: a port with none (data channels only) cannot carry a seat
    if (typeof PC !== 'function' || !(g.MediaStreamTrack && g.RtpPacket)) throw noPlane('a webrtc port with RTCPeerConnection and RTP tracks (MediaStreamTrack, RtpPacket: werift)');
    {
      // THE PORT'S RTCPeerConnection MUST BE A CLASS THE HOST CAN EXTEND. A wrapper function that borrows the real class's
      // prototype and returns `new Real(cfg)` hands back connections without the host's class below (addTrack's rule, one
      // stream per remote stream, the keyframe hooks) and gives no error: a seat's voice then leaves on another sender's
      // slot, where no page plays it. Such a port is refused when the seat starts; the constructor below checks each
      // connection too, for a wrapper this reading does not see.
      const PORT_CLASS = 'GifOS core: the webrtc port\'s RTCPeerConnection must be a class the host can extend (its constructor returns a different object, so the host\'s connection rules would be lost). Subclass the port\'s RTCPeerConnection instead of wrapping it in a function.';
      if (PC.prototype && PC.prototype.constructor !== PC) throw new Error(PORT_CLASS);
      // THE MESSAGE CEILING. The core cuts a big frame into 100 KB pieces (gifos-net.js FRAG_PART) because every browser
      // takes data channel messages of 256 KB (Chrome, Safari) or more (Firefox). A port that declares less in its SDP is
      // sent nothing bigger: the far browser's send() refuses the piece, the core drops it, and the frame never lands
      // (werift declares 64 KB by default: a core seat got every small frame but never an app's bytes, so Take Turns
      // never mounted there). So the host asks the port for the browsers' ceiling; a port without the option ignores it.
      const BROWSER_MAX_MESSAGE = 262144;
      // VP8 AND OPUS, AND H.264 ONLY FOR AN ENCODED CAMERA. A browser offers H264 first (preferHwVideo in meeting.js).
      // This host encodes no H264 and nothing but Opus, so a connection that answered the browser's whole list could
      // settle on a codec it cannot send: every connection offers and answers video/VP8 and audio/opus alone. A seat
      // whose camera is an H.264 encoder (opts.media.h264) offers H.264 first (Constrained Baseline, mode 1: ports/h264.js),
      // then VP8: its own picture leaves only on a pair that agreed on H.264 (the camera track's codec keeps it off any
      // other), and what it forwards stays in the codec its pair agreed on. The video lines keep the feedback werift's
      // codec carries (nack, nack pli, goog-remb, transport-cc), and H.264 adds ccm fir (a browser may ask a keyframe that
      // way). A port with no codec builders (the loopback port) is left as it is.
      const nodeCodecs = () => {
        if (!port || typeof port.useVP8 !== 'function' || typeof port.useOPUS !== 'function') return null;
        const fb = [
          { type: 'nack' },
          { type: 'nack', parameter: 'pli' },
          { type: 'goog-remb' },
          { type: 'transport-cc' },
        ];
        const video = [port.useVP8({ rtcpFeedback: fb })];
        if (wantH264) {
          if (!h264Port) throw new Error('GifOS core: an H.264 camera needs the site\'s H.264 port (files.json "nodeMedia".h264)');
          return { video: h264Port.codecs(fb.concat([{ type: 'ccm', parameter: 'fir' }])).concat(video), audio: [port.useOPUS()] };
        }
        return { video, audio: [port.useOPUS()] };
      };
      // A KEYFRAME ASK REACHES THE PICTURE'S SOURCE. werift ends a PLI or FIR at the sender that received it; a track
      // that can make a keyframe (an encoded camera: track.gifosKeyframe) is told, whichever pair asked. The track is read
      // at the ask (replaceTrack may have swapped it). Every sender is hooked once, as it appears.
      const keyHooked = new WeakSet();
      const hookKeys = (pc) => {
        let ts = [];
        try { ts = pc.getTransceivers(); } catch (e) { ts = []; }
        for (const t of ts) {
          const sd = t && t.sender;
          if (!sd || keyHooked.has(sd) || !sd.onKeyFrameRequest || typeof sd.onKeyFrameRequest.subscribe !== 'function') continue;
          keyHooked.add(sd);
          sd.onKeyFrameRequest.subscribe((why) => { const tr = sd.track; if (tr && typeof tr.gifosKeyframe === 'function') tr.gifosKeyframe(why); });
        }
      };
      // ONE MediaStream PER REMOTE STREAM, as a browser gives it: every track a peer sends in one stream (its voice and its
      // camera) arrives in the same object, so the page's claim of that stream holds both. A port that hands a new
      // single-track stream with each track event (werift does) would leave the claim holding the last track only: a
      // browser's camera arrives after its voice, and the voice was lost. The host keeps one object per stream id per
      // connection and hands the page that object, with the new track added to it.
      // AN ENDED TRACK LEAVES THAT STREAM, as Chromium takes it out. A sender that stops a copy's line and ships the copy
      // again keeps the copy's stream id, so the new track lands in the stream the old one was in. werift ends the old
      // track only when the answer is set, after it has handed over the new one, so the page's own sweep at the track
      // event (dropEndedRemoteTracks) still saw it live and the stream then read [ended, live] for good. Whatever takes a
      // stream's first sound took the ended one: a row mate played nothing of its head's room mix (350-seat room: 16 mates
      // heard no other row, and a head whose room feed read so fed its own mates nothing). So after every description, and
      // before a new track goes in, each held stream loses the tracks that ended.
      // NO STEP WAITS FOR THE ADDRESSES (as in a browser: a description stands at once, each address follows as it is found).
      // werift finishes each local description, and every step queued behind it, only when its gathering ends: 5 s with a
      // STUN server that does not answer. The page's glare clock is 4 s (GLARE_YIELD_MS), so with both sides offering at once
      // each kept half of another connection, and a seat back from the dark was silent for 41-46 s. The gathering itself is
      // the port's and runs on to its end: a late outside address is found, sent and used. gatherCandidates is werift's
      // internal name (its version is pinned; page-unit core-gather fails when it goes): a port that never calls it waits
      // as it always did, and says so once.
      let gathersApart = false, gatherTold = false;
      // EACH CONNECTION HAS ITS OWN CERTIFICATE, as in a browser, made at its first offer or answer and kept for its life (a
      // renegotiation and an ICE restart keep it). The page knows a rebuilt connection by it (THE NEW-PC RULE, meeting.js
      // offerNeedsFreshPc). werift's default is one for the whole process: a far end that still read the old connection as
      // live took the new one's offer for a renegotiation of the old and refused every one until the old one failed (17 s).
      // A port that refuses the option, or gives two connections one certificate, works as before and is told of once.
      let ownCert = true, certTold = false, cert0 = '';
      const certShared = (why) => { if (log && !certTold) { certTold = true; log('warn', 'GifOS core: webrtc port: no certificate per connection (' + why + '): a rebuilt connection is not known as new while the old one reads live'); } };
      const ONTRACK = Object.getOwnPropertyDescriptor(PC.prototype, 'ontrack');
      if (!(ONTRACK && ONTRACK.get && ONTRACK.set)) throw new Error('GifOS core: the media plane needs a webrtc port whose RTCPeerConnection has an ontrack accessor (one stream per remote stream is kept there)');
      g.RTCPeerConnection = class RTCPeerConnection extends PC {
        constructor(cfg, ...a) {
          const merged = Object.assign({ maxMessageSize: BROWSER_MAX_MESSAGE }, cfg || {});
          const codecs = nodeCodecs();
          if (codecs) merged.codecs = codecs;   // after cfg, so a caller's list cannot put H264 or PCMU back
          if (ownCert) {
            try { super(Object.assign({ certificateScope: 'standard' }, merged), ...a); }
            catch (e) { super(merged, ...a); ownCert = false; certShared('the option is refused'); }   // a config that is itself wrong throws here again, as it did
          } else super(merged, ...a);
          if (Object.getPrototypeOf(this) !== new.target.prototype) { try { this.close(); } catch (e) {} throw new Error(PORT_CLASS); }   // see PORT_CLASS above
          statesThroughRestart(this); pcs.add(this); this._gifosStreams = new Map(); this._gifosOnTrack = null;
        }
        // A CONNECTION THE PAGE CLOSES ITSELF SAYS NOTHING (W3C close(): the states read 'closed', no event is fired). werift fires
        // 'connectionstatechange' inside close(), while the page still holds the old connection: a door dialled again after 4 s
        // (rebuildPc) then read as a lost link, the mesh ended the dial and threw the newcomer's question away with it, and the
        // new connection opened with nobody asking on it until the retry's knock. In a browser the question rides the new one.
        close() {
          pcs.delete(this);
          for (const n of ['connectionstatechange', 'iceconnectionstatechange', 'signalingstatechange']) { this['on' + n] = null; if (typeof this.removeAllListeners === 'function') this.removeAllListeners(n); }
          return super.close();
        }
        gatherCandidates() {
          gathersApart = true;
          Promise.resolve(super.gatherCandidates()).catch(() => {});   // closed under it: nobody waits for its end
          return Promise.resolve();
        }
        // ADDTRACK TAKES ONLY A TRANSCEIVER THAT NEVER SENT (W3C addTrack; JSEP 5.2.2): one whose negotiated direction was
        // ever sendrecv or sendonly is not reused, with or without a track. werift counts a transceiver as used only when
        // it sent WITH a track, so addTrack took a negotiated trackless one (a job's slot, a pipe reservation) for the main
        // voice. The voice then left under that slot's stream name, and the far page filed it there and never played it
        // as the person (rooms/core-pack: no page heard the Node row head). The host marks every transceiver that has
        // negotiated a send direction, after each description and before each addTrack, as a browser does.
        _gifosSent() {
          try { for (const t of this.getTransceivers()) { const d = t.currentDirection; if (d === 'sendrecv' || d === 'sendonly') t.usedForSender = true; } } catch (e) {}
          if (wantH264) hookKeys(this);
        }
        _gifosEnded() {
          for (const st of this._gifosStreams.values()) {
            try { for (const t of st.getTracks().slice()) if (t && t.readyState === 'ended') st.removeTrack(t); } catch (e) {}
          }
        }
        addTrack(...a) { this._gifosSent(); const sd = super.addTrack(...a); if (wantH264) hookKeys(this); return sd; }
        addTransceiver(...a) { const t = super.addTransceiver(...a); if (wantH264) hookKeys(this); return t; }
        setLocalDescription(...a) {
          const r = super.setLocalDescription(...a);
          return Promise.resolve(r).then((v) => {
            this._gifosSent(); this._gifosEnded();
            if (!certTold && !this._gifosCert) {
              const m = /\na=fingerprint:(\S+ \S+)/.exec((this.localDescription && this.localDescription.sdp) || '');
              if (m) { this._gifosCert = true; if (!cert0) cert0 = m[1]; else if (cert0 === m[1]) certShared('two connections have the same one'); }
            }
            if (log && !gathersApart && !gatherTold && !(a[0] && a[0].type === 'rollback')) { gatherTold = true; log('warn', 'GifOS core: webrtc port: gatherCandidates is not its gathering step: a description waits for the addresses'); }
            return v;
          });
        }
        setRemoteDescription(...a) { const r = super.setRemoteDescription(...a); return Promise.resolve(r).then((v) => { this._gifosSent(); this._gifosEnded(); return v; }); }
        get ontrack() { return ONTRACK && ONTRACK.get ? ONTRACK.get.call(this) : super.ontrack; }   // the port calls the handler through this getter: it must get the wrapped one
        set ontrack(fn) {
          if (!ONTRACK || !ONTRACK.set) { super.ontrack = fn; return; }
          this._gifosOnTrack = typeof fn === 'function' ? fn : null;
          ONTRACK.set.call(this, this._gifosOnTrack ? (ev) => this._gifosOnTrack.call(this, this._gifosTrackEvent(ev)) : null);
        }
        _gifosTrackEvent(ev) {
          this._gifosEnded();
          const streams = (ev.streams || []).map((st) => {
            const held = this._gifosStreams.get(st.id);
            if (!held) { this._gifosStreams.set(st.id, st); return st; }
            for (const t of st.getTracks()) if (!held.getTracks().includes(t)) held.addTrack(t);
            return held;
          });
          return { type: 'track', track: ev.track, streams, transceiver: ev.transceiver, receiver: ev.receiver, target: this };
        }
      };
      for (const k of Object.getOwnPropertyNames(PC)) if (!(k in g.RTCPeerConnection)) try { g.RTCPeerConnection[k] = PC[k]; } catch (e) {}
    }
  }
  // crypto.subtle results are this realm's ArrayBuffers in the page's own realm
  const R = realmOf(context);
  const own = (v) => (v instanceof ArrayBuffer ? new R.Uint8Array(new Uint8Array(v)).buffer : v);
  const csub = {};
  for (const k of ['digest', 'encrypt', 'decrypt', 'sign', 'verify', 'importKey', 'exportKey', 'generateKey', 'deriveKey', 'deriveBits', 'wrapKey', 'unwrapKey']) {
    csub[k] = (...a) => new R.Promise((res, rej) => subtle[k](...a).then((v) => res(own(v)), rej));
  }
  // AES-GCM RUNS IN THIS TURN. Node's subtle does each call on the thread pool and settles it in a later turn of the event
  // loop, so one sealed frame costs one whole turn. The core seals and opens a pair's frames one after another (an ordered
  // chain), so a participant sent one frame per turn: with several media participants in one process on a small box a turn
  // is 200 ms, the chain fell 10-30 s behind what the meeting produced, and offers, answers and seat frames arrived that
  // late (a row-mate lost its seat, a head never shipped its row's mix). The same cipher, made here in the call, settles
  // in the microtask a browser's does.
  const gcm = (dec) => (alg, key, data) => new R.Promise((res, rej) => {
    let c = null, body = null;
    try {
      if (!alg || alg.name !== 'AES-GCM' || (alg.tagLength != null && alg.tagLength !== 128)) throw 0;
      const ko = nodeCrypto.KeyObject.from(key), u8 = (v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Buffer.from(v));
      body = u8(data);
      if (dec && body.length < 16) throw 0;
      c = (dec ? nodeCrypto.createDecipheriv : nodeCrypto.createCipheriv)('aes-' + ko.symmetricKeySize * 8 + '-gcm', ko, u8(alg.iv));
      if (alg.additionalData) c.setAAD(u8(alg.additionalData));
    } catch (e) { subtle[dec ? 'decrypt' : 'encrypt'](alg, key, data).then((v) => res(own(v)), rej); return; }   // anything else: the port's own subtle
    try {
      let out;
      if (dec) { c.setAuthTag(body.subarray(body.length - 16)); out = Buffer.concat([c.update(body.subarray(0, body.length - 16)), c.final()]); }
      else out = Buffer.concat([c.update(body), c.final(), c.getAuthTag()]);
      res(new R.Uint8Array(out).buffer);
    } catch (e) { const err = new Error('The operation failed for an operation-specific reason'); err.name = 'OperationError'; rej(err); }
  });
  csub.encrypt = gcm(false); csub.decrypt = gcm(true);
  g.crypto = { subtle: csub, getRandomValues: (a) => nodeCrypto.webcrypto.getRandomValues(a), randomUUID: () => nodeCrypto.randomUUID() };
  const te = new TextEncoder();
  g.TextEncoder = class TextEncoder { get encoding() { return 'utf-8'; } encode(s) { return new R.Uint8Array(te.encode(s)); } };

  // what a page's head scripts set before the meeting's scripts run (a host's own settings, e.g. GIFOS_SCALE)
  let audio = null;
  if (opts.globals) for (const k of Object.keys(opts.globals)) g[k] = opts.globals[k];
  // THE RELEASE this core is (the signed core's build): what a page reads from its /versions/<x>/ address. The update rule
  // (js/gifos-update.js) compares it with the site's live release and meet floor. None: an edge build, never moved.
  if (opts.release && /^\d+\.\d+\.\d+(\.\d+)?$/.test(String(opts.release))) g.GIFOS_VERSION = String(opts.release);
  // the core, then the app runtime (files.json "apps": apps' data, signatures and gifos.room, with no app frame).
  // Then the fold library and the Node plane. The fold library needs GifOS.timings, which the core has already run.
  // The browser plane is not loaded.
  const run = files.core.concat(files.apps || []);
  // THE EXPLICIT-CONTENT CHECK'S LIBRARY (files.json "nodeMedia".xvLib, js/gifos-explicit.js): the page's own rules, tracker
  // and loop, run before the plane, so a seat with no model runner still reads the same where-required rules and fails closed.
  run.push(foldLib(files)); if (nm.xvLib) run.push(nm.xvLib); if (nm.xvCheck) run.push(nm.xvCheck); run.push(nm.plane);
  // GifOS.host: the host's facts the meeting asks about, there before the scripts run (a library that has page parts,
  // such as js/meet-subs.js, reads page: false at load and leaves them off). A host with no screen is never a hidden
  // tab (the core's background-tab paths are for a browser that hides the page).
  // GifOS.debugDisk: the folder for the debug log, found the first time the log asks (debug on only): opts.debugDisk (the door, or a
  // function that makes it), else opts.debugDir through this host's own fs. None, or an unwritable folder = the memory ring.
  let dd, ddDone = false;
  const debugDiskGet = () => {
    if (!ddDone) {
      ddDone = true;
      try { dd = typeof opts.debugDisk === 'function' ? opts.debugDisk() : (opts.debugDisk || (opts.debugDir ? debugDiskOf(opts.debugDir) : null)); } catch (e) { dd = null; }
      // what the page asks for (meet-debuglog.js autoBackend); its waits are this participant's own timers
      if (dd) dd = Object.create(dd, { backend: { value: (lib) => diskBackend(dd, lib, { flushMs: ((context.GifOS || {}).timings || {}).DEBUG_LOG_FLUSH_MS, setTimeout: setT, clearTimeout: clearT }) } });
    }
    return dd || undefined;
  };
  g.GifOS = { get debugDisk() { return debugDiskGet(); }, host: {
    page: false,
    hidden: () => false,
    parentOrigin: () => '',
    whenSupported: (f) => f(),
    scriptOrder: () => [],
    loadScript: () => Promise.resolve(false),
    viewport: () => ({ w: 0, h: 0 }),
    // THE ONE RELOAD (a page's location.reload): the update, the freeze resume, the door. See RELOAD below.
    reload: (why, detail) => reloadSeat(why, detail),
    // No person reads an update bar here: the host takes the bar's Update itself (opts.followReleases false: only the
    // moves a page makes with no tap, the meet floor and an emergency).
    followReleases: opts.followReleases !== false,
  } };
  for (const rel of run) {
    current = { src: new URL(rel, location.href).href };
    try { script(site, rel).runInContext(context); } finally { current = null; }
  }
  const GifOS = context.GifOS;
  // The view this host stands in for: the page in its address is the view (a broadcast page -> 'cast'), told to the
  // core through its interface as the broadcast page's own surface does (js/core/view/cast.js), never by the address.
  if (!GifOS.viewSurface && linkOf(site).read(location.pathname, '', location.hash).cast) GifOS.viewSurface = { name: 'cast', page: 'cast.html' };
  // NO VIEW: the core asks no view anything (it says what changed on the paint bus, and a host with no screen has no
  // painter), so this host links the core alone; the Node plane (below) puts in the media names.
  const corePart = GifOS.coreParts.core;
  const meeting = GifOS.core.link({ core: corePart });
  // THE PLANE'S GAPS. The core is linked with no media part; the Node plane (below) then puts in every name it carries.
  // A media function it does not carry falls back to this: one the core only acts through (MEDIA_ACTS, above) is a
  // counted no-op; one whose answer the core reads is ABSENT: a call site that guards it (typeof __M.x === 'function')
  // takes the core's own answer, and one that does not fails loudly (a TypeError naming it), never a silent undefined.
  const mediaNeeds = (corePart.needs && corePart.needs.media) || {};
  for (const name of Object.keys(mediaNeeds)) if (mediaNeeds[name] && !MEDIA_ACTS.has(name)) delete meeting.media[name];
  // A media VARIABLE is its declared none (js/core/media/nones.json): null, false, 0, '', or an empty array, object, Map
  // or Set of this participant's own, made fresh here (never shared between participants). The core may set it later.
  // There are no placeholders: a variable with no declared none stops this participant at start, by name.
  const nones = site.nones || {};
  const R2 = realmOf(context);
  const fresh = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.$ === 'Map') return vm.runInContext('new Map()', context);
    if (v && typeof v === 'object' && !Array.isArray(v) && v.$ === 'Set') return vm.runInContext('new Set()', context);
    if (Array.isArray(v)) return new R2.Array();
    if (v && typeof v === 'object') return new R2.Object();
    return v;
  };
  for (const name of Object.keys(mediaNeeds)) {
    if (mediaNeeds[name]) continue;
    if (!Object.prototype.hasOwnProperty.call(nones, name)) throw new Error('GifOS core: the media variable "' + name + '" has no declared none (js/core/media/nones.json)');
    let held = fresh(nones[name]);
    Object.defineProperty(meeting.media, name, { get: () => held, set: (v) => { held = v; }, enumerable: true, configurable: true });
  }
  // THE NODE MEDIA PLANE, on every participant (EVERY SEAT CARRIES MEDIA, above)
  let plane = null;
  {
    // the AudioContext over Opus, on the participant's global before the meeting runs (the libraries read it at use)
    audio = hostModule(site, nm.host).port({ Opus: opusCodec(media.Opus, media.opusNative), timings: GifOS.timings,
      werift: { MediaStreamTrack: g.MediaStreamTrack, MediaStream: g.MediaStream, RtpPacket: g.RtpPacket, RtpHeader: g.RtpHeader } });
    audio.AudioContext.onerror = (e) => fail('audio', e);
    g.AudioContext = g.webkitAudioContext = audio.AudioContext;
    if (typeof media.libav === 'string') {
      if (!nm.video) throw new Error('GifOS core: opts.media.libav needs the site video port (files.json "nodeMedia".video)');
      let WorkerCtor = null;
      try { WorkerCtor = require('worker_threads').Worker; } catch (e) { WorkerCtor = null; }
      // media.libav stays a path string (the Worker that runs the encoder needs it as one: workerData is structured-
      // cloned, not a live module). require(media.libav) is an absolute path, not a builtin, so a host whose require
      // loads builtins only (see opusCodec above) cannot load it here either — media.libavModule is that same
      // caller's real require, already done, for exactly this line.
      let LibAV = media.libavModule || null;
      if (!LibAV) { try { LibAV = require(media.libav); } catch (e) { LibAV = null; } }
      if (!LibAV || (typeof LibAV.LibAV !== 'function' && typeof LibAV !== 'function')) throw new Error('GifOS core: opts.media.libav did not load');
      const videoApi = hostModule(site, nm.video);
      if (!videoApi || typeof videoApi.port !== 'function') throw new Error('GifOS core: ' + nm.video + ' did not define the video port');
      g.vp8Port = videoApi.port({
        libav: media.libav, LibAV: LibAV, Worker: WorkerCtor, timings: GifOS.timings,
        werift: { MediaStreamTrack: g.MediaStreamTrack, MediaStream: g.MediaStream, RtpPacket: g.RtpPacket, RtpHeader: g.RtpHeader, Vp8RtpPayload: g.Vp8RtpPayload, RTCPeerConnection: g.RTCPeerConnection },
      });
    } else if (log) log('warn', 'GifOS core: no video library (opts.media.libav): this seat paints no picture mix, and the sound mix ships only beside one, so it sends no row mix; another seat of its row has to');
    if (wantH264) {
      if (!nm.h264) throw new Error('GifOS core: opts.media.h264 needs the site\'s H.264 port (files.json "nodeMedia".h264)');
      const api = hostModule(site, nm.h264);
      if (!api || typeof api.port !== 'function') throw new Error('GifOS core: ' + nm.h264 + ' did not define the H.264 port');
      h264Port = api.port({ timings: GifOS.timings, werift: { MediaStreamTrack: g.MediaStreamTrack, RtpPacket: g.RtpPacket, RtpHeader: g.RtpHeader, useH264: g.useH264 } });
    }
    // THE EXPLICIT-CONTENT CHECK (NODEXV, files.json "nodeMedia".xv): the host's model runner (opts.media.xv: load a pinned
    // model, score a frame, decode an H.264 keyframe) under the site's port. No runner, or a port that will not build: the
    // seat cannot check, and the plane says so (the core then sends my picture at Max wherever a check is required).
    g.xvPort = null; g.xvHold = null;
    // the held picture (ports/xv.js hold): what the links carry in place of my picture under a blur (no runner needed)
    if (nm.xv) {
      try { g.xvHold = hostModule(site, nm.xv).hold({ timings: GifOS.timings, werift: { MediaStreamTrack: g.MediaStreamTrack, RtpPacket: g.RtpPacket, RtpHeader: g.RtpHeader } }); } catch (e) { g.xvHold = null; }
    }
    if (media.xv && nm.xv && nm.xvCatalog) {
      try {
        g.xvPort = hostModule(site, nm.xv).port({ host: media.xv, catalog: site.read(nm.xvCatalog), vp8: g.vp8Port || null, timings: GifOS.timings });
      } catch (e) { g.xvPort = null; if (log) log('warn', 'GifOS core: the explicit-content check did not start: ' + String((e && e.message) || e)); }
    }
    if (!GifOS.planeNode) throw new Error('GifOS core: ' + nm.plane + ' did not define the media plane');
    plane = GifOS.planeNode.install(meeting.media, meeting.core);
  }
  GifOS.core.meeting = meeting;
  // THE DEVICE'S NETWORK (above) and the path of each connection (lookAtPath): looked at for as long as the participant runs
  setI(() => { netLook(); lookAtPaths(pcs, Date.now(), GifOS.timings.WAKE_PROBE_MS, (e) => fail('interval', e)); }, GifOS.timings.NET_LOOK_MS);
  let ran = false;
  try { ran = meeting.run(); } catch (e) { fail('run', e); }

  // gifosAgent (see HOST SHIMS)
  const q = new URLSearchParams(location.hash.slice(1) + '&' + location.search.slice(1));
  if ((q.get('agent') === '1' || q.get('bot') === '1') && !context.gifosAgent) {
    try {
      // the core starts its own agent (one path: the same agentStart a page's bot view uses); it reads agentHost /
      // agentCore as its own names, which its export table never held (this host's old reads came back undefined)
      const a = meeting.core.act.agentStart();
      if (a && !context.gifosAgent) context.gifosAgent = a.api;
    } catch (e) { fail('agent', e); }
  }

  // close(): leave the meeting (the Leave button: farewell on every channel, the seat's LEAVE), then stop once the
  // farewell has drained (the meeting's own FAREWELL_DRAIN_MS). kill(): vanish with no goodbye, as a device that died:
  // timers, sockets and links just stop.
  let ending = false;
  function stopAll() {
    if (closed) return;
    closed = true;
    for (const h of timers.values()) { clearTimeout(h); clearInterval(h); }
    timers.clear();
    for (const s of sockets) { try { s.close(); } catch (e) {} }
    for (const pc of Array.from(pcs)) { try { pc.close(); } catch (e) {} }
    if (audio) for (const ac of Array.from(audio.AudioContext._live)) { try { ac.close(); } catch (e) {} }
    try { if (typeof opts.onClose === 'function') opts.onClose(context); } catch (e) {}
  }
  function end(polite) {
    if (closed || (ending && polite)) return Promise.resolve();
    if (!polite) { stopAll(); return Promise.resolve(); }
    ending = true;
    try { meeting.core.act.leaveMeeting(); } catch (e) { fail('leave', e); }
    try { if (context.GifOS && context.GifOS.debugLogOut) context.GifOS.debugLogOut(); } catch (e) { fail('debuglog', e); }
    const drain = (context.GifOS && context.GifOS.timings && context.GifOS.timings.FAREWELL_DRAIN_MS) || 0;
    return new Promise((res) => { const t = setTimeout(() => { stopAll(); res(); }, drain); if (t.unref) t.unref(); });
  }
  const close = () => end(true), kill = () => end(false);

  // RELOAD (GifOS.host.reload(why, detail)): what a page's location.reload() is, for a host with no page. The page unloads
  // (pagehide: the seat's goodbye keeps the reload mark, so the room holds this person for the return), the core's
  // listeners run, the farewell drains, and this participant stops. Then opts.onReload({ reason, url, ...detail }) gets the
  // rest: the same address (location.href, which the core may have moved) loads again, on the same storage and session.
  // A host with no onReload gets that from createMeeting itself (a new participant, as a browser loads the page again);
  // the agent SDK takes it to fetch the signed live core first (an update) or to end the seat (the door). The wait covers
  // the agent's next look at the state too, so a seat sent to the door reports 'left' before it stops.
  let reloading = null;
  function reloadSeat(why, detail) {
    if (closed || ending || reloading) return;
    reloading = Object.assign({}, detail && typeof detail === 'object' ? detail : {}, { reason: String(why || 'reload'), url: location.href });
    count('page:location.reload');
    try { bus.dispatchEvent(new Event('pagehide')); } catch (e) { fail('pagehide', e); }
    try { if (context.GifOS && context.GifOS.debugLogOut) context.GifOS.debugLogOut(); } catch (e) { fail('debuglog', e); }
    const T = (context.GifOS && context.GifOS.timings) || {};
    const wait = Math.max(T.FAREWELL_DRAIN_MS || 0, 3 * (T.AGENT_TICK_MS || 250));
    const t = setTimeout(() => {
      stopAll();
      try { if (typeof opts.onReload === 'function') opts.onReload(reloading); } catch (e) { fail('reload', e); }
    }, wait);
    if (t.unref) t.unref();
  }

  return {
    context, meeting, ran,
    agent: () => context.gifosAgent,
    plane: () => plane,
    // camera({ codec: 'h264' }): an encoded camera (ports/h264.js source): { track, write(au, ms), onKeyframe(fn), stats(),
    // close() }. Hand its track to the agent's video.out.open; the seat's links offer H.264 only when opts.media.h264.
    camera: (o) => {
      const codec = String((o && o.codec) || 'h264').toLowerCase();
      if (codec !== 'h264') throw new Error('GifOS core: an encoded camera is H.264 only');
      if (!h264Port) throw new Error('GifOS core: this participant was started without opts.media.h264, so its links do not offer H.264');
      return h264Port.source(o);
    },
    audioStats: () => (audio ? audio.stats() : null),
    hooks: () => context.__gifosVideo,
    standIns: () => meeting.standIns().sort((a, b) => b[1] - a[1]),
    pageUses: () => Array.from(pageCounts).sort((a, b) => b[1] - a[1]),
    hostShims: () => Array.from(hostCounts).sort((a, b) => b[1] - a[1]),
    errors: () => errors.slice(),
    errorCounts: () => ({ dropped: errorsDropped, where: Object.fromEntries(errorsBy) }),
    reloading: () => reloading,
    close, kill,
  };
}

// createMeeting(opts): one participant, and its page loads. With opts.onReload the host takes every reload itself (see
// RELOAD). Without it a reload is a browser's: the same address loads again in a new participant, on the same storage and
// session, and the handle returned here follows it (context, meeting, agent() are the current page's; reloads() counts).
function createMeeting(opts) {
  opts = opts || {};
  if (typeof opts.onReload === 'function') return participant(opts);
  const o = Object.assign({}, opts, { storage: opts.storage || {}, session: opts.session || {} });
  let cur = null, reloads = 0, gone = false;
  const boot = (url) => {
    cur = participant(Object.assign({}, o, { url, onReload: (info) => { if (gone) return; reloads++; boot(info.url); } }));
  };
  boot(o.url);
  const h = { reloads: () => reloads };
  for (const k of Object.keys(cur)) {
    if (typeof cur[k] === 'function') h[k] = (...a) => cur[k](...a);
    else Object.defineProperty(h, k, { get: () => cur[k], enumerable: true });
  }
  h.close = () => { gone = true; return cur.close(); };
  h.kill = () => { gone = true; return cur.kill(); };
  return h;
}

module.exports = { debugDisk, diskBackend, DISK_CAP, DISK_SEGMENT, DISK_BUFFER, createMeeting, makeStorage, loadSite, siteDir, pageUrl, boundIceRequestIds, lookAtPath, lookAtPaths, holdPathInRestart, browserSocket };
