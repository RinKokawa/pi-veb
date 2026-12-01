# Changelog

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
