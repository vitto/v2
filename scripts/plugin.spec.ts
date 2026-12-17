/*
  The plugin as it ships, so that CI fails on it before a merge: every skill's frontmatter parses
  (a SKILL.md whose YAML does not parse loads with empty metadata and nothing says so, as
  skills/map/SKILL.md would have before 4cc9f4d), its name is its folder, it has a description; the
  manifests are JSON, and the marketplace lists the plugin of this folder. `npm run validate`
  (`claude plugin validate .`) checks more, by hand: CI installs nothing, and the Claude Code CLI
  would be a download of hundreds of MB on every run.
*/
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DOMAINS } from './lib/epic.ts';
import { frontmatter } from './lib/frontmatter.ts';

const root = path.join(import.meta.dirname, '..');

/** The longest description a skill in the listing may have: what it does, when, the words that call it (#67). */
const DESCRIPTION = 300;

const skills = readdirSync(path.join(root, 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

describe('the skills', () => {
  it('are there', () => assert.ok(skills.length > 0, 'no folder in skills/'));

  for (const name of skills) {
    it(`${name}: the frontmatter parses, its name is its folder, it has a description`, () => {
      const file = path.join('skills', name, 'SKILL.md');
      let fields: Record<string, string>;
      try {
        fields = frontmatter(readFileSync(path.join(root, file), 'utf8'));
      } catch (error) {
        // the file and the line, as an editor opens them: skills/x/SKILL.md:3
        throw new Error(`${file}:${(error as Error).message.replace(/^line /, '')}`);
      }
      assert.equal(fields.name, name, `${file}: the name is not the folder`);
      assert.ok(fields.description?.trim(), `${file}: no description`);
      // #67: Claude Code lists every skill's description in each session within a budget of 1% of
      // the context window, shared with every plugin enabled, and drops the descriptions of the
      // skills used least when it does not fit (https://code.claude.com/docs/en/skills.md, "Skill
      // descriptions are cut short"); on 2026-11-27 share-linkedin and work-test were listed by
      // name only. A skill only the person launches is out of the listing, so out of the limit.
      if (fields['disable-model-invocation'] !== 'true')
        assert.ok(
          fields.description.length <= DESCRIPTION,
          `${file}: the description is ${fields.description.length} characters, over ${DESCRIPTION}: what the skill does, when to use it and the words that call it; the rest goes in the body`,
        );
    });

    // the person asked on 2026-11-24 to see where the answer of every skill starts
    it(`${name}: opens its answer with a horizontal rule`, () => {
      const text = readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8');
      assert.match(
        text,
        /^Where the answer starts: put a horizontal rule \(`---` on a line of its own, with an empty line$/m,
        `skills/${name}/SKILL.md: no rule on the horizontal rule above the answer`,
      );
    });

    // a skill reads the docs it cites at run time: a renamed or missing file fails there, silently;
    // its own files too, as the jobs of work (#69) beside its SKILL.md, each read only when it runs
    it(`${name}: every file of the plugin it cites exists`, () => {
      const folder = path.join(root, 'skills', name);
      for (const own of readdirSync(folder).filter((file) => file.endsWith('.md'))) {
        const text = readFileSync(path.join(folder, own), 'utf8');
        const cited = [
          ...[...text.matchAll(/\.\.\/[\w./-]+\.md/g)].map((match) => match[0]),
          ...[...text.matchAll(/\]\(([\w.-]+\.md)\)/g)].map((match) => match[1]),
        ];
        for (const file of cited)
          assert.ok(existsSync(path.join(folder, file)), `skills/${name}/${own} cites ${file}, which does not exist`);
      }
    });
  }

  // #51: a build that went on with the guides alone, the design system's tools not loaded, made by
  // hand what the design system had; every design skill now checks its tools, and DS1 checks the build
  it('the design skills find the design system and its tools as docs/design-system.md says', () => {
    for (const name of ['design-build', 'design-audit', 'design-reframe', 'design-interview']) {
      const text = readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8');
      assert.match(text, /`\.\.\/\.\.\/docs\/design-system\.md`/, `skills/${name}/SKILL.md does not cite it`);
      assert.match(text, /never silently|Never fall back to the guides silently/, `skills/${name}/SKILL.md may fall back silently`);
    }
    for (const name of ['design-build', 'design-audit']) {
      const text = readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8');
      assert.match(text, /\bDS1\b/, `skills/${name}/SKILL.md does not run DS1`);
    }
    const doc = readFileSync(path.join(root, 'docs', 'design-system.md'), 'utf8');
    assert.match(doc, /^\*\*DS1\*\* · must · code\./m, 'docs/design-system.md does not define DS1 as a must, code check');
  });

  // #90: a view built whole and reviewed at the end showed one cause, a missing layout, in all 129
  // screenshots of its review, found again and again instead of once; design-build now builds piece
  // by piece by default, in block only when all a piece uses is proven, and asks with each piece
  it('design-build builds piece by piece by default, and nothing keeps the questions of a build for the end', () => {
    const skill = readFileSync(path.join(root, 'skills', 'design-build', 'SKILL.md'), 'utf8');
    assert.match(skill, /^\*\*Piece by piece is the default\.\*\*/m, 'skills/design-build/SKILL.md: piece by piece is not the default');
    assert.match(skill, /unknown never falls through to block/, 'skills/design-build/SKILL.md: an unknown item may fall through to block');
    for (const file of ['skills/design-build/SKILL.md', 'docs/decisions-log.md', 'principles/README.md']) {
      const text = readFileSync(path.join(root, file), 'utf8');
      assert.doesNotMatch(
        text,
        /never one by one while building|never mid-flow|asked at the end with the others/,
        `${file} keeps the questions of a build for the end`,
      );
    }
    const doc = readFileSync(path.join(root, 'docs', 'design-system.md'), 'utf8');
    assert.match(doc, /^## 5\. How settled an item is$/m, 'docs/design-system.md: no step 5, which design-build cites for the block mode');
  });

  // #92: the questions came in waves, many decisions in one long message; decide asks one at a
  // time, a card then a form, applies nothing before the yes of its summary, and a merge chosen in
  // it is an approval only when its option names the pull request alone, as rule 1 says
  it('decide asks one decision per dialog, applies nothing before the yes, and merges as rule 1 says', () => {
    const skill = readFileSync(path.join(root, 'skills', 'decide', 'SKILL.md'), 'utf8');
    assert.match(skill, /^- \*\*One decision per dialog\*\*, never two\./m, 'skills/decide/SKILL.md: more than one decision per dialog');
    assert.match(skill, /^- \*\*Nothing applied yet\*\*/m, 'skills/decide/SKILL.md: an answer may be applied before the summary');
    assert.match(skill, /^## 5\. The summary, then one yes$/m, 'skills/decide/SKILL.md: no summary with one yes');
    assert.match(skill, /names that pull request alone/, 'skills/decide/SKILL.md: a merge option that may name more than one pull request');
    assert.match(skill, /^When a decision waits for me, apply the v2 `decide` skill/m, 'skills/decide/SKILL.md: no line for the start hook');
    const governance = readFileSync(path.join(root, 'GOVERNANCE.md'), 'utf8');
    assert.match(governance, /`\/v2:decide`, is their approval of that merge/, 'GOVERNANCE.md rule 1 does not take the option of /v2:decide');
    const merge = readFileSync(path.join(root, 'skills', 'work', 'merge.md'), 'utf8');
    assert.match(merge, /the queue of `\/v2:decide` naming it alone/, 'skills/work/merge.md does not take the option of /v2:decide');
  });
});

// #94: the line that calls decide and agent-route was offered once per machine, for the person's
// global instructions, and lost on every cloud session, whose machine is new each time; the start
// hook of the plugin says it in every session, the same line the skill shows, and no skill offers it
describe('the start hook', () => {
  const hooks = JSON.parse(readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  const start = hooks.hooks?.SessionStart;

  it('runs on every start: no matcher, so a resume, a /clear and a compaction get it too', () => {
    assert.ok(Array.isArray(start) && start.length === 1, 'hooks/hooks.json: no SessionStart hook, or more than one');
    assert.equal(start[0].matcher, undefined, 'hooks/hooks.json: a matcher leaves some starts without the lines');
    assert.equal(start[0].hooks?.length, 1, 'hooks/hooks.json: the SessionStart hook runs more than one command');
    assert.equal(start[0].hooks[0].type, 'command');
  });

  const said = (): string =>
    execFileSync('sh', ['-c', start[0].hooks[0].command], {
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PLUGIN_ROOT: root },
    });

  for (const [skill, step] of [
    ['decide', '7'],
    ['agent-route', '6'],
  ]) {
    it(`says the line of ${skill}, as its step ${step} writes it, which offers nothing`, () => {
      const text = readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8');
      const section = text.split(new RegExp(`^## ${step}\\. Every session$`, 'm'))[1]?.split(/^## /m)[0];
      assert.ok(section, `skills/${skill}/SKILL.md: no step ${step}, "Every session"`);
      const line = /```markdown\n(.+)\n```/.exec(section)?.[1];
      assert.ok(line, `skills/${skill}/SKILL.md, step ${step}: no line in a markdown block`);
      assert.ok(said().split('\n').includes(`- ${line}`), `hooks/session-start.md does not say the line of ${skill}`);
      assert.doesNotMatch(text, /Once per machine|the offer is the last decision|offer to add this one/, `skills/${skill}/SKILL.md still offers the line`);
    });
  }
});

describe('the manifests', () => {
  const read = (file: string) => JSON.parse(readFileSync(path.join(root, '.claude-plugin', file), 'utf8'));
  const plugin = read('plugin.json');

  it('plugin.json has a name and a version x.y.z', () => {
    assert.match(plugin.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  });

  it('marketplace.json lists the plugin of this folder', () => {
    const entry = read('marketplace.json').plugins?.find((p: { name: string }) => p.name === plugin.name);
    assert.ok(entry, `marketplace.json does not list ${plugin.name}`);
    assert.equal(entry.source, './');
  });
});

// the script prints the legend of the domains, the skill says when each applies: one list, in
// one order, since the first that applies wins (2026-11-26)
describe('work: the domains of its status', () => {
  it('the table of the skill is DOMAINS, in its order', () => {
    const text = readFileSync(path.join(root, 'skills', 'work', 'status.md'), 'utf8');
    const section = text.split(/^### The domain$/m)[1]?.split(/^#{2,3} /m)[0] ?? '';
    const names = [...section.matchAll(/^\| ([a-z]+) \| /gm)].map((match) => match[1]);
    assert.deepEqual(
      names,
      DOMAINS.map((domain) => domain.name),
      'skills/work/status.md, "The domain": the table and scripts/lib/epic.ts DOMAINS differ',
    );
  });
});
