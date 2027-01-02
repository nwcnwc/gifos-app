/*
 * subscription.js — the /subscription page (GifOS plans): every plan, what it gives in each GifOS app, the one this
 * browser holds, and the way up.
 *
 * Names, prices, periods and what each plan grants come from the one catalog (js/gifos-sub.js TIERS, PASS_PRESETS,
 * FREE_PLAN, NEGOTIATED); what each plan gives in each app from its line items through the one label table
 * (GifOS.sub.GRANT_APPS, GRANT_LABELS, grantLabels); the words around them from i18n/<locale>/subscription.json.
 * This page sells what SUB.tiersSoldIn('subscription') names: every plan, Streamer too (the same PayPal web rail as
 * the Broadcast app). What this browser holds is read
 * exactly as the meeting's Settings reads it (the purchase handle's credentialsNow: the subscription file's license and
 * passes). Buying goes through the same path as Settings (the purchase handle's subscribe / buyPass): a bigger plan bought
 * here is an upgrade (GifOS.sub.upgradeOk) whose first charge carries the pay Worker's prorated credit.
 */
(function () {
  'use strict';
  var GifOS = window.GifOS = window.GifOS || {};
  var i18n = GifOS.i18n;
  var SUB = GifOS.sub;
  // the purchase handle, taken as this script runs (GifOS.takePurchases is gone once the page has loaded)
  var P = GifOS.takePurchases ? GifOS.takePurchases('subscription') : null;
  var MS = function () { return P; };
  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, p) { return i18n ? i18n.t('subscription.' + k, p) : k; };
  var busy = false;
  // #move= and #restore= carry a secret. Drop the fragment before any await so it leaves the address bar.
  var arrival = { move: '', restore: '', scroll: '' };
  try {
    var hashNow = String(location.hash || '');
    var hashMove = /^#move=(.+)$/.exec(hashNow);
    var hashRestore = /^#restore=(.+)$/.exec(hashNow);
    if (hashMove || hashRestore) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e1) {}
      if (hashMove) arrival.move = safeDecode(hashMove[1]);
      if (hashRestore) arrival.restore = safeDecode(hashRestore[1]);
    } else if (hashNow === '#move' || hashNow === '#restore' || hashNow === '#get') arrival.scroll = hashNow.slice(1);
  } catch (e2) {}
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function PM() { return GifOS.planMove || null; }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function say(text) { var s = $('say'); s.textContent = text || ''; s.hidden = !text; }
  var clock = function (sec) { try { return i18n.fmt.time(new Date(sec * 1000), { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  var day = function (sec) { try { return i18n.fmt.date(new Date(sec * 1000)); } catch (e) { return ''; } };
  // An end: the time of day when it is today, else the date and the time.
  var sameDay = function (sec) { return new Date(sec * 1000).toDateString() === new Date().toDateString(); };
  var endAt = function (sec) { return sameDay(sec) ? clock(sec) : day(sec) + ' ' + clock(sec); };
  // Line items, read as line items: `part` is given when every item it names is given at least as much by `g`.
  var givesAll = function (g, part) {
    var x = g && SUB.grantsOk(g);
    return !!x && Object.keys(part || {}).every(function (k) { return typeof part[k] === 'number' ? (x[k] | 0) >= part[k] : x[k] === part[k]; });
  };
  // A credential sizes rooms when its line items give a room something beyond the defaults (else it is an add-on).
  var sizesRooms = function (g) { var x = g && SUB.grantsOk(g); return !!x && !SUB.covers(SUB.DEFAULTS, x); };
  // What a credential's line items give, in words (the labels every card reads, SUB.grantLabels).
  var grantWords = function (g) { var x = g && SUB.grantsOk(g); return x ? SUB.grantLabels(x, SUB.GRANT_APPS[0].id).map(function (l) { return t('grant.' + l.label, { n: l.n }); }).join(' · ') : ''; };

  // The order of the rows: smallest to largest, then the add-ons. Each row: its id, the catalog row it reads, how it is
  // bought, and the line items it grants (Free: the defaults everyone has).
  function rows() {
    var out = [{ id: 'free', row: SUB.FREE_PLAN, kind: 'free', grants: SUB.DEFAULTS }, { id: 'pass', row: SUB.PASS_PRESETS.pass4h, kind: 'pass', grants: SUB.PASS_PRESETS.pass4h.grants }];
    SUB.tiersSoldIn('subscription').forEach(function (id) { out.push({ id: id, row: SUB.TIERS[id], kind: 'paypal', grants: SUB.TIERS[id].grants }); });
    out.push({ id: 'negotiated', row: SUB.NEGOTIATED, kind: 'contact' });
    Object.keys(SUB.ADDONS).forEach(function (id) { out.push({ id: id, row: SUB.ADDONS[id], kind: 'addon', grants: SUB.ADDONS[id].grants }); });
    return out;
  }
  var grantsOf = function (id) { return SUB.TIERS[id] ? SUB.TIERS[id].grants : null; };
  var periodPrice = function (row, per) {
    return per === 'yearly' ? t('perYear', { price: row.priceYear }) : per === 'monthly12' ? t('perMonth12', { price: row.price, year: row.priceYear }) : t('perMonth', { price: row.price });
  };

  function priceLine(r) {
    if (r.kind === 'free') return t('priceFree');
    if (r.kind === 'pass') return t('priceOnce', { price: r.row.price });
    if (r.kind === 'contact') return t('priceNegotiated');
    if (r.kind === 'addon') return t('perMonth', { price: r.row.price });
    return r.row.periods.map(function (per) { return periodPrice(r.row, per); }).join(' · ');
  }

  // A card BUILDS on the plan below it: "Everything in <plan>, plus:" and only the lines that are new (Nathan 2026-11-26).
  // The plan below is the last single-meeting row (Free included) whose line items this one covers (SUB.covers); the new
  // lines are the labels (SUB.grantLabels, the one table) this plan has and that plan does not, per app. A line every app
  // gets is one plain line; a line only some apps get keeps its app name. Prices and grants change in the catalog and
  // the cards follow.
  var labelKey = function (x) { return x.label + ':' + x.n; };
  function parentOf(r) {
    var best = null;
    rows().forEach(function (c) {
      if (c.id === r.id || (c.kind !== 'free' && c.kind !== 'paypal') || ((c.grants.meetings || 1) > 1)) return;
      if (SUB.covers(r.grants, c.grants)) best = c;
    });
    return best;
  }
  function cumulative(r) {
    var parent = r.kind === 'addon' ? { id: r.id, grants: {} } : parentOf(r);
    if (!parent) return null;
    var perApp = SUB.GRANT_APPS.map(function (app) {
      var had = {}, haveWord = {};
      SUB.grantLabels(parent.grants, app.id).forEach(function (x) { had[labelKey(x)] = 1; haveWord[x.word] = 1; });
      return { app: app, extra: SUB.grantLabels(r.grants, app.id).filter(function (x) { return !had[labelKey(x)]; }), haveWord: haveWord };
    });
    var common = perApp[0].extra.filter(function (x) { return perApp.every(function (pa) { return pa.extra.some(function (y) { return labelKey(y) === labelKey(x); }); }); });
    var isCommon = {}; common.forEach(function (x) { isCommon[labelKey(x)] = 1; });
    var only = perApp.map(function (pa) { return { app: pa.app, extra: pa.extra.filter(function (x) { return !isCommon[labelKey(x)]; }) }; }).filter(function (o) { return o.extra.length; });
    // "except" only when the plan drops a line the plan below has; a changed number is still "plus".
    var changed = r.kind !== 'addon' && SUB.GRANT_APPS.some(function (app) {
      var now = {}; SUB.grantLabels(r.grants, app.id).forEach(function (x) { now[labelKey(x)] = 1; });
      return SUB.grantLabels(parent.grants, app.id).some(function (x) { return !now[labelKey(x)] && !SUB.grantLabels(r.grants, app.id).some(function (y) { return y.word === x.word; }); });
    });
    return { parent: parent, common: common, only: only, changed: changed };
  }
  var bigN = function (n) { try { return n.toLocaleString((document.documentElement && document.documentElement.lang) || 'en'); } catch (e) { return String(n); } };
  function cumBlock(r) {
    var c = cumulative(r);
    if (!c) return null;
    var wrap = el('div', 'cum');
    var plan = t(c.parent.id + '.name');
    var head;
    if (r.kind === 'pass') head = t('cum.pass', { plan: plan });
    else if (c.common.length === 1 && !c.only.length && c.common[0].label === 'many') head = t('cum.meetings', { plan: plan, n: bigN(c.common[0].n) });
    else if (!c.common.length && !c.only.length) head = t('cum.same', { plan: plan });
    else head = t(c.changed ? 'cum.except' : 'cum.plus', { plan: plan });
    if (r.kind !== 'addon') wrap.appendChild(el('p', 'cumhead', head));
    var lines = r.kind === 'pass' || (c.common.length === 1 && !c.only.length && c.common[0].label === 'many') ? [] : c.common.map(function (x) { return { x: x }; });
    c.only.forEach(function (o) { o.extra.forEach(function (x) { lines.push({ x: x, app: o.app }); }); });
    if (lines.length) {
      var ul = el('ul', 'apps');
      lines.forEach(function (ln) {
        var li = el('li');
        if (ln.app) {
          li.dataset.apps = ln.app.id;
          var head2 = el('strong', 'app');
          var an = el('a', null, t('app.' + ln.app.id)); an.href = ln.app.href;
          head2.appendChild(an); head2.appendChild(document.createTextNode(': '));
          li.appendChild(head2);
        }
        var text = t('grant.' + ln.x.label, { n: ln.x.n });
        if (ln.x.href) { var a2 = el('a', null, text); a2.href = ln.x.href; li.appendChild(a2); } else li.appendChild(el('span', null, text));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }
    return wrap;
  }

  function buyButton(label, onclick, go) {
    var b = el('button', go ? 'go' : '', label);
    b.type = 'button';
    b.addEventListener('click', function () {
      if (busy) return;
      busy = true;
      document.querySelectorAll('#plans button').forEach(function (x) { x.disabled = true; });
      say(t('opening'));
      Promise.resolve().then(onclick).then(function (msg) { say(msg); }, function (e) { say(String((e && e.message) || e)); })
        .then(function () { busy = false; return paint(); });
    });
    return b;
  }
  function subscribeTo(id, period) {
    return MS().subscribe(id, period, say).then(function (r) {
      return r && r.licenseJson ? t('thanks') : r && r.status === 'APPROVAL_PENDING' ? SUB.TEXT.pending : t('notConfirmed');
    });
  }

  function paint() {
    // The license first (as Settings does): the page's boot may still be fetching it, and the held plan is read from it.
    return MS().keepFresh().catch(function () {}).then(function () { return MS().credentialsNow(); }).catch(function () { return { sub: null, passes: [], now: { why: 'none' } }; }).then(function (c) {
      var subTier = c.sub && c.sub.tier && SUB.TIERS[c.sub.tier] ? c.sub.tier : null;
      var from = subTier ? { tier: subTier, period: c.sub.period || 'monthly' } : null;
      // A cancelled plan is not replaced: a new plan is simply bought (it runs out by itself).
      var replaceable = !!(from && c.sub.status !== 'cancelled');
      // A live pass that sizes rooms is the plan in use; one whose line items give a room nothing beyond the defaults (a
      // hosted bot pass) is an add-on, shown with the add-ons below.
      var pass = c.now && c.now.why === 'pass' && sizesRooms(c.now.passGrants) ? c.now : null;
      // Its row: the four-hour pass when it is that preset (its line items AND its length), else the plan whose line items
      // it carries exactly (the name is only the row to show; the line items decide), else a generic pass ('anyPass':
      // named "Pass", with what its line items give).
      var same = function (a, b) { return !!a && !!b && SUB.covers(a, b) && SUB.covers(b, a); };
      var p4 = SUB.PASS_PRESETS.pass4h;
      var fourHour = !!pass && same(pass.passGrants, p4.grants) && pass.passLen === p4.seconds();
      var planOf = pass && !fourHour ? Object.keys(SUB.TIERS).filter(function (id) { return same(pass.passGrants, grantsOf(id)); })[0] : null;
      var passRow = pass ? (fourHour ? 'pass' : planOf || 'anyPass') : null;
      // What the held plans give (the four-hour pass is never replaced, so not here).
      // What is held, as signed line items (the subscription's license, the live pass): what "included" reads.
      var heldGrants = [c.sub && c.sub.grants, pass && pass.passGrants].filter(Boolean);
      // The "Your plan" card: the plan's name, what it gives, and when it renews or ends. With nothing held it is one
      // line (you have Free) and the plans follow at once.
      var nowS = Math.floor(Date.now() / 1000);
      // Every credential held here as {grants, until}: the plan's license and every pass not yet over (in use or kept).
      var creds = [].concat(c.sub ? [{ grants: c.sub.grants, until: c.sub.renews || c.sub.until }] : [],
        (c.passes || []).concat(c.kept || []).filter(function (p) { return p.never || p.end > nowS; }).map(function (p) { return { grants: p.grants, until: p.never ? Infinity : p.end }; }));
      // An add-on is held when a credential's line items give all of its own; until: the latest end among them.
      var addonHeld = function (r) {
        var by = creds.filter(function (x) { return givesAll(x.grants, r.row.grants); });
        return by.length ? { until: Math.max.apply(null, by.map(function (x) { return x.until || 0; })) } : null;
      };
      var held = $('held');
      held.textContent = '';
      var parts = [];
      if (subTier) {
        parts.push(c.sub.status === 'cancelled' ? t('ypEnds', { until: day(c.sub.until) })
          : c.sub.renews ? t('ypRenews', { until: day(c.sub.renews) }) : t('ypUntil', { until: day(c.sub.until) }));
      }
      if (passRow) {
        parts.push(!isFinite(pass.until) ? t('heldPassNever')
          : passRow === 'pass' ? (sameDay(pass.until) ? t('heldPass', { until: clock(pass.until) }) : t('heldPassDay', { until: endAt(pass.until) }))
          : passRow === 'anyPass' ? t('heldAnyPass', { until: endAt(pass.until) })
          : t('ypUntil', { until: day(pass.until) }));
      }
      if (!parts.length) parts.push(t('heldNone'));
      rows().forEach(function (r) {
        var ah = r.kind === 'addon' ? addonHeld(r) : null;
        if (ah) parts.push(isFinite(ah.until) ? t('heldAddonLine', { name: t(r.id + '.name'), until: day(ah.until) }) : t('heldAddonLineNever', { name: t(r.id + '.name') }));
      });
      held.textContent = parts.join(' ');
      var anyHeld = !!(subTier || passRow);
      var names = [subTier, passRow !== subTier ? passRow : null].filter(Boolean);
      var yours = $('yours');
      if (yours) yours.className = 'yours' + (anyHeld ? '' : ' none');
      var ypName = $('yp-name');
      if (ypName) { ypName.textContent = names.map(function (id) { return t(id + '.name'); }).join(' + '); ypName.hidden = !anyHeld; }
      var ypWhat = $('yp-what');
      if (ypWhat) { ypWhat.textContent = !anyHeld ? '' : names[0] === 'anyPass' ? grantWords(pass.passGrants) : t(names[0] + '.desc') + (names[0] === 'free' ? ' ' + t('free.desc2') : ''); ypWhat.hidden = !anyHeld; }
      show('yp-kicker', anyHeld);
      show('held-get-line', !anyHeld);

      // Three groups, by line items: plans for one meeting at a time (cards), plans for many meetings at once, add-ons.
      var host = $('plans');
      host.textContent = '';
      var lists = {};
      ['one', 'many', 'addon'].forEach(function (g) {
        if (g !== 'one') { var gh = el('h2', 'group', t(g === 'many' ? 'groupMany' : 'groupAddons')); host.appendChild(gh); }
        lists[g] = el('ul', 'plans ' + g);
        host.appendChild(lists[g]);
      });
      var groupOf = function (r) {
        if (r.kind === 'addon') return 'addon';
        if (r.kind === 'contact') return 'many';
        var g = grantsOf(r.id);
        return g && (g.meetings || 1) > 1 ? 'many' : 'one';
      };
      rows().forEach(function (r) {
        var list = lists[groupOf(r)];
        var hasAddon = r.kind === 'addon' ? addonHeld(r) : null;
        var isHeld = r.id === subTier || r.id === passRow || (r.id === 'free' && !subTier && !passRow) || !!hasAddon;
        var li = el('li', 'plan' + (isHeld ? ' held' : '') + (r.kind === 'addon' ? ' addon' : ''));
        li.dataset.plan = r.id;
        if (isHeld) li.setAttribute('aria-current', 'true');
        var what = el('div', 'what');
        var h = el('h2', null, t(r.id + '.name'));
        if (isHeld) h.appendChild(el('span', 'badge', hasAddon ? t('heldAddon') : r.id === passRow && r.id === 'pass' ? t('onNow') : t('current')));
        if (r.kind === 'addon' && r.row.soon && !hasAddon) h.appendChild(el('span', 'badge soon', t('soon')));
        what.appendChild(h);
        if (hasAddon) what.appendChild(el('p', 'until', isFinite(hasAddon.until) ? t('addonUntil', { until: day(hasAddon.until) }) : t('heldAddon')));
        // Free keeps its two approved paragraphs; a plan card builds on the one below it (cumBlock); the rest keep their tagline.
        var cum = r.id === 'free' || !r.grants ? null : cumBlock(r);
        if (!cum || r.kind === 'addon') what.appendChild(el('p', 'quiet', t(r.id + '.desc')));
        if (r.id === 'free') what.appendChild(el('p', 'quiet', t('free.desc2')));
        if (cum && r.kind !== 'addon') what.appendChild(cum);
        // The price: one line per period (a card stacks them; a row keeps them on one line).
        var price = el('p', 'price');
        if (r.row && r.row.periods && r.kind === 'paypal') {
          r.row.periods.forEach(function (per, i) {
            if (i) price.appendChild(el('span', 'sep', ' · '));
            price.appendChild(el('span', 'per', periodPrice(r.row, per)));
          });
        } else price.textContent = priceLine(r);
        what.appendChild(price);
        li.appendChild(what);
        var acts = el('div', 'acts');
        // The four-hour pass includes only the plans it gives MORE than: a plan with the same line items still offers
        // Subscribe (it lasts; the pass runs out in hours).
        var included = SUB.TIERS[r.id] && heldGrants.some(function (hg) { var g = grantsOf(r.id); return SUB.covers(hg, g) && !(fourHour && hg === pass.passGrants && SUB.covers(g, hg)); });
        if (r.kind === 'paypal' && !isHeld) {
          // Each period this plan is sold in: bought outright with nothing replaceable held, else only as an upgrade
          // (GifOS.sub.upgradeOk), with its smaller first charge shown.
          var offered = 0;
          r.row.periods.forEach(function (per) {
            var to = { tier: r.id, period: per };
            var label;
            if (!replaceable) { if (included) return; label = t('subscribe') + ': ' + periodPrice(r.row, per); }
            else if (SUB.upgradeOk(from, to)) {
              var ch = SUB.upgradeCharge(from, to, c.sub.renews || c.sub.until, nowS);
              label = t('upgrade') + ': ' + periodPrice(r.row, per) + ' ' + t('firstCharge', { first: SUB.usd(ch.first) });
            } else return;
            offered++;
            acts.appendChild(buyButton(label, function () { return subscribeTo(r.id, per); }, per === r.row.periods[r.row.periods.length - 1]));
          });
          if (!offered) acts.appendChild(el('span', 'quiet', included ? t('included') : t('notUpgrade')));
        } else if (r.kind === 'pass' && !isHeld) {
          acts.appendChild(buyButton(t('buyPass', { price: r.row.price }), function () {
            return MS().buyPass(say).then(function (x) { return x && x.passJson ? t('passThanks') : t('notConfirmed'); });
          }));
        } else if (r.kind === 'contact') {
          var m = el('a', 'btn', t('contact'));
          m.href = 'mailto:' + SUB.NEGOTIATED.contact + '?subject=' + encodeURIComponent('GifOS ' + t(r.id + '.name'));
          acts.appendChild(m);
        }
        li.appendChild(acts);
        list.appendChild(li);
      });
      return Promise.resolve(paintYour(c)).then(function () { try { paintReceipt(c); } catch (e) {} });
    });
  }
  // The same slip as a receipt GIF (js/receipt-plan.js), from the files this
  // browser already holds. Nothing here calls the payment service.
  // Every receipt this browser holds (meetSubs.receiptSets): one per plan that was paid for, newest first, with the
  // passes; a checkout started and never paid has none.
  function receiptSets() {
    try { return (MS().receiptSets && MS().receiptSets()) || []; } catch (e) { return []; }
  }
  // ---- THE PURCHASES TABLE (Receipts) ----------------------------------------------------------------------------
  // One row per purchase this browser knows (meetSubs.purchases: the append-only ledger and the pass wallets), newest
  // first: when, what, how much, the PayPal id, its status in plain words, and its receipt in the Purchases folder.
  // Only what this browser holds. Hide sets a flag on the record (nothing is ever deleted); Show hidden brings it back.
  var showHidden = false;
  var shortId = function (id) { id = String(id || ''); return id.length > 14 ? id.slice(0, 8) + '…' + id.slice(-4) : id; };
  var when = function (ms) { try { return i18n.fmt.date(new Date(ms), { dateStyle: 'medium' }) + ' ' + i18n.fmt.time(new Date(ms), { hour: 'numeric', minute: '2-digit' }); } catch (e) { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); } };
  var dayMs = function (ms) { return day(Math.floor(ms / 1000)); };
  // The Home Screen link to a folder (and a file in it): desktop.js handleFolderParam.
  var folderLink = function (fileId) { return '/#' + GifOS.link.homeHash({ folder: 'purchases', select: fileId || '' }); };
  // What this browser's Home Screen holds: the Purchases folder (or receipts queued for it), and which receipt files.
  function homeScreen() {
    var st = GifOS.store;
    var queued = []; try { queued = JSON.parse(localStorage.getItem('gifos_pay_pending') || '[]') || []; } catch (e) {}
    if (!st || !st.allItems) return Promise.resolve({ folder: queued.length > 0, files: {} });
    return Promise.resolve(st.allItems()).then(function (items) {
      var files = {};
      (items || []).forEach(function (it) { if (it && it.fileId && it.kind !== 'folder') files[it.fileId] = true; });
      queued.forEach(function (id) { files[id] = true; });
      return { folder: (items || []).some(function (it) { return it && it.id === 'sys_purchases'; }) || queued.length > 0, files: files };
    }, function () { return { folder: queued.length > 0, files: {} }; });
  }
  function whatOf(r) {
    if (r.kind === 'pass') return t('pass.name');
    var name = r.tier && SUB.TIERS[r.tier] ? t(r.tier + '.name') : (r.tier || '?');
    return name + ' · ' + (r.period === 'yearly' ? t('txYearly') : r.period === 'monthly12' ? t('receipt.period.monthly12') : t('txMonthly'));
  }
  function amountOf(r) {
    if (r.price) return '$' + r.price + ' ' + (r.currency || 'USD');
    // No charge recorded here (a web plan): the catalog price for its period, said as the list price.
    var row = r.kind === 'pass' ? SUB.PASS_PRESETS.pass4h : (r.tier && SUB.TIERS[r.tier]) || null;
    if (!row) return '';
    var p = r.kind === 'pass' ? row.price : r.period === 'yearly' ? row.priceYear : row.price;
    return p ? t('txListPrice', { price: p }) : '';
  }
  // -> { text, why, cls } for one row.
  function statusOf(r, byId) {
    var nowS = Date.now() / 1000;
    if (r.kind === 'pass') {
      if (r.start > nowS + 60) return { text: t('txPassLater', { when: clock(r.start) + ', ' + day(r.start) }), cls: 'on' };
      if (r.live) return { text: r.end ? t('txPassOn', { until: clock(r.end) + ', ' + day(r.end) }) : t('heldPassNever'), cls: 'on' };
      return { text: t('txPassEnded', { date: r.end ? day(r.end) : '' }), cls: 'off' };
    }
    if (r.pending) {
      var started = r.at ? dayMs(r.at) : '';
      if (r.continuedAs) return { text: t('txContinued'), why: t('txContinuedWhy', { date: started }), cls: 'off' };
      if (r.status === 'EXPIRED' || r.status === 'CANCELLED') return { text: t('txNotFinished'), why: t('txPendingWhy', { date: started }), cls: 'off' };
      return { text: t('txPending'), why: t('txPendingWhy', { date: started }), cls: 'pending' };
    }
    if (r.refused) return { text: t('txMoved'), why: t('txMovedWhy'), cls: 'off' };
    if (r.replacedBy) {
      var nb = r.replacedBy.tier && SUB.TIERS[r.replacedBy.tier] ? t(r.replacedBy.tier + '.name') : r.replacedBy.id;
      return { text: t('txReplaced', { plan: nb }), cls: 'off' };
    }
    var until = r.until || r.exp;
    if (r.status === 'CANCELLED') return until && until > nowS && r.live ? { text: t('txCancelledEnds', { date: day(until) }), cls: 'on' } : { text: t('txCancelled'), cls: 'off' };
    if (r.status === 'SUSPENDED') return { text: t('txSuspended'), cls: 'off' };
    if (r.live) {
      var renews = (r.status === 'ACTIVE' || r.status === 'APPROVED') && r.paidThrough && r.paidThrough > nowS ? r.paidThrough : null;
      return { text: renews ? t('txRenews', { date: day(renews) }) : t('txActiveUntil', { date: day(until) }), cls: 'on' };
    }
    // Ended: the date it ended, when this browser knows one in the past (a lapsed license's end is not that date).
    var ended = [r.until, r.paidThrough, r.exp].filter(function (x) { return x && x <= nowS; }).sort(function (a, b) { return b - a; })[0];
    if (r.paid) return { text: ended ? t('txExpiredOn', { date: day(ended) }) : t('txExpired'), cls: 'off' };
    return { text: t('txUnconfirmed'), cls: 'off' };
  }
  // How the plan's key came to this browser (the latest one), said under its status.
  function originOf(r) {
    if (!r.via || !r.viaAt || r.keys < 1) return '';
    var d = dayMs(r.viaAt);
    return r.via === 'restore' ? t('txRestored', { date: d }) : r.via === 'move' ? t('txCopiedHere', { date: d })
      : r.via === 'rekey' ? t('txRekeyed', { date: d }) : r.via === 'file' ? t('txFromFile', { date: d }) : '';
  }
  function copyBtn(text) {
    var b = el('button', 'tx-copy', t('pmCopy'));
    b.type = 'button';
    b.setAttribute('aria-label', t('pmCopy') + ' ' + text);
    b.addEventListener('click', function () {
      var done = function () { say(t('txCopiedId') + ': ' + text); };
      try { navigator.clipboard.writeText(text).then(done, function () {}); } catch (e) {}
    });
    return b;
  }
  function cell(tr, label, cls) { var td = el('td', cls || null); td.setAttribute('data-label', label); tr.appendChild(td); return td; }
  function paintPurchases() {
    var host = $('pm-tx');
    if (!host || !MS().purchases) return Promise.resolve();
    return Promise.all([MS().purchases().catch(function () { return []; }), homeScreen()]).then(function (got) {
      var rows = got[0] || [], home = got[1];
      host.textContent = '';
      // The Purchases button: opens the folder, or says there is none on this Home Screen.
      var pb = $('pm-purchases');
      if (pb) {
        pb.href = folderLink('');
        pb.hidden = !home.folder;
        show('pm-purchases-none', !home.folder);
      }
      var hiddenN = rows.filter(function (r) { return r.hidden; }).length;
      var list = rows.filter(function (r) { return showHidden || !r.hidden; });
      var lost = MS().pendingCheckout ? MS().pendingCheckout() : null;
      if (lost && lost.lost && !rows.some(function (r) { return r.live; })) host.appendChild(el('p', 'note', t('pendingLost')));
      if (!rows.length) {
        var none = el('div', 'tx-none');
        none.id = 'pm-tx-none';
        none.appendChild(el('p', null, t('txNone')));
        var help = el('p', 'quiet');
        var a1 = el('a', null, t('pmRecvTitle')); a1.href = '#get';
        a1.addEventListener('click', function (e) { e.preventDefault(); openSection('get'); });
        var a2 = el('a', null, t('pmRestoreGo')); a2.href = '#restore';
        a2.addEventListener('click', function (e) { e.preventDefault(); openSection('sec-restore'); });
        help.appendChild(document.createTextNode(t('txNoneHelp') + ' '));
        help.appendChild(a1); help.appendChild(document.createTextNode(' · ')); help.appendChild(a2);
        none.appendChild(help);
        host.appendChild(none);
      } else {
        var table = el('table', 'tx');
        table.id = 'pm-tx-table';
        var head = el('tr');
        ['txDate', 'txWhat', 'txAmount', 'txId', 'txStatus', ''].forEach(function (k) { head.appendChild(el('th', null, k ? t(k) : '')); });
        var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
        var tb = el('tbody');
        var byId = {}; rows.forEach(function (r) { byId[r.id] = r; });
        list.forEach(function (r) {
          var tr = el('tr', r.hidden ? 'hid' : null);
          tr.dataset.id = r.id;
          var st = statusOf(r, byId);
          tr.dataset.status = st.cls;
          cell(tr, t('txDate'), 'd').textContent = r.at ? when(r.at) : '';
          cell(tr, t('txWhat'), 'w').textContent = whatOf(r);
          cell(tr, t('txAmount'), 'a').textContent = amountOf(r);
          var idc = cell(tr, r.rail === 'play' ? t('receipt.method.play') : r.rail === 'appstore' ? t('receipt.method.appstore') : t('txId'), 'i');
          var pid = r.kind === 'pass' ? r.orderId : r.id;
          if (pid) {
            var code = el('code', null, shortId(pid)); code.title = pid;
            idc.appendChild(code); idc.appendChild(copyBtn(pid));
          }
          var sc = cell(tr, t('txStatus'), 's');
          var stl = el('span', 'st ' + st.cls, st.text);
          sc.appendChild(stl);
          if (r.inUse && r.live && rows.filter(function (x) { return x.live && x.kind === 'plan'; }).length > 1) sc.appendChild(el('span', 'badge', t('current')));
          if (st.why) sc.appendChild(el('p', 'why', st.why));
          var o = originOf(r); if (o) sc.appendChild(el('p', 'why', o));
          var ac = cell(tr, '', 'x');
          var acts = el('div', 'row');
          if (r.receipt && home.files[r.receipt]) {
            var ra = el('a', 'btn', t('txReceipt'));
            ra.href = folderLink(r.receipt); ra.target = '_blank'; ra.rel = 'noopener';
            acts.appendChild(ra);
          }
          if (st.cls === 'pending' && !r.hidden) {
            var go = el('button', 'go', t('pendingContinue')); go.type = 'button';
            go.addEventListener('click', function () {
              if (busy) return; busy = true; say(t('opening'));
              MS().continuePurchase(r.id, say).then(function (x) {
                return x && x.licenseJson ? t('thanks') : x && x.status === 'APPROVAL_PENDING' ? SUB.TEXT.pending : t('notConfirmed');
              }).then(say, function (e) { say(String((e && e.message) || e)); }).then(function () { busy = false; return paint(); });
            });
            acts.appendChild(go);
          }
          var hb = el('button', 'tx-hide', r.hidden ? t('txUnhide') : t('txHide')); hb.type = 'button';
          hb.addEventListener('click', function () {
            if (busy) return; busy = true;
            MS().hidePurchase(r.id, !r.hidden).then(function (ok) { if (ok === false) say(t('thanks')); }, function () {}).then(function () { busy = false; return paint(); });
          });
          acts.appendChild(hb);
          ac.appendChild(acts);
          tb.appendChild(tr);
        });
        table.appendChild(tb);
        if (list.length) host.appendChild(table);
        else host.appendChild(el('p', 'quiet', t('txAllHidden')));
      }
      var tg = $('pm-tx-hidden');
      if (tg) {
        tg.hidden = !hiddenN;
        tg.textContent = showHidden ? t('txHideHidden') : t('txShowHidden', { n: hiddenN });
      }
    });
  }
  function paintReceipt(c) {
    var host = $('pm-receipt');
    if (!host) return;
    host.textContent = '';
    host.hidden = true;
    try { paintPurchases(); } catch (e0) {}
    var plan = GifOS.receiptPlan;
    if (!plan || typeof plan.rows !== 'function' || typeof plan.mount !== 'function') return;
    var shown = 0, firstFiles = null;
    receiptSets().forEach(function (set) {
      var list = [];
      try { list = plan.rows(set.files) || []; } catch (e2) { return; }
      if (!list.length) return;
      if (!shown) host.appendChild(el('h3', null, t('txDetails')));
      try { plan.mount(host, list, { files: set.files }); } catch (e3) { return; }
      // One slip per plan: the first keeps the slip's id, the later ones are numbered.
      try { var last = host.lastChild; if (shown && last && last.id === 'pm-slip') last.id = 'pm-slip-' + shown; } catch (e5) {}
      if (!firstFiles) firstFiles = set.files;
      shown++;
    });
    if (!shown) return;
    host.hidden = false;
    try { if (typeof plan.foot === 'function') plan.foot(host, null, firstFiles); } catch (e4) {}
  }

  function show(id, on) { var n = $(id); if (n) n.hidden = !on; }
  function planLabel(tier) { return tier && SUB.TIERS[tier] ? t(tier + '.name') : (tier || ''); }
  function paintMeetings(h) {
    var ul = $('pm-meetings-list');
    if (!ul) return;
    ul.textContent = '';
    var list = (h && h.meetings) || [];
    if (!list.length) { ul.appendChild(el('li', null, t('pmMeetingsNone'))); return; }
    list.forEach(function (m) { ul.appendChild(el('li', null, m.name || t('pmElsewhere'))); });
  }
  function paintYour(c) {
    var held = !!(c && c.sub);
    var paypal = held && /^I-/.test(String(c.sub.subId || '')) && c.sub.status !== 'cancelled';
    show('pm-meetings', held);
    show('pm-file-get', held);
    show('pm-give', held);
    show('pm-move', held && !arrival.move);
    show('pm-pay', paypal);
    show('pm-manage-row', paypal);
    show('pm-signout-wrap', held);
    show('sec-cancel', held);
    show('yp-change', held);
    if (!held || !MS().heldMeetings) { paintMeetings(null); return; }
    return MS().heldMeetings().then(paintMeetings, function () { paintMeetings(null); });
  }
  function setMove(msg) { var n = $('pm-move-status'); if (n) n.textContent = msg || ''; }
  function hideQr() { var q = $('pm-qr'); if (q) { q.hidden = true; q.textContent = ''; } }
  function drawQr(text) {
    var box = $('pm-qr');
    if (!box) return;
    box.hidden = false;
    try {
      if (typeof qrcode !== 'function') return;
      var q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) {}
  }
  var send = null;
  function endSend(msg) {
    if (send) {
      if (send.timer) clearTimeout(send.timer);
      var box = send.box;
      send.dead = true;
      send = null;
      var P = PM();
      if (box && P) P.closeBox(box).catch(function () {});
    }
    hideQr();
    var live = $('pm-move-live');
    if (live) live.hidden = true;
    if (msg) setMove(msg);
  }
  function beginSend() {
    var P = PM();
    if (!P || !crypto || !crypto.getRandomValues) return;
    if (send) endSend('');
    var chan = crypto.getRandomValues(new Uint8Array(16));
    var K = crypto.getRandomValues(new Uint8Array(32));
    return P.boxId(chan).then(function (box) {
      var origin = '';
      try { origin = location.origin; } catch (e) {}
      var url = P.link(origin, chan, K);
      var live = $('pm-move-live');
      if (live) live.hidden = false;
      var link = $('pm-link');
      if (link) link.textContent = url;
      drawQr(url);
      send = { chan: chan, K: K, box: box, expect: null, pub: null, typed: '', dead: false, tried: false, timer: null };
      send.timer = setTimeout(function () { endSend(t('pmExpired')); }, P.LIFE_MS);
      return P.openBox(box);
    }).then(function (r) {
      if (!send) return;
      if (!r || !r.ok) { endSend(t('pmFailed')); return; }
      setMove(t('pmWaiting'));
      var s = send;
      return P.getUntil(s.box, 'hello', Date.now() + P.LIFE_MS, function () { return send === s && !s.dead; }).then(function (ct) {
        return P.openHello(s.K, s.chan, s.box, ct).then(function (pub) {
          return P.codeOf(s.K, s.chan, pub).then(function (code) { return { pub: pub, code: code }; });
        });
      }).then(function (got) {
        if (send !== s) return;
        s.expect = got.code;
        s.pub = got.pub;
        if (s.typed) submitCode(s.typed);
      }, function () { if (send === s) endSend(t('pmExpired')); });
    }, function () { endSend(t('pmFailed')); });
  }
  function submitCode(raw) {
    var digits = String(raw || '').replace(/\D/g, '').slice(0, 6);
    var input = $('pm-code');
    if (input && input.value !== digits) input.value = digits;
    if (!send || digits.length < 6) return;
    if (!send.expect) { send.typed = digits; setMove(t('pmWaiting')); return; }
    if (send.tried) return;
    send.tried = true;
    if (digits !== send.expect) { endSend(t('pmCodeBad')); return; }
    var s = send;
    var P = PM();
    setMove(t('pmWorking'));
    MS().movePackage().then(function (pkg) { return P.sealPkg(s.K, s.chan, s.box, s.pub, pkg); }).then(function (ct) {
      return P.put('pkg', s.box, ct);
    }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.body && r.body.error) || t('pmFailed'));
      if (s.timer) clearTimeout(s.timer);
      if (send === s) send = null;
      hideQr();
      setMove(t('pmSent'));
    }, function (e) { if (send === s) endSend(t('pmFailed')); say(String((e && e.message) || e)); });
  }
  function copyLink() {
    var text = ($('pm-link') && $('pm-link').textContent) || '';
    var done = function () { setMove(t('pmCopied')); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, done); return; }
    } catch (e) {}
    done();
  }
  function putHello(P, box, ct) {
    var until = Date.now() + P.LIFE_MS;
    function once() {
      return P.put('hello', box, ct).then(function (r) {
        if (r && r.ok) return;
        // Another device answered this code first: never show or use a code for it (the holder would see a mismatch anyway).
        if (r && (r.status === 409 || r.status === 410)) { var big = $('pm-recv-code'); if (big) big.textContent = ''; throw new Error(t('pmUsed')); }
        if (Date.now() >= until) throw new Error(t('pmExpired'));
        return new Promise(function (res) { setTimeout(res, GifOS.timings.MOVE_HELLO_RETRY_MS); }).then(once);
      });
    }
    return once();
  }
  // A plan as the person can recognise it: its name, and the PayPal subscription id where it has one (what PayPal and
  // the receipts show).
  function planId(p) { return /^I-/.test(String(p.subId || '')) ? t('pmRestorePlanId', { plan: planLabel(p.tier), id: p.subId }) : planLabel(p.tier); }
  // A plan that arrived by a link is added only after a yes: the card says which plan it is and whose, and what it does
  // to the plan this device uses now.
  function askAdd(o) {
    var box = $('pm-add-body');
    if (!box) return Promise.resolve(false);
    box.textContent = '';
    var line = function (text, tag) { var p = el('p'); p.appendChild(tag ? el(tag, null, text) : document.createTextNode(text)); box.appendChild(p); };
    var same = o.using && planLabel(o.using.tier) === planLabel(o.plan.tier);
    var now = o.using && (same ? planId(o.using) : planLabel(o.using.tier)), next = same ? planId(o.plan) : planLabel(o.plan.tier);
    line(planId(o.plan), 'b');
    line(t('pmAddWhose'));
    if (o.storage) line(t('pmAddLib'));
    if (!o.on) line(t('pmAddEnded'));
    line(o.held ? t('pmAddSame') : !o.using ? t('pmAddNone') : o.takes ? t('pmAddInstead', { old: now, plan: next }) : t('pmAddBeside', { old: now, plan: next }));
    if (o.passes) line(t('pmAddPasses', { n: o.passes }));
    return askFirst('pm-add-ask');
  }
  function maybeInstall(pkg) {
    var cred = pkg && pkg.credential;
    if (!cred) return Promise.reject(new Error(t('pmFailed')));
    return MS().planOffer(pkg).then(askAdd).then(function (go) {
      if (!go) return false;
      return MS().installCreds(cred, pkg.wallet || null, 'move', Array.isArray(pkg.wallets) ? pkg.wallets : null).then(function () { return true; });
    });
  }
  function beginReceive(token) {
    var P = PM();
    if (!P) return;
    var parsed = P.parseMove(token);
    var recv = $('pm-recv');
    if (recv) recv.hidden = false;
    var status = function (msg) { var n = $('pm-recv-status'); if (n) n.textContent = msg || ''; };
    if (!parsed) { status(t('pmFailed')); return; }
    status(t('pmWaiting'));
    i18n.load('meet');   // the words of a plan that cannot be added (js/meet-subs.js tx)
    return P.boxId(parsed.chan).then(function (box) {
      return P.ecdh().then(function (eB) {
        return P.codeOf(parsed.K, parsed.chan, eB.pub).then(function (code) {
          // The code shows only once this device holds the box's hello: a used or expired link never shows one.
          return P.sealHello(parsed.K, parsed.chan, box, eB.pub).then(function (ct) { return putHello(P, box, ct); }).then(function () {
            var big = $('pm-recv-code');
            if (big) big.textContent = code;
            return P.getUntil(box, 'pkg', Date.now() + P.LIFE_MS);
          }).then(function (ct) { return P.openPkg(parsed.K, parsed.chan, box, eB.privateKey, ct); }).then(maybeInstall);
        });
      });
    }).then(function (installed) { status(t(installed ? 'pmRecvDone' : 'pmAddNot')); if (installed) return paint(); }, function (e) {
      var big = $('pm-recv-code'); if (big) big.textContent = '';
      status(e && e.used ? t('pmUsed') : e && (e.expired || e.gone) ? t('pmExpired') : (String((e && e.message) || e) || t('pmFailed')));
    });
  }
  function showRestore(grant) {
    var P = PM();
    if (!P) return;
    var g;
    try { g = P.decodeGrant(grant); } catch (e) { say(t('pmFailed')); return; }
    var ask = $('pm-restore-ask');
    if (ask) ask.hidden = false;
    var subs = g.subs || [];
    // One PayPal account can hold several plans, even two of the same plan: each button names its own plan, and two
    // that read the same also name their PayPal subscription id (what PayPal itself shows), so no two buttons read alike.
    var names = subs.map(function (s) { return planLabel(s.tier); });
    var labels = subs.map(function (s, i) {
      var same = names.filter(function (n) { return n === names[i]; }).length > 1;
      return same && s.id ? t('pmRestorePlanId', { plan: names[i], id: s.id }) : names[i];
    });
    var q = $('pm-restore-q');
    if (q) q.textContent = subs.length > 1 ? t('pmRestoreQMany', { n: subs.length }) : t('pmRestoreQ', { plan: labels.filter(Boolean).join(', ') });
    var storage = subs.some(function (s) { var row = SUB.TIERS[s.tier]; return !!(row && row.storage); });
    var lib = $('pm-restore-lib');
    if (lib) { lib.hidden = !storage; if (storage) lib.textContent = t('pmLibWarn'); }
    var acts = $('pm-restore-acts');
    var yes = $('pm-restore-yes');
    if (yes && yes.parentNode) yes.parentNode.removeChild(yes);
    if (acts) acts.textContent = '';
    subs.forEach(function (s, i) {
      var b = (i === 0 && yes) ? yes : el('button', 'go', t('pmRestoreYes'));
      b.type = 'button';
      b.id = i === 0 ? 'pm-restore-yes' : ('pm-restore-yes-' + i);
      b.hidden = false;
      b.textContent = subs.length > 1 ? t('pmRestoreUse', { plan: labels[i] }) : t('pmRestoreYes');
      b.dataset.sub = s.id || '';
      b.onclick = function () { doClaim(grant, s); };
      if (acts) acts.appendChild(b);
    });
    if (!subs.length && yes) yes.hidden = true;
    openSection('sec-restore');
  }
  function doClaim(grant, sub) {
    var P = PM();
    if (!P || !sub || !sub.id || busy) return;
    busy = true;
    say(t('pmWorking'));
    P.claim(grant, sub.id).then(function (cred) { return MS().installCreds(cred, null, 'restore'); }).then(function () {
      say(t('pmRecvDone'));
      return paint();
    }, function (e) { say(String((e && e.message) || e)); }).then(function () { busy = false; });
  }
  function scrollToId(id) { var n = $(id); if (n && n.scrollIntoView) n.scrollIntoView(); }
  // A closed section opens before it is shown.
  function openSection(id) { var n = $(id); if (!n) return; n.open = true; if (n.scrollIntoView) n.scrollIntoView(); }
  function arrive() {
    if (arrival.scroll === 'move') scrollToId('pm-move');
    else if (arrival.scroll === 'restore') openSection('sec-restore');
    else if (arrival.scroll === 'get') openSection('get');
    if (arrival.restore) showRestore(arrival.restore);
    if (arrival.move) return beginReceive(arrival.move);
  }
  var wired = false;
  function on(id, fn) { var n = $(id); if (n) n.addEventListener('click', fn); }
  function wire() {
    if (wired) return;
    wired = true;
    on('pm-tx-hidden', function () { showHidden = !showHidden; return paintPurchases(); });
    on('pm-file-get', function () {
      if (!MS().downloadFile) return;
      MS().downloadFile().then(function () { say(t('pmSaved')); }, function (e) { say(String((e && e.message) || e)); });
    });
    // Give this plan: the one file that holds the plan's key. It asks first and says what the file is.
    on('pm-give', function () {
      askFirst('pm-give-ask').then(function (yes) {
        if (!yes || !MS().giveFile) return;
        MS().giveFile().then(function () { say(t('pmGiven')); }, function (e) { say(String((e && e.message) || e)); });
      });
    });
    var pick = $('pm-file-use');
    if (pick) pick.addEventListener('change', function () {
      var f = pick.files && pick.files[0];
      if (!f || !MS().useFile) return;
      say(t('pmWorking'));
      i18n.load('meet');
      show('pm-key-note', false);
      f.arrayBuffer().then(function (b) { return MS().useFile(new Uint8Array(b)); }).then(function (st) {
        say(t('pmRecvDone'));
        // The file held the plan's key: copies of it can use the plan. Offer (never force) the re-key, where the plan has one.
        var took = st && st.took;
        if (took && took.keyFile && took.plan) {
          show('pm-key-note', true);
          show('pm-key-stop', /^I-/.test(String(took.plan)));
        }
        return paint();
      }, function (e) { say(String((e && e.message) || e)); });
    });
    on('pm-key-stop', function () { var b = $('pm-signout'); if (b) b.click(); });
    on('held-get', function (e) { if (e && e.preventDefault) e.preventDefault(); openSection('get'); });
    on('yp-change', function () { openSection('sec-cancel'); });
    on('pm-move-go', function () { var p = beginSend(); if (p && p.catch) p.catch(function (e) { endSend(t('pmFailed')); say(String((e && e.message) || e)); }); });
    on('pm-copy', copyLink);
    on('pm-code-go', function () { submitCode(($('pm-code') && $('pm-code').value) || ''); });
    var code = $('pm-code');
    if (code) code.addEventListener('input', function () { submitCode(code.value); });
    on('pm-restore', function () {
      var P = PM();
      if (!P) return;
      var subIn = $('pm-restore-sub');
      var subId = subIn ? String(subIn.value || '').trim() : '';
      if (subId && !/^I-[A-Za-z0-9]{4,40}$/.test(subId)) { say(t('pmRestoreSubBad')); return; }
      // Restoring stops the plan on every other device: ask first. Nothing is sent to PayPal until Restore here.
      askFirst('pm-restore-confirm').then(function (yes) {
        if (!yes) return;
        var P2 = PM();
        if (!P2) return;
        P2.restoreStartUrl(subId || null).then(function (u) { location.assign(u); }, function (e) { say(String((e && e.message) || e) || t('pmFailed')); });
      });
    });
    on('pm-signout', function () {
      askFirst('pm-signout-ask').then(function (yes) {
        var P = PM();
        if (!yes || !P || !MS().credential || !MS().installCreds) return;
        say(t('pmWorking'));
        MS().credential().then(function (c) { return P.rekey(c); }).then(function (cred) { return MS().installCreds(cred, null, 'rekey'); }).then(function () {
          say(t('pmSignedOut'));
          return paint();
        }, function (e) { say(String((e && e.message) || e)); });
      });
    });
  }

  // Restoring here and stopping the plan on other devices ask first (js/ask-first.js). Turning off auto-renew is not
  // done on this page: a quiet link at the end of "Change plan or auto-renew" leads to its own page, /auto-renew.
  function askFirst(id) { return GifOS.askFirst ? GifOS.askFirst(id) : Promise.resolve(false); }

  function legal() {
    var p = $('legal');
    p.textContent = '';
    var a = function (href, text) { var x = el('a', null, text); x.href = href; x.target = '_blank'; x.rel = 'noopener'; return x; };
    p.appendChild(document.createTextNode(t('agreePre')));
    p.appendChild(a('/terms/meet', t('terms')));
    p.appendChild(document.createTextNode(t('and')));
    p.appendChild(a('/privacy/meet', t('privacy')));
    p.appendChild(document.createTextNode('. ' + t('charges')));
  }

  // OPENED BY AN EMBED (#embedpass): the player is a frame on another site, where this browser may keep the frame's storage
  // apart from gifos.app's own. This window is gifos.app itself, so the four-hour pass is bought here as always; once a
  // live pass is held it goes back to the frame that opened this window (its origin only) and the window closes.
  function embedPassBack() {
    var op = null; try { op = window.opener; } catch (e) {}
    if (!op || String(location.hash) !== '#embedpass') return;
    say(t('embedPassLead'));
    var sent = false;
    var scrolled = false;
    var tick = function () {
      if (sent) return;
      if (!scrolled) { var li = document.querySelector('li.plan[data-plan="pass"]'); if (li) { scrolled = true; try { li.scrollIntoView({ block: 'center' }); } catch (e) {} } }
      MS().livePass().then(function (lp) {
        if (!lp || sent) return;
        return MS().wallet().then(function (w) {
          if (!w || sent) return;
          sent = true;
          try { op.postMessage({ gifos: 'embedpass', wallet: w }, location.origin); } catch (e) {}
          say(t('embedPassSent'));
          setTimeout(function () { try { window.close(); } catch (e) {} }, GifOS.timings.SUBS_POLL_MS);   // long enough to read the line
        });
      }).catch(function () {});
    };
    setInterval(tick, GifOS.timings.SUBS_POLL_MS); tick();
  }

  function start() {
    document.title = t('titleTab');
    document.querySelectorAll('[data-t]').forEach(function (n) { n.textContent = i18n.t(n.getAttribute('data-t')); });
    legal();
    wire();
    embedPassBack();
    paint().then(function () { return arrive(); }).catch(function (e) { say(String((e && e.message) || e)); });
  }
  function boot() {
    if (!i18n || !SUB || !MS()) return;
    i18n.load(['subscription', 'charge']).then(start, start);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
