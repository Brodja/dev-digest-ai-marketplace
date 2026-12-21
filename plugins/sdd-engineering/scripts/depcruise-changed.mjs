#!/usr/bin/env node
// Dependency gate: run dependency-cruiser with the project's own config and keep only the violations that involve files
// changed against the base, so there is no fixed baseline to go stale. Read-only.
//
//   node "${CLAUDE_PLUGIN_ROOT}/scripts/depcruise-changed.mjs" [base-ref]
//
// Classes:  CRITICAL  error-rule violation whose import line is new
//           WARNING   warn-rule violation whose import line is new
//           OLD       violation in a touched file, but the import is not new
// Violations in files the change does not touch are only counted. A project without a dependency-cruiser config gets
// "not configured": the gate has no rules of its own. Exit 0 = printed · 2 = the tool could not run.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveBase, collectChanges, lineIsAdded, repoRoot } from './lib.mjs';
import { binOf, commandOf, loadProject, packageAt, shellSegments } from './project.mjs';
import { isCode } from './paths.mjs';

const CONFIGS = ['.dependency-cruiser.cjs', '.dependency-cruiser.js', '.dependency-cruiser.mjs', '.dependency-cruiser.json'];

/** Folders and config from a package script that already runs dependency-cruiser. */
function fromScript(pkg) {
  for (const text of Object.values(pkg.scripts)) {
    const call = shellSegments(text).map(commandOf).find(({ tool }) => /^(depcruise|dependency-cruise(r)?)$/.test(tool));
    if (!call) continue;
    const i = call.args.findIndex((a) => /^(--config|-v|--validate)$/.test(a));
    const inline = call.args.find((a) => a.startsWith('--config='))?.slice('--config='.length);
    const folders = [];
    for (let k = 0; k < call.args.length; k++) {
      if (!call.args[k].startsWith('-')) folders.push(call.args[k]);
      else if (/^(--config|-v|--validate|-T|--output-type|-f|--output-to|--focus|--include-only|-x|--exclude|--ts-config)$/.test(call.args[k])) k++;
    }
    return { config: inline ?? call.args[i + 1] ?? null, folders: folders.filter((f) => !/[*?{]/.test(f)) };
  }
  return { config: null, folders: [] };
}

/** The gate of one package, or null when neither the package nor the root has a config. */
function gateOf(project, pkg) {
  for (const home of [pkg, project.packages.find((p) => p.dir === '.')].filter(Boolean)) {
    const script = fromScript(home);
    const config = [script.config, ...CONFIGS].find((c) => c && existsSync(path.join(project.root, home.dir, c)));
    if (config) return { dir: home.dir, config, folders: script.folders };
  }
  return null;
}

function cruise(project, gate, changed) {
  const cwd = path.join(project.root, gate.dir);
  const bin = binOf(project, gate.dir, 'dependency-cruiser', 'depcruise');
  if (!bin) throw new Error(`${path.posix.join(gate.dir, gate.config)} exists, but dependency-cruiser is not installed; dependencies are never installed for you`);
  // Without a script that says so: `src` when there is one, else the top folders of the package that hold code.
  const inPkg = project.files.filter((f) => isCode(f) && packageAt(project, f)?.dir === gate.dir).map((f) => (gate.dir === '.' ? f : f.slice(gate.dir.length + 1)));
  const tops = existsSync(path.join(cwd, 'src')) ? ['src'] : [...new Set(inPkg.filter((f) => f.includes('/')).map((f) => f.split('/')[0]))];
  const folders = gate.folders.length ? gate.folders : tops;
  if (!folders.length) return null;
  const r = spawnSync(process.execPath, [bin, ...folders, '--config', gate.config, '--output-type', 'json'], { cwd, encoding: 'utf8', maxBuffer: 256 << 20 });
  const from = r.stdout?.indexOf('{') ?? -1; // it exits non-zero when an error rule fires; the JSON is still there
  if (from === -1) throw new Error(`dependency-cruiser failed: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0]}`);
  const result = JSON.parse(r.stdout.slice(from));

  // Paths are relative to the package; names of core and npm modules stay as they are.
  const toRepo = (p) => {
    const rel = path.posix.normalize(path.posix.join(gate.dir, p));
    return existsSync(path.join(project.root, rel)) ? rel : p;
  };
  const modules = new Map(result.modules.map((m) => [m.source, m]));
  /** Line numbers in `from` that import `target` (by the specifier the tool recorded). */
  const importLines = (fromPath, target) => {
    const dep = modules.get(fromPath)?.dependencies.find((d) => d.resolved === target);
    if (!dep) return [];
    let text;
    try { text = readFileSync(path.join(project.root, toRepo(fromPath)), 'utf8'); } catch { return []; }
    const quoted = [`'${dep.module}'`, `"${dep.module}"`];
    return text.split(/\r?\n/).flatMap((l, i) => (quoted.some((q) => l.includes(q)) ? [i + 1] : []));
  };

  const out = { CRITICAL: [], WARNING: [], OLD: [], untouched: 0, summary: result.summary };
  for (const v of result.summary.violations) {
    const cycle = (v.cycle ?? []).map((c) => (typeof c === 'string' ? c : c.name));
    const target = cycle[0] ?? v.to;
    const fromFile = changed.get(toRepo(v.from));
    if (!fromFile && ![target, ...cycle].some((p) => changed.has(toRepo(p)))) { out.untouched++; continue; }
    const lines = importLines(v.from, target);
    const isNew = !!fromFile && (fromFile.status === 'A' || fromFile.status === '?' || lines.some((n) => lineIsAdded(fromFile, n)));
    const where = `${toRepo(v.from)}${lines.length ? `:${lines.join(',')}` : ''}`;
    const via = cycle.length ? `cycle ${[v.from, ...cycle].map(toRepo).join(' -> ')}` : toRepo(v.to);
    const cls = !isNew ? 'OLD' : v.rule.severity === 'error' ? 'CRITICAL' : 'WARNING';
    out[cls].push(`${cls.padEnd(8)} ${v.rule.name}  ${where} -> ${via}`);
  }
  return out;
}

function main() {
  const root = repoRoot();
  const base = resolveBase(process.argv[2], root);
  const project = loadProject(root);
  const { files } = collectChanges(base.sha, { root, packageAt: (p) => packageAt(project, p) });
  const changed = new Map(files.filter((f) => f.status !== 'D').map((f) => [f.path, f]));
  const touched = [...new Set([...changed.values()].filter((f) => f.pkg !== null && isCode(f.path)).map((f) => f.pkg))];
  if (!touched.length) {
    console.log('dependency gate: skipped (no code of a package changed)');
    return;
  }
  const gates = new Map();
  const without = [];
  for (const dir of touched) {
    const gate = gateOf(project, project.packages.find((p) => p.dir === dir));
    if (gate) gates.set(gate.dir, gate);
    else without.push(dir);
  }
  if (without.length) console.log(`dependency gate: not configured in ${without.join(', ')} (no .dependency-cruiser config)`);
  for (const gate of gates.values()) {
    const out = cruise(project, gate, changed);
    if (!out) { console.log(`dependency gate · ${gate.dir}: no source folder found`); continue; }
    const s = out.summary;
    console.log(`dependency gate · ${gate.dir} (${gate.config}): ${s.totalCruised} modules, ${s.totalDependenciesCruised ?? 0} deps · overall ${s.error} errors / ${s.warn} warnings`);
    const lines = ['CRITICAL', 'WARNING', 'OLD'].flatMap((c) => out[c]);
    for (const l of lines) console.log(l);
    if (!lines.length) console.log('no violations involve changed files');
    console.log(`ignored: ${out.untouched} violation(s) in files this change does not touch`);
  }
}

try {
  main();
} catch (err) {
  console.error(`dependency gate: ${err.message}`);
  process.exitCode = 2;
}
