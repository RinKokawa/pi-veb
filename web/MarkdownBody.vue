<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown } from './markdown';
const props = defineProps<{ text: string }>();
const safe = computed(() => renderMarkdown(props.text));
</script>
<template><div class="markdown" v-html="safe"></div></template>
