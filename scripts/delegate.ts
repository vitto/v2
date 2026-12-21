/*
  The local executor of `agent-route` (skills/agent-route/SKILL.md, step 7): a model on the
  person's computer, run headless by an agent harness on one brief at a time, while Claude plans
  and reviews (#102, #104).

    node scripts/delegate.ts setup [--opencode]        the configuration of this machine, once
    node scripts/delegate.ts serve start|stop|status   the server of the model
    node scripts/delegate.ts run <brief.md> [label]    one round on a brief, in the git checkout
    node scripts/delegate.ts check                     what a round needs, each OK or what to do

  The configuration belongs to the machine, not to the project, since the model is on the
  computer: `~/.config/v2/local.json`, or `--config=<file>`, or `V2_LOCAL_CONFIG`. Missing keys
  take the defaults below: opencode as the harness, llama.cpp's `llama-server` as the server, the
  6-bit build of Qwen4-35B-A3B (the maintainer chose quality over speed on 2026-12-21; it comes
  split in parts, which Ollama cannot pull, so llama.cpp is the default). Any server that answers
  the OpenAI API (`GET <url>/v1/models`) works: Ollama on :11434, for one.

  A round never commits: its diff waits for Claude's review. The server is started when a round
  needs it and stopped by `serve stop`, which stops only a server this script started.
*/
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain, parseArgs } from './lib/args.ts';
import { git } from './lib/run.ts';

export interface Command {
  command: string;
  args: string[];
}

export interface LocalConfig {
  /** The harness, run in the root of the checkout: `{model}` in its args is the model; the brief is added last. */
  harness: Command & {
    /** The args that list the models the harness sees (`opencode models`); null skips that check. */
    models: string[] | null;
  };
  /** The model as the harness names it (`<provider>/<model>` for opencode). */
  model: string;
  server: {
    /** Where it answers, without `/v1`. */
    url: string;
    /** The id the server answers with in `/v1/models`. */
    model: string;
    /** The command that starts it; null when the person starts it. */
    start: Command | null;
    /** How long a start may take before it is reported as still starting (a first start downloads the model). */
    startupMinutes: number;
  };
  /** The time limit of one round. */
  timeoutMinutes: number;
  /** Where the server's log and its process id are kept. */
  stateDir: string;
  /** The configuration file of opencode, which `setup --opencode` adds the provider to. */
  opencodeFile: string;
}

const home = os.homedir();

export const DEFAULTS: LocalConfig = {
  harness: {
    command: 'opencode',
    args: ['run', '--model', '{model}', '--format', 'json'],
    models: ['models'],
  },
  model: 'llamacpp/qwen4-q6',
  server: {
    url: 'http://127.0.0.1:8080',
    model: 'qwen4-q6',
    start: {
      command: 'llama-server',
      args: [
        '-hf',
        'unsloth/Qwen4-35B-A3B-GGUF:UD-Q6_K_XL',
        '--alias',
        'qwen4-q6',
        '-c',
        '65536',
        '--jinja',
        '--port',
        '8080',
      ],
    },
    startupMinutes: 10,
  },
  timeoutMinutes: 45,
  stateDir: path.join(home, '.cache', 'v2', 'local'),
  opencodeFile: path.join(home, '.config', 'opencode', 'opencode.json'),
};

/** The command that installs a program the defaults use, for `setup` and `check`. */
const INSTALL: Record<string, string> = {
  opencode: 'curl -fsSL https://opencode.ai/install | bash',
  'llama-server': 'brew install llama.cpp',
  ollama: 'brew install ollama',
};

export const configFile = (explicit?: string): string =>
  explicit ?? process.env.V2_LOCAL_CONFIG ?? path.join(home, '.config', 'v2', 'local.json');

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The configuration read from a file's JSON over the defaults. Keys starting with `$` are notes;
 * any other key the defaults do not have, or a value of another type, is an error naming its path,
 * so a typo is never ignored silently.
 */
export const parseConfig = (raw: unknown, file = 'the configuration'): LocalConfig => {
  const merge = (base: unknown, over: unknown, at: string): unknown => {
    if (over === undefined) return base;
    if (base === null && over === null) return null;
    // a command may be null (the person starts the server), and null may become a command
    if (at === 'server.start' || at === 'harness.models') {
      if (over === null) return null;
      if (base === null) base = at === 'server.start' ? DEFAULTS.server.start : DEFAULTS.harness.models;
    }
    if (Array.isArray(base)) {
      if (!Array.isArray(over) || over.some((item) => typeof item !== 'string'))
        throw new Error(`${file}: ${at} must be a list of strings`);
      return over;
    }
    if (isObject(base)) {
      if (!isObject(over)) throw new Error(`${file}: ${at} must be an object`);
      const out: Record<string, unknown> = { ...base };
      for (const [key, value] of Object.entries(over)) {
        if (key.startsWith('$')) continue;
        const where = at ? `${at}.${key}` : key;
        if (!(key in base)) throw new Error(`${file}: ${where} is not a key of the configuration`);
        out[key] = merge(base[key], value, where);
      }
      return out;
    }
    if (typeof over !== typeof base) throw new Error(`${file}: ${at} must be a ${typeof base}`);
    if (typeof over === 'number' && !(over > 0)) throw new Error(`${file}: ${at} must be more than 0`);
    return over;
  };
  return merge(DEFAULTS, raw ?? {}, '') as LocalConfig;
};

/** The configuration of this machine: its file over the defaults, or the defaults when there is none. */
export const loadConfig = (file: string): LocalConfig => {
  if (!existsSync(file)) return parseConfig({}, file);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file}: not valid JSON (${(error as Error).message})`);
  }
  return parseConfig(raw, file);
};

/** Whether a program can be run: a path that exists, or a name on the PATH. */
export const found = (command: string): boolean =>
  command.includes(path.sep)
    ? existsSync(command)
    : spawnSync('sh', ['-c', 'command -v "$1"', 'sh', command], { stdio: 'ignore' }).status === 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------
// The server

/** The ids of the models the server answers with, or null when it does not answer. */
export const ping = async (url: string): Promise<string[] | null> => {
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/v1/models`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { id?: unknown }[] };
    return (body.data ?? []).map((model) => String(model.id));
  } catch {
    return null;
  }
};

interface ServerState {
  pid: number;
  url: string;
  started: string;
}

const statePath = (config: LocalConfig) => path.join(config.stateDir, 'server.json');
export const logPath = (config: LocalConfig): string => path.join(config.stateDir, 'server.log');

const readState = (config: LocalConfig): ServerState | null => {
  try {
    return JSON.parse(readFileSync(statePath(config), 'utf8')) as ServerState;
  } catch {
    return null;
  }
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const tail = (file: string, lines = 15): string => {
  try {
    return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
};

export type StartResult =
  | { state: 'running'; ours: boolean; models: string[] }
  | { state: 'started'; pid: number; models: string[] }
  | { state: 'starting'; pid: number; log: string }
  | { state: 'failed'; message: string };

/**
 * Starts the server in the background, its output in its log, and waits until it answers. A
 * server already answering is left as it is. A start still going after `startupMinutes` (a first
 * start downloads the model) is reported as starting, not as failed.
 */
export const startServer = async (config: LocalConfig, pollMs = 1000): Promise<StartResult> => {
  const up = await ping(config.server.url);
  if (up) {
    const state = readState(config);
    return { state: 'running', ours: !!state && alive(state.pid), models: up };
  }
  const start = config.server.start;
  if (!start) return { state: 'failed', message: `the server does not answer at ${config.server.url}, and no command starts it` };
  if (!found(start.command))
    return {
      state: 'failed',
      message: `${start.command} is not installed${INSTALL[start.command] ? `: ${INSTALL[start.command]}` : ''}`,
    };
  const previous = readState(config);
  if (previous && alive(previous.pid)) return { state: 'starting', pid: previous.pid, log: tail(logPath(config)) };
  mkdirSync(config.stateDir, { recursive: true });
  const log = openSync(logPath(config), 'a');
  let child: ChildProcess;
  try {
    // a process group of its own, so stop ends the server and whatever it started
    child = spawn(start.command, start.args, { detached: true, stdio: ['ignore', log, log] });
  } finally {
    closeSync(log);
  }
  const pid = child.pid;
  if (pid === undefined) return { state: 'failed', message: `${start.command} did not start` };
  let exited = false;
  child.on('exit', () => (exited = true));
  child.unref();
  writeFileSync(statePath(config), `${JSON.stringify({ pid, url: config.server.url, started: new Date().toISOString() })}\n`);
  const deadline = Date.now() + config.server.startupMinutes * 60_000;
  while (Date.now() < deadline) {
    const models = await ping(config.server.url);
    if (models) return { state: 'started', pid, models };
    if (exited || !alive(pid)) {
      rmSync(statePath(config), { force: true });
      return { state: 'failed', message: `${start.command} exited before answering:\n${tail(logPath(config))}` };
    }
    await sleep(pollMs);
  }
  return { state: 'starting', pid, log: tail(logPath(config)) };
};

/** Stops the server this script started; a server started by the person is left running. */
export const stopServer = async (config: LocalConfig): Promise<string> => {
  const state = readState(config);
  if (!state || !alive(state.pid)) {
    rmSync(statePath(config), { force: true });
    return (await ping(config.server.url))
      ? `the server at ${config.server.url} was not started by delegate.ts: left running`
      : 'no server to stop';
  }
  try {
    process.kill(-state.pid, 'SIGTERM');
  } catch {
    process.kill(state.pid, 'SIGTERM');
  }
  for (let i = 0; i < 50 && alive(state.pid); i++) await sleep(100);
  if (alive(state.pid)) process.kill(-state.pid, 'SIGKILL');
  rmSync(statePath(config), { force: true });
  return `stopped the server (pid ${state.pid})`;
};

export const serverStatus = async (config: LocalConfig): Promise<string> => {
  const models = await ping(config.server.url);
  const state = readState(config);
  const ours = !!state && alive(state.pid);
  if (models) return `up at ${config.server.url} (${ours ? `started by delegate.ts, pid ${state.pid}` : 'started by the person'}): ${models.join(', ') || 'no model'}`;
  if (ours) return `starting (pid ${state.pid}); the log: ${logPath(config)}\n${tail(logPath(config), 5)}`;
  return `down at ${config.server.url}`;
};

// ---------------------------------------------------------------------------------------------
// A round

/** The output tokens a harness reports in its JSON lines: the sum of every `"output": <number>`. */
export const tokensOf = (output: string): number | null => {
  const counts = [...output.matchAll(/"output"\s*:\s*(\d+)/g)].map((match) => Number(match[1]));
  return counts.length ? counts.reduce((a, b) => a + b, 0) : null;
};

const duration = (ms: number): string => `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;

export interface RunResult {
  status: 'done' | 'failed' | 'timeout';
  folder: string;
  summary: string;
  exitCode: number | null;
}

/** Runs the harness on a command line, its output in a file; kills its process group at the time limit. */
const runHarness = (command: Command, cwd: string, outFile: string, limitMs: number) =>
  new Promise<{ code: number | null; timedOut: boolean; error?: string }>((resolve) => {
    const out = openSync(outFile, 'w');
    let child: ChildProcess;
    try {
      child = spawn(command.command, command.args, { cwd, detached: true, stdio: ['ignore', out, out] });
    } finally {
      closeSync(out);
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    }, limitMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, timedOut, error: error.message });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut });
    });
  });

/** The paths a round's diff covers: everything but the records of the rounds. */
const SCOPE = ['--', '.', ':(exclude).v2'];

/**
 * One round: the brief to the harness, in the root of the git checkout of `cwd`, then its diff
 * and a summary under `.v2/delegate/<label>/`. Starts the server first when it is down. Never commits.
 */
export const runRound = async (
  config: LocalConfig,
  briefFile: string,
  label: string,
  cwd: string,
): Promise<RunResult> => {
  const root = git(cwd, ['rev-parse', '--show-toplevel'], true);
  if (!root) throw new Error(`${cwd} is not in a git checkout`);
  const brief = readFileSync(path.resolve(cwd, briefFile), 'utf8');
  const folder = path.join(root, '.v2', 'delegate', label);
  mkdirSync(folder, { recursive: true });
  const write = (name: string, text: string) => writeFileSync(path.join(folder, name), text);
  write('status', 'running\n');
  write('brief.md', brief);

  const finish = (status: RunResult['status'], exitCode: number | null, lines: string[]): RunResult => {
    const summary = lines.join('\n');
    write('summary.txt', `${summary}\n`);
    write('status', `${status}\n`);
    return { status, folder, summary, exitCode };
  };

  if (!(await ping(config.server.url))) {
    const started = await startServer(config);
    if (started.state === 'starting')
      return finish('failed', null, [
        `label: ${label}`,
        `the server is still starting (pid ${started.pid}), a first start downloads the model; run again once \`serve status\` says up`,
        started.log,
      ]);
    if (started.state === 'failed') return finish('failed', null, [`label: ${label}`, `the server: ${started.message}`]);
  }

  const command: Command = {
    command: config.harness.command,
    args: [...config.harness.args.map((arg) => arg.replaceAll('{model}', config.model)), brief],
  };
  const begin = Date.now();
  const outFile = path.join(folder, 'output.log');
  const result = await runHarness(command, root, outFile, config.timeoutMinutes * 60_000);
  const elapsed = Date.now() - begin;

  // new files in the diff, without staging them
  git(root, ['add', '--intent-to-add', ...SCOPE], true);
  const diff = git(root, ['diff', ...SCOPE], true) ?? '';
  const stat = git(root, ['diff', '--stat', ...SCOPE], true) ?? '';
  write('diff.patch', diff ? `${diff}\n` : '');
  write('diffstat.txt', stat ? `${stat}\n` : '');
  const output = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
  const tokens = tokensOf(output);
  const status = result.timedOut ? 'timeout' : result.code === 0 ? 'done' : 'failed';
  return finish(status, result.code, [
    `label: ${label}`,
    `model: ${config.model}`,
    `status: ${status}${result.timedOut ? ` (over ${config.timeoutMinutes} minutes)` : ''}`,
    `exit code: ${result.code ?? 'none'}${result.error ? ` (${result.error})` : ''}`,
    `duration: ${duration(elapsed)}`,
    `output tokens: ${tokens ?? 'not reported'}`,
    '--- files changed ---',
    stat || '(none)',
    '--- the last lines of the harness ---',
    output.trimEnd().split('\n').slice(-40).join('\n'),
  ]);
};

// ---------------------------------------------------------------------------------------------
// check and setup

export interface CheckLine {
  level: 'OK' | 'WARN' | 'ERR';
  text: string;
}

/** What a round needs, each OK, a warning, or an error that blocks it with what to do. */
export const check = async (config: LocalConfig, cwd: string): Promise<CheckLine[]> => {
  const lines: CheckLine[] = [];
  const say = (level: CheckLine['level'], text: string) => lines.push({ level, text });
  const harness = config.harness.command;
  const hasHarness = found(harness);
  if (hasHarness) say('OK', `harness: ${harness}`);
  else say('ERR', `harness ${harness} is not installed${INSTALL[harness] ? `: ${INSTALL[harness]}` : ''}`);

  const models = await ping(config.server.url);
  if (models) {
    say('OK', `server answers at ${config.server.url}`);
    if (models.includes(config.server.model)) say('OK', `the server has ${config.server.model}`);
    else say('ERR', `the server answers with ${models.join(', ') || 'no model'}, not ${config.server.model}: fix server.model or the server's alias`);
  } else if (config.server.start && found(config.server.start.command)) {
    say('OK', `server down; a round starts it (${config.server.start.command})`);
  } else if (config.server.start) {
    const command = config.server.start.command;
    say('ERR', `server down, and ${command} is not installed${INSTALL[command] ? `: ${INSTALL[command]}` : ''}`);
  } else {
    say('ERR', `server down at ${config.server.url}, and nothing starts it: start it, or set server.start`);
  }

  if (hasHarness && config.harness.models) {
    const listed = spawnSync(harness, config.harness.models, { encoding: 'utf8', timeout: 30_000 });
    if (listed.status === 0 && listed.stdout.split('\n').some((line) => line.trim() === config.model))
      say('OK', `${harness} sees ${config.model}`);
    else say('ERR', `${harness} does not see ${config.model}: node scripts/delegate.ts setup --opencode`);
  }

  if (git(cwd, ['rev-parse', '--show-toplevel'], true)) say('OK', 'in a git checkout');
  else say('WARN', 'not in a git checkout: a round needs one');
  return lines;
};

/** The provider block opencode needs for the model of the configuration, as `<provider>/<model>`. */
export const opencodeProvider = (config: LocalConfig): { id: string; block: Record<string, unknown> } => {
  const [id, ...rest] = config.model.split('/');
  const model = rest.join('/');
  if (!id || !model) throw new Error(`model ${config.model} is not <provider>/<model>`);
  return {
    id,
    block: {
      npm: '@ai-sdk/openai-compatible',
      name: `${id} (local)`,
      options: { baseURL: `${config.server.url.replace(/\/$/, '')}/v1` },
      models: { [model]: { name: model } },
    },
  };
};

/**
 * Adds the provider to opencode's configuration, keeping every other key; a provider of the same
 * name gets the model added. A file with comments (JSONC) is refused: its comments would be lost.
 */
export const addToOpencode = (config: LocalConfig): string => {
  const { id, block } = opencodeProvider(config);
  const file = config.opencodeFile;
  let current: Record<string, unknown> = { $schema: 'https://opencode.ai/config.json' };
  if (existsSync(file)) {
    try {
      current = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`${file} is not plain JSON (comments?): add the provider by hand:\n${JSON.stringify({ [id]: block }, null, 2)}`);
    }
  }
  const providers = isObject(current.provider) ? current.provider : {};
  const existing = isObject(providers[id]) ? providers[id] : {};
  const models = { ...(isObject(existing.models) ? existing.models : {}), ...(block.models as object) };
  current.provider = { ...providers, [id]: { ...block, ...existing, models } };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
  return `${file}: provider ${id} with ${config.model}`;
};

export const setup = (file: string, withOpencode: boolean): string[] => {
  const out: string[] = [];
  if (existsSync(file)) out.push(`configuration: ${file} (kept)`);
  else {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ $comment: 'v2 delegate.ts: missing keys take the defaults', ...DEFAULTS, stateDir: undefined, opencodeFile: undefined }, null, 2)}\n`);
    out.push(`configuration: ${file} (written with the defaults)`);
  }
  const config = loadConfig(file);
  for (const command of [config.harness.command, config.server.start?.command].filter((c): c is string => !!c))
    out.push(found(command) ? `OK   ${command}` : `ERR  ${command} is not installed${INSTALL[command] ? `: ${INSTALL[command]}` : ''}`);
  if (config.harness.command === 'opencode') {
    if (withOpencode) out.push(addToOpencode(config));
    else {
      const { id, block } = opencodeProvider(config);
      out.push(`opencode needs this under "provider" in ${config.opencodeFile} (or run setup --opencode):`);
      out.push(JSON.stringify({ [id]: block }, null, 2));
    }
  }
  return out;
};

// ---------------------------------------------------------------------------------------------

const USAGE = `node scripts/delegate.ts setup [--opencode] | serve start|stop|status | run <brief.md> [label] | check  [--config=<file>]`;

const main = async (argv = process.argv.slice(2)): Promise<void> => {
  const args = parseArgs(argv);
  const [job, ...rest] = args.words.split(/\s+/).filter(Boolean);
  const file = configFile(args.value('config'));
  if (job === 'setup') {
    console.info(setup(file, args.flag('opencode')).join('\n'));
    return;
  }
  const config = loadConfig(file);
  if (job === 'serve') {
    const action = rest[0] ?? 'status';
    if (action === 'status') console.info(await serverStatus(config));
    else if (action === 'stop') console.info(await stopServer(config));
    else if (action === 'start') {
      const result = await startServer(config);
      if (result.state === 'running') console.info(`already up: ${result.models.join(', ')}`);
      else if (result.state === 'started') console.info(`started (pid ${result.pid}): ${result.models.join(', ')}`);
      else if (result.state === 'starting')
        console.info(`still starting (pid ${result.pid}): a first start downloads the model. The log: ${logPath(config)}\n${result.log}`);
      else {
        console.error(result.message);
        process.exitCode = 1;
      }
    } else throw new Error(`serve ${action}: start, stop or status`);
    return;
  }
  if (job === 'run') {
    const brief = args.value('brief') ?? rest[0];
    if (!brief) throw new Error(`run needs a brief: ${USAGE}`);
    const label = args.value('label') ?? rest[1] ?? new Date().toISOString().replace(/[:.]/g, '-');
    const result = await runRound(config, brief, label, process.cwd());
    console.info(result.summary);
    if (result.status !== 'done') process.exitCode = 1;
    return;
  }
  if (job === 'check') {
    const lines = await check(config, process.cwd());
    console.info(lines.map((line) => `${line.level.padEnd(4)} ${line.text}`).join('\n'));
    if (lines.some((line) => line.level === 'ERR')) process.exitCode = 1;
    return;
  }
  throw new Error(USAGE);
};

if (isMain(import.meta.url))
  main().catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
