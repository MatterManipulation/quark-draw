// The boards: the list every window and agent reads, kept as the store's
// rows, and each board offered as a gluon (`held-board`).
import { randomUUID } from "node:crypto";
import {
  type Call,
  callLine,
  Gluons,
  type Handlers,
  Person,
  type QuarkState,
} from "@matter/sdk/backend";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { type Board, BoardChanged, BoardGone, type Boards, StoreFailed } from "./service.js";
import type { Store } from "./store.js";

/** A board held in another quark, drawn there by the view of this kind. */
export const HELD_BOARD = "held-board";
export const BoardGluon = Gluons.of(HELD_BOARD);
const UNTITLED = "Untitled board";

/** What `Gluons.changed` needs, which the kit doesn't export by name. */
export type GluonChanges = Effect.Services<ReturnType<typeof Gluons.changed>>;

/** Runs a write alone and whole: one at a time, from its transaction to what
 * it published, so the boards and a scene never fall behind the store. */
export type Lane = <A, E, R>(write: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;

export const now = Effect.map(DateTime.now, DateTime.formatIso);

/** What the gluon says of a board. */
const described = ({ title, things }: Board) => ({
  title,
  status: things === 0 ? "Empty" : things === 1 ? "1 thing" : `${things} things`,
});

/** The boards' handlers over `store`; `ended` ends a removed board's readers. */
export const boardsOf = (
  store: Store,
  state: QuarkState<typeof Boards.state>,
  lane: Lane,
  ended: (board: string) => Effect.Effect<void>,
) => {
  /** The board by its id, as the list holds it: what a handler and a
   * describer both look a board up by. */
  const boardOf = (id: string) =>
    Effect.flatMap(state.get, ({ boards }) => {
      const found = boards.find((board) => board.id === id);
      return found ? Effect.succeed(found) : Effect.fail(new BoardGone());
    });

  /** Puts the board's row where the list orders it (newest first), or takes
   * it out once it is gone; answers the row. */
  const publish = (id: string) =>
    Effect.gen(function* () {
      const row = yield* Effect.try({
        try: () => store.board(id),
        catch: (cause) => new StoreFailed({ cause }),
      });
      yield* state.change((draft) => {
        const was = draft.boards.findIndex((board) => board.id === id);
        if (was >= 0) draft.boards.splice(was, 1);
        if (!row) return;
        const after = draft.boards.findIndex(
          (board) => board.at < row.at || (board.at === row.at && board.id > row.id),
        );
        draft.boards.splice(after < 0 ? draft.boards.length : after, 0, row);
      });
      return row;
    });

  const handlers = {
    state,
    list: () => Effect.map(state.get, ({ boards }) => boards),
    create: Effect.fn(function* ({ title }) {
      const board = {
        id: randomUUID(),
        title: title?.trim() ?? UNTITLED,
        at: yield* now,
        things: 0,
      };
      yield* lane(
        Effect.gen(function* () {
          yield* store.transact(() =>
            Result.succeed(store.insertBoard(board.id, board.title, board.at)),
          );
          yield* publish(board.id);
          yield* Gluons.changed(HELD_BOARD, board.id);
        }),
      );
      return board;
    }),
    rename: Effect.fn(function* ({ board, title }) {
      const { title: was } = yield* boardOf(board);
      const at = yield* now;
      yield* lane(
        Effect.gen(function* () {
          yield* store.transact(() =>
            store.renameBoard(board, title.trim(), at)
              ? Result.succeed(undefined)
              : Result.fail(new BoardGone()),
          );
          yield* publish(board);
          yield* Gluons.changed(HELD_BOARD, board);
        }),
      );
      return `Renamed “${was}” to “${title.trim()}”.`;
    }),
    remove: Effect.fn(function* ({ board }) {
      const { title } = yield* boardOf(board);
      yield* Person.confirm({
        title: `Delete “${title}”?`,
        summary: "Everything on it is deleted with it.",
        confirmLabel: "Delete",
        danger: true,
      });
      // The transaction checks the name shown on the card before deleting.
      yield* lane(
        Effect.gen(function* () {
          yield* store.transact((): Result.Result<void, BoardGone | BoardChanged> => {
            const found = store.board(board);
            if (!found) return Result.fail(new BoardGone());
            if (found.title !== title) return Result.fail(new BoardChanged());
            store.deleteBoard(board);
            return Result.succeed(undefined);
          });
          yield* publish(board);
          yield* ended(board);
          yield* Gluons.changed(HELD_BOARD, board);
        }),
      );
      return `Deleted “${title}” and everything on it.`;
    }),
  } satisfies Handlers<typeof Boards, Call | Person | GluonChanges>;

  const describe = {
    rename: ({ board, title }: { readonly board: string; readonly title: string }) =>
      Effect.map(boardOf(board), (found) => callLine`Rename ${found.title} to ${title.trim()}`),
  };

  const gluon = {
    find: ({ query, limit }) =>
      Effect.map(state.get, ({ boards }) => {
        const words = (query ?? "").trim().toLowerCase();
        const matches = boards.filter(
          (board) => !words || board.title.toLowerCase().includes(words),
        );
        return {
          items: matches.slice(0, limit).map(({ id, title }) => ({ id, title })),
          more: matches.length > limit,
        };
      }),
    describe: ({ id }) =>
      Effect.map(state.get, ({ boards }) => {
        const board = boards.find((each) => each.id === id);
        return board ? described(board) : { gone: true as const };
      }),
  } satisfies Handlers<typeof BoardGluon>;

  return { handlers, describe, gluon, boardOf, publish };
};
