import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fixture, client, ok } from './fixture.mjs';
const button = (root, name) => root.getByRole('button', { name, exact: true });
async function setup(t) {
  const f = await fixture(t),
    { SessionManager } = await import('@earendil-works/pi-coding-agent');
  for (const [side, count] of [
    ['left', 1],
    ['right', 8],
  ]) {
    const cwd = join(f.base, side, 'app');
    await mkdir(cwd, { recursive: true });
    await writeFile(join(cwd, 'shared.txt'), side + ' file');
    for (let i = 1; i <= count; i++) {
      const m = SessionManager.create(cwd);
      m.appendMessage({ role: 'user', content: `${side} turn ${i}`, timestamp: Date.now() });
      m.appendSessionInfo(`${side} saved ${i}`);
    }
  }
  await writeFile(join(f.cwd, 'shared.txt'), 'home file');
  const desk = await f.start({ piProjects: true }),
    api = client(desk);
  const lib = await ok(await api('library')),
    left = lib.projects.find((p) => p.path === join(f.base, 'left', 'app')),
    right = lib.projects.find((p) => p.path === join(f.base, 'right', 'app'));
  const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(desk.url);
  const nav = page.getByRole('complementary', { name: '项目导航' }),
    list = nav.getByRole('navigation', { name: '会话列表' }),
    input = page.getByRole('textbox', { name: '消息', exact: true });
  await button(list, 'app · right').waitFor();
  return { f, api, ctx, page, nav, list, input, errors, left, right, lib };
}
function menu(page, name) {
  return page.getByRole('dialog', { name, exact: true });
}
async function manage(page, list, name) {
  await button(list, name).hover();
  await button(list, '管理项目 ' + name).click();
  return menu(page, name);
}
test(
  'all-project sidebar: independent folds, direct selection, aliases and pins, global dates/search, project new tab and group-local creation',
  { timeout: 65000 },
  async (t) => {
    const { page, nav, list, input, api, ctx, left, right, errors } = await setup(t);
    const at = () => new URL(page.url()).searchParams;
    await input.fill('parked home draft');
    await button(list, 'app · right').click();
    assert.equal(at().has('project'), false);
    assert.equal(await input.inputValue(), 'parked home draft');
    const group = list.getByRole('region', { name: 'app · right', exact: true });
    assert.equal(await group.locator('.session-row').count(), 6);
    await group.getByRole('button', { name: /显示更多/ }).click();
    assert.equal(await group.locator('.session-row').count(), 8);
    await button(list, 'app · right').click({ button: 'right' });
    const d = menu(page, 'app · right');
    await button(d, '置顶项目').click();
    await page.waitForFunction(
      () => document.querySelector('.group-head .project-line')?.getAttribute('aria-label') === 'app · right',
    );
    await button(await manage(page, list, 'app · right'), '重命名项目…').click();
    const field = list.getByRole('textbox', { name: '项目名称' });
    await field.fill('常用项目');
    await field.press('Enter');
    await button(list, '常用项目').waitFor();
    assert.equal(at().has('project'), false);
    const pop = await manage(page, list, '常用项目');
    const [other] = await Promise.all([ctx.waitForEvent('page'), button(pop, '在新标签页打开').click()]);
    await other.getByRole('button', { name: '选择文件项目' }).waitFor();
    await other.waitForFunction(() =>
      document.querySelector('.file-scope .rootpath')?.textContent.includes('app'),
    );
    assert.equal(new URL(other.url()).searchParams.get('project'), right.id);
    assert.equal(new URL(other.url()).searchParams.has('session'), false);
    assert.equal(new URL(other.url()).hash, '');
    await other.close();
    assert.equal((await ok(await api('library'))).deskSessions.length, 0);
    await page.keyboard.press('Control+k');
    const search = nav.getByRole('textbox', { name: '筛选会话' });
    await search.fill('left saved');
    await list.getByRole('button', { name: /left saved 1/ }).click();
    await page.getByText('left turn 1', { exact: true }).waitFor();
    await input.fill('left native draft');
    await search.fill('');
    await button(nav, '按日期排序').click();
    await button(list, '今天').waitFor();
    await list.getByRole('button', { name: /right saved 3/ }).click();
    await page.getByText('right turn 3', { exact: true }).waitFor();
    assert.equal(at().get('project'), right.id);
    assert.equal(await input.inputValue(), '');
    await button(nav, '按项目分组').click();
    await button(list, '常用项目').hover();
    await button(list, '在 常用项目 新建会话').click();
    await page.locator('.workspace-chip').filter({ hasText: '常用项目' }).waitFor();
    assert.equal(at().has('session'), false);
    assert.equal((await ok(await api('library'))).deskSessions.length, 0);
    await input.fill('create only here');
    await input.press('Enter');
    await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
    assert.equal(
      (await ok(await api('library'))).deskSessions.find((r) => r.id === at().get('session')).project,
      right.id,
    );
    await page.reload();
    await page
      .getByRole('region', { name: '聊天记录' })
      .getByText('create only here', { exact: true })
      .waitFor();
    assert.equal(await list.locator('.project-line').first().getAttribute('aria-label'), '常用项目');
    await mkdir('test-results/ui', { recursive: true });
    await page.screenshot({ path: 'test-results/ui/project-groups.png' });
    await page.setViewportSize({ width: 390, height: 800 });
    await button(page, '显示侧边栏').click();
    await button(nav, '打开其他项目…').click();
    const picker = menu(page, '选择项目');
    await picker.getByRole('textbox', { name: '筛选项目' }).fill('left');
    assert.equal(await picker.locator('.project-options button').count(), 1);
    await page.screenshot({ path: 'test-results/ui/project-picker-phone.png' });
    await picker.locator('.project-options button').click();
    await page.waitForFunction(
      (id) =>
        new URL(location.href).searchParams.get('project') === id && !document.querySelector('aside.sidebar'),
      left.id,
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  },
);

test(
  'a late cross-project response cannot redirect drafts or files; explicit composer picks carry an unbound draft but never overwrite the destination',
  { timeout: 60000 },
  async (t) => {
    const { page, nav, list, input, left, right, api, errors } = await setup(t);
    const pane = page.getByRole('complementary', { name: '文件预览' });
    await button(nav, 'shared.txt').click();
    await pane.getByText('home file', { exact: true }).waitFor();
    await input.fill('home text');
    await button(list, 'app · left').click();
    await button(list, 'app · right').click();
    await list
      .getByRole('region', { name: 'app · right', exact: true })
      .getByRole('button', { name: /显示更多/ })
      .click();
    // A locked target leaves the current URL, file and draft in place.
    await page.route(
      '**/api/sessions',
      (r) =>
        r.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'fixture: locked project' }),
        }),
      { times: 1 },
    );
    await list.getByRole('button', { name: /left saved 1/ }).click();
    await page.getByText('fixture: locked project', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.has('project'), false);
    assert.equal(await input.inputValue(), 'home text');
    await pane.getByText('home file', { exact: true }).waitFor();
    let release, start;
    const gate = new Promise((r) => (release = r)),
      started = new Promise((r) => (start = r));
    await page.route('**/api/sessions', async (r) => {
      if (r.request().method() === 'GET' && r.request().headers()['x-desk-project'] === left.id) {
        start();
        await gate;
      }
      await r.continue();
    });
    try {
      await list.getByRole('button', { name: /left saved 1/ }).click();
      await started;
      await list.getByRole('button', { name: /right saved 8/ }).click();
      await page.getByText('right turn 8', { exact: true }).waitFor();
    } finally {
      release();
    }
    await page.unrouteAll({ behavior: 'wait' });
    assert.equal(new URL(page.url()).searchParams.get('project'), right.id);
    assert.equal(await pane.isVisible(), false);
    await input.fill('right native text');
    await button(nav, 'shared.txt').click();
    await pane.getByText('right file', { exact: true }).waitFor();
    const switchFile = async (value) => {
      await button(nav, '选择文件项目').click();
      const d = menu(page, '选择项目');
      await d.getByRole('textbox', { name: '筛选项目' }).fill(value);
      await d.locator('.project-options button').click();
    };
    await switchFile('workspace');
    await pane.getByText('home file', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), 'home text');
    // From a fresh composer with a draft, choosing another project carries it explicitly.
    await page.locator('.workspace-chip').click();
    let d = menu(page, '选择项目');
    await d.getByRole('textbox', { name: '筛选项目' }).fill('left');
    await d.locator('.project-options button').click();
    await page.waitForFunction((id) => new URL(location.href).searchParams.get('project') === id, left.id);
    assert.equal(await input.inputValue(), 'home text');
    assert.equal((await ok(await api('library'))).deskSessions.length, 0);
    await switchFile('workspace');
    await pane.getByText('home file', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), '');
    await input.fill('keep this home draft');
    await page.locator('.workspace-chip').click();
    d = menu(page, '选择项目');
    await d.getByRole('textbox', { name: '筛选项目' }).fill('left');
    await d.locator('.project-options button').click();
    await page.getByText(/两个项目的草稿都已保留/).waitFor();
    assert.equal(await input.inputValue(), 'home text');
    await switchFile('right');
    await pane.getByText('right file', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), 'right native text');
    assert.deepEqual(errors, []);
  },
);
