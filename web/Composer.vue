<script setup lang="ts">
import { tr } from './i18n';
import { computed, ref, watch } from 'vue';
import { ArrowRight, Square, ImagePlus, Cpu, Lightbulb, Wrench, Minimize2, X } from '@lucide/vue';
import { api } from './api';
import type { FileItem, ImageInput, Summary } from '../src/protocol';
const props = defineProps<{
  scope: string;
  rows: Summary[];
  model: string | null;
  label: string;
  thinking: string;
  preset: string;
  busy: boolean;
  waiting: boolean;
  scopePending: boolean;
  modifier: boolean;
  submit: (text: string, images: ImageInput[], moved: (scope: string) => void) => Promise<boolean>;
}>();
const text = defineModel<string>({ required: true });
const emit = defineEmits<{
  panel: [name: string, anchor?: HTMLElement];
  command: [name: string];
  stop: [];
  reference: [id: string];
  error: [text: string];
}>();
const picker = ref<HTMLInputElement>(),
  textarea = ref<HTMLTextAreaElement>();
type Attachment = { name: string; image?: ImageInput; text?: string; size: number };
const buckets = ref<Record<string, Attachment[]>>({});
const attached = computed(() => buckets.value[props.scope] ?? []);
const commands: Record<string, string> = {
  get new() {
    return tr('新建会话');
  },
  get model() {
    return tr('选择模型');
  },
  get thinking() {
    return tr('推理级别');
  },
  get tools() {
    return tr('工具预设');
  },
  get compact() {
    return tr('压缩上下文');
  },
  get history() {
    return tr('完整历史');
  },
  get export() {
    return tr('导出 Markdown');
  },
  get settings() {
    return tr('界面设置');
  },
  get skills() {
    return tr('技能');
  },
  get agents() {
    return tr('会话代理');
  },
  get mcp() {
    return tr('MCP 配置');
  },
  get plugins() {
    return tr('插件');
  },
  get session() {
    return tr('会话信息');
  },
  get name() {
    return tr('会话标题');
  },
  get clone() {
    return tr('创建独立副本');
  },
};
const cmd = computed(() =>
  /^\/[a-z]*$/i.test(text.value)
    ? Object.keys(commands).filter((s) => s.startsWith(text.value.slice(1)))
    : [],
);
const refQuery = computed(() => text.value.match(/(?:^|\s)#([^\s#]*)$/)?.[1]);
const references = computed(() =>
  refQuery.value === undefined
    ? []
    : props.rows.filter((r) => r.title.toLowerCase().includes(refQuery.value!.toLowerCase())).slice(0, 8),
);
const mention = computed(() => text.value.match(/(?:^|\s)@([^\s@]*)$/)?.[1]);
const matches = ref<FileItem[]>([]);
watch([mention, () => props.scope], ([name], _, cleanup) => {
  matches.value = [];
  if (name === undefined) return;
  let live = true;
  const tm = setTimeout(() => {
    void api<FileItem[]>('files/search?q=' + encodeURIComponent(name))
      .then((rows) => {
        if (live) matches.value = rows.slice(0, 8);
      })
      .catch(() => {});
  }, 160);
  cleanup(() => {
    live = false;
    clearTimeout(tm);
  });
});
function insert(path: string) {
  text.value = text.value.replace(/@[^\s@]*$/, '') + `@${path} `;
  textarea.value?.focus();
}
function run(name: string) {
  text.value = '';
  emit('command', name);
}
async function attach(files: FileList | null) {
  if (!files) return;
  const key = props.scope;
  const all = [...(buckets.value[key] ?? [])];
  try {
    for (const f of Array.from(files)) {
      if (all.length >= 4) throw Error(tr('最多附加 4 个文件。'));
      if (['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
        if (all.reduce((n, x) => n + (x.image ? x.size : 0), 0) + f.size > 2 * 1024 * 1024)
          throw Error(tr('图片合计不能超过 2 MiB。'));
        const data = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result).split(',')[1]);
          r.onerror = () => rej(Error(tr('读取失败')));
          r.readAsDataURL(f);
        });
        all.push({ name: f.name, size: f.size, image: { type: 'image', mimeType: f.type, data } });
      } else {
        if (f.size > 64000) throw Error(tr('文本附件过大。'));
        const body = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
        if (body.includes('\0')) throw Error(tr('不支持二进制附件。'));
        all.push({ name: f.name, size: f.size, text: body });
      }
    }
    buckets.value[key] = all;
  } catch (e) {
    emit('error', (e as Error).message);
  } finally {
    if (picker.value) picker.value.value = '';
  }
}
const allowed = computed(
  () => !props.busy && !props.waiting && (!!text.value.trim() || attached.value.length > 0),
);
async function send() {
  if (!allowed.value) return;
  const raw = text.value.trim(),
    key = props.scope,
    items = [...attached.value];
  if (!items.length && raw.startsWith('/') && Object.hasOwn(commands, raw.slice(1))) {
    run(raw.slice(1));
    return;
  }
  const message =
    [raw, ...items.filter((a) => a.text !== undefined).map((a) => tr('文件：{0}\n\n{1}', a.name, a.text))]
      .filter(Boolean)
      .join('\n\n') || tr('请查看附件。');
  if (message.length > 32000) {
    emit('error', tr('消息与文本附件合计最多 32000 字。'));
    return;
  }
  let sentScope = key;
  const ok = await props.submit(
    message,
    items.flatMap((a) => (a.image ? [a.image] : [])),
    (scope) => {
      moveAttachments(key, scope);
      sentScope = scope;
    },
  );
  // A delayed response belongs to the originating draft, not whichever tab is now selected.
  if (ok && buckets.value[sentScope])
    buckets.value[sentScope] = buckets.value[sentScope].filter((a) => !items.includes(a));
}
function onKey(e: KeyboardEvent) {
  if (
    e.key === 'Enter' &&
    !e.isComposing &&
    e.keyCode !== 229 &&
    !e.shiftKey &&
    (!props.modifier || e.ctrlKey || e.metaKey)
  ) {
    e.preventDefault();
    void send();
  }
}
function resize() {
  const t = textarea.value;
  if (t) {
    t.style.height = 'auto';
    if (text.value) t.style.height = Math.min(t.scrollHeight, 150) + 'px';
  }
}
watch(text, resize, { flush: 'post' });
function moveAttachments(from: string, to: string) {
  if (from !== to && buckets.value[from]?.length && !buckets.value[to]?.length) {
    buckets.value[to] = buckets.value[from];
    delete buckets.value[from];
  }
}
defineExpose({
  focus: () => textarea.value?.focus(),
  moveAttachments,
  hasAttachments: (scope: string) => !!buckets.value[scope]?.length,
});
</script>
<template>
  <div class="composer" :aria-busy="scopePending">
    <div v-if="!scopePending && (cmd.length || matches.length || references.length)" class="completions">
      <button v-for="c in cmd" :key="c" @click="run(c)">
        <code>/{{ c }}</code
        >{{ commands[c] }}</button
      ><button v-for="f in matches" :key="f.path" @click="insert(f.path)">@{{ f.path }}</button
      ><button v-for="r in references" :key="r.id" @click="emit('reference', r.id)"># {{ r.title }}</button>
    </div>
    <div class="input-box">
      <div v-if="attached.length" class="chips">
        <button
          v-for="(a, i) in attached"
          :key="i"
          :title="tr('移除 ') + a.name"
          @click="attached.splice(i, 1)"
        >
          {{ a.name }} <X />
        </button>
      </div>
      <div class="input-line">
        <textarea
          ref="textarea"
          v-model="text"
          :aria-label="tr('消息')"
          rows="1"
          maxlength="32000"
          :readonly="scopePending"
          :placeholder="scopePending ? tr('正在准备工作区…') : tr('消息…输入 / 使用命令，输入 @ 查找文件')"
          @keydown="onKey"
        /><button v-if="busy" class="send stop" :aria-label="tr('停止生成')" @click="emit('stop')">
          <Square />{{ tr('停止') }}</button
        ><button v-else class="send" :disabled="!allowed" :aria-label="tr('发送')" @click="send">
          <ArrowRight />{{ tr('发送') }}
        </button>
      </div>
    </div>
    <div class="composer-tools">
      <input ref="picker" type="file" hidden multiple @change="attach(picker?.files ?? null)" /><button
        :title="tr('附加图片或文本')"
        :aria-label="tr('附加文件')"
        :disabled="scopePending"
        @click="picker?.click()"
      >
        <ImagePlus /></button
      ><button
        class="model-button ell"
        :title="model || tr('选择模型')"
        :aria-label="tr('选择模型')"
        @click="emit('panel', 'models', $event.currentTarget as HTMLElement)"
      >
        <Cpu /><span class="ell">{{
          label || model?.split('/').slice(1).join('/') || tr('选择模型')
        }}</span></button
      ><span class="spacer" /><button
        :title="tr('更改推理级别')"
        :aria-label="tr('更改推理级别')"
        @click="emit('panel', 'thinking', $event.currentTarget as HTMLElement)"
      >
        <Lightbulb />{{ thinking || 'auto' }}</button
      ><button
        :title="tr('更改工具预设')"
        :aria-label="tr('更改工具预设')"
        @click="emit('panel', 'preset', $event.currentTarget as HTMLElement)"
      >
        <Wrench />{{ preset === 'none' ? tr('仅聊天') : preset }}</button
      ><button :title="tr('压缩上下文')" :aria-label="tr('压缩上下文')" @click="emit('panel', 'compact')">
        <Minimize2 />{{ tr('压缩') }}
      </button>
    </div>
  </div>
</template>
