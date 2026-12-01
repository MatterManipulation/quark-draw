import {
  newArrowElement,
  newElement,
  newTextElement,
  Scene,
  syncInvalidIndices,
  updateBoundElements,
} from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawGenericElement,
} from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { pointFrom } from "@excalidraw/math";

export const box = (id = "box", version = 1) => ({
  ...newElement({
    type: "rectangle",
    x: 300,
    y: 100,
    width: 100,
    height: 100,
    backgroundColor: "#ffffff",
    version,
  }),
  id,
});
export const text = () => ({
  ...newTextElement({
    x: 300,
    y: 100,
    text: "before",
    fontSize: 20,
    fontFamily: 5,
    textAlign: "left",
    verticalAlign: "top",
  }),
  id: "text",
});

export function labelledBox(version = 1) {
  const container = {
    ...box("box", version),
    boundElements: [
      { type: "text", id: "text" },
      { type: "arrow", id: "arrow" },
    ],
  } satisfies ExcalidrawGenericElement;
  const label = {
    ...newTextElement({
      x: 350,
      y: 150,
      text: "before",
      containerId: "box",
      textAlign: "center",
      verticalAlign: "middle",
      version,
    }),
    id: "text",
  };
  const arrow: ExcalidrawArrowElement = {
    ...newArrowElement({
      type: "arrow",
      x: 100,
      y: 150,
      width: 195,
      height: 0,
      points: [pointFrom(0, 0), pointFrom(195, 0)],
      version,
    }),
    id: "arrow",
    endBinding: { elementId: "box", fixedPoint: [0, 0.5], mode: "orbit" },
  };
  const scene = new Scene();
  scene.replaceAllElements(syncInvalidIndices([container, label, arrow]));
  updateBoundElements(container, scene);
  const elements = scene.getElementsIncludingDeleted();
  scene.destroy();
  return elements;
}

export function element(api: ExcalidrawImperativeAPI, id: string) {
  const found = api.getSceneElementsIncludingDeleted().find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing scene element: ${id}`);
  return found;
}

// Undo regenerates collaboration metadata; all other fields must return to the baseline.
export function content(elements: readonly ExcalidrawElement[]) {
  return elements.map((each) =>
    Object.fromEntries(
      Object.entries(each).filter(([key]) => !["version", "versionNonce", "updated"].includes(key)),
    ),
  );
}
