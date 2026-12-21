// What changed, against which base, and which skills cover it. Read-only: it asks git and classifies the answer.
// Used by scope.mjs, depcruise-changed.mjs and the run-plan scripts. Node 20+, built-in modules only.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isCode, isDoc, isEnvFile, isGenerated, isLockfile, isMigration, isTestPath } from './paths.mjs';

/** Run git and return stdout without CR (core.autocrlf=true on Windows). git's own messages go into the error. */
export function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['pipe', 'pipe', 'pipe'], ...opts }).replace(/\r/g, '');
}

function tryGit(args, cwd) {
  try { return git(args, { cwd }).trim(); } catch { return ''; }
}

/** Root of the repository around the working directory. Throws an Error with a reason for the user when there is none. */
export function repoRoot(cwd = process.cwd()) {
  let root;
  try {
    root = git(['rev-parse', '--show-toplevel'], { cwd }).trim();
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('git is not on PATH');
    const said = String(err.stderr ?? '').split('\n')[0].replace(/^fatal:\s*/, '').trim();
    throw new Error(/dubious ownership/.test(said) ? `git refuses this folder: ${said}` : 'not a git repository — run it inside one (`git init`, then a first commit)');
  }
  if (!root) throw new Error('the working directory is inside .git — run it from the project');
  return root;
}

/** Refs to compare with, best first: the default branch of the remote, then main, then master. */
export function baseCandidates(cwd = process.cwd()) {
  const remotes = tryGit(['remote'], cwd).split('\n').filter(Boolean);
  const remote = remotes.includes('origin') ? 'origin' : remotes[0];
  const head = remote ? tryGit(['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`], cwd) : '';
  return [...new Set([head, ...['main', 'master'].flatMap((b) => (remote ? [`${remote}/${b}`, b] : [b]))])].filter(Boolean);
}

/** Merge-base of HEAD with the given ref, else with the first of baseCandidates that has one. */
export function resolveBase(arg, cwd = process.cwd()) {
  const candidates = arg ? [arg] : baseCandidates(cwd);
  for (const ref of candidates) {
    const sha = tryGit(['merge-base', ref, 'HEAD'], cwd);
    if (sha) return { ref, sha };
  }
  throw new Error(`no common commit of HEAD and ${candidates.join(' / ')} — pass the base branch as an argument`);
}

const isNew = (status) => status === 'A' || status === '?';

/** Tags of a changed file: they drive the hard flags of scope.mjs. */
export function tagsOf(p, status) {
  const t = [];
  if (isMigration(p)) t.push(isNew(status) ? 'migration-new' : 'migration-edit');
  if (isLockfile(p)) t.push('lockfile');
  if (isEnvFile(p) || /(^|\/)(secrets|credentials)\.json$|\.(pem|p12|pfx)$|(^|\/)id_(rsa|ed25519|ecdsa)$/i.test(p)) t.push('secret-file');
  if (isGenerated(p)) t.push('generated');
  if (isTestPath(p)) t.push('test');
  return t;
}

/** A generator appends to its journal for every migration it writes: with a new .sql next to it that is not an edit. */
export function reconcileMigrationTags(files) {
  const addsSql = (dir) => files.some((f) => isNew(f.status) && f.path.endsWith('.sql') && f.path.startsWith(dir));
  for (const f of files) {
    const dir = /^(.*?)meta\/_journal\.json$/.exec(f.path)?.[1];
    if (dir === undefined || f.status === 'D' || !addsSql(dir)) continue;
    f.tags = f.tags.map((t) => (t === 'migration-edit' ? 'migration-new' : t));
  }
}

export const UI = ['react', 'next', 'vue', 'nuxt', 'svelte', '@angular/core', 'solid-js', 'preact'];
export const BACKEND = [
  'fastify', 'express', '@nestjs/core', 'koa', 'hono', '@hapi/hapi', 'drizzle-orm', '@prisma/client', 'typeorm', 'knex', 'kysely',
  'pg', 'postgres', 'mongoose',
];
export const POSTGRES = ['pg', 'postgres', '@neondatabase/serverless'];

/**
 * Which skill covers a changed file: a dependency of its package decides, not the name of its folder. The
 * implementation-planner prompt holds the same table, and a test compares the two.
 */
export const SKILL_RULES = [
  { skill: 'engineering-standards:onion-architecture', files: 'code', when: 'a backend dependency, or no UI library', test: (has) => has(BACKEND) || !has(UI) },
  { skill: 'engineering-standards:frontend-architecture', files: 'code', when: 'a UI library', test: (has) => has(UI) },
  { skill: 'engineering-standards:react-best-practices', files: 'code', when: 'react, next', test: (has) => has(['react', 'next']) },
  { skill: 'engineering-standards:react-testing-library', files: 'tests', when: '@testing-library/react', test: (has) => has(['@testing-library/react']) },
  { skill: 'engineering-standards:fastify-best-practices', files: 'code', when: 'fastify, @nestjs/platform-fastify', test: (has) => has(['fastify', '@nestjs/platform-fastify']) },
  { skill: 'engineering-standards:drizzle-orm-patterns', files: 'code', when: 'drizzle-orm', test: (has) => has(['drizzle-orm']) },
  { skill: 'engineering-standards:postgresql-table-design', files: 'schema', when: 'a PostgreSQL driver', test: (has) => has(POSTGRES) },
  { skill: 'engineering-standards:zod', files: 'code', when: 'zod', test: (has) => has(['zod']) },
  { skill: 'engineering-standards:security', files: 'code', when: 'always', test: () => true },
];

const FILE_KINDS = {
  code: isCode,
  tests: (p) => isCode(p) && isTestPath(p),
  schema: (p) => isMigration(p) || /\.sql$|(^|\/)schemas?(\/|\.[cm]?[jt]s$)|\.entity\.ts$/i.test(p),
};

/** Skills for one file; `deps` is the set of dependency names of its package. Documents and configs get none. */
export function skillsOf(p, deps = new Set()) {
  if (isDoc(p)) return [];
  const has = (names) => names.some((n) => deps.has(n));
  return SKILL_RULES.filter((r) => FILE_KINDS[r.files](p) && r.test(has)).map((r) => r.skill);
}

/** Parse `git diff -U0` into { path: [[start, end], …] } of added or modified new-side lines. */
export function addedRanges(diffText) {
  const out = {};
  let cur = null;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++ ')) {
      // strip "+++ b/"; git ends a name that contains a space with a tab
      cur = line === '+++ /dev/null' ? null : line.slice(6).replace(/\t$/, '');
      if (cur) out[cur] ??= [];
      continue;
    }
    const m = cur && line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (m) {
      const start = Number(m[1]);
      const len = m[2] === undefined ? 1 : Number(m[2]);
      if (len > 0) out[cur].push([start, start + len - 1]);
    }
  }
  return out;
}

/**
 * All open changes against the base: committed and not merged, staged, unstaged (`git diff <base>`) and untracked.
 * One record per file. `packageAt(path)` gives the package of a file ({ dir, deps }) or null.
 */
export function collectChanges(baseSha, { root = repoRoot(), packageAt = () => null } = {}) {
  const files = new Map();
  const add = (p, status, from) => {
    const pkg = packageAt(p);
    files.set(p, { path: p, status, from, pkg: pkg?.dir ?? null, tags: tagsOf(p, status), skills: skillsOf(p, pkg?.deps), added: [] });
  };

  // -M -C: a file moved and replaced by a stub at the old path shows as a copy, so only its really changed lines count.
  const ns = git(['-c', 'core.quotePath=false', 'diff', '--name-status', '-M', '-C', '-z', baseSha], { cwd: root }).split('\0');
  for (let i = 0; i < ns.length; ) {
    const st = ns[i++];
    if (!st) continue;
    const code = st[0];
    if (code === 'R' || code === 'C') { const from = ns[i++]; add(ns[i++], code, from); }
    else add(ns[i++], code);
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root }).split('\0').filter(Boolean);
  for (const p of untracked) if (!p.startsWith('.run-plan/')) add(p, '?');

  const ranges = addedRanges(git(
    ['-c', 'core.quotePath=false', 'diff', '-U0', '-M', '-C', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', baseSha],
    { cwd: root },
  ));
  for (const f of files.values()) {
    if (f.status === '?') {
      let n = 0;
      try { n = readFileSync(path.join(root, f.path), 'utf8').split(/\r?\n/).length; } catch { /* unreadable: no lines */ }
      f.added = n ? [[1, n]] : [];
    } else {
      f.added = ranges[f.path] ?? [];
    }
  }
  const list = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : 1)); // not localeCompare: the same order on every machine
  reconcileMigrationTags(list);
  return { root, files: list };
}

export const lineIsAdded = (file, line) => !!file && file.added.some(([s, e]) => line >= s && line <= e);
export const fmtRanges = (r) => r.map(([s, e]) => (s === e ? `${s}` : `${s}-${e}`)).join(',') || '—';
