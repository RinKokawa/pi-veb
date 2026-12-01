#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { errorText } from './fault.js';
async function main() {
    const { values } = parseArgs({
        options: {
            help: { type: 'boolean', short: 'h' },
            open: { type: 'boolean' },
            coding: { type: 'boolean' },
            'pi-projects': { type: 'boolean' },
            profile: { type: 'string', default: 'default' },
            port: { type: 'string', default: '0' },
            cwd: { type: 'string', default: process.cwd() },
        },
    });
    if (values.help) {
        console.log('pi-vue-desk [--cwd DIR] [--port 0..65535] [--open] [--coding] [--pi-projects] [--profile NAME]\n\n--profile isolates Desk transcripts without changing Pi model credentials.\n--pi-projects also makes local projects recorded in Pi history available.\nStarts a local Pi desk on a free loopback port. Read-only tools by default.\n--coding also enables bash, edit, and write. Ctrl+C stops the server.');
        return;
    }
    if (!/^\d+$/.test(values.port) || Number(values.port) > 65535)
        throw new Error('Invalid --port (expected 0..65535).');
    const { startDesk } = await import('./http.js');
    const desk = await startDesk({
        cwd: values.cwd,
        port: Number(values.port),
        piProjects: values['pi-projects'],
        profile: values.profile,
        mode: values.coding ? 'coding' : 'read-only',
    });
    console.log(`Pi Vue Desk (${values.coding ? 'coding' : 'read-only'})\n${desk.url}\nKeep this link private. Ctrl+C to stop.`);
    const stop = () => {
        void desk.close().catch((err) => {
            console.error(errorText(err));
            process.exitCode = 1;
        });
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (values.open) {
        const { openBrowser } = await import('./browser.js');
        await openBrowser(desk.url).catch(() => console.warn('Open the printed link in your browser.'));
    }
}
void main().catch((err) => {
    console.error(`Pi Vue Desk: ${errorText(err)}`);
    process.exitCode = 1;
});
