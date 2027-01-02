// Build the published surface pages (run.html, meet.html, cast.html): their scripts bundled and minified.
//
// Each page gets bundles named after it (js/<name>.bundle.js, js/<name>.lobby.js, js/<page>.inline-N.js.map; below,
// "run" stands for the name). meet.html and cast.html load the same scripts but for their surface (js/core/view/meet.js,
// cast.js: the last tag of each page). That one tag stays as it is, so the two pages share the meeting's bundles
// (name "meet").
//
//   node .github/scripts/bundle/bundle.mjs <site dir> [--sw] [--keep-inline]
//
// run.html loads about a hundred small scripts with `defer`, and most of the page itself is inline script. On a
// phone on a slow link the lobby waited on all of it. A published copy of the site therefore ships:
//  - js/run.bundle.js: every deferred script, joined and minified, in page order. A visit with a room in its address
//    (a meeting link, an app) loads just this, with the page.
//  - js/run.lobby.js: the scripts the lobby needs (run.html lists them first), joined and minified. A bare visit
//    (/meet: run.html with no room in its address) loads this with the page, and run.bundle.js right after the
//    lobby has started; the bundle then skips the scripts the lobby bundle already ran. "Start a call" opens the
//    meeting's address, which finds run.bundle.js already in the cache.
//  - run.html's own inline scripts minified in place, the page without its comments, and the stylesheets the pages link without their comments and
//    spacing (unless --keep-inline).
// A page that also marks where the JOIN's scripts end (meet.html, cast.html) is cut in three instead: js/<name>.lobby.js
// (the lobby's scripts), js/<name>.join.js (from there to the join's end mark: what joining a call and hearing it
// needs) and js/<name>.after.js (the rest). A visit with a room loads the first two with the page; a bare visit loads
// the lobby bundle with the page and the join bundle right after the lobby has started (as above). The after bundle
// loads without anything waiting for it: on a bare visit right after the join bundle; on a visit with a room once the
// call's first sound has arrived (GifOS.bgq.sound: on a slow link the join's bytes and the first voice go first), or at
// once when a person asks for something in it, or after BGQ_ALONE_MS with no sound (alone in the room), and at once on a bodycam (its recorder is in it)
// and in a Monitor wall's room (what tells the wall about the room is in it). Code that needs
// an after script before it has come asks GifOS.after (js/core/host.js). A failed after bundle is loaded again (with
// backoff, then every AFTER_RETRY_MS) and is never a missing unit: it cannot hold or end a join.
// A page whose every visit carries its room (remotectl.html) has no lobby of its own: its join mark comes right below the
// lobby mark (nothing between them) and it is cut in two, js/<name>.bundle.js (the shell: everything above the marks,
// loaded with the page on every visit) and js/<name>.after.js (the rest, loaded as above).
// Each file gets a source map. The files in the repo stay as they are (development and tests use them directly);
// this runs on a staged copy only: at deploy (dist/) and when a release snapshot is cut (versions/<x.y.z>/).
//
// The bundles keep what the separate files had:
//  - the same order. All of them are deferred, so they ran in page order after parsing; the bundle runs them in
//    page order, all in one go. The lobby's scripts come first in run.html, so lobby bundle + bundle is page order too.
//  - the same globals. Each file is minified on its own (no names are shared or renamed across files), and every
//    file is checked to declare nothing at its top level (each is a closure that writes its globals explicitly).
//    Inline scripts keep their top-level names (a classic script's top level is never renamed).
//  - the same isolation. A file that throws stops only itself: each runs in its own try block and its error is
//    reported to the page as a normal error event.
//  - document.currentScript. The bundles sit in js/ beside the files, so a file that resolves paths from its own
//    address still finds them.
//  - the browser floor. A file written in ES5 (the preflight, which must run on browsers too old to meet) stays
//    ES5; everything else is never written in newer syntax than ES2017, the language the files use.
//  - the load-completeness gate. Both bundles are this site's own scripts, so a failed one is a missing unit and
//    is loaded again (a script that already ran is never run twice); on a bare visit the gate holds any join until
//    the bundle has run (__gifosLoadGate.pending).
//
// There is one published page path: the bundles (no unbundled switch since 2026-11-13; the loader's comment lists the bundled
// files, in page order, for the gate's page checks: gifos test/gate2/node/lib/page-scripts.js).
// --sw also lists both bundles in sw.js's offline shell.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const acorn = require('acorn');

const args = process.argv.slice(2);
const SITE = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
const PAGES = [['run.html', 'run'], ['meet.html', 'meet'], ['cast.html', 'meet'], ['remotectl.html', 'remotectl']];
const SURFACE = /^js\/core\/view\/(meet|cast|remotectl)\.js$/;   // a page's own surface: kept as its own tag, never bundled
const TAG = /<script src="(js\/[A-Za-z0-9_\-/.]+\.js)" defer><\/script>/g;
// Each page lists the lobby's scripts first and marks where they end: everything the page reads from the moment it
// starts until the lobby (or the app) is on screen, the scripts those read while they load, and the small ones that
// only set page-wide values. A script below the mark is only late for the lobby, never missing: a join waits for the
// rest bundle. The order is the page's own, so the bundles run the scripts in exactly the order the repo page does.
const MARK = "<!-- the lobby's scripts end here -->";
// The join's end mark (optional, below MARK): the scripts above it are everything a call link needs to join and hear the
// call; the ones below run when the after bundle arrives and never hold the join.
const JOIN_MARK = "<!-- the join's scripts end here -->";
const AFTER_BACKOFF = [400, 1200, 2400], AFTER_RETRY_MS = 10000, ALONE_MS = 30000;   // ALONE_MS: timings.json BGQ_ALONE_MS when the page has no table

// A file may be joined only if it declares nothing at its top level and is not a strict-mode file: inside the
// bundle a top-level let/const/class/function would change scope and a 'use strict' prologue would stop being one.
function check(file, src) {
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  const bad = [];
  for (const s of ast.body) {
    if (s.directive === 'use strict') bad.push("a top-level 'use strict'");
    else if (s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') bad.push('top-level ' + s.type + ' ' + s.id.name);
    else if (s.type === 'VariableDeclaration' && s.kind !== 'var') bad.push('top-level ' + s.kind);
  }
  if (bad.length) throw new Error(file + ' cannot be bundled: ' + bad.join(', ') + '. Wrap the file in a closure.');
}

// The page's own comments are for whoever reads the source: the published copy ships none (run.html carried 9 KB of them).
// What stands inside a script, a style, a textarea, a title or a template is its text, not the page's comment, and stays. So
// does a comment that names a licence or starts with "!" (the mark the minifiers keep).
function uncomment(html) {
  return html.replace(/<(script|style|textarea|title|template)\b[\s\S]*?<\/\1\s*>|<!--([\s\S]*?)-->/gi, (all, tag, text) => (tag || /^!|licen[cs]e|copyright|SPDX/i.test(text) ? all : ''));
}
// Minify one script. ES5 source stays ES5 (the minifier would otherwise use template strings and the like); other
// source is written as ES2017 at most (shorter forms such as ?. ?? ||= would quietly raise the browser floor).
// A raw control character inside a string is legal but invisible to text tools: it is written as an escape.
function minify(src, sourcefile) {
  let r;
  try { r = esbuild.transformSync(src, { loader: 'js', minify: true, sourcemap: 'external', sourcefile, target: 'es5', legalComments: 'none' }); }
  catch (e) { r = esbuild.transformSync(src, { loader: 'js', minify: true, sourcemap: 'external', sourcefile, target: 'es2017', legalComments: 'none' }); }
  const code = r.code.replace(/\n+$/, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return { code, map: JSON.parse(r.map) };
}

// A core part names its published names three times: in its accessor table, in the maps of what the other parts need of it,
// and in its "exports" map. Only the part tool and its checks read that last one, in the source files; no host does (guard:
// page-guards core-parts). It stays out of the bundles. The accessor table itself is written there as a literal's own getters
// and setters: the same properties (enumerable, configurable), a third of the letters, every line where it was.
function partMaps(file, src) {
  if (!/\n  var api = \{ name: "[a-z]+", run: part, /.test(src)) return src;
  // a call of another part's function, `(0, /*()*/__M.f)(`: that form hands it no `this`, and none of them reads one (guard: page-guards
  // core-parts), so the bundle calls it plainly
  src = src.replace(/\(0, \/\*\(\)\*\/(__\w+\.[\w$]+)\)\(/g, '$1(');
  const out = src.replace(/(\n  var api = \{ name: "[a-z]+", run: part, count: \d+), exports: \{[^{}]*\}(, needs: \{)/, '$1$2');
  if (out === src) throw new Error(file + ': the core part\'s "exports" map was not found where parts.js writes it');
  // the "needs" maps ({ name: 0 | 1 }) keep every entry; they are written as two lists of names, which pack smaller
  const lists = out.replace(/\{("[\w$]+":[01],?)+\}/g, (m) => { const o = JSON.parse(m), of = (v) => JSON.stringify(Object.keys(o).filter((k) => o[k] === v).join(' ')); return '__names(' + of(0) + ', ' + of(1) + ')'; })
    .replace('\n  var api = ', '\n  function __names(a, b) { var o = {}; [a, b].forEach(function (l, v) { if (l) l.split(" ").forEach(function (k) { o[k] = v; }); }); return o; } var api = ');
  let n = 0;
  return lists.replace(/(Object\.defineProperties\(__L\.[a-z]+, )(\{\n(?: {6}"[^\n]*\n)+ {4}\})(\);)/, (all, a, table, z) => {
    const t = table.replace(/^ {6}("[\w$]+"): \{ get: function \(\) (\{ return [\w$]+; \})(?:, set: function \(v\) (\{ [\w$]+ = v; \}))?, enumerable: true, configurable: true \}(,?)$/gm,
      (l, name, get, set, comma) => { n++; return 'get ' + name + '() ' + get + (set ? ', set ' + name + '(v) ' + set : '') + comma; });
    if (n !== table.split('\n').length - 2) throw new Error(file + ': an accessor line is not in the shape parts.js writes');
    return a + 'Object.getOwnPropertyDescriptors(' + t + ')' + z;
  });
}

function build(name, list) {
  let out = 'var G=self.__gifosRan=self.__gifosRan||{};function __gifosFirst(f){return !G[f]&&(G[f]=1)}\n';
  let line = 1;
  const sections = [];
  for (const f of list) {
    const src = partMaps(f, fs.readFileSync(path.join(SITE, f), 'utf8'));
    check(f, src);
    const { code, map } = minify(src, path.posix.relative('js', f));
    delete map.sourcesContent;   // the source files are published beside the bundle
    // each script runs once, whichever bundle (or retry) reaches it first
    out += 'if(__gifosFirst(' + JSON.stringify(f) + ')){try{\n';
    line += 1;
    sections.push({ offset: { line, column: 0 }, map });
    out += code + '\n}catch(e){self.reportError?reportError(e):setTimeout(function(){throw e})}}\n';
    line += code.split('\n').length + 1;
  }
  out += '//# sourceMappingURL=' + name + '.map\n';
  fs.writeFileSync(path.join(SITE, 'js', name), out);
  fs.writeFileSync(path.join(SITE, 'js', name + '.map'), JSON.stringify({ version: 3, file: name, sections }));
  // the address carries the content's hash, so a changed bundle is never answered from an old cache entry
  return 'js/' + name + '?h=' + crypto.createHash('sha256').update(out).digest('hex').slice(0, 10);
}
// The page's stylesheets hold every reason beside its rule: about half of what they weigh compressed, and the page paints
// nothing until they are here. The published copy ships the rules without the comments and the spacing. Only that: no rule,
// value or order is rewritten (the browser reads the same rules), so the browser floor stays the files' own.
const styled = new Set();
function styles(html) {
  for (const m of html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)) {
    const f = (/\bhref="(css\/[A-Za-z0-9_\-/.]+\.css)"/.exec(m[0]) || [])[1];
    if (!f || styled.has(f)) continue;
    styled.add(f);
    const p = path.join(SITE, f), src = fs.readFileSync(p, 'utf8');
    const r = esbuild.transformSync(src, { loader: 'css', minifyWhitespace: true, legalComments: 'none', sourcefile: f });
    if (r.warnings.length) throw new Error(f + ': ' + r.warnings[0].text + ' (line ' + (r.warnings[0].location || {}).line + ')');
    fs.writeFileSync(p, r.code);
    console.log(f + ': ' + src.length + ' -> ' + r.code.length + ' bytes');
  }
}
const built = {};
function bundlePage(PAGE, NAME) {
  const pagePath = path.join(SITE, PAGE);
  const html = fs.readFileSync(pagePath, 'utf8');
  // Already bundled = the page's loader requests a hashed lobby bundle ("js/<name>.lobby.js?h=..."); a comment that names the file is not that.
  if (/["']js\/[a-z]+\.lobby\.js\?h=/.test(html)) throw new Error(PAGE + ' is already bundled');
  const own = (f) => !SURFACE.test(f);
  const files = [...html.matchAll(TAG)].map((m) => m[1]).filter(own);
  if (files.length < 2) throw new Error('no deferred scripts found in ' + PAGE);
  const markAt = html.indexOf(MARK);
  if (markAt < 0 || html.indexOf(MARK, markAt + 1) >= 0) throw new Error(PAGE + ' needs exactly one mark: ' + MARK);
  const LOBBY = [...html.slice(0, markAt).matchAll(TAG)].map((m) => m[1]).filter(own);
  if (LOBBY.length < 1 || files.slice(0, LOBBY.length).join() !== LOBBY.join()) throw new Error(PAGE + ': the lobby scripts must be the first deferred scripts');
  const all = [...html.matchAll(TAG)].map((m) => m[1]);
  if (all.filter((f) => !own(f)).some((f) => all.indexOf(f) !== all.length - 1)) throw new Error(PAGE + ': its surface script must be its last deferred script');
  const joinAt = html.indexOf(JOIN_MARK);
  if (joinAt >= 0 && (joinAt < markAt || html.indexOf(JOIN_MARK, joinAt + 1) >= 0)) throw new Error(PAGE + ': the join mark must come once, below the lobby mark');
  const JOIN = joinAt < 0 ? null : [...html.slice(markAt, joinAt).matchAll(TAG)].map((m) => m[1]).filter(own);
  const AFTER = joinAt < 0 ? null : [...html.slice(joinAt).matchAll(TAG)].map((m) => m[1]).filter(own);
  if (JOIN && !AFTER.length) throw new Error(PAGE + ': the join mark needs scripts below it');
  // the loader (written where the first deferred script stands) hands the after bundle's promise to the load gate: a gate that
  // comes below it never learns that scripts are still on their way, and GifOS.after answers 'nothing is coming'
  if (JOIN && !(html.indexOf('id="gifos-load-gate"') >= 0 && html.indexOf('id="gifos-load-gate"') < html.search(TAG))) throw new Error(PAGE + ': the load gate must stand above the first deferred script');
  // the join mark right below the lobby mark: the page's lobby is its join (every visit carries its room): shell + after
  const SHELL = !!JOIN && !JOIN.length;
  const key = files.join(',') + '|' + LOBBY.join(',') + '|' + (JOIN ? JOIN.join(',') : '');
  if (built[NAME] && built[NAME].key !== key) throw new Error(PAGE + ' shares the ' + NAME + ' bundles with another page but loads other scripts');
  // A page whose lobby is all of its scripts has one bundle and loads it at once.
  const one = LOBBY.length === files.length;
  if (!built[NAME]) {
    built[NAME] = SHELL ? { key, bundle: build(NAME + '.bundle.js', LOBBY), after: build(NAME + '.after.js', AFTER) }
      : JOIN ? { key, lobby: build(NAME + '.lobby.js', LOBBY), join: build(NAME + '.join.js', JOIN), after: build(NAME + '.after.js', AFTER) }
      : { key, lobby: one ? null : build(NAME + '.lobby.js', LOBBY), bundle: build(NAME + '.bundle.js', files) };
  }
  const lobbyUrl = built[NAME].lobby, bundleUrl = built[NAME].bundle;

  // The page's inline scripts, minified in place, each with a source map back to the lines of the readable page (the
  // map carries that text). Small ones are left as they are.
  const stem = PAGE.replace(/\.html$/, '');
  let page = html, n = 0, before = 0, after = 0;
  if (!args.includes('--keep-inline')) {
    styles(html);
    page = html.replace(/<script(\s+id="[A-Za-z0-9_-]+")?>([\s\S]*?)<\/script>/g, (all, id, code, at) => {
      if (code.length < 1024) return all;
      const startLine = html.slice(0, at).split('\n').length - 1;
      const mapName = stem + '.inline-' + n + '.js.map';
      const { code: mini, map } = minify('\n'.repeat(startLine) + code, '../' + PAGE);
      if (/<\/script/i.test(mini) || /<!--/.test(mini)) throw new Error(PAGE + ' inline script ' + n + ': its minified text would end the script early');
      fs.writeFileSync(path.join(SITE, 'js', mapName), JSON.stringify(map));
      before += code.length; after += mini.length; n++;
      return '<script' + (id || '') + '>' + mini + '\n//# sourceMappingURL=js/' + mapName + '\n</script>';
    });
    page = uncomment(page);
  }

  // The page: the first deferred tag becomes the loader, which writes the bundle tags for this visit; the other
  // bundled tags go, and the surface's own tag stays. (Tag text inside the loader is split so nothing that scans the
  // page for script tags mistakes it for one.) A visit that names a room loads the whole bundle at once: an address
  // with a hash, or a meeting session (js/meet-host.js: srcdoc, no address, its link stamped as __gifosMbLink before
  // this runs). Only a bare visit starts on the lobby: a room's meeting boots before a later bundle would arrive.
  // A page with one bundle writes just that tag for every visit.
  // A page in three parts (JOIN): a room visit writes the lobby and join tags (B, the join's last bundle); a bare visit
  // writes the lobby's and holds joins on the join bundle as above. Then, at DOMContentLoaded, the after bundle A: the
  // gate's afterP settles when it has run (GifOS.after's queue runs then). Its failure is taken off the gate's missing
  // units (the gate's capture listener sees it first) and it is asked again: never a refusal.
  // A page in two parts (SHELL) writes its one bundle on every visit (a room visit, r=1) and its after bundle as above; each
  // failed try is told to the page (the gate's onMiss), where somebody may be waiting for it.
  const room = 'location.hash.length>1||typeof self.__gifosMbLink==="string"';
  const add = 'function add(s,f){var e=document.createElement("script");e.src=s;e.async=false;e.onload=function(){f(1);};e.onerror=function(){e.remove();f(0);};document.head.appendChild(e);}';
  const head = '<script>/* gifos bundles: ' + JSON.stringify(files) + ' */(function(){try{' +
    'function w(s){document.write(\'<scr\'+\'ipt src="\'+s+\'" defer></scr\'+\'ipt>\');}';
  const loader = JOIN ? head + add +
    (SHELL ? 'var B=' + JSON.stringify(bundleUrl) + ',A=' + JSON.stringify(built[NAME].after) + ',g=self.__gifosLoadGate,done,p,ad;w(B);var r=1;'
      : 'var L=' + JSON.stringify(lobbyUrl) + ',B=' + JSON.stringify(built[NAME].join) + ',A=' + JSON.stringify(built[NAME].after) + ',g=self.__gifosLoadGate,done,p,ad;' +
    'w(L);var r=' + room + ';if(r)w(B);else{p=new Promise(function(x){done=x;});if(g)g.pending=p;}') +
    'var ap=new Promise(function(x){ad=x;});if(g)g.afterP=ap;' +
    'function k(u){try{return new URL(u,location.href).pathname.replace(/^\\//,"");}catch(x){return u;}}' +
    'function aft(n){var u=A+(n?"&lc=a"+n:"");add(u,function(ok){if(ok){if(g)g.afterIn=1;ad(1);return;}' +
    'if(g){var i=g.failed.indexOf(k(u));if(i>=0)g.failed.splice(i,1);if(g.trace)g.trace.push("after try "+(n+1)+" failed");' + (SHELL ? 'if(g.onMiss)g.onMiss();' : '') + '}' +
    'setTimeout(function(){aft(n+1);},n<' + AFTER_BACKOFF.length + '?' + JSON.stringify(AFTER_BACKOFF) + '[n]:' + AFTER_RETRY_MS + ');});}' +
    'var go0;function go(){if(go0)return;go0=1;aft(0);}if(g)g.afterGo=go;' +
    'document.addEventListener("DOMContentLoaded",function(){if(!r){add(B,function(){if(g&&g.pending===p)g.pending=null;done();});go();return;}' +
    'var G=self.GifOS||{},Q=G.bgq,now=/[#&]watch=1(&|$)/.test(location.hash);try{now=now||(JSON.parse(localStorage.getItem("gifos_bodycam"))||{}).on;}catch(x){}if(!now&&Q&&Q.sound)Q.sound().then(go);else go();setTimeout(go,(G.timings&&G.timings.BGQ_ALONE_MS)||' + ALONE_MS + ');});' +
    '}catch(e){}})();</script>'
    : head + 'var B=' + JSON.stringify(bundleUrl) + ';' + (one ? 'w(B);}catch(e){}})();</script>' : 'if(' + room + '){w(B);return;}w(' + JSON.stringify(lobbyUrl) + ');' +
    'var g=self.__gifosLoadGate,done;var p=new Promise(function(r){done=r;});if(g)g.pending=p;' +
    'document.addEventListener("DOMContentLoaded",function(){var s=document.createElement("script");s.src=B;s.async=false;' +
    's.onload=s.onerror=function(){if(g&&g.pending===p)g.pending=null;done();};document.head.appendChild(s);});' +
    '}catch(e){}})();</script>');
  let first = true;
  fs.writeFileSync(pagePath, page.replace(TAG, (tag, f) => { if (!own(f)) return tag; if (first) { first = false; return loader; } return ''; }));

  if (args.includes('--sw')) {
    const swPath = path.join(SITE, 'sw.js');
    const sw = fs.readFileSync(swPath, 'utf8');
    const at = "'/" + PAGE + "',";
    if (!sw.includes(at)) throw new Error('sw.js: the offline shell does not list /' + PAGE);
    const add = SHELL ? " '/js/" + NAME + ".bundle.js', '/js/" + NAME + ".after.js',"
      : JOIN ? " '/js/" + NAME + ".lobby.js', '/js/" + NAME + ".join.js', '/js/" + NAME + ".after.js',"
      : (one ? '' : " '/js/" + NAME + ".lobby.js',") + " '/js/" + NAME + ".bundle.js',";
    if (!sw.includes(add)) fs.writeFileSync(swPath, sw.replace(at, at + add));
  }
  console.log(SHELL ? `${PAGE}: ${files.length} scripts -> js/${NAME}.bundle.js ${LOBBY.length}, js/${NAME}.after.js ${AFTER.length}; ${n} inline scripts ${before} -> ${after} bytes`
    : JOIN ? `${PAGE}: ${files.length} scripts -> js/${NAME}.lobby.js ${LOBBY.length}, js/${NAME}.join.js ${JOIN.length}, js/${NAME}.after.js ${AFTER.length}; ${n} inline scripts ${before} -> ${after} bytes`
    : `${PAGE}: ${files.length} scripts -> js/${NAME}.bundle.js (${one ? 'one bundle' : LOBBY.length + ' of them also in js/' + NAME + '.lobby.js'}); ${n} inline scripts ${before} -> ${after} bytes`);
}
// A copy that carries only some of the pages (the native apps' meeting web, gifos native/scripts/stage-web.sh: no
// remotectl.html) bundles the ones it has.
for (const [p, n] of PAGES) { if (fs.existsSync(path.join(SITE, p))) bundlePage(p, n); else console.log(p + ': not in this copy (skipped)'); }
