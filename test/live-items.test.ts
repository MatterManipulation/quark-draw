// The rules of live items over the editor's things, without the editor: the
// reference a thing keeps, one per item per board, the cap, where a new one
// goes, the card threshold and copies left out.
import type { GluonRef } from "@matter/sdk";
import { expect, test } from "vitest";
import {
  adding,
  CARD_BELOW,
  droppedItem,
  holding,
  LIVE_ITEMS_MOST,
  liveItemOf,
  liveItemsOn,
  PANEL,
  type Placed,
  panelAt,
  showsCard,
  TILE,
  type View,
  withoutLiveCopies,
} from "../ui/live-items.js";

const ref = (id: string, quark = "terminal"): GluonRef => ({
  quark: { id: quark, installation: `${quark}-1`, title: quark },
  kind: "session",
  id,
  title: `Item ${id}`,
});

const tile = (id: string, gluon: GluonRef, extra: Partial<Placed> = {}): Placed => ({
  id,
  type: "embeddable",
  isDeleted: false,
  x: 0,
  y: 0,
  customData: holding(undefined, gluon),
  ...extra,
});
const shape = (id: string): Placed => ({ id, type: "rectangle", isDeleted: false, x: 0, y: 0 });

const view: View = { width: 1000, height: 800, scrollX: -100, scrollY: -50, zoom: 1 };

test("a thing keeps the reference exactly as Matter gave it, beside its other data", () => {
  const gluon = ref("a");
  const kept = holding({ mine: 1 }, gluon);
  expect(kept).toEqual({ mine: 1, liveItem: gluon });
  // Read back through the thing's JSON, as a board stores it.
  const stored = JSON.parse(JSON.stringify(tile("t", gluon))) as Placed;
  expect(liveItemOf(stored)).toEqual(gluon);
});

test("only an embed holding a whole reference is a live item", () => {
  const gluon = ref("a");
  expect(liveItemOf({ ...tile("t", gluon), type: "rectangle" })).toBeUndefined();
  expect(liveItemOf(shape("s"))).toBeUndefined();
  const { title: _, ...untitled } = gluon;
  expect(liveItemOf(tile("t", untitled as GluonRef))).toBeUndefined();
  // More than Matter gave isn't its reference.
  expect(liveItemOf(tile("t", { ...gluon, extra: 1 } as GluonRef))).toBeUndefined();
});

test("the board's live items, in its order, leave out deleted ones and other things", () => {
  const things = [
    tile("1", ref("a")),
    shape("s"),
    tile("2", ref("b"), { isDeleted: true }),
    tile("3", ref("c")),
  ];
  expect(liveItemsOn(things).map((each) => each.id)).toEqual(["a", "c"]);
});

test("a new item lands in the middle of the view, the next past it", () => {
  const first = adding([], ref("a"), view);
  expect(first).toEqual({
    kind: "place",
    spot: {
      x: 500 + 100 - TILE.width / 2,
      y: 400 + 50 - TILE.height / 2,
      width: TILE.width,
      height: TILE.height,
    },
  });
  if (first.kind !== "place") return;
  const second = adding([tile("1", ref("a"), first.spot)], ref("b"), view);
  expect(second.kind === "place" && second.spot.x - first.spot.x).toBe(24);
});

test("with room in view, the next item lands beside the first, not on it", () => {
  const wide: View = { width: 2000, height: 800, scrollX: 0, scrollY: 0, zoom: 1 };
  const first = adding([], ref("a"), wide);
  if (first.kind !== "place") throw new Error("not placed");
  const second = adding([tile("1", ref("a"), first.spot)], ref("b"), wide);
  if (second.kind !== "place") throw new Error("not placed");
  // To its right, a gap apart, level with it.
  expect(second.spot).toEqual({ ...first.spot, x: first.spot.x + TILE.width + 24 });
  const third = adding(
    [tile("1", ref("a"), first.spot), tile("2", ref("b"), second.spot)],
    ref("c"),
    wide,
  );
  // No room left on the right in view: on the first one's other side.
  expect(third.kind === "place" && third.spot.x).toBe(first.spot.x - TILE.width - 24);
});

test("zoomed in, a new tile fits four fifths of the view", () => {
  const close = adding([], ref("a"), { ...view, zoom: 4 });
  expect(close.kind === "place" && [close.spot.width, close.spot.height]).toEqual([200, 160]);
});

test("an item already on the board brings the person to it", () => {
  const things = [tile("1", ref("a")), tile("2", ref("b"))];
  expect(adding(things, ref("b"), view)).toEqual({ kind: "there", id: "2" });
  // The same id from another quark is another item.
  expect(adding(things, ref("b", "files"), view).kind).toBe("place");
});

test("an item that was on the board comes back in its own tile", () => {
  const things = [tile("1", ref("a"), { isDeleted: true })];
  const back = adding(things, ref("a"), view);
  expect(back.kind === "place" && back.back).toBe("1");
});

test("a board holds 24 live items, and refuses the 25th", () => {
  const held = Array.from({ length: LIVE_ITEMS_MOST - 1 }, (_, n) => tile(`t${n}`, ref(`i${n}`)));
  expect(adding(held, ref("last"), view).kind).toBe("place");
  const full = [...held, tile("t-last", ref("last"))];
  expect(adding(full, ref("more"), view)).toEqual({ kind: "full" });
  // A deleted one doesn't count, and one already there is still found.
  expect(adding([...held, tile("gone", ref("x"), { isDeleted: true })], ref("y"), view).kind).toBe(
    "place",
  );
  expect(adding(full, ref("i3"), view)).toEqual({ kind: "there", id: "t3" });
});

test("below 50% a tile is a card", () => {
  expect(CARD_BELOW).toBe(0.3);
  expect(showsCard(0.29)).toBe(true);
  expect(showsCard(0.3)).toBe(false);
  expect(showsCard(1)).toBe(false);
});

test("a copy of a live item isn't made; the rest of the copy is", () => {
  const original = tile("1", ref("a"));
  const copies = [tile("1-copy", ref("a")), shape("s-copy")];
  const next = [original, shape("s"), ...copies];
  const duplicates = new Map(copies.map((each) => [each.id, each]));
  expect(withoutLiveCopies(next, duplicates)?.map((each) => each.id)).toEqual(["1", "s", "s-copy"]);
  // With no live item among the copies, the editor's duplication stands.
  expect(withoutLiveCopies([shape("s"), shape("s2")], new Map([["s2", {}]]))).toBeUndefined();
});

// The board, as the window's coordinates have it, and the toolbar's button.
const board = { left: 200, top: 50, right: 1000, bottom: 850 };
const button = (left: number, top: number) => ({ left, top, right: left + 36, bottom: top + 36 });

test("the list opens under its button while the toolbar is at the top", () => {
  expect(panelAt(button(760, 60), board)).toEqual({
    left: 796 - PANEL.width - board.left,
    width: PANEL.width,
    top: 96 + PANEL.gap - board.top,
    maxHeight: PANEL.height,
  });
});

test("the list opens over its button when the toolbar is at the board's foot", () => {
  const at = panelAt(button(716, 800), board);
  expect(at).toEqual({
    left: 752 - PANEL.width - board.left,
    width: PANEL.width,
    bottom: board.bottom - 800 + PANEL.gap,
    maxHeight: PANEL.height,
  });
});

test("the list stays inside a board narrower or shorter than itself", () => {
  const small = { left: 1058, top: 49, right: 1058 + 300, bottom: 49 + 400 };
  const at = panelAt(button(1310, 400), small);
  // As wide as the board less its margins, from the board's left margin.
  expect(at.width).toBe(300 - 2 * PANEL.margin);
  expect(at.left).toBe(PANEL.margin);
  // As tall as the room over the button, to the board's top margin.
  expect(at.maxHeight).toBe(400 - 49 - PANEL.gap - PANEL.margin);
  expect(at.bottom).toBe(49 + PANEL.gap);
});

test("an item dropped on the board lands with its middle where it was dropped", () => {
  const dropped = adding([], ref("a"), view, { x: 1000, y: 500 });
  expect(dropped).toEqual({
    kind: "place",
    spot: {
      x: 1000 - TILE.width / 2,
      y: 500 - TILE.height / 2,
      width: TILE.width,
      height: TILE.height,
    },
  });
});

test("what a drag carries is an item only when it is Matter's whole reference", () => {
  const gluon = ref("a");
  expect(droppedItem(JSON.stringify(gluon))).toEqual(gluon);
  expect(droppedItem("not json")).toBeUndefined();
  expect(droppedItem(JSON.stringify({ title: "half" }))).toBeUndefined();
});
