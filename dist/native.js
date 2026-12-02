import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { Fault } from './fault.js';
import { PiLibrary, transcriptWindow } from './library.js';
import { resolvePreset } from './tool-presets.js';
/** Tabs share this channel, not an idle SDK writer. Every handoff starts from the disk branch. */
export class NativeHandoff {
    library;
    store;
    source;
    agentDir;
    listeners = new Set();
    turn;
    epoch = 0;
    preset = 'configured';
    error = null;
    constructor(library, store, source, agentDir) {
        this.library = library;
        this.store = store;
        this.source = source;
        this.agentDir = agentDir;
    }
    get project() {
        return this.source.project;
    }
    get busy() {
        return !!this.turn;
    }
    get id() {
        return this.source.id;
    }
    emit(event) {
        for (const fn of this.listeners)
            fn(event);
    }
    live(detail) {
        return {
            ...detail,
            ...transcriptWindow(detail.messages.length, (i) => detail.messages[i]),
            nativeId: this.source.nativeId,
            busy: true,
        };
    }
    async preview() {
        const d = await this.library.view(this.id, this.project);
        return { ...d, preset: this.preset, error: this.error, busy: this.busy };
    }
    async snapshot() {
        const epoch = this.epoch, c = this.turn?.conversation;
        if (c)
            return this.live(c.snapshot());
        const d = await this.preview();
        return epoch === this.epoch ? d : this.snapshot();
    }
    async listen(fn) {
        // Never put a delayed disk snapshot after the first delta. Join an active stream synchronously.
        for (;;) {
            const epoch = this.epoch, c = this.turn?.conversation;
            const d = c ? this.live(c.snapshot()) : await this.preview();
            if (epoch !== this.epoch)
                continue;
            fn({ type: 'snapshot', data: d });
            this.listeners.add(fn);
            return () => this.listeners.delete(fn);
        }
    }
    async publishIdle() {
        if (!this.listeners.size)
            return;
        const epoch = this.epoch;
        try {
            const d = await this.preview();
            if (this.epoch === epoch)
                this.emit({ type: 'snapshot', data: d });
        }
        catch {
            // The file may have been moved or written again. Have each tab revalidate its own selection.
            if (this.epoch === epoch)
                this.emit({ type: 'reload' });
        }
    }
    async read(fn) {
        const c = this.turn?.conversation;
        if (c)
            return fn(c);
        const manager = await this.library.memory(this.id, this.project);
        const temp = await this.store.runtime(manager, this.source.updated, this.id);
        try {
            if (this.preset !== 'configured')
                await temp.configure('tools', this.preset);
            return await fn(temp);
        }
        finally {
            await temp.close();
        }
    }
    async selectTools(revision, value) {
        const choice = resolvePreset(this.store.policy, value);
        if (this.turn)
            throw new Fault(409, '请等待当前操作结束。');
        const epoch = this.epoch;
        const r = await this.library.record(this.id, this.project);
        if (this.turn || this.epoch !== epoch || r.revision !== revision)
            throw new Fault(409, '原会话已变化，请刷新后再选择工具。');
        if (r.readOnlyReason)
            throw new Fault(r.size > 64 * 1024 * 1024 ? 413 : 409, r.readOnlyReason);
        // Tool selection belongs to this Desk channel; no need to open a writer on the terminal's file.
        this.source = r;
        this.preset = choice.id;
        this.epoch++;
        await this.publishIdle();
    }
    write(revision, fn, earlyAck = false) {
        if (this.turn)
            throw new Fault(409, '网页正在处理此会话，请等待完成。');
        const turn = { cancelled: false };
        this.turn = turn;
        this.epoch++;
        // Reserve before the first await, including SDK setup/auth. The filesystem lock also covers
        // other Desk profiles. A plain Pi terminal does not participate: users must take turns.
        return new Promise((resolve, reject) => {
            let release, off, lost = false;
            turn.done = (async () => {
                release = await lockfile
                    .lock(this.source.file, {
                    lockfilePath: join(this.agentDir, 'pi-vue-desk', `${this.id}.lock`),
                    onCompromised: () => {
                        lost = true;
                        turn.cancelled = true;
                        void turn.conversation?.stop().catch(() => { });
                    },
                })
                    .catch((e) => {
                    if (e.code === 'ELOCKED')
                        throw new Fault(409, '另一个 Desk 正在续写这条 Pi 会话，请稍后刷新。');
                    throw new Fault(409, '无法锁定原会话，请检查文件后刷新。');
                });
                const r = await this.library.record(this.id, this.project);
                if (r.readOnlyReason)
                    throw new Fault(r.size > 64 * 1024 * 1024 ? 413 : 409, r.readOnlyReason);
                if (r.revision !== revision)
                    throw new Fault(409, '原会话已更新。请查看最新消息，再决定是否发送；草稿已保留。');
                if (r.nativeId !== this.source.nativeId)
                    this.preset = 'configured';
                this.source = r;
                if (turn.cancelled)
                    throw new Fault(409, '操作已取消。');
                const c = (turn.conversation = await this.store.openOriginal(r));
                this.epoch++;
                if (this.preset !== 'configured')
                    await c.configure('tools', this.preset);
                if (turn.cancelled)
                    throw new Fault(409, '操作已取消。');
                this.error = null;
                off = c.listen((ev) => {
                    if (ev.type === 'snapshot')
                        this.emit({ ...ev, data: this.live(ev.data) });
                    else if (ev.type === 'state')
                        this.emit({ ...ev, summary: { ...ev.summary, busy: true } });
                    else
                        this.emit(ev);
                });
                const result = await fn(c);
                if (earlyAck)
                    resolve(result); // Stream and stop remain attached until the SDK finishes.
                await c.settled();
                return result;
            })()
                .finally(async () => {
                off?.();
                try {
                    const c = turn.conversation;
                    if (c) {
                        const d = c.snapshot();
                        this.preset = d.preset ?? 'configured';
                        this.error = d.error;
                        await c.close();
                    }
                }
                finally {
                    try {
                        if (!lost)
                            await release?.();
                    }
                    finally {
                        this.turn = undefined;
                        this.epoch++;
                        await this.publishIdle();
                    }
                }
            })
                .then(resolve, reject);
        });
    }
    async stop() {
        const turn = this.turn;
        if (!turn)
            return;
        turn.cancelled = true;
        await turn.conversation?.stop();
        await turn.done;
    }
}
