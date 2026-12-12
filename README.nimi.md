# Developing Open Notebook for Nimi

This branch integrates [Open Notebook v1.16.0](https://github.com/lfnovo/open-notebook/releases/tag/v1.16.0) under the upstream MIT license. The app version comes from the root `package.json`. The frozen `pnpm-lock.yaml` and `uv.lock` select the JavaScript and Python packages. The root manifest specifies Node 24, pnpm 10 and Electron for the desktop build.

## Run the workspace

Install Node and the package manager specified in `package.json`. With a matching Nimi Home running, sign in and enable developer mode. From this directory, run the following commands.

```sh
pnpm install --frozen-lockfile
node scripts/nimi-uv.mjs sync --managed-python --python 3.12 --locked --group dev
pnpm run setup:backend
pnpm exec nimi-app dev --list-registrations
```

For an existing registration run `pnpm exec nimi-app dev --shell electron --resume <selector>` with the selector returned above. For a first run use `pnpm dev`. A new registration creates a separate workspace. Use the supervised renderer printed by the CLI for interaction checks.

The Host starts and stops the desktop renderer, SurrealDB and the Python worker. Use `pnpm run dev:web -- --realm local` for the companion with its declared HTTPS origin. Keep the desktop app running and approve the browser on the same account. The browser and Android use only the notebook routes declared in `nimi.app.yaml`. They do not launch a separate database.

## What owns each operation

- Open Notebook owns source extraction, notebooks, notes, LangGraph research, transformations, citations, speaker and episode profiles, audio assembly and file delivery.
- App Shell owns account and model selection through its side button. A signed-in scope binds the renderer to a workspace. Revocation clears the view and cached data. A retained browser view can hold a draft while disconnected.
- The Python service uses notebook model records as task references. The Host uses the chosen writing, embedding, transcription or narration configuration when it executes each operation. Changing a voice or editing a briefing is part of podcast production. Provider credentials stay with Nimi.
- Compare vectors only inside the embedding space returned by Runtime. Rebuild earlier indexes after changing embedding models.
- A workspace reference in Nimi storage selects the database and media directory. The Host adds its private transport header outside renderer JavaScript. Keep the worker on loopback. A failed command or interrupted episode requires an explicit retry.

## Verify a change

```sh
pnpm exec nimi-app check --production
pnpm exec nimi-app check --storefront --production
pnpm --dir frontend exec tsc --noEmit
pnpm exec tsc --noEmit -p tsconfig.electron.json
pnpm --dir frontend lint
pnpm run build
pnpm run build:web:release
pnpm run build:mobile
pnpm run test:app
```

Build a native package on its target OS, for example `pnpm exec nimi-app build --target windows-x86_64 --production`. The mobile build produces web assets. Android device checks and installed desktop upgrades require separate runs.

For an interactive check, add a source, ask a question, follow its citation, save a note and try a keyword search. Check that switching the writing model preserves a draft. Verify an embedding change with an index rebuild. Create a speaker and an episode, play the MP3, then reconnect the browser and verify the same notebook. Use test material that can be shared with the selected model.

Earlier release measurements and candidate-specific setup are available in this file's Git history. Use the current manifest and build commands for new acceptance runs.
