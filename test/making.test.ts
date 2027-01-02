// Agents' changes made by the editor's own code, without a store or a page:
// how often a change goes over the whole board, and the order a frame's
// things come to.
import { newElement, newFrameElement, Scene } from "@excalidraw/element";
import * as Result from "effect/Result";
import { expect, it, vi } from "vitest";
import { adding, type Board, boardOf, changing, measuring } from "../src/making.js";

const env = measuring(new Map(), new Map());
const range = (count: number) => Array.from({ length: count }, (_, index) => index);

const place = { x: 0, y: 0, width: 100, height: 50 };
const box = (id: string, fields: object) => ({
  ...newElement({ type: "rectangle", ...place }),
  ...fields,
  id,
});
const frame = (id: string, fields: object) => ({ ...newFrameElement(place), ...fields, id });
/** A board of `things`, in that order. */
const boardIn = (...things: { id: string }[]) =>
  boardOf(
    Object.fromEntries(
      things.map((thing, index) => [thing.id, JSON.stringify({ ...thing, index: `a${index}` })]),
    ),
  );

/** How often `change` rebuilds its scene, which goes over the whole board. */
const rebuilds = (change: () => Result.Result<unknown, unknown>) => {
  const spy = vi.spyOn(Scene.prototype, "replaceAllElements");
  try {
    expect(Result.isSuccess(change())).toBe(true);
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
};

/** Labelled boxes, raw boxes and labelled arrows, `count` of each, in a new frame. */
const addMany = (board: Board, count: number) =>
  adding(
    board,
    {
      things: [
        { ref: "all", kind: "frame", at: { x: -10, y: -10 }, size: { w: 50_000, h: 2_000 } },
        ...range(count).map((index) => ({
          ref: `n${index}`,
          kind: "box" as const,
          text: `Step ${index}`,
          ...(index % 2 ? {} : { at: { x: index * 300, y: 0 } }),
        })),
      ],
      elements: range(count).map((index) => ({
        type: "rectangle",
        x: index * 300,
        y: 900,
        width: 80,
        height: 50,
      })),
      arrows: range(count).map((index) => ({ from: "n0", to: `n${index}`, text: "then" })),
    },
    env,
  );

it("adding many things goes over the board as often as adding a few", () => {
  const board = boardIn(box("b0", {}), box("b1", { x: 300 }));
  expect(rebuilds(() => addMany(board, 40))).toBe(rebuilds(() => addMany(board, 2)));
});

it("many changes copy the board as often as one", () => {
  const board = boardIn(...range(40).map((index) => box(`b${index}`, { x: index * 300 })));
  const copies = (count: number) => {
    const spy = vi.spyOn(globalThis, "structuredClone");
    try {
      const changes = range(count).map((index) => ({ thing: `b${index}`, at: { x: 0, y: index } }));
      expect(Result.isSuccess(changing(board, changes, env))).toBe(true);
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  };
  expect(copies(40)).toBe(copies(1));
});

it("what joins a resized frame goes above its highest thing, though that one then leaves", () => {
  const board = boardIn(
    box("joins", { x: 10, y: 10 }),
    frame("f", { width: 90, height: 40 }),
    box("leaves", { x: 0, y: 900, frameId: "f" }),
    box("stays out", { x: 5_000 }),
  );
  const change = changing(board, [{ thing: "f", size: { w: 400, h: 400 } }], env);
  const { after } = Result.getOrThrow(change);
  expect(after.elements.map(({ id }) => id)).toEqual(["f", "leaves", "joins", "stays out"]);
  expect(after.byId.get("joins")?.frameId).toBe("f");
  expect(after.byId.get("leaves")?.frameId).toBeNull();
});

it("an arrow whose things lay on each other joins them again once they part", () => {
  const made = Result.getOrThrow(
    adding(
      boardIn(),
      {
        things: [
          { ref: "a", kind: "box", at: { x: 0, y: 0 } },
          { ref: "b", kind: "box", at: { x: 0, y: 160 } },
        ],
        arrows: [{ from: "a", to: "b" }],
      },
      env,
    ),
  );
  const { a, b } = made.answer.made as { a: string; b: string };
  const on = Result.getOrThrow(
    changing(made.after, [{ thing: a, at: { x: 0, y: 160 } }], env),
  ).after;
  const { after } = Result.getOrThrow(changing(on, [{ thing: b, at: { x: 0, y: 320 } }], env));
  const arrow = after.byId.get(made.answer.arrows[0] as string);
  expect(arrow?.y).toBeGreaterThan(240);
  expect(arrow?.height).toBeGreaterThan(40);
});

/** Each thing of `after` named by `made`, as left, top, right and bottom. */
const edges = (after: Board, made: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(made).map(([ref, id]) => {
      const { x, y, width, height } = after.byId.get(id) as ReturnType<typeof newElement>;
      return [ref, [x, y, x + width, y + height]];
    }),
  );

it("frames and things without a place go in a row, clear of every frame", () => {
  const things = [
    { ref: "one", kind: "frame" as const, text: "One" },
    { ref: "two", kind: "frame" as const, text: "Two" },
    { ref: "box", kind: "box" as const },
  ];
  const empty = Result.getOrThrow(adding(boardIn(), { things }, env));
  expect(edges(empty.after, empty.answer.made)).toEqual({
    one: [0, 0, 480, 320],
    two: [540, 0, 1020, 320],
    box: [1080, 0, 1280, 80],
  });
  expect(empty.after.byId.get(empty.answer.made.box as string)?.frameId).toBeNull();
  // The same right of a frame that is the board's rightmost thing.
  const board = boardIn(box("b", {}), frame("f", { x: 200, width: 400, height: 300 }));
  const beyond = Result.getOrThrow(adding(board, { things }, env));
  expect(edges(beyond.after, beyond.answer.made).one).toEqual([660, 0, 1140, 320]);
});

it("a frame put beside a thing goes past other frames, and a thing beside one stays in its frame", () => {
  const board = boardIn(
    frame("f", { width: 1_000, height: 400 }),
    box("in", { x: 50, y: 50, frameId: "f" }),
    frame("g", { x: 3_000, width: 480, height: 320 }),
  );
  const near = { of: "in", side: "right" as const };
  const { after, answer } = Result.getOrThrow(
    adding(
      board,
      {
        things: [
          { ref: "box", kind: "box", near },
          { ref: "frame", kind: "frame", near },
        ],
      },
      env,
    ),
  );
  expect(after.byId.get(answer.made.box as string)).toMatchObject({ x: 210, frameId: "f" });
  expect(after.byId.get(answer.made.frame as string)?.x).toBe(1_060);
  const moved = Result.getOrThrow(changing(board, [{ thing: "g", near }], env));
  expect(moved.after.byId.get("g")?.x).toBe(1_060);
});

it("a frame's place is decided by the frames it kept clear of", () => {
  const board = boardIn(box("b", {}), frame("f", { x: 200 }), frame("g", { x: 900 }));
  const read = (change: Result.Result<{ read: ReadonlyMap<string, unknown> }, unknown>) =>
    [...Result.getOrThrow(change).read.keys()].sort();
  const near = { of: "b", side: "right" as const };
  const all = ["b", "f", "g"];
  expect(read(adding(board, { things: [{ ref: "n", kind: "frame" }] }, env))).toEqual(all);
  expect(read(adding(board, { things: [{ ref: "n", kind: "frame", near }] }, env))).toEqual(all);
  expect(read(changing(board, [{ thing: "g", near }], env))).toEqual(all);
});
