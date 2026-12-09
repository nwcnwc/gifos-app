/*
// Layer: Core.
 * gifos-sub.js — the rules of GifOS subscriptions, one copy for every side.
 *
 * Plans (through PayPal; the catalog, TIERS below, is the ONE table of names and prices):
 *   room20     $2/mo  admin rooms of up to 20 people
 *   unlimited  $5/mo  admin rooms with no people limit
 *   streamer   $10/mo unlimited admin rooms and a storage budget for
 *                   recordings and transcripts. Sold and managed ONLY in
 *                   the Broadcast app (Nathan 2026-11-13); the Meet app
 *                   never sells it or shows its files, but honors it with
 *                   everything Unlimited gives (APP_TIERS below).
 *   family $19.90/mo or $199/yr, smallBusiness $34.90/mo or $349/yr,
 *   business $2,999/yr, largeBusiness $24,999/yr, enterprise $199,000/yr
 *                   billed as 12 monthly payments of $16,583.33: Unlimited's
 *                   meeting rights in up to 5 / 10 / 100 / 1,000 / 10,000
 *                   meetings at once (Nathan 2026-11-22); more than 10,000:
 *                   negotiated (NEGOTIATED). Add-on (stacks): the hosted bot
 *                   (ADDONS, coming soon).
 * Every license, meeting ticket and pass carries its LINE ITEMS (grants:
 * room line, past a full door, open-room capture, TURN video links, storage,
 * how many meetings at once), signed by the payment service, and its own end.
 * Every check reads those line items, never the name of a plan or pass; a
 * product is only a preset of them (TIERS[..].grants, PASS_PRESETS);
 * without one, everyone has the DEFAULTS (free is no plan at all), read where it is sold. Passes have a window that may never
 * end; what is sold or minted (PASS_PRESETS):
 * the $1 four-hour pass (the Unlimited plan's meeting rights for four hours,
 * without capturing an open room) and the staff pass (no end; the only
 * credential that captures an open room, minted for our own bots).
 * Free: open rooms without limit, voice (never video) across networks that
 * block direct connections, and admin rooms of up to 5 people (Nathan,
 * 2026-11-11). The free plan has a license too, signed without PayPal and
 * bound to the person's own key (subscription id "F-" + a hash of that key),
 * so a free admin room carries its plan exactly as a paid one does. A free
 * license is NOT a subscription: it never lets its holder past a room's line.
 *
 * A subscription is shown with a LICENSE: a small JSON text the payment
 * service signs with its key (published at /gifos-pay.key). It names the
 * plan, the subscriber's own public key and when it runs out. A license is
 * only good together with a fresh signature from that key, so a copied
 * license is useless to anyone else.
 *
 * The people limit belongs to the room's admin's plan. A room whose admin
 * holds the $5 or $10 plan has no limit. In a room whose admin holds the $2
 * plan, someone WITHOUT a subscription who tries to enter when the room
 * already holds 20 people is turned away with a plain message. An admin room
 * on the free plan, or whose plan cannot be shown for any reason (none shown,
 * forged, run out, the host left, the subscription moved to another meeting),
 * has the free line of 5. Anyone holding any PAID plan is always let in, even
 * past the line. The line applies only at entry: nobody inside is removed.
 * WHO DECIDES: the meeting service, alone. It keeps one list of permissions
 * per hosted meeting (the room ACL below) and refuses a joiner on the joining
 * connection itself. No page holds a people line, a count or a refusal: a page
 * shows the service the right it holds and shows the answer it gets back.
 *
 * How many meetings at once (the `meetings` line item; 1 unless a plan says
 * more): joining a meeting gets a short meeting ticket from the payment
 * service, renewed every couple of minutes while that meeting is among the
 * key's `meetings` newest; joining one more drops the oldest joined.
 *
 * How the room's plan is known: the admin puts their meeting ticket in the
 * room's signed admin orders, with a signature from their subscription key
 * over the room's name. Everyone at the door checks it (roomTierOf); a
 * missing, forged, run-out, other-room or borrowed ticket reads as no plan:
 * the free line of 5. A person at the door who has a plan shows their own ticket
 * for this meeting, signing the door's fresh challenge (doorProofOk).
 *
 * Everything here is pure, with the clock and the signature check passed in
 * (and the pass's length read from the timings table, GifOS.timings),
 * so a page, the payment service and the meeting servers apply the same
 * rules.
 */
(function (root) {
  'use strict';
  const GifOS = (root.GifOS = root.GifOS || {});

  const SELLER = 'gifos.app';
  const LICENSE_KIND = 'gifos-sub-license';
  const PROOF_TAG = 'gifos-sub-proof';
  const ASK_TAG = 'gifos-sub-ask';
  const KEY_RE = /^[A-Za-z0-9+/]{43}=$/;          // an Ed25519 public key, 32 bytes base64
  // A paid subscription's id: PayPal's own (I-…), or the payment service's
  // id for one bought in the GifOS Meet app: G-… (Google Play, a hash of the
  // purchase token: storeSubId) or A-… (App Store, the original transaction
  // id). One license, ticket and one-meeting rule for all three.
  const SUB_ID_RE = /^(?:I-[A-Za-z0-9]{4,40}|G-[0-9a-f]{24}|A-[0-9]{6,24})$/;
  const NONCE_RE = /^[A-Za-z0-9+/=_.:-]{8,128}$/;
  const PEOPLE_LIMIT = 20;                         // the room20 plan's room size
  const FREE_LIMIT = 5;                            // the free plan's admin room size
  const ASK_WINDOW_S = 300;                        // a signed request is good this long

  // What each PAID plan grants. storage is filled from the license (the
  // payment service's settings), never assumed here. vouches: the TURN video
  // links one subscriber present vouches for per slot (turn/worker paid.js;
  // Nathan 2026-11-11: 3 / 6 / 20).
  // The catalog (sales and display). Each row's `grants` is its PRESET: the line items the payment service signs into
  // a license, ticket or pass when it is sold (LINE ITEMS below). Nothing that decides reads a row: verifiers read the
  // signed line items only.
  // agentHost is written only when granted (a set that does not name it reads as 0).
  // overflow is written only when 'keep' (a set that does not name it reads as 'ask').
  const g = (roomLimit, admitAtFullDoor, captureOpenRoom, turnVideoLinks, storage, meetings, agentHost, overflow) => Object.freeze(Object.assign({ roomLimit, admitAtFullDoor, captureOpenRoom, turnVideoLinks, storage, meetings: meetings || 1 }, agentHost ? { agentHost } : {}, overflow === 'keep' ? { overflow } : {}));
  // Money for display, from whole cents: 1990 -> "$19.90", 19900 -> "$199", 299900 -> "$2,999".
  const usd = (c) => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  // THE BILLING PERIODS: monthly, yearly, and monthly12 (an annual subscription billed as 12 monthly payments, so no
  // payment passes PayPal's per-payment cap). days: the length one payment covers (the upgrade credit's period).
  // annual: an annual commitment (a yearly plan moves only to another annual one).
  const PERIODS = Object.freeze({ monthly: Object.freeze({ days: 30, annual: false }), yearly: Object.freeze({ days: 365, annual: true }), monthly12: Object.freeze({ days: 30, annual: true }) });
  // THE CATALOG: the ONE table of plans (Nathan 2026-11-22: a year costs 10 months; Room 20 is the cheap way in).
  // cents: what one payment costs, per billing period sold (the first period named is the one GIFOS_SUBSCRIPTIONS must
  // have); the display prices below are made from it, so a price changes here and nowhere else (and at PayPal, by
  // making a plan of the same price). window: listed in the Subscribe window (Settings); /subscription lists every row.
  // meetings: how many meetings at once (display; the preset's `meetings` line item decides).
  // Every paid plan (and so every pass preset made from one) carries clearStageInAdminRoom (Nathan 2026-11-25: "build
  // and turn on now"): a hosted room its holder HOSTS may let viewers tap its Stage clear without a room password.
  // Every paid plan (and so every pass preset made from one) carries explicitBlockOff too (Nathan 2026-12-04: "only a
  // holder of a paid plan can turn it off"): its holder may turn off their own check of the video they receive, and as
  // the host of a private meeting with a room password not listed on GifOS.tv, the room's check of what people send.
  function tier(id, name, cents, window, plain) {
    const grants = Object.freeze(Object.assign({}, plain, { clearStageInAdminRoom: true, explicitBlockOff: true }));
    const periods = Object.keys(cents);
    const r = { id, name, cents: Object.freeze(Object.assign({}, cents)), periods: Object.freeze(periods), window, meetings: grants.meetings,
      price: cents.monthly ? usd(cents.monthly) : cents.monthly12 ? usd(cents.monthly12) : null,
      priceYear: cents.yearly ? usd(cents.yearly) : cents.monthly12 ? usd(Math.round(cents.monthly12 * 12 / 100) * 100) : null,
      adminRooms: true, roomLimit: grants.roomLimit, turnVideo: grants.turnVideoLinks > 0, storage: grants.storage, vouches: grants.turnVideoLinks, paid: true, grants };
    return Object.freeze(r);
  }
  // The meeting-count plans: Unlimited's meeting rights ("unlimited hosting") in N meetings at once. Vouches stay
  // Unlimited's 6: the vouch is per meeting, so N meetings already vouch N times over. overflow: Family business asks
  // (personal and family scale); the organization plans keep (nobody pulls the plan from a colleague's meeting).
  // No plan takes charge of an open room (captureOpenRoom false everywhere; Nathan 2026-11-26: "not in any user plans
  // yet"): only the staff preset, minted for our own welcome bots, carries it.
  const many = (n, overflow) => g(null, true, false, 6, false, n, 0, overflow);
  const TIERS = {
    room20: tier('room20', 'Private meetings, up to 20 people', { monthly: 200, yearly: 2000 }, true, g(PEOPLE_LIMIT, true, false, 3, false, 1)),
    unlimited: tier('unlimited', 'Private meetings, unlimited people', { monthly: 500, yearly: 5000 }, true, g(null, true, false, 6, false, 1)),
    streamer: tier('streamer', 'Streamer: unlimited private meetings and storage', { monthly: 1000, yearly: 10000 }, true, g(null, true, false, 20, true, 1)),
    family: tier('family', 'Family business: up to 5 meetings at once', { monthly: 1990, yearly: 19900 }, true, many(5)),
    smallBusiness: tier('smallBusiness', 'Small business: up to 10 meetings at once', { monthly: 3490, yearly: 34900 }, false, many(10, 'keep')),
    business: tier('business', 'Business: up to 100 meetings at once', { yearly: 299900 }, false, many(100, 'keep')),
    largeBusiness: tier('largeBusiness', 'Large business: up to 1,000 meetings at once', { yearly: 2499900 }, false, many(1000, 'keep')),
    enterprise: tier('enterprise', 'Enterprise: up to 10,000 meetings at once', { monthly12: 1658333 }, false, many(10000, 'keep')),
  };
  const TIER_IDS = Object.keys(TIERS);              // every plan, every one a PayPal subscription
  // More than the largest plan: no row, no preset; a contract.
  const NEGOTIATED = Object.freeze({ id: 'negotiated', name: 'Negotiated: more than 10,000 meetings at once', meetingsOver: 10000, contact: 'support@gifos.app' });
  // ADD-ONS stack with any plan (their line items add). soon: shown, not sold yet. The hosted bot: one hosted bot
  // session (agentHost 1; the 0.9.29 hosted bot work).
  // An add-on is its own subscription (its own id, key and license) whose PRESET is the defaults plus its own line items:
  // it gives a room nothing beyond the defaults, so it is never the plan a room or a door reads (meet-subs picks the plan
  // in use by line items), and heldRights adds its words to whatever else is held. grants: the words it adds (display).
  const ADDONS = Object.freeze({ hostedBot: Object.freeze({ id: 'hostedBot', name: 'Hosted bot', cents: Object.freeze({ monthly: 300 }), price: usd(300), soon: true, grants: Object.freeze({ agentHost: 1 }), preset: g(FREE_LIMIT, false, false, 0, false, 1, 1) }) });
  // Which surface sells which plan (Nathan 2026-11-13, 2026-11-25): Meet sells every plan but Streamer (Meet has no
  // My library to manage its storage in); the Broadcast app (the /cast skin of the meeting page) and the general plans
  // page (/subscription, the same PayPal web rail) sell every plan, Streamer and its storage included. The native
  // store apps have no Streamer product (gifos-store-skus.js). Every plan is HONORED everywhere: this is only what
  // each surface offers. An unknown surface reads as Meet. tiersListed: the part the Subscribe window lists.
  const APP_TIERS = Object.freeze({ meet: Object.freeze(TIER_IDS.filter((t) => !TIERS[t].storage)), broadcast: Object.freeze(TIER_IDS.slice()), subscription: Object.freeze(TIER_IDS.slice()) });
  const tiersSoldIn = (app) => APP_TIERS[Object.prototype.hasOwnProperty.call(APP_TIERS, app) ? app : 'meet'];
  // WHAT A LINE ITEM GIVES IN EACH APP (Nathan 2026-11-25): /subscription shows, per app, the permissions a plan's
  // signed line items grant. ONE table: each row is a line item word, which values it labels (is), the apps it applies
  // to, and its label (i18n subscription.grant.<label>; {n} is the value). is: 'none' (null), 'n' (a whole number),
  // 'one' (1), 'many' (> 1), 'zero' (0), 'some' (> 0), 'on' (true). A word with no row (overflow) shows nothing. Names
  // never decide: the rows read the line items only. A new app = a GRANT_APPS entry and its id on the rows that apply.
  const GRANT_APPS = Object.freeze([Object.freeze({ id: 'meet', href: '/meet' }), Object.freeze({ id: 'broadcast', href: '/cast' })]);
  const BOTH = ['meet', 'broadcast'];
  const GRANT_LABELS = Object.freeze([
    ['roomLimit', 'none', 'peopleAny', BOTH], ['roomLimit', 'n', 'peopleUpTo', BOTH],
    ['turnVideoLinks', 'some', 'video', BOTH], ['turnVideoLinks', 'zero', 'voice', BOTH],
    ['admitAtFullDoor', 'on', 'fullDoor', BOTH],   // captureOpenRoom has no row: staff only, never offered (2026-11-26)
    ['meetings', 'one', 'one', BOTH], ['meetings', 'many', 'many', BOTH],
    ['agentHost', 'some', 'bot', BOTH],
    ['clearWithoutPassword', 'on', 'clear', BOTH], ['clearStageInAdminRoom', 'on', 'clearStage', BOTH],
    ['explicitBlockOff', 'on', 'explicitOff', BOTH],
    ['storage', 'on', 'library', ['broadcast'], '/library'],
  ].map(([word, is, label, apps, href]) => Object.freeze(Object.assign({ word, is, label, apps: Object.freeze(apps.slice()) }, href ? { href } : {}))));
  const LABEL_IS = { none: (v) => v === null, n: (v) => Number.isInteger(v), one: (v) => v === 1, many: (v) => Number.isInteger(v) && v > 1, zero: (v) => v === 0, some: (v) => Number.isInteger(v) && v > 0, on: (v) => v === true };
  // grantLabels(grants, app) -> [{label, n, href?}]: the rows that label this set's words in that app, in table order.
  // Only the words the set names are labelled (an add-on names one word; the Free card passes DEFAULTS).
  function grantLabels(grants, app) {
    if (!grants || typeof grants !== 'object') return [];
    return GRANT_LABELS.filter((r) => r.apps.indexOf(app) >= 0 && Object.prototype.hasOwnProperty.call(grants, r.word) && LABEL_IS[r.is](grants[r.word]))
      .map((r) => Object.assign({ word: r.word, label: r.label, n: grants[r.word] }, r.href ? { href: r.href } : {}));
  }
  const tiersListed = (app) => tiersSoldIn(app).filter((t) => TIERS[t].window);
  // covers(h, a): line items h give at least everything line items a give (no people line beats any line).
  const big = (v) => (v === null ? Infinity : v);
  function covers(h, a) {
    if (!a) return true;
    if (!h) return false;
    return big(h.roomLimit) >= big(a.roomLimit) && h.turnVideoLinks >= a.turnVideoLinks && (h.meetings || 1) >= (a.meetings || 1)
      && (h.admitAtFullDoor || !a.admitAtFullDoor) && (h.captureOpenRoom || !a.captureOpenRoom) && (h.storage || !a.storage)
      && (h.clearWithoutPassword === true || a.clearWithoutPassword !== true)
      && (h.clearWithoutPassword === true || h.clearStageInAdminRoom === true || a.clearStageInAdminRoom !== true)
      && (h.explicitBlockOff === true || a.explicitBlockOff !== true);
  }
  // UPGRADES (Nathan 2026-11-22). upgradeOk({tier, period}, {tier, period}): the move is an upgrade: the new plan gives
  // at least everything the old one gives, it is not the same plan and period, and an annual plan (yearly, or
  // Enterprise's monthly12) moves only to an annual one; a monthly plan moves to monthly or annual.
  function upgradeOk(from, to) {
    const f = from && TIERS[from.tier], t = to && TIERS[to.tier];
    if (!f || !t || !PERIODS[from.period] || !PERIODS[to.period] || f.periods.indexOf(from.period) < 0 || t.periods.indexOf(to.period) < 0) return false;
    if (from.tier === to.tier && from.period === to.period) return false;
    if (PERIODS[from.period].annual && !PERIODS[to.period].annual) return false;
    return covers(t.grants, f.grants);
  }
  // upgradeCharge(from, to, paidThroughS, nowS) -> {credit, first, full} in cents: the credit is the old plan's last
  // payment times the unused share of the period it paid for (paidThroughS: its next billing time); the FIRST charge
  // of the new plan is its price minus the credit, never below $1.00; every later charge is the full price.
  function upgradeCharge(from, to, paidThroughS, nowS) {
    const f = TIERS[from.tier], t = TIERS[to.tier];
    const len = PERIODS[from.period].days * 86400;
    const left = Math.max(0, Math.min(len, (Number(paidThroughS) || 0) - nowS));
    const credit = Math.floor(f.cents[from.period] * left / len);
    const full = t.cents[to.period];
    return { credit, full, first: Math.max(100, full - credit) };
  }
  // FREE is no plan at all (Nathan 2026-11-20: "free plan should be whatever the defaults are in the ABSENCE of a signed
  // ticket"): the DEFAULTS below, with no license, no record and nothing to cancel. This row only names it in the plan
  // list (display).
  const FREE_PLAN = Object.freeze({ id: 'free', name: 'Free: private meetings, up to 5 people', price: '$0', priceYear: '$0', meetings: 1, adminRooms: true, roomLimit: FREE_LIMIT, turnVideo: false, storage: false, vouches: 0, paid: false });
  const PLANS = TIERS;   // every plan a license or ticket may name (display/sales label)
  const PLAN_IDS = Object.keys(PLANS);
  // A product a credential may be: a plan, or an add-on (its own subscription). presetOf(id): the line items the payment
  // service signs into its license and tickets when it is sold (sales only; nothing that decides reads it).
  const own = (o, t) => typeof t === 'string' && Object.prototype.hasOwnProperty.call(o, t);
  const PRODUCT_IDS = Object.freeze(PLAN_IDS.concat(Object.keys(ADDONS)));
  function presetOf(t) { return own(TIERS, t) ? TIERS[t].grants : own(ADDONS, t) ? ADDONS[t].preset : null; }
  const isPlan = (t) => own(PLANS, t) || own(ADDONS, t);
  const isPaid = (t) => typeof t === 'string' && Object.prototype.hasOwnProperty.call(TIERS, t);
  // A license or ticket names its subscription: a PayPal id, or the store's (G-, A-).
  const idFits = (subId) => typeof subId === 'string' && SUB_ID_RE.test(subId);

  // ---- LINE ITEMS: what a right grants (Nathan 2026-11-20) --------------------------
  // "Subs work like signed menus of capabilities." A license, a meeting ticket and a pass each carry `grants`, signed
  // by the payment service, plus their own end; that is the whole contract. Every decision (the door, the room's line,
  // open-room capture, the TURN video vouch, storage, the rights a page shows) reads these line items and nothing
  // else. A product ($2, $5, $10, the $1 pass, the staff pass) is only a PRESET of them: TIERS[..].grants and
  // PASS_PRESETS, read by the payment service when it signs and by the sales/display UI.
  //   roomLimit        the people line of the holder's admin room: 1..ROOM_LIMIT_MAX, or null (no line)
  //   admitAtFullDoor  let past any admin room's line at the door
  //   captureOpenRoom  may take an open room as its admin
  //   turnVideoLinks   TURN video links one holder vouches for per slot (0: voice only across TURN)
  //   storage          a storage budget (its size rides the license: storage settings)
  //   meetings         how many meetings at once: 1..MEETINGS_MAX (the payment service keeps the key's N newest meetings)
  //   agentHost        hosted bot sessions at once: 0..1000 (the hosted bot add-on; nothing grants or reads it yet)
  //   overflow         'ask' | 'keep': a new meeting past the count asks which meeting gives up its place ('ask'), or
  //                    runs on the free defaults and nothing moves ('keep', enforced by the payment service)
  //   clearWithoutPassword  in the holder's hosted room with NO room password, each viewer may tap to unblur (their
  //                    own choice; video stays blurred until then). Optional, false when absent, written only when
  //                    true. No plan or pass preset grants it (Nathan 2026-11-24): staff mint it by hand.
  //   clearStageInAdminRoom  the STAGE only, and only in a hosted (admin) room its holder HOSTS: with no room password,
  //                    each viewer may tap the Stage clear (rows, the stadium and everyone off the Stage stay blurred).
  //                    Every paid plan and pass carries it (Nathan 2026-11-25). It enters the room's ACL only when the
  //                    room's host shows it (ACL_SCOPE 'host'): a guest's right never clears someone else's Stage.
  //                    Read under its first name clearStageWithoutPassword too (LEGACY_WORDS: issued credentials).
  //   explicitBlockOff  its holder may turn OFF the explicit-content check (GifOS.explicit): their own check of the video
  //                    they receive (Settings, any room), and, as a host, the room's check of what people send, only in
  //                    a private meeting with a room password not listed on GifOS.tv, and only while this credential
  //                    proves it in the room (xblkOffRight). Without it both stay on. Every paid plan and pass carries it
  //                    (Nathan 2026-12-04). Optional, false when absent, written only when true; holder-scoped (never the room's).
  //   careRole         CARE: the holder's role in a care organization: caregiver | dispatcher | admin | visitor. Signed by the
  //                    organization's own license key (the key its care site trusts), one pass per device, so a lost device
  //                    is stopped by revoking that pass alone. Every care decision reads it (careMay below), never a plan.
  //                    caregiver, dispatcher and admin name a staff member: staffId and staffName are required with them.
  //   staffId          CARE: the organization's own id for the staff member (letters, digits, . _ -; up to 40)
  //   staffName        CARE: the staff member's name as rooms show it once verified (1 to 60 characters)
  //   idleLockMin      CARE: minutes without a touch before the device locks (1..60; care default CARE_IDLE_MIN)
  //                    The four CARE words are optional, absent unless minted, holder-scoped, and only a care
  //                    organization's license key mints them; without them nothing about the product changes.
  //   standingCamera   CARE (24/7 monitoring room): the holder's device keeps its camera on in a hosted room it hosts, day
  //                    and night, without a tap at each join or reload: the monitored person's STANDING CONSENT, recorded
  //                    by the organization, made a signed item so no page turns a camera on by itself without it. Every
  //                    look-in is announced on that device (a notice and a tone). Optional, false when absent, written
  //                    only when true; host-scoped. Minted by hand (careMonitor), never sold.
  //   monitorRecord    CARE: the organization allows recording in a standing-camera room its holder hosts. Without it no
  //                    honest page records while that host's standing camera is in the room. Optional, false when absent.
  // CARE DEVICE WORDS (CAREFEAT, Nathan 2026-12-07 "yes to all", every choice a line item so it changes after feedback):
  //   explicitOffStanding  the issuer's standing instruction that this holder's explicit check starts OFF wherever
  //                    explicitBlockOff lets its holder turn it off: the device's own incoming check (unless its person
  //                    stored a choice) and, as the host of a hosted room with a password whose field nobody set, the
  //                    room's check (signed exactly as the Host switch does). Invalid without explicitBlockOff in the
  //                    same set: explicitBlockOff is a permission every paid plan carries, this word is the instruction.
  //   stillMin         minutes of no movement before a camera this holder hosts raises "still" (0..1440; 0 = never;
  //                    absent: the timings default CAM_STILL_MS).
  //   shiftAudioDays   continuous (shift) audio kept on a room camera this holder is, in days (0..30; absent: none).
  //                    Body-worn and van seats keep their own setting (3 days); a resident's room records no continuous
  //                    audio unless the organization signs this.
  //   alarmAck         who may acknowledge an alarm of a camera this holder hosts: 'any' proven seat (absent) | 'care'
  //                    (a verified care staff seat only).
  //   alarmRingDark    a camera this holder hosts rings for a picture too dark to watch (absent: never; shown only).
  //   ringTier         CARE: which Doorbell tier this staff device answers (1 first, 2 escalation; absent: 1).
  //   pauseMin         the pause lengths, in minutes, the person at a camera this holder is may pick (1 to 4 picks,
  //                    each 1..1440, ascending; absent: 30 and 240, "Pause camera 30 min" and "Going out: 4 h").
  //   All seven are optional, absent unless minted, holder-scoped (never the room's), written only when they say more
  //   than the absent value.
  // Every word but the optional ones must be present: `meetings` missing reads as 1, `agentHost` missing as 0, `overflow`
  // missing as 'ask' (Nathan 2026-11-22). ISSUED CREDENTIALS NEVER BREAK (Nathan: "we cannot break people's credentials"): the flag every right
  // signed before 0.9.28.x carries, `oneMeeting`, is read forever as what it meant: true = meetings 1, false = no limit
  // on meetings (MEETINGS_MAX); a set naming both is unreadable. Any other unknown word, a missing required one or a bad
  // value makes the set unreadable (refused), so a checker never guesses.
  //
  // THE DEFAULTS (Nathan 2026-11-20): what everyone has WITHOUT a valid signed right, and what every verifier (door,
  // relay, TURN Worker, page) applies when none is shown, or when one is forged, unsigned, run out or for elsewhere:
  // admin and open rooms, a people line of FREE_LIMIT, voice across TURN but no TURN video, no storage, no capture,
  // nothing past a line. A signed right can only ADD to them or RAISE them (effective): a smaller signed line never
  // lowers the default one. Nothing a client writes changes them.
  const ROOM_LIMIT_MAX = 25;   // a signed room line is 1..25 people, or null: no line (Nathan 2026-11-20)
  const MEETINGS_MAX = 1000000;   // a signed meeting count is 1..1,000,000
  const AGENT_HOST_MAX = 1000;
  const GRANT_WORDS = Object.freeze(['roomLimit', 'admitAtFullDoor', 'captureOpenRoom', 'turnVideoLinks', 'storage', 'meetings', 'agentHost', 'overflow', 'clearWithoutPassword', 'clearStageInAdminRoom', 'explicitBlockOff',
    'careRole', 'staffId', 'staffName', 'idleLockMin', 'standingCamera', 'monitorRecord', 'orgMember',
    'explicitOffStanding', 'stillMin', 'shiftAudioDays', 'alarmAck', 'alarmRingDark', 'ringTier', 'pauseMin']);
  const OPTIONAL_WORDS = Object.freeze({ meetings: 1, agentHost: 0, overflow: 'ask', clearWithoutPassword: false, clearStageInAdminRoom: false, explicitBlockOff: false,
    careRole: null, staffId: null, staffName: null, idleLockMin: null, standingCamera: false, monitorRecord: false, orgMember: false,
    explicitOffStanding: false, stillMin: null, shiftAudioDays: null, alarmAck: null, alarmRingDark: false, ringTier: null, pauseMin: null });
  // THE CARE DEVICE WORDS a device reads as its own behaviour (CARE DEVICE WORDS above), each with the value it reads as
  // when absent. One table: the validator, the union of held rights and the Rights face all read it.
  const STILL_MIN_MAX = 1440, SHIFT_AUDIO_DAYS_MAX = 30, ALARM_ACKS = Object.freeze(['any', 'care']);
  const PAUSE_PICKS_MAX = 4;
  const DEVICE_WORDS = Object.freeze({ explicitOffStanding: false, stillMin: null, shiftAudioDays: 0, alarmAck: 'any', alarmRingDark: false, pauseMin: Object.freeze([30, 240]) });
  const pauseOk = (a) => Array.isArray(a) && a.length >= 1 && a.length <= PAUSE_PICKS_MAX && a.every((m, i) => intS(m) && m >= 1 && m <= STILL_MIN_MAX && (i === 0 || m > a[i - 1]));
  function deviceWordsOk(x) {
    const out = {};
    if ('explicitOffStanding' in x) { if (typeof x.explicitOffStanding !== 'boolean') return null; if (x.explicitOffStanding) { if (x.explicitBlockOff !== true) return null; out.explicitOffStanding = true; } }
    if ('alarmRingDark' in x) { if (typeof x.alarmRingDark !== 'boolean') return null; if (x.alarmRingDark) out.alarmRingDark = true; }
    if ('stillMin' in x && x.stillMin !== null) { if (!(intS(x.stillMin) && x.stillMin >= 0 && x.stillMin <= STILL_MIN_MAX)) return null; out.stillMin = x.stillMin; }
    if ('shiftAudioDays' in x && x.shiftAudioDays !== null) { if (!(intS(x.shiftAudioDays) && x.shiftAudioDays >= 0 && x.shiftAudioDays <= SHIFT_AUDIO_DAYS_MAX)) return null; if (x.shiftAudioDays > 0) out.shiftAudioDays = x.shiftAudioDays; }
    if ('alarmAck' in x && x.alarmAck !== null) { if (ALARM_ACKS.indexOf(x.alarmAck) < 0) return null; if (x.alarmAck !== 'any') out.alarmAck = x.alarmAck; }
    if ('pauseMin' in x && x.pauseMin !== null) { if (!pauseOk(x.pauseMin)) return null; if (String(x.pauseMin) !== String(DEVICE_WORDS.pauseMin)) out.pauseMin = x.pauseMin.slice(); }
    return out;
  }
  // deviceOf(grants) -> the care device words of a signed set, every one filled (absent: its DEVICE_WORDS value).
  function deviceOf(g) {
    const x = g && grantsOk(g);
    const out = Object.assign({}, DEVICE_WORDS);
    if (x) for (const k of Object.keys(DEVICE_WORDS)) if (k in x) out[k] = Array.isArray(x[k]) ? Object.freeze(x[k].slice()) : x[k];
    return out;
  }
  // ---- CARE: roles as line items (careRole and its staff words above) --------------------------------------------------
  // What each role may do. A care decision reads the holder's signed careRole only: caregiver and admin record and save
  // (export) recordings, transcripts and the meeting's files; a dispatcher looks in (joins and watches) without
  // recording or saving; a visitor (a patient or family member: no signed role at all on a care site) takes part only.
  // admin also exports the device's audit log for the organization. Off a care site with no careRole held, nothing is
  // asked: careMay answers true and the product is unchanged.
  const CARE_ROLES = Object.freeze(['caregiver', 'dispatcher', 'admin', 'visitor']);
  const CARE_MAY = Object.freeze({
    caregiver: Object.freeze({ record: true, export: true, lookIn: true, auditExport: false }),
    dispatcher: Object.freeze({ record: false, export: false, lookIn: true, auditExport: false }),
    admin: Object.freeze({ record: true, export: true, lookIn: true, auditExport: true }),
    visitor: Object.freeze({ record: false, export: false, lookIn: false, auditExport: false }),
  });
  const CARE_IDLE_MIN = 5;   // a care device locks after 5 idle minutes unless its pass says otherwise (idleLockMin)
  const STAFF_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
  const staffNameOk = (v) => typeof v === 'string' && v === v.trim() && v.length >= 1 && v.length <= 60 && !/[\u0000-\u001f\u007f<>]/.test(v);
  // careWordsOk(x) -> the care words of a line-item set, clean, or null when they break a rule; {} when none is named.
  function careWordsOk(x) {
    const has = (k) => k in x && x[k] !== null && x[k] !== undefined;
    const out = {};
    if (!has('careRole')) return has('staffId') || has('staffName') || has('idleLockMin') || has('ringTier') ? null : out;
    if (CARE_ROLES.indexOf(x.careRole) < 0) return null;
    out.careRole = x.careRole;
    const staff = x.careRole !== 'visitor';
    if (staff && !(has('staffId') && has('staffName'))) return null;
    if (has('staffId')) { if (typeof x.staffId !== 'string' || !STAFF_ID_RE.test(x.staffId)) return null; out.staffId = x.staffId; }
    if (has('staffName')) { if (!staffNameOk(x.staffName)) return null; out.staffName = x.staffName; }
    if (has('idleLockMin')) { if (!(intS(x.idleLockMin) && x.idleLockMin >= 1 && x.idleLockMin <= 60)) return null; out.idleLockMin = x.idleLockMin; }
    if (has('ringTier')) { if (x.ringTier !== 1 && x.ringTier !== 2) return null; out.ringTier = x.ringTier; }
    return out;
  }
  // careOf(grants) -> {role, staffId, staffName, idleLockMin, ringTier} from a signed set's care words, or null (no careRole).
  function careOf(g) {
    const x = g && grantsOk(g);
    if (!x || !x.careRole) return null;
    return { role: x.careRole, staffId: x.staffId || null, staffName: x.staffName || null, idleLockMin: x.idleLockMin || CARE_IDLE_MIN, ringTier: x.ringTier || 1 };
  }
  // careProofMessage(text): what a care seat's pass key signs to show a far seat its staff identity on one link (text:
  // that link's own signed proof statement, so the signature names this link and nothing else).
  const careProofMessage = (text) => 'gifos-care-staff\x00' + String(text);
  // careAuditMessage(h, what): what a care pass key signs in its audit log: one entry (h: the entry's SHA-256 hex), or
  // with what === 'export' the export as a whole (h: the SHA-256 hex of the export body).
  const careAuditMessage = (h, what) => (what === 'export' ? 'gifos-care-audit-export-v1\x00' : 'gifos-care-audit-v1\x00') + String(h);
  // careMay(role, act) -> may a holder of this role do act (record | export | lookIn | auditExport)? role null: no care
  // rule applies (true). An unknown act is refused under any role.
  function careMay(role, act) {
    if (role == null) return true;
    const r = CARE_MAY[role];
    return !!(r && r[act] === true);
  }
  const OVERFLOWS = Object.freeze(['ask', 'keep']);   // word -> what it reads as when the set does not name it
  // read forever (issued credentials), never written: oneMeeting (-> meetings), clearStageWithoutPassword (the Stage item's
  // first name, minted only by hand in tests: read as clearStageInAdminRoom)
  const LEGACY_WORDS = Object.freeze(['oneMeeting', 'clearStageWithoutPassword']);
  const DEFAULTS = g(FREE_LIMIT, false, false, 0, false, 1, 0);
  // effective(grants) -> the defaults raised by a signed right's line items (null roomLimit: no line).
  function effective(x) {
    if (!x) return DEFAULTS;
    return { roomLimit: x.roomLimit === null ? null : Math.max(x.roomLimit, DEFAULTS.roomLimit), admitAtFullDoor: !!x.admitAtFullDoor, captureOpenRoom: !!x.captureOpenRoom,
      turnVideoLinks: Math.max(x.turnVideoLinks | 0, DEFAULTS.turnVideoLinks), storage: !!x.storage, meetings: Math.max(x.meetings | 0, DEFAULTS.meetings),
      agentHost: Math.max(x.agentHost | 0, 0), overflow: x.overflow === 'keep' ? 'keep' : 'ask', clearWithoutPassword: x.clearWithoutPassword === true, clearStageInAdminRoom: x.clearStageInAdminRoom === true || x.clearStageWithoutPassword === true, explicitBlockOff: x.explicitBlockOff === true,
      standingCamera: x.standingCamera === true, monitorRecord: x.monitorRecord === true };
  }
  const meetingsOk = (v) => intS(v) && v >= 1 && v <= MEETINGS_MAX;
  // grantsOk(x) -> a clean copy in today's words (meetings always written, the legacy oneMeeting turned into it;
  // agentHost written only when above 0, overflow only when 'keep'), or null.
  function grantsOk(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    const keys = Object.keys(x);
    if (keys.some((k) => GRANT_WORDS.indexOf(k) < 0 && LEGACY_WORDS.indexOf(k) < 0)) return null;
    if (GRANT_WORDS.some((k) => !(k in x) && !(k in OPTIONAL_WORDS))) return null;
    if ('oneMeeting' in x && ('meetings' in x || typeof x.oneMeeting !== 'boolean')) return null;
    if (!(x.roomLimit === null || (intS(x.roomLimit) && x.roomLimit >= 1 && x.roomLimit <= ROOM_LIMIT_MAX))) return null;
    if (!(intS(x.turnVideoLinks) && x.turnVideoLinks >= 0 && x.turnVideoLinks <= 1000)) return null;
    for (const k of ['admitAtFullDoor', 'captureOpenRoom', 'storage']) if (typeof x[k] !== 'boolean') return null;
    const meetings = 'meetings' in x ? x.meetings : 'oneMeeting' in x ? (x.oneMeeting ? 1 : MEETINGS_MAX) : OPTIONAL_WORDS.meetings;
    if (!meetingsOk(meetings)) return null;
    const agentHost = 'agentHost' in x ? x.agentHost : OPTIONAL_WORDS.agentHost;
    if (!(intS(agentHost) && agentHost >= 0 && agentHost <= AGENT_HOST_MAX)) return null;
    const overflow = 'overflow' in x ? x.overflow : OPTIONAL_WORDS.overflow;
    if (OVERFLOWS.indexOf(overflow) < 0) return null;
    for (const k of ['clearWithoutPassword', 'clearStageInAdminRoom', 'clearStageWithoutPassword', 'explicitBlockOff', 'standingCamera', 'monitorRecord', 'orgMember']) if (k in x && typeof x[k] !== 'boolean') return null;
    const out = { roomLimit: x.roomLimit, admitAtFullDoor: x.admitAtFullDoor, captureOpenRoom: x.captureOpenRoom, turnVideoLinks: x.turnVideoLinks, storage: x.storage, meetings };
    if (agentHost) out.agentHost = agentHost;   // written only when granted
    if (overflow === 'keep') out.overflow = overflow;   // written only when not the default
    if (x.clearWithoutPassword === true) out.clearWithoutPassword = true;   // written only when granted
    if (x.clearStageInAdminRoom === true || x.clearStageWithoutPassword === true) out.clearStageInAdminRoom = true;
    if (x.explicitBlockOff === true) out.explicitBlockOff = true;   // written only when granted
    if (x.standingCamera === true) out.standingCamera = true;   // written only when granted
    if (x.monitorRecord === true) out.monitorRecord = true;   // written only when granted
    // ORG IDENTITY: the holder belongs to the organization whose key signed this (a site with homeRequiresOrgIdentity opens
    // its Home Screen only to such a holder: js/org-gate.js). Grants nothing in meetings.
    if (x.orgMember === true) out.orgMember = true;   // written only when granted
    const care = careWordsOk(x);
    if (!care) return null;
    Object.assign(out, care);   // the care words, written only when minted
    const dev = deviceWordsOk(x);
    if (!dev) return null;
    Object.assign(out, dev);   // the care device words, written only when they say more than their absent value
    return out;
  }
  // parseGrantList("roomLimit=12,captureOpenRoom,turnVideoLinks=6") -> { grants } | { error }: the text form of a hand-picked
  // set of line items (pay/mint-pass.mjs --grants). A name alone is true; name=true|false for the flags; roomLimit=1..25 or
  // none (no line); turnVideoLinks=whole number; meetings=1..MEETINGS_MAX; agentHost=0..1000; overflow=ask|keep. Strict: an unknown name, a repeated one or a bad value is an error. A word not
  // named takes the no-grant value (nothing added: line 5, no flags, 0 links, one meeting): defaults fill nothing. The
  // result must also pass grantsOk, the one validator every verifier runs.
  function parseGrantList(text) {
    const r = parseWords(text);
    if (r.error) return r;
    const ok = grantsOk(Object.assign({ roomLimit: FREE_LIMIT, admitAtFullDoor: false, captureOpenRoom: false, turnVideoLinks: 0, storage: false, meetings: 1 }, r.words));
    return ok ? { grants: ok } : { error: 'the grants fail the line-item check' };
  }
  // parseWords("staffId=cg-01,staffName=Ada") -> { words } | { error }: the named words alone, each read by the text rules
  // above (no defaults filled, no whole-set check): a preset row's per-device values (pay/mint-pass.mjs --values).
  function parseWords(text) {
    if (typeof text !== 'string' || !text.trim()) return { error: 'empty grant list' };
    const g = {};
    const seen = {};
    for (const raw of text.split(',')) {
      const t = raw.trim();
      const m = /^(careRole|staffId|staffName)=(.+)$/.exec(t) || /^(pauseMin)=([0-9]+(?:\/[0-9]+)*)$/.exec(t) || /^([A-Za-z]+)(?:=([A-Za-z0-9]+))?$/.exec(t);   // a care word's value is text (a name)
      if (!m) return { error: 'bad item "' + raw.trim() + '"' };
      const k = m[1], v = m[2];
      if (GRANT_WORDS.indexOf(k) < 0) return { error: 'unknown item "' + k + '" (known: ' + GRANT_WORDS.join(', ') + ')' };
      if (seen[k]) return { error: 'item "' + k + '" given twice' };
      seen[k] = true;
      if (k === 'roomLimit') {
        if (v === 'none') g.roomLimit = null;
        else if (v !== undefined && /^[0-9]{1,2}$/.test(v) && +v >= 1 && +v <= ROOM_LIMIT_MAX) g.roomLimit = +v;
        else return { error: 'roomLimit needs 1-' + ROOM_LIMIT_MAX + ' or none' };
      } else if (k === 'turnVideoLinks') {
        if (v !== undefined && /^[0-9]{1,4}$/.test(v) && +v <= 1000) g.turnVideoLinks = +v;
        else return { error: 'turnVideoLinks needs a whole number 0-1000' };
      } else if (k === 'meetings') {
        if (v !== undefined && /^[0-9]{1,7}$/.test(v) && meetingsOk(+v)) g.meetings = +v;
        else return { error: 'meetings needs a whole number 1-' + MEETINGS_MAX };
      } else if (k === 'overflow') {
        if (v === 'ask' || v === 'keep') g.overflow = v;
        else return { error: 'overflow needs ask or keep' };
      } else if (k === 'careRole' || k === 'staffId' || k === 'staffName') {
        if (v === undefined) return { error: k + ' needs a value' };
        g[k] = v;
      } else if (k === 'idleLockMin') {
        if (v !== undefined && /^[0-9]{1,2}$/.test(v)) g.idleLockMin = +v;
        else return { error: 'idleLockMin needs whole minutes 1-60' };
      } else if (k === 'stillMin' || k === 'shiftAudioDays' || k === 'ringTier') {
        const max = k === 'stillMin' ? STILL_MIN_MAX : k === 'shiftAudioDays' ? SHIFT_AUDIO_DAYS_MAX : 2;
        if (v !== undefined && /^[0-9]{1,4}$/.test(v) && +v <= max) g[k] = +v;
        else return { error: k + ' needs a whole number up to ' + max };
      } else if (k === 'pauseMin') {
        const a = v === undefined ? null : v.split('/').map(Number);
        if (a && pauseOk(a)) g.pauseMin = a;
        else return { error: 'pauseMin needs 1-' + PAUSE_PICKS_MAX + ' ascending whole minutes up to ' + STILL_MIN_MAX + ', e.g. pauseMin=30/240' };
      } else if (k === 'alarmAck') {
        if (ALARM_ACKS.indexOf(v) >= 0) g.alarmAck = v;
        else return { error: 'alarmAck needs ' + ALARM_ACKS.join(' or ') };
      } else if (k === 'agentHost') {
        if (v !== undefined && /^[0-9]{1,4}$/.test(v) && +v <= AGENT_HOST_MAX) g.agentHost = +v;
        else return { error: 'agentHost needs a whole number 0-' + AGENT_HOST_MAX };
      } else if (v === undefined || v === 'true') g[k] = true;
      else if (v === 'false') g[k] = false;
      else return { error: k + ' is a flag: use ' + k + ', ' + k + '=true or ' + k + '=false' };
    }
    return { words: g };
  }
  // The words of a refusal at a full door and the host's upgrade offer (display only, never a decision): the free
  // line's words when the room's signed line items (grants; null: none shown) leave its people line at the default.
  // Read from line items, never the product's name: the same grants under any label (or none) get the same words.
  const fullFreeWords = (grants) => { const x = grants && grantsOk(grants); return !x || (x.roomLimit !== null && x.roomLimit <= FREE_LIMIT); };
  const grantsKey = (x) => GRANT_WORDS.map((k) => String(x[k] == null && k in OPTIONAL_WORDS ? OPTIONAL_WORDS[k] : x[k])).join('|');
  // The rights shape a page reads, from line items. label: the product's name, for display only. signed: a valid signed
  // right backs these rights (true whenever line items were given): every "is a right held" test reads it, never tier.
  // key: the payment service's record the right counts against (a subscription id, a pass key's K- record): rights
  // from different keys add their meeting counts in heldRights.
  function grantsRights(signed, label, until, key) {
    const x = effective(signed);
    return { signed: !!signed, key: signed && key || null, tier: label || null, subscribed: x.admitAtFullDoor, adminRooms: true, openRooms: true, roomLimit: x.roomLimit, turnAudio: true, turnVideo: x.turnVideoLinks > 0,
      storage: null, bypassLimit: x.admitAtFullDoor, until, vouches: x.turnVideoLinks, capture: x.captureOpenRoom, meetings: x.meetings, agentHost: x.agentHost || 0, overflow: x.overflow === 'keep' ? 'keep' : 'ask', clearNoPw: x.clearWithoutPassword === true, clearStage: x.clearStageInAdminRoom === true, xblkOff: x.explicitBlockOff === true, standingCam: x.standingCamera === true, monRec: x.monitorRecord === true, care: careOf(signed), dev: signed ? deviceOf(signed) : null, grants: signed || null };
  }
  // What everyone has with no signed right: the defaults, in the rights shape.
  const FREE = Object.freeze(grantsRights(null, null, 0));

  const TEXT = {
    full: 'This meeting is full for people without a subscription. Any GifOS subscription lets you join.',
    fullFree: 'This room is full on the free plan',
    fullFreeNote: 'Any GifOS subscription lets you join.',
    needForAdmin: 'Private meetings come with a GifOS subscription. Public majority-rules meetings stay free.',
    waiting: 'Checking whether this meeting has room for you…',
    lapsed: 'Your subscription has ended. Renew it in Settings to keep your private meetings.',
    pending: 'Finish signing up in the PayPal window. This updates as soon as PayPal confirms.',
    cancelled: 'Your subscription is cancelled. It keeps working until the end of the month you paid for.',
  };

  const intS = (v) => Number.isInteger(v);

  // ---- the license ----------------------------------------------------------
  // checkLicense(o, nowS) -> o or null. o is the PARSED license; its
  // signature is checked by the caller (verifyLicense does both).
  function checkLicense(o, nowS) {
    if (!o || typeof o !== 'object') return null;
    if (o.v !== 1 || o.kind !== LICENSE_KIND || o.payeeId !== SELLER) return null;
    if (!grantsOk(o.grants)) return null;
    if (!edKeyOk(o.buyerKey)) return null;
    if (!idFits(o.subId)) return null;
    if (!intS(o.issued) || !intS(o.exp) || o.exp <= o.issued) return null;
    if (!(nowS < o.exp)) return null;
    if (o.issued > nowS + ASK_WINDOW_S) return null;   // not from the future
    if ('recoveryKey' in o && !recoveryKeyOk(o.recoveryKey)) return null;
    return o;
  }
  // recoveryKey: an organization's public recovery key (P-256, 65 raw bytes as base64url) that a license or a pass may
  // carry, signed with it. Its holder's device then saves every recording, transcript and screenshot zip encrypted, and
  // seals each one to this key too, so the organization can open them with its private key (js/gifos-atrest.js). It is
  // not a line item: it says where files go, never what the holder may do, and it never rides a meeting ticket.
  function recoveryKeyOk(s) {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(s)) return false;
    try { const u = b64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + '='); return u.length === 65 && u[0] === 4; } catch (e) { return false; }
  }

  const b64ToBytes = (s) => {
    const bin = (typeof atob === 'function' ? atob : (x) => Buffer.from(x, 'base64').toString('binary'))(String(s));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  };
  const utf8 = (s) => new TextEncoder().encode(String(s));

  // ---- weak Ed25519 keys and signatures ---------------------------------------
  // A small-order public key (or a signature whose R is one, the all-zero signature included) lets a signature be
  // forged on engines that skip the check: an all-zero signature by the all-zero key verified on some Workers isolates
  // (2026-11-24). No honest key or signature is one, so every Ed25519 check here and in the Workers and the relay
  // refuses them before asking the engine. The list is libsodium's: the eight small-order points and their
  // non-canonical spellings, compared with the sign bit masked.
  const SMALL_ORDER = ['00'.repeat(32), '01' + '00'.repeat(31),
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
    'ec' + 'ff'.repeat(30) + '7f', 'ed' + 'ff'.repeat(30) + '7f', 'ee' + 'ff'.repeat(30) + '7f']
    .map((h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)));
  // edKeyWeak(bytes) -> true for anything that is not a usable 32-byte public key.
  function edKeyWeak(b) {
    if (!b || b.length !== 32) return true;
    return SMALL_ORDER.some((e) => { for (let i = 0; i < 31; i++) if (b[i] !== e[i]) return false; return (b[31] & 0x7f) === e[31]; });
  }
  // edSigWeak(bytes) -> true for anything that is not a usable 64-byte signature.
  function edSigWeak(s) {
    if (!s || s.length !== 64) return true;
    let any = 0; for (let i = 0; i < 64; i++) any |= s[i];
    return any === 0 || edKeyWeak(s.subarray ? s.subarray(0, 32) : Array.prototype.slice.call(s, 0, 32));
  }
  // edKeyOk(base64) -> the key if it is a canonical base64 32-byte key that is not weak, else null.
  function edKeyOk(v) {
    if (typeof v !== 'string' || !KEY_RE.test(v)) return null;
    let b; try { b = b64ToBytes(v); } catch (e) { return null; }
    if (b.length !== 32 || edKeyWeak(b)) return null;
    let bin = ''; for (const x of b) bin += String.fromCharCode(x);
    return (typeof btoa === 'function' ? btoa(bin) : Buffer.from(b).toString('base64')) === v ? v : null;
  }
  // edVerify(subtle, key, sig, msg) -> bool, never throws. key: base64 or 32 bytes; sig: base64 or 64 bytes; msg: text
  // or bytes. The one Ed25519 check the Workers and the relay use for a key they did not make.
  async function edVerify(subtle, key, sig, msg) {
    try {
      const k = typeof key === 'string' ? b64ToBytes(key) : key;
      const g = typeof sig === 'string' ? b64ToBytes(sig) : sig;
      if (edKeyWeak(k) || edSigWeak(g)) return false;
      const pub = await subtle.importKey('raw', k, { name: 'Ed25519' }, false, ['verify']);
      return !!(await subtle.verify('Ed25519', pub, g, typeof msg === 'string' ? utf8(msg) : msg));
    } catch (e) { return false; }
  }

  // verifyLicense({licenseJson, sig}, verify, nowS) -> the parsed license or
  // null. verify(sigBytes, msgBytes) -> bool checks the payment service's
  // signature with its published key (the caller holds the key).
  async function verifyLicense(lic, verify, nowS) {
    if (!lic || typeof lic.licenseJson !== 'string' || typeof lic.sig !== 'string') return null;
    if (lic.licenseJson.length > 2048) return null;
    let sigBytes; try { sigBytes = b64ToBytes(lic.sig); } catch (e) { return null; }
    if (edSigWeak(sigBytes)) return null;
    let ok = false;
    try { ok = !!(await verify(sigBytes, utf8(lic.licenseJson))); } catch (e) { ok = false; }
    if (!ok) return null;
    let o; try { o = JSON.parse(lic.licenseJson); } catch (e) { return null; }
    o = checkLicense(o, nowS);
    return o;
  }

  // rightsOf(license or null) -> what this person may do: the license's signed line items. A null, broken or run-out
  // license is no plan (open rooms only).
  function rightsOf(o, nowS) {
    const lic = o && checkLicense(o, nowS);
    if (!lic) return Object.assign({}, FREE);
    const x = grantsOk(lic.grants);
    const r = grantsRights(x, lic.tier, lic.exp, lic.subId);
    r.storage = x.storage && lic.storage && typeof lic.storage === 'object' ? {
      gb: Number(lic.storage.gb) || 0,
      lapseKeepDays: lic.storage.lapseKeepDays == null ? 30 : Number(lic.storage.lapseKeepDays),
      atCap: String(lic.storage.atCap || 'refuse-new'),
      warnAtPercent: Number(lic.storage.warnAtPercent) || 80,
    } : null;
    return r;
  }

  // storageAfterLapse(untilS, nowS, keepDays) -> 'active' | 'kept' | 'delete-due'.
  // No automatic retention while subscribed; after the plan ends the files are
  // kept keepDays (30) and are then due for deletion. Pure: it deletes nothing.
  function storageAfterLapse(untilS, nowS, keepDays) {
    if (nowS <= untilS) return 'active';
    return nowS <= untilS + (keepDays == null ? 30 : keepDays) * 86400 ? 'kept' : 'delete-due';
  }

  // ---- proving the license is yours -----------------------------------------
  // The holder signs proofMessage(context, nonce) with the private half of
  // the license's buyerKey. context names where it is shown (a room tag, a
  // service name); nonce is the checker's fresh challenge.
  function proofMessage(context, nonce) {
    return PROOF_TAG + '\x00' + String(context) + '\x00' + String(nonce);
  }
  // verifyProof(license, context, nonce, proofSig, verifyKey) -> bool.
  // verifyKey(pubB64, sigBytes, msgBytes) -> bool.
  async function verifyProof(lic, context, nonce, proofSig, verifyKey) {
    if (!lic || !edKeyOk(lic.buyerKey)) return false;
    if (typeof nonce !== 'string' || !NONCE_RE.test(nonce)) return false;
    let sig; try { sig = b64ToBytes(proofSig); } catch (e) { return false; }
    if (edSigWeak(sig)) return false;
    try { return !!(await verifyKey(lic.buyerKey, sig, utf8(proofMessage(context, nonce)))); } catch (e) { return false; }
  }

  // A request to the payment service about one subscription (read the
  // license, cancel) is signed by the subscriber's key: askMessage is what
  // is signed; askFresh says whether its time is inside the window.
  function askMessage(action, subId, at) {
    return ASK_TAG + '\x00' + String(action) + '\x00' + String(subId) + '\x00' + String(at);
  }
  const askFresh = (at, nowS) => intS(at) && Math.abs(nowS - at) <= ASK_WINDOW_S;
  // THE DEVICE'S OWN KEY ON A JOIN (CARETICKET2, 2026-12-09): a join may carry dev (the joining browser's own sealed,
  // non-extractable Ed25519 key, base64) and devSig over devMessage(action, id, at), the join's own action, record id and
  // time. The pay Worker keeps dev on the place; a later join that takes over only places the same dev holds is the
  // device moving room to room, not another device taking the plan, so it costs no eviction budget.
  const devMessage = (action, id, at) => askMessage('dev:' + action, id, at);
  // devOf(subtle, body, action, id) -> body.dev when it is a sound key whose devSig signs devMessage(action, id, body.at),
  // else null. Never throws.
  async function devOf(subtle, body, action, id) {
    const k = body && edKeyOk(body.dev);
    if (!k || typeof body.devSig !== 'string') return null;
    return (await edVerify(subtle, k, body.devSig, devMessage(action, id, body.at))) ? k : null;
  }

  // ---- who may enter an admin room ------------------------------------------
  // admission({adminRoom, roomGrants, listLength, hold, entrant, freeWords}) where entrant is {isAdmin, grants}.
  // roomGrants: the line items of the room's plan as the door verified them (roomTierOf), or null when none can be
  // shown: an admin room whose plan cannot be shown, for any reason, has the DEFAULTS' line (Nathan 2026-11-11). The
  // entrant goes past a line only by its own admitAtFullDoor. freeWords (display): say the free line's words.
  // -> {admit:true, why} | {admit:false, wait:true, why} | {admit:false, why, message}
  function admission(o) {
    o = o || {};
    if (!o.adminRoom) return { admit: true, why: 'open-room' };
    const e = o.entrant || {};
    if (e.isAdmin) return { admit: true, why: 'admin' };
    const eg = e.grants && grantsOk(e.grants);
    if (eg && eg.admitAtFullDoor) return { admit: true, why: 'subscriber' };
    // Right after a meeting server restarts its list refills over a few
    // seconds; a short list then is not a count.
    if (o.hold) return { admit: false, wait: true, why: 'restart-hold', message: TEXT.waiting };
    const n = Number(o.listLength);
    if (!Number.isFinite(n) || n < 0) return { admit: false, wait: true, why: 'no-count', message: TEXT.waiting };
    const limit = effective(o.roomGrants && grantsOk(o.roomGrants)).roomLimit;
    if (limit != null && n >= limit) return o.freeWords ? { admit: false, why: 'full', limit, free: true, message: TEXT.fullFree } : { admit: false, why: 'full', limit, message: TEXT.full };
    return { admit: true, why: 'room-has-space' };
  }

  // ---- the room's plan, carried by the room ---------------------------------
  // room is the admin room's full name ("<name>.<verifier>"): a proof made
  // for one room is worth nothing in another.
  const roomContext = (room) => 'room:' + String(room);
  const doorContext = (room) => 'door:' + String(room);
  // The admin's room order: {lic:{licenseJson,sig}, proof, at}. proof signs
  // proofMessage(roomContext(room), 'at:' + at) with the license's key.
  // ---- meetings at once: the meeting ticket ----------------------------------
  // A subscription powers `meetings` meetings at once (its line item; 1 unless
  // the plan says more), admin rooms or open rooms. Joining a meeting asks the
  // payment service for a ticket naming that meeting (meetingTag: the service
  // never learns the room's name). The service keeps the key's `meetings`
  // newest meetings: a ticket lasts TICKET_S and is renewed every
  // RENEW_EVERY_S, and a renewal for a meeting dropped from that list is
  // refused, so a dropped meeting loses the subscription within TICKET_S. Payment is checked when the meeting is JOINED, never on a
  // renewal: a meeting that started paid runs to its end.
  // THE GRANT TICKET (ticket shape A, Rights wall 2026-12-08: "no way for an app to even discover what a person has
  // purchased, only what permissions they have"). ONE kind-free shape for every credential (a subscription, a pass):
  // {v:2, kind, payeeId, grants, key (the holder's public key), cid, count, meeting, gen, issued, exp}, signed over
  // grantTicketMessage(ticketJson) (its own domain: no license, receipt or pass verifies as one). It rides in room
  // orders, door answers, TURN asks, capture orders and hosted-bot summons, so every peer may read it: it names no plan,
  // no subscription id and no pass id. cid: the opaque credential handle GifOS revokes and reports by, and per-credential
  // counts key on; count: the opaque per-customer key (stacked passes of one key share it). Both are HMACs under a
  // secret only the payment service derives (pay/src/cid.js). Any other field is refused: nothing else can ride.
  const TICKET_KIND = 'gifos-grant-ticket';
  const GRANT_TICKET_FIELDS = Object.freeze(['v', 'kind', 'payeeId', 'grants', 'key', 'cid', 'count', 'meeting', 'gen', 'issued', 'exp']);
  const CID_RE = /^[A-Za-z0-9_-]{22}$/;
  const grantTicketMessage = (ticketJson) => TICKET_KIND + '\x00' + String(ticketJson);
  const TICKET_S = 300;
  const RENEW_EVERY_S = 120;
  const MEETING_RE = /^[0-9a-f]{32}$/;
  async function meetingTag(room) {
    const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', utf8('gifos-sub-meeting:' + String(room))));
    let h = ''; for (let i = 0; i < 16; i++) h += d[i].toString(16).padStart(2, '0');
    return h;
  }
  function checkTicket(o, nowS, meeting) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    if (Object.keys(o).some((k) => GRANT_TICKET_FIELDS.indexOf(k) < 0)) return null;
    if (o.v !== 2 || o.kind !== TICKET_KIND || o.payeeId !== SELLER) return null;
    const grants = grantsOk(o.grants);
    if (!grants) return null;
    if (!edKeyOk(o.key)) return null;
    if (typeof o.cid !== 'string' || !CID_RE.test(o.cid) || typeof o.count !== 'string' || !CID_RE.test(o.count)) return null;
    if (typeof o.meeting !== 'string' || !MEETING_RE.test(o.meeting)) return null;
    if (meeting != null && o.meeting !== meeting) return null;
    if (!intS(o.gen) || o.gen < 1 || !intS(o.issued) || !intS(o.exp)) return null;
    if (o.exp <= o.issued || o.exp - o.issued > TICKET_S + 60) return null;
    if (!(nowS < o.exp) || o.issued > nowS + ASK_WINDOW_S) return null;
    return Object.assign({}, o, { grants });
  }
  // verifyTicket({ticketJson, sig}, verify, nowS, meeting) -> the grant ticket or null.
  async function verifyTicket(t, verify, nowS, meeting) {
    if (!t || typeof t.ticketJson !== 'string' || typeof t.sig !== 'string' || t.ticketJson.length > 2048) return null;
    let sigBytes; try { sigBytes = b64ToBytes(t.sig); } catch (e) { return null; }
    if (edSigWeak(sigBytes)) return null;
    let ok = false;
    try { ok = !!(await verify(sigBytes, utf8(grantTicketMessage(t.ticketJson)))); } catch (e) { ok = false; }
    if (!ok) return null;
    let o; try { o = JSON.parse(t.ticketJson); } catch (e) { return null; }
    return checkTicket(o, nowS, meeting);
  }
  // What a meeting right grants in its meeting: its line items (FREE when it carries none readable).
  function ticketRights(t) {
    const x = t && grantsOk(t.grants);
    return x ? grantsRights(x, null, t.exp, null) : Object.assign({}, FREE);
  }

  // The admin's room order: {ticket:{ticketJson,sig}, proof, at}. The ticket
  // must be current and for THIS room's meeting; proof signs
  // proofMessage(roomContext(room), 'at:' + at) with the ticket's key.
  // -> {grants, exp, cred (the right's opaque cid), xoff?} or null: whatever credential stands behind it.
  async function roomTierOf(order, room, verifyPay, verifyKey, nowS) {
    if (!order || typeof order !== 'object' || order.on === false) return null;
    if (!Number.isInteger(order.at)) return null;
    const t = await meetingRight(order.ticket, verifyPay, nowS, await meetingTag(room));
    if (!t) return null;
    const ok = await verifyProof(t, roomContext(room), 'at:' + order.at, order.proof, verifyKey);
    if (!ok) return null;
    const cred = credId(t);
    // xoff: the order also carries the ticket key's own word that the room's check of what people send is off (xoffNonce);
    // only the holder's device can sign it, so a co-host or a hacked page cannot borrow the holder's ticket to turn it off.
    const xoff = typeof order.xoff === 'string' && await verifyProof(t, roomContext(room), xoffNonce(order.at), order.xoff, verifyKey);
    const out = { grants: t.grants, exp: t.exp, cred };
    if (xoff) out.xoff = true;
    return out;
  }
  // THE HOST'S "BLOCK EXPLICIT CONTENT" OFF (Nathan 2026-12-04: the host may be a child). xoffNonce(at): what the holder's
  // key signs, with this room's context, beside the order's own 'at:' proof. xblkOffRight(tier, nowS) -> true only when the
  // room's VERIFIED plan (roomTierOf's answer) is current, its line items say explicitBlockOff, and its order carried the
  // holder's signed off word. The holder's page re-signs it with every renewal (RENEW_EVERY_S), so the off lasts only
  // while a permission holder keeps it there: their ticket running out (they left, lapsed, moved, revoked) brings the
  // check back on within TICKET_S; a co-host's or a forged off is never honored. Anything else is false: the check stays on.
  const xoffNonce = (at) => 'xoff:' + String(at);
  function xblkOffRight(tier, nowS) {
    if (!tier || typeof tier !== 'object' || tier.xoff !== true || !Number.isFinite(tier.exp) || !(nowS < tier.exp)) return false;
    const x = grantsOk(tier.grants);
    return !!x && x.explicitBlockOff === true;
  }
  // credId(meeting right) -> its cid: the opaque id GifOS reports and revokes it by (never a subscription or pass id).
  const credId = (t) => (t && typeof t.cred === 'string' && CID_RE.test(t.cred) ? t.cred : null);
  // clearNoPwRight(tier, nowS) -> true only when the room's VERIFIED plan (roomTierOf's answer: a pay-signed meeting
  // ticket for this room, proven by its key in the host's signed orders) is current and its line items say
  // clearWithoutPassword. Anything else (none, forged, run out, revoked: the payment service stops renewing it, so it
  // runs out within TICKET_S; no such line item) is false: video stays blurred with no tap offered.
  function clearNoPwRight(tier, nowS) {
    if (!tier || typeof tier !== 'object' || !Number.isFinite(tier.exp) || !(nowS < tier.exp)) return false;
    const x = grantsOk(tier.grants);
    return !!x && x.clearWithoutPassword === true;
  }
  // ---- passes ----------------------------------------------------------------
  // A PASS is a receipt the payment service signs once: {v, kind, payeeId,
  // via, order, id, buyerKey, paid, start, end, plan, grants}. grants is what it
  // grants (PERMISSIONS above), end its last second, or null: it never ends.
  // paid is when it was paid (or minted); start is paid, or the end of a pass
  // the buyer already held (passes stack: passStart). grants: its line items
  // (LINE ITEMS above); plan: the product's name, for display. Its signature is over
  // passMessage(passJson): a domain no other receipt, license or ticket is
  // signed in, so only the pass paths of the payment service (and the staff
  // minting script, with the same key) can make one.
  //
  // What we sell or mint is a PRESET of line items and a length
  // (PASS_PRESETS). A new product is a new row there and a price: no check
  // anywhere changes.
  //
  // ONE MEETING AT A TIME, or grants.meetings at once (Nathan 2026-11-12:
  // "otherwise we've just created a very costly attack path"). The pass's
  // key and its passes ride in the provider GIF, so a copy of that file is the
  // whole credential. The pass itself is therefore never a meeting right:
  // joining a meeting shows the held passes to the payment service, which
  // keeps the pass key's `meetings` newest meetings (one record per pass key, passRecId)
  // and signs a PASS MEETING TICKET for it (passTicket below), renewed like a
  // subscription's; joining a meeting past the count drops the oldest, whose
  // ticket stops renewing, so that meeting loses the pass within
  // TICKET_S. Rooms, the door and the TURN Worker read only that ticket, and
  // the line items it carries. Passes of one key and the same line items
  // stack into one window (passChain).
  //
  // REVOCATION. A pass that never ends must be stoppable: every pass has its
  // own id, and the pay Worker, the relay and the TURN Worker each hold the
  // list of revoked pass ids (the secret GIFOS_PASS_REVOKED: ids split by
  // commas or spaces; a secret, so no deploy of the toml ever un-revokes).
  // The pay Worker then signs no ticket for it (join and renew), the TURN
  // Worker takes none, and the relay drops a capture held by it at the
  // room's next event. Pages honor the relay's word at once and a ticket's
  // own end within TICKET_S.
  const PASS_KIND = 'gifos-pass4h';                // every pass's kind (named for the first one sold)
  const PASS_TAG = 'gifos-pass4h-receipt';
  // The four-hour pass's length: PASS_S in the timings table (js/timings.js,
  // loaded before this file on a page and imported by every Worker that
  // checks a pass). Without the table no four-hour pass checks out (fails closed).
  const passSeconds = () => { const t = GifOS.timings; return t && Number.isInteger(t.PASS_S) && t.PASS_S > 0 ? t.PASS_S : NaN; };
  // THE PRESETS: every pass we sell or mint. seconds: its length (a function
  // of the timings table), or null: it never ends. sold: offered to buyers.
  const PASS_PRESETS = Object.freeze({
    // $1, one PayPal order (or a store purchase): Unlimited's meeting rights for four hours, one meeting at a time (meetings 1),
    // past any full door, never capturing an open room (no plan or pass sold does).
    pass4h: Object.freeze({ plan: 'unlimited', grants: TIERS.unlimited.grants, seconds: passSeconds, price: '$1', value: '1.00', sold: true }),
    // Ours, minted with the pay key for our own bots, never sold: Unlimited, captures an open room, never ends; one
    // meeting at a time (several sessions of one pass in the SAME meeting all renew: sibling bots may share one pass).
    // The ONLY preset that captures an open room (our welcome bots keep /welcome).
    staff: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { captureOpenRoom: true })), seconds: () => null, sold: false }),
    // Care sites, minted by hand with the care site's own key, never sold: the monitored device of a 24/7 room. Unlimited's
    // room rights and the standing camera (its person's recorded consent); no recording unless the organization mints
    // monitorRecord in by hand; never ends (a quiet year must not drop the camera: a lost device is revoked instead).
    careMonitor: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { standingCamera: true })), seconds: () => null, sold: false }),
    // ONE-STEP SETUP (CAREFEAT F4): each care device is set up by installing ONE pass minted from one of these rows (by hand,
    // with the organization's own key; never sold; never ends: a lost device is revoked by its pass id). The device's
    // behaviour follows from the line items alone (js/care-monitor.js duties()); nothing reads the row's name.
    // `values`: words the organization fills in per device at mint (pay/mint-pass.mjs --preset <row> --values ...): a
    // row is complete only with them (grantsOk). `may`: further words it may add (optional rows of the design table).
    //   careCamera     the monitored device: standing camera and microphone (its person's recorded consent), the explicit
    //                  check off by standing instruction; may add monitorRecord, stillMin, shiftAudioDays, alarmAck,
    //                  alarmRingDark, pauseMin (and --recovery-key, which is not a line item).
    careCamera: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { standingCamera: true, explicitOffStanding: true })), seconds: () => null, sold: false,
      values: Object.freeze([]), may: Object.freeze(['monitorRecord', 'stillMin', 'shiftAudioDays', 'alarmAck', 'alarmRingDark', 'pauseMin']) }),
    //   careCaregiver  a caregiver's phone: role, the verified staff name, the idle lock; check off by standing instruction.
    careCaregiver: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { careRole: 'caregiver', explicitOffStanding: true, orgMember: true })), seconds: () => null, sold: false,
      values: Object.freeze(['staffId', 'staffName']), may: Object.freeze(['idleLockMin', 'ringTier']) }),
    //   careWall       a Monitor wall (the desk): the second Doorbell tier (escalations); staff words name the desk. A wall
    //                  records on a trigger by default (Nathan 2026-12-07 Q11), so its role is one that may record
    //                  (CARE_MAY); a look-in-only wall is the organization's choice: --values careRole=dispatcher.
    careWall: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { careRole: 'caregiver', ringTier: 2, explicitOffStanding: true, orgMember: true })), seconds: () => null, sold: false,
      values: Object.freeze(['staffId', 'staffName']), may: Object.freeze(['idleLockMin', 'careRole']) }),
    //   careFamily     a family member's phone: a visitor of the organization; its own check stays ON unless the
    //                  organization adds explicitOffStanding.
    careFamily: Object.freeze({ plan: 'unlimited', grants: Object.freeze(Object.assign({}, TIERS.unlimited.grants, { careRole: 'visitor', orgMember: true })), seconds: () => null, sold: false,
      values: Object.freeze([]), may: Object.freeze(['explicitOffStanding', 'ringTier']) }),
  });
  // presetPass(name, start, values) -> {plan, grants, end} for a new pass of that preset, or null. values: the row's
  // per-device words (every one of pr.values) and any of pr.may, parsed by parseGrantList's rules; the result must pass grantsOk.
  function presetPass(name, start, values) {
    const pr = Object.prototype.hasOwnProperty.call(PASS_PRESETS, name) ? PASS_PRESETS[name] : null;
    if (!pr) return null;
    const len = pr.seconds();
    if (len !== null && !(Number.isInteger(len) && len > 0)) return null;
    const v = values && typeof values === 'object' ? values : {};
    const allowed = (pr.values || []).concat(pr.may || []);
    if (Object.keys(v).some((k) => allowed.indexOf(k) < 0) || (pr.values || []).some((k) => !(k in v))) return null;
    const grants = Object.assign({}, pr.grants, v);   // as the row says (a sold row's shape never changes), checked whole
    if (!grantsOk(grants)) return null;
    return { plan: pr.plan, grants, end: len === null ? null : start + len };
  }
  const PASS_PLAN = PASS_PRESETS.pass4h.plan;   // the four-hour pass's name (sold as "Unlimited")
  const PASS_PRICE = PASS_PRESETS.pass4h.price;
  const PASS_VALUE = PASS_PRESETS.pass4h.value;     // the PayPal order amount, USD
  const ORDER_ID_RE = /^[A-Z0-9]{10,40}$/;         // a PayPal order id, or a store order in the same shape (storeOrderId)
  // Where a pass came from: PayPal on the web, the store's own purchase sheet
  // in the GifOS Meet apps, or minted by us (mint). The pass is the same
  // receipt either way.
  const PASS_VIAS = ['paypal-order', 'play', 'appstore', 'mint'];
  const PASS_ID_RE = /^P4-[A-Z0-9]{10,40}$/;
  const passMessage = (passJson) => PASS_TAG + '\x00' + String(passJson);
  // passEnd(o): the pass's last second as a number (Infinity: never ends).
  const passEnd = (o) => (o && o.end === null ? Infinity : o ? o.end : 0);
  // checkPass(o) -> a clean copy of o, its grants read, or null: the shape alone (no clock).
  // The copy's end is a number: Infinity for a pass that never ends.
  function checkPass(o) {
    if (!o || typeof o !== 'object') return null;
    if (o.v !== 1 || o.kind !== PASS_KIND || o.payeeId !== SELLER || PASS_VIAS.indexOf(o.via) < 0) return null;
    if (typeof o.order !== 'string' || !ORDER_ID_RE.test(o.order) || o.id !== 'P4-' + o.order || !PASS_ID_RE.test(o.id)) return null;
    if (!edKeyOk(o.buyerKey)) return null;
    if (!intS(o.paid) || !intS(o.start) || o.start < o.paid) return null;
    const grants = grantsOk(o.grants);
    if (!grants) return null;
    if ('plan' in o && typeof o.plan !== 'string') return null;   // the product's name (display)
    if (o.end !== null && (!intS(o.end) || o.end <= o.start)) return null;
    if ('recoveryKey' in o && !recoveryKeyOk(o.recoveryKey)) return null;
    return Object.assign({}, o, { grants, end: passEnd(o) });
  }
  // passLive(o, nowS): the pass's window holds now (a start a little ahead
  // of this clock, within ASK_WINDOW_S as for any signed time, counts).
  const passLive = (o, nowS) => !!o && o.start <= nowS + ASK_WINDOW_S && nowS < passEnd(o);
  // verifyPass({passJson, sig}, verify, nowS?) -> the pass (checkPass's copy) or null. With
  // nowS it must also be live now; without, any well-signed pass (stacking
  // and the credentials view read passes not started yet, or run out).
  async function verifyPass(p, verify, nowS) {
    if (!p || typeof p.passJson !== 'string' || typeof p.sig !== 'string' || p.passJson.length > 1024) return null;
    let sigBytes; try { sigBytes = b64ToBytes(p.sig); } catch (e) { return null; }
    if (edSigWeak(sigBytes)) return null;
    let ok = false;
    try { ok = !!(await verify(sigBytes, utf8(passMessage(p.passJson)))); } catch (e) { ok = false; }
    if (!ok) return null;
    let o; try { o = JSON.parse(p.passJson); } catch (e) { return null; }
    o = checkPass(o);
    if (!o) return null;
    if (nowS != null && !passLive(o, nowS)) return null;
    return o;
  }
  // PASSES STACK (Nathan 2026-11-12): a pass bought while others are held
  // starts when the latest of them ends, so no time is lost. held: the
  // buyer's own passes, already verified (same key), each paid BEFORE this
  // one (a pass paid later can never move an earlier one, so asking again
  // for one order never yields a second window). A pass that never ends is
  // nothing to queue behind. -> the new pass's start.
  function passStart(paidS, held, buyerKey) {
    let start = paidS;
    for (const h of held || []) {
      if (!h || h.buyerKey !== buyerKey || !(h.paid < paidS) || !Number.isFinite(passEnd(h))) continue;
      if (h.end > start) start = h.end;
    }
    return start;
  }
  // What a live pass grants, as a ticket would: its line items.
  function passRights(o) {
    const x = o && grantsOk(o.grants);
    return x ? Object.assign(grantsRights(x, o.plan, passEnd(o), 'K:' + o.buyerKey), { pass: true }) : Object.assign({}, FREE);
  }
  // heldCredential(doc, verify, nowS) -> the credential a signed document shows, WHATEVER KIND it is (the Rights wall:
  // a server decides on what it grants, never on what was bought): a subscription's license {licenseJson, sig}, checked as
  // of a moment inside its life (a lapsed one still names its credential, for a keep window), or a pass {passJson, sig}.
  // -> frozen {cred (the credential's own id), key (its holder's public key), grants, exp (null: no end), storage (the signed
  // storage settings, or null), ke (how often it moved to a new key)} or null.
  const CRED_ID_RE = /^[A-Za-z0-9-]{4,64}$/;
  async function heldCredential(doc, verify, nowS) {
    if (!doc || typeof doc !== 'object' || typeof doc.sig !== 'string') return null;
    if (typeof doc.passJson === 'string') {
      const o = await verifyPass(doc, verify).catch(() => null);
      const g = o && grantsOk(o.grants);
      if (!g) return null;
      const end = passEnd(o);
      const st = o.storage && typeof o.storage === 'object' ? o.storage : null;
      return Object.freeze({ cred: o.id, key: o.buyerKey, grants: g, exp: Number.isFinite(end) ? end : null, storage: g.storage && st ? st : null, ke: 0 });
    }
    if (typeof doc.licenseJson !== 'string') return null;
    let peek; try { peek = JSON.parse(doc.licenseJson); } catch (e) { return null; }
    if (!peek || !Number.isInteger(peek.exp)) return null;
    const at = Math.min(nowS, peek.exp - 1);
    const o = await verifyLicense(doc, verify, at).catch(() => null);
    if (!o) return null;
    const r = rightsOf(o, at);
    return Object.freeze({ cred: o.subId, key: o.buyerKey, grants: grantsOk(o.grants) || null, exp: o.exp, storage: r.storage || null, ke: Number.isInteger(peek.ke) && peek.ke >= 0 ? peek.ke : 0 });
  }
  // ---- the pass's meeting ticket ------------------------------------------------
  // passRecId(buyerKey) -> 'K-' + 24 hex: the payment service's one record
  // for a pass key (its newest meetings). Every pass of that key, stacked or
  // copied, shares it.
  const PASS_REC_RE = /^K-[0-9a-f]{24}$/;
  async function passRecId(buyerKey) {
    const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', utf8('gifos-pass-key:' + String(buyerKey))));
    let h = ''; for (let i = 0; i < 12; i++) h += d[i].toString(16).padStart(2, '0');
    return 'K-' + h;
  }
  // passChain(passes, nowS) -> {live, until} or null. passes: verified
  // passes of ONE key. The live one (the most it grants, then the latest
  // end), and the window it opens: every pass of the same permissions that
  // starts by the time the window ends carries it on (stacking). A pass
  // granting something else takes over at a new join. until: Infinity when
  // the window never ends.
  function passChain(passes, nowS) {
    const list = (passes || []).filter(Boolean).slice().sort((a, b) => a.start - b.start);
    const better = (a, b) => (rank(passRights(b)) - rank(passRights(a))) || (passEnd(b) > passEnd(a) ? 1 : passEnd(b) < passEnd(a) ? -1 : 0);
    const live = list.filter((o) => passLive(o, nowS)).sort(better)[0];
    if (!live) return null;
    const k = grantsKey(live.grants);
    let until = passEnd(live);
    for (const o of list) if (o.buyerKey === live.buyerKey && grantsKey(o.grants) === k && o.start <= until && passEnd(o) > until) until = passEnd(o);
    return { live, until };
  }
  // ownTicketGrants(ticketJson) -> the line items this page's OWN meeting ticket (a subscription's or a pass's, fresh
  // from the payment service, unchecked) carries, or null: what the page shows at a door or tries, never what it accepts.
  function ownTicketGrants(ticketJson) {
    let o; try { o = JSON.parse(String(ticketJson)); } catch (e) { return null; }
    return o && typeof o === 'object' ? grantsOk(o.grants) : null;
  }
  // meetingRight(r, verify, nowS, meeting) -> the meeting right a grant ticket carries where a ticket rides (room order,
  // door answer, TURN ask, capture, hosted-bot summon), or null: {grants, key, buyerKey (= key), cred (its cid: what a
  // per-credential count, the hosted bot's box order, a report and a revocation key on), count (the per-customer key),
  // meeting, gen, exp}. Whatever credential stands behind it, the answer is the same shape. A bare pass is NOT one: it
  // names no meeting.
  async function meetingRight(r, verify, nowS, meeting) {
    if (!r || typeof r !== 'object' || typeof r.passJson === 'string') return null;
    const t = await verifyTicket(r, verify, nowS, meeting);
    return t ? { grants: t.grants, key: t.key, buyerKey: t.key, cred: t.cid, count: t.count, meeting: t.meeting, gen: t.gen, exp: t.exp } : null;
  }
  // REVOKED: revokedSet(text) -> a Set of the words in the secret's text (commas or spaces between; anything else is
  // ignored): pass ids (the payment service refuses their joins and renewals), holder keys and cids (a meeting right
  // names its holder key and cid, never a pass id, so the relay, the TURN Worker and the hosted-bot box revoke by them).
  function revokedSet(text) {
    const out = new Set();
    for (const w of String(text || '').split(/[\s,]+/)) if (PASS_ID_RE.test(w) || CID_RE.test(w) || (KEY_RE.test(w) && edKeyOk(w))) out.add(w);
    return out;
  }
  // A meeting right whose holder key or cid is on the revoked list.
  const rightRevoked = (t, revoked) => !!(t && revoked && ((typeof t.key === 'string' && revoked.has(t.key)) || (typeof t.cred === 'string' && revoked.has(t.cred))));
  // captureRight(tk, verify, nowS, meeting, revoked?) -> the meeting right that
  // may take this open room, or null: a current right for THIS meeting whose
  // permissions say capture, from no revoked pass. The relay and every page
  // read it the same way.
  async function captureRight(tk, verify, nowS, meeting, revoked) {
    const t = await meetingRight(tk, verify, nowS, meeting);
    return t && t.grants && t.grants.captureOpenRoom && !rightRevoked(t, revoked) ? t : null;
  }
  // captureTicket(tk, room) -> the captor's meeting right for this room now, checked against the payment service's key
  // (/gifos-pay.key, fetched once), or null. For a page with no meet-subs (gifos.app/embed): it only reads a captured room.
  let payKeyP = null;
  async function captureTicket(tk, room) {
    try {
      if (!payKeyP) payKeyP = fetch('/gifos-pay.key').then(async (r) => {
        if (!r.ok) throw new Error('no /gifos-pay.key');
        const raw = Uint8Array.from(atob((await r.text()).trim()), (ch) => ch.charCodeAt(0));
        if (raw.length !== 32) throw new Error('bad /gifos-pay.key');
        return raw;
      }).catch((e) => { payKeyP = null; throw e; });
      const key = await payKeyP;
      return await captureRight(tk, (sig, msg) => GifOS.ed.verify(key, sig, msg), Math.floor(Date.now() / 1000), await meetingTag(room));
    } catch (e) { return null; }
  }
  // rank(r) -> a number that orders one right against another: the larger room first, then the larger vouch count, then
  // capture, then more meetings at once (room 0..1e6, vouches 0..1000, meetings 0..1e6 all fit in 2^53). A right no
  // valid signature backs (r.signed false: the defaults, a forged or run-out right) is 0. Never reads the label.
  function rank(r) {
    if (!r || !r.signed) return 0;
    const room = r.roomLimit == null ? 1000 : r.roomLimit;   // no line beats any line (ROOM_LIMIT_MAX 25)
    return ((room * 1001 + (r.vouches || 0)) * 2 + (r.capture ? 1 : 0)) * (MEETINGS_MAX + 1) + Math.min(r.meetings || 1, MEETINGS_MAX);
  }
  // heldRights(list) -> what several rights held at once give together (a subscription's, a pass's, a stack): the
  // UNION of their line items. roomLimit: the largest (no line wins); flags: any; vouches: the most; meetings and
  // agentHost: ADD across distinct keys (each key is its own record at the payment service; two rights on one key,
  // a stack, are time, not count: the larger one); overflow: 'keep' if any keeps; unionUntil: the first end (the union
  // changes then). Rights no signature backs add nothing; none at all is the defaults. The display fields (tier,
  // pass, until, storage, key) follow the top-ranked right (the first of equals), and sources lists every one. A $2
  // subscriber holding a pass reads the pass's line items for its window, then Room 20 again.
  function heldRights(list) {
    const held = (list || []).filter((r) => r && r.signed);
    if (!held.length) return Object.assign({}, FREE);
    let top = held[0];
    for (const r of held) if (rank(r) > rank(top)) top = r;
    const perKey = new Map();
    const addUp = (word) => { perKey.clear(); held.forEach((r, i) => { const k = r.key || '#' + i; perKey.set(k, Math.max(perKey.get(k) || 0, r[word] | 0)); }); let n = 0; perKey.forEach((v) => { n += v; }); return n; };
    const meetings = Math.min(Math.max(addUp('meetings'), 1), MEETINGS_MAX), agentHost = Math.min(addUp('agentHost'), AGENT_HOST_MAX);
    const roomLimit = held.some((r) => r.roomLimit === null) ? null : Math.max.apply(null, held.map((r) => r.roomLimit));
    const any = (w) => held.some((r) => !!r[w]);
    const vouches = Math.max.apply(null, held.map((r) => r.vouches | 0));
    const overflow = held.some((r) => r.overflow === 'keep') ? 'keep' : 'ask';
    const grants = { roomLimit, admitAtFullDoor: any('bypassLimit'), captureOpenRoom: any('capture'), turnVideoLinks: vouches, storage: held.some((r) => r.grants && r.grants.storage), meetings };
    if (agentHost) grants.agentHost = agentHost;
    if (overflow === 'keep') grants.overflow = overflow;
    const clearNoPw = held.some((r) => r.clearNoPw === true);
    if (clearNoPw) grants.clearWithoutPassword = true;
    const clearStage = held.some((r) => r.clearStage === true);
    if (clearStage) grants.clearStageInAdminRoom = true;
    const xblkOff = held.some((r) => r.xblkOff === true);
    if (xblkOff) grants.explicitBlockOff = true;
    const standingCam = held.some((r) => r.standingCam === true), monRec = held.some((r) => r.monRec === true);
    if (standingCam) grants.standingCamera = true;
    if (monRec) grants.monitorRecord = true;
    const until = Math.min.apply(null, held.map((r) => (r.until == null ? Infinity : r.until)));
    // CARE: one person per device: the care words come whole from one right (the top-ranked that carries any), never mixed.
    const careR = held.filter((r) => r.care).sort((a, b) => rank(b) - rank(a))[0];
    const care = careR ? careR.care : null;
    if (care) { grants.careRole = care.role; if (care.staffId) grants.staffId = care.staffId; if (care.staffName) grants.staffName = care.staffName; grants.idleLockMin = care.idleLockMin; if (care.ringTier > 1) grants.ringTier = care.ringTier; }
    // CARE DEVICE WORDS: one device policy, whole from one right (the top-ranked that names any), never mixed; the standing
    // off needs the permission, which the union then holds too (grantsOk refuses a set naming it without explicitBlockOff).
    const devR = held.filter((r) => r.dev && Object.keys(DEVICE_WORDS).some((k) => r.dev[k] !== DEVICE_WORDS[k])).sort((a, b) => rank(b) - rank(a))[0];
    const dev = devR ? devR.dev : null;
    if (dev) for (const k of Object.keys(DEVICE_WORDS)) if (dev[k] !== DEVICE_WORDS[k]) grants[k] = dev[k];
    return Object.assign({}, top, { care, signed: true, roomLimit, subscribed: any('subscribed'), bypassLimit: grants.admitAtFullDoor, turnVideo: vouches > 0, vouches, capture: grants.captureOpenRoom,
      meetings, agentHost, overflow, clearNoPw, clearStage, xblkOff, standingCam, monRec, dev, grants, storage: top.storage || (held.find((r) => r.storage) || {}).storage || null, until: top.until, unionUntil: until,
      sources: held.map((r) => ({ tier: r.tier, pass: !!r.pass, key: r.key, until: r.until })) });
  }

  // rightsJson(r) -> the plain JSON every interface reads (GifOS.rights(), the SDKs, the MCP servers, the hosted-bot
  // host): the signed line items in effect, PERMISSIONS ONLY (the Rights wall, Nathan 2026-12-07: "there's no way for an
  // app to even discover what a person has purchased, only what permissions they have"). No plan or pass name, no kind
  // of credential, no purchase id. until: when the union next runs out (null: never). Frozen.
  const endJson = (t) => (t == null || !Number.isFinite(t) ? null : t);
  function rightsJson(r) {
    const x = r && r.signed ? r : FREE;
    return Object.freeze(Object.assign({ signed: !!x.signed, roomLimit: x.roomLimit, admitAtFullDoor: !!x.bypassLimit, captureOpenRoom: !!x.capture,
      turnVideoLinks: x.vouches | 0, storage: !!(x.grants && x.grants.storage), meetings: x.meetings || 1, agentHost: x.agentHost | 0, overflow: x.overflow === 'keep' ? 'keep' : 'ask',
      clearWithoutPassword: x.clearNoPw === true, clearStageInAdminRoom: x.clearStage === true, explicitBlockOff: x.xblkOff === true,
      standingCamera: x.standingCam === true, monitorRecord: x.monRec === true,
      until: x.signed ? endJson(x.until) : null }, DEVICE_WORDS, x.signed && x.dev ? x.dev : {}));
  }
  // offerPrices() -> {pass, plan}: the price words of the two offers a page shows without the purchase code loaded (the
  // embed): the cheapest pass on sale that lets its holder past a full door, and the cheapest plan with no people line.
  // Words for an offer only; nothing decides on them.
  function offerPrices() {
    const amount = (p) => { const v = parseFloat(String(p || '').replace(/[^0-9.]/g, '')); return Number.isFinite(v) ? v : Infinity; };
    const low = (list) => list.sort((a, b) => amount(a) - amount(b))[0] || null;
    const pass = low(Object.keys(PASS_PRESETS).filter((k) => PASS_PRESETS[k].sold && PASS_PRESETS[k].grants && PASS_PRESETS[k].grants.admitAtFullDoor).map((k) => PASS_PRESETS[k].price));
    const plan = low(TIER_IDS.filter((t) => TIERS[t].grants.roomLimit === null).map((t) => TIERS[t].price));
    return Object.freeze({ pass, plan });
  }
  // THE RIGHTS FACE: GifOS.rights, the one thing outside the Rights layer that knows what this person may do. Calling it
  // is all(); every reply is permissions, frozen. This is the DEFAULTS face (a page without the purchase code: the
  // embed, the core in Node); the meeting page's Rights layer (meet-subs.js) puts the face of what this person holds in
  // its place. rightsFace(all, more) builds a face over an all() -> Promise of rightsJson.
  function rightsFace(all, more) {
    const word = (w) => { if (GRANT_WORDS.indexOf(w) < 0) throw new Error('unknown permission ' + w); return w; };
    const f = function () { return all(); };
    f.all = all;
    f.value = async (w) => (await all())[word(w)];
    f.can = async (w) => { const v = (await all())[word(w)]; return v === true || (typeof v === 'number' && v > 0) || (w === 'roomLimit' && v === null); };
    f.count = async (w) => { const v = (await all())[word(w)]; return typeof v === 'number' ? v : v === null ? Infinity : v ? 1 : 0; };
    f.on = () => () => {};
    f.prices = offerPrices;
    Object.assign(f, more || {});
    return Object.freeze(f);
  }
  if (!GifOS.rights || !GifOS.rights.all) GifOS.rights = rightsFace(async () => rightsJson(FREE));

  // doorVerdict: what a greeter does with a knocker it has no proof from.
  // -> 'let-in' (no limit applies, or the room has space, or the count is not
  // readable yet) | 'ask' (the room is at its line: the knocker must show a plan)
  function doorVerdict(o) {
    const v = admission({ adminRoom: o.adminRoom, roomGrants: o.roomGrants, listLength: o.count, hold: o.hold, entrant: { isAdmin: false, grants: null } });
    return v.admit || v.wait ? 'let-in' : 'ask';
  }
  // The knocker's answer to the door's challenge: a current meeting right for
  // THIS room's meeting whose line items say admitAtFullDoor, and the
  // ticket key's signature over the door's nonce.
  async function doorProofOk(shown, room, nonce, verifyPay, verifyKey, nowS) {
    if (!shown || typeof shown !== 'object') return null;
    const t = await meetingRight(shown.ticket, verifyPay, nowS, await meetingTag(room));
    if (!t || !t.grants || !t.grants.admitAtFullDoor) return null;
    return (await verifyProof(t, doorContext(room), nonce, shown.proof, verifyKey)) ? t : null;
  }

  // ---- the subscription file (a provider GIF) ----------------------------------
  // The subscription lives in a file the person keeps and can move: a GifOS
  // GIF whose manifest says it provides the meeting subscription, holding the
  // subscription id, its plan and the 32-byte seed of the subscriber's key.
  // Anyone holding the file holds the subscription; the meeting count is what
  // stops a copy from being shared (each join past it drops the oldest meeting).
  const CRED_KIND = 'gifos-sub-credential';
  const SEED_RE = /^[A-Za-z0-9+/]{43}=$/;
  function credentialOk(c) {
    if (!c || typeof c !== 'object' || c.v !== 1 || c.kind !== CRED_KIND) return null;
    if (!isPlan(c.tier) || !idFits(c.subId)) return null;   // tier: which product this file is (sales: cancel, change plan)
    if (typeof c.seed !== 'string' || !SEED_RE.test(c.seed)) return null;
    let raw; try { raw = b64ToBytes(c.seed); } catch (e) { return null; }
    if (raw.length !== 32) return null;
    const out = { v: 1, kind: CRED_KIND, subId: c.subId, tier: c.tier, period: c.period === 'yearly' || c.period === 'monthly12' ? c.period : 'monthly', seed: c.seed, buyerKey: edKeyOk(c.buyerKey) || undefined };
    // libSeed is the library key's seed. A move keeps it; a PayPal restore sets it to the new seed.
    // Unknown fields are otherwise dropped, so this one has to be copied or the library key dies on the way.
    if (typeof c.libSeed === 'string' && SEED_RE.test(c.libSeed)) {
      try { if (b64ToBytes(c.libSeed).length === 32) out.libSeed = c.libSeed; } catch (e) {}
    }
    return out;
  }
  // The four-hour passes live in the same file, beside any subscription
  // (passes.json): the seed of the key they are bound to and the signed
  // passes. One key holds every pass, so a new pass can stack on the others.
  const WALLET_KIND = 'gifos-pass-wallet';
  function walletOk(w) {
    if (!w || typeof w !== 'object' || w.v !== 1 || w.kind !== WALLET_KIND) return null;
    if (typeof w.seed !== 'string' || !SEED_RE.test(w.seed)) return null;
    let raw; try { raw = b64ToBytes(w.seed); } catch (e) { return null; }
    if (raw.length !== 32) return null;
    const passes = (Array.isArray(w.passes) ? w.passes : []).filter((p) => p && typeof p.passJson === 'string' && typeof p.sig === 'string' && p.passJson.length <= 1024 && p.sig.length <= 100).slice(-64)
      .map((p) => ({ passJson: p.passJson, sig: p.sig }));
    const pending = typeof w.pending === 'string' && ORDER_ID_RE.test(w.pending) ? w.pending : undefined;
    return { v: 1, kind: WALLET_KIND, seed: w.seed, buyerKey: edKeyOk(w.buyerKey) || undefined, passes, pending };
  }
  // credentialFiles(c, wallet): either may be missing, not both.
  function credentialFiles(c, wallet) {
    const ok = c ? credentialOk(c) : null;
    const w = wallet ? walletOk(wallet) : null;
    if (!ok && !w) throw new Error('not a subscription credential');
    if (c && !ok) throw new Error('not a subscription credential');
    const t = ok ? (PLANS[ok.tier] || ADDONS[ok.tier]) : null;
    const files = {
      'manifest.json': JSON.stringify({
        gifos: '1.0', appId: 'gifos-subscription', name: 'GifOS subscription', entry: 'index.html',
        provides: { meet: w ? ['subscription', 'pass4h'] : ['subscription'] },     // a Provider: active only in the Providers folder
        accent: [120, 200, 255],
      }),
      'index.html': '<!doctype html><meta charset="utf-8"><title>GifOS subscription</title>' +
        '<body style="font:15px/1.5 system-ui;padding:1.2rem"><h2>GifOS subscription</h2><p>' + (t ? t.name + '.' : '') + (w ? ' Four-hour passes: ' + w.passes.length + '.' : '') + '</p>' +
        '<p>Keep this file in the Providers folder on your Home Screen, or open it in a meeting\u2019s Settings on another browser. ' +
        'A subscription works in as many meetings at once as its plan says (one, unless it says more): joining one more takes the place of the oldest.</p><p>Anyone with this file can use your subscription and passes. Keep it private.</p>',
    };
    if (ok) files['subscription.json'] = JSON.stringify(ok);
    if (w) files['passes.json'] = JSON.stringify(w);
    return files;
  }
  function filesManifest(files) {
    const text = (v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : String(v || ''));
    let m; try { m = JSON.parse(text(files['manifest.json'])); } catch (e) { return null; }
    if (!m || m.appId !== 'gifos-subscription' || !m.provides || !Array.isArray(m.provides.meet) || m.provides.meet.indexOf('subscription') < 0) return null;
    return text;
  }
  function credentialFromFiles(files) {
    if (!files) return null;
    const text = filesManifest(files);
    if (!text) return null;
    let c; try { c = JSON.parse(text(files['subscription.json'])); } catch (e) { return null; }
    return credentialOk(c);
  }
  function walletFromFiles(files) {
    if (!files) return null;
    const text = filesManifest(files);
    if (!text) return null;
    let w; try { w = JSON.parse(text(files['passes.json'])); } catch (e) { return null; }
    return walletOk(w);
  }

  // ---- bought in the GifOS Meet apps (Google Play, App Store) --------------------
  // The same plans and the same pass, sold through the store's own purchase
  // sheet; the payment service checks each purchase with the store and then
  // signs exactly what it signs for PayPal. The products are DATA
  // (gifos-store-skus.js, loaded before this file where store purchases are
  // read); without the table no store product checks out.
  const STORE_IDS = ['play', 'appstore'];
  const skus = (store) => { const t = GifOS.storeSkus; return t && STORE_IDS.indexOf(store) >= 0 && t[store] ? t[store] : null; };
  // storeProduct(store, productId, basePlanId?) -> {what:'sub', tier, period} |
  // {what:'pass'} | {what:'tip', cents} | null: what a store product IS. A
  // product that is none of ours reads as null and is never honored.
  function storeProduct(store, productId, basePlanId) {
    const k = skus(store);
    productId = String(productId || '');
    if (!k || !productId) return null;
    if (productId === k.pass) return { what: 'pass' };
    for (const c of Object.keys(k.tips || {})) if (k.tips[c] === productId) return { what: 'tip', cents: Number(c) };
    for (const t of TIER_IDS) {
      const row = (k.subs || {})[t];
      if (!row) continue;
      if (store === 'play') { if (row.product === productId) return (basePlanId === 'monthly' || basePlanId === 'yearly') && row[basePlanId] === basePlanId ? { what: 'sub', tier: t, period: basePlanId } : null; }
      else for (const per of ['monthly', 'yearly']) if (row[per] === productId) return { what: 'sub', tier: t, period: per };
    }
    return null;
  }
  // storeSku(store, {what, tier, period, cents}) -> {product, basePlan?} | null: the reverse.
  function storeSku(store, want) {
    const k = skus(store);
    if (!k || !want) return null;
    if (want.what === 'pass') return k.pass ? { product: k.pass } : null;
    if (want.what === 'tip') { const p = (k.tips || {})[String(want.cents)]; return p ? { product: p } : null; }
    if (want.what === 'sub') {
      const row = (k.subs || {})[want.tier]; const per = want.period === 'yearly' ? 'yearly' : 'monthly';
      if (!row || !isPaid(want.tier) || !row[per]) return null;
      return store === 'play' ? { product: row.product, basePlan: row[per] } : { product: row[per] };
    }
    return null;
  }
  // A TIP is whole dollars, at most tipMaxCents, made of the tip products:
  // tipPlan(store, cents) -> {ok, cents, purchases:[{product, cents, quantity}], why?}.
  // Greedy from the largest price point; one purchase holds one product, up
  // to tipMaxQuantity of it. More than one purchase is more than one store
  // sheet, so tipOneSheet(store, cents) gives the largest tip not above cents
  // that ONE sheet covers: what the apps offer.
  function tipPlan(store, cents) {
    const k = skus(store); const max = GifOS.storeSkus && GifOS.storeSkus.tipMaxCents;
    if (!k || !k.tips) return { ok: false, why: 'no-table', cents: 0, purchases: [] };
    if (!intS(cents) || cents <= 0 || cents % 100 !== 0) return { ok: false, why: 'whole-dollars', cents: 0, purchases: [] };
    if (!intS(max) || cents > max) return { ok: false, why: 'over-max', cents: 0, purchases: [], max: max };
    const q = intS(k.tipMaxQuantity) && k.tipMaxQuantity > 0 ? k.tipMaxQuantity : 1;
    const points = Object.keys(k.tips).map(Number).filter((c) => intS(c) && c > 0).sort((a, b) => b - a);
    const purchases = []; let left = cents;
    for (const c of points) {
      let n = Math.floor(left / c);
      while (n > 0) { const take = Math.min(n, q); purchases.push({ product: k.tips[String(c)], cents: c, quantity: take }); n -= take; left -= take * c; }
    }
    if (left !== 0) return { ok: false, why: 'no-products', cents: 0, purchases: [] };
    return { ok: true, cents, purchases };
  }
  // tipSingle(store, cents) -> {product, cents, quantity} | null: the tip as
  // ONE purchase (one product, a quantity within the cap), the largest price
  // point first. $25 where the cap is 10 is 5 x $5 even though the greedy
  // plan would be $20 + $5.
  function tipSingle(store, cents) {
    const k = skus(store); const max = GifOS.storeSkus && GifOS.storeSkus.tipMaxCents;
    if (!k || !k.tips || !intS(cents) || cents <= 0 || cents % 100 !== 0 || !intS(max) || cents > max) return null;
    const q = intS(k.tipMaxQuantity) && k.tipMaxQuantity > 0 ? k.tipMaxQuantity : 1;
    const points = Object.keys(k.tips).map(Number).filter((c) => intS(c) && c > 0).sort((a, b) => b - a);
    for (const c of points) if (cents % c === 0 && cents / c <= q) return { product: k.tips[String(c)], cents: c, quantity: cents / c };
    return null;
  }
  function tipOneSheet(store, cents) {
    const max = GifOS.storeSkus && GifOS.storeSkus.tipMaxCents;
    if (!intS(cents) || !intS(max)) return 0;
    for (let c = Math.min(cents - (cents % 100), max); c > 0; c -= 100) if (tipSingle(store, c)) return c;
    return 0;
  }
  const hexOf = async (text, n) => {
    const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', utf8(text)));
    let h = ''; for (let i = 0; i < n; i++) h += d[i].toString(16).padStart(2, '0');
    return h;
  };
  // storeSubId('play', purchaseToken) -> 'G-' + 24 hex; storeSubId('appstore',
  // originalTransactionId) -> 'A-' + that id. The id a license and ticket name.
  async function storeSubId(store, ref) {
    if (store === 'play') return typeof ref === 'string' && ref.length >= 16 && ref.length <= 2048 ? 'G-' + (await hexOf('gifos-play-sub:' + ref, 12)) : null;
    if (store === 'appstore') return /^[0-9]{6,24}$/.test(String(ref)) ? 'A-' + String(ref) : null;
    return null;
  }
  // storeOrderId(store, ref) -> a pass's `order` in PayPal's shape: Google's
  // order id (GPA.1234-…) with its punctuation dropped, or 'APPLE' + the
  // transaction id. One purchase, one order, one pass.
  function storeOrderId(store, ref) {
    const s = String(ref || '');
    const o = store === 'play' ? s.toUpperCase().replace(/[^A-Z0-9]/g, '') : store === 'appstore' && /^[0-9]{1,30}$/.test(s) ? 'APPLE' + s.padStart(8, '0') : '';
    return (store === 'play' ? /^GPA[0-9]{7,37}$/.test(o) : true) && ORDER_ID_RE.test(o) ? o : null;
  }
  // The App Store ties a purchase to its buyer with a UUID (appAccountToken);
  // Google takes the key itself. accountUuid(buyerKey) is that UUID: the
  // first 16 bytes of a hash of the key, so the payment service can check
  // that the transaction was bought for the key that asks.
  async function accountUuid(buyerKey) {
    const h = await hexOf('gifos-store-account:' + String(buyerKey), 16);
    return (h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32)).toLowerCase();
  }

  // ---- THE ROOM ACL (the relay's, docs/relay-lockdown.md "Meeting size: who decides") -----------------------------
  // Nathan 2026-11-24: "the relay should store per room the very simple ACL ... as people with creds join they enrich
  // the meeting with better acl. doesnt matter if they leave, that acl can last as long as the room lasts" and "The relay
  // keeps the list of all permissions granted, NOT the ephemeral plans. THE PERMISSIONS. ORish." and "the $1 pass does
  // indeed remove the room people limit for everyone."
  // A room's ACL is the OR of the ROOM-scoped line items of every meeting right verified in it: the largest roomLimit
  // (null, no limit, beats any number), and any room-scoped flag. Holder-scoped items (capture, admitAtFullDoor, the
  // meeting count...) are rights of their holder and never enter the room's ACL. Compact, so it rides relay attachments:
  // {l: roomLimit (null = no limit), f: bit set over ACL_FLAGS, s: when the room got its current limit (ms), c: the
  // credential id (credId) of the HOST right that first put a host-scoped flag in (so Report can name it, and GifOS
  // revoke it)}. No ACL at all is the DEFAULTS. Only the relay decides by it; anyone in the room may READ it (the
  // License view: aclView; the receiver-side Stage blur: aclHas).
  // THE SCOPE OF EACH LINE ITEM: 'room' = once anyone in the room shows it, the room has it; 'host' = the room has it
  // once the room's HOST shows it (the same presentation proves this room's host key; Nathan 2026-11-25: "it only
  // applies to rooms that the license owner hosts, otherwise an admin who is expecting their stage to be blurry may
  // suddenly have their stage cleared"); 'holder' = only its holder, never the room.
  const ACL_SCOPE = Object.freeze({ roomLimit: 'room', admitAtFullDoor: 'holder', captureOpenRoom: 'holder', storage: 'holder', clearWithoutPassword: 'holder',
    clearStageInAdminRoom: 'host', turnVideoLinks: 'holder', meetings: 'holder', agentHost: 'holder', overflow: 'holder', explicitBlockOff: 'holder',
    careRole: 'holder', staffId: 'holder', staffName: 'holder', idleLockMin: 'holder',
    // care monitoring rooms: a room whose host's standing camera watches it records only when that host shows monitorRecord
    standingCamera: 'host', monitorRecord: 'host',
    // care device words: what the holder's own device does (its check's default, its camera's rules): never the room's
    explicitOffStanding: 'holder', stillMin: 'holder', shiftAudioDays: 'holder', alarmAck: 'holder', alarmRingDark: 'holder', ringTier: 'holder', pauseMin: 'holder' });
  // The room's flags (room- and host-scoped), in bit order (a new one is appended, never reordered).
  const ACL_FLAGS = Object.freeze(Object.keys(ACL_SCOPE).filter((k) => ACL_SCOPE[k] !== 'holder' && k !== 'roomLimit'));
  const aclSame = (a, n) => !!a && n.l === a.l && n.f === (a.f | 0);
  const credOk = (c) => typeof c === 'string' && CID_RE.test(c);   // a meeting right's cid (credId), never a raw id
  // aclClean(acl): an ACL whose c is not a cid (a room alive across the ticket shape A deploy held {subId, pid}) loses it
  const aclClean = (acl) => { if (!acl || !('c' in acl) || credOk(acl.c)) return acl; const n = Object.assign({}, acl); delete n.c; return n; };
  // aclAdd(acl, grants, at, by) -> the ACL with a right's line items for the room ORed in (the same object when nothing
  // is new). at: now (ms), kept as the ACL's `s` when its limit changes. by: {host: true} only when the presenter
  // proved THIS room's host key with it (else host-scoped items add nothing), cred: the right's credId.
  function aclAdd(acl, grants, at, by) {
    acl = aclClean(acl);
    const x = grantsOk(grants);
    if (!x) return acl || null;
    const host = !!by && by.host === true;
    const a = acl || { l: DEFAULTS.roomLimit, f: 0 };
    let f = a.f | 0;
    ACL_FLAGS.forEach((k, i) => { if (x[k] === true && (ACL_SCOPE[k] === 'room' || host)) f |= (1 << i); });
    const n = { l: a.l === null || x.roomLimit === null ? null : Math.max(a.l | 0, x.roomLimit, DEFAULTS.roomLimit), f };
    if (aclSame(acl, n)) return acl;
    n.s = acl && n.l === acl.l && acl.s ? acl.s : (+at || 0);
    if (acl && credOk(acl.c)) n.c = acl.c;
    else if (f !== (a.f | 0) && host && credOk(by.cred)) n.c = by.cred;
    return n;
  }
  // aclJoin(a, b) -> the union of two ACLs (a itself when b adds nothing; null when both are none).
  function aclJoin(a, b) {
    a = aclClean(a); b = aclClean(b);
    if (!b) return a || null;
    if (!a) return b;
    const n = { l: a.l === null || b.l === null ? null : Math.max(a.l | 0, b.l | 0), f: (a.f | 0) | (b.f | 0) };
    if (aclSame(a, n)) return a;
    n.s = n.l === a.l ? a.s || 0 : b.s || 0;   // since: from the side that holds the limit now
    const c = credOk(a.c) ? a.c : credOk(b.c) ? b.c : null;
    if (c) n.c = c;
    return n;
  }
  // aclFromSay(m) -> the ACL a page heard from the relay ({t:'acl'} or joined.acl: l 0 = no limit, f, s, c), or null.
  function aclFromSay(m) {
    if (!m || !Number.isInteger(m.l) || m.l < 0) return null;
    const acl = { l: m.l === 0 ? null : m.l, f: Number.isInteger(m.f) && m.f > 0 ? m.f : 0 };
    if (Number.isInteger(m.s) && m.s > 0) acl.s = m.s;
    if (credOk(m.c)) acl.c = m.c;
    return acl;
  }
  // aclLimit(acl) -> the room's people limit from its ACL: a number, or null (no limit). No ACL: the DEFAULTS' limit.
  const aclLimit = (acl) => (acl ? (acl.l === null ? null : Math.max(acl.l | 0, DEFAULTS.roomLimit)) : DEFAULTS.roomLimit);
  // aclView(acl) -> what the License view shows: the permissions the room holds, never a plan, a name or a ticket:
  // {limit (null = no people limit), none (no permission shown yet: the default rule applies), since (ms, or null)}.
  // clearStage: the room's host showed clearStageInAdminRoom (viewers may tap the Stage clear with no room password).
  const aclView = (acl) => ({ limit: aclLimit(acl), none: !acl || (acl.l !== null && (acl.l | 0) <= DEFAULTS.roomLimit && !(acl.f | 0)), since: acl && acl.s ? acl.s : null, clearStage: aclHas(acl, 'clearStageInAdminRoom') });
  // aclHas(acl, item) -> whether the room holds a room-scoped flag (a holder-scoped word is never the room's).
  const aclHas = (acl, item) => !!acl && ACL_FLAGS.indexOf(item) >= 0 && ((acl.f | 0) & (1 << ACL_FLAGS.indexOf(item))) !== 0;

  GifOS.sub = {
    ACL_FLAGS, ACL_SCOPE, aclAdd, aclJoin, aclLimit, aclHas, aclView, aclFromSay,
    TIERS, TIER_IDS, PERIODS, NEGOTIATED, ADDONS, usd, covers, upgradeOk, upgradeCharge, APP_TIERS, tiersSoldIn, tiersListed, GRANT_APPS, GRANT_LABELS, grantLabels, FREE, TEXT, PEOPLE_LIMIT, LICENSE_KIND, SELLER, KEY_RE, edKeyOk, edKeyWeak, edSigWeak, edVerify, SUB_ID_RE, ASK_WINDOW_S,
    FREE_PLAN, FREE_LIMIT, PLANS, PLAN_IDS, PRODUCT_IDS, presetOf, isPlan, isPaid,
    checkLicense, verifyLicense, rightsOf, storageAfterLapse, proofMessage, verifyProof, askMessage, askFresh, devMessage, devOf, careAuditMessage,
    admission, roomContext, doorContext, roomTierOf, clearNoPwRight, xoffNonce, xblkOffRight, credId, doorVerdict, doorProofOk,
    TICKET_KIND, GRANT_TICKET_FIELDS, CID_RE, grantTicketMessage, TICKET_S, RENEW_EVERY_S, meetingTag, checkTicket, verifyTicket, ticketRights,
    PASS_KIND, passSeconds, PASS_PLAN, PASS_PRICE, PASS_VALUE, ORDER_ID_RE, PASS_ID_RE, passMessage, checkPass, passLive, passEnd, verifyPass, recoveryKeyOk,
    passStart, passRights, meetingRight, heldRights, rank, rightsJson, rightsFace, offerPrices, heldCredential, CRED_ID_RE,
    CARE_ROLES, CARE_MAY, CARE_IDLE_MIN, careOf, careMay, careProofMessage,
    ROOM_LIMIT_MAX, MEETINGS_MAX, AGENT_HOST_MAX, OVERFLOWS, GRANT_WORDS, OPTIONAL_WORDS, LEGACY_WORDS, DEFAULTS, effective, grantsOk, parseGrantList, parseWords, grantsRights, ownTicketGrants, fullFreeWords, PASS_PRESETS, presetPass, DEVICE_WORDS, deviceOf, revokedSet, rightRevoked, captureRight, captureTicket,
    PASS_REC_RE, passRecId, passChain,
    WALLET_KIND, walletOk,
    CRED_KIND, credentialOk, credentialFiles, credentialFromFiles, walletFromFiles,
    PASS_VIAS, STORE_IDS, storeProduct, storeSku, tipPlan, tipSingle, tipOneSheet, storeSubId, storeOrderId, accountUuid,
  };
})(typeof window !== 'undefined' ? window : globalThis);
