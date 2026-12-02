import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fixture, client, ok } from './fixture.mjs';
import { populate, readJSON, jsonFile } from './model-fixture.mjs';
import { sample, name } from './display-fixture.mjs';
const btn = (r, name) => r.getByRole('button', { name, exact: true });

test(
  'Models inside the long conversation: provider rail, explicit quota, editable budget and switches, picker scope, reload, phone navigation; zero real network/model calls',
  { timeout: 90000 },
  async (t) => {
    const f = await fixture(t),
      files = await populate(f, true),
      native = sample(f.cwd, { visual: true }),
      before = await readFile(native.file);
    // Exercise the whole account-query path. Stub only the upstream HTTP service, never /api/models or its writes.
    const originalFetch = globalThis.fetch,
      requests = [];
    t.mock.method(globalThis, 'fetch', async (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.hostname === '127.0.0.1') return originalFetch(input, init);
      if (
        url.href === 'https://api.minimaxi.com/v1/token_plan/remains' &&
        init?.headers?.Authorization === 'Bearer fixture-quota-only'
      ) {
        requests.push(url.pathname);
        return Response.json({
          model_remains: [
            {
              model_name: 'Coding Plan',
              current_interval_remaining_percent: 62,
              current_weekly_remaining_percent: 89,
              end_time: Date.now() + 3600000,
              weekly_end_time: Date.now() + 2 * 86400000,
            },
          ],
        });
      }
      throw Error('Unexpected outbound request (blocked by fixture)');
    });
    delete process.env.PI_OFFLINE; // The SDK catalog itself is always opened offline. Only the explicit quota action may call the stub.
    const desk = await f.start(),
      api = client(desk),
      catalog = await ok(await api('models')),
      provider = 'minimax-cn';
    const rows = catalog.models.filter((m) => m.provider === provider),
      n = rows.length;
    assert.ok(n >= 2);
    assert.ok(catalog.providers.find((p) => p.id === provider)?.quota);
    const lib = await ok(await api('library')),
      session = lib.sessions.find((r) => r.title === name),
      url = new URL(desk.url);
    url.searchParams.set('session', session.id);
    const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 2552, height: 1282 },
      deviceScaleFactor: 1.5,
      locale: 'zh-CN',
      colorScheme: 'dark',
    });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url.href);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    const draft = page.getByRole('textbox', { name: '消息', exact: true });
    await draft.fill('模型页验收草稿');
    const nav = page.getByRole('complementary', { name: '项目导航' }),
      open = () => btn(nav, '模型').click(),
      d = page.getByRole('dialog', { name: '设置', exact: true });
    await open();
    const p = d.locator('.provider-row[title="minimax-cn"]');
    await p.click();
    assert.equal(await d.locator('.provider-models li').count(), n);
    assert.equal(await d.locator('.provider-row').count(), catalog.providers.length);
    assert.equal(await d.locator('.model-sidebar').evaluate((e) => e.getBoundingClientRect().width), 240);
    assert.equal(Math.round((await d.boundingBox()).width), 1080);
    assert.deepEqual(requests, []);
    await btn(d, '查询提供方额度').click();
    await d.getByText('剩余 62%', { exact: false }).waitFor();
    assert.deepEqual(requests, ['/v1/token_plan/remains']);
    await mkdir('test-results/ui', { recursive: true });
    await page.screenshot({ path: 'test-results/ui/models-providers-dark.png' });
    const context = d.getByRole('textbox', { name: `${rows[1].label} 的上下文窗口`, exact: true }),
      store = btn(d, '保存');
    assert.equal(await store.isDisabled(), true);
    await context.fill('0');
    assert.equal(await context.getAttribute('aria-invalid'), 'true');
    assert.equal(await store.isDisabled(), true);
    await context.fill('123456');
    await btn(d, '全部关闭').click();
    assert.equal(await d.getByRole('switch', { checked: true }).count(), 0);
    await btn(d, '全部开启').click();
    assert.equal(await d.getByRole('switch', { checked: true }).count(), n);
    await d.getByRole('switch', { name: `启用 ${rows[0].label}`, exact: true }).click();
    assert.equal(
      (await ok(await api('models'))).models.find((m) => m.key === rows[0].key).enabled,
      true,
      'edits are staged until Save',
    );
    page.once('dialog', (alert) => alert.dismiss());
    await btn(d, '关闭面板').click();
    assert.equal(await context.inputValue(), '123456');
    await store.click();
    await d.getByText('模型设置已保存。').waitFor();
    const saved = await ok(await api('models'));
    assert.equal(saved.models.find((m) => m.key === rows[0].key).enabled, false);
    assert.equal(saved.models.find((m) => m.key === rows[1].key).contextOverride, 123456);
    await btn(d, '关闭面板').click();
    assert.equal(await draft.inputValue(), '模型页验收草稿');
    await btn(page, '选择模型').click();
    const picker = page.getByRole('dialog', { name: '选择模型' });
    await picker.locator('.pick-row').first().waitFor();
    const option = (m) => btn(picker, `${m.label} ${m.key}`);
    assert.equal(await option(rows[0]).count(), 0);
    await option(rows[1]).waitFor();
    await btn(picker, '关闭选择器').click();
    await open();
    await p.click();
    assert.equal(await context.inputValue(), '123456');
    await btn(d, '启用全部模型').click();
    assert.equal(await d.getByRole('switch', { checked: true }).count(), n);
    await btn(d, '撤销更改').click();
    assert.equal(await d.getByRole('switch', { checked: true }).count(), n - 1);
    await btn(d, '在 Pi 中添加提供方').click();
    await d.getByText(/\/login/).waitFor();
    const cfg = await readJSON(files.path);
    cfg.providers['local-review'].name = 'Review Reloaded';
    await jsonFile(files.path, cfg);
    await btn(d, '刷新模型目录').click();
    await d.locator('.provider-row').filter({ hasText: 'Review Reloaded' }).waitFor();
    await btn(d, '关闭面板').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await btn(page, '显示侧边栏').click();
    await open();
    await p.click();
    await context.waitFor();
    assert.equal(await context.inputValue(), '123456');
    assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: 'test-results/ui/models-providers-phone.png' });
    await d.locator('.model-identity').nth(1).click();
    await d.getByText(rows[1].key, { exact: true }).waitFor();
    await page.goBack();
    await context.waitFor();
    await page.goBack();
    await p.waitFor();
    await btn(d, '关闭面板').click();
    await d.waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).searchParams.get('session'), session.id);
    assert.equal(await draft.inputValue(), '模型页验收草稿');
    assert.equal(f.requests.length, 0);
    assert.deepEqual(await readFile(native.file), before);
    assert.deepEqual(errors, []);
  },
);
