/*
 * Ganti Teks (Edit Teks Asli, Rung A) — the machine QA gate.
 *
 * WHY this file exists (founder + PM, Jul 18 night): the feature shipped and
 * the founder's phone caught three machine-catchable defects in one session —
 * a cover that matched INK on a bold title, an armed tool firing during the
 * commit tap, and a format bar misreading edit-intent. Each is pinned here
 * against the NASTY fixtures (tests/fixtures/nasty/) so no future change can
 * quietly regress them. The tame fixture proves the happy path; the nasty ones
 * prove the field.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { armGanti, lineBox, centerOf, tapLine } from './helpers/lines.js';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FX = (name) => path.join(__dirname, 'fixtures', name);
const NASTY = (name) => path.join(__dirname, 'fixtures', 'nasty', name);

async function openDoc(page, fixture) {
  await page.goto('/');
  await page.setInputFiles('#file-input', fixture);
  await expectFirstPage(page);
}

// page.route cannot see what the service worker serves: blocked here so the
// hold below engages (same reason as saved-docs.spec.js).
test.describe('ganti teks — a face picked before the line\'s font read lands', () => {
  test.use({ serviceWorkers: 'block' });
    // The pick lands BEFORE the line's own font read finishes (CI's order,
    // 2026-11-27: the read then wrote Arimo over Montserrat): fontkit is held
    // until after the pick, so the slow order runs on every machine.
    test('Edit does what Teks does: the whole bar over the draft, a picked face frees the edit', async ({ page }) => {
      let release;
      const held = new Promise((r) => { release = r; });
      let hits = 0;
      await page.route('**/js/vendor/fontkit.umd.min.js', async (route) => { hits += 1; await held; await route.continue(); });
      await openDoc(page, FX('sample-2pages.pdf'));
      await armGanti(page);
      await tapLine(page, { str: 'Test Page 1' });
      await expect(page.locator('#format-bar')).toHaveClass(/show/);
      await expect(page.locator('#format-bar .fb-font')).toBeVisible();
      await page.locator('#format-bar .fb-font').selectOption('Montserrat');
      expect(hits, 'the hold must engage, or this test proves nothing').toBeGreaterThan(0);
      release();
      await expect(page.locator('.v2-text-edit')).toHaveAttribute('data-style-prepared', '1');
      await expect(page.locator('.v2-text-edit')).toHaveCSS('font-family', /Montserrat/);
      await page.locator('.v2-text-edit').click();
      await page.keyboard.press('Enter');
      const edit = await page.evaluate(() => window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text'));
      expect(edit, 'a face change with the words untouched is a change, not the no-op').toBeTruthy();
      expect(edit).toMatchObject({ fontFamily: 'Montserrat', detached: true });
      expect(edit.replaceCoverId, 'still the original line\'s edit: its cover keeps the cut').toBeTruthy();
    });

});

test.describe('ganti teks — happy path (tame fixture)', () => {
  test('tap → prefilled selected editor, type replaces, ONE undo reverts all', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    await tapLine(page, { str: 'Test Page 1' });

    // Prefill is the printed run, pre-selected: typing replaces wholesale.
    await expect(page.locator('.v2-text-edit')).toHaveText('Test Page 1');
    await page.keyboard.type('Surat Baru');
    await page.keyboard.press('Enter');

    const annos = await page.evaluate(() =>
      window.v2.getDoc().pages[0].annotations.map((a) => ({ t: a.type, text: a.text, size: a.fontSize })));
    expect(annos).toHaveLength(2);
    expect(annos[0].t).toBe('whiteout');
    expect(annos[1]).toMatchObject({ t: 'text', text: 'Surat Baru', size: 24 }); // matched pt size

    // One gesture, ONE undo step — cover and text leave together.
    await page.click('#btn-undo');
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations.length)).toBe(0);
  });

  test('the commit tap commits ONLY — no second replace fires (founder ruling)', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    await tapLine(page, { str: 'Test Page 1' });
    // The tool disarmed the moment the editor opened.
    expect(await page.evaluate(() => window.v2.getTool())).toBe('select');

    await page.keyboard.type('Komit Sekali');
    await page.mouse.click(400, 300); // tap-away = commit, nothing else
    await expect(page.locator('.v2-text-edit')).toHaveCount(0);
    // No armed-tool side effects: exactly the one cover + one text.
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations.length)).toBe(2);
  });

  // His call 2026-11-27 (superseding "editing is not redefining", 2026-07-18):
  // Edit does everything Teks does. The whole bar shows over the draft; a face
  // the user picks FREES the edit (core/operations.js freesEdit): it is drawn
  // as Teks in that face, and the original's words stay cut.
  // Real focus, not dispatched events: a click into the size field or the
  // font list BLURS the Edit's editor, and that blur must hold the draft open
  // (format-bar.js blurCommitsDraft), or the Edit closes and the pick lands on
  // the next Teks's defaults. Then the file: built and read back, the old
  // words are gone and the new ones are there once, in the picked face.
  test('restyling an open Edit with real clicks keeps it open, and the file carries the result', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    await tapLine(page, { str: 'Test Page 1' });
    await page.keyboard.type('Test Page 1 Ubah'); // the prefill opens selected
    await page.locator('#format-bar .fb-size').click();
    await expect(page.locator('.v2-text-edit'), 'focusing the size field closed the Edit').toHaveCount(1);
    await page.keyboard.type('30');
    await page.keyboard.press('Enter');
    await expect(page.locator('.v2-text-edit')).toHaveCount(1);
    await page.locator('#format-bar .fb-font').click();
    await page.locator('#format-bar .fb-font').selectOption('Montserrat');
    await expect(page.locator('.v2-text-edit')).toHaveCount(1);
    await page.locator('.v2-text-edit').click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.v2-text-edit')).toHaveCount(0);
    const edit = await page.evaluate(() => window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text'));
    expect(edit).toMatchObject({ text: 'Test Page 1 Ubah', fontSize: 30, fontFamily: 'Montserrat', detached: true });
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations.length), 'one cover + one text').toBe(2);

    const file = await page.evaluate(async () => {
      const { buildPdfArtifact } = await import('/js/v2/pdf-builder.js');
      const { bytes } = await buildPdfArtifact(window.v2.getDoc());
      const pdf = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const tc = await (await pdf.getPage(1)).getTextContent();
      const text = tc.items.map((i) => i.str).join('\n');
      const out = await window.PDFLib.PDFDocument.load(bytes);
      const fonts = [];
      for (const [, obj] of out.context.enumerateIndirectObjects()) {
        const t = obj?.get?.(window.PDFLib.PDFName.of('Type'));
        if (t && String(t) === '/Font') fonts.push(String(obj.get(window.PDFLib.PDFName.of('BaseFont'))));
      }
      return { text, fonts };
    });
    expect(file.text.match(/Test Page 1 Ubah/g), 'the new words, once').toHaveLength(1);
    expect(file.text.replace(/Test Page 1 Ubah/g, ''), 'the original words are cut').not.toContain('Test Page 1');
    expect(file.fonts.join(' ')).toMatch(/Montserrat/);
  });

  test('a finished Edit can be picked up and moved like Teks; moving frees it', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    await tapLine(page, { str: 'Test Page 1' });
    await page.keyboard.type(' Ubah');
    await page.keyboard.press('Enter');
    // Commit does NOT auto-select (taste-judge, night 2026-07-19). A later
    // tap selects it like any text object, baked or not.
    const el = page.locator(`[data-anno-id="${await page.evaluate(() => window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text').id)}"]`);
    await expect(el).toHaveCount(1);
    // The known-positive: it IS baked (in the page image, its handle invisible),
    // so the pick-up below exercises the baked path, not a declined overlay.
    await expect(el).toHaveAttribute('data-baked', '1');
    await el.click();
    await expect(page.locator('#format-bar')).toHaveClass(/show/);
    const box = await el.boundingBox();
    const before = await page.evaluate(() => window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 80, { steps: 6 });
    await page.mouse.up();
    const after = await page.evaluate(() => window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text'));
    expect(after.y).toBeGreaterThan(before.y + 20);
    expect(after.detached).toBe(true);
    // Freed, it is no longer in the page image: its own words paint.
    await expect(el).not.toHaveAttribute('data-baked', '1');
    await expect(el).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await expect(el).toHaveClass(/pv-anno-text/);
  });

  test('Escape backs out and takes the cover with it', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    await tapLine(page, { str: 'Test Page 1' });
    // Known-positive: the cover exists while the editor is open. Catches a cover
    // that was never placed, under which "Escape takes it away" passed for free.
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations
      .filter((a) => a.type === 'whiteout' && a.replaceTargets?.length).length), 'no cover while editing').toBe(1);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations.length)).toBe(0);
  });

  test('armed tool is an on-off switch; QUIET PAGE — no hint layer, the glow dies with disarm', async ({ page }) => {
    await openDoc(page, FX('sample-2pages.pdf'));
    await armGanti(page);
    // QUIET PAGE (founder ruling 2026-07-19, "mending opsi a"): arming paints
    // NOTHING — the hint layer does not exist. The armed affordance is the
    // toast + the hover/press glow.
    await expect(page.locator('.pv-run-hints')).toHaveCount(0);
    const c = centerOf(await lineBox(page, { str: 'Test Page 1' }));
    await page.mouse.move(c.x, c.y);
    await expect(page.locator('.pv-ganti-glow')).toBeVisible();
    await page.click('[data-tool="ganti"]'); // second tap = off
    expect(await page.evaluate(() => window.v2.getTool())).toBe('select');
    await expect(page.locator('.pv-ganti-glow')).toHaveCount(0);
  });
});

test.describe('ganti teks — the nasty fixtures (field-bug pins)', () => {
  test('deck: bold navy title gets a PAPER cover (not an ink slab) + adopts the navy ink', async ({ page }) => {
    await openDoc(page, NASTY('deck-berwarna.pdf'));
    await armGanti(page);
    // Tap the big title line specifically — found by display size through the
    // app's own line index (the hint DOM the old lookup scanned is gone —
    // quiet-page ruling).
    const title = await page.evaluate(async () => {
      const pg = window.v2.getDoc().pages[0];
      const lines = await window.v2.textRuns.getLines(pg.id);
      return lines.find((l) => l.h > 20).str; // display-size line
    });
    await tapLine(page, { str: title });
    // The async color sampling lands on the open editor — wait for it.
    await page.waitForTimeout(400);

    const state = await page.evaluate(() => {
      const cover = window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'whiteout');
      const ed = document.querySelector('.v2-text-edit');
      return { cover: cover.color, ink: getComputedStyle(ed).color };
    });
    // Paper, not ink: the founder's dark-slab bug (Jul 18) stays dead.
    const lum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    };
    expect(lum(state.cover)).toBeGreaterThan(200);
    // Ink adopted: navy — blue clearly above red for this title.
    const m = state.ink.match(/rgb\((\d+), (\d+), (\d+)\)/);
    expect(Number(m[3])).toBeGreaterThan(Number(m[1]));
  });

  test('surat: dense small serif text — prefill exact, Tinos clone routed', async ({ page }) => {
    await openDoc(page, NASTY('surat-resmi.pdf'));
    await armGanti(page);
    await tapLine(page, { index: 2 }); // a body line below the letterhead (paint order)
    const text = await page.locator('.v2-text-edit').textContent();
    expect(text.length).toBeGreaterThan(3); // real extracted words, not garbage
    // A genuine edit — an unmodified commit is now a CANCEL and creates no
    // annotation (see tests/ganti-teks-fidelity.spec.js's bug 1 suite); this
    // test is about the font-family MAPPING, not the exact prefill text.
    await page.keyboard.type('Teks pengganti Times');
    // PIN MOVED (font-fidelity tier 1, founder-ratified 2026-07-20): this
    // fixture's body text is unembedded standard-14 /Times-Roman — exactly
    // docs/spec-font-fidelity-engine.md (deleted 2026-10-01; git log -- docs/spec-font-fidelity-engine.md) §3's "the /BaseFont is ALL the file
    // knows" case. The old pin was mapRunFont's 'Times-Roman' bucket guess;
    // core/font-decide.js now routes the real /BaseFont to Tinos — same
    // widths (metric-compatible by construction), real embedded outlines.
    // The clone lands asynchronously (prepareDocFont) — wait for it before
    // committing, same beat the doc-font preview tests give the same path.
    await expect.poll(async () => page.evaluate(() => {
      const ed = document.querySelector('.v2-text-edit');
      return ed ? getComputedStyle(ed).fontFamily : '';
    })).toContain('Tinos');
    await page.keyboard.press('Enter');
    const anno = await page.evaluate(() =>
      window.v2.getDoc().pages[0].annotations.find((a) => a.type === 'text'));
    expect(anno.fontFamily).toBe('Tinos'); // metric clone, routed by /BaseFont
  });

  // The INTENT of this pin is unchanged and still the point: on a scan the router
  // must decline HONESTLY — no cover, no editor, and the user is told why. Only
  // the MECHANISM moved (2026-07-28): the bare toast became an offer sheet that
  // explains and routes to Tip-Ex/Teks, which already work on a scan. See
  // tests/scan-offer.spec.js for the offer's own behaviour and telemetry.
  test('scan: the router declines honestly — no cover, no editor, and it says why', async ({ page }) => {
    await openDoc(page, NASTY('mirip-scan.pdf'));
    await page.click('[data-tool="ganti"]');
    await page.click('.pv-page >> nth=0', { position: { x: 200, y: 300 } });

    // It says why — and must not promise OCR, which is an open founder call.
    const sheet = page.locator('#scan-offer');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(/scan|gambar/i);
    await expect(sheet).not.toContainText(/OCR/i);

    // The original assertions, untouched: nothing was written, nothing opened.
    expect(await page.evaluate(() => window.v2.getDoc().pages[0].annotations.length)).toBe(0);
    await expect(page.locator('.v2-text-edit')).toHaveCount(0);
  });

  test('rotated page (/Rotate 90): runs land inside the displayed frame', async ({ page }) => {
    await openDoc(page, NASTY('halaman-miring.pdf'));
    await armGanti(page);
    // The hint DOM this test used to measure is gone (quiet page) — the pin
    // moves to the SOURCE the hints projected: the line index's display boxes
    // must land inside the rotated page frame.
    const ok = await page.evaluate(async () => {
      const pg = window.v2.getDoc().pages[0];
      const lines = await window.v2.textRuns.getLines(pg.id);
      const view = document.querySelector(`.pv-page[data-page-id="${pg.id}"]`);
      const vw = view.offsetWidth; const vh = view.offsetHeight;
      return lines.length > 0 && lines.every((l) =>
        l.x >= -2 && l.y >= -2 && l.x + l.w <= vw + 2 && l.y + l.h <= vh + 2);
    });
    expect(ok).toBe(true);
  });
});
