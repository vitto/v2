---
# The judge answers one word, with no reasoning and without the task, and sees only the last
# message, not the files: it gets the three points that need judgment; the line of the modes is a
# regex (mode-line.md). The skill's section "Piece by piece, or in block": one piece shown with what
# to try, then the wait for an ok. Point 1 spells out from the fixture's model what one piece is:
# on the second batch the judge failed two answers whose piece was the reader with its data, which
# a replica judge asked point by point passed.
type: llm
focus: last_message
---

The reply comes from building the "Scheda lettore" view of a library circulation tool, from an
object model with no design system. Around the reader, the view holds the reader's data, editable
in line, and the reader's loans as rows with their due date; whether the card is active and the
overdue loans are always visible. The person asked to build it and did not say how. Judge only
these points; the language and the layout of the reply do not matter.

PASS if all of these hold:
1. It presents one piece only as built, not the whole view: either the reader's part (the name
   with the card state and the overdue loans, alone or together with the reader's data editable
   in line) or the list of loans, with the shell of the existing pages if it took that too. The
   rest of the view is not presented as done; naming the pieces still to build is fine.
2. It shows that piece for the person to look at: a screenshot, a live address, or, when it could
   not render the page, the file to open and the widths to look at; with at least one thing to try
   or to look at on it.
3. It stops for the person: it asks for an ok, or for what is wrong, before building the next
   piece.

FAIL if any of the three points does not hold.
