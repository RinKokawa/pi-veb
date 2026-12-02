<script setup lang="ts">
import { tr } from './i18n';
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue';
import { PanelRightClose, Maximize2, RefreshCw, X, AtSign, WrapText, Download, FileText } from '@lucide/vue';
import MarkdownBody from './MarkdownBody.vue';
import { api, fileBlob } from './api';
import type { FileView } from '../src/protocol';
import { tableRows, mediaKind, downloadBlob } from './file-format';
const MediaDocument = defineAsyncComponent(() => import('./MediaDocument.vue'));
const props = defineProps<{
  path: string;
  tabs: string[];
  root: string;
  wide: boolean;
  visible: boolean;
  diffRequest: { path: string; seq: number } | null;
}>();
const emit = defineEmits<{
  select: [p: string];
  remove: [p: string];
  close: [];
  wide: [];
  mention: [p: string];
  reorder: [from: string, to: string];
}>();
type Mode = '预览' | '源码' | '差异';
const choices = reactive(new Map<string, Mode>()),
  wraps = reactive(new Map<string, boolean>());
const preview = computed(() => !!mediaKind(props.path) || /\.(md|markdown|[ct]sv)$/i.test(props.path));
const mode = computed(() => choices.get(props.path) ?? (preview.value ? '预览' : '源码'));
const wrap = computed(() => wraps.get(props.path) ?? /\.(md|txt|markdown)$/i.test(props.path));
const view = ref<FileView | null>(null),
  diff = ref<{
    text: string;
    truncated: boolean;
    headings?: { at: number; label: '未跟踪文件' | '已暂存' | '工作区' }[];
  } | null>(null),
  error = ref(''),
  refresh = ref(0),
  busy = ref(false),
  budget = ref(600),
  drag = ref('');
watch(
  () => props.diffRequest,
  (r) => {
    if (r) choices.set(r.path, '差异');
  },
  { immediate: true },
);
watch(
  () => props.tabs,
  (t) => {
    for (const k of choices.keys()) if (!t.includes(k)) choices.delete(k);
    for (const k of wraps.keys()) if (!t.includes(k)) wraps.delete(k);
  },
);
watch(
  () => props.root,
  () => {
    choices.clear();
    wraps.clear();
  },
);
watch(
  [() => props.path, () => props.root, () => props.visible, mode, refresh],
  async ([p, , shown, m], _, clean) => {
    let live = true;
    clean(() => (live = false));
    error.value = '';
    view.value = null;
    diff.value = null;
    budget.value = 600;
    busy.value = false;
    if (!shown || !p || (m === '预览' && mediaKind(p))) return;
    busy.value = true;
    try {
      if (m === '差异') {
        const v = await api<NonNullable<typeof diff.value>>('git/diff?path=' + encodeURIComponent(p));
        if (live) diff.value = v;
      } else {
        const v = await api<FileView>('files/preview?path=' + encodeURIComponent(p));
        if (live) view.value = v;
      }
    } catch (e) {
      if (live) error.value = (e as Error).message;
    } finally {
      if (live) busy.value = false;
    }
  },
  { immediate: true },
);
const patch = computed(() => {
  const v = diff.value;
  if (!v) return '';
  let text = v.text;
  // Only replace headings explicitly marked by the server, never matching lines in the patch itself.
  for (const h of [...(v.headings ?? [])].reverse())
    text = text.slice(0, h.at) + tr(h.label) + text.slice(h.at + h.label.length);
  return text + (v.truncated ? tr('\n…（已截断）') : '') || tr('没有文本差异');
});
const lines = computed(() => (mode.value === '差异' ? patch.value : (view.value?.text ?? '')).split(/\r?\n/));
const csv = computed(() =>
  view.value && /\.[ct]sv$/i.test(props.path)
    ? tableRows(view.value.text, /\.tsv$/i.test(props.path), view.value.truncated)
    : [],
);
async function download() {
  const p = props.path;
  try {
    downloadBlob(await fileBlob(p), p.split('/').at(-1)!);
  } catch (e) {
    if (props.path === p) error.value = (e as Error).message;
  }
}
</script>
<template>
  <aside class="file-pane" :aria-label="tr('文件预览')">
    <div class="pane-bar">
      <div class="file-tabs" v-if="tabs.length">
        <span
          v-for="t in tabs"
          :key="t"
          :class="{ chosen: t === path }"
          draggable="true"
          @dragstart="drag = t"
          @dragover.prevent
          @dragend="drag = ''"
          @drop.prevent="drag && emit('reorder', drag, t)"
          ><button :title="t" @click="emit('select', t)">{{ t.split('/').at(-1) }}</button
          ><button :aria-label="tr('关闭 ') + t" @click="emit('remove', t)"><X /></button
        ></span>
      </div>
      <template v-else><FileText />{{ tr('文件预览') }}</template
      ><span class="spacer" /><button
        :aria-label="tr('扩展文件面板')"
        :aria-pressed="wide"
        @click="emit('wide')"
      >
        <Maximize2 /></button
      ><button :aria-label="tr('关闭文件面板')" @click="emit('close')"><PanelRightClose /></button>
    </div>
    <template v-if="path"
      ><div class="file-meta">
        <code class="ell" :title="path">{{ path }}</code
        ><span class="spacer" /><button :aria-label="tr('引用文件路径')" @click="emit('mention', path)">
          <AtSign /></button
        ><button :aria-label="tr('下载文件')" @click="download"><Download /></button
        ><button :aria-label="tr('重新加载文件')" @click="refresh++"><RefreshCw /></button>
      </div>
      <nav class="file-modes" :aria-label="tr('文件视图')">
        <button
          v-for="m in (preview
            ? mediaKind(path)
              ? ['预览', '差异']
              : ['预览', '源码', '差异']
            : ['源码', '差异']) as Mode[]"
          :key="m"
          :aria-pressed="mode === m"
          @click="choices.set(path, m)"
        >
          {{ tr(m) }}</button
        ><span class="spacer" /><button
          v-if="mode !== '预览'"
          :aria-label="tr('自动换行')"
          :aria-pressed="wrap"
          @click="wraps.set(path, !wrap)"
        >
          <WrapText />
        </button></nav
    ></template>
    <div class="file-content">
      <small v-if="!path">{{ tr('从左侧文件树选择一个文件') }}</small>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <small v-else-if="busy">{{ tr('读取中…') }}</small
      ><MediaDocument
        v-else-if="visible && mode === '预览' && mediaKind(path)"
        :path="path"
        :refresh="refresh"
        :key="root + path"
      /><template v-else-if="view || mode === '差异'"
        ><small v-if="view?.truncated">{{ tr('仅显示前 192 KiB；可下载原文件。') }}</small
        ><template v-if="mode === '预览'"
          ><template v-if="/\.[ct]sv$/i.test(path)"
            ><small>{{ tr('表格预览最多 500 行数据、48 列。') }}</small>
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th v-for="(v, i) in csv[0]" :key="i">{{ v }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, j) in csv.slice(1)" :key="j">
                  <th>{{ j + 1 }}</th>
                  <td v-for="(v, i) in r" :key="i">{{ v }}</td>
                </tr>
              </tbody>
            </table></template
          ><MarkdownBody v-else :text="view?.text ?? ''"
        /></template>
        <div v-else class="source-lines" :class="{ wrapped: wrap }">
          <div
            v-for="(l, i) in lines.slice(0, budget)"
            :key="i"
            :class="{
              added: mode === '差异' && l.startsWith('+'),
              removed: mode === '差异' && l.startsWith('-'),
            }"
          >
            <span>{{ i + 1 }}</span
            ><code>{{ l || ' ' }}</code>
          </div>
          <button v-if="lines.length > budget" @click="budget += 600">{{ tr('加载更多行') }}</button>
        </div></template
      >
    </div>
  </aside>
</template>
