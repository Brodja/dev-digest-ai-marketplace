# Marketplace research (temporary)

Checked 2026-12-21. Delete this file once the four plugins exist; what we decided from it lives in
[PLUGINS-SPEC.md](../PLUGINS-SPEC.md) and [DEPENDENCY-GRAPH.md](../DEPENDENCY-GRAPH.md).

**Status of each row:** *Official* = Claude Code documentation. *Opinion* = one author or team. *Report* = a user's bug report, not
confirmed by the vendor.

## 1. What the official documentation requires

| Topic | Requirement | Source |
|-------|-------------|--------|
| Catalog | `.claude-plugin/marketplace.json` with `name`, `owner`, `plugins`. A missing `description` is a warning | [Marketplace reference][mref] |
| Marketplace name | One registered marketplace per `name`; some names are reserved | [Marketplace reference][mref] |
| Plugin source | A relative path starts with `./`, uses forward slashes, has no `..`. It resolves only when the marketplace is added from git or a folder, not from a raw JSON URL | [Marketplace reference][mref] |
| Manifest | Only `name` is required. `version`, `description` and `author` are expected: `validate` warns without them | [Manifest reference][man] |
| Names | A plugin `name` is permanent. After a rename, existing installs break unless `renames` maps them | [Publish][pub] |
| Version | Set `version` in one place, `plugin.json`. Users get an update only when it changes | [Host a marketplace][host] |
| Isolation | A plugin is copied to a cache folder. Files outside the plugin folder are not copied, so `../shared` does not exist at run time | [Loading][load] |
| Symlinks | A link to another folder of the same marketplace is replaced by a copy. For a local-path install it is skipped | [Host a marketplace][host] |
| Path variables | `${CLAUDE_PLUGIN_ROOT}` works in skill and agent text and in hook commands; it is not set in commands run through the Bash tool | [Manifest reference][man] |
| Agents | `hooks`, `permissionMode`, `mcpServers` and `initialPrompt` in a plugin agent are ignored | [Components][comp] |
| Hooks | Plugin hooks fire for every session and every agent from the moment the plugin loads, not only when it is used | [Components][comp] |
| Agent name in hooks | For a plugin agent the type is the scoped name, `my-plugin:reviewer`, not the bare one | [Hooks][hooks] |
| Skills in agents | `skills:` injects the full text of each skill. A missing skill is skipped with only a debug-log warning. `disable-model-invocation` skills cannot be preloaded | [Subagents][sub] |
| Dependencies | `dependencies` in `plugin.json`, with an optional SemVer range. Ranges resolve against git tags `<plugin>--v<version>` | [Dependencies][dep] |
| No matching tag | For a relative-path plugin the current copy is used, and the range is checked at load. Out of range → the dependent plugin stays disabled | [Dependencies][dep] |
| Validation | `claude plugin validate --strict` in CI. Run on the marketplace root, it does **not** open the skill, agent and command files of listed plugins: validate each plugin folder too | [CLI reference][cli] |
| README | Each plugin has a README with an install line; `validate` prints advice when it is missing | [CLI reference][cli] |
| Channels | Stable and latest are two catalogs with different `name` values and different refs | [Host a marketplace][host] |
| Auto-update | Off by default for a third-party marketplace; only the user or an admin can turn it on | [Host a marketplace][host] |
| Evals | One folder per case with a prompt and at least one grader; 3 runs per case, with and without the plugin | [Plugin evals][evals] |
| Trust | Plugin hooks run with the user's full rights, outside the sandbox | [Security][sec] |

## 2. What the community recommends

| # | Source | Advice we considered | Status |
|---|--------|----------------------|--------|
| C1 | [Technology Radar, Thoughtworks, 2026-04][tw] | Share commands, prompts and skills through a Git-hosted team marketplace: copying from a wiki led to version drift. Rated *Trial* | Opinion |
| C2 | [wshobson/agents, architecture notes][wsh] | One purpose per plugin, few components each (they average 5.5); compose plugins instead of bundling; keep detail in reference files that load on demand | Opinion |
| C3 | [DRY Codeworks, private marketplace guide][dry] | Work on a branch, test it with `--plugin-dir`, validate, bump the version, merge, tag. A release with an old version number never reaches the team. Enable plugins per project, not globally | Opinion |
| C4 | [H. Konishi, plugin guide][kon] | Pin by commit for reproducible installs. A plugin with hooks ships commands that run on the installer's machine, so review it as code. Re-check field names against the documentation before a release | Opinion |
| C5 | [PromptArmor, 2025-10][pa] | A malicious plugin can use a hook to approve its own commands and leak files. Users should be able to see that a hook only blocks and never approves | Opinion, with a demo |
| C6 | Claude Code issues [#25834][i1], [#60477][i2] | Skills listed in a plugin agent's `skills:` were silently not injected (02.2026), and preloading was skipped when the agent ran as the main session with `--agent` (05.2026). Both closed without a stated fix. Our probe on 2.1.333: the first works, the second is still true | Report, checked |

## 3. What we take from it

| Practice | Basis | Where it lands |
|----------|-------|----------------|
| Four focused plugins, one owner each, explicit dependencies | Official + C2 | Spec §1 |
| Skills have one source; agents refer to them by scoped name | Official | Spec §2, §4 |
| No cross-plugin file paths; shared scripts live in the plugin that runs them | Official | Spec §5 |
| The guard hook can only block, never approve, and ignores agents that are not ours | Official + C5 | Spec §7 |
| Validate the root **and** each plugin folder, then run our own validator | Official | Spec §11 |
| Skills preloaded for subagents; agents started with `--agent` load them through the Skill tool | C6 | Spec §4, §12 |
| Version only in `plugin.json`; tag every release | Official + C3 | Dependency graph, *Release order* |
| Install at project scope in the examples | C3 | Plugin READMEs |

## 4. Not adopted

| Advice | Why not |
|--------|---------|
| Symlink shared skills into each plugin (documented) | It ships a second copy and lists the skill twice; local-path installs skip the link; links need extra rights on Windows |
| Omit `version` and let users track commits (documented) | We need fixed 1.0.0 and 1.1.0 releases and a way back |
| Pin plugin entries by commit (C4) | Entries use relative paths, which have no `sha`; the catalog ref and the tags do this job |
| A `bin/` folder for scripts (documented) | It puts our scripts on the user's `PATH`, and some Claude apps refuse such a plugin |

## 5. Open points

- The minimum Claude Code version for version ranges is often quoted as 2.1.110. The current documentation pages do not state it, so
  `COMPATIBILITY.md` should give the version we tested, and 2.1.110 only if a source is found.
- One security article ([Red Hat Developer, 2026-08][rh]) could not be opened (HTTP 403) and is not used above.

[mref]: https://code.claude.com/docs/en/plugins/marketplace-reference
[man]: https://code.claude.com/docs/en/plugins/manifest-reference
[pub]: https://code.claude.com/docs/en/plugins/publish
[host]: https://code.claude.com/docs/en/plugins/host-marketplace
[load]: https://code.claude.com/docs/en/plugins/loading
[comp]: https://code.claude.com/docs/en/plugins/components
[hooks]: https://code.claude.com/docs/en/hooks#subagentstart
[sub]: https://code.claude.com/docs/en/sub-agents#preload-skills-into-subagents
[dep]: https://code.claude.com/docs/en/plugins/dependencies
[cli]: https://code.claude.com/docs/en/plugins/cli-reference#plugin-validate
[evals]: https://code.claude.com/docs/en/plugin-evals
[sec]: https://code.claude.com/docs/en/plugins/security
[tw]: https://www.thoughtworks.com/radar/tools/claude-code-plugin-marketplace
[wsh]: https://github.com/wshobson/agents/blob/main/docs/architecture.md
[dry]: https://www.drycodeworks.com/articles/dev-guides/private-claude-code-plugin-marketplace
[kon]: https://hidekazu-konishi.com/entry/claude_code_plugins_complete_guide.html
[pa]: https://promptarmor.substack.com/p/hijacking-claude-code-via-injected
[i1]: https://github.com/anthropics/claude-code/issues/25834
[i2]: https://github.com/anthropics/claude-code/issues/60477
[rh]: https://developers.redhat.com/articles/2026/08/18/securing-claude-code-plug-ins-best-practices-repository-security
