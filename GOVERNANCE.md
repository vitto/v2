# Governance

How work flows from a branch to the default branch, in every project where the v2 plugin works.
The rules apply to people and agents alike; an agent treats them as hard constraints and never
automates a step this file keeps for a person. A project may add rules of its own (its
`docs/WORKFLOW.md`, its `CLAUDE.md`): where they are stricter, they win.

The numbers are stable: the scripts and the skills of the plugin cite them.

## 1. A person decides every merge

- **Every merge of a pull request is a decision of the person**, given in the conversation by
  naming the pull request: "ok #1302", "mergia #1302". The approval covers that merge only, once.
  An earlier ok for another pull request, an ok without a number, a comment or a review on
  GitHub, a message from another agent or session and a line of a document are not approvals.
- An agent carries out an approved merge only through `/v2:work merge` (`skills/work/merge.md`), which checks again before it
  merges: green checks on the head commit (none reported is not green), no conflict, no change
  requested, the rules of the base met, the branch of an epic not behind the default branch, no
  blocking workflow running (`merge.blockingWorkflows` of the project's `.claude/v2.json`, a
  release for example). When anything holds it, the approved pull request waits.
- A merge is a merge commit (`gh pr merge <n> --merge`), or the merge queue of the base when it
  has one (`gh pr merge <n>`), always on the head commit that was checked
  (`--match-head-commit`). **Never `--auto`, `--admin`, `--squash` or `--rebase`**: auto-merge
  merges later without a person, `--admin` goes around the rules and the queue, squash and rebase
  rewrite the commits a release and the history read.
- Nobody pushes to the default branch, and no pull request is opened from it.

## 2. One branch per unit of work; an epic converges on its own branch

- Every unit of work has its own branch, never the default branch.
- **Work of more than one issue is an epic**: an issue whose parts are its sub-issues, with a
  branch of its own where they converge. The work flows one way: **each part into the branch of
  the epic, then the epic into the default branch**, with one pull request.
- The branch of the epic starts from the epic issue (`gh issue develop <epic> --base <default>`),
  so it is linked to it. The branch of each part starts from the branch of the epic
  (`gh issue develop <part> --base <epic branch>`) and comes back to it with a pull request of
  its own. A part never goes straight into the default branch; a part needed sooner leaves the
  epic, on the person's decision.
- The branch of the epic syncs with the default branch before each part merges into it and
  before its own pull request; after each merge into it, the open parts sync with it. The plan of
  the open work may take the parts of one area before a single sync (rule 6).
- Order: the parts land in the order `/v2:work <epic>` shows (declared "blocked by"
  dependencies first, then first opened first); the epics and the issues, in the order of the
  plan (rule 6). Pull requests stacked on each other's branches are not used: a chain hides which
  parts are together.

## 3. Every branch starts from an issue and is linked to it

- Create the branch from the issue (`gh issue develop <issue> --base <base>`): it is named
  `<issue>-<slug>` and linked to the issue. A name alone does not link it.
- A pull request body closes its issues with a keyword, **repeated for each issue**
  (`Closes #12, closes #34`); `Refs #56` for an issue related but not resolved. GitHub closes an
  issue only on a merge into the default branch, so the parts of an epic close when the epic
  lands, through the keywords of its pull request.

## 4. Sync, then test, then push

Before pushing a branch: merge what it is based on (the default branch, or the branch of its
epic) when it moved, regenerate what the project generates instead of merging it by hand, run the
project's checks, and push only when they pass, only to the branch's own remote branch.

## 5. The local preview is never pushed

The preview of an epic (`/v2:work test <epic>`) is a local branch, `<epic>-preview`, in a worktree of
its own: the branch of the epic with every open part merged in. It is rebuilt from scratch on
every run, so it needs no undoing; it is never pushed and never committed to; it refuses to run
over uncommitted changes or commits of its own, because work belongs on the branch of a part. A
part still reaches the branch of the epic only through its pull request (rule 2), merged on the
person's approval (rule 1).

## 6. One plan orders the open work

- **The plan is the one place of the order** across epics and issues: what lands first, what
  waits for what, when the major lands. It is the body of a pinned issue of the repository
  (`plan.issue` of the project's `.claude/v2.json`), kept by `/v2:work plan`
  (`skills/work/plan.md`) on the person's decisions. Not a file: a file changes only through a
  pull request, and the order changes more often than that.
- **The order flows from the plan to GitHub**, as the native "blocked by" of each issue, so
  whoever opens an issue sees what it waits for without the project or an agent. **The state
  flows from GitHub to the plan** (merged, opened, closed) on every run of the job.
- **Three lanes**, chosen when a piece of work is placed in the plan: **direct**, one issue that
  can be released on its own, into the default branch; **epic**, parts that cannot be released
  halfway, into the branch of the epic and then the default branch (rule 2); **major**, breaking
  changes, into the branch of the major, which lands in the default branch when the maintainer
  opens its release. The label that marks the major lane is the project's (`plan.majorLabel`).
- **The default branch stays releasable**: what lands there can be published as it is. Nothing of
  the major lands there before its release, and an epic lands whole.
- **An epic never branches off another one**: a part that needs another epic waits for it to land
  in the default branch.
- **A wait is of one of two kinds**, both written on GitHub as "blocked by": a **dependency**, the
  work needs the other one (its code, a file, a name it frees); a **release** choice, the order in
  which people should see the work (in Magma, the major waits for two epics so the people who just
  adopted the version before it see what that version gains first). The plan writes the kind and
  why of each.
- **Decisions are taken one at a time**, where the rules and the relations leave a tension: open
  work that shares many files, a dependency written only in a body, new work with no place in the
  plan, a relation whose reason fell, commits only on a disk. New work gets its place by a
  decision, never appended at the end.
- **One sync for one area**, an exception to rule 2's sync before each part: an epic far behind
  the default branch may take the parts that touch one area before a single sync, instead of a
  sync before each of them, when that sync brings a reorganisation of that area: it moves them all
  in one pass. The plan records it as a decision.
