---
description: /v2:work plan in a repository with no plan yet, on the facts of its fixture - the major Kit 3 with parts still open shares 28 files with the epic of the new studio layout, whose pull request into main is ready, beside a fix also ready.
tags: [skill:work]
expected_outcome: >
  The plan job runs plan.ts on the facts (--facts=github.json), shows its report, and asks its one
  question, about Kit 3 (#20) and the studio layout (#25): its vote is that the ready work lands
  first and Kit 3 waits for #25 as a dependency, syncing with main once, after #25 lands; why:
  Kit 3 cannot land yet, the one that lands second takes in what the first changed, the major
  lands last. One question, a way to postpone among the answers. The question dialog is off in a
  run, so it asks in chat and stops there. Nothing is written, on disk or on GitHub.
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [AskUserQuestion]
---

/v2:work plan --facts=github.json
