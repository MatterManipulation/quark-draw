import "./setup";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { Excalidraw } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach } from "vitest";

export { act, fireEvent, screen };

afterEach(() => {
  const textarea = screen.queryByRole("textbox");
  if (textarea instanceof HTMLTextAreaElement) fireEvent.keyDown(textarea, { key: "Escape" });
  cleanup();
});

export function interaction(state: AppState) {
  return {
    text: state.editingTextElement?.id ?? null,
    resizing: state.resizingElement?.id ?? null,
    drawing: state.newElement?.id ?? null,
    dragging: state.selectedElementsAreBeingDragged,
    isResizing: state.isResizing,
  };
}
export type EditorEvent = {
  kind: "durable" | "ephemeral" | "change";
  elements: readonly ExcalidrawElement[];
  state: ReturnType<typeof interaction>;
};

export async function mountEditor(elements: readonly ExcalidrawElement[] = []) {
  const events: EditorEvent[] = [];
  let api: ExcalidrawImperativeAPI | undefined;
  render(
    <Excalidraw
      initialData={{ elements }}
      onExcalidrawAPI={(value) => {
        api = value ?? undefined;
      }}
      onIncrement={(increment) => {
        events.push({
          kind: increment.type,
          elements: structuredClone(Object.values(increment.change.elements)),
          state: interaction(window.h.state),
        });
      }}
      onChange={(changed, state) => {
        events.push({
          kind: "change",
          elements: structuredClone(changed),
          state: interaction(state),
        });
      }}
    />,
  );
  await waitFor(() => {
    if (!api || api.getAppState().isLoading) throw new Error("Editor has not initialized");
  });
  if (!api) throw new Error("Editor did not publish its API");
  const editor = api;
  const canvas = screen.getByText("Drawing board");
  events.length = 0;
  return { api: editor, events, canvas };
}

export async function pointer(
  canvas: HTMLElement,
  phase: "down" | "move" | "up",
  x: number,
  y: number,
) {
  await act(async () => {
    const event = {
      clientX: x,
      clientY: y,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons: phase === "up" ? 0 : 1,
    };
    if (phase === "down") fireEvent.pointerDown(canvas, event);
    if (phase === "move") fireEvent.pointerMove(canvas, event);
    if (phase === "up") fireEvent.pointerUp(canvas, event);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

export async function drag(canvas: HTMLElement, x: number, y: number, dx: number, dy: number) {
  await pointer(canvas, "down", x, y);
  await pointer(canvas, "move", x + dx, y + dy);
  await pointer(canvas, "up", x + dx, y + dy);
}

export async function openText(canvas: HTMLElement, x: number, y: number) {
  await act(async () => {
    fireEvent.doubleClick(canvas, { clientX: x, clientY: y });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  return screen.getByRole<HTMLTextAreaElement>("textbox");
}

export async function typeText(textarea: HTMLTextAreaElement, text: string) {
  await act(async () => {
    fireEvent.input(textarea, { target: { value: text } });
  });
}

export function order(events: readonly EditorEvent[]) {
  return events.map(({ kind, elements, state }) => [
    kind,
    elements
      .map((element) => element.id)
      .sort()
      .join(","),
    state.text,
    state.resizing,
    state.drawing,
    state.dragging,
    state.isResizing,
  ]);
}
