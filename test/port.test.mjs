import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { deskPort, DEFAULT_DESK_PORT } from '../dist/port.js';
import { fixture } from './fixture.mjs';

test('the default is fixed; only an explicit override requests an ephemeral port', () => {
  assert.equal(DEFAULT_DESK_PORT, 35844);
  assert.equal(deskPort(), 35844);
  assert.equal(deskPort(undefined, '4567'), 4567);
  assert.equal(deskPort('9876', '4567'), 9876);
  assert.equal(deskPort(0, '4567'), 0);
  for (const value of ['', -1, '1.5', 'nan', '65536']) assert.throws(() => deskPort(value));
});

test('a port collision leaves the listener alone, does not fall back and releases the profile lock', async (t) => {
  const f = await fixture(t);
  const owner = createServer((_req, res) => res.end('original listener'));
  owner.listen(0, '127.0.0.1');
  await once(owner, 'listening');
  const port = owner.address().port;
  try {
    await assert.rejects(
      f.start({ port }),
      (err) => err.cause?.code === 'EADDRINUSE' && err.message.includes(String(port)),
    );
    assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(), 'original listener');
  } finally {
    await new Promise((resolve) => {
      owner.close(resolve);
      owner.closeAllConnections();
    });
  }
  const before = process.env.PI_VUE_DESK_PORT;
  try {
    process.env.PI_VUE_DESK_PORT = String(port);
    const desk = await f.start({ port: undefined });
    assert.equal(new URL(desk.url).port, String(port));
    // Same port and profile: the first instance stays healthy, and the error is about the socket.
    await assert.rejects(f.start({ port }), (err) => err.cause?.code === 'EADDRINUSE');
    assert.equal((await fetch(new URL(desk.url).origin)).status, 200);
  } finally {
    if (before === undefined) delete process.env.PI_VUE_DESK_PORT;
    else process.env.PI_VUE_DESK_PORT = before;
  }
});
