// append-insight.sh of sdd-engineering: any folder with an INSIGHTS.md, the evidence gate, append-only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { cleanEnv, makeProject, script, tempDir } from './helpers/project.mjs';

/** Bash that knows the paths of git: on Windows the one that comes with Git, never the WSL launcher in System32. */
function findBash() {
  if (process.platform !== 'win32') return spawnSync('bash', ['-c', 'exit 0']).status === 0 ? 'bash' : null;
  const exec = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout?.trim();
  if (!exec) return null;
  for (let dir = path.resolve(exec); path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    const bash = path.join(dir, 'bin', 'bash.exe');
    if (fs.existsSync(bash)) return bash;
  }
  return null;
}
const BASH = findBash();
const SCRIPT = script('skills/engineering-insights/scripts/append-insight.sh').replace(/\\/g, '/');

const HEADER = '# Insights\n\nOne line per entry.\n';
const OLD = '- 2026-01-02 · fix · An old entry · src/price.ts:1';
const project = () => makeProject({
  'INSIGHTS.md': `${HEADER}\n${OLD}\n`,
  'src/price.ts': 'one\ntwo\nthree\n',
  'apps/Web Shop/INSIGHTS.md': HEADER,
  'apps/Web Shop/src/My Cart.ts': 'a\nb\n',
  'apps/api/readme.txt': 'no log here\n',
});

function append(p, args, { cwd = '.', env = {} } = {}) {
  const r = spawnSync(BASH, [SCRIPT, ...args], { cwd: path.join(p.root, ...cwd.split('/')), encoding: 'utf8', env: cleanEnv(env) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const entry = (text, refs, category = 'fix') => new RegExp(`^- \\d{4}-\\d{2}-\\d{2} · ${category} · ${text} · ${refs.replace(/[.*+?()[\]]/g, '\\$&')}$`);

describe('append-insight.sh', { skip: BASH ? false : 'no bash on this machine' }, () => {
  const refused = (p, args, reason, status = 2) => {
    const logs = ['INSIGHTS.md', 'apps/Web Shop/INSIGHTS.md'];
    const before = logs.map((f) => p.read(f));
    const r = append(p, args);
    assert.equal(r.status, status, `${r.stdout}${r.stderr}`);
    assert.match(r.stderr, reason);
    assert.deepEqual(logs.map((f) => p.read(f)), before, 'a refused call writes nothing');
  };

  test('any folder with an INSIGHTS.md, with a space in its name and in the path of the project', () => {
    const p = project();
    const r = append(p, ['apps/Web Shop', 'fix', 'The cart rounds twice', 'apps/Web Shop/src/My Cart.ts:1-2, src/price.ts:3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^appended to apps\/Web Shop\/INSIGHTS\.md: - /);
    const lines = p.read('apps/Web Shop/INSIGHTS.md').split('\n');
    assert.deepEqual(lines.slice(0, 4), [...HEADER.split('\n').slice(0, 3), ''], 'a blank line separates the header from the first entry');
    assert.match(lines[4], entry('The cart rounds twice', 'apps/Web Shop/src/My Cart.ts:1-2, src/price.ts:3'));
    assert.equal(lines.length, 6);
  });
  test('the root is `.`; other spellings of a folder mean the same; a subfolder as working directory changes nothing', () => {
    const p = project();
    assert.equal(append(p, ['.', 'measured', 'Root entry', 'src/price.ts:2']).status, 0);
    for (const [i, folder] of ['./apps/Web Shop/', 'apps\\Web Shop', 'apps/Web Shop//'].entries()) {
      const r = append(p, [folder, 'oddity', `Spelling ${i}`, `src/price.ts:${i + 1}`], { cwd: 'src' });
      assert.equal(r.status, 0, `${folder}: ${r.stderr}`);
      assert.match(r.stdout, /appended to apps\/Web Shop\/INSIGHTS\.md/);
    }
    assert.match(p.read('INSIGHTS.md').trimEnd().split('\n').at(-1), entry('Root entry', 'src/price.ts:2', 'measured'));
    assert.equal(p.read('apps/Web Shop/INSIGHTS.md').match(/Spelling \d/g).length, 3);
  });
  test('existing bytes never change and a second entry gets no blank line before it', () => {
    const p = project();
    const before = p.read('INSIGHTS.md');
    append(p, ['.', 'fix', 'One', 'src/price.ts:2']);
    append(p, ['.', 'fix', 'Two', 'src/price.ts:3']);
    const after = p.read('INSIGHTS.md');
    assert.ok(after.startsWith(before));
    const added = after.slice(before.length).split('\n');
    assert.equal(added.length, 3);
    assert.match(added[0], entry('One', 'src/price.ts:2'));
    assert.match(added[1], entry('Two', 'src/price.ts:3'));
  });
  test('a log without a newline at its end, an empty log and a header that ends with a blank line', () => {
    const p = project();
    const first = (log) => {
      p.write({ 'INSIGHTS.md': log });
      assert.equal(append(p, ['.', 'fix', 'New', 'src/price.ts:2']).status, 0);
      return p.read('INSIGHTS.md').replace(/^- \d{4}-\d{2}-\d{2} · fix · New · src\/price\.ts:2$/m, 'NEW');
    };
    assert.equal(first(OLD), `${OLD}\nNEW\n`);
    assert.equal(first('# Insights'), '# Insights\n\nNEW\n');
    assert.equal(first(''), 'NEW\n');
    assert.equal(first('# Insights\n\n'), '# Insights\n\nNEW\n');
  });
  test('a log with CRLF line ends gets CRLF, also when its last newline is missing', () => {
    const p = project();
    const crlf = (s) => s.replace(/\n/g, '\r\n');
    for (const log of [crlf(`${HEADER}\n${OLD}\n`), crlf(`${HEADER}\n${OLD}`), crlf(HEADER)]) {
      p.write({ 'INSIGHTS.md': log });
      assert.equal(append(p, ['.', 'fix', 'New', 'src/price.ts:2']).status, 0);
      const after = p.read('INSIGHTS.md');
      assert.ok(after.startsWith(log));
      assert.ok(!/(^|[^\r])\n/.test(after), 'no bare LF');
      assert.ok(!after.includes('\r\r'));
      assert.match(after.trimEnd().split('\r\n').at(-1), entry('New', 'src/price.ts:2'));
    }
  });
  test('the same evidence is refused with exit 3, also in a CRLF log; the override appends', () => {
    const p = project();
    refused(p, ['.', 'fix', 'Again', 'src/price.ts:1'], /already cites src\/price\.ts:1/, 3);
    p.write({ 'INSIGHTS.md': `${HEADER}\n${OLD}\n`.replace(/\n/g, '\r\n') });
    refused(p, ['.', 'fix', 'Again', 'src/price.ts:1'], /already cites/, 3);
    assert.equal(append(p, ['.', 'fix', 'Another fact about the line', 'src/price.ts:1'], { env: { INSIGHT_ALLOW_SAME_REF: '1' } }).status, 0);
    assert.equal(p.read('INSIGHTS.md').match(/src\/price\.ts:1/g).length, 2);
  });
  test('evidence that only begins like a logged one is new', () => {
    const p = project();
    p.write({ 'src/price.ts': 'x\n'.repeat(20), 'INSIGHTS.md': `${HEADER}\n${OLD}2\n` });
    assert.equal(append(p, ['.', 'fix', 'Line one, not line twelve', 'src/price.ts:1']).status, 0);
  });
  test('refused: no log in the folder, unknown category, text that would break the line, too few arguments', () => {
    const p = project();
    refused(p, ['apps/api', 'fix', 'x', 'src/price.ts:1'], /no apps\/api\/INSIGHTS\.md/);
    refused(p, ['nowhere', 'fix', 'x', 'src/price.ts:1'], /no nowhere\/INSIGHTS\.md/);
    refused(p, ['.', 'idea', 'x', 'src/price.ts:2'], /unknown category: idea/);
    refused(p, ['.', 'fix', 'a · b', 'src/price.ts:2'], /one line without/);
    refused(p, ['.', 'fix', '  ', 'src/price.ts:2'], /empty/);
    refused(p, ['.', 'fix', 'x'], /usage/);
    refused(p, ['.', 'fix', 'x', ''], /no path:line evidence/);
    // from inside bash, as an agent calls it: Windows cuts an argument with a newline before Git Bash sees it
    const r = spawnSync(BASH, ['-c', `bash "$0" . fix $'two\\nlines' src/price.ts:2`, SCRIPT], { cwd: p.root, encoding: 'utf8', env: cleanEnv() });
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stderr, /one line without/);
  });
  test('refused: evidence without a line, of a missing file, out of range, reversed', () => {
    const p = project();
    refused(p, ['.', 'fix', 'x', 'src/price.ts'], /bad evidence 'src\/price\.ts'/);
    refused(p, ['.', 'fix', 'x', 'src/price.ts:2, '], /bad evidence ''/);
    refused(p, ['.', 'fix', 'x', 'src/price.ts:two'], /bad evidence/);
    refused(p, ['.', 'fix', 'x', 'src/gone.ts:1'], /evidence file not found: src\/gone\.ts/);
    refused(p, ['.', 'fix', 'x', 'src/price.ts:0'], /has 3 lines, got 0/);
    refused(p, ['.', 'fix', 'x', 'src/price.ts:2-9'], /has 3 lines, got 2-9/);
    refused(p, ['.', 'fix', 'x', 'src/price.ts:3-1'], /the range is reversed: src\/price\.ts:3-1/);
    refused(p, ['.', 'fix', 'x', 'src\\price.ts:2'], /forward slashes/);
    assert.equal(append(p, ['.', 'fix', 'Leading zeros are decimal', 'src/price.ts:002']).status, 0);
  });
  test('refused: a folder or evidence outside the repository', () => {
    const p = project();
    const outside = tempDir();
    fs.writeFileSync(path.join(outside, 'INSIGHTS.md'), HEADER);
    fs.writeFileSync(path.join(path.dirname(p.root), 'INSIGHTS.md'), HEADER);
    const absolute = outside.replace(/\\/g, '/');
    refused(p, ['..', 'fix', 'x', 'src/price.ts:2'], /'\.\.' is outside the repository/);
    refused(p, ['src/../..', 'fix', 'x', 'src/price.ts:2'], /outside the repository/);
    refused(p, [absolute, 'fix', 'x', 'src/price.ts:2'], /outside the repository/);
    refused(p, ['.', 'fix', 'x', '../INSIGHTS.md:1'], /evidence is outside the repository/);
    refused(p, ['.', 'fix', 'x', `${absolute}/INSIGHTS.md:1`], /evidence is outside the repository/);
    assert.equal(fs.readFileSync(path.join(outside, 'INSIGHTS.md'), 'utf8'), HEADER);
  });
  test('outside a git repository: exit 2 with the reason', () => {
    const p = makeProject({ 'INSIGHTS.md': HEADER, 'a.txt': 'x\n' }, { git: false });
    const r = append(p, ['.', 'fix', 'x', 'a.txt:1']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not a git repository/);
  });
});
