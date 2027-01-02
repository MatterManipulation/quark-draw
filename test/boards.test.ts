// The boards' list, a rename and the line that asks for it, and a board as
// a gluon.
import { expect, it } from "@effect/vitest";
import { startQuark } from "@matter/testing";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { BoardGluon } from "../src/boards.js";
import draw from "../src/index.js";
import { BoardScene, Boards, Things, Title } from "../src/service.js";

const thing = (id: string, version: number, more: Record<string, unknown> = {}) =>
  JSON.stringify({ id, version, versionNonce: 1, isDeleted: false, ...more });

it.effect("a renamed board is kept when the person approves its old name", () =>
  Effect.gen(function* () {
    const asked = yield* Deferred.make<void>();
    const answer = yield* Deferred.make<"confirmed">();
    const quark = yield* startQuark(draw, {
      answer: () => Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(answer)),
    });
    const { id } = yield* quark.call(Boards.create, { title: "Launch plan" });
    const removing = yield* Effect.forkScoped(
      Effect.result(quark.call(Boards.remove, { board: id })),
    );
    yield* Deferred.await(asked);
    yield* quark.call(Boards.rename, { board: id, title: "Hiring" });
    yield* Deferred.succeed(answer, "confirmed");
    expect(yield* Fiber.join(removing)).toMatchObject({
      _tag: "Failure",
      failure: { code: "BOARD_CHANGED" },
    });
    yield* quark.restart;
    expect(yield* quark.call(Boards.list)).toMatchObject([{ id, title: "Hiring" }]);
  }),
);

it("board titles refuse control characters while keeping ordinary Unicode", () => {
  const accepts = Schema.is(Title);
  for (const control of ["\n", "\r", "\t", "\0", "\u007f", "\u0085"])
    expect(accepts(`Launch${control}plan`)).toBe(false);
  expect(accepts("Launch 🚀 plan")).toBe(true);
});

it.effect("boards are listed newest first by their last change, untitled ones by that name", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const first = yield* quark.call(Boards.create, { title: "Launch plan" });
    yield* TestClock.adjust("1 minute");
    const second = yield* quark.call(Boards.create, {});
    expect(second.title).toBe("Untitled board");
    expect((yield* quark.agent.call(Boards.list)).map(({ id }) => id)).toEqual([
      second.id,
      first.id,
    ]);
    // A change to the first brings it to the top.
    yield* TestClock.adjust("1 minute");
    yield* quark.call(BoardScene.commit, { board: first.id, things: [thing("a", 1)] });
    expect((yield* quark.read(Boards.state)).boards).toMatchObject([
      { id: first.id, things: 1 },
      { id: second.id, things: 0 },
    ]);
  }),
);

it.effect("a rename is asked for by the board's name, and renames that board", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const launch = yield* quark.call(Boards.create, { title: "Launch plan" });
    const other = yield* quark.call(Boards.create, { title: "Hiring" });
    expect(yield* quark.agent.describe(Boards.rename, { board: launch.id, title: "Roadmap" })).toBe(
      "Rename Launch plan to Roadmap",
    );
    yield* TestClock.adjust("1 minute");
    // It answers what it did, naming the board.
    expect(yield* quark.agent.call(Boards.rename, { board: launch.id, title: "Roadmap" })).toBe(
      "Renamed “Launch plan” to “Roadmap”.",
    );
    // A rename is a change: the board comes first.
    expect((yield* quark.agent.call(Boards.list)).map(({ id, title }) => [id, title])).toEqual([
      [launch.id, "Roadmap"],
      [other.id, "Hiring"],
    ]);
  }),
);

it.effect("renaming a board that isn't there fails, and has no line", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    expect(
      yield* quark.agent.describe(Boards.rename, { board: "no-such-board", title: "Roadmap" }),
    ).toBeUndefined();
    const refused = yield* Effect.flip(
      quark.agent.call(Boards.rename, { board: "no-such-board", title: "Roadmap" }),
    );
    expect(refused).toMatchObject({
      code: "BOARD_GONE",
      message: "No board has that id or title.",
    });
  }),
);

it.effect("an agent names a board by its id or its title, whatever its case and outer spaces", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw, { answer: () => "confirmed" });
    const launch = yield* quark.call(Boards.create, { title: "Launch plan" });
    // Called as the first one's id: the id names the first.
    const decoy = yield* quark.call(Boards.create, { title: launch.id });
    for (const board of [launch.id, "Launch plan", "  launch PLAN "])
      expect(yield* quark.agent.call(Things.outline, { board })).toBe(
        `Board "Launch plan" (${launch.id}): 0 things.\nNothing selected.`,
      );
    expect(yield* quark.agent.describe(Boards.rename, { board: "launch plan", title: "Q3" })).toBe(
      "Rename Launch plan to Q3",
    );
    yield* quark.agent.call(Boards.rename, { board: "launch plan", title: "Q3" });
    yield* quark.agent.call(Boards.remove, { board: "q3" });
    expect((yield* quark.agent.call(Boards.list)).map(({ id }) => id)).toEqual([decoy.id]);
  }),
);

it.effect("a title two boards have is refused with each one's id and last change", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const older = yield* quark.call(Boards.create, { title: "Launch plan" });
    yield* TestClock.adjust("1 minute");
    const newer = yield* quark.call(Boards.create, { title: "launch plan" });
    const refused = yield* Effect.flip(
      quark.agent.call(Things.add, { board: "Launch plan", things: [{ ref: "a", kind: "box" }] }),
    );
    expect(refused).toMatchObject({
      code: "BOARD_AMBIGUOUS",
      message: "2 boards have that title.",
      boards: [
        { id: newer.id, at: newer.at },
        { id: older.id, at: older.at },
      ],
    });
    expect(yield* quark.agent.call(Boards.list)).toMatchObject([{ things: 0 }, { things: 0 }]);
  }),
);

it.effect("a board as a gluon: found by its title, described by its count of things", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const launch = yield* quark.call(Boards.create, { title: "Launch plan" });
    yield* quark.call(Boards.create, { title: "Hiring" });
    expect(yield* quark.call(BoardGluon.find, { query: "launch", limit: 5 })).toEqual({
      items: [{ id: launch.id, title: "Launch plan" }],
      more: false,
    });
    expect(yield* quark.call(BoardGluon.describe, { id: launch.id })).toEqual({
      title: "Launch plan",
      status: "Empty",
    });
    yield* quark.call(BoardScene.commit, {
      board: launch.id,
      things: [thing("a", 1), thing("b", 1), thing("c", 1, { isDeleted: true })],
    });
    expect(yield* quark.call(BoardGluon.describe, { id: launch.id })).toEqual({
      title: "Launch plan",
      status: "2 things",
    });
    expect(yield* quark.call(BoardGluon.describe, { id: "no-such-board" })).toEqual({
      gone: true,
    });
  }),
);
