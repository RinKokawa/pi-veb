# Changelog

## 0.10.0 — Provider-first Models settings

- Group the Models page by provider. Inspect the actual enabled/available counts, reload the local catalog, and stage per-model or bulk switches and token windows before saving. The composer and new Desk sessions use the saved scope; reselect a model to apply its new context budget to an open session.
- Start from Pi’s resolved `enabledModels` patterns. Save only project/profile overrides, not Pi defaults, credentials or transcripts. Refuse stale saves, invalid windows and disabling the last model.
- Show provider connection status without exposing credentials. MiniMax and MiniMax CN can check account quota on explicit refresh, only at their official endpoints; never inferred from chat usage. Preserve mobile drill-down, provider search, per-session selection and all four UI languages.

## 0.9.0 — Workbench languages

- The web interface and READMEs now support English, Simplified Chinese, Japanese, and Korean. Settings → General switches the interface in place. The preference is local to the browser and does not rewrite sessions or send content to a translation service.
- Add a guide for community-contributed languages; no placeholder languages in the picker.

## 0.8.2 — Pi Veb

- Rename the workbench to Pi Veb. The npm package and CLI are `pi-veb`; the Pi command is `/veb`.
- Keep `pi-vue-desk` (CLI) and `/vue-desk` as aliases. Existing profile data, native locks, browser storage and port configuration are unchanged.

## 0.8.1 — Develop in the same workbench

- A single cross-project instance can offer development tools and file uploads/folder creation in exact projects named at launch (`--coding-project ABS_DIR`, repeatable). Chat, file operations and diagnostics use the selected project's mode, not the home project's. A grant does not discover another directory, include sibling checkouts, or survive directory replacement at the same name.
- Remove the standing workspace-permissions button and dialog. Pi Web's restricted-resource indicator is about loading project resources, not a synonym for a read-only SDK toolset. Normal coding sessions need neither a permission dialog nor a second port to pick `default` or `full`.

## 0.8.0 — Tool presets and development mode

- Offer `configured`, `chat-only`, `read-only`, `default` (read/bash/edit/write) and `full` (all seven built-ins). Show the tool names and mark presets that require a coding-enabled CLI. The same startup ceiling is enforced by the server and SDK; no browser action enables coding mode.
- `configured` uses Pi's resolved `defaultTools` at workspace startup, limited to Desk's permitted built-ins. With no setting, a coding instance starts with the four development tools; a restricted instance keeps its four reading tools. Remember the explicit selection during the session even when two presets resolve to identical tools. Inspecting the menu does not create a session; changing only the native tool preset does not write to the terminal's transcript.

## 0.7.1 — Simplify native session controls

- Remove the persistent handoff buttons from the composer and turn rail. Refresh a native record or make an independent copy from the session row’s `⋯` menu. Opening the current row’s menu leaves its stream, revision and draft alone.

## 0.7.0 — Conversation display and recent-session parity

- Render assistant steps, paired tool/result cards, compaction boundaries, recorded usage and final answers. Fold process details above a completed answer; history jumps reveal folded steps. No raw reasoning or tool arguments are projected.
- Resolve native names and activity from the journal, not just its edges or filesystem mtime. Honor existing Pi Web archive marks for authorized native sessions without writing back. A matching optional metadata cache avoids rescanning unchanged large logs. The desktop date list shows counts and keeps the project label visible on the selected row.
- Align the reading and input columns, add persistent adjustable sidebar/file dividers, a turn rail, permission details and a real branch inspector. Keep handoff actions accessible without a standing banner above the composer.

## 0.6.0 — Project navigation

- List authorized projects in the sidebar. Expand without switching, open a session directly, search across groups, or toggle a dated list. A group's plus targets its cwd; its menu pins, renames, moves, folds and opens it in Files or in a new tab.
- A searchable desktop/phone picker is shared by the file tree and empty composer. Known linked checkouts group under their authorized main checkout without expanding filesystem access. Switching validates the destination first and preserves scoped drafts and file tabs.
- Store project names, pins, order and explicitly added child folders in the home Desk profile, not in project files or transcripts. Read summaries of unopened Desk histories without acquiring their locks. No destructive project or Git operations.

## 0.5.0 — Continue native Pi sessions in place

- Select a saved Pi session and send directly. The original JSONL, session ID and branch survive a terminal → web → terminal handoff. Creating a Desk copy is optional; existing Desk sessions and profile paths are unchanged.
- Browsing is non-writing. Refresh reads the latest disk history; stale sends keep their drafts. Web tabs share each running turn/stop, and different Desk profiles cannot write the same native record at once. A Pi terminal must take turns, not write concurrently.
- Native writes stay scoped to the selected project and current tool permissions. Large or unfinished files remain previewable without an implicit repair or migration.

## 0.4.0 — Workbench subpages

- Match the reference's six-section settings window, phone drill-down, inline session inspectors and anchored composer menus. Appearance, typography, message options and file placement apply to the actual workspace.
- Browse authenticated SDK models and scoped skill, agent, package and MCP declarations without executing them. Preview definitions and explicitly insert excerpts into drafts.
- Navigate Desk history branches with stale-leaf protection, restore prompts to the editor, follow fork families and optionally request a candidate session title. Native Pi sessions stay read-only.
- Browse allowed project folders. Preview source, Markdown, CSV/TSV, images, PDF pages, DOCX text and Git diffs in file tabs. Download bounded files; upload or create directories only on explicitly coding-enabled instances. No overwrite.
- No port, credential or session-storage migration.

## 0.3.1 — Restore the compact workbench

- Restore Desk's 0.2 sidebar, toolbar, centered welcome composer, chat bubbles, file preview and mobile drawer in place of Field Notes. Keep the draft guard during session creation.
- The fixed `127.0.0.1:35844` default, access checks, session data format and profile paths are unchanged. No migration is required.

## 0.3.0 — Field Notes

- An original notebook workspace: a full-width masthead, a writing page beside recent sessions, and a numbered reading log. Open the session or file index on the right when needed; on small screens it gets a dedicated view. No permanent split sidebar.
- The CLI and Pi extension now default to `127.0.0.1:35844`. A busy port is an error, never an automatic fallback or takeover. Use `--port N` (CLI) or `PI_VUE_DESK_PORT` to override; choose `0` explicitly for an ephemeral port. The access key still rotates on restart.

## 0.2.0

- Compact project/session navigation, split file tree, focused chat, responsive drawers, themes and an in-page settings panel.
- Read-only access to native Pi history, project switching, independent turn forks, Markdown export, title search, message history and bounded session references.
- Project text/Markdown preview and Git review; slash commands, file references, text/image attachments and per-tab drafts.
- SDK-backed model, thinking, tool preset, context/cost and compaction controls. Optional isolated Desk profiles and cross-project discovery.

## 0.1.0

- New Vue 3 local client and `/vue-desk` Pi extension.
- Persistent per-workspace sessions, streamed replies, cancellation and renaming.
- Conversation-specific browser titles, with motion limited to long, focused titles.
