// Draw's one database, `draw.db` in its data folder: the boards and the
// things on them. This file owns its format, opens it and holds every
// statement run on it.
import { chmodSync, statSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { StoreFormatUnknown, StoreUnreadable } from "./failures.js";
import { type Board, StoreFailed } from "./service.js";
import { readThing, type Thing, tombstoneOf } from "./things.js";

export const STORE_FILE = "draw.db";
/** The one format, as SQLite's `user_version`. A file of any other number is
 * refused with its bytes as they are: nothing is converted. */
const FORMAT = 1;

// A thing's `bytes` is its text's size in UTF-8, which a board's cap counts.
const TABLES = `
CREATE TABLE boards (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64 AND id NOT GLOB '*[^a-z0-9-]*'),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  made TEXT NOT NULL,
  changed TEXT NOT NULL
) STRICT;
CREATE INDEX boards_newest ON boards (changed DESC, id);
CREATE TABLE things (
  board TEXT NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  nonce INTEGER NOT NULL,
  deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
  bytes INTEGER NOT NULL CHECK (bytes = length(CAST(text AS BLOB))),
  text TEXT NOT NULL,
  PRIMARY KEY (board, id)
) STRICT, WITHOUT ROWID;
`;

/** Whether `file` is new, or today's format; anything else fails, read only.
 * An unnumbered database with nothing in it is new: a first start that
 * stopped before it made the tables. */
const checked = (file: string): "new" | "current" => {
  if (!statSync(file, { throwIfNoEntry: false })) return "new";
  // SQLite may make or change its own -wal and -shm files while reading.
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const format = Number(db.pragma("user_version", { simple: true }));
    const tables = db
      .prepare<[], { count: number }>(
        "SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name IN ('boards', 'things')",
      )
      .get();
    if (format === FORMAT && tables?.count === 2) return "current";
    if (format === 0 && !db.prepare("SELECT name FROM sqlite_schema LIMIT 1").get()) return "new";
    throw new StoreFormatUnknown({ format });
  } finally {
    db.close();
  }
};

/** Opens today's store in `dataDir`, made whole when new, for the run. */
export const openStore = (dataDir: string) =>
  Effect.gen(function* () {
    const file = join(dataDir, STORE_FILE);
    const db = yield* Effect.acquireRelease(
      Effect.try({
        try: () => {
          // Checked before write access: even setting the journal mode writes.
          const kind = checked(file);
          const db = new Database(file, { fileMustExist: kind === "current" });
          try {
            if (process.platform !== "win32") chmodSync(file, 0o600);
            db.pragma("journal_mode = WAL");
            // A commit is on disk before it is published.
            db.pragma("synchronous = FULL");
            db.pragma("foreign_keys = ON");
            if (kind === "new")
              db.transaction(() => {
                db.exec(TABLES);
                db.pragma(`user_version = ${FORMAT}`);
              })();
            return db;
          } catch (cause) {
            db.close();
            throw cause;
          }
        },
        catch: (cause) =>
          cause instanceof StoreFormatUnknown ? cause : new StoreUnreadable({ cause }),
      }),
      (db) => Effect.sync(() => db.close()),
    );
    return storeOf(db);
  });

type BoardRow = { id: string; title: string; at: string; things: number };
type ThingRow = { version: number; nonce: number; deleted: number; bytes: number };

const BOARDS = `SELECT b.id, b.title, b.changed AS at,
  (SELECT count(*) FROM things t WHERE t.board = b.id AND t.deleted = 0) AS things
  FROM boards b`;

const storeOf = (db: Database.Database) => {
  const boards = db.prepare<[], BoardRow>(`${BOARDS} ORDER BY b.changed DESC, b.id`);
  const board = db.prepare<[string], BoardRow>(`${BOARDS} WHERE b.id = ?`);
  const insertBoard = db.prepare<[string, string, string, string]>(
    "INSERT INTO boards (id, title, made, changed) VALUES (?, ?, ?, ?)",
  );
  const renameBoard = db.prepare<[string, string, string]>(
    "UPDATE boards SET title = ?, changed = ? WHERE id = ?",
  );
  const touchBoard = db.prepare<[string, string]>("UPDATE boards SET changed = ? WHERE id = ?");
  // Its things go with it (`ON DELETE CASCADE`).
  const deleteBoard = db.prepare<[string]>("DELETE FROM boards WHERE id = ?");
  const thing = db.prepare<[string, string], ThingRow>(
    "SELECT version, nonce, deleted, bytes FROM things WHERE board = ? AND id = ?",
  );
  const putThing = db.prepare<[string, string, number, number, number, number, string]>(
    `INSERT INTO things (board, id, version, nonce, deleted, bytes, text) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (board, id) DO UPDATE SET version = excluded.version, nonce = excluded.nonce,
       deleted = excluded.deleted, bytes = excluded.bytes, text = excluded.text`,
  );
  const texts = db.prepare<[string], { id: string; text: string }>(
    "SELECT id, text FROM things WHERE board = ?",
  );
  const size = db.prepare<[string], { bytes: number }>(
    "SELECT coalesce(sum(bytes), 0) AS bytes FROM things WHERE board = ? AND deleted = 0",
  );
  const deleted = db.prepare<[string], { id: string; text: string }>(
    "SELECT id, text FROM things WHERE board = ? AND deleted = 1",
  );

  // Reads and writes run whole in one turn of the process.
  return {
    boards: (): Board[] => boards.all(),
    board: (id: string): Board | undefined => board.get(id),
    insertBoard: (id: string, title: string, at: string) => insertBoard.run(id, title, at, at),
    /** Whether the board was there to rename. */
    renameBoard: (id: string, title: string, at: string) =>
      renameBoard.run(title, at, id).changes > 0,
    touchBoard: (id: string, at: string) => touchBoard.run(at, id),
    /** Whether the board was there to delete. */
    deleteBoard: (id: string) => deleteBoard.run(id).changes > 0,
    thing: (boardId: string, id: string) => thing.get(boardId, id),
    putThing: (boardId: string, { id, version, nonce, deleted, text }: Thing, bytes: number) =>
      putThing.run(boardId, id, version, nonce, deleted ? 1 : 0, bytes, text),
    /** Every thing's text on the board, by its id, deleted ones included. */
    texts: (boardId: string): Record<string, string> =>
      Object.fromEntries(texts.all(boardId).map(({ id, text }) => [id, text])),
    /** The board's size in UTF-8 bytes, without deleted things. */
    size: (boardId: string) => size.get(boardId)?.bytes ?? 0,
    /** Each deleted thing's content cleared, its id, version and nonce
     * kept (`tombstoneOf`): no later copy it would have beaten comes back. */
    purge: (boardId: string) => {
      for (const { id, text } of deleted.all(boardId)) {
        const thing = readThing(text);
        if (!thing || thing.id !== id) continue;
        const tombstone = tombstoneOf(thing);
        if (tombstone !== text)
          putThing.run(
            boardId,
            id,
            thing.version,
            thing.nonce,
            1,
            Buffer.byteLength(tombstone),
            tombstone,
          );
      }
    },
    /** `body` as one transaction: committed when it succeeds, rolled back
     * when it fails or throws. */
    transact: <A, E>(body: () => Result.Result<A, E>): Effect.Effect<A, E | StoreFailed> =>
      Effect.flatMap(
        Effect.suspend((): Effect.Effect<Result.Result<A, E>, StoreFailed> => {
          db.exec("BEGIN IMMEDIATE");
          try {
            const result = body();
            db.exec(Result.isSuccess(result) ? "COMMIT" : "ROLLBACK");
            return Effect.succeed(result);
          } catch (cause) {
            // SQLite ends the transaction itself after some failures.
            if (db.inTransaction) db.exec("ROLLBACK");
            // Only SQLite's own refusal (a full disk, a broken file) is the
            // store failing; anything else thrown in here is a bug, and stays one.
            return cause instanceof Database.SqliteError
              ? Effect.fail(new StoreFailed({ cause }))
              : Effect.die(cause);
          }
        }),
        Effect.fromResult,
      ),
  };
};

export type Store = ReturnType<typeof storeOf>;
