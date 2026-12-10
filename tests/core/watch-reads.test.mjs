// The daily watch timed out reading Turso on 2026-12-02, 03, 09, 10 and mailed
// "nggak kebaca" (seat STATE 2026-12-10). A read now retries once on a slow or
// dropped connection, inside one time budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reader, measure } from '../../api/cron/watch.js';

const db = { url: 'x', token: 'y' };
const ok = (rows) => ({ ok: true, rows, cols: [], reason: null });
const bad = (reason) => ({ ok: false, rows: [], cols: [], reason });

test('a timed-out read is retried once and the second answer is used', async () => {
  const calls = [];
  const one = reader(Date.now() + 45000, async (q) => { calls.push(q.timeoutMs); return calls.length === 1 ? bad('timeout') : ok([['7']]); });
  assert.deepEqual(await one(db, 'select 1', []), [['7']]);
  assert.equal(calls.length, 2);
});

test('two timeouts in a row still throw, so the fail-loud email stays', async () => {
  let n = 0;
  const one = reader(Date.now() + 45000, async () => { n += 1; return bad('timeout'); });
  await assert.rejects(one(db, 'select 1', []), /read timeout/);
  assert.equal(n, 2);
});

test('a refused statement is not retried', async () => {
  let n = 0;
  const one = reader(Date.now() + 45000, async () => { n += 1; return bad('sql_SQLITE_ERROR'); });
  await assert.rejects(one(db, 'select 1', []), /read sql_SQLITE_ERROR/);
  assert.equal(n, 1);
});

test('no retry when the budget is nearly spent, and no attempt outlives it', async () => {
  const seen = [];
  const one = reader(Date.now() + 3000, async (q) => { seen.push(q.timeoutMs); return bad('timeout'); });
  await assert.rejects(one(db, 'select 1', []), /read timeout/);
  assert.equal(seen.length, 1);
  assert.ok(seen[0] <= 3000);
});

test('measure: reads the same numbers from the new shapes', async () => {
  process.env.TURSO_EVENTS_URL = 'x'; process.env.TURSO_EVENTS_TOKEN = 'y';
  process.env.TURSO_FEEDBACK_URL = 'x'; process.env.TURSO_FEEDBACK_TOKEN = 'y';
  const now = new Date('2026-12-10T03:00:00Z');
  const one = async (_db, sql) => {
    if (sql.includes('group by d')) return [['2026-12-09', '120', '90']];
    if (sql.includes('telemetry_rejects')) throw new Error('no table');
    if (sql.includes('feature_requests')) throw new Error('no table');
    if (sql.includes('from feedback where note')) return [];
    return [['0', '0']];
  };
  const m = await measure(now, one);
  assert.equal(m.floor.yesterday, 120);
  assert.equal(m.visitorsYesterday, 90);
  assert.equal(m.rejects, null);
  assert.equal(m.feature_requests, null);
  assert.equal(m.a4, 0);
});

test('measure: the 2- and 7-day reads cannot walk the whole event index', async () => {
  const sqls = [];
  await measure(new Date('2026-12-10T03:00:00Z'), async (_db, sql) => { sqls.push(sql); return [['0', '0']]; });
  const byEvent = sqls.filter((q) => /where \+?event\s/.test(q));
  assert.equal(byEvent.length, 3, 'vacuity guard: A1, A2 and A3 reads ran');
  for (const q of byEvent) assert.match(q, /\+event/, 'unary plus keeps the planner on events_ts_idx');
});
