<script setup lang="ts">
import { tr } from './i18n';
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  ExternalLink,
  FolderOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
} from '@lucide/vue';
import type { ProjectRow } from '../src/protocol';
import { dateSection, matches, words, type FamilyRow, type ProjectGroup } from './project-model';
import { openTab } from './api';
import ProjectPopup from './ProjectPopup.vue';
import SessionRow from './SessionRow.vue';
const props = defineProps<{
  groups: ProjectGroup[];
  names: Record<string, string>;
  current: string;
  home: string;
  id: string;
  query: string;
  recent: boolean;
  creating: boolean;
  sort: string;
}>();
const emit = defineEmits<{
  select: [p: string, id: string];
  actions: [p: string, id: string];
  create: [p: string];
  files: [p: string];
  arrange: [d: Record<string, unknown>];
  picker: [el: HTMLElement];
  focusSearch: [];
}>();
const open = ref<Record<string, boolean>>({}),
  more = ref<Record<string, number>>({}),
  archived = ref<Record<string, string[]>>({}),
  restored = ref<Record<string, Record<string, number>>>({}),
  shelf = ref(false),
  archiveGroup = ref('');
const members = computed(
  () => new Map(props.groups.flatMap((g) => g.members.map((p) => [p.id, p] as const))),
);
const choiceKey = computed(() => `desk.project-fold:${props.home}`);
function loadFolds() {
  try {
    const x = JSON.parse(localStorage.getItem(choiceKey.value) || '{}');
    open.value = Object.fromEntries(
      Object.entries(x).filter(
        (pair): pair is [string, boolean] => /^[a-f0-9]{24}$/.test(pair[0]) && typeof pair[1] === 'boolean',
      ),
    );
  } catch {
    open.value = {};
  }
}
watch(choiceKey, loadFolds, { immediate: true });
function loadArchive() {
  const a: Record<string, string[]> = {};
  for (const p of members.value.values()) {
    try {
      const x = JSON.parse(localStorage.getItem('desk.archive:' + p.path) || '[]');
      if (Array.isArray(x)) a[p.id] = x.filter((v) => typeof v === 'string');
      const overrides = JSON.parse(localStorage.getItem('desk.restored:' + p.path) || '{}');
      restored.value[p.id] = overrides && typeof overrides === 'object' ? overrides : {};
    } catch {}
  }
  archived.value = a;
}
watch(() => [...members.value.keys()].join(':'), loadArchive, { immediate: true });
function storage(e: StorageEvent) {
  if (e.key === choiceKey.value) loadFolds();
  if (e.key === null || e.key.startsWith('desk.archive:') || e.key.startsWith('desk.restored:'))
    loadArchive();
}
onMounted(() => window.addEventListener('storage', storage));
onUnmounted(() => window.removeEventListener('storage', storage));
function saveFolds(v: Record<string, boolean>) {
  open.value = v;
  try {
    localStorage.setItem(choiceKey.value, JSON.stringify(v));
  } catch {}
}
const term = computed(() => words(props.query)),
  currentGroup = computed(() => props.groups.find((g) => g.members.some((p) => p.id === props.current))?.id);
const dest = (g: ProjectGroup) => (g.id === currentGroup.value ? props.current : g.id);
const expanded = (g: ProjectGroup) =>
  term.value.length > 0 || (open.value[g.id] ?? (shelf.value || g.id === currentGroup.value || g.pinned));
function fold(g: ProjectGroup) {
  saveFolds({ ...open.value, [g.id]: !expanded(g) });
}
function foldAll(mode: 'all' | 'only' | 'none', id = '') {
  saveFolds(
    Object.fromEntries(props.groups.map((g) => [g.id, mode === 'all' || (mode === 'only' && g.id === id)])),
  );
}
const currentRow = (r: FamilyRow) =>
  r.project === props.current && (r.id === props.id || r.childIds.includes(props.id));
const stored = (r: FamilyRow) =>
  !r.busy &&
  (!!archived.value[r.project]?.includes(r.id) ||
    (!!r.archivedAt &&
      r.archivedAt >= r.ownUpdated &&
      (restored.value[r.project]?.[r.id] ?? 0) < r.archivedAt));
const archivedCount = computed(() => props.groups.reduce((n, g) => n + g.rows.filter(stored).length, 0));
function archive(rows: ProjectRow[], remove: boolean) {
  const by = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.busy && !remove) continue;
    const s = by.get(r.project) ?? new Set(archived.value[r.project]);
    if (remove) {
      s.delete(r.id);
      if (r.archivedAt) (restored.value[r.project] ??= {})[r.id] = r.archivedAt;
    } else s.add(r.id);
    by.set(r.project, s);
  }
  for (const [key, s] of by) {
    archived.value[key] = [...s];
    const p = members.value.get(key);
    if (p)
      try {
        localStorage.setItem('desk.archive:' + p.path, JSON.stringify([...s]));
        localStorage.setItem('desk.restored:' + p.path, JSON.stringify(restored.value[key] ?? {}));
      } catch {}
  }
  if (!archivedCount.value) {
    shelf.value = false;
    archiveGroup.value = '';
  }
}
const sections = computed(() =>
  props.groups.flatMap((g) => {
    const context = [g.label, ...g.members.map((p) => p.path)].join(' '),
      byGroup = matches(term.value, context);
    if (shelf.value && archiveGroup.value && g.id !== archiveGroup.value) return [];
    const available = g.rows.filter((r) => stored(r) === shelf.value);
    const rows = available
      .filter((r) => byGroup || matches(term.value, `${r.title} ${context}`))
      .sort(
        (a, b) =>
          Number(b.busy) - Number(a.busy) ||
          (props.sort === 'name'
            ? a.title.localeCompare(b.title)
            : props.sort === 'old'
              ? a.updated - b.updated
              : b.updated - a.updated),
      );
    if (
      !rows.length &&
      (!byGroup ||
        shelf.value ||
        (g.rows.length && !available.length && !g.pinned && g.id !== currentGroup.value))
    )
      return [];
    const cap = 6 + (more.value[g.id] ?? 0);
    const visible =
      term.value.length || shelf.value ? rows : rows.filter((r, i) => i < cap || r.busy || currentRow(r));
    return [{ g, rows, visible, remaining: rows.length - visible.length }];
  }),
);
const days = computed(() => {
  const entries = sections.value
    .flatMap(({ g, rows }) => rows.map((r) => ({ r, label: g.label })))
    .sort(
      (a, b) =>
        Number(b.r.busy) - Number(a.r.busy) ||
        (a.r.busy ? (b.r.created ?? 0) - (a.r.created ?? 0) : 0) ||
        b.r.updated - a.r.updated ||
        (b.r.created ?? 0) - (a.r.created ?? 0) ||
        a.r.id.localeCompare(b.r.id),
    );
  return [tr('今天'), tr('昨天'), tr('过去 7 天'), tr('更早')]
    .map((title) => ({ title, items: entries.filter(({ r }) => dateSection(r) === title) }))
    .filter((d) => d.items.length);
});
const dayFold = ref<Record<string, boolean>>({});
const menu = ref(''),
  anchor = shallowRef<HTMLElement | null>(null),
  confirmOld = ref(false),
  editing = ref(''),
  name = ref('');
const selected = computed(() => props.groups.find((g) => g.id === menu.value));
const band = computed(() => props.groups.filter((g) => g.pinned === selected.value?.pinned));
const index = computed(() => band.value.findIndex((g) => g.id === menu.value));
const oldRows = computed(
  () =>
    selected.value?.rows.filter((r) => !stored(r) && !r.busy && r.updated < Date.now() - 7 * 86400000) ?? [],
);
function show(g: ProjectGroup, el: HTMLElement) {
  menu.value = g.id;
  anchor.value = el;
  confirmOld.value = false;
}
function close() {
  menu.value = '';
  confirmOld.value = false;
}
function cmd(d: Record<string, unknown>) {
  emit('arrange', { ...d, project: menu.value });
  close();
}
function move(n: number) {
  const other = band.value[index.value + n];
  if (other) cmd({ action: 'move', anchor: other.id, side: n < 0 ? 'before' : 'after' });
}
const renameBox = ref<HTMLInputElement[]>([]);
async function rename(g: ProjectGroup) {
  close();
  editing.value = g.id;
  name.value = props.names[g.id] ?? g.name;
  await nextTick();
  renameBox.value[0]?.focus();
  renameBox.value[0]?.select();
}
function saveName(g: ProjectGroup) {
  emit('arrange', {
    project: g.id,
    action: 'rename',
    name: name.value.trim() === g.name ? '' : name.value.trim(),
  });
  editing.value = '';
}
function archiveView(g?: ProjectGroup) {
  close();
  shelf.value = true;
  archiveGroup.value = g?.id ?? '';
  if (g) saveFolds({ ...open.value, [g.id]: true });
}
const drag = ref('');
function drop(g: ProjectGroup, e: DragEvent) {
  const a = props.groups.find((x) => x.id === drag.value);
  drag.value = '';
  if (!a || g.id === a.id || a.pinned !== g.pinned) return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  emit('arrange', {
    project: a.id,
    action: 'move',
    anchor: g.id,
    side: e.clientY < r.top + r.height / 2 ? 'before' : 'after',
  });
}
function resetShelf() {
  shelf.value = false;
  archiveGroup.value = '';
}
defineExpose({ resetShelf });
</script>
<template>
  <nav :aria-label="tr('会话列表')" class="project-tree">
    <button v-if="shelf" class="other-project" @click="resetShelf">
      <Archive />{{ tr('返回活动会话') }}
    </button>
    <template v-if="recent && !shelf"
      ><section v-for="d in days" :key="d.title" class="day-section">
        <button
          class="project-line"
          :aria-label="d.title"
          :title="`${d.title} · ${d.items.length}`"
          :aria-expanded="!dayFold[d.title]"
          @click="dayFold[d.title] = !dayFold[d.title]"
        >
          <component :is="dayFold[d.title] ? ChevronRight : ChevronDown" />{{ d.title }}
          <span class="day-count">· {{ d.items.length }}</span></button
        ><template v-if="!dayFold[d.title]"
          ><SessionRow
            v-for="{ r, label } in d.items"
            :key="r.project + r.id"
            :row="r"
            :group="label"
            :active="currentRow(r)"
            :shelf="false"
            @select="emit('select', r.project, r.id)"
            @actions="emit('actions', r.project, r.id)"
            @archive="archive([r], false)"
        /></template></section
    ></template>
    <template v-else
      ><section
        v-for="{ g, rows, visible, remaining } in sections"
        :key="g.id"
        class="project-group"
        :aria-label="g.label"
      >
        <div
          class="group-head"
          :class="{ here: g.id === currentGroup }"
          :draggable="!editing && !shelf && !query"
          @dragstart="
            drag = g.id;
            $event.dataTransfer?.setData('text/plain', g.id);
          "
          @dragend="drag = ''"
          @dragover.prevent
          @drop.prevent="drop(g, $event)"
        >
          <form v-if="editing === g.id" class="project-name-form" @submit.prevent="saveName(g)">
            <input
              ref="renameBox"
              v-model="name"
              :aria-label="tr('项目名称')"
              maxlength="100"
              @keydown.esc="editing = ''"
            /><button :aria-label="tr('保存项目显示名')"><Check /></button>
          </form>
          <template v-else
            ><button
              class="project-line"
              :aria-label="g.label"
              :aria-expanded="expanded(g)"
              :title="g.path"
              aria-haspopup="dialog"
              @contextmenu.prevent="show(g, $event.currentTarget as HTMLElement)"
              @keydown.shift.f10.prevent="show(g, $event.currentTarget as HTMLElement)"
              @click="$event.altKey ? foldAll(expanded(g) ? 'none' : 'all') : fold(g)"
              @keydown.left.prevent="saveFolds({ ...open, [g.id]: false })"
              @keydown.right.prevent="saveFolds({ ...open, [g.id]: true })"
            >
              <component :is="expanded(g) ? ChevronDown : ChevronRight" /><Pin v-if="g.pinned" /><b>{{
                g.label
              }}</b
              ><i v-if="g.rows.some((r) => r.busy)" :aria-label="tr('运行中')">●</i
              ><small>{{ rows.length }}</small></button
            ><span class="group-ops"
              ><button
                :aria-label="tr('在 {0} 新建会话', g.label)"
                :disabled="creating"
                :title="tr('在此项目新建会话')"
                @click="emit('create', dest(g))"
              >
                <Plus /></button
              ><button
                :aria-label="tr('管理项目 {0}', g.label)"
                :title="tr('项目操作')"
                @click="show(g, $event.currentTarget as HTMLElement)"
              >
                <Ellipsis /></button></span
          ></template>
        </div>
        <template v-if="expanded(g)"
          ><SessionRow
            v-for="r in visible"
            :key="r.project + r.id"
            :row="r"
            :active="currentRow(r)"
            :shelf="shelf"
            @select="emit('select', r.project, r.id)"
            @actions="emit('actions', r.project, r.id)"
            @archive="archive([r], shelf)"
          /><small v-if="!rows.length" class="no-rows">{{ tr('暂无会话') }}</small
          ><button v-if="remaining" class="group-more" @click="more[g.id] = (more[g.id] ?? 0) + 20">
            {{ tr('显示更多（{0}）', remaining) }}</button
          ><button v-else-if="more[g.id] && !query && !shelf" class="group-more" @click="more[g.id] = 0">
            {{ tr('收起更多') }}
          </button></template
        >
      </section></template
    ><small v-if="!(recent && !shelf ? days.length : sections.length)" class="no-rows">{{
      query ? tr('没有匹配的项目或会话') : tr('暂无会话')
    }}</small>
    <button class="other-project" @click="emit('picker', $event.currentTarget as HTMLElement)">
      <FolderOpen />{{ tr('打开其他项目…') }}</button
    ><button v-if="archivedCount && !shelf" class="other-project" @click="archiveView()">
      <Archive />{{ tr('已归档 · {0}', archivedCount) }}
    </button>
  </nav>
  <ProjectPopup v-if="selected" :title="selected.label" :anchor="anchor" @close="close"
    ><div class="group-menu-list">
      <template v-if="!confirmOld"
        ><button data-item @click="cmd({ action: 'pin', pinned: !selected.pinned })">
          <component :is="selected.pinned ? PinOff : Pin" />{{
            selected.pinned ? tr('取消置顶项目') : tr('置顶项目')
          }}</button
        ><button data-item @click="rename(selected)"><Pencil />{{ tr('重命名项目…') }}</button
        ><button v-if="names[selected.id]" data-item @click="cmd({ action: 'rename', name: '' })">
          <RotateCcw />{{ tr('恢复目录名') }}
        </button>
        <button
          data-item
          @click="
            emit('files', dest(selected));
            close();
          "
        >
          <FolderOpen />{{ tr('在文件中打开') }}</button
        ><button
          data-item
          @click="
            openTab(undefined, dest(selected) === home ? '' : dest(selected));
            close();
          "
        >
          <ExternalLink />{{ tr('在新标签页打开') }}
        </button>
        <hr />
        <button data-item :disabled="index <= 0" @click="move(-1)"><ArrowUp />{{ tr('上移项目') }}</button
        ><button data-item :disabled="index < 0 || index >= band.length - 1" @click="move(1)">
          <ArrowDown />{{ tr('下移项目') }}</button
        ><button
          data-item
          @click="
            foldAll('only', selected.id);
            close();
          "
        >
          {{ tr('折叠其他项目') }}</button
        ><button
          data-item
          @click="
            foldAll('all');
            close();
          "
        >
          {{ tr('展开全部项目') }}</button
        ><button
          data-item
          @click="
            foldAll('none');
            close();
          "
        >
          {{ tr('折叠全部项目') }}
        </button>
        <hr />
        <button data-item :disabled="!oldRows.length" @click="confirmOld = true">
          {{ tr('归档七天前的会话（{0}）', oldRows.length) }}</button
        ><button data-item :disabled="!selected.rows.some(stored)" @click="archiveView(selected)">
          {{ tr('查看已归档（{0}）', selected.rows.filter(stored).length) }}
        </button></template
      >
      <template v-else
        ><p>{{ tr('将此项目的 {0} 条旧会话归档到本浏览器，不删除记录。', oldRows.length) }}</p>
        <button data-item @click="close">{{ tr('取消') }}</button
        ><button
          data-item
          @click="
            archive(oldRows, false);
            close();
          "
        >
          {{ tr('确认归档') }}
        </button></template
      >
    </div></ProjectPopup
  >
</template>
