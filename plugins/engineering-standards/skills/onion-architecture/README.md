# onion-architecture — provenance & sources

Notes for people. The rules that the agent follows are in [SKILL.md](SKILL.md) and its reference files. Changes are listed in the [changelog of the plugin](../../CHANGELOG.md).

- **Scope:** the layering of backend code: onion, hexagonal (ports and adapters), clean and similar styles, in any framework. The examples are in TypeScript.
- **Out of scope:** front-end code → `engineering-standards:frontend-architecture`. Fastify mechanics → `engineering-standards:fastify-best-practices`. Drizzle syntax → `engineering-standards:drizzle-orm-patterns`.
- **Origin:** ours. The first version came from the material of a course; we rewrote it for one backend, whose folders and exceptions it described, and then for this plugin: the rules stayed, the facts about that backend were replaced by the step "map the rings onto this project".

## Files

- [SKILL.md](SKILL.md) — the rule, the rings, the mapping step, the placement order, the signs of a violation. Kept short.
- [layer-map.md](layer-map.md) — every ring in detail, usual folder names, a tool → port → adapter table, normal exceptions, and the add-a-dependency recipe.
- [enforcement.md](enforcement.md) — how to introduce a dependency gate, the rules of the example, and how the patterns work.
- [depcruise.config.example.cjs](depcruise.config.example.cjs) — the example gate. The user copies and edits it; the plugin never runs it.

## Reading list

### Onion / Clean architecture
- Jeffrey Palermo — The Onion Architecture, part 1 — https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/
- Jeffrey Palermo — onion-architecture tag (parts 2–4) — https://jeffreypalermo.com/tag/onion-architecture/
- Herberto Graça — Onion Architecture (Software Architecture Chronicles) — https://medium.com/the-software-architecture-chronicles/onion-architecture-79529d127f85
- Robert C. Martin — The Clean Architecture — https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
- Original Palermo example (repo) — https://github.com/Jordiag/Jeffrey-Palermo-Onion-Architecture

### Ports & adapters in Node.js / TypeScript
- Domain-Driven Hexagon (Sairyss) — https://dev.to/sairyss/domain-driven-hexagon-18g5
- Khalil Stemmler — Clean Node.js Architecture — https://khalilstemmler.com/articles/enterprise-typescript-nodejs/clean-nodejs-architecture/
- Hexagonal & Clean Architecture with examples (dyarleniber) — https://dev.to/dyarleniber/hexagonal-architecture-and-clean-architecture-with-examples-48oi
- Ports and Adapters explained with two real codebases (Saad Hasan) — https://saadh393.github.io/blog/adapter-port-architecture-two-cases
- Future-Proof Your Code: Ports & Adapters (Alex Rusin) — https://blog.alexrusin.com/future-proof-your-code-a-guide-to-ports-adapters-hexagonal-architecture/
- tsh.io — Hexagonal architecture overview — https://tsh.io/blog/hexagonal-architecture

### dependency-cruiser
- dependency-cruiser — npm — https://www.npmjs.com/package/dependency-cruiser
- Rules reference (`from`/`to`, `path`/`pathNot`, `$1` group matching) — https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md
- Validate Dependencies According to Clean Architecture (Ken Miyashita) — https://betterprogramming.pub/validate-dependencies-according-to-clean-architecture-743077ea084c
- Avoid Cross Module Dependencies with Dependency Cruiser — https://dev.to/jacobandrewsky/avoid-cross-module-dependencies-with-dependency-cruiser-3b0b
- Dependency Cruiser: Restrict Imports in JavaScript (Atomic Object) — https://spin.atomicobject.com/dependency-cruiser-imports/
- cubic — maintain clean architecture with dependency rules — https://www.cubic.dev/blog/how-to-maintain-clean-architecture-with-dependency-rules-in-your-codebase

### Fastify (layering / encapsulation)
- Fastify — Plugins Guide — https://fastify.dev/docs/latest/Guides/Plugins-Guide/
- Fastify — Encapsulation — https://fastify.dev/docs/latest/Reference/Encapsulation/
- node-fastify-architecture (modular structure) — https://github.com/sujeet-agrahari/node-fastify-architecture

### Repository pattern
- Atomic Repositories in Clean Architecture and TypeScript (Sentry) — https://blog.sentry.io/atomic-repositories-in-clean-architecture-and-typescript/
- cosmicpython — Repository Pattern — https://www.cosmicpython.com/book/chapter_02_repository
- Microsoft Learn — infrastructure persistence layer design — https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/infrastructure-persistence-layer-design
- Repository Pattern in Nest.js with Drizzle ORM — https://medium.com/@vimulatus/repository-pattern-in-nest-js-with-drizzle-orm-e848aa75ecae
