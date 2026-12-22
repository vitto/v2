/*
  The plugin of the rounds of the local model on opencode 2, given to them alone by
  scripts/delegate.ts. opencode 1 takes scripts/lib/opencode-brief-only.ts: the two versions load
  plugins of another shape, and opencode 2 takes a folder, not a file (tried with 2.6.6, #110).

  It does before each request what no setting of opencode 2 does:

  - the AGENTS.md of the folder of a file the model reads comes as a message of its own, marked
    with where it comes from: it is left out, so the model follows its brief and nothing else;
  - the tools are the six that write code. A permission takes a tool away, but the one that takes
    away `execute` puts in its place, one by one, the twenty it held (images, sessions, schedules);
  - the sampling of the configuration, which opencode 2 does not send from the agent.
*/

/** What the plugin reads and changes of a request, of the round or of a compaction. */
export interface RoundRequest {
  messages: { metadata?: Record<string, unknown> }[];
  tools?: Record<string, unknown>;
  options: Record<string, unknown>;
}

export interface PluginContext {
  /** The sampling, given with the plugin in the configuration of the round. */
  options: { temperature?: number; top_p?: number };
  session: { hook: (name: 'context' | 'compaction', callback: (request: RoundRequest) => void) => Promise<unknown> };
}

const TOOLS = ['read', 'write', 'edit', 'glob', 'grep', 'shell'];

export default {
  id: 'v2-local-round',
  setup: async ({ options, session }: PluginContext): Promise<void> => {
    const trim = (request: RoundRequest): void => {
      request.messages = request.messages.filter((message) => message.metadata?.instruction === undefined);
      for (const name of Object.keys(request.tools ?? {})) if (!TOOLS.includes(name)) delete request.tools![name];
      if (options.temperature !== undefined) request.options.temperature = options.temperature;
      if (options.top_p !== undefined) request.options.topP = options.top_p;
    };
    await session.hook('context', trim);
    // the same request with one more message: trimmed the same, the server reuses what it has read
    await session.hook('compaction', trim);
  },
};
