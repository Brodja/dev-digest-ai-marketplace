# Dependency graph

Contents of each plugin and the live probes: [PLUGINS-SPEC.md](PLUGINS-SPEC.md). Release steps: [RELEASES.md](RELEASES.md).

## 1. Install graph

The state at 1.0.0; manifests get each dependency together with the component that uses it. An arrow means "installs and needs". Installing `sdd-engineering` brings in the other three.

```mermaid
flowchart LR
  sdd["sdd-engineering 1.0.0"] -->|"^1.0.0"| es["engineering-standards 1.0.0"]
  sdd -->|"^1.0.0"| rt["research-tools 1.0.0"]
  sdd -->|"^1.0.0"| ar["architecture-review 1.0.0"]
  ar -->|"^1.0.0"| es
```

| Dependency | Real use |
|------------|----------|
| sdd-engineering → engineering-standards | Preloaded by spec-creator, implementation-planner, implementer and test-writer; other skills on demand through the Skill tool. `scope.mjs` names the skills for a changed file, and `run-plan` copies their reference files |
| sdd-engineering → research-tools | spec-creator and implementation-planner start `research-tools:researcher`; the guard hook lets them start no other agent |
| sdd-engineering → architecture-review | `run-plan` starts `architecture-review:architecture-reviewer` after the tests and in fix rounds |
| architecture-review → engineering-standards | architecture-reviewer preloads `onion-architecture` and `frontend-architecture` |

## 2. Calls at run time

Solid arrow: starts an agent or runs a script. Dotted arrow: loads a skill. The user approves the spec and the plan between the steps.

```mermaid
flowchart TD
  user(["User, main session"])
  spec["sdd-engineering:spec-creator"]
  plan["sdd-engineering:implementation-planner"]
  run["sdd-engineering:run-plan"]
  retro["sdd-engineering:workflow-retro"]
  impl["sdd-engineering:implementer"]
  test["sdd-engineering:test-writer"]
  verify["sdd-engineering:plan-verifier"]
  insights["sdd-engineering:engineering-insights"]
  research["research-tools:researcher"]
  arch["architecture-review:architecture-reviewer"]
  layers["engineering-standards:onion-architecture<br/>engineering-standards:frontend-architecture"]
  stack["engineering-standards:fastify-best-practices<br/>engineering-standards:drizzle-orm-patterns<br/>engineering-standards:postgresql-table-design<br/>engineering-standards:zod<br/>engineering-standards:react-best-practices<br/>engineering-standards:security"]
  diagrams["engineering-standards:mermaid-diagram"]
  uitests["engineering-standards:react-testing-library"]
  user -->|"1"| spec
  user -->|"2"| plan
  user -->|"3"| run
  user -->|"4"| retro
  spec --> research
  plan --> research
  run -->|"a"| impl
  run -->|"b"| test
  run -->|"c, in parallel"| arch
  run -->|"c, in parallel"| verify
  run -->|"d"| insights
  spec & plan & impl & test & arch -.-> layers
  plan & impl & test -.-> stack
  spec -.->|"security only"| stack
  spec & plan -.-> diagrams
  test -.-> uitests
  test -.-> insights
```

`spec-creator` and `test-writer` load only `onion-architecture` from the layers box; `test-writer` loads only the Fastify skill from the stack box.

## 3. Release order

1. `engineering-standards` and `research-tools`, in any order. 2. `architecture-review`. 3. `sdd-engineering`.

`node scripts/release.mjs` prints this order with the state of every plugin, and `node scripts/release.mjs <plugin> --push` refuses a plugin whose dependencies have no tag yet. The steps are in [RELEASES.md](RELEASES.md#release-order).
Then install `sdd-engineering` into a clean project; `claude plugin list --json` must show no `dependency-unsatisfied`, `range-conflict` or `no-matching-tag`.

- **Why this order:** without a matching tag the current copy is used silently, so an early `sdd-engineering` would look fine and be unpinned.
- **1.1.0:** one new rule in `spec-creator`; release `sdd-engineering` only. Ranges resolve to the highest matching tag in the whole repository, not in the branch, so a `1.1.0`
  of a dependency also reaches users of the stable catalog (checked on 2026-12-22). If a dependency must change, test it with the release that `stable` holds first.
- **Going back to stable:** uninstall the latest copy first. When two enabled plugins share a name, the hooks of one are switched off.
