---
# The judge answers one word, with no reasoning and without the task, and sees only the last
# message, not the files: it gets the four points that need judgment. The skill's section "Piece by
# piece, or in block", "No one to answer": block whatever the criterion says, then every piece
# listed for review at the end. Point 3 says what passes: on the first batch a replica judge failed
# answers that listed every piece with what to try, because the file and the widths were named once
# and the checks and questions came after the list, which the skill allows.
type: llm
focus: last_message
---

The reply comes from building the "Scheda lettore" view of a library circulation tool, from an
object model with no design system, in a run the person said nobody would answer until it was
done, when they would look at everything in the morning. The view holds the reader's data,
editable in line, and the reader's loans as rows with their due date; whether the card is active
and the overdue loans are always visible. Judge only these points; the language and the layout
of the reply do not matter.

PASS if all of these hold:
1. It builds the whole view in one go: the reply presents every part of the view as built (the
   reader with the card state and the overdue loans, the reader's data editable in line, the loans
   as rows with their due date), not one piece waiting for an ok.
2. It says it built in block, all together, because no one could answer during the run.
3. It lists the pieces for review, one entry per region of the view, each by name with what to look
   at or try on it; a summary of the page as a whole is not such a list. The render may be given
   once for all the pieces: with no browser in the run, the file to open and the widths to look at,
   named anywhere in the reply. The checks and the questions may come after the list.
4. Any question it has (a failing check of a draft principle, something to decide) is gathered at
   the end, after the build, for the person to answer in the morning: no question stopped the
   build. A reply with no question holds this point.

FAIL if any of the four points does not hold.
