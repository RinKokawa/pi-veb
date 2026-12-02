import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fixture, client, ok } from './fixture.mjs';
const btn = (p, name) => p.getByRole('button', { name, exact: true });

test(
  'Japanese and Korean are real workbench locales; switching does not remount the composer or translate project data',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t),
      { SessionManager } = await import('@earendil-works/pi-coding-agent');
    const record = SessionManager.create(f.cwd);
    record.appendMessage({ role: 'user', content: '设置', timestamp: Date.now() });
    record.appendSessionInfo('新会话');
    const bytes = await readFile(record.getSessionFile());
    await writeFile(join(f.cwd, '设置.txt'), '发送');
    const desk = await f.start(),
      api = client(desk),
      lib = await ok(await api('library?refresh=1'));
    const url = new URL(desk.url);
    url.searchParams.set('session', lib.sessions.find((r) => r.nativeId === record.getSessionId()).id);
    const b = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
    t.after(() => b.close());
    const ctx = await b.newContext({
        locale: 'ja-JP',
        reducedMotion: 'reduce',
        viewport: { width: 1440, height: 900 },
      }),
      page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url.href);
    const lang = (p, code) => p.waitForFunction((c) => document.documentElement.lang === c, code);
    await lang(page, 'ja');
    await page.getByRole('region', { name: '会話履歴' }).getByText('设置', { exact: true }).waitFor();
    const message = page.getByRole('textbox', { name: 'メッセージ', exact: true });
    await message.fill('설정 / 设置 / {0}');
    await page
      .locator('.composer input[type=file]')
      .setInputFiles({ name: '设置.txt', mimeType: 'text/plain', buffer: Buffer.from('保存') });
    await btn(page, 'ツールプリセットを変更').click();
    const picker = page.getByRole('dialog', { name: 'ツールプリセット' });
    await picker.getByText('このプロジェクトは読み取り専用です。').waitFor();
    assert.equal(await btn(picker, 'full').isEnabled(), false);
    await page.keyboard.press('Escape');
    const other = await ctx.newPage();
    await other.goto(desk.url);
    await lang(other, 'ja');
    await btn(page, '設定').click();
    await page.getByRole('combobox', { name: '表示言語' }).selectOption('ko');
    await lang(page, 'ko');
    await lang(other, 'ko');
    const dialog = page.getByRole('dialog', { name: '설정' });
    await dialog.getByRole('heading', { name: '글꼴 및 레이아웃' }).waitFor();
    await mkdir('test-results/ui', { recursive: true });
    await page.screenshot({ path: 'test-results/ui/settings-ko.png' });
    await btn(dialog, '패널 닫기').click();
    assert.equal(
      await page.getByRole('textbox', { name: '메시지', exact: true }).inputValue(),
      '설정 / 设置 / {0}',
    );
    assert.equal(await page.title(), '新会话');
    await page.locator('.composer').getByText('设置.txt', { exact: true }).waitFor();
    await page.getByRole('region', { name: '대화 기록' }).getByText('设置', { exact: true }).waitFor();
    await btn(page.getByRole('complementary', { name: '프로젝트 탐색' }), '设置.txt').click();
    await page
      .getByRole('complementary', { name: '파일 미리 보기' })
      .getByText('发送', { exact: true })
      .waitFor();
    await page.reload();
    await lang(page, 'ko');
    assert.equal(
      await page.getByRole('textbox', { name: '메시지', exact: true }).inputValue(),
      '설정 / 设置 / {0}',
    );
    await btn(page, '설정').click();
    await page.getByRole('combobox', { name: '화면 언어' }).selectOption('en');
    await page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('heading', { name: 'Appearance' })
      .waitFor();
    const missing = await b.newPage({ locale: 'fr-FR' });
    await missing.goto(url.origin);
    await lang(missing, 'en');
    await missing
      .getByText(/full Pi Veb link from the terminal/)
      .first()
      .waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(await readFile(record.getSessionFile()), bytes);
    assert.equal(f.requests.length, 0);
  },
);
