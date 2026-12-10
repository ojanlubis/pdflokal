/*
 * PDFLokal — api/cron/watch.js  (THE DAILY WATCH — Vercel Cron, 10:00 WIB)
 * ============================================================================
 * Reads the rail (Turso), evaluates the rail floor + A1-A6 (api/_watch.js),
 * and writes ONE row to `routine_runs` (routine = 'vercel-watch') every day
 * with every finding: the row is the proof it ran, and the cloud routine
 * reads it (routine brief §6.1). It emails Fauzan through tolongingetin ONLY
 * for user feedback (A4), users unhappy at scale (A5), or a dark rail (floor,
 * A1, unreadable); A2, A3, A6 are recorded and never mailed (emailDecision in
 * api/_watch.js, his ruling 2026-10-01). The row's `email` says which way it
 * went: the send outcome, or `skipped: <why>`.
 *
 * Schedule: vercel.json `crons`. Declared in seat STATE.md (shared-scheduler
 * rule 2). KILL SWITCH: set WATCH_DISABLED=1 in Vercel env — the job then
 * records a 'disabled' row and does nothing else. No redeploy of code needed.
 *
 * FAIL LOUD: a rail it cannot read is itself the alarm, never a skipped check.
 * An unreachable Turso, or a refused query, fires 'unreadable' and emails.
 *
 * PRIVACY: counts only in the row. A4's note TEXT goes to his inbox and
 * nowhere else — never into routine_runs, never into a log.
 */
import { cronAuthorized } from '../_cron.js';
import { tursoQuery, tursoWrite, arg } from '../_turso.js';
import { BASELINE_DAYS, floorFromDays, evaluateAlarms, emailDecision, composeEmail, jakartaDay, jakartaMidnight } from '../_watch.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// seat specs/telemetry-alerts.md "Synthetic sessions": excluded from every read.
const MARKER = '00000000-0000-4000-8000-00000000c0de';

const events = () => ({ url: process.env.TURSO_EVENTS_URL, token: process.env.TURSO_EVENTS_TOKEN });
const feedback = () => ({ url: process.env.TURSO_FEEDBACK_URL, token: process.env.TURSO_FEEDBACK_TOKEN });
// The rail stores ts as TEXT; every bound is an explicit-millisecond ISO
// string (STATE: '…30.290Z' < '…30Z' in SQLite, so never bound without ms).
const ago = (now, ms) => new Date(now.getTime() - ms).toISOString();

// TIME BUDGET (2026-12-10). The function has maxDuration 60 s (vercel.json). The
// reads get 45 s from the start, so the fail-loud email (8 s) and the
// routine_runs row still fit after a read that never came back. `events` is
// 1.9M rows: the 28-day baseline alone takes ~8 s on a good morning, and on
// Dec 2, 3, 9 and 10 one read crossed the old fixed 20 s and mailed "nggak kebaca".
export const READS_BUDGET_MS = 45000;
const READ_MS = 25000;        // one attempt's ceiling
const RETRY_MIN_MS = 5000;    // no retry unless this much budget is left
const retriable = (reason) => reason === 'timeout' || reason === 'network' || /^http_5\d\d$/.test(reason);

export function reader(deadlineAt, query = tursoQuery) {
  return async function one(db, sql, args) {
    let reason = 'no_budget';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const left = deadlineAt - Date.now();
      if (left < (attempt ? RETRY_MIN_MS : 1000)) break;
      const r = await query({ ...db, sql, args: args.map(arg), timeoutMs: Math.min(READ_MS, left) });
      if (r.ok) return r.rows;
      reason = r.reason;
      if (!retriable(reason)) break;
    }
    throw new Error(`read ${reason}`);
  };
}

export async function measure(now = new Date(), one = reader(Date.now() + READS_BUDGET_MS)) {
  const ev = events();
  const since29 = jakartaMidnight(new Date(now.getTime() - (BASELINE_DAYS + 1) * DAY_MS));
  const today0 = jakartaMidnight(now);
  const yday0 = jakartaMidnight(new Date(now.getTime() - DAY_MS));

  // Reads run one after another: a parallel burst is a load shape nobody could
  // test against Turso, and one failing read must not leave five scans running
  // while the alarm email goes out. They share the 45 s budget in `one`.
  //
  // `+event` / `+ts`: the unary plus keeps SQLite off events_event_idx, which
  // would walk that event's WHOLE history (ganti_tap alone is thousands a day)
  // instead of the 2- or 7-day window; measured with EXPLAIN QUERY PLAN on the
  // replica 2026-12-10. Unlike `indexed by`, a missing index cannot make it error.
  //
  // One scan over the 28 days gives sessions per day AND yesterday's visitors:
  // the CASE keeps the distinct visitor set to one day, not 29.
  const days = await one(ev,
    `select substr(datetime(ts, '+7 hours'), 1, 10) as d, count(distinct session_id),
            count(distinct case when ts >= ? then visitor_id end)
     from events where ts >= ? and ts < ? and session_id <> ? group by d`,
    [yday0, since29, today0, MARKER]);
  const floor = floorFromDays(new Map(days.map(([d, n]) => [d, Number(n)])), now);
  const visitorsYesterday = Number(days.find(([d]) => d === floor.day)?.[2] ?? 0);

  const [[a1]] = await one(ev,
    `select count(*) from events where +event in ('ganti_tap','ganti_commit') and ts > ?`,
    [ago(now, 2 * DAY_MS)]);
  const [[a2n, a2low]] = await one(ev,
    `select count(*), coalesce(sum(json_extract(props,'$.weight_ratio') in ('lower','much-lower')),0)
     from events where +event = 'visual_oracle' and ts > ?`, [ago(now, 7 * DAY_MS)]);
  const [[a3n, a3twin]] = await one(ev,
    `select count(*), coalesce(sum(json_extract(props,'$.path') = 'twin'),0)
     from events where +event = 'insert' and ts > ?`, [ago(now, 7 * DAY_MS)]);
  const [[a6]] = await one(ev,
    `with s as (
       select session_id,
              sum(event = 'failure' and not (json_extract(props,'$.stage') = 'import'
                  and json_extract(props,'$.reason') in ('encrypted','corrupt'))) as hard_fails,
              sum(event = 'export') as exports,
              sum(event in ('ganti_commit','tool_use')) as work
       from events where ts > ? and session_id <> ? group by session_id)
     select count(*) from s where hard_fails > 0 and exports = 0 and work > 0`,
    [ago(now, DAY_MS), MARKER]);

  // What api/t.js discarded in the last 7 Jakarta days, by reason (api/_rejects.js).
  // TOLERANT ON PURPOSE: the table comes from a migration that may not have run
  // yet, and an unreadable counter must never be reported as an unreadable RAIL
  // (that is the fail-loud email). null = could not read; {} = read, nothing dropped.
  let rejects = null;
  try {
    const rr = await one(ev,
      `select reason, sum(n) from telemetry_rejects where day >= ? group by reason`,
      [jakartaDay(new Date(now.getTime() - 7 * DAY_MS))]);
    rejects = Object.fromEntries(rr.map(([reason, n]) => [reason, Number(n)]));
  } catch { rejects = null; }

  const fb = feedback();
  const notes = await one(fb,
    `select ts, rating, note from feedback where note is not null and ts > ? order by ts desc`,
    [ago(now, DAY_MS)]);
  const [[a5total, a5down]] = await one(fb,
    `select count(*), coalesce(sum(rating = 'down'),0) from feedback where ts > ?`,
    [ago(now, 7 * DAY_MS)]);
  // THE FEATURE VOTE'S IDEAS live in their OWN table, `feature_requests`
  // (scripts/turso-feedback-migration.sql), so A4 and A5 above never see them: no
  // email per idea, no idea inside the thumbs ratio. Counted here, as a number in
  // the row, never emailed. ⚠️ A SEPARATE, FORGIVING READ: until the migration is
  // applied the table does not exist, and that must read as "not counted" (null),
  // never as an unreadable rail, which would email him a false alarm every morning.
  let featureRequests = null;
  try {
    const [[n]] = await one(fb, `select count(*) from feature_requests where ts > ?`, [ago(now, DAY_MS)]);
    featureRequests = Number(n);
  } catch { /* table not there yet */ }

  return {
    floor,
    visitorsYesterday,
    a1: Number(a1),
    a2: { n: Number(a2n), low: Number(a2low) },
    a3: { n: Number(a3n), twin: Number(a3twin) },
    a4: notes.length,
    a5: { total: Number(a5total), down: Number(a5down) },
    a6: Number(a6),
    rejects,
    feature_requests: featureRequests,
    notes,
  };
}

// tolongingetin: the machine's one rail to his inbox (routine brief §8.2).
// A key IS its inbox; there is no recipient field. One email per day at most:
// idem_key is the Jakarta date, so a retried cron cannot send twice.
async function email({ subject, body, day }) {
  const key = process.env.TOLONGINGETIN_KEY;
  if (!key) return 'no-key';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch('https://tolongingetin.id/api/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: subject.slice(0, 200), body: body.slice(0, 10000), idem_key: `pdflokal-watch:${day}` }),
      signal: ctl.signal,
    });
    if (r.ok) {
      const j = await r.json().catch(() => ({}));
      return j?.status === 'duplicate' ? 'duplicate' : 'ok';
    }
    return `http_${r.status}`;
  } catch (err) {
    return err?.name === 'AbortError' ? 'timeout' : 'network';
  } finally {
    clearTimeout(timer);
  }
}

async function record(status, findings, note) {
  const w = await tursoWrite({
    ...events(),
    sql: `insert into routine_runs (routine, status, window_hours, findings, note) values (?, ?, ?, ?, ?)`,
    args: ['vercel-watch', status, 24, JSON.stringify(findings), note].map(arg),
    expected: 1,
  });
  return w.ok ? 'ok' : w.reason;
}

export default async function handler(req, res) {
  if (!cronAuthorized(req)) {
    res.status(401).end();
    return;
  }
  const now = new Date();
  const day = jakartaDay(now);

  if (process.env.WATCH_DISABLED === '1') {
    const rec = await record('disabled', { day }, 'WATCH_DISABLED=1');
    res.status(200).json({ status: 'disabled', record: rec });
    return;
  }

  let m;
  try {
    m = await measure(now);
  } catch (err) {
    // The rail cannot be read. That IS the alarm.
    const reason = String(err?.message ?? 'unknown').slice(0, 60);
    const sent = await email({
      day,
      subject: 'pdflokal: data pengunjung nggak kebaca',
      body: `Pengecekan harian nggak bisa baca database pengunjung. Situsnya mungkin aman, tapi sampai ini beres, nggak ada yang ngawasin pdflokal.\n\nKode error: ${reason}`,
    });
    const rec = await record('fail', { day, error: reason, email: sent, email_for: ['unreadable'] }, 'rail unreadable');
    res.status(500).json({ status: 'fail', error: reason, email: sent, record: rec });
    return;
  }

  const fired = evaluateAlarms(m);
  const { notes, ...numbers } = m;
  const findings = { day, ...numbers, fired: fired.map((f) => f.id) };
  const decision = emailDecision(fired);
  let sent;
  if (decision.send) {
    sent = await email({ day, ...composeEmail(m, fired, notes) });
    findings.email_for = decision.emailFor;
  } else {
    sent = `skipped: ${decision.reason}`;
  }
  findings.email = sent;
  const status = fired.some((f) => f.id === 'floor' || f.id === 'A1') ? 'fail' : fired.length ? 'warn' : 'ok';
  const rec = await record(status, findings, fired.length ? fired.map((f) => f.id).join(',') : 'quiet');
  res.status(200).json({ status, fired: findings.fired, email: sent, record: rec });
}
