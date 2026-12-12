/*
 * On a phone the toolbar hides Gambar (index.html, decision 2026-10-23), so the
 * "Pilih foto" button in a "how do I" answer (js/v2/help-hint.js) is a phone's
 * one visible door to adding a photo. This proves the door opens the picker.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from '../helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ONE_PAGE = path.join(__dirname, '..', 'fixtures', 'alt-red-1page.pdf');
const NO_STRIP = `localStorage.setItem('pdflokal-aware', ${JSON.stringify(JSON.stringify({ arm: 'holdout', answered: false, used: [] }))});`;

test('phone: "Pilih foto" opens the photo picker though Gambar is hidden', async ({ page }) => {
  await page.addInitScript(NO_STRIP);
  await page.goto('/');
  await page.setInputFiles('#file-input', ONE_PAGE);
  await expectFirstPage(page);
  // Known-positive for the premise: the toolbar button really is hidden here.
  await expect(page.locator('#toolbar .tool[data-tool="gambar"]')).toBeHidden();

  await page.tap('#contact-tab-btn');
  await page.fill('#fb-note', 'gimana cara masukin foto');
  await expect(page.locator('#fb-help-act')).toHaveText('Pilih foto');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.tap('#fb-help-act'),
  ]);
  expect(chooser.isMultiple()).toBe(false);
  await expect(page.locator('#fb-form')).toBeHidden();
});
