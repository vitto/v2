/*
  isMain through a symbolic link (#97): a plugin installed from a folder that is a link runs its
  scripts through the link, and a script that does not know it is the main one only defines its
  functions and exits 0, with nothing printed.
*/
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const scripts = path.join(import.meta.dirname, '..');
const temp = mkdtempSync(path.join(tmpdir(), 'v2-args-'));
after(() => rmSync(temp, { recursive: true, force: true }));

const node = (file: string) => spawnSync('node', [file], { encoding: 'utf8' });

describe('isMain', () => {
  // a script that says whether it is the main one, and a module that imports it
  const real = path.join(temp, 'real');
  const link = path.join(temp, 'link');
  const args = pathToFileURL(path.join(scripts, 'lib', 'args.ts')).href;
  mkdirSync(real);
  writeFileSync(
    path.join(real, 'main.ts'),
    `import { isMain } from '${args}';\nconsole.log(isMain(import.meta.url));\n`,
  );
  writeFileSync(path.join(real, 'other.ts'), `import './main.ts';\n`);
  symlinkSync(real, link);

  it('is true for the script node runs, by its real path or through a link to its folder', () => {
    assert.equal(node(path.join(real, 'main.ts')).stdout.trim(), 'true');
    assert.equal(node(path.join(link, 'main.ts')).stdout.trim(), 'true');
  });

  it('is false for a module the script imports', () => {
    assert.equal(node(path.join(link, 'other.ts')).stdout.trim(), 'false');
  });

  it('lets a script of v2 run through a link to the folder of the scripts', () => {
    const linked = path.join(temp, 'scripts');
    symlinkSync(scripts, linked);
    // decisions.ts without a command prints its usage and exits 2; before #97 it printed nothing
    const run = node(path.join(linked, 'decisions.ts'));
    assert.equal(run.status, 2);
    assert.match(run.stdout + run.stderr, /Usage: decisions\.ts/);
  });
});
