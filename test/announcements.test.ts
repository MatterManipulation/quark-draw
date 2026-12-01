import { expect, it } from "@effect/vitest";
import { defineQuark, implement, Quark, State } from "@matter/sdk/backend";
import { startQuark } from "@matter/testing";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { BoardGluon, boardsOf, type GluonChanges, HELD_BOARD, type Lane } from "../src/boards.js";
import { openScenes, scenesOf } from "../src/scenes.js";
import { BoardScene, Boards } from "../src/service.js";
import { openStore } from "../src/store.js";

// The host's notification service has no named export in the kit.
const Changes = Context.Service<
  GluonChanges,
  {
    readonly changed: (kind: string, id?: string) => Effect.Effect<void>;
  }
>("@matter/GluonChanges");

it.effect("saved changes finish publishing and notifying Matter after interruption", () =>
  Effect.gen(function* () {
    let interrupt = false;
    const announced: [string, string | undefined][] = [];
    const subject = defineQuark({
      services: [Boards, BoardScene, BoardGluon],
      start: Effect.gen(function* () {
        const store = yield* openStore((yield* Quark).dataDir);
        const state = yield* State.memory(Boards.state, { boards: [] });
        const lane: Lane = Effect.uninterruptible;
        const scenes = openScenes();
        const boards = boardsOf(
          store,
          {
            ...state,
            change: (change) =>
              Effect.gen(function* () {
                yield* state.change(change);
                if (interrupt) {
                  interrupt = false;
                  yield* Effect.withFiber((fiber) => Effect.sync(() => fiber.interruptUnsafe()));
                }
              }),
          },
          lane,
          scenes.ended,
        );
        return [
          implement(Boards, boards.handlers, { describe: boards.describe }),
          implement(BoardScene, scenesOf(store, boards, lane, scenes)),
          implement(BoardGluon, boards.gluon),
        ];
      }),
    });
    const quark = yield* startQuark(subject, {
      answer: () => "confirmed",
      provide: Layer.succeed(Changes, {
        changed: (kind, id) =>
          Effect.sync(() => {
            announced.push([kind, id]);
          }),
      }),
    });
    const board = yield* quark.call(Boards.create, { title: "Launch plan" });
    const reading = yield* quark.follow(BoardScene.scene, { board: board.id });
    yield* reading.until(() => true);
    const writes: readonly Effect.Effect<unknown, unknown>[] = [
      quark.call(BoardScene.commit, {
        board: board.id,
        things: [JSON.stringify({ id: "a", version: 1, versionNonce: 1, isDeleted: false })],
      }),
      quark.call(Boards.rename, { board: board.id, title: "Roadmap" }),
      quark.call(Boards.remove, { board: board.id }),
      quark.call(Boards.create, { title: "Hiring" }),
    ];
    for (const write of writes) {
      announced.length = 0;
      interrupt = true;
      yield* Effect.exit(write);
      const saved = yield* quark.call(Boards.list);
      expect(announced).toEqual([[HELD_BOARD, saved[0]?.id ?? board.id]]);
    }
    expect((yield* quark.call(Boards.list)).map(({ title }) => title)).toEqual(["Hiring"]);
  }),
);
