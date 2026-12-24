/*
 * site-env.js: THIS SITE'S ENVIRONMENT (GifOS.env). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Core (loaded right after js/core/link.js, before every script that reads it).
 *
 * Every address this site and its core reach, and the names and keys they trust, in one record: the site's origin, its
 * relay, TURN, pay, Doorbell, files, models, proxy and TV services, the support address, the core signer and its key, and
 * the pay key, the features it offers and whether it is a care organization's site (care). Nothing else in js/ names a
 * host of its own. One codebase serves the public site and a site of its own for
 * an organization: this file is baked at deploy from that site's environment, like js/build.js. The copy committed here
 * is the public site's (gifos.app). Do not edit by hand.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  var env = {
    "name": "public",
    "origin": "https://gifos.app",
    "host": "gifos.app",
    "relay": "wss://relay.gifos.app",
    "turn": "https://turn.gifos.app",
    "pay": "https://pay.gifos.app",
    "bell": "https://bell.gifos.app",
    "files": "https://files.gifos.app",
    "models": "https://models.gifos.app",
    "corsProxy": "https://cors-proxy.gifos.app",
    "tv": "https://gifos.tv",
    "support": "support@gifos.app",
    "signer": "gifos.app",
    "signerKey": "0Kv26DhQ3tTeGGjTjIAViSWlAgkXYM8xPxZu+AObDKY=",
    "payKey": "WRwI2n/ztCDo6EsFAHfj0AVc1K2/GywGvNOfaEHW150=",
    "features": {
      "tv": true,
      "library": true,
      "corsProxy": true,
      "store": true
    },
    "care": false
  };
  // onSite(host): this site's own host or one of its subdomains (its relay, mirrors and theme hosts).
  env.onSite = function (host) {
    var h = String(host == null ? '' : host).toLowerCase();
    return h === env.host || h.slice(-(env.host.length + 1)) === '.' + env.host;
  };
  Object.freeze(env.features);
  GifOS.env = Object.freeze(env);
  if (typeof module === 'object' && module && module.exports) module.exports = GifOS.env;   // required where there is no page
})(typeof window !== 'undefined' ? window : globalThis);
