// The built quark as Matter runs it: deleting a board asks the person on a
// card, and a store of another format is refused as it is.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { runQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import { BoardGluon } from "../src/boards.js";
import { BoardScene, Boards } from "../src/service.js";
import { STORE_FILE } from "../src/store.js";

const folder = join(import.meta.dirname, "..");
const thing = (id: string) => JSON.stringify({ id, version: 1, versionNonce: 1, isDeleted: false });

it.effect("deleting a board asks the person by its name, then deletes that board alone", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({
      folder,
      // The person keeps Hiring and lets Launch plan go.
      answer: (asked) => (asked.title.includes("Hiring") ? "cancelled" : "confirmed"),
    });
    const launch = yield* quark.call(Boards.create, { title: "Launch plan" });
    const hiring = yield* quark.call(Boards.create, { title: "Hiring" });
    for (const board of [launch.id, hiring.id])
      yield* quark.call(BoardScene.commit, { board, things: [thing(`${board}-a`)] });
    const reading = yield* quark.follow(BoardScene.scene, { board: launch.id });
    yield* reading.until(() => true);

    const declined = yield* Effect.flip(quark.agent.call(Boards.remove, { board: hiring.id }));
    expect(declined).toMatchObject({ code: "DECLINED" });
    expect(yield* quark.agent.call(Boards.remove, { board: launch.id })).toBe(
      "Deleted “Launch plan” and everything on it.",
    );

    expect(quark.asked.map(({ input }) => [input.title, input.danger])).toEqual([
      ["Delete “Hiring”?", true],
      ["Delete “Launch plan”?", true],
    ]);
    expect((yield* quark.agent.call(Boards.list)).map(({ id }) => id)).toEqual([hiring.id]);
    const kept = yield* quark.follow(BoardScene.scene, { board: hiring.id });
    expect((yield* kept.until(() => true)).things).toEqual({
      [`${hiring.id}-a`]: thing(`${hiring.id}-a`),
    });
    // Whoever read the deleted board is told it is gone, as is whoever holds it.
    expect(yield* Effect.flip(reading.until(() => false))).toMatchObject({ _tag: "BOARD_GONE" });
    expect(yield* quark.call(BoardGluon.describe, { id: launch.id })).toEqual({ gone: true });
    expect(yield* Effect.flip(quark.call(Boards.remove, { board: launch.id }))).toMatchObject({
      _tag: "BOARD_GONE",
    });
  }),
);

it.effect("a store of another format is refused, its bytes as they were", () =>
  Effect.gen(function* () {
    const other = new Database(":memory:");
    other.exec("CREATE TABLE boards (id TEXT)");
    other.pragma("user_version = 7");
    const bytes = new Uint8Array(other.serialize());
    other.close();
    const quark = yield* runQuark({ folder, data: { [STORE_FILE]: bytes } });
    // Draw doesn't start, and says why.
    const refused = yield* Effect.flip(quark.call(Boards.list));
    expect(refused._tag).toBe("QUARK_NOT_RUNNING");
    expect(refused.message).toContain("saved boards are from another version");
    const kept = yield* Effect.promise(() => readFile(join(quark.dataDir, STORE_FILE)));
    expect(new Uint8Array(kept)).toEqual(bytes);
  }),
);

it.effect("an empty store, left by a first start that stopped early, starts as new", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder, data: { [STORE_FILE]: new Uint8Array() } });
    yield* quark.call(Boards.create, { title: "Launch plan" });
    expect(yield* quark.call(Boards.list)).toMatchObject([{ title: "Launch plan" }]);
  }),
);
