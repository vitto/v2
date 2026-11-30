# The plan of the open work

The plan job of `/v2:work` ([SKILL.md](SKILL.md), beside this file, holds the rules of every
job). The arguments after `plan` that start with `--` go to the script as they are (`--issue=<n>`,
`--repo=<owner/name>`, `--facts=<file>`); the words after them, or in the person's message, are
the person's, and may already decide something (section 4). The rules are
`${CLAUDE_PLUGIN_ROOT}/GOVERNANCE.md`: rule 6 above all (one plan orders the open work), rule 2
(epics), rule 1 (a person decides every merge). The script says in its header where each answer
comes from, and `scripts/lib/plan.ts` the criterion of each check.

What the plan is for: the order of the open work across epics and issues - what lands first,
what waits for what, when the major lands - so that intertwined epics land in an order that costs
the fewest syncs, the default branch stays releasable, and the order is readable on GitHub by
people who never open the project or ask an agent. It lives in the body of a pinned issue of the
repository (`plan.issue` of `.claude/v2.json`), never in a file: a file changes only through a
pull request, and the order changes more often than that. The order flows from the plan to
GitHub, as the native "blocked by" of each issue; the state flows from GitHub to the plan (merged,
opened, closed) on every run. The pilot of 2026-11-30 wrote the first plan by hand,
magma-design-system/magma#1623: its format is the one this job keeps (section 6).

Your answer opens under a horizontal rule: `---` on a line of its own, an empty line before and
after it, right above the report, the table or the question ([SKILL.md](SKILL.md), "Every job").

## 1. Read the plan and GitHub

In the repository the person is working on:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/plan.ts <the arguments after plan that start with -->
```

Run it as one command, from the current folder: the script by its full path, no `cd` before it,
nothing chained to it with `&&`, `;` or a pipe. This file is read without expanding the variable
above: write the plugin's folder itself, two levels above the folder of this skill
(`<the plugin's folder>/skills/work`), as in
`node /path/of/the/plugin/scripts/plan.ts --facts=github.json`. The current folder is the person's
repository, and a file the script takes (`--facts=`) is theirs, relative to it. Where only the
scripts are allowed, a command that holds a variable, starts with `cd` or chains another is
refused; and a refused `cat`, `ls` or `grep` says nothing of the script: run it all the same, and
only when it is refused say so and what would allow it (#88: on Sonnet, runs that went into the
plugin's folder first, or kept the variable, never ran the script; on Opus, one that took a
refused `cat` for "Bash is off").

Show what it prints as it is, in its order: the head, what changed on GitHub since the last run,
the relations, the work outside the plan, the shared files, the work only on this disk, the
questions, the next action. Tables, never a retelling in prose.

- **The last run** is when the body of the plan was last edited: what changed after it is what
  this run brings in, and the only thing it asks about. A plan the script reports as not pinned,
  or closed, is said in one line.
- **No plan yet** (`plan.issue` not set, or the issue not readable): the report shows the work in
  flight by the rules and a draft of the sequence; the questions are those of a first plan
  (section 3), then section 5 offers to create the issue.
- **The script fails** (GitHub out of reach, `gh` not signed in): when the conversation already
  holds its report from this session, go on from that report and say so in one line; else show
  the error and what would fix it, and stop.

## 2. The rules the report applies

- **The lanes**, chosen when a piece of work is placed: **direct**, one issue that can be
  released on its own, into the default branch; **epic**, parts that cannot be released halfway,
  into the branch of the epic, then into the default branch with one pull request; **major**,
  breaking changes, into the branch of the major, which lands when the maintainer opens its
  release. The script gives the lane by the rules (sub-issues make an epic, `plan.majorLabel`
  makes the major), from the structure and the labels only.
- **The default branch stays releasable**: nothing of the major lands in it before its release,
  an epic lands whole, and a pull request into it that carries a breaking change is a question.
- **An epic never branches off another one**: a part that needs another epic waits for it to
  land.
- **Two kinds of wait**, both written on GitHub as "blocked by": a **dependency**, the work needs
  the other one (its code, a file, a name it frees); a **release** choice, the order in which
  people should see the work. The plan writes the kind and why beside each.
- **The sequence**: phases, in order; in a phase, the steps in the order of their number; the
  work in parallel waits for nothing and nothing waits for it. What waits comes after what it
  waits for. Nothing is guessed from the content beyond what these rules say.

## 3. The questions, one at a time

The report lists the questions where the rules and the relations leave a tension, in the order to
ask them. Ask the first, wait for the answer, then the next: never two in one message. Each is
asked as the pilot asked them:

- **The situation**, in plain words: what the pieces of work are, what they share or wait for, and
  what happens if nothing is decided. The numbers and the branches, no code identifiers beyond
  them.
- **The options**: those of the report, in plain words, each with what it costs.
- **The vote and why**: the option the table below points to, first, marked as recommended, with
  the rule and the fact of the report behind it, in one or two sentences.
- **A way to postpone**: a last answer that decides nothing yet ("To check with the team", in
  the language of the conversation). Nothing is written for it, and the question comes back on
  the next run, since nothing in the plan settles it.

Ask in the question dialog (in Claude Code, `AskUserQuestion`), one question, the vote first and
marked "(Recommended)". Where the dialog cannot be shown, ask in chat with the options as a
numbered list, and stop until the person answers. Put a horizontal rule right above the question:
until the person answers, the question is the answer of this skill.

| Question | The vote | Why |
|---|---|---|
| Work only on this disk | Push it now, on a branch of its own, and open its pull request into the branch it belongs to; when that branch will sync with a reorganisation of the files it touches, merge it before that sync, on the person's ok | Work on one disk can be lost. The sync then moves it with the rest in one pass instead of two: the exception rule 6 makes to "a sync before each part" (pilot decision 2) |
| New work, with no place in the plan | The earliest phase after what it waits for, in its lane: work of the major lane in the phase of the major; work that waits for nothing in the current phase. Never appended at the end by default | The order comes from the relations and the lanes, not from the order work arrives in |
| A relation whose reason fell | Drop it, from the plan and from GitHub, unless other work replaces what it waited for | A wait with no reason only holds work |
| A relation removed on GitHub | Ask who removed it and why when the report does not say; then the plan's, written back, unless its reason fell | The order flows from the plan to GitHub |
| A relation on GitHub only, or a dependency written only in a body | Its kind from its reason: a need of the code is a dependency; the order people should see the work is a release choice. When the words give no reason, ask for it before the kind | Rule 6: the kind is the reason, not a guess |
| Open work that shares many files | The one closer to landing first; the other waits for it as a dependency, and syncs once, after it. The major always waits: it syncs once, after the epic it shares the most files with | The one that lands second takes in what the first changed; the major lands last (pilot decision 1) |
| A lane | The lane of the rules, unless the person says what the rule misreads | The lane decides where the work lands |
| The order | Move what waits after what it waits for, or drop the wait | The sequence never contradicts a wait |

A major whose parts are still open, beside work ready for the default branch: the ready work lands
first, and the major syncs once and lands after it. Holding the default branch for a major that
cannot land yet holds the rest without bringing the major closer (pilot decision 1).

## 4. The person's own decisions

Words of the person that decide something - in the arguments, in a message, in an answer - are
that decision: do not ask it again, propose how it goes into the plan. "Magma 3 waits for #1487
and #1579: who just adopted Magma 2 should see what it gains first" is a decision. Until the yes
of section 5 it is a proposal: say what you would write ("I would add", "this is what changes"),
never that it is recorded, added or written (#88: an answer that opened with "I recorded your
decision", with nothing written, read as a write done before the yes).

- **The kind comes from the reason they give**: a need of the code (an interface, a file, a name)
  is a dependency; the order people should see the work in (adoption, a release, a message to the
  users of a version) is a release choice. A wait whose reason names no need of the code is never
  a dependency, even when it is written as one (pilot decision 3). When no reason is given, ask
  for it: the kind depends on it.
- **It goes into the plan** as the row of Relations (the work, what it waits for, the kind, the
  why, the decision as source), a decision (section 6), and the steps that move; **and onto
  GitHub** as "blocked by", written in section 5 with the rest.
- **Its cost**, when there is one, goes into the decision: what lands later because of it.

## 5. Write the plan, on the person's yes

When the questions are answered, or the person stops, show under the rule what would change, then
ask one yes for all of it:

- **The body**: the sections that change, as they would read, with the line
  `Updated <today>.`, and the state the report brought in (a step done leaves the sequence, a
  relation met leaves Relations, a decision stays).
- **On GitHub**: each command, `gh issue edit <n> -R <owner/name> --add-blocked-by <m>` for a wait
  of the plan, `--remove-blocked-by <m>` for one dropped, and the rows "write" of the report.

On the yes, and only then:

1. write the new body to a file in the scratch folder of the session, and
   `gh issue edit <plan> -R <owner/name> --body-file <file>`;
2. run each "blocked by" command;
3. run the script again: no row to write, no question left but those postponed.

Never a pull request and never a file in the repository for the plan. Never a merge: a pull
request the plan puts first still waits for the person's ok naming it (rule 1, the merge job).

**No plan yet**: after the questions, propose the first body (section 6) from the draft of the
report and the answers, and on the person's yes: `gh issue create -R <owner/name> --title "Work
plan: the order of the open work" --body-file <file>`, `gh issue pin <n> -R <owner/name>`, the
"blocked by" commands, then `"plan": { "issue": <n> }` in `.claude/v2.json`, with `"majorLabel"`
when the project marks its major with a label (ask which, when none is set).

## 6. The format of the body

The headings in English, as written here, whatever the language of the project: the script reads
them back. The text in the language of the project's issues.

- A paragraph on what the issue is: the order of the open work, readable without the project or
  an agent; the order flows from here to GitHub as "blocked by", the state from GitHub to here;
  kept by `/v2:work plan` on the maintainer's decisions, one at a time.
- `Updated <date>.` on a line of its own.
- `## The lanes`: the table `Lane | What goes in it | Where it lands`, one row per lane; then the
  default branch stays releasable, an epic never branches off another, and the two kinds of wait.
- `## The sequence`: one `### Phase <n> - <name>` per phase, a sentence under it when the phase
  needs one, and the table `# | Work | Lane | Into | Waits for`. The steps are numbered across the
  phases. The column Work names the issue first, then a short name, its pull request in
  parentheses (`#1620 the skill when-and-where (PR #1621)`); a step with no issue, such as a
  sync, has no number in Work and leaves when the person says it is done. A phase whose order
  does not matter may drop the column `#`. Then `### In parallel`, `Work | Lane | Note`, for what
  waits for nothing and nothing waits for.
- `## Relations`: the table `Work | Waits for | Kind | Why | Source`; the kind `Dependency` or
  `Release`; the source a decision (`Decision 1`) or where the wait was written (`The body of
  #1364`).
- `## Decisions`: `### <n>. <what was chosen> (<date>)`, then the situation in plain words,
  `Chosen:`, `Why:`, and `Cost:` when there is one. Decisions stay when their work lands: they say
  why the order was what it was.

## 7. What it means

- The status job follows the plan: `/v2:work status` shows the overview of the repository in the
  order of its sequence, "waits for #n" beside what waits, and its next action opens with the
  next step ([status.md](status.md), section 3).
- "Ready" means the person can decide, never that you may merge (rule 1).
- Work in flight is every open epic and every open pull request; an issue with neither is the
  backlog and stays out of the plan until work on it starts.
- The table of the work outside the plan lists work in flight older than the last run that the
  plan does not name: it was left out when the plan was written, so it is not asked. Offer, in
  one line, to place it if the person wants.
