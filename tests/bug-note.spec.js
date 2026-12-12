/*
 * The second ask on a thumbs-down note that says only "bug" (js/core/bug-note.js).
 *
 * What each test exists to catch:
 *   - in the feedback form, the first Kirim on a bare note asks what went wrong,
 *     sends nothing and keeps what was typed; the next Kirim sends the box as it
 *     is, so the ask can never trap a report;
 *   - a note with detail, an empty note and a thumbs-up all send at once, as
 *     before;
 *   - the rail gets asked/detailed and never a word of the note;
 *   - in the edit pill, "Nggak usah" on a bare note asks once and still sends no
 *     crops afterwards.
 * Every note here is made up for the test.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { armGanti, tapLine } from './helpers/lines.js';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NASTY = (name) => path.join(__dirname, 'fixtures', 'nasty', name);

// One spy for both transports, as tests/edit-feedback.spec.js does, so an
// absence is checked against a list that could have shown it.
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
const feedbackBodies = async (page) => (await sends(page))
  .filter((s) => s.url.includes('/api/feedback')).map((s) => s.body);
const railEvents = async (page) => (await sends(page))
  .filter((s) => s.url.includes('/api/t'))
  .flatMap((s) => (s.body && s.body.events) || []);
const flushRail = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new window.Event('visibilitychange'));
});

async function openForm(page) {
  await page.goto('/');
  await page.locator('#fb-open').scrollIntoViewIfNeeded();
  await page.click('#fb-open');
  await expect(page.locator('#fb-form')).toBeVisible();
}

test.describe('bare "bug" note: the feedback form', () => {
  test('the first Kirim asks and sends nothing; the added detail is what sends', async ({ page }) => {
    await spySends(page);
    await openForm(page);
    // Known-negative first: the ask is not there before anything is pressed.
    await expect(page.locator('#fb-bug')).toBeHidden();
    await page.click('#fb-down');
    await page.fill('#fb-note', 'ada bug');
    await page.click('#fb-send');

    await expect(page.locator('#fb-bug')).toBeVisible();
    await expect(page.locator('#fb-bug-ask')).toHaveText('Biar bisa kita benerin: tadi lagi ngapain, terus apa yang salah?');
    await expect(page.locator('.fb-body')).toBeVisible();
    await expect(page.locator('#fb-note')).toHaveValue('ada bug');
    await expect(page.locator('#fb-note')).toBeFocused();
    await page.waitForTimeout(300);
    expect(await feedbackBodies(page)).toHaveLength(0);

    await page.locator('#fb-note').press('End');
    await page.keyboard.type(', pas unduh hasilnya kosong zxqv');
    await page.click('#fb-send');
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(1);
    expect((await feedbackBodies(page))[0]).toEqual(expect.objectContaining({
      rating: 'down', note: 'ada bug, pas unduh hasilnya kosong zxqv',
    }));

    await flushRail(page);
    await expect.poll(async () => (await railEvents(page)).filter((e) => e.event === 'bug_note').length).toBe(2);
    const marks = (await railEvents(page)).filter((e) => e.event === 'bug_note').map((e) => e.props);
    expect(marks).toEqual([{ where: 'form', action: 'asked' }, { where: 'form', action: 'detailed' }]);
    expect(JSON.stringify(await railEvents(page))).not.toContain('zxqv');
  });

  test('the second Kirim sends the bare note as it is', async ({ page }) => {
    await spySends(page);
    await openForm(page);
    await page.click('#fb-down');
    await page.fill('#fb-note', 'bug');
    await page.click('#fb-send');
    await expect(page.locator('#fb-bug')).toBeVisible();
    await page.click('#fb-send');
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(1);
    expect((await feedbackBodies(page))[0].note).toBe('bug');
    await expect(page.locator('.fb-done')).toBeVisible();
  });

  test('detail, no words, or a thumbs-up all send at once, and a reopen starts clean', async ({ page }) => {
    await spySends(page);
    await openForm(page);
    await page.click('#fb-down');
    await page.fill('#fb-note', 'ada bug pas gabung file');
    await page.click('#fb-send');
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(1);
    await expect(page.locator('#fb-bug')).toBeHidden();
    await expect(page.locator('#fb-form')).toBeHidden({ timeout: 5000 });

    await page.click('#fb-open');
    await page.click('#fb-down');
    await page.click('#fb-send');
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(2);
    await expect(page.locator('#fb-form')).toBeHidden({ timeout: 5000 });

    // An ask left open, then the dialog closed, must not follow into the next opening.
    await page.click('#fb-open');
    await page.click('#fb-down');
    await page.fill('#fb-note', 'error');
    await page.click('#fb-send');
    await expect(page.locator('#fb-bug')).toBeVisible();
    await page.click('#fb-cancel');
    await page.click('#fb-open');
    await expect(page.locator('#fb-bug')).toBeHidden();
    await page.click('#fb-up');
    await page.fill('#fb-note', 'bug');
    await page.click('#fb-send');
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(3);
    await expect(page.locator('#fb-bug')).toBeHidden();
  });
});

test.describe('bare "bug" note: the edit pill', () => {
  test('"Nggak usah" on a bare note asks once, then sends the words and no crops', async ({ page }) => {
    await spySends(page);
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('undangan-cid.pdf'));
    await expectFirstPage(page);
    await armGanti(page);
    await tapLine(page, { str: 'Rapat Anggota Tahunan 2026', nth: 1 });
    await page.keyboard.type('Rapat Baru');
    await page.keyboard.press('Enter');
    await expect(page.locator('.v2-text-edit')).toHaveCount(0);

    const pill = page.locator('#edit-feedback');
    await expect(pill).toHaveClass(/show/);
    await pill.locator('[aria-label="Kurang pas"]').click();
    await expect.poll(() => pill.locator('.ef-crop-item').count(), { timeout: 5000 }).toBe(2);
    await pill.locator('.ef-note').fill('bug');
    await pill.locator('.ef-skip').click();

    await expect(pill.locator('.ef-bugask')).toHaveText('Biar bisa kita benerin: tadi lagi ngapain, terus apa yang salah?');
    await expect(pill.locator('.ef-note')).toHaveValue('bug');
    await page.waitForTimeout(300);
    expect(await feedbackBodies(page)).toHaveLength(0);

    await pill.locator('.ef-note').fill('bug, hurufnya jadi beda');
    await pill.locator('.ef-skip').click();
    await expect.poll(async () => (await feedbackBodies(page)).length).toBe(1);
    const body = (await feedbackBodies(page))[0];
    expect(body).toEqual(expect.objectContaining({ rating: 'down', note: 'bug, hurufnya jadi beda' }));
    expect(body.sample_before).toBeUndefined();
    expect(body.sample_after).toBeUndefined();
  });
});
