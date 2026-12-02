import { tr } from './i18n';
import { onMounted, onUnmounted, reactive, watch } from 'vue';
export const themes = {
  get system() {
    return tr('跟随系统');
  },
  get light() {
    return tr('浅色');
  },
  get dark() {
    return tr('深色');
  },
  get mist() {
    return tr('雾青');
  },
  get rose() {
    return tr('蔷薇');
  },
  get sand() {
    return tr('暖沙');
  },
  get lilac() {
    return tr('丁香');
  },
  get pine() {
    return tr('松夜');
  },
  get slate() {
    return tr('岩蓝');
  },
  get dusk() {
    return tr('暮紫');
  },
  get ember() {
    return tr('余烬');
  },
  zenburn: 'Zenburn',
  get contrast() {
    return tr('高对比浅色');
  },
  get night() {
    return tr('高对比深色');
  },
};
export interface Preferences {
  theme: keyof typeof themes;
  size: number;
  width: number;
  wide: boolean;
  modifier: boolean;
  filesTab: boolean;
  font: string;
  mono: string;
  weight: number;
  monoWeight: number;
  stamps: boolean;
  quote: boolean;
  userMarkdown: boolean;
  left: boolean;
  minimap: boolean;
}
export const defaults: Preferences = {
  theme: 'system',
  size: 14,
  width: 820,
  wide: false,
  modifier: false,
  filesTab: false,
  font: '',
  mono: '',
  weight: 400,
  monoWeight: 400,
  stamps: true,
  quote: false,
  userMarkdown: false,
  left: false,
  minimap: false,
};
const key = 'desk.appearance.v1';
function clean(input: Partial<Preferences>): Preferences {
  const p = { ...defaults };
  for (const k of [
    'wide',
    'modifier',
    'filesTab',
    'stamps',
    'quote',
    'userMarkdown',
    'left',
    'minimap',
  ] as const)
    if (typeof input?.[k] === 'boolean') p[k] = input[k]!;
  for (const k of ['font', 'mono'] as const)
    if (typeof input?.[k] === 'string') p[k] = input[k]!.slice(0, 160);
  for (const [k, lo, hi] of [
    ['width', 560, 1400],
    ['size', 12, 24],
    ['weight', 100, 600],
    ['monoWeight', 100, 600],
  ] as const)
    if (Number.isFinite(input?.[k])) p[k] = Math.max(lo, Math.min(hi, Math.round(input[k]!)));
  if (input?.theme && Object.hasOwn(themes, input.theme)) p.theme = input.theme;
  return p;
}
function read() {
  try {
    const raw = localStorage.getItem(key);
    return clean(
      raw
        ? JSON.parse(raw)
        : {
            theme: localStorage.getItem('desk.ui.theme'),
            modifier: localStorage.getItem('desk.ui.enter') === 'modifier',
            wide: localStorage.getItem('desk.ui.width') === 'wide',
          },
    );
  } catch {
    return { ...defaults };
  }
}
function stack(v: string, fallback: string) {
  return [
    ...v
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[\p{L}\p{N} _-]{1,64}$/u.test(s))
      .slice(0, 6)
      .map((s) => '"' + s + '"'),
    fallback,
  ].join(', ');
}
export function usePreferences() {
  const p = reactive(read());
  watch(
    p,
    () => {
      const v = clean(p),
        el = document.documentElement;
      el.dataset.theme = v.theme;
      el.style.setProperty('--desk-font', stack(v.font, 'system-ui, "Microsoft YaHei", sans-serif'));
      el.style.setProperty('--desk-mono', stack(v.mono, 'ui-monospace, Consolas, monospace'));
      for (const [k, value] of Object.entries({
        size: v.size + 'px',
        width: v.width + 'px',
        weight: v.weight,
        'mono-weight': v.monoWeight,
      }))
        el.style.setProperty('--desk-' + k, String(value));
      try {
        const s = JSON.stringify(v);
        if (localStorage.getItem(key) !== s) localStorage.setItem(key, s);
      } catch {}
    },
    { immediate: true },
  );
  function sync(e: StorageEvent) {
    if (e.key === key || e.key === null) Object.assign(p, read());
  }
  onMounted(() => window.addEventListener('storage', sync));
  onUnmounted(() => window.removeEventListener('storage', sync));
  return p;
}
