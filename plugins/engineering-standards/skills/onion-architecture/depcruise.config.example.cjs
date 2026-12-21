/**
 * EXAMPLE of an onion gate for dependency-cruiser. Copy it into your project as `.dependency-cruiser.cjs`,
 * edit RINGS and the package lists, and run:
 *   npx depcruise src --config .dependency-cruiser.cjs
 * What the rules mean and how to introduce them: enforcement.md next to this file.
 *
 * Path patterns are matched against RESOLVED paths, which look like `src/orders/...`,
 * `node_modules/drizzle-orm/index.cjs`, a bare package name (when it cannot be resolved) or `fs`
 * (core module; `node:fs` imports resolve to `fs`). So packages are matched with
 * `(^|node_modules/)name(/|$)`, never `^name`, and node_modules must NOT be in `exclude`
 * (that drops the edges).
 */

// ---- 1. EDIT: which paths are which ring. This example assumes one folder per feature:
//
//   src/orders/{domain,ports,application,infrastructure,http}/   src/orders/orders.module.ts (wiring)
//   src/shared/ (common ground)   src/db/ (client, table definitions)   src/main.ts
const RINGS = {
  core: '^src/[^/]+/domain/',
  ports: '^src/[^/]+/ports/',
  application: '^src/[^/]+/application/',
  infrastructure: '^src/[^/]+/infrastructure/',
  transport: '^src/[^/]+/http/',
  db: '^src/db/',
};
const SHARED = '^src/shared/';
/** The composition root: the only files that may import everything. */
const WIRING = ['^src/main\\.ts$', '\\.module\\.ts$'];

// ---- 2. EDIT: npm packages that mean I/O or a framework.
const DATABASE = ['pg', 'postgres', 'mysql2', 'mongoose', 'drizzle-orm', '@prisma/client', 'typeorm', 'knex'];
const SDKS = ['stripe', 'nodemailer', 'ioredis', '@aws-sdk/[^/]+', 'openai', '@anthropic-ai/sdk', 'axios'];
const WEB = ['express', 'fastify', '@fastify/[^/]+', '@nestjs/platform-[^/]+'];

// ---- 3. Rules. They normally stay as they are.
/** Builds a pattern that matches the resolved path of a package. */
const pkg = (names) => `(^|node_modules/)(${names.join('|')})(/|$)`;
const NODE_IO = '^(node:)?(fs|child_process|net|http|https)(/|$)';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'core-is-pure',
      comment: 'The core has no I/O: no database, file system, sockets, SDKs or outer rings. It calls ports that are passed in.',
      severity: 'error',
      from: { path: RINGS.core },
      to: { path: [pkg([...DATABASE, ...SDKS, ...WEB]), NODE_IO, RINGS.application, RINGS.infrastructure, RINGS.transport, RINGS.db] },
    },
    {
      name: 'ports-are-abstract',
      comment: 'Ports hold interfaces and data shapes only. A library type here, even `import type`, ties every caller to that library.',
      severity: 'error',
      from: { path: RINGS.ports },
      to: { path: [pkg([...DATABASE, ...SDKS, ...WEB]), NODE_IO, RINGS.application, RINGS.infrastructure, RINGS.transport, RINGS.db] },
    },
    {
      name: 'application-depends-on-ports',
      comment: 'A service reaches the outside world through an injected port, never by importing an adapter or an SDK.',
      severity: 'error',
      from: { path: RINGS.application },
      to: { path: [pkg([...SDKS, ...WEB]), NODE_IO, RINGS.infrastructure, RINGS.transport] },
    },
    {
      name: 'transport-is-thin',
      comment: 'Routes and controllers call a service; they never import an adapter or a repository.',
      severity: 'error',
      from: { path: RINGS.transport },
      to: { path: [pkg(SDKS), RINGS.infrastructure] },
    },
    {
      name: 'infrastructure-points-inward',
      comment: 'Adapters and repositories implement ports. They do not know services or routes.',
      severity: 'error',
      from: { path: [RINGS.infrastructure, RINGS.db] },
      to: { path: [RINGS.application, RINGS.transport] },
    },
    {
      name: 'db-confined-to-repositories',
      comment: 'Only repositories (infrastructure) and the database folder know the client, the ORM and the tables.',
      severity: 'error',
      from: { path: '^src/', pathNot: [RINGS.infrastructure, RINGS.db, RINGS.core, RINGS.ports, ...WIRING] },
      to: { path: [RINGS.db, pkg(DATABASE)] },
    },
    {
      name: 'module-files-avoid-infrastructure',
      comment: 'Files of a feature outside the ring folders (helpers, constants) should not import infrastructure either.',
      severity: 'warn',
      from: { path: '^src/[^/]+/[^/]+$', pathNot: [SHARED, RINGS.db, ...WIRING] },
      to: { path: RINGS.infrastructure },
    },
    {
      name: 'no-cross-module-internals',
      comment: 'A feature reaches another one through its index.ts, its module file or shared code, never through its inner files.',
      severity: 'warn',
      from: { path: '^src/([^/]+)/' },
      to: {
        path: '^src/[^/]+/',
        pathNot: ['^src/$1/', SHARED, RINGS.db, '^src/[^/]+/index\\.ts$', '^src/[^/]+/[^/]+\\.module\\.ts$'],
      },
    },
    {
      name: 'no-circular',
      comment: 'A cycle means that two files are really one unit, or that a type sits in the wrong ring.',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['(^|/)dist/', '\\.(test|spec)\\.ts$'] },
    tsPreCompilationDeps: true, // without it `import type` is invisible
    tsConfig: { fileName: 'tsconfig.json' },
  },
};
