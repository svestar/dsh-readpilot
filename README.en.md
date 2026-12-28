# ReadPilot

<img src="icon.svg" width="76" align="right" alt="ReadPilot">

A reading plugin for DSH (DeepSeek Harness) that gives the agent reading-domain capabilities: library and parsing, retrieval and locators, reading context, annotations and notes, reader actions and data access. The agent composes these capabilities for the task at hand.

[![npm version](https://img.shields.io/npm/v/dsh-readpilot.svg)](https://www.npmjs.com/package/dsh-readpilot) [![license](https://img.shields.io/badge/license-MIT-1f6f5c.svg)](LICENSE) · [Usage](USAGE.en.md) · [Changelog](CHANGELOG.md) · [中文](README.md)

## Two ways to read

| Way | Start from | Best for |
|---|---|---|
| Reading-first | Main reader + companion panel | Read first, ask the agent when a question comes up |
| Agent-first | Workspace conversation; open the sidebar reader when needed | Describe a goal first; the agent finds books and passages and organizes notes |

Both share book binding, reading context, tools and notes. The agent works through reading tools registered with the DSH Host; tool cards, reasoning and approvals are handled by the host.

## What the agent can do

The agent can read the current book, chapter, table of contents, notes and selection, search passages, build a whole-book digest, navigate the reader, create highlights or annotations, and manage long notes, memory, tags and reading status.

Read and search results include `locator`, `jumpUrl` and continuation data for returning to the source and continuing.

## Reading experience

- TXT, Markdown, EPUB and PDF.
- Original/reflow, scroll/paged, single/double page; scanned PDFs open page by page in original mode.
- Table of contents, search, bookmarks, page jumps and reading progress.
- Single-page reading in the workspace sidebar; a floating table of contents overlays the text without changing the layout.
- Select text to translate; the Translate toggle in the reading control bar adds inline bilingual text. A privacy confirmation appears on first use.

## Notes and memory

- Five highlight colors, annotations, bookmarks, filters and jumps.
- Annotations, long notes and memory are written only on explicit intent; long notes go through draft review by default.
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

Compatible with DSH `0.4.x` (from `0.4.0-rc.1`).

## Quick start

1. Open ReadPilot and choose a local book folder as the library.
2. Open a book and adjust the layout in Settings → Reading.
3. Reading-first: select text to highlight or annotate; enable Translate in the reading control bar for bilingual text; open the companion panel on the right.
4. Agent-first: describe a goal in a DSH workspace conversation and ask the agent to find a book, read a chapter, search a passage or organize notes; check the source in the sidebar reader.

Full steps: [USAGE.en.md](USAGE.en.md).

## Current boundaries

Current boundaries:

- `reader_search` uses literal search by default; semantic search is experimental, requiring configuration and consent under Library → Settings → External services & privacy plus “Semantic assist” in the search panel before hybrid retrieval runs, and it falls back to literal search when unavailable.
- Scanned PDFs have no OCR and open page by page in original mode.
- The agent can read chapters, progress, the table of contents, notes, selections and the **visible page text**; PDF/EPUB originals locate to a page only, so paragraph-level references inside an original page are still improving.
- Tasks are composed by the agent from existing capabilities; no fixed workflow is prescribed.

See [docs/roadmap.md](docs/roadmap.md) for the next steps.

## Data and privacy

- **Books**: not copied or uploaded.
- **Agent**: reading context, selections and tool arguments enter the current DSH session and are processed by the model you configured.
- **Translation**: only the selected or visible paragraphs are sent to the selected online translation service or auxiliary model; the source text leaves this device, while translations are cached locally only and are not written to the companion conversation.
- **Semantic search**: off by default; when enabled, only the query and the chapter chunks that need indexing go to the embeddings endpoint you configured, and the index stores vectors and positions only. Disable it or clear the index under Library → Settings → External services & privacy.
- **Local data**: settings, progress, session bindings, parse cache and translation cache live in `$DSH_HOME/dsh-readpilot/`; long notes live in the library `notes/`.
- **Backup**: includes annotations, long notes, prompt presets, memory, role cards, reading progress, tags/status/rating and companion settings; excludes books, workspaces, sessions and caches.

## Development and architecture

Requires Node `^24.22.3 || >=26.13.1` and pnpm; the plugin depends on the DSH `0.4.0-rc.1` host packages, and `engines.dsh` is `^0.4.0-rc.1`.

```bash
pnpm run verify
pnpm run smoke
```

`verify` covers typecheck, boundaries, build, test, sizes, docs, paths and the package check; `smoke` validates installation, bundle registration and profile composition in a throwaway `DSH_HOME`, not runtime activation or RPC.

```text
index.ts                       Host entry
src/host/modules/<feature>/    Host modules: library, reading, notes, companion, translation, etc.
src/client/modules/<feature>/  Client modules: reader, library, notes, sidebar, etc.
src/shared/                    Shared contracts, Markdown, jump links and prompt rendering
```

See [docs/features/index.md](docs/features/index.md) for the feature list, [docs/decisions/](docs/decisions/) for architecture decisions, and [docs/roadmap.md](docs/roadmap.md) for what is next.

## License

[MIT](LICENSE)
