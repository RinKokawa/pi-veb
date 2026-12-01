import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Catalog, Detail, ImageInput, Library, Summary, Update } from '../src/protocol';
import { api, ApiError, updates } from './api';
import { displayTabTitle } from './title';

export const describe = (err: unknown) => (err instanceof Error ? err.message : '请求失败。');
export function useDesk() {
  const catalog = ref<Catalog | null>(null),
    library = ref<Library | null>(null);
  const initial = new URL(location.href).searchParams;
  const project = ref(initial.get('project') || ''),
    id = ref('');
  const home = computed(() => library.value?.home ?? ''),
    currentProject = computed(() => project.value || home.value);
  const rows = computed(() => [
    ...(catalog.value?.sessions ?? []),
    ...(library.value?.sessions.filter((s) => s.project === currentProject.value) ?? []),
  ]);
  const session = ref<Detail | null>(null),
    native = computed(() => id.value.startsWith('pi-'));
  const title = computed(
    () => session.value?.title ?? rows.value.find((s) => s.id === id.value)?.title ?? 'Pi Vue Desk',
  );
  const notice = ref(''),
    connection = ref(''),
    clipped = computed(() => !!session.value?.truncated),
    reload = ref(0),
    creating = ref(false),
    sending = ref(false);
  const draftKey = computed(() => `desk.draft:${project.value || 'home'}:${id.value || 'new'}`);
  const draft = ref('');
  watch(
    draftKey,
    (key) => {
      try {
        draft.value = sessionStorage.getItem(key) || '';
      } catch {
        draft.value = '';
      }
    },
    { immediate: true, flush: 'sync' },
  );
  watch(
    draft,
    (value) => {
      try {
        if (value) sessionStorage.setItem(draftKey.value, value);
        else sessionStorage.removeItem(draftKey.value);
      } catch {}
    },
    { flush: 'sync' },
  );
  watch(title, (value, _, cleanup) => cleanup(displayTabTitle(value)), { immediate: true });
  function locationFor(p: string, s: string) {
    const url = new URL(location.href);
    if (p) url.searchParams.set('project', p);
    else url.searchParams.delete('project');
    if (s) url.searchParams.set('session', s);
    else url.searchParams.delete('session');
    history.replaceState(null, '', url);
  }
  function select(next: string) {
    notice.value = '';
    locationFor(project.value, next);
    if (next === id.value && native.value) reload.value++;
    else id.value = next;
  }
  function merge(row: Summary) {
    if (row.id.startsWith('pi-')) {
      const s = library.value?.sessions.find((x) => x.id === row.id && x.project === currentProject.value);
      if (s) Object.assign(s, { title: row.title, updated: row.updated, busy: row.busy });
      return;
    }
    if (!catalog.value) return;
    const { id, title, busy, updated } = row;
    catalog.value.sessions = [
      {
        id,
        title,
        busy,
        updated,
        parentId: row.parentId ?? catalog.value.sessions.find((s) => s.id === id)?.parentId,
      },
      ...catalog.value.sessions.filter((s) => s.id !== id),
    ];
  }
  async function refreshLibrary(force = false) {
    try {
      library.value = await api<Library>(`library${force ? '?refresh=1' : ''}`);
    } catch (e) {
      notice.value = describe(e);
    }
  }
  async function refresh() {
    const p = project.value;
    try {
      const c = await api<Catalog>('sessions');
      if (p === project.value) catalog.value = c;
    } catch (e) {
      if (p === project.value) notice.value = describe(e);
    }
  }
  async function switchProject(p: string) {
    const next = p === home.value ? '' : p;
    if (next === project.value) return;
    select('');
    catalog.value = null;
    locationFor(next, '');
    project.value = next;
    await refresh();
  }
  function receive(ev: Update) {
    if (ev.type === 'reload') {
      reload.value++;
      return;
    }
    if (ev.type === 'snapshot') {
      session.value = ev.data;
      connection.value = '';
      merge(ev.data);
      return;
    }
    const s = session.value;
    if (!s) return;
    if (ev.type === 'delta') s.partial += ev.text;
    else if (ev.type === 'state') {
      Object.assign(s, ev.summary);
      s.error = ev.error;
      if (!s.busy) s.partial = '';
      merge(ev.summary);
    } else {
      if (ev.message) s.messages.push(ev.message);
      if (ev.clearPartial) s.partial = '';
    }
  }
  watch(
    [project, id, reload],
    ([, next], _, cleanup) => {
      session.value = null;
      connection.value = next ? '连接中…' : '';
      if (!next) return;
      const controller = new AbortController();
      let retry: number | undefined;
      cleanup(() => {
        controller.abort();
        clearTimeout(retry);
      });
      const connect = () => {
        void updates(next, controller.signal, receive).catch((err) => {
          if (controller.signal.aborted) return;
          if (err instanceof ApiError && err.status < 500 && err.status !== 409) {
            connection.value = err.message;
            return;
          }
          connection.value = '连接中断，正在重连…';
          retry = window.setTimeout(connect, 1200);
        });
      };
      connect();
    },
    { flush: 'sync' },
  );
  async function create(from?: string, through?: number) {
    if (creating.value) return '';
    creating.value = true;
    const p = project.value,
      previousId = id.value;
    try {
      const row = await api<Summary>('sessions', 'POST', from ? { from, through } : {});
      if (p !== project.value) return '';
      merge(row);
      if (id.value !== previousId) return '';
      select(row.id);
      return row.id;
    } catch (e) {
      notice.value = describe(e);
      return '';
    } finally {
      creating.value = false;
    }
  }
  async function send(text: string, images: ImageInput[], moved?: (scope: string) => void) {
    if (
      sending.value ||
      session.value?.readOnlyReason ||
      connection.value ||
      session.value?.busy ||
      !text.trim()
    )
      return false;
    sending.value = true;
    notice.value = '';
    const previous = draft.value,
      oldKey = draftKey.value;
    let key = id.value;
    try {
      if (!key) {
        key = await create();
        if (!key) return false;
        draft.value = previous;
        moved?.(draftKey.value);
        try {
          if (sessionStorage.getItem(oldKey) === previous) sessionStorage.removeItem(oldKey);
        } catch {}
      }
      const sentScope = draftKey.value;
      await api(`sessions/${key}/messages`, 'POST', { text, images, revision: session.value?.revision });
      if (draftKey.value === sentScope) {
        if (draft.value === previous) draft.value = '';
      } else {
        try {
          if (sessionStorage.getItem(sentScope) === previous) sessionStorage.removeItem(sentScope);
        } catch {}
      }
      return true;
    } catch (err) {
      if (id.value === key) {
        notice.value = describe(err);
        if (native.value && err instanceof ApiError && err.status === 409) reload.value++;
      }
      return false;
    } finally {
      sending.value = false;
    }
  }
  async function stop() {
    try {
      await api(`sessions/${id.value}/stop`, 'POST', {});
    } catch (err) {
      notice.value = describe(err);
    }
  }
  async function rename(value: string) {
    try {
      const scope = draftKey.value;
      const row = await api<Summary>(`sessions/${id.value}`, 'PATCH', {
        title: value,
        revision: session.value?.revision,
      });
      if (scope === draftKey.value) merge(row);
      return true;
    } catch (err) {
      notice.value = describe(err);
      return false;
    }
  }
  let timer: number | undefined,
    active = true;
  onMounted(async () => {
    await Promise.all([refresh(), refreshLibrary(true)]);
    if (!active) return;
    const wanted = initial.get('session');
    if (!id.value && wanted && rows.value.some((s) => s.id === wanted)) select(wanted);
    timer = window.setInterval(() => {
      if (!document.hidden) {
        void refresh();
        void refreshLibrary();
      }
    }, 12000);
  });
  onUnmounted(() => {
    active = false;
    clearInterval(timer);
  });
  return {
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
  };
}
