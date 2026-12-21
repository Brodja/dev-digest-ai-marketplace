# frontend-architecture — provenance & sources

Notes for people. The rules that the agent follows are in [SKILL.md](SKILL.md) and its reference files. Changes are listed in the [changelog of the plugin](../../CHANGELOG.md).

- **Scope:** where code lives in a routed React front end, and how to split it. Written with the Next.js App Router in mind; the placement rules work with other routers too.
- **Out of scope:** backend code → `engineering-standards:onion-architecture`.
- **Origin:** ours. The first version came from the material of a course; we rewrote it for one Next.js client, with a precedent from its code for each rule, and then for this plugin: the rules stayed, the precedents were replaced by neutral examples and by the step "map the places onto this project".

## Files

| File | Covers |
|------|--------|
| [SKILL.md](SKILL.md) | The mapping step, the placement table with signs of a wrong place, eight rules |
| [folder-structure.md](folder-structure.md) | The usual folder map, promotion ladder, `helpers.ts` vs `lib/`, naming, drift |
| [component-organization.md](component-organization.md) | Splitting a component, stop conditions, signs of a wrong split |
| [nextjs-organization.md](nextjs-organization.md) | App Router defaults, and patterns that need a decision first |

## Relationship to other skills

| Skill | Owns | This skill defers when… |
|-------|------|-------------------------|
| `engineering-standards:react-best-practices` | Component design, state, hooks, data-fetching correctness, size limits | The question is "is this code right?", not "where does it go?" |
| `engineering-standards:react-testing-library` | How to write component tests | Writing the test |
| `engineering-standards:onion-architecture` | Backend layering and its dependency gate | The code runs on the server and is not part of the UI |

File conventions, server components and data fetching of Next.js are not covered by a skill of this plugin: use the documentation of the installed version.

## Sources

### Colocation
- [Colocation — Kent C. Dodds](https://kentcdodds.com/blog/colocation)
- [State Colocation will make your React app faster — Kent C. Dodds](https://kentcdodds.com/blog/state-colocation-will-make-your-react-app-faster)
- [File Structure — Epic React (Kent C. Dodds)](https://www.epicreact.dev/modules/welcome-to-epic-react-v1/file-structure)
- [Delightful React File/Directory Structure — Josh W. Comeau](https://www.joshwcomeau.com/react/file-structure/) — component folder + `index.ts` re-export
- [React Folder Structure Best Practices — Robin Wieruch](https://www.robinwieruch.de/react-folder-structure/)

### Next.js App Router organization
- [Getting Started: Project Structure — Next.js](https://nextjs.org/docs/app/getting-started/project-structure)
- [Project Organization and File Colocation — Next.js docs](https://nextjs.org/docs/13/app/building-your-application/routing/colocation)
- [Understanding Route Visibility and Colocation — DEV (Bridget Amana)](https://dev.to/bridget_amana/understanding-route-visibility-and-colocation-in-nextjs-app-router-2bni)
- [Next.js Colocation Template](https://github.com/arhamkhnz/next-colocation-template)

### Splitting components and extracting hooks
- [Reusing Logic with Custom Hooks — react.dev](https://react.dev/learn/reusing-logic-with-custom-hooks)
- [Separation of concerns with React hooks — Felix Gerschau](https://felixgerschau.com/react-hooks-separation-of-concerns/)
- [Techniques for decomposing React components — David Tang (DailyJS)](https://medium.com/dailyjs/techniques-for-decomposing-react-components-e8a1081ef5da)
- [7 Architectural Attributes of a Reliable React Component — Dmitri Pavlutin](https://dmitripavlutin.com/7-architectural-attributes-of-a-reliable-react-component/)
