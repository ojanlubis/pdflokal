/*
 * PDFLokal — v2/download-sheet.js  (the Unduh sheet: the OUTPUT pipeline)
 * ============================================================================
 * Founder-approved design (simulated first, Jul 2): conversions and
 * compression are OUTPUT FORMATS, not editing verbs — so they live here, on
 * the way out, and the toolbar stays pure. Axes: Format (PDF | Gambar) ×
 * Ukuran × Halaman, plus Word (PDF→Word, open beta since 2026-12-11: Ojan's "taro di sheet
 * Unduh"; Word has no Ukuran). Decisions locked: ONE compress preset · JPG default (no
 * AVIF — canvas can't encode it, old devices can't read it) · many images =
 * one ZIP · "Pilih halaman" reuses Kelola Halaman, never a second picker.
 *
 * The 90% path stays 2 taps: defaults are already right (PDF·Asli·Semua) and
 * the big button is always armed. Opening the sheet starts building the real
 * PDF in the background, so the size on the button is TRUE — and by the time
 * most people tap, the bytes are ready: the sheet is a perf win in disguise.
 */

import { ensurePdfJs, ensurePdfLib, ensureFflate } from '../core/vendor.js';
import { track } from '../lib/analytics.js';
import { tel } from './telemetry.js';
import { t as tr, formatDecimal } from '../lib/i18n.js';
import { failureReason, failureCause } from '../core/failure-reason.js';
import { durationBucket, pagesBucket } from '../core/telemetry-schema.js';
import { showStamp } from './celebrate.js';
import { buildPdfArtifact } from './pdf-builder.js';
import { passThroughSource } from '../core/export.js';
import { coveredNoteShows } from './edit-expectations.js';
/* global ImageBitmap */
import { isIOS } from '../core/ios.js';

// PDF→WORD (2026-12-11, open beta; seat decisions 2026-12-11 ~16:00). The engine is
// js/docx/ (client.js is its one entry, loaded only on the first Word download). It is
// fed the BUILT pdf (state.base), so edits, signatures and the page selection all ride
// along, exactly as the image path does. Device limits (pages, bytes) are the engine's
// own: docx/policy.js, refused before any work as a LimitError with a code.
const WORD_LIMIT_CODES = new Set(['too-many-pages', 'input-too-large', 'output-too-large']);

// OCR for scanned pages: the editor's own engine (v2/ocr-engine.js, loaded only if the
// converter meets a page with no text). Same shape as lab-docx.js, which the browser
// spec drives. The worker hands an ImageBitmap; the engine wants a canvas.
async function ocrForWord({ source, scale }) {
  const [{ recognizeCanvas }, { ocrLinesToPageLines }] = await Promise.all([import('./ocr-engine.js'), import('../core/ocr-lines.js')]);
  let canvas = source;
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d').drawImage(source, 0, 0);
  }
  return ocrLinesToPageLines(await recognizeCanvas(canvas), scale);
}

// WHAT TO SAY WHEN IT FAILS, AND WHEN NOT TO SAY "TRY AGAIN".
// Founder ruling via PM, 2026-07-29: advice that cannot work is worse than no
// advice, because it converts OUR failure into THEIR wasted effort. On
// 2026-07-28 one user pressed Unduh 41 times against a document that could
// never export, because the toast told them to try again every single time.
// Retry survives only where a retry can genuinely change the outcome.
// COPY IS PLACEHOLDER - client-facing words are Fauzan's, per the seat.
// Exported for tests: the rule is "which failures can a retry actually change",
// and it has to be checkable, not just commented.
export const RETRYABLE = new Set(['unknown', 'timeout', 'out-of-memory']);
export function failMessage(reason) {
  // The retry sentence is gated on the SET, never on a default branch, so a new
  // reason added to the schema cannot quietly inherit "try again".
  if (RETRYABLE.has(reason)) return tr('sheet.fail.retry'); // TODO(copy)
  switch (reason) {
    case 'encrypted': return tr('sheet.fail.encrypted'); // TODO(copy)
    case 'corrupt': return tr('sheet.fail.corrupt'); // TODO(copy)
    case 'unsupported': return tr('sheet.fail.unsupported'); // TODO(copy)
    default: return tr('sheet.fail.unknown'); // TODO(copy) - no retry advice for an unknown-to-us reason
  }
}

// THE SEAL NOTE. A document carrying an Indonesian e-meterai or a digital
// signature opens fine here, and any download that REBUILDS it breaks the
// cryptographic seal while the visible stamp survives as page content — the
// user ends up holding a file that looks stamped and fails verification. We
// say so, next to the button that does it, and we do not block: editing your
// own stamped document is legitimate and it is their file.
//
// RULED BY FAUZAN 2026-09-09 ("ok the copy is approved"), drafted by the seat so
// authoring became approving. Recorded in the seat's decisions.md 2026-09-09, and
// asserted VERBATIM in tests/pdf-bermeterai.spec.js so nothing tidies it later.
// The seal note's copy is the key 'sheet.signedNote', read at render time (below).

const COMPRESS_QUALITY = 0.72; // the "Otomatis" preset — one sane default, still
const COMPRESS_MAXDIM = 1600;  // the right answer when the user has no hard cap.

// The founder call used to be "the ONE preset, no levels until data asks."
// The data asked. Every long-tail query under "kompres pdf" in Indonesia is a
// SIZE: "kompres pdf 500kb", "kompres pdf 1mb", "kompres pdf 100kb" — because
// CPNS, SNBP and e-filing portals reject a berkas over a hard cap. These are the
// caps people actually type. See compressToTargetBytes() in js/core/compress.js.
//
// DECIMAL BYTES, ON PURPOSE. "200 KB" on a portal may mean 200,000 or 204,800
// bytes, and we cannot tell which a given portal enforces. A file at 204,000 bytes
// passes one reading and is rejected by the other, and being rejected after we said
// "muat di bawah 200 KB" is the one failure this feature must not have. So the cap
// is the SMALLER reading: a file under 200,000 bytes passes both. (Which base each
// portal enforces is not measured here; this is the safe side of not knowing.)
// Exported so tests/core/size-caps.test.mjs can hold the table to that rule.
export const TARGETS = [
  { v: null, get label() { return tr('sheet.auto'); } },
  { v: 2_000_000, label: '2 MB' },
  { v: 1_000_000, label: '1 MB' },
  { v: 500_000, label: '500 KB' },
  { v: 200_000, label: '200 KB' },
  { v: 100_000, label: '100 KB' },
];
const IMG_DIMS = { asli: null, sedang: 1500, kecil: 800 };

// Show KB right up to 1 MB, not just below 0.1 MB. The upload caps people fight
// with are quoted in KB ("maksimal 500KB"), so a result rendered "0,33 MB" makes
// the user do the conversion themselves at exactly the moment they're anxious
// about whether it fits. "335 KB" answers the question they actually have.
// DECIMAL, to match the presets: KB = 1000 bytes, MB = 1,000,000 (TARGETS above).
// A 204,000-byte result must not read "199 KB" beside "belum masuk 200 KB".
// Exported for tests/core/size-caps.test.mjs.
export function fmtMB(bytes) {
  const mb = bytes / 1_000_000;
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${formatDecimal(mb, 1)} MB`;
}

// deps = {
//   modal, getDoc, getBaseName,
//   pickPages: () => Promise<pageIds[]|null>   — opens Kelola Halaman in pick mode
//   download: (blob, filename, { whole }) => void   — whole: all pages, not a picked subset
//   onWholeDocExported?: () => void  — a download of ALL pages finished (never a picked subset)
//   toast: (msg) => void
// }
export function createDownloadSheet(deps) {
  const { modal } = deps;
  const el = (id) => modal.querySelector(id);

  // THE SEAL NOTE'S ELEMENT, OWNED HERE. It landed on 2026-09-09 as one <p> in
  // index.html plus the render() line that fills it — and a shell served from
  // the service worker's cache (a launch whose first request failed) beside a
  // fresh copy of this module had render() setting .hidden on null: 63 taps in
  // twelve days, every one a user who could not download (Sentry
  // JAVASCRIPT-10/13). A module must not require the shell it runs in to be
  // its own age. When the element is missing it is mounted where the shell
  // would have put it, just above the CTA; when it is present nothing here
  // runs. sw.js now refreshes the shell it falls back to, which closes the
  // mechanism measured, not the class; this closes the class for this one
  // element, as every element born after a shell's install day has to.
  function signedNoteEl() {
    let p = el('#ds-signed');
    if (p) return p;
    p = document.createElement('p');
    p.className = 'ds-note';
    p.id = 'ds-signed';
    p.hidden = true;
    const cta = el('#ds-cta');
    if (cta) cta.insertAdjacentElement('beforebegin', p);
    else modal.appendChild(p);
    return p;
  }

  // THE COVERED NOTE'S ELEMENT (key sheet.coveredNote), mounted lazily for the
  // same reason signedNoteEl is: index.html is the body template of every
  // generated page and a module must not require a shell of its own age. Sits
  // right after the seal note, so when both apply they read in that order.
  function coveredNoteEl() {
    let p = el('#ds-covered');
    if (p) return p;
    p = document.createElement('p');
    p.className = 'ds-note';
    p.id = 'ds-covered';
    p.hidden = true;
    const anchor = signedNoteEl();
    anchor.insertAdjacentElement('afterend', p);
    return p;
  }

  // THE LOCKED NOTE'S ELEMENT (key sheet.lockedNote), mounted lazily for the
  // same reason as the two above. Sits after the covered note.
  function lockedNoteEl() {
    let p = el('#ds-locked');
    if (p) return p;
    p = document.createElement('p');
    p.className = 'ds-note';
    p.id = 'ds-locked';
    p.hidden = true;
    coveredNoteEl().insertAdjacentElement('afterend', p);
    return p;
  }

  const state = {
    format: 'pdf', imgfmt: 'jpg', size: 'asli', target: null, picked: null, // null = semua / no cap
    base: null,        // { bytes, size } — the real built PDF for current selection
    compressed: null,  // { bytes, size, unchanged }
    buildError: null,  // the error that PREVENTED base — rethrown at the CTA so the
                       // rail reports the cause, not our own 'build missing' symptom

    building: false, compressing: false, exporting: false,
    seq: 0,            // invalidates in-flight builds when selection changes
  };
  // export_sheet_close bookkeeping. `openedAt` is also the "an open is on the
  // books" flag: null means the close handler has nothing to report.
  let openedAt = null;
  let closeHow = null;   // set together with closeSnap by markClose()
  let closeSnap = null;  // { built, waited } as of the moment the person closed it

  // ---- real bytes (built lazily, cached per sheet-open + page selection) ------
  function selectedPages() {
    const doc = deps.getDoc();
    if (!state.picked) return doc.pages;
    return doc.pages.filter((p) => state.picked.includes(p.id));
  }

  // The shallow Doc the export is actually given: the same sources, only the
  // selected pages. ONE HOME on purpose — buildBase exports it and the seal
  // note below asks core/export.js what will happen to it, and those two must
  // never be able to disagree about which document is being talked about.
  function currentSubset() {
    return {
      sources: deps.getDoc().sources,
      pages: selectedPages(),
      selection: { pageId: null, annotationId: null },
    };
  }

  // Will THIS download rebuild the file, and therefore break a seal? Asked of
  // core/export.js's own predicate rather than re-derived here, so the note
  // cannot drift from the code that decides. Two ways to reach a rebuild:
  //   - the PDF path at any size other than Asli (Compress rasterizes and
  //     rebuilds — the seal is gone whatever the source looked like);
  //   - the image path, where there is no PDF left to carry a seal at all;
  //   - or an eligible-looking document that isn't (an annotation, a rotation,
  //     a page unticked, a merge), which passThroughSource decides.
  function sealSurvivesThisDownload() {
    if (state.format !== 'pdf' || state.size !== 'asli') return false;
    return !!passThroughSource(currentSubset());
  }

  // ---- the image path's fallback source (2026-08-09) ---------------------------
  //
  // THE BUG THIS EXISTS FOR. `buildBase()` runs pdf-lib's buildPdfBytes the
  // moment the sheet opens, whatever format is selected. pdf-lib throws on an
  // encrypted source and has no decrypt path anywhere in this stack, so
  // `state.base` stays null — and the IMAGE branch of doExport then threw
  // `state.buildError` before it ever reached renderPdfToImages, which is pure
  // PDF.js and contains no pdf-lib at all. PDF.js implements the standard
  // security handler, so it rasterizes these files perfectly: measured against
  // a plain control, an owner-locked RC4 file and an owner-locked AES-256
  // file, renderPdfToImages on the RAW BYTES returned byte-identical output for
  // all three. We were refusing an export we can perform, and saying "PDF ini
  // terkunci, jadi nggak bisa disimpan ulang" — true of the PDF format, false
  // of images.
  //
  // ⚠️ WHY THIS IS NOT SIMPLY "rasterize the source bytes on the image path".
  // The normal image export rasterizes the BUILT pdf, which carries every
  // annotation, signature and baked edit. Falling back to the source bytes
  // unconditionally would silently drop all of them from every image export —
  // trading a loud honest refusal for quiet data loss, which is the same trade
  // `ignoreEncryption` offers and the same one we refused there. So the
  // fallback is used ONLY when the build actually failed, and only when the
  // source bytes are provably the whole truth for the selected pages:
  //   - exactly ONE source, and it is a PDF (nothing to compose);
  //   - NO annotations on any selected page (nothing to lose);
  //   - NO user rotation on any selected page (renderPdfToImages honours the
  //     intrinsic /Rotate, and has no way to apply a further turn).
  // Anything else keeps throwing the real build error, which is the honest
  // answer. Returns { bytes, pageNumbers } or null.
  function imageFallbackSource() {
    const doc = deps.getDoc();
    if (!doc || doc.sources?.length !== 1) return null;
    const pages = selectedPages();
    if (!pages.length) return null;
    if (pages.some((p) => p.isFromImage || p.annotations?.length || (p.rotation || 0) !== 0)) return null;
    const bytes = doc.sources[0].bytes;
    if (!bytes?.length) return null;
    return { bytes, pageNumbers: pages.map((p) => p.sourcePageNum + 1) };
  }

  // Did the big button have something to hand over RIGHT NOW? The same bytes
  // doExport would reach for, so "built:false" means a tap at this instant would
  // have waited. PDF: the selected size's bytes (Kompres is a SECOND build, so a
  // sheet closed while it still runs is not built). Image: the built PDF, or the
  // locked-PDF fallback that the image path is allowed to use instead. Pure read.
  function ctaHasBytes() {
    if (state.format === 'word') return false; // a .docx is made at the tap, never ahead of it
    if (state.format === 'pdf') return !!(state.size === 'kompres' ? state.compressed : state.base);
    return !!(state.base || imageFallbackSource());
  }

  async function buildBase() {
    const seq = ++state.seq;
    state.base = null;
    state.compressed = null;
    state.buildError = null;
    state.building = true;
    render();
    try {
      const subset = currentSubset();
      // A failed font fetch mid-build silently substitutes Helvetica in the
      // FILE (core/export.js's cacheFallbackFont) — the one witness is this
      // callback. Collected on a local so a superseded build can never flag
      // the current one; surfaced at the CTA (doExport), the moment the user
      // actually takes the bytes, not here (the build may still be discarded).
      const { bytes, fontFallback, covered, lockedPages } = await buildPdfArtifact(subset);
      if (seq !== state.seq) return; // selection changed mid-build
      state.base = { bytes, size: bytes.length, fontFallback, covered, lockedPages };
    } catch (err) {
      console.error(err);
      // ⚠️ KEEP THE ERROR. This is where an export ACTUALLY fails — the build,
      // not the download click. Until 2026-07-28 it died right here: logged to
      // the user's own console, toasted, and dropped. `doExport` later found
      // `state.base` empty and threw its own `new Error('build missing')`, so
      // the failure that reached the rail carried none of the original
      // identity. One user's 41 consecutive failures all recorded
      // `reason: 'unknown'` for that reason, and no classifier could have
      // rescued them — by the time anything asked "why", the why was gone.
      if (seq === state.seq) {
        state.buildError = err;
        // Classify HERE too: this toast fires when the sheet opens, which is
        // the first moment the user learns anything is wrong.
        //
        // ...but ONLY when the failure actually blocks the format in front of
        // the user. Arriving from /pdf-ke-gambar with a locked file opens this
        // sheet on Gambar, where the export will succeed from the source bytes
        // — telling them it "can't be saved" would be a lie about the very
        // thing they are about to do successfully.
        if (state.format === 'pdf' || !imageFallbackSource()) {
          deps.toast(failMessage(failureReason(err)));
        }
      }
    } finally {
      if (seq === state.seq) { state.building = false; render(); }
    }
    // Rebuilding invalidated any compressed bytes. If Compress is STILL the
    // selected size, re-run it now — otherwise the CTA would reach for bytes
    // that no longer exist (founder-caught: compress → re-pick pages → stuck).
    if (seq === state.seq && state.base && state.format === 'pdf' && state.size === 'kompres') {
      buildCompressed();
    }
  }

  async function buildCompressed() {
    if (state.compressed || state.compressing) return;
    const seq = state.seq;
    let capChanged = false; // see the target check below
    state.compressing = true;
    render();
    try {
      // Wait for the base build if it's still running.
      while (state.building && seq === state.seq) {
        await new Promise((r) => setTimeout(r, 120));
      }
      if (seq !== state.seq || !state.base) return;
      // compress.js rasterizes with pdf.js and rebuilds with pdf-lib, taking both
      // off globalThis. pdf-lib is already up (buildBase needed it), but pdf.js
      // may NOT be — a doc built from images alone never imported a PDF. Ensure
      // both; the already-loaded one resolves instantly.
      const [{ compressPdfBytes, compressToTargetBytes }] = await Promise.all([
        import('../core/compress.js'), ensurePdfJs(), ensurePdfLib(),
      ]);
      const target = state.target;
      const out = target
        // Hunt for the highest quality that fits under the user's hard cap. Costs
        // ~3 rebuild passes (binary search over the ladder), so narrate it.
        ? await compressToTargetBytes(state.base.bytes, {
          targetBytes: target,
          onProgress: ({ pass }) => {
            if (seq !== state.seq) return;
            const m = el('#ds-cta-main');
            if (m) m.textContent = tr('sheet.progress.search', { pass });
          },
        })
        : await compressPdfBytes(state.base.bytes, {
          quality: COMPRESS_QUALITY, maxDim: COMPRESS_MAXDIM,
        });
      if (seq !== state.seq) return;
      // WHY: a cap tap while this run was in flight set compressed=null and
      // called us, but the single-flight guard above returned at once. Storing
      // this result would hand Unduh a file built for the OLD cap (Otomatis
      // bytes for a 500 KB portal). Drop it; finally restarts for the new cap.
      if (target !== state.target) { capChanged = true; return; }
      // reachedTarget is carried through so the UI can be HONEST when we couldn't
      // make the cap. A berkas the user believes is 500 KB but isn't gets silently
      // rejected by the portal — worse than one they know is too big. It is
      // `true` for the no-target path (there was no cap to miss).
      state.compressed = {
        bytes: out.bytes, size: out.size, unchanged: out.unchanged,
        target, reachedTarget: out.reachedTarget ?? true,
      };
      // SUDAH OPTIMAL: the honesty guard gets a face. The file was already as
      // small as it honestly gets — we say so with a stamp instead of faking
      // savings. Stamped INTO the dialog (top layer covers body-fixed elements).
      if (out.unchanged && modal.open) {
        showStamp(tr('sheet.stamp.optimal'), { duration: 1300, host: modal });
      }
    } catch (err) {
      console.error(err);
      if (seq === state.seq) { state.size = 'asli'; deps.toast(tr('sheet.compressFailed')); }
    } finally {
      // Clear the flag UNCONDITIONALLY (review H1): a run superseded by ++seq
      // must not leave `compressing` wedged true — that blocked every future
      // buildCompressed via its own re-entry guard, and doExport's wait loop
      // never exited (Compress dead for the whole session). Single-flight
      // makes the unconditional clear safe: the guard prevents a second run
      // while this one is alive.
      state.compressing = false;
      if (seq === state.seq && !capChanged) {
        render();
      } else if (state.format === 'pdf' && state.size === 'kompres' && !state.compressed) {
        // Superseded while Compress is still what the user wants → restart
        // for the NEW selection (this run's result was for stale pages, or
        // for a cap the user has since changed).
        buildCompressed();
      }
    }
  }

  // ---- render -------------------------------------------------------------------
  // aria-pressed beside the `on` class: the class only paints the choice, so a
  // screen reader heard "PDF, button" on every option and never which one was on.
  function segSync(rootId, val) {
    for (const b of el(rootId).querySelectorAll('button')) {
      const on = b.dataset.v === val;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  function render() {
    const doc = deps.getDoc();
    const nAll = doc.pages.length;
    const n = state.picked ? state.picked.length : nAll;

    el('#ds-meta').textContent = tr('sheet.meta', { name: deps.getBaseName(), count: nAll }) +
      (state.base ? ` · ${fmtMB(state.base.size)}` : '');

    segSync('#ds-format', state.format);
    el('#ds-row-imgfmt').hidden = state.format !== 'img';
    // Found through #ds-size, not the row's own id: #ds-row-size landed with
    // Word (2026-12-11), and a shell older than that beside this module had
    // render() setting .hidden on null, so the sheet never opened (Sentry
    // 7894854666/-816, one Android phone, 16 taps). Same class as #ds-signed.
    el('#ds-size').closest('.ds-row').hidden = state.format === 'word';
    segSync('#ds-imgfmt', state.imgfmt);

    // Ukuran row depends on format.
    const sizeRow = el('#ds-size');
    sizeRow.innerHTML = '';
    const mkBtn = (v, label, subHtml) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.v = v;
      b.innerHTML = `${label}${subHtml ? `<small>${subHtml}</small>` : ''}`;
      if (state.size === v) b.classList.add('on');
      b.setAttribute('aria-pressed', String(state.size === v));
      b.addEventListener('click', () => {
        state.size = v;
        if (state.format === 'pdf' && v === 'kompres') buildCompressed();
        render();
      });
      sizeRow.appendChild(b);
    };
    if (state.format === 'pdf') {
      if (!['asli', 'kompres'].includes(state.size)) state.size = 'asli';
      mkBtn('asli', tr('sheet.size.original'), state.base ? fmtMB(state.base.size) : '<span class="ds-spin"></span>');
      let sub = tr('sheet.size.smaller');
      if (state.compressing) sub = `<span class="ds-spin"></span> ${tr('sheet.size.calculating')}`;
      else if (state.compressed) {
        sub = state.compressed.unchanged
          ? tr('sheet.size.optimal')
          : `${fmtMB(state.compressed.size)} · <span class="ds-hemat">${tr('sheet.size.saved', { pct: Math.round((1 - state.compressed.size / state.base.size) * 100) })}</span>`;
      }
      mkBtn('kompres', tr('sheet.size.compress'), sub);
    } else if (state.format === 'word') {
      state.target = null;
      state.size = 'asli';
    } else {
      state.target = null; // image export has its own size row; no PDF cap applies
      if (!['asli', 'sedang', 'kecil'].includes(state.size)) state.size = 'sedang';
      mkBtn('asli', tr('sheet.size.original'), '100%');
      mkBtn('sedang', tr('sheet.size.medium'), '1500px');
      mkBtn('kecil', tr('sheet.size.small'), '800px');
    }

    // Target row: only meaningful when compressing a PDF.
    const showTarget = state.format === 'pdf' && state.size === 'kompres';
    el('#ds-row-target').hidden = !showTarget;
    if (showTarget) {
      const row = el('#ds-target');
      row.innerHTML = '';
      for (const t of TARGETS) {
        // A cap the file already meets is not a choice: offering "2 MB" for a
        // 300 KB file reads as if it would grow. Otomatis and the chosen cap
        // (a /kompres-pdf-1mb preset, say) always stay.
        if (t.v !== null && state.target !== t.v && state.base && state.base.size <= t.v) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = t.label;
        b.setAttribute('aria-pressed', String(state.target === t.v));
        if (state.target === t.v) b.classList.add('on');
        b.addEventListener('click', () => {
          if (state.target === t.v) return;
          state.target = t.v;
          state.compressed = null; // the old result was for a different cap
          buildCompressed();
          render();
        });
        row.appendChild(b);
      }
    }

    // The seal note (key sheet.signedNote). Narrower than "the document is signed"
    // on purpose: on PDF, Asli, whole document, untouched, core/export.js
    // hands the original bytes straight back and the seal is fine — telling
    // them it breaks would be false at the exact moment it is not.
    const noteEl = signedNoteEl();
    const anySigned = (doc.sources || []).some((src) => src.signed);
    // textContent, never innerHTML: the same rule showToast follows, and it
    // keeps this a string the copy ruling can replace without re-reading HTML.
    if (anySigned) noteEl.textContent = tr('sheet.signedNote');
    noteEl.hidden = !anySigned || sealSurvivesThisDownload();

    // The covered note (key sheet.coveredNote): what a Tip-Ex hides is still in
    // a PDF. Known only once the build has run (state.base.covered counts the
    // rectangles the export really painted), so it appears when the size does.
    // Format Gambar hides it; Compress hides it too, because that rasterises.
    const coveredEl = coveredNoteEl();
    coveredEl.textContent = tr('sheet.coveredNote');
    coveredEl.hidden = !coveredNoteShows({
      format: state.format, size: state.size, covered: state.base?.covered,
      compressedUnchanged: !!state.compressed?.unchanged,
    });

    // The locked note (key sheet.lockedNote): a locked PDF that had to be
    // rebuilt went out as one picture per page (core/export.js
    // addLockedPagePicture), so its text cannot be selected or searched. Known
    // once the build has run. PDF and Word only: an image download is pictures
    // by definition, and an untouched locked file passes through as itself
    // (lockedPages stays 0).
    const lockedEl = lockedNoteEl();
    lockedEl.textContent = tr('sheet.lockedNote');
    lockedEl.hidden = !(state.format !== 'img' && state.base?.lockedPages > 0);

    segSync('#ds-pages', state.picked ? 'some' : 'all');
    el('#ds-all-sub').textContent = tr('sheet.pagesAll', { count: nAll });
    el('#ds-some-sub').textContent = state.picked ? tr('sheet.pagesPicked', { count: n }) : '';

    // CTA
    const main = el('#ds-cta-main');
    const sub = el('#ds-cta-sub');
    const halTxt = state.picked ? ` ${tr('sheet.cta.pages', { count: n })}` : '';
    if (state.format === 'pdf') {
      const src = state.size === 'kompres' ? state.compressed : state.base;
      const busy = state.size === 'kompres' ? (state.compressing || state.building) : state.building;
      main.innerHTML = `${tr('sheet.cta.pdf')}${halTxt}${busy ? ' · <span class="ds-spin ds-spin-lite"></span>' : (src ? ` · ${fmtMB(src.size)}` : '')}`;
      const c = state.compressed;
      if (state.size === 'kompres' && c && c.target && !c.reachedTarget) {
        // THE HONEST MISS. We could not get under the cap. Say so plainly and give
        // the user the one lever that actually works next (fewer pages) — never
        // imply the berkas will pass when it won't.
        const cap = TARGETS.find((t) => t.v === c.target)?.label ?? fmtMB(c.target);
        sub.textContent = tr('sheet.sub.missed', { size: fmtMB(c.size), cap });
        sub.hidden = false;
      } else if (state.size === 'kompres' && c && c.target && c.reachedTarget) {
        const cap = TARGETS.find((t) => t.v === c.target)?.label ?? fmtMB(c.target);
        sub.textContent = tr('sheet.sub.fits', { size: fmtMB(c.size), cap });
        sub.hidden = false;
      } else if (state.size === 'kompres' && c && !c.unchanged) {
        sub.textContent = tr('sheet.sub.saved', { pct: Math.round((1 - c.size / state.base.size) * 100), size: fmtMB(state.base.size) });
        sub.hidden = false;
      } else if (state.size === 'kompres' && c?.unchanged) {
        sub.textContent = tr('sheet.sub.alreadySmallest');
        sub.hidden = false;
      } else {
        sub.hidden = true;
      }
    } else if (state.format === 'word') {
      if (!state.exporting) main.textContent = `${tr('sheet.cta.word')}${halTxt}`;
      sub.textContent = tr('sheet.sub.word');
      sub.hidden = false;
    } else {
      main.textContent = n === 1 ? tr('sheet.cta.imageOne') : tr('sheet.cta.imageZip', { count: n });
      sub.textContent = `${state.imgfmt.toUpperCase()} · ${state.size === 'asli' ? tr('sheet.sub.originalSize') : `${IMG_DIMS[state.size]}px`}`;
      sub.hidden = false;
    }
    el('#ds-cta').disabled = state.exporting;
  }

  // ---- interactions ----------------------------------------------------------------
  el('#ds-format').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.format = b.dataset.v;
    state.size = state.format === 'img' ? 'sedang' : 'asli';
    render();
  });
  el('#ds-imgfmt').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.imgfmt = b.dataset.v;
    render();
  });
  el('#ds-pages').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.v === 'all') {
      if (state.picked) { state.picked = null; buildBase(); }
      render();
      return;
    }
    const ids = await deps.pickPages(state.picked || []);
    if (ids && ids.length) {
      state.picked = ids;
      buildBase(); // subset PDF differs → rebuild + invalidate compress
    }
    render();
  });

  el('#ds-cta').addEventListener('click', doExport);
  el('#ds-close').addEventListener('click', () => { markClose('x'); modal.close(); });
  // A Word conversion still running when the sheet closes (any way out) is cancelled:
  // the worker is killed at once and its memory goes with it (docx/client.js).
  let wordAbort = null;
  modal.addEventListener('close', () => { if (wordAbort) wordAbort.abort(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) { markClose('backdrop'); modal.close(); } });

  // ---- export_sheet_close (2026-10-02) ------------------------------------------
  // THE ONE PLACE A CLOSE IS SEEN: the dialog's own `close` event, which fires
  // for every way out (our close() calls, Esc, and app.js's popstate close). Wiring the event to each close() call instead would miss
  // exactly the ones that do not go through this file. Esc is told apart by
  // `cancel`, which precedes `close` for the Esc key only. Anything that marked
  // nothing is 'other' (the schema note says what that does and does not mean).
  //
  // ⚠️ `built` AND `waited_ms` ARE READ WHEN THE PERSON ACTED, not when the event
  // lands. A dialog's `close` event is a queued task, not synchronous with
  // close(): measured here, a build released right after the close finished
  // BEFORE the event ran, so reading state in the listener reported built:true
  // for a sheet that was closed with nothing ready. markClose() snapshots at the
  // moment of the tap/keypress; only a close nothing here marked (app.js's popstate
  // close, at least) has to be read late, which is the best that path allows.
  function markClose(how) {
    closeHow = how;
    closeSnap = { built: ctaHasBytes(), waited: openedAt === null ? 0 : performance.now() - openedAt };
  }
  modal.addEventListener('cancel', () => markClose('escape'));
  modal.addEventListener('close', () => {
    if (openedAt === null) return; // not a close of an open we recorded
    const how = closeHow || 'other';
    const snap = closeSnap || { built: ctaHasBytes(), waited: performance.now() - openedAt };
    openedAt = null;
    closeHow = null;
    closeSnap = null;
    tel('export_sheet_close', { how, built: snap.built, waited_ms: durationBucket(snap.waited) });
  });

  function exportFormat() {
    if (state.format === 'pdf') return 'pdf';
    if (state.format === 'word') return 'docx';
    return state.imgfmt;
  }

  // PDF bytes in, { blob } out, or null when the conversion ended without a file that
  // is not a failure of ours: the device limit refused it (toast says which lever
  // works) or the person closed the sheet. A real failure throws to doExport's catch,
  // which toasts and sends failure + failure_cause like every other export.
  async function convertToWord(pdfBytes, n, seq) {
    const t0 = performance.now();
    const pages = pagesBucket(n);
    let mode = 'none';
    const main = el('#ds-cta-main');
    main.textContent = tr('sheet.progress.wordStart');
    wordAbort = new AbortController();
    try {
      const { convertPdfFile } = await import('../docx/client.js');
      const r = await convertPdfFile(pdfBytes, {
        signal: wordAbort.signal,
        ocr: ocrForWord,
        onMode: (m) => { mode = m; },
        onProgress: (d, total) => { if (seq === state.seq) main.textContent = tr('sheet.progress.word', { done: d, total }); },
      });
      tel('docx_convert', { result: 'ok', mode, pages, duration: durationBucket(performance.now() - t0) });
      return r;
    } catch (err) {
      const duration = durationBucket(performance.now() - t0);
      if (err?.name === 'AbortError') {
        tel('docx_convert', { result: 'cancel', mode, pages, duration });
        return null;
      }
      if (err?.name === 'LimitError' || WORD_LIMIT_CODES.has(err?.code)) {
        tel('docx_convert', { result: 'limit', mode, pages, duration });
        deps.toast(err.code === 'too-many-pages'
          ? tr('sheet.word.tooManyPages', { max: err.detail?.max ?? '' })
          : tr('sheet.word.tooLarge'));
        return null;
      }
      tel('docx_convert', { result: 'fail', mode, pages, duration });
      throw err;
    } finally {
      wordAbort = null;
    }
  }

  async function doExport() {
    if (state.exporting) return;
    state.exporting = true;
    render();
    const t0 = performance.now(); // spec-telemetry.md §3 export.duration — tap to bytes-in-hand
    try {
      // A BUILD THAT DIED OF A DROPPED SCRIPT IS NOT A VERDICT. buildBase ran
      // when the sheet opened and kept its error (see its catch); every tap on
      // Unduh after that re-threw the SAME stored error, so a vendor script
      // that failed to arrive once (core/vendor.js, flagged `vendorLoadFailed`)
      // killed the sheet until the user closed and reopened it. Measured on the
      // rail: five sessions, 2026-09-18 → 09-30; two of them, the failures
      // stopped the moment the sheet was reopened (bf32bd80, e7306cc1). The tap
      // now means what it says — try the build again. Only for that flag: any
      // other error is the file's own verdict and a rebuild would only repeat
      // it, and toast it twice.
      if (!state.base && !state.building && state.buildError?.vendorLoadFailed) {
        await buildBase();
      }
      // After the rebuild above: buildBase advances state.seq, and the check
      // below must compare against the build this tap is actually waiting for.
      const seq = state.seq;
      // Belt-and-braces: if Compress is selected but its bytes are missing and
      // nothing is computing them (any invalidation path), start it here.
      if (state.format === 'pdf' && state.size === 'kompres' && !state.compressed && !state.compressing) {
        buildCompressed();
      }
      // Any in-flight build: the tap means "when it's ready".
      // `!state.compressed` only counts while a base exists to compress: with
      // no base (a build that failed, e.g. an owner-locked PDF opened on
      // /kompres-pdf) nothing will ever fill it, and the CTA spun forever with
      // no failure event. Falling through reaches the rethrow of buildError.
      while ((state.building || (state.format === 'pdf' && state.size === 'kompres' && (state.compressing || (!state.compressed && state.base)))) && seq === state.seq) {
        await new Promise((r) => setTimeout(r, 120));
      }
      if (seq !== state.seq) return;
      const baseName = deps.getBaseName();
      const n = state.picked ? state.picked.length : deps.getDoc().pages.length;
      let doneNote = null; // a success note the toast below carries with the file's location

      if (state.format === 'pdf') {
        const src = state.size === 'kompres' ? state.compressed : state.base;
        // Rethrow the REAL build error when we have it. `build missing` is the
        // symptom (no bytes); state.buildError is the cause, and the cause is
        // what the rail needs. Without this the catch below can only ever
        // classify our own placeholder, which names nothing.
        if (!src) throw state.buildError || new Error('build missing');
        // No success note of its own: the BERES stamp (download chokepoint) is
        // the celebration; the toast after the branches only says where it went.
        deps.download(new Blob([src.bytes], { type: 'application/pdf' }), `${baseName}-pdflokal.pdf`, { whole: !state.picked });
      } else if (state.format === 'word') {
        const fallback = state.base ? null : imageFallbackSource();
        if (!state.base && !fallback) throw state.buildError || new Error('build missing');
        const done = await convertToWord(state.base ? state.base.bytes : fallback.bytes, n, seq);
        if (!done) return; // refused by the device limit, or cancelled: already said and counted
        deps.download(done.blob, `${baseName}-pdflokal.docx`, { whole: !state.picked });
        doneNote = tr('sheet.toast.wordDone');
      } else {
        // The built PDF when we have it (it carries the annotations); the raw
        // source otherwise, but only where that is provably the whole truth —
        // see imageFallbackSource's own WHY. A locked PDF lands here: pdf-lib
        // refused to build, PDF.js rasterizes it fine.
        const fallback = state.base ? null : imageFallbackSource();
        if (!state.base && !fallback) throw state.buildError || new Error('build missing');
        const imgBytes = state.base ? state.base.bytes : fallback.bytes;
        // renderPdfToImages rasterizes with pdf.js; zipFiles zips with fflate.
        // Both come off globalThis, so both must be up before we call in.
        const [{ renderPdfToImages, zipFiles }] = await Promise.all([
          import('../core/export-images.js'), ensurePdfJs(), ensureFflate(),
        ]);
        // Punch list #5: rendering N pages to images is real work — narrate it
        // on the CTA so "working" never looks like "hung". Surgical text update,
        // never a full render() mid-export.
        const main = el('#ds-cta-main');
        const files = await renderPdfToImages(imgBytes, {
          format: state.imgfmt, maxDim: IMG_DIMS[state.size], baseName: `${baseName}-hal`,
          // Only the fallback needs this: the built PDF already contains just
          // the selected pages, in order, so its own 1..n IS the selection.
          pageNumbers: fallback ? fallback.pageNumbers : null,
          onProgress: ({ done, total }) => {
            main.textContent = tr('sheet.progress.images', { done, total });
          },
        });
        if (seq !== state.seq) return;
        // renderPdfToImages names each file after its page number in the
        // document it was handed. On the built-PDF path that is already the
        // display position; on the fallback it is the SOURCE page number, so
        // extracting pages 5 and 9 would hand the user "…-hal-5" and
        // "…-hal-9". Renumber so both paths produce identical filenames —
        // a fallback the user can SEE they were given is a fallback that
        // needs explaining.
        if (fallback) {
          files.forEach((f, i) => { f.name = f.name.replace(/-\d+(\.[a-z]+)$/, `-${i + 1}$1`); });
        }
        if (files.length === 1) {
          const mime = state.imgfmt === 'png' ? 'image/png' : 'image/jpeg';
          deps.download(new Blob([files[0].bytes], { type: mime }), files[0].name, { whole: !state.picked });
        } else {
          main.textContent = tr('sheet.progress.zip');
          await new Promise((r) => setTimeout(r, 30)); // let the label paint before the sync zip
          const zip = zipFiles(files);
          deps.download(new Blob([zip], { type: 'application/zip' }), `${baseName}-gambar.zip`, { whole: !state.picked });
          doneNote = tr('sheet.toast.zipDone', { count: n });
        }
      }
      // The leave-site guard's "downloaded" mark. Only a whole-document export
      // counts: a picked subset leaves the other pages' edits unsaved.
      if (!state.picked) deps.onWholeDocExported?.();
      // A font fell back to Helvetica during the base build — the kept file's
      // text does not look like the preview. Tell the user AFTER the download
      // (the file is already right-or-wrong; the message is a heads-up, not a
      // gate) and count it on the rail as a forewarning, blocked:false — the
      // export succeeded, same shape as the encrypted-import notice. Applies
      // to the compressed and image paths too: both derive from state.base's
      // bytes, so the substitution rides along.
      // Ratified by Fauzan 2026-08-14 (PM STATE.md "RATIFIED 2026-08-14").
      if (state.base?.fontFallback) {
        doneNote = tr('toast.fontSubstituteResult');
        tel('failure', { stage: 'export', reason: 'font-fallback', class: 'none', blocked: false });
      }
      // WHERE THE FILE WENT (founder-approved 2026-11-03): an <a download> saves
      // silently on most phones, and a first-time user does not know to look in
      // Download, or on iOS in the Files app. Every successful download says so,
      // PDF, image and ZIP alike; a failure never reaches here (catch below).
      // ONE toast, because the toast is a single slot (toast-layer.js): a second
      // show() replaces the first. So the location is APPENDED to a success note
      // that fires on the same download. The font heads-up wins over the ZIP
      // note, as it always did: it was shown second and replaced it.
      const savedTo = isIOS(globalThis.navigator || {}) ? tr('sheet.toast.savedToIos') : tr('sheet.toast.savedTo');
      deps.toast(doneNote ? `${doneNote}. ${savedTo}` : savedTo);
      // Richer than the old event: the CHOICES are the product signal now.
      track('download', {
        tool: 'editor-v2',
        format: exportFormat(),
        size: state.size,
        pages: state.picked ? 'some' : 'all',
      });
      // surgery_used/fallback are DELIBERATE CONSTANTS, not placeholders: the
      // ladder (core/page-surgery.js) shipped long ago and its real per-edit
      // signal flows through the `surgery`/`insert` events instead. Deleting
      // these two fields is HELD by seat ruling (commit 7c2a064, refused
      // 2026-08-09): removing a prop from the shared SCHEMA blanks the whole
      // event for cached PWA clients — a silent data hole traded for a
      // cosmetic one. Until that trade changes, they ship as false/'none'.
      tel('export', {
        surgery_used: false,
        fallback: 'none',
        duration: durationBucket(performance.now() - t0),
        // The CHOICES — same values the GA4 event above carries, now first-party
        // too: what they came to DO (compress? to image? extract pages?) instead
        // of just "a download happened". format normalises img→png/jpg like GA4.
        format: exportFormat(),
        size: state.size,
        pages_scope: state.picked ? 'some' : 'all',
      });
      markClose('export'); // read by the `close` listener above
      modal.close();
    } catch (err) {
      console.error(err);
      // WHY this branches: a protected PDF can NEVER be written back — pdf-lib
      // has no decryption — so "Coba sekali lagi ya" tells the user to retry
      // the one thing that cannot possibly work, after they may have edited a
      // 444-page document. The generic message stays for genuinely transient
      // failures, where retrying IS the right advice.
      //
      // The check is the SOURCE's own recorded fact (core/import.js read it
      // from the document at import), never the thrown error's message — an
      // error string can quote document content, and the rail is content-blind.
      const encrypted = (deps.getDoc()?.sources || []).some((s) => s.encrypted);
      // COPY IS PLACEHOLDER — client-facing words are Fauzan's, per the seat.
      const reason = encrypted ? 'encrypted' : failureReason(err);
      deps.toast(failMessage(reason));
      // The rail's failure event (spec: schema `failure`). Content-blind: the
      // stage and a bucketed reason, never the error text or the file name.
      //
      // ⚠️ `reason` USED TO BE THE LITERAL 'unknown' HERE. On 2026-07-28 one
      // user hit 41 consecutive export failures in 82 minutes and every single
      // one recorded 'unknown' — not because the classifier failed to name the
      // error, but because it was never asked. 41 samples of a constant.
      //
      // The document's OWN recorded fact still wins over anything derived from
      // the throw: core/import.js read `encrypted` off the document at import,
      // which is more reliable than matching a library's wording.
      // class:'none' — no character was refused here; the axis is the commit
      // path's. blocked:true — reaching this catch means no file was produced,
      // which is the definition of stopped. (Both props added 2026-08-09; see
      // the failure event in core/telemetry-schema.js.)
      tel('failure', { stage: 'export', reason, class: 'none', blocked: true });
      // WHAT threw (core/telemetry-schema.js failure_cause): `export/unknown`
      // was 38 events across 3 sessions in the fortnight before 2026-09-06,
      // and the stage alone could not say whether that was memory, a font, or
      // our own code. Same content-blind door as failureReason.
      tel('failure_cause', { stage: 'export', ...failureCause(err) });
    } finally {
      state.exporting = false;
      render();
    }
  }

  return {
    // preset: optional starting configuration from the intent hook (?buat=) —
    // e.g. { size: 'kompres' } for Kompres PDF, { format: 'img' } for PDF→Gambar.
    open(preset = {}) {
      if (modal.open) return; // double Ctrl+S / double-tap: showModal throws on open dialogs
      state.format = ['img', 'word'].includes(preset.format) ? preset.format : 'pdf';
      state.imgfmt = 'jpg';
      state.size = preset.size === 'kompres' && state.format === 'pdf' ? 'kompres' : 'asli';
      // A target cap arrives from /kompres-pdf-500kb and friends. Only honour one
      // we actually offer — never trust a number straight off a URL/attribute.
      state.target = state.size === 'kompres' && TARGETS.some((t) => t.v === preset.target)
        ? preset.target
        : null;
      state.picked = null;
      state.compressed = null;
      state.compressing = false; // belt-and-braces vs any historic flag leak
      state.exporting = false;
      // EXPORT INTENT — the step between "edited something" and "got a file".
      // Emitted AFTER the double-open guard above (a second Ctrl+S is not a
      // second intent) and BEFORE showModal(), so it cannot be lost to
      // anything buildBase() does. `export`/`failure` both fire later and both
      // describe an attempt that reached the builder; this one is the only
      // record that the sheet was ever looked at. Its absence is what made
      // abandonment and never-tried indistinguishable on the rail.
      tel('export_intent', {
        pages: pagesBucket(deps.getDoc().pages.length),
        device: deps.deviceClass(),
      });
      openedAt = performance.now();
      closeHow = null;
      closeSnap = null;
      modal.showModal();
      buildBase(); // truth on the button + pre-warmed bytes for the 90% path
      // buildBase's tail re-runs buildCompressed when size is already 'kompres'.
    },
  };
}
