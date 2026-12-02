import { computed, ref, watch, type Ref } from 'vue';
import { api } from './api';
import type { Detail, ModelList } from '../src/protocol';
import { totals } from './timeline';
export function useReadout(session: Ref<Detail | null>, project: Ref<string>) {
  const full = computed(() => (!session.value?.busy ? session.value?.meter : null)),
    registry = ref<ModelList | null>(null);
  const model = computed(() => full.value?.model || session.value?.model || null);
  watch(
    [project, model],
    async ([, key], _, clean) => {
      registry.value = null;
      if (!key) return;
      let ok = true;
      clean(() => (ok = false));
      try {
        const v = await api<ModelList>('models');
        if (ok) registry.value = v;
      } catch {}
    },
    { immediate: true },
  );
  const card = computed(() => registry.value?.models.find((m) => m.key === model.value));
  const usage = computed(() => full.value?.usage ?? totals(session.value?.messages ?? []));
  const partial = computed(() => !!session.value?.truncated && !full.value);
  const lastContext = computed(() => {
    if (full.value) return full.value.context;
    for (let i = (session.value?.messages.length ?? 0) - 1; i >= 0; i--) {
      const m = session.value!.messages[i];
      if (m.compaction) return null;
      if (m.usage) return m.usage.input + m.usage.output + m.usage.cacheRead + m.usage.cacheWrite;
    }
    return null;
  });
  return {
    model,
    modelNames: computed(() => new Map(registry.value?.models.map((m) => [m.key, m.label]))),
    modelLabel: computed(() => card.value?.label || model.value?.split('/').slice(1).join('/') || ''),
    thinking: computed(() => full.value?.thinking || session.value?.thinking || ''),
    usage,
    partial,
    lastContext,
    contextLimit: computed(() => card.value?.context ?? 0),
  };
}
