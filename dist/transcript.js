import { createHash } from 'node:crypto';
import { posix, win32 } from 'node:path';
import { visibleName } from './files.js';
function toolName(v) {
    return typeof v === 'string' && /^[\w.-]{1,80}$/.test(v) ? v : 'tool';
}
function key(v) {
    return typeof v === 'string' && v.length && v.length <= 2048
        ? createHash('sha256').update(v).digest('hex').slice(0, 24)
        : undefined;
}
function fileLabel(v, cwd) {
    if (typeof v !== 'string' || !v || v.length > 2048 || /^[\\/]{2}|[\x00-\x1f?#]/.test(v))
        return;
    const p = v.replaceAll('\\', '/'), windows = /^[a-z]:\//i.test(p), absolute = windows || p.startsWith('/'), parts = p.replace(/^(?:[a-z]:)?\//i, '').split('/');
    if (!parts.every(visibleName) || !/[\w-]+\.[a-z\d]{1,12}$/i.test(parts.at(-1) ?? ''))
        return;
    let label = p;
    if (absolute) {
        const local = windows ? win32 : posix;
        const rel = cwd && local.isAbsolute(cwd) ? local.relative(cwd, v) : '';
        label =
            rel && !local.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + local.sep)
                ? rel.replaceAll('\\', '/')
                : parts.at(-1);
    }
    return label.length <= 200 ? label : parts.at(-1)?.slice(-160);
}
const finite = (n) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0);
export function lineOf(m, cwd = '') {
    if (!m)
        return null;
    if (m.role !== 'assistant' && m.role !== 'user' && m.role !== 'toolResult')
        return null;
    const calls = [], text = [];
    let thought = false;
    if (typeof m.content === 'string')
        text.push(m.content);
    else
        for (const b of Array.isArray(m.content) ? m.content : []) {
            if (b.type === 'text' && typeof b.text === 'string')
                text.push(b.text);
            else if (b.type === 'image')
                text.push('[图片]');
            else if (m.role === 'assistant' && b.type === 'thinking')
                thought = true;
            else if (m.role === 'assistant' && b.type === 'toolCall' && calls.length < 128) {
                const name = toolName(b.name), file = ['read', 'edit', 'write'].includes(name) ? fileLabel(b.arguments?.path, cwd) : undefined;
                calls.push({ name, key: key(b.id), ...(file ? { file } : {}) });
            }
        }
    if (m.role === 'toolResult') {
        const name = toolName(m.toolName), output = text.join('\n');
        return {
            role: 'tool',
            at: m.timestamp,
            text: `${name}${m.isError ? ' · error' : ''}\n${output.length > 8192 ? output.slice(0, 8192) + '\n…（工具输出仅预览前 8192 字）' : output}`,
            result: { name, key: key(m.toolCallId), failed: m.isError === true },
        };
    }
    const body = text.filter(Boolean).join('\n');
    if (!body && !thought && !calls.length)
        return null;
    const line = { role: m.role, at: m.timestamp, text: body };
    if (m.role === 'assistant') {
        if (calls.length)
            line.calls = calls;
        if (thought)
            line.thought = true; // Presence only: no reasoning content, summaries or signatures.
        if (typeof m.model === 'string' && m.model.length <= 180 && !/[\x00-\x1f]/.test(m.model))
            line.model = m.model;
        if (typeof m.provider === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(m.provider))
            line.provider = m.provider;
        const u = m.usage;
        if (u &&
            [u.input, u.output, u.cacheRead, u.cacheWrite].some((x) => typeof x === 'number' && Number.isFinite(x))) {
            const usage = {
                input: finite(u.input),
                output: finite(u.output),
                cacheRead: finite(u.cacheRead),
                cacheWrite: finite(u.cacheWrite),
                cost: finite(u.cost?.total),
            };
            line.usage = usage;
        }
    }
    return line;
}
export function entryLine(e, cwd = '') {
    if (e.type === 'compaction')
        return {
            role: 'assistant',
            text: '会话已压缩',
            at: Date.parse(e.timestamp) || undefined,
            compaction: { tokens: finite(e.tokensBefore) },
        };
    return e.type === 'message' ? lineOf(e.message, cwd) : null;
}
export const lineLabel = (l) => l.text ||
    l.calls?.map((c) => [c.name, c.file].filter(Boolean).join(' ')).join(' · ') ||
    (l.thought ? '思考' : '');
