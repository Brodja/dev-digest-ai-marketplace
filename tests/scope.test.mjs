// scripts/ of sdd-engineering: path rules, change set, base branch, routing, scope.mjs and the dependency gate.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addedRanges, baseCandidates, reconcileMigrationTags, resolveBase, repoRoot, skillsOf, SKILL_RULES, tagsOf } from '../plugins/sdd-engineering/scripts/lib.mjs';
import { globToRegExp, isEnvFile, isGenerated, isLockfile, isMigration, isTestPath, isUnitTestFile, normPath } from '../plugins/sdd-engineering/scripts/paths.mjs';
import { makeProject, tempDir } from './helpers/project.mjs';

const SCOPE = 'scripts/scope.mjs';
const GATE = 'scripts/depcruise-changed.mjs';

describe('path rules shared by the hook and the run', () => {
  const yes = (fn, list) => { for (const p of list) assert.equal(fn(p), true, p); };
  const no = (fn, list) => { for (const p of list) assert.equal(fn(p), false, p); };

  test('test paths: *.test.*, *.spec.* and files in test folders, at any depth', () => {
    yes(isTestPath, ['src/cart.test.ts', 'src/cart.spec.tsx', 'test/helpers/db.ts', 'packages/api/tests/a.ts', 'src/__tests__/a.js', 'src/__snapshots__/a.test.ts.snap', 'cart.test.js']);
    no(isTestPath, ['src/cart.ts', 'src/testing.ts', 'test', 'src/latest/a.ts', 'src/contest/a.ts', 'package.json', 'src/a.test', 'SRC/CART.TEST.TS', 'Test/a.ts', 'src/app.e2e-spec.ts']);
  });
  test('unit test files: only code that Vitest and Jest pick up, not helpers and e2e specs', () => {
    yes(isUnitTestFile, ['src/a.test.ts', 'src/a.spec.mts', 'src/__tests__/a.jsx']);
    no(isUnitTestFile, ['test/app.e2e-spec.ts', 'test/helpers.ts', 'src/a.test.ts.snap']);
  });
  test('lockfiles and environment files in any letter case; committed samples are fine', () => {
    yes(isLockfile, ['pnpm-lock.yaml', 'web/PNPM-LOCK.yaml', 'yarn.lock', 'package-lock.json', 'bun.lockb', 'go.sum']);
    no(isLockfile, ['src/lock.ts', 'package.json']);
    yes(isEnvFile, ['.env', 'api/.ENV.local', '.env.production']);
    no(isEnvFile, ['.env.example', '.env.sample', 'src/env.ts', 'docs/.environment.md']);
  });
  test('migrations: SQL, snapshots and numbered files; the code around them is not one', () => {
    yes(isMigration, ['db/migrations/0000_init.sql', 'prisma/migrations/20260101_init/migration.sql', 'drizzle/meta/_journal.json', 'src/migrations/1700000000000-AddOrders.ts', 'db/migrate/20260101_x.rb', 'DB/MIGRATIONS/0000_INIT.SQL']);
    no(isMigration, ['src/migrations/index.ts', 'src/migrations/runner.ts', 'src/db/migrate.ts', 'migrations/README.md', 'db/migrations/0001_init.test.ts']);
  });
  test('generated output, normalised paths and globs', () => {
    yes(isGenerated, ['node_modules/a/b.js', 'web/dist/x.js', 'web/.NEXT/x.js', '.run-plan/001/state.json']);
    no(isGenerated, ['src/distance.ts', 'src/coverage/a.ts']);
    assert.equal(normPath('.\\src\\a.ts'), 'src/a.ts');
    assert.ok(globToRegExp('app/[id]/**/*.tsx').test('app/[id]/x/Y.tsx'));
    assert.ok(!globToRegExp('app/*').test('app/a/b'));
  });
});

describe('tags and skills of a changed file', () => {
  test('hard-flag tags: migrations, lockfiles, secrets, build output', () => {
    assert.deepEqual(tagsOf('db/migrations/0000_init.sql', 'M'), ['migration-edit']);
    assert.deepEqual(tagsOf('db/migrations/0009_new.sql', '?'), ['migration-new']);
    assert.deepEqual(tagsOf('web/yarn.lock', 'M'), ['lockfile']);
    for (const p of ['.env', 'conf/secrets.json', 'certs/server.pem']) assert.deepEqual(tagsOf(p, 'A'), ['secret-file'], p);
    assert.deepEqual(tagsOf('web/dist/a.js', 'A'), ['generated']);
    assert.deepEqual(tagsOf('src/cart.ts', 'M'), []);
  });
  test('the journal of a generator is not an edit when a new .sql comes with it, and is one alone', () => {
    const journal = () => ({ path: 'drizzle/meta/_journal.json', status: 'M', tags: ['migration-edit'] });
    const withSql = [journal(), { path: 'drizzle/0003_x.sql', status: '?', tags: ['migration-new'] }];
    reconcileMigrationTags(withSql);
    assert.deepEqual(withSql[0].tags, ['migration-new']);
    const alone = [journal(), { path: 'other/0003_x.sql', status: '?', tags: [] }];
    reconcileMigrationTags(alone);
    assert.deepEqual(alone[0].tags, ['migration-edit']);
  });
  const names = (p, ...deps) => skillsOf(p, new Set(deps)).map((s) => s.split(':')[1]);
  test('the dependencies of the package decide, not the folder name', () => {
    assert.deepEqual(names('kitchen/orders.ts', 'fastify', 'zod'), ['onion-architecture', 'fastify-best-practices', 'zod', 'security']);
    assert.deepEqual(names('window/Menu.tsx', 'react'), ['frontend-architecture', 'react-best-practices', 'security']);
    assert.deepEqual(names('window/Menu.test.tsx', 'react', '@testing-library/react'), ['frontend-architecture', 'react-best-practices', 'react-testing-library', 'security']);
    assert.deepEqual(names('lib/price.ts'), ['onion-architecture', 'security']);
    assert.ok(names('src/db/schema.ts', 'pg', 'drizzle-orm').includes('postgresql-table-design'));
    assert.ok(!names('src/orders.ts', 'pg').includes('postgresql-table-design'));
  });
  test('documents and configs need no skill; every rule names a scoped skill', () => {
    assert.deepEqual(names('docs/menu.md', 'react'), []);
    assert.deepEqual(names('package.json', 'react'), []);
    for (const r of SKILL_RULES) assert.match(r.skill, /^engineering-standards:[a-z-]+$/);
  });
});

describe('added lines', () => {
  test('hunks per file; a deleted file has none; a name with a space loses the tab git adds', () => {
    const diff = ['--- a/a.ts', '+++ b/a.ts', '@@ -1,0 +2,3 @@', '+x', '@@ -9 +12 @@', '--- a/My File.ts\t', '+++ b/My File.ts\t', '@@ -0,0 +1 @@', '--- a/gone.ts', '+++ /dev/null', '@@ -1,2 +0,0 @@'].join('\n');
    assert.deepEqual(addedRanges(diff), { 'a.ts': [[2, 4], [12, 12]], 'My File.ts': [[1, 1]] });
  });
});

describe('base branch: the default branch of the remote, then main, then master', () => {
  const files = { 'a.txt': 'a\n' };
  test('no remote: main, else master', () => {
    const p = makeProject(files);
    assert.deepEqual(baseCandidates(p.root), ['main', 'master']);
    assert.equal(resolveBase(undefined, p.root).ref, 'main');
    p.git('branch', '-m', 'main', 'master');
    assert.equal(resolveBase(undefined, p.root).ref, 'master');
  });
  test('the remote names its default branch: that one wins over a local main', () => {
    const p = makeProject(files);
    const sha = p.git('rev-parse', 'HEAD').trim();
    p.git('remote', 'add', 'origin', 'https://example.com/shop.git');
    p.git('update-ref', 'refs/remotes/origin/develop', sha);
    p.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
    assert.equal(resolveBase(undefined, p.root).ref, 'origin/develop');
  });
  test('an argument wins; an unknown one and a repository without a base are errors with a hint', () => {
    const p = makeProject(files);
    assert.equal(resolveBase('HEAD', p.root).ref, 'HEAD');
    assert.throws(() => resolveBase('nope', p.root), /no common commit of HEAD and nope — pass the base branch/);
    p.git('branch', '-m', 'main', 'trunk');
    assert.throws(() => resolveBase(undefined, p.root), /pass the base branch/);
  });
  test('outside a git repository the reason is plain', () => {
    assert.throws(() => repoRoot(tempDir()), /not a git repository/);
  });
});

describe('scope.mjs', () => {
  const shop = () => makeProject({
    'package.json': { name: 'shop', private: true, workspaces: ['packages/*'] },
    'package-lock.json': '{}\n',
    'packages/core/package.json': { name: '@shop/core', version: '1.0.0' },
    'packages/core/src/price.ts': 'export const vat = 20;\n',
    'packages/Web App/package.json': { name: '@shop/web', version: '1.0.0', dependencies: { react: '1', '@shop/core': '*' }, scripts: { lint: 'eslint . --fix' } },
    'packages/Web App/src/My Menu.tsx': 'a\nb\n',
    'db/migrations/0000_init.sql': 'create table a ();\n',
  });

  test('files with package, added lines, tags and skills; checks of the package and of the packages that depend on it', () => {
    const p = shop();
    p.write({ 'packages/core/src/price.ts': 'export const vat = 21;\n', 'packages/Web App/src/My Menu.tsx': 'a\nb\nc\n', 'db/migrations/0000_init.sql': 'drop table a;\n', 'packages/core/.env': 'X=1\n' });
    const r = p.run(SCOPE, ['HEAD'], { cwd: 'packages/core' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^base {3}HEAD @ [0-9a-f]{7}/m);
    assert.match(r.stdout, /^packages\/core +M {3}1 +packages\/core\/src\/price\.ts -> engineering-standards:onion-architecture/m);
    assert.match(r.stdout, /^packages\/Web App +M {3}3 +packages\/Web App\/src\/My Menu\.tsx -> engineering-standards:frontend-architecture/m);
    assert.match(r.stdout, /packages\/Web App {2}lint +NOT RUN — would modify files: script lint has --fix; read-only variant: eslint \./);
    assert.match(r.stdout, /CRITICAL migration-edit: db\/migrations\/0000_init\.sql/);
    assert.match(r.stdout, /CRITICAL secret-file: packages\/core\/\.env/);
    assert.match(r.stdout, /summary {2}files 4 · .*untracked 1/);
  });
  test('a change in a shared package lists the checks of its dependents', () => {
    const p = shop();
    p.write({ 'packages/core/src/price.ts': 'export const vat = 22;\n' });
    assert.match(p.run(SCOPE, ['HEAD']).stdout, /packages\/Web App {2}typecheck/);
  });
  test('no changes; our own run state is not a change', () => {
    const p = shop();
    p.write({ '.run-plan/001/state.json': '{}' });
    assert.match(p.run(SCOPE).stdout, /no changes against the base/);
  });
  test('outside a repository: exit 2 with the reason', () => {
    const p = makeProject({ 'a.txt': '' }, { git: false });
    const r = p.run(SCOPE);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^scope: not a git repository/);
  });
});

describe('depcruise-changed.mjs', () => {
  // A stand-in for dependency-cruiser: prints a fixed report, exits like the tool does when an error rule fires.
  const cruiser = (violations) => ({
    'node_modules/dependency-cruiser/package.json': { name: 'dependency-cruiser', version: '0.0.0', bin: { depcruise: './depcruise.cjs' } },
    'node_modules/dependency-cruiser/depcruise.cjs': `
      const violations = ${JSON.stringify(violations)};
      console.log(JSON.stringify({ args: process.argv.slice(2), modules: [
        { source: 'src/orders.ts', dependencies: [{ module: './db', resolved: 'src/db.ts' }, { module: './mail', resolved: 'src/mail.ts' }] },
        { source: 'src/old.ts', dependencies: [{ module: './db', resolved: 'src/db.ts' }] },
      ], summary: { violations, totalCruised: 3, totalDependenciesCruised: 3, error: 1, warn: 1 } }));
      require('node:fs').writeFileSync('node_modules/args.json', JSON.stringify(process.argv.slice(2)));
      process.exit(1);`,
  });
  const rule = (from, to, severity) => ({ from, to, rule: { name: `no-${to.replace(/\W+/g, '-')}`, severity } });
  const base = { 'package.json': { name: 'shop', version: '1.0.0' }, 'src/db.ts': 'export {};\n', 'src/mail.ts': 'export {};\n', 'src/orders.ts': "import './db';\n", 'src/old.ts': "import './db';\n" };

  test('no config in the project: "not configured", exit 0', () => {
    const p = makeProject(base);
    p.write({ 'src/orders.ts': "import './db';\nimport './mail';\n" });
    const r = p.run(GATE, ['HEAD']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^dependency gate: not configured in \. /);
  });
  test('its own config: a new import is CRITICAL or WARNING, an old one OLD, other files are only counted', () => {
    const p = makeProject({ ...base, '.dependency-cruiser.cjs': 'module.exports = {};\n', ...cruiser([rule('src/orders.ts', 'src/mail.ts', 'error'), rule('src/orders.ts', 'src/db.ts', 'warn'), rule('src/old.ts', 'src/db.ts', 'error')]) });
    p.write({ 'src/orders.ts': "import './db';\nimport './mail';\n" });
    const r = p.run(GATE, ['HEAD']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^CRITICAL no-src-mail-ts {2}src\/orders\.ts:2 -> src\/mail\.ts$/m);
    assert.match(r.stdout, /^OLD {6}no-src-db-ts {2}src\/orders\.ts:1 -> src\/db\.ts$/m);
    assert.match(r.stdout, /ignored: 1 violation/);
    assert.deepEqual(p.json('node_modules/args.json'), ['src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json']);
  });
  test('folders and config come from the script of the project when it has one', () => {
    const p = makeProject({ ...base, 'package.json': { name: 'shop', version: '1.0.0', scripts: { deps: 'depcruise src tools --config rules.cjs' } }, 'rules.cjs': 'module.exports = {};\n', ...cruiser([]) });
    p.write({ 'src/orders.ts': 'export {};\n' });
    assert.match(p.run(GATE, ['HEAD']).stdout, /no violations involve changed files/);
    assert.deepEqual(p.json('node_modules/args.json').slice(0, 4), ['src', 'tools', '--config', 'rules.cjs']);
  });
  test('a config without the tool: exit 2, nothing is installed', () => {
    const p = makeProject({ ...base, '.dependency-cruiser.cjs': 'module.exports = {};\n' });
    p.write({ 'src/orders.ts': 'export {};\n' });
    const r = p.run(GATE, ['HEAD']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /dependency-cruiser is not installed; dependencies are never installed for you/);
  });
  test('only documents changed: skipped', () => {
    const p = makeProject(base);
    p.write({ 'README.md': '# Shop\n' });
    assert.match(p.run(GATE, ['HEAD']).stdout, /skipped \(no code of a package changed\)/);
  });
});
