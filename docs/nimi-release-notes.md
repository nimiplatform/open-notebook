# 1.15.4

- A notebook checks its workspace when the Web page opens, including when a previous session ended while the page was loading.

# 1.15.3 — Research and narration across devices

- Switch writing models in a notebook chat and continue asking about earlier answers without losing the conversation or its source references.
- Choose writing, embedding, transcription and narration models in Nimi Center. Pick speakers and voices when preparing a podcast.
- Keep editing a chat draft during a brief browser disconnection and send it after reconnecting to the notebook on your PC.
- Includes the Open Notebook 1.16.0 update.

# 1.15.2 — Bilingual Storefront, Offline `tiktoken` Cache & Podcast Language Menu Fix

- Adds full bilingual (`en` / `zh`) Nimi App Storefront metadata, introductions (`NIMI_APP.md` and `NIMI_APP.zh.md`), `research-learning` category, highlights, tags, and static 16:9 product cover and gallery media packaged via `app-tools@0.16.0-rc.15` (`storefront-media.zip` distributed separately from `.nimiapp`).
- Upgrades to `@nimiplatform/sdk` `0.24.0-rc.11`, `@nimiplatform/kit` `0.24.0-rc.18`, and `@nimiplatform/app-tools` `0.16.0-rc.15`, bundles the Electron main process as a pure single-file ESM module without redundant root `node_modules` staging, and packs `.nimiapp` with deterministic bounded Deflate compression.
- Bundles a SHA-256-verified `o200k_base` `tiktoken` cache inside both source checkouts and packaged `notebook-worker` binaries so first-run context token counting works reliably offline without outbound downloads.
- Fixes the podcast Episode Profile language selector by unifying `@radix-ui/react-dismissable-layer`, removing closed-state unmount delay, and supplying fallback language choices so pressing `Escape` closes only the menu without locking dialog pointer events.

# 1.15.1 — Upstream 1.15.1 sync, workspace Integration & static Web companion

Syncs upstream Open Notebook `v1.15.1` (`0c1e7abbd`) including duplicate source checks, grouped vector/text search, view-timestamp preservation, Docling vision endpoint settings, chat session guards, and podcast audio/speaker profile fixes while retaining Nimi SDK/Kit boundaries and Runtime `embedding_space`. Upgrades to public Nimi App Tools `0.16.0-rc.10`, SDK `0.24.0-rc.10`, and Kit/native `0.24.0-rc.16`, providing the `io.github.nimiplatform.open-notebook.workspace.v1` Integration surface required by the static-hosted Web companion (`open-notebook`).

# 1.14.7 — Windows installed renderer startup

Forwards Windows `SystemRoot` to the packaged Next server's Electron utility
process so its loopback listener can start. Other Host environment variables
remain isolated. An early renderer exit now fails promptly; startup errors are
shown and the Host exits instead of remaining windowless. A real Electron
regression checks networking, environment isolation, stop and early exit.
Installed business acceptance is pending.

# 1.14.6 — Windows worker support

Loads the Python business modules before starting the blocking input reader, fixing the reproduced Windows numerical-DLL startup deadlock. Reuses the pinned, digest-verified SurrealDB executable instead of rewriting it while the App is running. Serialized Host failures keep their readable message during authorization polling. Uses public SDK 0.21.0, Kit/native 0.19.3 and App Tools 0.12.2. Windows supervised file processing, embeddings, cited chat and the packaged Python/SurrealDB startup checks passed. Installed acceptance of this candidate remains NOT-VERIFIED.

# Nimi release 1.14.5 — Source Runtime support for Catalog Apps

Updates the frozen public npm dependency to Kit/native 0.19.2. The installed App keeps its published native carrier and can connect to a source-development Runtime when launched through Home. Native peer identity checks and Runtime-owned installed-source, session and App Access admission remain mandatory. Production Runtime trust remains unchanged; invalid source Runtime observations fail closed without fallback. SDK 0.21.0, App Tools 0.12.0 and the existing App business workflows are retained.

# Nimi release 1.14.4

Uses published SDK 0.21.0, Kit 0.19.0 and App Tools 0.12.0 with frozen npm locks. Document/query embedding purposes and shared public speech Job observation are preserved. Fresh build hosts bootstrap uv, use managed Python 3.12 and prepare the pinned SurrealDB binary. Standard file URIs and episode paths work across declared macOS arm64 and Windows x86_64 targets. Signing discovery bounds concurrent file reads while retaining strict signature verification.

Real Desktop-supervised source indexing, grounded chat and generated podcast playback were exercised on macOS. Windows interactive workflows remain NOT-VERIFIED.

# Nimi 开发适配

## 1.14.1

- 修复安装版本的后端启动失败问题。
- 启动失败后等待手动重试，避免反复创建后台进程。
- 保留已有笔记本、模型配置与媒体存储。

## 1.14.0

- 保留 Open Notebook 的资料、笔记、检索、对话、转换和播客工作流。
- 授权、模型配置与 AI 调用接入 Nimi SDK/Kit。
- 向量索引保留 Runtime 的空间标识，避免混用不同模型的向量。
- 当前不向其他 App 或 Agent 注册业务 Integration 操作。

这份记录描述本地开发版本，不代表公开发布或 Catalog 安装验收。
