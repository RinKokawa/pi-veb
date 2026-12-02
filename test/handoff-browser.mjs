import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { client, fixture, ok } from './fixture.mjs';

test(
  'open native history → type directly → review an outside change → send on the original (or explicitly copy)',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t);
    const { SessionManager } = await import('@earendil-works/pi-coding-agent');
    const m = SessionManager.create(f.cwd);
    const add = (manager, content) => manager.appendMessage({ role: 'user', content, timestamp: Date.now() });
    add(m, 'terminal first');
    m.appendSessionInfo('原生接力测试');
    const path = m.getSessionFile(),
      before = await readFile(path);
    const desk = await f.start(),
      api = client(desk);
    const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(desk.url);
      const list = page.getByRole('navigation', { name: '会话列表' }),
        row = list.getByRole('button', { name: /原生接力测试/ }),
        more = list.locator('.session-wrap.current').getByRole('button', { name: '更多会话操作' }),
        actions = page.getByRole('dialog', { name: '会话操作', exact: true });
      await row.click();
      await page.getByText('terminal first', { exact: true }).waitFor();
      const alias = new URL(page.url()).searchParams.get('session');
      assert.match(alias, /^pi-/);
      assert.deepEqual(await readFile(path), before);
      const input = page.getByRole('textbox', { name: '消息', exact: true }),
        send = page.getByRole('button', { name: '发送', exact: true });
      await input.fill('my unsent handoff');
      add(SessionManager.open(path), 'new terminal message');
      // Merely inspecting the menu must not accept the outside change on the user's behalf.
      await more.click();
      await actions.getByText(/请勿与终端同时发送/).waitFor();
      await page.keyboard.press('Escape');
      await send.click();
      await page.getByText(/草稿已保留/).waitFor();
      await page.getByText('new terminal message', { exact: true }).waitFor();
      assert.equal(await input.inputValue(), 'my unsent handoff');
      assert.equal(f.requests.length, 0);
      await send.click();
      await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
      await page.waitForFunction(
        () => !document.querySelector('.send.stop') && document.querySelector('textarea')?.value === '',
      );
      assert.equal(await row.count(), 1);
      assert.equal((await ok(await api('sessions'))).sessions.length, 0);
      assert.ok(
        SessionManager.open(path)
          .getBranch()
          .some((e) => e.type === 'message' && e.message.role === 'assistant'),
      );
      await input.fill('keep my draft on refresh');
      await more.click();
      add(SessionManager.open(path), 'seen on refresh');
      const latest = await readFile(path);
      await actions.getByRole('button', { name: '刷新记录', exact: true }).click();
      await page.getByText('seen on refresh', { exact: true }).waitFor();
      assert.equal(await input.inputValue(), 'keep my draft on refresh');
      assert.deepEqual(await readFile(path), latest);
      await page.reload();
      await page.getByText('my unsent handoff', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('session'), alias);
      await page.setViewportSize({ width: 390, height: 800 });
      await mkdir('test-results/ui', { recursive: true });
      await page.screenshot({ path: 'test-results/ui/native-handoff.png' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const original = await readFile(path);
      await page.getByRole('button', { name: '显示侧边栏' }).click();
      await more.click();
      await actions.getByRole('button', { name: '创建独立副本', exact: true }).click();
      await page.getByRole('heading', { name: '原生接力测试 · 副本' }).waitFor();
      assert.notEqual(new URL(page.url()).searchParams.get('session'), alias);
      assert.deepEqual(await readFile(path), original);
      await page.getByRole('button', { name: '显示侧边栏' }).click();
      await more.click();
      await actions.waitFor();
      assert.equal(await actions.getByRole('button', { name: '刷新记录' }).count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
