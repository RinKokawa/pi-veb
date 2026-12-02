import { ref } from 'vue';
import en from './locales/en.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';

export const locales = { en: 'English', 'zh-CN': '简体中文', ja: '日本語', ko: '한국어' } as const;
export type Locale = keyof typeof locales;
type Message = keyof typeof en;
const catalogs: Record<Exclude<Locale, 'zh-CN'>, Record<Message, string>> = { en, ja, ko };
const key = 'pi-veb.locale';
function supported(value: string | null): value is Locale {
  return value !== null && Object.hasOwn(locales, value);
}
function preferred(): Locale {
  try {
    const saved = localStorage.getItem(key);
    if (supported(saved)) return saved;
  } catch {
    /* Browser storage is optional. */
  }
  for (const lang of navigator.languages ?? [navigator.language]) {
    const base = lang.toLowerCase().split('-')[0];
    if (base === 'zh') return 'zh-CN';
    if (supported(base)) return base;
  }
  return 'en';
}
export const locale = ref<Locale>(preferred());
function apply(value: Locale) {
  locale.value = value;
  document.documentElement.lang = value;
}
apply(locale.value);
export function selectLocale(value: string) {
  if (!supported(value)) return;
  apply(value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Remains available for this page. */
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) apply(preferred());
});
// Keys are authored source copy. Never pass transcripts, filenames, or tool results through a dictionary.
export function tr(key: Message, ...values: unknown[]): string {
  const message = locale.value === 'zh-CN' ? key : catalogs[locale.value][key];
  return values.length ? message.replace(/\{(\d+)\}/g, (_, n) => String(values[Number(n)] ?? '')) : message;
}
export function sessionLabel(row: { title: string; untitled?: boolean }) {
  if (!row.untitled) return row.title;
  const prefix = 'Pi 会话 · ';
  return row.title.startsWith(prefix) ? tr('Pi 会话 · {0}', row.title.slice(prefix.length)) : tr('新会话');
}
// Known server diagnostics only; preserve unknown SDK/provider errors verbatim.
export function uiMessage(message: string): string {
  if (Object.hasOwn(en, message)) return tr(message as Message);
  const config = /^(Pi 配置\/|\.pi\/)(settings\.json|mcp\.json) 无法解析或超过 512 KiB。$/.exec(message);
  if (config)
    return tr('{0} 无法解析或超过 512 KiB。', (config[1] === '.pi/' ? '.pi/' : tr('Pi 配置/')) + config[2]);
  return message;
}
