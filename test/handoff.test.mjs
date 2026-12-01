import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFile, mkdir, open, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client, fixture, ok, until } from './fixture.mjs';

const pi = fileURLToPath(
  new URL('../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js', import.meta.url),
);
const run = promisify(execFile);
const user = (content) => ({ role: 'user', content, timestamp: Date.now() });
async function seed(cwd) {
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const manager = SessionManager.create(cwd);
  manager.appendMessage(user('terminal seed'));
  return manager;
}
async function channel(api, path) {
  const controller = new AbortController(),
    res = await api(path + '/events', 'GET', undefined, { signal: controller.signal });
  assert.equal(res.status, 200);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return {
    async next(match) {
      for (;;) {
        const at = buffer.indexOf('\n');
        if (at < 0) {
          const part = await reader.read();
          assert.ok(!part.done);
          buffer += part.value;
          continue;
        }
        const event = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        if (match(event)) return event;
      }
    },
    close() {
      controller.abort();
      reader.releaseLock();
    },
  };
}

test(
  'real Pi CLI → Desk → fresh Pi CLI → Desk: same ID, file and active branch; stale send never reaches the model',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t);
    const cli = (...args) => {
      const job = run(
        process.execPath,
        [
          pi,
          '--print',
          '--no-extensions',
          '--no-skills',
          '--no-tools',
          '--provider',
          'desk-fixture',
          '--model',
          'desk-test',
          ...args,
        ],
        { cwd: f.cwd, windowsHide: true, timeout: 20000 },
      );
      job.child.stdin.end(); // --print also accepts piped context; give it EOF before waiting for output.
      return job;
    };
    await cli('from the terminal');
    const { SessionManager } = await import('@earendil-works/pi-coding-agent');
    const [original] = await SessionManager.list(f.cwd);
    assert.ok(original?.path);
    const first = await f.start(),
      a = client(first);
    const [row] = (await ok(await a('library'))).sessions,
      path = `sessions/${row.id}`;
    const bytes = await readFile(original.path);
    const get = () => a(path).then(ok),
      send = (text, revision) => a(path + '/messages', 'POST', { text, revision });
    const d = await get();
    assert.equal(d.nativeId, original.id);
    assert.equal(d.id, row.id);
    assert.equal(d.title, 'from the terminal');
    const wire = await channel(a, path);
    try {
      assert.equal((await wire.next((e) => e.type === 'snapshot')).data.revision, d.revision);
      assert.equal((await ok(await a(path + '/controls'))).activeTools.includes('bash'), false);
      assert.deepEqual(await readFile(original.path), bytes);
      await ok(await send('next from the browser', d.revision), 202);
      await wire.next((e) => e.type === 'delta');
      const end = (await wire.next((e) => e.type === 'snapshot' && !e.data.busy)).data;
      assert.notEqual(end.revision, d.revision);
      assert.equal(end.messages.at(-1).text, 'Hello from local Pi.');
      await cli('--session', original.id, 'back in the terminal');
      const beforeStale = await readFile(original.path);
      assert.equal((await send('outdated draft', end.revision)).status, 409);
      assert.deepEqual(await readFile(original.path), beforeStale);
      assert.equal(f.requests.length, 3);
      assert.match(JSON.stringify(f.requests[2].messages), /next from the browser/);
      const latest = (await wire.next((e) => e.type === 'snapshot' && e.data.revision !== end.revision)).data;
      assert.ok(latest.messages.some((m) => m.text === 'back in the terminal'));
      await ok(await send('after reviewing terminal changes', latest.revision), 202);
      await wire.next((e) => e.type === 'snapshot' && !e.data.busy);
      assert.match(JSON.stringify(f.requests.at(-1).messages), /back in the terminal/);
      assert.deepEqual(
        f.requests
          .at(-1)
          .tools.map((t) => t.function.name)
          .sort(),
        ['find', 'grep', 'ls', 'read'],
      );
    } finally {
      wire.close();
    }
    const reopened = SessionManager.open(original.path);
    assert.equal(reopened.getSessionId(), original.id);
    const branch = reopened.getBranch().filter((e) => e.type === 'message');
    assert.deepEqual(
      branch
        .filter((e) => e.message.role === 'user')
        .map((e) => (typeof e.message.content === 'string' ? e.message.content : e.message.content[0].text)),
      [
        'from the terminal',
        'next from the browser',
        'back in the terminal',
        'after reviewing terminal changes',
      ],
    );
    assert.equal(branch.filter((e) => e.message.role === 'assistant').length, 4);
    assert.equal((await readdir(dirname(original.path))).filter((n) => n.endsWith('.jsonl')).length, 1);
    assert.equal((await ok(await a('sessions'))).sessions.length, 0, 'no implicit Desk copy');
    await first.close();
    const b = client(await f.start());
    assert.equal((await ok(await b(path))).nativeId, original.id);
    assert.equal((await ok(await b('library'))).sessions[0].id, row.id);
  },
);

test(
  'one native turn across tabs/profiles; reload joins the stream, stop releases the writer; copies stay separate',
  { timeout: 45000 },
  async (t) => {
    const f = await fixture(t),
      m = await seed(f.cwd),
      a = client(await f.start()),
      b = client(await f.start({ profile: 'other' }));
    const [{ id }] = (await ok(await a('library'))).sessions,
      path = 'sessions/' + id;
    const revision = (await ok(await a(path))).revision;
    const before = await readFile(m.getSessionFile());
    const subs = await Promise.all([channel(a, path), channel(a, path)]);
    try {
      for (const s of subs) await s.next((e) => e.type === 'snapshot');
      assert.deepEqual(
        await readFile(m.getSessionFile()),
        before,
        'a manager with no saved thinking level is not modified on browse',
      );
      const post = (client, text) => client(path + '/messages', 'POST', { text, revision });
      const sends = await Promise.all([post(a, 'WAIT_FOR_STOP one'), post(a, 'WAIT_FOR_STOP two')]);
      assert.deepEqual(sends.map((r) => r.status).sort(), [202, 409]);
      for (const s of subs) await s.next((e) => e.type === 'delta');
      assert.equal((await ok(await a('library?refresh=1'))).sessions[0].busy, true);
      assert.equal((await ok(await a(path))).partial, 'Hello ');
      const another = await channel(a, path);
      try {
        assert.equal((await another.next((e) => e.type === 'snapshot')).data.busy, true);
      } finally {
        another.close();
      }
      assert.equal((await post(b, 'second instance cannot write')).status, 409);
      assert.equal((await a('sessions', 'POST', { from: id })).status, 409);
      assert.equal(f.requests.length, 1);
      await ok(await a(path + '/stop', 'POST', {}));
      for (const s of subs)
        assert.equal((await s.next((e) => e.type === 'snapshot' && !e.data.busy)).data.id, id);
    } finally {
      for (const s of subs) s.close();
    }
    const latest = await ok(await b(path));
    await ok(
      await b(path + '/messages', 'POST', { text: 'other Desk now has the turn', revision: latest.revision }),
      202,
    );
    await until(async () => !(await ok(await b(path))).busy);
    const after = await readFile(m.getSessionFile());
    const copy = await ok(await a('sessions', 'POST', { from: id }), 201);
    assert.notEqual(copy.id, id);
    await ok(await a(`sessions/${copy.id}/messages`, 'POST', { text: 'copy only' }), 202);
    await until(async () => !(await ok(await a('sessions/' + copy.id))).busy);
    assert.deepEqual(await readFile(m.getSessionFile()), after);
  },
);

test('uses the selected native branch and configured tools; inspecting or continuing never rewrites a sibling', async (t) => {
  const f = await fixture(t),
    m = await seed(f.cwd),
    base = m.getLeafId();
  const sibling = m.appendMessage(user('unselected branch'));
  m.branch(base);
  m.appendMessage(user('selected branch'));
  const a = client(await f.start()),
    [{ id }] = (await ok(await a('library'))).sessions,
    path = 'sessions/' + id;
  const view = () => a(path).then(ok);
  const before = await readFile(m.getSessionFile());
  for (const name of ['controls', 'system', 'info']) await ok(await a(path + '/' + name));
  assert.deepEqual(await readFile(m.getSessionFile()), before);
  const d = await view();
  assert.deepEqual(
    d.messages.map((x) => x.text),
    ['terminal seed', 'selected branch'],
  );
  await ok(await a(path + '/controls', 'PATCH', { kind: 'tools', value: 'none', revision: d.revision }));
  assert.deepEqual((await ok(await a(path + '/controls'))).activeTools, []);
  await ok(
    await a(path + '/messages', 'POST', { text: 'continue this branch', revision: (await view()).revision }),
    202,
  );
  await until(async () => !(await view()).busy);
  assert.equal(f.requests.length, 1);
  assert.match(JSON.stringify(f.requests[0].messages), /selected branch/);
  assert.doesNotMatch(JSON.stringify(f.requests[0].messages), /unselected branch/);
  assert.deepEqual(f.requests[0].tools ?? [], []);
  assert.ok((await readFile(m.getSessionFile())).subarray(0, before.length).equals(before));
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const reopened = SessionManager.open(m.getSessionFile());
  assert.ok(reopened.getEntry(sibling));
  assert.ok(!reopened.getBranch().some((e) => e.id === sibling));
});

test('native permission, identity, incomplete tail and size checks fail without touching the source', async (t) => {
  const f = await fixture(t),
    m = await seed(f.cwd),
    file = m.getSessionFile();
  const a = client(await f.start()),
    [{ id }] = (await ok(await a('library'))).sessions,
    path = 'sessions/' + id;
  const d = await ok(await a(path));
  const send = (revision, options) =>
    a(path + '/messages', 'POST', { text: 'must not be sent', revision }, options);
  const initial = await readFile(file);
  assert.equal((await send(undefined)).status, 409);
  await mkdir(join(f.cwd, 'child'));
  const child = await ok(await a('projects', 'POST', { folder: 'child' }));
  assert.equal((await send(d.revision, { headers: { 'X-Desk-Project': child.id } })).status, 404);
  assert.equal(
    (await a('sessions/' + m.getSessionId() + '/messages', 'POST', { text: 'no ID bypass' })).status,
    404,
  );
  assert.deepEqual(await readFile(file), initial);
  await appendFile(file, '{"type":');
  const partial = await ok(await a(path));
  assert.match(partial.readOnlyReason, /末行/);
  assert.equal((await send(partial.revision)).status, 409);
  assert.deepEqual(await readFile(file), Buffer.concat([initial, Buffer.from('{"type":')]));
  await writeFile(file, initial.toString().replace(m.getSessionId(), 'a-different-session'));
  assert.equal((await send(d.revision)).status, 409);
  const changed = await readFile(file, 'utf8');
  assert.ok(changed.includes('a-different-session'));
  await writeFile(file, initial);
  const handle = await open(file, 'r+');
  try {
    await handle.truncate(64 * 1024 * 1024 + 1);
  } finally {
    await handle.close();
  }
  const large = await ok(await a(path));
  assert.equal(large.truncated, true);
  assert.match(large.readOnlyReason, /64 MiB/);
  assert.equal((await send(large.revision)).status, 413);
  assert.equal(f.requests.length, 0);
});
