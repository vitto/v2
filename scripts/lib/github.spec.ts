import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  inQueueByEvents,
  outsideEpics,
  reviewDecisionOf,
  rollup,
  toPullRequest,
  type RawOpenIssue,
  type RestPull,
} from './github.ts';

const issue = (number: number, over: Partial<RawOpenIssue> = {}): RawOpenIssue => ({
  number,
  title: `issue ${number}`,
  url: `https://x/${number}`,
  state: 'OPEN',
  linkedBranches: { nodes: [] },
  parent: null,
  subIssuesSummary: { total: 0 },
  labels: { nodes: [] },
  ...over,
});

describe('outsideEpics', () => {
  it('leaves out the epics and the parts of the open epics, and keeps the parts of any other epic', () => {
    const kept = outsideEpics(
      [
        issue(30),
        issue(31, { subIssuesSummary: { total: 2 } }),
        issue(32, { parent: { number: 31 } }),
        issue(33, { parent: { number: 9 } }),
      ],
      new Set([31]),
    );
    assert.deepEqual(
      kept.map((one) => one.number),
      [30, 33],
    );
  });

  it('keeps the labels and the linked branches, a deleted branch left out', () => {
    const [one] = outsideEpics(
      [
        issue(30, {
          labels: { nodes: [{ name: 'bug' }, { name: 'prg-site' }] },
          linkedBranches: { nodes: [{ ref: { name: '30-fix' } }, { ref: null }] },
        }),
      ],
      new Set(),
    );
    assert.deepEqual(one, {
      number: 30,
      title: 'issue 30',
      url: 'https://x/30',
      state: 'OPEN',
      branches: ['30-fix'],
      blockedBy: [],
      mentions: [],
      labels: ['bug', 'prg-site'],
    });
  });
});

describe('rollup', () => {
  const run = (status: string, conclusion: string | null = null) => ({ status, conclusion });

  it('is green only when every check passed, and none reported is not green', () => {
    assert.equal(rollup([], []), null);
    assert.equal(rollup([run('completed', 'success'), run('completed', 'skipped'), run('completed', 'neutral')], [{ state: 'success' }]), 'SUCCESS');
  });

  it('is running while any check is not done, and red when any failed, whatever else runs', () => {
    assert.equal(rollup([run('completed', 'success'), run('queued')], []), 'PENDING');
    assert.equal(rollup([run('completed', 'success')], [{ state: 'pending' }]), 'PENDING');
    for (const conclusion of ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'])
      assert.equal(rollup([run('completed', conclusion), run('in_progress')], []), 'FAILURE', conclusion);
    assert.equal(rollup([], [{ state: 'error' }, { state: 'pending' }]), 'ERROR');
    assert.equal(rollup([], [{ state: 'failure' }, { state: 'error' }]), 'FAILURE');
  });
});

describe('reviewDecisionOf', () => {
  const review = (login: string, state: string) => ({ user: { login }, state });

  it('reads the last review of each reviewer: a comment decides nothing, a dismissed one counts for nothing', () => {
    assert.equal(reviewDecisionOf([], 0), null);
    assert.equal(reviewDecisionOf([review('a', 'COMMENTED')], 0), null);
    assert.equal(reviewDecisionOf([review('a', 'APPROVED'), review('a', 'COMMENTED')], 0), 'APPROVED');
    assert.equal(reviewDecisionOf([review('a', 'CHANGES_REQUESTED'), review('a', 'APPROVED')], 0), 'APPROVED');
    assert.equal(reviewDecisionOf([review('a', 'APPROVED'), review('b', 'CHANGES_REQUESTED')], 0), 'CHANGES_REQUESTED');
    assert.equal(reviewDecisionOf([review('a', 'CHANGES_REQUESTED'), review('a', 'DISMISSED')], 0), null);
  });

  it('asks for a review while the approvals are fewer than the rules of the base ask', () => {
    assert.equal(reviewDecisionOf([], 1), 'REVIEW_REQUIRED');
    assert.equal(reviewDecisionOf([review('a', 'APPROVED')], 2), 'REVIEW_REQUIRED');
    assert.equal(reviewDecisionOf([review('a', 'APPROVED'), review('b', 'APPROVED')], 2), 'APPROVED');
  });
});

describe('inQueueByEvents', () => {
  it('follows the last merge-queue event of the pull request', () => {
    assert.equal(inQueueByEvents([]), false);
    assert.equal(inQueueByEvents([{ event: 'labeled' }, { event: 'added_to_merge_queue' }, { event: 'labeled' }]), true);
    assert.equal(inQueueByEvents([{ event: 'added_to_merge_queue' }, { event: 'removed_from_merge_queue' }]), false);
  });
});

describe('toPullRequest', () => {
  const raw: RestPull = {
    number: 5,
    title: 'fix',
    html_url: 'https://github.com/o/r/pull/5',
    state: 'open',
    draft: true,
    created_at: '2026-11-01T00:00:00Z',
    merged_at: null,
    body: null,
    head: { ref: '5-fix', sha: 'a'.repeat(40), repo: { full_name: 'o/r' } },
    base: { ref: 'main', repo: { full_name: 'o/r' } },
    mergeable: null,
  };

  it('writes the REST pull request in the fields the reports read', () => {
    assert.deepEqual(toPullRequest(raw, { checks: 'SUCCESS', isInMergeQueue: true }), {
      number: 5,
      title: 'fix',
      url: 'https://github.com/o/r/pull/5',
      state: 'OPEN',
      isDraft: true,
      baseRefName: 'main',
      headRefName: '5-fix',
      createdAt: '2026-11-01T00:00:00Z',
      mergedAt: null,
      body: '',
      mergeable: 'UNKNOWN',
      isInMergeQueue: true,
      checks: 'SUCCESS',
      files: [],
    });
  });

  it('is merged when it has a merge time, closed without one; mergeable as GitHub computed it', () => {
    assert.equal(toPullRequest({ ...raw, state: 'closed', merged_at: '2026-11-02T00:00:00Z' }).state, 'MERGED');
    assert.equal(toPullRequest({ ...raw, state: 'closed' }).state, 'CLOSED');
    assert.equal(toPullRequest({ ...raw, mergeable: true }).mergeable, 'MERGEABLE');
    assert.equal(toPullRequest({ ...raw, mergeable: false }).mergeable, 'CONFLICTING');
  });
});
