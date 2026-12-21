// One invented feature for the run-plan tests: a spec, its plan and the workspace they describe. The two texts follow the
// formats of the spec-creator and implementation-planner agents.
export const PLAN_REL = 'docs/plans/006-order-list.md';
export const SPEC_REL = 'docs/specs/2026-12-04-order-list.md';

export const planText = `# Plan 006 — Order list
Status: approved · Date: 2026-12-04 · Mode: multi-agent · Branch: feat/order-list
Spec: SPEC-2026-12-04-order-list · Path: [docs/specs/2026-12-04-order-list.md](../specs/2026-12-04-order-list.md) · Spec status at planning: approved (2026-12-04)

## 1. Goal
Show the orders of a shop.

## 2. Acceptance criteria (from the spec)
- **AC-1** list orders
- **AC-2** empty state
- **NFR-1** p95 under 200 ms
- **C-1** GET /orders response
- **U-1** order notes from customers

## 6. Contracts & data
- \`Order\` = { id: string, note: string } in \`apps/api/src/orders/contract.ts\` (*new*)

## 8. Tasks

### Implementer A — API
#### T1 — Contract and route
- **Surface:** api · **AC:** AC-1, C-1 (NFR-1)
- **Owns:** \`apps/api/src/orders/\` (*new*), \`apps/api/src/app.ts\`
- **Depends on:** —
- **Skills:** engineering-standards:onion-architecture, \`engineering-standards:fastify-best-practices\`, zod
- **INSIGHTS:** apps/api/INSIGHTS.md 2026-11-21 — the event bus is in memory only
- **Steps:** 1. Add the contract. 2. Add the route.
- **Acceptance:**
  - [ ] GET /orders returns the contract shape
- **Verify:** \`pnpm -C apps/api typecheck\` · \`pnpm -C apps/api exec vitest run test/orders.test.ts\`

#### T2 — Schema
- **Surface:** api · **AC:** AC-2, U-1
- **Owns:** \`apps/api/src/db/schema/orders.ts\`
- **Depends on:** T1
- **Skills:** engineering-standards:drizzle-orm-patterns
- **INSIGHTS:** —
- **Steps:** 1. Edit the schema. 2. \`pnpm -C apps/api db:generate\`.
- **Acceptance:** - [ ] migration generated
- **Verify:** \`pnpm -C apps/api db:generate\`

### Implementer B — web
#### T3 — Order list
- **Surface:** web · **AC:** AC-1, AC-2
- **Owns:** \`apps/web/src/app/orders/**\`
- **Depends on:** —
- **Skills:** engineering-standards:frontend-architecture
- **INSIGHTS:** —
- **Steps:** 1. Page. 2. Empty state.
- **Acceptance:** - [ ] the list renders
- **Verify:** \`pnpm -C apps/web typecheck\`

## 9. Verification
- api: \`pnpm -C apps/api typecheck\` · \`pnpm -C apps/api test\`
- web: \`pnpm -C apps/web typecheck\` · \`pnpm -C apps/web test\`
- manual: open /orders in the browser and take a screenshot
- manual (stack): \`curl -s http://localhost:3001/orders\` returns the seeded rows

## 10. Handoff
- test-writer (integration = \`apps/api/test/orders.it.test.ts\`): **H1** → AC-1, C-1 — integration — GET /orders in \`apps/api\` matches the contract; **H2** → AC-2 — unit — empty state text
- test-writer: **H3** → NFR-1 — integration — p95 under 200 ms
- architecture-reviewer: the route schema
- plan-verifier: the spec (header path), §2 and §13

## 12. Decisions and recommendations
- **Decisions:**
  - 2026-12-04 — Q: execution mode → A: "Multi-agent" → T1…T3
  - 2026-12-04 — Q: empty-state text key → A: "orders.empty" → T3
  - 2026-12-04 — interpretations, no objection: \`total_count\` counts rows before paging (T1); p95 over 50 requests (H3)
    refined 2026-12-04 at the checkpoint, B1
- Cross-model review: none
- **Back to spec-creator:** none

## 13. Traceability
| ID | Tasks | Tests / checks | Commit |
|----|-------|----------------|--------|
| AC-1 | T1, T3 | H1 | — |
`;

export const specText = `# Spec: Order list
Spec ID: SPEC-2026-12-04-order-list
Status: approved
Supersedes: —
Date: 2026-12-04 · Packages: apps/api, apps/web · Sources: brief

## Acceptance criteria (EARS)
- **AC-1** (US-1) WHEN the user opens the orders page, the system shall list every order by number.
  *Verify:* integration — GET /orders returns every seeded order
- **AC-2** (US-1) WHILE no order exists, the system shall show "No orders yet".
  *Verify:* unit — the empty state renders the text
- ~~AC-3~~ removed 2026-12-04 — merged into AC-1

## Edge cases
- **EC-1** a note longer than 200 characters → AC-1
- **EC-2** the database is down → AC-2

## Non-functional requirements
- **NFR-1** performance: GET /orders answers in under 200 ms at p95 for 1 000 orders.
  *Verify:* integration — timing test on a seeded database

## Contracts (data shapes)
| ID | Shape | Surface | Field | Type | Required | Meaning |
|----|-------|---------|-------|------|----------|---------|
| C-1 | orders response | API | orders | Order[] | yes | every order |
| C-1 | orders response | API | total_count | number | yes | count before paging |
| — | OrderRow | internal | id | string | yes | example only |

## Untrusted inputs
- **U-1** order notes — typed by customers — shown as plain text, never as HTML, capped at 200 characters — AC-1

## Open questions
none

## Clarifications
- 2026-12-04 — Q: paging? → A: not now → Non-goal
`;

const pkg = (name, scripts, deps = {}) => ({ name, version: '1.0.0', scripts, dependencies: deps });
export const manifests = {
  '.': { name: 'shop', private: true, scripts: {} },
  'apps/api': pkg('@shop/api', { typecheck: 'tsc --noEmit', test: 'vitest run', 'test:int': 'vitest run --config vitest.int.ts', 'db:generate': 'drizzle-kit generate', deps: 'depcruise src' }, { '@shop/pricing': '*' }),
  'apps/web': pkg('@shop/web', { typecheck: 'tsc --noEmit', lint: 'eslint .', test: 'vitest run', 'test:e2e': 'playwright test' }, { '@shop/pricing': '*' }),
  'libs/pricing': pkg('@shop/pricing', { typecheck: 'tsc --noEmit', test: 'vitest run' }),
  'tools/worker': pkg('@shop/worker', { typecheck: 'tsc --noEmit', test: 'jest' }),
};

/** The same workspace as an object, for tests that touch no disk. */
export const workspace = () => ({
  root: 'no-such-folder', workspaces: true, pnp: false, files: ['apps/api/test/a.test.ts', 'apps/web/src/a.test.tsx'],
  packages: Object.entries(manifests).map(([dir, m]) => ({ dir, manifest: m, name: m.name, scripts: m.scripts, pm: 'pnpm', deps: new Set(Object.keys(m.dependencies ?? {})) })),
});
