# workflow-retro — data, metrics, limits

`/sdd-engineering:workflow-retro` looks back at a multi-agent run: what it cost, where agents struggled, what context was
repeated, and 3–5 actions for the next run. The procedure is [SKILL.md](SKILL.md); the script is `scripts/retro.mjs`.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/retro.mjs" --session <id|id-prefix|latest|prev> [--run-plan <NNN>] [--since <ISO>] [--until <ISO>]
node "${CLAUDE_SKILL_DIR}/scripts/retro.mjs" --run-plan <NNN>
```

Other options: `--json`, `--repo <dir>`, `--project-dir <dir>`, `--prices <file>`. Exit 0 = printed · 2 = a usage error, no
git repository, or nothing found. It only reads, with one exception: a project without `docs/retros/ledger.md` gets the
file with its header.

## Data sources

**Default mode — the context.** The completion notice of a background agent carries `subagent_tokens`, `tool_uses` and
`duration_ms`. `subagent_tokens` is **not** the agent's spend: it is the size of its last request. After a resume the notice
covers only the last leg, and the main session's own usage is not in the context at all. So the default mode shows
durations, order, waves, statuses and context sizes, but no spend.

**`deep` — the journals** of Claude Code. Their format is not documented, so reading them is best effort: a record of an
unknown shape is skipped.

| Where | What is used |
|-------|--------------|
| `~/.claude/projects/<slug>/<session>.jsonl` (`<slug>` = the project path with every non-alphanumeric character → `-`; `CLAUDE_CONFIG_DIR` overrides `~/.claude`) | Model and usage of every response, tool calls, tool errors, Agent calls, completion notices, compactions, times |
| `<session>/subagents/agent-<id>.jsonl`, at any depth | The same fields for a subagent |
| `<session>/subagents/agent-<id>.meta.json`, not always written | Agent type and the call that started it |

**The run** — `.run-plan/<NNN>/`: `state.json`, `baseline.json`, `logs/`, `snapshots/` and the *Result* line of `summary.md`
(formats: [run-plan](../run-plan/README.md)), and the spec and plan that `state.json` names.

## How the numbers are made

- **Usage** is counted once per response, although a journal repeats it for every content block.
- **Tokens** = input + output + cache read + cache write.
- **Cost** = usage per model × `scripts/prices.json`: an estimate at list prices with the date in that file. A subscription is
  not billed per token. A model without a price is listed, not guessed.
- **Agent tree:** a subagent belongs to the transcript that holds its Agent call; one without a link is shown with `?`.
- **Time:** wall = first to last record; active = the sum of gaps up to 5 minutes. Agents *span* = the union of their
  intervals, *summed* = the sum of their durations.
- **Waves** = two or more Agent calls in one message. **Fix rounds** = files in `snapshots/`, or messages with Agent calls
  whose brief says `fix round`.
- **Signals per agent:** `Err` = tool errors, hook blocks apart; `Rep` = calls identical to an earlier one of the same agent;
  `Chk ✗` = failed / all shell calls that look like checks; `+n bite` = deliberate red runs of a test-writer, recognised
  from an edit and its reversal around a failed run, or from the words `flip` and `bite`; *Report* = status word, number of
  lines (`!` over 30) and counts of BLOCKED, PARTIAL, MISSING, CRITICAL, WARNING.
- **Repeated brief lines** = lines of 40 characters or more found in two or more briefs. Only their hashes are kept.
- **Shared reads and commands** = the same project file, or the same command, in two or more agents. A path outside the
  project is counted, never named; a command is shown by its first three words.
- **Per-AC cost** divides by the IDs that §13 of the plan cites; without a plan, by those of the spec.

## Ledger

`docs/retros/ledger.md`, one row per retro, newest last:

```markdown
# Workflow retros

One row per retrospective, newest last; earlier rows are never edited. Costs are estimates at list prices.

| Date | Feature / plan | Session | Agents | Tokens (in · out · cache r · cache w) | Est. $ | Wall / active | Fix rounds | Top-3 actions |
|------|----------------|---------|--------|----------------------------------------|--------|---------------|------------|---------------|
```

## Known limits

- A new version of Claude Code may rename fields of the journals. Then `deep` shows less, not wrong numbers.
- The duration of a background agent includes the time it waited for its own children.
- Checks and bite checks are recognised by the text of the command: a check run through a script with another name is not
  counted, and a flip restored in an unusual way counts as a failure.
- Counts of words in reports are counts, not verdicts.
