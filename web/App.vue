<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { openTab } from './api';
import { useDesk } from './useDesk';

const { catalog, id, session, title, notice, connection, creating, pending, draft, select, create, send, stop, rename } = useDesk();
const stream = ref<HTMLElement>();
const follow = ref(true);
const editing = ref(false);
const name = ref('');
const nameInput = ref<HTMLInputElement>();
const canSend = computed(() => session.value?.model && !connection.value && !pending.value.has(id.value) && draft.value.trim());
const roles = { user: '你', assistant: 'Pi', tool: '工具' } as const;
function trackScroll() {
  const el = stream.value;
  if (el) follow.value = el.scrollHeight - el.clientHeight - el.scrollTop < 64;
}
watch(id, () => { follow.value = true; editing.value = false; });
watch(() => [session.value?.messages.length, session.value?.partial], async () => {
  if (!follow.value) return;
  await nextTick();
  if (stream.value) stream.value.scrollTop = stream.value.scrollHeight;
});
async function startRename() {
  name.value = title.value; editing.value = true;
  await nextTick(); nameInput.value?.select();
}
async function saveName() { if (name.value.trim() && await rename(name.value.trim())) editing.value = false; }
function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault(); if (canSend.value) void send();
  }
}
</script>

<template>
  <div class="desk">
    <aside>
      <header class="brand"><span class="mark" aria-hidden="true">π</span><div><strong>Pi Vue Desk</strong><small>本地工作台</small></div></header>
      <button class="new primary" :disabled="creating || !catalog" @click="create">＋ 新建会话</button>
      <h2 class="caption">会话 <span>{{ catalog?.sessions.length ?? 0 }}</span></h2>
      <nav aria-label="会话列表">
        <button v-for="row in catalog?.sessions" :key="row.id" class="session-link" :aria-current="row.id === id ? 'page' : undefined" :title="row.title" @click="select(row.id)">
          <span class="dot" :class="{ live: row.busy }" aria-hidden="true"></span><span class="ellipsis">{{ row.title }}</span><span v-if="row.busy" class="sr">生成中</span>
        </button>
        <p v-if="catalog && !catalog.sessions.length" class="hint">还没有会话</p>
      </nav>
      <footer v-if="catalog"><small>工作目录</small><code :title="catalog.workspace">{{ catalog.workspace }}</code></footer>
    </aside>
    <main>
      <header class="bar">
        <div class="heading">
          <small>{{ catalog?.mode === 'coding' ? '编码工具 · 可执行命令' : '只读工具' }}</small>
          <form v-if="editing" class="rename" @submit.prevent="saveName"><input ref="nameInput" v-model="name" maxlength="160" aria-label="会话名称" @keydown.esc="editing = false" /><button :disabled="!name.trim()">保存</button><button type="button" @click="editing = false">取消</button></form>
          <h1 v-else :title="title">{{ id ? title : '工作台' }}</h1>
        </div>
        <div v-if="session && !editing" class="actions"><button @click="startRename">重命名</button><button @click="openTab">新标签打开</button></div>
      </header>
      <div v-if="notice" class="banner" role="alert">{{ notice }} <button aria-label="关闭提示" @click="notice = ''">×</button></div>
      <p v-if="connection" class="banner" role="status">{{ connection }}</p>
      <section ref="stream" class="transcript" aria-label="聊天记录" @scroll="trackScroll">
        <div v-if="!session?.messages.length && !session?.busy" class="empty">
          <small>PI VUE DESK</small><h2>{{ id ? '这次想做什么？' : '从一个会话开始' }}</h2>
          <p>{{ id ? '发送第一条消息，它也会成为这个标签页的标题。' : '新建会话，或从列表中继续之前的对话。' }}</p>
        </div>
        <article v-for="(line, index) in session?.messages" :key="index" :class="line.role">
          <details v-if="line.role === 'tool'"><summary>工具 · {{ line.text.split('\n', 1)[0] }}</summary><pre>{{ line.text }}</pre></details>
          <template v-else><strong>{{ roles[line.role] }}</strong><pre>{{ line.text }}</pre></template>
        </article>
        <article v-if="session?.busy" class="assistant"><strong>Pi · 生成中</strong><pre>{{ session.partial || '…' }}</pre></article>
      </section>
      <section v-if="session" class="composer">
        <p v-if="session.error" class="error" role="alert">{{ session.error }}</p>
        <p v-if="!session.model" class="error" role="status">没有可用模型。请在 Pi 终端配置凭据和默认模型，再重新启动 Desk。</p>
        <form @submit.prevent="send">
          <textarea v-model="draft" aria-label="消息" placeholder="输入消息…" maxlength="32000" rows="3" @keydown="onKey"></textarea>
          <div class="compose-row"><small :title="session.model ?? ''">{{ session.model ?? '未配置模型' }} · Shift+Enter 换行</small>
            <button v-if="session.busy" type="button" class="stop" @click="stop">停止生成</button>
            <button v-else class="primary" :disabled="!canSend">发送</button>
          </div>
        </form>
      </section>
    </main>
  </div>
</template>
