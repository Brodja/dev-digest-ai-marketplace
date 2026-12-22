#!/usr/bin/env node
// Release of one plugin: checks what docs/RELEASES.md asks for, then lets `claude plugin tag` create and push the tag.
//
//   node scripts/release.mjs                    state and release order of every plugin
//   node scripts/release.mjs <plugin>           the checks, and what --push would do; changes nothing
//   node scripts/release.mjs <plugin> --push    the same checks, then the tag, here and on origin
//
// Exit 0 = ready, released, or the list was printed; 1 = something is missing; 2 = wrong arguments.
// Node 20+, built-in modules only. The state of CI is not checked: the script prints the commit to look at.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChangelog } from './build-index.mjs';
import { satisfies, validate } from './validate-marketplace.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The name `claude plugin tag` gives a tag, and the only one a version range is resolved through. */
export const tagName = (plugin, version) => `${plugin}--v${version}`;
export const parseTag = (tag) => {
  const m = /^([a-z0-9][a-z0-9-]*)--v(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?)$/.exec(tag);
  return m ? { plugin: m[1], version: m[2] } : null;
};

// ------------------------------------------------------------------------------------------ git and claude

export function git(root, args, options = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['pipe', 'pipe', 'pipe'], ...options }).trim();
}

/** The output of a git command, or null when it fails. */
export function tryGit(root, args) {
  try { return git(root, args); } catch { return null; }
}

/** Branches and tags that origin has now (not what the last fetch left here): name → commit. */
export function readOrigin(root) {
  const heads = new Map();
  const tags = new Map();
  let out;
  try { out = git(root, ['ls-remote', 'origin']); } catch (e) { throw new Error(`origin cannot be read: ${lastLine(e.stderr || e.message)}`); }
  for (const line of out.split('\n')) {
    const m = /^([0-9a-f]+)\trefs\/(heads|tags)\/(.+?)(\^\{\})?$/.exec(line);
    if (!m) continue;
    if (m[2] === 'heads') heads.set(m[3], m[1]);
    else if (m[4] || !tags.has(m[3])) tags.set(m[3], m[1]); // an annotated tag has a second line, ^{}, with its commit
  }
  return { heads, tags };
}

/** Run Claude Code in the repository. No argument needs quoting: they are constants and plugin names from `readPlugins`. */
export function runClaude(root, args) {
  const options = { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  // On Windows claude may be a .cmd file, which only starts through a shell.
  const r = process.platform === 'win32' ? spawnSync(['claude', ...args].join(' '), { ...options, shell: true }) : spawnSync('claude', args, options);
  return { ok: !r.error && r.status === 0, output: r.error ? r.error.message : `${r.stdout}${r.stderr}`.trim() };
}

const lastLine = (text) => String(text).trim().split('\n').at(-1);

// ------------------------------------------------------------------------------------------ the plugins

/**
 * The plugins of a catalog in release order: [{ name, dir, version, deps, step }]. `read` returns the text of a file,
 * from the working tree or from a commit. A plugin gets a later step than everything it depends on.
 */
export function readPlugins(read) {
  const catalog = JSON.parse(read('.claude-plugin/marketplace.json'));
  const plugins = catalog.plugins.map(({ name, source }) => {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || source !== `./plugins/${name}`) throw new Error(`the catalog entry "${name}" does not point to ./plugins/${name}`);
    const dir = `plugins/${name}`;
    const manifest = JSON.parse(read(`${dir}/.claude-plugin/plugin.json`));
    return { name, dir, version: manifest.version, deps: manifest.dependencies ?? [] };
  });
  const byName = new Map(plugins.map((p) => [p.name, p]));
  const step = (p, trail = []) => {
    if (trail.includes(p.name)) throw new Error(`dependency cycle: ${[...trail, p.name].join(' → ')}`);
    return 1 + Math.max(0, ...p.deps.filter((d) => byName.has(d.name)).map((d) => step(byName.get(d.name), [...trail, p.name])));
  };
  for (const p of plugins) p.step = step(p);
  return plugins.sort((a, b) => a.step - b.step); // a stable sort: the catalog order within a step
}

// ------------------------------------------------------------------------------------------ the conditions

const pass = (text) => ({ ok: true, text });
const fail = (text, fix, waitsFor) => ({ ok: false, text, fix, waitsFor });

/** Conditions that are the same for every plugin. */
function repositoryChecks(root, plugins, origin, claude) {
  const checks = [];
  const branch = tryGit(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  checks.push(branch === 'main' ? pass('branch main') : fail(branch ? `branch ${branch}, not main` : 'no branch is checked out', 'git switch main'));

  const dirty = git(root, ['status', '--porcelain']).split('\n').filter(Boolean);
  checks.push(dirty.length ? fail(`the working tree has ${dirty.length} change(s), for example ${dirty[0].trim()}`, 'commit them through a pull request, or put them away') : pass('clean working tree'));

  const head = git(root, ['rev-parse', 'HEAD']);
  const main = origin.heads.get('main');
  checks.push(head === main ? pass('the same commit as main on origin') : fail(`HEAD is ${head.slice(0, 7)}, main on origin is ${main?.slice(0, 7) ?? 'missing'}`, 'git pull --ff-only; what is not on origin goes there through a pull request'));

  // The validator compares released folders with the tags of this clone, so they have to be the ones of origin.
  const stale = plugins.map((p) => tagName(p.name, p.version)).filter((t) => origin.tags.has(t) && tryGit(root, ['rev-parse', '-q', '--verify', `refs/tags/${t}^{commit}`]) !== origin.tags.get(t));
  checks.push(stale.length ? fail(`this clone does not have the tag ${stale[0]} as it is on origin`, 'git fetch origin --tags') : pass('the release tags are those of origin'));

  const problems = validate(root);
  checks.push(problems.length ? fail(`validator: ${problems.length} problem(s), for example ${problems[0].file}: ${problems[0].message}`, 'npm run validate') : pass('validator'));
  checks.push(strict(root, claude, '.'));
  return checks;
}

function strict(root, claude, target) {
  const command = `claude plugin validate ${target} --strict`;
  const r = claude(root, ['plugin', 'validate', target, '--strict']);
  return r.ok ? pass(command) : fail(`${command}: ${lastLine(r.output)}`, 'run it to see everything it says');
}

/** Conditions of one plugin. */
function pluginChecks(root, plugin, origin, claude) {
  const { name, dir, version } = plugin;
  const tag = tagName(name, version);
  const checks = [strict(root, claude, dir)];

  const changelog = path.join(root, dir, 'CHANGELOG.md');
  const section = fs.existsSync(changelog) ? parseChangelog(fs.readFileSync(changelog, 'utf8').replace(/\r\n/g, '\n')).find((s) => s.version === version) : null;
  if (!section) checks.push(fail(`CHANGELOG.md has no section ${version}`, `add "## ${version} — YYYY-MM-DD"`));
  else if (/unreleased/i.test(section.label) || !isDate(section.headingDate)) checks.push(fail(`CHANGELOG.md: section ${version} is "${section.label}"`, `write the date: "## ${version} — YYYY-MM-DD"`));
  else checks.push(pass(`CHANGELOG.md: ${version}, ${section.headingDate}`));

  for (const d of plugin.deps) {
    const range = d.version ?? '*';
    // A range does not match a pre-release, so such a tag does not count.
    const versions = [...origin.tags.keys()].map(parseTag).filter((t) => t?.plugin === d.name && !/[-+]/.test(t.version) && satisfies(t.version, range)).map((t) => t.version);
    const best = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
    checks.push(best ? pass(`${d.name} ${range} → ${tagName(d.name, best)}`) : fail(`${d.name} has no tag on origin that fits ${range}`, `release it first: node scripts/release.mjs ${d.name} --push`, d.name));
  }

  if (origin.tags.has(tag)) checks.push(fail(`${tag} is already on origin`, 'a released version is final: raise the version in plugin.json'));
  else if (tryGit(root, ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) checks.push(fail(`${tag} exists only in this clone, for example after a push that failed`, `nobody has it yet: git tag -d ${tag}, then run this again`));
  else checks.push(pass(`${tag} is new`));
  return checks;
}

const isDate = (text) => text !== null && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().startsWith(text);

// ------------------------------------------------------------------------------------------ output

const print = (log, checks) => {
  for (const c of checks) log(`  ${c.ok ? '✓' : '✗'} ${c.text}${c.ok ? '' : ` — ${c.fix}`}`);
};

/** The page with the checks of a commit, when the repository is on GitHub. */
function checksPage(root, sha) {
  const m = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(tryGit(root, ['remote', 'get-url', 'origin']) ?? '');
  return m ? `https://github.com/${m[1]}/commit/${sha}/checks` : 'the page of the commit';
}

/** `release.mjs` without arguments. */
export function showState({ root, claude = runClaude, log = console.log }) {
  const plugins = readPlugins((rel) => fs.readFileSync(path.join(root, rel), 'utf8'));
  const origin = readOrigin(root);
  const common = repositoryChecks(root, plugins, origin, claude);
  log(`Repository, commit ${git(root, ['rev-parse', '--short', 'HEAD'])}`);
  print(log, common);
  log('');
  const rows = plugins.map((p) => {
    const tag = tagName(p.name, p.version);
    if (origin.tags.has(tag)) return [String(p.step), p.name, p.version, tag, 'released'];
    const failed = pluginChecks(root, p, origin, claude).filter((c) => !c.ok);
    const missing = failed.filter((c) => !c.waitsFor).map((c) => c.text);
    if (failed.some((c) => c.waitsFor)) missing.push(`waits for ${failed.flatMap((c) => c.waitsFor ?? []).join(', ')}`);
    if (common.some((c) => !c.ok)) missing.unshift('see ✗ above');
    return [String(p.step), p.name, p.version, `${tag} (not set)`, missing.length ? `not ready: ${missing.join('; ')}` : 'ready'];
  });
  const table = [['Step', 'Plugin', 'Version', 'Tag', 'State'], ...rows];
  const width = table[0].map((_, i) => Math.max(...table.map((r) => r[i].length)));
  for (const r of table) log(r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(width[i]))).join('  '));
  log('\nRelease the steps in this order; plugins of one step in any order. Check one: node scripts/release.mjs <plugin>');
  return 0;
}

/** `release.mjs <plugin> [--push]`. Returns the exit code. */
export function release({ root, name, push = false, claude = runClaude, log = console.log }) {
  const plugins = readPlugins((rel) => fs.readFileSync(path.join(root, rel), 'utf8'));
  const plugin = plugins.find((p) => p.name === name);
  if (!plugin) {
    log(`"${name}" is not in the catalog. Plugins: ${plugins.map((p) => p.name).join(', ')}`);
    return 2;
  }
  const tag = tagName(name, plugin.version);
  const origin = readOrigin(root);
  const checks = [...repositoryChecks(root, plugins, origin, claude), ...pluginChecks(root, plugin, origin, claude)];
  const head = git(root, ['rev-parse', 'HEAD']);
  log(`${name} ${plugin.version} → ${tag}`);
  print(log, checks);
  const failed = checks.filter((c) => !c.ok).length;
  if (failed) {
    log(`\nNot ready: ${failed} condition(s) not met. Nothing was changed.`);
    return 1;
  }
  log(`\nCommit: ${head}`);
  log(`CI is not checked here. It must be green for this commit: ${checksPage(root, head)}\n`);

  const r = claude(root, ['plugin', 'tag', plugin.dir, push ? '--push' : '--dry-run']);
  log(r.output);
  if (!push) {
    log(r.ok ? `\nReady. Nothing was changed. To release: node scripts/release.mjs ${name} --push` : '\nNot ready: claude plugin tag refused.');
    return r.ok ? 0 : 1;
  }
  if (readOrigin(root).tags.get(tag) !== head) {
    log(`\nNot released: ${tag} is not on origin at ${head.slice(0, 7)}. If the tag was created here, delete it with git tag -d ${tag} and run this again.`);
    return 1;
  }
  log(`\nReleased: ${tag} is on origin at ${head.slice(0, 7)}. From now on ${plugin.dir} changes only together with the version.`);
  return 0;
}

// ------------------------------------------------------------------------------------------ command line

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const names = args.filter((a) => a !== '--push');
  const push = args.includes('--push');
  try {
    if (names.length > 1 || names[0]?.startsWith('-') || (push && !names.length)) {
      console.error('usage: node scripts/release.mjs [<plugin> [--push]]');
      process.exitCode = 2;
    } else process.exitCode = names.length ? release({ root: ROOT, name: names[0], push }) : showState({ root: ROOT });
  } catch (e) {
    console.error(`release: ${e.message}`);
    process.exitCode = 1;
  }
}
