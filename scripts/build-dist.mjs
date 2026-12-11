#!/usr/bin/env node
/*
 * What pdflokal.id serves, built into dist/ at deploy (Vercel's buildCommand).
 *
 * Ojan's call 2026-12-11: no comments in code that reaches the browser, and
 * minified while we are at it. The repo stays the source and still runs as it
 * is (`npx serve`), so developing has no build step; only the deploy has one.
 *
 * - Our own JS (js/ outside js/vendor, and sw.js): esbuild per file, no
 *   bundling, so every import path and every worker URL is unchanged. A
 *   classic script keeps its top-level names (other scripts and inline
 *   handlers call them); a module renames only what it does not export.
 *   Each file gets a public .map with its source inside: the repo is open
 *   source, so the map shows nothing new, and Sentry and DevTools read it.
 * - CSS: minified. HTML: comments dropped, inline scripts and styles
 *   minified, JSON-LD compacted. Markup whitespace is left alone.
 * - Vendor files and everything else: copied as they are.
 * - .vercelignore decides what is not served, as it did before dist/.
 *
 * `--check` re-reads dist/ and fails if a JS file does not parse or still
 * holds a comment other than its sourceMappingURL (CI runs it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import * as acorn from 'acorn';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');

// Never served, whatever .vercelignore says: functions run from api/ at the
// project root, and the rest is tooling. scripts/ is listed here and not in
// .vercelignore because the deploy needs this file uploaded to run it.
const NEVER = new Set(['.git', 'node_modules', 'dist', 'api', 'scripts', 'vercel.json', 'package.json', 'package-lock.json',
  'tests', 'review-shots', 'test-results', 'playwright-report']);

// .vercelignore, the subset of gitignore syntax it uses: `/` anchors to the
// root, `*` is any run within one segment, `!` re-includes, last match wins.
function ignoreRules() {
  const lines = fs.readFileSync(path.join(ROOT, '.vercelignore'), 'utf8').split('\n')
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  return lines.map((l) => {
    const keep = l.startsWith('!');
    const pat = (keep ? l.slice(1) : l).replace(/^\//, '').replace(/\/$/, '');
    const re = new RegExp(`^${pat.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}(/.*)?$`);
    return { keep, re };
  });
}

// tests/fixtures/sample-2pages.pdf is the one test file .vercelignore serves
// (the lab pages fetch it), so tests/ is walked only for what it re-includes.
function served(rel, rules) {
  const top = rel.split('/')[0];
  if (top.startsWith('.') || (NEVER.has(top) && top !== 'tests')) return false;
  let out = top !== 'tests';
  for (const r of rules) if (r.re.test(rel)) out = r.keep;
  return out;
}

function walk(dir, rules, acc = []) {
  for (const ent of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      const top = rel.split('/')[0];
      if (top.startsWith('.') || (NEVER.has(top) && top !== 'tests')) continue;
      walk(rel, rules, acc);
    } else if (served(rel, rules)) acc.push(rel);
  }
  return acc;
}

const isOwnJs = (rel) => rel.endsWith('.js') && (rel === 'sw.js' || (rel.startsWith('js/') && !rel.startsWith('js/vendor/')));

async function minifyJs(rel, code) {
  const name = path.basename(rel);
  const r = await transform(code, { minify: true, sourcemap: 'external', sourcefile: name, legalComments: 'none', charset: 'utf8' });
  return { code: `${r.code}//# sourceMappingURL=${name}.map\n`, map: r.map };
}

const minifyCss = async (code) => (await transform(code, { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8' })).code;

// One left-to-right scan: whichever starts first, a comment, a script or a
// style, is the token. A comment that mentions "<script>" stays a comment,
// and a "<!--" inside a script stays script.
const HTML_TOKEN = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi;

async function cleanScript(attrs, body) {
  const type = (attrs.match(/\btype=["']?([^"'\s>]+)/i) || [])[1];
  if (!body.trim()) return `<script${attrs}>${body}</script>`;
  if (type === 'application/ld+json') return `<script${attrs}>${JSON.stringify(JSON.parse(body))}</script>`;
  if (type && type !== 'module' && type !== 'text/javascript') return `<script${attrs}>${body}</script>`;
  const r = await transform(body, { minify: true, legalComments: 'none', charset: 'utf8' });
  return `<script${attrs}>${r.code.trim()}</script>`;
}

async function cleanHtml(html) {
  const out = [];
  let at = 0;
  for (const m of html.matchAll(HTML_TOKEN)) {
    out.push(html.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[0].startsWith('<!--')) continue;
    if (m[2] !== undefined) out.push(await cleanScript(m[1], m[2]));
    else out.push(`<style${m[3]}>${(await minifyCss(m[4])).trim()}</style>`);
  }
  out.push(html.slice(at));
  return out.join('');
}

async function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = walk('', ignoreRules());
  const stats = { js: [0, 0], css: [0, 0], html: [0, 0], copied: 0 };
  for (const rel of files) {
    const src = path.join(ROOT, rel);
    const dst = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (isOwnJs(rel)) {
      const code = fs.readFileSync(src, 'utf8');
      const r = await minifyJs(rel, code);
      fs.writeFileSync(dst, r.code); fs.writeFileSync(`${dst}.map`, r.map);
      stats.js[0] += code.length; stats.js[1] += r.code.length;
    } else if (rel.endsWith('.css')) {
      const code = fs.readFileSync(src, 'utf8'); const min = await minifyCss(code);
      fs.writeFileSync(dst, min); stats.css[0] += code.length; stats.css[1] += min.length;
    } else if (rel.endsWith('.html')) {
      const code = fs.readFileSync(src, 'utf8'); const min = await cleanHtml(code);
      fs.writeFileSync(dst, min); stats.html[0] += code.length; stats.html[1] += min.length;
    } else { fs.copyFileSync(src, dst); stats.copied += 1; }
  }
  const kb = ([a, b]) => `${Math.round(a / 1024)} → ${Math.round(b / 1024)} KB`;
  console.log(`dist/: ${files.length} files · js ${kb(stats.js)} · css ${kb(stats.css)} · html ${kb(stats.html)} · ${stats.copied} copied`);
}

// Every JS file in dist/ that we minified must parse, and the only comment
// left in it is its sourceMappingURL.
function check() {
  const bad = [];
  let n = 0;
  for (const rel of walk('', ignoreRules()).filter(isOwnJs)) {
    const code = fs.readFileSync(path.join(OUT, rel), 'utf8');
    const comments = [];
    const opts = { ecmaVersion: 'latest', onComment: comments, allowHashBang: true };
    try { acorn.parse(code, { ...opts, sourceType: 'module' }); } catch {
      comments.length = 0;
      try { acorn.parse(code, { ...opts, sourceType: 'script' }); } catch (e) { bad.push(`${rel}: does not parse (${e.message})`); continue; }
    }
    const extra = comments.filter((c) => !/^# sourceMappingURL=/.test(c.value));
    if (extra.length) bad.push(`${rel}: ${extra.length} comment(s) left`);
    if (!fs.existsSync(path.join(OUT, `${rel}.map`))) bad.push(`${rel}: no .map`);
    n += 1;
  }
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  console.log(`dist/ check: ${n} JS files parse, no comments left, each has a map`);
}

if (process.argv.includes('--check')) check(); else await build();
