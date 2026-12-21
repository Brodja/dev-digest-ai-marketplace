// plan.mjs of the run-plan skill: §9 checks, Owns, packages and the preflight report. No git, no disk.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  extraChecks, formatPreflight, groupsDisjoint, outsidePackages, ownedBy, ownPackages, ownsMatch, packagesOf, parsePlan, parseSpec, planPackages, preflightReport, uncoveredSuites, untraced,
} from '../plugins/sdd-engineering/skills/run-plan/scripts/plan.mjs';
import { PLAN_REL, planText, SPEC_REL, specText, workspace } from './helpers/plan.mjs';

const project = workspace();
const plan = (text = planText) => parsePlan(text, PLAN_REL, project);
const spec = () => parseSpec(specText);

describe('checks that need the running application', () => {
  test('§9: tagged, curl and browser lines are stack checks and count as manual', () => {
    const { s9 } = plan();
    assert.equal(s9.stack.length, 2);
    assert.match(s9.stack[1], /^manual \(stack\): `curl -s http:\/\/localhost:3001\/orders`/);
  });
  test('a task whose Verify needs the stack gets a warning', () => {
    const p = plan(planText.replace('- **Verify:** `pnpm -C apps/web typecheck`', '- **Verify:** `pnpm -C apps/web typecheck` · `curl -s localhost:3001/orders`'));
    assert.deepEqual([p.tasks[2].stack, p.tasks[0].stack], [true, false]);
    assert.match(preflightReport({ plan: p, spec: spec(), specPath: SPEC_REL }).warnings.join('\n'), /T3 Verify\/Acceptance needs the running application/);
  });
});

describe('§9 checks besides the suites', () => {
  const LOCKS = "git diff --name-only main -- '*package.json' '*pnpm-lock.yaml'";
  const withS9 = (extra, handoff = '') => plan(planText.replace('## 10. Handoff', `${extra}\n\n## 10. Handoff`).replace('- plan-verifier: the spec', `${handoff}\n- plan-verifier: the spec`));
  /** The checks of the lines a test adds: those after the two manual lines of the sample plan. */
  const added = (p) => p.s9.checks.slice(plan().s9.checks.length);

  test('the sample §9 has suites and manual lines only: nothing to run, the manual lines listed', () => {
    assert.deepEqual(plan().s9.checks.map((c) => [c.cmd, c.line, c.skip]), [
      [null, 'manual: open /orders in the browser and take a screenshot', 'a manual check — a person does it'],
      [null, 'manual (stack): `curl -s http://localhost:3001/orders` returns the seeded rows', 'a manual check — a person does it'],
    ]);
  });
  test('a git diff and a script of package.json become checks with what the plan expects of them', () => {
    const p = withS9(`- NFR-1: \`${LOCKS}\` prints nothing\n- \`pnpm -C apps/api run deps\`: 0 errors, ≤ 20 warnings\n- \`git diff --no-index apps/api/a.ts apps/web/a.ts\` prints nothing`);
    assert.deepEqual(added(p).map((c) => [c.cmd, c.expect, c.skip]), [
      [LOCKS, { kind: 'empty' }, null],
      ['pnpm -C apps/api run deps', { kind: 'violations', errors: 0, warnings: 20 }, null],
      ['git diff --no-index apps/api/a.ts apps/web/a.ts', { kind: 'empty' }, null],
    ]);
    assert.deepEqual(added(p)[0].ids, ['NFR-1']);
  });
  test('suites, this run itself (`checks.mjs baseline` / `full`) and bare file names are not checks', () => {
    const p = withS9('- `pnpm -C apps/api typecheck` · `pnpm -C apps/api exec vitest run`\n- Baseline: OLD failures (`checks.mjs baseline`), see `apps/api/INSIGHTS.md`\n- `node "skills/run-plan/scripts/checks.mjs" full --plan p`');
    assert.deepEqual(added(p).map((c) => c.cmd ?? c.line), []);
  });
  test('a package whose suite §9 names is checked even when no task owns it', () => {
    assert.deepEqual(planPackages(plan()), ['apps/api', 'apps/web']);
    const p = withS9('- Contract readers: `pnpm -C tools/worker typecheck` · `pnpm -C tools/worker test`');
    assert.deepEqual(planPackages(p), ['apps/api', 'apps/web', 'tools/worker']);
    assert.deepEqual(preflightReport({ plan: p, spec: spec() }).packages, ['apps/api', 'apps/web', 'tools/worker']);
    assert.deepEqual(added(p), [], 'it runs as a suite, not as a check');
  });
  test('a workspace-wide command stands for the suite of every member that has the script', () => {
    const p = withS9('- `pnpm -r test`');
    assert.deepEqual(p.s9.suites.filter((s) => s.kind === 'test').map((s) => s.pkg), ['apps/api', 'apps/web', 'libs/pricing', 'tools/worker']);
  });
  test('the script that §9 names is the check of its kind, before the usual one; both named: the usual one stays', () => {
    const ws = workspace();
    const two = { ...ws, packages: ws.packages.map((p) => (p.dir === 'apps/web' ? { ...p, scripts: { ...p.scripts, 'test:unit': 'vitest run src' } } : p)) };
    const of = (line) => parsePlan(`## 9. Verification\n- ${line}\n`, PLAN_REL, two).s9;
    const unit = of('`pnpm -C apps/web test:unit`');
    assert.deepEqual([unit.suites, unit.checks], [[{ cmd: 'pnpm -C apps/web test:unit', pkg: 'apps/web', kind: 'test', ids: [] }], []]);
    const both = of('`pnpm -C apps/web test:unit` · `pnpm -C apps/web test`');
    assert.deepEqual([both.suites.map((s) => s.cmd), both.checks.map((c) => c.cmd)], [['pnpm -C apps/web test'], ['pnpm -C apps/web test:unit']]);
  });
  test('a suite that --packages leaves out is NOT RUN with the reason', () => {
    const { suites } = withS9('- NFR-1: `pnpm -C tools/worker test`').s9;
    assert.deepEqual(uncoveredSuites(suites, ['apps/api', 'apps/web', 'tools/worker']), []);
    assert.deepEqual(uncoveredSuites(suites, ['apps/api', 'apps/web']).map((c) => [c.cmd, c.ids, c.skip]), [['pnpm -C tools/worker test', ['NFR-1'], "tools/worker is not in this run's --packages"]]);
  });
  test('a §9 line without a known command is listed with its text, whatever its form', () => {
    const p = withS9([
      '- Boundary (AC-2): the command of the spec with `HEAD` in place of `main...HEAD` prints nothing.', '', 'Stack: the web app on its own port.', '',
      '| What | How |', '|------|-----|', '| types | `pnpm -C apps/api typecheck` |', '| looks | by eye |',
    ].join('\n'));
    assert.deepEqual(added(p).map((c) => [c.cmd, c.line.slice(0, 16), c.ids]), [[null, 'Boundary (AC-2):', ['AC-2']], [null, 'Stack: the web a', []], [null, 'What | How |', []], [null, 'looks | by eye |', []]]);
    assert.ok(added(p).every((c) => /^no command the script knows/.test(c.skip)));
  });
  test('a manual or stack line is listed once, with the bullets under it; its commands never run', () => {
    const p = withS9('- manual (stack): `git status --short` after the refresh:\n  - order 1: one row\n  - `git diff main` is empty\n- open `x` at http://localhost:3000 - `git log`');
    assert.deepEqual(added(p).map((c) => [c.cmd, c.line.slice(0, 14), c.skip]), [
      [null, 'manual (stack)', 'a manual check — a person does it'],
      [null, 'open `x` at ht', 'needs the running stack — a person does it'],
    ]);
  });
  test('nested bullets: the introducing line is not a check, each bullet under it is; a wrapped command is whole', () => {
    const p = withS9('- Gates:\n  - `git diff --name-only\n    main -- docs` prints\n    nothing\n  - ask the owner\n- `cd apps/web && pnpm test` · `CI=1 pnpm -C apps/web test`');
    assert.deepEqual(added(p).map((c) => [c.cmd ?? c.line, c.expect?.kind ?? null, Boolean(c.skip)]), [
      ['git diff --name-only main -- docs', 'empty', false], ['ask the owner', null, true], ['cd apps/web && pnpm test', null, true], ['CI=1 pnpm -C apps/web test', null, true],
    ]);
  });
  test('a command that may not run is listed with the reason, not dropped', () => {
    const p = withS9('- `pnpm -C apps/api db:generate` prints nothing\n- `docker compose ps` lists the db');
    assert.deepEqual(added(p).map((c) => [c.cmd, c.run]), [['pnpm -C apps/api db:generate', null], ['docker compose ps', null]]);
    assert.match(added(p)[0].skip, /script db:generate is not a check/);
    assert.match(added(p)[1].skip, /docker is not on the list/);
  });
  test('a check-type §10 item takes the H number of the §9 line that cites its IDs', () => {
    assert.deepEqual(added(withS9(`- NFR-1: \`${LOCKS}\` prints nothing`, '- test-writer: **H4** NFR-1 · check · §9 command')).map((c) => c.hs), [['H4']]);
  });
  test('a check-type item with a command of its own is a check; one that no §9 line backs is listed without a command', () => {
    const own = withS9('', '- test-writer: **H4** NFR-1 · check · `git diff --name-only main -- docs` prints nothing');
    assert.deepEqual(added(own).map((c) => [c.cmd, c.hs]), [['git diff --name-only main -- docs', ['H4']]]);
    const lost = withS9('', '- test-writer: **H4** NFR-1 · check · §9 command');
    assert.deepEqual(added(lost).map((c) => [c.cmd, c.hs, c.skip]), [[null, ['H4'], 'no §9 command cites NFR-1']]);
  });
  test('an item of another level is not a check item', () => {
    assert.deepEqual(added(withS9('', '- test-writer: **H4** NFR-1 · unit · check the empty state')), []);
  });
  test('without a project no script is known, and nothing runs', () => {
    assert.match(extraChecks(['- `npm test`'])[0].skip, /no script 'test' in package\.json/);
  });
});

describe('owned paths', () => {
  test('file, folder with and without slash, glob', () => {
    assert.ok(ownsMatch('api/src/a.ts', 'api/src/a.ts'));
    assert.ok(ownsMatch('api/src/m/x.ts', 'api/src/m/'));
    assert.ok(ownsMatch('api/src/m/x.ts', 'api/src/m'));
    assert.ok(!ownsMatch('api/src/mx/y.ts', 'api/src/m'));
    assert.ok(ownsMatch('web/app/orders/page.tsx', 'web/app/orders/**'));
    assert.ok(ownsMatch('web/app/orders/x/Y.tsx', 'web/app/orders/**/*.tsx'));
    assert.ok(!ownsMatch('web/app/other/page.tsx', 'web/app/orders/**'));
    assert.ok(ownsMatch('api\\src\\a.ts', './api/src/a.ts'));
  });
  test('a task that generates migrations owns the new ones; untraced lists the rest', () => {
    const { tasks } = plan();
    const changed = ['apps/api/src/orders/route.ts', 'apps/api/src/db/migrations/0009_x.sql', 'apps/api/src/other.ts', 'apps/api/test/orders.test.ts', PLAN_REL];
    assert.deepEqual(ownedBy(changed, [tasks[1]]), ['apps/api/src/db/migrations/0009_x.sql']);
    assert.deepEqual(untraced(changed, tasks, { exclude: [PLAN_REL] }), ['apps/api/src/other.ts', 'apps/api/test/orders.test.ts']);
    assert.deepEqual(untraced(changed, tasks, { exclude: [PLAN_REL], allowTests: true }), ['apps/api/src/other.ts']);
  });
  test('--allow-tests also lets an INSIGHTS.md through that existed before the run, in any folder, and only that', () => {
    const { tasks } = plan();
    const logs = ['INSIGHTS.md', 'apps/web/INSIGHTS.md', 'libs/deep/inside/INSIGHTS.md'];
    const changed = [...logs, 'apps/api/INSIGHTS.md', 'apps/api/src/other.ts'];
    assert.deepEqual(untraced(changed, tasks, { allowTests: true, logs }), ['apps/api/INSIGHTS.md', 'apps/api/src/other.ts']);
    assert.equal(untraced(changed, tasks, { logs }).length, changed.length, 'without --allow-tests every one is untraced');
  });
  test('--allow-tests lets tests of any package through, not its code or config', () => {
    const changed = ['tools/worker/src/run.test.ts', 'tools/worker/src/ci/x.spec.ts', 'tools/worker/src/run.ts', 'tools/worker/vitest.config.ts'];
    assert.deepEqual(untraced(changed, [], { allowTests: true }), ['tools/worker/src/run.ts', 'tools/worker/vitest.config.ts']);
  });
  test('groups: disjoint ok; an overlap or a cross-group dependency is named', () => {
    const { tasks } = plan();
    assert.deepEqual(groupsDisjoint(tasks), { ok: true, conflicts: [] });
    const overlap = tasks.map((t) => (t.id === 'T3' ? { ...t, owns: ['apps/api/src/orders/route.ts'] } : t));
    assert.match(groupsDisjoint(overlap).conflicts[0], /Owns overlap: T1/);
    const dep = tasks.map((t) => (t.id === 'T3' ? { ...t, dependsOn: ['T1'] } : t));
    assert.match(groupsDisjoint(dep).conflicts[0], /T3 \(B\) depends on T1 \(A\)/);
  });
});

describe('packages of a plan', () => {
  test('a shared package adds the packages that depend on it; documents add none', () => {
    assert.deepEqual(packagesOf(['apps/web/src/x.ts', 'docs/z.md', 'README.md'], project), ['apps/web']);
    assert.deepEqual(packagesOf(['libs/pricing/src/y.ts'], project), ['apps/api', 'apps/web', 'libs/pricing']);
    assert.deepEqual(packagesOf(['tools/worker/src/run.ts'], project), ['tools/worker']);
  });
  test('an Owns entry over several packages means all of them; a file outside the members belongs to the root', () => {
    const of = (o) => ownPackages([{ owns: [o] }], project);
    assert.deepEqual(of('apps/**'), ['apps/api', 'apps/web']);
    assert.deepEqual(of('apps/'), ['apps/api', 'apps/web']);
    assert.deepEqual(of('tsconfig.base.json'), ['.']);
    assert.deepEqual(of('docs/'), []);
  });
  test('files above which there is no package.json are reported, not dropped', () => {
    const p = { ...plan(), project: { ...project, packages: project.packages.filter((x) => x.dir !== '.') }, tasks: [{ owns: ['scripts/deploy.py', 'apps/api/src/a.ts', 'docs/x.md'] }] };
    assert.deepEqual(outsidePackages(p), ['scripts/deploy.py']);
  });
});

describe('preflightReport', () => {
  const base = () => ({ plan: plan(), spec: spec(), specPath: SPEC_REL });
  test('approved plan and spec, disjoint groups → OK and parallel', () => {
    const r = preflightReport(base());
    assert.equal(r.result, 'OK');
    assert.deepEqual(r.run, { A: ['T1', 'T2'], B: ['T3'] });
    assert.deepEqual(r.packages, ['apps/api', 'apps/web']);
    assert.deepEqual(r.notCited, []);
    assert.deepEqual(r.blockers, []);
  });
  test('draft plan, draft spec, open marker, wrong ID → BLOCKED with every reason', () => {
    const s = { ...spec(), status: 'draft', specId: 'SPEC-other', clarifications: [{ line: 7, text: 'x' }] };
    const r = preflightReport({ plan: { ...plan(), status: 'draft' }, spec: s, specPath: SPEC_REL });
    assert.equal(r.result, 'BLOCKED');
    assert.equal(r.blockers.length, 4);
  });
  test('a plan without a spec → BLOCKED', () => {
    assert.match(preflightReport({ plan: { ...plan(), specId: null }, spec: null }).blockers[0], /names no spec/);
  });
  test('dirty tree → DECISION; --accept-dirty → OK', () => {
    const r = preflightReport({ ...base(), dirty: ['README.md'] });
    assert.equal(r.result, 'DECISION');
    assert.match(r.decisions[0], /working tree has other changes/);
    assert.equal(preflightReport({ ...base(), dirty: ['README.md'], acceptDirty: true }).result, 'OK');
  });
  test('a runner without test files → DECISION; the answers write and off → OK', () => {
    const args = { plan: parsePlan(planText, PLAN_REL, { ...workspace(), files: ['apps/web/src/a.test.tsx'] }), spec: spec(), specPath: SPEC_REL };
    const r = preflightReport(args);
    assert.equal(r.result, 'DECISION');
    assert.deepEqual(r.decisions, ['no tests yet in apps/api (vitest): let test-writer add the first ones (--tests write), run without tests (--tests off), or stop']);
    for (const tests of ['write', 'off']) assert.deepEqual([preflightReport({ ...args, tests }).result, preflightReport({ ...args, tests }).tests.mode], ['OK', tests]);
  });
  test('no runner: a warning that test-writer can only return BLOCKED', () => {
    const ws = workspace();
    const none = { ...ws, packages: ws.packages.map((p) => (p.dir === 'apps/web' ? { ...p, scripts: {}, deps: new Set() } : p)) };
    const r = preflightReport({ plan: parsePlan(planText, PLAN_REL, none), spec: spec(), specPath: SPEC_REL });
    assert.match(r.warnings.join('\n'), /no test runner in apps\/web: test-writer can only return BLOCKED/);
  });
  test('mode=single or an overlap → sequential with the reason', () => {
    const single = preflightReport({ ...base(), modeFlag: 'single' });
    assert.deepEqual(single.run, { single: ['T1', 'T2', 'T3'] });
    assert.equal(single.reason, 'mode=single');
    const p = plan();
    p.tasks = p.tasks.map((t) => (t.id === 'T3' ? { ...t, owns: ['apps/api/src/orders/'] } : t));
    const r = preflightReport({ plan: p, spec: spec(), specPath: SPEC_REL });
    assert.equal(r.parallel, false);
    assert.match(r.reason, /Owns overlap/);
  });
  const print = (r) => formatPreflight(r, { plan: plan(), spec: spec(), planPath: PLAN_REL, specPath: SPEC_REL });
  test('the console report stays short and ends with the verdict', () => {
    const lines = print(preflightReport(base()));
    assert.ok(lines.length <= 20, `${lines.length} lines`);
    assert.match(lines.at(-1), /^result {2}OK/);
    const text = lines.join('\n');
    assert.match(text, /parallel: A \[T1, T2\] ∥ B \[T3\]/);
    assert.match(text, /\nstack {3}2 manual checks need the running application \(start it yourself, as the project describes\): manual: open \/orders/);
    assert.match(text, /\ntests {3}2 test-writers: apps\/api 3 H ∥ apps\/web 1 H \(1 in several\)/);
    assert.match(text, /\nchecks {2}apps\/api \(pnpm\) typecheck: /);
  });
  test('the report stays within 20 lines with many warnings; a decision has its own line', () => {
    const lines = print({ ...preflightReport({ ...base(), dirty: ['a'] }), warnings: ['a', 'b', 'c', 'd', 'e'] });
    assert.ok(lines.length <= 20, `${lines.length} lines`);
    assert.match(lines.join('\n'), /warn {4}… \+2 more/);
    assert.match(lines.join('\n'), /^decide {2}the working tree/m);
  });
  test('state carries the stack checks and the §10 sides in waves', () => {
    const r = preflightReport(base());
    assert.equal(r.stack.length, 2);
    assert.deepEqual(r.testWaves, [['apps/api', 'apps/web']]);
  });
});
