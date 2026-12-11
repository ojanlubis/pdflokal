import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTools, usedToolOf, drawArm, parseState, serializeState, MAX_BUTTONS } from '../../js/core/aware-card.js';

test('one page: sign, merge, compress, to image', () => {
  assert.deepEqual(pickTools(1), ['ttd', 'gabung', 'kompres', 'gambar']);
});

test('more than one page: arrange, split, merge, compress', () => {
  assert.deepEqual(pickTools(2), ['halaman', 'pisah', 'gabung', 'kompres']);
  assert.deepEqual(pickTools(300), ['halaman', 'pisah', 'gabung', 'kompres']);
});

test('a tool this browser used is skipped and the next unknown one moves up', () => {
  assert.deepEqual(pickTools(5, new Set(['gabung'])), ['halaman', 'pisah', 'kompres', 'ttd']);
  assert.deepEqual(pickTools(1, new Set(['ttd', 'kompres'])), ['gabung', 'gambar', 'halaman', 'pisah']);
});

test('never more than four, and nothing left to tell means no card', () => {
  assert.ok(pickTools(1).length <= MAX_BUTTONS);
  const all = new Set(['halaman', 'pisah', 'gabung', 'kompres', 'ttd', 'gambar']);
  assert.deepEqual(pickTools(3, all), []);
  assert.deepEqual(pickTools(3, new Set([...all].slice(1))), ['halaman']);
});

test('used tools are read off the existing telemetry events', () => {
  assert.equal(usedToolOf('tool_use', { tool: 'ttd', action: 'signature' }), 'ttd');
  assert.equal(usedToolOf('tool_use', { tool: 'ttd', action: 'arm' }), 'ttd');
  assert.equal(usedToolOf('tool_use', { tool: 'gabung', action: 'merge' }), 'gabung');
  assert.equal(usedToolOf('tool_use', { tool: 'halaman', action: 'extract' }), 'pisah');
  assert.equal(usedToolOf('tool_use', { tool: 'halaman', action: 'pages_open' }), 'halaman');
  assert.equal(usedToolOf('extract_export', { pages: '1' }), 'pisah');
  assert.equal(usedToolOf('export', { format: 'pdf', size: 'kompres' }), 'kompres');
  assert.equal(usedToolOf('export', { format: 'jpg', size: 'asli' }), 'gambar');
  assert.equal(usedToolOf('export', { format: 'pdf', size: 'asli' }), null);
  assert.equal(usedToolOf('tool_use', { tool: 'teks', action: 'text' }), null);
  assert.equal(usedToolOf('doc_open', {}), null);
});

test('the arm is a fair coin', () => {
  assert.equal(drawArm(() => 0.49), 'card');
  assert.equal(drawArm(() => 0.5), 'holdout');
});

test('stored state round-trips, and garbage reads as a fresh browser', () => {
  const s = parseState(serializeState({ arm: 'card', answered: true, used: new Set(['gabung']) }));
  assert.equal(s.arm, 'card');
  assert.equal(s.answered, true);
  assert.deepEqual([...s.used], ['gabung']);
  for (const raw of [null, '', 'x', '[]', '{"arm":"evil","used":["__proto__",1,"pisah"]}']) {
    const f = parseState(raw);
    assert.equal(f.arm, null);
    assert.equal(f.answered, false);
    assert.ok([...f.used].every((k) => k === 'pisah'));
  }
});
