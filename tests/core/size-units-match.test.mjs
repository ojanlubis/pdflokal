/*
 * The saved list and the download sheet count file sizes the same way.
 * ============================================================================
 * The download sheet's fmtMB is decimal (KB = 1000 bytes, so a result over a
 * "200 KB" preset never reads as 199 KB). The saved list's sizeText divided by
 * 1024, so one file showed two different sizes in two places.
 *
 * RED-ON-REVERT: put 1024 back in sizeText and the agreement test fails.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { sizeText } = await import('../../js/v2/saved-docs-ui.js');
const { fmtMB } = await import('../../js/v2/download-sheet.js');

test('sizeText and fmtMB agree on every size below a gigabyte', () => {
  const sizes = [1, 499, 500, 999, 1000, 204_000, 999_499, 1_000_000, 1_048_576, 1_950_000, 2_000_000, 25_400_000, 999_000_000];
  for (const b of sizes) assert.equal(sizeText(b), fmtMB(b), `${b} bytes`);
});

test('sizeText is decimal: 2,000,000 bytes is 2 MB, not 1.9', () => {
  assert.match(sizeText(2_000_000), /^2[,.]0 MB$/);
  assert.equal(sizeText(204_000), '204 KB');
  assert.equal(sizeText(1), '1 KB', 'never 0 KB for a file that exists');
});

test('sizeText still handles gigabytes and bad input', () => {
  assert.match(sizeText(2_500_000_000), /^2[,.]50 GB$/);
  assert.equal(sizeText(-1), '');
  assert.equal(sizeText(NaN), '');
});
