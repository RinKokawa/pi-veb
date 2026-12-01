import { lstat, open, readdir, realpath, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Fault } from './fault.js';
const skip = (name) => name.startsWith('.') ||
    ['node_modules', '__pycache__'].includes(name) ||
    /^(?:id_(?:rsa|ed25519|ecdsa)|credentials(?:\.json)?|auth\.json)$|\.(?:pem|pfx|key)$/i.test(name);
export const visibleName = (name) => !!name &&
    !skip(name) &&
    !/[/<>:"\\|?*\x00-\x1f]|[ .]$/u.test(name) &&
    !/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(name);
async function inside(root, value) {
    const parts = value === '' ? [] : value.split('/');
    if (value.length > 2048 || parts.some((p) => !visibleName(p)))
        throw new Fault(400, '只能读取项目内的普通文件。');
    const target = join(root, ...parts), actual = await realpath(target).catch(() => '');
    if (!actual)
        throw new Fault(404, '路径不存在。');
    const rel = relative(root, actual);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || relative(actual, target) !== '')
        throw new Fault(403, '不跟随链接或访问项目以外的路径。');
    return actual;
}
export async function folder(root, path) {
    const dir = await inside(root, path);
    if (!(await lstat(dir)).isDirectory())
        throw new Fault(400, '不是目录。');
    return dir;
}
export async function listFiles(root, path) {
    const dir = await folder(root, path);
    return (await readdir(dir, { withFileTypes: true }))
        .filter((e) => visibleName(e.name) && (e.isFile() || e.isDirectory()))
        .map((e) => ({ name: e.name, directory: e.isDirectory(), path: path ? `${path}/${e.name}` : e.name }))
        .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
        .slice(0, 500);
}
export async function searchFiles(root, q) {
    const found = [], dirs = [''];
    let scanned = 0;
    const needle = q.toLowerCase().slice(0, 160);
    while (dirs.length && scanned++ < 100 && found.length < 60) {
        const dir = dirs.shift();
        for (const item of await listFiles(root, dir).catch(() => [])) {
            if (item.directory) {
                if (dirs.length < 200)
                    dirs.push(item.path);
            }
            else if (item.path.toLowerCase().includes(needle)) {
                found.push(item);
                if (found.length === 60)
                    break;
            }
        }
    }
    return found;
}
export async function fileBytes(root, path) {
    const target = await inside(root, path);
    if (!(await lstat(target)).isFile())
        throw new Fault(415, '仅可下载普通文件。');
    const fd = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
        const s = await fd.stat();
        if (!s.isFile() || s.size > 16 * 1024 * 1024)
            throw new Fault(413, '文件超过 16 MiB，不能在网页中打开。');
        const b = Buffer.alloc(s.size);
        let n = 0;
        while (n < b.length) {
            const r = await fd.read(b, n, b.length - n, n);
            if (!r.bytesRead)
                break;
            n += r.bytesRead;
        }
        return b.subarray(0, n);
    }
    finally {
        await fd.close();
    }
}
export async function addFileEntry(root, dir, name, data) {
    if (typeof name !== 'string' || name.length > 160 || !visibleName(name))
        throw new Fault(400, '文件名无效。');
    const parent = await folder(root, dir);
    const dest = join(parent, name);
    try {
        if (data === undefined)
            await mkdir(dest, { mode: 0o700 });
        else {
            if (typeof data !== 'string' ||
                data.length > 5600000 ||
                data.length % 4 !== 0 ||
                /[^a-zA-Z0-9+/=]/.test(data))
                throw new Fault(400, '上传内容无效。');
            const bytes = Buffer.from(data, 'base64');
            if (bytes.toString('base64') !== data)
                throw new Fault(400, '上传编码无效。');
            if (bytes.length > 4 * 1024 * 1024)
                throw new Fault(413, '单个文件最多 4 MiB。');
            const fd = await open(dest, 'wx', 0o600);
            try {
                await fd.writeFile(bytes);
            }
            finally {
                await fd.close();
            }
        }
    }
    catch (e) {
        if (e.code === 'EEXIST')
            throw new Fault(409, '同名文件或文件夹已存在，不会覆盖。');
        throw e;
    }
    return { path: dir ? dir + '/' + name : name };
}
export async function previewFile(root, path) {
    const target = await inside(root, path);
    if (!(await lstat(target)).isFile())
        throw new Fault(415, '仅支持普通文本文件。');
    const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
        const { size } = await file.stat();
        const buffer = Buffer.alloc(Math.min(size, 196608));
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
        const bytes = buffer.subarray(0, bytesRead);
        if (bytes.includes(0))
            throw new Fault(415, '此文件不是可预览的 UTF-8 文本。');
        let text;
        try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytesRead < size });
        }
        catch {
            throw new Fault(415, '此文件不是可预览的 UTF-8 文本。');
        }
        return { path, text, bytes: size, truncated: bytesRead < size };
    }
    finally {
        await file.close();
    }
}
