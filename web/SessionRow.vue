<script setup lang="ts">
import { Archive, ArchiveRestore, Ellipsis } from '@lucide/vue';
import type { ProjectRow } from '../src/protocol';
const props = defineProps<{ row: ProjectRow; active: boolean; shelf: boolean; group?: string }>();
const emit = defineEmits<{ select: []; actions: []; archive: [] }>();
function time() {
  const m = Math.max(0, Math.floor((Date.now() - props.row.updated) / 60000));
  return m < 1
    ? '现在'
    : m < 60
      ? `${m}分`
      : m < 1440
        ? `${Math.floor(m / 60)}小时`
        : `${Math.floor(m / 1440)}天`;
}
</script>
<template>
  <div class="session-wrap" :class="{ current: active }">
    <button
      class="session-row"
      :aria-current="active ? 'page' : undefined"
      :title="[group, row.title].filter(Boolean).join(' · ')"
      @click="emit('select')"
    >
      <span class="ell">{{ row.title }}</span
      ><i v-if="row.busy" aria-label="运行中">●</i><small>{{ group || time() }}</small>
    </button>
    <span class="row-actions"
      ><button
        :aria-label="shelf ? '取消归档' : '归档到本浏览器'"
        :disabled="!shelf && row.busy"
        @click="emit('archive')"
      >
        <component :is="shelf ? ArchiveRestore : Archive" /></button
      ><button aria-label="更多会话操作" @click="emit('actions')"><Ellipsis /></button
    ></span>
  </div>
</template>
