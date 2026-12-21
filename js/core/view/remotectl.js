/*
 * GifOS Core: part "view" for remotectl.html (Remote Control). Copyright (c) 2026 Crowd Concepts, Inc. All rights reserved.
 * Layer: Views
 *
 * The session is an ordinary two-seat meeting between one person's phone and their home computer, on the same signed
 * core and browser media plane as the meeting page. This file is its view: it keeps the view contract with the core
 * (js/core/view/kit.js) and hands the running end (js/remotectl/home.js or js/remotectl/phone.js) the core's Remote
 * Control routes only:
 *   model.rc.seats()     the other seats present; rc.linked(id) its channel is authenticated and open; rc.isHost(id)
 *                        it proved this room's host key (the phone's own home)
 *   model.rc.tracks(id)  that seat's live received tracks (the phone: the home picture and sound; the home: the phone's
 *                        mic and camera)
 *   model.rc.buffered()  the channel's unsent bytes (the input wire merges moves while it is busy)
 *   act.rcSend(id, m) / act.rcListen   frames {k:'rc'} to one seat, on its authenticated channel
 *   act.rcSurface()      this core runs Remote Control: every sender carries nothing but to the proven seat (act.rcProven),
 *                        and the session room's received sound never plays here (the ends play what they choose)
 *   act.voiceIn / act.cameraIn / act.shareIn   this end's own voice, camera and screen, carried as the seat's
 * Nothing here decides a rule of the meeting.
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  var K = GifOS.viewKit;
  if (!K || !GifOS.core || !(GifOS.coreParts || {}).core) return;

  function part(L) {
    // The meeting's Stage strip has no place here either: it paints into a detached element (declared in setup as the strip's
    // area), never the page's #stagefeed (the phone shows the home picture there).
    var H = K.host(L);
    var C = H.C, B = H.B;   // B: the link's paint bus
    // The meeting's own tiles have no place on this page: a detached tile keeps the media plane's bindings working.
    H.fn('makeTile', function (id, name, isMe) {
      var tile = document.createElement('div'), video = document.createElement('video');
      video.autoplay = true; video.playsInline = true; video.muted = true;
      C.act.sink(tile, { role: 'tile', id: id, parts: { tile: tile, video: video, label: document.createElement('span'), avatar: document.createElement('div'), chips: document.createElement('div'), cap: document.createElement('div'), modbar: isMe ? null : document.createElement('div'), voteBtn: isMe ? null : document.createElement('button') } });   // the meeting keeps it on the person's record
    });
    H.fn('replaceAddress', function () {});   // the session's address is this page's own
    var routes = {
      seats: function () { return C.model.rc.seats(); },
      linked: function (id) { return C.model.rc.linked(id); },
      isHost: function (id) { return C.model.rc.isHost(id); },
      tracks: function (id) { return C.model.rc.tracks(id); },
      buffered: function (id) { return C.model.rc.buffered(id); },
      send: function (id, m) { return C.act.rcSend(id, m); },
      listen: function (fn) { C.act.rcListen(fn); },
      proven: function (pid) { return C.act.rcProven(pid); },   // false: that seat's channel changed since its proof
      voiceIn: function (t) { return C.act.voiceIn(t); },
      cameraIn: function (t, blur) { return C.act.cameraIn(t, blur); },
      shareIn: function (s) { return C.act.shareIn(s); },
      myId: function () { return C.model.me.myId(); },
    };
    var names = H.finish();
    return {
      names: names,
      // this core runs the Remote Control surface: its media rule (only the proven seat gets anything) holds from now on
      setup: function () { C.act.rcSurface(); var area = document.createElement('div'); C.act.sink(area, { role: 'strip', id: 'area' }); B.on('media.strip', K.stageTile(C, area, names)); if (GifOS.rcEnd && GifOS.rcEnd.attach) GifOS.rcEnd.attach(routes); },
    };
  }

  K.part(part);
})(typeof window !== 'undefined' ? window : globalThis);
