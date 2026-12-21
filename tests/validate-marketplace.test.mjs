// One valid and one broken example for every check of scripts/validate-marketplace.mjs.
// Strings the validator forbids (Cyrillic, secrets, absolute paths) are built at run time, so this file stays clean.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHECKS, frontmatter, satisfies, splitTools, validate } from '../scripts/validate-marketplace.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- a small valid marketplace: rules ← flow

const manifest = (name, extra = {}) =>
  JSON.stringify({
    name, version: '1.0.0', description: `The ${name} plugin`, author: { name: 'Owner' }, license: 'MIT',
    repository: 'https://example.com/market', ...extra,
  }, null, 2);

const docs = (name) => ({
  [`plugins/${name}/README.md`]: `# ${name}\n\nclaude plugin install ${name}@sample-market\n`,
  [`plugins/${name}/CHANGELOG.md`]: '# Changelog\n\n## 1.0.0 — unreleased\n',
  [`plugins/${name}/COMPATIBILITY.md`]: '# Compatibility\n',
});

const agent = (fields, body = 'Do the task.') => `---\n${fields.join('\n')}\n---\n\n${body}\n`;
const REVIEWER = ['name: reviewer', 'description: Reviews a change.', 'tools: Read, Glob, Grep', 'skills:', '  - rules:layers # preloaded'];

const BASE = {
  '.claude-plugin/marketplace.json': JSON.stringify({
    name: 'sample-market', description: 'Sample', owner: { name: 'Owner' },
    plugins: [{ name: 'rules', source: './plugins/rules' }, { name: 'flow', source: './plugins/flow' }],
  }, null, 2),
  'plugins/rules/THIRD_PARTY_NOTICES.md': '# Notices\n\n## rules:schema\n\n- Source: https://example.com/schema\n- Licence: MIT\n- Copyright: (c) 2026 Someone\n',
  ...docs('rules'),
  'plugins/rules/.claude-plugin/plugin.json': manifest('rules', { metadata: { ownSkills: ['layers'] } }),
  'plugins/rules/skills/layers/SKILL.md': '---\nname: layers\ndescription: Layer rules.\n---\n\nSee [detail](references/detail.md).\n',
  'plugins/rules/skills/layers/references/detail.md': '# Detail\n',
  'plugins/rules/skills/schema/SKILL.md': '---\nname: schema\ndescription: Schema rules.\n---\n\nRules.\n',
  ...docs('flow'),
  'plugins/flow/.claude-plugin/plugin.json': manifest('flow', { dependencies: [{ name: 'rules', version: '^1.0.0' }] }),
  'plugins/flow/agents/reviewer.md': agent(REVIEWER),
  'plugins/flow/hooks/hooks.json': JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs'] }] }] },
  }, null, 2),
  'plugins/flow/hooks/guard.mjs': "import { allowed } from './allowed.mjs';\n\nprocess.exitCode = allowed ? 0 : 2;\n",
  'plugins/flow/hooks/allowed.mjs': 'export const allowed = true;\n',
};

/** Write BASE with `changes` on top (null deletes a file), validate it, clean up. `prepare` may touch the folder first. */
function check(changes = {}, prepare = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marketplace-'));
  try {
    for (const [rel, text] of Object.entries({ ...BASE, ...changes })) {
      if (text === null) continue;
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    }
    prepare(root);
    return validate(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}

const git = (root, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: root, stdio: 'ignore' });
const release = (root) => {
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'release');
  git(root, 'tag', 'rules--v1.0.0');
};
const edit = (root, rel, text) => fs.writeFileSync(path.join(root, rel), text);

const FLOW = 'plugins/flow/.claude-plugin/plugin.json';
const RULES = 'plugins/rules/.claude-plugin/plugin.json';
const AGENT = 'plugins/flow/agents/reviewer.md';
const LAYERS = 'plugins/rules/skills/layers/SKILL.md';
const NOTICES = 'plugins/rules/THIRD_PARTY_NOTICES.md';
const cyrillic = String.fromCharCode(0x043f, 0x043b, 0x0430, 0x043d);
const token = ['gh', 'p_', 'a1B2'.repeat(9)].join('');
const absolute = ['C:', 'work', 'file.md'].join('\\');

// ---------------------------------------------------------------- green and red example per check

const EXAMPLES = {
  1: {
    green: ['an entry whose folder and manifest name match', {}],
    red: ['a plugin folder that the catalog does not list', { [`plugins/extra/.claude-plugin/plugin.json`]: manifest('extra') }],
    at: ['.claude-plugin/marketplace.json', 7, /plugins\/extra is not in the catalog/],
  },
  2: {
    green: ['a range that the current version satisfies', { [FLOW]: manifest('flow', { dependencies: [{ name: 'rules', version: '>=1.0.0 <2.0.0' }] }) }],
    red: ['a range that the current version does not satisfy', { [FLOW]: manifest('flow', { dependencies: [{ name: 'rules', version: '^2.0.0' }] }) }],
    at: [FLOW, 12, /"rules" is 1\.0\.0, outside the range \^2\.0\.0/],
  },
  3: {
    green: ['a dependency used by a script', { [AGENT]: agent(REVIEWER.slice(0, 3)), 'plugins/flow/scripts/run.mjs': "export const skill = 'rules:layers';\n" }],
    red: ['a dependency that only the README mentions', { [AGENT]: agent(REVIEWER.slice(0, 3)), 'plugins/flow/README.md': '# flow\n\nclaude plugin install flow@sample-market\n\nUses rules:layers.\n' }],
    at: [FLOW, 12, /"rules" is declared but no agent, skill or script uses it/],
  },
  4: {
    green: ['an agent with other supported fields', { [AGENT]: agent([...REVIEWER, 'model: sonnet', 'color: blue']) }],
    red: ['an agent with a hooks block', { [AGENT]: agent([...REVIEWER, 'hooks:', '  PreToolUse: []']) }],
    at: [AGENT, 7, /ignores "hooks"/],
  },
  5: {
    green: ['tools with an argument', { [AGENT]: agent([...REVIEWER.slice(0, 2), 'tools: Read, Agent(flow:reviewer), Skill', ...REVIEWER.slice(3)]) }],
    red: ['a misspelled tool', { [AGENT]: agent([...REVIEWER.slice(0, 2), 'tools: Read, Globb', ...REVIEWER.slice(3)]) }],
    at: [AGENT, 4, /unknown tool "Globb"/],
  },
  6: {
    green: ['a scoped skill of a dependency', { [AGENT]: agent([...REVIEWER, '  - rules:schema']) }],
    red: ['a skill of another plugin without its scope', { [AGENT]: agent([...REVIEWER.slice(0, 4), '  - rules:layers', '  - schema']) }],
    at: [AGENT, 7, /skill "schema" does not exist/],
  },
  7: {
    green: ['an agent called by its scoped name', { [AGENT]: agent(REVIEWER, 'Start with claude --agent flow:reviewer and read rules:schema.') }],
    red: ['an agent called by its bare name', { [AGENT]: agent(REVIEWER, 'Start with claude --agent reviewer.') }],
    at: [AGENT, 9, /"reviewer" is called by its bare name/],
  },
  8: {
    green: ['a script reached through CLAUDE_SKILL_DIR', { [LAYERS]: `${BASE[LAYERS]}\nRun \`node "\${CLAUDE_SKILL_DIR}/references/detail.md"\`.\n` }],
    red: ['a link that leaves the plugin', { [LAYERS]: `${BASE[LAYERS]}\nSee [flow](../../../flow/README.md).\n` }],
    at: [LAYERS, 8, /leaves the plugin folder/],
  },
  9: {
    green: ['a shell rule limited to a script of the skill', { [LAYERS]: BASE[LAYERS].replace('rules.\n---', 'rules.\nallowed-tools: Read, Bash("${CLAUDE_SKILL_DIR}/references/detail.md" *)\n---') }],
    red: ['a skill that may run any command', { [LAYERS]: BASE[LAYERS].replace('rules.\n---', 'rules.\nallowed-tools: Read, Bash\n---') }],
    at: [LAYERS, 4, /lets the skill use Bash without asking/],
  },
  10: {
    green: ['a new version with its changelog entry', { [FLOW]: manifest('flow', { version: '1.1.0', dependencies: [{ name: 'rules', version: '^1.0.0' }] }), 'plugins/flow/CHANGELOG.md': '# Changelog\n\n## 1.1.0\n\n## 1.0.0\n' }],
    red: ['a new version without a changelog entry', { [FLOW]: manifest('flow', { version: '1.1.0', dependencies: [{ name: 'rules', version: '^1.0.0' }] }) }],
    at: ['plugins/flow/CHANGELOG.md', 1, /no entry for version 1\.1\.0/],
  },
  11: {
    green: ['typographic characters and accents', { 'NOTES.md': 'Café → naïve — ≤ 5 “quotes”\n' }],
    red: ['Cyrillic text outside plugins', { 'NOTES.md': `# Notes\n\n${cyrillic}\n` }],
    at: ['NOTES.md', 3, /Cyrillic text/],
  },
  12: {
    green: ['the product name outside plugins', { 'NOTES.md': 'Components come from DevDigest.\n' }],
    red: ['the product name in a skill', { [LAYERS]: `${BASE[LAYERS]}\nRules of the DevDigest backend.\n` }],
    at: [LAYERS, 8, /product name or path "DevDigest"/],
  },
  13: {
    green: ['a home-relative path and a URL', { 'NOTES.md': 'See ~/.claude/plugins and https://example.com/home/page.\n' }],
    red: ['a token and an absolute path', { 'NOTES.md': `key ${token}\nfile ${absolute}\n` }],
    at: ['NOTES.md', 1, /looks like a secret/],
  },
  14: {
    green: ['an external skill with a complete notice in its own plugin', {}],
    red: ['an external skill whose plugin has no notices file', { [NOTICES]: null }],
    at: ['plugins/rules/skills/schema/SKILL.md', 1, /rules:schema has no licence notice/],
  },
  15: {
    green: ['a released version left as it was', {}, release],
    red: ['a released version that was edited', {}, (root) => { release(root); edit(root, LAYERS, `${BASE[LAYERS]}\nOne more rule.\n`); }],
    at: [RULES, 3, /differ from the released tag rules--v1\.0\.0.*skills\/layers\/SKILL\.md/],
  },
};

describe('one valid and one broken example per check', () => {
  it('covers every check', () => assert.deepEqual(Object.keys(EXAMPLES), Object.keys(CHECKS)));
  for (const [n, { green, red, at }] of Object.entries(EXAMPLES)) {
    it(`check ${n} accepts ${green[0]}`, () => assert.deepEqual(check(green[1], green[2]), []));
    it(`check ${n} rejects ${red[0]}`, () => {
      const problems = check(red[1], red[2]);
      const [file, line, message] = at;
      const hit = problems.find((p) => p.check === Number(n) && p.file === file && message.test(p.message));
      assert.ok(hit, `expected check ${n} in ${file}, got ${JSON.stringify(problems, null, 2)}`);
      assert.equal(hit.line, line);
      assert.ok(hit.fix.length > 0);
      assert.deepEqual(problems.filter((p) => p.check !== Number(n)), [], 'no other check fires');
    });
  }
});

// ---------------------------------------------------------------- further cases worth keeping

describe('more broken examples', () => {
  const hit = (changes, n, message) => assert.ok(check(changes).some((p) => p.check === n && message.test(p.message)));
  it('finds a missing plugin folder', () => hit({ [RULES]: null }, 1, /has no plugins\/rules/));
  it('finds a different manifest name', () => hit({ [RULES]: manifest('other') }, 1, /differs from the catalog entry/));
  it('finds a plugin that has only a manifest and documents', () => {
    const empty = Object.fromEntries(Object.keys(BASE).filter((f) => /^plugins\/flow\/(agents|hooks)\//.test(f)).map((f) => [f, null]));
    const only = (extra = {}, fields = {}) => check({ ...empty, [FLOW]: manifest('flow', fields), ...extra });
    assert.deepEqual(only().map((p) => [p.check, p.file, p.message]), [[1, FLOW, 'plugin "flow" has no component']]);
    assert.equal(only({ 'plugins/flow/scripts/run.mjs': 'export {};\n', 'plugins/flow/agents/notes.txt': 'x\n' }).length, 1, 'a script that nothing starts is not a component');
    assert.deepEqual(only({ 'plugins/flow/agents/reader.md': agent(['name: reader', 'description: Reads.', 'tools: Read']) }), []);
    assert.deepEqual(only({ 'plugins/flow/commands/go.md': 'Go.\n' }), []);
    assert.deepEqual(only({}, { mcpServers: { local: { command: 'node' } } }), []);
  });
  it('finds a dependency cycle', () => hit({ [RULES]: manifest('rules', { dependencies: [{ name: 'flow', version: '^1.0.0' }] }) }, 2, /cycle: rules → flow → rules/));
  it('finds an unknown dependency', () => hit({ [FLOW]: manifest('flow', { dependencies: [{ name: 'nope', version: '^1.0.0' }] }) }, 2, /"nope" is not in the catalog/));
  it('finds a used plugin that is not a dependency', () => hit({ [FLOW]: manifest('flow') }, 6, /not a dependency/));
  it('finds a missing component', () => hit({ [AGENT]: agent(REVIEWER, 'Load rules:nothing.') }, 7, /rules:nothing does not exist/));
  it('finds a missing hook script', () => hit({ 'plugins/flow/hooks/guard.mjs': null }, 8, /missing file/));
  it('finds a path of the source repository', () => hit({ [LAYERS]: `${BASE[LAYERS]}\nRead \`.claude/skills/zod/SKILL.md\`.\n` }, 8, /path of the source repository/));
  it('finds an absolute path in the Git Bash and WSL style', () => {
    for (const parts of [['', 'c', 'Users', 'me', 'notes.md'], ['', 'd', 'work', 'app'], ['', 'mnt', 'c', 'Users', 'me']]) {
      hit({ 'NOTES.md': `Run cat "${parts.join('/')}" first.\n` }, 13, /absolute path/);
    }
  });
  it('accepts web routes and links that start with one letter', () =>
    assert.deepEqual(check({ 'NOTES.md': 'GET /u/42/orders, https://example.com/c/page, src/c/file.ts\n' }), []));
  it('finds a version in the catalog', () => hit({ '.claude-plugin/marketplace.json': BASE['.claude-plugin/marketplace.json'].replace('"name": "flow"', '"name": "flow", "version": "1.0.0"') }, 10, /has a version/));
  it('finds a leftover', () => hit({ 'plugins/flow/evals/results/run.json': '{}' }, 14, /leftover/));
  it('finds a notice for a skill that is not shipped', () => hit({ [NOTICES]: `${BASE[NOTICES]}\n## rules:gone\n` }, 14, /listed but not shipped/));
  it('finds notices in the root, also next to a correct copy', () => {
    const moved = check({ [NOTICES]: null, 'THIRD_PARTY_NOTICES.md': BASE[NOTICES] });
    assert.deepEqual(moved.map((p) => [p.check, p.file]), [[14, 'plugins/rules/skills/schema/SKILL.md'], [14, 'THIRD_PARTY_NOTICES.md']]);
    const copied = check({ 'THIRD_PARTY_NOTICES.md': BASE[NOTICES] });
    assert.deepEqual(copied.map((p) => [p.check, p.file]), [[14, 'THIRD_PARTY_NOTICES.md']]);
    assert.match(copied[0].message, /root of the repository/);
  });
  it('finds a notice that lies in another plugin', () => {
    const problems = check({ [NOTICES]: null, 'plugins/flow/THIRD_PARTY_NOTICES.md': BASE[NOTICES] });
    assert.deepEqual(problems.map((p) => [p.check, p.file]), [[14, 'plugins/flow/THIRD_PARTY_NOTICES.md'], [14, 'plugins/rules/skills/schema/SKILL.md']]);
  });
  it('lets the notices name the source of a skill, but still checks their links', () => {
    const source = BASE[NOTICES].replace('https://example.com/schema', 'https://example.com/dev-digest (`.claude/skills/schema`)');
    assert.deepEqual(check({ [NOTICES]: source }), []);
    hit({ [NOTICES]: `${source}\nSee [licence](../../LICENSE).\n` }, 8, /leaves the plugin folder/);
  });
  it('reports broken JSON instead of crashing', () => hit({ [FLOW]: '{ "name": ' }, 1, /not valid JSON/));
  it('accepts the stable branch, where only the catalog name differs', () =>
    assert.deepEqual(check({ '.claude-plugin/marketplace.json': BASE['.claude-plugin/marketplace.json'].replace('sample-market', 'sample-market-stable') }), []));
});

describe('helpers', () => {
  it('compares versions with ranges', () => {
    const yes = [['1.4.2', '^1.0.0'], ['1.0.9', '~1.0.0'], ['0.2.5', '^0.2.3'], ['2.0.0', '1.x || 2.x'], ['1.2.9', '1.2'], ['3.0.0', '*'], ['1.0.0', '=1.0.0'], ['1.5.0', '>= 1.0.0 < 2.0.0']];
    const no = [['2.0.0', '^1.0.0'], ['1.1.0', '~1.0.0'], ['0.3.0', '^0.2.3'], ['0.0.4', '^0.0.3'], ['1.3.0', '1.2'], ['1.0.1', '=1.0.0'], ['0.9.0', '>=1.0.0'], ['1.2.5', '>1.2']];
    for (const [v, r] of yes) assert.equal(satisfies(v, r), true, `${v} in ${r}`);
    for (const [v, r] of no) assert.equal(satisfies(v, r), false, `${v} not in ${r}`);
    assert.equal(satisfies('1.0.0', 'latest'), null);
  });
  it('splits tools outside parentheses', () => assert.deepEqual(splitTools('Read, Agent(a:b, c:d), Bash'), ['Read', 'Agent(a:b, c:d)', 'Bash']));
  it('reads frontmatter lists, comments and block text', () => {
    const fm = frontmatter('---\nname: "x"\nskills:\n  # why\n  - a:b # note\n  - c\ndescription: >\n  two\n  lines\n---\n').fields;
    assert.equal(fm.get('name').value, 'x');
    assert.deepEqual(fm.get('skills').items, [{ value: 'a:b', line: 5 }, { value: 'c', line: 6 }]);
    assert.equal(fm.get('description').value, 'two lines');
  });
});

it('this repository passes every check', () => assert.deepEqual(validate(REPO), []));
