import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { client, fixture, ok } from './fixture.mjs';

for (const mode of ['read-only', 'coding']) {
  test(
    `preset picker (${mode}): all five rows, real startup ceiling and selection, no writes on inspection`,
    { timeout: 45000 },
    async (t) => {
      const f = await fixture(t),
        desk = await f.start({ mode }),
        api = client(desk);
      const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
      t.after(() => browser.close());
      const page = await browser.newPage({
        viewport: mode === 'coding' ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        locale: 'zh-CN',
        colorScheme: 'dark',
      });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(desk.url);
      await page.locator('.workspace-chip').filter({ hasText: 'workspace' }).waitFor();
      const switcher = page.getByRole('button', { name: '更改工具预设', exact: true });
      const dialog = page.getByRole('dialog', { name: '工具预设' });
      const option = (id) => dialog.getByRole('button', { name: id, exact: true });
      await switcher.click();
      await option('full').waitFor();
      assert.deepEqual(
        await dialog.locator('.preset-row').evaluateAll((ns) => ns.map((n) => n.getAttribute('aria-label'))),
        ['configured', 'chat-only', 'read-only', 'default', 'full'],
      );
      assert.equal(await option('configured').getAttribute('aria-pressed'), 'true');
      assert.equal(await option('default').isEnabled(), mode === 'coding');
      assert.equal(await option('full').isEnabled(), mode === 'coding');
      assert.ok((await option('default').innerText()).includes('bash'));
      assert.ok((await option('full').innerText()).includes('grep'));
      if (mode === 'read-only') await dialog.getByText('当前项目只读。', { exact: true }).waitFor();
      const box = await dialog.boundingBox();
      assert.ok(
        box.x >= 0 &&
          box.x + box.width <= page.viewportSize().width &&
          box.y >= 0 &&
          box.y + box.height <= page.viewportSize().height,
      );
      await mkdir('test-results/ui', { recursive: true });
      await page.screenshot({ path: `test-results/ui/presets-${mode}.png` });
      await option('configured').click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await ok(await api('sessions'))).sessions.length, 0);
      const input = page.getByRole('textbox', { name: '消息', exact: true });
      await input.fill('keep the draft');
      for (const id of mode === 'coding'
        ? ['full', 'default', 'configured', 'chat-only']
        : ['read-only', 'chat-only', 'configured']) {
        await switcher.click();
        await option(id).click();
        await switcher.filter({ hasText: id === 'chat-only' ? '仅聊天' : id }).waitFor();
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await input.inputValue(), 'keep the draft');
      }
      assert.equal((await ok(await api('sessions'))).sessions.length, 1);
      assert.equal(f.requests.length, 0);
      assert.deepEqual(errors, []);
    },
  );
}
