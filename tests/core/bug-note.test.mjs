// js/core/bug-note.js: which thumbs-down notes get one more question.
// The sentences here are made up for the test, never real feedback notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBareBugNote } from '../../js/core/bug-note.js';

test('a note that only says something is wrong is bare', () => {
  for (const note of ['bug', 'ada bug', 'Bug!!', 'banyak bug nya', 'error', 'eror terus kak',
    'rusak', 'gak bisa', 'tidak berfungsi', 'it is not working', 'the bug']) {
    assert.equal(isBareBugNote(note), true, note);
  }
});

test('a note that says where or what is not bare', () => {
  for (const note of ['ada bug pas edit', 'gak bisa download', 'bugs when i download',
    'tulisannya geser', 'lemot', 'error pas gabung file', 'hurufnya beda dikit']) {
    assert.equal(isBareBugNote(note), false, note);
  }
});

test('no words, praise, and non-strings are never asked about', () => {
  for (const note of ['', '   ', 'bagus', 'mantap banget', 'ok', null, undefined, 42]) {
    assert.equal(isBareBugNote(note), false, String(note));
  }
});

test('a long note is never bare, even if every word is filler', () => {
  assert.equal(isBareBugNote('bug bug bug bug bug bug bug bug bug'), false);
});
