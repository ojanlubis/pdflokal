/*
 * PDFLokal: the Unduh sheet says which option is on, and offers no size cap the
 * file already meets.
 *
 * WHY (UI/UX pass 2026-12-11, live pdflokal.id): the option buttons marked the
 * choice with a class only, so a screen reader heard "PDF, button" on every
 * option and never which one was picked. And a 2 KB file was offered caps of
 * 2 MB, 1 MB... 100 KB under Compress, which read as if they could make it grow.
 */
import { test, expect } from '@playwright/test';

async function openTiny(page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const { ensurePdfLib } = await import('/js/core/vendor.js');
    const { PDFLib } = await ensurePdfLib();
    const d = await PDFLib.PDFDocument.create();
    d.addPage([595, 842]);
    const bytes = await d.save();
    await window.v2.loadFiles([new File([bytes], 'kecil.pdf', { type: 'application/pdf' })]);
  });
  await expect(page.locator('.pv-page')).toHaveCount(1);
}

test('format, size and pages buttons expose which one is on', async ({ page }) => {
  await openTiny(page);
  await page.click('#btn-download');
  await expect(page.locator('#dl-sheet')).toBeVisible();

  const fmt = page.locator('#ds-format button');
  await expect(fmt.filter({ hasText: 'PDF' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fmt.filter({ hasText: 'Word' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#ds-pages button[data-v="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ds-size button[data-v="asli"]')).toHaveAttribute('aria-pressed', 'true');

  await fmt.filter({ hasText: 'Gambar' }).click();
  await expect(fmt.filter({ hasText: 'Gambar' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fmt.filter({ hasText: 'PDF' })).toHaveAttribute('aria-pressed', 'false');
});

test('a file already under every cap is offered Otomatis only', async ({ page }) => {
  await openTiny(page);
  await page.click('#btn-download');
  await expect(page.locator('#dl-sheet')).toBeVisible();
  // The base build gives the sheet the file's size; wait for it before choosing Compress.
  await expect(page.locator('#ds-size button[data-v="asli"] small')).toHaveText(/KB|MB/, { timeout: 15_000 });
  await page.click('#ds-size button[data-v="kompres"]');
  await expect(page.locator('#ds-row-target')).toBeVisible();
  const targets = page.locator('#ds-target button');
  await expect(targets).toHaveCount(1);
  await expect(targets.first()).toHaveAttribute('aria-pressed', 'true');
});
