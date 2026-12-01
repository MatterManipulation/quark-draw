// @vitest-environment jsdom
import "./editor/setup";
import { newArrowElement, syncInvalidIndices } from "@excalidraw/element";
import type { ExcalidrawArrowElement, ExcalidrawElement } from "@excalidraw/element/types";
import { Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { pointFrom } from "@excalidraw/math";
import { act, render, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { readThing, tombstoneOf } from "../src/things.js";
import { tileFor } from "../ui/live-tile.js";
import { element } from "./editor/fixtures";

/** Every kind of thing a board holds. */
const KINDS = [
  "rectangle",
  "diamond",
  "ellipse",
  "stickynote",
  "text",
  "line",
  "arrow",
  "freedraw",
  "frame",
  "image",
  "embeddable",
];

/** What the store keeps of a deleted thing of `type` once its board was
 * opened again with nobody on it. */
const purged = (type: string, at: number): ExcalidrawElement => {
  const text = JSON.stringify({
    id: `gone-${type}`,
    type,
    version: 7,
    versionNonce: 3,
    isDeleted: true,
    index: `a${at}`,
    points: [
      [0, 0],
      [10, 10],
    ],
  });
  const thing = readThing(text);
  if (!thing) throw new Error("unreadable");
  return JSON.parse(tombstoneOf(thing)) as ExcalidrawElement;
};

test("a board opens with what is left of each kind of deleted thing", async () => {
  let api: ExcalidrawImperativeAPI | undefined;
  render(
    <Excalidraw
      initialData={{ elements: KINDS.map(purged), scrollToContent: true }}
      onExcalidrawAPI={(next) => {
        if (next) api = next;
      }}
    />,
  );
  await waitFor(() => expect(api?.getAppState().isLoading).toBe(false));
  expect(api?.getSceneElements()).toEqual([]);
});

test("a live item's tile is made as tall as its picture, and its arrow follows", async () => {
  const home = {
    quark: { id: "terminal", installation: "i", title: "Terminal" },
    kind: "terminal",
    id: "home",
    title: "Home",
  };
  // Twice its picture's width, with an arrow held at the middle of its lower edge.
  const tile = {
    ...tileFor(home as never, { x: 0, y: 0, width: 960, height: 600 }),
    id: "tile",
    boundElements: [{ type: "arrow" as const, id: "arrow" }],
  };
  const arrow = {
    ...newArrowElement({
      type: "arrow",
      x: 480,
      y: 900,
      width: 0,
      height: 300,
      points: [pointFrom(0, 0), pointFrom(0, -300)],
    }),
    id: "arrow",
    endBinding: { elementId: "tile", fixedPoint: [0.5, 1] as [number, number], mode: "orbit" },
  };
  let api: ExcalidrawImperativeAPI | undefined;
  render(
    <Excalidraw
      initialData={{ elements: syncInvalidIndices([tile, arrow] as never) }}
      onExcalidrawAPI={(next) => {
        if (next) api = next;
      }}
    />,
  );
  await waitFor(() => expect(api?.getAppState().isLoading).toBe(false));
  if (!api) throw new Error("no editor");
  const tip = () => {
    const line = element(api as ExcalidrawImperativeAPI, "arrow") as ExcalidrawArrowElement;
    return line.y + (line.points.at(-1)?.[1] ?? 0);
  };
  // A picture 284 tall at its own width of 480, shown at twice that.
  act(() => api?.fitLiveItem("tile", 284));
  expect(element(api, "tile")).toMatchObject({ width: 960, height: 568 });
  expect(tip()).toBeGreaterThan(568);
  expect(tip()).toBeLessThan(600);
  // Nothing else is fitted: only a live item has a picture.
  act(() => api?.fitLiveItem("arrow", 10));
  expect(element(api, "arrow").height).not.toBe(20);
});
