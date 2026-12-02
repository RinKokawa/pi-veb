import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, client, ok, until } from './fixture.mjs';
import { toolPolicy } from '../dist/tool-presets.js';

const ids = ['configured', 'none', 'read-only', 'default', 'full'];
const read = ['find', 'grep', 'ls', 'read'];
const dev = ['bash', 'edit', 'read', 'write'];
const full = [...new Set([...read, ...dev])].sort();
async function seed(f) {
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const m = SessionManager.create(f.cwd);
  m.appendMessage({ role: 'user', content: 'terminal fixture', timestamp: Date.now() });
  return m.getSessionFile();
}

// An empty setting is a meaningful choice, not permission to fall back to a wider loadout.
test('configured honors an empty defaultTools, and never imports a tool above the startup ceiling', () => {
  for (const mode of ['read-only', 'coding']) assert.deepEqual(toolPolicy(mode, []).presets[0].tools, []);
  assert.deepEqual(toolPolicy('read-only', ['edit', 'bash', 'read', 'read', 'other']).presets[0].tools, [
    'read',
  ]);
});

test('all five presets are discoverable without a session; read-only rejects development presets for Desk and native records', async (t) => {
  const f = await fixture(t),
    settings = join(f.agentDir, 'settings.json');
  const bytes = JSON.stringify({
    ...JSON.parse(await readFile(settings, 'utf8')),
    defaultTools: ['read', 'write', 'bash', 'unregistered-private-name'],
  });
  await writeFile(settings, bytes);
  const file = await seed(f),
    before = await readFile(file),
    a = client(await f.start());
  const catalog = await ok(await a('sessions'));
  assert.deepEqual(catalog.sessions, []);
  assert.deepEqual(
    catalog.toolPresets.map((p) => p.id),
    ids,
  );
  assert.deepEqual(
    catalog.toolPresets.map((p) => p.enabled),
    [true, true, true, false, false],
  );
  assert.deepEqual(catalog.toolPresets[0].tools, ['read']);
  assert.ok(!JSON.stringify(catalog).includes('unregistered-private-name'));
  const desk = (await ok(await a('sessions', 'POST', {}), 201)).id;
  const native = (await ok(await a('library?refresh=1'))).sessions[0].id;
  for (const id of [desk, native]) {
    const path = 'sessions/' + id,
      view = () => a(path).then(ok),
      controls = () => a(path + '/controls').then(ok);
    const revision = (await view()).revision;
    const pick = (value, rev = revision) =>
      a(path + '/controls', 'PATCH', { kind: 'tools', value, revision: rev });
    assert.deepEqual((await controls()).activeTools, ['read']);
    await ok(await pick('read-only'));
    assert.equal((await view()).preset, 'read-only');
    assert.deepEqual((await controls()).activeTools.sort(), read);
    await ok(await pick('none'));
    for (const name of ['default', 'full']) assert.equal((await pick(name)).status, 403);
    assert.equal((await pick(['write'])).status, 400);
    if (id === native) assert.equal((await pick('configured', 'stale')).status, 409);
    assert.equal((await view()).preset, 'none');
    assert.deepEqual((await controls()).activeTools, []);
    await ok(await pick('configured'));
    assert.equal((await view()).preset, 'configured');
    assert.deepEqual((await controls()).activeTools, ['read']);
  }
  assert.deepEqual(await readFile(file), before);
  assert.equal(await readFile(settings, 'utf8'), bytes);
  assert.equal(f.requests.length, 0);
});

test('coding: default and full really change the SDK request; a native turn writes only the disposable proof file with its selected preset', async (t) => {
  const f = await fixture(t, {
    nextToolCall: (payload) =>
      payload.messages.at(-1)?.role === 'user' && payload.tools?.some((x) => x.function.name === 'write')
        ? { name: 'write', args: { path: 'preset-proof.txt', content: 'written in the test workspace\n' } }
        : undefined,
  });
  const file = await seed(f),
    before = await readFile(file),
    a = client(await f.start({ mode: 'coding' }));
  const { toolPresets } = await ok(await a('sessions'));
  assert.deepEqual(
    toolPresets.map((p) => p.id),
    ids,
  );
  assert.ok(toolPresets.every((p) => p.enabled));
  const [s] = (await ok(await a('library?refresh=1'))).sessions,
    path = 'sessions/' + s.id;
  const view = () => a(path).then(ok),
    controls = () => a(path + '/controls').then(ok);
  const pick = async (value) =>
    ok(await a(path + '/controls', 'PATCH', { kind: 'tools', value, revision: (await view()).revision }));
  for (const [id, names] of [
    ['none', []],
    ['read-only', read],
    ['full', full],
    ['configured', dev],
    ['default', dev],
  ]) {
    await pick(id);
    assert.equal((await view()).preset, id);
    assert.deepEqual((await controls()).activeTools.sort(), names);
  }
  assert.deepEqual(await readFile(file), before);
  await ok(
    await a(path + '/messages', 'POST', {
      text: 'run the local tool test',
      revision: (await view()).revision,
    }),
    202,
  );
  await until(async () => !(await view()).busy);
  assert.equal(await readFile(join(f.cwd, 'preset-proof.txt'), 'utf8'), 'written in the test workspace\n');
  assert.deepEqual(f.requests[0].tools.map((t) => t.function.name).sort(), dev);
  assert.equal((await view()).preset, 'default');
  await pick('full');
  await ok(
    await a(path + '/messages', 'POST', { text: 'run it again', revision: (await view()).revision }),
    202,
  );
  await until(async () => !(await view()).busy);
  assert.deepEqual(
    f.requests
      .at(-1)
      .tools.map((t) => t.function.name)
      .sort(),
    full,
  );
  assert.equal((await view()).preset, 'full');
});
