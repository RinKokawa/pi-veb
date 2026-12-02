import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rm, symlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, client, ok } from './fixture.mjs';

async function seed(cwd, title) {
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const m = SessionManager.create(cwd);
  m.appendMessage({ role: 'user', content: title, timestamp: Date.now() });
  return m.getSessionFile();
}
const headers = (id) => ({ headers: { 'X-Desk-Project': id } });
test('global listing combines native and inactive Desk rows from the selected profile without locking other projects', async (t) => {
  const f = await fixture(t),
    second = join(f.base, 'other');
  await mkdir(second);
  const original = await seed(second, 'Pi from second');
  const bytes = await readFile(original);
  const src = await f.start({ cwd: second });
  const s = client(src),
    { id } = await ok(await s('sessions', 'POST', {}), 201);
  await ok(await s('sessions/' + id, 'PATCH', { title: 'Desk from second' }));
  await src.close();
  const desk = await f.start({ piProjects: true }),
    a = client(desk),
    lib = await ok(await a('library'));
  const p = lib.projects.find((p) => p.path === second);
  assert.ok(lib.sessions.some((r) => r.project === p.id && r.title === 'Pi from second'));
  assert.ok(
    lib.deskSessions.some((r) => r.project === p.id && r.id === id && r.title === 'Desk from second'),
  );
  assert.deepEqual((await ok(await a('diagnostics'))).openProjects, [lib.home]);
  // Another instance can still own that profile; the sidebar read did not claim it.
  const owner = await f.start({ cwd: second });
  assert.equal((await a('sessions', 'GET', undefined, headers(p.id))).status, 409);
  assert.ok((await ok(await a('library'))).deskSessions.some((r) => r.id === id));
  await owner.close();
  assert.equal((await ok(await a('sessions', 'GET', undefined, headers(p.id)))).sessions[0].id, id);
  const c = await ok(await a('sessions', 'POST', {}, headers(p.id)), 201);
  const live = (await ok(await a('library'))).deskSessions.filter((r) => r.project === p.id);
  assert.equal(live.length, 2);
  assert.ok(live.some((r) => r.id === c.id));
  assert.deepEqual(await readFile(original), bytes);
  const isolated = client(await f.start({ piProjects: true, profile: 'isolated' }));
  assert.deepEqual((await ok(await isolated('library'))).deskSessions, []);
  const narrow = client(await f.start({ profile: 'narrow' }));
  assert.deepEqual(
    (await ok(await narrow('library'))).projects.map((p) => p.path),
    [f.cwd],
  );
  assert.equal(
    (await narrow('projects/layout', 'PATCH', { project: p.id, action: 'rename', name: 'not allowed' }))
      .status,
    404,
  );
});

test('project aliases, pin bands, relative moves and validated subfolders persist, without altering the project or reopening a replaced folder', async (t) => {
  const f = await fixture(t);
  for (const path of ['one', 'two']) await mkdir(join(f.cwd, path));
  const other = join(f.base, 'outside');
  await mkdir(other);
  await seed(other, 'outside');
  const first = await f.start({ piProjects: true });
  let a = client(first);
  const one = await ok(await a('projects', 'POST', { folder: 'one' })),
    two = await ok(await a('projects', 'POST', { folder: 'two' }));
  const lib = await ok(await a('library'));
  const out = lib.projects.find((p) => p.path === other);
  const update = (o) => a('projects/layout', 'PATCH', o);
  await Promise.all([
    update({ project: one.id, action: 'rename', name: 'One Desk' }).then(ok),
    update({ project: out.id, action: 'rename', name: 'private-wide-alias' }).then(ok),
  ]);
  await ok(await update({ project: one.id, action: 'pin', pinned: true }));
  assert.equal(
    (await update({ project: one.id, action: 'move', anchor: two.id, side: 'after' })).status,
    409,
  );
  await ok(await update({ project: two.id, action: 'pin', pinned: true }));
  const l = await ok(await update({ project: one.id, action: 'move', anchor: two.id, side: 'before' }));
  assert.ok(l.order.indexOf(one.id) < l.order.indexOf(two.id));
  assert.equal(l.names[one.id], 'One Desk');
  assert.deepEqual(await readdir(join(f.cwd, 'one')), []);
  assert.equal((await update({ project: one.id, action: 'rename', name: 'a'.repeat(101) })).status, 400);
  await first.close();
  a = client(await f.start());
  const restored = await ok(await a('library'));
  assert.ok(restored.projects.some((p) => p.id === one.id));
  assert.equal(restored.layout.names[one.id], 'One Desk');
  assert.ok(restored.layout.pinned.includes(two.id));
  assert.ok(!JSON.stringify(restored).includes('private-wide-alias'));
  assert.equal((await update({ project: out.id, action: 'pin', pinned: true })).status, 404);
  assert.equal(
    (await ok(await update({ project: one.id, action: 'rename', name: '' }))).names[one.id],
    undefined,
  );
  await rm(join(f.cwd, 'two'), { recursive: true });
  try {
    await symlink(other, join(f.cwd, 'two'), 'junction');
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
  }
  assert.ok(!(await ok(await a('library?refresh=1'))).projects.some((p) => p.id === two.id));
  assert.equal((await a('files', 'GET', undefined, headers(two.id))).status, 404);
});

test('only already-authorized checkout roots group together; requests and new sessions retain the chosen checkout cwd', async (t) => {
  const f = await fixture(t),
    run = promisify(execFile),
    linked = join(f.base, 'linked'),
    hidden = join(f.base, 'unlisted'),
    sub = join(f.cwd, 'sub');
  await mkdir(sub);
  const git = (...args) => run('git', args, { cwd: f.cwd, windowsHide: true });
  await git('init', '-b', 'main');
  await git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=f@example.invalid',
    'commit',
    '--allow-empty',
    '-m',
    'test',
  );
  await git('worktree', 'add', '-b', 'topic', linked);
  await git('worktree', 'add', '-b', 'other', hidden);
  await seed(linked, 'topic session');
  await seed(sub, 'sub session');
  await writeFile(join(linked, 'checkout.txt'), 'linked file');
  const narrow = client(await f.start({ profile: 'narrow' }));
  const limited = await ok(await narrow('library'));
  assert.equal(limited.projects.length, 1);
  assert.equal(limited.projects[0].checkout, 'main');
  assert.ok(!JSON.stringify(limited).includes(linked));
  const a = client(await f.start({ piProjects: true })),
    lib = await ok(await a('library')),
    p = lib.projects.find((p) => p.path === linked);
  assert.equal(p.group, lib.home);
  assert.equal(p.checkout, 'topic');
  assert.equal(lib.projects.find((p) => p.path === sub).group, undefined);
  assert.ok(!lib.projects.some((p) => p.path === hidden));
  const h = headers(p.id);
  assert.equal(
    (await ok(await a('files/preview?path=checkout.txt', 'GET', undefined, h))).text,
    'linked file',
  );
  const s = await ok(await a('sessions', 'POST', {}, h), 201);
  assert.equal((await a('sessions/' + s.id)).status, 404);
  assert.ok((await ok(await a('library'))).deskSessions.some((r) => r.id === s.id && r.project === p.id));
});
