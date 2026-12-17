/*
  The merge of one pull request a person approved: what holds it, as a table, and, with the
  approval, the merge itself. The only script of v2 that changes GitHub. The merge job of
  /v2:work (skills/work/merge.md) runs it.

    node scripts/merge.ts <pull request> [--repo=<owner/name>] [--config=<file>]
        check only: print what holds the merge, and the command that would carry it out
    node scripts/merge.ts <pull request> --approved="<the person's words>" [--repo=...] [--config=...]
        check again, then merge, only when the words name this pull request (`#<number>`) and
        nothing holds it; print what GitHub says after

  GOVERNANCE.md rule 1: every merge is a person's decision, given in the conversation by naming
  the pull request ("ok #1302"), or by choosing the option of /v2:decide that names it alone
  ("Mergia #1302", passed verbatim as the words); it covers that merge only. A merge is one of
  two routes, always on the head commit whose checks were seen green, never `--auto`, `--admin`,
  `--squash` or `--rebase`:

  - a merge commit, for a base without a merge queue (`mergeCommitRoute`): the REST API,
    `PUT /repos/{o}/{r}/pulls/{n}/merge` with `merge_method=merge` and `sha=<the head checked>`,
    which GitHub refuses when the head moved (the guarantee of
    `gh pr merge --merge --match-head-commit`), on a computer and in a cloud session alike;
  - the merge queue of the base, when it has one (`mergeQueueRoute`, the one place a pull request
    goes into a queue): `gh pr merge <n> --match-head-commit <sha>` where GitHub's GraphQL API
    answers. GitHub's REST API cannot add to a queue, and gh does it through the GraphQL API,
    which a Claude Code cloud session refuses (#96). There, and only there, the controlled
    exception the maintainer decided and tried on 2026-12-17 (magma-design-system/magma#1705): the
    host's auto-merge, `PUT /repos/{o}/{r}/pulls/{n}/ccr/auto_merge` with the `merge_method` of the
    queue, only for a base with a merge queue and only with green checks on the head checked (it
    never waits on checks); then, for up to 60 seconds, the pull request must still have that head
    and an `added_to_merge_queue` event newer than its last `removed_from_merge_queue`; otherwise
    (the head moved, no event in time, closed or merged another way, the call refused) the
    auto-merge is revoked (`DELETE .../ccr/auto_merge`) and the table says what was seen.
    `V2_QUEUE_WAIT_MS` and `V2_QUEUE_STEP_MS` shorten the wait and its steps for the specs.

  Where each answer comes from (scripts/lib/github.ts, through `gh`, the REST API):

  - the pull request: its state, draft, base and head, head commit, checks (the check runs and
    the statuses of its head commit; none reported is not green), `mergeable`, `mergeable_state`
    (the rules of the base: BLOCKED, BEHIND), its review decision (the last review of each
    reviewer, against the approvals the rules of the base ask), whether it is in a merge queue;
    GitHub computes `mergeable` when asked, so an UNKNOWN is read again, up to 4 times 2 seconds
    apart;
  - the repository: its default branch, whether it takes merge commits (`allow_merge_commit`),
    whether the base has a merge queue (a `merge_queue` rule of its rulesets);
  - the method: the merge queue when the base has one (GitHub requires it); else a merge commit;
    `merge.method` of .claude/v2.json set to `queue` for a base with no queue holds the merge;
  - a part of an epic (a base other than the default branch): how far the base is behind the
    default branch (the compare API); rule 2 syncs it first;
  - the workflows that hold a merge into the default branch: `merge.blockingWorkflows` of
    .claude/v2.json, and their runs not finished (the runs of the workflow: queued, waiting for
    an approval, in progress).
*/
import { isMain, parseArgs } from './lib/args.ts';
import { configNotice, loadConfig, type Config, type MergeMethod } from './lib/config.ts';
import { checksText } from './lib/epic.ts';
import {
  forget,
  githubNotice,
  graphqlAvailable,
  readMergeFacts,
  readQueueEntry,
  unfinishedRuns,
  type MergeFacts,
  type QueueEntry,
  type Run,
} from './lib/github.ts';
import { cell, link, plural, table } from './lib/markdown.ts';
import { ghAsync, repoOf, type Repo } from './lib/run.ts';

const FORBIDDEN = ['--auto', '--admin', '--squash', '--rebase', '-s', '-r', '--disable-auto', 'merge_method=squash', 'merge_method=rebase'];

/**
 * The arguments of `gh` that merge a pull request: one of two forms, nothing else. A merge
 * commit through the REST API, on the commit seen (`sha`: GitHub refuses the merge when the head
 * moved); the merge queue through `gh pr merge`, on the commit seen.
 */
export const mergeArgs = (repo: Repo, n: number, method: MergeMethod, sha: string): string[] => {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`not a commit id: ${sha}`);
  const args =
    method === 'merge'
      ? ['api', '-X', 'PUT', `repos/${repo.owner}/${repo.name}/pulls/${n}/merge`, '-f', 'merge_method=merge', '-f', `sha=${sha}`]
      : ['pr', 'merge', String(n), '-R', `${repo.owner}/${repo.name}`, '--match-head-commit', sha];
  if (args.some((arg) => FORBIDDEN.includes(arg))) throw new Error('a forbidden flag');
  return args;
};

/** What carrying out a route came to: `blocked`, why nothing is merged or queued; `done`, what the Method row says after it. */
export interface Outcome {
  blocked?: string;
  done?: string;
}

/** How a merge is carried out: the command a person reads, what the Method row adds, and what runs it. */
export interface Route {
  command: string;
  /** Said after the method in the table, before anything runs. */
  via?: string;
  run: () => Promise<Outcome>;
}

/** A merge commit through the REST API, on the head commit checked: the same route everywhere. */
export const mergeCommitRoute = (repo: Repo, n: number, sha: string): Route => {
  const args = mergeArgs(repo, n, 'merge', sha);
  return {
    command: `gh ${args.join(' ')}`,
    run: async () => {
      await ghAsync(args);
      return {};
    },
  };
};

/** The arguments of the host's auto-merge of a pull request (the controlled exception): only the queue's merge method. */
export const autoMergeArgs = (repo: Repo, n: number, method: string): string[] => {
  if (!/^[a-z]+$/.test(method)) throw new Error(`not a merge method: ${method}`);
  return ['api', '-X', 'PUT', `repos/${repo.owner}/${repo.name}/pulls/${n}/ccr/auto_merge`, '-f', `merge_method=${method}`];
};

/** The arguments that revoke it. */
export const revokeArgs = (repo: Repo, n: number): string[] => [
  'api',
  '-X',
  'DELETE',
  `repos/${repo.owner}/${repo.name}/pulls/${n}/ccr/auto_merge`,
];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether the host put the pull request in the merge queue on the commit checked: read again
 * every `step` milliseconds for up to `wait`. In it: the head is still `sha` and the last
 * merge-queue event added it; merged after an event that added it since `since` counts too (the
 * queue merged it). Not in it: the head moved, the pull request was closed or merged another way,
 * or no event came in time. The branch the queue builds is said when seen, never required.
 */
export const verifyQueue = async (
  read: () => Promise<QueueEntry>,
  sha: string,
  since: number,
  wait: number,
  step: number,
): Promise<{ ok: true; entry: QueueEntry } | { ok: false; seen: string }> => {
  const until = Date.now() + wait;
  for (;;) {
    const entry = await read();
    if (entry.head !== sha) return { ok: false, seen: `the head moved to \`${entry.head.slice(0, 7)}\`, not the commit checked` };
    const addedSince = !!entry.addedAt && Date.parse(entry.addedAt) >= since - 120_000;
    if (entry.state === 'OPEN' && entry.inQueue) return { ok: true, entry };
    if (entry.state === 'MERGED')
      return addedSince ? { ok: true, entry } : { ok: false, seen: 'it was merged another way, not through the queue' };
    if (entry.state === 'CLOSED') return { ok: false, seen: 'it was closed' };
    if (Date.now() >= until)
      return { ok: false, seen: `no \`added_to_merge_queue\` event within ${Math.round(wait / 1000)} s` };
    await sleep(step);
  }
};

const first = (error: unknown): string =>
  String((error as { stderr?: string }).stderr || (error as Error).message || error)
    .trim()
    .split('\n')[0];

/**
 * The one way a pull request goes into the merge queue of its base, on the head commit checked.
 * Where GitHub's GraphQL API answers: `gh pr merge <n> --match-head-commit <sha>`. Where it is
 * refused (a Claude Code cloud session, #96), and only there, the controlled exception the
 * maintainer decided and tried on 2026-12-17 (magma-design-system/magma#1705): the host's
 * auto-merge, only for a base with a merge queue and only with green checks on the head checked,
 * then verified (`verifyQueue`) and revoked when the verification fails.
 */
export const mergeQueueRoute = async (
  repo: Repo,
  facts: MergeFacts,
  timing: { wait: number; step: number } = { wait: 60_000, step: 3_000 },
): Promise<Route> => {
  const { pr } = facts;
  const n = pr.number;
  const sha = pr.headRefOid;
  if (await graphqlAvailable()) {
    const args = mergeArgs(repo, n, 'queue', sha);
    return {
      command: `gh ${args.join(' ')}`,
      run: async () => {
        await ghAsync(args);
        return {};
      },
    };
  }
  const method = facts.baseQueueMethod ?? 'merge';
  const args = autoMergeArgs(repo, n, method);
  const revoke = async (): Promise<string> => {
    try {
      await ghAsync(revokeArgs(repo, n));
      return 'the auto-merge was revoked';
    } catch (error) {
      return `revoking the auto-merge failed (${first(error)}): turn it off on the page of the pull request, ${pr.url}`;
    }
  };
  return {
    command: `gh ${args.join(' ')}`,
    via: `through the host's auto-merge, as GitHub's GraphQL API is refused here (the exception of rule 1, verified on \`${sha.slice(0, 7)}\` and revoked otherwise)`,
    run: async () => {
      // the conditions of the exception, again: a queue, green checks on the head checked
      if (!facts.baseQueue) return { blocked: `\`${pr.baseRefName}\` has no merge queue: the host's auto-merge is never used` };
      if (pr.checks !== 'SUCCESS')
        return { blocked: `the checks of \`${sha.slice(0, 7)}\` are not green: the host's auto-merge never waits on checks` };
      // squash and rebase rewrite the commits a release reads (rule 1): never through the host
      if (method !== 'merge')
        return {
          blocked: `the merge queue of \`${pr.baseRefName}\` merges with ${method}, which rule 1 forbids: the host's auto-merge is never used for it`,
        };
      const since = Date.now();
      try {
        await ghAsync(args);
      } catch (error) {
        return { blocked: `the host's auto-merge was refused (${first(error)}); ${await revoke()}` };
      }
      const result = await verifyQueue(() => readQueueEntry(repo, n, pr.baseRefName, sha), sha, since, timing.wait, timing.step);
      if (!result.ok) return { blocked: `after the host's auto-merge, ${result.seen}; ${await revoke()}` };
      return {
        done: `in the merge queue of \`${pr.baseRefName}\` on \`${sha.slice(0, 7)}\`, through the host's auto-merge, as GitHub's GraphQL API is refused here${
          result.entry.queueBranch ? ` (the queue builds \`${result.entry.queueBranch}\` on it)` : ''
        }`,
      };
    },
  };
};

/** Whether the person's words name this pull request: `#<n>`, or the number on its own. */
export const names = (words: string, n: number): boolean =>
  new RegExp(`(^|[^\\w#])#?${n}(?![\\w])`).test(words) &&
  // another number named too is not an approval of this one alone
  [...words.matchAll(/#?(\d+)/g)].every((match) => Number(match[1]) === n);

export interface Check {
  what: string;
  state: string;
  holds: boolean;
}

/** The method a pull request merges with, and what of the configuration holds it. */
export const methodOf = (
  facts: Pick<MergeFacts, 'baseQueue' | 'defaultBranch'> & { base: string },
  config: Config,
): { method: MergeMethod; problem?: string } => {
  if (facts.baseQueue) return { method: 'queue' };
  if (facts.base === facts.defaultBranch && config.merge.method === 'queue')
    return {
      method: 'queue',
      problem: `.claude/v2.json asks for the merge queue, and \`${facts.base}\` has none on GitHub`,
    };
  return { method: 'merge' };
};

/** Every check of the merge, in the order a person reads them; `via`, how the route of the queue goes, said after it. */
export const checksOf = (facts: MergeFacts, config: Config, runs: Run[], via?: string): Check[] => {
  const { pr } = facts;
  const out: Check[] = [];
  const toDefault = pr.baseRefName === facts.defaultBranch;
  out.push({
    what: 'Pull request',
    state:
      pr.state === 'OPEN'
        ? `open, \`${pr.headRefName}\` into \`${pr.baseRefName}\``
        : pr.state === 'MERGED'
          ? `merged already, into \`${pr.baseRefName}\``
          : 'closed without a merge',
    holds: pr.state !== 'OPEN',
  });
  if (pr.state !== 'OPEN') return out;
  if (pr.headRefName === facts.defaultBranch && !pr.isCrossRepository)
    out.push({
      what: 'Head',
      state: `\`${pr.headRefName}\` is the default branch: a pull request from it is never merged`,
      holds: true,
    });
  out.push({ what: 'Draft', state: pr.isDraft ? 'yes' : 'no', holds: pr.isDraft });
  out.push({ what: 'Checks', state: checksText(pr.checks), holds: pr.checks !== 'SUCCESS' });
  out.push({
    what: 'Conflicts',
    state:
      pr.mergeable === 'CONFLICTING'
        ? `conflicts with \`${pr.baseRefName}\``
        : pr.mergeable === 'UNKNOWN'
          ? 'not computed yet by GitHub: run again in a moment'
          : 'none',
    holds: pr.mergeable !== 'MERGEABLE',
  });
  out.push({
    what: 'Review',
    state:
      pr.reviewDecision === 'APPROVED'
        ? 'approved'
        : pr.reviewDecision === 'CHANGES_REQUESTED'
          ? 'changes requested'
          : pr.reviewDecision === 'REVIEW_REQUIRED'
            ? 'a review is required'
            : 'none required',
    holds: pr.reviewDecision === 'CHANGES_REQUESTED' || pr.reviewDecision === 'REVIEW_REQUIRED',
  });
  out.push({
    what: 'Rules of the base',
    state:
      pr.mergeStateStatus === 'BLOCKED'
        ? `blocked by the rules of \`${pr.baseRefName}\``
        : pr.mergeStateStatus === 'BEHIND'
          ? `behind \`${pr.baseRefName}\`, which the rules ask to be up to date`
          : 'met',
    holds: pr.mergeStateStatus === 'BLOCKED' || pr.mergeStateStatus === 'BEHIND',
  });
  if (pr.isInMergeQueue) out.push({ what: 'Merge queue', state: 'in it already', holds: true });
  if (!toDefault) {
    const behind = facts.baseDistance?.behind ?? 0;
    out.push({
      what: 'Branch of the epic',
      state: facts.baseDistance
        ? behind
          ? `\`${pr.baseRefName}\` is ${plural(behind, 'commit')} behind \`${facts.defaultBranch}\`: sync it first (rule 2)`
          : `\`${pr.baseRefName}\` holds all of \`${facts.defaultBranch}\``
        : `\`${pr.baseRefName}\` is not on GitHub`,
      holds: !facts.baseDistance || behind > 0,
    });
  }
  const { method, problem } = methodOf({ ...facts, base: pr.baseRefName }, config);
  out.push({
    what: 'Method',
    state:
      problem ??
      (method === 'queue'
        ? `the merge queue of \`${pr.baseRefName}\`${via ? `, ${via}` : ''}`
        : facts.mergeCommitAllowed === null
          ? 'a merge commit (whether the repository allows them GitHub does not say to this account; it refuses one it does not allow)'
          : facts.mergeCommitAllowed
            ? 'a merge commit'
            : 'a merge commit, which the repository does not allow: squash and rebase are never used (rule 1)'),
    holds: !!problem || (method === 'merge' && facts.mergeCommitAllowed === false),
  });
  if (toDefault && config.merge.blockingWorkflows.length)
    out.push({
      what: 'Blocking workflows',
      state: runs.length
        ? runs.map((run) => `\`${run.workflow}\` ${run.status.replace(/_/g, ' ')}: ${run.url}`).join('<br>')
        : `none running (${config.merge.blockingWorkflows.map((w) => `\`${w.workflow}\``).join(', ')})`,
      holds: runs.length > 0,
    });
  return out;
};

/** The report: the checks as a table, then what happens next. */
export const renderMerge = (
  facts: MergeFacts,
  checks: Check[],
  command: string,
  outcome: string[],
): string => {
  const { pr } = facts;
  const held = checks.filter((check) => check.holds);
  return [
    `## Merge of ${link(pr.number, pr.url)}: ${cell(pr.title)}`,
    '',
    ...table(
      ['Check', 'State', 'Result'],
      checks.map((check) => [check.what, cell(check.state), check.holds ? '**holds**' : 'ok']),
    ),
    '',
    '**Next action**',
    '',
    ...(outcome.length
      ? outcome
      : held.length
        ? [`- It waits: ${held.map((check) => check.what.toLowerCase()).join(', ')}. Nothing was merged.`]
        : [
            `- Ready: it waits for your ok, naming it ("ok #${pr.number}"). Then: \`${command}\`.`,
          ]),
  ].join('\n');
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const n = args.number('pr');
  if (!n) {
    console.error(
      'usage: node scripts/merge.ts <pull request> [--approved="<the person\'s words>"] [--repo=<owner/name>] [--config=<file>]',
    );
    process.exitCode = 2;
    return;
  }
  const cwd = process.cwd();
  const read = loadConfig(cwd, args.value('config'));
  const repo = repoOf(args.value('repo'), cwd);
  const approved = args.value('approved');

  // GitHub computes `mergeable` when asked: UNKNOWN on the first read is common
  let facts = await readMergeFacts(repo, n);
  for (let i = 0; i < 4 && facts.pr.state === 'OPEN' && facts.pr.mergeable === 'UNKNOWN'; i++) {
    await sleep(2000);
    forget();
    facts = await readMergeFacts(repo, n);
  }
  const toDefault = facts.pr.baseRefName === facts.defaultBranch;
  const runs = toDefault ? await unfinishedRuns(repo, read.config.merge.blockingWorkflows) : [];
  const { method } = methodOf({ ...facts, base: facts.pr.baseRefName }, read.config);
  const timing = {
    wait: Number(process.env.V2_QUEUE_WAIT_MS ?? 60_000),
    step: Number(process.env.V2_QUEUE_STEP_MS ?? 3_000),
  };
  const route =
    method === 'queue' ? await mergeQueueRoute(repo, facts, timing) : mergeCommitRoute(repo, n, facts.pr.headRefOid);
  const checks = checksOf(facts, read.config, runs, route.via);
  const command = route.command;
  /** The Method row after the route ran: what was seen. */
  const settle = (state: string, holdsNow: boolean) => {
    const row = checks.find((check) => check.what === 'Method');
    if (row) Object.assign(row, { state, holds: holdsNow });
  };
  const outcome: string[] = [];

  if (approved !== undefined) {
    if (!names(approved, n)) {
      outcome.push(
        `- Not merged: the approval "${cell(approved)}" does not name #${n} alone. Every merge needs the person's ok naming it (rule 1).`,
      );
      process.exitCode = 1;
    } else if (checks.some((check) => check.holds)) {
      outcome.push(
        `- Not merged, though approved ("${cell(approved)}"): ${checks
          .filter((check) => check.holds)
          .map((check) => check.what.toLowerCase())
          .join(', ')} hold it. Show the person this table.`,
      );
      process.exitCode = 1;
    } else {
      const done = await route.run();
      if (done.blocked) {
        settle(`the merge queue of \`${facts.pr.baseRefName}\`: ${done.blocked}`, true);
        outcome.push(`- Not merged, though approved ("${cell(approved)}"): ${done.blocked}.`);
        process.exitCode = 1;
      } else {
        if (done.done) settle(done.done, false);
        forget();
        const after = (await readMergeFacts(repo, n)).pr;
        outcome.push(
          `- Approved ("${cell(approved)}") and carried out: \`${command}\`.`,
          after.state === 'MERGED'
            ? `- GitHub says: merged into \`${after.baseRefName}\`.`
            : after.isInMergeQueue
              ? `- GitHub says: in the merge queue of \`${after.baseRefName}\`; it merges once the queue's checks pass.`
              : `- GitHub says: ${after.state.toLowerCase()}, not merged yet. Run the check again.`,
        );
      }
    }
  }
  console.info([...configNotice(read), ...githubNotice(), renderMerge(facts, checks, command, outcome)].join('\n'));
};

if (isMain(import.meta.url))
  main().catch((error: Error & { stderr?: string }) => {
    console.error((error.stderr || error.message).trim());
    process.exitCode = 1;
  });
