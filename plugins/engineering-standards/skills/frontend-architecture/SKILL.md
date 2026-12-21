---
name: frontend-architecture
description: "ALWAYS use when creating, moving, renaming, splitting or reviewing files of a React front end (Next.js App Router or another routed app): deciding where a component, hook, helper, constant, style or type goes, when a piece that belongs to one page moves to the shared components, where server calls live, which way imports may point, and how to name a new folder. Gives placement rules, a step that maps them onto the folders of the project, and the signs of a violation. Do not add or move front-end files, create a folder or split a component without this skill. Not for hook or state correctness (react-best-practices), writing tests (react-testing-library), Next.js mechanics (its documentation) or backend code (onion-architecture)."
---

# Frontend architecture

This skill decides **where code lives** in a React front end and how to split it. It does not judge whether a component is written well: that is `engineering-standards:react-best-practices`. Provenance and sources: [README.md](README.md).

## First — map the places onto this project

1. **Read the project's own rules**: `CLAUDE.md`, `AGENTS.md`, `README.md`, the documents about the front end. They win over this skill: when they name another place or allow an exception, follow them and name the document.
2. **Find the folder for each role** in the table below by looking at what is there: where routes live, where shared components live, where hooks that call the server live, which styling and import alias are used. The names in the table are the usual ones, not a requirement.
3. **No documents?** Take the dominant convention of the existing code, say which one you assumed, and mark it as an assumption. Two examples of an old pattern next to twenty of a newer one are drift, not a convention.
4. **Do not add a missing folder** only because the table names it.

## Where does it go?

| Code | Place | Wrong place, and how to see it |
|------|-------|--------------------------------|
| A screen's UI; the page file stays thin | A folder of the route, for example `app/<route>/_components/<Name>/` | The page file holds large markup, or the UI of one screen lies in the shared components |
| A route's component, even with one importer | Flat among that route's components | A deep nest of folders in which each has one importer |
| An inner section, meaningless outside its parent | `<Parent>/_components/<Child>/` | A sibling or a shared component that only makes sense inside one parent |
| Used by 2+ pages of one section | The components folder of that section | A copy in each page |
| Used by 2+ pages | The shared components, for example `src/components/<Name>/` | One route imports from the private folder of another route |
| Server read or mutation | The data layer of the project: a hook or function per domain over one API client | `fetch`, `axios` or the API client called inside a client component |
| Component-local React logic | `<Name>/hooks/use<Thing>.ts` | A global hook with one importer |
| Pure logic of one component | `<Name>/helpers.ts` | Calculations inside JSX, or a global utility with one importer |
| Pure logic used in 2+ places | `src/lib/<topic>.ts` | The same function copied, or a shared component that exports helpers |
| Helpers, constants, styles of a page | Next to the page file | In a global folder |
| App-wide context or provider | `src/lib/` or the providers folder of the project | Inside one route while other routes import it |
| Generic UI primitive (button, input, dialog) | The design system or UI package of the project | A second button written in app code |

## Rules

1. **Direction:** `pages and routes → shared components → lib (hooks, helpers, API client) → design system and vendor code`. `lib` never imports components or pages, shared components never import from a route folder, and one route never imports from the private folder of another.
2. **Colocate first.** Move a piece out of its route only when a *second page* imports it, and no higher than needed.
3. **One way to the server.** Client components read and write server data only through the data layer of the project. A server component may fetch directly when the project does it that way. After a mutation, the code that reads the same data is refreshed through the same layer.
4. **New folders and files follow the dominant naming** of the project; without one, PascalCase for component folders and kebab-case for `lib/` files. Don't copy legacy names, and don't rename them in passing.
5. **Imports that leave the component's own folder use the path alias** when the project has one (`paths` in `tsconfig.json`), never `../../../`.
6. **Don't slip in a new structural pattern with a feature.** A first `features/` folder, a global `utils/`, route groups, server actions, route handlers or a second styling system in a project that has none is an architecture change: propose it separately.
7. **Browser code does not import server code as a value.** A module that uses the database, Node built-ins or a secret may be used in client code only through `import type`. Type checks and unit tests often stay green while the build or the page breaks, or the secret ends up in the bundle.
8. **Moving a file does not change where data is fetched.** Turning a client page into a server component, or the other way round, is a separate decision.

## Reference files — read the one that matches the task

- The usual folder map, the promotion ladder, `helpers` vs `lib`, naming, drift → [folder-structure.md](folder-structure.md)
- Splitting a large component, step by step → [component-organization.md](component-organization.md)
- Next.js App Router: private folders, page-level files, patterns that need a decision → [nextjs-organization.md](nextjs-organization.md)

If a linked file cannot be read, this page is enough to place and review code.
