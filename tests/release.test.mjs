// scripts/release.mjs: the conditions of a release, and that the tag is left to `claude plugin tag`.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseTag, release, showState } from '../scripts/release.mjs';
import { fakeClaude, git, market } from './helpers/market.mjs';
import { writeFiles } from './helpers/project.mjs';

/** Run the script on `m`: { code, text, calls }. */
function run(m, name, options = {}) {
  const calls = [];
  const lines = [];
  const claude = fakeClaude({ calls, ...options.claude });
  const log = (line) => lines.push(line);
  const code = name ? release({ root: m.root, name, push: options.push ?? false, claude, log }) : showState({ root: m.root, claude, log });
  return { code, text: lines.join('\n'), calls };
}

/** The release is refused with `message`, also with --push, and nothing reaches origin or `claude plugin tag`. */
function refused(m, name, message, claude) {
  const before = m.refs();
  for (const push of [false, true]) {
    const r = run(m, name, { push, claude });
    assert.equal(r.code, 1, r.text);
    assert.match(r.text, message);
    assert.match(r.text, /Not ready: 1 condition\(s\) not met\. Nothing was changed\./);
    assert.ok(!r.calls.some((c) => c.startsWith('plugin tag')), r.calls.join(', '));
  }
  assert.equal(m.refs(), before);
}

describe('a release', () => {
  it('without --push only checks: a dry run, no tag anywhere', () => {
    const m = market();
    const before = m.refs();
    const r = run(m, 'rules');
    assert.equal(r.code, 0, r.text);
    assert.deepEqual(r.calls, ['plugin validate . --strict', 'plugin validate plugins/rules --strict', 'plugin tag plugins/rules --dry-run']);
    assert.match(r.text, /Ready\. Nothing was changed\. To release: node scripts\/release\.mjs rules --push/);
    assert.equal(m.refs(), before);
    assert.equal(git(m.root, 'tag'), '');
  });

  it('prints the commit and leaves the state of CI to a person', () => {
    const m = market();
    const r = run(m, 'rules');
    assert.ok(r.text.includes(git(m.root, 'rev-parse', 'HEAD')));
    assert.match(r.text, /CI is not checked here\. It must be green for this commit/);
  });

  it('with --push lets claude create the tag, dependencies first', () => {
    const m = market();
    const head = git(m.root, 'rev-parse', 'HEAD');
    for (const name of ['rules', 'flow']) {
      const r = run(m, name, { push: true });
      assert.equal(r.code, 0, r.text);
      assert.equal(r.calls.at(-1), `plugin tag plugins/${name} --push`);
      assert.equal(git(m.origin, 'rev-parse', `refs/tags/${name}--v1.0.0^{commit}`), head);
    }
    assert.match(run(m, 'flow').text, /✓ rules \^1\.0\.0 → rules--v1\.0\.0/);
  });

  it('names the highest tag in the range: the one users will get', () => {
    const m = market();
    for (const t of ['rules--v1.9.0', 'rules--v1.10.0', 'rules--v1.11.0-beta.1', 'rules--v2.0.0', 'rules-v1.12.0']) m.tag(t);
    assert.match(run(m, 'flow').text, /✓ rules \^1\.0\.0 → rules--v1\.10\.0\n/);
  });

  it('says so when the push failed, and how to go on', () => {
    const m = market();
    const r = run(m, 'rules', { push: true, claude: { pushFails: true } });
    assert.equal(r.code, 1);
    assert.match(r.text, /Not released: rules--v1\.0\.0 is not on origin/);
    refused(m, 'rules', /✗ rules--v1\.0\.0 exists only in this clone.*git tag -d rules--v1\.0\.0/);
  });
});

describe('a release is refused', () => {
  it('with a changed or a new file in the working tree', () => {
    const m = market();
    writeFiles(m.root, { 'notes.txt': 'x\n' });
    refused(m, 'rules', /✗ the working tree has 1 change\(s\), for example \?\? notes\.txt/);
  });
  it('on another branch and without a branch', () => {
    const m = market();
    git(m.root, 'switch', '-q', '-c', 'topic');
    refused(m, 'rules', /✗ branch topic, not main/);
    git(m.root, 'switch', '-q', '--detach');
    refused(m, 'rules', /✗ no branch is checked out/);
  });
  it('when main is ahead of origin or behind it, also if the last fetch is old', () => {
    const m = market();
    const first = git(m.root, 'rev-parse', 'HEAD');
    m.publish({ 'docs/note.md': '# Note\n' });
    git(m.root, 'reset', '-q', '--hard', first);
    git(m.root, 'update-ref', 'refs/remotes/origin/main', first); // what this clone knew before
    refused(m, 'rules', /✗ HEAD is \w+, main on origin is \w+/);
    git(m.root, 'commit', '-q', '--allow-empty', '-m', 'local');
    refused(m, 'rules', /✗ HEAD is \w+, main on origin is \w+/);
  });
  it('while the changelog says unreleased, has no date or no section', () => {
    for (const [heading, message] of [
      ['1.0.0 — unreleased', /✗ CHANGELOG\.md: section 1\.0\.0 is "unreleased"/],
      ['1.0.0', /✗ CHANGELOG\.md: section 1\.0\.0 is ""/],
      ['1.0.0 — 2026-02-30', /✗ CHANGELOG\.md: section 1\.0\.0 is "2026-02-30"/],
    ]) refused(market({ 'plugins/rules/CHANGELOG.md': `# Changelog\n\n## ${heading}\n\n- A change.\n` }), 'rules', message);
  });
  it('when the validator or claude plugin validate finds a problem', () => {
    refused(market({ 'docs/broken.md': '[gone](gone.md)\n' }), 'rules', /✗ validator: 1 problem\(s\), for example docs\/broken\.md: gone\.md points to a missing file/);
    refused(market(), 'rules', /✗ claude plugin validate plugins\/rules --strict: ✘ Validation failed/, { refuse: 'validate plugins/rules' });
    refused(market(), 'rules', /✗ claude plugin validate \. --strict: ✘ Validation failed/, { refuse: 'validate .' });
  });
  it('while a dependency has no tag on origin that fits the range', () => {
    const m = market();
    refused(m, 'flow', /✗ rules has no tag on origin that fits \^1\.0\.0 — release it first: node scripts\/release\.mjs rules --push/);
    git(m.root, 'tag', 'rules--v1.0.0'); // only here
    refused(m, 'flow', /✗ rules has no tag on origin/);
    m.tag('rules--v2.0.0');
    m.tag('rules--v1.0.0-beta.1');
    refused(m, 'flow', /✗ rules has no tag on origin/);
  });
  it('when the version is already released', () => {
    const m = market();
    m.tag('rules--v1.0.0');
    refused(m, 'rules', /✗ rules--v1\.0\.0 is already on origin/);
  });
  it('when this clone does not have the release tags of origin, because the validator needs them', () => {
    const m = market();
    m.tag('rules--v1.0.0');
    git(m.root, 'tag', '-d', 'rules--v1.0.0');
    refused(m, 'flow', /✗ this clone does not have the tag rules--v1\.0\.0 as it is on origin — git fetch origin --tags/);
  });
  it('for a name that is not in the catalog', () => {
    const r = run(market(), 'nope');
    assert.equal(r.code, 2);
    assert.match(r.text, /"nope" is not in the catalog\. Plugins: rules, flow/);
  });
  it('when origin cannot be read', () => {
    const m = market();
    git(m.root, 'remote', 'set-url', 'origin', path.join(m.root, 'nowhere'));
    assert.throws(() => run(m, 'rules'), /origin cannot be read/);
  });
});

describe('the state of all plugins', () => {
  const row = (text, name) => text.split('\n').find((l) => l.includes(` ${name} `));

  it('lists them in release order with what each one waits for', () => {
    const m = market();
    const r = run(m);
    assert.equal(r.code, 0);
    assert.match(row(r.text, 'rules'), /^1 .* 1\.0\.0 .*rules--v1\.0\.0 \(not set\) +ready$/);
    assert.match(row(r.text, 'flow'), /^2 .* not ready: waits for rules$/);
    assert.ok(r.text.indexOf(' rules ') < r.text.indexOf(' flow '));
    assert.ok(!r.calls.some((c) => c.startsWith('plugin tag')));
  });
  it('shows what is released and what blocks all of them', () => {
    const m = market();
    m.tag('rules--v1.0.0');
    git(m.root, 'switch', '-q', '-c', 'topic');
    const r = run(m);
    assert.match(row(r.text, 'rules'), /rules--v1\.0\.0 +released$/);
    assert.match(r.text, /✗ branch topic, not main/);
    assert.match(row(r.text, 'flow'), /not ready: see ✗ above$/);
  });
});

it('reads a release tag, and only with two hyphens', () => {
  assert.deepEqual(parseTag('sdd-engineering--v1.10.0'), { plugin: 'sdd-engineering', version: '1.10.0' });
  for (const t of ['sdd-engineering-v1.0.0', 'v1.0.0', 'x--v1', 'X--v1.0.0', '--v1.0.0']) assert.equal(parseTag(t), null, t);
});
