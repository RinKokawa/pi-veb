import { SessionManager } from '@earendil-works/pi-coding-agent';
export const name = '工作台显示验收',
  model = 'desk-test',
  hidden = 'PRIVATE_FIXTURE_DO_NOT_RENDER',
  usage = {
    input: 4200,
    output: 620,
    cacheRead: 9600,
    cacheWrite: 0,
    totalTokens: 14420,
    cost: { input: 0.02, output: 0.006, cacheRead: 0.001, cacheWrite: 0, total: 0.027 },
  };
export function sample(cwd, { long = false, visual = false } = {}) {
  const m = SessionManager.create(cwd);
  const now = Date.now() - 120000;
  let t = now;
  const user = (text) => m.appendMessage({ role: 'user', content: text, timestamp: (t += 900) });
  const assistant = (content, n = usage) =>
    m.appendMessage({
      role: 'assistant',
      provider: 'desk-fixture',
      api: 'openai-completions',
      model,
      usage: n,
      stopReason: 'stop',
      content,
      timestamp: (t += 1600),
    });
  const result = (id, toolName, text, isError = false) =>
    m.appendMessage({
      role: 'toolResult',
      toolCallId: id,
      toolName,
      isError,
      content: [{ type: 'text', text }],
      timestamp: (t += 200),
    });
  const tool = (id, name, path) => ({
    type: 'toolCall',
    id,
    name,
    arguments: { path, command: hidden, newText: hidden },
  });
  const pad = () => {
    for (let i = 0; i < 26; i++) m.appendCustomEntry('fixture.padding', { pad: 'x'.repeat(256 * 1024) });
  };
  if (visual) {
    for (let i = 0; i < 14; i++) {
      user(`第 ${i + 1} 轮：核对会话布局`);
      assistant([{ type: 'text', text: '已检查这一轮的会话边界，保留原始记录。' }]);
    }
  }
  user('对照工作台的消息显示');
  m.appendModelChange('desk-fixture', model);
  m.appendThinkingLevelChange('high');
  if (long) pad();
  m.appendSessionInfo(name);
  if (long) pad();
  const extra = visual
    ? ['web/useDesk.ts', 'README.md', 'docs/workbench.md', 'web/project-model.ts', 'test/display-browser.mjs']
    : [];
  assistant([
    { type: 'thinking', thinking: hidden },
    { type: 'text', text: '先核对侧栏和对话记录。' },
    tool('call-a', 'read', 'src/library.ts'),
    tool('call-b', 'read', 'web/App.vue'),
    ...extra.map((path, i) => tool('more-read-' + i, 'read', path)),
  ]);
  for (const [i, path] of extra.entries()) result('more-read-' + i, 'read', 'Preview: ' + path);
  result('call-b', 'read', 'the second call returned first');
  result('call-a', 'read', 'catalogue metadata');
  assistant([
    { type: 'thinking', thinking: hidden },
    tool('call-c', 'edit', 'web/Sidebar.vue'),
    tool('call-d', 'read', 'web/projects.css'),
    ...extra.map((path, i) => tool('more-edit-' + i, 'edit', path)),
  ]);
  for (const [i, path] of extra.entries()) result('more-edit-' + i, 'edit', 'Edit saved: ' + path);
  result('call-c', 'edit', 'updated layout');
  result('call-d', 'read', 'scoped sidebar rules');
  m.appendCompaction(hidden, m.getLeafId(), 256709);
  assistant([
    { type: 'thinking', thinking: hidden },
    tool('call-e', 'read', 'web/TranscriptStep.vue'),
    tool('call-f', 'bash', ''),
  ]);
  result('call-e', 'read', 'a folded result');
  result('call-f', 'bash', 'fixture build passed');
  assistant([
    {
      type: 'text',
      text: '已经核对消息显示：\n\n- **工具调用和结果**现在合并为一张卡片。\n- 压缩记录单独显示，不再打断最终回复。\n- 侧栏可以拖动，聊天正文与输入框对齐。',
    },
  ]);
  return { m, file: m.getSessionFile(), last: t, now };
}
export function other(cwd, title, at) {
  const m = SessionManager.create(cwd);
  m.appendMessage({ role: 'user', content: title, timestamp: at });
  return m;
}
