// @vitest-environment jsdom
import "./editor/setup";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { box } from "./editor/fixtures";
import { mountEditor } from "./editor/harness";

afterEach(() => {
  Reflect.deleteProperty(document, "execCommand");
  Reflect.deleteProperty(navigator, "clipboard");
});

async function selectedBoard() {
  const editor = await mountEditor([box()]);
  act(() => editor.api.updateScene({ appState: { selectedElementIds: { box: true } } }));
  return editor;
}

test("Cut keeps the selection and shows an error when every clipboard path fails", async () => {
  const { api, canvas } = await selectedBoard();
  fireEvent.keyDown(canvas, { key: "x", ctrlKey: true });
  const dialog = await screen.findByRole("dialog", { name: "Error" });
  expect(dialog.textContent).toContain("Could not copy. Allow clipboard access and try again.");
  expect(api.getSceneElements().map(({ id }) => id)).toEqual(["box"]);
  expect(api.getAppState().selectedElementIds).toEqual({ box: true });
});

test("Cut copies through an editor-owned fallback before deleting", async () => {
  const { api, canvas } = await selectedBoard();
  const root = canvas.closest(".excalidraw-container");
  let copied = "";
  let temporaryInput: HTMLTextAreaElement | undefined;
  let duringCopy: unknown;
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: (command: string) => {
      const input = document.activeElement;
      if (!(input instanceof HTMLTextAreaElement)) return false;
      duringCopy = {
        command,
        owned: root?.contains(input),
        selected: input.value.slice(input.selectionStart, input.selectionEnd),
        elements: api.getSceneElements().map(({ id }) => id),
      };
      copied = input.value;
      temporaryInput = input;
      return true;
    },
  });
  fireEvent.keyDown(canvas, { key: "x", ctrlKey: true });
  await waitFor(() => expect(api.getSceneElements()).toEqual([]));
  expect(JSON.parse(copied).elements.map(({ id }: { id: string }) => id)).toEqual(["box"]);
  expect(duringCopy).toEqual({ command: "copy", owned: true, selected: copied, elements: ["box"] });
  expect(temporaryInput?.isConnected).toBe(false);
  expect(screen.queryByRole("dialog", { name: "Error" })).toBeNull();
});

test("Cut waits for a pending clipboard write before deleting", async () => {
  let finishCopy: (() => void) | undefined;
  let copied = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (text: string) => {
        copied = text;
        return new Promise<void>((resolve) => {
          finishCopy = resolve;
        });
      },
    },
  });
  const { api, canvas } = await selectedBoard();
  fireEvent.keyDown(canvas, { key: "x", ctrlKey: true });
  expect(api.getSceneElements().map(({ id }) => id)).toEqual(["box"]);
  expect(api.getAppState().selectedElementIds).toEqual({ box: true });
  await act(async () => finishCopy?.());
  await waitFor(() => expect(api.getSceneElements()).toEqual([]));
  expect(JSON.parse(copied).elements.map(({ id }: { id: string }) => id)).toEqual(["box"]);
});
