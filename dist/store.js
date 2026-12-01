import { createHash } from 'node:crypto';
import { mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { Conversation, sessionTitle } from './conversation.js';
import { Fault } from './fault.js';
// A Desk run must not recursively load the host's Desk extension, execute project
// packages, or expose terminal-only UI hooks. Model discovery/auth still belong to Pi.
function deskResources(sdk) {
    const extensions = { extensions: [], errors: [], runtime: sdk.createExtensionRuntime() };
    return {
        getExtensions: () => extensions,
        getSkills: () => ({ skills: [], diagnostics: [] }), getPrompts: () => ({ prompts: [], diagnostics: [] }),
        getThemes: () => ({ themes: [], diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
        getSystemPrompt: () => undefined, getSystemPromptSource: () => undefined,
        getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [],
        extendResources() { }, async reload() { },
    };
}
export class DeskStore {
    sdk;
    cwd;
    mode;
    agentDir;
    dir;
    unlock;
    records = new Map();
    shutdown;
    constructor(sdk, cwd, mode, agentDir, dir, unlock) {
        this.sdk = sdk;
        this.cwd = cwd;
        this.mode = mode;
        this.agentDir = agentDir;
        this.dir = dir;
        this.unlock = unlock;
    }
    static async start(sdk, workspace, mode, agentDir = sdk.getAgentDir()) {
        const cwd = await realpath(workspace);
        if (!(await stat(cwd)).isDirectory())
            throw new Error('Workspace must be a directory.');
        const identity = process.platform === 'win32' ? cwd.toLowerCase() : cwd;
        const dir = join(agentDir, 'pi-vue-desk', 'sessions', createHash('sha256').update(identity).digest('hex'));
        await mkdir(dir, { recursive: true, mode: 0o700 });
        let lost = false;
        let store;
        const release = await lockfile.lock(dir, { onCompromised() {
                // Fail closed without crashing the Pi terminal hosting the extension.
                lost = true;
                void store?.close().catch(() => { });
            } }).catch((err) => {
            if (err.code === 'ELOCKED')
                throw new Error('这个目录已在另一个 Desk 实例中打开，请使用那个实例。');
            throw err;
        });
        const unlock = () => lost ? Promise.resolve() : release();
        store = new DeskStore(sdk, cwd, mode, agentDir, dir, unlock);
        try {
            for (const s of await sdk.SessionManager.list(cwd, dir)) {
                const saved = { id: s.id, title: sessionTitle(s.name, s.firstMessage === '(no messages)' ? '' : s.firstMessage), updated: s.modified.getTime(), busy: false };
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
        const sessions = Array.from(this.records.values(), r => r.live?.summary() ?? r.saved).sort((a, b) => b.updated - a.updated);
        return { workspace: this.cwd, mode: this.mode, sessions };
    }
    async create() {
        this.requireOpen();
        const manager = this.sdk.SessionManager.create(this.cwd, this.dir);
        const path = manager.getSessionFile();
        // Pi normally delays its first write until there is a message. Persist the SDK's
        // own header so even an empty or just-renamed browser session survives a restart.
        await writeFile(path, `${JSON.stringify(manager.getHeader())}\n`, { flag: 'wx', mode: 0o600 });
        const saved = { id: manager.getSessionId(), title: sessionTitle(), updated: Date.now(), busy: false };
        this.records.set(saved.id, { path, saved });
        return saved;
    }
    async open(id) {
        this.requireOpen();
        const r = this.records.get(id);
        if (!r)
            throw new Fault(404, '找不到这个 Desk 会话。');
        if (r.live)
            return r.live;
        return r.loading ??= this.load(r).then(c => (r.live = c)).finally(() => { r.loading = undefined; });
    }
    async load(r) {
        const sessionManager = this.sdk.SessionManager.open(r.path, this.dir, this.cwd);
        const { session } = await this.sdk.createAgentSession({
            cwd: this.cwd, agentDir: this.agentDir, sessionManager, resourceLoader: deskResources(this.sdk),
            settingsManager: this.sdk.SettingsManager.create(this.cwd, this.agentDir, { projectTrusted: false }),
            tools: this.mode === 'coding' ? ['read', 'ls', 'find', 'grep', 'bash', 'edit', 'write'] : ['read', 'ls', 'find', 'grep'],
        });
        return new Conversation(session, r.saved.updated);
    }
    close() { return this.shutdown ??= this.dispose(); }
    async dispose() {
        try {
            await Promise.allSettled(Array.from(this.records.values(), async (r) => {
                const c = r.live ?? await r.loading;
                await c?.close();
            }));
        }
        finally {
            await this.unlock();
        }
    }
}
