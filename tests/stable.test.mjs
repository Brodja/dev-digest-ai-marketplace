// scripts/stable.mjs: the branch `stable` is a release with another catalog name, and every move is a new commit.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { moveStable } from '../scripts/stable.mjs';
import { validate } from '../scripts/validate-marketplace.mjs';
import { git, market } from './helpers/market.mjs';
import { tempDir, writeFiles } from './helpers/project.mjs';

const CATALOG = '.claude-plugin/marketplace.json';

function run(m, tag, push = false) {
  const lines = [];
  const code = moveStable({ root: m.root, tag, push, log: (line) => lines.push(line) });
  return { code, text: lines.join('\n') };
}

function refused(m, tag, message, code = 1) {
  const before = m.refs();
  for (const push of [false, true]) {
    const r = run(m, tag, push);
    assert.equal(r.code, code, r.text);
    assert.match(r.text, message);
  }
  assert.equal(m.refs(), before);
}

/** Both plugins released at 1.0.0 from one commit. */
function released() {
  const m = market();
  m.tag('rules--v1.0.0');
  m.tag('flow--v1.0.0');
  return m;
}
const tip = (m) => git(m.origin, 'rev-parse', 'refs/heads/stable');

describe('the stable channel', () => {
  it('without --push shows the difference and publishes nothing', () => {
    const m = released();
    const before = m.refs();
    const r = run(m, 'flow--v1.0.0');
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /-\s+"name": "sample-market",/);
    assert.match(r.text, /\+\s+"name": "sample-market-stable",/);
    assert.match(r.text, /does not exist on origin yet: it will be created/);
    assert.match(r.text, /Nothing was changed\. To move the channel: node scripts\/stable\.mjs flow--v1\.0\.0 --push/);
    assert.equal(m.refs(), before);
  });

  it('is the released commit where only the name and the description of the catalog differ', () => {
    const m = released();
    assert.equal(run(m, 'flow--v1.0.0', true).code, 0);
    assert.equal(git(m.origin, 'diff', '--name-only', 'flow--v1.0.0^{commit}', 'stable'), CATALOG);
    const [before, after] = ['flow--v1.0.0', 'stable'].map((ref) => JSON.parse(git(m.origin, 'show', `${ref}:${CATALOG}`)));
    assert.equal(after.name, 'sample-market-stable');
    assert.match(after.description, /^Stable channel of sample-market: .* Sample plugins\.$/);
    assert.deepEqual({ ...after, name: before.name, description: before.description }, before);
  });

  it('passes the validator', () => {
    const m = released();
    run(m, 'flow--v1.0.0', true);
    const copy = path.join(tempDir('stable-'), 'copy');
    git(m.root, 'clone', '-q', '-b', 'stable', m.origin, copy);
    assert.equal(git(copy, 'tag'), 'flow--v1.0.0\nrules--v1.0.0'); // so check 15 compares the folders with their tags
    assert.deepEqual(validate(copy), []);
  });

  it('does not touch the branch, the index or the files of the user', () => {
    const m = released();
    git(m.root, 'switch', '-q', '-c', 'topic');
    writeFiles(m.root, { 'staged.txt': 'a\n', 'plugins/rules/README.md': 'changed\n' });
    git(m.root, 'add', 'staged.txt');
    const state = () => [git(m.root, 'status', '--porcelain'), git(m.root, 'rev-parse', 'HEAD'), git(m.root, 'for-each-ref', 'refs/heads', 'refs/tags'), git(m.root, 'diff')];
    const before = state();
    assert.equal(run(m, 'flow--v1.0.0', true).code, 0);
    assert.deepEqual(state(), before);
  });

  it('goes back to an older release with a new commit on top', () => {
    const m = released();
    run(m, 'flow--v1.0.0', true);
    const first = tip(m);
    m.bump('flow', '1.1.0');
    m.tag('flow--v1.1.0');
    assert.match(run(m, 'flow--v1.1.0').text, /flow {2}1\.0\.0 → 1\.1\.0/);
    assert.equal(run(m, 'flow--v1.1.0', true).code, 0);
    const second = tip(m);

    const r = run(m, 'flow--v1.0.0', true);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /flow {2}1\.1\.0 → 1\.0\.0/);
    assert.deepEqual([git(m.origin, 'rev-parse', 'stable~1'), git(m.origin, 'rev-parse', 'stable~2')], [second, first]);
    assert.equal(git(m.origin, 'rev-parse', 'stable^{tree}'), git(m.origin, 'rev-parse', `${first}^{tree}`));
  });

  it('makes no second commit when it is already there', () => {
    const m = released();
    run(m, 'flow--v1.0.0', true);
    const before = m.refs();
    const r = run(m, 'rules--v1.0.0', true); // the same commit has both tags
    assert.equal(r.code, 0);
    assert.match(r.text, /stable is already there/);
    assert.equal(m.refs(), before);
  });

  it('works in a clone that has fetched neither the tags nor stable', () => {
    const m = released();
    run(m, 'flow--v1.0.0', true);
    const old = git(m.root, 'rev-parse', 'HEAD');
    m.bump('flow', '1.1.0');
    m.tag('flow--v1.1.0');
    const root = path.join(tempDir('stable-'), 'other');
    git(m.root, 'init', '-q', '-b', 'main', root);
    git(root, 'remote', 'add', 'origin', m.origin);
    git(root, 'fetch', '-q', '--no-tags', 'origin', old);
    for (const [k, v] of [['user.name', 'Tester'], ['user.email', 'tester@example.com']]) git(root, 'config', k, v);
    const r = run({ ...m, root }, 'flow--v1.1.0', true);
    assert.equal(r.code, 0, r.text);
    assert.equal(git(root, 'tag'), '');
    assert.equal(JSON.parse(git(m.origin, 'show', 'stable:plugins/flow/.claude-plugin/plugin.json')).version, '1.1.0');
  });
});

describe('a move of stable is refused', () => {
  it('for a tag that is not on origin, also when it exists here', () => {
    const m = released();
    refused(m, 'flow--v9.9.9', /The tag flow--v9\.9\.9 is not on origin\. Release tags there: flow--v1\.0\.0, rules--v1\.0\.0/);
    git(m.root, 'tag', 'flow--v1.5.0');
    refused(m, 'flow--v1.5.0', /The tag flow--v1\.5\.0 is not on origin/);
  });
  it('for something that is not a release tag', () => {
    const m = released();
    refused(m, 'main', /"main" is not a release tag/, 2);
    refused(m, 'flow-v1.0.0', /is not a release tag/, 2);
  });
  it('when a plugin folder differs from the tag of its version', () => {
    const m = released();
    m.publish({ 'plugins/rules/README.md': '# rules, changed without a new version\n' });
    m.bump('flow', '1.1.0');
    m.tag('flow--v1.1.0');
    refused(m, 'flow--v1.1.0', /✗ plugins\/rules differs from its tag rules--v1\.0\.0\nNothing was changed\./);
  });
  it('when another plugin of that commit is not released', () => {
    const m = market();
    m.tag('flow--v1.0.0');
    refused(m, 'flow--v1.0.0', /✗ rules 1\.0\.0 has no tag rules--v1\.0\.0 on origin/);
  });
  it('when the tag points to a commit with another version', () => {
    const m = released();
    m.tag('flow--v1.4.0');
    refused(m, 'flow--v1.4.0', /✗ the commit of flow--v1\.4\.0 does not hold flow 1\.4\.0/);
  });
});
