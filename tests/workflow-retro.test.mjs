// workflow-retro of sdd-engineering on a synthetic session and run folder (tests/helpers/session.mjs): no model calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  activeMs, agentTypeOf, analyzeRunPlan, analyzeTranscript, buildSession, commandLabel, costOf, flagCounts, fmtDur, fmtTok, formatReport, groupLogs,
  isBiteCommand, ledgerRow, LEDGER_HEADER, maxConcurrency, normPath, OUTSIDE, packageOfSlug, parseJsonl, parseNotifications, parseSummaryResult, planTraceIds,
  priceFor, relPath, reportStatus, specIds, suggest, summaryTableCounts, usageOf,
} from '../plugins/sdd-engineering/skills/workflow-retro/scripts/lib.mjs';
import { logName } from '../plugins/sdd-engineering/skills/run-plan/scripts/results.mjs';
import { makeProject, script, tempDir } from './helpers/project.mjs';
import { checkFiles, mainText, NNN, OUTSIDER, OUTSIDE_FILE, PLAN, REPO, REPO_BASH, REPO_FWD, runFiles, SECRET, SID, SPEC, subagents, testReport, writeSession } from './helpers/session.mjs';

const RETRO = 'skills/workflow-retro/scripts/retro.mjs';
const LEDGER = 'docs/retros/ledger.md';
const prices = JSON.parse(fs.readFileSync(script('skills/workflow-retro/scripts/prices.json'), 'utf8'));
const IMPL = 'sdd-engineering:implementer';
const TESTER = 'sdd-engineering:test-writer';
const REVIEWER = 'architecture-review:architecture-reviewer';

describe('helpers', () => {
  test('parseJsonl counts bad lines instead of throwing; a line that is not an object is bad too', () => {
    const r = parseJsonl('{"a":1}\n\n{not json\n{"b":2}\nnull\n7\n');
    assert.equal(r.records.length, 2);
    assert.equal(r.bad, 3);
  });
  test('paths: Git Bash form, case-insensitive repo prefix, outside the repo', () => {
    assert.equal(normPath(`${REPO_BASH}/x y.ts`), `${REPO_FWD}/x y.ts`);
    assert.equal(relPath(`${REPO.toLowerCase()}\\apps\\a.ts`, [REPO_FWD]), 'apps/a.ts');
    assert.equal(relPath(`${REPO_BASH}/apps/a.ts`, [REPO]), 'apps/a.ts');
    assert.equal(relPath(OUTSIDE_FILE, [REPO]), OUTSIDE);
    assert.equal(relPath('../elsewhere.txt', [REPO]), OUTSIDE);
    assert.equal(relPath('./apps/a.ts', []), 'apps/a.ts');
  });
  test('commandLabel: first real segment, 3 tokens, quoted text and outside paths masked', () => {
    const roots = [REPO_FWD];
    const outside = OUTSIDE_FILE.replace(/\\/g, '/');
    assert.equal(commandLabel(`cd "${REPO_FWD}" && pnpm -C apps/api test -- x`, roots), 'pnpm -C apps/api');
    assert.equal(commandLabel('node -e "console.log(1)"', roots), 'node -e "…"');
    assert.equal(commandLabel(`cat ${outside}`, roots), `cat ${OUTSIDE}`);
    assert.equal(commandLabel(`node ${REPO_FWD}/tools/gen.mjs full`, roots), 'node tools/gen.mjs full');
    assert.equal(commandLabel(`S="${outside}"; CI=1 jest --outputFile=${outside}`, roots), `jest --outputFile=${OUTSIDE}`, 'assignments and flag values hide no path');
  });
  test('commandLabel: a script of this plugin lies in the plugin cache, its file name is enough', () => {
    const cache = `${OUTSIDE_FILE.split('\\').slice(0, 3).join('/')}/.claude/plugins/cache/market/sdd-engineering/1.0.0`;
    const label = commandLabel(`cd "${REPO_FWD}" && node "${cache}/skills/run-plan/scripts/checks.mjs" full --plan p.md`, [REPO_FWD]);
    assert.equal(label, 'node checks.mjs full');
    assert.equal(commandLabel(`node ${cache}/scripts/scope.mjs HEAD`, [REPO_FWD]), 'node scope.mjs HEAD');
    assert.equal(commandLabel('node "${CLAUDE_PLUGIN_ROOT}/scripts/scope.mjs" HEAD', []), 'node scope.mjs HEAD');
    assert.equal(commandLabel(`node ${cache.replace('sdd-engineering', 'other-plugin')}/scripts/x.mjs`, []), `node ${OUTSIDE}`);
  });
  test('usageOf splits cache writes by TTL; without a breakdown they count as 5m; unknown shapes count as zero', () => {
    const a = usageOf({ input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 10, cache_creation: { ephemeral_5m_input_tokens: 4, ephemeral_1h_input_tokens: 6 }, output_tokens_details: { thinking_tokens: 1 } });
    assert.deepEqual(a, { input: 1, output: 2, cacheRead: 3, cacheWrite5m: 4, cacheWrite1h: 6, thinking: 1, requests: 1 });
    assert.equal(usageOf({ cache_creation_input_tokens: 7 }).cacheWrite5m, 7);
    assert.equal(usageOf({ input_tokens: '12', output_tokens: null }).input, 0);
  });
  test('prices: suffixes resolve to the base model; unknown models are listed, not guessed; the file is dated and an estimate', () => {
    assert.equal(priceFor('claude-opus-5-5[1m]', prices).input, 4);
    assert.equal(priceFor('claude-sonnet-5-5-20261101', prices).output, 10);
    const c = costOf({ 'claude-opus-5-5': { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite5m: 1e6, cacheWrite1h: 1e6, thinking: 0, requests: 1 }, 'other-x': { input: 5, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, thinking: 0, requests: 1 } }, prices);
    assert.equal(c.usd, 4 + 20 + 0.2 + 5 + 8);
    assert.deepEqual(c.unknown, ['other-x']);
    assert.match(prices._asOf, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(prices._source, /estimate.*list prices/i);
  });
  test('parseNotifications keeps ids and numbers, drops the result body', () => {
    const [n] = parseNotifications(`<task-notification><task-id>a1</task-id><tool-use-id>tu</tool-use-id><status>completed</status><result>${SECRET}</result><usage><subagent_tokens>45</subagent_tokens><tool_uses>7</tool_uses><duration_ms>1350</duration_ms></usage></task-notification>`);
    assert.deepEqual(n, { agentId: 'a1', toolUseId: 'tu', status: 'completed', tokens: 45, toolUses: 7, durationMs: 1350 });
  });
  test('reportStatus: a Status/Result line, else BLOCKED near the top; a mention deep inside is not a status', () => {
    assert.equal(reportStatus('## Report\n**Result:** INCOMPLETE — PASS 3'), 'INCOMPLETE');
    assert.equal(reportStatus('| Status | NOT READY |'), 'NOT READY');
    assert.equal(reportStatus('BLOCKED: the plan is a draft'), 'BLOCKED');
    assert.equal(reportStatus(['Plan written.', 'a', 'b', 'c', 'the guard BLOCKED a call'].join('\n')), null);
  });
  test('flagCounts: the number after a label wins; "CRITICAL 0" is no CRITICAL', () => {
    assert.deepEqual(flagCounts('**Verdict:** NON-BLOCKING — CRITICAL 0 · WARNING 3\n- **A1** WARNING · x\n- **A2** WARNING · y'), { WARNING: 3 });
    assert.deepEqual(flagCounts('**Result:** INCOMPLETE — PASS 25 · PARTIAL 2 · MISSING 0\n| AC-13 | x | PARTIAL | e | g |'), { PARTIAL: 2 });
    assert.deepEqual(flagCounts('**CRITICAL:** 1 · WARNING: 0'), { CRITICAL: 1 });
    assert.deepEqual(flagCounts('A1 CRITICAL x\nA2 WARNING y\nA3 WARNING z'), { CRITICAL: 1, WARNING: 2 }, 'no label: bare mentions');
    assert.deepEqual(flagCounts('PARTIAL 2026-12-03 run'), { PARTIAL: 1 }, 'a date is not a count');
  });
  test('active time skips idle gaps; concurrency counts overlapping intervals', () => {
    assert.equal(activeMs([0, 60_000, 60_000 + 10 * 60_000, 60_000 + 10 * 60_000 + 1000]), 61_000);
    assert.equal(maxConcurrency([[0, 10], [5, 15], [6, 7], [20, 30]]), 3);
  });
  test('spec IDs, summary Result line, formatting', () => {
    assert.deepEqual(specIds('AC-1 AC-2 AC-1 NFR-1 C-3 U-1 U-2'), { AC: 2, NFR: 1, C: 1, U: 2 });
    assert.deepEqual(parseSummaryResult('**Result:** COMPLETE — PASS 7 · PARTIAL 0 · MISSING 0 · open findings 0 · rounds 0/2'), { status: 'COMPLETE', manualPending: false, noTests: false, pass: 7, partial: 0, missing: 0, manual: null, openFindings: 0, rounds: 0, roundsMax: 2 });
    assert.equal(parseSummaryResult('no result'), null);
    assert.equal(fmtDur(3_725_000), '1h02m');
    assert.equal(fmtTok(1_234_567), '1.23M');
  });
  test('agent type: the call wins over a resumed meta, but the full name of a plugin agent wins over its bare name', () => {
    assert.equal(agentTypeOf('implementer', IMPL), IMPL);
    assert.equal(agentTypeOf(IMPL, 'general-purpose'), IMPL);
    assert.equal(agentTypeOf('implementer', 'other-implementer'), 'implementer');
    assert.equal(agentTypeOf(undefined, REVIEWER), REVIEWER);
    assert.equal(agentTypeOf(undefined, undefined), 'unknown');
  });
});

describe('summary.md without counts in the Result line', () => {
  const table = [
    '| Req | Tasks | Tests | Status | Open |',
    '|-----|-------|-------|--------|------|',
    '| AC-1 | T1 done | `a.test.ts` | PASS | — |',
    '| AC-2 | T1 done | `a.test.ts` | PASS | — |',
    '| AC-3 | T2 done | — | PARTIAL | V:AC-3 |',
    '| AC-4 | T2 done | manual (stack) | **MANUAL** | — |',
    '| NFR-1 | T2 done | `b | c.test.ts` | MISSING (no test) | V:NFR-1 |',
  ].join('\n');
  const report = (summary) => formatReport({ s: null, rp: analyzeRunPlan({ state: { nnn: '009' }, summary, spec: '', plan: '' }), sessionId: null, suggestions: [] });

  test('table counts: the Status column only, a note after the word is fine, other tables are not read', () => {
    assert.deepEqual(summaryTableCounts(table), { pass: 2, partial: 1, missing: 1, manual: 1 });
    assert.equal(summaryTableCounts('| Req | Tasks |\n|---|---|\n| AC-1 | PASS |'), null, 'no Status header');
    assert.equal(summaryTableCounts('## s\n**Result:** COMPLETE'), null);
    assert.equal(summaryTableCounts(`${table}\n\n| File | Status |\n|---|---|\n| x | modified |`).pass, 2, 'a later table with another Status column adds no PASS');
  });
  test('"PASS all (…)" with no table: null, not NaN', () => {
    const r = parseSummaryResult('**Result:** COMPLETE — PASS all (49 listed + 2 PARTIAL closed by my own evidence run) · MISSING 0 · open findings 0 · rounds 0/2');
    assert.deepEqual([r.status, r.pass, r.partial, r.missing, r.openFindings], ['COMPLETE', null, null, 0, 0]);
  });
  test('no counts in the line: the table gives them; a number in the line wins', () => {
    const r = parseSummaryResult(`## x\n**Result:** INCOMPLETE — rounds 1/2\n${table}`);
    assert.deepEqual([r.pass, r.partial, r.missing, r.manual], [2, 1, 1, 1]);
    const w = parseSummaryResult(`**Result:** INCOMPLETE — PASS 9 · PARTIAL 0 · MISSING 0 · rounds 1/2\n${table}`);
    assert.deepEqual([w.pass, w.partial], [9, 0]);
  });
  test('COMPLETE (manual pending): status COMPLETE, MANUAL rows counted', () => {
    const r = parseSummaryResult(`**Result:** COMPLETE (manual pending) — PASS 3 · PARTIAL 0 · MISSING 0 · open findings 0 · rounds 0/2\n${table}`);
    assert.deepEqual([r.status, r.manualPending, r.manual], ['COMPLETE', true, 1]);
  });
  test('the report prints "—" for a count it does not have and never NaN', () => {
    const out = report('**Result:** COMPLETE — PASS all (49 listed) · MISSING 0 · open findings 0 · rounds 0/2');
    assert.match(out, /\*\*Result:\*\* COMPLETE — PASS — · PARTIAL — · MISSING 0 · open findings 0 · rounds 0\/2/);
    assert.ok(!out.includes('NaN'));
    assert.match(report(`**Result:** COMPLETE (manual pending) — rounds 0/2\n${table}`), /\*\*Result:\*\* COMPLETE \(manual pending\) — PASS 2 · PARTIAL 1 · MISSING 1 · MANUAL 1 · open findings — · rounds 0\/2/);
  });
  test('a run without test evidence says so', () => {
    const line = '**Result:** INCOMPLETE — no automated tests — PASS 0 · PARTIAL 4 · MISSING 0 · open findings 0 · rounds 0/2';
    const r = parseSummaryResult(line);
    assert.deepEqual([r.status, r.noTests, r.partial], ['INCOMPLETE', true, 4]);
    assert.match(report(line), /\*\*Result:\*\* INCOMPLETE \(no automated tests\) — PASS 0 · PARTIAL 4/);
  });
});

describe('state and check logs of /run-plan', () => {
  const T = ['2026-12-15T10-00-00-000Z', '2026-12-15T11-00-00-000Z', '2026-12-15T12-00-00-000Z'];

  test('groups are the keys of the run object that preflight writes', () => {
    const groups = (run) => analyzeRunPlan({ state: { nnn: '001', run } }).groups;
    assert.equal(groups({ A: ['T1'], B: ['T2', 'T3'] }), 2);
    assert.equal(groups({ single: ['T1', 'T2'] }), 1);
    assert.equal(groups([{ group: 'A' }, { group: 'B' }]), 2);
    assert.equal(groups(undefined), null);
    assert.equal(analyzeRunPlan({ state: null }).groups, null);
  });
  test('any package and any kind of check is counted; the first run is the baseline', () => {
    const baseline = { packages: { 'apps/Web Shop': { test: { keys: ['old'] }, lint: { keys: [] } }, '.': { typecheck: { keys: [] } } } };
    const log = (tag, pkg, kind, failures) => ({ name: logName({ tag, pkg, kind }), failures });
    const rp = analyzeRunPlan({
      state: { nnn: '001' }, baseline, spec: '', plan: '',
      logs: [
        log(T[0], 'apps/Web Shop', 'test', ['old', 'gone']),
        log(T[1], 'apps/Web Shop', 'test', ['old', 'new']),
        log(T[1], 'apps/Web Shop', 'lint', ['lint: exit code']),
        log(T[2], '.', 'typecheck', []),
        log(T[2], 'packages/unknown', 'test', ['no baseline for it']),
        { name: 'notes.txt', failures: ['not a log'] },
      ],
    });
    assert.deepEqual([rp.checkRuns, rp.runsWithNew, rp.newTotal], [3, 1, 2]);
  });
  test('the report of a test run belongs to its log: one check, not two', () => {
    const names = [...['log', 'json'].map((ext) => logName({ tag: T[0], pkg: 'a/b', kind: 'test', ext })), logName({ tag: T[0], pkg: 'a/b', kind: 'typecheck' }), 'x.log'];
    assert.deepEqual(groupLogs(names).map((g) => [g.kind, Boolean(g.log), Boolean(g.json)]), [['test', true, true], ['typecheck', true, false]]);
    assert.equal(packageOfSlug('a+b', ['.', 'a/b']), 'a/b');
    assert.equal(packageOfSlug('_root', ['.', 'a/b']), '.');
    assert.equal(packageOfSlug('c', ['.', 'a/b']), null);
  });
});

describe('cost per AC and bite checks', () => {
  test('planTraceIds: first column of §13 only, up to the next section; null without §13', () => {
    assert.deepEqual(planTraceIds(PLAN), { AC: 2, NFR: 1, C: 1, U: 0 });
    assert.deepEqual(planTraceIds('## 13. Traceability\n| ID | T |\n|---|---|\n| AC-4 | T1 (AC-9) |\n| AC-4 | T2 |'), { AC: 1, NFR: 0, C: 0, U: 0 }, 'a repeated ID and IDs in other columns are not counted');
    assert.equal(planTraceIds('## 12. Decisions\n| AC-1 | x |'), null);
    assert.equal(planTraceIds('## 13. Traceability\nno table yet'), null);
    assert.equal(planTraceIds(null), null);
  });
  test('analyzeRunPlan: the divisor per AC is the plan §13 set; without a plan it falls back to the whole spec', () => {
    const withPlan = analyzeRunPlan({ state: { nnn: NNN }, spec: SPEC, plan: PLAN });
    assert.deepEqual([withPlan.acCount, withPlan.reqCount, withPlan.idsFrom], [2, 4, 'plan §13']);
    assert.deepEqual(withPlan.ids, { AC: 3, NFR: 1, C: 1, U: 2 }, 'the spec counts stay for reference');
    const specOnly = analyzeRunPlan({ state: { nnn: NNN }, spec: SPEC });
    assert.deepEqual([specOnly.acCount, specOnly.reqCount, specOnly.idsFrom], [3, 7, 'spec']);
  });

  // transcript records: main-session shape, no timestamps needed
  const asst = (id, ...blocks) => ({ type: 'assistant', message: { id, model: 'claude-sonnet-5-5', usage: {}, content: blocks } });
  const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
  const done = (id, content, isError = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });
  const vitest = 'pnpm -C apps/api exec vitest run test/a.test.ts';
  const edit = (id, file, from, to) => use(id, 'Edit', { file_path: `${REPO_FWD}/${file}`, old_string: from, new_string: to });
  const run = (...recs) => analyzeTranscript(recs, { roots: [REPO_FWD] });

  test('a failed check between an edit and its exact reversal is a bite check, not a Chk ✗', () => {
    const t = run(
      asst('m1', use('c1', 'Bash', { command: vitest })), done('c1', 'Tests  1 failed | 2 passed', true), // a real red run
      asst('m2', edit('e1', 'test/a.test.ts', 'toBe(1)', 'toBe(2)')), done('e1', 'ok'), //                    flip …
      asst('m3', use('c2', 'Bash', { command: vitest })), done('c2', 'Tests  1 failed | 2 passed', true), //  … red (bite)
      asst('m4', edit('e2', 'test/a.test.ts', 'toBe(2)', 'toBe(1)')), done('e2', 'ok'), //                    … restore
      asst('m5', use('c3', 'Bash', { command: vitest })), done('c3', 'Tests  3 passed'),
      asst('m6', edit('e3', 'test/b.test.ts', 'a', 'b')), done('e3', 'ok'), //                                a fix, not a flip
      asst('m7', use('c4', 'Bash', { command: vitest })), done('c4', 'Tests  2 failed | 1 passed', true),
      asst('m8', edit('e4', 'test/b.test.ts', 'b', 'c')), done('e4', 'ok'),
    );
    assert.equal(t.checkRuns, 4);
    assert.equal(t.biteChecks, 1);
    assert.equal(t.failedChecks, 2, 'the first red run and the red run before a fix');
  });
  test('isBiteCommand: a sed flip with its reversal, or the word flip / bite; a plain run is not one', () => {
    const f = 'test/a.test.ts';
    assert.equal(isBiteCommand(`sed -i 's/toBe(false)/toBe(true)/' ${f}; npx jest ${f}; sed -i 's/toBe(true)/toBe(false)/' ${f}`), true);
    assert.equal(isBiteCommand(`sed -i "89s/\\['b.md', 'c.md'\\]/['c.md', 'b.md']/" ${f}; vitest run ${f}; sed -i "89s/\\['c.md', 'b.md'\\]/['b.md', 'c.md']/" ${f}`), true, 'escaped brackets compare unescaped');
    assert.equal(isBiteCommand(`cat > flip.py <<'E'\nE\npython flip.py; npx vitest run ${f}`), true);
    assert.equal(isBiteCommand(`npx vitest run ${f} # bite check`), true);
    assert.equal(isBiteCommand(`sed -i 's/toBe(false)/toBe(true)/' ${f}; npx vitest run ${f}`), false, 'a one-way sed is an edit, not a flip');
    assert.equal(isBiteCommand('npx vitest run test/mutations.test.ts'), false);
    assert.equal(isBiteCommand('node checks.mjs related --plan docs/plans/001-x.md'), false);
    assert.equal(isBiteCommand(undefined), false);
  });
  test('a failed run of a flip command is a bite check, not a Chk ✗', () => {
    const f = 'test/a.test.ts';
    const flip = `sed -i 's/toBe(1)/toBe(2)/' ${f}; npx vitest run ${f}; sed -i 's/toBe(2)/toBe(1)/' ${f}`;
    const t = run(
      asst('m1', use('c1', 'Bash', { command: flip })), done('c1', 'Tests  1 failed | 2 passed'),
      asst('m2', use('c2', 'Bash', { command: `npx vitest run ${f}` })), done('c2', 'Tests  1 failed | 2 passed', true),
    );
    assert.deepEqual([t.checkRuns, t.biteChecks, t.failedChecks], [2, 1, 1]);
  });
  test('an identity edit, another file or no later edit is no bite check', () => {
    const red = (id) => [asst(`m-${id}`, use(id, 'Bash', { command: vitest })), done(id, '1 failed', true)];
    const same = run(asst('a', edit('e1', 'test/a.test.ts', 'x', 'x')), ...red('c1'), asst('b', edit('e2', 'test/a.test.ts', 'x', 'x')));
    assert.deepEqual([same.biteChecks, same.failedChecks], [0, 1]);
    const other = run(asst('a', edit('e1', 'test/a.test.ts', 'x', 'y')), ...red('c1'), asst('b', edit('e2', 'test/b.test.ts', 'y', 'x')));
    assert.deepEqual([other.biteChecks, other.failedChecks], [0, 1]);
    const open = run(asst('a', edit('e1', 'test/a.test.ts', 'x', 'y')), ...red('c1'));
    assert.deepEqual([open.biteChecks, open.failedChecks], [0, 1]);
  });
  test('checks of any project count: jest, mocha, playwright, eslint, type-check; other commands do not', () => {
    const count = (command) => run(asst('m', use('c', 'Bash', { command }))).checkRuns;
    for (const c of ['npx jest', 'npx mocha', 'npx playwright test', 'npx eslint .', 'npm run type-check', 'npm run typecheck', 'node checks.mjs full']) assert.equal(count(c), 1, c);
    for (const c of ['git status', 'npm run build', 'ls latest']) assert.equal(count(c), 0, c);
  });
  test('records of an unknown shape are skipped, not thrown', () => {
    const odd = [
      { type: 'assistant', message: { id: 'x', model: 'm', usage: 'none', content: 'plain text' } },
      { type: 'assistant', message: { id: 'y', content: [null, 7, { type: 'tool_use', id: 't', name: 'Bash', input: null }, { type: 'tool_use', id: 'u', name: 'Agent', input: { subagent_type: 5 } }] } },
      { type: 'user', message: { content: [null, { type: 'tool_result', tool_use_id: 'nobody', content: { a: 1 }, is_error: true }] }, toolUseResult: 'text' },
      { type: 'user' }, { type: 'assistant' }, { type: 'queue-operation', operation: 'enqueue', content: 3 }, {}, { type: 'brand-new', timestamp: 12 },
    ];
    const s = buildSession(odd, [{ agentId: 'q', records: odd, meta: null }], { prices });
    assert.equal(s.main.toolCalls, 2);
    assert.ok(formatReport({ s, rp: null, sessionId: SID, suggestions: suggest(s, null, prices) }).includes('workflow-retro'));
  });
});

describe('buildSession on the synthetic session', () => {
  const main = parseJsonl(mainText());
  const s = buildSession(main.records, subagents(), { roots: [REPO], prices });
  const by = (label) => s.agents.find((a) => a.label === label);

  test('main usage: one count per message id; synthetic and inlined sidechain records skipped', () => {
    assert.equal(main.bad, 1);
    assert.equal(s.main.usage.requests, 6);
    assert.equal(s.main.usage.input, 19);
    assert.equal(s.main.usage.output, 540);
    assert.equal(s.main.usage.cacheWrite1h, 500);
    assert.equal(s.main.usage.cacheWrite5m, 100);
    assert.equal(s.main.model, 'claude-opus-5-5');
  });
  test('agent tree: full agent names, nested depth, links without meta, an unlinked transcript, a launch without transcript', () => {
    assert.equal(s.session.agents, 7);
    assert.equal(s.session.nested, 1);
    assert.equal(s.session.unlinked, 1);
    assert.equal(s.session.withoutTranscript, 1);
    const nested = by('research-tools:researcher');
    assert.equal(nested.depth, 2);
    assert.equal(nested.parent, `${IMPL}#1`);
    assert.equal(by(REVIEWER).parent, 'main');
    assert.equal(by(REVIEWER).unlinked, false);
    assert.ok(by(`${IMPL}#2`), 'the second implementer was started by its bare name and still counts as the same agent');
    const notes = by('release-notes');
    assert.equal(notes.transcript, false);
    assert.equal(notes.tokens, null, 'a notice has no spend, only the final context');
    assert.equal(notes.finalContext, 7000);
    assert.equal(notes.toolCalls, 4);
    assert.equal(s.totals.noTranscriptContext, 7000);
    assert.equal(s.totals.tokens, s.main.tokens + s.agents.reduce((n, a) => n + (a.tokens ?? 0), 0));
    assert.equal(by('unknown').unlinked, true);
  });
  test('per-agent signals: errors, hook blocks, repeats, failed checks, report size and keywords', () => {
    const impl = by(`${IMPL}#1`);
    assert.equal(impl.errors, 2);
    assert.equal(impl.hookBlocks, 1);
    assert.equal(impl.repeats, 2);
    assert.equal(impl.checkRuns, 2);
    assert.equal(impl.failedChecks, 1);
    assert.equal(impl.final.lines, 35);
    assert.deepEqual(impl.final.mentions, { BLOCKED: 1, PARTIAL: 1 });
    assert.equal(impl.final.status, 'BLOCKED');
    assert.equal(by(REVIEWER).final.status, null);
    assert.equal(impl.background, true);
    assert.equal(by(TESTER).final.lines, 3, 'a background agent reports through SubagentHandback');
    assert.deepEqual(by(REVIEWER).final.mentions, { CRITICAL: 1, WARNING: 2 });
    assert.equal(by(REVIEWER).readOnly, true);
    assert.equal(by(`${IMPL}#2`).fixRound, true);
    assert.equal(by(`${IMPL}#2`).failedChecks, 0);
  });
  test('parallelism, fix rounds, shared reads, repeated brief lines, parallel writes', () => {
    assert.deepEqual(s.waves, [{ parent: 'main', agents: [`${IMPL}#1`, TESTER] }]);
    assert.equal(s.session.maxConcurrency, 2);
    assert.equal(s.fixRounds, 1);
    assert.deepEqual(s.sharedReads[0], { what: 'apps/api/src/orders.ts', agents: ['main', `${IMPL}#1`, TESTER, 'research-tools:researcher', REVIEWER], count: 6 });
    assert.equal(s.outsideReads, 2);
    assert.equal(s.briefs.count, 6);
    assert.equal(s.briefs.dupLines, 3);
    assert.deepEqual(s.briefs.groups.map((g) => [g.agents.join('+'), g.lines]), [[`${IMPL}#1+${IMPL}#2+${TESTER}`, 2], [`${IMPL}#1+${TESTER}`, 1]]);
    assert.deepEqual(s.concurrentWrites, [{ agents: [`${IMPL}#1`, TESTER], paths: ['apps/api/src/orders.ts'] }]);
  });
  test('time: idle gaps are waiting, not work', () => {
    assert.equal(s.session.wallMs, 24 * 60_000);
    assert.ok(s.session.activeMs < 10 * 60_000, `active ${s.session.activeMs}`);
  });
  test('a --since window drops earlier agents and earlier main requests', () => {
    const w = buildSession(main.records, subagents(), { roots: [REPO], prices, since: Date.parse('2026-12-01T10:20:00Z') });
    assert.deepEqual(w.agents.map((a) => a.label), [REVIEWER, IMPL, 'release-notes']);
    assert.equal(w.main.usage.requests, 4);
  });
  test('suggestions: rule candidates in order, numbered', () => {
    const kinds = suggest(s, null, prices).map((x) => x.kind);
    for (const k of ['shared-file', 'blocked', 'reduce-parallel', 'report-cap', 'hook-blocks', 'cheaper-model']) assert.ok(kinds.includes(k), k);
    assert.equal(suggest(s, null, prices)[0].id, 'S1');
  });
  test('the ledger row has the 9 columns of the header', () => {
    const row = ledgerRow({ s, rp: { fixRounds: 1 }, sessionId: SID, date: '2026-12-01' });
    const columns = (line) => line.split('|').length - 2;
    assert.equal(columns(row), 9);
    assert.deepEqual(LEDGER_HEADER.trim().split('\n').slice(-2).map(columns), [9, 9]);
    assert.match(row, /^\| 2026-12-01 \| \{feature\} \| 11111111 \| 7 \(1 nested\) \|/);
  });
});

describe('retro.mjs', () => {
  /** An invented project with a finished run, and the session next to it. */
  const setup = (more = {}, options = {}) => {
    const p = makeProject({ 'README.md': '# Shop\n', 'apps/api/package.json': { name: 'api', version: '1.0.0' }, ...more });
    p.write(runFiles(p.root, options));
    const sessions = tempDir();
    writeSession(sessions);
    return { p, args: ['--session', '1111', '--project-dir', sessions, '--run-plan', NNN] };
  };
  const clean = (out) => {
    assert.ok(!out.includes(SECRET), 'prompt or report text leaked');
    assert.ok(!out.includes(OUTSIDER), 'a path outside the repository leaked');
  };

  test('markdown report: run-plan numbers, cost per AC, no prompt text or outside paths', () => {
    const { p, args } = setup();
    const r = p.run(RETRO, args);
    assert.equal(r.status, 0, r.stderr);
    clean(r.all);
    assert.match(r.stdout, new RegExp(`\\*\\*/run-plan ${NNN}:\\*\\* groups 2 \\(parallel\\) · packages apps/api`));
    assert.match(r.stdout, /check runs 2 \(with NEW failures 1, NEW 2\) · fix rounds 1/);
    assert.match(r.stdout, /PASS 5 · PARTIAL 1 · MISSING 1 · open findings 2 · rounds 1\/2/);
    assert.match(r.stdout, /per AC \(2 AC, 4 AC\/NFR\/C\/U — from plan §13\)/, 'the divisor is what plan §13 cites, not the whole spec (3 AC, 7 in total)');
    assert.match(r.stdout, /spec 3 AC · 1 NFR · 1 C · 2 U · plan §13 2 AC · 1 NFR · 1 C · 0 U/);
    assert.match(r.stdout, /\[new-failures\]/);
    assert.match(r.stdout, /\| 1 \| sdd-engineering:implementer#1 \(bg\) \|/);
    assert.match(r.stdout, /^\| \d{4}-\d{2}-\d{2} \| \{feature\} \| 11111111 \|/m);
  });
  test('--json carries no text either and stays valid JSON when the ledger is created', () => {
    const { p, args } = setup();
    const r = p.run(RETRO, [...args, '--json']);
    clean(r.all);
    const j = JSON.parse(r.stdout);
    assert.equal(j.runPlan.newTotal, 2);
    assert.equal(j.runPlan.groups, 2);
    assert.equal(j.session.agents.length, 7);
    assert.match(r.stderr, /ledger: created docs\/retros\/ledger\.md/);
  });
  test('run state alone works without journals; a run folder may be given as a path', () => {
    const { p } = setup();
    for (const run of [NNN, `.run-plan/${NNN}`]) {
      const r = p.run(RETRO, ['--run-plan', run]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /run state only, no journals/);
      clean(r.all);
    }
  });
  test('checks of two packages, one with a space and capital letters: failures are keyed as run-plan keyed them', () => {
    const { p } = setup();
    const dir = `.run-plan/${NNN}`;
    const web = 'apps/Web Shop';
    const file = path.join(p.root, 'apps', 'Web Shop', 'src', 'cart.test.ts');
    const state = p.json(`${dir}/state.json`);
    const baseline = p.json(`${dir}/baseline.json`);
    baseline.packages[web] = { test: { state: 'RAN', exit: 1, summary: '1 failed', keys: ['src/cart.test.ts › cart adds'] }, lint: { state: 'RAN', exit: 0, summary: 'ok', keys: [] } };
    const later = '2026-12-01T10-20-00-000Z';
    const logs = {
      ...checkFiles({ tag: later, pkg: web, kind: 'test', exit: 1, report: testReport(file, ['cart adds', 'cart totals']) }),
      ...checkFiles({ tag: later, pkg: web, kind: 'lint', exit: 1, output: 'one problem\n' }),
    };
    p.write({
      [`${dir}/state.json`]: { ...state, packages: ['apps/api', web] },
      [`${dir}/baseline.json`]: baseline,
      ...Object.fromEntries(Object.entries(logs).map(([n, t]) => [`${dir}/logs/${n}`, t])),
    });
    const r = p.run(RETRO, ['--run-plan', NNN]);
    assert.match(r.stdout, /packages apps\/api, apps\/Web Shop/);
    assert.match(r.stdout, /check runs 3 \(with NEW failures 2, NEW 4\)/, 'two from apps/api, then the new cart test and the lint exit code');
  });
  test('a run without automated tests', () => {
    const { p } = setup({}, { summary: '## x\n**Result:** INCOMPLETE — no automated tests — PASS 0 · PARTIAL 2 · MISSING 0 · open findings 0 · rounds 0/2\n' });
    assert.match(p.run(RETRO, ['--run-plan', NNN]).stdout, /\*\*Result:\*\* INCOMPLETE \(no automated tests\) — PASS 0/);
  });
  test('the ledger is created on the first run and never touched again', () => {
    const { p, args } = setup();
    assert.ok(!p.exists(LEDGER));
    assert.match(p.run(RETRO, args).stdout, /\nledger: created docs\/retros\/ledger\.md with its header/);
    assert.equal(p.read(LEDGER), LEDGER_HEADER);
    const mine = `${LEDGER_HEADER}| 2026-12-01 | mine |\r\n`;
    p.write({ [LEDGER]: mine });
    assert.ok(!p.run(RETRO, args).all.includes('ledger: '));
    assert.equal(p.read(LEDGER), mine);
  });
  test('from a subfolder: the project is the repository, the session is found under either folder', () => {
    const { p } = setup();
    const slug = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');
    const sub = path.join(p.root, 'apps', 'api');
    for (const start of [p.root, sub]) {
      const config = tempDir();
      writeSession(path.join(config, 'projects', slug(start)));
      const r = p.run(RETRO, ['--session', 'latest', '--run-plan', NNN], { cwd: 'apps/api', env: { CLAUDE_CONFIG_DIR: config } });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /session 11111111/);
      assert.match(r.stdout, /check runs 2/);
    }
    assert.ok(p.exists(LEDGER) && !p.exists(`apps/api/${LEDGER}`));
  });
  test('an unfinished or damaged run folder gives what it has', () => {
    const { p } = setup();
    p.write({ [`.run-plan/${NNN}/state.json`]: '{broken', [`.run-plan/${NNN}/baseline.json`]: null, [`.run-plan/${NNN}/summary.md`]: null, [`.run-plan/${NNN}/logs/notes.log`]: 'x' });
    const r = p.run(RETRO, ['--run-plan', NNN]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /groups — .*check runs 2 \(with NEW failures 0, NEW 0\)/);
    assert.match(r.stdout, /no summary\.md yet/);
  });
  test('bad arguments, an unknown session and an unknown run exit 2', () => {
    const { p, args } = setup();
    const fails = (list, reason) => {
      const r = p.run(RETRO, list);
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stderr, reason);
    };
    fails(['--bogus'], /unknown argument --bogus/);
    fails([], /usage/);
    fails(['--session', 'nope', ...args.slice(2, 4)], /session "nope" not found/);
    fails(['--run-plan', '999'], /no run state/);
    fails(['--session', 'latest', '--project-dir', path.join(p.root, 'nowhere')], /no session folder/);
    assert.ok(!p.exists(LEDGER), 'a failed call creates nothing');
  });
  test('outside a git repository: exit 2 with the reason; --repo still works', () => {
    const p = makeProject({ 'a.txt': '' }, { git: false });
    p.write(runFiles(p.root));
    const r = p.run(RETRO, ['--run-plan', NNN]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^retro: not a git repository/);
    assert.equal(p.run(RETRO, ['--run-plan', NNN, '--repo', p.root]).status, 0);
  });
});
