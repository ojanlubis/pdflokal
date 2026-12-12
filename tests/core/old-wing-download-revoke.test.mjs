/*
 * The old wing's downloadBlob keeps the blob URL alive past the click — js/lib/utils.js.
 * ============================================================================
 * It used to revoke the object URL in the same tick as a.click(). Safari and
 * older Firefox read the blob after click() returns, so the download could come
 * out failed or empty. It now waits 4 s, like the editor's download() in app.js.
 *
 * RED-ON-REVERT: revoke synchronously again and the first assertion fails.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const anchors = [];
globalThis.document = {
  createElement: () => { const a = { click() { a.clicked = true; }, remove() {} }; anchors.push(a); return a; },
  body: { appendChild() {} },
  addEventListener() {},
};
globalThis.window = globalThis.window || { addEventListener() {} };

const revoked = [];
const realURL = globalThis.URL;
globalThis.URL = class extends realURL {};
globalThis.URL.createObjectURL = () => 'blob:fake-1';
globalThis.URL.revokeObjectURL = (u) => revoked.push(u);

const { downloadBlob } = await import('../../js/lib/utils.js');

test('downloadBlob clicks now and revokes the URL only later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  downloadBlob(new Blob(['x']), 'a.pdf');
  assert.equal(anchors.at(-1).clicked, true, 'VACUITY GUARD: the download was triggered');
  assert.equal(anchors.at(-1).download, 'a.pdf');
  assert.deepEqual(revoked, [], 'not revoked in the same tick as the click');
  t.mock.timers.tick(4000);
  assert.deepEqual(revoked, ['blob:fake-1'], 'revoked after 4 s, so the URL does not leak');
});
