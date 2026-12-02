import { Fault } from './fault.js';
// This action is deliberately separate from catalog loading. No browser-supplied URLs or headers.
const origins = new Map([
    ['minimax-cn', 'https://api.minimaxi.com'],
    ['minimax', 'https://api.minimax.io'],
]);
const official = (url, origin) => {
    try {
        const u = new URL(url ?? '');
        return u.origin === origin && !u.username && !u.password;
    }
    catch {
        return false;
    }
};
export function supportsQuota(runtime, id) {
    const origin = origins.get(id), p = runtime.getProvider(id);
    if (process.env.PI_OFFLINE !== undefined || !origin || !p || !runtime.hasConfiguredAuth(id))
        return false;
    const models = runtime.getModels(id);
    return ((!p.baseUrl || official(p.baseUrl, origin)) &&
        !!models.length &&
        models.every((m) => official(m.baseUrl ?? p.baseUrl, origin)));
}
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
function rowsOf(data, balance, id, key) {
    const rows = [];
    if (!data || typeof data !== 'object')
        return rows;
    const d = data;
    if (d.base_resp && d.base_resp.status_code !== 0)
        return rows;
    if (balance) {
        const n = typeof d.available_amount === 'string' && /^-?\d+(?:\.\d+)?$/.test(d.available_amount)
            ? Number(d.available_amount)
            : d.available_amount;
        if (finite(n))
            rows.push({
                group: '',
                period: 'balance',
                unit: 'money',
                remaining: n,
                currency: id === 'minimax-cn' ? 'CNY' : 'USD',
            });
    }
    else if (Array.isArray(d.model_remains))
        for (const row of d.model_remains.slice(0, 24)) {
            if (!row || typeof row !== 'object')
                continue;
            // Don't relay arbitrary strings from an account API. Only simple quota/model labels and numbers.
            const group = typeof row.model_name === 'string' &&
                !row.model_name.includes(key) &&
                /^[\p{L}\p{N} ._:/-]{1,64}$/u.test(row.model_name)
                ? row.model_name
                : '';
            for (const period of ['rolling', 'weekly']) {
                const prefix = period === 'rolling' ? 'current_interval_' : 'current_weekly_';
                const n = row[prefix + 'remaining_percent'], count = row[prefix + 'usage_count'], total = row[prefix + 'total_count'];
                const reset = row[period === 'rolling' ? 'end_time' : 'weekly_end_time'];
                const label = { group, period, ...(finite(reset) && reset >= 1e12 && reset < 1e13 ? { reset } : {}) };
                if (row[prefix + 'status'] === 3)
                    rows.push({ ...label, unit: 'unlimited' });
                else if (finite(n) && n >= 0 && n <= 100)
                    rows.push({ ...label, unit: 'percent', remaining: n });
                // Some plans return a count but no remaining percentage. Report the pair as-is;
                // don't guess that usage_count means remaining (or spent) across API versions.
                else if (Number.isSafeInteger(count) &&
                    Number.isSafeInteger(total) &&
                    count >= 0 &&
                    total > 0 &&
                    count <= total)
                    rows.push({ ...label, unit: 'count', count, total });
            }
        }
    return rows;
}
export async function queryQuota(runtime, id, request = fetch) {
    if (!supportsQuota(runtime, id))
        throw new Fault(400, '此提供方不支持安全的额度查询。');
    const origin = origins.get(id);
    try {
        const signal = AbortSignal.timeout(8000);
        const auth = (await runtime.getAuth(id, { signal }))?.auth;
        if (!auth || (auth.baseUrl && !official(auth.baseUrl, origin)))
            throw Error();
        const authorization = Object.entries(auth.headers ?? {}).find(([name]) => name.toLowerCase() === 'authorization')?.[1];
        const key = typeof authorization === 'string' ? /^Bearer (\S+)$/i.exec(authorization)?.[1] : auth.apiKey;
        if (!key || !/^[!-~]{1,8192}$/.test(key))
            throw Error();
        const balance = key.startsWith('sk-api-');
        const r = await request(origin + (balance ? '/account/query_balance' : '/v1/token_plan/remains'), {
            headers: { Authorization: 'Bearer ' + key },
            signal,
            redirect: 'error',
            credentials: 'omit',
        });
        if (!r.ok || !r.body || Number(r.headers.get('content-length')) > 65536) {
            await r.body?.cancel();
            throw Error();
        }
        const reader = r.body.getReader(), chunks = [];
        let size = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                size += value.length;
                if (size > 65536) {
                    await reader.cancel();
                    throw Error();
                }
                chunks.push(value);
            }
        }
        finally {
            reader.releaseLock();
        }
        const rows = rowsOf(JSON.parse(Buffer.concat(chunks).toString('utf8')), balance, id, key);
        if (!rows.length)
            throw Error();
        return { at: Date.now(), rows };
    }
    catch {
        throw new Fault(422, '未能读取账户额度，没有可显示的数据。');
    }
}
