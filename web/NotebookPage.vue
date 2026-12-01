<script setup lang="ts">
import { computed } from 'vue';
import { ArrowUpRight, FolderOpen, GitBranch, Ellipsis, NotebookPen } from '@lucide/vue';
import type { Summary, ToolMode } from '../src/protocol';
const props = defineProps<{
  welcome: boolean;
  title: string;
  id: string;
  mode?: ToolMode;
  rows: Summary[];
}>();
const emit = defineEmits<{ select: [id: string]; index: []; files: []; changes: []; actions: [] }>();
const recent = computed(() => [...props.rows].sort((a, b) => b.updated - a.updated).slice(0, 3));
const date = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' });
</script>
<template>
  <section class="stage" :class="{ welcome }">
    <div class="page-wrap">
      <header v-if="welcome" class="cover">
        <div class="cover-copy">
          <p class="kicker"><span class="edition-mark"></span> PI DESK <span>/</span> FIELD NOTES</p>
          <h1 :title="id ? title : undefined">{{ id ? title : '项目手记' }}</h1>
          <p>写下问题，或翻开一段之前的对话。</p>
          <div class="cover-meta">
            <span class="mode-stamp">{{
              mode === 'coding' ? '可编程工具' : mode === 'read-only' ? '只读工具' : '正在连接'
            }}</span>
            <span>本机工作区</span>
            <button v-if="id" @click="emit('actions')"><Ellipsis />会话操作</button>
          </div>
        </div>
        <svg class="cover-art" viewBox="0 0 230 120" fill="none" aria-hidden="true" focusable="false">
          <circle cx="178" cy="32" r="23" class="art-sun" />
          <g stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <path d="m15 81 53-45 50 15 48-37 43 17-54 51-49-14-48 39z" class="art-paper" />
            <path d="m68 36 38 32m12-17 37 31m11-68 43 17M15 88l43 27 48-39 49 14 54-51" />
            <path d="m44 75 24-20m-15 25 25-21m56-7 28-22m-19 25 27-22m-18 25 19-15" stroke-width="1.3" />
          </g>
        </svg>
      </header>
      <div class="page-grid">
        <section class="writing-pane" aria-label="对话输入区">
          <h2 v-if="welcome" class="section-label"><span>01</span> 写给 Pi</h2>
          <slot />
          <p v-if="welcome" class="writing-hint"><kbd>/</kbd> 命令 <kbd>@</kbd> 文件 <kbd>#</kbd> 历史摘录</p>
        </section>
        <section v-if="welcome" class="recent-pages" aria-label="最近手记">
          <div class="recent-heading">
            <h2 class="section-label"><span>02</span> 最近手记</h2>
            <button aria-label="查看全部会话" @click="emit('index')">全部 <ArrowUpRight /></button>
          </div>
          <ol v-if="recent.length">
            <li v-for="row in recent" :key="row.id">
              <button :title="row.title" @click="emit('select', row.id)">
                <span class="ell">{{ row.title }}</span
                ><small>{{ date.format(row.updated) }}</small>
              </button>
            </li>
          </ol>
          <p v-else class="blank-index"><NotebookPen />第一段对话会出现在这里。</p>
          <div class="resource-links">
            <button @click="emit('files')"><FolderOpen />浏览文件</button
            ><button @click="emit('changes')"><GitBranch />查看变更</button>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>
