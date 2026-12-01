import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Fault } from './fault.js';
import type { FileItem, FileView } from './protocol.js';

const skip = (name: string) =>
  name.startsWith('.') ||
  ['node_modules', '__pycache__'].includes(name) ||
  /^(?:id_(?:rsa|ed25519|ecdsa)|credentials(?:\.json)?|auth\.json)$|\.(?:pem|pfx|key)$/i.test(name);
export const visibleName = (name: string) => !!name && !skip(name) && !/[:\\\x00-\x1f]/u.test(name);
async function inside(root: string, value: string) {
  const parts = value === '' ? [] : value.split('/');
  if (value.length > 2048 || parts.some((p) => !p || skip(p) || /[:\\\x00-\x1f]/u.test(p)))
    throw new Fault(400, '只能读取项目内的普通文件。');
  const target = join(root, ...parts),
    actual = await realpath(target).catch(() => '');
  if (!actual) throw new Fault(404, '路径不存在。');
  const rel = relative(root, actual);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || relative(actual, target) !== '')
    throw new Fault(403, '不跟随链接或访问项目以外的路径。');
  return actual;
}
export async function folder(root: string, path: string) {
  const dir = await inside(root, path);
  if (!(await lstat(dir)).isDirectory()) throw new Fault(400, '不是目录。');
  return dir;
}
export async function listFiles(root: string, path: string): Promise<FileItem[]> {
  const dir = await folder(root, path);
  return (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !skip(e.name) && (e.isFile() || e.isDirectory()))
    .map((e) => ({ name: e.name, directory: e.isDirectory(), path: path ? `${path}/${e.name}` : e.name }))
    .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
    .slice(0, 500);
}
export async function searchFiles(root: string, q: string) {
  const found: FileItem[] = [],
    dirs = [''];
  let scanned = 0;
  const needle = q.toLowerCase().slice(0, 160);
  while (dirs.length && scanned++ < 100 && found.length < 60) {
    const dir = dirs.shift()!;
    for (const item of await listFiles(root, dir).catch(() => [])) {
      if (item.directory) {
        if (dirs.length < 200) dirs.push(item.path);
      } else if (item.path.toLowerCase().includes(needle)) {
        found.push(item);
        if (found.length === 60) break;
      }
    }
  }
  return found;
}
export async function previewFile(root: string, path: string): Promise<FileView> {
  const target = await inside(root, path);
  if (!(await lstat(target)).isFile()) throw new Fault(415, '仅支持普通文本文件。');
  const file = await open(target, 'r');
  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(Math.min(size, 196608));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.includes(0)) throw new Fault(415, '此文件不是可预览的 UTF-8 文本。');
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytesRead < size });
    } catch {
      throw new Fault(415, '此文件不是可预览的 UTF-8 文本。');
    }
    return { path, text, bytes: size, truncated: bytesRead < size };
  } finally {
    await file.close();
  }
}
