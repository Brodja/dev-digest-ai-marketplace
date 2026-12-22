// scripts/cost-report.mjs on synthetic results and journals of `claude plugin eval`: no model calls.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatReport, readFolder, readJournals, spread, summarize } from '../scripts/cost-report.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/cost-report.mjs', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-report-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const PRICES = {
  _asOf: '2026-01-02',
  'model-big': { input: 10, output: 100, cacheWrite5m: 10, cacheWrite1h: 20, cacheRead: 1 },
  'model-small': { input: 1, output: 10, cacheWrite5m: 1, cacheWrite1h: 2, cacheRead: 0.1 },
};
const PLANNER = 'flow:planner';
const SECRET = 'text-of-the-prompt';

const at = (s) => new Date(Date.UTC(2026, 0, 2, 10, 0, s)).toISOString();
const usage = (input, output, read, write) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write });
const call = (id, name, input = {}) => ({ type: 'tool_use', id, name, input });
const said = (id, s, model, u, ...content) => ({ type: 'assistant', timestamp: at(s), message: { id, model, usage: u, content } });

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
const jsonl = (records) => `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;

/** One session that starts one planner; `skills` = the Skill calls the planner makes. */
function journals(projects, { plannerWrite = 1000, skills = 1, plannerModel = 'model-big' } = {}) {
  const session = path.join(projects, 'some-folder', 'session-1');
  write(`${session}.jsonl`, jsonl([
    { type: 'user', timestamp: at(0), message: { content: SECRET } },
    said('m1', 1, 'model-small', usage(100, 10, 0, 500), { type: 'text', text: SECRET }),
    said('m1', 1, 'model-small', usage(100, 10, 0, 500), call('a1', 'Agent', { subagent_type: PLANNER, prompt: SECRET })), // the same message, written per block
    said('m2', 60, 'model-small', usage(100, 20, 500, 0), { type: 'text', text: 'done' }),
  ]));
  write(path.join(session, 'subagents', 'agent-x1.jsonl'), jsonl([
    { type: 'user', isSidechain: true, timestamp: at(2), message: { content: SECRET } },
    { isSidechain: true, ...said('p1', 10, plannerModel, usage(10, 100, 0, plannerWrite), call('t1', 'Read', { file_path: 'a.ts' }), ...Array.from({ length: skills }, (_, i) => call(`s${i}`, 'Skill', { skill: `rules:${i}` }))) },
    { isSidechain: true, ...said('p2', 40, plannerModel, usage(10, 50, plannerWrite, 0), { type: 'text', text: 'plan ready' }) },
  ]));
  write(path.join(session, 'subagents', 'agent-x1.meta.json'), JSON.stringify({ agentType: PLANNER, toolUseId: 'a1' }));
}

const grader = (name, passed, extra = {}) => ({ name, passed, scored: true, ...extra });
const run = (extra = {}) => ({ score: 1, passed: true, costUsd: 1, judgeCostUsd: 0, durationSeconds: 60, error: null, graders: [grader('plan-exists', true)], ...extra });
function result(folder, arms, extra = {}) {
  write(path.join(folder, 'aggregate-result.json'), JSON.stringify({
    schemaVersion: 1, claudeVersion: '9.9.9', costUsd: 3, partial: false, suite: { concurrency: 1 }, cases: [{ name: 'plan-it', model: 'model-small', arms }], ...extra,
  }));
}

describe('spread', () => {
  test('median of an odd and an even list, with the range; anything that is not a number is left out', () => {
    assert.deepEqual(spread([3, 1, 2]), { median: 2, min: 1, max: 3, n: 3 });
    assert.deepEqual(spread([4, 1, 2, 3]), { median: 2.5, min: 1, max: 4, n: 4 });
    assert.deepEqual(spread([null, 5, undefined, NaN]), { median: 5, min: 5, max: 5, n: 1 });
    assert.equal(spread([null]), null);
  });
});

describe('readJournals', () => {
  test('tokens, calls and cost of the session and of every agent; a message written twice counts once', () => {
    const dir = path.join(root, 'one');
    journals(dir, { skills: 2 });
    const j = readJournals(dir, PRICES);
    assert.deepEqual(j.agents.map((a) => [a.agent, a.model, a.starts, a.usage.requests, a.toolCalls, a.skillCalls]), [['main session', 'model-small', 1, 2, 1, 0], [PLANNER, 'model-big', 1, 2, 3, 2]]);
    assert.equal(j.usage.requests, 4);
    assert.equal(j.usage.input, 220);
    assert.equal(j.usage.output, 180);
    assert.equal(j.usage.cacheRead, 1500);
    assert.equal(j.usage.cacheWrite5m, 1500);
    assert.equal(j.toolCalls, 4);
    // session: 200×1 + 30×10 + 500×0.1 + 500×1; planner: 20×10 + 150×100 + 1000×1 + 1000×10 (per million)
    assert.ok(Math.abs(j.agents[0].usd - 1050e-6) < 1e-12);
    assert.ok(Math.abs(j.agents[1].usd - 26200e-6) < 1e-12);
    assert.ok(Math.abs(j.usd - 27250e-6) < 1e-12);
    assert.equal(j.agents[0].seconds, 60);
    assert.equal(j.agents[1].seconds, 38);
  });
  test('a model without a price is named, not guessed; no journal gives null', () => {
    const dir = path.join(root, 'unknown');
    journals(dir, { plannerModel: 'other' });
    assert.deepEqual(readJournals(dir, PRICES).unknownModels, ['other']);
    assert.equal(readJournals(path.join(root, 'nowhere'), PRICES), null);
  });
});

describe('readFolder and summarize', () => {
  const folder = path.join(root, 'eval');
  const temp = path.join(root, 'kept');
  journals(path.join(folder, 'plan-it', 'with-1', 'config', 'projects'), { plannerWrite: 1000 });
  journals(path.join(temp, 'config', 'projects'), { plannerWrite: 3000 }); // where --keep-temp leaves it
  result(folder, {
    with: [
      run({ costUsd: 1 }),
      run({ costUsd: 3, durationSeconds: 100, tracePath: path.join(temp, 'out', 'trace.jsonl') }),
      run({ costUsd: 2, durationSeconds: 80, passed: false, score: 0.5, error: 'exit 1: stopped | early\nstack', graders: [grader('plan-exists', false), grader('advice', false, { scored: false })] }),
    ],
    without: [run({ costUsd: 0.5, passed: false, score: 0 })],
  });
  const { runs } = readFolder(folder, PRICES);
  const [withPlugin, without] = summarize(runs);

  test('journals come from the copy next to the result, else from the kept temporary folder', () => {
    assert.deepEqual(runs.map((r) => r.journal?.usage.cacheWrite5m ?? null), [1500, 3500, null, null]);
    assert.equal(withPlugin.withJournal, 2);
    assert.equal(withPlugin.tokens.cacheWrite.median, 2500);
  });
  test('a failed run stays in the medians and in the price of a successful one', () => {
    assert.equal(withPlugin.passRate, 2 / 3);
    assert.deepEqual([withPlugin.usd.median, withPlugin.usd.min, withPlugin.usd.max], [2, 1, 3]);
    assert.equal(withPlugin.seconds.median, 80);
    assert.equal(withPlugin.totalUsd, 6);
    assert.equal(withPlugin.usdPerSuccess, 3);
    assert.equal(without.usdPerSuccess, null);
  });
  test('only graders that count are listed as failed', () => {
    assert.deepEqual(runs[2].failed, ['plan-exists']);
    assert.equal(runs[2].error, 'exit 1: stopped | early');
  });
  test('runs of a second folder are added to the same case', () => {
    const more = path.join(root, 'eval-2');
    result(more, { with: [run({ costUsd: 10 })] });
    const [g] = summarize([...runs, ...readFolder(more, PRICES).runs]);
    assert.equal(g.runs.length, 4);
    assert.equal(g.usd.median, 2.5);
  });
  test('the report shows every run, says which have no journal, and carries no text and no path', () => {
    const text = formatReport({ groups: [withPlugin, without], prices: PRICES, versions: ['9.9.9'] });
    assert.match(text, /^\| 3 \| failed \| 0\.50 \| \$2\.00 .*plan-exists, exit 1: stopped \/ early \|$/m);
    assert.match(text, /Pass rate: 2 of 3/);
    assert.match(text, /found for 2 of 3 runs/);
    assert.match(text, /none succeeded/);
    assert.match(text, /^\| flow:planner \| model-big \| 2 of 3 \|/m);
    assert.ok(!text.includes(SECRET));
    assert.ok(!text.includes(root) && !text.includes(path.basename(root)));
  });
});

describe('the command', () => {
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  const folder = path.join(root, 'cli');
  result(folder, { with: [run()], without: [run({ costUsd: 0.25 })] });
  const prices = path.join(root, 'prices.json');
  write(prices, JSON.stringify(PRICES));

  test('--arm and --json; the price date is part of the result', () => {
    const r = cli(folder, '--arm', 'without', '--json', '--prices', prices);
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.pricesOf, '2026-01-02');
    assert.deepEqual(j.groups.map((g) => [g.arm, g.usd.median]), [['without', 0.25]]);
  });
  test('the default prices are those of workflow-retro', () => {
    const r = cli(folder, '--json');
    const own = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../plugins/sdd-engineering/skills/workflow-retro/scripts/prices.json', import.meta.url)), 'utf8'));
    assert.equal(JSON.parse(r.stdout).pricesOf, own._asOf);
  });
  test('nothing to read ends with 2 and a reason', () => {
    for (const [args, reason] of [[[], /name at least one/], [[path.join(root, 'nowhere')], /no aggregate-result\.json/], [[folder, '--case', 'other'], /no run matches/], [[folder, '--prices', path.join(root, 'none.json')], /cannot read the prices/], [['--wat'], /wat/]]) {
      const r = cli(...args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, reason);
    }
  });
});
