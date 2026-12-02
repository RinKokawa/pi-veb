<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import {
  Aperture,
  AudioWaveform,
  Blocks,
  Check,
  ChevronLeft,
  Cpu,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
} from '@lucide/vue';
import { api } from './api';
import { locale, tr } from './i18n';
import type { ListedModel, ModelEdit, ModelList, ModelProvider } from '../src/protocol';
import ProviderQuota from './ProviderQuota.vue';
const props = defineProps<{
  scope: string;
  selected: string;
  phone: boolean;
  detail: boolean;
  model: string | null;
  busy: boolean;
  readOnly: boolean;
}>();
const emit = defineEmits<{
  pick: [id: string];
  heading: [title: string];
  use: [key: string];
  catalog: [value: ModelList];
}>();
const data = ref<ModelList>(),
  error = ref(''),
  loading = ref(false),
  saving = ref(false),
  saved = ref(false),
  search = ref(false),
  q = ref(''),
  filter = ref<HTMLInputElement>(),
  help = ref(false);
const enabled = ref<Record<string, boolean>>({}),
  windows = ref<Record<string, string>>({});
const generation = ref(0);
let request = 0;
const models = computed(() => data.value?.models ?? []);
const on = (m: ListedModel) => enabled.value[m.key] ?? m.enabled;
const win = (m: ListedModel) => windows.value[m.key] ?? String(m.contextOverride ?? '');
const invalid = (m: ListedModel) =>
  win(m) !== '' && (!/^\d+$/.test(win(m)) || Number(win(m)) < 1 || Number(win(m)) > 2147483647);
const edits = computed<ModelEdit[]>(() =>
  models.value.flatMap((m) => {
    const value = win(m) === '' ? null : Number(win(m));
    const flag = on(m) !== m.enabled,
      window = value !== m.contextOverride || invalid(m);
    return flag || window
      ? [{ key: m.key, ...(flag && { enabled: on(m) }), ...(window && { contextOverride: value }) }]
      : [];
  }),
);
const dirty = computed(() => edits.value.length > 0),
  bad = computed(() => models.value.find(invalid)),
  count = computed(() => models.value.filter(on).length);
const grouped = computed(() => {
  const by = new Map<string, ListedModel[]>();
  for (const m of models.value) {
    let rows = by.get(m.provider);
    if (!rows) {
      rows = [];
      by.set(m.provider, rows);
    }
    rows.push(m);
  }
  return (data.value?.providers ?? [])
    .map((p) => ({ ...p, rows: by.get(p.id) ?? [] }))
    .sort(
      (a, b) =>
        Number(a.custom) - Number(b.custom) ||
        Number(b.auth === 'oauth') - Number(a.auth === 'oauth') ||
        a.name.localeCompare(b.name, locale.value),
    );
});
const term = computed(() => q.value.trim().toLocaleLowerCase());
const matches = (m: ListedModel) =>
  !term.value || `${m.key} ${m.label}`.toLocaleLowerCase().includes(term.value);
const visible = computed(() =>
  grouped.value.flatMap((g) => {
    const all = !term.value || `${g.id} ${g.name}`.toLocaleLowerCase().includes(term.value);
    const rows = all ? g.rows : g.rows.filter(matches);
    return rows.length ? [{ ...g, shown: rows }] : [];
  }),
);
const modelRow = computed(() =>
  props.selected.startsWith('m:') ? models.value.find((m) => m.key === props.selected.slice(2)) : undefined,
);
const guide = computed(() => props.selected === 'add');
const group = computed(() => {
  const provider =
    modelRow.value?.provider ?? (props.selected.startsWith('p:') ? props.selected.slice(2) : undefined);
  const preferred = models.value.find((m) => m.key === (props.model ?? data.value?.defaultKey))?.provider;
  return (
    visible.value.find((g) => g.id === provider) ??
    visible.value.find((g) => g.id === preferred) ??
    visible.value[0]
  );
});
const detailModel = computed(() => group.value?.shown.find((m) => m.key === modelRow.value?.key));
watch(
  () =>
    guide.value ? tr('在 Pi 中添加提供方') : (detailModel.value?.label ?? group.value?.name ?? tr('模型')),
  (v) => emit('heading', v),
  { immediate: true },
);
function allowLeave() {
  return !saving.value && (!dirty.value || window.confirm(tr('放弃未保存的模型设置？')));
}
defineExpose({ allowLeave });
function reset() {
  enabled.value = {};
  windows.value = {};
  saved.value = false;
}
async function load(refresh = false) {
  if (saving.value || (refresh && !allowLeave())) return;
  const ticket = ++request;
  loading.value = true;
  error.value = '';
  try {
    const v = await api<ModelList>('models' + (refresh ? '?refresh=1' : ''), 'GET', undefined, props.scope);
    if (ticket === request) {
      data.value = v;
      emit('catalog', v);
      generation.value++;
      reset();
    }
  } catch (e) {
    if (ticket === request) error.value = (e as Error).message;
  } finally {
    if (ticket === request) loading.value = false;
  }
}
watch(
  () => props.scope,
  () => {
    data.value = undefined;
    reset();
    q.value = '';
    help.value = false;
    void load();
  },
  { immediate: true },
);
watch(
  () => group.value?.id,
  () => {
    help.value = false;
  },
);
onUnmounted(() => {
  request++;
});
function change(rows: ListedModel[], value: boolean) {
  saved.value = false;
  for (const m of rows) enabled.value[m.key] = value;
}
function setWindow(m: ListedModel, e: Event) {
  saved.value = false;
  windows.value[m.key] = (e.target as HTMLInputElement).value;
}
function toggleSearch() {
  search.value = !search.value;
  q.value = '';
  if (search.value) nextTick(() => filter.value?.focus());
}
function pick(key: string) {
  emit('pick', key);
}
async function save() {
  if (!data.value || saving.value || loading.value || !dirty.value || bad.value || !count.value) return;
  const ticket = ++request;
  saving.value = true;
  error.value = '';
  try {
    const v = await api<ModelList>(
      'models/preferences',
      'PATCH',
      { revision: data.value.revision, edits: edits.value },
      props.scope,
    );
    if (ticket === request) {
      data.value = v;
      emit('catalog', v);
      reset();
      saved.value = true;
    }
  } catch (e) {
    if (ticket === request) error.value = (e as Error).message;
  } finally {
    if (ticket === request) saving.value = false;
  }
}
const number = (n: number) => n.toLocaleString(locale.value);
const icon = (p: ModelProvider) =>
  p.id.startsWith('minimax') ? AudioWaveform : p.id.startsWith('openai') ? Aperture : p.custom ? Blocks : Cpu;
</script>
<template>
  <div class="model-page" :aria-label="tr('模型')">
    <div class="model-strip">
      <code :title="data?.settingsPath"
        >{{ data?.settingsPath ?? 'Pi' }} · enabledModels {{ count }}/{{ models.length
        }}<span v-if="data?.localEdits"> · Pi Veb</span></code
      ><button
        class="model-btn"
        :disabled="loading || saving || !models.length || count === models.length"
        @click="change(models, true)"
      >
        {{ tr('启用全部模型') }}
      </button>
    </div>
    <p v-if="error" class="model-alert" role="alert">
      {{ error }}
      <button class="model-btn" :disabled="loading || saving" @click="load(true)">
        {{ tr('刷新列表') }}
      </button>
    </p>
    <div class="model-split">
      <aside v-if="!phone || !detail" class="model-sidebar" :aria-label="tr('提供方列表')">
        <label v-if="search" class="config-filter model-filter"
          ><Search /><input
            ref="filter"
            v-model="q"
            :aria-label="tr('筛选模型')"
            :placeholder="tr('按模型或提供方搜索…')"
            @keydown.esc.stop="toggleSearch"
        /></label>
        <nav class="provider-scroll" :aria-label="tr('提供方列表')">
          <small v-if="loading && !data">{{ tr('读取中…') }}</small
          ><small v-else-if="!visible.length">{{ q ? tr('无匹配项') : tr('没有已配置的聊天模型。') }}</small>
          <div v-for="g in visible" :key="g.id" class="provider-group">
            <button
              class="provider-row"
              :aria-current="!guide && !detailModel && g.id === group?.id ? 'page' : undefined"
              :title="g.id"
              @click="pick('p:' + g.id)"
            >
              <component :is="icon(g)" :class="{ 'minimax-icon': g.id.startsWith('minimax') }" /><b
                class="ell"
                >{{ g.name }}</b
              ><small>{{ g.rows.filter(on).length }}/{{ g.rows.length }}</small>
            </button>
            <template v-if="g.custom || term"
              ><button
                v-for="m in g.shown"
                :key="m.key"
                class="provider-model ell"
                :title="m.key"
                :aria-current="!guide && detailModel?.key === m.key ? 'page' : undefined"
                @click="pick('m:' + m.key)"
              >
                {{ m.label }}
              </button></template
            >
          </div>
        </nav>
        <footer>
          <button @click="pick('add')"><Plus />{{ tr('在 Pi 中添加提供方') }}</button
          ><button
            :aria-label="tr('筛选模型')"
            :title="tr('筛选模型')"
            :aria-pressed="search"
            @click="toggleSearch"
          >
            <Search />
          </button>
        </footer>
      </aside>
      <section v-if="!phone || detail" class="provider-detail" :aria-label="tr('提供方详情')">
        <template v-if="guide"
          ><h3>{{ tr('在 Pi 中添加提供方') }}</h3>
          <p>{{ tr('在 Pi 终端使用 /login 连接内置提供方。自定义提供方在 Pi 的 models.json 中配置。') }}</p>
          <p>{{ tr('完成后重新读取本地目录；不会向模型发送消息。') }}</p>
          <button class="model-btn" :disabled="loading || saving" @click="load(true)">
            <RefreshCw />{{ tr('刷新模型目录') }}
          </button></template
        >
        <template v-else-if="detailModel && group"
          ><button v-if="!phone" class="provider-back" @click="pick('p:' + group.id)">
            <ChevronLeft />{{ group.name }}
          </button>
          <h3>{{ detailModel.label }}</h3>
          <code>{{ detailModel.key }}</code>
          <dl class="kv">
            <dt>{{ tr('上下文窗口') }}</dt>
            <dd>{{ number(detailModel.contextOverride ?? detailModel.context) }} tokens</dd>
            <dt>{{ tr('最大输出') }}</dt>
            <dd>{{ number(detailModel.output) }} tokens</dd>
            <dt>{{ tr('输入') }}</dt>
            <dd>{{ detailModel.images ? tr('文本、图片') : tr('文本') }}</dd>
            <dt>{{ tr('推理') }}</dt>
            <dd>{{ detailModel.reasoning ? tr('支持') : tr('不支持') }}</dd>
            <dt>{{ tr('Pi 默认模型') }}</dt>
            <dd>{{ detailModel.key === data?.defaultKey ? tr('是') : tr('否') }}</dd>
          </dl>
          <button
            class="accent"
            :disabled="readOnly || busy || !detailModel.enabled || dirty || saving || loading"
            @click="emit('use', detailModel.key)"
          >
            {{ detailModel.key === model ? tr('重新选择此模型') : tr('在会话中使用') }}
          </button>
          <p v-if="readOnly || busy">{{ tr('只读记录或正在运行的会话不能切换模型。') }}</p></template
        >
        <template v-else-if="group"
          ><div class="provider-auth-head">
            <b>{{ group.auth === 'key' ? 'API KEY' : group.auth === 'oauth' ? 'OAuth' : tr('连接') }}</b
            ><span class="provider-auth-state"
              ><i :class="{ ready: group.configured }" />{{
                group.configured ? tr('已配置') : tr('未配置')
              }}</span
            >
          </div>
          <div class="provider-auth-line">
            <code>{{ tr('凭据由 Pi 管理，不在网页显示。') }}</code
            ><button class="model-btn" :aria-expanded="help" @click="help = !help">
              <KeyRound />{{ tr('连接说明') }}
            </button>
          </div>
          <p v-if="help" class="model-hint">
            {{ tr('在 Pi 终端用 /login 或 /logout 管理连接，然后刷新模型目录。') }}
          </p>
          <ProviderQuota :key="group.id + ':' + generation" :scope="scope" :provider="group" />
          <section class="provider-catalog">
            <header>
              <h3>{{ tr('可用模型') }}</h3>
              <small>{{ tr('已启用') }} {{ group.rows.filter(on).length }}/{{ group.rows.length }}</small
              ><span class="spacer" /><button
                class="model-btn"
                :disabled="saving || loading || group.rows.every(on)"
                @click="change(group.rows, true)"
              >
                {{ tr('全部开启') }}</button
              ><button
                class="model-btn"
                :disabled="
                  saving || loading || !group.rows.some(on) || count === group.rows.filter(on).length
                "
                @click="change(group.rows, false)"
              >
                {{ tr('全部关闭') }}</button
              ><button
                class="model-btn"
                :disabled="saving || loading"
                :title="tr('完成后重新读取本地目录；不会向模型发送消息。')"
                @click="load(true)"
              >
                {{ tr('刷新模型目录') }}
              </button>
            </header>
            <p>
              {{ tr('上下文窗口（tokens），留空使用默认值。') }}
              <span v-if="count === 1">{{ tr('至少需要保留一个可用模型。') }}</span>
            </p>
            <ul class="provider-models">
              <li v-for="m in group.shown" :key="m.key">
                <button class="model-identity" :title="m.key" @click="pick('m:' + m.key)">
                  <b class="ell">{{ m.label }}</b
                  ><code class="ell">{{ m.id }}</code></button
                ><input
                  :aria-label="tr('{0} 的上下文窗口', m.label)"
                  inputmode="numeric"
                  maxlength="10"
                  :aria-invalid="invalid(m)"
                  :disabled="saving || loading"
                  :placeholder="String(m.context)"
                  :value="win(m)"
                  @input="setWindow(m, $event)"
                /><button
                  class="model-switch"
                  role="switch"
                  :aria-checked="on(m)"
                  :aria-label="tr('启用 {0}', m.label)"
                  :disabled="saving || loading || (on(m) && count <= 1)"
                  @click="change([m], !on(m))"
                >
                  <i />
                </button>
              </li>
            </ul>
          </section>
        </template>
        <p v-else>{{ loading ? tr('读取中…') : tr('没有已配置的聊天模型。') }}</p>
      </section>
    </div>
    <footer class="model-save">
      <small role="status" :class="{ invalid: bad }">{{
        bad
          ? tr('{0}：请输入有效的正整数。', bad.label)
          : saved
            ? tr('模型设置已保存。')
            : dirty
              ? tr('有未保存的更改。')
              : tr('仅保存到此项目的 Pi Veb 配置。已打开的会话：重选模型后生效。')
      }}</small
      ><button v-if="dirty" class="model-btn" :disabled="saving" @click="reset">{{ tr('撤销更改') }}</button
      ><button
        class="model-save-button"
        :disabled="!dirty || !!bad || !count || loading || saving"
        @click="save"
      >
        <Check v-if="saved" />{{ tr('保存') }}
      </button>
    </footer>
  </div>
</template>
