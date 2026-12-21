# Plugin guidelines

Rules for the contents of a plugin. How to submit a change: [CONTRIBUTING.md](../CONTRIBUTING.md). Rows marked *probed* were checked live with
Claude Code 2.1.333; the evidence is in [PLUGINS-SPEC.md](PLUGINS-SPEC.md#12-live-probes).

## Structure

```text
plugins/<name>/
├── .claude-plugin/plugin.json   # only the manifest goes here
├── agents/<agent>.md
├── skills/<skill>/SKILL.md      # details in skills/<skill>/references/
├── hooks/hooks.json
├── scripts/                     # code shared by the skills and hooks of this plugin
├── evals/<case>/                # prompt.md and graders/
├── README.md
├── CHANGELOG.md
├── COMPATIBILITY.md
└── THIRD_PARTY_NOTICES.md       # only with skills of other authors
```

A plugin works in a project it has never seen. Do not assume folder names, a package manager or commands: read them from the project, and say so when
something is not found.

The `name` of a plugin is permanent: after a rename, existing installations break unless the catalog maps the old name in `renames`. The version lives
only in `plugin.json`, and users get an update only when it changes ([RELEASES.md](RELEASES.md)).

## Paths

| Need | Write | Not |
|------|-------|-----|
| A script of this skill | `${CLAUDE_SKILL_DIR}/scripts/x.mjs` | `.claude/skills/...` |
| A file of this plugin, in a skill, an agent or a hook | `${CLAUDE_PLUGIN_ROOT}/scripts/x.mjs` | `../..`, an absolute path |
| A skill or agent of another plugin | `<plugin>:<component>` | A path: each plugin is copied to its own folder |
| The user's project | Its root from `git rev-parse --show-toplevel` | The location of the script: after installation it is a cache folder |

Claude Code fills in `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` in the text of an agent or a skill and in a hook command. A command run through
the Bash tool does not have them as environment variables, so write the path into the text of the command.

Agents cannot read plugin files silently: the plugin folder is outside the project, so `Read` asks the user, and fails when nobody can answer
(*probed*). Put text that an agent always needs into its prompt or into a skill.

## Agents

- List `tools` explicitly and give the fewest that work. Without the field an agent gets every tool.
- `hooks`, `permissionMode`, `mcpServers` and `initialPrompt` are ignored in a plugin agent. Use `hooks/hooks.json` for a hook.
- Preload a skill with `skills:` and its full name. A name that does not exist is skipped with only a debug-log warning (*probed*).
- Preloading works when the agent runs as a subagent, not when the session is started with `--agent` (*probed*). An agent used both ways also needs
  the `Skill` tool and a first step that loads the listed skills if their text is missing.
- Call another agent by its full name, for example `Agent(<plugin>:<agent>)`.

## Skills

- `description` says what the skill does and when to use it, in at most 1,024 characters. It is in the context of every session, so keep it short.
- Keep `SKILL.md` to the rules and move details to `references/`.
- Do not put `Bash`, `Write` or `Edit` into `allowed-tools`: it removes the user's confirmation. The exception is one script of the plugin:
  `Bash("${CLAUDE_SKILL_DIR}/scripts/x.sh" *)`.
- A skill that starts paid or long work sets `disable-model-invocation: true`, so that only a person can start it.
- Our own skills are listed in `metadata.ownSkills` of the manifest. Every other skill has a notice in `THIRD_PARTY_NOTICES.md` of the same plugin.

## Hooks

A plugin hook runs in **every** session and for **every** agent while the plugin is enabled, not only for ours.

- Look at `agent_type` first. For our agents it is always the full name, `<plugin>:<agent>`; in the main session it is absent (*probed*).
- For anyone else: exit 0, no output. An error before the caller is known is also exit 0, so that our bug never blocks somebody else's work.
- For our agents: exit 2 with a reason to block, also on an internal error.
- A hook may only block. It never returns `allow`, never changes settings and never uses the network.
- Use the exec form, which needs no quoting: `"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/hooks/x.mjs"]`.

## Documents

| File | Must say |
|------|----------|
| `README.md` | What the plugin does, how to install and use it, its dependencies and permissions, where it writes files |
| `CHANGELOG.md` | One section per version: what changed for the user |
| `COMPATIBILITY.md` | Tested versions of Claude Code and Node.js, operating systems, known limits. Write "not checked" instead of guessing |

Describe what is there now. If something is planned, call it planned.

## Evals

`claude plugin validate` checks the form, `claude plugin eval` checks the behaviour. Every agent or skill that starts by itself needs one prompt where
it should start and one where it should not. Evals make paid model calls, so CI does not run them.
