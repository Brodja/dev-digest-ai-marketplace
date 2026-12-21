#!/usr/bin/env node
// run-plan checks: typecheck, lint and tests of the project with compact output, classified NEW or OLD against one
// baseline, plus the changed-file bookkeeping that the orchestrator and the agents share.
//
//   node "${CLAUDE_SKILL_DIR}/scripts/checks.mjs" <command> (--plan <plan.md> | --run <id>) [options]
//
//   baseline [--packages a,b]          every check of the packages → .run-plan/<id>/baseline.json
//   related  (--tasks T1,T2 | --files <f…> | --changed | --delta)
//                                      per package: typecheck + the tests related to the changed files
//   full     [--packages a,b] [--it]   every check of the packages, then the plan's other §9 checks: fresh evidence.
//                                      A §9 line that does not run is a NOT RUN line with the reason
//   changed                            files changed since the run started (without the files dirty at the start)
//   owns     [--tasks T1,T2] [--allow-tests]   changed files that no task's Owns covers (exit 1 if any); --allow-tests
//                                      also lets test paths and existing INSIGHTS.md files through
//   snapshot                           content hashes of the changed files → snapshots/<n>.json
//   delta                              files changed since the last snapshot
//
// Packages and commands come from the project (scripts/project.mjs), without --packages from the plan. §9 commands run
// only from an allowlist (commands.mjs). Nothing is ever installed. Files are compared before and after every check: a
// check that changed files is a FAIL. The full output goes to .run-plan/<id>/logs/.
// Exit 0 = no NEW or unclassified failure, nothing untraced · 1 = there is · 2 = usage or setup error (a tool is missing).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { brokenScripts, checkOf, dependentsOf, describeCheck, findPackages, KINDS, packageAt, providerOf, scriptCheck } from '../../../scripts/project.mjs';
import { isDoc, isTestPath, normPath } from '../../../scripts/paths.mjs';
import { ownedBy, untraced, planPackages, uncoveredSuites } from './plan.mjs';
import { classify, diffSnapshots, failuresOf, formatCheck, formatExtra, judgeCheck, logName, logText, parseTestJson, scriptOutput } from './results.mjs';
import { ROOT, PROJECT, rel, git, loadPlan, locate, runDir, readJson, writeJson, dirtyPaths, hashes, die as dieWith, main } from './io.mjs';

const die = (msg) => dieWith('checks', msg);
const TIMEOUT = 15 * 60_000;
const CACHE_FILE = /(\.tsbuildinfo|(^|\/)\.eslintcache)$/; // a tool's own cache is not a change of the project

// ------------------------------------------------------------------------------------ arguments

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { files: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (['--plan', '--run', '--packages', '--tasks'].includes(a)) opts[a.slice(2)] = rest[++i] ?? die(`${a} needs a value`);
    else if (a === '--files') { while (rest[i + 1] && !rest[i + 1].startsWith('--')) opts.files.push(rest[++i]); } else if (a === '--changed') opts.changed = true;
    else if (a === '--delta') opts.delta = true;
    else if (a === '--it') opts.it = true;
    else if (a === '--allow-tests') opts.allowTests = true;
    else die(`unknown option '${a}'`);
  }
  return { cmd, opts };
}

function context(opts) {
  if (!opts.plan && !opts.run) die('give --plan <plan.md> or --run <id>');
  const loaded = opts.plan ? (loadPlan(opts.plan) ?? die(`no plan file at ${opts.plan}`)) : null;
  const id = opts.run ?? loaded.plan.nnn ?? die('cannot tell the plan number from its file name — pass --run <id>');
  const dir = runDir(id);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  const state = readJson(path.join(dir, 'state.json'), {});
  return { id, dir, plan: loaded?.plan ?? null, state, it: !!(opts.it || state.it), baseline: readJson(path.join(dir, 'baseline.json')) };
}

const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
const pkgOf = (dir) => PROJECT().packages.find((p) => p.dir === dir);
const known = () => PROJECT().packages.map((p) => (p.name && p.dir !== '.' ? `${p.dir} (${p.name})` : p.dir)).join(', ');

function tasksOf(ctx, ids) {
  if (!ctx.plan) die('--tasks needs --plan');
  return list(ids).map((id) => ctx.plan.tasks.find((t) => t.id === id) ?? die(`no task ${id} in the plan`));
}

/** --packages (folders or names), else the packages of the state file and of the plan (its Owns and the checks §9 names). */
function packagesFor(ctx, opts) {
  const project = PROJECT();
  const wanted = opts.packages
    ? list(opts.packages).flatMap((ref) => { const f = findPackages(project, ref); return f.length ? f.map((p) => p.dir) : die(`unknown package '${ref}' (known: ${known()})`); })
    : [...(ctx.state.packages ?? []), ...(ctx.plan ? planPackages(ctx.plan) : [])];
  const dirs = project.packages.map((p) => p.dir).filter((d) => wanted.includes(d));
  if (!dirs.length && !project.packages[0].manifest) return ['.']; // no package.json: its checks are listed as NOT FOUND
  if (!dirs.length) die(`the plan touches no package — pass --packages a,b (known: ${known()})`);
  return dirs;
}

// ------------------------------------------------------------------------------------ changed files

/** Files changed since the run started (tracked diff + untracked), minus the files dirty at start. */
function changedFiles(ctx) {
  const base = ctx.state.startSha ?? 'HEAD';
  const tracked = git(['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-ext-diff', '-z', base]).split('\0');
  const untrackedFiles = git(['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', '-z']).split('\0');
  const skip = new Set(ctx.state.dirtyAtStart ?? []);
  return [...new Set([...tracked, ...untrackedFiles])].filter((p) => p && !skip.has(p) && !p.startsWith('.run-plan/')).sort();
}

const snapshotsDir = (ctx) => path.join(ctx.dir, 'snapshots');

function lastSnapshot(ctx) {
  const dir = snapshotsDir(ctx);
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)) : [];
  if (!names.length) return null;
  const n = Math.max(...names.map((x) => Number.parseInt(x, 10)));
  return { n, files: readJson(path.join(dir, `${n}.json`), {}) };
}

function deltaFiles(ctx) {
  const prev = lastSnapshot(ctx) ?? die('no snapshot yet — run `checks.mjs snapshot` before the fix round');
  const d = diffSnapshots(prev.files, hashes(changedFiles(ctx)));
  return { n: prev.n, ...d, all: [...d.changed, ...d.added, ...d.removed].sort() };
}

// ------------------------------------------------------------------------------------ running

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

/** Environment of every check: no colours, no watch mode, and nothing is downloaded behind our back. */
function childEnv(extra = {}) {
  const env = { ...process.env, CI: process.env.CI || '1', NO_COLOR: '1', npm_config_yes: 'false', ...extra };
  delete env.FORCE_COLOR; // some tools read its mere presence as "colours on"
  return env;
}
// pnpm may install missing dependencies before it runs a script; both names, for its older and newer versions.
const PNPM_ENV = { npm_config_verify_deps_before_run: 'false', pnpm_config_verify_deps_before_run: 'false' };

function run(command, args, { cwd, env, shell = false }) {
  const opts = { cwd, env: childEnv(env), encoding: 'utf8', maxBuffer: 256 << 20, timeout: TIMEOUT, stdio: ['ignore', 'pipe', 'pipe'] };
  const r = shell ? spawnSync([command, ...args].join(' '), { ...opts, shell: true }) : spawnSync(command, args, opts);
  const late = r.error?.code === 'ETIMEDOUT' ? `\nstopped after ${TIMEOUT / 60_000} minutes` : r.error ? `\n${r.error.message}` : '';
  return { exit: r.status ?? (late ? 124 : 1), stdout: (r.stdout ?? '').replace(/\r/g, ''), stderr: `${(r.stderr ?? '').replace(/\r/g, '')}${late}` };
}

/** A script through the package manager. On Windows that is a .cmd file, which needs a shell: names and arguments are vetted. */
function runScript(pkg, script, args = []) {
  if (![script, ...args].every((a) => /^[\w@+=:,./\\*?-]+$/.test(a))) return { exit: 1, stdout: '', stderr: `the name of script '${script}' cannot be passed safely` };
  const tail = args.length && pkg.pm === 'npm' ? ['--', ...args] : args;
  return run(pkg.pm, ['run', script, ...tail], { cwd: path.join(ROOT(), pkg.dir), env: pkg.pm === 'pnpm' ? PNPM_ENV : {}, shell: process.platform === 'win32' });
}

const fingerprint = () => hashes(dirtyPaths());

/** Run `fn` and list the project files it changed: git status and content hashes before and after. */
function guarded(ctx, fn) {
  const before = ctx.print ?? fingerprint();
  const out = fn();
  ctx.print = fingerprint();
  const d = diffSnapshots(before, ctx.print);
  return { ...out, changed: [...d.changed, ...d.added, ...d.removed].filter((p) => !CACHE_FILE.test(p) && !ctx.foreign(p)).sort() };
}

const RUNNER_ARGS = {
  vitest: {
    all: (c) => ['run', ...c.flags, ...c.filters], related: (c, files) => ['related', '--run', ...c.flags, ...files],
    report: (json) => ['--passWithNoTests', '--reporter=default', '--reporter=json', `--outputFile.json=${json}`],
  },
  jest: {
    all: (c) => [...c.flags, ...c.filters], related: (c, files) => [...c.flags, '--findRelatedTests', ...files],
    report: (json) => ['--ci', '--json', `--outputFile=${json}`, '--passWithNoTests'],
  },
};

/** One check of one package. `files`: only the tests related to them (relative to the package that provides the check). */
function runCheck(ctx, { by, kind, files }, tag) {
  const check = checkOf(PROJECT(), by, kind);
  const row = { pkg: by.dir, kind, failures: [], changed: [], label: describeCheck(by, check), note: check.note };
  if (check.state !== 'ok') return { ...row, state: check.state, reason: check.reason, offer: check.offer, setup: check.setup };
  if (kind === 'test' && check.runner === 'other' && check.knownTool && !check.testFiles) return { ...row, state: 'NO TESTS', reason: `no test files for ${check.tool}` };

  const cwd = path.join(ROOT(), by.dir);
  const at = (ext) => path.join(ctx.dir, 'logs', logName({ tag, pkg: by.dir, kind, ext }));
  const runner = RUNNER_ARGS[check.runner];
  // Windows allows about 32,000 characters in a command line; with more files than that the whole suite runs.
  const some = files && files.join(' ').length < 24_000 ? files : null;
  const r = guarded(ctx, () => {
    if (check.runs) {
      const parts = check.runs.map((args) => run(process.execPath, [check.bin, ...args], { cwd }));
      return { exit: parts.find((p) => p.exit !== 0)?.exit ?? 0, stdout: parts.map((p) => p.stdout).join(''), stderr: parts.map((p) => p.stderr).join('') };
    }
    if (!runner) return runScript(by, check.script);
    const json = at('json');
    if (check.viaScript && !some) return runScript(by, check.script, runner.report(normPath(path.relative(cwd, json))));
    const args = some ? runner.related(check, some) : runner.all(check);
    return run(process.execPath, [...check.nodeArgs, check.bin, ...args, ...runner.report(json)], { cwd, env: check.env });
  });
  const output = `${r.stdout}${r.stderr}`;
  const label = `${row.label}${some ? ` (related to ${some.length} file${some.length === 1 ? '' : 's'}: ${some.join(' ')})` : ''}`;
  fs.writeFileSync(at('log'), logText({ label, exit: r.exit, output }));
  const report = runner ? readJson(at('json')) : null;
  const out = { ...row, state: 'RAN', exit: r.exit, changed: r.changed, log: rel(at('log')), failures: failuresOf({ kind, exit: r.exit, output, report, pkgDir: cwd }) };
  if (kind === 'typecheck') return { ...out, summary: `${out.failures.length} error${out.failures.length === 1 ? '' : 's'}` };
  if (!runner) return { ...out, exitOnly: true, ran: true, summary: `${r.exit === 0 ? 'ok' : 'failed'} — exit code only${kind === 'test' ? ` (${check.tool})` : ''}` };
  if (r.exit === 0 && !report?.testResults?.length) return some ? { ...out, summary: 'no related tests' } : { ...out, state: 'NO TESTS', reason: `${check.runner} found no test files` };
  if (!report) return { ...out, summary: `no report — ${out.log}` };
  const v = parseTestJson(report, cwd);
  return { ...out, ran: v.files > 0, passed: v.passed, summary: `${v.files} file${v.files === 1 ? '' : 's'} · ${v.passed} passed · ${v.failed} failed · ${v.skipped} skipped` };
}

/**
 * The rows to run for `dirs`: every kind of check with the package that provides it (a member may use the one of the
 * root), each once. `filesOf(dir)` narrows the tests: root-relative files, or null for the whole suite.
 */
function rowsFor(dirs, kinds, filesOf = () => null) {
  const rows = new Map();
  for (const dir of dirs) {
    for (const kind of kinds) {
      const files = kind === 'test' ? filesOf(dir) : null;
      if (files && !files.length) continue;
      const by = providerOf(PROJECT(), pkgOf(dir), kind);
      if (!checkOf(PROJECT(), by, kind)) continue;
      const row = rows.get(`${by.dir}:${kind}`) ?? { by, kind, files: files ? [] : null };
      if (files) row.files?.push(...files.map((f) => normPath(path.posix.relative(by.dir, f))));
      else row.files = null;
      rows.set(`${by.dir}:${kind}`, row);
    }
  }
  return [...rows.values()];
}

// ------------------------------------------------------------------------------------ §9 checks

function runExtra(ctx, check, tag, i) {
  const no = (verdict, detail) => ({ ...check, verdict, detail });
  if (check.skip) return no('NOT RUN', check.skip);
  const { run: what } = check;
  if (what.integration && !ctx.it) return no('NOT RUN', 'integration tests are off in this run — pass --it');
  const project = PROJECT();
  if (what.action === 'script') {
    for (const dir of what.pkgs) {
      const c = scriptCheck(project, pkgOf(dir), 'check', what.script);
      if (c.state === 'ok') continue;
      if (c.state !== 'BROKEN') return { ...no('NOT RUN', `${c.reason}${c.offer ? `; read-only variant: ${c.offer}` : ''}`), setup: c.setup };
      const before = !ctx.baseline || (ctx.baseline.broken ?? []).some((b) => b.pkg === dir && b.script === what.script);
      return before ? no('BROKEN', `${c.reason}; neither a failure nor evidence`) : no('FAIL', `${c.reason}; it was not broken in the baseline`);
    }
  }
  const r = guarded(ctx, () => {
    if (what.action === 'git') return run('git', what.args, { cwd: ROOT(), env: { GIT_OPTIONAL_LOCKS: '0' } });
    if (what.action === 'tool') return run(process.execPath, [...(what.bin ? [what.bin] : []), ...what.args], { cwd: path.join(ROOT(), what.pkg) });
    const parts = what.pkgs.map((dir) => runScript(pkgOf(dir), what.script, what.args));
    return { exit: parts.find((p) => p.exit !== 0)?.exit ?? 0, stdout: parts.map((p) => scriptOutput(p.stdout)).join(''), stderr: parts.map((p) => p.stderr).join('') };
  });
  const log = path.join(ctx.dir, 'logs', `${tag}-check-${i + 1}.log`);
  fs.writeFileSync(log, logText({ label: check.cmd, exit: r.exit, output: `${r.stdout}${r.stderr}` }));
  if (r.changed.length) return { ...check, verdict: 'FAIL', detail: `the check changed ${r.changed.length} file${r.changed.length === 1 ? '' : 's'}: ${r.changed.join(', ')}`, log: rel(log) };
  const j = judgeCheck(check.expect, r);
  const tests = r.exit === 0 && (what.tests || (what.action === 'script' && /test|spec|e2e/i.test(what.script)));
  return { ...check, ...j, tests, log: rel(log) };
}

// ------------------------------------------------------------------------------------ reporting

function report(ctx, rows, extras = null) {
  let n = 0;
  let o = 0;
  let u = 0;
  let changed = 0;
  for (const r of rows) {
    const base = ctx.baseline?.packages?.[r.pkg]?.[r.kind];
    // A check that ran in the baseline and does not run now is a new failure, unless a tool is missing on this machine.
    const failures = r.state !== 'RAN' && !r.setup && base?.state === 'RAN' ? [{ key: `${r.kind}: does not run any more`, where: '', message: r.reason }] : r.failures;
    const cls = classify(failures, base?.keys ?? null);
    n += cls.NEW.length;
    o += cls.OLD.length;
    u += cls.unclassified.length;
    changed += r.changed.length ? 1 : 0;
    const summary = r.exitOnly && cls.OLD.length ? `${r.summary}; it failed before the run too, so new problems cannot be told from old ones` : r.summary;
    for (const line of formatCheck({ ...r, summary, cls })) console.log(line);
    if (r.note) console.log(`  note ${r.note}`);
  }
  const count = (v) => (extras ?? []).filter((x) => x.verdict === v).length;
  for (const x of extras ?? []) console.log(formatExtra(x));
  if (extras) {
    const ran = rows.filter((r) => r.kind === 'test' && r.ran).map((r) => `${r.pkg} (${r.exitOnly ? 'exit code only' : `${r.passed} passed`})`);
    const more = extras.filter((x) => x.tests).map((x) => x.cmd);
    console.log(ran.length || more.length ? `evidence: tests ran in ${[...ran, ...more].join(', ')}` : 'evidence: none — the result of this run can only be INCOMPLETE — no automated tests');
  }
  const tally = extras?.length ? ` · §9 checks ${['PASS', 'FAIL', 'INFO', 'NOT RUN', 'BROKEN'].filter((v) => count(v) || !/BROKEN/.test(v)).map((v) => `${v} ${count(v)}`).join(' · ')}` : '';
  console.log(`result: NEW ${n} · OLD ${o}${u ? ` · unclassified ${u} (no baseline)` : ''}${changed ? ` · changed files in ${changed} check${changed === 1 ? '' : 's'}` : ''}${tally} · logs ${rel(path.join(ctx.dir, 'logs'))}/`);
  if (n + u + changed + count('FAIL') > 0) return 1;
  return [...rows, ...(extras ?? [])].some((r) => r.setup) ? 2 : 0;
}

// ------------------------------------------------------------------------------------ commands

const COMMANDS = {
  baseline(ctx, opts) {
    const dirs = packagesFor(ctx, opts);
    console.log(`checks baseline · run ${ctx.id} · ${dirs.join(', ')}`);
    const tag = stamp();
    const file = path.join(ctx.dir, 'baseline.json');
    const baseline = { packages: {}, ...ctx.baseline, createdAt: new Date().toISOString(), sha: git(['rev-parse', 'HEAD']).trim(), it: ctx.it, broken: (ctx.baseline?.broken ?? []).filter((b) => !dirs.includes(b.pkg)) };
    const rows = rowsFor(dirs, KINDS).map((row) => runCheck(ctx, row, tag));
    for (const r of rows) {
      baseline.packages[r.pkg] ??= {};
      baseline.packages[r.pkg][r.kind] = { state: r.state, exit: r.exit ?? null, summary: r.summary ?? r.reason, keys: r.failures.map((f) => f.key) };
      const [head, ...rest] = formatCheck(r);
      console.log(`${head}${r.failures.length ? ` — ${r.failures.length} recorded as OLD` : ''}`);
      for (const line of rest) console.log(line);
      if (r.note) console.log(`  note ${r.note}`);
    }
    for (const dir of dirs) {
      for (const b of brokenScripts(PROJECT(), pkgOf(dir))) {
        baseline.broken.push({ pkg: dir, ...b });
        if (!rows.some((r) => r.state === 'BROKEN' && r.pkg === dir && r.reason.startsWith(`script ${b.script} `))) {
          console.log(`${dir.padEnd(13)} ${b.script.padEnd(9)} BROKEN — points to ${b.file}, which does not exist; neither a failure nor evidence`);
        }
      }
    }
    writeJson(file, baseline);
    console.log(`baseline: ${rel(file)}`);
    const changed = rows.filter((r) => r.changed.length).length;
    if (changed) console.log(`result: ${changed} check${changed === 1 ? '' : 's'} changed files — look at them before the run goes on`);
    return changed ? 1 : rows.some((r) => r.setup) ? 2 : 0;
  },

  related(ctx, opts) {
    let files;
    if (opts.files.length) files = opts.files.map((f) => normPath(rel(locate(f))));
    else if (opts.tasks) files = ownedBy(changedFiles(ctx), tasksOf(ctx, opts.tasks));
    else if (opts.changed) files = changedFiles(ctx);
    else if (opts.delta) files = deltaFiles(ctx).all;
    else die('related needs --tasks, --files, --changed or --delta');
    // While other agents work in the same checkout, their files change during our checks: that is not the check's doing.
    if (opts.tasks || opts.files.length) {
      const mine = opts.tasks ? new Set(tasksOf(ctx, opts.tasks)) : new Set();
      const others = ctx.state.parallel ? (ctx.plan?.tasks ?? []).filter((t) => !mine.has(t)) : [];
      const testers = Object.keys(ctx.state.testSides ?? {}).length > 1;
      ctx.foreign = (p) => !files.includes(p) && (ownedBy([p], others).length > 0 || (testers && isTestPath(p)));
    }
    const project = PROJECT();
    const code = files.filter((f) => !isDoc(f) && fs.existsSync(path.join(ROOT(), f)));
    const byPkg = new Map();
    for (const f of code) {
      const pkg = packageAt(project, f);
      if (pkg) byPkg.set(pkg.dir, [...(byPkg.get(pkg.dir) ?? []), f]);
    }
    const summary = [...byPkg].map(([p, fs2]) => `${p} ${fs2.length}`).join(', ');
    console.log(`checks related · run ${ctx.id} · ${code.length} changed file${code.length === 1 ? '' : 's'}${summary ? ` (${summary})` : ''}`);
    if (!byPkg.size) {
      console.log('result: nothing to check — no changed code file in a package');
      return 0;
    }
    // Packages that use a changed one are type-checked: a changed export breaks them, not itself.
    const dependents = dependentsOf(project, [...byPkg.keys()]);
    const dirs = project.packages.map((p) => p.dir).filter((d) => byPkg.has(d) || dependents.includes(d));
    const tag = stamp();
    const rows = rowsFor(dirs, ['typecheck', 'test'], (dir) => byPkg.get(dir) ?? []);
    return report(ctx, rows.map((row) => runCheck(ctx, row, tag)));
  },

  full(ctx, opts) {
    const dirs = packagesFor(ctx, opts);
    console.log(`checks full · run ${ctx.id} · ${dirs.join(', ')}${ctx.it ? ' · with integration tests' : ''}`);
    if (!ctx.plan) console.log('§9 checks: skipped — pass --plan to run the other checks of the plan');
    const tag = stamp();
    const rows = rowsFor(dirs, KINDS).map((row) => runCheck(ctx, row, tag));
    const extras = ctx.plan ? [...uncoveredSuites(ctx.plan.s9.suites, dirs), ...ctx.plan.s9.checks].map((c, i) => runExtra(ctx, c, tag, i)) : null;
    return report(ctx, rows, extras ?? []);
  },

  changed(ctx) {
    const files = changedFiles(ctx);
    console.log(`changed since ${(ctx.state.startSha ?? 'HEAD').slice(0, 7)}: ${files.length} file${files.length === 1 ? '' : 's'}`);
    for (const f of files) console.log(`  ${f}`);
    return 0;
  },

  owns(ctx, opts) {
    if (!ctx.plan) die('owns needs --plan');
    const files = changedFiles(ctx);
    if (opts.tasks) {
      const mine = ownedBy(files, tasksOf(ctx, opts.tasks));
      console.log(`owned by ${opts.tasks}: ${mine.length ? mine.join(', ') : 'none changed'}`);
    }
    const logs = git(['ls-tree', '-r', '--name-only', '-z', ctx.state.startSha ?? 'HEAD']).split('\0').filter((p) => /(^|\/)INSIGHTS\.md$/.test(p));
    const loose = untraced(files, ctx.plan.tasks, { allowTests: opts.allowTests, logs });
    console.log(`untraced (no task's Owns${opts.allowTests ? ', not a test path' : ''}): ${loose.length ? '' : 'none'}`);
    for (const f of loose) console.log(`  ${f}`);
    return loose.length ? 1 : 0;
  },

  snapshot(ctx) {
    const files = changedFiles(ctx);
    const n = (lastSnapshot(ctx)?.n ?? 0) + 1;
    writeJson(path.join(snapshotsDir(ctx), `${n}.json`), hashes(files));
    console.log(`snapshot ${n}: ${files.length} changed file${files.length === 1 ? '' : 's'} hashed`);
    return 0;
  },

  delta(ctx) {
    const d = deltaFiles(ctx);
    console.log(`delta since snapshot ${d.n}: ${d.all.length} file${d.all.length === 1 ? '' : 's'}`);
    for (const [label, paths] of [['changed', d.changed], ['added', d.added], ['reverted or deleted', d.removed]]) {
      for (const f of paths) console.log(`  ${label.padEnd(19)} ${f}`);
    }
    return 0;
  },
};

main('checks', () => {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (!cmd) die(`usage: checks.mjs <${Object.keys(COMMANDS).join('|')}> (--plan <plan.md> | --run <id>) [options]`);
  if (!Object.hasOwn(COMMANDS, cmd)) die(`unknown command '${cmd}'`);
  const ctx = { ...context(opts), foreign: () => false };
  process.exitCode = COMMANDS[cmd](ctx, opts);
});
