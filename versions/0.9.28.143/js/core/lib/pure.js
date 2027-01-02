/*
 * js/core/lib/pure.js: the words and formats the core, its media plane and its views read the same way (GifOS.pure).
 * Each part reads it through its seam table as __G.pure.<name>; the view files outside the parts (kit, embed, audio)
 * read GifOS.pure.<name>. A function here holds no state, names no DOM, page storage, core, model or act, and reads
 * only its arguments, the language's built-ins, the other functions here and the words library (GifOS.i18n, read when
 * it is called: a host may load the words after this file). page-guards thin-page check 10 holds that (routes.pure).
 * Layer: Core.
 */
(function (root) {
  'use strict';
  const GifOS = root.GifOS = root.GifOS || {};
  function I18N() { return GifOS.i18n || null; }
  // PURE-BEGIN
    // THE TYPE OF A SHARED FILE: what its bytes are, never only what its sender says. A picture or a video is known by
    // its first bytes (so the explicit-content check runs on it however it is labelled); anything else keeps a declared
    // type only when it is a plain type/subtype token, and never one a browser would run script from.
    function fileType(bytes, declared) {
      const b = bytes && bytes.length !== undefined ? bytes : [];
      const at = (i, str) => { for (let k = 0; k < str.length; k++) if (b[i + k] !== str.charCodeAt(k)) return false; return true; };
      if (b.length >= 6 && at(0, 'GIF8') && (b[4] === 0x39 || b[4] === 0x37) && b[5] === 0x61) return 'image/gif';
      if (b.length >= 8 && b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
      if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
      if (b.length >= 12 && at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
      if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
      if (b.length >= 12 && at(4, 'ftyp')) {
        const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
        if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif)$/.test(brand)) return brand === 'avif' ? 'image/avif' : 'image/heic';
        return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
      }
      const d = String(declared || '').trim().toLowerCase();
      if (d.length > 80 || !/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(d)) return '';
      if (/^(text\/html|text\/xml|application\/xml|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|application\/ecmascript|text\/ecmascript)$/.test(d) || /\+xml$/.test(d)) return '';
      return d;
    }
    function uiLang() { return (I18N() && I18N().ui()) || 'en'; }
    function uiText(key, en) {
      if (I18N() && I18N().ui() !== 'en' && I18N().has('meet.' + key)) return I18N().t('meet.' + key);
      return en || '';
    }
    // "today at 6:30 PM", "tomorrow at 9:00 AM", "Sunday at 10:00 AM", or a
    // date past the coming week. Intl's narrow spaces read as plain spaces.
    function bcWhenWords(ms, now) {
      const d = new Date(ms), n = new Date(now);
      const plain = (x) => x.replace(/[\u202f\u00a0]/g, ' ');
      const time = plain(I18N() ? I18N().fmt.time(d, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
      const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const days = Math.round((day0(d) - day0(n)) / 86400000);
      const day = days === 0 ? 'today' : days === 1 ? 'tomorrow'
        : days > 1 && days < 7 ? (I18N() ? I18N().fmt.date(d, { weekday: 'long' }) : d.toLocaleDateString(undefined, { weekday: 'long' }))
        : plain(I18N() ? I18N().fmt.date(d, { weekday: 'short', month: 'short', day: 'numeric' }) : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
      return day + ' at ' + time;
    }
    // 12 base36 characters from crypto (about 62 bits): Math.random's output can be solved back to its state, and these ids
    // reach the room (chat, reactions) while the same generator minted the permanent device id
    const uid = (p) => p + '_' + Array.from(crypto.getRandomValues(new Uint32Array(3)), (x) => (x % 1679616).toString(36).padStart(4, '0')).join('');
    // IS THIS SEAT DARK? Not the same question as "is its camera off".
    // Sharing a screen with the camera off is the COMMON case — nobody puts
    // their face up to show a deck, and join-quiet means the camera is off by
    // default anyway. Every "is this tile dark" test in this file used to read
    // camOff alone, which would have hidden the tile, skipped it for
    // PiP/full-screen and dropped it from the composite at exactly the moment
    // it carried the thing the room came to look at.
    const seatDark = (st) => !!(st && st.camOff && !st.scr && !st.rb);         // targetPeerId -> { mute:{on,by,at}, blur:{on,by,at} }
    const blurLevel = (v) => (v === true ? 2 : Math.max(0, Math.min(2, v | 0)));
    function frozeThisBeat(wallDelta, monoDelta, peerCount) {
      // The monotonic gap decides. A frozen renderer (tab freeze, SIGSTOP)
      // stops this page while the device runs on, so both clocks gap. A
      // sleeping device stops performance.now() too: a woken phone shows a
      // wall gap and no monotonic gap. That page is alive with its audio
      // and peers, so it is not a freeze and must not reload; the wake
      // probe heals its pairs in place. A wall clock step is not a freeze.
      return monoDelta > 150000 && peerCount > 0;
    }
    // ---- tiles ---------------------------------------------------------------
    function nameInitial(name) {
      const ch = Array.from(String(name || ''))[0];
      return ch ? ch.toUpperCase() : '\u2022';
    }
    // THE ONE NAME INTAKE: a peer's own name with every control character, line break and run of space made one
    // space, cut to max ('' when nothing is left). A tab or a newline in a name forged rows of the Who file.
    function cleanName(name, max) {
      return String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f\u2028\u2029\s]+/g, ' ').trim().slice(0, max);
    }
    // A peer's reported address is kept only in an address's shape (IPv4/IPv6 characters), else ''.
    function addrShape(a) {
      const s = String(a == null ? '' : a);
      return /^[0-9a-fA-F:.\[\]]{2,47}$/.test(s) ? s : '';
    }
    // A host's per-person controls say "for all", the same words on every
    // tile, menu, sheet, chip, tooltip and People row (Nathan, 2026-10-16).
    function hostWords(field, on) {
      if (field === 'mute') return on ? uiText('unmuteForAll', 'Unmute for all') : uiText('muteForAll', 'Mute for all');
      return on ? uiText('unblurForAll', 'Unblur for all') : uiText('blurForAll', 'Blur for all');
    }
    function ctText(key, en, vars) {
      let s = uiText(key, en);
      if (vars) for (const k in vars) s = s.split('{' + k + '}').join(String(vars[k]));
      return s;
    }
    function ctLabel(it) {
      if (it.kind === 'screen') return it.mine ? ctText('ctYourScreen', 'Your screen') : ctText('ctScreenOf', '{name}’s screen', { name: it.name || '…' });
      if (it.kind === 'app') return it.name || ctText('ctApp', 'App');
      return ctText('ctAgenda', 'Agenda');
    }
    // ONE RECORD OF ONE PC'S NEGOTIATION, born with the pc and dropped with it, so no mark or timer can reach the next pc.
    // minting: the offer being made on this pc (createOffer to setLocalDescription), whichever path started it; the pc still
    // reads 'stable' meanwhile. kind says what the pc is for.
    const newNeg = (why, kind) => ({ why: why || '', kind: kind || 'pair', at: Date.now(), minting: null, offerFp: '',
      glareTimer: null, glareOffer: null, answerSetting: null, rofferYieldTimer: null, rofferYield: null, kickVideo: false,
      turnAskT: null, turnOkT: null, turnGivenT: null, turnOk: false, turnGiven: false, turnWanted: false, offeredPend: '', refused: 0 });
    const rbNoun = () => 'broadcast';
    const trLangOf = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
    const ccMB = (n) => Math.max(1, Math.round((n || 0) / 1e6));
    // Every source I can record, grouped by BUS. Direct peers + me are live
    // tiles; folds (compOf) are already consent-baked composites of many people.
    // A long recording must not live in one array until Stop. The picker
    // streams to a file the person chose; OPFS is the same idea when the
    // picker is missing or the click has already been spent. The chunk list
    // is only the last resort.
    function recDefaultQuality(isMobile) { return isMobile ? 'low' : 'std'; }
    // ---- THE "stage" APP CAPABILITY (docs/app-mesh.md "Apps that order the stage") ----
    // An app that declares capabilities.stage, running in THIS meeting, names
    // up to two people in stage order (first = on now, second = up next). Each
    // page acts only for its own person, the way the Stage button does: it
    // steps itself up when listed and down when no longer listed, but only if
    // the app put it there (a presenter who was already up stays up), and only
    // after its person said OK (the starter of the app answered the Abilities
    // sheet; everyone else answers one line here). In an admin room the person
    // also needs a stage grant: an admin's page hands the listed people the
    // STAGE-ONLY grant (mod field 'stg', stageGrantLive), renews it while they
    // stay listed, and takes back only the grants it gave; an unrenewed grant
    // lapses on every page. The cap (SCALE.C) and every receiver's stageIds()
    // filter still decide who is on. The camera is never touched; a person put
    // on as "now" while muted is asked to unmute, never unmuted.
    function appStagePlan(c) {
      const want = (Array.isArray(c.want) ? c.want : [])
        .filter((id, i, a) => typeof id === 'string' && id && a.indexOf(id) === i && c.inRoom(id)).slice(0, 2);
      const out = { want, self: null, grant: [], revoke: [], full: false, rank: want.indexOf(c.me) };
      const mineOn = c.onStage.includes(c.me);
      if (c.optOut) { if (c.appStaged && mineOn) out.self = 'down'; }
      else if (out.rank >= 0) {
        if (!mineOn && !c.declined) {
          if (!c.canStage(c.me)) out.self = 'wait';
          else if (c.onStage.length >= c.cap) out.full = true;
          // "Next" steps up after "now", so the strip reads now, then next.
          else if (out.rank === 1 && !c.onStage.includes(want[0]) && c.canStage(want[0]) && c.waitedMs < c.nextWait) out.self = 'wait';
          else out.self = 'up';
        }
      } else if (c.appStaged && mineOn) out.self = 'down';
      if (c.adminRoom && c.admin) {
        for (const id of want) if (id !== c.me && !c.canStage(id) && !c.granted.includes(id)) out.grant.push(id);
        for (const id of c.granted) if (!want.includes(id)) out.revoke.push(id);
        // A grant lapses unless renewed: this page renews the ones it gave while they stay listed.
        out.renew = c.granted.filter((id) => want.includes(id) && c.renewDue);
      }
      return out;
    }
    // Header chrome is one capability, a small set: capabilities.header is "auto-hide" or "larger", or absent for the
    // ordinary always-shown bar. Not a user setting and not per device; the two do not combine. Meet declares auto-hide,
    // and the meeting page is that app, so a page that opens a meeting wears the same choice (systemHeader).
    function headerChoice(manifest) {
      const h = manifest && manifest.capabilities && manifest.capabilities.header;
      return h === 'auto-hide' || h === 'larger' ? h : '';
    }
    function systemHeader(kind) { return kind === 'meet' ? 'auto-hide' : ''; }
    // IS THE PLACE OF A MEMBER WHO IS NOT HERE STILL THEIRS? A closed tab and a reload say the same thing (L3.11): the mesh holds
    // the cell for the return and lets the goodbye land when none came, so the row reads 'reload' and then 'bye'. Leave, a
    // vote-off and a refusal let the place go at once. A silence has no such word (some pages call it gone after 19 s, others say
    // nothing, and a row's 'silent' can come before the lease is out): the place is remembered for the lease (leaseMs: SEAT_MEM_MS).
    // row: the member's row or undefined; seated: this page holds a seat; awayMs: since the member was last there, on this
    // page's AWAKE clock. The caller keeps a "no": a goodbye's row does not stay.
    function placeHeld(row, seated, awayMs, leaseMs) {
      if (row && row.state === 'gone') {
        if (row.why === 'reload') return true;
        if (row.why === 'kick' || row.why === 'refused') return false;
        if (row.why === 'bye') return !!(row.said && seated);   // said by this page this instant: the Seat's next tick says which goodbye it is
      }
      return awayMs <= leaseMs;
    }
    // MAY A FRIEND KEEP THIS APP GOING, UNLESS ITS SHARER SAYS NO? Yes for a game with seats that holds nothing private, read from
    // what the app itself declares and never from its name: it declares seats (room.seats) and its data, every collection of it is
    // shared (read-only or read-write), and it answers no other app (provides). An app that does not say is a no.
    function friendMayKeep(manifest) {
      const m = manifest || {}, seats = m.room && m.room.seats, data = m.data;
      if (!(typeof seats === 'number' ? seats > 0 : Array.isArray(seats) && seats.length)) return false;   // app-room.js spec
      if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
      const cols = Object.keys(data).map((k) => data[k] && data[k].visibility);
      if (!cols.length || !cols.every((v) => v === 'read-only' || v === 'read-write')) return false;
      return !(m.provides && Object.keys(m.provides).length);
    }
    // Slots with one source whose copy is watched for flow (packets arriving), with no standby and no wake: a head's pipe mix
    // (SUB.4.1.3) and the product of the row below me (L2.7.2.1).
    const flowWatched = (rk) => rk.indexOf('sdxu:') === 0 || rk === 'subraw' || rk.indexOf('sub:') === 0;
  // PURE-END
  GifOS.pure = Object.freeze({ placeHeld, friendMayKeep, fileType, uiLang, uiText, bcWhenWords, uid, seatDark, blurLevel, frozeThisBeat, nameInitial, cleanName, addrShape, hostWords, ctText, ctLabel, newNeg, rbNoun, trLangOf, ccMB, recDefaultQuality, flowWatched, appStagePlan, headerChoice, systemHeader });
})(typeof window !== 'undefined' ? window : globalThis);
