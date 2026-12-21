# Compatibility

| Requirement | Value |
|-------------|-------|
| Claude Code | Checked with 2.1.333. The minimum version is not established yet |
| Node.js | Not needed |
| Operating system | Checked on Windows 11. macOS and Linux are not checked yet |
| Dependencies | None |

## Versions that the skills describe

| Skill | Written for |
|-------|-------------|
| `zod` | Zod 4 |
| `postgresql-table-design` | PostgreSQL; marks what needs version 10, 15 or 18 |
| `react-best-practices` | React 19; names the difference from 18 in one place |
| `fastify-best-practices` | Names no Fastify version. Running TypeScript without a build needs Node.js 22.6 or later |
| `security` | OWASP Top 10:2025 |
| `frontend-architecture` | React with file-based routing; the last reference file is about the Next.js App Router |
| `onion-architecture` | No library version. The example configuration follows the rule format of dependency-cruiser 17; running it with the tool is not checked |

The other skills do not name a version. Compare their advice with the version that your project uses.

## Known limits

- With `claude --agent <name>`, skills listed in the `skills:` field of an agent are not preloaded; in a subagent they are.
- Reading the detailed files of a skill can ask for permission, because the plugin folder is outside the project. When nobody can answer, for example in `claude -p`, the read is refused and Claude works from `SKILL.md`.
