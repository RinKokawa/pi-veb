import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { fixture } from './fixture.mjs';

test('Vue on a real browser: chat, stop, titles, second tab, refresh and mobile width', { timeout: 60000 }, async t => {
  const f = await fixture(t), desk = await f.start();
  const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL || undefined });
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(desk.url);
    await page.getByRole('button', { name: /新建会话/ }).click();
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
    await page.waitForFunction(full => document.title.includes('·') && document.title !== full, title);
    // Headless browsers do not consistently background other pages. Exercise blur explicitly.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await wait(740); assert.equal(await page.title(), title);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.title.includes('·'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await wait(740); assert.equal(await page.title(), title);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: '重命名' }).click();
    await page.getByRole('textbox', { name: '会话名称' }).fill('短标题');
    await page.getByRole('button', { name: '保存' }).click();
    await wait(740); assert.equal(await page.title(), '短标题');
    const [other] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('button', { name: '新标签打开' }).click()]);
    await other.getByText('Hello from local Pi.', { exact: true }).waitFor();
    assert.equal(await other.title(), '短标题');
    assert.equal(new URL(other.url()).hash, '');
    await page.getByRole('button', { name: /新建会话/ }).click();
    await page.getByRole('heading', { name: '新会话', exact: true }).waitFor();
    assert.notEqual(new URL(page.url()).search, new URL(other.url()).search);
    await page.getByRole('button', { name: '短标题' }).click();
    await page.reload();
    await page.getByText('Hello from local Pi.', { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
