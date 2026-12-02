import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fixture, client, ok } from './fixture.mjs';
import { sample, other, name, hidden } from './display-fixture.mjs';
const btn = (r, name) => r.getByRole('button', { name, exact: true });
test(
  'same long dark conversation at reference size: dates and real name, tool pairing, process disclosure, compaction, recorded cost/model, resizable rail and compact phone',
  { timeout: 65000 },
  async (t) => {
    const f = await fixture(t),
      x = sample(f.cwd, { visual: true });
    const now = Date.now(),
      at = (back) => {
        const d = new Date(now);
        d.setDate(d.getDate() - back);
        d.setHours(12, 0, 0, 0);
        return +d;
      };
    const lost = other(f.cwd, '已归档的旧实验', at(8));
    const flags = join(f.agentDir, 'pi-web-session-state.json');
    await writeFile(
      flags,
      JSON.stringify({ version: 1, sessions: { [lost.getSessionId()]: { archivedAt: now } } }),
    );
    const original = await readFile(flags);
    const folders = ['文档站', '移动端', '服务端'];
    const topics = [
      '整合项目导航',
      '检查数据加载',
      '修复文件预览',
      '工作区切换流程',
      '对齐桌面侧栏',
      '验证会话标题',
      '复查终端接力',
    ];
    for (const [i, folder] of folders.entries()) {
      const dir = join(f.base, folder);
      await mkdir(dir);
      for (let j = 0; j < 7; j++)
        other(
          dir,
          topics[(i + j) % topics.length] + ' · ' + folder,
          at(j < 3 ? 0 : j - 2) + (i * 7 + j) * 500,
        );
    }
    const desk = await f.start({ piProjects: true }),
      a = client(desk),
      l = await ok(await a('library')),
      r = l.sessions.find((r) => r.title === name);
    const url = new URL(desk.url);
    url.searchParams.set('session', r.id);
    const b = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    t.after(() => b.close());
    const ctx = await b.newContext({
      viewport: { width: 2552, height: 1282 },
      deviceScaleFactor: 1.5,
      locale: 'zh-CN',
      colorScheme: 'dark',
    });
    await ctx.addInitScript(() => {
      localStorage.setItem('desk.sidebar.list', 'recent');
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url.href);
    const log = page.getByRole('region', { name: '聊天记录' }),
      nav = page.getByRole('complementary', { name: '项目导航' }),
      list = nav.getByRole('navigation', { name: '会话列表' });
    await page.getByRole('heading', { name }).waitFor();
    await log.locator('.file-refs button').first().waitFor();
    await log.getByText('会话已压缩', { exact: true }).waitFor();
    await log.getByText('压缩前 256,709 Token').waitFor();
    await page.locator('.header-meter .usage-strip').waitFor();
    assert.ok((await page.locator('.header-meter').innerText()).includes('$'));
    assert.ok((await btn(page, '选择模型').innerText()).includes('desk-test'));
    assert.equal(await log.getByText('[read]', { exact: true }).count(), 0);
    assert.equal(await log.getByText('[bash]', { exact: true }).count(), 0);
    const card = log
      .locator('details.tool-card')
      .filter({ has: page.locator('summary', { hasText: 'web/App.vue' }) });
    assert.equal(await card.count(), 1);
    await card.locator('summary').click();
    await card.getByText('the second call returned first', { exact: true }).waitFor();
    await card.locator('summary').click();
    const disclosure = log.locator('details.process-group').filter({ hasText: 'web/TranscriptStep.vue' });
    assert.equal(await disclosure.count(), 1);
    assert.equal(await disclosure.getAttribute('open'), null);
    await log.getByRole('button', { name: 'TranscriptStep.vue', exact: true }).click();
    assert.notEqual(await disclosure.getAttribute('open'), null);
    await disclosure.locator(':scope > summary').click();
    assert.ok(!(await log.textContent()).includes(hidden));
    await page.locator('.transcript').evaluate((el) => (el.scrollTop = el.scrollHeight));
    const today = btn(list, '今天');
    assert.ok(/今天\s*·\s*\d+/.test(await today.innerText()));
    assert.equal(await list.getByRole('button', { name: /已归档的旧实验/ }).count(), 0);
    const side = await nav.boundingBox(),
      files = await nav.locator('.tree').boundingBox(),
      text = await log.locator('.chat-column').boundingBox(),
      box = await page.locator('.input-box').boundingBox();
    assert.equal(side.width, 308);
    assert.ok(files.y > 1282 * 0.62 && files.y < 1282 * 0.7);
    assert.ok(
      Math.abs(text.x - box.x) < 3 && Math.abs(text.width - box.width) < 2,
      'body, answer and composer share one column',
    );
    await mkdir('test-results/ui', { recursive: true });
    await page.screenshot({ path: 'test-results/ui/display-dark-reference.png' });
    const w = page.getByRole('separator', { name: '调整侧栏宽度' }),
      h = page.getByRole('separator', { name: '调整文件区高度' });
    await w.focus();
    await w.press('ArrowRight');
    await h.focus();
    await h.press('ArrowUp');
    const resized = (await nav.locator('.tree').boundingBox()).height;
    assert.ok(resized >= files.height + 10, `live file pane: ${files.height} -> ${resized}`);
    await page.reload();
    await log.locator('details.tool-card').first().waitFor();
    assert.equal(Math.round((await nav.boundingBox()).width), 320);
    const restoredHeight = (await nav.locator('.tree').boundingBox()).height;
    assert.ok(Math.abs(restoredHeight - resized) < 2, `restored file pane: ${resized} -> ${restoredHeight}`);
    await w.dblclick();
    assert.equal(Math.round((await nav.boundingBox()).width), 308);
    await btn(page, '受限模式').click();
    await page.getByRole('dialog', { name: '工作区权限' }).waitFor();
    await page.keyboard.press('Escape');
    await btn(page, '分支').click();
    await page.getByRole('dialog', { name: '会话分支' }).getByText('此会话没有其他分支。').waitFor();
    await btn(page, '关闭面板').click();
    await list.getByRole('button', { name: /已归档 · 1/ }).click();
    const restored = list.locator('.session-wrap').filter({ hasText: '已归档的旧实验' });
    await restored.hover();
    await btn(restored, '取消归档').click();
    await list.getByRole('button', { name: /已归档的旧实验/ }).waitFor();
    assert.deepEqual(await readFile(flags), original);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.transcript').evaluate((el) => (el.scrollTop = el.scrollHeight));
    await btn(page, '原生会话操作').click();
    await page
      .getByRole('dialog', { name: '原生会话接力' })
      .getByText(/请勿与终端同时发送/)
      .waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: 'test-results/ui/display-dark-phone.png' });
    assert.deepEqual(errors, []);
    assert.equal(f.requests.length, 0);
  },
);
