import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fixture, client, ok } from './fixture.mjs';

// Match the real preview: the bookmarked native conversation is NOT in the CLI's startup cwd.
test(
  'one origin, bookmarked secondary native conversation: choose full, switch project, and return without starting another instance',
  { timeout: 50000 },
  async (t) => {
    const f = await fixture(t),
      { SessionManager } = await import('@earendil-works/pi-coding-agent');
    const develop = join(f.base, 'develop'),
      archived = join(f.base, 'history-only');
    for (const [path, name] of [
      [develop, 'Working session'],
      [archived, 'History session'],
    ]) {
      await mkdir(path);
      const m = SessionManager.create(path);
      m.appendMessage({ role: 'user', content: name, timestamp: Date.now() });
    }
    const desk = await f.start({ piProjects: true, codingProjects: [f.cwd, develop] });
    const a = client(desk),
      l = await ok(await a('library'));
    const row = l.sessions.find((r) => r.title === 'Working session');
    const url = new URL(desk.url);
    url.searchParams.set('project', row.project);
    url.searchParams.set('session', row.id);
    const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      colorScheme: 'dark',
    });
    page.setDefaultTimeout(9000);
    await page.addInitScript(() => localStorage.setItem('desk.sidebar.list', 'recent'));
    await page.goto(url.href);
    const nav = page.getByRole('complementary', { name: '项目导航' }),
      list = nav.getByRole('navigation', { name: '会话列表' });
    const pick = page.getByRole('button', { name: '更改工具预设' }),
      dlg = page.getByRole('dialog', { name: '工具预设' }),
      option = (n) => dlg.getByRole('button', { name: n, exact: true });
    const fileButton = nav.getByRole('button', { name: '新建文件夹', exact: true }),
      chat = page.getByRole('region', { name: '聊天记录' });
    await chat.getByText('Working session', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /受限模式|编码模式|工作区权限/ }).count(), 0);
    assert.ok(await fileButton.isEnabled());
    await pick.click();
    assert.ok(await option('default').isEnabled());
    assert.ok(await option('full').isEnabled());
    await mkdir('test-results/ui', { recursive: true });
    await page.screenshot({ path: 'test-results/ui/scoped-working-session.png' });
    await option('full').click();
    await pick.filter({ hasText: 'full' }).waitFor();
    const input = page.getByRole('textbox', { name: '消息', exact: true });
    await input.fill('keep working draft');
    await list.getByRole('button', { name: /History session/ }).click();
    await chat.getByText('History session', { exact: true }).waitFor();
    assert.equal(await fileButton.isEnabled(), false);
    await pick.click();
    assert.equal(await option('full').isEnabled(), false);
    await page.keyboard.press('Escape');
    await list.getByRole('button', { name: /Working session/ }).click();
    await chat.getByText('Working session', { exact: true }).waitFor();
    await pick.filter({ hasText: 'full' }).waitFor();
    assert.ok(await fileButton.isEnabled());
    assert.equal(await input.inputValue(), 'keep working draft');
    assert.equal(new URL(page.url()).origin, url.origin);
    assert.equal(f.requests.length, 0);
  },
);
