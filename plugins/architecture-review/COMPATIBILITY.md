# Compatibility

| Requirement | Value |
|-------------|-------|
| Claude Code | Checked with 2.1.333. The minimum version is not established yet |
| Node.js | Not needed |
| Operating system | Checked on Windows 11. macOS and Linux are not checked yet |
| Dependencies | `engineering-standards` ^1.0.0 |

## What was checked

On 2026-12-21, in a small NestJS project with unusual folder names, with the agent as a subagent on `sonnet`:

- the text of both preloaded skills is in the transcript of the agent;
- a change with two violations (business logic that imports the database client, a library type in a port): both found, with and without architecture documents in the project;
- a clean change: no findings.

Not checked: large change sets, front-end changes, re-checking earlier findings, input from a workflow script, other models.

## Known limits

- With `claude --agent architecture-review:architecture-reviewer` the skills are not preloaded, and the agent has no tool to load them. Use it as a subagent.
- The caller may shorten or rephrase the report of the agent. Ask for it word for word if you need the exact lines.
