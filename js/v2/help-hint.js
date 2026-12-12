/*
 * PDFLokal — v2/help-hint.js  (answer a "how do I" question where it is typed)
 * ============================================================================
 * People who cannot find a tool tap "Ada masukan?" and ask there, because it is
 * the only place in the editor to ask anything. The form is anonymous, so the
 * question can never be answered after it is sent. This answers it before:
 * while the note is typed, core/help-topics.js picks the topic, and one line
 * under the note says where the tool is. Where the answer is a tool we can
 * open (Unduh, Teks, the photo picker), one button does it.
 *
 * WHAT IT DOES NOT DO. It adds nothing anywhere else in the app: someone who
 * never asks never sees it. It never sends the note, never changes it, and
 * never stops Kirim: the note still goes to Fauzan as before, so he still
 * learns what people could not find. The only new data is `help_hint`, which
 * carries the topic and nothing typed.
 *
 * THE BUTTON SHOWS ONLY WHERE IT WORKS: a file is open (body is not
 * .is-empty) and the control it presses is enabled. On the landing page, or
 * before a file is open, the line alone answers.
 *
 * PHOTOS ON A PHONE. Below 900px the toolbar hides Gambar (decision
 * 2026-10-23, waiting for an overflow menu), so a phone has no visible way to
 * add a photo. Pressing the hidden button still runs the tool (the click
 * handler reads data-tool, not visibility) and opens the picker, so the
 * button here is, for now, a phone's one door to it.
 *
 * COPY: every string is a draft under help.* in js/locales, marked
 * TODO(copy). Fauzan's words replace them.
 */
import { matchHelpTopic } from '../core/help-topics.js';
import { isIOS } from '../core/ios.js';
import { t as tr } from '../lib/i18n.js';
import { tel } from './telemetry.js';

// The answer line per topic. A function so each tr() key is written out in
// full, which is what the i18n call-site test reads.
const ANSWER = {
  unduh: () => `${tr('help.unduh')} ${isIOS(globalThis.navigator || {}) ? tr('sheet.toast.savedToIos') : tr('sheet.toast.savedTo')}`,
  foto: () => tr('help.foto'),
  ukuran: () => tr('help.ukuran'),
  geser: () => tr('help.geser'),
  isi: () => tr('help.isi'),
};

// The control each act presses, and its label. Topics with no entry answer
// with the line alone: resizing and moving need a text already on the page,
// and pointing at one is something the line does better than a button.
const ACT = {
  unduh: { sel: '#btn-download', label: () => tr('help.act.unduh') },
  foto: { sel: '#toolbar .tool[data-tool="gambar"]', label: () => tr('help.act.foto') },
  isi: { sel: '#toolbar .tool[data-tool="text"]', label: () => tr('help.act.isi') },
};

let box = null;
let textEl = null;
let actEl = null;
let current = null;           // the topic on show, or null
const shownThisOpen = new Set();

function target(topic) {
  const a = ACT[topic];
  if (!a || document.body.classList.contains('is-empty')) return null;
  const el = document.querySelector(a.sel);
  return el && !el.disabled ? el : null;
}

function show(topic) {
  if (!box) return;
  current = topic;
  if (!topic) { box.hidden = true; return; }
  textEl.textContent = ANSWER[topic]();
  const el = target(topic);
  actEl.hidden = !el;
  if (el) actEl.textContent = ACT[topic].label();
  box.hidden = false;
  if (!shownThisOpen.has(topic)) {
    shownThisOpen.add(topic);
    tel('help_hint', { action: 'shown', topic });
  }
}

/** Call on every open of the dialog: no answer carried over from last time. */
export function resetHelpHint() {
  shownThisOpen.clear();
  show(null);
}

/**
 * Wire the hint into the feedback dialog.
 *   dlg:    the <dialog> (closed before an act runs, so the tool is reachable)
 *   noteEl: the note's <textarea>
 */
export function initHelpHint(dlg, noteEl) {
  box = dlg && dlg.querySelector('#fb-help');
  textEl = box && box.querySelector('#fb-help-text');
  actEl = box && box.querySelector('#fb-help-act');
  if (!box || !textEl || !actEl || !noteEl) { box = null; return; }

  noteEl.addEventListener('input', () => {
    const topic = matchHelpTopic(noteEl.value);
    if (topic !== current) show(topic);
  });

  actEl.addEventListener('click', () => {
    const topic = current;
    const el = topic && target(topic);
    if (!el) return;
    tel('help_hint', { action: 'act', topic });
    dlg.close();
    // Teks is a toggle: pressing it when it is already armed would disarm it.
    if (topic === 'isi' && el.getAttribute('aria-pressed') === 'true') return;
    el.click();
  });
}
