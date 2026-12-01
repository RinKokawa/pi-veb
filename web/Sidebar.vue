<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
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
} from '@lucide/vue';
import type { Summary } from '../src/protocol';
import FileTree from './FileTree.vue';
const props = defineProps<{ rows: Summary[]; root: string; id: string; file: string; creating: boolean }>();
const emit = defineEmits<{
  create: [];
  select: [id: string];
  panel: [name: string];
  file: [path: string];
  close: [];
}>();
const searching = ref(false),
  q = ref(''),
  folded = ref(false),
  sort = ref<'recent' | 'old' | 'name'>('recent');
const rootName = computed(() => props.root.split(/[\\/]/).filter(Boolean).at(-1) || '当前项目');
const list = computed(() =>
  props.rows
    .filter((r) => !q.value || r.title.toLowerCase().includes(q.value.trim().toLowerCase()))
    .sort((a, b) =>
      sort.value === 'name'
        ? a.title.localeCompare(b.title)
        : sort.value === 'old'
          ? a.updated - b.updated
          : b.updated - a.updated,
    ),
);
const sortLabel = computed(
  () => ({ recent: '最近更新优先', old: '最早更新优先', name: '按名称排序' })[sort.value],
);
function time(n: number) {
  const mins = Math.max(0, Math.floor((Date.now() - n) / 60000));
  return mins < 1
    ? '现在'
    : mins < 60
      ? `${mins}分`
      : mins < 1440
        ? `${Math.floor(mins / 60)}小时`
        : `${Math.floor(mins / 1440)}天`;
}
const filter = ref<HTMLInputElement>();
function startSearch() {
  searching.value = true;
  folded.value = false;
  nextTick(() => filter.value?.focus());
}
defineExpose({ startSearch });
</script>
<template>
  <aside class="sidebar" aria-label="项目导航">
    <header class="side-top">
      <strong title="Pi Vue Desk">Pi Vue Desk</strong
      ><button aria-label="新建会话" title="新建会话" :disabled="creating || !root" @click="emit('create')">
        <Plus />新建</button
      ><button
        aria-label="搜索对话"
        title="搜索对话"
        @click="
          searching = !searching;
          q = '';
          folded = false;
        "
      >
        <Search /></button
      ><button
        :aria-label="'排序：' + sortLabel"
        :title="sortLabel"
        @click="sort = sort === 'recent' ? 'old' : sort === 'old' ? 'name' : 'recent'"
      >
        <component :is="sort === 'name' ? ListFilter : Clock" /></button
      ><button class="mobile-close" aria-label="关闭侧边栏" @click="emit('close')"><X /></button>
    </header>
    <div class="side-body">
      <section class="sessions">
        <input
          v-if="searching"
          ref="filter"
          v-model="q"
          autofocus
          class="filter"
          aria-label="筛选会话"
          placeholder="搜索会话标题…"
        /><button class="project-line" :aria-expanded="!folded" :title="root" @click="folded = !folded">
          <component :is="folded ? ChevronRight : ChevronDown" /><b>{{ rootName }}</b>
        </button>
        <nav v-if="!folded" aria-label="会话列表">
          <button
            v-for="r in list"
            :key="r.id"
            :title="r.title"
            class="session-row"
            :aria-current="r.id === id ? 'page' : undefined"
            @click="emit('select', r.id)"
          >
            <span class="ell">{{ r.title }}</span
            ><i v-if="r.busy" aria-label="运行中">●</i><small>{{ time(r.updated) }}</small></button
          ><small v-if="!list.length" class="no-rows">{{ q ? '没有匹配的会话' : '暂无会话' }}</small>
        </nav>
        <button class="other-project" @click="emit('panel', 'projects')"><FolderOpen />打开其他项目…</button>
      </section>
      <FileTree
        :root="root"
        :active="file"
        @open="emit('file', $event)"
        @changes="emit('panel', 'changes')"
      />
    </div>
    <footer class="side-foot">
      <button @click="emit('panel', 'models')"><Cpu />模型</button
      ><button @click="emit('panel', 'skills')"><Layers />技能</button
      ><button @click="emit('panel', 'settings')"><Settings />设置</button>
    </footer>
  </aside>
</template>
