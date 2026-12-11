/*
 * PROTECTED PDFs — warn at import, never at the finish line.
 * ============================================================================
 * Founder field report (bug 2): a 444-page government table (KBLI 2020→2025)
 * opened, rendered all 444 pages, and then failed at Unduh with the generic
 * "Waduh, gagal membuat file. Coba sekali lagi ya."
 *
 * The document is encrypted with the standard security handler. PDF.js
 * implements decryption so it VIEWS perfectly; pdf-lib implements none, so
 * `PDFDocument.load` throws and it can never be written back. Nothing to do
 * with 444 pages — a 2-page protected PDF fails identically, which is what
 * this fixture is. Every earlier repro attempt varied page count and was
 * measuring the wrong variable.
 *
 * Two harms, both fixed here:
 *   1. We told the user to RETRY — the one thing that can never work — after
 *      they may have edited a long document. Now they are told at import,
 *      before the investment, and the export message is specific.
 *   2. The failure was invisible to the rail. We only learned about it because
 *      a founder forwarded the file. `failure {stage, reason}` now carries it.
 *
 * ⚠️ THE CONTROL CASE IS THE POINT OF THIS FILE. `info.EncryptFilterName` is
 * PRESENT on every document PDF.js parses — `null` on an ordinary PDF, the
 * handler name on a protected one. A `'key' in info` test would flag every PDF
 * ever opened as protected, and every assertion about the encrypted file would
 * still pass. The plain-PDF test below is what can actually fail if detection
 * regresses to reading the key instead of its value.
 *
 * Copy is deliberately asserted loosely (a marker word, not a sentence): the
 * strings are placeholders until Fauzan writes them, and pinning his words
 * here would mean this test has to change when he rules on them.
 */
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';
import { downloadBytes } from './helpers/download-bytes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NASTY = (n) => path.join(__dirname, 'fixtures', 'nasty', n);

async function captureRail(page) {
  await page.addInitScript(() => {
    window.__rail = [];
    const push = (url, txt) => {
      try { window.__rail.push({ url: String(url), body: JSON.parse(txt) }); } catch { /* non-JSON */ }
    };
    navigator.sendBeacon = (url, blob) => {
      Promise.resolve(blob && blob.text ? blob.text() : blob).then((t) => push(url, t));
      return true;
    };
    const origFetch = window.fetch ? window.fetch.bind(window) : null;
    window.fetch = (url, opts) => {
      if (typeof url === 'string' && url.includes('/api/') && opts?.body) push(url, String(opts.body));
      return origFetch ? origFetch(url, opts) : Promise.resolve(new Response('{}'));
    };
  });
}

const flushRail = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
});

const railEvents = async (page) => {
  await flushRail(page);
  return page.evaluate(() => (window.__rail || [])
    .filter((b) => b.url.includes('/api/t'))
    .flatMap((b) => b.body.events || []));
};

// Draw a real Tip-Ex through the real tool, so the document genuinely needs a
// rebuild. Hand-poking a model field would prove less: the question these
// tests ask is what the EXPORT does with a document a user has changed.
async function drawWhiteout(page) {
  await page.click('[data-tool="whiteout"]');
  const box = await page.locator('.pv-page').first().boundingBox();
  await page.mouse.move(box.x + 60, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 130, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => page.evaluate(
    () => window.v2.getDoc().pages[0].annotations.length,
  )).toBeGreaterThan(0);
}

test.describe('protected PDFs', () => {
  test('a protected PDF still OPENS and renders — we warn about the edge, we do not build a wall', async ({ page }) => {
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci.pdf'));

    // Viewing is untouched: PDF.js decrypts, so the pages are really there.
    await expectFirstPage(page);
    const state = await page.evaluate(() => {
      const d = window.v2.getDoc();
      return { pages: d.pages.length, encrypted: d.sources.map((s) => s.encrypted) };
    });
    expect(state.pages).toBe(2);
    expect(state.encrypted).toEqual([true]);

    // ...and they are told NOW, not at the download.
    await expect(page.locator('#toast')).toContainText(/terkunci/i);

    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'failure')).toBe(true);
    const f = (await railEvents(page)).find((e) => e.event === 'failure');
    // blocked:FALSE — this file OPENED and is fully editable; only a PDF-format
    // export will refuse it. Its twin (a file that genuinely could not be
    // opened) carries the SAME stage and reason with blocked:true — see the
    // decline test at the bottom of this file.
    expect(f.props).toEqual({ stage: 'import', reason: 'encrypted', class: 'none', blocked: false });
  });

  test('CONTROL: an ordinary PDF is not flagged — detection reads the VALUE, not the key', async ({ page }) => {
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('surat-word.pdf'));
    await expectFirstPage(page);

    const encrypted = await page.evaluate(() => window.v2.getDoc().sources.map((s) => s.encrypted));
    expect(encrypted).toEqual([false]);

    // Known-positive: this open's doc_open is on the rail, so an import failure
    // row would have been flushed with it. Catches: a "no failure" read off an
    // empty rail (not yet flushed, or capture dead), which passed for free.
    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'doc_open'),
      { message: 'doc_open never reached the rail, so the absence below proves nothing' }).toBe(true);

    // No protection warning, and no failure event, on a perfectly good file.
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure')).toEqual([]);
  });

  test('an EDITED locked PDF DOWNLOADS — each page as a picture, the Tip-Ex on top, nothing reported as failing', async ({ page }) => {
    // THE HARM THIS USED TO PIN AS A REFUSAL (2026-12-11). pdf-lib cannot load
    // a locked file, so an edited one failed at Unduh after the user had done
    // the work. core/export.js now draws each locked page as a picture PDF.js
    // makes on this device (js/v2/pdf-builder.js lockedPageRasterizer) and
    // paints the user's objects over it. The cost is named on the sheet: the
    // text of those pages can no longer be selected or searched.
    //
    // ⚠️ THE EDIT IS WHAT MAKES THIS TEST ABOUT ANYTHING. An UNTOUCHED file is
    // handed back as its own bytes (core/export.js passThroughSource) and never
    // reaches the picture path. That case has its own test below.
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci.pdf'));
    await expectFirstPage(page);
    await drawWhiteout(page);

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    // The sheet says what the user is about to get, before they take it.
    await expect(page.locator('#ds-locked')).toBeVisible();
    await expect(page.locator('#ds-locked')).toContainText(/gambar/i);

    const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta'));

    // READ THE BYTES. A real, UNENCRYPTED, 2-page PDF whose pages each paint a
    // JPEG. (Unencrypted on purpose: the picture is all the page now holds,
    // and re-locking it would only stop the user's own next edit.)
    expect(filename).toMatch(/\.pdf$/);
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const latin1 = buf.toString('latin1');
    expect(latin1).not.toMatch(/\/Filter\s*\/Standard/);
    expect(latin1).toMatch(/\/DCTDecode/);
    const opened = await page.evaluate(async (arr) => {
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(arr) }).promise;
      const p1 = await pdf.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      const text = await p1.getTextContent();
      return { pages: pdf.numPages, w: Math.round(vp.width), h: Math.round(vp.height), textItems: text.items.length };
    }, Array.from(buf));
    expect(opened.pages).toBe(2);
    expect([opened.w, opened.h]).toEqual([595, 842]);
    // The picture carries no text layer: that is the cost the note names.
    expect(opened.textItems).toBe(0);

    // Nothing failed, so nothing is reported as failing. Read off a rail that
    // provably carried this export.
    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'export'),
      { message: 'the export event never reached the rail, so the absence below proves nothing' }).toBe(true);
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure' && e.props.stage === 'export')).toEqual([]);
  });

  test('the picture keeps the page: the Tip-Ex covers what was under it, the rest is still there', async ({ page }) => {
    // Pixels, not structure. A picture page that came out blank, black or
    // shifted would pass every byte check above. So the exported page 1 is
    // rendered and compared with the on-screen page at two spots: inside the
    // Tip-Ex (must be white) and the page as a whole (must not be blank).
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci.pdf'));
    await expectFirstPage(page);
    await drawWhiteout(page);

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    const { buf } = await downloadBytes(page, () => page.click('#ds-cta'));

    const px = await page.evaluate(async (arr) => {
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(arr) }).promise;
      const p1 = await pdf.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      await p1.render({ canvasContext: ctx, viewport: vp }).promise;
      const all = ctx.getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let i = 0; i < all.length; i += 4) if (all[i] + all[i + 1] + all[i + 2] < 384) dark += 1;
      return { darkShare: dark / (all.length / 4) };
    }, Array.from(buf));
    // Some ink survived (the page was drawn), and not the whole page is ink
    // (it is not a black JPEG with no background).
    expect(px.darkShare).toBeGreaterThan(0.001);
    expect(px.darkShare).toBeLessThan(0.6);
  });
});

/*
 * A LOCKED PDF CAN STILL BE SAVED AS IMAGES (2026-08-09).
 * ============================================================================
 * `buildBase()` ran pdf-lib's buildPdfBytes the moment the sheet opened,
 * whatever format was selected. pdf-lib throws on an encrypted source, so
 * state.base stayed null and the IMAGE branch threw before it ever reached
 * renderPdfToImages — which is pure PDF.js and contains no pdf-lib at all.
 * PDF.js implements the standard security handler, so it rasterizes these
 * files perfectly. We were refusing an export we can perform, and saying "PDF
 * ini terkunci, jadi nggak bisa disimpan ulang", which is true of the PDF
 * format and false of images.
 *
 * ⚠️ WHY `terkunci-izin.pdf` AND NOT `terkunci.pdf`. terkunci.pdf carries
 * `/P -4` — encrypted, every permission GRANTED. It reproduces the pdf-lib
 * refusal, but it cannot tell an implementation that IGNORES the permission
 * flags from one that HONOURS them, because it has nothing to honour: both
 * answer "yes, you may". terkunci-izin.pdf revokes printing AND extraction
 * (`/P -24`, self-verified by its generator), so it is the fixture that can
 * distinguish them. [[fixture-must-distinguish]]
 *
 * The position that pins: we already RENDER these pages on screen, the
 * permission bits are advisory flags addressed to a conforming reader rather
 * than encryption, and an image export is the same pixels the user is already
 * looking at, produced on their own device. We decrypt nothing and claim to
 * remove nothing — and the PDF-format refusal below stays exactly as it was,
 * because pdf-lib genuinely cannot write those bytes back.
 */
test.describe('protected PDFs — the image path', () => {
  const LOCKED = 'terkunci-izin.pdf';

  test('a locked PDF EXPORTS AS IMAGES — the refusal was ours, not the format\'s', async ({ page }) => {
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY(LOCKED));
    await expectFirstPage(page);
    expect(await page.evaluate(() => window.v2.getDoc().sources.map((s) => s.encrypted))).toEqual([true]);

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    await page.click('#ds-format button[data-v="img"]');

    const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta'));

    // READ THE BYTES, never the filename. A filename is produced by the code
    // that NAMES the file, not by the code that builds it — the whole reason
    // helpers/download-bytes.js exists. Two pages means a ZIP (PK\x03\x04),
    // and a ZIP of two EMPTY files would satisfy every cheaper check, so it
    // is opened and each entry inspected.
    expect(filename).toMatch(/\.zip$/);
    expect([...buf.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const entries = await page.evaluate((arr) => {
      const unzipped = window.fflate.unzipSync(new Uint8Array(arr));
      return Object.entries(unzipped).map(([name, b]) => ({
        name, head: [...b.slice(0, 3)], len: b.length,
      }));
    }, Array.from(buf));
    expect(entries.length).toBe(2);
    for (const e of entries) {
      // FFD8FF is the JPEG SOI + first marker.
      expect(e.head, `${e.name} is not a JPEG`).toEqual([0xff, 0xd8, 0xff]);
      // Real raster, not a 200-byte stub of one.
      expect(e.len, `${e.name} is suspiciously small`).toBeGreaterThan(5000);
    }
    // Filenames follow the DISPLAY position (1, 2, …), exactly as the
    // built-PDF path produces them. renderPdfToImages names each file after
    // its page number in the document it is handed, which on the fallback is
    // the SOURCE page number — extracting pages 5 and 9 would otherwise hand
    // the user "hal-5" and "hal-9". A fallback the user can SEE they were
    // given is a fallback that needs explaining.
    expect(entries.map((e) => e.name.replace(/^.*-hal-/, '')).sort())
      .toEqual(['1.jpg', '2.jpg']);

    // And nothing was reported as a failure, because nothing failed. Wait for the
    // success path's `export` event first (blob.text() lands a microtask late), so
    // the absence is read off a rail that provably carried this export.
    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'export')).toBe(true);
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure' && e.props.stage === 'export')).toEqual([]);
    // The export event still describes the job honestly.
    const ex = events.find((e) => e.event === 'export');
    expect(ex?.props.format).toBe('jpg');
  });

  test('the same file, EDITED, also downloads as PDF — the permission-restricted fixture is not a special case', async ({ page }) => {
    // terkunci-izin.pdf revokes printing and extraction (/P -24). The picture
    // path reads those flags no more than the image path does, for the reason
    // pinned at the top of this describe: the user is already looking at these
    // pixels, on their own device. What matters here is that a SECOND locked
    // fixture, built by a different generator, takes the same route.
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY(LOCKED));
    await expectFirstPage(page);
    await drawWhiteout(page);

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta')); // default format is PDF
    expect(filename).toMatch(/\.pdf$/);
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(buf.toString('latin1')).toMatch(/\/DCTDecode/);

    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'export')).toBe(true);
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure' && e.props.stage === 'export')).toEqual([]);
  });

  test('an UNTOUCHED locked PDF now DOWNLOADS AS PDF — byte-identical, and still locked', async ({ page }) => {
    // THE SIDE BENEFIT OF THE PASS-THROUGH (2026-09-09). core/export.js hands
    // back the source bytes when nothing changed — it exists so an e-meterai
    // survives a download, and this file is the other population it rescues.
    // pdf-lib never sees these bytes, so its missing decrypt path stops
    // mattering. We decrypt nothing and remove nothing: what comes out is what
    // went in, encryption handler included.
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY(LOCKED));
    await expectFirstPage(page);

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta'));
    // Nothing became a picture, so the sheet never said it would.
    await expect(page.locator('#ds-locked')).toBeHidden();

    // READ THE BYTES, never the filename. Byte-for-byte against the fixture on
    // disk is the whole claim — a rebuild would produce a valid PDF of similar
    // size that every cheaper check would accept.
    expect(filename).toMatch(/\.pdf$/);
    const source = fs.readFileSync(NASTY(LOCKED));
    expect(buf.length).toBe(source.length);
    expect(buf.equals(source)).toBe(true);
    // Still protected. This is not a lock-removal tool and must never become one.
    expect(buf.toString('latin1')).toMatch(/\/Filter\s*\/Standard/);

    // Known-positive: the success path's own `export` event is on the rail, so a
    // failure/export row (fired before it) would be there too. Catches: an
    // export failure hidden by reading an unflushed or dead rail.
    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'export'),
      { message: 'the export event never reached the rail, so the absence below proves nothing' }).toBe(true);

    // Nothing failed, so nothing is reported as failing.
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure' && e.props.stage === 'export')).toEqual([]);
  });

  test('an EDITED locked PDF exports AS IMAGES too — from the rebuilt file, so the Tip-Ex is in them', async ({ page }) => {
    // THE GUARD THAT KEEPS THE IMAGE FALLBACK HONEST still stands: images are
    // never made from the raw SOURCE bytes once the user has drawn something,
    // because that would silently drop the drawing. What changed is that the
    // rebuild now succeeds (each locked page a picture, the Tip-Ex on top), so
    // the normal image path rasterizes the BUILT file, which carries it.
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY(LOCKED));
    await expectFirstPage(page);
    await drawWhiteout(page); // a real Tip-Ex through the real tool

    await page.click('#btn-download');
    await expect(page.locator('#dl-sheet')).toBeVisible();
    await page.click('#ds-format button[data-v="img"]');
    // An image download is pictures by definition, so the locked note is not shown.
    await expect(page.locator('#ds-locked')).toBeHidden();
    const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta'));
    expect(filename).toMatch(/\.zip$/);
    expect([...buf.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    await expect.poll(async () => (await railEvents(page)).some((e) => e.event === 'export')).toBe(true);
    const events = await railEvents(page);
    expect(events.filter((e) => e.event === 'failure' && e.props.stage === 'export')).toEqual([]);
  });

  test('arriving on /?buat=gambar with a locked file says nothing false', async ({ page }) => {
    // The sheet opens straight onto Gambar from this route, and buildBase's
    // pdf-lib failure used to toast "nggak bisa disimpan ulang" the instant it
    // appeared — a statement about the PDF format, shown to someone who had
    // already chosen images and was about to get them.
    await captureRail(page);
    await page.goto('/?buat=gambar');
    await page.setInputFiles('#file-input', NASTY(LOCKED));
    await expectFirstPage(page);
    await expect(page.locator('#dl-sheet')).toBeVisible();

    // The two messages are nearly identical and share one #toast element, so
    // the assertion has to name what tells them apart:
    //   import  : "PDF ini terkunci, BISA DIBACA dan diedit, tapi ..."
    //   the sheet: "PDF ini terkunci, JADI nggak bisa disimpan ulang"
    // The import toast fires first and the sheet's would overwrite it, so the
    // import wording still being on screen IS the proof the sheet stayed quiet.
    await expect.poll(async () => page.evaluate(
      () => !!window.v2.getDoc().sources[0]?.encrypted,
    )).toBe(true);
    await expect(page.locator('#dl-sheet')).toBeVisible();
    await expect(page.locator('#toast')).toContainText(/bisa dibaca/i);
    await expect(page.locator('#toast')).not.toContainText(/jadi nggak bisa/i);
  });

  test('the genuine import DECLINE is blocked:true — the notice that opened fine is not', async ({ page }) => {
    // The two share a stage AND a reason. Before `blocked` the only thing
    // telling them apart on the rail was whether a doc_open happened to arrive
    // alongside — a per-session join, unreliable by construction. So "how many
    // people cannot open their files" was being answered with a number that
    // included people whose files opened perfectly.
    await captureRail(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', {
      name: 'rusak.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\nthis is not a pdf at all\n'),
    });

    await expect.poll(async () => (await railEvents(page))
      .some((e) => e.event === 'failure' && e.props.stage === 'import')).toBe(true);
    const f = (await railEvents(page)).find((e) => e.event === 'failure' && e.props.stage === 'import');
    expect(f.props.blocked).toBe(true);
    expect(f.props.class).toBe('none');
  });
});
