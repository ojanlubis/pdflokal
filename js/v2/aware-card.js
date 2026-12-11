/*
 * PDFLokal — v2/aware-card.js  (the "Bisa juga" strip, its DOM and its storage)
 * ============================================================================
 * Which tools and for whom is core/aware-card.js; why, the seat's
 * specs/spec-awareness-card.md. The rules this file carries out:
 *
 *   - It is offered when a file opens (first load of a page visit only): that is the one moment that
 *     reaches everyone (81% come once; 13.7% are still there 30 s after a
 *     download). Not to a visitor who arrived with an intent (a tool page,
 *     ?buat=, a homepage card): the editor is already set up for their job.
 *   - It sits OFF the canvas, in the contextual-bar slot under the chrome,
 *     like #format-bar, one z-step below it: people act within 7 s (median),
 *     and the text and signature bars must win when they appear.
 *   - It stays while they work. It goes on a tap of one of its buttons, its ×,
 *     or the first download. A tap or the × answers it for good; a download
 *     only ends this visit's showing.
 *   - Half of the browsers are a holdout: they never see it, and say so on the
 *     rail at the same moment, so the two arms can be compared.
 *
 * deps = {
 *   el,             the #aware-bar element
 *   tel(e, props),  the app's tel wrapper (the rail)
 *   run(key),       app.js: run the tool behind a button
 *   storage,        localStorage-like; defaults to window.localStorage, guarded
 *   random,         for the arm draw (tests)
 * }
 */
import { pickTools, usedToolOf, drawArm, parseState, serializeState } from '../core/aware-card.js';
import { pagesBucket } from '../core/telemetry-schema.js';
import { t as tr } from '../lib/i18n.js';

const KEY = 'pdflokal-aware';

// Literal keys only: tests/core/i18n.test.mjs must see every t() call.
const LABEL = {
  halaman: () => tr('aware.halaman'),
  pisah: () => tr('aware.pisah'),
  gabung: () => tr('aware.gabung'),
  kompres: () => tr('aware.kompres'),
  ttd: () => tr('aware.ttd'),
  gambar: () => tr('aware.gambar'),
};

export function createAwareCard({ el, tel, run, storage = safeStorage(), random = Math.random }) {
  let offered = false; // once per page visit
  let pages = '1';

  const load = () => parseState(storage.get(KEY));
  const save = (s) => storage.set(KEY, serializeState(s));

  function hide() {
    if (!el) return;
    el.classList.remove('show');
    el.replaceChildren();
  }

  function answer(action, tool) {
    const s = load();
    s.answered = true;
    save(s);
    tel('aware_card', { action, tool, pages });
    hide();
  }

  function render(tools) {
    const label = document.createElement('span');
    label.className = 'aw-label';
    label.textContent = tr('aware.label');
    const row = [label];
    for (const key of tools) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aw-tool';
      b.dataset.tool = key;
      b.textContent = LABEL[key]();
      b.addEventListener('click', () => {
        answer('tap', key);
        run(key);
      });
      row.push(b);
    }
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'aw-close';
    x.setAttribute('aria-label', tr('aware.close'));
    x.textContent = '×';
    x.addEventListener('click', () => answer('close', 'none'));
    row.push(x);
    el.replaceChildren(...row);
    el.classList.add('show');
  }

  // A file opened onto an empty editor. `hadIntent`: the visitor declared a job.
  function offer({ pageCount, hadIntent }) {
    if (!el || offered || hadIntent) return;
    offered = true;
    const s = load();
    if (s.answered) return;
    const tools = pickTools(pageCount, s.used);
    if (tools.length === 0) return;
    // An automated browser (Playwright, a crawler) is never drawn into the test:
    // it would pollute both arms, and the strip would sit over the canvas in
    // every other e2e spec half the time. A spec that wants it stores an arm first.
    if (!s.arm && isAutomated()) return;
    if (!s.arm) { s.arm = drawArm(random); save(s); }
    pages = pagesBucket(pageCount);
    if (s.arm === 'holdout') { tel('aware_card', { action: 'holdout', tool: 'none', pages }); return; }
    render(tools);
    tel('aware_card', { action: 'shown', tool: 'none', pages });
  }

  // Every event the app sends passes here (app.js tel wrapper): it records what
  // this browser has used, and the first download ends this visit's showing.
  function observe(event, props) {
    const used = usedToolOf(event, props);
    if (used) {
      const s = load();
      if (!s.used.has(used)) { s.used.add(used); save(s); }
    }
    if (event === 'export' && el?.classList.contains('show')) {
      tel('aware_card', { action: 'download', tool: 'none', pages });
      hide();
    }
  }

  return { offer, observe, hide };
}

function isAutomated() {
  try { return navigator.webdriver === true; } catch { return false; }
}

function safeStorage() {
  return {
    get(k) { try { return window.localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch { /* private mode: this visit only */ } },
  };
}
