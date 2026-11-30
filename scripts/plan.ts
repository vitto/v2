/*
  The plan of the open work, as Markdown: what changed on GitHub since the last run, the
  relations of the plan against the native "blocked by", the questions where the rules leave a
  tension, and the next action. The plan job of /v2:work (skills/work/plan.md) shows what this
  prints, asks the questions one at a time and writes the answers on the person's yes.

    node scripts/plan.ts [--issue=<plan issue>] [--repo=<owner/name>] [--config=<file>] [--save-facts=<file>]
        reads the plan issue (`plan.issue` of .claude/v2.json, or --issue), the open work on
        GitHub and the branches of this disk with commits no remote holds, and prints the report;
        --save-facts also writes what it read, as JSON
    node scripts/plan.ts --facts=<file> [--config=<file>]
        the same report from facts saved earlier, without GitHub or git: to run offline, to
        compare two runs, for the cases of the evals

  Where each answer comes from:

  - the plan issue and the work: scripts/lib/github.ts (`readPlanFacts`), through `gh`, as the
    person running it sees it; the repository is `--repo`, else the one gh reads from the remotes
    of the current folder;
  - the label of the major lane and the plan issue: `plan` of .claude/v2.json; a release running:
    `merge.blockingWorkflows` (scripts/lib/config.ts);
  - the work only on this disk, when the folder is a checkout of that repository: every local
    branch with commits no remote-tracking branch holds (`git rev-list <branch> --not
    --remotes`, as of the last fetch), the files those commits touch (`git log --name-only`), and
    the remote branch it was made from, the one it is fewest commits away from (`git rev-list
    --count origin/<branch>..<branch>`) among the default branch, its own and the branches of
    the open epics. The local preview of an epic (`<epic>-preview`, GOVERNANCE.md rule 5) is
    left out: it is never pushed by design;
  - the criteria of the report (the work in flight, the lanes, the relations, the questions):
    scripts/lib/plan.ts.

  It only reads. The plan job writes the body of the plan and the "blocked by" on GitHub, on the
  person's yes (GOVERNANCE.md rule 6).
*/
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMain, parseArgs } from './lib/args.ts';
import { configNotice, loadConfig } from './lib/config.ts';
import { readPlanFacts } from './lib/github.ts';
import { analyse, numbersIn, renderPlan, worldOf, type Facts, type LocalWork } from './lib/plan.ts';
import { git, repoOf, type Repo } from './lib/run.ts';
import { onlyHere, worktreesOf } from './lib/worktrees.ts';

/** The branches of this disk with commits no remote holds, but the local previews. */
export const localWork = (cwd: string, defaultBranch: string, epicBranches: string[]): LocalWork[] => {
  const worktrees = worktreesOf(cwd);
  const refs = (git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], true) ?? '')
    .split('\n')
    .filter((branch) => branch && !/^\d+-preview$/.test(branch));
  const out: LocalWork[] = [];
  for (const branch of refs) {
    const commits = onlyHere(cwd, `refs/heads/${branch}`);
    if (!commits) continue;
    const files = [
      ...new Set(
        (git(cwd, ['log', '--name-only', '--format=', `refs/heads/${branch}`, '--not', '--remotes'], true) ?? '')
          .split('\n')
          .filter(Boolean),
      ),
    ];
    const candidates = [...new Set([defaultBranch, branch, ...epicBranches])]
      .map((name) => ({
        name,
        count: git(cwd, ['rev-list', '--count', `refs/remotes/origin/${name}..refs/heads/${branch}`], true),
      }))
      .filter((one): one is { name: string; count: string } => one.count !== null)
      .sort((a, b) => Number(a.count) - Number(b.count));
    out.push({
      branch,
      dir: worktrees.find((w) => w.branch === branch)?.dir ?? null,
      commits,
      files,
      nearest: candidates[0]?.name ?? null,
    });
  }
  return out;
};

/** Whether the current folder is a checkout of the repository. */
const sameRepo = (cwd: string, repo: Repo): boolean => {
  try {
    const here = repoOf(undefined, cwd);
    return here.owner.toLowerCase() === repo.owner.toLowerCase() && here.name.toLowerCase() === repo.name.toLowerCase();
  } catch {
    return false;
  }
};

/** Reads the facts: from a file saved earlier, else from GitHub and this disk. */
export const factsOf = (cwd: string, argv: string[]): { facts: Facts; notice: string[] } => {
  const args = parseArgs(argv);
  const config = loadConfig(cwd, args.value('config'));
  const notice = configNotice(config);
  const file = args.value('facts');
  if (file) return { facts: JSON.parse(readFileSync(path.resolve(cwd, file), 'utf8')) as Facts, notice };
  const repo = repoOf(args.value('repo'), cwd);
  const given = Number(args.value('issue') ?? NaN);
  const planNumber = Number.isInteger(given) && given > 0 ? given : (config.config.plan.issue ?? null);
  const read = readPlanFacts(repo, {
    planNumber,
    blocking: config.config.merge.blockingWorkflows,
    named: numbersIn,
  });
  const epicBranches = read.issues
    .filter((issue) => issue.state === 'OPEN' && issue.parts.length && issue.branches.length === 1)
    .map((issue) => issue.branches[0]);
  const facts: Facts = {
    ...read,
    readAt: new Date().toISOString(),
    planNumber,
    majorLabel: config.config.plan.majorLabel ?? null,
    local: args.value('repo') && !sameRepo(cwd, repo) ? [] : localWork(cwd, read.defaultBranch, epicBranches),
  };
  const save = args.value('save-facts');
  if (save) writeFileSync(path.resolve(cwd, save), `${JSON.stringify(facts, null, 2)}\n`);
  return { facts, notice };
};

if (isMain(import.meta.url)) {
  try {
    const { facts, notice } = factsOf(process.cwd(), process.argv.slice(2));
    const world = worldOf(facts);
    console.info([...notice, renderPlan(world, analyse(world))].join('\n'));
  } catch (error) {
    const err = error as Error & { stderr?: string };
    console.error((err.stderr || err.message).trim());
    process.exitCode = 1;
  }
}
