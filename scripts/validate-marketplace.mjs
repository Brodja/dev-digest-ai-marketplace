#!/usr/bin/env node
// Checks that `claude plugin validate` does not do. The numbers match docs/PLUGINS-SPEC.md, section 11.
//
//   node scripts/validate-marketplace.mjs [root]
//
// Prints one line per problem: file:line — what is wrong — how to fix it. Exit 0 = clean, 1 = problems.
// Node 20+, built-in modules only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHECKS = {
  1: 'catalog entries and plugin folders match, no plugin is empty',
  2: 'dependencies exist, fit their range and have no cycles',
  3: 'every dependency is really used',
  4: 'agent frontmatter has only supported fields',
  5: 'agent tools are known tools',
  6: 'preloaded skills exist and can be preloaded',
  7: 'scoped references point to real components',
  8: 'paths stay inside the plugin and exist',
  9: 'skill metadata is complete and safe',
  10: 'version, changelog and documents are in place',
  11: 'English only',
  12: 'no product names in plugins',
  13: 'no absolute paths and no secrets',
  14: 'external skills have a licence notice, no leftovers',
  15: 'a released version is not changed',
};

// Fields a plugin agent supports (Claude Code docs, "Frontmatter fields in plugin agents", 2026-12-21).
const AGENT_FIELDS = new Set([
  'name', 'description', 'model', 'effort', 'maxTurns', 'autoCompactWindow', 'tools', 'disallowedTools', 'skills',
  'memory', 'background', 'omitClaudeMd', 'isolation', 'color', 'experimental',
]);
const IGNORED_AGENT_FIELDS = new Set(['hooks', 'permissionMode', 'mcpServers', 'initialPrompt']);

// Tools an agent file may name (Claude Code docs, "Tools reference", 2026-12-21). TodoWrite is documented, but
// Claude Code 2.1.333 did not recognise it in an agent, and an agent without any known tool does not start.
const TOOLS = new Set([
  'Agent', 'AskUserQuestion', 'Bash', 'Edit', 'EnterPlanMode', 'EnterWorktree', 'ExitPlanMode', 'ExitWorktree', 'Glob', 'Grep',
  'LSP', 'Monitor', 'NotebookEdit', 'PowerShell', 'Read', 'SendMessage', 'Skill', 'TaskCreate', 'TaskGet', 'TaskList',
  'TaskOutput', 'TaskStop', 'TaskUpdate', 'ToolSearch', 'WebFetch', 'WebSearch', 'Workflow', 'Write',
]);
// An `allowed-tools` entry with one of these lets a skill write or run commands without asking.
const RISKY_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor', 'Write', 'Edit', 'NotebookEdit']);

// Names and paths of the product the components were extracted from.
const PRODUCT_PATTERNS = [
  /dev-?digest/i,
  /\breviewer-core\b/,
  /\bagent-runner\b/,
  /\bmcp-server\//,
  /\bvendor\/shared\b/,
  /(?<![\w/])server\/src\/(modules|adapters|platform|db)\//,
  /(?<![\w/])client\/src\/(app|components|lib|vendor)\//,
];
const ABSOLUTE_PATHS = [
  /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])/,
  /(?<![\w.~/-])\/(Users|home)\/[\w.-]+/,
  // Git Bash, WSL and Cygwin write drive C as a folder. Other single letters are left alone: they start web routes (/u/42).
  /(?<![\w.~/-])\/((mnt|cygdrive)\/)?[c-h]\/[\w.-]+/i,
  /\bfile:\/\/\//,
];
const SECRETS = [
  /\bsk-[A-Za-z0-9_-]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/, /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/, /\bxox[abprs]-[0-9A-Za-z-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const LEFTOVER = /(^|\/)(node_modules|results|[^/]+-workspace)\/|\.log$/;
const NOTICES = 'THIRD_PARTY_NOTICES.md'; // in the plugin that contains the external skills: only that folder is installed
const PLUGIN_DOCS = new Set(['README.md', 'CHANGELOG.md', 'COMPATIBILITY.md', NOTICES, '.claude-plugin/plugin.json']);

// The stable channel: the branch and the name of its catalog. A user cannot have two marketplaces with one name.
export const STABLE_BRANCH = 'stable';
export const stableName = (name) => (name.endsWith('-stable') ? name : `${name}-stable`);

// ------------------------------------------------------------------------------------------ versions

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Does `version` satisfy the npm-style `range`? Returns null when the range is written in a form we do not support. */
export function satisfies(version, range) {
  const v = SEMVER.exec(version);
  if (!v) return false;
  const have = [Number(v[1]), Number(v[2]), Number(v[3])];
  let unsupported = false;
  const inside = (part) => {
    const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/i.exec(part);
    if (!m) { unsupported = true; return false; }
    const op = m[1] ?? '';
    const nums = [m[2], m[3], m[4]].map((s) => (s === undefined || /[x*]/i.test(s) ? null : Number(s)));
    const known = nums.indexOf(null) === -1 ? 3 : nums.indexOf(null);
    if (known === 0) return true;
    const low = nums.map((n) => n ?? 0);
    const next = (i) => low.map((n, k) => (k < i ? n : k === i ? n + 1 : 0)); // first version after the one that ends at i
    if (op === '>=') return compare(have, low) >= 0;
    if (op === '<') return compare(have, low) < 0;
    if (op === '>') return known === 3 ? compare(have, low) > 0 : compare(have, next(known - 1)) >= 0;
    if (op === '<=') return known === 3 ? compare(have, low) <= 0 : compare(have, next(known - 1)) < 0;
    let last = known - 1; // `1.2.3` and `=1.2.3`: exact; `1.2`: any 1.2.x
    if (op === '~') last = Math.min(known - 1, 1);
    if (op === '^') {
      const first = low.findIndex((n) => n > 0);
      last = first === -1 || first >= known ? known - 1 : first;
    }
    return compare(have, low) >= 0 && compare(have, next(last)) < 0;
  };
  const ok = String(range).split('||').some((alternative) => {
    const parts = alternative.trim().replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1').split(/\s+/).filter(Boolean);
    return parts.length > 0 && parts.every(inside);
  });
  return unsupported ? null : ok;
}

// ------------------------------------------------------------------------------------------ parsing

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');
const stripComment = (s) => (/^\s*['"]/.test(s) ? s : s.replace(/(^|\s)#.*$/, ''));

/** Split `Read, Agent(a, b), Bash` on the commas outside parentheses. */
export function splitTools(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of value) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  return [...out, cur].map((s) => s.trim()).filter(Boolean);
}

/** YAML frontmatter, as far as agents and skills use it: scalars, block scalars, lists. null when there is none. */
export function frontmatter(text) {
  const lines = text.split('\n');
  if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end === -1) return null;
  const fields = new Map();
  let cur = null;
  for (let i = 1; i < end; i++) {
    const top = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(lines[i]);
    if (top) {
      const raw = stripComment(top[2] ?? '').trim();
      cur = { line: i + 1, value: /^[|>][+-]?$/.test(raw) ? '' : unquote(raw), items: [] };
      if (/^\[.*\]$/.test(raw)) cur.items = raw.slice(1, -1).split(',').map((s) => ({ value: unquote(s), line: i + 1 })).filter((x) => x.value);
      fields.set(top[1], cur);
    } else if (cur && /^\s+-\s+/.test(lines[i])) {
      const value = unquote(stripComment(lines[i].replace(/^\s+-\s+/, '')));
      if (value) cur.items.push({ value, line: i + 1 });
    } else if (cur && /^\s+[^#\s]/.test(lines[i])) cur.value = `${cur.value} ${lines[i].trim()}`.trim();
  }
  return { fields, end: end + 1 };
}

/** The entries of a `tools`-like field, written as one string or as a list. */
const entriesOf = (field) =>
  field ? (field.items.length ? field.items : splitTools(field.value).map((value) => ({ value, line: field.line }))) : [];

/** The same text with fenced code blocks and code spans blanked, line numbers unchanged. */
function withoutCode(text) {
  let fence = null;
  return text.split('\n').map((l) => {
    const m = /^\s*(`{3,}|~{3,})/.exec(l);
    if (m && (fence === null || (m[1][0] === fence[0] && m[1].length >= fence.length))) {
      fence = fence === null ? m[1] : null;
      return '';
    }
    return fence === null ? l.replace(/`[^`]*`/g, '') : '';
  }).join('\n');
}

// ------------------------------------------------------------------------------------------ the repository

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** Files under review: what git tracks or would add. Without git, everything except .git and the root node_modules. */
function listFiles(root) {
  try {
    // realpath: the temp folder is a link on macOS and a short name on some Windows machines
    if (fs.realpathSync.native(git(root, ['rev-parse', '--show-toplevel']).trim()) === fs.realpathSync.native(root)) {
      const out = git(root, ['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);
      const links = new Set(git(root, ['ls-files', '-s', '-z']).split('\0').filter((l) => l.startsWith('120000')).map((l) => l.split('\t')[1]));
      return { inGit: true, links, files: [...new Set(out)].filter((f) => fs.existsSync(path.join(root, f)) || isLink(path.join(root, f))).sort() };
    }
  } catch { /* not a git repository */ }
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (rel === '.git' || rel === 'node_modules') continue;
      if (e.isDirectory()) walk(rel);
      else files.push(rel);
    }
  };
  walk('');
  return { inGit: false, links: new Set(), files: files.sort() };
}

function isLink(abs) {
  try { return fs.lstatSync(abs).isSymbolicLink(); } catch { return false; }
}

// ------------------------------------------------------------------------------------------ validate

/** All problems of the marketplace at `root`: [{ check, file, line, message, fix }]. */
export function validate(root) {
  const problems = [];
  const report = (check, file, line, message, fix) => problems.push({ check, file, line: line || 1, message, fix });

  const { inGit, links, files } = listFiles(root);
  const fileSet = new Set(files);
  const dirSet = new Set(files.flatMap((f) => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  const exists = (rel) => fileSet.has(rel) || dirSet.has(rel);
  /** The notices of a plugin. They must name the source of a skill, so product names and source paths are allowed there. */
  const isNotices = (f) => /^plugins\/[^/]+\/([^/]+)$/.exec(f)?.[1] === NOTICES;

  const cache = new Map();
  /** File text with LF line ends; null for a binary file, a link or a missing file. */
  const read = (rel) => {
    if (!cache.has(rel)) {
      let text = null;
      if (fileSet.has(rel) && !isLink(path.join(root, rel))) {
        const buf = fs.readFileSync(path.join(root, rel));
        if (!buf.subarray(0, 8000).includes(0)) text = buf.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      }
      cache.set(rel, text);
    }
    return cache.get(rel);
  };
  const lineAt = (text, index) => text.slice(0, index).split('\n').length;
  const lineOf = (rel, needle) => {
    const text = read(rel) ?? '';
    const i = typeof needle === 'string' ? text.indexOf(needle) : text.search(needle);
    return i === -1 ? 1 : lineAt(text, i);
  };
  const json = (rel, check) => {
    try {
      return JSON.parse(read(rel));
    } catch (err) {
      const at = /line (\d+)/.exec(err.message)?.[1] ?? (/position (\d+)/.exec(err.message) ? lineAt(read(rel) ?? '', Number(/position (\d+)/.exec(err.message)[1])) : 1);
      report(check, rel, Number(at), `not valid JSON (${err.message.split('\n')[0]})`, 'correct the JSON syntax');
      return null;
    }
  };

  // ---- 1. catalog ↔ folders
  const catalogFile = '.claude-plugin/marketplace.json';
  if (!fileSet.has(catalogFile)) {
    report(1, catalogFile, 1, 'the catalog is missing', 'create .claude-plugin/marketplace.json with name, owner and plugins');
    return problems;
  }
  const catalog = json(catalogFile, 1);
  if (!catalog) return problems;
  const entries = Array.isArray(catalog.plugins) ? catalog.plugins : [];
  const marketplace = String(catalog.name ?? '').replace(/-stable$/, ''); // see stableName
  const plugins = new Map();
  for (const entry of entries) {
    const at = lineOf(catalogFile, `"${entry.name}"`);
    const dir = `plugins/${entry.name}`;
    if (plugins.has(entry.name)) {
      report(1, catalogFile, at, `plugin "${entry.name}" is listed twice`, 'remove one of the entries');
      continue;
    }
    if (entry.source !== `./${dir}`) report(1, catalogFile, at, `source of "${entry.name}" is ${JSON.stringify(entry.source)}`, `set it to "./${dir}"`);
    const manifestFile = `${dir}/.claude-plugin/plugin.json`;
    if (!fileSet.has(manifestFile)) {
      report(1, catalogFile, at, `"${entry.name}" has no ${manifestFile}`, 'create the plugin folder and its manifest, or remove the entry');
      continue;
    }
    const manifest = json(manifestFile, 1);
    if (!manifest) continue;
    if (manifest.name !== entry.name) {
      report(1, manifestFile, lineOf(manifestFile, '"name"'), `manifest name "${manifest.name}" differs from the catalog entry "${entry.name}"`, `set "name" to "${entry.name}"`);
    }
    plugins.set(entry.name, { name: entry.name, dir, manifest, manifestFile, entry, agents: new Map(), skills: new Map() });
  }
  for (const dir of [...dirSet].filter((d) => /^plugins\/[^/]+$/.test(d))) {
    const name = dir.slice('plugins/'.length);
    if (!entries.some((e) => e.name === name)) {
      report(1, catalogFile, lineOf(catalogFile, '"plugins"'), `folder ${dir} is not in the catalog`, `add { "name": "${name}", "source": "./${dir}" } to "plugins"`);
    }
  }

  // ---- components of every plugin
  for (const p of plugins.values()) {
    p.files = files.filter((f) => f.startsWith(`${p.dir}/`));
    for (const f of p.files) {
      const agent = /^plugins\/[^/]+\/agents\/([^/]+)\.md$/.exec(f);
      if (agent) {
        const fm = frontmatter(read(f) ?? '');
        p.agents.set(fm?.fields.get('name')?.value || agent[1], { file: f, stem: agent[1], fm });
      }
      const skill = /^plugins\/[^/]+\/skills\/([^/]+)\/SKILL\.md$/.exec(f);
      if (skill) p.skills.set(skill[1], { file: f, fm: frontmatter(read(f) ?? '') });
    }
    p.deps = (Array.isArray(p.manifest.dependencies) ? p.manifest.dependencies : []).map((d) => (typeof d === 'string' ? { name: d } : d));
  }
  const depNames = (p) => new Set(p.deps.map((d) => d.name));
  // Only manifest and documents: such a plugin installs without an error and does nothing.
  for (const p of plugins.values()) {
    const has = [/^agents\/.+\.md$/, /^commands\/.+\.md$/, /^skills\/[^/]+\/SKILL\.md$/, /^hooks\/hooks\.json$/, /^\.(mcp|lsp)\.json$/, /^output-styles\/.+\.md$/];
    const inline = ['commands', 'agents', 'skills', 'hooks', 'mcpServers', 'lspServers', 'outputStyles'].some((k) => p.manifest[k] !== undefined);
    if (!inline && !p.files.some((f) => has.some((re) => re.test(f.slice(p.dir.length + 1))))) {
      report(1, p.manifestFile, lineOf(p.manifestFile, '"name"'), `plugin "${p.name}" has no component`, 'add an agent, a skill or a hook, or remove the plugin from the catalog');
    }
  }

  // ---- 2. dependencies
  for (const p of plugins.values()) {
    for (const d of p.deps) {
      const at = lineOf(p.manifestFile, `"${d.name}"`);
      const target = plugins.get(d.name);
      if (!target) report(2, p.manifestFile, at, `dependency "${d.name}" is not in the catalog`, 'correct the name, or add that plugin first');
      else if (!d.version) report(2, p.manifestFile, at, `dependency "${d.name}" has no version range`, `write { "name": "${d.name}", "version": "^${target.manifest.version}" }`);
      else {
        const ok = satisfies(String(target.manifest.version), d.version);
        if (ok === null) report(2, p.manifestFile, at, `range "${d.version}" for "${d.name}" is not understood`, 'use a form such as ^1.0.0, ~1.2.0 or >=1.0.0 <2.0.0');
        else if (!ok) report(2, p.manifestFile, at, `"${d.name}" is ${target.manifest.version}, outside the range ${d.version}`, 'change the range after testing with that version');
      }
    }
  }
  const state = new Map();
  const visit = (p, trail) => {
    if (state.get(p.name) === 'done') return;
    if (state.get(p.name) === 'open') {
      const cycle = [...trail.slice(trail.indexOf(p.name)), p.name].join(' → ');
      report(2, p.manifestFile, lineOf(p.manifestFile, '"dependencies"'), `dependency cycle: ${cycle}`, 'move the shared component to the plugin that nothing else depends on');
      return;
    }
    state.set(p.name, 'open');
    for (const d of p.deps) if (plugins.has(d.name)) visit(plugins.get(d.name), [...trail, p.name]);
    state.set(p.name, 'done');
  };
  for (const p of plugins.values()) visit(p, []);

  // ---- 3. dependency really used
  for (const p of plugins.values()) {
    const working = p.files.filter((f) => !PLUGIN_DOCS.has(f.slice(p.dir.length + 1)));
    for (const d of p.deps.filter((x) => plugins.has(x.name))) {
      const used = new RegExp(`(?<![\\w.-])${d.name}:[a-z*]`);
      if (!working.some((f) => used.test(read(f) ?? ''))) {
        report(3, p.manifestFile, lineOf(p.manifestFile, `"${d.name}"`), `dependency "${d.name}" is declared but no agent, skill or script uses it`, `refer to a component as ${d.name}:<component>, or remove the dependency`);
      }
    }
  }

  // ---- 4, 5, 6. agents
  for (const p of plugins.values()) {
    for (const a of p.agents.values()) {
      if (!a.fm) {
        report(4, a.file, 1, 'the agent has no frontmatter', 'start the file with a --- block that has name, description and tools');
        continue;
      }
      for (const key of ['name', 'description', 'tools']) {
        if (!a.fm.fields.has(key)) report(4, a.file, 1, `the agent has no "${key}"`, key === 'tools' ? 'list the tools; without the field the agent gets every tool' : `add "${key}" to the frontmatter`);
      }
      const name = a.fm.fields.get('name');
      if (name && name.value !== a.stem) report(4, a.file, name.line, `agent name "${name.value}" differs from the file name`, `rename the file to ${name.value}.md`);
      for (const [key, field] of a.fm.fields) {
        if (IGNORED_AGENT_FIELDS.has(key)) report(4, a.file, field.line, `Claude Code ignores "${key}" in a plugin agent`, key === 'hooks' ? 'move the hook to hooks/hooks.json and check agent_type there' : `remove "${key}"`);
        else if (!AGENT_FIELDS.has(key)) report(4, a.file, field.line, `unknown agent field "${key}"`, 'remove it or correct the spelling');
      }
      for (const key of ['tools', 'disallowedTools']) {
        for (const t of entriesOf(a.fm.fields.get(key))) {
          const base = t.value.replace(/\(.*$/s, '').trim();
          if (base.startsWith('mcp__')) report(5, a.file, t.line, `"${t.value}" is an MCP tool; the plugins ship no MCP server`, 'remove it');
          else if (!TOOLS.has(base)) report(5, a.file, t.line, `unknown tool "${t.value}"`, 'use a name from the Claude Code tools reference; an agent with no known tool does not start');
        }
      }
      for (const s of entriesOf(a.fm.fields.get('skills'))) {
        const [owner, skill] = s.value.includes(':') ? s.value.split(':') : [p.name, s.value];
        const target = plugins.get(owner);
        const found = target?.skills.get(skill);
        if (!found) {
          const other = [...plugins.values()].find((q) => q.skills.has(skill));
          report(6, a.file, s.line, `skill "${s.value}" does not exist; Claude Code would skip it silently`, other ? `write ${other.name}:${skill}` : 'correct the name or add the skill');
          continue;
        }
        if (owner !== p.name && !depNames(p).has(owner)) report(6, a.file, s.line, `skill "${s.value}" belongs to a plugin that is not a dependency`, `add "${owner}" to dependencies in ${p.manifestFile}`);
        if (found.fm?.fields.get('disable-model-invocation')?.value === 'true') report(6, a.file, s.line, `skill "${s.value}" sets disable-model-invocation, so it cannot be preloaded`, 'remove it from "skills" or remove that setting');
      }
    }
  }

  // ---- 7. scoped references, and bare names of our agents
  const pluginNames = [...plugins.keys()].sort((a, b) => b.length - a.length);
  const agentNames = new Set([...plugins.values()].flatMap((p) => [...p.agents.keys()]));
  const scoped = pluginNames.length ? new RegExp(`(?<![\\w.-])(${pluginNames.join('|')}):([a-z][a-z0-9-]*)`, 'g') : null;
  const eachLine = (rel, fn) => (read(rel) ?? '').split('\n').forEach((l, i) => fn(l, i + 1));
  for (const p of plugins.values()) {
    for (const f of p.files.filter((x) => !x.endsWith('/CHANGELOG.md') && !isNotices(x))) { // check 14 reads the notices
      eachLine(f, (l, n) => {
        for (const [ref, owner, component] of l.matchAll(scoped)) {
          const target = plugins.get(owner);
          if (!target.agents.has(component) && !target.skills.has(component)) report(7, f, n, `${ref} does not exist`, `correct the name, or add the component to ${target.dir}`);
          else if (owner !== p.name && !depNames(p).has(owner)) report(7, f, n, `${ref} is used, but "${owner}" is not a dependency`, `add "${owner}" to dependencies in ${p.manifestFile}`);
        }
        const called = [
          ...[...l.matchAll(/(?:subagent_type["']?\s*[:=]\s*["']?|--agent\s+|@agent-)([a-z][a-z0-9-]*)(?![\w:-])/g)].map((m) => m[1]),
          ...[...l.matchAll(/\bAgent\(([^)]*)\)/g)].flatMap((m) => m[1].split(',').map((s) => s.trim())),
        ];
        for (const name of called.filter((x) => agentNames.has(x))) {
          const owner = [...plugins.values()].find((q) => q.agents.has(name));
          report(7, f, n, `agent "${name}" is called by its bare name`, `write ${owner.name}:${name}`);
        }
      });
    }
  }

  // ---- 8. paths
  for (const p of plugins.values()) {
    const inside = (from, target) => {
      const rel = path.posix.normalize(path.posix.join(from, target));
      return { rel, ok: rel === p.dir || rel.startsWith(`${p.dir}/`) };
    };
    const need = (f, n, shown, from, target) => {
      const { rel, ok } = inside(from, target);
      if (!ok) report(8, f, n, `${shown} leaves the plugin folder; such files are not installed`, `move the file into ${p.dir}`);
      else if (rel !== p.dir && !exists(rel.replace(/\/$/, ''))) report(8, f, n, `${shown} points to a missing file`, `create ${rel} or correct the path`);
    };
    for (const f of p.files) {
      if (links.has(f) || isLink(path.join(root, f))) { // git on Windows may check a link out as a text file
        report(8, f, 1, 'symbolic link', 'replace the link with a real file, or refer to the other plugin by its scoped name');
        continue;
      }
      const skillDir = /^(plugins\/[^/]+\/skills\/[^/]+)\//.exec(f)?.[1];
      eachLine(f, (l, n) => {
        for (const [shown, variable, target] of l.matchAll(/\$\{(CLAUDE_PLUGIN_ROOT|CLAUDE_SKILL_DIR)\}(?:\\?["'])?((?:\/[\w.@+-]+)*)/g)) {
          if (variable === 'CLAUDE_SKILL_DIR' && !skillDir) report(8, f, n, 'CLAUDE_SKILL_DIR is filled in only inside a skill', 'use ${CLAUDE_PLUGIN_ROOT}');
          else need(f, n, shown, variable === 'CLAUDE_SKILL_DIR' ? skillDir : p.dir, target || '.');
        }
        const local = /(?:^|[^\w])(\.claude\/(?:skills|agents|hooks)\/[\w./-]*)/.exec(l);
        if (local && !isNotices(f)) report(8, f, n, `${local[1]} is a path of the source repository`, 'use a scoped name, ${CLAUDE_PLUGIN_ROOT} or ${CLAUDE_SKILL_DIR}');
        if (/\.(mjs|cjs|js)$/.test(f)) {
          for (const m of l.matchAll(/(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) need(f, n, m[1], path.posix.dirname(f), m[1]);
        }
      });
      if (f.endsWith('.md')) for (const link of relativeLinks(read(f) ?? '')) need(f, link.line, link.target, path.posix.dirname(f), link.target);
    }
  }
  for (const f of files.filter((x) => x.endsWith('.md') && !x.startsWith('plugins/'))) {
    for (const link of relativeLinks(read(f) ?? '')) {
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(f), link.target)).replace(/\/$/, '');
      if (rel.startsWith('..') || (rel !== '.' && !exists(rel))) report(8, f, link.line, `${link.target} points to a missing file`, 'correct the link');
    }
  }

  // ---- 9. skills
  for (const p of plugins.values()) {
    for (const [folder, s] of p.skills) {
      const field = (k) => s.fm?.fields.get(k);
      if (!s.fm) {
        report(9, s.file, 1, 'the skill has no frontmatter', 'start the file with a --- block that has name and description');
        continue;
      }
      if (field('name')?.value !== folder) report(9, s.file, field('name')?.line, `skill name "${field('name')?.value ?? ''}" differs from its folder "${folder}"`, `set "name: ${folder}"`);
      const description = field('description')?.value ?? '';
      if (!description) report(9, s.file, field('description')?.line, 'the skill has no description', 'say what it does and when to use it');
      else if (description.length > 1024) report(9, s.file, field('description').line, `the description has ${description.length} characters`, 'shorten it to 1,024 or fewer');
      for (const t of entriesOf(field('allowed-tools'))) {
        const ownScript = /^Bash\(.*\$\{CLAUDE_(SKILL_DIR|PLUGIN_ROOT)\}/.test(t.value);
        if (RISKY_TOOLS.has(t.value.replace(/\(.*$/s, '')) && !ownScript) {
          report(9, s.file, t.line, `allowed-tools lets the skill use ${t.value} without asking`, 'remove it, or limit it to a script of the plugin: Bash("${CLAUDE_SKILL_DIR}/scripts/name.sh" *)');
        }
      }
    }
  }

  // ---- 10. version and documents
  for (const p of plugins.values()) {
    const m = p.manifest;
    const version = String(m.version ?? '');
    if (!SEMVER.test(version)) report(10, p.manifestFile, lineOf(p.manifestFile, '"version"'), `version "${version}" is not MAJOR.MINOR.PATCH`, 'write a version such as 1.0.0');
    if (p.entry.version !== undefined) report(10, catalogFile, lineOf(catalogFile, `"${p.name}"`), `the entry of "${p.name}" has a version`, `keep the version only in ${p.manifestFile}`);
    for (const key of ['description', 'license', 'repository']) {
      if (typeof m[key] !== 'string' || !m[key]) report(10, p.manifestFile, 1, `"${key}" is missing or not a string`, `add "${key}" to the manifest`);
    }
    if (!m.author?.name) report(10, p.manifestFile, 1, '"author.name" is missing', 'add "author": { "name": "…" }');
    for (const doc of ['README.md', 'CHANGELOG.md', 'COMPATIBILITY.md']) {
      if (!fileSet.has(`${p.dir}/${doc}`)) report(10, `${p.dir}/${doc}`, 1, 'the file is missing', 'create it; docs/PLUGIN-GUIDELINES.md says what belongs in it');
    }
    const changelog = read(`${p.dir}/CHANGELOG.md`);
    if (changelog !== null && !new RegExp(`^## \\[?${version.replace(/[.+]/g, '\\$&')}\\]?(\\s|$)`, 'm').test(changelog)) {
      report(10, `${p.dir}/CHANGELOG.md`, 1, `no entry for version ${version}`, `add a "## ${version}" section`);
    }
    const readme = read(`${p.dir}/README.md`);
    if (readme !== null && !readme.includes(`plugin install ${p.name}@${marketplace}`)) {
      report(10, `${p.dir}/README.md`, 1, 'no install command', `add: claude plugin install ${p.name}@${marketplace}`);
    }
  }

  // ---- 11, 12, 13. text rules
  const strip = (s) => s.split(marketplace).join('');
  for (const f of files) {
    if (/[\u0400-\u04FF]/.test(f)) report(11, f, 1, 'the file name has Cyrillic letters', 'rename it in English');
    if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.example')) report(13, f, 1, 'an environment file is in the repository', 'delete it, add it to .gitignore and replace every value it held');
    if (f.startsWith('plugins/') && PRODUCT_PATTERNS.some((re) => re.test(strip(f)))) report(12, f, 1, 'the path has a product name', 'rename the file');
    eachLine(f, (l, n) => {
      if (/[\u0400-\u04FF]/.test(l)) report(11, f, n, 'Cyrillic text', 'translate it into English');
      if (f.startsWith('plugins/') && !isNotices(f)) {
        for (const re of PRODUCT_PATTERNS) {
          const m = re.exec(strip(l));
          if (m) report(12, f, n, `product name or path "${m[0]}"`, 'describe the role instead, or take the value from the project the plugin runs in');
        }
      }
      if (ABSOLUTE_PATHS.some((re) => re.test(l))) report(13, f, n, 'absolute path', 'use a relative path, ${CLAUDE_PLUGIN_ROOT} or ~/');
      if (SECRETS.some((re) => re.test(l))) report(13, f, n, 'this looks like a secret', 'revoke it first, then remove it; see docs/SECURITY.md');
    });
  }

  // ---- 14. licences and leftovers
  if (fileSet.has(NOTICES)) report(14, NOTICES, 1, 'the notices lie in the root of the repository, so they are not installed with a plugin', `move them to plugins/<name>/${NOTICES} of the plugin that contains the skills`);
  for (const p of plugins.values()) {
    const noticesFile = `${p.dir}/${NOTICES}`;
    const notices = parseNotices(read(noticesFile) ?? '');
    const own = Array.isArray(p.manifest.metadata?.ownSkills) ? p.manifest.metadata.ownSkills : [];
    for (const name of own.filter((s) => !p.skills.has(s))) report(14, p.manifestFile, lineOf(p.manifestFile, `"${name}"`), `metadata.ownSkills names "${name}", which does not exist`, 'remove it from the list');
    for (const [name, s] of p.skills) {
      const notice = notices.get(`${p.name}:${name}`);
      if (own.includes(name)) {
        if (notice) report(14, noticesFile, notice.line, `${p.name}:${name} is listed as third-party and as our own`, `keep it either here or in metadata.ownSkills of ${p.manifestFile}`);
        continue;
      }
      if (!notice) report(14, s.file, 1, `${p.name}:${name} has no licence notice`, `add "## ${p.name}:${name}" with Source, Licence and Copyright to ${noticesFile}; for our own skill add it to metadata.ownSkills`);
      else for (const key of ['Source', 'Licence', 'Copyright']) if (!notice.fields.has(key)) report(14, noticesFile, notice.line, `the notice of ${p.name}:${name} has no "${key}"`, `add "- ${key}: …"`);
    }
    for (const [ref, notice] of notices) {
      const [owner, name] = ref.split(':');
      if (owner !== p.name || !p.skills.has(name)) report(14, noticesFile, notice.line, `${ref} is listed but not shipped in this plugin`, 'remove the section, correct the name, or move it to the plugin that contains the skill');
    }
  }
  for (const f of files) if (LEFTOVER.test(f)) report(14, f, 1, 'a leftover of a local run', 'delete it and add it to .gitignore');

  // ---- 15. a released version is frozen
  if (inGit) {
    for (const p of plugins.values()) {
      const tag = `${p.name}--v${p.manifest.version}`;
      let released = true;
      try { git(root, ['rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`]); } catch { released = false; }
      if (!released) continue;
      const changed = [
        ...git(root, ['diff', '--name-only', '-z', `refs/tags/${tag}`, '--', p.dir]).split('\0'),
        ...git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', p.dir]).split('\0'),
      ].filter(Boolean);
      if (changed.length) {
        report(15, p.manifestFile, lineOf(p.manifestFile, '"version"'), `${changed.length} file(s) differ from the released tag ${tag}, for example ${changed[0]}`, 'bump the version and add a CHANGELOG entry; never move the tag');
      }
    }
  }

  return problems.sort((a, b) => a.check - b.check || a.file.localeCompare(b.file) || a.line - b.line);
}

/** Relative links of a Markdown file, outside code: [{ target, line }]. */
function relativeLinks(text) {
  return withoutCode(text).split('\n').flatMap((l, i) =>
    [...l.matchAll(/\]\(<?([^)\s>]+)>?[^)]*\)/g)]
      .map((m) => ({ target: m[1].replace(/[#?].*$/, ''), line: i + 1 }))
      .filter((x) => x.target && /[./]/.test(x.target) && !/^([a-z][a-z0-9+.-]*:|\/|\$\{)/i.test(x.target)));
}

/** Sections of THIRD_PARTY_NOTICES.md: `## plugin:skill` with `- Source: …`, `- Licence: …`, `- Copyright: …`. */
function parseNotices(text) {
  const out = new Map();
  let cur = null;
  text.split('\n').forEach((l, i) => {
    const head = /^## +([a-z0-9-]+:[a-z0-9-]+)\s*$/.exec(l);
    if (head) out.set(head[1], (cur = { line: i + 1, fields: new Set() }));
    else if (/^## /.test(l)) cur = null;
    const field = /^- (Source|Licence|Copyright): *\S/.exec(l);
    if (field && cur) cur.fields.add(field[1]);
  });
  return out;
}

// ------------------------------------------------------------------------------------------ command line

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const problems = validate(root);
  for (const p of problems) console.error(`${p.file}:${p.line} — ${p.message} — ${p.fix} [check ${p.check}]`);
  console.log(problems.length ? `\nvalidate-marketplace: ${problems.length} problem(s)` : `validate-marketplace: ${Object.keys(CHECKS).length} checks passed`);
  process.exitCode = problems.length ? 1 : 0;
}
