<script setup lang="ts">
import { tr } from './i18n';
import { computed } from 'vue';
import type { ChatLine } from '../src/protocol';
import { timeline, money } from './timeline';
import TranscriptStep from './TranscriptStep.vue';
import { ChevronRight } from '@lucide/vue';
const p = defineProps<{
  messages: ChatLine[];
  modelNames: Map<string, string>;
  stamps: boolean;
  markdown: boolean;
  native: boolean;
  disabled: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ copy: [v: string]; fork: [i: number]; edit: [i: number] }>();
const parts = computed(() => timeline(p.messages));
const style = computed(() => ({
  stamps: p.stamps,
  modelNames: p.modelNames,
  markdown: p.markdown,
  native: p.native,
  disabled: p.disabled,
  busy: p.busy,
}));
</script>
<template>
  <template v-for="s in parts" :key="s.steps[0].i"
    ><details v-if="s.answer" class="process-group">
      <summary>
        <ChevronRight />{{ tr('{0} 条过程消息 · {1} 次工具调用', s.steps.length, s.tools)
        }}<span v-if="s.elapsed != null">{{
          tr('· 耗时 {0}{1}s', s.elapsed >= 60 ? Math.floor(s.elapsed / 60) + 'm ' : '', s.elapsed % 60)
        }}</span
        ><span v-if="s.usage"> · {{ money(s.usage.cost) }}</span>
      </summary>
      <TranscriptStep
        v-for="a in s.steps"
        :key="a.i"
        :step="a"
        v-bind="style"
        @copy="emit('copy', $event)"
        @fork="emit('fork', $event)"
        @edit="emit('edit', $event)"
      />
    </details>
    <TranscriptStep
      v-for="a in s.answer ? [s.answer] : s.steps"
      :key="a.i"
      :step="a"
      v-bind="style"
      @copy="emit('copy', $event)"
      @fork="emit('fork', $event)"
      @edit="emit('edit', $event)"
  /></template>
</template>
