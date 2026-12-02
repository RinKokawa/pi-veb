import { createHash } from 'node:crypto';
import { mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import lockfile from 'proper-lockfile';
import { Conversation, sessionTitle } from './conversation.js';
import { entryLine } from './transcript.js';
import { Fault } from './fault.js';
import { toolPolicy } from './tool-presets.js';
import { WorkspaceModels } from './model-settings.js';
// A Desk run must not recursively load the host's Desk extension, execute project
// packages, or expose terminal-only UI hooks. Model discovery/auth still belong to Pi.
function deskResources(sdk) {
    const extensions = { extensions: [], errors: [], runtime: sdk.createExtensionRuntime() };
    return {
        getExtensions: () => extensions,
        getSkills: () => ({ skills: [], diagnostics: [] }),
        getPrompts: () => ({ prompts: [], diagnostics: [] }),
        getThemes: () => ({ themes: [], diagnostics: [] }),
        getAgentsFiles: () => ({ agentsFiles: [] }),
        getSystemPrompt: () => undefined,
        getSystemPromptSource: () => undefined,
        getAppendSystemPrompt: () => [],
        getAppendSystemPromptSources: () => [],
        extendResources() { },
        async reload() { },
    };
}
export function deskSessionDir(cwd, agentDir, profile = 'default') {
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(profile))
        throw new Error('无效会话配置名。');
    const base = join(agentDir, 'pi-vue-desk');
    const identity = process.platform === 'win32' ? cwd.toLowerCase() : cwd;
    return join(profile === 'default' ? base : join(base, 'profiles', profile), 'sessions', createHash('sha256').update(identity).digest('hex'));
}
export class DeskStore {
    sdk;
    cwd;
    mode;
    policy;
    agentDir;
    dir;
    unlock;
    models;
    records = new Map();
    shutdown;
    constructor(sdk, cwd, mode, policy, agentDir, dir, unlock) {
        this.sdk = sdk;
        this.cwd = cwd;
        this.mode = mode;
        this.policy = policy;
        this.agentDir = agentDir;
        this.dir = dir;
        this.unlock = unlock;
        this.models = new WorkspaceModels(sdk, cwd, agentDir, dir);
    }
    static async start(sdk, workspace, mode, agentDir = sdk.getAgentDir(), profile = 'default') {
        const cwd = await realpath(workspace);
        if (!(await stat(cwd)).isDirectory())
            throw new Error('Workspace must be a directory.');
        const dir = deskSessionDir(cwd, agentDir, profile);
        const settings = sdk.SettingsManager.create(cwd, agentDir, { projectTrusted: false });
        const policy = toolPolicy(mode, settings.getDefaultTools());
        await mkdir(dir, { recursive: true, mode: 0o700 });
        let lost = false;
        let store;
        const release = await lockfile
            .lock(dir, {
            onCompromised() {
                // Fail closed without crashing the Pi terminal hosting the extension.
                lost = true;
                void store?.close().catch(() => { });
            },
        })
            .catch((err) => {
            if (err.code === 'ELOCKED')
                throw new Error('这个目录已在另一个 Desk 实例中打开，请使用那个实例。');
            throw err;
        });
        const unlock = () => (lost ? Promise.resolve() : release());
        store = new DeskStore(sdk, cwd, mode, policy, agentDir, dir, unlock);
        try {
            const list = await sdk.SessionManager.list(cwd, dir);
            const byPath = new Map(list.map((s) => [s.path, s.id]));
            for (const s of list) {
                const saved = {
                    id: s.id,
                    parentId: s.parentSessionPath ? byPath.get(s.parentSessionPath) : undefined,
                    title: sessionTitle(s.name, s.firstMessage === '(no messages)' ? '' : s.firstMessage),
                    untitled: !s.name?.trim() && (!s.firstMessage?.trim() || s.firstMessage === '(no messages)'),
                    updated: s.modified.getTime(),
                    busy: false,
                };
                store.records.set(s.id, { path: s.path, saved });
            }
            return store;
        }
        catch (err) {
            await unlock();
            throw err;
        }
    }
    requireOpen() {
        if (this.shutdown)
            throw new Fault(503, 'Desk 已停止，请重新启动。');
    }
    catalog() {
        this.requireOpen();
        const sessions = Array.from(this.records.values(), (r) => ({
            ...(r.live?.summary() ?? r.saved),
            parentId: r.saved.parentId,
        })).sort((a, b) => b.updated - a.updated);
        return { workspace: this.cwd, mode: this.mode, toolPresets: this.policy.presets, sessions };
    }
    async create() {
        this.requireOpen();
        const manager = this.sdk.SessionManager.create(this.cwd, this.dir);
        const path = manager.getSessionFile();
        // Pi normally delays its first write until there is a message. Persist the SDK's
        // own header so even an empty or just-renamed browser session survives a restart.
        await writeFile(path, `${JSON.stringify(manager.getHeader())}\n`, { flag: 'wx', mode: 0o600 });
        const saved = {
            id: manager.getSessionId(),
            title: sessionTitle(),
            untitled: true,
            updated: Date.now(),
            busy: false,
        };
        this.records.set(saved.id, { path, saved });
        return saved;
    }
    async fork(path, title, parentId) {
        this.requireOpen();
        if ((await stat(path)).size > 64 * 1024 * 1024)
            throw new Fault(413, '此记录超过 64 MiB，请使用 Pi 终端继续。');
        const manager = this.sdk.SessionManager.forkFrom(path, this.cwd, this.dir);
        return this.saveCopy(manager, title, parentId);
    }
    saveCopy(manager, title, parentId) {
        manager.appendSessionInfo(`${title.slice(0, 150)} · 副本`);
        const saved = {
            id: manager.getSessionId(),
            parentId,
            title: manager.getSessionName(),
            updated: Date.now(),
            busy: false,
        };
        this.records.set(saved.id, { path: manager.getSessionFile(), saved });
        return saved;
    }
    async forkDesk(id, through) {
        const r = this.records.get(id);
        if (!r)
            throw new Fault(404, '没有这个会话。');
        if (r.live?.summary().busy)
            throw new Fault(409, '请等待回复结束后再创建副本。');
        const title = (r.live?.summary() ?? r.saved).title;
        if (through === undefined)
            return this.fork(r.path, title, id);
        if (typeof through !== 'number' || !Number.isSafeInteger(through) || through < 0)
            throw new Fault(400, '无效消息。');
        if ((await stat(r.path)).size > 64 * 1024 * 1024)
            throw new Fault(413, '会话文件过大。');
        // A private manager changes its own leaf; the source live session keeps its branch.
        const manager = this.sdk.SessionManager.open(r.path, this.dir, this.cwd);
        const e = manager.getBranch(r.live?.leaf() ?? undefined).filter((e) => entryLine(e, this.cwd))[through];
        if (!e || e.type !== 'message')
            throw new Fault(404, '消息不存在。');
        manager.createBranchedSession(e.id);
        return this.saveCopy(manager, title, id);
    }
    async open(id) {
        this.requireOpen();
        const r = this.records.get(id);
        if (!r)
            throw new Fault(404, '找不到这个 Desk 会话。');
        if (r.live)
            return r.live;
        return (r.loading ??= this.runtime(this.sdk.SessionManager.open(r.path, this.dir, this.cwd), r.saved.updated)
            .then((c) => (r.live = c))
            .finally(() => {
            r.loading = undefined;
        }));
    }
    openOriginal(r) {
        this.requireOpen();
        if (r.readOnlyReason)
            throw new Fault(409, r.readOnlyReason);
        const manager = this.sdk.SessionManager.open(r.file, undefined, this.cwd);
        const header = manager.getHeader();
        if (manager.getSessionId() !== r.nativeId || !header?.cwd || relative(this.cwd, header.cwd) !== '')
            throw new Fault(409, '原会话已移动或更换，请刷新。');
        return this.runtime(manager, r.updated, r.id);
    }
    async runtime(sessionManager, updated, browserId) {
        this.requireOpen();
        const rt = await this.models.runtime();
        // Preserve an existing branch even if its model is no longer in the picker. For an
        // empty Desk session, apply the effective enabledModels scope before the SDK starts.
        const branch = sessionManager.getBranch();
        const last = branch.findLast((e) => e.type === 'model_change');
        const initial = !browserId && !branch.some((e) => e.type === 'message' || e.type === 'model_change')
            ? await this.models.starting(rt)
            : undefined;
        const picked = initial
            ? rt.getModel(initial.provider, initial.id)
            : !branch.some((e) => e.type === 'message') && last?.type === 'model_change'
                ? rt.getModel(last.provider, last.modelId)
                : undefined;
        const { session } = await this.sdk.createAgentSession({
            modelRuntime: rt,
            model: picked,
            thinkingLevel: initial?.thinking,
            cwd: this.cwd,
            agentDir: this.agentDir,
            sessionManager,
            resourceLoader: deskResources(this.sdk),
            settingsManager: this.sdk.SettingsManager.create(this.cwd, this.agentDir, { projectTrusted: false }),
            tools: [...this.policy.allowed],
        });
        try {
            const m = session.model, window = m && (await this.models.override(`${m.provider}/${m.id}`));
            // Bind Desk metadata only; do not append a model_change when restoring or inspecting a record.
            if (m && window)
                session.agent.state.model = { ...m, contextWindow: window };
            return new Conversation(session, updated, this.policy, browserId, this.models);
        }
        catch (e) {
            session.dispose();
            throw e;
        }
    }
    close() {
        return (this.shutdown ??= this.dispose());
    }
    async dispose() {
        try {
            await Promise.allSettled(Array.from(this.records.values(), async (r) => {
                const c = r.live ?? (await r.loading);
                await c?.close();
            }));
        }
        finally {
            await this.models.settled();
            await this.unlock();
        }
    }
}
