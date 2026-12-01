<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  Plus,
  Search,
  Clock,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Cpu,
  Layers,
  Settings,
  X,
  ListFilter,
  Archive,
  ArchiveRestore,
  Ellipsis,
  Check,
} from '@lucide/vue';
import type { Summary } from '../src/protocol';
import FileTree from './FileTree.vue';
const props = defineProps<{
  rows: Summary[];
  root: string;
  id: string;
  file: string;
  creating: boolean;
  tabbed: boolean;
  writable: boolean;
}>();
const emit = defineEmits<{
  create: [];
  select: [id: string];
  panel: [name: string];
  file: [path: string];
  actions: [id: string];
  close: [];
}>();
const q = ref(''),
  searching = ref(false),
  folded = ref(false),
  tab = ref('sessions'),
  sortOpen = ref(false),
  sort = ref<'recent' | 'old' | 'name'>('recent'),
  archived = ref<string[]>([]),
  shelf = ref(false),
  filter = ref<HTMLInputElement>();
const sortNames = { recent: '最近更新优先', old: '最早更新优先', name: '按名称排序' } as const;
watch(
  () => props.root,
  (p) => {
    try {
      const v = JSON.parse(localStorage.getItem('desk.archive:' + p) ?? '[]');
      archived.value = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
      const s = localStorage.getItem('desk.sidebar.sort');
      if (s && Object.hasOwn(sortNames, s)) sort.value = s as keyof typeof sortNames;
    } catch {
      archived.value = [];
    }
    shelf.value = false;
  },
  { immediate: true },
);
function archive(id: string) {
  archived.value = archived.value.includes(id)
    ? archived.value.filter((x) => x !== id)
    : [...archived.value, id];
  try {
    localStorage.setItem('desk.archive:' + props.root, JSON.stringify(archived.value));
  } catch {}
  if (!archived.value.length) shelf.value = false;
}
function order(s: keyof typeof sortNames) {
  sort.value = s;
  sortOpen.value = false;
  try {
    localStorage.setItem('desk.sidebar.sort', s);
  } catch {}
}
const rootName = computed(() => props.root.split(/[\\/]/).filter(Boolean).at(-1) || '当前项目');
const list = computed(() =>
  props.rows
    .filter(
      (r) =>
        archived.value.includes(r.id) === shelf.value &&
        r.title.toLowerCase().includes(q.value.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort.value === 'name'
        ? a.title.localeCompare(b.title)
        : sort.value === 'old'
          ? a.updated - b.updated
          : b.updated - a.updated,
    ),
);
function time(n: number) {
  const m = Math.max(0, Math.floor((Date.now() - n) / 60000));
  return m < 1
    ? '现在'
    : m < 60
      ? `${m}分`
      : m < 1440
        ? `${Math.floor(m / 60)}小时`
        : `${Math.floor(m / 1440)}天`;
}
function startSearch() {
  tab.value = 'sessions';
  searching.value = true;
  folded.value = false;
  nextTick(() => filter.value?.focus());
}
defineExpose({ startSearch });
</script>
<template>
  <aside class="sidebar" aria-label="项目导航">
    <header class="side-top">
      <strong>Pi Vue Desk</strong
      ><button aria-label="新建会话" title="新建会话" :disabled="creating || !root" @click="emit('create')">
        <Plus />新建</button
      ><button
        aria-label="搜索对话"
        title="搜索对话"
        @click="searching ? ((searching = false), (q = '')) : startSearch()"
      >
        <Search /></button
      ><span
        class="sort-control"
        @focusout="
          (e) => {
            if (!(e.currentTarget as HTMLElement)?.contains(e.relatedTarget as Node)) sortOpen = false;
          }
        "
        @keydown.esc="sortOpen = false"
        ><button
          :aria-label="'排序：' + sortNames[sort]"
          :title="sortNames[sort]"
          :aria-expanded="sortOpen"
          @click="sortOpen = !sortOpen"
        >
          <component :is="sort === 'name' ? ListFilter : Clock" /></button
        ><span v-if="sortOpen" class="sort-menu"
          ><button v-for="(n, k) in sortNames" :key="k" @click="order(k)">
            {{ n }}<Check v-if="sort === k" /></button></span></span
      ><button class="mobile-close" aria-label="关闭侧边栏" @click="emit('close')"><X /></button>
    </header>
    <div class="side-body" :class="[{ tabbed }, 'tab-' + tab]">
      <nav class="side-tabs" aria-label="侧栏页面">
        <button :aria-pressed="tab === 'sessions'" @click="tab = 'sessions'">会话</button
        ><button :aria-pressed="tab === 'files'" @click="tab = 'files'">文件</button>
      </nav>
      <section class="sessions">
        <input
          v-if="searching"
          ref="filter"
          v-model="q"
          class="filter"
          aria-label="筛选会话"
          placeholder="搜索会话标题…"
        /><button class="project-line" :aria-expanded="!folded" :title="root" @click="folded = !folded">
          <component :is="folded ? ChevronRight : ChevronDown" /><b>{{ rootName }}</b>
        </button>
        <nav v-if="!folded" aria-label="会话列表">
          <div v-for="r in list" :key="r.id" class="session-wrap" :class="{ current: r.id === id }">
            <button
              :title="r.title"
              class="session-row"
              :aria-current="r.id === id ? 'page' : undefined"
              @click="emit('select', r.id)"
            >
              <span class="ell">{{ r.title }}</span
              ><i v-if="r.busy" aria-label="运行中">●</i><small>{{ time(r.updated) }}</small></button
            ><span class="row-actions"
              ><button
                :aria-label="shelf ? '取消归档' : '归档到本浏览器'"
                :title="shelf ? '取消归档' : '归档到本浏览器'"
                @click="archive(r.id)"
              >
                <component :is="shelf ? ArchiveRestore : Archive" /></button
              ><button aria-label="更多会话操作" title="更多会话操作" @click="emit('actions', r.id)">
                <Ellipsis /></button
            ></span>
          </div>
          <small v-if="!list.length" class="no-rows">{{ q ? '没有匹配的会话' : '暂无会话' }}</small>
        </nav>
        <button v-if="archived.length" class="other-project" @click="shelf = !shelf">
          <Archive />{{ shelf ? '返回活动会话' : '已归档 · ' + archived.length }}</button
        ><button class="other-project" @click="emit('panel', 'projects')"><FolderOpen />打开其他项目…</button>
      </section>
      <FileTree
        :root="root"
        :active="file"
        :writable="writable"
        @open="emit('file', $event)"
        @changes="emit('panel', 'changes')"
      />
    </div>
    <footer class="side-foot">
      <button @click="emit('panel', 'settings:models')"><Cpu />模型</button
      ><button @click="emit('panel', 'settings:skills')"><Layers />技能</button
      ><button @click="emit('panel', 'settings:general')"><Settings />设置</button>
    </footer>
  </aside>
</template>
