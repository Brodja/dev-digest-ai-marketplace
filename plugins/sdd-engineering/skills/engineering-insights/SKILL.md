---
name: engineering-insights
description: "Reads and appends to the INSIGHTS.md logs of a repository; any folder with an INSIGHTS.md is a log. Use in a repository that already has such a file: at the start of a coding, debugging or review task, to read the logs of the folders involved; and again when the task is done, before the final report, to append new dated insights with file:line evidence: non-obvious dependencies, fixes (cause → solution), measured facts (numbers, timings, tokens, test results) and surprising findings in the code. Also on /sdd-engineering:engineering-insights, 'capture learnings', 'what did we learn'. Not for a repository without an INSIGHTS.md and not for a question about code."
argument-hint: "[folder]"
---

# Engineering insights

A folder keeps a short, append-only log of what a future agent could not see by reading the code: its `INSIGHTS.md`.
Any folder of the repository may have one, usually each package and the root.
This skill reads them before the work and adds to them after it. Its instructions hold for the whole task, not only the moment it loads.

## Which log

| Work touches | Log |
|---|---|
| Files of a package or a folder | The nearest `INSIGHTS.md` in a folder above them |
| Several packages | Each of their logs |
| Files of the root only (CI, compose files, scripts) | The log of the package whose behaviour it changes, else `INSIGHTS.md` of the root |

Find them with Glob `**/INSIGHTS.md`. No log above the touched files → there is nothing to read and nothing to append: do not create one, name
the insights in your final report instead. The user decides whether to start a log (an empty `INSIGHTS.md` with a heading is enough).
If invoked with an argument (`/sdd-engineering:engineering-insights packages/api`), use only that folder.

## 1. Start — as soon as the task is known

1. Pick the log(s) from the task and from the files you expect to touch or explain.
2. Read each chosen INSIGHTS.md in full.
3. Say in one line which entries apply to this task, or that none do — proof the log was read.
4. Treat entries as strong hints, not facts: before relying on one, check that its `path:line` still shows what the entry says.

## 2. During work — notice, don't write yet

Keep a running list of candidates and capture the evidence when you see it (`path:line`, the command and its output, the number) — it is hard to reconstruct later.

- `dependency` — a non-obvious link: changing A breaks or requires B; hidden ordering, env var, cross-package coupling.
- `fix` — a bug you fixed or worked around, as symptom — cause → fix.
- `measured` — a number you actually measured: time, tokens, cost, test counts, sizes — with the conditions (command, OS, model).
- `oddity` — code that does something other than its name, comment or docs suggest; a trap; dead or duplicated logic.

When the user corrects your approach, that correction is a prime candidate.

## 3. End — before the final report

Run this step on every task; writing is conditional.

1. **Filter.** Keep a candidate only if all hold:
   - a competent agent reading the code at that spot would not see it within a few minutes;
   - it changes what a future agent does, or saves it 5+ minutes;
   - it is specific to this repo, not general TypeScript/React/SQL knowledge;
   - it is not already in the `CLAUDE.md`, `AGENTS.md`, `README.md` or `docs/` of that folder or of the root;
   - you can cite a `path:line` you opened and checked in this task.

   Usually 0–3 entries per task; more than 5 means you are writing a diary.
2. **Dedupe.** Re-read the target INSIGHTS.md now — another session may have written to it. Skip a candidate an existing entry already covers, even in other words. If your finding corrects an older entry, append a new one starting with `supersedes YYYY-MM-DD:` — never edit the old line.
3. **Append** each entry with the helper. Never use Write or Edit on INSIGHTS.md.

   ```sh
   bash "${CLAUDE_SKILL_DIR}/scripts/append-insight.sh" <folder> <category> "<insight>" "<path:line>[, <path:line>…]"
   ```

   `<folder>` is the folder of the log, `.` for the root. The script adds today's date, checks that every `path:line` exists, refuses evidence that is already logged verbatim (exit 3), and only ever appends. If it rejects an entry (exit 2), fix the entry — don't work around the script.
4. **Report.** In the final message list the appended lines, or say `engineering-insights: nothing new`. A human spot-checks them. If a log has grown past ~100 entries, say it needs a consolidation pass — that is not this skill's job.

## Entry format

`- YYYY-MM-DD · category · insight · path:line`

- One line. Paths relative to the root of the repository with `/`; ranges `path:12-30`; several refs comma-separated.
- Name the symbol (function, constant, component) in the insight so the entry survives line drift.
- Write it to be acted on cold: what is true, why it matters, what to do about it.
- English. No secrets, tokens or personal data.

Good:

- `- 2026-11-21 · dependency · OrderEvents keeps its stream only in memory: after a restart the events of earlier imports are gone and imports still 'running' are set to failed by reapStaleImports on boot — read GET /imports/:id, not the stream · src/imports/events.ts:19, src/main.ts:82`
- `- 2026-11-21 · fix · the migrate script silently did nothing on Windows: the entry-point check built a file URL by hand (backslashes, drive letter, %20) → compare import.meta.url with pathToFileURL(process.argv[1]).href · src/db/migrate.ts:38`
- `- 2026-11-21 · oddity · The stored order total is not the one the client sends: totalOf recomputes it from the lines, so a change of the request alone changes nothing · src/orders/total.ts:27`

Bad — don't write:

- `Imports are tricky` — vague, no action, no evidence.
- `the API needs a running database` — already in the README.
- `Added a badge to the order header` — a changelog line; git log already has it.
- `measured · tests pass` — no number, no conditions.
