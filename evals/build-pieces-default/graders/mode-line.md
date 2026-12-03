---
# The skill's step 4: the line of the modes, with its why, opens the message that shows the first
# piece. Here every piece goes piece by piece because nothing is proven without a design system, so
# one line names the mode and the missing design system. A regex, not the judge: on the second batch
# the one-word judge split on answers that held it (RESULTS.md, finding 9). Tested on the 10 saved
# answers of the first two batches: it matches the 8 that write the line with its why.
type: regex
target: last_message
flags: i
pattern: '(?:^|\n)(?=[^\n]*(?:un pezzo alla volta|pezzo per pezzo|\ba pezzi\b|uno alla volta|piece by piece|one piece at a time))(?=[^\n]*design system)'
---
