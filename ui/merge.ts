// How a place takes the store's copies, as Excalidraw's own collaboration
// client does: what beats what is shown goes through the editor's restore and
// its merge (`reconcileElements`, which keeps a text being typed, a thing
// being resized and one being drawn) into the scene, outside the person's
// undo history.
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import { CaptureUpdateAction, reconcileElements, restoreElements } from "@excalidraw/excalidraw";
import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { beats, boardOrder, type Revision, readThing, revisionOf } from "./scene.js";

/** What a place's code asks of the editor. */
export type Editor = Pick<
  ExcalidrawImperativeAPI,
  "getSceneElementsIncludingDeleted" | "getAppState" | "updateScene"
>;

/** Whether a gesture is under way: the pointer is down, or a thing is being drawn. */
export const underway = (state: Pick<AppState, "cursorButton" | "newElement" | "multiElement">) =>
  state.cursorButton === "down" || state.newElement !== null || state.multiElement !== null;

/** Takes each stored copy that beats what is shown (`stored` is the store's
 * revisions, `things` its texts), read fresh, as the merge changes what it
 * is given. Asked again later, it gives the right answer again. */
export function takeStored(
  editor: Editor,
  things: Readonly<Record<string, string>>,
  stored: ReadonlyMap<string, Revision>,
) {
  const local = editor.getSceneElementsIncludingDeleted();
  const shown = new Map(local.map((each) => [each.id, each]));
  const newer: OrderedExcalidrawElement[] = [];
  for (const [id, revision] of stored) {
    const mine = shown.get(id);
    if (mine && !beats(revision, revisionOf(mine))) continue;
    const element = readThing<OrderedExcalidrawElement>(things[id]);
    if (element) newer.push(element);
  }
  if (newer.length === 0) return;
  const restored = restoreElements(newer.sort(boardOrder), local) as RemoteExcalidrawElement[];
  const merged = reconcileElements(local, restored, editor.getAppState());
  const taken = new Set<unknown>(merged);
  if (restored.some((each) => taken.has(each)))
    editor.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
}
