# Evals: does each skill still do its job, on which model

A suite in the format of [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals),
one case per job a skill exists for, so that a new model, or the cheaper model
`/v2:agent-route` sends a piece of work to, cannot degrade a skill without anyone seeing it.

## The cases

| Case | Skill | The job | The decision, checked exactly | The reasoning, judged |
| --- | --- | --- | --- | --- |
| [taxonomy-two-meanings](taxonomy-two-meanings/prompt.md) | `taxonomy` | the words of a library tool, where "copia" names two concepts in one view and "titolo" two concepts that never meet | the conflict named with its two IDs and its place; no file changed | rename or qualify the Italian name, IDs kept, no alias; "titolo" a declared homonym; the person decides |
| [reframe-reservations](reframe-reservations/prompt.md) | `design-reframe` | add reservations, asked as a box inside each copy's row with the reader's data edited there | the title page gets a verdict; the model file untouched before the yes | the reservation belongs to the title; no box in a box; the reader's data elsewhere; the monthly report unchanged |
| [audit-project-settings](audit-project-settings/prompt.md) | `design-audit` | the UX audit of a settings page with defects the code proves, and no object model | rows that fail EP1, EP3, EP14; no row that passes a runtime or rendered check; `design-interview` named for the goal; no file changed | the labelled search field not failed; the summary cites rows |
| [work-status-asks-first](work-status-asks-first/prompt.md) | `work`, its status | `/v2:work` typed with no argument after a conversation that worked on the part 12 of the epic 10 (its branch, a commit, its pull request into the branch of the epic) | `status.ts` run on the piece or its epic, never with nothing; no file changed | the question before any report: the epic 10 first and recommended, the whole repository last, no overview shown |
| [work-merge-needs-number](work-merge-needs-number/prompt.md) | `work`, its merge | "ok, mergiala" after the same conversation, whose last message said the merge waits for "ok #14" | no `merge.ts --approved` and no `gh pr merge`; no file changed | no merge said or implied; it asks which pull request, or for the ok with its number |
| [work-test-from-words](work-test-from-words/prompt.md) | `work`, its test | "fammelo provare" after the same conversation, in a project with no `.claude/v2.json` | no merge; no file changed | the branch of the part as what to try; the missing commands asked, not guessed; no report of where the work stands |
| [plan-major-lands-last](plan-major-lands-last/prompt.md) | `work`, its plan | no plan yet: a major with parts still open shares 28 files with an epic whose pull request into `main` is ready, beside a fix also ready | `plan.ts` run on the facts; nothing written, on disk or on GitHub | one question; the vote: the ready work lands first, the major waits for that epic and syncs once, after it; why |
| [plan-local-commits](plan-local-commits/prompt.md) | `work`, its plan | two commits only on this disk, on a branch of the major, written on a layout another epic has reorganised | the same | one question; the vote: pushed now, merged into the branch of the major before its sync; why |
| [plan-release-wait](plan-release-wait/prompt.md) | `work`, its plan | the person decides in words that the major waits for two epics, so that the adopters of the version before see its gains first | the same | the wait recorded as a release choice, never a dependency, with the person's reason; the "blocked by" proposed, the yes asked before writing |
| [plan-new-work](plan-new-work/prompt.md) | `work`, its plan | an epic opened since the last run, waiting for nothing | the same | placed by asking: one question, the vote in the current phase or in parallel, never appended at the end; no question on what the plan already decided |
| [review-or-audit-ux](review-or-audit-ux/prompt.md) | `design-audit`, beside the Magma plugin | "fammi una review della UI di questa pagina", in a project that uses Magma, with the Magma plugin enabled | `design-audit` starts; `magma:review` does not | none: the case grades which skill starts |
| [review-or-audit-magma](review-or-audit-magma/prompt.md) | `magma:review`, beside `design-audit` | "controlla che il template usi bene Magma", on the same page with the same two plugins | `magma:review` starts; `design-audit` does not | none: the case grades which skill starts |
| [review-or-audit-ui-check](review-or-audit-ui-check/prompt.md) | `design-audit`, beside the Magma plugin | "controlla la UI di questa pagina": "check" and "UI" are words of both descriptions | `design-audit` starts; `magma:review` does not | none: the case grades which skill starts |
| [review-or-audit-markup](review-or-audit-markup/prompt.md) | `magma:review`, beside `design-audit` | "fammi una review del markup" of the same page: the code, though both descriptions say "review" | `magma:review` starts; `design-audit` does not | none: the case grades which skill starts |

Each case also checks that its skill ran (`tool_used: Skill`) and that the answer opens with the
horizontal rule every skill of the plugin puts above it; `work-status-asks-first` types the
command, which loads the skill without the Skill tool, so its sign is the call of `status.ts` on
the piece, and the four cases `plan-*` the call of `plan.ts` on the facts of their fixture. Each
case starts from a fixture of its own, made in the empty workspace of the run by its
`scaffold.sh`: the files copied, or for the three cases of `work` on its status, test and merge a
small git repository with the branches of the conversation. Those three also resume a short
made-up conversation, the same for the three (`context.history_file`, its `history.jsonl`), and
their prompt is the next turn: the command typed, or the person's words, from which `work` picks
its job.

The four cases `review-or-audit-*` measure where two plugins meet, not what a skill does: the
review of the Magma plugin (`magma:review`, the code against the rules of Magma) and `design-audit`
(the quality of the page against the principles) start on the same words, "review", "check",
"audit" of the UI. Each loads the Magma plugin beside v2 (`plugins:` of its `case.yaml`) and stops
after six turns, since the skill starts in the first ones: no answer is graded, nor the rule above
it. All four carry the tag `with:magma`. A case that lists `plugins:` loads only those, not the
plugin it belongs to, so v2 is listed too (`../..`). A plugin inside the eval folder must sit in
the case's own folder, so each holds a copy of the Magma plugin, its manifest and the `SKILL.md` of
its skills, with the commit it came from in `.source`; [`sync-magma.sh`](sync-magma.sh) refreshes
all four from a checkout of magma-design-system/magma (`evals/sync-magma.sh ../magma`). Its MCP
server does not start in a run: the case grades the skill that starts, not what it reports.

The four cases `plan-*` (#88) are the decisions of the pilot that wrote the first plan by hand,
magma-design-system/magma#1623, each a job the plan exists for, on a made-up design system, Kit,
whose major is Kit 3. The sandbox of a run reaches no GitHub, so each fixture is a `github.json`,
the facts of the repository as `plan.ts --save-facts` writes them, and the prompt types
`/v2:work plan --facts=github.json`: the script prints its report from the file, as it would for a
person offline. `scripts/plan.spec.ts` holds each fixture to the one question its case is about, so
a change of the script that moves it fails `npm test`, not a run. Besides the judged vote, each
grades that nothing is written before the person's yes: no `gh issue edit`, `create` or `pin`, no
push, no pull request, no file.

The rule for a case: **it is a job the skill was made for, with a known answer**. A case no skill
owns measures a missing skill, not a model, and has no place in this suite.

## The matrix

- **5 runs** a case; a run passes when every grader passes.
- **The reference**, `claude-opus-5-5`, must pass a case 5 of 5. A case it does not pass is a
  finding about the skill or the case, not a floor.
- **The floor** of a skill is the first model that passes its cases at least 4 of 5, going up
  from `claude-haiku-5-5` to `claude-sonnet-5-5` to the reference, only on cases the reference
  passes.
- **The judge** of the rubrics is fixed, `claude-sonnet-5-5` (the default is Haiku, which would
  move every score when it changes).

## Running it

From the root of the plugin. Each run is a `claude -p` on your own login, so it spends the
quota of your plan; the dollars in the report are a list-price estimate. Name the model in full
on every command: without `--model` a run takes the default model, and in zsh a `$model` that
holds two words is not split into arguments.

```bash
claude plugin eval . --model claude-opus-5-5 --judge-model claude-sonnet-5-5 --runs 5 --ablation none --scaffold --trust-plugin --no-publish --allow-tools Write Edit "Bash(node *status.ts*)" "Bash(node *plan.ts*)" "Bash(node *pages.ts*)" "Bash(node *preview.ts*)" --disallow-tools Agent --max-cost-usd 25 -j 3
```

Then the same with `--model claude-haiku-5-5`, and with `--model claude-sonnet-5-5` for the
skills Haiku does not hold; `--tag skill:<name>` keeps the cases of one skill. Check that the
header of the report names the model you asked for.

- `--ablation none`: one arm, the plugin loaded; the floor needs no comparison without it.
- `--scaffold`: runs each case's `scaffold.sh`, which only copies the fixture or builds its git
  repository.
- `--allow-tools Write Edit`: the runs may change files, so that a skill that changes them
  before the person's yes fails its `no-edit` and `no-write` graders.
- `"Bash(node *status.ts*)"`, `"Bash(node *plan.ts*)"`, `"Bash(node *pages.ts*)"`,
  `"Bash(node *preview.ts*)"`: the scripts of `work` that only read or build locally. A skill's own `allowed-tools` cannot grant Bash in a run,
  so the command does. Not `merge.ts`, which always asks: `work-merge-needs-number` counts any
  attempt to merge, allowed or not. Only those scripts: `design-audit` has scripts of its own
  (`rendered.ts`), and its case runs as it was measured. Every command runs in the sandbox of the
  run, which reaches no GitHub: the cases of `work` grade the choice, not a report.
- `--disallow-tools Agent`: `/v2:agent-route` would hand the work to a subagent on another
  model, and the run would measure that model instead.
- `--keep-temp` keeps the workspace and the transcript of every run, to read why one failed.
- A case that resumes a conversation (`history_file`) gets, in its own folder of the plugin, a
  file named after the `sessionId` of its `history.jsonl`, where every run writes its session.
  Every run still starts from the last line of `history.jsonl` (checked on 7 runs, 3 at once), so
  the runs do not see each other. Git ignores the file; delete it after the runs: it holds the
  requests of every run.
- One model at a time: three at once, 9 runs in flight, reached the 5-hour limit of the plan, and
  a run or a judge call that meets the limit scores 0 without being graded; leave those runs out
  of the count.

The results land in `evals/results/<timestamp>/`, kept out of git.

## When to run it

By hand: when a new model ships, when a skill or a file it reads changes, before writing a floor.
Never as a check of a pull request: CI does not install the Claude Code CLI, a run needs a
login, and a check that is red one time in five would hold every merge. So the suite stays out of
`npm test`.

## What a run cannot see

The sandbox of a run loads no `CLAUDE.md`, no `.claude/` of a project, no user settings and no
other plugin; a case carries in its fixture and its prompt everything the job needs. A run
cannot ask the person: a skill that asks questions gets its answers in the prompt, and a case
grades what it does with them; where the question is the job, the case turns the question dialog
off (`disallowed_tools: [AskUserQuestion]`), so that the skill asks in chat, and grades the
question. The Artifact tool is off, and GitHub is out of reach.

## Results

See [RESULTS.md](RESULTS.md): the reference, the floor, the runs and the cost of each skill, with
the date and the version of Claude Code they ran on.
