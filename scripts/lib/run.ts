/*
  How the scripts of v2 talk to the outside: git on the local disk, GitHub through `gh` (as the
  person running it is signed in), and the command line of the script itself. Nothing else is
  read: no npm package, no token of its own.

  GitHub is read through its REST API (`gh api repos/...`), which answers everywhere: on a
  computer and in a Claude Code cloud session, which refuses the GraphQL API and the commands of
  gh built on it (`gh pr view`, `gh repo view`, `gh pr merge`, `gh run list`) with HTTP 403
  (#96). The GraphQL API is asked only for what REST lacks (scripts/lib/github.ts says what), and
  `refused` tells that refusal from any other failure.
*/
import { execFile, execFileSync } from 'node:child_process';

const MAX_BUFFER = 64 * 1024 * 1024;

/** Runs a program and returns its output, trimmed at the end; throws on a non-zero exit. */
export const run = (
  program: string,
  args: string[],
  options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv } = {},
): string =>
  execFileSync(program, args, {
    cwd: options.cwd,
    env: options.env,
    input: options.input,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  }).trimEnd();

/** Runs git in a folder; with `allowFail`, a failure returns null instead of throwing. */
export function git(cwd: string, args: string[]): string;
export function git(cwd: string, args: string[], allowFail: true): string | null;
export function git(cwd: string, args: string[], allowFail = false): string | null {
  try {
    return run('git', ['-C', cwd, ...args]);
  } catch (error) {
    if (allowFail) return null;
    throw error;
  }
}

/** The repository on GitHub: owner and name. */
export interface Repo {
  owner: string;
  name: string;
}

/** Runs gh in a folder (gh reads the repository from the remotes of that folder). */
export const gh = (args: string[], cwd?: string): string => run('gh', args, { cwd });

/** How many `gh` run at once: the reads of one report go in parallel, a few at a time. */
const PARALLEL = 8;
let running = 0;
const waiting: (() => void)[] = [];
const slot = (): Promise<void> =>
  running < PARALLEL ? (running++, Promise.resolve()) : new Promise((resolve) => waiting.push(resolve));
// a slot freed goes straight to the next in line, so no more than PARALLEL ever run
const free = (): void => {
  const next = waiting.shift();
  if (next) next();
  else running--;
};

/**
 * Runs gh without waiting for it, at most PARALLEL at once; resolves to its output trimmed at the
 * end, rejects on a non-zero exit with its `stdout` and `stderr` on the error, as `run` does.
 */
export const ghAsync = async (args: string[], cwd?: string): Promise<string> => {
  await slot();
  try {
    return await new Promise<string>((resolve, reject) => {
      execFile('gh', args, { cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
        if (error) reject(Object.assign(error, { stdout, stderr }));
        else resolve(stdout.trimEnd());
      });
    });
  } finally {
    free();
  }
};

/** What a failed `gh` said: its stderr, its stdout (gh api prints GitHub's answer there), its message. */
export const failureText = (error: unknown): string => {
  const err = error as { stderr?: string; stdout?: string; message?: string };
  return [err.stderr, err.stdout, err.message].filter(Boolean).join('\n');
};

/** Whether `gh api` failed because GitHub has no such thing (HTTP 404). */
export const notFound = (error: unknown): boolean => /\bHTTP 404\b/.test(failureText(error));

/**
 * Whether GitHub refused the call (HTTP 403), as a Claude Code cloud session refuses the GraphQL
 * API and every command of gh built on it: "GitHub GraphQL is not available from Claude Code
 * sessions; use the REST API". A 403 that is a rate limit is not a refusal: it passes later.
 */
export const refused = (error: unknown): boolean => {
  const text = failureText(error);
  return (/\bHTTP 403\b/.test(text) || /GraphQL is not available/i.test(text)) && !/rate limit/i.test(text);
};

/**
 * A GraphQL query through `gh api graphql`; numbers go as typed variables (-F), the rest as
 * strings (-f). Fields may fail one by one: the data GitHub returns comes back with a failed field
 * null, instead of throwing (`gh api graphql` exits non-zero when any field fails and still prints
 * the data: seen 2026-11-24 with `compare` on a missing branch, NOT_FOUND on that field only).
 * Throws when no data came back at all, a refusal included (`refused`).
 */
export const graphql = async <T>(
  query: string,
  variables: Record<string, string | number>,
  cwd?: string,
): Promise<T> => {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [key, value] of Object.entries(variables))
    args.push(typeof value === 'number' ? '-F' : '-f', `${key}=${value}`);
  try {
    return (JSON.parse(await ghAsync(args, cwd)) as { data: T }).data;
  } catch (error) {
    const out = (error as { stdout?: string }).stdout;
    let data: T | undefined;
    try {
      data = out ? (JSON.parse(out) as { data?: T }).data : undefined;
    } catch {
      data = undefined;
    }
    if (data) return data;
    throw error;
  }
};

/** The owner and the name of a repository in the URL of a git remote (https, ssh, scp-like, a proxy's path); null when it names none. */
export const repoOfUrl = (url: string): Repo | null => {
  // a folder on the disk (a path, `file://`) is a remote with no repository on GitHub
  if (/^file:/i.test(url) || (!/^[\w+.-]+:\/\//.test(url) && !/^[^/:]+@[^/:]+:/.test(url))) return null;
  const parts = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split(/[/:]/)
    .filter(Boolean);
  if (parts.length < 3) return null;
  const [owner, name] = parts.slice(-2);
  return /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) ? { owner, name } : null;
};

/**
 * The repository of a folder, from its git remotes as gh picks one (gh's `repo view` asks the
 * GraphQL API, refused in a cloud session): the remote `gh repo set-default` marked
 * (`remote.<name>.gh-resolved`: `base`, or the `owner/name` it chose), else the first of
 * `upstream`, `github`, `origin`, then the others by name.
 */
export const repoOfRemotes = (cwd?: string): Repo | null => {
  const lines = (git(cwd ?? process.cwd(), ['config', '--get-regexp', '^remote\\..*\\.(url|gh-resolved)$'], true) ?? '')
    .split('\n')
    .filter(Boolean);
  const remotes = new Map<string, { url?: string; resolved?: string }>();
  for (const line of lines) {
    const match = /^remote\.(.+)\.(url|gh-resolved) (.*)$/.exec(line);
    if (!match) continue;
    const [, name, key, value] = match;
    const remote = remotes.get(name) ?? {};
    if (key === 'url') remote.url = value;
    else remote.resolved = value;
    remotes.set(name, remote);
  }
  const resolved = [...remotes.values()].find((remote) => remote.resolved);
  if (resolved?.resolved && resolved.resolved !== 'base') {
    const [owner, name] = resolved.resolved.split('/');
    if (owner && name) return { owner, name };
  }
  if (resolved?.url) return repoOfUrl(resolved.url);
  const rank = (name: string) => {
    const i = ['upstream', 'github', 'origin'].indexOf(name);
    return i < 0 ? 3 : i;
  };
  const names = [...remotes.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  for (const name of names) {
    const url = remotes.get(name)?.url;
    const repo = url ? repoOfUrl(url) : null;
    if (repo) return repo;
  }
  return null;
};

/** The repository: `--repo=owner/name` when given, otherwise the one the remotes of the folder name. */
export const repoOf = (option: string | undefined, cwd?: string): Repo => {
  if (option) {
    const [owner, name, ...rest] = option.split('/');
    if (!owner || !name || rest.length) throw new Error(`--repo takes owner/name, not ${option}`);
    return { owner, name };
  }
  const repo = repoOfRemotes(cwd);
  if (!repo)
    throw new Error(
      `no git remote of ${cwd ?? process.cwd()} names a GitHub repository: run it in a checkout, or pass --repo=<owner/name>`,
    );
  return repo;
};

/** The root of the git checkout a folder belongs to, or null outside git. */
export const rootOf = (cwd: string): string | null =>
  git(cwd, ['rev-parse', '--show-toplevel'], true);
