/*
 * resolveTap's cheap reject must never change the answer.
 * ============================================================================
 * core/text-lines.js resolveTap skips a line when the point lies outside the
 * line's FULLY grown box, before running clampedGrowth (a loop over every
 * line). The claim: clamping only shrinks growth, so the skip is exact. This
 * test holds it to that with the pre-change algorithm as a reference, over
 * thousands of random pages and points, including tiny lines (minHit
 * inflation) and touching/overlapping neighbours.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTap } from '../../js/core/text-lines.js';

// The algorithm as it stood before the prefilter (reference only).
function refResolve(lines, x, y, minHit) {
  const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 0;
  const grow = (line) => {
    const gx = Math.max(0, (minHit - line.w) / 2);
    const gy = Math.max(0, (minHit - line.h) / 2);
    let top = gy; let bottom = gy; let left = gx; let right = gx;
    const lx0 = line.x; const lx1 = line.x + line.w; const ly0 = line.y; const ly1 = line.y + line.h;
    for (const m of lines) {
      if (m === line) continue;
      const mx0 = m.x; const mx1 = m.x + m.w; const my0 = m.y; const my1 = m.y + m.h;
      if (overlap(lx0, lx1, mx0, mx1)) {
        if (my1 <= ly0) top = Math.min(top, Math.max(0, (ly0 - my1) / 2));
        else if (my0 >= ly1) bottom = Math.min(bottom, Math.max(0, (my0 - ly1) / 2));
      }
      if (overlap(ly0, ly1, my0, my1)) {
        if (mx1 <= lx0) left = Math.min(left, Math.max(0, (lx0 - mx1) / 2));
        else if (mx0 >= lx1) right = Math.min(right, Math.max(0, (mx0 - lx1) / 2));
      }
    }
    return { top, bottom, left, right };
  };
  let best = null; let bestDist = Infinity; let bestC = Infinity;
  for (const line of lines) {
    const g = grow(line);
    if (x < line.x - g.left || x > line.x + line.w + g.right || y < line.y - g.top || y > line.y + line.h + g.bottom) continue;
    const cx = Math.min(Math.max(x, line.x), line.x + line.w);
    const cy = Math.min(Math.max(y, line.y), line.y + line.h);
    const dist = Math.hypot(x - cx, y - cy);
    const c = Math.hypot(x - (line.x + line.w / 2), y - (line.y + line.h / 2));
    if (dist < bestDist || (dist === bestDist && c < bestC)) { best = line; bestDist = dist; bestC = c; }
  }
  return best;
}

// Deterministic PRNG so a failure reproduces.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

test('the prefilter returns exactly what the full algorithm returns', () => {
  const r = rng(42);
  let hits = 0;
  for (let page = 0; page < 300; page += 1) {
    const n = 1 + Math.floor(r() * 40);
    const lines = Array.from({ length: n }, () => ({
      x: r() * 500, y: r() * 700,
      w: r() < 0.3 ? r() * 8 : 10 + r() * 200, // some lines far below minHit
      h: r() < 0.3 ? r() * 6 : 6 + r() * 14,
    }));
    const minHit = 20 + r() * 30;
    for (let k = 0; k < 40; k += 1) {
      const x = r() * 560 - 30;
      const y = r() * 760 - 30;
      const want = refResolve(lines, x, y, minHit);
      if (want) hits += 1;
      assert.equal(resolveTap(lines, x, y, minHit), want, `page ${page}, point ${k}`);
    }
  }
  assert.ok(hits > 1000, `VACUITY GUARD: enough points landed on a line (${hits})`);
});
