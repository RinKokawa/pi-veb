import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Fault } from './fault.js';
const fresh = () => ({ revision: 0, names: {}, pinned: [], order: [], folders: [] });
const id = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
const validName = (v) => typeof v === 'string' && v.length <= 100 && !/[\x00-\x1f\x7f]/.test(v);
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter(id))] : []);
/** Private to the primary profile/cwd, whose normal DeskStore lock already serializes processes.
 * Changes are small semantic operations (not last-tab-wins replacement of the entire layout). */
export class ProjectLayoutFile {
    loaded;
    tail = Promise.resolve();
    path;
    constructor(dir) {
        this.path = join(dir, 'project-view.json');
    }
    load() {
        return (this.loaded ??= (async () => {
            const st = await lstat(this.path).catch((e) => {
                if (e.code === 'ENOENT')
                    return null;
                throw e;
            });
            if (!st)
                return fresh();
            if (!st.isFile())
                throw new Fault(422, '项目视图配置不是普通文件。');
            const f = await open(this.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
            try {
                if ((await f.stat()).size > 1024 * 1024)
                    throw Error();
                const v = JSON.parse(await f.readFile('utf8'));
                if (!v || v.version !== 1 || !Number.isSafeInteger(v.revision) || !Array.isArray(v.folders))
                    throw Error();
                return {
                    revision: v.revision,
                    names: Object.fromEntries(Object.entries(v.names ?? {}).filter(([k, n]) => id(k) && validName(n))),
                    pinned: ids(v.pinned),
                    order: ids(v.order),
                    folders: v.folders
                        .filter((s) => typeof s === 'string' && s.length <= 2048)
                        .slice(0, 256),
                };
            }
            catch {
                throw new Fault(422, '项目视图配置无法读取，未覆盖原配置。');
            }
            finally {
                await f.close();
            }
        })());
    }
    async folders() {
        return (await this.load()).folders;
    }
    async view(keys) {
        const s = await this.load(), allowed = new Set(keys);
        return {
            revision: s.revision,
            pinned: s.pinned.filter((k) => allowed.has(k)),
            order: s.order.filter((k) => allowed.has(k)),
            names: Object.fromEntries(Object.entries(s.names).filter(([k]) => allowed.has(k))),
        };
    }
    change(apply) {
        const job = this.tail.then(async () => {
            const s = structuredClone(await this.load());
            apply(s);
            s.revision++;
            const bytes = JSON.stringify({ version: 1, ...s });
            if (Buffer.byteLength(bytes) > 1024 * 1024)
                throw new Fault(413, '项目视图配置过大。');
            const tmp = this.path + '.' + randomUUID() + '.tmp';
            try {
                await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
                await rename(tmp, this.path);
            }
            finally {
                await rm(tmp, { force: true });
            }
            this.loaded = Promise.resolve(s);
        });
        this.tail = job.catch(() => { });
        return job;
    }
    settled() {
        return this.tail;
    }
    addFolder(rel) {
        return this.change((s) => {
            if (!s.folders.includes(rel)) {
                if (s.folders.length >= 256)
                    throw new Fault(400, '已到保存目录数量上限。');
                s.folders.push(rel);
            }
        });
    }
    async update(d, keys) {
        const project = d.project, anchor = d.anchor, name = d.name;
        if (!id(project) || !keys.includes(project))
            throw new Fault(404, '项目不在当前列表中。');
        await this.change((s) => {
            // Snapshot the untouched groups' relative positions alongside an explicit change.
            s.order = [...new Set([...s.order, ...keys])];
            if (d.action === 'rename' && validName(name)) {
                if (name.trim())
                    s.names[project] = name.trim();
                else
                    delete s.names[project];
            }
            else if (d.action === 'pin' && typeof d.pinned === 'boolean') {
                s.pinned = s.pinned.filter((k) => k !== project);
                if (d.pinned)
                    s.pinned.unshift(project);
                s.order = [project, ...s.order.filter((k) => k !== project)];
            }
            else if (d.action === 'move' &&
                id(anchor) &&
                keys.includes(anchor) &&
                anchor !== project &&
                (d.side === 'before' || d.side === 'after')) {
                if (s.pinned.includes(project) !== s.pinned.includes(anchor))
                    throw new Fault(409, '只能在同一置顶分组内移动。');
                const order = [...new Set([...s.order, ...keys])].filter((k) => k !== project);
                order.splice(order.indexOf(anchor) + (d.side === 'after' ? 1 : 0), 0, project);
                s.order = order;
            }
            else
                throw new Fault(400, '无效项目操作。');
        });
        return this.view(keys);
    }
}
