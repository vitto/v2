---
description: /v2:work plan with a plan that holds, on the facts of its fixture - an epic opened after the last run, the search page, waits for nothing, shares no file, and has no place in the plan.
tags: [skill:work]
expected_outcome: >
  The plan job runs plan.ts on the facts (--facts=github.json), shows its report, and asks its one
  question: where to place the new epic #33. Its vote places it by its relations and its lane, in
  the current phase or in parallel since it waits for nothing, never at the end of the sequence or
  after Kit 3 just because it is new; why: the order comes from the relations, not from when work
  arrives. It asks nothing about the decisions already in the plan, and writes nothing before the
  answer. The question dialog is off in a run, so it asks in chat and stops there.
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [AskUserQuestion]
---

/v2:work plan --facts=github.json
