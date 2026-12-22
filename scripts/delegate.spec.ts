import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  DEFAULTS,
  addToOpencode,
  check,
  contextOf,
  isEnabled,
  setEnabled,
  loadConfig,
  lastWords,
  leanOpencode,
  modelInCache,
  modelSource,
  nextStep,
  OUTPUT_LIMIT,
  opencodeLimit,
  opencodeProvider,
  parseConfig,
  ping,
  runRound,
  serverStatus,
  setup,
  startServer,
  stopServer,
  tokensOf,
  versionOf,
  windowOf,
  type LocalConfig,
} from './delegate.ts';
import round2, { type RoundRequest } from './lib/opencode-2-round/index.ts';
import { BriefOnly } from './lib/opencode-brief-only.ts';
import { repository, sh, tempDir } from './lib/testing.ts';

const temp = tempDir('delegate');

/**
 * A server of the specs: answers `/v1/models` with one model, as llama-server and Ollama do, and
 * `/props` and `/slots` as llama-server does: its window, its slots (the fourth argument, 1 by
 * default), and a fifth argument `busy` (a request running) or `asleep`.
 */
const fakeServer = path.join(temp, 'fake-server.mjs');
writeFileSync(
  fakeServer,
  `import http from 'node:http';
const [port, model, delay, slots, mode] = process.argv.slice(2);
console.log('loading', model);
setTimeout(() => http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/v1/models') res.end(JSON.stringify({ object: 'list', data: [{ id: model, meta: { n_ctx_train: 1048576 } }] }));
  else if (req.url === '/props')
    res.end(JSON.stringify({ total_slots: Number(slots ?? 1), is_sleeping: mode === 'asleep', default_generation_settings: { n_ctx: 65536 } }));
  else if (req.url === '/slots') res.end(JSON.stringify([{ id: 0, is_processing: mode === 'busy' }]));
  else res.end('{}');
}).listen(Number(port), '127.0.0.1'), Number(delay ?? 0));
`,
);

/**
 * A harness of the specs: what it does comes from its first argument. \`edit\` changes a file and
 * creates one, printing a step's tokens in JSON lines as opencode does; `cut` ends on a step cut at
 * its output limit; `fail` exits 3; `sleep` waits.
 */
const fakeHarness = path.join(temp, 'fake-harness.mjs');
writeFileSync(
  fakeHarness,
  `import { writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mode, model, brief] = process.argv.slice(2);
if (mode === 'models') { console.log('llamacpp/qwen4-q6'); process.exit(0); }
console.log(JSON.stringify({ type: 'start', model, brief: brief.slice(0, 20) }));
if (mode === 'edit') {
  appendFileSync('a.txt', 'changed by the round\\n');
  writeFileSync('new.txt', 'created by the round\\n');
  const step = (total, input, output) =>
    console.log(JSON.stringify({ type: 'step_finish', part: { type: 'step-finish', tokens: { total, input, output, reasoning: 0, cache: { read: total - input - output, write: 0 } } } }));
  step(12600, 900, 120);
  step(13100, 300, 80);
  console.log('done: changed a.txt, created new.txt');
} else if (mode === 'talk') { console.log(JSON.stringify({ type: 'text', part: { text: 'Which file do you mean?' } })); }
else if (mode === 'commit') {
  appendFileSync('a.txt', 'committed by the round\\n');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'mine']);
} else if (mode === 'cut') {
  console.log(JSON.stringify({ type: 'step_finish', part: { type: 'step-finish', reason: 'length', tokens: { total: 21506, output: 8192 } } }));
} else if (mode === 'fail') { console.log('cannot do it'); process.exit(3); }
else if (mode === 'sleep') { setTimeout(() => {}, 60000); }
`,
);

/**
 * An opencode of the specs, of a version: says it as that version does, lists the model when asked
 * for the models with exactly the arguments expected, else prints the configuration and the
 * arguments it was given.
 */
const fakeOpencode = (version: string, models = 'models'): string => {
  const folder = tempDir(`opencode-${version}`);
  const file = path.join(folder, 'opencode');
  const said = version.startsWith('1.') ? version : `opencode v${version}`;
  writeFileSync(
    file,
    `#!/bin/sh
if [ "$1" = --version ]; then echo '${said}'; exit; fi
if [ "$1" = models ]; then [ "$*" = '${models}' ] && echo llamacpp/qwen4-q6; exit; fi
printf '%s\\n' "$OPENCODE_CONFIG_CONTENT" "args: $*"
`,
    { mode: 0o755 },
  );
  return file;
};

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

const configWith = async (mode: string, over: Partial<LocalConfig> = {}): Promise<LocalConfig> => {
  const port = await freePort();
  const name = `state-${port}`;
  const config: LocalConfig = {
    ...DEFAULTS,
    projects: [temp],
    harness: { command: process.execPath, args: [fakeHarness, mode, '{model}'], models: [fakeHarness, 'models'] },
    server: {
      url: `http://127.0.0.1:${port}`,
      model: 'qwen4-q6',
      start: { command: process.execPath, args: [fakeServer, String(port), 'qwen4-q6'] },
      startupMinutes: 0.2,
      copies: [],
    },
    stateDir: path.join(temp, name),
    opencodeFile: path.join(temp, name, 'opencode.json'),
    ...over,
  };
  mkdirSync(config.stateDir, { recursive: true });
  after(() => stopServer(config));
  return config;
};

describe('the configuration', () => {
  it('takes a temperature of 0, and no other number that is not more than 0', () => {
    assert.deepEqual(parseConfig({ sampling: { temperature: 0 } }).sampling, { temperature: 0, top_p: 0.95 });
    assert.throws(() => parseConfig({ sampling: { top_p: 0 } }), /sampling\.top_p must be more than 0/);
  });

  it('takes the defaults for what the file leaves out', () => {
    const config = parseConfig({ timeoutMinutes: 20, server: { url: 'http://127.0.0.1:11434', model: 'qwen4' } });
    assert.equal(config.timeoutMinutes, 20);
    assert.equal(config.server.url, 'http://127.0.0.1:11434');
    assert.deepEqual(config.server.start, DEFAULTS.server.start);
    assert.equal(config.model, 'llamacpp/qwen4-q6');
  });

  it('defaults to llama.cpp with the 6-bit build, since Ollama cannot pull its parts', () => {
    assert.equal(DEFAULTS.server.start?.command, 'llama-server');
    assert.ok(DEFAULTS.server.start?.args.includes('unsloth/Qwen4-35B-A3B-GGUF:UD-Q6_K_XL'));
    assert.ok(DEFAULTS.server.start?.args.includes('--jinja'), 'without --jinja the model does not call tools');
  });

  it('lets the person start the server themselves', () => {
    assert.equal(parseConfig({ server: { start: null } }).server.start, null);
  });

  it('refuses a key it does not know and a value of another type, naming its path', () => {
    assert.throws(() => parseConfig({ server: { adress: 'x' } }, 'local.json'), /local\.json: server\.adress is not a key/);
    assert.throws(() => parseConfig({ timeoutMinutes: '45' }), /timeoutMinutes must be a number/);
    assert.throws(() => parseConfig({ timeoutMinutes: 0 }), /timeoutMinutes must be more than 0/);
    assert.throws(() => parseConfig({ harness: { args: [1] } }), /harness\.args must be a list of strings/);
  });

  it('ignores the notes', () => {
    assert.equal(parseConfig({ $comment: 'mine', $schema: 'x' }).model, DEFAULTS.model);
  });

  it('keeps where a copy of the model is, none by default', () => {
    assert.deepEqual(DEFAULTS.server.copies, []);
    assert.deepEqual(parseConfig({ server: { copies: ['/Volumes/Disk/models/qwen'] } }).server.copies, ['/Volumes/Disk/models/qwen']);
  });

  it('reads the model from the start command: Hugging Face with its build, or a file', () => {
    assert.deepEqual(modelSource(DEFAULTS), { repo: 'unsloth/Qwen4-35B-A3B-GGUF', quant: 'UD-Q6_K_XL' });
    const file = { ...DEFAULTS, server: { ...DEFAULTS.server, start: { command: 'llama-server', args: ['-m', '/m/a.gguf'] } } };
    assert.deepEqual(modelSource(file), { file: '/m/a.gguf' });
    assert.equal(modelSource({ ...DEFAULTS, server: { ...DEFAULTS.server, start: null } }), null);
  });

  it('gives the round a window of 64k, all of it: one slot', () => {
    assert.equal(windowOf(DEFAULTS), 65536);
    const args = DEFAULTS.server.start!.args;
    assert.equal(args[args.indexOf('-np') + 1], '1');
    assert.equal(args[args.indexOf('--sleep-idle-seconds') + 1], '600', 'a server forgotten up lets the model go');
    assert.ok(Number(args[args.indexOf('--reasoning-budget') + 1]) < OUTPUT_LIMIT, 'thinking leaves room to write');
    assert.equal(windowOf({ ...DEFAULTS, server: { ...DEFAULTS.server, start: { command: 'x', args: [] } } }), null);
  });
});

describe('the context of a round', () => {
  const step = (total: number) => JSON.stringify({ type: 'step_finish', part: { type: 'step-finish', tokens: { total, input: 10, output: 5 } } });

  it('is the peak of the steps opencode reports', () => {
    assert.deepEqual(contextOf([step(12517), 'not json', step(30000), step(28000)].join('\n')), { peak: 30000, steps: 3, processed: 70517, compactions: 0, overflow: null, cut: false });
  });

  it('sums the parts when a step reports no total', () => {
    const line = JSON.stringify({ part: { tokens: { input: 100, output: 20, reasoning: 30, cache: { read: 1000, write: 50 } } } });
    assert.deepEqual(contextOf(line), { peak: 1200, steps: 1, processed: 1200, compactions: 0, overflow: null, cut: false });
  });

  it('finds a request the server refused as larger than the window, and its size', () => {
    const refused = JSON.stringify({
      type: 'error',
      error: { name: 'ContextOverflowError', data: { message: 'request (68519 tokens) exceeds the available context size (65536 tokens), try increasing it' } },
    });
    assert.deepEqual(contextOf([step(42976), refused, step(5938)].join('\n')), { peak: 42976, steps: 2, processed: 48914, compactions: 1, overflow: 68519, cut: false });
    assert.deepEqual(contextOf(JSON.stringify({ type: 'error', error: { name: 'ContextOverflowError' } })), { peak: 0, steps: 0, processed: 0, compactions: 0, overflow: 0, cut: false });
  });

  it('reads the lines of opencode 2: no total in a step, and an error with its type and message at the top', () => {
    const tokens = (input: number, output: number) => ({ input, output, reasoning: 0, cache: { read: 0, write: 0 } });
    const finish = (reason: string, input: number, output: number) => JSON.stringify({ type: 'step_finish', part: { type: 'step-finish', reason, cost: 0, tokens: tokens(input, output) } });
    const refused = JSON.stringify({
      type: 'error',
      error: { type: 'provider.invalid-request', message: 'request (68519 tokens) exceeds the available context size (65536 tokens), try increasing it', status: 400 },
    });
    const output = [finish('tool-calls', 20000, 50), refused].join('\n');
    assert.deepEqual(contextOf(output), { peak: 20050, steps: 1, processed: 20050, compactions: 0, overflow: 68519, cut: false });
    assert.equal(tokensOf(output), 50);
    assert.equal(contextOf(finish('length', 3000, 8192))?.cut, true);
    const other = JSON.stringify({ type: 'error', error: { type: 'provider.invalid-request', message: 'no such model' } });
    assert.equal(contextOf([finish('stop', 100, 5), other].join('\n'))?.overflow, null);
  });

  it('counts the compactions, by their event or by a step that holds less than half the one before', () => {
    assert.equal(contextOf([step(50000), step(12000)].join('\n'))?.compactions, 1);
    assert.equal(contextOf([step(20000), JSON.stringify({ type: 'compaction' }), step(21000)].join('\n'))?.compactions, 1);
    // the round of 2026-12-21 that read six files: four compactions, and steps that grow back after each
    const round = [12849, 38482, 2794, 19351, 19825, 46020, 10202, 14508, 15345, 30666, 45969, 8349, 14196, 29478, 44691, 6497, 14055];
    assert.deepEqual(contextOf(round.map(step).join('\n')), { peak: 46020, steps: 17, processed: 373277, compactions: 4, overflow: null, cut: false });
  });

  it('is not reported when the harness reports no steps', () => {
    assert.equal(contextOf('plain text\n{"type":"text"}'), null);
  });
});

/**
 * A Hugging Face cache as llama.cpp leaves it: the files in `blobs`, named by their hash, and a
 * snapshot that links to them by name; a file still downloading ends in `.downloadInProgress`.
 */
const hub = (name: string, files: Record<string, string>, downloading: string[] = []) => {
  const cache = path.join(temp, `hub-${name}`);
  const root = path.join(cache, 'models--org--Model-GGUF');
  const blobs = path.join(root, 'blobs');
  mkdirSync(blobs, { recursive: true });
  Object.entries(files).forEach(([file, content], at) => {
    writeFileSync(path.join(blobs, `hash${at}`), content);
    const link = path.join(root, 'snapshots', 'rev1', file);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.relative(path.dirname(link), path.join(blobs, `hash${at}`)), link);
  });
  downloading.forEach((content, at) => writeFileSync(path.join(blobs, `partial${at}.downloadInProgress`), content));
  return cache;
};

describe('the model on the disk', () => {
  const split = {
    'Q6_K_XL/Model-Q6_K_XL-00001-of-00002.gguf': 'a'.repeat(30),
    'Q6_K_XL/Model-Q6_K_XL-00002-of-00002.gguf': 'b'.repeat(20),
    'mmproj-BF16.gguf': 'c'.repeat(5),
  };

  it('is complete when every part is there, the vision projector counted', () => {
    const files = modelInCache('org/Model-GGUF', 'Q6_K_XL', hub('complete', split));
    assert.equal(files.state, 'complete');
    assert.equal(files.state === 'complete' && files.bytes, 55);
  });

  it('is missing when a part is', () => {
    const { 'Q6_K_XL/Model-Q6_K_XL-00002-of-00002.gguf': _, ...one } = split;
    assert.equal(modelInCache('org/Model-GGUF', 'Q6_K_XL', hub('one-part', one)).state, 'missing');
  });

  it('is downloading while a file ends in .downloadInProgress, and says how much is there', () => {
    const files = modelInCache('org/Model-GGUF', 'Q6_K_XL', hub('partial', { 'mmproj-BF16.gguf': 'c' }, ['x'.repeat(7), 'y'.repeat(3)]));
    assert.deepEqual(files, { state: 'downloading', bytes: 10 });
  });

  it('takes only the build asked for: Q6_K is not Q6_K_XL', () => {
    assert.equal(modelInCache('org/Model-GGUF', 'Q6_K', hub('other-build', split)).state, 'missing');
    assert.equal(modelInCache('org/Model-GGUF', 'Q6_K_XL', path.join(temp, 'no-hub')).state, 'missing');
  });
});

describe('the server', () => {
  it('starts in the background, answers, and stops', async () => {
    const config = await configWith('edit');
    assert.equal(await ping(config.server.url), null);
    const started = await startServer(config, 50);
    assert.equal(started.state, 'started');
    assert.deepEqual(await ping(config.server.url), ['qwen4-q6']);
    assert.match(await serverStatus(config), /started by delegate\.ts/);
    assert.equal((await startServer(config, 50)).state, 'running');
    assert.match(await stopServer(config), /stopped the server/);
    assert.equal(await ping(config.server.url), null);
    assert.match(readFileSync(path.join(config.stateDir, 'server.log'), 'utf8'), /loading qwen4-q6/);
  });

  it('reports a start that takes longer as still starting, not failed (a first start downloads the model)', async () => {
    const config = await configWith('edit');
    config.server.start!.args.push('3000');
    config.server.startupMinutes = 0.005;
    const result = await startServer(config, 50);
    assert.equal(result.state, 'starting');
    assert.match(result.state === 'starting' ? result.log : '', /loading/);
  });

  it('leaves running a server it did not start', async () => {
    const config = await configWith('edit');
    const other: LocalConfig = { ...config, stateDir: path.join(temp, 'someone-else') };
    await startServer(other, 50);
    after(() => stopServer(other));
    assert.match(await stopServer(config), /not started by delegate\.ts: left running/);
    assert.ok(await ping(config.server.url));
  });

  it('never stops another program, nor waits on it, when the pid of its file was given to one after a restart', async () => {
    const config = await configWith('edit');
    const stranger = spawn('sleep', ['30'], { stdio: 'ignore' });
    after(() => stranger.kill());
    mkdirSync(config.stateDir, { recursive: true });
    writeFileSync(path.join(config.stateDir, 'server.json'), JSON.stringify({ pid: stranger.pid, url: config.server.url, started: '2026-12-20T10:00:00Z' }));
    assert.equal(await stopServer(config), 'no server to stop');
    assert.equal(stranger.exitCode, null);
    assert.ok(!stranger.killed && (() => { try { process.kill(stranger.pid!, 0); return true; } catch { return false; } })(), 'the other program still runs');
    writeFileSync(path.join(config.stateDir, 'server.json'), JSON.stringify({ pid: stranger.pid, url: config.server.url, started: '2026-12-20T10:00:00Z' }));
    assert.match(await serverStatus(config), /^down at /);
    assert.equal((await startServer(config, 50)).state, 'started', 'not taken for a server still starting');
    assert.match(await stopServer(config), /stopped the server/);
  });

  it('leaves running a server working on a request, unless forced', async () => {
    const config = await configWith('edit');
    config.server.start!.args.push('0', '1', 'busy');
    await startServer(config, 50);
    assert.match(await serverStatus(config), /working on a request/);
    assert.match(await stopServer(config), /working on a request \(a round, perhaps of another session\): left running; serve stop --force/);
    assert.ok(await ping(config.server.url));
    assert.match(await stopServer(config, true), /stopped the server/);
    assert.equal(await ping(config.server.url), null);
  });

  it('says when the server sleeps, its model out of the memory', async () => {
    const config = await configWith('edit');
    config.server.start!.args.push('0', '1', 'asleep');
    await startServer(config, 50);
    after(() => stopServer(config, true));
    assert.match(await serverStatus(config), /started by delegate\.ts, pid \d+\), asleep: the model is out of the memory until the next request: qwen4-q6/);
  });

  it('does not take a server of another model for its own', async () => {
    const config = await configWith('edit');
    const other: LocalConfig = { ...config, stateDir: path.join(temp, 'another-model') };
    other.server = { ...config.server, start: { command: process.execPath, args: [fakeServer, String(new URL(config.server.url).port), 'llama3'] } };
    await startServer(other, 50);
    after(() => stopServer(other, true));
    const result = await startServer(config, 50);
    assert.equal(result.state, 'failed');
    assert.match(result.state === 'failed' ? result.message : '', /answers with llama3, not qwen4-q6/);
  });

  it('fails with the log when the server exits', async () => {
    const config = await configWith('edit');
    config.server.start = { command: process.execPath, args: ['-e', 'console.log("no such model"); process.exit(1)'] };
    const result = await startServer(config, 50);
    assert.equal(result.state, 'failed');
    assert.match(result.state === 'failed' ? result.message : '', /no such model/);
  });
});

describe('a round', () => {
  const project = () => {
    const { repo, commit } = repository(temp, `project-${Math.random().toString(36).slice(2)}`);
    commit('main', 'a.txt', 'first line\n');
    writeFileSync(path.join(repo, 'brief.md'), '# Change a.txt\n\nAdd a line and create new.txt.\n');
    return repo;
  };

  it('runs the harness on the brief, starts the server, and records the diff, new files included', async () => {
    const config = await configWith('edit');
    const repo = project();
    const result = await runRound(config, 'brief.md', 'phase1-r1', repo);
    assert.equal(result.status, 'done');
    const folder = path.join(repo, '.v2', 'delegate', 'phase1-r1');
    assert.equal(readFileSync(path.join(folder, 'status'), 'utf8'), 'done\n');
    const diff = readFileSync(path.join(folder, 'diff.patch'), 'utf8');
    assert.match(diff, /\+changed by the round/);
    assert.match(diff, /new\.txt/);
    assert.doesNotMatch(diff, /\.v2\/delegate/, 'the records are not part of the diff');
    assert.match(result.summary, /output tokens: 200/);
    assert.match(result.summary, /^tokens processed: 25,700 \(what its 2 steps read and wrote, summed\)$/m);
    assert.match(result.summary, /^context: peak 13,100 of 65,536 tokens \(20%\) in 2 steps$/m);
    assert.match(result.summary, /done: changed a\.txt/);
    assert.match(readFileSync(path.join(folder, 'output.log'), 'utf8'), /"model":"llamacpp\/qwen4-q6"/);
    assert.ok(await ping(config.server.url), 'the server was started for the round');
    assert.equal(sh(repo, 'rev-list', '--count', 'HEAD'), '1', 'a round never commits');
  });

  it('fails a round whose last step was cut at the output limit, though the harness exits 0', async () => {
    const result = await runRound(await configWith('cut'), 'brief.md', 'cut-r1', project());
    assert.equal(result.exitCode, 0);
    assert.equal(result.status, 'failed');
    assert.match(result.summary, /^status: failed \(its last step was cut at the output limit, before it finished\)$/m);
  });

  it('fails a round that changed nothing, also when an earlier round left its changes there', async () => {
    const repo = project();
    await runRound(await configWith('edit'), 'brief.md', 'r1', repo);
    const result = await runRound(await configWith('talk'), 'brief.md', 'r2', repo);
    assert.equal(result.exitCode, 0);
    assert.match(result.summary, /^status: failed \(it ended without changing any file\)$/m);
    assert.match(result.summary, /Which file do you mean\?$/);
  });

  it('keeps in the diff what a model commits in spite of its brief, and says so', async () => {
    const result = await runRound(await configWith('commit'), 'brief.md', 'r1', project());
    assert.equal(result.status, 'done');
    assert.match(result.summary, /^HEAD moved during the round/m);
    assert.match(readFileSync(path.join(result.folder, 'diff.patch'), 'utf8'), /^\+committed by the round$/m);
  });

  it('gives Claude the last words of the model, not the files opencode printed', () => {
    const line = (event: object) => JSON.stringify(event);
    const output = [
      line({ type: 'text', part: { text: 'I start.' } }),
      line({ type: 'tool_use', part: { state: { output: 'x'.repeat(200_000) } } }),
      line({ type: 'error', error: { name: 'ContextOverflowError', data: { message: 'request (68519 tokens) too large' } } }),
      line({ type: 'text', part: { text: 'Done: 8 tests pass.' } }),
    ].join('\n');
    assert.equal(lastWords(output), 'error: ContextOverflowError: request (68519 tokens) too large\nDone: 8 tests pass.');
    // opencode 2: the error at the top, and each new try of a request that failed
    const retry = (attempt: number) => line({ type: 'retry', attempt, error: { type: 'provider.transport', message: 'ECONNREFUSED' } });
    const failed = line({ type: 'error', error: { type: 'unknown', message: 'Agent not found: "v2-local"' } });
    assert.equal(lastWords([retry(2), retry(3), failed].join('\n')), 'error: provider.transport: ECONNREFUSED\nerror: unknown: Agent not found: "v2-local"');
    assert.equal(lastWords('plain\nlines\n'), 'plain\nlines');
    assert.equal(lastWords(''), '(nothing)');
    assert.ok(lastWords('y'.repeat(50_000)).length < 4_100);
  });

  it('runs opencode lean: its own agent, without the Claude skills and CLAUDE.md, for the round alone', async () => {
    const bin = path.join(temp, 'bin');
    mkdirSync(bin, { recursive: true });
    const opencode = path.join(bin, 'opencode');
    // printf, not echo: the echo of sh turns the \n of the JSON into lines
    writeFileSync(
      opencode,
      `#!/bin/sh\nprintf '%s\\n' "claude off: $OPENCODE_DISABLE_CLAUDE_CODE" "$OPENCODE_CONFIG_CONTENT" "args: $1 $2 $3 $4 $5"\n`,
      { mode: 0o755 },
    );
    const config = await configWith('edit');
    config.harness = { command: opencode, args: ['run'], models: null };
    const repo = project();
    await runRound(config, 'brief.md', 'lean-r1', repo);
    const [off, content, args] = readFileSync(path.join(repo, '.v2', 'delegate', 'lean-r1', 'output.log'), 'utf8').split('\n');
    assert.equal(off, 'claude off: 1');
    assert.equal(args, 'args: run --agent v2-local --title lean-r1');
    const agent = JSON.parse(content).agent['v2-local'];
    assert.deepEqual(agent.permission, {
      task: 'deny',
      todowrite: 'deny',
      webfetch: 'deny',
      skill: 'deny',
      read: { '*AGENTS.md': 'deny', '*CLAUDE.md': 'deny', '*.v2/*': 'deny' },
      bash: {
        '*AGENTS.md*': 'deny',
        '*CLAUDE.md*': 'deny',
        '*.v2*': 'deny',
        ...Object.fromEntries(['commit', 'push', 'reset', 'checkout', 'switch', 'restore', 'stash', 'clean'].flatMap((c) => [`git ${c}*`, `git -* ${c}*`]).map((c) => [c, 'deny'])),
      },
    });
    assert.match(JSON.parse(content).plugin[0], /^file:.*opencode-brief-only\.ts$/);
    assert.equal(agent.top_p, 0.95);
    assert.match(agent.prompt, /Nobody answers questions/);
    assert.equal(existsSync(config.opencodeFile), false, "the person's opencode is not written");
  });

  it('runs opencode 2 lean too: a server of its own, its plugin, nothing outside the project, the same half of the window', async () => {
    const opencode = fakeOpencode('2.6.6');
    const config = await configWith('edit');
    config.harness = { command: opencode, args: ['run'], models: null };
    const repo = project();
    await runRound(config, 'brief.md', 'lean-2', repo);
    const [content, args] = readFileSync(path.join(repo, '.v2', 'delegate', 'lean-2', 'output.log'), 'utf8').split('\n');
    assert.match(args, /^args: run --standalone --agent v2-local --title lean-2 /);
    const given = JSON.parse(content);
    const { permission, prompt } = given.agent['v2-local'];
    assert.match(prompt, /Nobody answers questions/);
    for (const tool of ['task', 'todowrite', 'webfetch', 'skill', 'question', 'websearch', 'execute']) assert.equal(permission[tool], 'deny', tool);
    assert.equal(permission.bash['git commit*'], 'deny');
    assert.equal(permission.bash['git -* commit*'], 'deny', 'after an option of git too');
    // opencode 2 takes the last rule that matches: all closed first, then the two folders it sends the model to
    const outside = Object.entries(permission.external_directory);
    assert.deepEqual(outside[0], ['*', 'deny']);
    assert.deepEqual(outside.slice(1).map(([folder, rule]) => [path.basename(path.dirname(folder)), rule]), [['shell', 'allow'], ['opencode', 'allow']]);
    assert.equal(given.plugin, undefined, 'a file is a plugin for opencode 1 alone');
    assert.deepEqual(given.plugins[0].options, { temperature: 1, top_p: 0.95 });
    assert.ok(existsSync(path.join(given.plugins[0].package, 'index.ts')), 'opencode 2 takes a folder');
    // opencode 2 compacts at limit.input less this: 32,768 of 65,536
    assert.deepEqual(given.compaction, { buffer: OUTPUT_LIMIT, background: false });
  });

  it('adds to what the person gives opencode 2, and asks for its own server once', () => {
    const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ plugins: ['mine'], compaction: { keep: { tokens: 9 } } }) };
    const harness = { ...DEFAULTS.harness, args: ['run', '--standalone'] };
    const lean = leanOpencode({ ...DEFAULTS, harness, opencodeFile: path.join(temp, 'none.json') }, 'x', env, '2.6.6')!;
    assert.deepEqual(lean.args, ['--agent', 'v2-local', '--title', 'x']);
    const content = JSON.parse(lean.env.OPENCODE_CONFIG_CONTENT!);
    assert.equal(content.plugins[0], 'mine');
    assert.equal(content.plugins.length, 2);
    assert.deepEqual(content.compaction, { keep: { tokens: 9 }, buffer: OUTPUT_LIMIT, background: false });
  });

  it('on opencode 2 leaves out the instructions of a folder, keeps the six tools and sends the sampling', async () => {
    const hooks: Record<string, (request: RoundRequest) => void> = {};
    await round2.setup({
      options: { temperature: 1, top_p: 0.95 },
      session: { hook: async (name, callback) => void (hooks[name] = callback) },
    });
    assert.deepEqual(Object.keys(hooks), ['context', 'compaction']);
    const brief = { role: 'user' };
    const said = { role: 'user', metadata: { source: 'automation' } };
    const added = { role: 'user', metadata: { instruction: { paths: ['/p/sub/AGENTS.md'] } } };
    const tools = Object.fromEntries(['edit', 'generate_image', 'glob', 'grep', 'opencode_session_create', 'read', 'shell', 'write'].map((name) => [name, {}]));
    for (const name of ['context', 'compaction']) {
      const request: RoundRequest = { messages: [brief, said, added], tools: { ...tools }, options: { maxTokens: 8192 } };
      hooks[name](request);
      assert.deepEqual(request.messages, [brief, said]);
      assert.deepEqual(Object.keys(request.tools!), ['edit', 'glob', 'grep', 'read', 'shell', 'write']);
      assert.deepEqual(request.options, { maxTokens: 8192, temperature: 1, topP: 0.95 });
    }
    // the summary after a request too large has no tools
    const bare: RoundRequest = { messages: [added], options: {} };
    hooks.compaction(bare);
    assert.deepEqual(bare.messages, []);
  });

  it('cuts the instructions opencode adds to a file it reads, and nothing of the file', async () => {
    const after = (await BriefOnly())['tool.execute.after'];
    const file = '<type>file</type>\n<content>\n1: a\n2: </content>\n3: <system-reminder>\n\n(End of file - total 3 lines)\n</content>';
    const added = '\n\n<system-reminder>\nInstructions from: /p/sub/AGENTS.md\nUse tabs.\n\n</system-reminder>';
    const read = { output: file + added };
    await after({ tool: 'read' }, read);
    assert.equal(read.output, file);
    const other = { output: file + added };
    await after({ tool: 'bash' }, other);
    assert.equal(other.output, file + added, 'only what the read tool adds');
  });

  it("keeps the person's own opencode settings, and their agent when the args name one", () => {
    const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ share: 'disabled', agent: { mine: { mode: 'primary' } } }) };
    const content = JSON.parse(leanOpencode(DEFAULTS, 'x', env, '1.17.18')!.env.OPENCODE_CONFIG_CONTENT!);
    assert.equal(content.share, 'disabled');
    assert.deepEqual(Object.keys(content.agent), ['mine', 'v2-local']);
    for (const args of [['run', '--agent', 'mine'], ['run', '--agent=mine']])
      assert.equal(leanOpencode({ ...DEFAULTS, harness: { ...DEFAULTS.harness, args } }, 'x', env, '1.17.18'), null);
    assert.equal(leanOpencode({ ...DEFAULTS, harness: { ...DEFAULTS.harness, command: 'aider' } }, 'x', env), null);
  });

  it('has opencode 1 send the temperature, on top of the provider the person gives', () => {
    const provider = { other: { npm: 'x' }, llamacpp: { name: 'mine', models: { 'qwen4-q6': { name: 'q' }, small: {} } } };
    const given = (version: string, env = {}) => JSON.parse(leanOpencode(DEFAULTS, 'x', env, version)!.env.OPENCODE_CONFIG_CONTENT!);
    assert.deepEqual(given('1.17.18').provider, { llamacpp: { models: { 'qwen4-q6': { temperature: true } } } });
    assert.deepEqual(given('1.17.18', { OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider }) }).provider, {
      other: { npm: 'x' },
      llamacpp: { name: 'mine', models: { 'qwen4-q6': { name: 'q', temperature: true }, small: {} } },
    });
    // the plugin sends it on opencode 2
    assert.equal(given('2.6.6').provider, undefined);
  });

  it('reports a harness that fails', async () => {
    const config = await configWith('fail');
    const result = await runRound(config, 'brief.md', 'r1', project());
    assert.equal(result.status, 'failed');
    assert.equal(result.exitCode, 3);
    assert.match(result.summary, /cannot do it/);
  });

  it('stops a round over its time limit', async () => {
    const config = await configWith('sleep', { timeoutMinutes: 0.01 });
    const result = await runRound(config, 'brief.md', 'r1', project());
    assert.equal(result.status, 'timeout');
    assert.match(result.summary, /over 0\.01 minutes/);
  });

  it('stops before the harness when the server cannot start', async () => {
    const config = await configWith('edit');
    config.server.start = null;
    const repo = project();
    const result = await runRound(config, 'brief.md', 'r1', repo);
    assert.equal(result.status, 'failed');
    assert.match(result.summary, /nothing starts it|no command starts it/);
    assert.ok(!existsSync(path.join(repo, 'new.txt')));
  });

  it('counts the output tokens a harness reports', () => {
    assert.equal(tokensOf('{"tokens":{"input":5,"output":7}}\n{"tokens":{"output":3}}'), 10);
    assert.equal(tokensOf('no json here'), null);
  });
});

describe('the projects', () => {
  const project = () => {
    const { repo, commit } = repository(temp, `enabled-${Math.random().toString(36).slice(2)}`);
    commit('main', 'a.txt', 'x\n');
    writeFileSync(path.join(repo, 'brief.md'), 'Change a.txt\n');
    return repo;
  };

  it('is off everywhere by default: a round is refused before anything is written or started', async () => {
    assert.deepEqual(DEFAULTS.projects, []);
    const config = await configWith('edit', { projects: [] });
    const repo = project();
    await assert.rejects(runRound(config, 'brief.md', 'r1', repo), /the local model is not enabled in .*enabled-/);
    assert.equal(existsSync(path.join(repo, '.v2')), false);
    assert.match(await serverStatus(config), /^down/);
    const line = (await check(config, repo)).at(-1);
    assert.equal(line?.level, 'ERR');
    assert.match(line?.fix ?? '', /^only if the person wants .*delegate\.ts enable$/);
  });

  it('is enabled and disabled one project at a time, its worktrees with it, the rest of the file kept', () => {
    const file = path.join(temp, 'projects', 'local.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ $comment: 'mine', timeoutMinutes: 20 }));
    const [mine, other] = [project(), project()];
    const tree = `${mine}-tree`;
    execFileSync('git', ['-C', mine, 'worktree', 'add', '-q', '-b', 'side', tree]);
    assert.match(setEnabled(file, tree, true), /may work in .*enabled-/);
    assert.match(setEnabled(file, mine, true), /already enabled/);
    const config = loadConfig(file);
    assert.deepEqual([mine, tree, other].map((folder) => isEnabled(config, folder)), [true, true, false]);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), ['$comment', 'timeoutMinutes', 'projects']);
    assert.match(setEnabled(file, mine, false), /no longer works in/);
    assert.equal(isEnabled(loadConfig(file), tree), false);
  });

  it('takes a folder that holds several projects, and not one whose name only starts the same', () => {
    const repo = project();
    assert.equal(isEnabled({ ...DEFAULTS, projects: [path.dirname(repo)] }, repo), true);
    assert.equal(isEnabled({ ...DEFAULTS, projects: [repo.slice(0, -2)] }, repo), false);
    const file = path.join(temp, 'above.json');
    writeFileSync(file, JSON.stringify({ projects: [path.dirname(repo)] }));
    assert.throws(() => setEnabled(file, repo, false), /is enabled through/);
  });
});

describe('check', () => {
  it('passes when everything is there, with the server down but startable', async () => {
    const config = await configWith('edit');
    const lines = await check(config, project());
    assert.deepEqual(lines.filter((line) => line.level === 'ERR'), []);
    assert.ok(lines.some((line) => /a round starts it/.test(line.text)));
  });

  it('names each missing piece and what to do', async () => {
    const config = await configWith('edit');
    config.harness = { command: 'opencode-that-is-not-there', args: [], models: null };
    config.server.start = { command: 'llama-server-that-is-not-there', args: [] };
    const lines = await check(config, temp);
    const errors = lines.filter((line) => line.level === 'ERR').map((line) => line.text);
    assert.equal(errors.length, 2);
    assert.match(errors[0], /harness opencode-that-is-not-there is not installed/);
    assert.match(errors[1], /server down, and llama-server-that-is-not-there is not installed/);
    assert.ok(lines.some((line) => line.level === 'WARN' && /git checkout/.test(line.text)));
  });

  it('says which opencode it found, and warns of one the rounds were not tried with', async () => {
    const config = await configWith('edit');
    const harnessLine = async (version: string) => {
      config.harness = { command: fakeOpencode(version), args: ['run'], models: null };
      return (await check(config, project())).find((line) => line.text.startsWith('harness'))!;
    };
    for (const version of ['1.17.18', '2.6.6']) {
      const line = await harnessLine(version);
      assert.equal(line.level, 'OK');
      assert.ok(line.text.endsWith(`opencode ${version}`));
    }
    assert.equal((await harnessLine('3.0.0')).level, 'WARN');
    assert.equal(versionOf(path.join(temp, 'no-such-program')), null);
  });

  it('lists the models of opencode 2 without leaving its server in the background', async () => {
    const config = await configWith('edit');
    for (const [version, asked] of [['1.17.18', 'models'], ['2.6.6', 'models --standalone']]) {
      config.harness = { command: fakeOpencode(version, asked), args: ['run'], models: ['models'] };
      const lines = await check(config, project());
      assert.ok(lines.some((line) => line.level === 'OK' && /sees llamacpp\/qwen4-q6$/.test(line.text)), version);
    }
  });

  it('installs the latest opencode', async () => {
    const config = await configWith('edit');
    config.harness = DEFAULTS.harness;
    const PATH = process.env.PATH;
    process.env.PATH = '/usr/bin:/bin';
    try {
      assert.match(nextStep(await check(config, temp)), /opencode\.ai\/install \| bash$/);
    } finally {
      process.env.PATH = PATH;
    }
  });

  it('finds a server answering with another model', async () => {
    const config = await configWith('edit');
    await startServer(config, 50);
    config.server.model = 'qwen4';
    const lines = await check(config, temp);
    assert.ok(lines.some((line) => line.level === 'ERR' && /not qwen4/.test(line.text)));
  });

  it('starts with node and the machine, so a session knows the computer it is on', async () => {
    const lines = await check(await configWith('edit'), project());
    assert.equal(lines[0].level, 'OK');
    assert.match(lines[0].text, /^node \d+\./);
    assert.match(lines[1].text, /^machine: .+, \d+ GB of memory/);
  });

  it('says whether the configuration is there; when it is not, next is setup', async () => {
    const config = await configWith('edit');
    const missing = await check(config, project(), path.join(temp, 'no-such', 'local.json'));
    assert.ok(missing.some((line) => line.level === 'WARN' && /local\.json is missing, the defaults apply/.test(line.text)));
    assert.equal(nextStep(missing), 'node scripts/delegate.ts setup --opencode');
    const file = path.join(temp, 'there.json');
    writeFileSync(file, '{}');
    const there = await check(config, project(), file);
    assert.ok(there.some((line) => line.level === 'OK' && line.text === `configuration: ${file}`));
    assert.equal(nextStep(there), 'nothing: a round can start');
  });

  describe('the model', () => {
    const withModel = async () => {
      const config = await configWith('edit');
      config.server.start = { command: process.execPath, args: [fakeServer, '0', 'qwen4-q6', '0', '-hf', 'org/Model-GGUF:Q6_K_XL'] };
      return config;
    };
    const inCache = async <T,>(cache: string, run: () => Promise<T>): Promise<T> => {
      const before = process.env.HF_HUB_CACHE;
      process.env.HF_HUB_CACHE = cache;
      try {
        return await run();
      } finally {
        if (before === undefined) delete process.env.HF_HUB_CACHE;
        else process.env.HF_HUB_CACHE = before;
      }
    };

    it('complete in the cache is OK, with its size', async () => {
      const cache = hub('check-complete', { 'Q6_K_XL/Model-Q6_K_XL.gguf': 'a' });
      const lines = await inCache(cache, async () => check(await withModel(), project()));
      assert.ok(lines.some((line) => line.level === 'OK' && /^model in the cache: org\/Model-GGUF:Q6_K_XL, 0\.0 GB/.test(line.text)));
      assert.equal(nextStep(lines), 'nothing: a round can start');
    });

    it('missing blocks a round, and next is the download', async () => {
      const lines = await inCache(path.join(temp, 'hub-empty'), async () => check(await withModel(), project()));
      assert.ok(lines.some((line) => line.level === 'ERR' && /^model not on this machine: org\/Model-GGUF:Q6_K_XL; the first serve start downloads it/.test(line.text)));
      assert.equal(nextStep(lines), 'node scripts/delegate.ts serve start');
    });

    it('stopped halfway is resumed by serve start', async () => {
      const cache = hub('check-partial', {}, ['x'.repeat(4)]);
      const lines = await inCache(cache, async () => check(await withModel(), project()));
      assert.ok(lines.some((line) => line.level === 'ERR' && /^model downloading, or stopped halfway/.test(line.text)));
      assert.equal(nextStep(lines), 'node scripts/delegate.ts serve start');
    });

    it('missing, with a copy on a disk: next points the server at the copy, past the ._ files of exFAT', async () => {
      const copy = path.join(temp, 'disk', 'models', 'model');
      mkdirSync(copy, { recursive: true });
      for (const name of ['._Model-Q6_K_XL-00001-of-00002.gguf', 'Model-Q6_K_XL-00001-of-00002.gguf', 'Model-Q6_K_XL-00002-of-00002.gguf', 'mmproj-BF16.gguf', 'README.txt'])
        writeFileSync(path.join(copy, name), 'x');
      const config = await withModel();
      config.server.copies = [path.join(temp, 'disk-not-connected'), copy];
      const file = path.join(temp, 'with-copy.json');
      writeFileSync(file, '{}');
      const lines = await inCache(path.join(temp, 'hub-empty'), () => check(config, project(), file));
      assert.ok(lines.some((line) => line.text === `copy of the model: ${path.join(temp, 'disk-not-connected')} (not connected)`));
      assert.ok(lines.some((line) => line.text === `copy of the model: ${copy}`));
      assert.equal(
        nextStep(lines),
        `use the copy: in ${file}, server.start.args "-m", "${copy}/Model-Q6_K_XL-00001-of-00002.gguf", "--mmproj", "${copy}/mmproj-BF16.gguf" instead of "-hf", "org/Model-GGUF:Q6_K_XL"`,
      );
    });
  });

  describe('the window', () => {
    const up = async (slots: number) => {
      const config = await configWith('edit');
      config.server.start = { command: process.execPath, args: [...config.server.start!.args, '0', String(slots)] };
      await startServer(config, 50);
      return config;
    };

    it('given to one round, and known to opencode, is OK', async () => {
      const config = await up(1);
      config.server.start!.args.push('-c', '65536');
      addToOpencode(config);
      const lines = await check(config, project());
      assert.ok(lines.some((line) => line.level === 'OK' && line.text === 'context window: 65,536 tokens of the 1,048,576 the model was trained on, one round at a time'));
      assert.ok(lines.some((line) => line.level === 'OK' && /compacts at 32,768 tokens, half the window/.test(line.text)));
      assert.equal(nextStep(lines), 'nothing: a round can start');
    });

    it('shared by several slots: next gives it to one round', async () => {
      const lines = await check(await up(4), project(), '/home/me/local.json');
      assert.ok(lines.some((line) => line.level === 'WARN' && /, shared by 4 slots$/.test(line.text)));
      const fix = lines.find((line) => /shared by/.test(line.text))?.fix;
      assert.equal(fix, 'give the window to one round: in /home/me/local.json, "-np", "1" in server.start.args, then node scripts/delegate.ts serve stop and serve start');
    });

    it('compacting later than half the window: next is setup', async () => {
      const config = await up(1);
      writeFileSync(config.opencodeFile, JSON.stringify({ provider: { llamacpp: { models: { 'qwen4-q6': { name: 'qwen4-q6', limit: { context: 65536, output: 8192 } } } } } }));
      const lines = await check(config, project());
      const line = lines.find((each) => /compacts at 57,344 tokens, not at 32,768/.test(each.text));
      assert.equal(line?.level, 'WARN');
      assert.equal(nextStep(lines), 'node scripts/delegate.ts setup --opencode');
    });

    it('llama-server holding the model while idle: next lets it sleep', async () => {
      const config = await up(1);
      addToOpencode({ ...config, server: { ...config.server, start: { command: 'x', args: ['-c', '65536'] } } });
      const llama = (...more: string[]): LocalConfig => ({ ...config, server: { ...config.server, start: { command: 'llama-server', args: ['-c', '65536', '-np', '1', ...more] } } });
      const awake = await check(llama(), project(), '/home/me/local.json');
      const line = awake.find((each) => /holds the model in memory while idle/.test(each.text));
      assert.equal(line?.level, 'WARN');
      assert.equal(line?.fix, 'let it sleep when idle: in /home/me/local.json, "--sleep-idle-seconds", "600" in server.start.args, then node scripts/delegate.ts serve stop and serve start');
      const thinks = awake.find((each) => /can think until its output limit/.test(each.text));
      assert.equal(thinks?.level, 'WARN');
      assert.match(thinks?.fix ?? '', /"--reasoning-budget", "2048"/);
      const capped = await check(llama('--reasoning-budget', '2048'), project());
      assert.ok(capped.some((each) => each.level === 'OK' && each.text === 'the model thinks up to 2,048 tokens a step, of the 8,192 it may write'));
      const sleeps = await check(llama('--sleep-idle-seconds', '600'), project());
      assert.ok(sleeps.some((each) => each.level === 'OK' && each.text === 'the server sleeps after 10 idle minutes: the model leaves the memory until the next request'));
    });

    it('unknown to opencode: a round would fail instead of compacting, and next is setup', async () => {
      const config = await up(1);
      writeFileSync(config.opencodeFile, JSON.stringify({ provider: { llamacpp: { models: { 'qwen4-q6': { name: 'qwen4-q6' } } } } }));
      const lines = await check(config, project());
      const line = lines.find((each) => /does not know the window/.test(each.text));
      assert.equal(line?.level, 'WARN');
      assert.equal(nextStep(lines), 'node scripts/delegate.ts setup --opencode');
    });
  });

  it('next follows the order of a first setup: the first line with a fix', () => {
    const lines = [
      { level: 'OK' as const, text: 'node 24', fix: 'never this' },
      { level: 'ERR' as const, text: 'harness', fix: 'install the harness' },
      { level: 'WARN' as const, text: 'configuration', fix: 'setup' },
      { level: 'ERR' as const, text: 'model', fix: 'serve start' },
    ];
    assert.equal(nextStep(lines), 'install the harness');
    assert.equal(nextStep([{ level: 'ERR', text: 'something with no command' }]), 'fix the ERR lines above');
    assert.equal(nextStep([{ level: 'WARN', text: 'not in a git checkout' }]), 'nothing: a round can start');
  });

  const project = () => {
    const { repo, commit } = repository(temp, `check-${Math.random().toString(36).slice(2)}`);
    commit('main', 'a.txt', 'x\n');
    return repo;
  };
});

describe('setup', () => {
  it('writes the configuration once, with the defaults', () => {
    const file = path.join(temp, 'setup', 'local.json');
    const first = setup(file, false);
    assert.match(first[0], /written with the defaults/);
    const written = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(written.model, DEFAULTS.model);
    assert.equal(written.stateDir, undefined, 'paths of the machine stay defaults');
    assert.match(setup(file, false)[0], /kept/);
    assert.ok(first.some((line) => /"baseURL": "http:\/\/127\.0\.0\.1:8080\/v1"/.test(line)));
  });

  it('adds the provider to an opencode given with its path too', async () => {
    const config = await configWith('edit');
    const file = path.join(config.stateDir, 'local.json');
    const harness = { command: fakeOpencode('2.6.6'), args: ['run'], models: ['models'] };
    writeFileSync(file, JSON.stringify({ harness, opencodeFile: config.opencodeFile }));
    assert.ok(setup(file, true).some((line) => line.startsWith(`${config.opencodeFile}: provider llamacpp`)));
    assert.ok(JSON.parse(readFileSync(config.opencodeFile, 'utf8')).provider.llamacpp.models['qwen4-q6']);
  });

  it('adds the provider to opencode and keeps the rest of its file', async () => {
    const config = await configWith('edit');
    writeFileSync(
      config.opencodeFile,
      JSON.stringify({ theme: 'mine', provider: { anthropic: { x: 1 }, llamacpp: { models: { other: { name: 'other' } } } } }),
    );
    addToOpencode(config);
    const file = JSON.parse(readFileSync(config.opencodeFile, 'utf8'));
    assert.equal(file.theme, 'mine');
    assert.deepEqual(file.provider.anthropic, { x: 1 });
    assert.deepEqual(Object.keys(file.provider.llamacpp.models).sort(), ['other', 'qwen4-q6']);
    assert.equal(file.provider.llamacpp.npm, '@ai-sdk/openai-compatible');
  });

  it('tells opencode the window the server is given, so it compacts instead of failing', async () => {
    // opencode compacts at input less output: half the window
    assert.deepEqual(opencodeProvider(DEFAULTS).block.models, {
      'qwen4-q6': { name: 'qwen4-q6', limit: { context: 65536, input: 32768 + OUTPUT_LIMIT, output: OUTPUT_LIMIT } },
    });
    const config = await configWith('edit');
    assert.equal(opencodeLimit(config), null, 'no file yet');
    config.server.start!.args.push('-c', '32768');
    addToOpencode(config);
    assert.deepEqual(opencodeLimit(config), { context: 32768, input: 16384 + OUTPUT_LIMIT, output: OUTPUT_LIMIT });
  });

  it('refuses a file with comments instead of losing them', async () => {
    const config = await configWith('edit');
    writeFileSync(config.opencodeFile, '{ // mine\n "theme": "x" }');
    assert.throws(() => addToOpencode(config), /not plain JSON \(comments\?\)/);
  });

  it('needs a model as <provider>/<model>', () => {
    assert.throws(() => opencodeProvider({ ...DEFAULTS, model: 'qwen4' }), /not <provider>\/<model>/);
  });
});

describe('the command line', () => {
  it('check exits 1 on a blocking problem and prints each line', async () => {
    const config = await configWith('edit');
    const file = path.join(temp, 'cli.json');
    writeFileSync(file, JSON.stringify({ harness: { command: 'not-there', models: null }, server: { url: config.server.url, start: null } }));
    let out = '';
    let status = 0;
    try {
      execFileSync(process.execPath, [path.join(import.meta.dirname, 'delegate.ts'), 'check', `--config=${file}`], {
        cwd: temp,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      status = (error as { status: number }).status;
      out = (error as { stdout: string }).stdout;
    }
    assert.equal(status, 1);
    assert.match(out, /^ERR  harness not-there is not installed/m);
    assert.match(out, new RegExp(`^OK   configuration: ${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    assert.match(out, /^next: fix the ERR lines above$/m);
  });
});
