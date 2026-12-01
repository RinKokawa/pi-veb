import { createHash } from 'node:crypto';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { lineOf, sessionTitle } from './conversation.js';
import { Fault } from './fault.js';
import { folder } from './files.js';
const norm = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const key = (p) => createHash('sha256').update(norm(p)).digest('hex').slice(0, 24);
const projectOf = (path) => ({ id: key(path), path, name: basename(path) || path });
async function slice(file, start, size) {
    const bytes = Buffer.alloc(size);
    const { bytesRead } = await file.read(bytes, 0, size, start);
    return bytes.toString('utf8', 0, bytesRead);
}
/** Read bounded header/tail windows, not gigabytes of transcripts on initial page load. */
export class PiLibrary {
    sdk;
    agentDir;
    wide;
    home;
    projects = new Map();
    records = new Map();
    checked = 0;
    registered = new Map();
    scanJob;
    constructor(sdk, cwd, agentDir, wide) {
        this.sdk = sdk;
        this.agentDir = agentDir;
        this.wide = wide;
        this.home = projectOf(cwd);
    }
    async scan() {
        const root = join(this.agentDir, 'sessions');
        const projects = new Map(this.registered).set(this.home.id, this.home), records = new Map();
        const permitted = new Set(projects.keys());
        const dirs = await readdir(root, { withFileTypes: true }).catch((err) => {
            if (err.code === 'ENOENT')
                return [];
            throw err;
        });
        const buckets = new Set([...projects.values()].map((p) => ('--' + p.path.replace(/^[/\\]/, '').replace(/[/:\\]/g, '-') + '--').toLowerCase()));
        for (const dir of dirs) {
            if (!dir.isDirectory() || (!this.wide && !buckets.has(dir.name.toLowerCase())))
                continue;
            const bucket = join(root, dir.name);
            for (const entry of await readdir(bucket, { withFileTypes: true }).catch(() => [])) {
                if (!entry.isFile() || !entry.name.endsWith('.jsonl'))
                    continue;
                const path = join(bucket, entry.name);
                const file = await open(path, 'r').catch(() => null);
                if (!file)
                    continue;
                try {
                    const st = await file.stat();
                    if (!st.isFile())
                        continue;
                    const head = await slice(file, 0, Math.min(65536, st.size));
                    const entries = this.sdk.parseSessionEntries(head);
                    const h = entries[0];
                    if (h?.type !== 'session' ||
                        typeof h.cwd !== 'string' ||
                        !isAbsolute(h.cwd) ||
                        /^[/\\]{2}/.test(h.cwd))
                        continue;
                    const project = projectOf(resolve(h.cwd));
                    if (!this.wide && !permitted.has(project.id))
                        continue;
                    const tail = st.size > 65536
                        ? this.sdk.parseSessionEntries(await slice(file, Math.max(0, st.size - 32768), Math.min(st.size, 32768)))
                        : [];
                    let first = '', name = '';
                    for (const e of [...entries, ...tail]) {
                        if (e.type === 'session_info' && typeof e.name === 'string')
                            name = e.name;
                        if (!first && e.type === 'message' && e.message?.role === 'user')
                            first = lineOf(e.message)?.text ?? '';
                    }
                    const id = 'pi-' + key(path);
                    records.set(id, {
                        id,
                        file: path,
                        project: project.id,
                        updated: st.mtimeMs,
                        busy: false,
                        title: sessionTitle(name, first || `Pi 会话 · ${entry.name.slice(0, 10)} · ${String(h.id).slice(0, 6)}`),
                    });
                    projects.set(project.id, project);
                }
                catch {
                    /* A running Pi may have a partial last line or move a file while scanning. */
                }
                finally {
                    await file.close();
                }
            }
        }
        this.projects = projects;
        this.records = records;
        this.checked = Date.now();
    }
    async index(force = false) {
        if (force || Date.now() - this.checked > 45000)
            await (this.scanJob ??= this.scan().finally(() => {
                this.scanJob = undefined;
            }));
        return {
            home: this.home.id,
            wide: this.wide,
            projects: [...this.projects.values()],
            sessions: [...this.records.values()]
                .map(({ file: _file, ...summary }) => summary)
                .sort((a, b) => b.updated - a.updated),
        };
    }
    async addFolder(rel) {
        const p = projectOf(await folder(this.home.path, rel));
        this.registered.set(p.id, p);
        await this.scanJob;
        await this.index(true);
        return p;
    }
    async project(id) {
        if (!id || id === this.home.id)
            return this.home;
        if (!this.checked)
            await this.index();
        const p = this.projects.get(id);
        if (!p || (!this.wide && !this.registered.has(id)))
            throw new Fault(404, '工作区不在已授权的 Pi 项目列表中。');
        const actual = await realpath(p.path).catch(() => '');
        if (!actual || key(actual) !== id)
            throw new Fault(404, '项目目录已移动或不可用。');
        return p;
    }
    async record(id, project) {
        if (!this.checked)
            await this.index();
        const r = this.records.get(id);
        if (!r || r.project !== project)
            throw new Fault(404, '找不到这个项目的 Pi 记录。');
        const st = await lstat(r.file).catch(() => null);
        if (!st?.isFile() || norm(await realpath(r.file)) !== norm(r.file))
            throw new Fault(404, '记录文件已移动。');
        return r;
    }
    async view(id, project) {
        const r = await this.record(id, project), file = await open(r.file, 'r');
        try {
            const { size } = await file.stat();
            let truncated = size > 12 * 1024 * 1024;
            const n = truncated ? Math.min(size, 1024 * 1024) : size;
            const entries = this.sdk.parseSessionEntries(await slice(file, size - n, n));
            const branch = !truncated
                ? this.sdk.SessionManager.inMemory(this.projects.get(project).path, undefined, entries).getBranch()
                : entries;
            const messages = [];
            let chars = 0;
            for (let i = branch.length - 1; i >= 0; i--) {
                const e = branch[i];
                if (e.type !== 'message')
                    continue;
                const line = lineOf(e.message);
                if (!line)
                    continue;
                if (line.text.length > 64000) {
                    line.text = line.text.slice(0, 64000) + '\n…';
                    truncated = true;
                }
                messages.push(line);
                chars += line.text.length;
                if (chars >= 512000 || messages.length >= 700) {
                    truncated ||= i > 0;
                    break;
                }
            }
            return { messages: messages.reverse(), truncated };
        }
        finally {
            await file.close();
        }
    }
}
