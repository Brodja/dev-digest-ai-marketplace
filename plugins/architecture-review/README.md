# architecture-review

A read-only agent that reviews the added lines of a change set: direction of dependencies, contracts, coupling, library types that leak across a boundary, and the rules in your own architecture documents.

> **Status: released.** Versions and what changed in each: [CHANGELOG.md](CHANGELOG.md). Three evals are in `evals/`. [How to run them](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/CONTRIBUTING.md#evals).

## What it does

`architecture-reviewer`:

1. reads the architecture documents of the repository (`CLAUDE.md`, `AGENTS.md`, `docs/`, ADRs, the configuration of a dependency gate). Your rules win over the general ones;
2. decides which layer each changed folder is by what its code does, not by its name;
3. checks the added lines and returns at most 20 one-line findings with `path:line`, the rule and the consequence, or "None".

| Severity | Meaning |
|----------|---------|
| CRITICAL | An item of a short closed list, for example a service that opens the database although your documents require a port. Verdict BLOCKING |
| WARNING | A real problem that does not block |

Without architecture documents it says so, uses the general rules, and reports findings about layers as WARNING at most.

## Install

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install architecture-review@dev-digest-ai-marketplace --scope project
```

The stable channel offers a release that has proved itself, not always the latest: [how to use it](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/docs/RELEASES.md#stable-channel).

To try the plugin from a clone of the repository, load it together with its dependency:

```bash
claude --plugin-dir ./plugins/engineering-standards --plugin-dir ./plugins/architecture-review
```

## Examples

The agent has no shell, so the change set comes with the request: the output of `git diff -U0`, or a list of changed files with the added line ranges. Claude can prepare it:

```text
Run git diff -U0 main and give the whole output to architecture-review:architecture-reviewer.
Review my uncommitted changes with architecture-review:architecture-reviewer.
Re-check findings A1 and A3 of the last architecture review after my fixes.
```

`git diff` does not show new files that git does not know yet. Add them with `git add -N <file>` first, or compare commits.

## Dependencies

`engineering-standards` ^1.0.0: the agent preloads its skills `onion-architecture` and `frontend-architecture`. It is installed automatically.

## Permissions

Read, Glob and Grep only. No shell, no writes, no network, no other agents, no hooks. The report is its answer; nothing is saved.

## Limits

- It reviews added lines. Old problems in the same files are not findings.
- It does not review style, tests, performance or general security, and does not replace a dependency gate such as dependency-cruiser. If you have one, add its output to the request and the report will quote it.
- Use it as a subagent. With `claude --agent architecture-review:architecture-reviewer` the two skills are not preloaded, and the agent has no tool to load them.
- Runs on the `sonnet` model; the caller may choose another one.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
