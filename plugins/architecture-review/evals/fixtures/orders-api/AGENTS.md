# orders-api

Takes orders and charges for them. Fastify, PostgreSQL, Stripe.

## Layers

| Folder | Layer | May import |
|--------|-------|------------|
| `src/core/` | Core: types and pure functions | Nothing |
| `src/ports/` | Ports: interfaces the application needs | `src/core/` only, no library |
| `src/application/` | Use cases | `src/core/`, `src/ports/` |
| `src/infrastructure/` | PostgreSQL, Stripe: classes that implement the ports | Core, ports, libraries |
| `src/http/` | Routes | Application, `zod`, `fastify` |
| `src/main.ts` | Composition root | Everything |

A use case never opens a connection or creates an adapter: it gets a port through its constructor.
