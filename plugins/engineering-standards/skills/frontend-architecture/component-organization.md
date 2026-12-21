# Component organization — splitting a component

*When* to split (container vs presentational, size, one component per file, state colocation, data fetching in hooks) is covered by `engineering-standards:react-best-practices`. This file covers only *where the pieces go*.

## Steps

1. **Server data out of the client component.** Don't call `fetch` or the API client there: add or extend a hook or function in the data layer of the project. In a server component follow what the project does. After a mutation, refresh the same data that the reading code uses (with a query library: invalidate the same query key).
2. **Sub-UI → a child folder.** An inner section goes to `<Parent>/_components/<Child>/`. The parent imports `./_components/<Child>`. Example: an `OrderDrawer` with the children `ItemsSection`, `PaymentSection` and `HistorySection`.
3. **A standalone piece → a route sibling.** If the extracted piece makes sense alone (it renders one entity, could be tested alone), make it a sibling among the route's components instead, even when it has one importer today. Example: `ShipmentCard` next to `ShipmentsTab`.
4. **Pure logic → `helpers.ts`, values → `constants.ts`, styles → the form the project uses**, in the same folder, with the test next to them if the project colocates tests.
5. **Stateful logic reused by the parent's children → `<Parent>/hooks/use<Thing>.ts`.** Logic used once can stay in the component.
6. **Second page needs it → promote** (ladder in [folder-structure.md](folder-structure.md#promotion-ladder)) and switch its importers to the alias.

## Stop conditions

- Nested `_components` go **one level deep** inside a component folder. If a child needs its own children, make it a route sibling (step 3).
- Don't create a folder for a piece that only forwards props. Keep it in the parent file.
- Don't split a large file as a drive-by. Split it when the task touches it, or propose it separately.

## Signs of a wrong split

- The child takes most of the parent's state and setters as props: the state belongs in a hook, or the pieces are one component.
- A child imports from its parent's file: a cycle. Move the shared type or constant to its own file in the parent's folder.
- Two siblings import each other's internal files: the shared part belongs one step higher.
- The new shared component has a prop per page (`isOrdersPage`, `forCustomer`): it is two components.
