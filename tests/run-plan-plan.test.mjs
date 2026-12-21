// plan.mjs of the run-plan skill: reading a plan and its spec, slices, sides and decisions. No git, no disk.
// Owns, §9 checks and preflight: run-plan-scope.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import {
  decisionsFor, expandAlias, fieldText, handoffSides, hsIn, idsIn, itemSides, parseDecisions, parseHandoff, parsePlan, parseSpec, pathAliases, sliceHandoff, sliceTasks, specCandidates,
  specText as specTextOf, taskRefs, testWaves, untraced,
} from '../plugins/sdd-engineering/skills/run-plan/scripts/plan.mjs';
import { PLAN_REL, planText, SPEC_REL, specText, workspace } from './helpers/plan.mjs';
import { script } from './helpers/project.mjs';

const project = workspace();
const plan = (text = planText) => parsePlan(text, PLAN_REL, project);
const spec = () => parseSpec(specText);
const meta = { planPath: PLAN_REL, specPath: SPEC_REL };

describe('idsIn', () => {
  test('finds AC, NFR, EC, C and U in order, once each', () => {
    assert.deepEqual(idsIn('AC-1, C-1 (NFR-1) · AC-1 · U-2 · EC-3'), ['AC-1', 'C-1', 'NFR-1', 'U-2', 'EC-3']);
  });
  test('does not read C-n inside AC-n, EC-n or a Spec ID, nor U-n inside US-n', () => {
    assert.deepEqual(idsIn('AC-4 EC-2 SPEC-2026-12-04-x US-1'), ['AC-4', 'EC-2']);
  });
  test('expands an AC range with ... to every AC between, inclusive', () => {
    assert.deepEqual(idsIn('AC-29...AC-33'), ['AC-29', 'AC-30', 'AC-31', 'AC-32', 'AC-33']);
  });
  test('expands a C range with … and a range with an en or em dash', () => {
    assert.deepEqual(idsIn('(C-8…C-10 shapes)'), ['C-8', 'C-9', 'C-10']);
    assert.deepEqual(idsIn('AC-3–AC-5'), ['AC-3', 'AC-4', 'AC-5']);
    assert.deepEqual(idsIn('NFR-1 — NFR-3'), ['NFR-1', 'NFR-2', 'NFR-3']);
  });
  test('a mixed line: single IDs, ranges, a repeat and a range across kinds that stays two IDs', () => {
    assert.deepEqual(idsIn('NFR-2, C-1...C-3, AC-2 · AC-1...AC-3 · AC-9...C-10 · C-2'), ['NFR-2', 'C-1', 'C-2', 'C-3', 'AC-2', 'AC-1', 'AC-3', 'AC-9', 'C-10']);
  });
  test('a reversed range is not expanded: just its two ends', () => {
    assert.deepEqual(idsIn('AC-6...AC-3'), ['AC-6', 'AC-3']);
  });
});

describe('hsIn and §12 H items', () => {
  test('expands H1...H4 and a bold **H11**…**H13** range', () => {
    assert.deepEqual(hsIn('H1...H4 · **H11**…**H13** · H20'), ['H1', 'H2', 'H3', 'H4', 'H11', 'H12', 'H13', 'H20']);
  });
  test('a reversed H range is not expanded', () => {
    assert.deepEqual(hsIn('H9...H7'), ['H9', 'H7']);
  });
  test('a §12 decision that names an H range carries every H item of it', () => {
    const d = parseDecisions(['- **Decisions:** 2026-12-10 — Q: names → A: "≤ 80" → T3, H13...H15']);
    assert.deepEqual([d[0].tasks, d[0].hs], [['T3'], ['H13', 'H14', 'H15']]);
  });
});

describe('grouped §10 items **Hn**...**Hm**', () => {
  test('a group with an ID range of its length: one item per H, IDs paired in order, other IDs shared', () => {
    const hs = parseHandoff(['  - **H4**...**H6** AC-29...AC-31 · int, one each. **H27**…**H29** C-8...C-10 · int, field by field (NFR-2).']);
    assert.deepEqual(hs.map((h) => [h.id, h.ids]), [
      ['H4', ['AC-29']], ['H5', ['AC-30']], ['H6', ['AC-31']],
      ['H27', ['C-8', 'NFR-2']], ['H28', ['C-9', 'NFR-2']], ['H29', ['C-10', 'NFR-2']],
    ]);
    assert.deepEqual([...new Set(hs.slice(0, 3).map((h) => h.text))], ['**H4**...**H6** AC-29...AC-31 · int, one each.']);
    assert.ok(hs.every((h) => h.group && h.paired));
  });
  test('a group whose ID list does not match its length: every item gets every ID of the text', () => {
    const hs = parseHandoff(['- **H32**–**H35**: C-1, C-2, C-3, C-16 · int, field by field.', '- **H1**...**H3** AC-1...AC-5 · unit.']);
    assert.deepEqual(hs.map((h) => h.id), ['H32', 'H33', 'H34', 'H35', 'H1', 'H2', 'H3']);
    assert.ok(hs.slice(0, 4).every((h) => h.ids.join() === 'C-1,C-2,C-3,C-16' && !h.paired));
    assert.ok(hs.slice(4).every((h) => h.ids.join() === 'AC-1,AC-2,AC-3,AC-4,AC-5' && !h.paired));
  });
  test('an ordinary line: single **Hn** items, no group; a reversed group keeps its two ends', () => {
    const hs = parseHandoff(['- **H29** NFR-1 (part) · int: 0 calls. **H30** NFR-2 · unit, **H31** NFR-3 · check (§9).']);
    assert.deepEqual(hs.map((h) => [h.id, h.ids, Boolean(h.group)]), [['H29', ['NFR-1'], false], ['H30', ['NFR-2'], false], ['H31', ['NFR-3'], false]]);
    assert.equal(hs[1].text, '**H30** NFR-2 · unit');
    assert.deepEqual(parseHandoff(['- **H9**...**H7** AC-1 · unit']).map((h) => h.id), ['H9', 'H7']);
  });
  test('the handoff slice lists each item of a group on its own line, with its paired ID', () => {
    const out = sliceHandoff({ ...plan(), handoff: parseHandoff(['- **H1**...**H2** AC-1...AC-2 · unit, one each.']) }, spec(), meta);
    assert.match(out, /^- \*\*H1\*\* AC-1 \(one of: \*\*H1\*\*\.\.\.\*\*H2\*\* AC-1\.\.\.AC-2 · unit, one each\.\)$/m);
    assert.match(out, /^- \*\*H2\*\* AC-2 \(one of: /m);
  });
});

describe('parsePlan', () => {
  test('header: number, status, mode, spec ID and status at planning', () => {
    const p = plan();
    assert.deepEqual([p.nnn, p.status, p.mode, p.specId, p.specStatusAtPlanning], ['006', 'approved', 'multi-agent', 'SPEC-2026-12-04-order-list', 'approved']);
  });
  test('CRLF line ends give the same plan and spec', () => {
    assert.deepEqual(parsePlan(planText.replace(/\n/g, '\r\n'), PLAN_REL, project).tasks, plan().tasks);
    assert.deepEqual([...parseSpec(specText.replace(/\n/g, '\r\n')).items], [...spec().items]);
  });
  test('spec path: the href resolved against docs/plans/ comes first', () => {
    assert.deepEqual(specCandidates(PLAN_REL, plan().specLink), [SPEC_REL]);
  });
  test('tasks with group, cited IDs, Owns, Depends on, Verify and skills', () => {
    const [t1, t2, t3] = plan().tasks;
    assert.deepEqual([t1.id, t1.group, t2.group, t3.group], ['T1', 'A', 'A', 'B']);
    assert.deepEqual(t1.ids, ['AC-1', 'C-1', 'NFR-1']);
    assert.deepEqual(t1.owns, ['apps/api/src/orders/', 'apps/api/src/app.ts']);
    assert.deepEqual(t2.dependsOn, ['T1']);
    assert.deepEqual([t2.generatesMigrations, t1.generatesMigrations], [true, false]);
    assert.deepEqual(t1.verify, ['pnpm -C apps/api typecheck', 'pnpm -C apps/api exec vitest run test/orders.test.ts']);
    assert.deepEqual(t1.skills, ['engineering-standards:onion-architecture', 'engineering-standards:fastify-best-practices', 'zod']);
    assert.ok(t1.hasAcceptance && t3.hasAcceptance);
    assert.match(t1.insights, /event bus/);
    assert.ok(t1.text.startsWith('#### T1 — Contract and route'));
    assert.ok(!t1.text.includes('#### T2'));
  });
  test('§10 handoff items, two on one line; §9 flags', () => {
    const p = plan();
    assert.deepEqual(p.handoff.map((h) => h.id), ['H1', 'H2', 'H3']);
    assert.deepEqual(p.handoff[0].ids, ['AC-1', 'C-1']);
    assert.ok(!p.handoff[0].text.includes('H2'));
    assert.deepEqual([p.s9.it, p.s9.manual], [false, 2]);
    assert.match(p.contracts, /Order/);
  });
  test('integration tests in §9: a script or a test filter that says so counts, the unit suite and an exclude do not', () => {
    const it = (cmd) => plan(planText.replace('## 10. Handoff', `- \`${cmd}\`\n\n## 10. Handoff`)).s9.it;
    assert.equal(it("pnpm -C apps/api exec vitest run --exclude '**/*.it.test.ts'"), false);
    assert.equal(it('pnpm -C apps/api test'), false);
    assert.equal(it('pnpm -C apps/api test:int'), true);
  });
});

describe('fields of a task: `**Owns:**` and `**Owns**:`', () => {
  const outside = (text) => text.replace(/\*\*(Surface|AC|Owns|Depends on|Skills|INSIGHTS|Steps|Acceptance|Verify):\*\*/g, '**$1**:');
  const withoutText = ({ text, ...rest }) => rest;
  test('a plan with the colon outside the bold text gives the same tasks', () => {
    const other = outside(planText);
    assert.ok(other.includes('· **AC**: AC-1') && !other.includes('**Owns:**'));
    assert.deepEqual(plan(other).tasks.map(withoutText), plan().tasks.map(withoutText));
  });
  test('both forms on one line: each ends the field before it', () => {
    const line = ['- **Surface**: api · **AC:** AC-1, AC-2 · **Owns** : `a/b.ts`'];
    assert.deepEqual(['Surface', 'AC', 'Owns'].map((f) => fieldText(line, f)), ['api', 'AC-1, AC-2', '`a/b.ts`']);
  });
  test('a bold remark with a colon is not a field: the paths after it still count', () => {
    assert.equal(fieldText(['- **Owns:** `a.ts` (**new**: the contract), `b.ts`'], 'Owns'), '`a.ts` (**new**: the contract), `b.ts`');
  });
  test('a longer or shorter name is another field', () => {
    assert.equal(fieldText(['- **AC-1**: text', '- **Owns paths:** `a.ts`'], 'AC'), null);
    assert.equal(fieldText(['- **Owns paths:** `a.ts`'], 'Owns'), null);
  });
  test('the example in the README of the skill is read completely', () => {
    const readme = fs.readFileSync(script('skills/run-plan/README.md'), 'utf8').replace(/\r/g, '');
    const example = /exactly as the scripts read it:\n\n```markdown\n([\s\S]*?)\n```/.exec(readme)?.[1];
    assert.ok(example, 'the README shows a task');
    const [t] = parsePlan(`# Plan 001 — X\n\n## 8. Tasks\n${example}\n`, 'docs/plans/001-x.md').tasks;
    assert.deepEqual([t.id, t.title, t.group, t.ids], ['T1', 'Contract and route', 'A', ['AC-1', 'C-1', 'NFR-1']]);
    assert.deepEqual(t.owns, ['packages/api/src/orders/', 'packages/api/src/app.ts']);
    assert.deepEqual([t.dependsOn, t.skills, t.verify], [[], ['engineering-standards:onion-architecture', 'engineering-standards:zod'], ['npm test -- orders']]);
    assert.ok(t.hasAcceptance && !t.stack);
  });
});

describe('§4 path aliases in Owns', () => {
  const CE = 'apps/web/src/app/orders/[id]/_components/CartEditor/';
  test('pathAliases reads `X/` = `full/path/` pairs; expandAlias replaces only a leading alias', () => {
    const a = pathAliases([`\`CE/\` = \`${CE}\`; \`UI/\` = \`apps/web/src/ui/\`.`]);
    assert.deepEqual([...a], [['CE/', CE], ['UI/', 'apps/web/src/ui/']]);
    assert.equal(expandAlias('CE/_components/Row/', a), `${CE}_components/Row/`);
    assert.equal(expandAlias('apps/CE/x.ts', a), 'apps/CE/x.ts');
    assert.equal(expandAlias('Row.tsx', a), 'Row.tsx');
  });
  const ALIAS = '`OL/` = `apps/web/src/app/orders/`.';
  const useAlias = (heading) => plan(planText.replace('## 6. Contracts & data', heading).replace('- **Owns:** `apps/web/src/app/orders/**`', '- **Owns:** `OL/**`'));
  test('parsePlan expands §4 aliases in Owns, so a changed file under an alias is traced', () => {
    const p = useAlias(`## 4. Context\n${ALIAS}\n\n## 6. Contracts & data`);
    assert.deepEqual(p.tasks[2].owns, ['apps/web/src/app/orders/**']);
    assert.deepEqual(untraced(['apps/web/src/app/orders/page.tsx'], p.tasks), []);
  });
  test('an alias written outside §4 is not read', () => {
    const p = useAlias(`## 6. Contracts & data\n${ALIAS}`);
    assert.deepEqual(p.tasks[2].owns, ['OL/**']);
    assert.deepEqual(untraced(['apps/web/src/app/orders/page.tsx'], p.tasks), ['apps/web/src/app/orders/page.tsx']);
  });
});

describe('parseSpec', () => {
  test('status, ID, no open markers', () => {
    const s = spec();
    assert.deepEqual([s.status, s.specId, s.clarifications.length], ['approved', 'SPEC-2026-12-04-order-list', 0]);
  });
  test('AC with its Verify line; struck-out AC skipped', () => {
    const s = spec();
    assert.match(s.items.get('AC-1').text, /\*Verify:\* integration/);
    assert.equal(s.items.has('AC-3'), false);
  });
  test('C-n groups its table rows under the header; internal rows have no ID', () => {
    const c = spec().items.get('C-1');
    assert.equal(c.rows.length, 2);
    assert.match(c.text, /^\| ID \| Shape/);
    assert.match(c.text, /total_count/);
    assert.ok(!c.text.includes('OrderRow'));
  });
  test('the Traceability table names a contract, but its row is not a field of it', () => {
    const table = '| ID | User story | Goal | Edge cases | Verify level |\n|----|----|----|----|----|\n| AC-1 | US-1 | G1 | EC-1 | unit |\n| C-1 | US-1 | G1 | — | integration |\n';
    const s = parseSpec(`${specText}\n## Traceability\n${table}`);
    assert.equal(s.items.get('C-1').text, spec().items.get('C-1').text);
    assert.deepEqual([...s.items.keys()], [...spec().items.keys()]);
    assert.equal(parseSpec(`## Traceability\n${table}\n## Contracts\n| C-1 | orders |\n`).items.get('C-1').rows.length, 1, 'the next section counts again');
  });
  test('U-n bullets and EC → AC links', () => {
    const s = spec();
    assert.match(s.items.get('U-1').text, /never as HTML/);
    assert.deepEqual(s.items.get('EC-1').links, ['AC-1']);
  });
  test('a blank line does not end an item: the Verify, table and paragraph after a nested list stay in it', () => {
    const ac1 = [
      '- **AC-1** (US-1) The API shall accept a file only when all of these hold:', '  - rule one;', '  - rule two.', '',
      '  A file that breaks rule one is ignored.', '', '  | Step | Token |', '  |------|-------|', '  | read | `shop` |', '', '  *Verify:* unit — one case per rule.',
    ];
    const ac2 = ['- **AC-2** The last one before the limits:', '  - a rule.', '', '  *Verify:* e2e — it shows.'];
    const ac3 = ['- **AC-3** The last one of its phase.', '  *Verify:* unit — it runs.'];
    const s = parseSpec([
      '### P1 — First', '', ...ac1, ...ac2, '', 'Limits of P1 (no AC removes them):', '- **L-1** *Edited file.* As typed.', '', ...ac3, '', '', '#### Wizard', '', 'Text of the next part.', '',
    ].join('\r\n'));
    assert.equal(s.items.get('AC-1').text, ac1.join('\n'));
    assert.equal(s.items.get('AC-2').text, ac2.join('\n'), 'the limits after it belong to no item');
    assert.equal(s.items.get('AC-3').text, ac3.join('\n'), 'the heading after it ends it');
    assert.equal(specTextOf(s, ['AC-1', 'AC-3']), [...ac1, ...ac3].join('\n'));
  });
  test('every AC of the sample spec comes with exactly one Verify and no text from outside the item', () => {
    for (const it of [...spec().items.values()].filter((i) => i.kind !== 'C')) {
      if (it.kind === 'AC') assert.equal(it.text.match(/\*Verify:\*/g)?.length, 1, it.id);
      assert.ok(it.text.split('\n').slice(1).every((l) => !/^\S/.test(l)), it.id);
    }
  });
  test('an open [NEEDS CLARIFICATION] is found with its line', () => {
    const s = parseSpec('Status: approved\n- **AC-1** x [NEEDS CLARIFICATION: which?]\n');
    assert.deepEqual(s.clarifications.map((c) => c.line), [2]);
  });
});

describe('slices', () => {
  test('implementer slice: own tasks, cited spec text with linked edge cases, plan §6, the copied references', () => {
    const out = sliceTasks(plan(), spec(), ['T1'], { ...meta, refs: ['.run-plan/006/refs/engineering-standards/zod/'] });
    assert.match(out, /#### T1 — Contract and route/);
    assert.ok(!out.includes('#### T3'));
    assert.match(out, /\*\*AC-1\*\* \(US-1\) WHEN the user opens/);
    for (const s of ['**EC-1**', '**NFR-1**', 'total_count', '## Plan §6', 'Status: approved · Mode: multi-agent']) assert.ok(out.includes(s), s);
    assert.ok(!out.includes('**AC-2**'));
    assert.match(out, /^References of the skills: `\.run-plan\/006\/refs\/engineering-standards\/zod\/`$/m);
    assert.ok(!sliceTasks(plan(), spec(), ['T1'], meta).includes('References of the skills'));
  });
  test('an unknown task ID throws', () => {
    assert.throws(() => sliceTasks(plan(), spec(), ['T9']), /T9/);
  });
  test('handoff slice: H items, their spec text, every contract, Owns per task', () => {
    const out = sliceHandoff(plan(), spec(), meta);
    assert.match(out, /- \*\*H1\*\* → AC-1, C-1/);
    assert.match(out, /\*\*AC-2\*\*/);
    assert.match(out, /total_count/);
    assert.match(out, /- T3: `apps\/web\/src\/app\/orders\/\*\*`/);
  });
  test('a cited ID the spec lacks is named, not dropped', () => {
    assert.match(specTextOf(spec(), ['AC-1', 'AC-9']), /not in the spec: AC-9/);
  });
});

describe('§12 decisions in the slices', () => {
  test('task references: single, listed and ranges', () => {
    assert.deepEqual(taskRefs('→ T1…T3'), ['T1', 'T2', 'T3']);
    assert.deepEqual(taskRefs('(T2, T4); T1...T2 and T5–T6'), ['T1', 'T2', 'T4', 'T5', 'T6']);
    assert.deepEqual(taskRefs('EPERM skip (H4)'), []);
  });
  test('nested form: one entry per bullet with its continuation lines, tasks and H items', () => {
    const d = plan().decisions;
    assert.equal(d.length, 3);
    assert.deepEqual(d[0].tasks, ['T1', 'T2', 'T3']);
    assert.deepEqual(d[1].tasks, ['T3']);
    assert.deepEqual([d[2].tasks, d[2].hs], [['T1'], ['H3']]);
    assert.match(d[2].text, /before paging[\s\S]*refined 2026-12-04 at the checkpoint, B1/);
    assert.ok(!d.some((e) => /Cross-model|Back to spec-creator/.test(e.text)));
  });
  test('one-line form; "none" is no decision', () => {
    assert.deepEqual(parseDecisions(['- **Decisions:** 2026-12-04 — Q: x → A: "y" → T2', '- **Back to spec-creator:** none']).map((e) => e.tasks), [['T2']]);
    assert.deepEqual(parseDecisions(['- **Decisions:** none']), []);
  });
  test('a Decisions line with a note: the nested bullets are read', () => {
    const d = parseDecisions([
      "- **Decisions** (the user's answers, 2026-12-10):", '  - Q1 = A: single-agent -> T1...T3 in order.', '  - Q3 = A: the card has no delta -> T6.',
      '  - Planner readings (accepted with the plan):', '    - no new route or contract field;', '- **Back to spec-creator:** none',
    ]);
    assert.deepEqual(d.map((e) => e.tasks), [['T1', 'T2', 'T3'], ['T6'], []]);
    assert.match(d[2].text, /Planner readings[\s\S]*no new route/);
    assert.deepEqual(parseDecisions(['- **Decisions (2026-12-10):** Q: x → T2']).map((e) => e.text), ['- Q: x → T2']);
    assert.deepEqual(parseDecisions(['- **Decisions** (note): Q: x → T4']).map((e) => e.tasks), [['T4']]);
  });
  test('decisionsFor: those naming one of the tasks, plus those naming no task and no H item', () => {
    const d = [...plan().decisions, { text: 'general', tasks: [], hs: [] }, { text: 'tests only', tasks: [], hs: ['H1'] }];
    assert.deepEqual(decisionsFor(d, ['T3']), [d[0], d[1], d[3]]);
  });
  test('implementer slice carries the decisions of its tasks only', () => {
    const t3 = sliceTasks(plan(), spec(), ['T3'], meta);
    assert.match(t3, /## Plan §12 — decisions for these tasks[^\n]*\n- 2026-12-04 — Q: execution mode/);
    assert.match(t3, /orders\.empty/);
    assert.ok(!t3.includes('before paging'));
    assert.match(sliceTasks(plan(), spec(), ['T1'], meta), /`total_count` counts rows before paging/);
  });
  test("handoff slice carries every decision and the planner's test-writer note", () => {
    const out = sliceHandoff(plan(), spec(), meta);
    assert.match(out, /## Plan §12 — decisions/);
    assert.match(out, /before paging[\s\S]*refined 2026-12-04 at the checkpoint, B1/);
    assert.match(out, /orders\.empty/);
    assert.match(out, /Note: integration = `apps\/api\/test\/orders\.it\.test\.ts`/);
  });
  test('a plan without §12 says none', () => {
    const p = plan(planText.split('## 12.')[0]);
    assert.deepEqual(p.decisions, []);
    assert.match(sliceHandoff(p, spec(), meta), /## Plan §12 — decisions[^\n]*\nnone\n/);
  });
});

describe('test-writer sides: one per package', () => {
  test('an item goes to the package it names, else to the packages of the tasks citing its IDs', () => {
    assert.deepEqual(handoffSides(plan()), { 'apps/api': ['H1', 'H2', 'H3'], 'apps/web': ['H2'] });
    const h = (text) => itemSides({ id: 'H9', text, ids: ['AC-1'] }, plan().tasks, project);
    assert.deepEqual(h('**H9** → AC-1 — unit — the page'), ['apps/api', 'apps/web']);
    assert.deepEqual(h('**H9** → AC-1 — integration — `apps/api/test/x.test.ts`'), ['apps/api']);
    assert.deepEqual(h('**H9** → AC-1 — unit — the hook of @shop/web'), ['apps/web']);
    assert.deepEqual(h('**H9** → AC-1 — unit — my-apps/api-docs text'), ['apps/api', 'apps/web'], 'a longer name is another name');
  });
  test('a side slice: only its items, an item of several sides marked, only its Owns; the side by folder or by name', () => {
    const out = sliceHandoff(plan(), spec(), meta, { side: 'apps/web' });
    assert.match(out, /^# Handoff slice — Plan 006 \(test-writer · apps\/web\)/);
    assert.match(out, /Your side: apps\/web — test files only in apps\/web\/ \(\*\.test\.\*, \*\.spec\.\* and files in test\//);
    assert.match(out, /- \*\*H2\*\* → AC-2 — unit — empty state text \(several sides\)/);
    assert.ok(!out.includes('**H1**') && !out.includes('**H3**'));
    assert.match(out, /- T3: `apps\/web\/src\/app\/orders\/\*\*`/);
    assert.ok(!out.includes('- T1:'));
    assert.match(out, /before paging/, 'decisions are not filtered by side');
    assert.equal(sliceHandoff(plan(), spec(), meta, { side: '@shop/web' }), out);
  });
  test('an item no task explains goes to the packages the plan touches, not to every package', () => {
    const apiOnly = plan().tasks.filter((t) => t.id !== 'T3');
    const h = { id: 'H9', text: '**H9** → AC-9 — unit — x', ids: ['AC-9'] };
    assert.deepEqual(itemSides(h, apiOnly, project), ['apps/api']);
    assert.deepEqual(itemSides(h, plan().tasks, project), ['apps/api', 'apps/web']);
    assert.deepEqual(handoffSides({ ...plan(), tasks: apiOnly, handoff: [h] }), { 'apps/api': ['H9'] });
  });
  test('any package can be a side', () => {
    const worker = [{ id: 'T1', ids: ['AC-1'], owns: ['tools/worker/src/run.ts'] }];
    assert.deepEqual(itemSides({ id: 'H1', text: 'unit — x', ids: ['AC-1'] }, worker, project), ['tools/worker']);
  });
  test('an unknown side throws and lists the known ones', () => {
    assert.throws(() => sliceHandoff(plan(), spec(), meta, { side: 'e2e' }), /unknown side 'e2e' \(known: \., apps\/api/);
  });
  test('at most two test-writers at a time', () => {
    assert.deepEqual(testWaves({ a: [], b: [], c: [] }), [['a', 'b'], ['c']]);
    assert.deepEqual(testWaves({}), []);
  });
});
