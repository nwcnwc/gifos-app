/*
 * gifos-help.js — Safe markdown for the OS app Help popup.
 * Layer: Surfaces (files.json "chrome").
 *
 * Apps ship help.md inside the GIF (manifest.help, default "help.md").
 * The OS reads it at mount and renders it here. The dialect is a small
 * subset: headings, paragraphs, lists, bold/italic, inline code, fenced
 * blocks, https links. HTML in the file is escaped, never executed.
 *
 * Attaches to GifOS.help = { read, readCredits, render, parse, withOsFooter, creditsMd, issueUrl, issueMd }.
 */
(function (root) {
  const GifOS = (root.GifOS = root.GifOS || {});
  const siteEnv = function () { return (root.GifOS && root.GifOS.env) || (typeof require === 'function' ? require('./site-env.js') : {}); };   // js/site-env.js (GifOS.env): this site's addresses; required where there is no page

  // The words of Help live in i18n/<locale>/help.json. The English given here is
  // what a page without the catalog loader (or before the catalog lands) shows.
  const tr = (key, en, p) => {
    const I = GifOS.i18n;
    if (I && I.has(key)) return I.t(key, p);
    return String(en).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? p[k] : m));
  };
  if (GifOS.i18n && GifOS.i18n.load) GifOS.i18n.load('help');

  function escapeHtml(s) { return GifOS.std.escapeHtml(s); }

  function bytesToText(b) {
    if (typeof b === 'string') return b;
    if (!b) return '';
    if (GifOS.gif && typeof GifOS.gif.bytesToText === 'function') return GifOS.gif.bytesToText(b);
    try { return new TextDecoder().decode(b); } catch (e) { return ''; }
  }

  function normPath(p) {
    return String(p || '').replace(/^\.?\//, '').replace(/\\/g, '/');
  }

  // Read help.md (or manifest.help) from a decoded GIF filesystem.
  function read(files, manifest) {
    if (!files) return '';
    let path = 'help.md';
    if (manifest && typeof manifest.help === 'string' && manifest.help.trim()) {
      path = normPath(manifest.help.trim());
    }
    if (!path || path.indexOf('..') !== -1 || path.charAt(0) === '/' ||
        path.indexOf(':') !== -1 || path.indexOf('\\') !== -1 ||
        path.indexOf('.state/') === 0 || path.indexOf('.lock/') === 0) {
      return '';
    }
    const bytes = files[path];
    if (!bytes) return '';
    try {
      let s = bytesToText(bytes);
      if (typeof s !== 'string') return '';
      s = s.replace(/^\uFEFF/, '');
      if (s.length > 65536) s = s.slice(0, 65536);
      return s;
    } catch (e) { return ''; }
  }

  function inlineMd(escaped) {
    // Order: code, then links, then bold, then italic. Input is already
    // HTML-escaped, so the replacements only add the tags we intend.
    let s = escaped;
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/\*([^*]+)\*/g, '<i>$1</i>');
    return s;
  }

  function flushPara(para, out) {
    if (!para.length) return;
    const t = para.join(' ').trim();
    para.length = 0;
    if (t) out.push('<p>' + inlineMd(escapeHtml(t)) + '</p>');
  }

  function flushList(list, out) {
    if (!list) return null;
    const tag = list.type;
    out.push('<' + tag + '>' + list.items.map((it) => '<li>' + inlineMd(escapeHtml(it)) + '</li>').join('') + '</' + tag + '>');
    return null;
  }

  function render(md) {
    if (!md || !String(md).trim()) return '';
    const lines = String(md).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const out = [];
    const para = [];
    let list = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\s+$/, '');
      if (line.slice(0, 3) === '```') {
        flushPara(para, out);
        list = flushList(list, out);
        const buf = [];
        i++;
        while (i < lines.length && lines[i].slice(0, 3) !== '```') {
          buf.push(lines[i]);
          i++;
        }
        out.push('<pre><code>' + escapeHtml(buf.join('\n')) + '</code></pre>');
        continue;
      }
      if (!line.trim()) {
        flushPara(para, out);
        list = flushList(list, out);
        continue;
      }
      if (/^---+$/.test(line.trim())) {
        flushPara(para, out);
        list = flushList(list, out);
        out.push('<hr>');
        continue;
      }
      const h = /^(#{1,4})\s+(.+)$/.exec(line);
      if (h) {
        flushPara(para, out);
        list = flushList(list, out);
        const tag = h[1].length <= 1 ? 'h3' : 'h4';
        out.push('<' + tag + '>' + inlineMd(escapeHtml(h[2].trim())) + '</' + tag + '>');
        continue;
      }
      const ul = /^[-*]\s+(.+)$/.exec(line);
      if (ul) {
        flushPara(para, out);
        if (!list || list.type !== 'ul') { list = flushList(list, out); list = { type: 'ul', items: [] }; }
        list.items.push(ul[1]);
        continue;
      }
      const ol = /^\d+\.\s+(.+)$/.exec(line);
      if (ol) {
        flushPara(para, out);
        if (!list || list.type !== 'ol') { list = flushList(list, out); list = { type: 'ol', items: [] }; }
        list.items.push(ol[1]);
        continue;
      }
      list = flushList(list, out);
      para.push(line.trim());
    }
    flushPara(para, out);
    flushList(list, out);
    return out.join('');
  }

  // First ATX h1 becomes the modal title and is stripped from the body so
  // it is not repeated under the heading the OS already drew.
  function parse(md) {
    const text = String(md || '').replace(/^\uFEFF/, '').replace(/^\s+/, '');
    const m = /^#\s+(.+)\n+/.exec(text);
    if (m) {
      return { title: m[1].trim(), html: render(text.slice(m[0].length)) };
    }
    return { title: '', html: render(text) };
  }

  // Appended to EVERY Help screen — the bar above the app, plus a remix
  // plug. Apps write how THEY work; the OS writes how GifOS apps work.
  const osFooter = () => [
    tr('help.footer.title', '## Using a GifOS app'),
    '',
    tr('help.footer.invite', '- **Invite** — share this app live. Friends open one link and everyone uses the same app together.'),
    tr('help.footer.save', '- **Save** — download a snapshot GIF: the app plus whatever it has saved, yours to keep.'),
    tr('help.footer.steal', '- **Steal** — if you joined someone else, copy the app onto your desktop (with their data, as they joined, or clean).'),
    tr('help.footer.abilities', '- The chip is **Abilities** — what this app may do on this device. Tap to review or turn things off.'),
    '',
    tr('help.remix.title', '## Make it yours'),
    '',
    tr('help.remix.body', 'Every GifOS app is a GIF you can remix. **Save** that GIF, drop it into your favorite AI chat, and ask it to change the game — a dark mode, bigger buttons, a new rule, whatever you want. Add the GIF it gives you back to your Home Screen and play your remixed version. You do not need to know how to code. This is how GifOS apps get better: you make the next one.'),
  ].join('\n');

  const emptyIntro = () => tr('help.empty.title', '# Help') + '\n\n' + tr('help.empty.body', 'This app did not ship its own Help page.');

  // CREDITS — UNDER THE SEAL. Who made an app is read from credits.json
  // INSIDE the GIF (packed by scripts/sign-apps.mjs from the store listing,
  // covered by the gifos.app signature like every other packed file), so the
  // credit is the same in a stolen copy, on a guest's device, in a Save —
  // and cannot be edited on a desktop record without breaking the seal. A
  // GIF without one (hand-built, remixed, or installed before credits were
  // packed) credits only what its own sealed manifest says: name + version.
  // The file record adds one LOCAL fact — when this copy was installed.
  // Rendered LAST, under the OS footer — the very bottom of every Help.
  // Text goes through the same renderer as help.md, so raw HTML is escaped
  // and only https links become hrefs; a listing can't script the Help modal.
  const CREDITS_PATH = 'credits.json';
  function readCredits(files, manifest) {
    const m = manifest || {};
    const out = { name: typeof m.name === 'string' ? m.name : '', version: typeof m.version === 'string' ? m.version : '' };
    if (!out.name && !out.version && !(files && files[CREDITS_PATH])) return null;
    const bytes = files && files[CREDITS_PATH];
    if (bytes) {
      try {
        let s = bytesToText(bytes);
        if (typeof s === 'string' && s.length <= 16384) {
          const c = JSON.parse(s.replace(/^\uFEFF/, ''));
          if (c && typeof c === 'object' && !Array.isArray(c)) {
            for (const k of ['tagline', 'author', 'porter', 'basedOn', 'inspiredBy', 'license', 'copyright', 'homepage', 'releaseDate']) {
              if (c[k] != null) out[k] = c[k];
            }
            out.sealed = true;
          }
        }
      } catch (e) { /* a broken credits.json credits nothing beyond the manifest */ }
    }
    return out;
  }
  function mdText(s) {
    return String(s == null ? '' : s).replace(/[\[\]\\]/g, '').replace(/\s+/g, ' ').trim();
  }
  function person(p) {
    if (!p) return '';
    if (typeof p === 'string') return mdText(p);
    const name = mdText(p.name);
    if (!name) return '';
    const url = typeof p.url === 'string' && /^https:\/\/[^\s)]+$/.test(p.url.trim()) ? p.url.trim() : '';
    return url ? '[' + name + '](' + url + ')' : name;
  }
  function creditsMd(meta) {
    if (!meta || typeof meta !== 'object') return '';
    const out = [tr('help.credits.title', '## Credits'), ''];
    const name = mdText(meta.name);
    const ver = mdText(meta.version);
    if (name) out.push('**' + name + (ver ? ' ' + ver : '') + '**');
    const author = person(meta.author);
    if (author) out.push(tr('help.credits.by', '- **By** {name}', { name: author }));
    const porter = person(meta.porter);
    if (porter) out.push(tr('help.credits.porter', '- **Brought to GifOS by** {name}', { name: porter }));
    const based = person(meta.basedOn);
    if (based) out.push(tr('help.credits.basedOn', '- **Based on** {name}', { name: based }));
    const insp = meta.inspiredBy;
    if (insp && (insp.name || typeof insp === 'string')) {
      const by = insp && typeof insp === 'object' ? person(insp.by) : '';
      out.push(by ? tr('help.credits.inspiredByWho', '- **Inspired by** {name} by {by}', { name: person(insp), by })
        : tr('help.credits.inspiredBy', '- **Inspired by** {name}', { name: person(insp) }));
    }
    const lic = mdText(meta.license);
    const copy = mdText(meta.copyright);
    if (lic) out.push(copy ? tr('help.credits.licenseCopyright', '- **License** {license} — {copyright}', { license: lic, copyright: copy }) : tr('help.credits.license', '- **License** {license}', { license: lic }));
    else if (copy) out.push(tr('help.credits.copyright', '- **Copyright** {copyright}', { copyright: copy }));
    const home = typeof meta.homepage === 'string' && /^https:\/\/[^\s)]+$/.test(meta.homepage.trim()) ? meta.homepage.trim() : '';
    if (home) out.push(tr('help.credits.home', '- **Home** {link}', { link: '[' + home.replace(/^https:\/\//, '') + '](' + home + ')' }));
    const rel = mdText(meta.releaseDate);
    if (rel) out.push(tr('help.credits.released', '- **Released** {date}', { date: rel }));
    if (!name && !author && !porter && !based && out.length === 2) return '';
    const when = mdText(meta.installedAt);
    const signer = mdText(meta.signedBy);
    // One sentence per case, so each language orders its own words.
    let origin;
    if (signer) origin = tr('help.credits.sealedSigned', 'Sealed inside this GIF and signed by **{signer}**', { signer });
    else if (meta.sealed) origin = tr('help.credits.sealed', 'Sealed inside this GIF');
    else origin = tr('help.credits.manifest', 'From this GIF\u2019s own manifest');
    out.push('');
    out.push(when
      ? tr('help.credits.originInstalled', '{origin}; installed on this device on {date}.', { origin, date: when.slice(0, 10) })
      : tr('help.credits.origin', '{origin}.', { origin }));
    return out.join('\n');
  }

  // REPORT A PROBLEM — the very last line of every Help. GitHub's new-issue
  // page takes ?title=&body= and pre-fills the form, so the link carries the
  // context a reporter never thinks to include: which app, which version,
  // where it lives in the app repo (<slug> at the root of that tree) and in
  // the store, the page they were on, the GifOS build and the browser.
  // Everything is encoded, so the URL has no ')' or whitespace for the
  // markdown link parser to trip on.
  // A report that names an app is an app bug. A report with no app — About,
  // the desktop menu — is a problem with the site.
  const SITE_ISSUES = 'https://github.com/nwcnwc/gifos-app/issues/new';
  const APP_ISSUES = 'https://github.com/nwcnwc/gifos-apps-source/issues/new';
  const APP_TREE = 'https://github.com/nwcnwc/gifos-apps-source/tree/main/';
  function issueUrl(ctx) {
    ctx = ctx || {};
    const app = mdText(ctx.name);
    const ver = mdText(ctx.version);
    const slug = /^[a-z0-9][a-z0-9-]*$/.test(String(ctx.slug || '')) ? String(ctx.slug) : '';
    const lines = [];
    if (app) lines.push('**App:** ' + app + (ver ? ' ' + ver : '') + (ctx.appId && mdText(ctx.appId).toLowerCase() !== app.toLowerCase() ? ' (`' + mdText(ctx.appId) + '`)' : ''));
    if (slug) {
      lines.push('**Source:** ' + APP_TREE + slug);
      lines.push('**Store:** ' + siteEnv().origin + '/store/' + slug);
    }
    const from = mdText(ctx.from);
    if (from) lines.push('**From:** ' + from);
    // The page line names the KIND of page only (its origin and first path part). A meeting's or app room's address is
    // its key (room, verifier, code ride the path, query and fragment), and an issue is public.
    let page = '';
    try {
      const raw = String(ctx.page || (typeof location !== 'undefined' ? location.href : ''));
      if (raw) {
        const u = new URL(raw, typeof location !== 'undefined' && location.origin ? location.origin : siteEnv().origin);
        if (/^https?:$/.test(u.protocol)) page = u.origin + '/' + encodeURIComponent(decodeURIComponent(u.pathname.split('/').filter(Boolean)[0] || ''));
      }
    } catch (e) { page = ''; }
    if (page) lines.push('**Page:** ' + page);
    let build = mdText(ctx.build);
    if (!build) {
      try {
        const g = typeof window !== 'undefined' ? window : globalThis;
        build = (g.GIFOS_VERSION || 'edge') + (g.GIFOS_BUILD ? ' build ' + g.GIFOS_BUILD : '');
      } catch (e) {}
    }
    if (build) lines.push('**GifOS:** ' + build);
    let ua = mdText(ctx.browser);
    if (!ua) { try { ua = mdText(navigator.userAgent); } catch (e) {} }
    if (ua) lines.push('**Browser:** ' + ua);
    const body = [
      '## What happened', '', '', '## What I expected', '', '',
      '## Steps to reproduce', '', '1. ', '', '---', '_Context (filled in by GifOS):_',
    ].concat(lines).join('\n');
    const title = app ? app + ': ' : '';
    // encodeURIComponent leaves ( ) ' ! * alone; a browser UA is full of
    // parentheses and one ')' ends the markdown link. Encode them too.
    const enc = (s) => encodeURIComponent(s).replace(/[()'!*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const issues = slug ? APP_ISSUES : SITE_ISSUES;
    return issues + '?title=' + enc(title) + '&body=' + enc(body);
  }
  function issueMd(ctx) {
    return tr('help.report.title', '## Something wrong?') + '\n\n'
      + tr('help.report.body', '{link} — the issue form opens with this app, page and build already filled in; just say what happened.',
        { link: '[' + tr('help.report.link', 'Report a problem on GitHub') + '](' + issueUrl(ctx) + ')' });
  }

  function withOsFooter(md, storeMeta, ctx) {
    const body = String(md || '').replace(/^﻿/, '').replace(/\s+$/, '');
    const credits = creditsMd(storeMeta);
    // The sealed credits (name, version, slug) outrank the caller's guess.
    const report = issueMd(Object.assign({}, ctx || {}, storeMeta || {}));
    const tail = osFooter() + (credits ? '\n\n---\n\n' + credits : '') + '\n\n---\n\n' + report;
    if (!body) return emptyIntro() + '\n\n' + tail;
    return body + '\n\n---\n\n' + tail;
  }

  GifOS.help = { read, readCredits, render, parse, withOsFooter, creditsMd, issueUrl, issueMd };
})(typeof window !== 'undefined' ? window : globalThis);
