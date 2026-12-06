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
 * data-expand="meeting" (off unless you set it) adds a "Participate" button: a viewer takes part in your meeting right in the
 * player, as themselves, with the microphone and camera off until they turn them on, and "Just watch" takes them back to watching.
 * The script then lets the player ask for the microphone and camera, and makes the player taller while someone is in the
 * meeting (on a phone it fills the screen). With the plain iframe, add allow="camera; microphone; autoplay; fullscreen;
 * picture-in-picture" yourself; without it a viewer still joins to listen and chat.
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
  var expand = String(s.getAttribute('data-expand') || '').toLowerCase() === 'meeting';
  var hash = '#room=' + encodeURIComponent(m[1]) + (m[2] ? '&v=' + m[2].toLowerCase() : '')
    + (title ? '&title=' + encodeURIComponent(title) : '') + controlsQs + debugQs + (expand ? '&expand=meeting' : '');
  var f = document.createElement('iframe');
  f.src = origin + '/embed' + hash;
  f.title = title || 'GifOS Broadcast';
  // A viewer brings no media: camera and microphone only where the page owner lets viewers join the meeting.
  f.setAttribute('allow', expand ? 'camera; microphone; autoplay; fullscreen; picture-in-picture' : 'autoplay; fullscreen; picture-in-picture');
  f.setAttribute('allowfullscreen', '');
  f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  f.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;border:0';
  box.appendChild(f);
  s.parentNode.insertBefore(box, s.nextSibling);
  if (!expand) return;
  // IN THE MEETING the player grows: taller on a wide screen, the whole screen on a phone, and back on Just watch. Only this
  // player's own frame is listened to, and all it can say is which of the two it is.
  var rest = box.style.cssText;
  window.addEventListener('message', function (e) {
    if (e.source !== f.contentWindow || e.origin !== origin) return;
    var d = e.data;
    if (!d || d.gifos !== 'embed') return;
    if (d.mode === 'meeting') {
      if (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) {
        box.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;max-width:none;aspect-ratio:auto;padding:0;z-index:2147483646;background:#000;overflow:hidden';
      } else {
        var w = box.getBoundingClientRect().width;
        var h = Math.round(Math.max(w * 9 / 16, Math.min(window.innerHeight * 0.85, Math.max(w * 0.75, 480))));
        box.style.cssText = rest + ';aspect-ratio:auto;height:' + h + 'px;padding-top:0';
      }
    } else if (d.mode === 'viewer') {
      box.style.cssText = rest;
    }
  });
})();
