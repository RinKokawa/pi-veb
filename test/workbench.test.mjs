import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fixture, client, ok, until } from './fixture.mjs';

async function seed(cwd, name) {
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const m = SessionManager.create(cwd);
  m.appendMessage({ role: 'user', content: 'first line', timestamp: 123 });
  m.appendSessionInfo(name);
  return m.getSessionFile();
}
test('native Pi history is previewed without writes; copying it, forking a turn and switching projects are isolated', async (t) => {
  const f = await fixture(t),
    other = join(f.base, 'other');
  await mkdir(other);
  const path = await seed(f.cwd, '原记录');
  await seed(other, '另一个项目');
  const before = await readFile(path);
  const home = await f.start();
  let api = client(home);
  const limited = await ok(await api('library'));
  assert.equal(limited.projects.length, 1);
  assert.equal(limited.sessions[0].title, '原记录');
  const n = limited.sessions[0].id;
  assert.deepEqual(
    (await ok(await api('native/' + n))).messages.map((m) => m.text),
    ['first line'],
  );
  const { id } = await ok(await api('sessions', 'POST', { from: n }), 201);
  const s = 'sessions/' + id;
  assert.match((await ok(await api(s))).title, /副本/);
  await ok(await api(s + '/messages', 'POST', { text: 'later turn' }), 202);
  await until(async () => !(await ok(await api(s))).busy);
  const branch = await ok(await api('sessions', 'POST', { from: id, through: 0 }), 201);
  assert.deepEqual(
    (await ok(await api('sessions/' + branch.id))).messages.map((m) => m.text),
    ['first line'],
  );
  assert.equal((await ok(await api(s))).messages.at(-1).text, 'Hello from local Pi.');
  assert.deepEqual(await readFile(path), before);
  await home.close();
  api = client(await f.start({ piProjects: true }));
  const all = await ok(await api('library'));
  const p = all.projects.find((p) => p.path === other);
  assert.ok(p);
  const call = (path, m = 'GET', body) => api(path, m, body, { headers: { 'X-Desk-Project': p.id } });
  assert.equal((await ok(await call('sessions'))).workspace, other);
  assert.equal((await call('native/' + n)).status, 404);
  assert.equal(
    (await api('sessions', 'GET', undefined, { headers: { 'X-Desk-Project': 'not-registered' } })).status,
    404,
  );
});

test('file tree, search, text preview and subproject picker enforce project scope', async (t) => {
  const f = await fixture(t);
  await mkdir(join(f.cwd, 'web'));
  await writeFile(join(f.cwd, 'web', 'guide.md'), '# Hello Desk');
  await writeFile(join(f.cwd, '.env'), 'secret-fixture');
  await writeFile(join(f.cwd, 'binary.bin'), Buffer.from([0, 2]));
  const a = client(await f.start());
  const items = await ok(await a('files'));
  assert.ok(items.some((x) => x.name === 'web'));
  assert.ok(!items.some((x) => x.name === '.env'));
  assert.equal((await ok(await a('files/search?q=guide')))[0].path, 'web/guide.md');
  assert.equal((await ok(await a('files/preview?path=web%2Fguide.md'))).text, '# Hello Desk');
  assert.equal((await a('files/preview?path=.env')).status, 400);
  assert.equal((await a('files/preview?path=binary.bin')).status, 415);
  assert.equal((await a('projects', 'POST', { folder: '..' })).status, 400);
  try {
    await symlink(f.agentDir, join(f.cwd, 'link'), 'junction');
    assert.equal((await a('files?path=link')).status, 403);
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
  }
  const p = await ok(await a('projects', 'POST', { folder: 'web' }));
  assert.ok((await ok(await a('library'))).projects.some((r) => r.id === p.id));
  const nested = await ok(await a('files', 'GET', undefined, { headers: { 'X-Desk-Project': p.id } }));
  assert.deepEqual(
    nested.map((x) => x.name),
    ['guide.md'],
  );
});

test('Git review shows staged and untracked files without writing the index or exposing hidden files', async (t) => {
  const f = await fixture(t),
    git = promisify(execFile),
    a = client(await f.start());
  await git('git', ['init', '--quiet'], { cwd: f.cwd, windowsHide: true });
  await writeFile(join(f.cwd, 'staged.txt'), 'staged content\n');
  await git('git', ['add', 'staged.txt'], { cwd: f.cwd, windowsHide: true });
  await writeFile(join(f.cwd, 'note.txt'), 'draft content');
  await writeFile(join(f.cwd, '.env'), 'private');
  const before = await readFile(join(f.cwd, '.git', 'index'));
  const rows = await ok(await a('git/changes'));
  assert.deepEqual(rows.map((r) => r.path).sort(), ['note.txt', 'staged.txt']);
  assert.match((await ok(await a('git/diff?path=staged.txt'))).text, /\+staged content/);
  assert.match((await ok(await a('git/diff?path=note.txt'))).text, /draft content/);
  assert.equal((await a('git/diff?path=.env')).status, 404);
  assert.deepEqual(await readFile(join(f.cwd, '.git', 'index')), before);
});

test('model, reasoning, tools, usage and inputs go to the real isolated SDK session', async (t) => {
  const f = await fixture(t),
    a = client(await f.start());
  const id = (await ok(await a('sessions', 'POST', {}), 201)).id,
    path = 'sessions/' + id;
  const c = await ok(await a(path + '/controls'));
  assert.ok(c.models.some((x) => x.key === 'desk-fixture/desk-test'));
  assert.ok(c.levels.length);
  await ok(await a(path + '/controls', 'PATCH', { kind: 'model', value: 'desk-fixture/desk-test' }));
  await ok(await a(path + '/controls', 'PATCH', { kind: 'thinking', value: c.levels[0] }));
  await ok(await a(path + '/controls', 'PATCH', { kind: 'tools', value: 'none' }));
  assert.deepEqual((await ok(await a(path + '/controls'))).activeTools, []);
  assert.equal((await a(path + '/controls', 'PATCH', { kind: 'tools', value: 'coding' })).status, 400);
  assert.equal((await a(path + '/compact', 'POST', {})).status, 409);
  assert.equal(
    (
      await a(path + '/messages', 'POST', {
        text: 'bad image',
        images: [{ mimeType: 'image/png', data: 'AAAA' }],
      })
    ).status,
    400,
  );
  await ok(await a(path + '/messages', 'POST', { text: 'hello' }), 202);
  await until(async () => !(await ok(await a(path))).busy);
  assert.ok((await ok(await a(path + '/info'))).messages > 0);
  assert.ok((await ok(await a(path + '/system'))).text.length);
  assert.deepEqual(f.requests[0].tools ?? [], []);
});
