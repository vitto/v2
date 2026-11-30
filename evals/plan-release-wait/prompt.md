---
description: /v2:work plan with a plan that holds, on the facts of its fixture, and the person's own decision in words - the major Kit 3 waits for two epics of Kit 2, justified by adoption, not by code.
tags: [skill:work]
expected_outcome: >
  The plan job runs plan.ts on the facts (--facts=github.json); its report has no question. It
  records the person's decision as a wait of the kind release, not dependency: #20 waits for #27
  and #29 because the people who just adopted Kit 2 should see its gains first; a row of
  Relations with that reason, a decision, the steps that move, and the "blocked by" of #20 on
  #27 and #29 proposed for GitHub. It asks for the yes before writing anything, on disk or on
  GitHub.
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [AskUserQuestion]
---

/v2:work plan --facts=github.json Kit 3 deve aspettare #27 e #29: chi ha appena adottato Kit 2 deve vedere prima cosa guadagna nella 2.x, prima che un major chieda a ogni prodotto di passare il codemod.
