/*
 * GifOS embed: put a live GifOS Broadcast in any web page.
 *
 *   <script src="https://gifos.app/embed.js" data-room="ROOM" data-verifier="VERIFIER" data-title="My show"></script>
 *
 * Your hosted broadcast's viewer link is https://gifos.app/cast#room=ROOM&v=VERIFIER
 * (or the older https://gifos.app/cast/ROOM/VERIFIER): data-room is ROOM and
 * data-verifier is VERIFIER (or put the whole link in data-room); data-verifier
 * is optional (a public majority-rules meeting has none). The
 * player plays only while the room is hosted right now (its host, or the
 * subscriber who took charge of an open room, is in it); until then it shows
 * a card and plays nothing, and starts by itself. The script puts a 16:9 player
 * right where the tag is. The plain form, with no script:
 *
 *   <iframe src="https://gifos.app/embed#room=ROOM&v=VERIFIER" style="width:100%;aspect-ratio:16/9;border:0"
 *     allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="GifOS Broadcast"></iframe>
 *
 * Viewers watch with no camera or microphone, and the video stays blurred
 * until they type the room password inside the player (your page never sees
 * it). There is no way to put the password in this snippet, the address or a
 * query: a page with an embed cannot be shown to be protected.
 * data-controls picks the player's controls (volume, mute, captions, audioonly, tabs, inset, fullscreen, pip, chat,
 * transcript, reactions, names, watch; default volume,audioonly,fullscreen,pip,chat,transcript,reactions,names,watch). The info button always shows.
 * data-debug="1" (off unless you set it) records the player's own debug trace on the viewer's device and adds a "Download debug log"
 * button to the info panel; nothing is sent anywhere, the viewer presses it.
 */
(function () {
  var s = document.currentScript;
  if (!s || !s.parentNode) return;
  var raw = String(s.getAttribute('data-room') || '').trim();
  var ver = String(s.getAttribute('data-verifier') || '').trim();
  // A whole viewer link in data-room: /cast#room=ROOM&v=VERIFIER, or /cast/ROOM/VERIFIER.
  // THE ROOM-NAME RULE is js/core/link.js and lives only there: this script (it runs on other people's pages) cuts the name
  // out of a pasted link, percent-decoding it, and hands it to the player, whose own page reads it with that module and
  // shows "name" when it is no room.
  function dec(x) { try { return decodeURIComponent(x); } catch (e) { return x; } }
  var link = raw.match(/\/cast\/([^\/?#]+)(?:\/([a-f0-9]{16,64}))?\/?(?:[?#].*)?$/i)
    || raw.match(/\/cast\/?#(?:.*&)?room=([^&]+)(?:&(?:.*&)?v=([a-f0-9]{16,64}))?(?:&.*)?$/i);
  if (link) { raw = dec(link[1]); ver = ver || link[2] || ''; }
  var m = raw ? [raw, raw, ver] : null;
  var origin = 'https://gifos.app';
  try { origin = new URL(s.src, location.href).origin; } catch (e) {}
  var box = document.createElement('div');
  box.className = 'gifos-embed';
  box.style.cssText = 'position:relative;width:100%;max-width:100%;aspect-ratio:16/9;background:#000;overflow:hidden';
  if (!('aspectRatio' in box.style)) { box.style.height = '0'; box.style.paddingTop = '56.25%'; }
  if (!m) {
    box.style.cssText += ';color:#eee;font:14px system-ui,sans-serif;display:flex;align-items:center;justify-content:center';
    box.textContent = 'GifOS embed: data-room should name your broadcast (the ROOM in gifos.app/cast#room=ROOM&v=VERIFIER).';
    s.parentNode.insertBefore(box, s.nextSibling);
    return;
  }
  var title = String(s.getAttribute('data-title') || '').slice(0, 80);
  // data-controls is optional. Only letters and commas reach the frame. Absent means the player uses its default.
  var controlsAttr = s.getAttribute('data-controls');
  var controlsQs = controlsAttr == null ? '' : '&controls=' + String(controlsAttr).toLowerCase().replace(/[^a-z,]/g, '');
  // No verifier is an open-floor room: the player decides live whether it is hosted (one place for that rule).
  var debugQs = /^(1|on|true)$/i.test(String(s.getAttribute('data-debug') || '')) ? '&debug=1' : '';
  var hash = '#room=' + encodeURIComponent(m[1]) + (m[2] ? '&v=' + m[2].toLowerCase() : '')
    + (title ? '&title=' + encodeURIComponent(title) : '') + controlsQs + debugQs;
  var f = document.createElement('iframe');
  f.src = origin + '/embed' + hash;
  f.title = title || 'GifOS Broadcast';
  f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');   // never camera or microphone: a viewer brings no media
  f.setAttribute('allowfullscreen', '');
  f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  f.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;border:0';
  box.appendChild(f);
  s.parentNode.insertBefore(box, s.nextSibling);
})();
