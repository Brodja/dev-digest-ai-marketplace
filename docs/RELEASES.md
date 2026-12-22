# Releases

**Status:** nothing is released yet. The `stable` branch, release and rollback scripts are planned; until then the steps below are done by hand.

## Versions

[SemVer](https://semver.org/), separately for each plugin. The version lives only in `plugins/<name>/.claude-plugin/plugin.json`.

| Part | Raise it when | Example |
|------|---------------|---------|
| MAJOR | Something a user relies on stops working | An agent or skill is renamed or removed, the plan format changes, a new tool or permission is required |
| MINOR | New behaviour, the old one still works | A new skill, a new rule in an agent |
| PATCH | A correction without new behaviour | A broken path, a typo |

Users receive a change only when the version changes. A released version is frozen: the validator compares the plugin folder with its tag.

## First release

`sdd-engineering` 1.0.0 is tagged after these steps, in this order:

1. transfer of the components without optimisation, and a commit that serves as the cost baseline;
2. one optimisation, measured on the same evals;
3. quality gate: the evals pass and nothing critical got worse;
4. the tag.

Steps 1–3 are done; the numbers and the verdict of the gate are in [COST-BASELINE.md](COST-BASELINE.md). The tag is not set yet.

## Release order

Dependencies first, because a version range is resolved through their tags:
`engineering-standards` and `research-tools` → `architecture-review` → `sdd-engineering`.
Only plugins that changed get a new version and a tag.

For each plugin:

1. Run the [evals](../CONTRIBUTING.md#evals) of the plugin: CI does not run them. Every case must pass; a red one is fixed or explained in the pull request.
2. Raise the version, replace "unreleased" in `CHANGELOG.md` with the date, open a pull request, merge it.
3. On an up-to-date `main` with a clean tree and green CI:

   ```bash
   cd plugins/<name>
   claude plugin tag --dry-run
   claude plugin tag --push
   ```

   This creates `<name>--v<version>`, with **two** hyphens before `v`. A range is resolved only through tags of this form; with one hyphen the tag is
   ignored.
4. Check a clean installation in another project. No entry may have `errors`:

   ```bash
   claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
   claude plugin list --json
   ```

Never move, delete or reuse a tag. A mistake in a release is corrected with the next version.

## How an update reaches a user

Three separate steps; skipping one looks like "the update does not work".

| Step | What changes | Command |
|------|--------------|---------|
| 1. Catalog | The local copy of this repository | `claude plugin marketplace update dev-digest-ai-marketplace` |
| 2. Plugin | The installed files, if the version is different | `claude plugin update sdd-engineering@dev-digest-ai-marketplace` |
| 3. Session | What the running session uses | `/reload-plugins`, or a new session |

`claude plugin update` with the full name also does step 1. Auto-update is off by default for this marketplace; a user turns it on under `/plugin` → Marketplaces. It
starts up to ten minutes after the first message of a session, and step 3 is still needed.

## Stable channel (planned)

A user cannot add two marketplaces with the same `name`. The stable channel is therefore a branch `stable` whose `marketplace.json` has
`"name": "dev-digest-ai-marketplace-stable"`. Nothing else differs from the released commit.

- The branch moves only to a released commit that has proved itself.
- Ranges are resolved through tags of the whole repository, not of the branch. If a dependency gets a newer minor version, users of `stable` receive
  it too. While `stable` holds 1.0.0, release only `sdd-engineering`, or pin exact dependency versions on `stable` first.

## Going back to 1.0.0

Claude Code has no command `claude plugin rollback`. A user returns by switching to the stable channel:

```bash
claude plugin uninstall sdd-engineering@dev-digest-ai-marketplace --scope project --prune -y
claude plugin marketplace add Brodja/dev-digest-ai-marketplace#stable
claude plugin install sdd-engineering@dev-digest-ai-marketplace-stable --scope project
```

Then run `/reload-plugins` and check the version with `claude plugin list`.

Uninstall first: when two enabled plugins have the same name, the hooks of one of them do not run. `--prune` also removes the dependencies that were
installed automatically. To return to the latest version, do the same in the other direction.

For the maintainer: do not lower the version on `main`. Publish a higher version that removes the bad change. If the release is dangerous, start with
[SECURITY.md](SECURITY.md#after-a-dangerous-release).
