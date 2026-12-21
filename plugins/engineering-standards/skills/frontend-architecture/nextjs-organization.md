# Next.js App Router — organization

What private folders, route groups, layouts and route handlers *are* is in the documentation of Next.js for the version that the project uses. This file says how to organize code with them. Skip it when the project does not use the App Router.

## Good defaults

- **Private `_components/` per route segment.** A route keeps its UI in `_components/`, which Next never turns into a URL. Nesting is one level inside a component folder (see [component-organization.md](component-organization.md#stop-conditions)).
- **Thin pages.** A page reads the route parameters, gets its data the way the project does it, and composes components. Large markup, calculations and event handlers belong in the components of the route.
- **Page-level files next to `page.tsx`** for helpers, constants and styles that only this page uses.
- **`"use client"` as low as the project's data access allows.** In a project whose data comes from server components, the directive sits on small interactive leaves. In a project whose pages read data through client-side query hooks, a client page is normal. Follow what the project does; don't convert pages as part of a placement change.
- **Layouts for shared chrome.** A shell that several routes share is a layout or a shared component, not a copy in each page. Use whichever the project uses.
- **Texts** go where the project keeps its translations, not into constants files, when it has them.

## Patterns that need a decision first

If the project does not use one of these yet, adding it is an architecture change: propose it, don't slip it in with a feature. If it does, follow its examples.

| Pattern | Ask first | Common alternative |
|---------|-----------|--------------------|
| Route groups `(group)/` | Do several routes need their own layout? | Plain segments |
| Server actions (`"use server"`), `route.ts` handlers | Does the front end already have a separate API? Then this is a second way to the server | A mutation in the data layer |
| `middleware.ts` or `proxy.ts` | Is there a real need before rendering, such as authentication or locale? | A check in the layout or page |
| `src/features/<x>/` | Are features different from routes here? | `app/<route>/_components/` |
| Global `src/hooks/`, `src/utils/` | Is the code used by two features? | The component's `hooks/` and `helpers.ts`, or `lib/<topic>.ts` |
| A second styling system | What does the project use now? | The existing one |

## Signs of a violation

- A `page.tsx` or `layout.tsx` is imported by another file, except by tests.
- A component is imported from the `_components/` folder of an unrelated route.
- A file with `"use client"`, or one that it imports, imports a database client, `fs`, a secret or a module marked `server-only` as a value.
- A folder inside `app/` without an underscore holds only components and has no `page.tsx`: it is not a route, but it looks like one.
