/*
 * PDFLokal: a window that changes WIDTH refits a view the user never zoomed.
 *
 * WHY this exists (UI/UX pass 2026-12-11, live pdflokal.id): a PDF opened at
 * 1440px wide and the window then narrowed to 500px kept the desktop zoom, so
 * the page ran off the right edge with a sideways scrollbar until a reload.
 * The same happens when a phone or tablet is rotated. A zoom the user chose
 * themselves is left alone.
 */
import { test, expect } from '@playwright/test';

async function openA4(page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const { ensurePdfLib } = await import('/js/core/vendor.js');
    const { PDFLib } = await ensurePdfLib();
    const d = await PDFLib.PDFDocument.create();
    d.addPage([595, 842]);
    d.addPage([595, 842]);
    const bytes = await d.save();
    await window.v2.loadFiles([new File([bytes], 'a4.pdf', { type: 'application/pdf' })]);
  });
  await expect(page.locator('.pv-page')).toHaveCount(2);
}

const zoomOf = (page) => page.evaluate(() =>
  parseFloat(document.getElementById('v2-stage').style.getPropertyValue('--zoom')));

const overflow = (page) => page.evaluate(() => {
  const sc = document.getElementById('v2-scroll');
  return sc.scrollWidth - sc.clientWidth;
});

test('narrowing the window refits an unzoomed view: no page off the edge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openA4(page);
  const wide = await zoomOf(page);
  expect(wide).toBeGreaterThan(1); // vacuity: desktop fits wider than 1:1

  await page.setViewportSize({ width: 500, height: 900 });
  await expect.poll(() => zoomOf(page)).toBeLessThan(1);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test('a zoom the user chose is kept when the window changes width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openA4(page);
  await page.locator('#z-in').click();
  const chosen = await zoomOf(page);

  await page.setViewportSize({ width: 1000, height: 900 });
  await page.waitForTimeout(400); // past the refit's 150ms debounce
  expect(await zoomOf(page)).toBe(chosen);
});
