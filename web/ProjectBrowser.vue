<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { ArrowUp, Folder, ChevronRight, Check } from '@lucide/vue';
import { api } from './api';
import type { Library, FileItem, Project } from '../src/protocol';
const props = defineProps<{ library: Library | null; current: string }>();
const emit = defineEmits<{ select: [id: string]; added: [id: string] }>();
const listed = ref(''),
  field = ref(''),
  folders = ref<FileItem[]>([]),
  error = ref(''),
  pending = ref(false);
let ticket = 0;
function rel() {
  let v = field.value.trim().replaceAll('\\', '/').replace(/\/+$/, '');
  const home = props.library?.projects
    .find((p) => p.id === props.library?.home)
    ?.path.replaceAll('\\', '/')
    .replace(/\/+$/, '');
  if (home && v === home) return '';
  if (home && v.startsWith(home + '/')) v = v.slice(home.length + 1);
  return v === '.' ? '' : v;
}
async function move(path: string, choose = false) {
  const n = ++ticket;
  pending.value = true;
  error.value = '';
  try {
    const list = await api<FileItem[]>('projects/browse?path=' + encodeURIComponent(path));
    if (n !== ticket) return;
    listed.value = path;
    field.value = path;
    folders.value = list;
    if (choose) {
      if (!path) {
        if (props.library) emit('select', props.library.home);
      } else {
        const p = await api<Project>('projects', 'POST', { folder: path });
        if (n === ticket) emit('added', p.id);
      }
    }
  } catch (e) {
    if (n === ticket) error.value = (e as Error).message;
  } finally {
    if (n === ticket) pending.value = false;
  }
}
onMounted(() => void move(''));
onUnmounted(() => ticket++);
</script>
<template>
  <div class="folder-browser">
    <label class="muted">启动目录：{{ library?.projects.find((p) => p.id === library?.home)?.path }}</label>
    <form class="folder-path" @submit.prevent="move(rel())">
      <button
        type="button"
        aria-label="上一级目录"
        :disabled="!listed || pending"
        @click="move(listed.split('/').slice(0, -1).join('/'))"
      >
        <ArrowUp /></button
      ><input v-model="field" class="filter" aria-label="目录路径" placeholder="相对启动目录的路径" /><button
        :disabled="pending"
      >
        前往
      </button>
    </form>
    <small v-if="error" role="alert">{{ error }}</small>
    <nav class="folder-list" aria-label="目录列表">
      <button v-for="f in folders" :key="f.path" class="choice" @click="move(f.path)">
        <Folder />{{ f.name }}<ChevronRight /></button
      ><small v-if="!pending && !folders.length">没有可浏览的子目录</small>
    </nav>
    <details v-if="library?.projects.length">
      <summary>已打开的项目 · {{ library.projects.length }}</summary>
      <button v-for="p in library.projects" :key="p.id" class="choice" @click="emit('select', p.id)">
        <Folder /><span
          >{{ p.name }}<small>{{ p.path }}</small></span
        ><Check v-if="p.id === current" />
      </button>
    </details>
    <footer>
      <small>仅可选择已授权的目录。</small
      ><button class="accent" :disabled="pending || !library" @click="move(rel(), true)">选择此文件夹</button>
    </footer>
  </div>
</template>
