# Real editor tests

`editor-proofs.test.tsx`, `editor-events.test.tsx` and `editor-save.test.tsx` mount `Excalidraw` from this quark's `editor/`, through the same TypeScript paths as the build. The older `window.test.tsx` still substitutes the editor; these tests do not import it.

A new file needs `// @vitest-environment jsdom` and a side-effect import of `./editor/setup` before editor imports, then helpers from `./editor/harness`. The setup supplies `vitest-canvas-mock`, font and observer stubs, and a fixed viewport. The harness mounts the full editor, waits for initialization, records callbacks by value, and closes text sessions before unmounting. Store, history, reconciliation, actions, geometry and text editing run unchanged.

```tsx
// @vitest-environment jsdom
import "./editor/setup";
import { drag, mountEditor } from "./editor/harness";
import { box, element } from "./editor/fixtures";
import { expect, test } from "vitest";

test("moves a box", async () => {
  const { api, canvas, events } = await mountEditor([box()]);
  await drag(canvas, 350, 150, 40, 20);
  expect(element(api, "box")).toMatchObject({ x: 340, y: 120 });
  expect(events.filter((event) => event.kind === "durable"))
    .toMatchObject([{ elements: [{ id: "box" }] }]);
});
```

`pointer` waits for a real animation frame: the editor throttles pointer moves. `openText` also waits for its deferred focus and pointer listener. `typeText` delivers a textarea input; jsdom does not insert characters from key events. Controls are found by role/name; the canvas by its visible fallback text. The editor's existing `window.h` test hook exposes the snapshot and history for assertions.

`order(events)` records every callback as `[kind, ids, editingTextId, resizingId, newElementId, selectionDragging, isResizing]`. Increment ids are changed elements; `onChange` ids are the whole scene, including tombstones. Empty increment ids can still mean a selection change. Tests assert complete sequences, including repeated `onChange` calls. `labelledBox` uses the real binding code to normalize its arrow before history comparisons; undo regenerates version, nonce and timestamp.

With the builder home's PATH and MATTER_HOME from `AGENTS.md`, a focused run is:

```sh
VITEST_MAX_WORKERS=2 nice -n 19 matter-quark test test/editor-proofs.test.tsx test/editor-events.test.tsx test/editor-save.test.tsx
```

`editor-save.test.tsx` mounts the quark's own held board and Controller around the real editor, on Matter's test port, with a small store that answers commits by the backend's own rule (`kept`, `src/things.ts`) and publishes its state as the backend does. Stored things there carry a fractional `index`, as the editor writes them. It pins ordinary use: one person drawing and typing while another's copies arrive. It holds no test for an interleaving of two writers; `DESIGN.md` states those as limits.

These prove editor state and callbacks, not pixels, native font metrics, browser focus delivery, Matter windows or the rebuilt backend. The event tests force copies into the scene past the editor's merge to show what it would do then (a deletion under an open text comes back at the next key); the editor's merge, which the save uses (`ui/merge.ts`), never takes onto an open text.

The setup is a small adaptation of upstream's [setup](https://github.com/excalidraw/excalidraw/blob/82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5/setupTests.ts) and [test helpers](https://github.com/excalidraw/excalidraw/blob/82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5/packages/excalidraw/tests/test-utils.ts). No upstream application, server, clipboard or storage harness is needed here.
