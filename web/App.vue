<script setup lang="ts">
import { tr, uiMessage } from './i18n';
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  PanelLeft,
  PanelRight,
  History,
  GitBranch,
  WandSparkles,
  FileText,
  Wrench,
  Bug,
  Folder,
  ChevronDown,
  Copy,
  ExternalLink,
  Download,
  GitFork,
  X,
  ArrowDown,
  Bot,
  Pencil,
  Info,
  ListTree,
  RefreshCw,
  Quote,
} from '@lucide/vue';
import { version as deskVersion } from '../package.json';
import Sidebar from './Sidebar.vue';
import Composer from './Composer.vue';
import Sheet from './Sheet.vue';
import MarkdownBody from './MarkdownBody.vue';
import ChatTimeline from './ChatTimeline.vue';
import UsageStrip from './UsageStrip.vue';
import { short, revealMessage } from './timeline';
import { useReadout } from './useReadout';
import FilePane from './FilePane.vue';
import SettingsWindow from './SettingsWindow.vue';
import ControlPicker from './ControlPicker.vue';
import InspectorPanel from './InspectorPanel.vue';
import ProjectBrowser from './ProjectBrowser.vue';
import ProjectPicker from './ProjectPicker.vue';
import { projectGroups } from './project-model';
import { usePreferences } from './preferences';
import { downloadBlob } from './file-format';
import { api, openTab } from './api';
import { useDesk, describe } from './useDesk';
import type { HistoryItem, HistoryTree, NativeView } from '../src/protocol';
const {
  catalog,
  library,
  project,
  currentProject,
  allRows,
  arrange,
  moving,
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
const prefs = usePreferences();
const {
  model: displayModel,
  modelLabel,
  modelNames,
  thinking: displayThinking,
  usage,
  partial: partialMeter,
  lastContext,
  contextLimit,
  updateCatalog,
} = useReadout(session, project);
const groups = computed(() => projectGroups(library.value, allRows.value));
const activeGroup = computed(() =>
  groups.value.find((g) => g.members.some((p) => p.id === currentProject.value)),
);
const checkout = computed(
  () => activeGroup.value?.members.find((p) => p.id === currentProject.value)?.checkout,
);
const root = computed(() => catalog.value?.workspace ?? ''),
  rootName = computed(
    () => activeGroup.value?.label || root.value.split(/[\\/]/).filter(Boolean).at(-1) || tr('当前项目'),
  );
const compactLayout = matchMedia('(max-width: 860px)'),
  side = ref(!compactLayout.matches),
  sidebar = ref<InstanceType<typeof Sidebar>>(),
  composer = ref<InstanceType<typeof Composer>>();
const fileOpen = ref(false),
  fileWide = ref(false),
  filePath = ref(''),
  tabs = ref<string[]>([]),
  diffReq = ref<{ path: string; seq: number } | null>(null);
let seq = 0;
function showFile(p: string) {
  if (!tabs.value.includes(p)) tabs.value.push(p);
  filePath.value = p;
  fileOpen.value = true;
  if (compactLayout.matches) side.value = false;
}
function closeFile(p: string) {
  tabs.value = tabs.value.filter((s) => s !== p);
  if (filePath.value === p) filePath.value = tabs.value.at(-1) || '';
  if (!filePath.value) fileOpen.value = false;
}
function reorder(from: string, to: string) {
  const list = tabs.value.slice(),
    i = list.indexOf(from),
    j = list.indexOf(to);
  if (i === j || i < 0 || j < 0) return;
  list.splice(i, 1);
  list.splice(j, 0, from);
  tabs.value = list;
}
function insert(value: string) {
  if (session.value?.readOnlyReason) {
    notice.value = uiMessage(session.value.readOnlyReason);
    return;
  }
  if (draft.value.length + value.length + 1 > 32000) {
    notice.value = tr('插入后将超过草稿的 32000 字上限。');
    return;
  }
  draft.value += (draft.value ? ' ' : '') + value;
  if (compactLayout.matches) {
    fileOpen.value = false;
    side.value = false;
  }
  closePanel();
  nextTick(() => composer.value?.focus());
}
function choose(s: string) {
  closePanel();
  select(s);
  if (compactLayout.matches) side.value = false;
}
async function newSession() {
  if (await create()) {
    if (compactLayout.matches) side.value = false;
  }
}
// Remember only tab names/selection for this page, never file contents across workspaces.
const fileMemory = new Map<string, { tabs: string[]; file: string; open: boolean }>();
watch(
  project,
  (p, prev) => {
    fileMemory.set(prev, { tabs: tabs.value.slice(), file: filePath.value, open: fileOpen.value });
    const v = fileMemory.get(p);
    tabs.value = v?.tabs.slice() ?? [];
    filePath.value = v?.file ?? '';
    fileOpen.value = v?.open ?? false;
    diffReq.value = null;
  },
  { flush: 'sync' },
);
// One discriminant for all open surfaces: header drawers, anchored pickers, settings and sheets never stack.
const panel = ref(''),
  anchor = shallowRef<HTMLElement | null>(null),
  loading = ref(false),
  panelError = ref(''),
  name = ref(''),
  gitRows = ref<{ path: string; status: string }[]>([]),
  target = ref<{ item: HistoryItem; leaf: string | null } | null>(null);
let serial = 0;
let composerPicker = false;
const inspectors = ['history', 'branches', 'system', 'tools', 'agents', 'debug', 'info'];
const titles: Record<string, string> = {
  get changes() {
    return tr('Git 变更');
  },
  get folders() {
    return tr('打开项目');
  },
  get rename() {
    return tr('会话标题');
  },
  get compact() {
    return tr('压缩上下文');
  },
  get actions() {
    return tr('会话操作');
  },
  get navigate() {
    return tr('切换历史分支');
  },
};
const preset = computed(() => session.value?.preset ?? 'configured');
function closePanel() {
  serial++;
  panel.value = '';
  anchor.value = null;
  panelError.value = '';
  loading.value = false;
}
watch([project, id], closePanel, { flush: 'sync' });
// Selecting controls on the welcome screen can create a real SDK session. Move its unsent
// draft/attachments too; explicitly clicking 新建 instead still starts with a clean draft.
async function ensureSession() {
  if (id.value) return id.value;
  const old = draftKey.value,
    prev = draft.value,
    key = await create();
  if (!key || id.value !== key) return '';
  if (prev) {
    draft.value = prev;
    try {
      sessionStorage.removeItem(old);
    } catch {}
  }
  composer.value?.moveAttachments(old, draftKey.value);
  return key;
}
async function show(which: string, el?: HTMLElement) {
  if (which === 'projects' || which === 'checkouts')
    composerPicker = !id.value && !!el?.closest('.project-context');
  if (['models', 'thinking', 'preset'].includes(which)) which = 'pick:' + which;
  if (which === panel.value && (inspectors.includes(which) || which.startsWith('pick:'))) {
    closePanel();
    return;
  }
  if (
    (which.startsWith('pick:') ||
      ['tools', 'system', 'info', 'compact', 'rename', 'navigate'].includes(which)) &&
    session.value?.readOnlyReason
  ) {
    notice.value = uiMessage(session.value.readOnlyReason);
    return;
  }
  if (which.startsWith('pick:') && session.value?.busy) {
    notice.value = tr('请等待当前会话操作结束后再更改设置。');
    return;
  }
  if (['system', 'tools', 'pick:thinking'].includes(which) && !id.value && !(await ensureSession())) return;
  if (['agents', 'info', 'history', 'rename', 'actions', 'compact'].includes(which) && !id.value) {
    notice.value = tr('请先打开一个会话。');
    return;
  }
  closePanel();
  const n = serial;
  anchor.value = el ?? null;
  panel.value = which;
  name.value = title.value;
  if (which === 'changes') {
    gitRows.value = [];
    loading.value = true;
    try {
      const v = await api<typeof gitRows.value>('git/changes');
      if (n === serial) gitRows.value = v;
    } catch (e) {
      if (n === serial) panelError.value = describe(e);
    } finally {
      if (n === serial) loading.value = false;
    }
  } else if (which === 'projects') void refreshLibrary();
}
async function chooseRow(p: string, key: string, actions = false) {
  closePanel();
  // Opening the selected row's menu must not reconnect its stream or accept a newer revision.
  const currentMenu = actions && !moving.value && p === currentProject.value && key === id.value;
  if (!currentMenu && !(await switchProject(p, key))) return;
  if (compactLayout.matches) side.value = false;
  if (actions) await show('actions');
}
async function projectStart(p: string) {
  await chooseRow(p, '');
  if (currentProject.value === p && !id.value && !compactLayout.matches)
    nextTick(() => composer.value?.focus());
}
async function projectFiles(p: string) {
  closePanel();
  if (await switchProject(p)) {
    side.value = true;
    nextTick(() => sidebar.value?.revealFiles());
  }
}
async function projectSelected(key: string, added = false) {
  const carry = composerPicker && !id.value,
    old = draftKey.value;
  closePanel();
  const n = serial;
  if (added) {
    await refreshLibrary();
    if (n !== serial || draftKey.value !== old) return;
  }
  const prev = draft.value;
  if (!(await switchProject(key, carry ? '' : undefined))) return;
  if (carry && old !== draftKey.value && (prev || composer.value?.hasAttachments(old))) {
    if (!draft.value && !composer.value?.hasAttachments(draftKey.value)) {
      draft.value = prev;
      composer.value?.moveAttachments(old, draftKey.value);
      try {
        if (sessionStorage.getItem(old) === prev) sessionStorage.removeItem(old);
      } catch {}
    } else notice.value = tr('目标项目已有草稿，两个项目的草稿都已保留。');
  }
  if (compactLayout.matches) side.value = false;
}
const changing = ref(false);
async function configure(kind: string, value: string) {
  if (changing.value || session.value?.readOnlyReason || session.value?.busy) return;
  changing.value = true;
  try {
    const scope = await ensureSession();
    if (!scope || id.value !== scope) return;
    const n = serial;
    await api(`sessions/${scope}/controls`, 'PATCH', { kind, value, revision: session.value?.revision });
    if (n === serial) closePanel();
  } catch (e) {
    notice.value = describe(e);
    closePanel();
  } finally {
    changing.value = false;
  }
}
async function compact() {
  if (!id.value) return;
  const key = id.value;
  closePanel();
  try {
    await api(`sessions/${key}/compact`, 'POST', { revision: session.value?.revision });
    if (key === id.value) notice.value = tr('上下文已压缩。');
  } catch (e) {
    if (key === id.value) notice.value = describe(e);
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
    const row = rows.value.find((r) => r.id === key),
      excerpt = v.messages
        .slice(-8)
        .map((m) => `${m.role}: ${m.text.slice(0, 1800)}`)
        .join('\n')
        .slice(-6000);
    const text =
      draft.value.replace(/#[^\s#]*$/, '') +
      tr('\n[引用历史：{0}]\n{1}\n[/引用历史]\n', row?.title || key, excerpt);
    if (text.length <= 32000) draft.value = text;
    else notice.value = tr('引用后草稿过长。');
  } catch (e) {
    notice.value = describe(e);
  }
}
async function saveName() {
  if (!name.value.trim() || loading.value) return;
  const n = serial;
  if ((await rename(name.value.trim())) && n === serial) closePanel();
}
async function suggestName() {
  const n = serial,
    initial = name.value;
  loading.value = true;
  panelError.value = '';
  try {
    const v = await api<{ title: string }>(`sessions/${id.value}/suggest-title`, 'POST', {
      revision: session.value?.revision,
    });
    if (n === serial && initial === name.value) name.value = v.title;
  } catch (e) {
    if (n === serial) panelError.value = describe(e);
  } finally {
    if (n === serial) loading.value = false;
  }
}
function exportChat() {
  const s = session.value;
  if (!s) return;
  downloadBlob(
    new Blob(
      [
        `# ${s.title}\n\n` +
          s.messages
            .map(
              (m) =>
                `## ${
                  {
                    assistant: 'Pi',
                    get user() {
                      return tr('你');
                    },
                    get tool() {
                      return tr('工具');
                    },
                  }[m.role]
                }\n\n${m.text}`,
            )
            .join('\n\n'),
      ],
      { type: 'text/markdown;charset=utf-8' },
    ),
    (s.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 72) || 'session') + '.md',
  );
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notice.value = tr('已复制。');
  } catch {
    notice.value = tr('浏览器未允许访问剪贴板。');
  }
}
function setTarget(item: HistoryItem, leaf: string | null) {
  target.value = { item, leaf };
  void show('navigate');
}
async function editAt(i: number) {
  const key = id.value;
  try {
    const t = await api<HistoryTree>(`sessions/${key}/history`);
    if (id.value !== key) return;
    const item = t.items.find((x) => x.index === i);
    if (!item) {
      notice.value = tr('消息已不在可编辑的历史范围。');
      return;
    }
    setTarget(item, t.leaf);
  } catch (e) {
    notice.value = describe(e);
  }
}
async function navigate() {
  if (!target.value || loading.value) return;
  const n = serial;
  loading.value = true;
  try {
    const v = await api<{ draft: string | null }>(`sessions/${id.value}/navigate`, 'POST', {
      entry: target.value.item.entry,
      leaf: target.value.leaf,
    });
    if (n !== serial) return;
    if (v.draft !== null) draft.value = v.draft;
    closePanel();
    nextTick(() => composer.value?.focus());
  } catch (e) {
    if (n === serial) panelError.value = describe(e);
  } finally {
    if (n === serial) loading.value = false;
  }
}
function command(c: string) {
  if (c === 'new') void newSession();
  else if (c === 'export') exportChat();
  else if (c === 'clone') void fork();
  else
    void show(
      (
        {
          model: 'models',
          tools: 'preset',
          settings: 'settings:general',
          skills: 'settings:skills',
          mcp: 'settings:mcp',
          plugins: 'settings:plugins',
          session: 'info',
          name: 'rename',
        } as Record<string, string>
      )[c] ?? c,
    );
}
const messages = computed(() => session.value?.messages ?? []),
  welcome = computed(
    () => !id.value || (!!session.value && !native.value && !messages.value.length && !session.value.busy),
  );
const stream = ref<HTMLElement>(),
  follow = ref(true),
  selection = ref('');
function bottom() {
  if (stream.value) stream.value.scrollTop = stream.value.scrollHeight;
}
watch(id, () => {
  follow.value = true;
  selection.value = '';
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
  nextTick(() => revealMessage(i));
}
function selected() {
  const s = getSelection();
  selection.value =
    prefs.quote &&
    !session.value?.readOnlyReason &&
    s?.anchorNode &&
    stream.value?.contains(s.anchorNode) &&
    s.focusNode &&
    stream.value.contains(s.focusNode)
      ? s.toString().trim().slice(0, 4000)
      : '';
}
const turns = computed(() =>
  messages.value
    .map((m, i) => ({ m, i }))
    .filter((x) => x.m.role === 'user')
    .slice(-200),
);
function key(e: KeyboardEvent) {
  if (panel.value) {
    if (e.key === 'Escape' && inspectors.includes(panel.value)) {
      e.preventDefault();
      closePanel();
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    side.value = true;
    nextTick(() => sidebar.value?.startSearch());
  } else if (e.key === 'Escape' && compactLayout.matches) {
    side.value = false;
    fileOpen.value = false;
  }
}
function layout(e: MediaQueryListEvent) {
  side.value = !e.matches;
}
onMounted(() => {
  window.addEventListener('keydown', key);
  compactLayout.addEventListener('change', layout);
  document.addEventListener('selectionchange', selected);
});
onUnmounted(() => {
  window.removeEventListener('keydown', key);
  compactLayout.removeEventListener('change', layout);
  document.removeEventListener('selectionchange', selected);
});
</script>
<template>
  <div
    class="desk"
    :class="{
      'has-side': side,
      'wide-chat': prefs.wide,
      'wide-file': fileWide && fileOpen,
      'user-left': prefs.left,
    }"
  >
    <button v-if="side" class="scrim" :aria-label="tr('收起导航')" @click="side = false"></button
    ><Sidebar
      v-if="side"
      ref="sidebar"
      :root="root"
      :groups="groups"
      :names="library?.layout.names ?? {}"
      :current="currentProject"
      :home="library?.home ?? ''"
      :id="id"
      :file="filePath"
      :creating="creating || moving"
      :tabbed="prefs.filesTab"
      :writable="catalog?.mode === 'coding'"
      @panel="show"
      @file="showFile"
      @select="chooseRow"
      @actions="(p, s) => chooseRow(p, s, true)"
      @arrange="arrange"
      @start="projectStart"
      @files="projectFiles"
      @create="newSession"
      @close="side = false"
    />
    <main>
      <header class="topbar">
        <button class="square" :aria-label="side ? tr('隐藏侧边栏') : tr('显示侧边栏')" @click="side = !side">
          <PanelLeft />
        </button>
        <div class="bar-actions">
          <button
            :disabled="!id || (!messages.length && native)"
            :aria-expanded="panel === 'history'"
            @click="show('history')"
          >
            <History />{{ tr('完整历史') }}</button
          ><button
            :disabled="!id || !!session?.readOnlyReason"
            :aria-label="tr('生成标题')"
            :title="tr('生成标题或手动重命名')"
            @click="show('rename')"
          >
            <WandSparkles />{{ tr('生成标题') }}</button
          ><button :disabled="!session" :aria-expanded="panel === 'agents'" @click="show('agents')">
            <Bot />{{ tr('Agents') }}</button
          ><button
            :disabled="!id || !!session?.readOnlyReason"
            :aria-expanded="panel === 'branches'"
            @click="show('branches')"
          >
            <GitBranch />{{ tr('分支') }}</button
          ><button :title="tr('系统提示词')" :aria-expanded="panel === 'system'" @click="show('system')">
            <FileText />{{ tr('系统') }}</button
          ><button :title="tr('工具定义')" :aria-expanded="panel === 'tools'" @click="show('tools')">
            <Wrench />{{ tr('工具') }}
          </button>
        </div>
        <span class="spacer" /><button
          class="square"
          :title="tr('调试')"
          :aria-label="tr('调试')"
          :aria-expanded="panel === 'debug'"
          @click="show('debug')"
        >
          <Bug /></button
        ><button
          v-if="usage"
          class="header-meter"
          :disabled="!!session?.readOnlyReason"
          :title="tr('查看会话用量；上下文为上次有记录的请求')"
          @click="show('info')"
        >
          <UsageStrip :value="usage" :partial="partialMeter" /><span
            v-if="lastContext && contextLimit"
            class="context-stat"
            >▱ {{ Math.round((lastContext / contextLimit) * 100) }}% / {{ short(contextLimit) }}</span
          ></button
        ><button
          class="square"
          :title="tr('显示文件面板')"
          :aria-label="tr('显示文件面板')"
          @click="fileOpen = !fileOpen"
        >
          <PanelRight />
        </button>
      </header>
      <InspectorPanel
        v-if="inspectors.includes(panel)"
        :key="panel"
        :kind="panel"
        :id="id"
        :native="native"
        :session="session"
        :rows="rows"
        :root="root"
        @close="closePanel"
        @jump="jump"
        @navigate="setTarget"
        @choose="choose"
        @actions="show('actions')"
        @fork="fork"
        @copy="copy"
        @info="show('info')"
      />
      <h1 class="sr">{{ id ? title : tr('工作台') }}</h1>
      <div v-if="notice" class="notice" role="status">
        {{ notice }}<button :aria-label="tr('关闭提示')" @click="notice = ''"><X /></button>
      </div>
      <small v-if="connection" class="status">{{ connection }}</small>
      <div v-if="!welcome" class="reading-area">
        <section ref="stream" class="transcript" :aria-label="tr('聊天记录')" @scroll="track">
          <div class="chat-column">
            <p v-if="clipped" class="status">
              {{
                session?.fragment
                  ? tr('超大记录：仅显示文件末尾可验证的当前分支片段，用量只计此片段。')
                  : tr('当前只显示活动分支最近的消息。')
              }}
            </p>
            <ChatTimeline
              :key="id"
              :messages="messages"
              :model-names="modelNames"
              :stamps="prefs.stamps"
              :markdown="prefs.userMarkdown"
              :native="native"
              :disabled="!!session?.busy || creating"
              :busy="!!session?.busy"
              @copy="copy"
              @fork="(i) => create(id, i)"
              @edit="editAt"
            />
            <article v-if="session?.busy" class="message assistant live">
              <MarkdownBody :text="session.partial || '…'" /><small>{{ tr('Pi · 生成中') }}</small>
            </article>
          </div>
        </section>
        <nav class="turn-rail" :aria-label="tr('回合导航')">
          <button
            :aria-expanded="prefs.minimap"
            :title="prefs.minimap ? tr('收起回合导航') : tr('显示回合导航')"
            @click="prefs.minimap = !prefs.minimap"
          >
            <ListTree />
          </button>
          <div v-if="prefs.minimap">
            <button v-for="({ m, i }, j) in turns" :key="i" :title="m.text.slice(0, 180)" @click="jump(i)">
              {{ j + 1 }}
            </button>
          </div>
        </nav>
      </div>
      <div v-if="!follow && !welcome" class="to-bottom">
        <button @click="bottom"><ArrowDown />{{ tr('回到最新') }}</button>
      </div>
      <section class="stage" :class="{ welcome }">
        <div class="compose-column">
          <template v-if="welcome"
            ><div class="identity">
              <img src="/favicon.svg" alt="" />
              <div>
                <b>Pi Veb</b><small>web v{{ deskVersion }} · Pi SDK</small>
              </div>
            </div>
            <div class="project-context">
              <button
                class="workspace-chip"
                :title="root"
                @click="show('projects', $event.currentTarget as HTMLElement)"
              >
                <Folder /><span class="ell">{{ rootName }}</span
                ><ChevronDown /></button
              ><button
                v-if="checkout"
                class="workspace-chip"
                :aria-label="tr('选择 worktree')"
                :title="checkout"
                @click="show('checkouts', $event.currentTarget as HTMLElement)"
              >
                <GitBranch /><span class="ell">{{ checkout }}</span
                ><ChevronDown />
              </button></div
          ></template>
          <p v-if="session?.error" class="status" role="alert">{{ uiMessage(session.error) }}</p>
          <div v-if="native && session?.readOnlyReason" class="native-bar">
            <span>{{ uiMessage(session.readOnlyReason) }}</span
            ><button @click="show('actions')">{{ tr('会话操作') }}</button>
          </div>
          <button
            v-if="!session?.readOnlyReason && prefs.quote && selection"
            class="quote-selected"
            @pointerdown.prevent
            @click="
              insert(
                selection
                  .split('\n')
                  .map((l) => '> ' + l)
                  .join('\n') + '\n',
              );
              selection = '';
            "
          >
            <Quote />{{ tr('引用选中文本') }}</button
          ><Composer
            v-show="!session?.readOnlyReason"
            ref="composer"
            v-model="draft"
            :scope="draftKey"
            :rows="rows"
            :model="displayModel"
            :label="modelLabel"
            :thinking="displayThinking"
            :preset="preset"
            :busy="!!session?.busy"
            :waiting="
              !catalog ||
              !!connection ||
              sending ||
              moving ||
              creating ||
              changing ||
              (native && (!session?.revision || !!session.readOnlyReason))
            "
            :scope-pending="creating || moving"
            :modifier="prefs.modifier"
            :submit="send"
            @panel="show"
            @command="command"
            @reference="reference"
            @stop="stop"
            @error="notice = $event"
          />
        </div>
      </section>
    </main>
    <FilePane
      :key="project"
      v-if="fileOpen || tabs.length"
      v-show="fileOpen"
      :visible="fileOpen"
      :path="filePath"
      :tabs="tabs"
      :root="root"
      :wide="fileWide"
      :diff-request="diffReq"
      @select="showFile"
      @remove="closeFile"
      @reorder="reorder"
      @wide="fileWide = !fileWide"
      @close="fileOpen = false"
      @mention="insert('@' + $event + ' ')"
    />
    <SettingsWindow
      v-if="panel.startsWith('settings:')"
      :start="panel.slice(9)"
      :prefs="prefs"
      :root="root"
      :scope="project"
      :model="session?.model ?? null"
      :read-only="!!session?.readOnlyReason"
      :busy="!!session?.busy || changing"
      @close="closePanel"
      @model="configure('model', $event)"
      @catalog="updateCatalog"
      @insert="insert"
    />
    <ControlPicker
      v-if="panel.startsWith('pick:')"
      :key="panel"
      :kind="panel.slice(5)"
      :anchor="anchor"
      :id="id"
      :model="session?.model ?? null"
      :thinking="session?.thinking ?? ''"
      :preset="preset"
      :tool-presets="catalog?.toolPresets ?? []"
      @choose="configure"
      @close="closePanel"
    />
    <ProjectPicker
      v-if="panel === 'projects' || panel === 'checkouts'"
      :key="panel"
      :groups="groups"
      :current="currentProject"
      :home="library?.home ?? ''"
      :checkouts="panel === 'checkouts'"
      :anchor="anchor"
      @close="closePanel"
      @choose="projectSelected"
      @browse="show('folders')"
    />
    <Sheet v-if="titles[panel]" :key="panel" :title="titles[panel]" @close="closePanel"
      ><p v-if="panelError" class="status" role="alert">{{ panelError }}</p>
      <ProjectBrowser
        v-if="panel === 'folders'"
        :library="library"
        @select="projectSelected"
        @added="projectSelected($event, true)"
      />
      <template v-else-if="panel === 'changes'"
        ><p v-if="loading">{{ tr('读取中…') }}</p>
        <p v-else-if="!gitRows.length && !panelError">{{ tr('工作区没有可显示的变更。') }}</p>
        <button
          v-for="f in gitRows"
          :key="f.path"
          class="choice"
          @click="
            closePanel();
            showFile(f.path);
            diffReq = { path: f.path, seq: ++seq };
          "
        >
          <code>{{ f.status }}</code
          >{{ f.path }}
        </button></template
      >
      <form v-else-if="panel === 'rename'" class="title-form" @submit.prevent="saveName">
        <label
          >{{ tr('会话名称')
          }}<input
            v-model="name"
            autofocus
            :aria-label="tr('会话名称')"
            class="filter"
            maxlength="160" /></label
        ><small>{{ tr('生成候选标题会调用当前模型，可能产生费用。保存后才会更名。') }}</small>
        <footer>
          <button
            type="button"
            :disabled="loading || !messages.length || !!session?.busy || !session?.model"
            @click="suggestName"
          >
            <WandSparkles />{{ loading ? tr('生成中…') : tr('生成候选标题') }}</button
          ><span class="spacer" /><button class="accent" :disabled="loading || !name.trim()">
            {{ tr('保存') }}
          </button>
        </footer>
      </form>
      <template v-else-if="panel === 'compact'"
        ><p>{{ tr('用当前模型压缩对话上下文，可能产生费用；不会删除聊天记录。') }}</p>
        <button class="accent" :disabled="!messages.length || session?.busy" @click="compact">
          {{ tr('确认压缩') }}
        </button></template
      >
      <template v-else-if="panel === 'navigate' && target"
        ><p>
          {{
            tr(
              '切换此工作台会话的活动分支，同一会话的其他标签也会更新。原分支仍在「完整历史」中，不会删除消息。',
            )
          }}
        </p>
        <blockquote>{{ target.item.label }}</blockquote>
        <p v-if="target.item.role === 'user'">
          {{ tr('将提示放回输入框，不会自动发送。{0}', draft ? tr('这会替换本标签未发送的文本草稿。') : '') }}
        </p>
        <button class="accent" :disabled="loading || session?.busy" @click="navigate">
          {{ tr('确认切换') }}
        </button></template
      >
      <template v-else-if="panel === 'actions'"
        ><p v-if="native">
          {{
            session?.readOnlyReason
              ? uiMessage(session.readOnlyReason)
              : tr('请勿与终端同时发送。终端一轮结束后刷新记录；网页一轮结束后在终端重新载入。')
          }}
        </p>
        <button
          class="choice"
          @click="
            openTab();
            closePanel();
          "
        >
          <ExternalLink />{{ tr('新标签打开') }}</button
        ><button
          v-if="native"
          class="choice"
          :disabled="creating || moving || sending || !!session?.busy"
          @click="choose(id)"
        >
          <RefreshCw />{{ tr('刷新记录') }}</button
        ><button class="choice" :disabled="!session || creating || !!session?.busy" @click="fork">
          <GitFork />{{ tr('创建独立副本') }}</button
        ><button v-if="!session?.readOnlyReason" class="choice" @click="show('rename')">
          <Pencil />{{ tr('重命名') }}</button
        ><button v-if="!session?.readOnlyReason" class="choice" @click="show('info')">
          <Info />{{ tr('会话信息') }}</button
        ><button
          class="choice"
          :disabled="!session"
          @click="
            exportChat();
            closePanel();
          "
        >
          <Download />{{ tr('导出 Markdown') }}
        </button></template
      ></Sheet
    >
  </div>
</template>
