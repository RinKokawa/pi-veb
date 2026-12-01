import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Catalog, Detail, Summary, Update } from '../src/protocol';
import { api, ApiError, updates } from './api';
import { displayTabTitle } from './title';

const describe = (err: unknown) => err instanceof Error ? err.message : '请求失败。';
export function useDesk() {
  const catalog = ref<Catalog | null>(null);
  const id = ref('');
  const session = ref<Detail | null>(null);
  const notice = ref('');
  const connection = ref('');
  const creating = ref(false);
  const pending = ref(new Set<string>());
  const drafts = ref<Record<string, string>>({});
  const draft = computed({ get: () => drafts.value[id.value] ?? '', set: v => { drafts.value[id.value] = v; } });
  const title = computed(() => session.value?.title ?? catalog.value?.sessions.find(s => s.id === id.value)?.title ?? 'Pi Vue Desk');
  watch(title, (value, _, cleanup) => cleanup(displayTabTitle(value)), { immediate: true });
  function select(next: string) {
    if (id.value === next) return;
    notice.value = '';
    id.value = next;
    const url = new URL(location.href);
    if (next) url.searchParams.set('session', next); else url.searchParams.delete('session');
    history.replaceState(null, '', url);
  }
  function merge(row: Summary) {
    const c = catalog.value;
    const { id, title, busy, updated } = row;
    if (c) c.sessions = [{ id, title, busy, updated }, ...c.sessions.filter(s => s.id !== id)].sort((a, b) => b.updated - a.updated);
  }
  async function refresh() {
    try {
      const data = await api<Catalog>('sessions');
      const first = !catalog.value;
      catalog.value = data;
      if (first) {
        notice.value = '';
        const wanted = new URL(location.href).searchParams.get('session');
        select(data.sessions.find(s => s.id === wanted)?.id ?? data.sessions[0]?.id ?? '');
      }
    } catch (err) { notice.value = describe(err); }
  }
  function receive(ev: Update) {
    if (ev.type === 'snapshot') { session.value = ev.data; connection.value = ''; merge(ev.data); return; }
    const s = session.value;
    if (!s) return;
    if (ev.type === 'delta') s.partial += ev.text;
    else if (ev.type === 'state') { Object.assign(s, ev.summary); s.error = ev.error; if (!s.busy) s.partial = ''; merge(ev.summary); }
    else { if (ev.message) s.messages.push(ev.message); if (ev.clearPartial) s.partial = ''; }
  }
  watch(id, (next, _, cleanup) => {
    session.value = null;
    connection.value = next ? '连接中…' : '';
    if (!next) return;
    const controller = new AbortController();
    let retry: number | undefined;
    const connect = () => { void updates(next, controller.signal, receive).catch(err => {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status < 500) { connection.value = err.message; return; }
      connection.value = '连接中断，正在重连…';
      retry = window.setTimeout(connect, 1200);
    }); };
    connect();
    cleanup(() => { controller.abort(); clearTimeout(retry); });
  }, { flush: 'sync' });
  async function create() {
    if (creating.value) return;
    creating.value = true;
    try { const row = await api<Summary>('sessions', 'POST', {}); merge(row); select(row.id); }
    catch (err) { notice.value = describe(err); } finally { creating.value = false; }
  }
  async function send() {
    const key = id.value, message = draft.value;
    if (!session.value || session.value.busy || pending.value.has(key) || !message.trim() || connection.value) return;
    notice.value = ''; pending.value.add(key);
    try {
      await api(`sessions/${key}/messages`, 'POST', { text: message });
      if (drafts.value[key] === message) drafts.value[key] = '';
    } catch (err) { if (id.value === key) notice.value = describe(err); } finally { pending.value.delete(key); }
  }
  async function stop() {
    const key = id.value;
    try { await api(`sessions/${key}/stop`, 'POST', {}); } catch (err) { if (id.value === key) notice.value = describe(err); }
  }
  async function rename(value: string) {
    const key = id.value;
    try { merge(await api<Summary>(`sessions/${key}`, 'PATCH', { title: value })); return true; }
    catch (err) { if (id.value === key) notice.value = describe(err); return false; }
  }
  let timer: number | undefined;
  onMounted(() => { void refresh(); timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 8000); });
  onUnmounted(() => clearInterval(timer));
  return { catalog, id, session, title, notice, connection, creating, pending, draft, select, create, send, stop, rename };
}
