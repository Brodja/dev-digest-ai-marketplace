// What a project says about itself: its packages, its package manager and the checks its package.json files define.
// It reads files and asks git for the file list; it never runs a script and never installs anything.
//
// A check (`checkOf`) is one of:
//   { kind, state: 'ok', how: 'script', script, tool? }              run through the package manager, exit code only
//   { kind, state: 'ok', how: 'bin', bin, runs: [[arg…]…], … }       a local tool started with node, without a shell
//   { kind, state: 'NOT FOUND' | 'NOT RUN' | 'BROKEN', reason, … }   not run, with the reason for the user
import fs from 'node:fs';
import path from 'node:path';
import { git } from './lib.mjs';
import { globToRegExp, isGenerated, isTestPath, isUnitTestFile, normPath } from './paths.mjs';

export const KINDS = ['typecheck', 'lint', 'format', 'test'];

// Script names per kind, the usual one first.
const SCRIPT_NAMES = {
  typecheck: ['typecheck', 'type-check', 'check-types', 'check:types', 'types:check', 'types', 'tsc', 'ts:check', 'check:ts', 'lint:types'],
  lint: ['lint', 'lint:check', 'lint:ci', 'check:lint', 'eslint', 'eslint:check'],
  format: ['format:check', 'check:format', 'format-check', 'fmt:check', 'prettier:check', 'check:prettier', 'prettier', 'format', 'fmt'],
  test: ['test', 'test:unit', 'unit', 'test:ci', 'tests'],
};
/** Scripts of one kind in a package. `prefer` holds the scripts a plan names in §9: they come before the usual ones. */
function scriptsOf(pkg, kind) {
  const all = SCRIPT_NAMES[kind].filter((n) => pkg.scripts[n] !== undefined && !/no test specified/i.test(pkg.scripts[n]));
  return { all, named: all.filter((n) => pkg.prefer?.includes(n)) };
}
const CHECK_LIKE = /test|spec|e2e|lint|type|check|format|fmt|prettier|verify/i;

const LOCKFILES = [['pnpm', 'pnpm-lock.yaml'], ['yarn', 'yarn.lock'], ['bun', 'bun.lock'], ['bun', 'bun.lockb'], ['npm', 'package-lock.json'], ['npm', 'npm-shrinkwrap.json']];
const PMS = new Set(['npm', 'pnpm', 'yarn', 'bun']);

const at = (project, ...parts) => path.join(project.root, ...parts);
const isFile = (abs) => { try { return fs.statSync(abs).isFile(); } catch { return false; } };
const isDir = (abs) => { try { return fs.statSync(abs).isDirectory(); } catch { return false; } };
const readText = (abs) => { try { return fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, ''); } catch { return null; } };
/** This folder and its parents up to the root, nearest first: `a/b` → ['a/b', 'a', '.']. */
const upwards = (dir) => {
  const parts = dir === '.' ? [] : dir.split('/');
  return [...parts.map((_, i) => parts.slice(0, parts.length - i).join('/')), '.'];
};

// ------------------------------------------------------------------------------------------ packages

/** The `packages:` list of pnpm-workspace.yaml, as far as pnpm uses it: a block list or an inline list of strings. */
export function pnpmWorkspaceGlobs(text) {
  const clean = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');
  const out = [];
  let on = false;
  for (const raw of String(text ?? '').split('\n')) {
    const l = raw.replace(/(^|\s)#.*$/, '');
    if (!l.trim()) continue;
    const head = /^packages:\s*(?:\[(.*)\])?\s*$/.exec(l);
    const item = /^\s*-\s+(.+)$/.exec(l);
    if (head) {
      on = true;
      out.push(...(head[1] ?? '').split(',').map(clean).filter(Boolean));
    } else if (item) { if (on) out.push(clean(item[1])); } else if (/^\S/.test(l)) on = false;
  }
  return out;
}

const inGlobs = (globs, dir) => {
  const hit = (g) => globToRegExp(normPath(g).replace(/\/+$/, '')).test(dir);
  return globs.some((g) => !g.startsWith('!') && hit(g)) && !globs.some((g) => g.startsWith('!') && hit(g.slice(1)));
};

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function packageManager(root, dir) {
  for (const d of upwards(dir)) {
    const field = /^(npm|pnpm|yarn|bun)@/.exec(manifestOf(root, d)?.packageManager ?? '')?.[1];
    const locks = [...new Set(LOCKFILES.filter(([, f]) => isFile(path.join(root, d, f))).map(([pm]) => pm))];
    if (locks.length) return locks.includes(field) ? field : locks[0];
    if (field) return field;
  }
  return 'npm';
}

function manifestOf(root, dir) {
  try { return JSON.parse(readText(path.join(root, dir, 'package.json'))) ?? null; } catch { return null; }
}

/**
 * The packages of the repository at `root`. With workspaces (npm, yarn, pnpm): the root and the members. Without them:
 * every package.json git knows, except those inside test folders (fixtures). A project without any package.json gets one
 * package `.` with `manifest: null`, for which every check is NOT FOUND.
 */
export function loadProject(root) {
  const files = [...new Set(git(['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root }).split('\0'))].filter(Boolean);
  const dirs = files.filter((f) => /(^|\/)package\.json$/.test(f) && !isGenerated(f) && isFile(path.join(root, f))).map((f) => path.posix.dirname(f));
  const top = manifestOf(root, '.');
  const declared = Array.isArray(top?.workspaces) ? top.workspaces : top?.workspaces?.packages;
  const globs = [...(Array.isArray(declared) ? declared : []), ...pnpmWorkspaceGlobs(readText(path.join(root, 'pnpm-workspace.yaml')))];
  const isMember = (d) => d === '.' || (globs.length ? inGlobs(globs, d) : !isTestPath(`${d}/package.json`));

  const project = { root, workspaces: globs.length > 0, pnp: isFile(path.join(root, '.pnp.cjs')), files, packages: [] };
  for (const dir of dirs.filter(isMember).sort()) {
    const manifest = manifestOf(root, dir);
    if (!manifest) continue; // not valid JSON: the package manager would refuse it too
    project.packages.push({
      dir, manifest, name: manifest.name ?? null, scripts: manifest.scripts ?? {}, pm: packageManager(root, dir),
      deps: new Set(DEP_FIELDS.flatMap((k) => Object.keys(manifest[k] ?? {}))),
    });
  }
  if (!project.packages.length) project.packages.push({ dir: '.', manifest: null, name: null, scripts: {}, pm: 'npm', deps: new Set() });
  return project;
}

const contains = (dir, p) => dir === '.' || p === dir || p.startsWith(`${dir}/`);

/** The package a path belongs to: the nearest folder with a package.json. null when there is none above it. */
export function packageAt(project, p) {
  return project.packages.filter((x) => contains(x.dir, normPath(p))).sort((a, b) => b.dir.length - a.dir.length || (a.dir === '.' ? 1 : -1))[0] ?? null;
}

/** Packages by folder, by name, or by a filter such as `./packages/*`, `@acme/*` and `web...`. */
export function findPackages(project, ref) {
  const r = String(ref).replace(/^\{(.*)\}$/, '$1').replace(/^\.\.\.|\.\.\.$/g, '').replace(/\/+$/, '');
  const re = globToRegExp(normPath(r) || '.');
  return project.packages.filter((p) => p.name === r || re.test(p.dir) || (p.name && r.includes('*') && re.test(p.name)));
}

/** Packages of the workspace that list one of `dirs` among their dependencies. */
export function dependentsOf(project, dirs) {
  const names = new Set(project.packages.filter((p) => dirs.includes(p.dir) && p.name).map((p) => p.name));
  return project.packages.filter((p) => !dirs.includes(p.dir) && [...names].some((n) => p.deps.has(n))).map((p) => p.dir);
}

/** Test files of one package that Vitest and Jest would pick up; nested packages keep theirs. */
export function testFilesOf(project, pkg) {
  return project.files.filter((f) => isUnitTestFile(f) && contains(pkg.dir, f) && (pkg.dir === '.' || packageAt(project, f)?.dir === pkg.dir));
}

// ------------------------------------------------------------------------------------------ installed tools

/** Folder of an installed npm package, as Node resolves it from `dir`, but never above the root of the project. */
function installedAt(project, dir, name) {
  return upwards(dir).map((d) => at(project, d, 'node_modules', name)).find((d) => isFile(path.join(d, 'package.json'))) ?? null;
}

/** The JavaScript file behind a command of an installed package, or null: it can be started with node, without a shell. */
export function binOf(project, dir, pkgName, command = pkgName) {
  const home = installedAt(project, dir, pkgName);
  if (!home) return null;
  const bin = JSON.parse(readText(path.join(home, 'package.json')))?.bin;
  const rel = typeof bin === 'string' ? bin : bin?.[command];
  const abs = rel ? path.join(home, rel) : null;
  return abs && isFile(abs) ? abs : null;
}

const pathAnswers = new Map(); // reading one plan asks for the same few tools many times
export function onPath(tool) {
  const dirs = process.env.PATH ?? process.env.Path ?? '';
  const key = `${tool}\n${dirs}`;
  if (!pathAnswers.has(key)) pathAnswers.set(key, findOnPath(tool, dirs));
  return pathAnswers.get(key);
}
function findOnPath(tool, dirs) {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : [''];
  return dirs.split(path.delimiter).some((d) => d && exts.some((e) => isFile(path.join(d, tool + e.toLowerCase())) || isFile(path.join(d, tool + e))));
}

const SHELL_WORDS = new Set(['echo', 'exit', 'cd', 'true', 'false', 'test', '[', 'set', 'export', 'node']);
const isInstalled = (project, dir, tool) =>
  SHELL_WORDS.has(tool) || project.pnp || upwards(dir).some((d) => ['', '.cmd', '.exe'].some((e) => isFile(at(project, d, 'node_modules', '.bin', tool + e)))) || onPath(tool);

// ------------------------------------------------------------------------------------------ reading a script

/** A shell command as segments of words: quotes are resolved, `&&`, `||`, `;`, `|` and `&` separate, redirects are dropped. */
export function shellSegments(text) {
  const out = [];
  let seg = [];
  let cur = '';
  let started = false;
  let quote = null;
  const word = () => { if (started || cur) seg.push(cur); cur = ''; started = false; };
  const end = () => { word(); if (seg.length) out.push(seg); seg = []; };
  for (const c of String(text ?? '').replace(/(^|\s)\d?>{1,2}(?:&\d|\s*[^\s&|;'"]+)/g, ' ')) {
    if (quote) { if (c === quote) quote = null; else cur += c; } else if (c === '"' || c === "'") { quote = c; started = true; } else if ('&|;\n()'.includes(c)) end();
    else if (/\s/.test(c)) word();
    else cur += c;
  }
  end();
  return out;
}

/** The tool a segment starts, without `KEY=value`, cross-env and npx in front of it. */
export function commandOf(tokens) {
  const env = {};
  const t = [...tokens];
  for (;;) {
    const set = /^([A-Za-z_]\w*)=(.*)$/s.exec(t[0] ?? '');
    if (set) { env[set[1]] = set[2]; t.shift(); } else if (/^(cross-env|cross-env-shell|env)$/.test(t[0])) t.shift();
    else if (/^(npx|bunx)$/.test(t[0])) {
      t.shift();
      while (t[0]?.startsWith('-')) { const f = t.shift(); if (/^(-p|--package)$/.test(f)) t.shift(); }
    } else break;
  }
  return { env, tool: t[0] ?? '', args: t.slice(1) };
}

const VALUE_FLAGS = /^(-C|--dir|--prefix|--cwd|--filter|-F|--filter-prod|--workspace)$/;
const RECURSIVE = /^(-r|--recursive|--workspaces|-ws)$/;
const NOT_A_SCRIPT = /^(install|i|ci|add|remove|rm|uninstall|un|update|up|upgrade|dlx|create|init|publish|pack|link|unlink|import|rebuild|prune|dedupe|audit|version|login|logout|config|set|store|patch|deploy)$/;

/**
 * A package manager command, read against the project: `{ pm, pkgs, recursive }` plus `script` and `args`, or `exec` (a
 * tool with its arguments), or `refuse` (a command that is not a script). null when the first word is no package manager.
 */
export function parsePm(project, tokens, from = packageAt(project, '.')) {
  const [pm, ...t] = tokens;
  if (!PMS.has(pm)) return null;
  const out = { pm, pkgs: from ? [from] : [], recursive: false, script: null, args: [], exec: null, refuse: null };
  const words = [];
  let i = 0;
  const target = (ref) => {
    out.pkgs = findPackages(project, ref);
    if (!out.pkgs.length) out.refuse ??= `no package '${ref}' in this project`;
  };
  for (; i < t.length; i++) {
    const [flag, inline] = /^--[^=]+=/.test(t[i]) ? [t[i].slice(0, t[i].indexOf('=')), t[i].slice(t[i].indexOf('=') + 1)] : [t[i], undefined];
    if (RECURSIVE.test(flag)) out.recursive = true;
    else if (VALUE_FLAGS.test(flag) || (pm === 'npm' && flag === '-w')) target(inline ?? t[++i] ?? '');
    else if (flag === '--') { if (words.length || pm !== 'npm') break; } else if (flag.startsWith('-')) continue; // --silent, --if-present, …
    else if (pm === 'yarn' && !words.length && flag === 'workspace') target(t[++i] ?? '');
    else if (pm === 'yarn' && !words.length && flag === 'workspaces') { out.recursive = true; if (t[i + 1] === 'foreach') i++; } else {
      words.push(flag);
      if (/^(run|run-script|exec|x)$/.test(words[0]) && words.length === 1) continue;
      if (pm !== 'npm' || /^(exec|x)$/.test(words[0])) { i++; break; } // what follows belongs to the script or the tool
    }
  }
  const rest = t.slice(i).filter((x, k) => !(k === 0 && x === '--'));
  if (out.refuse) return out;
  const [verb, name] = words;
  if (/^(exec|x)$/.test(verb)) out.exec = [...(name ? [name] : []), ...rest];
  else if (/^(run|run-script)$/.test(verb)) { out.script = name ?? null; out.args = [...words.slice(2), ...rest]; } else if (pm === 'npm') {
    if (/^(test|t|tst)$/.test(verb)) { out.script = 'test'; out.args = [...words.slice(1), ...rest]; } else out.refuse = `${pm} ${verb ?? 'install'}`;
  } else if (!verb || NOT_A_SCRIPT.test(verb)) out.refuse = `${pm} ${verb ?? 'install'}`;
  else if (verb === 'test' || project.packages.some((p) => p.scripts[verb] !== undefined)) { out.script = verb; out.args = rest; } else out.exec = [verb, ...rest];
  if (!out.script && !out.exec && !out.refuse) out.refuse = `${pm} ${words.join(' ')}`.trim();
  if (out.recursive && out.script) out.pkgs = project.packages.filter((p) => p.scripts[out.script] !== undefined && p.dir !== '.');
  return out;
}

/** The segments a script really runs: scripts it calls, in this package or in the whole workspace, are expanded. */
function expand(project, pkg, name, seen = new Set()) {
  const key = `${pkg.dir}\0${name}`;
  const text = pkg.scripts[name];
  if (seen.has(key) || text === undefined) return [];
  seen.add(key);
  const call = (p, pattern) => {
    const re = globToRegExp(pattern);
    return Object.keys(p.scripts).filter((n) => re.test(n)).flatMap((n) => expand(project, p, n, seen));
  };
  const own = (tokens) => {
    const { env, tool, args } = commandOf(tokens);
    const pm = parsePm(project, [tool, ...args], pkg);
    if (pm?.exec) return own([...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...pm.exec]);
    if (pm?.script) return pm.pkgs.flatMap((p) => call(p, pm.script)).map((s) => ({ ...s, delegated: s.delegated || pm.recursive }));
    if (/^(run-s|run-p|npm-run-all2?)$/.test(tool)) return args.filter((a) => !a.startsWith('-')).flatMap((a) => call(pkg, a));
    if (tool === 'concurrently') {
      return args.filter((a) => !a.startsWith('-')).flatMap((a) => (/^(npm|pnpm|yarn|bun):/.test(a) ? call(pkg, a.slice(a.indexOf(':') + 1)) : shellSegments(a).flatMap(own)));
    }
    const self = { tokens, pkg, script: name, install: pm?.refuse ?? null };
    if (!/^(turbo|nx|lerna|wireit)$/.test(tool)) return [self];
    const names = args.filter((a) => project.packages.some((p) => p.scripts[a] !== undefined));
    return [{ ...self, delegated: true }, ...names.flatMap((n) => project.packages.filter((p) => p !== pkg).flatMap((p) => call(p, n))).map((s) => ({ ...s, delegated: true }))];
  };
  const segments = shellSegments(text).flatMap(own);
  return [...segments, ...[`pre${name}`, `post${name}`].flatMap((n) => expand(project, pkg, n, seen)).map((s) => ({ ...s, hook: true }))];
}

const TEST_TOOLS = /^(vitest|jest|mocha|ava|tap|playwright|cypress|jasmine|uvu|react-scripts)$/;
/** The flag that makes a tool change files, or null. `--fix-dry-run` changes nothing. */
export function writeFlag(tool, args) {
  return args.find((a) =>
    /^--(fix|write|apply|apply-unsafe)(=(?!false$).*)?$/.test(a)
    || (tool === 'prettier' && a === '-w')
    || (TEST_TOOLS.test(tool) && /^(-u|--update(-?snapshots?)?)(=(?!false$).*)?$/i.test(a))) ?? null;
}

const quote = (a) => (/[\s*?{}()$&|;<>]/.test(a) ? `"${a}"` : a);

function readOnlyVariant(segments) {
  const parts = segments.map(({ tokens }) => commandOf(tokens)).filter(({ tool, args }) => writeFlag(tool, args)).map(({ tool, args }) => {
    const kept = args.filter((a) => !writeFlag(tool, [a]));
    return [tool, ...(tool === 'prettier' && !kept.includes('--check') ? ['--check'] : []), ...kept].map(quote).join(' ');
  });
  return [...new Set(parts)].join(' && ');
}

const CONFIG_FLAGS = {
  jest: ['--config', '-c'], vitest: ['--config', '-c'], eslint: ['--config', '-c'], playwright: ['--config', '-c'], cypress: ['--config-file', '-C'],
  tsc: ['--project', '-p'], 'vue-tsc': ['--project', '-p'], 'ts-node': ['--project', '-P'],
};
const RUNS_A_FILE = /^(node|tsx|ts-node|esno|bash|sh)$/;
const NODE_VALUE_FLAGS = /^(-r|--require|--import|--loader|--experimental-loader|--env-file|--project|-P)$/;

/** Files a command names that do not exist: its config, or the script it starts. Globs and build output are not judged. */
function missingFiles(cwd, { tool, args }) {
  const name = path.posix.basename(normPath(tool));
  const refs = [];
  const flags = CONFIG_FLAGS[name] ?? ['--config'];
  args.forEach((a, i) => {
    const eq = a.indexOf('=');
    if (flags.includes(a)) refs.push(args[i + 1]);
    else if (eq > 0 && flags.includes(a.slice(0, eq))) refs.push(a.slice(eq + 1));
  });
  if (/^\.{1,2}[\\/]/.test(tool)) refs.push(tool);
  if (RUNS_A_FILE.test(name)) {
    const first = args.findIndex((a, i) => !a.startsWith('-') && !NODE_VALUE_FLAGS.test(args[i - 1] ?? ''));
    if (first !== -1 && !args.slice(0, first).some((a) => /^(-e|--eval|-p|--print|-c|--test|--run)$/.test(a))) refs.push(args[first]);
  }
  const exists = (r) => ['', '.js', '.mjs', '.cjs', '.ts', '/index.js', '/index.ts'].some((e) => isFile(path.join(cwd, r + e))) || isDir(path.join(cwd, r));
  return refs.filter((r) => r && /[./\\]/.test(r) && !/[*?{}$%]/.test(r) && !/(^|[\\/])(node_modules|dist|build|out|lib|coverage)([\\/]|$)/.test(r) && !exists(r));
}

/** What a script would do, found without running it. */
export function inspectScript(project, pkg, name) {
  const segments = expand(project, pkg, name);
  const info = { segments, writes: null, offer: '', installs: null, missing: null, notInstalled: null, delegates: segments.some((s) => s.delegated) };
  const cds = new Map(); // `cd web && …` moves the rest of that script
  for (const s of segments) {
    const { tool, args } = commandOf(s.tokens);
    const key = `${s.pkg.dir}\0${s.script}`;
    const cwd = cds.get(key) ?? at(project, s.pkg.dir);
    if (tool === 'cd' && args[0]) { cds.set(key, path.resolve(cwd, args[0])); continue; }
    info.writes ??= writeFlag(tool, args);
    if ((s.install && /^\w+ (install|i|ci|add|update|up|upgrade|dlx|create)$/.test(s.install)) || (/^(playwright|cypress)$/.test(tool) && args[0] === 'install')) info.installs ??= s.install ?? `${tool} install`;
    const lost = missingFiles(cwd, { tool, args })[0];
    if (lost) info.missing ??= { script: s.script, file: lost };
    const local = RUNS_A_FILE.test(tool) ? args.find((a) => /node_modules[\\/]/.test(a)) : null;
    if (local && !isFile(path.join(cwd, local))) info.notInstalled ??= /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(local)[1];
    else if (tool && !/[\\/]/.test(tool) && !PMS.has(tool) && !isInstalled(project, s.pkg.dir, tool)) info.notInstalled ??= tool;
  }
  if (info.writes) info.offer = readOnlyVariant(segments);
  return info;
}

// ------------------------------------------------------------------------------------------ checks

const problem = (kind, state, reason, extra = {}) => ({ kind, state, reason, ...extra });
const setup = (kind, what) => problem(kind, 'NOT RUN', `${what} is not installed; dependencies are never installed for you`, { setup: true });

/** A check made of a package.json script, or the reason why that script is not run. */
export function scriptCheck(project, pkg, kind, script) {
  const info = inspectScript(project, pkg, script);
  if (info.missing) {
    const via = info.missing.script === script ? '' : ` (through ${info.missing.script})`;
    return problem(kind, 'BROKEN', `script ${script}${via} points to ${info.missing.file}, which does not exist`, { script });
  }
  if (info.installs) return problem(kind, 'NOT RUN', `script ${script} runs '${info.installs}'; dependencies are never installed for you`, { script });
  if (info.writes) {
    return problem(kind, 'NOT RUN', `would modify files: script ${script} has ${info.writes}`, { script, offer: info.offer });
  }
  if (info.notInstalled) return { ...setup(kind, info.notInstalled), script };
  if (!onPath(pkg.pm)) return problem(kind, 'NOT RUN', `${pkg.pm} is not on PATH`, { script, setup: true });
  return { kind, state: 'ok', how: 'script', script, info };
}

function parseJsonc(text) {
  const clean = text.replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, str) => str ?? '').replace(/,(\s*[}\]])/g, '$1');
  try { return JSON.parse(clean); } catch { return {}; }
}

/** `tsc --noEmit` per tsconfig. A "solution" tsconfig (`files: []` and references) checks nothing itself, so its parts are run. */
function localTypecheck(project, pkg) {
  const text = readText(at(project, pkg.dir, 'tsconfig.json'));
  if (text === null) return problem('typecheck', 'NOT FOUND', 'no typecheck script and no tsconfig.json');
  const bin = binOf(project, pkg.dir, 'typescript', 'tsc');
  if (!bin) return setup('typecheck', 'typescript');
  const cfg = parseJsonc(text);
  const parts = Array.isArray(cfg.files) && !cfg.files.length && !cfg.include && Array.isArray(cfg.references) ? cfg.references.map((r) => normPath(r.path ?? '')).filter(Boolean) : [];
  const configs = parts.length ? parts : ['tsconfig.json'];
  return { kind: 'typecheck', state: 'ok', how: 'bin', bin, tool: 'tsc', runs: configs.map((c) => ['--noEmit', '-p', c]) };
}

const DROP = /^(--run|--watch|--watchAll|-w|--ui|--open|--json|--ci|-u|--update|--updateSnapshot|--passWithNoTests|--coverage|--onlyChanged|-o|--findRelatedTests|--inspect-brk)$/;
const DROP_WITH_VALUE = /^(--reporter|--reporters|--outputFile(\..+)?|--coverage\..+|--coverage[A-Z]\w*)$/;
const RUNNER_VALUE_FLAGS = /^(--config|-c|--root|-r|--dir|--project|--exclude|--mode|--pool|--environment|--testNamePattern|-t|--rootDir|--roots|--testMatch|--testRegex|--testPathPatterns?|--testPathIgnorePatterns|--maxWorkers|--selectProjects|--testTimeout)$/;

/** Arguments of a Vitest or Jest command that still matter when we start the tool: its flags, and its path filters. */
export function runnerArgs(runner, args) {
  const flags = [];
  const filters = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const name = a.replace(/=.*$/s, '');
    if (runner === 'jest' && a === '-w') { i++; continue; }
    if (DROP.test(name)) continue;
    if (DROP_WITH_VALUE.test(name)) { if (!a.includes('=')) i++; continue; }
    if (a.startsWith('-')) { flags.push(a); if (RUNNER_VALUE_FLAGS.test(a) && args[i + 1] !== undefined) flags.push(args[++i]); } else filters.push(a);
  }
  if (runner === 'vitest' && /^(run|watch|dev|related)$/.test(filters[0])) filters.shift();
  return { flags, filters };
}

/** The Vitest or Jest call inside a segment: `jest …`, `cross-env X=1 vitest …`, `node --flag node_modules/jest/bin/jest.js …`. */
function runnerIn({ tokens }) {
  const { env, tool, args } = commandOf(tokens);
  if (/^(vitest|jest)$/.test(tool)) return { runner: tool, env, nodeArgs: [], args };
  const i = tool === 'node' ? args.findIndex((a) => /node_modules[\\/](jest|vitest)[\\/]/.test(a)) : -1;
  if (i === -1) return null;
  return { runner: /node_modules[\\/](jest|vitest)[\\/]/.exec(args[i])[1], env, nodeArgs: args.slice(0, i).filter((a) => !/^--inspect/.test(a)), args: args.slice(i + 1) };
}

function testCheck(project, pkg) {
  const kind = 'test';
  const count = testFilesOf(project, pkg).length;
  const { all, named } = scriptsOf(pkg, kind);
  const script = named[0] ?? all[0];
  const known = (call) => {
    const bin = binOf(project, pkg.dir, call.runner);
    if (!bin) return project.pnp && script ? null : { ...setup(kind, call.runner), runner: call.runner, script, testFiles: count };
    return { kind, state: 'ok', how: 'bin', bin, tool: call.runner, runner: call.runner, script, testFiles: count, env: call.env, nodeArgs: call.nodeArgs, ...runnerArgs(call.runner, call.args) };
  };
  if (!script) {
    const runner = ['vitest', 'jest'].find((r) => pkg.deps.has(r));
    return runner ? known({ runner, env: {}, nodeArgs: [], args: [] }) : problem(kind, 'NOT FOUND', 'no test script and no known test runner', { runner: null, testFiles: count });
  }
  const checked = scriptCheck(project, pkg, kind, script);
  const { segments, delegates } = checked.info ?? inspectScript(project, pkg, script);
  const calls = segments.map(runnerIn).filter(Boolean);
  const steps = segments.length - calls.length; // `prisma generate && jest`, a pretest script
  if (calls.length === 1 && !delegates && checked.state !== 'BROKEN') {
    const direct = known(calls[0]);
    if (direct && (direct.state !== 'ok' || !steps)) return direct;
    // The steps around the runner belong to the project's idea of its tests, so the script runs as a whole and gets
    // the reporter arguments at its end. When the steps may not run, the runner starts without them.
    if (direct && checked.state !== 'ok') return { ...direct, note: `without the other steps of script ${script}: ${checked.reason}` };
    const last = segments.filter((s) => !s.hook).at(-1);
    if (direct && last && runnerIn(last) && last.script === script && last.pkg === pkg) return { ...direct, how: 'script', viaScript: true };
    return { ...checked, runner: 'other', tool: calls[0].runner, testFiles: count };
  }
  if (checked.state !== 'ok') return { ...checked, runner: checked.setup ? 'other' : null, testFiles: count };
  const first = commandOf(segments[0]?.tokens ?? []);
  const tool = segments.map((s) => commandOf(s.tokens).tool).find((t) => TEST_TOOLS.test(t)) ?? (first.tool === 'node' && first.args.includes('--test') ? 'node --test' : null);
  const anyTests = count || project.files.some((f) => contains(pkg.dir, f) && isTestPath(f) && /\.[cm]?[jt]sx?$/.test(f));
  return { ...checked, runner: 'other', tool: tool ?? 'unknown runner', delegates, testFiles: anyTests ? Math.max(count, 1) : 0, knownTool: Boolean(tool) };
}

const cache = new WeakMap();

/** The check of one kind for one package. `format` is null when the package has no such script. */
export function checkOf(project, pkg, kind) {
  if (!cache.has(pkg)) cache.set(pkg, {});
  const memo = cache.get(pkg);
  return (memo[kind] ??= { value: resolveCheck(project, pkg, kind) }).value;
}

function resolveCheck(project, pkg, kind) {
  if (!pkg.manifest) return kind === 'format' ? null : problem(kind, 'NOT FOUND', 'no package.json', kind === 'test' ? { runner: null, testFiles: 0 } : {});
  if (kind === 'test') return testCheck(project, pkg);
  const { all, named } = scriptsOf(pkg, kind);
  const found = [...named, ...all].map((n) => scriptCheck(project, pkg, kind, n));
  const chosen = found.find((c) => c.state === 'ok') ?? found[0];
  if (chosen) return chosen;
  if (kind === 'typecheck') return localTypecheck(project, pkg);
  return kind === 'format' ? null : problem(kind, 'NOT FOUND', `no ${kind} script`);
}

/**
 * Who provides a check for a package: the package itself, else the root of the workspace (`"test": "vitest run"` only in
 * the root). A root script that only calls the scripts of the members proves nothing about a member without one.
 */
export function providerOf(project, pkg, kind) {
  const own = checkOf(project, pkg, kind);
  if (!project.workspaces || pkg.dir === '.' || (own && own.state !== 'NOT FOUND')) return pkg;
  const root = project.packages.find((p) => p.dir === '.');
  const up = root && checkOf(project, root, kind);
  if (!up || up.state === 'NOT FOUND') return pkg;
  const delegates = up.info?.delegates ?? (up.script ? inspectScript(project, root, up.script).delegates : false);
  return delegates ? pkg : root;
}

/** Scripts whose name looks like a check and that point to a missing file: they are neither a failure nor evidence. */
export function brokenScripts(project, pkg) {
  return Object.keys(pkg.scripts).filter((n) => CHECK_LIKE.test(n)).flatMap((n) => {
    const { missing } = inspectScript(project, pkg, n);
    return missing && missing.script === n ? [{ script: n, file: missing.file }] : [];
  });
}

// ------------------------------------------------------------------------------------------ how it is written

/** `npm run lint`, for a member `pnpm -C packages/api run lint`: the command as a person types it in the root. */
export function pmCommand(pkg, script, args = []) {
  const where = { npm: '--prefix', pnpm: '-C', yarn: '--cwd', bun: '--cwd' }[pkg.pm];
  const tail = args.length && pkg.pm === 'npm' ? ['--', ...args] : args;
  return [pkg.pm, ...(pkg.dir === '.' ? [] : [where, quote(pkg.dir)]), 'run', script, ...tail].join(' ');
}

/** One line about a check: the command, or the state with its reason. */
export function describeCheck(pkg, check) {
  if (check.state !== 'ok') return `${check.state} — ${check.reason}${check.offer ? `; read-only variant: ${check.offer}` : ''}`;
  if (check.how === 'script') return `${pmCommand(pkg, check.script)}${check.runner === 'other' ? ` (${check.tool}: exit code only)` : ''}`;
  if (check.runs) return `${check.tool} ${check.runs.map((r) => r.join(' ')).join(' · ')}`;
  return [check.tool, ...(check.runner === 'vitest' ? ['run'] : []), ...check.flags, ...check.filters].join(' ');
}
