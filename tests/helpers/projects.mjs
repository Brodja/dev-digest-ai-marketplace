// Whole projects for the tests of the run-plan command lines, each with a short plan of its own.
import assert from 'node:assert/strict';
import { installed, makeProject } from './project.mjs';

export const PREFLIGHT = 'skills/run-plan/scripts/preflight.mjs';
export const SLICE = 'skills/run-plan/scripts/slice.mjs';
export const CHECKS = 'skills/run-plan/scripts/checks.mjs';
export const PLAN = 'docs/plans/001-totals.md';

const spec = `# Spec: Totals
Spec ID: SPEC-2026-12-20-totals
Status: approved

## Acceptance criteria (EARS)
- **AC-1** (US-1) WHEN an order is opened, the system shall show its total.
  *Verify:* unit — sum of the lines
- **AC-2** (US-1) WHILE an order is empty, the system shall show 0.
  *Verify:* unit — empty order
`;
/** A plan: `tasks` are [id, group, owns], `s9` and `handoff` the lines of the sections. */
const planOf = ({ tasks = [['T1', null, 'src/orders/']], s9 = [], handoff = ['- test-writer: **H1** → AC-1 — unit — the total'], status = 'approved' }) => `# Plan 001 — Totals
Status: ${status} · Date: 2026-12-21 · Mode: ${tasks.some((t) => t[1]) ? 'multi-agent' : 'single-agent'} · Branch: feat/totals
Spec: SPEC-2026-12-20-totals · Path: [docs/specs/2026-12-20-totals.md](../specs/2026-12-20-totals.md) · Spec status at planning: approved (2026-12-20)

## 6. Contracts & data
none

## 8. Tasks
${tasks.map(([id, group, owns, acs = 'AC-1, AC-2']) => `${group ? `### Implementer ${group} — part\n` : ''}#### ${id} — Part ${id}
- **AC:** ${acs}
- **Owns:** \`${owns}\`
- **Depends on:** —
- **Skills:** engineering-standards:onion-architecture, zod, engineering-standards:none-such
- **Acceptance:** - [ ] it works
- **Verify:** \`git status --short\`
`).join('\n')}
## 9. Verification
${s9.join('\n')}

## 10. Handoff
${handoff.join('\n')}

## 12. Decisions and recommendations
- **Decisions:** none

## 13. Traceability
| ID | Tasks | Tests / checks | Commit |
|----|-------|----------------|--------|
| AC-1 | T1 | H1 | — |
| AC-2 | T1 | H1 | — |
`;
export const docs = (plan) => ({ [PLAN]: planOf(plan), 'docs/specs/2026-12-20-totals.md': spec });

/** A: one NestJS package on Jest without a single test, `lint` with --fix, `test:e2e` with a config that does not exist. */
export const nest = (plan = {}, more = {}) => makeProject({
  'package.json': {
    name: 'order-api', version: '1.0.0', dependencies: { '@nestjs/core': '1' }, devDependencies: { jest: '1', typescript: '1' }, jest: { rootDir: 'src' },
    scripts: { build: 'nest build', start: 'nest start', format: 'prettier --write "src/**/*.ts"', lint: 'eslint "{src,test}/**/*.ts" --fix', test: 'jest', 'test:watch': 'jest --watch', 'test:e2e': 'jest --config ./test/jest-e2e.json' },
  },
  'package-lock.json': '{}\n', 'tsconfig.json': '{}\n', 'src/orders/total.ts': 'export const total = 0;\n', ...docs(plan), ...installed(['jest', 'typescript']), ...more,
});

export const member = (name, deps = {}) => ({ name, version: '1.0.0', scripts: { typecheck: 'tsc --noEmit', test: 'vitest run' }, dependencies: deps });
/** B: a pnpm workspace on Vitest: api (one of its tests fails) and web, both using core. */
export const shop = (plan = {}, more = {}) => makeProject({
  'package.json': { name: 'shop', private: true, version: '1.0.0' }, 'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n", 'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'packages/api/package.json': member('@shop/api', { '@shop/core': 'workspace:*' }), 'packages/api/src/orders.ts': 'export {};\n', 'packages/api/src/orders.test.ts': "import './orders';\n// pass: lists orders\n",
  'packages/api/src/mail.test.ts': '// fail: sends a mail\n', 'packages/web/package.json': member('@shop/web', { '@shop/core': 'workspace:*' }), 'packages/web/src/page.ts': 'export {};\n', 'packages/web/src/page.test.ts': "import './page';\n// pass: shows orders\n",
  'packages/core/package.json': member('@shop/core'), 'packages/core/src/sum.ts': 'export {};\n', 'packages/core/src/sum.test.ts': "import './sum';\n// pass: adds\n",
  ...docs({ tasks: [['T1', 'A', 'packages/api/src/orders.ts', 'AC-1'], ['T2', 'B', 'packages/web/src/**', 'AC-2']], s9: ['- `pnpm -r test`'], handoff: ['- test-writer: **H1** → AC-1 — unit — api; **H2** → AC-2 — unit — web'], ...plan }),
  ...installed(['vitest', 'typescript']), ...more,
});
/** Run preflight, expect OK, return the state it wrote. */
export const start = async (p, args = []) => { const r = await p.start(PREFLIGHT, [PLAN, ...args]); assert.equal(r.status, 0, r.all); return p.json('.run-plan/001/state.json'); };
export const checks = (p, cmd, args = [], opts) => p.start(CHECKS, [cmd, '--plan', PLAN, ...args], opts);
export const clean = (p) => assert.equal(p.git('status', '--porcelain'), '', 'the run changed the project');

