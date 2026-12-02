import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
const norm = (s) => (process.platform === 'win32' ? resolve(s).toLowerCase() : resolve(s));
async function small(path) {
    if (relative(await realpath(path), path) !== '' || !(await lstat(path)).isFile())
        return '';
    const fd = await open(path, 'r');
    try {
        const b = Buffer.alloc(4097);
        const { bytesRead } = await fd.read(b, 0, b.length, 0);
        return bytesRead < b.length ? b.toString('utf8', 0, bytesRead).trim() : '';
    }
    finally {
        await fd.close();
    }
}
async function branch(dir) {
    const head = await small(join(dir, 'HEAD'));
    return (/^ref: refs\/heads\/([^\x00-\x1f\x7f]{1,255})$/.exec(head)?.[1] ??
        (/^[a-f\d]{40,64}$/i.test(head) ? head.slice(0, 8) : ''));
}
/** Decorate already-authorized checkout roots. Never grant access from a .git pointer,
 * run git/hooks on list, or follow a linked checkout into an unlisted main repository. */
export async function labelCheckouts(projects) {
    const roots = new Map(), linked = [];
    for (const p of projects) {
        try {
            const meta = join(p.path, '.git');
            if (norm(await realpath(meta)) !== norm(meta))
                continue;
            const s = await lstat(meta);
            if (s.isFile()) {
                linked.push(p);
                continue;
            }
            if (s.isDirectory()) {
                const label = await branch(meta);
                if (label) {
                    roots.set(norm(meta), p);
                    p.checkout = label;
                }
            }
        }
        catch {
            /* Non-repository, missing project, or unreadable metadata. */
        }
    }
    for (const p of linked) {
        try {
            const marker = join(p.path, '.git'), target = /^gitdir: (.+)$/.exec(await small(marker))?.[1];
            if (!target)
                continue;
            const admin = resolve(p.path, target), root = roots.get(norm(dirname(dirname(admin))));
            if (!root || norm(dirname(admin)) !== norm(join(root.path, '.git', 'worktrees')))
                continue;
            const back = await small(join(admin, 'gitdir')), common = await small(join(admin, 'commondir'));
            if (!back ||
                !common ||
                norm(resolve(admin, back)) !== norm(marker) ||
                norm(resolve(admin, common)) !== norm(join(root.path, '.git')))
                continue;
            const label = await branch(admin);
            if (label) {
                p.group = root.id;
                p.checkout = label;
            }
        }
        catch {
            /* A stale or moved linked checkout remains a separate project. */
        }
    }
}
