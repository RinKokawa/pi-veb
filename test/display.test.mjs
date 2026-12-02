import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, utimes, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, client, ok } from './fixture.mjs';
import { sample, name, hidden, usage, other } from './display-fixture.mjs';
import { tailBranch, recordedMeter } from '../dist/recorded-meter.js';
import { lineOf } from '../dist/transcript.js';
test('13 MiB original: middle rename, true activity (not mtime), archived flags, paired tool IDs, compaction, model and actual branch totals without mutating the source', async (t) => {
  const f = await fixture(t),
    x = sample(f.cwd, { long: true });
  const sibling = other(f.cwd, 'archived row', Date.now() - 12 * 86400000);
  const flagFile = join(f.agentDir, 'pi-web-session-state.json'),
    when = Date.now(),
    flag = {
      version: 1,
      sessions: {
        [sibling.getSessionId()]: { archivedAt: when },
        [x.m.getSessionId()]: { archivedAt: x.now - 1 },
        'unauthorized-123': { archivedAt: when },
      },
      readAt: { dontExpose: hidden },
    };
  await writeFile(flagFile, JSON.stringify(flag));
  const before = await readFile(x.file);
  assert.ok(before.length > 12 * 1024 * 1024);
  await utimes(x.file, when / 1000 + 86400, when / 1000 + 86400);
  const a = client(await f.start({ piProjects: true }));
  const l = await ok(await a('library')),
    r = l.sessions.find((s) => s.title === name);
  assert.ok(r);
  assert.equal(r.updated, x.last);
  assert.ok(r.archivedAt < r.updated);
  assert.equal(l.sessions.filter((s) => s.archivedAt >= s.updated).length, 1);
  assert.doesNotMatch(JSON.stringify(l), /unauthorized-123|PRIVATE_FIXTURE/);
  const v = await ok(await a('native/' + r.id));
  assert.equal(v.title, name);
  assert.equal(v.updated, x.last);
  assert.equal(v.model, 'desk-fixture/desk-test');
  assert.equal(v.thinking, 'high');
  assert.equal(v.fragment, false);
  assert.equal(v.meter.usage.output, usage.output * 4);
  assert.equal(v.meter.context, usage.totalTokens);
  assert.equal(v.messages.find((m) => m.compaction).compaction.tokens, 256709);
  const first = v.messages.find((m) => m.calls);
  assert.ok(first.thought);
  assert.equal(first.calls[0].file, 'src/library.ts');
  assert.equal(first.text, '先核对侧栏和对话记录。');
  assert.equal(v.messages.find((m) => m.result).result.key, first.calls[1].key);
  assert.ok(!JSON.stringify(v).includes(hidden));
  assert.deepEqual(before, await readFile(x.file));
  assert.deepEqual(JSON.parse(await readFile(flagFile)), flag);
  assert.equal(f.requests.length, 0);
});

test('optional reference index is only a cache: mismatched fingerprint/identity cannot name or authorize a row; corrupt optional files do not break native browsing', async (t) => {
  const f = await fixture(t),
    m = other(f.cwd, 'own first', 123456);
  const file = m.getSessionFile(),
    s = await stat(file),
    index = join(f.agentDir, 'pi-web-session-index.json');
  const make = (id, size) =>
    JSON.stringify({
      version: 1,
      entries: {
        [file]: {
          fp: { size, mtimeMs: s.mtimeMs },
          info: {
            path: file,
            cwd: f.cwd,
            id,
            modified: new Date(123456).toISOString(),
            name: 'forged stale',
            firstMessage: 'own',
          },
        },
        'external-path': { info: { cwd: 'new-dir-DO-NOT-GRANT', name: hidden } },
      },
    });
  await writeFile(index, make(m.getSessionId() + '-other', s.size));
  await writeFile(join(f.agentDir, 'pi-web-session-state.json'), '{bad');
  let d = await f.start({ piProjects: true }),
    a = client(d);
  let l = await ok(await a('library'));
  assert.equal(l.sessions[0].title, 'own first');
  assert.equal(l.projects.length, 1);
  assert.ok(!JSON.stringify(l).includes(hidden));
  await d.close();
  await writeFile(index, make(m.getSessionId(), s.size + 1));
  a = client(await f.start({ piProjects: true }));
  l = await ok(await a('library'));
  assert.equal(l.sessions[0].updated, 123456);
  assert.equal(l.sessions[0].title, 'own first');
});

test('tail follows parent links, not physical neighbors; usage excludes sibling branch, paths/commands/signatures never bypass display projection', () => {
  const row = (id, parentId, n) => ({
    id,
    parentId,
    type: 'message',
    message: {
      role: 'assistant',
      model: 'model',
      provider: 'local',
      usage: { ...usage, output: n },
      content: [],
    },
  });
  const entries = [row('first', 'outside-window', 1), row('sibling', 'first', 194), row('leaf', 'first', 3)];
  const branch = tailBranch(entries);
  assert.deepEqual(
    branch.map((r) => r.id),
    ['first', 'leaf'],
  );
  assert.equal(recordedMeter(branch).usage.output, 4);
  const args = [
    ['read', '/outside/path/guide.md'],
    ['write', '.secrets/token.txt'],
    ['edit', '../private.js'],
    ['bash', 'normal.js'],
    ['read', 'auth.json'],
  ];
  const d = lineOf(
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: hidden, signature: hidden },
        ...args.map(([name, path], i) => ({
          type: 'toolCall',
          name,
          id: hidden + i,
          arguments: { path, newText: hidden, command: hidden },
        })),
      ],
    },
    '/work',
  );
  assert.deepEqual(
    d.calls.map((c) => c.file),
    ['guide.md', undefined, undefined, undefined, undefined],
  );
  assert.ok(!JSON.stringify(d).includes(hidden));
});
