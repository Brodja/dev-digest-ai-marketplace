# Enforcement — an example dependency-cruiser gate

A gate turns the dependency rule into a failing command. [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) reads the imports of the source files and compares them with rules. The config next to this file, [depcruise.config.example.cjs](depcruise.config.example.cjs), is a starting point that **the user copies into the project**; it is not run from the plugin folder.

Ask before you add it: it brings a development dependency, a script and possibly a CI step. It gets its own commit.

## Set it up

1. Install the tool with the package manager of the project, as a development dependency.
2. Copy the config to the root of the backend as `.dependency-cruiser.cjs`. The extension `.cjs` works for both module types.
3. Edit the two blocks at the top: `RINGS` (which paths are which ring in this project) and the package lists. The rules below them normally stay as they are.
4. Run it, and read the report:

   ```bash
   npx depcruise src --config .dependency-cruiser.cjs
   # readable report: add --output-type err-long
   ```

5. Prove that every rule fires (see the last section). Then add a script to `package.json` and a CI step.

It exits non-zero only on an `error`.

## Rules in the example

| Rule | Severity | Meaning | Clean fix of a violation |
|------|----------|---------|--------------------------|
| `core-is-pure` | error | Core: no database, file system, sockets, SDK or outer ring | Pass the value in, or put the call behind a port |
| `ports-are-abstract` | error | Ports: only types and schemas | Replace the library type with one of our own; convert it in the adapter |
| `application-depends-on-ports` | error | Services never import infrastructure, transport or an I/O package | Inject the port |
| `transport-is-thin` | error | Routes and controllers never import infrastructure | Call the service |
| `infrastructure-points-inward` | error | Adapters and repositories never import services or routes | Move the shared constant or type inward |
| `db-confined-to-repositories` | error | Only infrastructure imports the database folder and the ORM | Move the query into a repository |
| `module-files-avoid-infrastructure` | warn | Helper files of a module that belong to no ring do not import infrastructure either | Move the pure part inward, the rest into an adapter |
| `no-cross-module-internals` | warn | A module reaches another one through its published `index.ts` or shared code | Export it, or bind it in the composition root |
| `no-circular` | warn | No import cycles | Extract the shared type; inject only the ports that are needed |

## Introducing it into existing code

- The first run usually finds old violations. Write the numbers down (date, version of the tool, errors, warnings) and set the rules that already have violations to `warn`. A rule without violations is an `error` from the first day.
- **Ratchet.** When the backlog of a `warn` rule reaches zero, promote that rule to `error` in the same change. When you remove an exception in code, delete its `pathNot` in the same change too. A lenient rule that outlives its cause quietly reopens the boundary.
- **Exceptions** are narrow and visible: one `pathNot` with the exact file and a comment that says why. Example: a legacy report module that still queries the database directly is excluded from `db-confined-to-repositories` until it gets a repository.
- For a change set, only violations on imports that the change added count as new. Old ones in the same file are reported separately.

## How the patterns work (read before editing rules)

- Rules match **resolved** paths: `src/orders/...`, `node_modules/drizzle-orm/index.cjs`, a bare package name when it could not be resolved (not installed, or an ESM-only exports map), and `fs` for core modules (`node:fs` imports resolve to `fs`).
- So match packages with `(^|node_modules/)name(/|$)` (the `pkg()` helper) and Node I/O with `^(node:)?fs(/|$)`. Never use `^fastify` or `^node:fs`: they match nothing.
- Keep `node_modules` in `doNotFollow` only. Putting it in `exclude` drops every edge to a package, and the package rules go silent.
- `$1` in `to.path`/`to.pathNot` refers to the capture group in `from.path` (used by `no-cross-module-internals`).
- `tsPreCompilationDeps: true` is needed to see `import type`: a library type in a port is a violation although it leaves no trace in the compiled code.
- After editing, prove that a rule fires: add a throwaway file that breaks it, run the gate, delete the file. A green run alone proves nothing.
