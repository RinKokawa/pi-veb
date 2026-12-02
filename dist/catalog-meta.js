import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, isAbsolute, resolve } from 'node:path';
const MiB = 1024 * 1024, canon = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const same = (a, b) => typeof a === 'string' && isAbsolute(a) && canon(a) === canon(b);
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clean = (v, n = 180) => typeof v === 'string' ? v.trim().replace(/\s+/gu, ' ').slice(0, n) : '';
const time = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0
    ? v
    : typeof v === 'string' && Number.isFinite(Date.parse(v))
        ? Date.parse(v)
        : 0;
function entry(line) {
    try {
        const v = JSON.parse(line);
        return obj(v) ? v : null;
    }
    catch {
        return null;
    }
}
// Only these fixed optional metadata files are consumed. Neither is a source of paths to enumerate or open.
async function optional(dir, name, max) {
    const path = join(dir, name);
    try {
        const s = await lstat(path);
        if (!s.isFile() || s.nlink !== 1 || s.size > max || !same(await realpath(path), path))
            return;
        const f = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
        try {
            const st = await f.stat();
            if (!st.isFile() || st.ino !== s.ino || st.size !== s.size)
                return;
            const b = Buffer.alloc(st.size);
            const n = await f.read(b, 0, b.length, 0);
            if (n.bytesRead === b.length)
                return entry(b.toString('utf8'));
        }
        finally {
            await f.close();
        }
    }
    catch {
        /* No Pi Web installation, stale index, private data unavailable: use native metadata. */
    }
}
async function bytes(f, start, count) {
    const b = Buffer.alloc(count);
    const { bytesRead } = await f.read(b, 0, b.length, start);
    return b.subarray(0, bytesRead);
}
function fold(m, e) {
    if (e.type === 'session_info') {
        m.name = clean(e.name, 160);
        return;
    }
    if (e.type === 'model_change' && clean(e.provider) && clean(e.modelId))
        m.model = clean(e.provider) + '/' + clean(e.modelId);
    if (e.type === 'thinking_level_change' &&
        typeof e.thinkingLevel === 'string' &&
        /^(off|minimal|low|medium|high|xhigh|max)$/.test(e.thinkingLevel))
        m.thinking = e.thinkingLevel;
    if (e.type === 'custom' &&
        m.h.parentSession &&
        !m.relative &&
        (e.customType === 'pi-web:subagent' || e.customType === 'pi-web:side') &&
        obj(e.data) &&
        e.data.version === 1 &&
        typeof e.data.parentSessionId === 'string')
        m.relative = {
            kind: e.customType === 'pi-web:side' ? 'side' : 'subagent',
            parent: e.data.parentSessionId,
        };
    const v = e.message;
    if (e.type !== 'message' || !obj(v) || !('content' in v) || (v.role !== 'user' && v.role !== 'assistant'))
        return;
    m.updated = Math.max(m.updated, time(v.timestamp) || time(e.timestamp));
    if (v.role === 'assistant' && clean(v.provider) && clean(v.model))
        m.model = clean(v.provider) + '/' + clean(v.model);
    if (!m.first && v.role === 'user') {
        m.first = clean(typeof v.content === 'string'
            ? v.content
            : Array.isArray(v.content)
                ? v.content
                    .filter(obj)
                    .filter((b) => b.type === 'text')
                    .map((b) => clean(b.text, 512))
                    .join(' ')
                : '', 512);
    }
}
// Never buffer an entire transcript or an unlimited JSONL line. Large tool outputs aren't needed for indexing.
async function streamRows(f, size, m) {
    let rest = [], length = 0;
    for (let pos = 0; pos < size;) {
        const b = await bytes(f, pos, Math.min(256 * 1024, size - pos));
        if (!b.length)
            break;
        pos += b.length;
        let start = 0;
        for (;;) {
            const lf = b.indexOf(10, start), part = b.subarray(start, lf < 0 ? b.length : lf);
            length += part.length;
            if (length <= 2 * MiB)
                rest.push(part);
            else
                rest = [];
            if (lf < 0)
                break;
            if (rest.length) {
                const e = entry(Buffer.concat(rest, length).toString('utf8'));
                if (e)
                    fold(m, e);
            }
            rest = [];
            length = 0;
            start = lf + 1;
        }
    }
}
export class CatalogMetadata {
    agentDir;
    wide;
    cache = new Map();
    index = {};
    flags = {};
    constructor(agentDir, wide) {
        this.agentDir = agentDir;
        this.wide = wide;
    }
    async refresh() {
        const [state, index] = await Promise.all([
            optional(this.agentDir, 'pi-web-session-state.json', 4 * MiB),
            this.wide ? optional(this.agentDir, 'pi-web-session-index.json', 16 * MiB) : undefined,
        ]);
        this.flags = state?.version === 1 && obj(state.sessions) ? state.sessions : {};
        this.index = index?.version === 1 && obj(index.entries) ? index.entries : {};
    }
    archived(id) {
        const r = Object.hasOwn(this.flags, id) ? this.flags[id] : null;
        return obj(r) && typeof r.archivedAt === 'number' && Number.isFinite(r.archivedAt) && r.archivedAt > 0
            ? r.archivedAt
            : undefined;
    }
    prune(files) {
        for (const path of this.cache.keys())
            if (!files.has(path))
                this.cache.delete(path);
    }
    async read(file, path, allow) {
        const s = await file.stat({ bigint: true }), size = Number(s.size);
        if (!s.isFile() || !size)
            return null;
        const fingerprint = `${s.dev}:${s.ino}:${size}:${s.mtimeNs}:${s.ctimeNs}`, hit = this.cache.get(path);
        if (hit?.fingerprint === fingerprint)
            return allow(hit.meta.h.cwd) ? hit.meta : null;
        const head = await bytes(file, 0, Math.min(size, 65536)), rows = head.toString('utf8').split('\n');
        const h = entry(rows[0]);
        if (h?.type !== 'session' ||
            typeof h.id !== 'string' ||
            !h.id ||
            typeof h.cwd !== 'string' ||
            !isAbsolute(h.cwd) ||
            /^[/\\]{2}/.test(h.cwd) ||
            !allow(h.cwd))
            return null;
        const blank = () => ({
            h: {
                id: h.id,
                cwd: h.cwd,
                timestamp: time(h.timestamp),
                parentSession: typeof h.parentSession === 'string' ? h.parentSession : undefined,
            },
            first: '',
            name: '',
            updated: 0,
            model: null,
            thinking: '',
        });
        const m = blank();
        const val = Object.hasOwn(this.index, path) ? this.index[path] : null, fp = obj(val) && obj(val.fp) ? val.fp : null, info = obj(val) && obj(val.info) ? val.info : null;
        const warm = !!(fp &&
            info &&
            info.id === h.id &&
            same(info.cwd, h.cwd) &&
            same(info.path, path) &&
            fp.size === size &&
            typeof fp.mtimeMs === 'number' &&
            Math.abs(fp.mtimeMs - Number(s.mtimeNs) / 1e6) < 0.01 &&
            time(info.modified));
        if (!warm && size <= 64 * MiB)
            await streamRows(file, size, m);
        else {
            if (head.length < size)
                rows.pop();
            if (size > head.length) {
                const tail = await bytes(file, Math.max(head.length, size - 128 * 1024), Math.min(128 * 1024, size - head.length));
                for (const line of tail.toString('utf8').split('\n').slice(1))
                    rows.push(line);
            }
            for (const line of rows) {
                const e = entry(line);
                if (e)
                    fold(m, e);
            }
            if (warm && info) {
                m.name = clean(info.name, 160);
                if (info.firstMessage !== '(no messages)')
                    m.first = clean(info.firstMessage, 512) || m.first;
                m.updated = time(info.modified);
            }
        }
        m.updated ||= m.h.timestamp || Number(s.mtimeMs);
        this.cache.set(path, { fingerprint, meta: m });
        return m;
    }
}
