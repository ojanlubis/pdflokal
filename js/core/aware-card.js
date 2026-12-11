/*
 * PDFLokal — core/aware-card.js  (the "Bisa juga" card: which tools, for whom)
 * ============================================================================
 * Ojan's ask, 2026-12-11: people do not know what PDFLokal can do, and a tour
 * is annoying, but a hint that is too polite does not raise awareness either
 * ("gapapa gasopan dikit, asal simpel dan efektif"). One strip, shown when a
 * file opens, with four tools as buttons. Spec and the data behind every rule
 * here: the seat's specs/spec-awareness-card.md (replica, 30 days to
 * 2026-12-10).
 *
 * PURE: no DOM, no storage. The UI is js/v2/aware-card.js.
 */

// Card keys, one per button. Each maps to one action in app.js.
export const AWARE_TOOLS = ['halaman', 'pisah', 'gabung', 'kompres', 'ttd', 'gambar'];

// Picked by the opened file's page count (spec, "What"): a one-page file is
// signed, merged, compressed or turned into a picture; on longer files the
// page tools rise with length (16.5% at 1 page, 29.8% at 21+), TTD falls.
const FOR_ONE_PAGE = ['ttd', 'gabung', 'kompres', 'gambar'];
const FOR_MANY_PAGES = ['halaman', 'pisah', 'gabung', 'kompres'];
// When a pick is already known, the next unknown tool takes its place, in this order.
const FILL_ORDER = ['gabung', 'kompres', 'halaman', 'pisah', 'ttd', 'gambar'];

export const MAX_BUTTONS = 4;

// The buttons for a file of `pages` pages, skipping what this browser has used.
// [] means there is nothing left to tell: no card.
export function pickTools(pages, used = new Set()) {
  const first = Number(pages) > 1 ? FOR_MANY_PAGES : FOR_ONE_PAGE;
  const out = first.filter((k) => !used.has(k));
  for (const k of FILL_ORDER) {
    if (out.length >= MAX_BUTTONS) break;
    if (!used.has(k) && !out.includes(k)) out.push(k);
  }
  return out.slice(0, MAX_BUTTONS);
}

// Which card key a telemetry event proves this browser has used, or null.
// Read off the app's own tel() stream so no tool needs a second hook.
// Opening the Halaman sheet counts as knowing it; Ekstrak is Pisah.
export function usedToolOf(event, props = {}) {
  if (event === 'tool_use') {
    if (props.tool === 'ttd') return 'ttd';
    if (props.action === 'merge') return 'gabung';
    if (props.action === 'extract') return 'pisah';
    if (props.action === 'pages_open') return 'halaman';
    return null;
  }
  if (event === 'extract_export') return 'pisah';
  if (event === 'export') {
    if (props.format === 'png' || props.format === 'jpg') return 'gambar';
    if (props.size === 'kompres') return 'kompres';
  }
  return null;
}

// The test (spec, "The test"): half of the browsers never see the card. Drawn
// once per browser and kept, so a visitor stays in one arm.
export const ARMS = ['card', 'holdout'];
export function drawArm(random = Math.random) {
  return random() < 0.5 ? 'card' : 'holdout';
}

// The stored state, read defensively: anything unreadable is a fresh browser.
export function parseState(raw) {
  let s = null;
  try { s = JSON.parse(raw); } catch { /* fresh */ }
  if (!s || typeof s !== 'object') s = {};
  return {
    arm: ARMS.includes(s.arm) ? s.arm : null,
    answered: s.answered === true,
    used: new Set(Array.isArray(s.used) ? s.used.filter((k) => AWARE_TOOLS.includes(k)) : []),
  };
}

export function serializeState(state) {
  return JSON.stringify({ arm: state.arm, answered: state.answered, used: [...state.used] });
}
