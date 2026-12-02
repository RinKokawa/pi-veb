<script setup lang="ts">
import { onUnmounted, ref } from 'vue';
import { RefreshCw } from '@lucide/vue';
import type { ModelProvider, QuotaReport, QuotaRow } from '../src/protocol';
import { api } from './api';
import { locale, tr } from './i18n';

// Keyed by provider/scope and catalog refresh. Merely opening the pane never contacts a provider.
const props = defineProps<{ provider: ModelProvider; scope: string }>();
const report = ref<QuotaReport>(),
  pending = ref(false),
  error = ref('');
let live = true;
onUnmounted(() => {
  live = false;
});
async function query() {
  if (!props.provider.quota || pending.value) return;
  pending.value = true;
  error.value = '';
  try {
    const r = await api<QuotaReport>('models/quota', 'POST', { provider: props.provider.id }, props.scope);
    if (live) report.value = r;
  } catch (e) {
    if (live) error.value = (e as Error).message;
  } finally {
    if (live) pending.value = false;
  }
}
function amount(row: QuotaRow) {
  switch (row.unit) {
    case 'money':
      return new Intl.NumberFormat(locale.value, { style: 'currency', currency: row.currency }).format(
        row.remaining,
      );
    case 'percent':
      return tr('剩余 {0}%', row.remaining.toLocaleString(locale.value));
    case 'count':
      return tr(
        '计数 {0}/{1}',
        row.count.toLocaleString(locale.value),
        row.total.toLocaleString(locale.value),
      );
    case 'unlimited':
      return tr('不限量');
  }
}
const when = (ts: number, short = false) =>
  new Intl.DateTimeFormat(locale.value, {
    ...(!short && { month: 'short' as const, day: 'numeric' as const }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts);
</script>
<template>
  <section class="provider-usage">
    <header>
      <h3>{{ tr('用量') }}</h3>
      <button
        v-if="provider.quota"
        :disabled="pending"
        :aria-label="tr('查询提供方额度')"
        :title="tr('向提供方官方服务查询剩余额度。')"
        @click="query"
      >
        <RefreshCw /></button
      ><small v-if="report">{{ tr('更新于 {0}', when(report.at, true)) }}</small>
    </header>
    <p v-if="pending" role="status">{{ tr('读取中…') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <dl v-if="report" class="quota-values">
      <template v-for="(r, i) in report.rows" :key="i"
        ><dt>
          {{
            [
              r.group,
              r.period === 'balance' ? tr('余额') : r.period === 'weekly' ? tr('每周') : tr('滚动窗口'),
            ]
              .filter(Boolean)
              .join(' / ')
          }}
        </dt>
        <dd>
          {{ amount(r) }}<span v-if="r.reset"> · {{ tr('{0} 重置', when(r.reset)) }}</span>
        </dd></template
      >
    </dl>
    <p v-else-if="!error && !pending">
      {{ provider.quota ? tr('点击刷新查询账户额度。') : tr('此提供方没有可查询的账户额度。') }}
    </p>
  </section>
</template>
