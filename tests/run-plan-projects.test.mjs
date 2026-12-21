// preflight.mjs, slice.mjs and checks.mjs of the run-plan skill on whole projects:
//   A  one NestJS package on Jest without a single test, `lint` with --fix, `test:e2e` with a config that does not exist
//   B  a pnpm workspace with two packages on Vitest and a shared one
//   C  a project without package.json
//   D  a workspace whose folders have spaces and capital letters
// The tools are the stand-ins of helpers/project.mjs: nothing is installed and nothing uses the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { installed, makeProject, tempDir } from './helpers/project.mjs';
import { checks, clean, docs, member, nest, PLAN, PREFLIGHT, shop, SLICE, start } from './helpers/projects.mjs';

const RETRO = 'skills/workflow-retro/scripts/retro.mjs';
const side = { concurrency: true }; // the tests of one group only wait for child processes

describe('A: one NestJS package on Jest without tests', side, () => {
  test('preflight asks about the missing tests and shows what cannot run; each answer lets the run start', async () => {
    const p = nest();
    const ask = await p.start(PREFLIGHT, [PLAN]);
    assert.equal(ask.status, 2, ask.all);
    assert.match(ask.stdout, /^decide {2}no tests yet in \. \(jest\): let test-writer add the first ones \(--tests write\), run without tests \(--tests off\), or stop$/m);
    assert.match(ask.stdout, /^checks {2}\. \(npm\) typecheck: tsc --noEmit -p tsconfig\.json · lint: NOT RUN \(would modify files: script lint has --fix\) · format: NOT RUN .* · test: jest · 0 test files$/m);
    assert.match(ask.stdout, /^result {2}NEEDS DECISION/m);
    assert.equal(p.exists('.run-plan'), false, 'nothing is written before the user decides');
    const state = await start(p, ['--tests', 'write']);
    assert.deepEqual([state.format, state.tests, state.packages, state.run], [1, { mode: 'write', packages: { '.': { runner: 'jest', files: 0 } } }, ['.'], { single: ['T1'] }]);
    assert.equal((await start(p, ['--tests=off'])).tests.mode, 'off');
    assert.equal(p.read('.run-plan/.gitignore'), '*\n');
    clean(p);
  });

  test('baseline: "no tests" is not "failed", --fix is NOT RUN with a read-only variant, the broken script is BROKEN', async () => {
    const p = nest();
    const r = await checks(p, 'baseline');
    assert.equal(r.status, 0, r.all);
    assert.match(r.stdout, /^\. +typecheck exit 0 · 0 errors$/m);
    assert.match(r.stdout, /^\. +lint +NOT RUN — would modify files: script lint has --fix\n {2}read-only variant: eslint "\{src,test\}\/\*\*\/\*\.ts"$/m);
    assert.match(r.stdout, /^ {2}read-only variant: prettier --check "src\/\*\*\/\*\.ts"$/m);
    assert.match(r.stdout, /^\. +test +NO TESTS — jest found no test files$/m);
    assert.match(r.stdout, /^\. +test:e2e +BROKEN — points to \.\/test\/jest-e2e\.json, which does not exist; neither a failure nor evidence$/m);
    const b = p.json('.run-plan/001/baseline.json');
    assert.deepEqual(b.packages['.'].test, { state: 'NO TESTS', exit: 0, summary: 'jest found no test files', keys: [] });
    assert.deepEqual(b.broken, [{ pkg: '.', script: 'test:e2e', file: './test/jest-e2e.json' }]);
    clean(p);
  });

  test('without any test the end of the run is INCOMPLETE; the first tests are NEW when they fail and evidence when they pass', async () => {
    const p = nest();
    await start(p, ['--tests', 'write']);
    await checks(p, 'baseline');
    const none = await checks(p, 'full');
    assert.equal(none.status, 0, none.all);
    assert.match(none.stdout, /^evidence: none — the result of this run can only be INCOMPLETE — no automated tests$/m);
    p.write({ 'src/orders/total.spec.ts': "import './total';\n// pass: sums\n// fail: rounds\n" });
    const red = await checks(p, 'full');
    assert.equal(red.status, 1);
    assert.match(red.stdout, /exit 1 · 1 file · 1 passed · 1 failed · 0 skipped \(1 NEW · 0 OLD\)\n {2}NEW {2}src\/orders\/total\.spec\.ts › rounds/);
    p.write({ 'src/orders/total.spec.ts': '// pass: sums\n' });
    const green = await checks(p, 'full');
    assert.equal(green.status, 0, green.all);
    assert.match(green.stdout, /^evidence: tests ran in \. \(1 passed\)$/m);
  });

  test('§9: only the allowlist runs, without a shell; everything else is listed with its reason', async () => {
    const p = nest({
      s9: ['- `npm run lint` · `npm test`', '- `npm run test:e2e`', '- AC-1: `git diff --name-only HEAD -- package-lock.json` prints nothing', '- `npm install left-pad`', '- `npm test && node -e "require(\'fs\').writeFileSync(\'hacked\',\'\')"`', '- `npx cowsay hi`', '- `npm run start`', '- ask the owner'],
    });
    const calls = path.join(tempDir(), 'calls.txt');
    const r = await checks(p, 'full', [], { env: { PM_CALLS: calls } });
    const line = (re) => assert.match(r.stdout, re);
    line(/^§9 check BROKEN {2}— · npm run test:e2e — script test:e2e points to/m);
    line(/^§9 check PASS {4}AC-1 · git diff --name-only HEAD -- package-lock\.json — printed nothing$/m);
    line(/^§9 check NOT RUN — · npm install left-pad — npm install is not a script of package\.json$/m);
    line(/^§9 check NOT RUN — · npm test && node -e .* — not a plain command/m);
    line(/^§9 check NOT RUN — · npx cowsay hi — cowsay is not on the list/m);
    line(/^§9 check NOT RUN — · npm run start — script start is not a check/m);
    line(/^§9 check NOT RUN — · ask the owner — no command the script knows/m);
    assert.equal(p.exists('hacked'), false);
    assert.equal(fs.existsSync(calls), false, 'the package manager was not called at all');
  });

  test('the plan decides which script is the test: baseline and full run test:unit, not the test that needs a database', async () => {
    const scripts = { test: 'node needs-a-database.js', 'test:unit': 'jest' };
    const p = nest({ s9: ['- `npm run test:unit`'] }, { 'package.json': { name: 'order-api', version: '1.0.0', scripts }, 'needs-a-database.js': 'process.exit(1);\n', 'src/a.spec.ts': '// pass: sums\n' });
    const b = await checks(p, 'baseline');
    assert.match(b.stdout, /^\. +test +exit 0 · 1 file · 1 passed/m, b.all);
    const f = await checks(p, 'full');
    assert.equal(f.status, 0, f.all);
    assert.doesNotMatch(f.stdout, /§9 check/);
  });

  test('a script that breaks during the run is a failure; one that was broken before it is not', async () => {
    const p = nest({ s9: ['- `npm run test:e2e`'] }, { 'test/jest-e2e.json': '{}\n' });
    await checks(p, 'baseline');
    p.write({ 'test/jest-e2e.json': null });
    const r = await checks(p, 'full');
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /§9 check FAIL .* it was not broken in the baseline/);
  });
});

describe('B: a pnpm workspace with two packages on Vitest', side, () => {
  test('preflight: packages from the workspace, pnpm by lockfile, parallel groups and one test-writer per package', async () => {
    const p = shop();
    const state = await start(p);
    assert.deepEqual(state.packages, ['packages/api', 'packages/core', 'packages/web']);
    assert.deepEqual([state.parallel, state.run], [true, { A: ['T1'], B: ['T2'] }]);
    assert.deepEqual(state.testSides, { 'packages/api': ['H1'], 'packages/web': ['H2'] });
    assert.deepEqual(state.testWaves, [['packages/api', 'packages/web']]);
    assert.deepEqual(state.tests.packages['packages/api'], { runner: 'vitest', files: 2 });
    clean(p);
  });

  test('baseline, then full: old failures stay OLD, a new test failure and a type error are NEW; pnpm only runs scripts', async () => {
    const p = shop();
    await start(p);
    const calls = path.join(tempDir(), 'calls.txt');
    const base = await checks(p, 'baseline', [], { env: { PM_CALLS: calls } });
    assert.equal(base.status, 0, base.all);
    assert.match(base.stdout, /packages\/api +test +exit 1 · 2 files · 1 passed · 1 failed · 0 skipped — 1 recorded as OLD/);
    assert.deepEqual(p.json('.run-plan/001/baseline.json').packages['packages/api'].test.keys, ['src/mail.test.ts › sends a mail']);
    const same = await checks(p, 'full');
    assert.equal(same.status, 0, same.all);
    assert.match(same.stdout, /^result: NEW 0 · OLD 1 /m);
    assert.match(same.stdout, /packages\/web +lint +NOT FOUND — no lint script/);
    p.write({ 'packages/web/src/page.ts': "// tsc: TS2322 Type 'a' is not assignable to type 'b'.\n", 'packages/web/src/page.test.ts': '// fail: shows orders\n' });
    const bad = await checks(p, 'full');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /NEW {2}src\/page\.ts:1 TS2322 Type 'a' is not assignable/);
    assert.match(bad.stdout, /NEW {2}src\/page\.test\.ts › shows orders/);
    const seen = fs.readFileSync(calls, 'utf8').trim().split('\n');
    assert.ok(seen.length >= 3 && seen.every((c) => c === 'pnpm run typecheck'), seen.join('\n'));
  });

  test('related: the tests of the changed files only, and the type check of the packages that use a changed one', async () => {
    const p = shop({ tasks: [['T1', 'A', 'packages/core/src/', 'AC-1'], ['T2', 'B', 'packages/web/src/**', 'AC-2']] });
    await start(p);
    await checks(p, 'baseline');
    p.write({ 'packages/core/src/sum.ts': 'export const a = 1;\n', 'packages/web/src/page.ts': 'export const b = 1;\n' });
    const one = await checks(p, 'related', ['--tasks', 'T1']);
    assert.equal(one.status, 0, one.all);
    assert.match(one.stdout, /1 changed file \(packages\/core 1\)/);
    assert.match(one.stdout, /packages\/core +test +exit 0 · 1 file · 1 passed/);
    for (const dir of ['api', 'web']) assert.match(one.stdout, new RegExp(`packages/${dir} +typecheck exit 0`));
    assert.doesNotMatch(one.stdout, /packages\/(api|web) +test/);
    const api = await checks(p, 'related', ['--files', 'packages/api/src/orders.ts']);
    assert.match(api.stdout, /packages\/api +test +exit 0 · 1 file · 1 passed/, 'the failing mail test is not related');
    assert.match((await checks(p, 'related', ['--files', 'README.md'])).stdout, /nothing to check/);
  });

  test('owns, changed, snapshot and delta: the bookkeeping of a fix round', async () => {
    const p = shop({}, { 'packages/api/INSIGHTS.md': '# Insights\n' });
    await start(p);
    p.write({ 'packages/api/src/orders.ts': 'export const a = 1;\n', 'packages/api/src/extra.ts': '', 'packages/api/src/new.test.ts': '', 'packages/api/INSIGHTS.md': '# Insights\n- a\n', 'packages/web/INSIGHTS.md': 'new\n' });
    const strict = await checks(p, 'owns', ['--tasks', 'T1']);
    assert.equal(strict.status, 1);
    assert.match(strict.stdout, /owned by T1: packages\/api\/src\/orders\.ts/);
    const loose = await checks(p, 'owns', ['--allow-tests']);
    assert.deepEqual(loose.stdout.trim().split('\n').slice(1).map((l) => l.trim()), ['packages/api/src/extra.ts', 'packages/web/INSIGHTS.md']);
    assert.match((await checks(p, 'snapshot')).stdout, /snapshot 1: 5 changed files hashed/);
    p.write({ 'packages/api/src/orders.ts': 'export const a = 2;\n', 'packages/api/src/extra.ts': null });
    const d = await checks(p, 'delta');
    assert.match(d.stdout, /changed +packages\/api\/src\/orders\.ts/);
    assert.match(d.stdout, /reverted or deleted +packages\/api\/src\/extra\.ts/);
    assert.match((await checks(p, 'changed')).stdout, /changed since [0-9a-f]{7}: 4 files/);
  });

  test('--packages takes a folder or a name; the suites it leaves out are NOT RUN; an unknown one is a usage error', async () => {
    const p = shop();
    const r = await checks(p, 'full', ['--packages', '@shop/web']);
    assert.match(r.stdout, /^checks full · run 001 · packages\/web$/m);
    assert.match(r.stdout, /§9 check NOT RUN — · pnpm -r test — packages\/api is not in this run's --packages/);
    const bad = await checks(p, 'full', ['--packages', 'nope']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown package 'nope' \(known: \., packages\/api \(@shop\/api\)/);
  });

  test('integration tests of §9 run only when the plan or --it asks for them', async () => {
    const p = shop({ s9: ['- `pnpm -C packages/api test:int`'] }, { 'packages/api/package.json': { ...member('@shop/api'), scripts: { ...member('x').scripts, 'test:int': 'node -e 1' } } });
    const off = await checks(p, 'full', ['--packages', 'packages/api']);
    assert.match(off.stdout, /NOT RUN — · pnpm -C packages\/api test:int — integration tests are off in this run — pass --it/);
    assert.equal((await start(p)).it, true);
    assert.match((await checks(p, 'full', ['--packages', 'packages/api'])).stdout, /§9 check INFO {4}— · pnpm -C packages\/api test:int/);
  });

  test('workflow-retro reads what run-plan wrote: groups, packages, check runs, NEW failures', async () => {
    const p = shop();
    await start(p);
    await checks(p, 'baseline');
    p.write({ 'packages/web/src/page.test.ts': '// fail: shows orders\n' });
    await checks(p, 'full');
    const r = await p.start(RETRO, ['--run-plan', '001']);
    assert.equal(r.status, 0, r.all);
    assert.match(r.stdout, /\/run-plan 001:\*\* groups 2 \(parallel\) · packages packages\/api, packages\/core, packages\/web/);
    assert.match(r.stdout, /check runs 2 \(with NEW failures 1, NEW 1\)/);
  });
});

describe('C: a project without package.json', side, () => {
  const files = { 'app/main.py': 'print(1)\n', ...docs({ tasks: [['T1', null, 'app/']], s9: ['- `npm test`', '- `pytest`', '- `git diff --name-only HEAD -- docs` prints nothing'] }) };
  test('preflight says that no check is known and goes on', async () => {
    const p = makeProject(files);
    const r = await p.start(PREFLIGHT, [PLAN]);
    assert.equal(r.status, 0, r.all);
    assert.match(r.stdout, /^warn {4}no package\.json in this project: typecheck, lint and tests are NOT FOUND$/m);
  });
  test('every check is NOT FOUND, nothing is invented; read-only git still runs', async () => {
    const p = makeProject(files);
    const b = await checks(p, 'baseline');
    assert.equal(b.status, 0, b.all);
    assert.deepEqual(b.stdout.match(/NOT FOUND — no package\.json/g).length, 3);
    const f = await checks(p, 'full');
    assert.equal(f.status, 0, f.all);
    assert.match(f.stdout, /NOT RUN — · npm test — no script 'test' in package\.json/);
    assert.match(f.stdout, /NOT RUN — · pytest — pytest is not on the list/);
    assert.match(f.stdout, /PASS {4}— · git diff --name-only HEAD -- docs/);
    assert.match(f.stdout, /^evidence: none/m);
    clean(p);
  });
});

describe('D: spaces and capital letters in every folder', side, () => {
  const make = () => makeProject({
    'package.json': { name: 'shop', version: '1.0.0', workspaces: ['Apps/*'] }, 'yarn.lock': '', 'Apps/Admin UI/package.json': member('@shop/admin'), 'Apps/Admin UI/src/Menu.ts': 'export {};\n', 'Apps/Admin UI/src/Menu.test.ts': '// pass: opens\n',
    ...docs({ tasks: [['T1', null, 'Apps/Admin UI/src/**']], s9: ['- `yarn workspace @shop/admin test`'], handoff: ['- test-writer: **H1** → AC-1 — unit — the menu'] }), ...installed(['vitest', 'typescript']),
  }, { name: 'My Shop (New)' });

  test('preflight → slice → checks work, also from a subfolder and with an absolute plan path', async () => {
    const p = make();
    const from = { cwd: 'Apps/Admin UI/src' };
    assert.equal((await p.start(PREFLIGHT, [path.join(p.root, 'docs', 'plans', '001-totals.md')], from)).status, 0);
    assert.deepEqual(p.json('.run-plan/001/state.json').packages, ['Apps/Admin UI']);
    assert.equal(p.json('.run-plan/001/state.json').plan, PLAN);
    const s = await p.start(SLICE, [PLAN, '--handoff', '--side', 'Apps/Admin UI', '--agent', 'test-writer'], from);
    assert.match(s.stdout, /^slice \.run-plan\/001\/slices\/test-writer\.md · /, s.stderr);
    assert.match(p.read('.run-plan/001/slices/test-writer.md'), /Your side: Apps\/Admin UI — test files only in Apps\/Admin UI\//);
    assert.equal((await checks(p, 'baseline', [], from)).status, 0);
    p.write({ 'Apps/Admin UI/src/Menu.ts': 'export const a = 1;\n' });
    const r = await checks(p, 'related', ['--files', 'Menu.ts'], from);
    assert.equal(r.status, 0, r.all);
    assert.match(r.stdout, /1 changed file \(Apps\/Admin UI 1\)/);
    const f = await checks(p, 'full', [], from);
    assert.equal(f.status, 0, f.all);
    assert.match(f.stdout, /^evidence: tests ran in Apps\/Admin UI \(1 passed\)$/m);
  });
});
