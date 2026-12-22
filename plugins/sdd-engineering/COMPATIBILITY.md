# Compatibility

| Requirement | Value |
|-------------|-------|
| Claude Code | Checked with 2.1.333. The minimum version was not established; see below what the documentation states |
| Node.js | 20 or later, for the hook and the scripts. The scripts are checked with 20.19 and 24.19, the live run with 24.19 |
| git | Required by the scripts. Checked with 2.52 |
| bash | For `append-insight.sh`; on Windows the one of Git for Windows |
| Operating system | Checked on Windows 11. The tests also run on Linux in CI. macOS was not checked |
| Package managers | npm, yarn and pnpm by lockfile. Checked with a real pnpm 10.33 and npm 11.17; yarn only with a stand-in |
| Test runners | Vitest and Jest failure by failure, others by exit code. Checked with a real Vitest 4.1 and Jest 29 |
| Type check | Checked with a real TypeScript 7.0 and 5.5 |
| Dependencies | `engineering-standards`, `research-tools` and `architecture-review`, all ^1.0.0 |

## What was checked on 2.1.333

On 2026-12-21, with the four plugins installed from a git copy of this marketplace into a small NestJS project (npm, Jest, one test), the agents on the models
of their frontmatter:

| Check | Result |
|-------|--------|
| Installing `sdd-engineering` | Its three dependencies came with it |
| `agent_type` in the hook | `sdd-engineering:<name>` for our agents, as a subagent and with `--agent`; none in the main session |
| The guard | Blocked `git stash` of `implementer`, three calls of `spec-creator` (a file outside `docs/specs/`, `docs/specs/README.md`, the `Explore` agent); let `general-purpose` and `research-tools:researcher` through |
| A subagent reads a reference file of a skill in the plugin cache | Refused without a rule; allowed with `Read(~/.claude/plugins/cache/dev-digest-ai-marketplace/**)` |
| The whole workflow | spec-creator → approval → implementation-planner → approval → `/sdd-engineering:run-plan` → `/sdd-engineering:workflow-retro`, in sessions without a terminal (`claude -p`) |
| A request that is not about a feature ("explain this file", "run the tests") | No agent and no skill of this plugin started |

`implementation-planner` changed after these checks: it now chooses its skills itself. That version was checked on 2026-12-22 with
`claude plugin eval`, which loads the plugins from the folder, not from an installation:

| Check | Result |
|-------|--------|
| The five evals of this plugin | Passed. The fixed scenario passed 3 of 3 times, and once more after the last change of both planning agents |
| `implementation-planner` as a subagent in a NestJS project with zod | Read `package.json`, then loaded `onion-architecture`, `zod` and `security` with the Skill tool, 4 of 4 times |
| Every plan of the scenario | Accepted by the preflight of `run-plan` |

For 1.1.0 `spec-creator` changed, and the guard hook got one question. Checked on 2026-12-22 in the same way, on 2.1.333, one run per case unless a number is given:

| Check | Result |
|-------|--------|
| Six of the seven evals of this plugin | Passed with the released text of the agent, before the hook got its question |
| `untestable-requirement-blocks-the-spec` | With the hook all five runs ended with `Status: draft`, the marker and no plan. By the graders 2 of 3, then 2 of 2 after two of them were replaced by one: they had failed a run in which the session set `approved` for a moment and took it back when the hook kept the marker. Without the hook only 2 of 4: the main session closed the question itself |
| The question of the hook in `claude -p` | The change was refused and Claude got the reason, with `Edit` allowed by a rule and with `acceptEdits`; another edit of the same file went through |
| The same two new evals on 1.0.0 | Both failed, so they do check the new rule |
| A spec with the new table, fully covered | Planned; the preflight of `run-plan` accepted the plan |
| A spec with the new marker, set to `approved` by hand | Refused by the unchanged `implementation-planner` and by the preflight |
| A spec of 1.0.0, without the table | Accepted by the preflight as before (test, no model) |

Not checked for 1.1.0: the new rule with `claude --agent`, where the agent asks a real user, and with a user who answers, drops a requirement or makes it optional;
the question of the hook in a dialog with a person, and in the permission modes `bypassPermissions`, `dontAsk` and `auto`.

Not checked: this version of `implementation-planner` with `claude --agent`, macOS and Linux with real agents, yarn, a workspace with several packages in a
live run, multi-agent mode with real agents, integration tests, `run-plan` with `claude --plugin-dir` instead of an installation.

## Versions in the documentation

The documentation of Claude Code, read on 2026-12-21, states a minimum version for these features that the plugin uses:

| Feature | Version | Source |
|---------|---------|--------|
| Dependencies installed automatically during an update | 2.1.319 | [Dependencies](https://code.claude.com/docs/en/plugins/dependencies) |
| `--plugin-dir` with a folder that holds several plugins | 2.1.265 | [Dependencies](https://code.claude.com/docs/en/plugins/dependencies) |
| `claude plugin eval`, only to run the evals | 2.1.269 | [Plugin evals](https://code.claude.com/docs/en/plugin-evals) |

For the rest (version ranges in `dependencies`, the exec form of a hook, `agent_type` in hook input, `skills:` and `Agent(<name>)` in an agent, the path variables,
`disable-model-invocation`, `claude plugin list --json`) no page gives a version. No feature that the plugin uses is documented as needing a version newer than
2.1.333; the changelog between 2.1.334 and 2.1.344 was not read in full.

## Known limits

- A session started with `--agent` gets no preloaded skills. `spec-creator` loads its two with the Skill tool. `implementation-planner` preloads nothing in any mode
  and loads the skills that fit the project.
- Without the `Read` rule above, every read of a reference file of a skill asks for permission. In `run-plan` the reference files are copied into
  `.run-plan/<NNN>/refs/` instead; this needs an installed plugin, not `--plugin-dir`.
- If `node` cannot be started, the guard is off without a message.
- The question about a requirement without a criterion covers Write, Edit and MultiEdit. A change of the spec through the shell, or a copy of it under a new name, goes
  around it.
- The journals that `workflow-retro deep` reads are internal files of Claude Code: a new version may change them, and the retro then shows less.
