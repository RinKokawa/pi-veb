<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { Check, LockKeyhole, Search, X } from '@lucide/vue';
import type { Controls, ModelList, ToolPreset, ToolPresetOption } from '../src/protocol';
import { api } from './api';
const props = defineProps<{
  kind: string;
  id: string;
  anchor: HTMLElement | null;
  model: string | null;
  thinking: string;
  preset: ToolPreset;
  toolPresets: ToolPresetOption[];
}>();
const emit = defineEmits<{ choose: [kind: string, value: string]; close: [] }>();
const box = ref<HTMLElement>(),
  input = ref<HTMLInputElement>(),
  filter = ref(''),
  opts = ref<{ id: string; name: string; group: string }[]>([]),
  error = ref(''),
  loading = ref(true);
const label = computed(() =>
  props.kind === 'models' ? '选择模型' : props.kind === 'thinking' ? '推理级别' : '工具预设',
);
const groups = computed(() => {
  const m = new Map<string, typeof opts.value>();
  for (const r of opts.value) {
    if (!(r.id + ' ' + r.name).toLowerCase().includes(filter.value.toLowerCase())) continue;
    const g = m.get(r.group) ?? [];
    g.push(r);
    m.set(r.group, g);
  }
  return [...m];
});
const presetDescriptions: Record<ToolPreset, string> = {
  configured: '启动配置',
  none: '仅聊天',
  'read-only': '只读工具',
  default: '开发工具',
  full: '全部内置工具',
};
function pickPreset(p: ToolPresetOption) {
  if (!p.enabled) return;
  if (p.id === props.preset) emit('close');
  else emit('choose', 'tools', p.id);
}
const active = computed(() =>
  props.kind === 'models' ? props.model : props.kind === 'thinking' ? props.thinking : props.preset,
);
watch(
  [() => props.kind, () => props.id],
  async ([k, id], _, clean) => {
    let live = true;
    clean(() => (live = false));
    loading.value = true;
    error.value = '';
    filter.value = '';
    opts.value = [];
    try {
      if (k === 'models') {
        const d = await api<ModelList>('models');
        if (live) opts.value = d.models.map((m) => ({ id: m.key, name: m.label, group: m.provider }));
      } else if (k === 'thinking') {
        const c = await api<Controls>(`sessions/${id}/controls`);
        if (live) opts.value = c.levels.map((l) => ({ id: l, name: l, group: '推理级别' }));
      }
    } catch (e) {
      if (live) error.value = (e as Error).message;
    } finally {
      if (live) {
        loading.value = false;
        await nextTick();
        place();
      }
    }
  },
  { immediate: true },
);
function place() {
  if (!box.value) return;
  const vv = window.visualViewport,
    top = vv?.offsetTop ?? 0,
    left = vv?.offsetLeft ?? 0,
    h = vv?.height ?? innerHeight,
    w = vv?.width ?? innerWidth;
  const a = props.anchor?.isConnected
    ? props.anchor.getBoundingClientRect()
    : document.querySelector('.composer-tools')?.getBoundingClientRect();
  const y = a?.top ?? top + h * 0.7,
    b = a?.bottom ?? y;
  const above = y - top > Math.min(300, top + h - b);
  const el = box.value;
  el.style.width =
    Math.min(props.kind === 'models' ? 360 : props.kind === 'preset' ? 300 : 235, w - 16) + 'px';
  const edge = props.kind === 'preset' && a ? a.right - el.offsetWidth : (a?.left ?? left + 8);
  el.style.left = Math.max(left + 8, Math.min(edge, left + w - el.offsetWidth - 8)) + 'px';
  el.style.maxHeight = Math.max(85, Math.min(400, above ? y - top - 10 : top + h - b - 10)) + 'px';
  el.style.top = (above ? Math.max(top + 4, y - el.offsetHeight - 4) : b + 4) + 'px';
}
function outside(e: PointerEvent) {
  if (!box.value?.contains(e.target as Node) && !props.anchor?.contains(e.target as Node)) emit('close');
}
function key(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    emit('close');
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const nodes = Array.from(
      box.value?.querySelectorAll<HTMLButtonElement>('.pick-row:not(:disabled)') ?? [],
    );
    const i = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const n = e.key === 'ArrowDown' ? i + 1 : (i < 0 ? 0 : i) - 1;
    nodes[(n + nodes.length) % nodes.length]?.focus();
  }
}
let size: ResizeObserver | undefined;
onMounted(() => {
  place();
  size = new ResizeObserver(place);
  if (box.value) size.observe(box.value);
  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
  window.addEventListener('resize', place);
  document.addEventListener('pointerdown', outside);
  (input.value ?? box.value)?.focus();
});
onUnmounted(() => {
  size?.disconnect();
  window.visualViewport?.removeEventListener('resize', place);
  window.visualViewport?.removeEventListener('scroll', place);
  window.removeEventListener('resize', place);
  document.removeEventListener('pointerdown', outside);
});
</script>
<template>
  <Teleport to="body"
    ><div ref="box" tabindex="-1" class="control-picker" role="dialog" :aria-label="label" @keydown="key">
      <header>
        <strong>{{ label }}</strong
        ><button aria-label="关闭选择器" @click="emit('close')"><X /></button>
      </header>
      <label v-if="kind === 'models'" class="config-filter"
        ><Search /><input
          ref="input"
          v-model="filter"
          aria-label="查找模型"
          placeholder="按模型或提供方搜索…"
      /></label>
      <div v-if="kind === 'preset'" class="pick-list">
        <button
          v-for="p in toolPresets"
          :key="p.id"
          class="pick-row preset-row"
          :disabled="!p.enabled"
          :aria-label="p.id === 'none' ? 'chat-only' : p.id"
          :aria-describedby="`purpose-${p.id} names-${p.id}`"
          :aria-pressed="preset === p.id"
          @click="pickPreset(p)"
        >
          <span class="preset-mark"
            ><Check v-if="preset === p.id" /><LockKeyhole v-else-if="!p.enabled"
          /></span>
          <span>{{ p.id === 'none' ? 'chat-only' : p.id }}</span>
          <span :id="'purpose-' + p.id" class="preset-purpose"
            >{{ presetDescriptions[p.id] }}{{ p.enabled ? '' : ' · 需 --coding' }}</span
          >
          <small :id="'names-' + p.id">{{ p.tools.length ? p.tools.join(' · ') : '不调用工具' }}</small>
        </button>
        <p v-if="!toolPresets.length" class="preset-tip">正在读取工作区工具权限…</p>
        <p v-else-if="toolPresets.some((p) => !p.enabled)" class="preset-tip">
          当前实例只读。要使用开发工具，请在受信任项目单独用 <code>--coding</code> 启动。
        </p>
      </div>
      <div v-else class="pick-list">
        <p v-if="error" role="alert">{{ error }}</p>
        <small v-else-if="loading">读取中…</small
        ><small v-else-if="!groups.length">没有可选项。模型需先在 Pi 终端配置。</small
        ><template v-for="[g, list] in groups" :key="g"
          ><h4>{{ g }}</h4>
          <button
            v-for="r in list"
            :key="r.id"
            class="pick-row"
            :aria-label="r.name + ' ' + r.id"
            :aria-pressed="active === r.id"
            @click="emit('choose', kind === 'models' ? 'model' : 'thinking', r.id)"
          >
            <span class="ell">{{ r.name }}</span
            ><Check v-if="active === r.id" /></button
        ></template>
      </div></div
  ></Teleport>
</template>
