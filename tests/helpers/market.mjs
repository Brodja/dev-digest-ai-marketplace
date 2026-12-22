// A small valid marketplace (rules ← flow) in a clone with a local bare origin, for the tests of the release scripts.
// No network and no Claude Code: `fakeClaude` stands in for the two commands the scripts start.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, writeFiles } from './project.mjs';

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const plugin = (name, version, extra = {}) => ({
  name, version, description: `The ${name} plugin`, author: { name: 'Owner' }, license: 'MIT', repository: 'https://example.com/market', ...extra,
});
const changelog = (...versions) => `# Changelog\n${versions.map((v) => `\n## ${v}\n\n- A change.\n`).join('')}`;
const docs = (name) => ({
  [`plugins/${name}/README.md`]: `# ${name}\n\nclaude plugin install ${name}@sample-market\n`,
  [`plugins/${name}/CHANGELOG.md`]: changelog('1.0.0 — 2026-12-22'),
  [`plugins/${name}/COMPATIBILITY.md`]: '# Compatibility\n',
});

const FILES = {
  '.gitattributes': '* text=auto eol=lf\n',
  '.claude-plugin/marketplace.json': {
    name: 'sample-market', description: 'Sample plugins.', owner: { name: 'Owner' },
    // flow comes first here: the release order has to come from the dependencies
    plugins: [{ name: 'flow', source: './plugins/flow' }, { name: 'rules', source: './plugins/rules' }],
  },
  ...docs('rules'),
  'plugins/rules/.claude-plugin/plugin.json': plugin('rules', '1.0.0', { metadata: { ownSkills: ['layers'] } }),
  'plugins/rules/skills/layers/SKILL.md': '---\nname: layers\ndescription: Layer rules.\n---\n\nRules.\n',
  ...docs('flow'),
  'plugins/flow/.claude-plugin/plugin.json': plugin('flow', '1.0.0', { dependencies: [{ name: 'rules', version: '^1.0.0' }] }),
  'plugins/flow/agents/reviewer.md': '---\nname: reviewer\ndescription: Reviews a change.\ntools: Read\nskills:\n  - rules:layers\n---\n\nReview.\n',
};

const CONFIG = `[core]
\trepositoryformatversion = 0
\tbare = false
\tautocrlf = false
[user]
\tname = Tester
\temail = tester@example.com
[commit]
\tgpgsign = false
[tag]
\tgpgsign = false
[remote "origin"]
\turl = ../origin.git
\tfetch = +refs/heads/*:refs/remotes/origin/*
`;

/** Folder with `origin.git` and `clone`, built once; every test gets a copy, which is much faster than running git again. */
let template = null;
function build() {
  const dir = tempDir('release-');
  git(dir, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git(dir, 'init', '-q', '-b', 'main', 'clone');
  fs.writeFileSync(path.join(dir, 'clone', '.git', 'config'), CONFIG);
  writeFiles(path.join(dir, 'clone'), FILES);
  git(path.join(dir, 'clone'), 'add', '-A');
  git(path.join(dir, 'clone'), 'commit', '-q', '-m', 'start');
  git(path.join(dir, 'clone'), 'push', '-q', 'origin', 'main');
  return dir;
}

/** A clone on main, equal to origin. `changes` to FILES are published on top. */
export function market(changes = null) {
  template ??= build();
  const dir = tempDir('release-');
  fs.cpSync(template, dir, { recursive: true });
  const origin = path.join(dir, 'origin.git');
  const root = path.join(dir, 'clone');
  const m = {
    root,
    origin,
    /** Write files, commit them and push main. */
    publish(files, message = 'change') {
      writeFiles(root, files);
      git(root, 'add', '-A');
      git(root, 'commit', '-q', '-m', message);
      git(root, 'push', '-q', 'origin', 'main');
      return git(root, 'rev-parse', 'HEAD');
    },
    /** A release tag at HEAD, here and on origin. */
    tag(name) {
      git(root, 'tag', '-a', name, '-m', name);
      git(root, 'push', '-q', 'origin', `refs/tags/${name}`);
    },
    /** A new version of a plugin on main, with a changelog entry and a changed file. */
    bump(name, version) {
      const manifest = JSON.parse(fs.readFileSync(path.join(root, 'plugins', name, '.claude-plugin', 'plugin.json'), 'utf8'));
      return m.publish({
        [`plugins/${name}/.claude-plugin/plugin.json`]: { ...manifest, version },
        [`plugins/${name}/CHANGELOG.md`]: changelog(`${version} — 2026-12-23`, '1.0.0 — 2026-12-22'),
        [`plugins/${name}/COMPATIBILITY.md`]: `# Compatibility\n\nOf ${version}.\n`,
      });
    },
    /** Everything origin has: ref → object. Equal before and after means that nothing was published. */
    refs: () => git(origin, 'for-each-ref', '--format=%(refname) %(objectname)'),
  };
  if (changes) m.publish(changes);
  return m;
}

/** Stand-in for `claude plugin validate` and `claude plugin tag`; every call is added to `calls`. */
export function fakeClaude({ calls = [], refuse = null, pushFails = false } = {}) {
  return (root, args) => {
    calls.push(args.join(' '));
    if (refuse && args.join(' ').includes(refuse)) return { ok: false, output: 'details\n✘ Validation failed' };
    if (args[1] === 'tag') {
      const { name, version } = JSON.parse(fs.readFileSync(path.join(root, args[2], '.claude-plugin', 'plugin.json'), 'utf8'));
      const tag = `${name}--v${version}`;
      if (args.includes('--dry-run')) return { ok: true, output: `Dry run — would create tag ${tag}` };
      git(root, 'tag', '-a', tag, '-m', `${name} ${version}`);
      if (pushFails) return { ok: false, output: `Created tag ${tag}\nPush failed` };
      git(root, 'push', '-q', 'origin', `refs/tags/${tag}`);
      return { ok: true, output: `Created tag ${tag}\nPushed to origin` };
    }
    return { ok: true, output: '' };
  };
}
