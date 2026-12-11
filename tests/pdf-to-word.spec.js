/*
 * PDFLokal — PDF→Word from the Unduh sheet (open beta, 2026-12-11).
 *
 * Word is a third Format in the sheet (Ojan's call, seat decisions 2026-12-11). The
 * engine is js/docx/ (its own spec: tests/docx-browser.spec.js drives the lab page);
 * this spec is the product path: the sheet feeds the engine the BUILT pdf, so what
 * the person sees in the editor is what lands in the .docx.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';
import { downloadBytes, unzipInPage } from './helpers/download-bytes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(__dirname, 'fixtures', 'sample-2pages.pdf');

async function openWord(page) {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);
  await page.click('#btn-download');
  await expect(page.locator('#dl-sheet')).toBeVisible();
  await page.click('#ds-format [data-v="word"]');
}

test('Word in the Unduh sheet: no Ukuran row, a beta line, and a real .docx with the text in it', async ({ page }) => {
  await openWord(page);
  await expect(page.locator('#ds-row-size')).toBeHidden();
  await expect(page.locator('#ds-cta-main')).toHaveText('Unduh Word');
  await expect(page.locator('#ds-cta-sub')).toContainText('beta');

  const { buf, filename } = await downloadBytes(page, () => page.click('#ds-cta'));
  expect(filename).toMatch(/-pdflokal\.docx$/);
  await page.evaluate(async () => { const { ensureFflate } = await import('/js/core/vendor.js'); await ensureFflate(); });
  const entries = await unzipInPage(page, buf);
  const doc = entries.find((e) => e.name === 'word/document.xml');
  expect(doc, 'the .docx has no word/document.xml').toBeTruthy();
  const xml = doc.buf.toString('utf8');
  expect(xml).toContain('Test Page 1');
  expect(xml).toContain('Test Page 2');
  await expect(page.locator('#toast')).toHaveText('Udah jadi Word. File-nya ada di folder Download.');
  await expect(page.locator('#dl-sheet')).toBeHidden();
});

test('picking pages converts only those pages', async ({ page }) => {
  await openWord(page);
  await page.click('#ds-pages [data-v="some"]');
  // Kelola Halaman in pick mode opens with nothing picked: tick page 1 only.
  await page.locator('#pm-sheet .pm-tile:not(.pm-add)').first().click();
  await expect(page.locator('#pm-pick-ok')).toHaveText('Pakai (1)');
  await page.click('#pm-pick-ok');
  await expect(page.locator('#ds-cta-main')).toContainText('(1 hal.)');
  const { buf } = await downloadBytes(page, () => page.click('#ds-cta'));
  await page.evaluate(async () => { const { ensureFflate } = await import('/js/core/vendor.js'); await ensureFflate(); });
  const xml = (await unzipInPage(page, buf)).find((e) => e.name === 'word/document.xml').buf.toString('utf8');
  expect(xml).toContain('Test Page 1');
  expect(xml).not.toContain('Test Page 2');
});
