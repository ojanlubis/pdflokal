/*
 * core/help-topics.js: which "how do I" question a feedback note asks.
 *
 * Every sentence here is ours, written in the way people type on a phone
 * (dropped letters, no capitals, "gmn"). None is copied from real feedback:
 * the repo is public and those notes are users' words.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { matchHelpTopic, HELP_TOPICS } from '../../js/core/help-topics.js';

const cases = [
  // Download, save, and where the file went.
  ['gimana cara download hasilnya', 'unduh'],
  ['cara donlod nya gmn?', 'unduh'],
  ['abis di unduh filenya ke mana ya', 'unduh'],
  ['cara nyimpen pdf yang udah diedit', 'unduh'],
  ['How do I save the file?', 'unduh'],
  // A photo onto the page.
  ['cara tambahin foto ke pdf gimana', 'foto'],
  ['gmn masukin logo?', 'foto'],
  // Size, including making text wider.
  ['cara gedein tulisannya', 'ukuran'],
  ['gimana biar hurufnya lebih kecil', 'ukuran'],
  ['kek mana narik biar teksnya lebar', 'ukuran'],
  // Moving text.
  ['cara mindahin teks ke bawah gimana', 'geser'],
  // Writing on the page.
  ['cara ngisi formulir di sini', 'isi'],
  ['gimana caranya ngetik di pdf', 'isi'],
];

test('each "how do I" note gets its topic', () => {
  for (const [note, want] of cases) {
    assert.equal(matchHelpTopic(note), want, note);
  }
  // Every topic is reachable, or one of them is dead code.
  assert.deepEqual([...new Set(cases.map(([, t]) => t))].sort(), [...HELP_TOPICS].sort());
});

test('a note that asks nothing gets no answer', () => {
  for (const note of [
    'mantap, makasih banyak',
    'downloadnya lama banget',          // a topic word, but not a question
    'tulisannya jadi berantakan',
    'bug',
    '',
    '???',                              // a cue with no topic
  ]) {
    assert.equal(matchHelpTopic(note), null, note);
  }
  assert.equal(matchHelpTopic(null), null);
  assert.equal(matchHelpTopic(42), null);
});

test('a file that is too big is not a text-size question', () => {
  for (const note of [
    'cara kecilin ukuran pdf gimana',
    'filenya terlalu besar, gimana cara ngecilinnya?',
    'gimana biar jadi 200 kb',
    'cara kompres biar kecil',
  ]) {
    assert.equal(matchHelpTopic(note), null, note);
  }
});

test('the earlier topic wins when a note names two', () => {
  // Photo before size: the question is about the photo.
  assert.equal(matchHelpTopic('cara perbesar foto gimana'), 'foto');
  // Size before moving: dragging to make it wider is a size question.
  assert.equal(matchHelpTopic('gimana geser biar teksnya lebar'), 'ukuran');
});
