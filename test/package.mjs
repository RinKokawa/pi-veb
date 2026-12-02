// Install the exact tarball via Pi's real npm installer, without publishing anything.
// The loopback registry also serves the few production deps from node_modules so
// the test (after npm ci) needs neither npm credentials nor a live registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { client, fixture, ok, until } from './fixture.mjs';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const pi = join(root, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
async function registryForTarballs(base) {
  const packages = new Map(), tarballs = new Map();
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname.slice(1));
    const bytes = tarballs.get(path);
    if (bytes) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(bytes); }
    const pkg = packages.get(path);
    if (!pkg) { res.writeHead(404); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ name: pkg.name, 'dist-tags': { latest: pkg.version }, versions: { [pkg.version]: pkg } }));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;
  async function pack(manifest, isDesk = false) {
    const pkg = JSON.parse(await readFile(manifest, 'utf8'));
    if (packages.has(pkg.name)) return;
    const npmCli = process.env.npm_execpath;
    assert.ok(npmCli, 'Run via npm run test:package');
    await run(process.execPath, [npmCli, 'pack', '--silent', '--pack-destination', base, ...(isDesk ? [] : ['--ignore-scripts'])], { cwd: dirname(manifest), windowsHide: true });
    const file = `${pkg.name}-${pkg.version}.tgz`, bytes = await readFile(join(base, file));
    tarballs.set(file, bytes);
    pkg.dist = { tarball: url + file, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') };
    packages.set(pkg.name, pkg);
    const resolve = createRequire(manifest).resolve;
    for (const dep of Object.keys(pkg.dependencies ?? {})) await pack(resolve(dep + '/package.json'));
  }
  const close = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  try { await pack(join(root, 'package.json'), true); } catch (err) { await close(); throw err; }
  return { url, close };
}

test('packed npm install -> Pi discovers /veb and its compatibility alias -> command serves Vue and starts an SDK session', { timeout: 120000 }, async t => {
  const f = await fixture(t), registry = await registryForTarballs(f.base);
  const settings = join(f.agentDir,'settings.json');
  await writeFile(settings,JSON.stringify({...JSON.parse(await readFile(settings,'utf8')),enabledModels:['desk-fixture/*']}));
  const npmrc = join(f.base, 'empty.npmrc'); await writeFile(npmrc, '');
  const env = { ...process.env, PI_VUE_DESK_PORT: '0', npm_config_registry: registry.url, npm_config_userconfig: npmrc, npm_config_cache: join(f.base, 'npm-cache'), NO_PROXY: '127.0.0.1,localhost' };
  // A disposable CI runner also verifies the real extension's zero-configuration URL.
  if (process.env.DESK_VERIFY_DEFAULT_PORT === '1') delete env.PI_VUE_DESK_PORT;
  let rpc, exited;
  try {
    const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
    const spec = `npm:pi-veb@${version}`;
    await run(process.execPath, [pi, 'install', spec], { env, cwd: f.cwd, windowsHide: true, timeout: 45000 });
    assert.match((await run(process.execPath, [pi, 'list'], { env, cwd: f.cwd, windowsHide: true })).stdout, /npm:pi-veb@/);
    rpc = spawn(process.execPath, [pi, '--mode', 'rpc', '--no-session'], { env, cwd: f.cwd, windowsHide: true, stdio: 'pipe' });
    exited = once(rpc, 'exit');
    const events = []; let stderr = '';
    rpc.stderr.on('data', part => { stderr += part; });
    createInterface({ input: rpc.stdout }).on('line', line => { try { events.push(JSON.parse(line)); } catch {} });
    const send = message => rpc.stdin.write(JSON.stringify(message) + '\n');
    const get = pred => until(() => { assert.equal(rpc.exitCode, null, stderr); return events.find(pred); }, 20000);
    send({ id: 'discover', type: 'get_commands' });
    const commands = await get(e => e.id === 'discover');
    assert.ok(commands.data?.commands.some(c => c.name === 'vue-desk'), stderr || 'Extension not loaded');
    assert.ok(commands.data.commands.some(c => c.name === 'veb'));
    send({ type: 'prompt', message: '/veb url' });
    const event = await get(e => e.type === 'extension_ui_request' && e.method === 'notify');
    const url = event.message.match(/http:\/\/127\.0\.0\.1:\d+\/#key=[\w-]+/)?.[0];
    assert.ok(url, event.message);
    if (process.env.DESK_VERIFY_DEFAULT_PORT === '1') assert.equal(new URL(url).port, '35844');
    assert.match(await (await fetch(new URL(url).origin)).text(), /<title>Pi Veb<\/title>/);
    const api = client({ url });
    const catalog = await ok(await api('models'));
    assert.equal(catalog.models.find(m=>m.key==='desk-fixture/desk-test')?.enabled,true,'the installed extension resolves model scopes through the host SDK');
    const s = await ok(await api('sessions', 'POST', {}), 201);
    assert.equal((await ok(await api(`sessions/${s.id}`))).model, 'desk-fixture/desk-test');
    // The managed extension must also resume a native file using the host SDK (no physical peer).
    const { SessionManager } = await import('@earendil-works/pi-coding-agent');
    const native = SessionManager.create(f.cwd);
    native.appendMessage({ role: 'user', content: 'saved before install check', timestamp: Date.now() });
    const [row] = (await ok(await api('library?refresh=1'))).sessions, path = `sessions/${row.id}`;
    const view = await ok(await api(path));
    assert.equal(view.nativeId, native.getSessionId());
    await ok(await api(path + '/messages', 'POST', { text: 'continue via installed extension', revision: view.revision }), 202);
    await until(async () => !(await ok(await api(path))).busy);
    assert.equal(SessionManager.open(native.getSessionFile()).getBranch().at(-1).message.role, 'assistant');
    send({ type: 'prompt', message: '/vue-desk stop' });
    await get(e => e.type === 'extension_ui_request' && e.message?.includes('已关闭'));
    await assert.rejects(fetch(new URL(url).origin));
    rpc.stdin.end(); await exited;
    assert.equal(rpc.exitCode, 0, stderr);
  } finally {
    if (rpc && rpc.exitCode === null && !rpc.signalCode) { rpc.kill(); await exited; }
    await registry.close();
  }
});
