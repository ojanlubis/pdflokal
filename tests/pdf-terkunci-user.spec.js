/*
 * A user-password-protected PDF: PDF.js cannot open it without the password,
 * unlike terkunci.pdf's empty-user-password shape (pdf-terkunci.spec.js),
 * which PDF.js renders with no prompt.
 *
 * Until 2026-12-12 such a file was refused outright with "dikunci sandi"
 * (STATE.md "RATIFIED 2026-08-14"). Fauzan then asked for a box to type the
 * password (2026-12-12): #pw-ask, core/pdf-password.js. The password is used
 * by PDF.js on this device only. Giving up on the box (Batal / Esc) lands in
 * the SAME branch as before: the "dikunci sandi" toast for a single file, the
 * plural generic wording for a batch, never "kosong atau rusak" for one file.
 *
 * The fixture's password is "rahasia123" (scripts/gen-fixture-terkunci-user.mjs).
 */
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NASTY = (n) => path.join(__dirname, 'fixtures', 'nasty', n);

test.describe('a PDF that needs a password to open', () => {
  test('single file: asks for the password, says when it is wrong, opens with the right one', async ({ page }) => {
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci-user.pdf'));

    const box = page.locator('#pw-ask');
    await expect(box).toBeVisible();
    await expect(page.locator('#pw-file')).toHaveText('terkunci-user.pdf');
    await expect(page.locator('#pw-input')).toBeFocused();
    await expect(page.locator('#pw-wrong')).toBeHidden();

    // Wrong first: the box stays, says so, and is empty for the next try.
    await page.fill('#pw-input', 'salah');
    await page.keyboard.press('Enter');
    await expect(page.locator('#pw-wrong')).toBeVisible();
    await expect(page.locator('#pw-wrong')).toHaveText('Sandinya salah. Coba lagi.');
    await expect(page.locator('#pw-input')).toHaveValue('');
    await expect(page.locator('#pw-input')).toHaveAttribute('aria-invalid', 'true');

    await page.fill('#pw-input', 'rahasia123');
    await page.click('#pw-go');
    await expect(box).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.v2.getDoc().pages.length)).toBe(1);
    // It is a locked Source from here on (drawn and exported as pictures), and the
    // typed password never shows up in its keys.
    const src = await page.evaluate(() => {
      const s = window.v2.getDoc().sources[0];
      return { encrypted: s.encrypted, keys: Object.keys(s), json: JSON.stringify(s) };
    });
    expect(src.encrypted).toBe(true);
    expect(src.keys).not.toContain('password');
    expect(src.json).not.toContain('rahasia123');
    await expect(page.locator('#toast')).not.toContainText(/kosong atau rusak/);
  });

  test('single file, Batal on the box: "dikunci sandi", never the empty/corrupt wording, nothing opened', async ({ page }) => {
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci-user.pdf'));
    await expect(page.locator('#pw-ask')).toBeVisible();
    await page.click('#pw-cancel');

    await expect(page.locator('#pw-ask')).toBeHidden();
    await expect(page.locator('#toast')).toHaveText('File itu dikunci sandi, jadi belum dibuka');
    await expect(page.locator('#toast')).not.toContainText(/kosong atau rusak/);
    const pages = await page.evaluate(() => window.v2.getDoc().pages.length);
    expect(pages).toBe(0);
  });

  test('Esc on the box gives up the same way as Batal', async ({ page }) => {
    await page.goto('/');
    await page.setInputFiles('#file-input', NASTY('terkunci-user.pdf'));
    await expect(page.locator('#pw-ask')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#toast')).toHaveText('File itu dikunci sandi, jadi belum dibuka');
    expect(await page.evaluate(() => window.v2.getDoc().pages.length)).toBe(0);
  });

  test('CONTROL: a genuinely corrupt single file keeps the OLD wording — the distinction only fires for PasswordException', async ({ page }) => {
    await page.goto('/');
    await page.setInputFiles('#file-input', {
      name: 'rusak.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\nthis is not a pdf at all\n'),
    });

    await expect(page.locator('#toast')).toHaveText('File itu nggak bisa dibuka, mungkin kosong atau rusak');
    await expect(page.locator('#toast')).not.toContainText(/dikunci sandi/);
  });

  test('CONTROL: a multi-file batch where the locked file is given up on keeps the PLURAL generic wording — no ratified string covers that case', async ({ page }) => {
    await page.goto('/');
    // Two files handed to the SAME input in one go so usable.length === 2,
    // not two separate setInputFiles calls (which would each be a fresh
    // single-file load). Playwright cannot mix a path string with a buffer
    // object in one call, so both are read as buffers.
    await page.setInputFiles('#file-input', [
      {
        name: 'terkunci-user.pdf',
        mimeType: 'application/pdf',
        buffer: fs.readFileSync(NASTY('terkunci-user.pdf')),
      },
      {
        name: 'rusak2.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\nalso not a real pdf\n'),
      },
    ]);
    // The locked one asks first; giving up leaves the batch with nothing that opened.
    await expect(page.locator('#pw-ask')).toBeVisible();
    await page.click('#pw-cancel');

    await expect(page.locator('#toast')).toHaveText('Nggak ada file yang bisa dibuka, mungkin kosong atau rusak');
    await expect(page.locator('#toast')).not.toContainText(/dikunci sandi/);
  });
});
