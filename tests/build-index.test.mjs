// scripts/build-index.mjs: the data of the catalog site (docs/SITE-SPEC.md, section 4).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildIndex, parseChangelog, toText, writeIndex } from '../scripts/build-index.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- a small marketplace: flow → rules, and one remote plugin

const manifest = (name, extra = {}) => JSON.stringify({
  name, version: '1.0.0', description: `The ${name} plugin`, author: { name: 'Owner', url: 'https://example.com/owner' }, license: 'MIT', ...extra,
}, null, 2);

const BASE = {
  'package.json': JSON.stringify({ name: 'market', repository: 'https://github.com/owner/market' }),
  '.claude-plugin/marketplace.json': JSON.stringify({
    name: 'sample-market', description: 'Sample plugins', owner: { name: 'Owner' },
    plugins: [
      { name: 'rules', source: './plugins/rules' },
      { name: 'flow', source: './plugins/flow' },
      { name: 'remote', source: { source: 'github', repo: 'someone/remote' }, description: 'Lives elsewhere' },
    ],
  }),
  'plugins/rules/.claude-plugin/plugin.json': manifest('rules', { version: '1.2.0', keywords: ['layers', 'rules'] }),
  'plugins/rules/README.md': '# rules\n\nSee [the changelog](CHANGELOG.md).\n',
  'plugins/rules/CHANGELOG.md': '# Changelog\n\n## 1.2.0 — 2026-11-02\n\n### Changed\n\n- Folded **rules**\n  over two lines.\n- Second item.\n\n'
    + '```text\n## 9.9.9 — not a heading\n```\n\n## [1.0.0] - 2026-10-01\n\nFirst release.\n',
  'plugins/rules/COMPATIBILITY.md': '# Compatibility\n\n| Requirement | Value |\n|---|---|\n| Node.js | 20 |\n',
  'plugins/rules/skills/layers/SKILL.md': '---\nname: layers\ndescription: >\n  Layer rules\n  for every project.\nmetadata:\n  tags: [layers, onion]\n---\n\n# Layers\n\nRings point inward.\n',
  'plugins/rules/skills/layers/references/detail.md': '# Detail\n',
  'plugins/flow/.claude-plugin/plugin.json': manifest('flow', { dependencies: [{ name: 'rules', version: '^1.0.0' }] }),
  'plugins/flow/README.md': '# flow\n',
  'plugins/flow/CHANGELOG.md': '# Changelog\n\n## 1.0.0 — unreleased\n\n- The reviewer.\n',
  'plugins/flow/agents/reviewer.md': '---\nname: reviewer\ndescription: "Reviews a change: layers and contracts."\nmodel: sonnet\n'
    + 'tools: Read, Agent(flow:helper, rules:x), Grep\ndisallowedTools: Write, Bash\nskills:\n  # preloaded\n  - rules:layers\n  - checklist\n---\n\nReview the diff.\n',
  'plugins/flow/skills/checklist/SKILL.md': '---\nname: checklist\ndescription: "Runs the checklist."\ndisable-model-invocation: true\nargument-hint: "<plan> [tests=off]"\n---\n\nSteps.\n',
  'plugins/flow/commands/ship.md': '---\ndescription: Ships the change.\n---\n\nShip it.\n',
  'plugins/flow/hooks/hooks.json': JSON.stringify({
    description: 'Guards the reviewer.',
    hooks: { PreToolUse: [{ matcher: 'Write|Bash', hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs'] }] }] },
  }),
  'plugins/flow/hooks/guard.mjs': 'process.exitCode = 0;\n',
};

function withMarket(changes, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-'));
  try {
    for (const [rel, text] of Object.entries({ ...BASE, ...changes })) {
      if (text === null) continue;
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    }
    return run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}

const build = (changes = {}) => withMarket(changes, (root) => buildIndex(root));
const plugin = (result, name) => result.index.plugins.find((p) => p.name === name);
const artifact = (result, id) => result.index.artifacts.find((a) => a.id === id);

const DATE = '2026-11-05T12:00:00+00:00';
const git = (root, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false',
  '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_DATE: DATE, GIT_COMMITTER_DATE: DATE } });

/** Every file under `dir` with its bytes, for comparing two builds. */
function snapshot(dir) {
  const out = {};
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(next);
      else out[next] = fs.readFileSync(path.join(dir, next), 'utf8');
    }
  };
  walk('');
  return out;
}

// ---------------------------------------------------------------- plugins

describe('plugins', () => {
  it('takes the version and the dependencies from the manifest', () => {
    const r = build();
    assert.equal(plugin(r, 'rules').version, '1.2.0');
    assert.deepEqual(plugin(r, 'flow').dependencies, [{ name: 'rules', range: '^1.0.0', version: '1.2.0', satisfied: true }]);
    assert.deepEqual(plugin(r, 'rules').dependents, ['flow']);
  });

  it('marks a range that the current version does not satisfy, and a dependency outside the catalog', () => {
    const r = build({ 'plugins/flow/.claude-plugin/plugin.json': manifest('flow', { dependencies: [{ name: 'rules', version: '^2.0.0' }, 'ghost'] }) });
    assert.deepEqual(plugin(r, 'flow').dependencies, [
      { name: 'rules', range: '^2.0.0', version: '1.2.0', satisfied: false },
      { name: 'ghost', range: null, version: null, satisfied: false },
    ]);
    assert.ok(r.warnings.some((w) => /"ghost" is not in this catalog/.test(w)));
  });

  it('keeps owner, licence, keywords and the install commands', () => {
    const p = plugin(build(), 'rules');
    assert.deepEqual(p.author, { name: 'Owner', url: 'https://example.com/owner' });
    assert.equal(p.license, 'MIT');
    assert.deepEqual(p.keywords, ['layers', 'rules']);
    assert.deepEqual(p.install, { cli: 'claude plugin install rules@sample-market --scope project', session: '/plugin install rules@sample-market' });
  });

  it('builds the marketplace commands from the repository of package.json', () => {
    const m = build().index.marketplace;
    assert.equal(m.repository, 'https://github.com/owner/market');
    assert.deepEqual(m.add, { cli: 'claude plugin marketplace add owner/market', session: '/plugin marketplace add owner/market' });
    assert.deepEqual(m.stable, { name: 'sample-market-stable', add: 'claude plugin marketplace add owner/market#stable' });
  });

  it('lists a plugin whose source is outside the repository with its catalog fields only', () => {
    const r = build();
    const p = plugin(r, 'remote');
    assert.equal(p.external, true);
    assert.equal(p.description, 'Lives elsewhere');
    assert.deepEqual(p.components, { skills: [], agents: [], hooks: [], commands: [] });
    assert.ok(r.warnings.some((w) => /remote: its source is outside this repository/.test(w)));
  });

  it('gives a missing document as null, with a warning', () => {
    const r = build({ 'plugins/flow/COMPATIBILITY.md': null });
    assert.equal(plugin(r, 'flow').docs.compatibility, null);
    assert.ok(r.warnings.includes('plugins/flow/COMPATIBILITY.md is missing'));
  });

  it('stops when the catalog is missing', () => {
    assert.throws(() => build({ '.claude-plugin/marketplace.json': null }), /marketplace\.json is missing/);
  });
});

// ---------------------------------------------------------------- components

describe('components', () => {
  it('reads a folded description as text, and the tags of metadata', () => {
    const a = artifact(build(), 'rules:layers');
    assert.equal(a.description, 'Layer rules for every project.');
    assert.deepEqual(a.keywords, ['layers', 'onion']);
    assert.deepEqual(a.files, ['references/detail.md']);
    assert.equal(a.invoke, '/rules:layers');
  });

  it('reads the fields of an agent and scopes its own skills', () => {
    const a = artifact(build(), 'flow:reviewer');
    assert.equal(a.description, 'Reviews a change: layers and contracts.');
    assert.equal(a.model, 'sonnet');
    assert.deepEqual(a.tools, ['Read', 'Agent(flow:helper, rules:x)', 'Grep']);
    assert.deepEqual(a.disallowedTools, ['Write', 'Bash']);
    assert.deepEqual(a.skills, ['rules:layers', 'flow:checklist']);
    assert.equal(a.invoke, 'claude --agent flow:reviewer');
  });

  it('marks a skill that only the user starts, with its argument hint', () => {
    const a = artifact(build(), 'flow:checklist');
    assert.equal(a.manualOnly, true);
    assert.equal(a.argumentHint, '<plan> [tests=off]');
  });

  it('reads hooks and commands', () => {
    const r = build();
    const hook = artifact(r, 'flow:hooks');
    assert.equal(hook.description, 'Guards the reviewer.');
    assert.deepEqual(hook.events, [{ event: 'PreToolUse', matcher: 'Write|Bash', commands: ['node ${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs'] }]);
    assert.match(hook.text, /guard\.mjs/);
    assert.equal(artifact(r, 'flow:ship').description, 'Ships the change.');
    assert.deepEqual(plugin(r, 'flow').components, {
      skills: ['flow:checklist'], agents: ['flow:reviewer'], hooks: ['flow:hooks'], commands: ['flow:ship'],
    });
    assert.deepEqual(r.stats, { plugins: 3, released: 0, skills: 2, agents: 1, hooks: 1, commands: 1, dependencies: 1 });
  });

  it('stops when two components of a plugin share an id', () => {
    assert.throws(() => build({ 'plugins/flow/commands/reviewer.md': '---\ndescription: Same name.\n---\n' }), /flow:reviewer is also the id/);
  });

  it('writes bodies without frontmatter and indexes their text', () => {
    const r = build();
    assert.equal(r.bodies.get('bodies/rules/skills/layers.md'), '# Layers\n\nRings point inward.\n');
    assert.equal(artifact(r, 'rules:layers').text, 'Layers Rings point inward.');
    assert.equal(r.bodies.get('bodies/rules/README.md'), BASE['plugins/rules/README.md']);
  });
});

// ---------------------------------------------------------------- releases

describe('releases', () => {
  it('reads changelog sections: summary without sub-headings, body with its Markdown', () => {
    const [latest, first] = parseChangelog(BASE['plugins/rules/CHANGELOG.md']);
    assert.equal(latest.version, '1.2.0');
    assert.equal(latest.headingDate, '2026-11-02');
    assert.equal(latest.summary, 'Folded rules over two lines.');
    assert.match(latest.body, /^### Changed/);
    assert.deepEqual([first.version, first.label, first.summary], ['1.0.0', '2026-10-01', 'First release.']);
  });

  it('puts entries without a date first, then the newest', () => {
    const order = build().releases.map((r) => `${r.plugin}@${r.version}`);
    assert.deepEqual(order, ['flow@1.0.0', 'rules@1.2.0', 'rules@1.0.0']);
  });

  it('shows a plugin as released only when the tag of its version exists', () => {
    const before = build();
    assert.equal(plugin(before, 'rules').release, null);
    withMarket({}, (root) => {
      git(root, 'init', '-q');
      git(root, 'add', '.');
      git(root, 'commit', '-qm', 'release');
      git(root, 'tag', 'rules--v1.2.0');
      const r = buildIndex(root);
      assert.deepEqual(plugin(r, 'rules').release, { tag: 'rules--v1.2.0', date: '2026-11-05' });
      assert.equal(plugin(r, 'flow').release, null);
      assert.deepEqual(r.releases.find((x) => x.plugin === 'rules' && x.version === '1.2.0'), {
        plugin: 'rules', version: '1.2.0', label: '2026-11-02', date: '2026-11-05', tag: 'rules--v1.2.0',
        summary: 'Folded rules over two lines.', body: latestBody(),
      });
      assert.equal(r.stats.released, 1);
    });
  });
});

const latestBody = () => parseChangelog(BASE['plugins/rules/CHANGELOG.md'])[0].body;

// ---------------------------------------------------------------- output

describe('output', () => {
  it('gives the same bytes twice, removes stale bodies and keeps other files', () => withMarket({}, (root) => {
    const a = path.join(root, 'out-a');
    const b = path.join(root, 'out-b');
    fs.mkdirSync(path.join(b, 'bodies', 'gone'), { recursive: true });
    fs.writeFileSync(path.join(b, 'bodies', 'gone', 'README.md'), 'stale\n');
    fs.writeFileSync(path.join(b, 'favicon.svg'), '<svg/>\n');
    writeIndex(buildIndex(root), a);
    writeIndex(buildIndex(root), b);
    const { 'favicon.svg': kept, ...rest } = snapshot(b);
    assert.equal(kept, '<svg/>\n');
    assert.deepEqual(rest, snapshot(a));
    assert.ok(!JSON.stringify(snapshot(a)).includes(root.split(path.sep).join('/')));
  }));

  it('strips Markdown for search', () => {
    assert.equal(toText('# Title\n\n- **Bold** and `code`, [link](https://example.com) ![alt](x.png)\n\n| a | b |\n|---|---|\n<br/>'), 'Title Bold and code, link alt a b');
  });
});

// ---------------------------------------------------------------- this repository

describe('this repository', () => {
  const r = buildIndex(REPO);
  const manifests = r.index.plugins.map((p) => [p, JSON.parse(fs.readFileSync(path.join(REPO, p.source, '.claude-plugin', 'plugin.json'), 'utf8'))]);

  it('shows the version and the dependencies of every manifest', () => {
    assert.ok(manifests.length > 0);
    for (const [p, m] of manifests) {
      assert.equal(p.version, m.version, p.name);
      assert.deepEqual(p.dependencies.map((d) => [d.name, d.range]), (m.dependencies ?? []).map((d) => [d.name, d.version]), p.name);
      assert.ok(p.dependencies.every((d) => d.satisfied === true), p.name);
    }
  });

  it('indexes every agent and skill, with a description and searchable text', () => {
    const files = fs.readdirSync(path.join(REPO, 'plugins')).flatMap((name) => [
      ...(fs.existsSync(path.join(REPO, 'plugins', name, 'agents')) ? fs.readdirSync(path.join(REPO, 'plugins', name, 'agents')).map((f) => `${name}:${f.replace(/\.md$/, '')}`) : []),
      ...(fs.existsSync(path.join(REPO, 'plugins', name, 'skills')) ? fs.readdirSync(path.join(REPO, 'plugins', name, 'skills')).map((f) => `${name}:${f}`) : []),
    ]).sort();
    const indexed = r.index.artifacts.filter((a) => a.kind === 'agent' || a.kind === 'skill').map((a) => a.id).sort();
    assert.deepEqual(indexed, files);
    for (const a of r.index.artifacts) {
      assert.ok(a.description.length > 20 && !/^[>|]/.test(a.description), a.id);
      assert.ok(a.text.length > 0, a.id);
    }
  });

  it('builds without warnings', () => assert.deepEqual(r.warnings, []));
});
