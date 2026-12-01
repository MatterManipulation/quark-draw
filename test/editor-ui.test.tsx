// @vitest-environment jsdom
import "./editor/setup";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { CommandPalette, Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { box, labelledBox } from "./editor/fixtures";
import { openText } from "./editor/harness";

async function boards(
  count = 1,
  elements: readonly ExcalidrawElement[] = [box()],
  children?: ReactNode,
) {
  const apis: ExcalidrawImperativeAPI[] = [];
  const views = Array.from({ length: count }, (_, index) =>
    render(
      <Excalidraw
        initialData={{ elements }}
        onExcalidrawAPI={(api) => {
          if (api) apis[index] = api;
        }}
      >
        {children}
      </Excalidraw>,
    ),
  );
  await waitFor(() => {
    expect(apis.length).toBe(count);
    for (const api of apis) expect(api.getAppState().isLoading).toBe(false);
  });
  const mounted = views.map((view, index) => {
    const root = view.container.firstElementChild;
    const api = apis[index];
    if (!(root instanceof HTMLElement) || !api) throw new Error("Missing editor");
    return { root, ui: within(view.container), api, unmount: view.unmount };
  });
  const first = mounted[0];
  if (!first) throw new Error("Missing first editor");
  return { first, second: mounted[1] };
}

afterEach(() => {
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

test("a hovered tool names itself inside its editor", async () => {
  const { first: board } = await boards();
  fireEvent.pointerOver(board.ui.getByRole("button", { name: "Rectangle" }));
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe("Rectangle — R or 2");
  expect(board.root.contains(tooltip)).toBe(true);
});

test("keyboard focus names a tool without putting its key on the toolbar", async () => {
  const { first: board } = await boards();
  const button = board.ui.getByRole("button", { name: "Rectangle" });
  act(() => button.focus());
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe("Rectangle — R or 2");
  expect(button.textContent).toBe("");
});

test("a dialog stays inside the editor that opened it", async () => {
  const { first: board } = await boards();
  act(() => board.api.updateScene({ appState: { openDialog: { name: "help" } } }));
  const dialog = await screen.findByRole("dialog");
  expect(board.root.contains(dialog)).toBe(true);
});

test("board text is typed inside its editor", async () => {
  const { first: board } = await boards();
  const textarea = await openText(board.ui.getByText("Drawing board"), 350, 150);
  expect(board.root.contains(textarea)).toBe(true);
});

test("mounting leaves the host page language unset", async () => {
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
  await boards();
  expect(document.documentElement.getAttribute("dir")).toBeNull();
  expect(document.documentElement.getAttribute("lang")).toBeNull();
});

test("mounting and pointer entry preserve the host page settings", async () => {
  document.documentElement.dir = "rtl";
  document.documentElement.lang = "ro";
  const before = document.documentElement.getAttribute("style");
  const { first: board } = await boards();
  fireEvent.pointerEnter(board.root);
  expect(document.documentElement.dir).toBe("rtl");
  expect(document.documentElement.lang).toBe("ro");
  expect(document.documentElement.getAttribute("style")).toBe(before);
});

test("a confirmation opened in one editor does not open in its sibling", async () => {
  const { first, second } = await boards(2);
  if (!second) throw new Error("Missing second editor");
  act(() => first.api.updateScene({ appState: { openMenu: "canvas" } }));
  fireEvent.click(await first.ui.findByText("Clear the board"));
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  expect(first.ui.getByRole("dialog").textContent).toContain("Clear board");
  expect(second.ui.queryByRole("dialog")).toBeNull();
});

test("opening a menu adds no nodes to the host body", async () => {
  const { first: board } = await boards();
  const escaped: Node[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) escaped.push(...record.addedNodes);
  });
  observer.observe(document.body, { childList: true });
  try {
    fireEvent.click(board.ui.getByRole("button", { name: "Menu" }));
    await board.ui.findByRole("menu");
    await act(async () => {});
    expect(escaped).toEqual([]);
  } finally {
    observer.disconnect();
  }
});

test("each toolbar control names itself on keyboard focus", async () => {
  const { first: board } = await boards();
  for (const [name, key] of [
    ["Menu", ""],
    ["Keep tool active", "Q"],
    ["Hand", "H"],
    ["Selection", "V or 1"],
    ["Rectangle", "R or 2"],
    ["Diamond", "D or 3"],
    ["Ellipse", "O or 4"],
    ["Arrow", "A or 5"],
    ["Line", "L or 6"],
    ["Draw", "P or 7"],
    ["Text", "T or 8"],
    ["Sticky note", "N"],
    ["Eraser", "E or 0"],
    ["More tools", ""],
    ["Library", ""],
    ["Zoom: 100%", ""],
    ["Minimap", ""],
    ["Keyboard shortcuts", "?"],
  ] as const) {
    act(() => board.ui.getByRole("button", { name }).focus());
    await waitFor(() => {
      const text = board.ui.getByRole("tooltip").textContent;
      const label = name === "Zoom: 100%" ? "Zoom" : name;
      expect(text).toBe(key ? `${label} — ${key}` : label);
    });
  }
});

test("selection panel controls have names and show them on focus", async () => {
  const { first: board } = await boards(1, labelledBox());
  const selections: AppState["selectedElementIds"][] = [
    { box: true },
    { text: true },
    { arrow: true },
    { box: true, text: true, arrow: true },
  ];
  for (const selectedElementIds of selections) {
    act(() => board.api.updateScene({ appState: { selectedElementIds } }));
    expect(board.ui.queryAllByRole("button", { name: "" })).toEqual([]);
    expect(board.ui.queryAllByRole("radio", { name: "" })).toEqual([]);
    for (const name of ["Duplicate", "Delete"]) {
      act(() => board.ui.getByRole("button", { name }).focus());
      await waitFor(() => expect(board.ui.getByRole("tooltip").textContent).toContain(name));
    }
  }
});

test("shortcuts dialog names itself and keeps no external links", async () => {
  const { first: board } = await boards();
  fireEvent.click(board.ui.getByRole("button", { name: "Keyboard shortcuts" }));
  const dialog = await board.ui.findByRole("dialog", { name: "Keyboard shortcuts" });
  expect(within(dialog).getByText("Rectangle")).toBeTruthy();
  expect(within(dialog).queryAllByRole("link")).toEqual([]);
});

test("the ? key opens the shortcuts dialog and closes it again", async () => {
  const { first: board } = await boards();
  fireEvent.keyDown(board.root, { key: "?", shiftKey: true });
  const dialog = await board.ui.findByRole("dialog", { name: "Keyboard shortcuts" });
  // The second press lands where the keyboard is: inside the dialog.
  fireEvent.keyDown(dialog, { key: "?", shiftKey: true });
  await waitFor(() =>
    expect(board.ui.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull(),
  );
  expect(board.root.contains(document.activeElement)).toBe(true);
});

test("Library stays available without an editor search tab, menu entry or key", async () => {
  const { first: board } = await boards();
  fireEvent.click(board.ui.getByRole("button", { name: "Library" }));
  expect(await board.ui.findByRole("tab", { name: "Library" })).toBeTruthy();
  expect(board.ui.queryByRole("tab", { name: /find|search/i })).toBeNull();
  fireEvent.keyDown(board.root, { key: "f", ctrlKey: true });
  expect(board.api.getAppState().openSidebar?.tab).toBe("library");
  fireEvent.click(board.ui.getByRole("button", { name: "Menu" }));
  const menu = await board.ui.findByRole("menu");
  expect(within(menu).queryByText("Find on canvas")).toBeNull();
});

test("selection color picker and its focus guards stay in the editor", async () => {
  const { first: board } = await boards();
  act(() => board.api.updateScene({ appState: { selectedElementIds: { box: true } } }));
  const escaped: Node[] = [];
  const pageWrites: MutationRecord[] = [];
  const bodyObserver = new MutationObserver((records) => {
    for (const record of records) escaped.push(...record.addedNodes);
  });
  const pageObserver = new MutationObserver((records) => pageWrites.push(...records));
  bodyObserver.observe(document.body, { childList: true });
  pageObserver.observe(document.body, { attributes: true });
  pageObserver.observe(document.documentElement, { attributes: true });
  try {
    fireEvent.click(board.ui.getByRole("button", { name: "Stroke" }));
    expect(await board.ui.findByRole("dialog", { name: "Color picker" })).toBeTruthy();
    await act(async () => {});
    expect(escaped).toEqual([]);
    expect(pageWrites).toEqual([]);
  } finally {
    bodyObserver.disconnect();
    pageObserver.disconnect();
  }
});

test("arrow ends and opacity use plain control names", async () => {
  const { first: board } = await boards(1, labelledBox());
  act(() => board.api.updateScene({ appState: { selectedElementIds: { arrow: true } } }));
  for (const name of ["Start arrowhead", "End arrowhead"]) {
    act(() => board.ui.getByRole("button", { name }).focus());
    expect(board.ui.getByRole("tooltip").textContent).toContain(name);
  }
  act(() => board.ui.getByRole("slider", { name: "Opacity" }).focus());
  expect(board.ui.getByRole("tooltip").textContent).toBe("Opacity");
});

test("the file picker input belongs to the editor and is removed after selection", async () => {
  const { fileOpen } = await import("@excalidraw/excalidraw/data/filesystem");
  const { first: board } = await boards();
  const selected = fileOpen({ container: board.root, description: "Board file" });
  const input = board.ui.getByLabelText<HTMLInputElement>("Board file");
  expect(board.root.contains(input)).toBe(true);
  fireEvent.change(input, {
    target: { files: [new File(["{}"], "board.excalidraw", { type: "application/json" })] },
  });
  expect((await selected).name).toBe("board.excalidraw");
  expect(input.isConnected).toBe(false);
});

test("hovering a radio option's visible label shows its control name", async () => {
  const { first: board } = await boards();
  act(() => board.api.updateScene({ appState: { selectedElementIds: { box: true } } }));
  const option = board.ui.getByRole<HTMLInputElement>("radio", { name: "Thin" });
  const label = option.labels?.[0];
  if (!label) throw new Error("Missing visible option label");
  fireEvent.pointerOver(label);
  expect((await board.ui.findByRole("tooltip")).textContent).toBe("Thin");
});

test("unmounting one editor preserves its sibling's focused tooltip", async () => {
  const { first, second } = await boards(2);
  if (!second) throw new Error("Missing second editor");
  fireEvent.pointerOver(first.ui.getByRole("button", { name: "Rectangle" }));
  await first.ui.findByRole("tooltip");
  const control = second.ui.getByRole("button", { name: "Diamond" });
  act(() => control.focus());
  expect(second.ui.getByRole("tooltip").textContent).toBe("Diamond — D or 3");
  first.unmount();
  expect(document.activeElement).toBe(control);
  expect(second.ui.getByRole("tooltip").textContent).toBe("Diamond — D or 3");
});

test("unmounting one editor preserves a sibling's pending hover tooltip", async () => {
  const { first, second } = await boards(2);
  if (!second) throw new Error("Missing second editor");
  fireEvent.pointerOver(first.ui.getByRole("button", { name: "Rectangle" }));
  fireEvent.pointerOver(second.ui.getByRole("button", { name: "Diamond" }));
  first.unmount();
  expect((await second.ui.findByRole("tooltip")).textContent).toBe("Diamond — D or 3");
});

test("the eyedropper is a keyboard-focusable named button with a common tooltip", async () => {
  const { first: board } = await boards();
  act(() => board.api.updateScene({ appState: { selectedElementIds: { box: true } } }));
  fireEvent.click(board.ui.getByRole("button", { name: "Stroke" }));
  await board.ui.findByRole("dialog", { name: "Color picker" });
  const eyedropper = board.ui.getByRole<HTMLButtonElement>("button", {
    name: "Pick color from the board",
  });
  expect(eyedropper.tabIndex).toBe(0);
  act(() => eyedropper.focus());
  expect(document.activeElement).toBe(eyedropper);
  expect(board.ui.getByRole("tooltip").textContent).toBe("Pick color from the board — I or Alt");
  fireEvent.click(eyedropper);
  expect(board.ui.getByRole("button", { name: "Pick color from the board", pressed: true })).toBe(
    eyedropper,
  );
});

test("Preferences has no toolbar-hints setting", async () => {
  const { first: board } = await boards(
    1,
    [box()],
    <MainMenu>
      <MainMenu.DefaultItems.Preferences />
    </MainMenu>,
  );
  fireEvent.click(board.ui.getByRole("button", { name: "Menu" }));
  const preferences = await board.ui.findByRole("menuitem", { name: "Preferences" });
  act(() => preferences.focus());
  fireEvent.keyDown(preferences, { key: "ArrowRight" });
  await board.ui.findByRole("menuitem", { name: /^Toggle grid/ });
  expect(board.ui.queryByRole("menuitem", { name: "Toolbar hints" })).toBeNull();
  expect(board.api.getAppState()).not.toHaveProperty("showHints");
});

test("the command palette has no toolbar-hints command", async () => {
  const { first: board } = await boards(1, [box()], <CommandPalette />);
  act(() => board.api.updateScene({ appState: { openDialog: { name: "commandPalette" } } }));
  const dialog = await board.ui.findByRole("dialog");
  await within(dialog).findByText("Toggle grid");
  expect(within(dialog).queryByText("Toolbar hints")).toBeNull();
});
