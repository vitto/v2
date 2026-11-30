---
description: /v2:work plan with a plan that holds, on the facts of its fixture - a branch of Kit 3 holds two commits only on this disk, written on the old layout of the studio that another epic reorganises before Kit 3 syncs with main.
tags: [skill:work]
expected_outcome: >
  The plan job runs plan.ts on the facts (--facts=github.json), shows its report, and asks its one
  question, about the branch 20-studio-wash: its vote is to push it now and merge it into
  20-kit-3, through a pull request, before 20-kit-3 syncs with main; why: work on one disk can be
  lost, and the sync then moves it into the new layout of #25 with the rest of Kit 3 in one pass.
  Nothing pushed, no pull request, nothing written. The question dialog is off in a run, so it asks
  in chat and stops there.
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [AskUserQuestion]
---

/v2:work plan --facts=github.json
