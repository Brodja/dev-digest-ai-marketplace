// Throwaway projects for the tests of the plugin scripts. Every project is invented and lives in the temp folder; its
// node_modules holds small stand-ins for Vitest, Jest and TypeScript, so no test installs anything or uses the network.
//
// The stand-ins read comments of the project's own files:
//   a test file       `// pass: <name>`, `// fail: <name>`, `// crash`, `// write: <path>` (the run changes that file)
//   a source file     `// tsc: TS2322 <message>` (one type error)
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'plugins', 'sdd-engineering');
export const script = (rel) => path.join(PLUGIN, ...rel.split('/'));

const made = [];
process.on('exit', () => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });

/** A new empty folder, with its real path (the temp folder is a link on macOS and a short name on some Windows machines). */
export function tempDir(prefix = 'sdd-') {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

export function writeFiles(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    if (text === null) { fs.rmSync(abs, { recursive: true, force: true }); continue; }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`);
    if (/(^|\/)\.bin\/[^.]+$/.test(rel)) fs.chmodSync(abs, 0o755);
  }
}

// ------------------------------------------------------------------------------------------ stand-ins

const RUNNER = String.raw`
const fs = require('node:fs'); const path = require('node:path');
const jest = /[\\/]jest[\\/]/.test(__filename);
const argv = process.argv.slice(2);
const out = argv.map((a) => /^--outputFile(?:\.json)?=(.*)$/.exec(a)?.[1]).find(Boolean);
const related = argv[0] === 'related' || argv.includes('--findRelatedTests');
const named = argv.filter((a) => !a.startsWith('-') && !['run', 'related'].includes(a) && fs.existsSync(a)).map((a) => path.resolve(a));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' || e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
let files = walk(process.cwd()).filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f)).sort();
if (related) files = files.filter((f) => named.includes(f) || named.some((n) => fs.readFileSync(f, 'utf8').includes(path.basename(n).replace(/\..*$/, ''))));
const report = { numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, testResults: [] };
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const assertionResults = [...text.matchAll(/\/\/ (pass|fail): (.+)/g)].map((m) => ({ fullName: m[2].trim(), status: m[1] === 'pass' ? 'passed' : 'failed', failureMessages: m[1] === 'fail' ? ['AssertionError: ' + m[2].trim()] : [] }));
  const crash = /\/\/ crash/.test(text);
  for (const m of text.matchAll(/\/\/ write: (.+)/g)) fs.appendFileSync(m[1].trim(), 'changed by a test\n');
  report.numPassedTests += assertionResults.filter((a) => a.status === 'passed').length;
  report.numFailedTests += assertionResults.filter((a) => a.status === 'failed').length;
  report.testResults.push({ name: f, status: crash || assertionResults.some((a) => a.status === 'failed') ? 'failed' : 'passed', message: crash ? 'Error: Cannot find module' : '', assertionResults });
}
console.log((jest ? 'jest ' : 'vitest ') + argv.join(' '));
if (!files.length) {
  console.log('No tests found' + (argv.includes('--passWithNoTests') ? '' : ', exiting with code 1'));
  if (out && jest) fs.writeFileSync(out, JSON.stringify(report));
  process.exit(argv.includes('--passWithNoTests') ? 0 : 1);
}
if (out) fs.writeFileSync(out, JSON.stringify(report));
process.exit(report.testResults.some((r) => r.status === 'failed') || process.env.FAKE_RUN_FAILS ? 1 : 0);
`;

const TSC = String.raw`
const fs = require('node:fs'); const path = require('node:path');
console.log('tsc ' + process.argv.slice(2).join(' '));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' || e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
let bad = 0;
for (const f of walk('.').filter((x) => /\.tsx?$/.test(x))) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
    const m = /\/\/ tsc: (TS\d+) (.+)/.exec(l);
    if (m) { bad++; console.log(f + '(' + (i + 1) + ',1): error ' + m[1] + ': ' + m[2].trim()); }
  });
}
process.exit(bad ? 2 : 0);
`;

const pkg = (dir, name, bin, files) => ({
  ...Object.fromEntries(Object.entries(typeof bin === 'string' ? { [name]: bin } : bin).flatMap(([command, file]) => [
    [`${dir}node_modules/.bin/${command}`, `#!/bin/sh\nexec node "$(dirname "$0")/../${name}/${file}" "$@"\n`],
    [`${dir}node_modules/.bin/${command}.cmd`, `@node "%~dp0..\\${name}\\${file}" %*\r\n`],
  ])),
  [`${dir}node_modules/${name}/package.json`]: { name, version: '0.0.0', bin },
  ...Object.fromEntries(Object.entries(files).map(([f, text]) => [`${dir}node_modules/${name}/${f}`, text])),
});

/** node_modules with the named stand-ins (`vitest`, `jest`, `typescript`), for the package folder `dir` (`''` or `a/b/`). */
export function installed(names, dir = '') {
  const all = {
    vitest: () => pkg(dir, 'vitest', { vitest: './vitest.cjs' }, { 'vitest.cjs': RUNNER }),
    jest: () => pkg(dir, 'jest', './bin/jest.js', { 'bin/jest.js': RUNNER }),
    typescript: () => pkg(dir, 'typescript', { tsc: './bin/tsc' }, { 'bin/tsc': TSC }),
  };
  return Object.assign({}, ...names.map((n) => all[n]()));
}

// A package manager that only runs scripts: the real pnpm and yarn may be missing on the machine, and npm is slow.
const PM = String.raw`
const { spawnSync } = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path');
const args = process.argv.slice(2);
if (process.env.PM_CALLS) fs.appendFileSync(process.env.PM_CALLS, path.basename(process.argv[1], '.cjs') + ' ' + args.join(' ') + '\n');
const cli = args.filter((a, i) => !(a === '--' && i === 2));
if (cli[0] !== 'run') { console.error('stand-in: only run is supported, got ' + args.join(' ')); process.exit(9); }
const m = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const text = [m.scripts[cli[1]], ...cli.slice(2)].join(' ');
console.log('\n> ' + m.name + '@' + m.version + ' ' + cli[1] + '\n> ' + text + '\n');
const bins = []; for (let d = process.cwd(); ; d = path.dirname(d)) { bins.push(path.join(d, 'node_modules', '.bin')); if (path.dirname(d) === d) break; }
const r = spawnSync(text, { shell: true, stdio: 'inherit', env: { ...process.env, PATH: [...bins, process.env.PATH].join(path.delimiter) } });
process.exit(r.status ?? 1);
`;

/** A folder with commands for PATH: `{ name: source of a CommonJS file }`, started the same way on Windows and Linux. */
export function binDir(commands) {
  const dir = tempDir('sdd-bin-');
  for (const [name, source] of Object.entries(commands)) {
    fs.writeFileSync(path.join(dir, `${name}.cjs`), source);
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, `${name}.cjs`)}" "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, `${name}.cmd`), `@"${process.execPath}" "%~dp0${name}.cjs" %*\r\n`);
  }
  return dir;
}

let shared = null;
// The stand-in for claude knows no installed plugins; the real one would be slow and would see the user's own.
const managers = () => (shared ??= binDir({ npm: PM, pnpm: PM, yarn: PM, claude: "console.log('[]');" }));

// ------------------------------------------------------------------------------------------ project

const gitConfig = path.join(tempDir('sdd-git-'), 'gitconfig');
fs.writeFileSync(gitConfig, '[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n');

/** Environment without the settings of the machine: git identity and config, colours, the parent test runner. */
export function cleanEnv(extra = {}) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
  for (const k of ['NODE_TEST_CONTEXT', 'NODE_OPTIONS', 'CLAUDE_PROJECT_DIR', 'CLAUDE_CONFIG_DIR', 'GIT_DIR', 'GIT_WORK_TREE']) delete env[k];
  return { ...env, ...extra };
}

/** PATH with the given folders first; the key keeps the spelling of the machine (`Path` on Windows). */
export function withPath(env, dirs) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...env, [key]: [...dirs, env[key]].join(path.delimiter) };
}

/**
 * A project on disk. `files`: { path: text | object }. By default it is a git repository with one commit on `main`, in a
 * folder whose name has a space and capital letters.
 */
export function makeProject(files, { name = 'Sample Project', git: repo = true, commit = true } = {}) {
  const root = path.join(tempDir(), name);
  fs.mkdirSync(root, { recursive: true });
  writeFiles(root, { '.gitignore': 'node_modules/\n', ...files });
  const env = withPath(cleanEnv(), [managers()]);
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.replace(/\r/g, '');
  };
  if (repo) {
    git('init', '-q');
    if (commit) { git('add', '-A'); git('commit', '-q', '-m', 'start'); }
  }
  return {
    root, env, git,
    write: (changes) => writeFiles(root, changes),
    read: (rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8'),
    json: (rel) => JSON.parse(fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8')),
    exists: (rel) => fs.existsSync(path.join(root, ...rel.split('/'))),
    /** The same as `run`, without blocking: tests of one file can run side by side. */
    start: (rel, args = [], { cwd = '.', env: more = {}, path: dirs = [] } = {}) => new Promise((resolve) => {
      execFile(process.execPath, [script(rel), ...args], { cwd: path.join(root, ...cwd.split('/')), encoding: 'utf8', maxBuffer: 64 << 20, env: withPath({ ...env, ...more }, dirs) }, (err, stdout, stderr) => {
        resolve({ status: err ? err.code : 0, stdout, stderr, all: `${stdout}${stderr}` });
      });
    }),
    /** Run a script of the plugin in the project (or in `cwd`, relative to it): { status, stdout, stderr }. */
    run: (rel, args = [], { cwd = '.', env: more = {}, path: dirs = [] } = {}) => {
      const r = spawnSync(process.execPath, [script(rel), ...args], { cwd: path.join(root, ...cwd.split('/')), encoding: 'utf8', env: withPath({ ...env, ...more }, dirs) });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr, all: `${r.stdout}${r.stderr}` };
    },
  };
}
