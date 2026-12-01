# ReadPilot

<img src="icon.svg" width="76" align="right" alt="ReadPilot">

A reading plugin for DSH (DeepSeek Harness), designed for agent workflows. ReadPilot registers the local library, reading context and reading actions as domain tools on the DSH Host while keeping the full reading interface.

[![npm version](https://img.shields.io/npm/v/dsh-readpilot.svg)](https://www.npmjs.com/package/dsh-readpilot) [![license](https://img.shields.io/badge/license-MIT-1f6f5c.svg)](LICENSE) · [Usage](USAGE.en.md) · [Changelog](CHANGELOG.md) · [中文](README.md)

## How it works

ReadPilot exposes the reading workflow as domain tools the agent can call:

- **Context**: the current or most recent book, chapter, progress, table of contents, notes and selection, scoped to the session.
- **Retrieval**: search inside a book or across the library, with stable locators and jumpable sources.
- **Reading**: read a chapter in bounded passages, continue with `nextOffset`, or take an extractive whole-book digest; a single read does not have to load the whole book.
- **Actions**: navigate, open the reading panel, highlight or annotate, manage long notes, tags, reading status and memory.
- **Receipts**: reader actions are queued with receipts and can be undone by receipt; long-note and memory writes keep history.

These tools are registered with the DSH Host. Workspace conversations and the companion panel call the same tools; tool cards, reasoning and approvals are handled by the host. ReadPilot does not implement its own agent runtime, reasoning loop or approval system.

## What the agent can do

| Layer | Tools | Purpose |
|---|---|---|
| Context | `reader_books`, `reader_context`, `reader_open` | Find books, read the current context, open a table of contents |
| Retrieval and reading | `reader_search`, `reader_read`, `reader_digest` | Search passages, read bounded text, build an extractive digest |
| Actions | `reader_goto`, `reader_open_panel`, `reader_mark` | Navigate, open the reader panel, create a highlight or annotation |
| Knowledge | `reader_note`, `reader_notes`, `reader_memory` | Manage annotations, long notes and reading memory |
| Library | `reader_tag`, `reader_status` | Change tags and reading status |

A typical agent reading loop:

```text
read context → search or read a passage → keep its locator → perform an action → return a receipt
```

Read, search and context results include `bookId`, `chapterId`, `offset`, `locator`, `jumpUrl` and continuation data for returning to the source and continuing.

## Reading experience

- TXT, Markdown, EPUB and PDF.
- Original/reflow, scroll/paged, single/double page; scanned PDFs open page by page in original mode.
- Table of contents, search, bookmarks, page jumps and reading progress.
- Single-page reading in the workspace sidebar; a floating table of contents overlays the text without changing the layout.
- Select text to translate; the Translate toggle in the reader bar adds inline bilingual text. A privacy confirmation appears on first use.

## Notes and memory

- Five highlight colors, annotations, bookmarks, filters and jumps.
- Long notes in Markdown with draft diffs, user confirmation, history restore and export.
- Reading memory and role cards, with global defaults and per-book overrides.
- Note context is injected as an index, not as every full note by default.
- Backup includes annotations, long notes, presets, memory, role cards, progress and reading state; it excludes books and sessions.

## Installation

Search for `dsh-readpilot` in DSH under Plugins → Add plugin, enable it, then refresh the page.

You can also run:

```bash
npm install dsh-readpilot
```

Compatible with DSH `0.2.2-rc.2`–`0.2.x`.

## Quick start

1. Open ReadPilot and choose a local book folder as the library.
2. Open a book and adjust the layout with Aa reader settings.
3. Select text to highlight or annotate; enable Translate in the reader bar for bilingual text; open the companion panel on the right.
4. You can also ask the agent in a DSH workspace conversation to find a book, read a chapter, search a passage or organize notes.

Full steps: [USAGE.en.md](USAGE.en.md).

## Current boundaries

ReadPilot is moving from an agent-operable reader toward a fully agent-native reading environment. We do not overclaim what is already available:

- `reader_search` is still literal search; semantic retrieval is not implemented.
- Scanned PDFs have no OCR and open page by page in original mode.
- The agent can read chapters, progress, the table of contents, notes and selections; dedicated context for the **visible page text** is still on the roadmap.
- Cross-book research currently means composing the existing single-book tools; there is no dedicated research workspace yet.
- Knowledge cards and knowledge graphs are not core modules yet. Source, retrieval and action reliability come first.

See [docs/roadmap.md](docs/roadmap.md) for the next steps.

## Design principles

1. **Host-native**: reuse DSH's agent, sessions, approvals, tool cards and reasoning; do not rebuild agent infrastructure.
2. **Evidence-first**: every conclusion should return to a passage in the book before we talk about cards or graphs.
3. **Local-first**: books are not copied or uploaded; indexes, notes, memory and caches stay on the local machine where possible.
4. **Human-in-the-loop**: annotations, long notes and memory require explicit intent; long notes go through draft review by default.
5. **Compose first**: cross-book research starts as agent composition of existing tools; only repeated structural gaps become product features.

## Data and privacy

- **Books**: not copied or uploaded.
- **Agent**: reading context, selections and tool arguments enter the current DSH session and are processed by the model you configured.
- **Translation**: only the selected or visible paragraphs are sent to the selected online translation service; the source text leaves this device, while translations are cached locally only and are not written to the companion conversation.
- **Local data**: settings, progress, session bindings, parse cache and translation cache live in `$DSH_HOME/dsh-readpilot/`; long notes live in the library `notes/`.
- **Backup**: includes annotations, long notes, prompt presets, memory, role cards, reading progress, tags/status/rating and companion settings; excludes books, workspaces, sessions and caches.

## Development and architecture

Requires Node 22.18+ and pnpm.

```bash
pnpm run verify
pnpm run smoke
```

`verify` covers typecheck, boundaries, build, test, sizes, docs, paths and the package check; `smoke` validates installation and the RPC surface in a throwaway `DSH_HOME`.

```text
index.ts                       Host entry
src/host/modules/<feature>/    Host modules: library, reading, notes, companion, translation, etc.
src/client/modules/<feature>/  Client modules: reader, library, notes, sidebar, etc.
src/shared/                    Shared contracts, Markdown, jump links and prompt rendering
```

See [docs/features/index.md](docs/features/index.md) for the feature list, [docs/decisions/](docs/decisions/) for architecture decisions, and [docs/roadmap.md](docs/roadmap.md) for what is next.

## License

[MIT](LICENSE)
