/*
 * The answer to a "how do I" note, inside the feedback form (js/v2/help-hint.js).
 *
 * What each test exists to catch:
 *   - the answer appears for a question and goes away for anything else, and a
 *     plain thank-you never shows it (so nobody who is not stuck sees it);
 *   - its button is shown only where it works: no file open, no button;
 *   - the button does the act (Unduh opens the sheet, Teks arms the tool);
 *   - Kirim still sends the note exactly as typed, and the rail event carries
 *     the topic and never a word of the note.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ONE_PAGE = path.join(__dirname, 'fixtures', 'alt-red-1page.pdf');

// Keep the "Bisa juga" strip out of the way: these tests are about the form.
const NO_STRIP = `localStorage.setItem('pdflokal-aware', ${JSON.stringify(JSON.stringify({ arm: 'holdout', answered: false, used: [] }))});`;

// One spy for both transports (sendBeacon and fetch), as tests/edit-feedback.spec.js does,
// so an absence is checked against a list that could have shown it.
async function spySends(page) {
  await page.addInitScript(() => {
    window.__sends = [];
    navigator.sendBeacon = (url, blob) => {
      Promise.resolve(blob && blob.text ? blob.text() : blob).then((txt) => {
        try { window.__sends.push({ url: String(url), body: JSON.parse(txt) }); } catch { /* non-JSON */ }
      });
      return true;
    };
    const origFetch = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (typeof url === 'string' && url.includes('/api/')) {
        let body = null;
        try { body = opts && typeof opts.body === 'string' ? JSON.parse(opts.body) : null; } catch { /* non-JSON */ }
        window.__sends.push({ url: String(url), body });
      }
      return origFetch(url, opts);
    };
  });
}
const sends = (page) => page.evaluate(() => (window.__sends || []).slice());

async function openWithFile(page) {
  await page.addInitScript(NO_STRIP);
  await page.goto('/');
  await page.setInputFiles('#file-input', ONE_PAGE);
  await expectFirstPage(page);
  await page.click('#contact-tab-btn');
  await expect(page.locator('#fb-form')).toBeVisible();
}

test.describe('help hint in the feedback form', () => {
  test('a question gets its answer, anything else gets none', async ({ page }) => {
    await openWithFile(page);
    const help = page.locator('#fb-help');
    // Known-negative first: a thank-you is not a question.
    await page.fill('#fb-note', 'mantap, makasih');
    await expect(help).toBeHidden();
    await page.fill('#fb-note', 'cara download gimana?');
    await expect(help).toBeVisible();
    await expect(page.locator('#fb-help-text')).toContainText('Unduh');
    await expect(page.locator('#fb-help-text')).toContainText('folder Download');
    await page.fill('#fb-note', 'cara masukin foto gimana');
    await expect(page.locator('#fb-help-act')).toHaveText('Pilih foto');
    await page.fill('#fb-note', 'oke deh');
    await expect(help).toBeHidden();
  });

  test('no file open: the answer, and no button', async ({ page }) => {
    await page.goto('/');
    await page.locator('#fb-open').scrollIntoViewIfNeeded();
    await page.click('#fb-open');
    await page.fill('#fb-note', 'cara download gimana?');
    await expect(page.locator('#fb-help')).toBeVisible();
    await expect(page.locator('#fb-help-act')).toBeHidden();
  });

  test('the Unduh button closes the form and opens the Unduh sheet', async ({ page }) => {
    await openWithFile(page);
    await page.fill('#fb-note', 'gimana cara nyimpennya');
    await expect(page.locator('#fb-help-act')).toHaveText('Unduh');
    await page.click('#fb-help-act');
    await expect(page.locator('#fb-form')).toBeHidden();
    await expect(page.locator('#dl-sheet')).toBeVisible();
  });

  test('the Teks button arms Teks, and the next opening starts clean', async ({ page }) => {
    await openWithFile(page);
    await page.fill('#fb-note', 'cara isi formulir');
    await page.click('#fb-help-act');
    await expect(page.locator('#fb-form')).toBeHidden();
    await expect(page.locator('#toolbar .tool[data-tool="text"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#contact-tab-btn');
    await expect(page.locator('#fb-help')).toBeHidden();
  });

  test('Kirim sends the note as typed; the rail gets the topic, not the words', async ({ page }) => {
    await spySends(page);
    await openWithFile(page);
    const note = 'cara download gimana ya zxqv';
    await page.fill('#fb-note', note);
    await expect(page.locator('#fb-help')).toBeVisible();
    await page.click('#fb-up');
    await page.click('#fb-send');
    // Flush the rail the way a closing tab does.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new window.Event('visibilitychange'));
    });
    await expect.poll(async () => (await sends(page)).filter((s) => s.url.includes('/api/feedback')).length).toBe(1);
    const fb = (await sends(page)).find((s) => s.url.includes('/api/feedback'));
    expect(fb.body.note).toBe(note);
    await expect.poll(async () => (await sends(page))
      .filter((s) => s.url.includes('/api/t'))
      .flatMap((s) => (s.body && s.body.events) || [])
      .filter((e) => e.event === 'help_hint').length).toBeGreaterThan(0);
    const rail = (await sends(page)).filter((s) => s.url.includes('/api/t'));
    const hint = rail.flatMap((s) => s.body.events || []).find((e) => e.event === 'help_hint');
    expect(hint.props).toEqual({ action: 'shown', topic: 'unduh' });
    // The note's one made-up word never reaches the rail, in any field.
    expect(JSON.stringify(rail)).not.toContain('zxqv');
  });
});
