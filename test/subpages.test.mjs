import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, client, ok, until } from './fixture.mjs';

test('settings reads bounded scoped inventory and model metadata without creating sessions or disclosing configuration values', async (t) => {
  const f = await fixture(t),
    dir = join(f.cwd, '.pi');
  await mkdir(join(dir, 'skills', 'guide'), { recursive: true });
  await mkdir(join(f.agentDir, 'agents'));
  await writeFile(
    join(dir, 'skills', 'guide', 'SKILL.md'),
    '---\nname: fixture-guide\ndescription: A project guide\n---\n# Actual instructions\nUse the checklist.',
  );
  await writeFile(join(f.agentDir, 'agents', 'review.md'), '---\nname: reviewer\n---\nReview this change.');
  await writeFile(
    join(dir, 'mcp.json'),
    JSON.stringify({
      mcpServers: {
        local: { command: 'private-program', args: ['private-arg'], env: { TOKEN: 'fixture-secret' } },
        remote: { url: 'https://example.invalid/private-url', headers: { Authorization: 'fixture-secret' } },
      },
    }),
  );
  await writeFile(
    join(dir, 'settings.json'),
    JSON.stringify({ packages: ['npm:@test/fixture@1', 'https://example.invalid/private-source'] }),
  );
  const a = client(await f.start());
  const models = await ok(await a('models'));
  assert.equal(models.defaultKey, 'desk-fixture/desk-test');
  assert.ok(models.models.find((m) => m.key === models.defaultKey)?.context > 0);
  assert.deepEqual(await ok(await a('models?refresh=1')), models);
  const skills = await ok(await a('config/skills'));
  const r = skills.items.find((s) => s.name === 'fixture-guide');
  assert.equal(r.scope, '项目');
  assert.equal(r.description, 'A project guide');
  assert.match((await ok(await a('config/skills/' + r.id))).text, /^# Actual instructions/);
  assert.equal((await a('config/agents/' + r.id)).status, 404);
  assert.ok(
    (await ok(await a('config/agents'))).items.some((x) => x.scope === '全局' && x.name === 'reviewer'),
  );
  const p = await ok(await a('config/plugins')),
    m = await ok(await a('config/mcp'));
  assert.equal(m.items.length, 2);
  assert.ok(p.items.some((x) => x.name === '@test/fixture'));
  assert.doesNotMatch(JSON.stringify([p, m]), /private-(?:arg|program|source|url)|fixture-secret/);
  assert.equal((await ok(await a('sessions'))).sessions.length, 0);
  assert.equal(f.requests.length, 0);
});
test('title candidate is explicit, branch edits round-trip through SDK, stale navigation is rejected and family survives restart', async (t) => {
  const f = await fixture(t),
    d = await f.start(),
    a = client(d);
  const { id } = await ok(await a('sessions', 'POST', {}), 201),
    s = 'sessions/' + id;
  const say = async (text) => {
    await ok(await a(s + '/messages', 'POST', { text }), 202);
    await until(async () => !(await ok(await a(s))).busy);
  };
  assert.equal((await a(s + '/suggest-title', 'POST', {})).status, 409);
  await say('first turn');
  await say('second turn');
  const before = await ok(await a(s + '/history'));
  assert.equal(before.items.length, 4);
  assert.deepEqual(
    before.items.map((x) => x.index),
    [0, 1, 2, 3],
  );
  assert.equal(before.items[2].parent, before.items[1].entry);
  const calls = f.requests.length;
  assert.equal((await ok(await a(s + '/suggest-title', 'POST', {}))).title, 'Hello from local Pi.');
  assert.equal(f.requests.length, calls + 1);
  assert.equal((await ok(await a(s))).title, 'first turn');
  assert.deepEqual(await ok(await a(s + '/history')), before);
  const c = await ok(await a(s + '/controls'));
  assert.ok(c.tools.find((t) => t.name === 'read').fields.some((x) => x.name === 'path' && x.required));
  await ok(await a(s + '/controls', 'PATCH', { kind: 'tools', value: 'none' }));
  const tree = await ok(await a(s + '/history'));
  assert.equal((await a(s + '/navigate', 'POST', { entry: tree.items[0].entry, leaf: 'stale' })).status, 409);
  assert.equal(
    (await ok(await a(s + '/navigate', 'POST', { entry: tree.items[2].entry, leaf: tree.leaf }))).draft,
    'second turn',
  );
  assert.equal((await ok(await a(s))).messages.length, 2);
  assert.deepEqual((await ok(await a(s + '/controls'))).activeTools, []);
  await say('alternate second turn');
  assert.deepEqual(f.requests.at(-1).tools ?? [], []);
  const next = await ok(await a(s + '/history'));
  assert.equal(next.items.find((x) => x.entry === tree.items[2].entry).index, -1);
  const child = await ok(await a('sessions', 'POST', { from: id, through: 2 }), 201);
  assert.equal(child.parentId, id);
  assert.equal((await ok(await a('sessions/' + child.id))).messages.at(-1).text, 'alternate second turn');
  assert.equal(
    (await ok(await a(s + '/navigate', 'POST', { entry: tree.items[3].entry, leaf: next.leaf }))).draft,
    null,
  );
  await d.close();
  const b = client(await f.start());
  assert.equal((await ok(await b('sessions'))).sessions.find((x) => x.id === child.id).parentId, id);
  assert.equal((await ok(await b(s))).messages.at(-2).text, 'second turn');
});
test('folder browser and binary downloads share path checks; upload is coding-only, bounded and exclusive', async (t) => {
  const f = await fixture(t);
  await mkdir(join(f.cwd, 'web'));
  await writeFile(join(f.cwd, 'web', 'a.bin'), Buffer.from([0, 1, 2, 255]));
  const a = client(await f.start());
  assert.deepEqual(
    (await ok(await a('projects/browse'))).map((x) => x.name),
    ['web'],
  );
  assert.deepEqual(await ok(await a('projects/browse?path=web')), []);
  const bytes = await a('files/content?path=web%2Fa.bin');
  assert.equal(bytes.headers.get('content-type'), 'application/octet-stream');
  assert.equal(bytes.headers.get('content-disposition'), 'attachment');
  assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), Buffer.from([0, 1, 2, 255]));
  assert.equal((await a('files/content?path=.env')).status, 400);
  const add = (api, kind, name, dir = '', data) => api('files/entries', 'POST', { kind, name, dir, data });
  assert.equal((await add(a, 'folder', 'x')).status, 403);
  const b = client(await f.start({ profile: 'coding-test', mode: 'coding' }));
  await ok(await add(b, 'folder', 'new', 'web'), 201);
  await ok(await add(b, 'upload', 'hello.txt', 'web/new', 'aGk='), 201);
  assert.equal((await add(b, 'upload', 'hello.txt', 'web/new', 'bm8=')).status, 409);
  assert.equal(await readFile(join(f.cwd, 'web/new/hello.txt'), 'utf8'), 'hi');
  for (const n of ['..', 'a/b', 'a\\b', '.git', 'auth.json', 'auth.json.', 'NUL', 'CONIN$'])
    assert.equal((await add(b, 'folder', n)).status, 400, n);
  assert.equal((await add(b, 'upload', 'empty.txt', '', '====')).status, 400);
  assert.equal(
    (await add(b, 'upload', 'big.txt', '', Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'))).status,
    413,
  );
});
