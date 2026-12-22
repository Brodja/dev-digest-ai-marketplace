#!/usr/bin/env bash
# Starts in the empty workspace of the run: the project the prompt talks about.
set -euo pipefail
cp -r "$(dirname "${BASH_SOURCE[0]}")/../fixtures/billing-hooks/." .
