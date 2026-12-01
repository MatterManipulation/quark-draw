# Draw

A quark for Matter: boards a person and their agents draw on, with Excalidraw's editor, cloned into `editor/` and changed there. `DESIGN.md` says what it is for, what was decided and how it is built: read it first.

## Working here

- With npm 12 or later (Matter's own is in `<Matter home>/kit/<sha>/bin`) and the installed Matter's `bin` on PATH (`~/.matter/bin` by default): `npm install`, then `npm run validate` (type check, tests, Biome). `npm test` alone while iterating. `matter-quark link` after an npm install or a Matter update.
- The kit is under `node_modules/@matter/<package>/.kit/`: a path the contract names in `src/sdk/` or `src/testing/` is there (the test API is `@matter/testing/.kit/api.ts`).
- Run it in a throwaway Matter, never the person's: `home=$(matter-quark home)`, start Matter on it (macOS: `MATTER_HOME="$home" /Applications/Matter.app/Contents/MacOS/Matter`; Linux: `MATTER_HOME="$home" matter`), then `MATTER_HOME="$home" "$home/bin/matter-quark" dev` installs each change. `"$home/bin/matter-quark" mcp` connects you to that Matter: `matter_window_open` opens the quark, `matter_screenshot` shows you its window. Quit that Matter and remove the home when done.
- The editor's source is `editor/`, built with the rest of the quark: `tsconfig.json`'s `paths` point `@excalidraw/*` there, and Vitest reads them. `EDITOR.md` says which Excalidraw commit it was cloned at and lists every change since. Its CSS is the source (no SCSS) and is held to a quark's style rules, with its theme mapped to Matter's roles in `editor/excalidraw/css/styles.css`. Its fonts are files in `quark.json`'s `files`. `biome.json` turns the style and unused-code rules off for `editor/`.

## Where things are

- `src/service.ts` is the contract between the backend and the window: what a board is, its live content, and `commit`, the one door every change takes.
- `src/` is the backend: the boards, their things in SQLite, and what agents call.
- `ui/` is the window: the list of boards, every computer's, and one board drawn by the editor.
- `editor/` is the editor; `THIRD-PARTY-NOTICES.md` says whose its code, fonts and packages are.

## What it keeps to

- **One door.** Every change to a board, a window's or an agent's, ends in the write `BoardScene.commit` runs (`writerOf`, `src/scenes.ts`). Nothing else writes a board's things.
- **The backend holds no copy of Excalidraw's types.** A thing is the editor's JSON text. The few fields `commit` reads are read in one module, with a schema of exactly those fields; agents' tools read and make things with the editor's own code (`src/making.ts`), and an agent's raw elements are checked and completed by it (`src/elements.ts`).
- **Newest wins on the same thing** (`DESIGN.md` says what it costs). The save is what Excalidraw's collaboration client does, and nothing else: a window takes each stored copy that beats what it shows with the editor's own `restoreElements` and `reconcileElements`, outside the person's undo history (`ui/merge.ts`), and sends each thing whose copy beats the store's by version and nonce, never during a gesture and never the text being typed (`ui/BoardEditor.tsx`, `ui/scene.ts`). Both are asked again from what is there, not tracked. A case that needs two writers on related things in the same moment gets no code: a line under "Limits, stated" in `DESIGN.md` if a person could notice it.
- **An agent's act is made by the editor's code in the backend** (`src/tools.ts`, `src/making.ts`), never in a board's window. Matter's page only measures text and draws pictures, through asks the Controller answers (`src/page.ts`, `ui/pageAsks.ts`); the Controller, mounted only in Matter's own window of its computer, sends nothing: a board's edits go from the outbox with their computer's lasting call (`ui/outbox.ts`). The backend's import graph is held to a backend's rules: editor code it reaches starts no timers.
- **A lost change is never silent to an agent.** `commit` answers what lost; an agent's change is whole or fails `THING_CHANGED`, never answers "done" for a dropped change. A person's place shows the copy that won.
- **A change the editor needs is made in `editor/`** and listed in `EDITOR.md`. Its window is one bundle: no workers, no chunks loaded later, no fonts or files from the network.
- **Versioned saved boards.** A change to the store's shape raises its version, with a step from each older one after a copy; a store from a newer version, or in no format Draw wrote, is refused with its bytes left as they are.
- **What a person reads** follows Matter's rules: one short plain line, nothing said twice, no codes or paths.

## How we work

The standards are `node_modules/@matter/sdk/.kit/docs/building-quarks.md`; the contract is `quark-contract.md` beside it, and `matter_quark_guide` is the guide Matter's agent reads. Read the standards before changing code, tests, UI or text, and their Reviewing section before reviewing.

- `main` is what people install, and pushing it publishes. Work on a branch.
- A change in behaviour gets another agent's review before it merges. Fix what a person or an agent would plausibly hit, or what crosses a security boundary; the rest is one line in your report.
- Before "done", look at every surface you touched in a dev Matter, in every state, dark and light, narrow and wide. What a tool call leaves in a conversation is a surface: have an agent use the tools and read its whole reply.
- Agents and people do the same things. Every act on the work has its tool, one act per tool, and a tool's answer names what acts on it next. No tool for what only arranges the person's view. Only approvals stay the person's.
- Less machinery: the smallest change that makes the product true, also against a reviewer's fuller proposal. A rare edge gets a sentence, not code.
- A rebuild keeps what it had. Set the old tools and behaviours beside the new before calling it done, and say which would go.
- Versioned stored shapes. A shape that changes raises its version and brings each older one to it after a copy; a file from a newer version, or without one, is refused unchanged with a coded failure (the contract's A stored shape that changes, and A database of its own).
- No slop. Plain words, one idea per sentence, nothing said twice. An action is a plain verb and its object ("Generate name").
- The README is for someone choosing and using the quark; `AGENTS.md`, `DESIGN.md` and `docs/` are for building it. Tool descriptions, guidance and the skill change in the same commit as the behaviour.
- Never touch the person's own Matter, its home or any quark's data there. Stop only processes you started, by PID. Never print a secret.
- Say "done" or "confirmed" only for what you ran or traced, and say what you didn't run.

### Publishing

Matter's own marketplace (`MatterManipulation/quarks`) lists this repository. People install from `main`; `README.md` and any `screenshots/` make its page. Matter offers an update whenever `main` changes, whatever `version` says: raise the version in the push that publishes.
