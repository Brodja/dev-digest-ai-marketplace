// The command lines of the run-plan skill: safety of the checks, stops and usage errors, slices, reference files. The runs
// on whole projects are in run-plan-projects.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { binDir, installed, makeProject, PLUGIN, tempDir, writeFiles } from './helpers/project.mjs';
import { checks, CHECKS, clean, docs, nest, PLAN, PREFLIGHT, shop, SLICE, start } from './helpers/projects.mjs';

const side = { concurrency: true }; // the tests of one group only wait for child processes

describe('files are compared before and after every check', side, () => {
  test('a check that changes files is a FAIL and lists them; the cache of a tool is not a change', async () => {
    const p = shop({}, { 'packages/web/src/page.test.ts': '// pass: shows orders\n// write: src/page.ts\n// write: page.snap\n// write: tsconfig.tsbuildinfo\n' });
    const r = await checks(p, 'full', ['--packages', 'packages/web']);
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /FAIL the check changed 2 files: packages\/web\/page\.snap, packages\/web\/src\/page\.ts/);
    assert.match(r.stdout, /^result: .*changed files in 1 check/m);
  });
  test('a file that was already changed is compared by content, also with CRLF line ends', async () => {
    const p = shop({}, { 'packages/web/src/page.test.ts': '// pass: a\n// write: src/page.ts\n' });
    p.write({ 'packages/web/src/page.ts': 'export {};\r\n// mine\r\n' });
    assert.match((await checks(p, 'full', ['--packages', 'packages/web'])).stdout, /FAIL the check changed 1 file: packages\/web\/src\/page\.ts/);
  });
  test('a §9 script that changes files is a FAIL too', async () => {
    const p = nest({ s9: ['- `npm run docs:check`'] }, { 'package.json': { name: 'order-api', version: '1.0.0', scripts: { 'docs:check': 'node tools/docs.js' } }, 'tools/docs.js': "require('fs').writeFileSync('API.md', 'x');\n" });
    const r = await checks(p, 'full');
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /§9 check FAIL {4}— · npm run docs:check — the check changed 1 file: API\.md/);
  });
  test('the files of an implementer who works in parallel are not blamed on the check', async () => {
    const p = shop({}, { 'packages/api/src/orders.test.ts': "import './orders';\n// pass: a\n// write: ../web/src/page.ts\n" });
    await start(p);
    p.write({ 'packages/api/src/orders.ts': 'export const a = 1;\n' });
    assert.equal((await checks(p, 'related', ['--tasks', 'T1'])).status, 0);
    assert.equal((await checks(p, 'related', ['--files', 'packages/api/src/orders.ts'])).status, 0);
    p.write({ 'packages/web/src/page.ts': 'export const again = 1;\n' });
    assert.equal((await checks(p, 'related', ['--changed'])).status, 1, 'the orchestrator checks alone');
  });
});

describe('nothing is installed, and a failed run is never a pass', side, () => {
  test('a tool that is not installed: NOT RUN, exit 2, node_modules untouched', async () => {
    const p = nest({}, installed([]));
    p.write({ node_modules: null });
    const calls = path.join(tempDir(), 'calls.txt');
    const r = await checks(p, 'baseline', [], { env: { PM_CALLS: calls } });
    assert.equal(r.status, 2, r.all);
    assert.match(r.stdout, /typecheck NOT RUN — typescript is not installed; dependencies are never installed for you/);
    assert.match(r.stdout, /test +NOT RUN — jest is not installed/);
    assert.equal(p.exists('node_modules'), false);
    assert.equal(fs.existsSync(calls), false);
  });
  test('a runner other than Vitest and Jest: exit code only, and the report says so', async () => {
    const p = nest({}, { 'package.json': { name: 'order-api', version: '1.0.0', scripts: { test: 'node tests/all.js' } }, 'tests/all.js': "process.exit(require('fs').existsSync('red') ? 1 : 0);\n" });
    await checks(p, 'baseline');
    assert.match((await checks(p, 'full')).stdout, /test +exit 0 · ok — exit code only \(unknown runner\)[\s\S]*evidence: tests ran in \. \(exit code only\)/);
    p.write({ red: '' });
    const red = await checks(p, 'full');
    assert.equal(red.status, 1);
    assert.match(red.stdout, /NEW {2}test: exit code — exit 1/);
    await checks(p, 'baseline');
    assert.match((await checks(p, 'full')).stdout, /it failed before the run too, so new problems cannot be told from old ones \(0 NEW · 1 OLD\)/);
  });
  test('all tests pass but the runner fails: that is a failure', async () => {
    const p = shop();
    await checks(p, 'baseline');
    const r = await checks(p, 'full', ['--packages', 'packages/web'], { env: { FAKE_RUN_FAILS: '1' } });
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /NEW {2}test: the run failed outside the tests — exit 1/);
  });
  test('tests that ran in the baseline and are gone now are a failure', async () => {
    const p = shop();
    await checks(p, 'baseline');
    p.write({ 'packages/web/src/page.test.ts': null });
    const r = await checks(p, 'full');
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /packages\/web +test +NO TESTS — vitest found no test files \(NEW: it ran in the baseline\)/);
  });
  test('without a baseline every failure is unclassified and the exit code is 1', async () => {
    const r = await checks(shop(), 'full');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /unclassified 1 \(no baseline\)/);
  });
});

describe('preflight stops with a reason', side, () => {
  const blocked = async (p, why, args = [PLAN]) => {
    const r = await p.start(PREFLIGHT, args);
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /^result {2}BLOCKED — /m);
    assert.match(r.stdout, why);
  };
  test('not a git repository, no commits, no plan file, a draft plan', async () => {
    await blocked(makeProject(docs({}), { git: false }), /not a git repository/);
    await blocked(makeProject(docs({}), { commit: false }), /the repository has no commits/);
    await blocked(nest(), /no plan file at docs\/plans\/404-x\.md/, ['docs/plans/404-x.md']);
    await blocked(nest({ status: 'draft' }), /^block {3}plan Status is 'draft'/m);
  });
  test('checks and slice name the same reason with exit 2 outside a repository', async () => {
    const p = makeProject(docs({}), { git: false });
    for (const [s, args] of [[CHECKS, ['baseline', '--plan', PLAN]], [SLICE, [PLAN, '--tasks', 'T1']]]) {
      const r = await p.start(s, args);
      assert.equal(r.status, 2);
      assert.match(r.stderr, /^(checks|slice): not a git repository/);
    }
  });
  test('other changes in the working tree are a question; the plan, the spec and our own state are not', async () => {
    const p = shop();
    p.write({ [PLAN]: `${p.read(PLAN)}\n`, '.run-plan/x/state.json': '{}' });
    p.write({ 'README.md': 'x' });
    const r = await p.start(PREFLIGHT, [PLAN]);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /tree {4}dirty \(1\): README\.md/);
    assert.deepEqual((await start(p, ['--accept-dirty'])).dirtyAtStart.sort(), ['README.md', PLAN]);
    assert.doesNotMatch((await checks(p, 'changed')).stdout, /README/);
  });
  test('usage errors: exit 2 and one line', async () => {
    const p = nest();
    const cases = [
      [PREFLIGHT, []], [PREFLIGHT, [PLAN, '--mode', 'many']], [PREFLIGHT, [PLAN, '--tests', 'maybe']], [PREFLIGHT, [PLAN, '--bogus']], [CHECKS, []], [CHECKS, ['bogus', '--run', 'x']], [CHECKS, ['full']],
      [CHECKS, ['full', '--run', '../x']], [CHECKS, ['related', '--plan', PLAN]], [CHECKS, ['delta', '--run', 'x']], [SLICE, []], [SLICE, [PLAN]], [SLICE, [PLAN, '--tasks', 'T9']],
    ];
    await Promise.all(cases.map(async ([s, args]) => {
      const r = await p.start(s, args);
      assert.equal(r.status, 2, `${s} ${args}: ${r.all}`);
      assert.match(r.stderr, /^(preflight|checks|slice): [^\n]+\n$/, `${s} ${args}`);
    }));
  });
});

describe('slice.mjs --agent', side, () => {
  test('writes .run-plan/<run>/slices/<agent>.md and prints only one line', async () => {
    const p = shop();
    const r = await p.start(SLICE, [PLAN, '--tasks', 'T2', '--agent', 'implementer-B', '--run', 'smoke']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^slice \.run-plan\/smoke\/slices\/implementer-B\.md · [\d.]+ KB · tasks T2 · §12 decisions 0\n$/);
    assert.match(p.read('.run-plan/smoke/slices/implementer-B.md'), /#### T2 — Part T2/);
    assert.equal(p.read('.run-plan/.gitignore'), '*\n');
  });
  test('a side handoff slice names its counts', async () => {
    const p = shop();
    const r = await p.start(SLICE, [PLAN, '--handoff', '--side', '@shop/api', '--agent', 'test-writer-api']);
    assert.match(r.stdout, /test-writer-api\.md · [\d.]+ KB · H 1 of 2 \(packages\/api\) · §12 decisions 0/, r.stderr);
    assert.match(p.read('.run-plan/001/slices/test-writer-api.md'), /Your side: packages\/api/);
  });
  test('without --agent the slice goes to stdout and nothing is written', async () => {
    const p = shop();
    assert.match((await p.start(SLICE, [PLAN, '--handoff'])).stdout, /^# Handoff slice — Plan 001 \(test-writer\)/);
    assert.match((await p.start(SLICE, [PLAN, '--ids', 'AC-2'])).stdout, /^- \*\*AC-2\*\*/);
    assert.equal(p.exists('.run-plan'), false);
  });
  test('an agent name that is a path is refused', async () => {
    const r = await shop().start(SLICE, [PLAN, '--tasks', 'T1', '--agent', '../x']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--agent takes a file name/);
  });
});

describe('reference files of the skills', side, () => {
  /** A `claude` that lists plugins from folders of its own; ours is the folder these tests run from. */
  const claude = (plugins) => binDir({ claude: `console.log(${JSON.stringify(JSON.stringify(plugins))})` });
  const entry = (id, installPath, enabled = true) => ({ id, installPath, enabled, scope: 'project' });
  const standards = () => {
    const home = tempDir('sdd-standards-');
    writeFiles(home, {
      'skills/onion-architecture/SKILL.md': '# Skill\n', 'skills/onion-architecture/layer-map.md': '# Map\n', 'skills/zod/SKILL.md': '# Skill\n', 'skills/zod/references/objects.md': '# Objects\n', 'skills/security/SKILL.md': '', 'skills/security/list.md': '',
    });
    return home;
  };
  const refs = async (list) => {
    const p = shop();
    const r = await p.start(PREFLIGHT, [PLAN], { path: [list] });
    assert.equal(r.status, 0, r.all);
    return { p, line: /^refs +(.*)$/m.exec(r.stdout)[1], state: p.json('.run-plan/001/state.json').refs };
  };

  test('installed plugins: the files of the skills the plan names, without SKILL.md, and the slice points to them', async () => {
    const { p, line, state } = await refs(claude([entry('sdd-engineering@shop-market', PLUGIN), entry('engineering-standards@shop-market', standards()), entry('engineering-standards@old', tempDir(), false)]));
    // two of the missing ones are preloaded by implementer and test-writer: the list comes from the agent files
    assert.equal(line, '2 skills copied to .run-plan/001/refs/ · not installed: engineering-standards:fastify-best-practices, engineering-standards:frontend-architecture, engineering-standards:none-such');
    assert.equal(p.exists('.run-plan/001/refs/sdd-engineering'), false);
    assert.deepEqual(state, { skills: { 'engineering-standards:onion-architecture': 1, 'engineering-standards:zod': 1 }, missing: ['fastify-best-practices', 'frontend-architecture', 'none-such'].map((n) => `engineering-standards:${n}`), skipped: null });
    assert.equal(p.read('.run-plan/001/refs/engineering-standards/zod/references/objects.md'), '# Objects\n');
    assert.equal(p.exists('.run-plan/001/refs/engineering-standards/zod/SKILL.md'), false);
    assert.equal(p.exists('.run-plan/001/refs/engineering-standards/security'), false);
    assert.match((await p.start(SLICE, [PLAN, '--tasks', 'T1'])).stdout, /References of the skills: `\.run-plan\/001\/refs\/engineering-standards\/onion-architecture\/`, `/);
    clean(p);
  });
  test('--plugin-dir, no claude command, strange output: skipped with the reason, the run goes on', async () => {
    assert.match((await refs(claude([entry('engineering-standards@shop-market', standards())]))).line, /^skipped: this plugin runs from a folder \(--plugin-dir\)/);
    assert.match((await refs(binDir({ claude: 'process.exit(127)' }))).line, /^skipped: the claude command is not available/);
    assert.match((await refs(binDir({ claude: "console.log('hello')" }))).line, /^skipped: claude plugin list --json printed something else/);
  });
});
