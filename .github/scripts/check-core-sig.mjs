// The signed core is whole wherever the site serves one (EARSIG, 12-07). Agents with no browser (core mode) run a site's
// core only if every file js/core/core.sig.json lists has the hash it lists and the list is signed by gifos.key. A cut
// signs its own tree; when the edge root (main) then carries a change to a signed file that the cut did not have, every
// core seat that loads the root is refused ("changed after GifOS signed it"). This fails the deploy before that ships.
//
// Checks the root and every /versions/<x>/ that has a core.sig.json: each listed file is there with the listed sha256,
// and the signature verifies against gifos.key (the root's). Signed bytes as gifos-agent src/core-trust.js signedBytes.
//
//   node .github/scripts/check-core-sig.mjs <dir>            a site tree or the staged copy (dist)
//   node .github/scripts/check-core-sig.mjs --url <origin>   the live site: the root and /versions/<latest>/
// Exit 1 on any mismatch, with one line per bad file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SIG = 'js/core/core.sig.json';
const PREFIX = 'gifos-core-sig-v1\n';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function signedBytes(build, files) {
  let s = PREFIX + 'build ' + build + '\n';
  for (const p of Object.keys(files).sort()) s += files[p] + '  ' + p + '\n';
  return Buffer.from(s, 'utf8');
}
function verify(doc, keyB64) {
  const raw = Buffer.from(String(keyB64).trim(), 'base64');
  if (raw.length !== 32) return false;
  const pub = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
  try { return crypto.verify(null, signedBytes(doc.build, doc.files), pub, Buffer.from(String(doc.sig), 'base64')); } catch (e) { return false; }
}

// one signed folder: read(rel) -> Buffer | null
async function checkFolder(label, read, key, bad) {
  const s = await read(SIG);
  if (!s) return false;
  let doc;
  try { doc = JSON.parse(s.toString('utf8')); } catch (e) { bad.push(label + SIG + ': not JSON'); return true; }
  if (!doc || !doc.files || typeof doc.build !== 'string') { bad.push(label + SIG + ': no files/build'); return true; }
  if (!verify(doc, key)) bad.push(label + SIG + ': the signature is not by gifos.key');
  const paths = Object.keys(doc.files);
  let n = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (n < paths.length) {
      const p = paths[n++];
      const b = await read(p);
      if (!b) bad.push(label + p + ': missing (signed in build ' + doc.build + ')');
      else if (sha(b) !== doc.files[p]) bad.push(label + p + ': changed after signing (build ' + doc.build + ' signed ' + doc.files[p].slice(0, 8) + ', served ' + sha(b).slice(0, 8) + ')');
    }
  }));
  console.log('check-core-sig: ' + (label || '/') + ' build ' + doc.build + ', ' + paths.length + ' files checked');
  return true;
}

const argv = process.argv.slice(2);
const bad = [];
if (argv[0] === '--url') {
  const origin = String(argv[1] || 'https://gifos.app').replace(/\/+$/, '');
  const tag = 'ccs' + Date.now();
  const get = async (u) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(u + (u.includes('?') ? '&' : '?') + tag, { cache: 'no-store' }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; } catch (e) { await new Promise((res) => setTimeout(res, 500 * (i + 1))); } } throw new Error('fetch failed: ' + u); };
  const key = (await get(origin + '/gifos.key')).toString('utf8');
  const vj = JSON.parse((await get(origin + '/version.json')).toString('utf8'));
  for (const base of ['/', '/versions/' + vj.latest + '/']) {
    const had = await checkFolder(base === '/' ? '' : base.slice(1), (rel) => get(origin + base + rel), key, bad);
    if (!had) bad.push(base + SIG + ': not served');
  }
} else {
  const dir = argv[0] || 'dist';
  const key = fs.readFileSync(path.join(dir, 'gifos.key'), 'utf8');
  const fromDir = (d) => async (rel) => { const f = path.join(d, rel); return fs.existsSync(f) ? fs.readFileSync(f) : null; };
  if (!(await checkFolder('', fromDir(dir), key, bad))) bad.push(SIG + ': the root has no signed core');
  const vd = path.join(dir, 'versions');
  if (fs.existsSync(vd)) for (const v of fs.readdirSync(vd).sort()) {
    if (fs.existsSync(path.join(vd, v, SIG))) await checkFolder('versions/' + v + '/', fromDir(path.join(vd, v)), key, bad);
  }
}
for (const b of bad) console.log('::error::check-core-sig: ' + b);
if (bad.length) { console.log('check-core-sig: ' + bad.length + ' problem(s): core-mode agents would refuse this site. Re-sign at the cut, or keep main\'s signed files equal to the cut\'s.'); process.exit(1); }
console.log('check-core-sig: OK');
