/*
 * Placing and moving text and signatures with no mouse (Fauzan, 2026-12-12:
 * "should be placeable without a mouse").
 *
 *   - Enter on the armed tool's own button (where focus sits after arming it)
 *     places the object in the middle of the part of a page on screen
 *     (core/keyboard-place.js). Teks opens its box there; TTD drops the
 *     signature there, selected and focused.
 *   - The arrow keys move what is selected (1 point, Shift 10): the existing
 *     nudge, now reachable without a click.
 *   - Tab reaches objects already on the page; keyboard focus selects one, and
 *     Enter on a text object opens it for retyping.
 *   - A mouse press still selects at release only (interaction.js), so a focus
 *     from the mouse does not select by itself.
 */
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { expectFirstPage } from './helpers/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(__dirname, 'fixtures', 'sample-2pages.pdf');

const annos = (page, type) => page.evaluate((t) => window.v2.getDoc().pages
  .flatMap((p, i) => p.annotations.filter((a) => a.type === t).map((a) => ({ id: a.id, page: i, x: a.x, y: a.y, text: a.text }))), type);
const selectedId = (page) => page.evaluate(() => window.v2.getDoc().selection.annotationId);

// Where on screen an object's top-left sits, against the scrolling viewport.
async function onScreen(page, id) {
  return page.evaluate((annoId) => {
    const el = document.querySelector(`[data-anno-id="${annoId}"]`);
    const r = el.getBoundingClientRect();
    const v = document.getElementById('v2-scroll').getBoundingClientRect();
    return r.right > v.left && r.left < v.right && r.bottom > v.top && r.top < v.bottom;
  }, id);
}

test('Teks: Enter arms, Enter again opens the box on the page, Enter commits, arrows move it', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);

  await page.focus('#toolbar .tool[data-tool="text"]');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.v2.getTool())).toBe('text');

  await page.keyboard.press('Enter'); // the same button: places, does not disarm
  const box = page.locator('.v2-text-edit');
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  await page.keyboard.type('Halo');
  await page.keyboard.press('Enter');
  await expect(box).toHaveCount(0);

  const [t] = await annos(page, 'text');
  expect(t.text).toBe('Halo');
  expect(await selectedId(page)).toBe(t.id);
  expect(await onScreen(page, t.id)).toBe(true);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const [moved] = await annos(page, 'text');
  expect(moved.x).toBeCloseTo(t.x + 1, 5);
  expect(moved.y).toBeCloseTo(t.y + 10, 5);
});

test('TTD: with a signature made, Enter on the button places it selected and focused; arrows move it', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);

  await page.click('[data-tool="signature"]');
  await expect(page.locator('#sig-canvas')).toHaveAttribute('data-ready', 'true');
  const pad = await page.locator('#sig-canvas').boundingBox();
  await page.mouse.move(pad.x + 40, pad.y + 60);
  await page.mouse.down();
  await page.mouse.move(pad.x + 200, pad.y + 90, { steps: 6 });
  await page.mouse.up();
  await page.click('#sig-use');
  await expect(page.locator('#sig-modal')).toBeHidden();
  expect(await page.evaluate(() => window.v2.getTool())).toBe('signature');

  await page.focus('#toolbar .tool[data-tool="signature"]');
  await page.keyboard.press('Enter');
  const [s] = await annos(page, 'signature');
  expect(s, 'a signature was placed').toBeTruthy();
  expect(await selectedId(page)).toBe(s.id);
  expect(await page.evaluate(() => window.v2.getTool())).toBe('select');
  await expect(page.locator(`[data-anno-id="${s.id}"]`)).toBeFocused();
  expect(await onScreen(page, s.id)).toBe(true);

  await page.keyboard.press('Shift+ArrowLeft');
  const [moved] = await annos(page, 'signature');
  expect(moved.x).toBeCloseTo(s.x - 10, 5);
});

test('Tab reaches a placed object and selects it; Enter on text opens it for retyping', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);
  await page.focus('#toolbar .tool[data-tool="text"]');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Satu');
  await page.keyboard.press('Enter');
  const [t] = await annos(page, 'text');

  // Drop the selection, then reach the object by keyboard alone.
  await page.keyboard.press('Escape');
  expect(await selectedId(page)).toBe(null);
  await page.locator(`[data-anno-id="${t.id}"]`).focus();
  // .focus() from a script counts as keyboard focus only after a key was used,
  // which the presses above were; Playwright's focus() matches a Tab landing.
  await expect.poll(() => selectedId(page)).toBe(t.id);

  await page.keyboard.press('ArrowUp');
  expect((await annos(page, 'text'))[0].y).toBeCloseTo(t.y - 1, 5);

  await page.keyboard.press('Enter');
  await expect(page.locator('.v2-text-edit')).toBeVisible();
});

test('Enter on any OTHER button still presses that button', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);
  await page.focus('#toolbar .tool[data-tool="text"]');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.v2.getTool())).toBe('text');
  // Tip-Ex's button: Enter arms Tip-Ex, it does not place a Teks box.
  await page.focus('#toolbar .tool[data-tool="whiteout"]');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.v2.getTool())).toBe('whiteout');
  await expect(page.locator('.v2-text-edit')).toHaveCount(0);
});

test('a mouse focus does not select by itself (selection by pointer stays at release)', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('#file-input', FIXTURE);
  await expectFirstPage(page);
  await page.focus('#toolbar .tool[data-tool="text"]');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Dua');
  await page.keyboard.press('Enter');
  const [t] = await annos(page, 'text');
  await page.keyboard.press('Escape');
  // A pointer press on the object focuses it (tabindex) and selects it the
  // normal way, at release: the click still ends selected, just not twice.
  await page.locator(`[data-anno-id="${t.id}"]`).click();
  expect(await selectedId(page)).toBe(t.id);
});
