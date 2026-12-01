import * as sdk from '@earendil-works/pi-coding-agent';
import { errorText } from './fault.js';
export default function vueDesk(pi) {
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
    pi.registerCommand('vue-desk', {
        description: 'Open a local Vue desk and continue saved Pi sessions (url: print link only; stop: shut down).',
        async handler(args, ctx) {
            try {
                const action = args.trim();
                if (action === 'stop') {
                    await stop();
                    ctx.ui.notify('Pi Vue Desk 已关闭。', 'info');
                    return;
                }
                const wide = action === 'projects' || action === 'projects url';
                if (action && action !== 'url' && !wide) {
                    ctx.ui.notify('用法：/vue-desk [projects] [url] 或 /vue-desk stop', 'warning');
                    return;
                }
                if (running && wide && !multiProject) {
                    ctx.ui.notify('先 /vue-desk stop，再以 projects 模式启动。', 'warning');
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
                ctx.ui.notify(`Pi Vue Desk · 请勿分享此链接\n${desk.url}`, 'info');
                if (!action.endsWith('url')) {
                    const { openBrowser } = await import('./browser.js');
                    await openBrowser(desk.url).catch(() => ctx.ui.notify('请在浏览器中打开上面的链接。', 'warning'));
                }
            }
            catch (err) {
                ctx.ui.notify(`Pi Vue Desk: ${errorText(err)}`, 'error');
            }
        },
    });
    pi.on('session_shutdown', async () => {
        await stop();
    });
}
