/*
 * GifOS Core: the meeting page's surface (meet.html). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 *
 * The meeting page hosts the signed core, the browser media plane and the meeting's view part (js/core/view/view.js,
 * one part for the meeting and the broadcast page). This file names the surface; it decides no rule of the meeting.
 * Layer: Views.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  GifOS.viewSurface = { name: 'meet', page: 'meet.html', rows: true };   // rows: this surface draws the Rows' comfy tiles (js/core/view/views.js)
  // The care environment (GifOS.env.care, baked into that site only) warns when a room name looks like it names a patient
  // (js/care-names.js). The public page never loads it.
  try {
    if (GifOS.env && GifOS.env.care && root.document && !GifOS.careNames) {
      var s = root.document.createElement('script');
      s.src = 'js/care-names.js';
      root.document.head.appendChild(s);
    }
  } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
