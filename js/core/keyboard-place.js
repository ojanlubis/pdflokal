/*
 * PDFLokal — core/keyboard-place.js
 * ============================================================================
 * WHERE Enter puts a new text box, signature or picture when the person has no
 * mouse (Fauzan, 2026-12-12: "should be placeable without a mouse").
 *
 * A tap says where. A key does not, so the answer is the place the person is
 * already looking at: the middle of the part of a page that is on screen. Not
 * the page's own middle, which on a zoomed-in phone can be far off screen, so
 * the object would land where nobody sees it. Once it is there, the arrow keys
 * move it (app.js nudge, 1 point, Shift 10).
 *
 * Pure: rectangles in, page coordinates out. The browser edge (js/v2/app.js)
 * measures the rectangles.
 *
 * pages: [{ id, left, top, right, bottom }] in client pixels (getBoundingClientRect)
 * view:  { left, top, right, bottom } the scrolling viewport, client pixels
 * zoom:  client pixels per page point
 * → { pageId, x, y } in page points, or null when no page is on screen.
 *
 * Which page: the one holding the viewport's centre; failing that (the centre
 * sits in the gap between two pages), the one with the most area on screen.
 */
export function keyboardPlacePoint(pages, view, zoom) {
  if (!Array.isArray(pages) || !view || !(zoom > 0)) return null;
  const cx = (view.left + view.right) / 2;
  const cy = (view.top + view.bottom) / 2;
  let best = null;
  for (const p of pages) {
    const left = Math.max(p.left, view.left);
    const right = Math.min(p.right, view.right);
    const top = Math.max(p.top, view.top);
    const bottom = Math.min(p.bottom, view.bottom);
    if (!(right > left && bottom > top)) continue; // not on screen at all
    const holdsCentre = cx >= p.left && cx <= p.right && cy >= p.top && cy <= p.bottom;
    const area = (right - left) * (bottom - top);
    const score = holdsCentre ? Infinity : area;
    if (!best || score > best.score) best = { p, left, right, top, bottom, score };
  }
  if (!best) return null;
  const { p } = best;
  const midX = (best.left + best.right) / 2;
  const midY = (best.top + best.bottom) / 2;
  return { pageId: p.id, x: (midX - p.left) / zoom, y: (midY - p.top) / zoom };
}
