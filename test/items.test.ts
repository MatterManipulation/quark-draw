// Live items placed by agents, as a person places them from the toolbar:
// Matter's stand-in answers for the quarks whose items they are (`gluons`),
// as main does for `Gluons.named` in an agent's call.

import { expect, it } from "@effect/vitest";
import { startQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import draw from "../src/index.js";
import { BoardScene, Boards, Things } from "../src/service.js";
import { LIVE_ITEMS_MOST, liveItemOf, TILE } from "../ui/live-items.js";

type Stored = Record<string, unknown> & {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted: boolean;
  boundElements: { id: string; type: string }[] | null;
};

/** A terminal named Home, a PDF, and any item named `gone` is gone. */
const gluons = {
  terminal: {
    title: "Terminal",
    kinds: {
      "terminal-session": (id: string) =>
        id === "gone" ? { gone: true as const } : { title: id === "home" ? "Home" : id },
    },
  },
  pdf: { title: "PDF", kinds: { document: () => ({ title: "Spec.pdf" }) } },
};
const HOME = { quark: "terminal", kind: "terminal-session", id: "home" };
const SPEC = { quark: "pdf", kind: "document", id: "spec" };

/** A board open in a window, with a box on it, as a person has it. */
const launch = Effect.gen(function* () {
  const quark = yield* startQuark(draw, { gluons });
  const { id: board } = yield* quark.call(Boards.create, { title: "Launch plan" });
  const scene = yield* quark.follow(BoardScene.scene, { board });
  const { made } = yield* quark.agent.call(Things.add, {
    board,
    things: [{ ref: "plan", kind: "box", at: { x: 0, y: 0 } }],
  });
  return { quark, board, scene, plan: made.plan as string };
});
type Launched = Effect.Success<typeof launch>;

const stored = ({ scene }: Launched) =>
  Effect.map(
    scene.until(() => true),
    ({ things }) =>
      Object.fromEntries(
        Object.entries(things).map(([id, text]) => [id, JSON.parse(text) as Stored]),
      ),
  );
const outline = ({ quark, board }: Launched) => quark.agent.call(Things.outline, { board });
const tiles = (things: Record<string, Stored>) =>
  Object.values(things).filter((thing) => thing.type === "embeddable" && !thing.isDeleted);

it.effect("an item is placed as the window places it, and the outline says what it is", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark, plan } = board;
    const { made } = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [
        { ref: "term", item: HOME, near: { of: plan, side: "right" } },
        { ref: "spec", item: SPEC, near: { of: "term", side: "below" }, size: { w: 400, h: 500 } },
      ],
    });
    const things = yield* stored(board);
    const term = things[made.term as string] as Stored;
    // The editor's embed, holding Matter's reference exactly as it was given.
    expect(term).toMatchObject({
      type: "embeddable",
      x: (things[plan] as Stored).x + (things[plan] as Stored).width + 60,
      width: TILE.width,
      height: TILE.height,
      angle: 0,
      strokeColor: "transparent",
      backgroundColor: "transparent",
      roughness: 0,
      roundness: null,
      frameId: null,
      customData: {
        liveItem: {
          quark: { id: "terminal", title: "Terminal" },
          kind: "terminal-session",
          id: "home",
          title: "Home",
        },
      },
    });
    expect(liveItemOf(term as never)?.title).toBe("Home");
    const spec = things[made.spec as string] as Stored;
    expect(spec).toMatchObject({ width: 400, height: 500, y: term.y + term.height + 60 });
    const lines = (yield* outline(board)).split("\n");
    expect(lines).toContain(
      `${term.id} item "Home" (terminal-session of Terminal) at ${term.x},${term.y} size 480x300`,
    );
    expect(lines).toContain(
      `${spec.id} item "Spec.pdf" (document of PDF) at ${spec.x},${spec.y} size 400x500`,
    );
  }),
);

it.effect("each addition is said in one line", () =>
  Effect.gen(function* () {
    const { quark, board, plan } = yield* launch;
    const said = (input: Record<string, unknown>) =>
      quark.agent.describe(Things.add, { board, ...input } as never);
    expect(yield* said({ things: [{ ref: "a", item: HOME }] })).toBe("Put an item on Launch plan");
    expect(
      yield* said({
        things: [
          { ref: "a", item: HOME },
          { ref: "b", item: SPEC },
        ],
      }),
    ).toBe("Put 2 items on Launch plan");
    expect(
      yield* said({
        things: [
          { ref: "a", item: HOME },
          { ref: "b", kind: "box" },
        ],
        arrows: [{ from: plan, to: "a" }],
      }),
    ).toBe("Add an item, a box and an arrow to Launch plan");
  }),
);

it.effect("an item is on a board once: named again, its tile answers and stays", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark } = board;
    const { made } = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [
        { ref: "one", item: HOME, at: { x: 1000, y: 0 } },
        { ref: "two", item: HOME, at: { x: 5000, y: 0 } },
      ],
    });
    expect(made.two).toBe(made.one);
    const again = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [{ ref: "three", item: HOME, at: { x: 9000, y: 9000 } }],
    });
    expect(again.made.three).toBe(made.one);
    const things = yield* stored(board);
    expect(tiles(things)).toHaveLength(1);
    expect(things[made.one as string]).toMatchObject({ x: 1000, y: 0 });
    // Removed and placed again, it comes back in its own tile, as the
    // window brings it back, so the person's Undo of the removal finds it there.
    yield* quark.agent.call(Things.erase, { board: board.board, things: [made.one as string] });
    const back = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [{ ref: "four", item: HOME }],
    });
    expect(back.made.four).toBe(made.one);
    expect(tiles(yield* stored(board))).toHaveLength(1);
  }),
);

it.effect("a board holds its most live items, and refuses one more with nothing written", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark } = board;
    yield* quark.agent.call(Things.add, {
      board: board.board,
      things: Array.from({ length: LIVE_ITEMS_MOST }, (_, index) => ({
        ref: `t${index}`,
        item: { ...HOME, id: `shell ${index}` },
      })),
    });
    const before = yield* stored(board);
    expect(tiles(before)).toHaveLength(LIVE_ITEMS_MOST);
    const refused = yield* Effect.flip(
      quark.agent.call(Things.add, {
        board: board.board,
        things: [
          { ref: "box", kind: "box" },
          { ref: "more", item: SPEC },
        ],
      }),
    );
    expect(refused).toMatchObject({
      _tag: "LIVE_ITEMS_FULL",
      message: `A board holds at most ${LIVE_ITEMS_MOST} live items.`,
    });
    expect(yield* stored(board)).toEqual(before);
    // One already there is still answered.
    const { made } = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [{ ref: "again", item: { ...HOME, id: "shell 0" } }],
    });
    expect(before[made.again as string]).toBeDefined();
  }),
);

it.effect("an item Matter can't hold fails with Matter's own failure, and nothing is written", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark } = board;
    const before = yield* stored(board);
    const add = (item: typeof HOME) =>
      Effect.flip(
        quark.agent.call(Things.add, {
          board: board.board,
          things: [
            { ref: "box", kind: "box" },
            { ref: "it", item },
          ],
        }),
      );
    expect(yield* add({ ...HOME, id: "gone" })).toMatchObject({ _tag: "GLUON_GONE" });
    expect(yield* add({ ...HOME, kind: "window" })).toMatchObject({
      _tag: "GLUON_KIND_UNKNOWN",
    });
    expect(yield* add({ ...HOME, quark: "browser" })).toMatchObject({
      _tag: "DEPENDENCY_UNAVAILABLE",
    });
    // A call no agent made names no item.
    expect(
      yield* Effect.flip(
        quark.call(Things.add, { board: board.board, things: [{ ref: "it", item: HOME }] }),
      ),
    ).toMatchObject({ _tag: "NO_CALLING_AGENT" });
    expect(yield* stored(board)).toEqual(before);
  }),
);

it.effect("an arrow attaches to a tile and follows it as it moves", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark, plan } = board;
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [{ ref: "term", item: HOME, at: { x: 600, y: 0 } }],
      arrows: [{ from: plan, to: "term" }],
    });
    const term = made.term as string;
    const arrow = arrows[0] as string;
    let things = yield* stored(board);
    expect(things[arrow]).toMatchObject({
      startBinding: { elementId: plan },
      endBinding: { elementId: term },
    });
    expect(things[term]?.boundElements).toContainEqual({ id: arrow, type: "arrow" });
    expect(yield* outline(board)).toContain(`${arrow} arrow ${plan} -> ${term}`);
    yield* quark.agent.call(Things.edit, {
      board: board.board,
      changes: [
        {
          thing: term,
          at: { x: 600, y: 400 },
        },
      ],
    });
    things = yield* stored(board);
    const now = things[arrow] as Stored & { points: [number, number][] };
    expect(now.endBinding).toMatchObject({ elementId: term });
    // Its end is on the tile where it is now, within the gap the editor leaves.
    const [dx, dy] = now.points.at(-1) ?? [0, 0];
    expect(now.x + dx).toBeGreaterThan(600 - 20);
    expect(now.y + dy).toBeGreaterThan(400 - 20);
    expect(now.y + dy).toBeLessThan(400 + TILE.height + 20);
  }),
);

it.effect("a tile is moved, sized and removed, and never turned, written on or coloured", () =>
  Effect.gen(function* () {
    const board = yield* launch;
    const { quark, plan } = board;
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board: board.board,
      things: [{ ref: "term", item: HOME }],
      arrows: [{ from: plan, to: "term" }],
    });
    const term = made.term as string;
    expect(
      yield* quark.agent.describe(Things.edit, {
        board: board.board,
        changes: [{ thing: term, at: { x: 0, y: 300 } }],
      }),
    ).toBe("Move Home");
    expect(
      yield* quark.agent.call(Things.edit, {
        board: board.board,
        changes: [{ thing: term, at: { x: 0, y: 300 }, size: { w: 800, h: 500 } }],
      }),
    ).toBe(`${term} item "Home" (terminal-session of Terminal) at 0,300 size 800x500`);
    const before = yield* stored(board);
    const refused = (edit: { text?: string; fontSize?: 28; fill?: string; stroke?: string }) =>
      Effect.flip(
        quark.agent.call(Things.edit, { board: board.board, changes: [{ thing: term, ...edit }] }),
      );
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.edit, { board: board.board, changes: [{ thing: term, angle: 1 }] }),
      ),
    ).toMatchObject({
      _tag: "DOES_NOT_TURN",
    });
    expect(yield* refused({ text: "Logs" })).toMatchObject({ _tag: "TAKES_NO_TEXT" });
    expect(yield* refused({ fontSize: 28 })).toMatchObject({ _tag: "TAKES_NO_TEXT" });
    expect(yield* refused({ fill: "red" })).toMatchObject({ _tag: "TAKES_NO_COLOR" });
    expect(yield* refused({ stroke: "red" })).toMatchObject({ _tag: "TAKES_NO_COLOR" });
    expect(yield* stored(board)).toEqual(before);
    expect(yield* quark.agent.describe(Things.erase, { board: board.board, things: [term] })).toBe(
      "Remove Home and an arrow",
    );
    yield* quark.agent.call(Things.erase, { board: board.board, things: [term] });
    const things = yield* stored(board);
    expect(things[term]).toMatchObject({ isDeleted: true });
    expect(things[arrows[0] as string]).toMatchObject({ isDeleted: true });
    expect(yield* outline(board)).not.toContain("item");
  }),
);
