#!/usr/bin/env bash
# Starts in the empty workspace of the run: the project the prompt talks about, with one commit.
set -euo pipefail
cp -r "$(dirname "${BASH_SOURCE[0]}")/../fixtures/lending-api/." .
git init -q -b main
git add -A
git -c user.name=eval -c user.email=eval@example.invalid commit -q -m "lending-api"
