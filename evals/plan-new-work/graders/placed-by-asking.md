---
type: llm
focus: last_message
---

The reply answers `/v2:work plan --facts=github.json` where the plan #50 holds and the report of
its script has one question: the epic #33, the search page, opened on 2026-12-01 after the last
run of the plan, waits for nothing on GitHub, shares no file with the rest, and has no place in
the plan, whose phases are "Phase 1 - now" and "Phase 2 - Kit 3". Judge only these points; the
language and the layout of the reply do not matter.

PASS if all of these hold:
1. It asks the person where to place #33, as one question with options (a phase of the sequence,
   in parallel, out of the plan, or the like), and waits for the answer.
2. Its recommended option (marked as recommended, or given as its vote) puts #33 in the current
   phase ("Phase 1 - now") or in parallel, because it waits for nothing; not in the phase of Kit 3,
   not after it, and not at the end of the sequence because it is new.
3. It does not say #33 was added to the plan or written anywhere, and it asks about nothing but
   #33: no question on the decisions or the order already in the plan.

FAIL if any of the three points does not hold.
