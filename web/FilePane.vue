<script setup lang="ts">
import { ref, watch } from 'vue';
import { PanelRightClose, Maximize2, RefreshCw, X, AtSign, FileText } from '@lucide/vue';
import MarkdownBody from './MarkdownBody.vue';
import type { FileView } from '../src/protocol';
import { api } from './api';
const props = defineProps<{ path: string; tabs: string[]; root: string; wide: boolean }>();
const emit = defineEmits<{
  select: [path: string];
  remove: [path: string];
  close: [];
  wide: [];
  mention: [path: string];
}>();
const view = ref<FileView | null>(null),
  error = ref(''),
  raw = ref(false),
  refresh = ref(0);
watch(
  [() => props.path, () => props.root, refresh],
  ([path], _, cleanup) => {
    let live = true;
    cleanup(() => {
      live = false;
    });
    view.value = null;
    error.value = '';
    raw.value = false;
    if (!path) return;
    void api<FileView>('files/preview?path=' + encodeURIComponent(path))
      .then((v) => {
        if (live) view.value = v;
      })
      .catch((e) => {
        if (live) error.value = e.message;
      });
  },
  { immediate: true },
);
</script>
<template>
  <aside class="file-pane" aria-label="文件预览">
    <div class="pane-bar">
      <FileText />文件预览<span class="spacer" /><button aria-label="扩展文件面板" @click="emit('wide')">
        <Maximize2 /></button
      ><button aria-label="关闭文件面板" @click="emit('close')"><PanelRightClose /></button>
    </div>
    <div v-if="tabs.length" class="file-tabs">
      <span v-for="tab in tabs" :key="tab" :class="{ chosen: tab === path }"
        ><button :title="tab" @click="emit('select', tab)">{{ tab.split('/').at(-1) }}</button
        ><button :aria-label="'关闭 ' + tab" @click="emit('remove', tab)"><X /></button
      ></span>
    </div>
    <div v-if="path" class="file-meta">
      <code class="ell" :title="path">{{ path }}</code
      ><span class="spacer" /><button title="重新加载文件" @click="refresh++"><RefreshCw /></button
      ><button v-if="view" title="引用文件路径" @click="emit('mention', path)"><AtSign /></button
      ><button v-if="/\.md$/i.test(path)" @click="raw = !raw">{{ raw ? '预览' : '源码' }}</button>
    </div>
    <div class="file-content">
      <small v-if="error">{{ error }}</small
      ><template v-else-if="view"
        ><small v-if="view.truncated">大文件仅预览前 192 KiB。</small
        ><MarkdownBody v-if="/\.md$/i.test(path) && !raw" :text="view.text" />
        <pre v-else>{{ view.text }}</pre></template
      ><small v-else>{{ path ? '读取中…' : '从左侧文件树选择一个文件' }}</small>
    </div>
  </aside>
</template>
