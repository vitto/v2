import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { facts, planIssue } from './lib/fixtures.ts';
import { repository, sh, tempDir } from './lib/testing.ts';
import { factsOf, localWork } from './plan.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const PLAN = path.join(here, 'plan.ts');
// realpath: git answers /private/var where the temporary folder of macOS says /var
const temp = realpathSync(tempDir('plan'));

const saved = path.join(temp, 'facts.json');
writeFileSync(saved, JSON.stringify(facts({ planNumber: 50, plan: planIssue('Updated 2026-11-30.\n') })));

describe('plan.ts --facts', () => {
  it('prints the report from facts saved earlier, with no GitHub and no git', () => {
    const run = spawnSync(process.execPath, [PLAN, `--facts=${saved}`], { cwd: temp, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^## The plan of `o\/r`$/m);
    assert.match(run.stdout, /\*\*Next action\*\*/);
  });

  it('says what is wrong with a file that is not there', () => {
    const run = spawnSync(process.execPath, [PLAN, '--facts=missing.json'], { cwd: temp, encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /ENOENT|no such file/);
  });

  it('reads them through factsOf', () => {
    assert.equal(factsOf(temp, [`--facts=${saved}`]).facts.plan?.number, 50);
  });
});

describe('localWork', () => {
  it('finds the branches with commits no remote holds, the files they touch and the branch they were made from', () => {
    const { repo, commit } = repository(temp, 'local');
    commit('main', 'readme.md', 'x\n');
    sh(repo, 'push', '--quiet', 'origin', 'main');
    sh(repo, 'checkout', '--quiet', '-b', '20-kit-3');
    commit('20-kit-3', 'tokens.json', '{}\n');
    sh(repo, 'push', '--quiet', 'origin', '20-kit-3');
    sh(repo, 'checkout', '--quiet', '-b', '20-studio-wash');
    commit('20-studio-wash', 'wash.ts', 'a\n');
    commit('20-studio-wash', 'band.ts', 'b\n');
    sh(repo, 'checkout', '--quiet', '-b', '20-preview');
    commit('20-preview', 'merged.ts', 'c\n');
    sh(repo, 'checkout', '--quiet', 'main');
    sh(repo, 'fetch', '--quiet', 'origin');

    const local = localWork(repo, 'main', ['20-kit-3']);
    assert.deepEqual(
      local.map((l) => [l.branch, l.commits, [...l.files].sort(), l.nearest, l.dir]),
      [['20-studio-wash', 2, ['band.ts', 'wash.ts'], '20-kit-3', null]],
      'the local preview is never pushed by design, and a branch pushed holds nothing only here',
    );
  });
});
