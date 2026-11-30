#!/usr/bin/env bash
# Copies the fixture of this case into the empty workspace of the run (case.yaml, --scaffold):
# github.json, the facts of a repository as scripts/plan.ts --save-facts writes them. The sandbox
# of a run reaches no GitHub, so the case runs the script on them (--facts), as a person offline.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cp -R "$here/fixture/." .
