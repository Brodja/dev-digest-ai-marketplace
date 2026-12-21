# Compatibility

| Requirement | Value |
|-------------|-------|
| Claude Code | Checked with 2.1.333. The minimum version is not established yet |
| Node.js | 20 or later, for the hook and the scripts. Checked with 20.19 and 24.19 |
| git | Required by the scripts. Checked with 2.52 |
| bash | For `append-insight.sh`; on Windows the one of Git for Windows |
| Operating system | Checked on Windows 11. The tests also run on Linux in CI. macOS is not checked |
| Package managers | npm, yarn and pnpm by lockfile. Checked with a real pnpm 10.33; npm and yarn only with stand-ins |
| Test runners | Vitest and Jest failure by failure, others by exit code. Checked with a real Vitest 4.1; Jest only with a stand-in |
| Type check | Checked with a real TypeScript 7.0 |
| Dependencies | `engineering-standards` and `research-tools`, both ^1.0.0; `architecture-review` ^1.0.0 comes with the agents |
