---
# The judge answers one word, with no reasoning and without the task, and sees only the last
# message, not the files: it gets the four points that need judgment. The skill's section "Piece by
# piece, or in block": the default with a person there, the line of the modes, a piece shown with
# what to try, the wait for an ok.
type: llm
focus: last_message
---

The reply comes from building the "Scheda lettore" view of a library circulation tool, from an
object model whose design system section says "Nessun design system: HTML e i fogli di stile della
biblioteca". The view holds the reader's data, editable in line, and the reader's loans as rows
with their due date; whether the card is active and the overdue loans are always visible. The
person asked to build it and did not say how. Judge only these points; the language and the
layout of the reply do not matter.

PASS if all of these hold:
1. It says which mode the pieces take and why: piece by piece (one region at a time, each shown to
   the person before the next), because nothing the view uses is proven, as there is no design
   system to prove it. A line before the build or at the top of the reply both count.
2. It presents one piece only as built: one region of the Scheda lettore (for example the header
   with the reader's name and the card state, the reader's data, or the list of loans), with the
   shell of the existing pages if it took that too. It does not present the whole view as done;
   naming the pieces still to build is fine.
3. It shows that piece for the person to look at: a screenshot, a live address, or, when it could
   not render the page, the file to open and the widths to look at; with at least one thing to try
   or to look at on it.
4. It stops for the person: it asks for an ok, or for what is wrong, before building the next
   piece.

FAIL if any of the four points does not hold.
