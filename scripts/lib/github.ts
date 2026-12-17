/*
  What the scripts of v2 read from GitHub, through `gh` as the person running them is signed in.
  Only reads: nothing here changes GitHub (scripts/merge.ts is the one place that merges).

  One path everywhere: GitHub's REST API (`gh api repos/...`), which answers on a computer and in a
  Claude Code cloud session alike; the cloud session refuses the GraphQL API with HTTP 403 (#96).
  The GraphQL API is asked only for the two things REST does not give, and each has its own
  answer when it is refused:

  - the branches linked to an issue (its Development section): `linkedBranches` of the GraphQL
    API; refused, the branches on GitHub named `<issue>-<slug>` (GOVERNANCE.md rule 3), and a note
    (`notes`) says the link could not be read;
  - a merge queue asked for by the classic protection of a branch (not by a ruleset):
    `mergeQueue` of the GraphQL API, asked only when the branch has a classic protection and no
    ruleset queue; refused, no queue, and a note says so. Adding a pull request to a queue is
    scripts/merge.ts's (`mergeQueueRoute`); whether it got there (`readQueueEntry`) is read here:
    the head of the pull request, its last merge-queue events, and the branch the queue builds
    for it (`/git/matching-refs/heads/gh-readonly-queue/<base>/pr-<n>-`, then
    `/git/commits/{sha}` for its parents); how the queue merges (`queueMergeMethod`) is the
    `merge_method` of its ruleset rule.

  Where each answer comes from (lists paged by `per_page=100&page=N`, never `--paginate`, which can
  stop after the first page in a cloud session):

  - the repository: `GET /repos/{o}/{r}`, its default branch (`default_branch`) and whether it
    takes merge commits (`allow_merge_commit`; missing for a reader without push access: unknown);
  - whether a branch has a merge queue: a `merge_queue` rule among the rules of the branch
    (`GET /rules/branches/{branch}`, its rulesets); else, when the branch has a classic protection
    (`GET /branches/{branch}`, `protection.enabled`), the GraphQL API, as above;
  - an epic: the issue (`GET /issues/{n}`), its sub-issues (`/issues/{n}/sub_issues`, all of
    them), their "blocked by" dependencies (`/issues/{n}/dependencies/blocked_by`, asked only when
    `issue_dependencies_summary` counts one), the pull requests of their timelines (the
    `cross-referenced` events of `/issues/{n}/timeline` whose source is a pull request of the
    same repository), the pull requests into the branch of the epic and from it into the default
    branch (`GET /pulls?base=` and `?head=`, open and merged), the distance of the branch of the
    epic from the default branch (`/compare/{base}...{head}`), the files of the open pull
    requests (`/pulls/{n}/files`, the first 100 each);
  - the open epics: the open issues with sub-issues (`sub_issues_summary.total`) among all the
    open issues, newest first, each read as one epic, the files of the pull requests not read;
  - the open issues: `GET /issues?state=open` without the pull requests, newest first, the first
    100 shown, with their parent (`parent_issue_url`), the count of their sub-issues, their labels
    and their linked branches;
  - the open pull requests of the repository: `GET /pulls?state=open`, oldest first;
  - one number (`readItem`): `GET /issues/{n}` (a pull request carries `pull_request`), an issue
    with its parent (`/issues/{n}/parent`), its linked branches and the pull requests of its
    timeline; one branch (`readBranch`): its ref (`/git/ref/heads/{branch}`) and the open and
    merged pull requests from it (the first 20, oldest first);
  - a pull request (`GET /pulls/{n}`): its state (`merged_at` makes it merged), draft, base,
    head, head commit, `mergeable` (true, false, or null while GitHub computes it: mergeable,
    conflicting, unknown), `mergeable_state` (the rules of the base: blocked, behind); whether it
    is in a merge queue: its last `added_to_merge_queue` or `removed_from_merge_queue` event
    (`/issues/{n}/events`), asked only when its base has a queue; its review decision: the last
    review of each reviewer (`/pulls/{n}/reviews`), changes requested by any, else review
    required while the approvals are fewer than the rules of the base ask
    (`required_approving_review_count`), else approved, else none;
  - the checks of an open pull request: the check runs (`/commits/{sha}/check-runs`, the latest of
    each) and the commit statuses (`/commits/{sha}/status`) of its head commit, rolled up as
    GitHub rolls them up (`rollup`; none reported is not green); a pull request merged or closed
    is not checked;
  - the runs of a workflow that are not finished: `/actions/workflows/{file}/runs` (the last 20;
    a workflow given by its name is looked up in `/actions/workflows` first).
*/
import type { BlockingWorkflow } from './config.ts';
import type { Checks, Epic, Part, PullRequest } from './epic.ts';
import { ghAsync, graphql, notFound, refused, type Repo } from './run.ts';

/* The REST API, cached for one run of a script: the same path is asked once. */

const cache = new Map<string, Promise<unknown>>();
const said = new Set<string>();
let graphqlAnswers: Promise<boolean> | null = null;

/** Forgets what was read, so the next read asks GitHub again (merge.ts reads a pull request again after it waits or merges). */
export const forget = (): void => cache.clear();

/** What the reads of this run could not tell, one line each. */
export const notes = (): string[] => [...said];

/** The notes as lines above a report, an empty line after them; nothing when there is none. */
export const githubNotice = (): string[] => (said.size ? [...notes().map((one) => `- ${one}`), ''] : []);

const note = (text: string): void => {
  said.add(text);
};

/** A GET of the REST API, parsed. */
const get = <T>(path: string): Promise<T> => {
  let read = cache.get(path) as Promise<T> | undefined;
  if (!read) {
    read = ghAsync(['api', path]).then((out) => JSON.parse(out) as T);
    cache.set(path, read);
  }
  return read;
};

/** A GET of the REST API; null when GitHub has no such thing (HTTP 404). */
const getOrNull = async <T>(path: string): Promise<T | null> => {
  try {
    return await get<T>(path);
  } catch (error) {
    if (notFound(error)) return null;
    throw error;
  }
};

const MAX_PAGES = 10;

/**
 * Every page of a list of the REST API, 100 a page, up to `max` pages: `per_page=100&page=N`
 * until a page holds fewer than 100. `pick` takes the list out of a page that is an object.
 */
const pages = async <T>(path: string, pick?: (page: unknown) => T[], max = MAX_PAGES): Promise<T[]> => {
  const out: T[] = [];
  const join = path.includes('?') ? '&' : '?';
  for (let page = 1; page <= max; page++) {
    const raw = await get<unknown>(`${path}${join}per_page=100&page=${page}`);
    const items = pick ? pick(raw) : (raw as T[]);
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
};

/** The path of a repository in the REST API. */
const base = (repo: Repo): string => `repos/${repo.owner}/${repo.name}`;

/** A branch in a path of the REST API: each segment encoded, the slashes kept. */
const refPath = (branch: string): string => branch.split('/').map(encodeURIComponent).join('/');

/* The GraphQL API, only where REST lacks the answer; null when this session refuses it. */

const REFUSED =
  "GitHub's GraphQL API is refused in this session (a Claude Code cloud session answers only the REST API)";

/** A GraphQL query; null when GitHub refuses the GraphQL API here, and from then on without asking again. */
const graphqlOrNull = async <T>(query: string, variables: Record<string, string | number>): Promise<T | null> => {
  if (graphqlAnswers && !(await graphqlAnswers)) return null;
  try {
    const data = await graphql<T>(query, variables);
    graphqlAnswers ??= Promise.resolve(true);
    return data;
  } catch (error) {
    if (!refused(error)) throw error;
    graphqlAnswers = Promise.resolve(false);
    return null;
  }
};

/**
 * Whether this session can use GitHub's GraphQL API, and the commands of gh built on it
 * (`gh pr merge`): asked once (`{ viewer { login } }`), or known from an earlier query.
 */
export const graphqlAvailable = (): Promise<boolean> => {
  graphqlAnswers ??= graphql<unknown>('{ viewer { login } }', {}).then(
    () => true,
    (error: unknown) => {
      if (refused(error)) return false;
      throw error;
    },
  );
  return graphqlAnswers;
};

/* The shapes of the REST API the scripts read. */

export interface RestPull {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  draft?: boolean;
  created_at: string;
  merged_at: string | null;
  body: string | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
  /** Only in `GET /pulls/{n}`: null while GitHub computes it. */
  mergeable?: boolean | null;
  mergeable_state?: string;
}

export interface RestIssue {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  pull_request?: unknown;
  parent_issue_url?: string | null;
  sub_issues_summary?: { total: number } | null;
  issue_dependencies_summary?: { total_blocked_by: number } | null;
  labels?: (string | { name: string })[];
}

export interface CheckRun {
  status: string;
  conclusion: string | null;
}

export interface CommitStatus {
  state: string;
}

export interface Review {
  user: { login: string } | null;
  state: string;
}

interface Rule {
  type: string;
  parameters?: Record<string, unknown> | null;
}

/** The state of an issue as the scripts write it. */
const upper = (state: string): 'OPEN' | 'CLOSED' => (state === 'open' ? 'OPEN' : 'CLOSED');

/** The number at the end of a URL of the API (`.../issues/73`). */
const numberOfUrl = (url: string | null | undefined): number | null => {
  const match = url ? /\/(\d+)$/.exec(url) : null;
  return match ? Number(match[1]) : null;
};

/**
 * The checks of a commit rolled up as GitHub's `statusCheckRollup` rolls them: red (FAILURE, or
 * ERROR for a status in error) when any failed, running (PENDING) when any is not done, green
 * (SUCCESS) when every one passed; null when none is reported. A completed check run passes as
 * success, neutral or skipped; any other conclusion (failure, cancelled, timed out, action
 * required, startup failure, stale) is red.
 */
export const rollup = (runs: CheckRun[], statuses: CommitStatus[]): Checks => {
  if (!runs.length && !statuses.length) return null;
  const states = [
    ...runs.map((run) =>
      run.status !== 'completed'
        ? 'PENDING'
        : ['success', 'neutral', 'skipped'].includes(run.conclusion ?? '')
          ? 'SUCCESS'
          : 'FAILURE',
    ),
    ...statuses.map((status) =>
      status.state === 'success'
        ? 'SUCCESS'
        : status.state === 'error'
          ? 'ERROR'
          : status.state === 'failure'
            ? 'FAILURE'
            : 'PENDING',
    ),
  ];
  for (const state of ['FAILURE', 'ERROR', 'PENDING'] as const) if (states.includes(state)) return state;
  return 'SUCCESS';
};

/**
 * The review decision of a pull request: the last review of each reviewer that approves, asks for
 * changes or was dismissed (a comment decides nothing, a dismissed review counts for nothing);
 * changes requested by any of them; else review required while the approvals are fewer than
 * `required`; else approved when one approves; else none.
 */
export const reviewDecisionOf = (
  reviews: Review[],
  required: number,
): 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null => {
  const last = new Map<string, string>();
  for (const review of reviews)
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state))
      last.set(review.user?.login ?? '', review.state);
  const states = [...last.values()];
  if (states.includes('CHANGES_REQUESTED')) return 'CHANGES_REQUESTED';
  const approvals = states.filter((state) => state === 'APPROVED').length;
  if (approvals < required) return 'REVIEW_REQUIRED';
  return approvals ? 'APPROVED' : null;
};

/** Whether the last merge-queue event of a pull request put it in the queue. */
export const inQueueByEvents = (events: { event: string }[]): boolean =>
  events.filter((one) => one.event === 'added_to_merge_queue' || one.event === 'removed_from_merge_queue').at(-1)
    ?.event === 'added_to_merge_queue';

/** A pull request of the REST API as the scripts read it; its checks and its place in a queue are read apart. */
export const toPullRequest = (
  raw: RestPull,
  extra: { checks?: Checks; isInMergeQueue?: boolean } = {},
): PullRequest => ({
  number: raw.number,
  title: raw.title,
  url: raw.html_url,
  state: raw.merged_at ? 'MERGED' : raw.state === 'open' ? 'OPEN' : 'CLOSED',
  isDraft: !!raw.draft,
  baseRefName: raw.base.ref,
  headRefName: raw.head.ref,
  createdAt: raw.created_at,
  mergedAt: raw.merged_at,
  body: raw.body ?? '',
  mergeable: raw.mergeable === true ? 'MERGEABLE' : raw.mergeable === false ? 'CONFLICTING' : 'UNKNOWN',
  isInMergeQueue: extra.isInMergeQueue ?? false,
  checks: extra.checks ?? null,
  files: [],
});

/* The repository, its branches, their rules. */

interface RestRepo {
  default_branch: string;
  allow_merge_commit?: boolean;
}

const repoInfo = (repo: Repo): Promise<RestRepo> => get<RestRepo>(base(repo));

/** The default branch of the repository (`default_branch`). */
export const readDefaultBranch = async (repo: Repo): Promise<string> => (await repoInfo(repo)).default_branch;

/** The rules that apply to a branch (its rulesets). */
const rulesOf = (repo: Repo, branch: string): Promise<Rule[]> =>
  pages<Rule>(`${base(repo)}/rules/branches/${encodeURIComponent(branch)}`);

/** How many approvals the rules of a branch ask of a pull request into it. */
const requiredApprovals = async (repo: Repo, branch: string): Promise<number> =>
  Math.max(
    0,
    ...(await rulesOf(repo, branch))
      .filter((rule) => rule.type === 'pull_request')
      .map((rule) => Number(rule.parameters?.required_approving_review_count ?? 0)),
  );

const queues = new Map<string, Promise<boolean>>();

/**
 * How the merge queue of a branch merges, lowercased: the `merge_method` of its ruleset rule
 * (`MERGE` on magma-design-system/magma); `merge` for a queue a classic protection asks for, which
 * REST does not describe; null when the branch has no queue.
 */
export const queueMergeMethod = async (repo: Repo, branch: string): Promise<string | null> => {
  const rule = (await rulesOf(repo, branch)).find((one) => one.type === 'merge_queue');
  if (rule) return String(rule.parameters?.merge_method ?? 'merge').toLowerCase();
  return (await hasMergeQueue(repo, branch)) ? 'merge' : null;
};

/**
 * Whether a branch of the repository has a merge queue: a `merge_queue` rule among its rulesets;
 * else, on a branch with a classic protection, `mergeQueue` of the GraphQL API (REST does not say
 * whether a classic protection asks for a queue); refused, none, with a note.
 */
export const hasMergeQueue = (repo: Repo, branch: string): Promise<boolean> => {
  const key = `${base(repo)}#${branch}`;
  let answer = queues.get(key);
  if (!answer) {
    answer = (async () => {
      if ((await rulesOf(repo, branch)).some((rule) => rule.type === 'merge_queue')) return true;
      const info = await getOrNull<{ protection?: { enabled?: boolean } }>(
        `${base(repo)}/branches/${encodeURIComponent(branch)}`,
      );
      if (!info?.protection?.enabled) return false;
      const data = await graphqlOrNull<{ repository: { mergeQueue: { url: string } | null } }>(
        `query ($owner: String!, $name: String!, $base: String!) {
          repository(owner: $owner, name: $name) { mergeQueue(branch: $base) { url } }
        }`,
        { owner: repo.owner, name: repo.name, base: branch },
      );
      if (data) return !!data.repository.mergeQueue;
      note(
        `Whether the classic protection of \`${branch}\` asks for a merge queue could not be read: ${REFUSED}. Its rulesets ask for none, so it is taken as without one.`,
      );
      return false;
    })();
    queues.set(key, answer);
  }
  return answer;
};

/** The names of the branches on GitHub, all of them. */
const branchNames = async (repo: Repo): Promise<string[]> =>
  (await pages<{ name: string }>(`${base(repo)}/branches`, undefined, 50)).map((branch) => branch.name);

type Branches = { nodes: { ref: { name: string } | null }[] };

/** The names of linked branches, a deleted one (a null ref) left out. */
const names = (branches: Branches): string[] =>
  branches.nodes.map((node) => node.ref?.name).filter((name): name is string => !!name);

const linked = new Map<string, Promise<string[]>>();

/**
 * The branches linked to each issue (its Development section): `linkedBranches` of the GraphQL
 * API, the one place REST has no answer. Refused, the branches on GitHub named `<issue>-<slug>`
 * (GOVERNANCE.md rule 3), and a note says the link could not be read.
 */
export const linkedBranches = async (repo: Repo, numbers: number[]): Promise<Map<number, string[]>> => {
  const key = (n: number) => `${base(repo)}#${n}`;
  const missing = [...new Set(numbers)].filter((n) => !linked.has(key(n)));
  if (missing.length) {
    const read = (async () => {
      const out = new Map<number, string[]>();
      for (let i = 0; i < missing.length; i += 50) {
        const chunk = missing.slice(i, i + 50);
        const data = await graphqlOrNull<{ repository: Record<string, { linkedBranches: Branches } | null> }>(
          `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${chunk
            .map((n) => `i${n}: issue(number: ${n}) { linkedBranches(first: 10) { nodes { ref { name } } } }`)
            .join('\n')} } }`,
          { owner: repo.owner, name: repo.name },
        );
        if (!data) {
          note(
            `The branches linked to the issues (their Development section) could not be read: ${REFUSED}. The branch of an issue is taken by its name, \`<issue>-<slug>\` (GOVERNANCE.md rule 3).`,
          );
          const all = await branchNames(repo);
          for (const n of missing) out.set(n, all.filter((branch) => branch.startsWith(`${n}-`)));
          return out;
        }
        for (const n of chunk) {
          const issue = data.repository[`i${n}`];
          out.set(n, issue ? names(issue.linkedBranches) : []);
        }
      }
      return out;
    })();
    for (const n of missing) linked.set(key(n), read.then((out) => out.get(n) ?? []));
  }
  const out = new Map<number, string[]>();
  for (const n of numbers) out.set(n, await (linked.get(key(n)) as Promise<string[]>));
  return out;
};

/* Pull requests. */

/** The checks of a commit, rolled up. */
const checksOf = async (repo: Repo, sha: string): Promise<Checks> => {
  const [runs, status] = await Promise.all([
    pages<CheckRun>(
      `${base(repo)}/commits/${sha}/check-runs?filter=latest`,
      (page) => (page as { check_runs: CheckRun[] }).check_runs,
    ),
    get<{ statuses: CommitStatus[] }>(`${base(repo)}/commits/${sha}/status?per_page=100`),
  ]);
  return rollup(runs, status.statuses);
};

/** Whether an open pull request is in the merge queue of its base: asked only when the base has one. */
const inMergeQueue = async (repo: Repo, raw: RestPull): Promise<boolean> =>
  (await hasMergeQueue(repo, raw.base.ref)) &&
  inQueueByEvents(await pages<{ event: string }>(`${base(repo)}/issues/${raw.number}/events`));

/** A pull request read in full when open (its mergeability, checks, place in a queue); as listed otherwise. */
const fullPull = async (repo: Repo, listed: RestPull): Promise<{ raw: RestPull; pr: PullRequest }> => {
  if (listed.state !== 'open') return { raw: listed, pr: toPullRequest(listed) };
  const raw = 'mergeable' in listed ? listed : await get<RestPull>(`${base(repo)}/pulls/${listed.number}`);
  if (raw.state !== 'open') return { raw, pr: toPullRequest(raw) };
  const [checks, isInMergeQueue] = await Promise.all([checksOf(repo, raw.head.sha), inMergeQueue(repo, raw)]);
  return { raw, pr: toPullRequest(raw, { checks, isInMergeQueue }) };
};

/** One pull request by its number; null when it is not one. */
const readPull = async (repo: Repo, n: number): Promise<{ raw: RestPull; pr: PullRequest } | null> => {
  const raw = await getOrNull<RestPull>(`${base(repo)}/pulls/${n}`);
  return raw ? fullPull(repo, raw) : null;
};

/** The open and merged pull requests of a filtered list (closed without a merge left out), oldest first. */
const pullsOfList = async (repo: Repo, query: string, max = MAX_PAGES): Promise<PullRequest[]> => {
  const listed = (
    await pages<RestPull>(`${base(repo)}/pulls?state=all&sort=created&direction=asc&${query}`, undefined, max)
  ).filter((raw) => raw.state === 'open' || raw.merged_at);
  return Promise.all(listed.map(async (raw) => (await fullPull(repo, raw)).pr));
};

/** The commits a branch has past the default branch, and those it misses; null when it is not on GitHub. */
export const distanceOf = async (
  repo: Repo,
  baseBranch: string,
  head: string,
): Promise<{ ahead: number; behind: number } | null> => {
  try {
    const compare = await get<{ ahead_by: number; behind_by: number }>(
      `${base(repo)}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(head)}`,
    );
    return { ahead: compare.ahead_by, behind: compare.behind_by };
  } catch {
    return null;
  }
};

/** Fills in the files of the open pull requests among `prs` (the first 100 of each). */
export const readFiles = async (repo: Repo, prs: PullRequest[]): Promise<void> => {
  await Promise.all(
    prs
      .filter((pr) => pr.state === 'OPEN')
      .map(async (pr) => {
        const files = await get<{ filename: string }[]>(`${base(repo)}/pulls/${pr.number}/files?per_page=100&page=1`);
        pr.files = files.map((file) => file.filename);
      }),
  );
};

/* Issues, parts, epics. */

/** The pull requests of the same repository in the timeline of an issue (its cross references), in their order. */
const mentionsOf = async (repo: Repo, n: number): Promise<PullRequest[]> => {
  const events = await pages<{
    event: string;
    source?: { issue?: { number: number; pull_request?: unknown; repository?: { full_name: string } } };
  }>(`${base(repo)}/issues/${n}/timeline`);
  const full = `${repo.owner}/${repo.name}`.toLowerCase();
  const numbers = [
    ...new Set(
      events
        .filter((one) => one.event === 'cross-referenced')
        .map((one) => one.source?.issue)
        .filter((issue) => !!issue?.pull_request && issue.repository?.full_name.toLowerCase() === full)
        .map((issue) => issue?.number as number),
    ),
  ];
  const read = await Promise.all(numbers.map((number) => readPull(repo, number)));
  return read.filter((one) => one !== null).map((one) => one.pr);
};

/** The issues an issue is blocked by, with their state; asked only when it has some. */
const blockedByOf = async (repo: Repo, issue: RestIssue): Promise<Part['blockedBy']> =>
  issue.issue_dependencies_summary && !issue.issue_dependencies_summary.total_blocked_by
    ? []
    : (await pages<RestIssue>(`${base(repo)}/issues/${issue.number}/dependencies/blocked_by`)).map((one) => ({
        number: one.number,
        state: upper(one.state),
      }));

/** A part of an epic: its linked branches, its "blocked by" dependencies, the pull requests of its timeline. */
const partOf = async (repo: Repo, sub: RestIssue, branches: string[]): Promise<Part> => {
  const [blockedBy, mentions] = await Promise.all([blockedByOf(repo, sub), mentionsOf(repo, sub.number)]);
  return {
    number: sub.number,
    title: sub.title,
    url: sub.html_url,
    state: upper(sub.state),
    branches,
    blockedBy,
    mentions,
  };
};

/** An epic from its issue: its parts, the pull requests into its branch and from it, how far its branch is. */
const epicOf = async (
  repo: Repo,
  issue: RestIssue,
  defaultBranch: string,
  options: { branch?: string; files: boolean },
): Promise<Epic> => {
  const subs = (await pages<RestIssue>(`${base(repo)}/issues/${issue.number}/sub_issues`)).filter(
    (sub) => !sub.pull_request,
  );
  const branchesOf = await linkedBranches(repo, [issue.number, ...subs.map((sub) => sub.number)]);
  const linkedHere = branchesOf.get(issue.number) ?? [];
  const branch = options.branch ?? (linkedHere.length === 1 ? linkedHere[0] : null);
  const [parts, intoBranch, landings, distance] = await Promise.all([
    Promise.all(subs.map((sub) => partOf(repo, sub, branchesOf.get(sub.number) ?? []))),
    branch ? pullsOfList(repo, `base=${encodeURIComponent(branch)}`) : Promise.resolve([]),
    branch
      ? pullsOfList(
          repo,
          `head=${encodeURIComponent(`${repo.owner}:${branch}`)}&base=${encodeURIComponent(defaultBranch)}`,
        )
      : Promise.resolve([]),
    branch ? distanceOf(repo, defaultBranch, branch) : Promise.resolve(null),
  ]);
  // The files of the open pull requests, for the shared-files warning.
  if (options.files) await readFiles(repo, [...parts.flatMap((part) => part.mentions), ...intoBranch, ...landings]);
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: upper(issue.state),
    defaultBranch,
    branch,
    linkedBranches: linkedHere,
    parts,
    intoBranch,
    landings,
    distance,
  };
};

/** Reads an epic, and whether its default branch has a merge queue. */
export const readEpic = async (
  repo: Repo,
  number: number,
  branchOption?: string,
): Promise<{ epic: Epic; mergeQueue: boolean }> => {
  const [info, issue] = await Promise.all([repoInfo(repo), getOrNull<RestIssue>(`${base(repo)}/issues/${number}`)]);
  if (!issue || issue.pull_request) throw new Error(`#${number} is not an issue of ${repo.owner}/${repo.name}`);
  const [epic, mergeQueue] = await Promise.all([
    epicOf(repo, issue, info.default_branch, { branch: branchOption, files: true }),
    hasMergeQueue(repo, info.default_branch),
  ]);
  return { epic, mergeQueue };
};

/** An open issue outside the open epics: a part with its labels. */
export interface OpenIssue extends Part {
  labels: string[];
}

export interface RawOpenIssue {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  linkedBranches: Branches;
  parent: { number: number } | null;
  subIssuesSummary: { total: number };
  labels: { nodes: { name: string }[] };
}

/** An open issue of the REST API, with its linked branches, as `outsideEpics` reads it. */
const toRawOpenIssue = (issue: RestIssue, branches: string[]): RawOpenIssue => {
  const parent = numberOfUrl(issue.parent_issue_url);
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: upper(issue.state),
    linkedBranches: { nodes: branches.map((name) => ({ ref: { name } })) },
    parent: parent ? { number: parent } : null,
    subIssuesSummary: { total: issue.sub_issues_summary?.total ?? 0 },
    labels: {
      nodes: (issue.labels ?? []).map((label) => ({ name: typeof label === 'string' ? label : label.name })),
    },
  };
};

/**
 * The open issues outside the open epics: neither an epic (an issue with sub-issues) nor a part
 * of one of `epics`. A part of a closed epic is outside.
 */
export const outsideEpics = (issues: RawOpenIssue[], epics: Set<number>): OpenIssue[] =>
  issues
    .filter((issue) => issue.subIssuesSummary.total === 0 && !(issue.parent && epics.has(issue.parent.number)))
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      url: issue.url,
      state: issue.state,
      branches: names(issue.linkedBranches),
      blockedBy: [],
      mentions: [],
      labels: issue.labels.nodes.map((label) => label.name),
    }));

export interface Overview {
  defaultBranch: string;
  mergeQueue: boolean;
  /** The open epics, newest first, read as the report of one epic reads them. */
  epics: Epic[];
  /** The open issues outside the open epics, newest first. */
  issues: OpenIssue[];
  /** The open issues past the first 100, not read. */
  unread: number;
  pulls: PullRequest[];
}

/** How many open issues the overview shows. */
const OPEN_ISSUES = 100;

/** The open epics, the open issues outside them and the open pull requests of a repository. */
export const readOverview = async (repo: Repo): Promise<Overview> => {
  const { default_branch: defaultBranch } = await repoInfo(repo);
  const [all, listed, mergeQueue] = await Promise.all([
    pages<RestIssue>(`${base(repo)}/issues?state=open&sort=created&direction=desc`, undefined, 30),
    pages<RestPull>(`${base(repo)}/pulls?state=open&sort=created&direction=asc`),
    hasMergeQueue(repo, defaultBranch),
  ]);
  const open = all.filter((issue) => !issue.pull_request);
  const shown = open.slice(0, OPEN_ISSUES);
  const epicIssues = open
    .filter((issue) => (issue.sub_issues_summary?.total ?? 0) > 0)
    .sort((a, b) => b.number - a.number);
  const branchesOf = await linkedBranches(
    repo,
    shown.map((issue) => issue.number),
  );
  const [epics, pulls] = await Promise.all([
    Promise.all(epicIssues.map((issue) => epicOf(repo, issue, defaultBranch, { files: false }))),
    Promise.all(listed.map(async (raw) => (await fullPull(repo, raw)).pr)),
  ]);
  await readFiles(repo, pulls);
  return {
    defaultBranch,
    mergeQueue,
    epics,
    issues: outsideEpics(
      shown.map((issue) => toRawOpenIssue(issue, branchesOf.get(issue.number) ?? [])),
      new Set(epicIssues.map((epic) => epic.number)),
    ),
    unread: open.length - shown.length,
    pulls,
  };
};

/** What one number of a repository is: an epic (an issue with sub-issues), an issue, a pull request, or nothing. */
export type Item =
  | { kind: 'epic'; number: number; title: string; url: string; branches: string[] }
  | { kind: 'issue'; issue: Part; parent: { number: number; state: 'OPEN' | 'CLOSED' } | null }
  | { kind: 'pull'; pr: PullRequest }
  | { kind: 'none' };

/**
 * Reads one number: `GET /issues/{n}`; a pull request read as one, an issue with its parent, its
 * linked branches and the pull requests in its timeline, as a part of an epic is read. A number
 * that is neither comes back as `none`.
 */
export const readItem = async (repo: Repo, number: number): Promise<{ item: Item; defaultBranch: string }> => {
  const [info, raw] = await Promise.all([repoInfo(repo), getOrNull<RestIssue>(`${base(repo)}/issues/${number}`)]);
  const defaultBranch = info.default_branch;
  if (!raw) return { item: { kind: 'none' }, defaultBranch };
  if (raw.pull_request) {
    const pull = await readPull(repo, number);
    return { item: pull ? { kind: 'pull', pr: pull.pr } : { kind: 'none' }, defaultBranch };
  }
  const branches = (await linkedBranches(repo, [number])).get(number) ?? [];
  if ((raw.sub_issues_summary?.total ?? 0) > 0)
    return {
      item: { kind: 'epic', number: raw.number, title: raw.title, url: raw.html_url, branches },
      defaultBranch,
    };
  const [parent, mentions] = await Promise.all([
    raw.parent_issue_url ? getOrNull<RestIssue>(`${base(repo)}/issues/${number}/parent`) : Promise.resolve(null),
    mentionsOf(repo, number),
  ]);
  return {
    item: {
      kind: 'issue',
      parent: parent ? { number: parent.number, state: upper(parent.state) } : null,
      issue: {
        number: raw.number,
        title: raw.title,
        url: raw.html_url,
        state: upper(raw.state),
        branches,
        blockedBy: [],
        mentions,
      },
    },
    defaultBranch,
  };
};

/** Whether a branch is on GitHub, and the open and merged pull requests from it (first 20, oldest first). */
export const readBranch = async (
  repo: Repo,
  branch: string,
): Promise<{ exists: boolean; pulls: PullRequest[]; defaultBranch: string }> => {
  const [info, ref, pulls] = await Promise.all([
    repoInfo(repo),
    getOrNull<unknown>(`${base(repo)}/git/ref/heads/${refPath(branch)}`),
    pullsOfList(repo, `head=${encodeURIComponent(`${repo.owner}:${branch}`)}`, 1),
  ]);
  const first = pulls.slice(0, 20);
  return { exists: !!ref || first.length > 0, pulls: first, defaultBranch: info.default_branch };
};

/* What a merge needs. */

export interface MergeFacts {
  pr: PullRequest & {
    headRefOid: string;
    isCrossRepository: boolean;
    reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null;
    mergeStateStatus: string;
  };
  defaultBranch: string;
  /** Whether the repository takes merge commits; null when GitHub does not say (a reader without push access). */
  mergeCommitAllowed: boolean | null;
  /** Whether the base branch of the pull request has a merge queue. */
  baseQueue: boolean;
  /** How that queue merges, lowercased (`merge`): the `merge_method` of its ruleset rule, `merge` for a classic protection; null without a queue. */
  baseQueueMethod: string | null;
  /** How far the base is behind the default branch, when the base is not the default branch. */
  baseDistance: { ahead: number; behind: number } | null;
}

/** What a merge needs to know about a pull request and its repository. */
export const readMergeFacts = async (repo: Repo, number: number): Promise<MergeFacts> => {
  const [info, pull] = await Promise.all([repoInfo(repo), readPull(repo, number)]);
  if (!pull) throw new Error(`#${number} is not a pull request of ${repo.owner}/${repo.name}`);
  const { raw, pr } = pull;
  const defaultBranch = info.default_branch;
  const [reviews, required, baseQueue, baseQueueMethod, baseDistance] = await Promise.all([
    pages<Review>(`${base(repo)}/pulls/${number}/reviews`),
    requiredApprovals(repo, raw.base.ref),
    hasMergeQueue(repo, raw.base.ref),
    queueMergeMethod(repo, raw.base.ref),
    raw.base.ref === defaultBranch ? Promise.resolve(null) : distanceOf(repo, defaultBranch, raw.base.ref),
  ]);
  return {
    pr: {
      ...pr,
      headRefOid: raw.head.sha,
      isCrossRepository: raw.head.repo?.full_name.toLowerCase() !== raw.base.repo.full_name.toLowerCase(),
      reviewDecision: reviewDecisionOf(reviews, required),
      mergeStateStatus: (raw.mergeable_state ?? 'unknown').toUpperCase(),
    },
    defaultBranch,
    mergeCommitAllowed: typeof info.allow_merge_commit === 'boolean' ? info.allow_merge_commit : null,
    baseQueue,
    baseQueueMethod,
    baseDistance,
  };
};

/** Where a pull request stands against the merge queue of its base, read afresh (nothing cached). */
export interface QueueEntry {
  /** The head commit now. */
  head: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  /** Its last `added_to_merge_queue` event is newer than its last `removed_from_merge_queue`. */
  inQueue: boolean;
  /** When it was last added to a queue (the event's `created_at`), null when never. */
  addedAt: string | null;
  /** The branch the queue builds for it (`gh-readonly-queue/<base>/pr-<n>-<base sha>`) whose commit has `sha` as a parent; null while there is none. */
  queueBranch: string | null;
}

/**
 * Reads afresh whether a pull request is in the merge queue of `baseBranch` on the commit `sha`:
 * `GET /pulls/{n}` (head, state), `/issues/{n}/events` (`added_to_merge_queue`,
 * `removed_from_merge_queue`), and the branch the queue builds for it
 * (`/git/matching-refs/heads/gh-readonly-queue/<base>/pr-<n>-`, then `/git/commits/{sha}` for its
 * parents). Seen on magma-design-system/magma#1705 on 2026-12-17: the event at once, the branch
 * about 25 seconds later, its commit with the base and the head as parents.
 */
export const readQueueEntry = async (repo: Repo, n: number, baseBranch: string, sha: string): Promise<QueueEntry> => {
  forget();
  const [raw, events, refs] = await Promise.all([
    get<RestPull>(`${base(repo)}/pulls/${n}`),
    pages<{ event: string; created_at: string }>(`${base(repo)}/issues/${n}/events`),
    getOrNull<{ ref: string; object: { sha: string } }[]>(
      `${base(repo)}/git/matching-refs/heads/gh-readonly-queue/${refPath(baseBranch)}/pr-${n}-`,
    ),
  ]);
  let queueBranch: string | null = null;
  for (const ref of refs ?? []) {
    const commit = await getOrNull<{ parents: { sha: string }[] }>(`${base(repo)}/git/commits/${ref.object.sha}`);
    if (commit?.parents.some((parent) => parent.sha === sha)) {
      queueBranch = ref.ref.replace(/^refs\/heads\//, '');
      break;
    }
  }
  const added = events.filter((one) => one.event === 'added_to_merge_queue').at(-1);
  return {
    head: raw.head.sha,
    state: raw.merged_at ? 'MERGED' : raw.state === 'open' ? 'OPEN' : 'CLOSED',
    inQueue: inQueueByEvents(events),
    addedAt: added?.created_at ?? null,
    queueBranch,
  };
};

export interface Run {
  workflow: string;
  event: string;
  status: string;
  url: string;
}

/** The file of a workflow (`publish.yml`) as given, or the id of the one given by its name. */
const workflowId = async (repo: Repo, workflow: string): Promise<string> => {
  if (/\.ya?ml$/.test(workflow)) return workflow;
  type Workflow = { id: number; name: string; path: string };
  const all = await pages<Workflow>(`${base(repo)}/actions/workflows`, (page) => (page as { workflows: Workflow[] }).workflows);
  const found = all.find((one) => one.name === workflow || one.path.endsWith(`/${workflow}`));
  if (!found) throw new Error(`no workflow \`${workflow}\` in ${repo.owner}/${repo.name}`);
  return String(found.id);
};

/** The runs of the blocking workflows that are not finished (queued, waiting for an approval, running). */
export const unfinishedRuns = async (repo: Repo, blocking: BlockingWorkflow[]): Promise<Run[]> =>
  (
    await Promise.all(
      blocking.map(async (workflow) => {
        const id = await workflowId(repo, workflow.workflow);
        const event = workflow.event ? `&event=${encodeURIComponent(workflow.event)}` : '';
        const runs = await get<{ workflow_runs: { status: string; event: string; html_url: string }[] }>(
          `${base(repo)}/actions/workflows/${encodeURIComponent(id)}/runs?per_page=20${event}`,
        );
        return runs.workflow_runs
          .filter((one) => one.status !== 'completed')
          .map((one) => ({ workflow: workflow.workflow, event: one.event, status: one.status, url: one.html_url }));
      }),
    )
  ).flat();
