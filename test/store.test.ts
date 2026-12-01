import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { startQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import type * as Result from "effect/Result";
import draw from "../src/index.js";
import { BoardScene, Boards } from "../src/service.js";
import { openStore, STORE_FILE } from "../src/store.js";

it.effect("another app's version-one database is refused before any bytes or journal change", () =>
  Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "draw-store-test-"))),
      (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
    );
    const file = join(dir, STORE_FILE);
    const db = new Database(file);
    db.exec("CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('Keep this')");
    db.pragma("user_version = 1");
    db.close();
    const before = yield* Effect.promise(() => readFile(file));
    const refused = yield* Effect.flip(Effect.scoped(openStore(dir)));
    expect(refused).toMatchObject({ code: "STORE_FORMAT_UNKNOWN" });
    expect(yield* Effect.promise(() => readFile(file))).toEqual(before);
    expect(yield* Effect.promise(() => readdir(dir))).toEqual([STORE_FILE]);
  }),
);

it.effect("SQLite write refusals are coded and leave the saved board intact", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw, { answer: () => "confirmed" });
    const { id } = yield* quark.call(Boards.create, { title: "Launch plan" });
    const db = yield* Effect.acquireRelease(
      Effect.sync(() => new Database(join(quark.dataDir, STORE_FILE))),
      (db) =>
        Effect.sync(() => {
          if (db.open) db.close();
        }),
    );
    const writes: readonly [string, Effect.Effect<Result.Result<unknown, unknown>>][] = [
      ["INSERT ON boards", Effect.result(quark.call(Boards.create, { title: "Hiring" }))],
      [
        "UPDATE ON boards",
        Effect.result(quark.call(Boards.rename, { board: id, title: "Roadmap" })),
      ],
      ["DELETE ON boards", Effect.result(quark.call(Boards.remove, { board: id }))],
      [
        "INSERT ON things",
        Effect.result(
          quark.call(BoardScene.commit, {
            board: id,
            things: [JSON.stringify({ id: "a", version: 1, versionNonce: 1, isDeleted: false })],
          }),
        ),
      ],
    ];
    for (const [operation, write] of writes) {
      db.exec(`CREATE TRIGGER refuse_write BEFORE ${operation}
        BEGIN SELECT RAISE(ABORT, 'write refused'); END`);
      expect(yield* write).toMatchObject({ _tag: "Failure", failure: { code: "STORE_FAILED" } });
      db.exec("DROP TRIGGER refuse_write");
    }
    yield* quark.restart;
    expect(yield* quark.call(Boards.list)).toMatchObject([{ id, title: "Launch plan", things: 0 }]);
    // A file that can't be read as SQLite must never be treated as an absent store.
    yield* quark.stop;
    yield* Effect.sync(() => db.close());
    yield* Effect.promise(() => writeFile(join(quark.dataDir, STORE_FILE), "unreadable database"));
    expect(yield* Effect.flip(Effect.scoped(openStore(quark.dataDir)))).toMatchObject({
      code: "STORE_UNREADABLE",
    });
  }),
);
