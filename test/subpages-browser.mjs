import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { strToU8, zipSync } from 'fflate';
import { fixture } from './fixture.mjs';
async function setup(t, opts = {}) {
  const f = await fixture(t);
  const b = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
  t.after(() => b.close());
  const page = await b.newPage({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mkdir('test-results/ui', { recursive: true });
  return {
    f,
    page,
    errors,
    async go() {
      await page.goto((await f.start(opts)).url);
      await page.locator('.workspace-chip').filter({ hasText: 'workspace' }).waitFor();
    },
  };
}
const button = (locator, name) => locator.getByRole('button', { name, exact: true });
test(
  'six-section settings, model directory, scoped resource details, header inspectors and branch editing',
  { timeout: 90000 },
  async (t) => {
    const { f, page, go, errors } = await setup(t);
    await mkdir(join(f.cwd, '.pi/skills/guide'), { recursive: true });
    await writeFile(
      join(f.cwd, '.pi/skills/guide/SKILL.md'),
      '---\nname: project-guide\ndescription: fixture skill\n---\n# Checklist\nCheck before shipping.',
    );
    await go();
    await button(page, '设置').click();
    const dialog = page.getByRole('dialog', { name: '设置', exact: true });
    const b = await dialog.boundingBox();
    assert.equal(Math.round(b.width), 1080);
    assert.equal(Math.round(b.height), 756);
    assert.equal(await dialog.getByRole('navigation', { name: '设置栏目' }).getByRole('button').count(), 6);
    await dialog.getByRole('radio', { name: '雾青', exact: true }).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'mist');
    await dialog.getByRole('radio', { name: '浅色', exact: true }).click();
    await page.screenshot({ path: 'test-results/ui/settings-general.png' });
    await button(dialog, '模型').click();
    await dialog.getByRole('heading', { name: '可用模型' }).waitFor();
    await page.screenshot({ path: 'test-results/ui/settings-models.png' });
    await button(dialog, '筛选模型').click();
    await dialog.getByRole('textbox', { name: '筛选模型' }).fill('desk-fixture');
    await dialog.locator('.provider-model[title="desk-fixture/desk-test"]').click();
    await dialog.getByText('desk-fixture/desk-test', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('session'), null);
    await button(dialog, '技能').click();
    await dialog.getByRole('heading', { name: 'Checklist' }).waitFor();
    await button(dialog, '将摘录插入草稿').click();
    const input = page.getByRole('textbox', { name: '消息', exact: true });
    assert.match(await input.inputValue(), /Check before shipping/);
    await button(page, '选择模型').click();
    const picker = page.getByRole('dialog', { name: '选择模型' });
    await picker.getByRole('button', { name: /desk-fixture\/desk-test/ }).click();
    await page.waitForFunction(() => !!new URL(location.href).searchParams.get('session'));
    await picker.waitFor({ state: 'hidden' });
    assert.match(await input.inputValue(), /Check before shipping/);
    await input.fill('first prompt');
    await button(page, '发送').click();
    await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
    await input.fill('second prompt');
    await button(page, '发送').click();
    await page.waitForFunction(() => document.querySelectorAll('.message.assistant:not(.live)').length === 2);
    await button(page, '工具').click();
    const tools = page.getByRole('dialog', { name: '工具定义' });
    await button(tools, 'read').click();
    await tools.getByText('path', { exact: true }).waitFor();
    await page.screenshot({ path: 'test-results/ui/tool-definitions.png' });
    await button(page, '系统').click();
    assert.equal(await tools.count(), 0);
    await page.getByRole('dialog', { name: '系统提示词' }).locator('pre').waitFor();
    await button(page, '调试').click();
    await button(page, '查看会话信息').click();
    await page.getByRole('dialog', { name: '会话信息' }).getByText('缓存读 / 写').waitFor();
    await button(page, '关闭面板').click();
    await button(page, '生成标题').click();
    await button(page, '生成候选标题').click();
    await page.waitForFunction(
      () => document.querySelector('input[aria-label="会话名称"]')?.value === 'Hello from local Pi.',
    );
    await button(page, '保存').click();
    await page.waitForFunction(() => document.title === 'Hello from local Pi.');
    await button(page, '完整历史').click();
    const history = page.getByRole('dialog', { name: '完整历史' });
    await history.getByRole('textbox', { name: '查找消息' }).fill('second prompt');
    await button(history, '从此处编辑').click();
    await button(page, '确认切换').click();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'second prompt');
    assert.equal(await page.locator('.message.user').count(), 1);
    assert.equal(f.requests.length, 3);
    await button(page, '完整历史').click();
    await history.getByText('其他分支 · 用户').waitFor();
    await button(history, '关闭面板').click();
    await page.setViewportSize({ width: 390, height: 800 });
    await button(page, '显示侧边栏').click();
    await button(page, '设置').click();
    await button(dialog, '技能').click();
    await button(dialog, 'project-guide').click();
    await dialog.getByRole('heading', { name: 'Checklist' }).waitFor();
    await page.screenshot({ path: 'test-results/ui/settings-phone-detail.png' });
    await page.goBack();
    await button(dialog, 'project-guide').waitFor();
    await page.goBack();
    await button(dialog, '常规').waitFor();
    await button(dialog, '关闭面板').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  },
);
test(
  'coding workspace confirms the destination before storing an upload; phone model selection leaves no stale session URL',
  { timeout: 60000 },
  async (t) => {
    const { f, page, errors, go } = await setup(t, { mode: 'coding' });
    await go();
    const nav = page.getByRole('complementary', { name: '项目导航' });
    await button(nav, '新建文件夹').click();
    await nav.getByRole('textbox', { name: '文件夹名' }).fill('notes');
    await button(nav, '创建文件夹').click();
    await button(nav, 'notes').click();
    await nav
      .locator('input[type=file]')
      .setInputFiles({ name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('new text') });
    await button(nav, '确认上传').waitFor();
    await assert.rejects(readFile(join(f.cwd, 'notes/hello.txt')), { code: 'ENOENT' });
    await button(nav, '确认上传').click();
    await button(nav, 'hello.txt').waitFor();
    assert.equal(await readFile(join(f.cwd, 'notes/hello.txt'), 'utf8'), 'new text');
    await page.setViewportSize({ width: 390, height: 800 });
    await button(page, '显示侧边栏').click();
    await button(nav, '模型').click();
    const d = page.getByRole('dialog', { name: '设置' });
    await button(d, '筛选模型').click();
    await d.getByRole('textbox', { name: '筛选模型' }).fill('desk-test');
    await d.locator('.provider-model[title="desk-fixture/desk-test"]').click();
    await button(d, '在会话中使用').click();
    await d.waitFor({ state: 'hidden' });
    await page.waitForFunction(
      () => new URL(location.href).searchParams.has('session') && !history.state?.deskSettings,
    );
    await page.reload();
    await page.getByRole('heading', { name: '新会话', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  },
);
function pdfSample() {
  const ops = '1 0 0 rg\n0 0 80 80 re f\n';
  const body = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 80 80] /Resources <<>> /Contents 4 0 R >>',
    `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 80 80] /Resources <<>> /Contents 4 0 R >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const [i, object] of body.entries()) {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const x = out.length;
  return (
    out +
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
      .join('') +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`
  );
}
test(
  'document tabs render table, PDF pixels, DOCX and images; folder picker switches the authorized workspace',
  { timeout: 60000 },
  async (t) => {
    const { f, page, go, errors } = await setup(t);
    await mkdir(join(f.cwd, 'nested'));
    await writeFile(join(f.cwd, 'list.csv'), 'name,note\n"one","two, columns"\n');
    await writeFile(
      join(f.cwd, 'sheet.docx'),
      zipSync({
        'word/document.xml': strToU8(
          '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>Read-only Word paragraph</w:t></w:r></w:p></w:body></w:document>',
        ),
      }),
    );
    await writeFile(join(f.cwd, 'drawing.pdf'), pdfSample());
    await writeFile(
      join(f.cwd, 'tile.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1kAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    await go();
    const nav = page.getByRole('complementary', { name: '项目导航' }),
      pane = page.getByRole('complementary', { name: '文件预览' });
    assert.equal(await button(nav, '新建文件夹').isDisabled(), true);
    await button(nav, 'list.csv').click();
    await pane.getByRole('cell', { name: 'two, columns' }).waitFor();
    await button(pane, '源码').click();
    await pane.getByText('name,note', { exact: true }).waitFor();
    await button(pane, '自动换行').click();
    await button(nav, 'sheet.docx').click();
    await pane.getByText('Read-only Word paragraph').waitFor();
    await button(nav, 'drawing.pdf').click();
    await page.waitForFunction(
      () => {
        const c = document.querySelector('.media-doc canvas');
        if (!c?.width) return false;
        const p = c.getContext('2d').getImageData(4, 4, 1, 1).data;
        return p[0] > 210 && p[1] < 50;
      },
      {},
      { timeout: 18000 },
    );
    await button(pane, '下一页').click();
    await pane.getByText('2 / 2').waitFor();
    await page.screenshot({ path: 'test-results/ui/file-pdf.png' });
    await button(nav, 'tile.png').click();
    await page.waitForFunction(() => document.querySelector('.media-doc img')?.naturalWidth === 1);
    await button(pane, 'list.csv').click();
    await pane.getByText('name,note', { exact: true }).waitFor();
    assert.equal(await button(pane, '自动换行').getAttribute('aria-pressed'), 'true');
    const dl = page.waitForEvent('download');
    await button(pane, '下载文件').click();
    assert.equal((await dl).suggestedFilename(), 'list.csv');
    await button(pane, '关闭文件面板').click();
    await button(nav, '打开其他项目…').click();
    await button(page.getByRole('dialog', { name: '选择项目' }), '自定义路径…').click();
    const folders = page.getByRole('dialog', { name: '打开项目' });
    await button(folders, 'nested').click();
    await folders.getByText('没有可浏览的子目录').waitFor();
    await button(folders, '选择此文件夹').click();
    await page.locator('.project-line').filter({ hasText: 'nested' }).waitFor();
    assert.deepEqual(errors, []);
  },
);
