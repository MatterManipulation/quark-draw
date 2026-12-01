import { defineQuark, implement, Quark, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { BoardGluon, boardsOf, type Lane } from "./boards.js";
import { makePage } from "./page.js";
import { openScenes, scenesOf, writerOf } from "./scenes.js";
import { BoardScene, Boards, Page, Things } from "./service.js";
import { openStore } from "./store.js";
import { thingsOf } from "./tools.js";

export default defineQuark({
  services: [Boards, BoardScene, BoardGluon, Things, Page],
  start: Effect.gen(function* () {
    const store = yield* openStore((yield* Quark).dataDir);
    const boardsState = yield* State.memory(Boards.state, {
      boards: yield* Effect.sync(() => store.boards()),
    });
    // One write at a time, for every board: a write and what it publishes
    // run whole, so nothing published falls behind the store.
    const permit = yield* Semaphore.make(1);
    const lane: Lane = (write) => permit.withPermit(Effect.uninterruptible(write));
    const scenes = openScenes();
    const boards = boardsOf(store, boardsState, lane, scenes.ended);
    const write = writerOf(store, boards, lane, scenes);
    const page = yield* makePage;
    const things = thingsOf(store, boards, scenes, write, page);
    return [
      implement(Boards, boards.handlers, { describe: boards.describe }),
      implement(BoardScene, scenesOf(store, boards, lane, scenes)),
      implement(BoardGluon, boards.gluon),
      implement(Things, things.handlers, { describe: things.describe }),
      implement(Page, page.handlers),
    ];
  }),
});
