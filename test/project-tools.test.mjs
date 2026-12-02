import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, client, ok, until } from './fixture.mjs';

const entry = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const opts = (id) => ({ headers: { 'X-Desk-Project': id } });
async function seed(cwd) {
  const { SessionManager } = await import('@earendil-works/pi-coding-agent');
  const m = SessionManager.create(cwd);
  m.appendMessage({ role: 'user', content: 'scoped tools fixture', timestamp: Date.now() });
  return m.getSessionFile();
}

test(
  'same CLI instance: selected secondary cwd can write, edit, run a command and upload; other project entries do not inherit its tools',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t, {
      nextToolCall(payload) {
        const last = payload.messages.at(-1);
        if (last?.role !== 'user') return;
        const text = JSON.stringify(last.content);
        if (text.includes('fixture-write'))
          return { name: 'write', args: { path: 'proof.txt', content: 'old line\n' } };
        if (text.includes('fixture-edit'))
          return {
            name: 'edit',
            args: { path: 'proof.txt', edits: [{ oldText: 'old line', newText: 'new line' }] },
          };
        if (text.includes('fixture-shell'))
          return { name: 'bash', args: { command: 'echo desk-scoped-shell-ok', timeout: 8 } };
      },
    });
    const selected = join(f.base, 'active project'),
      nested = join(selected, 'nested'),
      other = join(f.base, 'other'),
      unlisted = join(f.base, 'not-discovered');
    await mkdir(nested, { recursive: true });
    await mkdir(other);
    await mkdir(unlisted);
    await seed(selected);
    await seed(nested);
    await seed(other);
    const cli = spawn(
      process.execPath,
      [
        entry,
        '--port',
        '0',
        '--profile',
        'mixed',
        '--pi-projects',
        '--cwd',
        f.cwd,
        '--coding-project',
        f.cwd,
        '--coding-project',
        selected,
        '--coding-project',
        unlisted,
      ],
      { cwd: f.base, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    const exit = once(cli, 'exit');
    let out = '',
      stderr = '';
    cli.stdout.on('data', (b) => (out += b));
    cli.stderr.on('data', (b) => (stderr += b));
    try {
      const url = await until(() => {
        assert.equal(cli.exitCode, null, stderr);
        return out.match(/http:\/\/127\.0\.0\.1:\d+\/#key=[\w-]+/)?.[0];
      });
      const a = client({ url });
      const l = await ok(await a('library'));
      assert.equal(l.wide, true);
      assert.ok(!l.projects.some((p) => p.path === unlisted));
      const home = await ok(await a('sessions'));
      assert.equal(home.mode, 'coding');
      const p = l.projects.find((p) => p.path === selected),
        o = opts(p.id),
        id = l.sessions.find((r) => r.project === p.id).id;
      const path = 'sessions/' + id,
        view = () => a(path, 'GET', undefined, o).then(ok);
      for (const [dir, mode] of [
        [nested, 'read-only'],
        [selected, 'coding'],
        [other, 'read-only'],
        [f.cwd, 'coding'],
      ]) {
        const proj = l.projects.find((p) => p.path === dir),
          scope = opts(proj.id),
          c = await ok(await a('sessions', 'GET', undefined, scope));
        assert.equal((await ok(await a('diagnostics', 'GET', undefined, scope))).mode, mode);
        assert.equal(c.mode, mode);
        assert.equal(c.toolPresets.find((p) => p.id === 'full').enabled, mode === 'coding');
        if (mode === 'read-only') {
          const sid = l.sessions.find((r) => r.project === proj.id).id;
          const v = await ok(await a('sessions/' + sid, 'GET', undefined, scope));
          assert.equal(
            (
              await a(
                'sessions/' + sid + '/controls',
                'PATCH',
                { kind: 'tools', value: 'full', revision: v.revision },
                scope,
              )
            ).status,
            403,
          );
          assert.equal(
            (await a('files/entries', 'POST', { kind: 'folder', dir: '', name: 'nope' }, scope)).status,
            403,
          );
        }
      }
      await ok(
        await a(
          path + '/controls',
          'PATCH',
          { kind: 'tools', value: 'full', revision: (await view()).revision },
          o,
        ),
      );
      for (const text of ['fixture-write', 'fixture-edit', 'fixture-shell']) {
        await ok(await a(path + '/messages', 'POST', { text, revision: (await view()).revision }, o), 202);
        await until(async () => !(await view()).busy, 16000);
      }
      assert.equal(await readFile(join(selected, 'proof.txt'), 'utf8'), 'new line\n');
      assert.ok(
        (await view()).messages.some(
          (m) =>
            m.role === 'tool' &&
            m.result?.name === 'bash' &&
            m.text.includes('desk-scoped-shell-ok') &&
            !m.result.failed,
        ),
        'bash must return real command output',
      );
      assert.equal((await view()).preset, 'full');
      const mkdirAt = () => a('files/entries', 'POST', { kind: 'folder', name: 'notes', dir: '' }, o);
      await ok(await mkdirAt(), 201);
      await ok(
        await a('files/entries', 'POST', { kind: 'upload', dir: 'notes', name: 'ok.txt', data: 'b2s=' }, o),
        201,
      );
      assert.equal(await readFile(join(selected, 'notes/ok.txt'), 'utf8'), 'ok');
      await assert.rejects(readFile(join(f.cwd, 'proof.txt')), { code: 'ENOENT' });
      // A different directory at the old name must not reuse the already-open coding store.
      await rename(selected, selected + '-parked');
      await mkdir(selected);
      assert.equal((await a('sessions', 'GET', undefined, o)).status, 409);
      assert.equal((await mkdirAt()).status, 409);
    } finally {
      if (cli.exitCode === null && !cli.signalCode) cli.kill('SIGTERM');
      await exit;
    }
  },
);

test('a scoped grant is not a catalog entry; a bad or ambiguous startup does not strand the workspace lock', async (t) => {
  const f = await fixture(t),
    other = join(f.base, 'private');
  await mkdir(other);
  await seed(other);
  await assert.rejects(f.start({ mode: 'coding', codingProjects: [other] }), /不能混用/);
  await assert.rejects(f.start({ codingProjects: ['relative'] }), /绝对目录/);
  const a = client(await f.start({ codingProjects: [other] }));
  const l = await ok(await a('library'));
  assert.deepEqual(
    l.projects.map((p) => p.path),
    [f.cwd],
  );
  assert.equal((await ok(await a('sessions'))).mode, 'read-only');
});
