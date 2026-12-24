---
name: agent-route
description: 'Picks the model and effort of a piece of work: a subagent, or a local model Claude reviews; mid-conversation, continues in a new session. Use before starting or delegating work; in Italian "che modello usi", "impegno alto", "fallo con haiku", "fallo in locale", "accendi qwen", "risparmia token".'
argument-hint: "[auto | minimo | basso | medio | alto | massimo] [model | local] [the work]"
---

# The model and the effort of the work

What to route, and what the person fixed: $ARGUMENTS. Nothing given, or `auto`: the model and
the effort are chosen here. The point is to spend less: the cheaper model does what it does well,
the stronger one only what needs it.

Where the answer starts: put a horizontal rule (`---` on a line of its own, with an empty line
before and after it, or Markdown reads the line above as a heading) right above what this skill
answers - its report, tables, map or questions - so the person sees where it starts. The
one-line notes before each step stay above it.

## 0. Called in the middle of a conversation

When the person calls the skill themselves (`/v2:agent-route`, or "route" in words) and the
conversation already holds work before that message, the work does not go on here: it goes on
in a new session that opens on the model and the effort it needs, with this conversation summed
up in its first message. A new session is the one place where the model can change without
paying for the whole conversation again (step 4), and it carries only what the work needs.

Not this step: the first message of a conversation; the skill applied by itself before a piece
of work (the line of step 6, or its description matching); the person saying to keep it here
("qui", "here"). Then steps 1 to 5, as usual.

1. **Weigh what is left** with steps 1 to 3: its tier, its model, its effort, what the person
   fixed. Do none of the work here.
2. **Write the message that continues it**, in the person's language. Its first line calls the
   skill with what the person fixed, so the new session sets its route before anything else:
   `/v2:agent-route <effort> <model> <the work in one line>` (only what was fixed; nothing, and the
   new session chooses). Then the brief, standing alone for someone who has not seen this
   conversation: the goal; where it stands (what is done, the branches, the pull requests, the
   issues, the files); what is left; the decisions taken and what is ruled out; what done looks
   like. Point to what can be read (an issue, a pull request, a spec, a memory) instead of
   retelling it.
3. **Open it as a session under this one**, where the host can: a session started from this
   conversation, linked to it, whose reports come back here (in Claude Code desktop, the tool
   that starts a session, with the person's call as their request, a fresh context, the message
   as its brief, and the model and the effort of step 1). Its own worktree when the work ends
   in a branch or a pull request of its own; this folder otherwise.
   - The host lets a session started from this one go only to the same model or a cheaper one,
     at the same effort or a lower one. When the work needs more than this session, do not open
     it there: give the message ready to paste, and the model and the effort to open the new
     conversation on (in Claude Code, the model picker).
4. **No such tool** (the terminal, another host): the message in a code block, ready to paste
   in a new conversation, with the model and the effort to open it on.

Then one line, and stop: `route: <tier> -> <model>, effort <level> (auto | fixed), new session
<link to it | to open by hand>`.

## 1. What the person fixed

| The person says | Effort |
|-----------------|--------|
| `minimo`, `minimal` | minimal |
| `basso`, `low` | low |
| `medio`, `medium` | medium |
| `alto`, `high` | high |
| `massimo`, `max` | max |
| `auto`, or nothing | chosen in step 2 |

- **A model** the person names (`haiku`, `sonnet`, `opus`, or a model of another host) is used as
  it is, within step 3: one their plan does not cover still needs their yes to what it costs.
  Without one, it is chosen in step 2.
- **`local`**, or a local model by name (`qwen`, `qwen4`), or "in locale": the work goes to the
  local executor of step 7, when the machine has one; heavy work still asks first (step 2). In a
  project where it is off, these words turn it on there (step 7), with no other question.
- The same can come in words instead of arguments: "fallo con impegno alto", "usa haiku per
  questo".
- What the person fixed holds for this piece of work only.

## 2. Weigh the work

One tier per piece of work, by what it asks for, not by how long it is:

- **light**: finding and reading (search the code, list, collect); summing up (a log, a diff, a
  page, a thread); mechanical changes (rename, move, reformat, bump a version, fill a template);
  running commands and reporting what they print.
- **standard**: writing or changing code along a pattern the project already has, its tests and
  its docs; a bug with a clear way to reproduce it; reviewing a small change.
- **heavy**: design and architecture; a choice between approaches; a request still vague; a bug
  with no reproduction, or one that resisted a first attempt; security; a change across many
  parts; text published in the person's name.

An issue that says what has to change, where, and how to tell it is done is **standard**, even
when the code it touches is hard: what makes work heavy is what is still to be decided, not the
difficulty of writing it.

Between two tiers:

- **light or standard**: the higher one.
- **standard or heavy**: standard, when a check outside the model tells whether the work is right
  (tests, a build, an example of input and output) and nothing is left to decide; otherwise heavy.
  The stronger model costs about twice as much, so the lighter one pays as soon as it gets right
  more than half of such work.
- **A check that fails twice** on the same work sends it one tier up, with what was tried and the
  error in the brief; a bug goes up after the first (above). The local model has rounds of its own
  (step 7).

What this rests on: three well-defined issues of one Rust project, one run each, on 2026-12-24.
All passed the same hidden tests. Against `opus` alone, at list price, `sonnet` alone cost 51%
less in about the same time; `opus` that briefed and reviewed a local model cost 16% less and took
14 to 29 minutes an issue instead of 2. Few runs: new measures of the person's own work win over
these.

**Stay inside the request**, on every tier, and say so in every brief: only the files and the
functions the work needs. An improvement noticed on the way is reported, not made.

**Local**, below light and standard, only in a project where the person turned the local executor
on (step 7), and nowhere else, however well the work would fit: work that ends in files and stands
alone in a brief - code along a pattern the project has, its tests, its docs, mechanical changes
across files. Not heavy work, and not work that leans on this conversation. Several phases of it, with Claude planning and reviewing each, are where local pays:
the local model writes most of the tokens, Claude reads a diff instead of writing it. It is
slow, and most of what Claude spends goes in reading the project for the brief, before the local
model starts: so by itself this skill picks local only for work nobody waits for (a queue left for
the night, the person away); while the person waits, standard work goes to its own tier, unless
they ask for local. A handful of lines is not: the brief and the review cost more than writing them here. Heavy work the person
sends local: say in one line that it is heavy, and do it only on their yes.

A bug is Claude's to find, even one with a clear way to reproduce it: its cause is often spread
over several files, and a weaker model guesses where Claude reads. Claude then writes the fix
where the bug was, with the files already read. Local gets only what follows and is long and
plain once the cause is known: the same fix in many files, the tests of each case - work whose
brief is much shorter than what it writes.

The effort, when the person fixed none: light `low`, standard `medium`, heavy `high`; heavy work
that already failed once at `high` gets `xhigh` where the host has it. `max` only when the person
asks for it: it is the costliest.

## 3. Only what the plan covers

A model, a mode or a service is used only when the person's plan covers it: a flat subscription
that includes it, within its limits. One that would be billed per use on top of the plan (extra
usage, pay as you go, API credits, a paid service of the host or of another one) is no by default,
for every model and every service. Ask the person explicitly whether to turn it on, in their
language: what it is, why the work needs it, and that its cost is billed per use. No is the
default: offer it first (as the first option where the host has a question with choices), and
without a clear yes naming it, it stays off and the work goes on with what the plan covers. The
yes covers that piece of work only.

- **What the plan covers**: from the host, where it shows it (its model picker, its status or
  usage page); otherwise ask the person once, the first time a model or a service would be used,
  and keep the answer for the conversation. Never take it for included without knowing.
- **A tier whose model the plan does not cover**: the strongest covered model below it, at a
  higher effort, and one line that says so.
- **An account with no flat plan** (an API key, pay as you go): every use is billed; ask once
  whether routing may use other models in this conversation.
- **The model of the session** is the person's choice, made when they opened it: this step weighs
  only what the skill adds.
- **A local model** costs nothing and asks no yes: it runs on the person's computer. What it adds
  to the plan is Claude's planning and reviews, which this step weighs as any other work.

## 4. Here or in a subagent

The tier of the session is the tier of the model this conversation runs on, by the table of
step 5. A model the table does not name: ask the person once which tier it is. The effort of the
session is the one the person set when they opened it: from the host, where it shows it (its
model picker, its session details); otherwise ask the person once and keep the answer for the
conversation. Never take it for the one step 2 chose: nothing sets it by choosing it.

- **Keep it here** when its tier is the session's, the effort of the session is at least the one
  step 2 chose, and the person fixed nothing; when it is a handful of steps (a brief would cost
  more than it saves); when it leans on this conversation so much that a brief would have to
  retell most of it.
- **Otherwise run it in a subagent** with the model and the effort of steps 2 and 3: lighter work goes
  down, heavier work goes up. This skill is the explicit request a host may want before setting a
  subagent's effort. The brief stands alone: the goal, the files, what is ruled out, what to
  return. Check what comes back before calling it done: a cheaper model's mistakes come back as
  sure of themselves as its findings.
- **An effort the session does not have** (the person fixed it, or step 2 chose one above the
  session's) sends the work to a subagent with the model of the session and that effort, unless
  the person prefers it here: the effort of the session does not change by choosing it. Where
  the host has a tool that sets the effort of the session, use it only on the person's yes, for
  that piece of work, and set it back after; otherwise, when the work stays here, say in one
  line which effort it needs and where the person sets it (in Claude Code, the effort in the
  model picker).
- **Never switch the model of the session**, even where the host could. The cache holds for one
  model: the other would read the whole conversation again at full price, and so would the first
  one on the way back. The model of the session is the person's to choose, when they open it.
- **Local** when step 2 found local work and `node ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts
  check` passes: the loop of step 7, here in the session, which plans and reviews. When the check
  says the local model `is not enabled` in this project, there is no local executor here: say
  nothing of it and never propose it. When it fails for another reason, the work goes on without
  it, with one line that says what the check found and its `next:`.
- **Heavier than the session, and no subagent possible** (the host has none, or the work leans on
  the whole conversation): say it in one line before starting, in the person's language: heavy
  work, a session on <model> at effort <level> would do it better. Lighter work on a stronger
  session needs no line, but for the next point.
- **A whole session of lighter work**: when what the person opened the session for is one piece of
  light or standard work and the session is of a higher tier, the subagent gets the whole of it,
  before the files are read here: read by both, they are paid twice. Say once, in one line, that
  the next session for such work costs less opened on the lighter model from the start.

Before the work, one line: `route: <tier> -> <model>, effort <level> (auto | fixed), <here |
subagent | local>`; local names the local model and the rounds it may take:
`route: standard -> local (qwen4), reviewed here, up to 3 rounds a phase`. The line says the
effort the work runs at, not the one chosen: here, the effort of the session; in a subagent,
the one it is given. When the two differ, the line says both:
`route: heavy -> opus, effort medium (session; needs high), here`.

## 5. The hosts

| Host | light | standard | heavy | Effort levels | Another model for a piece of work |
|------|-------|----------|-------|---------------|-----------------------------------|
| Claude Code (terminal, desktop, web, IDE) | `haiku` | `sonnet` | `opus` | low, medium, high, xhigh, max; minimal is low | a subagent (the Agent tool) with `model` and `effort`; not a fork, which keeps the model and the effort of the session |

Aliases, not versions: each points to the latest model of its family, so the table outlives a new
release.

Above `opus`, Claude Code has `fable`: the most capable model, and costlier than `opus`. A session
on `fable` is of the heavy tier. Heavy work that resisted `opus` at `xhigh`, or that the person
sends to it, may go up to `fable`, by step 3: when the plan covers it; otherwise only on their yes.

**The local executor** is not a host of the table: it is set up on one machine, not in the project
(a model on the computer, run headless by an agent harness: opencode with llama.cpp's
`llama-server` by default), and found by `node ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts check`.
The check is the machine's own record, so read it instead of a conversation or a memory: it holds
with any account and in any session. It reads the computer (memory, free disk), the harness, the
server, the configuration in `~/.config/v2/local.json`, the model on the disk (complete, still
downloading, or missing) and a copy of it elsewhere, and its last line, `next:`, is the one
command that moves the machine forward. `../../docs/local-executor.md`, from this skill's folder,
explains it to the person: the setup of a Mac, what a round may do, a copy of the model on another
disk, another server; point them there when they ask how it works.

**A host not in the table** (another agent harness, another AI service): find from its own docs
or tools its models for the three tiers, its effort levels, whether it can run a piece of work
on another model and how each is billed; propose its row to the person and add it here only on
their yes. Until then, weigh the work as in step 2 and say in one line which model and effort it
needs.

## 6. Every session

The skill acts when it is called or when its description matches the work. For it to weigh every
piece of work, the start hook of the plugin (`hooks/hooks.json`) puts this line in the context of
every session where v2 is enabled: at its start, on a resume, after a `/clear` and after a
compaction.

```markdown
Before starting a piece of work or handing it to a subagent, apply the v2 `agent-route` skill: it picks the model and the effort the work needs.
```

Nothing is written on the machine for it, so do not offer the line: the maintainer decided on
2026-12-17 (#94) that the plugin carries it, after the line asked once per machine was lost on
every cloud session, whose machine is new each time. A line the person wrote earlier in their
global instructions (`~/.claude/CLAUDE.md`, or the global AGENTS.md of a host that reads it) says
the same and can stay; one that still names the old `route` skill is replaced with this one, on
their yes.

What their plan covers is the person's, and only they know it: once they have said it (step 3),
offer to add it to their global instructions, in their words, so it is not asked again: for
example "My plan covers haiku, sonnet and opus; fable and any other paid service are billed per
use." That file is theirs, outside the project: write it only on their yes, and it is theirs to
change when the plan changes.

## 7. Local: Claude plans and reviews, a local model writes

A model on the person's computer does the writing; Claude does what a weaker model gets wrong:
the plan, the briefs, the reviews. The local model is fast and costs nothing, but it is
inconsistent: the same brief can come back right twice and broken the third time. So nothing it
writes is kept without a review, and nothing it says about its own work is taken as checked.

The terms, for the person: the **orchestrator** is the model that plans and reviews (Claude, in
this session); the **executor** is the model that writes (the local one); the **harness** is the
program that gives the executor its tools - reading and writing files, running commands - and
runs it **headless**, without an interface: it gets the brief, works, and exits.

**On and off** is the person's choice, in the project they have open; it is off until they say so,
and some projects stay on Claude alone.

- **On**, at their words ("accendi qwen", "usa qwen qui", "fallo in locale"): `node
  ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts check`; what the machine lacks is set up as below; then
  `delegate.ts enable` and `delegate.ts serve start`, and one line: on, in which project. The words
  are the yes, and enabling is not a step to explain or to hand to the person.
- **Off** ("spegni qwen"): `delegate.ts serve stop`, then `delegate.ts disable`.
- The script holds the line, not this text: a round in a project where it is off is refused before
  it writes or starts anything. Never `enable` as the way out of that refusal, nor in a project
  the person keeps on Claude alone: say so and ask.

**Setting the machine up**, when the person asks for it ("prepara il modello locale", "configura
qwen"), or sends work local and the check fails: the steps are the check's, not this
conversation's, so a new account or a new session finds them where they stopped.

- Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts check`, say in a few lines where the machine
  stands, and propose its `next:`. Each command runs on the person's yes, since it installs a
  program, writes their configuration or downloads tens of gigabytes: say what it does, how much
  it downloads and the free disk the check reports. Then the check again, until `next: nothing: a
  round can start`.
- `serve start` on a model not yet on the disk downloads it, for hours on a slow line: run it in
  the background, read `serve status` and the last lines of the log it names from time to time,
  and keep the computer awake where the host can. A download stopped halfway is resumed by
  `serve start`; the files ending in `.downloadInProgress` are its progress, never deleted.
- What the check cannot find by itself goes in `~/.config/v2/local.json`, on the person's yes: a
  copy of the model on another disk goes in `server.copies`, and when the cache lacks the model
  the check's `next:` points the server at the copy instead of downloading it again.

**The server** holds the model in memory, tens of gigabytes, so it is up only while there is work:

- `node ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts serve start`, `serve stop`, `serve status`: also
  when the person asks ("il server gira?"). A round
  starts it by itself when it is down; the person sees it in a browser at the server's address
  (llama-server's own page), or in Activity Monitor as `llama-server`.
- `serve stop` stops only a server the script started, and not one working on a request - a
  round, perhaps of another session: wait for it, and `--force` only on the person's yes.
- Forgotten up, it sleeps after 10 idle minutes: the model leaves the memory and comes back at the
  next request in seconds. `serve status` says `asleep`; a server that never sleeps is a warning
  of the check, whose `next:` sets it.

**The context of a round** is Claude's to manage, since a weaker model does it badly:

- The check says the window (`context window: <n> tokens`, given to one round at a time) and
  where the harness compacts (`compacts at <n> tokens`): at half the window, since opencode
  decides after a step, before the files that step read are added, and one read can add 25,000
  tokens. The script runs opencode lean, with a short prompt and only the tools that read, write,
  search and run commands, so a round starts at about 3,500 tokens before it reads a file.
- The model gets the brief and nothing else: no `AGENTS.md` or `CLAUDE.md`, of the person or of the
  project, no skill, not this conversation, not the plan, not the rounds before. Each round starts
  empty. Claude has read the project's instructions, so the brief carries the few rules this phase
  can break, and no others.
- A file larger than about 25,000 tokens (100 KB) is never read whole: the brief names the
  functions and the lines to read. One can be larger than the window.
- Compaction is the harness's safety net, not the plan: the local model sums up its own work and
  can drop a constraint of the brief on the way. So a phase is sized to stay under half the
  window: the brief, the files the round has to read (about 4 characters a token, `wc -c`) and
  what it writes.
- Each round's `summary.txt` says what it used: `context: peak <n> of <window> tokens (<p>%)`,
  `compacted <n> times` when it compacted, and `overflowed` when the server refused a request
  larger than the window: opencode then compacts after the error and tells the model to stop and
  ask when unsure, so the round can end on a question with nothing changed. opencode 2 does not
  report the one it recovers from: only the compaction shows.
- The model thinks before it writes, and what it thinks counts in what it may write in a step.
  The server caps it; without the cap a round can think until the limit and be cut before it
  writes any code. Such a round is `failed`, `cut at the output limit`, and the check's `next:`
  sets the cap when it is missing.

1. **The branch.** The work goes on a branch of its own, from its issue (GOVERNANCE.md rules 2 and
   3). Uncommitted changes in the folder: ask the person first whether to commit them or set
   them aside, since every round is read as a diff.
2. **The plan**, written by Claude in `.v2/delegate/PLAN.md`: the goal in two or three lines, the
   constraints (stack, style, what not to touch), then phases in order. A phase is one round of
   the local model: one to four files, one behavior that can be checked, under half the window,
   and its **acceptance**, a command or a look that says it is done. Show the plan in a few lines
   and go on, unless the person asked to approve it.
3. **The brief** of each phase, `.v2/delegate/briefs/<phase>-r<round>.md`, written for a weaker
   model and standing alone: what the project is, the steps, the files to change, to create and
   not to touch, signatures, data shapes, an example of input and output, the command that
   checks it, the rules of the project this phase can break, and "do not commit". Nothing it would
   have to guess from the plan: copy in what it needs. Never a secret, a key or an `.env`.
   Run the command that checks it here, before writing it in the brief: it has to start and end in
   this project, even if it fails for the work not done yet. One that cannot run sends the model
   looking for a fault in code that is right: `node --test src/`, not valid in Node 24, took a
   round from 2m 51s to 8m 45s on the same task.
   What the phases share is written once, in the first brief, and the next ones start as a copy of
   the file (`cp`), changed where they differ: writing it again costs Claude's tokens each time.
4. **The round**: `node ${CLAUDE_PLUGIN_ROOT}/scripts/delegate.ts run <brief> <phase>-r<round>`,
   in the background, since a round can outlast a command (tens of minutes on a laptop); it starts
   the local model's server when it is down. Read its `status` from time to time, never its
   `output.log` whole: it holds every file the model read, tens of thousands of tokens
   (`tail -c 2000` when a round looks stuck). Touch nothing in the folder while it runs.
   - A round that loops - the output grows and no file changes, or the same error twice - is
     stopped and its phase made smaller.
   - One that overflowed is a phase too big: split it.
   - One cut at the output limit: run the check first, and when the cap is there, ask for less
     code in one phase.
   - One that `ended without changing any file` asked a question or answered with code in its
     message: its last words are in the summary, and the next brief says what was unclear.
5. **The review**, on `diff.patch` and `summary.txt` of the round:
   - the context: a round that compacted is read against every line of its brief, since what it
     dropped is where it goes wrong; over 70% of the window, or compacted, the next phases are
     made smaller, the more the more times it compacted;
   - scope: only the files of the brief; any other is a defect;
   - the acceptance, run by Claude: a passing test the local model reports is not a passing test;
   - correctness: edge cases, errors handled, no stub that returns a fixed value, no TODO left
     half done;
   - coherence with the project: names, style, structure; no helper written again that exists;
   - no secret in the code, no unchecked input to a shell, SQL or HTML; no dependency the brief
     did not ask for;
   - UI: the checks of `design-build` and `design-audit` apply as to any UI.
6. **The outcome**:
   - **accepted**: commit on the branch, `<type>(<area>): <phase> (local)`, then the next phase.
     A cosmetic defect of one line Claude fixes and says so; a larger one goes to a last phase of
     polish;
   - **to fix**: the next round's brief is a copy of the first with a section "Corrections": each a
     file, a line, what is wrong and the behavior expected - described, not written for it;
   - **wrong from the start**: discard what the round changed on this branch
     (`git restore --staged --worktree .`, and `git clean -f -- <path>` for each file the round
     created, by the diffstat; never a bare `git clean`) and write a smaller or plainer brief.
   - **three rounds** without acceptance: stop that phase and ask the person, one decision
     (`/v2:decide`): split the phase, Claude writes it, or leave it.
7. **The end**: the project's checks on the whole branch, then `.v2/delegate/REPORT.md` - the
   phases, the rounds of each, the tokens the local model wrote and processed, the peak of its
   context and the time it took (from the summaries), what is still open - and three to five
   lines to the person. The tokens processed, summed over the rounds, are the work this session
   did not do: the report sets them beside what the brief and the review cost here, where the
   host says it, so the saving is measured, not guessed.
   Then `serve stop`: the model leaves the memory, and a server the person started themselves,
   or one still working for another session, is left running. Pushing and the pull request
   follow GOVERNANCE.md as for any work; the merge is the person's (rule 1).

`.v2/delegate/` holds working files only: it goes in the project's `.gitignore`, added on the
person's yes the first time.

