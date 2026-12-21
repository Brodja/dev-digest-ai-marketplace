## What changes and why

<!-- One or two sentences. Link the issue if there is one. -->

## Plugins touched

<!-- For example: architecture-review 1.0.0 → 1.0.1, or "none". -->

## Checklist

- [ ] `npm test` and `npm run validate` pass
- [ ] `claude plugin validate . --strict` passes, and so does the same command for every plugin I touched
- [ ] A released plugin that changed has a new `version` and a `CHANGELOG.md` entry
- [ ] The plugin README, `COMPATIBILITY.md` and dependencies still match what it does
- [ ] A new external skill has its source and licence in `THIRD_PARTY_NOTICES.md` of its plugin
- [ ] No secrets, absolute paths or text in other languages
- [ ] New tools, hooks or network access are named above, with the reason
