<script setup lang="ts">
import { tr } from './i18n';
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { X } from '@lucide/vue';
const props = defineProps<{ title: string; anchor: HTMLElement | null }>();
const emit = defineEmits<{ close: [] }>();
const box = ref<HTMLDialogElement>();
function place() {
  const el = box.value;
  if (!el || !el.open) return;
  if (matchMedia('(max-width: 860px)').matches) {
    el.style.removeProperty('left');
    el.style.removeProperty('top');
    return;
  }
  const rect = props.anchor?.getBoundingClientRect(),
    pad = 8;
  const x = rect?.left ?? (innerWidth - el.offsetWidth) / 2,
    y = rect?.bottom ?? (innerHeight - el.offsetHeight) / 2;
  el.style.left = Math.max(pad, Math.min(x, innerWidth - el.offsetWidth - pad)) + 'px';
  el.style.top =
    Math.max(
      pad,
      Math.min(
        y + 3,
        y + el.offsetHeight > innerHeight && rect
          ? rect.top - el.offsetHeight - 3
          : innerHeight - el.offsetHeight - pad,
      ),
    ) + 'px';
}
function key(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const nodes = Array.from(
    box.value?.querySelectorAll<HTMLButtonElement>('[data-item]:not(:disabled)') ?? [],
  );
  if (!nodes.length) return;
  e.preventDefault();
  const i = nodes.indexOf(document.activeElement as HTMLButtonElement);
  nodes[
    i < 0
      ? e.key === 'ArrowDown'
        ? 0
        : nodes.length - 1
      : (i + (e.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length
  ]?.focus();
}
let observer: ResizeObserver | undefined;
onMounted(() => {
  const el = box.value!;
  el.showModal();
  place();
  observer = new ResizeObserver(place);
  observer.observe(el);
  window.addEventListener('resize', place);
  el.querySelector<HTMLElement>('[data-focus], [data-item]:not(:disabled)')?.focus();
});
onBeforeUnmount(() => {
  box.value?.close();
  observer?.disconnect();
  window.removeEventListener('resize', place);
});
</script>
<template>
  <Teleport to="body"
    ><dialog
      ref="box"
      class="project-popup"
      :aria-label="title"
      @keydown="key"
      @cancel.prevent="emit('close')"
      @click="
        (e) => {
          if (e.target === box) {
            const r = box!.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
              emit('close');
          }
        }
      "
    >
      <header>
        <strong class="ell">{{ title }}</strong
        ><button :aria-label="tr('关闭项目菜单')" @click="emit('close')"><X /></button>
      </header>
      <slot /></dialog
  ></Teleport>
</template>
