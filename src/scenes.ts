// A board's content while someone looks at it, and `commit`, the one door
// every change to its things takes.
import { Gluons, type Handlers, type QuarkState, State } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { type boardsOf, type GluonChanges, HELD_BOARD, type Lane, now } from "./boards.js";
import {
  BoardFull,
  BoardGone,
  BoardScene,
  THING_MAX,
  ThingChanged,
  ThingUnreadable,
} from "./service.js";
import type { Store } from "./store.js";
import { kept, type Read, readThing, type Thing } from "./things.js";

/** The cap on live things' UTF-8 bytes. Deleted things stay for reconciliation
 * until the next open, but never prevent removing something. */
export const BOARD_BYTES = 16 * THING_MAX;

interface Open {
  readonly state: QuarkState<typeof BoardScene.scene>;
  /** Done once the board is removed, which ends its readers. */
  readonly gone: Deferred.Deferred<void>;
}

/** The scenes read now, one per board, each from its first reader to its last. */
export const openScenes = () => {
  const open = new Map<string, Open>();
  return {
    open,
    /** Ends the readers of a removed board with `BoardGone`. */
    ended: (board: string) => {
      const scene = open.get(board);
      return scene ? Effect.asVoid(Deferred.succeed(scene.gone, undefined)) : Effect.void;
    },
  };
};

/** What a commit kept, and what it answers. */
interface Committed {
  readonly lost: string[];
  readonly changed: ReadonlyMap<string, string>;
  /** The board's count of things before it. */
  readonly things: number;
}

/** The commit's things into the store, in one transaction: each kept by the
 * editor's rule, or the whole commit refused. Given what an agent's change
 * read, it is refused too when any of that changed since. */
const committed = (
  store: Store,
  board: string,
  things: readonly Thing[],
  at: string,
  read?: Read,
) =>
  store.transact((): Result.Result<Committed, BoardGone | BoardFull | ThingChanged> => {
    const found = store.board(board);
    if (!found) return Result.fail(new BoardGone());
    if (read) {
      for (const [id, was] of read) {
        const stored = store.thing(board, id);
        if (stored?.version !== was.version || stored.nonce !== was.nonce || stored.deleted)
          return Result.fail(new ThingChanged());
      }
    }
    const before = store.size(board);
    let size = before;
    const lost = new Set<string>();
    const changed = new Map<string, string>();
    for (const thing of things) {
      const stored = store.thing(board, thing.id);
      const which = kept(thing, stored);
      if (which === "stored") lost.add(thing.id);
      if (which !== "sent") continue;
      const bytes = Buffer.byteLength(thing.text);
      size += (thing.deleted ? 0 : bytes) - (stored && !stored.deleted ? stored.bytes : 0);
      store.putThing(board, thing, bytes);
      changed.set(thing.id, thing.text);
    }
    // A board already near its cap still takes a change that doesn't grow it.
    if (size > BOARD_BYTES && size > before) return Result.fail(new BoardFull());
    // An agent's change is whole or not at all.
    if (read && lost.size) return Result.fail(new ThingChanged());
    if (changed.size) store.touchBoard(board, at);
    return Result.succeed({ lost: [...lost], changed, things: found.things });
  });

/** The one door every change to a board's things takes, a window's or an
 * agent's: kept by the editor's rule, published once it is on disk. `read`
 * is what an agent's change read (`committed`). Answers what lost. */
export const writerOf = (
  store: Store,
  boards: ReturnType<typeof boardsOf>,
  lane: Lane,
  { open }: ReturnType<typeof openScenes>,
) =>
  Effect.fn(function* (board: string, things: readonly Thing[], read?: Read) {
    return yield* lane(
      Effect.gen(function* () {
        const done = yield* committed(store, board, things, yield* now, read);
        if (!done.changed.size) return done.lost;
        const scene = open.get(board);
        if (scene)
          yield* scene.state.change((draft) => {
            for (const [id, text] of done.changed) draft.things[id] = text;
          });
        const row = yield* boards.publish(board);
        if (row !== undefined && row.things !== done.things)
          yield* Gluons.changed(HELD_BOARD, board);
        return done.lost;
      }),
    );
  });

export type Writer = ReturnType<typeof writerOf>;

export const scenesOf = (
  store: Store,
  boards: ReturnType<typeof boardsOf>,
  lane: Lane,
  scenes: ReturnType<typeof openScenes>,
) => {
  const { open } = scenes;
  const write = writerOf(store, boards, lane, scenes);
  return {
    // Opened by its first reader: nobody else is on the board, so what was
    // deleted is cleared first, keeping its id, version and nonce, so no
    // window's older copy brings it back.
    scene: Effect.fn(function* ({ board }) {
      const scene = yield* lane(
        Effect.gen(function* () {
          yield* store.transact(() =>
            store.board(board) ? Result.succeed(store.purge(board)) : Result.fail(new BoardGone()),
          );
          const scene: Open = {
            state: yield* State.memory(BoardScene.scene, {
              things: yield* Effect.sync(() => store.texts(board)),
              selected: [],
              shown: { things: [], asks: 0 },
            }),
            gone: yield* Deferred.make<void>(),
          };
          open.set(board, scene);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (open.get(board) === scene) open.delete(board);
            }),
          );
          return scene;
        }),
      );
      return {
        state: scene.state,
        work: Effect.andThen(Deferred.await(scene.gone), Effect.fail(new BoardGone())),
      };
    }),
    commit: Effect.fn(function* ({ board, things }) {
      const read: Thing[] = [];
      for (const text of things) {
        const thing = readThing(text);
        if (!thing) return yield* new ThingUnreadable();
        read.push(thing);
      }
      // Without what an agent read, nothing is refused as changed.
      return { lost: yield* Effect.catchTag(write(board, read), "THING_CHANGED", Effect.die) };
    }),
    // Memory only: the selection of the place last touched.
    select: Effect.fn(function* ({ board, ids }) {
      yield* boards.boardOf(board);
      const scene = open.get(board);
      if (scene)
        yield* scene.state.change((draft) => {
          draft.selected = [...ids];
        });
    }),
  } satisfies Handlers<typeof BoardScene, GluonChanges | State>;
};
