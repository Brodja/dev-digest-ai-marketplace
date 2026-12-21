// A synthetic multi-agent session and a run folder for the workflow-retro tests, built at run time: an invented shop, no
// real transcript. Every prompt, report and tool output carries SECRET, which must never reach the output of the retro.
//
// The session: main (opus) → implementer ∥ test-writer in one message (background), the implementer → researcher (nested,
// depth 2); then architecture-reviewer (no meta file: linked through toolUseResult.agentId), a fix-round implementer
// started by its bare name, a release-notes agent of the project without a transcript (notice only), an unlinked orphan
// transcript, and in the main file a <synthetic> record, an inlined sidechain record and a line that is not JSON.
import path from 'node:path';
import { logName, logText } from '../../plugins/sdd-engineering/skills/run-plan/scripts/results.mjs';
import { writeFiles } from './project.mjs';

export const SID = '11111111-2222-3333-4444-555555555555';
export const SECRET = 'SECRET-PROMPT-MARKER';
export const OUTSIDER = 'someone';
export const NNN = '003';

// Paths of an invented Windows machine, composed so that no absolute path stands in the source.
const DRIVE = 'D:';
export const REPO = `${DRIVE}\\repo`;
export const REPO_FWD = `${DRIVE}/repo`;
export const REPO_BASH = ['', 'd', 'repo'].join('/');
export const OUTSIDE_FILE = ['C:', 'Users', OUTSIDER, `${SECRET}.txt`].join('\\');
const FILE = 'apps/api/src/orders.ts';

const MODELS = { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };
const common = { sessionId: SID, cwd: REPO, version: '2.1.330' };
const at = (hms) => `2026-12-01T${hms}.000Z`;
const usage = (input, output, read, write, more = {}) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write, ...more });

/** Record builders for one transcript: `agentId` null is the main session. */
function transcript(agentId, model) {
  const base = { ...common, isSidechain: agentId !== null, ...(agentId ? { agentId } : {}) };
  return {
    says: (hms, id, use, ...content) => ({ ...base, type: 'assistant', timestamp: at(hms), message: { id, model: MODELS[model], role: 'assistant', usage: use, content } }),
    hears: (hms, content) => ({ ...base, type: 'user', timestamp: at(hms), message: { role: 'user', content } }),
    gets: (hms, id, content, { error = false, result = null } = {}) => ({
      ...base, type: 'user', timestamp: at(hms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(error ? { is_error: true } : {}) }] },
      ...(result ? { toolUseResult: { ...result, description: SECRET } } : {}),
    }),
  };
}
const text = (t) => ({ type: 'text', text: t });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const agent = (id, type, prompt, background = false) => use(id, 'Agent', { subagent_type: type, description: SECRET, prompt, ...(background ? { run_in_background: true } : {}) });
const notice = (agentId, toolUseId, tokens, tools, ms) =>
  `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n<summary>Agent "${SECRET}" finished</summary>\n<result>${SECRET} report body</result>\n<usage><subagent_tokens>${tokens}</subagent_tokens><tool_uses>${tools}</tool_uses><duration_ms>${ms}</duration_ms></usage>\n</task-notification>`;

const BASELINE_LINE = `Baseline: .run-plan/${NNN}/baseline.json — run checks with checks.mjs, never the full suites.`;
const OWNS_LINE = 'Owns for every task: apps/api/src/orders/** and apps/api/test/orders/**, nothing else.';
const AC_LINE = `AC-1 WHEN the user opens the orders page THE SYSTEM SHALL list items ${SECRET} in order.`;
const IMPLEMENT = [`/run-plan ${NNN} · plan docs/plans/${NNN}-orders.md · your tasks: T1 (group A)`, BASELINE_LINE, OWNS_LINE, AC_LINE, `Secret context ${SECRET} for the implementer only, long enough to count.`].join('\n');
const TEST = [`/run-plan ${NNN} · write the tests for the §10 items below.`, BASELINE_LINE, OWNS_LINE, AC_LINE, 'H1 — the list is ordered by creation time, newest first, per AC-1.'].join('\n');
const FIX = [`/run-plan ${NNN} fix round 1 · plan docs/plans/${NNN}-orders.md · tasks T1. Fix only these findings:`, BASELINE_LINE, OWNS_LINE].join('\n');

function mainRecords() {
  const m = transcript(null, 'opus');
  const first = usage(10, 200, 1000, 500, { cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 500 }, output_tokens_details: { thinking_tokens: 100 } });
  const small = usage(1, 10, 100, 0);
  return [
    { type: 'agent-name', agentName: `${SECRET} session title`, sessionId: SID },
    m.hears('10:00:00', `Run the plan ${SECRET}`),
    m.says('10:00:05', 'msg_m1', first, { type: 'thinking', thinking: '', signature: 'x' }),
    m.says('10:00:06', 'msg_m1', first, use('tu_read1', 'Read', { file_path: `${REPO}\\apps\\api\\src\\orders.ts` })),
    m.gets('10:00:07', 'tu_read1', `file text ${SECRET}`),
    m.says('10:00:10', 'msg_m2', usage(5, 300, 2000, 100), agent('tu_impl', 'sdd-engineering:implementer', IMPLEMENT, true), agent('tu_test', 'sdd-engineering:test-writer', TEST, true)),
    m.gets('10:00:11', 'tu_impl', [text(`launched ${SECRET}`)], { result: { isAsync: true, status: 'async_launched', agentId: 'aimpl01' } }),
    m.gets('10:00:11', 'tu_test', [text('launched')], { result: { isAsync: true, status: 'async_launched', agentId: 'atest01' } }),
    { type: 'queue-operation', operation: 'enqueue', timestamp: at('10:01:30'), sessionId: SID, content: notice('aimpl01', 'tu_impl', 5000, 6, 76000) },
    m.hears('10:01:31', notice('aimpl01', 'tu_impl', 5000, 6, 76000)),
    m.says('10:20:00', 'msg_m3', small, agent('tu_rev', 'architecture-review:architecture-reviewer', `Review the added lines of this change set ${SECRET}.`)),
    m.gets('10:21:00', 'tu_rev', [text(`review ${SECRET}`)], { result: { status: 'completed', agentId: 'arev01' } }),
    m.says('10:21:10', 'msg_m4', small, agent('tu_fix', 'implementer', FIX)),
    m.gets('10:22:05', 'tu_fix', [text('fixed')], { result: { status: 'completed', agentId: 'aimpl02' } }),
    m.says('10:23:00', 'msg_m5', small, agent('tu_doc', 'release-notes', `Write the notes ${SECRET}.`, true)),
    m.gets('10:23:01', 'tu_doc', [text('launched')], { result: { isAsync: true, status: 'async_launched', agentId: 'aphantom1' } }),
    m.hears('10:23:31', notice('aphantom1', 'tu_doc', 7000, 4, 30000)),
    { ...m.says('10:23:40', 'msg_syn', usage(0, 0, 0, 0), text(SECRET)), message: { id: 'msg_syn', model: '<synthetic>', role: 'assistant', usage: usage(0, 0, 0, 0), content: [text(SECRET)] } },
    { ...m.says('10:23:41', 'msg_side', usage(999_999, 999_999, 0, 0), text(SECRET)), isSidechain: true },
    m.says('10:24:00', 'msg_m6', small, text(`Done ${SECRET}`)),
  ];
}

function agentRecords() {
  const i = transcript('aimpl01', 'sonnet');
  const t = transcript('atest01', 'sonnet');
  const n = transcript('anest01', 'haiku');
  const r = transcript('arev01', 'opus');
  const f = transcript('aimpl02', 'sonnet');
  const o = transcript('aorphan', 'sonnet');
  const run = `cd "${REPO_FWD}" && pnpm -C apps/api test -- ${SECRET}`;
  const edit = (file) => ({ file_path: file, old_string: SECRET, new_string: SECRET });
  const source = `${REPO_FWD}/${FILE}`;
  return {
    aimpl01: [
      i.hears('10:00:12', IMPLEMENT),
      i.says('10:00:20', 'msg_i1', usage(2, 50, 3000, 400, { cache_creation: { ephemeral_5m_input_tokens: 400, ephemeral_1h_input_tokens: 0 } }), use('b1', 'Bash', { command: run })),
      i.gets('10:00:40', 'b1', 'Tests  2 failed | 10 passed', { error: true }),
      i.says('10:00:45', 'msg_i2', usage(2, 50, 3400, 0), use('b2', 'Bash', { command: run })),
      i.gets('10:00:55', 'b2', 'Tests  12 passed'),
      i.says('10:01:00', 'msg_i3', usage(2, 50, 3500, 0), use('b3', 'Read', { file_path: source }), use('b4', 'Read', { file_path: source })),
      i.gets('10:01:01', 'b3', `code ${SECRET}`),
      i.gets('10:01:01', 'b4', `code ${SECRET}`),
      i.says('10:01:05', 'msg_i4', usage(2, 50, 3600, 0), use('b5', 'Edit', edit(source))),
      i.gets('10:01:06', 'b5', 'ok'),
      i.says('10:01:10', 'msg_i5', usage(2, 50, 3700, 0), use('b6', 'Bash', { command: 'git commit -m wip' })),
      i.gets('10:01:11', 'b6', `PreToolUse:Bash hook error: agent-guard[implementer] BLOCKED: git commit ${SECRET}`, { error: true }),
      i.says('10:01:12', 'msg_i6', usage(2, 50, 3800, 0), agent('b7', 'research-tools:researcher', `Look up how the orders list is sorted in the repo ${SECRET}.`)),
      i.gets('10:01:25', 'b7', [text(`found ${SECRET}`)], { result: { status: 'completed', agentId: 'anest01' } }),
      i.says('10:01:28', 'msg_i7', usage(2, 50, 3900, 0), text(['## Implementer report', 'Status: BLOCKED on T2', 'T1 PARTIAL', ...Array.from({ length: 32 }, (_, k) => `line ${k} ${SECRET}`)].join('\n'))),
    ],
    atest01: [
      t.says('10:00:30', 'msg_w1', usage(2, 80, 2000, 300), use('w1', 'Read', { file_path: `${REPO}\\apps\\api\\src\\orders.ts` })),
      t.gets('10:00:31', 'w1', 'code'),
      t.says('10:00:50', 'msg_w2', usage(2, 80, 2300, 0), use('w2', 'Write', { file_path: `${REPO}\\apps\\api\\test\\orders.test.ts`, content: SECRET }), use('w3', 'Edit', edit(`${REPO}\\apps\\api\\src\\orders.ts`))),
      t.gets('10:00:51', 'w2', 'ok'),
      t.gets('10:00:51', 'w3', 'ok'),
      t.says('10:01:02', 'msg_w3', usage(2, 80, 2400, 0), use('w4', 'SubagentHandback', { message: `## Test report\nPASS ${SECRET}\nH1 covered` })),
      t.gets('10:01:03', 'w4', 'delivered'),
    ],
    anest01: [
      n.says('10:01:14', 'msg_n1', usage(1, 20, 500, 200), use('n1', 'Read', { file_path: `${REPO_BASH}/${FILE}` }), use('n2', 'Read', { file_path: OUTSIDE_FILE })),
      n.gets('10:01:15', 'n1', 'code'),
      n.gets('10:01:15', 'n2', SECRET),
      n.says('10:01:20', 'msg_n2', usage(1, 20, 700, 0), text(`Sorted by created_at ${SECRET}`)),
    ],
    arev01: [
      r.says('10:20:05', 'msg_r1', usage(2, 300, 4000, 1000), use('r1', 'Read', { file_path: source }), use('r2', 'Grep', { pattern: SECRET })),
      r.gets('10:20:06', 'r1', 'code'),
      r.gets('10:20:06', 'r2', 'hits'),
      r.says('10:20:55', 'msg_r2', usage(2, 300, 4500, 0), text(`A1 CRITICAL x ${SECRET}\nA2 WARNING y\nA3 WARNING z`)),
    ],
    aimpl02: [
      f.says('10:21:15', 'msg_f1', usage(2, 40, 1500, 200), use('f1', 'Edit', edit(source))),
      f.gets('10:21:16', 'f1', 'ok'),
      f.says('10:21:30', 'msg_f2', usage(2, 40, 1700, 0), use('f2', 'Bash', { command: 'pnpm -C apps/api typecheck' })),
      f.gets('10:21:50', 'f2', 'Found 0 errors'),
      f.says('10:22:00', 'msg_f3', usage(2, 40, 1800, 0), text('A1 fixed')),
    ],
    aorphan: [o.says('10:05:00', 'msg_o1', usage(1, 5, 100, 0), use('o1', 'Read', { file_path: OUTSIDE_FILE }))],
  };
}

/** Meta files of the subagents; `arev01` and `aorphan` have none. */
export const META = {
  aimpl01: { agentType: 'sdd-engineering:implementer', toolUseId: 'tu_impl', spawnDepth: 1, model: MODELS.sonnet, description: SECRET },
  atest01: { agentType: 'sdd-engineering:test-writer', toolUseId: 'tu_test', spawnDepth: 1, model: MODELS.sonnet },
  anest01: { agentType: 'research-tools:researcher', toolUseId: 'b7', spawnDepth: 2, model: MODELS.haiku },
  aimpl02: { agentType: 'sdd-engineering:implementer', toolUseId: 'tu_fix', spawnDepth: 1 },
};

const jsonl = (records) => `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
/** Text of the main session file, with one line that is not JSON at the end. */
export const mainText = () => `${jsonl(mainRecords())}{not json\n`;
/** `subs` as buildSession takes them. */
export const subagents = () => Object.entries(agentRecords()).map(([agentId, records]) => ({ agentId, records, meta: META[agentId] ?? null }));

/** Write the session the way Claude Code lays it out: `<dir>/<id>.jsonl` and `<dir>/<id>/subagents/agent-*.jsonl`. */
export function writeSession(dir, { id = SID, extra = [] } = {}) {
  const files = { [`${id}.jsonl`]: `${mainText()}${extra.join('\n')}\n` };
  for (const [agentId, records] of Object.entries(agentRecords())) {
    files[`${id}/subagents/agent-${agentId}.jsonl`] = jsonl(records);
    if (META[agentId]) files[`${id}/subagents/agent-${agentId}.meta.json`] = META[agentId];
  }
  writeFiles(dir, files);
}

// ------------------------------------------------------------------------------------------ the run folder

export const PLAN = `# Plan ${NNN} — orders
Spec: SPEC-2026-12-01-orders · covers part of the spec (AC-3, U-1 and U-2 belong to a later plan)

## 2. Acceptance criteria
- AC-1, AC-2, NFR-1, C-1

## 13. Traceability
| ID | Tasks | Tests / checks | Commit |
|----|-------|----------------|--------|
| AC-1 | T1 | H1 (unit) | abc1234 |
| AC-2 | T1, T2 | H2 (unit) | abc1234 |
| NFR-1 | T2 | H3 (check) | abc1234 |
| C-1 | T1 | H1 (unit) | abc1234 |

## 14. Notes
| AC-3 | not in this table: it is outside §13 | — | — |
`;
export const SPEC = `# Orders spec
- AC-1 list ${SECRET}
- AC-2 sort
- AC-3 empty state; see AC-1
- NFR-1 fast
- C-1 GET /orders
- U-1 titles
- U-2 bodies
`;

const TAGS = ['2026-12-01T10-00-00-000Z', '2026-12-01T10-10-00-000Z'];
/** A Vitest or Jest report with these failing tests of one file; names are absolute, as the runners write them. */
export const testReport = (file, failing) => ({
  numPassedTests: 10, numFailedTests: failing.length, numPendingTests: 0, numTodoTests: 0,
  testResults: [{ name: file, status: failing.length ? 'failed' : 'passed', assertionResults: failing.map((fullName) => ({ fullName, status: 'failed', failureMessages: [`${SECRET} boom`] })) }],
});

/** Files of one check: its log and, for tests, the report next to it. */
export function checkFiles({ tag, pkg, kind, exit = 0, output = '', report = null }) {
  return {
    [logName({ tag, pkg, kind })]: logText({ label: `${kind} ${SECRET}`, exit, output }),
    ...(report ? { [logName({ tag, pkg, kind, ext: 'json' })]: report } : {}),
  };
}

/**
 * The files of a finished run, relative to the root of the project at `root`: plan, spec and `.run-plan/<NNN>/` with one
 * baseline run (one OLD failure) and one later run (the OLD failure and two NEW ones).
 */
export function runFiles(root, { summary } = {}) {
  const pkg = 'apps/api';
  const file = path.join(root, 'apps', 'api', 'test', 'orders.test.ts');
  const logs = {
    ...checkFiles({ tag: TAGS[0], pkg, kind: 'typecheck' }),
    ...checkFiles({ tag: TAGS[0], pkg, kind: 'test', exit: 1, output: SECRET, report: testReport(file, ['orders › old one']) }),
    ...checkFiles({ tag: TAGS[1], pkg, kind: 'typecheck', exit: 2, output: 'src/orders.ts(3,7): error TS2322: Type string is not assignable to type number.\n' }),
    ...checkFiles({ tag: TAGS[1], pkg, kind: 'test', exit: 1, output: SECRET, report: testReport(file, ['orders › old one', 'orders › new one']) }),
  };
  const run = {
    'state.json': {
      format: 1, plan: `docs/plans/${NNN}-orders.md`, nnn: NNN, spec: 'docs/specs/2026-12-01-orders.md', specId: 'SPEC-2026-12-01-orders', startSha: 'abc1234',
      createdAt: '2026-12-01T10:00:00.000Z', parallel: true, sequentialReason: null, run: { A: ['T1'], B: ['T2'] }, packages: [pkg], packageManager: 'pnpm',
      it: false, manualChecks: 0, stackChecks: [], testSides: { [pkg]: ['H1'] }, testWaves: [[pkg]], dirtyAtStart: [],
    },
    'baseline.json': {
      createdAt: '2026-12-01T10:00:00.000Z', sha: 'abc1234', it: false, broken: [],
      packages: { [pkg]: { typecheck: { state: 'RAN', exit: 0, summary: '0 errors', keys: [] }, test: { state: 'RAN', exit: 1, summary: '1 failed', keys: ['test/orders.test.ts › orders › old one'] } } },
    },
    'summary.md': summary ?? `## /run-plan — Plan ${NNN} Orders\n**Result:** INCOMPLETE — PASS 5 · PARTIAL 1 · MISSING 1 · open findings 2 · rounds 1/2\n${SECRET}\n`,
    'snapshots/1.json': {},
    ...Object.fromEntries(Object.entries(logs).map(([name, t]) => [`logs/${name}`, t])),
  };
  return {
    [`docs/plans/${NNN}-orders.md`]: PLAN,
    'docs/specs/2026-12-01-orders.md': SPEC,
    ...Object.fromEntries(Object.entries(run).map(([name, t]) => [`.run-plan/${NNN}/${name}`, t])),
  };
}
