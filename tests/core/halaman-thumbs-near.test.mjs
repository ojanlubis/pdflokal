/*
 * Halaman draws only the thumbnails near what the user can see — js/v2/page-manager.js.
 * ============================================================================
 * THE WASTE: opening Halaman queued a 150px render of EVERY page, in order, so
 * on a 300-page PDF the tiles on screen waited behind pages far below, and
 * pdf.js decoded every page even when the sheet closed after a glance.
 *
 * Now a tile asks for its picture when an IntersectionObserver (root = the grid,
 * about one screen of margin) says it is near view, and a queued job whose tiles
 * have all scrolled away stands down. This drives the REAL createPageManager
 * with a fake DOM and a fake IntersectionObserver that the test fires by hand.
 * (halaman-thumbs-once.test.mjs covers the no-observer fallback: every tile
 * asks at once, as before.)
 *
 * RED-ON-REVERT: call queueThumb straight from renderTile again and the first
 * test fails on the call count (all 40 pages render).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

class El {
  constructor(isRoot = false) {
    this.isRoot = isRoot;
    this.children = [];
    this.parent = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.className = '';
    this.textContent = '';
    this.hidden = false;
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  get isConnected() {
    let n = this;
    while (n.parent) n = n.parent;
    return n.isRoot === true;
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  append(...xs) { for (const x of xs) if (typeof x !== 'string') this.appendChild(x); }
  set innerHTML(_v) { for (const c of this.children) c.parent = null; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener() {}
  querySelector() { return new El(); }
  focus() {}
}

// One live observer at a time is all page-manager keeps.
let io = null;
globalThis.IntersectionObserver = class {
  constructor(cb, opts) { this.cb = cb; this.opts = opts; this.watched = new Set(); this.dead = false; io = this; }
  observe(el) { this.watched.add(el); }
  unobserve(el) { this.watched.delete(el); }
  disconnect() { this.watched.clear(); this.dead = true; }
};
const fire = (els, isIntersecting) => {
  const entries = els.filter((el) => io.watched.has(el)).map((target) => ({ target, isIntersecting }));
  if (entries.length) io.cb(entries);
};

globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { createElement: () => new El(), activeElement: null };

const { createPageManager } = await import('../../js/v2/page-manager.js');
const { createDoc, createPage, createSource } = await import('../../js/core/model.js');
const { createHistory } = await import('../../js/core/history.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup(pageCount) {
  const doc = createDoc();
  const source = createSource({ name: 'a.pdf', bytes: new Uint8Array(1), numPages: pageCount });
  doc.sources.push(source);
  for (let i = 0; i < pageCount; i++) {
    doc.pages.push(createPage({ source, sourcePageNum: i, width: 595, height: 842 }));
  }
  const sheet = new El();
  sheet.open = false;
  sheet.showModal = () => { sheet.open = true; };
  sheet.close = () => { sheet.open = false; };
  const grid = new El(true);
  const calls = [];
  let active = 0;
  const rasterizer = {
    async rasterizeThumb(page) {
      calls.push(page.id);
      active++;
      await sleep(5);
      active--;
      return { dataUrl: `data:${page.id}`, width: 150, height: 200 };
    },
  };
  const pm = createPageManager({
    sheet, grid, bulkBar: new El(), pickBar: new El(),
    getDoc: () => doc, history: createHistory(),
    getRasterizer: () => rasterizer,
    onDocChanged() {}, onAddFiles() {}, onExtract() {}, toast() {},
  });
  const drain = async () => {
    for (let quiet = 0; quiet < 3;) {
      await sleep(15);
      quiet = active === 0 ? quiet + 1 : 0;
    }
  };
  const thumbs = () => grid.children.filter((c) => c.dataset.pageId).map((t) => t.children[0]);
  return { doc, sheet, grid, calls, pm, drain, thumbs };
}

test('opening Halaman renders only the tiles near view, then the rest as they scroll in', async () => {
  const { doc, calls, pm, drain, thumbs } = setup(40);
  pm.open();
  assert.ok(io && !io.dead, 'VACUITY GUARD: page-manager made an observer');
  await drain();
  assert.equal(calls.length, 0, 'nothing renders before the observer reports a tile near view');

  fire(thumbs().slice(0, 9), true); // first screen
  await drain();
  assert.deepEqual(calls, doc.pages.slice(0, 9).map((p) => p.id), 'only the nine near tiles');
  for (const t of thumbs().slice(0, 9)) assert.match(t.style.backgroundImage, /data:/);

  fire(thumbs().slice(9, 18), true); // scroll down a screen
  await drain();
  assert.equal(calls.length, 18);
  assert.equal(new Set(calls).size, 18, 'each page once');
});

test('a painted tile stops being watched, so scrolling back renders nothing', async () => {
  const { calls, pm, drain, thumbs } = setup(10);
  pm.open();
  fire(thumbs().slice(0, 4), true);
  await drain();
  assert.equal(calls.length, 4);
  for (const t of thumbs().slice(0, 4)) assert.equal(io.watched.has(t), false, 'unobserved once painted');
  fire(thumbs().slice(0, 4), false);
  fire(thumbs().slice(0, 4), true);
  await drain();
  assert.equal(calls.length, 4, 'no second render');
});

test('a queued tile that scrolls away before its turn stands down, and renders when it comes back', async () => {
  const { doc, calls, pm, drain, thumbs } = setup(30);
  pm.open();
  const all = thumbs();
  fire(all.slice(0, 20), true);   // a fast fling: 20 tiles passed by...
  fire(all.slice(3, 20), false);  // ...and 17 of them were gone before the queue reached them
  await drain();
  // Page 0 starts at once (the queue was idle); 1 and 2 were still near.
  assert.deepEqual(calls, doc.pages.slice(0, 3).map((p) => p.id), 'far tiles were skipped');
  for (const t of all.slice(3, 20)) assert.equal(t.style.backgroundImage, undefined, 'still a blank placeholder');

  fire(all.slice(10, 12), true); // the user scrolls back to two of them
  await drain();
  assert.deepEqual(calls.slice(3), [doc.pages[10].id, doc.pages[11].id]);
  for (const t of all.slice(10, 12)) assert.match(t.style.backgroundImage, /data:/);
});

test('a grid rebuild drops the old observer and watches the new tiles', async () => {
  const { sheet, calls, pm, drain, thumbs } = setup(6);
  pm.open();
  const first = io;
  sheet.close();
  pm.open();
  assert.notEqual(io, first, 'a fresh observer per grid build');
  assert.equal(first.dead, true, 'the old one was disconnected');
  fire(thumbs().slice(0, 2), true);
  await drain();
  assert.equal(calls.length, 2);
});
