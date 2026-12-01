import { errorText, Fault } from './fault.js';
export function sessionTitle(name, first) {
    return name?.trim() || [...(first ?? '').trim().replace(/\s+/gu, ' ')].slice(0, 140).join('') || '新会话';
}
function lineOf(m) {
    if (m.role !== 'assistant' && m.role !== 'user' && m.role !== 'toolResult')
        return null;
    const text = typeof m.content === 'string' ? m.content : m.content.map(block => {
        if (block.type === 'text')
            return block.text;
        if (block.type === 'toolCall')
            return `[${block.name}]`;
        if (block.type === 'image')
            return '[图片]';
        return ''; // Never send thinking blocks, provider signatures, or tool arguments to the browser.
    }).filter(Boolean).join('\n');
    if (m.role === 'toolResult')
        return { role: 'tool', text: `${m.toolName}${m.isError ? ' · error' : ''}\n${text}` };
    return text ? { role: m.role, text } : null;
}
/** One writer per SDK session. Disconnecting a tab does not abort its run. */
export class Conversation {
    agent;
    updated;
    lines = [];
    first;
    partial = '';
    error = null;
    job;
    busy = false;
    stopping = false;
    listeners = new Set();
    unsubscribe;
    constructor(agent, updated) {
        this.agent = agent;
        this.updated = updated;
        for (const entry of agent.sessionManager.getBranch()) {
            if (entry.type !== 'message')
                continue;
            const line = lineOf(entry.message);
            if (line)
                this.remember(line);
        }
        this.unsubscribe = agent.subscribe(event => this.onEvent(event));
    }
    remember(line) {
        this.lines.push(line);
        if (line.role === 'user')
            this.first ??= line.text;
    }
    summary() {
        return { id: this.agent.sessionId, title: sessionTitle(this.agent.sessionName, this.first), updated: this.updated, busy: this.busy };
    }
    snapshot() {
        const model = this.agent.model;
        return { ...this.summary(), model: model ? `${model.provider}/${model.id}` : null, messages: this.lines.slice(), partial: this.partial, error: this.error };
    }
    listen(listener) {
        this.listeners.add(listener);
        listener({ type: 'snapshot', data: this.snapshot() });
        return () => this.listeners.delete(listener);
    }
    emit(update) { for (const listener of this.listeners)
        listener(update); }
    state() { this.emit({ type: 'state', summary: this.summary(), error: this.error }); }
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
    send(text) {
        if (this.busy)
            throw new Fault(409, '会话正在生成回复。');
        if (!this.agent.model)
            throw new Fault(422, 'Pi 未配置可用模型。请在终端运行 pi，配置模型和凭据，再重启 Desk。');
        this.busy = true;
        this.stopping = false;
        this.error = null;
        this.state();
        // Acknowledge only after Pi accepts the prompt, not after the whole reply. A
        // preflight/auth error therefore leaves the user's unsent draft in the tab.
        return new Promise((accept, reject) => {
            this.job = this.agent.prompt(text, {
                expandPromptTemplates: false, source: 'rpc',
                preflightResult: disposition => {
                    accept();
                    // Stop may have arrived while Pi was checking provider credentials.
                    if (this.stopping && disposition === 'started')
                        queueMicrotask(() => { void this.agent.abort().catch(() => { }); });
                },
            }).then(accept, err => {
                this.error = errorText(err).slice(0, 1200);
                reject(new Fault(422, this.error));
            }).finally(() => {
                this.busy = false;
                this.partial = '';
                this.state();
            });
        });
    }
    async stop() {
        if (!this.busy)
            return;
        this.stopping = true;
        await this.agent.abort();
        await this.job;
    }
    rename(title) { this.agent.setSessionName(title); this.updated = Date.now(); this.state(); }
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
