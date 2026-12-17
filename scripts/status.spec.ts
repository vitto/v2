import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { DEFAULTS, validate } from './lib/config.ts';
import { fakeGh, type World } from './lib/fakegh.ts';
import { epic, part, pr } from './lib/fixtures.ts';
import { tempDir } from './lib/testing.ts';
import { landingOf, prState, renderOverview } from './status.ts';

const repo = { owner: 'vitto', name: 'home' };

describe('landingOf', () => {
  it('takes the method of the configuration, else the merge queue GitHub has, else a merge commit', () => {
    assert.equal(landingOf(DEFAULTS, true).method, 'queue');
    assert.equal(landingOf(DEFAULTS, false).method, 'merge');
    assert.equal(landingOf(validate({ merge: { method: 'queue' } }).config, false).method, 'queue');
    assert.deepEqual(
      landingOf(validate({ merge: { blockingWorkflows: ['publish.yml'] } }).config, false).blocking,
      [{ workflow: 'publish.yml' }],
    );
  });
});

describe('prState', () => {
  it('says the queue, what holds a pull request, or ready', () => {
    assert.deepEqual(prState(pr(1, { baseRefName: 'main' })), ['ready']);
    assert.deepEqual(prState(pr(1, { baseRefName: 'main', isInMergeQueue: true })), ['in the merge queue', 'ready']);
    assert.deepEqual(prState(pr(1, { baseRefName: 'main', checks: 'FAILURE', isDraft: true })), ['draft', 'checks red']);
  });
});

describe('renderOverview', () => {
  const pr15 = pr(15, { baseRefName: '12-site', headRefName: '13-part', url: 'https://x/15', checks: 'PENDING' });

  it('shows the legend once, each epic as a summary, the issues outside an epic, the pull requests, the worktrees and what waits for the person', () => {
    const text = renderOverview(
      repo,
      {
        defaultBranch: 'main',
        mergeQueue: false,
        epics: [
          epic({
            number: 12,
            title: 'epic: the site',
            url: 'https://x/12',
            branch: '12-site',
            linkedBranches: ['12-site'],
            parts: [
              part(13, { url: 'https://x/13' }),
              part(16, {
                mentions: [pr(17, { headRefName: '16-b', baseRefName: '12-site', state: 'MERGED', mergedAt: '2026-11-02T00:00:00Z' })],
              }),
            ],
            intoBranch: [pr15],
          }),
        ],
        issues: [
          { ...part(20, { url: 'https://x/20', title: 'a | bug' }), labels: ['bug', 'prg-site'] },
          { ...part(21, { url: 'https://x/21', branches: ['21-c'] }), labels: [] },
        ],
        unread: 0,
        pulls: [pr(14, { baseRefName: 'main', headRefName: '20-fix', url: 'https://x/14', title: 'a | b' }), pr15],
      },
      landingOf(DEFAULTS, false),
      [
        { dir: '/r/home', branch: 'main', here: true, dirty: 0, local: 0 },
        { dir: '/r/home-wt-13', branch: '13-part', here: false, dirty: 2, local: 1 },
        { dir: '/r/home-wt-12-preview', branch: '12-preview', here: false, dirty: 0, local: 4 },
      ],
    );
    assert.match(text, /^## Where `vitto\/home` stands$/m);
    assert.match(text, /^Default branch: `main`, with a merge commit\.$/m);
    assert.equal(text.match(/^\u2705 merged \u00b7 \u26a0\ufe0f pull request open \u00b7 \u23f3 to do$/gmu)?.length, 1);
    assert.equal(
      text.match(
        /^\u{1f534} bug \u00b7 \u{1f535} change \u00b7 \u{1f7e3} css \u00b7 \u{1f7e2} feature \u00b7 \u{1f7e1} docs \u00b7 \u{1f7e0} governance \u00b7 \u{1f7e4} tooling$/gmu,
      )?.length,
      1,
    );
    assert.match(text, /to do\n\n\u{1f534} bug .*\n\n---\n\n### \[12\]/u, 'the two legends, then a rule before the first block');
    assert.match(text, /^### \[12\]\(https:\/\/x\/12\) \u00b7 epic: the site$/m);
    assert.match(text, /^Parts: \u2705 1 \u00b7 \u26a0\ufe0f 1 \u00b7 \u23f3 0$/mu);
    assert.match(text, /^\| \[13\]\(https:\/\/x\/13\) \| \? \| part 13<br>`13-part` \| \u26a0\ufe0f \|$/mu);
    assert.doesNotMatch(text, /\[16\]/, 'a merged part is in the count only');
    assert.match(text, /\n\n---\n\n### Open issues outside an epic\n\n\| # \| Domain \| Details \| State \| Labels \|$/m);
    assert.match(text, /^\| \[20\]\(https:\/\/x\/20\) \| \? \| a \\\| bug<br>`20-fix` \| \u26a0\ufe0f \| bug, prg-site \|$/mu);
    assert.match(text, /^\| \[21\]\(https:\/\/x\/21\) \| \? \| part 21<br>`21-c` \| \u23f3 \| - \|$/mu);
    assert.match(text, /\n\n---\n\n\*\*Open pull requests\*\*\n\n\| # \| Domain \| Details \| Into \| State \|$/m);
    assert.match(text, /^\| \[14\]\(https:\/\/x\/14\) \| \? \| a \\\| b<br>`20-fix` \| `main` \| ready \|$/m);
    assert.match(text, /^\| \[15\]\(https:\/\/x\/15\) \| \? \| .*<br>`13-part` \| `12-site` \| checks running \|$/m);
    assert.match(text, /\n\n---\n\n\*\*Local worktrees\*\*\n/);
    assert.match(text, /\n\n---\n\n\*\*Next action\*\*\n/);
    assert.match(text, /^\| `home` \(here\) \| `main` \| - \| - \| - \|$/m);
    assert.match(text, /^\| `home-wt-13` \| `13-part` \| 2 files \| 1 commit \| \[15\]\(https:\/\/x\/15\) \|$/m);
    assert.match(text, /^\| `home-wt-12-preview` \| `12-preview` \| - \| the local preview, never pushed \| - \|$/m);
    assert.doesNotMatch(text, /^\| \[#/m, 'a number in a first column is a bare number');
    assert.match(text, /- \[#14\]\(https:\/\/x\/14\) is ready to merge into `main`: it waits for your ok \("ok #14", then `gh api -X PUT repos\/<owner>\/<repo>\/pulls\/14\/merge -f merge_method=merge -f sha=<head>`\)\./);
    assert.match(text, /- `home-wt-13` holds work GitHub has not seen: 2 uncommitted files, 1 commit no remote branch holds\./);
    assert.doesNotMatch(text, /home-wt-12-preview` holds/, 'the preview is local by design');
  });

  it('says when there is nothing to decide', () => {
    const text = renderOverview(
      repo,
      { defaultBranch: 'main', mergeQueue: true, epics: [], issues: [], unread: 0, pulls: [] },
      landingOf(DEFAULTS, true),
      [],
    );
    assert.match(text, /through its merge queue/);
    assert.match(text, /No open epic/);
    assert.match(text, /No open issue outside an epic\./);
    assert.match(text, /No open pull request\./);
    assert.match(text, /- Nothing waits for your ok, and no worktree holds work GitHub has not seen\./);
  });

  it('says how many open issues it did not read', () => {
    const text = renderOverview(
      repo,
      { defaultBranch: 'main', mergeQueue: true, epics: [], issues: [], unread: 20, pulls: [] },
      landingOf(DEFAULTS, true),
      [],
    );
    assert.match(text, /^20 more open issues not read: the first 100 only\.$/m);
  });

  it('keeps the epics apart by a rule, and puts none after the last block', () => {
    const text = renderOverview(
      repo,
      {
        defaultBranch: 'main',
        mergeQueue: true,
        epics: [epic({ number: 12, title: 'epic: one' }), epic({ number: 30, title: 'epic: two' })],
        issues: [],
        unread: 0,
        pulls: [],
      },
      landingOf(DEFAULTS, true),
      [],
    );
    assert.match(text, /sub-issue of the epic\.\n\n---\n\n### \[30\]/);
    assert.equal(text.match(/^---$/gm)?.length, 5, 'after the legends, between the epics, before the issues, the pull requests and the next action');
    assert.doesNotMatch(text, /---\s*$/, 'the answer ends with the next action');
  });
});

/*
  status.ts end to end, with the fake gh of scripts/lib/fakegh.ts: the same repository read on a
  computer and in a Claude Code cloud session, which refuses the GraphQL API and gh's porcelain
  (#96). Where every branch is named after its issue (GOVERNANCE.md rule 3) the two answer the
  same, the cloud one with a line saying the links could not be read.
*/
const STATUS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'status.ts');
const temp = tempDir('status');
const world = fakeGh(temp);
const green = [{ status: 'completed', conclusion: 'success' }];

const REPOSITORY: World = {
  repo: 'o/r',
  default_branch: 'main',
  allow_merge_commit: true,
  issues: {
    10: { title: 'epic: the work', sub: [11, 12, 13] },
    11: { title: 'part a', mentions: [21], parent: 10 },
    12: { title: 'part b', mentions: [22], blockedBy: [11], parent: 10 },
    13: { title: 'part c', parent: 10 },
    30: { title: 'a fix', mentions: [31], labels: ['bug'] },
    40: { title: 'later' },
  },
  pulls: {
    21: { head: '11-a', base: '10-epic', state: 'closed', merged_at: '2026-11-02T00:00:00Z', body: 'Closes #11' },
    22: { head: '12-b', base: '10-epic', body: 'Closes #12', checks: green, files: ['a.ts'] },
    23: { head: '10-epic', base: 'main', checks: green, title: 'epic: the work' },
    31: { head: '30-fix', base: 'main', body: 'Closes #30', checks: green },
  },
  branches: ['main', '10-epic', '11-a', '12-b', '30-fix'],
  linked: { 10: ['10-epic'], 11: ['11-a'], 12: ['12-b'], 30: ['30-fix'] },
  compare: { 'main...10-epic': { ahead_by: 3, behind_by: 1 } },
};

const NOTE =
  /^- The branches linked to the issues \(their Development section\) could not be read: GitHub's GraphQL API is refused in this session .*`<issue>-<slug>` \(GOVERNANCE\.md rule 3\)\.\n\n/;

const both = (args: string[], over: Partial<World> = {}) => {
  const computer = world({ ...REPOSITORY, ...over });
  const cloud = world({ ...REPOSITORY, ...over, cloud: true });
  const here = computer.run(STATUS, [...args, '--repo=o/r']);
  const there = cloud.run(STATUS, [...args, '--repo=o/r']);
  return { here, there, computer, cloud };
};

/** The calls of gh that are not the REST API: GraphQL, and the porcelain built on it. */
const notRest = (calls: string[][]) => calls.filter((c) => c[0] !== 'api' || c[1] === 'graphql');

describe('status.ts with a fake gh, on a computer and in a cloud session', () => {
  for (const [what, args] of [
    ['an epic', ['10']],
    ['a part of an epic', ['12']],
    ['a pull request', ['31']],
    ['an issue outside an epic', ['40']],
    ['the branch of an epic', ['10-epic']],
    ['the repository', []],
  ] as const) {
    it(`answers the same for ${what}, the cloud saying the links could not be read`, () => {
      const { here, there, computer, cloud } = both([...args]);
      assert.equal(here.status, 0, here.err);
      assert.equal(there.status, 0, there.err);
      assert.doesNotMatch(here.out, /could not be read/);
      assert.match(there.out, NOTE);
      assert.equal(there.out.replace(NOTE, ''), here.out);
      // the computer asks the GraphQL API for the links only; the cloud is refused it, and asks nothing else of it
      assert.ok(notRest(computer.calls()).every((c) => c[1] === 'graphql' && c.some((a) => a.includes('linkedBranches'))));
      assert.ok(notRest(cloud.calls()).every((c) => c[1] === 'graphql'));
    });
  }

  it('reads an epic from the REST API: its parts in order, their pull requests, checks, dependencies and distance', () => {
    const { here } = both(['10']);
    assert.match(here.out, /^Branch: `10-epic`, 1 commits behind `main`\.$/m);
    assert.match(here.out, /^\| \[11\]\(https:\/\/github\.com\/o\/r\/issues\/11\) \| \? \| part a<br>`11-a` \| \u2705 \|$/mu);
    assert.match(here.out, /^\| \[12\]\(https:\/\/github\.com\/o\/r\/issues\/12\) \| \? \| part b<br>`12-b` \| \u26a0\ufe0f \|$/mu);
    assert.match(here.out, /^\| \[13\]\(https:\/\/github\.com\/o\/r\/issues\/13\) \| \? \| part c \| \u23f3 \|$/mu);
    assert.match(here.out, /^\| \[22\]\(https:\/\/github\.com\/o\/r\/pull\/22\) \| \[12\]\(https:\/\/github\.com\/o\/r\/issues\/12\) \| `10-epic` \| blocked by #11 \|$/m);
    assert.match(here.out, /^\| \[23\]\(https:\/\/github\.com\/o\/r\/pull\/23\) \| the epic \| `main` \| ready \|$/m);
  });

  it('reads the checks and the merge queue from the REST API', () => {
    const { here, there } = both([], {
      rules: { main: [{ type: 'merge_queue' }] },
      pulls: {
        ...REPOSITORY.pulls,
        23: { ...REPOSITORY.pulls[23], events: [{ event: 'added_to_merge_queue' }] },
        31: { ...REPOSITORY.pulls[31], checks: [...green, { status: 'in_progress', conclusion: null }] },
      },
    });
    for (const out of [here.out, there.out]) {
      assert.match(out, /^Default branch: `main`, through its merge queue\.$/m);
      assert.match(out, /^\| \[23\]\(.* \| `main` \| in the merge queue; ready \|$/m);
      assert.match(out, /^\| \[31\]\(.* \| `main` \| checks running \|$/m);
    }
  });

  it('takes the branch of an issue by its name where the link cannot be read, and only then', () => {
    // a branch linked to #40 that is not named after it: the link finds it, the name cannot
    const { here, there } = both(['40'], {
      branches: [...REPOSITORY.branches, 'later-work', '40-draft'],
      linked: { ...REPOSITORY.linked, 40: ['later-work'] },
    });
    assert.match(here.out, /^Branch: `later-work`\.$/m);
    assert.match(there.out, NOTE);
    assert.match(there.out, /^Branch: `40-draft`\.$/m);
  });

  it('never asks for gh repo view, gh pr view or gh run list: the cloud session refuses them', () => {
    const { cloud } = both(['31']);
    assert.deepEqual(
      cloud.calls().filter((c) => c[0] !== 'api'),
      [],
    );
  });
});
