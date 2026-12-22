/*
  A plugin of opencode, given by scripts/delegate.ts to the rounds of the local model alone.

  When the model reads a file, opencode adds to the answer the AGENTS.md it finds in the folders
  between that file and the root of the project, and no setting of opencode 1.17 turns that off.
  The model of a round follows its brief and nothing else (Claude read the project's instructions
  and put in the brief the ones that count), so the addition is cut before it reaches the model.

  opencode runs every export of this file as a plugin: it has one.
*/

/** What opencode puts after the content of a file; the lines of the file are numbered, so they never start like this. */
const ADDED = /(\n<\/content>)\s*<system-reminder>\s*Instructions from: [\s\S]*$/;

export const BriefOnly = async () => ({
  'tool.execute.after': async (input: { tool: string }, output: { output?: unknown }): Promise<void> => {
    if (input.tool === 'read' && typeof output.output === 'string') output.output = output.output.replace(ADDED, '$1');
  },
});
