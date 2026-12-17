import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GRAPHQL_REFUSED } from './fakegh.ts';
import { notFound, refused, repoOf, repoOfRemotes, repoOfUrl } from './run.ts';
import { repository, sh, tempDir } from './testing.ts';

const temp = tempDir('run');

describe('repoOfUrl', () => {
  it('reads owner and name from every form of remote gh reads, a proxy of a cloud session included', () => {
    const repo = { owner: 'vitto', name: 'v2' };
    for (const url of [
      'https://github.com/vitto/v2',
      'https://github.com/vitto/v2.git',
      'https://github.com/vitto/v2/',
      'git@github.com:vitto/v2.git',
      'ssh://git@github.com/vitto/v2.git',
      'http://local_proxy@127.0.0.1:41234/git/vitto/v2',
    ])
      assert.deepEqual(repoOfUrl(url), repo, url);
    for (const path of ['/tmp/v2-origin.git', '/home/user/work/origin.git', '../origin', 'file:///home/user/work/origin.git'])
      assert.equal(repoOfUrl(path), null, `${path}: a folder on the disk names no repository on GitHub`);
  });
});

describe('repoOfRemotes', () => {
  it('takes the remote gh would take, without asking GitHub: set-default, then upstream, github, origin', () => {
    const { repo } = repository(temp, 'remotes');
    sh(repo, 'remote', 'set-url', 'origin', 'https://github.com/me/fork.git');
    assert.deepEqual(repoOfRemotes(repo), { owner: 'me', name: 'fork' });
    sh(repo, 'remote', 'add', 'upstream', 'git@github.com:them/main.git');
    assert.deepEqual(repoOfRemotes(repo), { owner: 'them', name: 'main' });
    sh(repo, 'config', 'remote.origin.gh-resolved', 'base');
    assert.deepEqual(repoOfRemotes(repo), { owner: 'me', name: 'fork' }, 'gh repo set-default chose origin');
    sh(repo, 'config', 'remote.origin.gh-resolved', 'other/chosen');
    assert.deepEqual(repoOfRemotes(repo), { owner: 'other', name: 'chosen' });
    assert.deepEqual(repoOf('a/b', repo), { owner: 'a', name: 'b' }, '--repo wins');
  });

  it('says how to name the repository when no remote names one', () => {
    assert.equal(repoOfRemotes(temp), null);
    const { repo } = repository(temp, 'local-origin');
    assert.equal(repoOfRemotes(repo), null, 'its origin is a folder on the disk');
    assert.throws(() => repoOf(undefined, temp), /pass --repo=<owner\/name>/);
  });
});

describe('refused and notFound', () => {
  const failure = (stderr: string, stdout = '') => Object.assign(new Error('Command failed: gh api graphql'), { stderr, stdout });

  it('tells the refusal of a cloud session from any other failure (#96)', () => {
    assert.ok(refused(failure(`gh: ${GRAPHQL_REFUSED} (HTTP 403)`, JSON.stringify({ message: GRAPHQL_REFUSED }))));
    assert.ok(refused(failure('gh: Resource not accessible by integration (HTTP 403)')));
    assert.equal(refused(failure('gh: API rate limit exceeded for user (HTTP 403)')), false, 'a rate limit passes later');
    assert.equal(refused(failure('gh: Not Found (HTTP 404)')), false);
    assert.equal(refused(failure('error connecting to api.github.com')), false);
  });

  it('knows a missing thing (HTTP 404)', () => {
    assert.ok(notFound(failure('gh: Not Found (HTTP 404)')));
    assert.equal(notFound(failure('gh: Server Error (HTTP 500)')), false);
  });
});
