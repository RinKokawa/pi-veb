import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { fixture, client, ok, until } from './fixture.mjs';

test('local API requires its capability, checks origin/host, serves only built assets', async t => {
  const f = await fixture(t), desk = await f.start(), api = client(desk), url = new URL(desk.url);
  assert.equal(url.hostname, '127.0.0.1');
  const html = await fetch(url.origin);
  assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.ok(!(await html.text()).includes(url.hash.slice(5)));
  assert.equal((await fetch(url.origin + '/api/sessions')).status, 401);
  assert.equal((await api('sessions', 'POST', {}, { headers: { Origin: 'https://example.invalid' } })).status, 403);
  const hostCheck = await new Promise((resolve, reject) => {
    request(url.origin, { headers: { Host: 'example.invalid' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject).end();
  });
  assert.equal(hostCheck, 403);
  assert.equal((await fetch(url.origin + '/package.json')).status, 404);
  assert.equal((await api('sessions', 'POST', undefined)).status, 415);
  assert.equal((await api('sessions', 'POST', [])).status, 400);
  assert.equal((await api('sessions', 'POST', { x: 'x'.repeat(140000) })).status, 413);
  assert.equal((await api('sessions/unknown')).status, 404);
  await assert.rejects(f.start(), /另一个 Desk/);
  assert.equal((await ok(await api('sessions'))).mode, 'read-only');
});

test('Pi SDK streams, rejects overlapping sends, stops, resumes and persists isolated sessions', { timeout: 45000 }, async t => {
  const f = await fixture(t), first = await f.start(); let api = client(first);
  const { id } = await ok(await api('sessions', 'POST', {}), 201), path = `sessions/${id}`;
  const empty = await ok(await api('sessions', 'POST', {}), 201);
  const snapshot = () => api(path).then(ok);
  assert.equal((await snapshot()).model, 'desk-fixture/desk-test');
  assert.equal((await api(path + '/messages', 'POST', { text: '   ' })).status, 400);
  const sub = new AbortController();
  const events = (await api(path + '/events', 'GET', undefined, { signal: sub.signal })).body.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await events.read()).value, /"type":"snapshot"/);
  await ok(await api(path + '/messages', 'POST', { text: 'Session title WAIT_FOR_STOP' }), 202);
  await until(async () => (await snapshot()).partial === 'Hello ');
  let wire = ''; while (!wire.includes('"type":"delta"')) wire += (await events.read()).value;
  sub.abort(); events.releaseLock();
  assert.equal((await api(path + '/messages', 'POST', { text: 'another' })).status, 409);
  await ok(await api(path + '/stop', 'POST', {}));
  assert.equal((await snapshot()).busy, false);
  assert.equal((await snapshot()).title, 'Session title WAIT_FOR_STOP');
  await ok(await api(path + '/messages', 'POST', { text: 'continue normally' }), 202);
  await until(async () => !(await snapshot()).busy);
  assert.equal((await snapshot()).messages.at(-1).text, 'Hello from local Pi.');
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.requests[0].tools.map(tool => tool.function.name).sort(), ['find', 'grep', 'ls', 'read']);
  await ok(await api(path, 'PATCH', { title: '保留这个名字' }));
  await first.close();
  api = client(await f.start());
  const list = (await ok(await api('sessions'))).sessions;
  assert.equal(list.length, 2);
  assert.equal(list.find(r => r.id === id).title, '保留这个名字');
  assert.ok(list.some(r => r.id === empty.id));
  assert.equal((await snapshot()).messages.at(-1).text, 'Hello from local Pi.');
});
