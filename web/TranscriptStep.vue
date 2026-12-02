<script setup lang="ts">
import { tr } from './i18n';
import { computed } from 'vue';
import { locale } from './i18n';
import { Copy, GitFork, Pencil, Lightbulb, ChevronDown, FileText, Layers } from '@lucide/vue';
import type { Step } from './timeline';
import { clock, revealMessage } from './timeline';
import UsageStrip from './UsageStrip.vue';
import MarkdownBody from './MarkdownBody.vue';
const props = defineProps<{
  step: Step;
  modelNames: Map<string, string>;
  stamps: boolean;
  markdown: boolean;
  native: boolean;
  disabled: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ copy: [v: string]; fork: [i: number]; edit: [i: number] }>();
const m = computed(() => props.step.m);
function body(text: string) {
  const n = text.indexOf('\n');
  return n < 0 ? '' : text.slice(n + 1);
}
</script>
<template>
  <article
    :id="'msg-' + step.i"
    :class="[
      'message',
      m.role,
      { 'compact-step': !m.text || m.role === 'tool', 'compaction-step': !!m.compaction },
    ]"
  >
    <div v-if="m.compaction" class="compaction-card">
      <header>
        <code>compaction</code><time v-if="stamps">{{ clock(m.at) }}</time>
      </header>
      <div>
        <Layers /><span
          ><strong>{{ tr('会话已压缩') }}</strong
          ><small v-if="m.compaction.tokens">{{
            tr('压缩前 {0} Token', m.compaction.tokens.toLocaleString(locale))
          }}</small></span
        >
      </div>
    </div>
    <template v-else
      ><small v-if="m.role === 'assistant' && m.model" class="author-model">{{
        modelNames.get(`${m.provider}/${m.model}`) ?? m.model
      }}</small>
      <div v-if="m.thought" class="thought-line" :title="tr('记录含思考步骤，不显示思考正文或签名')">
        <Lightbulb />{{ tr('思考') }}
      </div>
      <div v-if="m.role === 'user'" class="user-bubble">
        <MarkdownBody v-if="markdown" :text="m.text" /><template v-else>{{ m.text }}</template>
      </div>
      <MarkdownBody v-else-if="m.role === 'assistant' && m.text" :text="m.text" />
      <details
        v-for="(call, n) in step.tools"
        :id="call.index !== undefined ? 'msg-' + call.index : undefined"
        :key="call.key ?? n"
        class="tool-card"
        :class="{ ok: call.result && !call.result.result?.failed, failed: call.result?.result?.failed }"
      >
        <summary>
          <b>{{ call.name }}</b
          ><span v-if="call.file" class="ell" :title="call.file">{{ call.file }}</span
          ><small v-if="call.result?.result?.failed">{{ tr('失败') }}</small
          ><small v-else-if="!call.result">{{ busy ? tr('等待结果') : tr('未见结果') }}</small
          ><ChevronDown />
        </summary>
        <pre>{{
          call.result ? body(call.result.text) || tr('（无文本结果）') : tr('当前记录中没有对应的工具结果。')
        }}</pre>
      </details>
      <div v-if="step.files?.length" class="file-refs">
        <button
          v-for="f in step.files"
          :key="f.file"
          :title="tr('定位工具调用：') + f.file"
          @click="revealMessage(f.i)"
        >
          <FileText />{{ f.file.split('/').at(-1) }}
        </button>
      </div>
      <div v-if="m.usage || (m.text && m.role !== 'tool') || !native" class="msg-foot">
        <UsageStrip v-if="m.usage" :value="m.usage" /><button
          v-if="m.text"
          :title="tr('复制消息')"
          :aria-label="tr('复制消息')"
          @click="emit('copy', m.text)"
        >
          <Copy />{{ tr('复制') }}</button
        ><button
          v-if="!native"
          :title="tr('从此条创建独立副本')"
          :disabled="disabled"
          @click="emit('fork', step.i)"
        >
          <GitFork />{{ tr('从此分叉') }}</button
        ><button v-if="!native && m.role === 'user'" :disabled="disabled" @click="emit('edit', step.i)">
          <Pencil />{{ tr('从此处编辑') }}</button
        ><time v-if="stamps && m.text && m.role !== 'tool'">{{ clock(m.at) }}</time>
      </div></template
    >
  </article>
</template>
