import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { DEFAULTS, validate } from './lib/config.ts';
import type { MergeFacts } from './lib/github.ts';
import { fakeGh, type FakePull, type World } from './lib/fakegh.ts';
import { pr } from './lib/fixtures.ts';
import { tempDir } from './lib/testing.ts';
import { autoMergeArgs, checksOf, mergeArgs, methodOf, names, renderMerge, revokeArgs, verifyQueue } from './merge.ts';
import type { QueueEntry } from './lib/github.ts';

const temp = tempDir('merge');
const MERGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'merge.ts');
const SHA = 'a'.repeat(40);
const repo = { owner: 'o', name: 'r' };

const facts = (over: Partial<MergeFacts['pr']> = {}, rest: Partial<MergeFacts> = {}): MergeFacts => ({
  pr: {
    ...pr(5, { baseRefName: 'main', headRefName: '5-fix' }),
    headRefOid: SHA,
    isCrossRepository: false,
    reviewDecision: null,
    mergeStateStatus: 'CLEAN',
    ...over,
  },
  defaultBranch: 'main',
  mergeCommitAllowed: true,
  baseQueue: false,
  baseQueueMethod: null,
  baseDistance: null,
  ...rest,
});

const held = (checks: { what: string; holds: boolean }[]) => checks.filter((c) => c.holds).map((c) => c.what);

describe('mergeArgs', () => {
  it('is a merge commit or the merge queue, always on the commit seen, never another flag', () => {
    // #96: a merge commit through the REST API, which a cloud session answers; `sha` is the guarantee of --match-head-commit
    assert.deepEqual(mergeArgs(repo, 5, 'merge', SHA), [
      'api', '-X', 'PUT', 'repos/o/r/pulls/5/merge', '-f', 'merge_method=merge', '-f', `sha=${SHA}`,
    ]);
    assert.deepEqual(mergeArgs(repo, 5, 'queue', SHA), ['pr', 'merge', '5', '-R', 'o/r', '--match-head-commit', SHA]);
    for (const args of [mergeArgs(repo, 5, 'merge', SHA), mergeArgs(repo, 5, 'queue', SHA)])
      for (const forbidden of ['--auto', '--admin', '--squash', '--rebase', '--delete-branch', 'merge_method=squash', 'merge_method=rebase'])
        assert.equal(args.includes(forbidden), false, forbidden);
    assert.throws(() => mergeArgs(repo, 5, 'merge', 'HEAD'), /not a commit id/);
  });
});

describe('autoMergeArgs and revokeArgs', () => {
  it('ask the host for the auto-merge with the merge method of the queue only, and take it back', () => {
    assert.deepEqual(autoMergeArgs(repo, 5, 'merge'), ['api', '-X', 'PUT', 'repos/o/r/pulls/5/ccr/auto_merge', '-f', 'merge_method=merge']);
    assert.deepEqual(revokeArgs(repo, 5), ['api', '-X', 'DELETE', 'repos/o/r/pulls/5/ccr/auto_merge']);
    assert.throws(() => autoMergeArgs(repo, 5, 'merge --admin'), /not a merge method/);
  });
});

describe('verifyQueue', () => {
  const entry = (over: Partial<QueueEntry> = {}): QueueEntry => ({
    head: SHA,
    state: 'OPEN',
    inQueue: false,
    addedAt: null,
    queueBranch: null,
    ...over,
  });
  const reader = (...entries: QueueEntry[]) => {
    let i = 0;
    return async () => entries[Math.min(i++, entries.length - 1)];
  };
  const now = Date.now();

  it('waits for the event that adds it, on the commit checked', async () => {
    const result = await verifyQueue(reader(entry(), entry({ inQueue: true, queueBranch: 'gh-readonly-queue/main/pr-5-e' })), SHA, now, 1000, 1);
    assert.deepEqual(result, { ok: true, entry: entry({ inQueue: true, queueBranch: 'gh-readonly-queue/main/pr-5-e' }) });
  });

  it('fails at once when the head moved, even in the queue', async () => {
    const result = await verifyQueue(reader(entry({ head: 'd'.repeat(40), inQueue: true })), SHA, now, 1000, 1);
    assert.deepEqual(result, { ok: false, seen: 'the head moved to `ddddddd`, not the commit checked' });
  });

  it('fails when no event came in time, or the pull request closed or merged another way', async () => {
    assert.deepEqual(await verifyQueue(reader(entry()), SHA, now, 20, 5), { ok: false, seen: 'no `added_to_merge_queue` event within 0 s' });
    assert.deepEqual(await verifyQueue(reader(entry({ state: 'CLOSED' })), SHA, now, 1000, 1), { ok: false, seen: 'it was closed' });
    assert.deepEqual(await verifyQueue(reader(entry({ state: 'MERGED' })), SHA, now, 1000, 1), {
      ok: false,
      seen: 'it was merged another way, not through the queue',
    });
  });

  it('takes a merge through the queue it was just added to', async () => {
    const merged = entry({ state: 'MERGED', addedAt: new Date(now).toISOString() });
    assert.deepEqual(await verifyQueue(reader(merged), SHA, now, 1000, 1), { ok: true, entry: merged });
  });
});

describe('names', () => {
  it('takes the words of the person only when they name this pull request alone', () => {
    assert.ok(names('ok #1302', 1302));
    assert.ok(names('mergia la 1302', 1302));
    assert.ok(names('OK #5, go', 5));
    assert.equal(names('ok', 1302), false);
    assert.equal(names('mergia', 1302), false);
    assert.equal(names('ok #13021', 1302), false);
    assert.equal(names('ok #1302 e #1303', 1302), false, 'two pull requests: not this one alone');
    assert.equal(names('ok #1303', 1302), false);
  });

  // #92: the label of the option the person chose in the queue of /v2:decide, passed verbatim
  it('takes the label of an option of /v2:decide that names this pull request alone', () => {
    assert.ok(names('Mergia #1302', 1302));
    assert.ok(names('Merge #1302 (Recommended)', 1302));
    assert.equal(names('Mergia #1302 e #1303', 1302), false, 'two pull requests: not this one alone');
    assert.equal(names('Non ancora', 1302), false);
  });
});

describe('methodOf', () => {
  it('follows the merge queue GitHub has, and holds a queue the configuration asks for in vain', () => {
    const queue = validate({ merge: { method: 'queue' } }).config;
    assert.deepEqual(methodOf({ baseQueue: true, defaultBranch: 'main', base: 'main' }, DEFAULTS), { method: 'queue' });
    assert.deepEqual(methodOf({ baseQueue: false, defaultBranch: 'main', base: 'main' }, DEFAULTS), { method: 'merge' });
    assert.match(methodOf({ baseQueue: false, defaultBranch: 'main', base: 'main' }, queue).problem ?? '', /has none on GitHub/);
    assert.deepEqual(methodOf({ baseQueue: false, defaultBranch: 'main', base: '10-epic' }, queue), { method: 'merge' });
  });
});

describe('checksOf', () => {
  it('lets a clean pull request through', () => {
    assert.deepEqual(held(checksOf(facts(), DEFAULTS, [])), []);
  });

  it('holds on anything GitHub would refuse or a person should see first', () => {
    assert.deepEqual(
      held(
        checksOf(
          facts({ isDraft: true, checks: 'PENDING', mergeable: 'CONFLICTING', reviewDecision: 'CHANGES_REQUESTED', mergeStateStatus: 'BLOCKED' }),
          DEFAULTS,
          [],
        ),
      ),
      ['Draft', 'Checks', 'Conflicts', 'Review', 'Rules of the base'],
    );
    assert.deepEqual(held(checksOf(facts({ checks: null }), DEFAULTS, [])), ['Checks'], 'no checks reported is not green');
    assert.deepEqual(held(checksOf(facts({ state: 'MERGED' }), DEFAULTS, [])), ['Pull request']);
    assert.deepEqual(held(checksOf(facts({ isInMergeQueue: true }), DEFAULTS, [])), ['Merge queue']);
    assert.deepEqual(held(checksOf(facts({ headRefName: 'main', baseRefName: '10-epic' }, { baseDistance: { ahead: 1, behind: 0 } }), DEFAULTS, [])), ['Head']);
    assert.deepEqual(held(checksOf(facts({}, { mergeCommitAllowed: false }), DEFAULTS, [])), ['Method']);
  });

  it('does not hold a merge commit GitHub does not say it allows, and says so', () => {
    const checks = checksOf(facts({}, { mergeCommitAllowed: null }), DEFAULTS, []);
    assert.deepEqual(held(checks), []);
    assert.match(checks.find((c) => c.what === 'Method')?.state ?? '', /GitHub does not say/);
  });

  it('says how the queue is reached, after the method, without holding it', () => {
    const checks = checksOf(facts({}, { baseQueue: true }), DEFAULTS, [], "through the host's auto-merge");
    assert.deepEqual(held(checks), []);
    assert.equal(checks.find((c) => c.what === 'Method')?.state, "the merge queue of `main`, through the host's auto-merge");
  });

  it('holds a part while the branch of its epic is behind the default branch (rule 2)', () => {
    const part = facts({ baseRefName: '10-epic' }, { baseDistance: { ahead: 4, behind: 2 } });
    const checks = checksOf(part, DEFAULTS, []);
    assert.deepEqual(held(checks), ['Branch of the epic']);
    assert.match(checks.find((c) => c.what === 'Branch of the epic')?.state ?? '', /2 commits behind `main`: sync it first \(rule 2\)/);
  });

  it('holds a merge into the default branch while a blocking workflow has a run not finished', () => {
    const config = validate({ merge: { blockingWorkflows: [{ workflow: 'publish.yml', event: 'workflow_dispatch' }] } }).config;
    const run = { workflow: 'publish.yml', event: 'workflow_dispatch', status: 'waiting', url: 'https://x/run/1' };
    assert.deepEqual(held(checksOf(facts(), config, [run])), ['Blocking workflows']);
    assert.deepEqual(held(checksOf(facts(), config, [])), []);
  });
});

describe('renderMerge', () => {
  it('writes the checks as a table and asks for the ok naming the pull request', () => {
    const text = renderMerge(facts(), checksOf(facts(), DEFAULTS, []), 'gh pr merge 5 --merge', []);
    assert.match(text, /^\| Check \| State \| Result \|$/m);
    assert.match(text, /^\| Checks \| checks green \| ok \|$/m);
    assert.match(text, /Ready: it waits for your ok, naming it \("ok #5"\)\. Then: `gh pr merge 5 --merge`\./);
  });
});

/*
  merge.ts end to end, with the fake gh of scripts/lib/fakegh.ts first on the PATH: GitHub's REST
  API from a model of the repository, every call written down; `cloud: true` refuses the GraphQL
  API and gh's porcelain as a Claude Code cloud session does (#96). Each case runs in both
  readings where they must answer the same.
*/
const world = fakeGh(temp);

const PULL: FakePull = {
  title: 'fix',
  head: '5-fix',
  base: 'main',
  sha: SHA,
  checks: [{ status: 'completed', conclusion: 'success' }],
};

const github = (over: Partial<FakePull> = {}, rest: Partial<World> = {}) =>
  world({
    repo: 'o/r',
    default_branch: 'main',
    allow_merge_commit: true,
    issues: {},
    pulls: { 5: { ...PULL, ...over } },
    branches: ['main', '5-fix'],
    ...rest,
  });

/** The calls that change GitHub: a REST call other than a GET, or `gh pr merge`. */
const writes = (calls: string[][]) => calls.filter((c) => c.includes('-X') || (c[0] === 'pr' && c[1] === 'merge'));
const graphqlCalls = (calls: string[][]) => calls.filter((c) => c[0] === 'api' && c[1] === 'graphql');
const PUT = ['api', '-X', 'PUT', 'repos/o/r/pulls/5/merge', '-f', 'merge_method=merge', '-f', `sha=${SHA}`];

describe('merge.ts with a fake gh', () => {
  for (const cloud of [false, true]) {
    const where = cloud ? 'in a cloud session' : 'on a computer';

    it(`only checks without an approval, ${where}`, () => {
      const gh = github({}, { cloud });
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r']);
      assert.equal(status, 0, out);
      assert.match(out, /Ready: it waits for your ok, naming it \("ok #5"\)/);
      assert.match(out, /^\| Checks \| checks green \| ok \|$/m);
      assert.deepEqual(writes(gh.calls()), []);
      assert.deepEqual(graphqlCalls(gh.calls()), [], 'a merge commit asks nothing of the GraphQL API');
    });

    it(`refuses an approval that does not name the pull request, ${where}`, () => {
      const gh = github({}, { cloud });
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok mergia']);
      assert.equal(status, 1);
      assert.match(out, /Not merged: the approval "ok mergia" does not name #5 alone/);
      assert.deepEqual(writes(gh.calls()), []);
    });

    it(`merges with a merge commit through the REST API, on the commit seen, once the approval names it, ${where}`, () => {
      const gh = github({}, { cloud });
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5']);
      assert.equal(status, 0, out);
      assert.deepEqual(writes(gh.calls()), [PUT]);
      assert.match(out, /Approved \("ok #5"\) and carried out: `gh api -X PUT repos\/o\/r\/pulls\/5\/merge -f merge_method=merge -f sha=a{40}`\./);
      assert.match(out, /GitHub says: merged into `main`\./);
      assert.equal(gh.world().pulls[5].merged_at !== null, true);
    });

    it(`does not merge an approved pull request that something holds, and says what, ${where}`, () => {
      const gh = github({ checks: [{ status: 'completed', conclusion: 'failure' }] }, { cloud });
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5']);
      assert.equal(status, 1);
      assert.match(out, /Not merged, though approved \("ok #5"\): checks hold it/);
      assert.deepEqual(writes(gh.calls()), []);
    });

    it(`holds on what the rules of the base and the reviews say, ${where}`, () => {
      const gh = github(
        {
          mergeable: false,
          mergeable_state: 'blocked',
          reviews: [
            { user: { login: 'a' }, state: 'CHANGES_REQUESTED' },
            { user: { login: 'b' }, state: 'COMMENTED' },
          ],
        },
        { cloud },
      );
      const { out } = gh.run(MERGE, ['5', '--repo=o/r']);
      assert.match(out, /^\| Conflicts \| conflicts with `main` \| \*\*holds\*\* \|$/m);
      assert.match(out, /^\| Review \| changes requested \| \*\*holds\*\* \|$/m);
      assert.match(out, /^\| Rules of the base \| blocked by the rules of `main` \| \*\*holds\*\* \|$/m);
    });

    it(`holds a part while the branch of its epic is behind the default branch, ${where}`, () => {
      const gh = github({ base: '10-epic' }, { cloud, branches: ['main', '10-epic', '5-fix'], compare: { 'main...10-epic': { ahead_by: 3, behind_by: 2 } } });
      const { out } = gh.run(MERGE, ['5', '--repo=o/r']);
      assert.match(out, /^\| Branch of the epic \| `10-epic` is 2 commits behind `main`: sync it first \(rule 2\) \| \*\*holds\*\* \|$/m);
    });

    it(`waits for a blocking workflow run that is not finished, from the configuration, ${where}`, () => {
      const config = path.join(temp, `blocking-${cloud}.v2.json`);
      writeFileSync(config, JSON.stringify({ merge: { blockingWorkflows: ['publish.yml', { workflow: 'release', event: 'workflow_dispatch' }] } }));
      const gh = github(
        {},
        {
          cloud,
          workflows: [{ id: 7, name: 'release', path: '.github/workflows/release.yml' }],
          runs: {
            'publish.yml': [
              { status: 'in_progress', event: 'workflow_dispatch', html_url: 'https://x/1' },
              { status: 'completed', event: 'push', html_url: 'https://x/2' },
            ],
            'release.yml': [{ status: 'waiting', event: 'workflow_dispatch', html_url: 'https://x/3' }],
          },
        },
      );
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5', `--config=${config}`]);
      assert.equal(status, 1);
      assert.match(out, /\| Blocking workflows \| `publish\.yml` in progress: https:\/\/x\/1<br>`release` waiting: https:\/\/x\/3 \| \*\*holds\*\* \|/);
      assert.deepEqual(writes(gh.calls()), []);
      assert.equal(gh.calls().some((c) => c[0] === 'run'), false, 'the runs come from the REST API, not gh run list');
    });

    it(`stops when the head moved after the check: GitHub refuses the commit seen, ${where}`, () => {
      const gh = github({ headMovesTo: 'c'.repeat(40) }, { cloud });
      const { status, err } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5']);
      assert.equal(status, 1);
      assert.match(err, /Head branch was modified/);
      assert.deepEqual(writes(gh.calls()), [PUT], 'the merge asked on the commit seen only');
      assert.equal(gh.world().pulls[5].merged_at ?? null, null);
    });
  }

  it('adds it to the merge queue of a base that has one, on a computer, with gh pr merge on the commit seen', () => {
    const gh = github({}, { rules: { main: [{ type: 'merge_queue' }] } });
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5']);
    assert.equal(status, 0, out);
    assert.deepEqual(writes(gh.calls()), [['pr', 'merge', '5', '-R', 'o/r', '--match-head-commit', SHA]]);
    assert.match(out, /GitHub says: in the merge queue of `main`/);
  });

  it('finds the merge queue of a classic protection through the GraphQL API, on a computer', () => {
    const gh = github({}, { protection: { main: { queue: true } } });
    const { out } = gh.run(MERGE, ['5', '--repo=o/r']);
    assert.match(out, /^\| Method \| the merge queue of `main` \| ok \|$/m);
  });

  /*
    The controlled exception of rule 1, decided by the maintainer and tried on 2026-12-17
    (magma-design-system/magma#1705): in a cloud session only, for a base with a merge queue, with
    green checks on the head checked, the host's auto-merge; verified, revoked otherwise.
  */
  const QUEUE = { cloud: true, rules: { main: [{ type: 'merge_queue', parameters: { merge_method: 'MERGE' } }] } };
  const AUTO = ['api', '-X', 'PUT', 'repos/o/r/pulls/5/ccr/auto_merge', '-f', 'merge_method=merge'];
  const REVOKE = ['api', '-X', 'DELETE', 'repos/o/r/pulls/5/ccr/auto_merge'];
  const fast = { V2_QUEUE_WAIT_MS: '300', V2_QUEUE_STEP_MS: '50' };

  it('in a cloud session, says the queue goes through the host, and asks nothing without an approval', () => {
    const gh = github({}, QUEUE);
    const { status, out, err } = gh.run(MERGE, ['5', '--repo=o/r']);
    assert.equal(status, 0, err);
    assert.match(out, /^\| Method \| the merge queue of `main`, through the host's auto-merge, as GitHub's GraphQL API is refused here \(the exception of rule 1, verified on `aaaaaaa` and revoked otherwise\) \| ok \|$/m);
    assert.match(out, /Ready: it waits for your ok, naming it \("ok #5"\)\. Then: `gh api -X PUT repos\/o\/r\/pulls\/5\/ccr\/auto_merge -f merge_method=merge`\./);
    assert.deepEqual(writes(gh.calls()), []);
  });

  it('in a cloud session, adds it to the queue through the host, and verifies it is there on the commit checked', () => {
    const gh = github({}, QUEUE);
    const { status, out, err } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 0, out + err);
    assert.deepEqual(writes(gh.calls()), [AUTO], 'no revoke, no gh pr merge');
    assert.match(out, /^\| Method \| in the merge queue of `main` on `aaaaaaa`, through the host's auto-merge, as GitHub's GraphQL API is refused here \(the queue builds `gh-readonly-queue\/main\/pr-5-e{40}` on it\) \| ok \|$/m);
    assert.match(out, /Approved \("ok #5"\) and carried out: `gh api -X PUT repos\/o\/r\/pulls\/5\/ccr\/auto_merge -f merge_method=merge`\./);
    assert.match(out, /GitHub says: in the merge queue of `main`/);
  });

  it('in a cloud session, revokes the auto-merge when the head moved after it', () => {
    const gh = github({ autoMerge: 'moves' }, QUEUE);
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 1);
    assert.deepEqual(writes(gh.calls()), [AUTO, REVOKE]);
    assert.match(out, /^\| Method \| the merge queue of `main`: after the host's auto-merge, the head moved to `ddddddd`, not the commit checked; the auto-merge was revoked \| \*\*holds\*\* \|$/m);
    assert.match(out, /Not merged, though approved \("ok #5"\): after the host's auto-merge, the head moved/);
  });

  it('in a cloud session, revokes the auto-merge when no event puts it in the queue in time', () => {
    const gh = github({ autoMerge: 'none' }, QUEUE);
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 1);
    assert.deepEqual(writes(gh.calls()), [AUTO, REVOKE]);
    assert.match(out, /after the host's auto-merge, no `added_to_merge_queue` event within 0 s; the auto-merge was revoked \| \*\*holds\*\*/);
  });

  it('in a cloud session, revokes when the host refuses the auto-merge, and says what it answered', () => {
    const gh = github({ autoMerge: 'refused' }, QUEUE);
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 1);
    assert.deepEqual(writes(gh.calls()), [AUTO, REVOKE]);
    assert.match(out, /the host's auto-merge was refused \(gh: Auto-merge is not allowed for this pull request \(HTTP 422\)\); the auto-merge was revoked/);
  });

  it('in a cloud session, never asks the host while the checks are not green: the exception never waits on checks', () => {
    for (const checks of [[{ status: 'in_progress', conclusion: null }], [{ status: 'completed', conclusion: 'failure' }], []]) {
      const gh = github({ checks }, QUEUE);
      const { status } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
      assert.equal(status, 1);
      assert.deepEqual(writes(gh.calls()), [], JSON.stringify(checks));
    }
  });

  it('in a cloud session, never asks the host for a queue that squashes or rebases (rule 1)', () => {
    for (const method of ['SQUASH', 'REBASE']) {
      const gh = github({}, { cloud: true, rules: { main: [{ type: 'merge_queue', parameters: { merge_method: method } }] } });
      const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
      assert.equal(status, 1, method);
      assert.deepEqual(writes(gh.calls()), [], method);
      assert.match(out, new RegExp(`merges with ${method.toLowerCase()}, which rule 1 forbids`), method);
    }
  });

  it('in a cloud session, merges a base without a queue with a REST merge commit, never the host', () => {
    const gh = github({}, { cloud: true });
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 0, out);
    assert.deepEqual(writes(gh.calls()), [PUT]);
    assert.equal(gh.calls().some((c) => c.join(' ').includes('ccr/')), false);
  });

  it('on a computer, never takes the host route: the queue goes through gh pr merge', () => {
    const gh = github({}, { ...QUEUE, cloud: false });
    const { status, out } = gh.run(MERGE, ['5', '--repo=o/r', '--approved=ok #5'], temp, fast);
    assert.equal(status, 0, out);
    assert.deepEqual(writes(gh.calls()), [['pr', 'merge', '5', '-R', 'o/r', '--match-head-commit', SHA]]);
    assert.equal(gh.calls().some((c) => c.join(' ').includes('ccr/')), false);
    assert.doesNotMatch(out, /host's auto-merge/);
  });

  it('in a cloud session, reads the classic protection it cannot ask as without a queue, and says so', () => {
    const gh = github({}, { cloud: true, protection: { main: { queue: true } } });
    const { out } = gh.run(MERGE, ['5', '--repo=o/r']);
    assert.match(out, /^- Whether the classic protection of `main` asks for a merge queue could not be read: GitHub's GraphQL API is refused in this session/m);
    assert.match(out, /^\| Method \| a merge commit \| ok \|$/m);
  });
});
