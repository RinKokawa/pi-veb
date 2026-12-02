<script setup lang="ts">
import { tr } from './i18n';
import { ref, onMounted, onUnmounted } from 'vue';
import { ArrowUp, Folder, ChevronRight } from '@lucide/vue';
import { api } from './api';
import type { Library, FileItem, Project } from '../src/protocol';
const props = defineProps<{ library: Library | null }>();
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
  const cmp = (s: string) => (/^[A-Z]:/i.test(home ?? '') ? s.toLowerCase() : s);
  if (home && cmp(v) === cmp(home)) return '';
  if (home && cmp(v).startsWith(cmp(home) + '/')) v = v.slice(home.length + 1);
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
    <label class="muted">{{
      tr('启动目录：{0}', library?.projects.find((p) => p.id === library?.home)?.path)
    }}</label>
    <form class="folder-path" @submit.prevent="move(rel())">
      <button
        type="button"
        :aria-label="tr('上一级目录')"
        :disabled="!listed || pending"
        @click="move(listed.split('/').slice(0, -1).join('/'))"
      >
        <ArrowUp /></button
      ><input
        v-model="field"
        class="filter"
        :aria-label="tr('目录路径')"
        :placeholder="tr('相对启动目录的路径')"
      /><button :disabled="pending">{{ tr('前往') }}</button>
    </form>
    <small v-if="error" role="alert">{{ error }}</small>
    <nav class="folder-list" :aria-label="tr('目录列表')">
      <button v-for="f in folders" :key="f.path" class="choice" @click="move(f.path)">
        <Folder />{{ f.name }}<ChevronRight /></button
      ><small v-if="!pending && !folders.length">{{ tr('没有可浏览的子目录') }}</small>
    </nav>
    <footer>
      <small>{{ tr('只添加启动目录内的文件夹。') }}</small
      ><button class="accent" :disabled="pending || !library" @click="move(rel(), true)">
        {{ tr('选择此文件夹') }}
      </button>
    </footer>
  </div>
</template>
