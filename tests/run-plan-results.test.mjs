// results.mjs of the run-plan skill (tool output → failures and lines) and commands.mjs (what a §9 command may do).
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { readCommand, splitCommand } from '../plugins/sdd-engineering/skills/run-plan/scripts/commands.mjs';
import {
  classify, diffSnapshots, failuresOf, firstLine, formatCheck, formatExtra, judgeCheck, logName, logText, parseLog, parseLogName, parseTestJson, parseTsc, pkgSlug, relTo, scriptOutput,
} from '../plugins/sdd-engineering/skills/run-plan/scripts/results.mjs';
import { loadProject } from '../plugins/sdd-engineering/scripts/project.mjs';
import { workspace } from './helpers/plan.mjs';
import { installed, makeProject } from './helpers/project.mjs';

// Reports hold absolute paths of the machine that ran the tests: composed here, never written out.
const HOME = path.win32.join('D:', 'My Shop', 'apps', 'api');
const slashes = (p) => p.replace(/\\/g, '/');
const testReport = {
  numPassedTests: 3, numFailedTests: 2, numPendingTests: 1, numTodoTests: 0,
  testResults: [
    {
      name: slashes(path.win32.join(HOME, 'test', 'a.test.ts')), status: 'failed',
      assertionResults: [
        { fullName: 'a › adds', status: 'passed', failureMessages: [] },
        { fullName: 'a › fails', status: 'failed', failureMessages: ['\u001b[31mAssertionError: expected 1 to be 2\u001b[39m\n    at a.test.ts:4'] },
      ],
    },
    { name: path.win32.join(HOME, 'test', 'b.test.ts'), status: 'failed', message: 'Error: Cannot find module ./x', assertionResults: [] },
    { name: slashes(path.win32.join(HOME, 'test', 'c.test.ts')).toLowerCase(), status: 'passed', assertionResults: [{ ancestorTitles: ['c'], title: 'works', status: 'failed', failureMessages: ['boom'] }] },
  ],
};

describe('helpers', () => {
  test('firstLine strips colours, skips blank lines and caps the length', () => {
    assert.equal(firstLine('\n\u001b[31m  red \u001b[0m\nnext'), 'red');
    assert.equal(firstLine('x'.repeat(200), 10).length, 10);
  });
  test('relTo is case-insensitive on the prefix and keeps the rest', () => {
    assert.equal(relTo(`${slashes(HOME).toLowerCase()}/test/c.test.ts`, HOME), 'test/c.test.ts');
    assert.equal(relTo('/elsewhere/x.ts', HOME), '/elsewhere/x.ts');
  });
});

describe('JSON report of Vitest and Jest', () => {
  test('counts, failing tests keyed by file › name, a file that failed outside a test', () => {
    const r = parseTestJson(testReport, HOME);
    assert.deepEqual([r.files, r.passed, r.skipped, r.failed], [3, 3, 1, 3]);
    assert.deepEqual(r.failures.map((f) => f.key), ['test/a.test.ts › a › fails', 'test/b.test.ts › (file failed outside a test)', 'test/c.test.ts › c works']);
    assert.equal(r.failures[0].message, 'AssertionError: expected 1 to be 2');
  });
  test('an empty or missing report gives zero', () => {
    assert.deepEqual(parseTestJson(null), { files: 0, passed: 0, failed: 0, skipped: 0, failures: [] });
  });
});

describe('type check output', () => {
  test('error lines keyed without line numbers; global errors and the pretty form too', () => {
    const e = parseTsc([
      '> tsc --noEmit', "src\\a.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.", '  Continuation line.',
      'error TS5083: Cannot read file tsconfig.base.json.', ' ELIFECYCLE  Command failed with exit code 2.', "src/b.ts:3:1 - error TS1005: ';' expected.",
    ].join('\r\n'));
    assert.deepEqual(e.map((x) => [x.key, x.where]), [
      ["src/a.ts: TS2322 Type 'string' is not assignable to type 'number'.", 'src/a.ts:12'], ['TS5083 Cannot read file tsconfig.base.json.', ''], ["src/b.ts: TS1005 ';' expected.", 'src/b.ts:3'],
    ]);
  });
});

describe('failuresOf: a failed run is never a pass', () => {
  test('exit code without a named failure is one failure', () => {
    const keys = (o) => failuresOf(o).map((f) => f.key);
    assert.deepEqual(keys({ kind: 'typecheck', exit: 1, output: 'npm error' }), ['typecheck: exit code']);
    assert.deepEqual(keys({ kind: 'typecheck', exit: 0, output: 'ok' }), []);
    assert.deepEqual(keys({ kind: 'test', exit: 1, report: { testResults: [{ name: 'a.test.ts', status: 'passed', assertionResults: [] }] } }), ['test: the run failed outside the tests']);
    assert.deepEqual(keys({ kind: 'test', exit: 1 }), ['test: exit code']);
    assert.deepEqual(keys({ kind: 'lint', exit: 0 }), []);
  });
});

describe('log files: written by checks.mjs, read by workflow-retro', () => {
  test('a name holds time, package and kind, also for a folder with spaces and capitals', () => {
    const tag = '2026-12-01T10-00-00-000Z';
    for (const pkg of ['.', 'packages/api', 'Apps/Admin UI', 'a-test-b']) {
      const name = logName({ tag, pkg, kind: 'test', ext: 'json' });
      assert.match(name, /^[\w.+-]+$/);
      assert.deepEqual(parseLogName(name), { tag, slug: pkgSlug(pkg), kind: 'test', ext: 'json' });
    }
    assert.equal(parseLogName(`${tag}-check-1.log`), null);
  });
  test('the text keeps the command, the exit code and the output', () => {
    assert.deepEqual(parseLog(logText({ label: 'npm run lint', exit: 2, output: 'a\nb\n' }).replace(/\n/g, '\r\n')), { label: 'npm run lint', exit: 2, output: 'a\nb\n' });
    assert.equal(parseLog('something else'), null);
  });
});

describe('classify and format', () => {
  const failures = parseTestJson(testReport, HOME).failures;
  test('NEW is what the baseline lacks; no baseline → unclassified', () => {
    const c = classify(failures, ['test/b.test.ts › (file failed outside a test)']);
    assert.deepEqual([c.NEW.length, c.OLD.length], [2, 1]);
    assert.equal(classify(failures, null).unclassified.length, 3);
  });
  test('head line, NEW lines, cap with a pointer to the log', () => {
    const lines = formatCheck({ pkg: 'apps/api', kind: 'test', exit: 1, summary: '3 files · 3 passed · 3 failed', cls: classify(failures, []), log: 'logs/x.log' }, 2);
    assert.deepEqual(lines, [
      'apps/api      test      exit 1 · 3 files · 3 passed · 3 failed (3 NEW · 0 OLD)', '  NEW  test/a.test.ts › a › fails — AssertionError: expected 1 to be 2',
      '  NEW  test/b.test.ts › (file failed outside a test) — Error: Cannot find module ./x', '  … +1 more — logs/x.log',
    ]);
  });
  test('only OLD failures print just the head line', () => {
    const cls = classify(failures, failures.map((f) => f.key));
    assert.deepEqual(formatCheck({ pkg: 'apps/api', kind: 'test', exit: 1, summary: 's', cls }), ['apps/api      test      exit 1 · s (0 NEW · 3 OLD)']);
  });
  test('typecheck lines show where and the message', () => {
    const lines = formatCheck({ pkg: 'web', kind: 'typecheck', exit: 2, summary: '1 error', cls: classify(parseTsc("src/a.ts(3,1): error TS1005: ';' expected."), []) });
    assert.equal(lines[1], "  NEW  src/a.ts:3 TS1005 ';' expected.");
  });
  test('a check that did not run: its state, the reason and the read-only variant; changed files are always listed', () => {
    assert.deepEqual(formatCheck({ pkg: '.', kind: 'lint', state: 'NOT RUN', reason: 'would modify files', offer: 'eslint .' }), ['.             lint      NOT RUN — would modify files', '  read-only variant: eslint .']);
    assert.match(formatCheck({ pkg: '.', kind: 'test', exit: 0, summary: 's', changed: ['a.snap'] })[1], /^ {2}FAIL the check changed 1 file: a\.snap$/);
  });
});

describe('diffSnapshots', () => {
  test('changed, added and removed (reverted or deleted) paths', () => {
    assert.deepEqual(diffSnapshots({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' }), { changed: ['b'], added: ['d'], removed: ['c'] });
  });
});

describe('judgeCheck — a §9 check against what the plan expects', () => {
  test('prints nothing: PASS on empty output, FAIL with the first line otherwise', () => {
    assert.deepEqual(judgeCheck({ kind: 'empty' }, { exit: 0, stdout: '' }), { verdict: 'PASS', detail: 'printed nothing' });
    const bad = judgeCheck({ kind: 'empty' }, { exit: 0, stdout: 'web/package.json\npnpm-lock.yaml\n' });
    assert.equal(bad.verdict, 'FAIL');
    assert.match(bad.detail, /2 output lines, first: web\/package\.json/);
    assert.equal(judgeCheck({ kind: 'empty' }, { exit: 1, stdout: 'diff --git a b' }).verdict, 'FAIL');
    assert.match(judgeCheck({ kind: 'empty' }, { exit: 128, stderr: "fatal: bad revision 'main'" }).detail, /exit 128: fatal: bad revision/);
  });
  test('errors and warnings are maxima; no summary is not a pass', () => {
    const out = 'x 20 dependency violations (0 errors, 20 warnings). 193 modules, 624 dependencies cruised.';
    const expect = { kind: 'violations', errors: 0, warnings: 20 };
    assert.deepEqual(judgeCheck(expect, { exit: 0, stdout: out }), { verdict: 'PASS', detail: '0 errors, 20 warnings (allowed ≤ 0 errors, ≤ 20 warnings)' });
    assert.equal(judgeCheck(expect, { exit: 1, stdout: out.replace('0 errors, 20', '2 errors, 18') }).verdict, 'FAIL');
    assert.equal(judgeCheck(expect, { exit: 0, stdout: out.replace('20 warnings)', '21 warnings)') }).verdict, 'FAIL');
    assert.equal(judgeCheck(expect, { exit: 0, stdout: '✔ no dependency violations found (3 modules)' }).verdict, 'PASS');
    assert.match(judgeCheck(expect, { exit: 1, stderr: 'pnpm: command not found' }).detail, /no violations summary/);
    assert.equal(judgeCheck(expect, { exit: 0, stdout: '' }).verdict, 'INFO');
  });
  test('no stated expectation: INFO on exit 0, FAIL on a non-zero exit', () => {
    assert.deepEqual(judgeCheck(null, { exit: 0, stdout: '' }), { verdict: 'INFO', detail: 'no output' });
    assert.equal(judgeCheck(null, { exit: 0, stdout: 'a\nb' }).verdict, 'INFO');
    assert.equal(judgeCheck(null, { exit: 2, stderr: 'boom' }).verdict, 'FAIL');
  });
  test('the lines a package manager prints around a script are not its output', () => {
    assert.equal(scriptOutput('\n> shop@1.0.0 deps\n> depcruise src\n\nfound\n'), 'found\n');
    assert.equal(scriptOutput('\r\n> shop@1.0.0 deps\r\n> depcruise src\r\n\r\n').trim(), '');
    assert.equal(scriptOutput('yarn run v1.22.0\n$ depcruise src\nfound\nDone in 0.12s.\n').trim(), 'found');
  });
  test('formatExtra: one line with the H items, the IDs, the command and the detail', () => {
    assert.equal(formatExtra({ cmd: "git diff --name-only main -- '*package.json'", hs: ['H21'], ids: ['NFR-8'], verdict: 'PASS', detail: 'printed nothing' }), "§9 check PASS    H21 NFR-8 · git diff --name-only main -- '*package.json' — printed nothing");
    assert.equal(formatExtra({ cmd: null, hs: ['H9'], ids: ['NFR-3'], verdict: 'NOT RUN', detail: 'no §9 command cites NFR-3' }), '§9 check NOT RUN H9 NFR-3 · no command — no §9 command cites NFR-3');
    assert.equal(formatExtra({ cmd: null, line: 'manual: open /orders', ids: ['AC-2'], verdict: 'NOT RUN', detail: 'a manual check — a person does it' }), '§9 check NOT RUN AC-2 · manual: open /orders — a manual check — a person does it');
  });
});

describe('§9 commands: an allowlist without a shell', () => {
  const project = workspace();
  const read = (cmd, p = project) => readCommand(p, cmd);
  const skip = (cmd, p) => read(cmd, p).skip ?? null;

  test('splitCommand: quotes kept as one argument, shell operators and variables refused', () => {
    assert.deepEqual(splitCommand("git diff --name-only main -- '*package.json'"), ['git', 'diff', '--name-only', 'main', '--', '*package.json']);
    assert.deepEqual(splitCommand('git grep "a b" -- x'), ['git', 'grep', 'a b', '--', 'x']);
    for (const bad of ['git diff | cat', 'git diff && rm x', 'git diff > out', 'git diff; ls', 'echo `id`', 'echo $(id)', 'echo $HOME', "git diff 'open", 'git diff\nrm x', 'a & b']) assert.equal(splitCommand(bad), null, bad);
  });
  test('read-only git runs; everything that writes, and options that write or open a pager, does not', () => {
    for (const ok of ['git diff --name-only main', 'git diff --no-index a.ts b.ts', 'git status --short', 'git log --oneline -3', 'git ls-files --others', 'git grep -n total']) assert.equal(skip(ok), null, ok);
    for (const [bad, why] of [
      ['git checkout main', /git checkout is not on the read-only list/], ['git push', /git push is not/], ['git stash', /git stash is not/], ['git -c core.pager=x diff', /not on the read-only list/], ['git', /no subcommand/],
      ['git diff --output=x.txt main', /writes a file or opens a pager/], ['git grep --open-files-in-pager=x a', /opens a pager/], ['git grep --open=x a', /opens a pager/], ['git grep -Ox a', /opens a pager/],
    ]) assert.match(skip(bad), why, bad);
  });
  test('scripts of package.json run through the package manager; unknown ones, installs and downloads do not', () => {
    const r = read('pnpm -C apps/web test:e2e');
    assert.deepEqual([r.action, r.pkgs, r.script, r.suites], ['script', ['apps/web'], 'test:e2e', null]);
    assert.deepEqual(read('pnpm --filter @shop/api test').suites, [{ pkg: 'apps/api', kind: 'test' }]);
    for (const [bad, why] of [
      ['pnpm -C apps/web nope', /nope/], ['npm run nope', /no script 'nope' in package\.json/], ['npm install left-pad', /npm install is not a script/], ['npm ci', /npm ci is not a script/], ['pnpm add zod', /pnpm add/], ['yarn', /yarn install/],
      ['pnpm dlx cowsay', /pnpm dlx/], ['npm publish', /npm publish/], ['pnpm --filter nope test', /no package 'nope'/], ['pnpm -r exec vitest run', /several packages/],
    ]) assert.match(skip(bad), why, bad);
  });
  test('scripts that start a server, publish or change data are not checks, also when another script calls them', () => {
    for (const s of ['pnpm -C apps/api db:generate', 'npm run dev', 'npm run test:watch', 'npm run deploy', 'npm run db:reset', 'npm run verify']) {
      const p = { ...project, packages: project.packages.map((x) => (x.dir === '.' ? { ...x, scripts: { dev: 'vite', 'test:watch': 'vitest', deploy: 'x', 'db:reset': 'x', verify: 'npm run deploy' } } : x)) };
      assert.match(skip(s, p), /is not a check: it starts a server, publishes or changes data|calls deploy, which is not a check/, s);
    }
  });
  test('arguments after a script may not make it write a file or reach a shell', () => {
    for (const w of ['--fix', '--write', '--output-to x.txt', '--output-to=x.txt', '-o x.txt', '--outputFile=x']) assert.match(skip(`pnpm -C apps/api deps ${w}`) ?? '', /would modify files/, w);
    for (const w of ['-u', '--update']) assert.match(skip(`pnpm -C apps/api test:int ${w}`) ?? '', /would modify files/, `${w} updates snapshots`);
    assert.match(skip('pnpm -C apps/api test "%PATH%"'), /cannot be passed safely/);
    assert.equal(skip('pnpm -C apps/api deps --focus src/orders'), null);
  });
  test('test runners and the type check start from node_modules, never through npx; modes that watch or write are refused', () => {
    const p = loadProject(makeProject({ 'package.json': { name: 'shop', version: '1.0.0', scripts: { test: 'vitest run' } }, 'tsconfig.json': '{}', 'src/a.test.ts': '// pass: a\n', ...installed(['vitest', 'typescript']) }).root);
    assert.deepEqual(read('npx vitest run', p).suites, [{ pkg: '.', kind: 'test' }]);
    assert.deepEqual(read('npx vitest run src/a.test.ts', p).suites, [{ pkg: '.', kind: 'test' }], 'a part of the suite is covered by the suite');
    assert.deepEqual(read('npx tsc --noEmit', p).suites, [{ pkg: '.', kind: 'typecheck' }]);
    const other = read('npx vitest run --config vitest.int.ts', p);
    assert.deepEqual([other.action, other.suites, other.args], ['tool', null, ['run', '--config', 'vitest.int.ts']]);
    assert.ok(path.isAbsolute(other.bin));
    assert.equal(read('npx vitest run test/orders.it.test.ts', p).integration, true);
    assert.equal(read('node --test tests/', p).action, 'tool');
    for (const [bad, why] of [
      ['npx tsc', /without --noEmit writes files/], ['npx tsc --noEmit --watch', /not a type check/], ['npx vitest bench', /not a test run/], ['npx vitest --watch', /never ends/], ['npx vitest run -u', /would modify files/],
      ['npx jest', /jest is not installed/], ['npx playwright install', /not a test run/], ['node tools/x.mjs', /node is not on the list/], ['node -e "x"', /not on the list/], ['node --test --import ./x.mjs', /not on the list/],
      ['npx eslint .', /eslint is not on the list/], ['npx cowsay', /cowsay is not on the list/], ['bash x.sh', /bash is not on the list/], ['rm -rf src', /rm is not on the list/], ['CI=1 npx vitest run', /sets an environment variable/],
      ['npx vitest run && rm x', /not a plain command/],
    ]) assert.match(skip(bad, p) ?? 'allowed', why, bad);
  });
});
