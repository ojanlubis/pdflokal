/*
 * The TTD "Upload" pane's photo picker can be reached with Tab and shows a
 * focus ring. It used to be a `hidden` file input inside a label, which a
 * keyboard user could never land on (UI/UX pass 2026-12-11).
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(__dirname, 'fixtures', 'sample-2pages.pdf');

test('signature photo picker is reachable from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);
  await page.click('[data-tool="signature"]');
  await expect(page.locator('#sig-modal')).toBeVisible();
  await page.click('.sig-tab[data-tab="upload"]');

  await page.focus('.sig-tab[data-tab="upload"]');
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('sig-file');

  const outline = await page.locator('.sig-upload-drop').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');

  // Still works with a file, same as before.
  await page.setInputFiles('#sig-file', {
    name: 'ttd.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  });
  await expect(page.locator('#sig-preview canvas')).toBeVisible();
});
