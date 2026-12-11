/*
 * The "Bisa juga" strip (js/v2/aware-card.js; seat specs/spec-awareness-card.md).
 * Automated browsers are never drawn into the test, so each case stores its arm first.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TWO_PAGES = path.join(__dirname, 'fixtures', 'sample-2pages.pdf');
const ONE_PAGE = path.join(__dirname, 'fixtures', 'alt-red-1page.pdf');
const arm = (a, extra = {}) => `localStorage.setItem('pdflokal-aware', ${JSON.stringify(JSON.stringify({ arm: a, answered: false, used: [], ...extra }))});`;

test.describe('the "Bisa juga" strip', () => {
  test('card arm: shown on open with the many-page tools, gone for good after a tap', async ({ page }) => {
    await page.addInitScript(arm('card'));
    await page.goto('/');
    await page.setInputFiles('#file-input', TWO_PAGES);
    await expectFirstPage(page);
    const bar = page.locator('#aware-bar');
    await expect(bar).toBeVisible();
    await expect(bar.locator('.aw-tool')).toHaveText(['Atur Halaman', 'Pisah', 'Gabung', 'Kompres']);
    await bar.locator('.aw-tool[data-tool="halaman"]').click();
    await expect(bar).toBeHidden();
    await expect(page.locator('#pm-sheet')).toBeVisible();
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('pdflokal-aware'))).answered).toBe(true);
  });

  test('card arm: a one-page file gets the one-page tools, minus what was used', async ({ page }) => {
    await page.addInitScript(arm('card', { used: ['kompres'] }));
    await page.goto('/');
    await page.setInputFiles('#file-input', ONE_PAGE);
    await expectFirstPage(page);
    await expect(page.locator('#aware-bar .aw-tool')).toHaveText(['Tanda Tangan', 'Gabung', 'Jadi Gambar', 'Atur Halaman']);
  });

  test('holdout arm: never shown', async ({ page }) => {
    await page.addInitScript(arm('holdout'));
    await page.goto('/');
    await page.setInputFiles('#file-input', TWO_PAGES);
    await expectFirstPage(page);
    await expect(page.locator('#aware-bar')).toBeHidden();
  });

  test('a visitor who came with an intent gets no strip', async ({ page }) => {
    await page.addInitScript(arm('card'));
    await page.goto('/?buat=kompres');
    await page.setInputFiles('#file-input', TWO_PAGES);
    await expectFirstPage(page);
    await expect(page.locator('#aware-bar')).toBeHidden();
  });
});
