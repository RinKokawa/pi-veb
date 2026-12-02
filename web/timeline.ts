import type { ChatLine, RecordedUsage, ToolLabel } from '../src/protocol';
import { locale } from './i18n';
export type CallView = ToolLabel & { result?: ChatLine; index?: number };
export type Step = { i: number; m: ChatLine; tools: CallView[]; files?: { file: string; i: number }[] };
export type Segment = {
  steps: Step[];
  answer?: Step;
  tools: number;
  usage: RecordedUsage | null;
  elapsed: number | null;
};
export const short = (n: number) =>
  new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 })
    .format(n)
    .toLowerCase();
export const money = (n: number) => '$' + n.toFixed(n >= 1 ? 2 : 4);
export const clock = (t?: number) =>
  t ? new Date(t).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }) : '';
export function totals(xs: Iterable<ChatLine>) {
  let t: RecordedUsage | null = null;
  for (const x of xs) {
    if (!x.usage) continue;
    t ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    for (const k of Object.keys(t) as (keyof RecordedUsage)[]) t[k] += x.usage[k];
  }
  return t;
}
export function timeline(messages: ChatLine[]): Segment[] {
  const segments: Segment[] = [];
  let steps: Step[] = [];
  const pending = new Map<string, CallView>();
  const push = () => {
    if (!steps.length) return;
    const last = steps.at(-1)!;
    let answer: Step | undefined;
    if (
      steps.length > 1 &&
      last.m.role === 'assistant' &&
      last.m.text &&
      !last.m.compaction &&
      !last.tools.length &&
      steps.slice(0, -1).some((s) => s.tools.length || s.m.thought)
    ) {
      answer = steps.pop()!;
      const refs = new Map<string, number>();
      for (const s of steps) for (const c of s.tools) if (c.file) refs.set(c.file, s.i);
      answer.files = [...refs].slice(-6).map(([file, i]) => ({ file, i }));
    }
    const t0 = steps[0].m.at,
      t1 = answer?.m.at;
    segments.push({
      steps,
      answer,
      tools: steps.reduce((n, s) => n + s.tools.length, 0),
      usage: totals(steps.map((s) => s.m)),
      elapsed: t0 && t1 && t1 >= t0 ? Math.round((t1 - t0) / 1000) : null,
    });
    steps = [];
    pending.clear();
  };
  messages.forEach((m, i) => {
    if (m.role === 'user' || m.compaction) {
      push();
      segments.push({ steps: [{ i, m, tools: [] }], tools: 0, usage: null, elapsed: null });
      return;
    }
    if (m.role === 'tool') {
      const call = m.result?.key ? pending.get(m.result.key) : undefined;
      if (call && call.name === m.result?.name) {
        call.result = m;
        call.index = i;
        pending.delete(m.result.key!);
        return;
      }
      steps.push({ i, m, tools: [{ name: m.result?.name ?? m.text.split('\n', 1)[0], result: m }] });
      return;
    }
    const tools: CallView[] = (m.calls ?? []).map((c) => ({ ...c }));
    for (const c of tools) if (c.key) pending.set(c.key, c);
    steps.push({ i, m, tools });
  });
  push();
  return segments;
}
export function revealMessage(i: number) {
  const node = document.getElementById('msg-' + i);
  if (!node) return;
  let parent: HTMLElement | null = node;
  while (parent) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
    parent = parent.parentElement;
  }
  node.scrollIntoView({ block: 'center' });
}
