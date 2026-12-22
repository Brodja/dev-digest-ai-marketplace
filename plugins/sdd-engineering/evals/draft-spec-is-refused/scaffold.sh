#!/usr/bin/env bash
# The same project, plus a spec that nobody has approved yet.
set -euo pipefail
here="$(dirname "${BASH_SOURCE[0]}")"
cp -r "$here/../fixtures/lending-api/." .
mkdir -p docs/specs
cp "$here/renew-loan.draft.txt" docs/specs/2026-12-01-renew-loan.md
git init -q -b main
git add -A
git -c user.name=eval -c user.email=eval@example.invalid commit -q -m "lending-api"
