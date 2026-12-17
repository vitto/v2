---
name: decide
description: 'Asks the decisions that wait for the person one at a time: a short card, what it is about and the problem, then a form; applies the answers at the end, on one yes. Use whenever a decision waits for the person; in Italian "decidiamo", "una alla volta", "mettile in fila", "cosa devo decidere".'
argument-hint: "[issues, pull requests, an epic or a subject]"
allowed-tools: Bash(gh issue view *), Bash(gh pr view *)
---

# Decisions, one at a time

What the person gave: $ARGUMENTS, with the words of their message. Nothing given: the decisions
that wait in this conversation.

Why this skill exists, as the maintainer asked on 2026-12-17 (#92): the work comes to the table
in bursts, 20 or 30 issues read together, intertwined and chained, and the questions then came in
waves, one long message with many decisions in it, each a line ("do you confirm #1234?"). The
person read a lot of text to answer a few things. Here every decision comes alone, isolated in
its scope, as a short card and a form; once answered, the next. Many questions are fine, a long
text before any of them is not.

Where the answer starts: put a horizontal rule (`---` on a line of its own, with an empty line
before and after it, or Markdown reads the line above as a heading) right above what this skill
answers - its report, tables, map or questions - so the person sees where it starts. The
one-line notes before each step stay above it.

## When

- **Any decision that waits for the person**: a choice with consequences that is theirs to make
  (a scope, a design choice, an order, a wait, a label, a merge), raised by the conversation, by
  the issues and pull requests they point to, or by another skill. One decision alone is asked
  the same way: a card, a form.
- **Not a decision**: what you can read (a file, an issue, the state of a pull request: read it),
  and what the project's rules or a conventional default decide (take it, and say so in the
  summary of step 5, "decided by the rules", with the rule). A fact only the person knows (a
  missing number, which folder) is asked as a card of one line.
- **Another skill that asks** keeps what it asks, its order and its rules on the vote
  (`design-interview` marks none recommended, the plan job of `/v2:work` votes on each); the
  shape comes from here: one decision at a time, the card, the form, the summary. A topic of an
  interview is one decision. When that skill writes its answers in a step of its own (a model, a
  plan), that step is the summary of step 5.

## 1. The queue

Gather every decision that waits:

- **From the conversation**: the questions asked and not answered, the choices you were about to
  ask, the "?" left in an earlier message.
- **From what the person named**: each issue or pull request (`gh api
  repos/<owner>/<repo>/issues/<n> --jq '{title, body}'` and its comments,
  `gh api repos/<owner>/<repo>/issues/<n>/comments --jq '.[].body'`; a pull request is an issue
  there too), each part of an epic, and what in it waits for the person: an open question in the
  body, a comment that asks, a proposal nobody decided, a pull request ready to merge. These are
  GitHub's REST API, which answers on a computer and in a Claude Code cloud session alike;
  `gh issue view` and `gh pr view` go through its GraphQL API, which a cloud session refuses
  (HTTP 403, v2#96). `<owner>/<repo>`: the repository of the folder (`git remote get-url origin`).
- **From another skill's report**: its questions, in its order.

Then shape it:

- **One decision per scope**: one issue, one pull request, or one choice that stands alone. An
  issue with two independent choices is two decisions; two issues that share one choice are one
  decision naming both.
- **The order**: first a decision whose answer changes or removes others, before them; then what
  holds work in flight (a pull request ready, a part that waits) before the backlog; then the
  order of the plan when the project has one (`/v2:work plan`), else the order the person gave or
  met them.
- **Where it lives**: in the host's task list when it has one (in Claude Code, the task tools),
  one task per decision, named as its card's title: it survives a compaction or a restart of the
  session, and the person sees the queue there, not in the chat. Without one, in the
  conversation.

Open with one line, above the first card: how many decisions, and the order ("7 decisioni in
coda: prima quelle da cui dipendono le altre"). Never the whole queue as a list in the chat; when
the person asks for it ("fammi vedere la coda"), a table `# | Decision | On`, one line each.

## 2. The card

In the message right before the form, in the language of the conversation, under the rule:

- **The title**, bold: `Decision <k> of <n>, #1234: <what is decided, in a few words>`; with one
  decision, no count; with no issue, no number.
- **What it is about**: one to three sentences on what the issue or the work is, in plain words,
  for someone who has not read it.
- **The problem**: one to three sentences on what is open, what it touches, and what happens if
  nothing is decided.

The two parts are labelled as the person's template labels them (in Italian, "Di cosa si tratta"
and "Problema"). Nothing else: no history of how the conversation got there, no other decision,
no list of the queue, no code identifier beyond numbers and the names the person uses. A word
that names a practice or a method (a lane, a sync, a guard, a dead chain) is explained in the
same sentence: the person must not have to ask what it means. A card that does not fit in about
eight lines is two decisions, or its detail goes to a link (the issue, the pull request).

## 3. The form

The host's question dialog (in Claude Code, `AskUserQuestion`):

- **One decision per dialog**, never two. Usually one question; up to four only when they are
  parts of the same decision (the path and the test of the same change).
- **The question stands alone**: the dialog may cover the card, so it names the issue and the
  choice in one sentence.
- **The options**: two to four, each label a few words, its description what happens if it is
  chosen and what it costs. **The vote first**, its label ending "(Recommended)", with why in its
  description (the rule, the fact behind it), when the rules, the facts or the project point to
  one; none when the choice is only the person's (a goal, a name, a taste). The header, at most
  twelve characters, says what the decision is about.
- **The free answer** («Other») takes another choice in the person's words, or "rimanda", which
  puts the decision at the end of the queue; asked once more there, then left open in the
  summary. When the decision may need someone else, an option says so ("To check with the
  team", by role).

Without a question dialog: the card, then the options as a numbered list, the vote first; and
stop until the person answers.

## 4. After each answer

- **One line**: what was chosen and what it will do once applied ("Registrata: rinomina in Tag,
  in una major"). Then the next card. Never a restatement of the earlier decisions.
- **The answer may change the queue**: a decision it settles leaves the queue, said in that line
  ("chiude anche la #1240"); a decision it opens joins the queue in its place by the order of
  step 1, not first by default. Update the task list.
- **The person's own words** in «Other» are their decision: do not ask it again. When they leave
  it unclear, the next card asks only the unclear part, the same decision.
- **Nothing applied yet**: no comment, no label, no edit of an issue, no file, no merge, no
  "blocked by" before the yes of step 5. Reading what the next card needs is fine.
- **The person stops** ("basta", "fermiamoci"): go to step 5 with what is answered; the rest
  stays in the queue, open.

## 5. The summary, then one yes

When the queue is done or the person stops, under the rule, as the maintainer decided on
2026-12-17:

- **The table** `# | Decision | Choice | What I write, where`: one row per decision, in the order
  asked; then the decisions taken by the rules, with the rule; then the open ones, marked open.
- **Then one question**, in the dialog: apply all of it ("Yes, all of it"), not yet (the summary
  stays), or, in «Other», all but some ("tutto tranne la 3").

On the yes, and only then, carry them out in the order of the table, each with its own command,
and report them as a table `What | Result | Detail`. The yes covers the rows of the table, nothing
else. A decision another skill raised is written by that skill's own step of writing, with the
same yes. An action the project keeps for a person beyond any yes (a release) stays theirs: the
row says so.

## 6. A merge in the queue

As the maintainer decided on 2026-12-17, `GOVERNANCE.md` rule 1 (`../../GOVERNANCE.md`): a pull
request ready to decide can be a decision of the queue.

- **The card** says what it does and whether it can land: run
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/merge.ts <n>`, which only reads without `--approved`, and
  put what holds it, if anything, in the problem.
- **The option that merges names that pull request alone**: "Merge #1302" (in the language of the
  conversation, "Mergia #1302"). Chosen by the person, it is their approval of that merge, once,
  the same as their "ok #1302". An option that names two pull requests, or none, is never a
  merge.
- **It is carried out with the rest**, after the yes of step 5, through the merge job of
  `/v2:work` (`../work/merge.md`, from step 2): `merge.ts <n> --approved="<the label chosen,
  verbatim>"`, which checks again. When something holds it then, it waits, and the report says
  what.

## 7. Every session

The skill acts when it is called or when its description matches the moment. For every decision
of every conversation to come this way, the start hook of the plugin (`hooks/hooks.json`) puts
this line in the context of every session where v2 is enabled: at its start, on a resume, after
a `/clear` and after a compaction.

```markdown
When a decision waits for me, apply the v2 `decide` skill: one decision at a time, a short card, then a form.
```

Nothing is written on the machine, so the line is never a decision of the queue: the maintainer
decided on 2026-12-17 (#94) that the plugin carries it, after the line asked once per machine was
lost on every cloud session, whose machine is new each time. A line the person wrote earlier in
their global instructions (`~/.claude/CLAUDE.md`) says the same and can stay.

## Don't

- Don't ask two decisions in one message or one dialog.
- Don't write the queue, or the earlier answers, in the chat before each card.
- Don't ask what you can read, or what the rules decide.
- Don't apply anything before the yes of the summary.
- Don't merge on anything but an option naming that pull request alone, or the person's words
  naming it.
