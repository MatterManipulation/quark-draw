// @vitest-environment jsdom
import "./editor/setup";

import { CaptureUpdateAction } from "@excalidraw/element";
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import {
  type RemoteExcalidrawElement,
  reconcileElements,
} from "@excalidraw/excalidraw/data/reconcile";
import { expect, test } from "vitest";
import { box, element, labelledBox, text } from "./editor/fixtures";
import {
  act,
  drag,
  fireEvent,
  mountEditor,
  openText,
  order,
  pointer,
  screen,
  typeText,
} from "./editor/harness";

/** Copies forced into the scene outside undo, past the editor's merge (as a
 * merge that ignored what is being edited would), each a version ahead. */
const force = (
  api: Awaited<ReturnType<typeof mountEditor>>["api"],
  copies: readonly OrderedExcalidrawElement[],
) => {
  const byId = new Map(copies.map((each) => [each.id, each]));
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((each) => byId.get(each.id) ?? each),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
};

// Each row: callback, changed ids (all scene ids for onChange), edited text,
// resized element, new element, selection drag, resize flag. No callbacks are filtered.
const opened = [["change", "text", "text", null, null, false, false]];
const typed = [
  ["ephemeral", "text", "text", null, null, false, false],
  ["change", "text", "text", null, null, false, false],
  ["change", "text", "text", null, null, false, false],
];
const keyboardClose = [
  ["ephemeral", "", "text", null, null, false, false],
  ["change", "text", "text", null, null, false, false],
  ["durable", "text", null, null, null, false, false],
  ["change", "text", null, null, null, false, false],
  ["change", "text", null, null, null, false, false],
];

test.each(["Escape", "Ctrl+Enter", "textarea blur"])("text closed by %s", async (close) => {
  const { api, canvas, events } = await mountEditor([text()]);
  const textarea = await openText(canvas, 303, 110);
  expect(order(events.splice(0))).toEqual(opened);
  await typeText(textarea, "unfinished");
  expect(order(events.splice(0))).toEqual(typed);
  await act(async () => {
    if (close === "textarea blur") textarea.blur();
    else
      fireEvent.keyDown(textarea, {
        key: close === "Escape" ? "Escape" : "Enter",
        ctrlKey: close === "Ctrl+Enter",
      });
  });
  expect(order(events)).toEqual(close === "textarea blur" ? keyboardClose.slice(2) : keyboardClose);
  expect(element(api, "text")).toMatchObject({ originalText: "unfinished" });
  expect(events.find((event) => event.kind === "durable")?.elements).toMatchObject([
    { id: "text", originalText: "unfinished" },
  ]);
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("plain Enter keeps the text session open", async () => {
  const { canvas, events } = await mountEditor([text()]);
  const textarea = await openText(canvas, 303, 110);
  events.length = 0;
  fireEvent.keyDown(textarea, { key: "Enter" });
  expect(order(events)).toEqual([]);
  expect(window.h.state.editingTextElement?.id).toBe("text");
  // jsdom has no native text insertion; deliver the browser's resulting input.
  await typeText(textarea, "before\nnext line");
  expect(order(events)).toEqual(typed);
});

test("window blur alone leaves the text editor open", async () => {
  const { canvas, events } = await mountEditor([text()]);
  const textarea = await openText(canvas, 303, 110);
  await typeText(textarea, "draft");
  events.length = 0;
  fireEvent.blur(window);
  expect(order(events)).toEqual(opened);
  expect(window.h.state.editingTextElement?.id).toBe("text");
  expect(textarea.isConnected).toBe(true);
});

test("a style action durably captures half-typed words while text stays open", async () => {
  const { canvas, events } = await mountEditor([text()]);
  const textarea = await openText(canvas, 303, 110);
  await typeText(textarea, "half typed");
  expect(order(events.splice(0))).toEqual([...opened, ...typed]);
  const red = screen.getByRole("button", { name: "Stroke: Red" });
  await act(async () => {
    fireEvent.pointerDown(red, { pointerId: 1, pointerType: "mouse", button: 0 });
    red.focus();
    fireEvent.pointerUp(red, { pointerId: 1, pointerType: "mouse", button: 0 });
    fireEvent.click(red);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  expect(events.find((event) => event.kind === "durable")?.elements).toMatchObject([
    { id: "text", originalText: "half typed", strokeColor: "#e03131" },
  ]);
  expect(order(events.splice(0))).toEqual([
    ["durable", "text", "text", null, null, false, false],
    ["change", "text", "text", null, null, false, false],
  ]);
  expect(window.h.store.snapshot.elements.get("text")).toMatchObject({
    originalText: "half typed",
    strokeColor: "#e03131",
  });
  expect(window.h.state.editingTextElement?.id).toBe("text");
  // The properties interaction installs a window-blur submit listener.
  fireEvent.blur(window);
  expect(order(events)).toEqual([
    ["change", "text", null, null, null, false, false],
    ["change", "text", null, null, null, false, false],
  ]);
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("closing a growing box label carries text, box and attached arrow", async () => {
  const { api, canvas, events } = await mountEditor(labelledBox());
  const textarea = await openText(canvas, 350, 150);
  expect(order(events.splice(0))).toEqual([
    ["change", "arrow,box,text", "text", null, null, false, false],
  ]);
  await typeText(textarea, "one\ntwo\nthree\nfour\nfive\nsix");
  expect(order(events.splice(0))).toEqual([
    ["ephemeral", "arrow,box,text", "text", null, null, false, false],
    ["change", "arrow,box,text", "text", null, null, false, false],
    ["change", "arrow,box,text", "text", null, null, false, false],
  ]);
  fireEvent.keyDown(textarea, { key: "Escape" });
  expect(element(api, "box").height).toBeGreaterThan(100);
  expect(order(events)).toEqual([
    ["ephemeral", "", "text", null, null, false, false],
    ["change", "arrow,box,text", "text", null, null, false, false],
    ["durable", "arrow,box,text", null, null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
  ]);
  expect(
    events
      .find((event) => event.kind === "durable")
      ?.elements.map((each) => each.id)
      .sort(),
  ).toEqual(["arrow", "box", "text"]);
});

test.each([false, true])(
  "stored copy during text; next key after deletion resurrects (deleted: %s)",
  async (deleted) => {
    const { api, canvas, events } = await mountEditor([text()]);
    const original = element(api, "text");
    const textarea = await openText(canvas, 303, 110);
    await typeText(textarea, "draft");
    events.length = 0;
    await act(async () =>
      force(api, [{ ...original, x: 500, version: 50, versionNonce: 37, isDeleted: deleted }]),
    );
    expect(order(events.splice(0))).toEqual([
      ["ephemeral", "text", "text", null, null, false, false],
      ["change", "text", "text", null, null, false, false],
      ...(deleted ? [["change", "text", null, null, null, false, false]] : []),
    ]);
    expect(element(api, "text")).toMatchObject({ x: 500, isDeleted: deleted });
    expect(textarea.value).toBe("draft");
    expect(textarea.isConnected).toBe(true);
    await typeText(textarea, "draft!");
    expect(order(events.splice(0))).toEqual(
      deleted
        ? [
            ["ephemeral", "text", null, null, null, false, false],
            ["change", "text", null, null, null, false, false],
          ]
        : typed,
    );
    expect(element(api, "text")).toMatchObject({
      x: 500,
      originalText: "draft!",
      isDeleted: false,
    });
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(order(events)).toEqual(
      deleted
        ? [
            ["ephemeral", "text", null, null, null, false, false],
            ["change", "text", null, null, null, false, false],
            ["durable", "text", null, null, null, false, false],
            ["change", "text", null, null, null, false, false],
          ]
        : keyboardClose,
    );
  },
);

test.each([false, true])("stored copy during drag (move again: %s)", async (moveAgain) => {
  const { api, canvas, events } = await mountEditor([box()]);
  const original = structuredClone(element(api, "box"));
  await pointer(canvas, "down", 350, 150);
  await pointer(canvas, "move", 380, 150);
  events.length = 0;
  await act(async () => force(api, [{ ...original, x: 500, version: 50, versionNonce: 37 }]));
  expect(order(events.splice(0))).toEqual([
    ["ephemeral", "box", null, null, null, true, false],
    ["ephemeral", "", null, null, null, true, false],
    ["change", "box", null, null, null, true, false],
  ]);
  if (moveAgain) await pointer(canvas, "move", 400, 150);
  await pointer(canvas, "up", moveAgain ? 400 : 380, 150);
  expect(order(events)).toEqual([
    ...(moveAgain
      ? [
          ["ephemeral", "box", null, null, null, true, false],
          ["change", "box", null, null, null, true, false],
        ]
      : []),
    ["durable", moveAgain ? "box" : "", null, null, null, false, false],
    ["change", "box", null, null, null, false, false],
  ]);
  expect(element(api, "box").x).toBe(moveAgain ? 350 : 500);
});

test("a three-frame drag emits one element-bearing durable increment, on release", async () => {
  const { api, canvas, events } = await mountEditor([box()]);
  await pointer(canvas, "down", 350, 150);
  expect(order(events.splice(0))).toEqual([
    ["ephemeral", "", null, null, null, false, false],
    ["change", "box", null, null, null, false, false],
  ]);
  for (const x of [370, 390, 410]) {
    await pointer(canvas, "move", x, 150);
    expect(order(events.splice(0))).toEqual([
      ["ephemeral", "box", null, null, null, true, false],
      ["change", "box", null, null, null, true, false],
    ]);
  }
  await pointer(canvas, "up", 410, 150);
  expect(order(events)).toEqual([
    ["durable", "box", null, null, null, false, false],
    ["change", "box", null, null, null, false, false],
  ]);
  expect(element(api, "box")).toMatchObject({ x: 360, y: 100 });
});

test.each([false, true])(
  "ordinary reconciliation ignores an actively edited text (deleted: %s)",
  async (deleted) => {
    const { api, canvas, events } = await mountEditor([text()]);
    const remote = {
      ...element(api, "text"),
      x: 500,
      version: 500,
      versionNonce: 37,
      isDeleted: deleted,
    };
    const textarea = await openText(canvas, 303, 110);
    await typeText(textarea, "draft");
    events.length = 0;
    await act(async () =>
      api.updateScene({
        elements: reconcileElements(
          api.getSceneElementsIncludingDeleted(),
          [remote] as RemoteExcalidrawElement[],
          api.getAppState(),
        ),
        captureUpdate: CaptureUpdateAction.NEVER,
      }),
    );
    expect(element(api, "text")).toMatchObject({ x: 300, originalText: "draft", isDeleted: false });
    expect(order(events)).toEqual([
      ["ephemeral", "", "text", null, null, false, false],
      ["ephemeral", "text", "text", null, null, false, false],
      ["change", "text", "text", null, null, false, false],
    ]);
  },
);

test.each([false, true])(
  "ordinary reconciliation during a selection drag (move again: %s)",
  async (moveAgain) => {
    const { api, canvas, events } = await mountEditor([box()]);
    const remote = { ...element(api, "box"), x: 500, version: 500, versionNonce: 37 };
    await pointer(canvas, "down", 350, 150);
    await pointer(canvas, "move", 380, 150);
    events.length = 0;
    await act(async () =>
      api.updateScene({
        elements: reconcileElements(
          api.getSceneElementsIncludingDeleted(),
          [remote] as RemoteExcalidrawElement[],
          api.getAppState(),
        ),
        captureUpdate: CaptureUpdateAction.NEVER,
      }),
    );
    const arrival = order(events);
    expect(element(api, "box").x).toBe(500);
    events.length = 0;
    if (moveAgain) await pointer(canvas, "move", 400, 150);
    await pointer(canvas, "up", moveAgain ? 400 : 380, 150);
    expect(arrival).toEqual([
      ["ephemeral", "box", null, null, null, true, false],
      ["ephemeral", "", null, null, null, true, false],
      ["change", "box", null, null, null, true, false],
    ]);
    expect(order(events)).toEqual([
      ...(moveAgain
        ? [
            ["ephemeral", "box", null, null, null, true, false],
            ["change", "box", null, null, null, true, false],
          ]
        : []),
      ["durable", moveAgain ? "box" : "", null, null, null, false, false],
      ["change", "box", null, null, null, false, false],
    ]);
    expect(element(api, "box").x).toBe(moveAgain ? 350 : 500);
  },
);

test.each([false, true])(
  "closing a box label without growing it (existing: %s)",
  async (existing) => {
    const graph = labelledBox();
    const initial = existing
      ? graph
      : graph
          .filter((each) => each.id !== "text")
          .map((each) =>
            each.id === "box"
              ? { ...each, boundElements: [{ id: "arrow", type: "arrow" as const }] }
              : each,
          );
    const { api, canvas, events } = await mountEditor(initial);
    const textarea = await openText(canvas, 350, 150);
    const labelId = api.getAppState().editingTextElement?.id;
    if (!labelId) throw new Error("Box label was not opened");
    await typeText(textarea, "after");
    events.length = 0;
    fireEvent.keyDown(textarea, { key: "Escape" });
    const sceneIds = ["arrow", "box", labelId].sort().join(",");
    expect(order(events)).toEqual([
      ["ephemeral", "", labelId, null, null, false, false],
      ["change", sceneIds, labelId, null, null, false, false],
      [
        "durable",
        existing ? labelId : ["box", labelId].sort().join(","),
        null,
        null,
        null,
        false,
        false,
      ],
      ["change", sceneIds, null, null, null, false, false],
    ]);
    expect(element(api, "box").height).toBe(100);
  },
);

test("resizing reports its active element before the durable release", async () => {
  const { api, canvas, events } = await mountEditor([box()]);
  await act(async () => api.selection.select("box"));
  events.length = 0;
  await pointer(canvas, "down", 400, 200);
  await pointer(canvas, "move", 440, 230);
  await pointer(canvas, "up", 440, 230);
  expect(order(events)).toEqual([
    ["change", "box", null, "box", null, false, false],
    ["ephemeral", "box", null, "box", null, false, true],
    ["change", "box", null, "box", null, false, true],
    ["durable", "box", null, null, null, false, false],
    ["change", "box", null, null, null, false, false],
  ]);
  expect(element(api, "box")).toMatchObject({ width: 140, height: 130 });
});

test("drawing reports its new element before the durable release", async () => {
  const { api, canvas, events } = await mountEditor();
  fireEvent.click(screen.getByRole("button", { name: "Rectangle" }));
  events.length = 0;
  await pointer(canvas, "down", 300, 100);
  await pointer(canvas, "move", 400, 200);
  await pointer(canvas, "up", 400, 200);
  expect(api.getSceneElements()).toHaveLength(1);
  const drawnId = api.getSceneElements()[0]?.id;
  expect(order(events)).toEqual([
    ["ephemeral", drawnId, null, null, drawnId, false, false],
    ["change", drawnId, null, null, drawnId, false, false],
    ["ephemeral", drawnId, null, null, drawnId, false, false],
    ["change", drawnId, null, null, drawnId, false, false],
    ["durable", drawnId, null, null, null, false, false],
    ["change", drawnId, null, null, null, false, false],
  ]);
});

test("a copy of another thing taken outside undo leaves an unrelated drag out of the snapshot", async () => {
  const other = { ...box("other", 100), x: 600 };
  const { api, canvas, events } = await mountEditor([box(), other]);
  const before = structuredClone(element(api, "box"));
  await pointer(canvas, "down", 350, 150);
  await pointer(canvas, "move", 380, 150);
  events.length = 0;
  const taken = { ...element(api, "other"), version: 150, x: 700 };
  await act(async () => force(api, [taken]));
  expect(window.h.store.snapshot.elements.get("box")).toEqual(before);
  expect(window.h.store.snapshot.elements.get("other")).toEqual(taken);
  expect(events.every((event) => event.kind !== "durable")).toBe(true);
  events.length = 0;
  await pointer(canvas, "up", 380, 150);
  expect(
    events
      .filter((event) => event.kind === "durable")
      .flatMap((event) => event.elements.map((each) => each.id)),
  ).toEqual(["box"]);
});

test("a deleted bound label keeps its textarea and can return as an orphan", async () => {
  const { api, canvas, events } = await mountEditor(labelledBox());
  const stored = structuredClone(api.getSceneElementsIncludingDeleted()).map((each) => ({
    ...each,
    version: 50,
    isDeleted: true,
  }));
  const textarea = await openText(canvas, 350, 150);
  await typeText(textarea, "draft");
  events.length = 0;
  await act(async () => force(api, stored));
  const arrival = order(events.splice(0));
  await typeText(textarea, "draft!");
  const nextKey = order(events.splice(0));
  fireEvent.keyDown(textarea, { key: "Escape" });
  expect(arrival).toEqual([
    ["ephemeral", "arrow,box,text", "text", null, null, false, false],
    ["change", "arrow,box,text", "text", null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
  ]);
  expect(nextKey).toEqual([
    ["ephemeral", "text", null, null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
  ]);
  expect(order(events)).toEqual([
    ["ephemeral", "text", null, null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
    ["durable", "text", null, null, null, false, false],
    ["change", "arrow,box,text", null, null, null, false, false],
  ]);
  expect(api.getSceneElements().map((each) => each.id)).toEqual(["text"]);
  expect(element(api, "text")).toMatchObject({ containerId: "box", originalText: "draft!" });
});

const press = (
  target: HTMLElement,
  type: "keyDown" | "keyUp",
  key: string,
  modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {},
) =>
  act(async () => {
    fireEvent[type](target, { key, code: key === "z" ? "KeyZ" : key, ...modifiers });
  });

test("a move by arrow key is one undo step, however long the key is held", async () => {
  const { api, canvas } = await mountEditor(labelledBox());
  await drag(canvas, 350, 110, 80, 0);
  const dragged = element(api, "box").x;
  await press(canvas, "keyDown", "ArrowRight");
  await press(canvas, "keyUp", "ArrowRight");
  for (let held = 0; held < 3; held++) await press(canvas, "keyDown", "ArrowRight");
  await press(canvas, "keyUp", "ArrowRight");
  expect(element(api, "box").x).toBe(dragged + 4);
  const label = element(api, "text").x;

  await press(canvas, "keyDown", "z", { ctrlKey: true });
  expect(element(api, "box").x).toBe(dragged + 1);
  expect(element(api, "text").x).toBe(label - 3);
  await press(canvas, "keyDown", "z", { ctrlKey: true });
  expect(element(api, "box").x).toBe(dragged);
  // Then the drag before them.
  await press(canvas, "keyDown", "z", { ctrlKey: true });
  expect(element(api, "box").x).toBe(300);
});

test("a move by a key still held as the window loses focus is an undo step", async () => {
  const { api, canvas } = await mountEditor([box()]);
  await drag(canvas, 350, 110, 80, 0);
  await press(canvas, "keyDown", "ArrowRight");
  await act(async () => {
    fireEvent.blur(window);
  });
  await press(canvas, "keyDown", "z", { ctrlKey: true });
  expect(element(api, "box").x).toBe(380);
});

test("an arrow key that moves the caret in a text is no undo step", async () => {
  const { canvas } = await mountEditor([text()]);
  const textarea = await openText(canvas, 310, 110);
  await typeText(textarea, "half");
  const steps = window.h.history.undoStack.length;
  await press(textarea, "keyDown", "ArrowLeft");
  await press(textarea, "keyUp", "ArrowLeft");
  expect(window.h.history.undoStack).toHaveLength(steps);
});
