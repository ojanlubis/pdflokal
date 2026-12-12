/*
 * PDFLokal — core/import.js  (I/O ADAPTER at the browser edge)
 * ============================================================================
 * Turns PDF bytes into a core Doc using the vendored PDF.js (window.pdfjsLib).
 * This is an adapter — it's the ONE place PDF.js touches the model on the way
 * in. The pure core (model.js/operations.js) never imports a vendor lib.
 *
 * `importPdf` reads only METADATA (page count, size, rotation) so opening a
 * 50-page file stays instant. Rasterization is per-page and LAZY via
 * `rasterizePage` — the render layer (Phase 1/2) calls it for pages near the
 * viewport. The raster is what becomes a purge-proof <img> on screen.
 */

import { createSource, createPage, getSource } from './model.js';
import { addSource, addPages } from './operations.js';
import { ensurePdfJs } from './vendor.js';
import { editSignature } from './page-surgery.js';
import { totalPageRotation } from './page-rotation.js';
import { rasterKey } from './raster-key.js';
import { pageHasVisibleText } from './text-visibility.js';
import { failureReason } from './failure-reason.js';
import { sniffImageFormat } from './image-format.js';
import { stripJpegMetadata } from './jpeg-metadata.js';
import { openPdfAskingPassword, pdfOpenArgs, setSourcePassword, sourceOpenArgs } from './pdf-password.js';

// bytes → append a Source + its Pages (metadata only) to `doc`. Returns the pages.
// SINGLE SOURCE OF TRUTH for "this PDF is password/permissions protected".
//
// WHY it matters: PDF.js implements the standard security handler and decrypts
// for viewing, so a protected document opens and renders perfectly. pdf-lib
// implements NO decryption — `PDFDocument.load` simply throws on it. So the
// user reads and edits happily and only discovers the problem at Unduh, after
// the work is done (founder field report: a 444-page government table).
//
// ⚠️ THE TEST IS THE VALUE, NOT THE KEY. `info.EncryptFilterName` is PRESENT on
// every document PDF.js parses — it is `null` on an ordinary file and the
// handler's name ('Standard') on a protected one. `'EncryptFilterName' in info`
// would flag every PDF ever opened. Verified against both a plain fixture and
// the real encrypted file before this shipped.
//
// ⚠️ `ignoreEncryption: true` IS NOT A FIX and must never be added to make this
// "work". It only silences pdf-lib's throw; it does not decrypt. Measured on
// the real file: the export then succeeds, the output re-loads cleanly and
// reports 444 pages with encrypted=false — and every content stream is still
// AES ciphertext ("Unknown compression method in flate stream"). It renders
// NOTHING. That trades a loud honest failure for a silently corrupt file the
// user discovers days later somewhere else.
//
// Never throws: a metadata read that fails means "we don't know", and not
// knowing must not block an import that would otherwise work.
async function detectEncrypted(pdf) {
  try {
    const { info } = await pdf.getMetadata();
    return !!info?.EncryptFilterName;
  } catch {
    return false;
  }
}

// CAN pdf-lib REBUILD THIS FILE? The error it throws, or null.
//
// WHY: PDF.js reads a file through its xref table and never looks at objects
// the table does not reach; pdf-lib reads it top to bottom and throws on the
// first malformed object, referenced or not. So a file with one damaged
// orphan object (an old revision, a truncated stray write) opens and renders
// perfectly here and then cannot be re-parsed to rebuild it. Reproduced
// 2026-10-02 with tests/fixtures/nasty/orphan-rusak.pdf (PDF.js: 2 pages, pdf-lib:
// "Failed to parse invalid PDF object"). Rail: 5 sessions on 2026-08-20,
// 09-18 and 10-01 hit `export/corrupt` (hint `parse`), every one of them a merge.
// A merge ALWAYS rebuilds (core/export.js passThroughSource only hands back a
// single, untouched source), so for a merge this is the moment to find out,
// not Unduh after the work is done.
//
// Returns the ORIGINAL error so the caller classifies it with failureReason /
// failureCause exactly as the export path would: one vocabulary, nothing new
// on the rail, and the message stays on the device. LOAD only, on purpose:
// the rail's `hint: parse` is a load-time failure; copyPages/save failures are
// a different class with their own witness (v2/bake-failure.js).
//
// An ENCRYPTED file also fails pdf-lib's load, but that is the protected-PDF
// path (flagged on the Source, warned at import, honest at export), not a
// parse failure. It answers null here so it is never declined as "corrupt".
//
// Never throws. PDFLib is injected (this file has no vendor imports).
export async function pdfLibLoadError(PDFLib, bytes) {
  try {
    await PDFLib.PDFDocument.load(bytes);
    return null;
  } catch (err) {
    return failureReason(err) === 'encrypted' ? null : err;
  }
}

// SINGLE SOURCE OF TRUTH for "this PDF carries a digital signature or an
// e-meterai". Peruri's e-meterai and every PAdES signature are the same
// structure: a signature dictionary whose /Contents holds a PKCS#7 blob and
// whose /ByteRange names the file bytes that blob digests.
//
// WHY IT MATTERS: core/export.js rebuilds the document with pdf-lib
// (`newDoc.save(...)`) and there is NO incremental-update path anywhere in
// this stack. A rebuild moves every byte, so the digest no longer matches
// anything — while the visible meterai/signature graphic survives untouched
// as ordinary page content. The user ends up holding a document that LOOKS
// stamped and FAILS verification, and nothing on screen ever said so. That is
// the same trade `ignoreEncryption` offers above and we refuse it the same
// way: say it out loud (js/v2/download-sheet.js) and, where we can, don't
// rewrite the file at all (core/export.js passThroughSource).
//
// ⚠️ WHY A RAW BYTE SCAN IS LEGITIMATE HERE, AND MUST NOT BE "FIXED" INTO A
// PARSER. The bank's [[strings-cannot-read-a-pdf]] rule is real and still
// holds for every OTHER dictionary key: object streams and FlateDecode put
// /Font, /Rotate, /Type inside compressed streams, so a byte grep for them is
// a silent false negative. /ByteRange is the one documented exception. ISO
// 32000 requires every value in a signature dictionary to be a DIRECT object
// when a byte-range digest is present — the digest covers the file from byte 0
// to the start of the /Contents string and from its end to EOF, so the
// dictionary must sit uncompressed at a known file offset or the range means
// nothing. A signature dictionary therefore CANNOT live inside a compressed
// object stream, and its /ByteRange array is always literal bytes. That is the
// whole justification for the cheap approach: not "a parser would be nicer",
// but "the format guarantees the bytes are here in the clear".
//
// Never throws: a scan that fails means "we don't know", and not knowing must
// not block an import that would otherwise work. Same discipline as
// detectEncrypted.
const BYTE_RANGE = [0x2f, 0x42, 0x79, 0x74, 0x65, 0x52, 0x61, 0x6e, 0x67, 0x65]; // "/ByteRange"
// PDF white-space (ISO 32000 table 1): NUL, TAB, LF, FF, CR, SP.
const isPdfSpace = (b) => b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0x00 || b === 0x0c;

export function detectSigned(bytes) {
  try {
    if (!bytes || !(bytes.length > BYTE_RANGE.length)) return false;
    for (let i = 0; i <= bytes.length - BYTE_RANGE.length; i += 1) {
      if (bytes[i] !== BYTE_RANGE[0]) continue; // fast reject on '/' (35ms over 50MB, measured)
      let hit = true;
      for (let k = 1; k < BYTE_RANGE.length; k += 1) {
        if (bytes[i + k] !== BYTE_RANGE[k]) { hit = false; break; }
      }
      if (!hit) continue;
      // TIGHTENING, and it is the part carrying the information. The marker
      // alone would also match a name that merely starts with it
      // (`/ByteRangeFoo`) or the literal text inside a page that talks about
      // signatures. What identifies a signature dictionary is the ARRAY that
      // must follow: `/ByteRange [ 0 840 960 1200 ]`. So: whitespace*, '[',
      // whitespace*, then a digit — anything else is not a byte range.
      let j = i + BYTE_RANGE.length;
      while (j < bytes.length && isPdfSpace(bytes[j])) j += 1;
      if (bytes[j] !== 0x5b) continue; // '['
      j += 1;
      while (j < bytes.length && isPdfSpace(bytes[j])) j += 1;
      if (bytes[j] >= 0x30 && bytes[j] <= 0x39) return true;
    }
    return false;
  } catch {
    return false;
  }
}

// `askPassword` (optional): a file that needs a user password asks for it
// through this, until it opens or the person gives up (core/pdf-password.js).
// Without it, such a file throws PasswordException as it always did.
export async function importPdf(doc, { name, bytes, askPassword = null }) {
  // WHY the ensure: pdf.js is no longer a <script> tag in index.html — it is
  // fetched on demand (core/vendor.js). This is the first moment it's genuinely
  // needed, and it's already async, so the load costs the user nothing extra.
  const pdfjsLib = await ensurePdfJs();
  // Defensive .slice() inside pdfOpenArgs: PDF.js may detach the ArrayBuffer it's handed.
  const { pdf, password } = await openPdfAskingPassword(pdfjsLib, bytes, { askPassword });
  // WHY the Source joins the doc only AFTER every page loaded, and destroy() is
  // in a finally: a broken page tree (getDocument fine, getPage(k) throws) used
  // to leak the PDF.js document and leave a page-less Source behind, so the next
  // single-file open looked like a MERGE and could be refused as one.
  let source;
  const pages = [];
  try {
    source = createSource({
      name,
      bytes,
      numPages: pdf.numPages,
      encrypted: await detectEncrypted(pdf),
      // The RAW bytes, not the PDF.js document: the signature dictionary is a
      // file-layout fact, and PDF.js exposes no handle on it. See detectSigned.
      signed: detectSigned(bytes),
    });
    // The typed password rides on the Source, non-enumerable and in memory
    // only, so every later re-open of these bytes can read them too.
    setSourcePassword(source, password);
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const pdfPage = await pdf.getPage(n);
      const vp = pdfPage.getViewport({ scale: 1 }); // honors the PDF's intrinsic /Rotate
      const page = createPage({
        source,
        sourcePageNum: n - 1,
        width: vp.width,
        height: vp.height,
        rotation: 0,
      });
      // WHY: scanned/landscape PDFs carry an intrinsic /Rotate. PDF.js's explicit
      // `rotation:` param OVERRIDES it (not additive), so rasterize must pass
      // intrinsic + user rotation or pre-rotated documents render sideways.
      page.baseRotation = pdfPage.rotate || 0;
      pages.push(page);
    }
  } finally {
    await pdf.destroy().catch(() => { /* already gone */ });
  }
  addSource(doc, source);
  addPages(doc, pages);
  return pages;
}

// Additive, standalone from importPdf's own document handle (already
// destroyed by the time telemetry fires): checks ONLY page 1's text content
// for telemetry's doc_open (spec-telemetry.md §3 — scan-vs-born-digital
// ratio). Full-document text extraction would cost real time on a 200-page
// file for a bucketed yes/no the first page already answers accurately in
// practice. Never throws — a probe failure just means "don't know", and the
// caller treats that as "no text layer" rather than blocking the import.
//
// ⚠️ VISIBLE text, not "any text object". A searchable scan carries a full
// invisible text layer (render mode 3), so the old `str.trim()` test reported
// TRUE on documents that are, to a reader, pure image — making the scan-vs-
// born-digital ratio this event exists to measure count them on the wrong side.
// core/text-visibility.js carries the why; tests/ocr-layer.spec.js the proof.
export async function probeTextLayer(bytes, password = null) {
  const pdfjsLib = await ensurePdfJs();
  const pdf = await pdfjsLib.getDocument(pdfOpenArgs(bytes, password)).promise;
  try {
    const page = await pdf.getPage(1);
    return await pageHasVisibleText(page, pdfjsLib);
  } finally {
    await pdf.destroy();
  }
}

// pdf-lib (the export adapter) can only embed PNG and JPEG. Anything else
// (WEBP/GIF/BMP/…) is transcoded to PNG HERE, at the browser edge, so the bytes
// stored on the Source are always export-safe and export never has to sniff for
// a format it can't handle. "Anything else" is decided from the BYTES
// (image-format.js), never the MIME type: File.type comes from the extension,
// so a WebP saved as foto.jpg claims image/jpeg and used to be stored as-is.

// EXIF Orientation (tag 0x0112) of a JPEG, or 1 when absent/unreadable.
// WHY THIS EXISTS (2026-09-06, measured with tests/image-orientation.spec.js):
// a phone camera stores the SENSOR's landscape pixels plus an Orientation tag
// saying how to turn them. createImageBitmap applies the tag, so `width` /
// `height` below — and therefore the page, and the preview — are the DISPLAYED
// shape. pdf-lib's embedJpg does not read EXIF: it embeds the raw sideways
// pixels, and core/export.js stretches them edge-to-edge into the portrait
// box. The preview was right and the file was wrong, which is the worst version
// of a bug because the user only finds out after they have it. Any tag other
// than 1 (rotations 5–8, and the flips/180° 2–4 that keep the same box) means
// the raw bytes and the displayed pixels disagree, so the image is re-encoded
// from the oriented bitmap below. A tiny reader on purpose: walk the JPEG
// markers to APP1, check the Exif header, read IFD0 for 0x0112 in the file's
// own byte order. Anything malformed reads as 1 — the raw bytes then embed as
// before, never a throw at import over a metadata block.
export function jpegExifOrientation(bytes) {
  try {
    if (!(bytes?.length > 4) || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
    let off = 2;
    while (off + 4 <= bytes.length && bytes[off] === 0xff) {
      const marker = bytes[off + 1];
      if (marker === 0xda || marker === 0xd9) break;           // SOS / EOI: no APP1 ahead
      const size = (bytes[off + 2] << 8) | bytes[off + 3];
      if (marker === 0xe1 && size >= 14) {                       // APP1
        const p = off + 4;
        const isExif = bytes[p] === 0x45 && bytes[p + 1] === 0x78 && bytes[p + 2] === 0x69
          && bytes[p + 3] === 0x66 && bytes[p + 4] === 0 && bytes[p + 5] === 0;
        if (isExif) {
          const t = p + 6;                                       // TIFF header
          const le = bytes[t] === 0x49 && bytes[t + 1] === 0x49; // 'II' little-endian, 'MM' big
          const u16 = (i) => (le ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
          const u32 = (i) => (le
            ? (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0
            : ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0);
          if (u16(t + 2) !== 0x2a) return 1;
          const ifd = t + u32(t + 4);
          const n = u16(ifd);
          for (let k = 0; k < n; k += 1) {
            const e = ifd + 2 + k * 12;
            if (e + 12 > bytes.length) return 1;
            if (u16(e) === 0x0112) {
              const v = u16(e + 8);
              return v >= 1 && v <= 8 ? v : 1;
            }
          }
          return 1;
        }
      }
      off += 2 + size;
    }
  } catch { /* malformed metadata: treat as upright */ }
  return 1;
}

// iOS Safari gives no 2D context at all past ~16.7 MP (the same ceiling
// js/render/sharpen.js budgets for); core does not import the render layer.
const TRANSCODE_MAX_PIXELS = 16_777_216;

// The bytes an image Source stores: the file itself when pdf-lib can embed it
// as-is, else a transcode. Two reasons land here: a format pdf-lib cannot
// embed (WEBP/GIF/BMP → PNG), or a JPEG whose EXIF Orientation disagrees with
// its raw pixels (see jpegExifOrientation) → re-encoded as JPEG from the
// ORIENTED bitmap, so a portrait phone photo stays portrait in the file and
// not only in the preview. JPEG, not PNG, for the second case: a 12-megapixel
// photo as PNG is tens of megabytes, and the source was lossy already.
// Re-encoding also drops the EXIF block (camera model, timestamps, GPS), which
// the file never needed to carry. An UPRIGHT JPEG is stored without a
// re-encode but not untouched: its metadata segments and any Motion Photo
// video after EOI are cut losslessly (core/jpeg-metadata.js), because export
// embeds these bytes verbatim into the user's PDF.
//
// CAPPED at TRANSCODE_MAX_PIXELS: an iPhone "HEIF Max" photo is 48.8 MP, so
// the full-size canvas got no context and the import was refused as
// unreadable (round-3 hunt, 2026-10-10). The stored image is downscaled; the
// PAGE keeps the photo's size (export draws full-bleed), so nothing moves.
async function storableImageBytes(bytes, bitmap, width, height) {
  const format = sniffImageFormat(bytes);
  const turned = format === 'jpg' && jpegExifOrientation(bytes) !== 1;
  if (format === 'jpg' && !turned) return stripJpegMetadata(bytes);
  if (format && !turned) return bytes;
  const k = Math.min(1, Math.sqrt(TRANSCODE_MAX_PIXELS / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * k));
  canvas.height = Math.max(1, Math.floor(height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('image transcode: no 2D canvas context');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blobOut = await new Promise((resolve) => (turned
    ? canvas.toBlob(resolve, 'image/jpeg', 0.92)
    : canvas.toBlob(resolve, 'image/png')));
  if (!blobOut) throw new Error('image transcode: the canvas could not be encoded');
  const out = new Uint8Array(await blobOut.arrayBuffer());
  canvas.width = 0; // release the backing store now, not at GC (iOS counts it)
  return out;
}

// bytes (a raw image file) → append a Source + ONE image page to `doc`.
// Sizing convention: the page's point size EQUALS the image's pixel dimensions,
// and export draws the image full-bleed edge-to-edge. This matches BOTH the old
// editor (utils.js convertImageToPdf: addPage([img.width, img.height]) + a
// filling drawImage) AND core/export.js addImagePage — so a JPG dropped into the
// new core produces the same PDF page the old editor did. Chosen over
// fit-in-A4 because it is what shipped and what export already expects; keeping
// the pair consistent is worth more than a paper-size default here.
export async function importImage(doc, { name, bytes, mimeType }) {
  // createImageBitmap decodes PNG/JPEG/WEBP/GIF(first frame) and gives us the
  // intrinsic pixel size — which becomes the page's point size (see above).
  const type = (mimeType || '').toLowerCase();
  const blob = new Blob([bytes.slice()], type ? { type } : undefined);
  const bitmap = await window.createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;

  let storeBytes;
  try {
    storeBytes = await storableImageBytes(bytes, bitmap, width, height);
  } finally {
    // In a finally: a transcode that throws must not strand a ~200 MB decode.
    if (typeof bitmap.close === 'function') bitmap.close();
  }

  const source = addSource(doc, createSource({ name, bytes: storeBytes, numPages: 1 }));
  const page = createPage({
    source,
    sourcePageNum: 0,
    width,
    height,
    rotation: 0,
    isFromImage: true,
  });
  addPages(doc, [page]);
  return [page];
}

// Rasterize ONE page to a PNG image at `scale`. Lazy: the render layer calls
// this on demand. Result is stashed on `page.raster` so the DOM can show an
// <img> that survives the mobile GPU-backing-store purge (unlike a live canvas).
//
// One-shot convenience (reloads the PDF.js doc each call). For streaming/windowed
// rendering use createPageRasterizer() below, which caches the doc per source.
export async function rasterizePage(doc, page, opts = {}) {
  const r = createPageRasterizer(doc);
  try { return await r.rasterize(page, opts); }
  finally { await r.destroy(); }
}

// A rasterizer that caches the PDF.js document per source, so windowed/streaming
// rendering (Phase 2) can rasterize many pages without reloading the whole PDF
// each time. This is the render-layer's tool for "3-nearest" loading on any
// document size within a bounded memory budget.
//
// `opts.editedPageProvider` (spec-live-surgery.md §4, increment 2): an
// optional async `(page) => ({ bytes } | null)`. When present AND a page
// carries committed edits (`editSignature(page)` non-empty), that page
// rasterizes from page 1 of the PROVIDER's bytes instead of `sourcePageNum`
// of the shared source doc — the edited single-page pdf.js document is
// cached per page.id, keyed by the edit-signature that produced it, so an
// unchanged edit set never re-asks the provider (which itself re-runs the
// surgery pipeline — not free). Injected rather than imported directly: this
// module stays ignorant of how bytes get built (pdf-lib/fontkit loading,
// pairing cover+text annotations into an edit) — that's js/v2/app.js's job,
// kept OUT of this headless-adjacent I/O adapter. `editSignature` itself is
// imported directly (pure core, zero vendor deps, not "v2 code") purely so
// this cache can know WHEN to ask again.
//
// `opts.renderToCanvas`: a test seam, see renderToCanvas below. Not for production.
export function createPageRasterizer(doc, opts = {}) {
  const docCache = new Map(); // sourceId -> PDF.js document promise
  // sourceId -> { promise: Promise<ImageBitmap>, users, closed } — see withImageBitmap
  const imgCache = new Map();
  const editedDocCache = new Map(); // page.id -> { signature, docPromise: Promise<PDF.js doc|null> }
  const renderSeq = new Map(); // page.id -> latest ISSUED rasterize seq (stale-guard, see rasterize)
  // page.id -> the in-flight rasterize's cancel ticket. WHY: renderSeq only
  // DISCARDS a superseded render once it has finished; a 6x sharpen render the
  // user already zoomed out of, or a page that scrolled far away, still ran to
  // the end and burnt the phone's CPU and memory. The ticket stops the pdf.js
  // RenderTask itself. renderSeq stays the only thing that decides who wins.
  const inFlight = new Map();
  // page.id -> the pdf.js page last drawn for it, so releasePage can call
  // cleanup(). pdf.js keeps every drawn page's operator list and fonts until
  // cleanup() (it only self-cleans for huge images or print renders), so a long
  // scroll used to keep every page ever seen resident until Buka Baru.
  const drawnPdfPage = new Map();

  // WHY a rejection is never cached: both caches hold PROMISES, and a promise
  // that rejected once (a transient decode failure, pdf.js failing to arrive on
  // a flaky link) stayed in the map for the whole session, so that page could
  // never render again until Buka Baru. A failure is forgotten; the next
  // rasterize tries again. A success is kept exactly as before.
  function remember(map, key, promise) {
    map.set(key, promise);
    promise.catch(() => { if (map.get(key) === promise) map.delete(key); });
    return promise;
  }

  // Drop (and destroy) any cached edited-page doc for `pageId`. Increment 2
  // wires this method but nothing yet CALLS it on commit/undo/redo (spec
  // build order §8.2 — that's increment 3's job); it exists now so the cache
  // is self-correcting the moment that wiring lands, and so a page whose
  // edit-signature has already changed (checked below) never serves a stale
  // doc even before that wiring exists.
  function invalidateEditedPage(pageId) {
    const cached = editedDocCache.get(pageId);
    if (!cached) return;
    editedDocCache.delete(pageId);
    cached.docPromise.then((pdfDoc) => pdfDoc && pdfDoc.destroy()).catch(() => { /* already gone */ });
  }

  // Resolve the edited-page pdf.js document for `page`, or null when there's
  // no provider, no committed edits, or the provider declined (any throw is
  // swallowed here too — belt and suspenders alongside the provider's own
  // guard — a broken provider must never break rasterization).
  function getEditedDoc(page) {
    if (!opts.editedPageProvider) return null;
    const signature = editSignature(page);
    if (!signature) {
      invalidateEditedPage(page.id); // edits were undone/removed — stop serving stale bytes
      return null;
    }
    const cached = editedDocCache.get(page.id);
    if (cached && cached.signature === signature) return cached.docPromise;
    if (cached) invalidateEditedPage(page.id); // signature moved on — rebuild
    const docPromise = (async () => {
      let result;
      try {
        result = await opts.editedPageProvider(page);
      } catch (err) {
        console.warn('[core/import] editedPageProvider threw, falling back to source render:', err);
        return null;
      }
      if (!result || !result.bytes) return null;
      const pdfjsLib = await ensurePdfJs();
      const bytes = result.bytes;
      return pdfjsLib.getDocument({ data: bytes.slice ? bytes.slice() : Uint8Array.from(bytes) }).promise;
    })();
    editedDocCache.set(page.id, { signature, docPromise });
    return docPromise;
  }

  function getPdf(sourceId) {
    if (!docCache.has(sourceId)) {
      const source = getSource(doc, sourceId);
      // Chained off ensurePdfJs() rather than reading window.pdfjsLib directly:
      // in practice importPdf() has already loaded it (you cannot rasterize a
      // page you never imported), but rasterizing is the hot path and must not
      // depend on that ordering holding forever. The cached promise makes the
      // already-loaded case free.
      remember(
        docCache,
        sourceId,
        ensurePdfJs().then((lib) => lib.getDocument(sourceOpenArgs(source)).promise),
      );
    }
    return docCache.get(sourceId);
  }

  // Decoded image bitmaps: the IMG_KEEP most recently used, ref-counted.
  //
  // WHY bounded: a 12 MP phone photo decodes to ~46 MB, and the cache used to
  // keep EVERY image source's bitmap until Buka Baru: scroll through 30
  // photos and ~1.4 GB stayed resident whatever the viewport released, which
  // kills a mid-range Android tab (round-3 hunt, 2026-10-10).
  // WHY ref-counted: closing a bitmap another render is still drawing from
  // throws InvalidStateError mid-draw. An evicted entry closes only when its
  // last user is done. Two kept: the page in view and its neighbour, so a
  // scroll back and forth does not re-decode.
  const IMG_KEEP = 2;
  function closeImg(entry) {
    if (entry.closed) return;
    entry.closed = true;
    entry.promise.then((b) => b?.close?.(), () => {});
  }
  function evictImg(key, entry) {
    imgCache.delete(key);
    entry.evicted = true;
    if (entry.users === 0) closeImg(entry);
  }
  async function withImageBitmap(sourceId, fn) {
    let entry = imgCache.get(sourceId);
    if (entry) {
      imgCache.delete(sourceId); // re-insert: Map order is the LRU order
      imgCache.set(sourceId, entry);
    } else {
      const source = getSource(doc, sourceId);
      entry = { promise: window.createImageBitmap(new Blob([source.bytes.slice()])), users: 0, evicted: false, closed: false };
      imgCache.set(sourceId, entry);
      // A rejected decode is never cached (same rule as remember() above).
      entry.promise.catch(() => { if (imgCache.get(sourceId) === entry) imgCache.delete(sourceId); });
      while (imgCache.size > IMG_KEEP) {
        const [oldKey, old] = imgCache.entries().next().value;
        evictImg(oldKey, old);
      }
    }
    entry.users += 1;
    try {
      return fn(await entry.promise);
    } finally {
      entry.users -= 1;
      if (entry.evicted && entry.users === 0) closeImg(entry);
    }
  }

  async function renderPdfToCanvas(page, scale, hooks = null) {
    const editedDoc = await getEditedDoc(page);
    const pdf = editedDoc || await getPdf(page.sourceId);
    const pdfPage = editedDoc ? await pdf.getPage(1) : await pdf.getPage(page.sourcePageNum + 1);
    // MERGE WIDTH NORMALISATION (core/operations.js normalizePageWidths): the
    // source document — and the edited-page bytes built from it — are still at
    // the page's NATIVE size, but page.width is what the view lays out and
    // stretches this raster into. Without this factor a page scaled up on merge
    // renders at native pixel count and is then stretched, i.e. blurred by
    // exactly the merge factor, and rasterizeThumb (which derives its scale
    // FROM page.width) would produce a thumb of the wrong size outright.
    // The image branch below already multiplies by page.width for the same
    // reason; this is the PDF branch catching up. Factor 1 on every unmerged
    // page, so the arithmetic is a no-op there.
    const norm = page.baseWidth > 0 ? page.width / page.baseWidth : 1;
    const px = scale * norm;
    // ONE rotation for both paths: intrinsic /Rotate + the user's rotation
    // (PDF.js `rotation:` is absolute, not additive over the intrinsic value).
    // WHY the edited doc gets the override too: it is cached by editSignature,
    // which deliberately ignores rotation, so after a rotate the cache still
    // holds bytes baked with the OLD /Rotate. Reading their own metadata showed
    // an edited page in its old orientation, stretched into the rotated slot,
    // while the export was right. Surgery works in unrotated page space, so the
    // baked content is the same at any rotation; only the view turns.
    const vp = pdfPage.getViewport({ scale: px, rotation: totalPageRotation(page) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    if (hooks?.cancelled) { canvas.width = 0; canvas.height = 0; throw cancelledError(); }
    const task = pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    if (hooks) { hooks.task = task; hooks.pdfPage = pdfPage; }
    try {
      await task.promise;
    } catch (err) {
      canvas.width = 0; canvas.height = 0; // a cancelled render's pixels go back now
      throw err;
    }
    return canvas;
  }
  function cancelledError() {
    const err = new Error('render cancelled');
    err.name = 'RenderingCancelledException';
    return err;
  }

  // Image sources have no PDF.js document — draw the decoded bitmap to a canvas
  // at `scale` (page point size × scale, matching the PDF path's raster px) and
  // bake in the page rotation. Image pages carry no intrinsic /Rotate, so only
  // page.rotation applies. Rotation is clockwise, matching PDF.js viewports.
  function renderImageToCanvas(page, scale) {
    return withImageBitmap(page.sourceId, (bitmap) => drawImagePage(page, scale, bitmap));
  }
  function drawImagePage(page, scale, bitmap) {
    const rotation = (page.rotation || 0) % 360;
    const drawW = page.width * scale;   // unrotated draw size in px
    const drawH = page.height * scale;
    const rotated = rotation % 180 !== 0; // 90/270 swap the canvas dimensions
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(rotated ? drawH : drawW);
    canvas.height = Math.ceil(rotated ? drawW : drawH);
    const ctx = canvas.getContext('2d');
    // Rotate about the canvas centre, then draw the image centred: the swapped
    // canvas dims mean the rotated image lands edge-to-edge for every quadrant.
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
    return canvas;
  }

  function renderPageToCanvas(page, scale, hooks) {
    return page.isFromImage ? renderImageToCanvas(page, scale) : renderPdfToCanvas(page, scale, hooks);
  }
  // INJECTABLE so the renderSeq stale-guard below can be proven headless and
  // deterministically: a test hands in a render whose resolution order it
  // controls, instead of hoping two real pdf.js renders happen to overlap
  // (tests/zoom-sharpen.spec.js measured they never do). Production never
  // passes it. `(page, scale) => canvas | Promise<canvas>`; the result only
  // needs width, height and toDataURL().
  const renderToCanvas = opts.renderToCanvas || renderPageToCanvas;

  // Only the data URL outlives a render, so the pixel buffer goes back now, not
  // at GC: iOS counts every live canvas against one budget, and a long scroll
  // could otherwise leave later pages as grey placeholders. Same release as
  // storableImageBytes. NOT applied to renderCanvas: its caller owns the pixels.
  function releaseCanvas(canvas) { canvas.width = 0; canvas.height = 0; }
  function encodeAndRelease(canvas) {
    const out = { width: canvas.width, height: canvas.height };
    try { out.dataUrl = canvas.toDataURL('image/png'); } finally { releaseCanvas(canvas); }
    return { dataUrl: out.dataUrl, width: out.width, height: out.height };
  }

  return {
    async rasterize(page, { scale = 2 } = {}) {
      // Stale-guard (founder doubling bug, 2026-07-20): renderToCanvas is async
      // (getEditedDoc + pdf.js render), so a rasterize issued EARLIER — e.g. a
      // viewport-stream "page entered view" render of the PLAIN page, started
      // before an edit committed — can resolve AFTER a later rebake's render of
      // the EDITED page. Last-ISSUED must win, not last-RESOLVED: otherwise the
      // stale plain raster overwrites page.raster and the edit visually reverts
      // (the intermittent "doubling"/loss the founder saw). Tag each call with a
      // per-page monotonic seq; if a newer rasterize for this page was issued
      // while we rendered, DISCARD this result and keep what the newer one set
      // (return the current raster so a caller's attach() shows it, not stale).
      const seq = (renderSeq.get(page.id) || 0) + 1;
      renderSeq.set(page.id, seq);
      // Provenance for undo/redo (core/history.js): which picture this is,
      // read when the render is ISSUED. History carries a live raster across a
      // restore only if this still equals the restored page's key.
      const key = rasterKey(page);
      // A newer rasterize for this page makes the older one a loser either way
      // (renderSeq), so stop its pdf.js work now instead of finishing it.
      inFlight.get(page.id)?.cancel();
      const ticket = {
        cancelled: false,
        task: null,
        pdfPage: null,
        cancel() { this.cancelled = true; try { this.task?.cancel(); } catch { /* already done */ } },
      };
      inFlight.set(page.id, ticket);
      let canvas;
      try {
        canvas = await renderToCanvas(page, scale, ticket);
      } catch (err) {
        // A cancelled render is a superseded one: same answer as the stale
        // branch below. Any other failure still reaches the caller.
        if (ticket.cancelled || renderSeq.get(page.id) !== seq) return page.raster;
        throw err;
      } finally {
        if (inFlight.get(page.id) === ticket) inFlight.delete(page.id);
      }
      if (ticket.pdfPage) drawnPdfPage.set(page.id, ticket.pdfPage);
      if (renderSeq.get(page.id) !== seq) { releaseCanvas(canvas); return page.raster; }
      const { dataUrl, width, height } = encodeAndRelease(canvas);
      page.raster = { dataUrl, width, height, scale, key };
      return page.raster;
    },
    // Small render for page-manager tiles. Does NOT touch page.raster (the main
    // view's streaming state) — callers cache the result themselves by page.id.
    async rasterizeThumb(page, { width = 150 } = {}) {
      const rotated = (page.rotation || 0) % 180 !== 0;
      const pageW = rotated ? page.height : page.width;
      return encodeAndRelease(await renderToCanvas(page, width / pageW));
    },
    // A raw canvas at an arbitrary scale, for a caller that needs PIXELS
    // rather than a raster to display — today that is only OCR (rung S2,
    // js/v2/ocr-runs.js), which needs far more pixel density than the screen
    // does because recognition accuracy tracks density, not size.
    //
    // Does NOT touch `page.raster`, and does NOT take the renderSeq
    // stale-guard: it installs nothing, so there is no state a late resolve
    // could corrupt — the guard exists to stop an older render overwriting a
    // newer one, and this render is never written anywhere. rasterizeThumb
    // above is the same shape for the same reason.
    //
    // ⚠️ Everything a caller must NOT re-derive is already applied here:
    // the intrinsic /Rotate plus the user's rotation, and the merge width
    // normalisation. That is precisely why OCR runs on this and not on its
    // own pdf.js render — /lab-ocr.html's own note records that its hand-
    // rolled render does NOT handle a page with /Rotate set.
    renderCanvas(page, { scale = 2 } = {}) {
      return renderToCanvas(page, scale);
    },
    invalidateEditedPage,
    // The parsed pdf.js document of a source, shared with the text index
    // (js/v2/text-runs.js getSharedPdf) so one file is parsed once, not twice.
    // Owned here: destroy() below closes it, so borrowers must not.
    getSourcePdf(sourceId) {
      return getPdf(sourceId);
    },
    // The page left the streaming window: stop any render still running for it
    // and let pdf.js drop what it cached for drawing it. Bumping renderSeq
    // means a render that had already finished drawing installs nothing on a
    // page the viewport just released. cleanup() is a no-op (returns false)
    // while another render of the same pdf.js page is still running.
    releasePage(page) {
      const ticket = inFlight.get(page.id);
      if (ticket) {
        renderSeq.set(page.id, (renderSeq.get(page.id) || 0) + 1);
        ticket.cancel();
      }
      const pdfPage = drawnPdfPage.get(page.id);
      if (pdfPage) {
        drawnPdfPage.delete(page.id);
        try { pdfPage.cleanup(); } catch { /* document already destroyed */ }
      }
    },
    async destroy() {
      for (const ticket of inFlight.values()) ticket.cancel();
      inFlight.clear();
      drawnPdfPage.clear();
      for (const p of docCache.values()) { try { (await p).destroy(); } catch { /* already gone */ } }
      docCache.clear();
      for (const [key, entry] of [...imgCache]) evictImg(key, entry); // in-use ones close when their render ends
      for (const { docPromise } of editedDocCache.values()) {
        try { const pdfDoc = await docPromise; if (pdfDoc) await pdfDoc.destroy(); } catch { /* already gone */ }
      }
      editedDocCache.clear();
    },
  };
}
