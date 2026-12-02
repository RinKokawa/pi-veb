import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative } from 'node:path';
import { projectToolMode } from './project-tools.js';
import { DeskStore } from './store.js';
import { errorText, Fault } from './fault.js';
import { PiLibrary } from './library.js';
import { NativeHandoff } from './native.js';
import { listFiles, previewFile, searchFiles, fileBytes, addFileEntry } from './files.js';
import { inventory } from './inventory.js';
import { imagesOf } from './images.js';
import { deskPort } from './port.js';
import { changes, diff } from './git-view.js';
const limit = 128 * 1024;
const headers = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; worker-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};
function json(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
}
async function body(req, max = limit) {
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
        throw new Fault(415, 'Expected application/json.');
    if (Number(req.headers['content-length']) > max)
        throw new Fault(413, 'Message too large.');
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > max) {
            req.resume();
            throw new Fault(413, 'Message too large.');
        }
        chunks.push(chunk);
    }
    try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (data && typeof data === 'object' && !Array.isArray(data))
            return data;
    }
    catch {
        /* Return one predictable client error. */
    }
    throw new Fault(400, 'Expected a JSON object.');
}
function text(value, max) {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
        throw new Fault(400, `Expected 1–${max} characters.`);
    return value.trim();
}
async function loadAssets() {
    const root = new URL('./public/', import.meta.url);
    const names = [
        'index.html',
        'favicon.svg',
        'third-party.txt',
        ...(await readdir(new URL('assets/', root))).map((f) => `assets/${f}`),
    ];
    const types = {
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain',
    };
    const files = new Map();
    for (const f of names) {
        const type = types[extname(f)];
        if (type)
            files.set(f === 'index.html' ? '/' : `/${f}`, { type, bytes: await readFile(new URL(f, root)) });
    }
    return files;
}
function drain(server) {
    const closed = new Promise((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    return closed;
}
function starting(_req, res) {
    res.writeHead(503, { 'Cache-Control': 'no-store', Connection: 'close' });
    res.end();
}
async function bindLoopback(port) {
    const server = createServer(starting);
    try {
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(port, '127.0.0.1', () => {
                server.off('error', reject);
                resolve();
            });
        });
    }
    catch (err) {
        if (err.code === 'EADDRINUSE') {
            throw new Error(`127.0.0.1:${port} 已被占用。Desk 没有切换端口或关闭其他服务。请使用已有实例，或显式指定另一个端口。`, { cause: err });
        }
        throw err;
    }
    const address = server.address();
    if (!address || typeof address === 'string') {
        await drain(server);
        throw new Error('No loopback port assigned.');
    }
    return { server, host: `127.0.0.1:${address.port}` };
}
export async function startDesk(options) {
    const port = deskPort(options.port, process.env.PI_VUE_DESK_PORT);
    const files = await loadAssets();
    // Native ESM in the CLI resolves its npm peer; a managed Pi install instead
    // passes the host-mapped SDK from the extension entrypoint (no physical peer).
    const sdk = options.sdk ?? (await import('@earendil-works/pi-coding-agent'));
    const agentDir = options.agentDir ?? sdk.getAgentDir();
    // Claim the actual socket before touching the profile: even a second launch in the
    // same workspace reports the occupied port, with no probe/bind race or fallback.
    const { server, host } = await bindLoopback(port);
    let modeFor;
    async function openStore(cwd) {
        const mode = await modeFor(cwd);
        const s = await DeskStore.start(sdk, cwd, mode, agentDir, options.profile);
        try {
            if (relative(cwd, s.cwd) !== '' || (await modeFor(s.cwd)) !== mode)
                throw new Fault(409, '工作目录在打开期间发生了变化。');
            return s;
        }
        catch (e) {
            await s.close();
            throw e;
        }
    }
    let primary;
    try {
        modeFor = await projectToolMode(options.mode ?? 'read-only', options.codingProjects);
        primary = await openStore(await realpath(options.cwd));
    }
    catch (e) {
        await drain(server);
        throw e;
    }
    const library = new PiLibrary(sdk, primary.cwd, agentDir, options.piProjects === true, options.profile);
    const stores = new Map([[library.home.id, Promise.resolve(primary)]]);
    const readyStores = new Map([[library.home.id, primary]]);
    const handoffs = new Map();
    let stopping = false;
    const token = randomBytes(32).toString('base64url');
    const expected = Buffer.from(`Bearer ${token}`);
    server.off('request', starting);
    server.on('request', (req, res) => {
        for (const [key, value] of Object.entries(headers))
            res.setHeader(key, value);
        void handle(req, res).catch((err) => {
            if (res.destroyed || res.headersSent) {
                res.destroy();
                return;
            }
            json(res, err instanceof Fault ? err.status : 500, {
                error: err instanceof Fault ? err.message : 'Desk could not complete the request.',
            });
            if (!(err instanceof Fault))
                console.error('Pi Veb:', errorText(err));
        });
    });
    async function handle(req, res) {
        const origin = `http://${host}`;
        if (req.headers.host !== host || (req.headers.origin !== undefined && req.headers.origin !== origin))
            throw new Fault(403, 'Local Desk requests only.');
        const url = new URL(req.url ?? '/', origin), path = url.pathname;
        if (!path.startsWith('/api/')) {
            const asset = files.get(path);
            if (req.method !== 'GET' || !asset)
                throw new Fault(404, 'Not found.');
            res.writeHead(200, { 'Content-Type': `${asset.type}; charset=utf-8` });
            return res.end(asset.bytes);
        }
        const auth = Buffer.from(req.headers.authorization ?? '');
        if (auth.length !== expected.length || !timingSafeEqual(auth, expected))
            throw new Fault(401, '请用启动 Desk 时给出的完整链接重新打开。');
        if (path === '/api/library' && req.method === 'GET') {
            const index = await library.index(url.searchParams.get('refresh') === '1');
            for (const row of index.sessions)
                row.busy = handoffs.get(row.id)?.busy ?? false;
            const known = new Set(index.projects.map((p) => p.id));
            const active = [...readyStores]
                .filter(([id]) => known.has(id))
                .map(([project, s]) => ({ project, rows: s.catalog().sessions }));
            const replaced = new Set(active.map((x) => x.project));
            index.deskSessions = [
                ...index.deskSessions.filter((r) => !replaced.has(r.project)),
                ...active.flatMap(({ project, rows }) => rows.map((r) => ({ ...r, project }))),
            ];
            return json(res, 200, index);
        }
        if (path === '/api/projects/layout' && req.method === 'PATCH') {
            if (stopping)
                throw new Fault(503, 'Desk 正在关闭。');
            return json(res, 200, await library.arrange(await body(req)));
        }
        if (path === '/api/projects' && req.method === 'POST') {
            const data = await body(req);
            return json(res, 200, await library.addFolder(text(data.folder, 2048)));
        }
        if (path === '/api/projects/browse' && req.method === 'GET')
            return json(res, 200, (await listFiles(primary.cwd, url.searchParams.get('path') ?? '')).filter((x) => x.directory));
        const project = await library.project(String(req.headers['x-desk-project'] ?? ''));
        const mode = await modeFor(project.path);
        if (path === '/api/files/entries' && req.method === 'POST') {
            if (mode !== 'coding')
                throw new Fault(403, '当前项目只读，不能写入文件。');
            const d = await body(req, 5700000);
            if (typeof d.dir !== 'string' ||
                !['folder', 'upload'].includes(String(d.kind)) ||
                (d.kind === 'upload' && typeof d.data !== 'string'))
                throw new Fault(400, '无效文件操作。');
            // A slow upload may outlast the directory we checked at the start of the request.
            if ((await modeFor(project.path)) !== 'coding')
                throw new Fault(403, '当前项目只读，不能写入文件。');
            return json(res, 201, await addFileEntry(project.path, d.dir, d.name, d.kind === 'folder' ? undefined : d.data));
        }
        if (req.method === 'GET') {
            const rel = url.searchParams.get('path') ?? '';
            if (path === '/api/files/content') {
                const bytes = await fileBytes(project.path, rel);
                res.writeHead(200, {
                    'Content-Type': 'application/octet-stream',
                    'Content-Disposition': 'attachment',
                    'Content-Length': bytes.length,
                });
                return res.end(bytes);
            }
            if (path === '/api/diagnostics')
                return json(res, 200, {
                    uptime: Math.floor(process.uptime()),
                    memory: process.memoryUsage().rss,
                    node: process.version,
                    platform: process.platform,
                    projects: stores.size,
                    openProjects: [...readyStores.keys()],
                    busy: [...readyStores.values()].reduce((n, s) => n + s.catalog().sessions.filter((r) => r.busy).length, 0) + [...handoffs.values()].filter((h) => h.busy).length,
                    mode,
                });
            const cfg = /^\/api\/config\/(skills|agents|plugins|mcp)(?:\/([a-f0-9]{24}))?$/.exec(path);
            if (cfg) {
                const v = await inventory(cfg[1], project.path, agentDir, cfg[2]);
                return json(res, 200, cfg[2] ? { text: v.text } : v);
            }
            if (path === '/api/git/changes')
                return json(res, 200, await changes(project.path));
            if (path === '/api/git/diff')
                return json(res, 200, await diff(project.path, rel));
            if (path === '/api/files')
                return json(res, 200, await listFiles(project.path, rel));
            if (path === '/api/files/search')
                return json(res, 200, await searchFiles(project.path, url.searchParams.get('q') ?? ''));
            if (path === '/api/files/preview')
                return json(res, 200, await previewFile(project.path, rel));
            const native = /^\/api\/native\/(pi-[a-f0-9]{24})$/.exec(path);
            if (native)
                return json(res, 200, await library.view(native[1], project.id));
        }
        if (stopping)
            throw new Fault(503, 'Desk 正在关闭。');
        let opening = stores.get(project.id);
        if (!opening) {
            opening = openStore(project.path)
                .then((s) => {
                readyStores.set(project.id, s);
                return s;
            })
                .catch((err) => {
                stores.delete(project.id);
                throw new Fault(409, errorText(err));
            });
            stores.set(project.id, opening);
        }
        const store = await opening;
        if (store.mode !== mode)
            throw new Fault(409, '项目权限已变化，请重新打开。');
        if (path === '/api/models' && req.method === 'GET')
            return json(res, 200, await store.models.list(url.searchParams.get('refresh') === '1'));
        if (path === '/api/models/preferences' && req.method === 'PATCH') {
            const data = await body(req, 512 * 1024);
            if (stopping)
                throw new Fault(503, 'Desk 正在关闭。');
            if ((await modeFor(store.cwd)) !== store.mode)
                throw new Fault(409, '项目权限已变化，请重新打开。');
            return json(res, 200, await store.models.save(data));
        }
        if (path === '/api/models/quota' && req.method === 'POST') {
            const data = await body(req);
            return json(res, 200, await store.models.quota(data.provider));
        }
        if (path === '/api/skills' && req.method === 'GET')
            return json(res, 200, (await inventory('skills', project.path, agentDir)).items.map(({ name, description }) => ({
                name,
                description,
            })));
        if (path === '/api/sessions') {
            if (req.method === 'GET')
                return json(res, 200, store.catalog());
            if (req.method === 'POST') {
                const { from, through } = await body(req);
                if (from === undefined)
                    return json(res, 201, await store.create());
                if (typeof from !== 'string')
                    throw new Fault(400, '无效会话。');
                if (!from.startsWith('pi-'))
                    return json(res, 201, await store.forkDesk(from, through));
                const r = await library.record(from, project.id);
                if (through !== undefined)
                    throw new Fault(400, '原生记录只支持创建整场副本。');
                if (!r.complete || handoffs.get(from)?.busy)
                    throw new Fault(409, '请等待会话保存完毕再创建副本。');
                return json(res, 201, await store.fork(r.file, r.title));
            }
        }
        const route = /^\/api\/sessions\/([\w-]+)(?:\/(events|messages|stop|controls|info|system|compact|history|navigate|suggest-title))?$/.exec(path);
        if (!route)
            throw new Fault(404, 'Not found.');
        const [, id, action] = route;
        let native;
        if (id.startsWith('pi-')) {
            native = handoffs.get(id);
            if (native && native.project !== project.id)
                throw new Fault(404, '找不到这个项目的 Pi 记录。');
            if (!native) {
                const r = await library.record(id, project.id);
                if (stopping)
                    throw new Fault(503, 'Desk 正在关闭。');
                native = handoffs.get(id) ?? new NativeHandoff(library, store, r, agentDir);
                handoffs.set(id, native);
            }
        }
        const read = (fn) => native ? native.read(fn) : store.open(id).then(fn);
        const write = async (revision, fn, early = false) => {
            if (stopping)
                throw new Fault(503, 'Desk 正在关闭。');
            if ((await modeFor(store.cwd)) !== store.mode)
                throw new Fault(409, '项目权限已变化，请重新打开。');
            return native ? native.write(revision, fn, early) : store.open(id).then(fn);
        };
        if (action === 'history' && req.method === 'GET')
            return json(res, 200, await read((c) => c.history()));
        if (action === 'navigate' && req.method === 'POST') {
            const d = await body(req);
            if (native)
                throw new Fault(409, '要编辑原会话的历史分支，请先创建独立副本。');
            return json(res, 200, await write(d.revision, (c) => c.navigate(d.entry, d.leaf)));
        }
        if (action === 'suggest-title' && req.method === 'POST') {
            const d = await body(req);
            return json(res, 200, await write(d.revision, (c) => c.suggestTitle()));
        }
        if (!action && req.method === 'PATCH') {
            const d = await body(req), title = text(d.title, 160);
            return json(res, 200, await write(d.revision, (c) => {
                c.rename(title);
                return c.summary();
            }));
        }
        if (!action && req.method === 'GET')
            return json(res, 200, native ? await native.snapshot() : await read((c) => c.snapshot()));
        if (action === 'controls' && req.method === 'GET')
            return json(res, 200, await read((c) => c.controls()));
        if (action === 'controls' && req.method === 'PATCH') {
            const { kind, value, revision } = await body(req);
            if (native && kind === 'tools')
                await native.selectTools(revision, value);
            else
                await write(revision, (c) => c.configure(kind, value));
            return json(res, 200, { ok: true });
        }
        if (action === 'system' && req.method === 'GET')
            return json(res, 200, { text: await read((c) => c.system()) });
        if (action === 'info' && req.method === 'GET')
            return json(res, 200, await read((c) => c.info()));
        if (action === 'compact' && req.method === 'POST') {
            const d = await body(req);
            await write(d.revision, (c) => c.compact());
            return json(res, 200, { ok: true });
        }
        if (action === 'messages' && req.method === 'POST') {
            const data = await body(req, 3 * 1024 * 1024);
            const message = text(data.text, 32000), images = imagesOf(data.images);
            await write(data.revision, (c) => c.send(message, images), true);
            return json(res, 202, { ok: true });
        }
        if (action === 'stop' && req.method === 'POST') {
            await body(req);
            if (native)
                await native.stop();
            else
                await read((c) => c.stop());
            return json(res, 200, { ok: true });
        }
        if (action === 'events' && req.method === 'GET') {
            if (res.destroyed)
                return;
            const send = (event) => {
                if (res.destroyed)
                    return;
                if (!res.headersSent)
                    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
                if (res.writableLength > 1024 * 1024) {
                    res.destroy();
                    return;
                } // slow tab can reconnect to a fresh snapshot
                res.write(JSON.stringify(event) + '\n');
            };
            const off = native ? await native.listen(send) : (await store.open(id)).listen(send);
            if (res.destroyed)
                off();
            else
                res.once('close', off);
            return;
        }
        throw new Fault(405, 'Method not allowed.');
    }
    let closed;
    const shutdown = async () => {
        stopping = true;
        await Promise.all([
            drain(server),
            (async () => {
                await library.settled();
                await Promise.allSettled(Array.from(handoffs.values(), (h) => h.stop()));
                await Promise.allSettled(Array.from(stores.values(), async (s) => (await s).close()));
            })(),
        ]);
    };
    return { url: `http://${host}/#key=${token}`, close: () => (closed ??= shutdown()) };
}
