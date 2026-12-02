<script setup lang="ts">
import { tr } from './i18n';
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Search,
  GitBranch,
  FolderPlus,
  Upload,
} from '@lucide/vue';
import type { FileItem } from '../src/protocol';
import { api } from './api';
const props = defineProps<{ root: string; active: string; writable: boolean; checkout?: string }>();
const emit = defineEmits<{ open: [path: string]; changes: []; picker: [kind: string, el: HTMLElement] }>();
const expanded = ref(new Set<string>()),
  cache = ref<Record<string, FileItem[]>>({}),
  open = ref(true),
  search = ref(false),
  q = ref('');
const hits = ref<FileItem[]>([]),
  error = ref('');
let generation = 0;
const target = ref(''),
  adding = ref(false),
  name = ref(''),
  sending = ref(false),
  pick = ref<HTMLInputElement>();
const upload = shallowRef<{ file: File; dir: string } | null>(null);
function stageUpload(file: File) {
  if (!props.writable) return;
  adding.value = false;
  open.value = true;
  upload.value = { file, dir: target.value };
  if (pick.value) pick.value.value = '';
}
onUnmounted(() => generation++);
async function add(file?: File, dir = target.value) {
  if (sending.value || !props.writable) return;
  const root = props.root,
    ticket = generation;
  error.value = '';
  sending.value = true;
  try {
    let data: string | undefined;
    if (file) {
      if (file.size > 4 * 1024 * 1024) throw Error(tr('单个文件最多 4 MiB。'));
      data = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1]);
        r.onerror = () => rej(Error(tr('读取失败。')));
        r.readAsDataURL(file);
      });
    }
    // FileReader is asynchronous. Never submit its bytes under a newly selected project.
    if (props.root !== root || generation !== ticket) return;
    await api('files/entries', 'POST', {
      kind: file ? 'upload' : 'folder',
      dir,
      name: file?.name ?? name.value,
      data,
    });
    if (props.root !== root || generation !== ticket) return;
    upload.value = null;
    name.value = '';
    adding.value = false;
    open.value = true;
    if (dir) expanded.value.add(dir);
    await read(dir);
  } catch (e) {
    if (props.root === root) error.value = (e as Error).message;
  } finally {
    sending.value = false;
    if (pick.value) pick.value.value = '';
  }
}
async function read(path: string) {
  const g = generation;
  try {
    const list = await api<FileItem[]>('files?path=' + encodeURIComponent(path));
    if (g === generation) cache.value[path] = list;
  } catch (e) {
    if (g === generation) error.value = (e as Error).message;
  }
}
function refresh() {
  generation++;
  error.value = '';
  cache.value = {};
  target.value = '';
  upload.value = null;
  adding.value = false;
  expanded.value.clear();
  if (props.root) void read('');
}
watch(() => props.root, refresh, { immediate: true });
watch([q, () => props.root], ([s], _, cleanup) => {
  let current = true;
  hits.value = [];
  if (!s.trim()) return;
  const timer = setTimeout(() => {
    void api<FileItem[]>('files/search?q=' + encodeURIComponent(s))
      .then((v) => {
        if (current) hits.value = v;
      })
      .catch((e) => {
        if (current) error.value = e.message;
      });
  }, 160);
  cleanup(() => {
    current = false;
    clearTimeout(timer);
  });
});
const entries = computed(() => {
  const out: { item: FileItem; depth: number }[] = [];
  function add(path: string, depth: number) {
    for (const item of cache.value[path] ?? []) {
      out.push({ item, depth });
      if (item.directory && expanded.value.has(item.path)) add(item.path, depth + 1);
    }
  }
  if (q.value.trim()) return hits.value.map((item) => ({ item, depth: 0 }));
  add('', 0);
  return out;
});
defineExpose({
  reveal: () => {
    open.value = true;
  },
});
async function choose(item: FileItem) {
  if (!item.directory) {
    target.value = item.path.split('/').slice(0, -1).join('/');
    emit('open', item.path);
    return;
  }
  if (expanded.value.has(item.path)) {
    expanded.value.delete(item.path);
    target.value = item.path.split('/').slice(0, -1).join('/');
  } else {
    expanded.value.add(item.path);
    target.value = item.path;
    if (!cache.value[item.path]) await read(item.path);
  }
}
</script>
<template>
  <section class="tree">
    <div class="tree-head">
      <button class="grow" :aria-expanded="open" @click="open = !open">
        <component :is="open ? ChevronDown : ChevronRight" />{{ tr('文件') }}</button
      ><input ref="pick" type="file" hidden @change="pick?.files?.[0] && stageUpload(pick.files[0])" /><button
        :disabled="!writable || sending"
        :title="writable ? tr('上传至 {0}', target || tr('项目根目录')) : tr('当前项目只读，不能上传')"
        :aria-label="tr('上传文件')"
        @click="pick?.click()"
      >
        <Upload /></button
      ><button
        :disabled="!writable || sending"
        :title="
          writable ? tr('在 {0} 新建文件夹', target || tr('根目录')) : tr('当前项目只读，不能新建文件夹')
        "
        :aria-label="tr('新建文件夹')"
        @click="
          adding = !adding;
          upload = null;
          open = true;
        "
      >
        <FolderPlus /></button
      ><button :title="tr('Git 变更文件')" :aria-label="tr('Git 变更文件')" @click="emit('changes')">
        <GitBranch /></button
      ><button :title="tr('刷新文件列表')" :aria-label="tr('刷新文件列表')" @click="refresh">
        <RefreshCw /></button
      ><button
        :title="tr('搜索文件')"
        :aria-label="tr('搜索文件')"
        @click="
          search = !search;
          q = '';
          open = true;
        "
      >
        <Search />
      </button>
    </div>
    <div v-if="open" class="tree-body">
      <div v-if="upload" class="mkdir-form">
        <small>{{
          tr('上传 {0} 到 {1}，不会覆盖同名文件。', upload.file.name, upload.dir || tr('项目根目录'))
        }}</small>
        <div>
          <button :disabled="sending" @click="add(upload.file, upload.dir)">{{ tr('确认上传') }}</button
          ><button :disabled="sending" @click="upload = null">{{ tr('取消') }}</button>
        </div>
      </div>
      <form v-if="adding" class="mkdir-form" @submit.prevent="add()">
        <label
          >{{ tr('在 {0} 新建', target || tr('项目根目录'))
          }}<input
            v-model="name"
            class="filter"
            :aria-label="tr('文件夹名')"
            maxlength="160"
            autofocus /></label
        ><button :disabled="sending || !name.trim()">{{ tr('创建文件夹') }}</button>
      </form>
      <div class="file-scope">
        <button
          class="rootpath"
          :title="root"
          :aria-label="tr('选择文件项目')"
          @click="emit('picker', 'projects', $event.currentTarget as HTMLElement)"
        >
          <bdi class="ell">{{ root?.split(/[\\/]/).filter(Boolean).at(-1) || root || tr('选择项目…') }}</bdi
          ><i aria-hidden="true" class="cwd-dot"></i></button
        ><button
          v-if="checkout"
          :title="checkout"
          :aria-label="tr('选择文件 worktree')"
          @click="emit('picker', 'checkouts', $event.currentTarget as HTMLElement)"
        >
          <GitBranch /><span class="ell">{{ checkout }}</span>
        </button>
      </div>
      <input
        v-if="search"
        v-model="q"
        class="filter"
        :aria-label="tr('按文件名搜索')"
        :placeholder="tr('按文件名搜索…')"
      /><small v-if="error">{{ error }}</small>
      <button
        v-for="{ item, depth } in entries"
        :key="item.path"
        class="file-row"
        :class="{ selected: active === item.path }"
        :title="item.path"
        @click="choose(item)"
      >
        <span aria-hidden="true" class="indent">{{ '　'.repeat(Math.min(depth, 8)) }}</span
        ><component
          v-if="item.directory"
          class="file-chevron"
          :is="expanded.has(item.path) ? ChevronDown : ChevronRight"
        /><component :is="item.directory ? (expanded.has(item.path) ? FolderOpen : Folder) : FileText" /><span
          class="ell"
          >{{ q ? item.path : item.name }}</span
        >
      </button>
      <small v-if="!entries.length && !error">{{
        q ? tr('没有匹配的文件') : tr('此目录没有可显示的文件')
      }}</small>
    </div>
  </section>
</template>
