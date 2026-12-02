import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Fault } from './fault.js';
import { previewFile, visibleName } from './files.js';
const run = promisify(execFile);
async function git(cwd, args) {
    try {
        return (await run('git', ['--no-pager', '--literal-pathspecs', '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
            cwd,
            windowsHide: true,
            timeout: 5000,
            maxBuffer: 2 * 1024 * 1024,
            encoding: 'utf8',
            env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
        })).stdout;
    }
    catch {
        throw new Fault(422, '无法读取 Git 状态：目录可能不是 Git 工作区，或输出超过限制。');
    }
}
/** Invoked only from the Changes button. Never run a shell or a user-supplied command. */
export async function changes(cwd) {
    const prefix = (await git(cwd, ['rev-parse', '--show-prefix'])).trimEnd();
    const raw = await git(cwd, [
        'status',
        '--porcelain=v1',
        '-z',
        '--no-renames',
        '--ignore-submodules=all',
        '--untracked-files=all',
        '--',
        '.',
    ]);
    return raw
        .split('\0')
        .filter(Boolean)
        .flatMap((line) => {
        const path = line.slice(3);
        if (!path.startsWith(prefix))
            return [];
        const local = path.slice(prefix.length);
        if (!local.split('/').every(visibleName))
            return [];
        return [{ path: local, status: line.slice(0, 2).trim() }];
    })
        .slice(0, 500);
}
export async function diff(cwd, path) {
    const match = (await changes(cwd)).find((x) => x.path === path);
    if (!match)
        throw new Fault(404, '不在当前变更列表中。');
    if (match.status === '??') {
        const v = await previewFile(cwd, path);
        return {
            text: '未跟踪文件\n\n' + v.text,
            headings: [{ at: 0, label: '未跟踪文件' }],
            truncated: v.truncated,
        };
    }
    const flags = ['--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all', '--no-color'];
    const stage = await git(cwd, ['diff', '--cached', ...flags, '--', path]);
    const work = await git(cwd, ['diff', ...flags, '--', path]);
    const s = [stage && '已暂存\n' + stage, work && '工作区\n' + work].filter(Boolean).join('\n');
    const headings = [
        ...(stage ? [{ at: 0, label: '已暂存' }] : []),
        ...(work ? [{ at: stage ? ('已暂存\n' + stage + '\n').length : 0, label: '工作区' }] : []),
    ];
    return {
        text: s.slice(0, 196608),
        headings: headings.filter((h) => h.at + h.label.length <= 196608),
        truncated: s.length > 196608,
    };
}
