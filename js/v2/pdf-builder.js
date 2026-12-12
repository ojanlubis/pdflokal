/*
 * PDFLokal — v2/pdf-builder.js  (BROWSER EDGE FOR PDF OUTPUT)
 *
 * SINGLE SOURCE OF TRUTH for loading the export vendors and preserving the
 * font-fallback witness. UI routes decide how to name/download/report the
 * result; they must not each rebuild this adapter around core/export.js.
 */
import { buildPdfBytes } from '../core/export.js';
import { sourceOpenArgs } from '../core/pdf-password.js';
import { ensurePdfLib, ensurePdfJs } from '../core/vendor.js';
import { rasterizeTextAnno } from './text-raster.js';
import { userFontBytes } from './user-fonts.js';

// ---- locked pages as pictures (core/export.js addLockedPagePicture) -----------
// PDF.js decrypts a locked file to show it; pdf-lib cannot load it at all. So a
// locked page goes into the output as a picture PDF.js draws here, on the
// user's own device. Nothing leaves the browser.
//
// SIZE: 2x the page's points (144 dpi), the long edge capped at 2400 px so a
// poster-sized page cannot ask a phone for a giant canvas. JPEG at 0.85: a
// text page stays readable and a 20-page file stays a few MB, where PNG of the
// same page is several times larger.
const LOCKED_SCALE = 2;
const LOCKED_MAX_EDGE = 2400;
const LOCKED_QUALITY = 0.85;

function lockedPageRasterizer(doc, loadPdfJs) {
  const open = new Map(); // sourceId → Promise<PDFDocumentProxy>
  async function pdfFor(sourceId) {
    if (!open.has(sourceId)) {
      const source = (doc.sources || []).find((s) => s.id === sourceId);
      if (!source?.bytes?.length) throw new Error(`locked page: source ${sourceId} has no bytes`);
      open.set(sourceId, loadPdfJs().then((pdfjsLib) => (pdfjsLib || globalThis.pdfjsLib)
        // sourceOpenArgs slices (PDF.js may detach the buffer, and these are the
        // Source's own bytes) and carries a typed password (core/pdf-password.js).
        .getDocument(sourceOpenArgs(source)).promise));
    }
    return open.get(sourceId);
  }
  async function rasterize(sourceId, pageIndex) {
    const pdf = await pdfFor(sourceId);
    const page = await pdf.getPage(pageIndex + 1);
    // rotation 0: the picture is the UNROTATED visible box; core/export.js
    // writes the page's /Rotate itself (see addLockedPagePicture's PAGE BOX).
    const vp1 = page.getViewport({ scale: 1, rotation: 0 });
    const scale = Math.min(LOCKED_SCALE, LOCKED_MAX_EDGE / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale, rotation: 0 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    // JPEG has no transparency: a page with no background of its own would
    // come out black. Paper is white.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', LOCKED_QUALITY));
    canvas.width = 0; canvas.height = 0; // hand the pixels back now, not at GC
    page.cleanup();
    if (!blob) throw new Error('locked page: canvas.toBlob returned null');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: vp1.width, height: vp1.height };
  }
  async function close() {
    for (const p of open.values()) {
      try { await (await p).destroy(); } catch { /* closing must never fail the export */ }
    }
  }
  return { rasterize, close };
}

export async function buildPdfArtifact(doc, deps = {}) {
  const loadPdfLib = deps.loadPdfLib || ensurePdfLib;
  const buildPdf = deps.buildPdf || buildPdfBytes;
  const { PDFLib, fontkit } = await loadPdfLib();
  let fontFallback = false;
  let covered = 0; // Tip-Ex rectangles painted into the file (core/export.js onCoverDrawn)
  let lockedPages = 0; // locked pages written as pictures (sheet.lockedNote)
  const locked = lockedPageRasterizer(doc, deps.loadPdfJs || ensurePdfJs);
  try {
    const bytes = await buildPdf(doc, {
      PDFLib,
      fontkit,
      onFontFallback: () => { fontFallback = true; },
      onCoverDrawn: () => { covered += 1; },
      // The glyph fallback (core/export.js drawTextAsImage): a character the
      // PDF font cannot paint is embedded as an image painted by the browser,
      // instead of aborting the whole export. Injected HERE, the one browser
      // edge every UI route goes through, so no route can forget it.
      rasterizeText: rasterizeTextAnno,
      // A font the user brought lives in this browser only (js/v2/user-fonts.js).
      userFontBytes,
      rasterizeLockedPage: async (sourceId, pageIndex) => {
        lockedPages += 1;
        return locked.rasterize(sourceId, pageIndex);
      },
    });
    return { bytes, fontFallback, covered, lockedPages };
  } finally {
    await locked.close();
  }
}
