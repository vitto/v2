/*
  The plan of the open work: the order of the epics and issues of a repository, kept in the body
  of a pinned issue, as the maintainer set it in the pilot of 2026-11-30
  (magma-design-system/magma#1623, vitto/v2#88). Pure functions: the format of the body, read
  back; what changed on GitHub since the last run; the relations of the plan against the native
  "blocked by"; the questions where the rules leave a tension; the report. scripts/lib/github.ts
  reads the facts (`readPlanFacts`), scripts/plan.ts prints the report, and the plan job of
  /v2:work (skills/work/plan.md) asks the questions one at a time and writes the answers.

  The rules are GOVERNANCE.md rule 6. Each criterion below, and where it comes from:

  - the work in flight: every open epic (an issue with sub-issues, rule 2) and every open pull
    request; an issue with neither is the backlog and stays out of the plan. The pilot's plan
    held exactly these: the open epics and the open pull requests, no issue without one;
  - a unit of work: a number leads to its unit, a part to its epic, a pull request to the issue it
    closes with a keyword (else the number its branch starts with, rule 3, else the epic whose
    branch it goes into), an issue to its epic when it is a part of one;
  - the lane, from the structure and the labels only, nothing read from the content: major, an
    epic labelled with `plan.majorLabel` of .claude/v2.json (Magma: `breaking change`), its parts
    and the pull requests into its branch; epic, any other epic, its parts and the pull requests
    into its branch; direct, the rest. Without `plan.majorLabel` the rules cannot tell a major
    from an epic, and the lane of the plan stands;
  - the last run: when the body of the plan issue was last edited (`lastEditedAt`), else when it
    was created. What changed since: issues and pull requests opened, closed or merged after it;
  - a step of the sequence is done when every number of its row is: an issue closed, a pull
    request merged or closed. A row with no number (a sync) is done when the person says so;
  - the relations: each row of Relations against the native "blocked by" of GitHub. The order
    flows from the plan to GitHub: a row missing on GitHub is to write (`gh issue edit <work>
    --add-blocked-by <n>`), unless GitHub says someone removed it after the last run (a
    `BlockedByRemovedEvent`): then the person decides. A "blocked by" on GitHub with no row is
    asked when it was added after the last run (a `BlockedByAddedEvent`), else listed. A
    relation between two parts of one epic, or between an epic and its own part, is the order of
    the epic (scripts/lib/epic.ts), not the plan's;
  - a wait met: what it waits for closed as completed, or merged; a reason fallen: closed as not
    planned or as a duplicate, or a pull request closed without a merge (the pilot's fourth kind
    of decision, "a relation whose reason fell");
  - settled: a row of Relations, or a decision of the plan, that names both numbers or their
    units. A tension is asked once: its answer goes into the plan, which settles it;
  - shared files: what a unit changes, an epic its branch against the default branch (both
    paths of a rename) and its open pull requests, a pull request its files. A pair sharing
    `MANY_FILES` or more, with no relation and not settled, is asked when the plan does not order
    it yet (both in the same phase, or one of them not in the plan);
  - a dependency written only in a body: the words of `WAIT_WORDS` before a number, or a column
    of a table whose header is one of them, in the body of a unit in flight edited since the last
    run, toward work outside its own epic, still open, with no "blocked by" and not settled. The
    words are a rule, the decision is the person's: the line is quoted as it is;
  - local work: a branch with commits no remote holds is work that can be lost (scripts/lib/
    worktrees.ts); asked on every run until it is pushed.
*/
import type { Run } from './github.ts';
import { closes, holds, type PullRequest } from './epic.ts';
import { cell, plural, ref, rule, short, table } from './markdown.ts';

export type Lane = 'direct' | 'epic' | 'major';

/** An issue as the plan reads it; an epic when it has parts. */
export interface Issue {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  /** COMPLETED, NOT_PLANNED, DUPLICATE, REOPENED; null while open. */
  stateReason: string | null;
  createdAt: string;
  closedAt: string | null;
  /** When its body was last edited; null when never. */
  editedAt: string | null;
  labels: string[];
  /** The epic it is a part of. */
  parent: number | null;
  /** Its sub-issues: one at least makes it an epic. */
  parts: { number: number; state: 'OPEN' | 'CLOSED' }[];
  /** Its native "blocked by". */
  blockedBy: { number: number; state: 'OPEN' | 'CLOSED' }[];
  /** When each "blocked by" was added or removed (the last 30 events). */
  dependencyEvents: { kind: 'added' | 'removed'; number: number; at: string }[];
  /** The branches linked to it. */
  branches: string[];
  body: string;
  /** An open epic with one linked branch: how far that branch is behind the default branch. */
  behind: number | null;
  /** An open epic with one linked branch: the files its branch changes (the first 300). */
  files: string[];
  /** An open epic with one linked branch: its parts with a pull request merged into that branch (scripts/lib/epic.ts, `belongsTo`). */
  partsMerged: number[];
}

export interface Pull extends PullRequest {
  closedAt: string | null;
  /** From a fork. */
  fork: boolean;
}

/** A branch of this disk with commits no remote holds. */
export interface LocalWork {
  branch: string;
  /** The worktree it is checked out in, else null. */
  dir: string | null;
  commits: number;
  /** The files those commits touch. */
  files: string[];
  /** The remote branch it is fewest commits away from: the one it was made from. */
  nearest: string | null;
}

export interface PlanIssue {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  pinned: boolean;
  createdAt: string;
  editedAt: string | null;
  body: string;
}

/** Everything the plan job reads, as scripts/lib/github.ts and the local git give it; `--save-facts` writes it as JSON. */
export interface Facts {
  repo: { owner: string; name: string };
  /** When the facts were read. */
  readAt: string;
  defaultBranch: string;
  /** `plan.issue` of .claude/v2.json. */
  planNumber: number | null;
  /** `plan.majorLabel` of .claude/v2.json. */
  majorLabel: string | null;
  /** The plan issue, null when there is none or it could not be read. */
  plan: PlanIssue | null;
  /** The open issues, those closed since the last run, and every issue the plan names. */
  issues: Issue[];
  /** The open pull requests, those merged or closed since the last run, and every one the plan names. */
  pulls: Pull[];
  /** The latest release, and the commits of the default branch since it. */
  release: { tag: string; publishedAt: string; commitsSince: number | null } | null;
  /** The runs of `merge.blockingWorkflows` not finished: a release running. */
  running: Run[];
  local: LocalWork[];
}

// ---------------------------------------------------------------------------------------------
// The format of the body, as #1623 writes it

/** A row of the sequence. */
export interface Step {
  /** The heading of its phase, as written: `Phase 1 - now`, `In parallel`. */
  phase: string;
  /** The place of its phase among the ordered phases, from 0; null for the work in parallel. */
  phaseIndex: number | null;
  /** The number of its column `#`, when the table has one. */
  step: number | null;
  /** The place of the row in the whole sequence, from 0. */
  index: number;
  work: string;
  numbers: number[];
  lane: string;
  waitsFor: string;
}

export type Kind = 'dependency' | 'release';

/** A row of Relations. */
export interface Relation {
  work: number[];
  waitsFor: number[];
  kind: Kind | null;
  why: string;
  source: string;
}

export interface Decision {
  number: number | null;
  title: string;
  date: string | null;
  text: string;
  /** The issue and pull request numbers it names. */
  numbers: number[];
  /** The branch names it writes in backticks. */
  branches: string[];
}

export interface Plan {
  /** The date of the line `Updated <date>.`. */
  updated: string | null;
  steps: Step[];
  relations: Relation[];
  decisions: Decision[];
  /** Every number the body names, anywhere. */
  numbers: Set<number>;
  /** The `##` sections, as written. */
  sections: string[];
}

/** The sections of the body, in English whatever the language of the project, so the job reads them back. */
export const SECTIONS = { lanes: 'The lanes', sequence: 'The sequence', relations: 'Relations', decisions: 'Decisions' };

const NUMBER = /#(\d+)\b/g;

/** The issue and pull request numbers a text names, in order, once each. */
export const numbersIn = (text: string): number[] => [
  ...new Set([...text.matchAll(NUMBER)].map((match) => Number(match[1]))),
];

/** The cells of a table row, split on the pipes that are not escaped. */
export const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((one) => one.trim());

const isSeparator = (line: string): boolean => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line.trim());

/** The tables of a block of lines: a header and its rows, by column name in lower case. */
const tablesOf = (lines: string[]): Record<string, string>[][] => {
  const out: Record<string, string>[][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|') || !isSeparator(lines[i + 1] ?? '')) continue;
    const header = cells(lines[i]).map((name) => name.toLowerCase());
    const rows: Record<string, string>[] = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith('|'); j++) {
      const values = cells(lines[j]);
      rows.push(Object.fromEntries(header.map((name, k) => [name, values[k] ?? ''])));
    }
    out.push(rows);
    i = j - 1;
  }
  return out;
};

/** Reads the body of a plan issue back. */
export const parsePlan = (body: string): Plan => {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const sections: string[] = [];
  const blocks = new Map<string, { heading: string; lines: string[] }[]>();
  let section = '';
  let sub: { heading: string; lines: string[] } = { heading: '', lines: [] };
  for (const line of lines) {
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    const h3 = /^###\s+(.+?)\s*$/.exec(line);
    if (h2 && !line.startsWith('###')) {
      section = h2[1];
      sections.push(section);
      sub = { heading: '', lines: [] };
      blocks.set(section, [sub]);
    } else if (h3) {
      sub = { heading: h3[1], lines: [] };
      blocks.set(section, [...(blocks.get(section) ?? []), sub]);
    } else sub.lines.push(line);
  }
  const find = (name: string) =>
    [...blocks.entries()].find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? [];

  const steps: Step[] = [];
  let phaseIndex = 0;
  for (const block of find(SECTIONS.sequence)) {
    if (!block.heading) continue;
    const parallel = /parallel/i.test(block.heading);
    for (const rows of tablesOf(block.lines))
      for (const row of rows) {
        const work = row.work ?? '';
        steps.push({
          phase: block.heading,
          phaseIndex: parallel ? null : phaseIndex,
          step: /^\d+$/.test(row['#'] ?? '') ? Number(row['#']) : null,
          index: steps.length,
          work,
          numbers: numbersIn(work),
          lane: row.lane ?? '',
          waitsFor: row['waits for'] ?? row.note ?? '',
        });
      }
    if (!parallel) phaseIndex++;
  }

  const relations: Relation[] = [];
  for (const block of find(SECTIONS.relations))
    for (const rows of tablesOf(block.lines))
      for (const row of rows) {
        const kind = (row.kind ?? '').trim().toLowerCase();
        relations.push({
          work: numbersIn(row.work ?? ''),
          waitsFor: numbersIn(row['waits for'] ?? ''),
          kind: kind.startsWith('dependency') ? 'dependency' : kind.startsWith('release') ? 'release' : null,
          why: row.why ?? '',
          source: row.source ?? '',
        });
      }

  const decisions: Decision[] = find(SECTIONS.decisions)
    .filter((block) => block.heading)
    .map((block) => {
      const head = /^(?:(\d+)\.\s*)?(.*?)(?:\s*\((\d{4}-\d{2}-\d{2})\))?$/.exec(block.heading);
      const text = block.lines.join('\n').trim();
      const all = `${block.heading}\n${text}`;
      return {
        number: head?.[1] ? Number(head[1]) : null,
        title: head?.[2] ?? block.heading,
        date: head?.[3] ?? null,
        text,
        numbers: numbersIn(all),
        branches: [...new Set([...all.matchAll(/`([\w./-]+)`/g)].map((match) => match[1]))],
      };
    });

  return {
    updated: /^Updated (\d{4}-\d{2}-\d{2})\.?\s*$/m.exec(body)?.[1] ?? null,
    steps,
    relations,
    decisions,
    numbers: new Set(numbersIn(body)),
    sections,
  };
};

// ---------------------------------------------------------------------------------------------
// The work, its units and its lanes

/**
 * How many files two pieces of work share before the plan has to order them: below it, the one
 * that lands second takes the other in with a small sync. The pilot asked about the pair of
 * Magma 3 and the studio architecture, 28 files (decision 1 of #1623), and about no pair under
 * ten; the report of an epic warns about any file two open pull requests share
 * (scripts/lib/epic.ts), which is the scale of one merge, not of the order of the work.
 */
export const MANY_FILES = 10;

/**
 * The words that say one piece of work waits for another, before its number (`after #1292`), or
 * as the header of a column of a table (the parts of #1364: "Waits for"). A rule, not a reading:
 * the line is quoted to the person, who decides.
 */
export const WAIT_WORDS = ['after', 'waits for', 'wait for', 'blocked by', 'depends on', 'needs', 'requires', 'once'];

const WAIT_BEFORE = new RegExp(`\\b(?:${WAIT_WORDS.map((w) => w.replace(/ /g, '\\s+')).join('|')})\\s+(?:the\\s+\\w+\\s+of\\s+)?#(\\d+)`, 'gi');

/** The world the analysis looks things up in. */
export interface World {
  facts: Facts;
  plan: Plan | null;
  /** The last run: when the body of the plan was last edited, else created; null without a plan. */
  since: string | null;
  issue: (n: number) => Issue | undefined;
  pull: (n: number) => Pull | undefined;
  isEpic: (n: number) => boolean;
  /** The epic whose branch a branch name is. */
  epicOfBranch: (branch: string) => number | undefined;
  /** The issues a pull request belongs to. */
  issuesOf: (pr: Pull) => number[];
  /** The unit a number leads to. */
  unit: (n: number) => number;
}

export const worldOf = (facts: Facts): World => {
  const issues = new Map(facts.issues.map((one) => [one.number, one]));
  const pulls = new Map(facts.pulls.map((one) => [one.number, one]));
  const isEpic = (n: number) => (issues.get(n)?.parts.length ?? 0) > 0;
  const branches = new Map<string, number>();
  for (const one of facts.issues)
    if (one.parts.length && one.branches.length === 1) branches.set(one.branches[0], one.number);
  const issuesOf = (pr: Pull): number[] => {
    const byName = /^(\d+)-/.exec(pr.headRefName)?.[1];
    return [
      ...new Set([
        ...closes(pr.body),
        ...(byName ? [Number(byName)] : []),
        ...facts.issues.filter((one) => one.branches.includes(pr.headRefName)).map((one) => one.number),
      ]),
    ].filter((n) => n !== pr.number);
  };
  const unitOfIssue = (n: number): number => {
    const parent = issues.get(n)?.parent;
    return parent && isEpic(parent) ? parent : n;
  };
  const unit = (n: number): number => {
    const pr = pulls.get(n);
    if (!pr) return unitOfIssue(n);
    const into = branches.get(pr.baseRefName);
    if (into) return into;
    const of = issuesOf(pr).find((one) => issues.has(one));
    return of ? unitOfIssue(of) : n;
  };
  const plan = facts.plan ? parsePlan(facts.plan.body) : null;
  return {
    facts,
    plan,
    since: facts.plan ? (facts.plan.editedAt ?? facts.plan.createdAt) : null,
    issue: (n) => issues.get(n),
    pull: (n) => pulls.get(n),
    isEpic,
    epicOfBranch: (branch) => branches.get(branch),
    issuesOf,
    unit,
  };
};

/** The lane of a unit by the rules, and the rule that gave it. */
export const laneOf = (world: World, n: number): { lane: Lane; why: string } => {
  const u = world.unit(n);
  const label = world.facts.majorLabel;
  const issue = world.issue(u);
  if (issue && world.isEpic(u)) {
    if (label && issue.labels.includes(label)) return { lane: 'major', why: `an epic labelled \`${label}\`` };
    return { lane: 'epic', why: 'an issue with sub-issues' };
  }
  return { lane: 'direct', why: world.pull(u) ? 'a pull request with no epic' : 'one issue, no sub-issues' };
};

/** Whether a number is done: an issue closed, a pull request merged or closed. Unknown numbers are not. */
export const isDone = (world: World, n: number): boolean => {
  const pr = world.pull(n);
  if (pr) return pr.state !== 'OPEN';
  return world.issue(n)?.state === 'CLOSED';
};

/** Whether a number closed without its work landing: not planned, a duplicate, a pull request closed unmerged. */
const fell = (world: World, n: number): boolean => {
  const pr = world.pull(n);
  if (pr) return pr.state === 'CLOSED';
  const issue = world.issue(n);
  return issue?.state === 'CLOSED' && (issue.stateReason === 'NOT_PLANNED' || issue.stateReason === 'DUPLICATE');
};

const after = (at: string | null | undefined, since: string | null): boolean => !!at && (!since || at > since);

/** The units of the work in flight: every open epic and the unit of every open pull request. */
export const inFlight = (world: World): number[] => {
  const units = new Set<number>();
  for (const one of world.facts.issues) if (one.state === 'OPEN' && one.parts.length) units.add(one.number);
  for (const pr of world.facts.pulls) if (pr.state === 'OPEN') units.add(world.unit(pr.number));
  return [...units].sort((a, b) => a - b);
};

/** The open pull requests of a unit. */
const pullsOfUnit = (world: World, u: number): Pull[] =>
  world.facts.pulls.filter((pr) => pr.state === 'OPEN' && world.unit(pr.number) === u);

/** The files a unit changes: an epic its branch and its open pull requests, else its open pull requests. */
export const filesOf = (world: World, u: number): Set<string> =>
  new Set([...(world.issue(u)?.files ?? []), ...pullsOfUnit(world, u).flatMap((pr) => pr.files)]);

/** Whether the plan names a unit: the number, or any number that leads to it. */
const named = (world: World, u: number): boolean =>
  !!world.plan && [...world.plan.numbers].some((n) => n === u || world.unit(n) === u);

/** Whether a row of Relations or a decision names both, by number or by unit. */
export const settled = (world: World, a: number, b: number): boolean => {
  if (!world.plan) return false;
  const hits = (numbers: number[], n: number) => numbers.some((m) => m === n || world.unit(m) === world.unit(n));
  return (
    world.plan.relations.some((r) => hits([...r.work, ...r.waitsFor], a) && hits([...r.work, ...r.waitsFor], b)) ||
    world.plan.decisions.some((d) => hits(d.numbers, a) && hits(d.numbers, b))
  );
};

/** Where a number stands in the sequence: the first row that names it, or its unit. */
export const positionOf = (world: World, n: number): Step | undefined =>
  world.plan?.steps.find((s) => s.numbers.includes(n)) ??
  world.plan?.steps.find((s) => s.numbers.some((m) => world.unit(m) === world.unit(n)));

/** `phase 1, step 3`, or the phase alone. */
export const placeText = (s: Step): string => (s.step === null ? s.phase : `${s.phase}, step ${s.step}`);

// ---------------------------------------------------------------------------------------------
// The analysis

export interface Change {
  number: number;
  kind: 'issue' | 'pull';
  title: string;
  url: string;
  what: string;
  at: string;
  /** Where the plan names it, or the unit that leads to it. */
  where: string;
}

export type RelationTodo = 'holds' | 'write' | 'met' | 'done' | 'ask' | 'listed';

export interface RelationRow {
  work: number;
  waitsFor: number;
  kind: Kind | null;
  inPlan: boolean;
  onGitHub: boolean;
  todo: RelationTodo;
  note: string;
}

export interface SharedPair {
  a: number;
  b: number;
  files: number;
  order: string;
}

export type QuestionKind =
  | 'local-work'
  | 'new-work'
  | 'reason-fell'
  | 'removed-on-github'
  | 'relation-not-in-plan'
  | 'body-dependency'
  | 'shared-files'
  | 'lane'
  | 'order';

export interface Question {
  kind: QuestionKind;
  /** What it is about, for the heading. */
  about: string;
  numbers: number[];
  facts: string[];
  options: string[];
}

export interface Analysis {
  units: number[];
  changes: Change[];
  doneSteps: Step[];
  relations: RelationRow[];
  outside: number[];
  shared: SharedPair[];
  draft: { phase: string; units: number[] }[];
  questions: Question[];
  writes: string[];
}

/** One line on a unit: its kind, its lane, how far it is. */
export const unitLine = (world: World, u: number): string => {
  const issue = world.issue(u);
  const pr = world.pull(u);
  const { lane } = laneOf(world, u);
  const bits: string[] = [];
  if (issue && world.isEpic(u)) {
    // a part merged into the branch of the epic stays open until the epic lands (rule 3)
    const left = issue.parts.filter((p) => p.state === 'OPEN' && !issue.partsMerged.includes(p.number)).length;
    bits.push(
      `${lane === 'major' ? 'the major' : 'an epic'}, ${left ? `${left} of ${issue.parts.length} parts not merged yet` : `all ${issue.parts.length} parts merged`}`,
    );
    if (issue.behind) bits.push(`its branch ${issue.behind} commits behind \`${world.facts.defaultBranch}\``);
  } else bits.push(pr ? 'a pull request' : 'an issue');
  for (const one of pullsOfUnit(world, u).filter((p) => p.baseRefName === world.facts.defaultBranch)) {
    const held = holds(one, [], one.baseRefName);
    bits.push(`#${one.number} into \`${one.baseRefName}\` ${held.length ? `waits: ${held.join(', ')}` : 'ready'}`);
  }
  const title = issue?.title ?? pr?.title ?? '';
  return `#${u} ${short(title, 70)}: ${bits.join('; ')}`;
};

/** One line on a number: its unit's line, or the number and the unit it leads to. */
export const numberLine = (world: World, n: number): string => {
  const u = world.unit(n);
  if (u === n) return unitLine(world, n);
  const title = world.issue(n)?.title ?? world.pull(n)?.title ?? '';
  return `#${n} ${short(title, 60)}, ${world.pull(n) ? 'a pull request of' : 'a part of'} ${unitLine(world, u)}`;
};

/** What happened to a number after the last run, newest last. */
const eventsOf = (world: World, n: number): { what: string; at: string }[] => {
  const since = world.since;
  const out: { what: string; at: string }[] = [];
  const pr = world.pull(n);
  if (pr) {
    if (after(pr.createdAt, since)) out.push({ what: `opened into \`${pr.baseRefName}\``, at: pr.createdAt });
    if (pr.state === 'MERGED' && after(pr.mergedAt, since)) out.push({ what: `merged into \`${pr.baseRefName}\``, at: pr.mergedAt ?? '' });
    if (pr.state === 'CLOSED' && after(pr.closedAt, since)) out.push({ what: 'closed without a merge', at: pr.closedAt ?? '' });
    return out;
  }
  const issue = world.issue(n);
  if (!issue) return out;
  if (after(issue.createdAt, since)) out.push({ what: 'opened', at: issue.createdAt });
  if (issue.state === 'CLOSED' && after(issue.closedAt, since))
    out.push({
      what: issue.stateReason === 'NOT_PLANNED' ? 'closed as not planned' : issue.stateReason === 'DUPLICATE' ? 'closed as a duplicate' : 'closed',
      at: issue.closedAt ?? '',
    });
  return out;
};

/** The pairs of units that share files, the most first. */
export const sharedPairs = (world: World, units: number[]): { a: number; b: number; files: number }[] => {
  const files = new Map(units.map((u) => [u, filesOf(world, u)]));
  const out: { a: number; b: number; files: number }[] = [];
  for (let i = 0; i < units.length; i++)
    for (let j = i + 1; j < units.length; j++) {
      const a = files.get(units[i]) as Set<string>;
      const b = files.get(units[j]) as Set<string>;
      const count = [...a].filter((file) => b.has(file)).length;
      if (count) out.push({ a: units[i], b: units[j], files: count });
    }
  return out.sort((x, y) => y.files - x.files || x.a - y.a);
};

/** The "blocked by" of GitHub between units, a part lifted to its epic only for matching. */
const githubEdges = (world: World): { work: number; waitsFor: number; state: 'OPEN' | 'CLOSED'; addedAt: string | null }[] =>
  world.facts.issues
    .filter((one) => one.state === 'OPEN')
    .flatMap((one) =>
      one.blockedBy
        .filter((b) => world.unit(b.number) !== world.unit(one.number))
        .map((b) => ({
          work: one.number,
          waitsFor: b.number,
          state: b.state,
          addedAt:
            one.dependencyEvents
              .filter((e) => e.kind === 'added' && e.number === b.number)
              .map((e) => e.at)
              .sort()
              .pop() ?? null,
        })),
    );

/** Whether two units wait one for the other, in the plan or on GitHub. */
const related = (world: World, a: number, b: number): boolean => {
  const ua = world.unit(a);
  const ub = world.unit(b);
  const pair = (x: number, y: number) => {
    const ux = world.unit(x);
    const uy = world.unit(y);
    return (ux === ua && uy === ub) || (ux === ub && uy === ua);
  };
  return (
    githubEdges(world).some((e) => pair(e.work, e.waitsFor)) ||
    !!world.plan?.relations.some((r) => r.work.some((x) => r.waitsFor.some((y) => pair(x, y))))
  );
};

/** The sentence of a line that holds a position, cut at `.`, `;` or the end of the line. */
const sentenceAt = (line: string, at: number): string => {
  const start = Math.max(line.lastIndexOf('. ', at), line.lastIndexOf('; ', at));
  const ends = [line.indexOf('. ', at), line.indexOf('; ', at)].filter((i) => i >= 0);
  return line.slice(start < 0 ? 0 : start + 2, ends.length ? Math.min(...ends) + 1 : line.length).trim();
};

/**
 * The places of a body that say one piece of work waits for another number (`WAIT_WORDS`), as
 * candidates for the person: the row of a table whose column is one of the words (its first
 * number is the work), or the sentence where a word stands before the number (the work is the
 * only other number of that line, if any).
 */
export const bodyWaits = (body: string): { waitsFor: number; line: string; part: number | null }[] => {
  const out: { waitsFor: number; line: string; part: number | null }[] = [];
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  for (const rows of tablesOf(lines))
    for (const row of rows) {
      const column = Object.keys(row).find((name) => WAIT_WORDS.some((w) => name === w || name === w.replace(/s$/, '')));
      if (!column) continue;
      const values = Object.values(row);
      const first = values.map(numbersIn).find((list) => list.length)?.[0] ?? null;
      for (const n of numbersIn(row[column]))
        out.push({ waitsFor: n, part: first, line: `${values[0]} ... ${column}: ${row[column]}` });
    }
  for (const line of lines) {
    if (line.trim().startsWith('|')) continue;
    for (const match of line.matchAll(WAIT_BEFORE)) {
      const n = Number(match[1]);
      const others = numbersIn(line).filter((m) => m !== n);
      out.push({ waitsFor: n, part: others.length === 1 ? others[0] : null, line: sentenceAt(line, match.index ?? 0) });
    }
  }
  return out;
};

/** The command that writes a relation of the plan on GitHub: `--add-blocked-by` came with gh 2.94.0 (its release notes). */
export const writeCommand = (world: World, work: number, waitsFor: number): string =>
  `gh issue edit ${work} -R ${world.facts.repo.owner}/${world.facts.repo.name} --add-blocked-by ${waitsFor}`;

/** A sequence drafted by the rules, for a repository with no plan yet. */
export const draftOf = (world: World, units: number[]): { phase: string; units: number[] }[] => {
  const waits = new Map<number, Set<number>>(units.map((u) => [u, new Set()]));
  for (const e of githubEdges(world)) {
    const a = world.unit(e.work);
    const b = world.unit(e.waitsFor);
    if (e.state === 'OPEN' && waits.has(a) && waits.has(b) && a !== b) waits.get(a)?.add(b);
  }
  const major = new Set(units.filter((u) => laneOf(world, u).lane === 'major'));
  // a pull request from a fork waits for its author, not for the order (the pilot: "In parallel")
  const fork = new Set(
    units.filter((u) => {
      const prs = pullsOfUnit(world, u);
      return !world.isEpic(u) && prs.length > 0 && prs.every((pr) => pr.fork) && !(waits.get(u)?.size ?? 0);
    }),
  );
  // what waits, directly or not, for the major lands after it
  const afterMajor = new Set<number>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const u of units)
      if (!major.has(u) && !afterMajor.has(u) && [...(waits.get(u) ?? [])].some((b) => major.has(b) || afterMajor.has(b))) {
        afterMajor.add(u);
        grew = true;
      }
  }
  const placed = new Set<number>();
  const phases: { phase: string; units: number[] }[] = [];
  const layer = (pool: number[], name: (i: number) => string) => {
    let left = pool.filter((u) => !placed.has(u));
    for (let i = 0; left.length; i++) {
      const ready = left.filter((u) => [...(waits.get(u) ?? [])].every((b) => placed.has(b) || !waits.has(b)));
      if (!ready.length) {
        phases.push({ phase: 'In a cycle of waits: a question', units: left });
        for (const u of left) placed.add(u);
        return;
      }
      phases.push({ phase: name(i), units: ready });
      for (const u of ready) placed.add(u);
      left = left.filter((u) => !placed.has(u));
    }
  };
  layer(units.filter((u) => !major.has(u) && !afterMajor.has(u) && !fork.has(u)), (i) => `Phase ${i + 1}`);
  const before = phases.length;
  layer([...major], (i) => `Phase ${before + i + 1} - the major`);
  const atMajor = phases.length;
  layer([...afterMajor], (i) => `Phase ${atMajor + i + 1} - after the major`);
  if (fork.size) phases.push({ phase: 'In parallel', units: [...fork] });
  return phases;
};

/** Everything the report says, from the facts. */
export const analyse = (world: World): Analysis => {
  const { facts, plan, since } = world;
  const units = inFlight(world);
  const questions: Question[] = [];
  const writes: string[] = [];

  // what changed on GitHub since the last run, on the work the plan names
  const changes: Change[] = [];
  if (plan) {
    const seen = new Set<number>();
    const candidates = [...facts.issues.map((one) => one.number), ...facts.pulls.map((one) => one.number)];
    for (const n of candidates) {
      if (seen.has(n)) continue;
      seen.add(n);
      const pr = world.pull(n);
      const leads = [n, world.unit(n), ...(pr ? world.issuesOf(pr) : [])];
      const hit = leads.find((m) => plan.numbers.has(m));
      if (hit === undefined) continue;
      for (const event of eventsOf(world, n)) {
        const step = positionOf(world, hit);
        changes.push({
          number: n,
          kind: pr ? 'pull' : 'issue',
          title: pr?.title ?? world.issue(n)?.title ?? '',
          url: pr?.url ?? world.issue(n)?.url ?? '',
          what: event.what,
          at: event.at,
          where: `${hit === n ? '' : `through #${hit}, `}${step ? placeText(step) : 'named in the plan'}`,
        });
      }
    }
    changes.sort((a, b) => a.at.localeCompare(b.at) || a.number - b.number);
  }
  const doneSteps = (plan?.steps ?? []).filter((s) => s.numbers.length && s.numbers.every((n) => isDone(world, n)));

  // local work: it can be lost
  for (const local of facts.local) {
    const owner = world.epicOfBranch(local.branch) ?? (/^(\d+)-/.exec(local.branch) ? world.unit(Number(/^(\d+)-/.exec(local.branch)?.[1])) : undefined);
    const touching = units
      .filter((u) => u !== owner)
      .map((u) => ({ u, files: local.files.filter((file) => filesOf(world, u).has(file)).length }))
      .filter((one) => one.files)
      .sort((a, b) => b.files - a.files);
    questions.push({
      kind: 'local-work',
      about: `\`${local.branch}\`, ${plural(local.commits, 'commit')} only on this disk`,
      numbers: owner ? [owner] : [],
      facts: [
        `\`${local.branch}\`${local.dir ? ` (folder \`${local.dir}\`)` : ''} holds ${plural(local.commits, 'commit')} no remote branch holds, touching ${plural(local.files.length, 'file')}; made from \`${local.nearest ?? 'unknown'}\`.`,
        ...(owner ? [`It is the work of ${unitLine(world, owner)}.`] : []),
        ...touching.map((t) => `${t.files} of its files ${t.files === 1 ? 'is' : 'are'} changed by ${unitLine(world, t.u)}.`),
      ],
      options: [
        'push it now and merge it into the branch it belongs to before that branch syncs with the default branch (rule 6: an epic far behind may take the parts of one area before a single sync)',
        'push it now, merged after the sync, rewritten on what the sync brings',
        'keep it on this disk for now: it is asked again on the next run, until it is pushed',
      ],
    });
  }

  // new work in flight since the last run, not in the plan
  const outside: number[] = [];
  if (plan) {
    for (const u of units) {
      if (named(world, u)) continue;
      const opened = world.issue(u)?.createdAt ?? world.pull(u)?.createdAt ?? null;
      const prs = pullsOfUnit(world, u);
      const recent = after(opened, since) || prs.some((pr) => after(pr.createdAt, since));
      if (!recent) {
        outside.push(u);
        continue;
      }
      const lane = laneOf(world, u);
      const waits = githubEdges(world).filter((e) => world.unit(e.work) === u && e.state === 'OPEN');
      const waited = githubEdges(world).filter((e) => world.unit(e.waitsFor) === u && e.state === 'OPEN');
      const pairs = sharedPairs(world, units).filter((p) => (p.a === u || p.b === u) && p.files >= MANY_FILES);
      questions.push({
        kind: 'new-work',
        about: `#${u}, new since the last run`,
        numbers: [u],
        facts: [
          `${unitLine(world, u)}; lane by the rules: ${lane.lane} (${lane.why}).`,
          waits.length ? `On GitHub it waits for ${waits.map((e) => `#${e.waitsFor}`).join(', ')}.` : 'On GitHub it waits for nothing.',
          ...(waited.length ? [`On GitHub ${waited.map((e) => `#${e.work}`).join(', ')} wait for it.`] : []),
          ...pairs.map((p) => `It shares ${p.files} files with ${unitLine(world, p.a === u ? p.b : p.a)}.`),
        ],
        options: [
          'a phase of the sequence: the earliest after what it waits for, or a new one',
          'in parallel: it waits for nothing and nothing waits for it',
          'out of the plan: it is not in flight yet (say why in a decision)',
        ],
      });
    }
  }

  // the relations of the plan against GitHub
  const relations: RelationRow[] = [];
  const github = githubEdges(world);
  const planEdges = (plan?.relations ?? []).flatMap((r) =>
    r.work.flatMap((work) => r.waitsFor.map((waitsFor) => ({ work, waitsFor, kind: r.kind, why: r.why }))),
  );
  for (const e of planEdges) {
    const on = github.find((g) => g.work === e.work && g.waitsFor === e.waitsFor);
    const row: RelationRow = { work: e.work, waitsFor: e.waitsFor, kind: e.kind, inPlan: true, onGitHub: !!on, todo: 'holds', note: '' };
    if (isDone(world, e.work)) {
      row.todo = 'done';
      row.note = `#${e.work} is done: the row leaves the table, its decision stays`;
    } else if (fell(world, e.waitsFor)) {
      row.todo = 'ask';
      row.note = `#${e.waitsFor} closed without landing: the reason may have fallen`;
      questions.push({
        kind: 'reason-fell',
        about: `#${e.work} waits for #${e.waitsFor}, which closed without landing`,
        numbers: [e.work, e.waitsFor],
        facts: [`The plan: #${e.work} waits for #${e.waitsFor} (${e.kind ?? 'no kind'}): ${e.why || 'no reason written'}.`, `#${e.waitsFor} ${eventsOf(world, e.waitsFor).map((x) => x.what).pop() ?? 'is closed'}.`],
        options: ['drop the relation, from the plan and from GitHub', `move the wait onto the work that replaces #${e.waitsFor}`, 'keep it, and say why in a decision'],
      });
    } else if (isDone(world, e.waitsFor)) {
      row.todo = 'met';
      row.note = `#${e.waitsFor} landed: the row leaves the table, its decision stays`;
    } else if (!on) {
      const removed = world
        .issue(e.work)
        ?.dependencyEvents.some((x) => x.kind === 'removed' && x.number === e.waitsFor && after(x.at, since));
      if (removed) {
        row.todo = 'ask';
        row.note = 'removed on GitHub since the last run';
        questions.push({
          kind: 'removed-on-github',
          about: `#${e.work} no longer waits for #${e.waitsFor} on GitHub`,
          numbers: [e.work, e.waitsFor],
          facts: [`The plan: #${e.work} waits for #${e.waitsFor} (${e.kind ?? 'no kind'}): ${e.why || 'no reason written'}.`, 'Someone removed the "blocked by" on GitHub after the last run.'],
          options: ['the reason fell: drop the row from the plan', 'write it back on GitHub: the order is the plan\'s'],
        });
      } else {
        row.todo = 'write';
        row.note = writeCommand(world, e.work, e.waitsFor);
        writes.push(row.note);
      }
    }
    relations.push(row);
  }
  for (const g of github) {
    if (planEdges.some((e) => e.work === g.work && e.waitsFor === g.waitsFor)) continue;
    if (g.state === 'CLOSED') continue;
    const concerns = units.includes(world.unit(g.work)) || units.includes(world.unit(g.waitsFor)) || (plan && (plan.numbers.has(g.work) || plan.numbers.has(g.waitsFor)));
    if (!concerns) continue;
    const isNew = !plan || after(g.addedAt, since) || !g.addedAt;
    const ask = isNew && !settled(world, g.work, g.waitsFor);
    relations.push({ work: g.work, waitsFor: g.waitsFor, kind: null, inPlan: false, onGitHub: true, todo: ask ? 'ask' : 'listed', note: ask ? 'on GitHub only: its kind and why' : isNew ? 'on GitHub only, a decision of the plan names both' : 'on GitHub only, from before the last run' });
    if (ask)
      questions.push({
        kind: 'relation-not-in-plan',
        about: `#${g.work} waits for #${g.waitsFor} on GitHub, not in the plan`,
        numbers: [g.work, g.waitsFor],
        facts: [`On GitHub #${g.work} is blocked by #${g.waitsFor}${g.addedAt ? `, since ${g.addedAt.slice(0, 10)}` : ''}.`, numberLine(world, g.work), numberLine(world, g.waitsFor)],
        options: ['a dependency: the work needs the other one', 'a release choice: the order in which people should see the work', 'no wait: remove it from GitHub'],
      });
  }

  // dependencies written only in a body
  for (const u of units) {
    const issue = world.issue(u);
    if (!issue) continue;
    const bodies = [issue, ...issue.parts.map((p) => world.issue(p.number)).filter((one): one is Issue => !!one && one.state === 'OPEN')];
    for (const body of bodies) {
      if (plan && !after(body.editedAt ?? body.createdAt, since)) continue;
      for (const c of bodyWaits(body.body)) {
        const work = c.part && world.unit(c.part) === u ? c.part : body.number;
        if (world.unit(c.waitsFor) === u || isDone(world, c.waitsFor) || !(world.issue(c.waitsFor) || world.pull(c.waitsFor))) continue;
        if (related(world, work, c.waitsFor) || settled(world, work, c.waitsFor)) continue;
        if (questions.some((q) => q.kind === 'body-dependency' && world.unit(q.numbers[0]) === world.unit(work) && world.unit(q.numbers[1]) === world.unit(c.waitsFor))) continue;
        questions.push({
          kind: 'body-dependency',
          about: `#${work} waits for #${c.waitsFor} in the words of #${body.number}, not on GitHub`,
          numbers: [work, c.waitsFor],
          facts: [`The body of #${body.number}: "${short(c.line, 240)}"`, numberLine(world, work), numberLine(world, c.waitsFor)],
          options: ['a dependency: write it in the plan and on GitHub', 'a release choice: write it in the plan and on GitHub', 'no wait: the words say something else'],
        });
      }
    }
  }

  // shared files
  const pairs = sharedPairs(world, units);
  const shared: SharedPair[] = [];
  for (const p of pairs.filter((one) => one.files >= MANY_FILES)) {
    const sa = positionOf(world, p.a);
    const sb = positionOf(world, p.b);
    const ordered = related(world, p.a, p.b) || settled(world, p.a, p.b);
    const order = related(world, p.a, p.b)
      ? 'a relation orders them'
      : settled(world, p.a, p.b)
        ? 'a decision of the plan'
        : sa && sb && sa.phaseIndex !== null && sb.phaseIndex !== null && sa.phaseIndex !== sb.phaseIndex
          ? 'the phases order them'
          : 'not ordered';
    shared.push({ ...p, order });
    const newOne = plan && questions.some((q) => q.kind === 'new-work' && (q.numbers[0] === p.a || q.numbers[0] === p.b));
    if (ordered || order === 'the phases order them' || newOne) continue;
    // the major lands last (rule 6): the option where it waits comes first
    const [first, second] = laneOf(world, p.a).lane === 'major' && laneOf(world, p.b).lane !== 'major' ? [p.b, p.a] : [p.a, p.b];
    questions.push({
      kind: 'shared-files',
      about: `#${p.a} and #${p.b} share ${p.files} files`,
      numbers: [p.a, p.b],
      facts: [unitLine(world, p.a), unitLine(world, p.b), `They share ${p.files} files and nothing orders them: the one that lands second syncs with what the first one changed.`],
      options: [
        `#${second} waits for #${first}: it syncs once, after #${first} lands (a dependency)`,
        `#${first} waits for #${second}: it syncs once, after #${second} lands (a dependency)`,
        'no order: each syncs when the other lands (say why in a decision)',
      ],
    });
  }

  // lanes: the plan against the rules, and a breaking change heading to the default branch
  for (const s of plan?.steps ?? []) {
    const first = s.numbers.find((n) => !isDone(world, n) && (world.issue(n) || world.pull(n)));
    if (first === undefined) continue;
    const byRules = laneOf(world, first);
    const written = s.lane.trim().toLowerCase();
    if (!written) continue;
    const agrees = written.startsWith(byRules.lane) || (!facts.majorLabel && byRules.lane === 'epic' && written.startsWith('major'));
    if (agrees) continue;
    questions.push({
      kind: 'lane',
      about: `#${first}: the plan says ${s.lane}, the rules ${byRules.lane}`,
      numbers: [first],
      facts: [`${placeText(s)}: ${s.work}, lane ${s.lane}.`, `By the rules it is ${byRules.lane}: ${byRules.why}.`, unitLine(world, world.unit(first))],
      options: [`move it to the lane ${byRules.lane}`, `keep ${s.lane}: change what the rule reads (its sub-issues, its label)`],
    });
  }
  for (const pr of facts.pulls) {
    if (pr.state !== 'OPEN' || pr.baseRefName !== facts.defaultBranch) continue;
    const lane = laneOf(world, pr.number);
    const labelled = facts.majorLabel && world.issuesOf(pr).some((n) => world.issue(n)?.labels.includes(facts.majorLabel as string));
    if (lane.lane !== 'major' && !labelled) continue;
    if (plan && !after(pr.createdAt, since)) continue;
    questions.push({
      kind: 'lane',
      about: `#${pr.number} takes a breaking change into \`${facts.defaultBranch}\``,
      numbers: [pr.number],
      facts: [`#${pr.number} goes into \`${facts.defaultBranch}\`, and its work is the major's (${lane.lane === 'major' ? lane.why : `labelled \`${facts.majorLabel}\``}): once merged, the next release carries a breaking change.`],
      options: [`retarget it onto the branch of the major`, `take the label off: it breaks nothing`],
    });
  }

  // order: what waits placed before what it waits for
  if (plan) {
    const asking = new Set(questions.filter((q) => q.kind === 'relation-not-in-plan').map((q) => q.numbers.join('-')));
    const edges = [...planEdges, ...github.filter((g) => !asking.has(`${g.work}-${g.waitsFor}`)).map((g) => ({ work: g.work, waitsFor: g.waitsFor }))];
    const asked = new Set<string>();
    for (const e of edges) {
      if (isDone(world, e.work) || isDone(world, e.waitsFor)) continue;
      const sa = positionOf(world, e.work);
      const sb = positionOf(world, e.waitsFor);
      if (!sa || !sb || sa.phaseIndex === null || sb.phaseIndex === null) continue;
      const early = sa.phaseIndex < sb.phaseIndex || (sa.phaseIndex === sb.phaseIndex && sa.step !== null && sb.step !== null && sa.step < sb.step);
      const key = `${sa.index}-${sb.index}`;
      if (!early || asked.has(key)) continue;
      asked.add(key);
      questions.push({
        kind: 'order',
        about: `#${e.work} comes before #${e.waitsFor}, which it waits for`,
        numbers: [e.work, e.waitsFor],
        facts: [`#${e.work}: ${placeText(sa)}. #${e.waitsFor}: ${placeText(sb)}.`, `#${e.work} waits for #${e.waitsFor}.`],
        options: [`move #${e.work} after #${e.waitsFor}`, 'drop the wait'],
      });
    }
  }

  const order: QuestionKind[] = ['local-work', 'new-work', 'reason-fell', 'removed-on-github', 'relation-not-in-plan', 'body-dependency', 'shared-files', 'lane', 'order'];
  questions.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

  return {
    units,
    changes,
    doneSteps,
    relations,
    outside,
    shared,
    draft: plan ? [] : draftOf(world, units),
    questions,
    writes: [...new Set(writes)],
  };
};

// ---------------------------------------------------------------------------------------------
// The report

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '-');
const minute = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

/** A reference to a number with its link when the facts know it. */
const refOf = (world: World, n: number): string => {
  const url = world.issue(n)?.url ?? world.pull(n)?.url;
  return url ? ref(n, url) : String(n);
};

const KIND_TEXT: Record<QuestionKind, string> = {
  'local-work': 'work only on this disk',
  'new-work': 'new work, with no place in the plan',
  'reason-fell': 'a relation whose reason fell',
  'removed-on-github': 'a relation removed on GitHub',
  'relation-not-in-plan': 'a relation on GitHub only',
  'body-dependency': 'a dependency written only in a body',
  'shared-files': 'open work that shares many files',
  lane: 'a lane',
  order: 'the order',
};

/** The report of a run, in Markdown. */
export const renderPlan = (world: World, analysis: Analysis): string => {
  const { facts, plan } = world;
  const repo = `${facts.repo.owner}/${facts.repo.name}`;
  // the head, one paragraph a line
  const head: string[] = [];
  if (facts.plan && plan)
    head.push(
      `Plan: ${ref(facts.plan.number, facts.plan.url)}, ${cell(facts.plan.title)}${facts.plan.pinned ? ', pinned' : ', **not pinned**'}${facts.plan.state === 'CLOSED' ? ', **closed**' : ''}; the last run: ${minute(world.since as string)} (its body last edited).`,
    );
  else if (facts.planNumber)
    head.push(`No plan: #${facts.planNumber}, the issue of \`plan.issue\` in .claude/v2.json, could not be read.`);
  else head.push('No plan yet: `plan.issue` is not set in .claude/v2.json.');
  const release = facts.release
    ? `latest release \`${facts.release.tag}\`, ${day(facts.release.publishedAt)}${facts.release.commitsSince === null ? '' : `, ${plural(facts.release.commitsSince, 'commit')} on \`${facts.defaultBranch}\` since`}`
    : 'no release yet';
  const running = facts.running.length
    ? `a release running: ${facts.running.map((r) => `\`${r.workflow}\` (${r.event}, ${r.status})`).join(', ')}`
    : 'no release running';
  head.push(`Default branch \`${facts.defaultBranch}\`; ${release}; ${running}.`);
  const ready = facts.pulls.filter((pr) => pr.state === 'OPEN' && pr.baseRefName === facts.defaultBranch && !holds(pr, [], pr.baseRefName).length);
  head.push(
    ready.length
      ? `Ready for \`${facts.defaultBranch}\`, each waiting for an ok: ${ready.map((pr) => `#${pr.number}${world.unit(pr.number) === pr.number ? '' : ` (#${world.unit(pr.number)})`}`).join(', ')}.`
      : `Nothing is ready for \`${facts.defaultBranch}\`.`,
  );
  if (facts.majorLabel) head.push(`The major lane: the label \`${facts.majorLabel}\`.`);
  else head.push('The major lane: no label set (`plan.majorLabel`), so the rules cannot tell a major from an epic.');
  const lines: string[] = [`## The plan of \`${repo}\``, '', ...head.flatMap((line, i) => (i ? ['', line] : [line]))];

  if (plan) {
    lines.push(...rule(), '**What changed on GitHub since the last run**', '');
    if (!analysis.changes.length) lines.push('Nothing, in the work the plan names.');
    else
      lines.push(
        ...table(
          ['#', 'Work', 'What happened', 'When', 'In the plan'],
          analysis.changes.map((c) => [refOf(world, c.number), cell(short(c.title, 60)), c.what, day(c.at), cell(c.where)]),
        ),
      );
    if (analysis.doneSteps.length)
      lines.push('', `Steps done, to leave the sequence: ${analysis.doneSteps.map((s) => `${placeText(s)} (${s.numbers.map((n) => `#${n}`).join(', ')})`).join('; ')}.`);
  } else {
    lines.push(...rule(), '**The work in flight, by the rules**', '');
    lines.push(
      ...table(
        ['#', 'Lane', 'Work'],
        analysis.units.map((u) => [refOf(world, u), laneOf(world, u).lane, cell(unitLine(world, u).replace(/^#\d+ /, ''))]),
      ),
      '',
      '**A draft of the sequence, by the rules** (what waits after what it waits for, the major after what does not wait for it, a pull request from a fork in parallel)',
      '',
      ...table(
        ['Phase', 'Work'],
        analysis.draft.map((p) => [p.phase, p.units.map((u) => `#${u}`).join(', ')]),
      ),
    );
  }

  lines.push(...rule(), '**Relations**', '');
  if (!analysis.relations.length) lines.push('No relation between the work in flight, in the plan or on GitHub.');
  else
    lines.push(
      ...table(
        ['Work', 'Waits for', 'Kind', 'On GitHub', 'To do'],
        analysis.relations.map((r) => [
          refOf(world, r.work),
          refOf(world, r.waitsFor),
          r.kind ?? (r.inPlan ? 'no kind written' : '-'),
          r.onGitHub ? 'blocked by' : 'missing',
          r.todo === 'holds' ? '-' : r.todo === 'write' ? `write: \`${r.note}\`` : cell(r.note),
        ]),
      ),
    );

  if (analysis.outside.length)
    lines.push(
      ...rule(),
      '**Work in flight outside the plan**, older than the last run: not asked',
      '',
      ...table(
        ['#', 'Lane', 'Work'],
        analysis.outside.map((u) => [refOf(world, u), laneOf(world, u).lane, cell(unitLine(world, u).replace(/^#\d+ /, ''))]),
      ),
    );

  if (analysis.shared.length)
    lines.push(
      ...rule(),
      `**Shared files**, pairs of work in flight with ${MANY_FILES} or more`,
      '',
      ...table(
        ['Work', 'Work', 'Files', 'Order'],
        analysis.shared.map((p) => [refOf(world, p.a), refOf(world, p.b), String(p.files), p.order]),
      ),
    );

  if (facts.local.length)
    lines.push(
      ...rule(),
      '**Work only on this disk**',
      '',
      ...table(
        ['Branch', 'Folder', 'Commits', 'Files', 'Made from'],
        facts.local.map((l) => [`\`${cell(l.branch)}\``, l.dir ? `\`${cell(l.dir)}\`` : '-', String(l.commits), String(l.files.length), l.nearest ? `\`${l.nearest}\`` : '-']),
      ),
    );

  lines.push(...rule(), `**Questions**, ${analysis.questions.length ? 'one at a time, in this order' : 'none'}`);
  analysis.questions.forEach((q, i) => {
    lines.push('', `${i + 1}. **${KIND_TEXT[q.kind]}**: ${q.about}.`);
    for (const fact of q.facts) lines.push(`   - ${fact}`);
    lines.push(`   - Options: ${q.options.map((o, k) => `(${String.fromCharCode(97 + k)}) ${o}`).join('; ')}.`);
  });

  const next: string[] = [];
  if (analysis.questions.length)
    next.push(`Ask question 1 of ${analysis.questions.length}, then the next, one at a time: each answer goes into the plan; nothing is written before the person's yes.`);
  if (!facts.plan)
    next.push(
      facts.planNumber
        ? `#${facts.planNumber} could not be read: check \`plan.issue\` in .claude/v2.json, or create the plan.`
        : 'Create the plan on the person\'s yes: `gh issue create` with the body, `gh issue pin`, then `plan.issue` in .claude/v2.json.',
    );
  else {
    if (analysis.changes.length || analysis.doneSteps.length)
      next.push('Update the body with what changed (`gh issue edit --body-file`), and the line `Updated`, on the person\'s yes.');
    if (analysis.writes.length) next.push(`Write ${plural(analysis.writes.length, 'relation')} of the plan on GitHub, on the person's yes: ${analysis.writes.map((w) => `\`${w}\``).join(', ')}.`);
    if (facts.plan.state === 'OPEN' && !facts.plan.pinned) next.push(`Pin the plan, on the person's yes: \`gh issue pin ${facts.plan.number} -R ${repo}\`.`);
  }
  if (!next.length) next.push('The plan holds: nothing changed on GitHub since the last run, nothing to ask, nothing to write.');
  lines.push(...rule(), '**Next action**', '', ...next.map((line) => `- ${line}`));
  return lines.join('\n');
};

/** The position of every number the plan names in its sequence, for the overview of the status job. */
export const sequenceOrder = (plan: Plan): Map<number, number> => {
  const out = new Map<number, number>();
  for (const s of plan.steps) for (const n of s.numbers) if (!out.has(n)) out.set(n, s.index);
  return out;
};

/** What the status job reads of the plan: its issue, its sequence, and the state of every number it names. */
export interface PlanView {
  number: number;
  url: string;
  plan: Plan;
  states: Map<number, 'OPEN' | 'CLOSED' | 'MERGED'>;
}

/** Whether a step is done by the states read: it has numbers, and each is closed or merged. */
export const stepDone = (view: PlanView, s: Step): boolean =>
  s.numbers.length > 0 && s.numbers.every((n) => view.states.has(n) && view.states.get(n) !== 'OPEN');

/** The next step of the sequence: the first one of an ordered phase that is not done; a sync, with no number, until the plan drops it. */
export const nextStep = (view: PlanView): Step | null =>
  view.plan.steps.find((s) => s.phaseIndex !== null && !stepDone(view, s)) ?? null;

/** The place of a piece of work in the sequence: the first row naming one of its numbers; Infinity when none does. */
export const rankOf = (view: PlanView, numbers: number[]): number => {
  const order = sequenceOrder(view.plan);
  return Math.min(...numbers.map((n) => order.get(n) ?? Infinity));
};
