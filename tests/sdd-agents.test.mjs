// The agents of sdd-engineering against the code they work with: the spec and the plan format in their prompts is what the
// run-plan scripts read, the skill table of the planner is the one of scope.mjs, their tools are those of
// docs/PLUGINS-SPEC.md §6. The examples come from the agent files themselves, so a change of a prompt is tested too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { frontmatter, splitTools } from '../scripts/validate-marketplace.mjs';
import { BACKEND, POSTGRES, SKILL_RULES, skillsOf, UI } from '../plugins/sdd-engineering/scripts/lib.mjs';
import { parsePlan, parseSpec } from '../plugins/sdd-engineering/skills/run-plan/scripts/plan.mjs';
import { planTraceIds } from '../plugins/sdd-engineering/skills/workflow-retro/scripts/lib.mjs';
import { makeProject, script } from './helpers/project.mjs';

const read = (rel) => fs.readFileSync(script(rel), 'utf8').replace(/\r/g, '');
const AGENTS = ['spec-creator', 'implementation-planner', 'implementer', 'test-writer', 'plan-verifier'];
const text = Object.fromEntries(AGENTS.map((a) => [a, read(`agents/${a}.md`)]));

/** The first fenced Markdown block after a heading of an agent file. */
function exampleOf(agent, heading) {
  const after = text[agent].split(`\n${heading}\n`)[1];
  assert.ok(after, `${agent} has the section ${heading}`);
  const [, , block] = /(`{3,})markdown\n([\s\S]*?)\n\1/.exec(after) ?? [];
  assert.ok(block, `${heading} has an example`);
  return block;
}
const specExample = exampleOf('spec-creator', '## Template');
const planExample = exampleOf('implementation-planner', '## Step 5 — write the plan');

const SPEC = 'docs/specs/2026-12-21-stock-list.md';
const PLAN = 'docs/plans/001-stock-list.md';
/** Replace each placeholder; one that is not in the text fails, so the test notices when the example changes. */
const fill = (example, pairs) => pairs.reduce((s, [from, to]) => {
  assert.ok(s.includes(from), `the example has ${from}`);
  return s.split(from).join(to);
}, example);
/** The cell of a mandatory requirement that has no criterion yet, as the template of spec-creator writes it. */
const NO_CRITERION = '[NEEDS CLARIFICATION: R-3 has no acceptance criterion — <what the user must give>]';
const filledSpec = (status = 'approved', r3 = 'AC-2') => fill(specExample, [
  [NO_CRITERION, r3],
  ['Status: draft', `Status: ${status}`], ['SPEC-YYYY-MM-DD-<feature-slug>', 'SPEC-2026-12-21-stock-list'], [' | [NEEDS CLARIFICATION: …]', ''],
  ['- [NEEDS CLARIFICATION] Q1 <question> — options: <A / B>, proposal: <A> — blocks: AC-n | none', 'none'], ['YYYY-MM-DD', '2026-12-21'],
]);
const filledPlan = (status = 'approved') => fill(planExample, [
  ['Status: draft', `Status: ${status}`], ['Plan NNN — <feature>', 'Plan 001 — Stock list'], ['multi-agent | single-agent', 'single-agent'],
  ['SPEC-YYYY-MM-DD-<slug>', 'SPEC-2026-12-21-stock-list'], ['[<path>](<relative path>)', `[${SPEC}](../specs/2026-12-21-stock-list.md)`], ['YYYY-MM-DD', '2026-12-21'],
  ['<path to create or modify>', 'src/stock/'], ['<another path>', 'src/app.ts'], ['— | T0', '—'],
  ['<full names from the table "Which skill for which file", separated by commas>', 'engineering-standards:onion-architecture, engineering-standards:zod'],
  ['<exact task-specific command: a named test file, a script, a migration generator>', 'git status --short'], ['<per-package command>', 'git diff --stat'], ['T<n>', 'T1'],
]);

describe('the spec example of spec-creator', () => {
  test('as it stands: every kind of item is read, a new spec is a draft, open markers are found', () => {
    const s = parseSpec(specExample);
    assert.equal(s.status, 'draft');
    assert.deepEqual([...s.items.keys()], ['AC-1', 'AC-2', 'EC-1', 'NFR-1', 'C-1', 'U-1']);
    for (const id of ['AC-1', 'AC-2', 'NFR-1']) assert.equal(s.items.get(id).text.match(/\*Verify:\*/g)?.length, 1, `${id} has one Verify`);
    assert.deepEqual(s.items.get('EC-1').links, ['AC-1']);
    assert.deepEqual([s.items.get('C-1').rows.length, s.items.get('C-1').header.length], [1, 2]);
    assert.match(s.items.get('U-1').text, /AC-1$/);
    assert.equal(s.clarifications.length, 3);
  });
  test('filled in: the Spec ID is read and nothing is open', () => {
    const s = parseSpec(filledSpec());
    assert.deepEqual([s.status, s.specId, s.clarifications], ['approved', 'SPEC-2026-12-21-stock-list', []]);
  });
});

describe('the plan example of implementation-planner', () => {
  test('as it stands: header, the task with every field, handoff, decisions, stack check, traceability', () => {
    const p = parsePlan(planExample, 'docs/plans/007-x.md');
    assert.deepEqual([p.nnn, p.status, p.mode, p.specStatusAtPlanning], ['007', 'draft', 'multi-agent', 'approved']);
    assert.deepEqual(p.specLink, { text: '<path>', href: null });
    assert.deepEqual(p.tasks.map((t) => t.id), ['T1']);
    const [t] = p.tasks;
    assert.deepEqual(t.ids, ['AC-1', 'AC-3', 'C-1', 'U-1', 'NFR-1']);
    assert.deepEqual([t.owns.length, t.verify.length, t.dependsOn, t.hasAcceptance, t.stack], [2, 1, ['T0'], true, false]);
    assert.ok(t.insights);
    assert.deepEqual(p.handoff.map((h) => [h.id, h.ids]), [['H1', ['AC-1']]]);
    assert.equal(p.decisions.length, 1);
    assert.equal(p.s9.stack.length, 1);
    assert.deepEqual([...p.sections.keys()], Array.from({ length: 13 }, (_, i) => i + 1));
    assert.deepEqual(planTraceIds(planExample), { AC: 1, NFR: 1, C: 1, U: 1 });
  });
  test('the group headings that its text prescribes are the ones the scripts split a run by', () => {
    const grouped = planExample.replace('#### T1', '### Implementer A — API\n#### T1');
    assert.equal(parsePlan(grouped, PLAN).tasks[0].group, 'A');
    assert.ok(text['implementation-planner'].includes('### Implementer A — '));
  });
});

describe('both examples together, through the command lines', () => {
  const project = (specStatus, planStatus) => makeProject({
    'package.json': { name: 'stock', version: '1.0.0' }, 'src/app.ts': 'export {};\n', [SPEC]: filledSpec(specStatus), [PLAN]: filledPlan(planStatus),
  });
  test('approved: preflight lets the run start, the slices hold the task, the test item and the spec text', async () => {
    const p = project();
    const pre = await p.start('skills/run-plan/scripts/preflight.mjs', [PLAN]);
    assert.equal(pre.status, 0, pre.all);
    const state = p.json('.run-plan/001/state.json');
    assert.deepEqual([state.spec, state.specId, state.run, state.testSides], [SPEC, 'SPEC-2026-12-21-stock-list', { single: ['T1'] }, { '.': ['H1'] }]);
    const [task, handoff] = await Promise.all([
      p.start('skills/run-plan/scripts/slice.mjs', [PLAN, '--tasks', 'T1']), p.start('skills/run-plan/scripts/slice.mjs', [PLAN, '--handoff']),
    ]);
    assert.equal(task.status, 0, task.all);
    for (const s of ['- **Owns:** `src/stock/`', '**AC-1** (US-1) WHEN', '**EC-1**', '| C-1 |', '**U-1**', 'Status: approved · Mode: single-agent']) assert.ok(task.stdout.includes(s), s);
    assert.equal(handoff.status, 0, handoff.all);
    for (const s of ['**H1** → AC-1', '**AC-1** (US-1) WHEN', '| C-1 |', '- T1: `src/stock/`, `src/app.ts`']) assert.ok(handoff.stdout.includes(s), s);
  });
  test('a draft, as both agents write it, does not start', async () => {
    const r = await project('draft', 'draft').start('skills/run-plan/scripts/preflight.mjs', [PLAN]);
    assert.equal(r.status, 1, r.all);
    assert.match(r.stdout, /plan Status is 'draft'/);
    assert.match(r.stdout, /spec Status is 'draft'/);
  });
});

describe('a mandatory requirement without an acceptance criterion', () => {
  const HEADING = '## Requirements coverage\n';
  const project = (spec) => makeProject({
    'package.json': { name: 'stock', version: '1.0.0' }, 'src/app.ts': 'export {};\n', [SPEC]: spec, [PLAN]: filledPlan(),
  });
  const preflight = (spec) => project(spec).start('skills/run-plan/scripts/preflight.mjs', [PLAN]);

  test('its marker stops preflight, also when somebody set the spec to approved', async () => {
    const spec = filledSpec('approved', NO_CRITERION);
    const line = spec.split('\n').findIndex((l) => l.startsWith('| R-3 |')) + 1;
    assert.ok(line > 0);
    const r = await preflight(spec);
    assert.equal(r.status, 1, r.all);
    assert.ok(r.stdout.includes(`spec has 1 open [NEEDS CLARIFICATION] (line ${line})`), r.stdout);
    assert.doesNotMatch(r.stdout, /spec Status is/);
  });
  test('its marker stops the planner too: Step 0 knows any marker and asks for no table', () => {
    const step = text['implementation-planner'].split('\n## Step 0 — is the spec plannable?\n')[1].split('\n## ')[0];
    assert.match(step, /Write \*\*no plan\*\*/);
    const marker = /- it contains any `(\[NEEDS CLARIFICATION)` marker;/.exec(step)?.[1];
    assert.ok(marker && NO_CRITERION.startsWith(marker));
    assert.doesNotMatch(text['implementation-planner'], /Requirements coverage|\bR-\d|\bR-n\b/);
  });
  test('a spec of 1.0.0, without the table, is accepted as before and read the same way', async () => {
    const [before, rest] = filledSpec().split(HEADING);
    const old = before + rest.slice(rest.indexOf('## Edge cases\n'));
    assert.doesNotMatch(old, /\bR-1\b|Requirements coverage/);
    assert.deepEqual(parseSpec(old), parseSpec(filledSpec()));
    const r = await preflight(old);
    assert.equal(r.status, 0, r.all);
  });
  test('the rule of spec-creator: who is mandatory, no made-up criterion, no approval in advance', () => {
    const rule = text['spec-creator'].split('\n### Requirements coverage\n')[1].split('\n### ')[0].replace(/\s+/g, ' ');
    for (const s of [
      'A spec is not finished while a mandatory requirement of the user has no acceptance criterion.',
      '**Mandatory** is every requirement that the user did not call optional',
      'Never write a criterion only to fill the table',
      'give no measure, whether the user or the brief of a caller says so',
      'the marker goes only against an answer of the user to this question',
      NO_CRITERION.replace('R-3', 'R-n'),
      'The spec stays `draft`: an approval given in advance was for a finished spec.',
      '**Only the user** can drop a requirement',
    ]) assert.ok(rule.includes(s), s);
    assert.match(text['spec-creator'], /^\*\*No criterion yet:\*\* R-n /m);
  });
});

describe('the file name is the one of the agent, not of the brief', () => {
  for (const [agent, pattern, next] of [
    ['spec-creator', '- File `YYYY-MM-DD-<feature-slug>.md`', '- `Spec ID:'], ['implementation-planner', '- File: `docs/plans/NNN-<kebab-slug>.md`', '- `Status: draft`'],
  ]) {
    test(agent, () => {
      const rule = text[agent].split(pattern)[1]?.split(next)[0].replace(/\s+/g, ' ');
      assert.ok(rule, 'the pattern stands in the prompt');
      assert.match(rule, /always gets this folder and this pattern\. .* take only the slug from it/);
      assert.match(text[agent], /^\*\*Name:\*\* the brief asked for .* only the slug was taken/m);
    });
  }
});

describe('which skill for which file: the planner and scope.mjs', () => {
  const section = text['implementation-planner'].split('\n### Which skill for which file\n')[1].split(/\n## /)[0];
  const plain = (s) => s.replace(/`/g, '').replace(/\s+/g, ' ').trim();
  const listed = (label) => [...new RegExp(String.raw`\*\*${label}:\*\*([\s\S]*?)\n-`).exec(section)[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  test('the same rows', () => {
    const rows = [...section.matchAll(/^\| `(engineering-standards:[^`]+)` \| ([^|]+) \| ([^|]+) \|$/gm)].map((m) => [m[1], plain(m[2]), plain(m[3])]);
    assert.deepEqual(rows, SKILL_RULES.map((r) => [r.skill, r.files, r.when]));
  });
  test('the same dependencies', () => {
    assert.deepEqual([listed('Backend dependency'), listed('UI library'), listed('PostgreSQL driver')], [BACKEND, UI, POSTGRES]);
  });
  test('the names of a row are what the rule looks for', () => {
    for (const r of SKILL_RULES.filter((x) => x.files === 'code' && !/ a | a$|^a |always/.test(x.when))) {
      for (const dep of r.when.split(', ')) assert.ok(skillsOf('src/a.ts', new Set([dep])).includes(r.skill), `${dep} → ${r.skill}`);
    }
  });
});

describe('frontmatter', () => {
  const field = (agent, name) => frontmatter(text[agent]).fields.get(name);
  test('the tools of PLUGINS-SPEC §6', () => {
    const RESEARCH = 'Agent(research-tools:researcher)';
    const expected = {
      'spec-creator': ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill', RESEARCH, 'AskUserQuestion'],
      'implementation-planner': ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill', RESEARCH, 'AskUserQuestion'],
      implementer: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'Skill'],
      'test-writer': ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash', 'Skill'],
      'plan-verifier': ['Read', 'Glob', 'Grep'],
    };
    for (const a of AGENTS) assert.deepEqual(splitTools(field(a, 'tools').value), expected[a], a);
  });
  test('spec-creator starts first for new behaviour, but not when the user wants the change without a spec', () => {
    const { value } = field('spec-creator', 'description');
    assert.match(value, /^MUST BE USED as the first tool call for every request for new or changed behaviour/);
    assert.match(value, /Not for [^.]*a change that the user explicitly asks to make right away without a spec/);
  });
  test('the hook knows exactly these agents', () => {
    const roles = /const ROLES = \{\n([\s\S]*?)\n\};/.exec(read('hooks/agent-guard.mjs'))[1];
    assert.deepEqual([...roles.matchAll(/^ {2}'?([a-z-]+)'?: \{/gm)].map((m) => m[1]).sort(), [...AGENTS].sort());
    assert.deepEqual(fs.readdirSync(script('agents')).sort(), AGENTS.map((a) => `${a}.md`).sort());
  });
  test('spec-creator, which also runs as a session, names every skill it must load itself', () => {
    const step = text['spec-creator'].split('\n## First — load your skills\n')[1]?.split('\n## ')[0];
    assert.ok(step, 'it has the step');
    for (const { value } of field('spec-creator', 'skills').items) assert.ok(step.includes(value.split(':')[1]), `it loads ${value}`);
  });
  test('implementation-planner preloads nothing: it loads skills by its table, after package.json', () => {
    const planner = text['implementation-planner'];
    assert.equal(field('implementation-planner', 'skills'), undefined);
    assert.ok(field('implementation-planner', 'tools').value.split(/,\s*/).includes('Skill'));
    const step = planner.split('\n## Skills — only those this project needs\n')[1]?.split('\n## ')[0];
    assert.match(step, /\*Which skill for which file\*/);
    assert.match(step, /after Step 0 has passed and you have read the\s+`package\.json`/);
    assert.match(planner, /its dependencies choose the skills[\s\S]{0,80}Now load those skills\./);
    assert.doesNotMatch(planner, /preloaded skills|skills of your frontmatter/);
  });
});
