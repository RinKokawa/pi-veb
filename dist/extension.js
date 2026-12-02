import * as sdk from '@earendil-works/pi-coding-agent';
import { errorText } from './fault.js';
export default function piVeb(pi) {
    let running;
    let multiProject = false;
    async function stop() {
        const current = running;
        if (!current)
            return;
        try {
            await (await current).close();
        }
        finally {
            if (running === current)
                running = undefined;
        }
    }
    const handler = async (args, ctx) => {
        try {
            const action = args.trim();
            if (action === 'stop') {
                await stop();
                ctx.ui.notify('Pi Veb 已关闭。', 'info');
                return;
            }
            const wide = action === 'projects' || action === 'projects url';
            if (action && action !== 'url' && !wide) {
                ctx.ui.notify('用法：/veb [projects] [url] 或 /veb stop', 'warning');
                return;
            }
            if (running && wide && !multiProject) {
                ctx.ui.notify('先 /veb stop，再以 projects 模式启动。', 'warning');
                return;
            }
            if (!running)
                multiProject = wide;
            running ??= import('./http.js')
                .then(({ startDesk }) => startDesk({ cwd: ctx.cwd, sdk, piProjects: wide }))
                .catch((err) => {
                running = undefined;
                throw err;
            });
            const desk = await running;
            ctx.ui.notify(`Pi Veb · 请勿分享此链接\n${desk.url}`, 'info');
            if (!action.endsWith('url')) {
                const { openBrowser } = await import('./browser.js');
                await openBrowser(desk.url).catch(() => ctx.ui.notify('请在浏览器中打开上面的链接。', 'warning'));
            }
        }
        catch (err) {
            ctx.ui.notify(`Pi Veb: ${errorText(err)}`, 'error');
        }
    };
    pi.registerCommand('veb', { description: 'Open Pi Veb (url: print link only; stop: shut down).', handler });
    pi.registerCommand('vue-desk', { description: 'Compatibility alias for /veb.', handler });
    pi.on('session_shutdown', async () => {
        await stop();
    });
}
