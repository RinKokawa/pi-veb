import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { modelCard, customModelGroups, projectModelPatterns } from './inventory.js';
import { Fault } from './fault.js';
import { queryQuota, supportsQuota } from './model-quota.js';
const validWindow = (v) => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647;
const validKey = (k) => typeof k === 'string' && k.length <= 768 && /^[^/\s\x00-\x1f]+\/[^\x00-\x1f]+$/.test(k);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const invalid = () => new Fault(400, '模型设置无效，请检查上下文窗口和模型列表。');
// Scoped to the cwd/profile store lock. Reading this page never writes Pi settings, auth or session files.
export class WorkspaceModels {
    sdk;
    cwd;
    agentDir;
    path;
    tail = Promise.resolve();
    cache;
    quotaJobs = new Map();
    constructor(sdk, cwd, agentDir, dir) {
        this.sdk = sdk;
        this.cwd = cwd;
        this.agentDir = agentDir;
        this.path = join(dir, 'model-view.json');
    }
    runtime() {
        return this.sdk.ModelRuntime.create({
            authPath: join(this.agentDir, 'auth.json'),
            modelsPath: join(this.agentDir, 'models.json'),
            modelsStorePath: join(this.agentDir, 'models-store.json'),
            allowModelNetwork: false,
        });
    }
    async read() {
        const s = await lstat(this.path).catch((e) => {
            if (e.code === 'ENOENT')
                return null;
            throw e;
        });
        if (!s)
            return new Map();
        try {
            if (!s.isFile() || s.nlink !== 1)
                throw Error();
            const f = await open(this.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
            try {
                const st = await f.stat();
                if (!st.isFile() || st.nlink !== 1 || st.dev !== s.dev || st.ino !== s.ino || st.size > 1024 * 1024)
                    throw Error();
                const bytes = Buffer.alloc(st.size);
                let at = 0;
                while (at < bytes.length) {
                    const r = await f.read(bytes, at, bytes.length - at, at);
                    if (!r.bytesRead)
                        throw Error();
                    at += r.bytesRead;
                }
                const data = JSON.parse(bytes.toString('utf8'));
                if (data.version !== 1 || !Array.isArray(data.entries))
                    throw Error();
                const m = new Map();
                for (const entry of data.entries) {
                    if (!Array.isArray(entry) || entry.length !== 2)
                        throw Error();
                    const [key, c] = entry;
                    if (!validKey(key) ||
                        !plain(c) ||
                        m.has(key) ||
                        Object.keys(c).some((k) => k !== 'enabled' && k !== 'window') ||
                        (c.enabled !== undefined && typeof c.enabled !== 'boolean') ||
                        (c.window !== undefined && !validWindow(c.window)))
                        throw Error();
                    m.set(key, { enabled: c.enabled, window: c.window });
                }
                return m;
            }
            finally {
                await f.close();
            }
        }
        catch {
            throw new Fault(422, '工作台模型设置无法读取，未覆盖原配置。');
        }
    }
    async override(key) {
        return (await this.read()).get(key)?.window;
    }
    async base(runtimeJob = this.runtime()) {
        const [runtime, projectPatterns, declared] = await Promise.all([
            runtimeJob,
            projectModelPatterns(this.cwd),
            customModelGroups(this.agentDir),
        ]);
        const settings = this.sdk.SettingsManager.create(this.cwd, this.agentDir, { projectTrusted: false });
        const available = await runtime.getAvailable();
        const patterns = projectPatterns ?? settings.getEnabledModels();
        const scope = patterns?.length
            ? (await this.sdk.resolveModelScopeWithDiagnostics(patterns, runtime)).scopedModels
            : [];
        const key = (m) => `${m.provider}/${m.id}`;
        const scoped = new Map(scope.map((s) => [key(s.model), s.thinkingLevel]));
        const providers = [];
        for (const id of new Set(available.map((m) => m.provider))) {
            const p = runtime.getProvider(id);
            providers.push({
                id,
                name: p?.name || id,
                custom: declared.has(id),
                configured: runtime.hasConfiguredAuth(id),
                auth: runtime.isUsingOAuth(id)
                    ? 'oauth'
                    : p?.auth.apiKey || p?.auth.oauth || runtime.getProviderAuthStatus(id).source
                        ? 'key'
                        : 'local',
                quota: supportsQuota(runtime, id),
            });
        }
        const models = available.map((m) => ({
            ...modelCard(m),
            id: m.id,
            enabled: !scoped.size || scoped.has(key(m)),
            contextOverride: null,
        }));
        // Keep Pi's scoped order/pins for the session selector. Disabled rows remain inspectable.
        const order = new Map([...scoped.keys()].map((k, i) => [k, i]));
        models.sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity));
        const k = `${settings.getDefaultProvider()}/${settings.getDefaultModel()}`;
        const p = projectPatterns ? join(this.cwd, '.pi', 'settings.json') : join(this.agentDir, 'settings.json');
        const rel = relative(homedir(), p), settingsPath = rel && !rel.startsWith('..') && !/^(?:[A-Za-z]:|[\\/])/.test(rel) ? '~' + sep + rel : p;
        return {
            models,
            providers,
            defaultKey: models.some((m) => m.key === k) ? k : null,
            settingsPath,
            scoped,
        };
    }
    catalog(fresh = false, runtime) {
        if (!fresh && this.cache && this.cache.until > Date.now())
            return this.cache.job;
        const job = this.base(runtime && Promise.resolve(runtime));
        this.cache = { until: Date.now() + 30000, job };
        job.catch(() => {
            if (this.cache?.job === job)
                this.cache = undefined;
        });
        return job;
    }
    view(base, saved) {
        const models = base.models.map((m) => ({
            ...m,
            enabled: saved.get(m.key)?.enabled ?? m.enabled,
            contextOverride: saved.get(m.key)?.window ?? null,
        }));
        const revision = createHash('sha256')
            .update(JSON.stringify([
            base.models,
            base.defaultKey,
            base.settingsPath,
            [...saved].map(([k, c]) => [k, c.enabled, c.window]),
        ]))
            .digest('base64url');
        return {
            models,
            providers: base.providers,
            defaultKey: base.defaultKey,
            settingsPath: base.settingsPath,
            localEdits: !!saved.size,
            revision,
        };
    }
    async list(refresh = false) {
        const [base, saved] = await Promise.all([this.catalog(refresh), this.read()]);
        return this.view(base, saved);
    }
    async starting(runtime) {
        const [base, saved] = await Promise.all([this.catalog(true, runtime), this.read()]);
        const visible = base.models.filter((m) => saved.get(m.key)?.enabled ?? m.enabled);
        if (base.models.length && !visible.length)
            throw new Fault(409, '至少需要保留一个可用模型。');
        if (!base.scoped.size && visible.length === base.models.length)
            return undefined;
        const first = visible.find((m) => m.key === base.defaultKey) ?? visible[0];
        return first ? { ...first, thinking: base.scoped.get(first.key) } : undefined;
    }
    async binding(key) {
        const row = (await this.list()).models.find((m) => m.key === key);
        if (!row?.enabled)
            throw new Fault(400, '此模型当前未启用或不可用。');
        return row;
    }
    save(data) {
        const job = this.tail.then(async () => {
            const base = await this.catalog(true), current = await this.read();
            const next = new Map(current);
            if (typeof data.revision !== 'string' || data.revision !== this.view(base, current).revision)
                throw new Fault(409, '模型目录或设置已变化，请刷新后重试。');
            if (!Array.isArray(data.edits) || !data.edits.length || data.edits.length > 8192)
                throw invalid();
            const byId = new Map(base.models.map((m) => [m.key, m]));
            const seen = new Set();
            for (const edit of data.edits) {
                if (!plain(edit) ||
                    !validKey(edit.key) ||
                    seen.has(edit.key) ||
                    Object.keys(edit).some((k) => !['key', 'enabled', 'contextOverride'].includes(k)))
                    throw invalid();
                seen.add(edit.key);
                const row = byId.get(edit.key);
                if (!row || (edit.enabled === undefined && edit.contextOverride === undefined))
                    throw invalid();
                const c = { ...next.get(row.key) };
                if (edit.enabled !== undefined) {
                    if (typeof edit.enabled !== 'boolean')
                        throw invalid();
                    if (edit.enabled === row.enabled)
                        delete c.enabled;
                    else
                        c.enabled = edit.enabled;
                }
                if (edit.contextOverride !== undefined) {
                    if (edit.contextOverride === null)
                        delete c.window;
                    else if (validWindow(edit.contextOverride))
                        c.window = edit.contextOverride;
                    else
                        throw invalid();
                }
                if (c.enabled === undefined && c.window === undefined)
                    next.delete(row.key);
                else
                    next.set(row.key, c);
            }
            const view = this.view(base, next);
            if (!view.models.some((m) => m.enabled))
                throw new Fault(409, '至少需要保留一个可用模型。');
            const bytes = JSON.stringify({ version: 1, entries: [...next] });
            if (Buffer.byteLength(bytes) > 1024 * 1024)
                throw invalid();
            const tmp = this.path + '.' + randomUUID() + '.tmp';
            try {
                await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
                await rename(tmp, this.path);
            }
            finally {
                await rm(tmp, { force: true });
            }
            return view;
        });
        this.tail = job.catch(() => { });
        return job;
    }
    quota(provider) {
        if (typeof provider !== 'string' || !['minimax', 'minimax-cn'].includes(provider))
            throw new Fault(400, '此提供方不支持安全的额度查询。');
        const old = this.quotaJobs.get(provider);
        if (old)
            return old;
        const job = this.runtime()
            .then((rt) => queryQuota(rt, provider))
            .finally(() => this.quotaJobs.delete(provider));
        this.quotaJobs.set(provider, job);
        return job;
    }
    settled() {
        return this.tail;
    }
}
