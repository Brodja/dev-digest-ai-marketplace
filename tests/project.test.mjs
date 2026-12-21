// What the scripts find out about a project: packages, package manager, checks. Nothing here runs a check.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  brokenScripts, checkOf, commandOf, dependentsOf, describeCheck, findPackages, inspectScript, loadProject, packageAt, parsePm, pmCommand, pnpmWorkspaceGlobs, providerOf, runnerArgs,
  shellSegments, writeFlag,
} from '../plugins/sdd-engineering/scripts/project.mjs';
import { installed, makeProject } from './helpers/project.mjs';

const manifest = (name, extra = {}) => ({ name, version: '1.0.0', ...extra });
const load = (files) => loadProject(makeProject(files).root);
const root = (project) => project.packages.find((p) => p.dir === '.');
const check = (project, dir, kind) => checkOf(project, project.packages.find((p) => p.dir === dir), kind);
/** The checks of a project with one package. */
const single = (scripts, more = {}) => load({ 'package.json': manifest('shop', { scripts }), ...more });

describe('packages', () => {
  const dirs = (p) => p.packages.map((x) => x.dir);
  test('one package.json: the root', () => {
    assert.deepEqual(dirs(load({ 'package.json': manifest('shop') })), ['.']);
  });
  test('npm and yarn workspaces, with an exclusion; a package outside the list is not a member', () => {
    const files = { 'packages/api/package.json': manifest('api'), 'packages/Admin UI/package.json': manifest('admin'), 'packages/old/package.json': manifest('old'), 'examples/demo/package.json': manifest('demo') };
    assert.deepEqual(dirs(load({ 'package.json': manifest('shop', { workspaces: ['./packages/*', '!packages/old'] }), ...files })), ['.', 'packages/Admin UI', 'packages/api']);
    assert.deepEqual(dirs(load({ 'package.json': manifest('shop', { workspaces: { packages: ['packages/api/'] } }), ...files })), ['.', 'packages/api']);
  });
  test('pnpm-workspace.yaml: block and inline lists, comments, quotes; settings alone make no workspace', () => {
    assert.deepEqual(pnpmWorkspaceGlobs("# ours\npackages:\n  - 'apps/*' # sites\n  - \"libs/**\"\n- tools\nonlyBuiltDependencies:\n  - esbuild\n"), ['apps/*', 'libs/**', 'tools']);
    assert.deepEqual(pnpmWorkspaceGlobs("packages: ['apps/*', libs]\n"), ['apps/*', 'libs']);
    assert.deepEqual(pnpmWorkspaceGlobs('onlyBuiltDependencies:\n  - esbuild\n'), []);
    const p = load({ 'package.json': manifest('shop'), 'pnpm-workspace.yaml': 'packages:\r\n  - "apps/**"\r\n', 'apps/web/package.json': manifest('web'), 'apps/a/b/package.json': manifest('b'), 'other/package.json': manifest('other') });
    assert.deepEqual(dirs(p), ['.', 'apps/a/b', 'apps/web']);
  });
  test('separate packages without a workspace all count, fixtures inside test folders do not', () => {
    const p = load({ 'api/package.json': manifest('api'), 'web/package.json': manifest('web'), 'api/test/fixtures/x/package.json': manifest('x') });
    assert.deepEqual(dirs(p), ['api', 'web']);
    assert.equal(packageAt(p, 'README.md'), null);
  });
  test('no package.json at all: one package without a manifest', () => {
    const p = load({ 'main.py': '' });
    assert.deepEqual(p.packages.map((x) => [x.dir, x.manifest]), [['.', null]]);
    for (const kind of ['typecheck', 'lint', 'test']) assert.equal(checkOf(p, root(p), kind).state, 'NOT FOUND');
  });
  test('the nearest package owns a path; packages are found by folder, name and filter; dependents follow the manifests', () => {
    const p = load({
      'package.json': manifest('shop', { workspaces: ['packages/*'] }), 'packages/api/package.json': manifest('@shop/api', { dependencies: { '@shop/core': '*' } }),
      'packages/api-docs/package.json': manifest('@shop/docs'), 'packages/core/package.json': manifest('@shop/core'),
    });
    assert.equal(packageAt(p, 'packages/api/src/a.ts').dir, 'packages/api');
    assert.equal(packageAt(p, 'packages/api-docs/a.ts').dir, 'packages/api-docs');
    assert.equal(packageAt(p, 'tsconfig.base.json').dir, '.');
    const found = (ref) => findPackages(p, ref).map((x) => x.dir);
    assert.deepEqual(found('@shop/api'), ['packages/api']);
    assert.deepEqual(found('./packages/core/'), ['packages/core']);
    assert.deepEqual(found('@shop/*'), ['packages/api', 'packages/api-docs', 'packages/core']);
    assert.deepEqual(found('nope'), []);
    assert.deepEqual(dependentsOf(p, ['packages/core']), ['packages/api']);
  });
});

describe('package manager by lockfile', () => {
  const pm = (files, extra = {}) => root(load({ 'package.json': manifest('shop', extra), ...files })).pm;
  test('each lockfile names its manager; none means npm; packageManager decides only without one or between two', () => {
    assert.equal(pm({ 'pnpm-lock.yaml': '' }), 'pnpm');
    assert.equal(pm({ 'yarn.lock': '' }), 'yarn');
    assert.equal(pm({ 'package-lock.json': '{}' }), 'npm');
    assert.equal(pm({}), 'npm');
    assert.equal(pm({}, { packageManager: 'pnpm@10.0.0' }), 'pnpm');
    assert.equal(pm({ 'package-lock.json': '{}' }, { packageManager: 'pnpm@10.0.0' }), 'npm');
    assert.equal(pm({ 'package-lock.json': '{}', 'yarn.lock': '' }, { packageManager: 'yarn@4.0.0' }), 'yarn');
  });
  test('a member takes the lockfile of the root, a separate package its own', () => {
    const p = load({ 'api/package.json': manifest('api'), 'api/yarn.lock': '', 'web/package.json': manifest('web'), 'pnpm-lock.yaml': '' });
    assert.deepEqual(p.packages.map((x) => [x.dir, x.pm]), [['api', 'yarn'], ['web', 'pnpm']]);
  });
  test('the command as a person types it in the root', () => {
    const c = (dir, manager, args) => pmCommand({ dir, pm: manager }, 'lint', args);
    assert.equal(c('.', 'npm'), 'npm run lint');
    assert.equal(c('packages/api', 'pnpm', ['--quiet']), 'pnpm -C packages/api run lint --quiet');
    assert.equal(c('Admin UI', 'npm', ['--quiet']), 'npm --prefix "Admin UI" run lint -- --quiet');
  });
});

describe('reading a script', () => {
  test('segments and words: quotes, operators, redirects; the tool behind env, cross-env and npx', () => {
    assert.deepEqual(shellSegments('tsc -p . && eslint "src/**/*.ts" --max-warnings 0 2>&1 | cat'), [['tsc', '-p', '.'], ['eslint', 'src/**/*.ts', '--max-warnings', '0'], ['cat']]);
    assert.deepEqual(commandOf(['cross-env', 'NODE_ENV=test', 'npx', '-y', 'jest', '--ci']), { env: { NODE_ENV: 'test' }, tool: 'jest', args: ['--ci'] });
  });
  test('flags that change files; the dry run and =false do not', () => {
    for (const [tool, ...args] of [['eslint', '--fix'], ['prettier', '--write'], ['prettier', '-w'], ['biome', '--apply'], ['biome', '--apply-unsafe'], ['jest', '-u'], ['vitest', '--update'], ['jest', '--updateSnapshot']]) assert.ok(writeFlag(tool, args), `${tool} ${args}`);
    for (const [tool, ...args] of [['eslint', '--fix-dry-run'], ['eslint', '--fix=false'], ['prettier', '--check'], ['jest', '-w'], ['curl', '-u']]) assert.equal(writeFlag(tool, args), null, `${tool} ${args}`);
  });
  test('package manager commands against the project', () => {
    const p = load({ 'package.json': manifest('shop', { workspaces: ['packages/*'], scripts: { test: 'x', lint: 'x' } }), 'packages/api/package.json': manifest('@shop/api', { scripts: { test: 'x' } }), 'packages/web/package.json': manifest('@shop/web', { scripts: { test: 'x', e2e: 'x' } }) });
    const of = (cmd) => { const r = parsePm(p, cmd.split(' ')); return r && (r.refuse ? `refuse ${r.refuse}` : `${r.pkgs.map((x) => x.dir).join(',')} ${r.script ?? `exec:${r.exec.join(' ')}`} [${r.args.join(' ')}]`); };
    const expected = {
      'npm test': '. test []', 'npm run lint -- --quiet': '. lint [--quiet]', 'npm --prefix packages/api run test': 'packages/api test []', 'npm run test -w @shop/web': 'packages/web test []',
      'npm run test --workspaces --if-present': 'packages/api,packages/web test []', 'npm exec -- vitest run': '. exec:vitest run []', 'pnpm -C packages/web run e2e': 'packages/web e2e []',
      'pnpm --filter @shop/api test --bail': 'packages/api test [--bail]', 'pnpm -r test': 'packages/api,packages/web test []', 'pnpm exec tsc --noEmit': '. exec:tsc --noEmit []', 'pnpm vitest run': '. exec:vitest run []',
      'yarn workspace @shop/web e2e': 'packages/web e2e []', 'yarn lint': '. lint []', 'npm install': 'refuse npm install', 'npm ci': 'refuse npm ci', yarn: 'refuse yarn install', 'pnpm add zod': 'refuse pnpm add',
      'npm publish': 'refuse npm publish', 'pnpm dlx cowsay': 'refuse pnpm dlx', 'pnpm --filter nope test': "refuse no package 'nope' in this project", 'git status': null,
    };
    for (const [cmd, want] of Object.entries(expected)) assert.equal(of(cmd), want, cmd);
  });
  test('scripts called by a script are read too: npm run, run-s, concurrently, pre-scripts, the whole workspace', () => {
    const writes = (scripts, name = 'check') => { const p = single(scripts); return inspectScript(p, root(p), name).writes; };
    assert.equal(writes({ check: 'npm run fix', fix: 'eslint . --fix' }), '--fix');
    assert.equal(writes({ check: 'run-s lint:*', 'lint:js': 'eslint .', 'lint:css': 'stylelint . --fix' }), '--fix');
    assert.equal(writes({ check: 'concurrently "npm:fmt" "tsc"', fmt: 'prettier --write .' }), '--write');
    assert.equal(writes({ precheck: 'prettier -w .', check: 'tsc' }), '-w');
    assert.equal(writes({ check: 'npm run a', a: 'npm run check' }), null);
    const p = load({ 'package.json': manifest('shop', { workspaces: ['packages/*'], scripts: { lint: 'turbo run lint' } }), 'packages/api/package.json': manifest('api', { scripts: { lint: 'eslint . --fix' } }) });
    const info = inspectScript(p, root(p), 'lint');
    assert.deepEqual([info.writes, info.delegates], ['--fix', true]);
  });
});

describe('checks of a package', () => {
  test('lint and format that change files are not run; the read-only variant is offered', () => {
    const p = single({ lint: 'eslint "{src,test}/**/*.ts" --fix', format: 'prettier --write "src/**/*.ts"' });
    assert.deepEqual([check(p, '.', 'lint')].map((c) => [c.state, c.reason, c.offer]), [['NOT RUN', 'would modify files: script lint has --fix', 'eslint "{src,test}/**/*.ts"']]);
    assert.deepEqual([check(p, '.', 'format')].map((c) => [c.state, c.offer]), [['NOT RUN', 'prettier --check "src/**/*.ts"']]);
  });
  test('a read-only script of the same kind is preferred to one that changes files', () => {
    const p = single({ lint: 'node lint.mjs --fix', 'lint:check': 'node lint.mjs' }, { 'lint.mjs': '' });
    assert.deepEqual([check(p, '.', 'lint').state, check(p, '.', 'lint').script], ['ok', 'lint:check']);
  });
  test('nothing found: NOT FOUND for typecheck, lint and test; format is simply absent', () => {
    const p = single({});
    assert.deepEqual(['typecheck', 'lint', 'test'].map((k) => check(p, '.', k).state), ['NOT FOUND', 'NOT FOUND', 'NOT FOUND']);
    assert.equal(check(p, '.', 'format'), null);
    assert.equal(check(single({ test: 'echo "Error: no test specified" && exit 1' }), '.', 'test').state, 'NOT FOUND');
  });
  test('typecheck: a script, else the local TypeScript with --noEmit, else the reason', () => {
    assert.equal(describeCheck({ dir: '.', pm: 'npm' }, check(single({ 'type-check': 'node -v' }), '.', 'typecheck')), 'npm run type-check');
    const local = single({}, { 'tsconfig.json': '{ "extends": "./base.json", /* ours */ }', ...installed(['typescript']) });
    assert.deepEqual(check(local, '.', 'typecheck').runs, [['--noEmit', '-p', 'tsconfig.json']]);
    const missing = check(single({}, { 'tsconfig.json': '{}' }), '.', 'typecheck');
    assert.deepEqual([missing.state, missing.setup], ['NOT RUN', true]);
    assert.match(missing.reason, /typescript is not installed; dependencies are never installed for you/);
  });
  test('a tsconfig that only refers to others checks nothing itself: its parts are run', () => {
    const p = single({}, { 'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./server" }] }', ...installed(['typescript']) });
    assert.deepEqual(check(p, '.', 'typecheck').runs, [['--noEmit', '-p', 'tsconfig.app.json'], ['--noEmit', '-p', 'server']]);
  });
  test('BROKEN: a config or a script file that does not exist; build output and globs are not judged', () => {
    const p = single({
      'test:e2e': 'jest --config ./test/jest-e2e.json', 'lint:docs': 'node tools/docs.mjs', 'test:built': 'node dist/test.js', 'test:glob': 'node --test "src/**/*.test.js"',
      'test:env': 'node -r dotenv/config tools/ok.mjs', typecheck: 'tsc -p tsconfig.none.json', start: 'node gone.js',
    }, { 'tools/ok.mjs': '', ...installed(['jest']) });
    assert.deepEqual(brokenScripts(p, root(p)), [{ script: 'test:e2e', file: './test/jest-e2e.json' }, { script: 'lint:docs', file: 'tools/docs.mjs' }, { script: 'typecheck', file: 'tsconfig.none.json' }]);
    assert.equal(check(p, '.', 'typecheck').state, 'BROKEN');
  });
  test('a script that installs something is never run', () => {
    assert.match(check(single({ lint: 'npm ci && node -v' }), '.', 'lint').reason, /runs 'npm ci'; dependencies are never installed/);
  });
});

describe('test runner', () => {
  const runner = (scripts, tools, more = {}) => { const p = single(scripts, { ...installed(tools), ...more }); return check(p, '.', 'test'); };
  test('Vitest and Jest start directly with the flags of the script, without the ones that would watch or write', () => {
    const v = runner({ test: 'cross-env TZ=UTC vitest --config vitest.unit.ts --coverage --reporter verbose src' }, ['vitest'], { 'vitest.unit.ts': '' });
    assert.deepEqual([v.how, v.runner, v.flags, v.filters, v.env], ['bin', 'vitest', ['--config', 'vitest.unit.ts'], ['src'], { TZ: 'UTC' }]);
    const j = runner({ test: 'node --experimental-vm-modules node_modules/jest/bin/jest.js --watchAll --runInBand' }, ['jest']);
    assert.deepEqual([j.runner, j.nodeArgs, j.flags], ['jest', ['--experimental-vm-modules'], ['--runInBand']]);
    assert.deepEqual(runnerArgs('jest', ['-w', '2', '-t', 'adds a row', 'cart']), { flags: ['-t', 'adds a row'], filters: ['cart'] });
  });
  test('a script with steps around the runner runs as a whole; steps that may not run are left out and named', () => {
    const steps = runner({ test: 'node gen.mjs && vitest run' }, ['vitest'], { 'gen.mjs': '' });
    assert.deepEqual([steps.how, steps.viaScript, steps.runner], ['script', true, 'vitest']);
    const fix = runner({ test: 'node lint.mjs --fix && vitest run' }, ['vitest'], { 'lint.mjs': '' });
    assert.equal(fix.how, 'bin');
    assert.match(fix.note, /without the other steps of script test: would modify files/);
  });
  test('any other runner: exit code only; no script but the dependency: the runner of the dependency', () => {
    const other = runner({ test: 'node --test' }, []);
    assert.deepEqual([other.runner, other.tool, other.testFiles], ['other', 'node --test', 0]);
    const p = load({ 'package.json': manifest('shop', { devDependencies: { vitest: '1' } }), ...installed(['vitest']) });
    assert.equal(check(p, '.', 'test').runner, 'vitest');
  });
  test('a known runner that is not installed is a setup problem, not a failure', () => {
    const c = runner({ test: 'jest' }, []);
    assert.deepEqual([c.state, c.setup, c.runner], ['NOT RUN', true, 'jest']);
  });
  test('test files are counted per package; e2e specs of another config do not count', () => {
    const p = load({
      'package.json': manifest('shop', { workspaces: ['packages/*'] }), 'packages/api/package.json': manifest('api', { scripts: { test: 'vitest' } }), 'packages/api/src/a.test.ts': '', 'packages/api/test/app.e2e-spec.ts': '',
      'packages/web/package.json': manifest('web', { scripts: { test: 'vitest' } }), ...installed(['vitest']),
    });
    assert.deepEqual([check(p, 'packages/api', 'test').testFiles, check(p, 'packages/web', 'test').testFiles], [1, 0]);
  });
});

describe('a check that only the root of the workspace has', () => {
  const workspace = (rootScripts, tools = ['vitest']) => load({
    'package.json': manifest('shop', { workspaces: ['packages/*'], scripts: rootScripts }), 'packages/api/package.json': manifest('api', { scripts: { lint: 'node -v' } }), 'packages/web/package.json': manifest('web', { scripts: { test: 'vitest run' } }), ...installed(tools),
  });
  const by = (p, dir, kind) => providerOf(p, p.packages.find((x) => x.dir === dir), kind).dir;
  test('a member without a script uses the one of the root; its own script wins', () => {
    const p = workspace({ test: 'vitest run', lint: 'node -v' });
    assert.deepEqual([by(p, 'packages/api', 'test'), by(p, 'packages/api', 'lint'), by(p, 'packages/web', 'test')], ['.', 'packages/api', 'packages/web']);
  });
  test('a root script that only calls the scripts of the members proves nothing about a member without one', () => {
    assert.equal(by(workspace({ test: 'npm run test --workspaces' }), 'packages/api', 'test'), 'packages/api');
    assert.equal(by(workspace({ test: 'turbo run test' }), 'packages/api', 'test'), 'packages/api');
  });
});
