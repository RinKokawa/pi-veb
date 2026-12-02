# Pi Veb

**English** | [简体中文](./README.zh-CN.md) | [日本語](./README.ja.md) | [한국어](./README.ko.md)

Pi Veb is a local web workbench for the [Pi coding agent](https://pi.dev/), built with Vue 3. Pick up a terminal conversation in your browser, browse project files, or let Pi edit code in a project you trust. One package provides both the `/veb` Pi extension command and the `pi-veb` CLI. You don't need a separate Vite server or database.

## Origins and design

Pi Veb draws on the design and implementation of [Pi Web (agegr/pi-web)](https://github.com/agegr/pi-web), especially its workspace layout, session handoff, and tool presets. We're grateful for that reference. Pi Veb is an independent Vue 3 implementation, not a fork of Pi Web.

**A better user experience is reason enough for a pull request.** Making a long conversation easier to read, saving a keyboard user one Tab press, or making Send easier to tap on a phone doesn't need to come with a new feature. A design won't be turned down just because Pi Web does it differently.

You don't need to write code to contribute. [Open an issue](https://github.com/RinKokawa/pi-veb/issues) or a PR and tell us what you were trying to do, where you got stuck, and what would help. A short walkthrough, a before-and-after screenshot, or a sketch is enough to start. We review proposals by how well they solve that problem and how they affect people who use the workbench differently.

## Languages

The web interface and README are available in English, Simplified Chinese, Japanese, and Korean. The interface uses your browser's preferred supported language (otherwise English). Choose **Settings → General → Interface language** to override it without reloading or losing your draft. Your choice stays in this browser; it doesn't change Pi, translate conversations, or send text to a translation service.

We welcome **community translations** for other languages. If you'd like to bring Pi Veb to yours, [open an issue](https://github.com/RinKokawa/pi-veb/issues) or follow the [translation guide](./docs/translating.md) to submit a PR. Only implemented languages appear in the picker.

## Open Pi Veb from Pi

Requires **Node.js 22.19 or later**. Tested with `@earendil-works/pi-coding-agent@1.7.0`. In Pi, use `/login` to set up your provider, then choose and save a default model with `/model`. Compatible providers configured in Pi's `models.json` also work.

```sh
pi install git:github.com/RinKokawa/pi-veb
```

Restart Pi or run `/reload`, then use one of these commands:

| Command | What it does |
| --- | --- |
| `/veb` | Open the current workspace in your default browser. Run it again to reuse the same instance. |
| `/veb url` | Print the private link without opening a browser. |
| `/veb projects url` | Make other projects in your local Pi history available and print the link. |
| `/veb stop` | Stop the workbench without quitting Pi. |

**Coming from Pi Vue Desk?** `/vue-desk` and `pi-vue-desk` still work. The data directory, environment variable, and default port haven't changed; no migration is needed. The npm package name is `pi-veb`. Git installation works independently of npm publication; once published, the npm install command is `pi install npm:pi-veb`.

### Continue a terminal session in the browser

Wait for the terminal turn to finish, open the same session in the project's sidebar, and send your next message. The reply goes into the original `.jsonl` file with the same Pi session ID. To switch back, reopen that session with `pi --resume`. After another terminal turn, use the session row's `⋯` menu to refresh the record in the browser. To try another direction without changing the original, create an independent copy from that menu instead.

The two clients share a **saved session**, not a live terminal process. **Send from only one client at a time.** Reload before sending from the terminal. If the file has changed, Pi Veb keeps your draft and asks you to review the latest messages rather than resending automatically. Browsing alone doesn't write to the transcript or call a model. The extension closes its server when Pi switches sessions, reloads, or exits. Use the standalone CLI if you want the server to stay up independently.

## Run without a Pi terminal

```sh
git clone https://github.com/RinKokawa/pi-veb.git
cd pi-veb
npm ci
npm start -- --cwd "/path/to/your/project"
```

- Both entry points listen on **`http://127.0.0.1:35844`** by default. Open the full link printed at startup, including `#key=…`. The CLI only opens a browser if you pass `--open`. If the port is taken, Pi Veb exits rather than switching ports or stopping another process.
- Port precedence is CLI `--port` → `PI_VUE_DESK_PORT` → `35844`. Set the environment variable before starting the CLI or extension. Pass `0` explicitly to request an unused port.
- By default, sessions have only `read`, `ls`, `find`, and `grep`. The extension always starts in this mode. To enable development tools in the CLI for a particular project, pass `--coding-project "/absolute/path/to/project"`. Repeat it for each trusted project. This enables the `default` and `full` presets, uploads, and folder creation in those projects, not in sibling worktrees or every project in your history. The flag grants tools; it doesn't add projects to the list.
- `--coding` enables development tools in **every available project** and cannot be combined with `--coding-project`. **Tool permissions are not a filesystem sandbox:** `bash` and file tools run as your OS user.
- The project picker can open subprojects under the startup directory. Pass `--pi-projects` to also expose sessions and files from other projects in your local Pi history. Keep that instance's link private.
- Press `Ctrl+C` to stop the standalone server. Only one instance per profile can write to a given workspace store. To try another version alongside it, use `--profile preview --port 0`. Profiles separate Pi Veb's own transcripts, not native Pi sessions or model credentials.

## Using the workbench

**Projects and navigation.** The sidebar puts sessions above the file tree. Expand a project without leaving the current conversation, or use `Ctrl/⌘ + K` to search by project name, path, or session title. The clock button groups sessions across projects by message date and shows each group's count. Pi Veb can read existing Pi Web archive timestamps for authorized sessions; restoring a row locally doesn't change Pi Web. Drag the sidebar edge or file divider to resize it, use the arrow keys for finer control, or double-click to reset.

Use `+` beside a project to open a blank composer without creating a record. The `⋯` menu lets you pin, rename for display, reorder, or open a project in the file pane or a new tab. These preferences don't rename directories or sessions. The file pane and blank composer share a searchable project picker. A repository and its linked worktrees are grouped only when both roots are authorized; each session still opens in its own checkout. The picker doesn't create or remove worktrees.

**Conversations.** Replies stream as Markdown. Each tool call and its result share one card. After a final answer arrives, you can collapse the steps and still jump to the original message. Inspect the recorded model, token count before compaction, and usage per step or active branch. Missing figures aren't estimated; reasoning blocks indicate presence without exposing their text or signatures. You can stop generation, search or sort titles, navigate history, switch branches, restore a prompt to a draft, copy messages, fork, or export Markdown. Switching sessions or closing a tab doesn't stop a running turn.

**Settings → Models.** Select a provider to see its available models. Enable individual models or a whole group, edit token windows, then save. These changes affect this project’s Pi Veb profile and composer, not Pi’s terminal defaults. In an open session, reselect the model to apply its new window. Official MiniMax connections support an explicit account-quota check; opening the page never makes that request.

**Files and input.** Search the file tree and open multiple files in tabs. Preview source with line wrapping, Markdown, CSV/TSV, images, paginated PDFs, DOCX text, and Git diffs. Text previews are limited to 192 KiB; downloads and binary previews to 16 MiB. The browser doesn't follow filesystem links and excludes hidden files, dependency directories, and common credential files. In development-enabled projects, you can create folders and upload files without overwriting existing ones. In the composer, use `/` for commands, `@` for project paths, and `#` to insert a bounded excerpt from another session into the draft without sending it. Attach text or PNG/JPEG/WebP images; images require model support and have a combined 2 MiB limit.

**Tools and settings.** The wrench beside the composer shows what the current session can use:

| Preset | Tools |
| --- | --- |
| `configured` | The workspace's `defaultTools`, limited to what the instance allows. If unset, uses the four reading tools in read-only projects or the four `default` tools in development projects. |
| `chat-only` | No tools. |
| `read-only` | `read`, `grep`, `find`, `ls` |
| `default` | `read`, `bash`, `edit`, `write` |
| `full` | All seven tools. |

`default` and `full` are disabled in read-only projects, never silently downgraded. You can change the session model and reasoning level, inspect the system prompt, tools, context, and recorded costs, or explicitly confirm a model call for manual compaction. Settings cover general preferences, models, skills, subagents, plugins, and MCP. The last four display configuration; they don't execute packages, install plugins, or connect to servers.

**Layout and storage.** The empty composer is centered and moves to the bottom once a conversation begins. Settings in the lower-left corner control theme, font, content width, send key, quotes, and message display. On phones, sessions and files have separate tabs. Browser tabs use the custom session name or first user message, not the directory name. Only a focused, visible tab scrolls a long title (every 350 ms); reduced-motion mode keeps it still. Open a session in a new tab for an independent view.

Pi Veb sessions and explicit copies stay under `pi-vue-desk/sessions/<workspace-hash>/` in Pi's configuration directory (or the corresponding profile). Native sessions continue in Pi's original JSONL files. No chat files are added to your project. Text drafts are kept per project and session in the tab's `sessionStorage`; attachments stay in memory. See [Workbench features and limitations (Chinese)](./docs/workbench.md) for the detailed comparison with Pi Web.

## Access and privacy

The startup link `http://127.0.0.1:<port>/#key=…` is an **access credential**. Don't share it, paste it into issues, reverse-proxy the service, or expose it publicly. The fragment isn't sent with the initial HTTP request. The page reads the key, removes the fragment, and keeps the key in that tab's `sessionStorage`. Each restart generates a new key.

The browser talks only to the local server. Pi sends model requests to your chosen provider and manages provider credentials; you don't enter them in the web page. Pi Veb doesn't automatically load extensions, skills, MCP servers, or prompts from your terminal or project. Models registered only by other extensions aren't currently supported. Transcripts, model inputs, and tool output may contain sensitive workspace data.

## Development and verification

```sh
npm ci
npm run typecheck
npm test                        # Build and test the SDK, CLI, HTTP API, and persistence with a local model fixture
npx playwright install chromium
npm run test:browser            # Vue end-to-end tests; optionally set DESK_BROWSER_CHANNEL=msedge or chrome
npm run test:package            # Pack, install from a temporary registry via Pi, and invoke /veb over RPC
npm pack                        # Produce pi-veb-0.9.0.tgz
```

`web/` contains the Vue client; `src/` contains the Node server, SDK adapter, CLI, and extension; `test/` contains the tests. Built files in `dist/` are committed so Git installs work without frontend build tools. The extension uses the Pi host's SDK; the standalone CLI uses its peer dependency. Tests run with isolated Pi configuration and don't call paid models.

[MIT License](./LICENSE) · [Third-party frontend licenses](./dist/public/third-party.txt)
