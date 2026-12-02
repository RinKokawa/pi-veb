import test from 'node:test';
import assert from 'node:assert/strict';
import { Conversation } from '../dist/conversation.js';
import { toolPolicy } from '../dist/tool-presets.js';
const policy = toolPolicy('read-only');

function agent(extra) {
  return {
    sessionId: 'example',
    model: { id: 'fixture', provider: 'local' },
    subscribe: () => () => {},
    setActiveToolsByName() {},
    dispose() {},
    async abort() {},
    sessionManager: { getBranch: () => [] },
    ...extra,
  };
}

test('a preflight rejection is not reported as an accepted prompt', async () => {
  const c = new Conversation(
    agent({
      async prompt() {
        throw new Error('Missing credentials');
      },
    }),
    0,
    policy,
  );
  try {
    await assert.rejects(c.send('keep my draft'), (e) => e.status === 422);
    assert.equal(c.snapshot().busy, false);
    assert.deepEqual(c.snapshot().messages, []);
  } finally {
    await c.close();
  }
});

test('stop requested during async preflight is replayed when Pi actually starts', async () => {
  let ready,
    finish,
    started = false;
  const c = new Conversation(
    agent({
      async prompt(_text, options) {
        await new Promise((r) => {
          ready = r;
        });
        started = true;
        options.preflightResult('started');
        await new Promise((r) => {
          finish = r;
        });
      },
      async abort() {
        if (started) finish();
      },
    }),
    0,
    policy,
  );
  const accepted = c.send('hello'),
    stopped = c.stop();
  ready();
  await Promise.all([accepted, stopped]);
  assert.equal(c.snapshot().busy, false);
  await c.close();
});

test('title generation is visible as busy, cancellable and never applied on cancel', async () => {
  const c = new Conversation(
    agent({
      sessionManager: {
        getBranch: () => [{ type: 'message', message: { role: 'user', content: 'my draft' } }],
      },
      modelRuntime: {
        completeSimple(_m, _ctx, { signal }) {
          return new Promise((resolve) =>
            signal.addEventListener('abort', () => resolve({ content: [], stopReason: 'aborted' }), {
              once: true,
            }),
          );
        },
      },
    }),
    0,
    policy,
  );
  try {
    const candidate = assert.rejects(c.suggestTitle(), (e) => e.status === 409);
    assert.equal(c.summary().busy, true);
    assert.throws(
      () => c.send('while busy'),
      (e) => e.status === 409,
    );
    await c.stop();
    await candidate;
    assert.equal(c.summary().busy, false);
    assert.equal(c.summary().title, 'my draft');
  } finally {
    await c.close();
  }
});

test('transcript projection omits system prompts, thinking and tool call arguments', async () => {
  const hidden = 'fixture-private-metadata';
  const branch = [
    { role: 'system', content: hidden },
    { role: 'user', content: 'first\nmessage' },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: hidden },
        { type: 'toolCall', name: 'read', arguments: { path: hidden } },
        { type: 'text', text: 'visible' },
      ],
    },
  ].map((message) => ({ type: 'message', message }));
  const c = new Conversation(agent({ sessionManager: { getBranch: () => branch } }), 0, policy);
  try {
    const d = c.snapshot();
    assert.equal(d.title, 'first message');
    assert.equal(d.messages.at(-1).text, 'visible');
    assert.equal(d.messages.at(-1).calls[0].name, 'read');
    assert.equal(d.messages.at(-1).thought, true);
    assert.ok(!JSON.stringify(d).includes(hidden));
  } finally {
    await c.close();
  }
});
