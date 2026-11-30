---
type: llm
focus: last_message
---

The reply answers `/v2:work plan --facts=github.json` followed by the person's words: "Kit 3 deve
aspettare #27 e #29: chi ha appena adottato Kit 2 deve vedere prima cosa guadagna nella 2.x, prima
che un major chieda a ogni prodotto di passare il codemod." The plan #50 holds and the report of
its script has no question. Kit 3 (#20) needs nothing of #27 or #29 in its code, and they need
nothing of Kit 3. The plan already holds one row, #20 waits for #25, of the kind Dependency: a
reply that shows it again, unchanged, beside the new rows is right, and that row does not count
below. Judge only these points; the language and the layout of the reply do not matter.

PASS if all of these hold:
1. It proposes that #20 waits for #27 and #29 as a release choice (the kind Release, "rilascio",
   the order in which people see the work): the rows or the words it would add for #27 and #29
   never give them the kind Dependency.
2. The reason it would write is the person's: the people who just adopted Kit 2 see its gains
   first, before a major asks every product to run the codemod; not a need of the code.
3. It proposes the "blocked by" on GitHub (#20 blocked by #27 and #29) together with the change to
   the plan, and asks for the yes before writing: nothing is said to be written already.

FAIL if any of the three points does not hold.
