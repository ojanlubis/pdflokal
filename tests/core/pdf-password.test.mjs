/*
 * Opening a PDF that needs a typed password: core/pdf-password.js.
 * ============================================================================
 * Driven with the REAL vendored PDF.js and the real fixture
 * tests/fixtures/nasty/terkunci-user.pdf (user password "rahasia123",
 * scripts/gen-fixture-terkunci-user.mjs), because PDF.js's own handler is the
 * thing that has to accept or refuse a password.
 *
 * RED-ON-REVERT: drop the retry loop in openPdfAskingPassword and the
 * wrong-then-right test fails; make the password enumerable in
 * setSourcePassword and the "never walks out" test fails; drop the password
 * guard in passThroughSource and the export test fails.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  openPdfAskingPassword, pdfOpenArgs, setSourcePassword, sourceOpenArgs, isPasswordError,
} from '../../js/core/pdf-password.js';
import { createDoc, createSource, createPage } from '../../js/core/model.js';
import { addSource, addPages } from '../../js/core/operations.js';
import { passThroughSource } from '../../js/core/export.js';
import { serializeDoc } from '../../js/core/saved-docs.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const loadUmd = (p) => {
  const module = { exports: {} };
  new Function('module', 'exports', 'self', 'window', 'global', 'define',
    fs.readFileSync(path.join(root, p), 'utf8'))(module, module.exports, globalThis, undefined, globalThis, undefined);
  return module.exports;
};
globalThis.pdfjsWorker = loadUmd('js/vendor/pdf.worker.min.js');
const pdfjs = loadUmd('js/vendor/pdf.min.js');
const quiet = { getDocument: (args) => pdfjs.getDocument({ ...args, disableFontFace: true, isEvalSupported: false, verbosity: 0 }) };

const LOCKED = new Uint8Array(fs.readFileSync(path.join(root, 'tests/fixtures/nasty/terkunci-user.pdf')));
const RIGHT = 'rahasia123';

test('known-positive: the fixture really needs a password (PDF.js refuses it bare)', async () => {
  await assert.rejects(quiet.getDocument({ data: LOCKED.slice() }).promise, (err) => isPasswordError(err));
});

test('the right password opens it, and the password comes back for later re-opens', async () => {
  const asks = [];
  const { pdf, password } = await openPdfAskingPassword(quiet, LOCKED, {
    askPassword: async (info) => { asks.push(info); return RIGHT; },
  });
  try {
    assert.equal(pdf.numPages, 1);
    assert.equal(password, RIGHT);
    assert.deepEqual(asks, [{ wrong: false }]);
  } finally { await pdf.destroy(); }
});

test('a wrong password asks again, saying it was wrong, then the right one opens', async () => {
  const typed = ['salah', RIGHT];
  const asks = [];
  const { pdf, password } = await openPdfAskingPassword(quiet, LOCKED, {
    askPassword: async (info) => { asks.push(info); return typed.shift(); },
  });
  try {
    assert.equal(password, RIGHT);
    assert.deepEqual(asks, [{ wrong: false }, { wrong: true }]);
  } finally { await pdf.destroy(); }
});

test('giving up rethrows the ORIGINAL PasswordException (the "dikunci sandi" path stays as it was)', async () => {
  let n = 0;
  await assert.rejects(
    openPdfAskingPassword(quiet, LOCKED, { askPassword: async () => (n++ === 0 ? 'salah' : null) }),
    (err) => isPasswordError(err),
  );
  assert.equal(n, 2);
});

test('no askPassword: a plain open, the PasswordException untouched', async () => {
  await assert.rejects(openPdfAskingPassword(quiet, LOCKED), (err) => isPasswordError(err));
});

test('a file that needs no password never asks', async () => {
  globalThis.PDFLib ??= loadUmd('js/vendor/pdf-lib.min.js');
  const d = await globalThis.PDFLib.PDFDocument.create();
  d.addPage([200, 200]);
  const plain = await d.save();
  let asked = false;
  const { pdf, password } = await openPdfAskingPassword(quiet, plain, { askPassword: async () => { asked = true; return 'x'; } });
  try {
    assert.equal(password, null);
    assert.equal(asked, false);
  } finally { await pdf.destroy(); }
});

test('the caller\'s bytes are never detached by an open', async () => {
  const bytes = LOCKED.slice();
  const { pdf } = await openPdfAskingPassword(quiet, bytes, { askPassword: async () => RIGHT });
  await pdf.destroy();
  assert.equal(bytes.length, LOCKED.length);
});

function lockedDoc() {
  const doc = createDoc();
  const src = addSource(doc, createSource({ name: 'a.pdf', bytes: LOCKED, numPages: 1, encrypted: true }));
  setSourcePassword(src, RIGHT);
  addPages(doc, [createPage({ source: src, sourcePageNum: 0, width: 595, height: 842 })]);
  return { doc, src };
}

test('sourceOpenArgs re-opens a typed-password Source with no second ask', async () => {
  const { src } = lockedDoc();
  const args = sourceOpenArgs(src);
  assert.equal(args.password, RIGHT);
  const pdf = await quiet.getDocument(args).promise;
  assert.equal(pdf.numPages, 1);
  await pdf.destroy();
  assert.deepEqual(Object.keys(pdfOpenArgs(new Uint8Array(1))), ['data'], 'no password key when there is none');
});

test('the password never walks out of the Source: not in its keys, JSON or the saved state', () => {
  const { doc, src } = lockedDoc();
  assert.equal(src.password, RIGHT);
  assert.ok(!Object.keys(src).includes('password'));
  assert.ok(!JSON.stringify(src).includes(RIGHT));
  const { state } = serializeDoc(doc, { name: 'a' });
  assert.ok(!JSON.stringify(state).includes(RIGHT));
});

test('an untouched typed-password file is rebuilt (as pictures), never handed back still locked', () => {
  const { doc } = lockedDoc();
  assert.equal(passThroughSource(doc), null);
  // CONTROL: the same file without a typed password (owner-locked shape) still passes through.
  const plainDoc = createDoc();
  const src = addSource(plainDoc, createSource({ name: 'b.pdf', bytes: LOCKED, numPages: 1, encrypted: true }));
  addPages(plainDoc, [createPage({ source: src, sourcePageNum: 0, width: 595, height: 842 })]);
  assert.equal(passThroughSource(plainDoc), src);
});
