<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Search, X, Clock, ListFilter, Layers, Cpu, FolderOpen } from '@lucide/vue';
import type { Summary } from '../src/protocol';
import FileTree from './FileTree.vue';
const props = defineProps<{
  page: 'sessions' | 'files';
  rows: Summary[];
  root: string;
  id: string;
  file: string;
}>();
const emit = defineEmits<{ select: [id: string]; panel: [name: string]; file: [path: string]; close: [] }>();
const q = ref('');
const sort = ref<'recent' | 'old' | 'name'>('recent');
const list = computed(() =>
  props.rows
    .filter((r) => r.title.toLowerCase().includes(q.value.trim().toLowerCase()))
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
const filter = ref<HTMLInputElement>();
function startSearch() {
  nextTick(() => filter.value?.focus());
}
defineExpose({ startSearch });
const date = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' });
</script>
<template>
  <aside class="index-pane" id="project-index" :aria-label="page === 'sessions' ? '会话索引' : '项目文件'">
    <header class="index-head">
      <div>
        <p class="kicker">{{ page === 'sessions' ? 'CATALOGUE / 01' : 'CATALOGUE / 02' }}</p>
        <h2>{{ page === 'sessions' ? '会话索引' : '项目文件' }}</h2>
      </div>
      <button class="icon" aria-label="关闭索引" title="关闭索引" @click="emit('close')"><X /></button>
    </header>
    <template v-if="page === 'sessions'">
      <label class="index-filter"
        ><Search /><input ref="filter" v-model="q" aria-label="筛选会话" placeholder="按标题查找…" /><kbd
          v-if="!q"
          >⌘/Ctrl K</kbd
        ></label
      >
      <div class="list-meta">
        <small>{{ list.length }} 个会话</small
        ><button
          :aria-label="'排序：' + sortLabel"
          @click="sort = sort === 'recent' ? 'old' : sort === 'old' ? 'name' : 'recent'"
        >
          <component :is="sort === 'name' ? ListFilter : Clock" />{{ sortLabel }}
        </button>
      </div>
      <nav class="session-list" aria-label="会话列表">
        <button
          v-for="r in list"
          :key="r.id"
          class="session-row"
          :aria-current="id === r.id ? 'page' : undefined"
          :title="r.title"
          @click="emit('select', r.id)"
        >
          <span class="ell">{{ r.title }}</span
          ><small
            >{{ r.busy ? '生成中' : r.id.startsWith('pi-') ? 'Pi 历史' : 'Desk' }} ·
            {{ date.format(r.updated) }}</small
          >
        </button>
        <p v-if="!list.length" class="empty-note">{{ q ? '没有匹配的会话。' : '这个项目还没有会话。' }}</p>
      </nav>
    </template>
    <FileTree
      v-else
      :root="root"
      :active="file"
      @open="emit('file', $event)"
      @changes="emit('panel', 'changes')"
    />
    <footer class="index-foot">
      <button @click="emit('panel', 'projects')"><FolderOpen />项目</button
      ><button @click="emit('panel', 'models')"><Cpu />模型</button
      ><button @click="emit('panel', 'skills')"><Layers />技能</button>
    </footer>
  </aside>
</template>
