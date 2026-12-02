// Real Pi SDK + a loopback-only OpenAI-compatible fixture. No paid model requests.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export async function fixture(t, { nextToolCall } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'pi-vue-desk-test-'));
  const cwd = join(base, 'workspace'), agentDir = join(base, 'agent');
  await Promise.all([mkdir(cwd), mkdir(agentDir)]);
  const oldDir = process.env.PI_CODING_AGENT_DIR, oldOffline = process.env.PI_OFFLINE;
  process.env.PI_CODING_AGENT_DIR = agentDir; process.env.PI_OFFLINE = '1';
  const requests = [];
  const provider = createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); res.end(); return; }
    let input = ''; for await (const chunk of req) input += chunk;
    const payload = JSON.parse(input);
    requests.push(payload);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    function frame(delta, finish_reason = null) {
      res.write('data: ' + JSON.stringify({ id: 'fixture-1', object: 'chat.completion.chunk', created: 123, model: 'desk-test', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    }
    const call = nextToolCall?.(payload);
    if (call) {
      frame({ role: 'assistant', tool_calls: [{ index: 0, id: 'fixture-call', type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] });
      frame({}, 'tool_calls'); res.end('data: [DONE]\n\n'); return;
    }
    frame({ role: 'assistant', content: 'Hello ' });
    if (JSON.stringify(payload.messages.at(-1)).includes('WAIT_FOR_STOP')) return;
    const timer = setTimeout(() => { frame({ content: 'from local Pi.' }); frame({}, 'stop'); res.end('data: [DONE]\n\n'); }, 80);
    res.once('close', () => clearTimeout(timer));
  });
  provider.listen(0, '127.0.0.1'); await once(provider, 'listening');
  await writeFile(join(agentDir, 'models.json'), JSON.stringify({ providers: { 'desk-fixture': {
    baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, api: 'openai-completions', apiKey: 'local-test-only', models: [{ id: 'desk-test' }],
  } } }));
  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ defaultProvider: 'desk-fixture', defaultModel: 'desk-test', cacheWarming: 'off', retry: { enabled: false } }));
  const desks = [];
  t.after(async () => {
    try { for (const d of desks) await d.close(); } finally {
      const drained = new Promise(resolve => provider.close(resolve)); provider.closeAllConnections(); await drained;
      if (oldDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = oldDir;
      if (oldOffline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = oldOffline;
      await rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  });
  return { base, cwd, agentDir, requests, async start(opts = {}) {
    const { startDesk } = await import('../dist/http.js');
    const desk = await startDesk({ cwd, agentDir, port: 0, ...opts }); desks.push(desk); return desk;
  } };
}
export function client(desk) {
  const url = new URL(desk.url);
  const token = new URLSearchParams(url.hash.slice(1)).get('key');
  return (path, method = 'GET', content, options = {}) => fetch(url.origin + '/api/' + path, {
    ...options, method, headers: { Authorization: `Bearer ${token}`, ...(content === undefined ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
    body: content === undefined ? undefined : JSON.stringify(content),
  });
}
export async function ok(res, status = 200) { const data = await res.json(); assert.equal(res.status, status, JSON.stringify(data)); return data; }
export async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(30); }
  assert.fail('Timed out waiting for expected state');
}
