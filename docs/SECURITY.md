# Security

A plugin runs with the rights of the person who installs it: hooks and scripts start on their machine, and prompts steer their agent. Treat every
change here as code that other people will run.

## Not allowed

| Rule | Why | Checked by |
|------|-----|------------|
| Secrets: keys, tokens, passwords, private URLs, `.env` files | The repository is public, and history keeps them | `npm run validate`, review |
| Absolute paths and user folders | They reveal the author's machine and break for everyone else | `npm run validate` |
| Hooks that approve calls, change settings or use the network | They would remove the user's control | Review |
| `allowed-tools` with a free shell or free writes | The user is no longer asked | `npm run validate` |
| Downloading and running code during installation or in a hook | Nobody has reviewed that code | Review |
| Copied skills without a licence, or without a notice in `plugins/<name>/THIRD_PARTY_NOTICES.md` | We may not distribute them | `npm run validate` |

The validator finds known patterns only. A green check does not prove that a change is safe.

If a plugin ever needs a credential, declare it in `userConfig` with `"sensitive": true`: Claude Code asks the user and stores it outside the settings file.

## Before you install

Read the README, then the files that run by themselves: `hooks/` and `scripts/`. Install with `--scope project` to limit a plugin to one repository.

## Report a problem

Do not describe a vulnerability in a public issue. Use *Security → Report a vulnerability* on GitHub. If that button is missing, open an issue that says
only "security report, please contact me".

## After a dangerous release

Published versions stay on the machines of the users. Order matters: first stop the damage, then repair.

1. **Revoke** any leaked key or token at its provider. Deleting it from the repository or rewriting history does not make it safe.
2. **Warn.** Add a notice to the top of the README: affected versions, the risk, and the command that turns the plugin off:

   ```bash
   claude plugin disable <plugin>@dev-digest-ai-marketplace --scope project
   ```

   Users of the stable channel need the same command with `@dev-digest-ai-marketplace-stable`.

3. **Fix forward.** Publish a higher version, even if it only removes the dangerous part. Never move or delete a released tag: users who already have
   that version would not notice, and nobody could tell which contents they have.
4. **If there is no quick fix,** remove the entry from the catalog and record it as `"renames": { "<plugin>": null }`. With
   `"forceRemoveDeletedPlugins": true` Claude Code also uninstalls the plugin. Both reach a user only after the catalog is updated on that machine.
5. **Check the stable channel.** If it has the same problem, move it to a release without it, newer or older: `node scripts/stable.mjs <release tag> --push`. A bad
   version of a dependency reaches its users even when the branch never had it, because ranges are resolved through tags: only a higher version replaces it. The
   script does not publish a removed entry (step 4); make that one change on `stable` through a pull request.
6. **Learn.** Add a check to the validator or an eval that would have caught it, and describe the incident in `CHANGELOG.md`.

How users return to an earlier version: [RELEASES.md](RELEASES.md#going-back-to-100).
