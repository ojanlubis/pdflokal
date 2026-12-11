/*
 * PDFLokal — core/telemetry-schema.js  (TELEMETRY SSOT — spec-telemetry.md §2/§3)
 * ============================================================================
 * The machine→human boundary law, applied machine→database (spec §2): an LLM
 * (or any code) fills a free field with anything; the boundary may not BE a
 * free field. SCHEMA is the ONE place that decides what a telemetry event IS.
 * Imported VERBATIM by both js/v2/telemetry.js (client) and api/t.js (the
 * endpoint) — client and server can never disagree about what's allowed.
 * NO string-typed prop exists anywhere in this file: every value is an enum,
 * a bool, a pre-bucketed int, or a clamped/rounded duration.
 *
 * Type descriptors (the value each SCHEMA[event][prop] entry may hold):
 *   - Array<string>  → enum: the prop value must be exactly one of these.
 *   - 'bool'         → boolean.
 *   - 'int'          → finite, non-negative INTEGER — for a value that is
 *                       already bucketed/counted upstream, never a raw
 *                       unbounded magnitude. (No v1 event uses this yet; kept
 *                       for schema completeness per spec §2's type list.)
 *   - { set, max }   → a SET of enum members: an array of at most `max` DISTINCT
 *                       strings, each one of `set`. Added 2026-10-02 for the
 *                       feature vote (a person picks up to 3 of 14 ids). Still
 *                       no free string: every member is an enum value, so the
 *                       boundary law holds.
 *   - 'duration'     → finite integer ms, 0 <= v <= 600000, a multiple of 10.
 *                       Callers should always produce this via
 *                       durationBucket() below rather than hand-rolling a
 *                       number — that's what guarantees the invariant holds
 *                       by the time validateEvent() sees it.
 *
 * Adding a new event = one SCHEMA entry (+ a call site once the code path
 * exists). The ladder events (font_seen, ganti_tap, ganti_commit, surgery,
 * insert, commit_paint) are listed here for completeness NOW
 * (spec §6 step 5) even though their call sites land later, on the ladder
 * branch, as those code paths stabilize. Their enum values were checked
 * against the actual ladder code on feat/edit-teks-asli where it already
 * exists (reinsert.js's decline reasons, text-walk.js's match/decline paths,
 * the D1 block clusterer's align classifier) — see the telemetry PR notes for the
 * one enum that's a best-effort naming (surgery.reason) rather than a
 * verbatim existing constant, since the match step itself has no named
 * reason in the code today, only a matched:boolean.
 */

import { FEATURE_IDS, MAX_VOTES } from './features.js';

// ---- shared enum/bucket vocab (reused by more than one event) -----------------
const PAGES_BUCKET = ['1', '2-5', '6-20', '21+'];

// OCR line counts need their OWN bucket, and the reason is the whole point of
// the event. pagesBucket() collapses 0 into '1' on purpose (a document always
// has at least one page), but ZERO RECOGNISED LINES is the single most
// important outcome rung S2 can report — it is what "this scan is too poor to
// edit" looks like, and it is the number that would retire the rung. Reusing
// PAGES_BUCKET would make that outcome indistinguishable from a page with one
// line: a metric that cannot express the finding it exists to find.
const OCR_LINES_BUCKET = ['0', '1-5', '6-20', '21-60', '61+'];
const DEVICE = ['phone', 'tablet', 'desktop'];
// spec-edit-fidelity-instrumentation.md Increment A/B: which rung of the
// style/family ladder (core/font-fingerprint.js) decided bold/italic.
// NOTE: the spec's own prose lists a 'geometry' member too — this builder
// deliberately did NOT build rung 3 (geometry/stem-width measurement): Step
// 0's empirical dump of org-structure.pdf proved rung 2 (program-name/os2/
// panose) answers the founder's own defect four redundant ways, and shipping
// an outline-scanning heuristic with no defect it would additionally fix and
// no fixture to validate it against would be exactly the coin-flip
// measurement the honesty contract forbids. 'geometry' is omitted from the
// enum per the schema's own law ("anything not emitted by code does not
// enter an enum") — add it back the day a rung 3 actually ships.
const STYLE_SOURCE = ['pdf-name', 'pdf-flags', 'program-name', 'os2', 'panose', 'none'];

// spec-edit-fidelity-instrumentation.md Increment C: shared 5-bucket vocab
// for a stamped-region ÷ pristine-region ratio (core/visual-oracle.js emits
// the raw floats; bucketing happens HERE, same division of labor as every
// other event — a pure module computes, the schema decides what's speakable).
// Cuts (0.6 / 0.8 / 1.3 / 1.6) were chosen empirically against the builder's
// Step 0 validation on org-structure.pdf's "T & PPGA" box: a correct BOLD
// stamp's weight-ratio (0.884 vs the real pristine glyphs) and a forced-THIN
// stamp's (0.689) land in DIFFERENT buckets ('near-parity' vs 'lower') with
// real margin either side of the 0.8 cut, while two near-identical
// same-weight renders (bold vs thin height ratios, 1.254 vs 1.246 — pure
// rasterization/content noise, not a real size defect) land in the SAME
// 'near-parity' bucket rather than splitting across a cut by a hair.
const RATIO_BUCKET = ['much-lower', 'lower', 'near-parity', 'higher', 'much-higher'];

// The declared job the user arrived with — from ?buat=, a landing card, or a
// /gabung-pdf-style page's <body data-intent>. Mirrors INTENT_COPY's keys in
// js/v2/intent-copy.js exactly, plus 'none' for "arrived with nothing
// declared" (the bare homepage). This is the ONE "what did they come to do"
// enum — keep it in lockstep with INTENT_COPY. Content-blind: a job label,
// never a filename. (This signal used to live ONLY in GA4's file_loaded;
// bringing it here is what lets the first-party rail answer intent on its own.)
const INTENT = ['gabung', 'split', 'halaman', 'kompres', 'ttd', 'paraf', 'teks', 'tipex', 'gambar', 'foto', 'none'];

// The Unduh-sheet choices (the REALIZED job — mirror of GA4's download event):
//   format:      pdf, or an image export (png/jpg)
//   size:        asli/kompres for a PDF · asli/sedang/kecil for image dimensions
//   pages_scope: whole doc, or a picked subset (= an extract / split)
const EXPORT_FORMAT = ['pdf', 'png', 'jpg', 'docx']; // docx: PDF→Word, 2026-12-11 (enum addition only)
const EXPORT_SIZE = ['asli', 'kompres', 'sedang', 'kecil'];
const PAGES_SCOPE = ['all', 'some'];
// zoomBucket()'s five-plus-one outputs, percent of 1:1. Keep in lockstep with it.
const ZOOM_BUCKET = ['<60', '60-99', '100-149', '150-199', '200-249', '250+'];

// WHICH KIND of character a standard font refused (failure.class, 2026-08-09).
// core/text-encode.js's own header already names the two populations that
// reach this decline — "an emoji, or CJK" — and the product answer is
// different for each: emoji means "offer a font that has them or accept the
// warn", CJK means an entire script we cannot serve at all. On the rail today
// they are one undifferentiated `reason: 'unsupported'`, so the count cannot
// tell "a few people put a 🙂 in a form" apart from "Chinese users cannot use
// the text tool".
//
// ⚠️ THREE VALUES AND A NEUTRAL, NEVER THE CHARACTER. The rail is string-free
// by design and that is the moat: a character IS document content (someone's
// name, a number, a symbol from their file), and one leaked codepoint is the
// same breach as a leaked string. unsupportedCharClass() below is the ONLY
// door — it takes a character and can return nothing but a member of this
// list, so no call site is in a position to pass text through even by mistake.
const UNSUPPORTED_CLASS = ['emoji', 'cjk', 'other', 'none'];

const DURATION_MAX_MS = 600000;
const DURATION_STEP_MS = 10;

// n (a page count) → the spec's bucket string. Defensive on garbage input
// (NaN, negative, undefined) — collapses to the smallest bucket rather than
// producing an off-schema value that validateEvent would then have to reject.
export function pagesBucket(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 1) return '1';
  if (v <= 5) return '2-5';
  if (v <= 20) return '6-20';
  return '21+';
}

// How many documents the saved list held when it was opened (specs/spec-simpan-editan.md).
// '0' exists on purpose: an EMPTY list opened is a finding (someone looked for
// their work and it was not there), and collapsing it into '1-3' would hide it.
const SAVED_COUNT_BUCKET = ['0', '1-3', '4-9', '10+'];
export function savedCountBucket(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v <= 3) return '1-3';
  if (v <= 9) return '4-9';
  return '10+';
}

// zoom (a multiplier, up to 3; the floor is 0.3 or lower for a page wider than
// the screen at 0.3, js/core/zoom.js, since 2026-10-11) → a percent bucket.
// Cuts are placed against the MEASURED opening zooms of 913eb38 (desktop fit-
// width: 2.38 at 1512px, 1.59 at 1040px; touch path: ~1.0 tablet, ~0.65 phone),
// so each of those openings lands in its OWN bucket and "left it where it
// opened" is distinguishable from "moved one bucket". Rounded to a whole percent
// before comparing: the buttons step by 0.25 from an arbitrary opening value, so
// a raw float compared against 0.6 or 2.5 would split across a cut by rounding
// dust. A non-number collapses to the smallest bucket, like pagesBucket().
export function zoomBucket(z) {
  const pct = Math.round(Number(z) * 100);
  if (!Number.isFinite(pct) || pct < 60) return '<60';
  if (pct < 100) return '60-99';
  if (pct < 150) return '100-149';
  if (pct < 200) return '150-199';
  if (pct < 250) return '200-249';
  return '250+';
}

// raw intent (a real INTENT key, null, or user-controlled ?buat= garbage) → a
// valid enum value. Anything off-list or missing collapses to 'none' — the
// same defensive stance as pagesBucket, and here it MATTERS: ?buat= is
// attacker/typo-controllable, and letting a bad value through would fail the
// WHOLE doc_open event, silently losing its text_layer/device/pages too.
export function intentValue(raw) {
  return INTENT.includes(raw) ? raw : 'none';
}

// spec-edit-fidelity-instrumentation.md Increment B: `insert.glyph_shortfall`
// is the FIRST real user of the 'int' type descriptor (kept "for schema
// completeness" since spec-telemetry.md — this is that follow-up). A raw
// count is exactly the kind of "already bucketed/counted upstream, never a
// raw unbounded magnitude" value 'int' exists for, so this just clamps the
// (already-small, per-edit) count to a sane cap rather than letting a
// pathological huge paste balloon the value unboundedly.
const GLYPH_SHORTFALL_CAP = 20;
export function glyphShortfallBucket(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(GLYPH_SHORTFALL_CAP, Math.round(v));
}

// A stamped÷pristine ratio (core/visual-oracle.js's weightRatio/heightRatio)
// -> RATIO_BUCKET. Defensive on garbage (NaN, negative, Infinity from a
// divide-by-near-zero) — collapses to the extreme bucket its direction
// implies rather than producing an off-schema value validateEvent would then
// have to reject; a non-finite ratio still carries directional signal
// (Infinity means the stamped region has ink where pristine had ~none).
export function ratioBucket(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return n === Infinity ? 'much-higher' : 'much-lower';
  if (n < 0.6) return 'much-lower';
  if (n < 0.8) return 'lower';
  if (n < 1.3) return 'near-parity';
  if (n < 1.6) return 'higher';
  return 'much-higher';
}

// A stamped÷pristine RAW INK-PIXEL-COUNT ratio (core/visual-oracle.js's
// compareRegions().inkRatio) -> its OWN 5-bucket vocabulary. Added 2026-07-28
// after a real production miss: a REPLACE that failed to cut the original
// text (founder-consented crops, "Pondok Sapi," duplicated instead of
// replaced by ", Cibeber") measured weightRatio 1.28998 — 0.010015 under
// ratioBucket's own 1.3 cut, so it bucketed 'near-parity' and the oracle
// reported a clean bill of health on a defect that had added an entire extra
// phrase to the page. heightRatio read exactly 1.0 (same baseline, same font
// size — duplicated text on one line changes WIDTH, never height; see
// visual-oracle.js's header for why that is a permanent blind spot, not a
// bug to fix). weightRatio itself was diluted: the line ends in a dashed
// leader that pins the ink's own bbox to the SAME ~524px width in both
// crops, so the whole extra phrase moved density only 29% even though raw
// inkCount jumped 669 -> 863 (also +29%, not a coincidence — see below).
//
// inkRatio exists as its own field (not a retune of weightRatio) because the
// two can diverge in VALUE, not just in bucket boundaries: weightRatio is
// ink ÷ ITS OWN bbox, so a real ink increase can hide near 1.0 whenever the
// bbox grows in step with it (a duplicated phrase that also widens its own
// bounding box, no furniture pinning it down) — density stays flat while the
// page gains real, wrong ink. inkRatio has no bbox term to fool: it is
// stamped inkCount ÷ pristine inkCount, full stop. (In THIS specific
// incident the two floats come out numerically IDENTICAL — 863/669 either
// way — because the leader pins both crops' bboxes to the same area, which
// makes weightRatio degenerate into inkRatio algebraically; what actually
// catches this defect is the TIGHTER cut points below, not a different
// number. The general case, where the two renders' bboxes differ, is why
// inkRatio still earns its own field rather than being folded into
// weightRatio's math.)
//
// A REPLACE cannot legitimately end up with substantially MORE ink than it
// started with: the box a replacement stamps into (replaceBox) is sized to
// the ORIGINAL text, so a genuinely longer replacement either overflows that
// box (caught separately by the `overflow` bool) or gets shrunk to fit. A
// large ink INCREASE with no overflow is close to proof the cut half of the
// edit silently failed and the original glyphs are still underneath the new
// ones.
//
// Deliberately NOT reusing ratioBucket()'s cuts (0.6/0.8/1.3/1.6) — that
// band was tuned for STROKE WEIGHT (thin-vs-bold), a metric where ordinary
// rasterization/AA noise between two CORRECT renders can legitimately move
// the ratio 20-30% either side of 1.0 (this file's own ACCEPTANCE test: a
// correct BOLD stamp reads 0.884, not 1.0). inkRatio has no such noise floor
// to protect — it's a plain pixel count — and the one real incident this
// bucket exists for sits at 1.28998. Reusing ratioBucket's 1.3 cut here
// would ship the EXACT bug this fix is for. Cuts: 0.7 / 0.9 / 1.1 / 1.3 — a
// tighter ±10% 'near-parity' band (width 0.2) vs ratioBucket's [0.8,1.3)
// (width 0.5), so 1.28998 lands in 'higher': one bucket short of
// 'much-higher', but never mistakeable for a clean bill of health again.
//
// The RETURNED STRINGS deliberately reuse RATIO_BUCKET's five labels (same
// vocabulary reads the same way on a dashboard regardless of which prop it's
// on) — only the CUTS differ. That is a distinct decision from reusing
// ratioBucket() ITSELF, which this function does not do.
export function inkRatioBucket(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return n === Infinity ? 'much-higher' : 'much-lower';
  if (n < 0.7) return 'much-lower';
  if (n < 0.9) return 'lower';
  if (n < 1.1) return 'near-parity';
  if (n < 1.3) return 'higher';
  return 'much-higher';
}

// CJK codepoint ranges — Han, the two kana, Hangul, and the CJK punctuation /
// fullwidth blocks that always travel with them. Deliberately generous at the
// block level rather than precise at the codepoint level: the question this
// answers is "is there a population we cannot serve at all", and a fullwidth
// comma pasted out of a Chinese document is evidence of exactly that.
const CJK_RANGES = [
  [0x1100, 0x11ff], // Hangul Jamo
  [0x2e80, 0x2eff], // CJK Radicals Supplement
  [0x3000, 0x303f], // CJK Symbols and Punctuation (、。「」 …)
  [0x3040, 0x30ff], // Hiragana + Katakana
  [0x3100, 0x312f], // Bopomofo
  [0x3130, 0x318f], // Hangul Compatibility Jamo
  [0x31f0, 0x31ff], // Katakana Phonetic Extensions
  [0x3400, 0x4dbf], // CJK Unified Ideographs Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7af], // Hangul Syllables
  [0xd7b0, 0xd7ff], // Hangul Jamo Extended-B
  [0xf900, 0xfaff], // CJK Compatibility Ideographs
  [0xfe30, 0xfe4f], // CJK Compatibility Forms
  [0xff00, 0xffef], // Halfwidth and Fullwidth Forms
  [0x20000, 0x3ffff], // CJK Unified Ideographs Extensions B and beyond
];

// EMOJI / pictograph ranges. Not a Unicode property lookup (no Intl or regex
// property escapes needed, and no table to fall out of date): the blocks below
// are where every pictograph a user can type from a phone keyboard lives.
// U+FE0F (variation selector-16) is included because a keycap or a
// text-default pictograph arrives as BASE + FE0F, and a first-offender that
// happens to be the selector must still read 'emoji'.
const EMOJI_RANGES = [
  [0x2190, 0x21ff], // Arrows (⬅️➡️ bases)
  [0x2300, 0x23ff], // Miscellaneous Technical (⌚⏰⏳)
  [0x25a0, 0x25ff], // Geometric Shapes (▪️🔺 bases)
  [0x2600, 0x27bf], // Misc Symbols + Dingbats (☀️❤️✅✨)
  [0x2b00, 0x2bff], // Misc Symbols and Arrows (⭐⬛)
  [0xfe0f, 0xfe0f], // VARIATION SELECTOR-16 — the emoji-presentation marker
  [0x1f000, 0x1faff], // the emoji planes proper (🙂🎉🇮🇩🧑)
];

const inRanges = (cp, ranges) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);

// A single CHARACTER → one of UNSUPPORTED_CLASS. THE ONLY DOOR between a
// refused character and the rail (see UNSUPPORTED_CLASS's own warning above):
// it takes text and returns an enum, so the character itself structurally
// cannot travel. Anything falsy, or any input that is not a single-codepoint
// string, collapses to 'none' — the same defensive stance as pagesBucket, and
// it matters here for the same reason: an off-schema value would fail the
// WHOLE failure event and lose its stage and reason too.
//
// Order matters: emoji is checked FIRST because the pictograph blocks and the
// CJK blocks do not overlap, but the intent does — 🈯 (U+1F22F) is an
// ideograph drawn as a pictograph, and it arrives from an emoji keyboard, not
// from someone writing Chinese.
export function unsupportedCharClass(ch) {
  if (typeof ch !== 'string' || ch.length === 0) return 'none';
  const cp = ch.codePointAt(0);
  if (!Number.isInteger(cp)) return 'none';
  if (inRanges(cp, EMOJI_RANGES)) return 'emoji';
  if (inRanges(cp, CJK_RANGES)) return 'cjk';
  return 'other';
}

// ms (a raw duration) → clamped to [0, 600000] and rounded to the nearest
// 10ms (spec §2). This is the ONLY place a 'duration' value should be
// produced — validateEvent then just has to check the invariant holds.
// n (recognised lines on one page) -> an OCR_LINES_BUCKET string. Same
// defensive shape as pagesBucket: garbage collapses to the smallest bucket
// rather than producing an off-schema value validateEvent would drop.
export function ocrLinesBucket(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v <= 5) return '1-5';
  if (v <= 20) return '6-20';
  if (v <= 60) return '21-60';
  return '61+';
}

export function durationBucket(ms) {
  // NaN (incl. anything that doesn't coerce to a number, e.g. undefined)
  // can't be reasoned about as "too big" or "too small" — floor it. A real
  // Infinity (or any other out-of-range number) DOES have a direction, so
  // Math.max/min below clamp it to the correct end instead.
  const num = Number(ms);
  const v = Number.isNaN(num) ? 0 : num;
  const clamped = Math.min(DURATION_MAX_MS, Math.max(0, v));
  return Math.round(clamped / DURATION_STEP_MS) * DURATION_STEP_MS;
}

// ---- SCHEMA -------------------------------------------------------------------
export const SCHEMA = {
  // ---- live today (js/v2/app.js, js/v2/download-sheet.js) ----
  // display_mode (2026-07-28): was the app launched from the HOME SCREEN or a
  // browser tab? GA4 structurally cannot answer this — `pwa_installed` counts
  // install EVENTS, and iOS Safari never fires `appinstalled` at all, so every
  // "Add to Home Screen" on an iPhone is invisible there. Asking the running
  // session what it IS, on every doc_open, measures the installed BASE by usage
  // instead of guessing it from a lossy install counter. Two values only:
  // anything not standalone is a browser tab.
  // text_layer (corrected 2026-07-28): VISIBLE text, not "any text object". A
  // searchable scan carries a full INVISIBLE text layer, so the old test
  // counted phone-scanner PDFs as born-digital — the wrong side of the exact
  // ratio this event exists to measure, and the population the OCR decision
  // rests on. Readings before 2026-07-28 overstate born-digital by that share.
  // signed (2026-09-09): does this document carry an e-meterai or a digital
  // signature? Any export that REBUILDS the file destroys the seal while the
  // visible stamp survives, so this is the population that needs the download
  // sheet's note and the pass-through (core/import.js detectSigned,
  // core/export.js passThroughSource). Content-blind by construction: a
  // boolean about the file's STRUCTURE, never a filename and never document
  // text.
  //
  // ⚠️ ADDING A PROP IS A CLIENT-SKEW EVENT, and it is accepted here with eyes
  // open. Every declared prop is REQUIRED (validateEvent below), and this
  // module is imported verbatim by api/t.js, which drops an off-schema event
  // silently. PDFLokal is an installable PWA, so cached installs still running
  // the old JS will send doc_open WITHOUT `signed` and lose the WHOLE event —
  // text_layer, pages, device and intent with it — until they update. Same
  // trade taken for failure.class/blocked on 2026-08-09; expect a doc_open dip
  // for a few days after this deploys and do not read it as a usage drop.
  doc_open: {
    text_layer: 'bool',
    signed: 'bool',
    pages: PAGES_BUCKET,
    device: DEVICE,
    intent: INTENT,
    display_mode: ['standalone', 'browser'],
  },
  // tool: the v2 toolbar's own verbs (Pilih/Teks/Tip-Ex/TTD/Hapus/Halaman) —
  // 'ganti' (Rung B's smart-replace tool) is listed now for schema
  // completeness even though it doesn't exist as a toolbar entry until the
  // ladder merges (same forward-looking stance as the ladder events below).
  // action: the specific thing that happened — deliberately finer than
  // "which tool" so e.g. "pressed Halaman" (discoverability — nothing told
  // us this before, see app.js's armIntent() note) is distinguishable from
  // a committed edit.
  //
  // ⚠️ 'arm' AND 'sig_modal_open' ARE THE INTENT HALF, added 2026-09-10 after
  // the rail could not answer a question it should have owned. Every action
  // above this line is an OUTCOME: a placed signature, a committed whiteout,
  // an opened page sheet. Nothing recorded a user REACHING for a tool, so a
  // tool that is discovered and abandoned looked exactly like a tool nobody
  // touched, and TTD was the worst case — pressing it with no saved signature
  // opens the drawing modal and returns, so drawing and then giving up left
  // no trace at all. 'arm' fires on the toolbar press itself; the outcome
  // action still fires later, so arm-minus-outcome IS the drop-off.
  // Deliberately NOT emitted for the on-off disarm tap or for any internal
  // setTool('select') — there are ~10 of those per edit and they are the
  // editor talking to itself, not a user reaching for anything.
  //
  // 'extract' (2026-10-02) is the Ekstrak button in the Halaman sheet: the
  // split / "pisah PDF" job. It is an INTENT-side action, like 'arm': it fires on
  // the tap, whether or not a file results (the file itself is `extract_export`
  // below). Until now the rail saw nothing of split at all — the only trace was
  // GA4's editor_action/split, and GA4 is ad-blocked wholesale for a large share
  // of Indonesian users. It is NOT a document edit, so it stays out of app.js's
  // COMMIT_ACTIONS (the bug-report prompt must not fire on it).
  //
  // 'original_delete' / 'original_miss' (hapus only, 2026-10-02) are the PDF's OWN
  // text under Hapus. Founder ruling: a tap on printed text with Hapus armed
  // deletes that line. They are NOT 'delete': that action has always meant "an
  // object the person added was removed", and keeping the two apart is what lets
  // the rail say how much Hapus use is on the document's own words versus the
  // person's own additions. 'original_delete' is an OUTCOME (a line was removed,
  // or a replacement's text taken off it); 'original_miss' is the tap that found
  // nothing printed to delete (paper, an image, a drawing, a scan nobody
  // recognised): the count of what people reach for that Hapus still cannot
  // remove. Additive: a cached client never sends either.
  //
  // 'gambar' (tool) with 'arm' and 'image' / 'image_paste' (2026-10-23): the
  // insert-a-picture tool. 'arm' is the toolbar press; 'image' is a picture
  // placed by the tap that follows the picker; 'image_paste' is one placed by
  // Ctrl/Cmd+V; 'image_drop' (2026-11-12) one dropped from the desktop onto
  // the page (the drop asks: on the page, or a new page). Outcomes apart, so the rail can tell the tool from the
  // keyboard path; arm-minus-image is the picker/tap drop-off. CONTENT-BLIND:
  // no file name, size, type or pixels travel. Enum ADDITIONS only: a cached
  // client never sends them and every old value still validates.
  tool_use: {
    tool: ['select', 'teks', 'tipex', 'ganti', 'ttd', 'hapus', 'halaman', 'gabung', 'gambar'],
    // 'even_widths' / 'restore_widths' (2026-11-03, tool 'halaman'): Samakan lebar
    // and its Kembalikan (js/v2/even-widths.js), from the open offer, Kelola
    // Halaman or the toast. ENUM ADDITION ONLY.
    action: ['select', 'whiteout', 'text', 'text_inline', 'signature', 'paraf', 'delete', 'pages_open', 'merge', 'arm', 'sig_modal_open', 'extract', 'original_delete', 'original_miss', 'image', 'image_paste', 'image_drop', 'even_widths', 'restore_widths', 'user_font'],
  },
  // THE OTHER HALF OF THE SAME BLIND SPOT (2026-09-10). `export` fires when a
  // file is actually produced, and `failure`/stage:export fires when the build
  // throws. Between them sits the case neither can see: the sheet was opened,
  // the size and format were looked at, and the person left. Measured on the
  // rail before this shipped — 566 of 1779 editing sessions in 14 days never
  // exported, against 13 sessions with an export failure — so the loss is
  // overwhelmingly abandonment, not a crash, and nothing said WHERE.
  // `device` is here and not decoration: phone and desktop fail this step for
  // different reasons, and the split is the first thing worth acting on.
  export_intent: {
    pages: PAGES_BUCKET,
    device: DEVICE,
  },
  export: {
    // surgery_used/fallback are DELIBERATE CONSTANTS (false/'none') — not
    // placeholders. The ladder shipped (core/page-surgery.js) and its real
    // per-edit signal is the `surgery`/`insert` events below; deleting these
    // two props is HELD by seat ruling (commit 7c2a064, refused 2026-08-09):
    // a prop REMOVAL from this shared schema blanks the whole export event
    // for cached PWA clients. Until that trade changes, they stay, constant.
    surgery_used: 'bool',
    fallback: ['none', 'cover', 'twin'],
    duration: 'duration',
    // The user's Unduh-sheet choices — the mirror of GA4's download event, the
    // signal the rail used to throw away. This is what lets a plain download,
    // a Kompres, a PDF→Gambar, and a page-extract be told apart. All three
    // enums come straight from download-sheet.js's own state.
    format: EXPORT_FORMAT,
    size: EXPORT_SIZE,
    pages_scope: PAGES_SCOPE,
  },

  // THE FILE EKSTRAK PRODUCES (2026-10-02). Export-shaped, and DELIBERATELY NOT an
  // `export` event: `export` is the Unduh sheet's, it is counted by
  // api/routine.js (sessions that exported) and api/cron/watch.js (export volume),
  // and its pairing with `export_intent` is how abandonment is read. Ekstrak has
  // no sheet and no intent step, so folding it into `export` would raise every one
  // of those numbers and break that pairing without any code that reads `export`
  // having changed. A new name leaves all of it alone.
  //   duration:    tap to bytes-in-hand, same clock as export.duration
  //   pages:       how many pages were taken out (bucketed, never a count)
  //   pages_scope: 'all' when the selection was the whole document (an Ekstrak
  //                that is really a plain copy), else 'some'
  // PDF→WORD, ONE PER CONVERSION THE UNDUH SHEET STARTS (2026-12-11, open beta).
  // Its own event because a conversion can end four ways and only one of them is
  // an `export`: 'limit' is the device policy refusing the file before any work
  // (docx/policy.js; not our failure, and not a `failure` event), 'cancel' is the
  // person closing the sheet mid-run, 'fail' also sends failure + failure_cause.
  //   mode: the worker or the main-thread fallback (docx/client.js); a fallback
  //         rate going up is the first sign a browser cannot start the worker.
  docx_convert: {
    result: ['ok', 'limit', 'fail', 'cancel'],
    mode: ['worker', 'main', 'none'],
    pages: PAGES_BUCKET,
    duration: 'duration',
  },
  extract_export: {
    duration: 'duration',
    pages: PAGES_BUCKET,
    pages_scope: PAGES_SCOPE,
  },
  // THE SHEET CLOSED (2026-10-02) — the other end of `export_intent`. Opened and
  // left was 566 of 1779 editing sessions (see export_intent) and the rail could
  // not say whether the person gave up waiting or closed it by accident.
  //   how:       what closed it. 'x' the close button · 'backdrop' a tap outside
  //              · 'escape' anything that fires the dialog's `cancel` (the Esc
  //              key; possibly the Android back gesture on browsers that route it
  //              as a close request) · 'export' it closed itself after a
  //              download · 'other' a close nothing in the sheet marked, which is
  //              at minimum app.js's wireDialogHistory popstate path. WHICH of
  //              'escape' / 'other' the Android back actually lands in is
  //              UNMEASURED (it needs a real device); do not read either bucket
  //              as "back" until someone has pressed it.
  //   built:     did the big button have bytes to hand over at that instant? The
  //              PDF path means the selected size's bytes (compressed when Kompres
  //              is chosen), the image path means the built PDF or the locked-PDF
  //              fallback. false + a short waited_ms is "closed before the build
  //              could finish"; true + a short waited_ms is "looked and left".
  //   waited_ms: how long the sheet was open, via durationBucket (10 ms steps,
  //              capped at 10 minutes).
  // Fires for EVERY close including 'export', so export_intent and
  // export_sheet_close counts should match; a gap is a sheet that never closed
  // (tab killed with it open).
  export_sheet_close: {
    how: ['x', 'backdrop', 'escape', 'export', 'other'],
    built: 'bool',
    waited_ms: 'duration',
  },
  // THE +/- BUTTONS (2026-10-02), so the fit-width opening of 913eb38 can be
  // judged: it was ruled on one screenshot and nothing measures whether people
  // then fight it. `dir` is the button; `level` is the zoom BEFORE the press —
  // the view the person was looking at when they decided it was wrong, which is
  // the question (pressing − from 2.38 says "too big", pressing + from 1.0 says
  // "too small"). `device` is here for export_intent's reason: the fit-width
  // default is desktop only, so desktop and touch must be separable. Buttons
  // only: pinch and ctrl+wheel are streams of dozens of events per gesture, a
  // different sampling problem, and not what that commit's question was about.
  // Fires even at the clamp (pressing + at 300%): wanting more than the ceiling
  // is a signal too.
  zoom_tap: {
    dir: ['in', 'out'],
    level: ZOOM_BUCKET,
    device: DEVICE,
  },

  // THE MERGE GUARD'S "THE OPEN DOCUMENT IS THE PROBLEM" BRANCH (2026-10-02).
  // js/v2/app.js declines to add any file to a document pdf-lib cannot rebuild
  // (a merge always rebuilds, so adding would only move the failure to Unduh).
  // The NEW file in that moment would have opened fine, so reporting it as
  // failure{import, corrupt, blocked:true} would widen what that triple means
  // (a file that could not be opened) and inflate the import-corrupt count with
  // files that were never at fault. A separate event keeps both numbers honest.
  // `reason` is a closed enum with one value today; more guard branches would add
  // values (additions are the safe direction). `pages` is the OPEN document's
  // size, bucketed, as every pages prop here: it says how much work was in play.
  merge_blocked: {
    reason: ['open_unrebuildable'],
    pages: PAGES_BUCKET,
  },

  // ---- ladder (Rung A–D) — schema-complete now, call sites land on the ladder branch ----

  // flavor mirrors spec §2's FLAVOR list exactly (never the font's own name).
  // embedded/subtype/name_informative/bold/style_source (Increment B, rides
  // with Increment A's ladder): the FONT FACTS behind why a Ganti replace did
  // or didn't get the doc's own font/weight — every field content-blind
  // (enums/bools), read off core/font-fingerprint.js's resolveFontFingerprint
  // + core/font-style.js's getFontStyleInfo, never the font's own NAME.
  font_seen: {
    flavor: ['type0-identity-h', 'truetype-simple', 'type1', 'standard14', 'other'],
    extract: ['ok', 'declined', 'failed'],
    embedded: 'bool',
    subtype: ['type0', 'truetype', 'type1', 'standard14', 'other'],
    name_informative: 'bool',
    bold: 'bool',
    style_source: STYLE_SOURCE,
  },
  // scan_offer (2026-07-28): someone tapped Edit on a page with NO TEXT LAYER —
  // a scan or photo. That was a dead end: a toast, and nothing else. ~6% of
  // daily users were walking into it (29 events/7 users on the 27th, 51/6 on the
  // 28th) and rising, because Edit is new.
  //
  // Tip-Ex and Teks already work on a scan — they cover and write over. What was
  // missing was the affordance, not the capability. This event measures whether
  // the offer lands.
  //
  // ⚠️ `accepted` fires when the tool is actually ARMED, never on the button
  // click — a click measures the button, and we need the behaviour (seat ruling).
  //
  // ⚠️ ONE DOCUMENTED EXCEPTION, added with 'ocr' (2026-08-23): the OCR option
  // settles on the CLICK, because there is no synchronous "armed" fact to read
  // — recognition takes seconds and can fail. So `accepted{tool:'ocr'}` means
  // THE USER CHOSE OCR, not that OCR worked. Whether it worked is `ocr_run`
  // (with its line count) and `failure{stage:'ocr'}`, joined per session. Read
  // an acceptance rate for 'ocr' as demand, never as success — folding the
  // outcome in here would give one value two meanings, which is the exact
  // defect the note below is about.
  //
  // ⚠️ AND IT FIRES ONLY FROM THIS OFFER. Arming Tip-Ex on a scan WITHOUT having
  // hit the wall is normal use — whiting out a signature line, filling a scanned
  // form — and counting it here would import a population that never wanted OCR,
  // making the workaround look better than it is. The "can they get the job done
  // without OCR" number is a rail QUERY over the sequence (ganti_no_text_layer
  // -> tool_use), which per-event timestamps now make answerable. Events record
  // what happened; joins answer why. Overloading one enum value with two
  // meanings is how `matched:true` came to mean two things.
  // even_offer (2026-11-03): the once-per-document "Samakan lebar" ask when a
  // single file opens with mixed page widths (js/v2/even-widths.js). Exactly one
  // outcome per showing, the scan offer's own rule; Esc and the backdrop are
  // dismissals.
  even_offer: {
    action: ['shown', 'accepted', 'dismissed'],
  },
  // aware_card (2026-12-11): the "Bisa juga" strip offered when a file opens
  // (js/v2/aware-card.js; seat specs/spec-awareness-card.md). 'shown' and
  // 'holdout' fire at the same moment, one per visit, and say which arm the
  // browser is in; 'tap' carries the button's tool; 'close' is the ×;
  // 'download' is the first download ending this visit's showing. The test
  // compares page-tool use between browsers that sent 'shown' and 'holdout'.
  aware_card: {
    action: ['shown', 'holdout', 'tap', 'close', 'download'],
    tool: ['halaman', 'pisah', 'gabung', 'kompres', 'ttd', 'gambar', 'none'],
    pages: PAGES_BUCKET,
  },
  // help_hint (2026-12-11): the answer shown under a "how do I" note in the
  // feedback form (js/v2/help-hint.js). 'shown' is once per topic per opening
  // of the form; 'act' is its button (Unduh, the photo picker, Teks). It carries
  // the topic only, never a word of the note: the note travels, as before, only
  // if the person presses Kirim.
  help_hint: {
    action: ['shown', 'act'],
    topic: ['unduh', 'foto', 'ukuran', 'geser', 'isi'],
  },
  // bug_note (2026-12-11): a thumbs-down note that says only "bug" gets one
  // more question before it sends (core/bug-note.js). 'asked' is that question
  // showing; then 'detailed' if the note they send has more in it, or
  // 'sent_bare' if they sent it as it was. 'where' is the door: the general
  // form or the edit pill. Never the note itself.
  bug_note: {
    where: ['form', 'pill'],
    action: ['asked', 'detailed', 'sent_bare'],
  },
  scan_offer: {
    action: ['shown', 'accepted', 'dismissed'],
    // 'ocr' (added 2026-08-23, rung S2): the offer's fourth option — recognise
    // the page, then tap a line to replace it. ENUM ADDITION ONLY, and the
    // distinction matters because EXCLUDE 4 (changing an existing field's
    // meaning) is Fauzan's hand: 'tipex', 'teks' and 'none' still mean exactly
    // what they meant on 2026-07-28, so every historical reading of this event
    // stays valid and comparable. What changes is only that a new value can
    // now appear from clients new enough to send it — the same shape
    // failure.reason's 'font-fallback' addition already took.
    tool: ['tipex', 'teks', 'ocr', 'none'],
  },
  // ocr_run (2026-08-23, rung S2): one recognition pass over one page. The
  // question it answers is whether OCR is worth its 5.01 MB: `lines` is how
  // many tap targets a real user's real scan actually yielded (zero is the
  // outcome that would kill the rung), and `duration` is what they waited on
  // the phone they own. `engine_cached` separates a first run — which paid for
  // the download — from every later one, so the two populations are never
  // averaged into a single misleading number.
  //
  // Deliberately NOT folded into scan_offer as extra props: that event fires
  // once per OFFER and this one fires per RECOGNITION, and a page can be
  // recognised without the offer ever being shown once the tool is armed.
  // Overloading one event with two lifetimes is how a rate ends up dividing
  // two different denominators.
  ocr_run: {
    lines: OCR_LINES_BUCKET,
    duration: 'duration',
    engine_cached: 'bool',
  },
  ganti_tap: {
    hit: 'bool',
  },
  ganti_commit: {
    // 'delete' (2026-10-02): the line's text was cleared and committed, which now
    // removes the line (it used to cancel, i.e. 'cancel'). Additive: an old client
    // never sends it, and an old row's meaning is untouched.
    outcome: ['commit', 'cancel', 'noop', 'delete'],
    font_path: ['doc-font', 'twin'],
  },
  // matched/reason describe ONLY the Rung B match/cut step (text-walk.js's
  // planRunRemoval): a target is either matched cleanly or has no geometric
  // candidate at all ('no-match').
  //
  // ⚠️ 'untrustworthy-run' was DELETED 2026-08-09. It named planRunRemoval's
  // badBts decline — but that decline surfaces as matched:false and is reported
  // as 'no-match', so runSurgery could only ever emit 'clean', 'residual' or
  // 'no-match'. page-surgery.js:105 said so in a comment while this enum went
  // on advertising the value. A query for it returns zero rows forever, which
  // reads as "that decline never happens" rather than "the code cannot say it."
  // Same law as block_edit: anything not emitted by code does not enter an enum.
  // If badBts is ever worth separating from a plain no-match, the fix is to make
  // runSurgery SAY so and re-add the value with an emitter behind it.
  //
  // 'residual' (added 2026-07-28) is the honest middle the enum was missing:
  // every target matched AND painted content we declined is still standing
  // inside a span we were asked to clear. It was deliberately NOT folded into
  // an existing bucket — burying a new signal inside one is exactly how
  // weight_ratio 1.28999 got quantized into 'near-parity' the same morning. A bucket that can't
  // express the finding is how the finding gets lost.
  //
  // 'unreached' (added 2026-11-03, field reports 100500/100504): something the
  // cut cannot reach (a Form XObject, an annotation's appearance stream) paints
  // text inside the line, so the edit declined before cutting (matched:false,
  // cover kept). Before it, those edits were cut, stamped and reported 'clean'
  // while the other painter's copy of the old words stayed under the new ones.
  surgery: {
    matched: 'bool',
    reason: ['clean', 'residual', 'no-match', 'unreached'],
  },
  // path/reason describe the Rung C STAMP step (core/stamp.js, rebuilt
  // 2026-07-22 per spec-edit-rebuild-composite.md — Path B, founder-ruled):
  // 'native' now means the replacement was STAMPED (pdf-lib's own
  // drawText+embedFont) in the document's OWN embedded font program —
  // previously it meant a hand-rolled content-stream snippet reusing the
  // doc's font RESOURCE; the pixels-are-the-document's guarantee is the
  // same, the mechanism that produces them changed. 'clone' is new: the
  // doc's own font declined but font-decide.js's /BaseFont routing found a
  // bundled Croscore/crosextra metric-twin that covers the text, stamped
  // instead — metrically exact, not pixel-identical (spec §6). 'twin' is
  // unchanged: both rungs declined, export fell back to the metric-twin
  // ANNOTATION. reason enumerates stamp.js's own named decline reasons
  // verbatim (reused from reinsert.js's vocabulary wherever the shape is the
  // same — decline-never-guess extends to never inventing a new enum value
  // when an old one already means this), plus 'clean' for a resolved stamp.
  // 'clone-unavailable' is the one genuinely NEW reason: no clone route for
  // this /BaseFont, or the clone rung's own fetch/embed/headless guard
  // declined.
  insert: {
    path: ['native', 'clone', 'twin'],
    // Pruned 2026-07-22 (spec-edit-rebuild-composite.md increment 2):
    // 'font-parse-failed' and 'font-name-unwritable' were reinsert.js-only
    // decline reasons (its hand-rolled snippet builder) — verified dead by
    // grepping js/ for both strings post-deletion; core/stamp.js's ladder
    // never emits either (a parse throw collapses to 'unsupported-font', and
    // pdf-lib's own embedFont needs no PDF-name escaping at all).
    reason: [
      'clean', 'unsupported-font', 'mixed-fonts', 'multiline', 'empty',
      'missing-glyph', 'clone-unavailable',
      // 'detached' (2026-11-27, additive): the user moved or restyled the edit,
      // so it is drawn as Teks by choice (core/operations.js freeEdit).
      'detached',
    ],
    // style_source/glyph_shortfall (Increment B, core/stamp.js's
    // resolveStampFont): style_source names which ladder rung decided the
    // bold/italic the clone rung's weight-file pick used (echoed through,
    // never re-decided in stamp.js); glyph_shortfall is rung 1's OWN
    // diagnostic — how many chars the doc's own embedded subset lacked —
    // reported regardless of which rung ultimately supplied the font (0 when
    // rung 1 succeeded, or never got the chance to check at all).
    style_source: STYLE_SOURCE,
    glyph_shortfall: 'int',
    // ---- three props added 2026-10-01 (edit font design B8), ADDITIVE ----
    // core/line-font.js decides ONE font per line while the user types; the
    // stamp follows that decision and re-verifies it. path/reason above keep
    // exactly their meaning (a substitute bakes as path 'clone').
    //   decision     — which font the line was written in: the editor's
    //                  decision when it held, else what the old ladder did
    //                  ('none' when it declined to the twin).
    //   decided_live — true only when the editor decided AND the stamp's
    //                  re-verify passed. false = an edit committed before its
    //                  fonts loaded, or a decision the document refused.
    //   flips        — whole-line face changes while typing (js/v2/
    //                  line-font-live.js). Measures whether the decision
    //                  should become monotone (B3, proposed, not ruled).
    // All three are OPTIONAL (OPTIONAL_PROPS below; seat ruling 2026-10-01:
    // a new prop is never required). A cached PWA still on the old JS sends
    // `insert` without them, and the event still validates and lands.
    decision: ['native', 'clone', 'substitute', 'none'],
    decided_live: 'bool',
    flips: 'int',
    // ---- two props added 2026-10-01 (Rung D, whole-paragraph edit), ADDITIVE
    // and OPTIONAL: present only when the replacement is a paragraph.
    //   block_lines — lines the paragraph was written in (its painted breaks).
    //   reflowed    — the breaks MOVED: a different line count, or a line
    //                 holding a different number of words than the original
    //                 line in its slot (core/block-edit.js blockAnnotation).
    block_lines: 'int',
    reflowed: 'bool',
  },
  // ---------------------------------------------------------------------
  // `block_edit` was DELETED here on 2026-07-28. Read this before re-adding it.
  //
  // It was declared, fixtured, and documented in spec-telemetry.md §70 as
  // "Rung D's evidence, live from day one of the merge" — and emitted by
  // NOTHING, for the entire life of the schema. So we believed we were
  // gathering evidence for the paragraph-reflow decision and were gathering
  // zero, with the validator green and every test passing. A declared-but-dead
  // event is worse than a missing one: it makes this file CLAIM evidence we do
  // not have about a decision that is still open. It also violated this
  // schema's own stated law — "anything not emitted by code does not enter an
  // enum" — which was written down and enforced by nothing until
  // tests/core/telemetry-liveness.test.mjs.
  //
  // THE QUESTION IT EXISTED TO ANSWER SURVIVES ITS DELETION: *is there real
  // demand for paragraph reflow (Rung D)?* Deleting an instrument without
  // keeping its question is how a parked decision quietly becomes
  // unanswerable. The answer does NOT need a new event — a user editing
  // several ADJACENT lines in one session is reflow demand expressed through
  // the line primitive, and `ganti_tap`/`ganti_commit` already carry enough to
  // see it. That is a rail QUERY, not a schema entry (seat ruling, filed as a
  // follow-up query in the telemetry spec).
  //
  // Rung D is wired to nothing today, so this event may have been unfireable by
  // construction. If Rung D ships, re-add it WITH its call site in the same
  // change — never ahead of it.
  // ---------------------------------------------------------------------
  // RE-ADDED 2026-10-01 WITH its call sites (js/v2/app.js smartReplace and the
  // paragraph editor's overflow guard, since removed), per the note above. One row per tap on
  // a line that paragraph-detect.js placed in a body-text block:
  //   outcome 'open'     — the whole paragraph opened for editing
  //           'decline'  — it could not be proven editable as one; the tap fell
  //                        back to today's per-line edit (decline_reason says why)
  //           'overflow' — NO LONGER EMITTED (2026-10-01): the page-bottom
  //                        refusal is gone, a paragraph may leave the page. The
  //                        value stays in the enum so rows already stored still
  //                        validate; nothing fires it.
  //   decline_reason — core/block-edit.js BLOCK_DECLINE_REASONS, written out
  //                    here (api/t.js imports this file; it stays a leaf) and
  //                    pinned equal by tests/core/block-edit.test.mjs; present
  //                    only with outcome 'decline' (OPTIONAL_PROPS)
  //   block_lines    — the paragraph's ORIGINAL line count
  // The commit's own outcome rides `insert` (block_lines, reflowed).
  block_edit: {
    outcome: ['open', 'decline', 'overflow'],
    decline_reason: ['rotated', 'mixed-sizes', 'columns', 'list', 'not-prose', 'heading', 'align-unknown'],
    block_lines: 'int',
  },
  commit_paint: {
    duration: 'duration',
    pages: PAGES_BUCKET,
    device: DEVICE,
  },
  // failure — the rail's oldest named blind spot, closed 2026-07-28 with its
  // own first case. Until now an export or commit that FAILED was invisible
  // here: only Sentry saw it, and only if someone happened to look. The rail
  // could say the feature was unloved or ugly, never that it was BROKEN — so
  // "the telemetry catches everything" could not be true, and it is a hard
  // precondition of the auto-push policy.
  //
  // We learned about the first instance (a 444-page AES-encrypted government
  // table that opens fine and cannot be written back) only because a founder
  // forwarded the file. With this event we know whether that is one user or a
  // hundred.
  //
  // `stage` names WHERE it died, `reason` WHY — deliberately wider than this
  // one case, because an enum is hard to widen once dashboards read it.
  // 'unknown' is mandatory and is the honest default: a failure we could not
  // classify must still be COUNTED, or the rail goes quiet exactly when
  // something new breaks. Content-blind like everything else here — no file
  // names, no document text, no error strings (a thrown message can quote the
  // document).
  // 'runtime' added 2026-07-28: an uncaught error or unhandled rejection, which
  // is not any of the pipeline stages. It exists because Editor v2 had NO
  // global error capture at all except Sentry — so a runtime error on the live
  // product reached the first-party rail nowhere, which is a direct hole in
  // "the telemetry catches everything". Forcing such an error into one of the
  // pipeline stages to avoid adding a value would have put a wrong value on the
  // rail to save an enum entry.
  //
  // ---- two props added 2026-08-09, both ADDITIVE ----
  //
  // ⚠️ NEITHER CHANGES AN EXISTING FIELD'S MEANING. `stage` and `reason` carry
  // exactly the values they carried yesterday, so every dashboard and every
  // view in scripts/telemetry-migration.sql keeps reading what it always read.
  // Redefining a live field is the founder's own hand; adding beside it is not.
  // (validateEvent had no optional props until 2026-10-01 — see its "missing a
  // required prop" check — so both props are supplied at ALL FIVE call sites,
  // with a neutral value where the axis does not apply. That is the cost of
  // the no-optionals law and it is the right cost: a prop that is sometimes
  // absent is a prop no query can trust.)
  //
  // `class` — WHICH KIND of character a standard font refused, for the
  // `commit`/`unsupported` decline only ('none' everywhere else). Derived from
  // the FIRST offending codepoint via unsupportedCharClass() above, which is
  // the only door and can return nothing but the enum. NEVER the character,
  // never the string. Why it earns a field: "someone put an emoji in a form"
  // and "an entire script we cannot serve" are the same event today, and they
  // are not the same product problem.
  //
  // `blocked` — DID THIS ACTUALLY STOP THE USER, or is it a forewarning on
  // something that SUCCEEDED? Two of our five call sites report a failure for
  // a thing that worked fine:
  //   - the protected-PDF notice at import (js/v2/app.js) fires for a file
  //     that OPENED and is fully editable; only the eventual PDF export will
  //     refuse it. blocked: false.
  //   - the unencodable-character warning at commit (js/v2/app.js) fires for
  //     text we then COMMIT anyway — WARN, never DROP (founder ruling
  //     2026-07-29). blocked: false.
  // and three report a genuine dead end: the file that could not be opened at
  // all, the export that produced no bytes, and an uncaught runtime error.
  // blocked: true.
  //
  // Before this prop the ONLY way to tell a protected-PDF NOTICE from a
  // protected-PDF DECLINE on the rail was whether a `doc_open` happened to
  // arrive alongside it — a per-session join that is unreliable by
  // construction (same session, same stage, same reason, and a doc_open can be
  // dropped or arrive in a different batch). So "how many people can't open
  // their files" was being answered with a number that included people whose
  // files opened perfectly. Counting a success as a failure makes the rail
  // pessimistic in exactly the place the push policy trusts it most.
  // failure_cause (added 2026-09-06): WHAT KIND of thing threw, beside every
  // `failure` that has a caught error. `reason` above was 'unknown' for the
  // majority of real failures (218 events / 65 sessions by 2026-08-31 — more
  // than every named reason together), so "what breaks" was unanswerable for
  // most breakages. `name` is the error's constructor name collapsed to a fixed
  // list; `hint` is which FAMILY of library wording the message used, derived
  // by core/failure-reason.js's failureCause() — a pure module that matches
  // the message and discards it. No string ever travels; both are enums here.
  //
  // ⚠️ A SEPARATE EVENT, NOT NEW PROPS ON `failure`, and that is load-bearing:
  // validateEvent rejects a MISSING prop and api/t.js runs this same module,
  // so adding a required prop to `failure` would drop every failure event
  // from a client still on a cached build until it refreshed — the identical
  // hazard the 7c2a064 ruling refused for prop REMOVALS. An additive event
  // blanks nothing: old clients simply never send it. Join to `failure` by
  // session + adjacent timestamp; the stage is repeated here so a cause is
  // readable on its own row.
  // boot_failure (2026-09-07): THE ONE EVENT NOT EMITTED BY js/. A cross-deploy
  // asset skew kills js/v2/app.js at module top level, and js/v2/telemetry.js is
  // in that same graph — so there is no live code left to call tel(). The rail's
  // blindness here is STRUCTURAL, not a missing call site: Sentry saw 9 events
  // over twelve days (JAVASCRIPT-V/J/Y/Z, 2026-08-18 → 08-30) and our own rail
  // saw zero, by construction.
  //
  // It is therefore sent by the inline boot guard in index.html's <head>, which
  // hand-builds the envelope and imports nothing. api/t.js validates it against
  // THIS module all the same, which is why the shape is pinned by
  // tests/core/boot-failure-beacon.test.mjs against the actual bytes the page
  // sends — an off-schema event is dropped SILENTLY, so a wrong shape here would
  // look exactly like the outage it is meant to report.
  //
  // kind: WHICH HALF OF THE SKEW. 'missing-export' is a stale module beside a
  // fresh sibling importing a binding it does not have; 'null-dom' is a stale
  // HTML beside fresh JS, so an id the code expects is absent; 'syntax' is a
  // truncated or otherwise unparseable module. They need different remedies, so
  // one bucket for all three would make the rail unable to say which is running.
  // action: WHAT THE GUARD DID. 'heal' = purging and reloading now. 'repeat' =
  // it already healed this session and the page died again, i.e. the reload did
  // NOT fix it — the one value that tells us the recovery is insufficient rather
  // than working. 'declined' = it deliberately did not heal (offline, where
  // emptying the cache would replace a dead editor with a browser error page, or
  // sessionStorage unavailable, where "once" cannot be enforced).
  //
  // NOTE the ATTRIBUTION LIMIT: the guard sends app_version 'dev', so api/t.js
  // stamps the SERVER's deploy SHA at arrival. That is not laziness — /api/rev
  // cannot be consulted without a module, and for a SKEW the "build the user
  // loaded" is not one value; a mixture of builds is precisely what is reported.
  boot_failure: {
    kind: ['missing-export', 'null-dom', 'syntax'],
    action: ['heal', 'repeat', 'declined'],
  },
  failure_cause: {
    stage: ['import', 'commit', 'export', 'compress', 'render', 'runtime', 'ocr'],
    name: [
      'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError',
      'InvalidStateError', 'EncodingError', 'NotSupportedError', 'SecurityError',
      'QuotaExceededError', 'AbortError', 'NetworkError', 'DataCloneError',
      'other', 'none',
    ],
    hint: [
      'empty', 'encode', 'glyph', 'alloc', 'stack', 'encrypted', 'parse', 'image',
      'undefined-prop', 'worker', 'fetch', 'timeout', 'none',
    ],
  },
  failure: {
    // 'ocr' (added 2026-08-23, rung S2): the engine failed to load or threw
    // during recognition. Its own stage rather than 'runtime' because the
    // remedy is different in kind — a 5 MB download over an Indonesian mobile
    // connection is the likely cause, and burying that inside the generic
    // runtime bucket would make the one number that could justify shrinking
    // the payload impossible to read. Enum ADDITION only; see the note on
    // `reason` below for why additions are the safe direction.
    stage: ['import', 'commit', 'export', 'compress', 'render', 'runtime', 'ocr'],
    // 'font-fallback' (added 2026-08-09, audit finding 2): a custom/clone font
    // fetch failed at export and core/export.js substituted Helvetica in the
    // kept file. Always blocked:false — the export SUCCEEDED, wrongly; this is
    // the forewarning shape the encrypted-import notice already uses. Enum
    // ADDITION only: old cached clients never send it, so nothing blanks
    // (removals are the two-release hazard, not additions).
    reason: ['encrypted', 'corrupt', 'out-of-memory', 'unsupported', 'timeout', 'font-fallback', 'unknown'],
    class: UNSUPPORTED_CLASS,
    blocked: 'bool',
  },
  // spec-edit-fidelity-instrumentation.md Increment C: the visual oracle —
  // THE FEATURE VOTE (2026-10-02, founder ruling: users vote on planned
  // features, release order follows the vote). `features` are ids from the ONE
  // list in core/features.js (never labels, so rewording a checkbox changes no
  // stored data), at most MAX_VOTES, distinct. `has_text` says only THAT the
  // person also wrote an idea; the idea itself goes through api/feedback.js,
  // never this rail. api/votes.js counts these rows, one vote per feature per
  // visitor (the latest vote of each visitor wins), so a re-send is harmless.
  //
  // `round` (2026-10-23, round 2 of the vote): which round the ballot was cast in.
  // OPTIONAL (OPTIONAL_PROPS below), so a cached client from before it existed still
  // lands its event; only the new client sends it. An int, never a label.
  feature_vote: {
    features: { set: FEATURE_IDS, max: MAX_VOTES },
    has_text: 'bool',
    round: 'int',
  },

  // THE QR PAGE (/qr, js/qr.js): the person took the code away. 'download' is the
  // PNG, 'copy' the image to the clipboard; each fires on the tap, before the
  // browser says whether it worked (the source site counted taps the same way).
  // Content-blind by the only possible construction: an enum of two verbs. The
  // link that was typed, and the code made from it, never ride this rail, and the
  // page's own last paragraph promises exactly that. ADDITIVE: no existing event
  // or prop changes, and a cached client simply never sends it.
  qr_use: {
    action: ['download', 'copy'],
  },

  // core/visual-oracle.js's compareRegions() on the edited line's own region,
  // pristine (the rebake's PREVIOUS raster) vs stamped (the raster it just
  // produced). A separate event from commit_paint (not new fields riding on
  // it): commit_paint fires unconditionally for every touched-edit commit,
  // rebake success or not, but the oracle needs a REAL prior raster AND a
  // successful new one to crop from — folding it into commit_paint would mean
  // either firing it with fabricated defaults on a decline, or leaving
  // commit_paint's own required props sometimes absent (the schema's own law
  // forbids optional props — see validateEvent's "missing a required prop"
  // check). A dedicated event fires only when there's a real comparison to
  // report, exactly the "declines rather than guesses" discipline every other
  // ladder event already follows.
  visual_oracle: {
    weight_ratio: RATIO_BUCKET,
    height_ratio: RATIO_BUCKET,
    overflow: 'bool',
    // ink_ratio (added 2026-07-28, the "Pondok Sapi"/"Cibeber" incident):
    // core/visual-oracle.js's compareRegions().inkRatio, bucketed by
    // inkRatioBucket() above — NOT ratioBucket(). Shares RATIO_BUCKET's five
    // string VALUES (same label vocabulary reads the same on a dashboard
    // regardless of which prop it's on) but a completely different, tighter
    // set of cut points — see inkRatioBucket's own header comment for the
    // incident numbers and why ratioBucket's cuts would have hidden this
    // exact defect again.
    ink_ratio: RATIO_BUCKET,
  },

  // ---- "Simpan editan" (2026-10-06, specs/spec-simpan-editan.md) — ALL ADDITIVE ----
  // Content-blind like everything here: no file name, no content, no ids. A saved
  // document is the user's; the rail learns only THAT the feature was used.
  //   save_manual:      the File-menu "Simpan editan" succeeded. `update` is a
  //                     second save of the same open document (an existing entry
  //                     rewritten), as against a new entry. Failures are NOT an
  //                     event: the user is told, and the number would only say
  //                     the browser's storage was full.
  //   autosave_restore: the reopen dialog on the homepage. offered = shown,
  //                     accepted = "reopen", declined = closed any other way. The
  //                     ratio accepted/offered is the whole question the dialog
  //                     exists to answer (it also announces the feature).
  //   saved_list_open:  the saved list was opened (from the File menu or from the
  //                     dialog); `entries` is how many it held.
  save_manual: { pages: PAGES_BUCKET, update: 'bool' },
  autosave_restore: { action: ['offered', 'accepted', 'declined'] },
  saved_list_open: { entries: SAVED_COUNT_BUCKET },
};

function validateProp(descriptor, value) {
  if (Array.isArray(descriptor)) return typeof value === 'string' && descriptor.includes(value);
  if (descriptor && typeof descriptor === 'object' && Array.isArray(descriptor.set)) {
    return Array.isArray(value)
      && value.length <= descriptor.max
      && new Set(value).size === value.length
      && value.every((v) => typeof v === 'string' && descriptor.set.includes(v));
  }
  if (descriptor === 'bool') return typeof value === 'boolean';
  if (descriptor === 'int') return Number.isInteger(value) && value >= 0;
  if (descriptor === 'duration') {
    return Number.isInteger(value) && value >= 0 && value <= DURATION_MAX_MS && value % DURATION_STEP_MS === 0;
  }
  // An unrecognised descriptor is a bug IN this file, not a caller mistake —
  // fail closed rather than silently accept anything.
  return false;
}

// OPTIONAL props, per event (added 2026-10-01, seat ruling: a prop added to a
// live event is NEVER required). Every prop is required unless listed here.
// WHY: api/t.js validates with this same module, so a newly REQUIRED prop
// makes every cached PWA client — still running the JS from before the prop
// existed — lose the WHOLE event until it refreshes. An optional prop is
// still type-checked when present; it may only be absent. Kept as a side
// table, not a descriptor wrapper, so every descriptor in SCHEMA keeps its
// enum/bool/int shape (the no-string-prop law walks them).
export const OPTIONAL_PROPS = {
  insert: new Set(['decision', 'decided_live', 'flips', 'block_lines', 'reflowed']),
  block_edit: new Set(['decline_reason']),
  feature_vote: new Set(['round']),
};

// Pure, no I/O. {ok:true, clean} | {ok:false, reason, prop?}. Strict on every
// axis the spec calls out: unknown event, unknown prop, missing required prop,
// enum value outside the list, and wrong type all fail the WHOLE event (never a
// partial pass) — a bad call site should be loud, not silently half-recorded.
//
// `reason` (added 2026-10-02, ADDITIVE: every caller reads only .ok/.clean, and
// no verdict changed) says WHICH axis failed, so api/t.js can COUNT what it
// discards instead of only what it keeps (TODO "telemetry rejection counter").
// Closed set, REJECT_REASONS below. unknown_prop and missing_prop are almost
// always version skew (a cached client older or newer than the schema);
// bad_value and unknown_event are almost always our own bug.
// `prop` is set only for missing_prop and bad_value, and it is then a key OF
// THE SCHEMA (declared by us), never a name the caller sent: the sender
// controls an unknown prop's name, so that one is deliberately not reported.
export const REJECT_REASONS = Object.freeze(['unknown_event', 'unknown_prop', 'missing_prop', 'bad_value']);

export function validateEvent(name, props) {
  // Own keys only: SCHEMA is a plain object, and 'constructor' or '__proto__' would
  // otherwise resolve through Object.prototype and validate (tests/core/telemetry-proto-keys).
  const shape = Object.hasOwn(SCHEMA, name) ? SCHEMA[name] : null;
  if (!shape) return { ok: false, reason: 'unknown_event' };

  const src = props && typeof props === 'object' && !Array.isArray(props) ? props : {};
  const declaredKeys = Object.keys(shape);

  for (const key of Object.keys(src)) {
    if (!Object.hasOwn(shape, key)) return { ok: false, reason: 'unknown_prop' }; // unknown prop
  }

  const clean = {};
  for (const key of declaredKeys) {
    if (!(key in src)) {
      if (OPTIONAL_PROPS[name]?.has(key)) continue; // optional and absent: fine
      return { ok: false, reason: 'missing_prop', prop: key }; // missing a required prop
    }
    if (!validateProp(shape[key], src[key])) return { ok: false, reason: 'bad_value', prop: key }; // wrong type / bad enum
    clean[key] = src[key];
  }
  return { ok: true, clean };
}
