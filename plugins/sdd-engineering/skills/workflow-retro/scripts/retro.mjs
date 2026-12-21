#!/usr/bin/env node
// /workflow-retro: read session journals and/or .run-plan state and print the retro numbers.
// Output: numbers, agent / tool / model names, repo-relative paths and 3-token command labels — never prompt, brief or
// report text. It reads only, with one exception: a project without docs/retros/ledger.md gets that file with its header.
// The row itself is appended by the skill.
//
//   node "${CLAUDE_SKILL_DIR}/scripts/retro.mjs" --session <id|id-prefix|latest|prev> [--run-plan <NNN>] [--since <ISO>] [--until <ISO>]
//   node "${CLAUDE_SKILL_DIR}/scripts/retro.mjs" --run-plan <NNN|run folder>        (state only, no journals)
//   options: --project-dir <dir>  --repo <dir>  --prices <file>  --json
//
// The project is the git repository around the working directory, or --repo. --project-dir defaults to
// <CLAUDE_CONFIG_DIR or ~/.claude>/projects/<path with every non-alphanumeric character replaced by '-'>, for the root
// of the project and then for the working directory: a session may have started in a subfolder. With --run-plan and
// --session, --since defaults to one minute before the run's state.json createdAt.
// Exit 0 = printed · 2 = usage error, no git repository, or nothing found under the given names.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJsonl, buildSession, analyzeRunPlan, groupLogs, packageOfSlug, suggest, formatReport, ledgerRow, LEDGER_HEADER } from './lib.mjs';
import { failuresOf, parseLog } from '../../run-plan/scripts/results.mjs';
import { repoRoot } from '../../../scripts/lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const die = (msg) => {
  console.error(`retro: ${msg}`);
  process.exit(2);
};

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--session' && (argv[i + 1] === undefined || argv[i + 1].startsWith('--'))) o.session = 'latest'; // an empty ${CLAUDE_SESSION_ID}
    else if (/^--(session|run-plan|since|until|project-dir|repo|prices)$/.test(a)) {
      const v = argv[++i];
      if (v === undefined) die(`${a} needs a value`);
      o[a.slice(2)] = v;
    } else die(`unknown argument ${a}`);
  }
  return o;
}

const args = parseArgs(process.argv.slice(2));
if (!args.session && !args['run-plan']) die('usage: retro.mjs --session <id|latest|prev> [--run-plan <NNN>] | --run-plan <NNN> [--json]');

function projectRoot() {
  if (args.repo) return path.resolve(args.repo);
  try {
    return path.resolve(repoRoot());
  } catch (err) {
    return die(err.message);
  }
}
const repo = projectRoot();
const prices = JSON.parse(fs.readFileSync(args.prices ?? path.join(HERE, 'prices.json'), 'utf8'));
const readText = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const time = (v, name) => {
  if (v == null) return undefined;
  const t = Date.parse(v);
  if (Number.isNaN(t)) die(`${name}: not a date: ${v}`);
  return t;
};

// ── .run-plan/<NNN>/ ──────────────────────────────────────────────────────────────────────────
let rp = null;
if (args['run-plan']) {
  const v = args['run-plan'];
  const dir = /[\\/]/.test(v) ? path.resolve(v) : path.join(repo, '.run-plan', v); // a plan number or a run folder
  if (!fs.existsSync(dir)) die(`no run state at ${dir}`);
  const state = readJson(path.join(dir, 'state.json'));
  const baseline = readJson(path.join(dir, 'baseline.json'));
  const logDir = path.join(dir, 'logs');
  const dirs = [...new Set([...Object.keys(baseline?.packages ?? {}), ...(Array.isArray(state?.packages) ? state.packages : [])])];
  const logs = groupLogs(fs.existsSync(logDir) ? fs.readdirSync(logDir) : []).map(({ slug, kind, log, json }) => {
    const text = log ? readText(path.join(logDir, log)) : null;
    const run = parseLog(text) ?? { exit: 0, output: text ?? '' };
    const pkgDir = path.join(repo, packageOfSlug(slug, dirs) ?? '.');
    const report = json ? readJson(path.join(logDir, json)) : null;
    return { name: log ?? json, failures: failuresOf({ kind, exit: run.exit, output: run.output, report, pkgDir }).map((f) => f.key) };
  });
  const snapDir = path.join(dir, 'snapshots');
  const snapshots = fs.existsSync(snapDir) ? fs.readdirSync(snapDir).filter((f) => f.endsWith('.json')) : [];
  const spec = state?.spec ? readText(path.join(repo, state.spec)) : null;
  const plan = state?.plan ? readText(path.join(repo, state.plan)) : null;
  rp = analyzeRunPlan({ state, summary: readText(path.join(dir, 'summary.md')), logs, baseline, snapshots, spec, plan });
}

// ── session journals ──────────────────────────────────────────────────────────────────────────
let s = null;
let sessionId = null;
let windowLabel = '';
if (args.session) {
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'projects');
  const folderOf = (p) => path.join(projects, p.replace(/[^a-zA-Z0-9]/g, '-'));
  const wanted = args['project-dir'] ? [path.resolve(args['project-dir'])] : [...new Set([repo, ...(args.repo ? [] : [process.cwd()])].map(folderOf))];
  const folders = wanted.filter((d) => fs.existsSync(d));
  if (!folders.length) die(`no session folder ${wanted.join(' or ')}`);
  const want = args.session.includes('${') || args.session === '' ? 'latest' : args.session; // an unsubstituted ${CLAUDE_SESSION_ID}
  let projectDir = null;
  let seen = 0;
  for (const dir of folders) {
    const sessions = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => ({ id: f.slice(0, -6), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    seen += sessions.length;
    const matches = sessions.filter((x) => x.id.startsWith(want));
    const pick = want === 'latest' ? sessions[0] : want === 'prev' ? sessions[1] : matches.length === 1 ? matches[0] : null;
    if (!pick) continue;
    projectDir = dir;
    sessionId = pick.id;
    break;
  }
  if (!projectDir) die(`session "${want}" not found or ambiguous in ${folders.join(' or ')} (${seen} sessions)`);

  const subs = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^agent-.+\.jsonl$/.test(e.name)) {
        const agentId = e.name.slice(6, -6);
        subs.push({ agentId, records: parseJsonl(fs.readFileSync(p, 'utf8')).records, meta: readJson(p.replace(/\.jsonl$/, '.meta.json')) });
      }
    }
  };
  walk(path.join(projectDir, sessionId));

  let since = time(args.since, '--since');
  const until = time(args.until, '--until');
  if (since == null && rp?.createdAt) since = Date.parse(rp.createdAt) - 60_000;
  if (since != null || until != null)
    windowLabel = `${since != null ? new Date(since).toISOString().slice(0, 16) : '…'} → ${until != null ? new Date(until).toISOString().slice(0, 16) : '…'}`;
  const main = parseJsonl(fs.readFileSync(path.join(projectDir, `${sessionId}.jsonl`), 'utf8')).records;
  s = buildSession(main, subs, { roots: [repo], since, until, prices });
}

/** The first retrospective of a project creates the ledger; an existing one is never touched. Returns a note or ''. */
function ensureLedger() {
  const file = path.join(repo, 'docs', 'retros', 'ledger.md');
  if (fs.existsSync(file)) return '';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, LEDGER_HEADER, { flag: 'wx' });
    return 'ledger: created docs/retros/ledger.md with its header; the row is still to be appended';
  } catch (err) {
    return `ledger: could not create docs/retros/ledger.md (${err.code ?? err.message})`;
  }
}

const suggestions = suggest(s, rp, prices);
const date = new Date().toISOString().slice(0, 10);
if (args.json) {
  const note = ensureLedger();
  if (note) console.error(note); // stdout stays valid JSON
  console.log(JSON.stringify({ sessionId, session: s, runPlan: rp, suggestions, ledgerRow: ledgerRow({ s, rp, sessionId, date }) }, null, 2));
} else {
  console.log(formatReport({ s, rp, sessionId, suggestions, window: windowLabel }));
  console.log('');
  console.log('**Ledger row** (fill {feature} and {actions}):');
  console.log(ledgerRow({ s, rp, sessionId, date }));
  const note = ensureLedger();
  if (note) console.log(`\n${note}`);
}
