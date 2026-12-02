<script setup lang="ts">
import type { RecordedUsage } from '../src/protocol';
import { short, money } from './timeline';
defineProps<{ value: RecordedUsage; partial?: boolean }>();
</script>
<template>
  <span class="usage-strip" :aria-label="partial ? '最近片段用量' : '记录用量'"
    ><small v-if="partial">片段</small
    ><span :title="'输入 Token：' + value.input">↑ {{ short(value.input) }}</span
    ><span :title="'输出 Token：' + value.output">↓ {{ short(value.output) }}</span
    ><span v-if="value.cacheRead" :title="'缓存读取：' + value.cacheRead">R{{ short(value.cacheRead) }}</span
    ><span v-if="value.cacheWrite" :title="'缓存写入：' + value.cacheWrite"
      >W{{ short(value.cacheWrite) }}</span
    ><span :title="'记录的预估费用（美元）：' + value.cost">{{ money(value.cost) }}</span></span
  >
</template>
