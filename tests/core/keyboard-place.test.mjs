/*
 * Where Enter places a new object without a mouse — js/core/keyboard-place.js.
 *
 * RED-ON-REVERT: place at the page's own middle instead of the visible part's
 * and the "zoomed in" test lands off screen; drop the centre rule and the
 * "two pages" test picks the wrong page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyboardPlacePoint } from '../../js/core/keyboard-place.js';

const view = { left: 0, top: 100, right: 400, bottom: 900 }; // 400 x 800 viewport under a 100px bar

test('one page fully on screen: its middle, in page points', () => {
  // A4 at zoom 0.5: 297.5 x 421 client px, at (50, 150).
  const p = { id: 'p1', left: 50, top: 150, right: 347.5, bottom: 571 };
  assert.deepEqual(keyboardPlacePoint([p], view, 0.5), { pageId: 'p1', x: 297.5, y: 421 });
});

test('zoomed in: the middle of the VISIBLE part, never the page middle off screen', () => {
  // Zoom 2: the page is 1190 x 1684 client px and scrolled so its top-left is far above-left.
  const p = { id: 'p1', left: -600, top: -500, right: 590, bottom: 1184 };
  const at = keyboardPlacePoint([p], view, 2);
  assert.equal(at.pageId, 'p1');
  // Visible part is client x 0..400, y 100..900 → middle (200, 500) → page ((200+600)/2, (500+500)/2).
  assert.deepEqual(at, { pageId: 'p1', x: 400, y: 500 });
  // Back on screen in client terms:
  assert.ok(at.x * 2 + p.left >= view.left && at.x * 2 + p.left <= view.right);
  assert.ok(at.y * 2 + p.top >= view.top && at.y * 2 + p.top <= view.bottom);
});

test('two pages on screen: the one under the viewport centre wins, even with less area showing', () => {
  const p1 = { id: 'p1', left: 0, top: -300, right: 400, bottom: 490 }; // 390px showing, above the centre
  const p2 = { id: 'p2', left: 0, top: 495, right: 400, bottom: 560 }; // a short page: holds y=500, 65px showing
  assert.equal(keyboardPlacePoint([p1, p2], view, 1).pageId, 'p2');
});

test('centre in the gap between pages: the page with the most on screen', () => {
  const p1 = { id: 'p1', left: 0, top: -300, right: 400, bottom: 480 }; // 380px showing
  const p2 = { id: 'p2', left: 0, top: 510, right: 400, bottom: 1300 }; // 390px showing
  assert.equal(keyboardPlacePoint([p1, p2], view, 1).pageId, 'p2');
  assert.equal(keyboardPlacePoint([{ ...p1, top: -300, bottom: 495 }, p2], view, 1).pageId, 'p1', '395 beats 390');
});

test('nothing on screen, or bad input: null', () => {
  assert.equal(keyboardPlacePoint([{ id: 'p', left: 0, top: 1000, right: 400, bottom: 1500 }], view, 1), null);
  assert.equal(keyboardPlacePoint([], view, 1), null);
  assert.equal(keyboardPlacePoint([{ id: 'p', left: 0, top: 0, right: 10, bottom: 10 }], view, 0), null);
});
