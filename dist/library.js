import { createHash } from 'node:crypto';
import { open, readdir, realpath } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve, relative, sep } from 'node:path';
import { sessionTitle } from './conversation.js';
import { entryLine } from './transcript.js';
import { tailBranch, recordedMeter } from './recorded-meter.js';
import { CatalogMetadata } from './catalog-meta.js';
import { Fault } from './fault.js';
import { folder } from './files.js';
import { deskSessionDir } from './store.js';
import { ProjectLayoutFile } from './project-layout.js';
import { labelCheckouts } from './project-checkouts.js';
const norm = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const key = (p) => createHash('sha256').update(norm(p)).digest('hex').slice(0, 24);
const projectOf = (path) => ({ id: key(path), path, name: basename(path) || path });
const revisionOf = (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
export function transcriptWindow(count, at) {
    const messages = [];
    let chars = 0, truncated = false;
    for (let i = count - 1; i >= 0; i--) {
        let line = at(i);
        if (!line)
            continue;
        if (line.text.length > 64000) {
            line = { ...line, text: line.text.slice(0, 64000) + '\n…' };
            truncated = true;
        }
        messages.push(line);
        chars +=
            line.text.length +
                (line.calls ?? []).reduce((n, c) => n + c.name.length + (c.file?.length ?? 0) + 24, 0);
        if (chars >= 512000 || messages.length >= 700) {
            truncated ||= i > 0;
            break;
        }
    }
    return { messages: messages.reverse(), truncated };
}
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
    profile;
    home;
    projects = new Map();
    records = new Map();
    deskRows = [];
    groupOrder = [];
    viewFile;
    metadata;
    checked = 0;
    registered = new Map();
    scanJob;
    constructor(sdk, cwd, agentDir, wide, profile = 'default') {
        this.sdk = sdk;
        this.agentDir = agentDir;
        this.wide = wide;
        this.profile = profile;
        this.metadata = new CatalogMetadata(agentDir, wide);
        this.home = projectOf(cwd);
        this.viewFile = new ProjectLayoutFile(deskSessionDir(cwd, agentDir, profile));
    }
    // Summaries only: never get another workspace's writer lock to populate the rail.
    async scan() {
        await this.metadata.refresh();
        const files = new Set();
        const relatives = new Map();
        const root = join(this.agentDir, 'sessions');
        const saved = new Map();
        for (const path of await this.viewFile.folders()) {
            const p = await folder(this.home.path, path)
                .then(projectOf)
                .catch(() => null);
            if (p)
                saved.set(p.id, p); // Revalidate stored relative paths, never restore an authority by ID alone.
        }
        const projects = new Map(saved).set(this.home.id, { ...this.home }), records = new Map();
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
                    const meta = await this.metadata.read(file, path, (cwd) => this.wide || permitted.has(key(cwd)));
                    if (!meta)
                        continue;
                    const { h, name, first, updated } = meta;
                    const project = projectOf(resolve(h.cwd));
                    if (!this.wide && !permitted.has(project.id))
                        continue;
                    const id = 'pi-' + key(path);
                    files.add(path);
                    if (meta.relative)
                        relatives.set(id, meta.relative);
                    records.set(id, {
                        id,
                        created: h.timestamp,
                        archivedAt: this.metadata.archived(h.id),
                        file: path,
                        nativeId: h.id,
                        project: project.id,
                        updated,
                        busy: false,
                        untitled: !name?.trim() && !first?.trim(),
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
        const deskRows = [];
        for (const p of projects.values()) {
            const dir = deskSessionDir(p.path, this.agentDir, this.profile);
            if (norm(await realpath(dir).catch(() => '')) !== norm(dir))
                continue;
            for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
                if (!entry.isFile() || !entry.name.endsWith('.jsonl'))
                    continue;
                const file = await open(join(dir, entry.name), 'r').catch(() => null);
                if (!file)
                    continue;
                try {
                    const path = join(dir, entry.name);
                    const m = await this.metadata.read(file, path, (cwd) => key(cwd) === p.id);
                    files.add(path);
                    if (m && key(m.h.cwd) === p.id)
                        deskRows.push({
                            id: m.h.id,
                            project: p.id,
                            title: sessionTitle(m.name, m.first),
                            untitled: !m.name?.trim() && !m.first?.trim(),
                            updated: m.updated,
                            busy: false,
                        });
                }
                catch {
                    /* Moved or incomplete session. */
                }
                finally {
                    await file.close();
                }
            }
        }
        this.metadata.prune(files);
        const byNative = new Map([...records.values()].map((r) => [r.project + ':' + r.nativeId, r]));
        for (const [id, relation] of relatives) {
            const r = records.get(id), parent = byNative.get(r.project + ':' + relation.parent);
            if (parent && parent !== r) {
                r.parentId = parent.id;
                r.familyKind = relation.kind;
            }
        }
        await labelCheckouts([...projects.values()]);
        const latest = new Map();
        for (const row of [...records.values(), ...deskRows]) {
            const g = projects.get(row.project)?.group ?? row.project;
            latest.set(g, Math.max(latest.get(g) ?? 0, row.updated));
        }
        const keys = [...new Set([...projects.values()].map((p) => p.group ?? p.id))].sort((a, b) => (latest.get(b) ?? 0) - (latest.get(a) ?? 0) || a.localeCompare(b));
        const old = new Set(this.groupOrder), keep = new Set(keys);
        this.groupOrder = [...keys.filter((k) => !old.has(k)), ...this.groupOrder.filter((k) => keep.has(k))];
        this.registered = saved;
        this.deskRows = deskRows;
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
            deskSessions: this.deskRows,
            layout: await this.layout(),
            sessions: [...this.records.values()]
                .map(({ file: _file, ...summary }) => summary)
                .sort((a, b) => b.updated - a.updated),
        };
    }
    async layout() {
        const v = await this.viewFile.view(this.groupOrder);
        return { ...v, order: [...new Set([...v.order, ...this.groupOrder])] };
    }
    async arrange(d) {
        await this.index();
        await this.viewFile.update(d, this.groupOrder);
        return this.layout();
    }
    settled() {
        return this.viewFile.settled();
    }
    async addFolder(rel) {
        const p = projectOf(await folder(this.home.path, rel));
        if (p.id !== this.home.id)
            await this.viewFile.addFolder(relative(this.home.path, p.path).split(sep).join('/'));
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
    // The index is a discovery cache, not authority to write a path. Recheck both the
    // physical file and its header on use, before handing a filename to a persistent SDK manager.
    async inspect(id, project, use) {
        if (!this.checked)
            await this.index();
        const r = this.records.get(id);
        if (!r || r.project !== project)
            throw new Fault(404, '找不到这个项目的 Pi 记录。');
        const actual = await realpath(r.file).catch(() => '');
        if (!actual || norm(actual) !== norm(r.file))
            throw new Fault(404, '记录文件已移动。');
        const file = await open(actual, 'r').catch(() => null);
        if (!file)
            throw new Fault(404, '无法打开 Pi 记录。');
        try {
            const st = await file.stat({ bigint: true }), size = Number(st.size);
            if (!st.isFile() || !size)
                throw new Fault(404, '记录文件已移动或为空。');
            const head = await slice(file, 0, Math.min(65536, size));
            const h = this.sdk.parseSessionEntries(head.split('\n', 1)[0])[0];
            if (h?.type !== 'session' ||
                h.id !== r.nativeId ||
                typeof h.cwd !== 'string' ||
                !isAbsolute(h.cwd) ||
                /^[/\\]{2}/.test(h.cwd) ||
                key(h.cwd) !== project)
                throw new Fault(409, 'Pi 会话标识或工作目录已变化，请刷新会话列表。');
            const complete = (size <= 65536 ? head.slice(-1) : await slice(file, size - 1, 1)) === '\n';
            const stamp = revisionOf(st);
            const revision = createHash('sha256').update(r.nativeId).update('\0').update(stamp).digest('base64url');
            const readOnlyReason = size > 64 * 1024 * 1024
                ? '此记录超过 64 MiB，请在 Pi 终端继续。'
                : !complete
                    ? '文件末行尚未写完，请等终端保存后刷新。'
                    : h.version !== 3 || st.nlink !== 1n
                        ? '此记录的格式或链接不支持原位写入，请使用 Pi 终端。'
                        : undefined;
            const value = await use({ ...r, size, revision, readOnlyReason, complete }, file);
            if (revisionOf(await file.stat({ bigint: true })) !== stamp)
                throw new Fault(409, 'Pi 记录正在变化，请等另一端完成后刷新。');
            return value;
        }
        finally {
            await file.close();
        }
    }
    record(id, project) {
        return this.inspect(id, project, async (r) => r);
    }
    // For read-only SDK inspectors. An in-memory manager cannot repair, migrate or append to the source.
    memory(id, project) {
        return this.inspect(id, project, async (r, file) => {
            if (r.readOnlyReason)
                throw new Fault(409, r.readOnlyReason);
            const entries = this.sdk.parseSessionEntries(await slice(file, 0, r.size));
            return this.sdk.SessionManager.inMemory(this.projects.get(project).path, undefined, entries);
        });
    }
    // Cache only a few bounded public projections; identity, scope and the file revision are checked on every read.
    previews = new Map();
    async view(id, project) {
        const detail = await this.inspect(id, project, async (r, file) => {
            const hit = this.previews.get(id);
            if (hit?.revision === r.revision)
                return hit;
            const tail = r.size > 32 * 1024 * 1024;
            const n = tail ? 1024 * 1024 : r.size;
            const entries = this.sdk.parseSessionEntries(await slice(file, r.size - n, n));
            const manager = tail
                ? null
                : this.sdk.SessionManager.inMemory(this.projects.get(project).path, undefined, entries);
            const branch = manager?.getBranch() ?? tailBranch(entries);
            const cwd = this.projects.get(project).path;
            const window = transcriptWindow(branch.length, (i) => entryLine(branch[i], cwd));
            const meter = recordedMeter(branch);
            const meta = await this.metadata.read(file, r.file, (c) => key(c) === project);
            return {
                id,
                nativeId: r.nativeId,
                title: meta ? sessionTitle(meta.name, meta.first || r.title) : r.title,
                untitled: meta ? !meta.name?.trim() && !meta.first?.trim() && r.untitled : r.untitled,
                updated: meta?.updated ?? r.updated,
                busy: false,
                model: meter.model ?? meta?.model ?? null,
                thinking: meter.thinking || meta?.thinking || '',
                meter: tail ? undefined : meter,
                fragment: tail,
                partial: '',
                error: null,
                revision: r.revision,
                readOnlyReason: r.readOnlyReason,
                ...window,
                truncated: tail || window.truncated,
            };
        });
        if (!this.previews.has(id) && this.previews.size >= 4)
            this.previews.delete(this.previews.keys().next().value);
        this.previews.set(id, detail);
        const row = this.records.get(id);
        if (row?.nativeId === detail.nativeId && row.project === project) {
            row.title = detail.title;
            row.untitled = detail.untitled;
            row.updated = detail.updated;
        }
        return detail;
    }
}
