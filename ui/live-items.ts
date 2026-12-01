// Live items on a board, as plain rules over the editor's things: where a
// thing keeps Matter's reference to its item, which items a board holds, and
// where one being added goes. A live item is the editor's embed whose
// `customData[LIVE_ITEM_KEY]` is the `GluonRef` exactly as Matter gave it;
// the editor reads only its title (`editor/element/src/typeChecks.ts`).
import { LIVE_ITEM_KEY, LIVE_WIDE } from "@excalidraw/element";
import { type GluonRef, gluonKey, gluonRefSchema } from "@matter/sdk";
import * as Schema from "effect/Schema";

/** The most live items one board holds. */
export const LIVE_ITEMS_MOST = 24;
/** Below this scale an item's picture can't be read: its tile shows its name. */
export const CARD_BELOW = 0.3;
/** A new tile's size on the board: its picture's width, and a height it has
 * until its owner draws it and the tile takes its picture's. */
export const TILE = { width: LIVE_WIDE, height: 300 } as const;
/** What a board says when it holds as many live items as it can. */
export const FULL = "A board holds at most 24 live items.";

/** What these rules read of one of the editor's things. */
export interface Placed {
  readonly id: string;
  readonly type: string;
  readonly isDeleted: boolean;
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly customData?: Readonly<Record<string, unknown>>;
}

const decode = Schema.decodeUnknownOption(gluonRefSchema, { onExcessProperty: "error" });
// One reading per stored reference: the same object each time it is drawn.
const read = new WeakMap<object, GluonRef | null>();

/** The item `thing` holds, or nothing when it isn't a live item. */
export const liveItemOf = (thing: Placed): GluonRef | undefined => {
  if (thing.type !== "embeddable") return undefined;
  const stored = thing.customData?.[LIVE_ITEM_KEY];
  if (typeof stored !== "object" || stored === null) return undefined;
  let gluon = read.get(stored);
  if (gluon === undefined) {
    const decoded = decode(stored);
    gluon = decoded._tag === "Some" ? decoded.value : null;
    read.set(stored, gluon);
  }
  return gluon ?? undefined;
};

/** `customData` holding `gluon`, as Matter gave it, beside what else it held. */
export const holding = (customData: Placed["customData"], gluon: GluonRef) => ({
  ...customData,
  [LIVE_ITEM_KEY]: gluon,
});

/** The live items on the board, in its order, deleted ones apart. */
export const liveItemsOn = (things: readonly Placed[]): GluonRef[] =>
  things.flatMap((thing) => {
    const gluon = thing.isDeleted ? undefined : liveItemOf(thing);
    return gluon ? [gluon] : [];
  });

/** What the person sees of the board: its size on screen, scroll and zoom,
 * as the editor's state has them. */
export interface View {
  readonly width: number;
  readonly height: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly zoom: number;
}

/** Where a new tile goes: the middle of the view, at most four fifths of it;
 * with a tile in the way, beside one already there while that is in view,
 * else stepped down and right off the middle. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Whether `gluon` can come onto the board: it is there already, the board
 * is full, or there is room, in the tile it had (`back`) when it was on the
 * board before, so no undo brings back a second one. */
export type Room =
  | { readonly kind: "there"; readonly id: string }
  | { readonly kind: "full" }
  | { readonly kind: "room"; readonly back?: string };

export const roomFor = (things: readonly Placed[], gluon: GluonRef): Room => {
  const key = gluonKey(gluon);
  const tiles = things.filter((thing) => liveItemOf(thing) !== undefined);
  const same = tiles.filter((thing) => gluonKey(liveItemOf(thing) as GluonRef) === key);
  const shown = same.find((thing) => !thing.isDeleted);
  if (shown) return { kind: "there", id: shown.id };
  if (tiles.filter((thing) => !thing.isDeleted).length >= LIVE_ITEMS_MOST) return { kind: "full" };
  const back = same.at(-1)?.id;
  return { kind: "room", ...(back === undefined ? {} : { back }) };
};

/** What adding `gluon` in the window does: bring the person to its tile,
 * refuse a board that is full, or put it at `spot` (in the tile `back`). */
export type Adding =
  | { readonly kind: "there"; readonly id: string }
  | { readonly kind: "full" }
  | { readonly kind: "place"; readonly spot: Spot; readonly back?: string };

export const adding = (
  things: readonly Placed[],
  gluon: GluonRef,
  view: View,
  /** Where it was dropped: the tile's middle goes there. */
  at?: { readonly x: number; readonly y: number },
): Adding => {
  const room = roomFor(things, gluon);
  if (room.kind !== "room") return room;
  const spot = at
    ? {
        x: at.x - TILE.width / 2,
        y: at.y - TILE.height / 2,
        width: TILE.width,
        height: TILE.height,
      }
    : spotIn(
        view,
        things.filter((thing) => !thing.isDeleted && liveItemOf(thing) !== undefined),
      );
  return { kind: "place", spot, ...(room.back === undefined ? {} : { back: room.back }) };
};

const spotIn = (view: View, tiles: readonly Placed[]): Spot => {
  const width = Math.min(TILE.width, (view.width * 0.8) / view.zoom);
  const height = Math.min(TILE.height, (view.height * 0.8) / view.zoom);
  const gap = 24 / view.zoom;
  const middle = {
    x: view.width / 2 / view.zoom - view.scrollX - width / 2,
    y: view.height / 2 / view.zoom - view.scrollY - height / 2,
  };
  // What the person sees of the board, and the tiles on it.
  const seen = {
    left: -view.scrollX,
    top: -view.scrollY,
    right: -view.scrollX + view.width / view.zoom,
    bottom: -view.scrollY + view.height / view.zoom,
  };
  const boxes = tiles.map((tile) => ({
    x: tile.x,
    y: tile.y,
    w: tile.width ?? width,
    h: tile.height ?? height,
  }));
  const free = ({ x, y }: { x: number; y: number }) =>
    x >= seen.left &&
    y >= seen.top &&
    x + width <= seen.right &&
    y + height <= seen.bottom &&
    !boxes.some(
      (box) => x < box.x + box.w && box.x < x + width && y < box.y + box.h && box.y < y + height,
    );
  // The middle, else beside a tile already there (right of it, under it,
  // left of it, over it) where that is in view and on nothing.
  const beside = boxes.flatMap((box) => [
    { x: box.x + box.w + gap, y: box.y },
    { x: box.x, y: box.y + box.h + gap },
    { x: box.x - width - gap, y: box.y },
    { x: box.x, y: box.y - height - gap },
  ]);
  const found = [middle, ...beside].find(free);
  if (found) return { ...found, width, height };
  // No such room in view: stepped down and right off the middle, past any
  // tile already at that step. At most one step a tile, so this ends.
  let { x, y } = middle;
  for (let tries = 0; tries < tiles.length; tries++) {
    const taken = tiles.some(
      (tile) => Math.abs(tile.x - x) < gap / 2 && Math.abs(tile.y - y) < gap / 2,
    );
    if (!taken) break;
    x += gap;
    y += gap;
  }
  return { x, y, width, height };
};

/** The item a drag carried, from its text, or nothing when it isn't one whole. */
export const droppedItem = (text: string): GluonRef | undefined => {
  try {
    const read = decode(JSON.parse(text));
    return read._tag === "Some" ? read.value : undefined;
  } catch {
    return undefined;
  }
};

/** Whether a tile whose picture is shown at `scale` shows its name instead. */
export const showsCard = (scale: number) => scale < CARD_BELOW;

/** A duplication (a paste, a copy, a duplicate) with its live items left out:
 * an item is on a board once. Nothing when it makes none, so the editor keeps
 * the duplication as it is. */
export const withoutLiveCopies = <T extends Placed>(
  next: readonly T[],
  duplicates: ReadonlyMap<string, unknown>,
): T[] | undefined => {
  const left = next.filter((thing) => !(duplicates.has(thing.id) && liveItemOf(thing)));
  return left.length === next.length ? undefined : left;
};

/** The list Add from a quark opens: its size at most, its gap from the
 * button, and how far it keeps from the board's edges. */
export const PANEL = { width: 320, height: 480, gap: 10, margin: 8 } as const;

/** A box in the window's coordinates. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where the list goes on the board, in the board's own coordinates: on the
 * side of its button with more room (under it while the toolbar is at the
 * top, over it once a narrow board moves the toolbar to its foot), its right
 * edge at the button's, and inside the board whatever the board's size. */
export const panelAt = (
  button: Box,
  board: Box,
): { left: number; width: number; maxHeight: number; top?: number; bottom?: number } => {
  const width = Math.min(PANEL.width, board.right - board.left - 2 * PANEL.margin);
  const left =
    Math.max(
      board.left + PANEL.margin,
      Math.min(button.right - width, board.right - PANEL.margin - width),
    ) - board.left;
  const under = board.bottom - button.bottom - PANEL.gap - PANEL.margin;
  const over = button.top - board.top - PANEL.gap - PANEL.margin;
  return under >= over
    ? {
        left,
        width,
        top: button.bottom + PANEL.gap - board.top,
        maxHeight: Math.min(PANEL.height, under),
      }
    : {
        left,
        width,
        bottom: board.bottom - button.top + PANEL.gap,
        maxHeight: Math.min(PANEL.height, over),
      };
};
