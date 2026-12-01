// @vitest-environment jsdom
// The editor's own merge as a place takes the store's copies with it
// (`takeStored`, `ui/merge.ts`): its restore, `reconcileElements` and
// `updateScene` outside undo, in the real editor.
import "./editor/setup";

import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import { expect, test } from "vitest";
import { takeStored } from "../ui/merge.js";
import { revisions } from "../ui/scene.js";
import { box, content, element, labelledBox } from "./editor/fixtures";
import { act, drag, fireEvent, mountEditor, pointer, screen } from "./editor/harness";

/** The place takes `copies` as the store's. */
const take = (
  api: Parameters<typeof takeStored>[0],
  copies: readonly OrderedExcalidrawElement[],
) => {
  const things = Object.fromEntries(copies.map((each) => [each.id, JSON.stringify(each)]));
  takeStored(api, things, revisions(things));
};

/** The store's copies of what `api` shows, ahead of it by `ahead` versions. */
const ahead = (
  api: { getSceneElementsIncludingDeleted(): readonly OrderedExcalidrawElement[] },
  by: number,
  extra: Partial<OrderedExcalidrawElement> = {},
) =>
  structuredClone(api.getSceneElementsIncludingDeleted()).map((each) => ({
    ...each,
    version: each.version + by,
    versionNonce: 37,
    ...extra,
  })) as OrderedExcalidrawElement[];

test.each([false, true])(
  "takes newer stored copies outside undo; the next drag and undo/redo work (bindings: %s)",
  async (bound) => {
    const { api, canvas, events } = await mountEditor(bound ? labelledBox() : [box()]);
    await drag(canvas, 350, 110, 80, 0);
    expect(element(api, "box").x).toBe(380);
    const historyLength = window.h.history.undoStack.length;
    // Another's recolour of what is shown, kept by the store meanwhile.
    const stored = ahead(api, 50, { strokeColor: "#e03131" });
    const storedBytes = JSON.stringify(stored);
    events.length = 0;
    await act(async () => take(api, stored));
    expect(content(api.getSceneElementsIncludingDeleted())).toEqual(content(stored));
    expect(content([...window.h.store.snapshot.elements.values()])).toEqual(content(stored));
    // Taking adds no undo entry and is no finished change.
    expect(window.h.history.undoStack).toHaveLength(historyLength);
    expect(events.some((event) => event.kind === "durable")).toBe(false);
    events.length = 0;
    await drag(canvas, 430, 110, 40, 20);
    const finished = structuredClone(api.getSceneElementsIncludingDeleted());
    expect(element(api, "box")).toMatchObject({ x: 420, y: 120, strokeColor: "#e03131" });
    const durable = events.filter((event) => event.kind === "durable");
    expect(durable).toHaveLength(1);
    expect(durable[0]?.elements.map((each) => each.id).sort()).toEqual(
      bound ? ["arrow", "box", "text"] : ["box"],
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(content(api.getSceneElementsIncludingDeleted())).toEqual(content(stored));
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(content(api.getSceneElementsIncludingDeleted())).toEqual(content(finished));
    // The copies given stay as they were across scene changes and history.
    expect(JSON.stringify(stored)).toBe(storedBytes);
  },
);

test.each([false, true])(
  "takes newer deletions; later edits and undo/redo keep them deleted (bindings: %s)",
  async (bound) => {
    const { api, canvas, events } = await mountEditor(bound ? labelledBox() : [box()]);
    await drag(canvas, 350, 110, 80, 0);
    const stored = ahead(api, 50, { isDeleted: true });
    await act(async () => take(api, stored));
    expect(api.getSceneElements()).toEqual([]);
    expect(content([...window.h.store.snapshot.elements.values()])).toEqual(content(stored));
    fireEvent.click(screen.getByRole("button", { name: "Rectangle" }));
    events.length = 0;
    await pointer(canvas, "down", 550, 300);
    await pointer(canvas, "move", 650, 400);
    await pointer(canvas, "up", 650, 400);
    const drawn = api.getSceneElements();
    expect(drawn).toHaveLength(1);
    expect(
      events
        .filter((event) => event.kind === "durable")
        .map((event) => event.elements.map((each) => each.id)),
    ).toEqual([drawn.map((each) => each.id)]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(api.getSceneElements()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(content(api.getSceneElements())).toEqual(content(drawn));
  },
);

test("a copy that loses by the editor's rule, or touches what is being drawn, is not taken", async () => {
  const { api, canvas } = await mountEditor([box()]);
  const mine = element(api, "box");
  const behind = { ...structuredClone(mine), x: 0, versionNonce: mine.versionNonce + 1 };
  const older = { ...structuredClone(mine), x: 0, version: mine.version - 1 };
  await act(async () => {
    take(api, [behind as OrderedExcalidrawElement]);
    take(api, [older as OrderedExcalidrawElement]);
  });
  expect(element(api, "box").x).toBe(300);
  fireEvent.click(screen.getByRole("button", { name: "Rectangle" }));
  await pointer(canvas, "down", 550, 300);
  await pointer(canvas, "move", 650, 400);
  const drawing = window.h.state.newElement;
  if (!drawing) throw new Error("a thing is being drawn");
  const over = { ...structuredClone(drawing), x: 0, version: drawing.version + 50 };
  await act(async () => take(api, [over as OrderedExcalidrawElement]));
  await pointer(canvas, "up", 650, 400);
  expect(element(api, drawing.id).x).toBe(550);
});
