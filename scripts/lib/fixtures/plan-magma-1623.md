The order of the open work of this repository: what lands first, what waits for what, and why, readable here without opening the project or asking an agent.

This issue decides the order; GitHub follows it: each relation below is also recorded on its issue as "blocked by", so the page of that issue shows what it waits for. The state of each piece (merged, opened, closed) comes the other way, from GitHub into this issue. It is kept by `/v2:work plan` on the maintainer's decisions, one at a time; each run brings in what changed on GitHub, and asks where to place new work.

Updated 2026-11-30.

## The lanes

| Lane | What goes in it | Where it lands |
|------|-----------------|----------------|
| Direct | One issue that can be released on its own | `main`, through the merge queue |
| Epic | Parts that cannot be released halfway | The branch of the epic, then `main` with one pull request |
| Major | Breaking changes | The branch of the major; it lands last, when the maintainer opens its release |

`main` stays releasable: what lands there can be published as it is. An epic never branches off another one: a part that needs another epic waits for it to land.

A wait is of one of two kinds: a **dependency** (the work needs the other one) or a **release** choice (the order in which people should see the work). Both are recorded on GitHub as "blocked by"; the kind and the reason are written under Relations.

## The sequence

### Phase 1 - now

| # | Work | Lane | Into | Waits for |
|---|------|------|------|-----------|
| 1 | #1620 the skill `when-and-where` (PR #1621) | Direct | `main` | the maintainer's ok |
| 2 | #1554 `mds-separator` tone (PR #1572) | Direct | `main` | the maintainer's ok |
| 3 | #1443 a States story for every component | Epic | `main` | #1452 (PR #1569) and #1448 (PR #1619) into the epic, then its "Done when" |
| 4 | #1397 studio architecture | Epic | `main` | a sync with `main` (8 commits), then its pull request |

### Phase 2 - Magma 2 grows before Magma 3

| # | Work | Lane | Into | Waits for |
|---|------|------|------|-----------|
| 5 | #1487 the patterns of the studio redesign | Epic | `main` | its parts #1489 and #1490 |
| 6 | #1579 when to use and where to place each component | Epic | `main` | the two usage files in the other 113 components |

### Phase 3 - Magma 3

Its branch moves on during phases 1 and 2 (steps 7 to 9); only its landing on `main` waits for them (decision 3).

| # | Work | Lane | Into | Waits for |
|---|------|------|------|-----------|
| 7 | The wash of a theme in the studio (PR #1622) | Major | `1292-magma-3` | the maintainer's ok; it lands before the sync of step 8 |
| 8 | Sync of `1292-magma-3` with `main` (121 commits) | Major | `1292-magma-3` | step 4; after it, the usual sync before each part |
| 9 | #1472 follow-up (PR #1480), #1475, #1601 | Major | `1292-magma-3` | step 8 |
| 10 | #1292 Magma 3 | Major | `main`, then release 3.0 | steps 1-9; the release line of Magma 2 (`support/v2.x`) is the release maintainer's call |

### Phase 4 - after Magma 3

| Work | Lane | Waits for |
|------|------|-----------|
| #1600 `mds-filter` becomes the panel of the filters | Epic | #1601 (in Magma 3) |
| #1364 theme studio, round 3 | Epic | #1397 |

### In parallel

| Work | Lane | Note |
|------|------|------|
| #1537 (PR #1542), #1539 (PR #1543), #1538 (PR #1547), #1540 (PR #1548) | Direct | contributions from a fork: their checks have not run yet |
| #1503 (PR #1508) | Direct | contribution from a fork: changes requested |

## Relations

| Work | Waits for | Kind | Why | Source |
|------|-----------|------|-----|--------|
| #1292 | #1397 | Dependency | They share 28 files: Magma 3 syncs once, after the new layout of the studio is on `main` | Decision 1 |
| #1292 | #1487, #1579 | Release | People who just adopted Magma 2 see what it gains before a major asks every product to run the codemod | Decision 3 |
| #1600 | #1601 | Dependency | The panel takes the name `mds-filter`, which the rename frees | The body of #1600 |
| #1364 | #1397 | Dependency | #1578 needs the Opening of #1402 | The body of #1364 |

## Decisions

### 1. Magma 3 lands after everything that can land before it (2026-11-30)

Magma 3 shares files with every other epic and every pull request into `main`, so whatever lands on `main` first is one more thing its sync takes in; but three of its parts are still open, so it cannot land today anyway. Chosen: what can land today lands first (phase 1), then Magma 3 syncs once and lands. Why: freezing `main` now would hold the rest without bringing Magma 3 closer, and the branch still moving is the one that should take in the finished work.

### 2. The studio work of Magma 3 lands before its sync (2026-11-30)

Two commits of the studio (the wash of a theme, light and dark tuned apart) lived only on a local disk, written on the old layout of the studio that #1397 reorganised. Chosen: pushed (PR #1622) and merged into `1292-magma-3` before its sync with `main`, an exception to "sync before each part". Why: the sync moves all of Magma 3's studio work into the new layout in one pass instead of two.

### 3. Magma 3 waits for #1487 and #1579 (2026-11-30)

Neither needs Magma 3, and Magma 3 needs neither: the wait is not technical. Chosen: Magma 3 lands on `main` after both. Why: Magma 2 came out recently, and the people who just started using it should first see what it gains in 2.x (the colour balance tuned in the studio, the interface of the studio improving with the richer metadata of the components) before a major asks every product to run the codemod. Cost: Magma 3, and #1600 with it (it waits for the rename #1601), land weeks later; the branch of Magma 3 keeps moving and syncing with `main` in the meantime.


