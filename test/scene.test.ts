// A board's things through `commit`, the one door, and the scene its readers
// follow: which copy of a thing is kept, what a commit answers, and what it
// refuses whole.

import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { startQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import draw from "../src/index.js";
import { BoardScene, Boards, THING_MAX } from "../src/service.js";
import { STORE_FILE } from "../src/store.js";

/** One of the editor's things as its JSON text, with whatever else it holds. */
const thing = (
  id: string,
  version: number,
  versionNonce: number,
  more: Record<string, unknown> = {},
) => JSON.stringify({ id, type: "rectangle", version, versionNonce, isDeleted: false, ...more });

/** What a purge keeps of a deleted thing. */
const tombstone = (
  id: string,
  version: number,
  versionNonce: number,
  more: Record<string, unknown> = {},
) => JSON.stringify({ id, type: "rectangle", version, versionNonce, isDeleted: true, ...more });

/** A quark with one board, and that board's id. */
const withBoard = Effect.gen(function* () {
  const quark = yield* startQuark(draw);
  const { id } = yield* quark.call(Boards.create, { title: "Launch plan" });
  return { quark, board: id };
});

it.effect("a newer version of a thing replaces the stored one", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 1, 7, { x: 0 })] });
    const answer = yield* quark.call(BoardScene.commit, {
      board,
      things: [thing("a", 2, 9, { x: 40 })],
    });
    expect(answer).toEqual({ lost: [] });
    const { things } = yield* scene.until(() => true);
    expect(things).toEqual({ a: thing("a", 2, 9, { x: 40 }) });
  }),
);

it.effect("on a tie of versions, the lower nonce is kept", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 2, 50)] });
    const lower = yield* quark.call(BoardScene.commit, { board, things: [thing("a", 2, 30)] });
    const higher = yield* quark.call(BoardScene.commit, { board, things: [thing("a", 2, 90)] });
    expect([lower, higher]).toEqual([{ lost: [] }, { lost: ["a"] }]);
    expect((yield* scene.until(() => true)).things).toEqual({ a: thing("a", 2, 30) });
  }),
);

it.effect("a commit answers the things whose stored version was newer, and keeps the rest", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 3, 1), thing("b", 1, 1)] });
    const answer = yield* quark.call(BoardScene.commit, {
      board,
      things: [thing("a", 2, 1), thing("b", 2, 1)],
    });
    expect(answer).toEqual({ lost: ["a"] });
    expect((yield* scene.until(() => true)).things).toEqual({
      a: thing("a", 3, 1),
      b: thing("b", 2, 1),
    });
  }),
);

it.effect("a thing equal to the stored one changes nothing and isn't lost", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 4, 4, { x: 1 })] });
    const before = yield* quark.read(Boards.state);
    yield* TestClock.adjust("1 minute");
    const answer = yield* quark.call(BoardScene.commit, {
      board,
      things: [thing("a", 4, 4, { x: 2 })],
    });
    expect(answer).toEqual({ lost: [] });
    expect((yield* scene.until(() => true)).things).toEqual({ a: thing("a", 4, 4, { x: 1 }) });
    // Not even the board's last change moved.
    expect(yield* quark.read(Boards.state)).toEqual(before);
  }),
);

it.effect("a deleted thing stays deleted, and goes when the board is next opened", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    yield* Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* quark.follow(BoardScene.scene, { board });
        yield* quark.call(BoardScene.commit, {
          board,
          things: [thing("a", 1, 1), thing("b", 1, 1)],
        });
        yield* quark.call(BoardScene.commit, {
          board,
          things: [thing("a", 2, 1, { isDeleted: true })],
        });
        // A window that still had it, as it was, doesn't bring it back.
        expect(yield* quark.call(BoardScene.commit, { board, things: [thing("a", 1, 1)] })).toEqual(
          { lost: ["a"] },
        );
        expect((yield* scene.until(() => true)).things).toEqual({
          a: thing("a", 2, 1, { isDeleted: true }),
          b: thing("b", 1, 1),
        });
        // A deleted thing doesn't count.
        expect((yield* quark.read(Boards.state)).boards[0]?.things).toBe(1);
      }),
    );
    // Its last reader left: the next to open it finds the deleted thing
    // cleared, only its id, version and nonce kept.
    const reopened = yield* quark.follow(BoardScene.scene, { board });
    expect((yield* reopened.until(() => true)).things).toEqual({
      a: tombstone("a", 2, 1),
      b: thing("b", 1, 1),
    });
  }),
);

it.effect("what is left of a deleted arrow or pen stroke is a deleted rectangle", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const points = [
      [0, 0],
      [10, 10],
    ];
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* quark.follow(BoardScene.scene, { board });
        yield* quark.call(BoardScene.commit, {
          board,
          things: [
            thing("arrow", 2, 1, { type: "arrow", isDeleted: true, index: "a1", points }),
            thing("pen", 2, 1, { type: "freedraw", isDeleted: true, index: "a2", points }),
            // What an earlier purge left of a line: its kind without its points.
            JSON.stringify({
              id: "line",
              type: "line",
              version: 2,
              versionNonce: 1,
              isDeleted: true,
            }),
          ],
        });
      }),
    );
    const reopened = yield* quark.follow(BoardScene.scene, { board });
    expect((yield* reopened.until(() => true)).things).toEqual({
      arrow: tombstone("arrow", 2, 1, { index: "a1" }),
      pen: tombstone("pen", 2, 1, { index: "a2" }),
      line: tombstone("line", 2, 1),
    });
  }),
);

it.effect("a commit held across a purge loses to the deletion it would have lost to", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* quark.follow(BoardScene.scene, { board });
        yield* quark.call(BoardScene.commit, { board, things: [thing("a", 1, 1, { x: 0 })] });
        // Another writer deletes it far ahead of the copy a window holds.
        yield* quark.call(BoardScene.commit, {
          board,
          things: [thing("a", 99, 1, { isDeleted: true, x: 0, index: "a0" })],
        });
      }),
    );
    // The last reader left; the board opens again, purging the deletion.
    const scene = yield* quark.follow(BoardScene.scene, { board });
    const purged = { a: tombstone("a", 99, 1, { index: "a0" }) };
    expect((yield* scene.until(() => true)).things).toEqual(purged);
    // The window's held commit, a live copy at version 2, arrives now.
    expect(
      yield* quark.call(BoardScene.commit, { board, things: [thing("a", 2, 1, { x: 40 })] }),
    ).toEqual({ lost: ["a"] });
    expect((yield* scene.until(() => true)).things).toEqual(purged);
    expect((yield* quark.read(Boards.state)).boards[0]?.things).toBe(0);
    // A newer copy, as an undo of the deletion, is the newest on the thing.
    expect(yield* quark.call(BoardScene.commit, { board, things: [thing("a", 100, 1)] })).toEqual({
      lost: [],
    });
  }),
);

it.effect("a text past THING_MAX is refused as it comes in; one already on disk opens", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const large = thing("large", 1, 1, { pad: "x".repeat(THING_MAX) });
    const small = thing("small", 1, 1);
    expect(
      (yield* Effect.exit(quark.call(BoardScene.commit, { board, things: [large] })))._tag,
    ).toBe("Failure");
    yield* Effect.sync(() => {
      const db = new Database(join(quark.dataDir, STORE_FILE));
      db.prepare("INSERT INTO things VALUES (?, 'large', 1, 1, 0, ?, ?)").run(
        board,
        Buffer.byteLength(large),
        large,
      );
      db.close();
    });
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [small] });
    expect((yield* scene.until(({ things }) => "small" in things)).things).toEqual({
      large,
      small,
    });
  }),
);

it.effect("a commit that would take the board past its size keeps nothing", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 1, 1)] });
    // Seventeen things of nearly the most a thing holds: past 16 MiB together.
    const big = Array.from({ length: 17 }, (_, n) =>
      thing(`big-${n}`, 1, 1, { pad: "x".repeat(THING_MAX - 200) }),
    );
    const refused = yield* Effect.flip(
      quark.call(BoardScene.commit, { board, things: [thing("a", 2, 1), ...big] }),
    );
    expect(refused._tag).toBe("BOARD_FULL");
    expect((yield* scene.until(() => true)).things).toEqual({ a: thing("a", 1, 1) });
    yield* quark.restart;
    const restarted = yield* quark.follow(BoardScene.scene, { board });
    expect((yield* restarted.until(() => true)).things).toEqual({ a: thing("a", 1, 1) });
    // Sixteen fit.
    expect(yield* quark.call(BoardScene.commit, { board, things: big.slice(0, 16) })).toEqual({
      lost: [],
    });
  }),
);

it.effect("a commit with a thing Draw can't read keeps none of it", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    const unreadable = [
      "not JSON",
      "[]",
      JSON.stringify({ id: "b", version: 1, versionNonce: 1 }),
      JSON.stringify({ id: "b", version: 1.5, versionNonce: 1, isDeleted: false }),
      JSON.stringify({ id: "", version: 1, versionNonce: 1, isDeleted: false }),
    ];
    for (const text of unreadable) {
      const refused = yield* Effect.flip(
        quark.call(BoardScene.commit, { board, things: [thing("a", 1, 1), text] }),
      );
      expect(refused._tag, text).toBe("THING_UNREADABLE");
    }
    expect((yield* scene.until(() => true)).things).toEqual({});
    yield* quark.restart;
    const restarted = yield* quark.follow(BoardScene.scene, { board });
    expect((yield* restarted.until(() => true)).things).toEqual({});
  }),
);

it.effect("deleted things leave room and deletion can grow their stored text at the cap", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    // Emoji count as one code point at the boundary and four UTF-8 bytes on disk.
    const full = Array.from({ length: 16 }, (_, n) =>
      thing(`big-${n}`, 1, 1, {
        pad: "x".repeat(THING_MAX - 200),
      }),
    );
    yield* quark.call(BoardScene.commit, { board, things: full });
    const scene = yield* quark.follow(BoardScene.scene, { board });
    const deleted = thing("big-0", 2, 1, { isDeleted: true, pad: "🚀".repeat(THING_MAX - 200) });
    expect(yield* quark.call(BoardScene.commit, { board, things: [deleted] })).toEqual({
      lost: [],
    });
    expect((yield* scene.until(() => true)).things["big-0"]).toBe(deleted);
    expect(
      yield* quark.call(BoardScene.commit, {
        board,
        things: [
          thing("replacement", 1, 1, {
            pad: "x".repeat(THING_MAX - 200),
          }),
        ],
      }),
    ).toEqual({ lost: [] });
    // Shrinking the live content is also accepted.
    const smaller = thing("big-1", 2, 1);
    expect(yield* quark.call(BoardScene.commit, { board, things: [smaller] })).toEqual({
      lost: [],
    });
    expect((yield* quark.read(Boards.state)).boards[0]?.things).toBe(16);
  }),
);

it.effect("what is selected is the scene's, for its readers", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    const scene = yield* quark.follow(BoardScene.scene, { board });
    yield* quark.call(BoardScene.commit, { board, things: [thing("a", 1, 1), thing("b", 1, 1)] });
    yield* quark.call(BoardScene.select, { board, ids: ["b"] });
    expect((yield* scene.until(() => true)).selected).toEqual(["b"]);
  }),
);

it.effect("boards and their things outlive a restart", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* withBoard;
    yield* quark.call(BoardScene.commit, {
      board,
      things: [thing("a", 1, 1), thing("b", 3, 2, { isDeleted: true })],
    });
    yield* quark.restart;
    expect((yield* quark.read(Boards.state)).boards).toMatchObject([
      { id: board, title: "Launch plan", things: 1 },
    ]);
    const scene = yield* quark.follow(BoardScene.scene, { board });
    expect((yield* scene.until(() => true)).things).toEqual({
      a: thing("a", 1, 1),
      b: tombstone("b", 3, 2),
    });
  }),
);
