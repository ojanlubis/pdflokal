/*
 * Renders nobody will see are STOPPED, not just discarded.
 * ============================================================================
 * core/import.js's renderSeq already makes a superseded render install nothing,
 * but before this change the superseded pdf.js render still ran to the end: a
 * 6x sharpen render the user had zoomed out of, or a page that scrolled far
 * away, kept the phone busy and held a full canvas. These tests prove:
 *   1. a newer rasterize for the same page cancels the older render's task;
 *   2. releasePage (the viewport letting a page go) cancels a running render,
 *      installs nothing, and calls pdf.js cleanup() for the page;
 *   3. the viewport stream starts the NEAREST pages first and never runs more
 *      than maxInFlight renders at once.
 * No timing: renders resolve by hand, in the order each test chooses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPageRasterizer } from '../../js/core/import.js';
import { createDoc } from '../../js/core/model.js';
import { createViewportStream } from '../../js/render/viewport.js';

function controlledRender() {
  const calls = [];
  const render = (page, scale, hooks) => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const call = {
      page, scale, cancelled: false, cleaned: 0,
      resolve: (label) => resolve({ width: 10, height: 20, toDataURL: () => `data:${label}` }),
    };
    // Shaped like pdf.js: a task whose cancel() rejects its promise.
    if (hooks) {
      hooks.task = { cancel() { call.cancelled = true; const e = new Error('x'); e.name = 'RenderingCancelledException'; reject(e); } };
      hooks.pdfPage = { cleanup() { call.cleaned += 1; return true; } };
    }
    calls.push(call);
    return promise;
  };
  return { render, calls };
}
const makePage = (id) => ({ id, sourceId: 's', sourcePageNum: 0, width: 10, height: 20, annotations: [], raster: null });
const rig = () => {
  const { render, calls } = controlledRender();
  return { r: createPageRasterizer(createDoc(), { renderToCanvas: render }), calls };
};

test('a newer rasterize cancels the older render of the same page', async () => {
  const { r, calls } = rig();
  const page = makePage('p1');
  const older = r.rasterize(page, { scale: 6 });
  const newer = r.rasterize(page, { scale: 2 });
  assert.equal(calls[0].cancelled, true, 'the 6x render is stopped, not left to finish');
  assert.equal(await older, null, 'the cancelled caller gets the current raster (none yet), not an error');
  calls[1].resolve('two');
  await newer;
  assert.equal(page.raster.dataUrl, 'data:two');
  assert.equal(page.raster.scale, 2);
});

test('different pages never cancel each other', async () => {
  const { r, calls } = rig();
  const a = r.rasterize(makePage('a'), { scale: 2 });
  const b = r.rasterize(makePage('b'), { scale: 2 });
  assert.equal(calls[0].cancelled, false);
  calls[0].resolve('a'); calls[1].resolve('b');
  await Promise.all([a, b]);
});

test('releasePage stops a running render and installs nothing', async () => {
  const { r, calls } = rig();
  const page = makePage('p1');
  const pending = r.rasterize(page, { scale: 2 });
  r.releasePage(page);
  assert.equal(calls[0].cancelled, true);
  assert.equal(await pending, null);
  assert.equal(page.raster, null);
});

test('releasePage after a render finished drawing still installs nothing', async () => {
  // The render resolves, but the release lands before rasterize reads the
  // result: the renderSeq bump must discard it.
  const { r, calls } = rig();
  const page = makePage('p1');
  const pending = r.rasterize(page, { scale: 2 });
  calls[0].resolve('late');
  r.releasePage(page);
  await pending;
  assert.equal(page.raster, null);
});

test('releasePage frees what pdf.js cached for a drawn page, once', async () => {
  const { r, calls } = rig();
  const page = makePage('p1');
  const pending = r.rasterize(page, { scale: 2 });
  calls[0].resolve('one');
  await pending;
  assert.equal(calls[0].cleaned, 0, 'nothing is freed while the page is still on screen');
  r.releasePage(page);
  assert.equal(calls[0].cleaned, 1);
  r.releasePage(page);
  assert.equal(calls[0].cleaned, 1, 'a second release has nothing left to free');
});

// ---- viewport stream ---------------------------------------------------------
function fakeStage(n, { pageH = 100, viewH = 100 } = {}) {
  let top = 0;
  const scrollEl = {
    clientHeight: viewH,
    get scrollTop() { return top; },
    set scrollTop(v) { top = v; },
    getBoundingClientRect: () => ({ top: 0, bottom: viewH, height: viewH }),
    addEventListener() {}, removeEventListener() {},
  };
  let reads = 0;
  const slots = Array.from({ length: n }, (_, i) => {
    const page = makePage(`p${i}`);
    return {
      page, loading: false,
      view: { getBoundingClientRect: () => { reads += 1; const t = i * pageH - top; return { top: t, bottom: t + pageH }; } },
      attach(raster) { page.raster = raster; },
      release() { page.raster = null; },
    };
  });
  return { scrollEl, slots, reads: () => reads, resetReads: () => { reads = 0; } };
}

test('the stream renders nearest pages first, at most maxInFlight at once', async () => {
  globalThis.requestAnimationFrame = (fn) => setImmediate(fn);
  globalThis.window = globalThis.window || { addEventListener() {}, removeEventListener() {} };
  const st = fakeStage(30);
  st.scrollEl.scrollTop = 1000; // page 10 is on screen
  const asked = [];
  const pending = [];
  const stream = createViewportStream({
    scrollEl: st.scrollEl,
    slots: () => st.slots,
    rasterize: (page) => { asked.push(page.id); return new Promise((res) => pending.push(() => res({ dataUrl: page.id }))); },
    maxInFlight: 2,
  });
  stream.attach();
  stream.refresh(0);
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(asked.slice(0, 1), ['p10'], 'the page on screen is first');
  assert.equal(asked.length, 2, 'only maxInFlight renders start');
  pending.shift()();
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(asked.length, 3, 'a landed render lets the next one start without a scroll');
  stream.detach();
});

test('a page far away has its running render stopped through releasePage', async () => {
  const st = fakeStage(30);
  const released = [];
  const stream = createViewportStream({
    scrollEl: st.scrollEl,
    slots: () => st.slots,
    rasterize: () => new Promise(() => {}),
    releasePage: (page) => released.push(page.id),
    maxInFlight: 10,
  });
  stream.refresh(0);
  assert.ok(st.slots[0].loading);
  st.scrollEl.scrollTop = 2500; // page 0 is now 25 screens away
  stream.refresh(0);
  assert.ok(released.includes('p0'));
});

test('currentIndex finds the page under the midline with a handful of reads', () => {
  const st = fakeStage(444);
  const stream = createViewportStream({ scrollEl: st.scrollEl, slots: () => st.slots, rasterize: async () => null });
  st.scrollEl.scrollTop = 300 * 100 + 10;
  st.resetReads();
  assert.equal(stream.currentIndex(), 300);
  assert.ok(st.reads() <= 10, `binary search, not a walk (${st.reads()} reads)`);
  st.scrollEl.scrollTop = 0;
  assert.equal(stream.currentIndex(), 0);
  st.scrollEl.scrollTop = 443 * 100;
  assert.equal(stream.currentIndex(), 443);
});
