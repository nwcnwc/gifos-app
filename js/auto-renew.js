/*
 * auto-renew.js — the /auto-renew page: the one place a plan's auto-renew is turned off.
 *
 * Reached from /subscription only (Change plan or auto-renew, then the quiet "Turn off auto-renew…" link). It shows the
 * plan this browser holds, the day it renews and what turning auto-renew off means, with Keep my plan first. The page's
 * own "Turn off auto-renew" button only opens the ask-first dialog (js/ask-first.js); the pay service's cancel
 * (the purchase handle's cancel) is sent from renewOff alone, after that dialog says yes. The plan keeps working until its
 * paid-through date and is never charged again.
 * ES5, like /subscription (Safari 12).
 */
(function () {
  'use strict';
  var GifOS = window.GifOS = window.GifOS || {};
  var i18n = GifOS.i18n;
  var SUB = GifOS.sub;
  // the purchase handle, taken as this script runs (GifOS.takePurchases is gone once the page has loaded)
  var P = GifOS.takePurchases ? GifOS.takePurchases('autoRenew') : null;
  var MS = function () { return P; };
  var $ = function (id) { return document.getElementById(id); };
  var t = function (k, p) { return i18n ? i18n.t('subscription.' + k, p) : k; };
  var day = function (sec) { try { return i18n.fmt.date(new Date(sec * 1000)); } catch (e) { return ''; } };
  var busy = false;
  var held = null;   // {tier, until}: the PayPal plan whose auto-renew this page turns off
  function say(text) { var s = $('say'); s.textContent = text || ''; s.hidden = !text; }
  function none(text) { var n = $('ar-none'); n.textContent = text; n.hidden = false; $('ar-plan').hidden = true; }

  function paint() {
    return MS().keepFresh().catch(function () {}).then(function () { return MS().credentialsNow(); }).catch(function () { return { sub: null }; }).then(function (c) {
      var sub = c && c.sub;
      held = null;
      if (!sub) return none(t('arNone'));
      var until = sub.renews || sub.until;
      if (!/^I-/.test(String(sub.subId || ''))) return none(t('arStore'));
      if (sub.status === 'cancelled') return none(t('arAlready', { until: day(sub.until) }));
      held = { tier: sub.tier, until: until };
      var name = sub.tier && SUB.TIERS[sub.tier] ? t(sub.tier + '.name') : String(sub.tier || '');
      $('ar-name').textContent = name;
      $('ar-when').textContent = t('arPlan', { plan: name, until: day(until) });
      $('ar-what').textContent = t('arWhat', { until: day(until) });
      $('ar-none').hidden = true;
      $('ar-plan').hidden = false;
    });
  }

  // Turn off auto-renew: the only way to the pay service's /gifos/sub/cancel on the site, after askFirst says yes.
  function renewOff() {
    if (!held) return;
    var until = held.until;
    $('pm-cancel-body').textContent = until ? t('renewOffBody', { until: day(until) }) : t('renewOffBodyNoDate');
    return GifOS.askFirst('pm-cancel-ask').then(function (yes) {
      if (!yes || !MS().cancel || busy) return;
      busy = true;
      say(t('pmWorking'));
      return MS().cancel().then(function (st) {
        var end = (st && st.until) || until;
        say(end ? t('renewOffDone', { until: day(end) }) : t('renewOffDoneNoDate'));
        $('ar-off').hidden = true;
        $('ar-keep').textContent = t('arBack');
      }, function (e) { say(String((e && e.message) || e)); }).then(function () { busy = false; });
    });
  }

  function start() {
    document.title = t('arTitleTab');
    document.querySelectorAll('[data-t]').forEach(function (n) { n.textContent = i18n.t(n.getAttribute('data-t')); });
    var off = $('ar-off');
    if (off) off.addEventListener('click', renewOff);
    paint().catch(function (e) { say(String((e && e.message) || e)); });
  }
  function boot() {
    if (!i18n || !SUB || !MS() || !GifOS.askFirst) return;
    i18n.load(['subscription', 'charge']).then(start, start);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
