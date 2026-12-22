#!/usr/bin/env node
// Data of the catalog site (docs/SITE-SPEC.md, section 4), built from this repository:
//
//   node scripts/build-index.mjs [--out <dir>]      default: site/public
//
// Writes index.json, releases.json, stats.json and bodies/. Node 20+, built-in modules only, no network and no timestamps:
// the same files and tags give the same bytes. Exit 0 = written, 1 = the catalog cannot be read.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatter, satisfies, splitTools, STABLE_BRANCH, stableName } from './validate-marketplace.mjs';

export const SCHEMA = 1;
const BRANCH = 'main';
const GENERATED = ['index.json', 'releases.json', 'stats.json', 'bodies'];
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/** Plain code-point order: the same on every machine, unlike localeCompare. */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ------------------------------------------------------------------------------------------ files

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** What the validator reviews too: files git tracks or would add. Without git, every file except .git and node_modules. */
function listFiles(root) {
  try {
    if (fs.realpathSync.native(git(root, ['rev-parse', '--show-toplevel']).trim()) === fs.realpathSync.native(root)) {
      return git(root, ['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter((f) => f && fs.existsSync(path.join(root, f)));
    }
  } catch { /* not a git repository */ }
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) files.push(rel);
    }
  };
  walk('');
  return files;
}

/** Tag name → its date (YYYY-MM-DD). Empty without git or without tags. */
function readTags(root, warn) {
  try {
    const out = git(root, ['for-each-ref', '--format=%(refname:short)%09%(creatordate:short)', 'refs/tags']);
    return new Map(out.split('\n').filter(Boolean).map((l) => l.split('\t')));
  } catch {
    warn('git is not available here, so no plugin is shown as released');
    return new Map();
  }
}

// ------------------------------------------------------------------------------------------ text

/** Markdown → plain text for search: no markup, link targets or HTML; code keeps its words. */
export function toText(markdown) {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/^\s*(`{3,}|~{3,}).*$/gm, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<(https?:[^>]+)>/g, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, ' ')
    .replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*`]|~~/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One line of Markdown as plain text, cut on a word boundary. */
function summaryText(markdown, max = 240) {
  const text = toText(markdown);
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max).replace(/[\s,;:.—-]+$/, '')}…`;
}

const readText = (root, rel) => {
  try { return fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n?/g, '\n'); } catch { return null; }
};

/** The text of a component file without its frontmatter. */
function withoutFrontmatter(text) {
  const fm = frontmatter(text);
  return fm ? text.split('\n').slice(fm.end).join('\n').replace(/^\n+/, '') : text;
}

/** A field written as one string (`Read, Glob`) or as a YAML list. */
const listField = (field) => (field ? (field.items.length ? field.items.map((i) => i.value) : splitTools(field.value)) : []);

/** `tags:` inside the `metadata:` block of a skill: `a, b`, `[a, b]` or a list. */
function metadataTags(text) {
  const lines = text.split('\n');
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  let inMetadata = false;
  for (let i = 1; i < end; i++) {
    if (/^\S/.test(lines[i])) inMetadata = /^metadata:\s*$/.test(lines[i]);
    const m = inMetadata && /^\s+tags:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (m[1].trim()) return m[1].replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean);
    const items = [];
    for (let j = i + 1; j < end && /^\s+-\s+/.test(lines[j]); j++) items.push(lines[j].replace(/^\s+-\s+/, '').trim());
    return items;
  }
  return [];
}

// ------------------------------------------------------------------------------------------ changelog

const compareVersions = (a, b) => {
  const x = SEMVER.exec(a ?? '');
  const y = SEMVER.exec(b ?? '');
  if (!x || !y) return byText(a ?? '', b ?? '');
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  return x[4] && !y[4] ? -1 : !x[4] && y[4] ? 1 : byText(x[4] ?? '', y[4] ?? '');
};

/** `## <version> — <label>` sections of a changelog, outside code blocks. Headings without a version are skipped. */
export function parseChangelog(text) {
  const sections = [];
  let fence = null;
  let cur = null;
  for (const line of text.split('\n')) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f && (fence === null || f[1][0] === fence[0])) fence = fence === null ? f[1] : null;
    const head = fence === null && !f ? /^##\s+(.+?)\s*$/.exec(line) : null;
    if (head) {
      const m = /^\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\]?(?:\s*[—–-]+\s*|\s+|$)(.*)$/.exec(head[1]);
      cur = m ? { version: m[1], label: m[2].trim(), lines: [] } : null;
      if (cur) sections.push(cur);
      continue;
    }
    cur?.lines.push(line);
  }
  return sections.map(({ version, label, lines }) => {
    const body = lines.join('\n').trim();
    return { version, label, headingDate: /\b(\d{4}-\d{2}-\d{2})\b/.exec(label)?.[1] ?? null, summary: firstItem(body), body };
  });
}

/** The first list item or paragraph of a section, as plain text. Sub-headings and code are skipped. */
function firstItem(body) {
  const lines = body.split('\n');
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(`{3,}|~{3,})/.test(lines[i])) { fence = !fence; continue; }
    if (fence || !lines[i].trim() || /^\s*#/.test(lines[i]) || /^\s*(\|.*\||<!--)/.test(lines[i])) continue;
    const item = /^\s*([-*+]|\d+[.)])\s+/.test(lines[i]);
    const parts = [lines[i]];
    for (let j = i + 1; j < lines.length && lines[j].trim() && !/^\s*(#|```|~~~)/.test(lines[j]); j++) {
      if (item ? !/^\s+\S/.test(lines[j]) || /^\s*([-*+]|\d+[.)])\s+/.test(lines[j]) : /^\s*([-*+]|\d+[.)])\s+/.test(lines[j])) break;
      parts.push(lines[j]);
    }
    return summaryText(parts.join(' '));
  }
  return '';
}

// ------------------------------------------------------------------------------------------ components

function readHooks(file, text, warn) {
  let json;
  try { json = JSON.parse(text); } catch { warn(`${file}: not valid JSON, the hooks are left out`); return null; }
  const events = [];
  for (const event of Object.keys(json?.hooks ?? {}).sort(byText)) {
    for (const group of Array.isArray(json.hooks[event]) ? json.hooks[event] : []) {
      const commands = (Array.isArray(group?.hooks) ? group.hooks : []).map((h) =>
        h?.type === 'command' || h?.command ? [h.command, ...(Array.isArray(h.args) ? h.args : [])].filter(Boolean).join(' ') : `${h?.type ?? 'unknown'} hook`);
      events.push({ event, matcher: typeof group?.matcher === 'string' && group.matcher ? group.matcher : null, commands });
    }
  }
  return { description: typeof json?.description === 'string' ? json.description : '', events };
}

/** Skills, agents, commands and hooks in the default folders of one plugin. */
function readComponents(root, plugin, dir, files, warn) {
  const inDir = files.filter((f) => f.startsWith(`${dir}/`)).map((f) => f.slice(dir.length + 1));
  const found = [];
  const add = (kind, stem, source, extra) => {
    if (!SAFE_SEGMENT.test(stem)) { warn(`${source}: the name "${stem}" cannot be a file name, so it is left out`); return; }
    found.push({ kind, stem, source, ...extra });
  };
  for (const f of inDir) {
    let m;
    if ((m = /^skills\/([^/]+)\/SKILL\.md$/.exec(f))) add('skill', m[1], `${dir}/${f}`);
    else if ((m = /^agents\/([^/]+)\.md$/.exec(f))) add('agent', m[1], `${dir}/${f}`);
    else if ((m = /^commands\/([^/]+)\.md$/.exec(f))) add('command', m[1], `${dir}/${f}`);
    else if (f === 'hooks/hooks.json') add('hook', 'hooks', `${dir}/${f}`);
  }

  const artifacts = [];
  for (const c of found) {
    const text = readText(root, c.source) ?? '';
    if (c.kind === 'hook') {
      const hooks = readHooks(c.source, text, warn);
      if (!hooks) continue;
      const scripts = hooks.events.flatMap((e) => e.commands).join(' ').match(/[\w.-]+\.(m?js|cjs|ts|sh|py|ps1)\b/g) ?? [];
      artifacts.push({
        id: `${plugin}:${c.stem}`, kind: 'hook', name: c.stem, plugin, description: hooks.description, source: c.source, body: null, invoke: null,
        events: hooks.events,
        text: [hooks.description, ...hooks.events.map((e) => `${e.event} ${e.matcher ?? ''}`), ...scripts].join(' ').replace(/\s+/g, ' ').trim(),
      });
      continue;
    }
    const fm = frontmatter(text);
    if (!fm && c.kind === 'agent') { warn(`${c.source}: no frontmatter, so it is not an agent and is left out`); continue; }
    const field = (k) => fm?.fields.get(k);
    const name = field('name')?.value || c.stem;
    if (name !== c.stem) warn(`${c.source}: name "${name}" differs from the file name; the file name is used`);
    const body = withoutFrontmatter(text);
    const entry = {
      id: `${plugin}:${c.stem}`, kind: c.kind, name: c.stem, plugin, description: field('description')?.value ?? '', source: c.source,
      body: `bodies/${plugin}/${c.kind}s/${c.stem}.md`, bodyText: body,
    };
    if (c.kind === 'agent') {
      Object.assign(entry, {
        invoke: `claude --agent ${plugin}:${c.stem}`,
        model: field('model')?.value || null,
        tools: listField(field('tools')),
        disallowedTools: listField(field('disallowedTools')),
        skills: listField(field('skills')).map((s) => (s.includes(':') ? s : `${plugin}:${s}`)),
      });
    } else {
      const skillDir = c.kind === 'skill' ? c.source.slice(0, -'/SKILL.md'.length) : null;
      Object.assign(entry, {
        invoke: `/${plugin}:${c.stem}`,
        argumentHint: field('argument-hint')?.value || null,
        manualOnly: field('disable-model-invocation')?.value === 'true',
        keywords: metadataTags(text),
        files: skillDir ? files.filter((f) => f.startsWith(`${skillDir}/`) && f !== c.source).map((f) => f.slice(skillDir.length + 1)).sort(byText) : [],
      });
    }
    entry.text = toText(body);
    artifacts.push(entry);
  }

  const seen = new Map();
  for (const a of artifacts) {
    if (seen.has(a.id)) throw new Error(`${a.source}: ${a.id} is also the id of ${seen.get(a.id)}; the site needs one page per id`);
    seen.set(a.id, a.source);
  }
  return artifacts.sort((a, b) => byText(a.kind, b.kind) || byText(a.name, b.name));
}

// ------------------------------------------------------------------------------------------ the catalog

/** GitHub `owner/repo` and its URL from the `repository` field of the root package.json, or null. */
function readRepository(root) {
  let pkg;
  try { pkg = JSON.parse(readText(root, 'package.json') ?? 'null'); } catch { return null; }
  const raw = typeof pkg?.repository === 'string' ? pkg.repository : pkg?.repository?.url;
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(raw ?? '') ?? /^github:([\w.-]+)\/([\w.-]+)$/.exec(raw ?? '');
  return m ? { slug: `${m[1]}/${m[2]}`, url: `https://github.com/${m[1]}/${m[2]}` } : null;
}

const normalizeDependency = (d) =>
  typeof d === 'string' ? { name: d, range: null } : { name: String(d?.name ?? ''), range: typeof d?.version === 'string' ? d.version : null };

/** Everything the site needs, in memory. Throws when the catalog cannot be read. */
export function buildIndex(root) {
  const warnings = [];
  const warn = (message) => warnings.push(message);
  const catalogText = readText(root, '.claude-plugin/marketplace.json');
  if (catalogText === null) throw new Error('.claude-plugin/marketplace.json is missing');
  let catalog;
  try { catalog = JSON.parse(catalogText); } catch (e) { throw new Error(`.claude-plugin/marketplace.json is not valid JSON: ${e.message}`); }
  if (!Array.isArray(catalog.plugins)) throw new Error('.claude-plugin/marketplace.json has no "plugins" list');

  const files = listFiles(root).map((f) => f.split(path.sep).join('/')).sort(byText);
  const tags = readTags(root, warn);
  const repository = readRepository(root);
  if (!repository) warn('package.json has no GitHub "repository", so the site has no links to files and no "marketplace add" command');
  const market = String(catalog.name ?? '');
  const bodies = new Map();
  const plugins = [];
  const artifacts = [];

  for (const entry of catalog.plugins) {
    const name = String(entry?.name ?? '');
    const local = typeof entry?.source === 'string' && entry.source.startsWith('./');
    const dir = local ? path.posix.normalize(entry.source).replace(/\/$/, '') : null;
    if (!SAFE_SEGMENT.test(name)) { warn(`catalog entry "${name}" has a name that cannot be a file name, so it is left out`); continue; }
    if (local && (dir.startsWith('..') || !fs.existsSync(path.join(root, dir)))) { warn(`${name}: the folder ${entry.source} does not exist`); continue; }
    let manifest = {};
    if (local) {
      const manifestText = readText(root, `${dir}/.claude-plugin/plugin.json`);
      try { manifest = manifestText === null ? {} : JSON.parse(manifestText); } catch { warn(`${dir}/.claude-plugin/plugin.json is not valid JSON`); }
      if (manifestText === null) warn(`${dir}: no .claude-plugin/plugin.json, so the catalog entry is used`);
    } else warn(`${name}: its source is outside this repository, so only the catalog entry is shown`);
    const field = (k) => manifest[k] ?? entry[k] ?? null;
    const version = typeof field('version') === 'string' ? field('version') : null;
    const tag = version ? `${name}--v${version}` : null;

    const docs = { readme: null, changelog: null, compatibility: null };
    const docTexts = {};
    for (const [key, file] of [['readme', 'README.md'], ['changelog', 'CHANGELOG.md'], ['compatibility', 'COMPATIBILITY.md']]) {
      const text = local ? readText(root, `${dir}/${file}`) : null;
      if (text === null) { if (local) warn(`${dir}/${file} is missing`); continue; }
      docs[key] = `bodies/${name}/${file}`;
      docTexts[key] = text;
      bodies.set(docs[key], text);
    }

    const components = local ? readComponents(root, name, dir, files, warn) : [];
    for (const a of components) {
      if (a.body) bodies.set(a.body, a.bodyText);
      delete a.bodyText;
      artifacts.push(a);
    }
    const ids = (kind) => components.filter((c) => c.kind === kind).map((c) => c.id);
    const author = field('author');
    plugins.push({
      name,
      description: String(field('description') ?? ''),
      version,
      author: author && typeof author === 'object' ? { name: author.name ?? null, url: author.url ?? null } : author ? { name: String(author), url: null } : null,
      license: field('license'),
      keywords: Array.isArray(field('keywords')) ? field('keywords').map(String) : [],
      homepage: field('homepage'),
      dependencies: (Array.isArray(field('dependencies')) ? field('dependencies') : []).map(normalizeDependency).filter((d) => d.name),
      dependents: [],
      components: { skills: ids('skill'), agents: ids('agent'), hooks: ids('hook'), commands: ids('command') },
      release: tag && tags.has(tag) ? { tag, date: tags.get(tag) } : null,
      docs,
      install: { cli: `claude plugin install ${name}@${market} --scope project`, session: `/plugin install ${name}@${market}` },
      source: dir,
      external: !local,
      text: toText(docTexts.readme ?? ''),
      changelog: parseChangelog(docTexts.changelog ?? ''),
    });
  }

  // dependencies: the version each one has here, whether the range accepts it, and the reverse list
  const byName = new Map(plugins.map((p) => [p.name, p]));
  for (const p of plugins) {
    p.dependencies = p.dependencies.map((d) => {
      const target = byName.get(d.name);
      const satisfied = !target ? false : !d.range ? true : target.version ? satisfies(target.version, d.range) : null;
      if (!target) warn(`${p.name}: the dependency "${d.name}" is not in this catalog`);
      target?.dependents.push(p.name);
      return { name: d.name, range: d.range, version: target?.version ?? null, satisfied };
    });
  }
  for (const p of plugins) p.dependents.sort(byText);

  // releases: one entry per changelog section of every plugin
  const releases = plugins.flatMap((p) => p.changelog.map((s) => {
    const tag = `${p.name}--v${s.version}`;
    const tagged = tags.has(tag);
    return { plugin: p.name, version: s.version, label: s.label, date: tagged ? tags.get(tag) : s.headingDate, tag: tagged ? tag : null, summary: s.summary, body: s.body };
  }));
  releases.sort((a, b) =>
    (a.date === null) !== (b.date === null) ? (a.date === null ? -1 : 1)
      : byText(b.date ?? '', a.date ?? '') || byText(a.plugin, b.plugin) || compareVersions(b.version, a.version));
  for (const p of plugins) delete p.changelog;

  const count = (kind) => artifacts.filter((a) => a.kind === kind).length;
  const stats = {
    plugins: plugins.length,
    released: plugins.filter((p) => p.release).length,
    skills: count('skill'),
    agents: count('agent'),
    hooks: count('hook'),
    commands: count('command'),
    dependencies: plugins.reduce((n, p) => n + p.dependencies.length, 0),
  };

  const index = {
    schema: SCHEMA,
    marketplace: {
      name: market,
      description: String(catalog.description ?? ''),
      owner: catalog.owner && typeof catalog.owner === 'object' ? { name: catalog.owner.name ?? null, url: catalog.owner.url ?? null } : null,
      repository: repository?.url ?? null,
      branch: BRANCH,
      add: repository ? { cli: `claude plugin marketplace add ${repository.slug}`, session: `/plugin marketplace add ${repository.slug}` } : null,
      stable: repository && market ? { name: stableName(market), add: `claude plugin marketplace add ${repository.slug}#${STABLE_BRANCH}` } : null,
    },
    plugins,
    artifacts,
  };
  return { index, releases, stats, bodies, warnings };
}

/** Write the generated files into `outDir`, replacing the previous ones and leaving every other file there alone. */
export function writeIndex(result, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of GENERATED) fs.rmSync(path.join(outDir, name), { recursive: true, force: true, maxRetries: 5 });
  const json = (value) => `${JSON.stringify(value)}\n`;
  fs.writeFileSync(path.join(outDir, 'index.json'), json(result.index));
  fs.writeFileSync(path.join(outDir, 'releases.json'), json(result.releases));
  fs.writeFileSync(path.join(outDir, 'stats.json'), json(result.stats));
  for (const [rel, text] of [...result.bodies].sort(([a], [b]) => byText(a, b))) {
    const file = path.join(outDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
  }
}

// ------------------------------------------------------------------------------------------ command line

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const at = process.argv.indexOf('--out');
  const outDir = path.resolve(at > 0 && process.argv[at + 1] ? process.argv[at + 1] : path.join(root, 'site', 'public'));
  try {
    const result = buildIndex(root);
    writeIndex(result, outDir);
    for (const w of result.warnings) console.error(`warning: ${w}`);
    const size = fs.statSync(path.join(outDir, 'index.json')).size;
    const s = result.stats;
    console.log(`build-index: plugins ${s.plugins}, released ${s.released}, skills ${s.skills}, agents ${s.agents}, hooks ${s.hooks}, `
      + `commands ${s.commands} → ${path.relative(root, outDir).split(path.sep).join('/') || '.'} (index.json ${(size / 1024).toFixed(1)} KB)`);
  } catch (e) {
    console.error(`build-index: ${e.message}`);
    process.exitCode = 1;
  }
}
