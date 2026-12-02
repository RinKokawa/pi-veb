import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, client, ok, until } from './fixture.mjs';
import { populate, primary, alternate, other, readJSON, jsonFile } from './model-fixture.mjs';
import { queryQuota, supportsQuota } from '../dist/model-quota.js';
import { deskSessionDir } from '../dist/store.js';
const row = (v, key) => v.models.find((m) => m.key === key);

test('provider catalog → staged save → real Pi selection/budget; per-project and profile isolation, persistence, concurrent and stale saves', async (t) => {
  const f = await fixture(t),
    { path, settings } = await populate(f);
  const before = await Promise.all([path, settings].map((p) => readFile(p)));
  const child = join(f.cwd, 'child');
  await mkdir(join(child, '.pi'), { recursive: true });
  await jsonFile(join(child, '.pi', 'settings.json'), {
    enabledModels: [other],
    defaultTools: ['bash'],
    somePrivateField: 'do-not-project-this',
  });
  const desk = await f.start(),
    api = client(desk);
  const v = await ok(await api('models'));
  assert.equal(v.providers.find((p) => p.id === 'desk-fixture').name, 'Local Studio');
  assert.equal(v.providers.find((p) => p.id === 'desk-fixture').custom, true);
  assert.equal(row(v, alternate).enabled, true, 'Pi glob matches nested id');
  assert.doesNotMatch(
    JSON.stringify(v),
    /local-test-only|signed-out-provider|http:\/\/127\.0\.0\.1|apiKey|baseUrl/,
  );
  const save = (revision, edits) => api('models/preferences', 'PATCH', { revision, edits });
  assert.equal((await save(v.revision, [{ key: primary, contextOverride: 1.5 }])).status, 400);
  assert.equal((await save(v.revision, [{ key: 'no/such-model', enabled: true }])).status, 400);
  assert.equal(
    (
      await save(
        v.revision,
        v.models.filter((m) => m.enabled).map((m) => ({ key: m.key, enabled: false })),
      )
    ).status,
    409,
  );
  const create = async (a) => 'sessions/' + (await ok(await a('sessions', 'POST', {}), 201)).id;
  const live = await create(api);
  assert.equal((await ok(await api(live))).contextWindow, 128000);
  const view = await ok(
    await save(v.revision, [
      { key: primary, contextOverride: 80800 },
      { key: alternate, enabled: false },
    ]),
  );
  assert.equal(row(view, alternate).enabled, false);
  assert.equal(row(view, primary).contextOverride, 80800);
  assert.equal(
    (await ok(await api(live))).contextWindow,
    128000,
    'saving a draft cannot change an open SDK session',
  );
  const set = (path, value) => api(path + '/controls', 'PATCH', { kind: 'model', value });
  assert.equal((await set(live, alternate)).status, 400);
  assert.ok(!(await ok(await api(live + '/controls'))).models.some((m) => m.key === alternate));
  const beforeThinking = (await ok(await api(live))).thinking;
  await ok(await set(live, primary));
  assert.equal((await ok(await api(live))).contextWindow, 80800);
  assert.equal((await ok(await api(live))).thinking, beforeThinking);
  assert.equal(
    (await ok(await api(live + '/info'))).window,
    80800,
    'used by AgentSession.getContextUsage(), not just printed in settings',
  );
  assert.equal((await save(v.revision, [{ key: other, enabled: false }])).status, 409);
  const results = await Promise.all([
    save(view.revision, [{ key: primary, contextOverride: 77777 }]),
    save(view.revision, [{ key: primary, contextOverride: 88888 }]),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const current = await ok(await api('models'));
  await ok(await save(current.revision, [{ key: primary, enabled: false, contextOverride: null }]));
  const newborn = await create(api);
  assert.equal((await ok(await api(newborn))).model, other, 'disabled default is not silently used');
  const added = await ok(await api('projects', 'POST', { folder: 'child' }));
  const c = await ok(await api('models', 'GET', undefined, { headers: { 'X-Desk-Project': added.id } }));
  assert.match(c.settingsPath, /[\\/]child[\\/]\.pi[\\/]settings\.json$/);
  assert.deepEqual(
    c.models.filter((m) => m.enabled).map((m) => m.key),
    [other],
  );
  assert.equal(c.localEdits, false);
  assert.doesNotMatch(JSON.stringify(c), /do-not-project-this/);
  const separate = client(await f.start({ profile: 'second' }));
  assert.equal(row(await ok(await separate('models')), primary).contextOverride, null);
  await desk.close();
  const api2 = client(await f.start());
  const again = await ok(await api2('models'));
  assert.equal(row(again, primary).enabled, false);
  assert.equal(row(again, primary).contextOverride, null);
  await ok(await api2(newborn + '/messages', 'POST', { text: 'test the scoped startup model' }), 202);
  await until(async () => !(await ok(await api2(newborn))).busy);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].model, 'reviewer');
  assert.deepEqual(
    await Promise.all([path, settings].map((p) => readFile(p))),
    before,
    'all Pi globs, pins, unknown providers, defaults and credentials remain byte-identical',
  );
});
test('catalog refresh sees external changes, rejects outdated edits and never replaces a malformed profile file', async (t) => {
  const f = await fixture(t),
    { path } = await populate(f),
    api = client(await f.start()),
    v = await ok(await api('models'));
  const cfg = await readJSON(path);
  cfg.providers['desk-fixture'].models[0].name = 'New friendly name';
  await jsonFile(path, cfg);
  assert.equal(
    (
      await api('models/preferences', 'PATCH', {
        revision: v.revision,
        edits: [{ key: primary, enabled: false }],
      })
    ).status,
    409,
  );
  assert.equal(row(await ok(await api('models?refresh=1')), primary).label, 'New friendly name');
  const view = join(deskSessionDir(f.cwd, f.agentDir), 'model-view.json');
  await writeFile(view, 'broken');
  assert.equal((await api('models?refresh=1')).status, 422);
  assert.equal(
    (
      await api('models/preferences', 'PATCH', {
        revision: v.revision,
        edits: [{ key: primary, enabled: false }],
      })
    ).status,
    422,
  );
  assert.equal(await readFile(view, 'utf8'), 'broken');
  assert.equal((await ok(await api('sessions'))).sessions.length, 0);
  assert.equal(f.requests.length, 0);
});
test('quota uses only an explicit, fixed official account request; no redirects, raw response, custom endpoint, offline call or provider body in errors', async (t) => {
  const offline = process.env.PI_OFFLINE;
  delete process.env.PI_OFFLINE;
  t.after(() => {
    if (offline === undefined) delete process.env.PI_OFFLINE;
    else process.env.PI_OFFLINE = offline;
  });
  const baseUrl = 'https://api.minimaxi.com/anthropic',
    rt = {
      getProvider: () => ({ baseUrl }),
      getModels: () => [{ baseUrl }],
      hasConfiguredAuth: () => true,
      getAuth: async () => ({
        auth: { apiKey: 'fixture-only', headers: { 'X-Private': 'not-for-account-api' } },
      }),
    };
  let calls = 0;
  const fetcher = async (url, opts) => {
    calls++;
    assert.equal(url, 'https://api.minimaxi.com/v1/token_plan/remains');
    assert.deepEqual(opts.headers, { Authorization: 'Bearer fixture-only' });
    assert.equal(opts.redirect, 'error');
    return Response.json({
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'Coding Plan',
          current_interval_remaining_percent: 61,
          current_weekly_remaining_percent: 84,
          end_time: 1800000000000,
        },
        {
          model_name: 'fixture-only',
          current_interval_usage_count: 25,
          current_interval_total_count: 100,
          current_weekly_status: 3,
        },
      ],
      secret: 'never-forward',
    });
  };
  const r = await queryQuota(rt, 'minimax-cn', fetcher);
  assert.equal(calls, 1);
  assert.equal(r.rows[0].remaining, 61);
  assert.equal(r.rows[1].period, 'weekly');
  assert.deepEqual(r.rows[2], { group: '', period: 'rolling', unit: 'count', count: 25, total: 100 });
  assert.equal(r.rows[3].unit, 'unlimited');
  assert.doesNotMatch(JSON.stringify(r), /fixture-only|never-forward/);
  const bal = await queryQuota(
    { ...rt, getAuth: async () => ({ auth: { apiKey: 'sk-api-just-a-fixture' } }) },
    'minimax-cn',
    async (url) => {
      assert.equal(url, 'https://api.minimaxi.com/account/query_balance');
      return Response.json({ available_amount: '5.60', secret: 'never-forward' });
    },
  );
  assert.deepEqual(bal.rows, [
    { group: '', period: 'balance', unit: 'money', remaining: 5.6, currency: 'CNY' },
  ]);
  const rejected = async (runtime, fn, status) =>
    assert.rejects(
      queryQuota(runtime, 'minimax-cn', fn),
      (e) => e.status === status && !e.message.includes('never-forward'),
    );
  assert.equal(supportsQuota(rt, 'other'), false);
  await rejected({ ...rt, getModels: () => [{ baseUrl: 'https://custom.invalid' }] }, fetcher, 400);
  await rejected(
    { ...rt, getAuth: () => ({ auth: { apiKey: 'fixture-only', baseUrl: 'https://custom.invalid' } }) },
    fetcher,
    422,
  );
  for (const bad of [
    new Response('never-forward', { status: 401 }),
    Response.json({ unknown: 'never-forward' }),
    new Response('x'.repeat(70000)),
  ])
    await rejected(rt, async () => bad, 422);
  process.env.PI_OFFLINE = '1';
  await rejected(rt, fetcher, 400);
  assert.equal(calls, 1);
});
