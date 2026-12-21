---
name: onion-architecture
description: "ALWAYS use when adding, moving or reviewing backend code in a project with onion, hexagonal (ports and adapters), clean or layered architecture: placing a route, controller, service, repository, adapter or port, deciding where a DB query or an external SDK call may live, wiring the composition root, or letting one module use another. Gives the inward-only dependency rule, a step that maps it onto the folders of the project, the signs of a violation, and an example dependency-cruiser gate. Do not add a module, adapter, port or cross-module import, and do not use the database client outside a repository, without this skill. Not for web framework mechanics (Fastify: fastify-best-practices), ORM syntax (Drizzle: drizzle-orm-patterns) or front-end code (frontend-architecture)."
---

# Onion architecture

Business rules sit in the centre, tools sit at the edge, and the code at the edge depends on the centre. This skill gives the rings, tells you how to find them in the project you are in, and lists the signs by which a violation is recognised. Provenance and sources: [README.md](README.md).

## The rule

**Imports point inward.** A file may import a more central ring, never an outer one. Inner rings declare interfaces (ports), outer rings implement them, and the composition root binds the two. It is the only place allowed to know a port and its concrete class at once.

Rings, centre first: **core** → **ports** → **application** → **infrastructure** and **transport**. Core and ports are the centre together: a port uses the types of the core, and core code may call a port that is passed to it. Infrastructure and transport are both outer rings and do not import each other.

| Ring | What lives there | Must NOT import |
|------|------------------|-----------------|
| Core | Business rules, entities, value objects, pure calculation | Database, `fs`, sockets, the web framework, SDKs, any outer ring |
| Ports | Interfaces the application needs from outside, and the data shapes they exchange | Anything concrete. A schema validation library is fine, an SDK or ORM type is not |
| Application | Services and use cases: "when an order is placed, do X, then Y" | Adapters, the database client, ORM and table definitions, SDKs, request and response objects of the web framework |
| Infrastructure | Adapters (one per external tool), repositories, database client and schema | Services, routes and other code of a feature. The ports and core types it implements are allowed |
| Transport | Routes, controllers, resolvers, queue consumers, CLI commands | Adapters, repositories, the database client |
| Composition root | The container, the wiring files, `main` | — (binds everything) |

Per-ring detail, usual folder names and an add-a-dependency recipe: [layer-map.md](layer-map.md). If a linked file cannot be read, this page is enough to place and review code.

## First — map the rings onto this project

1. **Read the project's own rules**: `CLAUDE.md`, `AGENTS.md`, `README.md`, architecture documents, ADRs, and the configuration of a dependency gate if there is one. They win over this skill: when they name other layers or allow an exception, follow them and name the document.
2. **Give every folder you touch a ring by what its code does, not by its name.** `core/`, `lib/`, `infra/` and `shared/` mean different things in different projects. A file that opens a connection or calls an SDK is infrastructure wherever it lies.
3. **No documents?** Derive the map from the neighbouring code, say which map you assumed, and mark it as an assumption.
4. **A ring may be missing.** A small project without ports has made a choice; adding them everywhere is a proposal for its owner, not a finding on an unrelated change. The direction of imports still applies.

## Placing a change — in this order

1. **External call** (HTTP API, payment, mail, storage, LLM, search, queue)? Declare a port named for the need, and put its implementation in an adapter. Consume it through injection, never by calling the SDK from a service or route.
2. **DB query?** Put it in a repository. Only repositories and the database folder import the database client, the ORM and the table definitions.
3. **Orchestration** ("when an order is placed, do X then Y")? Put it in the service or use case of the module that owns the process.
4. **HTTP wiring?** Put it in the route or controller: validate the input, call the service, map the result. No queries, no adapters, no business decisions. A module that only has routes gets a service and a repository before it gets new queries.
5. **Pure business logic** (input → rules → result)? Put it in the core; it reaches the outside world only through a port that is passed to it.
6. **Module A needs module B?** Go through what B publishes (an exported service, a facade, a binding in the composition root) or through a shared module, never through B's internal files.

New external dependency, step by step: [layer-map.md#adding-an-external-dependency](layer-map.md#adding-an-external-dependency).

## Signs of a violation

Check the imports, constructor parameters and signatures of the changed lines against this list.

| Sign in the code | Rule broken | Where it belongs |
|------------------|-------------|------------------|
| A service, use case or core file imports the database client, an ORM or table definitions (`pg`, `drizzle-orm`, `@prisma/client`, `typeorm`, `mongoose`, the project's own `db` folder) | Application and core do no I/O | The query in a repository, reached through a port |
| A service or route imports an SDK or an adapter, or creates one (`new Stripe(...)`, `new S3Client(...)`) | Only the composition root knows the concrete class | An adapter behind a port, injected |
| A constructor parameter or argument has the type of a concrete adapter or client although a port exists | Depend on the port | The type of the port |
| A port or a shared contract uses a type of a library in a parameter, a result or a generic (`Promise<Stripe.Charge>`, `Prisma.OrderWhereInput`, `QueryResult<Row>`), also with `import type` | Ports are abstract | A type of our own; the adapter converts |
| A port is named after a vendor (`StripeGateway` instead of `PaymentGateway`) | Ports are abstract | A name for the need |
| A repository returns a query builder, or an ORM row type goes out in a response or contract | Persistence stays inside | A domain type or a DTO |
| A route or controller contains a query, a transaction or a business decision | Transport is thin | The service |
| An adapter or repository imports a service, a route or another feature | Infrastructure does not know the features | Move the shared constant or type inward |
| An error class of a library is caught or checked outside its adapter | Ports are abstract | The adapter converts it into an error of the application |
| A module imports an internal file of another module (`../../billing/internal/tax`) | Modules meet at published interfaces | Export it from that module, or go through the composition root |
| The container is asked for a dependency at run time outside the composition root (`container.get(...)`, `moduleRef.get(...)` in a service) | The dependency is hidden from the signature | A constructor parameter |
| A dynamic `import()`, a `require` or a type re-export brings in an outer ring | The same direction rule; a gate often misses it | As for a normal import |

**Not a violation:** an adapter that imports a port or a core type (this points inward) · the composition root that imports everything · dependency-injection decorators of the framework (`@Injectable()`, `@Inject()`) in services, unless the project's documents forbid them · validation schemas in contracts · test code that builds adapters or fakes.

## Before finishing — run the gate

If the project has a dependency gate (dependency-cruiser, ESLint boundary rules, Nx tags), run it with the project's own command. Any `error` fails the run and must be fixed. A `warn` is known drift: don't add new ones, and don't "fix" them silently in an unrelated change.

If there is none, go through [the signs above](#signs-of-a-violation) for every changed import and say that no gate exists. This skill has an example that the user can copy and adapt, [depcruise.config.example.cjs](depcruise.config.example.cjs). Offer it; do not install a tool or add a gate as a side effect of another change. Rules, severities and how to prove that a rule fires: [enforcement.md](enforcement.md).
