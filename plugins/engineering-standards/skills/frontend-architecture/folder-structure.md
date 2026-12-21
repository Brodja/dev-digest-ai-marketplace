# Folder structure — map, promotion ladder, naming

The examples use a shop with orders and customers. Replace the folder names with those of the project.

## The usual map

```
src/
├── app/                      # routes; the UI of a feature is colocated with its route
│   ├── layout.tsx  page.tsx
│   ├── orders/   page.tsx  helpers.ts  constants.ts  _components/{OrderRow,FilterBar}/
│   │   └── [id]/ page.tsx  _components/   the parts of one screen, as siblings
│   └── customers/_components/{CustomerCard,CustomerList}/   [id]/_components/CustomerEditor/
├── components/               # pieces shared by 2+ pages
├── lib/                      # API client, hooks/<domain>.ts, providers and contexts, pure topic helpers
└── (design system)           # a package or a folder with generic primitives
```

Draw this map for the project before you place anything: which folder plays which role, and what is missing. A project without the App Router has `pages/`, `routes/` or `screens/` in the role of `app/`; the rules stay the same.

## Promotion ladder

1. Inside the component file.
2. `<Name>/helpers.ts`, `constants.ts`, styles, `hooks/use<Thing>.ts`, `_components/<Child>/`.
3. Flat in the route's `_components/` — the default home of a route's components.
4. The section's `_components/` when two pages of one section share it (a `CustomerCard` used by the list page and the detail page of customers).
5. `src/components/<Name>/` when pages of different sections share it.
6. `src/lib/<topic>.ts` for non-React logic used in 2+ places.

Move one step at a time, and only when a real consumer appears. If the project gives component folders an `index.ts` re-export, keep it, so that a move changes only the import path.

**Demotion is allowed too:** a shared component whose last but one importer has gone belongs to the page that still uses it. Do it as its own change.

## `helpers.ts` vs `lib/` vs design system

- `<Name>/helpers.ts` — pure functions for that component or route. No React, no fetch.
- `src/lib/<topic>.ts` — pure or app-wide code shared across features, plus providers and contexts. It imports neither shared components nor pages.
- The data layer, for example `src/lib/hooks/<domain>.ts` — every hook that reads or changes server data, grouped by domain. Code outside this layer does not use the API client, except for its error type in error checks.
- The design system — generic primitives without business words in their names. An `OrderStatusBadge` never goes there; a `Badge` does.

## Naming

- Component folder and file: PascalCase (`OrderRow/OrderRow.tsx`), unless the project does it differently.
- Hooks: `use<Thing>.ts`, in `<Name>/hooks/` or in the data layer.
- `lib/` files and domain hook files: kebab-case (`date-ranges.ts`, `order-status.ts`).
- Imports leaving the component's own folder: the alias. Check that it is defined for every tool that resolves imports (TypeScript, the bundler, the test runner).

## Drift — don't copy, don't fix in passing

Every older code base has places that break its own rules. Look at the majority, not at the nearest file.

| Drift | How to recognise it | Rule for new code |
|-------|---------------------|-------------------|
| Mixed folder names | A few kebab-case folders among PascalCase ones, or the reverse | The dominant or documented style |
| Deep relative imports | `../../../` although an alias is configured | The alias |
| A shared folder that is not shared | A component in `src/components/` with one importer or none | Promote by the ladder; don't infer "shared" from the location |
| A loose file with several tiny components | `atoms.tsx`, `parts.tsx` in one component folder | Fine for a few tiny pieces; otherwise one folder per child |
| Two ways to call the server | Hooks for most domains, `fetch` in some components | The data layer |

Report drift that you had to touch in one line. Repairing it is a separate change.
