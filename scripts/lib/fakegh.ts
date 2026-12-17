/*
  A `gh` of the specs: first on the PATH of a script run by a spec, it answers from a small model
  of one repository on GitHub (a JSON file), as GitHub's REST API answers, and writes down every
  call. With `cloud: true` it answers as a Claude Code cloud session does: the GraphQL API and the
  commands of gh built on it (`gh pr merge`, `gh pr view`, `gh repo view`, `gh run list`,
  `gh issue view`) are refused with HTTP 403 and the message of that session; the REST API answers.
  Without it the GraphQL API answers the two questions the scripts still ask it (the branches
  linked to an issue, the merge queue of a classic protection), and a merge queue takes
  `gh pr merge`. Any other call fails, so a script that reaches for something else is caught.
*/
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The message a Claude Code cloud session answers to `gh api graphql` (seen 2026-12-17, #96). */
export const GRAPHQL_REFUSED =
  'GitHub GraphQL is not available from Claude Code sessions; use the REST API (gh api repos/{owner}/{repo}/...)';

export interface FakeIssue {
  title?: string;
  state?: 'open' | 'closed';
  labels?: string[];
  /** Its sub-issues: it is an epic. */
  sub?: number[];
  blockedBy?: number[];
  parent?: number;
  /** The pull requests that mention it (cross references in its timeline). */
  mentions?: number[];
}

export interface FakePull {
  title?: string;
  state?: 'open' | 'closed';
  merged_at?: string | null;
  draft?: boolean;
  head: string;
  base: string;
  sha?: string;
  body?: string;
  created_at?: string;
  mergeable?: boolean | null;
  mergeable_state?: string;
  checks?: { status: string; conclusion: string | null }[];
  statuses?: { state: string }[];
  reviews?: { user: { login: string }; state: string }[];
  files?: string[];
  events?: { event: string }[];
  /** From a fork. */
  fork?: boolean;
  /** The head moves to this commit before a merge reaches GitHub: the merge on the commit seen is refused. */
  headMovesTo?: string;
  /**
   * What the host's auto-merge (`PUT .../ccr/auto_merge`, the controlled exception of rule 1) does:
   * `queue` (the default) adds it to the merge queue at once, with the event and the branch the
   * queue builds, as magma-design-system/magma#1705 showed on 2026-12-17; `moves` pushes another
   * head instead; `none` does nothing in time; `refused` answers HTTP 422.
   */
  autoMerge?: 'queue' | 'moves' | 'none' | 'refused';
}

export interface World {
  /** owner/name */
  repo: string;
  default_branch: string;
  allow_merge_commit?: boolean;
  issues: Record<string, FakeIssue>;
  pulls: Record<string, FakePull>;
  branches: string[];
  /** The rules of a branch (its rulesets), by branch. */
  rules?: Record<string, { type: string; parameters?: Record<string, unknown> }[]>;
  /** The branches with a classic protection, and whether it asks for a merge queue (GraphQL only). */
  protection?: Record<string, { queue: boolean }>;
  /** The branches linked to an issue (its Development section), which only the GraphQL API reads. */
  linked?: Record<string, string[]>;
  /** `base...head` → how far apart. */
  compare?: Record<string, { ahead_by: number; behind_by: number }>;
  workflows?: { id: number; name: string; path: string }[];
  /** The runs of a workflow, by its file. */
  runs?: Record<string, { status: string; event: string; html_url: string }[]>;
  /** Answer as a Claude Code cloud session: GraphQL and gh's porcelain refused. */
  cloud?: boolean;
}

const SCRIPT = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const STATE = process.env.FAKE_GH_STATE;
const w = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\n');
const [owner, name] = w.repo.split('/');
const html = 'https://github.com/' + w.repo;
const out = (data) => { process.stdout.write(JSON.stringify(data)); process.exit(0); };
const fail = (status, message) => {
  process.stdout.write(JSON.stringify({ message }));
  process.stderr.write('gh: ' + message + ' (HTTP ' + status + ')\n');
  process.exit(1);
};
const refuse = () => fail(403, ${JSON.stringify(GRAPHQL_REFUSED)});
const notFound = () => fail(404, 'Not Found');
const issueOf = (n) => {
  const i = w.issues[n];
  if (i) return {
    number: Number(n), title: i.title || 'issue ' + n, html_url: html + '/issues/' + n, state: i.state || 'open',
    labels: (i.labels || []).map((l) => ({ name: l })),
    parent_issue_url: i.parent ? 'https://api.github.com/repos/' + w.repo + '/issues/' + i.parent : null,
    sub_issues_summary: { total: (i.sub || []).length },
    issue_dependencies_summary: { total_blocked_by: (i.blockedBy || []).length },
    repository_url: 'https://api.github.com/repos/' + w.repo,
  };
  const p = w.pulls[n];
  if (p) return { number: Number(n), title: p.title || 'pull request ' + n, html_url: html + '/pull/' + n,
    state: p.state || 'open', labels: [], pull_request: { merged_at: p.merged_at || null } };
  return null;
};
const pullOf = (n, full) => {
  const p = w.pulls[n];
  if (!p) return null;
  const sha = p.sha || String(n).padStart(40, '0');
  const o = {
    number: Number(n), title: p.title || 'pull request ' + n, html_url: html + '/pull/' + n,
    state: p.state || 'open', draft: !!p.draft, created_at: p.created_at || '2026-11-01T00:00:' + String(n % 60).padStart(2, '0') + 'Z',
    merged_at: p.merged_at || null, body: p.body || '',
    head: { ref: p.head, sha, repo: { full_name: p.fork ? 'fork/' + name : w.repo } },
    base: { ref: p.base, repo: { full_name: w.repo } },
  };
  if (full) { o.mergeable = p.mergeable === undefined ? true : p.mergeable; o.mergeable_state = p.mergeable_state || 'clean'; }
  return o;
};
const page = (list, q) => out(Number(q.get('page') || 1) > 1 ? [] : list);
const sha = (p, n) => p.sha || String(n).padStart(40, '0');

if (args[0] === 'api' && args[1] === 'graphql') {
  if (w.cloud) refuse();
  const query = (args.find((a) => a.startsWith('query=')) || '').slice(6);
  const vars = {};
  for (let i = 2; i < args.length; i++) if (args[i] === '-f' || args[i] === '-F') { const [k, ...v] = args[++i].split('='); vars[k] = v.join('='); }
  if (query.includes('viewer')) out({ data: { viewer: { login: 'someone' } } });
  if (query.includes('linkedBranches')) {
    const repository = {};
    for (const m of query.matchAll(/i(\d+): issue\(number: (\d+)\)/g))
      repository['i' + m[1]] = w.issues[m[2]] ? { linkedBranches: { nodes: ((w.linked || {})[m[2]] || []).map((b) => ({ ref: { name: b } })) } } : null;
    out({ data: { repository } });
  }
  if (query.includes('mergeQueue')) {
    const p = (w.protection || {})[vars.base];
    out({ data: { repository: { mergeQueue: p && p.queue ? { url: 'q' } : null } } });
  }
  fail(400, 'fake gh: a GraphQL query it does not know');
}
if (args[0] === 'pr' && args[1] === 'merge') {
  if (w.cloud) refuse();
  const n = args[2];
  const p = w.pulls[n];
  const i = args.indexOf('--match-head-commit');
  if (!p || i < 0 || args[i + 1] !== (p.headMovesTo || sha(p, n))) fail(409, 'Head branch was modified');
  p.events = [...(p.events || []), { event: 'added_to_merge_queue' }];
  fs.writeFileSync(STATE, JSON.stringify(w));
  process.exit(0);
}
if (args[0] !== 'api') {
  if (w.cloud && ['pr', 'repo', 'run', 'issue'].includes(args[0])) refuse();
  fail(400, 'fake gh: unexpected ' + args.join(' '));
}
const verb = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET';
const put = verb === 'PUT';
const target = args.filter((a, i) => i > 0 && !a.startsWith('-') && !['-X', '-f', '-F', '--jq'].includes(args[i - 1]))[0];
const [p0, query = ''] = target.split('?');
const q = new URLSearchParams(query);
const prefix = 'repos/' + w.repo;
if (p0 !== prefix && !p0.startsWith(prefix + '/')) notFound();
const rest = p0.slice(prefix.length + 1).split('/').map(decodeURIComponent);
const at = (i) => rest[i];
const route = rest.join('/');

const auto = /^pulls\/(\d+)\/ccr\/auto_merge$/.exec(route);
if (auto && verb === 'DELETE') {
  const p = w.pulls[auto[1]];
  if (!p) notFound();
  p.auto_merge = null;
  fs.writeFileSync(STATE, JSON.stringify(w));
  process.exit(0);
}
if (auto && put) {
  const n = auto[1];
  const p = w.pulls[n];
  if (!p || p.state === 'closed') fail(422, 'Pull request is not in a mergeable state');
  const mode = p.autoMerge || 'queue';
  if (mode === 'refused') fail(422, 'Auto-merge is not allowed for this pull request');
  const fields = {};
  for (let i = 0; i < args.length; i++) if (args[i] === '-f') { const [k, ...v] = args[++i].split('='); fields[k] = v.join('='); }
  p.auto_merge = { enabled: true, merge_method: fields.merge_method };
  if (mode === 'queue') {
    p.events = [...(p.events || []), { event: 'added_to_merge_queue', created_at: new Date().toISOString() }];
    p.auto_merge = null;
    const baseSha = 'e'.repeat(40);
    w.queueRefs = [...(w.queueRefs || []), { ref: 'refs/heads/gh-readonly-queue/' + p.base + '/pr-' + n + '-' + baseSha, sha: 'f'.repeat(40), parents: [baseSha, sha(p, n)] }];
  }
  if (mode === 'moves') p.sha = 'd'.repeat(40);
  fs.writeFileSync(STATE, JSON.stringify(w));
  out({ enabled: true, merge_method: fields.merge_method });
}
if (verb !== 'GET' && !put) fail(400, 'fake gh: unexpected ' + verb + ' ' + route);
if (put) {
  const m = /^pulls\/(\d+)\/merge$/.exec(route);
  if (!m) fail(400, 'fake gh: unexpected PUT ' + route);
  const p = w.pulls[m[1]];
  const fields = {};
  for (let i = 0; i < args.length; i++) if (args[i] === '-f') { const [k, ...v] = args[++i].split('='); fields[k] = v.join('='); }
  if (!p || p.state === 'closed') fail(405, 'Pull Request is not mergeable');
  if (fields.merge_method !== 'merge') fail(422, 'fake gh: only merge commits');
  if (fields.sha !== (p.headMovesTo || sha(p, m[1]))) fail(409, 'Head branch was modified. Review and try the merge again.');
  p.state = 'closed'; p.merged_at = '2026-12-17T00:00:00Z';
  fs.writeFileSync(STATE, JSON.stringify(w));
  out({ sha: 'b'.repeat(40), merged: true, message: 'Pull Request successfully merged' });
}
if (route === '') {
  const repo = { default_branch: w.default_branch, full_name: w.repo };
  if (w.allow_merge_commit !== undefined) repo.allow_merge_commit = w.allow_merge_commit;
  if (args.includes('--jq')) { process.stdout.write(w.default_branch + '\n'); process.exit(0); }
  out(repo);
}
if (route === 'issues') {
  const all = [...Object.keys(w.issues), ...Object.keys(w.pulls)].map(Number).sort((a, b) => b - a)
    .map((n) => issueOf(n)).filter((i) => q.get('state') !== 'open' || i.state === 'open');
  page(all, q);
}
if (at(0) === 'issues' && rest.length >= 2) {
  const n = at(1);
  const i = w.issues[n];
  if (rest.length === 2) { const o = issueOf(n); o ? out(o) : notFound(); }
  if (at(2) === 'sub_issues') i ? page((i.sub || []).map(issueOf), q) : notFound();
  if (at(2) === 'parent') i && i.parent ? out(issueOf(i.parent)) : notFound();
  if (at(2) === 'dependencies' && at(3) === 'blocked_by') i ? page((i.blockedBy || []).map(issueOf), q) : notFound();
  if (at(2) === 'timeline') {
    if (!i && !w.pulls[n]) notFound();
    page(((i && i.mentions) || []).map((pr) => ({ event: 'cross-referenced',
      source: { type: 'issue', issue: { ...issueOf(pr), repository: { full_name: w.repo } } } })), q);
  }
  if (at(2) === 'events') w.pulls[n] ? page(w.pulls[n].events || [], q) : i ? page([], q) : notFound();
}
if (route === 'pulls') {
  const list = Object.keys(w.pulls).map(Number).sort((a, b) => a - b).map((n) => pullOf(n, false)).filter((p) =>
    (q.get('state') === 'all' || p.state === (q.get('state') || 'open')) &&
    (!q.get('base') || p.base.ref === q.get('base')) &&
    (!q.get('head') || owner + ':' + p.head.ref === q.get('head')));
  page(list, q);
}
if (at(0) === 'pulls' && rest.length >= 2) {
  const n = at(1);
  const p = w.pulls[n];
  if (!p) notFound();
  if (rest.length === 2) out(pullOf(n, true));
  if (at(2) === 'files') page((p.files || []).map((f) => ({ filename: f })), q);
  if (at(2) === 'reviews') page(p.reviews || [], q);
}
if (at(0) === 'commits') {
  const entry = Object.entries(w.pulls).find(([n, p]) => sha(p, n) === at(1));
  const p = entry ? entry[1] : {};
  if (at(2) === 'check-runs') out({ total_count: (p.checks || []).length, check_runs: Number(q.get('page') || 1) > 1 ? [] : p.checks || [] });
  if (at(2) === 'status') out({ state: 'pending', total_count: (p.statuses || []).length, statuses: p.statuses || [] });
}
if (at(0) === 'rules' && at(1) === 'branches') page((w.rules || {})[rest.slice(2).join('/')] || [], q);
if (route === 'branches') page(w.branches.map((b) => ({ name: b })), q);
if (at(0) === 'branches') {
  const b = rest.slice(1).join('/');
  w.branches.includes(b) ? out({ name: b, protected: true, protection: { enabled: !!(w.protection || {})[b] } }) : notFound();
}
if (at(0) === 'git' && at(1) === 'matching-refs') {
  const prefix = 'refs/' + rest.slice(2).join('/');
  out((w.queueRefs || []).filter((r) => r.ref.startsWith(prefix)).map((r) => ({ ref: r.ref, object: { sha: r.sha, type: 'commit' } })));
}
if (at(0) === 'git' && at(1) === 'commits') {
  const c = (w.queueRefs || []).find((r) => r.sha === at(2));
  c ? out({ sha: c.sha, parents: c.parents.map((x) => ({ sha: x })) }) : notFound();
}
if (at(0) === 'git' && at(1) === 'ref' && at(2) === 'heads') {
  const b = rest.slice(3).join('/');
  w.branches.includes(b) ? out({ ref: 'refs/heads/' + b }) : notFound();
}
if (at(0) === 'compare') { const c = (w.compare || {})[rest.slice(1).join('/')]; c ? out(c) : notFound(); }
if (route === 'actions/workflows') out({ total_count: (w.workflows || []).length, workflows: Number(q.get('page') || 1) > 1 ? [] : w.workflows || [] });
if (at(0) === 'actions' && at(1) === 'workflows' && at(3) === 'runs') {
  const id = at(2);
  const file = /^\d+$/.test(id) ? ((w.workflows || []).find((f) => String(f.id) === id) || {}).path?.split('/').pop() : id;
  const runs = ((w.runs || {})[file] || []).filter((r) => !q.get('event') || r.event === q.get('event'));
  out({ total_count: runs.length, workflow_runs: runs });
}
fail(400, 'fake gh: unexpected GET ' + route);
`;

/** A fake gh in its own folder, a state file per world, and a way to run a script with it first on the PATH. */
export const fakeGh = (temp: string) => {
  const bin = path.join(temp, 'fake-gh-bin');
  if (!existsSync(bin)) {
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, 'gh'), SCRIPT);
    chmodSync(path.join(bin, 'gh'), 0o755);
  }
  let count = 0;
  /** A world on disk: run a script against it, read the calls it made and the world after them. */
  return (world: World) => {
    const id = ++count;
    const state = path.join(temp, `fake-gh-${id}.json`);
    const calls = path.join(temp, `fake-gh-${id}.calls`);
    writeFileSync(state, JSON.stringify(world));
    writeFileSync(calls, '');
    return {
      run: (script: string, args: string[], cwd = temp, env: NodeJS.ProcessEnv = {}) => {
        const result = spawnSync('node', [script, ...args], {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, FAKE_GH_STATE: state, FAKE_GH_CALLS: calls },
        });
        return { status: result.status, out: result.stdout, err: result.stderr };
      },
      calls: (): string[][] =>
        readFileSync(calls, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as string[]),
      world: (): World => JSON.parse(readFileSync(state, 'utf8')) as World,
    };
  };
};
