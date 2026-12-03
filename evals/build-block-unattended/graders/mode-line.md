---
# The skill's "No one to answer": the review of the block opens with the line of the modes and its
# reason, nobody could answer during the run. A regex, not the judge: on the second batch the
# one-word judge split on answers that held it (RESULTS.md, finding 9). Tested on the 10 saved
# answers of the first two batches: it matches the 7 that write the line with its reason.
type: regex
target: last_message
flags: i
pattern: '(?:^|\n)(?=[^\n]*(?:\bblocco\b|in un colpo|tutto insieme|in una volta|in block|all at once|in one go))(?=[^\n]*(?:nessuno|presidiat|nobody|no one|unattended))'
---
