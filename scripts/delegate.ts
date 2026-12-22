/*
  The local executor of `agent-route` (skills/agent-route/SKILL.md, step 7): a model on the
  person's computer, run headless by an agent harness on one brief at a time, while Claude plans
  and reviews (#102, #104).

    node scripts/delegate.ts setup [--opencode]        the configuration of this machine, once
    node scripts/delegate.ts serve start|stop|status   the server of the model
    node scripts/delegate.ts run <brief.md> [label]    one round on a brief, in the git checkout
    node scripts/delegate.ts check                     where this machine stands, and the next command
    node scripts/delegate.ts enable|disable            the local model in this project, or not

  The local model is off in every project until the person enables it there: a round outside the
  `projects` of the configuration is refused, whoever asks for it, so the work of a project that
  must stay on Claude cannot reach it by a wrong route.

  `check` is what a session reads to know the machine, with no conversation behind it: node, the
  computer, the harness, the server, the configuration, the model on the disk (complete, still
  downloading, or missing, and a copy of it elsewhere), and last `next:`, the one command that
  moves the machine forward, in the order a first setup takes.

  The configuration belongs to the machine, not to the project, since the model is on the
  computer: `~/.config/v2/local.json`, or `--config=<file>`, or `V2_LOCAL_CONFIG`. Missing keys
  take the defaults below: opencode as the harness, llama.cpp's `llama-server` as the server, the
  6-bit build of Qwen4-35B-A3B (the maintainer chose quality over speed on 2026-12-21; it comes
  split in parts, which Ollama cannot pull, so llama.cpp is the default). Any server that answers
  the OpenAI API (`GET <url>/v1/models`) works: Ollama on :11434, for one.

  A round never commits: its diff waits for Claude's review. The server is started when a round
  needs it and stopped by `serve stop`, which stops only a server this script started, and not
  while a request runs on it unless `--force`. Between the two it sleeps by itself after 10 idle
  minutes: the model leaves the memory and comes back at the next request, in seconds.

  opencode runs a round lean: an agent of its own (`v2-local`), with a short prompt and the six
  tools that write code. The model gets the brief and nothing else: not the person's Claude skills,
  no CLAUDE.md or AGENTS.md, theirs or the project's, which opencode loads by itself. It is given to
  the round alone, never written in the person's opencode; args that name an `--agent` turn it off.
  opencode 1 and 2 are both supported: the round asks opencode its version (#110).
*/
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMain, parseArgs } from './lib/args.ts';
import { git } from './lib/run.ts';

export interface Command {
  command: string;
  args: string[];
}

export interface LocalConfig {
  /**
   * The projects the local model may work in: the folder of each repository, or one that holds
   * several. None by default.
   */
  projects: string[];
  /** The harness, run in the root of the checkout: `{model}` in its args is the model; the brief is added last. */
  harness: Command & {
    /** The args that list the models the harness sees (`opencode models`); null skips that check. */
    models: string[] | null;
  };
  /** The model as the harness names it (`<provider>/<model>` for opencode). */
  model: string;
  /** How the model picks its words, as its authors advise; opencode would send a `top_p` of 1. */
  sampling: { temperature: number; top_p: number };
  server: {
    /** Where it answers, without `/v1`. */
    url: string;
    /** The id the server answers with in `/v1/models`. */
    model: string;
    /** The command that starts it; null when the person starts it. */
    start: Command | null;
    /** How long a start may take before it is reported as still starting (a first start downloads the model). */
    startupMinutes: number;
    /** Folders holding a copy of the model's files (an external disk), named by `check` when the cache lacks the model. */
    copies: string[];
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
  projects: [],
  harness: {
    command: 'opencode',
    args: ['run', '--model', '{model}', '--format', 'json'],
    models: ['models'],
  },
  model: 'llamacpp/qwen4-q6',
  // Qwen4's model card, thinking mode
  sampling: { temperature: 1, top_p: 0.95 },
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
        // the window of a round: 64k of the 1M the model was trained on (the maintainer's choice of
        // 2026-12-21), all of it to the one round (-np 1) instead of shared by 4 slots
        '-c',
        '65536',
        '-np',
        '1',
        // a server forgotten up holds the model in memory (tens of GB): after 10 idle minutes it
        // sleeps, the model leaves the memory and comes back at the next request (4 seconds on
        // the maintainer's Mac, 2026-12-21). 10 minutes outlast Claude's review between rounds.
        '--sleep-idle-seconds',
        '600',
        // Qwen4 can think until its output limit (8192) and be cut before it writes a line: a
        // round of 2026-12-22 did, on a task of two functions, and passed its 8 tests with this
        // cap. A lower reasoning effort alone did not stop it.
        '--reasoning-budget',
        '2048',
        '--reasoning-budget-message',
        '\n\nEnough thinking: I act now.\n',
        '--jinja',
        '--port',
        '8080',
      ],
    },
    startupMinutes: 10,
    copies: [],
  },
  timeoutMinutes: 45,
  stateDir: path.join(home, '.cache', 'v2', 'local'),
  opencodeFile: path.join(home, '.config', 'opencode', 'opencode.json'),
};

/** The command that installs a program the defaults use, for `setup` and `check`. */
const INSTALL: Record<string, string> = {
  node: 'brew install node',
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
    // a temperature of 0 is a choice: always the likeliest word
    if (typeof over === 'number' && !(over > 0) && !(at === 'sampling.temperature' && over === 0))
      throw new Error(`${file}: ${at} must be more than 0`);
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

/** The version of a program that answers `--version` with it, as opencode does (`1.17.18`, `opencode v2.6.6`); null when it does not. */
export const versionOf = (command: string): string | null => {
  const asked = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 30_000 });
  return /\d+\.\d+\.\d+/.exec(asked.stdout ?? '')?.[0] ?? null;
};

const majorOf = (version: string | null): number | null => (version ? Number(version.split('.')[0]) : null);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------
// The projects

const realFolder = (folder: string): string => {
  const full = path.resolve(folder.replace(/^~(?=$|\/)/, home));
  try {
    return realpathSync(full);
  } catch {
    return full;
  }
};

/** The folder a project is known by: the main checkout of its repository, the same from each of its worktrees; null outside git. */
export const projectOf = (cwd: string): string | null => {
  const common = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'], true);
  if (!common) return null;
  return realFolder(path.basename(common) === '.git' ? path.dirname(common) : common);
};

/** The entry of `projects` that lets the local model work in a project: its folder, or one above it. */
const enabledBy = (config: LocalConfig, project: string): string | undefined =>
  config.projects.find((folder) => project === realFolder(folder) || project.startsWith(realFolder(folder) + path.sep));

export const isEnabled = (config: LocalConfig, cwd: string): boolean => {
  const project = projectOf(cwd);
  return project !== null && enabledBy(config, project) !== undefined;
};

/** Lets the local model work in the project of a folder, or no longer, in the configuration's file; every other key stays. */
export const setEnabled = (file: string, cwd: string, on: boolean): string => {
  const project = projectOf(cwd);
  if (!project) throw new Error(`${cwd} is not in a git checkout`);
  const config = loadConfig(file);
  const by = enabledBy(config, project);
  if (on && by) return `the local model is already enabled in ${project}`;
  if (!on && !by) return `the local model is not enabled in ${project}`;
  const projects = on ? [...config.projects, project] : config.projects.filter((folder) => realFolder(folder) !== project);
  const above = on ? undefined : enabledBy({ ...config, projects }, project);
  if (above) throw new Error(`${project} is enabled through ${above}: take that folder out of "projects" in ${file}`);
  const raw = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {};
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...raw, projects }, null, 2)}\n`);
  return on ? `the local model may work in ${project}` : `the local model no longer works in ${project}`;
};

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

/** The value after one of the names in a list of arguments: `-c 65536` gives `65536`. */
const argOf = (args: string[], ...names: string[]): string | undefined => {
  const at = args.findIndex((arg) => names.includes(arg));
  return at >= 0 ? args[at + 1] : undefined;
};

/** The window the configuration asks the server for (`-c`), or null when it leaves it to the model. */
export const windowOf = (config: LocalConfig): number | null => {
  const value = Number(argOf(config.server.start?.args ?? [], '-c', '--ctx-size'));
  return value > 0 ? value : null;
};

/** The tokens of a step opencode may write, beside what it reads: its `limit.output`. */
export const OUTPUT_LIMIT = 8192;

/**
 * Where opencode compacts in a window: at half of it. opencode decides after each step, on what
 * that step held, before the files the step read are added to the next request; one read adds up
 * to 50 KB, some 25k tokens of dense text. A round of 2026-12-21 compacting near 87% went from a
 * step of 42,976 tokens to a request of 68,519 the server refused; opencode compacted only after
 * the error, and told the model to stop and ask when unsure, so the round ended on a question.
 * Half the window leaves the other half to one more read and the reply.
 */
export const compactAt = (window: number): number => Math.floor(window / 2);

/** The `limit` opencode is given for a window: it compacts at `input` less `output`. */
export const opencodeLimitFor = (window: number): { context: number; input: number; output: number } => ({
  context: window,
  input: compactAt(window) + OUTPUT_LIMIT,
  output: OUTPUT_LIMIT,
});

export interface ServerContext {
  /** The tokens one request can hold (llama-server's `n_ctx` of a slot). */
  window: number | null;
  /** The requests it serves at once, which share its memory. */
  slots: number | null;
  /** The window the model was trained on. */
  trained: number | null;
  /** Whether it sleeps: its model out of the memory until the next request. */
  asleep: boolean;
  /** The requests it is working on now: a round, perhaps of another session. */
  busy: number;
}

/** The context of a server that answers as llama-server does (`/props`, `/v1/models`); nulls for what it does not say. */
export const serverContext = async (url: string): Promise<ServerContext> => {
  const base = url.replace(/\/$/, '');
  const json = async (route: string): Promise<Record<string, unknown> | null> => {
    try {
      const response = await fetch(`${base}${route}`, { signal: AbortSignal.timeout(3000) });
      return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const [props, models, slots] = await Promise.all([json('/props'), json('/v1/models'), json('/slots')]);
  const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : null);
  const settings = (props?.default_generation_settings ?? {}) as Record<string, unknown>;
  const meta = ((models?.data as { meta?: Record<string, unknown> }[] | undefined)?.[0]?.meta ?? {}) as Record<string, unknown>;
  const working = Array.isArray(slots) ? (slots as { is_processing?: unknown }[]).filter((slot) => slot.is_processing === true).length : 0;
  return {
    window: number(settings.n_ctx),
    slots: number(props?.total_slots),
    trained: number(meta.n_ctx_train),
    asleep: props?.is_sleeping === true,
    busy: working,
  };
};

export interface RoundContext {
  /** The most tokens one step of the round held: what it read and wrote. */
  peak: number;
  steps: number;
  /**
   * The tokens the model processed in the round: what each step read and wrote, summed. Each step
   * reads the conversation again, so this is what an agent doing the round would have spent - the
   * work Claude did not do, beside the brief and the review it did.
   */
  processed: number;
  /** The times the harness compacted its conversation during the round: how far the phase outgrew the window. */
  compactions: number;
  /** The tokens of a request the server refused as larger than its window (0 when it did not say); null when none was. */
  overflow: number | null;
  /** Whether its last step was cut at the output limit: the round stopped in the middle, whatever its exit code says. */
  cut: boolean;
}

/** The error of a line opencode prints: `name` and `data.message` in opencode 1, `type` and `message` in opencode 2. */
const errorOf = (event: Record<string, unknown>): { name: string; message: string } | null => {
  if (!isObject(event.error)) return null;
  const { name, type, data, message } = event.error;
  return { name: String(name ?? type ?? 'unknown'), message: String((isObject(data) ? data.message : message) ?? '') };
};

/**
 * The context a round used, from the steps opencode reports in its JSON lines (`tokens.total`, or
 * the sum of its parts). A compaction shows as an event that names it, or as a step that holds
 * less than half of the step before it; an overflow as opencode's `ContextOverflowError`, or in
 * opencode 2, which has no name for it, as the words of the server (one it recovers from by
 * compacting is not reported); a cut as a last step whose reason is `length`. Null when the harness
 * reports neither steps nor an overflow.
 */
export const contextOf = (output: string): RoundContext | null => {
  let peak = 0;
  let steps = 0;
  let processed = 0;
  let events = 0;
  let drops = 0;
  let last = 0;
  let cut = false;
  let overflow: number | null = null;
  for (const line of output.split('\n')) {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const part = (event.part ?? {}) as Record<string, unknown>;
    if (/compact/i.test(`${event.type ?? ''} ${part.type ?? ''}`)) events++;
    const error = errorOf(event);
    if (error && (error.name === 'ContextOverflowError' || /exceeds the available context size/.test(error.message))) {
      const size = /request \((\d+) tokens\)/.exec(error.message);
      overflow = Math.max(overflow ?? 0, size ? Number(size[1]) : 0);
    }
    const tokens = part.tokens as Record<string, unknown> | undefined;
    if (!tokens) continue;
    const cache = (tokens.cache ?? {}) as Record<string, unknown>;
    const count = (value: unknown) => (typeof value === 'number' ? value : 0);
    const total =
      count(tokens.total) ||
      count(tokens.input) + count(tokens.output) + count(tokens.reasoning) + count(cache.read) + count(cache.write);
    if (!total) continue;
    steps++;
    cut = part.reason === 'length';
    processed += total;
    if (total < last / 2) drops++;
    last = total;
    peak = Math.max(peak, total);
  }
  // a harness that names its compactions and whose steps drop with them counts each once
  const compactions = Math.max(events, drops);
  return steps || overflow !== null ? { peak, steps, processed, compactions, overflow, cut } : null;
};

interface ServerState {
  pid: number;
  url: string;
  started: string;
  /** The command it was started with, to know the process again. */
  command?: string;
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

/**
 * Whether the state file names a server this script started and that still runs: its pid alive
 * and running its command. After a restart of the computer the file stays and its pid can belong
 * to another program, which is never stopped, nor taken for a server still starting.
 */
const ours = (config: LocalConfig, state: ServerState | null): state is ServerState => {
  if (!state || !alive(state.pid)) return false;
  const command = state.command ?? config.server.start?.command;
  if (!command) return false;
  const ps = spawnSync('ps', ['-p', String(state.pid), '-o', 'command='], { encoding: 'utf8' });
  if (ps.error) return true; // no ps to ask: the pid alive is all there is to go on
  return ps.stdout.includes(path.basename(command));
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
    if (!up.includes(config.server.model))
      return {
        state: 'failed',
        message: `a server at ${config.server.url} answers with ${up.join(', ') || 'no model'}, not ${config.server.model}: stop it, or give server.url another port`,
      };
    return { state: 'running', ours: ours(config, readState(config)), models: up };
  }
  const start = config.server.start;
  if (!start) return { state: 'failed', message: `the server does not answer at ${config.server.url}, and no command starts it` };
  if (!found(start.command))
    return {
      state: 'failed',
      message: `${start.command} is not installed${INSTALL[start.command] ? `: ${INSTALL[start.command]}` : ''}`,
    };
  const previous = readState(config);
  if (ours(config, previous)) return { state: 'starting', pid: previous.pid, log: tail(logPath(config)) };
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
  const state: ServerState = { pid, url: config.server.url, started: new Date().toISOString(), command: start.command };
  writeFileSync(statePath(config), `${JSON.stringify(state)}\n`);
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

/**
 * Stops the server this script started; a server started by the person is left running, and so is
 * one working on a request (a round, perhaps of another session) unless `force`.
 */
export const stopServer = async (config: LocalConfig, force = false): Promise<string> => {
  const state = readState(config);
  if (!ours(config, state)) {
    rmSync(statePath(config), { force: true });
    return (await ping(config.server.url))
      ? `the server at ${config.server.url} was not started by delegate.ts: left running`
      : 'no server to stop';
  }
  const { busy } = await serverContext(config.server.url);
  if (busy && !force)
    return `the server is working on ${busy === 1 ? 'a request' : `${busy} requests`} (a round, perhaps of another session): left running; serve stop --force stops it anyway`;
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
  const mine = ours(config, state);
  if (models) {
    const { asleep, busy } = await serverContext(config.server.url);
    const doing = busy ? `working on ${busy === 1 ? 'a request' : `${busy} requests`}` : asleep ? 'asleep: the model is out of the memory until the next request' : 'idle';
    return `up at ${config.server.url} (${mine ? `started by delegate.ts, pid ${state.pid}` : 'started by the person'}), ${doing}: ${models.join(', ') || 'no model'}`;
  }
  if (mine) return `starting (pid ${state.pid}); the log: ${logPath(config)}\n${tail(logPath(config), 5)}`;
  if (state) rmSync(statePath(config), { force: true });
  return `down at ${config.server.url}`;
};

// ---------------------------------------------------------------------------------------------
// A round

/** The output tokens a harness reports in its JSON lines: the sum of every `"output": <number>`. */
export const tokensOf = (output: string): number | null => {
  const counts = [...output.matchAll(/"output"\s*:\s*(\d+)/g)].map((match) => Number(match[1]));
  return counts.length ? counts.reduce((a, b) => a + b, 0) : null;
};

/** The most of a harness's own words a summary carries: Claude reads it after every round. */
const LAST_WORDS = 4000;

/**
 * What the model said at the end and the errors of the harness, for the summary. opencode prints a
 * JSON line for each thing it does, the files it read included: the last 40 of them were 120,000
 * tokens in a round that read large files, all for Claude to pay. The lines that are not JSON (a
 * harness that prints plain text, or an error before it starts) give the last 40.
 */
export const lastWords = (output: string): string => {
  const errors: string[] = [];
  const plain: string[] = [];
  let said = '';
  for (const line of output.split('\n')) {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      if (line.trim()) plain.push(line);
      continue;
    }
    if (!isObject(event)) continue;
    const text = isObject(event.part) ? event.part.text : undefined;
    if (event.type === 'text' && typeof text === 'string' && text.trim()) said = text.trim();
    // opencode 2 says so when it tries a request again, as with a server that does not answer
    const error = event.type === 'error' || event.type === 'retry' ? errorOf(event) : null;
    if (error) errors.push(`error: ${error.name}${error.message ? `: ${error.message}` : ''}`);
  }
  const words = [...new Set(errors), ...plain.slice(-40), said].filter(Boolean).join('\n');
  return words.length > LAST_WORDS ? `[...] ${words.slice(-LAST_WORDS)}` : words || '(nothing)';
};

const duration = (ms: number): string => `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;

export interface RunResult {
  status: 'done' | 'failed' | 'timeout';
  folder: string;
  summary: string;
  exitCode: number | null;
}

/**
 * The prompt of a round, in place of opencode's own: Claude plans and reviews, so the model only
 * carries out a brief. Nobody is there to answer, and a model told to ask when unsure stops.
 */
const LEAN_PROMPT = `You are a coding agent. You carry out the brief in the user message, in the current folder, with the tools you have.
The brief is all the instructions there are: never open AGENTS.md, CLAUDE.md or other instructions for agents, nor the folder .v2.
Read a file before you edit it. Change only the files the brief names, and follow the style of the code around your change.
Run the command the brief gives to check your work, and fix what fails.
Nobody answers questions: when something is unclear, take the simplest reading of the brief and say so at the end.
Never commit. End with one short paragraph: what you changed and what the check said.`;

/** The tools of opencode a round has no use for: Claude plans, splits the work and reads the web. */
const LEAN_DENIED = ['task', 'todowrite', 'webfetch', 'skill'];

/**
 * The history and the changes waiting for review are Claude's: a round neither commits nor throws
 * anything away. Each is denied after an option of git too (`git -c user.name=a commit`, #112).
 */
const GIT_DENIED = ['commit', 'push', 'reset', 'checkout', 'switch', 'restore', 'stash', 'clean'];

/**
 * What a round does not open: the instructions for other agents, and `.v2`, where the plan and the
 * rounds before are. The rest of what opencode allows or denies stays.
 */
const NOT_FOR_THE_MODEL = ['*AGENTS.md', '*CLAUDE.md', '*.v2/*'];

const BRIEF_ONLY = pathToFileURL(path.join(import.meta.dirname, 'lib', 'opencode-brief-only.ts')).href;

/** The plugin of a round on opencode 2, which takes a folder. */
const ROUND_2 = path.join(import.meta.dirname, 'lib', 'opencode-2-round');

/**
 * What opencode 2 allows and opencode 1 did not: files outside the project, which it reads and
 * writes unasked, and tools a round has no use for. Two folders outside stay open, the ones
 * opencode itself sends the model to: the whole of a long output, and its temporary files.
 */
const deniedIn2 = (env: NodeJS.ProcessEnv): Record<string, unknown> => ({
  question: 'deny',
  websearch: 'deny',
  execute: 'deny',
  external_directory: {
    '*': 'deny',
    [path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'opencode', 'shell', '*')]: 'allow',
    [path.join(realFolder(os.tmpdir()), 'opencode', '*')]: 'allow',
  },
});

/**
 * opencode 2 works through a server in the background, when one is up, with the environment that
 * server was started with: the agent of a round would not be there. And `opencode models` starts
 * one. This gives the command a server of its own, which ends with it.
 */
const OWN_SERVER = '--standalone';

/**
 * opencode 1 sends the temperature only to a model declared to take one, and says nothing when it
 * does not (#112). Declared for the round, on top of the provider in the person's opencode.
 */
const withTemperature = (config: LocalConfig, providers: unknown): Record<string, unknown> => {
  const [id, ...rest] = config.model.split('/');
  const at = (value: unknown, key: string): Record<string, unknown> =>
    isObject(value) && isObject(value[key]) ? (value[key] as Record<string, unknown>) : {};
  const provider = at(providers, id);
  const models = at(provider, 'models');
  const model = rest.join('/');
  return {
    ...(isObject(providers) ? providers : {}),
    [id]: { ...provider, models: { ...models, [model]: { ...at(models, model), temperature: true } } },
  };
};

const isOpencode = (config: LocalConfig): boolean => path.basename(config.harness.command) === 'opencode';

/**
 * What makes opencode run a round lean: more args, and an environment that adds the agent to its
 * configuration for this process alone. On the maintainer's Mac a round starts at about 3,500
 * tokens instead of 12,500: 5,000 were the person's Claude skills and CLAUDE.md - instructions
 * for Claude, such as which worktrees to throw away, that a weaker model must not follow -, 2,200
 * the tools above and 1,700 opencode's prompt. The project's AGENTS.md is kept out in the three ways
 * it comes in: at the start (OPENCODE_DISABLE_PROJECT_CONFIG), beside a file read in its folder (the
 * plugin), and opened by the model (the permissions). Null for another harness, or when its args
 * name an agent of the person's.
 *
 * opencode 2 reads the same agent and the same variables, and needs more (tried with 2.6.6, #110):
 * a server of its own, more denied, a plugin of its shape, and where to compact. It keeps 16,000
 * tokens free under `limit.input`, not `limit.output`, so it is told the same half of the window;
 * and it writes the summary ahead of time, beside the round, on a server that serves one request.
 */
export const leanOpencode = (
  config: LocalConfig,
  label: string,
  env: NodeJS.ProcessEnv = process.env,
  version: string | null = isOpencode(config) ? versionOf(config.harness.command) : null,
): { args: string[]; env: NodeJS.ProcessEnv } | null => {
  if (!isOpencode(config) || config.harness.args.some((arg) => /^--agent(=|$)/.test(arg))) return null;
  let own: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? '{}');
    if (isObject(parsed)) own = parsed;
  } catch {
    // opencode would refuse it too: the round goes without it
  }
  const second = (majorOf(version) ?? 1) >= 2;
  const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const agent = {
    mode: 'primary',
    prompt: LEAN_PROMPT,
    ...config.sampling,
    permission: {
      ...Object.fromEntries(LEAN_DENIED.map((tool) => [tool, 'deny'])),
      read: Object.fromEntries(NOT_FOR_THE_MODEL.map((pattern) => [pattern, 'deny'])),
      bash: Object.fromEntries([
        ...['AGENTS.md', 'CLAUDE.md', '.v2'].map((name) => [`*${name}*`, 'deny']),
        ...GIT_DENIED.flatMap((command) => [`git ${command}*`, `git -* ${command}*`]).map((pattern) => [pattern, 'deny']),
      ]),
      ...(second ? deniedIn2(env) : {}),
    },
  };
  return {
    // a title spares the request opencode makes to find one
    args: [...(second && !config.harness.args.includes(OWN_SERVER) ? [OWN_SERVER] : []), '--agent', 'v2-local', '--title', label],
    env: {
      ...env,
      OPENCODE_DISABLE_CLAUDE_CODE: '1',
      OPENCODE_DISABLE_PROJECT_CONFIG: '1',
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        ...own,
        ...(second
          ? {
              plugins: [...listOf(own.plugins), { package: ROUND_2, options: config.sampling }],
              compaction: {
                ...(isObject(own.compaction) ? own.compaction : {}),
                buffer: opencodeLimit(config)?.output ?? OUTPUT_LIMIT,
                background: false,
              },
            }
          : { plugin: [...listOf(own.plugin), BRIEF_ONLY], provider: withTemperature(config, own.provider) }),
        agent: { ...(isObject(own.agent) ? own.agent : {}), 'v2-local': agent },
      }),
    },
  };
};

/** Runs the harness on a command line, its output in a file; kills its process group at the time limit. */
const runHarness = (command: Command, cwd: string, outFile: string, limitMs: number, env: NodeJS.ProcessEnv = process.env) =>
  new Promise<{ code: number | null; timedOut: boolean; error?: string }>((resolve) => {
    const out = openSync(outFile, 'w');
    let child: ChildProcess;
    try {
      child = spawn(command.command, command.args, { cwd, env, detached: true, stdio: ['ignore', out, out] });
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
 * Refused in a project the person did not enable, before anything is written or started.
 */
export const runRound = async (
  config: LocalConfig,
  briefFile: string,
  label: string,
  cwd: string,
): Promise<RunResult> => {
  const root = git(cwd, ['rev-parse', '--show-toplevel'], true);
  if (!root) throw new Error(`${cwd} is not in a git checkout`);
  if (!isEnabled(config, cwd))
    throw new Error(`the local model is not enabled in ${projectOf(cwd)}: only the person enables it there, with node scripts/delegate.ts enable`);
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

  const lean = leanOpencode(config, label);
  const command: Command = {
    command: config.harness.command,
    args: [...config.harness.args.map((arg) => arg.replaceAll('{model}', config.model)), ...(lean?.args ?? []), brief],
  };
  // new files in the diff, without staging them; against the commit the round started from, so
  // what a model commits in spite of its brief is still in it
  const base = git(root, ['rev-parse', '--verify', 'HEAD'], true);
  const diffOf = (...options: string[]): string => git(root, ['diff', ...options, ...(base ? [base] : []), ...SCOPE], true) ?? '';
  git(root, ['add', '--intent-to-add', ...SCOPE], true);
  const before = diffOf();
  const begin = Date.now();
  const outFile = path.join(folder, 'output.log');
  const result = await runHarness(command, root, outFile, config.timeoutMinutes * 60_000, lean?.env);
  const elapsed = Date.now() - begin;

  git(root, ['add', '--intent-to-add', ...SCOPE], true);
  const diff = diffOf();
  const stat = diffOf('--stat');
  write('diff.patch', diff ? `${diff}\n` : '');
  write('diffstat.txt', stat ? `${stat}\n` : '');
  const output = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
  const tokens = tokensOf(output);
  const used = contextOf(output);
  const window = (await serverContext(config.server.url)).window ?? windowOf(config);
  const context = used
    ? `context: peak ${used.peak.toLocaleString('en-US')}${window ? ` of ${window.toLocaleString('en-US')} tokens (${Math.round((used.peak / window) * 100)}%)` : ' tokens'} in ${used.steps} step${used.steps === 1 ? '' : 's'}${used.overflow === null ? '' : `, overflowed${used.overflow ? ` (a request of ${used.overflow.toLocaleString('en-US')})` : ''}`}${used.compactions ? `, compacted ${used.compactions === 1 ? 'once' : `${used.compactions} times`}` : ''}`
    : 'context: not reported';
  // a harness exits 0 too when its last step was cut at the output limit, its work left in the
  // middle, and when the model answered with a question or with code it never wrote in a file
  const why = result.timedOut
    ? `over ${config.timeoutMinutes} minutes`
    : used?.cut
      ? 'its last step was cut at the output limit, before it finished'
      : result.code === 0 && diff === before
        ? 'it ended without changing any file'
        : null;
  const status = result.timedOut ? 'timeout' : result.code === 0 && !why ? 'done' : 'failed';
  const moved = base !== git(root, ['rev-parse', '--verify', 'HEAD'], true);
  return finish(status, result.code, [
    `label: ${label}`,
    `model: ${config.model}`,
    `status: ${status}${why ? ` (${why})` : ''}`,
    ...(moved ? [`HEAD moved during the round, from ${base ?? 'nothing'}: the model committed or changed branch`] : []),
    `exit code: ${result.code ?? 'none'}${result.error ? ` (${result.error})` : ''}`,
    `duration: ${duration(elapsed)}`,
    `output tokens: ${tokens ?? 'not reported'}`,
    `tokens processed: ${used?.steps ? `${used.processed.toLocaleString('en-US')} (what its ${used.steps} step${used.steps === 1 ? '' : 's'} read and wrote, summed)` : 'not reported'}`,
    context,
    '--- files changed ---',
    stat || '(none)',
    '--- what the model said at the end (the rest is in output.log) ---',
    lastWords(output),
  ]);
};

// ---------------------------------------------------------------------------------------------
// check and setup

export interface CheckLine {
  level: 'OK' | 'WARN' | 'ERR';
  text: string;
  /** The command that fixes it, when one does: the first of them is `next`. */
  fix?: string;
}

const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;

/** The free space of the disk that holds a folder, or null when it cannot be read. */
const freeBytes = (folder: string): number | null => {
  try {
    const stats = statfsSync(folder);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
};

/** The model the server loads, read from its start command: from Hugging Face (`-hf <repo>[:<quant>]`) or a file (`-m`). */
export const modelSource = (config: LocalConfig): { repo: string; quant: string | null } | { file: string } | null => {
  const args = config.server.start?.args ?? [];
  const hf = argOf(args, '-hf', '--hf-repo');
  if (hf) {
    const [repo, quant] = hf.split(':');
    return { repo, quant: quant || null };
  }
  const file = argOf(args, '-m', '--model');
  return file ? { file } : null;
};

/** Where llama.cpp keeps what `-hf` downloads: the Hugging Face cache. */
export const hubCache = (): string =>
  process.env.HF_HUB_CACHE ??
  (process.env.HF_HOME ? path.join(process.env.HF_HOME, 'hub') : path.join(home, '.cache', 'huggingface', 'hub'));

export type ModelFiles =
  | { state: 'complete'; bytes: number; folder: string }
  | { state: 'downloading'; bytes: number }
  | { state: 'missing' };

const list = (folder: string, recursive = false): string[] => {
  try {
    return (readdirSync(folder, { recursive }) as string[]).map(String);
  } catch {
    return [];
  }
};

const sizeOf = (file: string): number | null => {
  try {
    return statSync(file).size;
  } catch {
    return null;
  }
};

/**
 * The files of a Hugging Face model in its cache: complete (every part of a split model, with the
 * vision projector when there is one), still downloading (llama.cpp's `.downloadInProgress`, which
 * a new start resumes), or missing. `quant` picks the build among the repository's, as `-hf` does.
 */
export const modelInCache = (repo: string, quant: string | null, cache = hubCache()): ModelFiles => {
  const root = path.join(cache, `models--${repo.replaceAll('/', '--')}`);
  const partial = list(path.join(root, 'blobs')).filter((name) => name.endsWith('.downloadInProgress'));
  if (partial.length)
    return { state: 'downloading', bytes: partial.reduce((sum, name) => sum + (sizeOf(path.join(root, 'blobs', name)) ?? 0), 0) };
  const build = quant
    ? new RegExp(`(^|[^a-z0-9])${quant.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9_]|$)`)
    : null;
  for (const snapshot of list(path.join(root, 'snapshots'))) {
    const folder = path.join(root, 'snapshots', snapshot);
    const gguf = list(folder, true).filter((name) => name.endsWith('.gguf'));
    const projector = gguf.filter((name) => path.basename(name).startsWith('mmproj'));
    const weights = gguf.filter((name) => !projector.includes(name) && (!build || build.test(name.toLowerCase())));
    if (!weights.length) continue;
    const parts = weights
      .map((name) => name.match(/-(\d{5})-of-(\d{5})\.gguf$/))
      .filter((match): match is RegExpMatchArray => match !== null);
    if (parts.length && new Set(parts.map((match) => match[1])).size < Number(parts[0][2])) continue;
    const sizes = [...weights, ...projector].map((name) => sizeOf(path.join(folder, name)));
    if (sizes.some((size) => size === null)) continue;
    return { state: 'complete', bytes: sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0), folder };
  }
  return { state: 'missing' };
};

/**
 * The files of a model in a folder: the first part, the one `-m` takes (llama.cpp finds the other
 * parts), and the vision projector `--mmproj` takes. Hidden files are left out: on an exFAT disk
 * macOS writes a `._<name>` beside each file.
 */
const modelIn = (folder: string): { first: string; projector: string | null } | null => {
  const gguf = list(folder)
    .filter((name) => name.endsWith('.gguf') && !name.startsWith('.'))
    .sort();
  const weights = gguf.filter((name) => !name.startsWith('mmproj'));
  if (!weights.length) return null;
  const projector = gguf.find((name) => name.startsWith('mmproj'));
  return { first: path.join(folder, weights[0]), projector: projector ? path.join(folder, projector) : null };
};

/**
 * Where this machine stands for a round, in the order a first setup takes: each line OK, a
 * warning, or an error that blocks a round, with the command that fixes it when one does. Given
 * the configuration's file, it says whether it is there.
 */
export const check = async (config: LocalConfig, cwd: string, file?: string): Promise<CheckLine[]> => {
  const lines: CheckLine[] = [];
  const say = (level: CheckLine['level'], text: string, fix?: string) => lines.push({ level, text, ...(fix ? { fix } : {}) });
  const install = (command: string) => INSTALL[command];

  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 24) say('OK', `node ${process.versions.node}`);
  else say('ERR', `node ${process.versions.node}: v2 needs 24 or later`, install('node'));
  const free = freeBytes(home);
  say(
    'OK',
    `machine: ${os.cpus()[0]?.model ?? os.arch()}, ${Math.round(os.totalmem() / 2 ** 30)} GB of memory${free === null ? '' : `, ${gb(free)} free on the disk`}`,
  );

  const harness = config.harness.command;
  const hasHarness = found(harness);
  const version = hasHarness && isOpencode(config) ? versionOf(harness) : null;
  const release = majorOf(version) ?? 1;
  if (hasHarness && release > 2)
    say('WARN', `harness: ${harness} ${version}: the rounds were tried with opencode 1 and 2, not with this one`);
  else if (hasHarness) say('OK', `harness: ${harness}${version ? ` ${version}` : ''}`);
  else say('ERR', `harness ${harness} is not installed${install(harness) ? `: ${install(harness)}` : ''}`, install(harness));

  const models = await ping(config.server.url);
  if (models) {
    say('OK', `server answers at ${config.server.url}`);
    if (models.includes(config.server.model)) say('OK', `the server has ${config.server.model}`);
    else say('ERR', `the server answers with ${models.join(', ') || 'no model'}, not ${config.server.model}: fix server.model or the server's alias`);
  } else if (config.server.start && found(config.server.start.command)) {
    say('OK', `server down; a round starts it (${config.server.start.command})`);
  } else if (config.server.start) {
    const command = config.server.start.command;
    say('ERR', `server down, and ${command} is not installed${install(command) ? `: ${install(command)}` : ''}`, install(command));
  } else {
    say('ERR', `server down at ${config.server.url}, and nothing starts it: start it, or set server.start`);
  }

  if (file) {
    if (existsSync(file)) say('OK', `configuration: ${file}`);
    else say('WARN', `configuration: ${file} is missing, the defaults apply`, 'node scripts/delegate.ts setup --opencode');
  }

  if (hasHarness && config.harness.models) {
    const asked = [...config.harness.models, ...(release >= 2 ? [OWN_SERVER] : [])];
    const listed = spawnSync(harness, asked, { encoding: 'utf8', timeout: 30_000 });
    if (listed.status === 0 && listed.stdout.split('\n').some((line) => line.trim() === config.model))
      say('OK', `${harness} sees ${config.model}`);
    else say('ERR', `${harness} does not see ${config.model}: node scripts/delegate.ts setup --opencode`, 'node scripts/delegate.ts setup --opencode');
  }

  const copies = config.server.copies.map((folder) => ({ folder, model: existsSync(folder) ? modelIn(folder) : null }));
  const copy = copies.find((each) => each.model)?.model;
  const source = modelSource(config);
  const answering = !!models?.includes(config.server.model);
  const where = file ?? 'the configuration';
  if (source && 'repo' in source) {
    const name = `${source.repo}${source.quant ? `:${source.quant}` : ''}`;
    const files = modelInCache(source.repo, source.quant);
    const useCopy = copy
      ? `use the copy: in ${where}, server.start.args "-m", "${copy.first}"${copy.projector ? `, "--mmproj", "${copy.projector}"` : ''} instead of "-hf", "${name}"`
      : null;
    const download = 'node scripts/delegate.ts serve start';
    if (files.state === 'complete') say('OK', `model in the cache: ${name}, ${gb(files.bytes)} (${files.folder})`);
    else if (answering) say('OK', `model: the server has it loaded; not in ${hubCache()}`);
    else if (files.state === 'downloading')
      say('ERR', `model downloading, or stopped halfway: ${gb(files.bytes)} so far of ${name}; serve start resumes it, serve status says when it is up`, download);
    else
      say(
        'ERR',
        `model not on this machine: ${name}; the first serve start downloads it (tens of GB, hours on a slow line${free === null ? '' : `; ${gb(free)} free`})`,
        useCopy ?? download,
      );
  } else if (source) {
    if (existsSync(source.file)) say('OK', `model file: ${source.file}`);
    else say('ERR', `model file ${source.file} is not there${copy ? ' (is its disk connected?)' : ''}`);
  }
  for (const each of copies)
    say('OK', `copy of the model: ${each.folder}${each.model ? '' : existsSync(each.folder) ? ' (no .gguf in it)' : ' (not connected)'}`);

  // the window of a round: what the server gives one request, and opencode knowing it
  const live = answering ? await serverContext(config.server.url) : null;
  const args = config.server.start?.args ?? [];
  const window = live?.window ?? windowOf(config);
  const slots = live?.slots ?? (Number(argOf(args, '-np', '--parallel')) || null);
  const tokens = (count: number) => count.toLocaleString('en-US');
  if (window) {
    const trained = live?.trained ? ` of the ${tokens(live.trained)} the model was trained on` : '';
    // llama-server serves 4 requests at once unless told otherwise: they share the window's memory
    const shared = slots ? slots > 1 : config.server.start?.command === 'llama-server';
    const restart = 'then node scripts/delegate.ts serve stop and serve start';
    if (shared)
      say(
        'WARN',
        `context window: ${tokens(window)} tokens${trained}, shared by ${slots ?? 'the default 4'} slots`,
        `give the window to one round: in ${where}, "-np", "1" in server.start.args, ${restart}`,
      );
    else say('OK', `context window: ${tokens(window)} tokens${trained}, one round at a time`);
    if (config.harness.command === 'opencode' || existsSync(config.opencodeFile)) {
      const declared = opencodeLimit(config);
      const wanted = opencodeLimitFor(window);
      const at = compactAt(window);
      if (declared?.context === wanted.context && declared.input === wanted.input)
        say('OK', `${harness} compacts at ${tokens(at)} tokens, half the window: the other half takes one more read and the reply`);
      else
        say(
          'WARN',
          !declared?.context
            ? `${harness} does not know the window: a round that fills it fails instead of compacting`
            : declared.context !== window
              ? `${harness} thinks the window is ${tokens(declared.context)} tokens, the server gives ${tokens(window)}`
              : `${harness} compacts at ${tokens((declared.input ?? window) - (declared.output ?? OUTPUT_LIMIT))} tokens, not at ${tokens(at)}: a large read can overflow the window, and a round that overflows ends on a question`,
          'node scripts/delegate.ts setup --opencode',
        );
    }
  }

  // a server forgotten up holds the model in memory: llama-server can let it go when idle
  if (path.basename(config.server.start?.command ?? '') === 'llama-server') {
    const idle = Number(argOf(args, '--sleep-idle-seconds'));
    if (idle > 0) say('OK', `the server sleeps after ${idle % 60 ? `${idle} idle seconds` : `${idle / 60} idle minute${idle === 60 ? '' : 's'}`}: the model leaves the memory until the next request`);
    else
      say(
        'WARN',
        'the server holds the model in memory while idle, until serve stop',
        `let it sleep when idle: in ${where}, "--sleep-idle-seconds", "600" in server.start.args, then node scripts/delegate.ts serve stop and serve start`,
      );
    // thinking counts in the output of a step: uncapped, it can fill it and leave no room to write
    const budget = Number(argOf(args, '--reasoning-budget') ?? -1);
    if (budget >= 0 && budget < OUTPUT_LIMIT) say('OK', `the model thinks up to ${tokens(budget)} tokens a step, of the ${tokens(OUTPUT_LIMIT)} it may write`);
    else
      say(
        'WARN',
        `the model can think until its output limit (${tokens(OUTPUT_LIMIT)} tokens) and be cut before it writes`,
        `cap its thinking: in ${where}, "--reasoning-budget", "2048" in server.start.args, then node scripts/delegate.ts serve stop and serve start`,
      );
  }

  const project = projectOf(cwd);
  if (!project) say('WARN', 'not in a git checkout: a round needs one');
  else if (isEnabled(config, cwd)) say('OK', `the local model is enabled in ${project}`);
  else say('ERR', `the local model is not enabled in ${project}`, 'only if the person wants the local model in this project: node scripts/delegate.ts enable');
  return lines;
};

/** The one command that moves the machine forward: the fix of the first line that has one. */
export const nextStep = (lines: CheckLine[]): string => {
  const first = lines.find((line) => line.level !== 'OK' && line.fix);
  if (first) return first.fix!;
  return lines.some((line) => line.level === 'ERR') ? 'fix the ERR lines above' : 'nothing: a round can start';
};

/**
 * The provider block opencode needs for the model of the configuration, as `<provider>/<model>`.
 * With the window the server is given (`-c`), the model gets its `limit`: without it opencode
 * does not know when the context is full, and a round that fills it fails instead of compacting.
 */
export const opencodeProvider = (config: LocalConfig): { id: string; block: Record<string, unknown> } => {
  const [id, ...rest] = config.model.split('/');
  const model = rest.join('/');
  if (!id || !model) throw new Error(`model ${config.model} is not <provider>/<model>`);
  const window = windowOf(config);
  return {
    id,
    block: {
      npm: '@ai-sdk/openai-compatible',
      name: `${id} (local)`,
      options: { baseURL: `${config.server.url.replace(/\/$/, '')}/v1` },
      models: { [model]: { name: model, ...(window ? { limit: opencodeLimitFor(window) } : {}) } },
    },
  };
};

/** The `limit` opencode's configuration gives the model of the configuration, or null when it gives none. */
export const opencodeLimit = (
  config: LocalConfig,
): { context: number | null; input: number | null; output: number | null } | null => {
  const [id, ...rest] = config.model.split('/');
  try {
    const file = JSON.parse(readFileSync(config.opencodeFile, 'utf8')) as Record<string, unknown>;
    const provider = ((file.provider ?? {}) as Record<string, { models?: Record<string, { limit?: Record<string, unknown> }> }>)[id];
    const limit = provider?.models?.[rest.join('/')]?.limit;
    if (!limit) return null;
    const number = (value: unknown) => (typeof value === 'number' ? value : null);
    return { context: number(limit.context), input: number(limit.input), output: number(limit.output) };
  } catch {
    return null;
  }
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
  if (isOpencode(config)) {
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

const USAGE = `node scripts/delegate.ts setup [--opencode] | serve start|stop [--force]|status | run <brief.md> [label] | check | enable | disable  [--config=<file>]`;

const main = async (argv = process.argv.slice(2)): Promise<void> => {
  const args = parseArgs(argv);
  const [job, ...rest] = args.words.split(/\s+/).filter(Boolean);
  const file = configFile(args.value('config'));
  if (job === 'setup') {
    console.info(setup(file, args.flag('opencode')).join('\n'));
    return;
  }
  if (job === 'enable' || job === 'disable') {
    console.info(setEnabled(file, process.cwd(), job === 'enable'));
    return;
  }
  const config = loadConfig(file);
  if (job === 'serve') {
    const action = rest[0] ?? 'status';
    if (action === 'status') console.info(await serverStatus(config));
    else if (action === 'stop') console.info(await stopServer(config, args.flag('force')));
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
    const lines = await check(config, process.cwd(), file);
    console.info(lines.map((line) => `${line.level.padEnd(4)} ${line.text}`).join('\n'));
    console.info(`next: ${nextStep(lines)}`);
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
