<script setup lang="ts">
import { tr } from './i18n';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fileBlob } from './api';
import { mediaKind } from './file-format';
const props = defineProps<{ path: string; refresh: number }>();
const kind = computed(() => mediaKind(props.path));
const error = ref(''),
  loading = ref(true),
  url = ref(''),
  paragraphs = ref<string[]>([]),
  pdf = shallowRef<PDFDocumentProxy>(),
  page = ref(1),
  canvas = ref<HTMLCanvasElement>();
async function docx(bytes: Uint8Array) {
  const { Unzip, UnzipInflate } = await import('fflate');
  let count = 0,
    total = 0,
    done = false;
  const parts: Uint8Array[] = [];
  const zip = new Unzip((f) => {
    if (++count > 3000) throw Error(tr('文档条目过多。'));
    if (f.name !== 'word/document.xml') return;
    if ((f.originalSize ?? 0) > 1048576 || done) throw Error(tr('Word 正文过大或有重复条目。'));
    f.ondata = (e, d, last) => {
      if (e) throw e;
      total += d.length;
      if (total > 1048576) throw Error(tr('Word 正文预览限制为 1 MiB。'));
      parts.push(d);
      if (last) done = true;
    };
    f.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length && !done; i += 8192)
    zip.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  if (!done) throw Error(tr('不是可预览的 DOCX 正文。'));
  const data = new Uint8Array(total);
  let pos = 0;
  for (const d of parts) {
    data.set(d, pos);
    pos += d.length;
  }
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error(tr('不支持带外部声明的文档。'));
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error(tr('Word 正文格式无效。'));
  return Array.from(doc.getElementsByTagNameNS('*', 'p'))
    .slice(0, 3000)
    .map((p) =>
      Array.from(p.getElementsByTagNameNS('*', 't'))
        .map((n) => n.textContent)
        .join(''),
    );
}
watch(
  [() => props.path, () => props.refresh],
  async ([p], _, clean) => {
    let live = true,
      objectUrl = '',
      dispose: (() => void) | undefined;
    const ac = new AbortController();
    clean(() => {
      live = false;
      ac.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      dispose?.();
    });
    pdf.value = undefined;
    paragraphs.value = [];
    page.value = 1;
    loading.value = true;
    url.value = '';
    error.value = '';
    try {
      const bytes = new Uint8Array(await (await fileBlob(p, ac.signal)).arrayBuffer());
      if (!live) return;
      if (kind.value === 'pdf') {
        const mod = await import('pdfjs-dist');
        if (!live) return;
        mod.GlobalWorkerOptions.workerSrc = workerSrc;
        const task = mod.getDocument({
          data: bytes,
          disableFontFace: true,
          useSystemFonts: false,
          useWasm: false,
          enableXfa: false,
          useWorkerFetch: false,
          disableAutoFetch: true,
          maxImageSize: 12_000_000,
          canvasMaxAreaInBytes: 16 * 1024 * 1024,
        });
        dispose = () => {
          void task.destroy().catch(() => {});
        };
        const d = await task.promise;
        if (live) pdf.value = d;
      } else if (kind.value === 'docx') {
        const lines = await docx(bytes);
        if (live) paragraphs.value = lines;
      } else {
        const head = String.fromCharCode(...bytes.subarray(0, 12));
        const type =
          bytes[0] === 137 && head.slice(1, 4) === 'PNG'
            ? 'image/png'
            : bytes[0] === 255 && bytes[1] === 216
              ? 'image/jpeg'
              : head.startsWith('GIF8')
                ? 'image/gif'
                : head.startsWith('RIFF') && head.endsWith('WEBP')
                  ? 'image/webp'
                  : '';
        if (!type) throw Error(tr('不是受支持的位图。'));
        url.value = objectUrl = URL.createObjectURL(new Blob([bytes], { type }));
      }
    } catch (e) {
      if (live) error.value = (e as Error).message;
    } finally {
      if (live) loading.value = false;
    }
  },
  { immediate: true },
);
watch(
  [pdf, page],
  async ([d, n], _, clean) => {
    if (!d) return;
    let live = true,
      render: RenderTask | undefined;
    clean(() => {
      live = false;
      render?.cancel();
    });
    try {
      const p = await d.getPage(n);
      await nextTick();
      if (!live || !canvas.value) return;
      const natural = p.getViewport({ scale: 1 }),
        v = p.getViewport({ scale: Math.min(1.5, 1500 / natural.width, 2000 / natural.height) });
      canvas.value.width = Math.ceil(v.width);
      canvas.value.height = Math.ceil(v.height);
      render = p.render({ canvas: canvas.value, viewport: v, annotationMode: 0 });
      await render.promise;
    } catch (e) {
      if (live) error.value = (e as Error).message;
    }
  },
  { flush: 'post' },
);
</script>
<template>
  <div class="media-doc">
    <p v-if="loading">{{ tr('读取中…') }}</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <img v-else-if="url" :src="url" :alt="path" /><template v-else-if="pdf"
      ><nav>
        <button :disabled="page <= 1" @click="page--">{{ tr('上一页') }}</button
        ><span>{{ page }} / {{ pdf.numPages }}</span
        ><button :disabled="page >= pdf.numPages" @click="page++">{{ tr('下一页') }}</button>
      </nav>
      <canvas ref="canvas" :aria-label="tr('PDF 第 {0} 页', page)"></canvas
    ></template>
    <article v-else class="word-page">
      <small>{{ tr('DOCX 正文预览 · 不执行宏或外部内容') }}</small>
      <p v-for="(p, i) in paragraphs" :key="i">{{ p }}</p>
    </article>
  </div>
</template>
