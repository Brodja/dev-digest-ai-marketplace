# lending-api

HTTP API of a small public library: which member borrowed which book, and until when. One package, NestJS, npm. The data lives in memory.

## Layers

| Folder or file | Layer | May import |
|----------------|-------|------------|
| `src/loans/loan.ts` | Core: types and pure functions | Nothing |
| `src/loans/loans.repository.ts`, `src/loans/clock.ts` | Ports | Core |
| `src/loans/loans.service.ts` | Application | Core, ports |
| `src/loans/in-memory-loans.repository.ts`, `src/loans/system-clock.ts` | Infrastructure | Core, ports |
| `src/loans/loans.controller.ts` | Transport | Application, contracts |
| `src/contracts/` | Response and query shapes as Zod schemas | `zod` only |
| `src/app.module.ts` | Composition root: binds a port to its class | Everything |

## Rules

- A response or a query has a Zod schema in `src/contracts/`; the controller parses the query and maps the result to the schema.
- An error response is `{ "error": "<code>", "message": "<text for a person>" }`.
- Dates on the wire are `YYYY-MM-DD`. "Today" comes from the `Clock` port, never from `new Date()` in a service.
- Tests lie next to the code as `*.spec.ts`: the service with an in-memory repository and a fixed clock, a route with `supertest`.

## Commands

- `npm test` — all tests; `npm test -- loans.service` — one file
- `npm run typecheck`

## Do not touch

`package-lock.json`, `dist/`.
