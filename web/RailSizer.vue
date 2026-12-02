<script setup lang="ts">
import { tr } from './i18n';
import { onMounted, onBeforeUnmount, ref } from 'vue';
const props = defineProps<{ axis: 'width' | 'files' }>(),
  bar = ref<HTMLElement>(),
  value = ref(0),
  min = ref(0),
  max = ref(0);
const x = props.axis === 'width',
  css = x ? '--rail-choice' : '--file-choice',
  key = 'desk.rail.' + props.axis;
let side: HTMLElement | null = null,
  body: HTMLElement | null = null,
  watcher: ResizeObserver | undefined,
  drag: { id: number; pos: number; initial: number; old: string } | null = null;
function measure() {
  // FileTree is keyed by the selected cwd and is replaced after the initial catalog loads.
  const files = body?.querySelector<HTMLElement>('.tree');
  if (!side || !body || !files) return;
  min.value = x ? 216 : 96;
  max.value = Math.max(min.value, x ? Math.min(560, innerWidth - 420) : body.clientHeight - 110);
  value.value = Math.round(x ? side.getBoundingClientRect().width : files.getBoundingClientRect().height);
}
function set(n: number) {
  if (!Number.isFinite(n)) return;
  side?.style.setProperty(css, Math.max(min.value, Math.min(max.value, Math.round(n))) + 'px');
  measure();
}
function persist() {
  try {
    localStorage.setItem(key, String(value.value));
  } catch {}
}
function reset() {
  side?.style.removeProperty(css);
  try {
    localStorage.removeItem(key);
  } catch {}
  measure();
}
function down(e: PointerEvent) {
  if (!bar.value || drag || e.button !== 0) return;
  measure();
  drag = {
    id: e.pointerId,
    pos: x ? e.clientX : e.clientY,
    initial: value.value,
    old: side?.style.getPropertyValue(css) ?? '',
  };
  bar.value.setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  if (drag?.id === e.pointerId) set(drag.initial + (x ? e.clientX - drag.pos : drag.pos - e.clientY));
}
function end(e: PointerEvent, cancel = false) {
  if (drag?.id !== e.pointerId) return;
  if (cancel) {
    if (drag.old) side?.style.setProperty(css, drag.old);
    else side?.style.removeProperty(css);
  } else persist();
  drag = null;
  if (bar.value?.hasPointerCapture(e.pointerId)) bar.value.releasePointerCapture(e.pointerId);
  measure();
}
function keyboard(e: KeyboardEvent) {
  if (e.key === 'Home') {
    e.preventDefault();
    reset();
    return;
  }
  const dir = x ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: 1, ArrowDown: -1 };
  const step = dir[e.key as keyof typeof dir];
  if (step) {
    e.preventDefault();
    measure();
    set(value.value + step * (e.shiftKey ? 40 : 12));
    persist();
  }
}
onMounted(() => {
  side = bar.value!.closest('.sidebar');
  body = side?.querySelector('.side-body') ?? null;
  if (!side || !body) return;
  measure();
  try {
    const n = Number(localStorage.getItem(key));
    if (n >= 96 && n <= 2400) side.style.setProperty(css, n + 'px');
  } catch {}
  watcher = new ResizeObserver(measure);
  for (const el of [side, body, body.querySelector('.sessions')]) if (el) watcher.observe(el);
  measure();
});
onBeforeUnmount(() => watcher?.disconnect());
</script>
<template>
  <div
    ref="bar"
    role="separator"
    tabindex="0"
    class="rail-sizer"
    :class="axis"
    :aria-label="x ? tr('调整侧栏宽度') : tr('调整文件区高度')"
    :aria-orientation="x ? 'vertical' : 'horizontal'"
    :aria-valuenow="value"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :title="tr('拖动或用方向键调整，双击还原')"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="end($event)"
    @pointercancel="end($event, true)"
    @lostpointercapture="end($event, true)"
    @dblclick="reset"
    @keydown="keyboard"
  />
</template>
