// @vitest-environment jsdom
import "./editor/setup";

import { arrayToMap } from "@excalidraw/common";
import {
  ElementsDelta,
  fixBindingsAfterDeletion,
  newArrowElement,
  newElement,
  newFrameElement,
  newTextElement,
  syncInvalidIndices,
} from "@excalidraw/element";
import type { ExcalidrawElement, SceneElementsMap } from "@excalidraw/element/types";
import { pointFrom } from "@excalidraw/math";
import { expect, test, vi } from "vitest";
import { content } from "./editor/fixtures";

const sceneMap = (elements: readonly ExcalidrawElement[]) =>
  arrayToMap(elements) as SceneElementsMap;

/** `groups` frames, each with two labelled boxes joined by a labelled arrow and an elbow arrow. */
function board(groups: number) {
  const elements = Array.from({ length: groups }, (_, group) => {
    const id = (name: string) => `${name}-${group}`;
    const y = group * 400;
    const frame = {
      ...newFrameElement({ x: -50, y: y - 50, width: 600, height: 300 }),
      id: id("frame"),
    };
    const label = (name: string, containerId: string) => ({
      ...newTextElement({
        x: 0,
        y,
        text: name,
        containerId,
        textAlign: "center",
        verticalAlign: "middle",
      }),
      id: id(name),
      frameId: frame.id,
    });
    const box = (name: string, x: number) => ({
      ...newElement({ type: "rectangle", x, y, width: 150, height: 90 }),
      id: id(name),
      frameId: frame.id,
      boundElements: [
        { type: "arrow" as const, id: id("arrow") },
        { type: "arrow" as const, id: id("elbow") },
        { type: "text" as const, id: id(`${name}Label`) },
      ],
    });
    const arrow = (name: string, elbowed: boolean) => ({
      ...newArrowElement({
        type: "arrow",
        elbowed,
        x: 160,
        y: y + 45,
        points: [pointFrom(0, 0), pointFrom(180, 30)],
        endArrowhead: "arrow",
      }),
      id: id(name),
      frameId: frame.id,
      startBinding: { elementId: id("from"), fixedPoint: [1.03, 0.5001], mode: "orbit" },
      endBinding: { elementId: id("to"), fixedPoint: [-0.03, 0.5001], mode: "orbit" },
      boundElements: elbowed ? null : [{ type: "text", id: id("arrowLabel") }],
    });
    return [
      box("from", 0),
      label("fromLabel", id("from")),
      box("to", 350),
      label("toLabel", id("to")),
      arrow("arrow", false),
      label("arrowLabel", id("arrow")),
      arrow("elbow", true),
      frame,
    ] as ExcalidrawElement[];
  }).flat();
  const placed = sceneMap(syncInvalidIndices(elements));
  // twice: an arrow's label is laid out before the arrow
  ElementsDelta.redrawElements(placed, placed);
  ElementsDelta.redrawElements(placed, placed);
  return [...placed.values()];
}

/** `before` with everything moved, and what is in `deleted` deleted as the editor does. */
function moved(before: readonly ExcalidrawElement[], deleted: readonly string[] = []) {
  const after = structuredClone(before).map((each) => ({
    ...each,
    x: each.x + 40,
    y: each.y + 25,
    isDeleted: deleted.includes(each.id),
    version: each.version + 1,
    versionNonce: each.versionNonce + 1,
  })) as ExcalidrawElement[];
  fixBindingsAfterDeletion(
    after,
    after.filter((each) => each.isDeleted),
  );
  return after;
}

/** What `elements` show, to a thousandth; undo may list what is bound to a box in another order. */
const shown = (elements: Iterable<ExcalidrawElement>) =>
  JSON.parse(
    JSON.stringify(
      content(
        [...elements].map((each) => ({
          ...each,
          boundElements: each.boundElements?.toSorted((a, b) => a.id.localeCompare(b.id)) ?? null,
        })),
      ),
      (_, value) => (typeof value === "number" ? Math.round(value * 1000) / 1000 : value),
    ),
  );

const apply = (delta: ElementsDelta, elements: SceneElementsMap) =>
  delta.applyTo(elements, elements, {
    excludedProperties: new Set(["version", "versionNonce"]),
  })[0];

test("undo and redo of moving everything and deleting a box put arrows, labels and bindings back", () => {
  const before = board(3);
  const after = moved(before, ["to-1", "toLabel-1"]);
  const act = ElementsDelta.calculate(sceneMap(before), sceneMap(after));

  const undone = apply(act.inverse(), sceneMap(after));
  expect(shown(undone.values())).toEqual(shown(before));

  const redone = apply(act, undone);
  expect(shown(redone.values())).toEqual(shown(after));
});

test("undo of moving everything does work in step with the board, not with its square", () => {
  const writes = (groups: number) => {
    const before = board(groups);
    const after = sceneMap(moved(before));
    const undo = ElementsDelta.calculate(sceneMap(before), after).inverse();
    const set = vi.spyOn(Map.prototype, "set");
    apply(undo, after);
    const count = set.mock.calls.length;
    set.mockRestore();
    return count;
  };
  expect(writes(40) / writes(10)).toBeLessThan(5);
});
