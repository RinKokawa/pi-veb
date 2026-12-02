<script setup lang="ts">
import { tr } from './i18n';
import { computed, ref } from 'vue';
import { Check, FolderOpen, Pin, Search, GitBranch } from '@lucide/vue';
import ProjectPopup from './ProjectPopup.vue';
import { matches, words, type ProjectGroup } from './project-model';
const props = defineProps<{
  groups: ProjectGroup[];
  current: string;
  home: string;
  anchor: HTMLElement | null;
  checkouts: boolean;
}>();
const emit = defineEmits<{ choose: [project: string]; browse: []; close: [] }>();
const q = ref('');
const group = computed(() => props.groups.find((g) => g.members.some((p) => p.id === props.current)));
const list = computed(() =>
  props.groups.filter((g) => matches(words(q.value), [g.label, ...g.members.map((p) => p.path)].join(' '))),
);
</script>
<template>
  <ProjectPopup
    :title="checkouts ? tr('切换 worktree') : tr('选择项目')"
    :anchor="anchor"
    @close="emit('close')"
  >
    <label v-if="!checkouts" class="config-filter"
      ><Search /><input
        v-model="q"
        data-focus
        :aria-label="tr('筛选项目')"
        :placeholder="tr('筛选项目名称或路径…')"
    /></label>
    <div class="project-options">
      <template v-if="checkouts"
        ><button
          v-for="p in group?.members"
          :key="p.id"
          data-item
          :title="p.path"
          :aria-pressed="p.id === current"
          @click="emit('choose', p.id)"
        >
          <GitBranch /><span
            ><b>{{ p.checkout || p.name }}</b
            ><small>{{ p.path }}</small></span
          ><Check v-if="p.id === current" /></button
      ></template>
      <template v-else
        ><button
          v-for="g in list"
          :key="g.id"
          data-item
          :title="g.path"
          :aria-pressed="g === group"
          @click="emit('choose', g === group ? current : g.id)"
        >
          <span
            ><b>{{ g.label }}</b
            ><small>{{ g.path }}</small></span
          ><Pin v-if="g.pinned" /><Check v-if="g === group" /></button
        ><small v-if="!list.length">{{ tr('没有匹配的项目') }}</small></template
      >
    </div>
    <footer v-if="!checkouts">
      <button data-item @click="emit('choose', home)">{{ tr('使用启动目录') }}</button
      ><button data-item @click="emit('browse')"><FolderOpen />{{ tr('自定义路径…') }}</button>
    </footer>
  </ProjectPopup>
</template>
