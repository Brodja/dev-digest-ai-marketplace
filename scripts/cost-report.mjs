#!/usr/bin/env node
// What the runs of `claude plugin eval` cost: tokens, API and tool calls, medians, pass rate, and the share of every agent.
//
//   node scripts/cost-report.mjs <output folder>... [--case <name>] [--arm with|without] [--prices <file>] [--json]
//
// An output folder is the --output-dir of an eval run; several folders with the same case are read as more runs of it.
// Tokens come from the session journals, so run the eval with --keep-temp. They are looked for in
// <output folder>/<case>/<arm>-<n>/config/projects (a copy you made), then in the temporary folder the eval kept.
// The parsing of journals belongs to the workflow-retro skill and is imported from it. Nothing of a prompt, an answer
// or a path gets into the report. Exit 0 = report printed, 2 = bad arguments or nothing to read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { addUsage, buildSession, emptyUsage, fmtTok, parseJsonl } from '../plugins/sdd-engineering/skills/workflow-retro/scripts/lib.mjs';

const PRICES = fileURLToPath(new URL('../plugins/sdd-engineering/skills/workflow-retro/scripts/prices.json', import.meta.url));
const SESSION = 'main session';
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const readRecords = (file) => parseJsonl(fs.readFileSync(file, 'utf8')).records;
const sum = (list) => list.reduce((s, x) => s + x, 0);

/** Median and range of the numbers in a list; null when there is none. */
export function spread(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return { median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, min: v[0], max: v.at(-1), n: v.length };
}

function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Usage and calls of one run, from <projects>/<folder>/<session>.jsonl and its subagents. Null without a journal. */
export function readJournals(projects, prices) {
  const files = filesUnder(projects).filter((f) => f.endsWith('.jsonl'));
  const isAgent = (f) => /^agent-.+\.jsonl$/.test(path.basename(f));
  const main = files.filter((f) => !isAgent(f));
  if (!main.length) return null;
  const subs = files.filter(isAgent).map((f) => ({
    agentId: path.basename(f).slice(6, -6), records: readRecords(f), meta: readJson(f.replace(/\.jsonl$/, '.meta.json')),
  }));
  const s = buildSession(main.flatMap(readRecords), subs, { prices });
  const agents = new Map();
  for (const a of [{ ...s.main, type: SESSION, durationMs: s.session.wallMs }, ...s.agents]) {
    const row = agents.get(a.type) ?? { agent: a.type, model: a.model, starts: 0, usage: emptyUsage(), usd: 0, toolCalls: 0, skillCalls: 0, seconds: 0 };
    row.starts++;
    if (a.usage) addUsage(row.usage, a.usage);
    row.usd += a.usd ?? 0;
    row.toolCalls += a.toolCalls ?? 0;
    row.skillCalls += a.tools?.Skill?.calls ?? 0;
    row.seconds += (a.durationMs ?? 0) / 1000;
    agents.set(a.type, row);
  }
  return {
    usage: s.totals.usage, usd: s.totals.usd, unknownModels: s.totals.unknownModels, agents: [...agents.values()],
    toolCalls: sum([...agents.values()].map((a) => a.toolCalls)), withoutTranscript: s.session.withoutTranscript,
  };
}

/** The runs of one output folder as a flat list. */
export function readFolder(folder, prices) {
  const result = readJson(path.join(folder, 'aggregate-result.json'));
  if (!Array.isArray(result?.cases)) return null;
  const runs = [];
  for (const c of result.cases) for (const [arm, list] of Object.entries(c.arms ?? {})) for (const [i, r] of list.entries()) {
    const places = [path.join(folder, c.name, `${arm}-${i + 1}`, 'config', 'projects')];
    if (r.tracePath) places.push(path.join(path.dirname(r.tracePath), '..', 'config', 'projects'));
    runs.push({
      case: c.name, arm, model: c.model ?? null, claudeVersion: result.claudeVersion ?? null, concurrency: result.suite?.concurrency ?? null,
      passed: r.passed === true, score: r.score ?? null, usd: r.costUsd ?? null, judgeUsd: r.judgeCostUsd ?? 0, seconds: r.durationSeconds ?? null,
      error: r.error ? String(r.error).split('\n')[0].slice(0, 80) : null,
      failed: (r.graders ?? []).filter((g) => g.scored !== false && !g.passed).map((g) => g.name),
      journal: places.reduce((found, p) => found ?? readJournals(p, prices), null),
    });
  }
  return { runs, spentUsd: result.costUsd ?? null, partial: result.partial === true };
}

const cacheWrite = (u) => u.cacheWrite5m + u.cacheWrite1h;
const TOKENS = {
  input: (u) => u.input, output: (u) => u.output, cacheRead: (u) => u.cacheRead, cacheWrite, requests: (u) => u.requests,
};
const usageSpread = (usages) => Object.fromEntries(Object.entries(TOKENS).map(([k, of]) => [k, spread(usages.map(of))]));

/** One group per case and arm. A failed run stays in every number: its money was spent too. */
export function summarize(runs) {
  const groups = new Map();
  for (const r of runs) {
    const key = `${r.case}\n${r.arm}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map((list) => {
    const passed = list.filter((r) => r.passed).length;
    const totalUsd = sum(list.map((r) => r.usd ?? 0));
    const journals = list.map((r) => r.journal).filter(Boolean);
    const names = [...new Set(journals.flatMap((j) => j.agents.map((a) => a.agent)))];
    return {
      case: list[0].case, arm: list[0].arm, runs: list, passed, passRate: passed / list.length, score: sum(list.map((r) => r.score ?? 0)) / list.length,
      usd: spread(list.map((r) => r.usd)), seconds: spread(list.map((r) => r.seconds)), totalUsd,
      usdPerSuccess: passed ? totalUsd / passed : null,
      withJournal: journals.length, unknownModels: [...new Set(journals.flatMap((j) => j.unknownModels))],
      tokens: usageSpread(journals.map((j) => j.usage)), toolCalls: spread(journals.map((j) => j.toolCalls)),
      agents: names.map((agent) => {
        const rows = journals.map((j) => j.agents.find((a) => a.agent === agent)).filter(Boolean);
        return {
          agent, inRuns: rows.length, models: [...new Set(rows.map((a) => a.model).filter(Boolean))], usd: spread(rows.map((a) => a.usd)),
          seconds: spread(rows.map((a) => a.seconds)), tokens: usageSpread(rows.map((a) => a.usage)),
          toolCalls: spread(rows.map((a) => a.toolCalls)), skillCalls: spread(rows.map((a) => a.skillCalls)),
        };
      }),
    };
  });
}

const show = (s, format) => (s == null ? '—' : s.min === s.max ? format(s.median) : `${format(s.median)} (${format(s.min)}–${format(s.max)})`);
const usd = (v) => (v == null ? '—' : `$${v.toFixed(v < 0.1 ? 3 : 2)}`);
const secs = (v) => (v == null ? '—' : `${Math.round(v)} s`);
const count = (v) => String(Math.round(v * 10) / 10);
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)];
const tokenCells = (t) => [show(t.input, fmtTok), show(t.output, fmtTok), show(t.cacheRead, fmtTok), show(t.cacheWrite, fmtTok)];

export function formatReport({ groups, prices, versions }) {
  const out = ['# Cost of eval runs', '', `Claude Code ${versions.join(', ') || 'unknown'}. Prices of ${prices._asOf ?? 'an unknown date'}; estimates, not a bill.`, 'Numbers are medians, with the range in brackets.'];
  for (const g of groups) {
    out.push('', `## ${g.case} (${g.arm === 'without' ? 'without the plugin' : 'with the plugin'})`, '');
    out.push(...table(['Run', 'Result', 'Score', 'Cost', 'Judge', 'Time', 'API calls', 'Tool calls', 'Input', 'Output', 'Cache read', 'Cache write', 'What failed'],
      g.runs.map((r, i) => {
        const u = r.journal?.usage;
        const tokens = u ? [u.input, u.output, u.cacheRead, cacheWrite(u)].map(fmtTok) : ['—', '—', '—', '—'];
        return [i + 1, r.passed ? 'passed' : 'failed', r.score == null ? '—' : r.score.toFixed(2), usd(r.usd), usd(r.judgeUsd), secs(r.seconds), u?.requests ?? '—', r.journal?.toolCalls ?? '—',
          ...tokens, [...r.failed, ...(r.error ? [r.error.replaceAll('|', '/')] : [])].join(', ') || '—'];
      })));
    out.push('', `- Pass rate: ${g.passed} of ${g.runs.length}; mean score ${g.score.toFixed(2)}.`);
    out.push(`- Cost: ${show(g.usd, usd)}; time: ${show(g.seconds, secs)}.`);
    out.push(`- All runs together: ${usd(g.totalUsd)}. One successful run: ${g.usdPerSuccess == null ? 'none succeeded' : `${usd(g.usdPerSuccess)} (all runs, the failed ones too, divided by the successful ones)`}.`);
    if (g.withJournal < g.runs.length) out.push(`- Journals were found for ${g.withJournal} of ${g.runs.length} runs; tokens and calls cover only those. Run the eval with --keep-temp.`);
    if (g.unknownModels.length) out.push(`- No price for ${g.unknownModels.join(', ')}: the cost per agent leaves it out.`);
    if (g.withJournal) out.push('', ...table(['Agent', 'Model', 'In runs', 'Cost', 'Time', 'API calls', 'Tool calls', 'Skill calls', 'Input', 'Output', 'Cache read', 'Cache write'],
      g.agents.map((a) => [a.agent, a.models.join(', ') || '—', `${a.inRuns} of ${g.runs.length}`, show(a.usd, usd), show(a.seconds, secs), show(a.tokens.requests, count), show(a.toolCalls, count), show(a.skillCalls, count), ...tokenCells(a.tokens)])));
  }
  return `${out.join('\n')}\n`;
}

function main(argv) {
  let args;
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { case: { type: 'string' }, arm: { type: 'string' }, prices: { type: 'string' }, json: { type: 'boolean' } } });
  } catch (e) { return fail(e.message); }
  const { values, positionals } = args;
  if (!positionals.length) return fail('name at least one output folder of claude plugin eval');
  const prices = readJson(values.prices ?? PRICES);
  if (!prices) return fail(`cannot read the prices in ${values.prices ?? PRICES}`);
  const runs = [];
  for (const folder of positionals) {
    const read = readFolder(folder, prices);
    if (!read) return fail(`no aggregate-result.json with cases in ${folder}`);
    if (read.partial) console.error(`note: ${folder} is a partial result (the run was stopped or hit its limit)`);
    runs.push(...read.runs);
  }
  const wanted = runs.filter((r) => (!values.case || r.case === values.case) && (!values.arm || r.arm === values.arm));
  if (!wanted.length) return fail('no run matches --case and --arm');
  const report = { versions: [...new Set(wanted.map((r) => r.claudeVersion).filter(Boolean))], pricesOf: prices._asOf ?? null, groups: summarize(wanted) };
  process.stdout.write(values.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport({ ...report, prices }));
  return 0;
}

function fail(message) {
  console.error(`cost-report: ${message}`);
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
