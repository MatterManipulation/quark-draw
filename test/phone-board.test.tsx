// @vitest-environment jsdom
// A board in the hand, in the real editor: its tools are in Matter's bar and Undo in the page's
// head, with no toolbar or menu of the editor's own; and drawing with a finger draws none of it anew.
import "./editor/setup";
import { Excalidraw } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, PhoneUI } from "@excalidraw/excalidraw/types";
import { testFrame } from "@matter/testing";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { underway } from "../ui/merge.js";
import { PhoneBoard } from "../ui/PhoneBoard.js";
import { box } from "./editor/fixtures";
import { drag, pointer } from "./editor/harness";

afterEach(cleanup);

/** The editor as a board has it in the hand, and how often its controls were drawn. */
async function phoneBoard(elements: readonly ReturnType<typeof box>[] = []) {
  const frame = testFrame({ hand: true });
  let api: ExcalidrawImperativeAPI | undefined;
  let drawn = 0;
  const phone = (ui: PhoneUI) => {
    drawn += 1;
    return <PhoneBoard ui={ui} acts={[]} onAdd={() => {}} />;
  };
  render(
    frame.wrap(
      <Excalidraw
        initialData={{ elements }}
        onExcalidrawAPI={(value) => {
          api = value ?? undefined;
        }}
        renderPhoneUI={phone}
      />,
    ),
  );
  await waitFor(() => {
    if (!api || api.getAppState().isLoading) throw new Error("Editor has not initialized");
  });
  if (!api) throw new Error("Editor did not publish its API");
  return {
    api,
    frame,
    canvas: screen.getByText("Drawing board"),
    drawn: () => drawn,
    /** The page's "…" and glyph, by their words. */
    said: (words: string) => {
      const { actions, more } = frame.actions();
      const found = [...actions, ...more.flat()].find((each) => each.label === words);
      if (!found || !("onSelect" in found)) throw new Error(`Nothing is called ${words}`);
      return found;
    },
  };
}
/** One of several fingers on the board. */
const finger = (
  canvas: HTMLElement,
  id: number,
  phase: "Down" | "Move" | "Up",
  x: number,
  y: number,
) =>
  act(async () => {
    fireEvent[`pointer${phase}`](canvas, {
      clientX: x,
      clientY: y,
      pointerId: id,
      pointerType: "touch",
      button: 0,
      buttons: phase === "Up" ? 0 : 1,
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
const press = (name: string) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));

test("the bar holds the tools, and the editor's own toolbar, menu and top row are gone", async () => {
  const { api } = await phoneBoard();
  const bar = screen.getByRole("region", { name: "Tools" });
  expect(
    [...bar.querySelectorAll("button")].map((each) => each.getAttribute("aria-label")),
  ).toEqual(["Select", "Pen", "Rectangle", "Text", "Eraser", "Colour"]);
  expect(document.querySelector(".mobile-toolbar, .App-toolbar, .main-menu-trigger")).toBeNull();
  await press("Pen");
  expect(api.getAppState().activeTool.type).toBe("freedraw");
  expect(screen.getByRole("button", { name: "Pen" }).getAttribute("aria-pressed")).toBe("true");
});

test("the shape tool pressed again offers the others, and stays at the one picked", async () => {
  const { api } = await phoneBoard();
  await press("Rectangle");
  await press("Rectangle");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Arrow" })));
  expect(api.getAppState().activeTool.type).toBe("arrow");
  expect(screen.getByRole("button", { name: "Arrow" }).getAttribute("aria-pressed")).toBe("true");
});

test("a finger's stroke draws the controls anew at its ends, never as it moves", async () => {
  const { canvas, api, drawn } = await phoneBoard();
  await press("Pen");
  await pointer(canvas, "down", 200, 200);
  await pointer(canvas, "move", 205, 205);
  const before = drawn();
  for (let step = 1; step <= 20; step += 1)
    await pointer(canvas, "move", 205 + step * 8, 205 + step * 4);
  expect(drawn()).toBe(before);
  await pointer(canvas, "up", 365, 285);
  expect(api.getSceneElements().map((each) => each.type)).toEqual(["freedraw"]);
});

test("Undo is the head's glyph, off until there is something to undo, and Redo is in the menu", async () => {
  const { canvas, api, said } = await phoneBoard();
  expect(said("Undo").disabled).toBe("Nothing to undo");
  await press("Rectangle");
  await drag(canvas, 200, 200, 120, 80);
  expect(api.getSceneElements()).toHaveLength(1);
  await act(async () => said("Undo").onSelect());
  expect(api.getSceneElements()).toHaveLength(0);
  await act(async () => said("Redo").onSelect());
  expect(api.getSceneElements()).toHaveLength(1);
});

test("a colour picked in its sheet is the next thing's", async () => {
  const { canvas, api } = await phoneBoard();
  await press("Colour");
  await act(async () =>
    fireEvent.click(screen.getAllByRole("button", { name: "Red" })[0] as HTMLElement),
  );
  await press("Rectangle");
  await drag(canvas, 200, 200, 120, 80);
  expect(api.getSceneElements()[0]?.strokeColor).toBe("#e03131");
});

test("what is selected can be duplicated and deleted from the page's menu", async () => {
  const { canvas, api, said } = await phoneBoard([box()]);
  expect(() => said("Delete")).toThrow();
  await pointer(canvas, "down", 350, 150);
  await pointer(canvas, "up", 350, 150);
  await act(async () => said("Duplicate").onSelect());
  expect(api.getSceneElements()).toHaveLength(2);
  await act(async () => said("Delete").onSelect());
  expect(api.getSceneElements()).toHaveLength(1);
});

test("two fingers that zoom leave no gesture under way, so what is done next is saved", async () => {
  const { canvas, api } = await phoneBoard([box()]);
  await press("Select");
  await finger(canvas, 1, "Down", 500, 400);
  await finger(canvas, 2, "Down", 600, 500);
  await finger(canvas, 2, "Move", 700, 600);
  await finger(canvas, 2, "Up", 700, 600);
  await finger(canvas, 1, "Up", 500, 400);
  expect(api.getAppState().zoom.value).toBeGreaterThan(1);
  expect(underway(api.getAppState())).toBe(false);
});

test("a second finger ends a stroke where the first one is", async () => {
  const { canvas, api } = await phoneBoard();
  await press("Pen");
  await finger(canvas, 1, "Down", 200, 200);
  for (let step = 1; step <= 20; step += 1)
    await finger(canvas, 1, "Move", 200 + step * 4, 200 + step * 2);
  await finger(canvas, 2, "Down", 700, 600);
  await finger(canvas, 2, "Up", 700, 600);
  await finger(canvas, 1, "Up", 280, 240);
  const [stroke, ...others] = api.getSceneElements();
  expect(others).toEqual([]);
  expect([stroke?.width, stroke?.height]).toEqual([80, 40]);
});

/** Two fingers put down with `tool` chosen, the first moved a little by then, spread and lifted. */
async function pinch(tool: "arrow" | "line" | "stickynote" | "rectangle" | "frame" | "text") {
  const board = await phoneBoard([box()]);
  const { canvas, api } = board;
  await act(async () => api.setActiveTool({ type: tool }));
  // At the box there is, which an arrow would hold on to.
  await finger(canvas, 1, "Down", 350, 150);
  await finger(canvas, 1, "Move", 354, 153);
  await finger(canvas, 2, "Down", 600, 500);
  await finger(canvas, 2, "Move", 700, 600);
  await finger(canvas, 2, "Up", 700, 600);
  await finger(canvas, 1, "Up", 354, 153);
  return board;
}

test.each(["arrow", "line", "stickynote", "rectangle", "frame", "text"] as const)(
  "two fingers that zoom with %s chosen leave nothing on the board",
  async (tool) => {
    const { api, said } = await pinch(tool);
    expect(api.getAppState().zoom.value).toBeGreaterThan(1);
    expect(api.getSceneElements().map((each) => each.type)).toEqual(["rectangle"]);
    expect(api.getSceneElements()[0]?.boundElements ?? []).toEqual([]);
    expect(document.querySelector("textarea")).toBeNull();
    expect(underway(api.getAppState())).toBe(false);
    expect(said("Undo").disabled).toBe("Nothing to undo");
    expect(api.getAppState().activeTool.type).toBe(tool);
  },
);

test("two fingers that zoom with Text chosen on empty ground write nothing", async () => {
  const { canvas, api } = await phoneBoard();
  await act(async () => api.setActiveTool({ type: "text" }));
  await finger(canvas, 1, "Down", 300, 300);
  await finger(canvas, 2, "Down", 500, 400);
  await finger(canvas, 2, "Up", 500, 400);
  await finger(canvas, 1, "Up", 300, 300);
  expect(api.getSceneElements()).toEqual([]);
  expect(document.querySelector("textarea")).toBeNull();
});

test.each(["arrow", "rectangle"] as const)(
  "a second finger keeps a drawn %s as the first one left it",
  async (tool) => {
    const { canvas, api } = await phoneBoard();
    await act(async () => api.setActiveTool({ type: tool }));
    await finger(canvas, 1, "Down", 200, 200);
    for (let step = 1; step <= 20; step += 1)
      await finger(canvas, 1, "Move", 200 + step * 4, 200 + step * 2);
    await finger(canvas, 2, "Down", 700, 600);
    await finger(canvas, 2, "Up", 700, 600);
    await finger(canvas, 1, "Up", 280, 240);
    const [drawn, ...others] = api.getSceneElements();
    expect(others).toEqual([]);
    expect([drawn?.width, drawn?.height]).toEqual([80, 40]);
  },
);

test("the thickness shown is what is selected has, not what was drawn last", async () => {
  const { canvas, api } = await phoneBoard([{ ...box(), strokeWidth: 4 }]);
  expect(api.getAppState().currentItemStrokeWidthKey).toBe("medium");
  await finger(canvas, 1, "Down", 350, 150);
  await finger(canvas, 1, "Up", 350, 150);
  await press("Colour");
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Bold" }).checked).toBe(true);
});
