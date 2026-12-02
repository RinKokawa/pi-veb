import { tr, uiMessage } from './i18n';
import type { Update } from '../src/protocol';

const link = new URL(location.href);
const supplied = new URLSearchParams(link.hash.slice(1)).get('key');
const storageKey = 'pi-vue-desk.key';
let token = supplied;
try {
  if (supplied) sessionStorage.setItem(storageKey, supplied);
  else token = sessionStorage.getItem(storageKey);
} catch {
  /* Private browsing can disable storage. Keep this page usable. */
}
if (supplied) {
  link.hash = '';
  history.replaceState(null, '', link);
}

export function openTab(sessionId?: string, projectId?: string) {
  const url = new URL(location.href);
  if (projectId !== undefined) {
    if (projectId) url.searchParams.set('project', projectId);
    else url.searchParams.delete('project');
    url.searchParams.delete('session');
  }
  if (sessionId) url.searchParams.set('session', sessionId);
  if (token) url.hash = new URLSearchParams({ key: token }).toString();
  window.open(url.href, '_blank', 'noopener,noreferrer');
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(uiMessage(message));
  }
}
async function request(path: string, options: RequestInit = {}, scope?: string) {
  if (!token) throw new ApiError(401, tr('请从终端用带有 #key 的完整 Pi Veb 链接打开。'));
  const project = scope ?? new URL(location.href).searchParams.get('project');
  const res = await fetch(`/api/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(project ? { 'X-Desk-Project': project } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  });
  if (!res.ok)
    throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return res;
}
export async function api<T>(path: string, method = 'GET', data?: unknown, scope?: string): Promise<T> {
  return (
    await request(path, { method, body: data === undefined ? undefined : JSON.stringify(data) }, scope)
  ).json();
}
export async function fileBlob(path: string, signal?: AbortSignal) {
  return (await request('files/content?path=' + encodeURIComponent(path), { signal })).blob();
}
export async function updates(id: string, signal: AbortSignal, receive: (value: Update) => void) {
  const res = await request(`sessions/${id}/events`, { signal });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let tail = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error(tr('与 Pi Veb 的连接已断开。'));
      tail += value;
      let end;
      while ((end = tail.indexOf('\n')) !== -1) {
        const record = tail.slice(0, end);
        tail = tail.slice(end + 1);
        if (record && !signal.aborted) receive(JSON.parse(record) as Update);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
