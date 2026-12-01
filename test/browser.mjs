import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './fixture.mjs';

test(
  'Vue on a real browser: chat, stop, titles, second tab, refresh and mobile width',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t),
      desk = await f.start();
    const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    try {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // A slow new-session request must not accept keystrokes into the previous draft.
      let releaseCreation;
      const pendingCreation = new Promise((done) => {
        releaseCreation = done;
      });
      await page.route('**/api/sessions', async (route) => {
        if (route.request().method() === 'POST') await pendingCreation;
        await route.continue();
      });
      await page.goto(desk.url);
      await page.getByRole('button', { name: /新建会话/ }).click();
      try {
        assert.equal(await page.getByRole('textbox', { name: '消息' }).isEditable(), false);
      } finally {
        releaseCreation();
      }
      assert.equal(new URL(page.url()).hash, '');
      const title = '检查每个浏览器标签是否都显示正确的会话标题 WAIT_FOR_STOP';
      await page.getByRole('textbox', { name: '消息' }).fill(title);
      await page.getByRole('button', { name: '发送', exact: true }).click();
      await page.getByText('Hello', { exact: true }).waitFor();
      await page.getByRole('button', { name: '停止生成' }).click();
      await page.getByRole('heading', { name: title, exact: true }).waitFor();
      await page.getByRole('textbox', { name: '消息' }).fill('second message');
      await page.getByRole('textbox', { name: '消息' }).press('Enter');
      await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
      await page.waitForFunction((full) => document.title.includes('·') && document.title !== full, title);
      // Headless browsers do not consistently background other pages. Exercise blur explicitly.
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await wait(740);
      assert.equal(await page.title(), title);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(() => document.title.includes('·'));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await wait(740);
      assert.equal(await page.title(), title);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.getByRole('button', { name: '会话操作', exact: true }).click();
      await page.getByRole('button', { name: '重命名' }).click();
      await page.getByRole('textbox', { name: '会话名称' }).fill('短标题');
      await page.getByRole('button', { name: '保存' }).click();
      await wait(740);
      assert.equal(await page.title(), '短标题');
      await page.getByRole('button', { name: '会话操作', exact: true }).click();
      const [other] = await Promise.all([
        ctx.waitForEvent('page'),
        page.getByRole('button', { name: '新标签打开' }).click(),
      ]);
      await other.getByText('Hello from local Pi.', { exact: true }).waitFor();
      assert.equal(await other.title(), '短标题');
      assert.equal(new URL(other.url()).hash, '');
      await page.getByRole('button', { name: /新建会话/ }).click();
      await page.getByRole('heading', { name: '新会话', exact: true }).waitFor();
      assert.notEqual(new URL(page.url()).search, new URL(other.url()).search);
      await page.keyboard.press('Control+k');
      const filter = page.getByRole('textbox', { name: '筛选会话' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '筛选会话');
      await filter.fill('短标题');
      await page
        .getByRole('navigation', { name: '会话列表' })
        .getByRole('button', { name: /短标题/ })
        .click();
      await page.reload();
      await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
      await page.setViewportSize({ width: 390, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

test(
  'notebook cover, on-demand right index, file tabs, reading log and compact navigation',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t);
    const cwd = join(f.cwd, 'nested-project-'.repeat(5), 'field-notes');
    await mkdir(join(cwd, 'web'), { recursive: true });
    await writeFile(join(cwd, 'web', 'guide.md'), '# My guide\n\n**Markdown preview**');
    await writeFile(join(cwd, 'web', 'index.txt'), 'A second reference file');
    const desk = await f.start({ cwd }),
      b = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    try {
      const page = await b.newPage({
        viewport: { width: 1440, height: 900 },
        locale: 'zh-CN',
        colorScheme: 'light',
      });
      page.setDefaultTimeout(8000);
      await page.goto(desk.url);
      await page.getByRole('button', { name: '切换项目' }).filter({ hasText: 'field-notes' }).waitFor();
      assert.equal(await page.locator('.index-pane').isVisible(), false);
      const mast = await page.getByRole('banner').boundingBox(),
        cover = await page.locator('.cover').boundingBox(),
        draft = await page.locator('.input-box').boundingBox(),
        recent = await page.getByRole('region', { name: '最近手记' }).boundingBox();
      assert.equal(mast.x, 0);
      assert.equal(Math.round(mast.width), 1440);
      assert.ok(cover.y >= mast.height && draft.y >= cover.y + cover.height);
      assert.ok(
        draft.x + draft.width < recent.x,
        'recent index sits beside the writing surface, not in a permanent rail',
      );
      await mkdir('test-results/ui', { recursive: true });
      await page.screenshot({ path: 'test-results/ui/welcome.png' });
      await page.getByRole('button', { name: '浏览文件' }).click();
      const pane = await page.locator('.index-pane').boundingBox(),
        treeBar = await page.locator('.tree-head').boundingBox();
      assert.ok(pane.x >= 900 && Math.round(pane.x + pane.width) === 1440);
      assert.ok(
        treeBar.x + treeBar.width <= pane.x + pane.width,
        'a long project path stays inside its index',
      );
      await page.getByRole('button', { name: 'web', exact: true }).click();
      await page.getByRole('button', { name: 'guide.md', exact: true }).click();
      await page.getByRole('heading', { name: 'My guide' }).waitFor();
      await page.getByRole('button', { name: '返回文件目录' }).click();
      await page.getByRole('button', { name: 'index.txt', exact: true }).click();
      await page.getByText('A second reference file').waitFor();
      await page.getByRole('button', { name: 'guide.md', exact: true }).click();
      await page.getByRole('heading', { name: 'My guide' }).waitFor();
      await page.screenshot({ path: 'test-results/ui/file-preview.png' });
      await page.getByRole('button', { name: '关闭文件面板' }).click();
      const input = page.getByRole('textbox', { name: '消息', exact: true });
      await input.fill('@gui');
      await page.getByRole('button', { name: '@web/guide.md' }).click();
      assert.match(await input.inputValue(), /@web\/guide.md/);
      await input.fill('hello from landing');
      await input.press('Enter');
      await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
      await page.getByRole('button', { name: '发送', exact: true }).waitFor();
      const log = await page.getByRole('region', { name: '聊天记录' }).boundingBox();
      assert.ok((await page.locator('.input-box').boundingBox()).y >= log.y + log.height - 1);
      assert.equal(await page.locator('.entry-no').first().innerText(), '01');
      assert.deepEqual(await page.locator('.byline strong').allTextContents(), ['你', 'Pi']);
      await page.getByRole('button', { name: '完整历史', exact: true }).click();
      await page.getByRole('textbox', { name: '查找消息' }).fill('landing');
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /hello from landing/ })
        .click();
      await page.getByRole('button', { name: '选择模型', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /desk-fixture\/desk-test/ })
        .click();
      await page.getByRole('button', { name: '设置', exact: true }).click();
      await page.getByRole('combobox').selectOption('dark');
      await page.getByRole('button', { name: '关闭面板' }).click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await page.screenshot({ path: 'test-results/ui/chat-dark.png' });
      await input.fill('unsent draft');
      await page.reload();
      await page.waitForFunction(() => document.querySelector('textarea')?.value === 'unsent draft');
      await page.setViewportSize({ width: 390, height: 800 });
      await page.getByRole('button', { name: '会话索引', exact: true }).click();
      assert.equal(await page.getByRole('main').isVisible(), false);
      await page
        .getByRole('navigation', { name: '会话列表' })
        .getByRole('button', { name: /hello from landing/ })
        .click();
      assert.equal(await input.inputValue(), 'unsent draft');
      await page.getByRole('button', { name: '返回手记首页' }).click();
      const mobileDraft = await page.locator('.input-box').boundingBox(),
        mobileIndex = await page.locator('.recent-pages').boundingBox();
      assert.ok(mobileIndex.y >= mobileDraft.y + mobileDraft.height, 'sections stack for reading on a phone');
      await page.screenshot({ path: 'test-results/ui/mobile.png' });
      await page.setViewportSize({ width: 320, height: 700 });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('.welcome').scrollWidth <= innerWidth,
        ),
      );
    } finally {
      await b.close();
    }
  },
);
