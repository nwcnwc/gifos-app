/*
 * ask-first.js — the one confirm for every button that ends or moves something paid (turning off auto-renew, restoring
 * a plan here, stopping it on other devices). GifOS.askFirst(id) shows the dialog with that id and answers true or false.
 *
 * The dialog is a popup-library card (js/dialog.js): .dlg-backdrop > .dlg-box with its words and a .dlg-actions row that
 * holds the safe button (.keep) first and the button that ends something (.end), named for what it does. The safe button
 * has focus; Escape, the dimmed backdrop and the safe button answer no. Only the .end button answers yes, and only once
 * the dialog has been on screen PAY_CONFIRM_ARM_MS: the second tap of a double tap, or a tap aimed at what was under the
 * pointer, never confirms. askFirst sends nothing itself; its caller acts on a yes.
 * ES5, like the pages that load it (Safari 12).
 */
(function (root) {
  'use strict';
  var GifOS = root.GifOS = root.GifOS || {};
  if (GifOS.askFirst) return;
  var asking = null;
  GifOS.askFirst = function (id) {
    var doc = root.document;
    var box = doc.getElementById(id);
    if (!box) return Promise.resolve(false);
    if (asking) asking(false);
    var keep = box.querySelector('button.keep');
    var end = box.querySelector('button.end');
    var back = doc.activeElement;
    var opened = Date.now();
    return new Promise(function (resolve) {
      var done = function (yes) {
        if (asking !== done) return;
        asking = null;
        box.hidden = true;
        doc.removeEventListener('keydown', key, true);
        box.removeEventListener('click', tap);
        try { if (back && back.focus) back.focus(); } catch (e) {}
        resolve(yes === true);
      };
      var key = function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); done(false); return; }
        if (e.key === 'Tab' && keep && end) {   // focus stays in the dialog
          e.preventDefault();
          (doc.activeElement === keep ? end : keep).focus();
        }
      };
      var tap = function (e) {
        var n = e.target;
        if (n === box) done(false);   // the dimmed backdrop
        else if (n === keep) done(false);
        // A tap that lands before the arm time (a double tap, a tap meant for the button beneath) is not a yes.
        else if (n === end && Date.now() - opened >= GifOS.timings.PAY_CONFIRM_ARM_MS) done(true);
      };
      asking = done;
      box.hidden = false;
      doc.addEventListener('keydown', key, true);
      box.addEventListener('click', tap);
      if (keep && keep.focus) keep.focus();
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
