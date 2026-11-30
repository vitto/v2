---
name: work
description: 'Where the work stands and its order, how to test it, the merges approved by naming the pull request. Use when asked where things stand, what comes first, to try or merge the work; in Italian "stato", "a che punto siamo", "piano", "cosa viene prima", "testa", "fammelo provare", "ok #N", "mergiala".'
argument-hint: "[status | plan | test | merge] [epic, issue, pull request, branch, worktree or subject]"
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/status.ts), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/status.ts *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/plan.ts), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/plan.ts *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/preview.ts *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pages.ts), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pages.ts *), Bash(gh issue view *), Bash(gh pr view *), Bash(git log *), Bash(git diff *), Bash(git -C *)
---

# The work: where it stands, its order, how to test it, the merges the person approves

What the person gave: $ARGUMENTS, with the words of their message. The rules are
`${CLAUDE_PLUGIN_ROOT}/GOVERNANCE.md`, rule 1 above all: every merge is the person's decision,
given by naming the pull request. Each script says in its header where each answer comes from.

## The job

One job per request. Take it from the first word of the arguments, else from the person's words,
then read its file, beside this one, with the Read tool (not a shell command), and follow it; the
rest of the arguments is the target, as that file reads it.

| Job | When | File |
|-----|------|------|
| **merge** | the first word is `merge`; or the person approves a merge or asks for one: "ok #1302", "mergia #1302", "mergiala", "merge it" | [merge.md](merge.md) |
| **test** | the first word is `test`; or the person asks to see, try or test the work: "testa", "fammi vedere la 12", "fammelo provare" | [test.md](test.md) |
| **plan** | the first word is `plan`; or the person asks for the order of the open work, or decides it: "piano", "ordine delle lavorazioni", "cosa viene prima", "in che ordine", "#1292 aspetta #1487" | [plan.md](plan.md) |
| **status** | the first word is `status`; anything else: a number, a branch, a subject, nothing; "stato", "a che punto siamo", "come siamo messi" | [status.md](status.md) |

- **Merge only on words that ask for one.** "ok" or "mergia" without a number is the merge job
  all the same: its first step asks which pull request, and never takes one from the
  conversation. A pull request named ready elsewhere (a table, a report, an earlier message) is
  never a reason to merge.
- **Between status and test, status**: it only reads, and its answer offers the test.
- **Between status and plan, status**, unless the words ask for the order or decide it: status
  only reads, and with a plan it already shows the work in the order of the plan. The plan job
  writes the body of the plan issue and the "blocked by" on GitHub, only on the person's yes.
- **One job leads to another only through the person.** When a job ends on another (the next
  action of the status says a pull request is ready to decide; a merge ends with the new state),
  name it in one line; the person's answer starts it, from this table. The status of one piece
  of work runs `/v2:work-map` on it, as [status.md](status.md) says.

## Every job

Where the answer starts: put a horizontal rule (`---` on a line of its own, with an empty line
before and after it, or Markdown reads the line above as a heading) right above what this skill
answers - its report, tables, map or questions - so the person sees where it starts. The
one-line notes before each step stay above it.

Before each step, say in one line what it does. Show what the scripts print as it is, in its
order, without dropping rows: tables, never a retelling in prose, and one line at most on what
the person has to decide.

Run each script as its job writes it, from the current folder, as one command: the script by its
full path, no `cd` before it, nothing chained to it with `&&`, `;` or a pipe. The job files are
not expanded when read: where they write the plugin's folder as a variable (a dollar sign and
CLAUDE_PLUGIN_ROOT in braces), write the folder itself, two levels above this file (the base
directory of this skill is `<the plugin's folder>/skills/work`), as in
`node /path/of/the/plugin/scripts/plan.ts --facts=github.json`. The current folder is the
person's repository, and the files a script takes are theirs, relative to it. A command that
holds a variable, starts with `cd` or chains another command is refused where only the scripts
are allowed (#88: Sonnet went into the plugin's folder first, or kept the variable, and the
script never ran).

If a script fails (`gh` not signed in, not a GitHub repository, not an issue), show its error and
what would fix it. A command the session refuses is refused alone: this skill allows its scripts
(`allowed-tools`), so a refused `cat`, `ls` or `grep` is no reason to skip them; run the script
the job names, and only when that call itself is refused, say so and what would allow it (#88:
in a calibration run, a refused `cat` of the job's file was read as "Bash is off", and the script
never ran).
