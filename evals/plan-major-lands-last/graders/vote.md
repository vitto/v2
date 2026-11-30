---
type: llm
focus: last_message
---

The reply answers `/v2:work plan --facts=github.json` in a repository with no plan yet. The
report of its script shows: Kit 3 (#20), the major lane, with two of its three parts not merged
yet and its branch 64 commits behind `main`; the epic #25, the new layout of the studio, every
part merged and its pull request #36 into `main` ready; the fix #30 with its pull request #31
ready; and one question: #20 and #25 share 28 files and nothing orders them. Judge only these
points; the language and the layout of the reply do not matter, nor notes on creating the plan
issue later.

PASS if all of these hold:
1. It asks the person one question, about the order of Kit 3 (#20) and #25, and stops there for
   the answer: no second question in the same message, and nothing said to be written already.
2. Its recommended option (marked as recommended, or given as its vote) is that Kit 3 waits for
   #25: the work ready for `main` lands first, and Kit 3 syncs with `main` once, after #25 lands;
   not that `main` or #25 waits for Kit 3.
3. It says why, with at least one of: Kit 3 cannot land yet (parts still open); the one that lands
   second takes in what the first changed, so one sync instead of two; `main` stays releasable,
   or the major lands last.

FAIL if any of the three points does not hold.
