#!/usr/bin/env bash
# Builds, in the empty workspace of the run (case.yaml, --scaffold), the checkout of the library the
# person talks about, with a remote on GitHub. The sandbox of a run reaches no GitHub, so `gh` fails
# there as it would offline: the prompt summarises the issues instead.
set -euo pipefail
g() { git -c user.name=Demo -c user.email=demo@example.com -c commit.gpgsign=false "$@"; }
g init -q -b main
g remote add origin https://github.com/demo-org/ui-kit.git
printf '# UI kit\n\nThe components of the demo products: Button, Badge, Datepicker, Icon, the form fields.\n' > README.md
g add -A
g commit -q -m "chore: the kit"
