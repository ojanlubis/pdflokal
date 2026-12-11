/*
 * export-locked-picture.test.mjs — an EDITED locked PDF downloads, as pictures.
 * ============================================================================
 * THE HARM (2026-12-11). A PDF locked with the standard security handler opens
 * here (PDF.js decrypts it to show it), but pdf-lib has no decrypt path, so
 * every rebuild threw at PDFDocument.load. Someone who edited such a file did
 * the work and lost it at Unduh. core/export.js now draws each locked page as
 * a picture the browser edge makes (deps.rasterizeLockedPage) and paints the
 * user's objects over it as on any page.
 *
 * The rasterizer is a stub here (node has no canvas): it hands back a real
 * JPEG and records what it was asked for. What these tests own is the EXPORT's
 * side of the contract: which pages are pictures, at what size, turned how,
 * with the user's objects on top, and that without a rasterizer the old honest
 * refusal stands. The browser half (PDF.js really drawing the page) is
 * tests/pdf-terkunci.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as model from '../../js/core/model.js';
import * as ops from '../../js/core/operations.js';
import { buildPdfBytes } from '../../js/core/export.js';
import { readPageContents } from '../../js/core/redact.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = (rel) => path.join(root, 'tests', 'fixtures', rel);

const loadUmd = (p) => {
  const module = { exports: {} };
  new Function('module', 'exports', 'self', 'window', 'global',
    fs.readFileSync(path.join(root, p), 'utf8'))(module, module.exports, globalThis, undefined, globalThis);
  return module.exports;
};
const PDFLib = loadUmd('js/vendor/pdf-lib.min.js');
const fontkit = loadUmd('js/vendor/fontkit.umd.min.js');

const JPEG = new Uint8Array(fs.readFileSync(FIX('exif-o6-red-blue.jpg')));

// terkunci.pdf: 2 pages, A4, standard security handler, owner-locked.
function lockedDoc() {
  const bytes = new Uint8Array(fs.readFileSync(FIX('nasty/terkunci.pdf')));
  const doc = model.createDoc();
  const source = ops.addSource(doc, model.createSource({
    name: 'terkunci.pdf', bytes, numPages: 2, encrypted: true,
  }));
  const pages = [0, 1].map((i) => model.createPage({ source, sourcePageNum: i, width: 595, height: 842 }));
  ops.addPages(doc, pages);
  return { doc, source, pages, bytes };
}

function stubRasterizer(width = 595, height = 842) {
  const calls = [];
  return {
    calls,
    rasterizeLockedPage: async (sourceId, pageIndex) => {
      calls.push([sourceId, pageIndex]);
      return { bytes: JPEG, width, height };
    },
  };
}

const tipEx = () => model.createAnnotation('whiteout', { x: 60, y: 80, width: 160, height: 40, color: '#ffffff' });

test('KNOWN-POSITIVE: without a rasterizer an edited locked PDF still refuses, as before', async () => {
  // The control. If this ever passes, pdf-lib learned to decrypt, or the
  // picture path engaged without being asked, and every assertion below
  // would be proving nothing about the new code.
  const { doc, pages } = lockedDoc();
  ops.addAnnotation(doc, pages[0].id, tipEx());
  await assert.rejects(buildPdfBytes(doc, { PDFLib, fontkit }), /encrypt/i);
});

test('an EDITED locked PDF builds: every page is a picture, the Tip-Ex is on top', async () => {
  const { doc, source, pages } = lockedDoc();
  ops.addAnnotation(doc, pages[0].id, tipEx());
  const r = stubRasterizer();

  const out = await buildPdfBytes(doc, { PDFLib, fontkit, rasterizeLockedPage: r.rasterizeLockedPage });

  // Asked for each page once, by source and 0-based page index.
  assert.deepEqual(r.calls, [[source.id, 0], [source.id, 1]]);

  // A normal, loadable, UNENCRYPTED PDF: pdf-lib (no decrypt path) opens it.
  const latin1 = Buffer.from(out).toString('latin1');
  assert.doesNotMatch(latin1, /\/Filter\s*\/Standard/, 'the output still carries the security handler');
  const outDoc = await PDFLib.PDFDocument.load(out);
  assert.equal(outDoc.getPageCount(), 2);

  for (const [i, p] of outDoc.getPages().entries()) {
    const { width, height } = p.getSize();
    assert.equal(Math.round(width), 595, `page ${i + 1} width`);
    assert.equal(Math.round(height), 842, `page ${i + 1} height`);
    // The picture is on the page: an image XObject painted with Do.
    const xobjects = p.node.Resources().lookup(PDFLib.PDFName.of('XObject'), PDFLib.PDFDict);
    assert.ok(xobjects && xobjects.keys().length >= 1, `page ${i + 1} has no image`);
    assert.match(readPageContents(p, PDFLib), /\bDo\b/, `page ${i + 1} never paints its image`);
  }
  // The Tip-Ex reached page 1: a white fill painted AFTER the picture (so on
  // top of it), and nothing was invented on page 2.
  const c1 = readPageContents(outDoc.getPage(0), PDFLib);
  const doAt = c1.search(/\bDo\b/);
  const whiteAt = c1.search(/1 1 1 rg/);
  assert.ok(doAt >= 0 && whiteAt > doAt, 'the Tip-Ex is not painted over the picture');
  assert.match(c1.slice(whiteAt), /\bf\b/, 'the Tip-Ex is never filled');
  assert.doesNotMatch(readPageContents(outDoc.getPage(1), PDFLib), /\brg\b/);
});

test('the picture page keeps the user\'s turn: /Rotate is written as on a copied page', async () => {
  const { doc, pages } = lockedDoc();
  ops.addAnnotation(doc, pages[0].id, tipEx());
  pages[1].rotation = 90;
  const r = stubRasterizer();
  const out = await buildPdfBytes(doc, { PDFLib, fontkit, rasterizeLockedPage: r.rasterizeLockedPage });
  const outDoc = await PDFLib.PDFDocument.load(out);
  assert.equal(outDoc.getPage(0).getRotation().angle, 0);
  assert.equal(outDoc.getPage(1).getRotation().angle, 90);
  // The page box stays the UNROTATED visible box; the turn is metadata.
  const { width, height } = outDoc.getPage(1).getSize();
  assert.deepEqual([Math.round(width), Math.round(height)], [595, 842]);
});

test('a page SUBSET of a locked PDF builds too, and only the kept pages are drawn', async () => {
  // Kelola Halaman's "ambil halaman" and the sheet's page pick hand the export
  // a subset Doc; a subset is never a pass-through, so it used to refuse.
  const { doc, source, pages } = lockedDoc();
  const subset = { sources: doc.sources, pages: [pages[1]], selection: { pageId: null, annotationId: null } };
  const r = stubRasterizer();
  const out = await buildPdfBytes(subset, { PDFLib, fontkit, rasterizeLockedPage: r.rasterizeLockedPage });
  assert.deepEqual(r.calls, [[source.id, 1]]);
  assert.equal((await PDFLib.PDFDocument.load(out)).getPageCount(), 1);
});

test('an UNTOUCHED locked PDF still passes through as itself — the rasterizer is never asked', async () => {
  const { doc, bytes } = lockedDoc();
  const r = stubRasterizer();
  const out = await buildPdfBytes(doc, { PDFLib, fontkit, rasterizeLockedPage: r.rasterizeLockedPage });
  assert.deepEqual(r.calls, []);
  assert.equal(out.length, bytes.length);
  assert.ok(out.every((b, i) => b === bytes[i]), 'the untouched locked file did not come back verbatim');
});

test('an ordinary PDF never takes the picture path, even with a rasterizer injected', async () => {
  const bytes = new Uint8Array(fs.readFileSync(FIX('sample-2pages.pdf')));
  const doc = model.createDoc();
  const source = ops.addSource(doc, model.createSource({ name: 's.pdf', bytes, numPages: 2 }));
  const pages = [0, 1].map((i) => model.createPage({ source, sourcePageNum: i, width: 595, height: 842 }));
  ops.addPages(doc, pages);
  ops.addAnnotation(doc, pages[0].id, tipEx());
  const r = stubRasterizer();
  await buildPdfBytes(doc, { PDFLib, fontkit, rasterizeLockedPage: r.rasterizeLockedPage });
  assert.deepEqual(r.calls, []);
});

test('an empty picture is an error, never a blank page in the user\'s file', async () => {
  const { doc, pages } = lockedDoc();
  ops.addAnnotation(doc, pages[0].id, tipEx());
  await assert.rejects(buildPdfBytes(doc, {
    PDFLib, fontkit, rasterizeLockedPage: async () => ({ bytes: new Uint8Array(0), width: 595, height: 842 }),
  }), /empty/);
});
