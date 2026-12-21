// File and git access shared by the run-plan command lines. Node 20+, built-in modules only.
import fs from 'node:fs';
import path from 'node:path';
import { git as runGit, repoRoot } from '../../../scripts/lib.mjs';
import { loadProject } from '../../../scripts/project.mjs';
import { parsePlan, parseSpec, specCandidates } from './plan.mjs';

let root = null;
let project = null;

/** Root of the user's repository, from git and the working directory: the script itself lies in the plugin cache. */
export const ROOT = () => (root ??= repoRoot());
export const PROJECT = () => (project ??= loadProject(ROOT()));

/** git in the root of the repository, stdout without CR. Optional locks are off: agents work in the same checkout. */
export function git(args, opts = {}) {
  return runGit(args, { cwd: ROOT(), env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, ...opts });
}

/** Real path of a file that may not exist yet: links and short names of its parents are resolved. */
function realPath(abs) {
  for (let dir = abs, rest = []; ; rest = [path.basename(dir), ...rest], dir = path.dirname(dir)) {
    try { return path.join(fs.realpathSync.native(dir), ...rest); } catch { if (path.dirname(dir) === dir) return abs; }
  }
}

/** Path relative to the root, with `/` separators. */
export const rel = (abs) => path.relative(realPath(ROOT()), realPath(abs)).split(path.sep).join('/');

export function die(tool, msg) {
  console.error(`${tool}: ${msg}`);
  process.exit(2);
}

/** Run a command line: an error becomes one line on stderr and exit 2, never a stack trace. */
export function main(tool, fn) {
  try { fn(); } catch (err) { die(tool, err.message); }
}

/** A path given by the user: relative to the working directory, else to the root. */
export function locate(p) {
  const here = path.resolve(p);
  return fs.existsSync(here) ? here : path.resolve(ROOT(), p);
}

/** Read and parse a plan and the spec its header points at (spec null when not found). null when there is no plan file. */
export function loadPlan(planArg) {
  const planAbs = locate(planArg);
  if (!fs.existsSync(planAbs)) return null;
  const planPath = rel(planAbs);
  const plan = parsePlan(fs.readFileSync(planAbs, 'utf8'), planPath, PROJECT());
  project = plan.project; // §9 may choose the scripts of the checks
  const specPath = specCandidates(planPath, plan.specLink).find((p) => fs.existsSync(path.join(ROOT(), p))) ?? null;
  const spec = specPath ? parseSpec(fs.readFileSync(path.join(ROOT(), specPath), 'utf8')) : null;
  return { plan, planPath, spec, specPath };
}

/** State folder of a run, `.run-plan/<plan number or --run id>/`; the folder may not exist yet. */
export function runPath(id) {
  if (!/^[A-Za-z0-9][\w.-]*$/.test(id)) throw new Error(`a run id is a file name (letters, digits, . _ -), got '${id}'`);
  return path.join(ROOT(), '.run-plan', id);
}

/** The same folder, for writing: `.run-plan/` exists and ignores itself in git. */
export function runDir(id) {
  const dir = runPath(id);
  const ignore = path.join(path.dirname(dir), '.gitignore');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  return dir;
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Working-tree changes from `git status`, untracked files listed one by one, without our own state folder. */
export function dirtyPaths() {
  const parts = git(['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-z', '-uall']).split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    out.push(e.slice(3));
    if (e[0] === 'R' || e[0] === 'C') i++; // the next entry is the rename source
  }
  return out.filter((p) => !p.startsWith('.run-plan/'));
}

/** Content hash per path; `deleted` for a file that is not there. */
export function hashes(files) {
  const isFile = (f) => { try { return fs.statSync(path.join(ROOT(), f)).isFile(); } catch { return false; } };
  const existing = files.filter(isFile);
  const out = Object.fromEntries(files.map((f) => [f, 'deleted']));
  if (existing.length) {
    const lines = git(['hash-object', '--no-filters', '--stdin-paths'], { input: existing.join('\n') }).trim().split('\n');
    existing.forEach((f, i) => { out[f] = lines[i]; });
  }
  return out;
}
