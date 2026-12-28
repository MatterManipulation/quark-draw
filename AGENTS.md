# Draw

Boards a person and agents draw on, built on Excalidraw in `editor/`. Code, types, Biome, and tests are the reference.

- **No agent-facing prose docs:** do not create or expand `AGENTS.md`, `DESIGN.md`, `EDITOR.md`, or internal `docs/` maps or checklists without checking with Alex first.

## Working here

- With npm 12+ and `~/.matter/bin` on `PATH`: `npm install`, `npm run validate` (`npm test` while iterating; `matter-quark link` after installs or Matter updates). Kit docs live under `node_modules/@matter/sdk/.kit/docs/` (`quark-contract.md`, `building-quarks.md`).
- **Throwaway Matter only:** `home=$(matter-quark home)`, start Matter with `MATTER_HOME="$home"`, then `MATTER_HOME="$home" "$home/bin/matter-quark" dev` and `"$home/bin/matter-quark" mcp`. Never touch `~/.matter` or the person's Matter; stop only processes you started, by PID; never print secrets.
- **Real-editor tests:** see `test/README.md` (`VITEST_MAX_WORKERS=2` for focused runs).

## Non-obvious traps

- Excalidraw lives in `editor/` (`tsconfig.json` maps `@excalidraw/*` there; `biome.json` disables style/unused rules for `editor/`). Make editor changes directly in `editor/`.
- The window is one bundle: no workers, lazy chunks, or network fonts/files (fonts live in `quark.json`'s `files`).
- Every board write goes through `BoardScene.commit` (`src/scenes.ts`). Agent acts run in the backend (`src/tools.ts`, `src/making.ts`), never in the window; backend-imported editor code must not start timers.
- Lost agent writes must fail `THING_CHANGED`, never succeed silently.

## Git and publishing

- Work on a branch; commit locally, push only when asked. Keep tool descriptions, failure guidance, and `skills/` updated with behavior changes.
- `MatterManipulation/quarks` pins a commit: raise `version`, merge to `main`, then move the pin.
