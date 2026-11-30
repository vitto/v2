import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULTS, validate } from './lib/config.ts';
import { epic, part, pr } from './lib/fixtures.ts';
import { parsePlan } from './lib/plan.ts';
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
    assert.match(text, /- \[#14\]\(https:\/\/x\/14\) is ready to merge into `main`: it waits for your ok \("ok #14", then `gh pr merge 14 --merge`\)\./);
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

describe('renderOverview with the plan of the open work', () => {
  const body = [
    '## The sequence',
    '',
    '### Phase 1 - now',
    '',
    '| # | Work | Lane | Into | Waits for |',
    '|---|------|------|------|-----------|',
    '| 1 | #21 the fix (PR #14) | Direct | `main` | the maintainer\'s ok |',
    '| 2 | #30 the second epic | Epic | `main` | its parts |',
    '',
    '### Phase 2 - the major',
    '',
    '| # | Work | Lane | Into | Waits for |',
    '|---|------|------|------|-----------|',
    '| 3 | #12 the first epic | Major | `main` | #30 |',
  ].join('\n');
  const overview = {
    defaultBranch: 'main',
    mergeQueue: false,
    epics: [
      epic({ number: 12, title: 'epic: one', url: 'https://x/12', blockedBy: [{ number: 30, state: 'OPEN' as const }, { number: 9, state: 'CLOSED' as const }] }),
      epic({ number: 30, title: 'epic: two', url: 'https://x/30', branch: '30-two', linkedBranches: ['30-two'] }),
      epic({ number: 40, title: 'epic: three', url: 'https://x/40', branch: '40-three', linkedBranches: ['40-three'] }),
    ],
    issues: [
      { ...part(20, { url: 'https://x/20', blockedBy: [{ number: 21, state: 'OPEN' as const }] }), labels: [] },
      { ...part(21, { url: 'https://x/21' }), labels: [] },
    ],
    unread: 0,
    pulls: [
      pr(15, { baseRefName: '30-two', headRefName: '31-part', url: 'https://x/15' }),
      pr(14, { baseRefName: 'main', headRefName: '21-fix', url: 'https://x/14', body: 'Closes #21' }),
    ],
  };
  const view = (states: [number, 'OPEN' | 'CLOSED' | 'MERGED'][]) => ({
    number: 50,
    url: 'https://x/50',
    plan: parsePlan(body),
    states: new Map(states),
  });

  it('puts the epics, the issues and the ready pull requests in the order of the sequence, the rest after', () => {
    const text = renderOverview(repo, overview, landingOf(DEFAULTS, false), [], view([[21, 'OPEN'], [14, 'OPEN'], [30, 'OPEN'], [12, 'OPEN']]));
    assert.match(text, /^In the order of the plan \[#50\]\(https:\/\/x\/50\): what it names first, by its place in the sequence, then the rest\.$/m);
    const headings = [...text.matchAll(/^### \[(\d+)\]/gm)].map((m) => Number(m[1]));
    assert.deepEqual(headings, [30, 12, 40], 'phase 1, then the major, then what the plan does not name');
    const rows = [...text.split('### Open issues outside an epic')[1].matchAll(/^\| \[(\d+)\]/gm)].map((m) => Number(m[1]));
    assert.deepEqual(rows.slice(0, 2), [21, 20]);
    const ready = [...text.split('**Next action**')[1].matchAll(/^- \[#(\d+)\]/gm)].map((m) => Number(m[1]));
    assert.deepEqual(ready, [14, 15], 'the pull request of step 1, then the one into the epic of step 2');
  });

  it('says what each epic and each issue waits for, the open ones only', () => {
    const text = renderOverview(repo, overview, landingOf(DEFAULTS, false), []);
    assert.match(text, /^Waits for #30\.$/m);
    assert.doesNotMatch(text, /#9\b/, 'a wait met is not shown');
    assert.match(text, /^\| \[20\]\(https:\/\/x\/20\) \| \? \| part 20 \| \u23f3 waits for #21 \| - \|$/mu);
  });

  it('opens the next action with the next step of the sequence, a step done skipped', () => {
    const text = renderOverview(repo, overview, landingOf(DEFAULTS, false), [], view([[21, 'CLOSED'], [14, 'MERGED'], [30, 'OPEN'], [12, 'OPEN']]));
    assert.match(text, /\*\*Next action\*\*\n\n- Next in the plan \[#50\]\(https:\/\/x\/50\): Phase 1 - now, step 2, #30 the second epic; it waits for its parts\.\n/);
    const done = renderOverview(repo, overview, landingOf(DEFAULTS, false), [], view([[21, 'CLOSED'], [14, 'MERGED'], [30, 'CLOSED'], [12, 'CLOSED']]));
    assert.match(done, /- Every step of the plan \[#50\]\(https:\/\/x\/50\) is done: `\/v2:work plan` places what comes next\./);
  });
});
