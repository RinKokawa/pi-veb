import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { Fault } from './fault.js';
import type { ToolMode } from './protocol.js';

const key = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));

/** Local launch policy only. Naming a directory here does not add it to the project catalog. */
export async function projectToolMode(base: ToolMode, projects: readonly string[] = []) {
  if (base !== 'read-only' && base !== 'coding') throw Error('无效工具模式。');
  if (!Array.isArray(projects) || projects.length > 64) throw Error('最多可指定 64 个开发项目。');
  if (base === 'coding' && projects.length) throw Error('--coding 和 --coding-project 不能混用。');
  const grants = new Map<string, { dev: bigint; ino: bigint }>();
  for (const path of projects) {
    if (typeof path !== 'string' || !isAbsolute(path) || /^[/\\]{2}/.test(path))
      throw Error('--coding-project 需要本机项目的绝对目录。');
    const dir = await realpath(path);
    const s = await stat(dir, { bigint: true });
    if (!s.isDirectory() || !s.ino) throw Error('开发项目必须是有稳定标识的目录。');
    grants.set(key(dir), { dev: s.dev, ino: s.ino });
  }
  return async (cwd: string): Promise<ToolMode> => {
    const k = key(cwd),
      grant = grants.get(k);
    if (!grant) return base;
    // Do not let a replaced directory inherit a running store's grant, even at the same path.
    const actual = await realpath(cwd).catch(() => null);
    const s = actual && key(actual) === k ? await stat(actual, { bigint: true }).catch(() => null) : null;
    if (!s?.isDirectory() || s.dev !== grant.dev || s.ino !== grant.ino)
      throw new Fault(409, '开发项目目录已更换，请重新核对该目录并启动工作台。');
    return 'coding';
  };
}
