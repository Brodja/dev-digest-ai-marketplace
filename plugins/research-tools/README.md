# research-tools

A read-only agent that answers one concrete question about the repository or the public web and returns a report with evidence.

> **Status: in development, not released.** The agent is here and can be tried from a clone of the repository; there is no version tag yet. One eval is in `evals/`. [How to run them](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/CONTRIBUTING.md#evals).

## What it does

`researcher` reads the instructions of the repository (`CLAUDE.md`, `AGENTS.md`, `README.md`), finds its way around, and answers with:

- conclusions, each linked to evidence: `path:line` with an excerpt, or a page with a link and a date;
- inferences, kept apart from facts;
- a list of what it did not find and where it looked.

If the question is too vague, it returns up to four clarifying questions instead of a report. The report is written in the language of the question.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install research-tools@dev-digest-ai-marketplace --scope project
```

Before the release, from a clone: `claude --plugin-dir ./plugins/research-tools`.

## Examples

```text
@agent-research-tools:researcher Which modules read the webhook secret, and what do the provider docs say about rotating it?
@agent-research-tools:researcher Where is the order total calculated, and which tests cover it?
@agent-research-tools:researcher What changed in the validation API between the version we use and the latest one?
```

Claude also starts the agent by itself for questions of this kind.

## Dependencies

None.

## Permissions

| Tool | Why |
|------|-----|
| Read, Glob, Grep | Read the repository |
| WebSearch, WebFetch | Read public pages; Claude Code asks for permission as usual |

It has no Write, Edit or shell, starts no other agents or skills, and does not open `.env*` files or files that look like credentials. It writes nothing: the report is its answer.

## Limits

- One question per run, at most 5 web searches and 8 pages.
- No git history: it reads the working tree and gives you the `git` command for the rest.
- Runs on the `sonnet` model; the caller may choose another one.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
