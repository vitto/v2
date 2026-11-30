import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { facts, issue, planIssue, pull } from './fixtures.ts';
import {
  MANY_FILES,
  analyse,
  bodyWaits,
  cells,
  draftOf,
  inFlight,
  laneOf,
  numbersIn,
  parsePlan,
  renderPlan,
  sequenceOrder,
  worldOf,
  type Facts,
} from './plan.ts';

const MAGMA = readFileSync(new URL('./fixtures/plan-magma-1623.md', import.meta.url), 'utf8');

/** A plan in the format of #1623: a fix, the studio epic, the major and its sync, a fork in parallel. */
const BODY = `The order of the open work.

Updated 2026-11-30.

## The lanes

| Lane | What goes in it | Where it lands |
|------|-----------------|----------------|
| Direct | One issue | \`main\` |

## The sequence

### Phase 1 - now

| # | Work | Lane | Into | Waits for |
|---|------|------|------|-----------|
| 1 | #12 the fix (PR #13) | Direct | \`main\` | the maintainer's ok |
| 2 | #25 the studio layout | Epic | \`main\` | its pull request |

### Phase 2 - the major

| # | Work | Lane | Into | Waits for |
|---|------|------|------|-----------|
| 3 | Sync of \`20-kit-3\` with \`main\` | Major | \`20-kit-3\` | step 2 |
| 4 | #20 Kit 3 | Major | \`main\`, then release 3.0 | steps 1-3 |

### In parallel

| Work | Lane | Note |
|------|------|------|
| #40 (PR #41) | Direct | from a fork |

## Relations

| Work | Waits for | Kind | Why | Source |
|------|-----------|------|-----|--------|
| #20 | #25 | Dependency | They share 28 files: Kit 3 syncs once, after the new layout | Decision 1 |

## Decisions

### 1. Kit 3 lands after everything that can land before it (2026-11-30)

Kit 3 (#20) shares 28 files with #25; its branch \`20-kit-3\` syncs once, after it.
`;

const STUDIO = Array.from({ length: 28 }, (_, i) => `studio/src/page-${i}.ts`);

/** The repository the plan above describes, nothing changed since the plan. */
const base = (over: Partial<Facts> = {}): Facts =>
  facts({
    planNumber: 50,
    plan: planIssue(BODY),
    issues: [
      issue(12),
      issue(20, {
        title: 'epic: kit 3',
        labels: ['breaking change'],
        parts: [
          { number: 21, state: 'OPEN' },
          { number: 22, state: 'CLOSED' },
        ],
        branches: ['20-kit-3'],
        behind: 40,
        files: [...STUDIO, 'tokens/colors.json'],
        blockedBy: [{ number: 25, state: 'OPEN' }],
        dependencyEvents: [{ kind: 'added', number: 25, at: '2026-11-30T10:00:05Z' }],
      }),
      issue(21, { parent: 20, labels: ['breaking change'] }),
      issue(22, { parent: 20, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-11-10T00:00:00Z' }),
      issue(25, { title: 'epic: the studio layout', parts: [{ number: 26, state: 'CLOSED' }], branches: ['25-studio'], files: STUDIO }),
      issue(26, { parent: 25, state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue(40),
    ],
    pulls: [
      pull(13, { headRefName: '12-fix', body: 'Closes #12', files: ['src/fix.ts'] }),
      pull(41, { headRefName: 'patch-1', body: 'Fixes #40', fork: true, checks: null }),
    ],
    ...over,
  });

const kinds = (f: Facts) => analyse(worldOf(f)).questions.map((q) => [q.kind, q.numbers]);

describe('the format of the body', () => {
  it('reads the plan of Magma, #1623: its phases, its steps, its relations and its decisions', () => {
    const plan = parsePlan(MAGMA);
    assert.equal(plan.updated, '2026-11-30');
    assert.deepEqual(plan.sections, ['The lanes', 'The sequence', 'Relations', 'Decisions']);
    assert.equal(plan.steps.length, 14);
    assert.deepEqual(
      plan.steps.slice(0, 4).map((s) => [s.phaseIndex, s.step, s.numbers, s.lane]),
      [
        [0, 1, [1620, 1621], 'Direct'],
        [0, 2, [1554, 1572], 'Direct'],
        [0, 3, [1443], 'Epic'],
        [0, 4, [1397], 'Epic'],
      ],
    );
    const sync = plan.steps.find((s) => s.step === 8);
    assert.deepEqual([sync?.numbers, sync?.phaseIndex], [[], 2], 'a sync is a step with no number');
    assert.deepEqual(
      plan.steps.filter((s) => s.phaseIndex === 3).map((s) => [s.step, s.numbers]),
      [
        [null, [1600]],
        [null, [1364]],
      ],
      'phase 4 has no column #; the numbers of a step are those of its column Work',
    );
    assert.deepEqual(
      plan.steps.filter((s) => s.phaseIndex === null).map((s) => s.numbers),
      [[1537, 1542, 1539, 1543, 1538, 1547, 1540, 1548], [1503, 1508]],
      'in parallel: no order',
    );
    assert.deepEqual(
      plan.relations.map((r) => [r.work, r.waitsFor, r.kind]),
      [
        [[1292], [1397], 'dependency'],
        [[1292], [1487, 1579], 'release'],
        [[1600], [1601], 'dependency'],
        [[1364], [1397], 'dependency'],
      ],
    );
    assert.deepEqual(
      plan.decisions.map((d) => [d.number, d.date]),
      [
        [1, '2026-11-30'],
        [2, '2026-11-30'],
        [3, '2026-11-30'],
      ],
    );
    assert.ok(plan.decisions[1].branches.includes('1292-magma-3'));
    assert.ok(plan.decisions[1].numbers.includes(1622));
  });

  it('reads the numbers of a text once each, and the cells of a row without an escaped pipe', () => {
    assert.deepEqual(numbersIn('#12 (PR #13), #12 and [#14](x); steps 1-9'), [12, 13, 14]);
    assert.deepEqual(cells('| a \\| b | #2 |'), ['a \\| b', '#2']);
  });

  it('gives each number its place in the sequence, for the status job', () => {
    const order = sequenceOrder(parsePlan(BODY));
    assert.deepEqual([order.get(12), order.get(13), order.get(25), order.get(20), order.get(40)], [0, 0, 1, 3, 4]);
  });
});

describe('the lanes', () => {
  it('reads the structure and the labels: the major, an epic, direct; a part and a pull request take their unit', () => {
    const world = worldOf(base({ pulls: [...base().pulls, pull(30, { baseRefName: '20-kit-3', headRefName: '21-rename', body: 'Closes #21' })] }));
    assert.deepEqual(laneOf(world, 20), { lane: 'major', why: 'an epic labelled `breaking change`' });
    assert.equal(laneOf(world, 21).lane, 'major', 'a part of the major');
    assert.equal(laneOf(world, 30).lane, 'major', 'a pull request into its branch');
    assert.equal(laneOf(world, 25).lane, 'epic');
    assert.equal(laneOf(world, 13).lane, 'direct', 'the pull request of a direct issue');
    assert.equal(laneOf(worldOf(base({ majorLabel: null })), 20).lane, 'epic', 'without the label, no major by the rules');
  });

  it('takes as work in flight the open epics and the units of the open pull requests, never the backlog', () => {
    assert.deepEqual(inFlight(worldOf(base({ issues: [...base().issues, issue(99)] }))), [12, 20, 25, 40]);
  });
});

describe('what changed since the last run', () => {
  it('holds: nothing changed, nothing to ask, nothing to write', () => {
    const world = worldOf(base());
    const analysis = analyse(world);
    assert.deepEqual(analysis.changes, []);
    assert.deepEqual(analysis.questions, []);
    assert.deepEqual(analysis.relations.map((r) => [r.work, r.waitsFor, r.todo]), [[20, 25, 'holds']]);
    assert.match(renderPlan(world, analysis), /- The plan holds: nothing changed on GitHub since the last run, nothing to ask, nothing to write\.$/);
  });

  it('brings in what merged and closed after the last edit of the body, and the steps done', () => {
    const f = base();
    f.pulls[0] = { ...f.pulls[0], state: 'MERGED', mergedAt: '2026-12-01T08:00:00Z' };
    f.issues[0] = { ...f.issues[0], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-01T08:00:01Z' };
    const analysis = analyse(worldOf(f));
    assert.deepEqual(
      analysis.changes.map((c) => [c.number, c.what, c.where]),
      [
        [13, 'merged into `main`', 'Phase 1 - now, step 1'],
        [12, 'closed', 'Phase 1 - now, step 1'],
      ],
    );
    assert.deepEqual(analysis.doneSteps.map((s) => s.step), [1]);
    assert.deepEqual(analysis.questions, [], 'the state flows from GitHub to the plan without a question');
  });

  it('leaves out what happened before the last run', () => {
    const f = base();
    f.issues[0] = { ...f.issues[0], state: 'CLOSED', closedAt: '2026-11-30T09:00:00Z' };
    assert.deepEqual(analyse(worldOf(f)).changes, []);
  });
});

describe('the relations', () => {
  it('writes on GitHub a relation of the plan that GitHub misses: the order flows from the plan', () => {
    const f = base();
    f.issues[1] = { ...f.issues[1], blockedBy: [], dependencyEvents: [] };
    const analysis = analyse(worldOf(f));
    assert.deepEqual(analysis.writes, ['gh issue edit 20 -R o/r --add-blocked-by 25']);
    assert.deepEqual(analysis.questions, []);
  });

  it('asks when someone removed it on GitHub after the last run', () => {
    const f = base();
    f.issues[1] = {
      ...f.issues[1],
      blockedBy: [],
      dependencyEvents: [
        { kind: 'added', number: 25, at: '2026-11-30T10:00:05Z' },
        { kind: 'removed', number: 25, at: '2026-12-01T09:00:00Z' },
      ],
    };
    assert.deepEqual(kinds(f), [['removed-on-github', [20, 25]]]);
    assert.deepEqual(analyse(worldOf(f)).writes, []);
  });

  it('says a wait met or a work done leaves the table, and asks when what it waits for closed without landing', () => {
    const met = base();
    met.issues[4] = { ...met.issues[4], state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-01T00:00:00Z' };
    assert.deepEqual(analyse(worldOf(met)).relations.map((r) => r.todo), ['met']);
    const fell = base();
    fell.issues[4] = { ...fell.issues[4], state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: '2026-12-01T00:00:00Z' };
    assert.deepEqual(kinds(fell), [['reason-fell', [20, 25]]]);
  });

  it('asks the kind of a "blocked by" added on GitHub after the last run, and only lists an older one', () => {
    const added = (at: string) => {
      const f = base();
      f.issues[0] = { ...f.issues[0], blockedBy: [{ number: 25, state: 'OPEN' }], dependencyEvents: [{ kind: 'added', number: 25, at }] };
      return f;
    };
    assert.deepEqual(kinds(added('2026-12-01T00:00:00Z')), [['relation-not-in-plan', [12, 25]]]);
    const older = analyse(worldOf(added('2026-11-20T00:00:00Z')));
    assert.deepEqual(older.relations.map((r) => [r.work, r.todo]), [[20, 'holds'], [12, 'listed']]);
    assert.deepEqual(
      older.questions.map((q) => [q.kind, q.numbers]),
      [['order', [12, 25]]],
      'not its kind; but the plan lands #12 before what it waits for, and that is asked',
    );
  });

  it('leaves the order between the parts of one epic to the epic', () => {
    const f = base();
    f.issues[2] = { ...f.issues[2], blockedBy: [{ number: 22, state: 'OPEN' }], dependencyEvents: [{ kind: 'added', number: 22, at: '2026-12-01T00:00:00Z' }] };
    assert.deepEqual(kinds(f), []);
  });
});

describe('the questions', () => {
  it('places new work by asking: an epic opened since the last run, never appended at the end', () => {
    const f = base();
    f.issues.push(issue(60, { title: 'epic: search', createdAt: '2026-12-01T00:00:00Z', parts: [{ number: 61, state: 'OPEN' }] }));
    const analysis = analyse(worldOf(f));
    assert.deepEqual(analysis.questions.map((q) => [q.kind, q.numbers]), [['new-work', [60]]]);
    assert.match(analysis.questions[0].facts[0], /lane by the rules: epic/);
  });

  it('asks about a pull request opened since for an old issue, and only lists old work the plan left out', () => {
    const f = base();
    f.issues.push(issue(70), issue(80, { parts: [{ number: 81, state: 'OPEN' }] }));
    f.pulls.push(pull(71, { headRefName: '70-x', createdAt: '2026-12-01T00:00:00Z' }));
    const analysis = analyse(worldOf(f));
    assert.deepEqual(analysis.questions.map((q) => [q.kind, q.numbers]), [['new-work', [70]]]);
    assert.deepEqual(analysis.outside, [80]);
  });

  it(`asks about work that shares ${MANY_FILES} files or more when nothing orders it`, () => {
    const f = base();
    f.pulls[0] = { ...f.pulls[0], files: STUDIO.slice(0, MANY_FILES) };
    assert.deepEqual(kinds(f), [['shared-files', [12, 25]]], 'both in phase 1, no relation');
    f.pulls[0] = { ...f.pulls[0], files: STUDIO.slice(0, MANY_FILES - 1) };
    assert.deepEqual(kinds(f), [], 'below the threshold');
    const ordered = analyse(worldOf(base())).shared;
    assert.deepEqual(ordered.map((p) => [p.a, p.b, p.files, p.order]), [[20, 25, 28, 'a relation orders them']]);
  });

  it('finds a dependency written only in a body edited since: a column of a table, or a word before a number', () => {
    assert.deepEqual(
      bodyWaits('| Part | Depends on |\n|---|---|\n| #1403 | #1402; Weights also #1487 in `main` |').map((c) => [c.part, c.waitsFor]),
      [
        [1403, 1402],
        [1403, 1487],
      ],
    );
    assert.deepEqual(
      bodyWaits('2. The panel (3.x, after #1292 lands). #1602\nRefs #9.').map((c) => [c.waitsFor, c.part, c.line]),
      [[1292, 1602, 'The panel (3.x, after #1292 lands).']],
    );
    const f = base();
    f.issues[4] = { ...f.issues[4], body: 'The new layout needs #40 first.', editedAt: '2026-12-01T00:00:00Z' };
    assert.deepEqual(kinds(f), [['body-dependency', [25, 40]]]);
    f.issues[4] = { ...f.issues[4], editedAt: '2026-11-29T00:00:00Z' };
    assert.deepEqual(kinds(f), [], 'a body the last run already saw');
  });

  it('asks about the commits only on this disk on every run, until they are pushed', () => {
    const local = [{ branch: '20-kit-3', dir: '/r/kit-wt-20', commits: 2, files: [STUDIO[0], 'studio/src/wash.ts'], nearest: '20-kit-3' }];
    const analysis = analyse(worldOf(base({ local })));
    assert.deepEqual(analysis.questions.map((q) => [q.kind, q.numbers]), [['local-work', [20]]]);
    assert.match(analysis.questions[0].facts.join('\n'), /1 of its files is changed by #25/);
    assert.match(analysis.questions[0].options[0], /before that branch syncs/);
    const named = planIssue(`${BODY}\n### 2. The wash waits on this disk (2026-12-01)\n\n\`20-kit-3\` keeps its commits here.\n`);
    assert.deepEqual(kinds(base({ local, plan: named })), [['local-work', [20]]], 'a decision does not keep work that can be lost out of sight');
  });

  it('asks when the lane of the plan is not the lane of the rules, and when a breaking change heads to the default branch', () => {
    const f = base();
    f.issues[0] = { ...f.issues[0], parts: [{ number: 14, state: 'OPEN' }] };
    assert.deepEqual(kinds(f), [['lane', [12]]], 'the fix became an epic');
    const g = base();
    g.pulls.push(pull(31, { headRefName: '21-rename', body: 'Closes #21', createdAt: '2026-12-01T00:00:00Z' }));
    assert.deepEqual(kinds(g), [['lane', [31]]], 'a part of the major into `main`');
  });

  it('asks when what waits comes before what it waits for', () => {
    const body = BODY.replace('| #20 | #25 | Dependency |', '| #25 | #20 | Dependency |');
    const f = base({ plan: planIssue(body) });
    f.issues[1] = { ...f.issues[1], blockedBy: [], dependencyEvents: [] };
    f.issues[4] = { ...f.issues[4], blockedBy: [{ number: 20, state: 'OPEN' }] };
    assert.deepEqual(kinds(f), [['order', [25, 20]]]);
  });
});

describe('without a plan', () => {
  it('drafts a sequence by the rules: what waits after what it waits for, the major after the rest, a fork in parallel', () => {
    const f = base({ plan: null, planNumber: null });
    f.issues.push(issue(90, { parts: [{ number: 91, state: 'OPEN' }], blockedBy: [{ number: 21, state: 'OPEN' }] }));
    const world = worldOf(f);
    assert.deepEqual(draftOf(world, inFlight(world)), [
      { phase: 'Phase 1', units: [12, 25] },
      { phase: 'Phase 2 - the major', units: [20] },
      { phase: 'Phase 3 - after the major', units: [90] },
      { phase: 'In parallel', units: [40] },
    ]);
  });

  it('asks the kind of every relation on GitHub, and offers to create the plan', () => {
    const f = base({ plan: null, planNumber: null });
    const world = worldOf(f);
    const analysis = analyse(world);
    assert.deepEqual(analysis.questions.map((q) => [q.kind, q.numbers]), [['relation-not-in-plan', [20, 25]]]);
    const text = renderPlan(world, analysis);
    assert.match(text, /^No plan yet: `plan\.issue` is not set in \.claude\/v2\.json\.$/m);
    assert.match(text, /\*\*A draft of the sequence, by the rules\*\*/);
    assert.match(text, /- Create the plan on the person's yes: `gh issue create` with the body, `gh issue pin`, then `plan\.issue` in \.claude\/v2\.json\.$/m);
  });
});

describe('the report', () => {
  it('opens with the plan and the release, keeps its blocks apart by a rule, numbers the questions and ends with the next action', () => {
    const f = base({ running: [{ workflow: 'publish.yml', event: 'workflow_dispatch', status: 'in_progress', url: 'u' }] });
    f.issues.push(issue(60, { createdAt: '2026-12-01T00:00:00Z', parts: [{ number: 61, state: 'OPEN' }] }));
    f.issues[1] = { ...f.issues[1], blockedBy: [], dependencyEvents: [] };
    const world = worldOf(f);
    const text = renderPlan(world, analyse(world));
    assert.match(text, /^## The plan of `o\/r`$/m);
    assert.match(text, /^Plan: \[50\]\(https:\/\/github\.com\/o\/r\/issues\/50\), Work plan: the order of the open work, pinned; the last run: 2026-11-30 10:00 UTC/m);
    assert.match(text, /^Default branch `main`; latest release `v2\.4\.0`, 2026-11-20, 12 commits on `main` since; a release running: `publish\.yml` \(workflow_dispatch, in_progress\)\.$/m);
    assert.match(text, /\n\n---\n\n\*\*What changed on GitHub since the last run\*\*\n\nNothing, in the work the plan names\./);
    assert.match(text, /^\| \[20\]\(.*\) \| \[25\]\(.*\) \| dependency \| missing \| write: `gh issue edit 20 -R o\/r --add-blocked-by 25` \|$/m);
    assert.match(text, /\*\*Questions\*\*, one at a time, in this order\n\n1\. \*\*new work, with no place in the plan\*\*: #60, new since the last run\.\n {3}- /);
    assert.match(text, /- Ask question 1 of 1, then the next, one at a time/);
    assert.match(text, /- Write 1 relation of the plan on GitHub, on the person's yes: `gh issue edit 20 -R o\/r --add-blocked-by 25`\.$/m);
    assert.doesNotMatch(text, /^\| \[#/m, 'a number in a first column is a bare number');
    assert.doesNotMatch(text, /---\s*$/, 'the answer ends with the next action');
  });

  it('asks to pin a plan that is not pinned', () => {
    const world = worldOf(base({ plan: planIssue(BODY, { pinned: false }) }));
    assert.match(renderPlan(world, analyse(world)), /- Pin the plan, on the person's yes: `gh issue pin 50 -R o\/r`\.$/m);
  });
});
