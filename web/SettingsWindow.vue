<script setup lang="ts">
import { tr } from './i18n';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  SlidersHorizontal,
  Cpu,
  Layers,
  Bot,
  Puzzle,
  Cable,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
  Search,
} from '@lucide/vue';
import { api } from './api';
import { locales, locale, selectLocale, uiMessage } from './i18n';
import MarkdownBody from './MarkdownBody.vue';
import { defaults, themes, type Preferences } from './preferences';
import type { ModelCard, ModelList, ResourceKind, ResourceItem, ResourceList } from '../src/protocol';
const props = defineProps<{
  start: string;
  prefs: Preferences;
  root: string;
  model: string | null;
  readOnly: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ close: []; model: [key: string]; insert: [text: string] }>();
const sections = [
  {
    id: 'general',
    get label() {
      return tr('常规');
    },
    icon: SlidersHorizontal,
  },
  {
    id: 'models',
    get label() {
      return tr('模型');
    },
    icon: Cpu,
  },
  {
    id: 'skills',
    get label() {
      return tr('技能');
    },
    icon: Layers,
  },
  {
    id: 'agents',
    get label() {
      return tr('子代理');
    },
    icon: Bot,
  },
  {
    id: 'plugins',
    get label() {
      return tr('插件');
    },
    icon: Puzzle,
  },
  { id: 'mcp', label: 'MCP', icon: Cable },
] as const;
type Tab = (typeof sections)[number]['id'];
type Level = 'home' | 'section' | 'detail';
const media = matchMedia('(max-width: 640px)'),
  phone = ref(media.matches),
  dialog = ref<HTMLDialogElement>();
const tab = ref<Tab>(sections.find((t) => t.id === props.start)?.id ?? 'general'),
  level = ref<Level>(props.start === 'general' && phone.value ? 'home' : 'section'),
  sel = ref(''),
  q = ref(''),
  rev = ref(0);
const models = ref<ModelCard[]>([]),
  resources = ref<ResourceItem[]>([]),
  warnings = ref<string[]>([]),
  defaultKey = ref<string | null>(null),
  loading = ref(false),
  error = ref(''),
  doc = ref(''),
  docState = ref('');
const notes: Record<ResourceKind, string> = {
  get skills() {
    return tr('只读查看指令。插入草稿不会执行技能或发送消息。');
  },
  get agents() {
    return tr('显示全局与项目的子代理配置；Pi Veb 不会启动这些代理。');
  },
  get plugins() {
    return tr('显示已声明的 Pi 软件包。安装、启停与更新由 Pi 终端管理。');
  },
  get mcp() {
    return tr('显示本地 MCP 配置，不启动进程或连接服务器；不展示鉴权、环境变量和命令参数。');
  },
};
const rows = computed(() =>
  tab.value === 'models'
    ? models.value.map((m) => ({ id: m.key, name: m.label, group: m.provider, sub: m.key }))
    : resources.value.map((r) => ({
        id: r.id,
        name: tab.value === 'plugins' && r.name === '本地或远程软件包' ? tr('本地或远程软件包') : r.name,
        group: uiMessage(r.scope),
        sub:
          tab.value === 'plugins' || tab.value === 'mcp'
            ? r.source.replace(/^Pi 配置\//, tr('Pi 配置/'))
            : r.source,
      })),
);
const groups = computed(() => {
  const g = new Map<string, typeof rows.value>();
  for (const r of rows.value) {
    if (![r.name, r.group, r.sub].join(' ').toLowerCase().includes(q.value.trim().toLowerCase())) continue;
    const l = g.get(r.group) ?? [];
    l.push(r);
    g.set(r.group, l);
  }
  return [...g];
});
const chosen = computed(
  () => groups.value.flatMap(([, list]) => list).find((r) => r.id === sel.value) || groups.value[0]?.[1][0],
);
const model = computed(() => models.value.find((m) => m.key === chosen.value?.id)),
  resource = computed(() => resources.value.find((r) => r.id === chosen.value?.id));
const label = computed(() => sections.find((s) => s.id === tab.value)!.label);
const description = computed(() => {
  const text = resource.value?.description ?? '';
  if (tab.value === 'plugins') return uiMessage(text);
  if (tab.value === 'mcp') {
    const m = /^(HTTP|标准输入输出) · (已配置|配置已停用)；Desk 未连接此服务器。$/.exec(text);
    if (m) return tr('{0} · {1}；Desk 未连接此服务器。', m[1] === 'HTTP' ? 'HTTP' : 'stdio', uiMessage(m[2]));
  }
  return text; // Skill and agent descriptions belong to their authors.
});
watch(
  [tab, rev, () => props.root],
  async ([t], _, clean) => {
    let live = true;
    clean(() => (live = false));
    error.value = '';
    warnings.value = [];
    models.value = [];
    resources.value = [];
    loading.value = t !== 'general';
    if (t === 'general') return;
    try {
      if (t === 'models') {
        const v = await api<ModelList>('models' + (rev.value ? '?refresh=1' : ''));
        if (live) {
          models.value = v.models;
          defaultKey.value = v.defaultKey;
        }
      } else {
        const v = await api<ResourceList>('config/' + t);
        if (live) {
          resources.value = v.items;
          warnings.value = v.warnings;
        }
      }
    } catch (e) {
      if (live) error.value = (e as Error).message;
    } finally {
      if (live) loading.value = false;
    }
  },
  { immediate: true },
);
watch(
  [tab, resource, level, phone],
  async ([t, r, l, small], _, clean) => {
    let live = true;
    clean(() => (live = false));
    doc.value = '';
    docState.value = '';
    if (!r?.readable || (small && l !== 'detail')) return;
    docState.value = tr('读取中…');
    try {
      const v = await api<{ text: string }>(`config/${t}/${r.id}`);
      if (live) {
        doc.value = v.text;
        docState.value = '';
      }
    } catch (e) {
      if (live) docState.value = (e as Error).message;
    }
  },
  { immediate: true },
);
const tag = crypto.randomUUID();
let depth = 0;
let afterBack: (() => void) | undefined;
function remember() {
  if (!phone.value) return;
  depth++;
  history.pushState(
    { ...history.state, deskSettings: { tag, depth, tab: tab.value, level: level.value, sel: sel.value } },
    '',
  );
}
function section(t: Tab) {
  tab.value = t;
  q.value = '';
  sel.value = '';
  level.value = 'section';
  remember();
}
function pick(id: string) {
  sel.value = id;
  level.value = 'detail';
  remember();
}
function back() {
  if (depth > 1) {
    history.back();
    return;
  }
  level.value = level.value === 'detail' ? 'section' : 'home';
}
function pop(e: PopStateEvent) {
  const s = e.state?.deskSettings;
  if (s?.tag === tag) {
    depth = s.depth;
    tab.value = s.tab;
    level.value = s.level;
    sel.value = s.sel;
  } else if (depth) {
    depth = 0;
    const act = afterBack;
    afterBack = undefined;
    emit('close');
    act?.();
  }
}
// Finish unwinding the phone's drill-down before an action changes the session URL.
function leave(act: () => void) {
  if (afterBack) return;
  if (depth && history.state?.deskSettings?.tag === tag) {
    afterBack = act;
    history.go(-depth);
    return;
  }
  emit('close');
  act();
}
function close() {
  leave(() => {});
}
function useModel(key: string) {
  leave(() => emit('model', key));
}
function useExcerpt(text: string) {
  leave(() => emit('insert', text));
}
function size() {
  phone.value = media.matches;
  if (!phone.value && level.value === 'home') level.value = 'section';
}
onMounted(() => {
  dialog.value?.showModal();
  window.addEventListener('popstate', pop);
  media.addEventListener('change', size);
  if (phone.value) {
    const l = level.value;
    level.value = 'home';
    remember();
    if (l === 'section') {
      level.value = 'section';
      remember();
    }
  }
});
onUnmounted(() => {
  window.removeEventListener('popstate', pop);
  media.removeEventListener('change', size);
  if (depth && history.state?.deskSettings?.tag === tag) history.go(-depth);
});
</script>
<template>
  <dialog
    ref="dialog"
    class="config-window"
    :aria-label="tr('设置')"
    @cancel.prevent="phone && level !== 'home' ? back() : close()"
    @click="
      (e) => {
        if (e.target === dialog) {
          const b = dialog!.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
        }
      }
    "
  >
    <header class="config-bar">
      <button
        v-if="phone && level !== 'home'"
        class="back"
        :aria-label="level === 'detail' ? tr('返回{0}', label) : tr('返回设置')"
        @click="back"
      >
        <ChevronLeft />{{ tr('返回') }}</button
      ><strong>{{
        phone && level !== 'home' ? (level === 'detail' ? chosen?.name : label) : tr('设置')
      }}</strong>
      <nav v-if="!phone" :aria-label="tr('设置栏目')">
        <button
          v-for="s in sections"
          :key="s.id"
          :aria-current="s.id === tab ? 'page' : undefined"
          @click="section(s.id)"
        >
          <component :is="s.icon" />{{ s.label }}
        </button>
      </nav>
      <button class="config-close" :aria-label="tr('关闭面板')" @click="close"><X /></button>
    </header>
    <nav v-if="phone && level === 'home'" class="config-home" :aria-label="tr('设置栏目')">
      <button v-for="s in sections" :key="s.id" @click="section(s.id)">
        <component :is="s.icon" />{{ s.label }}<ChevronRight />
      </button>
    </nav>
    <div v-else-if="tab === 'general'" class="general-page">
      <section>
        <label class="option-line"
          >{{ tr('界面语言')
          }}<select
            :aria-label="tr('界面语言')"
            :value="locale"
            @change="selectLocale(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="(name, code) in locales" :key="code" :value="code" :lang="code">{{ name }}</option>
          </select></label
        >
      </section>
      <section>
        <h3>{{ tr('外观') }}</h3>
        <div class="theme-choices" role="radiogroup" :aria-label="tr('外观')">
          <button
            v-for="(n, k) in themes"
            :key="k"
            role="radio"
            :aria-checked="prefs.theme === k"
            @click="prefs.theme = k"
          >
            <i :data-swatch="k">{{ n }}</i>
          </button>
        </div>
      </section>
      <section>
        <h3>{{ tr('字体与布局') }}</h3>
        <small>{{ tr('使用浏览器设备上的字体，可用逗号分隔；留空使用默认字体。') }}</small>
        <div v-for="f in ['font', 'mono'] as const" :key="f" class="scale-setting">
          <label
            >{{ f === 'font' ? tr('界面字体') : tr('等宽字体')
            }}<input
              v-model="prefs[f]"
              :aria-label="f === 'font' ? tr('界面字体') : tr('等宽字体')"
              maxlength="160"
              :placeholder="tr('系统默认')"
            /><output>{{ prefs[f === 'font' ? 'weight' : 'monoWeight'] }}</output></label
          ><button
            :aria-label="tr('重置') + (f === 'font' ? tr('界面字体') : tr('等宽字体'))"
            @click="
              prefs[f] = '';
              prefs[f === 'font' ? 'weight' : 'monoWeight'] = 400;
            "
          >
            <RotateCcw /></button
          ><input
            v-model.number="prefs[f === 'font' ? 'weight' : 'monoWeight']"
            type="range"
            min="100"
            max="600"
            step="100"
            :aria-label="f === 'font' ? tr('界面字重') : tr('等宽字重')"
          />
        </div>
        <div v-for="f in ['size', 'width'] as const" :key="f" class="scale-setting">
          <label
            >{{ f === 'size' ? tr('聊天字体大小') : tr('聊天内容宽度')
            }}<output>{{ prefs[f] }} px</output></label
          ><button
            :aria-label="tr('重置') + (f === 'size' ? tr('聊天字体大小') : tr('聊天内容宽度'))"
            @click="prefs[f] = defaults[f]"
          >
            <RotateCcw /></button
          ><input
            v-model.number="prefs[f]"
            type="range"
            :min="f === 'size' ? 12 : 560"
            :max="f === 'size' ? 24 : 1400"
            :step="f === 'size' ? 1 : 20"
            :aria-label="f === 'size' ? tr('聊天字体大小') : tr('聊天内容宽度')"
          />
        </div>
        <label class="option-line">{{ tr('宽版对话') }}<input type="checkbox" v-model="prefs.wide" /></label>
      </section>
      <section>
        <h3>{{ tr('对话') }}</h3>
        <div class="option-line">
          {{ tr('发送按键')
          }}<span class="seg"
            ><button :aria-pressed="!prefs.modifier" @click="prefs.modifier = false">Enter</button
            ><button :aria-pressed="prefs.modifier" @click="prefs.modifier = true">
              Ctrl / ⌘ + Enter
            </button></span
          >
        </div>
        <label
          v-for="[k, n] in [
            ['stamps', tr('显示时间戳')],
            ['userMarkdown', tr('渲染用户消息 Markdown')],
            ['left', tr('用户消息靠左')],
            ['quote', tr('引用选中的文本')],
            ['minimap', tr('显示回合导航')],
          ] as const"
          :key="k"
          class="option-line"
          >{{ n }}<input type="checkbox" v-model="prefs[k]"
        /></label>
      </section>
      <section>
        <h3>{{ tr('侧边栏') }}</h3>
        <div class="option-line">
          {{ tr('文件浏览器')
          }}<span class="seg"
            ><button :aria-pressed="!prefs.filesTab" @click="prefs.filesTab = false">
              {{ tr('会话下方') }}</button
            ><button :aria-pressed="prefs.filesTab" @click="prefs.filesTab = true">
              {{ tr('单独标签页') }}
            </button></span
          >
        </div>
        <small>{{ tr('手机上始终用标签页切换。') }}</small>
      </section>
    </div>
    <div v-else class="config-page">
      <div class="config-note">
        <span>{{
          tab === 'models'
            ? tr('已认证的聊天模型。模型选择作用于工作台会话，不改 Pi 的全局配置。')
            : notes[tab]
        }}</span
        ><button :title="tr('刷新列表')" :aria-label="tr('刷新列表')" @click="rev++"><RotateCcw /></button>
      </div>
      <p v-if="error" role="alert" class="status">{{ error }}</p>
      <small v-for="w in warnings" :key="w" class="status">{{ uiMessage(w) }}</small>
      <div class="config-split">
        <aside v-if="!phone || level !== 'detail'" class="config-list">
          <label class="config-filter"
            ><Search /><input
              v-model="q"
              :aria-label="tr('筛选{0}', label)"
              :placeholder="tr('筛选{0}…', label)" /></label
          ><small v-if="loading">{{ tr('读取中…') }}</small
          ><small v-else-if="!groups.length">{{ q ? tr('无匹配项') : tr('未发现{0}', label) }}</small
          ><template v-for="[group, list] in groups" :key="group"
            ><h4>
              {{ group }} <small>{{ list.length }}</small>
            </h4>
            <button
              v-for="r in list"
              :key="r.id"
              :title="r.sub"
              :aria-current="r.id === chosen?.id ? 'page' : undefined"
              @click="pick(r.id)"
            >
              <span class="ell">{{ r.name }}</span>
            </button></template
          >
        </aside>
        <section v-if="!phone || level === 'detail'" class="config-detail">
          <template v-if="chosen"
            ><small class="scope-tag">{{ chosen.group }}</small>
            <h2>{{ chosen.name }}</h2>
            <code>{{ chosen.sub }}</code>
            <template v-if="model"
              ><dl class="kv">
                <dt>{{ tr('上下文窗口') }}</dt>
                <dd>{{ model.context.toLocaleString(locale) }} tokens</dd>
                <dt>{{ tr('最大输出') }}</dt>
                <dd>{{ model.output.toLocaleString(locale) }} tokens</dd>
                <dt>{{ tr('输入') }}</dt>
                <dd>{{ model.images ? tr('文本、图片') : tr('文本') }}</dd>
                <dt>{{ tr('推理') }}</dt>
                <dd>{{ model.reasoning ? tr('支持') : tr('不支持') }}</dd>
                <dt>{{ tr('Pi 默认模型') }}</dt>
                <dd>{{ model.key === defaultKey ? tr('是') : tr('否') }}</dd>
              </dl>
              <button class="accent" :disabled="busy || readOnly" @click="useModel(model.key)">
                {{ model.key === props.model ? tr('重新选择此模型') : tr('在会话中使用') }}
              </button>
              <p v-if="readOnly || busy" class="muted">
                {{ tr('只读记录或正在运行的会话不能切换模型。') }}
              </p></template
            >
            <template v-else-if="resource"
              ><p>{{ description }}</p>
              <template v-if="resource.readable"
                ><h3>{{ tr('指令') }}</h3>
                <small v-if="docState">{{ docState }}</small
                ><MarkdownBody v-else :text="doc || tr('无正文。')" /><button
                  v-if="doc && !readOnly"
                  class="accent"
                  @click="useExcerpt(`[${label}：${resource.name}]\n${doc.slice(0, 6000)}\n`)"
                >
                  {{ tr('将摘录插入草稿') }}
                </button></template
              ></template
            ></template
          >
          <p v-else class="muted">{{ loading ? tr('读取中…') : tr('从列表选择一项查看详情。') }}</p>
        </section>
      </div>
    </div>
  </dialog>
</template>
