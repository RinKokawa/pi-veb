<script setup lang="ts">
import { tr } from './i18n';
import { computed, nextTick, ref } from 'vue';
import { Plus, Search, Clock, Cpu, Layers, Settings, X } from '@lucide/vue';
import type { ProjectGroup } from './project-model';
import ProjectTree from './ProjectTree.vue';
import FileTree from './FileTree.vue';
import RailSizer from './RailSizer.vue';
const props = defineProps<{
  groups: ProjectGroup[];
  names: Record<string, string>;
  current: string;
  home: string;
  root: string;
  id: string;
  file: string;
  creating: boolean;
  tabbed: boolean;
  writable: boolean;
}>();
const emit = defineEmits<{
  create: [];
  start: [p: string];
  select: [p: string, id: string];
  panel: [name: string, el?: HTMLElement];
  file: [path: string];
  actions: [p: string, id: string];
  files: [p: string];
  arrange: [change: Record<string, unknown>];
  close: [];
}>();
function saved(k: string) {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
}
function save(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
const q = ref(''),
  searching = ref(false),
  tab = ref('sessions'),
  recent = ref(saved('desk.sidebar.list') === 'recent'),
  sort = ref(saved('desk.sidebar.sort') || 'recent'),
  filter = ref<HTMLInputElement>(),
  tree = ref<InstanceType<typeof ProjectTree>>(),
  files = ref<InstanceType<typeof FileTree>>();
const group = computed(() => props.groups.find((g) => g.members.some((p) => p.id === props.current))),
  checkout = computed(() => group.value?.members.find((p) => p.id === props.current)?.checkout);
function startSearch() {
  tab.value = 'sessions';
  searching.value = true;
  nextTick(() => filter.value?.focus());
}
function revealFiles() {
  tab.value = 'files';
  nextTick(() => files.value?.reveal());
}
function byDate() {
  tab.value = 'sessions';
  tree.value?.resetShelf();
  recent.value = !recent.value;
  save('desk.sidebar.list', recent.value ? 'recent' : 'groups');
}
defineExpose({ startSearch, revealFiles });
</script>
<template>
  <aside class="sidebar" :aria-label="tr('项目导航')">
    <header class="side-top">
      <strong>Pi Veb</strong
      ><button
        :aria-label="tr('新建会话')"
        :title="tr('新建会话')"
        :disabled="creating || !root"
        @click="emit('create')"
      >
        <Plus />{{ tr('新建') }}</button
      ><button
        :aria-label="tr('搜索对话')"
        :title="tr('跨项目搜索')"
        :aria-pressed="searching"
        @click="searching ? ((searching = false), (q = '')) : startSearch()"
      >
        <Search /></button
      ><button
        :aria-label="recent ? tr('按项目分组') : tr('按日期排序')"
        :aria-pressed="recent"
        :title="recent ? tr('按项目分组') : tr('按日期排序')"
        @click="byDate"
      >
        <Clock /></button
      ><button class="mobile-close" :aria-label="tr('关闭侧边栏')" @click="emit('close')"><X /></button>
    </header>
    <div class="side-body" :class="[{ tabbed }, 'tab-' + tab]">
      <nav class="side-tabs" :aria-label="tr('侧栏页面')">
        <button :aria-pressed="tab === 'sessions'" @click="tab = 'sessions'">{{ tr('会话') }}</button
        ><button :aria-pressed="tab === 'files'" @click="tab = 'files'">{{ tr('文件') }}</button>
      </nav>
      <section class="sessions">
        <div v-if="searching" class="session-filter">
          <input
            ref="filter"
            v-model="q"
            class="filter"
            :aria-label="tr('筛选会话')"
            :placeholder="tr('搜索项目、路径或会话…')"
            @keydown.esc="
              q = '';
              searching = false;
            "
          /><select
            v-if="!recent"
            v-model="sort"
            :aria-label="tr('组内会话排序')"
            @change="save('desk.sidebar.sort', sort)"
          >
            <option value="recent">{{ tr('最近') }}</option>
            <option value="old">{{ tr('最早') }}</option>
            <option value="name">{{ tr('名称') }}</option>
          </select>
        </div>
        <ProjectTree
          ref="tree"
          :groups="groups"
          :names="names"
          :current="current"
          :home="home"
          :id="id"
          :query="q"
          :recent="recent"
          :sort="sort"
          :creating="creating"
          @select="(p, s) => emit('select', p, s)"
          @actions="(p, s) => emit('actions', p, s)"
          @files="(p) => emit('files', p)"
          @arrange="(d) => emit('arrange', d)"
          @create="(p) => emit('start', p)"
          @picker="(el) => emit('panel', 'projects', el)"
        />
      </section>
      <FileTree
        ref="files"
        :key="current"
        :root="root"
        :active="file"
        :writable="writable"
        :checkout="checkout"
        @picker="(k, el) => emit('panel', k, el)"
        @open="(p) => emit('file', p)"
        @changes="emit('panel', 'changes')"
      /><RailSizer v-if="!tabbed" axis="files" />
    </div>
    <footer class="side-foot">
      <button @click="emit('panel', 'settings:models')"><Cpu />{{ tr('模型') }}</button
      ><button @click="emit('panel', 'settings:skills')"><Layers />{{ tr('技能') }}</button
      ><button @click="emit('panel', 'settings:general')"><Settings />{{ tr('设置') }}</button>
    </footer>
    <RailSizer axis="width" />
  </aside>
</template>
