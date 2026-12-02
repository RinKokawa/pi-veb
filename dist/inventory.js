import { createHash } from 'node:crypto';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { constants } from 'node:fs';
import { Fault } from './fault.js';
export function modelCard(m) {
    return {
        key: `${m.provider}/${m.id}`,
        label: m.name || m.id,
        provider: m.provider,
        context: m.contextWindow,
        output: m.maxTokens,
        reasoning: m.reasoning,
        images: m.input.includes('image'),
    };
}
const digest = (v) => createHash('sha256').update(v).digest('hex').slice(0, 24);
const same = (a, b) => relative(a, b) === '';
async function plain(path, dir = false) {
    try {
        const s = await lstat(path);
        return (dir ? s.isDirectory() : s.isFile()) && same(await realpath(path), resolve(path));
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return false;
        throw e;
    }
}
async function bounded(path, limit) {
    if (!(await plain(path)))
        throw new Fault(404, '配置文件不存在或是链接。');
    const f = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
        const s = await f.stat();
        if (!s.isFile() || s.size > limit)
            throw new Fault(413, '配置文件超过预览限制。');
        const bytes = Buffer.alloc(s.size);
        let n = 0;
        while (n < bytes.length) {
            const r = await f.read(bytes, n, bytes.length - n, n);
            if (!r.bytesRead)
                break;
            n += r.bytesRead;
        }
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n));
    }
    finally {
        await f.close();
    }
}
const object = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
// Names with actual models in models.json are custom provider groups; overrides alone aren't.
// Never return credentials, request headers, endpoints or the parsed config itself.
export async function customModelGroups(agentDir) {
    try {
        const data = object(JSON.parse(await bounded(join(agentDir, 'models.json'), 2 * 1024 * 1024)));
        return new Set(Object.entries(object(data.providers))
            .filter(([, v]) => {
            const models = object(v).models;
            return Array.isArray(models) && models.length > 0;
        })
            .map(([id]) => id));
    }
    catch {
        return new Set();
    }
}
// Reading one declarative filter is not a grant to load any other project setting or resource.
export async function projectModelPatterns(cwd) {
    try {
        const { enabledModels } = object(JSON.parse(await bounded(join(cwd, '.pi', 'settings.json'), 512 * 1024)));
        if (Array.isArray(enabledModels) &&
            enabledModels.length <= 2048 &&
            enabledModels.every((p) => typeof p === 'string' && p.length <= 1024))
            return enabledModels;
    }
    catch {
        /* Absent, linked or malformed project file: use Pi's normal untrusted settings. */
    }
}
function markdownDoc(text) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    const field = (key) => m?.[1]
        .split(/\r?\n/)
        .find((x) => x.startsWith(key + ':'))
        ?.slice(key.length + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .slice(0, 320) || '';
    return { name: field('name'), description: field('description'), body: m ? text.slice(m[0].length) : text };
}
// Fixed inputs only. No config is imported, interpolated or executed. Never send raw JSON,
// package URLs, env, headers, command arguments or credential values to a browser.
export async function inventory(kind, cwd, agentDir, detail) {
    const items = [], warnings = [];
    let selected;
    const scopes = [
        { scope: '全局', base: agentDir },
        { scope: '项目', base: join(cwd, '.pi') },
    ];
    let visited = 0;
    const seen = new Set();
    for (const { scope, base } of scopes) {
        const prefix = scope === '项目' ? '.pi/' : 'Pi 配置/';
        if (kind === 'skills' || kind === 'agents') {
            const dirs = [join(base, kind)];
            if (kind === 'skills' && scope === '项目')
                dirs.push(join(cwd, '.agents', 'skills'));
            if (kind === 'skills' && scope === '全局' && same(agentDir, join(homedir(), '.pi', 'agent')))
                dirs.push(join(homedir(), '.agents', 'skills'));
            for (const root of dirs) {
                const todo = [root];
                while (todo.length && visited < 300 && items.length < 400) {
                    const d = todo.shift();
                    visited++;
                    if (!(await plain(d, true)))
                        continue;
                    const h = await opendir(d);
                    let counted = 0;
                    for await (const e of h) {
                        if (++counted > 500 || items.length >= 400)
                            break;
                        if (e.name.startsWith('.') || e.isSymbolicLink() || e.name === 'node_modules')
                            continue;
                        const file = join(d, e.name);
                        if (e.isDirectory() &&
                            kind === 'skills' &&
                            todo.length < 300 &&
                            relative(root, file).split(sep).length <= 5) {
                            todo.push(file);
                            continue;
                        }
                        if (!e.isFile() ||
                            !e.name.toLowerCase().endsWith('.md') ||
                            (d !== root && e.name.toLowerCase() !== 'skill.md') ||
                            seen.has(file))
                            continue;
                        seen.add(file);
                        const id = digest(file);
                        if (detail && id !== detail)
                            continue;
                        try {
                            const doc = markdownDoc(await bounded(file, 256 * 1024));
                            items.push({
                                id,
                                name: doc.name || (e.name.toLowerCase() === 'skill.md' ? basename(d) : e.name.slice(0, -3)),
                                description: doc.description,
                                scope,
                                source: scope === '项目'
                                    ? relative(cwd, file)
                                    : relative(homedir(), file).startsWith('..')
                                        ? kind + '/' + relative(root, file)
                                        : '~/' + relative(homedir(), file),
                                readable: true,
                            });
                            if (detail === id)
                                selected = doc.body;
                        }
                        catch {
                            warnings.push('一份 Markdown 定义不可读取或超过 256 KiB。');
                        }
                    }
                }
            }
        }
        else {
            const name = kind === 'mcp' ? 'mcp.json' : 'settings.json', file = join(base, name);
            if (!(await plain(file)))
                continue;
            try {
                const data = object(JSON.parse(await bounded(file, 512 * 1024)));
                if (kind === 'mcp')
                    for (const [n, v] of Object.entries(object(data.mcpServers)).slice(0, 300)) {
                        const c = object(v);
                        items.push({
                            id: digest(file + '\0' + n),
                            name: n.slice(0, 160),
                            scope,
                            source: prefix + name,
                            description: `${typeof c.url === 'string' ? 'HTTP' : '标准输入输出'} · ${c.enabled === false ? '配置已停用' : '已配置'}；Desk 未连接此服务器。`,
                        });
                    }
                else if (Array.isArray(data.packages))
                    for (const [i, v] of data.packages.slice(0, 300).entries()) {
                        const src = typeof v === 'string' ? v : object(v).source;
                        if (typeof src !== 'string')
                            continue;
                        const npm = /^npm:((?:@[\w.-]+\/)?[\w.-]+)(?:@[^/]*)?$/.exec(src);
                        const label = npm?.[1] || /^git:(?:github\.com\/)?[\w.-]+\/([\w.-]+?)(?:\.git)?(?:@[^/]*)?$/.exec(src)?.[1];
                        items.push({
                            id: digest(file + '\0' + i),
                            name: label && /^[\w@./-]{1,120}$/.test(label) ? label : '本地或远程软件包',
                            scope,
                            source: prefix + 'settings.json · packages',
                            description: 'Pi 软件包声明。Desk 不加载其中的扩展代码。',
                        });
                    }
            }
            catch {
                warnings.push(`${prefix}${name} 无法解析或超过 512 KiB。`);
            }
        }
    }
    if (visited >= 300 || items.length >= 400)
        warnings.push('达到目录索引上限，仅显示部分条目。');
    if (detail && selected === undefined)
        throw new Fault(404, '未找到可预览的定义。');
    return { items, warnings: [...new Set(warnings)], ...(detail ? { text: selected } : {}) };
}
