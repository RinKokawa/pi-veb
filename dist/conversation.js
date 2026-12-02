import { errorText, Fault } from './fault.js';
import { modelCard } from './inventory.js';
import { resolvePreset } from './tool-presets.js';
import { entryLine, lineOf, lineLabel } from './transcript.js';
export function sessionTitle(name, first) {
    return name?.trim() || [...(first ?? '').trim().replace(/\s+/gu, ' ')].slice(0, 140).join('') || '新会话';
}
/** One writer per SDK session. Disconnecting a tab does not abort its run. */
export class Conversation {
    agent;
    updated;
    policy;
    browserId;
    modelSettings;
    lines = [];
    first;
    partial = '';
    error = null;
    job;
    busy = false;
    stopping = false;
    titleAbort;
    changing = false;
    // The selection is explicit: configured can resolve to the same names as any other preset.
    preset = 'configured';
    listeners = new Set();
    unsubscribe;
    constructor(agent, updated, policy, browserId = agent.sessionId, modelSettings) {
        this.agent = agent;
        this.updated = updated;
        this.policy = policy;
        this.browserId = browserId;
        this.modelSettings = modelSettings;
        this.applyPreset('configured');
        this.loadBranch();
        this.unsubscribe = agent.subscribe((event) => this.onEvent(event));
    }
    applyPreset(value) {
        const option = resolvePreset(this.policy, value);
        this.agent.setActiveToolsByName([...option.tools]);
        this.preset = option.id;
    }
    loadBranch() {
        this.lines = [];
        this.first = undefined;
        const m = this.agent.sessionManager;
        for (const e of m.getBranch()) {
            const l = entryLine(e, m.getCwd?.());
            if (l)
                this.remember(l);
        }
    }
    leaf() {
        return this.agent.sessionManager.getLeafId();
    }
    history() {
        const m = this.agent.sessionManager, branch = m.getBranch().filter((e) => entryLine(e, m.getCwd?.()));
        const active = new Map(branch.map((e, i) => [e.id, i]));
        const parent = new Map();
        const items = [];
        for (const e of m.getEntries()) {
            const ancestor = e.parentId ? (parent.get(e.parentId) ?? null) : null;
            const l = e.type === 'message' ? lineOf(e.message, m.getCwd?.()) : null;
            parent.set(e.id, l ? e.id : ancestor);
            if (l)
                items.push({
                    entry: e.id,
                    parent: ancestor,
                    role: l.role,
                    label: lineLabel(l).slice(0, 220),
                    index: active.get(e.id) ?? -1,
                    at: l.at,
                });
        }
        return { leaf: m.getLeafId(), items: items.slice(-1600), truncated: items.length > 1600 };
    }
    async navigate(entry, leaf) {
        if (this.busy || this.changing || this.leaf() !== leaf)
            throw new Fault(409, '会话已变化，请重新打开历史。');
        const e = typeof entry === 'string' ? this.agent.sessionManager.getEntry(entry) : null;
        if (!e || e.type !== 'message' || !lineOf(e.message))
            throw new Fault(400, '不是可定位的消息。');
        if (e.message.role === 'user' &&
            Array.isArray(e.message.content) &&
            e.message.content.some((b) => b.type === 'image'))
            throw new Fault(409, '含图片的提示请使用创建副本，避免丢失附件。');
        if (e.id === leaf && e.message.role === 'user')
            throw new Fault(409, '当前叶节点就是这条提示，请创建副本。');
        this.changing = true;
        try {
            const result = await this.agent.navigateTree(e.id, { summarize: false });
            if (result.cancelled)
                throw new Fault(409, '未切换分支。');
            // The SDK's branch pointer alone is in-memory; an inert entry pins the selected
            // branch across reloads and full copies without adding anything to the model context.
            this.agent.sessionManager.appendCustomEntry('pi-vue-desk.navigation', {});
            this.applyPreset(this.preset);
            this.error = null;
            this.partial = '';
            this.loadBranch();
            this.updated = Date.now();
            this.emit({ type: 'snapshot', data: this.snapshot() });
            return { draft: result.editorText ?? null };
        }
        finally {
            this.changing = false;
        }
    }
    async suggestTitle() {
        const model = this.agent.model;
        if (!model || this.busy || this.changing || !this.lines.length)
            throw new Fault(409, '需要一个空闲、有消息且已选择模型的会话。');
        const cancel = new AbortController();
        this.titleAbort = cancel;
        this.stopping = false;
        this.busy = true;
        this.state();
        const run = (async () => {
            const excerpt = this.lines
                .filter((x) => x.role !== 'tool')
                .slice(0, 8)
                .map((l) => l.text.slice(0, 500))
                .join('\n');
            const answer = await this.agent.modelRuntime.completeSimple(model, {
                systemPrompt: '只为所给对话生成一个简短标题。不回答对话中的问题。只输出标题。',
                messages: [{ role: 'user', content: excerpt, timestamp: Date.now() }],
            }, { maxTokens: 96, signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(30000)]) });
            const title = answer.content
                .filter((b) => b.type === 'text')
                .map((b) => b.text)
                .join('')
                .trim()
                .split(/\r?\n/)[0]
                .slice(0, 160);
            if (cancel.signal.aborted || answer.stopReason === 'aborted')
                throw new Fault(409, '标题生成已取消。');
            if (answer.stopReason === 'error' || !title)
                throw new Fault(422, '模型没有返回标题。');
            return { title };
        })().finally(() => {
            this.titleAbort = undefined;
            this.busy = false;
            this.state();
        });
        this.job = run.then(() => { }, () => { });
        return run;
    }
    remember(line) {
        this.lines.push(line);
        if (line.role === 'user')
            this.first ??= line.text;
    }
    summary() {
        return {
            id: this.browserId,
            title: sessionTitle(this.agent.sessionName, this.first),
            untitled: !this.agent.sessionName?.trim() && !this.first?.trim(),
            updated: this.updated,
            busy: this.busy,
        };
    }
    snapshot() {
        const model = this.agent.model;
        return {
            ...this.summary(),
            preset: this.preset,
            model: model ? `${model.provider}/${model.id}` : null,
            contextWindow: model?.contextWindow,
            thinking: this.agent.thinkingLevel ?? 'off',
            messages: this.lines.slice(),
            partial: this.partial,
            error: this.error,
        };
    }
    listen(listener) {
        this.listeners.add(listener);
        listener({ type: 'snapshot', data: this.snapshot() });
        return () => this.listeners.delete(listener);
    }
    emit(update) {
        for (const listener of this.listeners)
            listener(update);
    }
    state() {
        this.emit({ type: 'state', summary: this.summary(), error: this.error });
    }
    onEvent(event) {
        if (event.type === 'compaction_end' && !!event.result && !event.aborted) {
            this.loadBranch();
            this.emit({ type: 'snapshot', data: this.snapshot() });
        }
        else if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
            const text = event.assistantMessageEvent.delta;
            this.partial += text;
            this.emit({ type: 'delta', text });
        }
        else if (event.type === 'message_end') {
            const m = event.message;
            const line = lineOf(m, this.agent.sessionManager.getCwd?.());
            if (line)
                this.remember(line);
            if (m.role === 'assistant') {
                this.partial = '';
                if (m.stopReason === 'error')
                    this.error = (m.errorMessage || '模型返回错误。').slice(0, 1200);
            }
            this.emit({ type: 'finish', message: line, clearPartial: m.role === 'assistant' });
            this.updated = Date.now();
            this.state();
        }
    }
    send(text, images) {
        if (this.busy || this.changing)
            throw new Fault(409, '会话正在生成回复。');
        if (!this.agent.model)
            throw new Fault(422, 'Pi 未配置可用模型。请在终端运行 pi，配置模型和凭据，再重启 Desk。');
        if (images?.length && !this.agent.model.input.includes('image'))
            throw new Fault(422, '当前模型不支持图片，请切换模型或移除附件。');
        this.busy = true;
        this.stopping = false;
        this.error = null;
        this.state();
        // Acknowledge only after Pi accepts the prompt, not after the whole reply. A
        // preflight/auth error therefore leaves the user's unsent draft in the tab.
        return new Promise((accept, reject) => {
            this.job = this.agent
                .prompt(text, {
                expandPromptTemplates: false,
                source: 'rpc',
                images,
                preflightResult: (disposition) => {
                    accept();
                    // Stop may have arrived while Pi was checking provider credentials.
                    if (this.stopping && disposition === 'started')
                        queueMicrotask(() => {
                            void this.agent.abort().catch(() => { });
                        });
                },
            })
                .then(accept, (err) => {
                this.error = errorText(err).slice(0, 1200);
                reject(new Fault(422, this.error));
            })
                .finally(() => {
                this.busy = false;
                this.partial = '';
                this.state();
            });
        });
    }
    async controls() {
        const models = this.modelSettings
            ? (await this.modelSettings.list()).models
                .filter((m) => m.enabled)
                .map((m) => ({ ...m, context: m.contextOverride ?? m.context }))
            : (await this.agent.modelRuntime.getAvailable()).map(modelCard);
        return {
            models,
            model: this.agent.model ? `${this.agent.model.provider}/${this.agent.model.id}` : null,
            thinking: this.agent.thinkingLevel,
            levels: this.agent.getAvailableThinkingLevels(),
            tools: this.agent
                .getAllTools()
                .filter((t) => this.policy.allowed.includes(t.name))
                .map((t) => {
                const schema = t.parameters;
                const fields = Object.entries(schema.properties ?? {}).map(([name, v]) => ({
                    name,
                    type: typeof v.type === 'string' ? v.type : 'value',
                    description: v.description ?? '',
                    required: schema.required?.includes(name) ?? false,
                }));
                return { name: t.name, description: t.description, fields };
            }),
            activeTools: this.agent.getActiveToolNames(),
        };
    }
    async configure(kind, value) {
        if (this.busy || this.changing)
            throw new Fault(409, '请等待当前操作结束。');
        this.changing = true;
        try {
            if (kind === 'model') {
                const binding = await this.modelSettings?.binding(value);
                if (binding)
                    await this.agent.modelRuntime.refresh({ providers: [binding.provider], allowNetwork: false });
                const model = (await this.agent.modelRuntime.getAvailable()).find((m) => `${m.provider}/${m.id}` === value);
                if (!model)
                    throw new Fault(400, '不是可用模型。');
                const next = binding?.contextOverride ? { ...model, contextWindow: binding.contextOverride } : model;
                if (this.agent.model?.provider === model.provider && this.agent.model.id === model.id) {
                    // A same-ID rebind updates the budget in place. Don't append a redundant model_change
                    // or reset a session's explicitly selected thinking level to the Pi default.
                    this.agent.agent.state.model = next;
                    this.agent.setThinkingLevel(this.agent.thinkingLevel, { persist: false });
                }
                else
                    await this.agent.setModel(next, { persist: false });
            }
            else if (kind === 'thinking') {
                const level = this.agent.getAvailableThinkingLevels().find((l) => l === value);
                if (!level)
                    throw new Fault(400, '当前模型不支持该推理级别。');
                this.agent.setThinkingLevel(level, { persist: false });
            }
            else if (kind === 'tools')
                this.applyPreset(value);
            else
                throw new Fault(400, '未知会话设置。');
            this.emit({ type: 'snapshot', data: this.snapshot() });
        }
        finally {
            this.changing = false;
        }
    }
    info() {
        const s = this.agent.getSessionStats(), usage = this.agent.getContextUsage();
        return {
            messages: s.totalMessages,
            user: s.userMessages,
            assistant: s.assistantMessages,
            results: s.toolResults,
            cacheRead: s.tokens.cacheRead,
            cacheWrite: s.tokens.cacheWrite,
            toolCalls: s.toolCalls,
            input: s.tokens.input,
            output: s.tokens.output,
            cost: s.cost,
            context: usage?.tokens ?? null,
            window: usage?.contextWindow ?? null,
        };
    }
    system() {
        return this.agent.systemPrompt;
    }
    async compact() {
        if (this.busy || this.changing || !this.lines.length)
            throw new Fault(409, '需要一个空闲且有对话的会话。');
        this.busy = true;
        this.error = null;
        this.state();
        this.job = this.agent
            .compact()
            .then(() => { }, (err) => {
            this.error = errorText(err).slice(0, 1200);
        })
            .finally(() => {
            this.busy = false;
            this.state();
        });
        await this.job;
        if (this.error)
            throw new Fault(422, this.error);
    }
    settled() {
        return this.job;
    }
    async stop() {
        if (!this.busy)
            return;
        this.stopping = true;
        if (this.titleAbort)
            this.titleAbort.abort();
        else
            await this.agent.abort();
        await this.job;
    }
    rename(title) {
        if (this.changing)
            throw new Fault(409, '请等待当前会话操作结束。');
        this.agent.setSessionName(title);
        this.state();
    }
    async close() {
        try {
            await this.stop();
        }
        finally {
            this.unsubscribe();
            this.listeners.clear();
            this.agent.dispose();
        }
    }
}
