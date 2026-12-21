#!/usr/bin/env node
// What changed against the base branch, and how to review it. Read-only.
//
//   node "${CLAUDE_PLUGIN_ROOT}/scripts/scope.mjs" [base-ref]
//
// Without an argument the base is the default branch of the remote, then main, then master; /run-plan passes HEAD, the
// uncommitted changes of the run. Prints the base, every changed file (package, status, added lines, tags, skills), the
// checks of the touched packages and the hard CRITICAL flags. Exit 0 = printed · 2 = no git repository or no base.
import { git, resolveBase, collectChanges, fmtRanges, repoRoot } from './lib.mjs';
import { loadProject, packageAt, dependentsOf, providerOf, checkOf, describeCheck, KINDS } from './project.mjs';
import { isCode } from './paths.mjs';

function main() {
  const root = repoRoot();
  const base = resolveBase(process.argv[2], root);
  const project = loadProject(root);
  const { files } = collectChanges(base.sha, { root, packageAt: (p) => packageAt(project, p) });
  const head = git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).trim();
  const headSha = git(['rev-parse', '--short', 'HEAD'], { cwd: root }).trim();
  const dirty = git(['status', '--porcelain'], { cwd: root }).trim() !== '';

  console.log('scope');
  console.log(`base   ${base.ref} @ ${base.sha.slice(0, 7)} (merge-base with HEAD)`);
  console.log(`head   ${head} @ ${headSha}${dirty ? ' + uncommitted/untracked changes' : ''}`);
  if (files.length === 0) {
    console.log('\nno changes against the base');
    return;
  }

  console.log('\npackage  st  added  file  [tags] -> skills');
  const width = Math.max(...files.map((f) => (f.pkg ?? '—').length));
  for (const f of files) {
    const st = f.status === '?' ? '??' : f.status.padEnd(2);
    const from = f.from ? ` (from ${f.from})` : '';
    const tags = f.tags.length ? `  [${f.tags.join(', ')}]` : '';
    console.log(`${(f.pkg ?? '—').padEnd(width)}  ${st}  ${fmtRanges(f.added).padEnd(12)} ${f.path}${from}${tags} -> ${f.skills.join(', ') || 'general'}`);
  }

  const touched = [...new Set(files.filter((f) => f.status !== 'D' && f.pkg !== null && isCode(f.path)).map((f) => f.pkg))];
  const withDependents = [...new Set([...touched, ...dependentsOf(project, touched)])];
  console.log('\nchecks of the touched packages:');
  if (!withDependents.length) console.log('  none: no code of a package changed');
  const shown = new Set();
  for (const dir of withDependents) {
    const pkg = project.packages.find((p) => p.dir === dir);
    for (const kind of KINDS) {
      const by = providerOf(project, pkg, kind);
      const check = checkOf(project, by, kind);
      if (!check || shown.has(`${by.dir}:${kind}`)) continue;
      shown.add(`${by.dir}:${kind}`);
      console.log(`  ${by.dir}  ${kind.padEnd(9)} ${describeCheck(by, check)}`);
    }
  }

  const FLAGS = {
    'migration-edit': 'a migration that is already in git was edited or deleted: write a new one instead',
    'secret-file': 'a file that holds secrets is in the diff',
  };
  const flags = files.flatMap((f) => f.tags.filter((t) => FLAGS[t]).map((t) => `  CRITICAL ${t}: ${f.path} — ${FLAGS[t]}`));
  const notes = files.filter((f) => f.tags.includes('generated')).map((f) => `  WARNING generated: ${f.path} — build output in the diff`);
  console.log('\nhard flags:');
  console.log(flags.length || notes.length ? [...flags, ...notes].join('\n') : '  none');

  const untracked = files.filter((f) => f.status === '?').length;
  const perPkg = [...new Set(files.map((f) => f.pkg ?? '—'))].map((d) => `${d} ${files.filter((f) => (f.pkg ?? '—') === d).length}`);
  console.log(`\nsummary  files ${files.length} · ${perPkg.join(' · ')} · untracked ${untracked}`);
}

try {
  main();
} catch (err) {
  console.error(`scope: ${err.message}`);
  process.exitCode = 2;
}
