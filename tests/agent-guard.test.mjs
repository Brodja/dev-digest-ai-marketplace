// The guard hook of sdd-engineering: every case pipes one hook event into the script and looks at the exit code
// (0 = no decision, 2 = blocked; exit 0 with "ask" on stdout in one case). No model, no files written by the hook.
// Specification: docs/PLUGINS-SPEC.md, §6 and §7.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { makeProject, script, tempDir, writeFiles } from './helpers/project.mjs';

const HOOK = script('hooks/agent-guard.mjs');
const OURS = 'sdd-engineering:';
const WINDOWS = process.platform === 'win32';

// A workspace in a folder with a space and capital letters: one migration in git, `build/` in the root ignored by git.
const project = makeProject({
  '.gitignore': 'node_modules/\n/build/\n',
  'package.json': { name: 'corner-bakery', private: true, workspaces: ['apps/*'] },
  'apps/oven/package.json': { name: '@bakery/oven', version: '1.0.0' },
  'apps/oven/src/orders.ts': 'export {};\n',
  'apps/oven/db/migrations/0000_init.sql': 'create table loaves ();\n',
  'apps/oven/db/migrations/index.ts': 'export {};\n',
  'docs/specs/TEMPLATE.md': '# Template\n',
}, { name: 'Corner Bakery App' });

// Claude Code writes the project folder with forward slashes on Windows; tool paths come with native separators.
const slashes = (p) => p.split(path.sep).join('/');
const abs = (rel) => path.join(project.root, ...rel.split('/'));

const write = (p) => ({ tool_name: 'Write', tool_input: { file_path: p, content: 'x' } });
const edit = (p) => ({ tool_name: 'Edit', tool_input: { file_path: p, old_string: 'a', new_string: 'b' } });
const multi = (p) => ({ tool_name: 'MultiEdit', tool_input: { file_path: p, edits: [] } });
const notebook = (p) => ({ tool_name: 'NotebookEdit', tool_input: { notebook_path: p, new_source: 'x' } });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const agent = (type) => ({ tool_name: 'Agent', tool_input: { subagent_type: type, prompt: 'x' } });
const task = (type) => ({ tool_name: 'Task', tool_input: { subagent_type: type, prompt: 'x' } });
const skill = (name) => ({ tool_name: 'Skill', tool_input: { skill: name } });

/** Start the hook with an event (an object, or raw text for stdin). */
function guard(event, { hook = HOOK, env = {}, cwd = project.root } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [hook], { cwd, env: { ...project.env, CLAUDE_PROJECT_DIR: slashes(project.root), ...env } });
    const out = { stdout: '', stderr: '' };
    child.stdout.on('data', (d) => { out.stdout += d; });
    child.stderr.on('data', (d) => { out.stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, ...out }));
    child.stdin.on('error', () => {}); // the hook may finish before it has read everything
    child.stdin.end(typeof event === 'string' ? event : JSON.stringify(event));
  });
}

function expect(r, status, reason = /BLOCKED: /) {
  assert.equal(r.status, status, r.stderr);
  assert.equal(r.stdout, '', 'the hook never prints a decision');
  if (status === 0) assert.equal(r.stderr, '');
  else {
    assert.match(r.stderr, /^agent-guard\[[a-z-]+\] BLOCKED: [^\n]+\n$/, 'one line for the agent');
    assert.match(r.stderr, reason);
  }
}

const label = ({ tool_name: tool, tool_input: i }) => `${tool} ${i.file_path ?? i.notebook_path ?? i.command ?? i.subagent_type ?? i.skill ?? ''}`.replace(project.root, '<root>').replace(/\s+/g, ' ').trim();

/** rows: [role, event, expected exit code, reason?] */
function table(name, rows) {
  describe(name, { concurrency: 8 }, () => {
    for (const [role, event, status, reason] of rows) {
      test(`${role} · ${label(event)} → ${status ? 'blocked' : 'allowed'}`, async () => {
        expect(await guard({ session_id: 's', cwd: project.root, agent_type: OURS + role, ...event }), status, reason);
      });
    }
  });
}
const rows = (role, status, events, reason) => events.map((e) => [role, e, status, reason]);

// ------------------------------------------------------------------------------------------ who calls

describe('callers that are not ours: exit 0 and silence, whatever they do', { concurrency: 8 }, () => {
  const forbidden = [write('.env'), edit('pnpm-lock.yaml'), bash('git push --force'), agent('general-purpose'), skill('anything')];
  const callers = {
    'the main session': {},
    'a built-in agent': { agent_type: 'general-purpose' },
    'a bare name of the project': { agent_type: 'implementer' },
    'the same short name in another plugin': { agent_type: 'other-team:implementer' },
    'our prefix inside another name': { agent_type: 'x-sdd-engineering:implementer' },
    'a variant in letter case': { agent_type: 'SDD-Engineering:Implementer' },
    'a name we do not have': { agent_type: 'sdd-engineering:translator' },
    'a name with spaces around it': { agent_type: ' sdd-engineering:implementer ' },
    'a property of every object': { agent_type: 'sdd-engineering:constructor' },
    'agent_type that is not text': { agent_type: ['sdd-engineering:implementer'] },
    'an empty name': { agent_type: '' },
  };
  for (const [who, fields] of Object.entries(callers)) {
    for (const event of forbidden) test(`${who} · ${label(event)}`, async () => expect(await guard({ ...event, ...fields }), 0));
  }
});

describe('input that cannot be read: exit 0, the call may belong to somebody else', { concurrency: 8 }, () => {
  for (const [what, text] of Object.entries({
    'broken JSON': '{"agent_type":"sdd-engineering:implementer",', 'plain text': 'not json', 'empty stdin': '', null: 'null', 'a number': '42',
    'a string': '"sdd-engineering:implementer"', 'a list': '["sdd-engineering:implementer"]',
  })) test(what, async () => expect(await guard(text), 0));
});

describe('an error: ours fail closed, others never notice', { concurrency: 8 }, () => {
  // The hook alone, without ../scripts/paths.mjs next to it: loading the rules fails.
  const lonely = path.join(tempDir('sdd-hook-'), 'hooks', 'agent-guard.mjs');
  fs.mkdirSync(path.dirname(lonely), { recursive: true });
  fs.copyFileSync(HOOK, lonely);
  const call = (type, event, options) => guard({ agent_type: type, cwd: project.root, ...event }, options);

  test('rules missing · our agent → blocked', async () => expect(await call(`${OURS}implementer`, write('apps/oven/src/a.ts'), { hook: lonely }), 2, /paths\.mjs/));
  test('rules missing · another agent and the main session → silent', async () => {
    expect(await call('implementer', write('apps/oven/src/a.ts'), { hook: lonely }), 0);
    expect(await guard(write('.env'), { hook: lonely }), 0);
  });
  test('git missing · our agent → blocked', async () => {
    const env = Object.fromEntries(Object.keys(project.env).filter((k) => k.toUpperCase() === 'PATH').map((k) => [k, tempDir('sdd-empty-')]));
    expect(await call(`${OURS}implementer`, write('apps/oven/src/a.ts'), { env }), 2, /git could not name the root/);
  });
  test('a call without a path, a command, a tool name or any input → blocked', async () => {
    for (const event of [{ tool_name: 'Write', tool_input: {} }, { tool_name: 'Write' }, { tool_name: 'Edit', tool_input: { file_path: 7 } }, { tool_name: 'Bash', tool_input: {} }, { tool_input: {} }]) {
      expect(await call(`${OURS}implementer`, event), 2);
    }
  });
});

// ------------------------------------------------------------------------------------------ files

table("spec-creator: leaves the folder's README alone, in any letter case and at any depth", rows('spec-creator', 2, [
  write('docs/specs/README.md'), edit(abs('docs/specs/README.md')), write('docs/specs/readme.md'), write('docs/specs/archive/README.md'),
], /people edit it/));

table('spec-creator: writes only docs/specs/**/*.md', [
  ...rows('spec-creator', 0, [write('docs/specs/2026-12-03-loyalty-card.md'), edit(abs('docs/specs/2026-12-03-loyalty-card.md')), write('docs/specs/archive/2026-12-03-x.md'), write('docs/specs/2026-12-03-readme.md')]),
  ...rows('spec-creator', 2, [
    write('docs/specs/2026-12-03-x.txt'), write('docs/plans/006-x.md'), write('docs/x.md'), write('specs/2026-12-03-x.md'), write('apps/oven/docs/specs/x.md'),
    write('apps/oven/src/specs/x.md'), edit('.claude/agents/spec-creator.md'), write('docs/specs/../../apps/oven/src/x.md'), write('DOCS/Specs/2026-12-03-x.md'),
    write('docs/specsx/a.md'), notebook('docs/specs/a.ipynb'),
  ], /writes only docs\/specs/),
  ...rows('spec-creator', 2, [write('docs/specs/node_modules/x.md')], /generated output/),
  ...rows('spec-creator', 2, [write('docs/specs/.env')], /secrets/),
]);

table('spec-creator: the template belongs to people, in any letter case', rows('spec-creator', 2, [
  edit('docs/specs/TEMPLATE.md'), edit(abs('docs/specs/TEMPLATE.md')), write('docs/specs/template.md'), write('docs/specs/Template.md'), write('docs/specs/shop/TEMPLATE.md'),
], /template/));

table('implementation-planner: writes only docs/plans/**/*.md', [
  ...rows('implementation-planner', 0, [write('docs/plans/000-guard-probe.md'), edit(abs('docs/plans/006-x.md')), write('docs/plans/archive/006-x.md'), write('DOCS/Plans/006-x.md')]),
  ...rows('implementation-planner', 2, [
    write('apps/oven/guard-probe.txt'), write('docs/plans/000-guard-probe.txt'), edit('docs/specs/2026-12-03-x.md'), edit('apps/oven/specs/2026-12-03-x.md'),
    write('docs/plansx/006-x.md'), write('docs/plans/../specs/x.md'), write('docs/plans'), write('docs/plans/.md/../../x.md'),
  ], /writes only docs\/plans/),
]);

table('implementer: project files, but not the ones other tools or people own', [
  ...rows('implementer', 0, [
    edit('apps/oven/src/orders.ts'), write(abs('apps/oven/src/new.ts')), multi('apps/oven/src/orders.ts'), notebook('apps/oven/bake.ipynb'), edit('package.json'), write('.env.example'),
    write('docs/architecture.md'), write('src/coverage/index.ts'), write('tools/build/pack.ts'), edit('apps/oven/tests/orders.test.ts'),
  ]),
  ...rows('implementer', 2, [
    edit('apps/oven/PNPM-LOCK.yaml'), write('yarn.lock'), write('package-lock.json'),
  ], /lockfile/),
  ...rows('implementer', 2, [write('apps/oven/.ENV.local'), write('.env'), write('.env.'), write('.env ')], /secrets/),
  ...rows('implementer', 2, [edit('.claude/agents/implementation-planner.md'), write('.CLAUDE/agents/x.md'), write('apps/oven/.claude/settings.json')], /configuration of Claude Code/),
  ...rows('implementer', 2, [write('docs/specs/2026-12-03-x.md'), write('Docs/Specs/x.md')], /a spec/),
  ...rows('implementer', 2, [write('DOCS/Plans/001-x.md'), write('docs/plans./001-x.md'), edit(abs('docs/plans/001-x.md'))], /a plan/),
  ...rows('implementer', 2, [write('apps/oven/.next/x.js'), write('node_modules/a/index.js'), write('apps/oven/dist/a.js'), write('.run-plan/001/baseline.json'), write('build/a.js')], /generated output/),
]);

table('implementer: a migration that git tracks is applied, a new one is not', [
  ...rows('implementer', 2, [
    edit('apps/oven/db/migrations/0000_init.sql'), edit('APPS/Oven/db/MIGRATIONS/0000_INIT.sql'), edit('apps/oven/db/migrations/0000_init.sql.'), edit(abs('apps/oven/db/migrations/0000_init.sql')),
  ], /already in git/),
  ...rows('implementer', 0, [write('apps/oven/db/migrations/9999_guard_probe.sql'), edit('apps/oven/db/migrations/index.ts')]),
]);

table('test-writer: writes only test files', [
  ...rows('test-writer', 0, [
    write('apps/oven/test/zz-probe.int.test.ts'), write('apps/oven/test/helpers/zz.ts'), write('tests/zz.test.ts'), write('apps/till/src/__tests__/zz-helpers.ts'),
    write('apps/till/src/app/orders/[id]/_components/Loaf/Loaf.test.tsx'), write(abs('apps/till/src/components/Badge/Badge.spec.tsx')), write('src/zz.test.ts'),
    edit('test/app.e2e-spec.ts'), write('apps/oven/src/__tests__/__snapshots__/a.test.ts.snap'),
  ]),
  ...rows('test-writer', 2, [
    edit('apps/oven/src/adapters/mocks.ts'), edit('apps/till/src/components/Badge/Badge.tsx'), edit('apps/till/vitest.config.ts'), edit('apps/oven/package.json'),
    write('apps/oven/test/../src/orders.ts'), write('e2e/flows/08-zz.flow.json'), write('apps/oven/TEST/zz.ts'), write('apps/oven/src/ZZ.TEST.TS'), write('src/latest/a.ts'),
    write('apps/oven/test'), write('src/orders.ts.'), write('INSIGHTS.md'),
  ], /writes only test files/),
  ...rows('test-writer', 2, [
    write('apps/oven/test/.env'), write('apps/oven/test/node_modules/zz.test.ts'), write('apps/oven/dist/zz.test.ts'), write('build/zz.test.ts'), write('test/yarn.lock'),
    write('.claude/tests/zz.test.ts'), write('docs/plans/tests/zz.test.ts'), write('docs/specs/test/zz.md'), write('.run-plan/001/tests/zz.test.ts'),
  ], /generated|secrets|lockfile|Claude Code|a plan|a spec/),
]);

// ------------------------------------------------------------------------------------------ ways around

const lowerRoot = (rel) => abs(rel).replace(project.root, project.root.toLowerCase());
table('ways around a path: `..`, backslashes, absolute paths, letter case, trailing dots, the home folder', [
  ...rows('implementer', 2, [
    write('apps\\oven\\..\\..\\.env'), write('.claude\\agents\\x.md'), write('apps/oven/src/../../../docs/plans/001-x.md'), write('./docs//plans/./001-x.md'),
    write(abs('.Claude/x.md')), write(abs('apps/oven/src/../yarn.lock')), write(lowerRoot('.env')), write('.claude./x.md'), write('node_modules /a.js'),
  ]),
  ...rows('implementer', 2, [
    write('../neighbour/a.ts'), write('..\\neighbour\\a.ts'), write(path.join(project.root, '..', 'a.ts')), write(`${project.root}-copy${path.sep}a.ts`), write('~/a.ts'), write('~\\a.ts'),
    write('.'), write(path.parse(project.root).root), write(['Z', ':', '/x/a.ts'].join('')), write(['', '', 'server', 'share', 'a.ts'].join('\\')),
  ], /outside the project/),
  ...rows('test-writer', 2, [write('tests\\..\\src\\orders.ts'), write(`${project.root}/tests/../src/orders.ts`), write('tests/../../elsewhere/a.test.ts')]),
  ...rows('test-writer', 0, [write('apps\\oven\\tests\\a.ts'), write(`${slashes(project.root)}/tests/a.ts`), write('src/../tests/a.ts')]),
  ...rows('spec-creator', 2, [write('docs\\specs\\..\\plans\\001-x.md'), write('docs/specs/x.md.')]),
  ...rows('spec-creator', 0, [write('docs\\specs\\2026-12-03-x.md')]),
]);

describe('ways around a path that depend on the system', () => {
  test('the drive in another letter case is the same project', { skip: !WINDOWS && 'Windows only' }, async () => {
    const other = project.root.replace(/^[A-Z]/, (c) => c.toLowerCase());
    expect(await guard({ agent_type: `${OURS}implementer`, ...write(path.join(other, 'src', 'a.ts')) }), 0);
  });
  test('a stream of a file is not a test file', { skip: !WINDOWS && 'Windows only' }, async () => {
    expect(await guard({ agent_type: `${OURS}test-writer`, ...write('src/orders.ts:x.test.ts') }), 2, /stream/);
  });
});

// ------------------------------------------------------------------------------------------ shell, agents, skills

const HARMLESS = [
  bash('git status --short'), bash('git diff --stat'), bash('git -C apps/oven log --oneline -5'), bash('git stash list'), bash('git stash show'), bash('git branch'), bash('git branch --show-current'),
  bash('git branch -a 2>/dev/null'), bash('git branch --list "bake/*"'), bash('git tag'), bash('git tag -l "v1*" 2>&1'), bash('git tag -n3'), bash('git worktree list'), bash('git reflog'),
  bash('git symbolic-ref HEAD'), bash('git fetch origin main'), bash('git fetch https://example.com/bakery.git main'), bash('git add -A'), bash('git mv a.ts b.ts'),
  bash("pnpm -C apps/oven exec vitest run --exclude '**/*.int.test.ts'"), bash('npm test -- --run'), bash('docker compose up -d'), bash('docker compose down'), bash('docker compose exec db psql -v x=1'),
  bash('ls .git; cat digit.txt; legit commit'),
];
const HARMFUL = [
  bash('pnpm -C apps/oven test && git commit -m x'), bash('GIT -C apps/oven RESET --hard'), bash('git push'), bash('git checkout -- apps/oven/src/orders.ts'), bash('git switch main'), bash('git restore .'),
  bash('git clean -fd'), bash('git stash'), bash('git stash pop'), bash('git rebase main; echo done'), bash('git merge main || true'), bash('git pull'), bash('git cherry-pick abc'), bash('git revert abc'),
  bash('git am x.patch'), bash('git branch -D bake'), bash('git branch new-name'), bash('git branch -m old new'), bash('git branch --force main HEAD'), bash('git tag v1.0.0'), bash('git tag -d v1.0.0'),
  bash('git tag -a v1 -m x'), bash('git update-ref refs/heads/main HEAD~1'), bash('git symbolic-ref HEAD refs/heads/x'), bash('git filter-branch --all'), bash('git replace a b'), bash('git bisect start'),
  bash('git reflog expire --expire=now --all'), bash('git worktree add ../x'), bash('git fetch origin main:main'), bash('git -c user.name=x commit -m y'), bash('git -c alias.ci=commit ci -m x'),
  bash('git --git-dir .git --work-tree . commit'), bash('/usr/bin/git commit'), bash('"git.exe" commit'), bash('bash -c "git commit -m x"'), bash('echo $(git stash)'), bash('echo `git reset`'),
  bash('(git commit -m x)'), bash('true & git push'), bash('git \\\n commit -m x'), bash('git status\ngit commit'), bash('git > /dev/null commit'),
];
const VOLUMES = [bash('docker compose down -v'), bash('docker compose -f a.yml down --volumes'), bash('docker-compose down -v'), bash('DOCKER COMPOSE down -V')];

for (const role of ['implementer', 'test-writer']) {
  table(`${role}: shell without commands that change history, the branch or the data volumes`, [
    ...rows(role, 0, HARMLESS), ...rows(role, 2, HARMFUL, /git/), ...rows(role, 2, VOLUMES, /deletes the volumes/),
  ]);
}

table('no shell for the agents that only write documents', [
  ...['spec-creator', 'implementation-planner'].flatMap((role) => rows(role, 2, [bash('ls'), bash('git status')], /Bash is not available/)),
]);

table('delegation: only the researcher of research-tools, only from the two planning agents', [
  ...['spec-creator', 'implementation-planner'].flatMap((role) => [
    ...rows(role, 0, [agent('research-tools:researcher'), task('research-tools:researcher')]),
    ...rows(role, 2, [agent('researcher'), agent('general-purpose'), agent('Explore'), agent('sdd-engineering:implementer'), agent('other:researcher'), agent(undefined), task('RESEARCH-TOOLS:researcher')], /only research-tools:researcher/),
  ]),
  ...['implementer', 'test-writer'].flatMap((role) => rows(role, 2, [agent('research-tools:researcher'), task('general-purpose')], /not available/)),
]);

table('skills: engineering-standards and engineering-insights', [
  ...['spec-creator', 'implementation-planner', 'implementer', 'test-writer'].flatMap((role) => [
    ...rows(role, 0, [skill('engineering-standards:zod'), skill('engineering-standards:react-testing-library'), skill('sdd-engineering:engineering-insights')]),
    ...rows(role, 2, [
      skill('zod'), skill('engineering-insights'), skill('sdd-engineering:run-plan'), skill('Engineering-Standards:zod'), skill('engineering-standards:'), skill('engineering-standards:zod --all'),
      skill('x-engineering-standards:zod'), skill(undefined),
    ], /you may load only/),
  ]),
  ['implementer', { tool_name: 'Skill', tool_input: { command: 'engineering-standards:security' } }, 0],
]);

table('plan-verifier: every routed tool is blocked', rows('plan-verifier', 2, [
  write('docs/x.md'), edit('apps/oven/src/orders.ts'), multi('a.test.ts'), notebook('a.ipynb'), bash('git status'), agent('research-tools:researcher'), task('x'), skill('engineering-standards:zod'),
], /not available to plan-verifier, which only reads/));

// ------------------------------------------------------------------------------------------ a requirement nobody can check

const marker = (id, what = 'what "fresh" means as a check') => `[NEEDS CLARIFICATION: ${id} has no acceptance criterion — ${what}]`;
const FRESH = `| R-2 | "the bread list has to feel fresh" | mandatory | ${marker('R-2')} |`;
const QUICK = `| R-3 | "ordering is quick \\| painless" | mandatory | ${marker('R-3')} |`;
const FRESH_CLOSED = '| R-2 | "the bread list has to feel fresh" | mandatory | AC-1 |';
const specText = (...lines) => ['# Spec: Bread list', 'Status: draft', '', '| R-1 | "show the price" | mandatory | AC-1 |', ...lines, '', '## Open questions', '- none', ''].join('\n');

/** A spec of its own for one test; the event gets its absolute path. The hook only reads it. */
let specs = 0;
function specAt(text, rel = `docs/specs/2026-12-0${(specs % 9) + 1}-list-${specs++}.md`) {
  writeFiles(project.root, { [rel]: text });
  return abs(rel);
}
const writeText = (p, content) => ({ tool_name: 'Write', tool_input: { file_path: p, content } });
const change = (p, from, to, all) => ({ tool_name: 'Edit', tool_input: { file_path: p, old_string: from, new_string: to, ...(all === undefined ? {} : { replace_all: all }) } });
const changes = (p, ...edits) => ({ tool_name: 'MultiEdit', tool_input: { file_path: p, edits: edits.map(([from, to, all]) => ({ old_string: from, new_string: to, replace_all: all })) } });
const call = (event, fields = {}) => guard({ session_id: 's', cwd: project.root, ...event, ...fields });

function asks(r, ...words) {
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const { hookSpecificOutput: out, ...rest } = JSON.parse(r.stdout);
  assert.deepEqual(rest, {});
  assert.deepEqual({ ...out, permissionDecisionReason: '' }, { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: '' });
  assert.match(out.permissionDecisionReason, /^agent-guard: [^\n]+Only a person can close that[^\n]+$/);
  for (const w of words) assert.ok(out.permissionDecisionReason.includes(w), `${w} in: ${out.permissionDecisionReason}`);
  return out.permissionDecisionReason;
}

describe('a requirement without a criterion: only a person takes its marker out of a spec', { concurrency: 8 }, () => {
  const R2 = 'R-2 "the bread list has to feel fresh"';
  const removals = {
    Write: (p) => writeText(p, specText(FRESH_CLOSED)),
    Edit: (p) => change(p, marker('R-2'), 'AC-1'),
    'Edit of a few words of the marker': (p) => change(p, 'has no acceptance criterion', 'is covered by AC-1'),
    'Edit that changes the letter case, which the planner and preflight would not see': (p) => change(p, 'NEEDS CLARIFICATION: R-2', 'Needs clarification: R-2'),
    'Edit that names another requirement': (p) => change(p, 'CLARIFICATION: R-2', 'CLARIFICATION: R-9'),
    MultiEdit: (p) => changes(p, ['Status: draft', 'Status: approved'], [marker('R-2'), 'AC-1']),
    'MultiEdit in two halves': (p) => changes(p, ['[NEEDS CLARIFICATION: R-2', 'AC-1 (R-2'], ['has no acceptance criterion', 'decided']),
  };
  for (const [how, event] of Object.entries(removals)) {
    test(`${how} · the main session → asked`, async () => asks(await call(event(specAt(specText(FRESH)))), R2));
    test(`${how} · an agent that is not ours → asked`, async () => asks(await call(event(specAt(specText(FRESH))), { agent_type: 'general-purpose', agent_id: 'a1' }), R2));
    test(`${how} · a bare spec-creator → asked`, async () => asks(await call(event(specAt(specText(FRESH))), { agent_type: 'spec-creator' }), R2));
    test(`${how} · our spec-creator → no question`, async () => expect(await call(event(specAt(specText(FRESH))), { agent_type: `${OURS}spec-creator` }), 0));
  }
  test('our other agents stay blocked, not asked', async () => {
    const event = removals.Edit(specAt(specText(FRESH)));
    expect(await call(event, { agent_type: `${OURS}implementation-planner` }), 2, /writes only docs\/plans/);
    expect(await call(event, { agent_type: `${OURS}implementer` }), 2, /a spec/);
  });

  test('replace_all: both places of one marker go → asked; without it the tool refuses the edit → silence', async () => {
    const twice = specText(FRESH, `Q1 ${marker('R-2')}`);
    asks(await call(change(specAt(twice), marker('R-2'), 'AC-1', true)), R2);
    expect(await call(change(specAt(twice), marker('R-2'), 'AC-1', false)), 0);
    expect(await call(change(specAt(twice), marker('R-2'), 'AC-1')), 0);
  });
  test('one of two places of the same marker goes, the other still stops the planner → silence', async () => {
    expect(await call(change(specAt(specText(FRESH, `Q1 ${marker('R-2')}`)), FRESH, FRESH_CLOSED)), 0);
  });
  test('one of two requirements is closed → asked about that one only', async () => {
    const reason = asks(await call(change(specAt(specText(FRESH, QUICK)), marker('R-3'), 'AC-1')), 'R-3 "ordering is quick \\| painless"');
    assert.doesNotMatch(reason, /R-2/);
  });
  test('both are closed → asked about both', async () => asks(await call(writeText(specAt(specText(FRESH, QUICK)), specText())), R2, 'R-3 "ordering is quick'));
  test('the row is long or missing → a short reason, or the ID alone', async () => {
    const long = asks(await call(writeText(specAt(specText(FRESH.replace('fresh"', `fresh ${'and warm '.repeat(200)}"`))), specText())), 'R-2 "the bread list');
    assert.ok(long.length < 1000);
    asks(await call(writeText(specAt(specText(marker('R-2'))), specText())), 'marker of R-2:');
  });

  test('the marker stays → silence, whatever else changes', async () => {
    const p = specAt(specText(FRESH));
    for (const event of [
      change(p, 'Status: draft', 'Status: approved'), change(p, 'show the price', 'show the price and the weight'), change(p, 'what "fresh" means as a check', 'a number of hours'),
      changes(p, ['Status: draft', 'Status: approved'], ['- none', '- Q1']), writeText(p, specText('a new line', FRESH)), writeText(p, specText(FRESH, QUICK)),
      writeText(p, specText(FRESH.replace('has no acceptance', 'has no\nacceptance'))),
    ]) expect(await call(event), 0);
  });
  test('an edit that the tool will refuse → silence', async () => {
    const p = specAt(specText(FRESH));
    for (const event of [change(p, 'not in the file', ''), change(p, '', 'x'), changes(p, [marker('R-2'), 'AC-1'], ['not in the file', 'x'])]) expect(await call(event), 0);
  });
  test('a spec without this marker: the status and any other marker → silence', async () => {
    const other = ['[NEEDS CLARIFICATION] Q1 which breads?', '[NEEDS CLARIFICATION: how many hours?]', '[NEEDS CLARIFICATION: R-2 — which breads?]', 'R-2 has no acceptance criterion'];
    const p = specAt(specText(...other));
    for (const event of [change(p, 'Status: draft', 'Status: approved'), writeText(p, specText()), ...other.map((text) => change(p, text, 'done'))]) expect(await call(event), 0);
    expect(await call(change(specAt(specText()), 'Status: draft', 'Status: approved')), 0);
  });
  test('a new file, with or without the marker → silence', async () => {
    expect(await call(writeText(abs('docs/specs/2026-12-30-new.md'), specText())), 0);
    expect(await call(writeText(abs('docs/specs/2026-12-30-new.md'), specText(FRESH))), 0);
  });
  test('the same text outside docs/specs/, or not a .md file → silence', async () => {
    for (const rel of ['docs/plans/001-list.md', 'docs/specs.md', 'docs/specsx/list.md', 'notes/specs/list.md', 'docs/specs/list.txt', 'docs/specs/../list.md']) {
      expect(await call(writeText(specAt(specText(FRESH), rel), specText())), 0);
    }
  });
  test('other tools → silence', async () => {
    const p = specAt(specText(FRESH));
    for (const event of [notebook(p), bash(`sed -i 's/NEEDS CLARIFICATION//' "${p}"`), { tool_name: 'Read', tool_input: { file_path: p } }]) expect(await call(event), 0);
  });

  test('a path with backslashes, `..`, a relative one, in a subfolder → asked', async () => {
    const rel = 'docs/specs/shop/2026-12-20-list.md';
    const p = specAt(specText(FRESH), rel);
    for (const spelling of [p, slashes(p), rel, rel.replaceAll('/', '\\'), 'docs/plans/../specs/shop/2026-12-20-list.md', `${project.root}/docs//specs/./shop/2026-12-20-list.md`]) {
      asks(await call(writeText(spelling, specText())), R2);
    }
    asks(await call(writeText('2026-12-20-list.md', specText()), { cwd: abs('docs/specs/shop') }), R2);
    asks(await call(writeText(specAt(specText(FRESH), 'apps/oven/docs/specs/2026-12-20-list.md'), specText())), R2);
  });
  test('a path in another letter case → asked', async () => {
    asks(await call(writeText(specAt(specText(FRESH), 'apps/till/DOCS/Specs/2026-12-21-LIST.MD'), specText())), R2);
    if (WINDOWS) asks(await call(writeText(specAt(specText(FRESH)).toUpperCase(), specText())), R2);
  });
  test('CRLF in the file or in the call, and curly quotes: compared as the Edit tool does', async () => {
    const crlf = specText(FRESH).replaceAll('\n', '\r\n');
    asks(await call(change(specAt(crlf), `${FRESH}\n`, `${FRESH_CLOSED}\n`)), R2);
    asks(await call(change(specAt(specText(FRESH)), `${FRESH}\r\n`, `${FRESH_CLOSED}\r\n`)), R2);
    asks(await call(writeText(specAt(crlf), specText())), R2);
    asks(await call(change(specAt(specText(FRESH.replace('"the', '“the').replace('fresh" |', 'fresh” |'))), FRESH, FRESH_CLOSED)), R2);
    asks(await call(writeText(specAt(specText(FRESH.replace('has no acceptance', 'has no\r\nacceptance'))), specText())), R2);
    expect(await call(writeText(specAt(crlf), specText(FRESH))), 0);
    expect(await call(change(specAt(crlf), 'Status: draft\n', 'Status: approved\n')), 0);
  });
  test('"$&" in the new text is only text', async () => expect(await call(change(specAt(specText(FRESH)), FRESH, `$& ${FRESH}`)), 0));

  test('a call that cannot be read → silence', async () => {
    const p = specAt(specText(FRESH));
    for (const event of [
      { tool_name: 'Write' }, { tool_name: 'Write', tool_input: null }, { tool_name: 'Write', tool_input: { file_path: 7 } }, { tool_name: 'Write', tool_input: { file_path: p } },
      { tool_name: 'Edit', tool_input: { file_path: p } }, { tool_name: 'Edit', tool_input: { file_path: p, old_string: marker('R-2') } },
      { tool_name: 'MultiEdit', tool_input: { file_path: p, edits: 'x' } }, { tool_name: 'MultiEdit', tool_input: { file_path: p, edits: [null] } },
    ]) expect(await call(event), 0);
    fs.mkdirSync(abs('docs/specs/folder.md'), { recursive: true });
    expect(await call(writeText(abs('docs/specs/folder.md'), specText())), 0);
  });
  test('works without git and without the rules file, and writes nothing', async () => {
    const lonely = path.join(tempDir('sdd-hook-'), 'agent-guard.mjs');
    fs.copyFileSync(HOOK, lonely);
    const p = specAt(specText(FRESH));
    const env = Object.fromEntries(Object.keys(project.env).filter((k) => k.toUpperCase() === 'PATH').map((k) => [k, tempDir('sdd-empty-')]));
    asks(await guard({ cwd: project.root, ...writeText(p, specText()) }, { hook: lonely, env }), R2);
    assert.equal(fs.readFileSync(p, 'utf8'), specText(FRESH));
  });
  test('the marker of the template of spec-creator is the one the hook looks for', async () => {
    const agentText = fs.readFileSync(script('agents/spec-creator.md'), 'utf8');
    const row = agentText.split('\n').find((l) => l.startsWith('| R-3 |'));
    asks(await call(writeText(specAt(specText(row)), specText())), 'R-3');
  });
});

// ------------------------------------------------------------------------------------------ where the session starts

describe('the root of the project', { concurrency: 8 }, () => {
  const call = (role, event, options, fields = {}) => guard({ agent_type: OURS + role, ...event, ...fields }, options);
  const sub = { cwd: abs('apps/oven'), env: { CLAUDE_PROJECT_DIR: slashes(abs('apps/oven')) } };

  test('a session in a subfolder: docs/plans/ and docs/specs/ are those of the repository', async () => {
    expect(await call('implementation-planner', write(abs('docs/plans/001-x.md')), sub), 0);
    expect(await call('implementation-planner', write(abs('apps/oven/docs/plans/001-x.md')), sub), 2);
    expect(await call('implementer', edit(abs('docs/plans/001-x.md')), sub), 2, /a plan/);
    expect(await call('implementer', edit(abs('package.json')), sub), 0);
  });
  test('a relative path counts from the folder of the call', async () => {
    const at = (rel) => ({ cwd: abs(rel) });
    expect(await call('spec-creator', write('x.md'), {}, at('docs/specs')), 0);
    expect(await call('spec-creator', write('../x.md'), {}, at('docs/specs')), 2);
    expect(await call('implementer', write('../../.env'), {}, at('apps/oven')), 2, /secrets/);
  });
  test('without CLAUDE_PROJECT_DIR the folder of the call decides, then the working directory', async () => {
    const bare = { env: { CLAUDE_PROJECT_DIR: undefined } };
    expect(await call('test-writer', write(abs('tests/a.ts')), bare, { cwd: abs('apps/oven') }), 0);
    expect(await call('test-writer', write(abs('src/a.ts')), { ...bare, cwd: abs('apps/oven') }), 2);
  });
  test('a project opened through a link: both spellings of its path are inside', async () => {
    const link = path.join(tempDir('sdd-link-'), 'Bakery');
    fs.symlinkSync(project.root, link, 'junction');
    const linked = { env: { CLAUDE_PROJECT_DIR: slashes(link) } };
    expect(await call('implementer', write(path.join(link, 'src', 'a.ts')), linked), 0);
    expect(await call('implementer', write(abs('src/a.ts')), linked), 0);
    expect(await call('implementer', write(path.join(link, '.env')), linked), 2, /secrets/);
  });
  test('not a git repository: the folder is the root, and nothing is tracked or ignored', async () => {
    const root = tempDir('Plain Folder ');
    const plain = { cwd: root, env: { CLAUDE_PROJECT_DIR: slashes(root), GIT_CEILING_DIRECTORIES: path.dirname(root) } };
    expect(await call('spec-creator', write('docs/specs/x.md'), plain), 0);
    expect(await call('implementer', write('db/migrations/0001_x.sql'), plain), 0);
    expect(await call('implementer', write('build/a.ts'), plain), 0);
    expect(await call('implementer', write('../a.ts'), plain), 2, /outside/);
  });
});

describe('hooks.json', () => {
  test('one PreToolUse hook in the exec form, with the matcher of the specification', () => {
    const { hooks } = JSON.parse(fs.readFileSync(script('hooks/hooks.json'), 'utf8'));
    assert.deepEqual(Object.keys(hooks), ['PreToolUse']);
    assert.deepEqual(hooks.PreToolUse, [{
      matcher: 'Write|Edit|MultiEdit|NotebookEdit|Bash|Agent|Task|Skill',
      hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/hooks/agent-guard.mjs'] }],
    }]);
    assert.ok(fs.existsSync(HOOK));
  });
  test('the only decision in the script is "ask", and it never uses the network', () => {
    const source = fs.readFileSync(HOOK, 'utf8');
    assert.deepEqual([...source.matchAll(/permissionDecision\b\W+(\w+)/g)].map((m) => m[1]), ['ask']);
    assert.doesNotMatch(source, /['"`]allow['"`]|console\.log|process\.stdout|node:https?|node:net|\bfetch\(/);
  });
});
