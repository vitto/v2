# The local executor

`agent-route` can send a piece of work to a model that runs on your own computer: Claude plans it, writes the briefs and reviews every round, the local model writes the code. It costs nothing per use, and what the local model reads is sent nowhere; Claude still reads the plan's files and the diff of every round, as in any session. This page is for the person who turns it on: what it is, how to set it up on a Mac, and what a round may do. What Claude does with it is step 7 of the [`agent-route`](../skills/agent-route/SKILL.md) skill.

It is opt-in. Without it, `agent-route` works as before and never mentions it.

## The roles

| Word | What it is | Here |
| --- | --- | --- |
| **Orchestrator** | the model that plans, writes the briefs and reviews | Claude, in your session |
| **Executor** | the model that writes the code | Qwen4-35B-A3B, on your Mac |
| **Harness** | the program that gives the executor its tools (read and write files, search, run commands) | opencode |
| **Server** | the program that holds the model in memory and answers the harness | llama.cpp's `llama-server` |
| **Headless** | the harness run without an interface: it gets the brief, works, and exits | `opencode run`, started by `scripts/delegate.ts` |

A **round** is one brief carried out by the executor. It never commits: its diff waits for Claude's review.

## On and off

The model is off in every project until you turn it on in the one you have open, by saying so to Claude:

- **"accendi qwen"** checks the machine, enables the model in this project (`enable`) and starts the server (`serve start`). "fallo in locale" and "usa qwen qui" do the same.
- **"spegni qwen"** stops the server (`serve stop`) and disables the project (`disable`).

A project is its repository, with all its worktrees. A round in a project where the model is off is refused by the script before it writes or starts anything, whoever asks for it, so the work of a project that must stay on Claude cannot end up on the local model.

## Setting up a Mac

What it takes: a Mac with Apple silicon and 48 GB of memory, the only size tried; [Homebrew](https://brew.sh); 53.1 GB free on the disk for the model, and some to spare.

The easy way is to say "prepara il modello locale" to Claude in a session with v2: it runs the check below, says what each step does and asks before each one.

By hand, the script is in the folder of the plugin: a clone of this repository, or where Claude Code installed it (`~/.claude/plugins/cache/v2/v2/<version>`). Run it from the project the model will work in, since `enable` acts on the folder you are in:

```bash
node <folder of the plugin>/scripts/delegate.ts check
```

Node 24 comes first, because the check itself runs on it: `brew install node` when `node --version` is missing or older.

The check says where the machine stands, and its last line, `next:`, is the one command that moves it forward. Run that command, then the check again, until it says `next: nothing: a round can start`. Where `next:` says `node scripts/delegate.ts`, use the same path as above. On a new Mac it leads through these, in this order:

| `next:` | What it does |
| --- | --- |
| the installer of opencode | installs the harness. Both opencode 1 and opencode 2 work: see [The version of opencode](#the-version-of-opencode) |
| `brew install llama.cpp` | installs `llama-server` |
| `setup --opencode` | writes `~/.config/v2/local.json`, the configuration of this machine, with the defaults; and adds the model to `~/.config/opencode/opencode.json` as the provider `llamacpp`, with its window, keeping everything else in the file. A file with comments is refused, not rewritten: the command prints what to add by hand |
| `serve start` | starts the server. The first time it downloads the model, 53.1 GB |
| `enable` | lets the model work in this project. The check says "only if the person wants": it is your choice, not a step of the setup |

**The first download** takes hours on a slow line: about three and a half at 4 MB/s. After 10 minutes `serve start` returns with `still starting`, which is not an error: the download goes on in the background. `serve status` says when the server is up, and names the log to look at until then. Keep the Mac awake meanwhile, for example with `caffeinate -i -w <pid>`, with the pid `serve start` printed. Stopped halfway, it is resumed by a new `serve start`; the files ending in `.downloadInProgress` in the cache are its progress, so leave them there.

## What the model gets

The brief, and nothing else. Not your `CLAUDE.md` or `AGENTS.md`, not the project's, no Claude skill, not the plan, not the rounds before. Those are instructions for Claude, and a weaker model follows them badly, or follows the wrong ones; on the maintainer's Mac they also took 5,000 tokens of its window before it started. Claude has read them, and puts in the brief the few that count for that phase.

`delegate.ts` does it for the round alone, and writes nothing in your opencode:

- an agent of its own, `v2-local`, with a short prompt and six tools: read, write, edit, two to search, one to run commands;
- your Claude files and the project's configuration of opencode turned off with two variables of its environment (`OPENCODE_DISABLE_CLAUDE_CODE`, `OPENCODE_DISABLE_PROJECT_CONFIG`);
- a small plugin that cuts the `AGENTS.md` opencode adds when the model reads a file in the same folder, since no setting turns that off: `scripts/lib/opencode-brief-only.ts` for opencode 1, `scripts/lib/opencode-2-round/` for opencode 2;
- permissions that keep the model from opening `AGENTS.md`, `CLAUDE.md` and `.v2/`, where the plan and the rounds are.

A round starts at about 3,500 tokens this way, instead of 12,500. If you give opencode an `--agent` of yours in `harness.args`, all of this is off and that agent is used as it is.

## The permissions

Nobody is there to answer a headless run, so opencode refuses by itself whatever its permissions say to ask. opencode 1 also ends the round there; opencode 2 tells the model and goes on. What a round needs must be allowed, and in opencode's defaults it is:

| Permission | In a round |
| --- | --- |
| `read`, `edit` (which covers writing), `glob`, `grep`, `bash` | allowed, by opencode's defaults |
| `.env` files | asked by opencode's defaults, so refused |
| files outside the project (`external_directory`) | opencode 1 asks, so they are refused, those a command names included. opencode 2 allows them by default, so `v2-local` denies them to the tools that read, write and search, except in the two folders where opencode keeps long outputs and temporary files |
| `git commit`, `push`, `reset`, `checkout`, `switch`, `restore`, `stash`, `clean`, also after an option of git (`git -c … commit`) | denied by `v2-local`: the history and the changes waiting for review are Claude's |
| subagents, to-do lists, the web, skills, and on opencode 2 questions and `execute` | denied by `v2-local`: they are Claude's part, or of no use to a round |

- If your own `opencode.json` sets `edit` or `bash` to `ask`, a round cannot write or run its check: allow them there.
- Do not add `--auto` to `harness.args`: it approves everything that is asked, the files outside the project included.
- Nothing stops a model that repeats the same call, one step after the other: six identical reads went through on both versions. The time limit does.
- This is not a sandbox. A command the model runs, such as the tests, can do what your user can; on opencode 2 a plain `cat` or `echo >` on a file outside the project goes through too. That is why a brief never carries a secret and every round is read before it is kept.

## The version of opencode

The script asks opencode for its version at each round, and gives it what that version needs. Compared on 2026-12-22 against a stand-in server that records the requests, with 1.17.18 and 2.6.6. One round with the model was then run on 2.6.6, on the maintainer's Mac: two functions with their tests, right at the first try, in 1m 47s and 7,784 tokens at the peak. A round that compacts has not been run with the model there.

| | opencode 1 | opencode 2 |
| --- | --- | --- |
| Where a round runs | in its own process | in a server of its own (`--standalone`), which ends with it. Without it, opencode 2 uses the server it keeps in the background, which does not know the agent of the round |
| The tools and the brief | the same six tools, the brief alone | the same, through the plugin |
| Compaction | at half the window, from `limit` | at the same point, from `compaction.buffer`: by itself opencode 2 keeps 16,000 tokens free and would compact at about 25,000 |
| Sampling (`temperature`, `top_p`) | both are sent, from the agent; the model is declared to take a temperature, or opencode 1 leaves it out | both are sent, by the plugin |
| A request larger than the window | an error in the summary | when it can, opencode 2 compacts and goes on, and only the smaller step after it shows |

The check says the version it found, and warns of one after 2, which has not been tried.

## The limits of a round

| Limit | Value | Why |
| --- | --- | --- |
| Window | 65,536 tokens, all to one round (`-c 65536 -np 1`) | what the model can hold at once. It was trained on far more; 64k is what this setup gives it |
| Compaction | at 32,768 tokens, half the window | opencode decides after a step, before the files that step read are added, and one read can add 25,000. Compacting near 87%, a round overflowed the window and ended on a question |
| Thinking | 2,048 tokens a step (`--reasoning-budget 2048`), of the 8,192 a step may write | what the model thinks counts in what it may write. Without the cap, a round on two small functions thought through all 8,192 and was cut before a line of code; with it, the same task passed its 8 tests |
| Time | 45 minutes (`timeoutMinutes`) | a round that loops is stopped |
| Idle server | asleep after 10 minutes (`--sleep-idle-seconds 600`) | the model leaves the memory by itself when the server is forgotten up, and comes back at the next request, in seconds. 10 minutes outlast a review |

Claude sizes each phase to stay under half the window. The check says the values in force, and its `next:` corrects the ones that are missing.

## What a round leaves

In `.v2/delegate/<round>/`, in the project: `brief.md`, `status`, `diff.patch` with the new files, `diffstat.txt`, `output.log` with everything the harness printed, and `summary.txt`. `.v2/delegate/` goes in the project's `.gitignore`.

The summary is what Claude reads after each round, so it is short: the status, the time, the tokens, the peak of the context, the files changed, the errors and the last words of the model, 4,000 characters of them at most. The files the model read stay in `output.log`.

The status is one of three:

- **`done`**: it ended by itself and changed files. It does not mean the work is right: that is the review.
- **`failed`**: the harness ended with an error; or its last step was cut at the output limit, the work left halfway; or it changed no file, because it asked a question or wrote the code in its answer; or the server did not start, or is still downloading the model. In the second and the third case opencode says all went well: the script does not take its word.
- **`timeout`**: over the time limit, and stopped.

## The memory and the speed

Measured on the maintainer's MacBook Pro, M4 Pro with 48 GB, with the 6-bit build (`UD-Q6_K_XL`):

| | |
| --- | --- |
| Writing | about 43 tokens a second |
| Reading | about 600 tokens a second |
| Memory of the server, awake | 31.5 GB |
| Memory of the server, asleep | 0.3 GB |
| Awake again | about 4 seconds |
| A task of two functions with 8 tests | 2m 51s, one run |

The memory is less than the 53.1 GB on the disk because a large table of the model is read from the disk when needed ([Unsloth's guide](https://unsloth.ai/docs/models/qwen4)). With other programs open on 48 GB, say "spegni qwen" when you are done rather than waiting for the sleep.

Smaller builds exist for smaller Macs, and none has been tried here. The 4-bit one, `UD-Q4_K_XL`, is 36.2 GB to download and by Unsloth's figures about 25 GB in memory. The build is the part after the colon in `-hf`, in `server.start.args`.

## A copy of the model on another disk

A copy spares the download on another Mac, or after the cache is emptied.

1. Copy the files, not the folder of the cache: in the cache the names are links to the real files, and a disk formatted as exFAT has no links. All in one folder, the vision file (`mmproj`) included:

   ```bash
   mkdir -p /Volumes/<disk>/models/qwen4-q6
   find -L ~/.cache/huggingface/hub/models--unsloth--Qwen4-35B-A3B-GGUF/snapshots -name '*.gguf' -exec cp -L {} /Volumes/<disk>/models/qwen4-q6/ \;
   ```

2. List the folder in `~/.config/v2/local.json`: `"copies": ["/Volumes/<disk>/models/qwen4-q6"]` under `server`.

From then on the check names the copy, and says when its disk is not connected. When the model is not in the cache and the copy is there, `next:` does not download again: it gives the `-m` and `--mmproj` to write in `server.start.args` in place of `-hf`. The server then reads the model from that disk, which has to stay connected.

## Another server, Ollama included

Any server that answers the OpenAI API (`GET <url>/v1/models`) can take the place of `llama-server`. You start it yourself, and tell the configuration where it is, in `~/.config/v2/local.json`:

```json
{
  "model": "ollama/<name>",
  "server": { "url": "http://127.0.0.1:11434", "model": "<name>", "start": null }
}
```

`<name>` is the model as the server calls it. Then `setup --opencode` adds the provider, and the check says whether the server answers and has the model. This was tried with a stand-in server, not with Ollama. What changes:

- **Ollama cannot pull this build.** The 6-bit build comes in two files, and so does the 4-bit one; Ollama refuses a model in parts and says to download them and merge them with `ollama create` ([ollama#5245](https://github.com/ollama/ollama/issues/5245), read on 2026-12-22). That is why llama.cpp is the default.
- **The window is yours to set, in both places.** The script reads it from `llama-server` or from its `-c`; with neither, opencode does not know it, and a round that fills it fails instead of compacting. Set it in the server, then give the model its `limit` in `opencode.json`: for 64k, `"limit": { "context": 65536, "input": 40960, "output": 8192 }`.
- The cap on the thinking and the sleep are flags of `llama-server`. The check says nothing about them for another server.

## How much the model thinks

Qwen4 has four levels: `xhigh`, `high` (the default), `low` and `off`. The setup leaves the default and caps it, as above: a lower level alone did not stop a round from thinking until it was cut. Qwen's own page warns that in long agentic work a lower level can cost more, in failures and retries.

To change it, add the level to `server.start.args` in `~/.config/v2/local.json`, then `serve stop` and `serve start`:

```json
"--reasoning-effort", "low"
```

opencode can send it too: with `"options": { "reasoningEffort": "low" }` on the model in `opencode.json`, opencode 1.17.18 and 2.6.6 put `reasoning_effort` in each request. But `setup --opencode` writes the model again, and that option is lost. Not measured yet: what each level changes in the quality and the time of a round.
