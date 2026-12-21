#!/usr/bin/env node
// run-plan step 0: can this plan run, and how? It changes nothing in the project except its own `.run-plan/` folder.
//
//   node "${CLAUDE_SKILL_DIR}/scripts/preflight.mjs" <plan.md> [--mode single] [--accept-dirty] [--tests write|off]
//
// Checks: a git repository with a commit; plan Status approved; the spec from its header exists, is approved, has no open
// [NEEDS CLARIFICATION] and the same Spec ID; every task has Owns; multi-agent groups have disjoint Owns and no
// cross-group dependency (else the run is sequential, with the reason); the working tree is clean apart from the plan
// and the spec; the packages the plan touches have tests. On OK it writes .run-plan/<NNN>/state.json and copies the
// reference files of the skills into .run-plan/<NNN>/refs/. The format of the state is described in ../README.md.
// Exit 0 = OK · 1 = BLOCKED · 2 = needs the user's decision, or a usage error.
import path from 'node:path';
import { preflightReport, formatPreflight } from './plan.mjs';
import { ROOT, git, loadPlan, runDir, writeJson, dirtyPaths, die, main } from './io.mjs';
import { copyRefs } from './refs.mjs';

const USAGE = 'usage: preflight.mjs <plan.md> [--mode single] [--accept-dirty] [--tests write|off]';

function parseArgs(argv) {
  const o = { plan: null, mode: null, tests: null, acceptDirty: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].startsWith('--') ? argv[i].split(/=(.*)/s) : [null];
    if (flag === null) { if (o.plan) die('preflight', USAGE); o.plan = argv[i]; } else if (flag === '--accept-dirty') o.acceptDirty = true;
    else if (flag === '--mode' || flag === '--tests') o[flag.slice(2)] = inline ?? argv[++i] ?? '';
    else die('preflight', `unknown option '${flag}'. ${USAGE}`);
  }
  if (!o.plan) die('preflight', USAGE);
  if (o.mode !== null && o.mode !== 'single') die('preflight', `--mode takes only 'single', got '${o.mode}'`);
  if (o.tests !== null && !/^(write|off)$/.test(o.tests)) die('preflight', `--tests takes 'write' or 'off', got '${o.tests}'`);
  return o;
}

function blocked(reason) {
  console.log(`run-plan preflight\nresult  BLOCKED — ${reason}`);
  process.exit(1);
}

main('preflight', () => {
  const args = parseArgs(process.argv.slice(2));
  try { ROOT(); } catch (err) { blocked(err.message); }
  try { git(['rev-parse', '--verify', '--quiet', 'HEAD']); } catch { blocked('the repository has no commits — make the first one, the run compares with it'); }
  const loaded = loadPlan(args.plan);
  if (!loaded) blocked(`no plan file at ${args.plan}`);
  const { plan, planPath, spec, specPath } = loaded;
  const allDirty = dirtyPaths();
  const dirty = allDirty.filter((p) => p !== planPath && p !== specPath);

  const report = preflightReport({ plan, spec, specPath, dirty, modeFlag: args.mode, acceptDirty: args.acceptDirty, tests: args.tests });
  let stateNote = '';
  let refsNote = '';
  if (report.result === 'OK') {
    const id = plan.nnn ?? die('preflight', 'cannot tell the plan number from its file name (NNN-<slug>.md)');
    const dir = runDir(id);
    const refs = copyRefs(plan, dir, ROOT());
    const names = Object.keys(refs.skills);
    refsNote = refs.skipped
      ? `skipped: ${refs.skipped}; agents work from the SKILL.md files`
      : `${names.length} skill${names.length === 1 ? '' : 's'} copied to .run-plan/${id}/refs/${refs.missing.length ? ` · not installed: ${refs.missing.join(', ')}` : ''}`;
    const startSha = git(['rev-parse', 'HEAD']).trim();
    writeJson(path.join(dir, 'state.json'), {
      format: 1,
      plan: planPath,
      nnn: id,
      spec: specPath,
      specId: plan.specId,
      startSha,
      createdAt: new Date().toISOString(),
      parallel: report.parallel,
      sequentialReason: report.reason || null,
      run: report.run,
      packages: report.packages,
      tests: report.tests,
      it: report.it,
      manualChecks: report.manual,
      stackChecks: report.stack,
      testSides: report.testSides,
      testWaves: report.testWaves,
      refs,
      dirtyAtStart: allDirty,
    });
    stateNote = `state .run-plan/${id}/state.json (start ${startSha.slice(0, 7)})`;
  }
  for (const line of formatPreflight(report, { plan, spec, planPath, specPath, stateNote, refsNote })) console.log(line);
  process.exitCode = { OK: 0, BLOCKED: 1, DECISION: 2 }[report.result];
});
