/** The last SDK leaf's ancestry inside a bounded tail. Never display a sibling just because its line was nearby. */
export function tailBranch(entries) {
    const by = new Map();
    let last;
    for (const e of entries) {
        if (e.type !== 'session' && typeof e.id === 'string' && typeof e.parentId !== 'undefined') {
            by.set(e.id, e);
            last = e;
        }
    }
    const branch = [];
    while (last) {
        branch.push(last);
        by.delete(last.id);
        last = last.parentId ? by.get(last.parentId) : undefined;
    }
    return branch.reverse();
}
export function recordedMeter(branch) {
    const out = { usage: null, context: null, model: null, thinking: '' };
    const model = (p, m) => typeof p === 'string' &&
        typeof m === 'string' &&
        p.length > 0 &&
        m.length > 0 &&
        p.length < 120 &&
        m.length < 180 &&
        !/[\x00-\x1f]/.test(p + m)
        ? `${p}/${m}`
        : null;
    for (const e of branch) {
        if (e.type === 'compaction') {
            out.context = null;
            continue;
        }
        if (e.type === 'model_change') {
            out.model = model(e.provider, e.modelId) ?? out.model;
            continue;
        }
        if (e.type === 'thinking_level_change') {
            if (/^(off|minimal|low|medium|high|xhigh|max)$/.test(e.thinkingLevel))
                out.thinking = e.thinkingLevel;
            continue;
        }
        if (e.type !== 'message' || e.message?.role !== 'assistant')
            continue;
        const m = e.message;
        out.model = model(m.provider, m.model) ?? out.model;
        const v = m.usage;
        if (!v)
            continue;
        const u = (out.usage ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
        let count = 0;
        for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) {
            if (Number.isFinite(v[k]) && v[k] >= 0) {
                u[k] += v[k];
                count += v[k];
            }
        }
        if (Number.isFinite(v.cost?.total) && v.cost.total >= 0)
            u.cost += v.cost.total;
        out.context = count || null;
    }
    return out;
}
