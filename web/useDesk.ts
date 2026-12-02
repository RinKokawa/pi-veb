import { tr, sessionLabel } from './i18n';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type {
  Catalog,
  Detail,
  ImageInput,
  Library,
  ProjectLayout,
  ProjectRow,
  Summary,
  Update,
} from '../src/protocol';
import { api, ApiError, updates } from './api';
import { displayTabTitle } from './title';

export const describe = (err: unknown) => (err instanceof Error ? err.message : tr('请求失败。'));
export function useDesk() {
  const catalog = ref<Catalog | null>(null),
    library = ref<Library | null>(null);
  const initial = new URL(location.href).searchParams;
  const project = ref(initial.get('project') || ''),
    id = ref('');
  const home = computed(() => library.value?.home ?? ''),
    currentProject = computed(() => project.value || home.value);
  const allRows = computed<ProjectRow[]>(() =>
    [
      ...(library.value?.sessions ?? []),
      ...(library.value?.deskSessions.filter((r) => !catalog.value || r.project !== currentProject.value) ??
        []),
      ...(catalog.value?.sessions.map((r) => ({ ...r, project: currentProject.value })) ?? []),
    ].map((r) => (r.untitled ? { ...r, title: sessionLabel(r) } : r)),
  );
  const rows = computed(() => allRows.value.filter((r) => r.project === currentProject.value));
  const moving = ref(false);
  let navigation = 0,
    libraryTicket = 0,
    catalogTicket = 0;
  const parkedSessions = new Map<string, string>();
  const session = ref<Detail | null>(null),
    native = computed(() => id.value.startsWith('pi-'));
  const title = computed(() =>
    session.value
      ? sessionLabel(session.value)
      : (rows.value.find((s) => s.id === id.value)?.title ?? 'Pi Veb'),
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
    navigation++;
    moving.value = false;
    notice.value = '';
    locationFor(project.value, next);
    if (next === id.value && native.value) reload.value++;
    else id.value = next;
  }
  function merge(row: Summary) {
    if (row.id.startsWith('pi-')) {
      const s = library.value?.sessions.find((x) => x.id === row.id && x.project === currentProject.value);
      if (s)
        Object.assign(s, { title: row.title, untitled: row.untitled, updated: row.updated, busy: row.busy });
      return;
    }
    if (!catalog.value) return;
    const { id, title, busy, updated } = row;
    catalog.value.sessions = [
      {
        id,
        title,
        untitled: row.untitled,
        busy,
        updated,
        parentId: row.parentId ?? catalog.value.sessions.find((s) => s.id === id)?.parentId,
      },
      ...catalog.value.sessions.filter((s) => s.id !== id),
    ];
  }
  async function refreshLibrary(force = false) {
    const ticket = ++libraryTicket;
    try {
      const next = await api<Library>(`library${force ? '?refresh=1' : ''}`);
      if (ticket !== libraryTicket) return;
      if (library.value && library.value.layout.revision > next.layout.revision)
        next.layout = library.value.layout;
      library.value = next;
    } catch (e) {
      if (ticket === libraryTicket) notice.value = describe(e);
    }
  }
  async function arrange(change: Record<string, unknown>) {
    try {
      const layout = await api<ProjectLayout>('projects/layout', 'PATCH', change);
      if (library.value && layout.revision >= library.value.layout.revision) library.value.layout = layout;
      return true;
    } catch (e) {
      notice.value = describe(e);
      return false;
    }
  }
  async function refresh() {
    const p = project.value,
      ticket = ++catalogTicket;
    try {
      const c = await api<Catalog>('sessions');
      if (ticket === catalogTicket && p === project.value) catalog.value = c;
    } catch (e) {
      if (ticket === catalogTicket && p === project.value) notice.value = describe(e);
    }
  }
  // A group header never navigates. For a row/picker, verify the destination before
  // changing the URL, stream or draft. A slow/missing/locked workspace cannot replace a later pick.
  async function switchProject(p: string, target?: string) {
    const next = p === home.value ? '' : p,
      ticket = ++navigation;
    if (next === project.value) {
      moving.value = false;
      if (target !== undefined) select(target);
      return true;
    }
    moving.value = true;
    try {
      const c = await api<Catalog>('sessions', 'GET', undefined, next);
      if (ticket !== navigation) return false;
      const dest = next || home.value,
        wanted = target ?? parkedSessions.get(dest) ?? '';
      const exists =
        c.sessions.some((r) => r.id === wanted) ||
        library.value?.sessions.some((r) => r.project === dest && r.id === wanted);
      if (target && !exists) throw Error(tr('这条会话已不在目标项目中，请刷新列表。'));
      const cursor = exists ? wanted : '';
      parkedSessions.set(currentProject.value, id.value);
      if (library.value && catalog.value)
        library.value.deskSessions = [
          ...library.value.deskSessions.filter((r) => r.project !== currentProject.value),
          ...catalog.value.sessions.map((r) => ({ ...r, project: currentProject.value })),
        ];
      catalogTicket++;
      notice.value = '';
      id.value = '';
      locationFor(next, cursor);
      project.value = next;
      catalog.value = c;
      id.value = cursor;
      return true;
    } catch (e) {
      if (ticket === navigation) notice.value = describe(e);
      return false;
    } finally {
      if (ticket === navigation) moving.value = false;
    }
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
      connection.value = next ? tr('连接中…') : '';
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
          connection.value = tr('连接中断，正在重连…');
          retry = window.setTimeout(connect, 1200);
        });
      };
      connect();
    },
    { flush: 'sync' },
  );
  async function create(from?: string, through?: number) {
    if (creating.value || moving.value) return '';
    creating.value = true;
    const ticket = navigation,
      p = project.value,
      previousId = id.value;
    try {
      const row = await api<Summary>('sessions', 'POST', from ? { from, through } : {});
      if (p !== project.value) return '';
      merge(row);
      if (id.value !== previousId || ticket !== navigation) return '';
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
      moving.value ||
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
    if (!navigation && !id.value && wanted) {
      if (rows.value.some((s) => s.id === wanted)) select(wanted);
      else {
        const found = allRows.value.filter((s) => s.id === wanted);
        if (!initial.has('project') && found.length === 1) await switchProject(found[0].project, wanted);
        else notice.value = tr('链接中的会话不在当前项目列表。');
      }
    }
    if (!active) return;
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
  };
}
