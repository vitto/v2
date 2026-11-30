/*
  The epics, parts and pull requests of the specs, and the facts of the plan job: one of each
  with every field, changed only where a spec says so.
*/
import type { Epic, Part, PullRequest } from './epic.ts';
import type { Facts as PlanFacts, Issue as PlanIssueFacts, PlanIssue, Pull as PlanPull } from './plan.ts';

export const URL = 'https://github.com/o/r';

export const pr = (number: number, over: Partial<PullRequest> = {}): PullRequest => ({
  number,
  title: `pull request ${number}`,
  url: `${URL}/pull/${number}`,
  state: 'OPEN',
  isDraft: false,
  baseRefName: '10-epic',
  headRefName: `x-${number}`,
  createdAt: `2026-11-01T00:00:${String(number % 60).padStart(2, '0')}Z`,
  mergedAt: null,
  body: '',
  mergeable: 'MERGEABLE',
  isInMergeQueue: false,
  checks: 'SUCCESS',
  files: [],
  ...over,
});

export const part = (number: number, over: Partial<Part> = {}): Part => ({
  number,
  title: `part ${number}`,
  url: `${URL}/issues/${number}`,
  state: 'OPEN',
  branches: [],
  blockedBy: [],
  mentions: [],
  ...over,
});

export const epic = (over: Partial<Epic> = {}): Epic => ({
  number: 10,
  title: 'epic: the work',
  url: `${URL}/issues/10`,
  state: 'OPEN',
  defaultBranch: 'main',
  branch: '10-epic',
  linkedBranches: ['10-epic'],
  blockedBy: [],
  parts: [],
  intoBranch: [],
  landings: [],
  distance: { ahead: 3, behind: 0 },
  ...over,
});

/** An issue as the plan job reads it: open, no part, no relation, opened before the plan. */
export const issue = (number: number, over: Partial<PlanIssueFacts> = {}): PlanIssueFacts => ({
  number,
  title: `issue ${number}`,
  url: `${URL}/issues/${number}`,
  state: 'OPEN',
  stateReason: null,
  createdAt: '2026-11-01T00:00:00Z',
  closedAt: null,
  editedAt: null,
  labels: [],
  parent: null,
  parts: [],
  blockedBy: [],
  dependencyEvents: [],
  branches: [],
  body: '',
  behind: null,
  files: [],
  partsMerged: [],
  ...over,
});

/** A pull request as the plan job reads it: into `main`, opened before the plan. */
export const pull = (number: number, over: Partial<PlanPull> = {}): PlanPull => ({
  ...pr(number, { baseRefName: 'main', createdAt: '2026-11-02T00:00:00Z' }),
  closedAt: null,
  fork: false,
  ...over,
});

/** The plan issue #50, its body last edited on 2026-11-30 at 10:00. */
export const planIssue = (body: string, over: Partial<PlanIssue> = {}): PlanIssue => ({
  number: 50,
  title: 'Work plan: the order of the open work',
  url: `${URL}/issues/50`,
  state: 'OPEN',
  pinned: true,
  createdAt: '2026-11-29T09:00:00Z',
  editedAt: '2026-11-30T10:00:00Z',
  body,
  ...over,
});

/** The facts of the plan job: no plan, no work, unless a spec says so. */
export const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({
  repo: { owner: 'o', name: 'r' },
  readAt: '2026-12-01T12:00:00Z',
  defaultBranch: 'main',
  planNumber: null,
  majorLabel: 'breaking change',
  plan: null,
  issues: [],
  pulls: [],
  release: { tag: 'v2.4.0', publishedAt: '2026-11-20T00:00:00Z', commitsSince: 12 },
  running: [],
  local: [],
  ...over,
});
