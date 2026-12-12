/*
 * PDFLokal — render/viewport.js  (RENDER LAYER — streaming window)
 * ============================================================================
 * The GTA-maps streaming engine, extracted from the lab harness after it was
 * validated on a real Android (Jul 2026). Owns WHEN pages rasterize/release;
 * owns nothing about HOW they look (page-view.js) or WHAT they mean (core/).
 *
 * The three locked behaviors (memory/render-architecture-2026-07.md):
 *   1. STREAM — rasterize only pages within `loadScreens` of the viewport,
 *      release beyond `keepScreens`. Memory stays bounded on ANY doc size —
 *      the only approach that survives low-end Android ("1 juta phones").
 *   2. RENDER-ON-SETTLE — while flinging faster than `fling` px/frame we do
 *      NOT rasterize (travelling, not reading) but we still RELEASE far pages.
 *      On settle (`settleMs`) we catch up and sharpen. Never fight the finger.
 *   3. TELEGRAPH — position changes are reported so the UI can show a pill;
 *      placeholders are page-view.js's job. This module stays chrome-free.
 *
 * Container-scroll (not body-scroll) by design: `overscroll-behavior: contain`
 * on the scroll element kills the edge-overscroll recomposition flicker that
 * body scroll can never avoid (old editor's known limitation).
 */

// slots: () => [{ page, view, loading }] — owned by the editor, read here.
// rasterize: (page) => Promise<raster> — adapter around createPageRasterizer.
// releasePage: (page) => void — optional; stops a render still running for a
//   page that left the window and frees what the renderer cached for it.
export function createViewportStream({
  scrollEl,
  slots,
  rasterize,
  releasePage = null,
  loadScreens = 2,
  keepScreens = 4,
  fling = 45,
  settleMs = 130,
  // WHY a cap: pdf.js draws in ONE worker, so starting every nearby page at
  // once never finished them sooner. It only queued renders for pages the
  // user may already have scrolled past, and held all their canvases at once.
  // Nearest pages go first; the next start as each one lands.
  maxInFlight = 3,
  onPosition = null, // (currentPageNumber, total) — fires on scroll for the pill
}) {
  let ticking = false;
  let lastTop = 0;
  let settleTimer = null;
  let attached = false;
  let inFlight = 0;
  let pumpQueued = false;

  // Another refresh once a render lands, so the queue keeps moving without a
  // scroll. One per frame at most, however many renders land in it.
  function pump() {
    if (pumpQueued || !attached) return;
    pumpQueued = true;
    requestAnimationFrame(() => { pumpQueued = false; refresh(0); });
  }

  function refresh(velocity = 0) {
    const list = slots();
    if (list.length === 0) return;
    const sc = scrollEl.getBoundingClientRect();
    const loadPad = sc.height * loadScreens;
    const keepPad = sc.height * keepScreens;
    const flinging = velocity > fling;
    const mid = (sc.top + sc.bottom) / 2;

    // READ every position first, THEN change the page. release() swaps an
    // <img> for a placeholder; doing that between two measurements forced the
    // browser to lay the whole stage out again before the next one, once per
    // released page, on every scroll frame of a fling.
    const rects = list.map((slot) => slot.view.getBoundingClientRect());

    const wanted = [];
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      const r = rects[i];
      const near = r.bottom > sc.top - loadPad && r.top < sc.bottom + loadPad;
      const far = r.bottom < sc.top - keepPad || r.top > sc.bottom + keepPad;

      if (far && (slot.page.raster || slot.loading)) {
        // release always — bounds memory even mid-fling. A render still
        // running for a page this far away is stopped too.
        if (releasePage) releasePage(slot.page);
        if (slot.page.raster) slot.release();
      } else if (near && !flinging && !slot.page.raster && !slot.loading) {
        wanted.push({ slot, dist: Math.abs((r.top + r.bottom) / 2 - mid) });
      }
    }

    wanted.sort((a, b) => a.dist - b.dist);
    for (const { slot } of wanted) {
      if (inFlight >= maxInFlight) break;
      inFlight += 1;
      slot.loading = true;          // rasterize only when NOT flinging
      Promise.resolve()
        .then(() => rasterize(slot.page))
        .then((raster) => { if (raster) slot.attach(raster); })
        .catch(() => { /* broken page: it stays a placeholder */ })
        .finally(() => { slot.loading = false; inFlight -= 1; pump(); });
    }
  }

  // SINGLE SOURCE OF TRUTH for "which page is the user looking at" — the last
  // slot whose top has crossed the viewport midline. Zero-based; -1 when empty.
  // WHY it is exported rather than inlined twice: the position pill (below) and
  // app.js's focused-page sharpening must name the SAME page. If they drifted,
  // the pill would say "42 / 340" while page 43 was the one that got the
  // high-resolution raster — a screen that lies about what it is showing.
  //
  // Binary search: pages are stacked top to bottom, so their tops only grow.
  // It measures about log2(n) pages instead of every page above the midline
  // (9 reads instead of up to 444 on a 444-page file), on every scroll frame.
  function currentIndex() {
    const list = slots();
    if (list.length === 0) return -1;
    const mid = scrollEl.getBoundingClientRect().top + scrollEl.clientHeight / 2;
    let lo = 0;
    let hi = list.length - 1;
    let current = 0;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (list[m].view.getBoundingClientRect().top <= mid) { current = m; lo = m + 1; } else { hi = m - 1; }
    }
    return current;
  }

  function reportPosition() {
    if (!onPosition) return;
    const i = currentIndex();
    if (i < 0) return;
    onPosition(i + 1, slots().length);
  }

  function onScroll() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const top = scrollEl.scrollTop;
        const v = Math.abs(top - lastTop);
        lastTop = top;
        refresh(v);                   // gated: skips rasterizing during a fast fling
        reportPosition();
      });
    }
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => refresh(0), settleMs); // catch up once settled
  }

  const onResize = () => refresh(0);

  function attach() {
    if (attached) return;
    attached = true;
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
  }

  function detach() {
    if (!attached) return;
    attached = false;
    scrollEl.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    clearTimeout(settleTimer);
  }

  return { refresh, attach, detach, reportPosition, currentIndex };
}
