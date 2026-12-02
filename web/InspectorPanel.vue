<script setup lang="ts">
import { tr, sessionLabel } from './i18n';
import { computed, ref, watch } from 'vue';
import { X, RefreshCw, Copy, GitBranch, GitFork, ExternalLink, Check, Search } from '@lucide/vue';
import type { Controls, Detail, Summary, Info, HistoryTree, HistoryItem } from '../src/protocol';
import { api, openTab } from './api';
const props = defineProps<{
  kind: string;
  id: string;
  native: boolean;
  session: Detail | null;
  rows: Summary[];
  root: string;
}>();
const emit = defineEmits<{
  close: [];
  jump: [index: number];
  navigate: [item: HistoryItem, leaf: string | null];
  choose: [id: string];
  fork: [];
  copy: [v: string];
  actions: [];
  info: [];
}>();
const labels: Record<string, string> = {
  get system() {
    return tr('系统提示词');
  },
  get tools() {
    return tr('工具定义');
  },
  get history() {
    return tr('完整历史');
  },
  get branches() {
    return tr('会话分支');
  },
  get info() {
    return tr('会话信息');
  },
  get debug() {
    return tr('调试');
  },
  get agents() {
    return tr('Agents');
  },
};
const rev = ref(0),
  loading = ref(false),
  error = ref(''),
  q = ref(''),
  role = ref('all'),
  tool = ref(''),
  system = ref(''),
  ctrl = ref<Controls>(),
  stats = ref<Info>(),
  tree = ref<HistoryTree>(),
  debug = ref<{
    node: string;
    platform: string;
    uptime: number;
    memory: number;
    mode: string;
    projects: number;
  }>();
watch(
  [() => props.kind, () => props.id, rev, () => props.session?.busy],
  async ([k, id], _, clean) => {
    let ok = true;
    clean(() => (ok = false));
    error.value = '';
    loading.value = true;
    const base = `sessions/${id}/`;
    try {
      if (k === 'system') {
        const v = await api<{ text: string }>(base + 'system');
        if (ok) system.value = v.text;
      } else if (k === 'tools') {
        const v = await api<Controls>(base + 'controls');
        if (ok) ctrl.value = v;
      } else if (k === 'info') {
        const v = await api<Info>(base + 'info');
        if (ok) stats.value = v;
      } else if ((k === 'history' && !props.native) || k === 'branches') {
        const v = await api<HistoryTree>(base + 'history');
        if (ok) tree.value = v;
      } else if (k === 'debug') {
        const v = await api<NonNullable<typeof debug.value>>('diagnostics');
        if (ok) debug.value = v;
      }
    } catch (e) {
      if (ok) error.value = (e as Error).message;
    } finally {
      if (ok) loading.value = false;
    }
  },
  { immediate: true },
);
const declared = computed(
  () => ctrl.value?.tools.filter((t) => ctrl.value!.activeTools.includes(t.name)) ?? [],
);
const chosen = computed(() => declared.value.find((t) => t.name === tool.value) ?? declared.value[0]);
const entries = computed<HistoryItem[]>(() =>
  props.native
    ? (props.session?.messages ?? []).map((m, i) => ({
        entry: String(i),
        parent: null,
        index: i,
        role: m.role,
        label: (
          m.text ||
          m.calls?.map((c) => [c.name, c.file].filter(Boolean).join(' ')).join(' · ') ||
          tr('思考')
        ).slice(0, 220),
        at: m.at,
      }))
    : (tree.value?.items ?? []),
);
const leaves = computed(() => {
  const items = tree.value?.items ?? [],
    parents = new Set(items.map((i) => i.parent));
  return items.filter((i) => !parents.has(i.entry));
});
const hits = computed(() =>
  entries.value.filter(
    (n) =>
      (role.value === 'all' || role.value === n.role) &&
      (props.session?.messages[n.index]?.text || n.label).toLowerCase().includes(q.value.toLowerCase()),
  ),
);
const family = computed(() => {
  const byId = new Map(props.rows.map((r) => [r.id, r]));
  function root(id: string) {
    const seen = new Set<string>();
    let r = byId.get(id);
    while (r?.parentId && byId.has(r.parentId) && !seen.has(r.id)) {
      seen.add(r.id);
      r = byId.get(r.parentId);
    }
    return r?.id;
  }
  const current = root(props.id);
  return props.rows
    .filter((r) => current && root(r.id) === current)
    .sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId) || a.updated - b.updated);
});
const roleName = {
  get user() {
    return tr('用户');
  },
  get assistant() {
    return tr('助手');
  },
  get tool() {
    return tr('工具');
  },
};
function activate(n: HistoryItem) {
  if (n.index >= 0) emit('jump', n.index);
  else if (!props.session?.busy) emit('navigate', n, tree.value?.leaf ?? null);
}
</script>
<template>
  <section class="inspector" role="dialog" :aria-label="labels[kind]">
    <header>
      <b>{{ labels[kind] }}</b
      ><span class="spacer" /><button
        v-if="kind === 'system' && system"
        :title="tr('复制系统提示词')"
        @click="emit('copy', system)"
      >
        <Copy /></button
      ><button :aria-label="tr('刷新面板')" @click="rev++"><RefreshCw /></button
      ><button :aria-label="tr('关闭面板')" @click="emit('close')"><X /></button>
    </header>
    <small v-if="loading" class="status">{{ tr('读取中…') }}</small>
    <p v-else-if="error" class="status" role="alert">{{ error }}</p>
    <pre v-else-if="kind === 'system'" class="prompt-view">{{ system || tr('当前系统提示为空。') }}</pre>
    <div v-else-if="kind === 'tools'" class="tools-split">
      <nav :aria-label="tr('工具列表')">
        <small v-if="!declared.length">{{ tr('没有已启用的工具。') }}</small
        ><button
          v-for="t in declared"
          :key="t.name"
          :aria-current="chosen?.name === t.name ? 'page' : undefined"
          @click="tool = t.name"
        >
          <code>{{ t.name }}</code>
        </button>
      </nav>
      <article v-if="chosen">
        <small>{{
          tr('说明 · {0}', ctrl?.activeTools.includes(chosen.name) ? tr('已启用') : tr('未启用'))
        }}</small>
        <p>{{ chosen.description }}</p>
        <h4>
          {{ tr('参数') }}<small>{{ tr('{0} 项', chosen.fields.length) }}</small>
        </h4>
        <div v-for="f in chosen.fields" :key="f.name" class="tool-field">
          <span
            ><code>{{ f.name }}</code
            ><small>{{ f.required ? tr('必填') : tr('可选') }}</small></span
          ><span
            ><code>{{ f.type }}</code>
            <p>{{ f.description }}</p></span
          >
        </div>
      </article>
    </div>
    <div v-else-if="kind === 'branches'" class="history-view">
      <small v-if="!leaves.some((l) => l.index < 0)">{{ tr('此会话没有其他分支。') }}</small
      ><small v-if="tree?.truncated">{{ tr('仅列出最近历史中的分支末端。') }}</small>
      <div v-for="n in leaves" :key="n.entry" class="history-line">
        <button
          :disabled="(native && (n.index < 0 || session?.truncated)) || session?.busy"
          @click="activate(n)"
        >
          <GitBranch /><small>{{ n.index >= 0 ? tr('当前分支') : tr('其他分支') }}</small
          ><span class="ell">{{ n.label }}</span>
        </button>
      </div>
      <p v-if="native">{{ tr('原记录仅查看分支；要编辑请先创建独立副本。') }}</p>
      <button :disabled="session?.busy" @click="emit('fork')"><GitFork />{{ tr('创建独立副本') }}</button>
    </div>
    <div v-else-if="kind === 'history'" class="history-view">
      <div class="history-filter">
        <Search /><input
          v-model="q"
          class="filter"
          :aria-label="tr('查找消息')"
          :placeholder="tr('查找消息内容…')"
        /><select v-model="role" :aria-label="tr('过滤消息类型')">
          <option value="all">{{ tr('全部类型') }}</option>
          <option v-for="(v, k) in roleName" :key="k" :value="k">{{ v }}</option>
        </select>
      </div>
      <small v-if="tree?.truncated">{{ tr('只列出最近 1600 条消息。') }}</small
      ><small v-if="!hits.length">{{ tr('没有匹配的消息。') }}</small>
      <div v-for="n in hits" :key="n.entry" class="history-line">
        <button
          :class="{ inactive: n.index < 0 }"
          :disabled="n.index < 0 && session?.busy"
          :title="n.label"
          @click="activate(n)"
        >
          <GitBranch v-if="n.index < 0" /><small
            >{{ n.index < 0 ? tr('其他分支') : n.index + 1 }} · {{ roleName[n.role] }}</small
          ><span class="ell">{{ n.label }}</span></button
        ><button
          v-if="!native && n.role === 'user' && n.index >= 0"
          :disabled="session?.busy"
          @click="emit('navigate', n, tree?.leaf ?? null)"
        >
          {{ tr('从此处编辑') }}
        </button>
      </div>
    </div>
    <div v-else-if="kind === 'agents'" class="agents-list">
      <small>{{ tr('主会话、已保存的子会话及工作台副本') }}</small>
      <div v-for="r in family" :key="r.id">
        <button class="agent-pick" @click="emit('choose', r.id)">
          <GitFork v-if="r.parentId" /><b>{{
            r.familyKind === 'side'
              ? tr('旁聊')
              : r.familyKind === 'subagent'
                ? tr('子代理')
                : r.parentId
                  ? tr('分支')
                  : tr('主代理')
          }}</b
          ><span class="ell">{{ r.title }}</span
          ><Check v-if="r.id === id" /></button
        ><button :aria-label="tr('新标签打开 ') + r.title" @click="openTab(r.id)"><ExternalLink /></button>
      </div>
      <footer>
        <button :disabled="!!session?.busy" @click="emit('fork')"><GitFork />{{ tr('创建独立副本') }}</button
        ><button @click="emit('actions')">{{ tr('会话操作…') }}</button>
      </footer>
    </div>
    <div v-else-if="kind === 'info' && stats" class="facts-grid">
      <section>
        <h4>{{ tr('会话') }}</h4>
        <p>{{ session && sessionLabel(session) }}</p>
        <button :title="session?.nativeId ?? id" @click="emit('copy', session?.nativeId ?? id)">
          <code class="ell">{{ session?.nativeId ?? id }}</code
          ><Copy />
        </button>
        <p>{{ root }}</p>
      </section>
      <section>
        <h4>{{ tr('消息') }}</h4>
        <dl class="kv">
          <dt>{{ tr('用户 / 助手') }}</dt>
          <dd>{{ stats.user }} / {{ stats.assistant }}</dd>
          <dt>{{ tr('工具调用 / 结果') }}</dt>
          <dd>{{ stats.toolCalls }} / {{ stats.results }}</dd>
          <dt>{{ tr('合计') }}</dt>
          <dd>{{ stats.messages }}</dd>
        </dl>
      </section>
      <section>
        <h4>{{ tr('用量 · {0}', session?.model) }}</h4>
        <dl class="kv">
          <dt>{{ tr('输入 / 输出') }}</dt>
          <dd>{{ stats.input }} / {{ stats.output }}</dd>
          <dt>{{ tr('缓存读 / 写') }}</dt>
          <dd>{{ stats.cacheRead }} / {{ stats.cacheWrite }}</dd>
          <dt>{{ tr('上下文') }}</dt>
          <dd>{{ stats.context ?? '—' }} / {{ stats.window ?? '—' }}</dd>
          <dt>{{ tr('预估费用') }}</dt>
          <dd>${{ stats.cost.toFixed(4) }}</dd>
        </dl>
      </section>
    </div>
    <div v-else-if="kind === 'debug' && debug" class="facts-grid">
      <section>
        <h4>{{ tr('运行环境') }}</h4>
        <p>Node {{ debug.node }} · {{ debug.platform }}</p>
        <p>{{ tr('内存 {0} MiB · 进程运行 {1} 秒', Math.round(debug.memory / 1048576), debug.uptime) }}</p>
      </section>
      <section>
        <h4>{{ tr('本地工作区') }}</h4>
        <p>{{ root }}</p>
        <p>{{ tr('{0} · {1} 个已打开项目', debug.mode, debug.projects) }}</p>
        <button v-if="id && !session?.readOnlyReason" class="accent" @click="emit('info')">
          {{ tr('查看会话信息') }}
        </button>
      </section>
      <section>
        <h4>{{ tr('会话') }}</h4>
        <p>{{ tr('此项目 {0} 条记录，{1} 个正在生成。', rows.length, rows.filter((r) => r.busy).length) }}</p>
      </section>
    </div>
  </section>
</template>
