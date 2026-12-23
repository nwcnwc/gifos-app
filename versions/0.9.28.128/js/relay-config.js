/*
 * relay-config.js — Where the GifOS relay lives.
 *
 * The relay is a greeter and a door. It hands a newcomer the sealed addresses
 * of the room's greeters, and it carries sealed first-contact signaling so
 * browsers can connect directly, peer-to-peer. It never carries room traffic:
 * app state, media, chat and the App GIF all ride the room's WebRTC mesh.
 *
 * Production relay: deployed from relay/ with `wrangler deploy` and mapped to
 * the branded domain below.
 *
 * For local testing you can override without editing this file:
 *   localStorage.setItem('gifos_relay', 'ws://127.0.0.1:8790');
 */
window.GIFOS_RELAY = window.GifOS.env.relay;   // js/site-env.js: this site's relay

// WHICH STORED ADDRESS COUNTS. On this site's own host (GifOS.env.host and its subdomains) the address in gifos_relay counts
// only when Settings → Your own connection wrote it: Settings writes the same
// address to gifos_relay_chosen, and nothing else does. An address left there
// by a test harness or an older page is ignored, so a dead one can never hold
// a join at the door. A local test site (any other host) reads gifos_relay as
// before. ?relay= in the page's own link is read by the page and wins over both.
window.GIFOS_relayProd = function (host) {
  try { return window.GifOS.env.onSite(host == null ? window.location.hostname : host); } catch (e) { return false; }
};
window.GIFOS_storedRelay = function () {
  try {
    const v = window.localStorage.getItem('gifos_relay') || '';
    if (!v || !window.GIFOS_relayProd()) return v;
    return window.localStorage.getItem('gifos_relay_chosen') === v ? v : '';
  } catch (e) { return ''; }
};
// A relay other than the standard one that has not answered after this many
// connects is left for the standard one (run.html relayConnectFailed).
window.GIFOS_RELAY_FALLBACK_FAILS = 2;

// The relay's ADDRESS-ATTESTATION public keys, as
// { kid: base64 raw Ed25519 public key }, where
// kid is the first 16 hex chars of SHA-256 over the raw key bytes. A meeting
// marks a participant's address "verified by GifOS" only when it carries
// a statement signed by one of these keys. Empty: every address shows as
// reported by the participant's own device, exactly as before. A fork
// running its own relay lists its own key here. Keys set before this file
// runs (a local test relay) are kept.
window.GIFOS_RELAY_ATTEST_KEYS = Object.assign({
}, window.GIFOS_RELAY_ATTEST_KEYS || {});

// The relay's JOIN CHECK (relay lockdown): the Cloudflare Turnstile SITE key
// (public, not a secret) of the widget whose secret the relay holds as
// TURNSTILE_SECRET. Empty: the page answers the relay's proof of work
// instead. A test page sets it first (or localStorage 'gifos_turnstile_sitekey').
window.GIFOS_TURNSTILE_SITEKEY = window.GIFOS_TURNSTILE_SITEKEY || '';

// START THE JOIN TICKET WHILE THE PAGE LOADS (js/gifos-net.js warmTicket). The first ask and the proof of work run beside the
// remaining scripts instead of after the last one. Inputs are all in the link and this device: the room, the relay, the device tag the
// relay sees. The meeting asks for the same ticket when it joins and takes this one over; a different room, relay or tag than guessed
// only means it mints its own, as before. Embeds, bot sessions and app rooms start nothing.
(function () {
  'use strict';
  try {
    const G = window.GifOS, net = G && G.net, LINKS = G && G.link;
    if (!net || !net.warmTicket || !net.deriveMeet || !LINKS || !window.crypto || !window.crypto.subtle) return;
    if (window.location.protocol === 'about:') return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    if ((params.get('mb') === '1' && params.get('bot') === '1') || /\/embed(\.html)?$/.test(window.location.pathname)) return;
    const link = LINKS.read(window.location.pathname, '', window.location.hash);
    if (!link || !link.room || link.code || link.cast) return;
    let relay = params.get('relay') || '';
    if (!relay) relay = window.GIFOS_storedRelay() || '';
    relay = String(relay || window.GIFOS_RELAY || '').replace(/\/+$/, '');
    if (!/^wss?:\/\//i.test(relay)) return;
    // the device id the meeting reads (meeting.js deviceId): minted here the same way when this device has none yet
    let dev = '';
    try {
      dev = window.localStorage.getItem('gifos_vdev') || '';
      if (!dev) { dev = ('d_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6)).slice(0, 16); window.localStorage.setItem('gifos_vdev', dev); }
    } catch (e) { return; }
    const av = link.v || null;
    Promise.all([net.deriveMeet(link.room, av, ''), net.sha256hex('gifos-dev|' + link.room + '|' + (av || '') + '|' + dev)])
      .then(([d, dh]) => { net.warmTicket({ relayBase: relay, sid: d.sid, dev: String(dh).slice(0, 16) }); })
      .catch(() => {});
  } catch (e) { /* the meeting starts its own ticket */ }
})();
