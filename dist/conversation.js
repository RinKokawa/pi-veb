import { errorText, Fault } from './fault.js';
export function sessionTitle(name, first) {
    return name?.trim() || [...(first ?? '').trim().replace(/\s+/gu, ' ')].slice(0, 140).join('') || '新会话';
}
export function lineOf(m) {
    if (m.role !== 'assistant' && m.role !== 'user' && m.role !== 'toolResult')
        return null;
    const text = typeof m.content === 'string'
        ? m.content
        : (Array.isArray(m.content) ? m.content : [])
            .map((block) => {
            if (block.type === 'text')
                return block.text;
            if (block.type === 'toolCall')
                return `[${block.name}]`;
            if (block.type === 'image')
                return '[图片]';
            return ''; // Never send thinking blocks, provider signatures, or tool arguments to the browser.
        })
            .filter(Boolean)
            .join('\n');
    if (m.role === 'toolResult')
        return { role: 'tool', at: m.timestamp, text: `${m.toolName}${m.isError ? ' · error' : ''}\n${text}` };
    return text ? { role: m.role, at: m.timestamp, text } : null;
}
/** One writer per SDK session. Disconnecting a tab does not abort its run. */
export class Conversation {
    agent;
    updated;
    allowed;
    lines = [];
    first;
    partial = '';
    error = null;
    job;
    busy = false;
    stopping = false;
    changing = false;
    listeners = new Set();
    unsubscribe;
    constructor(agent, updated, allowed = []) {
        this.agent = agent;
        this.updated = updated;
        this.allowed = allowed;
        for (const entry of agent.sessionManager.getBranch()) {
            if (entry.type !== 'message')
                continue;
            const line = lineOf(entry.message);
            if (line)
                this.remember(line);
        }
        this.unsubscribe = agent.subscribe((event) => this.onEvent(event));
    }
    remember(line) {
        this.lines.push(line);
        if (line.role === 'user')
            this.first ??= line.text;
    }
    summary() {
        return {
            id: this.agent.sessionId,
            title: sessionTitle(this.agent.sessionName, this.first),
            updated: this.updated,
            busy: this.busy,
        };
    }
    snapshot() {
        const model = this.agent.model, active = this.allowed.length ? this.agent.getActiveToolNames() : [];
        const preset = !active.length
            ? 'none'
            : this.allowed.every((t) => active.includes(t))
                ? 'configured'
                : 'read-only';
        return {
            ...this.summary(),
            preset,
            model: model ? `${model.provider}/${model.id}` : null,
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
        if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
            const text = event.assistantMessageEvent.delta;
            this.partial += text;
            this.emit({ type: 'delta', text });
        }
        else if (event.type === 'message_end') {
            const m = event.message;
            const line = lineOf(m);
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
        const models = await this.agent.modelRuntime.getAvailable();
        return {
            models: models.map((m) => ({ key: `${m.provider}/${m.id}`, label: m.name })),
            model: this.agent.model ? `${this.agent.model.provider}/${this.agent.model.id}` : null,
            thinking: this.agent.thinkingLevel,
            levels: this.agent.getAvailableThinkingLevels(),
            tools: this.agent
                .getAllTools()
                .filter((t) => this.allowed.includes(t.name))
                .map((t) => ({ name: t.name, description: t.description })),
            activeTools: this.agent.getActiveToolNames(),
        };
    }
    async configure(kind, value) {
        if (this.busy || this.changing)
            throw new Fault(409, '请等待当前操作结束。');
        this.changing = true;
        try {
            if (kind === 'model') {
                const model = (await this.agent.modelRuntime.getAvailable()).find((m) => `${m.provider}/${m.id}` === value);
                if (!model)
                    throw new Fault(400, '不是可用模型。');
                await this.agent.setModel(model, { persist: false });
            }
            else if (kind === 'thinking') {
                const level = this.agent.getAvailableThinkingLevels().find((l) => l === value);
                if (!level)
                    throw new Fault(400, '当前模型不支持该推理级别。');
                this.agent.setThinkingLevel(level, { persist: false });
            }
            else if (kind === 'tools' && (value === 'configured' || value === 'read-only' || value === 'none')) {
                this.agent.setActiveToolsByName(value === 'none'
                    ? []
                    : value === 'configured'
                        ? this.allowed
                        : this.allowed.filter((n) => ['read', 'ls', 'grep', 'find'].includes(n)));
            }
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
    async stop() {
        if (!this.busy)
            return;
        this.stopping = true;
        await this.agent.abort();
        await this.job;
    }
    rename(title) {
        this.agent.setSessionName(title);
        this.updated = Date.now();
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
