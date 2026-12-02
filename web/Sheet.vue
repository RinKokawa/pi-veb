<script setup lang="ts">
import { tr } from './i18n';
import { onMounted, ref } from 'vue';
import { X } from '@lucide/vue';
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    class="sheet"
    :aria-label="title"
    @cancel.prevent="emit('close')"
    @click="
      (e) => {
        if (e.target === dialog) {
          const r = dialog!.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            emit('close');
        }
      }
    "
  >
    <header>
      <strong>{{ title }}</strong
      ><button class="icon" :aria-label="tr('关闭面板')" @click="emit('close')"><X /></button>
    </header>
    <section class="sheet-body"><slot /></section>
  </dialog>
</template>
