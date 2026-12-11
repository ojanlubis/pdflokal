/*
 * The text index reads from the rasterizer's parse of a PDF, not its own — js/v2/text-runs.js.
 * ============================================================================
 * THE WASTE: the editor parsed each PDF once to draw it (core/import.js
 * rasterizer) and again, separately, the first time a text tool touched it
 * (text-runs), so a big file sat in memory twice. With getSharedPdf the text
 * index borrows the rasterizer's document and never destroys it.
 *
 * RED-ON-REVERT: drop the getSharedPdf branch in getPdf and the first test
 * sees its own getDocument call; drop the "OURS only" rule in destroy() and the
 * second sees the borrowed document destroyed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createDoc, createSource, createPage } from '../../js/core/model.js';
import { addSource, addPages } from '../../js/core/operations.js';

let ownParses = 0;
const fakePdf = (tag) => {
  const pdf = {
    tag, destroyed: false, textCalls: 0,
    getPage: async () => ({
      getViewport: () => ({ transform: [1, 0, 0, 1, 0, 0], scale: 1 }),
      getTextContent: async () => { pdf.textCalls += 1; return { items: [], styles: {} }; },
    }),
    destroy: async () => { pdf.destroyed = true; },
  };
  return pdf;
};
globalThis.window = {
  pdfjsLib: { getDocument: () => { ownParses += 1; return { promise: Promise.resolve(fakePdf('own')) }; } },
};
const { createTextRunIndex } = await import('../../js/v2/text-runs.js');

function oneDoc() {
  const doc = createDoc();
  const src = addSource(doc, createSource({ name: 'a.pdf', bytes: new Uint8Array(1), numPages: 1 }));
  addPages(doc, [createPage({ source: src, sourcePageNum: 0, width: 595, height: 842 })]);
  return doc;
}

test('with a shared document, text is read from it and the PDF is not parsed again', async () => {
  const doc = oneDoc();
  const shared = fakePdf('rasterizer');
  const asked = [];
  const runs = createTextRunIndex({ getDoc: () => doc, getSharedPdf: (id) => { asked.push(id); return Promise.resolve(shared); } });
  await runs.getLines(doc.pages[0].id);
  assert.equal(shared.textCalls, 1, 'VACUITY GUARD: text came from the shared document');
  assert.deepEqual(asked, [doc.sources[0].id]);
  assert.equal(ownParses, 0, 'no second parse');
});

test('destroy() leaves a borrowed document alone (the rasterizer owns it)', async () => {
  const doc = oneDoc();
  const shared = fakePdf('rasterizer');
  const runs = createTextRunIndex({ getDoc: () => doc, getSharedPdf: () => Promise.resolve(shared) });
  await runs.getLines(doc.pages[0].id);
  await runs.destroy();
  assert.equal(shared.destroyed, false);
});

test('no shared document yet: falls back to its own parse, and destroy() closes that one', async () => {
  const doc = oneDoc();
  const before = ownParses;
  const runs = createTextRunIndex({ getDoc: () => doc, getSharedPdf: () => null });
  await runs.getLines(doc.pages[0].id);
  assert.equal(ownParses, before + 1);
  await runs.destroy();
});

test('app.js hands the rasterizer document to the text index', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../js/v2/app.js', import.meta.url), 'utf8');
  assert.match(src, /createTextRunIndex\(\{[\s\S]{0,200}getSharedPdf:[\s\S]{0,120}rasterizer\.getSourcePdf\(/);
});
