#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { errorText } from './fault.js';
import { DEFAULT_DESK_PORT, deskPort } from './port.js';
async function main() {
    const { values } = parseArgs({
        options: {
            help: { type: 'boolean', short: 'h' },
            open: { type: 'boolean' },
            coding: { type: 'boolean' },
            'coding-project': { type: 'string', multiple: true },
            'pi-projects': { type: 'boolean' },
            profile: { type: 'string', default: 'default' },
            port: { type: 'string' },
            cwd: { type: 'string', default: process.cwd() },
        },
    });
    if (values.help) {
        console.log(`pi-vue-desk [--cwd DIR] [--port 0..65535] [--open] [--coding | --coding-project ABS_DIR ...] [--pi-projects] [--profile NAME]\n\nDefault: http://127.0.0.1:${DEFAULT_DESK_PORT}. If the port is in use, Desk exits without switching ports.\nOverride: --port N > PI_VUE_DESK_PORT > ${DEFAULT_DESK_PORT}. Use 0 explicitly for a temporary port.\n--profile isolates Desk transcripts without changing Pi model credentials.\n--pi-projects also makes local projects recorded in Pi history available.\nRead-only tools by default. --coding enables development in every available project.\nRepeat --coding-project ABS_DIR for development in exact, already accessible projects on this instance instead. Neither option is a filesystem sandbox. Ctrl+C stops the server.`);
        return;
    }
    const port = deskPort(values.port, process.env.PI_VUE_DESK_PORT);
    const { startDesk } = await import('./http.js');
    const desk = await startDesk({
        cwd: values.cwd,
        port,
        piProjects: values['pi-projects'],
        codingProjects: values['coding-project'],
        profile: values.profile,
        mode: values.coding ? 'coding' : 'read-only',
    });
    console.log(`Pi Vue Desk (${values.coding ? 'coding' : values['coding-project']?.length ? 'project-scoped' : 'read-only'})\n${desk.url}\nKeep this link private. Ctrl+C to stop.`);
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
