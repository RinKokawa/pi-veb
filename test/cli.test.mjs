import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { client, fixture, ok, until } from './fixture.mjs';

const entry = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
test('standalone CLI opens only on loopback; coding tools require the explicit flag', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const cli = spawn(process.execPath, [entry, '--port', '0', '--cwd', f.cwd, '--coding'], { cwd: f.base, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const exited = once(cli, 'exit');
  let output = '', stderr = ''; cli.stdout.on('data', p => { output += p; }); cli.stderr.on('data', p => { stderr += p; });
  try {
    const url = await until(() => { assert.equal(cli.exitCode, null, stderr); return output.match(/http:\/\/127\.0\.0\.1:\d+\/#key=[\w-]+/)?.[0]; });
    const api = client({ url });
    assert.equal((await ok(await api('sessions'))).mode, 'coding');
    const { id } = await ok(await api('sessions', 'POST', {}), 201);
    const path = `sessions/${id}`;
    assert.equal((await ok(await api(path))).model, 'desk-fixture/desk-test');
    assert.deepEqual((await ok(await api(path + '/controls'))).activeTools.sort(), ['bash', 'edit', 'read', 'write']);
    await ok(await api(path + '/controls', 'PATCH', { kind: 'tools', value: 'full' }));
    await ok(await api(path + '/messages', 'POST', { text: 'hello' }), 202);
    await until(async () => !(await ok(await api(path))).busy);
    assert.deepEqual(f.requests[0].tools.map(v => v.function.name).sort(), ['bash', 'edit', 'find', 'grep', 'ls', 'read', 'write']);
  } finally { cli.kill('SIGTERM'); await exited; }
});
