<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  BookOpen,
  FolderOpen,
  Plus,
  Settings,
  Ellipsis,
  History,
  Pencil,
  FileText,
  Wrench,
  Info as InfoIcon,
  Folder,
  ChevronDown,
  Copy,
  ExternalLink,
  Download,
  GitFork,
  X,
  ArrowDown,
  Check,
} from '@lucide/vue';
import ProjectIndex from './ProjectIndex.vue';
import NotebookPage from './NotebookPage.vue';
import Composer from './Composer.vue';
import Sheet from './Sheet.vue';
import MarkdownBody from './MarkdownBody.vue';
import FilePane from './FilePane.vue';
import { api, openTab } from './api';
import { useDesk, describe } from './useDesk';
import type { Controls, Info, NativeView, Project } from '../src/protocol';
const {
  catalog,
  library,
  project,
  currentProject,
  rows,
  id,
  session,
  native,
  title,
  notice,
  connection,
  clipped,
  creating,
  sending,
  draft,
  draftKey,
  select,
  create,
  send,
  stop,
  rename,
  switchProject,
  refreshLibrary,
} = useDesk();
const rootName = computed(() => catalog.value?.workspace.split(/[\\/]/).filter(Boolean).at(-1) || '当前项目');
const compactLayout = matchMedia('(max-width: 860px)');
type IndexPage = 'sessions' | 'files';
const indexPage = ref<IndexPage>('sessions');
const inspector = ref<'index' | 'preview' | null>(null);
const projectIndex = ref<InstanceType<typeof ProjectIndex>>();
const sessionsButton = ref<HTMLButtonElement>(),
  filesButton = ref<HTMLButtonElement>();
function openIndex(page: IndexPage, toggle = false) {
  const close = toggle && inspector.value === 'index' && indexPage.value === page;
  indexPage.value = page;
  inspector.value = close ? null : 'index';
}
function dismissInspector() {
  const target = inspector.value === 'preview' || indexPage.value === 'files' ? filesButton : sessionsButton;
  inspector.value = null;
  nextTick(() => target.value?.focus());
}
function homePage() {
  select('');
  inspector.value = null;
}
const fileWide = ref(false),
  filePath = ref(''),
  tabs = ref<string[]>([]);
const showFile = (p: string) => {
  if (!tabs.value.includes(p)) tabs.value.push(p);
  filePath.value = p;
  inspector.value = 'preview';
};
function closeFile(p: string) {
  tabs.value = tabs.value.filter((s) => s !== p);
  if (filePath.value === p) filePath.value = tabs.value.at(-1) || '';
  if (!filePath.value) openIndex('files');
}
function fileMention(p: string) {
  if (native.value) {
    notice.value = '请先在 Desk 副本中继续。';
    return;
  }
  draft.value += (draft.value ? ' ' : '') + '@' + p + ' ';
  if (compactLayout.matches) inspector.value = null;
}
function choose(s: string) {
  select(s);
  if (compactLayout.matches) inspector.value = null;
}
async function newSession() {
  if (await create()) inspector.value = null;
}
watch(project, () => {
  indexPage.value = 'sessions';
  tabs.value = [];
  filePath.value = '';
  inspector.value = null;
});
const panel = ref(''),
  loading = ref(false),
  panelError = ref(''),
  query = ref(''),
  name = ref('');
const controls = ref<Controls | null>(null),
  info = ref<Info | null>(null),
  system = ref(''),
  skills = ref<{ name: string; description: string }[]>([]);
const panelNames: Record<string, string> = {
  changes: 'Git 变更',
  projects: '打开项目',
  models: '模型',
  thinking: '推理级别',
  tools: '工具定义与预设',
  system: '系统提示词',
  info: '会话信息',
  skills: '技能',
  settings: '设置',
  history: '完整历史',
  rename: '重命名会话',
  compact: '压缩上下文',
  actions: '会话操作',
};
const gitRows = ref<{ path: string; status: string }[]>([]),
  patch = ref('');
async function readDiff(path: string) {
  const n = ++serial;
  loading.value = true;
  panelError.value = '';
  try {
    const v = await api<{ text: string; truncated: boolean }>('git/diff?path=' + encodeURIComponent(path));
    if (n === serial) patch.value = v.text + (v.truncated ? '\n…（截断）' : '') || '没有文本差异';
  } catch (e) {
    if (n === serial) panelError.value = describe(e);
  } finally {
    if (n === serial) loading.value = false;
  }
}
let serial = 0;
function closePanel() {
  serial++;
  panel.value = '';
  loading.value = false;
  panelError.value = '';
}
watch([project, id], () => {
  closePanel();
  controls.value = null;
});
async function show(which: string) {
  if (['models', 'thinking', 'tools', 'system', 'info', 'compact'].includes(which)) {
    if (native.value) {
      notice.value = '这是 Pi 的只读记录。请先点击「在 Desk 副本中继续」。';
      return;
    }
    if (!id.value && !(await create())) return;
  }
  const n = ++serial;
  panel.value = which;
  query.value = '';
  name.value = title.value;
  panelError.value = '';
  loading.value = true;
  try {
    const path = `sessions/${id.value}/`;
    if (['models', 'thinking', 'tools'].includes(which)) {
      const v = await api<Controls>(path + 'controls');
      if (n === serial) controls.value = v;
    } else if (which === 'system') {
      const v = await api<{ text: string }>(path + 'system');
      if (n === serial) system.value = v.text;
    } else if (which === 'info') {
      const v = await api<Info>(path + 'info');
      if (n === serial) info.value = v;
    } else if (which === 'skills') {
      const v = await api<{ name: string; description: string }[]>('skills');
      if (n === serial) skills.value = v;
    } else if (which === 'changes') {
      patch.value = '';
      const v = await api<{ path: string; status: string }[]>('git/changes');
      if (n === serial) gitRows.value = v;
    } else if (which === 'projects') await refreshLibrary();
  } catch (e) {
    if (n === serial) panelError.value = describe(e);
  } finally {
    if (n === serial) loading.value = false;
  }
}
const folderPath = ref('');
async function addFolder() {
  try {
    const p = await api<Project>('projects', 'POST', { folder: folderPath.value.trim() });
    folderPath.value = '';
    await refreshLibrary();
    closePanel();
    await switchProject(p.id);
  } catch (e) {
    notice.value = describe(e);
    closePanel();
  }
}
async function configure(kind: string, value: string) {
  const scope = id.value;
  loading.value = true;
  try {
    await api(`sessions/${scope}/controls`, 'PATCH', { kind, value });
    if (id.value === scope) {
      controls.value = await api<Controls>(`sessions/${scope}/controls`);
      closePanel();
    }
  } catch (e) {
    panelError.value = describe(e);
  } finally {
    loading.value = false;
  }
}
const preset = computed(() => session.value?.preset || 'configured');
async function compact() {
  if (!id.value) return;
  closePanel();
  try {
    await api(`sessions/${id.value}/compact`, 'POST', {});
    notice.value = '上下文已压缩。';
  } catch (e) {
    notice.value = describe(e);
  }
}
async function fork() {
  if (!id.value) return;
  const from = id.value;
  closePanel();
  await create(from);
}
async function reference(key: string) {
  const scope = draftKey.value;
  try {
    const v = await api<NativeView>((key.startsWith('pi-') ? 'native/' : 'sessions/') + key);
    if (scope !== draftKey.value) return;
    const row = rows.value.find((r) => r.id === key);
    const excerpt = v.messages
      .slice(-8)
      .map((m) => `${m.role}: ${m.text.slice(0, 1800)}`)
      .join('\n')
      .slice(-6000);
    draft.value =
      draft.value.replace(/#[^\s#]*$/, '') + `\n[引用历史：${row?.title || key}]\n${excerpt}\n[/引用历史]\n`;
  } catch (e) {
    notice.value = describe(e);
  }
}
async function saveName() {
  if (await rename(name.value.trim())) closePanel();
}
function exportChat() {
  const s = session.value;
  if (!s) return;
  const body =
    `# ${s.title}\n\n` +
    s.messages
      .map((m) => `## ${{ assistant: 'Pi', user: '你', tool: '工具' }[m.role]}\n\n${m.text}`)
      .join('\n\n');
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = (s.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 72) || 'session') + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notice.value = '已复制。';
  } catch {
    notice.value = '浏览器未允许访问剪贴板。';
  }
}
function command(c: string) {
  if (c === 'new') void newSession();
  else if (c === 'export') exportChat();
  else void show(c === 'model' ? 'models' : c);
}
function pref(key: string, fallback: string) {
  try {
    return localStorage.getItem('desk.ui.' + key) ?? fallback;
  } catch {
    return fallback;
  }
}
const theme = ref(pref('theme', 'system')),
  wide = ref(pref('width', 'normal') === 'wide'),
  modifier = ref(pref('enter', 'enter') === 'modifier');
watch(
  [theme, wide, modifier],
  () => {
    document.documentElement.dataset.theme = theme.value;
    try {
      for (const [k, v] of Object.entries({
        theme: theme.value,
        width: wide.value ? 'wide' : 'normal',
        enter: modifier.value ? 'modifier' : 'enter',
      }))
        localStorage.setItem('desk.ui.' + k, v);
    } catch {}
  },
  { immediate: true },
);
const messages = computed(() => session.value?.messages ?? []),
  welcome = computed(
    () => !id.value || (!!session.value && !native.value && !messages.value.length && !session.value.busy),
  );
const stream = ref<HTMLElement>(),
  follow = ref(true);
function bottom() {
  if (stream.value) stream.value.scrollTop = stream.value.scrollHeight;
}
watch(id, () => {
  follow.value = true;
});
watch(inspector, async (next) => {
  if (!next && compactLayout.matches && follow.value) {
    await nextTick();
    bottom();
  }
});
watch(
  () => [messages.value.length, session.value?.partial],
  async () => {
    if (follow.value) {
      await nextTick();
      bottom();
    }
  },
);
function track() {
  const e = stream.value;
  if (e) follow.value = e.scrollHeight - e.scrollTop - e.clientHeight < 72;
}
function jump(i: number) {
  closePanel();
  nextTick(() => document.getElementById('msg-' + i)?.scrollIntoView({ block: 'center' }));
}
const stamp = (n?: number) =>
  n ? new Date(n).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
function key(e: KeyboardEvent) {
  if (panel.value) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openIndex('sessions');
    nextTick(() => projectIndex.value?.startSearch());
  } else if (e.key === 'Escape' && inspector.value) dismissInspector();
}
onMounted(() => {
  window.addEventListener('keydown', key);
});
onUnmounted(() => {
  window.removeEventListener('keydown', key);
});
</script>
<template>
  <div
    class="desk"
    :class="{
      'with-inspector': inspector,
      'wide-chat': wide,
      'wide-file': fileWide && inspector === 'preview',
    }"
  >
    <header class="masthead">
      <button class="brand" aria-label="返回手记首页" title="返回手记首页" @click="homePage">
        <img src="/favicon.svg" alt="" /><b>Pi Vue Desk</b>
      </button>
      <nav class="desk-nav" aria-label="工作区导航">
        <button
          ref="sessionsButton"
          aria-controls="project-index"
          :aria-expanded="inspector === 'index' && indexPage === 'sessions'"
          @click="openIndex('sessions', true)"
        >
          <BookOpen />会话索引
        </button>
        <button
          ref="filesButton"
          aria-controls="project-index"
          :aria-expanded="inspector === 'index' && indexPage === 'files'"
          @click="openIndex('files', true)"
        >
          <FolderOpen />项目文件
        </button>
        <button
          v-if="tabs.length"
          :aria-expanded="inspector === 'preview'"
          @click="inspector = inspector === 'preview' ? null : 'preview'"
        >
          <FileText />文件预览
        </button>
      </nav>
      <div class="mast-actions">
        <button
          class="project-switch"
          aria-label="切换项目"
          :title="catalog?.workspace"
          @click="show('projects')"
        >
          <Folder /><span class="ell">{{ rootName }}</span
          ><ChevronDown />
        </button>
        <button class="icon settings" aria-label="设置" title="设置" @click="show('settings')">
          <Settings />
        </button>
        <button class="new-page" aria-label="新建会话" :disabled="!catalog || creating" @click="newSession">
          <Plus />新建
        </button>
      </div>
    </header>
    <div v-if="notice" class="notice" role="status">
      {{ notice }}<button aria-label="关闭提示" @click="notice = ''"><X /></button>
    </div>
    <div class="desk-body">
      <main class="desk-main">
        <small v-if="connection" class="status">{{ connection }}</small>
        <header v-if="!welcome" class="reading-head">
          <div class="reading-title">
            <p class="kicker">FIELD LOG <span>/</span> {{ native ? 'PI 历史' : '对话手记' }}</p>
            <h1 class="ell" :title="title">{{ title }}</h1>
          </div>
          <div class="reading-actions">
            <button
              aria-label="完整历史"
              title="完整历史"
              :disabled="!messages.length"
              @click="show('history')"
            >
              <History /><span>完整历史</span></button
            ><button aria-label="会话操作" title="会话操作" @click="show('actions')">
              <Ellipsis /><span>会话操作</span>
            </button>
          </div>
        </header>
        <section v-if="!welcome" ref="stream" class="transcript" aria-label="聊天记录" @scroll="track">
          <div class="chat-column">
            <p v-if="clipped" class="status">大记录：以下仅是最近片段，不代表完整活动分支。</p>
            <article v-for="(m, i) in messages" :id="'msg-' + i" :key="i" :class="['message', m.role]">
              <span class="entry-no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
              <div class="entry-body">
                <div class="byline">
                  <strong>{{ { user: '你', assistant: 'Pi', tool: '工具' }[m.role] }}</strong
                  ><time>{{ stamp(m.at) }}</time>
                </div>
                <details v-if="m.role === 'tool'">
                  <summary><Wrench />{{ m.text.split('\n', 1)[0] }}</summary>
                  <pre>{{ m.text }}</pre>
                </details>
                <div v-else-if="m.role === 'user'" class="user-text">{{ m.text }}</div>
                <MarkdownBody v-else :text="m.text" />
                <div class="msg-foot">
                  <button title="复制消息" aria-label="复制消息" @click="copy(m.text)"><Copy />复制</button
                  ><button
                    v-if="!native"
                    title="从此条创建独立副本"
                    :disabled="!!session?.busy || creating"
                    @click="create(id, i)"
                  >
                    <GitFork />从此分叉
                  </button>
                </div>
              </div>
            </article>
            <article v-if="session?.busy" class="message assistant live">
              <span class="entry-no" aria-hidden="true">{{
                String(messages.length + 1).padStart(2, '0')
              }}</span>
              <div class="entry-body">
                <div class="byline"><strong>Pi</strong><small>生成中…</small></div>
                <MarkdownBody :text="session.partial || '…'" />
              </div>
            </article>
          </div>
        </section>
        <div v-if="!follow && !welcome" class="to-bottom">
          <button @click="bottom"><ArrowDown /> 回到最新</button>
        </div>
        <NotebookPage
          :welcome="welcome"
          :title="title"
          :id="id"
          :mode="catalog?.mode"
          :rows="rows"
          @select="choose"
          @index="openIndex('sessions')"
          @files="openIndex('files')"
          @changes="show('changes')"
          @actions="show('actions')"
        >
          <p v-if="session?.error" class="status" role="alert">{{ session.error }}</p>
          <template v-if="native"
            ><div class="native-bar">
              <span>Pi 历史 · 原记录只读</span
              ><button :disabled="creating || !session" @click="fork"><GitFork />在 Desk 副本中继续</button>
            </div></template
          >
          <Composer
            v-else
            v-model="draft"
            :scope="draftKey"
            :rows="rows"
            :model="session?.model ?? null"
            :thinking="session?.thinking ?? ''"
            :preset="preset"
            :busy="!!session?.busy"
            :waiting="!catalog || !!connection || sending || creating"
            :scope-pending="creating"
            :modifier="modifier"
            :submit="send"
            @panel="show"
            @command="command"
            @reference="reference"
            @stop="stop"
            @error="notice = $event"
          />
        </NotebookPage>
      </main>
      <ProjectIndex
        v-show="inspector === 'index'"
        :key="project"
        ref="projectIndex"
        :page="indexPage"
        :root="catalog?.workspace || ''"
        :rows="rows"
        :id="id"
        :file="filePath"
        @panel="show"
        @file="showFile"
        @select="choose"
        @close="dismissInspector"
      />
      <FilePane
        v-if="inspector === 'preview'"
        :path="filePath"
        :tabs="tabs"
        :root="catalog?.workspace || ''"
        :wide="fileWide"
        @select="showFile"
        @remove="closeFile"
        @wide="fileWide = !fileWide"
        @close="dismissInspector"
        @browse="openIndex('files')"
        @mention="fileMention"
      />
    </div>
    <Sheet v-if="panel" :key="panel" :title="panelNames[panel] || panel" @close="closePanel"
      ><p v-if="loading">读取中…</p>
      <p v-else-if="panelError" class="status" role="alert">{{ panelError }}</p>
      <template v-else-if="panel === 'projects'"
        ><input v-model="query" class="filter" placeholder="查找项目…" aria-label="筛选项目" /><button
          v-for="p in library?.projects.filter((p) => p.path.toLowerCase().includes(query.toLowerCase()))"
          :key="p.id"
          class="choice"
          @click="
            closePanel();
            switchProject(p.id);
          "
        >
          <Folder /><span
            ><b>{{ p.name }}</b
            ><small>{{ p.path }}</small></span
          ><Check v-if="p.id === currentProject" />
        </button>
        <form class="dialog-form" @submit.prevent="addFolder">
          <label
            >打开启动目录内的子项目<input
              v-model="folderPath"
              class="filter"
              aria-label="子项目相对路径"
              placeholder="相对路径，例如 web" /></label
          ><button :disabled="!folderPath.trim()">打开子项目</button>
        </form>
        <p v-if="!library?.wide" class="muted">
          未授权访问其他目录。启动时加 --pi-projects 可选择其他 Pi 历史项目。
        </p></template
      >
      <template v-else-if="panel === 'changes'"
        ><template v-if="patch"
          ><button class="accent" @click="patch = ''">返回变更列表</button>
          <pre class="system">{{ patch }}</pre></template
        ><template v-else
          ><p v-if="!gitRows.length">工作区没有可显示的变更。</p>
          <button v-for="f in gitRows" :key="f.path" class="choice" @click="readDiff(f.path)">
            <code>{{ f.status }}</code
            >{{ f.path }}
          </button></template
        ></template
      >
      <template v-else-if="panel === 'models' && controls"
        ><input v-model="query" class="filter" aria-label="查找模型" placeholder="按模型或提供方搜索…" />
        <p v-if="!controls.models.length">Pi 没有已认证的模型。请在终端使用 /login 或配置 models.json。</p>
        <button
          v-for="m in controls.models.filter((m) =>
            (m.key + ' ' + m.label).toLowerCase().includes(query.toLowerCase()),
          )"
          :key="m.key"
          class="choice"
          @click="configure('model', m.key)"
        >
          <span
            ><b>{{ m.label || m.key }}</b
            ><small>{{ m.key }}</small></span
          ><Check v-if="m.key === controls.model" /></button
      ></template>
      <template v-else-if="panel === 'thinking' && controls"
        ><button v-for="l in controls.levels" :key="l" class="choice" @click="configure('thinking', l)">
          {{ l }}<Check v-if="l === controls.thinking" /></button
      ></template>
      <template v-else-if="panel === 'tools' && controls"
        ><div class="button-row">
          <button v-for="p in ['configured', 'read-only', 'none']" :key="p" @click="configure('tools', p)">
            {{ p }}
          </button>
        </div>
        <p class="muted">工具受服务启动权限限制。当前启用：{{ controls.activeTools.join(', ') || '无' }}</p>
        <details v-for="t in controls.tools" :key="t.name">
          <summary>{{ t.name }}</summary>
          <p>{{ t.description }}</p>
        </details></template
      >
      <pre v-else-if="panel === 'system'" class="system">{{ system }}</pre>
      <dl v-else-if="panel === 'info' && info">
        <dt>模型</dt>
        <dd>{{ session?.model || '未配置' }}</dd>
        <dt>消息 / 工具调用</dt>
        <dd>{{ info.messages }} / {{ info.toolCalls }}</dd>
        <dt>输入 / 输出 tokens</dt>
        <dd>{{ info.input }} / {{ info.output }}</dd>
        <dt>上下文</dt>
        <dd>{{ info.context ?? '—' }} / {{ info.window ?? '—' }}</dd>
        <dt>预估费用</dt>
        <dd>${{ info.cost.toFixed(4) }}</dd>
      </dl>
      <template v-else-if="panel === 'skills'"
        ><p class="muted">Pi 在磁盘上发现的技能。仅作索引，此客户端不会自动执行技能或扩展。</p>
        <p v-if="!skills.length">未发现技能。</p>
        <details v-for="s in skills" :key="s.name">
          <summary>{{ s.name }}</summary>
          <p>{{ s.description }}</p>
        </details></template
      >
      <template v-else-if="panel === 'settings'"
        ><label class="setting"
          >外观<select v-model="theme">
            <option value="system">跟随系统</option>
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select></label
        ><label class="setting">宽版对话<input v-model="wide" type="checkbox" /></label
        ><label class="setting">使用 Ctrl / ⌘ + Enter 发送<input v-model="modifier" type="checkbox" /></label>
        <p class="muted">仅保存到当前浏览器。当前实例：{{ catalog?.mode }} · 仅本机。</p></template
      >
      <template v-else-if="panel === 'history'"
        ><input v-model="query" class="filter" placeholder="查找消息内容…" aria-label="查找消息" /><template
          v-for="(m, i) in messages"
          :key="i"
          ><button v-if="m.text.toLowerCase().includes(query.toLowerCase())" class="choice" @click="jump(i)">
            <small>{{ i + 1 }} · {{ m.role }}</small
            ><span class="ell">{{ m.text.slice(0, 140) }}</span>
          </button></template
        ></template
      >
      <form v-else-if="panel === 'rename'" class="dialog-form" @submit.prevent="saveName">
        <input v-model="name" autofocus aria-label="会话名称" class="filter" maxlength="160" /><button
          class="accent"
          :disabled="!name.trim()"
        >
          保存
        </button>
      </form>
      <template v-else-if="panel === 'compact'"
        ><p>用当前模型压缩对话上下文。此操作会发起模型请求，可能产生费用；不会删除聊天记录。</p>
        <button class="accent" :disabled="!messages.length || session?.busy" @click="compact">
          确认压缩
        </button></template
      >
      <template v-else-if="panel === 'actions'">
        <button class="choice" :disabled="!id || native" @click="show('rename')"><Pencil />重命名</button>
        <button class="choice" :disabled="!id || native" @click="show('info')"><InfoIcon />会话信息</button>
        <button class="choice" :disabled="native" @click="show('system')"><FileText />系统提示词</button>
        <button class="choice" :disabled="native" @click="show('tools')"><Wrench />工具定义</button>
        <button
          class="choice"
          @click="
            openTab();
            closePanel();
          "
        >
          <ExternalLink />新标签打开</button
        ><button class="choice" @click="fork"><GitFork />创建独立副本</button
        ><button
          class="choice"
          @click="
            exportChat();
            closePanel();
          "
        >
          <Download />导出 Markdown
        </button></template
      >
    </Sheet>
  </div>
</template>
